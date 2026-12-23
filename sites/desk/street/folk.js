// Guild Street, draft B r2: the people and the small life of the market, drawn pixel by pixel.
//
// Who is who (and who may speak):
//   the guildmaster: Guild Street's own agent, in the guild's green. Walks out of the gate and
//                    asks the shops; its words are the desk's real requests.
//   shopkeepers:     each member site's agent, standing at its own door. Their words are the
//                    sites' real answers.
//   townsfolk, cat, birds: scenery. They never speak.
// The arbiter has no person at all: it is a machine in the post office (machine.js).
//
// A person is a 12 x 20 grid of letters, one letter per art pixel, mapped through a palette. Two
// views (front, back) and three leg poses; the other two directions are mirror images.

import { Buf, hex } from './pix.js';

const OUT = hex('#2b1708');

// ------------------------------------------------------------------ the grids
// h hair, H hair shadow, g hair light, s skin, S skin shadow, e eye, t top, T top shadow, u top light,
// a accent (trim, apron, scarf), A accent shadow, p legs or skirt, P their shadow, b boots,
// c hat or hood, C hat shadow, k hood light, i held item, I its shadow.
const FRONT = [
  '............',
  '............',
  '....hhhhh...',
  '..hhhhhhhh..',
  '.hhghhhhhhh.',
  '.hhhhssssss.',
  '.hhhssesses.',
  '.hhhsssssss.',
  '..hhssssSS..',
  '....sSSS....',
  '...tttttt...',
  '..tuttttttT.',
  '.ttuttttttTt',
  '.sttttttttTs',
  '..tttttttT..',
  '..pppppppP..',
];
const BACK = [
  '............',
  '............',
  '...hhhhh....',
  '..hhhhhhhh..',
  '.hhhhhhhhgh.',
  '.hhhhhhhhhh.',
  '.hHhhhhhhhh.',
  '.hhHhhhhhhh.',
  '..hhHhhhhh..',
  '....SSSs....',
  '...tttttt...',
  '..Ttttttut..',
  '.tTtttttuth.',
  '.sTttttttts.',
  '..Tttttttt..',
  '..Ppppppppp.',
];
const LEGS = {
  stand: ['...pp..pP...', '...pp..pP...', '...bb..bb...', '............'],
  stepA: ['..pp...pP...', '..pp...bb...', '..bb........', '............'],
  stepB: ['...pp...pP..', '...bb...pP..', '........bb..', '............'],
};

