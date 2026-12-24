// The desk's page as a browser runs it, put together in Node from the real parts:
// - the desk's own runtime (sites/desk/runtime), its Engine and its manual agent loop,
//   which a static deploy uses (runtime/index.js turns LangChain on only for a non-static
//   deploy and ?runner=langchain);
// - the desk's network as the runtime compiles it from guild_desk.network.json;
// - the desk's page code (js/board.js and site-actions.js) on the stand-in page the desk's
//   tests use (sites/desk/tests/site_harness.mjs), and its real connector to members
//   (js/member-calls.js), round (js/member-round.js) and answer check (js/member-answer.js);
// - each member's network, fetched and compiled by the runtime from the member's own
//   folder, and run in this "page" on the visitor's router and key, as in a browser.
//
// Two things are stood in for, because Node has no frames:
// 1. A member's shared reads run in a hidden frame on the member's origin in a browser
//    (runtime/action-transport.js). Here the member's own bridge module
//    (sites/members/<name>/bridge/bridge-actions.js, which calls member-actions.js and
//    member-rules.js) is loaded and registered in the runtime's registry under the
//    member's origin, with the bridge's checks: only reads shared with this caller, input
//    checked against the schema, output copied as data. The runtime's registerRemoteActions
//    is told these are loaded, so it does not try to open a frame.
// 2. The visitor's clicks: the board's own methods are called (setDeadline,
//    setWorkPackages, findCandidates, selectMember, askSelected), as its buttons do.
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { ROOT } from "./config.mjs";
import { LocalWeb } from "./local-web.mjs";

const DESK_DIR = join(ROOT, "sites", "desk");
const deskModule = (path) => import(pathToFileURL(join(DESK_DIR, path)).href);

// The stand-in page first: page scripts touch the DOM when they load.
const harness = await deskModule("tests/site_harness.mjs");
const { App, AssistantMount, registerActions } = harness;
const { Engine } = await deskModule("runtime/engine.js");
const { LlmClient } = await deskModule("runtime/llm.js");
const { ActionRegistry, cloneData, validateData } = await deskModule("runtime/actions.js");
const { MemberCalls } = await deskModule("js/member-calls.js");
const { MemberAnswer } = await deskModule("js/member-answer.js");
const { MemberRound } = await deskModule("js/member-round.js");
const { RequestText } = await deskModule("js/request-text.js");
const { MemberRules } = await deskModule("js/member-rules.js");
const { Packages } = await deskModule("js/packages.js");
const { ShopSite } = await deskModule("js/shop-site.js");
const { SHOP_TEMPLATE } = await deskModule("js/shop-site-template.js");

export { App, MemberAnswer, MemberRound, MemberRules, Packages, RequestText, SHOP_TEMPLATE, ShopSite };

/**
 * The board's connector to members (js/member-calls.js), unchanged, with a stopwatch and a
 * copy of each answer: how long each member took and their agent's full text.
 */
class TimedCalls extends MemberCalls {
  /**
   * Make the connector.
   *
   * :param engine: The engine.
   */
  constructor(engine) {
    super(engine);
    this.log = [];
  }

  /**
   * Ask, as MemberCalls does, and note each member's time and outcome.
   *
   * :param list: The members to ask.
   * :return: The same promises MemberCalls returns, one per member.
   */
  ask(list) {
    const started = performance.now();
    const pending = super.ask(list);
    return pending.map((promise, index) => promise.then((outcome) => {
      this.log.push({
        handle: list[index].handle,
        requestText: list[index].requestText,
        ms: Math.round(performance.now() - started),
        outcome: outcome,
      });
      return outcome;
    }));
  }
}

/**
 * Notes each model call: which agent made it, how big the request was, how long it took
 * and what came back. The calls go through the runtime's LlmClient unchanged.
 */
export class ModelLog {
  /**
   * The calls of the run in progress, or null between runs.
   */
  static current = null;

  /**
   * Set when the router refuses the key, so the tool stops instead of paying for nothing.
   */
  static fatal = null;

  /**
   * Failed model calls since the last one that worked, and how many stop the tool.
   */
  static failuresInARow = 0;
  static MAX_FAILURES_IN_A_ROW = 5;

  /**
   * The member handle for each origin.
   */
  static handles = new Map();

  /**
   * The redactor, for error texts.
   */
  static redactor = null;

