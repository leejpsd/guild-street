// The board asks for a date before any member's agent is asked (js/ask-date.js; QA's production
// walk 12/24, P1-1): a request with no deadline, or with words that name no single day, used to
// go through Members and Teams and be refused at Settle, after the visitor typed their private
// terms. Tally House settles against one date, so the date is asked where Ask is, with ready
// dates to press, and nobody is asked without one.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness, SettleTerms } from "./site_harness.mjs";
import { AskDate } from "../js/ask-date.js";
import { VisitorWords } from "../js/visitor-words.js";
import { makeDeps, makeKeys, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";
import { settle } from "../../../services/arbiter/src/settle.js";

const $ = (id) => document.getElementById(id);
const LOGO = {kind: "logo", size: "small", label: "Bakery logo"};
const NOW = "2026-12-24T22:15:00";

/**
 * A board with the visitor's request, its packages and the members found, as the model's calls
 * leave it, and a connector that only counts whom it is asked to ask.
 *
 * :param request: The visitor's message.
 * :param packages: The packages recorded.
 * :return: {asked}: every sentence sent to a member's agent since.
 */
async function board(request, packages = [LOGO]) {
  App.fixedNow = NOW;
  App.page.replay = null;
  App.page.editingRequest = false;
  App.page.round = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.recordRequest({request: "x", deadline: ""});
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  VisitorWords.heard(request);
  await DeskHarness.call("set_request", {request: request});
  assert.equal((await DeskHarness.call("set_work_packages", {packages: packages})).result.ok, true);
  const asked = [];
  App.page.calls = {
    problem: () => null,
    ask: (list) => list.map((member) => {
      asked.push(member.requestText);
      return Promise.resolve({ok: false, reason: "Not asked in this test."});
    }),
    read: async () => ({ok: false, reason: "Not read in this test."}),
  };
  App.page.findCandidates();
  App.page.renderAsk();
  return {asked: asked};
}

/**
 * What the approval says about the date, or null while it asks nothing.
 */
function question() {
  return $("ask-deadline").hidden ? null : {
    title: $("ask-deadline-title").textContent,
    text: $("ask-deadline-text").textContent,
    dates: $("ask-dates").children.map(words),
    pressed: $("ask-dates").children.filter((button) => button.getAttribute("aria-pressed") === "true").map(words),
  };
}

/** A date's button as it reads: its two lines, one sentence. */
function words(button) {
  return DeskHarness.childTexts(button).join("");
}

const press = (index) => $("ask-dates").children[index].dispatch("click");
const sentences = () => $("ask-list").children.flatMap((item) => DeskHarness.allTexts(item)).filter((text) => text.startsWith("Can you take"));

test.after(() => {
  App.page.calls = null;
  App.page.round = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.fixedNow = null;
});

test("a request with no deadline: Ask is off, and the date is asked for above it, with ready dates", async () => {
  const {asked} = await board("I need a logo for my bakery.");
  assert.equal(App.page.deadline, "");
  assert.equal($("ask-button").textContent, "Ask 1 agent");
  assert.equal($("ask-button").disabled, true, "Ask can be pressed with no deadline.");
  assert.deepEqual(question(), {
    title: "No deadline.",
    text: AskDate.WHY,
    dates: ["In two weeks: Thu, Jan 7, 2027", "In three weeks: Thu, Jan 14, 2027", "In four weeks: Thu, Jan 21, 2027"],
    pressed: [],
  });
  // The sentence shown is the one that would go, less the date it waits for.
  assert.deepEqual(sentences(), ["Can you take a small logo package (Bakery logo) due (your date)?"]);
  // Nobody is asked by any other way either.
  assert.deepEqual(App.page.askSelected(), {ok: false, reason: AskDate.WHY, field: "deadline"});
  assert.equal(App.page.round, null);
  assert.deepEqual(asked, []);
});

test("one press sets the date, the sentences carry it, and Ask is on", async () => {
  const {asked} = await board("I need a logo for my bakery.");
  press(0);
  assert.equal(App.page.deadline, "2027-01-07");
  assert.equal($("ask-button").disabled, false);
  assert.equal($("request-summary-due").textContent, "Due Thu, Jan 7, 2027");
  assert.deepEqual(sentences(), ["Can you take a small logo package (Bakery logo) due 2027-01-07?"]);
  // The choice stays in view, so it can be changed without looking for the field.
  assert.deepEqual([question().title, question().pressed], ["Due Thu, Jan 7, 2027.", ["In two weeks: Thu, Jan 7, 2027"]]);
  press(2);
  assert.deepEqual([App.page.deadline, question().pressed], ["2027-01-21", ["In four weeks: Thu, Jan 21, 2027"]]);
  assert.equal(App.page.askSelected().ok, true);
  await App.page.finished;
  assert.deepEqual(asked, ["Can you take a small logo package (Bakery logo) due 2027-01-21?"]);
  assert.equal(App.page.round.deadline, "2027-01-21");
});

test("another date can be typed there, and a day gone by is refused in place", async () => {
  await board("I need a logo for my bakery.");
  const field = $("ask-date");
  field.value = "2026-12-01";
  field.dispatch("change");
  assert.equal(App.page.deadline, "");
  assert.equal($("ask-date-message").textContent, "Pick a deadline from today, Thu, Dec 24, 2026, onward.");
  assert.equal($("ask-button").disabled, true);
  field.value = "2027-02-10";
  field.dispatch("change");
  assert.deepEqual([App.page.deadline, $("ask-date-message").textContent, $("ask-button").disabled], ["2027-02-10", "", false]);
  assert.deepEqual([question().title, question().pressed], ["Due Wed, Feb 10, 2027.", []]);
  // Emptied again: the question is back.
  field.value = "";
  field.dispatch("change");
  assert.deepEqual([App.page.deadline, question().title, $("ask-button").disabled], ["", "No deadline.", true]);
});

test("words that name no single day are quoted in the question, and any other way to the date answers it", async () => {
  await board("I need a logo for my bakery, before Christmas.");
  assert.deepEqual([question().title, question().text], ["No deadline.", `“before Christmas” is not one exact date. ${AskDate.WHY}`]);
  assert.equal($("ask-button").disabled, true);
  // The request form's own field.
  App.page.deadlineField.value = "2027-01-22";
  App.page.onDeadlineChange();
  assert.deepEqual([question(), $("ask-button").disabled], [null, false]);
  // The chat: taken back, then given.
  VisitorWords.heard("No deadline after all");
  App.page.endTurn();
  assert.deepEqual([question().title, question().text, $("ask-button").disabled], ["No deadline.", AskDate.WHY, true]);
  VisitorWords.heard("January 15 is fine");
  App.page.endTurn();
  assert.deepEqual([App.page.deadline, question(), $("ask-button").disabled], ["2027-01-15", null, false]);
});

test("a request with a date asks nothing, and the guildmaster hears that a date is needed", async () => {
  await board("I need a logo for my bakery in two weeks.");
  assert.deepEqual([App.page.deadline, question(), $("ask-button").disabled], ["2027-01-07", null, false]);
  assert.match(App.page.summary(), /Deadline: Thu, Jan 7, 2027\.$/);
  await board("I need a logo for my bakery.");
  assert.match(App.page.summary(), /No deadline yet: pick a date before you ask members\.$/);
});

test("a recorded run with its date taken out offers the recording's own date, and no other", async () => {
  await board("I need a logo for my bakery in two weeks.");
  App.recordedDay = "2026-12-10T12:00:00";
  App.page.replay = {recordedOn: "2026-12-10", deadline: "2027-01-07", deadlineDays: 28, sentences: [], log: []};
  try {
    App.page.setDeadline("");
    assert.deepEqual(question(), {title: "No deadline.", text: AskDate.RECORDED, dates: ["Put back Thu, Jan 21, 2027"], pressed: []});
    assert.equal($("ask-date-other").hidden, true);
    assert.equal($("ask-button").disabled, true);
    press(0);
    assert.equal(App.page.deadline, "2027-01-07");
    assert.equal($("ask-button").disabled, false);
  } finally {
    App.recordedDay = null;
    App.page.replay = null;
    App.page.renderAsk();
  }
});

test("the arbiter needs the date: this is why the board asks, and what it signs then", async () => {
  const keys = await makeKeys();
  const deps = makeDeps(keys, await sceneWeb(keys), {now: Date.parse("2026-12-24T14:35:00Z")});
  const option = {currency: "USD", work: [{siteUrl: "http://localhost:8081/", kind: "logo"}], notCovered: []};
  const mandate = {cap: 900, extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false};
  const input = {packages: [{...LOGO, follows: null}], option: option, mandate: mandate};
  const built = SettleTerms.buildRequest({...input, deadline: "2027-01-07"});
  assert.equal(built.ok, true, built.reason);
  const refused = await settle({...built.body, deadline: null}, deps, {caller: "no-date"});
  assert.equal(refused.status, 400, "The arbiter settles with no deadline now: the board need not ask.");
  const signed = await settle(built.body, deps, {caller: "dated"});
  assert.equal(signed.status, 200, JSON.stringify(signed.body));
  assert.equal(signed.body.receipt.outcome, "deal");
  assert.equal(signed.body.receipt.request.deadline, "2027-01-07");
});