// Headwear and dress, painted over the base grid: [row, col, letters] ('.' leaves a pixel as is).
const HEAD = {
  short: [],
  bun: [[0, 4, 'hhh'], [1, 3, 'hgHhh']],
  beret: [[1, 3, 'cccccc'], [2, 2, 'cccccccc'], [3, 1, 'cccccccccC'], [4, 2, 'CCC']],
  cap: [[1, 3, 'ccccc'], [2, 2, 'ccccccc'], [3, 2, 'ccccccccCC'], [4, 7, 'CCCC']],
  straw: [[1, 4, 'cccc'], [2, 3, 'cccccc'], [3, 0, 'cCccccccccCc']],
  kerchief: [[2, 3, 'cccccc'], [3, 2, 'cccccccc'], [4, 1, 'ccCccccccc']],
  hood: [[0, 5, 'c'], [1, 4, 'ccc'], [2, 3, 'ccccc'], [3, 2, 'ckcccccc'], [4, 1, 'ckccccccccc'], [5, 1, 'cck'], [6, 1, 'cck'], [7, 1, 'cck'], [8, 1, 'ccc'], [9, 2, 'cc']],
};
const HEAD_BACK = {
  short: [],
  bun: [[0, 4, 'hhh'], [1, 3, 'hhgHh']],
  beret: [[1, 3, 'cccccc'], [2, 2, 'cccccccc'], [3, 1, 'Cccccccccc']],
  cap: [[1, 3, 'ccccc'], [2, 2, 'ccccccc'], [3, 2, 'cccccccc']],
  straw: [[1, 4, 'cccc'], [2, 3, 'cccccc'], [3, 0, 'cCccccccccCc']],
  kerchief: [[2, 3, 'cccccc'], [3, 2, 'cccccccc'], [4, 1, 'cccccccccc'], [5, 1, 'cccccccccc'], [6, 2, 'cc']],
  hood: [[0, 5, 'c'], [1, 4, 'ccc'], [2, 3, 'ccccc'], [3, 2, 'cccccckc'], [4, 1, 'cccccccckcc'], [5, 1, 'cccccccccck'], [6, 1, 'Cccccccccck'], [7, 1, 'cCccccccccc'], [8, 2, 'cCcccccc'], [9, 3, 'cccccc']],
};
const DRESS = {
  plain: [],
  cloak: [[10, 2, 'cccccccc'], [11, 1, 'cccaaccccC'], [12, 1, 'cccaacccCC'], [13, 1, 'sccaacccCs'], [14, 1, 'cccaaccccC'], [15, 1, 'cccaaccccCC']],
  apron: [[11, 4, 'aaaa'], [12, 4, 'aaaA'], [13, 4, 'aaaA'], [14, 4, 'aaaA'], [15, 4, 'aaaA']],
  scarf: [[9, 3, 'aaaaa'], [10, 3, 'aaaaaA'], [11, 7, 'aA']],
  smock: [[13, 2, 'tttttttT'], [14, 2, 'ttttttttT'], [15, 2, 'ppppppppP']],
};
const DRESS_BACK = {
  plain: [],
  cloak: [[10, 2, 'cccccccc'], [11, 1, 'Ccccccccck'], [12, 1, 'Ccccccccck'], [13, 1, 'sCccccccck'], [14, 1, 'Cccccccccc'], [15, 1, 'CCcccccccc']],
  apron: [[10, 3, 'A'], [10, 8, 'A']],
  scarf: [[9, 3, 'aaaaa'], [10, 3, 'aaaaaa']],
  smock: [],
};
const ITEM = {
  none: [],
  ledger: [[12, 7, 'iiI'], [13, 7, 'iII'], [14, 8, 'I']],
  book: [[12, 7, 'iI'], [13, 7, 'iI']],
};

// Palettes: the guildmaster wears the guild's green (the colour of the board's one button).
export const LOOKS = {
  guildmaster: { head: 'hood', dress: 'cloak', item: 'ledger', c: '#3f7a32', C: '#2a5422', k: '#64a04a', h: '#5a3418', H: '#3e2210', g: '#7a4a24', s: '#e8b48a', S: '#c48a62', e: '#2b1708', t: '#3f7a32', T: '#2a5422', u: '#64a04a', a: '#f2e4c0', A: '#cdb88a', p: '#2a5422', P: '#1d3b18', b: '#4a2a14', i: '#9a3a28', I: '#6a2418' },
  mina: { head: 'beret', dress: 'smock', item: 'none', c: '#b8392a', C: '#7e1e16', h: '#8a4020', H: '#5e2812', g: '#b4602e', s: '#f2c8a0', S: '#d29c78', e: '#2b1708', t: '#efe6d0', T: '#c9b996', u: '#fffaee', p: '#3f6a7a', P: '#2b4c58', b: '#4a2a14', a: '#efe6d0', A: '#c9b996' },
  tomas: { head: 'cap', dress: 'apron', item: 'none', c: '#c4842f', C: '#8a5a1c', h: '#3a2414', H: '#24160c', g: '#5a3a20', s: '#c48a62', S: '#9a6646', e: '#2b1708', t: '#4a6fa0', T: '#36537a', u: '#6a8fbe', a: '#8d582e', A: '#6a3f1e', p: '#3e3a4a', P: '#2a2734', b: '#3a2010' },
  aiko: { head: 'bun', dress: 'scarf', item: 'book', h: '#2a1c22', H: '#160e12', g: '#4a3440', s: '#f2cfa8', S: '#d4a982', e: '#2b1708', t: '#6f475b', T: '#4e3040', u: '#8a6274', a: '#d6a24a', A: '#a8782a', p: '#402634', P: '#2a1822', b: '#2a1810', i: '#f2c443', I: '#b8892a' },
  walkerA: { head: 'kerchief', dress: 'plain', item: 'none', c: '#c4583a', C: '#93391f', h: '#c8903e', H: '#9a6a28', g: '#e0b060', s: '#e8b48a', S: '#c48a62', e: '#2b1708', t: '#4f72a8', T: '#36558a', u: '#6f92c6', p: '#6a4a2c', P: '#4a321c', b: '#4a2a14' },
  walkerB: { head: 'straw', dress: 'plain', item: 'none', c: '#dcb456', C: '#a8822e', h: '#2a1c14', H: '#160e0a', g: '#4a3020', s: '#8d5a3a', S: '#6a3e24', e: '#1a0e06', t: '#f2e4c0', T: '#cdb88a', u: '#fffaee', p: '#5a4a6a', P: '#3e3250', b: '#3a2010' },
};

