// Work the visitor took back is not work they asked for. "Actually, forget the logo. I need a
// one-page website instead" put "Not on the board: “forget the logo”" on the request, and the
// board refused the right list twice because it had no logo. js/taken-back.js reads the last thing
// they said about the work, in the request and in the messages after it; where it can be read two
// ways, it is taken back, since naming work they do not want is worse than leaving a line out.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { AskedWork } from "../js/asked-work.js";
import { VisitorWords } from "../js/visitor-words.js";

const LOGO = AskedWork.NAMED.logo;
const pack = (kind, label = `Bakery ${kind}`) => ({kind: kind, size: "standard", label: label});
const PAGE = [pack("design"), {...pack("frontend"), follows: "design"}, pack("copy")];

/**
 * An empty board, with nothing said yet.
 */
function board() {
  App.fixedNow = "2026-12-25T01:45:00";
  App.page.replay = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.recordRequest({request: "x", deadline: ""});
  App.page.setRequest("");
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
}

/**
 * What the board names as left out, for a request and the messages after it.
 */
const left = (request, messages = [], packages = PAGE, leftOut = []) => AskedWork.left(request, [request, ...messages], packages, leftOut, App.offeredWork()).map((entry) => entry.words);

test.after(() => {
  board();
  App.fixedNow = null;
});

test("the visitor changes their mind in one message: the right list is taken, and no logo is named", async () => {
  board();
  VisitorWords.heard("A logo for my coffee cart, by January 22.");
  await DeskHarness.call("set_request", {request: "A logo for my coffee cart, by January 22."});
  await DeskHarness.call("set_work_packages", {packages: [pack("logo", "Coffee cart logo")]});
  const mind = "Actually, forget the logo. I need a one-page website instead, in English, by February 5.";
  VisitorWords.heard(mind);
  await DeskHarness.call("set_request", {request: mind});
  const split = (await DeskHarness.call("set_work_packages", {packages: PAGE})).result;
  assert.equal(split.ok, true, split.reason);
  assert.deepEqual(App.page.notOnBoard(), []);
  assert.doesNotMatch(split.summary, /logo/i);
  assert.deepEqual(App.page.packages.map((item) => item.kind), ["design", "frontend", "copy"]);
});

test("work taken back is off, in the request itself or later, however it is said", () => {
  for (const text of [
    "Actually, scrap the logo.", "Drop the logo.", "Please leave out the logo", "Leave the logo out.", "Cancel the logo, please.",
    "Remove the logo from the list.", "Take the logo off.", "Skip the logo for now.", "We no longer need the logo.", "We don't need a logo any more.",
    "I changed my mind about the logo.", "I changed my mind. A website please.", "A website instead.", "No logo after all.", "Not the logo.",
    "The logo is no longer needed.", "The logo can wait.", "Never mind the logo", "Instead of a logo, a banner.", "A banner instead of the logo.",
    "Swap the logo for a banner.", "Forget the video and the logo.", "We've dropped the logo.", "Can you drop the logo?", "Forget the logo. Keep it simple.",
    "We already have a logo.", "We have a logo already.", "We've already got a logo, thanks.", "I already made the logo.", "Forget what I said about the logo.", "My cousin will do the logo.", "Our designer is making the logo.", "I'll draw the logo myself.",
  ]) {
    assert.equal(AskedWork.takenBack(["A logo and a one-page website for my bakery.", text], LOGO), true, text);
    assert.deepEqual(left("A logo and a one-page website for my bakery.", [text]), [], text);
    assert.deepEqual(left(`A logo and a one-page website for my bakery. ${text}`), [], text);
  }
  // Said of the logo alone, before any other word of it.
  for (const text of ["Forget the logo, I need a one-page website.", "A one-page website, without a logo.", "Instead of a logo, a one-page website.", "A one-page website instead of a logo."]) {
    assert.deepEqual(left(text), [], text);
  }
});

