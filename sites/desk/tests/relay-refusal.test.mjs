// Guild Street's relay declines a chat it cannot serve with status 200 and one sentence as a
// chat reply, marked by its Guild-Relay-Limit header (services/arbiter/src/llm-relay.mjs).
// That sentence must never be taken for an agent's answer: the runtime, the desk's chat and
// a round of members treat it exactly as they treated the error status that came before.
// Each check runs the real relay and the real runtime, reason by reason, beside a stand-in
// for the older reply (429 or 503, text/plain). No provider is called.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { LlmClient } from "../runtime/llm.js";
import { TraceBus } from "../runtime/trace.js";
import { App, AssistantMount, DeskHarness } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { LlmRelay, RELAY_LIMITS, RELAY_MESSAGES, RelaySpend } from "../../../services/arbiter/src/llm-relay.mjs";
import { RELAY_MODELS } from "../../../services/arbiter/src/policy.js";

const { ModelAccess } = await import("../js/model-access.js");
const { MemberCalls } = await import("../js/member-calls.js");
const { RecordedRun } = await import("../js/recorded-run.js");
const { RelayCalls } = await import("../js/relay-calls.js");

// The members' files come from the fixtures' fake web; the model client stays the real one,
// and what it sends goes to the relay under test.
const realChat = LlmClient.prototype.chat;
const realFetch = globalThis.fetch;
FakeWeb.install();
DeskEngine.useScriptedMembers();
LlmClient.prototype.chat = realChat;
const webFetch = globalThis.fetch;

const MODEL = RELAY_MODELS[0];
const VISITOR_KEY = "sk-test-VISITOR-KEY-0000-1111-2222";

/**
 * Each reason the relay declines a chat for: its sentence, relay options that bring it about,
 * and the board's notice for it (up to the time, which each run has its own). A member's card
 * says the notice's first sentence, or, where that speaks of now, what happened (CARD_LEADS).
 */
