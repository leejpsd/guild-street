// The column beside the board (p41). What these check:
// - in a recorded run the guildmaster's plank is as narrow as his shelf of tools, which still hangs
//   whole there, and the board has the rest; "Use your own AI" gives the chat its width again;
// - live, he is asked for two short sentences and no table, and one he still writes is laid out to
//   fit the column.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App } from "./site_harness.mjs";
import { BoardGrid, WallTools } from "../js/board-grid.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../board-world.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("a recorded run's plank is as wide as the shelf under it, and the bills take the room", () => {
  assert.equal(WallTools.hang(200, BoardGrid.COUNTER_QUIET), "full", "the shelf the tools leave at the deal");
  const shelf = Number(/var\(--qb-c2\) - (\d+) \* var\(--u\)\) \/ 2/.exec(CSS)[1]);
  assert.ok(BoardGrid.COUNTER_QUIET >= shelf, "the shelf would stand out past the plank it hangs from");
  assert.ok(BoardGrid.COUNTER_QUIET * 2 < BoardGrid.COUNTER);
  // the board's row at 1440 x 900, with the chat and without
  assert.deepEqual([BoardGrid.bill(468, 2), BoardGrid.bill(508, 2, 128)], [110, 121]);
});

test("folding and opening the chat has the columns measured again", () => {
  assert.match(read("../js/recorded-run.js"), /setClass\(assistant, "is-recorded", true\);\n\s*App\.layOut\(\);/);
  assert.match(read("../js/front-door.js"), /setClass\(assistant, "is-recorded", false\);\n\s*App\.layOut\(\);/);
  assert.match(read("../js/board-grid.js"), /const quiet = two && \$\("#assistant\.is-recorded"\) !== null;/);
  const sent = [];
  const before = globalThis.window;
  globalThis.window = {dispatchEvent: (event) => sent.push(event.type)};
  App.layOut();
  globalThis.window = before;
  assert.deepEqual(sent, ["boardgrid"]);
});

test("the guildmaster is asked for two short sentences and no table, and a table still fits the column", () => {
  const network = JSON.parse(read("../guild_desk.network.json"));
  const rules = network.commondefs.replacement_strings.cruse_rules;
  assert.match(rules, /Reply in at most two short sentences beside the board's summary, with no table or list/);
  assert.doesNotMatch(rules, /^- table:/m, "a table's shape is still offered");
  assert.match(CSS, /#desk #agent-app \.ns-msg tr \{ display: flex; flex-wrap: wrap;/);
  assert.match(CSS, /#desk #agent-app \.ns-msg :is\(th, td\) \{[^}]*overflow-wrap: anywhere;/);
});
