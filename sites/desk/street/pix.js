// Guild Street, draft B (pixel market): the smallest raster kit we need, our own code.
// Everything is painted into Uint32 buffers one art pixel at a time, so edges stay hard
// and every sprite can take a one-pixel outline, the way hand-placed pixel art does.
// Colours are packed little-endian ABGR (what ImageData expects on every browser we target).

export const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >>> 16)) >>> 0;
};
export const ramp = (...hs) => hs.map(hex);
export const at = (r, i) => r[Math.max(0, Math.min(r.length - 1, Math.round(i)))];
const R = (c) => c & 255, G = (c) => (c >>> 8) & 255, B = (c) => (c >>> 16) & 255;
const pack = (r, g, b) => (0xff000000 | (Math.max(0, Math.min(255, b | 0)) << 16) | (Math.max(0, Math.min(255, g | 0)) << 8) | Math.max(0, Math.min(255, r | 0))) >>> 0;
export const mix = (a, b, t) => pack(R(a) + (R(b) - R(a)) * t, G(a) + (G(b) - G(a)) * t, B(a) + (B(b) - B(a)) * t);
// the ground's shadow: darker and a touch cooler, never grey
export const shadowOf = (c, k = 0.7) => pack(R(c) * k * 0.94, G(c) * k * 0.98, B(c) * k * 1.12 + 6);

// ------------------------------------------------------------------ noise
export function hash(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const sm = (t) => t * t * (3 - 2 * t);
export function vnoise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export const fbm = (x, y, s = 0) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 7) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 13) * 0.15;
// a seeded stream of numbers, so a layout draws the same every time
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ buffers
export class Buf {
  constructor(w, h) { this.w = Math.max(1, w | 0); this.h = Math.max(1, h | 0); this.px = new Uint32Array(this.w * this.h); }
  set(x, y, c) {
    x |= 0; y |= 0;
    if (!c || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = c;
  }
  get(x, y) { x |= 0; y |= 0; return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.px[y * this.w + x]; }
  rect(x, y, w, h, c) {
    for (let j = Math.max(0, y | 0); j < Math.min(this.h, (y + h) | 0); j++)
      for (let i = Math.max(0, x | 0); i < Math.min(this.w, (x + w) | 0); i++) this.px[j * this.w + i] = typeof c === 'function' ? c(i, j) || this.px[j * this.w + i] : c;
  }
  // Any simple polygon, filled at pixel centres; c is a colour or (x, y) => colour.
  poly(pts, c) {
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(this.h - 1, Math.ceil(y1));
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5; xs.length = 0;
      for (let i = 0, n = pts.length; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) xs.push(a[0] + ((cy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(this.w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = xa; x <= xb; x++) { const col = typeof c === 'function' ? c(x, y) : c; if (col) this.px[y * this.w + x] = col; }
      }
    }
  }
  // A parallelogram from corner o along e1 and e2; fn(u, v, x, y) with u, v in [0, 1).
  para(o, e1, e2, fn) {
    const det = e1[0] * e2[1] - e1[1] * e2[0];
    if (Math.abs(det) < 1e-6) return;
    const xs = [o[0], o[0] + e1[0], o[0] + e2[0], o[0] + e1[0] + e2[0]], ys = [o[1], o[1] + e1[1], o[1] + e2[1], o[1] + e1[1] + e2[1]];
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(this.w - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(this.h - 1, Math.ceil(Math.max(...ys)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - o[0], dy = y + 0.5 - o[1];
      const u = (dx * e2[1] - dy * e2[0]) / det, v = (e1[0] * dy - e1[1] * dx) / det;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const col = fn(u, v, x, y);
      if (col) this.px[y * this.w + x] = col;
    }
  }
  disc(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) this.set(x, y, typeof c === 'function' ? c(x, y, dx, dy) : c);
    }
  }
  line(x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (;;) {
      this.set(x0, y0, typeof c === 'function' ? c(x0, y0) : c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  // One pixel of outline around everything drawn so far (4-neighbours: the classic pixel-art rim).
  outline(c) {
    const { w, h, px } = this, src = px.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (src[i]) continue;
      if ((x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) || (y > 0 && src[i - w]) || (y < h - 1 && src[i + w])) px[i] = c;
    }
    return this;
  }
  blit(dst, dx, dy) {
    dx = Math.round(dx); dy = Math.round(dy);
    const { w, h, px } = this;
    for (let y = Math.max(0, -dy); y < Math.min(h, dst.h - dy); y++) {
      const so = y * w, d0 = (y + dy) * dst.w + dx;
      for (let x = Math.max(0, -dx); x < Math.min(w, dst.w - dx); x++) { const c = px[so + x]; if (c) dst.px[d0 + x] = c; }
    }
  }
  toCanvas(canvas) {
    canvas.width = this.w; canvas.height = this.h;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(this.px.buffer.slice(0)), this.w, this.h), 0, 0);
    return canvas;
  }
}
