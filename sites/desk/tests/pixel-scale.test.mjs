// Checks the street's one source of scale (street/scale.js; design/quest-board plan, phase 1,
// "every pixel the same size"): for a window and its device pixel ratio, the whole number n of
// device pixels per art pixel, the picture that covers the window, where the street sits in it,
// the lot camera's zoom steps, and the CSS lengths that keep the page's pixel-drawn parts on the
// same grid. The screens are the brief's (1440x900 at 1 and 2, 1366x768, 1536x864 and 1920x1080,
// 2560x1440, 390x844 and 360x800 at 3); qa/pixel-scale/ measures the same screens in a browser.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chooseScale, keepBox, zoomStep, pxLength, artToCss, snapCss, ceilCss, skyFor, MARGIN, MIN_K } from "../street/scale.js";
import { layoutFor } from "../street/layout.js";
import { projector } from "../street/world.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";

const SHOPS = StreetPanel.shops(MEMBERS);
const LAYOUT = { wide: layoutFor("wide", SHOPS), tall: layoutFor("tall", SHOPS) };
const KEEP = { wide: keepBox(LAYOUT.wide), tall: keepBox(LAYOUT.tall) };
const scaleFor = (vw, vh, dpr, keep = true) => {
  const mode = vw >= 900 ? "wide" : "tall", L = LAYOUT[mode];
  return chooseScale({ vw, vh, dpr, mode, core: L.core, focus: L.focus, top: L.top, keep: keep ? KEEP[mode] : null });
};
// [width, height, ratio, n]: the brief's screens, and the n each gets. Phase 3 (design/quest-board/
// p2street): the quest board is wider (the lantern at its left is the street's left edge, 345 art
// pixels from the middle, was 280), so at 1440x900@2 the street fits at n 4 (2 CSS px an art pixel,
// as at @1), not 5; the video's 1536x864@1.25 keeps n 3.
const SCREENS = [
  [1440, 900, 1, 2], [1440, 900, 2, 4], [1366, 768, 1, 2], [1366, 768, 1.25, 2], [1536, 864, 1.25, 3],
  [1920, 1080, 1, 3], [2560, 1440, 1, 4], [390, 844, 3, 4], [360, 800, 3, 4],
];
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test("every screen gets a whole number of device pixels per art pixel, the art pixel n / dpr CSS pixels", () => {
  for (const [vw, vh, dpr, n] of SCREENS) {
    const z = scaleFor(vw, vh, dpr);
    assert.equal(z.n, n, `${vw}x${vh}@${dpr}`);
    assert.ok(Number.isInteger(z.n) && z.n >= 1);
    assert.ok(near(z.k, z.n / dpr));
    assert.equal(z.mode, vw >= 900 ? "wide" : "tall");
    assert.ok(z.fits, `${vw}x${vh}@${dpr}: what must be seen does not fit`);
  }
});

test("the picture's buffer is exactly its size times n, shown at that many device pixels; it covers the window", () => {
  for (const [vw, vh, dpr] of SCREENS) {
    const z = scaleFor(vw, vh, dpr);
    assert.ok(Number.isInteger(z.W) && Number.isInteger(z.H));
    // street.js: canvas.width = W * n, style.width = artToCss(W, n, dpr): no scaling by the browser
    assert.ok(near(artToCss(z.W, z.n, dpr) * dpr, z.W * z.n, 1e-6));
    assert.ok(near(artToCss(z.H, z.n, dpr) * dpr, z.H * z.n, 1e-6));
    // no bars: the painted picture is at least the window (a phone's street runs down the page)
    assert.ok(artToCss(z.W, z.n, dpr) >= vw, `${vw}x${vh}@${dpr}: the picture is narrower than the window`);
    if (z.mode === "wide") assert.ok(artToCss(z.H, z.n, dpr) >= vh, `${vw}x${vh}@${dpr}: the picture is shorter than the window`);
    assert.ok(Number.isInteger(z.cam[0]) && Number.isInteger(z.cam[1]), "the projector's origin is on a whole art pixel");
    assert.equal(z.skyCss, skyFor(z.mode, vh, vw, z.k));
    assert.equal(z.skyH, Math.round(z.skyCss / z.k));
  }
});

