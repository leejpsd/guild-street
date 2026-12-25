// Checks the first screen on the desk (D2, design/v2/first): the street's markup, its signs,
// and the visitor's one sheet on the board (p42): unfolding, folding, focus, Esc, the example, the
// empty-field hint, "Pin it", and the line for the run it starts.
// The picture and its motion (street/street.js) need a browser; their end states are the
// sheet's, which these tests drive with no motion hooks, as under reduced motion.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AssistantMount, DeskHarness, PAGE_HTML, StubElement } from "./site_harness.mjs";
import { StreetPanel } from "../js/street-panel.js";
import { ModelAccess } from "../js/model-access.js";
import { MEMBERS } from "../js/directory-data.js";
import { ARBITER_URL } from "../js/arbiter-config.js";

const EXAMPLE = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";
const started = [];
const ownAi = [];
const panel = new StreetPanel({
  example: EXAMPLE,
  hooks: {
    start: (text, mode) => started.push([text, mode]),
    ownAi: () => ownAi.push(true),
  },
});
const $ = (selector) => document.querySelector(selector);

/**
 * Forget where focus was, so a test sees only the next move.
 */
function clearFocus() {
  for (const id of ["pinboard", "sheet-job", "note-example", "example", "pin-it"]) {
    $(`#${id}`).focused = false;
  }
}

/**
 * The street's markup: the visitor's sheet a form on the board (p2street2), the only one (p42),
 * the title (no line under it since 12/16, and the page's one h1), and the foot's sample notice.
 * One question, one field and one "Pin it". No page outside the site
 * is loaded.
 */
function testMarkup() {
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.ok(street.includes('<h1 class="title">Guild Street</h1>'));
  assert.equal(PAGE_HTML.match(/<h1\b/g).length, 1, "the page has more than one h1");
  // 12/16: "A street, not a mall." stays in the meta description and the foot. p20: the sky says, under
  // the name, who the street is for
  assert.ok(!street.includes('A street, not a mall.'), 'the old line under the title is back');
  assert.ok(street.includes('<p class="line">Find freelancers whose own websites say yes, no and how much.</p>'));
  // p2street2: the sheet is the form: its question labels its field, "Pin it" sends it, the line under
  // the field says why it is locked when no AI model is on.
  assert.ok(street.includes('<form method="dialog" class="pinboard" id="pinboard" tabindex="-1" novalidate>'));
  assert.ok(street.includes('<label class="q" id="sheet-q" for="sheet-job">What needs doing?</label>'));
  assert.ok(street.includes('<textarea class="sheet-job" id="sheet-job" rows="2" maxlength="500" spellcheck="true" autocomplete="off" aria-describedby="sheet-note"></textarea>'));
  assert.ok(street.includes('<p class="sheet-note" id="sheet-note" hidden></p>'));
  assert.ok(street.includes('<button class="pin-it" id="pin-it" type="submit">Pin it</button>'));
  assert.ok(street.includes('<p class="visually-hidden" id="sheet-status" role="status"></p>'));
  // p42: one note, one question. The panel that dropped from the top asked it again beside the sheet.
  assert.equal(street.match(/What needs doing\?<\/label>/g).length, 1, "the question is asked twice");
  assert.equal(street.match(/<textarea\b/g).length, 1);
  assert.equal(street.match(/>Pin it<\/button>/g).length, 1, "there are two buttons to pin it with");
  assert.ok(!street.includes('Find a team'), 'the action has two names');
  assert.doesNotMatch(street, /id="(?:pin|job|go|run|say)"/);
  assert.ok(street.includes('<button class="example" id="example" type="button" hidden>Use an example</button>'));
  // the line under the field, then the foot with the two buttons
  const order = ['id="sheet-job"', 'id="sheet-note"', 'id="example"', 'id="pin-it"'].map((id) => street.indexOf(id));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // The guildmaster and the building are pointer targets only: the board and the signs are
  // the keyboard's way in.
  assert.ok(street.includes('<div class="gm-hit" id="gm-hit" aria-hidden="true"></div>'));
  assert.ok(street.includes('<a class="tally-hit" id="tally-hit" tabindex="-1" aria-hidden="true"></a>'));
  // The view shows before the modules run, and the board still shows without scripts. T28:
  // #shop is the third view, "Open a shop" (tests/shop.test.mjs).
  assert.ok(PAGE_HTML.includes('<script src="js/early-press.js"></script>'));
  assert.ok(PAGE_HTML.includes('<script type="module" src="js/front-door.js"></script>'));
  assert.ok(PAGE_HTML.includes('<link rel="stylesheet" href="street/street.css">'));
  // The board's "Guild Street" goes back to the street (js/front-door.js keeps the board).
  assert.ok(PAGE_HTML.includes('<a class="brand" href="./">Guild Street</a>'));
}

