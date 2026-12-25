// Guild Street's first screen on the desk (design/v2/first/street.js, ported in D2): the
// street, its notice board, and the visitor's sheet on it, which unfolds in their hand.
//
// Ported as designed: the picture (world.js, layout.js, folk.js, pix.js are the design's
// files, unchanged) and its small life. Changed for the desk:
// - the shops, their address boards and Tally House's link come from the desk's generated
//   files (js/directory-data.js and js/arbiter-config.js), so local and production builds
//   point at the right sites;
// - Tally House's sign reads "Tally House · splits the difference" (v3, A4);
// - T28, part B: the empty lot (lot.js) is a place to build. The changes for it are
//   design/t28/street/engine.patch, marked "T28" (world.js: the pine shingle roof, the lot's
//   stakes gone once your house stands; here: the lot's hooks), plus one more, marked "T28":
//   paintAhead(), the picture with your house in it painted while the colour still covers the
//   street, so the house joins the street at the end of the build without a pause;
// - the sheet's state and words are js/street-panel.js; this file gives it the motion;
// - --px is set on the street, not on the page's root, so the board's skin is untouched;
// - the street sleeps while the board is shown, and is drawn again when it comes back;
// - blind review 12/15: the birds fly under the title, never across it (birdBand()), and the
//   title fades while the lot's camera moves in (street.css, .stage.is-building).
// - pixel scale (design/quest-board plan, phase 1, "every pixel the same size"), marked "grid":
//   the scale comes from scale.js, the street's one source of it: one art pixel is n device
//   pixels, n whole; the canvases' buffers are the picture times n and are shown at exactly that
//   many device pixels (never scaled by the browser, street.css: pixelated); --px is the same art
//   pixel in CSS pixels; the HTML on the picture sits on whole art pixels and the boxes sized by
//   their words grow to whole art pixels (fitGrid()); what moves is drawn at whole art pixels. A
//   window with room to spare gets more street, painted, not a stretched picture.
//
// - phase 2-3 of the design plan (design/quest-board/p2street/README.md), marked "phase 2" and
//   "phase 3": the signs hang on the houses (a shop's board and brass address plate from an iron
//   bracket on its corner post, Tally House's name cut in its frieze, the lot's board on a stake),
//   each house is a link for a pointer, and the board is the guild's quest board, full of paper,
//   with one note that has words: the example request. The guildmaster's speech bubble went. Paper
//   never turns or scales: whole art pixels at a time.
//
// What moves, and why:
//   - The street lives: a few people pass, chimneys smoke, now and then birds cross the sky, the
//     clock on Tally House shows the visitor's own time. None of it acts out a request; the board
//     is where the visitor acts, and the real run happens on the board.
//   - The guildmaster beside the board blinks, his lantern flickers, and until the visitor first
//     writes on the sheet he raises a hand every few seconds.
//   - p42: one note, one question. The sheet unfolds where it hangs, over the planks and the example
//     note beside it, when the visitor uses it; the example writes itself on it, line by line; left
//     empty it folds back (opening(), closing(), writing()). A panel used to drop from the top with
//     the same question and a second "Pin it" beside the sheet's own.
// Under prefers-reduced-motion nothing moves: one still picture, and the sheet is unfolded at once.
// Canvas 2D and the Web Animations API only.
//
// - first screen 2 (design/quest-board/p2street2/README.md), marked "p2street2": the visitor's sheet
//   is a form on the board ("Pin it" nails it, four frames, then the run starts); the signs' words
//   are pixel letters on the art grid (letters.js: names, addresses, Tally House's frieze, the lot's
//   board), each sign naming itself in aria-label; the board's lantern flickers (two frames) and one
//   old sheet's corner lifts an art pixel now and then. Nothing turns or scales; all of it stops
//   under reduced motion.

import { paintMarket, wakeOf, smoothPath, COLORS } from './world.js';
import { layoutFor } from './layout.js';
import { person, footShadow, cat, bird, puff, pennant, guildmasterBig } from './folk.js';
import { at } from './pix.js';
import { chooseScale, keepBox, boardBox, signBox, modeFor, outgrown, WIDE_FROM, artToCss, snapCss, ceilCss } from './scale.js';   // grid; D1: boardBox, modeFor
import { letterCanvas, spell } from './letters.js';   // p2street2
import { readingOrder } from './order.js';   // N9
import { MARK, TIME, BACK, doorstep, camera } from './walk.js';   // p44
import { MEMBERS } from '../js/directory-data.js';
import { ARBITER_URL } from '../js/arbiter-config.js';
import { StreetPanel } from '../js/street-panel.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DATA = {
  members: StreetPanel.shops(MEMBERS),
  arbiter: ARBITER_URL,
};

const streetEl = $('#street');
const stage = $('#stage'), worldEl = $('#world'), over = $('#over'), sky = $('#sky');
const groundEl = $('#ground'), actorsEl = $('#actors');
const boardBtn = $('#pinboard');   // p2street2: #pinboard is the visitor's sheet, a form
const notes = { example: $('#note-example') };   // phase 3; p20: one note has words
const gmHit = $('#gm-hit'), tallyHit = $('#tally-hit');
const ask = $('#ask-gm');   // Stage 1: "Ask the guildmaster", placed by placeAsk()

// ------------------------------------------------------------ the signs (phase 2)
// A shop's sign is a link to its own site: an oak board with its trade picture (what the member
// sells: StreetPanel.kindOf()) and the name people call them by, and a brass plate with the site's
// whole address, hung from an iron bracket on the house (world.js wallBracket(), placed by
// place()). Tally House's name is cut in its frieze, slanted with the stone; the empty lot's board
// ("Open a shop", lot.js gives it its behaviour) is nailed to a stake. The house itself is a second
// way in for a pointer (house-hit, hidden from assistive tech: the sign is the control).
const EMBLEM = { studio: 'compass', build: 'mallet', words: 'quill', workshop: 'key' };
const KIND = Object.fromEntries(DATA.members.map((m) => [m.handle, m.kind]));
const ROLE = Object.fromEntries(MEMBERS.map((m) => [m.handle, ((m.roles || [])[0] || '').toLowerCase()]));
const span = (cls, text) => { const el = document.createElement('span'); el.className = cls; if (text) el.textContent = text; return el; };
function sign(entry) {
  const box = document.createElement('div');
  box.className = 'sign';
  box.dataset.handle = entry.handle;
  const plank = document.createElement('a');
  plank.href = entry.href;
  if (entry.handle === 'arbiter') {
    // "Tally House · splits the difference": the name on the building, what it does on the board
    box.classList.add('cut');
    plank.className = 'plank frieze';
    plank.append(span('who', entry.who.split(' · ')[0]));
    plank.setAttribute('aria-label', entry.who.split(' · ')[0]);   // p2street2: the letters are pixels
  } else if (entry.handle === 'lot') {
    plank.className = entry.className;
    plank.append(span('who', entry.who));
  } else {
    box.classList.add('hang');
    plank.className = 'plank oak';
    const pic = span('emblem');
    pic.dataset.emblem = EMBLEM[KIND[entry.handle]] || 'key';
    pic.setAttribute('aria-hidden', 'true');
    plank.append(pic, span('who', entry.who), span('dom', entry.dom));
    // its name, read out: the name and the address as they are on the sign, the trade the picture shows between
    plank.setAttribute('aria-label', ROLE[entry.handle] ? `${entry.who}, ${ROLE[entry.handle]}, ${entry.dom}` : `${entry.who}, ${entry.dom}`);
  }
  box.append(plank);
  return box;
}
const boards = StreetPanel.signs(MEMBERS, DATA.arbiter).map((entry) => sign(entry));
over.append(...boards);
tallyHit.href = DATA.arbiter;

