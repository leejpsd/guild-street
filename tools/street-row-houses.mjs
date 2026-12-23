// The street's houses at half their size, whole, for the row over the desk's board.
//
// The board's header has room for buildings about 50 art pixels wide; the first screen's are 90 to
// 150. A house shown smaller than its own pixels, or cut to its roof, is not the same house any
// more, so each is built again here, by the first screen's own mason (street/world.js Mason:
// the same three-quarter view, light, roof materials, plaster, timber and stone), from a plan
// of half the size. One art pixel stays one art pixel. Every house keeps what it is known by:
//   Mina's clay roof with its skylight, the studio window, the easel; Tomás's thatch with the
//   wall dormer and the green doors standing open; Aiko's tall gable under green tiles, the plum
//   shutters and the window of books; Eddy's slate, his forge's chimney up the gable, the blue
//   door; Tally House's portico, hipped slate and clock tower.
//
// Rules at this size (the street's own are world.js RULES): a door is 13 high, a storey 16 and
// 13 above it, a plinth 2, eaves 2 to 3 out, roofs 2 thick, the street's one roof pitch.

import { TW } from "../sites/desk/street/world.js";

/**
 * The plans. Each draws one building with the street's mason and returns its sprite, with the
 * window pixels that light (glass) and the outline of its shadow on the ground (groundShadow).
 */
export class RowHouses {
  /**
   * How far eaves and gables reach out, in tiles, and how thick a roof is, in art pixels.
   */
  static ROOF = { ov: 0.1875, og: 0.0625, th: 2 };

  /**
   * A plinth's height and a door's size, in art pixels.
   */
  static PLINTH = 2;
  static DOOR = { w: 6, h: 13 };

  /**
   * :param world: The street's world.js, as a module.
   * :param pix: The street's pix.js, as a module.
   */
  constructor(world, pix) {
    this.world = world;
    this.pix = pix;
    this.m = world.MASONRY;
    this.c = world.COLORS;
  }

  /**
   * A house by its kind of work, or null when this row has no plan for that kind.
   *
   * :param kind: "studio", "build", "words" or "workshop", as the street's plan names it
   *   (StreetPanel.kindOf()).
   * :return: The sprite.
   */
  shop(kind) {
    const plan = { studio: () => this.studio(), build: () => this.workshop(), words: () => this.bookshop(), workshop: () => this.locksmith() }[kind];
    return plan ? plan() : null;
  }

  /**
   * An empty sprite for a building w by d tiles, and the mason that builds on it.
   */
  site(w, d, tall = 80) {
    const spr = this.world.sprite(Math.ceil((w + d + 1.4) * TW), Math.ceil((w + d + 0.6) * 8) + tall, Math.ceil((d + 0.7) * TW), tall);
    spr.glass = [];
    return { spr: spr, K: new this.m.Mason(spr) };
  }

  /**
   * Finish a building: its pixels, then what stands before it, then its outline.
   */
  done(K, spr, after = []) {
    K.finish();
    for (const draw of after) {
      draw();
    }
    spr.outline(this.c.OUT);
    return spr;
  }

  /**
   * A window: a frame a pixel wide, dark glass that lights, a sill. u and z are its glass's
   * lower left corner, in art pixels along the wall and up from its foot.
   */
  pane(u, z, w, h, o = {}) {
    const { WOOD, STONE, GLASS } = this.c;
    const { at } = this.pix;
    const sw = o.shutters ? 2 : 0;
    return (U, Z, q, t, glass) => {
      if (U < u - 1 - sw || U > u + w + sw || Z < z - 1 || Z > z + h) {
        return undefined;
      }
      if (U < u - 1 || U > u + w) {
        return Z >= z && Z < z + h ? at(o.shutters, (t === 0 ? 3 : 1.6) - (U === u - 2 || U === u + w + 2 ? 1 : 0)) : undefined;
      }
      if (Z === z - 1) {
        return at(STONE, t === 0 ? 5 : 3.4);
      }
      if (Z === z + h || U === u - 1 || U === u + w) {
        return at(WOOD, t === 0 ? 1 : 0);
      }
      const inside = o.inside ? o.inside(U - u, Z - z) : null;
      if (inside) {
        return inside;
      }
      if (o.bars && (U - u) % o.bars === o.bars - 1 && U < u + w - 1) {
        return at(WOOD, t === 0 ? 3 : 2);
      }
      if (o.dark) {
        return at(GLASS, Z === z + h - 1 ? 0 : (U - u) + (z + h - 1 - Z) < 2 ? 3 : 1);
      }
      glass.push([q.px, q.py, (Z - z) / h]);
      return at(GLASS, Z === z + h - 1 ? 0 : (U - u) + (z + h - 1 - Z) < 2 ? 3 : 1);
    };
  }

