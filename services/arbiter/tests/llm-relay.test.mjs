// The model relay at /llm/v1 (src/llm-relay.mjs), against a fake provider on this machine:
// the stream passes through unchanged, the browser's headers never reach the provider, only
// the networks' model runs, the relay sets max_tokens, and a valid chat it cannot serve (calls
// per address, the day's money in all and per address, busy, no key) gets status 200 with the
// sentence as a chat reply and Guild-Relay-Limit saying why, while a request it does not take
// keeps its 4xx. CORS allows Guild Street's pages only, on errors too, and the log holds no
// message. A provider that stays silent, drops the call or answers 5xx is asked up to three
// times, only before the visitor has a byte, and then a second provider, where one is set. A
// 5xx counts nothing towards the day's money until an address has had RELAY_FAILED_TRY_LIMIT of
// them. However a call ends, its place among the calls in flight is free again.
// No real provider is called.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import v8 from "node:v8";
import vm from "node:vm";
import { callerAddress, createArbiterHandler } from "../server.mjs";
import { MemoryAttemptCounter } from "../src/attempts.js";
import {
  callCostNano,
  estimateCostNano,
  faultOf,
  brokenEvent,
  firstEvent,
  LlmRelay,
  RELAY_LIMITS,
  RELAY_MESSAGES,
  RELAY_VOICE,
  RelaySpend,
  relayOrigins,
  useForIssuer,
} from "../src/llm-relay.mjs";
import {
  RELAY_ADDRESS_DAILY_CAP_NANO, RELAY_AWAY_MS, RELAY_BURST_LIMIT, RELAY_BURST_WINDOW_MINUTES, RELAY_DAILY_CAP_NANO, RELAY_DAY_LIMIT,
  RELAY_FAILED_TRY_LIMIT, RELAY_FAILED_TRY_WINDOW_MINUTES, RELAY_FIRST_BYTE_MS, RELAY_MAX_TOKENS, RELAY_MIN_TRY_MS, RELAY_MODELS,
  RELAY_RETRY_PAUSES_MS, RELAY_SILENCE_TIMEOUT_MS, RELAY_SWITCH_MS, RELAY_UPSTREAM_TIMEOUT_MS,
} from "../src/policy.js";
import { makeDeps, makeKeys, ROOT, sampleWeb } from "./helpers.mjs";

const MODEL = RELAY_MODELS[0];
const PAGE = "http://127.0.0.1:8080";
const FOREIGN = "https://elsewhere.example";
const SERVER_KEY = "otk_server_secret_for_tests_only";
const BACKUP_KEY = "bk_second_secret_for_tests_only";
const BACKUP_MODEL = "made-up/second-model";
const VISITOR_KEY = "sk-visitor-key-that-must-not-travel";
const SECRET_WORDS = "PURPLE-ELEPHANT-42 budget cap 9000";

/**
 * The stream the fake provider sends: two content pieces, a usage chunk and [DONE].
 */
const STREAM = [
  `data: ${JSON.stringify({id: "c1", model: MODEL, choices: [{index: 0, delta: {role: "assistant", content: "Hello"}}]})}\n\n`,
  `data: ${JSON.stringify({id: "c1", model: MODEL, choices: [{index: 0, delta: {content: " there"}, finish_reason: "stop"}]})}\n\n`,
  `data: ${JSON.stringify({id: "c1", model: MODEL, choices: [], usage: {prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500}})}\n\n`,
  "data: [DONE]\n\n",
];

/**
 * What a visitor gets of an answer that breaks off after its first piece.
 */
const BROKEN = `${STREAM[0]}${brokenEvent()}`;

/**
 * Listen on a free port on 127.0.0.1.
 *
 * :param t: The test context; the server closes after the test.
 * :param handler: The request handler.
 * :return: The base URL, without a trailing slash.
 */
async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(resolve);
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

/**
 * A fake provider that records each request and answers as `mode` says, or as each request's
 * place in the list setModes() was given says (the last one for every request after it).
 * A mode may be a status, a number, and "redirect to <url>".
 *
 * :param t: The test context.
 * :return: {url, requests, setMode, setModes}; a request's `closed` says that its connection
 *     was closed before it was answered, and `at` when it came in.
 */
async function fakeProvider(t) {
  const requests = [];
  let modes = ["stream"];
  const url = await listen(t, (request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const mode = modes.length > 1 ? modes.shift() : modes[0];
      const seen = {headers: request.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8")), closed: false, at: Date.now()};
      requests.push(seen);
      response.on("close", () => { seen.closed = !response.writableFinished; });
      if (mode === "silent") {
        return;
      }
      if (mode === "headers-only") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.flushHeaders();
        return;
      }
      if (mode === "drop") {
        request.socket.destroy();
        return;
      }
      if (mode === "empty") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.end();
        return;
      }
      if (mode === "partial") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.write(STREAM[0], () => setTimeout(() => request.socket.destroy(), 20));
        return;
      }
      if (mode === "stall") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.write(STREAM[0]);
        return;
      }
      if (typeof mode === "number") {
        response.writeHead(mode, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: {message: "no"}}));
        return;
      }
      if (mode.startsWith("redirect to ")) {
        response.writeHead(307, {"Location": mode.slice("redirect to ".length)});
        response.end();
        return;
      }
      if (mode === "error-event" || mode === "error-event-429") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.end(`event: error\ndata: ${JSON.stringify({error: {message: "upstream exploded", ...(mode === "error-event-429" ? {code: 429} : {})}})}\n\n`);
        return;
      }
      if (mode === "comments") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.write(": still waiting\n\n: still waiting\n\n");
        return;
      }
      if (mode === "only-comments") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.end(": still waiting\n\n");
        return;
      }
      if (mode === "only-done") {
        response.writeHead(200, {"Content-Type": "text/event-stream"});
        response.write(": still waiting\n\ndata: [DONE]\n\n");   // and the line stays open
        return;
      }
      if (mode === "web-page") {
        response.writeHead(200, {"Content-Type": "text/html"});
        response.end("<!DOCTYPE html>\n<title>Back soon</title>");
        return;
      }
      if (mode === "error-body") {
        response.writeHead(200, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: {message: "upstream exploded", code: 503}}, null, 2));
        return;
      }
      if (mode === "bad-gateway") {
        response.writeHead(502, {"Content-Type": "text/plain"});
        response.end("bad gateway");
        return;
      }
      if (mode === "error") {
        response.writeHead(500, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: {message: "upstream exploded"}}));
        return;
      }
      if (mode === "rate-limit") {
        response.writeHead(429, {"Content-Type": "application/json", "Retry-After": "20"});
        response.end(JSON.stringify({error: {message: "slow down"}}));
        return;
      }
      if (mode === "echo-key") {
        // A provider that repeats the key it was sent, as some routers do (upstream #192).
        const sentKey = String(request.headers.authorization || "").replace(/^Bearer /, "");
        response.writeHead(401, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: {message: `Incorrect API key provided: ${sentKey}`}}));
        return;
      }
      response.writeHead(200, {"Content-Type": "text/event-stream"});
      const pieces = mode === "no-usage" ? STREAM.filter((piece) => !piece.includes("usage")) : STREAM;
      for (const piece of pieces) {
        response.write(piece);
      }
      response.end();
    });
  });
  return {url: `${url}/api/v1/chat/completions`, requests: requests, setMode: (value) => { modes = [value]; }, setModes: (list) => { modes = [...list]; }};
}

/**
 * Start a relay on its own server.
 *
 * :param t: The test context.
 * :param options: LlmRelay options to add or replace.
 * :return: {base, relay, provider, logs}.
 */
async function startRelay(t, options = {}) {
  const provider = await fakeProvider(t);
  const logs = [];
  let clock = Date.parse("2026-12-10T12:00:00Z");
  const relay = new LlmRelay(Object.assign({
    upstreamUrl: provider.url,
    apiKey: SERVER_KEY,
    allowedOrigins: [PAGE, "http://localhost:8081"],
    now: () => new Date(clock),
    log: (line) => logs.push(line),
    retryPausesMs: [5, 5],
  }, options));
  const base = await listen(t, (request, response) => relay.handle(request, response, new URL(request.url, "http://relay.invalid").pathname));
  return {base: base, relay: relay, provider: provider, logs: logs, advance: (ms) => { clock += ms; }};
}

/**
 * Start a relay with a second provider, a fake one too: $1 and $2 for a million tokens.
 *
 * :param t: The test context.
 * :param options: LlmRelay options to add or replace.
 * :return: What startRelay() returns, and second: the second provider.
 */
async function startWithBackup(t, options = {}) {
  const second = await fakeProvider(t);
  const price = {tierTokens: Infinity, inputNano: 1000, outputNano: 2000};
  const started = await startRelay(t, Object.assign({
    backup: {upstreamUrl: second.url, apiKey: BACKUP_KEY, keyVariable: "SECOND_KEY", model: BACKUP_MODEL, price: price},
  }, options));
  return Object.assign(started, {second: second});
}

/**
 * Send one request with exact headers (fetch would not let a test set Origin).
 *
 * :param base: The server's base URL.
 * :param path: The path.
 * :param options: {method, headers, body}.
 * :return: {status, headers, text}.
 */
function call(base, path, options = {}) {
  return new Promise((resolve, reject) => {
    const body = options.body === undefined ? null : (typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    const request = http.request(`${base}${path}`, {
      method: options.method || (body === null ? "GET" : "POST"),
      headers: Object.assign(body === null ? {} : {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(body)}, options.headers || {}),
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString("utf8")}));
    });
    request.on("error", reject);
    if (body !== null) {
      request.write(body);
    }
    request.end();
  });
}

/**
 * A chat request as the runtime sends it.
 *
 * :param more: Fields to add or replace.
 * :return: The body.
 */
function chatBody(more = {}) {
  return Object.assign({
    model: MODEL,
    messages: [{role: "system", content: "You are the desk."}, {role: "user", content: SECRET_WORDS}],
    stream: true,
    tools: [{type: "function", function: {name: "get_board_state", description: "Read the board.", parameters: {type: "object", properties: {}}}}],
    tool_choice: "auto",
  }, more);
}

/**
 * Post a chat request from Guild Street's desk.
 *
 * :param base: The relay's base URL.
 * :param more: Fields to add to the body.
 * :param headers: More headers.
 * :return: The answer.
 */
function chat(base, more = {}, headers = {}) {
  return call(base, "/llm/v1/chat/completions", {body: chatBody(more), headers: Object.assign({Origin: PAGE}, headers)});
}

/**
 * Check that a chat was declined as the pages' runtime reads it: status 200, one sentence as
 * a streamed chat completion that ends with "stop" and [DONE], and Guild-Relay-Limit, which a
 * page can read.
 *
 * :param answer: The answer from call().
 * :param sentence: The sentence it must say.
 * :param limit: What Guild-Relay-Limit must say.
 * :param message: More words for a failure.
 */