// p2street2: a sign's words in pixel letters (letters.js), painted for the scale: a name in the sign
// writer's hand (cream on oak, or burnt into the lot's pine), an address engraved in brass, in the
// light hand on a wide screen and the sign writer's on a phone (its art pixel is smaller). Each word
// keeps its text in data-text, and the sign says them all in aria-label. A word with a letter the
// hands lack stays text. Tally House's frieze is lettered where its stone is known (place()).
function letterPlank(plank, z = R) {
  if (!plank || !z || plank.classList.contains('frieze')) return;
  const pine = plank.classList.contains('pine'), words = [];
  for (const el of plank.querySelectorAll(':scope > .who, :scope > .dom')) {
    const text = el.dataset.text ?? el.textContent.trim();
    el.dataset.text = text;
    words.push(text);
    const dom = el.classList.contains('dom');
    const c = letterCanvas(document, text, { hand: dom && z.mode === 'wide' ? 'plate' : 'sign', finish: pine ? 'pine' : dom ? 'brass' : 'oak', n: z.n, dpr: z.dpr });
    if (c) { el.replaceChildren(c); el.classList.add('is-lettered'); } else { el.textContent = text; el.classList.remove('is-lettered'); }
  }
  if (!plank.hasAttribute('aria-label') && words.some(Boolean)) plank.setAttribute('aria-label', words.filter(Boolean).join(', '));
}
const letterSigns = (z) => { for (const plank of $$('.sign .plank', over)) letterPlank(plank, z); };
// Tally House's name, cut along its frieze: the stone runs down one pixel in two, so each column of
// letters steps down with it (no slanted type)
function letterFrieze(el, f) {
  const plank = $('.plank', el), who = plank && $('.who', plank);
  if (!who || !R) return;
  const text = who.dataset.text ?? who.textContent.trim();
  who.dataset.text = text;
  const s = spell(text, 'plate');
  const pad = s ? Math.max(0, Math.floor((f.w - s.w) / 2)) : 0;
  const c = letterCanvas(document, text, { hand: 'plate', finish: 'stone', n: R.n, dpr: R.dpr, slant: f.slant, phase: pad, pad: [pad, 0] });
  if (c) { who.replaceChildren(c); who.classList.add('is-lettered'); } else { who.textContent = text; who.classList.remove('is-lettered'); }
  Object.assign(plank.style, c ? { width: artPx(+c.dataset.w), height: artPx(+c.dataset.h) } : { width: artPx(f.w), height: artPx(f.h) });
  plank.classList.toggle('is-slanted', !c);
}
const signs = Object.fromEntries($$('.sign', over).map((el) => [el.dataset.handle, el]));
const houseHits = Object.fromEntries(DATA.members.map((m) => {
  const a = document.createElement('a');
  a.className = 'house-hit';
  a.href = m.site;
  a.tabIndex = -1;
  a.setAttribute('aria-hidden', 'true');
  a.dataset.handle = m.handle;
  tallyHit.after(a);
  // the sign has the keyboard's focus: the whole house it leads to shows it too
  const plank = signs[m.handle]?.querySelector('.plank');
  plank?.addEventListener('focus', () => a.classList.toggle('is-focus', plank.matches(':focus-visible')));
  plank?.addEventListener('blur', () => a.classList.remove('is-focus'));
  return [m.handle, a];
}));

// ------------------------------------------------------------ a house wakes (p42)
// The pointer on a house or its sign, or the keyboard's focus on the sign, wakes the house: its lamps
// are lit and its door goes ajar, and a moment later it is awake (world.js wakeOf(): Mina and Aiko at
// the door, Tomás at his bench, the forge's fire at Eddy's with sparks from its chimney, every window
// of Tally House, its tally's two halves closed and its clock's hand once round). Left, it goes back
// the same way. Under reduced motion it is awake at once, and still.
const FORGE = DATA.members.find((m) => m.kind === 'workshop')?.handle;
const AJAR = 130, SHUTTING = 110, ROUND = 1080;
const awake = new Map();   // handle: {by: what holds it awake, at: since when, left: when it was left}
function wake(id, by) {
  const a = awake.get(id);
  if (a?.by.size) { a.by.add(by); return; }
  awake.set(id, { by: new Set([by]), at: performance.now(), left: 0 });
  if (!loop.on) paint();
}
function leave(id, by) {
  const a = awake.get(id);
  if (!a?.by.delete(by) || a.by.size) return;
  a.left = performance.now();
  if (!loop.on) { awake.delete(id); paint(); }
}
function wakeStage(id, now = performance.now()) {
  const a = awake.get(id);
  if (!a) return 0;
  if (a.by.size) return still() || now - a.at > AJAR ? 2 : 1;
  if (now - a.left < SHUTTING) return 1;
  awake.delete(id);
  return 0;
}
// its picture, drawn when it is first needed, or before, while the page has nothing to do (wakeAhead())
function wakePicture(id, stage) {
  const kept = (R.wakes ||= {}), key = `${id}${stage}`;
  if (!(key in kept)) {
    const w = wakeOf(R.info, id, stage, person);
    kept[key] = w && { x: w.x, y: w.y, w: w.buf.w, h: w.buf.h, canvas: w.buf.toCanvas(document.createElement('canvas')) };
  }
  return kept[key];
}
function wakeAhead() {
  if (typeof requestIdleCallback !== 'function' || !matchMedia('(hover: hover)').matches) return;
  const of = R, todo = Object.keys(signs).flatMap((id) => [[id, 1], [id, 2]]);
  const next = () => { if (R !== of || !todo.length) return; wakePicture(...todo.shift()); requestIdleCallback(next); };
  requestIdleCallback(next);
}
for (const [id, el] of Object.entries(signs)) {
  const plank = $('.plank', el), hit = id === 'arbiter' ? tallyHit : houseHits[id];
  if (!hit) continue;   // the lot answers by itself (lot.js)
  for (const [it, by] of [[hit, 'house'], [plank, 'sign']]) {
    it.addEventListener('pointerenter', () => { el.classList.add('hover'); wake(id, by); reach(it); });
    it.addEventListener('pointerleave', () => { el.classList.remove('hover'); leave(id, by); });
  }
  plank.addEventListener('focus', () => { if (plank.matches(':focus-visible')) { wake(id, 'focus'); reach(plank); } });
  plank.addEventListener('blur', () => leave(id, 'focus'));
}

