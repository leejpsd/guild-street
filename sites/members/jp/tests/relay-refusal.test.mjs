// Copied from members/template/tests/relay-refusal.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// Guild Street's model relay declines a chat it cannot serve (its allowance is used up, too
// many calls, not set up) with status 200 and one sentence as a chat reply, marked by its
// Guild-Relay-Limit header. This page's agent must never seem to say that sentence: the
// runtime treats the reply as the refusal it is (shared/runtime-fixes/). The runtime's model
// client runs for real against a stand-in relay; no LLM provider is called.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { LlmClient } from "../runtime/llm.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { Harness } from "./site_harness.mjs";

const SENTENCE = "Today's free allowance on Guild Street is used up. To keep going, connect your own AI account in ⚙ AI model settings.";

/**
 * A streamed chat reply that says SENTENCE.
 *
 * :param headers: Headers to add, such as Guild-Relay-Limit.
 * :return: The response.
 */
function chatReply(headers = {}) {
  const chunk = (delta, finish) => `data: ${JSON.stringify({object: "chat.completion.chunk", model: "guild-street-relay", choices: [{index: 0, delta: delta, finish_reason: finish}]})}\n\n`;
  return new Response(`${chunk({role: "assistant", content: SENTENCE}, null)}${chunk({}, "stop")}data: [DONE]\n\n`, {status: 200, headers: {"Content-Type": "text/event-stream; charset=utf-8", ...headers}});
}

/**
 * Run something with fetch answering every request with one reply.
 *
 * :param reply: () => Response.
 * :param run: (sent) => what to run; sent lists each request's init.
 * :return: What run returned.
 */
async function withReply(reply, run) {
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push(init);
    return reply();
  };
  try {
    return await run(sent);
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("the relay's marked reply is a refusal, never the agent's answer", async () => {
  await withReply(() => chatReply({"Guild-Relay-Limit": "daily-cap", "Retry-After": "3600"}), async (sent) => {
    const loaded = await Harness.load();
    const ctx = Harness.context(loaded, await Harness.registry(), null);
    const shown = [];
    ctx.onAnswerDelta = (text) => shown.push(text);
    ctx.llm = new LlmClient({baseUrl: loaded.manifest.llm_router.base_url, apiKey: "sk-test-VISITOR-KEY", trace: ctx.trace, publisherFunded: true});
    await assert.rejects(runAgent(ctx, loaded.network.findFrontMan(), "What work do you take?", null, []), (error) => error.message === SENTENCE);
    assert.equal(sent.length, 1, "The agent went on after the refusal.");
    assert.equal(sent[0].headers.Authorization, undefined, "The visitor's key went to the relay.");
    assert.deepEqual(shown, [], "The sentence was streamed as an answer.");
    const call = ctx.trace.events.find((event) => event.kind === "model_call" && event.phase === "end");
    assert.deepEqual([call.status, call.error, call.relayLimit, call.retryAfter], ["error", SENTENCE, "daily-cap", "3600"]);
  });
});

test("a reply without the header, and any reply on the visitor's own key, is an answer as before", async () => {
  for (const [headers, options] of [[{}, {publisherFunded: true}], [{"Guild-Relay-Limit": "daily-cap"}, {}]]) {
    const result = await withReply(() => chatReply(headers), () => new LlmClient({baseUrl: "https://router.test/v1", apiKey: "sk-test-VISITOR-KEY", trace: new TraceBus(), ...options}).chat({model: "test/model", messages: []}));
    assert.equal(result.content, SENTENCE);
  }
});
