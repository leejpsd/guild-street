// What the video and the judges' path need on one screen (12/23). The pictures are in
// design/quest-board/p3-video-path/; these hold the parts of the markup and the style sheet that
// made them so.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inflateSync } from "node:zlib";

import { App } from "./site_harness.mjs";
import { MEMBERS } from "../js/directory-data.js";
import { StreetPanel } from "../js/street-panel.js";
import { layoutFor } from "../street/layout.js";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("Settle: the team, its one confirmation, the terms and the button are three sheets, not four", () => {
  const html = read("index.html");
  const settle = html.slice(html.indexOf('<div class="settle-col">'), html.indexOf('<section id="settle-result"'));
  assert.equal((settle.match(/<section /g) || []).length, 3);
  // "Settle without" is on the team's own sheet, after the team's dates and before the terms
  const team = settle.slice(settle.indexOf('<section class="sheet team-summary"'), settle.indexOf("</section>"));
  assert.ok(team.indexOf('id="settle-team-work"') > 0 && team.indexOf('id="settle-team-work"') < team.indexOf('id="settle-without"'));
  // the tab order: the confirmation, the cap, what you can give, what is sent, the button
  const order = ["settle-without", "settle-cap", "settle-extra-days", "settle-upfront", "settle-revisions", "settle-portfolio", "settle-body", "settle-button"].map((id) => settle.indexOf(`id="${id}"`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // who gets the private terms is said in full, once, and named by the cap's field
  assert.equal(settle.split("Only Tally House gets these, when you press Settle terms.").length, 2);
  assert.ok(settle.includes('aria-describedby="settle-terms-note"'));
});

test("a sample member's page says so first on its wall, once, before the window and the terms", () => {
  const sentence = "This is a sample profile made up to show how Guild Street works. The name, rates, rules and portfolio are invented, and no one has hired this person.";
  for (const [handle, sample] of [["mina", true], ["tomas", true], ["aiko", true], ["jp", false]]) {
    const html = read(`../members/${handle}/index.html`);
    assert.equal(html.replace(/\s+/g, " ").split(sentence).length, sample ? 2 : 1, handle);
    if (sample) {
      const at = ['class="front-wall"', "This is a sample profile", 'class="house-front"', 'class="terms"'].map((text) => html.indexOf(text));
      assert.ok(at[0] > 0 && at.every((value, index) => index === 0 || value > at[index - 1]), handle);
    }
  }
  // on a wide wall the notes start under the eave, in the row of what the member does
  const css = read("../members/mina/styles.css");
  const wide = css.slice(css.indexOf("@media (min-width: 900px) {"));
  assert.match(wide, /\.front-wall \{[^}]*grid-column: 1; grid-row: 3 \/ 7;/);
  assert.match(wide, /\.profile-id \{ grid-column: 2; grid-row: 3;/);
});

/**
 * A picture from assets/qb/ as rows of booleans: is the pixel inked (dark), and is it there at all.
 * The files are 8-bit RGBA without interlacing (Pillow).
 */
function picture(name) {
  const png = readFileSync(new URL(`../assets/qb/${name}`, import.meta.url));
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.deepEqual([...png.subarray(24, 29)], [8, 6, 0, 0, 0], `${name}: 8-bit RGBA`);
  const parts = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(parts));
  const line = 4 * w;
  const out = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) for (let i = 0; i < line; i++) {
    const [a, b, c] = [i >= 4 ? out[y * line + i - 4] : 0, y ? out[(y - 1) * line + i] : 0, i >= 4 && y ? out[(y - 1) * line + i - 4] : 0];
    const p = a + b - c;
    const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
    out[y * line + i] = raw[y * (line + 1) + 1 + i] + [0, a, b, (a + b) >> 1, paeth][raw[y * (line + 1)]];
  }
  return { w, h, solid: (x, y) => out[4 * (y * w + x) + 3] === 255 };
}

test("the agreement's cut goes through every letter of Tally House: heads on your half, feet on theirs", () => {
  const [yours, theirs] = [picture("chiro-word-yours.png"), picture("chiro-word-theirs.png")];
  const [foot, head] = [picture("chiro-edge-top.png"), picture("chiro-edge.png")];
  assert.deepEqual([yours, theirs, foot, head].map((p) => [p.w, p.h]), [[204, 18], [204, 12], [12, 12], [12, 12]]);
  // every column of the word that has ink above the cut's deepest row or below it: the ink of the
  // two halves lies over the same columns, and no letter is on one half only
  const inked = (p) => Array.from({ length: p.w }, (_, x) => Array.from({ length: p.h }, (_, y) => y).some((y) => p.solid(x, y)));
  const [above, below] = [inked(yours), inked(theirs)];
  const runs = (cols) => { const out = []; cols.forEach((on, x) => { if (on && !cols[x - 1]) out.push([x, x]); if (on) out.at(-1)[1] = x; }); return out; };
  for (const [one, other] of [[runs(above), below], [runs(below), above]]) {
    assert.ok(one.length >= 5);
    for (const [from, to] of one) assert.ok(other.slice(from, to + 1).some(Boolean), `ink from ${from} to ${to} on both halves`);
  }
  // no ink where the board shows through: your half's teeth start in row 12, theirs in row 15
  for (let x = 0; x < 204; x++) {
    for (let y = 12; y < 18; y++) assert.ok(!yours.solid(x, y) || foot.solid(x % 12, y - 12), `your half ${x},${y}`);
    for (let y = 0; y < 12; y++) assert.ok(!theirs.solid(x, y) || head.solid(x % 12, y), `their half ${x},${y}`);
  }
  // the layers: the word over each half's own edge, every row a multiple of 3 art pixels, so each
  // lands on a whole CSS pixel at a phone's art pixel of 4/3
  const css = read("board-world.css");
  const cut = css.slice(css.indexOf("#desk .chiro-cut {"), css.indexOf("}", css.indexOf("#desk .chiro-cut {")));
  assert.match(cut, /chiro-word-yours\.png"\), url\("assets\/qb\/chiro-edge-top\.png"\),\s+url\("assets\/qb\/chiro-word-theirs\.png"\), url\("assets\/qb\/chiro-edge\.png"\),/);
  const rows = [...cut.matchAll(/(?:height: |% )calc\((\d+) \* var\(--u\)\)|\) calc\((\d+) \* var\(--u\)\)/g)].map((m) => Number(m[1] ?? m[2]));
  assert.deepEqual(rows.filter((n) => n % 3 !== 0), []);
  assert.ok(cut.includes("height: calc(27 * var(--u));"));
  // the name is still said to a screen reader: the picture is hidden, the half has its heading
  const step = read("js/settle-step.js");
  assert.ok(step.includes('cut.setAttribute("aria-hidden", "true");') && step.includes('App.element("h4", "Tally House\'s half")'));
});

test("nothing lies on the price: under 900 px the seal hangs below the stick, and the stick is the short one that holds its own cut", () => {
  const css = read("board-world.css");
  const narrow = css.slice(css.indexOf("@media (max-width: 899px) {\n  #desk .chiro {"));
  const block = narrow.slice(0, narrow.indexOf("\n}\n"));
  assert.ok(block.includes('grid-template-areas: "cut" "theirs" "seal";'));
  // the large stick is drawn only on the wide board; which stick and which way of words, js/tally-fit.js
  assert.match(css, /@media \(min-width: 900px\) \{\n  #desk \.stick-l \{ --cell: calc\(32 \* var\(--u\)\);/);
  assert.ok(block.includes("seal-slit.png"), "its cord goes through a slit, it does not start in the air");
});

test("the answers' bills are pinned, not hung: none of the old sign's arm and chains is drawn on them", () => {
  const css = read("board-world.css");
  assert.ok(css.includes("#desk .answers-board .shop-front::after { display: none; }"));
  const pin = css.slice(css.indexOf("#desk .answers-board .shop-front::before {"));
  assert.ok(pin.slice(0, pin.indexOf("}")).includes("box-shadow: none;"));
});

test("a frame that is one only while open is taken off when it closes (the model settings)", () => {
  const grid = read("js/board-grid.js");
  assert.ok(grid.includes("if (!framed.has(element)) {\n        FrameSnap.bare(element);"));
});

test("a scroll never ends with a strip of the step tabs under the band, and follows its place while the page grows above it", () => {
  const before = globalThis.window;
  const [banner, tabs, heading] = ["replay", "board-steps", "answers-heading"].map((id) => document.getElementById(id));
  const boxes = [banner, tabs, heading].map((node) => node.getBoundingClientRect);
  const scrolls = [];
  const frames = [];
  const listeners = new Map();
  // the document: the tabs end 24 px above the heading, as at the video's size (1536x864 at 125%)
  let grown = 0;
  const box = (top, height) => ({top: top + grown - window.scrollY, bottom: top + grown + height - window.scrollY, left: 0, right: 900, width: 900, height});
  banner.hidden = false;
  banner.getBoundingClientRect = () => ({top: 0, bottom: 101, left: 0, right: 900, width: 900, height: 101});
  tabs.getBoundingClientRect = () => box(702, 84);
  heading.getBoundingClientRect = () => box(800, 28);
  globalThis.window = {
    scrollY: 170,
    // with reduced motion the page is there as soon as it is asked
    scrollTo: (options) => {
      scrolls.push(options.top);
      window.scrollY = options.top;
    },
    getComputedStyle: (node) => ({position: node === banner ? "sticky" : "static"}),
    matchMedia: () => ({matches: true}),
    requestAnimationFrame: (step) => frames.push(step),
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name) => listeners.delete(name),
  };
  try {
    // 800 - 101 - 8 = 691 leaves the tabs at 11 to 95: all under the band
    let coming = true;
    App.travel(() => App.placeUnderBand(heading), () => coming);
    assert.deepEqual(scrolls, [691]);
    // the request above grows by 10 px: the page goes on by as much
    grown = 10;
    frames.shift()();
    assert.deepEqual(scrolls, [691, 701]);
    // nothing changed since: no second call; then an answer comes in
    frames.shift()();
    grown = 24;
    frames.shift()();
    assert.deepEqual(scrolls, [691, 701, 715]);
    // the visitor's wheel ends it
    listeners.get("wheel")();
    grown = 40;
    frames.shift()();
    assert.equal(scrolls.length, 3);
    assert.deepEqual([frames.length, listeners.size], [0, 0]);
    // so does any other move, which may send no event at all: the page is not where it was put
    App.travel(() => App.placeUnderBand(heading), () => coming);
    frames.shift()();
    window.scrollY = 20;
    grown = 60;
    frames.shift()();
    assert.equal(scrolls.length, 4);
    assert.deepEqual([frames.length, listeners.size], [0, 0]);
    window.scrollY = 170;
    // a place that would cut the tabs goes on until they are under the band
    grown = 0;
    assert.equal(App.pastTabs(690), 690);
    assert.equal(App.pastTabs(676), 685);
    assert.equal(App.pastTabs(600), 600, "the tabs are all in view there");
    // on a phone no band sticks, and the window's own top would cut them (2 px of them at 320 x 640)
    banner.hidden = true;
    const [from, to] = ["top", "bottom"].map((edge) => Math.ceil(170 + tabs.getBoundingClientRect()[edge]));
    assert.deepEqual([App.pastTabs(to - 2), App.pastTabs(to + 5), App.pastTabs(from - 5)], [to, to + 5, from - 5]);
  } finally {
    globalThis.window = before;
    [banner, tabs, heading].forEach((node, i) => { node.getBoundingClientRect = boxes[i]; });
    banner.hidden = true;
  }
});

test("the recorded request is given its lines on the first screen, and the sheet at its tallest covers no note", () => {
  // the page puts the words on the locked field after the model check: the street is told then
  const field = document.querySelector("#sheet-job");
  const was = field.value;
  const told = [];
  const panel = new StreetPanel({hooks: {filled: () => told.push(field.value)}});
  told.length = 0;
  field.value = "";
  panel.setDecision({mode: "recorded", model: ""}, "A landing page for our app.");
  assert.deepEqual(told, ["A landing page for our app."]);
  panel.setDecision(null);
  field.readOnly = false;
  field.value = was;
  const street = read("street/street.js");
  assert.ok(street.includes("filled: growField"));
  assert.ok(!street.includes("if (sheetField.readOnly) return;"), "the locked field takes its lines too");
  // four lines of 10 art pixels on a wide screen, 16px type at the least
  const css = read("street/street.css");
  assert.ok(css.includes("#street .stage { --u-note: 6.5; --u-line: 10; --u-type: 7; }"));
  assert.match(css, /#street \.sheet-job \{[^}]*font: 400 max\(16px, calc\(var\(--px\) \* var\(--u-type\)\)\)\/var\(--line\)/);
  // the room the layout gives: wide, down to the planks' foot; tall, above the notes and the nail
  // the example hangs from (13 art pixels over it, world.js)
  for (const mode of ["wide", "tall"]) {
    const {spec} = layoutFor(mode, StreetPanel.shops(MEMBERS)).board;
    const foot = spec.front[1] + spec.front[3] + spec.room;
    assert.ok(foot <= spec.inner[1], `${mode}: the sheet leaves the planks`);
    if (mode !== "tall") continue;
    for (const [name, [, y]] of Object.entries(spec.notes)) assert.ok(foot <= y - (name === "example" ? 12 : 0), `tall: the sheet covers the ${name} note`);
  }
});

test("\"Ask the guildmaster\": the open form stands beside the board's lantern, and the plank holds its settings paper", () => {
  const css = read("board-world.css");
  // the lantern's picture: where it starts from the board's left, and how wide it is, in art pixels
  const [, at, wide] = /url\("assets\/qb\/lantern\.png"\) calc\((\d+) \* var\(--u\)\) calc\(\d+ \* var\(--u\)\) \/ calc\((\d+) \* var\(--u\)\)/.exec(css);
  // the form's left edge on the board, and the heading's and its line's indent from there
  const [, edge] = /body\[data-view\] #desk > #sent-panel \{\s*margin-left: calc\((\d+) \* var\(--u\)\);/.exec(css);
  const [, indent] = /#request:not\(\[data-folded\], \.is-editing\) > :is\(#request-heading, \.lead\) \{ padding-left: calc\((\d+) \* var\(--u\)\); \}/.exec(css);
  assert.ok(Number(edge) + Number(indent) >= Number(at) + Number(wide), "the lantern is under the words");
  // with the settings open the plank grows and scrolls with the page, and only the row under the
  // board takes its height
  assert.ok(css.includes("body[data-view] main#desk:has(> .assistant .ns-settings[open]) { grid-template-rows: repeat(5, auto) 1fr; }"));
  assert.match(css, /\.assistant:has\(\.ns-settings\[open\]\) \{ grid-row: 1 \/ span 6; position: relative; top: auto; max-height: none; overflow: visible; \}/);
});

test("the sheet's slips: a torn edge stays above the words, and a pin has no box round it", () => {
  const css = read("board-world.css");
  // a taken slip's stub is drawn from its top, stub.png's own height in art pixels
  const depth = readFileSync(new URL("../assets/qb/stub.png", import.meta.url)).readUInt32BE(20);
  const rule = /#desk \.quest-tabs > li\[data-state="taken"\] \{([^}]*)\}/.exec(css)[1];
  const [, drawn] = /stub\.png"\) 0 0 \/ calc\(\d+ \* var\(--u\)\) calc\((\d+) \* var\(--u\)\) repeat-x/.exec(rule);
  const [, top] = /padding: calc\((\d+) \* var\(--u\)\)/.exec(rule);
  assert.equal(Number(drawn), depth, "the stub is not drawn at its own size");
  assert.ok(Number(top) > depth, `the words start at ${top} art pixels, inside the ${depth} of the tear`);
  // skin.css gives its square pins a box; the board's drawn pins take it off
  assert.match(css, /#desk \.qb-pin, #desk \.request-summary::before, #desk \.request-summary::after \{[^}]*box-shadow: none;/);
});

test("Agreement: the issuer's address wraps in its own column and never runs back over the heading", () => {
  // skin.css keeps the line whole, which fits the short local address and not the published one
  // (arbiter.guildstreet.site): beside the heading, the board lets it wrap
  const css = read("board-world.css");
  const beside = css.slice(css.indexOf("@media (min-width: 641px)"), css.indexOf("/* stacked, the three lines keep apart"));
  assert.match(beside, /#desk \.result \.result-head > \.result-id \{ margin: 0; white-space: normal;/);
  assert.match(read("skin.css"), /\.result-id \{[^}]*overflow-wrap: anywhere;/);
});

test("Edit: the form opens on the sheet's own parchment, in ink, not cream on a white panel", () => {
  const css = read("board-world.css");
  // one parchment over skin.css's white panel (the selector is the stronger of the two)
  const sheet = /body\[data-view\] #desk\[data-started\] \.request-panel\.is-editing \{([^}]*)\}/.exec(css)[1];
  assert.match(sheet, /border-image: url\("assets\/qb\/parch-fresh\.png"\)/);
  assert.ok(css.includes("#desk[data-started] #request.is-editing > #request-heading,\n#desk[data-started] #request.is-editing .field > label { color: var(--qb-ink); }"));
  // painted whole while open, and then it is the panel, not the line at its head, that is framed
  assert.ok(read("js/board-grid.js").includes(".request-panel:not(.is-editing) > .request-summary, .request-panel.is-editing,"));
});

test("step notes too narrow for \"5 Agreement\" set the number over the name", () => {
  const css = read("board-world.css");
  assert.ok(css.includes("body[data-view] .step-list li { container-type: inline-size; }"));
  const narrow = /@media \(min-width: 641px\) \{\s*@container \(max-width: 143px\) \{([\s\S]*?)\n  \}/.exec(css)[1];
  assert.match(narrow, /grid-template-columns: minmax\(0, 1fr\)/);
  // skin.css puts the name and its line in the second column: both come to the only one
  assert.match(narrow, /:is\(\.step-name, \.step-summary\) \{ grid-column: 1; \}/);
  // a phone's current note does the same when it is narrower than its number and name side by side
  assert.match(css, /@media \(max-width: 640px\) \{\s*@container \(max-width: 103px\) \{/);
});

test("a step note's focus ring goes round it, light against the dark oak", () => {
  assert.ok(read("board-world.css").includes("#desk #board-steps .step-link:focus-visible { outline: 3px solid var(--qb-flame); outline-offset: 2px; box-shadow: none; }"));
});

test("seven buildings on the narrowest phone: each state word keeps to its own slab", () => {
  const css = read("board-world.css");
  const narrow = css.slice(css.indexOf("@media (max-width: 340px) {\n  body[data-view] .cast { --more: 1.5; }"));
  assert.match(narrow, /\.cast:has\(> :nth-child\(7\)\) \{ --more: 1\.25; \}\s*body\[data-view\] \.cast:has\(> :nth-child\(7\)\) \.cast-state \{ font-size: \.625rem; letter-spacing: -\.01em; \}/);
});
