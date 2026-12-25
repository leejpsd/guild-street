// Checks the desk's model routes with the real runtime: with no key the chat runs on Guild
// Street's model relay (llm_router.base_url, publisher_funded) with no key and the
// network's model, the model the relay runs; a visitor who connects their own Otari
// account goes to byok_router with that setup's model, and their key never reaches the
// relay. Members' agents follow the assistant's route and model. No request leaves the
// test: fetch is replaced by the site's own files and a recorder.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ARBITER_URL } from "../js/arbiter-config.js";
import { Engine, isPublisherFundedRouter, selectPeerRouter, selectTopRouter } from "../runtime/engine.js";
import { effectiveModel } from "../runtime/model.js";
import { OtariConnect } from "../runtime/otari-connect.js";
import { SettleStep } from "./site_harness.mjs";
import { MemberCalls } from "../js/member-calls.js";
import { ModelAccess } from "../js/model-access.js";

/**
 * The address the tests serve the desk from, as npm run serve:desk does.
 */
const BASE = "http://127.0.0.1:8080";

/**
 * The model Guild Street's relay runs (RELAY_MODELS in services/arbiter/src/policy.js).
 */
const RELAY_MODEL = "anthropic/claude-haiku-5.5";

/**
 * A visitor's Otari key, made up.
 */
const VISITOR_KEY = "otk_visitor_key_made_up_for_tests";

/**
 * Model routes, as the runtime picks them for the desk's manifest.
 */