  /**
   * A door: its frame, its boards, a brass handle.
   */
  door(u, z, paint, o = {}) {
    const { WOOD, BRASS } = this.c;
    const { at } = this.pix;
    const { w, h } = { ...RowHouses.DOOR, ...o };
    return (U, Z, q, t) => {
      if (U < u - 1 || U > u + w || Z < z || Z > z + h) {
        return undefined;
      }
      const corner = o.arch && Z >= z + h - 1 && (U === u || U === u + w - 1);
      if (o.arch && Z === z + h && (U < u + 1 || U > u + w - 2)) {
        return undefined;
      }
      if (U === u - 1 || U === u + w || Z === z + h || corner) {
        return at(WOOD, t === 0 ? 1 : 0);
      }
      if (U === u + w - 2 && Z === z + 6) {
        return at(BRASS, 4);
      }
      return at(paint, (t === 0 ? 3 : 2) - (U === u || (U - u) % 3 === 2 ? 1 : 0));
    };
  }

  /**
   * A timbered wall's paint: plinth, corner posts, the rail under the eave, what is asked for,
   * and plaster (or boards, or rubble up to a height).
   */
  wall(sp) {
    const { WOOD, STONE } = this.c;
    const { at } = this.pix;
    const { toneOf, along, plaster, BOARD } = this.m;
    const glass = sp.glass;
    return (q) => {
      const U = along(q, sp.o, sp.e);
      const Z = Math.floor(q.z);
      const t = toneOf(q);
      const len = Math.round(sp.len);
      for (const open of sp.open || []) {
        const c = open(U, Z, q, t, glass);
        if (c !== undefined) {
          return c;
        }
      }
      if (Z < RowHouses.PLINTH || (sp.stone && Z < sp.stone)) {
        const course = Math.floor(Z / 3);
        const joint = (U + (course % 2) * 3) % 6 === 0 || Z % 3 === 2;
        return at(STONE, (t === 0 ? 4 : 2.2) - (joint ? 1 : 0));
      }
      const mid = sp.len / 2;
      const under = sp.rise ? sp.H + sp.rise * (1 - Math.abs(U + 0.5 - mid) / mid) : sp.H;
      if (t === -1 && Z >= under - 2) {
        return at(WOOD, 0);
      }
      const wood = (k = 0) => at(WOOD, (t === 0 ? 2 : 1) + k);
      if (U < 2 || U >= len - 2) {
        return wood();
      }
      if ((sp.beams || []).includes(Z) || Z === sp.H - 1) {
        return wood();
      }
      if (sp.boards) {
        return at(BOARD, (t === 0 ? 3 : 1.8) - (U % 4 === 0 ? 1.4 : 0));
      }
      return plaster(t, U, Z, sp.seed);
    };
  }

  /**
   * A stone step before a door on the wall towards +y ("L") or +x ("R").
   */
  step(K, face, a0, a1, wallAt) {
    const { STONE } = this.c;
    const { at } = this.pix;
    const top = (q) => at(STONE, q.lit ? 5 : 4);
    const side = (q) => at(STONE, q.sun ? 3.4 : 2);
    const paint = { top: top, L: side, R: side };
    if (face === "L") {
      K.box(a0, wallAt, 0, a1, wallAt + 0.1875, 2, paint);
    } else {
      K.box(wallAt, a0, 0, wallAt + 0.1875, a1, 2, paint);
    }
  }

