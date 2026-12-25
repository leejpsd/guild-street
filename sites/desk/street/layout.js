// Guild Street, draft B r2: where everything stands, in world tiles (x runs to the lower right on
// screen, y to the lower left). Two drawings of the same market: 'wide' fills a desktop window,
// 'tall' folds the street for a phone.
//
// The street is one loop, so the guildmaster walks it once without turning back: in at the gate,
// past jp's shuttered shop (not asked), to mina, across the plaza in front of the post office to
// tomas, then down to aiko. The post office (the arbiter program) closes the head of the plaza;
// its red pillar box stands at the door. A shop's look comes from the work its owner sells
// (make.mjs reads members/data/*.json).

// A shop's look from its kind of work (12/16: world.js DESIGNS draws each one). Its footprint (w
// along x, d along y, in tiles), its walls' height (H, art pixels: one storey 34 to 40, two 60), the
// face its door is on as designed, the door's middle on that face, and how high its sign's iron is
// set on the corner post (under the eave of a one-storey shop, at the floor of a two-storey one). A
// lot whose door is on the other face gets the design mirrored (x and y swapped).
const STYLE = {
  words: { w: 2.5, d: 2.25, H: 60, door: 'L', at: [32 / 16, 2.25], signZ: 41 },
  studio: { w: 3, d: 2.5, H: 40, door: 'R', at: [3, 2.5 - 20 / 16], signZ: 35 },
  build: { w: 2.75, d: 2.5, H: 60, door: 'R', at: [2.75, 2.5 - 20 / 16], signZ: 36 },
  workshop: { w: 3, d: 2, H: 34, door: 'L', at: [24 / 16, 2], signZ: 24 },
};

// Screen helpers. S: art pixels from the middle of the picture (right, down) to world tiles.
// T: the tall street's (down, right) in tiles to world tiles.
const S = (sx, sy) => [(sx / 16 + sy / 8) / 2, (sy / 8 - sx / 16) / 2];
const T = (u, v) => [(u + v) / 2, (u - v) / 2];
const SS = (pts) => pts.map((p) => (typeof p[0] === 'string' ? [p[0], ...S(p[1], p[2]), ...p.slice(3)] : S(p[0], p[1])));
const TT = (pts) => pts.map((p) => (typeof p[0] === 'string' ? [p[0], ...T(p[1], p[2]), ...p.slice(3)] : T(p[0], p[1])));
// 12/16: on a phone the houses stand one below another, and they are taller now (a two-storey shop,
// a wall dormer, Tally House's tower on its ridge), so the street is longer: past each lot the street
// moves down by what that lot's house and sign need to stay clear of the next house (tallU), and
// everything on the tall street is placed through it (TU, TTU).
const TALL_GAPS = [[15, 0.75], [26, 2.25], [38, 2], [50, 4.75]];
const tallU = (u) => u + TALL_GAPS.reduce((sum, [at, add]) => sum + (u > at ? add : 0), 0);
const TU = (u, v) => T(tallU(u), v);
const TTU = (pts) => pts.map((p) => (typeof p[0] === 'string' ? [p[0], ...TU(p[1], p[2]), ...p.slice(3)] : TU(p[0], p[1])));
const xy = ([x, y]) => ({ x, y });

// A house from its ground centre (or the tall street's lot edge) and its kind.
function shop(m, lot, i) {
  const st = STYLE[m.kind] || STYLE.workshop;
  const face = lot.door || st.door, mirror = face !== st.door;
  const w = mirror ? st.d : st.w, d = mirror ? st.w : st.d;
  let x, y;
  if (lot.at) { [x, y] = lot.at; x -= w / 2; y -= d / 2; }
  else {   // tall street lots: u0 is the shop's back corner down the screen, vr / vl the edge on the street side
    const v0 = lot.vr !== undefined ? lot.vr - w : lot.vl + d;
    [x, y] = T(lot.u0, v0);
  }
  const door = mirror ? [st.at[1], st.at[0]] : st.at;
  return { id: m.handle, kind: m.kind || 'workshop', mirror, x, y, w, d, H: st.H, signZ: st.signZ, seed: 11 + i * 7,
    door: { face, at: door, w: 10, h: 25 } };
}

// The point on the street in front of a door, and the door itself.
const doorOf = (h) => (h.door.face === 'R' ? [h.x + h.w + 0.42, h.y + h.door.at[1]] : [h.x + h.door.at[0], h.y + h.d + 0.42]);

