// The street's lettering, drawn on the art pixel grid (design/quest-board/p2street2, "every pixel the
// same size"): the names on the shops' oak boards, the addresses on their brass plates, Tally House's
// name cut in its frieze, the lot's "Open a shop". A letter's pixel is one art pixel, so the words are
// the picture's own pixels, as on a sign in the reference pictures (u01, u04), never vector type laid
// over pixel art. The words stay text for assistive technology: each sign keeps its name in
// aria-label (street.js), and the canvas is hidden from it.
//
// Two hands, drawn for this street (no font file; the glyphs are the rows below):
//   SIGN   a sign writer's bold hand: capitals 7 art pixels, x-height 5, descenders 2, stems two
//          pixels wide. Names on the oak boards, the lot's board, Tally House's name on a phone.
//   PLATE  an engraver's light hand for addresses: ascenders 6, x-height 4, descenders 2, one-pixel
//          strokes, most letters three wide, so the longest production address
//          ("tomas.guildstreet.site") is 79 art pixels. Addresses and Tally House on a wide screen.
// Both carry what the street's words need: a-z, A-Z, the accented letters in the members' names,
// 0-9, and . : [ ] - / ' (a local address is "[::1]:8083"). A word with a letter outside them is left
// as text (lettered() returns null), so a name the hands lack is still shown.
//
// Rows: each glyph is "top:row/row/...", '#' an inked pixel, from the given row of the line down.

const SIGN = {
  rows: 9, space: 3, gap: 1,
  glyphs: {
    A: '0:.####./##..##/##..##/######/##..##/##..##/##..##',
    B: '0:#####./##..##/##..##/#####./##..##/##..##/#####.',
    C: '0:.####./##..##/##..../##..../##..../##..##/.####.',
    D: '0:#####./##..##/##..##/##..##/##..##/##..##/#####.',
    E: '0:#####/##.../##.../####./##.../##.../#####',
    F: '0:#####/##.../##.../####./##.../##.../##...',
    G: '0:.####./##..##/##..../##.###/##..##/##..##/.#####',
    H: '0:##..##/##..##/##..##/######/##..##/##..##/##..##',
    I: '0:####/.##./.##./.##./.##./.##./####',
    J: '0:...##/...##/...##/...##/##.##/##.##/.###.',
    K: '0:##..##/##.##./####../###.../####../##.##./##..##',
    L: '0:##.../##.../##.../##.../##.../##.../#####',
    M: '0:##...##/###.###/#######/##.#.##/##...##/##...##/##...##',
    N: '0:##..##/###.##/######/##.###/##..##/##..##/##..##',
    O: '0:.####./##..##/##..##/##..##/##..##/##..##/.####.',
    P: '0:#####./##..##/##..##/#####./##..../##..../##....',
    Q: '0:.####./##..##/##..##/##..##/##.###/##..##/.###.#',
    R: '0:#####./##..##/##..##/#####./##.##./##..##/##..##',
    S: '0:.####./##..##/##..../.####./....##/##..##/.####.',
    T: '0:######/..##../..##../..##../..##../..##../..##..',
    U: '0:##..##/##..##/##..##/##..##/##..##/##..##/.####.',
    V: '0:##..##/##..##/##..##/##..##/##..##/.####./..##..',
    W: '0:##...##/##...##/##...##/##.#.##/#######/###.###/##...##',
    X: '0:##..##/##..##/.####./..##../.####./##..##/##..##',
    Y: '0:##..##/##..##/.####./..##../..##../..##../..##..',
    Z: '0:######/....##/...##./..##../.##.../##..../######',
    a: '2:.###./...##/.####/##.##/.####',
    b: '0:##.../##.../####./##.##/##.##/##.##/####.',
    c: '2:.###/##../##../##../.###',
    d: '0:...##/...##/.####/##.##/##.##/##.##/.####',
    e: '2:.###./##.##/#####/##.../.###.',
    f: '0:..##/.##./####/.##./.##./.##./.##.',
    g: '2:.####/##.##/##.##/##.##/.####/...##/####.',
    h: '0:##.../##.../####./##.##/##.##/##.##/##.##',
    i: '0:##/../##/##/##/##/##',
    j: '0:.##/.../.##/.##/.##/.##/.##/.##/##.',
    k: '0:##.../##.../##.##/####./###../####./##.##',
    l: '0:##./##./##./##./##./##./.##',
    m: '2:#######./##.##.##/##.##.##/##.##.##/##.##.##',
    n: '2:####./##.##/##.##/##.##/##.##',
    o: '2:.###./##.##/##.##/##.##/.###.',
    p: '2:####./##.##/##.##/##.##/####./##.../##...',
    q: '2:.####/##.##/##.##/##.##/.####/...##/...##',
    r: '2:##.##/####./##.../##.../##...',
    s: '2:.####/##.../.###./...##/####.',
    t: '0:.##./.##./####/.##./.##./.##./..##',
    u: '2:##.##/##.##/##.##/##.##/.####',
    v: '2:##.##/##.##/##.##/.###./..#..',
    w: '2:##...##/##...##/##.#.##/#######/.##.##.',
    x: '2:##.##/##.##/.###./##.##/##.##',
    y: '2:##.##/##.##/##.##/##.##/.####/...##/####.',
    z: '2:#####/...##/.###./##.../#####',
    'á': '0:...##/..##./.###./...##/.####/##.##/.####',
    'à': '0:##.../.##../.###./...##/.####/##.##/.####',
    'é': '0:...##/..##./.###./##.##/#####/##.../.###.',
    'è': '0:##.../.##../.###./##.##/#####/##.../.###.',
    'í': '0:.##/##./##./##./##./##./##.',
    'ó': '0:...##/..##./.###./##.##/##.##/##.##/.###.',
    'ú': '0:...##/..##./##.##/##.##/##.##/##.##/.####',
    'ñ': '0:.##.#/#.##./####./##.##/##.##/##.##/##.##',
    'ü': '0:##.##/...../##.##/##.##/##.##/##.##/.####',
    'ö': '0:##.##/...../.###./##.##/##.##/##.##/.###.',
    0: '0:.###./##.##/##.##/##.##/##.##/##.##/.###.',
    1: '0:.##./###./.##./.##./.##./.##./####',
    2: '0:.###./##.##/...##/..##./.##../##.../#####',
    3: '0:####./...##/...##/.###./...##/...##/####.',
    4: '0:...##/..###/.####/##.##/#####/...##/...##',
    5: '0:#####/##.../####./...##/...##/##.##/.###.',
    6: '0:.###./##.../####./##.##/##.##/##.##/.###.',
    7: '0:#####/...##/...##/..##./.##../.##../.##..',
    8: '0:.###./##.##/##.##/.###./##.##/##.##/.###.',
    9: '0:.###./##.##/##.##/.####/...##/...##/.###.',
    '.': '5:##/##',
    ',': '5:##/##/.#',
    ':': '2:##/##/../##/##',
    "'": '0:##/##/.#',
    '’': '0:##/##/.#',
    '-': '3:####',
    '/': '0:...##/...##/..##./..##./.##../##.../##...',
    '[': '0:###/##./##./##./##./##./###',
    ']': '0:###/.##/.##/.##/.##/.##/###',
    '&': '0:.###../##.##./.###../.###.#/##.###./##..##./.###.##',
  },
};