const FACING = { x: ['front', false], y: ['front', true], '-x': ['back', false], '-y': ['back', true] };

// The guildmaster is a step taller than everyone else in the market, so a viewer finds the one who
// asks at a glance: a long green hood and cloak, a white beard, and a staff with a lit lantern.
// 17 x 30 letters; the staff stands in column 14. Same letters as above, plus g/G beard, B belt,
// w/W staff, L lantern frame, y/Y its light.
const GM_TOP = ['..............L..', '.............LLL.', '.............yYy.', '.............yYy.', '.............LLL.', '..............w..'];
const GM_FRONT = [
  '.....c........w..', '....cck.......w..', '....ccck......w..', '...cccckc.....w..', '...ccccckc....w..',
  '..ccccccckc...w..', '..cccccccckc..w..', '..cckssssscc..w..', '..ckssesseSc..w..', '..ckssssssSc..w..',
  '..ccsgggggSc..w..', '..ccgggggggc..w..', '.cccaggggGacc.w..', '.ckcaagggaacc.w..', 'ckccaaaaaaccCssW.',
  'ckcccaaacccCC.w..', 'ckcBBBBBBBBCC.w..', 'ckcccaaacccCC.w..', 'ckcccaaacccCC.w..', 'ccccaaaaccCCC.w..',
  '.cccaaaacCCC..w..', '.ccaaaaaaaaC..w..',
];
const GM_BACK = [
  '.......c......w..', '......kcc.....w..', '.....kcccc....w..', '....kcccccc...w..', '...kcccccccc..w..',
  '..kcccccccCc..w..', '..kcccccccCc..w..', '..kcccccccCc..w..', '..kccccccCCc..w..', '..kccccccCCc..w..',
  '..cccccccCCc..w..', '..cccccccCCc..w..', '.kcccccccccCc.w..', '.kcccccccccCc.w..', 'kcccccccccccCssW.',
  'kccccccccccCC.w..', 'kcBBBBBBBBBCC.w..', 'kccccccccccCC.w..', 'kccccccccccCC.w..', 'kcccccccccCCC.w..',
  '.cccccccccCC..w..', '.caaaaaaaaaC..w..',
];
const GM_LEGS = {
  stand: ['..bbb...bbb...w..', '..bbb...bbb..Ww..'],
  stepA: ['.bbb.....bbb..w..', '.bbb.........Ww..'],
  stepB: ['...bbb.bbb....w..', '...bbb.......Ww..'],
};
const GM = { c: '#3f7a32', C: '#2a5422', k: '#64a04a', s: '#e8b48a', S: '#c48a62', e: '#2b1708', g: '#efe8d6', G: '#c9bfa6', a: '#f2e4c0', B: '#6a3f1e', b: '#4a2a14', w: '#9a6a34', W: '#6a4420', L: '#7a5a1c', y: '#f5ba4c', Y: '#fff2c2' };
function guildmaster(dir, pose) {
  const [view, flip] = FACING[dir] || FACING.x;
  const legs = GM_LEGS[pose === 1 ? 'stepA' : pose === 3 ? 'stepB' : 'stand'];
  const grid = [...GM_TOP, ...(view === 'front' ? GM_FRONT : GM_BACK), ...legs];
  const cols = Object.fromEntries(Object.entries(GM).map(([k, v]) => [k, hex(v)]));
  const b = new Buf(19, 32);
  // on a step the whole figure rises a pixel, so the walk reads at a distance
  const lift = pose === 1 || pose === 3 ? 1 : 0;
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < 17; c++) {
    const ch = grid[r][c];
    if (ch === '.') continue;
    const row = r >= grid.length - 2 ? r + 1 : r + 1 - lift;   // the boots stay on the ground
    b.set(flip ? 17 - c : c + 1, row, cols[ch]);
  }
  b.outline(OUT);
  b.ax = flip ? 11 : 7; b.ay = 31;
  return b;
}



