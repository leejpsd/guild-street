// The answers come from the members' houses (p41, js/answer-letters.js, js/street-strip.js). What is
// checked here is what must stay true whatever moves: an answer is brought only once it has passed the
// page's checks, the board shows it only when it has arrived, a member without a standing answer sends
// nothing, and a recorded run plays its answers in the order they came, faster, and says so. How it
// looks is seen in a browser only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App } from "./site_harness.mjs";
import { AnswerLetters } from "../js/answer-letters.js";
import { MemberRound } from "../js/member-round.js";
import { StreetStrip } from "../js/street-strip.js";

const { RecordedCalls } = await import("../js/recorded-run.js");
const RECORDING = JSON.parse(readFileSync(new URL("../recordings/scene-one.json", import.meta.url), "utf8"));
const CSS = readFileSync(new URL("../board-world.css", import.meta.url), "utf8");

/** A round of two members, whose answers the test decides. */
function round(statuses) {
  const made = new MemberRound({id: 1, scope: "", deadline: "2026-12-29", today: "2026-12-01", packages: [{kind: "logo", size: "small", label: "Bakery logo"}],
    members: Object.keys(statuses).map((handle) => ({handle: handle, name: handle, packages: ["logo"], networkUrl: "", requestText: ""}))});
  made.readAnswer = async (member) => {
    member.status = statuses[member.handle];
  };
  made.teamsFor = async () => ({options: []});
  return made;
}

test("an answer that stands is brought to its card before it counts as answered, and its house is lit meanwhile", async () => {
  const made = round({mina: "stands", tomas: "rejected"});
  const brought = [];
  let arrive;
  const away = new Promise((done) => {
    arrive = done;
  });
  const seen = [];
  const finished = made.run({ask: (list) => list.map(() => Promise.resolve({ok: true, text: ""}))},
    () => seen.push(made.members.map((member) => member.status).join(" ")),
    async (member) => {
      brought.push(member.handle);
      await away;
    });
  await new Promise((done) => setTimeout(done, 5));
  const [mina, tomas] = made.members;
  assert.deepEqual(brought, ["mina"], "only an answer that passed its checks is brought");
  assert.deepEqual([mina.status, tomas.status], ["reading", "rejected"]);
  assert.equal(App.stillAsked(mina), false, "the light is on in the house the letter left");
  assert.equal(App.castState(made, "members").find((house) => house.handle === "mina").state, "answered");
  assert.equal(made.teams, null, "the teams wait for it");
  arrive();
  await finished;
  assert.equal(mina.status, "stands");
  assert.equal(seen.at(-1), "stands rejected");
});

test("a letter that fails still brings its answer", async () => {
  const made = round({mina: "stands"});
  await made.run({ask: (list) => list.map(() => Promise.resolve({ok: true, text: ""}))}, () => {}, async () => {
    throw new Error("no house");
  });
  assert.equal(made.members[0].status, "stands");
});

test("a real answer waits at most about 0.6 s for its letter", () => {
  assert.ok(AnswerLetters.WAY_MS + AnswerLetters.APART_MS <= 600);
  const beat = Number(/\.is-landed \{ --beat: (\d+)ms; \}/.exec(CSS)[1]);
  assert.ok(AnswerLetters.WAY_MS + beat <= 600, "a refusal is held longer than that");
});

test("a recorded run plays its answers in the order they came, over three to four seconds, and says that it is faster", () => {
  const took = RECORDING.members.map((member) => member.answerMs);
  const after = RecordedCalls.playAfter(took);
  const order = (list) => RECORDING.members.map((member, at) => [list[at], member.handle]).sort(([one], [other]) => one - other).map(([, handle]) => handle);
  assert.deepEqual(order(after), order(took));
  assert.ok(Math.max(...after) <= 3500 && Math.max(...after) < Math.max(...took));
  // one with no recorded answer is said at once; two that came together still come one by one
  assert.deepEqual(RecordedCalls.playAfter([null, 5000, 5000]), [0, 700, 1300]);
  const state = {status: "asking", asked: 3, answered: 0, noAnswer: [], answers: []};
  assert.match(App.answersStatus(state, null, true), /Replayed faster; each is checked against its own site now\./);
});

test("the strip stays over the answers while every slip is in the window under it, and goes when one is not", () => {
  const before = [globalThis.window, document.querySelectorAll];
  const slips = (...bottoms) => {
    document.querySelectorAll = (selector) => (selector === "#answer-list .claims" ? bottoms.map((bottom) => ({getBoundingClientRect: () => ({bottom: bottom})})) : []);
    return StreetStrip.roomy();
  };
  try {
    globalThis.window = {innerHeight: 864};
    assert.equal(slips(630, 642, 857), true);
    assert.equal(slips(630, 642, 865), false);
  } finally {
    globalThis.window = before[0];
    document.querySelectorAll = before[1];
  }
  // A recorded run has its band under the strip, which a live one has not: at 1440x900 and 1536x864 they
  // fit all the same, since a plain yes has its price beside "Takes" and its hours on the date's line.
  assert.match(CSS, /li\.is-take:not\(\.is-conditional\) \.figures > \.money \{ grid-column: 2; grid-row: 1;/);
  const card = App.answerCard({handle: "mina", name: "Mina Park", siteAddress: "localhost:8081", status: "stands", verdict: "", rulesQuoted: [], declines: [],
    takes: [{kind: "logo", label: "Bakery logo", quote: {price: "$1,400", hours: 20, finish: {day: "Thu, Dec 31, 2026"}, meetsDeadline: true, rush: null}}]});
  const find = (node, name) => node.className === name ? node : (node.children || []).map((child) => find(child, name)).find(Boolean);
  const [price, done] = find(card, "figures").children;
  assert.equal(price.textContent, "$1,400");
  assert.equal(done.textContent + done.children.map((part) => part.textContent ?? part).join(""), "Done Thu, Dec 31, 2026 at the earliest. 20 hours.");
});

test("without a layout, or for a visitor who asked for less motion, no strip and no letter: the answer is simply there", async () => {
  StreetStrip.show("members", true);
  assert.equal(StreetStrip.held, false);
  assert.equal(StreetStrip.covers, 0);
  await AnswerLetters.carry("mina");
  assert.equal(AnswerLetters.left, 0);
});