// Two drawings of the same street (v1): 'wide' fills a desktop window under a band of sky,
// 'tall' runs down a phone. Positions are written in screen art pixels from the middle of the
// street's picture (S, T) and turned into world tiles, so the composition can be tuned by eye.
// The street starts at the gate, where the notice board stands and the guildmaster waits beside
// it; four shops line it; it ends on Tally House's plaza. Between aiko's shop and the plaza is an
// empty lot. Nobody walks the street on an errand: a few people pass, smoke rises, a cat sits.
const LAYOUTS = {
  wide: {
    core: [620, 330],          // art pixels under the sky that must stay in view
    seed: 29,
    // phase 3: the quest board (world.js questBoard()), its rectangles in art pixels from the planks'
    // top left: the visitor's sheet in front, the three notes with words, the paper that is only paper
    // p2street2: the visitor's sheet is a form now, so it is larger (its question 16 art pixels, a
    // field of two ruled lines, "Pin it"); the board grew 30 art pixels upwards for it (only upwards:
    // the street's keep box, and with it the video screen's scale, stays as it was). The notes, the
    // scraps and the tally stick lie at different sizes and overlap, not in rows.
    board: { at: S(-232, 56), spec: {
      inner: [192, 140], legs: 24,
      front: [74, 6, 116, 128],
      open: [2, 6, 188, 132],   // p42: the same sheet in the visitor's hand, unfolded over the planks
      room: 6,               // 12/23: art pixels the sheet may grow down, on the planks, for its words
      notes: { example: [2, 30, 70, 52] },   // p20: the one note with words, larger
      hung: 'example',
      posters: [[0, 0, 30, 40]],
      old: [[28, 0, 34, 15]],
      scraps: [[62, 17, 12, 11], [150, 0, 26, 9], [4, 112, 24, 22], [42, 122, 22, 14]],
      stick: [46, 90, 26],
      stubs: [[186, 132]],
      flap: 0,
    } },
    gm: S(-118, 66),
    // phase 2: each shop's sign hangs from the corner post on the side given (L or R)
    lots: {
      mina: { at: S(-48, -17), door: 'R', corner: 'R', lamp: 1.4 },   // 12/16: the lamps stand clear of the doors, past a corner
      tomas: { at: S(28, -100), door: 'R', corner: 'L', lamp: -1 },   // its sign over the open grass by the board, clear of Tally House
      jp: { at: S(-6, 128), door: 'L', corner: 'L', lamp: 2.15 },
      aiko: { at: S(86, 88), door: 'L', corner: 'R', lamp: 1.1 },
    },
    tally: { at: S(206, -50), w: 4.5, d: 3, frieze: 12, portico: 3.375 },   // 12/16: the portico's width in tiles
    lot: { at: S(246, 71), w: 1.9, d: 1.5, sign: S(250, 112), signBuilt: S(250, 122) },   // phase 2: the stake in front of the lot; built, further down, so your longer board leaves the next shop's address in view
    // p44: your house stood behind Aiko's sign, its door covered. Aiko's shop moved 14 art pixels to the left, so
    // the house shows whole. The lot itself can go neither right nor down: at 1280 its board ends 2 art pixels from
    // the window's edge (scale.js signBox(); past that the street folds for a phone), and at 1280 by 720 the
    // note under the board (lot.js, "Your shop is open") only just fits.
    gate: { at: S(-168, 140), span: 1.9, axis: 'x' },
    roads: [
      { hw: 2.4, pts: [S(-176, 156), S(-40, 86), S(60, 34), S(130, -2)] },             // the street
      { hw: 0.7, pts: [S(-200, 84), S(-150, 90), S(-110, 102)] },                      // from the board onto the street
      { hw: 0.45, pts: [S(-20, 60), S(-34, 34)] },                                     // mina's step
      { hw: 0.45, pts: [S(46, -10), S(44, -42)] },                                     // tomas's step
      { hw: 0.5, pts: [S(10, 70), S(4, 104)] },                                        // jp's step
      { hw: 0.5, pts: [S(92, 40), S(88, 70)] },                                        // aiko's step
      { hw: 0.6, pts: [S(150, 30), S(200, 58), S(226, 73)] },                          // to the empty lot
      { hw: 0.6, pts: [S(-300, 40), S(-240, 92), S(-190, 118)] },                      // a lane off to the west
    ],
    plazas: [{ ...xy(S(-150, 92)), rx: 1.3, ry: 1.1 }],
    civic: [{ ...xy(S(150, -6)), rx: 2.6, ry: 2.2 }],
    islands: [{ ...xy(S(-58, 98)), rx: 0.9, ry: 0.85 }],
    ponds: [{ ...xy(S(-150, -96)), rx: 1.6, ry: 1.3, seed: 3 }, { ...xy(S(134, 176)), rx: 1.7, ry: 1.4, seed: 5 }],
    streams: [],
    falls: null,
    dirt: [{ ...xy(S(246, 73)), rx: 1.3, ry: 1.0 }],
    walkers: [[S(-166, 134), S(-40, 84), S(60, 34), S(110, 8)], [S(-260, 58), S(-200, 96), S(-166, 124)]],
    cat: S(-176, -112),
    focus: [0, 0],
    stalls: [],                // v2: no market stall (J7: it reads as a market; awnings are banned)
    lamps: [[...S(80, 42), 'g2'], [...S(196, 36), 'g3']],   // phase 2: g1 went (the board has its own lantern), g2 moved clear of Mina's sign
    beds: [
      { ...xy(S(-176, 18)), r: 0.6, cols: [0, 3, 5] },
      { ...xy(S(-250, 20)), r: 0.8, cols: [2, 1] },
      { ...xy(S(-100, 20)), r: 0.5, cols: [3, 4] },
      { ...xy(S(150, 120)), r: 0.7, cols: [5, 2] },
      { ...xy(S(240, 30)), r: 0.8, cols: [1, 3] },
      { ...xy(S(-120, -60)), r: 0.8, cols: [0, 2] },
      { ...xy(S(110, -110)), r: 0.6, cols: [4, 1] },
    ],
    fences: [[...S(-290, 120), 2, 'x']],
    props: [['barrel', ...S(-168, 66)], ['rock', ...S(196, 118), 0.5], ['rock', ...S(-280, -20), 0.6], ['barrel', ...S(120, 58)]],
    clear: [{ ...xy(S(-180, 40)), r: 4.4 }, { ...xy(S(0, 40)), r: 5 }, { ...xy(S(150, -10)), r: 4.6 }, { ...xy(S(200, -50)), r: 4.6 }, { ...xy(S(186, -122)), r: 3.6 }, { ...xy(S(140, -96)), r: 3.0 }, { ...xy(S(234, 82)), r: 3.0 }, { ...xy(S(-150, 130)), r: 2.6 }],
  },

  // Phones: the street runs down the page. The board and the guildmaster at the top, by the gate;
  // the shops in pairs below; the empty lot; Tally House closes the street at the bottom.
  tall: {
    // phase 2: on a phone the houses stand one at a time down the street, left, right, left, right,
    // so each sign (its plate as wide as its whole address) hangs over the street in a band of its
    // own; the board stands at the head of the street, under the sky
    core: [256, 908],   // 12/16: 80 art pixels longer (tallU); p2street2: 40 more, for the larger board
    focus: [0, 0],
    top: 252,                  // p2street2: 40 more for the larger board; art pixels from the sky's edge down to the street's first tile (phase 3: under the board)
    seed: 41,
    // p2street2: the visitor's sheet across the board, a form (question, field, "Pin it" a full
    // row); the notes and scraps under it. The board grew 40 art pixels; the street starts that much
    // lower (top, core)
    board: { at: TU(2.25, 0), spec: {
      inner: [200, 206], legs: 30,
      front: [4, 4, 192, 122],
      open: [2, 4, 196, 200],
      room: 28,              // 12/23: the recorded request's four lines; the notes lie lower for it
      notes: { example: [4, 166, 124, 38] },   // p20: the one note with words, larger
      hung: 'example',
      posters: [[138, 160, 34, 44]],
      old: [[174, 189, 24, 15]],
      scraps: [[0, 128, 24, 12], [88, 128, 18, 10], [128, 190, 14, 12]],
      stick: [182, 158, 26],
      stubs: [[2, 200]],
      flap: 0,
    } },
    gm: TU(2.75, 7.5),
    roads: [
      { hw: 0.95, pts: TTU([[-2, 0.4], [8, 0.2], [20, 0.1], [32, 0.3], [44, 0.2], [53.5, 0.3]]) },
      { hw: 0.45, pts: TTU([[14.1, -2.6], [13.3, -0.6]]) },       // jp's step
      { hw: 0.45, pts: TTU([[25.05, 3.2], [24.25, 0.6]]) },       // mina's
      { hw: 0.45, pts: TTU([[36.7, -2.6], [35.9, -0.6]]) },       // tomas's
      { hw: 0.45, pts: TTU([[48.05, 3.4], [47.35, 0.7]]) },       // aiko's
      { hw: 0.4, pts: TTU([[55.9, 2.6], [60.9, 3.4], [63.6, 4.4]]) },
    ],
    plazas: [{ ...xy(TU(3.5, -0.8)), rx: 1.6, ry: 1.6 }],
    civic: [{ ...xy(TU(53.8, 1.6)), rx: 2.2, ry: 2.2 }],
    islands: [],
    ponds: [{ ...xy(TU(31, 5.6)), rx: 1.2, ry: 1.0, seed: 3 }],
    streams: [],
    falls: null,
    dirt: [{ ...xy(TU(64.6, 5.4)), rx: 1.1, ry: 0.9 }],
    gate: null,
    walkers: [TTU([[6, 0.5], [20, -0.3], [34, 0.4], [50, 0.2]])],
    cat: TU(29, -4.2),
    lots: {
      jp: { u0: tallU(9.6), vr: -1.55, door: 'R', corner: 'R', lamp: 1 },
      mina: { u0: tallU(20.65), vl: 1.55, door: 'L', corner: 'L', lamp: 1 },
      tomas: { u0: tallU(31.6), vr: -1.55, door: 'R', corner: 'R', lamp: 1 },
      aiko: { u0: tallU(43.35), vl: 1.55, door: 'L', corner: 'L', lamp: 1 },
    },
    tally: { corner: TU(54.8, -0.9), w: 3.75, d: 3, frieze: 15, portico: 3.375 },
    lot: { corner: TU(63.2, 3.6), w: 1.6, d: 1.3, sign: TU(70.0, 3.4) },
    stalls: [],
    lamps: [[...TU(18.75, -1.6), 'p1'], [...TU(30, 1.6), 'p2']],
    beds: [
      { ...xy(TU(16.4, 2.4)), r: 0.45, cols: [0, 2, 5] },
      { ...xy(TU(38.6, 2.2)), r: 0.45, cols: [3, 1] },
      { ...xy(TU(1.0, 4.3)), r: 0.55, cols: [5, 1] },
      { ...xy(TU(27, -3.4)), r: 0.5, cols: [1, 4] },
    ],
    fences: [],
    props: [['barrel', ...TU(6.0, 2.4)], ['rock', ...TU(-3, 6.0), 0.5]],
    clear: [{ ...xy(TU(4, 8.2)), r: 2.6 }, { ...xy(TU(4, 0)), r: 5.6 }, { ...xy(TU(14, 0)), r: 5.4 }, { ...xy(TU(26, 0)), r: 5.6 }, { ...xy(TU(38, 0)), r: 5.6 }, { ...xy(TU(50, 0)), r: 5.6 }, { ...xy(TU(56, 1)), r: 5.8 }, { ...xy(TU(64, 4)), r: 3.6 }],
  },
};

