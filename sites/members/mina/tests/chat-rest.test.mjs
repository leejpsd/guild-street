// Copied from members/template/tests/chat-rest.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// What the chat shows while an answer is made and once it is there. The working line names the agent as
// the page does ("Eddy's agent is working…"), never by its id in the network or a tool's; and
// the log rests where the answer starts, not at its end. Checks Guild Street's own runtime changes in
// shared/runtime-fixes/runtime/turn-status.js and ui.js. How the log looks is seen in a browser only.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AssistantMount, MEMBER, MemberRules } from "./site_harness.mjs";
import { createTurnStatusController, statusTextForEvent } from "../runtime/turn-status.js";

const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
const published = manifest.networks[0].hocon.replace(/^\.\//, "").replace(/\.hocon$/, ".network.json");
const network = JSON.parse(await readFile(new URL(`../${published}`, import.meta.url), "utf8"));
const AGENTS = network.tools.filter((tool) => tool.instructions).map((tool) => tool.name);
const FRONT = `${MemberRules.shortName(MEMBER)}'s agent`;
const nameOf = (id) => AssistantMount.AGENT_NAMES[id] || "";

test("every agent of this site has a name for the chat, and the page gives them to the runtime", async () => {
  assert.ok(AGENTS.length > 0);
  for (const agent of AGENTS) {
    assert.ok(nameOf(agent), `${agent} has no name`);
  }
  assert.equal(nameOf(AGENTS[0]), FRONT);
  assert.match(await readFile(new URL("../site.js", import.meta.url), "utf8"), /booted\.engine\.agentNames = AssistantMount\.AGENT_NAMES;/);
  assert.match(await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8"), /nameOf: \(id\) => engine\.agentNames\?\.\[id\]/);
});

test("the working line says who is working, never an agent's or a tool's id", () => {
  const lines = [];
  const status = createTurnStatusController({nameOf: nameOf, show: (text) => lines.push(text), hide: () => lines.push("")});
  for (const agent of AGENTS) {
    const source = {agent: agent};
    for (const type of ["agent.started", "tool.started", "tool.progress", "tool.failed", "tool.completed", "agent.completed"]) {
      for (const tool of type.startsWith("tool.") ? [{name: "website_quote_work", kind: "website"}, {name: "render_cruse", kind: "presentation"}, {name: AGENTS.at(-1), kind: "agent"}] : [undefined]) {
        status.handle({type: type, source: source, tool: tool});
      }
    }
  }
  assert.deepEqual([...new Set(lines)], [`${FRONT} is working…`, `${FRONT} is putting the answer together…`]);
  status.handle({type: "turn.completed"});
  assert.equal(lines.at(-1), "");
  // another service keeps its own name, and a page that names nobody gets the runtime's own words
  assert.equal(statusTextForEvent({type: "tool.started", source: {agent: AGENTS[0]}, tool: {name: "harbor_inn", kind: "remote network"}}, nameOf), "Contacting Harbor Inn…");
  assert.equal(statusTextForEvent({type: "agent.started", source: {agent: "front_desk"}}), "Front Desk is working…");
});

test("the working line stays the log's last line, under a notice that came in meanwhile", async () => {
  const source = await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8");
  const element = () => ({dataset: {}, setAttribute() {}, append() {}, querySelector: () => ({})});
  const msgs = {children: [], scrollHeight: 0, get lastElementChild() {
    return this.children.at(-1) || null;
  }, appendChild(node) {
    this.children = [...this.children.filter((child) => child !== node), node];
  }};
  const show = source.match(/createTurnStatusController\(\{[\s\S]*?\n    (show\(text, event\) \{[\s\S]*?\n    \}),/)[1];
  const line = new Function("document", "msgs", `let turnStatus = null; return {${show}};`)({createElement: element}, msgs);
  line.show("The agent is working…", {type: "agent.started"});
  const [status] = msgs.children;
  msgs.appendChild({notice: true});
  line.show("The agent is working…", {type: "tool.completed"});
  assert.equal(msgs.children.length, 2);
  assert.equal(msgs.lastElementChild, status);
});

test("the log rests with the question at its top, or the answer when the question is long", async () => {
  const source = await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8");
  const rest = new Function(`${source.match(/\nfunction restAtAnswer[\s\S]*?\n}\n/)[0]}return restAtAnswer;`)();
  /** A log 300 px high with messages of these heights, 10 px apart, at its end; its top is 100 px down the window. */
  const log = (...heights) => {
    const all = heights.reduce((sum, height) => sum + height + 10, 0);
    let at = Math.max(0, all - 300);
    const msgs = {clientHeight: 300, getBoundingClientRect: () => ({top: 100}), get scrollTop() {
      return at;
    }, set scrollTop(to) {
      at = Math.max(0, Math.min(to, all - 300));
    }};
    const parts = heights.map((height, i) => ({getBoundingClientRect: () => ({top: 100 + heights.slice(0, i).reduce((sum, each) => sum + each + 10, 0) - at})}));
    return {msgs: msgs, parts: parts, top: (i) => parts[i].getBoundingClientRect().top - 100, end: Math.max(0, all - 300)};
  };
  // a short question and a long answer: both start in view
  const long = log(80, 40, 500);
  rest(long.msgs, long.parts[1], long.parts[2]);
  assert.deepEqual([long.top(1), long.top(2)], [8, 58]);
  // a long question: the answer's start is what is in view
  const asked = log(80, 160, 500);
  rest(asked.msgs, asked.parts[1], asked.parts[2]);
  assert.equal(asked.top(2), 8);
  // all of it fits: the log's end, as before
  const short = log(400, 40, 60);
  rest(short.msgs, short.parts[1], short.parts[2]);
  assert.equal(short.msgs.scrollTop, short.end);
  assert.ok(short.top(1) >= 0);
  assert.equal(source.match(/restAtAnswer\(msgs, question, answer\)\)/g).length, 1);
});
