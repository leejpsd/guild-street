// T28, part B: the empty lot at the end of the street, where a visitor builds their own shop
// (design/t28/README.md, section 4.1; the design's street/lot.js, ported). The lot's states,
// timings and words are js/lot-control.js (no DOM, tested in Node); this file draws them and
// wires the page's events to them.
//
// What a visitor meets:
//   empty     the staked lot and its pine sign "Open a shop" (a link to #shop, the one Tab stop);
//   preview   a pointer over the plot or the sign, or keyboard focus on the sign: a pale,
//             see-through house rises onto the plot, its outline dashed, the tag "Build your shop here";
//   pressed   the preview settles one art pixel and firms up;
//   armed     a first touch on the plot: the same preview, with "Build your shop here" as a button;
//   leaving   the camera moves into the lot and the shop view's colour comes up; then the shop view;
//   returning back from "Open my shop" (only then): the street, still close on the lot;
//   building  four frames close up (footings, frame and scaffold, walls under open rafters,
//             finished), dust where each lands, the windows light, the camera pulls back, the sign
//             is hung: "<name> / in this browser";
//   built     the house is one of the street's houses (world.js paints it, its glass lit, its
//             chimney smoking); pointing at it or focusing its sign shows the card.
// The house is not listed: it is drawn from this browser's storage only (js/my-shop.js), and other
// visitors see the empty lot. The card offers to put the shop online, then has its address.
//
// Everything that moves is a function of one clock (now()), so any moment can be drawn again
// exactly: the developer's screenshots freeze it (?debug exposes window.__lot). Under
// prefers-reduced-motion nothing moves: the preview appears at once, the build shows its end.
// Canvas 2D and the Web Animations API only.
//
// Pixel scale (design/quest-board plan, phase 1), marked "grid": the camera's zoom moves in whole
// steps of the street's n (scale.js zoomStep(): at n = 2 the art pixel goes from 2 device pixels
// to 3, never 2.9), about a point on a whole art pixel, so the picture keeps its pixels while it
// is close; the tag, the touch button and the card sit on whole art pixels.

import { house, sprite, box, TW, TH, COLORS, RULES } from './world.js';
import { hex, at, mix } from './pix.js';
import { puff } from './folk.js';
import { LotControl } from '../js/lot-control.js';
import { zoomStep } from './scale.js';

const { OUT, WOOD, STONE, PLASTER, GLASS, LIT } = COLORS;
// new wood: the scaffold's poles and planks, the open rafters
const PINE = [hex('#7a5428'), hex('#9c7038'), hex('#b98a4a'), hex('#d0a462'), hex('#e2bd80'), hex('#f0d49c')];
const PALE = hex('#eef5f1');        // the preview is the real house, washed toward the clouds' white
const LINE = hex('#fff2c2');        // the plot's outline while you point at it (LIT's lightest)
const INSIDE = hex('#4a2c14');      // under the open rafters: the inside of the house

const isOf = (ramp) => { const set = new Set(ramp); return (c) => set.has(c); };
const isPlaster = isOf(PLASTER), isGlass = isOf(GLASS), isStone = isOf(STONE);
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// A click that asks for a new tab or window keeps the link's own behaviour (#shop opens there).
const ownTab = (ev) => !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || (ev.button ?? 0) !== 0);

// ------------------------------------------------------------ your house
// It stands on the lot's footprint, a little in from its stakes: one storey, a gable over the
// door, new pine shingles. Smaller than the members' shops, and the only shingled roof on the street.
export function yoursHouse(lot) {
  const w = +(lot.w - 0.16).toFixed(2), d = +(lot.d - 0.16).toFixed(2);
  const flen = w * TW, rlen = d * TW;
  const ww = flen > 24 ? 5 : 4;
  // p2street2: the street's house rules (world.js RULES, design/quest-board/p2houses): a one-storey
  // wall is the plinth and a storey (4 + 30 = 34, as Eddy's), the door 25 high and 10 wide, so a
  // person (17) comes to two thirds of it. A front window goes only where it clears the door.
  const o = {
    id: 'yours', x: lot.x + 0.08, y: lot.y + 0.08, w, d,
    H: RULES.plinth + RULES.storey, mid: 0, rh: 23, roof: 'shingle', ridge: 'y', base: RULES.plinth,
    chimney: [w * 0.74, d * 0.28], chimneyH: 10, gableWin: true, seed: 53, shut: false,
  };
  o.door = { face: 'L', u: Math.max(4, Math.round(flen * 0.2)), w: RULES.doorW, h: RULES.door };
  const front = Math.round(flen - 4 - ww - 1);
  o.wins = {
    L: front >= o.door.u + o.door.w + 2 ? [{ u: front, z: 14, w: ww, h: 10, box: true, shutter: null }] : [],
    R: [{ u: Math.round(rlen / 2 - ww / 2), z: 14, w: ww, h: 10, box: true, shutter: null }],
  };
  return o;
}

