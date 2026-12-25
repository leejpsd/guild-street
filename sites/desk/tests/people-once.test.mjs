// The Members step before anyone is asked (js/board.js renderCandidates(), sayAsk()): each person once,
// in the street's order, with a box for each package they could take; and right under them, without
// opening anything, who is asked and what, beside the button. The exact words are one press away.
// Where the button stands in the window is seen in a browser only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, PAGE_HTML } from "./site_harness.mjs";
import { Directory } from "../js/directory.js";
import { MEMBERS } from "../js/directory-data.js";

const $ = (id) => document.getElementById(id);
const CSS = readFileSync(new URL("../board-world.css", import.meta.url), "utf8");
const line = () => DeskHarness.childTexts($("ask-default")).join("") || $("ask-default").textContent;

function board() {
  Directory.MEMBERS = MEMBERS;
  App.fixedNow = "2027-01-05T12:00:00";
  App.page.round = null;
  App.page.replay = null;
  App.page.selected = [];
  assert.equal(App.page.setDeadline("2027-02-02").ok, true);
  assert.equal(App.page.setWorkPackages([
    {kind: "design", size: "standard", label: "Landing page design"},
    {kind: "frontend", size: "standard", label: "Landing page build"},
    {kind: "copy", size: "standard", label: "Japanese landing page copy"},
    {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
  ]).ok, true);
  assert.equal(App.page.findCandidates().ok, true);
}

test.after(() => {
  App.page.selected = [];
  DeskHarness.clearBoard();
  App.fixedNow = null;
});

test("each person is there once, in the order of the houses, with a box for each package they could take", () => {
  board();
  const bills = $("candidate-list").children;
  assert.deepEqual(bills.map((bill) => bill.getAttribute("data-handle")), ["mina", "tomas", "aiko", "jp"]);
  const boxes = (handle) => App.page.askBoxes.filter((entry) => entry.handle === handle).map((entry) => [entry.kind, entry.box.checked]);
  assert.deepEqual(boxes("tomas"), [["design", false], ["frontend", true]]);
  assert.deepEqual(boxes("aiko"), [["copy", true], ["translation", true]]);
  for (const bill of bills) {
    const member = MEMBERS.find((entry) => entry.handle === bill.getAttribute("data-handle"));
    assert.ok(DeskHarness.allTexts(bill).includes(Directory.addressText(member.siteUrl)), `${member.name}'s bill has no address on it.`);
  }
});

test("who is asked, and what, stands beside the button and follows the pins", () => {
  board();
  assert.equal(line(), "The agents of Mina, Tomás and Aiko each get one question: can you take this, by this date? Nothing goes to any member's site until you press the button.");
  App.page.selectMember("jp", true, "frontend");
  App.page.selectMember("mina", false);
  App.page.selectMember("aiko", false);
  App.page.selectMember("tomas", false);
  assert.equal(line(), "Eddy's agent gets one question: can you take this, by this date? Nothing goes to any member's site until you press the button.");
  App.page.selectMember("jp", false);
  assert.equal(line(), "Nothing goes to any member's site until you press the button.");
  assert.equal($("ask-button").disabled, true);
});

test("the sentence and the button are outside the fold; the exact words are in it", () => {
  const at = (text) => PAGE_HTML.indexOf(text);
  const order = ['id="candidate-list"', 'id="ask-panel"', 'id="ask-default"', 'id="ask-button"', '<details id="ask-words"', 'id="ask-note"', 'id="ask-list"', 'id="add-member"'];
  assert.deepEqual(order.map(at), order.map(at).sort((one, other) => one - other));
  assert.ok(at(order[0]) > 0);
  // it holds to the window's foot while the bills are longer than the window
  assert.match(CSS, /#desk \.who-asked \.ask-panel \{ position: sticky; bottom:/);
  // and never over a bill the keyboard is on (WCAG 2.4.11)
  assert.match(CSS, /#desk \.who-asked:has\(#candidate-list :focus-visible\) \.ask-panel \{ position: static; \}/);
});

test("once all have answered, Back and See teams hold to the window's foot; never over the keyboard's place, never beside Next step", () => {
  const rail = CSS.slice(CSS.indexOf("/* The way on, once every member asked has answered"));
  // not while a recorded run plays, not under an approval to ask again, and only when Teams is open
  assert.match(rail, /#desk:not\(:has\(> #replay:not\(\[hidden\], \.is-done\)\)\) #members:not\(:has\(> \.ask-panel\)\) > #members-foot:has\(> #see-teams:not\(:disabled, \[hidden\]\)\) \{\s*position: sticky; bottom:/);
  assert.match(rail, /#desk #members:has\(#answers :focus-visible:not\(#answers-heading\)\) > #members-foot\.step-actions \{ position: static !important; \}/);
  assert.match(PAGE_HTML, /<div id="members-foot" class="step-actions">\s*<button id="members-back"[^>]*>Back<\/button>\s*<button id="see-teams"/);
});

test("Teams opens with the first Choose whole in the window, and the step notes in it too", () => {
  const before = {window: globalThis.window, query: document.querySelector, travel: App.travel, inset: App.stickyInset};
  const page = Object.create(App.prototype);
  page.currentStep = () => "teams";
  const node = (top, bottom) => ({getBoundingClientRect: () => ({top: top, bottom: bottom}), getClientRects: () => [{}]});
  const goals = [];
  const opens = (tabs, choose) => {
    goals.length = 0;
    document.querySelector = (selector) => (selector === "#board-steps" ? tabs : choose);
    return page.keepChooseInView() ? goals[0]() : null;
  };
  globalThis.window = {scrollY: 446, innerHeight: 900, scrollTo: () => {}, requestAnimationFrame: () => {}};
  App.travel = (goal) => goals.push(goal);
  App.stickyInset = () => 0;
  try {
    assert.equal(opens(node(62, 126), node(882, 934)), 446 + 934 - 900 + 8, "down by what is missing");
    assert.equal(opens(node(62, 126), node(700, 752)), 446, "whole already");
    assert.equal(opens(node(62, 126), node(1270, 1324)), 446 + 62 - 8, "too far: as near as the step notes, at the window's top, let it");
    assert.equal(opens(node(8, 72), node(882, 934)), 446, "the step notes are at the window's top already");
    assert.equal(opens(node(-84, -20), node(61, 113)), 446 - 92, "the request's sheet gave way: the step notes come back to the window's top");
    assert.equal(opens(node(62, 126), null), null, "no team to choose");
  } finally {
    globalThis.window = before.window;
    document.querySelector = before.query;
    App.travel = before.travel;
    App.stickyInset = before.inset;
  }
});
