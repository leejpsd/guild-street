// "Pin it" pressed before the page's code has loaded (QA 12/24, defect 2): the browser sends no
// form of this page, nothing typed goes into the address, and the press is acted on once the page
// knows which run it starts. js/early-press.js runs here as the browser runs it, a plain script on
// a stand-in page; the panel that acts on the press is the real one.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PAGE_HTML } from "./site_harness.mjs";
import { StreetPanel } from "../js/street-panel.js";

const EXAMPLE = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";
const WAIT = "The page is still loading. No need to press again.";
const SOURCE = readFileSync(new URL("../js/early-press.js", import.meta.url), "utf8");
const $ = (selector) => document.querySelector(selector);

/**
 * Run js/early-press.js on the stand-in page.
 *
 * :param hash: The address's hash.
 * :return: {view, press(id), type()}: the view it picked, what the browser would do with a form
 *   no code has taken (true: it is sent), and the visitor typing in the sheet's field.
 */
function early(hash = "") {
  const handlers = {};
  const page = {body: {dataset: {}}, querySelector: $, addEventListener: (name, handler) => {
    handlers[name] = handler;
  }};
  new Function("document", "location", SOURCE)(page, {hash: hash});
  return {
    view: page.body.dataset.view,
    press: (id, taken = false) => {
      const event = {target: $(`#${id}`), defaultPrevented: taken, preventDefault: () => {
        event.defaultPrevented = true;
      }};
      event.target.id = id;
      handlers.submit(event);
      return !event.defaultPrevented;
    },
    type: () => {
      $("#sheet-job").id = "sheet-job";
      handlers.input({target: $("#sheet-job")});
    },
  };
}

/**
 * The page's code, loaded after the press: the panel, and what it started.
 *
 * :param typed: What the visitor had typed on the sheet.
 * :return: {panel, started}.
 */
function loaded(typed = "") {
  const started = [];
  $("#sheet-job").value = typed;
  document.body.dataset.view = "street";
  const panel = new StreetPanel({example: EXAMPLE, hooks: {start: (text, mode) => started.push([text, mode])}});
  return {panel: panel, started: started};
}

/**
 * Without any script: every form in the page is method="dialog", which does nothing outside a
 * dialog; the request's fields have no name, so no browser could put them in an address; and the
 * page says it needs scripts. The early script is a file, comes first in the body and is not a
 * module, and the page runs no script or handler written into it (a content security policy).
 */
function testMarkup() {
  const forms = PAGE_HTML.match(/<form\b[^>]*>/g);
  assert.equal(forms.length, 4);
  for (const form of forms) {
    assert.match(form, / method="dialog"/, form);
  }
  for (const id of ["sheet-job"]) {
    assert.doesNotMatch(PAGE_HTML.match(new RegExp(`<textarea[^>]* id="${id}"[^>]*>`))[0], / name=/);
  }
  assert.match(PAGE_HTML, /<noscript><p class="needs-scripts">Guild Street needs JavaScript\. [^<]*<\/p><\/noscript>/);
  const body = PAGE_HTML.slice(PAGE_HTML.indexOf("<body>") + 6).replace(/<!--[\s\S]*?-->/g, "").trim();
  assert.ok(body.startsWith('<script src="js/early-press.js"></script>'), "The early script is not first in the body.");
  for (const [tag, code] of [...PAGE_HTML.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)].map((match) => [match[1], match[2]])) {
    assert.match(tag, / src="/, `An inline script: ${tag}`);
    assert.equal(code, "");
  }
  assert.doesNotMatch(PAGE_HTML.replace(/<!--[\s\S]*?-->/g, ""), /<[a-z][^>]*\son[a-z]+\s*=/i, "An inline event handler.");
}

/** The view shows before the modules run, as the address names it. */
function testView() {
  assert.deepEqual(["", "#board", "#shop", "#other"].map((hash) => early(hash).view), ["street", "board", "shop", "street"]);
}

