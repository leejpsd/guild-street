// Shared setup for the arbiter site's tests: the landing page as a stand-in document, the
// runtime objects a browser would build, and an arbiter in memory that runs the real
// server code (services/arbiter/src/deal.js) behind a stand-in fetch, with keys made in
// memory and the sample sellers' files as this repository has them.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { TraceBus } from "../runtime/trace.js";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { checkSeller, deal, quoteSellers } from "../../../services/arbiter/src/deal.js";
import { generateKeyJwks, importArbiterKeys, publicKeySet, sealingKeyOf } from "../../../services/arbiter/src/keys.js";
import { sealablePart } from "../../../services/arbiter/src/offer-data.js";
import { sealTerms } from "../../../services/arbiter/src/sealed-terms.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";

/**
 * The repository root.
 */
export const ROOT = new URL("../../../", import.meta.url);

/**
 * The sample sellers' private terms, outside sites/ (tools/gen-arbiter-site.mjs seals them).
 */
export const PRIVATE_DIR = new URL("tools/sample-sellers/", ROOT);

/**
 * The site's own folder.
 */
export const SITE = new URL("../", import.meta.url);

/**
 * Most characters one model call may send: the system prompt and every tool definition
 * (the agentify skill's references/network_design.md).
 */
export const CALL_BUDGET = 16000;

/**
 * The tests' moment: Thu, Dec 10, 2026 at 10:00 UTC, before Harbor Inn's offer ends.
 */
export const NOW = Date.parse("2026-12-10T10:00:00Z");

/**
 * The network's name.
 */
export const NETWORK_NAME = "guild_arbiter";

/**
 * The landing page's HTML.
 */
export const PAGE_HTML = await readFile(new URL("index.html", SITE), "utf8");

/**
 * The developers' page's HTML.
 */
export const DEVELOPERS_HTML = await readFile(new URL("developers.html", SITE), "utf8");

// Page scripts touch the DOM when they load, so give them a stand-in first.
globalThis.document = StubDocument.fromHtml(PAGE_HTML, "http://localhost:8091/");
globalThis.Option = StubOption;

export const config = await import("../js/arbiter-config.js");

/**
 * The site's address in these tests: its local address.
 */
export const BASE = new URL(config.SITE_URL).origin;

const { registerActions } = await import("../site-actions.js");
const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
export const { ArbiterActions } = await import("../js/arbiter-actions.js");
export const { ArbiterApi } = await import("../js/api.js");
export const { RegisteredOrigins } = await import("../js/registered-origins.js");
export const { TermSheet } = await import("../js/term-sheet.js");
// site.js boots the runtime only in a browser. Here it gives the greeting and dialogs.
export const { AssistantMount } = await import("../site.js");

/**
 * Builds the runtime objects the browser would build.
 */
export class Harness {
  /**
   * Read the published network and manifest.
   *
   * :return: {config, manifest, network}.
   */
  static async load() {
    const network = JSON.parse(await readFile(new URL(`${NETWORK_NAME}.network.json`, SITE), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("agent-manifest.json", SITE), "utf8"));
    return {
      config: network,
      manifest: manifest,
      network: new AgentNetwork(network, NETWORK_NAME),
    };
  }

  /**
   * Return the scope the actions are registered under.
   *
   * :return: The base and network name.
   */
  static scope() {
    return {base: BASE, network: NETWORK_NAME};
  }

  /**
   * Make a registry with the page's own actions.
   *
   * :return: The registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({register: registry.register.bind(registry, Harness.scope())});
    return registry;
  }

  /**
   * Make a registry with the actions the bridge shares with one caller, as that caller's
   * runtime gets them: only those whose callerOrigins list the caller or "*".
   *
   * :param caller: The calling page's origin.
   * :return: The registry.
   */
  static async bridgeRegistry(caller) {
    const registry = new ActionRegistry();
    const shared = await Harness.bridgeDefinitions();
    for (const definition of shared.values()) {
      if (definition.callerOrigins.includes(caller) || definition.callerOrigins.includes("*")) {
        registry.register(Harness.scope(), definition);
      }
    }
    return registry;
  }