// A person facing dir ('x', 'y', '-x', '-y'), legs in pose 0 (stand), 1 or 3 (steps).
export function person(look, dir = 'x', pose = 0) {
  if (look === 'guildmaster') return guildmaster(dir, pose);
  const L = typeof look === 'string' ? LOOKS[look] : look;
  const [view, flip] = FACING[dir] || FACING.x;
  const grid = (view === 'front' ? FRONT : BACK).map((r) => r.split(''));
  const legs = LEGS[pose === 1 ? 'stepA' : pose === 3 ? 'stepB' : 'stand'];
  for (const r of legs) grid.push(r.split(''));
  const over = (list) => { for (const [row, col, str] of list) for (let k = 0; k < str.length; k++) if (str[k] !== '.' && grid[row] && col + k < 12) grid[row][col + k] = str[k]; };
  over((view === 'front' ? HEAD : HEAD_BACK)[L.head] || []);
  over((view === 'front' ? DRESS : DRESS_BACK)[L.dress] || []);
  if (view === 'front') over(ITEM[L.item] || []);
  if (L.dress === 'cloak') {   // the cloak falls over the legs; only the boots show
    for (let r = 16; r < 18; r++) for (let c = 0; c < 12; c++) if (grid[r][c] === 'p' || grid[r][c] === 'P') grid[r][c] = c > 8 ? 'C' : 'c';
  }
  // swing the arms with the steps
  if (pose === 1 || pose === 3) {
    const [r0, r1] = pose === 1 ? [13, 12] : [12, 13];
    for (const c of [0, 1, 10, 11]) if (grid[r0][c] === 's') { grid[r0][c] = grid[r1][c] === '.' ? '.' : 't'; grid[r1][c] = 's'; }
  }
  const cols = {};
  for (const k of Object.keys(L)) if (k.length === 1) cols[k] = hex(L[k]);
  const b = new Buf(14, 22);
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < 12; c++) {
    const ch = grid[r][c];
    if (ch === '.') continue;
    const col = cols[ch] ?? cols.t;
    b.set(flip ? 12 - c : c + 1, r + 1, col);
  }
  b.outline(OUT);
  b.ax = 7; b.ay = 21;   // the feet
  return b;
}

// The shopkeepers come out of their doors when their site is asked.
export const OWNERS = { mina: 'mina', tomas: 'tomas', aiko: 'aiko' };

// A shadow under the feet.
export function footShadow(w = 9) {
  const b = new Buf(w + 2, 4);
  const shade = (0x55 << 24 | 0x0c1a10) >>> 0;   // dark, part transparent (ABGR)
  for (let y = 0; y < 4; y++) for (let x = 0; x < w + 2; x++) {
    const dx = (x + 0.5 - (w + 2) / 2) / ((w + 2) / 2), dy = (y + 0.5 - 2) / 2;
    if (dx * dx + dy * dy <= 1) b.px[y * b.w + x] = shade;
  }
  b.ax = (w + 2) >> 1; b.ay = 2;
  return b;
}

// ------------------------------------------------------------------ animals
// The cat sits by the pond and flicks its tail now and then (frame 0 or 1), or blinks (2).
export function cat(frame = 0) {
  const rows = [
    '..o...o....',
    '..oo.ooo...',
    '..oeooeo...',
    '..ooooo....',
    '...ooooo...',
    '..oOooooo..',
    '..oOoooooo.',
    '..oOOoooooo',
    '...wwoowwo.',
  ];
  const tail = frame === 1 ? [[3, 9, 't'], [2, 9, 't'], [1, 10, 't']] : [[7, 10, 't'], [6, 10, 't'], [5, 10, 't']];
  const g = rows.map((r) => r.split(''));
  for (const [r, c, ch] of tail) g[r][c] = ch;
  if (frame === 2) { g[2][3] = 'o'; g[2][6] = 'o'; }
  const pal = { o: hex('#d88a3a'), O: hex('#a8601e'), e: hex('#2b1708'), w: hex('#f2e4c0'), t: hex('#c4772c') };
  const b = new Buf(13, 11);
  for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r].length; c++) if (g[r][c] !== '.') b.set(c + 1, r + 1, pal[g[r][c]]);
  b.outline(OUT);
  b.ax = 6; b.ay = 10;
  return b;
}

