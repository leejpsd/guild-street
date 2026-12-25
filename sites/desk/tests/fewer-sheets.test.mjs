// Fewer sheets on the board (p41). What these check:
// - "What left this browser" is one line while folded: no parchment, no count of nothing, and the
//   whole of it when opened;
// - "Add a member by address" has no sheet of its own;
// - a phone's bar in a recorded run says in one line what is recorded and what is live, and still
//   gives a screen reader the whole sentence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DeskHarness, SettleStep } from "./site_harness.mjs";

const { RecordedRun } = await import("../js/recorded-run.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../board-world.css").replace(/\/\*[\s\S]*?\*\//g, "");
const GRID = read("../js/board-grid.js");

test("what left this browser is one line until it is opened, and leaves out counts of nothing", () => {
  DeskHarness.clearBoard();
  SettleStep.step.render();
  const facts = document.getElementById("activity-facts").children;
  assert.deepEqual(facts.slice(0, 3).map((item) => [item.textContent, item.className]), [["0 sentences to members' agents", "is-open-only"], ["0 reads of members' sites", "is-open-only"], ["0 requests to Tally House", "is-open-only"]]);
  assert.match(CSS, /#desk \.activity:not\(\[open\]\) \{ padding: 0; border: 0; background: none; \}/);
  assert.match(CSS, /#desk \.activity:not\(\[open\]\) \.facts li\.is-open-only, #desk \.activity:not\(\[open\]\) \.toggle \{ display: none; \}/);
  assert.match(GRID, /\.send-strip, \.activity\[open\], \.packages-note/, "a sheet is painted under the folded line");
});

test("adding a member by address lies on the oak, without a sheet of its own", () => {
  assert.doesNotMatch(GRID, /#add-member,/);
  assert.doesNotMatch(CSS, /#desk #add-member[^{]*\{[^}]*border-image/);
});

test("a phone's bar says in one line what is recorded and what is live", () => {
  const recording = JSON.parse(read("../recordings/scene-one.json"));
  const short = RecordedRun.shortText(recording);
  assert.match(short, /^AI recorded [A-Z][a-z]{2} \d{1,2}; sites checked live\.$/);
  assert.ok(short.length <= 40, `${short.length} characters do not fit one line at 360 px`);
  assert.match(read("../index.html"), /<p id="replay-short" class="replay-short" aria-hidden="true"><\/p>/);
  // the whole sentence is out of sight there, not gone
  assert.match(CSS, /#desk #replay:not\(\.is-done\) \.replay-what \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\); white-space: nowrap; \}/);
});