function assertDeclined(answer, sentence, limit, message = limit) {
  assert.equal(answer.status, 200, message);
  assert.match(answer.headers["content-type"], /^text\/event-stream/, message);
  assert.equal(answer.headers["guild-relay-limit"], limit, message);
  assert.equal(answer.headers["access-control-allow-origin"], PAGE, message);
  assert.equal(answer.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit", message);
  assert.equal(answer.headers["cache-control"], "no-store", message);
  const events = answer.text.split("\n\n").filter(Boolean);
  assert.equal(events.pop(), "data: [DONE]", message);
  const chunks = events.map((event) => JSON.parse(event.replace(/^data: /, "")));
  for (const chunk of chunks) {
    assert.equal(chunk.object, "chat.completion.chunk", message);
    // No model wrote it, so it names none; and it asks for no tool.
    assert.equal(chunk.model, RELAY_VOICE, message);
    assert.equal(chunk.choices.length, 1, message);
    assert.equal(chunk.choices[0].delta.tool_calls, undefined, message);
  }
  assert.equal(chunks[0].choices[0].delta.role, "assistant", message);
  assert.equal(chunks.map((chunk) => chunk.choices[0].delta.content || "").join(""), sentence, message);
  assert.deepEqual(chunks.map((chunk) => chunk.choices[0].finish_reason), [null, "stop"], message);
}

/**
 * Check that a chat got the provider's answer: status 200 alone does not say so, since a
 * declined chat has it too.
 *
 * :param answer: The answer from call().
 */
function assertServed(answer) {
  assert.equal(answer.status, 200);
  assert.equal(answer.headers["guild-relay-limit"], undefined);
}

/**
 * Relay options that put it past each of its limits, or without a key, by the reason its log
 * gives; prepare() finishes the ones that need a running relay.
 */
const DECLINED_STATES = {
  "not-configured": {sentence: RELAY_MESSAGES.notConfigured, options: () => ({apiKey: ""})},
  "busy": {sentence: RELAY_MESSAGES.busy, options: () => ({}), prepare: (relay) => { relay.active = relay.maxConcurrent; }},
  "burst-limit": {sentence: RELAY_MESSAGES.burst, options: () => ({burst: new MemoryAttemptCounter({limit: 0, windowMs: 600000})})},
  "day-limit": {sentence: RELAY_MESSAGES.day, options: () => ({day: new MemoryAttemptCounter({limit: 0, windowMs: 24 * 3600000})})},
  "daily-cap": {sentence: RELAY_MESSAGES.dailyCap, options: () => ({spend: new RelaySpend({dailyCap: 1})})},
  "address-cap": {sentence: RELAY_MESSAGES.addressCap, options: () => ({spend: new RelaySpend({addressCap: 1})})},
};

test("a call streams through unchanged, with Guild Street's key and none of the browser's headers", async (t) => {
  const {base, provider} = await startRelay(t);
  const answer = await chat(base, {max_tokens: 99999, n: 5, temperature: 2, user: "someone"}, {
    Authorization: `Bearer ${VISITOR_KEY}`,
    Cookie: "nsdeploy_byok=secret",
    "X-Api-Key": VISITOR_KEY,
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.text, STREAM.join(""));
  assert.match(answer.headers["content-type"], /^text\/event-stream/);
  assert.equal(answer.headers["access-control-allow-origin"], PAGE);
  assert.equal(provider.requests.length, 1);
  const sent = provider.requests[0];
  assert.equal(sent.headers.authorization, `Bearer ${SERVER_KEY}`);
  assert.equal(sent.headers.cookie, undefined);
  assert.equal(sent.headers["x-api-key"], undefined);
  assert.equal(sent.headers.origin, undefined);
  assert.ok(!JSON.stringify(sent.headers).includes(VISITOR_KEY));
  // The model name passes unchanged; the relay sets max_tokens and drops every other field.
  assert.deepEqual(Object.keys(sent.body).sort(), ["max_tokens", "messages", "model", "stream", "stream_options", "tool_choice", "tools"]);
  assert.equal(sent.body.model, MODEL);
  assert.equal(sent.body.max_tokens, RELAY_MAX_TOKENS);
  assert.equal(sent.body.stream, true);
  assert.deepEqual(sent.body.stream_options, {include_usage: true});
  assert.deepEqual(sent.body.messages, chatBody().messages);
  assert.deepEqual(sent.body.tools, chatBody().tools);
});

test("only the networks' model runs, only streamed, with messages; nothing reaches the provider otherwise", async (t) => {
  const {base, provider} = await startRelay(t);
  for (const [body, text] of [
    [chatBody({model: "alibaba/qwen3.8-flash"}), RELAY_MESSAGES.model(RELAY_MODELS)],
    [chatBody({model: "anthropic/claude-opus-5.5"}), RELAY_MESSAGES.model(RELAY_MODELS)],
    [chatBody({model: undefined}), RELAY_MESSAGES.model(RELAY_MODELS)],
    [chatBody({stream: false}), RELAY_MESSAGES.stream],
    [chatBody({stream: undefined}), RELAY_MESSAGES.stream],
    [chatBody({messages: []}), RELAY_MESSAGES.messages],
    ["not json", RELAY_MESSAGES.badJson],
    ["[1, 2]", RELAY_MESSAGES.badJson],
  ]) {
    const answer = await call(base, "/llm/v1/chat/completions", {body: body, headers: {Origin: PAGE}});
    assert.equal(answer.status, 400, JSON.stringify(body));
    assert.equal(answer.text, `${text}\n`);
    assert.match(answer.headers["content-type"], /^text\/plain/);
    assert.equal(answer.headers["access-control-allow-origin"], PAGE);
  }
  assert.equal(provider.requests.length, 0);
  assert.equal(RELAY_MESSAGES.model(RELAY_MODELS), `Guild Street's free allowance runs only ${MODEL}. To use another model, connect your own AI account in ⚙ AI model settings.`);
});

test("a body over the size limit gets 413 with a sentence, and is not sent on", async (t) => {
  const {base, provider} = await startRelay(t, {maxBody: 2000});
  const answer = await chat(base, {messages: [{role: "user", content: "x".repeat(3000)}]});
  assert.equal(answer.status, 413);
  assert.equal(answer.text, `${RELAY_MESSAGES.tooLarge}\n`);
  assert.equal(answer.headers["access-control-allow-origin"], PAGE);
  assert.equal(provider.requests.length, 0);
  // Under the limit it goes through.
  assertServed(await chat(base));
});

test("calls per address: past the burst window and the day a chat is declined, with Retry-After", async (t) => {
  const {base, provider, advance} = await startRelay(t, {
    burst: new MemoryAttemptCounter({limit: 2, windowMs: 600000}),
    day: new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000}),
  });
  assertServed(await chat(base));
  assertServed(await chat(base));
  const burst = await chat(base);
  // Which limit refused, for the desk's one notice; a page reads it and Retry-After.
  assertDeclined(burst, RELAY_MESSAGES.burst, "burst");
  assert.ok(Number(burst.headers["retry-after"]) > 0 && Number(burst.headers["retry-after"]) <= 600);
  advance(600001);
  assertServed(await chat(base));
  const day = await chat(base);
  assertDeclined(day, RELAY_MESSAGES.day, "day");
  assert.equal(provider.requests.length, 3);
});

test("the day's money: reported usage is counted at Haiku 5.5's prices, and past the cap every call gets the allowance sentence until midnight UTC", async (t) => {
  const perCall = callCostNano(1200, 300);
  // The cap fits two reported calls and the third call's estimate does not fit after them.
  const estimate = estimateCostNano(Buffer.byteLength(JSON.stringify(chatBody())));
  const cap = perCall * 2 + estimate - 1;
  const spend = new RelaySpend({dailyCap: cap, addressCap: cap * 10});
  const {base, provider, advance} = await startRelay(t, {spend: spend});
  assertServed(await chat(base));
  assert.equal(spend.spent, perCall);
  assert.equal(spend.held, 0);
  assertServed(await chat(base));
  assert.equal(spend.spent, perCall * 2);
  const over = await chat(base);
  assertDeclined(over, "Today's free allowance on Guild Street is used up. To keep going, connect your own AI account in ⚙ AI model settings.", "daily-cap");
  assert.equal(over.headers["retry-after"], String(12 * 3600));
  assert.equal(provider.requests.length, 2);
  // A new UTC day starts the count again.
  advance(12 * 3600000);
  assertServed(await chat(base));
  assert.equal(spend.spent, perCall);
});

test("an answer with no usage is counted at the estimate; a provider's 5xx, its refusals and its redirects cost nothing", async (t) => {
  const spend = new RelaySpend();
  const {base, provider} = await startRelay(t, {spend: spend});
  provider.setMode("no-usage");
  assertServed(await chat(base));
  // What goes on is a little longer than what came in: the relay adds its own fields.
  const estimate = estimateCostNano(Buffer.byteLength(JSON.stringify(provider.requests[0].body)));
  assert.equal(spend.spent, estimate);
  assert.ok(spend.spent > callCostNano(1200, 300));
  provider.setMode("error");
  const failed = await chat(base);
  assert.equal(failed.status, 502);
  assert.equal(failed.text, `${RELAY_MESSAGES.upstream("HTTP 500")}\n`);
  assert.doesNotMatch(failed.text, /exploded/);
  assert.equal(failed.headers["access-control-allow-origin"], PAGE);
  // Asked three times. An error in place of an answer has no token in it and reports none.
  assert.equal(provider.requests.length, 4);
  assert.equal(spend.spent, estimate);
  assert.equal(spend.held, 0);
  // A request the provider refused itself is not billed.
  for (const mode of ["rate-limit", "echo-key", 400, 402, 404, `redirect to ${provider.url}`]) {
    provider.setMode(mode);
    await chat(base);
  }
  assert.equal(spend.spent, estimate);
  assert.equal(spend.held, 0);
});

/**
 * What one call of chat() holds and, with no usage reported, costs.
 *
 * :param provider: The fake provider, after at least one request.
 * :return: The estimate, in nano-dollars.
 */
function estimateOf(provider) {
  return estimateCostNano(Buffer.byteLength(JSON.stringify(provider.requests[0].body)));
}

test("a try that brings no answer is made again, up to twice, and the visitor gets one whole answer", async (t) => {
  const tries = [
    ["silent", "upstream-timeout"], ["headers-only", "upstream-timeout"], ["drop", "upstream-unreachable"],
    ["empty", "upstream-empty"], ["error", "upstream-500"], ["bad-gateway", "upstream-502"], [503, "upstream-503"], [504, "upstream-504"],
    ["error-event", "upstream-error-event"], ["error-body", "upstream-error-event-503"],
    ["comments", "upstream-timeout"], ["only-comments", "upstream-empty"], ["only-done", "upstream-empty"], ["web-page", "upstream-error-event"],
  ];
  for (const [mode, why, failures] of tries.flatMap(([mode, why]) => [[mode, why, 1], [mode, why, 2]])) {
    const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 500});
    provider.setModes([...Array(failures).fill(mode), "stream"]);
    const answer = await chat(base);
    assert.equal(answer.status, 200, mode);
    assert.equal(answer.text, STREAM.join(""), `${mode}: the last answer, whole, and nothing of those before`);
    assert.equal(provider.requests.length, failures + 1, mode);
    assert.deepEqual(provider.requests.at(-1).body, provider.requests[0].body, mode);
    assert.equal(answer.headers["guild-relay-attempts"], String(failures + 1), mode);
    assert.equal(answer.headers["guild-relay-provider"], undefined, mode);
    assert.equal(answer.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit, Guild-Relay-Attempts", mode);
    assert.equal(answer.headers["guild-relay-limit"], undefined, mode);
    if (["silent", "headers-only", "comments"].includes(mode)) {
      assert.ok(provider.requests.slice(0, -1).every((request) => request.closed), `${mode}: a failed try is hung up on, so two never run at once`);
    }
    // One line for the call, with the last try's tokens and what was wrong with each before it.
    assert.equal(logs.length, 1, mode);
    assert.match(logs[0], new RegExp(` in=1200 out=300 status=200 retry=${Array(failures).fill(why).join(",")} \\d+ms$`), mode);
    // A 5xx is free, any other failed try is counted whole, and the last as reported; nothing stays held.
    const lost = /^upstream-5/.test(why) ? 0 : failures * estimateOf(provider);
    assert.equal(relay.spend.spent, lost + callCostNano(1200, 300), mode);
    assert.equal(relay.spend.held, 0, mode);
    assert.equal(relay.active, 0, mode);
  }
});

