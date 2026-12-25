// "Try it" and "Settle again" pressed while the counting board still moves (QA 12/24, S3): one
// press is one settlement until its sheet is shown. A second press asked Tally House again and
// reset the board under the first ("Cannot read properties of null (reading 'push')").
// The page's own code runs on the stand-in page, with the real server's code in memory; the
// board's own movement is held here, so the test says when it ends.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import "./site_harness.mjs";
import { TryItPage } from "./try_it_page.mjs";

const { TryIt } = await import("../js/landing.js");
const until = TryItPage.until;

/**
 * The try-it section on the stand-in page, its prices read, its board held until told.
 *
 * :return: {tryIt, deals, moves}: the section, a function that counts the settlements asked
 *   for, and the board's movements, each {end, fail}.
 */
async function section() {
  const moves = [];
  const page = await TryItPage.open(TryIt, () => new Promise((resolve, reject) => moves.push({end: resolve, fail: reject})));
  return {tryIt: page.tryIt, moves: moves, deals: () => page.deals().length};
}

test("a press while the board moves asks for nothing more, and the next one after it does", async () => {
  const {tryIt, moves, deals} = await section();
  const held = () => [tryIt.go, tryIt.button].map((button) => button.getAttribute("aria-disabled"));
  const submit = {preventDefault: () => {}};
  const first = tryIt.tryExample();
  await until(() => moves.length === 1);
  assert.equal(deals(), 1);
  assert.deepEqual(held(), ["true", "true"]);
  // both buttons, again and again, while it moves
  await Promise.all([tryIt.tryExample(), tryIt.settle(submit), tryIt.tryExample()]);
  assert.deepEqual([deals(), moves.length], [1, 1]);
  assert.equal(tryIt.result.children.length, 0, "The sheet is shown before the board stands still.");
  moves[0].end();
  await first;
  assert.deepEqual(held(), [null, null]);
  assert.equal(tryIt.result.children.length, 1);
  const second = tryIt.settle(submit);
  await until(() => moves.length === 2);
  assert.equal(deals(), 2);
  moves[1].end();
  await second;
  assert.deepEqual(held(), [null, null]);
});

test("the buttons are free again when a settlement cannot be shown", async () => {
  const {tryIt, moves} = await section();
  const first = tryIt.tryExample();
  await until(() => moves.length === 1);
  moves[0].fail(new Error("The picture failed."));
  await assert.rejects(first, /The picture failed/);
  assert.equal(tryIt.busy, false);
  assert.equal(tryIt.go.getAttribute("aria-disabled"), null);
  // an arbiter that does not answer says so, and lets go as well
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  await tryIt.tryExample();
  assert.equal(tryIt.busy, false);
  assert.notEqual(tryIt.status.textContent, "");
});

test("a limit on trying again names the visitor's own hour, not a program's", () => {
  const said = TryIt.clocked("Too many settlements from this address. Try again after 2026-12-25T06:10:11.843Z.");
  assert.match(said, /^Too many settlements from this address\. Try again after Dec 2[45], \d{1,2}:\d\d\s[AP]M\.$/);
  assert.equal(TryIt.clocked("Nothing was decided."), "Nothing was decided.");
});
