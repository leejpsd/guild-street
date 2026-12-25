// Guild Street's arbiter over HTTP: a thin adapter around src/settle.js (a Guild Street
// team) and src/deal.js (any sellers), with Node's own http module and no framework.
//
// Usage, from the repository root:
//   npm run serve:arbiter
//   node services/arbiter/server.mjs [--host 127.0.0.1] [--port 8090] [--issuer <url>]
//                                    [--allow-private-networks] [--site <folder> | --no-site]
//                                    [--client-ip-header <name>]
//
// --allow-private-networks lets it read member sites on this machine or a private
// network (localhost, 127.0.0.1, [::1], 10.x and so on). Use it for local development
// only; npm run serve:arbiter sets it, because the sample members run on localhost.
//
// --site serves the arbiter's own agentic site from the same origin (default
// sites/arbiter/ next to this repository's services/; --no-site serves the API only).
// Every path that is not an API route below is a file of that site, with the headers
// src/static-site.mjs lists. GET / is then the landing page, unless the request asks for
// JSON (Accept: application/json); GET /api is always the JSON index.
//
// --client-ip-header names the header a trusted proxy in front of the server puts the
// visitor's address in, such as Fly-Client-IP on Fly.io. The per-address limits count by
// it. Leave it out when nothing is in front: a visitor could set any header themselves.
//
// The environment can give what the flags give: ARBITER_ISSUER (--issuer) and
// ARBITER_CLIENT_IP_HEADER (--client-ip-header). The private keys come from the
// environment or files: see src/node-keys.mjs. Without keys it does not start.
//
// Endpoints (every answer has Access-Control-Allow-Origin: *, so pages on any origin can
// call it; nothing uses cookies; Retry-After and Tally-Attempts are exposed to them; every
// /settle and /deal answer carries Tally-Attempts, what is left of the per-caller limits,
// see attemptsHeaders()):
//   GET  /api           what this is and where the rest is (also GET / without the site)
//   GET  /keys          the public key set: the sealing key (use "enc") and the signing key ("sig")
//   GET  /rules         the rules it applies, in plain words
//   POST /deal          settle one deal with one to four sellers; answers with a signed receipt /4
//   POST /quote         the sellers' public prices and dates for a request; reads no budget
//   POST /check-seller  is a seller's folder ready: its public file, and its sealed terms' state
//   POST /settle        settle terms for a Guild Street team; answers with a signed receipt /3
//   POST /verify        check a receipt's signature (the same check verify.js does offline)
//   /llm/v1/...         the model relay Guild Street pays for (src/llm-relay.mjs): POST
//                       /llm/v1/chat/completions and GET /llm/v1/models. Its CORS allows
//                       Guild Street's own pages only, and it logs its own line per call.
//
// The relay reads its provider key from the environment (OTARI_API_KEY by default; see
// src/llm-relay.mjs, LlmRelay.fromEnvironment). Without one, the arbiter still starts and
// the relay answers a chat by saying so. Its allowed page origins come from shared/site-addresses.json:
// the "local" ones when the issuer is on this machine, the "production" ones otherwise.
//
// It logs one line per request: method, path, status, time, the calling page's origin
// (the Origin header, when it is one) and, for POST /deal, the "via" the arbiter's own
// settle window adds to the body: the origin of the site whose visitor opened it. "via"
// is written to the log and used for nothing else: any caller can put anything there.
// Never a body, never an IP address.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callerNetwork } from "./src/address-guard.mjs";
import { MemoryAttemptCounter } from "./src/attempts.js";
import { createGuardedFetch } from "./src/guarded-fetch.mjs";
import { publicKeySet } from "./src/keys.js";
import { loadArbiterKeys } from "./src/node-keys.mjs";
import { LlmRelay, RELAY_PATH, relayOrigins, useForIssuer } from "./src/llm-relay.mjs";
import { StaticSite } from "./src/static-site.mjs";
import { checkSeller, deal, quoteSellers } from "./src/deal.js";
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_HOURS,
  CALLER_LIMIT,
  DISCOUNT_STEP_PCT,
  GLOBAL_LIMIT,
  HOST_FETCH_LIMIT,
  HOST_FETCH_WINDOW_SECONDS,
  LOOKUP_LIMIT,
  REFUSED_LIMIT,
  RULES_VERSION,
  RULES_VERSION_DEAL,
  rulesStatement,
  SELLER_CALLER_LIMIT,
  SELLER_LIMIT,
  SELLER_WINDOW_HOURS,
} from "./src/policy.js";
import { settle } from "./src/settle.js";
import { verifyReceipt } from "./src/verify.js";

