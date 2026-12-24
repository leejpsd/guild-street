// Checks the first screen on the desk (D2, design/v2/first): the street's markup, its signs,
// and the panel the notice board drops: open, close, focus, Esc, the example, the empty-field
// hint, "Pin it", and the status line for the run it starts.
// The picture and its motion (street/street.js) need a browser; their end states are the
// panel's, which these tests drive with no motion hooks, as under reduced motion.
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
  for (const id of ["pinboard", "sheet-job", "note-example", "job", "pin-close", "go"]) {
    $(`#${id}`).focused = false;
  }
}

/**
 * The street's markup: the visitor's sheet a form on the board (p2street2), a labelled panel,
 * the title (no line under it since 12/16, and the page's one h1), and the foot's sample notice.
 * One name for the one action, "Pin it", on the sheet and on the panel. No page outside the site
 * is loaded.
 */
function testMarkup() {
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.ok(street.includes('<h1 class="title">Guild Street</h1>'));
  assert.equal(PAGE_HTML.match(/<h1\b/g).length, 1, "the page has more than one h1");
  // 12/16: the sky carries the name alone; "A street, not a mall." stays in the meta description and the foot
  assert.ok(!street.includes('A street, not a mall.'), 'the line under the title is back');
  // p2street2: the sheet is the form: its question labels its field, "Pin it" sends it, the line under
  // the field says why it is locked when no AI model is on; the guildmaster's bubble went, and #say
  // stays empty for the panel's code.
  assert.ok(street.includes('<form method="dialog" class="pinboard" id="pinboard" tabindex="-1" novalidate>'));
  assert.ok(street.includes('<label class="q" id="sheet-q" for="sheet-job">What needs doing?</label>'));
  assert.ok(street.includes('<textarea class="sheet-job" id="sheet-job" rows="2" maxlength="500" spellcheck="true" autocomplete="off" aria-describedby="sheet-note"></textarea>'));
  assert.ok(street.includes('<p class="sheet-note" id="sheet-note" hidden></p>'));
  assert.ok(street.includes('<button class="pin-it" id="pin-it" type="submit">Pin it</button>'));
  assert.ok(street.includes('<p class="visually-hidden" id="sheet-status" role="status"></p>'));
  assert.ok(street.includes('<p class="say" id="say" aria-hidden="true"></p>'));
  // the two slips that say how it works are there from the first visit (12/24, a design review of 12/23, item 2)
  assert.ok(street.includes('<p class="note note-how" id="note-how">Each shop’s own site answers.</p>'));
  assert.ok(street.includes('<p class="note note-tally" id="note-tally">Tally House splits the difference.</p>'));
  assert.ok(street.includes('<section class="pin" id="pin" aria-labelledby="pin-q" hidden>'));
  assert.ok(street.includes('<label class="pin-q" id="pin-q" for="job">What needs doing?</label>'));
  assert.ok(street.includes('<button class="pin-close" id="pin-close" type="button">Close</button>'));
  assert.ok(street.includes('<button class="wood" id="go" type="submit">Pin it</button>'));
  assert.ok(!street.includes('Find a team'), 'the action has two names');
  assert.ok(street.includes('<button class="example" id="example" type="button">Use an example</button>'));
  assert.ok(street.includes('<p class="run" id="run" role="status"></p>'));
  // the panel's line is right under its field
  assert.ok(street.indexOf('id="run"') > street.indexOf('id="job"') && street.indexOf('id="run"') < street.indexOf('id="go"'));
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
    // The name people call them by, then the site's whole address (blind review 12/15).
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
 * p2street2: the sheet is the form, so nothing opens when the board is pressed. The guildmaster
 * hands focus to the sheet's field; the form, focused by the page (the board's "Guild Street"
 * link back), hands it on too. The panel opens from the example note with the whole request, and
 * Close and Esc give focus back to the note.
 */