const PLATE = {
  rows: 8, space: 3, gap: 1,
  glyphs: {
    A: '0:.#./#.#/#.#/###/#.#/#.#',
    B: '0:##./#.#/##./#.#/#.#/##.',
    C: '0:.##/#../#../#../#../.##',
    D: '0:##./#.#/#.#/#.#/#.#/##.',
    E: '0:###/#../##./#../#../###',
    F: '0:###/#../##./#../#../#..',
    G: '0:.##/#../#../#.#/#.#/.##',
    H: '0:#.#/#.#/###/#.#/#.#/#.#',
    I: '0:###/.#./.#./.#./.#./###',
    J: '0:..#/..#/..#/..#/#.#/.#.',
    K: '0:#.#/#.#/##./#.#/#.#/#.#',
    L: '0:#../#../#../#../#../###',
    M: '0:#...#/##.##/#.#.#/#...#/#...#/#...#',
    N: '0:#..#/##.#/#.##/#..#/#..#/#..#',
    O: '0:.#./#.#/#.#/#.#/#.#/.#.',
    P: '0:##./#.#/#.#/##./#../#..',
    Q: '0:.#./#.#/#.#/#.#/##./.##',
    R: '0:##./#.#/#.#/##./#.#/#.#',
    S: '0:.##/#../.#./..#/..#/##.',
    T: '0:###/.#./.#./.#./.#./.#.',
    U: '0:#.#/#.#/#.#/#.#/#.#/.##',
    V: '0:#.#/#.#/#.#/#.#/.#./.#.',
    W: '0:#...#/#...#/#...#/#.#.#/#.#.#/.#.#.',
    X: '0:#.#/#.#/.#./.#./#.#/#.#',
    Y: '0:#.#/#.#/.#./.#./.#./.#.',
    Z: '0:###/..#/.#./#../#../###',
    a: '2:.##/#.#/#.#/.##',
    b: '0:#../#../##./#.#/#.#/##.',
    c: '2:.##/#../#../.##',
    d: '0:..#/..#/.##/#.#/#.#/.##',
    e: '2:.#./###/#../.##',
    f: '0:..#/.#./###/.#./.#./.#.',
    g: '2:.##/#.#/#.#/.##/..#/##.',
    h: '0:#../#../##./#.#/#.#/#.#',
    i: '0:#/./#/#/#/#',
    j: '0:.#/../.#/.#/.#/.#/.#/#.',
    k: '0:#../#../#.#/##./##./#.#',
    l: '0:#./#./#./#./#./.#',
    m: '2:####./#.#.#/#.#.#/#.#.#',
    n: '2:##./#.#/#.#/#.#',
    o: '2:.#./#.#/#.#/.#.',
    p: '2:##./#.#/#.#/##./#../#..',
    q: '2:.##/#.#/#.#/.##/..#/..#',
    r: '2:#.#/##./#../#..',
    s: '2:.##/##./..#/##.',
    t: '0:.#./.#./###/.#./.#./..#',
    u: '2:#.#/#.#/#.#/.##',
    v: '2:#.#/#.#/#.#/.#.',
    w: '2:#...#/#.#.#/#.#.#/.#.#.',
    x: '2:#.#/.#./.#./#.#',
    y: '2:#.#/#.#/#.#/.##/..#/##.',
    z: '2:###/..#/#../###',
    'á': '0:..#/.#./.##/#.#/#.#/.##',
    'é': '0:..#/.#./.#./###/#../.##',
    'í': '0:.#/#./#./#./#./#.',
    'ó': '0:..#/.#./.#./#.#/#.#/.#.',
    'ú': '0:..#/.#./#.#/#.#/#.#/.##',
    'ñ': '0:.##/#../##./#.#/#.#/#.#',
    'ü': '0:#.#/.../#.#/#.#/#.#/.##',
    'ö': '0:#.#/.../.#./#.#/#.#/.#.',
    0: '0:.#./#.#/#.#/#.#/#.#/.#.',
    1: '0:.#./##./.#./.#./.#./###',
    2: '0:##./..#/..#/.#./#../###',
    3: '0:##./..#/.#./..#/..#/##.',
    4: '0:#.#/#.#/#.#/###/..#/..#',
    5: '0:###/#../##./..#/..#/##.',
    6: '0:.##/#../##./#.#/#.#/.#.',
    7: '0:###/..#/..#/.#./.#./.#.',
    8: '0:.#./#.#/.#./#.#/#.#/.#.',
    9: '0:.#./#.#/#.#/.##/..#/##.',
    '.': '5:#',
    ',': '5:#/#',
    ':': '2:#/./#',
    "'": '0:#/#',
    '’': '0:#/#',
    '-': '3:###',
    '/': '0:..#/..#/.#./.#./#../#..',
    '[': '0:##/#./#./#./#./##',
    ']': '0:##/.#/.#/.#/.#/##',
    '&': '0:.#../#.#./.#../#.##/#.#./.#.#',
  },
};