/**
 * The largest request body, in bytes.
 */
const MAX_BODY = 16384;

/**
 * The headers every answer carries.
 */
const COMMON_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Retry-After, Tally-Attempts",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/**
 * The routes and their methods.
 */
export const ROUTES = {
  "/": "GET",
  "/api": "GET",
  "/keys": "GET",
  "/rules": "GET",
  "/deal": "POST",
  "/quote": "POST",
  "/check-seller": "POST",
  "/settle": "POST",
  "/verify": "POST",
};

/**
 * The settlement endpoints and the core function behind each. Both count towards the same
 * per-address limits.
 */
const SETTLEMENTS = {
  "/settle": settle,
  "/deal": deal,
};

/**
 * The lookup endpoints (no budget, no receipt) and the function behind each.
 */
const LOOKUPS = {
  "/quote": quoteSellers,
  "/check-seller": checkSeller,
};

/**
 * Turn a request's Origin header into what the log line shows: the origin when it is an
 * http or https origin of at most 200 characters, "null" for an opaque one, and nothing
 * otherwise.
 *
 * :param value: The header, or undefined.
 * :return: The text, or "".
 */
export function originForLog(value) {
  if (value === "null") {
    return "null";
  }
  if (typeof value !== "string" || value.length > 200) {
    return "";
  }
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.origin === value ? value : "";
  } catch (error) {
    return "";
  }
}

/**
 * Read the caller's address for the per-address limits: the socket's, or, behind a
 * trusted proxy, the header it names.
 *
 * :param request: The request.
 * :param header: The proxy's header name in lower case, or "" for none.
 * :return: The address, as text.
 */
export function callerAddress(request, header = "") {
  if (header) {
    const value = request.headers[header];
    const first = typeof value === "string" ? value.split(",")[0].trim() : "";
    if (first && first.length <= 64 && /^[0-9A-Fa-f.:]+$/.test(first)) {
      return first;
    }
  }
  return request.socket.remoteAddress || "unknown";
}

/**
 * Say whether a GET / asks for the JSON index rather than the landing page.
 *
 * :param request: The request.
 * :return: True when its Accept header names JSON and not HTML.
 */
function wantsJson(request) {
  const accept = String(request.headers.accept || "");
  return accept.includes("application/json") && !accept.includes("text/html");
}

/**
 * The Retry-After header for an answer that says when to try again.
 *
 * :param body: The answer's body.
 * :param nowMs: The time.
 * :return: {"Retry-After": seconds} or {}.
 */
function retryHeaders(body, nowMs) {
  const retryAt = body && body.error && body.error.retryAt;
  if (!retryAt) {
    return {};
  }
  return {"Retry-After": String(Math.max(1, Math.ceil((Date.parse(retryAt) - nowMs) / 1000)))};
}

/**
 * The Tally-Attempts header for a settlement's answer: what is left of the per-caller
 * limits, as "left/limit" and the window, such as "team=2/3 in 24h, address=27/30 in 1h".
 * "team" is the limit on different questions for these sellers and kinds of work, given
 * only when the request had a guarded seller (core.js, takeAttempts); "address" is the
 * settlements from this address; and "seller", given with "team", the different questions
 * this address has left for the guarded seller it has asked most, whoever else is in the
 * deal ("seller=4/5 in 24h"). The window comes with the counts so that a page words
 * every number from the header and types none (sites/desk/js/settle-step.js, which shows a
 * line from it only when it is there). It is a header, never part of the signed receipt.
 *
 * :param report: {team, address, seller}, each {left, limit, hours} or missing; hours may be
 *   null.
 * :return: {"Tally-Attempts": text} or {} when there is nothing to say.
 */
