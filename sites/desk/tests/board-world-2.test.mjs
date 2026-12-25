// Step 4b, second pass (design/quest-board/p2b2). What these check:
// - Next step brings what the step showed to the top of the window, under the band where it
//   sticks, and moves focus to its heading; smoothly unless the visitor asked for less motion;
// - the band is one line, with what is replayed and what is live in its fold;
// - one weight per job: the step's way on is the madder plank, Back is words, an off button is
//   the bleached plank (never the plank it would be on);
// - the team's slips say where their dates come from, once, in the recorded run;
// - the agreement's stick sits in the sheet's reading order before the signature.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, StubElement } from "./site_harness.mjs";

const { RecordedRun } = await import("../js/recorded-run.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../board-world.css").replace(/\/\*[\s\S]*?\*\//g, "");
const PAGE = read("../index.html");
const SETTLE = read("../js/settle-step.js");

test("Next step puts what the step showed under the sticking band; focus stays on Next step (D7)", () => {
  const before = globalThis.window;
  const actions = new StubElement("div", "replay-actions-stub");
  const banner = document.getElementById("replay");
  const heading = document.getElementById("answers-heading");
  const boxes = [banner.getBoundingClientRect, heading.getBoundingClientRect];
  const scrolls = [];
  document.provide("#replay .replay-actions", [actions]);
  banner.hidden = false;
  banner.getBoundingClientRect = () => ({top: 0, bottom: 70, left: 0, right: 1000, width: 1000, height: 70});
  heading.getBoundingClientRect = () => ({top: 700, bottom: 726, left: 0, right: 1000, width: 1000, height: 26});
  let reduce = true;
  globalThis.window = {
    scrollY: 1200,
    innerHeight: 864,
    scrollTo: (options) => scrolls.push(options),
    getComputedStyle: (node) => ({position: node === banner ? "sticky" : "static"}),
    matchMedia: () => ({matches: reduce}),
  };
  try {
    const run = Object.create(RecordedRun.prototype);
    assert.equal(run.revealResult({id: "ask"}), true);
    assert.deepEqual(scrolls.pop(), {top: 1200 + 700 - 70 - App.TABS_GAP, left: 0, behavior: "instant"}, "reduced motion: at once");
    reduce = false;
    assert.equal(run.revealResult({id: "ask"}), true);
    assert.equal(scrolls.pop().behavior, "smooth");
    // no band sticking and no bar at the foot: the board's own scroll keeps the tabs in view
    globalThis.window.getComputedStyle = () => ({position: "static"});
    assert.equal(run.revealResult({id: "ask"}), false);
  } finally {
    globalThis.window = before;
    [banner.getBoundingClientRect, heading.getBoundingClientRect] = boxes;
    banner.hidden = true;
    document.provide("#replay .replay-actions", []);
  }
  // D7 (pre-deploy QA 12/17): after a step that showed something, focus comes back to Next step
  // (it was the step's heading, 8 presses of Shift+Tab from Next step), and the live region says
  // what the step showed (tests/predeploy-1217.test.mjs drives it)
  const source = read("../js/recorded-run.js");
  const keep = source.slice(source.indexOf("  keepFocus(step) {"), source.indexOf("  said(step) {"));
  assert.match(keep, /const button = RecordedRun\.find\("#replay-next"\);\n\s+if \(button && !button\.hidden && typeof button\.focus === "function"\) \{\n\s+button\.focus\(\{preventScroll: true\}\);\n\s+\}\n\s+this\.said\(step\);/);
  assert.doesNotMatch(keep, /heading\.focus\(/);
  assert.equal(App.scrollBehavior(), "instant", "without a window that can tell, at once");
});

test("the band is one line plus the honest sentence, always visible; the day, the model and the deadline open with its fold", () => {
  // D2 (pre-deploy QA 12/17): the honest sentence leads the actions, which a phone fixes at the foot
  assert.match(PAGE, /<details id="replay-how" class="replay-how"><summary>How it was recorded<\/summary><div class="replay-how-sheet"><p id="replay-how-text"><\/p><\/div><\/details>\s*<div class="replay-actions">\s*<p id="replay-what" class="replay-what"><\/p>/);
  assert.match(CSS, /body\[data-view\] #desk #replay\.replay\.is-folded \{\s*grid-template-columns: auto auto minmax\(0, 1fr\) auto auto;\s*grid-template-rows: minmax\(44px, auto\) auto;/);
});

test("one weight per job: the way on is madder and larger, Back is words, off is the bleached plank", () => {
  assert.match(CSS, /body\[data-view\] #desk :is\(#find-members, #ask-button, #see-teams, #teams-forward, #settle-button, #keep-sheet, \.replay-next, \.option-foot > button, \.nodeal-actions > button:first-child\),[^{]*\{\s*border-image-source: url\("assets\/qb\/plank-red\.png"\);[^}]*min-height: 52px;/);
  assert.match(CSS, /body\[data-view\] #desk \.step-back \{[^}]*border-image: none;[^}]*text-decoration: underline;/);
  assert.match(CSS, /:is\(:disabled, \[aria-disabled="true"\]\),[^{]*\{\s*border-image-source: url\("assets\/qb\/plank-off\.png"\);/);
  // the base plank is :where()d, so the weights above win by their own selectors
  assert.match(CSS, /body\[data-view\] #desk :where\(button:not\(/);
  // private fields look sealed, never like public ones
  assert.match(CSS, /body\[data-view\] #desk :is\(input, select\)\.is-private \{ border-image-source: url\("assets\/qb\/field-private\.png"\); \}/);
});

test("a recorded team repeats nothing the band says; how the price was set comes with its signature, before the schedule", () => {
  const page = Object.create(App.prototype);
  page.round = {deadline: "", members: []};
  page.replay = {recordedOn: "2026-12-10"};
  const option = {
    id: "team-1", labels: [], price: "$4,140", finish: {day: "Tue, Jan 5, 2027"}, meetsDeadline: true, daysPastDeadline: 0, members: 1, notCovered: [],
    work: [{package: "Landing page design", member: "Mina Park", price: "$1,400", rush: null, start: {day: "Thu, Dec 10, 2026"}, finish: {day: "Wed, Dec 16, 2026"}, waitsFor: []}],
    conditions: [],
  };
  const row = page.optionRow(option, null, 1);
  const live = Object.create(App.prototype);
  Object.assign(live, {round: page.round, replay: null});
  const words = (node) => [node.textContent, ...(node.children || []).flatMap(words)].filter(Boolean);
  assert.deepEqual(words(row), words(live.optionRow(option, null, 1)));
  // the chirograph's place goes into the sheet's body before the schedule, the signature's lines in it;
  // a sheet that is not cut has them right there
  const order = ["parts.push(this.chiro);", "parts.push(...signed);", "parts.push(...schedule);"].map((line) => SETTLE.indexOf(line));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], String(order));
});

test("the cap's figure starts clear of its dollar sign, also where an art pixel is one CSS pixel (p50)", () => {
  // the sign is about 11 px wide; the field's own edge stands before the figure and not before the sign
  const [, sign] = /\.money-sign \{ position: absolute; left: max\(calc\(5 \* var\(--u\)\), (\.?\d+)rem\)/.exec(CSS);
  const [, figure] = /\.money-field input \{ padding-left: max\(calc\(10 \* var\(--u\)\), ([\d.]+)rem\)/.exec(CSS);
  assert.ok((Number(figure) - Number(sign)) * 16 >= 12, `${figure} ${sign}`);
});
