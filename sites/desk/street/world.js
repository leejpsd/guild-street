// Guild Street, draft B: the market, painted pixel by pixel with our own code (pix.js).
//
// The ground is one shader: every art pixel finds where it is in the world and becomes grass,
// a cobblestone, water or the stone rim of a pond. Then every thing on the ground (houses,
// stalls, trees, lamps, fences) is drawn as its own sprite with a one-pixel outline and laid
// down back to front. Light comes from the upper left; shadows fall to the lower right.
// The static picture is painted once per size. Lit windows, the people, the letters and the
// small life of the market (smoke, birds, ripples) live on thin layers above it (market.js).

import { Buf, hex, ramp, at, mix, shadowOf, hash, vnoise, fbm, rng } from './pix.js';

// ------------------------------------------------------------------ palette (sampled from the reference, then tuned)
const OUT = hex('#2b1708');        // outline: wood, plaster, roofs, crates
const OUT_G = hex('#1f2408');      // outline: leaves
const GRASS = ramp('#3d4f12', '#52671a', '#677e20', '#7d9126', '#93a22e', '#a8b23a', '#c0c352', '#d3d27a');
const DRY = ramp('#5d5a1c', '#6f6a22', '#837a29', '#978a33', '#ab9a40', '#bfaa52', '#cfba66');
const COBBLE = ramp('#a17b3e', '#b78f4c', '#c79e58', '#d5ac66', '#e0b973', '#eac889');
const MORTAR = hex('#94703a');
const DIRT = ramp('#6b4b26', '#7f5b31', '#93703f', '#a6824d');
const WATER = ramp('#1d3a45', '#24485a', '#2c5866', '#356874', '#4a8286', '#77aca6', '#b6dccd');
const STONE = ramp('#3d3a31', '#5b5649', '#7a7462', '#9a937c', '#b8b098', '#d0c9b0');
const PLASTER = ramp('#93744a', '#ad8f62', '#c3a77a', '#d5bd91', '#e3d0a8', '#eee0c0');
const WOOD = ramp('#3a1a08', '#552d14', '#714020', '#8d582e', '#a8703c', '#c08a50');
const TILE = ramp('#3e1407', '#5c2210', '#783219', '#8f4223', '#a3532e', '#b8683c');
const THATCH = ramp('#553214', '#7a4e22', '#9a682e', '#b47c38', '#c68f45', '#d8a85c');
// T28: new pine shingles, the roof of a shop opened in this browser. Lighter and yellower than the
// thatch, and cut in rows like the tiles, so it reads as new wood, not straw.
const SHINGLE = ramp('#6b4a1e', '#8e6a2e', '#ad8a40', '#c9a456', '#dcbb6c', '#ecd28c');
// Phase 2: new pine, the empty lot's stake (lot.js draws its scaffold in the same wood).
const PINE_W = ramp('#7a5428', '#9c7038', '#b98a4a', '#d0a462', '#e2bd80', '#f0d49c');
const SLATE = ramp('#262d30', '#353f43', '#475356', '#5c6968', '#738280', '#8e9b96', '#aab6ae');   // 12/16: a top step, slate in full light
const GLASS = ramp('#1b2c37', '#25404d', '#365a66', '#5f8a90');
const LIT = ramp('#b8631f', '#e0902f', '#f5ba4c', '#ffdc86', '#fff2c2');
const CONIFER = ramp('#14240a', '#1c300b', '#284010', '#355217', '#46641f', '#5b7829');
const LEAF_A = ramp('#26300a', '#35440e', '#475a15', '#5c711e', '#738828', '#8c9f35', '#a8b548');
const LEAF_B = ramp('#1b360d', '#264812', '#345e19', '#477522', '#5c8b2e', '#77a43d');
const TRUNK = ramp('#351a0a', '#512c16', '#6c3f22', '#85532e');
const IRON = ramp('#1f1b18', '#35302b', '#4d463e');
const KRAFT = ramp('#7a5126', '#9a6a34', '#b98745', '#d0a35c', '#e2bd7a');
const FLOWERS = ['#e0503f', '#f7f0dc', '#f5c94a', '#f093ad', '#a777cc', '#f39445'].map(hex);
const RED = ramp('#4a120d', '#7a1c14', '#a92e22', '#cf4a34', '#e8735a', '#f6a88c');
const BRASS = ramp('#5a3d12', '#8a6420', '#b88d34', '#dcb456', '#f2d98c');
const PRODUCE = { red: ramp('#7e1e16', '#b8392a', '#e0603f', '#f39070'), orange: ramp('#8a4512', '#d27f26', '#f0a442', '#f8c578'), green: ramp('#2f4c12', '#4e7a20', '#73a232', '#9cc458'), yellow: ramp('#7c5a12', '#c99a26', '#ebc443', '#f6e08a'), plum: ramp('#2e1430', '#5a2c5a', '#7e4a7c', '#a8739e') };
const AWNINGS = {
  red: [ramp('#7c2c1e', '#a2402c', '#c4563d', '#d66c4d'), ramp('#b58457', '#d39f6f', '#e7b88a', '#f3cfa6')],
  green: [ramp('#334019', '#4b5c26', '#5f7536', '#788e4a'), ramp('#a3925a', '#bfac6c', '#d3c182', '#e2d39a')],
  plum: [ramp('#402634', '#583749', '#6f475b', '#8a6274'), ramp('#a68f7c', '#c1aa94', '#d5c0a8', '#e5d4bf')],
  ochre: [ramp('#7c4b17', '#a26822', '#c4842f', '#d9a04a'), ramp('#b39a63', '#cdb478', '#dfc78e', '#ecd8a8')],
  // the reference's two loud ones: a violet canvas and a golden one, each striped with a deeper tone of itself
  purple: [ramp('#38204e', '#4f2f6c', '#674089', '#7f55a3'), ramp('#4a2c66', '#634084', '#7d56a2', '#9670ba')],
  yellow: [ramp('#8a5512', '#b4741c', '#d39228', '#e6ab3c'), ramp('#a26a18', '#c98a24', '#e5a835', '#f2c45a')],
};
export const COLORS = { LIT, GLASS, KRAFT, OUT, WATER, STONE, WOOD, RED, BRASS, IRON, PLASTER, TILE, SHINGLE };   // T28: TILE, SHINGLE

// ------------------------------------------------------------------ projection
// One world unit is one tile: 32 art pixels wide, 16 deep. z is height in art pixels.
export const TW = 16, TH = 8;
export function projector(ox, oy) {
  return {
    ox, oy,
    P: (x, y, z = 0) => [(x - y) * TW + ox, (x + y) * TH + oy - z],
    W: (sx, sy) => { const a = (sx - ox) / TW, b = (sy - oy) / TH; return [(a + b) / 2, (b - a) / 2]; },
  };
}

// A sprite: a small buffer with an anchor, drawn in local world units around (0, 0, 0).
export function sprite(w, h, ax, ay) {
  const b = new Buf(w, h);
  b.ax = ax; b.ay = ay;
  b.P = (x, y, z = 0) => [ax + (x - y) * TW, ay + (x + y) * TH - z];
  return b;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];

// ------------------------------------------------------------------ fields: roads, water, dirt
function chaikin(pts, n = 3) {
  let p = pts;
  for (let k = 0; k < n; k++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1];
      q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    while (t <= len) { out.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]); t += step; }
    carry = len - (t - step);
  }
  return out;
}
export function smoothPath(pts) { return resample(chaikin(pts, 4), 0.1); }

class Field {
  constructor(x0, y0, x1, y1, res = 5) {
    this.x0 = x0; this.y0 = y0; this.res = res;
    this.w = Math.ceil((x1 - x0) * res) + 2; this.h = Math.ceil((y1 - y0) * res) + 2;
    this.v = new Float32Array(this.w * this.h).fill(9);
  }
  carve(px, py, r, fn) {   // fn(dx, dy) < 0 inside: the field is pushed out of that shape (a grass island in a road)
    const { res, x0, y0, w, h, v } = this;
    const i0 = Math.max(0, Math.floor((px - r - x0) * res)), i1 = Math.min(w - 1, Math.ceil((px + r - x0) * res));
    const j0 = Math.max(0, Math.floor((py - r - y0) * res)), j1 = Math.min(h - 1, Math.ceil((py + r - y0) * res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const val = -fn(x0 + i / res - px, y0 + j / res - py);
      const k = j * w + i;
      if (val > v[k]) v[k] = val;
    }
  }
  stamp(px, py, r, fn) {   // fn(dx, dy) -> value; keep the minimum
    const { res, x0, y0, w, h, v } = this;
    const i0 = Math.max(0, Math.floor((px - r - x0) * res)), i1 = Math.min(w - 1, Math.ceil((px + r - x0) * res));
    const j0 = Math.max(0, Math.floor((py - r - y0) * res)), j1 = Math.min(h - 1, Math.ceil((py + r - y0) * res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const val = fn(x0 + i / res - px, y0 + j / res - py);
      const k = j * w + i;
      if (val < v[k]) v[k] = val;
    }
  }
  at(x, y) {
    const { res, x0, y0, w, h, v } = this;
    const fx = (x - x0) * res, fy = (y - y0) * res, i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 9;
    const tx = fx - i, ty = fy - j, k = j * w + i;
    return v[k] * (1 - tx) * (1 - ty) + v[k + 1] * tx * (1 - ty) + v[k + w] * (1 - tx) * ty + v[k + w + 1] * tx * ty;
  }
}

// ------------------------------------------------------------------ the ground shader
function cobble(x, y, size = 8.6, squash = 1.32) {
  const qx = x / size, qy = (y * squash) / size, ix = Math.floor(qx), iy = Math.floor(qy);
  let d1 = 9, d2 = 9, cx = 0, cy = 0, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const gx = ix + i, gy = iy + j;
    const px = gx + 0.12 + hash(gx, gy, 51) * 0.76, py = gy + 0.12 + hash(gx, gy, 52) * 0.76;
    const d = (qx - px) ** 2 + (qy - py) ** 2;
    if (d < d1) { d2 = d1; d1 = d; cx = px; cy = py; id = gx * 7919 + gy; } else if (d < d2) d2 = d;
  }
  return { edge: Math.sqrt(d2) - Math.sqrt(d1), up: qy < cy, cx: cx * size, cy: (cy * size) / squash, tone: hash(id, 3, 53) };
}

function paintGround(buf, mat, L, proj, f) {
  const { w, h, px } = buf;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [wx, wy] = proj.W(x + 0.5, y + 0.5);
    const i = y * w + x;
    const wat = f.water.at(wx, wy);
    if (wat < 0) {   // water: darker with depth, a few bright ripples, a light shelf at the rim
      const dep = Math.min(1, -wat / 1.4);
      let k = 4.6 - dep * 3.6 + (vnoise(x / 9, y / 4, 61) - 0.5) * 1.1;
      if (wat > -0.16) k = 5;
      const rip = hash(x >> 2, y, 62) < 0.05 && hash(x, y >> 1, 63) < 0.6 && dep > 0.25;
      px[i] = rip ? WATER[6] : at(WATER, k);
      mat[i] = 2;
      if (dep > 0.3 && hash(x, y, 67) < 0.18) f.wet.push([x, y]);
      continue;
    }
    if (wat < 0.26) {   // the rim: mossy stones
      const c = cobble(x, y, 6.2, 1.25);
      const t = c.edge < 0.1 ? 0 : 2 + c.tone * 2 + (c.up ? 1 : 0) - (c.edge < 0.2 && !c.up ? 1 : 0);
      px[i] = c.edge < 0.1 ? at(GRASS, 0) : at(STONE, t);
      mat[i] = 3;
      continue;
    }
    const cv = f.civic ? f.civic.at(wx, wy) : 9;
    if (cv < 0) {   // Tally House's plaza: square-cut flagstones, set on the world grid, a kerb at the rim
      if (cv > -0.1) { px[i] = at(STONE, 2); mat[i] = 1; continue; }
      const gx = wx * 2.2, gy = wy * 2.2, fx = gx - Math.floor(gx), fy = gy - Math.floor(gy);
      if (fx < 0.07 || fy < 0.07) { px[i] = at(STONE, 2); mat[i] = 1; continue; }
      const t = 4 + (hash(Math.floor(gx), Math.floor(gy), 71) < 0.3 ? -0.7 : hash(Math.floor(gx), Math.floor(gy), 72) > 0.85 ? 0.6 : 0) + (fx < 0.16 || fy < 0.16 ? 0.5 : 0);
      px[i] = at(STONE, t); mat[i] = 1; continue;
    }
    const s = f.road.at(wx, wy);
    if (s < 0.32) {
      const c = cobble(x, y);
      const [cwx, cwy] = proj.W(c.cx, c.cy);
      const sc = f.road.at(cwx, cwy);
      if (sc < -0.04 && s < 0.22) {
        let t = 2 + (c.tone < 0.25 ? -1 : c.tone > 0.78 ? 1 : 0);
        if (c.edge < 0.08) { px[i] = sc > -0.3 ? at(GRASS, 1) : MORTAR; mat[i] = 1; continue; }
        if (c.edge < 0.2) t += c.up ? 1.2 : -1;
        if (sc > -0.28) t -= 1;   // stones at the verge sink into the grass
        px[i] = at(COBBLE, t);
        mat[i] = 1;
        continue;
      }
    }
    const dirt = f.dirt.at(wx, wy);
    if (dirt < 0 && hash(x, y, 64) > 0.08 + dirt * 0.4) {
      const k = 2 + (vnoise(x / 3, y / 2, 65) - 0.5) * 2.4 + (hash(x, y, 66) < 0.04 ? 1.5 : 0);
      px[i] = at(DIRT, k);
      mat[i] = 4;
      continue;
    }
    // grass: big soft patches in the world, small clumps on screen, a little grain
    const n1 = fbm(wx * 0.2, wy * 0.2, 11), n2 = vnoise(x / 4.5, y / 3.1, 12), n3 = hash(x >> 1, y >> 1, 13);
    let k = (n1 * 0.62 + n2 * 0.38) * 7.6 - 1.05 + (n3 - 0.5) * 0.9;
    if (s < 0.5) k -= (0.5 - Math.max(0, s)) * 2.4;   // the verge is a darker band
    const dry = fbm(wx * 0.11 + 40, wy * 0.11, 14);
    px[i] = dry > 0.64 ? at(DRY, k + 0.4) : at(GRASS, k);
    mat[i] = 0;
  }
}

// Tufts and loose flowers, on grass only.
function grassDetail(buf, mat, beds, proj) {
  const { w, h } = buf;
  for (let gy = 0; gy < h; gy += 4) for (let gx = 0; gx < w; gx += 5) {
    const x = gx + Math.floor(hash(gx, gy, 71) * 5), y = gy + Math.floor(hash(gx, gy, 72) * 4);
    if (x < 1 || y < 3 || x >= w - 1 || y >= h || mat[y * w + x] !== 0) continue;
    const r = hash(x, y, 73);
    if (r < 0.2) {   // a tuft: two dark blades with light tips
      const base = buf.get(x, y);
      const dark = mix(base, OUT_G, 0.45), light = mix(base, hex('#c9c46a'), 0.35);
      buf.set(x, y, dark); buf.set(x - 1, y - 1, dark); buf.set(x + 1, y - 1, dark);
      buf.set(x - 1, y - 2, light); buf.set(x + 1, y - 2, light);
    } else if (r < 0.275) {   // a lone flower
      buf.set(x, y, FLOWERS[Math.floor(hash(x, y, 74) * FLOWERS.length)]);
      buf.set(x, y + 1, mix(buf.get(x, y + 1), OUT_G, 0.5));
    }
  }
  // flower beds: dark leaves, then dense blooms in two or three colours
  for (const b of beds) {
    const cols = b.cols.map((c) => FLOWERS[c]);
    const [cx, cy] = proj.P(b.x, b.y);
    const rx = b.r * TW * 1.1, ry = b.r * TH * 1.1;
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry, d = dx * dx + dy * dy + (hash(x, y, 75) - 0.5) * 0.25;
      if (d > 1 || x < 0 || y < 0 || x >= w || y >= h) continue;
      const m = mat[y * w + x];
      if (m === 1 || m === 2) continue;
      if (b.loose && vnoise(x / 2, y / 1.6, 79) < 0.42) continue;   // a meadow clump: leaves in tufts, not a bed
      buf.set(x, y, at(LEAF_B, 1 + vnoise(x / 2.5, y / 2, 76) * 2.6));
    }
    for (let k = 0; k < b.r * b.r * (b.loose ? 34 : 26); k++) {
      const a = hash(k, b.x * 13 | 0, 77) * Math.PI * 2, rr = Math.sqrt(hash(k, b.y * 17 | 0, 78)) * 0.92;
      const x = Math.round(cx + Math.cos(a) * rx * rr), y = Math.round(cy + Math.sin(a) * ry * rr);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1 || mat[y * w + x] === 1) continue;
      const c = cols[k % cols.length];
      buf.set(x, y, c); buf.set(x + 1, y, c); buf.set(x, y - 1, mix(c, hex('#ffffff'), 0.35)); buf.set(x + 1, y + 1, mix(c, OUT, 0.45));
    }
  }
}

// Shadows on the ground (12/16): each thing marks where its shadow falls (a tree's an ellipse pushed to
// the lower right, a building its own outline thrown along the sun), and the ground under every mark
// takes one flat, cooler tone once (no dither, no shadow darker where two overlap). 2: a cast
// shadow; 1: the softer contact shadow along a wall's foot.
function castShadow(mask, W, H, cx, cy, rx, ry) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) mask[y * W + x] = 2;
  }
}
function shadowPoly(mask, W, H, pts, level) {
  scan(pts, W, H, (x, y) => { const i = y * W + x; if (mask[i] < level) mask[i] = level; });
}

// ------------------------------------------------------------------ buildings (12/16)
// A building is a few flat faces in the street's own world (x and y in tiles, z in art pixels), put
// on the picture by the same 2:1 projection as the ground (P). The faces go into the sprite through
// a depth buffer, so a roof sits on its walls and its gable is cut to its own slope, a chimney comes
// up through the roof where the roof is, a porch roof runs into the wall behind it, and nothing
// hangs in the air. Every building keeps the same rules (design/quest-board/p2houses/README.md):
// - people are 17 art pixels tall (folk.js); a door is 25 (about one and a half people); a storey is
//   30 on the ground floor (a door and its lintel) and 26 above; every wall stands on a stone plinth 4
//   high, and a house sits on the ground on it (no legs);
// - one roof pitch: 20 art pixels of rise a tile of run (a tile is about 19.6 art pixels of height in
//   this projection, so about 45 degrees); eaves a quarter tile out (so they hang 5 pixels below the
//   wall's top), gables an eighth; roofs 3 pixels thick; the gable wall is cut to the same slope;
// - one light, from the upper left: faces towards +y (the street's left) and up are lit, faces
//   towards +x are in shade, and cast shadows (eaves, chimneys, porches, jetties) are one flat cooler
//   tone. On the ground a building throws its own outline to the right, one tone, never dithered (the
//   ground's light is the same direction, higher, so a house's shadow does not reach the next house).
export const RULES = Object.freeze({ person: 17, door: 25, doorW: 10, storey: 30, upper: 26, plinth: 4, pitch: 20, eave: 0.25, gable: 0.125, roof: 3 });
const VIEW = [1, 1, TW];            // towards the viewer: a step of (1, 1, 16) stays on the same pixel
const LIGHT = [-0.07, 0.06, 1];     // towards the light, per art pixel of rise: shadows on the buildings (eaves throw 4 pixels on a lit wall)
const SUN = [-0.034, 0.017, 1];     // the same direction, higher: shadows on the ground
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// materials added for the buildings (12/16)
const CLAY = ramp('#3b1610', '#5a2216', '#7c311c', '#9c4425', '#b95a2f', '#cf733c', '#e0925a');   // Mina's clay tiles
const MOSS = ramp('#1d2a1f', '#29392a', '#364b33', '#45603d', '#587848', '#708f55', '#8da667');   // Aiko's glazed green tiles
const DUSK = ramp('#1f1a20', '#2c252c', '#3b3239', '#4d4249', '#62555a', '#7a6b6e', '#948486');   // Eddy's dark slate
const PLASTER_SH = ramp('#857078', '#9a868a', '#ad9b98');                                          // plaster under a cast shadow: a cooler, mauve step
const PLASTER_DK = ramp('#86694a', '#9a7d58', '#a98d64');                                          // plaster on a face turned from the light
const BOARD = ramp('#3e2412', '#5a3518', '#744622', '#8e5a2c', '#a8703a', '#c28c4e');               // Tomás's boarded workshop
const SKY_GLASS = ramp('#4f7f86', '#7eaeb0', '#b8d8d2');                                            // a skylight showing the sky
const SHUT = {
  red: ramp('#4a1c14', '#6e2a1c', '#8f3a26', '#a94d32'),
  green: ramp('#1e2c18', '#2e4024', '#3e5630', '#53703e'),
  plum: ramp('#2c1c2a', '#43293f', '#5a3752', '#714865'),
  blue: ramp('#1a2634', '#26384a', '#344c62', '#46627a'),
};
const BOOKS = [PRODUCE.red, PRODUCE.green, PRODUCE.plum, PRODUCE.yellow, SHUT.blue, PRODUCE.orange];
const ROOFS = {
  tile: { R: TILE, lit: 3.8, shade: 2, row: 4, col: 6 },
  clay: { R: CLAY, lit: 4.9, shade: 2.7, row: 4, col: 6 },
  moss: { R: MOSS, lit: 5.2, shade: 2.7, row: 4, col: 6 },
  thatch: { R: THATCH, lit: 4.1, shade: 2.3, row: 5, thatch: true },
  slate: { R: SLATE, lit: 5.5, shade: 2.7, row: 3, col: 5 },
  dusk: { R: DUSK, lit: 5.6, shade: 2.4, row: 3, col: 5 },
  shingle: { R: SHINGLE, lit: 3.8, shade: 2.1, row: 4, col: 5 },
};
// every colour a wall's glass can have (paintMarket keeps only the window pixels nothing stands in front of)
const GLASSES = new Set([...GLASS, ...SKY_GLASS]);