function testOpenCloseFocusEsc() {
  assert.equal($("#pin").hidden, true);
  assert.equal(panel.isOpen, false);
  clearFocus();
  $("#gm-hit").dispatch("click");
  assert.equal(panel.isOpen, false, "The guildmaster opened the panel.");
  assert.equal($("#sheet-job").focused, true, "Focus did not go to the sheet's field.");
  clearFocus();
  $("#pinboard").dispatch("focus", {target: $("#pinboard")});
  assert.equal($("#sheet-job").focused, true, "The form kept focus.");
  // the example note (street.js): the panel opens with the whole request in its field
  clearFocus();
  panel.open($("#note-example"));
  panel.useExample();
  assert.equal(panel.isOpen, true);
  assert.equal($("#pin").hidden, false);
  assert.equal($("#say").hidden, true, "The guildmaster's line stays while the panel is open.");
  assert.equal($("#stage").dataset.open, "true");
  assert.equal($("#job").value, EXAMPLE);
  assert.equal($("#job").focused, true, "Focus did not go to the field.");
  // Esc closes and gives focus back to the note.
  clearFocus();
  let prevented = false;
  document.body.dispatch("keydown", {key: "Escape", preventDefault: () => { prevented = true; }});
  assert.equal(prevented, true);
  assert.equal(panel.isOpen, false);
  assert.equal($("#pin").hidden, true);
  assert.equal($("#say").hidden, false);
  assert.equal($("#stage").dataset.open, undefined);
  assert.equal($("#note-example").focused, true, "Focus did not come back to the note.");
  // The panel's words carry on on the board's sheet.
  assert.equal($("#sheet-job").value, EXAMPLE);
  // Esc with the panel closed does nothing.
  document.body.dispatch("keydown", {key: "Escape"});
  assert.equal(panel.isOpen, false);
  // Close closes it too.
  panel.open($("#note-example"));
  clearFocus();
  $("#pin-close").dispatch("click");
  assert.equal(panel.isOpen, false);
  assert.equal($("#note-example").focused, true);
  // Pre-deploy QA 12/24, defect 5: opened from the visitor's shop, focus goes back to the plank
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
  const close = (...from) => {
    panel.open(...from);
    clearFocus();
    document.body.dispatch("keydown", {key: "Escape"});
  };
  const noWindow = typeof globalThis.window === "undefined";
  globalThis.window = globalThis.window || {};
  const wasIn = globalThis.window.innerHeight;
  globalThis.window.innerHeight = 844;
  plank.hidden = false;
  inCard.hidden = true;
  at("#lot-next", 600);
  at("#sheet-job", -442);
  close(plank, plank);
  assert.equal(plank.focused, true, "Focus did not come back to the plank.");
  close(inCard, plank);
  assert.equal(plank.focused, true, "Focus went to a button that no longer shows.");
  assert.deepEqual(moved, [], "The street scrolled though the plank was in the window.");
  plank.hidden = true;
  close(null, plank);
  assert.equal($("#sheet-job").focused, true);
  assert.deepEqual(moved, [["#sheet-job", "center", "instant"]]);
  delete plank.getBoundingClientRect;
  delete $("#sheet-job").getBoundingClientRect;
  globalThis.window.innerHeight = wasIn;
  if (noWindow) {
    delete globalThis.window;
  }
  $("#sheet-job").value = "";
  $("#job").value = "";
}

/**
 * "Pin it" on the sheet: an empty field gets the hint under it, in the sheet's ink, and typing
 * takes it away; with words it pins them and starts the run with the run's mode. "Pin it" on the panel rolls the panel up, puts its
 * words on the sheet and starts the same way. "Use an example" puts the recorded request in.
 */
function testExampleHintAndStart() {
  panel.setDecision({mode: "live", model: "anthropic/claude-haiku-5.5"});
  assert.equal($("#sheet-job").readOnly, false);
  assert.equal($("#sheet-note").hidden, true, "A live run says nothing under the sheet's field.");
  $("#sheet-job").value = "   ";
  $("#pinboard").dispatch("submit", {});
  assert.equal($("#sheet-note").hidden, false);
  assert.equal($("#sheet-note").textContent, "Write the job in a sentence, or use the example.");
  assert.equal($("#sheet-job").getAttribute("aria-invalid"), "true");
  assert.equal(started.length, 0, "An empty field started a run.");
  $("#sheet-job").dispatch("input", {});
  assert.equal($("#sheet-note").hidden, true);
  assert.equal($("#sheet-job").getAttribute("aria-invalid"), null);
  $("#sheet-job").value = "A logo for my bakery, in three weeks.";
  $("#pinboard").dispatch("submit", {});
  assert.deepEqual(started.at(-1), ["A logo for my bakery, in three weeks.", "live"]);
  assert.equal($("#pinboard").dataset.pinned, "true");
  // the panel: empty, the hint; the example, then "Pin it"
  panel.open($("#note-example"));
  $("#job").value = "   ";
  $("#pin-form").dispatch("submit", {});
  assert.equal($("#job-msg").hidden, false);
  assert.equal($("#job-msg").textContent, "Write the job in a sentence, or use the example.");
  assert.equal($("#job").getAttribute("aria-invalid"), "true");
  $("#job").dispatch("input", {});
  assert.equal($("#job-msg").hidden, true);
  clearFocus();
  $("#example").dispatch("click");
  assert.equal($("#job").value, EXAMPLE);
  assert.equal($("#job").focused, true);
  $("#pin-form").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "live"]);
  assert.equal(panel.isOpen, false, "The panel stayed open after Pin it.");
  assert.equal($("#sheet-job").value, EXAMPLE, "The panel's words did not go onto the sheet.");
  $("#sheet-job").value = "";
}

