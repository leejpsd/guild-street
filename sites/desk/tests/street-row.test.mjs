// The row of houses over the board (12/23): the first screen's houses, whole, at half their size.
// - each is built by the first screen's own mason (street/world.js) in the first screen's own
//   colours, stands whole in its picture and apart from its neighbours;
// - the files in assets/ are what that code draws now;
// - skin.css gives each house and its picture their own width, so none is stretched off the art
//   pixel;
// - a shop's lit picture differs from its dark one, so the state shows.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { StreetView } from "../../../tools/gen-member.mjs";
import { StreetRow } from "../../../tools/street-row.mjs";
import { MEMBERS } from "../js/directory-data.js";

const SKIN = readFileSync(new URL("../skin.css", import.meta.url), "utf8");
const WORLD = readFileSync(new URL("../board-world.css", import.meta.url), "utf8");
const png = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
const size = (bytes) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

test("each member's house stands whole in its picture, in the colours of their house on the street", async () => {
  const { world, layout, panel } = await StreetView.street();
  const shops = MEMBERS.filter((member) => panel.ON_STREET.includes(member.handle)).map((member) => ({ handle: member.handle, kind: panel.kindOf(member) }));
  const plan = layout.layoutFor("wide", shops);
  const pictures = await StreetRow.pictures(MEMBERS);
  assert.equal(shops.length, 4);
  for (const shop of [...shops, { handle: "tally" }]) {
    const picture = pictures[`cast-${shop.handle}`];
    const solid = (x, y) => picture.get(x, y) >>> 24 === 255;
    const rows = Array.from({ length: picture.h }, (_, y) => Array.from({ length: picture.w }, (_, x) => x).filter((x) => solid(x, y)));
    const inked = rows.flatMap((row, y) => (row.length ? [y] : []));
    // whole: nothing is cut by the wall or by the picture's own edges
    assert.equal(inked.at(-1), picture.h - 1 - StreetRow.FOOT[shop.handle], `${shop.handle} stands clear of the wall`);
    assert.ok(Math.max(...rows.flat()) < picture.house && picture.house % 2 === 0, shop.handle);
    assert.ok(picture.house <= 60, `${shop.handle} fits a phone's plot`);
    // it is its house on the street: the roof's own tiles, and hardly a colour the street's has not
    const large = shop.handle === "tally" ? world.tallyHouse(plan.tally) : world.house(plan.houses.find((entry) => entry.id === shop.handle));
    const theirs = new Set([...large.px].map((c) => c >>> 0));
    const ours = [...picture.px].map((c) => c >>> 0).filter((c) => c >>> 24 === 255);
    assert.ok(ours.filter((c) => theirs.has(c)).length / ours.length > 0.9, `${shop.handle} shares its house's colours`);
  }
});

test("the files in assets/ are what the street's code draws, and lit differs from dark", async () => {
  const files = await StreetRow.files(MEMBERS);
  for (const { file, content } of files) {
    assert.ok(readFileSync(file).equals(content), `${file} is out of date: npm run build`);
  }
  for (const name of ["mina", "tomas", "aiko", "jp", "tally", "lot-yours", "sign"]) {
    assert.ok(!png(`cast-${name}.png`).equals(png(`cast-${name}-lit.png`)), name);
  }
});

test("each picture is shown at its own width and height, in whole art pixels", async () => {
  const pictures = await StreetRow.pictures(MEMBERS);
  const rows = Number(WORLD.match(/--row: (\d+);/)[1]);
  assert.equal(rows, StreetRow.VISIBLE);
  const shown = [...SKIN.matchAll(/^\.cast \[data-(?:handle|house)="([a-z]+)"\] \{ --w: (\d+); --pic: (\d+); --img: url\("assets\/([a-z-]+\.png)"\); \}$/gm)];
  assert.deepEqual(shown.map((entry) => entry[1]), ["mina", "tomas", "aiko", "jp", "arbiter", "sign", "lot", "yours"]);
  for (const [, handle, width, whole, file] of shown) {
    assert.deepEqual(size(png(file)), [Number(whole), rows], handle);
    assert.equal(pictures[file.replace(".png", "")].house, Number(width), handle);
    const lit = file.replace(".png", "-lit.png");
    if (SKIN.includes(lit)) {
      assert.deepEqual(size(png(lit)), [Number(whole), rows], lit);
    }
  }
  assert.deepEqual(size(png("row-street.png")), [StreetRow.PERIOD.street, rows]);
  assert.match(WORLD, new RegExp(`calc\\(${StreetRow.PERIOD.street} \\* var\\(--u\\)\\) calc\\(${rows} \\* var\\(--u\\)\\) repeat-x`));
  // the last house's width, by which the others' plots are worked out
  assert.match(WORLD, new RegExp(`\\.cast \\{ --n: 5; --last: ${pictures["cast-tally"].house}; `));
  assert.match(WORLD, new RegExp(`\\[data-handle="yours"\\]\\) \\{ --last: ${pictures["cast-lot-yours"].house}; \\}`));
  // not the old front views on their sand kerb
  assert.ok(!SKIN.includes("kerb.png") && !WORLD.includes("kerb.png"));
});
