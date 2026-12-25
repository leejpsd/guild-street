// The real model's own calls and answers, replayed through the board: 42 runs of
// claude-haiku-5.5 on this street, word for word (real_runs_1225.json, real_runs.mjs). What a model
// does next cannot be tested here; what the board answers to the calls it did make can.
// - A page's copy that nobody asked for stays where the board has room for it. It used to be taken
//   off without a word whenever other work had no member, and the model, told that a page needs
//   copy, recorded it two to five times and told the visitor "The site gave no reason."
// - "Yes, please." to an offer that names copywriting asks for it.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness, SettleStep } from "./site_harness.mjs";
import { RealRuns } from "./real_runs.mjs";
import { AskedWork } from "../js/asked-work.js";
import { VisitorWords } from "../js/visitor-words.js";

const {RUNS} = RealRuns;
const kindsOf = (result) => result.packages.map((item) => item.kind).sort();

test.after(RealRuns.end);

test("a page with a video nobody offers: the first list is taken whole, in all eight runs", async () => {
  const ids = RealRuns.ids("B-", "C1-", "Cy-");
  assert.equal(ids.length, 8);
  for (const id of ids) {
    const [{sent, results}] = await RealRuns.replay(id);
    assert.equal(results[0].ok, true, `${id}: ${results[0].reason}`);
    assert.deepEqual(kindsOf(results[0]), sent[0], `${id}: the board changed the list.`);
    // The visitor reads why the video is off and why the copy is on; nothing is left unsaid.
    assert.match(results[0].summary, /Not on the board: “a 30-second (?:explainer )?video(?: for the opening)?”\. No member here offers this\. Copywriting is here because a page needs its words\./, id);
    assert.equal(results[0].final, undefined, id);
  }
});

test("a visitor who changed their mind: the first list is taken, and the board names no logo", async () => {
  const [, {sent, results}] = await RealRuns.replay("G4-01");
  assert.equal(results[0].ok, true, results[0].reason);
  assert.deepEqual(kindsOf(results[0]), sent[0]);
  assert.doesNotMatch(results[0].summary, /logo|Not on the board/i);
});

test("the example request: its twelve lists are taken at once, as sent, with nothing added to the summary", async () => {
  const ids = RealRuns.ids("A-");
  assert.equal(ids.length, 12);
  for (const id of ids) {
    const [{sent, results}] = await RealRuns.replay(id);
    assert.equal(results.length, 1, id);
    assert.equal(results[0].ok, true, `${id}: ${results[0].reason}`);
    assert.deepEqual(kindsOf(results[0]), sent[0], id);
    assert.equal(results[0].note, undefined, id);
    assert.match(results[0].summary, /^4 packages on the board: [^.]*\. Deadline: Fri, Jan 22, 2027\.$/, id);
  }
});

test("a yes to an offer that names copywriting asks for it, and code reads both halves", async () => {
  const said = [];
  const copy = [{kind: "copy", size: "standard", label: "Pricing page copy"}];
  const asked = () => !AskedWork.copyUnasked(copy, [...VisitorWords.messages, ...VisitorWords.agreed]);
  // The guildmaster's own words in the four runs that offered it, and the answer one of them got.
  for (const id of ["B-02", "C1-01", "C1-03", "Cy-01"]) {
    for (const [answer, counts] of [["Yes, please.", true], ["Sure, add it", true], ["ok", true], ["No thanks", false], ["Yes, but not the copy", true], ["Who takes logo work?", false]]) {
      VisitorWords.clear();
      VisitorWords.heard("A pricing page and a video.");
      VisitorWords.replied(RUNS[id].turns[0].reply);
      VisitorWords.heard(answer);
      // "Yes, but not the copy" says the word itself, as it always counted; the offer does not.
      assert.equal(asked(), counts, `${id}: ${answer}`);
      assert.equal(VisitorWords.agreed.length, counts && !/not/.test(answer) ? 1 : 0, `${id}: ${answer}`);
      said.push(id);
    }
  }
  assert.equal(said.length, 24);
  // An offer to take it off, a question whether it is done, one about members and one that is
  // older than the visitor's last message are no offers to add it.
  for (const reply of ["Should I remove the copywriting?", "Is the copy already written?", "Your copy is on the board.", ""]) {
    VisitorWords.clear();
    VisitorWords.replied(reply);
    VisitorWords.heard("Yes, please.");
    assert.equal(asked(), false, reply);
  }
  VisitorWords.clear();
  VisitorWords.replied("Would you like me to add copywriting?");
  VisitorWords.heard("When can Mina start?");
  VisitorWords.heard("Yes, please.");
  assert.equal(asked(), false);
});