// Fill a polygon at pixel centres (as Buf.poly), calling fn(x, y) for each pixel inside.
function scan(pts, W, H, fn) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(H - 1, Math.ceil(y1));
  const xs = [];
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) xs.push(a[0] + ((cy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) fn(x, y);
    }
  }
}
function newell(pts) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [nx, ny, nz];
}
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// A sprite cut down to what was drawn on it (a pixel of margin kept), its anchor and every point it
// carries (clock, frieze, glass, chimney, ground shadow) moved with it.
function trimmed(s) {
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.px[y * s.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return s;
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(s.w - 1, x1 + 1); y1 = Math.min(s.h - 1, y1 + 1);
  const t = sprite(x1 - x0 + 1, y1 - y0 + 1, s.ax - x0, s.ay - y0);
  for (let y = y0; y <= y1; y++) t.px.set(s.px.subarray(y * s.w + x0, y * s.w + x1 + 1), (y - y0) * t.w);
  const move = ([x, y, ...rest]) => [x - x0, y - y0, ...rest];
  for (const [k, v] of Object.entries(s)) if (!(k in t)) t[k] = v;
  if (s.clock) t.clock = move(s.clock);
  if (s.frieze) t.frieze = { ...s.frieze, x: s.frieze.x - x0, y: s.frieze.y - y0 };
  if (s.chimneyTop) t.chimneyTop = move(s.chimneyTop);
  t.glass = (s.glass || []).map(move);
  t.groundShadow = (s.groundShadow || []).map((poly) => poly.map(move));
  return t;
}
function hull2(pts) {
  const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// The depth-buffered drawing of one building into its sprite. face() puts a flat polygon in; finish()
// paints every pixel from the face nearest the viewer there, with whether the light reaches it, then
// draws a dark line where one part stands in front of another, and works out the ground's shadow.
class Mason {
  constructor(s, mirror = false) {
    this.s = s;
    // a design drawn mirrored (its door on the other face): every point's x and y swapped; its paints
    // still get the design's own coordinates
    this.mirror = mirror;
    this.T = mirror ? (p) => [p[1], p[0], p[2]] : (p) => p;
    this.P = (x, y, z = 0) => (mirror ? s.P(y, x, z) : s.P(x, y, z));
    this.depth = new Float32Array(s.w * s.h).fill(-1e9);
    this.at = new Int32Array(s.w * s.h).fill(-1);
    this.faces = []; this.hulls = []; this.parts = 0;
  }
  part() { return ++this.parts; }
  // pts: the corners in order, [x, y, z]; paint(q) gives the colour, q: {x, y, z, px, py, sun (the face
  // turns to the light), lit (and no cast shadow falls on it), f}. o: {part, cast (default true),
  // noline (no contour around it), recv (false: no cast shadow falls on it; roof slopes, which read
  // cleaner as whole tones than with other parts' shadows across them)}.
  face(pts0, paint, o = {}) {
    const pts = pts0.map(this.T), n = newell(pts), nv = dot3(n, VIEW);
    if (Math.abs(nv) < 1e-9) return null;
    const ax = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])], k = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2;
    const drop = (p) => (k === 0 ? [p[1], p[2]] : k === 1 ? [p[0], p[2]] : [p[0], p[1]]);
    const f = { pts, n, c: dot3(n, pts[0]), nv, paint, part: o.part ?? 0, cast: o.cast !== false, noline: !!o.noline, recv: o.recv, id: this.faces.length,
      sun: Math.sign(nv) * dot3(n, LIGHT) > 1e-9, drop };
    f.poly = pts.map(drop);
    this.faces.push(f);
    const { w, h } = this.s;
    scan(pts.map((p) => this.s.P(...p)), w, h, (x, y) => {
      const i = y * w + x, t = this.depthOf(f, x, y);
      if (t >= this.depth[i] - 1e-7) { this.depth[i] = t; this.at[i] = f.id; }
    });
    return f;
  }
  // a box: its top, its face towards +y and its face towards +x (the three the viewer sees)
  box(x0, y0, z0, x1, y1, z1, paint, o = {}) {
    const part = o.part ?? this.part();
    const pa = typeof paint === 'function' ? { top: paint, L: paint, R: paint } : paint;
    this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], pa.L, { ...o, part });
    this.face([[x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1]], pa.R, { ...o, part });
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], pa.top, { ...o, part });
    if (o.shadow !== false) this.hull([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    return part;
  }
  depthOf(f, x, y) {
    const a = (x + 0.5 - this.s.ax) / TW, b = (y + 0.5 - this.s.ay) / TH;
    return (f.c - f.n[0] * (a + b) / 2 - f.n[1] * (b - a) / 2) / f.nv;
  }
  pointOf(f, x, y) {
    const a = (x + 0.5 - this.s.ax) / TW, b = (y + 0.5 - this.s.ay) / TH, t = this.depthOf(f, x, y);
    return [(a + b) / 2 + t, (b - a) / 2 + t, TW * t];
  }
  shadowed(f, p) {
    for (const g of this.faces) {
      if (g === f || !g.cast) continue;
      const dn = dot3(g.n, LIGHT);
      if (Math.abs(dn) < 1e-9) continue;
      const s = (g.c - dot3(g.n, p)) / dn;
      if (s < 0.75) continue;
      const q = g.drop([p[0] + s * LIGHT[0], p[1] + s * LIGHT[1], p[2] + s]);
      if (inPoly(q[0], q[1], g.poly)) return true;
    }
    return false;
  }
  hull(pts) { this.hulls.push(pts); }
  finish() {
    const { s, at, depth, faces } = this, W = s.w;
    for (let i = 0; i < at.length; i++) {
      if (at[i] < 0) continue;
      const f = faces[at[i]], x = i % W, y = (i / W) | 0, p = this.pointOf(f, x, y), c0 = this.T(p);
      const c = f.paint({ x: c0[0], y: c0[1], z: p[2], px: x, py: y, sun: f.sun, lit: f.sun && (f.recv === false || !this.shadowed(f, p)), f });
      if (c) s.px[i] = c;
    }
    // a dark line where one part stands in front of another (a roof's edge over its wall, a chimney
    // over the roof, a step before the door); where they meet, as a chimney comes out of a roof, none
    for (let i = 0; i < at.length; i++) {
      if (at[i] < 0 || faces[at[i]].noline) continue;
      const x = i % W, f = faces[at[i]];
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= at.length || at[j] < 0) continue;
        const g = faces[at[j]];
        if (g.part !== f.part && !g.noline && depth[j] > depth[i] + 0.1) { s.px[i] = OUT; break; }
      }
    }
    // the ground's shadow: each solid's outline thrown along the sun to the ground
    s.groundShadow = this.hulls.map((pts) => hull2(pts.map(this.T).map(([x, y, z]) => s.P(x - z * SUN[0], y - z * SUN[1], 0))));
  }
}

// ---- what a face is made of. A wall's paint gets the point; U is art pixels along the wall from its
// left end on screen, Z art pixels up from its foot, so a window's rectangle is whole pixels and its
// top and foot run with the wall at 2:1.
// tone: 0 in the light, -1 a face turned from it, -2 a cast shadow on a face turned to it
const toneOf = (q) => (q.sun ? (q.lit ? 0 : -2) : -1);
const along = (q, o, e) => Math.floor(((q.x - o[0]) * e[0] + (q.y - o[1]) * e[1]) * TW);
const timber = (t, k = 0) => at(WOOD, (t === 0 ? 2 : 1) + k);
function plaster(t, U, Z, seed) {
  const patch = vnoise(U / 9, Z / 6, seed) > 0.76;
  if (t === -2) return at(PLASTER_SH, patch ? 1 : 2);
  return t === 0 ? at(PLASTER, patch ? 3 : 4) : at(PLASTER_DK, patch ? 0 : 1);
}
// cut stone in courses: h rows a course, stones l long (varying), a mortar line under each course
function masonry(t, U, Z, seed, h = 4, l = 9, light = 0) {
  const course = Math.floor(Z / h), r = Z - course * h;
  const off = Math.floor(hash(course, 7, seed) * l);
  const len = l - 2 + Math.floor(hash(course, 9, seed) * 4);
  const stone = Math.floor((U + off) / len), sr = (U + off) - stone * len;
  if (r === 0 || sr === 0) return at(STONE, t === 0 ? 2 + light : 1 + light * 0.5);
  let k = (t === 0 ? 4 : t === -1 ? 1.7 : 2) + light + (hash(stone, course, seed) < 0.25 ? -0.6 : hash(stone, course, seed + 1) > 0.85 ? 0.5 : 0);
  if (r === h - 1 && t === 0) k += 0.7;   // each stone's top catches the light
  return at(STONE, k);
}

// A window: frame, sill, panes with a glint in each, shutters if it has them. Returns a colour, or
// undefined outside it. Lit windows give their glass pixels to the street (s.glass), which lights them.
// p42: a house wakes when the pointer or the keyboard is at it (wakeOf()): lamplight behind its glass and
// in its open door, brighter towards the foot, the same tones the street's lit windows have.
const glow = (f) => at(LIT, 3.6 - f * 2.2);
function windowAt(op, U, Z, q, t, glass) {
  const { u, z, w, h } = op, sw = op.shutters ? Math.ceil(w / 2) : 0;
  if (U < u - 1 - sw || U > u + w + sw || Z < z - 2 || Z > z + h) return undefined;
  if (Z === z - 2 && U >= u - 1 && U <= u + w) return t === 0 ? at(STONE, 2) : at(STONE, 1);   // the sill's shadow on the wall
  if (Z === z - 1) return U >= u - 1 && U <= u + w ? at(STONE, t === 0 ? 5 : 4) : undefined;     // the sill
  if (sw && Z >= z && Z < z + h && (U < u - 1 || U > u + w)) {                                       // the shutters, opened back
    const S = op.shutters, x = U < u ? u - 2 - U : U - u - w - 1;
    if (Z === z + Math.floor(h / 3) || Z === z + h - 1 - Math.floor(h / 3)) return at(S, t === 0 ? 1 : 0);
    return at(S, (t === 0 ? 3 : t === -1 ? 2 : 1) - (x % 2 ? 1 : 0));
  }
  if (U < u - 1 || U > u + w) return undefined;
  if (Z === z + h) return timber(t, -1);                                                        // the lintel
  if (U === u - 1 || U === u + w) return at(WOOD, t === 0 ? 4 : 3);                            // the frame
  const cols = op.cols || 2, rows = op.rows || 2;
  const pw = (w - (cols - 1)) / cols, ph = (h - (rows - 1)) / rows;
  const cu = (U - u) / (pw + 1), cz = (Z - z) / (ph + 1);
  if (cu - Math.floor(cu) >= pw / (pw + 1) - 1e-9 || cz - Math.floor(cz) >= ph / (ph + 1) - 1e-9) return at(WOOD, t === 0 ? 4 : 3);   // mullions
  if (op.inside) { const c = op.inside(U - u, Z - z); if (c) return c; }
  if (op.wake) return glow((Z - z) / h);
  if (op.lit) { glass?.push([q.px, q.py, (Z - z) / h]); return at(GLASS, 1); }
  if (Z === z + h - 1) return at(GLASS, 0);                                                     // the recess under the lintel
  const pu = Math.floor(cu) * (pw + 1) + u, pz = Math.floor(cz) * (ph + 1) + z + Math.floor(ph) - 1;
  const glint = (U - pu) + (pz - Z) < 2 && U - pu >= 0;
  if (op.sky) return at(SKY_GLASS, glint ? 2 : (Z - z) > h * 0.5 ? 1 : 0);
  return at(GLASS, glint ? (t === 0 ? 3 : 2) : (Z - z) < h * 0.4 ? 0 : 1);
}
// A door: posts and lintel, planks, two iron straps, a handle; an arched head if asked.
function doorAt(op, U, Z, q, t) {
  const { u, z, w, h } = op, r = w / 2;
  if (U < u - 1 || U > u + w || Z < z || Z > z + h) return undefined;
  const arch = op.arch ? (Z + 0.5 - (z + h - r)) > 0 && (U + 0.5 - (u + r)) ** 2 + (Z + 0.5 - (z + h - r)) ** 2 > r * r : false;
  const archF = op.arch ? (Z + 0.5 - (z + h - r)) > 0 && (U + 0.5 - (u + r)) ** 2 + (Z + 0.5 - (z + h - r)) ** 2 > (r + 1) ** 2 : false;
  if (archF) return undefined;
  if (U === u - 1 || U === u + w || Z === z + h || arch) return timber(t, -1);                // the frame
  const D = op.paint || WOOD;
  const k = t === 0 ? 3 : t === -1 ? 2 : 1.6;
  if (op.wake) {                                                                                // p42: ajar, then open on the lit room
    const leaf = op.wake > 1 ? 2 : Math.ceil(w * 0.55);
    if (U >= u + leaf) return U === u + leaf ? at(WOOD, 0) : glow((Z - z) / h);
    return at(D, U === u + leaf - 1 ? k + 1 : k - 1);
  }
  if (U === u && t === 0) return at(D, k - 2);                                                  // the jamb's shadow
  if (Z === z + h - 1) return at(D, k - 2);
  if (Z === z + 5 || Z === z + h - 7) return U < u + w - 2 ? at(IRON, 1) : at(D, k);             // straps
  if (U >= u + w - 3 && U <= u + w - 2 && Z >= z + 11 && Z <= z + 12) return at(BRASS, 3);      // the handle
  return at(D, k - ((U - u) % 3 === 2 ? 1 : 0));
}
function openingAt(op, U, Z, q, t, glass) {
  return op.kind === 'door' ? doorAt(op, U, Z, q, t) : op.kind === 'paint' ? op.at(U, Z, q, t) : windowAt(op, U, Z, q, t, glass);
}

// A wall's paint. sp: {o: [x, y] its left end, e: [ex, ey] along it, len, H (top), rise (the gable's,
// or 0), plinth, beams (heights of horizontal timbers), posts ([u, width] vertical timbers), braces
// ([u0, z0, u1, z1]), stone (rubble up to this height), boards (planks up to this height), open
// (windows and doors), seed, glass (the sprite's list of lit window pixels)}
function wallPaint(sp) {
  const { len, H } = sp, mid = len / 2;
  return (q) => {
    const U = along(q, sp.o, sp.e), Z = Math.floor(q.z - (sp.z0 || 0)), t = toneOf(q);
    for (const op of sp.open || []) { const c = openingAt(op, U, Z, q, t, sp.glass); if (c !== undefined) return c; }
    if (Z < (sp.plinth ?? RULES.plinth)) return masonry(t, U, Z, sp.seed, 2, 7, 0.4);
    if (sp.stone && Z < sp.stone) return masonry(t, U, Z, sp.seed + 3, 4, 8);
    const gable = sp.rise && Z >= H;
    // the roof's shadow along the top on a face away from the light
    const under = gable ? H + sp.rise * (1 - Math.abs(U + 0.5 - mid) / mid) : H;
    if (t === -1 && Z >= under - 3) return Z >= under - 1 ? at(WOOD, 0) : timber(-1, -1);
    if (!sp.frame) return sp.boards && Z < sp.boards ? boardAt(t, U, Z) : plaster(t, U, Z, sp.seed);
    if (U < 3 || U >= len - 3) return timber(t, U === 0 || U === len - 1 ? -1 : 0);          // corner posts
    for (const b of sp.beams || []) if (Z >= b && Z < b + 2) return timber(t, Z === b + 1 && t === 0 ? 1 : 0);
    if (!gable && Z >= H - 2) return timber(t);
    if (gable && Math.abs(U + 0.5 - mid) < 1.1 && Z < under - 2) return timber(t);            // the king post
    for (const [pu, pw] of sp.posts || []) if (U >= pu && U < pu + pw) return timber(t);
    for (const [u0, z0, u1, z1] of sp.braces || []) {
      if (Z < Math.min(z0, z1) || Z > Math.max(z0, z1) || U < Math.min(u0, u1) || U > Math.max(u0, u1)) continue;
      const dist = Math.abs((U + 0.5 - u0) * (z1 - z0) - (Z + 0.5 - z0) * (u1 - u0)) / Math.hypot(u1 - u0, z1 - z0);
      if (dist < 1.05) return timber(t);
    }
    if (sp.boards && Z < sp.boards) return boardAt(t, U, Z);
    return plaster(t, U, Z, sp.seed);
  };
}
function boardAt(t, U, Z) {
  if (U % 4 === 0) return at(BOARD, t === 0 ? 1 : 0);
  return at(BOARD, (t === 0 ? 3 : t === -1 ? 2 : 1.5) + (hash(U >> 2, Z >> 3, 41) < 0.3 ? -0.6 : 0));
}

// A roof slope's paint. The rows are counted in screen pixels up from the eave at each column, so
// every course is exactly its height everywhere and runs with the eave at 2:1. sp: {E: [two ends of
// the eave], K: [two ends of the ridge], mat, seed, extra(C, R, T, q, t): a colour for a skylight,
// a dormer's flashing...}
const lerpY = (A, B, x) => A[1] + ((x - A[0]) / (B[0] - A[0] || 1)) * (B[1] - A[1]);
function roofPaint(sp) {
  const M = ROOFS[sp.mat] || ROOFS.tile, R0 = M.R;
  return (q) => {
    const x = q.px + 0.5, ey = lerpY(sp.E[0], sp.E[1], x), ky = sp.K ? lerpY(sp.K[0], sp.K[1], x) : -1e9;   // a hip has no ridge of its own
    const R = Math.floor(ey - (q.py + 0.5)), T = Math.floor(q.py + 0.5 - ky), C = q.px - Math.round(sp.E[0][0]);
    const t = toneOf(q);
    const base = t === 0 ? M.lit : t === -1 ? M.shade : M.lit - 1.7;
    if (sp.extra) { const c = sp.extra(C, R, T, q, t); if (c) return c; }
    if (M.thatch) {
      // straw laid in layers 6 rows deep, each layer's foot wavy; down each layer, streaks of straw a
      // column wide; under each layer's foot its shadow, on its cut ends the light
      if (T < 4) return at(R0, base + (T === 0 ? 0.9 : T === 3 ? -1.4 : 0.3));                    // the rolled ridge
      if (R < 0) return at(R0, base - 0.9 + (hash(C, 1, sp.seed) > 0.6 ? 0.6 : 0));               // the thick eave's face
      const wave = Math.floor(vnoise(C / 3.2, Math.floor(R / 6), sp.seed) * 2.4);
      const layer = Math.floor((R - wave) / 6), r = R - wave - layer * 6;
      if (r === 0) return at(R0, base - 1.7);
      if (r === 1) return at(R0, base + 0.8);
      const s = hash(C, layer, sp.seed), long = hash(C >> 1, layer, sp.seed + 2);
      let k = base + (s > 0.74 ? 0.6 : s < 0.2 ? -0.8 : 0);
      if (long < 0.18 && r < 5) k -= 0.7;
      return at(R0, k);
    }
    if (T < 2) return at(R0, base + (T === 0 ? 0.8 : -0.6));                                       // ridge tiles
    const row = M.row, col = M.col, course = Math.floor(R / row), r = R - course * row;
    const cc = C + (course % 2) * (col >> 1), tile = Math.floor(cc / col);
    const h = hash(tile, course, sp.seed);
    let k = base + (h < 0.16 ? -0.8 : h > 0.86 ? 0.7 : 0);
    if (r === row - 1) k -= t === 0 ? 1 : 1.4;                                                     // in the shadow of the course above (in full light, a softer one)
    else if (r === 0) k += 0.6;                                                                    // each course's lip catches the light
    else if (cc % col === 0) k -= t === 0 ? 0.7 : 1;                                               // the joint between two tiles
    return at(R0, k);
  };
}
const fascia = (q) => at(WOOD, q.sun ? (q.lit ? 3 : 2) : 1);
const barge = (q) => at(WOOD, q.sun ? (q.lit ? 4 : 2) : 2);
const soffit = () => at(WOOD, 0);

