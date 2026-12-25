// A request a visitor types themselves reaches the board whole. A
// visitor's "A logo and a one-page website for my bakery, and a 30-second video for the opening. In
// English, by the end of January." lost its deadline and its video, gained copywriting, and the
// chat gave a wrong reason and a wrong count. The model's calls below are the ones it made then.
// - the deadline is code's reading of the visitor's words (js/deadline-words.js), whatever date
//   the model gives, shown with those words; words that name no day make the board ask;
// - work with no package is named on the board at every step, and beside the agreement, with the
//   true reason (js/asked-work.js); copy nobody asked for gives way to work they did where there
//   is no room for both (real-runs.test.mjs has the real model's own lists);
// - the packages are counted by code, in the board's summary and under a reply that miscounts;
// - the first screen under ?recorded does not say that no AI is on; "How it was recorded" folds
//   when the visitor goes on (recorded-run.test.mjs has that one); the street is drawn again when
//   its window outgrew it.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, AssistantMount, DeskHarness, SettleStep } from "./site_harness.mjs";
import { AskedWork } from "../js/asked-work.js";
import { VisitorWords } from "../js/visitor-words.js";
import { outgrown } from "../street/scale.js";

const { ModelAccess } = await import("../js/model-access.js");
const { KeptRequest } = await import("../js/kept-request.js");
const { StreetPanel } = await import("../js/street-panel.js");

const JUDGE = "A logo and a one-page website for my bakery, and a 30-second video for the opening. In English, by the end of January.";
const VIDEO = "a 30-second video for the opening";
const EXAMPLE = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";
const $ = (id) => document.getElementById(id);
const pack = (kind, label = `Bakery ${kind}`, size = "small") => ({kind: kind, size: size, label: label});

/**
 * The list the model recorded for that bakery request.
 */
const THEIRS = [pack("logo", "Bakery logo", "standard"), {...pack("design", "Bakery website design"), follows: "logo"}, {...pack("frontend", "Bakery website build"), follows: "design"}, pack("copy", "Bakery website copy")];

/**
 * An empty board on the evening of that request, with the visitor's first message heard.
 *
 * :param message: Their message, or "" for none.
 */
function board(message = "") {
  App.fixedNow = "2026-12-24T22:15:00";
  App.page.replay = null;
  App.page.editingRequest = false;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.recordRequest({request: "x", deadline: ""});
  App.page.setRequest("");
  App.page.requestField.value = "";
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  App.page.renderRequest();
  if (message) {
    VisitorWords.heard(message);
  }
}

/**
 * What the pinned request says: its deadline, where it is from, the question about it and the
 * work that has no package, each "" while it is hidden.
 */
function note() {
  const text = (id) => ($(id).hidden ? "" : $(id).textContent);
  return {
    due: $("request-summary-due").textContent,
    from: text("request-summary-from"),
    asks: $("request-summary-ask").hidden ? "" : $("request-summary-ask-text").textContent,
    out: $("request-left-out").hidden ? [] : $("request-left-out").children.map((line) => DeskHarness.allTexts(line).join("")),
  };
}

/**
 * The model's two calls for a request: the request as it is, and the packages.
 */
async function record(request, packages, more = {}) {
  const said = await DeskHarness.call("set_request", {request: request, ...(more.deadline === undefined ? {} : {deadline: more.deadline})});
  const split = await DeskHarness.call("set_work_packages", {packages: packages, ...(more.leftOut ? {leftOut: more.leftOut} : {})});
  return {said: said.result, split: split.result};
}

test.after(() => {
  board();
  App.fixedNow = null;
});