// ------------------------------------------------------------ walking in (p44)
// A plain press on a house or its sign, or Enter on the sign: the browser opens the house's site at
// once, as it always did, and while it does the camera goes to the door (walk.js). The address says
// so (#walk-in), so the page opens on the same view of the same door and settles from there. A press
// for a new tab or a new window, and any press under reduced motion, is the browser's alone. The
// street is whole again before it is left (pagehide), so coming back shows it as it was, and it is
// if the page never comes.
const walk = { to: null, moves: [], late: 0 };
function walkIn(event, link, id) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !R) return;
  history.replaceState({ ...history.state, streetY: Math.round(scrollY) }, '');   // where the visitor stood (cameBack())
  if (still()) return;
  const there = link.href, marked = new URL(there);
  marked.hash = MARK;
  link.href = marked.href;   // read by the browser once this press has been heard
  setTimeout(() => { link.href = there; });
  if (walk.to || !worldEl.animate) return;
  const house = R.L.houses.find((h) => h.id === id), hung = R.L.signs.find((s) => s.handle === id);
  if (!house) return;
  const box = worldEl.getBoundingClientRect();
  const to = camera({ vw: document.documentElement.clientWidth, vh: innerHeight, dpr: R.dpr, k: R.k, left: box.left, top: box.top, W: R.W, H: R.H, step: doorstep(R.P, house, hung) });
  walk.to = id;
  stage.dataset.walking = id;
  const at = (transform) => ({ transform, transformOrigin: '0 0' });
  walk.moves = [worldEl.animate([at('translate(0px, 0px) scale(1)'), at(`translate(${to.x}px, ${to.y}px) scale(${to.scale})`)], { duration: TIME, easing: 'cubic-bezier(.3, .1, .2, 1)', fill: 'forwards' })];
  walk.late = setTimeout(stepBack, BACK);
}
function stepBack() {
  if (!walk.to) return;
  clearTimeout(walk.late);
  for (const move of walk.moves) move.cancel();
  Object.assign(walk, { to: null, moves: [] });
  delete stage.dataset.walking;
}
addEventListener('pagehide', stepBack);
// Back on the street in a browser that did not keep the page: the picture is as high as it was only
// once it is drawn, too late for the browser's own return to the place on a phone.
function cameBack() {
  const y = performance.getEntriesByType?.('navigation')[0]?.type === 'back_forward' && history.state?.streetY;
  if (y && Math.abs(scrollY - y) > 1) scrollTo(0, y);
}
for (const { handle } of DATA.members) {
  for (const link of [houseHits[handle], $('.plank', signs[handle])]) link?.addEventListener('click', (event) => walkIn(event, link, handle));
}
// The way to a house's site is opened when a pointer comes to it or the keyboard does: less to wait for at the door.
const reached = new Set();
function reach(link) {
  const { origin } = new URL(link.href);
  if (reached.has(origin) || origin === location.origin) return;
  reached.add(origin);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: origin }));
}

// ------------------------------------------------------------ state
const st = { opened: false, lit: new Set(StreetPanel.ON_STREET), shown: true };
let R = null;
let lot = null;   // T28: the lot (lot.js), given by the page
const spriteCanvas = (b) => { const c = b.toCanvas(document.createElement('canvas')); c.ax = b.ax; c.ay = b.ay; return c; };
const cache = new Map();
const sprite = (key, make) => { if (!cache.has(key)) cache.set(key, spriteCanvas(make())); return cache.get(key); };

// ------------------------------------------------------------ sizes
// grid: the scale is scale.js's: n device pixels per art pixel, the largest whole n at which the
// street fits the window (chooseScale()), with what must be seen measured on the layout's own
// sprites (keepBox(), kept per layout: it does not change with the window).
// D1 (pre-deploy QA 12/17): which street, from scale.js too (modeFor()): the wide street only where
// all of it fits across the window; a narrower desktop window gets the tall street, its board in the
// first screen. The lot's hook is asked again for the street chosen (its last call is the one kept).
const keeps = new Map();
function laidOut(mode, ahead) {
  const L = layoutFor(mode, DATA.members);
  const lit = lot?.layout(L, ahead) || [];   // T28: your house joins the street once built
  const key = JSON.stringify([mode, L.houses.map((h) => [h.id, h.x, h.y, h.w, h.d]), Boolean(L.lot?.built)]);
  if (!keeps.has(key)) keeps.set(key, { keep: keepBox(L), head: boardBox(L), sign: signBox(L) });
  return { L, lit, ...keeps.get(key) };
}
function sizeFor(ahead = false) {
  const vw = document.documentElement.clientWidth, vh = innerHeight, dpr = devicePixelRatio || 1;
  let s = laidOut(vw >= WIDE_FROM ? 'wide' : 'tall', ahead);
  const mode = vw >= WIDE_FROM ? modeFor({ vw, vh, dpr, core: s.L.core, focus: s.L.focus, keep: s.keep, sign: s.sign }) : 'tall';
  if (mode === 'tall' && vw >= WIDE_FROM) s = laidOut('tall', ahead);
  const { L, keep, head, sign } = s;
  for (const h of s.lit) st.lit.add(h);
  const z = chooseScale({ vw, vh, dpr, mode, core: L.core, focus: L.focus, top: L.top, keep, head, sign });
  return { ...z, L, N: z.n, vw, vh };
}

// step 4b (design/quest-board/p2b): the board view takes the street's own art pixel, from the
// same chooseScale(), so the board's paper, pins and planks are the street's pixels: --px is set
// on the board view's roots (never on the page's root), whether or not the street is shown, and
// "boardgrid" tells js/board-grid.js the new size.
const BOARD_ROOTS = ['#desk', '.site-header', '#shop-view', '.site-footer'];
let boardPx = '';
function exportGrid() {
  const z = sizeFor();
  for (const el of BOARD_ROOTS.map((s) => $(s)).filter(Boolean)) el.style.setProperty('--px', z.px);
  if (z.px === boardPx) return;
  boardPx = z.px;
  dispatchEvent(new CustomEvent('boardgrid', { detail: { n: z.n, dpr: z.dpr, px: z.px } }));
}

// grid: a box sized by its words (an address board, the guildmaster's line, a plank) grown to whole
// art pixels, so its frame, its notches and its wood fall on the picture's pixels.
function fitGrid(el, z = R) {
  if (!z || !el || el.hidden || !el.getClientRects().length) return;   // hidden: kept as it was
  el.style.minWidth = ''; el.style.minHeight = '';
  const cs = getComputedStyle(el);
  const w = parseFloat(cs.width), h = parseFloat(cs.height);
  if (!(w > 0) || !(h > 0)) return;
  el.style.minWidth = `${ceilCss(w, z.n, z.dpr)}px`;
  el.style.minHeight = `${ceilCss(h, z.n, z.dpr)}px`;
}
// R1 (pre-deploy QA recheck 12/17): boxes that share a grid (the sheet's question, its line, "Pin it")
// are cleared together and measured together. Measured one at a time, a sibling's min-width from the
// last window still held the grid's column, and the width read back was the old one: the sheet's words
// stayed as wide as the tall street's when the window grew to the wide street.
function fitGrids(els, z = R) {
  if (!z) return;
  const live = els.filter((el) => el && !el.hidden && el.getClientRects().length);
  for (const el of live) { el.style.minWidth = ''; el.style.minHeight = ''; }
  const sizes = live.map((el) => { const cs = getComputedStyle(el); return [parseFloat(cs.width), parseFloat(cs.height)]; });
  live.forEach((el, i) => {
    const [w, h] = sizes[i];
    if (!(w > 0) || !(h > 0)) return;
    el.style.minWidth = `${ceilCss(w, z.n, z.dpr)}px`;
    el.style.minHeight = `${ceilCss(h, z.n, z.dpr)}px`;
  });
}
// grid: a CSS length from whole art pixels, and a CSS length moved to the nearest whole art pixel
const artPx = (units) => `${artToCss(Math.round(units), R.n, R.dpr)}px`;
const gridPx = (v) => snapCss(v, R.n, R.dpr);

