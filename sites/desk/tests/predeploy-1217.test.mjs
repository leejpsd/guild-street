// The desk's fixes after the pre-deploy QA of 12/17 (qa/predeploy-1217/report.md) and the full
// blind design review (3 to 5). What these check, in Node:
// - D1: which street a window gets (scale.js modeFor()): the wide street only where the whole of
//   it fits across; the windows QA found cut (900 to 1180 CSS px at 100%) get the tall street at
//   the art pixel they had, the board, the guildmaster and "Ask the guildmaster" in the first
//   screen; the nine measured screens and the video's 1536x864@1.25 keep their n and placement;
//   a wide window too short for the whole street gets a taller picture, never a cut one;
// - N9: the street's Tab order is the screen's, rows top to bottom, each left to right (order.js);
// - N8: Enter pins the job, Shift+Enter is a new line, an input method's Enter is its own;
// - the shop preview shows only what the visitor wrote: no location from the time zone, no
//   key from Eddy's house for a shop with no kind of work yet;
// - D2, D7, N4, D3: the recorded run's honest sentence in the phone's bar, focus kept on Next
//   step with a live line, the settle team's recorded dates said once, the live answers placed;
// - D4, N2, N5: the colours and the cut, in the stylesheets.
// The browser measurements are in qa/predeploy-1217/fixes/.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, PAGE_HTML } from "./site_harness.mjs";
import { chooseScale, keepBox, boardBox, signBox, modeFor, MARGIN, MIN_K, SIGN_MARGIN, WIDE_FROM } from "../street/scale.js";
import { readingOrder } from "../street/order.js";
import { layoutFor } from "../street/layout.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";
import { ShopData } from "../js/shop-data.js";
import { ShopPreview } from "../js/shop-preview.js";
import { MEMBER_STYLES } from "../js/member-template.js";