// A gabled block: walls, the gable cut to the roof's slope, the roof on top of them with its eaves,
// its verges, its fascia and barge boards. b: {x0, y0, x1, y1, H, ridge ('x': the ridge runs along x,
// the gable is the face towards +x; 'y': along y, the gable towards +y), roof, seed, L, R (wall paints,
// given the rise), extra (roof), ov, og}. Returns where its roof is: {zAt(x, y), zR, rise, ...}.
function gabled(K, b) {
  const { x0, y0, x1, y1, H } = b, m = RULES.pitch, ov = b.ov ?? RULES.eave, og = b.og ?? RULES.gable, th = b.th ?? RULES.roof, f0 = b.foot ?? 0;
  const wall = b.wallPart ?? K.part(), roof = K.part(), P = K.P;
  if (b.ridge === 'x') {
    const ym = (y0 + y1) / 2, rise = (m * (y1 - y0)) / 2;
    const xa = x0 - og, xb = x1 + og, ye = y1 + ov, yf = y0 - ov, zE = H + th - m * ov, zR = H + th + rise;
    if (b.L) K.face([[x0, y1, f0], [x1, y1, f0], [x1, y1, H], [x0, y1, H]], b.L(0), { part: wall });
    if (b.R) K.face([[x1, y1, f0], [x1, y0, f0], [x1, y0, H], [x1, ym, H + rise], [x1, y1, H]], b.R(rise), { part: wall });
    const front = roofPaint({ E: [P(xa, ye, zE), P(xb, ye, zE)], K: [P(xa, ym, zR), P(xb, ym, zR)], mat: b.roof, seed: b.seed, extra: b.extra });
    const lip = ROOFS[b.roof]?.thatch ? front : fascia;
    if (b.gap) {   // a wall dormer breaks the eave: the slope and its fascia stop either side of it, and over it the slope runs on from behind its peak
      const [g0, g1, gy] = b.gap, zg = zR - m * (gy - ym);
      for (const [u0, u1] of [[xa, g0], [g1, xb]]) {
        K.face([[u0, ye, zE], [u1, ye, zE], [u1, ym, zR], [u0, ym, zR]], front, { part: roof, recv: false });
        K.face([[u0, ye, zE - th], [u1, ye, zE - th], [u1, ye, zE], [u0, ye, zE]], lip, { part: roof });
      }
      K.face([[g0, gy, zg], [g1, gy, zg], [g1, ym, zR], [g0, ym, zR]], front, { part: roof, recv: false });
    } else {
      K.face([[xa, ye, zE], [xb, ye, zE], [xb, ym, zR], [xa, ym, zR]], front, { part: roof, recv: false });
      K.face([[xa, ye, zE - th], [xb, ye, zE - th], [xb, ye, zE], [xa, ye, zE]], lip, { part: roof });
    }
    K.face([[xa, ym, zR], [xb, ym, zR], [xb, yf, zE], [xa, yf, zE]], soffit, { part: roof });
    K.face([[xb, ye, zE], [xb, ym, zR], [xb, yf, zE], [xb, yf, zE - th], [xb, ym, zR - th], [xb, ye, zE - th]], barge, { part: roof });
    K.hull([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [xa, ye, zE], [xb, ye, zE], [xb, yf, zE], [xa, yf, zE], [xa, ym, zR], [xb, ym, zR]]);
    return { ridge: 'x', zR, rise, ym, zAt: (x, y) => zR - m * Math.abs(y - ym) };
  }
  const xm = (x0 + x1) / 2, rise = (m * (x1 - x0)) / 2;
  const ya = y0 - og, yb = y1 + og, xe = x1 + ov, xf = x0 - ov, zE = H + th - m * ov, zR = H + th + rise;
  if (b.L) K.face([[x0, y1, f0], [x1, y1, f0], [x1, y1, H], [xm, y1, H + rise], [x0, y1, H]], b.L(rise), { part: wall });
  if (b.R) K.face([[x1, y1, f0], [x1, y0, f0], [x1, y0, H], [x1, y1, H]], b.R(0), { part: wall });
  const front = roofPaint({ E: [P(xe, yb, zE), P(xe, ya, zE)], K: [P(xm, yb, zR), P(xm, ya, zR)], mat: b.roof, seed: b.seed, extra: b.extra });
  K.face([[xe, yb, zE], [xe, ya, zE], [xm, ya, zR], [xm, yb, zR]], front, { part: roof, recv: false });
  K.face([[xm, yb, zR], [xm, ya, zR], [xf, ya, zE], [xf, yb, zE]], soffit, { part: roof });
  K.face([[xe, yb, zE - th], [xe, ya, zE - th], [xe, ya, zE], [xe, yb, zE]], ROOFS[b.roof]?.thatch ? front : fascia, { part: roof });
  K.face([[xf, yb, zE], [xm, yb, zR], [xe, yb, zE], [xe, yb, zE - th], [xm, yb, zR - th], [xf, yb, zE - th]], barge, { part: roof });
  K.hull([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [xe, ya, zE], [xe, yb, zE], [xf, ya, zE], [xf, yb, zE], [xm, ya, zR], [xm, yb, zR]]);
  return { ridge: 'y', zR, rise, xm, zAt: (x, y) => zR - m * Math.abs(x - xm) };
}

// A chimney of stone courses through the roof: from inside the roof (z0) to its top, a cap a pixel
// wider, the flue dark. Returns the point smoke leaves from.
function chimneyOf(K, cx, cy, cw, z0, top, mat = STONE) {
  const part = K.part();
  const side = (o, e) => (q) => {
    const U = along(q, o, e), Z = Math.floor(q.z), t = toneOf(q), course = Math.floor(Z / 3);
    if (Z % 3 === 0 || (U + (course % 2) * 2) % 4 === 0) return at(mat, t === 0 ? 2 : 1);
    return at(mat, (t === 0 ? 4 : t === -1 ? 2.6 : 2.2) + (hash(U >> 2, course, 5) < 0.2 ? -0.5 : 0));
  };
  K.face([[cx, cy + cw, z0], [cx + cw, cy + cw, z0], [cx + cw, cy + cw, top], [cx, cy + cw, top]], side([cx, cy + cw], [1, 0]), { part });
  K.face([[cx + cw, cy + cw, z0], [cx + cw, cy, z0], [cx + cw, cy, top], [cx + cw, cy + cw, top]], side([cx + cw, cy + cw], [0, -1]), { part });
  const e = 0.0625, c0 = cx - e, c1 = cx + cw + e, d0 = cy - e, d1 = cy + cw + e;
  K.box(c0, d0, top, c1, d1, top + 2, { L: (q) => at(mat, q.sun ? 5 : 3), R: () => at(mat, 2), top: (q) => (q.x > cx + 0.06 && q.x < cx + cw - 0.06 && q.y > cy + 0.06 && q.y < cy + cw - 0.06 ? at(IRON, 0) : at(mat, 5)) }, { part, shadow: false });
  K.hull([[cx, cy, top + 2], [cx + cw, cy, top + 2], [cx + cw, cy + cw, top + 2], [cx, cy + cw, top + 2], [cx, cy, 0], [cx + cw, cy + cw, 0]]);
  return K.P(cx + cw / 2, cy + cw / 2, top + 3);
}

// Stone steps up to a door on the face given ('L': towards +y, 'R': towards +x): n steps of 2
// pixels, each a sixth of a tile deep.
function stepsTo(K, face, a0, a1, wallAt, n = 2) {
  const part = K.part(), stone = (q) => (q.f.n[2] && Math.abs(q.f.n[2]) > Math.abs(q.f.n[0]) + Math.abs(q.f.n[1]) ? at(STONE, q.lit ? 5 : 4) : at(STONE, q.sun ? (q.lit ? 4 : 3) : 2));
  for (let i = 0; i < n; i++) {
    const z1 = RULES.plinth - i * 2, d = (i + 1) / 6;
    if (face === 'L') K.box(a0 - 0.06 * i, wallAt, 0, a1 + 0.06 * i, wallAt + d, z1, stone, { part });
    else K.box(wallAt, a0 - 0.06 * i, 0, wallAt + d, a1 + 0.06 * i, z1, stone, { part });
  }
}

// A flower box under a window on a face towards +y, flowers in two colours on it.
function flowerBox(K, x0, x1, y, z, cols) {
  const part = K.part();
  K.box(x0, y, z - 4, x1, y + 0.125, z, (q) => at(WOOD, q.sun ? (q.lit ? 3 : 2) : 1), { part });
  const P = K.P, n = Math.max(2, Math.round((x1 - x0) * 16 / 3));
  return () => {
    for (let i = 0; i < n; i++) {
      const [fx, fy] = P(x0 + ((i + 0.5) * (x1 - x0)) / n, y + 0.06, z + 1);
      const c = FLOWERS[cols[i % cols.length]];
      K.s.set(fx, fy - 1, c); K.s.set(fx + 1, fy - 1, c); K.s.set(fx, fy, at(LEAF_B, 2)); K.s.set(fx + 1, fy, at(LEAF_B, 3));
    }
  };
}

// A thing standing on the ground beside a building, drawn into the building's sprite after its walls
// (it stands in front of them): a sprite of its own, put down at (x, y), its shadow thrown with the rest.
function putProp(K, spr, x, y, after) {
  after.push(() => {
    const [sx, sy] = K.P(x, y, 0);
    spr.blit(K.s, sx - spr.ax, sy - spr.ay);
  });
  const r = (spr.shadow?.[0] || 6) / TW, hz = Math.min(spr.ay, 30);
  K.hull([[x - r * 0.5, y + r * 0.5, 0], [x + r * 0.5, y - r * 0.5, 0], [x, y, hz * 0.7]]);
}
// a sawhorse with a plank on it, and a few planks stacked: a carpenter's yard
function sawhorse() {
  const s = sprite(34, 26, 15, 20);
  box(s, -0.55, -0.12, 9, 1.1, 0.24, 2, WOOD, 4);                  // the plank
  for (const [x, y] of [[-0.4, -0.1], [-0.4, 0.06], [0.3, -0.1], [0.3, 0.06]]) box(s, x, y, 0, 0.07, 0.07, 9, WOOD, 2);
  box(s, -0.45, -0.04, 7, 0.9, 0.08, 2, WOOD, 3);                   // the beam between the legs
  s.outline(OUT);
  s.shadow = [12, 5];
  return s;
}
// a barrel of rolled scrolls, their ends showing
function scrolls() {
  const s = barrel();
  const x = s.ax, b = s.ay;
  for (const [dx, h, c] of [[-3, 6, 4], [0, 8, 5], [3, 5, 4], [-1, 4, 3]]) {
    s.rect(x + dx - 1, b - 12 - h, 3, h, (xx) => at(PARCHMENT, xx === x + dx - 1 ? c : c - 1));
    s.set(x + dx, b - 12 - h, at(PARCHMENT, 2));
  }
  s.outline(OUT);
  return s;
}
// an anvil on a stump
function anvil() {
  const s = sprite(24, 20, 12, 17);
  const x = s.ax, b = s.ay;
  // a low stump, then the anvil: its foot, a narrow waist, its face lit along the top, the horn
  // tapering out to the left
  s.rect(x - 3, b - 4, 7, 4, (xx) => at(TRUNK, xx < x ? 3 : 1));
  s.rect(x - 3, b - 5, 7, 1, at(TRUNK, 3));
  s.rect(x - 3, b - 6, 7, 1, at(IRON, 0));
  s.rect(x - 1, b - 8, 3, 2, (xx) => at(IRON, xx === x - 1 ? 1 : 0));
  s.rect(x - 3, b - 11, 9, 3, (xx, yy) => at(IRON, yy === b - 11 ? 2 : yy === b - 9 ? 0 : 1));
  s.rect(x - 6, b - 11, 3, 2, (xx, yy) => at(IRON, yy === b - 11 ? 2 : 1));
  s.set(x - 7, b - 11, at(IRON, 1)); s.set(x - 8, b - 11, at(IRON, 1));
  s.outline(OUT);
  s.shadow = [6, 3];
  return s;
}
// a ladder leaning on a wall: its feet at (x, y) on the ground, its top against the wall at height z
function ladderTo(K, x, y, yWall, z, after) {
  after.push(() => {
    const P = K.P, a = P(x, y, 0), b = P(x, yWall, z), a2 = P(x + 0.31, y, 0), b2 = P(x + 0.31, yWall, z);
    K.s.line(a[0], a[1], b[0], b[1], at(WOOD, 4)); K.s.line(a[0] + 1, a[1], b[0] + 1, b[1], at(WOOD, 2));
    K.s.line(a2[0], a2[1], b2[0], b2[1], at(WOOD, 3)); K.s.line(a2[0] + 1, a2[1], b2[0] + 1, b2[1], at(WOOD, 1));
    for (let k = 1; k < 8; k++) {
      const t = k / 8, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], p2 = [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t];
      K.s.line(p[0] + 2, p[1], p2[0] - 1, p2[1], at(WOOD, 4));
    }
  });
  K.hull([[x, y, 0], [x + 0.31, y, 0], [x, yWall, z], [x + 0.31, yWall, z]]);
}

// p42: the shop's keeper on the sill, a person of the street's own (folk.js), before whatever stands
// in front of the door
function keeperAt(K, o, face, x, y, after) {
  if (o.wake !== 2 || !o.person || !KEEPERS[o.kind]) return;
  const spr = o.person(KEEPERS[o.kind], (face === 'R') === !K.mirror ? 'x' : 'y');
  after.push(() => { const [sx, sy] = K.P(x, y, RULES.plinth); spr.blit(K.s, Math.round(sx) - spr.ax, Math.round(sy) - spr.ay); });
}
const KEEPERS = { studio: 'mina', build: 'tomas', words: 'aiko' };   // Eddy is a real person: his forge answers for him