// A sprite the size and anchor house(o) uses, so every frame of the build lines up.
function blank(o) {
  const { w, d, H, rh } = o, ov = o.ov ?? 0.3;
  return sprite(Math.ceil((w + d + 2 * ov) * TW) + 12, Math.ceil((w + d) * TH + H + rh + 40), Math.ceil((d + ov) * TW) + 6, H + rh + 32);
}
// Where a sprite pixel falls on the house's left (front) face, in that face's art pixels.
function onLeftFace(o, s, x, y) {
  const P = s.P, a = P(0, o.d, 0), b = P(o.w, o.d, 0);
  const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [0, -o.H];
  const det = e1[0] * e2[1] - e1[1] * e2[0];
  const dx = x + 0.5 - a[0], dy = y + 0.5 - a[1];
  const u = (dx * e2[1] - dy * e2[0]) / det, v = (e1[0] * dy - e1[1] * dx) / det;
  return u < 0 || u >= 1 || v < 0 || v >= 1 ? null : [u * o.w * TW, v * o.H];
}
// The top of the walls, as a screen line: above it is gable and roof.
function wallTop(o, s) {
  const P = s.P, A = P(0, o.d, o.H), B = P(o.w, o.d, o.H), C = P(o.w, 0, o.H);
  return (x) => {
    const cx = Math.max(A[0], Math.min(C[0], x + 0.5));
    return cx <= B[0] ? A[1] + ((cx - A[0]) / (B[0] - A[0])) * (B[1] - A[1]) : B[1] + ((cx - B[0]) / (C[0] - B[0])) * (C[1] - B[1]);
  };
}
function stripOutline(s) { for (let i = 0; i < s.px.length; i++) if (s.px[i] === OUT) s.px[i] = 0; }
// A line two pixels thick, for posts and plates.
function beam(s, a, b, c, c2) { s.line(a[0], a[1], b[0], b[1], c); s.line(a[0] + 1, a[1], b[0] + 1, b[1], c2 ?? c); }

// The scaffold: new pine poles at the two faces you see, a ledger and a deck at half height and
// one at the eaves. It stands in front of the walls.
function scaffold(s, o) {
  const P = s.P, { w, d, H } = o, top = H + 5, half = 12;
  const poles = [[-0.12, d + 0.34], [w * 0.5, d + 0.34], [w + 0.34, d + 0.34], [w + 0.34, d * 0.45], [w + 0.34, -0.12]];
  box(s, -0.12, d + 0.06, half - 1, w + 0.46, 0.28, 1, PINE, 3);          // the deck along the front
  box(s, w + 0.06, -0.12, half - 1, 0.28, d + 0.46, 1, PINE, 2);          // and along the side
  for (const [x, y] of poles) {
    const a = P(x, y, 0), b = P(x, y, top);
    s.rect(Math.round(a[0]), Math.round(b[1]), 1, Math.round(a[1] - b[1]), PINE[4]);
    s.rect(Math.round(a[0]) + 1, Math.round(b[1]), 1, Math.round(a[1] - b[1]), PINE[2]);
  }
  for (const z of [half + 1, H + 2]) {
    beam(s, P(-0.12, d + 0.34, z), P(w + 0.34, d + 0.34, z), PINE[4], PINE[2]);
    beam(s, P(w + 0.34, d + 0.34, z), P(w + 0.34, -0.12, z), PINE[3], PINE[1]);
  }
  // one brace across the front, the way scaffolds are tied
  s.line(...P(-0.12, d + 0.34, 2), ...P(w * 0.5, d + 0.34, half), PINE[3]);
}

/**
 * Every picture of your house, as raster buffers (no DOM): the finished one dark and lit, the
 * preview, and the build's frames, all the same size and anchor as house(o).
 *
 * :param o: The house (yoursHouse()).
 * :return: {full, lit, ghost, footings, frame, walls, roof, bbox}: roof marks the shingle
 *   pixels; bbox is the house's tight box from its anchor.
 */
