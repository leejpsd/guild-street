// Builds Guild Street's two lettering fonts from their rows of squares, and lists the font files each site
// carries (tools/gen-shared.mjs writes and checks them, so "npm run build" and "npm run check" cover
// them).
//
// shared/type/pinboard-eleven.mjs (capitals 11 squares high: headings) and pinboard-seven.mjs (7 high:
// the red planks) hold the letters as rows of "#" and "."; TypeFace.build() turns them into a TrueType
// file with no hints: each letter's outline runs along the edges of its squares, and one em is
// SQUARES_TO_EM squares. The same rows always give the same bytes, on any machine and any Node
// version, which is why the file is not compressed here (a compressor's output may change between
// versions); they are 15 KB and 7 KB as they are.
//
// Who gets what (TypeFace.files()):
//   sites/desk/fonts/, sites/arbiter/fonts/   pinboard-eleven.ttf, pinboard-seven.ttf, their licences
//   sites/desk/fonts/                         Jersey15-Regular.ttf, unmodified, and its licence
//   members/template/fonts/                   pinboard-eleven.css and pinboard-seven.css, the same bytes
//                                             inside a style sheet each, and their licences. The
//                                             template must stay text: a shop made
//                                             in a visitor's browser, its preview and its download are
//                                             all filled from the template's text (tools/shop-template.mjs).
// Each font keeps its licence file next to it, as the SIL Open Font License asks.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as eleven from "../shared/type/pinboard-eleven.mjs";
import * as seven from "../shared/type/pinboard-seven.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Turns rows of squares into a font file.
 */
export class TypeFace {
  /**
   * The sources.
   */
  static FOLDER = path.join(ROOT, "shared/type");

  /**
   * The faces drawn for the street: one hand in two sizes. Each carries its own name, which is not
   * the name of the font it was made from.
   */
  static ELEVEN = eleven;
  static SEVEN = seven;

  /**
   * Font units to a square. With 16 every step inside a letter fits one byte.
   */
  static UNIT = 16;

  /**
   * What the font's name table says of its origin and licence.
   */
  static COPYRIGHT = "Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans). Modified for Guild Street, 2026.";
  static LICENCE = "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at https://openfontlicense.org";
  static LICENCE_URL = "https://openfontlicense.org";

