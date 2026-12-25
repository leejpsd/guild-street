// The street's one source of scale (design/quest-board plan, phase 1: "every pixel the same
// size"). No DOM: street.js asks it for the window's scale and draws with what it returns; the
// lot (lot.js) asks it for the camera's zoom steps; tests/pixel-scale.test.mjs checks it in Node.
//
// The rule:
// - One art pixel is n device pixels, n a whole number, everywhere on the first screen: the
//   canvas (its buffer is exactly the picture's size times n, shown at that size divided by the
//   device pixel ratio, so the browser never scales it), and every pixel-drawn part of the page
//   (the address boards, the notice board's paper, the wooden planks, the guildmaster's line),
//   which are drawn in whole multiples of --px, one art pixel in CSS pixels (n / dpr).
// - Everything sits on that grid: the canvas at the page's origin, the parts at whole art pixels
//   from it, so their edges fall on device pixels and line up with the picture's pixels.
// - n is the largest whole number at which the street fits the window: the layout's core (the
//   designer's frame) at the scale it fits, or one step larger when everything that must be seen
//   (keepBox(): the five houses, the lot, the notice board, the guildmaster) still fits with a
//   margin. The window's spare room is never filled by stretching the picture: the picture is
//   painted larger (more grass, more sky), so there are no bars.
// - The camera's zoom into the lot moves in whole steps of n (zoomStep()), so the picture keeps
//   its pixels while it is close.
// - D1 (pre-deploy QA 12/17), which street a window gets (modeFor()): the wide street only where
//   the whole of it fits across the window at an art pixel of at least MIN_K.wide; a desktop window
//   narrower than that (about 900 to 1271 CSS px at 100%, where n 2 was kept with the board and
//   "Open a shop" cut off the sides) gets the tall street, which runs down the page, at the largest
//   n at which its board, the guildmaster and "Ask the guildmaster" (boardBox()) are under the sky
//   in the first screen. A wide window too short for the whole street gets a picture taller than
//   the window, so what is under the fold is a scroll away, with the board in the first screen.

import { house, tallyHouse, questBoard, lotMarks, projector } from './world.js';

// Art pixels of margin around the things that must be seen: left and right, top, bottom. A phone's
// street (the tall layout) is framed tighter by its own design: its core leaves about 5 art pixels
// each side of the houses.
export const MARGIN = Object.freeze({ wide: Object.freeze({ x: 8, top: 6, bottom: 6 }), tall: Object.freeze({ x: 2, top: 0, bottom: 0 }) });
// The smallest art pixel, in CSS pixels, a window falls back to when nothing fits (wide), and on a
// phone. Below these the address boards' words cover the picture.
export const MIN_K = Object.freeze({ wide: 1.5, tall: 1 });
// The guildmaster's sprite from where he stands (folk.js guildmasterBig: 26 by 44, drawn up from his feet).
const GM_BOX = [-12, -44, 14, 2];

/**
 * The sky's height in CSS pixels for a window: a band of 17% of its height, 124 to 176px, on a
 * wide screen. On a phone's street the title and its line stand in it, and both the title's
 * letters and the hedge at its foot grow with the art pixel: 128px holds them on a phone, and a
 * tablet, whose art pixel is 2.5 to 3.5 CSS pixels, has a taller sky (p44: at 768 and 820 the line
 * ran into the hedge). Under 600 the line takes two rows, a row (20px) more.
 *
 * :param mode: "wide" or "tall".
 * :param vh: The window's height in CSS pixels.
 * :param vw: The window's width in CSS pixels (the tall street only).
 * :param k: The art pixel in CSS pixels (the tall street only).
 * :return: The height.
 */
export function skyFor(mode, vh, vw, k) {
  if (mode === 'wide') return Math.round(Math.min(176, Math.max(124, vh * 0.17)));
  return Math.max(128, Math.round(60 + 32 * k + (vw < 600 ? 20 : 0)));
}

/**
 * The box around everything on the street that must stay in view, in art pixels from the
 * camera's origin (the projector's (0, 0)): every house (Tally House and your own, once built),
 * the lot's stakes, the quest board with its roof, lantern and legs, and the guildmaster. Measured on the
 * sprites themselves, placed as paintMarket() places them.
 *
 * :param L: A layout (layoutFor(), after the lot has had its say).
 * :return: [x0, y0, x1, y1], x1 and y1 exclusive.
 */