/**
 * The status line names the model from the network's own configuration, the one the desk
 * runs: never a name written into the street.
 */
async function testStatusLineNamesTheModel() {
  const loaded = await DeskHarness.load();
  const configured = loaded.config.llm_config ? loaded.config.llm_config.model_name : null;
  const front = loaded.network.getAgentSpec(loaded.network.findFrontMan());
  const expected = (front.llm_config && front.llm_config.model_name) || configured;
  assert.ok(expected, "The network names no model.");
  const model = AssistantMount.declaredModel({top: {network: loaded.network}, modelOverride: ""});
  assert.equal(model, expected);
  panel.setDecision(null);
  assert.deepEqual($("#run").children, ["Checking for an AI model…"]);
  assert.equal($("#pin").dataset.run, "checking");
  assert.equal($("#pinboard").dataset.run, "checking");
  panel.setDecision({mode: "live", model: model});
  assert.deepEqual($("#run").children, [`Read by ${expected}.`]);
  assert.equal($("#pin").dataset.run, "live");
  assert.equal($("#job").readOnly, false);
  // A visitor's own model is the one named.
  panel.setDecision({mode: "live", model: AssistantMount.declaredModel({top: {network: loaded.network}, modelOverride: "alibaba/qwen3.8-flash"})});
  assert.deepEqual($("#run").children, ["Read by alibaba/qwen3.8-flash."]);
  const street = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
  const panelCode = await readFile(new URL("../js/street-panel.js", import.meta.url), "utf8");
  for (const [name, code] of [["street/street.js", street], ["js/street-panel.js", panelCode]]) {
    assert.ok(!code.includes("claude-haiku") && !code.includes("qwen"), `${name} names a model itself.`);
  }
}

/**
 * Without a model both fields hold the recorded request, locked, and right under each the same
 * line says why, with "Use your own AI". In a locked field the keys that would type, and Space
 * (it scrolled the street behind), do nothing but mark that line and say it again; moving through
 * the words and copying them still work. "Pin it" replays the recording.
 */
function testRecordedLine() {
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  for (const line of ["#run", "#sheet-note"]) {
    const children = $(line).children;
    assert.equal(children[0], "No AI is on, so this replays a recording. ");
    assert.ok(children[1] instanceof StubElement);
    assert.equal(children[1].textContent, "Use your own AI");
    assert.equal(children[1].getAttribute("href"), "#board");
    children[1].dispatch("click", {});
  }
  assert.equal(ownAi.length, 2);
  assert.equal($("#sheet-note").hidden, false);
  assert.equal($("#pin").dataset.run, "recorded");
  assert.equal($("#pinboard").dataset.run, "recorded");
  for (const field of ["#job", "#sheet-job"]) {
    assert.equal($(field).value, EXAMPLE);
    assert.equal($(field).readOnly, true);
  }
  assert.equal($("#job").getAttribute("aria-describedby"), "run job-msg");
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
  assert.equal(press("#job", "x"), true);
  assert.equal($("#run").dataset.flag, "on");
  assert.equal(press("#sheet-job", "ArrowDown"), false, "Moving through the locked words was stopped.");
  assert.equal(press("#sheet-job", "c", {metaKey: true}), false, "Copying the locked words was stopped.");
  assert.equal(press("#sheet-job", "Tab"), false);
  $("#pinboard").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "recorded"]);
  panel.open($("#note-example"));
  $("#pin-form").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "recorded"]);
}

/**
 * Text typed while the page checks for a model stays when the run turns out recorded: the
 * line says it can't run here, "Pin it" does not start the recording under it but opens the
 * panel, which says the recording covers its own request only, and "Use the recorded request"
 * puts the recorded one in its place (QA D2, defect 6).
 */
