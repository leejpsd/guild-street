// The wheel moves the page wherever the pointer rests: over the guildmaster's column, a member's chat
// and the "Open a shop" preview too, once what scrolls there has nothing more to scroll that way.
// `overscroll-behavior: contain` on the column and the preview kept the wheel to itself, also with
// nothing in it to scroll (a first rough film, 12/25: the page stood still under the wheel).
// How far the page goes is seen in a browser only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

/** A folder's style sheets, without their comments: [name, text]. */
function sheets(folder) {
  const at = new URL(folder, import.meta.url);
  return readdirSync(at).filter((name) => name.endsWith(".css"))
    .map((name) => [folder + name, readFileSync(new URL(name, at), "utf8").replace(/\/\*[^]*?\*\//g, "")]);
}

test("no part of the page keeps the wheel to itself", () => {
  const all = [...sheets("../"), ...sheets("../street/"), ...sheets("../../../members/template/")];
  assert.ok(all.some(([, css]) => /\.preview-scroll \{[^}]*overflow: auto/.test(css)));
  assert.ok(all.some(([, css]) => /#assistant \{[^}]*max-height: calc\(100vh - 32px\); overflow: auto/.test(css)));
  for (const [name, css] of all) {
    assert.doesNotMatch(css, /overscroll-behavior(?:-y|-block)?:\s*(?!auto)/, name);
  }
});
