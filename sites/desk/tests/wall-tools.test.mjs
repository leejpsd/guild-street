// The wall beside the board (design/quest-board/p3-video-path/wall): the lantern and the tools
// that hang under the guildmaster's plank. What these check:
// - js/board-grid.js WallTools hangs only what fits under the plank and across it, and nothing
//   beside an open conversation;
// - the pictures are the size the style sheet lays them on, one art pixel to one pixel, and the
//   place the plank is held is the style sheet's own;
// - the block adds no words, no motion and nothing to the one-column layout.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WallTools } from "../js/board-grid.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../board-world.css");
const BLOCK = /\/\* =+ p3 wall: BEGIN[\s\S]*?p3 wall: END \*\//.exec(CSS)[0].replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The size of a PNG, from its header.
 */
const size = (name) => {
  const png = readFileSync(new URL(`../assets/qb/${name}`, import.meta.url));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

test("the wall hangs only what there is room for under the guildmaster's plank", () => {
  // the room and the plank's width in art pixels, as measured in a recorded run
  assert.equal(WallTools.hang(330, 179), "full", "1440 x 900");
  assert.equal(WallTools.hang(245, 149), "full", "1536 x 864 at 125%");
  assert.equal(WallTools.hang(264, 179), "full", "1366 x 768");
  assert.equal(WallTools.hang(147, 149), "short", "1536 x 864 at 125%, the live counter folded");
  assert.equal(WallTools.hang(80, 179), "lamp", "a low window");
  assert.equal(WallTools.hang(8, 179), "", "the conversation open");
  assert.equal(WallTools.hang(300, 105), "lamp", "a plank narrower than the shelves");
  assert.equal(WallTools.hang(320, 70), "", "a plank too narrow for the lantern");
});

test("the wall's pictures are the size they are laid on, and the plank is held where the page holds it", () => {
  for (const name of ["gm-rack.png", "gm-rack-short.png", "gm-lamp.png"]) {
    assert.deepEqual(size(name), [216, 246], name);
    assert.ok(BLOCK.includes(`assets/qb/${name}`), `${name} is not used`);
  }
  assert.match(BLOCK, /background: url\("assets\/qb\/gm-rack\.png"\) 0 0 \/ calc\(216 \* var\(--u\)\) calc\(246 \* var\(--u\)\) no-repeat;/);
  // the box is as wide as the picture, or ends at the window's edge: it never makes the page wider
  assert.match(BLOCK, /width: min\(calc\(216 \* var\(--u\)\), calc\(var\(--qb-c2\) - var\(--rack-x\) \+ var\(--qb-r, 0px\)\)\);\s*height: calc\(246 \* var\(--u\)\);/);
  for (const name of ["stone-dusk.png", "stone-dusk-band.png", "stone-dusk-low.png"]) {
    assert.deepEqual(size(name), size("stone.png"), name);
  }
  assert.match(read("../skin.css"), new RegExp(`#assistant \\{[^}]*position: sticky; top: ${WallTools.TOP}px;`));
  assert.ok(BLOCK.includes(`top: calc(${WallTools.TOP}px + var(--qb-hold, 0px) + var(--rack-y))`));
});

test("the wall adds no words, no motion, and nothing to the one-column layout", () => {
  for (const [, words] of BLOCK.matchAll(/content:\s*([^;]+);/g)) {
    assert.equal(words, '""');
  }
  assert.doesNotMatch(BLOCK, /animation|transition|transform/);
  const wide = BLOCK.indexOf("@media (min-width: 1100px) {");
  assert.ok(wide >= 0 && wide < BLOCK.indexOf("body[data-view"), "a rule outside the two-column layout");
});