export function attemptsHeaders(report) {
  const parts = [];
  for (const name of ["team", "address", "seller"]) {
    const entry = report && report[name];
    if (entry && Number.isInteger(entry.left) && Number.isInteger(entry.limit) && entry.left >= 0 && entry.limit > 0) {
      parts.push(`${name}=${entry.left}/${entry.limit}${Number.isInteger(entry.hours) && entry.hours > 0 ? ` in ${entry.hours}h` : ""}`);
    }
  }
  return parts.length ? {"Tally-Attempts": parts.join(", ")} : {};
}

/**
 * Send an answer.
 *
 * :param response: The response.
 * :param status: The status.
 * :param body: An object (sent as JSON) or text.
 * :param headers: More headers.
 */
function send(response, status, body, headers = {}) {
  const text = typeof body === "string" ? body : `${JSON.stringify(body, null, 2)}\n`;
  const type = typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8";
  response.writeHead(status, Object.assign({"Content-Type": type}, COMMON_HEADERS, headers));
  response.end(text);
}

/**
 * Read a request body as JSON, up to MAX_BODY bytes.
 *
 * :param request: The request.
 * :return: {ok: true, value} or {ok: false, status, message}.
 */
function readJson(request) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    request.on("data", (chunk) => {
      if (done) {
        return;
      }
      size += chunk.length;
      if (size > MAX_BODY) {
        done = true;
        resolve({ok: false, status: 413, message: `The request body must be at most ${MAX_BODY} bytes.`});
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (done) {
        return;
      }
      done = true;
      try {
        resolve({ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8"))});
      } catch (error) {
        resolve({ok: false, status: 400, message: "The request body must be JSON."});
      }
    });
    request.on("error", () => {
      if (!done) {
        done = true;
        resolve({ok: false, status: 400, message: "The request body could not be read."});
      }
    });
  });
}

/**
 * Make the request handler.
 *
 * :param deps: The core's dependencies (see settle()), with callerAttempts: a counter for
 *   the per-address limit on settlements that reach the deal search, which settle() and
 *   deal() take. Optional, each in memory with the policy's numbers when not given:
 *   refusedAttempts (the looser per-address limit on settlement requests that end without
 *   a receipt, REFUSED_LIMIT an hour), sellerAttempts (different questions per seller from
 *   all callers, SELLER_LIMIT a day), callerSellerAttempts (the same from one address,
 *   SELLER_CALLER_LIMIT in ATTEMPT_WINDOW_HOURS), globalAttempts (settlements in all, GLOBAL_LIMIT an
 *   hour) and lookupAttempts (quotes and seller checks per address, LOOKUP_LIMIT an hour).
 *   Also optional: site, a StaticSite (src/static-site.mjs) to serve on every other path,
 *   and clientIpHeader, the lower-case header a trusted proxy puts the caller's address in.
 *   And relay, an LlmRelay (src/llm-relay.mjs) that answers every path under /llm/v1.
 * :return: The handler, (request, response) => Promise.
 */
