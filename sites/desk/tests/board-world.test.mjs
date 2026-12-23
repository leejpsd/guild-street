// Step 4b (design/quest-board/p2b): the board view in the street's world. What these check:
// - board-world.css keeps the owner's rules: no gradient, glow, glass or CSS filter, nothing set
//   on the page's root, motion only in whole art pixels with steps() and nothing under reduced
//   motion, no rotation or scaling;
// - the board takes the street's own art pixel: street.js sets --px on the board view's roots
//   (never the page's root) from the same chooseScale(), and js/board-grid.js reads it;
// - the page carries the new places: the stylesheet after skin.css, the quest's slips, the blank
//   bills, the chirograph's place under the sheet;
// - the chirograph is drawn only from signed facts: the stick's cut comes from Tally House's own
//   sentence, the string from the cap sent, nothing for a price not settled halfway, and the
//   seal hangs only from a trusted sheet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, SettleStep } from "./site_harness.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../board-world.css");
const BARE = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const PAGE = read("../index.html");
const STREET = read("../street/street.js");
const GRID = read("../js/board-grid.js");

test("board-world.css: no gradient, glow, glass, filter or root variables; motion in steps only", () => {
  assert.doesNotMatch(BARE, /gradient\(/, "a gradient");
  assert.doesNotMatch(BARE, /drop-shadow|backdrop-filter|blur\(/, "a filter that smooths pixels, or glass");
  assert.doesNotMatch(BARE, /filter:(?!\s*none)/, "a CSS filter");
  assert.doesNotMatch(BARE, /:root\s*\{/, "variables on the page's root");
  assert.doesNotMatch(BARE, /rotate|scale\(/, "turning or scaling");
  assert.doesNotMatch(BARE, /text-transform:\s*uppercase/, "an all-caps label");
  const animations = [...BARE.matchAll(/animation:\s*([^;]+);/g)].map((match) => match[1]).filter((value) => value !== "none !important");
  assert.ok(animations.length > 0);
  for (const value of animations) {
    assert.match(value, /steps\(\d+/, `motion not in whole steps: ${value}`);
  }
  assert.match(BARE, /@media \(prefers-reduced-motion: reduce\) \{\s*#desk \*, #desk \*::before, #desk \*::after \{ animation: none !important; transition: none !important; \}/);
  assert.match(BARE, /@media \(prefers-reduced-motion: no-preference\)/);
});

test("the board takes the street's own art pixel, on its roots, never the page's root", () => {
  assert.match(STREET, /const BOARD_ROOTS = \['#desk', '\.site-header', '#shop-view', '\.site-footer'\];/);
  assert.match(STREET, /function exportGrid\(\) \{\n  const z = sizeFor\(\);/, "the board's art pixel comes from the street's own chooseScale()");
  assert.match(STREET, /el\.style\.setProperty\('--px', z\.px\)/);
  assert.doesNotMatch(STREET, /documentElement\.style\.setProperty/);
  assert.match(GRID, /getComputedStyle\(desk\)\.getPropertyValue\("--px"\)/, "board-grid.js reads the street's --px");
  assert.match(GRID, /addEventListener\("boardgrid"/);
  assert.doesNotMatch(GRID, /documentElement\.style\.setProperty/);
});

test("the page loads the board's world after the skin and has the new places", () => {
  const skin = PAGE.indexOf('<link rel="stylesheet" href="skin.css">');
  const world = PAGE.indexOf('<link rel="stylesheet" href="board-world.css">');
  assert.ok(skin > 0 && world > skin, "board-world.css comes after skin.css");
  assert.ok(PAGE.includes('<script type="module" src="js/board-grid.js"></script>'));
  for (const id of ["quest-tabs", "not-asked-list", "settle-chiro"]) {
    assert.ok(PAGE.includes(`id="${id}"`), id);
  }
  // the seal is not in the page: it is hung only from a sheet whose signature checks
  assert.ok(!PAGE.includes("chiro-seal"));
});

/**
 * A receipt settled halfway, as Tally House signs it for the video's run: $4,140 public,
 * $3,726 agreed.
 */
const HALFWAY = {basis: "halfway", publicTotal: {cents: 414000, currency: "USD"}, total: {cents: 372600, currency: "USD"}};
const BODY = {mandate: {budgetCap: {amount: 3800, currency: "USD"}}};
const SENTENCE = "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 10% off every public quote.";

test("the tally stick: the cut from Tally House's sentence, the string from the cap sent, each mark with its amount", () => {
  const figure = SettleStep.tallyStick(HALFWAY, BODY, SENTENCE);
  assert.ok(figure);
  // positions in 2.5% notches: 10% is four; the cap needed 1 - 3800/4140 = 8.21%, 3.29 notches;
  // six notches past the cut stay under the wax (design/quest-board/p2b2)
  assert.equal(figure.getAttribute("style"), "--cols: 10; --cut-n: 4; --need-n: 3.29");
  const [marks, stick] = figure.children;
  assert.equal(stick.getAttribute("aria-hidden"), "true");
  // every amount on the stick is the receipt's or the cap sent: $4,140 public, $3,800 cap, $3,726 agreed
  assert.deepEqual(marks.children.map((mark) => mark.children.map((part) => part.textContent).join(" ")), [
    "$4,140 public quotes",
    "$3,800 your cap",
    "$3,726 cut at 10% off, halfway",
    "the team's limit, under wax",
  ]);
  // nothing drawn for a price not settled halfway, or without Tally House's own figure
  assert.equal(SettleStep.tallyStick({...HALFWAY, basis: "public-quotes"}, BODY, SENTENCE), null);
  assert.equal(SettleStep.tallyStick({...HALFWAY, basis: "budget-shared"}, BODY, SENTENCE), null);
  assert.equal(SettleStep.tallyStick(HALFWAY, BODY, "Settled at the public quotes."), null);
  assert.equal(SettleStep.tallyStick(HALFWAY, {mandate: {}}, SENTENCE), null);
});

test("the chirograph: the cut and Tally House's half; the seal only on a trusted sheet", () => {
  const trusted = SettleStep.chirographParts(HALFWAY, BODY, true, SENTENCE);
  assert.deepEqual(trusted.map((part) => part.className), ["chiro-cut", "chiro-theirs", "chiro-seal"]);
  assert.equal(trusted[0].getAttribute("aria-hidden"), "true");
  assert.equal(trusted[2].getAttribute("aria-hidden"), "true");
  const unverified = SettleStep.chirographParts(HALFWAY, BODY, false, SENTENCE);
  assert.deepEqual(unverified.map((part) => part.className), ["chiro-cut", "chiro-theirs"]);
  assert.equal(App.bust().getAttribute("aria-hidden"), "true");
});
