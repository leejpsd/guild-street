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
import { BoardGrid } from "../js/board-grid.js";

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
  const animations = [...BARE.matchAll(/animation:\s*([^;]+);/g)].map((match) => match[1]).filter((value) => !["none", "none !important"].includes(value));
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

test("a member's bill is never narrower than an address on its brass plate, except where one row cannot help it", () => {
  // the row at 1536 x 864 at 125%, 1366 x 768, 1100, 727 and 641 pixels wide: how many bills hang side by side
  for (const [row, unit, count] of [[380, 2.4, 4], [430, 2, 4], [298, 2, 3], [311, 2, 3], [278, 2, 2]]) {
    const bill = BoardGrid.bill(row, unit);
    assert.ok(bill * unit >= BoardGrid.PLATE, `${bill * unit}px at a row of ${row}`);
    assert.equal(Math.floor((row + BoardGrid.BETWEEN) / (bill + BoardGrid.BETWEEN)), count, `a row of ${row}`);
  }
  assert.deepEqual([BoardGrid.bill(900, 2), BoardGrid.bill(120, 2)], [110, 80]);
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
    "$4,140 public quotes, nothing off",
    "$3,800 your cap, the most you'd pay",
    "$3,726 agreed at 10% off, the notch nearest halfway",
    "the team's limit: hidden, somewhere in here",
  ]);
  assert.equal(figure.className, "tally-figure stick-l words-one", "the first way, until its room is measured");
  // nothing drawn for a price not settled halfway, or without Tally House's own figure
  assert.equal(SettleStep.tallyStick({...HALFWAY, basis: "public-quotes"}, BODY, SENTENCE), null);
  assert.equal(SettleStep.tallyStick({...HALFWAY, basis: "budget-shared"}, BODY, SENTENCE), null);
  assert.equal(SettleStep.tallyStick(HALFWAY, BODY, "Settled at the public quotes."), null);
  assert.equal(SettleStep.tallyStick(HALFWAY, {mandate: {}}, SENTENCE), null);
});

test("the stick says what it is, and only where there is a stick", () => {
  const said = (receipt, sentence) => SettleStep.chirographParts(receipt, BODY, true, sentence)[1].children.map((part) => part.className);
  const half = SettleStep.chirographParts(HALFWAY, BODY, true, SENTENCE)[1];
  assert.deepEqual(half.children.map((part) => part.className || part.tag), ["h4", "tally-says", "tally-figure stick-l words-one"]);
  assert.equal(half.children[1].textContent, "The discount grows to the right, 2.5% a notch.");
  // the arbiter's two other prices, the public quotes and the budget shared, are no notch nearest
  // halfway: no stick, and none of its words
  assert.ok(!said({...HALFWAY, basis: "budget-shared"}, "No 2.5% step lies between the discount the budget needed and the most the team's own terms allow, so the budget is shared in proportion to the public quotes: every member takes the same share off.").includes("tally-says"));
  assert.ok(!said({...HALFWAY, basis: "public-quotes"}, "At the public quotes.").includes("tally-says"));
});

test("a cap that covers the public quotes needed no discount, and the stick says that", () => {
  const figure = SettleStep.tallyStick({...HALFWAY, total: {cents: 403650, currency: "USD"}}, {mandate: {budgetCap: {amount: 5000, currency: "USD"}}}, "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 2.5% off every public quote.");
  assert.equal(figure.getAttribute("style"), "--cols: 7; --cut-n: 1; --need-n: 0");
  const need = figure.children[0].children[1];
  assert.equal(need.className, "tally-at is-need is-covered");
  assert.equal(need.children.map((part) => part.textContent).join(" "), "$5,000 your cap, needs nothing off");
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

test("on the oak the working line's seconds and a team group's name are cream, clear of the rope's knot, and what he asks back is on paper", () => {
  const css = readFileSync(new URL("../board-world.css", import.meta.url), "utf8");
  const colour = (name) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)[1];
  const light = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
  // the oak's lightest plank
  assert.ok(contrast(colour("qb-cream-2"), "#82492c") > 4.5);
  assert.match(css, /#desk \.step-status \.elapsed \{ color: var\(--qb-cream-2\);/);
  // and so are the seconds under a member's bill while their agent is asked (QA 12/24, item 12)
  assert.match(css, /#desk \.answers-board \.verdict \.elapsed \{ color: var\(--qb-cream-2\); font-weight: 600;/);
  assert.match(css, /#desk \.answers-board \.shop\.is-waiting \.verdict \{ color: var\(--qb-cream\); font-size: \.9375rem;/);
  // a knot stands 14 art pixels over its bundle; the id is what beats the rule for words on paper
  const heading = /#desk #team-options \.team-group-heading \{ margin: 0 0 calc\((\d+) \* var\(--u\)\); color: var\(--qb-cream\);/.exec(css);
  assert.ok(Number(heading[1]) > 14);
  assert.match(css, /#desk #agent-app \.ns-w-choice \{[^}]*border-image: url\("assets\/qb\/tab-old\.png"\)[^}]*font: 600 1rem\/1\.3 var\(--qb-font\);/);
});
