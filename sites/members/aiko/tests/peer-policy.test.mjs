// Copied from members/template/tests/peer-policy.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// The site keeps the peer policy it publishes, and only a plain yes opens another site.
// Checks two upstream runtime fixes laid on in shared/runtime-fixes/:
// - PR #293: an answer of the consent hook that is not "allow", "always" or "decline" is a
//   decline;
// - PR #175: a link the visitor or the page supplies, or one saved on an earlier visit, must
//   pass the published peer policy before that site is contacted, and it no longer allows its
//   origin for the rest of the page.
// The runtime runs for real; the other site is a stand-in for fetch, and no model is called.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { dispatchToolCall } from "../runtime/runner.js";

/**
 * Calls from a page to another site, under this site's published peer policy or another.
 */
class PeerPolicyTest {
  static BASE = "https://this-site.test";

  static PARTNER = "https://partner.test";

  static SLOT = "partner_slot";

  /**
   * Read this site's published manifest.
   *
   * :return: The manifest.
   */
  static async manifest() {
    return JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  }

  /**
   * Make an engine whose network has one link slot, and the context its calls run in.
   *
   * :param manifest: The manifest whose policy applies.
   * :param links: The links the publisher bound in links.json.
   * :return: {engine, ctx}.
   */
  static page(manifest, links = {}) {
    const network = new AgentNetwork({
      link_slots: {[PeerPolicyTest.SLOT]: {}},
      links: links,
      tools: [{name: "front", function: {description: "Front."}, instructions: "Answer.", tools: [PeerPolicyTest.SLOT]}],
    }, "this_network");
    const engine = new Engine({originUrl: PeerPolicyTest.BASE, byokKey: "test-key"});
    engine.top = {network: network, base: PeerPolicyTest.BASE, manifest: manifest, llm: {baseUrl: "https://router.test/v1"}};
    engine.userRouter = {baseUrl: "https://router.test/v1", mock: false, publisherFunded: false};
    const ctx = engine._makeCtx({
      network: network, base: PeerPolicyTest.BASE, manifest: manifest, llm: engine.top.llm, slyData: {}, chain: [], composition: null, isTop: true,
    });
    return {engine: engine, ctx: ctx};
  }

  /**
   * Run something with a stand-in fetch whose partner publishes a manifest and no more, and a
   * stand-in localStorage.
   *
   * :param run: (fetched, stored) => a promise; fetched lists each address asked for, and
   *   stored is the storage's Map.
   */
  static async withWeb(run) {
    const saved = {fetch: globalThis.fetch, storage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"), warn: console.warn};
    const fetched = [];
    const stored = new Map();
    console.warn = () => {};
    globalThis.fetch = async (url) => {
      fetched.push(String(url));
      if (String(url) === `${PeerPolicyTest.PARTNER}/agent-manifest.json`) {
        return Response.json({networks: [{name: "partner_network", hocon: "./partner_network.network.json"}]});
      }
      return new Response("", {status: 404});
    };
    Object.defineProperty(globalThis, "localStorage", {configurable: true, writable: true, value: {
      getItem: (key) => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key),
    }});
    try {
      await run(fetched, stored);
    } finally {
      globalThis.fetch = saved.fetch;
      console.warn = saved.warn;
      if (saved.storage) {
        Object.defineProperty(globalThis, "localStorage", saved.storage);
      } else {
        delete globalThis.localStorage;
      }
    }
  }

  /**
   * Only "allow" and "always" open a call; "decline" and everything else closes it.
   */
  static async testUnknownAnswerDeclines() {
    await PeerPolicyTest.withWeb(async () => {
      const {engine} = PeerPolicyTest.page(await PeerPolicyTest.manifest());
      for (const [answer, decision] of [["allow", "allow"], ["decline", "decline"], ...["deny", "no", "yes", "Allow", "", null, undefined, 0, false, true, {}].map((other) => [other, "decline"])]) {
        engine.onConsent = async () => answer;
        assert.equal(await engine.requestConsent({peerOrigin: "partner.test"}), decision, `The answer ${JSON.stringify(answer)}`);
      }
      engine.onConsent = async () => "always";
      assert.equal(await engine.requestConsent({peerOrigin: "partner.test"}), "allow");
    });
  }

