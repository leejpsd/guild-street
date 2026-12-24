// Checks the street's phase 2 and 3 (design/quest-board/p2street/README.md): the signs hang on the
// houses (a shop's from an iron bracket on a corner post, Tally House's name cut in its frieze, the
// lot's on a stake), and the board is the guild's quest board, full of paper, with three notes that
// have words: the recorded run's request (a button that puts it in the field), how it works, and
// Tally House. The picture itself needs a browser (design/quest-board/p2street/shoot.mjs,
// qa/pixel-scale/measure-p2.mjs); these check the layouts, the sprites' geometry and the markup.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import test from "node:test";
import { layoutFor } from "../street/layout.js";
import { projector, house, tallyHouse, questBoard, wallBracket, lotStake } from "../street/world.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";
import { spell, letterCells, HANDS } from "../street/letters.js";

const SHOPS = StreetPanel.shops(MEMBERS);
const HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");
const STREET = HTML.slice(HTML.indexOf('<section id="street"'), HTML.indexOf('<header class="site-header">'));
const CSS = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
const JS = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
const PANEL_JS = await readFile(new URL("../js/street-panel.js", import.meta.url), "utf8");

// The box around a sprite's drawn pixels, placed with its anchor at screen (sx, sy).
function drawn(spr, sx, sy) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let y = 0; y < spr.h; y++) for (let x = 0; x < spr.w; x++) if (spr.px[y * spr.w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const ox = Math.round(sx - spr.ax), oy = Math.round(sy - spr.ay);
  return [ox + x0, oy + y0, ox + x1 + 1, oy + y1 + 1];
}
const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

test("the example note on the board is the recorded run's request, a button for the panel", async () => {
  const recording = JSON.parse(await readFile(new URL("../recordings/scene-one.json", import.meta.url), "utf8"));
  // p2street2: the note shows the request by a short name (eight words at most); the whole request,
  // the one the recorded run replays, is what pressing it puts in the panel's field
  const note = /<button class="note note-example" id="note-example" type="button" aria-controls="pin" data-request="([^"]+)">([^<]+)<\/button>/.exec(STREET);
  assert.ok(note, "no example note on the board");
  assert.equal(note[1], recording.request, "the note does not carry the request the recorded run replays");
  assert.equal(note[2], "Example: a Japanese landing page");
  assert.ok(note[2].split(/\s+/).length <= 8);
  // after the visitor's sheet and before "Ask the guildmaster", so Tab reaches the sheet first
  assert.ok(STREET.indexOf('id="note-example"') > STREET.indexOf('id="pinboard"'));
  assert.ok(STREET.indexOf('id="note-example"') < STREET.indexOf('id="ask-gm"'));
  // pressed: the panel opens with the request in the field, as "Use an example" does, and Close
  // gives focus back to the note
  assert.match(JS, /notes\.example\?\.addEventListener\('click', \(\) => \{[^}]*panel\.open\(notes\.example\);\s*panel\.useExample\(\);/);
  // no pretend words anywhere on the board: the two other notes say real things, in a few words,
  // from the first visit (12/24): nothing in the page's code hides them or waits for a first job
  assert.ok(STREET.includes('<p class="note note-how" id="note-how">Each shop’s own site answers.</p>'));
  assert.ok(STREET.includes('<p class="note note-tally" id="note-tally">Tally House splits the difference.</p>'));
  assert.doesNotMatch(PANEL_JS, /note-how|note-tally|localStorage/);
  assert.doesNotMatch(STREET, /wanted|bounty|reward|gold/i);
});