export function keepBox(L) {
  return boxOf(L, true);
}

/**
 * D1: the box around the quest board (its roof, lantern and legs, "Ask the guildmaster" hung under
 * its foot beam) and the guildmaster beside it, in art pixels from the camera's origin: what must
 * be in the first screen, the visitor's one thing to do.
 *
 * :param L: A layout (layoutFor()).
 * :return: [x0, y0, x1, y1], x1 and y1 exclusive.
 */
export function boardBox(L) {
  return boxOf(L, false);
}

// R3 (pre-deploy QA recheck 12/17): "Open a shop" is HTML on a stake, wider than the stake's own
// sprite: the board is LOT_SIGN_W art pixels wide at every art pixel size (street.js measures it;
// 136 CSS px at 2 CSS px, 163 at 2.4, 204 at 3), centred on the stake. keepBox() holds the stake,
// not the board, so at 1272 to 1273 CSS px at 100% the board's right side (and its shadow) was
// 1 to 2px off the window. The wide street keeps SIGN_MARGIN art pixels of window to the board's right.
export const LOT_SIGN_W = 68;
export const SIGN_MARGIN = 2;

/**
 * R3: where the lot's board hangs, across the street's picture, in art pixels from the camera's
 * origin: [x0, x1), x1 exclusive. Null where the layout has no board on a stake (the tall street's
 * is inside its houses' width, and is not asked for).
 *
 * :param L: A layout (layoutFor()).
 * :return: [x0, x1] or null.
 */
export function signBox(L) {
  const sg = (L.signs || []).find((s) => s.handle === 'lot' && Number.isFinite(s.x));
  if (!sg) return null;
  const { P } = projector(0, 0);
  const sx = Math.round(P(sg.x, sg.y)[0]), half = Math.floor(LOT_SIGN_W / 2);
  return [sx - half, sx - half + LOT_SIGN_W];
}

