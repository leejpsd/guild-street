// Copied from members/template/tests/steps-used-up.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// A visitor's message whose agent uses up its steps ends in a sentence that says so, never in
// silence (spec section 6: an over-budget request gives a visible error). Checks Guild Street's
// own runtime fix in shared/runtime-fixes/runtime/runner.js. The runtime runs for real on this
// site's published network, with a scripted model that calls a tool every time.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { executeToolCalls } from "../runtime/runner.js";

/**
 * Turns whose agent calls a tool at every step.
 */
class StepsUsedUpTest {
  static BASE = "https://this-site.test";

  /**
   * What the chat shows after its warning sign (runtime/ui.js shows a failed turn's message).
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
    assert.deepEqual([run.status, run.error], ["error", StepsUsedUpTest.sentence("12 steps")]);
    assert.deepEqual(engine.history, []);
  }

  /**
   * An answer on the last step is an answer, and a model that sends nothing at all without
   * running out of steps is not said to have run out.
   */
  static async testOnlyWhenTheStepsRanOut() {
    const last = await StepsUsedUpTest.page(null, (count) => (count === 12 ? {content: "Done.", toolCalls: []} : StepsUsedUpTest.call("look_again")));
    assert.equal((await last.engine.runTurn("Hello")).text, "Done.");
    const empty = await StepsUsedUpTest.page(null, () => ({content: "", toolCalls: []}));
    assert.equal((await empty.engine.runTurn("Hello")).text, "");
    assert.ok(!empty.engine.trace.events.some((event) => event.kind === "step_limit"));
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
test("an answer on the last step, and an empty one, are not said to have run out of steps", StepsUsedUpTest.testOnlyWhenTheStepsRanOut);
test("each agent's steps are its own", StepsUsedUpTest.testEachAgentHasItsOwnSteps);
test("a partner's network keeps its empty answer, and the LangChain loop is covered too", StepsUsedUpTest.testPartnersAndTheOtherLoop);