test("an answer that comes the first time says nothing of tries, and a slow stream is not a silent one", async (t) => {
  // The pieces come further apart than the silence limit: only the wait for the first counts.
  const slow = await listen(t, async (request, response) => {
    request.resume();
    response.writeHead(200, {"Content-Type": "text/event-stream"});
    for (const piece of STREAM) {
      response.write(piece);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    response.end();
  });
  const {base, logs} = await startRelay(t, {upstreamUrl: slow, silenceMs: 400});
  const answer = await chat(base);
  assert.equal(answer.text, STREAM.join(""));
  assert.equal(answer.headers["guild-relay-attempts"], undefined);
  assert.equal(answer.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit");
  assert.match(logs[0], /status=200 \d+ms$/);
});

test("every try fails: three and no more, the relay's one sentence, and the log says whose failure it was", async (t) => {
  const cases = [
    [["silent"], "no answer", "upstream-timeout", "upstream-timeout,upstream-timeout", 3],
    [["drop"], "no answer", "upstream-unreachable", "upstream-unreachable,upstream-unreachable", 3],
    [["error"], "HTTP 500", "upstream-500", "upstream-500,upstream-500", 0],
    [["silent", "error"], "HTTP 500", "upstream-500", "upstream-timeout,upstream-500", 1],
    [["error", "empty"], "no answer", "upstream-empty", "upstream-500,upstream-empty", 2],
    [["error-body"], "no answer", "upstream-error-event-503", "upstream-error-event-503,upstream-error-event-503", 3],
  ];
  for (const [modes, said, reason, retry, counted] of cases) {
    const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 100});
    provider.setModes(modes);
    const failed = await chat(base);
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream(said)}\n`);
    assert.equal(failed.headers["guild-relay-attempts"], "3");
    assert.equal(failed.headers["guild-relay-limit"], undefined);
    assert.equal(provider.requests.length, 3);
    assert.equal(logs.length, 1);
    assert.match(logs[0], new RegExp(` in=- out=-${counted && reason !== "upstream-500" ? " \\(estimated\\)" : ""} status=502 reason=${reason} fault=provider retry=${retry} \\d+ms$`));
    assert.equal(relay.spend.spent, counted * estimateOf(provider));
    assert.equal(relay.spend.held, 0);
    assert.equal(relay.active, 0);
  }
  // A later try's refusal is passed on as a first one's is, costs nothing itself and is the last.
  const {base, relay, provider, logs} = await startRelay(t);
  provider.setModes(["empty", "rate-limit", "stream"]);
  const refused = await chat(base);
  assert.equal(refused.status, 429);
  assert.equal(refused.text, `${RELAY_MESSAGES.upstream("HTTP 429")}\n`);
  assert.equal(provider.requests.length, 2);
  assert.match(logs[0], / status=429 reason=upstream-429 fault=account retry=upstream-empty \d+ms$/);
  assert.equal(relay.spend.spent, estimateOf(provider));
});

test("once a byte of the answer is on its way the call is never repeated, however it ends", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 500});
  provider.setMode("partial");
  const cut = await chat(base);
  assert.equal(cut.status, 200);
  assert.equal(cut.text, BROKEN);
  assert.equal(provider.requests.length, 1);
  assert.equal(cut.headers["guild-relay-attempts"], undefined);
  assert.match(logs[0], /in=- out=- \(estimated\) status=200 reason=stream-broken fault=provider \d+ms$/);
  assert.equal(relay.spend.spent, estimateOf(provider));
  // The same after a retry: two requests, not three.
  provider.setModes(["silent", "partial"]);
  assert.equal((await chat(base)).text, BROKEN);
  assert.equal(provider.requests.length, 3);
  assert.match(logs[1], /status=200 reason=stream-broken fault=provider retry=upstream-timeout \d+ms$/);
});

test("an answer that stops before its end says so in the stream; one with either sign of an end is passed on to the byte", async (t) => {
  const answers = async (pieces) => {
    const body = () => new ReadableStream({
      start(controller) {
        pieces.forEach((piece) => controller.enqueue(new TextEncoder().encode(piece)));
        controller.close();
      },
    });
    const started = await startRelay(t, {fetchImpl: async () => new Response(body(), {status: 200, headers: {"Content-Type": "text/event-stream"}})});
    return {...await chat(started.base), log: started.logs[0]};
  };
  // The provider closed as if it were done, with half a sentence, or half an event.
  for (const pieces of [[STREAM[0]], [STREAM[0], "data: {\"choices\":[{\"index\":0,\"del"], [STREAM[0], STREAM[2]]]) {
    const cut = await answers(pieces);
    assert.equal(cut.text, `${pieces.join("")}${brokenEvent()}`);
    assert.match(cut.log, / status=200 reason=stream-broken fault=provider \d+ms$/);
    // The error is an event of its own whatever stood before it, and no [DONE] follows.
    const last = cut.text.trim().split("\n\n").at(-1);
    assert.deepEqual(JSON.parse(last.replace(/^data: /, "")), {error: {message: RELAY_MESSAGES.brokeOff, type: "upstream_error", code: 502}});
  }
  for (const pieces of [STREAM, STREAM.slice(0, 2), STREAM.slice(0, 3), [STREAM[0], STREAM[3]], [STREAM[0], "data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\": \"length\"}]}"]]) {
    const whole = await answers(pieces);
    assert.equal(whole.text, pieces.join(""));
    assert.doesNotMatch(whole.log, /reason=/);
  }
});

test("no second try for what the provider refused itself, or for what the relay declines", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t);
  const refusals = [
    ["rate-limit", 429, 429, "account"], ["echo-key", 502, 401, "account"], [402, 502, 402, "account"], [403, 502, 403, "account"],
    [400, 502, 400, "relay"], [404, 502, 404, "relay"], [413, 502, 413, "relay"], [408, 502, 408, "provider"],
  ];
  for (const [mode, status, said, fault] of refusals) {
    provider.setMode(mode);
    const before = provider.requests.length;
    const refused = await chat(base);
    assert.equal(refused.status, status);
    assert.equal(refused.text, `${RELAY_MESSAGES.upstream(`HTTP ${said}`)}\n`);
    assert.equal(refused.headers["guild-relay-attempts"], undefined);
    assert.equal(provider.requests.length, before + 1, String(mode));
    assert.match(logs.at(-1), new RegExp(` status=${status} reason=upstream-${said} fault=${fault} \\d+ms$`));
  }
  assert.equal(relay.spend.spent, 0);
  // Nor do they use up what an address may have of failed tries.
  assert.equal(relay.failedTries.attempts.size, 0);
  relay.active = relay.maxConcurrent;
  const before = provider.requests.length;
  const busy = await chat(base);
  assertDeclined(busy, RELAY_MESSAGES.busy, "busy");
  assert.equal(busy.headers["guild-relay-attempts"], undefined);
  assert.equal(provider.requests.length, before);
});

test("a redirect from the provider is not followed and not asked again: the key and the visitor's words go to one address only", async (t) => {
  for (const status of [301, 302, 303, 307, 308]) {
    const elsewhere = [];
    const other = await listen(t, (request, response) => {
      elsewhere.push(request.url);
      response.end("here");
    });
    let asked = 0;
    const moved = await listen(t, (request, response) => {
      asked += 1;
      request.resume();
      response.writeHead(status, {"Location": other});
      response.end();
    });
    const {base, relay, logs} = await startRelay(t, {upstreamUrl: moved});
    const failed = await chat(base);
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream(`HTTP ${status}`)}\n`);
    assert.equal(failed.headers.location, undefined);
    assert.equal(failed.headers["guild-relay-attempts"], undefined);
    assert.deepEqual([asked, elsewhere.length], [1, 0]);
    assert.match(logs[0], new RegExp(` in=- out=- status=502 reason=upstream-${status} fault=provider \\d+ms$`));
    assert.deepEqual([relay.spend.spent, relay.spend.held, relay.active], [0, 0, 0]);
  }
});

test("each later try needs its own room under the day's money, in all and per address", async (t) => {
  const first = await startRelay(t);
  await chat(first.base);
  const estimate = estimateOf(first.provider);
  for (const [caps, why] of [[{dailyCap: 2 * estimate - 1}, "daily-cap"], [{addressCap: 2 * estimate - 1}, "address-cap"]]) {
    const spend = new RelaySpend(caps);
    const {base, provider, logs} = await startRelay(t, {spend: spend});
    provider.setMode("empty");
    const failed = await chat(base);
    // It was the provider that failed, and the sentence says so.
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream("no answer")}\n`);
    assert.equal(failed.headers["guild-relay-attempts"], undefined);
    assert.equal(provider.requests.length, 1, why);
    assert.match(logs[0], new RegExp(` status=502 reason=upstream-empty fault=provider no-retry=${why} \\d+ms$`));
    assert.equal(spend.spent, estimate);
    assert.equal(spend.held, 0);
    assertDeclined(await chat(base), RELAY_MESSAGES[why === "daily-cap" ? "dailyCap" : "addressCap"], why);
  }
  // With room for exactly two, two are asked, and never more is counted than the cap.
  const spend = new RelaySpend({dailyCap: 2 * estimate});
  const {base, provider} = await startRelay(t, {spend: spend});
  provider.setMode("empty");
  await chat(base);
  assert.equal(provider.requests.length, 2);
  assert.equal(spend.spent, 2 * estimate);
});

test("5xx tries are free up to a limit per address; past it each is counted whole and a call gets one try", async (t) => {
  const {base, relay, provider, logs, advance} = await startRelay(t, {
    failedTries: new MemoryAttemptCounter({limit: 4, windowMs: 600000}),
    addressOf: (request) => request.headers["x-test-address"] || "203.0.113.1",
  });
  provider.setMode("error");
  await chat(base);
  assert.deepEqual([provider.requests.length, relay.spend.spent], [3, 0]);
  const estimate = estimateOf(provider);
  // The fourth free try is this call's first; its second is past the limit, and its last.
  await chat(base);
  assert.deepEqual([provider.requests.length, relay.spend.spent], [5, estimate]);
  assert.match(logs[1], / in=- out=- \(estimated\) status=502 reason=upstream-500 fault=provider retry=upstream-500 no-retry=failed-tries \d+ms$/);
  await chat(base);
  assert.deepEqual([provider.requests.length, relay.spend.spent], [6, 2 * estimate]);
  assert.match(logs[2], / status=502 reason=upstream-500 fault=provider no-retry=failed-tries \d+ms$/);
  // The caller next door has its own.
  await chat(base, {}, {"X-Test-Address": "203.0.113.2"});
  assert.deepEqual([provider.requests.length, relay.spend.spent], [9, 2 * estimate]);
  // An answer needs none of it, and in ten minutes the limit starts again.
  provider.setMode("stream");
  assertServed(await chat(base));
  provider.setMode("error");
  advance(600001);
  await chat(base);
  assert.deepEqual([provider.requests.length, relay.spend.spent], [13, 2 * estimate + callCostNano(1200, 300)]);
  assert.equal(relay.spend.held, 0);
});

test("an outage uses up less of an address's day than before, and hammering it still ends at the address's share", () => {
  // A desk call of 40 KB, as the relay counts one it knows no better of.
  const estimate = estimateCostNano(40000);
  // Until 12/24 every call in an outage was counted twice whole: a round of 15 cost a quarter of
  // the address's dollar, and some 60 calls all of it. Ten calls of three tries are now free.
  assert.ok(15 * 2 * estimate > 0.2 * RELAY_ADDRESS_DAILY_CAP_NANO);
  assert.equal(RELAY_FAILED_TRY_LIMIT, 30);
  assert.equal(RELAY_FAILED_TRY_WINDOW_MINUTES, 10);
  assert.equal(RELAY_FAILED_TRY_LIMIT, 10 * (1 + RELAY_RETRY_PAUSES_MS.length));
  // A round of 15 in the same outage: five calls past the limit, one whole try each.
  assert.ok(5 * estimate < 0.05 * RELAY_ADDRESS_DAILY_CAP_NANO);
  // Someone who goes on asking pays whole for every call: the day's money for the address ends it
  // well before the day's calls do.
  assert.ok(RELAY_DAY_LIMIT * estimate > RELAY_ADDRESS_DAILY_CAP_NANO);
});

test("a call asked twice is one call of the visitor's: one of the burst's and one of the day's", async (t) => {
  const {base, provider} = await startRelay(t, {burst: new MemoryAttemptCounter({limit: 2, windowMs: 600000})});
  provider.setModes(["error", "stream", "error", "stream"]);
  assertServed(await chat(base));
  assertServed(await chat(base));
  assert.equal(provider.requests.length, 4);
  assertDeclined(await chat(base), RELAY_MESSAGES.burst, "burst");
});

test("what never reached the provider costs nothing; anything else the relay cannot rule out counts whole", async (t) => {
  const failure = (code) => async () => { throw Object.assign(new TypeError("fetch failed"), {cause: Object.assign(new Error(code), {code: code})}); };
  const real = await startRelay(t);
  await chat(real.base);
  const estimate = estimateOf(real.provider);
  for (const [code, cost] of [["ECONNREFUSED", 0], ["ENOTFOUND", 0], ["UND_ERR_CONNECT_TIMEOUT", 0], ["ECONNRESET", 3 * estimate], ["UND_ERR_SOCKET", 3 * estimate]]) {
    const {base, relay, logs} = await startRelay(t, {fetchImpl: failure(code)});
    assert.equal((await chat(base)).status, 502);
    assert.equal(relay.spend.spent, cost, code);
    assert.match(logs[0], /reason=upstream-unreachable fault=provider retry=upstream-unreachable,upstream-unreachable /);
  }
  // A real closed port, as Node's own fetch reports it.
  const gone = http.createServer();
  await new Promise((resolve) => gone.listen(0, "127.0.0.1", resolve));
  const {port} = gone.address();
  await new Promise((resolve) => gone.close(resolve));
  const {base, relay} = await startRelay(t, {upstreamUrl: `http://127.0.0.1:${port}/`});
  assert.equal((await chat(base)).status, 502);
  assert.equal(relay.spend.spent, 0);
});