// ---- the four shops: one design each, from the work its owner sells (StreetPanel.kindOf())
// Each returns {after: [drawings over the walls], top: where its chimney smokes}. Sizes are the
// rules' (RULES); a face's U and Z are in art pixels (U along the face from its left end).
const PARCHMENT = ramp('#6f5a4a', '#9b8370', '#c2a986', '#dcc59c', '#ecdcb4', '#f7ecd0');
// p42: o.wake (wakeOf()): 1, its lamps lit and its door ajar; 2, awake. Each does its own thing: Mina and
// Aiko come to the door, Tomás to his bench, the forge at Eddy's flares (street.js adds its sparks).
const DESIGNS = {
  // Mina, brand and web design: a painter's studio. One tall storey; a north window 29 wide and 23
  // high on its long side, canvases leaning inside it; a skylight in the roof; its door in the gable
  // under a lit loft window; an easel out in front.
  studio(K, o, glass) {
    const w = 3, d = 2.5, H = 40, seed = o.seed, after = [], wake = o.wake;
    const canvases = (x, y) => {
      if (y > 9) return null;
      for (const [a, b, c, top] of [[2, 9, PRODUCE.yellow, 8], [8, 13, SHUT.blue, 9], [17, 24, PRODUCE.red, 7]]) if (x >= a && x <= b && y <= top) return x === a || y === top ? at(WOOD, 4) : at(c, y > top - 3 ? 3 : 2);
      return null;
    };
    const L = (rise) => wallPaint({ o: [0, d], e: [1, 0], len: w * TW, H, rise, frame: true, beams: [4], braces: [[3, 6, 10, 36]], seed, glass,
      open: [{ u: 13, z: 9, w: 29, h: 23, cols: 5, rows: 3, inside: canvases, wake }] });
    const R = (rise) => wallPaint({ o: [w, d], e: [0, -1], len: d * TW, H, rise, frame: true, beams: [4], posts: [[12, 2], [26, 2]], seed: seed + 1, glass,
      open: [{ kind: 'door', u: 15, z: 4, w: 10, h: 25, arch: true, paint: SHUT.green, wake }, { u: 30, z: 12, w: 6, h: 9, shutters: SHUT.red, wake }, { u: 17, z: 46, w: 6, h: 7, lit: true }] });
    const sky = (C, Rr, T, q) => {
      if (q.x < 1.25 || q.x > 2.25 || Rr < 18 || Rr > 33) return null;
      const edge = q.x < 1.32 || q.x > 2.18 || Rr === 18 || Rr === 33, mid = Math.abs(q.x - 1.75) < 0.04;
      if (Rr === 18) return at(STONE, 5);   // its flashing
      return edge || mid ? at(WOOD, 1) : at(SKY_GLASS, Rr > 27 ? 2 : Rr > 22 ? 1 : 0);
    };
    const roof = gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H, ridge: 'x', roof: 'clay', seed, L, R, extra: sky });
    const top = chimneyOf(K, 2.3, 0.375, 0.375, H, roof.zR + 5);
    stepsTo(K, 'R', d - 25 / TW - 0.06, d - 15 / TW + 0.06, w);
    keeperAt(K, o, 'R', w + 0.14, d - 19 / TW, after);
    putProp(K, easel(), 0.55, d + 0.55, after);
    return { after, top };
  },
  // Tomás, design and front-end: a workshop. A storey and a loft under thatch; in the middle of its
  // long side the wall rises through the eave into a gable (a wall dormer), with the workshop's wide
  // doors standing open on the bench and the tools inside, the loft door over them and a hoist beam
  // out of its peak; the house door is in the end gable; a sawhorse in the yard.
  build(K, o, glass) {
    const w = 2.75, d = 2.5, H = 42, seed = o.seed, after = [], wake = o.wake;
    const shop = (x, y) => {   // inside the open doors: the back wall dark, a bench, tools on the wall
      if (y >= 9 && y <= 10) return at(WOOD, y === 10 ? 4 : 3);
      if (y < 9 && (x === 2 || x === 13)) return at(WOOD, 2);
      if (x >= 3 && x <= 6 && y >= 14 && y <= 18) return y === 18 || x === 3 ? at(IRON, 2) : at(IRON, 1);   // a saw
      if (x === 10 && y >= 13 && y <= 19) return at(WOOD, 4);                                       // a mallet's handle
      if (x >= 9 && x <= 11 && y >= 18 && y <= 19) return at(WOOD, 2);
      return wake ? (y < 2 ? at(WOOD, 3) : glow(y / 24 + 0.25)) : at(WOOD, y < 2 ? 1 : 0);
    };
    const gx0 = 0.625, gx1 = 2.125, gy = 1.25 + 0.125, Hd = 48, gl = (gx1 - gx0) * TW;
    const L = (rise) => wallPaint({ o: [0, d], e: [1, 0], len: w * TW, H, rise, frame: true, boards: 34, beams: [4, 34], seed, glass, open: [] });
    const R = (rise) => wallPaint({ o: [w, d], e: [0, -1], len: d * TW, H, rise, frame: true, beams: [4, 34], posts: [[12, 2], [26, 2]], seed: seed + 1, glass,
      open: [{ kind: 'door', u: 15, z: 4, w: 10, h: 25 }, { u: 16, z: 46, w: 8, h: 9, lit: true }] });
    // over the dormer the slope runs on from where it is as high as the dormer's walls
    const roof = gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H, ridge: 'x', roof: 'thatch', seed, L, R, gap: [gx0, gx1, d - (Hd - H - RULES.roof) / RULES.pitch] });
    // the wall dormer: a pixel proud of the wall, from the ground to its own gable at the street's pitch
    const front = (rise) => wallPaint({ o: [gx0, d + 0.0625], e: [1, 0], len: gl, H: Hd, rise, frame: true, boards: 34, beams: [4, 34], seed: seed + 2, glass,
      open: [{ u: 4, z: 4, w: 16, h: 24, cols: 1, rows: 1, inside: shop }, { kind: 'door', u: 8, z: 37, w: 8, h: 11, wake }] });
    const side = () => wallPaint({ o: [gx1, d + 0.0625], e: [0, -1], len: (d + 0.0625 - gy) * TW, H: Hd, frame: true, boards: 34, beams: [4, 34], seed: seed + 3, glass, open: [] });
    const dormer = gabled(K, { x0: gx0, y0: gy, x1: gx1, y1: d + 0.0625, H: Hd, ridge: 'y', roof: 'thatch', seed: seed + 5, L: front, R: side, ov: 0.125, og: 0.125 });
    // the doors stand open, each leaf turned out square to the wall; the hoist beam, a rope, its hook
    for (const x of [gx0 + 3 / TW, gx1 - 3 / TW - 0.0625]) K.box(x, d + 0.0625, 4, x + 0.0625, d + 0.5625, 28, (q) => (Math.floor(q.z) === 9 || Math.floor(q.z) === 22 ? at(IRON, 1) : at(SHUT.green, q.sun ? (q.lit ? 3 : 2) : 1)));
    const bx = (gx0 + gx1) / 2;
    K.box(bx - 0.0625, d + 0.0625, dormer.zR - 10, bx + 0.0625, d + 0.5, dormer.zR - 7, (q) => at(WOOD, q.sun ? 3 : 2));
    after.push(() => { const [rx, ry] = K.P(bx, d + 0.45, dormer.zR - 10); K.s.rect(rx, ry, 1, 9, at(KRAFT, 2)); K.s.rect(rx - 1, ry + 9, 3, 1, at(IRON, 1)); K.s.set(rx + 1, ry + 10, at(IRON, 1)); });
    const top = chimneyOf(K, 0.375, 0.5, 0.4375, H, roof.zR + 8);
    stepsTo(K, 'R', d - 25 / TW - 0.06, d - 15 / TW + 0.06, w);
    keeperAt(K, o, 'L', gx0 + 12.5 / TW, d + 0.2, after);
    putProp(K, sawhorse(), 2.45, d + 0.7, after);
    return { after, top };
  },
  // Aiko, translation and copy: a bookshop. Tall and narrow, its gable to the street, the upper floor
  // jettied out over the lower; a bay window of books under its own small roof; a barrel of scrolls
  // by the door.
  words(K, o, glass) {
    const w = 2.5, d = 2.25, H = 60, mid = 34, j = 0.125, seed = o.seed, after = [], wake = o.wake;
    const shelves = (x, y) => {   // three shelves of spines, a scroll lying on the top one
      const shelf = Math.floor(y / 6), r = y - shelf * 6;
      if (r === 0) return at(WOOD, 3);
      if (shelf === 2 && r > 3) return x > 2 && x < 12 ? at(PARCHMENT, r === 4 ? 4 : 3) : at(WOOD, 0);
      const c = BOOKS[Math.floor(hash(x >> 1, shelf, seed) * BOOKS.length)];
      const tall = 3 + Math.floor(hash(x >> 1, shelf, seed + 1) * 3);
      return r <= tall ? at(c, (x & 1) ? 1 : 2) : at(WOOD, 0);
    };
    const ground = { o: [0, d], e: [1, 0], len: w * TW, H: mid, frame: true, beams: [4], posts: [[23, 2]], seed, glass,
      open: [{ kind: 'door', u: 27, z: 4, w: 10, h: 25, arch: true, paint: SHUT.plum, wake }] };
    const gp = K.part();
    K.face([[0, d, 0], [w, d, 0], [w, d, mid], [0, d, mid]], wallPaint(ground), { part: gp });
    K.face([[w, d, 0], [w, 0, 0], [w, 0, mid], [w, d, mid]], wallPaint({ o: [w, d], e: [0, -1], len: d * TW, H: mid, frame: true, beams: [4], seed: seed + 2, glass,
      open: [{ u: 12, z: 12, w: 7, h: 11, shutters: SHUT.plum, wake }] }), { part: gp });
    // the jettied upper floor and the gable (walls from the floor up)
    const joists = { kind: 'paint', at: (U, Z, q, t) => (Z < 2 ? (U % 4 === 1 ? at(WOOD, 0) : timber(t, 1)) : undefined) };
    const L = (rise) => wallPaint({ o: [0, d + j], e: [1, 0], z0: mid, len: w * TW, H: H - mid, rise, frame: true, plinth: 0, beams: [], braces: [[3, 3, 6, 20], [37, 3, 34, 20]], seed: seed + 3, glass,
      open: [joists, { u: 6, z: 7, w: 8, h: 11, shutters: SHUT.plum, lit: true }, { u: 26, z: 7, w: 8, h: 11, shutters: SHUT.plum, wake }, { u: 17, z: 31, w: 6, h: 7, cols: 2, rows: 1, wake }] });
    const R = () => wallPaint({ o: [w, d + j], e: [0, -1], z0: mid, len: (d + j) * TW, H: H - mid, frame: true, plinth: 0, seed: seed + 4, glass,
      beams: [0], open: [{ u: 14, z: 7, w: 8, h: 11, lit: true }] });
    const roof = gabled(K, { x0: 0, y0: 0, x1: w, y1: d + j, H, foot: mid, ridge: 'y', roof: 'moss', seed, L, R });
    // the bay window: a shallow box of glass and books out from the wall, its roof at the street's pitch
    const bx0 = 4 / TW, bx1 = 22 / TW, by = d + 0.1875, part = K.part();
    const bay = { u: 1, z: 7, w: 16, h: 18, cols: 1, rows: 1, inside: shelves };
    const bayFront = (q) => { const U = along(q, [bx0, by], [1, 0]), Z = Math.floor(q.z), t = toneOf(q); const c = windowAt(bay, U, Z, q, t, glass); return c !== undefined ? c : at(WOOD, t === 0 ? 3 : 2); };
    K.face([[bx0, by, 4], [bx1, by, 4], [bx1, by, 30], [bx0, by, 30]], bayFront, { part });
    K.face([[bx1, by, 4], [bx1, d, 4], [bx1, d, 30], [bx1, by, 30]], () => at(WOOD, 1), { part });
    K.box(bx0 - 0.03, d, 0, bx1 + 0.03, by + 0.03, 4, (q) => masonry(toneOf(q), along(q, [0, d], [1, 0]), Math.floor(q.z), seed, 2, 7, 0.4), { part });
    // its roof: from the wall down to a sixteenth past its front, at the street's pitch (5 pixels in a quarter tile)
    const ra = bx0 - 0.0625, rb = bx1 + 0.0625, rf = by + 0.0625, zt = 30 + RULES.pitch * (rf - d);
    K.face([[ra, rf, 30], [rb, rf, 30], [rb, d, zt], [ra, d, zt]], roofPaint({ E: [K.P(ra, rf, 30), K.P(rb, rf, 30)], K: [K.P(ra, d, zt), K.P(rb, d, zt)], mat: 'moss', seed }), { part });
    K.face([[rb, rf, 28], [rb, d, 28], [rb, d, zt], [rb, rf, 30]], () => at(WOOD, 1), { part });
    K.hull([[bx0, d, 0], [bx1, d, 0], [bx1, by, 0], [bx0, by, 0], [bx0, by, 30], [bx1, by, 30]]);
    const flowers = [flowerBox(K, 5 / TW, 15 / TW, d + j, mid + 6, [0, 1]), flowerBox(K, 25 / TW, 35 / TW, d + j, mid + 6, [3, 2])];
    const top = chimneyOf(K, 1.625, 0.375, 0.375, H, roof.zR + 6);
    stepsTo(K, 'L', 27 / TW - 0.06, 37 / TW + 0.06, d);
    after.push(...flowers);
    keeperAt(K, o, 'L', 32 / TW, d + 0.14, after);
    putProp(K, scrolls(), 1.48, d + 0.5, after);
    putProp(K, books(), 2.55, d + 0.45, after);
    return { after, top };
  },
  // Eddy, fast and accessible websites: a locksmith's. One storey, rubble stone to the sills, its
  // shutter let down as a counter with keys on the board inside, a forge's chimney built up the gable
  // with the fire's glow at its foot, and a ramp to the door instead of steps.
  workshop(K, o, glass) {
    const w = 3, d = 2, H = 34, seed = o.seed, after = [], wake = o.wake;
    const keys = (x, y) => {   // a board of keys behind the counter: two rows of three, each on its hook
      if (y < 1 || x < 1 || x > 9) return at(WOOD, wake ? 2 : 0);
      const col = Math.floor((x - 1) / 3), c = (x - 1) % 3, row = y >= 7 ? 1 : 0, r = y - (row ? 7 : 1);
      if (r === 5 && c === 1) return at(IRON, 2);                              // the hook
      if ((r === 3 || r === 4) && c < 2) return at(BRASS, r === 4 ? 4 : 3);      // the bow
      if (r < 3 && c === 1) return at(BRASS, 2);                                // the shank
      if (r === 0 && c === 0) return at(BRASS, 2);                              // the bit
      return at(WOOD, (col % 2 ? 1 : 0) + (wake ? 2 : 0));
    };
    const L = (rise) => wallPaint({ o: [0, d], e: [1, 0], len: w * TW, H, rise, frame: true, stone: 16, beams: [16], posts: [[17, 2], [30, 2]], seed, glass,
      open: [{ kind: 'door', u: 19, z: 4, w: 10, h: 25, arch: true, paint: SHUT.blue, wake }, { u: 34, z: 13, w: 11, h: 13, cols: 1, rows: 1, inside: keys }, { u: 6, z: 14, w: 7, h: 10, lit: true }] });
    // p42: the forge flares: its fire fills the hearth's mouth to the iron, white at its foot
    const fire = { kind: 'paint', at: (U, Z, q, t) => (U >= 2 && U <= 5 && Z >= 4 && Z <= 10 ? (wake && Z < 10 ? at(LIT, (wake > 1 ? 4.4 : 3.4) - (Z - 4) * 0.4 - (U === 2 || U === 5 ? 1 : 0)) : Z === 10 || U === 2 || U === 5 ? at(IRON, 0) : (glass.push([q.px, q.py, (Z - 4) / 6]), at(GLASS, 1))) : undefined) };
    const R = (rise) => wallPaint({ o: [w, d], e: [0, -1], len: d * TW, H, rise, frame: true, stone: 16, beams: [16], seed: seed + 1, glass,
      open: [{ u: 4, z: 18, w: 6, h: 9, shutters: SHUT.blue, wake }] });
    const roof = gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H, ridge: 'x', roof: 'dusk', seed, L, R });
    // the forge's chimney built against the gable: a breast half a tile wide round the hearth, its
    // shoulders weathered back at the street's pitch, a stack above through the eave to over the ridge;
    // the fire's glow in the hearth's mouth
    const part = K.part(), zt = roof.zR + 7, b0 = 0.75, b1 = 1.25, c0 = 0.84375, c1 = 1.15625, bx1 = w + 0.25, sx1 = w + 0.25;
    const stack = (o2, e, glowing) => (q) => { const U = along(q, o2, e), Z = Math.floor(q.z); const g = glowing ? fire.at(U, Z, q, toneOf(q)) : undefined; return g !== undefined ? g : masonry(toneOf(q), U, Z, seed + 7, 3, 5); };
    K.face([[w, b1, 0], [bx1, b1, 0], [bx1, b1, 22], [w, b1, 22]], stack([w, b1], [1, 0]), { part });
    K.face([[bx1, b1, 0], [bx1, b0, 0], [bx1, b0, 22], [bx1, b1, 22]], stack([bx1, b1], [0, -1], true), { part });
    K.face([[w, b1, 22], [bx1, b1, 22], [bx1, c1, 26], [w, c1, 26]], (q) => at(STONE, q.lit ? 5 : 3), { part });
    K.face([[bx1, b1, 22], [bx1, b0, 22], [bx1, c0, 26], [bx1, c1, 26]], () => at(STONE, 2.6), { part });
    K.face([[w, c1, 22], [sx1, c1, 22], [sx1, c1, zt], [w, c1, zt]], stack([w, c1], [1, 0]), { part });
    K.face([[sx1, c1, 22], [sx1, c0, 22], [sx1, c0, zt], [sx1, c1, zt]], stack([sx1, c1], [0, -1]), { part });
    K.box(w - 0.0625, c0 - 0.0625, zt, sx1 + 0.0625, c1 + 0.0625, zt + 2, { L: (q) => at(STONE, q.sun ? 5 : 3), R: () => at(STONE, 2), top: (q) => (q.x > w + 0.04 && q.x < sx1 - 0.04 && q.y > c0 + 0.04 && q.y < c1 - 0.04 ? at(IRON, 0) : at(STONE, 5)) }, { part, shadow: false });
    K.hull([[w, b0, 0], [bx1, b0, 0], [bx1, b1, 0], [w, b1, 0], [w, c0, zt + 2], [sx1, c0, zt + 2], [sx1, c1, zt + 2], [w, c1, zt + 2]]);
    // the counter: the shutter let down on two chains
    K.box(34 / TW - 0.03, d, 10, 45 / TW + 0.03, d + 0.25, 12, (q) => at(SHUT.blue, q.sun ? (q.lit ? 3 : 2) : 1));
    after.push(() => { for (const x of [34.5 / TW, 44.5 / TW]) { const a = K.P(x, d + 0.22, 12), b = K.P(x, d, 26); K.s.line(a[0], a[1], b[0], b[1], at(IRON, 2)); } });
    // the ramp to the door: from the street up to its sill, as wide as the door and its posts
    const r0 = 18 / TW, r1 = 30 / TW, rd = d + 0.5, rp = K.part(), stone = (q) => at(STONE, q.sun ? (q.lit ? 4 : 3) : 2);
    K.face([[r0, rd, 0], [r1, rd, 0], [r1, d, RULES.plinth], [r0, d, RULES.plinth]], (q) => at(STONE, (q.lit ? 4 : 3) + ((Math.floor((rd - q.y) * 16) % 3 === 0) ? 0.5 : 0)), { part: rp });
    K.face([[r1, rd, 0], [r1, d, 0], [r1, d, RULES.plinth]], stone, { part: rp });
    K.hull([[r0, rd, 0], [r1, rd, 0], [r1, d, 4], [r0, d, 4]]);
    putProp(K, anvil(), w + 0.5, 0.375, after);
    return { after, top: K.P(w + 0.125, 1, roof.zR + 10) };
  },
};

// A shop on the street (layout.js shop()): its design from its kind of work, or, for a house with no
// kind (your own, built on the lot: lot.js), a plain gabled house from its own numbers. Either way the
// same projection, pitch, plinth and light.
export function house(o) {
  const design = DESIGNS[o.kind];
  if (!design) return plainHouse(o);
  const span = o.w + o.d;
  const s = sprite(Math.ceil((span + 1.8) * TW) + 40, Math.ceil(span * TH) + 170, Math.ceil((o.d + 0.9) * TW) + 20, 140);
  const K = new Mason(s, !!o.mirror), glass = [];
  const { after, top } = design(K, o, glass);
  K.finish();
  for (const f of after) f();
  s.outline(OUT);
  s.glass = glass;
  s.chimneyTop = top;
  return s;
}

// Your own house on the lot (lot.js yoursHouse()): one storey, a gable over its door, its windows
// where lot.js puts them. Its sprite is the size lot.js expects (its build is drawn in frames of
// that size).
function plainHouse(o) {
  const { w, d, H } = o, ov = o.ov ?? 0.3;
  const s = sprite(Math.ceil((w + d + 2 * ov) * TW) + 12, Math.ceil((w + d) * TH + H + o.rh + 40), Math.ceil((d + ov) * TW) + 6, H + o.rh + 32);
  const K = new Mason(s), glass = [];
  const base = o.base ?? RULES.plinth;
  const opens = (face) => [
    ...(o.door && o.door.face === face ? [{ kind: 'door', u: o.door.u, z: base, w: o.door.w, h: o.door.h }] : []),
    ...((o.wins && o.wins[face]) || []).map((v) => ({ u: v.u, z: v.z, w: v.w, h: v.h, shutters: v.shutter ? ramp(...v.shutter) : null, lit: true })),   // its owner has it open: every window can light
  ];
  const L = (rise) => wallPaint({ o: [0, d], e: [1, 0], len: w * TW, H, rise, frame: true, plinth: base, beams: [base], seed: o.seed, glass, open: opens('L') });
  const R = (rise) => wallPaint({ o: [w, d], e: [0, -1], len: d * TW, H, rise, frame: true, plinth: base, beams: [base], seed: o.seed + 1, glass, open: opens('R') });
  const roof = gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H, ridge: o.ridge === 'x' ? 'x' : 'y', roof: o.roof || 'tile', seed: o.seed, L, R });
  if (o.chimney) s.chimneyTop = chimneyOf(K, o.chimney[0], o.chimney[1], 0.3125, H, roof.zR + (o.chimneyH ?? 8));
  if (o.door) {
    const { face, u, w: dw } = o.door;
    if (face === 'L') stepsTo(K, 'L', u / TW - 0.06, (u + dw) / TW + 0.06, d, 1);
    else stepsTo(K, 'R', d - (u + dw) / TW - 0.06, d - u / TW + 0.06, w, 1);
  }
  K.finish();
  s.outline(OUT);
  s.glass = glass;
  return s;
}

// What tools/street-row-houses.mjs builds the board's row of houses from: the same mason, the same
// materials and light as the shops above, at half their size.
export const MASONRY = { Mason, gabled, roofPaint, plaster, toneOf, along, SHUT, BOARD, BOOKS, SKY_GLASS, SLATE, PRODUCE };

// A plain box with planks, lit from the upper left. mat is a ramp; k its middle tone.
export function box(s, x, y, z, sx, sy, sz, mat, k = 3, plank = 0) {
  const P = s.P;
  s.para(P(x, y + sy, z), sub(P(x + sx, y + sy, z), P(x, y + sy, z)), [0, -sz], (u, v) => at(mat, k - (plank && ((v * sz) | 0) % plank === 0 ? 1 : 0)));
  s.para(P(x + sx, y + sy, z), sub(P(x + sx, y, z), P(x + sx, y + sy, z)), [0, -sz], (u, v) => at(mat, k - 1 - (plank && ((v * sz) | 0) % plank === 0 ? 1 : 0)));
  s.para(P(x, y, z + sz), sub(P(x + sx, y, z + sz), P(x, y, z + sz)), sub(P(x, y + sy, z + sz), P(x, y, z + sz)), () => at(mat, k + 1));
}

// ------------------------------------------------------------------ trees
export function conifer(size, seed) {
  const r = rng(seed);
  const hgt = Math.round(46 * size), wid = Math.round(30 * size);
  const s = sprite(wid + 8, hgt + 10, (wid + 8) >> 1, hgt + 6);
  const cx = s.ax, base = s.ay;
  s.rect(cx - 2, base - 7, 4, 7, (x) => at(TRUNK, x < cx ? 2 : 1));
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const bot = base - 5 - f * hgt * 0.78, th = hgt * (0.4 - f * 0.05), hw = wid / 2 * (1 - f * 0.62);
    const top = bot - th, jag = r() * 9;
    for (let y = Math.floor(top); y <= bot + 2; y++) for (let x = Math.floor(cx - hw - 1); x <= cx + hw + 1; x++) {
      const ty = (y + 0.5 - top) / th;   // 0 at the tip, 1 at the skirt
      const dx = x + 0.5 - cx;
      const half = hw * Math.pow(Math.max(0, ty), 0.85);
      const skirt = bot + Math.sin(dx * 0.95 + jag) * 1.3 + (Math.abs(dx) / hw) * 2.2;
      if (Math.abs(dx) > half || y + 0.5 > skirt) continue;
      let k = 3.1 - (dx / hw) * 1.3 + (1 - ty) * 0.6 + (hash(x, y >> 1, seed) - 0.5) * 1.1;
      if (y + 0.5 > skirt - 1.6) k -= 1.6;   // the shadowed rim of each tier
      if (dx < -half * 0.45 && hash(x, y, seed + 1) < 0.3) k += 1;
      s.set(x, y, at(CONIFER, k));
    }
  }
  s.outline(OUT_G);
  s.shadow = [wid * 0.42, wid * 0.22];
  return s;
}

export function roundTree(size, seed, leaf = LEAF_A, bush = false) {
  const r = rng(seed);
  const R0 = Math.round(19 * size), trunkH = bush ? 0 : Math.round(14 * size);
  const s = sprite(R0 * 2 + 12, R0 * 2 + trunkH + 14, R0 + 6, R0 * 2 + trunkH + 8);
  const cx = s.ax, cy = s.ay - trunkH - R0 * 0.9;
  if (!bush) {
    const tb = s.ay;
    s.poly([[cx - 3, tb], [cx + 4, tb], [cx + 2, cy + R0 * 0.4], [cx - 2, cy + R0 * 0.4]], (x) => at(TRUNK, x < cx ? 2 : 1));
    s.set(cx - 4, tb - 1, at(TRUNK, 1)); s.set(cx + 4, tb - 1, at(TRUNK, 0));
  }
  // leaf clumps, back to front; each keeps a dark lower rim so the crown reads as clusters
  const clumps = [];
  const n = bush ? 5 : 9;
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R0 * 0.55;
    clumps.push([cx + Math.cos(a) * d * 1.05, cy + Math.sin(a) * d * 0.85, R0 * (0.42 + r() * 0.18)]);
  }
  clumps.push([cx, cy, R0 * 0.62]);
  clumps.sort((p, q) => p[1] - q[1]);
  for (const [qx, qy, qr] of clumps) {
    for (let y = Math.floor(qy - qr); y <= qy + qr; y++) for (let x = Math.floor(qx - qr); x <= qx + qr; x++) {
      const nx = (x + 0.5 - qx) / qr, ny = (y + 0.5 - qy) / qr, d2 = nx * nx + ny * ny;
      const bump = 1 + Math.sin(Math.atan2(ny, nx) * 7 + qx) * 0.06;
      if (d2 > bump * bump) continue;
      const l = -0.62 * nx - 0.78 * ny;   // light from the upper left
      let k = 3 + l * 2 + (hash(x >> 1, y >> 1, seed) - 0.5) * 1.2 - (cy - qy) / R0 * -0.6;
      if (d2 > 0.72 * bump * bump && nx * 0.6 + ny * 0.8 > 0.2) k = 0.6;
      if (l > 0.35 && hash(x, y, seed + 2) < 0.22) k += 1.2;
      s.set(x, y, at(leaf, k));
    }
  }
  s.outline(OUT_G);
  s.shadow = [R0 * 1.05, R0 * 0.45];
  return s;
}

// ------------------------------------------------------------------ small things
export function lamp(seed = 0) {
  const s = sprite(11, 44, 5, 41);
  const x = s.ax, b = s.ay;
  s.rect(x - 2, b - 2, 5, 3, at(IRON, 1));
  s.rect(x - 1, b - 30, 2, 28, (xx) => at(IRON, xx === x - 1 ? 2 : 0));
  // the lantern: a cap, glass, a base
  s.rect(x - 3, b - 31, 7, 1, at(IRON, 1));
  s.rect(x - 3, b - 38, 7, 7, at(IRON, 0));
  s.rect(x - 2, b - 37, 5, 5, at(KRAFT, 1));
  s.rect(x - 2, b - 40, 5, 2, at(IRON, 1));
  s.set(x, b - 41, at(IRON, 2));
  s.outline(OUT);
  s.glass = [];
  for (let yy = b - 37; yy < b - 32; yy++) for (let xx = x - 2; xx < x + 3; xx++) s.glass.push([xx, yy, (yy - (b - 37)) / 5]);
  s.shadow = [6, 3];
  return s;
}