function build() {
  if (!st.shown) return;
  const z = sizeFor();
  const { mode, L, k, n, dpr, W, H, cam, skyH, skyCss } = z;
  stage.dataset.mode = mode;
  streetEl.style.setProperty('--px', z.px);   // grid: one art pixel, n device pixels
  stage.toggleAttribute('data-fine', k < (mode === 'wide' ? 2 : 1.3));   // 12/23: the sheet's lines (street.css)
  stage.style.setProperty('--k', k.toFixed(3));
  stage.style.setProperty('--s', Math.max(0.92, Math.min(1.4, k / 2.4)).toFixed(3));
  stage.style.setProperty('--sky', `${skyCss}px`);
  stage.style.setProperty('--wh', `${artToCss(H, n, dpr)}px`);

  letterSigns(z);   // p2street2: the signs' words in pixel letters at this scale, before they are measured
  const sizes = signSizes(z);
  const noTrees = noTreesFor(k, skyH), words = wordsIn(k);
  performance.mark('street-paint');
  const { buf, info } = painted(L, W, H, cam, sizes, { skyH, noTrees, words });   // T28: painted ahead, if it was
  performance.measure('street: paint the picture', 'street-paint');

  const walkers = (L.walkers || []).map((w, i) => ({ ...pathOf(w), look: i % 2 ? 'walkerB' : 'walkerA', s: i * 2.3, v: 0.5 + i * 0.12, back: false }));
  // T28: drawn again for the same window (your house went up), the people walk on from where they were
  if (R && R.mode === mode && R.walkers.length === walkers.length) walkers.forEach((w, i) => { w.s = Math.min(w.len, R.walkers[i].s); w.back = R.walkers[i].back; });
  const art = document.createElement('canvas');
  art.width = W; art.height = H;
  // grid: the lot places its tag, button and card with these (lot.js)
  R = { ...z, buf, base: buf.px.slice(), info, art, walkers, room: L.board.spec.room, P: info.proj.P, grid: (v) => gridPx(v), fit: (el) => fitGrid(el), letter: (el) => letterPlank(el, z) };   // p2street2: letter(), for the lot's sign
  if (params.has('debug')) { window.__R = R; window.__st = st; }

  // grid: the buffer is the picture times n, shown at exactly as many device pixels
  for (const c of [groundEl, actorsEl]) {
    c.width = W * n; c.height = H * n;
    c.style.width = `${artToCss(W, n, dpr)}px`; c.style.height = `${artToCss(H, n, dpr)}px`;
  }
  compose();
  place();
  lot?.placed(R);   // T28
  paint();
  wakeAhead();
}

// grid: each sign's board grown to whole art pixels first, so its bracket (or stake) is painted to
// its width and its shadow to its size (phase 2: {w, h} in art pixels). Tally House's name is cut
// in stone the building's own size: nothing to measure.
const signSizes = (z) => {
  const sizes = {};
  for (const [h, el] of Object.entries(signs)) {
    if (h === 'arbiter') continue;
    const plank = $('.plank', el), dom = $('.dom', plank);
    // R1's kind, on the signs: the plate was measured inside the board's min-width from the last
    // window, so each resize made Aiko's board a little wider (442px of it at 2x, off the window).
    // Both are cleared before either is measured.
    if (!el.hidden && plank.getClientRects().length) for (const b of [plank, dom]) if (b) { b.style.minWidth = ''; b.style.minHeight = ''; }
    fitGrid(dom, z);   // grid: the brass plate to whole art pixels first, so the board's rows are whole too
    fitGrid(plank, z);
    sizes[h] = { w: Math.round(parseFloat(plank.style.minWidth || plank.offsetWidth) / z.k), h: Math.round(parseFloat(plank.style.minHeight || plank.offsetHeight) / z.k) };
  }
  return sizes;
};
// p20: planted by the name alone, so the line under it moves no tree; one that would stand behind it is left out
const noTreesFor = (k, skyH) => [[-40, -40, ($('.title', sky).getBoundingClientRect().right + 40) / k, skyH + 56]];
const wordsIn = (k) => {
  const line = $('.line', sky)?.getBoundingClientRect(), top = stage.getBoundingClientRect().top;
  return line ? [[line.left / k - 4, (line.top - top) / k - 4, line.right / k + 4, (line.bottom - top) / k + 4]] : [];
};

// T28: the picture with your house in it, painted ahead. Painting the street takes about 0.1s, so
// painting it when the house is done would stop the street for that long at the end of the build.
// The lot asks for it while the shop view's colour still covers the street (lot.js placed()), with
// its sign's width as it will be; the build() at the end of the build uses it if nothing changed.
let ahead = null;
const paintKey = (L, W, H, cam, sizes, o) => JSON.stringify([L.houses.map((h) => [h.id, h.x, h.y, h.w, h.d]), Boolean(L.lot?.built), W, H, cam, sizes, o.skyH, o.noTrees, o.words]);
function painted(L, W, H, cam, sizes, o) {
  const key = paintKey(L, W, H, cam, sizes, o);
  const kept = ahead && ahead.key === key ? ahead.out : null;
  ahead = null;
  return kept || paintMarket(L, W, H, cam, sizes, o);
}
function paintAhead(lotSignWidth) {
  if (!st.shown || !lot) return;
  const z = sizeFor(true), { L, k, W, H, cam, skyH } = z;
  // grid: as fit() grows it; lot.js gives the built sign's width, or its width and height
  const lotSize = typeof lotSignWidth === 'number' ? { w: lotSignWidth } : lotSignWidth;
  const sizes = { ...signSizes(z), lot: { w: Math.ceil(lotSize.w / k - 0.02), h: lotSize.h ? Math.ceil(lotSize.h / k - 0.02) : 0 } };
  const o = { skyH, noTrees: noTreesFor(k, skyH), words: wordsIn(k) };
  ahead = { key: paintKey(L, W, H, cam, sizes, o), out: paintMarket(L, W, H, cam, sizes, o) };
}

function pathOf(pts) {
  const path = smoothPath(pts);
  const acc = [0];
  for (let i = 1; i < path.length; i++) acc.push(acc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return { path, acc, len: acc[acc.length - 1] };
}
function along(route, s) {
  const { path, acc } = route;
  let i = 1;
  while (i < acc.length - 1 && acc[i] < s) i++;
  const t = Math.max(0, Math.min(1, (s - acc[i - 1]) / ((acc[i] - acc[i - 1]) || 1)));
  const [ax, ay] = path[i - 1], [bx, by] = path[i];
  const j = Math.min(path.length - 1, i + 3), h = Math.max(0, i - 4);
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, dir: dirOf(path[j][0] - path[h][0], path[j][1] - path[h][1]) };
}
const dirOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'x' : '-x') : (dy > 0 ? 'y' : '-y'));
const flip = (d) => ({ x: '-x', '-x': 'x', y: '-y', '-y': 'y' })[d];

// The still picture, with each shop's lantern and windows lit: its site is open.
function compose() {
  const { buf, base, info, art, W, H, N } = R;
  buf.px.set(base);
  for (const h of st.lit) {
    for (const list of [info.houses[h]?.glass || [], info.lamps[h] || []]) for (const [x, y, f] of list) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      buf.px[y * W + x] = at(COLORS.LIT, 4 - f * 2.2);
    }
  }
  art.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.px.buffer.slice(0)), W, H), 0, 0);
  const g = groundEl.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(art, 0, 0, W * N, H * N);
}