const { RecordedRun } = await import("../js/recorded-run.js");
const { SettleStep } = await import("../js/settle-step.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const $ = (selector) => document.querySelector(selector);

// ------------------------------------------------------------------ D1: which street, at what scale
const SHOPS = StreetPanel.shops(MEMBERS);
const LAYOUT = { wide: layoutFor("wide", SHOPS), tall: layoutFor("tall", SHOPS) };
const KEEP = { wide: keepBox(LAYOUT.wide), tall: keepBox(LAYOUT.tall) };
const HEAD = { wide: boardBox(LAYOUT.wide), tall: boardBox(LAYOUT.tall) };
const SIGN = { wide: signBox(LAYOUT.wide), tall: signBox(LAYOUT.tall) };
/** The street a window gets, as street.js sizeFor() asks for it. */
function streetFor(vw, vh, dpr) {
  const mode = vw >= WIDE_FROM ? modeFor({ vw, vh, dpr, core: LAYOUT.wide.core, focus: LAYOUT.wide.focus, keep: KEEP.wide, sign: SIGN.wide }) : "tall";
  const L = LAYOUT[mode];
  return chooseScale({ vw, vh, dpr, mode, core: L.core, focus: L.focus, top: L.top, keep: KEEP[mode], head: HEAD[mode], sign: SIGN[mode] });
}
/** A box in art pixels from the camera's origin, in the window's CSS pixels. */
const onScreen = (z, box) => box.map((v, i) => (z.cam[i % 2] + v) * z.k);

test("D1: a window too narrow for the whole wide street gets the tall street, its board in the first screen", () => {
  // QA's windows, at 100%: the wide street kept n 2 there and lost the board's left and "Open a shop"
  for (const [vw, vh] of [[900, 800], [960, 700], [1000, 800], [1024, 768], [1100, 800], [1180, 820], [1271, 800]]) {
    const z = streetFor(vw, vh, 1);
    assert.equal(z.mode, "tall", `${vw}x${vh}`);
    // the art pixel it had (2 CSS px), so the board view, which takes it, is drawn as before
    assert.equal(z.n, 2, `${vw}x${vh}`);
    assert.ok(z.fits && z.across && z.first, `${vw}x${vh}: ${JSON.stringify(z)}`);
    const [x0, y0, x1, y1] = onScreen(z, HEAD.tall);
    assert.ok(x0 >= 0 && x1 <= vw && y0 >= z.skyCss && y1 <= vh, `${vw}x${vh}: the board at ${[x0, y0, x1, y1]}`);
    // the whole street is across the window; the rest of it is a scroll down
    const [k0, , k1] = onScreen(z, KEEP.tall);
    assert.ok(k0 >= 0 && k1 <= vw);
  }
  // from 1278 CSS px at 100% the whole wide street fits across (639 art pixels at 2 CSS px: the
  // keep box, its margin on the left, and on the right the board "Open a shop", R3 of the recheck;
  // it was 1272, where that board was 2px off the window)
  assert.equal(streetFor(1278, 800, 1).mode, "wide");
  assert.equal(streetFor(1277, 800, 1).mode, "tall");
  assert.equal(SIGN.wide[1] + SIGN_MARGIN - KEEP.wide[0] + MARGIN.wide.x, 639);
  // a 900 px window at 150% (1350 device px) is tall too, at the same 2 CSS px; below 900, a phone's street as before
  assert.equal(streetFor(910, 700, 1.5).mode, "tall");
  assert.equal(streetFor(910, 700, 1.5).k, 2);
  assert.equal(modeFor({ vw: 899, vh: 800, dpr: 1, core: LAYOUT.wide.core, keep: KEEP.wide }), "tall");
  // a short window of that width: the board's top in view, the rest of it a scroll down, at the same art pixel
  const short = streetFor(1000, 600, 1);
  assert.equal(short.n, 2);
  assert.equal(short.first, false);
  assert.ok(MIN_K.wide * 1 <= short.k);
});

test("D1: the windows that fitted keep the wide street, their n and their placement; the video's frame is unchanged", () => {
  // [w, h, dpr, n]: QA's windows that were whole, the nine measured screens and the video's
  for (const [vw, vh, dpr, n] of [[1280, 800, 1, 2], [1152, 648, 1.25, 2], [1366, 768, 1.25, 2], [1180, 820, 2, 3], [1092, 614, 1.25, 2],
    [1440, 900, 1, 2], [1440, 900, 2, 4], [1366, 768, 1, 2], [1536, 864, 1.25, 3], [1920, 1080, 1, 3], [2560, 1440, 1, 4]]) {
    const z = streetFor(vw, vh, dpr);
    assert.equal(z.mode, "wide", `${vw}x${vh}@${dpr}`);
    assert.equal(z.n, n, `${vw}x${vh}@${dpr}`);
    assert.ok(z.fits && z.first, `${vw}x${vh}@${dpr}`);
    const [x0, y0, x1, y1] = onScreen(z, KEEP.wide);
    assert.ok(x0 >= 0 && x1 <= vw && y0 >= 0 && y1 <= vh, `${vw}x${vh}@${dpr}: the street at ${[x0, y0, x1, y1]}`);
  }
  // the video's 1536x864@1.25: the same scale and the same camera as before the fix
  const video = streetFor(1536, 864, 1.25);
  assert.deepEqual([video.n, video.cam, video.W, video.H], [3, [353, 205], 641, 361]);
  // phones as before
  for (const [vw, vh, dpr] of [[390, 844, 3], [360, 800, 3]]) {
    const z = streetFor(vw, vh, dpr);
    assert.deepEqual([z.mode, z.n, z.cam[1]], ["tall", 4, 348]);
  }
});

test("D1: a wide window too short for the whole street draws a taller picture, the board in the first screen", () => {
  for (const [vw, vh, dpr] of [[1366, 657, 1], [1440, 700, 1], [1092, 530, 1.25]]) {
    const z = streetFor(vw, vh, dpr);
    assert.equal(z.mode, "wide");
    assert.equal(z.fits, false, "it does not fit down");
    assert.ok(z.across && z.first, `${vw}x${vh}@${dpr}`);
    // the street's foot is inside the picture, with its margin: a scroll down, never cut off
    assert.ok(z.cam[1] + KEEP.wide[3] + MARGIN.wide.bottom <= z.H, `${vw}x${vh}@${dpr}`);
    assert.ok(z.cam[1] + KEEP.wide[1] >= MARGIN.wide.top);
    assert.ok(z.H * z.k >= vh);
  }
});

// ------------------------------------------------------------------ N9: Tab follows the screen
test("N9: boxes are read in rows from the top, each row left to right", () => {
  // the wide board: the example note is left of the sheet and starts below the sheet's top
  assert.deepEqual(readingOrder([{ key: "sheet", top: 325, bottom: 580, left: 210 }, { key: "note", top: 360, bottom: 440, left: 70 }]), ["note", "sheet"]);
  // the tall board: the note hangs under the sheet
  assert.deepEqual(readingOrder([{ key: "sheet", top: 190, bottom: 430, left: 308 }, { key: "note", top: 476, bottom: 555, left: 308 }]), ["sheet", "note"]);
  // the wide street at 1440 (the signs' boards as measured): no two overlap down, so top to bottom
  // ("Open a shop" before Eddy's sign, which hangs lower; it was always last)
  const signs = [
    { key: "jp", top: 748, bottom: 810, left: 526 }, { key: "lot", top: 710, bottom: 742, left: 1152 },
    { key: "aiko", top: 644, bottom: 706, left: 1002 }, { key: "mina", top: 448, bottom: 512, left: 718 },
    { key: "arbiter", top: 360, bottom: 410, left: 1002 }, { key: "tomas", top: 274, bottom: 336, left: 574 },
  ];
  assert.deepEqual(readingOrder(signs), ["tomas", "arbiter", "mina", "aiko", "lot", "jp"]);
  // side by side: left first, whichever is a pixel higher
  assert.deepEqual(readingOrder([{ key: "b", top: 100, bottom: 160, left: 600 }, { key: "a", top: 104, bottom: 150, left: 100 }, { key: "c", top: 170, bottom: 200, left: 0 }]), ["a", "b", "c"]);
  // the street moves the elements (street.js orderTabs()), the lot's tag and card after its sign
  const street = read("../street/street.js");
  assert.ok(street.includes("import { readingOrder } from './order.js';"));
  assert.ok(street.includes("if (h === 'lot') signs.lot.after(...['#lot-tip', '#lot-go', '#lot-card'].map((q) => $(q, over)).filter(Boolean));"));
  assert.ok(street.includes("if (first === 'note' && !noteFirst) boardBtn.before(notes.example);"));
});

// ------------------------------------------------------------------ N8: Enter pins the job
test("N8: Enter pins the job from the sheet and from the panel; Shift+Enter is a new line; an input method keeps its Enter", () => {
  const started = [];
  const panel = new StreetPanel({ example: "A landing page.", hooks: { start: (text, mode) => started.push([text, mode]) } });
  panel.setDecision({ mode: "live", model: "a model" });
  const press = (selector, extra = {}) => {
    let prevented = false;
    $(selector).dispatch("keydown", { key: "Enter", currentTarget: $(selector), preventDefault: () => { prevented = true; }, ...extra });
    return prevented;
  };
  $("#sheet-job").value = "A logo for my bakery";
  assert.equal(press("#sheet-job", { shiftKey: true }), false, "Shift+Enter is a new line");
  assert.equal(press("#sheet-job", { isComposing: true }), false, "an input method's Enter");
  assert.equal(press("#sheet-job", { keyCode: 229 }), false, "an input method's Enter, by its key code");
  assert.equal(started.length, 0);
  assert.equal(press("#sheet-job"), true, "Enter did not pin the job");
  assert.deepEqual(started.at(-1), ["A logo for my bakery", "live"]);
  // an empty sheet: the hint, as "Pin it" gives it
  $("#sheet-job").value = "";
  assert.equal(press("#sheet-job"), true);
  assert.equal(started.length, 1);
  assert.equal($("#sheet-job").getAttribute("aria-invalid"), "true");
  // the panel's field
  panel.open($("#note-example"));
  $("#job").value = "A site in Korean";
  assert.equal(press("#job", { shiftKey: true }), false);
  assert.equal(press("#job"), true);
  assert.deepEqual(started.at(-1), ["A site in Korean", "live"]);
  // locked (recorded run): Enter pins the recorded request; Shift+Enter would type, so it is stopped and the line says why
  // (closing the panel carried its words to the sheet: empty both, as a fresh visit has them)
  $("#sheet-job").value = "";
  $("#job").value = "";
  panel.setDecision({ mode: "recorded", model: "" }, "A landing page.");
  assert.equal($("#sheet-job").readOnly, true);
  assert.equal(press("#sheet-job", { shiftKey: true }), true);
  assert.equal($("#sheet-note").dataset.flag, "on");
  const before = started.length;
  assert.equal(press("#sheet-job"), true);
  assert.equal(started.length, before + 1);
  assert.deepEqual(started.at(-1), ["A landing page.", "recorded"]);
  // with Ctrl or Cmd the browser keeps the key
  assert.equal(press("#sheet-job", { metaKey: true }), false);
});

// ------------------------------------------------------------------ the shop preview: only what the visitor wrote
test("the shop preview shows only what the visitor wrote: no city from the time zone, no key from Eddy's house", () => {
  // the browser's time zone gives no location any more
  const form = ShopData.defaults({ timeZone: "Asia/Seoul", languages: ["ko-KR", "en-US"] });
  assert.equal(form.location, "");
  assert.equal(form.timezone, "Asia/Seoul");
  const empty = ShopPreview.profileHtml(ShopData.toData(form, "myshop"), "2026-12-17");
  assert.doesNotMatch(empty, /Seoul ·|>Seoul</);
  assert.ok(empty.includes('<span class="ph">Your location</span>'));
  // no kind of work yet: an empty frame where the trade sign hangs, never the template's key
  assert.ok(empty.includes('<main class="member-page" data-trade="none"'));
  assert.match(ShopPreview.EXTRA_CSS, /\.member-page\[data-trade="none"\] \.sign-trade \{ background: none; border: var\(--px\) dashed #b9ab95; \}/);
  // pre-deploy QA 12/22, F4: the template hides a shop's trade until the quote form names it, and
  // the preview has no quote form, so it shows the frame and the pictures itself; F5: the page
  // opens on the street, with no wall above it
  assert.match(MEMBER_STYLES, /--trade-display: none;/);
  assert.ok(ShopPreview.EXTRA_CSS.includes(".member-page[data-trade] { --trade-display: block; }"));
  assert.doesNotMatch(ShopPreview.EXTRA_CSS, /\.member-page \{[^}]*padding/);
  // "Your name" on the sign: 4.5:1 or more on every colour of the oak it is painted on
  const nameInk = /h1 \.ph \{[^}]*?[ ;]color: (#[0-9a-f]{6});/.exec(ShopPreview.EXTRA_CSS)[1];
  const light = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const oak of ["#8a5430", "#7f4a26", "#74431f", "#5e3218"]) {
    assert.ok((light(nameInk) + 0.05) / (light(oak) + 0.05) >= 4.5, oak);
  }
  // a kind chosen: the trade the member template gives that kind
  for (const [kind, trade] of [["design", "compass"], ["logo", "compass"], ["illustration", "compass"], ["frontend", "mallet"], ["backend", "mallet"], ["copy", "quill"], ["translation", "quill"]]) {
    const data = ShopData.toData({ ...form, works: [{ kind, small: "", standard: "", large: "" }] }, "myshop");
    assert.equal(ShopPreview.tradeOf(data), trade, kind);
    assert.ok(ShopPreview.profileHtml(data, "2026-12-17").includes(`data-trade="${trade}"`), kind);
    assert.ok(ShopPreview.EXTRA_CSS.includes(`.member-page[data-trade="${trade}"] { --house-trade: var(--art-street-emblem-${trade}); }`));
    assert.ok(MEMBER_STYLES.includes(`--art-street-emblem-${trade}: url(`), trade);
  }
  // every kind the shared table has is one of those
  for (const kind of ShopData.KINDS.map((entry) => entry.id)) assert.ok(ShopPreview.TRADES[kind], kind);
  // what the visitor wrote shows
  const typed = ShopPreview.profileHtml(ShopData.toData({ ...form, location: "Busan" }, "myshop"), "2026-12-17");
  assert.ok(typed.includes("Busan · "));
  // the field is the visitor's own, under the headline, not under "Filled in for you"
  const view = PAGE_HTML.slice(PAGE_HTML.indexOf('<main id="shop-view"'));
  assert.ok(view.indexOf('for="f-location"') < view.indexOf('id="filled-in"'));
  assert.ok(view.indexOf('for="f-location"') > view.indexOf('for="shop-headline"'));
  assert.ok(!PAGE_HTML.includes("From this browser's time zone"));
});

// ------------------------------------------------------------------ D2, D7: the recorded run's band
test("D2: the honest sentence leads the band's actions, which a phone fixes at its foot at every step", () => {
  const band = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="replay"'), PAGE_HTML.indexOf("</section>", PAGE_HTML.indexOf('<section id="replay"')));
  const actions = band.slice(band.indexOf('<div class="replay-actions">'));
  assert.ok(actions.indexOf('id="replay-what"') > 0 && actions.indexOf('id="replay-what"') < actions.indexOf('id="replay-next"'));
  const skin = strip(read("../skin.css"));
  const phone = skin.slice(skin.indexOf("@media (max-width: 759px) {\n  #replay .replay-actions {"));
  assert.match(phone.slice(0, phone.indexOf("\n}\n")), /#replay \.replay-actions \.replay-what \{ flex-basis: 100%; order: -2;/);
  // on a wider window the actions are the band's own grid cells: the sentence keeps its row
  assert.match(skin, /\.replay\.is-folded \.replay-actions \{ display: contents; \}/);
  assert.match(strip(read("../board-world.css")), /#desk \.replay\.is-folded \.replay-what \{ grid-column: 1 \/ 4; grid-row: 2;/);
});

test("D7: after Next step focus stays on Next step, and a live line says what the step showed", () => {
  const before = globalThis.window;
  globalThis.window = undefined;
  const next = $("#replay-next");
  next.hidden = false;
  next.focused = false;
  $("#scope-heading").textContent = "1. Scope";
  $("#scope-heading").focused = false;
  $("#settle-heading").textContent = "4. Settle the terms";
  let revealed = 0;
  const run = Object.create(RecordedRun.prototype);
  run.page = { currentStep: () => "scope", stepSummary: (id) => (id === "scope" ? "4 packages" : ""), revealSteps: () => { revealed += 1; return false; } };
  try {
    run.keepFocus({ id: "split" });
    assert.equal(next.focused, true, "focus is not on Next step");
    assert.equal($("#scope-heading").focused, false);
    assert.equal($("#replay-said").textContent, "Shown: 1. Scope, 4 packages.");
    assert.equal(revealed, 1, "with nothing placed, the step tabs are kept in view");
    next.focused = false;
    run.page.currentStep = () => "settle";
    run.keepFocus({ id: "choose" });
    assert.equal(next.focused, true);
    assert.equal($("#replay-said").textContent, "Shown: 4. Settle the terms.");
    run.keepFocus({ id: "terms" });
    assert.equal($("#replay-said").textContent, "Filled in the private terms the client gave in the recording.");
    // Settle and the end: the settle step moves focus to Tally House's answer, as before
    next.focused = false;
    run.keepFocus({ id: "settle" });
    assert.equal(next.focused, false);
  } finally {
    globalThis.window = before;
    next.hidden = true;
  }
  assert.ok(PAGE_HTML.includes('<p id="replay-said" class="visually-hidden" aria-live="polite"></p>'));
  // no step moves focus on its own any more (the scope heading, Ask, Settle terms)
  assert.doesNotMatch(read("../js/recorded-run.js"), /RecordedRun\.focus\(/);
});

// ------------------------------------------------------------------ N4: the settle team's dates
test("N4: in a recorded run the settle step's team says once that its dates are the recording's", () => {
  const option = {
    id: "team-1", labels: [], price: "$4,140", finish: { day: "Tue, Jan 5, 2027" }, meetsDeadline: true, daysPastDeadline: 0, members: 1, notCovered: [],
    work: [{ package: "Landing page design", member: "Mina Park", price: "$1,400", rush: null, start: { day: "Thu, Dec 10, 2026" }, finish: { day: "Wed, Dec 16, 2026" }, waitsFor: [] }],
    conditions: [],
  };
  const step = Object.create(SettleStep.prototype);
  step.page = { round: null, replay: { recordedOn: "2026-12-10" } };
  step.renderTeam(option);
  assert.equal($("#settle-team-price").textContent, "$4,140 quoted, done Tue, Jan 5, 2027");
  assert.equal($("#settle-team-recorded").textContent, "Dates as recorded, counted from Thu, Dec 10, 2026.");
  assert.equal($("#settle-team-recorded").hidden, false);
  step.page.replay = null;
  step.renderTeam(option);
  assert.equal($("#settle-team-recorded").hidden, true);
  assert.equal($("#settle-team-recorded").textContent, "");
});

// ------------------------------------------------------------------ D3: the live answers in view
test("D3: Ask puts the answers at the top of the window, with 2. Members right above them", () => {
  const before = globalThis.window;
  const answers = $("#answers-heading"), members = $("#members-heading");
  const boxes = [answers.getBoundingClientRect, members.getBoundingClientRect, answers.getClientRects];
  const scrolls = [];
  answers.getBoundingClientRect = () => ({ top: 640, bottom: 670, left: 0, right: 800, width: 800, height: 30 });
  answers.getClientRects = () => [1];
  members.getBoundingClientRect = () => ({ top: 560, bottom: 600, left: 0, right: 800, width: 800, height: 40 });
  globalThis.window = { scrollY: 900, innerHeight: 691, scrollTo: (options) => scrolls.push(options), getComputedStyle: () => ({ position: "static" }), matchMedia: () => ({ matches: true }) };
  try {
    const page = Object.create(App.prototype);
    assert.equal(page.revealAnswers(), true);
    assert.deepEqual(scrolls.pop(), { top: 900 + 560 - App.TABS_GAP, left: 0, behavior: "instant" });
    // the heading far below the step's heading: the answers' own heading goes to the top
    members.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 0, right: 800, width: 800, height: 40 });
    page.revealAnswers();
    assert.equal(scrolls.pop().top, 900 + 640 - App.TABS_GAP);
  } finally {
    globalThis.window = before;
    [answers.getBoundingClientRect, members.getBoundingClientRect, answers.getClientRects] = boxes;
  }
  const board = read("../js/board.js");
  const ask = board.slice(board.indexOf("  onAskClick() {"), board.indexOf("  revealAnswers() {"));
  assert.ok(ask.includes('const placed = this.revealAnswers();\n    document.querySelector("#answers-heading").focus(placed ? {preventScroll: true} : undefined);'));
});

// ------------------------------------------------------------------ D4, N2, N5: colours and the cut
test("D4, N2, N5: Remove in the sheet's ink, Found and Reading not red, no clipped word at the cut", () => {
  const css = strip(read("../board-world.css"));
  assert.match(css, /body\[data-view\] #desk :is\(\.result, \.send-strip, \.package-form, \.team-summary, \.private-box, #add-member\) \.step-back \{ color: var\(--qb-ink\); \}/);
  assert.match(css, /#desk #add-member \.field-message:not\(\[data-kind\]\) \{ color: var\(--qb-ink\); \}/);
  assert.equal(read("../js/add-member.js").includes('remove.className = "step-back";'), true);
  // the cut (redrawn 12/23, video-path.test.mjs): no picture of a word with its tops missing
  assert.ok(!css.includes("chiro-word-low.png") && !css.includes("chiro-word-top.png") && !css.includes('chiro-word.png"'));
});
