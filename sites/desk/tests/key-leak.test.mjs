// The visitor's key never reaches the chat or the trace when an AI provider repeats it in
// an error reply (upstream PR #213, laid on in shared/runtime-fixes/). The runtime's model
// client runs for real against a stand-in provider; no LLM provider is called. The desk
// also checks that its published recording holds no key.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LlmClient } from "../runtime/llm.js";
import { ProviderHttpError } from "../runtime/provider-http-error.js";
import { TraceBus } from "../runtime/trace.js";

/**
 * Model calls that fail at a provider which repeats the key it was sent.
 */
class KeyLeakTest {
  /**
   * A fake key: never a real one.
   */
  static KEY = "sk-test-VISITOR-KEY-0000-1111-2222";

  /**
   * Make one model call that the stand-in provider refuses.
   *
   * :param reply: (headers) => Response, the provider's answer; headers are the request's.
   * :param options: More LlmClient options, such as publisherFunded.
   * :return: {error, trace, sent}: the error the call threw, the whole trace as the
   *   runtime exports it (agent-trace.json), and the request headers the provider got.
   */
  static async failedCall(reply, options = {}) {
    const trace = new TraceBus();
    const client = new LlmClient({baseUrl: "https://router.test/v1", apiKey: KeyLeakTest.KEY, trace: trace, ...options});
    const realFetch = globalThis.fetch;
    let sent = null;
    globalThis.fetch = async (url, init) => {
      sent = init.headers;
      return reply(init.headers);
    };
    let error = null;
    try {
      await client.chat({model: "test/model", messages: [{role: "user", content: "Hello"}], origin: "test"});
    } catch (caught) {
      error = caught;
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.ok(error, "The call should fail.");
    return {error: error, trace: JSON.stringify(trace.export()), sent: sent};
  }

  /**
   * Say whether a text holds the key.
   *
   * :param text: Any text.
   * :return: True when the key is in it.
   */
  static leaks(text) {
    return String(text).includes(KeyLeakTest.KEY);
  }

  /**
   * A 401 whose JSON message repeats the key: the chat's message and the trace say
   * "[key removed]" where the key was, and hold the key nowhere.
   */
  static async testJsonErrorRepeatsKey() {
    const run = await KeyLeakTest.failedCall(() => new Response(
      JSON.stringify({error: {message: `Invalid API key: ${KeyLeakTest.KEY}`}}),
      {status: 401, headers: {"Content-Type": "application/json"}},
    ));
    assert.equal(run.sent.Authorization, `Bearer ${KeyLeakTest.KEY}`, "The provider should get the key, or the test proves nothing.");
    assert.equal(run.error.message,
      "The AI provider at router.test did not accept the key (HTTP 401). "
      + "Check the key in ⚙ AI model settings. It said: \"Invalid API key: [key removed]\"");
    assert.ok(!KeyLeakTest.leaks(run.error.message), "The chat's message holds the key.");
    assert.ok(!KeyLeakTest.leaks(run.error.body), "The error's body holds the key.");
    assert.ok(run.trace.includes("Invalid API key: [key removed]"), "The trace should keep the reply, without the key.");
    assert.ok(!KeyLeakTest.leaks(run.trace), "agent-trace.json holds the key.");
  }

  /**
   * A long plain-text reply that repeats the key twice, past the chat's 160 characters:
   * the trace keeps the reply, with neither copy of the key.
   */
  static async testPlainTextRepeatsKeyTwice() {
    const text = `Upstream refused key ${KeyLeakTest.KEY}. ${"x".repeat(300)} Again: ${KeyLeakTest.KEY}`;
    const run = await KeyLeakTest.failedCall(() => new Response(text, {status: 500, headers: {"Content-Type": "text/plain"}}));
    assert.ok(!KeyLeakTest.leaks(run.error.message), "The chat's message holds the key.");
    assert.ok(!KeyLeakTest.leaks(run.error.body), "The error's body holds the key.");
    assert.equal(run.error.body.split("[key removed]").length, 3, "Both copies of the key should be removed.");
    assert.ok(!KeyLeakTest.leaks(run.trace), "agent-trace.json holds the key.");
  }

  /**
   * A reply that is only the key, in a 403 and a 429: nothing of it is left.
   */
  static async testReplyIsTheKey() {
    for (const status of [403, 429]) {
      const run = await KeyLeakTest.failedCall(() => new Response(JSON.stringify({error: KeyLeakTest.KEY}), {status: status, headers: {"Content-Type": "application/json"}}));
      assert.ok(!KeyLeakTest.leaks(run.error.message), `HTTP ${status}: the chat's message holds the key.`);
      assert.ok(!KeyLeakTest.leaks(run.trace), `HTTP ${status}: agent-trace.json holds the key.`);
    }
  }

  /**
   * A publisher-funded router gets no key, so there is nothing to remove: its reply is
   * kept as it came.
   */
  static async testFundedRouterKeepsReply() {
    const run = await KeyLeakTest.failedCall(() => new Response(JSON.stringify({error: {message: "Busy"}}), {status: 503, headers: {"Content-Type": "application/json"}}), {publisherFunded: true});
    assert.equal(run.sent.Authorization, undefined);
    assert.equal(run.error.body, JSON.stringify({error: {message: "Busy"}}));
    assert.equal(ProviderHttpError.fromReply(401, "no key here", "https://router.test/v1").body, "no key here");
    assert.equal(ProviderHttpError.fromReply(401, "no key here", "https://router.test/v1", "").body, "no key here");
  }

  /**
   * The recorded run the desk publishes (recordings/scene-one.json) was made from real runs
   * on the owner's key. It carries the AI's words and the sites' answers only: no header,
   * no key field and nothing shaped like a key.
   */
  static async testRecordingHoldsNoKey() {
    const text = await readFile(new URL("../recordings/scene-one.json", import.meta.url), "utf8");
    for (const pattern of [/Authorization/i, /Bearer\s/, /api_?key/i, /keySource/, /\bsk-[A-Za-z0-9_-]{16,}/, /\botk_[A-Za-z0-9_-]{8,}/]) {
      assert.doesNotMatch(text, pattern, `recordings/scene-one.json has text like ${pattern}.`);
    }
  }
}

test("a provider's JSON error that repeats the key: neither the chat nor the trace holds it", KeyLeakTest.testJsonErrorRepeatsKey);
test("a long plain-text error that repeats the key twice: the trace holds neither copy", KeyLeakTest.testPlainTextRepeatsKeyTwice);
test("an error reply that is only the key leaves nothing of it", KeyLeakTest.testReplyIsTheKey);
test("a publisher-funded router's error is kept as it came", KeyLeakTest.testFundedRouterKeepsReply);
test("the published recording holds no key, header or key field", KeyLeakTest.testRecordingHoldsNoKey);