function testTypedTextKept() {
  panel.setDecision(null);
  assert.equal($("#pin").dataset.run, "checking");
  assert.equal($("#sheet-job").readOnly, false);
  $("#sheet-job").value = "I need a logo for my bakery";
  $("#sheet-job").dispatch("input", {});
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal($("#sheet-job").value, "I need a logo for my bakery", "The visitor's text was replaced.");
  assert.equal($("#sheet-job").readOnly, true);
  assert.equal($("#pinboard").dataset.typed, "kept");
  assert.equal($("#sheet-note").children[0], "No AI is on, so this can't run here. ");
  const before = started.length;
  $("#pinboard").dispatch("submit", {});
  assert.equal(started.length, before, "The recording started under the visitor's own request.");
  assert.equal(panel.isOpen, true, "The panel did not open to say why.");
  assert.equal($("#job").value, "I need a logo for my bakery");
  assert.equal($("#pin").dataset.typed, "kept");
  assert.equal($("#job-msg").hidden, false);
  assert.equal($("#job-msg").textContent, "No AI model is available now, so this page cannot run your request. The recorded run replays one real run of its own request only. Choose “Use the recorded request” to see it, or “Use your own AI” to run yours live.");
  assert.equal($("#example").textContent, "Use the recorded request");
  assert.equal($("#run").children[1].textContent, "Use your own AI");
  $("#pin-form").dispatch("submit", {});
  assert.equal(started.length, before, "The panel started the recording under the visitor's own request.");
  clearFocus();
  $("#example").dispatch("click");
  assert.equal($("#job").value, EXAMPLE);
  assert.equal($("#job").focused, true);
  assert.equal($("#pin").dataset.typed, undefined);
  assert.equal($("#job-msg").hidden, true);
  assert.equal($("#example").textContent, "Use an example");
  $("#pin-form").dispatch("submit", {});
  assert.deepEqual(started.at(-1), [EXAMPLE, "recorded"]);
  assert.equal($("#sheet-job").value, EXAMPLE, "The recorded request did not go onto the sheet.");
  // The recorded request itself, typed or kept, is not "another request".
  panel.setDecision(null);
  $("#job").value = EXAMPLE;
  $("#sheet-job").value = EXAMPLE;
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal($("#pin").dataset.typed, undefined);
  assert.equal($("#pinboard").dataset.typed, undefined);
  assert.equal($("#job-msg").hidden, true);
  // An empty field takes the recorded request, as before.
  panel.setDecision(null);
  $("#job").value = "";
  $("#sheet-job").value = "";
  panel.setDecision({mode: "recorded", model: ""}, EXAMPLE);
  assert.equal($("#job").value, EXAMPLE);
  assert.equal($("#sheet-job").value, EXAMPLE);
  assert.equal($("#pin").dataset.typed, undefined);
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
  assert.ok(css.includes("#street .pin[data-run=\"recorded\"][data-typed=\"kept\"] .example { display: inline-block; }"));
  const still = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce) {"));
  assert.ok(still.includes("#street .pinboard.is-pinning, #street .pinboard.is-pinning .nail { animation: none; }"));
  assert.ok(still.includes("#street [data-flag=\"on\"] { animation: none; background: #f5ba4c;"));
  // the field takes 16px type at the least (a phone does not zoom into it)
  assert.match(css, /#street \.sheet-job \{[^}]*font: 400 max\(16px,/);
}

/**
 * Stage 1 conformance: "Ask the guildmaster" beside him is a real button that names the chat's
 * column on the board, which is hidden on the street, so the organizers' check presses it to
 * reach the message box; it hides with his line while the panel is open; and the runtime's
 * key field, its save button, the message box and Send carry the check's marks.
 */
async function testAskTheGuildmaster() {
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.ok(street.includes('<button class="wood ask-gm" id="ask-gm" type="button" aria-controls="assistant">Ask the guildmaster</button>'));
  // After the board and his line, so Tab reaches it second.
  assert.ok(street.indexOf('id="ask-gm"') > street.indexOf('id="pinboard"'));
  assert.ok(street.indexOf('id="ask-gm"') > street.indexOf('id="say"'));
  // The column it names is the board's, outside the street.
  assert.ok(PAGE_HTML.includes('<section id="assistant" class="assistant" aria-labelledby="assistant-heading">'));
  assert.ok(!street.includes('id="assistant"'));
  const css = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
  assert.ok(css.includes("#street .stage[data-open] :is(.ask-gm, .lot-next) { visibility: hidden; }"));
  assert.deepEqual(AssistantMount.CHECK_MARKS, [["#ns-key", "key"], ["#ns-apply", "key-save"], ["#ns-input", "input"], ["#ns-send", "send"]]);
}

test("the street's markup: the sheet a form on the board, one name for Pin it, a labelled panel, one h1, the foot", testMarkup);
test("Ask the guildmaster: a real button by him that names his chat, and the check's marks on the chat", testAskTheGuildmaster);
test("the street's stylesheet keeps to the street and shows one view at a time", testStylesheet);
test("the street's signs: each shop's own site, Tally House splits the difference, the lot goes to the shop view", testSigns);
test("the sheet is the form: the guildmaster and the page hand focus to its field; the panel opens from the example, Close and Esc give focus back", testOpenCloseFocusEsc);
test("Pin it on the sheet and on the panel: the empty-field hint, pinning, the notes explain after, Use an example", testExampleHintAndStart);
test("the status line names the model from the desk's own configuration", testStatusLineNamesTheModel);
test("without a model both fields hold the recorded request, locked, the line under each says why, and keys do not scroll the street", testRecordedLine);
test("text typed while the page checks stays when the run is recorded, and the recording does not start under it", testTypedTextKept);
test("focus shows on the sheet's field, Pin it and the example; nothing on the board moves under reduced motion", testBoardFocusRing);