export function createArbiterHandler(deps) {
  const keySet = publicKeySet(deps.keys);
  const refusedAttempts = deps.refusedAttempts || new MemoryAttemptCounter({limit: REFUSED_LIMIT, windowMs: 3600000});
  const core = Object.assign({}, deps, {
    sellerAttempts: deps.sellerAttempts || new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000}),
    callerSellerAttempts: deps.callerSellerAttempts || new MemoryAttemptCounter({limit: SELLER_CALLER_LIMIT, windowMs: ATTEMPT_WINDOW_HOURS * 3600000}),
    globalAttempts: deps.globalAttempts || new MemoryAttemptCounter({limit: GLOBAL_LIMIT, windowMs: 3600000}),
    lookupAttempts: deps.lookupAttempts || new MemoryAttemptCounter({limit: LOOKUP_LIMIT, windowMs: 3600000}),
  });
  return async function handle(request, response) {
    const started = Date.now();
    const url = new URL(request.url, "http://arbiter.invalid");
    const route = url.pathname;
    // The model relay has its own CORS, limits and log line.
    if (deps.relay && deps.relay.handles(route)) {
      try {
        await deps.relay.handle(request, response, route);
      } catch (error) {
        if (!response.headersSent) {
          deps.relay.sendText(response, 500, "Guild Street's relay failed. Try again, or connect your own AI account in ⚙ AI model settings.", deps.relay.corsHeaders(request.headers.origin));
        }
        console.error(`error on ${request.method} ${route}: ${error && error.stack ? error.stack : error}`);
      }
      return;
    }
    const origin = originForLog(request.headers.origin);
    let via = "";
    try {
      if (request.method === "OPTIONS") {
        response.writeHead(204, Object.assign({
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
        }, COMMON_HEADERS));
        response.end();
        return;
      }
      const index = deps.site ? "/api" : "/";
      const reading = request.method === "GET" || request.method === "HEAD";
      // With the site, the API routes come first and every other path is one of its files;
      // GET / is its landing page unless the request asks for JSON.
      if (deps.site && reading && (!Object.hasOwn(ROUTES, route) || (route === "/" && !wantsJson(request)))) {
        const served = await deps.site.serve(request, response, url.pathname);
        if (served.error) {
          send(response, served.status, {error: {code: served.status === 404 ? "not-found" : "refused", message: `${served.error} See GET ${index} for the API.`}});
        }
        return;
      }
      if (!Object.hasOwn(ROUTES, route)) {
        send(response, 404, {error: {code: "not-found", message: `No ${route} here. See GET ${index} for the endpoints.`}});
        return;
      }
      if (request.method !== ROUTES[route] && !(request.method === "HEAD" && ROUTES[route] === "GET")) {
        send(response, 405, {error: {code: "method-not-allowed", message: `${route} takes ${ROUTES[route]}.`}}, {"Allow": `${ROUTES[route]}, OPTIONS`});
        return;
      }
      if (route === "/" || route === "/api") {
        send(response, 200, {
          name: "Guild Street arbiter",
          ...(deps.site ? {site: deps.issuer} : {}),
          rulesVersion: RULES_VERSION_DEAL,
          rulesVersions: {deal: RULES_VERSION_DEAL, settle: RULES_VERSION},
          about: `Settles one price and one set of terms between a buyer and one to four sellers, from each seller's own published offer and sealed terms. No receipt states either side's limit, except the budget when no ${DISCOUNT_STEP_PCT}% step fits. Every settlement is a signed receipt. A Guild Street team settles through /settle.`,
          endpoints: {
            keys: `${deps.issuer}keys`,
            rules: `${deps.issuer}rules`,
            deal: `${deps.issuer}deal`,
            quote: `${deps.issuer}quote`,
            checkSeller: `${deps.issuer}check-seller`,
            settle: `${deps.issuer}settle`,
            verify: `${deps.issuer}verify`,
          },
          limits: `${ATTEMPT_LIMIT} different requests in ${ATTEMPT_WINDOW_HOURS} hours for the same sellers (or team) and items (or kinds of work) from one address, /deal and /settle together (sending the same request again is not counted); ${SELLER_CALLER_LIMIT} in ${ATTEMPT_WINDOW_HOURS} hours about one seller from one address, whoever else is in the deal; ${SELLER_LIMIT} different requests in ${SELLER_WINDOW_HOURS} hours for one seller from all addresses; ${CALLER_LIMIT} settlements an hour from one address, repeats included; ${GLOBAL_LIMIT} settlements an hour from everyone. Only requests that pass every check count. Apart from those, ${REFUSED_LIMIT} settlement requests an hour from one address may end without a receipt. ${LOOKUP_LIMIT} quotes and seller checks an hour from one address. At most ${HOST_FETCH_LIMIT} file reads in ${HOST_FETCH_WINDOW_SECONDS} seconds from one seller's host.`,
        });
        return;
      }
      if (route === "/keys") {
        send(response, 200, keySet);
        return;
      }
      if (route === "/rules") {
        send(response, 200, rulesStatement(deps.issuer));
        return;
      }
      if (route === "/verify") {
        const body = await readJson(request);
        if (!body.ok) {
          send(response, body.status, {error: {code: body.status === 413 ? "too-large" : "bad-request", message: body.message}});
          return;
        }
        const result = await verifyReceipt(body.value, keySet, deps.subtle);
        send(response, 200, result.ok ? {ok: true, id: result.receipt.id} : {ok: false, reason: result.reason});
        return;
      }
      // POST /settle, /deal, /quote and /check-seller. Per-address limits, checked before
      // anything is read: for a settlement, the settlements that reach the deal search
      // (settle() and deal() count those); for a lookup, the quotes and seller checks
      // (quoteSellers() and checkSeller() count those); and, looser, the requests that end
      // without an answer (counted below), so a page that retries a bad request cannot use
      // up the real ones.
      const caller = callerNetwork(callerAddress(request, deps.clientIpHeader || ""));
      const nowMs = Number(new Date(deps.now()));
      const refusedKey = `refused:${caller}`;
      const lookup = Object.hasOwn(LOOKUPS, route);
      // A settlement's answer says what is left of the per-caller limits (Tally-Attempts):
      // takeAttempts() fills report when the request gets that far; otherwise the address's
      // count is read here, without taking anything.
      const report = {};
      const callerLimit = Number.isInteger(deps.callerAttempts.limit) ? deps.callerAttempts.limit : CALLER_LIMIT;
      const callerHours = Number.isInteger(deps.callerAttempts.windowMs / 3600000) ? deps.callerAttempts.windowMs / 3600000 : null;
      const attempts = async () => {
        if (lookup) {
          return {};
        }
        if (!report.address) {
          const now = await deps.callerAttempts.peek(`caller:${caller}`, nowMs);
          report.address = {left: now.allowed ? Math.max(0, now.remaining) + 1 : 0, limit: callerLimit, hours: callerHours};
        }
        return attemptsHeaders(report);
      };
      const limits = [
        [await refusedAttempts.peek(refusedKey, nowMs), "Too many refused settlement requests from this address"],
        lookup
          ? [await core.lookupAttempts.peek(`lookup:${caller}`, nowMs), "Too many quotes and seller checks from this address"]
          : [await deps.callerAttempts.peek(`caller:${caller}`, nowMs), "Too many settlements from this address"],
      ];
      for (const [allowance, what] of limits) {
        if (!allowance.allowed) {
          const retryAt = new Date(allowance.retryAt).toISOString();
          send(response, 429, {error: {code: "too-many-attempts", message: `${what}. Try again after ${retryAt}.`, retryAt: retryAt}},
            Object.assign({"Retry-After": String(Math.max(1, Math.ceil((allowance.retryAt - nowMs) / 1000)))}, await attempts()));
          return;
        }
      }
      const body = await readJson(request);
      if (route === "/deal" && body.ok && body.value !== null && typeof body.value === "object") {
        // The settle window's "via": logged, never used.
        via = originForLog(body.value.via);
      }
      if (!body.ok) {
        await refusedAttempts.take(refusedKey, nowMs);
        send(response, body.status, {error: {code: body.status === 413 ? "too-large" : "bad-request", message: body.message}}, await attempts());
        return;
      }
      const run = lookup ? LOOKUPS[route] : SETTLEMENTS[route];
      const result = await run(body.value, core, lookup ? {caller: caller} : {caller: caller, attempts: report});
      if (result.status !== 200) {
        await refusedAttempts.take(refusedKey, nowMs);
      }
      send(response, result.status, result.body, Object.assign(retryHeaders(result.body, nowMs), await attempts()));
    } catch (error) {
      if (!response.headersSent) {
        send(response, 500, {error: {code: "internal", message: "The arbiter failed. Nothing was decided."}});
      }
      console.error(`error on ${request.method} ${route}: ${error && error.stack ? error.stack : error}`);
    } finally {
      console.log(`${request.method} ${route} ${response.statusCode} ${Date.now() - started}ms${origin ? ` origin=${origin}` : ""}${via ? ` via=${via}` : ""}`);
    }
  };
}