/**
 * The street's stylesheet keeps to the street and shows one view at a time; its fonts and
 * pictures are this site's own files.
 */
async function testStylesheet() {
  const css = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
  // The board hides only on the street view, so without scripts (no data-view) the board
  // shows and the street does not.
  assert.ok(css.includes('body[data-view="street"] > main#desk'));
  assert.ok(css.includes('body:not([data-view="street"]) > #street { display: none; }'));
  assert.doesNotMatch(css, /body:not\(\[data-view="board"\]\)/);
  assert.doesNotMatch(css, /:root\s*\{/, "street.css sets variables on the page's root.");
  assert.doesNotMatch(css, /url\(["']?(?:https?:)?\/\//, "street.css loads a file from another site.");
  assert.doesNotMatch(css, /@import/);
  for (const line of css.split("\n")) {
    // Every rule is under #street, or picks a view on body or html.
    const selector = /^([^@/{}\s][^{]*)\{/.exec(line.trim());
    if (selector && !/^\s/.test(line)) {
      assert.match(selector[1], /#street|body|html/, `A street rule reaches the board: ${line.trim()}`);
    }
  }
  const script = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
  assert.doesNotMatch(script, /from\s*["'](?:https?:)?\/\//, "street.js imports a script from another site.");
  assert.doesNotMatch(script, /documentElement\.style\.setProperty/, "street.js sets --px on the page's root.");
}

/**
 * The address boards: each sample shop's own site, Tally House "splits the difference"
 * (v3, A4: the fact the agreement states) linking to the arbiter, and the empty lot "Open a
 * shop", kept (docs/11 4-2), a link to the shop view since T28 part B (street/lot.js gives it
 * the lot's behaviour: tests/lot.test.mjs).
 */
function testSigns() {
  const signs = StreetPanel.signs(MEMBERS, ARBITER_URL);
  assert.deepEqual(signs.map((entry) => entry.handle), ["mina", "tomas", "aiko", "jp", "arbiter", "lot"]);
  for (const entry of signs.slice(0, 4)) {
    const member = MEMBERS.find((candidate) => candidate.handle === entry.handle);
    assert.equal(entry.href, member.siteUrl);
    // The name people call them by, then the site's whole address.
    assert.equal(entry.who, member.name.split(" ")[0]);
    assert.equal(entry.dom, new URL(member.siteUrl).host);
  }
  assert.deepEqual(signs.slice(0, 4).map((entry) => entry.who), ["Mina", "Tomás", "Aiko", "Eddy"]);
  assert.deepEqual(signs[4], {handle: "arbiter", href: ARBITER_URL, className: "plank stone", who: "Tally House · splits the difference", dom: ""});
  assert.equal(StreetPanel.TALLY_SIGN, "Tally House · splits the difference");
  assert.deepEqual(signs[5], {handle: "lot", href: "#shop", className: "plank pine", who: "Open a shop", dom: ""});
  // A shop's look comes from the work its owner sells.
  assert.deepEqual(StreetPanel.shops(MEMBERS).map((shop) => [shop.handle, shop.kind, shop.sample]), [["aiko", "words", true], ["jp", "workshop", false], ["mina", "studio", true], ["tomas", "build", true]]);
}

/**
 * p42: the sheet unfolds when the visitor uses it: the guildmaster and a focused field unfold it;
 * the page's own focus (the board's "Guild Street" link back) does not. Left empty it folds back;
 * with words on it, it stays. The example writes itself on it and gives focus to "Pin it"; Esc
 * takes the example off again and gives focus back to what was pressed.
 */
function testOpenCloseFocusEsc() {
  const stage = $("#stage");
  const field = $("#sheet-job");
  const escape = () => {
    let prevented = false;
    document.body.dispatch("keydown", {key: "Escape", preventDefault: () => { prevented = true; }});
    return prevented;
  };
  assert.equal(panel.isOpen, false);
  clearFocus();
  $("#pinboard").dispatch("focus", {target: $("#pinboard")});
  assert.equal(field.focused, true, "The form kept focus.");
  assert.equal(panel.isOpen, false, "The page's own focus unfolded the sheet.");
  clearFocus();
  $("#gm-hit").dispatch("click");
  assert.equal(field.focused, true, "Focus did not go to the sheet's field.");
  assert.equal(panel.isOpen, true);
  assert.equal(stage.dataset.open, "true");
  assert.equal($("#example").hidden, false, "An empty sheet does not offer the example.");
  // focus leaves the empty sheet: it folds. A press on the sheet itself does not fold it.
  $("#pinboard").dispatch("pointerdown", {});
  $("#pinboard").dispatch("focusout", {relatedTarget: null});
  assert.equal(panel.isOpen, true, "Pressing the sheet folded it.");
  document.body.dispatch("pointerup", {});
  $("#pinboard").dispatch("focusout", {relatedTarget: null});
  assert.equal(panel.isOpen, false);
  assert.equal(stage.dataset.open, undefined);
  // the visitor's words: the sheet unfolds under them, stays, and offers nothing that would replace them
  field.value = "A logo";
  field.dispatch("input", {});
  $("#pinboard").dispatch("focusout", {relatedTarget: null});
  assert.equal(panel.isOpen, true, "The sheet folded over the visitor's words.");
  assert.equal($("#example").hidden, true);
  assert.equal(escape(), false);
  assert.equal(panel.isOpen, true);
  panel.useExample($("#note-example"));
  assert.equal(field.value, "A logo", "The example replaced the visitor's words.");
  field.value = "";
  field.dispatch("input", {});
  $("#pinboard").dispatch("focusout", {relatedTarget: null});
  // the example note (street.js): the whole request is written on the same sheet, "Pin it" next
  clearFocus();
  panel.useExample($("#note-example"));
  assert.equal(panel.isOpen, true);
  assert.equal(field.value, EXAMPLE);
  assert.equal($("#pin-it").focused, true, "Focus did not go to Pin it.");
  assert.equal($("#example").hidden, true);
  // Esc takes it off again and gives focus back to the note.
  clearFocus();
  assert.equal(escape(), true);
  assert.equal(panel.isOpen, false);
  assert.equal(field.value, "");
  assert.equal($("#note-example").focused, true, "Focus did not come back to the note.");
  assert.equal(escape(), false, "Esc with the sheet folded does nothing.");
  // Pre-deploy QA 12/24, defect 5: written on from the visitor's shop, focus goes back to the plank
  // pressed; when the button pressed has gone with its card, to the plank that says the same;
  // with neither, to the sheet. What takes it is brought into the window only when it is out of it.
  const plank = $("#lot-next");
  const inCard = $("#lot-job");
  const moved = [];
  const at = (id, top) => {
    const node = $(id);
    node.getBoundingClientRect = () => ({top: top, bottom: top + 28});
    node.scrollIntoView = (options) => moved.push([id, options.block, options.behavior]);
  };
  const write = (...from) => {
    moved.length = 0;
    panel.write("A logo for our new bakery, in three weeks.", {from: from, asked: "Your shop is asked wherever this job needs logo design."});
    clearFocus();
  };
  const noWindow = typeof globalThis.window === "undefined";
  globalThis.window = globalThis.window || {};
  const wasIn = globalThis.window.innerHeight;
  globalThis.window.innerHeight = 844;
  plank.hidden = false;
  inCard.hidden = true;
  at("#lot-next", 600);
  at("#sheet-job", -442);
  at("#pinboard", -500);
  write(plank, plank);
  assert.deepEqual(moved, [["#pinboard", "center", "instant"]], "The sheet was written on out of sight.");
  assert.equal($("#yours-asked").hidden, false);
  assert.equal($("#yours-asked-text").textContent, "Your shop is asked wherever this job needs logo design.");
  escape();
  assert.equal($("#yours-asked").hidden, true);
  assert.equal(plank.focused, true, "Focus did not come back to the plank.");
  write(inCard, plank);
  moved.length = 0;
  escape();
  assert.equal(plank.focused, true, "Focus went to a button that no longer shows.");
  assert.deepEqual(moved, [], "The street scrolled though the plank was in the window.");
  plank.hidden = true;
  write(null, plank);
  moved.length = 0;
  escape();
  assert.equal(field.focused, true);
  assert.equal(panel.isOpen, false, "Focus given back unfolded the sheet again.");
  assert.deepEqual(moved, [["#sheet-job", "center", "instant"]]);
  for (const id of ["#lot-next", "#sheet-job", "#pinboard"]) {
    delete $(id).getBoundingClientRect;
  }
  globalThis.window.innerHeight = wasIn;
  if (noWindow) {
    delete globalThis.window;
  }
}

/**
 * "Pin it": an empty field gets the hint under it, in the sheet's ink, and typing takes it away;
 * with words it pins them and starts the run with the run's mode. "Use an example" writes the
 * recorded request on the empty sheet.
 */
function testExampleHintAndStart() {
  panel.setDecision({mode: "live", model: "anthropic/claude-haiku-5.5"});
  const note = $("#sheet-note");
  assert.equal($("#sheet-job").readOnly, false);
  assert.equal(note.dataset.model, "on", "A live run's line shows on the folded sheet too.");
  $("#sheet-job").value = "   ";
  $("#pinboard").dispatch("submit", {});
  assert.equal(note.hidden, false);
  assert.equal(note.dataset.model, undefined);
  assert.equal(note.textContent, "Write the job in a sentence, or use the example.");
  assert.equal($("#sheet-job").getAttribute("aria-invalid"), "true");
  assert.equal(panel.isOpen, true, "The hint names the example, and the folded sheet does not offer it.");
  assert.equal(started.length, 0, "An empty field started a run.");
  $("#sheet-job").dispatch("input", {});
  assert.equal(note.dataset.hint, undefined);
  assert.equal(note.dataset.model, "on");
  assert.deepEqual(note.children, ["Read by an AI model."]);
  assert.equal($("#sheet-job").getAttribute("aria-invalid"), null);
  $("#sheet-job").value = "A logo for my bakery, in three weeks.";
  $("#pinboard").dispatch("submit", {});
  assert.deepEqual(started.at(-1), ["A logo for my bakery, in three weeks.", "live"]);
  assert.equal($("#pinboard").dataset.pinned, "true");
  $("#sheet-job").value = "";
  clearFocus();
  $("#example").dispatch("click");
  assert.equal($("#sheet-job").value, EXAMPLE);
  assert.equal($("#pin-it").focused, true);
  $("#pinboard").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "live"]);
  $("#sheet-job").value = "";
}

/**
 * The status line says that an AI model reads the note, in words: its identifier is for AI model
 * settings and "How your data moves". No name of one is written into the street either.
 */
async function testStatusLineSaysAModelReads() {
  const loaded = await DeskHarness.load();
  const configured = loaded.config.llm_config ? loaded.config.llm_config.model_name : null;
  const front = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const expected = (front.llm_config && front.llm_config.model_name) || configured;
  assert.ok(expected, "The network names no model.");
  const model = AssistantMount.declaredModel({top: {network: loaded.network}, modelOverride: ""});
  assert.equal(model, expected);
  panel.setDecision(null);
  assert.deepEqual($("#sheet-note").children, ["Checking for an AI model…"]);
  assert.equal($("#pinboard").dataset.run, "checking");
  panel.setDecision({mode: "live", model: model});
  assert.deepEqual($("#sheet-note").children, ["Read by an AI model."]);
  assert.equal($("#pinboard").dataset.run, "live");
  assert.equal($("#sheet-job").readOnly, false);
  // So does a visitor's own.
  panel.setDecision({mode: "live", model: AssistantMount.declaredModel({top: {network: loaded.network}, modelOverride: "alibaba/qwen3.8-flash"})});
  assert.deepEqual($("#sheet-note").children, ["Read by an AI model."]);
  const street = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
  const panelCode = await readFile(new URL("../js/street-panel.js", import.meta.url), "utf8");
  for (const [name, code] of [["street/street.js", street], ["js/street-panel.js", panelCode]]) {
    assert.ok(!code.includes("claude-haiku") && !code.includes("qwen"), `${name} names a model itself.`);
  }
}

/**
 * Without a model the field holds the recorded request, locked, and right under it a line
 * says why, with "Use your own AI". In a locked field the keys that would type, and Space
 * (it scrolled the street behind), do nothing but mark that line and say it again; moving through
 * the words and copying them still work. "Pin it" replays the recording.
 */
function testRecordedLine() {
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  const children = $("#sheet-note").children;
  assert.equal(children[0], "No AI is on, so this replays a recording. ");
  assert.ok(children[1] instanceof StubElement);
  assert.equal(children[1].textContent, "Use your own AI");
  assert.equal(children[1].getAttribute("href"), "#board");
  children[1].dispatch("click", {});
  assert.equal(ownAi.length, 1);
  assert.equal($("#sheet-note").hidden, false);
  assert.equal($("#sheet-note").dataset.model, undefined, "The folded sheet hides why it is locked.");
  assert.equal($("#pinboard").dataset.run, "recorded");
  assert.equal($("#sheet-job").value, EXAMPLE);
  assert.equal($("#sheet-job").readOnly, true);
  assert.equal($("#example").hidden, true);
  // the keys in a locked field
  const press = (field, key, extra = {}) => {
    let prevented = false;
    $(field).dispatch("keydown", {key, currentTarget: $(field), preventDefault: () => { prevented = true; }, ...extra});
    return prevented;
  };
  assert.equal(press("#sheet-job", "a"), true, "A letter typed into the locked field.");
  assert.equal($("#sheet-note").dataset.flag, "on", "The line under the locked field was not marked.");
  assert.equal(press("#sheet-job", " "), true, "Space scrolled the street behind the locked field.");
  assert.equal(press("#sheet-job", "Backspace"), true);
  assert.equal(press("#sheet-job", "ArrowDown"), false, "Moving through the locked words was stopped.");
  assert.equal(press("#sheet-job", "c", {metaKey: true}), false, "Copying the locked words was stopped.");
  assert.equal(press("#sheet-job", "Tab"), false);
  $("#pinboard").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "recorded"]);
  // Esc folds the sheet and leaves the recorded request on it.
  panel.useExample($("#note-example"));
  document.body.dispatch("keydown", {key: "Escape"});
  assert.equal(panel.isOpen, false);
  assert.equal($("#sheet-job").value, EXAMPLE);
}

/**
 * Text typed while the page checks for a model stays when the run turns out recorded: the
 * line says it can't run here, "Pin it" does not start the recording under it but marks that line,
 * and "Use the recorded request" puts the recorded one in its place (QA D2, defect 6), with the
 * visitor's words kept to be put back (p42).
 */
function testTypedTextKept() {
  const field = $("#sheet-job");
  const note = $("#sheet-note");
  const board = $("#pinboard");
  field.value = "";
  panel.setDecision(null);
  assert.equal(field.readOnly, false);
  field.value = "I need a logo for my bakery";
  field.dispatch("input", {});
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal(field.value, "I need a logo for my bakery", "The visitor's text was replaced.");
  assert.equal(field.readOnly, true);
  assert.equal(board.dataset.typed, "kept");
  assert.equal(note.children[0], "No AI is on, so this can't run here. ");
  assert.equal(note.children[1].textContent, "Use your own AI");
  const before = started.length;
  delete note.dataset.flag;
  board.dispatch("submit", {});
  assert.equal(started.length, before, "The recording started under the visitor's own request.");
  assert.equal(panel.isOpen, true);
  assert.equal(note.dataset.flag, "on", "Pin it did not say why nothing ran.");
  assert.equal($("#example").hidden, false);
  assert.equal($("#example").textContent, "Use the recorded request");
  document.body.dispatch("keydown", {key: "Escape"});
  assert.equal(field.value, "I need a logo for my bakery");
  clearFocus();
  $("#example").dispatch("click");
  assert.equal(field.value, EXAMPLE);
  assert.equal($("#pin-it").focused, true);
  assert.equal(board.dataset.typed, undefined);
  assert.equal(note.children[0], "No AI is on, so this replays a recording. ");
  assert.equal($("#example").textContent, "Put my words back");
  $("#example").dispatch("click");
  assert.equal(field.value, "I need a logo for my bakery", "The visitor's words were lost.");
  assert.equal(board.dataset.typed, "kept");
  $("#example").dispatch("click");
  board.dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "recorded"]);
  // The recorded request itself, typed or kept, is not "another request".
  panel.setDecision(null);
  field.value = EXAMPLE;
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal(board.dataset.typed, undefined);
  // An empty field takes the recorded request, as before.
  panel.setDecision(null);
  field.value = "";
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal(field.value, EXAMPLE);
  assert.equal(board.dataset.typed, undefined);
}

/**
 * Focus shows on everything on the sheet: the field (a green ring outside its lines), "Pin it"
 * (an ink ring and the lamp yellow round it), the example note; the marked line stays marked
 * under reduced motion, and nothing on the board moves then.
 */
async function testBoardFocusRing() {
  const css = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
  assert.ok(css.includes("#street .sheet-job:focus-visible { outline: 3px solid #2f5a27;"));
  assert.ok(css.includes("#street .pin-it:focus-visible { clip-path: none; outline: 3px solid var(--ink);"));
  assert.ok(css.includes("#street .note-example:focus-visible { outline: 3px solid var(--ink);"));
  // the example's words are under the unfolded sheet: not shown, so not a stop for Tab
  assert.ok(css.includes("#street .stage[data-open] .note-example { visibility: hidden; }"));
  const still = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce) {"));
  assert.ok(still.includes("#street .pinboard.is-pinning, #street .pinboard.is-pinning .nail { animation: none; }"));
  assert.ok(still.includes("#street [data-flag=\"on\"] { animation: none; background: #f5ba4c;"));
  // the field takes 16px type at the least (a phone does not zoom into it)
  assert.match(css, /#street \.sheet-job \{[^}]*font: 400 max\(16px,/);
}

/**
 * Stage 1 conformance: "Ask the guildmaster" beside him is a real button that names the chat's
 * column on the board, which is hidden on the street, so the organizers' check presses it to
 * reach the message box; and the runtime's
 * key field, its save button, the message box and Send carry the check's marks.
 */
async function testAskTheGuildmaster() {
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.ok(street.includes('<button class="wood ask-gm" id="ask-gm" type="button" aria-controls="assistant">Ask the guildmaster</button>'));
  // After the board and his line, so Tab reaches it second.
  assert.ok(street.indexOf('id="ask-gm"') > street.indexOf('id="pinboard"'));
  // The column it names is the board's, outside the street.
  assert.ok(PAGE_HTML.includes('<section id="assistant" class="assistant" aria-labelledby="assistant-heading">'));
  assert.ok(!street.includes('id="assistant"'));
  assert.deepEqual(AssistantMount.CHECK_MARKS, [["#ns-key", "key"], ["#ns-apply", "key-save"], ["#ns-input", "input"], ["#ns-send", "send"]]);
}

test("the street's markup: the sheet the only form on the board, one question, one Pin it, one h1, the foot", testMarkup);
test("Ask the guildmaster: a real button by him that names his chat, and the check's marks on the chat", testAskTheGuildmaster);
test("the street's stylesheet keeps to the street and shows one view at a time", testStylesheet);
test("the street's signs: each shop's own site, Tally House splits the difference, the lot goes to the shop view", testSigns);
test("the sheet unfolds in use and folds back empty; the example writes on it, never over the visitor's words; Esc gives focus back", testOpenCloseFocusEsc);
test("Pin it: the empty-field hint, pinning, Use an example", testExampleHintAndStart);
test("the status line names the model from the desk's own configuration", testStatusLineSaysAModelReads);
test("without a model the field holds the recorded request, locked, the line under it says why, and keys do not scroll the street", testRecordedLine);
test("text typed while the page checks stays when the run is recorded, and the recording does not start under it", testTypedTextKept);
test("focus shows on the sheet's field, Pin it and the example; nothing on the board moves under reduced motion", testBoardFocusRing);