/**
 * Post a chat and leave: close the visitor's connection when the time comes.
 *
 * :param base: The relay's base URL.
 * :param when: () => true once the visitor should leave.
 */
async function chatAndLeave(base, when) {
  const {hostname, port} = new URL(base);
  const request = http.request({hostname, port, path: "/llm/v1/chat/completions", method: "POST", headers: {"Content-Type": "application/json", Origin: PAGE}});
  request.on("error", () => {});
  request.on("response", (response) => {
    response.on("error", () => {});
    response.resume();
  });
  request.end(JSON.stringify(chatBody()));
  await until(when);
  request.destroy();
}

/**
 * Wait until something is so.
 *
 * :param check: () => true when it is.
 * :raises Error: When it is not so within 5 seconds.
 */
async function until(check) {
  for (const start = Date.now(); !check();) {
    assert.ok(Date.now() - start < 5000, "It never came about.");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("a visitor who leaves while the provider is silent: no second try, and the first is counted", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 60000});
  provider.setMode("silent");
  await chatAndLeave(base, () => provider.requests.length === 1);
  await until(() => logs.length === 1);
  assert.match(logs[0], / status=502 reason=stopped \d+ms$/);
  assert.equal(provider.requests.length, 1);
  assert.equal(relay.spend.spent, estimateOf(provider));
  assert.equal(relay.spend.held, 0);
  assert.equal(relay.active, 0);
});

test("the whole call has one time limit: it ends a stream that goes on, and leaves no room for a second try after it", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 60000, timeoutMs: 500});
  provider.setMode("silent");
  const failed = await chat(base);
  assert.equal(failed.status, 502);
  assert.equal(failed.text, `${RELAY_MESSAGES.upstream("no answer")}\n`);
  assert.equal(provider.requests.length, 1);
  assert.match(logs[0], /reason=upstream-timeout fault=provider \d+ms$/);
  assert.equal(relay.active, 0);
  provider.setMode("stall");
  assert.equal((await chat(base)).text, BROKEN);
  assert.equal(provider.requests.length, 2);
  assert.match(logs[1], /status=200 reason=stopped fault=provider \d+ms$/);
  assert.equal(relay.active, 0);
});

test("a provider that goes quiet after its headers is cut off though its body never hears the signal", {timeout: 20000}, async (t) => {
  // What Node's own fetch becomes after a garbage collection: a read that no signal ends.
  const deaf = (pieces) => {
    const seen = {asked: 0, hungUp: 0};
    seen.fetchImpl = async () => {
      seen.asked += 1;
      const body = new ReadableStream({
        start(controller) {
          for (const piece of pieces) {
            controller.enqueue(new TextEncoder().encode(piece));
          }
        },
        cancel() { seen.hungUp += 1; },
      });
      return new Response(body, {status: 200, headers: {"Content-Type": "text/event-stream"}});
    };
    return seen;
  };
  // No byte: the silence limit ends each of three tries.
  const quiet = deaf([]);
  const one = await startRelay(t, {fetchImpl: quiet.fetchImpl, silenceMs: 50});
  assert.equal((await chat(one.base)).status, 502);
  assert.match(one.logs[0], /reason=upstream-timeout fault=provider retry=upstream-timeout,upstream-timeout /);
  // Half a first event is no answer yet, and the visitor has seen nothing of it.
  const half = deaf([STREAM[0].slice(0, 20)]);
  const two = await startRelay(t, {fetchImpl: half.fetchImpl, silenceMs: 50});
  assert.equal((await chat(two.base)).status, 502);
  // The call's own limit comes first here, and then in the middle of an answer.
  const long = deaf([]);
  const three = await startRelay(t, {fetchImpl: long.fetchImpl, silenceMs: 60000, timeoutMs: 100});
  assert.equal((await chat(three.base)).status, 502);
  const stalled = deaf([STREAM[0]]);
  const four = await startRelay(t, {fetchImpl: stalled.fetchImpl, silenceMs: 60000, timeoutMs: 100});
  assert.equal((await chat(four.base)).text, BROKEN);
  // A visitor leaves before the first byte, and in the middle of an answer.
  const before = deaf([]);
  const five = await startRelay(t, {fetchImpl: before.fetchImpl, silenceMs: 60000});
  await chatAndLeave(five.base, () => before.asked === 1);
  await until(() => five.logs.length === 1);
  const during = deaf([STREAM[0]]);
  const six = await startRelay(t, {fetchImpl: during.fetchImpl, silenceMs: 60000});
  await chatAndLeave(six.base, () => during.asked === 1);
  await until(() => six.logs.length === 1);
  for (const [seen, tries, {relay}] of [[quiet, 3, one], [half, 3, two], [long, 1, three], [stalled, 1, four], [before, 1, five], [during, 1, six]]) {
    assert.deepEqual([seen.asked, seen.hungUp], [tries, tries], "Every answer that did not end is hung up on.");
    assert.deepEqual([relay.active, relay.spend.held], [0, 0]);
  }
});

test("the same over a real connection, with the garbage collected while the relay reads (QA 12/24: 301 seconds)", {timeout: 20000}, async (t) => {
  v8.setFlagsFromString("--expose_gc");
  const collect = vm.runInNewContext("gc");
  const collecting = setInterval(collect, 20);
  t.after(() => clearInterval(collecting));
  for (const [mode, options, tries] of [["headers-only", {silenceMs: 400}, 3], ["stall", {timeoutMs: 600}, 1], ["headers-only", {timeoutMs: 600}, 1]]) {
    const {base, relay, provider} = await startRelay(t, options);
    provider.setMode(mode);
    const answer = await chat(base);
    assert.equal(answer.status, mode === "stall" ? 200 : 502);
    assert.equal(provider.requests.length, tries);
    await until(() => provider.requests.every((request) => request.closed));
    assert.deepEqual([relay.active, relay.spend.held], [0, 0]);
  }
});

test("a call's place is free again however it ends: with one place, the next call is served", async (t) => {
  const endings = {
    "on the silence limit, three times": {modes: ["silent"], options: {silenceMs: 100}, tries: 3},
    "on the call's own limit, in a later try": {modes: ["error", "silent"], options: {silenceMs: 60000, timeoutMs: 300}, tries: 2},
    "on the call's own limit, in an answer": {modes: ["error", "stall"], options: {timeoutMs: 300}, tries: 2},
    "by the visitor, in a first try": {modes: ["headers-only"], tries: 1, leave: true},
    "by the visitor, in a later try": {modes: ["error", "headers-only"], tries: 2, leave: true},
    "by the visitor, in an answer": {modes: ["error", "stall"], tries: 2, leave: true},
    "by the visitor, in a pause": {modes: ["error"], options: {retryPausesMs: [60000, 60000], firstByteMs: 600000, timeoutMs: 600000}, tries: 1, leave: true},
    "by the provider, three errors": {modes: ["error"], tries: 3},
    "by the provider, in an answer": {modes: ["error", "partial"], tries: 2},
    "by a redirect": {modes: ["redirect to http://127.0.0.1:1/"], tries: 1},
  };
  for (const [name, {modes, options, tries, leave}] of Object.entries(endings)) {
    const {base, relay, provider, logs} = await startRelay(t, Object.assign({maxConcurrent: 1}, options));
    provider.setModes(modes);
    if (leave) {
      await chatAndLeave(base, () => provider.requests.length === tries && relay.active === 1);
      await until(() => logs.length === 1);
    } else {
      await chat(base);
    }
    assert.equal(provider.requests.length, tries, name);
    assert.deepEqual([relay.active, relay.spend.held, logs.length], [0, 0, 1], name);
    await until(() => provider.requests.every((request, index) => request.closed || !["silent", "headers-only", "stall"].includes(modes[Math.min(index, modes.length - 1)])));
    provider.setMode("stream");
    const next = await chat(base);
    assert.equal(next.text, STREAM.join(""), name);
    assertServed(next);
  }
});

test("the relay's times: the first byte comes before the organizers' check and a proxy give up at 60 seconds, and a whole call ends before the desk's 90", async () => {
  const {MemberCalls} = await import("../../../sites/desk/js/member-calls.js");
  assert.equal(RELAY_SILENCE_TIMEOUT_MS, 25000);
  assert.deepEqual(RELAY_RETRY_PAUSES_MS, [2000, 10000]);
  assert.equal(RELAY_FIRST_BYTE_MS, 55000);
  assert.ok(2 * RELAY_SILENCE_TIMEOUT_MS + RELAY_RETRY_PAUSES_MS[0] <= RELAY_FIRST_BYTE_MS, "Two silent tries fit whole.");
  assert.ok(RELAY_FIRST_BYTE_MS < 60000);
  assert.ok(RELAY_UPSTREAM_TIMEOUT_MS - RELAY_FIRST_BYTE_MS >= 20000, "The latest answer still has 20 seconds to stream.");
  assert.ok(RELAY_UPSTREAM_TIMEOUT_MS < MemberCalls.TIME_LIMIT_MS);
  // With a second provider: longer than an ordinary whole call, and room for all three tries.
  assert.equal(RELAY_SWITCH_MS, 8000);
  assert.ok(RELAY_SWITCH_MS > RELAY_MIN_TRY_MS);
  assert.ok(RELAY_SWITCH_MS + RELAY_SILENCE_TIMEOUT_MS + RELAY_RETRY_PAUSES_MS[0] + RELAY_MIN_TRY_MS <= RELAY_FIRST_BYTE_MS);
  assert.equal(RELAY_AWAY_MS, 60000);
});

/**
 * Walk through the tries of a provider that fails the same way each time, as chat() does, with
 * the policy's own times and no waiting.
 *
 * :param relay: The relay.
 * :param failure: What ask() returned each time.
 * :param lasts: How long each try takes, or Infinity for as long as it may.
 * :return: [[host, second it was sent, seconds it may stay silent], ...] and the second it ended.
 */
