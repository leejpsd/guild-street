// Guild Street's model relay at /llm/v1: Guild Street pays for visitors' model calls, so a
// visitor can try the desk and the member pages without a key of their own.
//
// The pages' runtime treats this address as a publisher-funded router (agent-manifest.json,
// llm_router.publisher_funded; tools/agentify/references/bundle_and_hosting.md, "Paying
// for visitors' model calls"). It calls POST <base_url>/chat/completions in the OpenAI
// format with no key and no Authorization header. This relay:
//
// - takes only the models in RELAY_MODELS (src/policy.js), the model the networks it pays
//   for name, and forwards the model name unchanged: what the page shows is what runs;
// - ignores every header the browser sends, Authorization and cookies included, and adds
//   Guild Street's own key from a server secret (OTARI_API_KEY by default);
// - sets max_tokens itself, accepts only stream: true, and bounds the body's size;
// - counts calls per caller address (a burst window and a day) and the money spent, per
//   UTC day in all and per address, from the provider's reported usage;
// - answers a valid chat request it cannot serve (past one of those limits, or with no
//   provider key) with status 200 and one short sentence as an ordinary streamed chat reply,
//   as the organizers' office-hour FAQ of 2026-12-17 allows when a site's free allowance
//   runs out, so any OpenAI client can show it. Guild-Relay-Limit says which limit or state
//   it was (RELAY_LIMITS) and Retry-After when to try again, in seconds, both readable by
//   Guild Street's pages (Access-Control-Expose-Headers). A reply with Guild-Relay-Limit is
//   a refusal, never an agent's answer: the pages' runtime throws on it
//   (shared/runtime-fixes/runtime/llm.js), and the desk says which limit and when, once;
// - answers everything else that is wrong with an error status and a text/plain sentence:
//   4xx for a request it does not take, 502 or 429 when the provider failed;
// - streams the provider's answer back unchanged;
// - asks the provider once more when it stays silent for RELAY_SILENCE_TIMEOUT_MS, answers
//   5xx or drops the connection, and only while the visitor has been sent nothing: once a
//   byte of an answer is on its way, a call is never repeated. Both tries count towards the
//   day's money (lostCost());
// - answers CORS for Guild Street's own pages only, on errors too, and refuses a request
//   from any other page's origin before anything is sent;
// - logs one line per call: the time, a hash of the caller's address, the model, the
//   token counts and the status. Never a message, never a key, never an address.
//
// Without a key it answers a chat with a sentence that sends the visitor to ⚙ AI model
// settings, in that same way; GET /llm/v1/models still answers, and says so.
//
// Every count lives in this process's memory: a restart starts the day again. The README
// says so, and deploy/README.md sets a spending limit on the provider key as well.
import { createHash, randomBytes } from "node:crypto";
import { callerNetwork } from "./address-guard.mjs";
import { MemoryAttemptCounter } from "./attempts.js";
import {
  RELAY_ADDRESS_DAILY_CAP_NANO,
  RELAY_BURST_LIMIT,
  RELAY_BURST_WINDOW_MINUTES,
  RELAY_DAILY_CAP_NANO,
  RELAY_DAY_LIMIT,
  RELAY_MAX_BODY,
  RELAY_MAX_CONCURRENT,
  RELAY_MAX_TOKENS,
  RELAY_MODELS,
  RELAY_PRICE,
  RELAY_RETRY_PAUSE_MS,
  RELAY_SILENCE_TIMEOUT_MS,
  RELAY_UPSTREAM_TIMEOUT_MS,
} from "./policy.js";

/**
 * Where the relay is on the arbiter's origin. The pages' llm_router.base_url is the
 * arbiter's address followed by "llm/v1" (tools/gen-shared.mjs, SharedTables.relayUrl).
 */
export const RELAY_PATH = "/llm/v1";

/**
 * The provider's chat completions URL when LLM_RELAY_UPSTREAM_URL is not set: hosted Otari.
 */
export const DEFAULT_UPSTREAM_URL = "https://api.otari.ai/api/v1/chat/completions";

/**
 * The environment variable that holds the provider key when LLM_RELAY_KEY_VARIABLE does
 * not name another.
 */
export const DEFAULT_KEY_VARIABLE = "OTARI_API_KEY";

/**
 * Where a visitor goes to use their own account, as every refusal says.
 */
const OWN_ACCOUNT = "connect your own AI account in ⚙ AI model settings";

/**
 * The sentences the relay answers with. The chat shows each as written, whether it came as
 * a chat reply with Guild-Relay-Limit (sendDeclined()) or as a text/plain error.
 */