function boxOf(L, all) {
  const { P } = projector(0, 0);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (spr, x, y) => {
    const [sx, sy] = P(x, y);
    const ox = Math.round(sx - spr.ax), oy = Math.round(sy - spr.ay);
    for (let j = 0; j < spr.h; j++) for (let i = 0; i < spr.w; i++) {
      if (!spr.px[j * spr.w + i]) continue;
      if (ox + i < x0) x0 = ox + i;
      if (ox + i + 1 > x1) x1 = ox + i + 1;
      if (oy + j < y0) y0 = oy + j;
      if (oy + j + 1 > y1) y1 = oy + j + 1;
    }
  };
  if (all) for (const h of L.houses || []) add(house(h), h.x, h.y);
  if (all && L.tally) add(tallyHouse(L.tally), L.tally.x, L.tally.y);
  if (L.board) add(questBoard(L.board.spec), L.board.x, L.board.y);
  if (all && L.lot && !L.lot.built) add(lotMarks(L.lot.w, L.lot.d), L.lot.x, L.lot.y);
  if (L.gm) {
    const [gx, gy] = P(...L.gm);
    x0 = Math.min(x0, Math.round(gx) + GM_BOX[0]); y0 = Math.min(y0, Math.round(gy) + GM_BOX[1]);
    x1 = Math.max(x1, Math.round(gx) + GM_BOX[2]); y1 = Math.max(y1, Math.round(gy) + GM_BOX[3]);
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/**
 * --px: one art pixel in CSS pixels, as a CSS length. Rounded up in the sixth decimal, so a border
 * of 1.333334px on a 3x screen is 4 device pixels, never 3 (browsers round a border's width
 * down to whole device pixels).
 */
export function pxLength(n, dpr) {
  return `${Math.ceil((n / dpr) * 1e6) / 1e6}px`;
}

/**
 * A length in whole art pixels, in CSS pixels: units * n / dpr, so units * n device pixels.
 */
export function artToCss(units, n, dpr) {
  return (units * n) / dpr;
}

/**
 * A CSS length moved to the nearest whole art pixel (a multiple of n device pixels).
 */
export function snapCss(v, n, dpr) {
  return (Math.round((v * dpr) / n) * n) / dpr;
}

/**
 * A CSS length grown to the next whole art pixel, for a box whose size comes from its words
 * (within a fiftieth of an art pixel it is taken as already whole: layout rounds lengths).
 */
export function ceilCss(v, n, dpr) {
  return (Math.ceil((v * dpr) / n - 0.02) * n) / dpr;
}

// D1: the width from which a window can have the wide street, in CSS pixels (below it, a phone's).
export const WIDE_FROM = 900;

/**
 * D1 (pre-deploy QA 12/17): which street a window gets. The wide street where its whole width (the
 * five houses, the lot, the board and the guildmaster, with their margin) fits across the window at
 * an art pixel of at least MIN_K.wide CSS pixels, n whole; else the tall street, which runs down the
 * page. Before, a window from 900 to about 1271 CSS px wide at 100% kept the wide street at n 2 and
 * lost the board's left side (the example note off the window) and "Open a shop" off the right.
 *
 * :param o: {vw, vh, dpr, core, focus, keep, sign}: the window, and the wide layout's core, focus,
 *   keepBox() and (R3) signBox().
 * :return: 'wide' or 'tall'.
 */
export function modeFor(o) {
  if (!(o.vw >= WIDE_FROM)) return 'tall';
  if (!o.keep) return 'wide';
  return chooseScale({ ...o, mode: 'wide', head: null }).across ? 'wide' : 'tall';
}

/**
 * Whether the window outgrew the picture drawn for it: the picture is shorter than the street's box,
 * which is never less than the window (street.css, .stage min-height), so an empty band shows under
 * the scene. Drawn again, it fits.
 *
 * :param box: The height of the street's box, in CSS pixels.
 * :param picture: The height of the picture, in CSS pixels, or 0 before the first is drawn.
 * :return: True when it is to be drawn again.
 */
export function outgrown(box, picture) {
  return picture > 0 && box - picture > 1;
}

/**
 * The scale and the picture for a window.
 *
 * :param o: {vw, vh, dpr, mode, core, focus, top, keep, head}: the window in CSS pixels and its
 *   device pixel ratio; 'wide' (the street under a band of sky, the whole street in the window) or
 *   'tall' (a phone, or a window too narrow for the wide street, modeFor(): the street runs down the
 *   page); the layout's core (art pixels that frame the street), focus and top (tall); keepBox(),
 *   or null; boardBox(), or null (D1); and signBox(), or null (R3, the wide street only).
 * :return: {mode, n, k, dpr, px, W, H, cam, skyH, skyCss, fits, across, first}: n device pixels
 *   per art pixel; k = n / dpr, the art pixel in CSS pixels; px, --px; the picture's size in art
 *   pixels (it covers the window, or on a phone the window's width; D1: taller than a wide window
 *   too short for the whole street); where the projector's origin is in the picture; the sky in art
 *   pixels and in CSS pixels; whether keep fits the window; whether it fits across (D1); whether the
 *   board is in the first screen (D1, true without head).
 */
export function chooseScale(o) {
  const { vw, vh, mode, core } = o;
  const dpr = o.dpr > 0 ? o.dpr : 1;
  const focus = o.focus || [0, 0], keep = o.keep || null, head = o.head || null;
  const wide = mode === 'wide';
  const sign = wide ? o.sign || null : null;   // R3
  const fitCore = wide ? Math.min(vw / core[0], (vh - skyFor(mode, vh)) / core[1]) : vw / core[0];
  const nCore = Math.max(1, Math.floor(fitCore * dpr + 1e-6));
  const nMin = Math.max(1, Math.ceil(MIN_K[wide ? 'wide' : 'tall'] * dpr - 1e-6));
  const m = MARGIN[wide ? 'wide' : 'tall'];
  // D1: the tall street in a window as wide as a desktop's (modeFor()): the art pixel the wide street
  // had there (its least: such a window is too narrow for a larger one), so the board view, which
  // takes the street's art pixel, is drawn exactly as before (a smaller one, tried for short windows,
  // cut the board view's recorded-run band at 1px). The board, the guildmaster and "Ask the
  // guildmaster" are then under the sky in the first screen of a window at least 692 CSS px tall
  // where the art pixel is 2 CSS px (100%, 150%), 580 at 1.6 (125%), 551 at 1.5 (200%) (first,
  // below); in a shorter one the rest of the board is a scroll down. A phone's street is chosen as
  // before.
  const desk = !wide && vw >= WIDE_FROM;
  const least = Math.max(nMin, Math.ceil(MIN_K.wide * dpr - 1e-6));

  // Where the projector's origin goes for a scale: the old composition (centred across; on a wide
  // screen the core centred under the sky, 6 art pixels low), moved only as far as keeping every
  // must-see thing inside the window takes.
  const place = (n) => {
    const k = n / dpr, Wv = vw / k, Hv = vh / k;
    const skyCss = skyFor(mode, vh, vw, k), skyH = Math.round(skyCss / k);
    const W = Math.ceil(Wv) + 1;
    let H = wide ? Math.ceil(Hv) + 1 : core[1] + skyH;
    let cx = Math.round(Wv / 2 - focus[0]);
    let cy = Math.round(wide ? skyH + (H - skyH) / 2 + 6 + focus[1] : skyH + (o.top ?? 30) + focus[1]);
    let across = true, down = true;
    if (keep) {
      // R3: the wide street's board "Open a shop" is inside the window too (its right side may pass the keep box's)
      const lo = Math.ceil(m.x - keep[0]);
      let hi = Math.floor(Wv - m.x - keep[2]);
      if (sign) hi = Math.min(hi, Math.floor(Wv - SIGN_MARGIN - sign[1]));
      if (lo <= hi) cx = Math.min(hi, Math.max(lo, cx)); else across = false;
      if (wide) {
        const top = Math.ceil(m.top - keep[1]), bottom = Math.floor(Hv - m.bottom - keep[3]);
        if (top <= bottom) cy = Math.min(bottom, Math.max(top, cy));
        else {
          // D1: a window too short for the whole street: the street's top under its margin, or as
          // high as keeps the board in the first screen, and the picture taller than the window, to
          // the street's foot and its margin, so the rest is a scroll down, never cut off
          down = false;
          cy = top;
          if (head) cy = Math.max(Math.ceil(m.top - head[1]), Math.min(cy, Math.floor(Hv - m.bottom - head[3])));
          H = Math.max(H, cy + keep[3] + m.bottom + 1);
        }
      }
    }
    // D1: the board's foot (with "Ask the guildmaster" and the guildmaster) above the window's foot
    const first = !head || (cy + head[3] + MARGIN.wide.bottom) * k <= vh + 1e-6;
    return { mode, n, k, dpr, px: pxLength(n, dpr), W, H, cam: [cx, cy], skyH, skyCss, fits: across && down, across, first };
  };

  if (!keep) return place(Math.max(nCore, nMin));
  if (desk) return place(least);
  for (let n = nCore + 1; n >= nMin; n--) {
    const z = place(n);
    if (z.fits) return z;
  }
  // D1: nothing fits whole (a short window): the largest n at which the street fits across, with
  // the board in the first screen if one does; else as before
  let wider = null;
  for (let n = Math.max(nCore, nMin); n >= nMin; n--) {
    const z = place(n);
    if (z.across && z.first) return z;
    if (z.across && !wider) wider = z;
  }
  return wider || place(Math.max(nCore, nMin));
}

/**
 * The camera's zoom at a whole step: m / n, m a whole number, so an art pixel is m device
 * pixels while the camera is close. 1 stays 1; Z (the lot's full zoom) is the nearest step to
 * it, at least one step in; what lies between moves through the steps between.
 *
 * :param scale: The zoom the lot's clock asks for, from 1 to Z.
 * :param n: Device pixels per art pixel at rest.
 * :param Z: The full zoom (LotControl.ZOOM).
 * :return: The zoom to draw.
 */
export function zoomStep(scale, n, Z) {
  if (!(scale > 1) || !(Z > 1) || !(n >= 1)) return 1;
  const top = Math.max(n + 1, Math.round(Z * n));
  const q = Math.min(1, Math.max(0, (scale - 1) / (Z - 1)));
  return (n + Math.round(q * (top - n))) / n;
}
