// An answer that breaks off is not an answer: when the model's stream ends without its end, says
// that it failed, or loses its connection, the call fails (runtime/llm.js, AnswerBrokeOff). A card
// once said "Answer stands" over half a sentence, and a tool ran with half its arguments. The
// visitor is told, what a turn changed stays, and nothing is sent again by itself.
// Guild Street's own change in shared/runtime-fixes/. The runtime runs for real on this site's
// published network; only the provider's reply is made up.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { AnswerBrokeOff, LlmClient } from "../runtime/llm.js";
import { TraceBus } from "../runtime/trace.js";
import { App, AssistantMount, DeskHarness } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";
import { ModelAccess } from "../js/model-access.js";

const event = (delta, finish = null) => `data: ${JSON.stringify({model: "m", choices: [{index: 0, delta: delta, finish_reason: finish}]})}\n\n`;
const HALF = event({role: "assistant", content: "The copy package is $540. I d"});
const TOOL = event({tool_calls: [{index: 0, id: "c1", function: {name: "website_quote_work", arguments: "{\"packageId\":\"co"}}]});
const DONE = "data: [DONE]\n\n";

/**
 * Run something while the provider answers with these pieces, one reply after another.
 *
 * :param replies: One list of pieces per call; an Error among them breaks the connection there.
 * :param use: (asked) => a promise, with asked() the number of calls made.
 */
async function withReplies(replies, use) {
  const before = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async () => {
    const pieces = [...replies[Math.min(asked, replies.length - 1)]];
    asked += 1;
    return new Response(new ReadableStream({
      pull(controller) {
        const piece = pieces.shift();
        if (piece === undefined) {
          controller.close();
        } else if (piece instanceof Error) {
          controller.error(piece);
        } else {
          controller.enqueue(new TextEncoder().encode(piece));
        }
      },
    }), {status: 200, headers: {"Content-Type": "text/event-stream"}});
  };
  try {
    return await use(() => asked);
  } finally {
    globalThis.fetch = before;
  }
}

const chat = (trace, more = {}) => new LlmClient({baseUrl: "https://router.test/v1", apiKey: "k", trace: trace, ...more}).chat({model: "m", messages: [{role: "user", content: "hi"}]});

test("a stream without its end is a failed call, whatever it held; one with either sign of an end is whole", async () => {
  const lost = new TypeError("network error");
  for (const [name, pieces] of Object.entries({
    "closed in a sentence": [HALF], "closed in a tool's arguments": [TOOL], "closed before a word": [],
    "the connection lost": [HALF, lost], "the relay's error event": [HALF, "\n\ndata: {\"error\":{\"message\":\"broke off\",\"code\":502}}\n\n"],
    "an error event, then [DONE]": [HALF, "data: {\"error\":{\"message\":\"overloaded\"}}\n\n", DONE], "finish_reason error": [HALF, event({}, "error"), DONE],
  })) {
    for (const publisherFunded of [true, false]) {
      const trace = new TraceBus();
      await withReplies([pieces], () => assert.rejects(chat(trace, {publisherFunded: publisherFunded}), (error) => error.brokeOff === true && error.message === AnswerBrokeOff.MESSAGE, name));
      const [span] = trace.spans.values();
      assert.deepEqual([span.status, span.brokeOff, span.httpStatus, span.relayLimit], ["error", true, undefined, undefined], name);
    }
  }
  for (const [pieces, finish] of [[[HALF, event({}, "stop"), DONE], "stop"], [[HALF, event({content: "o."}, "stop")], "stop"], [[HALF, event({}, "length"), DONE], "length"], [[HALF, DONE], null]]) {
    const result = await withReplies([pieces], () => chat(new TraceBus()));
    assert.deepEqual([result.finishReason, result.content.startsWith("The copy package is $540. I d")], [finish, true]);
  }
});

/**
 * An engine on this site's published network, with the real model client.
 */
async function page() {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const [published] = manifest.networks;
  const config = JSON.parse(await readFile(new URL(`../${published.hocon.replace(/^\.\//, "").replace(/\.hocon$/, ".network.json")}`, import.meta.url), "utf8"));
  const engine = new Engine({originUrl: "https://this-site.test", byokKey: "k"});
  const llm = new LlmClient({baseUrl: "https://router.test/v1", apiKey: "k", trace: engine.trace});
  engine.top = {network: new AgentNetwork(config, published.name), base: "https://this-site.test", manifest: manifest, llm: llm};
  engine.userRouter = {baseUrl: llm.baseUrl, mock: false, publisherFunded: false};
  return engine;
}