// ------------------------------------------------------------ the HTML laid on the picture
function place() {
  const { k, info, P, L, mode } = R;
  for (const [h, el] of Object.entries(signs)) {
    const b = info.signs[h];
    if (!b) { el.hidden = true; continue; }
    el.hidden = false;
    el.style.transform = `translate(${artPx(b.x)}, ${artPx(b.y)})`;   // grid
    // p2street2: Tally House's name, cut in pixels along its frieze (letterFrieze())
    if (b.slant) letterFrieze(el, b);
  }
  // N9: Tab's order is set once everything is in place (orderTabs(), at the end)
  // phase 2: each house as a pointer target: its body as drawn
  for (const [h, a] of Object.entries(houseHits)) {
    const body = info.houses[h]?.body;
    a.hidden = !body;
    if (body) Object.assign(a.style, { left: artPx(body.x), top: artPx(body.y), width: artPx(body.w), height: artPx(body.h) });
  }
  const b = info.board;
  placeSheet();
  // phase 3: the notes with words, each over the paper drawn for it; words that would not fit their
  // paper (a small art pixel, a long word) are set a step smaller
  for (const [name, el] of Object.entries(notes)) {
    const r = b.notes?.[name];
    if (!el || !r) continue;
    Object.assign(el.style, { left: artPx(r.x), top: artPx(r.y), width: artPx(r.w), height: artPx(r.h) });
    fitWords(el);
  }
  const [gx, gy] = P(...L.gm);
  Object.assign(gmHit.style, { left: `${Math.round((gx - 12) * k)}px`, top: `${Math.round((gy - 44) * k)}px`, width: `${Math.round(26 * k)}px`, height: `${Math.round(46 * k)}px` });
  const t = info.tally;
  // the building as a pointer target: its body, not the empty corners of its picture
  Object.assign(tallyHit.style, { left: `${Math.round((t.x + t.w * 0.16) * k)}px`, top: `${Math.round((t.y + t.h * 0.04) * k)}px`, width: `${Math.round(t.w * 0.7 * k)}px`, height: `${Math.round(t.h * 0.8 * k)}px` });
  placeAsk();
  orderTabs();
}

// N9 (pre-deploy QA 12/17): Tab follows the screen, top to bottom and left to right (order.js), on
// either street. The board first, the visitor's one thing to do: its example note, its sheet (the
// field, "Use your own AI", "Pin it") and "Ask the guildmaster" as they hang (on a wide street the
// note is left of the sheet, on a tall one under it). Then the signs as they hang over the street,
// the lot's among them, with its tag, its touch button, its card and the plank with what to do next
// right after it (lot.js), so Tab goes from the sign into the card, then to the plank. Phase 2's order was the signs by the y they hang from, with the
// lot's always last, and the note after "Pin it". Elements move only when the order changed; the
// focus stays where it was.
function orderTabs() {
  const seen = (el) => el && !el.hidden && el.getClientRects().length > 0;
  const boxOf = (key, el) => { const r = el.getBoundingClientRect(); return { key, top: r.top, bottom: r.bottom, left: r.left }; };
  const had = document.activeElement;
  // the board: only the note and the sheet change places ("Ask the guildmaster" hangs under both)
  if (seen(notes.example) && seen(boardBtn)) {
    const first = readingOrder([boxOf('note', notes.example), boxOf('sheet', boardBtn)])[0];
    const noteFirst = Boolean(boardBtn.compareDocumentPosition(notes.example) & Node.DOCUMENT_POSITION_PRECEDING);
    if (first === 'note' && !noteFirst) boardBtn.before(notes.example);
    if (first === 'sheet' && noteFirst) boardBtn.after(notes.example);
  }
  // the signs, each by its board (Tally House's: its frieze)
  const shown = Object.entries(signs).filter(([, el]) => !el.hidden && seen($('.plank', el) || el));
  const want = readingOrder(shown.map(([h, el]) => boxOf(h, $('.plank', el) || el)));
  const now = [...over.querySelectorAll(':scope > .sign')].map((el) => el.dataset.handle).filter((h) => want.includes(h));
  if (want.join() !== now.join()) {
    for (const h of want) {
      over.append(signs[h]);
      if (h === 'lot') signs.lot.after(...['#lot-tip', '#lot-go', '#lot-card', '#lot-next'].map((q) => $(q, over)).filter(Boolean));
    }
  }
  if (had && had !== document.activeElement && had.isConnected && had !== document.body) had.focus({ preventScroll: true });
}
// p2street2: the sheet's height: the planks left bare for it, or more, in whole art pixels, when its
// words need it (the recorded run's line comes once the page has checked for a model: a
// ResizeObserver snaps it again then)
function snapSheet() {
  if (!R || !R.info.board) return;
  // grid: the line under the field is type, its height in CSS pixels; grown to whole art pixels, so
  // "Pin it" under it, its frame and notches, stay on the picture's pixels
  // R1: "Pin it" too, in the same pass (it was fitted on its own before, ahead of the others)
  fitGrids([...$$('.q, .sheet-note, .yours-asked, .example', boardBtn), $('.pin-it', boardBtn)]);
  const least = artPx(sheetBox().h);
  boardBtn.style.minHeight = least;
  const want = `${ceilCss(parseFloat(getComputedStyle(boardBtn).height), R.n, R.dpr)}px`;
  if (boardBtn.style.minHeight !== want) boardBtn.style.minHeight = want;
}
// p42: where the sheet hangs, in art pixels: its own place on the board, or, in the visitor's hand,
// over the planks (layout.js board.spec: front and open, both from the planks' top left)
function sheetBox(open = stage.dataset.open === 'true') {
  const b = R.info.board, { front, open: all } = R.L.board.spec;
  return open ? { x: b.x + all[0] - front[0], y: b.y + all[1] - front[1], w: all[2], h: all[3] } : { x: b.x, y: b.y, w: b.w, h: b.h };
}
// p2street2: the sheet is a form; its paper is at least the planks left bare for it, and grows (in
// whole art pixels) when its words need more, as the recorded run's line can on a small art pixel
function placeSheet() {
  const s = sheetBox();
  Object.assign(boardBtn.style, { left: artPx(s.x), top: artPx(s.y), width: artPx(s.w), height: '', minHeight: artPx(s.h) });   // grid
  growField();
}
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => snapSheet()); ro.observe(boardBtn); for (const el of $$('.q, .sheet-job, .sheet-note, .pin-it', boardBtn)) ro.observe(el); }   // its words grow or shrink
// p2street2: the field takes a ruled line at a time as its words need them, to four (then it
// scrolls), so a job of a sentence or two is seen whole: the visitor's own, and the recorded one
// the locked field holds (12/23). It never takes more than the bare planks under the sheet hold
// (the layout's room, in art pixels), so nothing is drawn over the notes or the board's foot.
const sheetField = $('#sheet-job');
function growField() {
  if (!sheetField || !R || !R.info.board) return;
  const line = parseFloat(getComputedStyle(sheetField).lineHeight) || 1, foot = $('.sheet-foot', boardBtn);
  sheetField.style.height = '';
  foot.style.marginTop = '';
  boardBtn.style.minHeight = artPx(sheetBox().h);
  if (stage.dataset.open === 'true') {
    // p42: unfolded, the field takes every whole line the paper has room for, whatever is written, so
    // the paper keeps still under the visitor's words; three lines at the least. "Pin it" stands at
    // the paper's foot.
    fitGrids([...$$('.q, .sheet-note, .yours-asked, .example', boardBtn), $('.pin-it', boardBtn)]);
    boardBtn.style.minHeight = '';
    const spare = artToCss(sheetBox().h, R.n, R.dpr) - parseFloat(getComputedStyle(boardBtn).height);
    // on the smallest phones one line more than it has room for, when the words need it: the paper
    // then hangs over the board's foot beam
    const short = Math.ceil((sheetField.scrollHeight - 1) / line) - 2;
    const fits = Math.max(1, Math.floor((spare + 0.5) / line)), more = short > fits ? fits + 1 : fits;
    sheetField.style.height = `${(2 + more) * line}px`;
    foot.style.marginTop = artPx(Math.max(0, Math.floor((spare - more * line) / R.k + 0.02)));
    snapSheet();
    return;
  }
  const most = artToCss(Math.round(R.info.board.h) + R.room, R.n, R.dpr) + 0.5;
  let lines = Math.min(4, Math.ceil((sheetField.scrollHeight - 1) / line));
  for (; lines > 2; lines--) {
    sheetField.style.height = `${lines * line}px`;
    if (parseFloat(getComputedStyle(boardBtn).height) <= most) break;
  }
  if (!(lines > 2)) sheetField.style.height = '';
  snapSheet();
}
sheetField?.addEventListener('input', growField);
// phase 3: a note's words set smaller, half a CSS pixel at a time down to 10px, until they fit its
// paper (they are sized in art pixels, at least 11px; a small art pixel can leave them too big).
function fitWords(el) {
  el.style.fontSize = '';
  let size = parseFloat(getComputedStyle(el).fontSize);
  for (let i = 0; i < 12 && size > 10 && el.scrollHeight > el.clientHeight + 1; i++) {
    size -= 0.5;
    el.style.fontSize = `${size}px`;
  }
}