class RelayRouteTest {
  /**
   * The desk's manifest and compiled network.
   */
  static async files() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const network = JSON.parse(await readFile(new URL("../guild_desk.network.json", import.meta.url), "utf8"));
    return {manifest: manifest, network: network};
  }

  /**
   * Replace fetch while a function runs: the desk's own files are served from this folder,
   * and every other request is recorded and answered with a short model stream.
   *
   * :param run: The function, given the list of recorded requests.
   * :return: What it returns.
   */
  static async withFetch(run) {
    const saved = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith(`${BASE}/`)) {
        try {
          const text = await readFile(new URL(`../${href.slice(BASE.length + 1)}`, import.meta.url), "utf8");
          return new Response(text, {status: 200, headers: {"Content-Type": "application/json"}});
        } catch (error) {
          return new Response("", {status: 404});
        }
      }
      calls.push({url: href, headers: Object.assign({}, init.headers || {}), body: init.body ? JSON.parse(init.body) : null});
      const stream = `data: ${JSON.stringify({model: "m", choices: [{index: 0, delta: {content: "ok"}, finish_reason: "stop"}]})}\n\ndata: [DONE]\n\n`;
      return new Response(stream, {status: 200, headers: {"Content-Type": "text/event-stream"}});
    };
    try {
      return await run(calls);
    } finally {
      globalThis.fetch = saved;
    }
  }

  /**
   * Compile the desk as the page does, with a visitor's setup.
   *
   * :param setup: {byokKey, routerOverride, modelOverride}.
   * :return: {engine, network, llm}.
   */
  static async compile(setup) {
    const {manifest} = await RelayRouteTest.files();
    const engine = new Engine(Object.assign({originUrl: BASE}, setup));
    const compiled = await engine._compile(BASE, manifest, manifest.networks[0], {isTop: true});
    engine.top = {network: compiled.network, base: BASE, manifest: manifest, llm: compiled.llm};
    return {engine: engine, network: compiled.network, llm: compiled.llm};
  }

  /**
   * The model a turn of the front agent sends, as runner.js works it out.
   *
   * :param engine: The engine.
   * :param network: The compiled network.
   * :return: The model.
   */
  static frontModel(engine, network) {
    const spec = network.getAgentSpec(network.findFrontMan());
    return effectiveModel(engine.modelOverride, spec?.llm_config?.model_name, network.config.llm_config?.model_name);
  }

  /**
   * The manifest names the relay as the publisher-funded default and hosted Otari for
   * visitors' keys, two different routers, from shared/site-addresses.json.
   */
  static async testManifest() {
    const {manifest, network} = await RelayRouteTest.files();
    const router = manifest.llm_router;
    assert.equal(router.base_url, new URL("llm/v1", ARBITER_URL).href);
    assert.equal(router.base_url, "http://127.0.0.1:8090/llm/v1");
    assert.equal(router.publisher_funded, true);
    assert.equal(router.mock, false);
    assert.equal(router.byok_router, OtariConnect.ROUTER);
    assert.notEqual(router.byok_router, router.base_url);
    assert.equal(isPublisherFundedRouter(manifest, router.base_url), true);
    assert.equal(isPublisherFundedRouter(manifest, router.byok_router), false);
    // Every agent sends the network's model: the model the relay runs.
    assert.equal(network.llm_config.model_name, RELAY_MODEL);
    for (const tool of network.tools) {
      assert.equal(tool.llm_config?.model_name ?? RELAY_MODEL, RELAY_MODEL, tool.name);
    }
  }

  /**
   * With no key, the chat calls the relay with no Authorization header and the relay's
   * model; the settings' first line and the trace name that model.
   */
  static async testNoKeyRunsOnTheRelay() {
    const {manifest} = await RelayRouteTest.files();
    assert.deepEqual(selectTopRouter(manifest, "", "", ""), {baseUrl: manifest.llm_router.base_url, mock: false, publisherFunded: true, upgradedToByok: false});
    await RelayRouteTest.withFetch(async (calls) => {
      const {engine, network, llm} = await RelayRouteTest.compile({});
      assert.equal(llm.baseUrl, manifest.llm_router.base_url);
      assert.equal(llm.publisherFunded, true);
      assert.equal(llm.apiKey, "");
      const model = RelayRouteTest.frontModel(engine, network);
      assert.equal(model, RELAY_MODEL);
      await llm.chat({model: model, messages: [{role: "user", content: "Hello"}]});
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, `${manifest.llm_router.base_url}/chat/completions`);
      assert.equal(calls[0].headers.Authorization, undefined);
      assert.equal(calls[0].body.model, RELAY_MODEL);
      assert.equal(calls[0].body.stream, true);
      // A member's agent runs on the same route and the desk's model: Guild Street pays.
      const peer = selectPeerRouter(engine.userRouter);
      assert.deepEqual(peer, {baseUrl: manifest.llm_router.base_url, mock: false, publisherFunded: true});
      assert.equal(engine.modelOverride || engine.callerModel(), RELAY_MODEL);
    });
  }

  /**
   * A key saved with no setup keeps away from the relay even then: a key alone moves the
   * chat to byok_router, and a key in the setup never goes to the relay.
   */
  static async testKeyNeverReachesTheRelay() {
    const {manifest} = await RelayRouteTest.files();
    await RelayRouteTest.withFetch(async (calls) => {
      // The settings panel shows the active router in Provider URL, so a visitor may save a
      // key with the relay's address still there.
      const {llm} = await RelayRouteTest.compile({byokKey: VISITOR_KEY, routerOverride: manifest.llm_router.base_url, modelOverride: OtariConnect.MODEL});
      assert.equal(llm.baseUrl, OtariConnect.ROUTER);
      assert.equal(llm.publisherFunded, false);
      await llm.chat({model: OtariConnect.MODEL, messages: [{role: "user", content: "Hello"}]});
      assert.ok(calls.every((call) => !call.url.startsWith(manifest.llm_router.base_url)));
      assert.equal(calls[0].headers.Authorization, `Bearer ${VISITOR_KEY}`);
    });
  }

  /**
   * Connect with Otari (and a pasted Otari key, through the panel's Otari preset) saves
   * the setup with OtariConnect.MODEL, so a visitor's own account runs
   * alibaba/qwen3.8-flash on byok_router: a new Otari account has no Claude model.
   * Members' agents run on it too.
   */
  static async testOwnOtariAccountRunsItsOwnModel() {
    assert.equal(OtariConnect.MODEL, "alibaba/qwen3.8-flash");
    assert.equal(OtariConnect.routerFor(VISITOR_KEY), OtariConnect.ROUTER);
    await RelayRouteTest.withFetch(async (calls) => {
      // The setup OtariConnect.saveKey writes: router, key and model.
      const {engine, network, llm} = await RelayRouteTest.compile({byokKey: VISITOR_KEY, routerOverride: OtariConnect.ROUTER, modelOverride: OtariConnect.MODEL});
      assert.equal(llm.baseUrl, OtariConnect.ROUTER);
      assert.equal(llm.publisherFunded, false);
      const model = RelayRouteTest.frontModel(engine, network);
      assert.equal(model, OtariConnect.MODEL);
      await llm.chat({model: model, messages: [{role: "user", content: "Hello"}]});
      assert.equal(calls[0].url, `${OtariConnect.ROUTER}/chat/completions`);
      assert.equal(calls[0].headers.Authorization, `Bearer ${VISITOR_KEY}`);
      assert.equal(calls[0].body.model, OtariConnect.MODEL);
      // A member's agent: the visitor's route and the visitor's model, not the relay's.
      assert.deepEqual(selectPeerRouter(engine.userRouter), {baseUrl: OtariConnect.ROUTER, mock: false, publisherFunded: false});
      assert.equal(engine.modelOverride || engine.callerModel(), OtariConnect.MODEL);
    });
  }

  /**
   * The page says who pays, once, beside the assistant, and the panel's line for model
   * calls names both routes.
   */
  static async testPageSaysWhoPays() {
    const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
    // The note is the relay's state, read as the street decides its run
    // (ModelAccess.decide()), never a promise that is untrue while the relay is off.
    assert.ok(page.includes("<p id=\"relay-note\" class=\"assistant-note\">Checking whether Guild Street's free AI is on now…</p>"));
    assert.equal(page.split("Guild Street pays for this demo's AI").length, 1);
    assert.equal(ModelAccess.relayNote({mode: "live", reason: "relay"}), "Guild Street pays for this demo's AI during judging, up to a daily limit. Your messages pass through our relay to its AI provider, and may go to a second one when the first does not answer; the relay keeps no copy.");
    for (const reason of ["relay-off", "no-key", "mock"]) {
      assert.equal(ModelAccess.relayNote({mode: "recorded", reason: reason}), "No AI model is available from Guild Street right now: its free AI is off. The board shows a recorded run instead; to run it live, connect your own AI account in AI model settings.", reason);
    }
    assert.equal(ModelAccess.relayNote({mode: "live", reason: "own-key"}), "Your own AI account is connected: your messages and the board's data go straight to your provider, on your key.");
    assert.equal(ModelAccess.relayNote({mode: "recorded", reason: "forced"}), null, "A recorded run asked for by the address says what moves in its own words.");
    assert.match(page, /go straight to your own provider, on your key, or, when you have added none, through Guild Street's relay to its AI provider, and may go to a second one when the first does not answer\./);
  }

  /**
   * The member pages say the same thing about the relay as the desk, from the same read: the
   * first sentence for "on" and for "off" is the desk's word for word, in the template and in
   * every generated member site; each page reads GET /models as the desk does, and its note
   * is untouched where no relay is set up (a copy hosted elsewhere). Once a
   * member page said Guild Street pays while the desk said no AI model was available.
   */
  static async testMemberPagesSayTheSame() {
    // A generated member site: the template itself imports the member's data module.
    const { AssistantMount: Member } = await import("../../members/mina/site.js");
    assert.ok(Member.RELAY_NOTES.on.startsWith(`${ModelAccess.RELAY_ON} `));
    // Where the messages go, in the same words, true with one provider set and with two.
    const goes = "relay to its AI provider, and may go to a second one when the first does not answer; the relay keeps no copy.";
    assert.ok(Member.RELAY_NOTES.on.includes(goes) && ModelAccess.relayNote({mode: "live", reason: "relay"}).endsWith(goes));
    assert.ok(Member.RELAY_NOTES.off.startsWith(`${ModelAccess.RELAY_OFF} `));
    // With the relay off the settings' "In use" line is hidden and a true one stands in its
    // place (it said "paid for by this site"); with it on or own, untouched.
    assert.equal(Member.SETTINGS_OFF, `In use: no AI model. ${ModelAccess.RELAY_OFF} To chat with this agent, paste your own API key below, then choose Save and start.`);
    {
      const page = {};
      const inUse = {hidden: false, id: "ns-in-use", before: (node) => {
        page.placed = node;
      }};
      const note = {textContent: ""};
      const saved = globalThis.document;
      globalThis.document = {
        querySelector: (selector) => ({"#ai-note": note, "#ns-in-use": inUse}[selector] || null),
        createElement: () => ({hidden: true, textContent: ""}),
      };
      try {
        const engine = {top: {llm: {baseUrl: "http://127.0.0.1:8090/llm/v1"}}, publisherFundedLLM: true};
        const status = {textContent: ""};
        await Member.showRelay(engine, status, async () => ({ok: true, json: async () => ({relay: {available: true}})}));
        assert.equal(inUse.hidden, false);
        assert.equal(page.placed, undefined);
        await Member.showRelay(engine, status, async () => ({ok: true, json: async () => ({relay: {available: false}})}));
        assert.equal(inUse.hidden, true);
        assert.equal(page.placed.id, "relay-off-in-use");
        assert.equal(page.placed.hidden, false);
        assert.equal(page.placed.textContent, Member.SETTINGS_OFF);
        assert.doesNotMatch(page.placed.textContent, /paid for by this site/);
      } finally {
        globalThis.document = saved;
      }
    }
    const template = await readFile(new URL("../../../members/template/index.html", import.meta.url), "utf8");
    assert.ok(template.includes("<p id=\"ai-note\" class=\"assistant-note\">Checking whether Guild Street's free AI is on now…</p>"));
    assert.ok(!template.includes("Guild Street pays for this demo's AI"), "The member template says Guild Street pays whatever the relay says.");
    for (const handle of ["mina", "tomas", "aiko", "jp"]) {
      const site = await readFile(new URL(`../../members/${handle}/site.js`, import.meta.url), "utf8");
      assert.ok(site.includes(ModelAccess.RELAY_ON) && site.includes(ModelAccess.RELAY_OFF), handle);
      const html = await readFile(new URL(`../../members/${handle}/index.html`, import.meta.url), "utf8");
      assert.ok(!html.includes("Guild Street pays for this demo"), handle);
    }
    const relay = {top: {llm: {baseUrl: "http://127.0.0.1:8090/llm/v1"}}, publisherFundedLLM: true};
    const reads = [];
    const answer = (body, ok = true) => async (url, init) => {
      reads.push([url, init.method]);
      return {ok: ok, json: async () => body};
    };
    assert.equal(await Member.relayState(relay, answer({relay: {available: true}})), "on");
    assert.deepEqual(reads, [["http://127.0.0.1:8090/llm/v1/models", "GET"]]);
    assert.equal(await Member.relayState(relay, answer({relay: {available: false}})), "off");
    assert.equal(await Member.relayState(relay, answer({}, false)), "off");
    assert.equal(await Member.relayState(relay, async () => {
      throw new TypeError("Failed to fetch");
    }), "off");
    assert.equal(await Member.relayState({...relay, publisherFundedLLM: false, byokKey: "sk-visitor"}, answer({})), "own");
    assert.equal(await Member.relayState({top: {llm: {}}, publisherFundedLLM: false}, answer({})), null);
    assert.equal(await Member.relayState({mockLLM: true}, answer({})), null);
    // The desk decides the same way from the same answers.
    const desk = {top: {llm: {baseUrl: "http://127.0.0.1:8090/llm/v1"}}, publisherFundedLLM: true};
    assert.equal((await ModelAccess.decide({engine: desk, search: "", fetch: answer({relay: {available: true}})})).reason, "relay");
    assert.equal((await ModelAccess.decide({engine: desk, search: "", fetch: answer({relay: {available: false}})})).reason, "relay-off");
  }
}

