// Shared setup for the desk's Node tests: a stand-in page, the real page code and the real
// runtime, driven by a scripted model. Each .test.mjs file imports this module first and
// runs in its own process, with its own page. Never import a .test.mjs file from here.
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

/**
 * The network's name, the .hocon file name.
 */
export const NETWORK_NAME = "guild_desk";

/**
 * The page's address in these tests, the one it is served at on this machine. The DOM
 * stand-in uses it too: site.js gives its own dialog only to actions from the page's origin.
 */
export const BASE = "http://127.0.0.1:8080";

/**
 * A member's site on this machine, for tests that need another site's origin and card
 * label. The desk has no fixed partner: members are bound at run time (js/member-calls.js).
 */
export const PARTNER = {
  name: "mina_agent",
  url: "http://localhost:8081/mina_agent",
  origin: "http://localhost:8081",
  label: "Mina Park (sample)",
};

/**
 * The clock every test starts from: a Tuesday morning.
 */
export const NOW = "2026-12-01T10:00:00";

/**
 * The page's HTML, read once.
 */
export const PAGE_HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");

// Page scripts touch the DOM when they load, so give them a stand-in first. It knows the
// ids in index.html, so a mistyped id fails instead of passing silently.
globalThis.document = StubDocument.fromHtml(PAGE_HTML, `${BASE}/`);

/**
 * The page object's class. The same module URL as site-actions.js uses, so the same page.
 */
export const { App } = await import("../js/board.js");
export const { Packages } = await import("../js/packages.js");
export const { Directory } = await import("../js/directory.js");
export const { MemberSearch } = await import("../js/member-search.js");
export const { RequestText } = await import("../js/request-text.js");
// The generated copies: the shared package table and the member directory.
export const { PACKAGE_KINDS } = await import("../js/package-kinds.js");
export const { MEMBERS } = await import("../js/directory-data.js");
export const { registerActions } = await import("../site-actions.js");
// The private budget store; the settle step below holds the one field that fills it.
export const { PrivateBudget } = await import("../js/private-budget.js");
// The settle step and the sent panel, a page-only module index.html loads on its own.
export const { SettleStep } = await import("../js/settle-step.js");
export const { SettleTerms } = await import("../js/settle-terms.js");
// The read this site shares with other agent sites through its action bridge.
export const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
// site.js boots the runtime only in a browser. Here it gives the dialog's words.
export const { AssistantMount } = await import("../site.js");

App.fixedNow = NOW;
App.page.render();
// The stand-in reads no values from the HTML. Give the package form its fields, so the
// page's own form reset works as in a browser.
const packageForm = document.getElementById("package-form");
packageForm.elements = {
  kind: document.getElementById("package-kind"),
  size: document.getElementById("package-size"),
  label: document.getElementById("package-label"),
  follows: document.getElementById("package-follows"),
};
// A browser's reset puts a select back on its first option, or on the one marked
// selected: the standard size.
document.getElementById("package-kind").defaultValue = "design";
document.getElementById("package-kind").value = "design";
document.getElementById("package-size").defaultValue = "standard";

/**
 * Helpers that build the runtime objects the browser would build.
 */
