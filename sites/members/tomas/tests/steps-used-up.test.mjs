// Copied from members/template/tests/steps-used-up.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// A visitor's message never ends in silence (spec section 6: an over-budget request gives a
// visible error): when the agent uses up its steps, or the model sends back an empty answer, the
// chat gets a notice that says which. Checks Guild Street's own runtime fixes in
// shared/runtime-fixes/runtime/runner.js and ui.js. The runtime runs for real on this site's
// published network, with a scripted model.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { executeToolCalls } from "../runtime/runner.js";

/**
 * Turns that end without an answer.
 */
class StepsUsedUpTest {
  static BASE = "https://this-site.test";

  /**
   * What the chat's notice says when the steps ran out (runtime/ui.js showStop()).
   *
   * :param steps: The step limit.
   * :return: The sentence.
   */
  static sentence(steps) {
    return `The assistant used up its ${steps} for this message and stopped before it could answer, so ask again or send a shorter request.`;
  }

  /**
   * Make an engine on a network, with a scripted model.
   *
   * :param network: The network's config, or null for this site's published one.
   * :param reply: (call number, request) => the model's reply {content, toolCalls}.
   * :return: {engine, calls}: calls counts the model's calls.
   */
  static async page(network, reply) {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const published = manifest.networks[0];
    const config = network || JSON.parse(await readFile(new URL(`../${published.hocon.replace(/^\.\//, "").replace(/\.hocon$/, ".network.json")}`, import.meta.url), "utf8"));
    const calls = {count: 0};
    const llm = {baseUrl: "https://router.test/v1", chat: async (request) => {
      calls.count += 1;
      return reply(calls.count, request);
    }};
    const engine = new Engine({originUrl: StepsUsedUpTest.BASE, byokKey: "demo"});
    engine.top = {network: new AgentNetwork(config, published.name), base: StepsUsedUpTest.BASE, manifest: manifest, llm: llm};
    engine.userRouter = {baseUrl: llm.baseUrl, mock: false, publisherFunded: false};
    return {engine: engine, calls: calls, config: config};
  }

  /**
   * A reply that calls one tool.
   *
   * :param name: The tool.
   * :param args: Its arguments.
   * :return: The reply.
   */
  static call(name, args = {}) {
    return {content: "Let me look that up.", toolCalls: [{id: "call-1", type: "function", function: {name: name, arguments: JSON.stringify(args)}}]};
  }

  /**
   * On the site's own network the turn fails with the sentence, after exactly the published
   * number of model calls. The trace keeps the reason, no agent is shown as having answered,
   * and the conversation the next message carries holds no empty answer.
   */
  static async testTheSiteSaysSo() {
    const {engine, calls, config} = await StepsUsedUpTest.page(null, () => StepsUsedUpTest.call("look_again"));
    const events = [];
    await assert.rejects(async () => {
      for await (const event of engine.streamTurn("Tell me everything.")) {
        events.push(event.type);
      }
    }, {message: StepsUsedUpTest.sentence(`${config.max_steps} steps`)});
    assert.equal(config.max_steps, 12);
    assert.equal(calls.count, 12);
    assert.ok(!events.includes("turn.completed") && !events.includes("agent.completed"), events.join(" "));
    const note = engine.trace.events.find((event) => event.kind === "step_limit");
    assert.deepEqual([note.phase, note.agent, note.maxSteps], ["note", engine.top.network.findFrontMan(), 12]);
    const run = engine.trace.events.find((event) => event.kind === "run" && event.phase === "end");
    assert.deepEqual([run.status, run.error, run.noAnswer, run.maxSteps], ["error", StepsUsedUpTest.sentence("12 steps"), "steps", 12]);
    assert.deepEqual(engine.history, []);
  }