test("the five houses, the lot, the board and the guildmaster stay in the window, with the margin", () => {
  for (const [vw, vh, dpr] of SCREENS) {
    const z = scaleFor(vw, vh, dpr), keep = KEEP[z.mode], m = MARGIN[z.mode];
    const Wv = vw / z.k, Hv = vh / z.k;
    const [x0, y0, x1, y1] = [z.cam[0] + keep[0], z.cam[1] + keep[1], z.cam[0] + keep[2], z.cam[1] + keep[3]];
    assert.ok(x0 >= m.x && x1 <= Wv - m.x + 1e-9, `${vw}x${vh}@${dpr}: across ${x0}..${x1} of ${Wv}`);
    if (z.mode === "wide") assert.ok(y0 >= m.top && y1 <= Hv - m.bottom + 1e-9, `${vw}x${vh}@${dpr}: down ${y0}..${y1} of ${Hv}`);
  }
});

test("n is the largest that fits: one step larger cuts what must be seen", () => {
  for (const [vw, vh, dpr] of SCREENS) {
    const z = scaleFor(vw, vh, dpr), mode = z.mode, keep = KEEP[mode], m = MARGIN[mode];
    const k = (z.n + 1) / dpr, Wv = vw / k, Hv = vh / k;
    const across = keep[2] - keep[0] + 2 * m.x <= Wv;
    const down = mode === "tall" || keep[3] - keep[1] + m.top + m.bottom <= Hv;
    assert.ok(!(across && down), `${vw}x${vh}@${dpr}: n ${z.n + 1} would fit too`);
  }
});

test("the title and its line stand clear of the hedge, on a phone and on a tablet (p44)", () => {
  // measured in Chromium and WebKit: the foot of the line's last row, in CSS pixels
  for (const [vw, vh, dpr, foot] of [[320, 640, 2, 115], [390, 844, 3, 107], [430, 932, 3, 115], [512, 800, 1, 121], [600, 960, 1, 103], [744, 1133, 2, 118], [768, 1024, 1, 126], [820, 1180, 2, 126], [899, 1200, 2, 140]]) {
    const z = scaleFor(vw, vh, dpr);
    // the hedge's highest tufts stand 17 thirds of an art pixel above the sky's foot (world.js paintSky())
    assert.ok(z.skyCss - (17 / 3) * z.k >= foot + 6, `${vw}x${vh}@${dpr}: the line runs into the hedge`);
  }
  // a phone's first screen is as it was
  assert.deepEqual([[390, 844, 3], [360, 740, 3], [375, 812, 3]].map((s) => scaleFor(...s).skyCss), [128, 128, 128]);
});

test("the old composition where there is room; never a smaller step than the layout's core takes", () => {
  for (const [vw, vh, dpr] of SCREENS) {
    const z = scaleFor(vw, vh, dpr), bare = scaleFor(vw, vh, dpr, false);
    assert.ok(z.n >= bare.n, `${vw}x${vh}@${dpr}: smaller than the core's own scale`);
    // the core's scale is the largest whole n at which the core fits (or the smallest allowed)
    const L = LAYOUT[z.mode], fit = z.mode === "wide" ? Math.min(vw / L.core[0], (vh - skyFor("wide", vh)) / L.core[1]) : vw / L.core[0];
    assert.equal(bare.n, Math.max(Math.max(1, Math.floor(fit * dpr + 1e-6)), Math.ceil(MIN_K[z.mode] * dpr - 1e-6)));
  }
  // A window with room to spare keeps the old placement: centred across, the core under the sky.
  const z = scaleFor(1440, 900, 1);
  assert.deepEqual(z.cam, [360, Math.round(z.skyH + (z.H - z.skyH) / 2 + 6)]);
  // Where nothing fits, the smallest art pixel allowed, not a smaller one: 1.5 CSS pixels on a wide screen.
  const small = scaleFor(1000, 600, 1);
  assert.equal(small.n, 2);
  assert.equal(small.fits, false);
});