function schedule(relay, failure, lasts) {
  const steps = [];
  let elapsed = 0;
  let next = {provider: relay.provider, pauseMs: 0, silenceMs: relay.backup ? relay.switchMs : relay.silenceMs};
  const first = {provider: relay.provider, passes: failure.kind === "failed" || failure.status >= 500};
  while (next) {
    elapsed += next.pauseMs;
    steps.push([next.provider.host, elapsed / 1000, next.silenceMs / 1000]);
    elapsed += Math.min(lasts, next.silenceMs);
    next = relay.next(failure, {provider: next.provider, first: first, tries: steps.length, elapsedMs: elapsed, again: true});
  }
  return {steps: steps, ends: elapsed / 1000};
}

test("the schedule: tries at 0, 2 and 12 seconds after quick errors, two whole ones for a silent provider, never past 55 seconds", () => {
  const silent = {kind: "failed", reason: "upstream-timeout", sent: true};
  const error = {kind: "refused", status: 503, reason: "upstream-503"};
  const alone = new LlmRelay({apiKey: "x", log: () => {}});
  const host = "api.otari.ai";
  assert.deepEqual(schedule(alone, error, 0), {steps: [[host, 0, 25], [host, 2, 25], [host, 12, 25]], ends: 12});
  assert.deepEqual(schedule(alone, silent, Infinity), {steps: [[host, 0, 25], [host, 27, 25]], ends: 52});
  // Errors that take 10 seconds to come leave the third try what is left.
  assert.deepEqual(schedule(alone, error, 10000), {steps: [[host, 0, 25], [host, 12, 25], [host, 32, 23]], ends: 42});
  // A second provider is asked at once after an error, or after 8 seconds of silence; when it
  // fails too, the first has one more try.
  const both = new LlmRelay({apiKey: "x", log: () => {}, backup: {upstreamUrl: "https://second.example/v1/chat/completions", apiKey: "y", model: "m", price: {}}});
  assert.deepEqual(schedule(both, error, 0), {steps: [[host, 0, 8], ["second.example", 0, 25], [host, 2, 25]], ends: 2});
  assert.deepEqual(schedule(both, silent, Infinity), {steps: [[host, 0, 8], ["second.example", 8, 25], [host, 35, 20]], ends: 55});
  // What will not pass by itself is not asked of the first again.
  assert.deepEqual(schedule(both, {kind: "refused", status: 402}, 0).steps, [[host, 0, 8], ["second.example", 0, 25]]);
});

test("the start of a 200: an error, a page that is no chat and a comment are no answer; anything else is passed on", () => {
  const error = (value) => `data: ${JSON.stringify(value)}\n\n`;
  assert.deepEqual(firstEvent(error({error: {message: "Provider returned error", code: 502}}), false), {status: 502});
  assert.deepEqual(firstEvent(error({error: {message: "x", code: "server_error"}}), false), {status: 0});
  assert.deepEqual(firstEvent(error({error: "x"}), false), {status: 0});
  assert.deepEqual(firstEvent(`event: error\nid: 1\n${error({type: "error", message: "x"})}`, false), {status: 0});
  assert.deepEqual(firstEvent(JSON.stringify({error: {message: "x", code: 429}}, null, 2), true), {status: 429});
  // Not all there yet.
  for (const text of ["", "da", "data: {\"err", "\n\n", "event: error\n", "{\n  \"error\": {", ": keep-alive\n\n", ": keep", "<html>\n<title>"]) {
    assert.equal(firstEvent(text, false), undefined, JSON.stringify(text));
  }
  assert.equal(firstEvent(": keep-alive\n\n", true), undefined, "And nothing follows: it is empty.");
  // An answer, whatever came before it; an event that is no JSON; a chat reply in one JSON body.
  for (const text of [STREAM[0], `: keep-alive\n\n${STREAM[0]}`, `${STREAM[0]}data: [DONE]\n\n`, error({error: null, choices: [{delta: {content: "x"}}]}), `data: ${"x".repeat(70000)}`]) {
    assert.equal(firstEvent(text, false), null, text.slice(0, 40));
  }
  // The end of an answer with no answer before it: an empty one, and nothing more to wait for.
  for (const text of ["data: [DONE]\n\n", "data:[DONE]\n", ": keep-alive\n\ndata: [DONE]\n\n"]) {
    assert.deepEqual(firstEvent(text, false), {status: 0, empty: true}, JSON.stringify(text));
  }
  assert.equal(firstEvent(JSON.stringify({choices: [{message: {content: "Hello"}}]}, null, 2), true), null);
  assert.deepEqual(firstEvent("<html>busy</html>", true), {status: 0});
  assert.equal(faultOf({kind: "failed", status: 429}), "account");
  assert.equal(faultOf({kind: "failed", status: 0}), "provider");
});

/**
 * The first event of a chat stream as most providers send it: a role and nothing said.
 */
const ROLE = `data: ${JSON.stringify({id: "c1", model: MODEL, choices: [{index: 0, delta: {role: "assistant", content: ""}, finish_reason: null}]})}\n\n`;

/**
 * A provider that writes the given pieces, a moment apart so that each is a chunk of its own.
 *
 * :param t: The test context.
 * :param pieces: The pieces.
 * :param ends: False to leave the line open after them.
 * :return: Its URL.
 */