  /**
   * A call the hook did not plainly allow reaches nothing, even at an origin the policy lists.
   */
  static async testUnknownAnswerContactsNobody() {
    const manifest = {...await PeerPolicyTest.manifest(), allowed_peers: [PeerPolicyTest.PARTNER]};
    for (const answer of ["deny", undefined]) {
      await PeerPolicyTest.withWeb(async (fetched) => {
        const {engine, ctx} = PeerPolicyTest.page(manifest);
        engine.onConsent = async () => answer;
        const result = await dispatchToolCall(ctx, {kind: "remote", url: `${PeerPolicyTest.PARTNER}/partner_network`, label: "Partner"}, {request: "Hello?"}, null, []);
        assert.match(String(result), /^The user declined to contact partner\.test\./);
        assert.deepEqual(fetched, []);
      });
    }
  }

  /**
   * Under this site's own published policy, an address given for a link slot is refused
   * before anything is fetched from it, and so is one saved on an earlier visit, which is
   * then forgotten.
   */
  static async testPublishedPolicyRefusesAGivenAddress() {
    const manifest = await PeerPolicyTest.manifest();
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.ok(!manifest.allowed_peers.includes(PeerPolicyTest.PARTNER));
    const refusal = /^Error: Policy: partner\.test is not in \w+'s allowed_peers; refusing to contact it\.$/;
    await PeerPolicyTest.withWeb(async (fetched, stored) => {
      const {engine, ctx} = PeerPolicyTest.page(manifest);
      engine.onLinkRequired = async () => `${PeerPolicyTest.PARTNER}/partner_network`;
      await assert.rejects(ctx.resolveLink(PeerPolicyTest.SLOT, null), refusal);
      assert.deepEqual([...stored.keys()], []);
      const key = `nsdeploy-link-v1::${PeerPolicyTest.BASE}::this_network::${PeerPolicyTest.SLOT}`;
      stored.set(key, `${PeerPolicyTest.PARTNER}/partner_network`);
      await assert.rejects(ctx.resolveLink(PeerPolicyTest.SLOT, null), refusal);
      assert.equal(stored.has(key), false, "The refused address is still saved.");
      assert.deepEqual(fetched, [], "The runtime contacted a site the policy leaves out.");
      assert.deepEqual([...engine.runtimeAllowedPeers], []);
    });
  }

  /**
   * An address the policy lists still links, and allows nothing beyond the list. A link the
   * publisher bound in links.json works as before.
   */
  static async testListedAndPublishedLinksStillWork() {
    const manifest = await PeerPolicyTest.manifest();
    const url = `${PeerPolicyTest.PARTNER}/partner_network`;
    await PeerPolicyTest.withWeb(async () => {
      const {engine, ctx} = PeerPolicyTest.page({...manifest, allowed_peers: [PeerPolicyTest.PARTNER]});
      engine.onLinkRequired = async () => url;
      assert.equal(await ctx.resolveLink(PeerPolicyTest.SLOT, null), url);
      assert.deepEqual([...engine.runtimeAllowedPeers], []);
    });
    await PeerPolicyTest.withWeb(async () => {
      const {engine, ctx} = PeerPolicyTest.page(manifest, {[PeerPolicyTest.SLOT]: url});
      assert.equal(await ctx.resolveLink(PeerPolicyTest.SLOT, null), url);
      assert.deepEqual([...engine.runtimeAllowedPeers], [PeerPolicyTest.PARTNER]);
    });
  }

  /**
   * An open policy still refuses an origin in deny_origins, before contacting it.
   */
  static async testDeniedOriginIsRefused() {
    const manifest = {...await PeerPolicyTest.manifest(), peer_policy: {mode: "open", deny_origins: [PeerPolicyTest.PARTNER]}};
    await PeerPolicyTest.withWeb(async (fetched) => {
      const {engine, ctx} = PeerPolicyTest.page(manifest);
      engine.onLinkRequired = async () => `${PeerPolicyTest.PARTNER}/partner_network`;
      await assert.rejects(ctx.resolveLink(PeerPolicyTest.SLOT, null), /refusing to contact it/);
      assert.deepEqual(fetched, []);
    });
  }
}

test("only a plain yes from the consent hook allows a call (upstream PR #293)", PeerPolicyTest.testUnknownAnswerDeclines);
test("a call not plainly allowed contacts nobody", PeerPolicyTest.testUnknownAnswerContactsNobody);
test("this site's published policy refuses an address given for a link, before contacting it (upstream PR #175)", PeerPolicyTest.testPublishedPolicyRefusesAGivenAddress);
test("a listed address and a published link still work", PeerPolicyTest.testListedAndPublishedLinksStillWork);
test("a denied origin is refused under an open policy", PeerPolicyTest.testDeniedOriginIsRefused);