test("what must be seen is measured on the layout's own sprites", () => {
  // the wide street: from the quest board's lantern on the left to Tally House on the right,
  // Tomás's chimney at the top, Eddy's house at the bottom (art pixels from the camera's origin).
  // Phase 2-3: the board is the quest board (wider, its lantern out at its left); on a phone the
  // board's roof is the top, the guildmaster right of its leg, and the houses stand one at a time
  // down the street, so the lot is lower. 12/16 (design/quest-board/p2houses): the houses keep the
  // rules (a door 25, a storey 30, one pitch), so they are taller: Tomás's chimney is 13 pixels higher
  // (the box is 345 high, within the 348 that keeps n 3 at the video's 1536x864@1.25), Tally House is a
  // pixel narrower; on a phone the street is longer (layout.js tallU) and Tally House's tower is
  // lower down it.
  assert.deepEqual(KEEP.wide, [-345, -196, 275, 149]);
  // p2street2: the phone's board is 40 art pixels taller (the sheet is a form): its roof is the top;
  // the wide board grew only upwards, inside the box, so the wide box is the same
  assert.deepEqual(KEEP.tall, [-117, -242, 134, 608]);
  for (const mode of ["wide", "tall"]) {
    const L = LAYOUT[mode], { P } = projector(0, 0), [x0, y0, x1, y1] = KEEP[mode];
    for (const h of [...L.houses, L.tally]) {
      for (const [x, y] of [[h.x, h.y], [h.x + h.w, h.y], [h.x, h.y + h.d], [h.x + h.w, h.y + h.d]]) {
        const [sx, sy] = P(x, y);
        assert.ok(sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1, `${mode}: ${h.id || "tally"} outside the box`);
      }
    }
    const [gx, gy] = P(...L.gm);
    assert.ok(gx >= x0 && gx <= x1 && gy >= y0 && gy <= y1);
  }
  // your house, once built, is one of the houses the box is measured on
  const built = layoutFor("wide", SHOPS);
  built.houses.push({ id: "yours", x: built.lot.x + 0.08, y: built.lot.y + 0.08, w: built.lot.w - 0.16, d: built.lot.d - 0.16, H: 27, mid: 0, rh: 23, roof: "shingle", ridge: "y", base: 3, chimney: null, seed: 53, door: { face: "L", u: 6, w: 8, h: 16 }, wins: { L: [], R: [] } });
  built.lot.built = true;
  const box = keepBox(built);
  assert.ok(box[0] <= KEEP.wide[0] && box[2] >= KEEP.wide[2] - 1 && box[3] >= KEEP.wide[3]);
});

test("the camera's zoom into the lot moves in whole steps of n", () => {
  const Z = 1.45;
  for (const n of [1, 2, 3, 4, 5, 8]) {
    assert.equal(zoomStep(1, n, Z), 1);
    assert.equal(zoomStep(0.5, n, Z), 1);
    const top = zoomStep(Z, n, Z);
    assert.ok(top > 1, "the camera always moves in");
    assert.ok(near(top * n, Math.max(n + 1, Math.round(Z * n))));
    assert.equal(zoomStep(3, n, Z), top, "never past the full zoom");
    let last = 1;
    for (let s = 1; s <= Z + 1e-9; s += 0.01) {
      const v = zoomStep(s, n, Z);
      assert.ok(near(v * n, Math.round(v * n)), `n ${n}: ${v} is not a whole step`);
      assert.ok(v >= last, "the steps only go one way");
      last = v;
    }
  }
  // the brief's screens: 2 -> 3 (n 2), 5 -> 6 -> 7 (n 5), 4 -> 5 -> 6 (n 4)
  assert.equal(zoomStep(1.45, 2, 1.45), 1.5);
  assert.equal(zoomStep(1.45, 5, 1.45), 7 / 5);
  assert.equal(zoomStep(1.45, 4, 1.45), 1.5);
  assert.equal(zoomStep(1.2, 5, 1.45), 6 / 5);
});

