// The board says that it is splitting the request until the packages are there (js/board.js,
// packagesCame()). The scoper records them and then still writes an answer: on production "Splitting
// your request into work packages… 12 s" stood over four packages meanwhile (a first rough film, 12/25).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
import { PaperMoves } from "../js/paper-moves.js";
import { VisitorWords } from "../js/visitor-words.js";

const $ = (id) => document.getElementById(id);
const REQUEST = "A one-page site design, the menu and opening hours copy and a logo for my bakery, by January 21.";
const PACKAGES = [
  {kind: "design", size: "small", label: "One-page site design"},
  {kind: "copy", size: "small", label: "Menu and opening hours copy"},
  {kind: "logo", size: "small", label: "Bakery logo"},
];

test("the board says it is splitting the request until the packages are there, not until the scoper is done writing", async () => {
  DeskHarness.clearBoard();
  App.page.leftOut = [];
  VisitorWords.clear();
  App.page.language = new AskedLanguage();
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  VisitorWords.heard(REQUEST);
  await DeskHarness.call("set_request", {request: REQUEST});
  const says = () => [$("split-line").hidden, $("split-status").textContent, $("step-scope-summary").textContent, $("find-members").disabled];
  App.page.readingStarted();
  App.page.setSplitting("s1", true);
  assert.deepEqual(says(), [false, App.SPLITTING, "Splitting…", true]);
  // what the visitor changes by hand meanwhile is not the scoper's list
  assert.equal(App.page.setWorkPackages([PACKAGES[0]]).ok, true);
  assert.equal($("split-status").textContent, App.SPLITTING);
  // the scoper records the packages, and is not done yet: its closing words are still to come
  assert.equal((await DeskHarness.call("set_work_packages", {packages: PACKAGES})).result.ok, true);
  assert.equal(App.page.splitting.size, 1);
  assert.deepEqual(says(), [true, "", "3 packages", false]);
  assert.equal($("board-status").textContent, "3 work packages on the board.");
  assert.equal(App.page.clock, null, "the seconds still count");
  App.page.setSplitting("s1", false);
  App.page.endTurn();
  assert.deepEqual(says(), [true, "", "3 packages", false]);
  // the next time the request is split, the board says so again; and a list that changes nothing
  // leaves the last word to the end of the run
  App.page.readingStarted();
  App.page.setSplitting("s2", true);
  assert.equal($("split-status").textContent, App.SPLITTING);
  assert.equal((await DeskHarness.call("set_work_packages", {packages: PACKAGES})).result.ok, true);
  assert.equal($("split-status").textContent, App.SPLITTING);
  App.page.setSplitting("s2", false);
  App.page.endTurn();
  assert.equal($("split-line").hidden, false);
  assert.equal($("split-status").textContent, App.SPLIT_ENDED);
});

test("meanwhile blank slips hang where the packages will: no words, no packages of their own, and gone when the packages are there", async () => {
  const hung = $("blank-slips");
  DeskHarness.clearBoard();
  App.page.setWorkPackages([]);
  App.page.setReading(true);
  assert.equal(hung.hidden, false);
  // one at a time, up to a row, however long it takes
  App.page.blankSlips.room = () => 3;
  for (let at = 0; at < 5; at += 1) {
    clearTimeout(App.page.blankSlips.timer);
    if (hung.children.length < App.page.blankSlips.room()) {
      await App.page.blankSlips.pin();
    }
  }
  assert.equal(hung.children.length, 3);
  assert.equal(hung.textContent, "", "a blank slip says something");
  assert.equal($("package-list").children.length, 0, "a blank slip is counted as a package");
  assert.equal($("step-scope-summary").textContent, "Splitting…", "the board claims a number of packages");
  App.page.setWorkPackages(PACKAGES);
  assert.equal(hung.hidden, true);
  assert.equal(hung.children.length, 0);
  assert.equal($("package-list").children.length, 3);
  App.page.endTurn();
  // a split that ends with nothing takes them down too
  App.page.setWorkPackages([]);
  App.page.setReading(true);
  assert.equal(hung.hidden, false);
  App.page.endTurn();
  assert.equal(hung.hidden, true);
  assert.equal($("packages-empty").hidden, false);
  delete App.page.blankSlips.room;
});

test("a visitor who asked for less motion sees the slips at their places, not on their way", () => {
  const drawings = PaperMoves.drawings(0, -150, 440, 2);
  const at = drawings.map(({transform}) => Number(/, (-?\d+)px/.exec(transform)[1]));
  assert.equal(at[0], -150);
  assert.equal(at.at(-1), 0);
  assert.ok(at.every((y, n) => y % 2 === 0 && (n === 0 || y >= at[n - 1])), "not whole art pixels, or back and forth");
  assert.equal(PaperMoves.allowed(), false, "the tests' page has no motion, as a visitor who asked for none");
});