test("the quest board: the visitor's sheet and the notes lie on the planks, no note over another's words", () => {
  for (const mode of ["wide", "tall"]) {
    const spec = layoutFor(mode, SHOPS).board.spec;
    const [iw, ih] = spec.inner;
    const inside = ([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= iw && y + h <= ih;
    assert.ok(inside(spec.front), `${mode}: the visitor's sheet is off the planks`);
    const notes = Object.entries(spec.notes);
    assert.deepEqual(notes.map(([name]) => name).sort(), ["example", "how", "tally"]);
    for (const [name, r] of notes) {
      assert.ok(inside(r), `${mode}: the ${name} note is off the planks`);
      // the visitor's sheet (HTML, in front) covers no note; notes overlap by no more than their
      // padding (3 art pixels), so no words are under another sheet
      const f = spec.front, rect = (q) => [q[0], q[1], q[0] + q[2], q[1] + q[3]];
      assert.ok(!hits(rect(f), rect(r)), `${mode}: the visitor's sheet covers the ${name} note`);
      for (const [other, q] of notes) {
        if (other === name) continue;
        const a = rect(r), b = rect(q), dx = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), dy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
        assert.ok(dx <= 3 || dy <= 3, `${mode}: the ${name} and ${other} notes overlap`);
      }
    }
    const s = questBoard(spec);
    assert.deepEqual([s.paper.w, s.paper.h], [spec.front[2], spec.front[3]]);
    for (const [name, r] of notes) assert.deepEqual([s.notes[name].w, s.notes[name].h], [r[2], r[3]]);
    // the planks under the visitor's sheet are bare: the board is whole when the sheet is taken off
    assert.ok(s.beam.y > s.paper.y + s.paper.h && s.beam.ground > s.beam.y);
  }
});

test("every shop's sign hangs from its own house, clear of the other houses and signs", () => {
  // the boards' sizes in art pixels, with the longest address ("tomas.guildstreet.site"). p2street2:
  // the words are pixel letters, so a board is the same number of art pixels on every screen of a
  // kind: its frame and padding (1 + 2 and 3 + 1 across, 1 + 2 and 2 + 1 down), the emblem row (12
  // high) and the brass plate (the address and 10 across; 12 high in the light hand on a wide
  // screen, 13 in the sign writer's on a phone), two apart
  const plate = (hand) => spell("tomas.guildstreet.site", hand).w + 10;
  const SIZE = { wide: [1 + 2 + plate("plate") + 3 + 1, 1 + 2 + 12 + 2 + 12 + 2 + 1], tall: [1 + 2 + plate("sign") + 3 + 1, 1 + 2 + 12 + 2 + 13 + 2 + 1] };
  assert.deepEqual(SIZE, { wide: [97, 32], tall: [133, 33] });
  for (const mode of ["wide", "tall"]) {
    const L = layoutFor(mode, SHOPS), { P } = projector(0, 0), [SW, SH] = SIZE[mode];
    const boxes = [];
    for (const h of L.houses) {
      const sg = L.signs.find((entry) => entry.handle === h.id);
      assert.ok(sg && (sg.corner === "L" || sg.corner === "R"), `${mode}: ${h.id} has no corner to hang a sign from`);
      assert.equal(sg.x, undefined, `${mode}: ${h.id}'s sign stands on its own post`);
      const [hx, hy] = P(h.x, h.y);
      boxes.push([h.id, drawn(house(h), hx, hy)]);
      const [cx, cy] = sg.corner === "L" ? P(h.x, h.y + h.d) : P(h.x + h.w, h.y);
      // 12/16 (design/quest-board/p2houses): the arm is on the corner post, under the roof of a
      // one-storey shop, at the floor of a two-storey one (its house's signZ), never above the eave
      assert.ok(Number.isInteger(h.signZ) && h.signZ + 4 < h.H, `${mode}: ${h.id}'s sign is not under its roof`);
      const spr = wallBracket(SW, sg.corner === "L" ? -1 : 1, h.signZ);
      const bx = Math.round(cx - spr.ax) + spr.board.x, by = Math.round(cy - spr.ay) + spr.board.y;
      assert.equal(spr.board.w, SW);
      // the board hangs four art pixels under the arm
      assert.equal(by, Math.round(cy) - h.signZ + 4);
      boxes.push([`sign:${h.id}`, [bx, by, bx + SW, by + SH]]);
    }
    { const t = L.tally, [sx, sy] = P(t.x, t.y); boxes.push(["tally", drawn(tallyHouse(t), sx, sy)]); }
    for (const [name, a] of boxes) {
      if (!name.startsWith("sign:")) continue;
      for (const [other, b] of boxes) {
        if (other === name || other === name.slice(5)) continue;
        assert.ok(!hits(a, b), `${mode}: ${name}'s board covers ${other}`);
      }
    }
    // Tally House's name is cut in its frieze; the lot's board is nailed to a stake in the lot
    assert.deepEqual(L.signs.find((entry) => entry.handle === "arbiter"), { handle: "arbiter" });
    const lot = L.signs.find((entry) => entry.handle === "lot");
    assert.ok(Number.isFinite(lot.x) && Number.isFinite(lot.y));
    const f = tallyHouse(L.tally).frieze;
    assert.ok(f.len >= 50 && f.h >= 9, `${mode}: the frieze is too small for the name`);
    assert.ok(lotStake(60, 12).board.w === 60);
  }
});

test("each shop's sign carries the picture of its trade, drawn for it", async () => {
  const kinds = { studio: "compass", build: "mallet", words: "quill", workshop: "key" };
  assert.ok(JS.includes("const EMBLEM = { studio: 'compass', build: 'mallet', words: 'quill', workshop: 'key' };"));
  for (const shop of SHOPS) {
    const name = kinds[shop.kind];
    assert.ok(name, `no picture for ${shop.handle}'s kind of work`);
    await access(new URL(`../assets/emblem-${name}.png`, import.meta.url));
    assert.ok(CSS.includes(`#street .emblem[data-emblem="${name}"] { background-image: url("../assets/emblem-${name}.png"); }`));
  }
  // the address is on the sign, a brass plate; the trade is read out between the name and the address
  assert.ok(JS.includes("plank.append(pic, span('who', entry.who), span('dom', entry.dom));"));
  assert.ok(JS.includes("plank.setAttribute('aria-label', ROLE[entry.handle] ? `${entry.who}, ${ROLE[entry.handle]}, ${entry.dom}` : `${entry.who}, ${entry.dom}`);"));
});

test("every pixel the same size: nothing on the street turns or scales; motion steps in whole art pixels", () => {
  // the paper's hover and the panel's opening used to tilt and scale the paper
  assert.doesNotMatch(CSS, /rotate\(|scale\(/, "street.css turns or scales something");
  assert.doesNotMatch(JS, /rotate\(|scale\(\$|scaleY\(/, "street.js turns or scales something");
  assert.match(JS, /easing: `steps\(\$\{Math\.max\(1, n\)\}, end\)`/);
  // p2street2: what moves on the board moves in whole art pixels, in steps: "Pin it" lifts an art
  // pixel; the nail's four frames; the marked line's two
  assert.ok(CSS.includes("#street .pin-it:hover { transform: translateY(calc(var(--px) * -1)); }"));
  assert.ok(CSS.includes("#street .pinboard.is-pinning { animation: sheet-press .28s steps(1, end) both; }"));
  assert.ok(CSS.includes("#street .pinboard.is-pinning .nail { animation: nail-in .28s steps(1, end) both; }"));
  assert.ok(CSS.includes("#street [data-flag=\"on\"] { animation: line-flag 1.6s steps(1, end) both; }"));
  for (const frames of CSS.match(/@keyframes (sheet-press|nail-in|nail-shaft|line-flag) \{[\s\S]*?\n\}/g)) {
    assert.doesNotMatch(frames, /translateY\((?!var\(--px\)|calc\(var\(--px\) \* -?\d+\))/, "a frame moves by something other than whole art pixels");
  }
  // Tally House's name is cut in pixels along its frieze (street.js letterFrieze()); the slanted type
  // is only for a name the hands lack
  assert.ok(JS.includes("if (b.slant) letterFrieze(el, b);"));
  assert.ok(CSS.includes("#street .plank.frieze.is-slanted {"));
  assert.ok(Math.abs(Math.tan((26.565 * Math.PI) / 180) - 0.5) < 1e-4);
});

test("the signs' words are pixel letters: both hands carry every letter the street's words need", () => {
  // names, the production and local addresses, Tally House, the lot, a built shop's line
  const words = { sign: ["Mina", "Tomás", "Aiko", "Eddy", "Open a shop", "Tally House"], plate: ["Tally House", "only in this browser"] };
  for (const m of MEMBERS) {
    words.sign.push(new URL(m.siteUrl).host);
    words.plate.push(new URL(m.siteUrl).host);
  }
  for (const host of ["mina.guildstreet.site", "tomas.guildstreet.site", "aiko.guildstreet.site", "jp.guildstreet.site", "localhost:8081", "[::1]:8083", "localhost:8084", "[::1]:8085"]) {
    words.sign.push(host);
    words.plate.push(host);
  }
  for (const [hand, list] of Object.entries(words)) for (const w of list) assert.ok(spell(w, hand), `the ${hand} hand lacks a letter of "${w}"`);
  // every glyph keeps to its hand's rows, and is as wide as its widest row
  for (const [name, hand] of Object.entries(HANDS)) {
    for (const [ch, src] of Object.entries(hand.glyphs)) {
      const [top, body] = src.split(":");
      const rows = body.split("/");
      assert.ok(Number(top) + rows.length <= hand.rows, `${name} "${ch}" runs below its rows`);
      assert.ok(rows.every((r) => /^[.#]+$/.test(r)), `${name} "${ch}" has a stray mark`);
    }
  }
  // the longest production address fits a board that hangs clear of the houses (the test above)
  assert.equal(spell("tomas.guildstreet.site", "plate").w, 80);
  // a word the hands lack is left as type, never drawn with a gap
  assert.equal(spell("Noor 名", "sign"), null);
  // the letters' pixels: an oak name's undercoat is one down and right; a frieze's letters step
  // down the stone a whole letter at a time, each upright
  const oak = letterCells("Mina", "sign", "oak");
  assert.deepEqual([oak.w, oak.h], [23, 10]);
  const frieze = letterCells("Tally House", "plate", "stone", 0.5, 7);
  assert.ok(frieze.h > 9);
  const sh = spell("Tally House", "plate"), ink = frieze.cells.slice(-sh.on.length);
  const drops = new Map();
  sh.on.forEach(([x, y, g], i) => {
    assert.equal(ink[i][0], x);
    if (!drops.has(g)) drops.set(g, new Set());
    drops.get(g).add(ink[i][1] - y);
  });
  for (const set of drops.values()) assert.equal(set.size, 1, "a frieze letter is sheared");
  assert.ok(Math.max(...[...drops.values()].map((d) => [...d][0])) > Math.min(...[...drops.values()].map((d) => [...d][0])), "the letters do not step down the stone");
});

test("the quest board is lit by its lantern in whole steps, and has a second lantern frame and a lifting corner", () => {
  for (const mode of ["wide", "tall"]) {
    const spec = layoutFor(mode, SHOPS).board.spec, s = questBoard(spec);
    // the lantern's second frame: the glass, a step dimmer, inside the lantern
    assert.ok(s.lantern.length >= 20);
    const ys = s.lantern.map(([, y]) => y), xs = s.lantern.map(([x]) => x);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 6 && Math.max(...ys) - Math.min(...ys) <= 7);
    // one old sheet's corner lifts a pixel: a fold one pixel bigger than the drawn one
    assert.ok(Array.isArray(s.flap) && s.flap.length >= 10, `${mode}: no lifting corner`);
    // the pool of light: round the lantern (at the board's left end) the wood is the street's warm
    // KRAFT, in whole steps; the board's wood beyond it is not
    const kraft = new Set(["#7a5126", "#9a6a34", "#b98745", "#d0a35c", "#e2bd7a"].map((h) => { const n = parseInt(h.slice(1), 16); return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >>> 16)) >>> 0; }));
    let warm = 0;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w / 4; x++) if (kraft.has(s.px[y * s.w + x])) warm++;
    assert.ok(warm > 150, `${mode}: no pool of light round the lantern`);
    // and the board keeps to a palette of 64 colours (the pixel-art checker's cap)
    assert.ok(new Set(s.px.filter(Boolean)).size <= 64, `${mode}: the board has more than 64 colours`);
    // scraps and the tally stick fill the board: more paper than the three notes and the sheet
    assert.ok((spec.scraps || []).length >= 3 && spec.stick, `${mode}: the board is not full`);
  }
});