  /**
   * An answer on the last step is an answer, and a model that sends nothing at all without
   * running out of steps is not said to have run out: its answer came back empty. That is
   * asked for once, never again by itself, and the conversation keeps no empty answer.
   */
  static async testOnlyWhenTheStepsRanOut() {
    const last = await StepsUsedUpTest.page(null, (count) => (count === 12 ? {content: "Done.", toolCalls: []} : StepsUsedUpTest.call("look_again")));
    assert.equal((await last.engine.runTurn("Hello")).text, "Done.");
    for (const nothing of ["", " \n ", null]) {
      const {engine, calls} = await StepsUsedUpTest.page(null, () => ({content: nothing ?? "", toolCalls: []}));
      await assert.rejects(engine.runTurn("Hello"), {message: "The assistant's answer came back empty, so ask again.", stopTitle: "No answer"});
      assert.equal(calls.count, 1);
      assert.deepEqual(engine.trace.events.filter((event) => /^(step_limit|empty_answer)$/.test(event.kind)).map((event) => [event.kind, event.agent]), [["empty_answer", engine.top.network.findFrontMan()]]);
      const run = engine.trace.events.find((event) => event.kind === "run" && event.phase === "end");
      assert.deepEqual([run.status, run.noAnswer, run.maxSteps], ["error", "empty", undefined]);
      assert.deepEqual(engine.history, []);
    }
  }

  /**
   * When a write of this page went through before the empty message, the notice says only that
   * the closing words are missing, never to ask again for what is there. A write the site
   * refused, or a read, changed nothing.
   */
  static async testAfterAChange() {
    for (const [effect, result, message, title] of [
      ["write", {ok: true}, "The assistant's last message came back empty. What it changed on this page stays.", "No closing words"],
      ["write", {ok: false, reason: "No."}, "The assistant's answer came back empty, so ask again.", "No answer"],
      ["read", {ok: true}, "The assistant's answer came back empty, so ask again.", "No answer"],
    ]) {
      const {engine} = await StepsUsedUpTest.page({tools: [{name: "front", function: {description: "Front."}, instructions: "Answer.", tools: []}]}, (count) => (count === 1 ? StepsUsedUpTest.call("website_note_it") : {content: "", toolCalls: []}));
      let ran = 0;
      engine.onActionNotice = () => null;
      engine.top.manifest = {...engine.top.manifest, actions: {agentTools: ["note_it"]}};
      engine.actions.register({base: engine.top.base, network: engine.top.network.name}, {name: "note_it", description: "Notes it.", inputSchema: {type: "object", properties: {}}, effect: effect}, () => {
        ran += 1;
        return result;
      });
      await assert.rejects(engine.runTurn("Hello"), {message: message, stopTitle: title});
      assert.equal(ran, 1);
    }
  }

  /**
   * A form the agent made is the answer: an empty text beside it is not a turn without one.
   */
  static async testAFormIsAnAnswer() {
    const form = '```cruse-ui\n{"version": 1, "components": [{"kind": "form", "title": "One thing", "schema": {"type": "object", "properties": {"name": {"type": "string"}}}}]}\n```';
    const {engine} = await StepsUsedUpTest.page(null, () => ({content: form, toolCalls: []}));
    const result = await engine.runTurn("Hello");
    assert.deepEqual([result.text, result.presentation.components.length], ["", 1]);
    assert.ok(!engine.trace.events.some((event) => event.kind === "empty_answer"));
  }

  /**
   * The notice in the chat (runtime/ui.js showStop()): a status with a class of its own, on the
   * page before its words are, with the turn's title over its sentence and no warning sign. An
   * error with no title of its own, such as a provider's, gets "No answer"; words the page put
   * in first stay.
   */
  static async testTheNotice() {
    const source = await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8");
    assert.equal(source.match(/showStop\(msgs, err\);/g).length, 1);
    const element = (tag) => ({tag: tag, children: [], attributes: {}, own: "", append(...nodes) {
      this.children.push(...nodes);
    }, get firstChild() {
      return this.children[0] || null;
    }, setAttribute(name, value) {
      this.attributes[name] = value;
    }, set textContent(text) {
      this.children = text ? [text] : [];
    }, get textContent() {
      return this.children.map((node) => (typeof node === "string" ? node : node.textContent)).join("");
    }});
    const waiting = [];
    const show = new Function("document", "setTimeout", `${source.match(/\nfunction addBubble[\s\S]*?\n}\n/)[0]}${source.match(/\nfunction showStop[\s\S]*?\n}\n/)[0]}return showStop;`)({createElement: element}, (run) => waiting.push(run));
    for (const [error, words] of [[Object.assign(new Error("Why."), {stopTitle: "Stopped"}), "Stopped Why."], [new Error("Refused."), "No answer Refused."]]) {
      const list = {children: [], scrollTop: 0, scrollHeight: 9, appendChild(node) {
        this.children.push(node);
      }};
      show(list, error);
      const [notice] = list.children;
      assert.deepEqual([notice.className, notice.attributes.role, notice.textContent], ["ns-msg bot ns-stop", "status", ""]);
      waiting.pop()();
      assert.equal(notice.textContent, words);
      assert.deepEqual([notice.children[0].tag, notice.children[0].className, list.scrollTop], ["strong", "ns-stop-title", 9]);
      show(list, error);
      list.children[1].textContent = "The page's own words.";
      waiting.pop()();
      assert.equal(list.children[1].textContent, "The page's own words.");
    }
  }