test("the copy the visitor said yes to takes a place on a full board", async () => {
  const request = "A logo and a one-page website, and our menu translated into French.";
  const pack = (kind) => ({kind: kind, size: "standard", label: `Cafe ${kind}`});
  RealRuns.board();
  VisitorWords.heard(request);
  await DeskHarness.call("set_request", {request: request});
  const first = (await DeskHarness.call("set_work_packages", {packages: ["logo", "design", "frontend", "copy", "translation"].map(pack)})).result;
  assert.deepEqual(kindsOf(first), ["design", "frontend", "logo", "translation"]);
  VisitorWords.replied("The board is full. Would you like copywriting in place of the logo?");
  VisitorWords.heard("Yes, please.");
  const second = (await DeskHarness.call("set_work_packages", {packages: ["design", "frontend", "copy", "translation"].map(pack), leftOut: [{words: "A logo", kind: "logo"}]})).result;
  assert.equal(second.ok, true, second.reason);
  assert.deepEqual(kindsOf(second), ["copy", "design", "frontend", "translation"]);
  assert.match(second.summary, /Not on the board: “A logo”\. A board holds 4 packages: change or remove one to add it\./);
});

test("the same list recorded twice in one turn is not \"Nothing changed on the board\"", () => {
  RealRuns.board();
  const list = [{kind: "logo", size: "standard", label: "Cafe logo"}];
  App.page.readingStarted();
  App.page.setSplitting("s1", true);
  App.page.recordWorkPackages(list);
  App.page.setSplitting("s1", false);
  App.page.setSplitting("s2", true);
  App.page.recordWorkPackages(list);
  App.page.setSplitting("s2", false);
  App.page.endTurn();
  assert.equal(document.getElementById("split-line").hidden, true, document.getElementById("split-status").textContent);
  // A turn that leaves the board as it was still says so.
  App.page.readingStarted();
  App.page.setSplitting("s3", true);
  App.page.setSplitting("s3", false);
  App.page.endTurn();
  assert.equal(document.getElementById("split-status").textContent, App.SPLIT_ENDED);
});

test("a full board keeps no place for work nobody here takes while a member could do work that was asked for", async () => {
  // A logo, a website, a drawing and a menu in French: five kinds, and no member draws.
  const [{results}] = await RealRuns.replay("F1-01");
  assert.equal(results[0].reason, "The visitor asked for “our menu in French” (translation), and a board holds 4 packages. Record the whole list again with that package in place of the copy package, which they did not ask for.");
  // The run then dropped the build of the website for the drawing.
  assert.equal(results[1].reason, "The visitor asked for front-end development for the website (frontend), and a board holds 4 packages. Record the whole list again with that package in place of “Drawing of the shop”: no member here takes illustration work, so that goes in leftOut.");
  // The other run's second list is that board, with the true reason for the drawing.
  RealRuns.board();
  const {said, calls} = RUNS["F1-02"].turns[0];
  VisitorWords.heard(said);
  await DeskHarness.call("set_request", {request: said});
  const right = (await DeskHarness.call("set_work_packages", calls.at(-1)[1])).result;
  assert.equal(right.ok, true, right.reason);
  assert.match(right.summary, /Not on the board: “a drawing of our shop”\. No member here takes illustration work yet\. A page usually needs copywriting too/);
  // A splitter that will not is taken in the end, and the board names the part it left out, by
  // the agreement too.
  RealRuns.board();
  VisitorWords.heard(said);
  await DeskHarness.call("set_request", {request: said});
  let taken = null;
  for (let n = 0; n < 3; n += 1) {
    taken = (await DeskHarness.call("set_work_packages", RUNS["F1-01"].turns[0].calls.at(-1)[1])).result;
    assert.equal(taken.ok, n === 2, taken.reason);
  }
  assert.match(taken.summary, /Not on the board: front-end development for the website\. A board holds 4 packages: change or remove one to add it\. A page usually needs copywriting too/);
  const lines = SettleStep.leftOutParts(App.page.notOnBoard()).map((line) => DeskHarness.allTexts(line).join(""));
  assert.deepEqual(lines, ["Not covered: front-end development for the website. It had no package on your board, so it was not settled, and the signed sheet does not name it."]);
  // It follows the board like the others.
  App.page.setWorkPackages([...App.page.packages.filter((item) => item.kind !== "illustration"), {kind: "frontend", size: "standard", label: "Website build", follows: "design"}]);
  assert.deepEqual(App.page.notOnBoard().map((entry) => entry.words), ["a drawing of our shop"]);
});