  /**
   * A chimney of stone, three wide on each side, up through the roof.
   */
  chimney(K, cx, cy, z0, top, cw = 0.25) {
    const { STONE, IRON } = this.c;
    const { at } = this.pix;
    const part = K.part();
    const stone = (o, e) => (q) => {
      const U = this.m.along(q, o, e);
      const Z = Math.floor(q.z);
      const k = q.sun ? 4 : 2.2;
      return at(STONE, k - ((Z % 3 === 0 || (U + (Math.floor(Z / 3) % 2) * 2) % 4 === 0) ? 1 : 0));
    };
    K.face([[cx, cy + cw, z0], [cx + cw, cy + cw, z0], [cx + cw, cy + cw, top], [cx, cy + cw, top]], stone([cx, cy + cw], [1, 0]), { part: part });
    K.face([[cx + cw, cy + cw, z0], [cx + cw, cy, z0], [cx + cw, cy, top], [cx + cw, cy + cw, top]], stone([cx + cw, cy + cw], [0, -1]), { part: part });
    const e = 0.0625;
    K.box(cx - e, cy - e, top, cx + cw + e, cy + cw + e, top + 1, {
      L: (q) => at(STONE, q.sun ? 5 : 3),
      R: () => at(STONE, 2),
      top: (q) => (q.x > cx + e && q.x < cx + cw - e && q.y > cy + e && q.y < cy + cw - e ? at(IRON, 0) : at(STONE, 5)),
    }, { part: part, shadow: false });
    K.hull([[cx, cy, top], [cx + cw, cy, top], [cx + cw, cy + cw, top], [cx, cy + cw, top], [cx, cy, 0], [cx + cw, cy + cw, 0]]);
  }

