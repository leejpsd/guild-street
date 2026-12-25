// The column beside the board (p41). What these check:
// - in a recorded run the guildmaster's plank is as narrow as his shelf of tools, which still hangs
//   whole there, and the board has the rest; "Use your own AI" gives the chat its width again;
// - there the visitor's request hangs on that plank, held beside every step (p50); it goes back to
//   the board to be edited, with the chat, and where the plank would be longer than the window;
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

/**
 * The parts WallTools.hangRequest() reads, as plain objects in one page.
 *
 * :param parts: What differs: classes of the plank or the request, whether the board has started, how
 *     long the plank's content is.
 * :return: The parts, with the page's body style.
 */
function wall({plankClass = "is-recorded", requestClass = "", started = true, content = 320} = {}) {
  const box = (top, height) => ({top, height, bottom: top + height, width: 278});
  const node = (name, rect) => ({classList: {contains: (one) => name.split(" ").includes(one)}, getBoundingClientRect: () => rect});
  const plank = {...node(plankClass, box(16, 320)), scrollHeight: content, clientHeight: 320};
  const notes = node("", box(62, 32));
  const nodes = {"#request": node(requestClass, box(300, 202)), "#request-summary": node("", box(300, 201)), "#data-notes": notes};
  const style = {set: {}, setProperty(name, value) { this.set[name] = value; }, removeProperty(name) { delete this.set[name]; }};
  const desk = {dataset: {}, hasAttribute: () => started};
  return {plank, notes, desk, style, document: {querySelector: (selector) => nodes[selector] ?? null, body: {style}}};
}

/**
 * Whether the request hangs on the plank, and where, for a page of wall()'s parts.
 */
function hung(parts, two = true) {
  const {plank, desk, style, document} = wall(parts);
  const before = globalThis.document;
  globalThis.document = document;
  desk.dataset.hung = "";
  WallTools.hangRequest(desk, plank, two, 2);
  globalThis.document = before;
  return "hung" in desk.dataset ? style.set : null;
}

test("in a recorded run the request hangs on the guildmaster's plank, under the notes, at whole art pixels", () => {
  // the notes end 78 px under the plank's top, and the nails stand in three art pixels of air
  assert.deepEqual(hung(), {"--qb-note": "202px", "--qb-note-y": "84px"});
  assert.equal(hung({}, false), null, "one column: the request is on the board");
  assert.equal(hung({plankClass: ""}), null, "the chat is on: its paper has the plank");
  assert.equal(hung({requestClass: "request-panel is-editing"}), null, "it is being edited");
  assert.equal(hung({started: false}), null, "nothing is on the board yet");
  assert.equal(hung({content: 380}), null, "the plank would be longer than the window");
});

test("the paper on the plank holds as the plank does, and nothing on it moves the page", () => {
  assert.match(CSS, /@media \(min-width: 1100px\) \{\s*body\[data-view\] #desk\[data-hung\] > \.assistant > \.data-notes \{ margin-bottom: calc\(var\(--qb-note\)/);
  assert.match(CSS, /#desk\[data-hung\] > #request:not\(\.is-editing\) \{[^}]*position: sticky;\s*top: calc\(16px \+ var\(--qb-hold, 0px\) \+ var\(--qb-note-y\)\);/);
  assert.match(CSS, /#desk\[data-hung\] :is\(#data-notes > summary, #request-edit\) \{ scroll-margin: calc\(-1 \* var\(--replay-band/);
  // the houses come and go over the window's top, and the paper slides with the plank it hangs on
  assert.match(read("../js/street-strip.js"), /return \["#replay", "#request", "#assistant"\]/);
  // while the browser is telling of changed sizes the paper is only put in its place
  assert.match(read("../js/board-grid.js"), /new ResizeObserver\(\(\) => \{\s*WallTools\.measure\(false\);\s*requestAnimationFrame\(\(\) => WallTools\.measure\(\)\);/);
});

test("the guildmaster is asked for two short sentences and no table, and a table still fits the column", () => {
  const network = JSON.parse(read("../guild_desk.network.json"));
  const rules = network.commondefs.replacement_strings.cruse_rules;
  assert.match(rules, /Reply in at most two short sentences beside the board's summary, with no table or list/);
  assert.doesNotMatch(rules, /^- table:/m, "a table's shape is still offered");
  assert.match(CSS, /#desk #agent-app \.ns-msg tr \{ display: flex; flex-wrap: wrap;/);
  assert.match(CSS, /#desk #agent-app \.ns-msg :is\(th, td\) \{[^}]*overflow-wrap: anywhere;/);
});