test("a visitor's own request keeps its deadline, says what the board has no one for, and why its copy is there", async () => {
  board(JUDGE);
  const {said, split} = await record(JUDGE, THEIRS);
  // The model gave no date, as it did then: the board has it all the same.
  assert.equal(said.ok, true, said.reason);
  assert.equal(App.page.deadline, "2027-01-31");
  assert.equal(said.note, "The site read “by the end of January” as Sun, Jan 31, 2027. Say that date.");
  assert.deepEqual(note(), {due: "Due Sun, Jan 31, 2027", from: "from “by the end of January”", asks: "", out: [`Not on the board: “${VIDEO}”. No member here offers this.`]});
  // The page keeps its copy, since the board has room, and says why it is there.
  assert.equal(split.ok, true, split.reason);
  assert.deepEqual(App.page.packages.map((item) => item.kind), ["logo", "design", "frontend", "copy"]);
  const needed = "Copywriting is here because a page needs its words. If yours are written, press Edit on it and remove it.";
  assert.equal(split.note, needed);
  assert.equal($("packages-note").hidden, false);
  assert.equal($("packages-note-text").textContent, needed);
  // What the assistant is told to pass on, counted by code, with the true reason.
  const summary = `4 packages on the board: Bakery logo, Bakery website design, Bakery website build, Bakery website copy in English. Not on the board: “${VIDEO}”. No member here offers this. ${needed} Deadline: Sun, Jan 31, 2027.`;
  assert.equal(split.summary, summary);
  const state = await DeskHarness.readState();
  assert.equal(state.summary, summary);
  assert.deepEqual(state.notOnBoard, [{words: VIDEO, reason: "No member here offers this."}]);
  // Each member's agent is asked with the date.
  App.page.findCandidates();
  const sentences = App.page.getState().toAsk.map((entry) => entry.requestText);
  assert.ok(sentences.length > 0);
  for (const sentence of sentences) {
    assert.match(sentence, /due 2027-01-31/);
    assert.doesNotMatch(sentence, /no deadline/);
  }
  // The line stays at the later steps, and says the same on the agreement.
  assert.equal(note().out.length, 1);
  const lines = SettleStep.leftOutParts(App.page.notOnBoard()).map((line) => DeskHarness.allTexts(line).join(""));
  assert.deepEqual(lines, [`Not covered: “${VIDEO}”. No member here offers it, so it was not settled, and the signed sheet does not name it.`]);
});