  /**
   * Wrap LlmClient.chat once.
   *
   * :param redactor: Removes the key from error texts.
   */
  static install(redactor) {
    ModelLog.redactor = redactor;
    const original = LlmClient.prototype.chat;
    LlmClient.prototype.chat = async function chat(request) {
      const started = performance.now();
      const entry = {
        agent: ModelLog.agentOf(request),
        model: request.model,
        requestChars: JSON.stringify({messages: request.messages, tools: request.tools}).length,
        messages: (request.messages || []).length,
      };
      try {
        const result = await original.call(this, request);
        entry.toolCalls = result.toolCalls.map((call) => call.function.name);
        entry.answerChars = (result.content || "").length;
        entry.finishReason = result.finishReason;
        entry.respModel = result.model;
        if (result.usage) {
          entry.usage = result.usage;
        }
        ModelLog.failuresInARow = 0;
        return result;
      } catch (error) {
        entry.error = redactor.text(error && error.message ? error.message : error).slice(0, 400);
        ModelLog.failuresInARow += 1;
        // A refused key, no credit, or a router that cannot be reached: every later call
        // would fail the same way. Five failures in a row (a wrong model name, a rate
        // limit that does not clear) stop the tool too.
        if (ModelLog.isRefusal(error, entry.error) || /^Couldn.t connect to the/.test(entry.error)) {
          ModelLog.fatal = entry.error;
        } else if (ModelLog.failuresInARow >= ModelLog.MAX_FAILURES_IN_A_ROW) {
          ModelLog.fatal = `${ModelLog.failuresInARow} model calls in a row failed. The last: ${entry.error}`;
        }
        throw error;
      } finally {
        entry.ms = Math.round(performance.now() - started);
        if (ModelLog.current) {
          ModelLog.current.push(entry);
        }
      }
    };
  }

  /**
   * Tell whether a model call failed because the provider refused the key or has no
   * credit (HTTP 401, 402 or 403). The runtime's ProviderHttpError carries the status;
   * without one, the message is read: "(HTTP 401)" in the runtime's current wording
   * (upstream PR #169), "LLM HTTP 401" in the earlier one.
   *
   * :param error: The error the model call threw.
   * :param message: Its message, redacted.
   * :return: True when every later call would be refused the same way.
   */
  static isRefusal(error, message) {
    if (error && Number.isInteger(error.status)) {
      return [401, 402, 403].includes(error.status);
    }
    return /\(HTTP (?:401|402|403)\)/.test(message) || /LLM HTTP (?:401|402|403)\b/.test(message);
  }

  /**
   * Name the agent that made a request, from the tools it was offered and its origin.
   *
   * :param request: The runtime's request.
   * :return: "desk", "scoper" or "member:<handle>".
   */
  static agentOf(request) {
    const names = (request.tools || []).map((tool) => tool.function.name);
    if (names.includes("scoper")) {
      return "desk";
    }
    if (names.includes("website_set_work_packages")) {
      return "scoper";
    }
    const handle = ModelLog.handles.get(request.origin);
    return handle ? `member:${handle}` : `other:${request.origin}`;
  }
}

/**
 * One fresh desk page, as after a page load: a new engine, board and connector.
 */
export class DeskPage {
  /**
   * The settings and the local web, set once by setup().
   */
  static config = null;
  static web = null;
  static members = [];

