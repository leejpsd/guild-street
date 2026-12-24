// Which sites the desk's own page code may call, and that agent-manifest.json says so: the
// directory's members under the closed policy's allowed_peers; a shop the visitor brings
// under peer_policy.visitor_brought; nothing else, whatever asked for it. The board's
// approval is the consent for each call, in every round.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The members are scripted (tests/member_fixtures.mjs); the runtime and the page code are
// the real ones.
import assert from "node:assert/strict";
import test from "node:test";
import { AssistantMount, BASE } from "./site_harness.mjs";
import { DeskEngine, FakeWeb } from "./member_fixtures.mjs";
import { Directory } from "../js/directory.js";

FakeWeb.install();
DeskEngine.useScriptedMembers();

/**
 * Calls made through the board's connector.
 */
class PeerCallsTest {
  static KENJI = "https://kenji.example/kenji_agent";

  static SENTENCE = "Can you take a small translation package (Japanese version) due 2026-12-15?";

  /**
   * Start an engine whose manifest lists every scripted member but Kenji.
   *
   * :return: {engine, calls}.
   */
  static async page() {
    const engine = await DeskEngine.start();
    engine.top.manifest = {...engine.top.manifest, allowed_peers: engine.top.manifest.allowed_peers.filter((origin) => origin !== "https://kenji.example")};
    DeskEngine.cards = [];
    FakeWeb.fetched.length = 0;
    return {engine: engine, calls: AssistantMount.calls};
  }

  /**
   * Ask Kenji's agent and wait for the call to end.
   *
   * :param calls: The connector.
   * :param more: More fields of the call, such as added.
   * :return: The outcome.
   */
  static async askKenji(calls, more = {}) {
    const [outcome] = await Promise.all(calls.ask([{handle: "kenji", networkUrl: PeerCallsTest.KENJI, requestText: PeerCallsTest.SENTENCE, ...more}]));
    await calls.idle();
    return outcome;
  }

  /**
   * A site that is neither listed nor brought by the visitor is refused before anything is
   * fetched from it, for the call and for the page's own reads.
   */
  static async testUnlistedSiteIsRefused() {
    const {calls} = await PeerCallsTest.page();
    const refusal = "Policy: kenji.example is not in guild_desk's allowed_peers; refusing to contact it.";
    assert.deepEqual(await PeerCallsTest.askKenji(calls), {ok: false, problem: `Could not ask kenji.example: ${refusal}`});
    assert.deepEqual(await calls.read({handle: "kenji", networkUrl: PeerCallsTest.KENJI}, "get_profile", {}), {ok: false, reason: refusal});
    // A recorded run's reads are held to the same policy.
    calls.approveReads([{networkUrl: PeerCallsTest.KENJI}]);
    assert.deepEqual(await calls.read({handle: "kenji", networkUrl: PeerCallsTest.KENJI}, "get_profile", {}), {ok: false, reason: refusal});
    assert.deepEqual(FakeWeb.fetched, []);
    assert.deepEqual(DeskEngine.cards, []);
    assert.deepEqual(calls.sent.filter((entry) => entry.kind === "read"), [], "A refused read is listed as sent.");
  }

  /**
   * The same site, added by the visitor by its address, is asked: once, with the sentence they
   * approved. The next round starts from nothing: without the mark it is refused again.
   */
  static async testSiteTheVisitorBringsIsAsked() {
    const {calls} = await PeerCallsTest.page();
    const outcome = await PeerCallsTest.askKenji(calls, {added: true});
    assert.equal(outcome.ok, true, outcome.problem);
    assert.deepEqual([...new Set(FakeWeb.origins())], ["https://kenji.example"]);
    assert.deepEqual(DeskEngine.cards, []);
    FakeWeb.fetched.length = 0;
    assert.equal((await PeerCallsTest.askKenji(calls)).ok, false);
    assert.deepEqual(FakeWeb.fetched, []);
  }

  /**
   * The exception is the published one: a manifest that takes visitor_brought away, or denies
   * an origin in it, closes that way too. It never widens a call for a listed member.
   */
  static async testExceptionIsThePublishedOne() {
    const {engine, calls} = await PeerCallsTest.page();
    const manifest = engine.top.manifest;
    const {visitor_brought: brought, ...closed} = manifest.peer_policy;
    assert.equal(brought.mode, "open");
    for (const policy of [closed, {...closed, visitor_brought: {...brought, deny_origins: ["https://kenji.example"]}}, {...closed, visitor_brought: {...brought, mode: "closed"}}]) {
      engine.top.manifest = {...manifest, peer_policy: policy};
      assert.equal((await PeerCallsTest.askKenji(calls, {added: true})).ok, false, JSON.stringify(policy));
      assert.deepEqual(FakeWeb.fetched, []);
    }
    engine.top.manifest = manifest;
    assert.equal(calls.callerManifest({networkUrl: PeerCallsTest.KENJI}), manifest);
    assert.equal(calls.callerManifest({networkUrl: PeerCallsTest.KENJI, added: "yes"}), manifest);
  }

  /**
   * The visitor's own shop, on this site's own origin under my-shop/, is a shop they bring: the
   * site's own policy does not list its own origin, and visitor_brought covers it.
   */
  static async testVisitorsOwnShopIsCovered() {
    const {calls} = await PeerCallsTest.page();
    const shop = `${BASE}/my-shop/noorhaddad_agent`;
    assert.throws(() => calls.assertAllowed(shop, {}), /refusing to contact it/);
    assert.doesNotThrow(() => calls.assertAllowed(shop, {yours: true}));
  }

  /**
   * Every member of the generated directory is at an origin the published manifest lists.
   */
  static async testDirectoryIsListed() {
    const { MEMBERS } = await import("../js/directory-data.js");
    const { ARBITER_URL } = await import("../js/arbiter-config.js");
    const { readFile } = await import("node:fs/promises");
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    assert.deepEqual([...manifest.allowed_peers].sort(), [...MEMBERS.map((member) => new URL(member.networkUrl).origin), new URL(ARBITER_URL).origin].sort());
    assert.notEqual(Directory.MEMBERS, MEMBERS, "This file asks the scripted members.");
  }
}

test("a site neither listed nor brought by the visitor is refused before any contact", PeerCallsTest.testUnlistedSiteIsRefused);
test("a site the visitor adds by address is asked, for that round only", PeerCallsTest.testSiteTheVisitorBringsIsAsked);
test("the visitor's exception is the one the manifest publishes", PeerCallsTest.testExceptionIsThePublishedOne);
test("the visitor's own shop is under the visitor's exception", PeerCallsTest.testVisitorsOwnShopIsCovered);
test("allowed_peers is the directory's members and Tally House", PeerCallsTest.testDirectoryIsListed);