test("--px and the CSS lengths keep the page's pixel-drawn parts on the picture's grid", () => {
  for (const [, , dpr, n] of SCREENS) {
    const px = parseFloat(pxLength(n, dpr));
    // a border of --px is n device pixels: never under (browsers round a border's width down)
    assert.ok(px * dpr >= n && px * dpr < n + 1e-4, `${pxLength(n, dpr)} at ${dpr}`);
    for (const u of [0, 1, 7, 48, 113, 641]) assert.ok(near(artToCss(u, n, dpr) * dpr, u * n, 1e-6));
    for (const v of [0, 3.3, 17.9, 254.4, 605.12]) {
      const s = snapCss(v, n, dpr), c = ceilCss(v, n, dpr);
      assert.ok(near((s * dpr) / n, Math.round((s * dpr) / n), 1e-6), "snapped to a whole art pixel");
      assert.ok(Math.abs(s - v) <= n / dpr / 2 + 1e-9, "to the nearest one");
      assert.ok(near((c * dpr) / n, Math.round((c * dpr) / n), 1e-6), "grown to a whole art pixel");
      assert.ok(c >= v - (0.02 * n) / dpr - 1e-9 && c < v + n / dpr, "to the next one");
      assert.ok(near(ceilCss(c, n, dpr), c, 1e-9), "a whole art pixel stays as it is");
    }
  }
  assert.equal(pxLength(2, 1), "2px");
  assert.equal(pxLength(4, 3), "1.333334px");
});

test("the street draws with the scale: exact canvases, pixelated, sprites and HTML on whole art pixels", async () => {
  const street = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
  const lot = await readFile(new URL("../street/lot.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
  // D1 (pre-deploy QA 12/17): the street is chosen by scale.js too (modeFor()), and the board's box goes with the keep box
  assert.ok(street.includes("const mode = vw >= WIDE_FROM ? modeFor({ vw, vh, dpr, core: s.L.core, focus: s.L.focus, keep: s.keep, sign: s.sign }) : 'tall';"));
  assert.ok(street.includes("const z = chooseScale({ vw, vh, dpr, mode, core: L.core, focus: L.focus, top: L.top, keep, head, sign });"));
  assert.ok(street.includes("c.width = W * n; c.height = H * n;"));
  assert.ok(street.includes("c.style.width = `${artToCss(W, n, dpr)}px`; c.style.height = `${artToCss(H, n, dpr)}px`;"));
  assert.ok(street.includes("streetEl.style.setProperty('--px', z.px);"));
  assert.ok(street.includes("g.drawImage(c, Math.round(x - c.ax) * N, Math.round(y - c.ay) * N, c.width * N, c.height * N)"), "sprites land on whole art pixels");
  assert.doesNotMatch(street, /Math\.round\(k\)/, "--px is the art pixel itself, not a rounded k");
  assert.ok(lot.includes("this.scale = this.R ? zoomStep(scale, this.R.n, LotControl.ZOOM) : scale;"));
  assert.ok(lot.includes("this.el.world.style.transformOrigin = `${R.grid(this.cameraX(box.x + box.w / 2))}px ${R.grid(box.y + box.h * 0.62)}px`;"));
  assert.match(css, /#street \.world > canvas \{[^}]*image-rendering: pixelated;/);   // p2street2: the world's own two (the signs' letters are canvases too)
  assert.match(css, /#street \.plank canvas\.letters \{[^}]*image-rendering: pixelated;/);
  // the wooden planks in art pixels, as the signs are
  const wood = css.slice(css.indexOf("#street .wood {"), css.indexOf("}", css.indexOf("#street .wood {")));
  assert.ok(wood.includes("border: var(--px) solid var(--ink);"));
  assert.ok(wood.includes("calc(var(--px) * 48) calc(var(--px) * 12)"));
  assert.doesNotMatch(wood, /\b[23]px\b|96px/);
  assert.ok(css.includes("#street .wood:active { transform: translateY(var(--px));"));
  // the corner notch is the corner's art pixel taken out, not a diagonal across device pixels
  const notch = /--notch: polygon\(([^;]*)\);/.exec(css)[1];
  assert.equal(notch.split(",").length, 12);
});