test("the visitor's own message ends in a sentence that says so, asked once, and the conversation keeps no half answer", async () => {
  const engine = await page();
  await withReplies([[HALF]], async (asked) => {
    await assert.rejects(engine.runTurn("How much is a small copy package?"), {message: "The AI's answer broke off before its end, so send your message again.", stopTitle: "Answer broke off"});
    assert.equal(asked(), 1);
  });
  assert.deepEqual(engine.history, []);
  assert.equal([...engine.trace.spans.values()].find((span) => span.kind === "run").noAnswer, "broken");
});

test("what the turn had changed stays, and the sentence says to look at it first", async () => {
  const engine = await page();
  let ran = 0;
  engine.onActionNotice = () => ({done: () => {}});
  engine.actions.register({base: engine.top.base, network: engine.top.network.name}, {
    name: "set_thing", description: "Set it.", inputSchema: {type: "object", properties: {}}, effect: "write", availability: "local-only", execute: async () => { ran += 1; return {ok: true}; },
  });
  engine.top.manifest = {...engine.top.manifest, actions: {...engine.top.manifest.actions, agentTools: ["set_thing"]}};
  const write = [event({tool_calls: [{index: 0, id: "c1", function: {name: "website_set_thing", arguments: "{}"}}]}, "tool_calls"), DONE];
  await withReplies([write, [HALF]], async (asked) => {
    await assert.rejects(engine.runTurn("Set it."), {message: "The AI's answer broke off before its end. What it changed on this page stays, so look at that before you send your message again."});
    assert.deepEqual([asked(), ran], [2, 1]);
  });
});

test("a member's agent whose answer broke off is asked once more by itself; broken again, the card says so", async () => {
  const real = LlmClient.prototype.chat;
  FakeWeb.install();
  LlmClient.prototype.chat = real;
  DeskEngine.useScriptedMembers();
  const members = globalThis.fetch;
  const mina = MemberFixtures.member("mina");
  const whole = [event({role: "assistant", content: mina.answer}, "stop"), DONE];
  for (const [replies, asked, verdict] of [[[[HALF], whole], 2, "stands"], [[[HALF]], 2, "no_answer"]]) {
    const engine = await DeskEngine.start();
    AssistantMount.calls.readBridge = DeskEngine.bridge([]);
    let calls = 0;
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith("https://router.test/")) {
        return members(url, init);
      }
      const pieces = replies[Math.min(calls, replies.length - 1)];
      calls += 1;
      return new Response(pieces.join(""), {status: 200, headers: {"Content-Type": "text/event-stream"}});
    };
    try {
      App.page.recordRequest({request: "A landing page", deadline: MemberFixtures.DEADLINE});
      App.page.setWorkPackages(MemberFixtures.PACKAGES);
      App.page.findCandidates();
      [...App.page.selected].forEach((entry) => App.page.selectMember(entry.handle, false));
      App.page.selectMember("mina", true);
      document.getElementById("ask-button").dispatch("click");
      await App.page.finished;
      const answer = App.page.round.memberOf("mina");
      assert.deepEqual([calls, answer.status], [asked, verdict]);
      if (verdict === "no_answer") {
        assert.equal(answer.problem, "The AI's answer for their agent broke off before its end, though this page asked again. Ask once more in a moment.");
      }
      // The AI is there: the board does not say that it cannot be reached.
      const failed = engine.trace.events.find((each) => each.kind === "model_call" && each.phase === "end" && each.status === "error");
      assert.equal(ModelAccess.relayRefused(failed, {mode: "live", reason: "relay"}), false);
      assert.equal(ModelAccess.relayRefused({...failed, brokeOff: undefined}, {mode: "live", reason: "relay"}), true);
    } finally {
      globalThis.fetch = members;
    }
  }
  assert.match(App.noAnswerText({reason: "broken"}), /^The guildmaster's answer broke off before its end, so no packages were added\./);
  DeskHarness.clearBoard();
});