/**
 * Pressed early, the sheet is not sent and says the page is loading, and it goes on saying so
 * once the panel is there and still checks for a model. Then the press is acted on, once: the
 * recorded run, or the visitor's own words on a live model.
 */
function testHeldThenActedOn() {
  for (const [typed, decision, text] of [["", {mode: "recorded", model: "m"}, EXAMPLE], ["A logo for our bakery", {mode: "live", model: "m"}, "A logo for our bakery"]]) {
    const page = early();
    assert.equal(page.press("pinboard"), false, "The browser would reload the page.");
    assert.equal($("#sheet-note").textContent, WAIT);
    assert.equal($("#sheet-note").hidden, false);
    const {panel, started} = loaded(typed);
    assert.equal($("#sheet-note").hidden, false);
    // Pressed again while it waits: still the one press.
    panel.onSubmit({preventDefault: () => {}});
    assert.deepEqual(started, []);
    panel.setDecision(decision, EXAMPLE);
    assert.deepEqual(started, [[text, decision.mode]]);
    // The line that says which run this is replaces the wait.
    assert.match($("#sheet-note").children[0], decision.mode === "live" ? /^Read by an AI model\.$/ : /^No AI is on/);
    assert.equal($("#sheet-note").dataset.model, decision.mode === "live" ? "on" : undefined);
    assert.ok(!$("#pinboard").dataset.held);
    assert.equal($("#sheet-status").textContent, "");
    panel.setDecision(decision, EXAMPLE);
    assert.equal(started.length, 1);
  }
}

/**
 * The press does what it does later: with nothing typed and a live model, the field's own hint;
 * with words the recorded run does not cover, the line that says why, marked. Neither starts a run.
 */
function testSameChecksAsLater() {
  early().press("pinboard");
  let page = loaded("");
  page.panel.setDecision({mode: "live", model: "m"}, EXAMPLE);
  assert.equal($("#sheet-note").textContent, StreetPanel.EMPTY);
  early().press("pinboard");
  page = loaded("A logo for our bakery");
  page.panel.setDecision({mode: "recorded", model: "m"}, EXAMPLE);
  assert.equal(page.panel.isOpen, true);
  assert.equal($("#sheet-job").value, "A logo for our bakery");
  assert.equal($("#sheet-note").dataset.flag, "on");
  assert.deepEqual(page.started, []);
  page.panel.close();
}

/**
 * The press is let go when the visitor types after it, or goes to another view meanwhile.
 */
function testLetGo() {
  let page = early();
  page.press("pinboard");
  page.type();
  assert.equal($("#sheet-note").hidden, true);
  let door = loaded("A logo for our bak");
  door.panel.setDecision({mode: "live", model: "m"}, EXAMPLE);
  assert.deepEqual(door.started, []);
  page = early();
  page.press("pinboard");
  door = loaded("A logo");
  document.body.dataset.view = "shop";
  door.panel.setDecision({mode: "live", model: "m"}, EXAMPLE);
  assert.deepEqual(door.started, []);
  document.body.dataset.view = "street";
}

/** Any other form no code has taken is not sent either, and nothing is held for it. A form the
 * page's code took is left alone. */
function testOtherForms() {
  const page = early();
  for (const id of ["package-form", "add-member-form", "shop-form"]) {
    assert.equal(page.press(id), false, id);
  }
  page.press("pinboard", true);
  assert.ok(!$("#pinboard").dataset.held);
}

test("no form can be sent by the browser, and the page runs no inline script", testMarkup);
test("the view shows before the modules run", testView);
test("an early Pin it is held, and acted on once the run is known", testHeldThenActedOn);
test("an early Pin it goes through the same checks as a later one", testSameChecksAsLater);
test("an early Pin it is let go when the visitor types or leaves", testLetGo);
test("the other forms are never sent either", testOtherForms);
