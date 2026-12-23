// Checks how the desk decides which run "Pin it" starts (js/model-access.js): live with
// the visitor's own key, live on Guild Street's relay only while its GET /models says it can
// take a call, and the recorded run otherwise, or when the address asks with ?recorded.
// No model is called: the engines are stand-ins and the relay is a fake fetch.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ModelAccess } from "../js/model-access.js";

const RELAY = "http://127.0.0.1:8090/llm/v1";
const MODEL = "anthropic/claude-haiku-5.5";

/**
 * A stand-in for the runtime's engine after boot.
 *
 * :param fields: The flags to set: byokKey, publisherFundedLLM, mockLLM, baseUrl.
 * :return: The engine.
 */
function engine(fields = {}) {
  return {
    byokKey: fields.byokKey || "",
    publisherFundedLLM: Boolean(fields.publisherFundedLLM),
    mockLLM: Boolean(fields.mockLLM),
    top: {llm: {baseUrl: fields.baseUrl === undefined ? RELAY : fields.baseUrl, publisherFunded: Boolean(fields.publisherFundedLLM)}},
  };
}

/**
 * A fake fetch that answers the relay's GET /models and notes each call.
 *
 * :param answer: (url) => a Response, or a thrown error.
 * :return: The fetch, with calls.
 */
function relay(answer) {
  const fetch = async (url, init) => {
    fetch.calls.push({url: String(url), method: init && init.method});
    return answer(url);
  };
  fetch.calls = [];
  return fetch;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {status: status, headers: {"Content-Type": "application/json"}});

/**
 * The visitor's own key makes a live run on their model, without asking the relay.
 */
async function testOwnKeyIsLive() {
  const fetch = relay(() => json({relay: {available: false}}));
  const decision = await ModelAccess.decide({engine: engine({byokKey: "sk-test-not-real"}), search: "", model: "alibaba/qwen3.8-flash", fetch: fetch});
  assert.deepEqual(decision, {mode: "live", model: "alibaba/qwen3.8-flash", reason: "own-key"});
  assert.equal(fetch.calls.length, 0);
  // "demo" is the runtime's placeholder, not a key.
  const demo = await ModelAccess.decide({engine: engine({byokKey: "demo"}), search: "", model: MODEL, fetch: fetch});
  assert.equal(demo.mode, "recorded");
  assert.equal(demo.reason, "no-key");
}

/**
 * The relay makes a live run only while GET /models says it can take a call; otherwise,
 * and when it cannot be read, the run is recorded.
 */
async function testRelayOnlyWhenAvailable() {
  const on = relay(() => json({object: "list", data: [{id: MODEL}], relay: {paidBy: "Guild Street", configured: true, available: true}}));
  assert.deepEqual(await ModelAccess.decide({engine: engine({publisherFundedLLM: true}), search: "", model: MODEL, fetch: on}), {mode: "live", model: MODEL, reason: "relay"});
  assert.deepEqual(on.calls, [{url: `${RELAY}/models`, method: "GET"}]);
  const cases = [
    ["no provider key on the relay", () => json({relay: {configured: false, available: false}})],
    ["today's allowance used up", () => json({relay: {configured: true, available: false}})],
    ["an error", () => json({error: "x"}, 500)],
    ["not JSON", () => new Response("<html>", {status: 200})],
    ["no relay block", () => json({data: []})],
    ["unreachable", () => { throw new TypeError("Failed to fetch"); }],
  ];
  for (const [what, answer] of cases) {
    const decision = await ModelAccess.decide({engine: engine({publisherFundedLLM: true}), search: "", model: MODEL, fetch: relay(answer)});
    assert.deepEqual(decision, {mode: "recorded", model: MODEL, reason: "relay-off"}, what);
  }
  // A relay address with a trailing slash is read at the same place.
  const slash = relay(() => json({relay: {available: true}}));
  await ModelAccess.decide({engine: engine({publisherFundedLLM: true, baseUrl: `${RELAY}/`}), search: "", model: MODEL, fetch: slash});
  assert.equal(slash.calls[0].url, `${RELAY}/models`);
}

/**
 * ?recorded asks for the recorded run whatever is available; no runtime, the mock, and no
 * key at all are no model.
 */