// A small bird in flight, wings up (0) or down (1).
export function bird(frame = 0) {
  const rows = frame ? ['.......', 'ddd.ddd', '...d...'] : ['d.....d', '.dd.dd.', '...d...'];
  const b = new Buf(7, 3);
  const c = hex('#2e2a22');
  rows.forEach((r, y) => r.split('').forEach((ch, x) => { if (ch === 'd') b.set(x, y, c); }));
  b.ax = 3; b.ay = 1;
  return b;
}

// ------------------------------------------------------------------ paper and smoke
// A small sealed envelope (the team's terms, from a member's own site), or a job slip.
export function letter(kind = 'sealed') {
  const b = new Buf(13, 10);
  const paper = kind === 'slip' ? hex('#fff7df') : hex('#f2e4c0'), line = hex('#b8975c'), dark = hex('#8a6a38');
  b.rect(1, 1, 11, 8, paper);
  if (kind === 'slip') { b.rect(3, 3, 6, 1, line); b.rect(3, 5, 7, 1, line); }
  else {
    for (let x = 1; x < 12; x++) { const y = 1 + Math.round(Math.min(x - 1, 11 - x) * 0.6); b.set(x, y, dark); }
    b.rect(1, 8, 11, 1, line);
  }
  b.outline(OUT);
  b.ax = 6; b.ay = 5;
  return b;
}

// A puff of chimney smoke, radius r in art pixels.
export function puff(r) {
  const n = r * 2 + 3;
  const b = new Buf(n, n);
  const light = hex('#f4efe2'), mid = hex('#d9d2c2'), edge = hex('#b9b09e');
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x + 0.5 - n / 2, dy = y + 0.5 - n / 2, d = Math.hypot(dx, dy);
    if (d > r + 0.4) continue;
    b.px[y * n + x] = d > r - 0.8 ? edge : dx + dy < -r * 0.4 ? light : mid;
  }
  b.ax = n >> 1; b.ay = n >> 1;
  return b;
}

// A pennant on a pole, three frames of wind. Colour is the guild's green or the post office red.
export function pennant(frame = 0, colour = '#3f7a32', dark = '#2a5422') {
  const shapes = [
    ['cccccc..', 'ccccccc.', 'cccc....'],
    ['ccccc...', 'cccccccc', 'ccccc...'],
    ['cccc....', 'cccccc..', 'ccccccc.'],
  ][((frame % 3) + 3) % 3];
  const b = new Buf(10, 5);
  const c = hex(colour), d = hex(dark);
  shapes.forEach((r, y) => r.split('').forEach((ch, x) => { if (ch === 'c') b.set(x + 1, y + 1, y === 2 ? d : c); }));
  b.outline(OUT);
  b.ax = 1; b.ay = 1;
  return b;
}