export const RELAY_MESSAGES = {
  dailyCap: `Today's free allowance on Guild Street is used up. To keep going, ${OWN_ACCOUNT}.`,
  addressCap: `This address has used its share of today's free allowance on Guild Street. To keep going, ${OWN_ACCOUNT}.`,
  burst: `Too many messages from this address in the last few minutes. Wait a little, or ${OWN_ACCOUNT}.`,
  day: `This address has sent today's most messages on Guild Street's free allowance. To keep going, ${OWN_ACCOUNT}.`,
  busy: `Guild Street's free AI is busy. Try again in a moment, or ${OWN_ACCOUNT}.`,
  notConfigured: `Guild Street's free AI is not set up on this server. To chat, ${OWN_ACCOUNT}.`,
  tooLarge: `This conversation is too long for Guild Street's free allowance. Start a new chat, or ${OWN_ACCOUNT}.`,
  badJson: "Guild Street's relay takes one chat request in the OpenAI format, as JSON.",
  model: (models) => `Guild Street's free allowance runs only ${models.join(", ")}. To use another model, ${OWN_ACCOUNT}.`,
  stream: "Guild Street's relay streams every answer: send \"stream\": true.",
  messages: "Guild Street's relay needs a non-empty \"messages\" list.",
  origin: "Guild Street's relay serves Guild Street's own pages only.",
  notFound: `No such route. The relay answers POST ${RELAY_PATH}/chat/completions and GET ${RELAY_PATH}/models.`,
  method: (allow) => `This route takes ${allow}.`,
  upstream: (status) => `The AI provider behind Guild Street's free allowance did not answer (${status}). Try again in a minute, or ${OWN_ACCOUNT}.`,
};

/**
 * The Guild-Relay-Limit header's value on each chat request the relay declines itself, by
 * the reason the log line gives: no provider key, the burst window per address, the day per
 * address, the money per address, the money in all, and the calls in flight. The desk words
 * its one notice from it (sites/desk/js/recorded-run.js). A provider's failure has no such
 * header.
 */
export const RELAY_LIMITS = {
  "not-configured": "not-configured",
  "burst-limit": "burst",
  "day-limit": "day",
  "address-cap": "address-cap",
  "daily-cap": "daily-cap",
  "busy": "busy",
};

/**
 * How many times the provider was asked, on an answer (or a failure) that took a second try.
 * An answer from the first try has no such header.
 */
export const ATTEMPTS_HEADER = "Guild-Relay-Attempts";

/**
 * The connection errors that come before anything is sent: no connection was made, so the
 * provider has no call to bill. Any other failure may have come after it took the call.
 */
const NEVER_SENT = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"];

/**
 * What a declined request's chat reply gives as its model: no model wrote the sentence.
 */
export const RELAY_VOICE = "guild-street-relay";

/**
 * The fields of a visitor's request the relay passes on. Everything else is dropped, so a
 * request cannot ask for several answers, a larger max_tokens or another provider option.
 */
const PASSED_FIELDS = ["messages", "tools", "tool_choice"];

/**
 * Work out Guild Street's own page origins from shared/site-addresses.json, for one "use":
 * the desk, each member's site and the arbiter's own site and API.
 *
 * :param addresses: The parsed shared/site-addresses.json.
 * :param use: "local" or "production".
 * :return: The origins, each once, in that order.
 * :raises Error: When the table lacks an address the list needs.
 */
export function relayOrigins(addresses, use) {
  if (!["local", "production"].includes(use)) {
    throw new Error("use must be \"local\" or \"production\".");
  }
  const handles = Object.keys(addresses.local || {});
  const members = use === "local"
    ? handles.map((handle) => addresses.local[handle])
    : handles.map((handle) => String(addresses.production).replace("{handle}", handle));
  const urls = [
    addresses.desk && addresses.desk[use],
    ...members,
    addresses.arbiterService && addresses.arbiterService.site && addresses.arbiterService.site[use],
    addresses.arbiter && addresses.arbiter[use],
  ];
  const origins = [];
  for (const url of urls) {
    if (typeof url !== "string") {
      throw new Error(`shared/site-addresses.json lacks an address for "${use}".`);
    }
    const origin = new URL(url).origin;
    if (!origins.includes(origin)) {
      origins.push(origin);
    }
  }
  return origins;
}

/**
 * Say which "use" an arbiter address belongs to: "local" on localhost, 127.0.0.1 or
 * [::1], as sites/arbiter/registered-origins.json decides, and "production" elsewhere.
 *
 * :param issuer: The arbiter's address.
 * :return: "local" or "production".
 */
export function useForIssuer(issuer) {
  const host = new URL(issuer).hostname;
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host) ? "local" : "production";
}

/**
 * The cost of one call in nano-dollars, at Claude Haiku 5.5's prices (RELAY_PRICE).
 *
 * :param inputTokens: The prompt's tokens.
 * :param outputTokens: The answer's tokens, thinking included.
 * :return: The cost, a whole number of nano-dollars.
 */
