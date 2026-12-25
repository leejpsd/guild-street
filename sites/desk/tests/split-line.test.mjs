// The board says that it is splitting the request until the packages are there (js/board.js,
// packagesCame()). The scoper records them and then still writes an answer: on production "Splitting
// your request into work packages… 12 s" stood over four packages meanwhile (a first rough film, 12/25).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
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