// ------------------------------------------------------------------ the guildmaster at the board (v1)
// The first screen's guildmaster stands beside the notice board, facing the street, a head and a
// half taller than the townsfolk: green hood and cloak, a white beard, a staff with a lit lantern.
// Drawn by fills rather than letters, so it can be tuned. Frames: blink (eyes shut), wave (the free
// hand up), and the lantern's two flames.
const GMB = { c: '#3f7a32', C: '#2a5422', k: '#64a04a', s: '#e8b48a', S: '#c48a62', n: '#cf9670', r: '#e39a82', e: '#2b1708', g: '#f3ede0', G: '#c9bfa6', a: '#f2e4c0', A: '#cdb88a', B: '#6a3f1e', L: '#c99a2e', b: '#4a2a14', w: '#9a6a34', W: '#6a4420', F: '#7a5a1c', y: '#f5ba4c', Y: '#fff2c2' };
export const GM_BIG = { w: 24, h: 42, head: 9, staffX: 20 };
export function guildmasterBig({ blink = false, wave = false, flame = 0 } = {}) {
  const W = 26, H = 44, b = new Buf(W, H);
  const C = Object.fromEntries(Object.entries(GMB).map(([k, v]) => [k, hex(v)]));
  const fill = (x0, x1, y0, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b.set(x + 1, y + 1, C[c]); };
  const cx = 10;
  // the staff, behind the hand
  fill(20, 20, 6, 41, 'w'); fill(21, 21, 7, 41, 'W');
  // the lantern on top
  fill(19, 21, 0, 0, 'F'); fill(18, 22, 1, 1, 'F'); fill(18, 22, 5, 5, 'F');
  fill(18, 18, 2, 4, 'F'); fill(22, 22, 2, 4, 'F');
  fill(19, 21, 2, 4, flame ? 'Y' : 'y'); b.set(21, 3, C[flame ? 'y' : 'Y']); b.set(20, 2, C['Y']);
  // hood and cloak: one green shape, light on the left edge, shade down the right
  for (let y = 2; y <= 38; y++) {
    const half = y < 9 ? Math.round((y - 2) * 0.82) : y < 15 ? 6 + Math.round((y - 9) * 0.25) : Math.min(10, 7 + Math.round((y - 15) * 0.13));
    for (let x = cx - half; x <= cx + half; x++) {
      if (x < 0) continue;
      let c = 'c';
      if (x === cx - half) c = 'k';
      else if (x >= cx + half - 1) c = 'C';
      b.set(x + 1, y + 1, C[c]);
    }
  }
  fill(cx - 9, cx + 9, 38, 38, 'C');   // the hem
  // the face in the hood
  fill(6, 14, 9, 14, 's'); fill(14, 14, 10, 14, 'S');
  fill(6, 14, 9, 9, 'g');              // white brows
  if (!blink) { fill(7, 7, 11, 11, 'e'); fill(13, 13, 11, 11, 'e'); }
  else { fill(7, 7, 11, 11, 'S'); fill(13, 13, 11, 11, 'S'); }
  fill(6, 6, 12, 12, 'r'); fill(14, 14, 12, 12, 'r');
  fill(10, 10, 12, 12, 'n');
  // the beard: wide under the cheeks, tapering to a point
  const beard = [[7, 13, 13], [6, 14, 14], [5, 15, 15], [5, 15, 16], [5, 15, 17], [6, 14, 18], [6, 14, 19], [7, 13, 20], [8, 12, 21], [9, 11, 22]];
  for (const [x0, x1, y] of beard) { fill(x0, x1, y, y, 'g'); b.set(x1 + 1, y + 1, C.G); }
  fill(9, 11, 14, 14, 'G');            // under the moustache
  // the robe down the front, the belt and its buckle
  fill(8, 12, 23, 37, 'a'); fill(12, 12, 23, 37, 'A');
  fill(2, 18, 28, 28, 'B'); fill(9, 11, 28, 28, 'L');
  // the arm that holds the staff, and the hand around it
  fill(15, 19, 16, 21, 'c'); fill(15, 15, 16, 21, 'C');
  fill(18, 21, 20, 22, 's'); fill(18, 18, 22, 22, 'S'); fill(20, 20, 20, 22, 'W');
  // the free arm: hanging, or raised to wave
  if (!wave) { fill(1, 4, 16, 29, 'c'); fill(1, 1, 16, 29, 'k'); fill(2, 3, 30, 31, 's'); }
  else {
    fill(1, 4, 15, 19, 'c'); fill(1, 1, 15, 19, 'k');
    fill(0, 3, 10, 14, 'c'); fill(0, 0, 10, 14, 'k');
    fill(0, 2, 7, 9, 's'); fill(0, 0, 8, 9, 'S');
  }
  // boots under the hem
  fill(6, 9, 39, 41, 'b'); fill(11, 14, 39, 41, 'b');
  b.outline(OUT);
  b.ax = cx + 1; b.ay = 42;   // between the feet
  return b;
}