// Stage 1 conformance: "Ask the guildmaster" (phase 3: a plank hung on two chains under the quest
// board's foot beam, between its legs, at the end where he stands; it floated in the air beside him,
// and on a phone it covered the board's legs). Left and top, not a transform, so the plank's own
// press still moves it. Its chains are drawn with what moves (paint()), on the art pixel grid.
function placeAsk() {
  if (!R || !ask) return;
  const { k, info } = R, beam = info.board.beam;
  fitGrid(ask);   // grid
  const w = Math.round(ask.offsetWidth / k);
  const x = beam.x + beam.w - w - 6, y = beam.y + 3;
  ask.style.left = artPx(x);   // grid
  ask.style.top = artPx(y);
  R.askChains = [[x + 4, beam.y, 3], [x + w - 5, beam.y, 3]];
}

// ------------------------------------------------------------ the small life of the street
// Where the birds may fly, in the picture's units: the sky under the title and its line, clear
// of both (a bird is drawn from 2 units above its y to 9 below), or null when the sky has no
// room under them, and no birds fly. Blind review 12/15: they crossed the letters of the title.
function birdBand() {
  const block = $('.title-block', sky);
  if (!R || !block) return null;
  const under = (block.getBoundingClientRect().bottom - worldEl.getBoundingClientRect().top) / R.k;
  const lo = Math.ceil(under + 5), hi = Math.floor(R.skyH - 11);
  return hi >= lo ? [lo, hi] : null;
}
const life = { t: 0, puffs: [], embers: [], sparks: [], birds: null, nextBirds: 3500, nextPuff: {}, blink: 0, wave: 0, flame: 0, nextFlame: 900, nextBlink: 2600, nextWave: 2200,
  lamp: 0, nextLamp: 700, flap: 0, nextFlap: 2600 };   // p2street2: the board's lantern (two frames) and its lifting corner
const loop = { on: false, last: 0, visible: true };

function tick(dt) {
  life.t += dt;
  for (const w of R.walkers) {
    w.s += (w.back ? -1 : 1) * w.v * dt / 1000;
    if (w.s > w.len) { w.s = w.len; w.back = true; }
    if (w.s < 0) { w.s = 0; w.back = false; }
  }
  for (const [id, [x, y]] of Object.entries(R.info.chimneys)) {
    life.nextPuff[id] = (life.nextPuff[id] ?? Math.random() * 900) - dt;
    if (life.nextPuff[id] <= 0) { life.puffs.push({ x: x + 0.5, y, age: 0, life: 2600 + Math.random() * 900, drift: 4 + Math.random() * 3 }); life.nextPuff[id] = 900 + Math.random() * 700; }
  }
  // p42: Eddy's forge, awake: sparks up its chimney
  if (wakeStage(FORGE) === 2 && R.info.chimneys[FORGE] && Math.random() < dt / 90) {
    const [x, y] = R.info.chimneys[FORGE];
    life.embers.push({ x: x - 1 + Math.random() * 3, y: y - 1, age: 0, life: 500 + Math.random() * 500, drift: Math.random() * 9 - 3 });
  }
  for (const e of life.embers) e.age += dt;
  life.embers = life.embers.filter((e) => e.age < e.life);
  for (const p of life.puffs) p.age += dt;
  life.puffs = life.puffs.filter((p) => p.age < p.life);
  if (R.info.wet.length && Math.random() < dt / 110) {
    const [x, y] = R.info.wet[Math.floor(Math.random() * R.info.wet.length)];
    life.sparks.push({ x, y, age: 0 });
  }
  for (const s of life.sparks) s.age += dt;
  life.sparks = life.sparks.filter((s) => s.age < 520);
  life.nextBirds -= dt;
  if (!life.birds && life.nextBirds <= 0) {
    const ltr = Math.random() < 0.6;
    const band = birdBand();
    if (band) life.birds = { x: ltr ? -20 : R.W + 20, y: band[0] + Math.random() * (band[1] - band[0]), v: (ltr ? 1 : -1) * (24 + Math.random() * 8), t: 0 };
    life.nextBirds = 10000 + Math.random() * 8000;
  }
  if (life.birds) {
    life.birds.t += dt;
    life.birds.x += life.birds.v * dt / 1000;
    if (life.birds.x < -40 || life.birds.x > R.W + 40) life.birds = null;
  }
  // the guildmaster: a blink now and then, the lantern's flame, a wave until the board is first used
  life.nextBlink -= dt; life.nextFlame -= dt;
  if (life.blink > 0) life.blink -= dt;
  if (life.nextBlink <= 0) { life.blink = 140; life.nextBlink = 3200 + Math.random() * 2600; }
  if (life.nextFlame <= 0) { life.flame = 1 - life.flame; life.nextFlame = 500 + Math.random() * 1400; }
  // p2street2: the board's lantern dips for a moment now and then; one old sheet's corner lifts in a
  // breath of wind, an art pixel, and settles
  life.nextLamp -= dt; life.nextFlap -= dt;
  if (life.nextLamp <= 0) { life.lamp = 1 - life.lamp; life.nextLamp = life.lamp ? 80 + Math.random() * 160 : 500 + Math.random() * 2200; }
  if (life.nextFlap <= 0) { life.flap = 1 - life.flap; life.nextFlap = life.flap ? 360 + Math.random() * 260 : 3400 + Math.random() * 4600; }
  if (life.wave > 0) life.wave -= dt;
  if (!st.opened) {
    life.nextWave -= dt;
    if (life.nextWave <= 0) { life.wave = 900; life.nextWave = 8000; }
  } else life.wave = 0;
}