test("a deal and a no-deal both say what was never on the board", () => {
  const source = readFileSync(new URL("../js/settle-step.js", import.meta.url), "utf8");
  // One place for both, under the sheet and not on it: the signed sheet does not name this work.
  assert.equal(source.split("SettleStep.leftOutParts(this.answer.leftOut)").length - 1, 1);
  assert.match(source, /#settle-left-out"\)\?\.replaceChildren\(\.\.\.SettleStep\.leftOutParts/);
  assert.match(readFileSync(new URL("../index.html", import.meta.url), "utf8"), /<\/section>\s*(?:<!--[^>]*-->\s*)?<div id="settle-left-out"/);
  assert.match(source, /leftOut: App\.page\.notOnBoard\(\),/);
  const step = new SettleStep();
  step.answer = {leftOut: [{words: VIDEO, kind: "other", outside: true}]};
  const parts = step.noDealParts({hints: [], notCovered: []});
  assert.equal(parts.filter((part) => part.className === "not-covered").length, 0);
  assert.equal(SettleStep.leftOutParts(step.answer.leftOut).filter((part) => part.className === "not-covered").length, 1);
});

test("the example request reads as it did: its date, no line of its own, and its four packages", async () => {
  board(EXAMPLE);
  const four = [pack("design", "Landing page design", "standard"), pack("frontend", "Landing page build", "standard"), pack("copy", "Japanese landing page copy", "standard"), pack("translation", "Privacy notice in Japanese", "standard")];
  const {said, split} = await record(EXAMPLE, four, {deadline: "2027-01-21"});
  assert.equal(said.ok, true);
  assert.equal(split.ok, true, split.reason);
  assert.equal(split.note, undefined);
  assert.deepEqual(App.page.packages.map((item) => item.label), four.map((item) => item.label));
  assert.deepEqual(note(), {due: "Due Thu, Jan 21, 2027", from: "", asks: "", out: []});
  assert.deepEqual(App.page.notOnBoard(), []);
});

test("the model's date counts only when the visitor named that day", async () => {
  // It worked one out, wrongly: code's reading stands.
  board(JUDGE);
  let given = await DeskHarness.call("set_request", {request: JUDGE, deadline: "2027-01-24"});
  assert.equal(given.result.ok, true);
  assert.equal(App.page.deadline, "2027-01-31");
  assert.match(given.result.note, /^The board did not take 2027-01-24: the visitor's own words do not give that day\./);
  // It guessed at "before Christmas": not used, and the board asks.
  board("A one-page website for my bakery, live before Christmas.");
  given = await DeskHarness.call("set_request", {request: "A one-page website for my bakery, live before Christmas.", deadline: "2026-12-24"});
  assert.equal(App.page.deadline, "");
  assert.match(given.result.note, /Ask the visitor for the exact date/);
  assert.equal(note().asks, "“before Christmas” is not one exact date.");
  // The visitor named the day without saying it is the deadline: the board asks, and the model,
  // which read the whole message, may say it is.
  const party = "Our bakery opens on March 3. We need a logo for it.";
  board(party);
  await DeskHarness.call("set_request", {request: party});
  assert.deepEqual([App.page.deadline, note().asks], ["", "Is “March 3” the deadline?"]);
  given = await DeskHarness.call("set_request", {deadline: "2027-03-03"});
  assert.equal(given.result.ok, true, given.result.reason);
  assert.deepEqual([App.page.deadline, note().asks, note().from], ["2027-03-03", "", "from “March 3”"]);
});

test("words that name no day are asked about on the board, where the deadline stands, with the way to set it", async () => {
  const request = "A logo and a one-page website for my bakery, live before Christmas.";
  board(request);
  await record(request, THEIRS);
  assert.deepEqual(note(), {due: "No deadline", from: "", asks: "“before Christmas” is not one exact date.", out: []});
  // The approval quotes the same words, and asks for the date itself (ask-date.test.mjs).
  App.page.findCandidates();
  assert.equal($("ask-deadline").hidden, false);
  assert.match($("ask-deadline-text").textContent, /^“before Christmas” is not one exact date\./);
  // "Set the date" opens the request on its date field; the date set there answers it.
  DeskHarness.clearFocus();
  App.page.onSetDateClick();
  assert.equal(App.page.editingRequest, true);
  assert.deepEqual(DeskHarness.focusedIds(), ["deadline"]);
  App.page.deadlineField.value = "2027-01-22";
  App.page.onDeadlineChange();
  assert.deepEqual([App.page.deadline, note().asks, note().from, $("ask-deadline").hidden], ["2027-01-22", "", "", true]);
  // Each reason has its own few words.
  for (const [text, asks] of [
    ["A logo by December 1.", "“by December 1” has passed."],
    ["A logo by 3/4.", "“by 3/4” can be read as two dates."],
    ["The logo by January 10 and the cards by January 31.", "Your words give more than one date."],
    ["A logo by Friday, January 30.", "In “by Friday, January 30”, the weekday and the date do not match."],
  ]) {
    board(text);
    await DeskHarness.call("set_request", {request: text});
    assert.deepEqual([App.page.deadline, note().asks], ["", asks], text);
  }
});

test("the visitor's answer in the chat sets the date, with or without a call from the model", async () => {
  const request = "A one-page website for my bakery, live before Christmas.";
  board(request);
  await DeskHarness.call("set_request", {request: request});
  VisitorWords.heard("January 15 is fine");
  App.page.endTurn();   // the guildmaster answered and recorded nothing
  assert.deepEqual([App.page.deadline, note().from, note().asks], ["2027-01-15", "from “January 15”", ""]);
  // Later words win, over a date set on the page too; the same words again do not.
  App.page.setDeadline("2027-01-20");
  assert.equal(note().from, "", "A date set by hand is said to come from the chat.");
  App.page.endTurn();
  assert.equal(App.page.deadline, "2027-01-20", "A date set by hand was undone.");
  VisitorWords.heard("Sorry, January 15 is fine");
  App.page.endTurn();
  assert.equal(App.page.deadline, "2027-01-20");
  VisitorWords.heard("Make it by the end of February");
  App.page.endTurn();
  assert.equal(App.page.deadline, "2027-02-28");
  VisitorWords.heard("No deadline after all");
  App.page.endTurn();
  assert.deepEqual([App.page.deadline, note().due, note().asks], ["", "No deadline", ""]);
});

test("a request edited on the page is read too, and one put back after a reload keeps its words", () => {
  board(JUDGE);
  App.page.recordRequest({request: JUDGE});
  App.page.requestField.value = "A logo for my bakery, by January 20.";
  App.page.onRequestChange();
  assert.deepEqual([App.page.deadline, note().from], ["2027-01-20", "from “by January 20”"]);
  // The words are taken out: the date stands, and is no longer said to come from them.
  App.page.requestField.value = "A logo for my bakery.";
  App.page.onRequestChange();
  assert.deepEqual([App.page.deadline, note().from], ["2027-01-20", ""]);
  // Put back after "Save and start" (js/kept-request.js).
  board();
  KeptRequest.putBack(App.page, {request: JUDGE, deadline: "2027-01-31"}, {value: "", disabled: false});
  assert.deepEqual([App.page.deadline, note().from], ["2027-01-31", "from “by the end of January”"]);
  board();
  KeptRequest.putBack(App.page, {request: JUDGE, deadline: "2027-02-10"}, {value: "", disabled: false});
  assert.deepEqual([App.page.deadline, note().from], ["2027-02-10", ""]);
});

test("\"today\" is the visitor's own local day", async () => {
  board();
  // Half an hour before the visitor's midnight on December 31, wherever that is.
  App.fixedNow = "2026-12-31T23:30:00";
  VisitorWords.heard("A logo by the end of the month");
  await DeskHarness.call("set_request", {request: "A logo by the end of the month"});
  assert.equal(App.page.deadline, "2026-12-31");
});

test("a recorded run reads nothing: its deadline and packages are the recording's", () => {
  board(JUDGE);
  App.page.replay = {};
  App.page.renderSplit = () => {};
  try {
    App.page.hearDeadline();
    assert.equal(App.page.deadline, "");
    assert.equal(App.page.recordRequest({request: JUDGE, deadline: "2027-01-21"}).ok, true);
    const taken = App.page.recordWorkPackages(THEIRS);
    assert.equal(taken.ok, true);
    assert.deepEqual([App.page.packages.length, taken.summary, note().out, note().from], [4, undefined, [], ""]);
  } finally {
    delete App.page.renderSplit;
    App.page.replay = null;
  }
});

test("work asked for that the list leaves out goes back to the splitter while there is room", async () => {
  const request = "A one-page website for my bakery, with a logo and our menu translated into French.";
  board(request);
  await DeskHarness.call("set_request", {request: request});
  const first = await DeskHarness.call("set_work_packages", {packages: [pack("design"), pack("frontend"), pack("copy")]});
  // Both in one refusal, so the splitter records once more and not twice.
  assert.deepEqual(first.result, {ok: false, field: "packages", reason: "The visitor asked for “a logo” (logo) and “our menu translated into French” (translation), and the board has room. Add those packages and record the whole list again."});
  // Now five: the copy nobody asked for makes room.
  const second = await DeskHarness.call("set_work_packages", {packages: [pack("design"), pack("frontend"), pack("copy"), pack("logo"), pack("translation")]});
  assert.equal(second.result.ok, true, second.result.reason);
  assert.deepEqual(App.page.packages.map((item) => item.kind).sort(), ["design", "frontend", "logo", "translation"]);
  assert.deepEqual(App.page.notOnBoard(), []);
  // A splitter that keeps leaving it out is taken in the end, and the board says what is missing.
  board(request);
  await DeskHarness.call("set_request", {request: request});
  let taken = null;
  for (let n = 0; n < 3; n += 1) {
    taken = (await DeskHarness.call("set_work_packages", {packages: [pack("logo"), pack("design"), pack("frontend")]})).result;
    assert.equal(taken.ok, n === 2);
  }
  assert.deepEqual(note().out, ["Not on the board: “our menu translated into French”. There is room for it: add it under Add or change a package."]);
});

test("copy gives way only when nobody asked for it and work they asked for needs its place", async () => {
  const kinds = () => App.page.packages.map((item) => item.kind);
  // Nothing is left out: the page keeps its copy.
  const plain = "A one-page website for my bakery.";
  board(plain);
  await record(plain, [pack("design"), pack("frontend"), pack("copy")]);
  assert.ok(kinds().includes("copy"));
  // Six kinds, and room for four: the copy leaves, the summary says why, and the assistant is
  // told that this is no fault and not to try again.
  const five = "A logo, a one-page website and an illustration, and our menu translated into French.";
  board(five);
  const {split} = await record(five, [pack("logo"), pack("design"), pack("frontend"), pack("copy"), pack("translation", "Menu in French")], {leftOut: [{words: "an illustration", kind: "illustration"}]});
  assert.equal(split.ok, true, split.reason);
  assert.deepEqual(kinds().sort(), ["design", "frontend", "logo", "translation"]);
  assert.ok(split.summary.includes("A page usually needs copywriting too, but a board holds 4 packages, and the work you asked for comes first. To include it, change or remove one under Add or change a package."), split.summary);
  assert.match(split.final, /on purpose.*final\. Do not record it again/);
  // The list the assistant sends had copy where work they asked for should be: it is told to
  // swap the two, not to add a fifth.
  board(five);
  await DeskHarness.call("set_request", {request: five});
  const swap = await DeskHarness.call("set_work_packages", {packages: [pack("logo"), pack("design"), pack("frontend"), pack("copy")]});
  assert.equal(swap.result.reason, "The visitor asked for “our menu translated into French” (translation), and a board holds 4 packages. Record the whole list again with that package in place of the copy package, which they did not ask for.");
  // The visitor asked for the words themselves.
  const words = "A one-page website for my bakery with all the texts, and a video.";
  board(words);
  await record(words, [pack("design"), pack("frontend"), pack("copy")]);
  assert.ok(kinds().includes("copy"), "Copy the visitor asked for was dropped.");
  assert.deepEqual(note().out, ["Not on the board: “a video”. No member here offers this."]);
  // A copy that is a document of its own stays.
  assert.equal(AskedWork.copyUnasked([pack("copy", "Terms of service")], [plain]), false);
  assert.equal(AskedWork.copyUnasked([pack("copy", "Cake menu")], [plain]), false);
  assert.equal(AskedWork.copyUnasked([pack("copy", "Website copy")], [plain]), true);
});

test("the splitter's own list of what it left out counts only in the visitor's words, and the reason is the board's", async () => {
  const request = "A logo, a one-page website, a drawing of our shop and our menu translated into French, plus a data dashboard.";
  board(request);
  const four = [pack("logo"), pack("design"), pack("frontend"), pack("translation")];
  const {split} = await record(request, four, {leftOut: [{words: "a data dashboard", kind: "other"}, {words: "a mobile app", kind: "other"}, {words: "a drawing of our shop", kind: "illustration"}]});
  assert.equal(split.ok, true, split.reason);
  assert.deepEqual(note().out, [
    "Not on the board: “a drawing of our shop”. No member here takes illustration work yet.",
    "Not on the board: “a data dashboard”. The guildmaster found no package for it. To ask for it, add one yourself.",
  ]);
  // It follows the board: with a package removed there is room, and with it added it is there.
  App.page.setWorkPackages([pack("logo"), pack("design"), pack("frontend")]);
  assert.ok(note().out.some((line) => line === "Not on the board: “our menu translated into French”. There is room for it: add it under Add or change a package."));
  App.page.setWorkPackages([pack("logo"), pack("design"), pack("frontend"), pack("illustration", "Drawing of the shop")]);
  assert.ok(!note().out.some((line) => line.includes("drawing")));
  // Forgotten in the chat, the video leaves the list.
  board(JUDGE);
  await record(JUDGE, THEIRS);
  VisitorWords.heard("Forget the video, then");
  App.page.renderRequest();
  assert.deepEqual(note().out, []);
});

test("work no member offers is not put under another kind", async () => {
  board(JUDGE);
  await DeskHarness.call("set_request", {request: JUDGE});
  const wrong = await DeskHarness.call("set_work_packages", {packages: [pack("logo"), pack("frontend", "Website build"), pack("design", "Opening video")]});
  assert.equal(wrong.result.ok, false);
  assert.equal(wrong.result.reason, `No member here offers “${VIDEO}”, so it is not Design work. Take it out of “Opening video” and record the whole list again; the board tells the visitor.`);
});

test("a noun that is not work asked for is not listed", () => {
  const left = (text) => AskedWork.left(text, [text], [pack("design")], [], App.offeredWork()).map((entry) => entry.words);
  for (const text of ["A website for our photos and videos.", "A website for our video studio.", "We already have a video. We need a website.", "Who does video?", "We make videos and need a website.", "The video should autoplay.", "A website, no video."]) {
    assert.deepEqual(left(text), [], text);
  }
  assert.deepEqual(left("I'd like a site, a video and a photo shoot by March 1."), ["a video", "a photo shoot"]);
  assert.deepEqual(left("- A one-page site\n- A 30-second video"), ["A 30-second video"]);
  // What a page shows is not asked for; a piece named inside or beside one is.
  for (const text of ["Please build a page to show our photos and videos", "A website that loads fast on mobile, with good SEO", "A landing page with an embedded video", "A page with our logo"]) {
    assert.deepEqual(left(text), [], text);
  }
  for (const [text, words] of [
    ["A logo refresh and a landing page", "A logo refresh"], ["A landing page with custom illustrations", "custom illustrations"],
    ["A landing page and photo shoot next Friday", "photo shoot next Friday"], ["The video is the main thing, plus a landing page", "The video is the main thing"],
  ]) {
    assert.deepEqual(left(text), [words], text);
  }
  // No member offers these today; the day one does, the line goes.
  assert.ok(!App.offeredWork().some((text) => /video|photo/i.test(text)));
  assert.deepEqual(AskedWork.left("A video.", ["A video."], [], [], ["Video editor"]), []);
  // With no package yet, only what nobody offers is said.
  board("A logo and a video.");
  App.page.recordRequest({request: "A logo and a video."});
  assert.deepEqual(App.page.notOnBoard().map((entry) => entry.words), ["a video"]);
});

test("the write takes leftOut, and nothing else new", async () => {
  const action = DeskHarness.pageActions().get("set_work_packages");
  assert.deepEqual(action.inputSchema.required, ["packages"]);
  assert.deepEqual(Object.keys(action.inputSchema.properties), ["packages", "leftOut"]);
  board();
  await assert.rejects(DeskHarness.call("set_work_packages", {packages: [pack("logo")], leftOut: [{words: "a video", kind: "video"}]}), /Invalid arguments/);
});

test("a reply that counts the packages wrong gets the board's count under it", async () => {
  const wrong = "I've split it into three packages: a logo, the design and the build of a one-page website, and the copy. That makes four.";
  assert.equal(AssistantMount.countChecked(wrong, 3), `${wrong}\n\nThe board counts 3 packages.`);
  for (const right of ["Your board has 3 packages.", "Three work packages are on the board.", "A board holds four packages.", "It holds up to four packages.", "The logo package is standard.", "Done."]) {
    assert.equal(AssistantMount.countChecked(right, 3), right);
  }
  assert.equal(AssistantMount.countChecked("I recorded two packages.", 1), "I recorded two packages.\n\nThe board counts 1 package.");
  // An empty board has no count to give: nothing was recorded.
  assert.equal(AssistantMount.countChecked("I would make three packages.", 0), "I would make three packages.");
  board();
  DeskHarness.clearBoard();
  App.page.setWorkPackages([pack("logo")]);
  const engine = {runTurn: async (said) => ({text: `${said}: two packages.`})};
  AssistantMount.countPackages(engine);
  assert.equal((await engine.runTurn("Here")).text, "Here: two packages.\n\nThe board counts 1 package.");
  // The same place notes what the reply offers to add, in its text or in a choice it shows.
  assert.equal(VisitorWords.asked, "");
  const offers = {runTurn: async () => ({text: "Done.", presentation: {version: 1, components: [{id: "c", kind: "choice", title: "Add copywriting for the page?", options: [{title: "Yes", value: "yes"}]}]}})};
  AssistantMount.countPackages(offers);
  await offers.runTurn("Here");
  assert.equal(VisitorWords.asked, "Add copywriting for the page?");
});

test("under ?recorded the first screen says what the address does, not that no AI is on", async () => {
  const was = globalThis.location;
  globalThis.location = new URL("https://guildstreet.site/?recorded#board");
  try {
    const decision = await ModelAccess.decide({engine: null, search: "?recorded", model: ""});
    assert.deepEqual([decision.mode, decision.reason], ["recorded", "forced"]);
    const panel = new StreetPanel({example: EXAMPLE});
    panel.setDecision(decision, EXAMPLE);
    const text = (nodes) => nodes.map((node) => (typeof node === "string" ? node : node.textContent)).join("").replace(/\u00a0/g, " ");
    const line = panel.lockedLine(StreetPanel.LOCKED);
    assert.equal(text(line), "This link replays a recording. Try it live");
    assert.equal(line[1].getAttribute("href"), "https://guildstreet.site/");
    assert.equal(text(panel.lockedLine(StreetPanel.LOCKED_KEPT)), "This link replays a recording, so this can't run here. Try it live");
    panel.showKept();
    assert.doesNotMatch(panel.message.textContent, /No AI/);
    // With the AI off, the line still says that.
    panel.setDecision({mode: "recorded", model: "", reason: "relay-off"}, EXAMPLE);
    assert.equal(text(panel.lockedLine(StreetPanel.LOCKED)), "No AI is on, so this replays a recording. Use your own AI");
  } finally {
    globalThis.location = was;
  }
  assert.equal(ModelAccess.liveAddress("https://guildstreet.site/?recorded&lang=en"), "https://guildstreet.site/?lang=en");
});

test("the street is drawn again when its window outgrew the picture", () => {
  // A window 900 high, then 992; the picture stayed 902.
  assert.equal(outgrown(992, 902), true);
  assert.equal(outgrown(902, 902), false);
  assert.equal(outgrown(902.4, 902), false, "Part of a pixel is no band.");
  assert.equal(outgrown(844, 1036), false, "A picture taller than the window scrolls.");
  assert.equal(outgrown(992, 0), false, "Nothing is drawn yet.");
  const street = readFileSync(new URL("../street/street.js", import.meta.url), "utf8");
  assert.match(street, /new ResizeObserver\(\(\[entry\]\) => \{ if \(R && st\.shown && outgrown\(entry\.contentRect\.height, artToCss\(R\.H, R\.n, R\.dpr\)\)\)[^\n]*build\(\);[^\n]*\}\)\.observe\(stage\);/);
});