export function barrel() {
  const s = sprite(14, 18, 7, 15);
  const x = s.ax, b = s.ay;
  s.disc(x, b - 2, 5.5, 3, at(WOOD, 1));
  s.rect(x - 5, b - 12, 11, 10, (xx, yy) => {
    let k = 3.2 - (xx - x) / 5 * 1.2;
    if (yy === b - 4 || yy === b - 10) return at(IRON, 1);
    if ((xx - x + 6) % 3 === 0) k -= 0.8;
    return at(WOOD, k);
  });
  s.disc(x, b - 12, 5.5, 2.6, (xx) => at(WOOD, 3 + (xx < x ? 0.5 : 0)));
  s.disc(x, b - 12, 3.6, 1.6, at(WOOD, 2));
  s.outline(OUT);
  s.shadow = [6, 3];
  return s;
}

export function rock(size, seed) {
  const r = rng(seed);
  const rx = Math.round(5 + size * 5), ry = Math.round(3 + size * 3.5);
  const s = sprite(rx * 2 + 6, ry * 2 + 6, rx + 3, ry * 2 + 3);
  const cx = s.ax, cy = s.ay - ry;
  const wob = r() * 6;
  s.disc(cx, cy, rx, ry, (x, y, dx, dy) => {
    const l = -0.6 * dx - 0.8 * dy;
    return at(STONE, 2.4 + l * 1.6 + (hash(x, y, seed) - 0.5) * 0.8 + Math.sin(dx * 3 + wob) * 0.3);
  });
  s.outline(OUT);
  s.shadow = [rx * 0.9, ry * 0.6];
  return s;
}

// A crate of goods; goods is a list of produce colours (or 'books', 'paint', 'planks', 'parts').
function crateInto(s, x, y, z, sx, sy, goods, seed) {
  box(s, x, y, z, sx, sy, 5, WOOD, 3, 3);
  const P = s.P, top = z + 5;
  // the goods heaped on top
  const o = P(x + 0.04, y + 0.04, top), e1 = sub(P(x + sx - 0.04, y + 0.04, top), o), e2 = sub(P(x + 0.04, y + sy - 0.04, top), o);
  if (goods === 'books') {
    s.para(o, e1, e2, (u, v, px, py) => { const k = Math.floor(u * 5); const c = [PRODUCE.red, PRODUCE.green, PRODUCE.plum, PRODUCE.yellow, AWNINGS.green[0]][k % 5]; return at(c, v > 0.8 ? 2 : 1 + (py % 3 === 0 ? 1 : 0)); });
    return;
  }
  if (goods === 'planks') {
    s.para(o, e1, e2, (u, v) => at(WOOD, 4 - ((v * 4) | 0) % 2 + (u > 0.95 ? -1 : 0)));
    return;
  }
  const cols = goods === 'paint' ? [PRODUCE.red, PRODUCE.yellow, AWNINGS.green[0], PRODUCE.plum] : goods === 'parts' ? [STONE, IRON, KRAFT] : goods.map((g) => PRODUCE[g]);
  s.para(o, e1, e2, (u, v, px, py) => {
    const cell = ((px >> 1) + (py >> 1) * 3) + Math.floor(seed);
    const c = cols[Math.abs(cell) % cols.length];
    const hi = (px % 2 === 0 && py % 2 === 0);
    return at(c, hi ? 3 : (px + py) % 2 ? 1 : 2);
  });
  // heap: a row of rounded goods poking above the rim
  for (let t = 0.1; t < 0.95; t += 0.16) {
    const [hx, hy] = P(x + sx * t, y + sy * 0.5, top + 1);
    const c = cols[Math.floor(t * 10 + seed) % cols.length];
    s.set(hx, hy - 1, at(c, 2)); s.set(hx + 1, hy - 1, at(c, 3)); s.set(hx, hy - 2, at(c, 3));
  }
}

// A market stall: four posts, a counter of crates, a striped awning with a scalloped valance.
export function stall(o) {
  const { w = 1.8, d = 1.25, awning = 'red', goods = [['red', 'orange'], ['green', 'yellow']], seed = 1 } = o;
  const [A, Bc] = AWNINGS[awning];
  const zf = 30, zb = 37, ov = 0.14;
  const s = sprite(Math.ceil((w + d + 2 * ov) * TW) + 12, Math.ceil((w + d) * TH + zb + 22), Math.ceil((d + ov) * TW) + 6, zb + 16);
  const P = s.P;
  // back posts, counter, front posts
  const post = (x, y) => { const [px, py] = P(x, y, 0); s.rect(px - 1, py - zf - 2, 2, zf + 2, (xx) => at(WOOD, xx === px - 1 ? 3 : 1)); };
  post(0.06, 0.06); post(w - 0.06, 0.06);
  box(s, 0.08, d * 0.42, 0, w - 0.16, d * 0.5, 11, WOOD, 3, 3);
  const n = Math.max(2, Math.round(w / 0.55));
  for (let i = 0; i < n; i++) {
    const g = goods[i % goods.length];
    crateInto(s, 0.12 + (i * (w - 0.24)) / n, d * 0.45, 11, (w - 0.24) / n - 0.05, d * 0.42, g, seed + i * 3);
  }
  post(0.06, d - 0.06); post(w - 0.06, d - 0.06);
  // awning: one slope from the back down to the front, stripes running down it
  const o0 = P(-ov, d + ov, zf), e1 = sub(P(w + ov, d + ov, zf), o0), e2 = sub(P(-ov, -ov, zb), o0);
  const stripes = Math.max(4, Math.round((w + 2 * ov) * TW / 5.5));
  const stripe = (u) => Math.floor(u * stripes) % 2;
  s.para(o0, e1, e2, (u, v) => {
    const r = stripe(u) ? Bc : A;
    let k = 1.8 + v * 1.3;
    if ((u * stripes) % 1 < 0.12) k -= 0.6;
    return at(r, k);
  });
  // valance on the front edge, scalloped
  const vh = 5;
  s.para(P(-ov, d + ov, zf), e1, [0, vh], (u, v, px, py) => {
    const t = (u * stripes) % 1, depth = 2.2 + Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * 2.6;
    if (v * vh > depth) return 0;
    return at(stripe(u) ? Bc : A, 2.4 - v * 1.4);
  });
  // valance on the right edge
  const oR = P(w + ov, d + ov, zf), eR = sub(P(w + ov, -ov, zb), oR);
  const sr = Math.max(2, Math.round((d + 2 * ov) * TW / 5.5));
  s.para(oR, eR, [0, vh], (u, v) => {
    const t = (u * sr) % 1, depth = 2 + Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * 2.4;
    if (v * vh > depth) return 0;
    return at(Math.floor(u * sr) % 2 ? Bc : A, 1.4 - v);
  });
  s.outline(OUT);
  s.shadow = [(w + d) * 9, (w + d) * 4];
  return s;
}

// A loose crate or two on the ground.
export function crates(goods, seed) {
  const s = sprite(40, 30, 20, 22);
  crateInto(s, -0.45, -0.2, 0, 0.55, 0.45, goods[0], seed);
  if (goods[1]) crateInto(s, 0.15, 0.05, 0, 0.5, 0.42, goods[1], seed + 2);
  s.outline(OUT);
  s.shadow = [14, 6];
  return s;
}

// A fence run along a world line, posts every half tile with two rails.
export function fence(len, axis) {
  const s = sprite(Math.ceil(len * TW) + 14, Math.ceil(len * TH) + 22, axis === 'x' ? 6 : Math.ceil(len * TW) + 6, 16);
  const P = s.P;
  const pt = (t) => (axis === 'x' ? [t, 0] : [0, t]);
  for (const z of [4, 8]) {
    const [a, b] = [P(...pt(0), z), P(...pt(len), z)];
    s.line(a[0], a[1], b[0], b[1], at(WOOD, 3));
    s.line(a[0], a[1] + 1, b[0], b[1] + 1, at(WOOD, 1));
  }
  for (let t = 0; t <= len + 1e-6; t += 0.5) {
    const [x, y] = P(...pt(t), 0);
    s.rect(x - 1, y - 11, 2, 11, (xx) => at(WOOD, xx === x - 1 ? 3 : 1));
    s.set(x - 1, y - 12, at(WOOD, 4));
  }
  s.outline(OUT);
  return s;
}

// A shop's sign (design plan phase 2, "signs on the houses"): an iron bracket on the corner post on
// the side of the shop's door, just under the eave. A wall plate, an arm reaching out level (the
// board faces the street square on, as a hanging sign swings to), a scroll under the arm, a curl at
// its end, two rings down to the board. The board, its picture and the brass plate are HTML (the
// words stay sharp; street.css); this draws the iron. Lit from the upper left: the arm's top row
// and the plate's left column catch the light.
//
// boardW: the board's width in art pixels; side: 1, the arm reaches right (the house's right
// corner), or -1, left (its left corner); z: the mount's height above the ground, so the sprite's
// anchor is the corner's foot and it sorts with the house.
export function wallBracket(boardW, side = 1, z = 24) {
  const armLen = boardW + 6, W0 = armLen + 6;
  const mx = side > 0 ? 2 : W0 - 3, my = 6;
  const s = sprite(W0, 16, mx, my + z);
  const dir = side > 0 ? 1 : -1;
  // the wall plate
  const px = side > 0 ? mx - 1 : mx;
  s.rect(px, my - 4, 2, 10, (xx, yy) => (yy === my - 4 || yy === my + 5 ? OUT : at(IRON, xx === px ? 2 : 1)));
  // the arm: its top row in the light, its underside dark
  const a0 = side > 0 ? mx + 1 : mx - armLen, a1 = side > 0 ? mx + armLen : mx - 1;
  s.rect(a0, my - 1, a1 - a0 + 1, 1, at(IRON, 2));
  s.rect(a0, my, a1 - a0 + 1, 1, OUT);
  // a curl at the arm's end, turned up
  const ex = side > 0 ? a1 : a0;
  for (const [u, v] of [[1, -1], [1, -2], [0, -3], [-1, -3]]) s.set(ex + dir * u, my + v, at(IRON, 2));
  // the brace: from the plate's foot up under the arm in steps of two
  for (const [u, v] of [[1, 5], [2, 5], [3, 4], [4, 4], [5, 3], [6, 3], [7, 2], [8, 2], [9, 1], [10, 1]]) s.set(mx + dir * u, my + v, at(IRON, 1));
  // two rings down to the board's top corners
  const bx = side > 0 ? mx + 3 : mx - 3 - boardW;
  for (const rx of [bx + 3, bx + boardW - 4]) for (let j = 1; j <= 3; j++) s.set(rx, my + j, at(IRON, 1));
  s.board = { x: bx, y: my + 4, w: boardW };
  return s;
}

// The empty lot's board, nailed to a stake driven into the lot: new pine, like the board (HTML).
// boardW, boardH: the board's size in art pixels; the stake stands up behind its middle, its top
// two pixels above the board. left: how far the board is nailed left of the stake's middle, so a
// long name stays inside the picture.
export function lotStake(boardW, boardH = 12, left = 0) {
  const H = boardH + 12;
  const s = sprite(boardW + 8, H + 6, Math.round(boardW / 2) + 4 + left, H + 2);
  const x = s.ax, b = s.ay;
  s.rect(x - 1, b - H, 3, H, (xx, yy) => (yy === b - H ? at(PINE_W, 5) : at(PINE_W, xx === x - 1 ? 4 : xx === x ? 3 : 1)));
  s.rect(x - 2, b - 1, 5, 2, at(DIRT, 1));
  s.outline(OUT);
  s.board = { x: x - Math.floor(boardW / 2) - left, y: b - H + 2, w: boardW };
  s.shadow = [4, 2];
  return s;
}

// The market gate: two posts, a beam with a little tiled roof, a lantern on each post.
export function gate(span, axis = 'x') {
  const s = sprite(Math.ceil(span * TW * 1.2) + 30, 90, axis === 'x' ? 14 : Math.ceil(span * TW) + 14, 74);
  const P = s.P;
  const pt = (t, z = 0) => (axis === 'x' ? P(t, 0, z) : P(0, t, z));
  const H = 48;
  for (const t of [0, span]) {
    const [x, y] = pt(t);
    s.rect(x - 2, y - H, 4, H, (xx) => at(WOOD, xx < x - 1 ? 4 : xx < x ? 3 : 1));
    s.rect(x - 3, y - 3, 6, 3, at(STONE, 2));
  }
  // beam and roof
  const a = pt(-0.25, H), b = pt(span + 0.25, H);
  for (let k = 0; k < 4; k++) s.line(a[0], a[1] - k, b[0], b[1] - k, at(WOOD, k === 0 ? 1 : 3));
  const r0 = pt(-0.4, H + 3), r1 = pt(span + 0.4, H + 3);
  s.poly([[r0[0], r0[1]], [r1[0], r1[1]], [r1[0], r1[1] - 8], [r0[0], r0[1] - 8]], (x, y) => at(TILE, 3 + ((y - r0[1]) % 3 === 0 ? -1.4 : 0.4) + (x % 6 === 0 ? -1 : 0)));
  const poles = [];
  for (const t of [-0.32, span + 0.32]) {
    const [px, py] = pt(t, H + 10);
    s.rect(Math.round(px), Math.round(py) - 9, 1, 10, at(IRON, 1));
    s.set(Math.round(px), Math.round(py) - 10, at(BRASS, 3));
    poles.push([Math.round(px) + 1, Math.round(py) - 9]);
  }
  s.outline(OUT);
  s.poles = poles;
  s.lamps = [pt(0, H - 8), pt(span, H - 8)];
  s.shadow = [span * 10, span * 4];
  return s;
}

// A plank bridge over a stream, along an axis.
export function bridge(len, wid, axis = 'x') {
  const s = sprite(Math.ceil((len + wid) * TW) + 20, Math.ceil((len + wid) * TH) + 34, Math.ceil(wid * TW) + 10, 20);
  const P = s.P;
  const pt = (t, q, z) => (axis === 'x' ? P(t, q, z) : P(q, t, z));
  const z = 4;
  const o = pt(0, 0, z), e1 = sub(pt(len, 0, z), o), e2 = sub(pt(0, wid, z), o);
  s.para(o, e1, e2, (u, v) => at(WOOD, 3.4 + ((u * len * 7) % 1 < 0.22 ? -1.6 : 0) + (hash((u * len * 7) | 0, 1, 9) - 0.5)));
  // the deck's edge
  s.para(pt(0, wid, z), e1, [0, 3], () => at(WOOD, 1));
  for (const q of [0.04, wid - 0.04]) {
    for (let t = 0; t <= len + 1e-6; t += len / 3) { const [x, y] = pt(t, q, z); s.rect(x - 1, y - 10, 2, 10, (xx) => at(WOOD, xx === x - 1 ? 4 : 2)); }
    const a = pt(0, q, z + 9), b = pt(len, q, z + 9);
    s.line(a[0], a[1], b[0], b[1], at(WOOD, 4)); s.line(a[0], a[1] + 1, b[0], b[1] + 1, at(WOOD, 2));
  }
  s.outline(OUT);
  return s;
}

// The goods a member's shop shows, from their kind of work.
export function easel() {
  const s = sprite(20, 34, 10, 31);
  const x = s.ax, b = s.ay;
  s.line(x - 5, b, x - 1, b - 26, at(WOOD, 2)); s.line(x + 5, b, x + 1, b - 26, at(WOOD, 2)); s.line(x + 1, b - 2, x + 1, b - 22, at(WOOD, 1));
  s.rect(x - 7, b - 25, 14, 12, (xx, yy) => {   // a little painting: sky, a hill, a sun
    if (xx === x - 7 || xx === x + 6 || yy === b - 25 || yy === b - 14) return at(WOOD, 4);
    if (yy > b - 19 + Math.sin((xx - x) * 0.6) * 1.5) return at(LEAF_B, 4);
    if ((xx - x - 2) ** 2 + (yy - (b - 21)) ** 2 < 3) return at(PRODUCE.yellow, 3);
    return hex('#9fc3c9');
  });
  s.rect(x - 8, b - 13, 16, 2, at(WOOD, 3));
  s.outline(OUT);
  s.shadow = [7, 3];
  return s;
}
export function ladder() {
  const s = sprite(16, 46, 4, 43);
  const x = s.ax, b = s.ay;
  s.line(x, b, x + 6, b - 40, at(WOOD, 3)); s.line(x + 5, b, x + 11, b - 40, at(WOOD, 2));
  for (let k = 4; k < 40; k += 6) { const t = k / 40; s.line(x + 6 * t, b - k, x + 5 + 6 * t, b - k, at(WOOD, 4)); }
  s.outline(OUT);
  return s;
}
export function planks() {
  const s = sprite(46, 24, 18, 18);
  for (let i = 0; i < 4; i++) box(s, -0.9, -0.1 + (i % 2) * 0.05, i * 2.2, 1.6, 0.3, 2, WOOD, 4 - (i % 2));
  s.outline(OUT);
  s.shadow = [16, 5];
  return s;
}
export function bench() {
  const s = sprite(46, 30, 18, 22);
  box(s, -0.7, -0.25, 9, 1.3, 0.5, 2, WOOD, 3);
  for (const [x, y] of [[-0.65, -0.2], [0.5, -0.2], [-0.65, 0.18], [0.5, 0.18]]) box(s, x, y, 0, 0.08, 0.08, 9, WOOD, 2);
  box(s, -0.5, -0.15, 11, 0.3, 0.2, 3, IRON, 1);
  box(s, 0.1, -0.1, 11, 0.25, 0.25, 4, KRAFT, 3);
  s.outline(OUT);
  s.shadow = [14, 5];
  return s;
}

// The waterfall: a ledge of rocks with a ribbon of water down its front.
export function falls() {
  const s = sprite(64, 46, 32, 40);
  const x = s.ax, b = s.ay;
  for (const [dx, dy, r] of [[-20, -10, 9], [-9, -18, 10], [6, -19, 10], [19, -11, 9], [-26, -2, 6], [25, -3, 6]]) {
    s.disc(x + dx, b + dy, r, r * 0.8, (xx, yy, nx, ny) => at(STONE, 2.4 + (-0.6 * nx - 0.8 * ny) * 1.6 + (hash(xx, yy, 4) - 0.5) * 0.8));
  }
  s.rect(x - 4, b - 26, 8, 24, (xx, yy) => at(WATER, 4.6 + ((xx + yy * 3) % 5 === 0 ? 1.4 : 0) + (xx === x - 4 ? -1 : 0)));
  s.rect(x - 7, b - 3, 14, 3, (xx, yy) => (hash(xx, yy, 5) < 0.5 ? at(WATER, 6) : at(WATER, 5)));
  s.outline(OUT);
  return s;
}


// The red pillar box at the post office door: a round body, a domed cap, one slot. Letters for the
// arbiter program go in here and nowhere else. s.slot is the slot's middle, sprite coords.
export function mailbox() {
  const s = sprite(26, 46, 13, 42);
  const x = s.ax, b = s.ay, r = 7;
  // plinth
  s.disc(x, b - 1, r + 2, 3.2, at(STONE, 2));
  s.rect(x - r - 2, b - 4, 2 * r + 5, 3, (xx) => at(STONE, xx < x ? 3 : 2));
  s.disc(x, b - 4, r + 2, 3.2, at(STONE, 4));
  // body: a cylinder lit from the left
  const body = (xx, yy) => {
    const t = (xx + 0.5 - x) / r;
    let k = 3.2 - t * 1.6 - (t < -0.72 ? 0.8 : 0) + (t > 0.55 ? -0.6 : 0);
    if (t < -0.35 && t > -0.62 && yy > b - 26) k += 1.2;   // the highlight down the left
    return at(RED, k);
  };
  s.rect(x - r, b - 30, 2 * r + 1, 26, body);
  s.disc(x, b - 5, r + 0.5, 2.6, body);
  // the band and lip under the cap
  s.rect(x - r - 1, b - 33, 2 * r + 3, 3, (xx) => at(RED, xx < x - 2 ? 2.6 : 1.6));
  s.disc(x, b - 33, r + 1.5, 2.8, (xx) => at(RED, xx < x ? 3.4 : 2.4));
  // the dome
  s.disc(x, b - 35, r, 5.5, (xx, yy, nx, ny) => at(RED, 3 - nx * 1.4 - ny * 1.1 + (nx < -0.2 && ny < -0.1 ? 1 : 0)));
  s.rect(x - 1, b - 42, 3, 2, at(RED, 2));
  // the slot, dark, with a brass lip
  const sy = b - 24;
  s.rect(x - 4, sy, 9, 2, at(IRON, 0));
  s.rect(x - 5, sy - 1, 11, 1, at(BRASS, 3));
  s.rect(x - 5, sy + 2, 11, 1, at(BRASS, 1));
  // the door below, a blank plate on it
  s.rect(x - 4, b - 18, 9, 1, at(RED, 1)); s.rect(x - 4, b - 9, 9, 1, at(RED, 1));
  s.rect(x - 4, b - 18, 1, 10, at(RED, 1)); s.rect(x + 4, b - 18, 1, 10, at(RED, 1));
  s.rect(x - 2, b - 16, 5, 3, at(PLASTER, 5));
  s.outline(OUT);
  s.slot = [x, sy + 1];
  s.shadow = [9, 4];
  return s;
}

// A crate of books by the copywriter's door.
export function books() {
  const s = sprite(40, 30, 20, 22);
  crateInto(s, -0.35, -0.2, 0, 0.62, 0.45, 'books', 2);
  s.outline(OUT);
  s.shadow = [12, 5];
  return s;
}

