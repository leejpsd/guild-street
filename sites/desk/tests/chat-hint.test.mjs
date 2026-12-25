// The chat box's hint while an agent works fits the box (12/25, on camera: "Add guidance while
// the"). Checks Guild Street's own change in shared/runtime-fixes/runtime/ui.js and every site's copy.
// The widths are a browser's: in Chrome at each box's font, "Add a note…" is 87px in the desk's box
// of 178px (251px at 390) and 92px in a member page's, 112px at its narrowest (390).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * No longer a hint than the narrowest box holds: about 12 letters at 17px in 112px.
 */
const LONGEST = 12;

const SITES = ["desk", "arbiter", "members/aiko", "members/jp", "members/mina", "members/tomas"];

/**
 * The runtime's own function for the box, run with stand-ins.
 */
async function hintWhile(site, active) {
  const source = await readFile(new URL(`../../${site}/runtime/ui.js`, import.meta.url), "utf8");
  const body = source.match(/\n {2}function setTurnInputState\(active\) \{[\s\S]*?\n {2}\}\n/)[0];
  const element = () => ({dataset: {}, classList: {toggle() {}}});
  const input = {placeholder: "Type a request…"};
  const set = new Function("inputBar", "sendBtn", "newChatBtn", "input", "idlePlaceholder", `${body}return setTurnInputState;`)(element(), element(), element(), input, "Type a request…");
  set(active);
  return input.placeholder;
}

test("while an agent works, every site's box says the short hint, and then its own again", async () => {
  for (const site of SITES) {
    const hint = await hintWhile(site, true);
    assert.equal(hint, "Add a note…", site);
    assert.ok([...hint].length <= LONGEST, `${site}: ${hint}`);
    assert.equal(await hintWhile(site, false), "Type a request…", site);
  }
});