  /**
   * Read the drawn letters and build the accented ones.
   *
   * :param face: The rows (shared/type/pinboard-eleven.mjs or pinboard-seven.mjs).
   * :return: A Map of letter to {width, squares}, squares a list of [column, row].
   * :raises Error: For a strip whose rows do not line up, or a mark with no letter under it.
   */
  static letters(face = eleven) {
    const letters = new Map();
    for (const [names, top, body] of face.STRIPS) {
      const keys = names.split(" ");
      const rows = body.trim().split("\n").map((line) => line.trim().split(/\s+/));
      keys.forEach((key, column) => {
        const cells = rows.map((row, index) => {
          if (row.length !== keys.length) {
            throw new Error(`Strip "${names}", row ${index}: ${row.length} cells for ${keys.length} letters.`);
          }
          return row[column];
        });
        if (cells.some((cell) => cell.length !== cells[0].length || /[^#.]/.test(cell))) {
          throw new Error(`Letter ${key}: rows of different widths, or a mark other than "#" and ".".`);
        }
        letters.set(key, {width: cells[0].length, squares: TypeFace.squares(cells, top)});
      });
    }
    for (const [key, [base, mark]] of Object.entries(face.COMPOSED)) {
      const under = letters.get(base);
      if (!under || !face.MARKS[mark]) {
        throw new Error(`${key} needs the letter ${base} and the mark ${mark}.`);
      }
      const [top, body] = face.MARKS[mark];
      const cells = body.split(" ");
      // an "i" loses its dot to the mark
      const squares = under.squares.filter(([, row]) => base !== "i" || row >= face.CAP - face.X_HEIGHT);
      const lift = top < face.CAP && base !== base.toLowerCase() ? face.X_HEIGHT - face.CAP : 0;
      const width = Math.max(under.width, cells[0].length);
      const shift = Math.floor((width - under.width) / 2);
      const offset = Math.floor((width - cells[0].length) / 2);
      letters.set(key, {
        width: width,
        squares: squares.map(([x, y]) => [x + shift, y]).concat(TypeFace.squares(cells, top + lift).map(([x, y]) => [x + offset, y])),
      });
    }
    return letters;
  }

  /**
   * List the filled squares of some rows.
   *
   * :param cells: The rows, as text.
   * :param top: The row the first one stands on.
   * :return: A list of [column, row].
   */
  static squares(cells, top) {
    return cells.flatMap((cell, row) => [...cell].flatMap((mark, column) => (mark === "#" ? [[column, top + row]] : [])));
  }

  /**
   * Find the pairs that stand one square further apart: two straight sides facing each other, so
   * the white between letters stays even ("il", "in", but not "oe").
   *
   * :param letters: The Map from letters().
   * :param face: The rows.
   * :return: A list of [first, second, squares].
   */
  static kerning(letters, face = eleven) {
    const side = (letter, right) => new Set(letter.squares.filter(([x]) => x === (right ? letter.width - 1 : 0)).map(([, y]) => y));
    const sides = [...letters].map(([key, letter]) => [key, side(letter, false), side(letter, true)]);
    const pairs = [];
    for (const [first, , right] of sides) {
      for (const [second, left] of sides) {
        if ([...right].filter((row) => left.has(row)).length >= face.STRAIGHT) {
          pairs.push([first, second, 1]);
        }
      }
    }
    return pairs;
  }

  /**
   * Trace a letter's outline along the edges of its squares: outer edges clockwise, holes the
   * other way, one point at each corner.
   *
   * :param squares: The filled squares.
   * :return: A list of outlines, each a list of [x, y] corners, y counted downwards.
   */
  static outlines(squares) {
    const filled = new Set(squares.map(String));
    const from = new Map();
    const edge = (x1, y1, x2, y2) => {
      const key = `${x1},${y1}`;
      from.set(key, (from.get(key) || []).concat([[x2, y2]]));
    };
    for (const [x, y] of squares) {
      if (!filled.has(`${x},${y - 1}`)) edge(x, y, x + 1, y);
      if (!filled.has(`${x + 1},${y}`)) edge(x + 1, y, x + 1, y + 1);
      if (!filled.has(`${x},${y + 1}`)) edge(x + 1, y + 1, x, y + 1);
      if (!filled.has(`${x - 1},${y}`)) edge(x, y + 1, x, y);
    }
    const loops = [];
    for (const key of [...from.keys()]) {
      while ((from.get(key) || []).length) {
        const start = key.split(",").map(Number);
        const loop = [start];
        let [dx, dy] = [0, 0];
        let at = start;
        do {
          const ways = from.get(String(at));
          // Where two squares meet at a corner only, turn right, so each keeps its own outline.
          const right = ways.findIndex(([x, y]) => x - at[0] === -dy && y - at[1] === dx);
          const [next] = ways.splice(right < 0 ? 0 : right, 1);
          if (next[0] - at[0] === dx && next[1] - at[1] === dy) loop.pop();
          [dx, dy] = [next[0] - at[0], next[1] - at[1]];
          loop.push(next);
          at = next;
        } while (at[0] !== start[0] || at[1] !== start[1]);
        loop.pop();
        // The start may stand in the middle of a straight edge.
        const last = loop[loop.length - 1];
        if ((last[0] === loop[0][0] && loop[0][0] === loop[1][0]) || (last[1] === loop[0][1] && loop[0][1] === loop[1][1])) loop.shift();
        loops.push(loop);
      }
    }
    return loops;
  }

  /**
   * Build the TrueType file.
   *
   * :param face: The rows.
   * :return: The file, as a Buffer.
   */
  static build(face = eleven) {
    const unit = TypeFace.UNIT;
    const em = face.SQUARES_TO_EM * unit;
    const words = (...values) => Buffer.from(values.flatMap((value) => [(value >> 8) & 255, value & 255]));
    const longs = (...values) => Buffer.from(values.flatMap((value) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]));
    const padded = (bytes, to) => Buffer.concat([bytes, Buffer.alloc((to - (bytes.length % to)) % to)]);
    const letters = TypeFace.letters(face);
    const order = [...letters.keys()].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    // Glyph 0 is the empty box every font must have; glyph 1 is the space.
    const box = [];
    const wide = face.X_HEIGHT;
    for (let y = 0; y < face.CAP; y += 1) for (let x = 0; x < wide; x += 1) if (!x || x === wide - 1 || !y || y === face.CAP - 1) box.push([x, y]);
    const glyphs = [
      {code: 0, advance: wide + face.GAP, width: wide, squares: box},
      {code: 32, advance: face.SPACE - face.GAP, width: 0, squares: []},
      {code: 160, advance: face.SPACE - face.GAP, width: 0, squares: []},
      ...order.map((key) => ({code: key.codePointAt(0), key: key, advance: letters.get(key).width + face.GAP, ...letters.get(key)})),
    ].sort((a, b) => a.code - b.code);
    const index = new Map(glyphs.map((glyph, at) => [glyph.key, at]));

    const data = [];
    const loca = [0];
    const bearings = [];
    let length = 0;
    const most = {points: 0, contours: 0, width: 0, top: 0, bottom: 0};
    for (const glyph of glyphs) {
      const loops = TypeFace.outlines(glyph.squares).map((loop) => loop.map(([x, y]) => [x * unit, (face.CAP - y) * unit]));
      const points = loops.flat();
      if (points.length) {
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        const [left, bottom, right, top] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const flags = [];
        const across = [];
        const up = [];
        points.forEach(([x, y], at) => {
          const [px, py] = at ? points[at - 1] : [0, 0];
          const [dx, dy] = [x - px, y - py];
          let flag = 1; // every point is on the outline
          flag |= dx === 0 ? 16 : dx > 0 ? 2 | 16 : 2;
          flag |= dy === 0 ? 32 : dy > 0 ? 4 | 32 : 4;
          if (Math.max(Math.abs(dx), Math.abs(dy)) > 255) throw new Error("A step longer than one byte: lower TypeFace.UNIT.");
          flags.push(flag);
          if (dx) across.push(Math.abs(dx));
          if (dy) up.push(Math.abs(dy));
        });
        let end = -1;
        const bytes = padded(Buffer.concat([
          words(loops.length, left, bottom, right, top),
          words(...loops.map((loop) => (end += loop.length))),
          words(0), Buffer.from(flags), Buffer.from(across), Buffer.from(up),
        ]), 4);
        data.push(bytes);
        length += bytes.length;
        bearings.push(left);
        most.points = Math.max(most.points, points.length);
        most.contours = Math.max(most.contours, loops.length);
        most.width = Math.max(most.width, right);
        most.top = Math.max(most.top, top);
        most.bottom = Math.min(most.bottom, bottom);
      } else {
        bearings.push(0);
      }
      loca.push(length);
    }

    const codes = glyphs.map((glyph, at) => [glyph.code, at]).filter(([code]) => code);
    const runs = [];
    for (const [code, at] of codes) {
      const run = runs[runs.length - 1];
      if (run && code === run[1] + 1 && at - code === run[2]) run[1] = code; else runs.push([code, code, at - code]);
    }
    runs.push([0xffff, 0xffff, 1]);
    const count = runs.length;
    const half = 2 ** Math.floor(Math.log2(count));
    const map = Buffer.concat([
      words(4, 16 + 8 * count, 0, 2 * count, 2 * half, Math.log2(half), 2 * (count - half)),
      words(...runs.map((run) => run[1])), words(0), words(...runs.map((run) => run[0])),
      words(...runs.map((run) => run[2] & 0xffff)), words(...runs.map(() => 0)),
    ]);
    const advances = glyphs.map((glyph) => glyph.advance * unit);
    // Room for the accents above a capital and the tails below the baseline.
    const ascent = Math.max(most.top, (face.CAP + 3) * unit);
    const descent = -face.DESCENT * unit;
    const texts = [[0, TypeFace.COPYRIGHT], [1, face.FAMILY], [2, "Regular"], [3, `${face.FAMILY} 1.000 Guild Street`], [4, face.FAMILY], [5, "Version 1.000"],
      [6, `${face.FAMILY.replace(/ /g, "")}-Regular`], [13, TypeFace.LICENCE], [14, TypeFace.LICENCE_URL]].map(([id, text]) => [id, Buffer.from(text, "utf16le").swap16()]);
    let textAt = 0;
    const records = texts.map(([id, bytes]) => {
      const record = words(3, 1, 0x409, id, bytes.length, textAt);
      textAt += bytes.length;
      return record;
    });
    const tables = {
      "OS/2": Buffer.concat([
        words(4, Math.round(advances.reduce((sum, value) => sum + value, 0) / glyphs.length), 400, 5, 0),
        words(...[0.6, 0.6, 0, 0.1, 0.6, 0.6, 0, 0.35, 0.1, 0.3].map((part) => Math.round(part * em)), 0),
        Buffer.alloc(10), longs(3, 0, 0, 0), Buffer.from("GILD"), words(0x40, 32, Math.min(0xffff, codes[codes.length - 1][0])),
        words(ascent, descent, 0, ascent, -descent), longs(1, 0), words(face.X_HEIGHT * unit, face.CAP * unit, 0, 32, 1),
      ]),
      GPOS: TypeFace.positioning(TypeFace.kerning(letters, face), index, unit, words),
      cmap: Buffer.concat([words(0, 1, 3, 1), longs(12), map]),
      // Smooth in both directions and never moved to a pixel grid by the system: the page already
      // puts every square on the screen's own pixels.
      gasp: words(1, 1, 0xffff, 0x000a),
      glyf: Buffer.concat(data),
      head: Buffer.concat([longs(0x10000, 0x10000, 0, 0x5f0f3cf5), words(0x000b, em), longs(0, 0xe5f3a400, 0, 0xe5f3a400), words(0, most.bottom, most.width, most.top, 0, 8, 2, 1, 0)]),
      hhea: Buffer.concat([longs(0x10000), words(ascent, descent, 0, Math.max(...advances), 0, 0, most.width, 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length)]),
      hmtx: Buffer.concat(glyphs.map((glyph, at) => words(advances[at], bearings[at]))),
      loca: longs(...loca),
      maxp: Buffer.concat([longs(0x10000), words(glyphs.length, most.points, most.contours, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
      name: Buffer.concat([words(0, texts.length, 6 + 12 * texts.length), ...records, ...texts.map(([, bytes]) => bytes)]),
      post: Buffer.concat([longs(0x30000, 0), words(-face.DESCENT * unit, unit), longs(0, 0, 0, 0, 0)]),
    };
    return TypeFace.assemble(tables, words, longs, padded);
  }

  /**
   * Write the kerning as a GPOS table: letters that behave alike share a class, so the table is a
   * small grid of classes and not thousands of pairs.
   *
   * :param pairs: The list from kerning().
   * :param index: A Map of letter to glyph number.
   * :param unit: Font units to a square.
   * :param words: Writes 16-bit values.
   * :return: The table, as a Buffer.
   */
  static positioning(pairs, index, unit, words) {
    // Group the letters of one side by the exact set of letters they are kerned against.
    const group = (mine, other) => {
      const against = new Map();
      for (const pair of pairs) against.set(pair[mine], (against.get(pair[mine]) || []).concat([pair[other]]));
      const classes = new Map();
      for (const [letter, list] of against) {
        const key = list.sort().join("");
        classes.set(key, (classes.get(key) || []).concat([letter]));
      }
      return [...classes.values()];
    };
    const [first, second] = [group(0, 1), group(1, 0)];
    const values = new Map(pairs.map(([a, b, squares]) => [a + b, squares * unit]));
    const numbers = (classes) => classes.flatMap((list, at) => list.map((letter) => [index.get(letter), at + 1])).sort((a, b) => a[0] - b[0]);
    const definition = (classes) => {
      const list = numbers(classes);
      return Buffer.concat([words(2, list.length), ...list.map(([glyph, at]) => words(glyph, glyph, at))]);
    };
    const grid = [[], ...first].flatMap((left) => [[], ...second].map((right) => (left.length && right.length ? values.get(left[0] + right[0]) || 0 : 0)));
    const covered = numbers(first).map(([glyph]) => glyph);
    const coverage = words(1, covered.length, ...covered);
    const [left, right] = [definition(first), definition(second)];
    const body = 16 + 2 * grid.length;
    const lookup = Buffer.concat([
      words(2, body, 4, 0, body + coverage.length, body + coverage.length + left.length, first.length + 1, second.length + 1),
      words(...grid), coverage, left, right,
    ]);
    const language = words(4, 0, 0, 0xffff, 1, 0); // a script table with one default language using feature 0
    const scripts = Buffer.concat([words(2), Buffer.from("DFLT"), words(14), Buffer.from("latn"), words(14), language]);
    const features = Buffer.concat([words(1), Buffer.from("kern"), words(8), words(0, 1, 0)]);
    const lookups = Buffer.concat([words(1, 4), words(2, 0, 1, 8), lookup]);
    return Buffer.concat([words(1, 0, 10, 10 + scripts.length, 10 + scripts.length + features.length), scripts, features, lookups]);
  }

  /**
   * Put the tables into one file, with their checksums.
   *
   * :param tables: The tables, by tag.
   * :param words: Writes 16-bit values.
   * :param longs: Writes 32-bit values.
   * :param padded: Pads to a multiple of some bytes.
   * :return: The file, as a Buffer.
   */
  static assemble(tables, words, longs, padded) {
    const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1));
    const half = 2 ** Math.floor(Math.log2(tags.length));
    const checksum = (bytes) => {
      const whole = padded(bytes, 4);
      let sum = 0;
      for (let at = 0; at < whole.length; at += 4) sum = (sum + whole.readUInt32BE(at)) >>> 0;
      return sum;
    };
    let at = 12 + 16 * tags.length;
    const directory = [];
    const bodies = [];
    let head = 0;
    for (const tag of tags) {
      if (tag === "head") head = at;
      directory.push(Buffer.concat([Buffer.from(tag.padEnd(4)), longs(checksum(tables[tag]), at, tables[tag].length)]));
      bodies.push(padded(tables[tag], 4));
      at += bodies[bodies.length - 1].length;
    }
    const file = Buffer.concat([longs(0x10000), words(tags.length, 16 * half, Math.log2(half), 16 * (tags.length - half)), ...directory, ...bodies]);
    file.writeUInt32BE((0xb1b0afba - checksum(file)) >>> 0, head + 8);
    return file;
  }

  /**
   * Write the style sheet the member template carries: the font's bytes in a data address.
   *
   * :param font: The font file.
   * :param face: The rows it was built from.
   * :return: The style sheet.
   */
  static styleSheet(font, face) {
    // (the words are true in a member's download too: sites/desk/tests/t28d.test.mjs)
    return `/* ${face.FAMILY}: Guild Street's lettering, built from rows of squares. To change a letter, change
   its row in Guild Street's repository (${face.FILE}.mjs), not this file.
   ${TypeFace.COPYRIGHT}
   Licensed under the SIL Open Font License, Version 1.1: ${face.FILE}-OFL.txt, beside this file.
   The font travels inside the style sheet, so a member site stays plain text files. */
@font-face {
  font-family: "${face.FAMILY}";
  font-weight: 100 900;
  font-display: swap;
  src: url(data:font/ttf;base64,${font.toString("base64")}) format("truetype");
}
`;
  }

  /**
   * Work out every font file the sites carry.
   *
   * :return: A list of {file, content}, for GeneratedFiles.sync().
   */
  static async files() {
    const read = (name) => readFile(path.join(TypeFace.FOLDER, name));
    const to = (folder, name, content) => ({file: path.join(ROOT, folder, "fonts", name), content: content});
    const files = [
      to("sites/desk", "Jersey15-Regular.ttf", await read("Jersey15-Regular.ttf")),
      to("sites/desk", "Jersey15-OFL.txt", await read("Jersey15-OFL.txt")),
    ];
    for (const face of [eleven, seven]) {
      const font = TypeFace.build(face);
      const licence = await read(`${face.FILE}-OFL.txt`);
      for (const site of ["sites/desk", "sites/arbiter"]) {
        files.push(to(site, `${face.FILE}.ttf`, font), to(site, `${face.FILE}-OFL.txt`, licence));
      }
      files.push(to("members/template", `${face.FILE}.css`, TypeFace.styleSheet(font, face)), to("members/template", `${face.FILE}-OFL.txt`, licence));
    }
    return files;
  }
}