export function layoutFor(mode, members) {
  const base = LAYOUTS[mode] || LAYOUTS.wide;
  const L = structuredClone(base);
  L.houses = [];
  L.signs = [];
  L.stalls = [...base.stalls];
  L.lamps = [...base.lamps];
  L.props = [...base.props];
  L.beds = [...(base.beds || [])];
  L.members = [];
  const order = Object.keys(base.lots);
  members.filter((m) => base.lots[m.handle]).forEach((m) => {
    const i = order.indexOf(m.handle);
    const lot = base.lots[m.handle];
    const h = shop(m, lot, i);
    L.houses.push(h);
    const door = doorOf(h);
    // phase 2: the sign hangs from the house itself, from the corner post given (world.js wallBracket())
    L.signs.push({ handle: m.handle, corner: lot.corner || (h.door.face === 'L' ? 'L' : 'R') });
    const ls = lot.lamp || -1;
    L.lamps.push(h.door.face === 'L' ? [door[0] + 1.0 * ls, door[1] + 0.12, m.handle] : [door[0] + 0.12, door[1] + 1.0 * ls, m.handle]);
    // 12/16: what each trade keeps by its door (an easel, a sawhorse, scrolls, an anvil) is drawn with
    // its house (world.js DESIGNS), so it stands in front of the walls and throws its shadow with them
    const cols = [[0, 3], [1, 5], [3, 2], [5, 0]][i % 4];
    L.beds.push({ x: h.x + h.w + 0.3, y: h.y + (h.door.face === 'R' ? 0.4 : h.d * 0.5), r: 0.4, cols, loose: false },
      { x: h.x + (h.door.face === 'L' ? 0.4 : h.w * 0.5), y: h.y + h.d + 0.3, r: 0.4, cols, loose: false });
    L.members.push({ handle: m.handle, door, face: h.door.face });
  });
  // Tally House: its footprint from its middle (wide) or its corner (tall); its name is cut in the
  // frieze over its columns (phase 2), so its sign has no place of its own
  const t = base.tally;
  const [tx, ty] = t.corner ? t.corner : [t.at[0] - t.w / 2, t.at[1] - t.d / 2];
  L.tally = { x: tx, y: ty, w: t.w, d: t.d, frieze: t.frieze, portico: t.portico };
  L.signs.push({ handle: 'arbiter' });
  // the empty lot, and the stake its sign is nailed to
  const l = base.lot;
  const [lx, ly] = l.corner ? l.corner : [l.at[0] - l.w / 2, l.at[1] - l.d / 2];
  L.lot = { x: lx, y: ly, w: l.w, d: l.d, signBuilt: l.signBuilt || null };
  L.signs.push({ handle: 'lot', x: l.sign[0], y: l.sign[1], corner: 'L' });
  // the board and where the guildmaster stands
  L.board = { x: base.board.at[0], y: base.board.at[1], spec: base.board.spec };
  L.gm = base.gm;
  return L;
}