export const HANDS = Object.freeze({ sign: SIGN, plate: PLATE });

const parsed = new Map();
function glyphOf(font, ch) {
  const key = `${font.rows}|${ch}`;
  if (!parsed.has(key)) {
    const src = font.glyphs[ch];
    if (src === undefined) { parsed.set(key, null); return null; }
    const [top, body] = src.split(':');
    const rows = body.split('/');
    const w = Math.max(...rows.map((r) => r.length));
    const on = [];
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') on.push([i, Number(top) + j]); });
    parsed.set(key, { w, on });
  }
  return parsed.get(key);
}

/**
 * A line of words in one hand: its inked pixels, or null when the hand lacks one of its letters.
 *
 * :param text: The words.
 * :param hand: "sign" or "plate".
 * :return: {w, h, on: [[x, y]...]} in art pixels, or null.
 */
export function spell(text, hand) {
  const font = HANDS[hand];
  if (!font) return null;
  const on = [], glyphs = [];
  let x = 0, first = true;
  for (const ch of String(text).normalize('NFC')) {
    if (ch === ' ') { x += font.space; first = true; continue; }
    const g = glyphOf(font, ch);
    if (!g) return null;
    if (!first) x += font.gap;
    for (const [i, j] of g.on) on.push([x + i, j, glyphs.length]);
    glyphs.push({ x, w: g.w });
    x += g.w;
    first = false;
  }
  if (!on.length) return null;
  return { w: x, h: font.rows, on, glyphs };
}

