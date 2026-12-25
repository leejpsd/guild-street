// The desk's fixes after the pre-deploy QA recheck of 12/17 (qa/predeploy-1217/recheck.md, R1 and
// R3 to R6). What Node can check: R3's and R4 to R6's behaviour, and that R1's measuring is done in
// one pass. R1 itself is a layout: qa/predeploy-1217/r1/resize.mjs checks it in a browser, over every
// resize path the QA found, and r1/sweep.mjs checks every sign over widths and zooms.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PAGE_HTML } from "./site_harness.mjs";
import { chooseScale, keepBox, boardBox, signBox, modeFor, LOT_SIGN_W, SIGN_MARGIN, WIDE_FROM } from "../street/scale.js";
import { layoutFor } from "../street/layout.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";

const { RecordedRun } = await import("../js/recorded-run.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const $ = (selector) => document.querySelector(selector);

// ------------------------------------------------------------------ R1: the sheet after a resize
test("R1: the sheet's question, its line and \"Pin it\" are cleared together before any is measured", () => {
  const street = read("../street/street.js");
  assert.ok(street.includes("fitGrids([...$$('.q, .sheet-note, .yours-asked, .example', boardBtn), $('.pin-it', boardBtn)]);"));
  const fit = street.slice(street.indexOf("function fitGrids("), street.indexOf("// grid: a CSS length from whole art pixels, and"));
  assert.ok(fit.indexOf("el.style.minWidth = ''") < fit.indexOf("getComputedStyle(el)"), "cleared first, then measured");
  assert.ok(fit.indexOf("getComputedStyle(el)") < fit.indexOf("ceilCss("), "all measured, then all set");
  // and the signs: a board's plate is not measured inside the board's size from the last window
  const signs = street.slice(street.indexOf("const signSizes = (z) =>"), street.indexOf("const noTreesFor"));
  assert.ok(signs.indexOf("b.style.minWidth = ''") > 0 && signs.indexOf("b.style.minWidth = ''") < signs.indexOf("fitGrid(dom, z)"));
});

// ------------------------------------------------------------------ R3: "Open a shop" whole
const SHOPS = StreetPanel.shops(MEMBERS);
const LAYOUT = { wide: layoutFor("wide", SHOPS), tall: layoutFor("tall", SHOPS) };
// the boxes are read off the layouts' sprites: once
const BOXES = Object.fromEntries(Object.entries(LAYOUT).map(([mode, L]) => [mode, { keep: keepBox(L), head: boardBox(L), sign: signBox(L) }]));
/** The street a window gets, as street.js sizeFor() asks for it. */
function streetFor(vw, vh, dpr) {
  const of = (mode) => ({ vw, vh, dpr, mode, core: LAYOUT[mode].core, focus: LAYOUT[mode].focus, top: LAYOUT[mode].top, ...BOXES[mode] });
  return chooseScale(of(vw >= WIDE_FROM ? modeFor(of("wide")) : "tall"));
}

test("R3: the board \"Open a shop\" is whole inside every window that gets the wide street", () => {
  const sign = signBox(LAYOUT.wide);
  assert.equal(sign[1] - sign[0], LOT_SIGN_W);
  // the board hangs further right than the keep box, which holds only its stake
  assert.ok(sign[1] > keepBox(LAYOUT.wide)[2]);
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    for (let vw = WIDE_FROM; vw <= 2600; vw += 1) {
      for (const vh of [700, 800, 1080]) {
        const z = streetFor(vw, vh, dpr);
        if (z.mode !== "wide") continue;
        const left = (z.cam[0] + sign[0]) * z.k, right = (z.cam[0] + sign[1] + SIGN_MARGIN) * z.k;
        assert.ok(left >= 0 && right <= vw + 1e-6, `${vw}x${vh}@${dpr}: the board at ${left}..${right}`);
      }
    }
  }
  // at 100% the wide street now starts at 1278 CSS px (1272 cut 2px off the board); 1280 keeps it
  assert.equal(streetFor(1277, 800, 1).mode, "tall");
  assert.equal(streetFor(1278, 800, 1).mode, "wide");
  assert.equal(streetFor(1280, 800, 1).mode, "wide");
  assert.equal(streetFor(1536, 864, 1.25).mode, "wide");
});

// ------------------------------------------------------------------ R4: the phone's bar's room
test("R4: a bar not laid out yet gives no room of 0: the stylesheet's own room holds until it is measured", () => {
  const before = { window: globalThis.window, root: document.documentElement };
  const set = new Map();
  const bar = { height: 0, getBoundingClientRect() { return { height: this.height }; } };
  document.provide("#replay .replay-actions", [bar]);
  document.documentElement = { style: { setProperty: (k, v) => set.set(k, v), removeProperty: (k) => set.delete(k) } };
  globalThis.window = { getComputedStyle: () => ({ position: "fixed" }) };
  try {
    RecordedRun.measureBar();
    assert.equal(set.has("--replay-bar-h"), false);
    bar.height = 154.2;
    RecordedRun.measureBar();
    assert.equal(set.get("--replay-bar-h"), "155px");
    bar.height = 0;
    RecordedRun.measureBar();
    assert.equal(set.has("--replay-bar-h"), false);
  } finally {
    globalThis.window = before.window;
    document.documentElement = before.root;
    document.provided.delete("#replay .replay-actions");
  }
  // and the bar is watched, so it is measured when the board's view comes up
  assert.ok(read("../js/recorded-run.js").includes("RecordedRun.watchBar();"));
  assert.ok(strip(read("../skin.css")).includes("padding-bottom: calc(var(--replay-bar-h, 150px) + 16px)"));
});

// ------------------------------------------------------------------ R5: the sentence at the agreement
test("R5: the recorded run's honest sentence is under the agreement's title too, shown on a phone only", () => {
  const view = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="settle-result"'));
  assert.ok(view.indexOf('id="result-recorded"') > view.indexOf('id="settle-result-title"'));
  assert.ok(view.indexOf('id="result-recorded"') < view.indexOf('id="settle-result-body"'));
  const skin = strip(read("../skin.css"));
  assert.match(skin, /\.result-recorded \{ display: none;/);
  assert.match(skin, /@media \(max-width: 759px\) \{\n  body\[data-view="board"\]:has\(#replay:not\(\[hidden\]\)\) \.result-recorded \{ display: block; \}\n\}/);
  const howText = RecordedRun.howText;
  RecordedRun.howText = () => "";
  const run = Object.create(RecordedRun.prototype);
  run.recording = { recordedOn: "2026-12-10" };
  run.started = true;
  run.message = "";
  run.page = { agreementOutcome: "deal" };
  run.nextStep = () => ({ id: "done", label: "" });
  run.renderTermsNote = () => {};
  try {
    run.render();
    assert.equal($("#result-recorded").textContent, RecordedRun.whatText(run.recording, "deal"));
  } finally {
    RecordedRun.howText = howText;
    $("#replay").hidden = true;
  }
});

// ------------------------------------------------------------------ R6: the live line at the end
test("R6: after Settle the run's live line is emptied, not left with the step before", () => {
  const run = Object.create(RecordedRun.prototype);
  for (const id of ["settle", "done"]) {
    $("#replay-said").textContent = "Filled in the private terms the client gave in the recording.";
    run.keepFocus({ id });
    assert.equal($("#replay-said").textContent, "", id);
  }
});