  /**
   * Mina's studio: clay tiles, a skylight, the wide studio window with canvases in it, a green
   * door in the gable, an easel in front.
   */
  studio() {
    const w = 1.375;
    const d = 1.0625;
    const H = 20;
    const { SHUT, SKY_GLASS, PRODUCE } = this.m;
    const { at } = this.pix;
    const { WOOD } = this.c;
    const { spr, K } = this.site(w, d);
    const canvases = (x, y) => {
      for (const [a, b, colour, top] of [[0, 2, PRODUCE.yellow, 3], [8, 10, PRODUCE.red, 4]]) {
        if (x >= a && x <= b && y <= top) {
          return at(colour, y === top ? 3 : 2);
        }
      }
      return null;
    };
    const L = () => this.wall({ o: [0, d], e: [1, 0], len: w * TW, H: H, seed: 11, glass: spr.glass,
      open: [this.pane(6, 5, 12, 10, { bars: 4, inside: canvases })] });
    const R = (rise) => this.wall({ o: [w, d], e: [0, -1], len: d * TW, H: H, rise: rise, seed: 12, glass: spr.glass,
      open: [this.door(5, 2, SHUT.green, { arch: true }), this.pane(6, H + 2, 4, 4)] });
    const sky = (C, Rr, T, q) => {
      if (q.x < 0.5625 || q.x > 1.0625 || Rr < 8 || Rr > 16) {
        return null;
      }
      const edge = q.x < 0.6 || q.x > 1.02 || Rr === 8 || Rr === 16;
      return edge ? at(WOOD, 1) : at(SKY_GLASS, Rr > 12 ? 2 : 1);
    };
    const roof = this.m.gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H: H, ridge: "x", roof: "clay", seed: 5, L: L, R: R, extra: sky, ...RowHouses.ROOF });
    this.chimney(K, 1, 0.125, H, roof.zR + 3);
    this.step(K, "R", d - 12 / TW, d - 4 / TW, w);
    const after = [() => {
      // the easel: a canvas on three legs
      const [x, y] = K.P(0.25, d + 0.3125).map(Math.round);
      spr.rect(x - 3, y - 3, 1, 4, at(WOOD, 2));
      spr.rect(x + 3, y - 3, 1, 4, at(WOOD, 1));
      spr.rect(x - 4, y - 10, 9, 8, at(WOOD, 4));
      spr.rect(x - 3, y - 9, 7, 6, (xx, yy) => (yy < y - 6 ? at(SKY_GLASS, 2) : at(PRODUCE.green, xx < x ? 2 : 1)));
    }];
    return this.done(K, spr, after);
  }

  /**
   * Tomás's workshop: thatch, a boarded front with its wall dormer and its wide doors open.
   */
  workshop() {
    const w = 1.375;
    const d = 1.125;
    const H = 20;
    const { SHUT } = this.m;
    const { at } = this.pix;
    const { WOOD } = this.c;
    const { spr, K } = this.site(w, d);
    const gx0 = 0.3125;
    const gx1 = 1.0625;
    const Hd = 22;
    const L = () => this.wall({ o: [0, d], e: [1, 0], len: w * TW, H: H, boards: true, seed: 21, glass: spr.glass, open: [] });
    const R = (rise) => this.wall({ o: [w, d], e: [0, -1], len: d * TW, H: H, rise: rise, beams: [H - 4], seed: 22, glass: spr.glass,
      open: [this.door(6, 2, WOOD), this.pane(7, H + 2, 4, 4)] });
    const roof = this.m.gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H: H, ridge: "x", roof: "thatch", seed: 7, L: L, R: R,
      gap: [gx0, gx1, d - (Hd - H) / 20], ...RowHouses.ROOF });
    // inside the open doors: a bench with his tools on it, lamplight over it when he answers
    const inside = (U, Z, q, t, glass) => {
      if (U < 1 || U > 10 || Z < 2 || Z > 15) {
        return undefined;
      }
      if (U === 1 || U === 10 || Z === 15) {
        return at(WOOD, t === 0 ? 1 : 0);
      }
      if (Z <= 6) {
        return at(WOOD, Z === 6 ? 4 : 0);
      }
      if (U === 6 && Z > 9 && Z < 13) {
        return at(WOOD, 3);
      }
      glass.push([q.px, q.py, (Z - 6) / 9]);
      return at(WOOD, 0);
    };
    const front = (rise) => this.wall({ o: [gx0, d + 0.0625], e: [1, 0], len: (gx1 - gx0) * TW, H: Hd, rise: rise, beams: [17], seed: 23, glass: spr.glass,
      open: [inside, this.pane(4, 19, 4, 5)] });
    const side = () => this.wall({ o: [gx1, d + 0.0625], e: [0, -1], len: 6, H: Hd, seed: 24, glass: spr.glass, open: [] });
    this.m.gabled(K, { x0: gx0, y0: 0.6875, x1: gx1, y1: d + 0.0625, H: Hd, ridge: "y", roof: "thatch", seed: 9, L: front, R: side, ov: 0.125, og: 0.0625, th: 2 });
    // the doors stand open, each leaf turned out square to the wall
    for (const x of [gx0 + 0.0625, gx1 - 0.125]) {
      K.box(x, d + 0.0625, 2, x + 0.0625, d + 0.3125, 15, (q) => at(SHUT.green, q.sun ? 3 : 2));
    }
    this.chimney(K, 0.1875, 0.125, H, roof.zR + 3);
    this.step(K, "R", d - 13 / TW, d - 5 / TW, w);
    const after = [() => {
      // the sawhorse, a plank on it
      const [x, y] = K.P(1.3125, d + 0.4375).map(Math.round);
      spr.rect(x - 4, y - 5, 9, 2, (xx, yy) => at(WOOD, yy === y - 5 ? 5 : 3));
      for (const dx of [-3, 3]) {
        spr.rect(x + dx, y - 3, 1, 4, at(WOOD, 1));
      }
    }];
    return this.done(K, spr, after);
  }

  /**
   * Aiko's bookshop: tall, its gable to the street, green tiles, plum shutters and door, a
   * window of books.
   */
  bookshop() {
    const w = 1.25;
    const d = 1.0625;
    const H = 28;
    const { SHUT, BOOKS } = this.m;
    const { at, hash } = this.pix;
    const { WOOD } = this.c;
    const { spr, K } = this.site(w, d);
    const shelves = (x, y) => (y % 4 === 0 ? at(WOOD, 3) : y % 4 === 3 ? at(WOOD, 0) : at(BOOKS[Math.floor(hash(x, y >> 2, 3) * BOOKS.length)], 2));
    const L = (rise) => this.wall({ o: [0, d], e: [1, 0], len: w * TW, H: H, rise: rise, beams: [16], seed: 31, glass: spr.glass,
      open: [this.door(12, 2, SHUT.plum, { w: 5, arch: true }), this.pane(3, 4, 6, 9, { inside: shelves }),
        this.pane(5, 19, 3, 6, { shutters: SHUT.plum }), this.pane(12, 19, 3, 6, { shutters: SHUT.plum }), this.pane(8, H + 2, 4, 3)] });
    const R = () => this.wall({ o: [w, d], e: [0, -1], len: d * TW, H: H, beams: [16], seed: 32, glass: spr.glass,
      open: [this.pane(7, 5, 4, 6), this.pane(7, 18, 4, 5)] });
    const roof = this.m.gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H: H, ridge: "y", roof: "moss", seed: 13, L: L, R: R, ...RowHouses.ROOF });
    this.chimney(K, 0.8125, 0.1875, H, roof.zR + 3);
    this.step(K, "L", 11 / TW, 18 / TW, d);
    return this.done(K, spr);
  }

  /**
   * Eddy's locksmith's: one low storey, rubble to the sills, slate, the forge's chimney built up
   * the gable, a blue door.
   */
  locksmith() {
    const w = 1.4375;
    const d = 1.0625;
    const H = 20;
    const { SHUT } = this.m;
    const { at } = this.pix;
    const { STONE, BRASS, WOOD } = this.c;
    const { spr, K } = this.site(w, d);
    const keys = (x, y) => (y < 1 ? null : x % 2 === 0 && y > 1 && y < 5 ? at(BRASS, y === 4 ? 4 : 3) : at(WOOD, 0));
    const L = () => this.wall({ o: [0, d], e: [1, 0], len: w * TW, H: H, stone: 8, seed: 41, glass: spr.glass,
      open: [this.door(9, 2, SHUT.blue, { arch: true }), this.pane(3, 7, 4, 6), this.pane(17, 7, 4, 6, { inside: keys })] });
    const R = (rise) => this.wall({ o: [w, d], e: [0, -1], len: d * TW, H: H, rise: rise, stone: 8, seed: 42, glass: spr.glass, open: [] });
    const roof = this.m.gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H: H, ridge: "x", roof: "dusk", seed: 15, L: L, R: R, ...RowHouses.ROOF });
    // the forge's chimney against the gable: a breast round the hearth, a slimmer stack over it,
    // through the eave to over the ridge; the fire is his lamp
    const part = K.part();
    const x1 = w + 0.1875;
    const top = roof.zR + 4;
    const stack = (y0, y1, z0, z1, hearth) => {
      const stone = (o, e, fire) => (q) => {
        const U = this.m.along(q, o, e);
        const Z = Math.floor(q.z);
        if (fire && U >= 2 && U <= 4 && Z >= 2 && Z <= 6) {
          spr.glass.push([q.px, q.py, (Z - 2) / 6]);
          return at(this.c.IRON, 0);
        }
        return at(STONE, (q.sun ? 4 : 2.2) - ((Z % 3 === 0 || (U + (Math.floor(Z / 3) % 2) * 2) % 4 === 0) ? 1 : 0));
      };
      K.face([[w, y1, z0], [x1, y1, z0], [x1, y1, z1], [w, y1, z1]], stone([w, y1], [1, 0]), { part: part });
      K.face([[x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1]], stone([x1, y1], [0, -1], hearth), { part: part });
      K.face([[w, y0, z1], [x1, y0, z1], [x1, y1, z1], [w, y1, z1]], () => at(STONE, 5), { part: part });
      K.hull([[w, y0, z0], [x1, y0, z0], [x1, y1, z0], [w, y1, z0], [x1, y0, z1], [x1, y1, z1], [w, y0, z1], [w, y1, z1]]);
    };
    stack(0.3125, 0.75, 0, 11, true);
    stack(0.40625, 0.65625, 11, top, false);
    const e = 0.0625;
    K.box(w - e, 0.40625 - e, top, x1 + e, 0.65625 + e, top + 1, { L: (q) => at(STONE, q.sun ? 5 : 3), R: () => at(STONE, 2),
      top: (q) => (q.x > w + e && q.x < x1 - e && q.y > 0.47 && q.y < 0.6 ? at(this.c.IRON, 0) : at(STONE, 5)) }, { part: part, shadow: false });
    this.step(K, "L", 8 / TW, 16 / TW, d);
    return this.done(K, spr);
  }

  /**
   * Tally House: dressed stone, a portico of four columns under its pediment, a hipped slate
   * roof, the clock tower. Its windows and the bell stage's louvres light while it is settling.
   */
  tally() {
    const w = 1.8125;
    const d = 1.0625;
    const H = 20;
    const { STONE, GLASS, BRASS, IRON, KRAFT } = this.c;
    const { at, hex } = this.pix;
    const { toneOf, along, roofPaint, SLATE } = this.m;
    const { spr, K } = this.site(w, d + 0.4);
    const wallOf = (o, e, len, wins) => (q) => {
      const U = along(q, o, e);
      const Z = Math.floor(q.z);
      const t = toneOf(q);
      for (const [u, z, ww, h] of wins) {
        if (U >= u - 1 && U <= u + ww && Z >= z - 1 && Z <= z + h) {
          if (U < u || U >= u + ww || Z < z || Z >= z + h) {
            return at(STONE, t === 0 ? 5 : 3);
          }
          spr.glass.push([q.px, q.py, (Z - z) / h]);
          return at(GLASS, U === u && Z > z + h - 3 ? 3 : 1);
        }
      }
      if (t === -1 && Z >= H - 1) {
        return at(STONE, 1);
      }
      if (Z === 11) {
        return at(STONE, t === 0 ? 5 : 3);
      }
      if (U < 2 || U >= len - 2) {
        return at(STONE, t === 0 ? 5 : 2.6);
      }
      const course = Math.floor(Z / 4);
      return at(STONE, (t === 0 ? 4.2 : t === -1 ? 2.2 : 2.6) - (Z % 4 === 0 || (U + (course % 2) * 4) % 8 === 0 ? 0.8 : 0));
    };
    const walls = K.part();
    const wide = w * TW;
    const deep = d * TW;
    K.face([[0, d, 0], [w, d, 0], [w, d, H], [0, d, H]], wallOf([0, d], [1, 0], wide, [[wide - 5, 3, 3, 7], [wide - 5, 13, 3, 4]]), { part: walls });
    K.face([[w, d, 0], [w, 0, 0], [w, 0, H], [w, d, H]], wallOf([w, d], [0, -1], deep, [[4, 3, 3, 7], [11, 3, 3, 7], [4, 13, 3, 4], [11, 13, 3, 4]]), { part: walls });
    // the hipped roof
    const ov = 0.1875;
    const th = 2;
    const m = 20;
    const [xa, xb, ya, yb] = [-ov, w + ov, -ov, d + ov];
    const zE = H + th - m * ov;
    const hd = (d + 2 * ov) / 2;
    const zR = zE + m * hd;
    const ym = d / 2;
    const xm = w / 2;
    const P = K.P;
    const roof = K.part();
    K.face([[xa, yb, zE], [xb, yb, zE], [xb - hd, ym, zR], [xa + hd, ym, zR]], roofPaint({ E: [P(xa, yb, zE), P(xb, yb, zE)], K: [P(xa + hd, ym, zR), P(xb - hd, ym, zR)], mat: "slate", seed: 17 }), { part: roof, recv: false });
    K.face([[xb, yb, zE], [xb, ya, zE], [xb - hd, ym, zR]], roofPaint({ E: [P(xb, yb, zE), P(xb, ya, zE)], mat: "slate", seed: 18 }), { part: roof, recv: false });
    K.face([[xa, yb, zE - th], [xb, yb, zE - th], [xb, yb, zE], [xa, yb, zE]], (q) => at(STONE, q.lit ? 5 : 3), { part: roof });
    K.face([[xb, yb, zE - th], [xb, ya, zE - th], [xb, ya, zE], [xb, yb, zE]], () => at(STONE, 2), { part: roof });
    K.hull([[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [xa, ya, zE], [xb, ya, zE], [xb, yb, zE], [xa, yb, zE], [xa + hd, ym, zR], [xb - hd, ym, zR]]);
    // the clock tower on the ridge
    const tw = 0.5625;
    const [t0, t1, u0, u1] = [xm - tw / 2, xm + tw / 2, ym - tw / 2, ym + tw / 2];
    const tower = K.part();
    const zs = zR + 1;
    const sh = 8;
    const stone = (k) => (q) => at(STONE, q.sun ? k : k - 2);
    K.box(t0, u0, zR - 9, t1, u1, zs, { L: (q) => at(STONE, 3.6 - (Math.floor(q.z) % 3 === 0 ? 1 : 0)), R: (q) => at(STONE, 2.2 - (Math.floor(q.z) % 3 === 0 ? 1 : 0)), top: stone(4) }, { part: tower });
    const cu = (tw * TW) / 2;
    K.face([[t0, u1, zs], [t1, u1, zs], [t1, u1, zs + sh], [t0, u1, zs + sh]], (q) => {
      const U = along(q, [t0, u1], [1, 0]);
      const Z = Math.floor(q.z - zs);
      const r = Math.hypot(U + 0.5 - cu, Z + 0.5 - sh / 2);
      return r < 2.4 ? hex("#f7f1df") : r < 3.5 ? at(BRASS, 2) : at(STONE, 5);
    }, { part: tower });
    K.face([[t1, u1, zs], [t1, u0, zs], [t1, u0, zs + sh], [t1, u1, zs + sh]], (q) => {
      const U = along(q, [t1, u1], [0, -1]);
      const Z = Math.floor(q.z - zs);
      if (U > 1 && U < tw * TW - 2 && Z > 1 && Z < sh - 2) {
        spr.glass.push([q.px, q.py, 0.4]);
        return hex("#211a14");
      }
      return at(STONE, 3);
    }, { part: tower });
    const e = 0.0625;
    K.box(t0 - e, u0 - e, zs + sh, t1 + e, u1 + e, zs + sh + 1, stone(5), { part: tower, shadow: false });
    const za = zs + sh + 1;
    const apex = [xm, ym, za + 6];
    const [a0, a1, b0, b1] = [t0 - e, t1 + e, u0 - e, u1 + e];
    K.face([[a0, b1, za], [a1, b1, za], apex], (q) => at(SLATE, 4.6 - (Math.floor(q.z - za) % 3 === 2 ? 1.2 : 0)), { part: tower });
    K.face([[a1, b1, za], [a1, b0, za], apex], (q) => at(SLATE, 2.6 - (Math.floor(q.z - za) % 3 === 2 ? 1 : 0)), { part: tower });
    K.hull([[t0, u0, zR], [t1, u0, zR], [t1, u1, zR], [t0, u1, zR], apex]);
    // the portico: a podium, four columns, the frieze, the pediment
    const span = 1.25;
    const x0c = xm - span / 2;
    const x1c = xm + span / 2;
    const yf = d + 0.375;
    const ze = 14;
    const fh = 5;
    const porch = K.part();
    K.box(x0c - 0.0625, d, 0, x1c + 0.0625, yf + 0.0625, 2, { L: stone(4), R: stone(4), top: () => at(STONE, 5) }, { part: porch });
    const n = 4;
    const cw = 0.125;
    for (let i = 0; i < n; i += 1) {
      const cx = x0c + (i * (span - cw)) / (n - 1);
      K.box(cx, yf - cw, 2, cx + cw, yf, ze, { L: () => at(STONE, 5), R: () => at(STONE, 2.4), top: () => at(STONE, 5) }, { part: K.part() });
    }
    K.face([[x0c, d + 0.02, 2], [x1c, d + 0.02, 2], [x1c, d + 0.02, ze], [x0c, d + 0.02, ze]], (q) => {
      const U = along(q, [x0c, d], [1, 0]);
      const door = Math.abs(U + 0.5 - (span * TW) / 2) < 3;
      return door ? hex("#17120e") : at(STONE, 1);
    }, { part: walls });
    K.box(x0c - 0.03, d, ze, x1c + 0.03, yf, ze + fh, { L: (q) => at(STONE, Math.floor(q.z - ze) === fh - 1 ? 3 : 5), R: () => at(STONE, 3), top: stone(5) }, { part: porch });
    const pediment = (rise) => (q) => {
      const U = along(q, [x0c - 0.0625, yf], [1, 0]);
      const Z = q.z - ze - fh;
      const half = ((span + 0.125) * TW) / 2;
      const edge = rise * (1 - Math.abs(U + 0.5 - half) / half);
      if (Z >= 3 && Z < 5 && Math.abs(U + 0.5 - half) < 4) {
        return at(KRAFT, Z < 4 ? 1 : 3);   // the split tally in its field
      }
      return at(STONE, Z < 1 || Z > edge - 2 ? 5 : 3.4);
    };
    this.m.gabled(K, { x0: x0c - 0.0625, y0: ym, x1: x1c + 0.0625, y1: yf, H: ze + fh, foot: ze + fh, ridge: "y", roof: "slate", seed: 19, L: pediment, ov: 0.0625, og: 0.0625, th: 2, wallPart: porch });
    const after = [() => {
      const [fx, fy] = P(...apex).map(Math.round);
      spr.rect(fx, fy - 2, 1, 2, at(IRON, 2));
      spr.set(fx, fy - 3, at(BRASS, 3));
      // ten past ten
      const [hx, hy] = P(t0 + cu / TW, u1, zs + sh / 2).map(Math.round);
      spr.set(hx, hy, hex("#2b1708"));
      spr.set(hx - 1, hy - 1, hex("#2b1708"));
      spr.set(hx + 1, hy - 1, hex("#2b1708"));
    }];
    return this.done(K, spr, after);
  }

  /**
   * Your house on the lot: new pine shingles, its gable to the street, a door and a window.
   */
  yours() {
    const w = 1.125;
    const d = 0.9375;
    const H = 20;
    const { WOOD } = this.c;
    const { spr, K } = this.site(w, d);
    const L = (rise) => this.wall({ o: [0, d], e: [1, 0], len: w * TW, H: H, rise: rise, seed: 51, glass: spr.glass,
      open: [this.door(3, 2, WOOD), this.pane(11, 7, 4, 5), this.pane(7, H + 1, 4, 4)] });
    const R = () => this.wall({ o: [w, d], e: [0, -1], len: d * TW, H: H, seed: 52, glass: spr.glass, open: [this.pane(6, 6, 4, 6)] });
    const roof = this.m.gabled(K, { x0: 0, y0: 0, x1: w, y1: d, H: H, ridge: "y", roof: "shingle", seed: 53, L: L, R: R, ...RowHouses.ROOF });
    this.chimney(K, 0.75, 0.1875, H, roof.zR + 3);
    this.step(K, "L", 2 / TW, 10 / TW, d);
    return this.done(K, spr);
  }

  /**
   * A member without a house on the street: a board on a stake, and a street lamp at this size.
   */
  sign() {
    const { WOOD, IRON, KRAFT, OUT } = this.c;
    const { at, hash } = this.pix;
    const spr = this.world.sprite(40, 40, 15, 34);
    const x = spr.ax;
    const y = spr.ay;
    spr.glass = [];
    spr.rect(x - 1, y - 21, 2, 22, (xx) => at(WOOD, xx === x - 1 ? 4 : 2));
    spr.rect(x - 11, y - 20, 22, 11, (xx, yy) => at(WOOD, (yy === y - 20 ? 5 : yy === y - 15 ? 1 : 3) - (hash(xx >> 2, yy, 7) < 0.25 ? 1 : 0)));
    const lx = x + 17;
    spr.rect(lx, y - 17, 1, 18, at(IRON, 2));
    spr.rect(lx - 1, y, 3, 1, at(IRON, 1));
    spr.rect(lx - 2, y - 23, 5, 6, at(IRON, 0));
    spr.rect(lx - 1, y - 24, 3, 1, at(IRON, 1));
    for (let yy = y - 22; yy < y - 18; yy += 1) {
      for (let xx = lx - 1; xx < lx + 2; xx += 1) {
        spr.set(xx, yy, at(KRAFT, 1));
        spr.glass.push([xx, yy, (y - 19 - yy) / 5]);
      }
    }
    spr.outline(OUT);
    spr.groundShadow = [];
    return spr;
  }
}