export function houseSprites(o) {
  const full = house(o);
  const bare = house({ ...o, chimney: null });
  const tiled = house({ ...o, chimney: null, roof: 'tile' });
  // the roof's shingles are the only pixels a different roof changes
  const roof = new Uint8Array(bare.px.length);
  for (let i = 0; i < roof.length; i++) if (bare.px[i] && bare.px[i] !== tiled.px[i]) roof[i] = 1;
  const top = wallTop(o, bare);

  // 1. footings: the stone base course, and the floor on it
  const footings = blank(o);
  box(footings, -0.04, -0.04, 0, o.w + 0.08, o.d + 0.08, 3, STONE, 3);
  footings.outline(OUT);

  // 2. the timber frame: the house's own timbers, without plaster, glass, door, gable or roof;
  //    the back post and plates show through it; the scaffold stands in front
  const frame = blank(o);
  box(frame, -0.04, -0.04, 0, o.w + 0.08, o.d + 0.08, 3, STONE, 3);
  { const P = frame.P;
    beam(frame, P(0, 0, 3), P(0, 0, o.H), WOOD[2], WOOD[1]);
    beam(frame, P(0, 0, o.H), P(o.w, 0, o.H), WOOD[2], WOOD[1]);
    beam(frame, P(0, 0, o.H), P(0, o.d, o.H), WOOD[2], WOOD[1]); }
  for (let y = 0; y < bare.h; y++) for (let x = 0; x < bare.w; x++) {
    const i = y * bare.w + x, c = bare.px[i];
    if (!c || c === OUT || roof[i] || isPlaster(c) || isGlass(c)) continue;
    if (y < top(x) - 0.5) continue;
    const f = onLeftFace(o, bare, x, y);
    if (f && !isStone(c) && f[0] >= o.door.u - 1 && f[0] < o.door.u + o.door.w + 1 && f[1] < o.door.h + 1) continue;
    frame.px[i] = c;
  }
  scaffold(frame, o);
  frame.outline(OUT);

  // 3. walls and gable up, the roof still open: rafters over the inside, the scaffold still there
  const walls = blank(o);
  walls.px.set(bare.px);
  stripOutline(walls);
  for (let i = 0; i < roof.length; i++) if (roof[i]) walls.px[i] = INSIDE;
  { const P = walls.P, ov = o.ov ?? 0.3, xm = o.w / 2, zt = o.H + o.rh;
    const inRoof = (c) => (x, yy) => (roof[(yy | 0) * walls.w + (x | 0)] ? c : 0);
    for (let y = -ov + 0.12; y < o.d + ov; y += 0.24) {
      walls.line(...P(-ov, y, o.H - 1), ...P(xm, y, zt), inRoof(PINE[1]));
      walls.line(...P(o.w + ov, y, o.H - 1), ...P(xm, y, zt), inRoof(PINE[3]));
    }
    walls.line(...P(xm, -ov, zt - 1), ...P(xm, o.d + ov, zt - 1), inRoof(PINE[4])); }
  scaffold(walls, o);
  walls.outline(OUT);

  // 4. done, dark and lit (lit is how it stays: its owner has it open in this browser)
  const lit = house(o);
  for (const [x, y, f] of lit.glass) lit.set(x, y, at(LIT, 4 - f * 2.2));

  // the preview: the finished house, washed pale; its outline kept a little darker
  const ghost = house(o);
  for (let i = 0; i < ghost.px.length; i++) { const c = ghost.px[i]; if (c) ghost.px[i] = mix(c, PALE, c === OUT ? 0.08 : 0.34); }

  // the tight box around the house, for the pointer target and what hangs above it
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < full.h; y++) for (let x = 0; x < full.w; x++) if (full.px[y * full.w + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { full, ghost, footings, frame, walls, lit, roof, bbox: { x: x0 - full.ax, y: y0 - full.ay, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

// The plot's outline: a dashed line round the lot at ground level, 0.22 tile outside the stakes.
export function plotOutline(lot) {
  const { w, d } = lot, m = 0.22;
  const s = sprite(Math.ceil((w + d + 2 * m) * TW) + 10, Math.ceil((w + d + 2 * m) * TH) + 10, Math.ceil((d + m) * TW) + 5, Math.ceil(m * 2 * TH) + 5);
  const P = s.P, c = [[-m, -m], [w + m, -m], [w + m, d + m], [-m, d + m]];
  for (let i = 0; i < 4; i++) {
    const a = P(...c[i]), b = P(...c[(i + 1) % 4]);
    s.line(a[0], a[1] + 1, b[0], b[1] + 1, (x) => ((x >> 1) % 3 === 2 ? 0 : OUT));
    s.line(a[0], a[1], b[0], b[1], (x) => ((x >> 1) % 3 === 2 ? 0 : LINE));
  }
  return s;
}

// ------------------------------------------------------------ the lot on the page
/**
 * The lot on the street: its picture on the actors canvas, its HTML over the picture, and the
 * page's events, each handed to its LotControl. The street (street.js) calls layout(), placed(),
 * tick() and draw(); the page (js/front-door.js, js/lot-link.js) gives it the shop and where its
 * links go.
 */
export class Lot {
  /**
   * :param options: {shop, recorded, askable, go, edit, putOnline, job, ownAi}: the shop open in this
   *   browser ({name}) or null; the run's mode; whether the shop can be put on a job (part C);
   *   into the shop view (after the camera); "Edit your shop"; "Put your shop online";
   *   "Put your shop on a job" (part C); "Use your own AI" (part C).
   */
  constructor(options = {}) {
    this.control = new LotControl({ shop: options.shop || null, recorded: options.recorded, askable: options.askable, still });
    this.go = options.go;
    this.edit = options.edit;
    this.job = options.job;
    this.putOnline = options.putOnline;
    this.ownAi = options.ownAi;
    this.frozen = null;               // a fixed moment, for the developer's screenshots
    this.spr = null;
    this.street = null;
    this.box = null;
    this.R = null;
    this.look = null;
    this.sign = null;
    this.signKind = null;
    this.bring = false;
    this.marks = [];                  // when the motion reached each moment, for checks: [name, ms]
    const $ = (s) => document.querySelector(s);
    this.el = { hit: $('#lot-hit'), tip: $('#lot-tip'), go: $('#lot-go'), card: $('#lot-card'), title: $('#lot-card-title'), line: $('#lot-card-line'), how: $('#lot-card-how'), next: $('#lot-next'), rec: $('#lot-card-recorded'), cant: $('#lot-card-cant'), jobBtn: $('#lot-job'), online: $('#lot-online'), editLink: $('#lot-edit'), ownAi: $('#lot-own-ai'), close: $('#lot-card-close'), veil: $('#lot-veil'), world: $('#world') };
  }

  now() { return this.frozen ?? performance.now(); }
  /** grid: a CSS length on the street moved to a whole art pixel (as it is, before the first picture). */
  grid(v) { return this.R?.grid ? this.R.grid(v) : Math.round(v); }
  mark(name) { this.marks.push([name, Math.round(this.now() * 10) / 10]); }
  get built() { return this.control.built; }

  /** The run's mode is known: the recorded run says so on the card. */
  setRecorded(recorded) {
    this.control.recorded = Boolean(recorded);
    this.sync();
  }

  /** T28 part C: the shop can be asked on the board (its site is hosted in this browser), so
   *  the card offers "Put your shop on a job" ("See your shop on the board" with no AI model). */
  setAskable(askable) {
    this.control.askable = Boolean(askable);
    this.sync();
  }

  /** The page others can open (js/online-shop.js): the card offers to put it there, or its address. */
  setOnline(online) {
    this.control.setOnline(online);
    this.sync();
  }

  /** T28 fix D3: this browser can't run the shop's site (no service worker), so the card says
   *  so where the job would be; or the board has no work of the kinds it takes, with the words
   *  for that. */
  setUnhostable(unhostable, words = LotControl.WORDS.cant) {
    this.control.unhostable = Boolean(unhostable);
    if (this.el.cant) this.el.cant.textContent = words;
    this.sync();
  }

  // ---------------------------------------------------------- hooks the street calls
  /**
   * The layout for this window: your house joins the street's houses once it is built. ahead:
   * the layout as it will be once built (the picture painted ahead), with nothing here changed.
   */
  layout(L, ahead = false) {
    if (ahead) { L.houses.push(yoursHouse(L.lot)); L.lot.built = true; this.moveSign(L); return ['yours']; }
    this.lot = L.lot;
    this.o = yoursHouse(L.lot);
    this.spr = null;
    if (this.built) { L.houses.push(this.o); L.lot.built = true; this.moveSign(L); }
    this.stake = (L.signs || []).find((s) => s.handle === 'lot') || null;
    return this.built ? ['yours'] : [];
  }
  /** Built, your sign may stand on another spot than "Open a shop" (layout.js signBuilt). */
  moveSign(L) {
    const at = L.lot.signBuilt, sign = (L.signs || []).find((s) => s.handle === 'lot');
    if (at && sign) { sign.from = [sign.x, sign.y]; [sign.x, sign.y] = at; }
  }
  sprites() {
    if (!this.spr) {
      const s = houseSprites(this.o);
      const canvas = (b) => { const c = b.toCanvas(document.createElement('canvas')); c.ax = b.ax; c.ay = b.ay; return c; };
      this.spr = { bbox: s.bbox };
      for (const k of ['ghost', 'footings', 'frame', 'walls', 'full', 'lit']) this.spr[k] = canvas(s[k]);
      this.spr.plot = canvas(plotOutline(this.lot));
      this.spr.puff = [1, 2, 3].map((r) => canvas(puff(r)));
    }
    return this.spr;
  }
  /** The picture was drawn for a new size: lay the lot's HTML over it. */
  placed(R) {
    this.R = R;
    const { k, P } = R, b = this.sprites().bbox, [sx, sy] = P(this.o.x, this.o.y);
    // the house's body, from its footing to its ridge: the pointer target, before and after
    const box = { x: (sx + b.x) * k, y: (sy + b.y) * k, w: b.w * k, h: b.h * k };
    this.box = box;
    Object.assign(this.el.hit.style, { left: `${Math.round(box.x + box.w * 0.08)}px`, top: `${Math.round(box.y + box.h * 0.06)}px`, width: `${Math.round(box.w * 0.84)}px`, height: `${Math.round(box.h * 0.94)}px` });
    // grid: about a point on a whole art pixel, so every pixel stays on a device pixel when zoomed
    this.el.world.style.transformOrigin = `${R.grid(this.cameraX(box.x + box.w / 2))}px ${R.grid(box.y + box.h * 0.62)}px`;
    if (this.signKind === null) this.wireSign();
    // back from "Open my shop": the lot in view, and the clock starts with the street drawn
    if (this.bring) { this.bring = false; this.toLot(); }
    if (this.control.seq && this.control.seq.t0 === null) {
      // under the colour still: paint the street as it will be with your house, then start the clock
      if (!still()) this.street?.paintAhead(this.builtSignWidth());
      this.control.setStart(this.now());
      this.mark('street back');
    }
    if (!this.el.tip.hidden) this.placeAbove(this.el.tip, 10);
    if (!this.el.go.hidden) this.placeGo();
    this.placeNext();
    this.placeCard();
  }
  /**
   * Where the camera goes in, across the street: the house's middle; or as far right of it as keeps the
   * whole of the lot's sign in the picture when it is closest. The lot is the last one on the street,
   * and on a laptop the picture's edge cut "Open a shop" while the house was built (p37).
   */
  cameraX(middle) {
    const plank = document.querySelector('.sign[data-handle="lot"] .plank'), wide = this.el.world.clientWidth;
    if (!plank || !this.stake || !wide) return middle;
    const { k, P, n } = this.R, near = zoomStep(LotControl.ZOOM, n, LotControl.ZOOM);
    const right = P(this.stake.x, this.stake.y)[0] * k + plank.offsetWidth / 2;
    return near > 1 ? Math.max(middle, (right * near - (wide - 4 * k)) / (near - 1)) : middle;
  }
  /** Every frame, before the lot is drawn: the clock moves the sequence on; the camera and the colour follow. */
  tick() {
    const now = this.now();
    const events = this.control.step(now);
    // what an event changes (the street drawn again, the card, the view) waits until this frame is drawn
    if (events.length) queueMicrotask(() => this.apply(events));
    const look = this.control.look(now);
    this.look = look;
    const world = this.el.world, veil = this.el.veil;
    const scale = this.zoomed(look.scale);   // grid: a whole step
    world.style.transform = scale === 1 ? '' : `scale(${scale})`;
    // Blind review 12/15: while the camera is in close, the title and its line would sit over
    // the zoomed grass; they fade out until the street is whole again (street.css).
    document.querySelector('#sky')?.classList.toggle('is-away', look.scale !== 1 || look.veil !== null);
    if (look.veil === null) veil.hidden = true;
    else { veil.hidden = false; veil.style.opacity = look.veil.toFixed(3); }
  }
  /** grid: the zoom to draw for the one the clock asks for: a whole step of the street's n. */
  zoomed(scale) {
    this.scale = this.R ? zoomStep(scale, this.R.n, LotControl.ZOOM) : scale;
    return this.scale;
  }
  /** Draw what moves on the lot: the preview, a frame of the build, the dust. */
  draw({ g, blit, P, cover }) {
    if (!this.o) return;
    const look = this.look || this.control.look(this.now());
    const s = this.sprites(), o = this.o;
    const [sx, sy] = P(o.x, o.y);
    const front = { x: o.x + o.w - 0.05, y: o.y + o.d - 0.05 };
    const put = (c, dy = 0, alpha = 1) => {
      if (alpha <= 0) return;
      g.save(); g.globalAlpha = alpha; blit(c, sx, sy + dy); g.restore();
      // whatever stands in front of the lot (the conifer, the sign's post) is drawn again over it
      cover(c, sx, sy + dy, front);
    };
    if (look.plot > 0) {
      const [lx, ly] = P(this.lot.x, this.lot.y);
      g.save(); g.globalAlpha = look.plot; blit(s.plot, lx, ly); g.restore();
    }
    if (look.frame) put(s[look.frame]);
    if (look.alpha > 0) put(s.ghost, look.dy, look.alpha);
    const at = { left: [o.x - 0.1, o.y + o.d + 0.1], right: [o.x + o.w + 0.1, o.y + o.d * 0.5], door: [o.x + o.w * 0.5, o.y + o.d + 0.2] };
    for (const d of look.dust) {
      const [px, py] = P(...at[d.where]);
      blit(s.puff[d.size - 1], px + d.dir * d.q * 7, py - 1 - d.q * 4);
    }
  }

  // ---------------------------------------------------------- what an event changes
  apply(events) {
    for (const ev of events) {
      this.mark(ev);
      if (ev === 'go') { this.go?.(); continue; }
      if (ev === 'finish') {
        // the house joins the painted street; the lot's stakes go; its sign is hung
        this.wireSign();
        this.street?.light('yours');
        this.street?.rebuild();
        if (!still() && this.frozen === null && this.sign?.animate) {
          this.sign.animate([
            { transform: 'perspective(240px) rotateX(-82deg)', opacity: 0 },
            { opacity: 1, offset: 0.35 },
            { transform: 'perspective(240px) rotateX(10deg)', offset: 0.7 },
            { transform: 'none' },
          ], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        }
      }
      if (ev === 'note') {
        // "Your shop is open in this browser": a screen reader hears it, focus is on its title
        this.el.world.style.transform = '';
        this.sync();
        this.el.title.focus({ preventScroll: true });
      }
      if (ev === 'end') this.sync();
    }
  }

  // ---------------------------------------------------------- the visitor's side
  attach(street) {
    this.street = street;
    const { hit, go, card } = this.el;
    const c = this.control;
    // a mouse's press on the plot leaves focus where it was: the plot is hidden from assistive tech
    hit.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'touch') ev.preventDefault(); c.down(ev.pointerType); this.changed(); });
    document.addEventListener('pointerup', () => { if (c.pressed) { c.up(); this.changed(); } });
    hit.addEventListener('pointerenter', (ev) => { clearTimeout(this.graceT); c.enter(ev.pointerType, this.now()); this.changed(); });
    hit.addEventListener('pointerleave', (ev) => { if (c.leave(ev.pointerType, this.now())) this.startGrace(); this.changed(); });
    hit.addEventListener('click', (ev) => { if (!ownTab(ev)) return; ev.preventDefault(); this.act(c.clickPlot(this.now())); });
    go.addEventListener('click', (ev) => { if (!ownTab(ev)) return; ev.preventDefault(); this.act(c.clickGo()); });
    // a touch or a click anywhere else takes back a first touch, or closes a pinned card
    document.addEventListener('pointerdown', (ev) => {
      if (!this.shown() || ev.target?.closest?.('#lot-hit, #lot-go, #lot-card, .sign[data-handle="lot"]')) return;
      if (c.state === 'armed' || c.card?.pinned) { c.outside(this.now()); this.changed(); }
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !this.shown()) return;
      const back = c.escape(this.now());
      this.changed();
      if (back) this.backToSign();
    });
    this.el.close.addEventListener('click', () => { c.closeCard(); this.changed(); this.backToSign(); });
    // the pressed one goes along: Escape on the street's sheet gives focus back to it
    this.el.jobBtn.addEventListener('click', () => { c.closeCard(); this.changed(); this.job?.(this.el.jobBtn); });
    this.el.next?.addEventListener('click', () => { c.closeCard(); this.changed(); this.job?.(this.el.next); });
    this.el.editLink.addEventListener('click', (ev) => { if (!ownTab(ev)) return; ev.preventDefault(); c.closeCard(); this.changed(); this.edit?.(); });
    // before: into the shop view, at "Put your shop online"; once online: its page, in a new tab
    this.el.online?.addEventListener('click', (ev) => { if (this.control.online?.url || !ownTab(ev)) return; ev.preventDefault(); c.closeCard(); this.changed(); this.putOnline?.(); });
    this.el.ownAi.addEventListener('click', () => { c.closeCard(); this.changed(); this.ownAi?.(); });
    // the card stays while the pointer is on it; leaving it for the street closes it unless pinned
    card.addEventListener('pointerenter', (ev) => { clearTimeout(this.graceT); c.enter(ev.pointerType, this.now()); });
    card.addEventListener('pointerleave', (ev) => { if (c.leave(ev.pointerType, this.now())) this.startGrace(); });
    card.addEventListener('focusout', (ev) => {
      if (card.contains(ev.relatedTarget) || ev.relatedTarget === this.sign) return;
      c.grace(false);
      this.changed();
    });
    this.wireSign();
  }

  /** The street is on screen (not the board or the shop view). */
  shown() { return Boolean(this.el.world && this.el.world.getClientRects().length); }

  /** An action the control asked for. */
  act(action) {
    if (action === 'go') { this.leave(); return; }
    this.changed();
  }

  /** Something changed: the HTML follows, and the picture gets a frame. */
  changed() {
    this.sync();
    this.kick();
  }

  // The card closes GRACE ms after the pointer leaves the house, its sign and the card.
  startGrace() {
    clearTimeout(this.graceT);
    this.graceT = setTimeout(() => { this.control.grace(this.el.card.contains(document.activeElement)); this.sync(); }, LotControl.GRACE);
  }

  // The lot's sign: "Open a shop" (a link to the shop view) while the lot is empty; your name and
  // "in this browser" (a button that shows the card) once your house stands.
  wireSign() {
    const box = document.querySelector('.sign[data-handle="lot"]');
    if (!box) return;
    const c = this.control, view = c.signView();
    const old = box.querySelector('.plank');
    const span = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
    let plank;
    if (view.kind === 'link') {
      plank = document.createElement('a');
      plank.className = 'plank pine';
      plank.href = view.href;
      plank.append(span('who', view.who));
      plank.addEventListener('pointerdown', (ev) => { c.down(ev.pointerType); this.changed(); });
    } else {
      plank = document.createElement('button');
      plank.type = 'button';
      plank.className = 'plank pine is-yours';
      plank.setAttribute('aria-controls', 'lot-card');
      plank.setAttribute('aria-expanded', String(view.expanded));
      plank.setAttribute('aria-label', view.label);
      plank.append(span('who', view.who), span('dom', view.dom));
    }
    plank.addEventListener('click', (ev) => { if (view.kind === 'link' && !ownTab(ev)) return; ev.preventDefault(); this.act(c.clickSign()); });
    plank.addEventListener('focus', () => {
      if (this.refocus) return;
      let visible = true;
      try { visible = plank.matches(':focus-visible'); } catch { visible = true; }
      c.focusSign(visible, this.now());
      this.changed();
    });
    plank.addEventListener('blur', (ev) => {
      c.blurSign(this.now());
      if (c.built && !this.el.card.contains(ev.relatedTarget)) c.grace(false);
      this.changed();
    });
    plank.addEventListener('pointerenter', (ev) => { clearTimeout(this.graceT); c.enter(ev.pointerType, this.now()); this.changed(); });
    plank.addEventListener('pointerleave', (ev) => { if (c.leave(ev.pointerType, this.now())) this.startGrace(); this.changed(); });
    old?.replaceWith(plank);
    this.sign = plank;
    this.signKind = view.kind;
    this.R?.letter?.(plank);   // p2street2: its words in pixel letters (street.js letterPlank())
    // the tag, the touch button, the card and the plank come right after the sign, so Tab goes
    // from the sign into the card's buttons, then to what to do next
    box.after(...[this.el.tip, this.el.go, this.el.card, this.el.next].filter(Boolean));
    this.el.hit.classList.toggle('is-built', c.built);
    this.el.world.setAttribute('aria-label', c.streetLabel());
  }

  // How wide the sign will be once your house stands, in CSS pixels: the built plank, put in
  // place and measured, and the sign as it was put back, before anything is drawn.
  builtSignWidth() {
    const box = document.querySelector('.sign[data-handle="lot"]'), old = box?.querySelector('.plank');
    // grid: its laid-out width and height, unrounded and unzoomed (the street grows them to whole
    // art pixels); phase 2: the height too, for the board's shadow once it hangs from your house
    const size = (el) => { const cs = getComputedStyle(el); return { w: parseFloat(cs.width) || el.offsetWidth, h: parseFloat(cs.height) || el.offsetHeight }; };
    if (!old || !this.control.shop) return old ? size(old) : { w: 0, h: 0 };
    const plank = document.createElement('button');
    plank.type = 'button';
    plank.className = 'plank pine is-yours';
    for (const [cls, text] of [['who', this.control.shop.name], ['dom', LotControl.WORDS.where]]) { const s = document.createElement('span'); s.className = cls; s.textContent = text; plank.append(s); }
    old.replaceWith(plank);
    this.R?.letter?.(plank);   // p2street2: in pixel letters, as it will be
    const out = size(plank);
    plank.replaceWith(old);
    return out;
  }

  // Focus goes back to the sign after the card closes, without opening the card again.
  backToSign() {
    this.refocus = true;
    this.sign?.focus({ preventScroll: true });
    this.refocus = false;
  }

  /** The HTML over the picture, as the control says: the tag, the touch button, the sign, the card. */
  sync() {
    const c = this.control;
    if (!this.el.tip) return;
    const look = c.look(this.now());
    const view = c.signView();
    if (this.signKind !== null && view.kind !== this.signKind) this.wireSign();
    const tipWas = this.el.tip.hidden, goWas = this.el.go.hidden;
    this.el.tip.hidden = !look.tag;
    if (look.tag && tipWas) this.placeAbove(this.el.tip, 10);
    this.el.go.hidden = !look.go;
    if (look.go && goWas) this.placeGo();
    document.querySelector('.sign[data-handle="lot"]')?.classList.toggle('hover', Boolean(view.hover));
    if (view.kind === 'button') this.sign?.setAttribute('aria-expanded', String(view.expanded));
    this.renderNext(c.nextView());
    this.renderCard(c.cardView());
  }

  // What to do next with your shop: a plank under its sign.
  renderNext(words) {
    const next = this.el.next;
    if (!next) return;
    if (!words) {
      const had = next === document.activeElement;
      next.hidden = true;
      if (had) this.backToSign();
      return;
    }
    if (!next.hidden && next.textContent === words) return;
    next.textContent = words;
    next.hidden = false;
    this.placeNext();
  }

  // The card over your house: "Your shop is open in this browser" once, just built; "Your shop"
  // later. Part B offers "Edit your shop" only: the job comes with part C (askable).
  renderCard(view) {
    const card = this.el.card;
    if (!view) { card.hidden = true; return; }
    const W = LotControl.WORDS;
    this.el.title.textContent = view.title;
    card.dataset.kind = view.kind;
    this.el.line.hidden = !view.line;
    if (this.el.how) this.el.how.hidden = !view.how;
    this.el.rec.hidden = !view.recorded;
    if (this.el.cant) this.el.cant.hidden = !view.cant;
    this.el.jobBtn.hidden = !view.job;
    this.el.jobBtn.textContent = view.job || W.job;
    this.renderOnline(view.online);
    this.el.editLink.hidden = !view.edit;
    this.el.ownAi.hidden = !view.ownAi;
    this.el.close.hidden = !view.close;
    const wasHidden = card.hidden;
    card.hidden = false;
    this.placeCard();
    if (wasHidden && !still() && this.frozen === null && card.animate) {
      const sheet = card.dataset.place === 'sheet';
      card.animate([{ opacity: sheet ? 1 : 0, translate: sheet ? '0 100%' : '0 4px' }, { opacity: 1, translate: '0 0' }], { duration: sheet ? 240 : 180, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    }
  }

  // The card's way to the page others can open: a plank before it is there, its address after.
  renderOnline(online) {
    const link = this.el.online;
    if (!link) return;
    link.hidden = !online;
    if (!online) return;
    link.textContent = online.words;
    link.href = online.url || LotControl.WORDS.href;
    link.classList.toggle('wood', !online.url);
    link.classList.toggle('example', Boolean(online.url));
    if (online.url) { link.target = '_blank'; link.rel = 'noopener'; } else { link.removeAttribute('target'); link.removeAttribute('rel'); }
  }

  // Where a tag, a button or the card can go: the first of a few places that stays inside the
  // street and clear of every other sign, the notice board's question and the guildmaster's line
  // (the same rule as his bubble, street.js placeSay); if none is clear, the one that covers least.
  placeFree(el, tries, { house = false } = {}) {
    if (!el || !this.box) return;
    const over = el.parentElement, o = over.getBoundingClientRect();
    if (el !== this.el.card) this.R?.fit?.(el);   // grid: the tag and the button grown to whole art pixels
    const W = over.clientWidth, Hh = over.clientHeight, w = el.offsetWidth, h = el.offsetHeight;
    const keep = [...document.querySelectorAll('.sign:not([hidden]) .plank, #pinboard .q, #lot-next:not([hidden])')]
      .filter((n) => n !== el).map((n) => { const r = n.getBoundingClientRect(), m = el === this.el.next && n === this.sign ? 0 : 6; return [r.left - o.left - m, r.top - o.top - m, r.right - o.left + m, r.bottom - o.top + m]; });   // 6px clear of each; the plank hangs close under its own sign
    // the card never covers the house it is about: its whole body, with a margin (blind review
    // 12/15: "Your shop is open in this browser" covered the new house's lower part)
    const b0 = this.box, onHouse = house
      ? ([x, y]) => x < b0.x + b0.w + 12 && x + w > b0.x - 12 && y < b0.y + b0.h + 12 && y + h > b0.y - 12
      : () => false;
    const foot = el === this.el.next ? 0 : 8;   // the plank may stand at the picture's foot, under a phone's sign
    const fits = ([x, y]) => x >= 8 && y >= 8 && x + w <= W - 8 && y + h <= Hh - foot;
    const overlap = ([x, y]) => keep.reduce((sum, [l, t, r, b]) => sum + Math.max(0, Math.min(x + w, r) - Math.max(x, l)) * Math.max(0, Math.min(y + h, b) - Math.max(y, t)), 0);
    const clampX = (x) => Math.max(8, Math.min(W - w - 8, x));
    const spots = tries(w, h).map(([x, y]) => [clampX(x), y]);
    // first the places clear of the house; among them, the first clear of everything else, or
    // the one that covers least
    const inside = spots.filter(fits);
    const clear = inside.filter((p) => !onHouse(p));
    const pool = clear.length ? clear : inside;
    const spot = pool.find((p) => overlap(p) === 0) || [...pool].sort((a, b) => overlap(a) - overlap(b))[0] || spots[0];
    el.style.transform = `translate(${this.grid(spot[0])}px, ${this.grid(spot[1])}px)`;   // grid
    // the card hangs from the sign when it is right under it: a string under each end of the plank
    const sg = el === this.el.card && spot === spots[0] ? this.lotSignBox() : null;
    if (el === this.el.card) el.dataset.place = sg ? 'sign' : 'free';
    if (sg) {
      el.style.setProperty('--s1', `${this.grid(sg.x - this.grid(spot[0]) + 10)}px`);
      el.style.setProperty('--s2', `${this.grid(sg.x + sg.w - this.grid(spot[0]) - 12)}px`);
    }
  }
  // the lot's sign, by layout: its box only moves, while the plank itself may be swinging
  lotSignBox() {
    const box = document.querySelector('.sign[data-handle="lot"]'), plank = box?.querySelector('.plank'), over = this.el.card.parentElement;
    if (!plank || !over) return null;
    const r = box.getBoundingClientRect(), o = over.getBoundingClientRect();
    const scale = this.scale && this.scale !== 1 ? this.scale : 1;   // grid: the zoom drawn
    return { x: (r.left - o.left) / scale + plank.offsetLeft, y: (r.top - o.top) / scale + plank.offsetTop, w: plank.offsetWidth, h: plank.offsetHeight };
  }
  // a tag: over the house's ridge, or beside it
  placeAbove(el, gap) {
    const b = this.box;
    this.placeFree(el, (w, h) => [[b.x + b.w / 2 - w / 2, b.y - h - gap], [b.x - w - gap, b.y + b.h * 0.25], [b.x + b.w + gap, b.y + b.h * 0.25]]);
  }
  // the touch button: over the preview or beside it, never on it
  placeGo() {
    const b = this.box;
    if (!b) return;
    this.placeFree(this.el.go, (w, h) => [
      [b.x + b.w / 2 - w / 2, b.y - h - 6],
      [b.x - w - 8, b.y + b.h * 0.45 - h / 2],
      [b.x + b.w + 8, b.y + b.h * 0.45 - h / 2],
      [b.x + b.w / 2 - w / 2, b.y + b.h + 6],
    ], { house: true });
  }
  // the plank with what to do next: under your sign, on the same stake; or beside the sign, or
  // over the house
  placeNext() {
    const next = this.el.next, sg = this.box && next && !next.hidden ? this.lotSignBox() : null;
    if (!sg) return;
    const b = this.box, foot = sg.y + sg.h, high = next.parentElement.clientHeight;
    const x = this.stake ? this.R.P(this.stake.x, this.stake.y)[0] * this.R.k : sg.x + sg.w / 2;
    this.placeFree(next, (w, h) => [
      // at the foot of a small phone's street, as far down as the picture goes
      [x - w / 2, Math.max(foot, Math.min(foot + 2 * this.R.k, high - h))],
      [sg.x - w - 8, sg.y + sg.h - h],
      [b.x + b.w / 2 - w / 2, b.y - h - 6],
    ]);
  }
  // the card: on a phone, a sheet along the bottom of the screen (the house stays in view above
  // it); on a wide screen, hung from your sign on two strings, or over the house, or beside it
  placeCard() {
    const card = this.el.card;
    if (!card || card.hidden || !this.box) return;
    if (this.R?.mode === 'tall') {
      card.dataset.place = 'sheet'; card.style.transform = '';
      // keep your sign and your house in sight above the sheet (WCAG 2.4.11; blind review 12/15):
      // scroll the street up if the sheet would cover either
      const sign = document.querySelector('.sign[data-handle="lot"]')?.getBoundingClientRect();
      const top = card.parentElement ? card.parentElement.getBoundingClientRect().top : null;
      const houseBottom = top === null ? 0 : top + this.box.y + this.box.h;
      const lowest = Math.max(sign ? sign.bottom : 0, houseBottom);
      const over = lowest ? lowest - (innerHeight - card.offsetHeight - 12) : 0;
      if (over > 0) scrollBy({ top: over, behavior: still() || this.frozen !== null ? 'instant' : 'smooth' });
      return;
    }
    const b = this.box, sg = this.lotSignBox();
    this.placeFree(card, (w, h) => [
      ...(sg ? [[sg.x - 6, sg.y + sg.h + 12]] : []),
      [b.x + b.w / 2 - w / 2, b.y - h - 12],
      [b.x - w - 12, b.y + b.h * 0.1],
      [b.x + b.w + 12, b.y + b.h * 0.1],
      ...(sg ? [[sg.x + sg.w - w + 6, sg.y - h - 12]] : []),
      // under the house, then left of it at its foot: clear of it when the places above are not
      [b.x + b.w / 2 - w / 2, b.y + b.h + 12],
      [b.x - w - 12, b.y + b.h - h],
    ], { house: true });
  }
  // Back from the shop view: the lot in the window. On a wide screen the whole street is the
  // window; on a phone the lot is far down the street.
  toLot() {
    if (!this.box || !this.R) return;
    if (this.R.mode === 'wide') { scrollTo({ top: 0, behavior: 'instant' }); return; }
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const y = scrollY + stage.top + this.box.y + this.box.h / 2;
    scrollTo({ top: Math.max(0, Math.round(y - innerHeight * 0.38)), behavior: 'instant' });
  }

  // ---------------------------------------------------------- into the lot, and back
  // Into the lot: the camera moves in, the shop view's colour comes up, then the view changes
  // (the control's "go" event, on the same clock).
  leave() {
    const how = this.control.startLeave(this.now());
    if (!how) return;
    this.mark('press');
    this.sync();
    if (how === 'now') { this.mark('go'); this.go?.(); return; }
    this.kick();
  }
  /** The shop view took the street's place: the lot is at rest, the camera back. */
  rest() {
    this.control.rest();
    this.el.world.style.transform = '';
    this.el.veil.hidden = true;
    this.sync();
  }
  /**
   * "Open my shop" succeeded in this tab: the street comes back close on the lot (scale 1.45,
   * under the shop view's colour, so it never shows unzoomed), the house is built, the camera
   * pulls back, the sign is hung, and the card says so. Under reduced motion, the end at once.
   * Call it after the street view is shown.
   *
   * :param shop: {name}.
   */
  returnAndBuild(shop) {
    this.marks = [];
    this.mark('open');
    this.bring = true;
    const events = this.control.startReturn(shop, null);
    if (events.length) {
      // reduced motion: "finish" draws the street again with the house (and brings the lot into
      // view), then "note" shows the card
      this.apply(events);
      return;
    }
    this.el.veil.hidden = false;
    this.el.veil.style.opacity = '1';
    this.el.world.style.transform = `scale(${this.zoomed(LotControl.ZOOM)})`;   // grid
    this.sync();
    this.kick();
  }
  /**
   * The shop as it is in this browser now, with no animation: a reload, a save (the sign renamed),
   * a removal (the lot empty again), another tab's change.
   *
   * :param shop: {name}, or null.
   */
  setShop(shop) {
    this.control.setShop(shop);
    this.wireSign();
    this.sync();
    this.street?.rebuild();
  }

  // ---------------------------------------------------------- the clock
  // Ask the street for frames while something moves; under reduced motion, or frozen, draw once.
  kick() {
    if (!this.street) return;
    if (still() || this.frozen !== null) { this.street.paint(); return; }
    this.street.wake();
  }
  /** For the developer's screenshots (?debug): stop the lot's clock at a moment, and draw it. */
  freeze(at) { this.frozen = at; this.sync(); this.kick(); }
  thaw() { this.frozen = null; this.kick(); }
}
