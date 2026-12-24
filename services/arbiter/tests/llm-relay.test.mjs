// The model relay at /llm/v1 (src/llm-relay.mjs), against a fake provider on this machine:
// the stream passes through unchanged, the browser's headers never reach the provider, only
// the networks' model runs, the relay sets max_tokens, and a valid chat it cannot serve (calls
// per address, the day's money in all and per address, busy, no key) gets status 200 with the
// sentence as a chat reply and Guild-Relay-Limit saying why, while a request it does not take
// keeps its 4xx. CORS allows Guild Street's pages only, on errors too, and the log holds no
// message. A provider that stays silent, drops the call or answers 5xx is asked once more,
// only before the visitor has a byte, and both tries count towards the day's money.
// No real provider is called.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import test from "node:test";
import { callerAddress, createArbiterHandler } from "../server.mjs";
import { MemoryAttemptCounter } from "../src/attempts.js";
import {
  callCostNano,
  estimateCostNano,
  LlmRelay,
  RELAY_LIMITS,
  RELAY_MESSAGES,
  RELAY_VOICE,
  RelaySpend,
  relayOrigins,
  useForIssuer,
} from "../src/llm-relay.mjs";
import {
  RELAY_ADDRESS_DAILY_CAP_NANO, RELAY_BURST_LIMIT, RELAY_BURST_WINDOW_MINUTES, RELAY_DAILY_CAP_NANO, RELAY_DAY_LIMIT, RELAY_MAX_TOKENS, RELAY_MODELS,
  RELAY_RETRY_PAUSE_MS, RELAY_SILENCE_TIMEOUT_MS, RELAY_UPSTREAM_TIMEOUT_MS,
} from "../src/policy.js";
import { makeDeps, makeKeys, ROOT, sampleWeb } from "./helpers.mjs";

const MODEL = RELAY_MODELS[0];
const PAGE = "http://127.0.0.1:8080";
const FOREIGN = "https://elsewhere.example";
const SERVER_KEY = "otk_server_secret_for_tests_only";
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
 *
 * :param t: The test context.
 * :return: {url, requests, setMode, setModes}; a request's `closed` says that its connection
 *     was closed before it was answered.
 */
