// Step 4b (design/quest-board/p2b): the board view in the street's world. What these check:
// - board-world.css keeps the owner's rules: no gradient, glow, glass or CSS filter, nothing set
//   on the page's root, motion only in whole art pixels with steps() and nothing under reduced
//   motion, no rotation or scaling;
// - the board takes the street's own art pixel: street.js sets --px on the board view's roots
//   (never the page's root) from the same chooseScale(), and js/board-grid.js reads it;
// - the page carries the new places: the stylesheet after skin.css, the quest's slips, the blank
//   bills, the chirograph's place under the sheet;
// - the chirograph is the cut and, under it, how the price was set, with the seal and who signed;
//   what it says is checked in price-words.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, SettleStep } from "./site_harness.mjs";
import { BoardGrid } from "../js/board-grid.js";

// after the harness: they bring in the board, which needs the stand-in page first
const { Letters } = await import("../js/letters.js");
const { PriceWords } = await import("../js/price-words.js");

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
const usd = (cents) => ({cents: cents, currency: "USD", display: `$${(cents / 100).toLocaleString("en-US")}`});
const HALFWAY = {outcome: "deal", basis: "halfway", publicTotal: usd(414000), total: usd(372600), discount: {pct: 10, stepPct: 2.5, text: "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 10% off every public quote."}, members: ["Mina Park", "Tomás Rivera", "Aiko Tanaka"].map((name) => ({name: name, sealedTerms: "used"}))};
const BODY = {mandate: {budgetCap: {amount: 3800, currency: "USD"}}};

test("the chirograph: the cut, then how the price was set, the letters with the seal on them, and who signed", () => {
  const words = PriceWords.of(HALFWAY, BODY);
  const signed = [App.element("div", undefined, "verify")];
  const [cut, half, ...more] = SettleStep.chirographParts(words, Letters.build(words, SettleStep.seal()), signed);
  assert.deepEqual([cut.className, half.className, more.length], ["chiro-cut", "chiro-theirs", 0]);
  assert.equal(cut.getAttribute("aria-hidden"), "true");
  assert.equal(half.getAttribute("aria-label"), "How the price was set");
  assert.deepEqual(half.children.map((part) => part.className), ["letters-say", "two-letters is-between", "verify"]);
  // a sentence to a line where the line stands between the letters (Letters.over()), one text all the same
  assert.equal(half.children[0].children.map((node) => node.textContent || node).join(""), "Only Tally House read both letters. It set the price about halfway between them.");
  assert.equal(half.children[0].children.filter((node) => node.textContent).length, 2);
  // where nothing is said over the letters, the half still has its heading for a screen reader
  const open = PriceWords.of({...HALFWAY, basis: "public-quotes", total: HALFWAY.publicTotal, discount: {pct: 0, stepPct: 2.5, text: ""}}, BODY);
  const title = SettleStep.chirographParts(open, Letters.build(open), [])[1].children[0];
  assert.deepEqual([title.textContent, title.className], ["How the price was set", "visually-hidden"]);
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
  // their room is two digits wide from the first second, so the line does not break anew at ten
  // (QA 12/24, S2); the digits are all as wide, and the clock never runs past the round's 90 s
  assert.match(css, /#desk \.answers-board \.shop\[data-status="waiting"\] \.verdict \.elapsed \{ display: inline-block; min-width: 2em;/);
  assert.match(readFileSync(new URL("../skin.css", import.meta.url), "utf8"), /^\.elapsed \{[^}]*font-variant-numeric: tabular-nums;/m);
  // a knot stands 6 art pixels over its bundle; the id is what beats the rule for words on paper
  const heading = /#desk #team-options \.team-group-heading \{ margin: 0 0 calc\((\d+) \* var\(--u\)\); color: var\(--qb-cream\);/.exec(css);
  const knot = /#desk \.team-options > li\.option::after \{[^}]*top: calc\(-(\d+) \* var\(--u\)\);/.exec(css);
  assert.equal(Number(knot[1]), 6);
  assert.ok(Number(heading[1]) > Number(knot[1]));
  assert.match(css, /#desk #agent-app \.ns-w-choice \{[^}]*border-image: url\("assets\/qb\/tab-old\.png"\)[^}]*font: 600 1rem\/1\.3 var\(--qb-font\);/);
});
