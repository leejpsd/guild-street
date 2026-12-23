// A member's public data is checked in two places: by tools/gen-member.mjs before a site is
// built, and by the arbiter after it fetches member.json from the member's own site. The
// two must agree, so data the generator accepts is data the arbiter can settle with.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { MemberGenerator } from "../../../tools/gen-member.mjs";
import { checkPublicData, isStartsAfter } from "../src/public-data.js";
import { sample } from "./helpers.mjs";

test("the generator and the arbiter apply the same rule to startsAfter", async () => {
  const jp = await sample("jp");
  assert.deepEqual(jp.data.packages[0].startsAfter, ["design"]);
  const cases = [
    [undefined, true],
    [[], true],
    [["design"], true],
    [["design", "copy"], true],
    [["design", "logo", "backend", "copy", "translation", "illustration"], true],
    [["frontend"], false],
    [["design", "design"], false],
    [["painting"], false],
    [[null], false],
    ["design", false],
    [{design: true}, false],
    [["design", "logo", "backend", "copy", "translation", "illustration", "frontend"], false],
  ];
  for (const [startsAfter, good] of cases) {
    const data = structuredClone(jp.data);
    if (startsAfter === undefined) {
      delete data.packages[0].startsAfter;
    } else {
      data.packages[0].startsAfter = startsAfter;
    }
    const label = JSON.stringify(startsAfter);
    assert.equal(isStartsAfter(data.packages[0].startsAfter, "frontend") || startsAfter === undefined, good, label);
    const arbiter = checkPublicData(data);
    const generator = MemberGenerator.validate(data, "jp");
    assert.equal(arbiter.length === 0, good, `${label}: ${arbiter.join(" ")}`);
    assert.equal(generator.length === 0, good, `${label}: ${generator.join(" ")}`);
    if (!good) {
      assert.match(generator.join(" "), /"packages\[0\]\.startsAfter" must list other kinds of work/, label);
    }
  }
  // Each real data file passes both.
  for (const handle of ["mina", "tomas", "aiko", "jp"]) {
    const {data} = await sample(handle);
    assert.deepEqual(checkPublicData(data), [], handle);
    assert.deepEqual(MemberGenerator.validate(data, handle), [], handle);
  }
});