const CARD_LEADS = {"not-configured": "The AI could not be reached.", "busy": "Guild Street's free AI was busy."};
const REASONS = {
  "not-configured": {sentence: RELAY_MESSAGES.notConfigured, options: () => ({apiKey: ""}), notice: /^Can't reach the AI now\. See the recorded run in a new tab, or use your own AI\.$/},
  "busy": {sentence: RELAY_MESSAGES.busy, options: () => ({}), busy: true, notice: /^Guild Street's free AI is busy\. .*see the recorded run in a new tab, or use your own AI\.$/},
  "burst-limit": {sentence: RELAY_MESSAGES.burst, options: () => ({burst: new MemoryAttemptCounter({limit: 0, windowMs: 600000})}), notice: /^Too many requests from your network address\. Try again at .*see the recorded run in a new tab, or use your own AI\.$/},
  "day-limit": {sentence: RELAY_MESSAGES.day, options: () => ({day: new MemoryAttemptCounter({limit: 0, windowMs: 24 * 3600000})}), notice: /^Your network address has used today's free AI on Guild Street\. It resets at .*see the recorded run in a new tab, or use your own AI\.$/},
  "daily-cap": {sentence: RELAY_MESSAGES.dailyCap, options: () => ({spend: new RelaySpend({dailyCap: 1})}), notice: /^Today's free AI on Guild Street is used up\. It resets at .*see the recorded run in a new tab, or use your own AI\.$/},
  "address-cap": {sentence: RELAY_MESSAGES.addressCap, options: () => ({spend: new RelaySpend({addressCap: 1})}), notice: /^Your network address has used today's free AI on Guild Street\. It resets at .*see the recorded run in a new tab, or use your own AI\.$/},
};

/**
 * Serve the real relay, and send the runtime's model calls to it.
 *
 * :param t: The test context: the server closes and fetch goes back after the test.
 * :param options: LlmRelay options.
 * :return: {base, relay, calls}: the relay's base URL, the relay, and each request to it as
 *   {headers, body}, with the reply it got under "reply".
 */
async function serveRelay(t, options = {}) {
  const relay = new LlmRelay(Object.assign({upstreamUrl: "http://127.0.0.1:9/never", apiKey: "otk_tests_only", log: () => {}}, options));
  const server = http.createServer((request, response) => relay.handle(request, response, new URL(request.url, "http://relay.invalid").pathname));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/llm/v1`;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(base)) {
      return webFetch(url, init);
    }
    const reply = await realFetch(url, init);
    calls.push({headers: init.headers, body: JSON.parse(init.body), reply: reply});
    return reply;
  };
  t.after(() => {
    globalThis.fetch = webFetch;
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  });
  return {base: base, relay: relay, calls: calls};
}

/**
 * The relay for one reason, in that state.
 *
 * :param t: The test context.
 * :param reason: A key of REASONS.
 * :return: As serveRelay().
 */
async function relayFor(t, reason) {
  const served = await serveRelay(t, REASONS[reason].options());
  if (REASONS[reason].busy) {
    served.relay.active = served.relay.maxConcurrent;
  }
  return served;
}

/**
 * The reply an older relay gave for the same reason: an error status with the sentence as
 * text/plain, and the same headers (none for a relay with no key).
 *
 * :param reason: A key of REASONS.
 * :param reply: The relay's reply now, for its Retry-After.
 * :return: The response.
 */
function olderReply(reason, reply) {
  const headers = {"Content-Type": "text/plain; charset=utf-8"};
  if (reason !== "not-configured") {
    headers["Retry-After"] = reply.headers.get("Retry-After");
    headers["Guild-Relay-Limit"] = RELAY_LIMITS[reason];
  }
  return new Response(`${REASONS[reason].sentence}\n`, {status: reason === "not-configured" ? 503 : 429, headers: headers});
}

/**
 * One model call of the runtime's client on the router the site pays for.
 *
 * :param base: The router's base URL.
 * :return: {error, deltas, end}: what the call threw, the text it gave the chat, and the
 *   trace's last event for it.
 */
async function modelCall(base) {
  const trace = new TraceBus();
  const client = new LlmClient({baseUrl: base, apiKey: VISITOR_KEY, trace: trace, publisherFunded: true});
  const deltas = [];
  let error = null;
  let result;
  try {
    result = await client.chat({model: MODEL, messages: [{role: "user", content: "Hello"}], origin: "test", onContentDelta: (text) => deltas.push(text)});
  } catch (caught) {
    error = caught;
  }
  assert.equal(result, undefined, "The relay's sentence came back as the model's answer.");
  return {error: error, deltas: deltas, end: trace.events.at(-1), trace: trace};
}

/**
 * A notice's words, with those of its links.
 *
 * :param node: The element, or a text.
 * :return: The words.
 */
function words(node) {
  return typeof node === "string" ? node : `${node.textContent || ""}${(node.children || []).map(words).join("")}`;
}

test("a marked reply fails the model call as the older error reply did, for each of the relay's reasons", async (t) => {
  assert.deepEqual(Object.keys(REASONS).sort(), Object.keys(RELAY_LIMITS).sort());
  for (const reason of Object.keys(REASONS)) {
    await t.test(reason, async (part) => {
      const {base, calls} = await relayFor(part, reason);
      const now = await modelCall(base);
      assert.equal(calls.length, 1);
      const reply = calls[0].reply;
      assert.equal(reply.status, 200);
      assert.equal(reply.headers.get("Guild-Relay-Limit"), RELAY_LIMITS[reason]);
      // The visitor's key is not in the call.
      assert.ok(!JSON.stringify([calls[0].headers, calls[0].body]).includes(VISITOR_KEY));
      globalThis.fetch = async () => olderReply(reason, reply);
      const before = await modelCall(base);
      assert.equal(now.error.message, REASONS[reason].sentence);
      assert.equal(now.error.message, before.error.message.trim());
      assert.equal(now.error.name, before.error.name);
      assert.deepEqual([now.deltas, before.deltas], [[], []], "Part of the sentence was streamed as an answer.");
      for (const run of [now, before]) {
        assert.equal(run.end.phase, "end");
        assert.equal(run.end.status, "error");
        assert.equal(run.end.streamChunk, undefined);
        assert.equal(ModelAccess.relayRefused(run.end, {mode: "live", reason: "relay"}), true);
      }
      assert.equal(now.end.retryAfter, before.end.retryAfter);
      assert.equal(now.end.relayLimit, RELAY_LIMITS[reason]);
      // The board words the same one notice from either.
      const clock = Date.parse("2026-12-23T03:00:00Z");
      assert.deepEqual(RecordedRun.relayNotice(now.end, clock), RecordedRun.relayNotice(before.end, clock));
      assert.equal(RecordedRun.relayNotice(now.end, clock).limit, reason === "not-configured" ? null : RELAY_LIMITS[reason]);
    });
  }
});

test("the header alone makes it a refusal, and only on the router the site pays for", async (t) => {
  const events = (content) => `data: ${JSON.stringify({model: "m", choices: [{index: 0, delta: content}]})}\n\ndata: [DONE]\n\n`;
  const reply = (body, headers = {}) => new Response(body, {status: 200, headers: {"Content-Type": "text/event-stream", ...headers}});
  t.after(() => {
    globalThis.fetch = webFetch;
  });
  const run = (response, options) => {
    globalThis.fetch = async () => response;
    return new LlmClient({baseUrl: "https://router.test/v1", apiKey: VISITOR_KEY, trace: new TraceBus(), ...options}).chat({model: "m", messages: []});
  };
  // A marked reply with no words, an unknown reason, or a tool call is a refusal all the same.
  await assert.rejects(run(reply("data: [DONE]\n\n", {"Guild-Relay-Limit": "daily-cap"}), {publisherFunded: true}), /did not take the message \(daily-cap\)/);
  await assert.rejects(run(reply(events({content: "Later."}), {"Guild-Relay-Limit": "something-new"}), {publisherFunded: true}), /^Error: Later\.$/);
  await assert.rejects(run(reply(events({content: "", tool_calls: [{index: 0, id: "a", function: {name: "website_set_request", arguments: "{}"}}]}), {"Guild-Relay-Limit": "busy"}), {publisherFunded: true}), /\(busy\)/);
  // An answer has no such header, and a visitor's own provider is read as before.
  assert.equal((await run(reply(events({content: "Hello."})), {publisherFunded: true})).content, "Hello.");
  assert.equal((await run(reply(events({content: "Hello."}), {"Guild-Relay-Limit": "busy"}), {})).content, "Hello.");
});

/**
 * The desk's engine on the relay Guild Street pays for, as its manifest sets it up.
 *
 * :param base: The relay's base URL.
 * :return: The engine.
 */
async function deskOnRelay(base) {
  const engine = await DeskEngine.start();
  engine.byokKey = "";
  engine.top.llm = new LlmClient({baseUrl: base, trace: engine.trace, publisherFunded: true});
  engine.userRouter = {baseUrl: base, mock: false, publisherFunded: true};
  engine.publisherFundedLLM = true;
  return engine;
}

test("the desk's chat: a declined message ends the turn as an error, after the first call or in the middle of its tools", async (t) => {
  const {base, calls} = await relayFor(t, "daily-cap");
  const engine = await deskOnRelay(base);
  await assert.rejects(engine.runTurn("A landing page in Japanese"), (error) => error.message === RELAY_MESSAGES.dailyCap);
  assert.equal(calls.length, 1, "The loop went on after the refusal.");
  // Nothing of it is kept as the conversation: the next message does not quote it.
  assert.deepEqual(engine.history, []);

  // The first call is answered with a tool call; the next one is over the limit.
  const tool = {id: "call-1", index: 0, type: "function", function: {name: "scoper", arguments: JSON.stringify({request: "Split it."})}};
  const upstream = [];
  const midway = await serveRelay(t, {
    burst: new MemoryAttemptCounter({limit: 1, windowMs: 600000}),
    fetchImpl: async (url, init) => {
      upstream.push(JSON.parse(init.body));
      return new Response(`data: ${JSON.stringify({model: MODEL, choices: [{index: 0, delta: {tool_calls: [tool]}, finish_reason: "tool_calls"}]})}\n\ndata: [DONE]\n\n`, {status: 200, headers: {"Content-Type": "text/event-stream"}});
    },
  });
  const later = await deskOnRelay(midway.base);
  await assert.rejects(later.runTurn("A landing page in Japanese"), (error) => error.message === RELAY_MESSAGES.burst);
  assert.equal(upstream.length, 1);
  // The scoper was declined, then the guildmaster: his next call holds an error, no answer.
  assert.equal(midway.calls.length, 3);
  const told = midway.calls[2].body.messages.at(-1);
  assert.equal(told.role, "tool");
  assert.equal(told.content, `Error from tool 'scoper': ${RELAY_MESSAGES.burst}`);
  assert.deepEqual(later.history, []);
});

test("a round of members: a declined agent gives no answer, no card is drawn from the sentence, and the board offers the recorded run", async (t) => {
  const roundWith = async (part, reason, older) => {
    const served = await relayFor(part, reason);
    const engine = await deskOnRelay(served.base);
    const reads = [];
    AssistantMount.calls.readBridge = DeskEngine.bridge(reads);
    if (older) {
      const relayFetch = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        const reply = await relayFetch(url, init);
        return String(url).startsWith(served.base) ? olderReply(reason, reply) : reply;
      };
    }
    // As js/front-door.js listens, once the relay took the run at its /models read.
    const notice = document.querySelector("#relay-down");
    notice.hidden = true;
    engine.trace.addEventListener("event", (event) => {
      if (ModelAccess.relayRefused(event.detail || {}, {mode: "live", reason: "relay"})) {
        RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", event.detail || {}, {now: Date.parse("2026-12-23T03:00:00Z")});
      }
    });
    assert.equal(App.page.recordRequest({request: "A landing page in Japanese", deadline: MemberFixtures.DEADLINE}).ok, true);
    assert.equal(App.page.setWorkPackages(MemberFixtures.PACKAGES).ok, true);
    assert.equal(App.page.findCandidates().ok, true);
    for (const entry of [...App.page.selected]) {
      App.page.selectMember(entry.handle, false);
    }
    for (const handle of ["mina", "kenji"]) {
      assert.equal(App.page.selectMember(handle, true).ok, true);
    }
    DeskEngine.cards = [];
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    const round = App.page.getState().round;
    return {
      calls: served.calls.length,
      reads: reads,
      round: JSON.parse(JSON.stringify({answers: round.answers, asked: round.asked, answered: round.answered, noAnswer: round.noAnswer, teams: round.teams})),
      cards: document.getElementById("answer-list").children.map((item) => DeskHarness.allTexts(item)),
      status: document.getElementById("answers-status").textContent,
      hidden: notice.hidden,
      notice: words(notice),
    };
  };
  for (const reason of Object.keys(REASONS)) {
    await t.test(reason, async (part) => {
      const now = await roundWith(part, reason, false);
      assert.equal(now.calls, 2, "Each member's agent makes one call, and stops at the refusal.");
      assert.deepEqual([now.round.asked, now.round.answered], [2, 0]);
      assert.deepEqual(now.round.teams.options, []);
      for (const answer of now.round.answers) {
        assert.equal(answer.status, "no_answer");
        assert.equal(answer.agentText, undefined, "The relay's sentence stands as the agent's words.");
        // Whose limit it is: Guild Street's, in the notice's own words, never the member's site's.
        assert.equal(answer.problem, `Their agent runs on Guild Street's free AI here, and could not answer. ${CARD_LEADS[reason] || /^[^.]+\./.exec(now.notice)[0]} See the notice at the top of your board.`);
      }
      // Nobody answered, so no site was read to check an answer.
      assert.deepEqual(now.reads, []);
      for (const card of now.cards) {
        assert.ok(!card.some((text) => /^Their agent wrote|Answer stands|Unclear answer/.test(text)), card.join(" / "));
      }
      assert.equal(now.hidden, false, "The board does not offer the recorded run.");
      assert.match(now.notice, REASONS[reason].notice);
      assert.doesNotMatch(JSON.stringify([now.cards, now.status]), /Error from/, "A card names the member's site for Guild Street's limit.");
      // The older reply gives the same page, word for word.
      assert.deepEqual(await roundWith(part, reason, true), now);
    });
  }
});

