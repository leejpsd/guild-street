// The seal tool's page has no script inside it (a content security policy can then refuse every
// inline script), and the file that took its place still brings the visitor to a step that opens.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { SITE } from "./site_harness.mjs";

const { SealSteps } = await import("../js/seal-steps.js");
const page = (await readFile(new URL("seal.html", SITE), "utf8")).replace(/<!--[\s\S]*?-->/g, "");

test("seal.html has no inline script, handler or style, and its scripts are this site's own files", async () => {
  const scripts = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map((script) => /src="([^"]+)"/.exec(script[1])?.[1]), ["js/pixel-scale.js", "js/seal-tool.js", "js/seal-steps.js"]);
  for (const [, attributes, inside] of scripts) {
    assert.equal(inside.trim(), "");
    assert.match(attributes, /type="module"/);
    await access(new URL(/src="([^"]+)"/.exec(attributes)[1], SITE));
  }
  assert.doesNotMatch(page, /<[^>]*\s(?:on[a-z]+|style)\s*=/i);
  assert.doesNotMatch(page, /<style\b|javascript:/i);
});

test("a step that opens gets the focus on its heading and comes into view; one that closes does not", async () => {
  const watched = [];
  const calls = [];
  const panels = Object.fromEntries(SealSteps.IDS.map((id) => {
    const heading = {tabIndex: 0, focus: (options) => calls.push([id, "focus", options])};
    return [id, {hidden: true, heading: heading, querySelector: (selector) => (selector === "h2" ? heading : null), scrollIntoView: (options) => calls.push([id, "scroll", options])}];
  }));
  const [observer, view, byId] = [globalThis.MutationObserver, globalThis.window, document.getElementById];
  let reduce = false;
  globalThis.MutationObserver = class {
    constructor(changed) {
      this.changed = changed;
    }
    observe(panel, options) {
      watched.push({panel: panel, options: options, changed: this.changed});
    }
  };
  globalThis.window = {matchMedia: () => ({matches: reduce})};
  document.getElementById = (id) => panels[id];
  try {
    SealSteps.start();
    assert.deepEqual(watched.map((entry) => entry.panel), [panels.terms, panels.sealed]);
    assert.deepEqual(watched[0].options, {attributes: true, attributeFilter: ["hidden"]});
    watched[0].changed();
    assert.deepEqual(calls, []);
    panels.terms.hidden = false;
    watched[0].changed();
    assert.deepEqual(calls.splice(0), [["terms", "focus", {preventScroll: true}], ["terms", "scroll", {block: "start", behavior: "smooth"}]]);
    assert.equal(panels.terms.heading.tabIndex, -1);
    reduce = true;
    panels.sealed.hidden = false;
    watched[1].changed();
    assert.deepEqual(calls.at(-1), ["sealed", "scroll", {block: "start", behavior: "auto"}]);
  } finally {
    [globalThis.MutationObserver, globalThis.window, document.getElementById] = [observer, view, byId];
  }
  // the page has both steps, closed, each with its heading
  for (const id of SealSteps.IDS) {
    assert.match(page, new RegExp(`<section id="${id}"[^>]* hidden>\\s*<h2 `));
  }
});