export function callCostNano(inputTokens, outputTokens) {
  const long = inputTokens > RELAY_PRICE.tierTokens;
  const input = inputTokens * (long ? RELAY_PRICE.longInputNano : RELAY_PRICE.inputNano);
  const output = outputTokens * (long ? RELAY_PRICE.longOutputNano : RELAY_PRICE.outputNano);
  return Math.ceil(input + output);
}

/**
 * What a call is counted at until the provider reports its usage, and when it reports
 * none: as many input tokens as the body has bytes, plus 1,000 for the provider's own
 * framing, and the whole max_tokens as output. A token is never shorter than a byte of
 * the JSON body, so this is never less than the call costs.
 *
 * :param bodyBytes: The request body's size: what goes to the provider, or what came in
 *   when that is longer.
 * :return: The cost, in nano-dollars.
 */
export function estimateCostNano(bodyBytes) {
  return callCostNano(bodyBytes + 1000, RELAY_MAX_TOKENS);
}

/**
 * What a try with no answer is counted at. The provider reports the tokens only at the end of
 * an answer, so the relay cannot know what a dropped try cost: it counts the whole estimate,
 * which is never below the cost. The only tries counted at nothing are the two the provider
 * cannot bill: a request it refused itself (4xx), and one that never reached it.
 *
 * :param result: What ask() returned: "refused" or "failed".
 * :param estimate: The call's estimate.
 * :return: The cost to count, in nano-dollars.
 */
export function lostCost(result, estimate) {
  if (result.kind === "refused") {
    return result.status < 500 ? 0 : estimate;
  }
  return result.sent ? estimate : 0;
}

/**
 * The UTC day of a time, as "YYYY-MM-DD".
 *
 * :param date: The time.
 * :return: The day.
 */
function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Seconds from a time to the next midnight UTC, at least 1.
 *
 * :param date: The time.
 * :return: The seconds.
 */
function secondsToMidnight(date) {
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - date.getTime()) / 1000));
}

/**
 * The money the relay has spent today and holds for calls still running, in all and per
 * caller, in nano-dollars. A call holds its estimate while it runs; when it ends, the
 * hold becomes what the provider reported, or stays the estimate when it reported nothing.
 */
export class RelaySpend {
  /**
   * :param options: {dailyCap, addressCap}, in nano-dollars.
   */
  constructor(options = {}) {
    this.dailyCap = options.dailyCap === undefined ? RELAY_DAILY_CAP_NANO : options.dailyCap;
    this.addressCap = options.addressCap === undefined ? RELAY_ADDRESS_DAILY_CAP_NANO : options.addressCap;
    this.day = "";
    this.spent = 0;
    this.held = 0;
    // caller -> {spent, held}. Cleared each day; held carries over for calls still running.
    this.callers = new Map();
  }

  /**
   * Start a new day's counts when the day has changed.
   *
   * :param date: The time.
   */
  roll(date) {
    const day = utcDay(date);
    if (day === this.day) {
      return;
    }
    this.day = day;
    this.spent = 0;
    for (const [key, entry] of this.callers) {
      if (entry.held > 0) {
        this.callers.set(key, {spent: 0, held: entry.held});
      } else {
        this.callers.delete(key);
      }
    }
  }

  /**
   * Hold an estimate for one call, if the day's cap and the caller's share allow it.
   *
   * :param caller: The caller's key (a hash of the address).
   * :param estimate: The call's estimate.
   * :param date: The time.
   * :return: {ok: true} or {ok: false, reason: "daily-cap" or "address-cap"}.
   */
  hold(caller, estimate, date) {
    this.roll(date);
    if (this.spent + this.held + estimate > this.dailyCap) {
      return {ok: false, reason: "daily-cap"};
    }
    const entry = this.callers.get(caller) || {spent: 0, held: 0};
    if (entry.spent + entry.held + estimate > this.addressCap) {
      return {ok: false, reason: "address-cap"};
    }
    entry.held += estimate;
    this.callers.set(caller, entry);
    this.held += estimate;
    return {ok: true};
  }

  /**
   * End a call: release its hold and count what it cost.
   *
   * :param caller: The caller's key.
   * :param estimate: The amount held.
   * :param cost: What the call cost (lostCost() for one with no answer).
   * :param date: The time.
   */
  settle(caller, estimate, cost, date) {
    this.roll(date);
    this.held = Math.max(0, this.held - estimate);
    this.spent += cost;
    const entry = this.callers.get(caller) || {spent: 0, held: 0};
    entry.held = Math.max(0, entry.held - estimate);
    entry.spent += cost;
    this.callers.set(caller, entry);
  }
}

/**
 * Find the token usage in a stream of server-sent events, line by line, without keeping
 * anything else: the relay never stores what a call says.
 */
export class UsageReader {
  constructor() {
    this.decoder = new TextDecoder();
    this.rest = "";
    this.usage = null;
  }