/**
 * The arbiter's own agentic site in this repository, served on the same origin by default.
 */
export const DEFAULT_SITE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../sites/arbiter");

/**
 * The usage line.
 */
const USAGE = "Usage: node services/arbiter/server.mjs [--host 127.0.0.1] [--port 8090] [--issuer <url>] [--allow-private-networks] [--site <folder> | --no-site] [--client-ip-header <name>]";

/**
 * Parse the command line, with ARBITER_ISSUER and ARBITER_CLIENT_IP_HEADER from the
 * environment where no flag gives them.
 *
 * :param argv: The arguments after the script name.
 * :param env: The environment.
 * :return: {host, port, issuer, allowPrivate, site, clientIpHeader}. site is a folder or
 *   null for none.
 * :raises Error: On an unknown or incomplete argument.
 */
export function parseArgs(argv, env = process.env) {
  const options = {
    host: "127.0.0.1",
    port: 8090,
    issuer: env.ARBITER_ISSUER || null,
    allowPrivate: false,
    site: DEFAULT_SITE_DIR,
    clientIpHeader: env.ARBITER_CLIENT_IP_HEADER || "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--allow-private-networks") {
      options.allowPrivate = true;
    } else if (arg === "--no-site") {
      options.site = null;
    } else if (["--host", "--port", "--issuer", "--site", "--client-ip-header"].includes(arg) && index + 1 < argv.length) {
      const value = argv[index + 1];
      index += 1;
      if (arg === "--port") {
        options.port = Number(value);
        if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
          throw new Error("--port must be a port number.");
        }
      } else if (arg === "--site") {
        options.site = path.resolve(value);
      } else if (arg === "--client-ip-header") {
        options.clientIpHeader = value;
      } else {
        options[arg.slice(2)] = value;
      }
    } else {
      throw new Error(`Unknown argument ${arg}. ${USAGE}`);
    }
  }
  if (options.clientIpHeader && !/^[A-Za-z0-9-]{1,64}$/.test(options.clientIpHeader)) {
    throw new Error("--client-ip-header (or ARBITER_CLIENT_IP_HEADER) must be a header name, such as Fly-Client-IP.");
  }
  options.clientIpHeader = options.clientIpHeader.toLowerCase();
  return options;
}

