// Copied from members/template/tests/site_harness.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// Shared setup and helpers for this member site's tests. Each test file imports it first,
// so each file gets one page, as in one browser tab, with today's date pinned.
// The generator copies this folder into every member site, so nothing here names a
// member: the member comes from member-data.js.
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { MemberRules } from "../member-rules.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";

/**
 * Today in every test: a Tuesday. member-rules.js reads the clock only in today().
 */
export const TODAY = "2026-12-01";
MemberRules.fixedToday = TODAY;

/**
 * The page's address in these tests.
 */
export const BASE = "http://localhost:8080";

/**
 * Most characters one model call may send: the system prompt and every tool definition.
 * The visitor pays for both on every call (the agentify skill's references/network_design.md).
 */
export const CALL_BUDGET = 16000;

/**
 * The page's HTML, as generated.
 */
export const PAGE_HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");

// The page script touches the DOM when it loads, so give it a stand-in first. It knows the
// ids in index.html, so a mistyped id fails instead of passing silently.
globalThis.document = StubDocument.fromHtml(PAGE_HTML, `${BASE}/`);
globalThis.Option = StubOption;

export const { MEMBER } = await import("../member-data.js");
export const NETWORK_NAME = `${MEMBER.handle}_agent`;
const { registerActions } = await import("../site-actions.js");
const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
export const { MemberActions } = await import("../member-actions.js");
// The generated copy of Guild Street's shared package table (shared/package-kinds.json).
export const { PACKAGE_KINDS } = await import("../package-kinds.js");
export const { MemberPage, HouseFront, PlankLetters, FrameSnap } = await import("../page.js");
// site.js boots the runtime only in a browser. Here it gives the greeting and dialogs.
export const { AssistantMount } = await import("../site.js");
export { MemberRules };

/**
 * Builds the runtime objects the browser would build, and works out the expected answers
 * a second way, day by day, without member-rules.js.
 */