// The box around a sprite's drawn pixels, placed at (ox, oy): a building as a pointer target.
function tight(spr, ox, oy) {
  if (!spr.tight) {
    let x0 = spr.w, y0 = spr.h, x1 = -1, y1 = -1;
    for (let y = 0; y < spr.h; y++) for (let x = 0; x < spr.w; x++) if (spr.px[y * spr.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    spr.tight = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  return { x: spr.tight.x + ox, y: spr.tight.y + oy, w: spr.tight.w, h: spr.tight.h };
}

// ------------------------------------------------------------------ the scene
// layout: world positions (make.mjs + LAYOUTS in market.js); W, H: art size; cam: [ox, oy].
export function paintMarket(L, W, H, cam, signSizes, opt = {}) {
  const proj = projector(cam[0], cam[1]);
  const { P } = proj;
  const buf = new Buf(W, H), mat = new Uint8Array(W * H);
  const corners = [proj.W(0, 0), proj.W(W, 0), proj.W(0, H), proj.W(W, H)];
  const bx0 = Math.min(...corners.map((c) => c[0])) - 3, bx1 = Math.max(...corners.map((c) => c[0])) + 3;
  const by0 = Math.min(...corners.map((c) => c[1])) - 3, by1 = Math.max(...corners.map((c) => c[1])) + 3;

  // fields
  const road = new Field(bx0, by0, bx1, by1), water = new Field(bx0, by0, bx1, by1), dirt = new Field(bx0, by0, bx1, by1), civic = new Field(bx0, by0, bx1, by1);
  for (const p of L.civic || []) civic.stamp(p.x, p.y, Math.max(p.rx, p.ry) + 1.2, (dx, dy) => (Math.hypot(dx / p.rx, dy / p.ry) - 1) * Math.min(p.rx, p.ry));
  const paths = L.roads.map((r) => ({ ...r, path: smoothPath(r.pts) }));
  for (const r of paths) for (const [x, y] of r.path) road.stamp(x, y, r.hw + 1.2, (dx, dy) => Math.hypot(dx, dy) - r.hw);
  for (const p of L.plazas) road.stamp(p.x, p.y, Math.max(p.rx, p.ry) + 1.2, (dx, dy) => (Math.hypot(dx / p.rx, dy / p.ry) - 1) * Math.min(p.rx, p.ry));
  // islands of grass in the middle of the avenue, where the stalls stand
  for (const p of L.islands || []) road.carve(p.x, p.y, Math.max(p.rx, p.ry) + 0.6, (dx, dy) => (Math.hypot(dx / p.rx, dy / p.ry) - 1) * Math.min(p.rx, p.ry));
  for (const p of L.ponds) {
    const k = p.seed || 1;
    water.stamp(p.x, p.y, Math.max(p.rx, p.ry) + 1.4, (dx, dy) => {
      const a = Math.atan2(dy, dx), wob = 1 + (vnoise(Math.cos(a) * 2 + k * 5, Math.sin(a) * 2, k) - 0.5) * 0.35;
      return (Math.hypot(dx / p.rx, dy / p.ry) - wob) * Math.min(p.rx, p.ry);
    });
  }
  for (const st of L.streams || []) for (const [x, y] of smoothPath(st.pts)) water.stamp(x, y, st.hw + 1, (dx, dy) => Math.hypot(dx, dy) - st.hw);
  for (const dz of L.dirt || []) dirt.stamp(dz.x, dz.y, Math.max(dz.rx, dz.ry) + 0.6, (dx, dy) => (Math.hypot(dx / dz.rx, dy / dz.ry) - 1) * 0.6);


  // ---- things on the ground
  const things = [];   // { spr, at: [x, y] world base, depth, sx, sy (sprite placement) }
  const put = (spr, x, y, extra = {}) => { things.push({ spr, x, y, depth: extra.depth ?? x + y, ...extra }); return spr; };
  const info = { houses: {}, signs: {}, lamps: {}, stops: {}, glass: [], chimneys: {}, poles: [], occluders: [], wet: [] };
  const occupied = [];   // world rectangles no tree may stand in
  const keep = (x0, y0, x1, y1) => occupied.push([x0, y0, x1, y1]);

  for (const hs of L.houses) {
    const spr = house(hs);
    put(spr, hs.x, hs.y, { depth: hs.x + hs.w + hs.y + hs.d - 0.3, house: hs, wake: (wake, person) => house({ ...hs, wake, person }), box: [hs.x, hs.y, hs.x + hs.w, hs.y + hs.d] });
    keep(hs.x - 0.6, hs.y - 0.6, hs.x + hs.w + 1.1, hs.y + hs.d + 1.1);   // 12/16: its steps, its trade's things and its lamp stand on the two sides you see
  }
  if (L.tally) {
    const t = L.tally;
    put(tallyHouse(t), t.x, t.y, { depth: t.x + t.w + t.y + t.d + 0.4, tally: t, wake: (wake) => tallyHouse({ ...t, wake }), box: [t.x, t.y, t.x + t.w, t.y + t.d + 1.25] });   // 12/16: the portico and its steps reach 1.25 tiles out
    keep(t.x - 0.8, t.y - 0.8, t.x + t.w + 0.8, t.y + t.d + 2.0);
  }
  // phase 3: the quest board, sized by its layout; nothing grows in front of it (its notes' words
  // are HTML over it, and a tree there would sit under them)
  const clearScreen = [];   // screen rectangles (art pixels) no tree may stand in or grow up into
  if (L.board) {
    const b = L.board, spr = questBoard(b.spec);
    put(spr, b.x, b.y, { depth: b.x + b.y, board: true });
    keep(b.x - 1.8, b.y - 1.8, b.x + 1.8, b.y + 1.8);
    const [sx, sy] = P(b.x, b.y);
    clearScreen.push([sx - spr.ax - 6, sy - spr.ay, sx - spr.ax + spr.w + 6, sy + 50]);
  }
  if (L.lot && !L.lot.built) {   // T28: once your shop stands on the lot, its stakes and string are gone
    const l = L.lot;
    put(lotMarks(l.w, l.d), l.x, l.y, { depth: l.x + l.y + 0.2 });
  }
  if (L.lot) {   // p44: the same clearing before and after your house stands on it, so building it moves no tree
    const l = L.lot;
    keep(l.x - 0.6, l.y - 0.6, l.x + l.w + 1.1, l.y + l.d + 1.1);
  }
  for (const st of L.stalls) {
    put(stall(st), st.x, st.y, { depth: st.x + (st.w || 1.8) + st.y + (st.d || 1.25) - 0.4, box: [st.x, st.y, st.x + (st.w || 1.8), st.y + (st.d || 1.25)] });
    keep(st.x - 0.4, st.y - 0.4, st.x + (st.w || 1.8) + 0.4, st.y + (st.d || 1.25) + 0.4);
  }
  for (const p of L.props || []) {
    const [kind, x, y, a, b] = p;
    const spr = kind === 'barrel' ? barrel() : kind === 'rock' ? rock(a ?? 0.5, b ?? (x * 31 + y * 17) | 0) : kind === 'crates' ? crates(a, b || 3) : kind === 'easel' ? easel() : kind === 'ladder' ? ladder() : kind === 'planks' ? planks() : kind === 'bench' ? bench() : kind === 'books' ? books() : null;
    if (spr) put(spr, x, y, { depth: x + y + (kind === 'ladder' ? 0.5 : 0) });
    keep(x - 0.4, y - 0.4, x + 0.4, y + 0.4);
  }
  for (const f of L.fences || []) {
    const [x, y, len, axis] = f;
    // one sprite per tile, so trees and houses sort around the run
    for (let t = 0; t < len - 1e-6; t += 1) {
      const l = Math.min(1, len - t);
      const fx = axis === 'x' ? x + t : x, fy = axis === 'x' ? y : y + t;
      put(fence(l, axis), fx, fy, { depth: fx + fy + (axis === 'x' ? l : l) * 0.5 });
    }
  }
  for (const [x, y, name] of L.lamps) {
    const spr = lamp();
    put(spr, x, y, { lampName: name });
    keep(x - 0.3, y - 0.3, x + 0.3, y + 0.3);
  }
  if (L.gate) {
    const { span, axis } = L.gate;
    const gx = L.gate.at ? L.gate.at[0] - (axis === 'x' ? span / 2 : 0) : L.gate.x, gy = L.gate.at ? L.gate.at[1] - (axis === 'y' ? span / 2 : 0) : L.gate.y;
    const g = gate(span, axis);
    put(g, gx, gy, { depth: gx + gy + span * 0.5 + 0.2, gateSpr: true });
    keep(gx - 0.3, gy - 0.3, gx + (axis === 'x' ? span : 0) + 0.3, gy + (axis === 'y' ? span : 0) + 0.3);
  }
  if (L.mailbox) {
    const [mx, my] = L.mailbox;
    put(mailbox(), mx, my, { mailbox: true });
    keep(mx - 0.4, my - 0.4, mx + 0.4, my + 0.4);
  }
  if (L.bridge) put(bridge(L.bridge.len, L.bridge.wid, L.bridge.axis), L.bridge.x, L.bridge.y, { depth: L.bridge.x + L.bridge.y - 0.5 });
  if (L.falls) put(falls(), L.falls.x, L.falls.y, { depth: L.falls.x + L.falls.y - 1, falls: true });
  // phase 2, the signs on the houses: a shop's board hangs from an iron bracket on a corner post of
  // its house (wallBracket()); Tally House's name is cut in the stone over its columns
  // (tallyHouse(), drawn with it); the empty lot's board is new pine nailed to a stake beside the
  // lot, and it stays on its stake once your house stands there: a shop kept only in this browser
  // has no bracket on the street. Each board's size is its HTML's, measured (signSizes: {w, h} in
  // art pixels, or a width alone).
  const shades = [];
  for (const sg of L.signs) {
    if (sg.handle === 'arbiter') continue;
    const z0 = signSizes[sg.handle], size = typeof z0 === 'number' ? { w: z0, h: 0 } : (z0 || { w: 60, h: 0 });
    const hs = sg.handle === 'lot' ? null : L.houses.find((h) => h.id === sg.handle);
    if (hs) {
      const corner = sg.corner || (hs.door.face === 'L' ? 'L' : 'R'), side = corner === 'L' ? -1 : 1;
      const [cx, cy] = corner === 'L' ? [hs.x, hs.y + hs.d] : [hs.x + hs.w, hs.y];
      const z = hs.signZ ?? hs.H - 5;   // 12/16: under the eave of a one-storey shop, at the floor of a two-storey one
      const spr = wallBracket(size.w, side, z);
      put(spr, cx, cy, { depth: hs.x + hs.w + hs.y + hs.d - 0.28, sign: sg });
      const [sx, sy] = P(cx, cy), bx = Math.round(sx - spr.ax) + spr.board.x, by = Math.round(sy - spr.ay) + spr.board.y;
      if (size.h) shades.push([bx, by, size.w, size.h]);
      clearScreen.push([bx - 14, by - 6, bx + size.w + 14, by + (size.h || 20) + 46]);
    } else {
      const over = Math.round(P(sg.x, sg.y)[0]) + Math.ceil(size.w / 2) + 4 - W;   // past the picture's right edge
      const spr = lotStake(size.w, size.h || 12, Math.max(0, Math.min(over, Math.floor(size.w / 2) - 4)));
      put(spr, sg.x, sg.y, { sign: sg });
      const [sx, sy] = P(sg.x, sg.y), bx = Math.round(sx - spr.ax) + spr.board.x, by = Math.round(sy - spr.ay) + spr.board.y;
      if (size.h) shades.push([bx, by, size.w, size.h]);
      // the trees are kept clear of the lot's spot for its sign, wherever the sign stands now and
      // however long the name on it is, so building your shop does not replant the street
      const [ox, oy] = sg.from || [sg.x, sg.y], [px, py] = P(ox, oy);
      keep(ox - 0.4, oy - 0.4, ox + 0.4, oy + 0.4);
      clearScreen.push([px - 56, py - 34, px + 56, py + 58]);
    }
  }
  // p44: a door is walked in at, so no tree grows up in front of one. (Not yours: its lot is a clearing
  // already, and building on it must not replant the street.)
  for (const h of L.houses) {
    if (h.id === 'yours' || !h.door?.at) continue;
    const [dx, dy] = h.door.face === 'L' ? P(h.x + h.door.at[0], h.y + h.d) : P(h.x + h.w, h.y + h.door.at[1]);
    clearScreen.push([dx - 38, dy - 4, dx + 38, dy + 54]);
  }

  // trees: a few groves and single trees, thicker towards the edges; in the open grass, clumps of
  // meadow flowers and low bushes, never on roads, water or lots
  const r = rng(L.seed || 7);
  const freeAt = (x, y, m) => !occupied.some(([x0, y0, x1, y1]) => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m);
  const meadow = [];
  // p20: words in the sky: a tree that would stand behind them is left out, and the rest stay where they are
  const plant = (spr, x, y) => {
    const [sx, sy] = P(x, y), left = sx - spr.ax, top = sy - spr.ay;
    if (!(opt.words || []).some(([x0, y0, x1, y1]) => left < x1 && left + spr.w > x0 && top < y1 && top + spr.h > y0)) put(spr, x, y);
  };
  for (let gy = by0; gy < by1; gy += 1.15) for (let gx = bx0; gx < bx1; gx += 1.15) {
    const x = gx + r() * 0.95, y = gy + r() * 0.95;
    const [sx, sy] = P(x, y);
    if (sx < -30 || sx > W + 30 || sy < -10 || sy > H + 70) continue;
    if (opt.skyH && sy < opt.skyH + 8) continue;                                                     // nothing grows in the sky
    if ((opt.noTrees || []).some(([x0, y0, x1, y1]) => sx > x0 && sx < x1 && sy > y0 && sy < y1)) continue;   // keep words clear
    if (clearScreen.some(([x0, y0, x1, y1]) => sx > x0 && sx < x1 && sy > y0 && sy < y1)) continue;           // phase 2-3: the signs and the board
    const onRoad = road.at(x, y), wet = water.at(x, y);
    if (onRoad < 0.5 || wet < 0.5 || dirt.at(x, y) < 0.2 || !freeAt(x, y, 0.4)) continue;
    const grove = fbm(x * 0.17, y * 0.17, 31);
    const edge = Math.min(1, Math.hypot((sx - W / 2) / (W * 0.5), (sy - H / 2) / (H * 0.5)));
    const clear = (L.clear || []).some((c) => Math.hypot((x - c.x) / c.r, (y - c.y) / c.r) < 1);
    const roomy = onRoad > 0.95 && wet > 0.7 && freeAt(x, y, 0.85);
    const p = clear ? 0 : (grove > 0.68 ? 0.3 : 0.018) + Math.max(0, edge - 0.86) * 1.2;
    const roll = r();
    if (roomy && roll < p) {
      const k = r();
      const size = 0.78 + r() * 0.42;
      const spr = k < 0.42 ? conifer(size, (x * 97 + y * 13) | 0) : k < 0.8 ? roundTree(size, (x * 61 + y * 7) | 0, r() < 0.55 ? LEAF_A : LEAF_B) : roundTree(0.55 + r() * 0.2, (x * 41 + y * 3) | 0, LEAF_B, true);
      plant(spr, x, y);
      keep(x - 0.25, y - 0.25, x + 0.25, y + 0.25);
    } else if (roll < p + (onRoad < 1.6 ? 0.2 : 0.1)) {
      // a clump of flowers, mostly along the paths
      meadow.push({ x, y, r: 0.38 + r() * 0.3, cols: [Math.floor(r() * 6), Math.floor(r() * 6)], loose: true });
    } else if (roomy && !clear && roll < p + 0.15) {
      put(r() < 0.75 ? roundTree(0.42 + r() * 0.16, (x * 41 + y * 3) | 0, r() < 0.5 ? LEAF_B : LEAF_A, true) : rock(0.35 + r() * 0.25, (x * 31 + y * 17) | 0), x, y);
      keep(x - 0.2, y - 0.2, x + 0.2, y + 0.2);
    }
  }
  for (const [kind, x, y, size] of L.trees || []) plant(kind === 'fir' ? conifer(size, (x * 97 + y * 13) | 0) : roundTree(size, (x * 61 + y * 7) | 0, kind === 'oak' ? LEAF_A : LEAF_B), x, y);

  const wet = [];
  paintGround(buf, mat, L, proj, { road, water, dirt, wet, civic });
  grassDetail(buf, mat, [...(L.beds || []), ...meadow], proj);
  if (opt.skyH) paintSky(buf, opt.skyH, L.seed || 3);

  // shadows first, then everything back to front
  const shade = new Uint8Array(W * H);
  for (const t of things) {
    const [sx, sy] = P(t.x, t.y);
    if (t.spr.groundShadow) {   // a building: its own outline thrown along the sun, and a contact shadow round its foot
      const ox = Math.round(sx - t.spr.ax), oy = Math.round(sy - t.spr.ay);
      for (const poly of t.spr.groundShadow) shadowPoly(shade, W, H, poly.map(([x, y]) => [x + ox, y + oy]), 2);
      const b = t.house || t.tally, e = 0.09;
      if (b) shadowPoly(shade, W, H, [P(b.x - e, b.y - e), P(b.x + b.w + e, b.y - e), P(b.x + b.w + e, b.y + b.d + e), P(b.x - e, b.y + b.d + e)], 1);
    } else if (t.spr.shadow) castShadow(shade, W, H, sx + t.spr.shadow[0] * 0.45, sy + 1, t.spr.shadow[0], t.spr.shadow[1]);
  }
  for (let i = 0; i < shade.length; i++) if (shade[i]) buf.px[i] = shadowOf(buf.px[i], shade[i] === 2 ? 0.72 : 0.86);
  // a thing standing in front of a building's lit faces is drawn after it, though its own depth (its
  // foot's x + y) is less than the building's (its far corner's)
  for (const t of things) {
    if (t.box || t.board || t.house || t.tally) continue;
    for (const o of things) {
      if (!o.box || !(o.house || o.tally)) continue;
      const [x0, y0, x1, y1] = o.box;
      if ((t.x >= x1 - 0.02 && t.y > y0 - 0.4 && t.y < y1 + 1.2) || (t.y >= y1 - 0.02 && t.x > x0 - 0.4 && t.x < x1 + 1.2)) t.depth = Math.max(t.depth, o.depth + 0.01);
    }
  }
  things.sort((a, b) => a.depth - b.depth);
  for (const t of things) {
    const [sx, sy] = P(t.x, t.y);
    const ox = Math.round(sx - t.spr.ax), oy = Math.round(sy - t.spr.ay);
    t.spr.blit(buf, ox, oy);
    if (t.house) {
      const h = t.house;
      info.houses[h.id] = { glass: t.spr.glass.map(([x, y, f]) => [x + ox, y + oy, f]), ox, oy, w: t.spr.w, h: t.spr.h, body: tight(t.spr, ox, oy) };
      if (h.id === 'arbiter') {
        const [rx, ry] = P(h.x + h.w / 2, h.y + h.d / 2, h.H + h.rh);
        info.ridge = [rx, ry];
      }
    }
    if (t.board) {
      const o = (r) => ({ x: r.x + ox, y: r.y + oy, w: r.w, h: r.h });
      info.board = { ...o(t.spr.paper), foot: [sx, sy], frame: o(t.spr.frame), notes: Object.fromEntries(Object.entries(t.spr.notes).map(([k, r]) => [k, o(r)])),
        beam: { x: t.spr.beam.x + ox, y: t.spr.beam.y + oy, w: t.spr.beam.w, ground: t.spr.beam.ground + oy },
        // p2street2: what moves on the board, in the picture's pixels
        lantern: (t.spr.lantern || []).map(([x, y, c]) => [x + ox, y + oy, c]),
        flap: t.spr.flap ? t.spr.flap.map(([x, y, c]) => [x + ox, y + oy, c]) : null };
    }
    if (t.tally) {
      info.tally = { x: ox, y: oy, w: t.spr.w, h: t.spr.h, buf: t.spr }; info.clock = [t.spr.clock[0] + ox, t.spr.clock[1] + oy]; info.houses.arbiter = { glass: [], ox, oy, w: t.spr.w, h: t.spr.h, body: tight(t.spr, ox, oy) };
      // phase 2: its name, cut in the frieze over the columns; the HTML's box before its slant
      const f = t.spr.frieze;
      info.signs.arbiter = { x: f.x + ox, y: f.y + oy, w: f.len, h: f.h, slant: 0.5 };
    }
    if (t.lampName) info.lamps[t.lampName] = t.spr.glass.map(([x, y, f]) => [x + ox, y + oy, f]);
    if (t.sign) info.signs[t.sign.handle] = { x: t.spr.board.x + ox, y: t.spr.board.y + oy, w: t.spr.board.w };
    if (t.gateSpr) { info.gateLamps = t.spr.lamps.map(([x, y]) => [x + ox, y + oy]); info.poles.push(...t.spr.poles.map(([x, y]) => [x + ox, y + oy])); }
    if (t.house && t.spr.chimneyTop) info.chimneys[t.house.id] = [t.spr.chimneyTop[0] + ox, t.spr.chimneyTop[1] + oy];
    if (t.house && t.spr.pole) info.poles.push([t.spr.pole[0] + ox, t.spr.pole[1] + oy]);
    if (t.mailbox) info.mailbox = { x: t.spr.slot[0] + ox, y: t.spr.slot[1] + oy, top: oy, foot: [sx, sy] };
    if (t.falls) info.falls = { x: ox + t.spr.ax - 4, y: oy + t.spr.ay - 26, w: 8, h: 24 };
    // anything that can stand in front of a person walking by: its pixels are redrawn over them
    info.occluders.push({ buf: t.spr, x: ox, y: oy, w: t.spr.w, h: t.spr.h, depth: t.depth, box: t.box, house: t.house?.id || (t.tally ? 'arbiter' : ''), wake: t.wake });
  }
  // phase 2: each sign board's shadow, two pixels down and right of it, on the wall or the ground
  // behind (the board itself is HTML, over this)
  for (const [bx, by, bw, bh] of shades) {
    for (let y = by + 2; y < by + bh + 2; y++) for (let x = bx + 2; x < bx + bw + 2; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H || (x < bx + bw && y < by + bh)) continue;
      buf.px[y * W + x] = shadowOf(buf.px[y * W + x], 0.66);
    }
  }
  // keep only the window pixels nothing stands in front of
  const still = (list) => list.filter(([x, y]) => { const c = buf.get(x, y); return GLASS.includes(c) || c === at(KRAFT, 1); });
  for (const k of Object.keys(info.houses)) info.houses[k].glass = still(info.houses[k].glass);
  for (const k of Object.keys(info.lamps)) info.lamps[k] = still(info.lamps[k]);
  info.proj = proj;
  info.paths = paths;
  info.wet = wet;
  info.mat = mat;
  return { buf, info };
}


// p42: a house awake (a stage, 1 or 2): the pixels that change, and only those, as a picture laid over
// the street's at (x, y). The house is drawn again by the same hand with its lamps lit and its door
// open (o.wake), and compared with itself at rest; whatever stands in front of it (a lamp, a bush)
// stays in front. person: folk.js's, who draws the keeper. Null for a house with nothing to show.
export function wakeOf(info, id, stage, person) {
  const i = info.occluders.findIndex((o) => o.house === id && o.wake), rest = info.occluders[i];
  if (!rest) return null;
  const on = rest.wake(stage, person), dx = rest.buf.ax - on.ax, dy = rest.buf.ay - on.ay, out = new Buf(rest.w, rest.h);
  const front = info.occluders.slice(i + 1).filter((o) => o.x < rest.x + rest.w && o.x + o.w > rest.x && o.y < rest.y + rest.h && o.y + o.h > rest.y);
  let any = false;
  for (let y = 0; y < rest.h; y++) for (let x = 0; x < rest.w; x++) {
    const c = on.get(x - dx, y - dy);
    if (!c || c === rest.buf.get(x, y) || front.some((o) => o.buf.get(x + rest.x - o.x, y + rest.y - o.y))) continue;
    out.set(x, y, c); any = true;
  }
  return any ? { buf: out, x: rest.x, y: rest.y } : null;
}


// ================================================================== v1: the first screen's new pieces
// Tally House (the arbiter): a stone hall of two storeys at the head of the street, on its own plaza,
// built with the same rules as the shops (RULES). A hipped slate roof at the street's pitch; on its
// ridge, a clock tower on a stone footing that straddles the ridge and is cut by the roof's slopes; in
// front, a portico of four columns on a podium with steps, the name cut in the frieze over them, and
// a pediment whose roof runs back into the hall's roof. The doors stand open on the empty hall, the
// posted rules beside them. Nobody lives or works here: it only answers.
//
// o: {w, d, frieze (its height, art pixels), portico (its width, tiles)}. Returns the sprite with
// clock (the front clock face's middle) and frieze (the name's box before its slant), sprite pixels.
export function tallyHouse(o) {
  const { w, d } = o, H = 60, mid = 34, m = RULES.pitch, ov = RULES.eave, th = RULES.roof;
  const span = o.portico ?? 3.375, fh = o.frieze ?? 12, pd = 0.875, wake = o.wake;
  const s = sprite(Math.ceil((w + d + 1.6) * TW) + 40, Math.ceil((w + d) * TH) + 220, Math.ceil((d + pd + 0.9) * TW) + 20, 190);
  const K = new Mason(s), P = s.P, seed = 77, after = [];
  const xm = w / 2, ym = d / 2, x0c = xm - span / 2, x1c = xm + span / 2, yf = d + pd;
  const zb = 6, ze = zb + 30, zc = ze + fh + 2;
  const stoneWin = (u, z, ww, h) => ({ kind: 'paint', at: (U, Z, q, t) => {
    if (U < u - 1 || U > u + ww || Z < z - 1 || Z > z + h + 1) return undefined;
    if (Z === z - 1 || Z === z + h + 1 || U === u - 1 || U === u + ww) return at(STONE, t === 0 ? 5 : 3);   // the dressed surround
    if (Z === z + h) return at(STONE, 1);
    if (U === u + (ww >> 1)) return at(STONE, t === 0 ? 4 : 3);
    if (wake) return glow((Z - z) / h);
    const glint = (U - u) % ((ww >> 1) + 1) + (z + h - 1 - Z) < 2;
    return at(GLASS, glint ? (t === 0 ? 3 : 2) : Z < z + h * 0.45 ? 0 : 1);
  } });
  // the hall's walls: courses of dressed stone, a band at the floor, a cornice under the eaves
  const wallOf = (o2, e, len, open) => (q) => {
    const U = along(q, o2, e), Z = Math.floor(q.z), t = toneOf(q);
    for (const op of open) { const c = op.at(U, Z, q, t); if (c !== undefined) return c; }
    if (t === -1 && Z >= H - 2) return at(STONE, 1);
    if (Z < RULES.plinth) return masonry(t, U, Z, seed, 2, 12, 0.6);
    if (Z === mid || Z === mid + 1) return at(STONE, t === 0 ? (Z === mid + 1 ? 5 : 3) : 2.4);
    if (U < 3 || U >= len - 3) return at(STONE, t === 0 ? 5 : t === -1 ? 2.6 : 2.6);           // the quoins
    return masonry(t, U, Z, seed + 1, 4, 11, 0.3);
  };
  const doorU = Math.round(xm * TW) - 7;
  const hallDoor = { kind: 'paint', at: (U, Z, q, t) => {
    if (U < doorU - 1 || U > doorU + 14 || Z < zb || Z > zb + 26) return undefined;
    if (U === doorU - 1 || U === doorU + 14 || Z === zb + 26) return at(STONE, t === 0 ? 5 : 3.6);
    if (U < doorU + 2 || U > doorU + 11) return at(WOOD, U === doorU || U === doorU + 13 ? 1 : 2);   // the open leaves
    return Z < zb + 2 ? at(STONE, wake ? 4 : 1) : wake ? glow((Z - zb) / 26) : hex('#17120e');                                                  // the empty hall
  } };
  const rules = { kind: 'paint', at: (U, Z, q, t) => {
    const u0 = doorU + 17;
    if (U < u0 || U > u0 + 5 || Z < zb + 9 || Z > zb + 18) return undefined;
    if (U === u0 || U === u0 + 5 || Z === zb + 9 || Z === zb + 18) return hex('#a89878');
    return (Z - zb) % 2 === 0 && U > u0 && U < u0 + 5 ? hex('#7d6c52') : hex('#f3e8cc');
  } };
  const winsL = [stoneWin(5, 10, 5, 16), stoneWin(w * TW - 10, 10, 5, 16), stoneWin(5, 41, 5, 11), stoneWin(w * TW - 10, 41, 5, 11)];
  const winsR = [];
  for (let i = 0, n = Math.max(2, Math.round((d * TW - 8) / 16)); i < n; i++) { const u = Math.round(((i + 0.5) * d * TW) / n) - 3; winsR.push(stoneWin(u, 10, 6, 16), stoneWin(u, 41, 6, 11)); }
  const walls = K.part();
  K.face([[0, d, 0], [w, d, 0], [w, d, H], [0, d, H]], wallOf([0, d], [1, 0], w * TW, [hallDoor, rules, ...winsL]), { part: walls });
  K.face([[w, d, 0], [w, 0, 0], [w, 0, H], [w, d, H]], wallOf([w, d], [0, -1], d * TW, winsR), { part: walls });
  // the hipped roof: four slopes at the street's pitch from eaves a quarter tile out
  const xa = -ov, xb = w + ov, ya = -ov, yb = d + ov, zE = H + th - m * ov, hd = (d + 2 * ov) / 2, zR = zE + m * hd;
  const roof = K.part();
  K.face([[xa, yb, zE], [xb, yb, zE], [xb - hd, ym, zR], [xa + hd, ym, zR]], roofPaint({ E: [P(xa, yb, zE), P(xb, yb, zE)], K: [P(xa + hd, ym, zR), P(xb - hd, ym, zR)], mat: 'slate', seed }), { part: roof, recv: false });
  K.face([[xb, yb, zE], [xb, ya, zE], [xb - hd, ym, zR]], roofPaint({ E: [P(xb, yb, zE), P(xb, ya, zE)], mat: 'slate', seed: seed + 1 }), { part: roof, recv: false });
  K.face([[xa, yb, zE - th], [xb, yb, zE - th], [xb, yb, zE], [xa, yb, zE]], (q) => at(STONE, q.lit ? 5 : 3), { part: roof });
  K.face([[xb, yb, zE - th], [xb, ya, zE - th], [xb, ya, zE], [xb, yb, zE]], () => at(STONE, 2), { part: roof });
  K.hull([[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [xa, ya, zE], [xb, ya, zE], [xb, yb, zE], [xa, yb, zE], [xa + hd, ym, zR], [xb - hd, ym, zR]]);
  // the clock tower: a footing on the ridge (its foot inside the roof, so the slopes cut it), a
  // ledge, the clock stage (a face each way, louvres on the shaded side), a cornice, a slate spire
  const tw = Math.min(1, (xb - hd) - (xa + hd)), t0 = xm - tw / 2, t1 = xm + tw / 2, u0 = ym - tw / 2, u1 = ym + tw / 2;
  const ashlar = (o2, e) => (q) => masonry(toneOf(q), along(q, o2, e), Math.floor(q.z), seed + 5, 4, 8, 0.3);
  const tower = K.part();
  K.box(t0, u0, zR - 14, t1, u1, zR + 6, { L: ashlar([t0, u1], [1, 0]), R: ashlar([t1, u1], [0, -1]), top: () => at(STONE, 4) }, { part: tower });
  K.box(t0 - 0.0625, u0 - 0.0625, zR + 6, t1 + 0.0625, u1 + 0.0625, zR + 8, (q) => at(STONE, q.sun ? 5 : 3), { part: tower, shadow: false });
  const e = 0.0625, s0 = t0 + e, s1 = t1 - e, v0 = u0 + e, v1 = u1 - e, zs = zR + 8, sh = 16, cz = 8, cr = 5.6, cu = ((s1 - s0) * TW) / 2;
  K.face([[s0, v1, zs], [s1, v1, zs], [s1, v1, zs + sh], [s0, v1, zs + sh]], (q) => {
    const U = along(q, [s0, v1], [1, 0]), Z = q.z - zs, dc = Math.hypot(U + 0.5 - cu, Z - cz);
    if (dc < cr - 1) return hex('#f7f1df');
    if (dc < cr + 0.4) return at(BRASS, 2);
    return at(STONE, q.lit ? 5 : 4);
  }, { part: tower });
  K.face([[s1, v1, zs], [s1, v0, zs], [s1, v0, zs + sh], [s1, v1, zs + sh]], (q) => {
    const U = along(q, [s1, v1], [0, -1]), Z = Math.floor(q.z - zs);
    if (U > 2 && U < (v1 - v0) * TW - 3 && Z > 2 && Z < sh - 3) return Z % 3 === 0 ? at(WOOD, 2) : wake ? glow(Z / sh) : hex('#211a14');   // louvres
    return at(STONE, 3);
  }, { part: tower });
  K.box(t0 - e, u0 - e, zs + sh, t1 + e, u1 + e, zs + sh + 2, (q) => at(STONE, q.sun ? 5 : 3), { part: tower, shadow: false });
  const za = zs + sh + 2, apex = [xm, ym, za + 12], a0 = t0 - e, a1 = t1 + e, b0 = u0 - e, b1 = u1 + e;
  K.face([[a0, b1, za], [a1, b1, za], apex], (q) => { const r = Math.floor(q.z - za); return at(SLATE, (q.lit ? 4.4 : 3) - (r % 3 === 2 ? 1.2 : 0)); }, { part: tower });
  K.face([[a1, b1, za], [a1, b0, za], apex], (q) => { const r = Math.floor(q.z - za); return at(SLATE, 2.6 - (r % 3 === 2 ? 1 : 0)); }, { part: tower });
  K.hull([[t0, u0, zR], [t1, u0, zR], [t1, u1, zR], [t0, u1, zR], apex]);
  after.push(() => { const [fx, fy] = P(...apex); s.rect(fx, fy - 5, 1, 5, at(IRON, 2)); s.set(fx, fy - 6, at(BRASS, 3)); s.set(fx + 1, fy - 6, at(BRASS, 2)); });
  s.clock = P(s0 + cu / TW, v1, zs + cz).map(Math.round);
  // the portico: the podium and its steps, four columns, the entablature with the name in its frieze,
  // a cornice, the pediment; the pediment's roof runs back into the hall's roof
  const porch = K.part(), stone = (k) => (q) => at(STONE, q.sun ? (q.lit ? k + 1 : k - 0.6) : k - 1.4);
  K.box(x0c - 0.125, d, 0, x1c + 0.125, yf, zb, stone(4), { part: porch });
  K.box(x0c - 0.25, yf, 0, x1c + 0.25, yf + 0.1875, zb - 2, stone(4), { part: porch });
  K.box(x0c - 0.375, yf + 0.1875, 0, x1c + 0.375, yf + 0.375, zb - 4, stone(4), { part: porch });
  const cw = 0.1875, n = 4;
  for (let i = 0; i < n; i++) {
    const cx = x0c + 0.1875 + (i * (span - 0.375 - cw)) / (n - 1), cy = yf - 0.1875 - cw, col = K.part();
    const shaft = { L: (q) => { const U = along(q, [cx, cy + cw], [1, 0]); return at(STONE, q.lit ? (U === 2 ? 4.6 : 5) : 3.4); }, R: (q) => { const U = along(q, [cx + cw, cy + cw], [0, -1]); return at(STONE, U === 0 ? 3 : 2); }, top: () => at(STONE, 5) };
    K.box(cx, cy, zb, cx + cw, cy + cw, ze - 2, shaft, { part: col });
    K.box(cx - 0.0625, cy - 0.0625, zb, cx + cw + 0.0625, cy + cw + 0.0625, zb + 2, stone(4), { part: col, shadow: false });
    K.box(cx - 0.0625, cy - 0.0625, ze - 2, cx + cw + 0.0625, cy + cw + 0.0625, ze, stone(4), { part: col, shadow: false });
  }
  const frieze = (q) => {
    const Z = Math.floor(q.z - ze);
    if (Z >= fh - 1) return at(STONE, 5);
    if (Z >= fh - 2) return at(STONE, 3);
    if (Z < 1) return at(STONE, 2);
    return at(STONE, 5);
  };
  K.box(x0c, d, ze, x1c, yf, ze + fh, { L: frieze, R: () => at(STONE, 3), top: () => at(STONE, 4) }, { part: porch });
  K.box(x0c - 0.0625, d, ze + fh, x1c + 0.0625, yf + 0.0625, zc, stone(4), { part: porch });
  // the pediment: a raking moulding round a recessed field, and cut in the field a tally stick split
  // down its length, the halves a pixel apart: what the house does, in stone
  const tympanum = (rise) => (q) => {
    const U = along(q, [x0c - 0.0625, yf + 0.0625], [1, 0]), Z = Math.floor(q.z - zc), half = ((span + 0.125) * TW) / 2;
    const edge = rise * (1 - Math.abs(U + 0.5 - half) / half);
    if (!q.lit) return at(STONE, 3);
    if (Z < 2 || Z > edge - 2) return at(STONE, 5);
    if (Z > edge - 3) return at(STONE, 3);                                                   // the moulding's shadow on the field
    const su = U + 0.5 - half;
    if (Math.abs(su) < 15 && Z >= 7 && Z <= 12) {
      if (Z === 9 + (Math.floor(su / 2) & 1) && Math.abs(su) < 14 && wake !== 2) return at(STONE, 1);   // the split, cut in a zigzag
      if (Z === 12 || (Z === 11 && Math.floor(su + 15) % 3 === 0 && Math.abs(su) < 13)) return at(STONE, 2);   // its top edge and its notches
      if (Z === 7) return at(STONE, 3);
      return at(KRAFT, Z > 9 ? 3 : 2);                                                       // the stick: wood set in the stone
    }
    return at(STONE, 4);
  };
  gabled(K, { x0: x0c - 0.0625, y0: ym - 0.125, x1: x1c + 0.0625, y1: yf + 0.0625, H: zc, foot: zc, ridge: 'y', roof: 'slate', seed: seed + 3, L: tympanum, ov: 0.125, og: 0.125, wallPart: porch });
  const a = P(x0c, yf, ze + fh);
  s.frieze = { x: Math.round(a[0]), y: Math.round(a[1]) + 2, len: Math.round(span * TW), h: fh - 3 };
  K.finish();
  for (const f of after) f();
  s.outline(OUT);
  s.glass = [];
  return trimmed(s);   // its picture is the building: street.js takes its box as the pointer target
}

// ------------------------------------------------------------------ the quest board (phase 3)
// The guild's board, full of paper (design plan phase 3; the owner's reference u09). An oak board of
// vertical planks in a frame whose sides go down to the ground as its legs, under a shingle roof,
// iron straps on its corners, a lantern on an arm at its upper left: the one light, so every edge
// facing up and left is a tone lighter and every shadow falls down and to the right.
//
// What is only paper is drawn here: two posters with a face and no words, old blank sheets, the
// corners left under tacks where sheets were torn off. The notes with words (spec.notes: the example
// request, how it works, Tally House) are drawn as paper here and their words are HTML over them
// (street.js); the visitor's own sheet (spec.front) is all HTML over bare planks, so the board is
// whole when that sheet is taken off. No paper carries pretend writing.
//
// spec: {inner: [w, h], front: [x, y, w, h], notes: {name: [x, y, w, h, pin]}, posters: [[x, y, w, h]],
//   old: [[x, y, w, h]], scraps: [[x, y, w, h]], stick: [x, y, len], stubs: [[x, y]], hung: name,
//   flap: index in old}, rectangles in art pixels from the planks' top left corner. Returns the
//   sprite with paper (the front sheet), notes and frame in sprite pixels, and for what moves
//   (street.js paint()): lantern, the glass's second frame, and flap, the corner of one old sheet
//   lifted by an art pixel.
//
// p2street2 (design/quest-board/p2street2): the lantern throws a pool of warm light on the board in
// two rings of whole palette steps (no gradient): in the inner ring the wood turns to the street's warm KRAFT, a tone
// up; in the outer ring wood and paper are a tone lighter. Small blank scraps (spec.scraps) and a
// split tally stick fill the board between the notes, so it is full and layered rather than a grid
// of cards. No scrap carries writing.
const PARCH = ramp('#6f5a63', '#9b8379', '#c2a986', '#dcc59c', '#ecdcb4', '#f7ecd0');
const OLDP = ramp('#5e4a3a', '#86694c', '#a98d62', '#c2a679', '#d4bc8f', '#e2cfa5');
const INK = ramp('#2b1708', '#4f3a24', '#7a6248');
const STRING = ramp('#5a1a14', '#8d2a20', '#b8402e');

// Where a sheet is paper: its rectangle with deckled edges (each edge bitten in by a pixel, now and
// then two, in runs of two to five, never single holes), its four corners rounded off by one, a
// torn foot on old sheets, and the lifted corner taken away.
function sheetMask(w, h, seed, kind) {
  const m = new Uint8Array(w * h);
  const ear = kind === 'stub' ? 0 : 3 + Math.floor(hash(w, h, seed) * 2);
  const bite = (t, edge) => { const v = vnoise(t / 2.6, edge * 9.7, seed); return v > (kind === 'old' ? 0.6 : 0.68) ? (v > 0.86 && kind === 'old' ? 2 : 1) : 0; };
  const torn = (t) => (kind !== 'note' ? Math.floor(vnoise(t / 1.7, 3.3, seed + 11) * 3.2) : 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const corner = (x === 0 || x === w - 1) && (y === 0 || y === h - 1);
    if (corner) continue;
    if (y < bite(x, 1) || y >= h - Math.max(bite(x, 2), torn(x)) || x < bite(y, 3) || x >= w - bite(y, 4)) continue;
    if (ear && (x - (w - ear)) + (y - (h - ear)) > ear - 1) continue;               // the lifted corner
    m[y * w + x] = 1;
  }
  return { m, ear };
}
function sheet(s, x, y, w, h, kind, seed) {
  const R = kind === 'note' ? PARCH : OLDP, base = kind === 'note' ? 4 : 3;
  const { m, ear } = sheetMask(w, h, seed, kind);
  const on = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && m[yy * w + xx];
  // its shadow on whatever is under it, two pixels down and right
  for (let yy = 0; yy < h + 2; yy++) for (let xx = 0; xx < w + 2; xx++) {
    if (on(xx, yy) || !on(xx - 2, yy - 2)) continue;
    const i = (y + yy) * s.w + x + xx;
    if (s.px[i]) s.px[i] = shadowOf(s.px[i], 0.62);
  }
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    if (!on(xx, yy)) continue;
    let k = base;
    if (kind === 'old' && vnoise(xx / 6, yy / 6, seed) > 0.74) k -= 1;                                                          // old sheets: foxed
    if (vnoise(xx / 3, yy / 3, seed + 5) > 0.8 && (xx < 4 || yy < 4 || xx > w - 5 || yy > h - 5)) k -= 1;                    // stains, at the edges
    if (!on(xx, yy - 1) || !on(xx - 1, yy)) k += 1;          // the edge facing the light
    if (!on(xx, yy + 1) || !on(xx + 1, yy)) k -= 1;          // the edges away from it
    if (s.pool && s.pool(x + xx, y + yy) > 0) k += 1;        // p2street2: in the lantern's pool of light, a step lighter
    s.px[(y + yy) * s.w + x + xx] = at(R, k);
  }
  // the lifted corner: its back, a tone darker, folded over onto the sheet along the diagonal
  if (ear) {
    for (let j = 0; j < ear; j++) for (let i = 0; i + j <= ear - 1; i++) {
      const hinge = i + j === ear - 1;
      s.px[(y + h - ear + j) * s.w + x + w - ear + i] = at(R, hinge ? base : i === 0 || j === 0 ? base - 2 : base - 1);
    }
  }
}
// A tack (iron) or a pin with a red head, pressed into paper: its head lit at the upper left, its
// shadow one pixel down and right.
function tack(s, x, y, red = false, shade = true) {   // p2street2: shade false for the small scraps (their tacks' shadows only added colours)
  const R = red ? RED : IRON, k = red ? 3 : 1;
  if (shade) for (const [dx, dy] of [[2, 1], [1, 2], [2, 2]]) { const i = (y + dy) * s.w + x + dx; if (s.px[i]) s.px[i] = shadowOf(s.px[i], 0.6); }
  s.set(x, y, at(R, k + 1)); s.set(x + 1, y, at(R, k)); s.set(x, y + 1, at(R, k)); s.set(x + 1, y + 1, at(R, k - 1));
}
// A poster with a face sketched in iron-gall ink in a ruled frame, and no words: decoration only.
function poster(s, x, y, w, h, seed) {
  sheet(s, x, y, w, h, 'old', seed);
  const fx = x + 4, fy = y + 6, fw = w - 8, fh = Math.min(h - 12, Math.round(fw * 1.1));
  for (let i = 0; i < fw; i++) { s.set(fx + i, fy, at(INK, 1)); s.set(fx + i, fy + fh - 1, at(INK, 1)); }
  for (let j = 0; j < fh; j++) { s.set(fx, fy + j, at(INK, 1)); s.set(fx + fw - 1, fy + j, at(INK, 1)); }
  // the face: an oval, shaded with hatching on the side away from the light, a hat's brim above it
  const cx = fx + fw / 2, cy = fy + fh * 0.56, rx = fw * 0.26, ry = fh * 0.3;
  for (let yy = Math.floor(cy - ry); yy <= cy + ry; yy++) for (let xx = Math.floor(cx - rx); xx <= cx + rx; xx++) {
    const d = ((xx + 0.5 - cx) / rx) ** 2 + ((yy + 0.5 - cy) / ry) ** 2;
    if (d > 1) continue;
    if (d > 0.72) s.set(xx, yy, at(INK, 1));
    else if (xx > cx && (xx + yy) % 2 === 0) s.set(xx, yy, at(INK, 2));
  }
  const by = Math.round(cy - ry) - 1;
  for (let xx = Math.round(cx - rx * 1.7); xx <= cx + rx * 1.7; xx++) s.set(xx, by, at(INK, 0));
  for (let yy = by - 3; yy < by; yy++) for (let xx = Math.round(cx - rx * 0.9); xx <= cx + rx * 0.9; xx++) s.set(xx, yy, at(INK, 0));
  for (let xx = Math.round(cx - rx); xx <= cx + rx; xx++) if ((xx - fx) % 2 === 0) s.set(xx, Math.round(cy + ry) + 2, at(INK, 2));   // shoulders
  tack(s, x + Math.round(w / 2) - 1, y + 1);
}

// p2street2: an old sheet's folded corner lifted by one art pixel, as cells drawn over the picture
// now and then (street.js paint()): the fold a pixel bigger, and beyond it the planks, in its shadow.
// under: the sprite's pixels from before the sheet went on.
function flapOf(s, under, x, y, w, h, seed) {
  const ear = 3 + Math.floor(hash(w, h, seed) * 2), E = ear + 1, cells = [];
  for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
    const px = x + w - E + i, py = y + h - E + j;
    if (i + j <= E - 1) cells.push([px, py, at(OLDP, i + j === E - 1 ? 3 : i === 0 || j === 0 ? 1 : 2)]);
    else if (under[py * s.w + px]) cells.push([px, py, shadowOf(under[py * s.w + px], 0.62)]);
  }
  return cells;
}

export function questBoard(spec) {
  const [iw, ih] = spec.inner, fw = 6, roofH = 11, legH = spec.legs ?? 22, over = 6, lant = 12;
  const W = iw + fw * 2, FH = ih + fw * 2;
  const SW = W + 2 * (over + lant), SH = 2 + roofH + FH + legH + 4;
  const s = sprite(SW, SH, over + lant + Math.round(W / 2), 2 + roofH + FH + legH);
  const x0 = over + lant, y0 = 2 + roofH, ix = x0 + fw, iy = y0 + fw, gy = s.ay;
  const lx = x0 - 8;   // the lantern's glass: the light
  // p2street2: the lantern's pool of light, two rings of whole steps round the glass's middle
  // (slightly squat, as light falls on a wall below a lamp): 2 inside, 1 in the outer ring, 0 beyond
  const gx = lx + 1, gyl = y0 + 10;
  const pool = (xx, yy) => { const d = Math.hypot(xx - gx, (yy - gyl) * 1.2); return d < 36 ? 2 : d < 60 ? 1 : 0; };
  const lit = (R, k, xx, yy) => { const r = pool(xx, yy); return r === 2 ? at(KRAFT, k - 0.6) : at(R, k + r); };   // the inner ring in the street's own warm wood (KRAFT): no new colours

  // planks, 13 to 18 wide, with a dark gap between; grain in streaks along them; in the lantern's
  // pool a tone lighter, and warm in its inner ring; a little darker towards the far end
  const cuts = [ix];
  while (cuts[cuts.length - 1] < ix + iw) cuts.push(cuts[cuts.length - 1] + 13 + Math.floor(hash(cuts.length, 3, 71) * 6));
  if (ix + iw - cuts[cuts.length - 2] < 8) cuts.splice(cuts.length - 2, 1);
  cuts[cuts.length - 1] = ix + iw;
  for (let p = 0; p + 1 < cuts.length; p++) {
    const a = cuts[p], b = cuts[p + 1], tone = 2.6 + (hash(p, 1, 73) - 0.5) * 0.7 - (a > ix + iw * 0.62 ? 0.5 : 0);
    for (let yy = iy; yy < iy + ih; yy++) {
      for (let xx = a; xx < b; xx++) {
        if (xx === a && p > 0) { s.set(xx, yy, at(WOOD, 0)); continue; }
        let k = tone;
        const run = 4 + Math.floor(hash(xx, 2, 77) * 10);
        if (hash(xx, Math.floor((yy + xx * 3) / run), 79) < 0.2) k -= 0.75;
        if (xx === a + (p > 0 ? 1 : 0)) k += 0.5;
        if (xx === b - 1) k -= 0.5;
        if (yy < iy + 3) k -= 1;          // the top beam's shadow
        if (xx < ix + 2) k -= 0.6;        // the left post's
        s.set(xx, yy, lit(WOOD, k, xx, yy));
      }
    }
    // a nail at the top and the foot of each plank, where it is fixed to the battens behind
    for (const ny of [iy + 4, iy + ih - 4]) { const nx = Math.round((a + b) / 2); s.set(nx, ny, at(IRON, 0)); s.set(nx - 1, ny - 1, at(WOOD, 4)); }
  }
  // two knots
  for (const [kx, ky] of [[ix + Math.round(iw * 0.31), iy + Math.round(ih * 0.62)], [ix + Math.round(iw * 0.83), iy + Math.round(ih * 0.2)]]) {
    s.rect(kx - 1, ky, 3, 2, at(WOOD, 1)); s.set(kx, ky, at(WOOD, 0)); s.set(kx - 2, ky, at(WOOD, 2)); s.set(kx + 2, ky + 1, at(WOOD, 2));
  }

  // the frame: a beam across the top under the roof's shadow, one across the foot, and the sides,
  // which go on down to the ground as the legs
  const grain = (xx, yy) => (hash(xx >> 2, yy, 61) < 0.16 ? -0.6 : 0);
  s.rect(x0, y0, W, fw, (xx, yy) => { const r = yy - y0; return lit(WOOD, (r < 2 ? 1.4 : r === fw - 1 ? 2 : 3.6) + grain(xx, yy), xx, yy); });
  s.rect(x0, iy + ih, W, fw, (xx, yy) => { const r = yy - iy - ih; return at(WOOD, (r === 0 ? 5 : r === fw - 1 ? 1 : 3) + grain(xx, yy)); });
  for (const [px, left] of [[x0, true], [x0 + W - fw, false]]) {
    s.rect(px, y0 + 2, fw, gy - y0 - 2, (xx, yy) => {
      const c = xx - px, foot = gy - yy;
      let k = c === 0 ? (left ? 4.4 : 3.6) : c === fw - 1 ? (left ? 2 : 1) : (left ? 3.4 : 3);
      if (yy >= iy && yy < iy + ih && ((left && c === fw - 1) || (!left && c === 0))) k = left ? 2 : 1.4;   // the lip beside the planks
      if (foot <= 3) k -= 1.2;                                                                             // the ground's shade
      return lit(WOOD, k + grain(xx, yy), xx, yy);
    });
    s.rect(px - 2, gy - 2, fw + 4, 3, (xx, yy) => at(STONE, yy === gy - 2 ? 4 : xx < px ? 3 : 2));    // a footing stone
  }
  // iron straps over the frame's four corners, riveted
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x0 + W - 1, y0, -1, 1], [x0, iy + ih + fw - 1, 1, -1], [x0 + W - 1, iy + ih + fw - 1, -1, -1]]) {
    for (let t = 0; t < 10; t++) for (let u = 2; u < 4; u++) {
      s.set(cx + sx * t, cy + sy * u, at(IRON, u === 2 ? 2 : 1));
      s.set(cx + sx * u, cy + sy * t, at(IRON, u === 2 ? 2 : 1));
    }
    for (const t of [3, 8]) { s.set(cx + sx * t, cy + sy * 2, at(IRON, 0)); s.set(cx + sx * 2, cy + sy * t, at(IRON, 0)); }
  }

  // the roof: shingles in rows, each row's lower edge in shadow, a ridge board along the top
  s.poly([[x0 - over, y0 + 1], [x0 + W + over, y0 + 1], [x0 + W - 2, y0 - roofH + 2], [x0 + 2, y0 - roofH + 2]], (xx, yy) => {
    const r = yy - (y0 - roofH + 2), row = Math.floor(r / 3);
    let k = 3.4 - row * 0.3 + (hash(Math.floor((xx + row * 5) / 6), row, 21) < 0.3 ? -0.8 : 0);
    if (r % 3 === 2) k -= 1.4;
    if ((xx + row * 5) % 6 === 0) k -= 0.8;
    return at(TILE, k);
  });
  s.rect(x0 + 2, y0 - roofH, W - 4, 2, (xx, yy) => at(WOOD, yy === y0 - roofH ? 5 : 3));

  // the lantern on its arm, at the upper left of the frame
  s.rect(x0 - 9, y0 + 2, 9, 1, at(IRON, 2)); s.rect(x0 - 9, y0 + 3, 9, 1, at(IRON, 0));
  s.set(x0 - 2, y0 + 4, at(IRON, 1)); s.set(x0 - 3, y0 + 5, at(IRON, 1));
  s.set(lx + 1, y0 + 4, at(IRON, 1));
  s.rect(lx - 2, y0 + 5, 7, 2, at(IRON, 1)); s.rect(lx - 1, y0 + 5, 5, 1, at(IRON, 2));
  s.rect(lx - 2, y0 + 7, 7, 7, (xx, yy) => (xx === lx - 2 || xx === lx + 4 ? at(IRON, xx === lx - 2 ? 2 : 0) : at(LIT, yy < y0 + 10 ? 4 : yy < y0 + 12 ? 3 : 2)));
  s.rect(lx + 1, y0 + 7, 1, 7, at(IRON, 1));
  s.rect(lx - 2, y0 + 14, 7, 2, at(IRON, 1)); s.set(lx + 1, y0 + 16, at(IRON, 0));

  // p2street2: the glass's second frame, for its flicker (street.js paint()): a step dimmer, the
  // flame's heart a pixel lower
  const glass = [];
  for (let yy = y0 + 7; yy < y0 + 14; yy++) for (let xx = lx - 1; xx <= lx + 3; xx++) {
    if (xx === lx + 1) continue;
    const k = yy < y0 + 10 ? 4 : yy < y0 + 12 ? 3 : 2;
    glass.push([xx, yy, at(LIT, Math.max(2, k - 1))]);   // the glass's own three tones, one step down
  }
  glass.push([lx, y0 + 11, at(LIT, 4)], [lx + 2, y0 + 11, at(LIT, 4)]);

  // paper: the oldest first; the papers in the lantern's pool are a tone lighter (sheet())
  s.pool = pool;
  const at0 = ([x, y]) => [ix + x, iy + y];
  let seed = 3, flap = null;
  (spec.old || []).forEach(([x, y, w, h], i) => {
    const [sx, sy] = at0([x, y]);
    const under = i === spec.flap ? s.px.slice() : null;
    const sd = seed += 7;
    sheet(s, sx, sy, w, h, 'old', sd);
    tack(s, sx + Math.round(w / 2) - 1, sy + 1);
    if (under) flap = flapOf(s, under, sx, sy, w, h, sd);
  });
  // small blank scraps, some under the notes, some under the visitor's sheet's edges
  (spec.scraps || []).forEach(([x, y, w, h], i) => {
    const [sx, sy] = at0([x, y]);
    sheet(s, sx, sy, w, h, i % 3 === 1 ? 'note' : 'old', seed += 7);
    tack(s, sx + Math.max(1, Math.round(w / 2) - 1), sy + 1, i % 4 === 2, false);
  });
  // a tally stick, split down its length and notched (Tally House's trade), on a nail
  if (spec.stick) {
    const [x, y, len] = spec.stick, [sx, sy] = at0([x, y]);
    for (let j = 0; j < len; j++) {
      const end = j === 0 || j === len - 1;
      for (let u = 0; u < 4; u++) {
        if (end && (u === 0 || u === 3)) continue;
        const notch = u === 3 && j % 3 === 1 && j > 1 && j < len - 2;
        s.set(sx + u, sy + j, notch ? at(KRAFT, 0) : u === 1 ? at(KRAFT, 1) : at(KRAFT, u === 0 ? 4 : u === 2 ? 3 : 2));
      }
      const sh = (sy + j + 1) * s.w + sx + 4;
      if (s.px[sh]) s.px[sh] = at(WOOD, 0);   // its shadow: the planks' darkest, no new colour
    }
    tack(s, sx + 1, sy + 2, false, false);
  }
  for (const [x, y, w, h] of spec.posters || []) { const [sx, sy] = at0([x, y]); poster(s, sx, sy, w, h, seed += 7); }
  // torn corners left under their tacks: a sheet was taken here
  for (const [x, y] of spec.stubs || []) {
    const [sx, sy] = at0([x, y]);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6 - j - (hash(i, j, seed) < 0.3 ? 1 : 0); i++) s.set(sx + i, sy + j, at(OLDP, j === 0 || i === 0 ? 4 : 3));
    tack(s, sx + 1, sy + 1);
  }
  const notes = {};
  for (const [name, [x, y, w, h, pin]] of Object.entries(spec.notes || {})) {
    const [sx, sy] = at0([x, y]);
    sheet(s, sx, sy, w, h, (spec.aged || []).includes(name) ? 'old' : 'note', seed += 7);   // p2street2: some notes older, yellowed
    if (spec.hung === name) {
      // hung from a nail on a twisted string, not pinned
      const nx = sx + Math.round(w / 2), ny = sy - 13;
      for (const ex of [sx + 6, sx + w - 7]) {
        s.line(ex, sy + 2, nx, ny + 1, (xx, yy) => at(STRING, (xx + yy) % 3 ? 2 : 1));
        s.set(ex, sy + 2, at(STRING, 0)); s.set(ex + 1, sy + 2, at(STRING, 1));   // tied through a hole
      }
      s.set(nx, ny, at(IRON, 2)); s.set(nx + 1, ny, at(IRON, 1)); s.set(nx, ny + 1, at(IRON, 0)); s.set(nx + 1, ny + 1, at(IRON, 0));
    } else tack(s, pin === 'left' ? sx + 3 : sx + Math.round(w / 2) - 1, sy + 1, pin === 'red');
    notes[name] = { x: sx, y: sy, w, h };
  }
  // the front sheet's shadow is the HTML sheet's own; here only the planks under it

  delete s.pool;
  s.outline(OUT);
  const [fx, fy, fwd, fhd] = spec.front;
  s.paper = { x: ix + fx, y: iy + fy, w: fwd, h: fhd };
  s.notes = notes;
  s.lantern = glass;
  s.flap = flap;
  s.frame = { x: x0 - lant, y: y0 - roofH, w: W + lant, h: gy - (y0 - roofH) };
  s.beam = { x: ix, y: iy + ih + fw, w: iw, ground: gy };   // under the foot beam, between the legs
  s.shadow = [W * 0.46, 5];
  return s;
}

