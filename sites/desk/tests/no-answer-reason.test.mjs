// A member's card says why their agent gave no answer, from what the runtime noted, never a
// reason that is only likely (QA 12/24: an empty answer was said to have "used up its steps
// first"), and the way to try again it names is on the page. The runtime runs for real on the
// scripted members' networks, with a scripted model.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { LlmClient } from "../runtime/llm.js";
import { App, AssistantMount, DeskHarness, PAGE_HTML } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";
import { MemberCalls } from "../js/member-calls.js";

FakeWeb.install();
DeskEngine.useScriptedMembers();

/**
 * Ask some members about the fixtures' packages, each agent's model scripted.
 *
 * :param models: Each member's model by handle: (call number) => {content, toolCalls}.
 * :return: Each member's card's texts by handle, and the answers as {handle: problem}.
 */
async function ask(models) {
  await DeskEngine.start();
  AssistantMount.calls.readBridge = DeskEngine.bridge([]);
  const count = {};
  LlmClient.prototype.chat = async (request) => {
    const member = MemberFixtures.MEMBERS.find((entry) => request.messages[0].content.includes(`You answer for ${entry.name},`));
    count[member.handle] = (count[member.handle] || 0) + 1;
    return models[member.handle](count[member.handle]);
  };
  assert.equal(App.page.recordRequest({request: "A landing page in Japanese", deadline: MemberFixtures.DEADLINE}).ok, true);
  assert.equal(App.page.setWorkPackages(MemberFixtures.PACKAGES).ok, true);
  assert.equal(App.page.findCandidates().ok, true);
  for (const entry of [...App.page.selected]) {
    App.page.selectMember(entry.handle, false);
  }
  for (const handle of Object.keys(models)) {
    assert.equal(App.page.selectMember(handle, true).ok, true);
  }
  DeskEngine.cards = [];
  document.getElementById("ask-button").dispatch("click");
  await App.page.finished;
  const cards = document.getElementById("answer-list").children.map((item) => DeskHarness.allTexts(item));
  return Object.fromEntries(Object.keys(models).map((handle) => [handle, {
    problem: App.page.round.memberOf(handle).problem,
    card: cards.find((texts) => texts.includes(MemberFixtures.member(handle).name)),
  }]));
}

const lookAgain = () => ({content: "Let me look.", toolCalls: [{id: "c1", type: "function", function: {name: "look_again", arguments: "{}"}}]});
const empty = () => ({content: " \n", toolCalls: []});

test("a card says which it was: an empty answer, or the steps used up", async () => {
  const said = await ask({mina: empty, kenji: lookAgain});
  assert.equal(said.mina.problem, "Their agent's answer came back empty.");
  assert.equal(said.kenji.problem, "Their agent used up its 6 steps before it could answer.");
  for (const {problem, card} of Object.values(said)) {
    for (const text of ["No answer", problem, "Left out of the team options.", App.TRY_AGAIN]) {
      assert.ok(card.includes(text), `The card does not show "${text}": ${JSON.stringify(card)}`);
    }
  }
  // An empty answer after a tool call, with steps left, used up nothing; and an earlier
  // round's reason is not this round's.
  const later = await ask({kenji: (count) => (count === 1 ? lookAgain() : empty())});
  assert.equal(later.kenji.problem, "Their agent's answer came back empty.");
  // A model that fails is neither.
  const failed = await ask({mina: () => {
    throw new Error("LLM HTTP 502");
  }});
  assert.match(failed.mina.problem, /^Error from localhost:8081: LLM HTTP 502/);
});

test("the reason is that member's own agent's, in that round; with none noted, none is given", () => {
  const spans = new Map([
    ["r1", {id: "r1", kind: "run", parent: null}],
    ["r2", {id: "r2", kind: "run", parent: null}],
    ["mina", {id: "mina", kind: "remote_call", parent: "r2", peerOrigin: "mina.test"}],
    ["helper", {id: "helper", kind: "agent", parent: "mina"}],
    ["aiko", {id: "aiko", kind: "remote_call", parent: "r2", peerOrigin: "aiko.test"}],
    ["before", {id: "before", kind: "remote_call", parent: "r1", peerOrigin: "tomas.test"}],
  ]);
  const calls = Object.create(MemberCalls.prototype);
  calls.engine = {trace: {spans: spans, events: [
    {kind: "step_limit", parent: "before", maxSteps: 12},
    {kind: "step_limit", parent: "aiko", maxSteps: 12},
    // an agent hers asked used up its own steps; hers then sent an empty answer
    {kind: "empty_answer", parent: "mina"},
    {kind: "step_limit", parent: "helper", maxSteps: 3},
  ]}};
  const problem = (host, yours = false) => MemberCalls.outcome({text: ""}, () => calls.silence(host, "r2"), yours).problem;
  assert.equal(problem("mina.test"), "Their agent's answer came back empty.");
  assert.equal(problem("aiko.test"), "Their agent used up its 12 steps before it could answer.");
  assert.equal(problem("aiko.test", true), "Your agent used up its 12 steps before it could answer.");
  assert.equal(problem("tomas.test"), "Their agent's answer had no words this page can read.");
  assert.deepEqual(MemberCalls.outcome({text: "TAKES: design"}, () => assert.fail("An answer needs no reason.")), {ok: true, text: "TAKES: design"});
});

test("the way to try again is where the card says: in the fold, under the answers", () => {
  const summary = document.getElementById("who-asked-summary");
  assert.ok(PAGE_HTML.includes('id="who-asked-summary"'));
  assert.equal(summary.hidden, false);
  const named = /“([^”]+)”/.exec(App.TRY_AGAIN)[1];
  assert.match(PAGE_HTML, new RegExp(`id="who-asked-summary"[^>]*>\\s*${named}`));
  assert.match(App.TRY_AGAIN, /below the answers/);
  assert.match(PAGE_HTML, /<button id="ask-button"/);
});