  /**
   * A network of two agents, the front one with 2 steps and its helper with 1.
   */
  static PAIR = {
    max_steps: 2,
    tools: [
      {name: "front", function: {description: "Front."}, instructions: "Answer.", tools: ["helper"]},
      {name: "helper", function: {description: "Helps."}, instructions: "Help.", max_steps: 1},
    ],
  };

  /**
   * Another agent's steps are its own: when a helper runs out, the front agent goes on and can
   * still answer, and the trace names the helper. The helper's rounds never count as the front
   * agent's, and a limit of one is written in the singular.
   */
  static async testEachAgentHasItsOwnSteps() {
    const page = await StepsUsedUpTest.page(StepsUsedUpTest.PAIR, (count) => [StepsUsedUpTest.call("helper", {request: "help"}), StepsUsedUpTest.call("look_again"), {content: "The helper did not answer.", toolCalls: []}][count - 1]);
    assert.equal((await page.engine.runTurn("Hello")).text, "The helper did not answer.");
    assert.deepEqual(page.engine.trace.events.filter((event) => event.kind === "step_limit").map((event) => [event.agent, event.maxSteps]), [["helper", 1]]);
    const one = await StepsUsedUpTest.page({...StepsUsedUpTest.PAIR, max_steps: 1}, () => StepsUsedUpTest.call("look_again"));
    await assert.rejects(one.engine.runTurn("Hello"), {message: StepsUsedUpTest.sentence("1 step")});
  }

  /**
   * A network another site called keeps its contract: an empty text, for the caller to explain
   * (sites/desk/js/member-calls.js). The caller's step limit holds. The other loop the runtime
   * has (LangChain, ?runner=langchain) is covered by the same check.
   */
  static async testPartnersAndTheOtherLoop() {
    const {engine} = await StepsUsedUpTest.page({...StepsUsedUpTest.PAIR, max_steps: 50}, () => StepsUsedUpTest.call("look_again"));
    const { runAgent } = await import("../runtime/runner.js");
    const ctx = engine._makeCtx({network: engine.top.network, base: engine.top.base, manifest: engine.top.manifest, llm: engine.top.llm, slyData: {}, chain: [], composition: null, isTop: false});
    ctx.maxSteps = 3;
    assert.equal((await runAgent(ctx, "front", "Hello", null, [])).text, "");
    assert.deepEqual(engine.trace.events.filter((event) => event.kind === "step_limit").map((event) => event.maxSteps), [3]);
    const other = await StepsUsedUpTest.page(StepsUsedUpTest.PAIR, null);
    other.engine.agentRunner = async (local, agent, text, span, chain, helpers) => {
      assert.equal(helpers.executeToolCalls, executeToolCalls);
      for (let step = 0; step < 2; step += 1) {
        await helpers.executeToolCalls(local, [{id: "call-1", name: "look_again", args: {}, entry: undefined}], span, chain);
      }
      return "";
    };
    await assert.rejects(other.engine.runTurn("Hello"), {message: StepsUsedUpTest.sentence("2 steps")});
  }
}

test("a message that uses up the agent's steps ends in a sentence that says so", StepsUsedUpTest.testTheSiteSaysSo);
test("an answer on the last step is one, and an empty one is said to be empty, not out of steps", StepsUsedUpTest.testOnlyWhenTheStepsRanOut);
test("after a change to the page an empty message only lacks its closing words", StepsUsedUpTest.testAfterAChange);
test("a form without words is an answer", StepsUsedUpTest.testAFormIsAnAnswer);
test("the chat shows a notice of its own shape, as a status", StepsUsedUpTest.testTheNotice);
test("each agent's steps are its own", StepsUsedUpTest.testEachAgentHasItsOwnSteps);
test("a partner's network keeps its empty answer, and the LangChain loop is covered too", StepsUsedUpTest.testPartnersAndTheOtherLoop);