async function testForcedAndNoModel() {
  const fetch = relay(() => json({relay: {available: true}}));
  for (const search of ["?recorded", "?recorded=1", "?open&recorded"]) {
    const decision = await ModelAccess.decide({engine: engine({byokKey: "sk-test-not-real"}), search: search, model: MODEL, fetch: fetch});
    assert.equal(decision.mode, "recorded");
    assert.equal(decision.reason, "forced");
  }
  assert.equal(fetch.calls.length, 0);
  assert.equal(ModelAccess.forced("?recordedx"), false);
  assert.equal((await ModelAccess.decide({engine: null, search: "", model: "", fetch: fetch})).reason, "no-runtime");
  assert.equal((await ModelAccess.decide({engine: {top: null}, search: "", model: "", fetch: fetch})).reason, "no-runtime");
  assert.equal((await ModelAccess.decide({engine: engine({mockLLM: true, publisherFundedLLM: true}), search: "", model: MODEL, fetch: fetch})).reason, "mock");
  assert.equal((await ModelAccess.decide({engine: engine(), search: "", model: MODEL, fetch: fetch})).reason, "no-key");
}

/**
 * The status line for each decision; the model's name is the one decided, never fixed text.
 */
function testStatusText() {
  assert.equal(ModelAccess.statusText(null), "Checking for an AI model…");
  assert.equal(ModelAccess.statusText({mode: "live", model: MODEL}), `Read by ${MODEL}.`);
  assert.equal(ModelAccess.statusText({mode: "live", model: "some/other-model"}), "Read by some/other-model.");
  assert.equal(ModelAccess.statusText({mode: "live", model: ""}), "Read by your AI model.");
  assert.equal(ModelAccess.statusText({mode: "recorded", model: MODEL}), "Recorded run, no key needed.");
}

/**
 * The relay took the run at /models but refuses a model call (429 over its limit per
 * address, 502 from the provider, or no answer): the page offers the recorded run. Other
 * runs, and calls that did not fail, offer nothing (QA D2, defect 4).
 */
function testRelayRefusalOffersTheRecordedRun() {
  const relayRun = {mode: "live", model: MODEL, reason: "relay"};
  for (const status of [429, 502, undefined]) {
    const event = {kind: "model_call", phase: "end", status: "error", httpStatus: status, error: "The AI provider at 127.0.0.1:8090 is busy or unavailable (HTTP 502)."};
    assert.equal(ModelAccess.relayRefused(event, relayRun), true, String(status));
  }
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "end", status: "ok"}, relayRun), false);
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "end", status: "steered"}, relayRun), false);
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "start"}, relayRun), false);
  assert.equal(ModelAccess.relayRefused({kind: "tool_call", phase: "end", status: "error"}, relayRun), false);
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "end", status: "error"}, {mode: "live", model: MODEL, reason: "own-key"}), false);
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "end", status: "error"}, {mode: "recorded", model: MODEL, reason: "relay-off"}), false);
  assert.equal(ModelAccess.relayRefused({kind: "model_call", phase: "end", status: "error"}, null), false);
  // The recorded run's address: ?recorded, on the board, whatever else the address had.
  assert.equal(ModelAccess.recordedUrl("http://127.0.0.1:8080/#board"), "http://127.0.0.1:8080/?recorded#board");
  assert.equal(ModelAccess.recordedUrl("https://guildstreet.site/?open=1"), "https://guildstreet.site/?open=1&recorded#board");
  assert.equal(ModelAccess.recordedUrl("http://127.0.0.1:8080/?recorded#board"), "http://127.0.0.1:8080/?recorded#board");
  assert.equal(ModelAccess.forced(new URL(ModelAccess.recordedUrl("http://127.0.0.1:8080/")).search), true);
}

/**
 * The desk's manifest names the relay as a publisher-funded router, so a keyless visitor's
 * engine asks it, and the relay's /models answer is what the decision reads.
 */
async function testManifestNamesTheRelay() {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const router = manifest.llm_router;
  assert.ok(router && router.publisher_funded === true, "The manifest has no publisher-funded router.");
  assert.match(router.base_url, /\/llm\/v1\/?$/);
  const relayCode = await readFile(new URL("../../../services/arbiter/src/llm-relay.mjs", import.meta.url), "utf8");
  assert.ok(relayCode.includes("available: this.configured && this.spend.spent + this.spend.held < this.spend.dailyCap"), "The relay's /models no longer says whether it can take a call.");
}

test("the visitor's own key makes a live run on their model", testOwnKeyIsLive);
test("the relay makes a live run only while its /models says it can take a call", testRelayOnlyWhenAvailable);
test("?recorded, no runtime, the mock and no key give the recorded run", testForcedAndNoModel);
test("the status line for each decision", testStatusText);
test("the manifest names the relay the decision reads", testManifestNamesTheRelay);
test("a model call the relay refuses offers the recorded run", testRelayRefusalOffersTheRecordedRun);
