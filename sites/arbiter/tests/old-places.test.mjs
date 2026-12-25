// The places the visitor's page had before the developers' parts got a page of their own
// (js/old-places.js): every link to one still arrives, and nothing that was linked to is lost.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEVELOPERS_HTML, PAGE_HTML, SITE } from "./site_harness.mjs";

const SCRIPT = await readFile(new URL("js/old-places.js", SITE), "utf8");
const ids = (html) => new Set([...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/ id="([^"]+)"/g)].map((match) => match[1]));

/**
 * The sections and headings the one page had up to 12/25, and where each is now.
 */
const SECTIONS = {
  "index.html": ["try", "assistant"],
  "developers.html": ["developers", "how", "learn", "sell", "agent", "page", "receipts", "compare", "trust"],
};

/**
 * Open the page at an address, as the browser runs the script.
 *
 * :param hash: The address's place, with its "#".
 * :return: Where the script sent the browser, one entry each time, and a way to change the place.
 */
function open(hash) {
  const went = [];
  const on = {};
  const location = {hash: hash, replace: (to) => went.push(to)};
  new Function("location", "window", SCRIPT)(location, {addEventListener: (name, handler) => {
    on[name] = handler;
  }});
  return {went: went, go: (next) => {
    location.hash = next;
    on.hashchange();
  }};
}

test("a link to a place that moved opens the developers' page at it, in place of this one", () => {
  for (const id of SECTIONS["developers.html"]) {
    assert.deepEqual(open(`#${id}`).went, [`developers.html#${id}`]);
  }
  const page = open("");
  page.go("#learn");
  assert.deepEqual(page.went, ["developers.html#learn"]);
});

test("a link to the page, to a place still on it or to none stays", () => {
  for (const hash of ["", "#", "#nowhere", ...SECTIONS["index.html"].map((id) => `#${id}`)]) {
    assert.deepEqual(open(hash).went, [], hash);
  }
});

test("every place that moved is on the developers' page and on no other", () => {
  const moved = [.../MOVED = new Set\(\[([\s\S]*?)\]\)/.exec(SCRIPT)[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const [here, there] = [ids(PAGE_HTML), ids(DEVELOPERS_HTML)];
  assert.ok(SECTIONS["developers.html"].every((id) => moved.includes(id)));
  assert.ok(SECTIONS["index.html"].every((id) => here.has(id)));
  for (const id of moved) {
    assert.ok(there.has(id) && !here.has(id), id);
  }
  assert.match(PAGE_HTML, /<body class="hall">\s*<script src="js\/old-places\.js"><\/script>/);
});