/**
 * How each surface takes its letters, lit from the upper left as the street is:
 *   oak    cream paint with a dark undercoat one pixel down and right (the members' signs)
 *   brass  engraved: the cut dark, its lower lip catching the light one pixel down
 *   stone  cut in stone: the same, in the stone's own colours (Tally House's frieze)
 *   pine   burnt into new pine: dark, with no lip
 */
export const FINISH = Object.freeze({
  oak: { ink: '#fff4dc', under: '#3a1a08', dx: 1, dy: 1 },
  brass: { ink: '#3b2508', under: '#f2d98c', dx: 0, dy: 1 },
  stone: { ink: '#3d3a31', under: '#f0ead6', dx: 0, dy: 1 },
  pine: { ink: '#3a1d0a', under: null, dx: 0, dy: 0 },
});

/**
 * The letters' pixels laid out for a finish, and stepped down a slope if asked (Tally House's
 * frieze runs down one pixel in two). Each letter stays upright, a whole letter at a time lower:
 * by floor((its last column + phase) * slant), so no stroke of it rises above the slope's line
 * (shearing column by column broke three-pixel letters apart).
 *
 * :param text: The words.
 * :param hand: "sign" or "plate".
 * :param finish: A FINISH name.
 * :param slant: Pixels down per pixel across (0, or 0.5), and phase (whole pixels).
 * :return: {w, h, cells: [[x, y, colour]...]} in art pixels, or null when the hand lacks a letter.
 */
export function letterCells(text, hand, finish, slant = 0, phase = 0) {
  const s = spell(text, hand), f = FINISH[finish];
  if (!s || !f) return null;
  const drops = s.glyphs.map((g) => (slant ? Math.floor((g.x + g.w - 1 + phase) * slant) : 0));
  const placed = s.on.map(([x, y, g]) => [x, y + drops[g]]);
  const ink = new Set(placed.map(([x, y]) => `${x},${y}`));
  const cells = [];
  if (f.under) {
    for (const [x, y] of placed) {
      const ux = x + f.dx, uy = y + f.dy;
      if (!ink.has(`${ux},${uy}`)) cells.push([ux, uy, f.under]);
    }
  }
  for (const [x, y] of placed) cells.push([x, y, f.ink]);
  const w = s.w + (f.under ? f.dx : 0);
  const h = s.h + (f.under ? f.dy : 0) + Math.max(0, ...drops);
  return { w, h, cells };
}

/**
 * Letters on a canvas, n device pixels to an art pixel, shown at exactly that size (CSS width and
 * height in whole art pixels: w * n / dpr). Hidden from assistive technology; the sign says its
 * words in aria-label.
 *
 * :param doc: The document.
 * :param text: The words.
 * :param o: {hand, finish, n, dpr, slant, phase, pad: [left, top]}.
 * :return: The canvas, with dataset.w and dataset.h (art pixels), or null when the hand lacks a letter.
 */
export function letterCanvas(doc, text, o) {
  const L = letterCells(text, o.hand, o.finish, o.slant || 0, o.phase || 0);
  if (!L) return null;
  const n = Math.max(1, o.n | 0), dpr = o.dpr || 1;
  const [pl, pt] = o.pad || [0, 0];
  const w = L.w + pl, h = L.h + pt;
  const c = doc.createElement('canvas');
  c.width = w * n;
  c.height = h * n;
  c.className = 'letters';
  c.setAttribute('aria-hidden', 'true');
  c.dataset.w = String(w);
  c.dataset.h = String(h);
  c.style.width = `${(w * n) / dpr}px`;
  c.style.height = `${(h * n) / dpr}px`;
  const g = c.getContext('2d');
  if (g) for (const [x, y, col] of L.cells) { g.fillStyle = col; g.fillRect((x + pl) * n, (y + pt) * n, n, n); }
  return c;
}