  /**
   * Prepare once: the clock, the members' modules and the model log.
   *
   * :param config: The settings.
   * :param web: The LocalWeb, installed.
   * :param redactor: The redactor.
   */
  static async setup(config, web, redactor) {
    DeskPage.config = config;
    DeskPage.web = web;
    DeskPage.members = web.members;
    // The test harness pins its own clock. Use today's date, or T6_TODAY.
    App.fixedNow = config.today ? `${config.today}T10:00:00` : null;
    for (const member of DeskPage.members) {
      await DeskPage.pinToday(member.folder);
      ModelLog.handles.set(new URL(member.siteUrl).host, member.handle);
    }
    // site.js moves focus to a consent card or the chat input; the stand-in page has none.
    globalThis.document.provide("#ns-msgs .ns-consent", []);
    globalThis.document.provide("#ns-input", []);
    const store = new Map();
    globalThis.localStorage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    };
    ModelLog.install(redactor);
  }

  /**
   * Give one member site's own rules module the day the board uses.
   *
   * :param folder: The site's folder.
   */
  static async pinToday(folder) {
    const { MemberRules } = await import(pathToFileURL(join(folder, "member-rules.js")).href);
    MemberRules.fixedToday = DeskPage.config.today || null;
  }

  /**
   * Today's date as the board sees it.
   *
   * :return: YYYY-MM-DD.
   */
  static today() {
    return App.today().date;
  }

  /**
   * Load a fresh page: the engine with the desk's network, the page's actions, the
   * members' shared reads, the board and its connector.
   *
   * :return: The DeskPage.
   */
  static async open() {
    const page = new DeskPage();
    await page.boot();
    return page;
  }

  /**
   * Boot as site.js and runtime/index.js do, minus the chat's DOM.
   */
  async boot() {
    const config = DeskPage.config;
    const engine = new Engine({
      originUrl: LocalWeb.DESK,
      byokKey: config.key,
      routerOverride: config.baseUrl,
      modelOverride: config.model || undefined,
    });
    const manifest = await (await fetch(`${LocalWeb.DESK}/agent-manifest.json`)).json();
    const entry = manifest.networks[0];
    // The runtime's own compile: fetch the network file, validate it, pick the router.
    const compiled = await engine._compile(LocalWeb.DESK, manifest, entry, {isTop: true});
    engine.top = {
      network: compiled.network,
      base: LocalWeb.DESK,
      bundleUrl: compiled.bundleUrl,
      integrity: compiled.integrity,
      manifest: manifest,
      llm: compiled.llm,
    };
    engine.mockLLM = compiled.llm.mock;
    engine.publisherFundedLLM = compiled.llm.publisherFunded;
    engine.byokRouter = manifest.llm_router?.byok_router || "";
    // The page's actions, as runtime/action-transport.js loadActionModule registers
    // site-actions.js on the page's own origin.
    const scope = {base: LocalWeb.DESK, network: compiled.network.name};
    await registerActions({register: (definition) => engine.actions.register(scope, definition)});
    for (const member of DeskPage.members) {
      await DeskPage.shareReads(engine, member);
    }
    // site.js: the desk has no irreversible action. A write shows a notice in the chat.
    this.notices = [];
    this.cards = [];
    engine.onActionConfirm = async () => false;
    engine.onActionNotice = (item) => {
      this.notices.push({action: item.action, arguments: item.arguments});
      return {done: () => {}};
    };
    // site.js: calls approved on the board pass; anything else gets the runtime's card,
    // which here is declined and noted.
    engine.onConsent = AssistantMount.consent;
    AssistantMount.defaultConsent = async (info) => {
      this.cards.push({peerLabel: info.peerLabel, peerOrigin: info.peerOrigin, requestText: info.requestText});
      return "decline";
    };
    // A fresh board, as after a page load (js/board.js starts it on the desk's page).
    App.page = new App();
    App.page.start();
    // AssistantMount.connectMembers, with the timed connector.
    const calls = new TimedCalls(engine);
    AssistantMount.calls = calls;
    engine.onLinkRequired = calls.linkFor;
    App.page.connectMembers(calls);
    this.engine = engine;
    this.calls = calls;
    this.app = App.page;
  }

  /**
   * Register one member's shared reads under the member's origin, as their bridge would
   * share them with the desk's origin, and tell the runtime they are loaded.
   *
   * :param engine: The engine.
   * :param member: {base, folder}.
   */
  static async shareReads(engine, member) {
    const manifest = JSON.parse(await readFile(join(member.folder, "agent-manifest.json"), "utf8"));
    const scope = {base: member.base, network: manifest.networks[0].name};
    const bridgeManifest = JSON.parse(await readFile(join(member.folder, "bridge", "agent-manifest.json"), "utf8"));
    const module = await import(pathToFileURL(join(member.folder, "bridge", bridgeManifest.actions.module)).href);
    const own = new ActionRegistry();
    await module.registerActions({register: (definition) => own.register(scope, definition)});
    const caller = new URL(LocalWeb.DESK).origin;
    for (const entry of own.entries.values()) {
      // runtime/action-transport.js serveActionBridge: what the bridge shares with a caller.
      if (entry.availability === "local-only" || !(entry.callerOrigins.includes(caller) || entry.callerOrigins.includes("*"))) {
        continue;
      }
      const definition = {
        name: entry.name,
        description: entry.description,
        inputSchema: entry.inputSchema,
        effect: entry.effect,
        availability: entry.availability,
      };
      if (entry.outputSchema) {
        definition.outputSchema = entry.outputSchema;
      }
      engine.actions.register(scope, definition, async (args, { requestId }) => {
        // In a hidden frame, the bridge runs only reads; anything else needs the
        // member's own window, which this tool never opens.
        if (entry.effect !== "read" || entry.availability === "top-level") {
          throw new Error("This action requires its own confirmation window.");
        }
        validateData(entry.inputSchema, args);
        const value = cloneData(await entry.execute(cloneData(args), {requestId: requestId, callerOrigin: caller}));
        if (entry.outputSchema) {
          validateData(entry.outputSchema, value, "result");
        }
        return value;
      });
    }
    engine.actions.remoteLoads ||= new Map();
    engine.actions.remoteLoads.set(`${scope.base}::${scope.network}`, Promise.resolve());
    // registerRemoteActions tells the registry's listener once a site's reads are in: the
    // desk's connector then takes the label out of the agent's quotes (js/member-calls.js).
    engine.actions.onChange?.();
  }

  /**
   * Check a board operation's result.
   *
   * :param result: {ok, reason}.
   * :param what: What was done, for the message.
   * :return: The result.
   * :raises Error: When the page refused.
   */
  static must(result, what) {
    if (!result || result.ok !== true) {
      throw new Error(`The board refused ${what}: ${result && result.reason ? result.reason : "no reason"}`);
    }
    return result;
  }

  /**
   * Put packages and a deadline on the board, find members, tick some, press Ask and wait
   * for the round to finish, as a visitor on the page does.
   *
   * :param setup: {packages, deadline, handles}, each handle a member's handle, ticked
   *   under every package they can be asked about, or {handle, kinds}, ticked under those
   *   packages only, as the visitor ticks one box per package.
   * :return: {ms, requestTexts, round, log}: the round's time from Ask to team options,
   *   the sentence each member was sent, the round object, and each member's time and
   *   outcome.
   */
  async askRound(setup) {
    const app = this.app;
    DeskPage.must(app.setDeadline(setup.deadline), `the deadline ${setup.deadline}`);
    DeskPage.must(app.setWorkPackages(setup.packages), "the packages");
    DeskPage.must(app.findCandidates(), "finding members");
    for (const entry of setup.handles) {
      if (typeof entry === "string") {
        DeskPage.must(app.selectMember(entry, true), `ticking ${entry}`);
        continue;
      }
      for (const kind of entry.kinds) {
        DeskPage.must(app.selectMember(entry.handle, true, kind), `ticking ${entry.handle} under ${kind}`);
      }
    }
    const requestTexts = {};
    for (const entry of app.toAskState()) {
      requestTexts[entry.handle] = entry.requestText;
    }
    const started = performance.now();
    DeskPage.must(app.askSelected(), "Ask");
    await app.finished;
    return {
      ms: Math.round(performance.now() - started),
      requestTexts: requestTexts,
      round: app.round,
      log: this.calls.log,
    };
  }

  /**
   * Ask one member about one package with no deadline, through the board's own connector and
   * round, without the board's directory: for a site the directory does not list. The desk's
   * peer policy refuses such a site unless the visitor added it by its address.
   *
   * :param member: {handle, name, siteUrl, added}: added true for a site the visitor added.
   * :param item: The package, {kind, size, label}.
   * :return: {member, state, answer}: the round's member, their answer as the board describes
   *   it, and their agent's whole text, or null when there was none.
   */
  async askMember(member, item) {
    const packages = [{...item, follows: null}];
    const round = new MemberRound({
      id: 1,
      scope: "",
      packages: packages,
      deadline: "",
      today: DeskPage.today(),
      members: [{
        handle: member.handle,
        name: member.name,
        sample: true,
        siteAddress: new URL(member.siteUrl).host,
        siteUrl: member.siteUrl,
        networkUrl: `${member.siteUrl}${member.handle}_agent`,
        ...(member.added ? {added: true} : {}),
        packages: [item.kind],
        requestText: RequestText.forPackages(packages, ""),
      }],
    });
    await round.run(this.calls, () => {});
    const entry = this.calls.log[0];
    return {
      member: round.members[0],
      state: round.state().answers[0],
      answer: entry && entry.outcome.ok ? entry.outcome.text : null,
    };
  }

  /**
   * Send one visitor message to the desk's assistant, as the chat does (Engine.runTurn).
   *
   * :param text: The message.
   * :return: {ms, text, board}: the time, the assistant's answer and the board after.
   */
  async chat(text) {
    const started = performance.now();
    const result = await this.engine.runTurn(text);
    return {
      ms: Math.round(performance.now() - started),
      text: result.text,
      board: {
        request: this.app.request,
        deadline: this.app.deadline,
        packages: this.app.packages.map((item) => ({...item})),
      },
    };
  }
}