  /**
   * Read one chunk of the stream.
   *
   * :param chunk: The bytes.
   */
  push(chunk) {
    this.rest += this.decoder.decode(chunk, {stream: true});
    let end;
    while ((end = this.rest.indexOf("\n")) >= 0) {
      const line = this.rest.slice(0, end).trim();
      this.rest = this.rest.slice(end + 1);
      this.line(line);
    }
    // A line longer than a megabyte is no usage line: drop what was kept of it.
    if (this.rest.length > 1048576) {
      this.rest = "";
    }
  }

  /**
   * Read one line: a "data:" line whose JSON has a usage object with token counts.
   *
   * :param line: The line, trimmed.
   */
  line(line) {
    if (!line.startsWith("data:") || !line.includes("\"usage\"")) {
      return;
    }
    try {
      const usage = JSON.parse(line.slice(5).trim()).usage;
      if (usage && Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens)) {
        this.usage = {prompt_tokens: Math.max(0, usage.prompt_tokens), completion_tokens: Math.max(0, usage.completion_tokens)};
      }
    } catch (error) {
      // Not JSON: not a usage line.
    }
  }

  /**
   * Read what is left after the stream ended.
   */
  end() {
    this.rest += this.decoder.decode();
    this.line(this.rest.trim());
    this.rest = "";
  }
}

/**
 * The relay: one handler for every path under /llm/v1.
 */
export class LlmRelay {
  /**
   * :param options: {
   *     upstreamUrl: the provider's chat completions URL,
   *     apiKey: the provider key, or "" when not configured (a chat is then declined),
   *     keyVariable: the name of the environment variable it came from, for the log,
   *     allowedOrigins: Guild Street's page origins,
   *     addressOf: (request) => the caller's address,
   *     now: () => Date,
   *     fetchImpl: fetch,
   *     log: (line) => void,
   *     models, maxTokens, maxBody, maxConcurrent, timeoutMs, silenceMs, retryPauseMs: the
   *       policy's values unless given,
   *     spend: a RelaySpend, burst and day: attempt counters, salt: bytes for the address hash,
   *     debugErrors: true to log the first 300 characters of a provider's error reply, with
   *       the provider key replaced by "[key removed]" if the provider repeats it,
   *   }
   */
  constructor(options) {
    this.upstreamUrl = options.upstreamUrl || DEFAULT_UPSTREAM_URL;
    this.apiKey = options.apiKey || "";
    this.keyVariable = options.keyVariable || DEFAULT_KEY_VARIABLE;
    this.allowedOrigins = new Set(options.allowedOrigins || []);
    this.addressOf = options.addressOf || ((request) => request.socket.remoteAddress || "unknown");
    this.now = options.now || (() => new Date());
    this.fetchImpl = options.fetchImpl || fetch;
    this.log = options.log || ((line) => console.log(line));
    this.models = options.models || RELAY_MODELS;
    this.maxTokens = options.maxTokens || RELAY_MAX_TOKENS;
    this.maxBody = options.maxBody || RELAY_MAX_BODY;
    this.maxConcurrent = options.maxConcurrent || RELAY_MAX_CONCURRENT;
    this.timeoutMs = options.timeoutMs || RELAY_UPSTREAM_TIMEOUT_MS;
    this.silenceMs = options.silenceMs || RELAY_SILENCE_TIMEOUT_MS;
    this.retryPauseMs = options.retryPauseMs === undefined ? RELAY_RETRY_PAUSE_MS : options.retryPauseMs;
    this.spend = options.spend || new RelaySpend();
    this.burst = options.burst || new MemoryAttemptCounter({limit: RELAY_BURST_LIMIT, windowMs: RELAY_BURST_WINDOW_MINUTES * 60000});
    this.day = options.day || new MemoryAttemptCounter({limit: RELAY_DAY_LIMIT, windowMs: 24 * 3600000});
    this.salt = options.salt || randomBytes(16);
    this.debugErrors = options.debugErrors === true;
    this.active = 0;
  }