/**
 * Say which public key set in shared/arbiter-keys.json this arbiter's keys are, and warn
 * when they are neither: the sites built in this repository are then sealed to a key this
 * arbiter does not hold.
 *
 * :param kid: This arbiter's sealing kid.
 */
async function checkSharedKeys(kid) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../shared/arbiter-keys.json");
  let shared;
  try {
    shared = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    console.log("Note: no readable shared/arbiter-keys.json next to this server, so it cannot say which sites are sealed to its key.");
    return;
  }
  const sealingKid = (set) => ((set && Array.isArray(set.keys) ? set.keys : []).find((key) => key && key.use === "enc") || {}).kid;
  if (sealingKid(shared) === kid) {
    console.log("These are the development keys of shared/arbiter-keys.json.");
  } else if (sealingKid(shared.production) === kid) {
    console.log("These are the production keys of shared/arbiter-keys.json.");
  } else {
    console.log("WARNING: shared/arbiter-keys.json names other keys, so the sites built in this repository are sealed to a key this arbiter does not hold. For development, run npm run keys:arbiter, then npm run build. In production, give the keys whose public part is under \"production\" in that file (deploy/README.md).");
  }
}

/**
 * Guild Street's page origins for the model relay's CORS, from shared/site-addresses.json:
 * the "local" set when the issuer is on this machine, the "production" set otherwise.
 * LLM_RELAY_ORIGINS in the environment replaces the list (LlmRelay.fromEnvironment).
 *
 * :param issuer: The arbiter's address.
 * :return: The origins, or [] when the file cannot be read (the relay then serves no page).
 */