async function fakeProvider(t) {
  const requests = [];
  let modes = ["stream"];
  const url = await listen(t, (request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const mode = modes.length > 1 ? modes.shift() : modes[0];
      const seen = {headers: request.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8")), closed: false};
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
    retryPauseMs: 5,
  }, options));
  const base = await listen(t, (request, response) => relay.handle(request, response, new URL(request.url, "http://relay.invalid").pathname));
  return {base: base, relay: relay, provider: provider, logs: logs, advance: (ms) => { clock += ms; }};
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

test("an answer with no usage is counted at the estimate, and so is each try the provider failed; its refusals cost nothing", async (t) => {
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
  // Asked twice, and nobody can say what the provider did before it failed.
  assert.equal(provider.requests.length, 3);
  assert.equal(spend.spent, 3 * estimate);
  assert.equal(spend.held, 0);
  // A request the provider refused itself is not billed.
  for (const mode of ["rate-limit", "echo-key"]) {
    provider.setMode(mode);
    await chat(base);
  }
  assert.equal(spend.spent, 3 * estimate);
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

test("a first try that brings no byte is asked once more, and the visitor gets one whole answer", async (t) => {
  const tries = [
    ["silent", "upstream-timeout"], ["headers-only", "upstream-timeout"], ["drop", "upstream-unreachable"],
    ["empty", "upstream-empty"], ["error", "upstream-500"], ["bad-gateway", "upstream-502"],
  ];
  for (const [mode, why] of tries) {
    const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 500});
    provider.setModes([mode, "stream"]);
    const answer = await chat(base);
    assert.equal(answer.status, 200, mode);
    assert.equal(answer.text, STREAM.join(""), `${mode}: the second answer, whole, and nothing of the first`);
    assert.equal(provider.requests.length, 2, mode);
    assert.deepEqual(provider.requests[1].body, provider.requests[0].body, mode);
    assert.equal(answer.headers["guild-relay-attempts"], "2", mode);
    assert.equal(answer.headers["access-control-expose-headers"], "Retry-After, Guild-Relay-Limit, Guild-Relay-Attempts", mode);
    assert.equal(answer.headers["guild-relay-limit"], undefined, mode);
    if (mode === "silent" || mode === "headers-only") {
      assert.equal(provider.requests[0].closed, true, `${mode}: the first try is hung up on, so two never run at once`);
    }
    // One line for the call, with the second try's tokens and why there was one.
    assert.equal(logs.length, 1, mode);
    assert.match(logs[0], new RegExp(` in=1200 out=300 status=200 retry=${why} \\d+ms$`), mode);
    // The dropped try is counted whole, the second as reported; nothing stays held.
    assert.equal(relay.spend.spent, estimateOf(provider) + callCostNano(1200, 300), mode);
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

test("both tries fail: one retry and no more, the relay's one sentence, and both are counted", async (t) => {
  const cases = [
    [["silent"], "no answer", "upstream-timeout", "upstream-timeout"],
    [["drop"], "no answer", "upstream-unreachable", "upstream-unreachable"],
    [["error"], "HTTP 500", "upstream-500", "upstream-500"],
    [["silent", "error"], "HTTP 500", "upstream-500", "upstream-timeout"],
    [["error", "empty"], "no answer", "upstream-empty", "upstream-500"],
  ];
  for (const [modes, said, reason, retry] of cases) {
    const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 100});
    provider.setModes(modes);
    const failed = await chat(base);
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream(said)}\n`);
    assert.equal(failed.headers["guild-relay-attempts"], "2");
    assert.equal(failed.headers["guild-relay-limit"], undefined);
    assert.equal(provider.requests.length, 2);
    assert.equal(logs.length, 1);
    assert.match(logs[0], new RegExp(` status=502 reason=${reason} retry=${retry} \\d+ms$`));
    assert.equal(relay.spend.spent, 2 * estimateOf(provider));
    assert.equal(relay.spend.held, 0);
    assert.equal(relay.active, 0);
  }
  // The second try's refusal is passed on as a first one's is, and costs nothing itself.
  const {base, relay, provider} = await startRelay(t);
  provider.setModes(["error", "rate-limit"]);
  const refused = await chat(base);
  assert.equal(refused.status, 429);
  assert.equal(refused.text, `${RELAY_MESSAGES.upstream("HTTP 429")}\n`);
  assert.equal(relay.spend.spent, estimateOf(provider));
});

test("once a byte of the answer is on its way the call is never repeated, however it ends", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 500});
  provider.setMode("partial");
  const cut = await chat(base);
  assert.equal(cut.status, 200);
  assert.equal(cut.text, STREAM[0]);
  assert.equal(provider.requests.length, 1);
  assert.equal(cut.headers["guild-relay-attempts"], undefined);
  assert.match(logs[0], /in=- out=- \(estimated\) status=200 reason=stream-broken \d+ms$/);
  assert.equal(relay.spend.spent, estimateOf(provider));
  // The same after a retry: two requests, not three.
  provider.setModes(["silent", "partial"]);
  assert.equal((await chat(base)).text, STREAM[0]);
  assert.equal(provider.requests.length, 3);
  assert.match(logs[1], /status=200 reason=stream-broken retry=upstream-timeout \d+ms$/);
});

test("no second try for what the provider refused itself, or for what the relay declines", async (t) => {
  const {base, relay, provider} = await startRelay(t);
  for (const [mode, status] of [["rate-limit", 429], ["echo-key", 502]]) {
    provider.setMode(mode);
    const before = provider.requests.length;
    const refused = await chat(base);
    assert.equal(refused.status, status);
    assert.equal(refused.headers["guild-relay-attempts"], undefined);
    assert.equal(provider.requests.length, before + 1, mode);
  }
  assert.equal(relay.spend.spent, 0);
  relay.active = relay.maxConcurrent;
  const before = provider.requests.length;
  const busy = await chat(base);
  assertDeclined(busy, RELAY_MESSAGES.busy, "busy");
  assert.equal(busy.headers["guild-relay-attempts"], undefined);
  assert.equal(provider.requests.length, before);
});

test("the second try needs its own room under the day's money, in all and per address", async (t) => {
  const first = await startRelay(t);
  await chat(first.base);
  const estimate = estimateOf(first.provider);
  for (const [caps, why] of [[{dailyCap: 2 * estimate - 1}, "daily-cap"], [{addressCap: 2 * estimate - 1}, "address-cap"]]) {
    const spend = new RelaySpend(caps);
    const {base, provider, logs} = await startRelay(t, {spend: spend});
    provider.setMode("error");
    const failed = await chat(base);
    // It was the provider that failed, and the sentence says so.
    assert.equal(failed.status, 502);
    assert.equal(failed.text, `${RELAY_MESSAGES.upstream("HTTP 500")}\n`);
    assert.equal(failed.headers["guild-relay-attempts"], undefined);
    assert.equal(provider.requests.length, 1, why);
    assert.match(logs[0], new RegExp(` status=502 reason=upstream-500 no-retry=${why} \\d+ms$`));
    assert.equal(spend.spent, estimate);
    assert.equal(spend.held, 0);
    assertDeclined(await chat(base), RELAY_MESSAGES[why === "daily-cap" ? "dailyCap" : "addressCap"], why);
  }
  // With room for exactly two, both are asked, and never more is counted than the cap.
  const spend = new RelaySpend({dailyCap: 2 * estimate});
  const {base, provider} = await startRelay(t, {spend: spend});
  provider.setMode("error");
  await chat(base);
  assert.equal(provider.requests.length, 2);
  assert.equal(spend.spent, 2 * estimate);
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
  for (const [code, cost] of [["ECONNREFUSED", 0], ["ENOTFOUND", 0], ["UND_ERR_CONNECT_TIMEOUT", 0], ["ECONNRESET", 2 * estimate], ["UND_ERR_SOCKET", 2 * estimate]]) {
    const {base, relay, logs} = await startRelay(t, {fetchImpl: failure(code)});
    assert.equal((await chat(base)).status, 502);
    assert.equal(relay.spend.spent, cost, code);
    assert.match(logs[0], /reason=upstream-unreachable retry=upstream-unreachable/);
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

test("a visitor who leaves while the provider is silent: no second try, and the first is counted", async (t) => {
  const {base, relay, provider, logs} = await startRelay(t, {silenceMs: 60000});
  provider.setMode("silent");
  const {hostname, port} = new URL(base);
  const request = http.request({hostname, port, path: "/llm/v1/chat/completions", method: "POST", headers: {"Content-Type": "application/json", Origin: PAGE}});
  request.on("error", () => {});
  request.end(JSON.stringify(chatBody()));
  while (provider.requests.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  request.destroy();
  while (logs.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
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
  assert.match(logs[0], /reason=upstream-timeout \d+ms$/);
  assert.equal(relay.active, 0);
  provider.setMode("stall");
  assert.equal((await chat(base)).text, STREAM[0]);
  assert.equal(provider.requests.length, 2);
  assert.match(logs[1], /status=200 reason=stopped \d+ms$/);
  assert.equal(relay.active, 0);
});

test("the relay's times: two silent tries end before a proxy's 60 seconds, and a whole call before the desk's 90", async () => {
  const {MemberCalls} = await import("../../../sites/desk/js/member-calls.js");
  assert.equal(RELAY_SILENCE_TIMEOUT_MS, 25000);
  assert.ok(2 * RELAY_SILENCE_TIMEOUT_MS + RELAY_RETRY_PAUSE_MS < 60000);
  assert.ok(RELAY_UPSTREAM_TIMEOUT_MS > 2 * RELAY_SILENCE_TIMEOUT_MS + RELAY_RETRY_PAUSE_MS);
  assert.ok(RELAY_UPSTREAM_TIMEOUT_MS < MemberCalls.TIME_LIMIT_MS);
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