  /**
   * Make the relay from the environment:
   *   LLM_RELAY_UPSTREAM_URL  the provider's chat completions URL (default hosted Otari)
   *   LLM_RELAY_KEY_VARIABLE  the variable that holds the key (default OTARI_API_KEY)
   *   <that variable>         the provider key, a server secret
   *   LLM_RELAY_ORIGINS       comma-separated page origins, in place of the given list
   *   LLM_RELAY_DEBUG_ERRORS  "1" to log the start of a provider's error reply
   *
   * :param env: The environment.
   * :param options: The constructor's other options (allowedOrigins, addressOf, ...).
   * :return: The relay.
   * :raises Error: When an environment value is not usable.
   */
  static fromEnvironment(env, options = {}) {
    const upstreamUrl = env.LLM_RELAY_UPSTREAM_URL || DEFAULT_UPSTREAM_URL;
    const parsed = new URL(upstreamUrl);
    if (parsed.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
      throw new Error("LLM_RELAY_UPSTREAM_URL must be an https URL (http only on this machine).");
    }
    const keyVariable = env.LLM_RELAY_KEY_VARIABLE || DEFAULT_KEY_VARIABLE;
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(keyVariable)) {
      throw new Error("LLM_RELAY_KEY_VARIABLE must name an environment variable, such as OTARI_API_KEY.");
    }
    let allowedOrigins = options.allowedOrigins || [];
    if (env.LLM_RELAY_ORIGINS) {
      allowedOrigins = env.LLM_RELAY_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean).map((value) => {
        const origin = new URL(value).origin;
        if (origin === "null") {
          throw new Error(`LLM_RELAY_ORIGINS: ${value} is not an origin.`);
        }
        return origin;
      });
    }
    return new LlmRelay(Object.assign({}, options, {
      upstreamUrl: upstreamUrl,
      apiKey: String(env[keyVariable] || "").trim(),
      keyVariable: keyVariable,
      allowedOrigins: allowedOrigins,
      debugErrors: env.LLM_RELAY_DEBUG_ERRORS === "1",
    }));
  }

  /**
   * Say whether the relay is configured: it has a provider key.
   *
   * :return: True when it has one.
   */
  get configured() {
    return this.apiKey.length > 0;
  }

  /**
   * Say whether a path is the relay's.
   *
   * :param pathname: The request's path.
   * :return: True for /llm/v1 and everything under it.
   */
  handles(pathname) {
    return pathname === RELAY_PATH || pathname.startsWith(`${RELAY_PATH}/`);
  }

  /**
   * One line for the start-up log. It names the variable that holds the key, never the key.
   *
   * :param base: The relay's public address.
   * :return: The line.
   */
  describe(base) {
    return `Model relay at ${base}: ${this.models.join(", ")} through ${new URL(this.upstreamUrl).host}, `
      + `${this.configured ? `key from ${this.keyVariable}` : `no key (${this.keyVariable} is not set), so it answers a chat by saying so`}; `
      + `pages from ${[...this.allowedOrigins].join(", ") || "no origin"}.`;
  }

  /**
   * The CORS headers for a request: the page's own origin when it is one of Guild
   * Street's, and nothing otherwise.
   *
   * :param origin: The Origin header, or undefined.
   * :return: The headers.
   */
  corsHeaders(origin) {
    const headers = {"Vary": "Origin"};
    if (typeof origin === "string" && this.allowedOrigins.has(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Expose-Headers"] = "Retry-After, Guild-Relay-Limit";
    }
    return headers;
  }

  /**
   * A hash of the caller's address: the key of every per-address count here (burst, day and
   * money) and what the log shows. An IPv6 address counts as its network (callerNetwork()),
   * so nobody gets a new allowance by changing address inside their own.
   *
   * :param address: The address.
   * :return: 12 hexadecimal characters.
   */
  callerKey(address) {
    return createHash("sha256").update(this.salt).update(callerNetwork(address)).digest("hex").slice(0, 12);
  }

  /**
   * Answer with a short sentence.
   *
   * :param response: The response.
   * :param status: The status.
   * :param text: The sentence.
   * :param headers: More headers, CORS ones included.
   */
  sendText(response, status, text, headers) {
    response.writeHead(status, Object.assign({
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }, headers));
    response.end(`${text}\n`);
  }

  /**
   * Decline a valid chat request: status 200 and one sentence, streamed as a chat
   * completion in the OpenAI format that ends with finish_reason "stop", with
   * Guild-Relay-Limit saying why. The header is what tells it from an answer.
   *
   * :param response: The response.
   * :param text: The sentence.
   * :param reason: Why, a key of RELAY_LIMITS.
   * :param headers: More headers, CORS ones included.
   */
  sendDeclined(response, text, reason, headers) {
    const chunk = (delta, finish) => `data: ${JSON.stringify({
      id: `guild-street-relay-${reason}`,
      object: "chat.completion.chunk",
      created: Math.floor(this.now().getTime() / 1000),
      model: RELAY_VOICE,
      choices: [{index: 0, delta: delta, finish_reason: finish}],
    })}\n\n`;
    response.writeHead(200, Object.assign({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Guild-Relay-Limit": RELAY_LIMITS[reason],
    }, headers));
    response.end(`${chunk({role: "assistant", content: text}, null)}${chunk({}, "stop")}data: [DONE]\n\n`);
  }

  /**
   * Write the log line for one call. It holds no message, key or address. "retry" says why the
   * provider was asked a second time; "no-retry" which of the day's limits had no room for it.
   *
   * :param fields: {caller, model, usage, status, reason, retry, noRetry, started}.
   */
  logCall(fields) {
    const tokens = fields.usage
      ? `in=${fields.usage.prompt_tokens} out=${fields.usage.completion_tokens}`
      : `in=- out=-${fields.estimated ? " (estimated)" : ""}`;
    this.log(`relay ${this.now().toISOString()} caller=${fields.caller || "-"} model=${fields.model || "-"} ${tokens} status=${fields.status}`
      + `${fields.reason ? ` reason=${fields.reason}` : ""}`
      + `${fields.retry ? ` retry=${fields.retry}` : ""}${fields.noRetry ? ` no-retry=${fields.noRetry}` : ""} ${Date.now() - fields.started}ms`);
  }

  /**
   * Read the request body, up to maxBody bytes.
   *
   * :param request: The request.
   * :return: {ok: true, bytes} or {ok: false, status}.
   */
  readBody(request) {
    return new Promise((resolve) => {
      const declared = Number(request.headers["content-length"]);
      if (Number.isFinite(declared) && declared > this.maxBody) {
        request.resume();
        resolve({ok: false, status: 413});
        return;
      }
      const chunks = [];
      let size = 0;
      let done = false;
      request.on("data", (chunk) => {
        if (done) {
          return;
        }
        size += chunk.length;
        if (size > this.maxBody) {
          done = true;
          request.resume();
          resolve({ok: false, status: 413});
          return;
        }
        chunks.push(chunk);
      });
      request.on("end", () => {
        if (!done) {
          done = true;
          resolve({ok: true, bytes: Buffer.concat(chunks)});
        }
      });
      request.on("error", () => {
        if (!done) {
          done = true;
          resolve({ok: false, status: 400});
        }
      });
    });
  }

  /**
   * Check a chat request and build what goes to the provider.
   *
   * :param bytes: The body.
   * :return: {ok: true, model, body} or {ok: false, status, text}.
   */
  checkRequest(bytes) {
    let value;
    try {
      value = JSON.parse(bytes.toString("utf8"));
    } catch (error) {
      return {ok: false, status: 400, text: RELAY_MESSAGES.badJson};
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return {ok: false, status: 400, text: RELAY_MESSAGES.badJson};
    }
    if (typeof value.model !== "string" || !this.models.includes(value.model)) {
      return {ok: false, status: 400, text: RELAY_MESSAGES.model(this.models)};
    }
    if (value.stream !== true) {
      return {ok: false, status: 400, text: RELAY_MESSAGES.stream};
    }
    if (!Array.isArray(value.messages) || value.messages.length === 0) {
      return {ok: false, status: 400, text: RELAY_MESSAGES.messages};
    }
    const body = {model: value.model};
    for (const field of PASSED_FIELDS) {
      if (value[field] !== undefined) {
        body[field] = value[field];
      }
    }
    body.stream = true;
    // Ask the provider to report the tokens at the end of the stream, for the spending count.
    body.stream_options = {include_usage: true};
    body.max_tokens = this.maxTokens;
    return {ok: true, model: value.model, body: body};
  }

  /**
   * Handle one request under /llm/v1.
   *
   * :param request: The request.
   * :param response: The response.
   * :param pathname: The request's path.
   */
  async handle(request, response, pathname) {
    const started = Date.now();
    const origin = request.headers.origin;
    const cors = this.corsHeaders(origin);
    const foreign = typeof origin === "string" && !this.allowedOrigins.has(origin);
    const route = pathname.slice(RELAY_PATH.length);
    if (request.method === "OPTIONS") {
      if (foreign) {
        this.sendText(response, 403, RELAY_MESSAGES.origin, cors);
        return;
      }
      response.writeHead(204, Object.assign({
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
      }, cors));
      response.end();
      return;
    }
    // Another page's request is refused before anything is read or sent: a form or a
    // text/plain fetch needs no preflight, so the browser would not stop it first.
    if (foreign) {
      this.sendText(response, 403, RELAY_MESSAGES.origin, cors);
      return;
    }
    if (route === "/models") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        this.sendText(response, 405, RELAY_MESSAGES.method("GET"), Object.assign({"Allow": "GET, OPTIONS"}, cors));
        return;
      }
      this.sendModels(response, cors);
      return;
    }
    if (route !== "/chat/completions") {
      this.sendText(response, 404, RELAY_MESSAGES.notFound, cors);
      return;
    }
    if (request.method !== "POST") {
      this.sendText(response, 405, RELAY_MESSAGES.method("POST"), Object.assign({"Allow": "POST, OPTIONS"}, cors));
      return;
    }
    await this.chat(request, response, cors, started);
  }

  /**
   * GET /llm/v1/models: the models the relay runs, in the OpenAI list format, and whether
   * it can take a call now.
   *
   * :param response: The response.
   * :param cors: The CORS headers.
   */
  sendModels(response, cors) {
    const now = this.now();
    this.spend.roll(now);
    const body = {
      object: "list",
      data: this.models.map((id) => ({id: id, object: "model", owned_by: "guild-street-relay"})),
      relay: {
        paidBy: "Guild Street",
        configured: this.configured,
        available: this.configured && this.spend.spent + this.spend.held < this.spend.dailyCap,
        dailyCapUsd: this.spend.dailyCap / 1e9,
        maxTokens: this.maxTokens,
      },
    };
    response.writeHead(200, Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }, cors));
    response.end(`${JSON.stringify(body, null, 2)}\n`);
  }

  /**
   * Ask the provider once and wait for the first byte of its answer, at most silenceMs. A try
   * that brings none is dropped, connection and all, so the relay never has two running.
   *
   * :param outgoing: The body to send.
   * :param signal: Stops the whole call: the visitor left, or its time is up.
   * :return: {kind: "answer", upstream, reader, first} with the answer's first bytes;
   *     {kind: "refused", status, reason} when the provider answered with an error status; or
   *     {kind: "failed", reason, sent} when no answer came, with sent false when the provider
   *     cannot have received the request.
   */
  async ask(outgoing, signal) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    let silent = false;
    let answered = false;
    let upstream = null;
    const timer = setTimeout(() => {
      silent = true;
      stop();
    }, this.silenceMs);
    timer.unref?.();
    signal.addEventListener("abort", stop);
    if (signal.aborted) {
      stop();
    }
    try {
      // Only these headers go to the provider: none of the browser's.
      upstream = await this.fetchImpl(this.upstreamUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Accept": "text/event-stream",
        },
        body: outgoing,
        signal: controller.signal,
        redirect: "error",
      });
      if (!upstream.ok) {
        const text = await upstream.text().catch(() => "");
        if (this.debugErrors && text) {
          // A provider may repeat the key it was sent in its error (as upstream PR #213 found
          // for the visitor's key in the browser runtime): the log never holds it.
          const shown = this.apiKey ? text.split(this.apiKey).join("[key removed]") : text;
          this.log(`relay upstream error ${upstream.status}: ${shown.slice(0, 300).replace(/\s+/g, " ")}`);
        }
        return {kind: "refused", status: upstream.status, reason: `upstream-${upstream.status}`};
      }
      const reader = upstream.body ? upstream.body.getReader() : null;
      let part = reader ? await reader.read() : {done: true};
      while (!part.done && part.value.length === 0) {
        part = await reader.read();
      }
      if (part.done) {
        return {kind: "failed", reason: "upstream-empty", sent: true};
      }
      answered = true;
      return {kind: "answer", upstream: upstream, reader: reader, first: part.value};
    } catch (error) {
      if (silent || signal.aborted) {
        return {kind: "failed", reason: "upstream-timeout", sent: true};
      }
      const code = error && error.cause && error.cause.code;
      return {
        kind: "failed",
        reason: upstream ? "upstream-broken" : "upstream-unreachable",
        sent: upstream !== null || !NEVER_SENT.includes(code),
      };
    } finally {
      clearTimeout(timer);
      if (!answered) {
        // An answer keeps listening: a visitor who leaves while it streams stops it too.
        signal.removeEventListener("abort", stop);
      }
    }
  }

  /**
   * Wait before asking again, unless the call is stopped meanwhile.
   *
   * :param signal: The call's signal.
   */
  async pause(signal) {
    if (signal.aborted || this.retryPauseMs <= 0) {
      return;
    }
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, this.retryPauseMs);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      }, {once: true});
    });
  }

  /**
   * POST /llm/v1/chat/completions.
   *
   * :param request: The request.
   * :param response: The response.
   * :param cors: The CORS headers.
   * :param started: When the request came in.
   */
  async chat(request, response, cors, started) {
    const caller = this.callerKey(this.addressOf(request));
    let model = "";
    const refuse = (status, text, reason) => {
      this.sendText(response, status, text, cors);
      this.logCall({caller: caller, model: model, status: status, reason: reason, started: started});
    };
    // What the relay cannot serve now, asked for correctly: nothing is sent, spent or counted.
    const decline = (text, reason, more = {}) => {
      this.sendDeclined(response, text, reason, Object.assign({}, cors, more));
      this.logCall({caller: caller, model: model, status: 200, reason: reason, started: started});
    };
    const read = await this.readBody(request);
    if (!read.ok) {
      refuse(read.status, read.status === 413 ? RELAY_MESSAGES.tooLarge : RELAY_MESSAGES.badJson, read.status === 413 ? "too-large" : "unreadable");
      return;
    }
    const checked = this.checkRequest(read.bytes);
    if (!checked.ok) {
      refuse(checked.status, checked.text, "bad-request");
      return;
    }
    model = checked.model;
    if (!this.configured) {
      decline(RELAY_MESSAGES.notConfigured, "not-configured");
      return;
    }
    if (this.active >= this.maxConcurrent) {
      decline(RELAY_MESSAGES.busy, "busy", {"Retry-After": "5"});
      return;
    }
    const now = this.now();
    const nowMs = now.getTime();
    // The per-address counts: peek both first, so a call refused by one is not counted by
    // the other.
    for (const [counter, text, reason] of [[this.burst, RELAY_MESSAGES.burst, "burst-limit"], [this.day, RELAY_MESSAGES.day, "day-limit"]]) {
      const allowance = await counter.peek(caller, nowMs);
      if (!allowance.allowed) {
        decline(text, reason, {"Retry-After": String(Math.max(1, Math.ceil((allowance.retryAt - nowMs) / 1000)))});
        return;
      }
    }
    // Written out again, a body can be longer than it came in (1e20 becomes 21 digits).
    const outgoing = JSON.stringify(checked.body);
    const estimate = estimateCostNano(Math.max(read.bytes.length, Buffer.byteLength(outgoing)));
    const held = this.spend.hold(caller, estimate, now);
    if (!held.ok) {
      const text = held.reason === "daily-cap" ? RELAY_MESSAGES.dailyCap : RELAY_MESSAGES.addressCap;
      decline(text, held.reason, {"Retry-After": String(secondsToMidnight(now))});
      return;
    }
    await this.burst.take(caller, nowMs);
    await this.day.take(caller, nowMs);
    this.active += 1;
    // What this call holds now, what the try it is held for cost, and what the log says.
    let holding = estimate;
    let cost = 0;
    let usage = null;
    let status = 0;
    let reason = "";
    let retry = "";
    let noRetry = "";
    let estimated = false;
    let left = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    // A visitor who closes the page stops the call.
    response.on("close", () => {
      if (!response.writableFinished) {
        left = true;
        controller.abort();
      }
    });
    try {
      let result = await this.ask(outgoing, controller.signal);
      // One more try, and only here: nothing has been sent to the visitor yet.
      const again = result.kind === "failed" || (result.kind === "refused" && result.status >= 500);
      if (again && !controller.signal.aborted) {
        // The first try is counted now, and the second needs its own room under the day's
        // limits: a call that asks twice can cost twice.
        this.spend.settle(caller, holding, lostCost(result, estimate), this.now());
        holding = 0;
        const room = this.spend.hold(caller, estimate, this.now());
        if (room.ok) {
          holding = estimate;
          retry = result.reason;
          await this.pause(controller.signal);
          // A visitor who left during the pause: the second try is never sent.
          result = controller.signal.aborted
            ? {kind: "failed", reason: "upstream-timeout", sent: false}
            : await this.ask(outgoing, controller.signal);
        } else {
          noRetry = room.reason;
        }
      }
      const headers = Object.assign({}, cors);
      if (retry) {
        headers[ATTEMPTS_HEADER] = "2";
        if (cors["Access-Control-Expose-Headers"]) {
          headers["Access-Control-Expose-Headers"] = `${cors["Access-Control-Expose-Headers"]}, ${ATTEMPTS_HEADER}`;
        }
      }
      if (result.kind !== "answer") {
        // A provider's failure stays an error: it is not the allowance, the relay does not
        // know when it ends, and a 200 would hide an outage from whoever watches the relay or
        // would try again.
        cost = holding ? lostCost(result, estimate) : 0;
        estimated = cost > 0;
        status = result.status === 429 ? 429 : 502;
        reason = left ? "stopped" : result.reason;
        if (!left) {
          const said = result.kind === "refused" ? `HTTP ${result.status}` : "no answer";
          this.sendText(response, status, RELAY_MESSAGES.upstream(said), headers);
        }
        return;
      }
      // From here the provider may be billing: count the estimate unless it reports usage.
      const {upstream, reader} = result;
      cost = estimate;
      estimated = true;
      status = upstream.status;
      response.writeHead(upstream.status, Object.assign({
        "Content-Type": upstream.headers.get("content-type") || "text/event-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      }, headers));
      const meter = new UsageReader();
      try {
        for (let part = {done: false, value: result.first}; !part.done; part = await reader.read()) {
          meter.push(part.value);
          if (response.destroyed) {
            await reader.cancel();
            break;
          }
          if (!response.write(part.value)) {
            await new Promise((resolve) => {
              response.once("drain", resolve);
              response.once("close", resolve);
              controller.signal.addEventListener("abort", resolve, {once: true});
            });
          }
        }
        meter.end();
      } catch (error) {
        reason = controller.signal.aborted ? "stopped" : "stream-broken";
      }
      response.end();
      if (meter.usage) {
        usage = meter.usage;
        cost = callCostNano(usage.prompt_tokens, usage.completion_tokens);
        estimated = false;
      }
    } finally {
      clearTimeout(timer);
      this.active -= 1;
      this.spend.settle(caller, holding, cost, this.now());
      this.logCall({
        caller: caller, model: model, usage: usage, status: status, reason: reason,
        retry: retry, noRetry: noRetry, estimated: estimated, started: started,
      });
    }
  }
}