function frame(now) {
  if (!loop.on) return;
  const dt = Math.max(0, Math.min(80, now - loop.last));
  loop.last = now;
  if (R) { tick(dt); paint(); }
  requestAnimationFrame(frame);
}
function startLoop() {
  if (loop.on || still() || !loop.visible || !st.shown || document.hidden) return;
  loop.on = true; loop.last = performance.now();
  requestAnimationFrame(frame);
}
function stopLoop() { loop.on = false; }
document.addEventListener('visibilitychange', () => (document.hidden ? stopLoop() : startLoop()));
new IntersectionObserver(([e]) => { loop.visible = e.isIntersecting; if (loop.visible) startLoop(); else stopLoop(); }).observe(worldEl);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { if (still()) { stopLoop(); paint(); } else startLoop(); });
// the clock keeps the visitor's time even when nothing else moves
setInterval(() => { if (!loop.on && st.shown) paint(); }, 30000);

// ------------------------------------------------------------ drawing what moves
function paint() {
  if (!R) return;
  const { N, W, H, P, info, L } = R;
  const g = actorsEl.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, W * N, H * N);
  // grid: a sprite lands on whole art pixels, as the picture under it does
  const blit = (c, x, y) => g.drawImage(c, Math.round(x - c.ax) * N, Math.round(y - c.ay) * N, c.width * N, c.height * N);
  const px = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x) * N, Math.round(y) * N, w * N, h * N); };
  const t = life.t, moving = !still();

  for (const s of life.sparks) { const a = s.age / 520; if (a < 0.8) px(s.x, s.y, a < 0.4 ? 2 : 1, 1, '#e6f4ea'); }

  // p42: the houses awake
  for (const id of [...awake.keys()]) {
    const stage = wakeStage(id), w = stage && wakePicture(id, stage);
    if (w) g.drawImage(w.canvas, w.x * N, w.y * N, w.w * N, w.h * N);
  }

  // Tally House's clock: the visitor's own hour and minute; p42: woken, its long hand goes once round
  if (info.clock) {
    const now = new Date(), [cx, cy] = info.clock;
    const hand = (ang, len, col) => {
      for (let r = 0; r <= len; r += 0.5) {
        const du = Math.sin(ang) * r, dz = Math.cos(ang) * r;
        px(Math.round(cx + du - 0.5), Math.round(cy + du * 0.5 - dz - 0.5), 1, 1, col);
      }
    };
    const m = now.getMinutes(), h = (now.getHours() % 12) + m / 60;
    const woke = moving && awake.get('arbiter')?.by.size ? performance.now() - awake.get('arbiter').at : ROUND;
    hand((m / 60 + (woke < ROUND ? Math.floor((woke / ROUND) * 12) / 12 : 0)) * Math.PI * 2, 4.2, '#2b1708');
    hand((h / 12) * Math.PI * 2, 2.6, '#2b1708');
  }

  // phase 3: the chains "Ask the guildmaster" hangs from, under the board's foot beam
  if (R.askChains) for (const [cx, cy, len] of R.askChains) for (let j = 0; j < len; j++) px(cx, cy + j, 1, 1, j % 2 ? '#1f1b18' : '#4d463e');
  // p2street2: the lantern's second frame, and the lifted corner, over the board as drawn
  if (moving && life.lamp && info.board?.lantern) for (const [x, y, c] of info.board.lantern) px(x, y, 1, 1, cssOf(c));
  if (moving && life.flap && info.board?.flap) for (const [x, y, c] of info.board.flap) px(x, y, 1, 1, cssOf(c));

  // people, back to front; anything standing in front of them is drawn again over them
  const folk = [];
  for (const w of R.walkers) {
    const p = along(w, w.s), dir = w.back ? flip(p.dir) : p.dir;
    const pose = !moving ? 0 : [0, 1, 0, 3][Math.floor(w.s / 0.3) % 4];
    folk.push({ x: p.x, y: p.y, look: w.look, dir, pose });
  }
  if (L.cat) folk.push({ x: L.cat[0], y: L.cat[1], cat: true });
  folk.push({ x: L.gm[0], y: L.gm[1], gm: true });
  folk.sort((a, b) => a.x + a.y - (b.x + b.y));
  for (const f of folk) {
    const [sx, sy] = P(f.x, f.y);
    let c;
    if (f.cat) c = sprite(`cat${catFrame(t)}`, () => cat(catFrame(t)));
    else if (f.gm) {
      const o = { blink: moving && life.blink > 0, wave: moving && life.wave > 0, flame: moving ? life.flame : 0 };
      c = sprite(`gm${+o.blink}${+o.wave}${o.flame}`, () => guildmasterBig(o));
      blit(sprite('shadowGM', () => footShadow(16)), sx, sy);
    } else {
      c = sprite(`${f.look}|${f.dir}|${f.pose}`, () => person(f.look, f.dir, f.pose));
      blit(sprite('shadow', () => footShadow(9)), sx, sy);
    }
    blit(c, sx, sy);
    cover(g, f, c, sx, sy);
  }

  // T28: the lot: the preview of your house, a frame of its build, the dust
  if (lot) { lot.tick(); lot.draw({ g, N, P, blit, cover: (c, x, y, f) => cover(g, f, c, x, y) }); }

  for (const p of life.puffs) {
    const a = p.age / p.life, r = a < 0.25 ? 1 : a < 0.55 ? 2 : a < 0.85 ? 3 : 2;
    if (a > 0.92 && (Math.floor(p.age / 90) % 2)) continue;
    blit(sprite(`puff${r}`, () => puff(r)), p.x + a * p.drift + Math.sin(p.age / 500) * 1.5, p.y - a * 30);
  }
  if (moving) for (const e of life.embers) { const a = e.age / e.life; px(e.x + a * e.drift, e.y - a * 26, 1, 1, a < 0.4 ? '#ffdc86' : a < 0.75 ? '#f5ba4c' : '#b8631f'); }
  const pf = !moving ? 0 : Math.floor(t / 300) % 3;
  info.poles.forEach(([x, y], i) => blit(sprite(`pen${(pf + i) % 3}`, () => pennant((pf + i) % 3)), x + 1, y + 1));
  if (life.birds) { const b = life.birds, fr = Math.floor(b.t / 160) % 2; for (const [dx, dy] of [[0, 0], [-9, 4], [-16, -2]]) blit(sprite(`bird${fr}`, () => bird(fr)), b.x + dx * Math.sign(b.v), b.y + dy); }
}
const cssOf = (c) => `rgb(${c & 255},${(c >>> 8) & 255},${(c >>> 16) & 255})`;   // a packed picture colour (pix.js) for the canvas
const catFrame = (t) => { const c = (t / 1000) % 7; return c < 0.5 ? 1 : c > 3.2 && c < 3.35 ? 2 : 0; };