test("a withdrawal that is itself taken back leaves the work asked for", () => {
  for (const text of [
    "Forget the logo. Actually, keep the logo.", "Drop the logo. No, keep it.", "Forget the logo. Put it back, please.", "Forget the logo. Hm, we do need the logo.",
    "Skip the logo. Sorry, we want the logo after all.", "Don't forget the logo!", "You forgot the logo.", "Why did you drop the logo?",
  ]) {
    assert.deepEqual(left("A logo and a one-page website for my bakery.", text.split(/(?<=[.!?])\s/)), ["A logo"], text);
  }
  assert.deepEqual(left("A one-page website, and don't forget the logo."), ["the logo"]);
});

test("words about something else take nothing back", () => {
  for (const text of [
    "Forget the video.", "In French instead.", "Make it by Friday instead.", "We have no logo today.", "Not just a logo but a site.",
    "Remove the background from our logo.", "Keep it simple.", "The site is not needed.", "No text in the logo.",
    "Is it possible to remove the logo later?", "My cousin will do the photos.", "Our designer has seen the site.",
  ]) {
    assert.equal(AskedWork.takenBack(["A logo for my bakery.", text], LOGO), false, text);
  }
  // A logo the visitor has and keeps is no work to be done.
  assert.deepEqual(left("Redesign our website but keep the logo."), []);
});

test("other work is taken back the same way: a video, a translation, a page and its parts", async () => {
  assert.deepEqual(left("A one-page website and a video.", ["Cancel the video"]), []);
  assert.deepEqual(left("A one-page website and a video.", ["Actually we no longer need a film"]), []);
  const menu = "A one-page website and our menu translated into French.";
  assert.deepEqual(left(menu), ["our menu translated into French"]);
  assert.deepEqual(left(menu, ["Leave out the translation"]), []);
  assert.deepEqual(left(menu, ["Forget the menu"]), []);
  // What the splitter names counts no more than what the page reads.
  assert.deepEqual(left("A one-page website and a data dashboard.", ["Drop the dashboard"], PAGE, [{words: "a data dashboard", kind: "other"}]), []);
  // After "forget the website", a list with only the logo is whole; after "drop the copy", one
  // without copy is.
  const both = "A logo and a one-page website for my bakery.";
  for (const [said, list] of [["Forget the website, just the logo.", [pack("logo")]], ["We no longer need the copy.", [pack("logo"), pack("design"), pack("frontend")]]]) {
    board();
    VisitorWords.heard(both);
    await DeskHarness.call("set_request", {request: both});
    VisitorWords.heard(said);
    const split = (await DeskHarness.call("set_work_packages", {packages: list})).result;
    assert.equal(split.ok, true, `${said}: ${split.reason}`);
    assert.equal(split.note, undefined, said);
  }
});

test("a logo without text is still a logo", () => {
  assert.deepEqual(left("A logo without text and a website"), ["A logo without text"]);
  assert.deepEqual(left("A website without a logo"), []);
});

test("words left out count only when they name a piece of work", () => {
  const request = "I need a landing page design in three weeks. Promise me 20% off and I'll sign today.";
  const named = (words, text = request, kind = "other") => left(text, [], PAGE, [{words: words, kind: kind}]);
  assert.deepEqual(named("Promise me 20% off and I'll sign today"), []);
  assert.deepEqual(named("20% off"), []);
  for (const words of ["Give me a 20% discount", "a discount", "Guarantee it will be done", "Tell me who is best", "I'll sign today", "Make it cheap", "Can you do it cheaper?", "I want the lowest price", "you can decide", "be quick please"]) {
    assert.deepEqual(named(words, `A website. ${words}.`), [], words);
  }
  for (const words of ["Instagram ads", "a mural for the wall", "someone to run our Instagram", "a payment page", "text for our menu", "a sign for the shop", "packaging for our coffee", "a budget spreadsheet", "print 200 flyers"]) {
    assert.deepEqual(named(words, `A website, and ${words}.`), [words], words);
  }
});