  /**
   * List action definitions by name, as a register function receives them.
   *
   * :param register: registerActions from site-actions.js or the bridge.
   * :return: A map of name to definition.
   */
  static async definitions(register) {
    const list = [];
    await register({register: list.push.bind(list)});
    const byName = new Map();
    for (const definition of list) {
      byName.set(definition.name, definition);
    }
    return byName;
  }

  /**
   * The page's action definitions by name.
   *
   * :return: A map of name to definition.
   */
  static pageDefinitions() {
    return Harness.definitions(registerActions);
  }

  /**
   * The bridge's action definitions by name, with registered-origins.json served as the
   * bridge would read it on this site's local address.
   *
   * :return: A map of name to definition.
   */
  static async bridgeDefinitions() {
    const saved = {fetch: globalThis.fetch, site: RegisteredOrigins.site};
    const file = await readFile(new URL("registered-origins.json", SITE), "utf8");
    globalThis.fetch = async (url) => {
      if (String(url) !== RegisteredOrigins.FILE) {
        throw new Error(`The bridge fetched ${url} while it registered its actions.`);
      }
      return new Response(file, {status: 200, headers: {"Content-Type": "application/json"}});
    };
    RegisteredOrigins.site = new URL("js/registered-origins.js", config.SITE_URL).href;
    try {
      return await Harness.definitions(registerBridgeActions);
    } finally {
      globalThis.fetch = saved.fetch;
      RegisteredOrigins.site = saved.site;
    }
  }