/**
 * The "What left this browser" panel says, for each sentence to a member's agent, where
 * that agent's model calls go: the relay's address when Guild Street pays.
 */
async function testPanelNamesTheRoute() {
  const paid = new MemberCalls({top: {llm: {baseUrl: "http://127.0.0.1:8090/llm/v1", publisherFunded: true}}});
  assert.deepEqual(paid.modelRoute(), {host: "127.0.0.1:8090", paidBySite: true});
  const own = new MemberCalls({top: {llm: {baseUrl: OtariConnect.ROUTER, publisherFunded: false}}});
  assert.deepEqual(own.modelRoute(), {host: "api.otari.ai", paidBySite: false});
  assert.equal(SettleStep.agentDestination("Mina Park", {host: "localhost:8081", models: paid.modelRoute()}),
    "Mina Park's agent (localhost:8081), run in this browser; its model calls go through Guild Street's relay (127.0.0.1:8090), paid for by Guild Street");
  assert.equal(SettleStep.agentDestination("Mina Park", {host: "localhost:8081", models: own.modelRoute()}),
    "Mina Park's agent (localhost:8081), run in this browser on your AI key");
}

test("the manifest: the relay pays by default, hosted Otari takes a visitor's key, and the network names the relay's model", RelayRouteTest.testManifest);
test("with no key the chat runs on the relay, keyless, with anthropic/claude-haiku-5.5, and members' agents too", RelayRouteTest.testNoKeyRunsOnTheRelay);
test("a visitor's key never goes to the relay, even when the relay's address is in the setup", RelayRouteTest.testKeyNeverReachesTheRelay);
test("a visitor's own Otari account runs alibaba/qwen3.8-flash on byok_router, and members' agents too", RelayRouteTest.testOwnOtariAccountRunsItsOwnModel);
test("the page says whether Guild Street pays from the relay's state, and where model calls go", RelayRouteTest.testPageSaysWhoPays);
test("the member pages read the relay as the desk does and say the same thing about it", RelayRouteTest.testMemberPagesSayTheSame);
test("the panel names the relay as where members' agents' model calls go when Guild Street pays", testPanelNamesTheRoute);