async function providerOf(t, pieces, ends = true) {
  return await listen(t, async (request, response) => {
    request.resume();
    response.writeHead(200, {"Content-Type": "text/event-stream"});
    for (const piece of pieces) {
      response.write(piece);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (ends) {
      response.end();
    }
  });
}

test("a role and then silence is no answer: the second provider serves the call", async (t) => {
  const {base, relay, second, logs} = await startWithBackup(t, {upstreamUrl: await providerOf(t, [ROLE], false), switchMs: 200});
  const answer = await chat(base);
  assert.equal(answer.text, STREAM.join(""));
  assert.equal(answer.headers["guild-relay-attempts"], "2");
  assert.equal(answer.headers["guild-relay-provider"], new URL(second.url).host);
  assert.match(logs[0], / status=200 retry=upstream-timeout provider=/);
  assert.deepEqual([relay.spend.held, relay.active], [0, 0]);
});

test("a role, then words: the visitor gets every byte the provider sent, in order, also of an event split in two", async (t) => {
  const usageOnly = STREAM[2];
  const pieces = [ROLE, ": keep-alive\n\n", usageOnly.slice(0, 17), usageOnly.slice(17), STREAM[0].slice(0, 30), STREAM[0].slice(30), STREAM[1], STREAM[3]];
  const {base} = await startRelay(t, {upstreamUrl: await providerOf(t, pieces)});
  const answer = await chat(base);
  assert.equal(answer.text, pieces.join(""));
  assert.equal(answer.headers["guild-relay-attempts"], undefined);
});

test("a role and then an error event is a failure with its status", async (t) => {
  const error = `data: ${JSON.stringify({error: {message: "upstream exploded", code: 429}})}\n\n`;
  const {base, logs} = await startRelay(t, {upstreamUrl: await providerOf(t, [ROLE, error])});
  const answer = await chat(base);
  assert.equal(answer.status, 502);
  assert.match(logs[0], / status=502 reason=upstream-error-event-429 fault=account \d+ms$/);
});

test("only empty events, ended by [DONE] or by the close, are an empty answer", async (t) => {
  for (const pieces of [[ROLE, STREAM[2], "data: [DONE]\n\n"], [ROLE, STREAM[2]]]) {
    const {base, logs} = await startRelay(t, {upstreamUrl: await providerOf(t, pieces)});
    const answer = await chat(base);
    assert.equal(answer.status, 502);
    assert.match(logs[0], / reason=upstream-empty fault=provider retry=upstream-empty,upstream-empty \d+ms$/);
  }
});

test("what begins an answer: words, reasoning, a refusal, a tool call or a finish_reason; a role, an empty delta or usage alone does not", () => {
  const event = (value) => `data: ${JSON.stringify(value)}\n\n`;
  const delta = (value, finish = null) => event({choices: [{index: 0, delta: value, finish_reason: finish}]});
  const call = {tool_calls: [{index: 0, id: "t1", type: "function", function: {name: "get_board_state", arguments: ""}}]};
  for (const text of [delta({content: "Hi"}), delta({reasoning_content: "Hm"}), delta({reasoning: "Hm"}), delta({refusal: "No"}),
    delta(call), delta({role: "assistant", content: null, ...call}), delta({}, "stop")]) {
    assert.equal(firstEvent(`${ROLE}${text}`, false), null, text);
  }
  for (const text of [ROLE, delta({}), delta({role: "assistant"}), delta({content: null, tool_calls: []}), STREAM[2], event({choices: []}), "data:\n\n"]) {
    assert.equal(firstEvent(text, false), undefined, text);
    assert.equal(firstEvent(`${ROLE}${text}`, false), undefined, text);
  }
  assert.deepEqual(firstEvent(`${ROLE}data: [DONE]\n\n`, false), {status: 0, empty: true});
  assert.deepEqual(firstEvent(`${ROLE}${event({error: {code: 503}})}`, false), {status: 503});
  assert.equal(firstEvent(`${ROLE}data: ${"x".repeat(70000)}`, false), null, "the guard on what is read stays");
});

test("a second provider: asked as soon as the first brought no byte in time or failed, by its own key and model, and the answer and the log name it", async (t) => {
  for (const modes of [["error"], ["drop"], ["silent"], ["headers-only"], ["comments"], ["empty"], ["error-event"], ["rate-limit"], ["echo-key"], [402], [404], ["redirect to http://127.0.0.1:1/"]]) {
    const {base, relay, provider, second, logs} = await startWithBackup(t, {switchMs: 100});
    const tries = 2;
    provider.setModes(modes);
    const answer = await chat(base, {}, {Authorization: `Bearer ${VISITOR_KEY}`, Cookie: "a=b"});
    const name = String(modes);
    assertServed(answer);
    assert.equal(answer.text, STREAM.join(""), name);
    assert.equal(provider.requests.length, tries - 1, name);
    assert.equal(second.requests.length, 1, name);
    assert.equal(answer.headers["guild-relay-attempts"], String(tries), name);
    assert.equal(answer.headers["guild-relay-provider"], new URL(second.url).host, name);
    assert.equal(answer.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit, Guild-Relay-Attempts, Guild-Relay-Provider", name);
    // The same request, but for the model; its own key, and nothing of the browser's.
    const [sent] = second.requests;
    assert.deepEqual(sent.body, Object.assign({}, provider.requests[0].body, {model: BACKUP_MODEL}), name);
    assert.equal(sent.headers.authorization, `Bearer ${BACKUP_KEY}`, name);
    assert.equal(sent.headers.cookie, undefined, name);
    assert.ok(!JSON.stringify([provider.requests, answer.headers, logs]).includes(BACKUP_KEY), name);
    assert.match(logs[0], new RegExp(` model=${BACKUP_MODEL} in=1200 out=300 status=200 retry=\\S+ provider=${new URL(second.url).host} \\d+ms$`), name);
    // The day's money counts it at its own price: $1 and $2 a million tokens here.
    const lost = ["drop", "silent", "headers-only", "comments", "empty", "error-event"].includes(modes[0]) ? estimateOf(provider) : 0;
    assert.equal(relay.spend.spent, lost + 1200 * 1000 + 300 * 2000, name);
    assert.deepEqual([relay.spend.held, relay.active], [0, 0], name);
  }
});

test("a second provider is left alone when the first answers, breaks off an answer or refuses the request itself", async (t) => {
  const {base, provider, second, logs} = await startWithBackup(t);
  const host = new URL(provider.url).host;
  const fine = await chat(base);
  assert.equal(fine.text, STREAM.join(""));
  assert.equal(fine.headers["guild-relay-provider"], host);
  assert.match(logs[0], new RegExp(` model=${MODEL} in=1200 out=300 status=200 provider=${host} \\d+ms$`));
  provider.setMode("partial");
  const cut = await chat(base);
  assert.equal(cut.text, BROKEN);
  assert.equal(cut.headers["guild-relay-provider"], host);
  for (const status of [400, 413, 422]) {
    provider.setMode(status);
    assert.equal((await chat(base)).status, 502);
  }
  assert.equal(second.requests.length, 0);
});

test("both providers fail: the first once more and no further, the same sentence as ever, and the money under the same limits", async (t) => {
  const {base, relay, provider, second, logs} = await startWithBackup(t);
  provider.setMode("error");
  second.setMode(503);
  const failed = await chat(base);
  assert.equal(failed.status, 502);
  assert.equal(failed.text, `${RELAY_MESSAGES.upstream("HTTP 500")}\n`);
  assert.equal(failed.headers["guild-relay-provider"], undefined, "No provider's answer.");
  assert.deepEqual([provider.requests.length, second.requests.length], [2, 1]);
  assert.match(logs[0], new RegExp(` status=502 reason=upstream-500 fault=provider retry=upstream-500,upstream-503 provider=${new URL(provider.url).host} \\d+ms$`));
  assert.deepEqual([relay.spend.spent, relay.spend.held, relay.active], [0, 0, 0]);
  // Neither served it, so the next call begins with the first as ever.
  assert.equal(relay.lead().provider, relay.provider);
  // The first may be well again by then: its third try is the answer.
  provider.setModes(["error", "stream"]);
  const third = await chat(base);
  assert.deepEqual([third.status, third.headers["guild-relay-attempts"], third.headers["guild-relay-provider"]], [200, "3", new URL(provider.url).host]);
  // A refusal of the account will not pass: the first is not asked again.
  provider.setMode(402);
  provider.requests.length = 0;
  assert.equal((await chat(base)).status, 502);
  assert.equal(provider.requests.length, 1);
  // No room for its dearer estimate: it is not asked, and the log says why.
  const poor = await startWithBackup(t, {spend: new RelaySpend({addressCap: estimateOf(provider)})});
  poor.provider.setMode("error");
  assert.equal((await chat(poor.base)).status, 502);
  assert.deepEqual([poor.provider.requests.length, poor.second.requests.length], [1, 0]);
  assert.match(poor.logs[0], new RegExp(` fault=provider no-retry=address-cap provider=${new URL(poor.provider.url).host} \\d+ms$`));
});

test("an ordinary slow start is not taken from the first provider, and a stream that stops after its first byte is never repeated", async (t) => {
  const {base, provider, second} = await startWithBackup(t, {switchMs: 400, timeoutMs: 700});
  assert.equal((await chat(base)).headers["guild-relay-provider"], new URL(provider.url).host);
  provider.setMode("stall");
  const cut = await chat(base);
  assert.equal(cut.text, BROKEN);
  assert.equal(second.requests.length, 0);
});

test("after the second provider stood in, calls begin with it for a minute; then one call tries the first again", async (t) => {
  const {base, relay, provider, second, logs, advance} = await startWithBackup(t, {switchMs: 80});
  const [one, two] = [provider, second].map((each) => new URL(each.url).host);
  const asked = () => {
    const counts = [provider.requests.length, second.requests.length];
    provider.requests.length = 0;
    second.requests.length = 0;
    return counts;
  };
  provider.setMode("silent");
  // Three calls at once meet the silence, and each is served by the second.
  const answers = await Promise.all([chat(base), chat(base), chat(base)]);
  assert.deepEqual(answers.map((answer) => [answer.status, answer.headers["guild-relay-attempts"], answer.headers["guild-relay-provider"]]), Array(3).fill([200, "2", two]));
  assert.deepEqual(asked(), [3, 3]);
  // The calls of the next minute do not wait for the first: one try, no such header, no retry=.
  for (const ms of [0, 30000, 29000]) {
    advance(ms);
    const next = await chat(base);
    assert.deepEqual([next.headers["guild-relay-attempts"], next.headers["guild-relay-provider"]], [undefined, two]);
    assert.match(logs.at(-1), new RegExp(` model=${BACKUP_MODEL} in=1200 out=300 status=200 provider=${two} \\d+ms$`));
  }
  assert.deepEqual(asked(), [0, 3]);
  // The minute is over (it does not grow with the calls the second serves): one call tries the
  // first while the others go on with the second, and since it is still silent, another minute.
  advance(1000);
  const later = await Promise.all([chat(base), chat(base), chat(base)]);
  assert.deepEqual(later.map((answer) => answer.headers["guild-relay-provider"]), [two, two, two]);
  assert.deepEqual(asked(), [1, 3]);
  advance(59000);
  await chat(base);
  assert.deepEqual(asked(), [0, 1]);
  // Well again: the call that tries it is served by it, and so is every call after.
  provider.setMode("stream");
  advance(1000);
  assert.equal((await chat(base)).headers["guild-relay-provider"], one);
  assert.equal((await chat(base)).headers["guild-relay-provider"], one);
  assert.deepEqual(asked(), [2, 0]);
  assert.deepEqual([relay.awayUntil, relay.probing, relay.active, relay.spend.held], [0, false, 0, 0]);
});

test("while the second provider is asked first, its own failure goes to the first at once, which then leads again", async (t) => {
  const {base, relay, provider, second, logs} = await startWithBackup(t);
  const one = new URL(provider.url).host;
  provider.setModes(["error", "stream"]);
  await chat(base);
  assert.equal(relay.lead().provider, relay.backup);
  // A 400 of the second's may be its own dialect: the first is asked all the same.
  second.setModes([400, "stream"]);
  const answer = await chat(base);
  assert.deepEqual([answer.status, answer.headers["guild-relay-attempts"], answer.headers["guild-relay-provider"]], [200, "2", one]);
  assert.match(logs.at(-1), / retry=upstream-400 provider=/);
  assert.equal(relay.lead().provider, relay.provider);
  // The first refuses the request itself: nobody else is asked, and the lead stays.
  provider.setMode(400);
  second.requests.length = 0;
  assert.equal((await chat(base)).status, 502);
  assert.equal(second.requests.length, 0);
  assert.equal(relay.lead().provider, relay.provider);
});

test("a visitor who leaves the call that tries the first provider again leaves the next one to try it", async (t) => {
  const {base, relay, provider, advance} = await startWithBackup(t, {switchMs: 5000});
  provider.setModes(["error", "silent", "stream"]);
  await chat(base);
  advance(60000);
  await new Promise((resolve) => {
    const request = http.request(`${base}/llm/v1/chat/completions`, {method: "POST", headers: {"Content-Type": "application/json", Origin: PAGE}});
    request.on("error", resolve);
    request.end(JSON.stringify(chatBody()));
    const wait = setInterval(() => {
      if (provider.requests.length === 2) {
        clearInterval(wait);
        assert.equal(relay.probing, true);
        assert.equal(relay.lead().provider, relay.backup, "Two calls try it at once.");
        request.destroy();
      }
    }, 5);
  });
  while (relay.active) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(relay.probing, false);
  assert.equal((await chat(base)).headers["guild-relay-provider"], new URL(provider.url).host);
});

test("a second provider comes from five variables, all or none, with a key of its own", async () => {
  const all = {
    LLM_RELAY_BACKUP_URL: "https://second.example/v1/chat/completions",
    LLM_RELAY_BACKUP_KEY_VARIABLE: "SECOND_KEY",
    LLM_RELAY_BACKUP_MODEL: BACKUP_MODEL,
    LLM_RELAY_BACKUP_INPUT_PRICE: "0.25",
    LLM_RELAY_BACKUP_OUTPUT_PRICE: "2",
    SECOND_KEY: ` ${BACKUP_KEY} `,
  };
  const set = LlmRelay.fromEnvironment(all);
  assert.deepEqual([set.backup.upstreamUrl, set.backup.apiKey, set.backup.model], [all.LLM_RELAY_BACKUP_URL, BACKUP_KEY, BACKUP_MODEL]);
  // $0.25 and $2 for a million tokens each way, and five times that for a prompt past 100,000.
  assert.equal(callCostNano(1e5, 1e6, set.backup.price), 0.025e9 + 2e9);
  assert.equal(callCostNano(1e6, 1e6, set.backup.price), 5 * 2.25e9);
  // Claude Haiku 5.5 at its maker's costs what it costs here.
  const maker = LlmRelay.backupFrom(Object.assign({}, all, {LLM_RELAY_BACKUP_INPUT_PRICE: "0.10", LLM_RELAY_BACKUP_OUTPUT_PRICE: "0.50"}));
  for (const [input, output] of [[41000, 8192], [250000, 900]]) {
    assert.equal(callCostNano(input, output, maker.price), callCostNano(input, output));
  }
  assert.match(set.describe("http://x/llm/v1"), / When that provider fails: made-up\/second-model through second\.example, key from SECOND_KEY\.$/);
  assert.doesNotMatch(set.describe("http://x/llm/v1"), new RegExp(BACKUP_KEY));
  // Set, but its key is not there: not asked, and the start-up line says so.
  const keyless = LlmRelay.fromEnvironment(Object.assign({}, all, {SECOND_KEY: ""}));
  assert.equal(keyless.backup, null);
  assert.match(keyless.describe("http://x/llm/v1"), /but not now, as it has no key \(SECOND_KEY is not set\)\.$/);
  for (const name of Object.keys(all).filter((each) => each.startsWith("LLM_"))) {
    assert.throws(() => LlmRelay.fromEnvironment(Object.assign({}, all, {[name]: ""})), new RegExp(`not set: ${name}\\.`));
  }
  for (const [name, value] of [["LLM_RELAY_BACKUP_URL", "http://second.example/"], ["LLM_RELAY_BACKUP_KEY_VARIABLE", BACKUP_KEY], ["LLM_RELAY_BACKUP_INPUT_PRICE", "cheap"], ["LLM_RELAY_BACKUP_OUTPUT_PRICE", "-1"],
    ["LLM_RELAY_BACKUP_INPUT_PRICE", "0"], ["LLM_RELAY_BACKUP_OUTPUT_PRICE", "0.00"], ["LLM_RELAY_BACKUP_URL", "second.example"], ["LLM_RELAY_UPSTREAM_URL", "not a url"]]) {
    assert.throws(() => LlmRelay.fromEnvironment(Object.assign({}, all, {[name]: value})), (error) => error.message.includes(name) && !error.message.includes(BACKUP_KEY));
  }
});

test("with no second provider set, an answer, a refusal and the start-up line are to the byte what they were", async (t) => {
  const {base, provider, relay, logs} = await startRelay(t, {backup: LlmRelay.backupFrom({})});
  assert.equal(relay.backup, null);
  const raw = async () => {
    const {port} = new URL(base);
    const body = JSON.stringify(chatBody());
    const socket = net.connect(Number(port), "127.0.0.1");
    socket.write(`POST /llm/v1/chat/completions HTTP/1.1\r\nHost: relay\r\nOrigin: ${PAGE}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
    let text = "";
    for await (const chunk of socket) {
      text += chunk;
    }
    const [head, ...rest] = text.split("\r\n\r\n");
    return {head: head.replace(/\r\nDate: [^\r]+/, "").split("\r\n"), body: rest.join("\r\n\r\n")};
  };
  // Pinned from the relay as it was deployed on 12/24 (commit c3d4f56).
  const shared = ["Cache-Control: no-store", "X-Content-Type-Options: nosniff", "Vary: Origin", `Access-Control-Allow-Origin: ${PAGE}`, "Access-Control-Expose-Headers: Retry-After, Guild-Relay-Limit", "Connection: close", "Transfer-Encoding: chunked"];
  const answer = await raw();
  assert.deepEqual(answer.head, ["HTTP/1.1 200 OK", "Content-Type: text/event-stream", ...shared]);
  assert.equal(answer.body.replace(/(^|\r\n)[0-9a-f]+\r\n/g, "").replace(/\r\n/g, ""), STREAM.join(""));
  assert.match(logs[0], /^relay 2026-12-10T12:00:00\.000Z caller=[0-9a-f]{12} model=anthropic\/claude-haiku-5\.5 in=1200 out=300 status=200 \d+ms$/);
  provider.setMode("rate-limit");
  const refused = await raw();
  assert.deepEqual(refused.head, ["HTTP/1.1 429 Too Many Requests", "Content-Type: text/plain; charset=utf-8", ...shared]);
  assert.ok(refused.body.includes(RELAY_MESSAGES.upstream("HTTP 429")));
  assert.equal(relay.describe("http://127.0.0.1:8090/llm/v1"),
    `Model relay at http://127.0.0.1:8090/llm/v1: ${MODEL} through ${new URL(provider.url).host}, key from OTARI_API_KEY; pages from ${PAGE}, http://localhost:8081.`);
});

test("a provider's failure stays an error, with no Guild-Relay-Limit: it is not the allowance", async (t) => {
  const {base, provider, logs} = await startRelay(t);
  for (const [mode, status, said] of [["error", 502, "HTTP 500"], ["rate-limit", 429, "HTTP 429"]]) {
    provider.setMode(mode);
    const failed = await chat(base);
    assert.equal(failed.status, status);
    assert.match(failed.headers["content-type"], /^text\/plain/);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream(said)}\n`);
    assert.equal(failed.headers["guild-relay-limit"], undefined);
    assert.match(logs.at(-1), new RegExp(`status=${status} reason=upstream-`));
  }
  const down = await startRelay(t, {fetchImpl: async () => { throw new TypeError("fetch failed"); }});
  const silent = await chat(down.base);
  assert.equal(silent.status, 502);
  assert.equal(silent.text, `${RELAY_MESSAGES.upstream("no answer")}\n`);
  assert.equal(silent.headers["guild-relay-limit"], undefined);
});

test("each reason the relay declines a chat for: 200, the streamed sentence and the header; nothing is sent, spent or counted, and a visitor's key goes nowhere", async (t) => {
  assert.deepEqual(Object.keys(DECLINED_STATES).sort(), Object.keys(RELAY_LIMITS).sort());
  for (const [reason, state] of Object.entries(DECLINED_STATES)) {
    const {base, relay, provider, logs} = await startRelay(t, state.options());
    if (state.prepare) {
      state.prepare(relay);
    }
    const active = relay.active;
    const answer = await chat(base, {}, {Authorization: `Bearer ${VISITOR_KEY}`, Cookie: `key=${VISITOR_KEY}`, "X-Api-Key": VISITOR_KEY});
    assertDeclined(answer, state.sentence, RELAY_LIMITS[reason], reason);
    // Only the relay with no key has no time to try again.
    assert.equal(Number(answer.headers["retry-after"]) > 0, reason !== "not-configured", reason);
    assert.equal(provider.requests.length, 0, reason);
    assert.deepEqual([relay.spend.spent, relay.spend.held, relay.spend.callers.size], [0, 0, 0], reason);
    assert.deepEqual([relay.burst.attempts.size, relay.day.attempts.size], [0, 0], reason);
    assert.equal(relay.active, active, reason);
    assert.equal(logs.length, 1, reason);
    assert.match(logs[0], new RegExp(` model=${MODEL.replace(/[./]/g, "\\$&")} in=- out=- status=200 reason=${reason} \\d+ms$`));
    for (const text of [answer.text, JSON.stringify(answer.headers), ...logs]) {
      for (const secret of [VISITOR_KEY, SERVER_KEY, "PURPLE", "127.0.0.1:"]) {
        assert.ok(!text.replaceAll(PAGE, "").includes(secret), `${reason}: ${secret} is in ${text}`);
      }
    }
  }
});

test("a request the relay does not take keeps its 4xx, whatever the allowance is", async (t) => {
  for (const reason of Object.keys(DECLINED_STATES)) {
    const state = DECLINED_STATES[reason];
    const {base, relay, provider} = await startRelay(t, Object.assign({maxBody: 2000}, state.options()));
    if (state.prepare) {
      state.prepare(relay);
    }
    const post = (body, headers = {}) => call(base, "/llm/v1/chat/completions", {body: body, headers: Object.assign({Origin: PAGE}, headers)});
    const refusals = [
      [await post(chatBody({model: "other/model"})), 400, RELAY_MESSAGES.model(RELAY_MODELS)],
      [await post(chatBody({stream: false})), 400, RELAY_MESSAGES.stream],
      [await post(chatBody({messages: []})), 400, RELAY_MESSAGES.messages],
      [await post("not json"), 400, RELAY_MESSAGES.badJson],
      [await post(chatBody({messages: [{role: "user", content: "x".repeat(3000)}]})), 413, RELAY_MESSAGES.tooLarge],
      [await post(chatBody(), {Origin: FOREIGN}), 403, RELAY_MESSAGES.origin],
      [await call(base, "/llm/v1/chat/completions", {headers: {Origin: PAGE}}), 405, RELAY_MESSAGES.method("POST")],
      [await call(base, "/llm/v1/embeddings", {body: chatBody(), headers: {Origin: PAGE}}), 404, RELAY_MESSAGES.notFound],
    ];
    for (const [answer, status, sentence] of refusals) {
      assert.equal(answer.status, status, `${reason}: ${sentence}`);
      assert.equal(answer.text, `${sentence}\n`, reason);
      assert.match(answer.headers["content-type"], /^text\/plain/, reason);
      assert.equal(answer.headers["guild-relay-limit"], undefined, `${reason}: ${sentence}`);
    }
    assert.equal(provider.requests.length, 0, reason);
  }
});

test("one address cannot spend more than its share of the day", async (t) => {
  const perCall = callCostNano(1200, 300);
  const estimate = estimateCostNano(Buffer.byteLength(JSON.stringify(chatBody())));
  const spend = new RelaySpend({dailyCap: RELAY_DAILY_CAP_NANO, addressCap: perCall + estimate - 1});
  const {base} = await startRelay(t, {spend: spend});
  assertServed(await chat(base));
  const over = await chat(base);
  assertDeclined(over, RELAY_MESSAGES.addressCap, "address-cap");
  assert.ok(Number(over.headers["retry-after"]) > 0);
  // Another address still gets its share.
  const other = new RelaySpend({dailyCap: RELAY_DAILY_CAP_NANO, addressCap: perCall + estimate - 1});
  assert.deepEqual(other.hold("a", perCall, new Date()), {ok: true});
  assert.deepEqual(other.hold("b", perCall, new Date()), {ok: true});
});

test("an IPv6 network is one caller for every relay limit: changing the address inside its first 64 bits gains nothing", async (t) => {
  const perCall = callCostNano(1200, 300);
  const estimate = estimateCostNano(Buffer.byteLength(JSON.stringify(chatBody())));
  const limits = {
    "burst": () => ({burst: new MemoryAttemptCounter({limit: 2, windowMs: 600000})}),
    "day": () => ({day: new MemoryAttemptCounter({limit: 2, windowMs: 24 * 3600000})}),
    "address-cap": () => ({spend: new RelaySpend({addressCap: perCall * 2 + estimate - 1})}),
  };
  for (const [name, options] of Object.entries(limits)) {
    const {base, provider, logs} = await startRelay(t, Object.assign({addressOf: (request) => request.headers["x-test-address"]}, options()));
    const from = (address) => chat(base, {}, {"X-Test-Address": address});
    // Served, not declined: a declined chat has status 200 too, and the header.
    const served = async (address) => assert.equal((await from(address)).headers["guild-relay-limit"], undefined, `${name}: ${address}`);
    await served("2001:db8:1:2::1");
    await served("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    const over = await from("2001:DB8:1:2::3");
    assert.equal(over.headers["guild-relay-limit"], name);
    assert.equal(provider.requests.length, 2, name);
    assert.equal(new Set(logs.map((line) => /caller=(\S+)/.exec(line)[1])).size, 1, "the log shows one caller");
    // The network next door has its own count.
    await served("2001:db8:1:3::1");
    // An IPv4 address is one caller however it is written.
    await served("203.0.113.7");
    await served("::ffff:203.0.113.7");
    assert.equal((await from("::ffff:cb00:7107")).headers["guild-relay-limit"], name);
    await served("203.0.113.8");
  }
});

test("through the arbiter's server, the relay counts the proxy's header by network", async (t) => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const provider = await fakeProvider(t);
  const relay = new LlmRelay({
    upstreamUrl: provider.url,
    apiKey: SERVER_KEY,
    allowedOrigins: [PAGE],
    addressOf: (request) => callerAddress(request, "fly-client-ip"),
    burst: new MemoryAttemptCounter({limit: 1, windowMs: 600000}),
    log: () => {},
  });
  const base = await listen(t, createArbiterHandler(Object.assign(makeDeps(keys, web), {relay: relay})));
  assert.equal((await chat(base, {}, {"Fly-Client-IP": "2001:db8:1:2::1"})).text, STREAM.join(""));
  assertDeclined(await chat(base, {}, {"Fly-Client-IP": "2001:db8:1:2::2"}), RELAY_MESSAGES.burst, "burst");
  assert.equal((await chat(base, {}, {"Fly-Client-IP": "2001:db8:1:3::1"})).text, STREAM.join(""));
});

test("the hold covers what is sent on, which can be longer than what came in", async (t) => {
  const spend = new RelaySpend();
  const {base, provider} = await startRelay(t, {spend: spend});
  provider.setMode("no-usage");
  // 1e20 comes in as 4 bytes and goes on as 21.
  const body = JSON.stringify(chatBody({tools: "NUMBERS"})).replace("\"NUMBERS\"", `[${Array(1000).fill("1e20").join(",")}]`);
  assertServed(await call(base, "/llm/v1/chat/completions", {body: body, headers: {Origin: PAGE}}));
  const sent = Buffer.byteLength(JSON.stringify(provider.requests[0].body));
  assert.ok(sent > Buffer.byteLength(body) * 3);
  assert.equal(spend.spent, estimateCostNano(sent));
});

test("what one address can spend: a fifth of the day at most, and ten full rounds or 320 calls fit", () => {
  assert.ok(RELAY_ADDRESS_DAILY_CAP_NANO <= RELAY_DAILY_CAP_NANO / 5);
  const noon = new Date("2026-12-10T12:00:00Z");
  // Calls of one cost, one after another, each holding a 40 KB body's estimate first.
  const run = (cost, calls) => {
    const spend = new RelaySpend();
    let done = 0;
    while (done < calls && spend.hold("a", estimateCostNano(40000), noon).ok) {
      spend.settle("a", estimateCostNano(40000), cost, noon);
      done += 1;
    }
    return {done: done, spent: spend.spent};
  };
  // The day's 600 calls at $0.0045 each would be $2.70: the money limit stops them.
  const dear = run(4.5e6, RELAY_DAY_LIMIT);
  assert.ok(dear.done < RELAY_DAY_LIMIT);
  assert.ok(dear.spent <= RELAY_ADDRESS_DAILY_CAP_NANO);
  // Ten rounds of 15 calls pass even at that cost; 320 calls pass at $0.001 each (a desk round is about $0.0007 a call).
  assert.equal(run(4.5e6, 150).done, 150);
  assert.equal(run(1e6, 320).done, 320);
});

test("Guild-Relay-Limit: busy when the calls in flight are at the limit; none on an answer or a provider's own refusal", async (t) => {
  const {base, relay, provider} = await startRelay(t);
  const fine = await chat(base);
  assertServed(fine);
  assert.equal(fine.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit");
  relay.active = relay.maxConcurrent;
  const busy = await chat(base);
  assertDeclined(busy, RELAY_MESSAGES.busy, "busy");
  assert.equal(busy.headers["retry-after"], "5");
  relay.active = 0;
  assert.equal(provider.requests.length, 1);
});

test("CORS: Guild Street's pages only, the preflight too; another page is refused before anything is sent", async (t) => {
  const {base, provider} = await startRelay(t);
  const preflight = await call(base, "/llm/v1/chat/completions", {method: "OPTIONS", headers: {Origin: PAGE, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], PAGE);
  assert.match(preflight.headers["access-control-allow-methods"], /POST/);
  assert.equal(preflight.headers["access-control-allow-headers"], "Content-Type");
  assert.doesNotMatch(preflight.headers["access-control-allow-headers"], /authorization/i);
  assert.match(preflight.headers.vary, /Origin/);
  const member = await call(base, "/llm/v1/chat/completions", {method: "OPTIONS", headers: {Origin: "http://localhost:8081"}});
  assert.equal(member.headers["access-control-allow-origin"], "http://localhost:8081");
  const foreignPreflight = await call(base, "/llm/v1/chat/completions", {method: "OPTIONS", headers: {Origin: FOREIGN}});
  assert.equal(foreignPreflight.status, 403);
  assert.equal(foreignPreflight.headers["access-control-allow-origin"], undefined);
  for (const type of ["application/json", "text/plain"]) {
    const foreign = await call(base, "/llm/v1/chat/completions", {body: chatBody(), headers: {Origin: FOREIGN, "Content-Type": type}});
    assert.equal(foreign.status, 403);
    assert.equal(foreign.text, `${RELAY_MESSAGES.origin}\n`);
    assert.equal(foreign.headers["access-control-allow-origin"], undefined);
  }
  assert.equal(provider.requests.length, 0);
  // Other paths and methods answer with CORS too.
  const missing = await call(base, "/llm/v1/embeddings", {headers: {Origin: PAGE}});
  assert.equal(missing.status, 404);
  assert.equal(missing.headers["access-control-allow-origin"], PAGE);
  const wrong = await call(base, "/llm/v1/chat/completions", {headers: {Origin: PAGE}});
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers["access-control-allow-origin"], PAGE);
});

test("the log has the time, an address hash, the model, tokens and status, and never a message, a key or an address", async (t) => {
  const {base, logs} = await startRelay(t);
  await chat(base, {}, {Authorization: `Bearer ${VISITOR_KEY}`});
  await chat(base, {model: "other/model"});
  assert.equal(logs.length, 2);
  assert.match(logs[0], /^relay 2026-12-10T12:00:00\.000Z caller=[0-9a-f]{12} model=anthropic\/claude-haiku-5\.5 in=1200 out=300 status=200 \d+ms$/);
  assert.match(logs[1], /status=400 reason=bad-request/);
  for (const line of logs) {
    for (const secret of ["PURPLE", "ELEPHANT", "budget", "desk.", VISITOR_KEY, SERVER_KEY, "127.0.0.1", "Hello"]) {
      assert.ok(!line.includes(secret), `the log names ${secret}: ${line}`);
    }
  }
});

test("a provider that repeats Guild Street's key in its error: the debug log says [key removed], and the browser gets only the relay's sentence", async (t) => {
  for (const debugErrors of [true, false]) {
    const {base, provider, logs} = await startRelay(t, {debugErrors: debugErrors});
    provider.setMode("echo-key");
    const failed = await chat(base, {}, {Authorization: `Bearer ${VISITOR_KEY}`});
    assert.equal(provider.requests.at(-1).headers.authorization, `Bearer ${SERVER_KEY}`, "The provider should get the key, or the test proves nothing.");
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream("HTTP 401")}\n`);
    for (const secret of [SERVER_KEY, VISITOR_KEY]) {
      assert.ok(!failed.text.includes(secret), `the answer names ${secret}`);
      assert.ok(!JSON.stringify(failed.headers).includes(secret), `the answer's headers name ${secret}`);
      for (const line of logs) {
        assert.ok(!line.includes(secret), `the log names ${secret}: ${line}`);
      }
    }
    const debugLines = logs.filter((line) => line.startsWith("relay upstream error"));
    if (debugErrors) {
      assert.deepEqual(debugLines, ["relay upstream error 401: {\"error\":{\"message\":\"Incorrect API key provided: [key removed]\"}}"]);
    } else {
      assert.deepEqual(debugLines, []);
    }
  }
});

test("without a key the relay declines a chat with a sentence that points to the settings, and /models says so", async (t) => {
  const {base, provider, logs} = await startRelay(t, {apiKey: ""});
  const answer = await chat(base);
  assertDeclined(answer, RELAY_MESSAGES.notConfigured, "not-configured");
  assert.match(answer.text, /AI model settings/);
  assert.equal(answer.headers["retry-after"], undefined);
  assert.equal(provider.requests.length, 0);
  assert.match(logs[0], /status=200 reason=not-configured/);
  const models = await call(base, "/llm/v1/models", {headers: {Origin: PAGE}});
  assert.equal(models.status, 200);
  const list = JSON.parse(models.text);
  assert.deepEqual(list.data.map((model) => model.id), RELAY_MODELS);
  assert.equal(list.relay.configured, false);
  assert.equal(list.relay.available, false);
});

test("GET /llm/v1/models lists the model, the cap and that Guild Street pays", async (t) => {
  const {base} = await startRelay(t);
  const models = await call(base, "/llm/v1/models", {headers: {Origin: PAGE}});
  assert.equal(models.status, 200);
  assert.equal(models.headers["access-control-allow-origin"], PAGE);
  const list = JSON.parse(models.text);
  assert.equal(list.object, "list");
  assert.deepEqual(list.data, [{id: MODEL, object: "model", owned_by: "guild-street-relay"}]);
  assert.deepEqual(list.relay, {paidBy: "Guild Street", configured: true, available: true, dailyCapUsd: 5, maxTokens: RELAY_MAX_TOKENS});
  // With the day's money spent it still answers, and says it cannot take a call.
  const spend = new RelaySpend();
  spend.settle("a", 0, RELAY_DAILY_CAP_NANO, new Date("2026-12-10T12:00:00Z"));
  const used = await startRelay(t, {spend: spend});
  assert.equal(JSON.parse((await call(used.base, "/llm/v1/models", {headers: {Origin: PAGE}})).text).relay.available, false);
});

test("the arbiter's server hands /llm/v1 to the relay, with the relay's CORS instead of the API's \"*\"", async (t) => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const provider = await fakeProvider(t);
  const relay = new LlmRelay({upstreamUrl: provider.url, apiKey: SERVER_KEY, allowedOrigins: [PAGE], log: () => {}});
  const base = await listen(t, createArbiterHandler(Object.assign(makeDeps(keys, web), {relay: relay})));
  const answer = await chat(base);
  assert.equal(answer.status, 200);
  assert.equal(answer.headers["access-control-allow-origin"], PAGE);
  const foreign = await call(base, "/llm/v1/models", {headers: {Origin: FOREIGN}});
  assert.equal(foreign.status, 403);
  // The API keeps its own CORS.
  const rules = await call(base, "/rules", {headers: {Origin: FOREIGN}});
  assert.equal(rules.headers["access-control-allow-origin"], "*");
});

test("the allowed origins come from shared/site-addresses.json, and the environment can name the key's variable and the provider", async () => {
  const addresses = JSON.parse(await readFile(new URL("shared/site-addresses.json", ROOT), "utf8"));
  assert.deepEqual(relayOrigins(addresses, "local"), [
    "http://127.0.0.1:8080", "http://localhost:8081", "http://[::1]:8083", "http://localhost:8084", "http://[::1]:8085",
    "http://localhost:8091", "http://127.0.0.1:8090",
  ]);
  assert.deepEqual(relayOrigins(addresses, "production"), [
    "https://guildstreet.site", "https://mina.guildstreet.site", "https://tomas.guildstreet.site", "https://aiko.guildstreet.site",
    "https://jp.guildstreet.site", "https://arbiter.guildstreet.site",
  ]);
  assert.equal(useForIssuer("http://127.0.0.1:8090/"), "local");
  assert.equal(useForIssuer("http://[::1]:8090/"), "local");
  assert.equal(useForIssuer(addresses.arbiter.production), "production");
  const otari = LlmRelay.fromEnvironment({OTARI_API_KEY: " otk_x "}, {allowedOrigins: [PAGE]});
  assert.equal(otari.apiKey, "otk_x");
  assert.equal(otari.upstreamUrl, "https://api.otari.ai/api/v1/chat/completions");
  assert.equal(otari.configured, true);
  assert.doesNotMatch(otari.describe("http://127.0.0.1:8090/llm/v1"), /otk_x/);
  const anthropic = LlmRelay.fromEnvironment({
    LLM_RELAY_UPSTREAM_URL: "https://api.anthropic.com/v1/chat/completions",
    LLM_RELAY_KEY_VARIABLE: "ANTHROPIC_RELAY_KEY",
    ANTHROPIC_RELAY_KEY: "sk-ant-x",
    LLM_RELAY_ORIGINS: "https://guildstreet.site, https://mina.guildstreet.site/",
  });
  assert.equal(anthropic.apiKey, "sk-ant-x");
  assert.deepEqual([...anthropic.allowedOrigins], ["https://guildstreet.site", "https://mina.guildstreet.site"]);
  assert.equal(LlmRelay.fromEnvironment({}).configured, false);
  assert.throws(() => LlmRelay.fromEnvironment({LLM_RELAY_UPSTREAM_URL: "http://provider.example/v1/chat/completions"}), /https/);
  assert.throws(() => LlmRelay.fromEnvironment({LLM_RELAY_KEY_VARIABLE: "bad name"}), /LLM_RELAY_KEY_VARIABLE/);
});

test("prices: Haiku 5.5 is $0.10 and $0.50 a million tokens up to a 100,000-token prompt, five times that beyond", () => {
  // 100,000 input tokens at $0.10 a million: one cent.
  assert.equal(callCostNano(100000, 0), 0.01 * 1e9);
  assert.equal(callCostNano(0, 1000000), 500 * 1e6);
  assert.equal(callCostNano(100000, 1000), 100000 * 100 + 1000 * 500);
  assert.equal(callCostNano(100001, 1000), 100001 * 500 + 1000 * 2500);
  // The estimate counts the whole max_tokens as output.
  assert.equal(estimateCostNano(10000), callCostNano(11000, RELAY_MAX_TOKENS));
  assert.equal(RELAY_DAILY_CAP_NANO, 5e9);
});

test("the relay's limits: 300 calls in 10 minutes per address (about 20 desk rounds of 13 to 15 calls), the day's and the money's limits unchanged", () => {
  assert.equal(RELAY_BURST_LIMIT, 300);
  assert.equal(RELAY_BURST_WINDOW_MINUTES, 10);
  assert.equal(RELAY_DAY_LIMIT, 600);
  assert.equal(RELAY_DAILY_CAP_NANO, 5e9);
  assert.equal(RELAY_ADDRESS_DAILY_CAP_NANO, 1e9);
  assert.ok(Math.floor(RELAY_BURST_LIMIT / 15) >= 20, "About 20 rounds of at most 15 calls fit in the burst window.");
});

test("the relay runs exactly the model the desk's and the members' networks name", async () => {
  const desk = JSON.parse(await readFile(new URL("sites/desk/guild_desk.network.json", ROOT), "utf8"));
  assert.deepEqual(RELAY_MODELS, [desk.llm_config.model_name]);
  const template = await readFile(new URL("members/template/network.hocon", ROOT), "utf8");
  assert.match(template, new RegExp(`"model_name": "${MODEL.replace(/[./]/g, "\\$&")}"`));
});