export class Harness {
  /**
   * Read the published network and manifest.
   *
   * :return: {config, manifest, network}.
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
   * Return the scope the actions are registered under.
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
   * Make a registry with the page's own actions, as the page registers them.
   *
   * :return: The registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, Harness.scope()),
    });
    return registry;
  }

  /**
   * Make a registry with the actions the bridge shares, as a calling site would get them.
   *
   * :return: The registry.
   */
  static async bridgeRegistry() {
    const registry = new ActionRegistry();
    await registerBridgeActions({
      register: registry.register.bind(registry, Harness.scope()),
    });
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
   * The bridge's action definitions by name.
   *
   * :return: A map of name to definition.
   */
  static bridgeDefinitions() {
    return Harness.definitions(registerBridgeActions);
  }

  /**
   * Build the runner context the engine would pass to runAgent.
   *
   * :param loaded: The result of load().
   * :param registry: The action registry.
   * :param model: The model stand-in.
   * :param isTop: True on the member's own page, false when another site runs the network.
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
   * Decline every confirmation. No member action asks for one.
   *
   * :return: False.
   */
  static async decline() {
    return false;
  }

  /**
   * Find the front agent's tool for an action.
   *
   * :param loaded: The result of load().
   * :param ctx: The runner context.
   * :param name: The action name, without "website_".
   * :return: The tool entry, or undefined when it is not offered.
   */
  static async tool(loaded, ctx, name) {
    const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
    const table = await buildToolTable(ctx, spec, [], null);
    return table.toolByName.get(`website_${name}`);
  }

  /**
   * Call an action as the model would, through its website_* tool.
   *
   * :param name: The action name.
   * :param args: The arguments.
   * :return: The receipt.
   */
  static async call(name, args) {
    const loaded = await Harness.load();
    const ctx = Harness.context(loaded, await Harness.registry(), null);
    return dispatchToolCall(ctx, await Harness.tool(loaded, ctx, name), args, null, []);
  }

  /**
   * Call an action through its tool and return the action's result.
   *
   * :param name: The action name.
   * :param args: The arguments.
   * :return: The result.
   * :raises Error: When the receipt is not "succeeded".
   */
  static async result(name, args) {
    const receipt = await Harness.call(name, args);
    if (receipt.status !== "succeeded") {
      throw new Error(`${name} ${JSON.stringify(args)} ended ${receipt.status}: ${JSON.stringify(receipt)}`);
    }
    return receipt.result;
  }

  /**
   * Add days to a date, with Date only.
   *
   * :param iso: The date.
   * :param days: The days to add.
   * :return: The new date.
   */
  static plusDays(iso, days) {
    const date = new Date(`${iso}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  /**
   * Say whether the member works on a date, with Date only.
   *
   * :param member: The member's data.
   * :param iso: The date.
   * :return: True on a working day.
   */
  static works(member, iso) {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return member.workDays.includes(names[new Date(`${iso}T00:00:00Z`).getUTCDay()]);
  }

  /**
   * Work out a schedule day by day: each working day adds weeklyHours / workDays hours
   * until the work is done. Counted in 1/workDays hours, so it stays in whole numbers.
   *
   * :param member: The member's data.
   * :param hours: The hours of work.
   * :param notBefore: Optional: a date the work cannot start before.
   * :return: {start, days, finish}.
   */
  static expectedSchedule(member, hours, notBefore) {
    let date = member.availableFrom > TODAY ? member.availableFrom : TODAY;
    if (notBefore !== undefined && notBefore > date) {
      date = notBefore;
    }
    while (!Harness.works(member, date)) {
      date = Harness.plusDays(date, 1);
    }
    const start = date;
    let done = 0;
    let days = 0;
    for (;;) {
      if (Harness.works(member, date)) {
        done += member.weeklyHours;
        days += 1;
        if (done >= hours * member.workDays.length) {
          return {
            start: start,
            days: days,
            finish: date,
          };
        }
      }
      date = Harness.plusDays(date, 1);
    }
  }

  /**
   * Find the hours a quote is for: the member's own hours for the package at the size
   * given, or the hours given. Read straight from the data, without member-rules.js.
   *
   * :param member: The member's data.
   * :param args: {packageId, size or hours}.
   * :return: The hours.
   */
  static hoursFor(member, args) {
    if (args.size === undefined) {
      return args.hours;
    }
    return member.packages.find((item) => item.id === args.packageId).hours[args.size];
  }

  /**
   * Work out a quote a second way: the hours from the data, the schedule day by day, the
   * rush window by counting days, and the price from the hours and the rate. With no
   * deadline nothing is rushed.
   *
   * :param member: The member's data.
   * :param args: {packageId, size or hours, deadline and notBefore (optional)}, already valid.
   * :return: {hours, start, daysNeeded, finish, feasible, rush, price}.
   */
  static expectedQuote(member, args) {
    const hours = Harness.hoursFor(member, args);
    const schedule = Harness.expectedSchedule(member, hours, args.notBefore);
    const hasDeadline = args.deadline !== undefined;
    const feasible = !hasDeadline || schedule.finish <= args.deadline;
    let rush = false;
    if (hasDeadline) {
      const decisive = feasible ? args.deadline : schedule.finish;
      let daysAway = 0;
      while (Harness.plusDays(TODAY, daysAway) < decisive) {
        daysAway += 1;
      }
      rush = member.rushSurchargePct > 0 && member.rushWithinDays > 0 && daysAway < member.rushWithinDays;
    }
    const percent = 100 + (rush ? member.rushSurchargePct : 0);
    const cents = Math.round((hours * Math.round(member.rate.amount * 100) * percent) / 100);
    return {
      hours: hours,
      start: schedule.start,
      daysNeeded: schedule.days,
      finish: schedule.finish,
      feasible: feasible,
      rush: rush,
      price: cents / 100,
    };
  }

  /**
   * Read all the text an element and its children hold.
   *
   * :param element: A stand-in element.
   * :return: The text, joined with spaces.
   */
  static text(element) {
    const parts = [element.textContent || ""];
    for (const child of element.children) {
      parts.push(typeof child === "string" ? child : Harness.text(child));
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  /**
   * Escape text as the generator does for HTML.
   *
   * :param text: The text.
   * :return: The escaped text.
   */
  static escapeHtml(text) {
    return text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\"", "&quot;")
      .replaceAll("'", "&#39;");
  }
}

/**
 * A model stand-in whose reply may make several tool calls at once, as a real model's
 * first reply does when it reads everything it needs together.
 */
export class BatchModel {
  /**
   * Create the model from its script.
   *
   * :param steps: Each step is {calls: [{tool, arguments}]} or {text}.
   */
  constructor(steps) {
    this.steps = steps;
    this.calls = [];
  }

  /**
   * Return the next scripted reply.
   *
   * :param request: The runtime's request, with tools and messages.
   * :return: A reply with content and toolCalls.
   * :raises Error: When the runtime asks for more replies than the script has.
   */
  async chat(request) {
    this.calls.push({
      tools: Array.from(request.tools || []),
      messages: Array.from(request.messages || []),
    });
    const step = this.steps[this.calls.length - 1];
    if (step === undefined) {
      throw new Error(`BatchModel ran out of steps after ${this.steps.length} replies.`);
    }
    if (!step.calls) {
      return {
        content: step.text,
        toolCalls: [],
      };
    }
    const toolCalls = [];
    step.calls.forEach((call, index) => {
      toolCalls.push({
        id: `call-${this.calls.length}-${index}`,
        type: "function",
        function: {
          name: call.tool,
          arguments: JSON.stringify(call.arguments || {}),
        },
      });
    });
    return {
      content: "",
      toolCalls: toolCalls,
    };
  }

  /**
   * Return the names of the tools offered on a given call.
   *
   * :param index: The zero-based call number.
   * :return: The tool names.
   */
  toolNames(index) {
    const names = [];
    for (const tool of this.calls[index].tools) {
      names.push(tool.function.name);
    }
    return names;
  }

  /**
   * Return the parsed tool results sent back on a given call.
   *
   * :param index: The zero-based call number.
   * :return: The parsed tool messages.
   */
  toolResults(index) {
    const results = [];
    for (const message of this.calls[index].messages) {
      if (message.role === "tool") {
        results.push(JSON.parse(message.content));
      }
    }
    return results;
  }
}

/**
 * The caller's side of docs/08-member-reply-protocol.md, as far as these tests need it: it
 * reads a request and an answer the way a calling site does, and finds an amount, a number
 * of hours or a date in an answer that the member's own quotes do not hold. It is written
 * here, from the protocol, and does not share code with any calling site.
 */
export class ReplyForm {
  /**
   * The words of one package in a request: a size, a kind and the label in brackets.
   */
  static PART = String.raw`(small|standard|large) ([a-z]+)`;

  /**
   * The due part of a request: a date, or no deadline.
   */
  static DUE = String.raw`(due \d{4}-\d{2}-\d{2}|with no deadline)`;

  /**
   * Read a request in the caller's form (protocol section 1).
   *
   * :param text: The request.
   * :return: {deadline, packages: [{size, kind, label}]}, or null when the text is not in
   *   the caller's form, which makes it an ordinary question.
   */
  static parseRequest(text) {
    const one = new RegExp(`^Can you take an? ${ReplyForm.PART} package \\((.+)\\) ${ReplyForm.DUE}\\?$`).exec(text);
    if (one) {
      return {
        deadline: ReplyForm.deadlineOf(one[4]),
        packages: [{size: one[1], kind: one[2], label: one[3]}],
      };
    }
    const many = new RegExp(`^Can you take these, ${ReplyForm.DUE}: (.+)\\?$`).exec(text);
    if (!many) {
      return null;
    }
    const packages = [];
    for (const part of many[2].split("; ")) {
      const found = new RegExp(`^${ReplyForm.PART} \\((.+)\\)$`).exec(part);
      if (!found) {
        return null;
      }
      packages.push({size: found[1], kind: found[2], label: found[3]});
    }
    return {
      deadline: ReplyForm.deadlineOf(many[1]),
      packages: packages,
    };
  }

  /**
   * Read the due part of a request.
   *
   * :param due: "due YYYY-MM-DD" or "with no deadline".
   * :return: The date, or null.
   */
  static deadlineOf(due) {
    return due.startsWith("due ") ? due.slice(4) : null;
  }

  /**
   * Read an answer by the prefixes of its first three lines (protocol section 3), ignoring
   * case and spaces around them.
   *
   * :param text: The agent's answer.
   * :param asked: The kinds the request named.
   * :return: {ok: true, takes, declines, conditions, rest} or {ok: false, problem}.
   */
  static parseAnswer(text, asked) {
    const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    const found = {};
    for (const [index, name] of ["takes", "declines", "conditions"].entries()) {
      const match = new RegExp(`^${name}\\s*:\\s*(.*)$`, "i").exec(lines[index] || "");
      if (!match) {
        return {ok: false, problem: `The line ${index + 1} is not ${name.toUpperCase()}:.`};
      }
      found[name] = match[1].trim();
    }
    const listed = [];
    for (const name of ["takes", "declines"]) {
      const kinds = found[name].toLowerCase() === "none" ? [] : found[name].split(",").map((kind) => kind.trim().toLowerCase());
      found[name] = kinds;
      listed.push(...kinds);
    }
    for (const kind of listed) {
      if (!asked.includes(kind) || !PACKAGE_KINDS.kinds.some((item) => item.id === kind)) {
        return {ok: false, problem: `The kind "${kind}" is not one that was asked about.`};
      }
    }
    for (const kind of asked) {
      const count = listed.filter((item) => item === kind).length;
      if (count !== 1) {
        return {ok: false, problem: `The kind "${kind}" is in ${count} of the first two lines.`};
      }
    }
    return {
      ok: true,
      takes: found.takes,
      declines: found.declines,
      conditions: found.conditions,
      rest: lines.slice(3).join(" "),
    };
  }

  /**
   * Find what in an answer's text differs from the member's own quotes (protocol
   * section 3): an amount of money, a number of hours or a date that no quote holds.
   *
   * The member's working rules are left out of the text first: the agent must quote a rule
   * as its owner wrote it, and a rule can hold a number, such as "20 hours or more". A
   * caller that checks the text must do the same, or it rejects an answer that quotes it.
   *
   * :param text: The answer's text.
   * :param quotes: The quote_work results for the member, from the member's own site.
   * :param rules: The member's working rules, from get_profile.
   * :return: The differences, as text.
   */
  static mismatches(text, quotes, rules) {
    for (const rule of rules) {
      text = text.replaceAll(rule, " ");
    }
    const dates = new Set();
    const amounts = new Set();
    const hours = new Set();
    for (const quote of quotes) {
      if (!quote.ok) {
        continue;
      }
      for (const day of [quote.deadline, quote.notBefore, quote.start, quote.earliestFinish, quote.nextStart]) {
        if (day) {
          dates.add(day.date);
        }
      }
      for (const amount of [quote.price, quote.basePrice, quote.rushSurcharge]) {
        amounts.add(amount);
      }
      hours.add(quote.hours);
    }
    const problems = [];
    for (const [date] of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) {
      if (!dates.has(date)) {
        problems.push(`date ${date}`);
      }
    }
    for (const [, amount] of text.matchAll(/[$€£¥]\s?(\d+(?:,\d{3})*(?:\.\d+)?)/g)) {
      if (!amounts.has(Number(amount.replaceAll(",", "")))) {
        problems.push(`amount ${amount}`);
      }
    }
    for (const [, count] of text.matchAll(/\b(\d+)\s*(?:hours?|hrs?)\b/gi)) {
      if (!hours.has(Number(count))) {
        problems.push(`${count} hours`);
      }
    }
    return problems;
  }

  /**
   * Count the sentences after the three lines.
   *
   * :param rest: The text after the three lines.
   * :return: The number of sentences.
   */
  static sentenceCount(rest) {
    return rest === "" ? 0 : rest.split(/(?<=[.!?])\s+/).length;
  }
}