// An empty lot: a stake at each corner and a string between them, a pile of stones and planks.
export function lotMarks(w, d) {
  const s = sprite(Math.ceil((w + d) * TW) + 20, Math.ceil((w + d) * TH) + 30, Math.ceil(d * TW) + 10, 18);
  const P = s.P, zs = 7;
  const corners = [[0, 0], [w, 0], [w, d], [0, d]];
  for (let i = 0; i < 4; i++) {
    const a = P(...corners[i], zs - 1), b = P(...corners[(i + 1) % 4], zs - 1);
    s.line(a[0], a[1], b[0], b[1], at(KRAFT, 4));
  }
  for (const [x, y] of corners) { const [px, py] = P(x, y, 0); s.rect(Math.round(px) - 1, Math.round(py) - zs - 1, 2, zs + 1, (xx) => at(WOOD, xx === Math.round(px) - 1 ? 4 : 2)); }
  for (let i = 0; i < 3; i++) box(s, w - 0.8, d - 0.55 + i * 0.04, i * 2, 0.6, 0.18, 2, WOOD, 4 - (i % 2));
  for (const [x, y, r] of [[0.35, d - 0.4, 2.6], [0.6, d - 0.3, 2.2]]) { const [px, py] = P(x, y, 0); s.disc(px, py - 1.5, r, r * 0.8, (xx, yy, nx, ny) => at(STONE, 3.4 - nx - ny)); }
  s.outline(OUT);
  return s;
}