test("only a call that Guild Street's free AI refused is said to be its limit: a member's own site keeps its failure", () => {
  const said = RELAY_MESSAGES.dailyCap;
  const spans = (host, round, error = said) => new Map([
    ["r1", {id: "r1", kind: "run", parent: null}],
    ["r2", {id: "r2", kind: "run", parent: null}],
    ["site", {id: "site", kind: "remote_call", parent: round, peerOrigin: host}],
    ["agent", {id: "agent", kind: "agent", parent: "site"}],
    ["call", {id: "call", kind: "model_call", parent: "agent", status: "error", error: error, relayLimit: "daily-cap"}],
  ]);
  const word = (each, problem, paidBySite = true, yours = false) => {
    const calls = Object.create(MemberCalls.prototype);
    calls.engine = {trace: {spans: each}, top: {llm: {baseUrl: "https://relay.test/llm/v1", publisherFunded: paidBySite}}};
    return calls.withoutBlame({ok: false, problem: problem}, "mina.test", "r2", yours).problem;
  };
  const limit = "agent runs on Guild Street's free AI here, and could not answer. Today's free AI on Guild Street is used up. See the notice at the top of your board.";
  const blamed = `Error from mina.test: ${said}`;
  assert.equal(word(spans("mina.test", "r2"), blamed), `Their ${limit}`);
  assert.equal(word(spans("mina.test", "r2"), blamed, true, true), `Your ${limit}`);
  // the visitor's own AI failed, another member's agent was refused, or an earlier round's
  assert.equal(word(spans("mina.test", "r2"), blamed, false), blamed);
  assert.equal(word(spans("aiko.test", "r2"), blamed), blamed);
  assert.equal(word(spans("mina.test", "r1"), blamed), blamed);
  // the member's site is what failed, though a call was refused as well
  const down = "Could not reach mina.test: the site is down or does not let other sites read its files.";
  assert.equal(word(spans("mina.test", "r2"), down), down);
  // an answer is left as it is
  const answer = {ok: true, text: "TAKES: design"};
  assert.equal(MemberCalls.prototype.withoutBlame.call({}, answer, "mina.test", "r2"), answer);
});