test("one part of a page asked for is that part, not the whole page", async () => {
  const [{results}] = await RealRuns.replay("G5-01");
  assert.equal(results[0].reason, "The visitor asked for “a landing page design” and no more. Record the list again without the frontend and copy packages; they can add more on the page.");
  const design = {kind: "design", size: "standard", label: "Landing page design"};
  const alone = (await DeskHarness.call("set_work_packages", {packages: [design]})).result;
  assert.deepEqual([alone.ok, alone.note, alone.summary], [true, undefined, "1 package on the board: Landing page design. Deadline: Fri, Jan 15, 2027."]);
  const only = (text, later = [], agreed = []) => AskedWork.onlyParts(text, [text, ...later], agreed)?.kinds.join() ?? null;
  for (const [text, kinds] of [
    ["I need a landing page design.", "design"], ["Just a website design, please", "design"], ["A website design and a logo", "design,logo"],
    ["Copy for our new website", "copy"], ["A logo for our new website", "logo"], ["A landing page design and build", "design,frontend"],
    // A page, whatever else is named; and what cannot be placed is the splitter's to judge.
    ["A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.", null], ["Design and build a landing page", null],
    ["A landing page with a modern design", null], ["A one-page website, design included", null], ["Design a landing page", null],
    ["A landing page design and an app", null], ["I need a simple one-page website with our menu and opening hours", null],
  ]) {
    assert.equal(only(text), kinds, text);
  }
  // Said later, or said yes to, the rest is asked for.
  assert.equal(only("I need a landing page design.", ["Please do the build too"]), "design,frontend");
  assert.equal(only("I need a landing page design.", ["Yes"], ["Do you want the copy written as well?"]), "design,copy");
  assert.equal(only("I need a landing page design.", ["Actually, build us the landing page"]), null);
});

test("what the guildmaster is told: the split before the date, four members in all, and no inner names", async () => {
  // One run asked "is March 3 the date you need the logo by?" "before I send this to the splitter",
  // and left the board empty; nine offered "up to four members for each package".
  RealRuns.board();
  const {said, calls} = RUNS["E4-02"].turns[0];
  VisitorWords.heard(said);
  const first = (await DeskHarness.call("set_request", calls[0][1])).result;
  assert.equal(first.note, "Is “March 3” the deadline? Have the request split into packages first: that needs no date. Ask the visitor for the exact date, such as “January 28”; the board asks too.");
  App.page.recordWorkPackages([{kind: "logo", size: "standard", label: "Bakery logo"}]);
  assert.equal(App.page.getState().deadlineNote, "Is “March 3” the deadline? Ask the visitor for the exact date, such as “January 28”; the board asks too.");
  const {network} = await DeskHarness.load();
  const desk = network.getAgentSpec("desk").instructions;
  assert.match(desk, /when its note asks for an exact date, have the request split first, then ask\./);
  assert.match(desk, /ticks up to four members in all, not for each package, and presses Ask\./);
  assert.match(desk, /never write "scoper" or "splitter"\./);
  const rules = desk.slice(desk.indexOf("How to work:"));
  assert.equal(rules.match(/splitter/g).length, 1, "The guildmaster is given the word he should not use.");
  assert.match(network.getAgentSpec("scoper").instructions, /When they name a part only, such as "a landing page design", record that part alone\./);
});