// The sky over the street, the far edge of the forest against it, two small clouds. Painted straight
// into the picture above the line skyH (art pixels from the top).
export function paintSky(buf, skyH, seed = 3) {
  const { w, px } = buf;
  const SKY = hex('#cfe5e2'), CLOUD = hex('#f4f8f2'), CLOUD2 = hex('#dcece8');
  const crown = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let top = skyH + 4;
    // overlapping round crowns of far trees, two layers
    for (let k = -2; k <= 2; k++) {
      const cx = Math.floor(x / 11) * 11 + k * 11 + Math.round(hash(Math.floor(x / 11) + k, 1, seed) * 6);
      const r = 5 + hash(Math.floor(x / 11) + k, 2, seed) * 5;
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) < r) top = Math.min(top, skyH - Math.sqrt(r * r - dx * dx) * 0.9 + 3);
    }
    crown[x] = top;
  }
  for (let y = 0; y < Math.min(buf.h, skyH + 8); y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, t = crown[x];
    if (y < t - 0.5) { px[i] = SKY; continue; }
    if (y < skyH + 6) {
      const edge = y - t < 1.2;
      const k = edge ? 4 : 1.6 + (hash(x >> 1, y >> 1, seed + 5) < 0.3 ? 0.8 : 0) - (y > skyH + 2 ? 0.8 : 0);
      px[i] = edge && hash(x, 7, seed) < 0.4 ? at(CONIFER, 5) : at(CONIFER, k);
    }
  }
  // clouds: flat little shapes, right of the middle, clear of the title
  const clouds = [[0.62, 0.32, 15], [0.84, 0.55, 11]];
  for (const [fx, fy, r] of clouds) {
    const cx = Math.round(w * fx), cy = Math.round(skyH * fy);
    for (let y = cy - r; y <= cy + 2; y++) for (let x = cx - r * 2; x <= cx + r * 2; x++) {
      if (x < 0 || x >= w || y < 0 || y >= skyH - 8) continue;
      const bumps = [[-r, 0, r * 0.55], [-r * 0.2, -r * 0.35, r * 0.7], [r * 0.7, -r * 0.1, r * 0.55], [r * 1.3, 0.5, r * 0.4]];
      const inside = bumps.some(([bx, by, br]) => (x - cx - bx) ** 2 + (y - cy - by) ** 2 < br * br) && y <= cy + 1;
      if (inside) px[y * w + x] = y >= cy ? CLOUD2 : CLOUD;
    }
  }
}