export class DeskHarness {
  /**
   * Read the published network and manifest.
   *
   * :return: An object with config, manifest and network.
   */
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return {
      config: config,
      manifest: manifest,
      network: new AgentNetwork(config, NETWORK_NAME),
    };
  }

  /**
   * Return the scope the site's actions are registered under.
   *
   * :return: The base and network name.
   */
  static scope() {
    return {
      base: BASE,
      network: NETWORK_NAME,
    };
  }

  /**
   * Create a registry with the page's actions registered.
   *
   * :return: The action registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, DeskHarness.scope()),
    });
    return registry;
  }

  /**
   * Create a registry with only the bridge's shared actions, as the bridge frame on this
   * site's origin registers them when another site calls this network.
   *
   * :return: The action registry.
   */
  static async bridgeRegistry() {
    const registry = new ActionRegistry();
    await registerBridgeActions({
      register: registry.register.bind(registry, DeskHarness.scope()),
    });
    return registry;
  }

  /**
   * List the actions bridge/bridge-actions.js shares, by name.
   *
   * :return: A map of name to definition.
   */
  static sharedActions() {
    const definitions = [];
    registerBridgeActions({register: definitions.push.bind(definitions)});
    const byName = new Map();
    for (const definition of definitions) {
      byName.set(definition.name, definition);
    }
    return byName;
  }

  /**
   * List the actions site-actions.js registers, by name, as plain definitions.
   *
   * :return: A map of name to definition.
   */
  static pageActions() {
    const definitions = [];
    registerActions({register: definitions.push.bind(definitions)});
    const byName = new Map();
    for (const definition of definitions) {
      byName.set(definition.name, definition);
    }
    return byName;
  }

  /**
   * The write notices the runtime asked the page to show, oldest first: each
   * {item, receipt}, with receipt undefined until the write's outcome comes back.
   */
  static notices = [];

  /**
   * Stand in for the chat's notice before a write (ui.js gives runtime/action-notice.js):
   * note the write and, later, its outcome.
   *
   * :param item: The write: {action, origin, effect, arguments}.
   * :return: {done}, which notes the receipt.
   */
  static recordNotice(item) {
    const entry = {
      item: JSON.parse(JSON.stringify(item)),
      receipt: undefined,
    };
    DeskHarness.notices.push(entry);
    return {
      done: DeskHarness.finishNotice.bind(null, entry),
    };
  }

  /**
   * Note a write's outcome on its notice.
   *
   * :param entry: The notice from recordNotice().
   * :param receipt: The receipt.
   */
  static finishNotice(entry, receipt) {
    entry.receipt = receipt;
  }

  /**
   * Build the runner context the engine would pass to runAgent, with the page's notice
   * for writes, as the engine passes it once ui.js has mounted.
   *
   * :param loaded: The result of load().
   * :param registry: The action registry.
   * :param model: The scripted model.
   * :param confirm: The confirmation callback, or undefined to leave it out.
   * :return: The runner context.
   */
  static context(loaded, registry, model, confirm) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: confirm,
      noticeWebsiteAction: DeskHarness.recordNotice,
    };
  }

  /**
   * Build an agent's tool table.
   *
   * :param loaded: The result of load().
   * :param ctx: The runner context from context().
   * :param agent: The agent's name.
   * :return: The tool table, with toolByName and the schemas.
   */
  static async table(loaded, ctx, agent) {
    return buildToolTable(ctx, loaded.network.getAgentSpec(agent), [], null);
  }

  /**
   * Call one website tool the way the front agent's model would.
   *
   * :param name: The action name, without "website_".
   * :param args: The tool arguments.
   * :return: A promise of the receipt, which rejects when the arguments fail the schema.
   */
  static async call(name, args) {
    const loaded = await DeskHarness.load();
    const registry = await DeskHarness.registry();
    const ctx = DeskHarness.context(loaded, registry, new ScriptedModel([]), DeskHarness.approve);
    const table = await DeskHarness.table(loaded, ctx, loaded.network.findFrontMan());
    const entry = table.toolByName.get(`website_${name}`);
    if (!entry) {
      throw new Error(`The front agent is not offered website_${name}.`);
    }
    return dispatchToolCall(ctx, entry, args, null, []);
  }

  /**
   * Read the board through the read action.
   *
   * :return: The board state.
   */
  static async readState() {
    const receipt = await DeskHarness.call("get_board_state", {});
    return receipt.result;
  }

  /**
   * Approve every confirmation.
   *
   * :return: True.
   */
  static async approve() {
    return true;
  }

  /**
   * Decline every confirmation, as a visitor pressing the decline button would.
   *
   * :return: False.
   */
  static async decline() {
    return false;
  }

  /**
   * Empty the board through the page's own operation.
   */
  static clearBoard() {
    const result = App.page.setWorkPackages([]);
    if (!result.ok) {
      throw new Error(result.reason);
    }
  }

  /**
   * Forget which page elements were focused, so a test can see what one call focuses.
   */
  static clearFocus() {
    for (const element of document.elements.values()) {
      element.focused = false;
    }
  }

  /**
   * List the page elements that page code focused since clearFocus().
   *
   * :return: Their ids.
   */
  static focusedIds() {
    const ids = [];
    for (const [id, element] of document.elements) {
      if (element.focused) {
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Read the texts of an element's children.
   *
   * :param element: The element.
   * :return: The children's texts.
   */
  static childTexts(element) {
    const texts = [];
    for (const child of element.children) {
      texts.push(child instanceof StubElement ? child.textContent : String(child));
    }
    return texts;
  }

  /**
   * Find every element under one that a test asks for, depth first.
   *
   * :param element: Where to look.
   * :param wanted: A function of an element.
   * :return: The elements.
   */
  static find(element, wanted) {
    const found = [];
    if (!(element instanceof StubElement)) {
      return found;
    }
    if (wanted(element)) {
      found.push(element);
    }
    for (const child of element.children) {
      found.push(...DeskHarness.find(child, wanted));
    }
    return found;
  }

  /**
   * Collect every text in an element and its children, depth first.
   *
   * :param element: The element.
   * :return: The texts, including attribute values such as href.
   */
  static allTexts(element) {
    const texts = [];
    if (!(element instanceof StubElement)) {
      return [String(element)];
    }
    if (element.textContent) {
      texts.push(element.textContent);
    }
    for (const value of Object.values(element.attributes)) {
      texts.push(value);
    }
    for (const child of element.children) {
      texts.push(...DeskHarness.allTexts(child));
    }
    return texts;
  }

  /**
   * A bakery landing page, split as the scoper might: design, then the build, and copy.
   * Each package has a kind and a size, and no hours.
   *
   * :return: Three packages.
   */
  static bakeryPackages() {
    return [
      {
        kind: "design",
        size: "standard",
        label: "Landing page design",
      },
      {
        kind: "frontend",
        size: "large",
        label: "Landing page build",
        follows: "design",
      },
      {
        kind: "copy",
        size: "small",
        label: "Landing page copy",
      },
    ];
  }
}

/**
 * A scripted model whose tool arguments and answers may depend on what earlier tools
 * returned, as a real model's would: a step's arguments, or its text, may be a function
 * that gets the model and the request and returns them. The desk uses it to send a
 * partner the requestText that website_find_members gave.
 */
export class ReplayModel extends ScriptedModel {
  /**
   * Return the next scripted reply, working out function arguments or text first.
   *
   * :param request: The runtime's request, with tools and messages.
   * :return: A reply with content and toolCalls.
   */
  async chat(request) {
    const step = this.steps[this.calls.length];
    if (step && typeof step.arguments === "function") {
      this.steps[this.calls.length] = {
        tool: step.tool,
        arguments: step.arguments(this, request),
      };
    }
    if (step && typeof step.text === "function") {
      this.steps[this.calls.length] = {
        text: step.text(this, request),
      };
    }
    return super.chat(request);
  }

  /**
   * Find the newest tool result in the messages the runtime sent.
   *
   * :param request: The runtime's request.
   * :return: The parsed result.
   */
  static lastToolResult(request) {
    const messages = Array.from(request.messages || []);
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "tool") {
        return JSON.parse(messages[index].content);
      }
    }
    throw new Error("No tool result has come back yet.");
  }
}

export { ScriptedModel, StubElement };