async function pageOrigins(issuer) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../shared/site-addresses.json");
  try {
    return relayOrigins(JSON.parse(await readFile(file, "utf8")), useForIssuer(issuer));
  } catch (error) {
    console.log(`Note: the model relay allows no page: shared/site-addresses.json could not be read (${error.message}).`);
    return [];
  }
}

/**
 * Start the arbiter.
 *
 * :param argv: The arguments after the script name.
 * :return: The exit code, or null while it runs.
 */
async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  let loaded;
  try {
    loaded = await loadArbiterKeys();
  } catch (error) {
    console.error(`The arbiter does not start without its keys. ${error.message}`);
    return 1;
  }
  await checkSharedKeys(loaded.keys.sealing.kid);
  let site = null;
  if (options.site !== null) {
    try {
      site = await StaticSite.open(options.site);
    } catch (error) {
      console.error(`Cannot serve the site at ${options.site}: it has no index.html. Run npm run build, or start with --no-site.`);
      return 1;
    }
  }
  const shownHost = options.host.includes(":") ? `[${options.host}]` : options.host;
  const issuer = options.issuer ? new URL(options.issuer.endsWith("/") ? options.issuer : `${options.issuer}/`).href : `http://${shownHost}:${options.port}/`;
  let relay;
  try {
    relay = LlmRelay.fromEnvironment(process.env, {
      allowedOrigins: await pageOrigins(issuer),
      addressOf: (request) => callerAddress(request, options.clientIpHeader),
    });
  } catch (error) {
    console.error(`The model relay cannot start: ${error.message}`);
    return 1;
  }
  const deps = {
    now: () => new Date(),
    fetchJson: createGuardedFetch({allowPrivate: options.allowPrivate}),
    keys: loaded.keys,
    attempts: new MemoryAttemptCounter({limit: ATTEMPT_LIMIT, windowMs: ATTEMPT_WINDOW_HOURS * 3600000}),
    callerAttempts: new MemoryAttemptCounter({limit: CALLER_LIMIT, windowMs: 3600000}),
    sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000}),
    callerSellerAttempts: new MemoryAttemptCounter({limit: SELLER_CALLER_LIMIT, windowMs: ATTEMPT_WINDOW_HOURS * 3600000}),
    globalAttempts: new MemoryAttemptCounter({limit: GLOBAL_LIMIT, windowMs: 3600000}),
    lookupAttempts: new MemoryAttemptCounter({limit: LOOKUP_LIMIT, windowMs: 3600000}),
    issuer: issuer,
    site: site,
    clientIpHeader: options.clientIpHeader,
    relay: relay,
  };
  const server = http.createServer(createArbiterHandler(deps));
  server.listen(options.port, options.host, () => {
    console.log(`Guild Street arbiter on ${deps.issuer} (keys from ${loaded.source})`);
    console.log(`sealing kid ${loaded.keys.sealing.kid}, signing kid ${loaded.keys.signing.kid}`);
    console.log(site ? `Serving its site from ${site.root} on the same origin; the JSON index is at /api.` : "API only: no site.");
    console.log(relay.describe(new URL(RELAY_PATH.slice(1), deps.issuer).href));
    if (options.clientIpHeader) {
      console.log(`Counting callers by the ${options.clientIpHeader} header: only behind a proxy that sets it.`);
    }
    if (options.allowPrivate) {
      console.log("Private network addresses are allowed: for local development only.");
    }
  });
  const stop = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await main(process.argv.slice(2));
  if (code !== null) {
    process.exitCode = code;
  }
}