test("one failed call, and then the AI answers: the notice says so, and stays as it was while the failures go on", async (t) => {
  const live = {mode: "live", reason: "relay"};
  // The real relay and the real client; the provider behind it fails call by call, as told. The
  // relay asks a failing provider up to three times, so a call that fails has failed three there.
  const upstream = [];
  const {base} = await serveRelay(t, {retryPausesMs: [0, 0], fetchImpl: async () => {
    const fails = upstream.shift();
    return fails
      ? new Response("no", {status: 502})
      : new Response(`data: ${JSON.stringify({model: MODEL, choices: [{index: 0, delta: {content: "TAKES: design"}, finish_reason: "stop"}]})}\n\ndata: [DONE]\n\n`, {status: 200, headers: {"Content-Type": "text/event-stream"}});
  }});
  const trace = new TraceBus();
  const client = new LlmClient({baseUrl: base, apiKey: "", trace: trace, publisherFunded: true});
  const calls = new RelayCalls();
  const notice = document.querySelector("#relay-down");
  notice.hidden = true;
  const at = new Date(2026, 11, 24, 14, 5, 40).getTime();
  // As FrontDoor.onRelayCall() does with each event.
  trace.addEventListener("event", (event) => {
    const now = calls.take(event.detail, live, at);
    if (now === "failed") {
      RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", event.detail, {now: at});
    } else if (now === "answering") {
      RecordedRun.sayAnswering(calls, at);
    }
  });
  const call = async (...tries) => {
    upstream.push(...(tries[0] && tries.length === 1 ? [true, true, true] : tries));
    await client.chat({model: MODEL, messages: [{role: "user", content: "Hello"}], origin: "test"}).catch(() => {});
    assert.equal(upstream.length, 0, "The relay asked as often as told.");
    return words(notice);
  };
  const down = "Can't reach the AI now. See the recorded run in a new tab, or use your own AI.";
  await call(false);
  assert.equal(notice.hidden, true, "An answered call shows no notice.");
  await call(true, false);
  assert.equal(notice.hidden, true, "A call answered at the relay's second try shows none either.");
  assert.equal(await call(true), down);
  assert.equal(notice.hidden, false);
  assert.equal(await call(true), down, "It stays while the calls go on failing.");
  assert.equal(await call(false), "The AI is answering again. 2 calls to it failed, the last at 2:05 PM. If an answer is missing, ask again.");
  assert.equal(notice.hidden, false, "The chat and the cards point to it.");
  assert.equal(notice.children[0].tag, "strong");
  assert.ok(!notice.children.some((child) => child.tag === "a" || child.tag === "button"), "A way round the relay is still offered.");
  assert.equal(await call(false), "The AI is answering again. 2 calls to it failed, the last at 2:05 PM. If an answer is missing, ask again.");
  assert.equal(await call(true), down, "A later failure is said again in full.");
  notice.hidden = true;
});