function cover(g, f, c, sx, sy) {
  const { N, info } = R;
  const x0 = sx - c.ax, y0 = sy - c.ay, w = c.width, h = c.height;
  const front = info.occluders.filter((o) => o.x < x0 + w && o.x + o.w > x0 && o.y < y0 + h && o.y + o.h > y0
    && (o.box ? !(f.x >= o.box[2] - 0.05 || f.y >= o.box[3] - 0.05) : o.depth > f.x + f.y + 0.05));
  if (!front.length) return;
  g.save();
  g.beginPath(); g.rect(Math.round(x0) * N, Math.round(y0) * N, w * N, h * N); g.clip();
  for (const o of front) {
    o.canvas ||= o.buf.toCanvas(document.createElement('canvas'));
    g.drawImage(o.canvas, o.x * N, o.y * N, o.w * N, o.h * N);
    const stage = o.house && wakeStage(o.house), a = stage && wakePicture(o.house, stage);   // p42: awake, it is redrawn awake
    if (a) g.drawImage(a.canvas, a.x * N, a.y * N, a.w * N, a.h * N);
  }
  g.restore();
}

// ------------------------------------------------------------ the sheet's motion (p42)
// The sheet unfolds from its place over the planks, its left edge and its foot running out an art
// pixel or a few at a time; its words are where they will be from the first frame. Folding back,
// the paper runs in to its place, over the note it had covered. Nothing turns or scales. Under
// prefers-reduced-motion: the two end states, nothing in between.
const UNFOLD = 200, FOLD = 140, WRITE = 170;
const paper = $('#paper');
const edges = () => {
  const a = sheetBox(false), b = sheetBox(true), u = R.n / R.dpr;
  return { u, left: (a.x - b.x) * u, right: (b.x + b.w - a.x - a.w) * u, bottom: (b.y + b.h - a.y - a.h) * u, n: Math.ceil(Math.max(a.x - b.x, b.y + b.h - a.y - a.h) / 4) };
};
let unfolding = 0;
function opening() {
  st.opened = true;
  if (!R) return;
  placeSheet();
  orderTabs();
  if (still()) return;
  const { u, left, right, bottom, n } = edges(), shade = -2 * u;   // its shadow on the planks lies outside its box
  boardBtn.animate([{ clipPath: `inset(0 ${Math.max(shade, right)}px ${Math.max(shade, bottom)}px ${left}px)` }, { clipPath: `inset(0 ${shade}px ${shade}px 0)` }], { duration: UNFOLD, easing: `steps(${Math.max(1, n)}, end)` });
  unfolding = performance.now() + UNFOLD;
}
function closing() {
  if (!R) return;
  placeSheet();
  orderTabs();
  if (still()) return;
  const { left, right, bottom, n } = edges();
  paper.animate([{ left: `${-left}px`, right: `${-right}px`, bottom: `${-bottom}px` }, { left: '0px', right: '0px', bottom: '0px' }], { duration: FOLD, easing: `steps(${Math.max(1, n)}, end)` });
}
// What the page writes on the sheet appears as a hand would put it there, a line at a time from the
// left. The words are all in the field from the start: only what shows of it grows, so "Pin it" can
// be pressed at once.
function writing() {
  if (!R || still() || !sheetField.animate) return;
  const line = parseFloat(getComputedStyle(sheetField).lineHeight) || 1, tall = sheetField.style.height;
  sheetField.style.height = '0px';
  const lines = Math.max(1, Math.round(sheetField.scrollHeight / line));
  sheetField.style.height = tall;
  const upTo = (row, x) => `polygon(0 0, 100% 0, 100% ${row * line}px, ${x} ${row * line}px, ${x} ${(row + 1) * line}px, 0 ${(row + 1) * line}px)`;
  const frames = [];
  for (let row = 0; row < lines; row++) frames.push({ clipPath: upTo(row, '0%'), offset: row / lines, easing: 'steps(12, end)' }, { clipPath: upTo(row, '100%'), offset: (row + 1) / lines });
  for (const old of sheetField.getAnimations()) old.cancel();
  sheetField.animate(frames, { duration: lines * WRITE, delay: Math.max(0, unfolding - performance.now()), fill: 'backwards' });
}

// p2street2: "Pin it": the sheet is nailed to the board in four frames of 70ms (street.css
// .is-pinning: the nail above its place, lower, driven in with the sheet pressed an art pixel down,
// the sheet back), then the run starts.
// Under reduced motion the nail is simply there and the run starts at once.
const NAIL = 280;
function pinning(done) {
  if (still()) { done(); return; }
  boardBtn.classList.remove('is-pinning');
  void boardBtn.offsetWidth;
  boardBtn.classList.add('is-pinning');
  setTimeout(() => { boardBtn.classList.remove('is-pinning'); done(); }, NAIL + 40);
}

gmHit.addEventListener('pointerenter', () => boardBtn.classList.add('hover'));
gmHit.addEventListener('pointerleave', () => boardBtn.classList.remove('hover'));

/**
 * Start the street: draw it, connect the sheet, and give the page what it needs to switch
 * between the street and the board.
 *
 * :param options: {example, start, ownAi, lot}: the recorded request "Use an example" writes,
 *   what "Pin it" does with the text and the run's mode, what "Use your own AI" does,
 *   and the empty lot (lot.js), or none.
 * :return: {panel, show(), hide()}, and for the lot paint(), wake(), rebuild(),
 *   paintAhead(lotSignWidth), light(handle).
 */
export function startStreet(options) {
  lot = options.lot || null;   // T28
  const panel = new StreetPanel({
    example: options.example,
    hooks: { opening, closing, writing, pinning, filled: growField, start: options.start, ownAi: options.ownAi },
  });
  // phase 3: the example request on the board: pressed (or Enter on it), it writes itself on the
  // visitor's sheet. p2street2: the note shows the request by a short name; the whole request is its
  // data-request (index.html).
  notes.example?.addEventListener('click', () => panel.useExample(notes.example));
  let resizeT = 0;
  exportGrid();   // step 4b: the board view's art pixel, before anything is drawn
  addEventListener('resize', () => { exportGrid(); clearTimeout(resizeT); resizeT = setTimeout(() => { build(); }, 120); });
  // grid: the window moved to a screen with another pixel ratio, or was zoomed: drawn again for it
  const watchRatio = () => matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`).addEventListener('change', () => { exportGrid(); clearTimeout(resizeT); resizeT = setTimeout(() => { build(); }, 120); watchRatio(); }, { once: true });
  watchRatio();
  // A window made larger kept an empty band under the scene until a reload. The box
  // grows with the window by itself, and the picture only by build(), so the box is watched too: when
  // the resize event is missed, or build() ran before the window had its last size, the picture is
  // drawn again (scale.js outgrown()).
  new ResizeObserver(([entry]) => { if (R && st.shown && outgrown(entry.contentRect.height, artToCss(R.H, R.n, R.dpr))) { clearTimeout(resizeT); resizeT = setTimeout(() => { build(); }, 120); } }).observe(stage);
  const shown = () => getComputedStyle(streetEl).display !== 'none';
  document.fonts.ready.then(() => {
    exportGrid();
    st.shown = shown();
    build();
    if (st.shown) cameBack();
    startLoop();
    if (params.has('open') && st.shown) panel.open();
  });
  return {
    panel,
    // T28: what the lot needs from the street: one more frame, the picture drawn again (your
    // house went up or came down), and a shop's windows lit.
    paint() { paint(); },
    wake() { startLoop(); },
    rebuild() { build(); },
    paintAhead(lotSignWidth) { paintAhead(lotSignWidth); },
    light(handle) { st.lit.add(handle); },
    // The street is in view again: draw it for the window as it is now, and let it live.
    show() {
      st.shown = true;
      requestAnimationFrame(() => { build(); startLoop(); });
    },
    // The board took its place: let the street sleep.
    hide() {
      st.shown = false;
      stopLoop();
    },
  };
}
