// When the assistant itself cannot load, the page says why where the visitor is looking (QA
// 12/24): on the street under the field, and in the assistant's own line. The reason is this
// page's, never "No AI is on". The error is the runtime's real one, for the real network with one
// tool taken away.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AssistantMount } from "./site_harness.mjs";
import { Engine } from "../runtime/engine.js";
import { ModelAccess } from "../js/model-access.js";
import { StreetPanel } from "../js/street-panel.js";

const BASE = "https://this-site.test";
const EXAMPLE = "The recorded request.";

/**
 * The error the runtime gives when this site's files are as given.
 *
 * :param change: (network) => nothing: a change to the published network, or null to leave the
 *   manifest out.
 * :return: The error.
 */
async function loadError(change) {
  const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
  const network = JSON.parse(await read("guild_desk.network.json"));
  if (change) {
    change(network);
  }
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/agent-manifest.json") && change) {
      return new Response(await read("agent-manifest.json"), {status: 200});
    }
    return String(url).endsWith(".network.json") ? new Response(JSON.stringify(network), {status: 200}) : new Response("", {status: 404});
  };
  try {
    await new Engine({originUrl: BASE, byokKey: "demo"}).loadTop();
  } catch (error) {
    return error;
  } finally {
    globalThis.fetch = saved;
  }
  throw new Error("The engine loaded.");
}

/**
 * What the street says under its locked field.
 *
 * :param problem: AssistantMount.whyNot()'s answer, or null.
 * :param typed: What the visitor had typed.
 * :return: {line, links, kept}.
 */
async function street(problem, typed = "") {
  const decision = await ModelAccess.decide({engine: null, search: "", model: "", problem: problem});
  assert.deepEqual([decision.mode, decision.reason], ["recorded", "no-runtime"]);
  document.querySelector("#sheet-job").value = typed;
  document.querySelector("#job").value = typed;
  const panel = new StreetPanel({example: EXAMPLE});
  panel.setDecision(decision, EXAMPLE);
  const nodes = panel.lockedLine(typed ? StreetPanel.LOCKED_KEPT : StreetPanel.LOCKED);
  return {line: nodes[0], links: nodes.length - 1, kept: panel.message.textContent, note: ModelAccess.relayNote(decision)};
}

test("a mistake in the desk's own network is named, in both places", async () => {
  const problem = AssistantMount.whyNot(await loadError((network) => {
    network.tools.find((tool) => tool.name === "desk").tools.push("ledger");
  }));
  assert.deepEqual(problem, {kind: "network", detail: "this page's agent network has a mistake (Agent 'desk' references missing tool 'ledger')"});
  assert.doesNotMatch(problem.detail, /https?:|this-site|\.json/);
  const said = await street(problem);
  assert.equal(said.line, "This page's agent network has a mistake, so this replays a recording.");
  assert.equal(said.links, 0, "A key of your own does not help an assistant that is not there.");
  assert.doesNotMatch(said.note, /free AI is off/);
  const kept = await street(problem, "A logo for our bakery");
  assert.equal(kept.line, "This page's agent network has a mistake, so this can't run here.");
  assert.match(kept.kept, /^The assistant could not load, so this page cannot run your request\./);
});

test("a file that cannot be read, and any other error, are said without the address or the code", async () => {
  const missing = AssistantMount.whyNot(await loadError(null));
  assert.deepEqual(missing, {kind: "files", detail: "one of its files could not be read. Reload the page to try again"});
  assert.equal((await street(missing)).line, "The assistant's files could not be read, so this replays a recording.");
  for (const message of ["Failed to fetch dynamically imported module: https://x.test/runtime/index.js", "Importing a module script failed.", "Load failed"]) {
    assert.equal(AssistantMount.whyNot(new TypeError(message)).kind, "files", message);
  }
  const other = AssistantMount.whyNot(new TypeError("Cannot read properties of undefined (reading 'tools')"));
  assert.deepEqual(other, {kind: "error", detail: "it stopped with an error"});
  assert.equal((await street(other)).line, "The assistant stopped with an error, so this replays a recording.");
  // site.js itself did not load, so nothing could say why.
  assert.equal((await street(null)).line, "The assistant's files could not be read, so this replays a recording.");
});

test("an AI that is off is still said as before", async () => {
  const panel = new StreetPanel({example: EXAMPLE});
  panel.setDecision({mode: "recorded", model: "", reason: "relay-off"}, EXAMPLE);
  const nodes = panel.lockedLine(StreetPanel.LOCKED);
  assert.equal(nodes[0], "No AI is on, so this replays a recording. ");
  assert.equal(nodes[1].textContent, "Use your own AI");
});
