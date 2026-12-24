// "What left this browser" lists what left it (QA 12/24): a sentence the visitor declined, the
// peer policy refused or that never got as far as the member's agent is not in the list of what was
// sent, and stands under "Not sent" with its reason. The runtime and the page code are real; the
// members are scripted (tests/member_fixtures.mjs).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, AssistantMount } from "./site_harness.mjs";
import { DeskEngine, FakeWeb } from "./member_fixtures.mjs";

// After the harness has put its stand-in page in place, as index.html loads it after the board.
const { NotSent } = await import("../js/not-sent.js");

FakeWeb.install();
DeskEngine.useScriptedMembers();

const SENTENCE = "Can you take a small translation package (Japanese version) due 2026-12-15?";
const KENJI = {handle: "kenji", networkUrl: "https://kenji.example/kenji_agent", requestText: SENTENCE};

/**
 * Ask in one round and wait for every call to end.
 *
 * :param list: The calls.
 * :param prepare: (engine, calls) => nothing, before the round.
 * :return: {calls, outcomes, shown}: shown is the "Not sent" list's lines.
 */
async function round(list, prepare = () => {}) {
  const engine = await DeskEngine.start();
  const calls = AssistantMount.calls;
  DeskEngine.cards = [];
  FakeWeb.fetched.length = 0;
  FakeWeb.modelCalls.length = 0;
  prepare(engine, calls);
  const outcomes = await Promise.all(calls.ask(list));
  await calls.idle();
  const box = document.querySelector("#unsent-list");
  return {calls: calls, outcomes: outcomes, shown: box.hidden ? [] : box.children.map((item) => item.textContent)};
}

test("a sentence the peer policy refused is not listed as sent", async () => {
  const {calls, shown} = await round([KENJI], (engine) => {
    engine.top.manifest = {...engine.top.manifest, allowed_peers: []};
  });
  assert.deepEqual(FakeWeb.fetched, []);
  assert.deepEqual(calls.sent, []);
  assert.deepEqual(calls.unsent.map((entry) => [entry.handle, entry.host, entry.text, entry.reason]),
    [["kenji", "kenji.example", SENTENCE, "Could not ask kenji.example: Policy: kenji.example is not in guild_desk's allowed_peers; refusing to contact it."]]);
  assert.equal(shown.length, 1);
  assert.match(shown[0], /^\d\d:\d\d:\d\d, a sentence to Kenji Ito's agent \(kenji\.example\): “Can you take .*\?” Not sent\. Could not ask kenji\.example: Policy: /);
});

test("a sentence the visitor declined is not listed as sent", async () => {
  const {calls, shown} = await round([KENJI], (engine) => {
    // The page lets an approved call through without a card: here the card is asked, and declined.
    engine.onConsent = async () => "decline";
  });
  assert.deepEqual(FakeWeb.fetched, []);
  assert.deepEqual(FakeWeb.modelCalls, []);
  assert.deepEqual(calls.sent, []);
  assert.deepEqual(calls.unsent.map((entry) => entry.reason), ["You declined it."]);
  assert.match(shown[0], /” Not sent\. You declined it\.$/);
});

test("a sentence whose site is down did not go, and one that was answered did", async () => {
  const {calls, outcomes, shown} = await round([KENJI, {handle: "pia", networkUrl: "https://pia.example/pia_agent", requestText: "Can you build it?"}]);
  assert.deepEqual(outcomes.map((outcome) => outcome.ok), [true, false]);
  assert.deepEqual(calls.sent.map((entry) => [entry.kind, entry.handle, entry.text]), [["sentence", "kenji", SENTENCE]]);
  assert.equal(FakeWeb.modelCalls.length, 1);
  assert.deepEqual(calls.unsent.map((entry) => entry.handle), ["pia"]);
  assert.match(calls.unsent[0].reason, /^Could not reach pia\.example: /);
  assert.equal(shown.length, 1);
});

test("the list is hidden while everything approved went out, and tells the visitor's shop apart", async () => {
  const {calls, shown} = await round([KENJI]);
  assert.deepEqual(calls.unsent, []);
  assert.deepEqual(shown, []);
  assert.equal(document.querySelector("#unsent-list").hidden, true);
  assert.match(NotSent.line({at: 0, handle: "yours", host: "x", text: "Hi", reason: "You declined it.", yours: true}), /a sentence to your shop's agent: “Hi” Not sent\. You declined it\.$/);
  assert.ok(App.page.listeners.length > 0);
});
