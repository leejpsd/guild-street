/**
 * p42: a house wakes when the pointer or the keyboard's focus is at it (street/world.js wakeOf(),
 * street/street.js "a house wakes"). Each of the five changes in its own pixels and nowhere else,
 * and whatever stands in front of a house stays in front of it.
 *
 * Run: node --test tests/house-wakes.test.mjs
 */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";

import {StreetPanel} from "../js/street-panel.js";
import {MEMBERS} from "../js/directory-data.js";
import {person} from "../street/folk.js";
import {layoutFor} from "../street/layout.js";
import {paintMarket, wakeOf} from "../street/world.js";

const js = await readFile(new URL("../street/street.js", import.meta.url), "utf8");

for (const [mode, W, H, cam] of [["wide", 720, 450, [360, 60]], ["tall", 294, 1004, [150, 60]]]) {
  test(`${mode}: every shop and Tally House wake, in their own pixels`, () => {
    const {info} = paintMarket(layoutFor(mode, StreetPanel.shops(MEMBERS)), W, H, cam, {}, {skyH: 60, noTrees: []});
    const ids = Object.keys(info.houses);
    assert.deepEqual([...ids].sort(), ["aiko", "arbiter", "jp", "mina", "tomas"]);
    for (const id of ids) {
      const i = info.occluders.findIndex((o) => o.house === id), rest = info.occluders[i];
      const counts = [1, 2].map((stage) => {
        const w = wakeOf(info, id, stage, person);
        assert.ok(w, `${id} has nothing to show at stage ${stage}`);
        assert.deepEqual([w.x, w.y, w.buf.w, w.buf.h], [rest.x, rest.y, rest.w, rest.h]);
        let n = 0;
        w.buf.px.forEach((c, k) => {
          if (!c) return;
          n += 1;
          assert.notEqual(c, rest.buf.px[k], `${id}: a pixel that does not change is not redrawn`);
          const x = rest.x + (k % rest.w), y = rest.y + Math.floor(k / rest.w);
          assert.ok(!info.occluders.slice(i + 1).some((o) => o.buf.get(x - o.x, y - o.y)), `${id}: drawn over what stands in front of it`);
        });
        return n;
      });
      assert.ok(counts[0] > 60, `${id} is ajar: ${counts[0]} pixels`);
      assert.ok(counts[1] >= counts[0] - 40, `${id} is awake: ${counts[1]} pixels`);
    }
  });
}

test("the pointer and the keyboard wake a house alike, and reduced motion gets the still state", () => {
  assert.match(js, /it\.addEventListener\('pointerenter', \(\) => \{ el\.classList\.add\('hover'\); wake\(id, by\); reach\(it\); \}\)/);
  assert.match(js, /plank\.addEventListener\('focus', \(\) => \{ if \(plank\.matches\(':focus-visible'\)\) \{ wake\(id, 'focus'\); reach\(plank\); \} \}\)/);
  assert.match(js, /if \(a\.by\.size\) return still\(\) \|\| now - a\.at > AJAR \? 2 : 1;/);
});