test("calls overlap: one started after the failed one shows the AI answers, and a limit is over only for a call started after it", () => {
  const live = {mode: "live", reason: "relay"};
  const end = (startedAt, durationMs, more = {}) => ({kind: "model_call", phase: "end", status: "ok", contentChars: 12, toolCalls: [], startedAt: startedAt, durationMs: durationMs, ...more});
  const failed = (startedAt, durationMs, more = {}) => end(startedAt, durationMs, {status: "error", error: RELAY_MESSAGES.upstream("HTTP 502"), ...more});
  const after = (...events) => {
    const calls = new RelayCalls();
    return events.map((event) => calls.take(event, live, 1000));
  };
  // The guildmaster's closing call fails slowly, while members asked meanwhile have answered.
  assert.deepEqual(after(end(10, 5), failed(20, 60000), end(70000, 900)), [null, "failed", "answering"]);
  assert.deepEqual(after(end(3000, 900), failed(20, 60000)), [null, "answering"]);
  // A call that started before the failed one says nothing about what came after it.
  assert.deepEqual(after(failed(20, 5), end(10, 900)), ["failed", null]);
  // Too many requests: a call sent beside the refused one was the last one let through.
  const limit = {relayLimit: "burst", retryAfter: "300"};
  assert.deepEqual(after(failed(20, 5, limit), end(21, 900), end(400000, 900)), ["failed", null, "answering"]);
  // An answer without words or a tool is no sign that the AI answers; a tool call is one.
  assert.deepEqual(after(failed(20, 5), end(30, 5, {contentChars: 0}), end(40, 5, {contentChars: 0, toolCalls: ["quote_work"]})), ["failed", null, "answering"]);
  // Only this page's calls on Guild Street's relay count.
  const calls = new RelayCalls();
  assert.equal(calls.take(failed(20, 5), {mode: "live", reason: "own-key"}), null);
  assert.equal(calls.take(end(30, 5), live), null);
  assert.equal(calls.isAnswering(), false);
  assert.equal(calls.failedSince(0), false);
});

test("a turn that fails for a reason of its own, once the AI answers again, is not put down to the old notice", () => {
  const live = {mode: "live", reason: "relay"};
  const notice = document.querySelector("#relay-down");
  const kept = RelayCalls.page;
  RelayCalls.page = new RelayCalls();
  try {
    const now = Date.now();
    RelayCalls.page.take({kind: "model_call", phase: "end", status: "error", error: "x", startedAt: 10, durationMs: 5}, live, now - 60000);
    RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", {}, {now: now});
    assert.equal(AssistantMount.turnEnd({status: "error", durationMs: 200000}).reason, "refused");
    RelayCalls.page.take({kind: "model_call", phase: "end", status: "ok", contentChars: 5, startedAt: 90, durationMs: 5}, live, now - 30000);
    RecordedRun.sayAnswering(RelayCalls.page, now);
    assert.equal(notice.hidden, false);
    assert.equal(AssistantMount.turnEnd({status: "error", durationMs: 2000}).reason, "failed");
    assert.equal(AssistantMount.turnEnd({status: "error", durationMs: 200000}).reason, "refused", "The failed call was in this turn.");
  } finally {
    RelayCalls.page = kept;
    notice.hidden = true;
  }
});