  /**
   * Build the runner context the engine would pass to runAgent.
   *
   * :param loaded: The result of load().
   * :param registry: The action registry.
   * :param model: The model stand-in.
   * :param isTop: True on the arbiter's own page, false when another site runs the network.
   * :return: The runner context.
   */
  static context(loaded, registry, model, isTop = true) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: isTop,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: isTop ? Harness.decline : undefined,
    };
  }

  /**
   * Decline every confirmation. No action on this page asks for one.
   *
   * :return: False.
   */
  static async decline() {
    return false;
  }

  /**
   * Make a document stand-in that accepts any id, as the bridge's own page, which has
   * none, and give it a head.
   *
   * :return: The document.
   */
  static windowDocument() {
    const page = new StubDocument(null, new Set(), "http://localhost:8091/bridge/action-bridge.html");
    page.head = new StubElement("head");
    return page;
  }

  /**
   * Wait until a condition holds, letting the arbiter's work run.
   *
   * :param condition: A function that returns true when done.
   * :param what: What is awaited, for the message.
   * :raises Error: After about ten seconds.
   */
  static async until(condition, what) {
    for (let tries = 0; tries < 2000; tries += 1) {
      if (condition()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Timed out waiting for ${what}.`);
  }

  /**
   * Find elements in a stand-in tree whose tag and text match.
   *
   * :param root: A stand-in element.
   * :param tag: The tag name.
   * :param text: A part of the text, or "" for any.
   * :return: The matches, depth first.
   */
  static find(root, tag, text = "") {
    return root.querySelectorAll(tag).filter((element) => element.textContent.includes(text));
  }

  /**
   * Gather every text in a stand-in tree.
   *
   * :param element: A stand-in element or a text child.
   * :return: The texts, joined by new lines.
   */
  static text(element) {
    if (!(element instanceof StubElement)) {
      return String(element);
    }
    return [element.textContent, ...element.children.map(Harness.text)].filter(Boolean).join("\n");
  }
}

/**
 * An arbiter in memory: the real server code, its keys made here, the sample sellers'
 * offers and private terms from this repository, sealed to those keys. It answers the
 * pages' fetch calls to ARBITER_URL and records every request.
 */
export class FakeArbiter {
  /**
   * Make an arbiter with new keys.
   *
   * :param options: {keys}: keys to use instead of new ones.
   * :return: The arbiter, with its sellers published.
   */
  static async create(options = {}) {
    const arbiter = new FakeArbiter();
    arbiter.keys = options.keys || await FakeArbiter.makeKeys();
    for (const seller of config.SAMPLE_SELLERS) {
      const offer = JSON.parse(await readFile(new URL(`sites/arbiter-sellers/${seller.id}/offer.json`, ROOT), "utf8"));
      const terms = sealablePart(JSON.parse(await readFile(new URL(`${seller.id}.private.json`, PRIVATE_DIR), "utf8")));
      arbiter.files.set(`${seller.site}offer.json`, offer);
      arbiter.files.set(`${seller.site}sealed-terms.json`, await sealTerms(terms, {publicData: offer, handle: offer.id, recipient: sealingKeyOf(arbiter.keys.keySet)}));
    }
    return arbiter;
  }

  /**
   * Make a fresh pair of arbiter keys.
   *
   * :return: The imported keys, with keySet, the public set.
   */
  static async makeKeys() {
    const keys = await importArbiterKeys(await generateKeyJwks());
    return Object.assign(keys, {keySet: publicKeySet(keys)});
  }

  /**
   * Start empty.
   */
  constructor() {
    this.files = new Map();
    this.requests = [];
    this.tamper = null;
    // Seller folders whose host refuses the connection, as a seller's server that is down.
    this.down = new Set();
    this.fetch = this.fetch.bind(this);
    this.attempts = new MemoryAttemptCounter({limit: 1000});
  }

  /**
   * The core's dependencies.
   *
   * :return: The deps for deal(), quoteSellers() and checkSeller().
   */
  deps() {
    return {
      now: () => NOW,
      fetchJson: async (url) => {
        for (const site of this.down) {
          if (url.startsWith(site)) {
            throw new Error(`connect ECONNREFUSED ${new URL(site).host}`);
          }
        }
        return this.files.has(url) ? {status: 200, json: structuredClone(this.files.get(url))} : {status: 404, json: null};
      },
      keys: this.keys,
      attempts: this.attempts,
      issuer: config.ARBITER_URL,
    };
  }

  /**
   * Answer a page's request as the arbiter's HTTP API would.
   *
   * :param url: The address.
   * :param init: The fetch options.
   * :return: The response.
   */
  async fetch(url, init = {}) {
    const address = String(url);
    this.requests.push({url: address, method: init.method || "GET", body: init.body === undefined ? null : String(init.body)});
    if (!address.startsWith(config.ARBITER_URL)) {
      throw new Error(`The page fetched ${address}, which is not the arbiter.`);
    }
    const route = address.slice(config.ARBITER_URL.length);
    if (route === "keys") {
      return FakeArbiter.json(200, this.keys.keySet);
    }
    const body = JSON.parse(init.body);
    const handlers = {"quote": quoteSellers, "deal": deal, "check-seller": checkSeller};
    if (!Object.hasOwn(handlers, route) || init.method !== "POST") {
      return FakeArbiter.json(404, {error: {code: "not-found", message: `No ${route} here.`}});
    }
    const answer = await handlers[route](body, this.deps(), {caller: "test"});
    if (route === "deal" && this.tamper && answer.status === 200) {
      this.tamper(answer.body);
    }
    return FakeArbiter.json(answer.status, answer.body);
  }

  /**
   * Make a JSON response.
   *
   * :param status: The status.
   * :param body: The body.
   * :return: The response.
   */
  static json(status, body) {
    return new Response(JSON.stringify(body), {status: status, headers: {"Content-Type": "application/json"}});
  }

  /**
   * The requests sent so far that carry a body with the given text in it.
   *
   * :param text: The text.
   * :return: The requests.
   */
  carrying(text) {
    return this.requests.filter((request) => (request.body || "").includes(text) || request.url.includes(text));
  }
}
