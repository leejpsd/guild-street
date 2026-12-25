// Mounts the assistant inside the Guild Street desk page. index.html loads it with:
//   <script type="module" src="site.js"></script>
// The page has the mount markup from the skill's assistant-section.html.
// The desk has no irreversible action: DIALOGS is empty, and the runtime's own dialog
// covers any chat form or partner action.
// After boot it gives the board the connector that asks members' agents (js/member-calls.js),
// so the board's Ask button works, and lets through, without a second card, only the calls
// the visitor approved on the board.
// It also dresses the assistant's column as the guildmaster's (design/v2), from the page and
// without changing the runtime: the model in use under the conversation, a fold for the
// conversation, a name for the chat input, and each change the assistant makes to the page
// said in one plain line and what it sent in words, with the exact call folded under them.
import { App } from "./js/board.js";
import { AskedWork } from "./js/asked-work.js";
import { Figures } from "./js/figures.js";
import { MemberCalls } from "./js/member-calls.js";
import { Packages } from "./js/packages.js";
import { RelayCalls } from "./js/relay-calls.js";
import { VisitorWords } from "./js/visitor-words.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "Tell me the job; I'll split it into packages. I can't pay, hire or sign anything.";

  /**
   * The chat input's name for screen readers: the runtime gives it a placeholder only.
   */
  static INPUT_LABEL = "Message the guildmaster";

  /**
   * The runtime's controls the organizers' Stage 1 check drives, with their
   * data-agent-check marks.
   */
  static CHECK_MARKS = [
    ["#ns-key", "key"],
    ["#ns-apply", "key-save"],
    ["#ns-input", "input"],
    ["#ns-send", "send"],
  ];

  /**
   * The one line the chat shows for a change the assistant makes to the page, by action,
   * once it is done. A change to the page by any other action gets DONE_OTHER.
   */
  static DONE = {
    set_request: "The guildmaster pinned your request to the board.",
    choose_team_option: "The guildmaster marked the team you chose.",
  };

  static DONE_OTHER = "The guildmaster updated your board.";

  /**
   * Who the chat says is working while an answer is made, by the agent's id in the network
   * (runtime/turn-status.js). The scoper is the guildmaster's own helper: visitors know of one
   * agent here, so its work is said as his.
   */
  static AGENT_NAMES = {desk: "The guildmaster", scoper: "The guildmaster"};

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {};

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      booted.engine.agentNames = AssistantMount.AGENT_NAMES;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      AssistantMount.connectMembers(booted.engine);
      AssistantMount.followVisitor(booted.engine);
      AssistantMount.followSplit(booted.engine);
      AssistantMount.plainNotices(booted.engine);
      AssistantMount.countPackages(booted.engine);
      AssistantMount.showReadiness(booted.engine, status);
      // Dressing the column is only the look: if it fails, the assistant still works, in the
      // runtime's own plain look, and is not reported as unable to load.
      try {
        AssistantMount.dressColumn(booted.engine);
      } catch (error) {
        console.error("The assistant's column could not be dressed; it keeps the runtime's look.", error);
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      AssistantMount.problem = AssistantMount.whyNot(error);
      status.textContent = `The assistant could not load: ${AssistantMount.problem.detail}. You can still use the page directly.`;
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Why the assistant could not load, once it could not: whyNot()'s answer. The street says it
   * too, with fewer words (js/street-panel.js).
   */
  static problem = null;

  /**
   * Say why the assistant could not load, in words for the visitor. A mistake in this page's
   * agent network is named as the runtime names it, such as a missing tool, as a member's card
   * does; an address, a file name or code is not shown, and the whole error is in the console.
   *
   * :param error: What stopped it.
   * :return: {kind, detail}: kind "network" (the published agent network is not valid), "files"
   *   (a file of this site could not be read) or "error" (anything else), and the reason, to
   *   follow "The assistant could not load: ".
   */
  static whyNot(error) {
    const message = String((error && error.message) || error);
    const invalid = /^Network '[^']*' \([^)]*\) failed validation: (.+)$/s.exec(message);
    if (invalid) {
      return {kind: "network", detail: `this page's agent network has a mistake (${invalid[1].split("; ")[0].replace(/\.$/, "").slice(0, 200)})`};
    }
    if (/^(?:manifest )?fetch \d{3} for |failed to fetch|fetch failed|networkerror|load failed|module script failed|loading dynamically imported module/i.test(message)) {
      return {kind: "files", detail: "one of its files could not be read. Reload the page to try again"};
    }
    return {kind: "error", detail: "it stopped with an error"};
  }

  /**
   * Give the board the connector that asks members' agents, and make it the runtime's
   * source of link addresses, in place of the runtime's prompt that asks the visitor for a
   * URL: it gives none.
   *
   * :param engine: The runtime's engine.
   * :return: The connector.
   */
  static connectMembers(engine) {
    const calls = new MemberCalls(engine);
    AssistantMount.calls = calls;
    engine.onLinkRequired = calls.linkFor;
    if (App.page) {
      App.page.connectMembers(calls);
      calls.onLog = () => App.holdPage(() => App.page.notify());
    }
    return calls;
  }

  /**
   * Keep what the visitor types in the chat, from the runtime's trace, so the board can
   * check that the request the assistant records is in their words (js/visitor-words.js).
   *
   * :param engine: The runtime's engine, with its trace bus.
   */
  static followVisitor(engine) {
    engine.trace.addEventListener("event", (event) => VisitorWords.fromTrace(event.detail));
  }

  /**
   * The desk's tool that splits a request into work packages (guild_desk.hocon).
   */
  static SPLITTER = "scoper";

  /**
   * Tell the board while the assistant splits the request, from the runtime's trace: a
   * call of the scoper tool starts and ends a span, so the board's Scope step can say it
   * is waiting and for how long.
   *
   * :param engine: The runtime's engine, with its trace bus.
   */
  static followSplit(engine) {
    const host = new URL(document.URL).host;
    engine.trace.addEventListener("event", (event) => AssistantMount.onSplitTrace(event.detail, host));
  }

  /**
   * Pass one trace event on to the board when it starts or ends a scoper call on this
   * site (a member's agent runs in this browser too, on its own site's host), or starts or
   * ends a visitor's turn: its end ends any call left open, such as one that failed, and the
   * guildmaster's reading of the request, and says whether he answered (App.endTurn()).
   *
   * :param event: A trace event: {phase, kind, id, tool, origin, pageCode, input, status,
   *   noAnswer, maxSteps}.
   * :param host: This page's host, such as "127.0.0.1:8080".
   */
  static onSplitTrace(event, host) {
    if (!App.page || !event || typeof event !== "object") {
      return;
    }
    if (event.kind === "tool" && event.tool === AssistantMount.SPLITTER && event.origin === host && (event.phase === "start" || event.phase === "end")) {
      App.page.setSplitting(event.id, event.phase === "start");
    } else if (event.kind === "run" && event.origin === host && event.phase === "start" && !event.pageCode) {
      // The request itself, sent from the chat (js/kept-request.js puts it there) as "Pin it" sends it.
      if (App.page.request && App.page.packages.length === 0 && String(event.input || "").trim() === App.page.request && !App.page.reading) {
        App.page.setReading(true);
      }
      App.page.readingStarted();
    } else if (event.kind === "run" && event.phase === "end" && !event.pageCode) {
      App.page.endTurn(AssistantMount.turnEnd(event));
    }
  }

  /**
   * How a visitor's turn ended, for the board, from the runtime's trace: the reason the
   * runtime gave for a turn without an answer (runtime/runner.js, noAnswer), or that it failed,
   * and then whether the board shows the relay's refusal (RecordedRun.offerSwitch()).
   *
   * :param event: The turn's end: {status, noAnswer, maxSteps, durationMs}.
   * :return: Null when he answered, else {reason, steps} as App.noAnswerText() takes it.
   */
  static turnEnd(event) {
    if (event.status !== "error") {
      return null;
    }
    if (event.noAnswer) {
      return {reason: event.noAnswer, steps: event.maxSteps};
    }
    // The notice stays once the AI answers again, so a later turn that failed for a reason of its
    // own is not put down to it.
    const notice = document.querySelector("#relay-down");
    const theirs = !RelayCalls.page.isAnswering() || RelayCalls.page.failedSince(Date.now() - (event.durationMs || 0));
    return {reason: notice && !notice.hidden && theirs ? "refused" : "failed"};
  }

  /**
   * The runtime's two controls whose words start with a gear character. No eye sees it here, and a
   * screen reader reads it out in their names.
   */
  static GEARED = ["#agent-app .ns-settings > summary", "#agent-app .ns-devtoggle"];

  /**
   * Name "AI model settings" and "Developer" by their words only. The runtime writes them once, when
   * it mounts, and after that only changes their classes.
   */
  static plainNames() {
    for (const selector of AssistantMount.GEARED) {
      const control = document.querySelector(selector);
      if (control) {
        control.textContent = control.textContent.replace(/^\s*⚙\uFE0F?\s*/, "");
      }
    }
  }

  /**
   * Dress the assistant's column once the runtime has mounted: the chat input's name, the names
   * of its settings and its Developer switch without their glyph, the fold for the conversation, and the model in
   * use under it, kept up to date from the runtime's trace.
   *
   * :param engine: The runtime's engine.
   */
  static dressColumn(engine) {
    const input = document.querySelector("#ns-input");
    if (input) {
      input.setAttribute("aria-label", AssistantMount.INPUT_LABEL);
    }
    // Stage 1 conformance: the organizers' check drives these controls by their marks
    // (data-agent-check): the AI model settings' key field and its save button, the message
    // box and Send.
    for (const [selector, mark] of AssistantMount.CHECK_MARKS) {
      const control = document.querySelector(selector);
      if (control) {
        control.setAttribute("data-agent-check", mark);
      }
    }
    AssistantMount.plainNames();
    const fold = document.querySelector("#gm-fold");
    fold.hidden = false;
    fold.addEventListener("click", () => {
      AssistantMount.foldChosen = true;
      AssistantMount.setFolded(!document.querySelector("#assistant").className.includes("is-folded"));
    });
    AssistantMount.foldPastScope();
    AssistantMount.showModel(engine, AssistantMount.declaredModel(engine));
    const host = new URL(document.URL).host;
    engine.trace.addEventListener("event", (event) => {
      const detail = event.detail || {};
      // A visitor's new message unfolds the conversation, so its answer shows.
      if (detail.kind === "run" && detail.phase === "start" && !detail.pageCode) {
        AssistantMount.setFolded(false);
      }
      // The model a call on this site actually asked for.
      if (detail.kind === "model_call" && detail.phase === "start" && detail.origin === host && detail.model) {
        AssistantMount.showModel(engine, detail.model);
      }
    });
  }

  /**
   * True once the visitor used the fold button: the page then never folds or opens the
   * conversation for them, except to show the answer to a message they send.
   */
  static foldChosen = false;

  /**
   * Fold the conversation once, when the board first moves on from Scope: from Members
   * on, each step is about the board, and the guildmaster's column keeps his name, the
   * input, the model in use and "Show the conversation". A visitor who already used the
   * fold keeps their choice, and a message they send opens it again (dressColumn()).
   */
  static foldPastScope() {
    const desk = document.querySelector("#desk");
    if (!desk || typeof MutationObserver === "undefined") {
      return;
    }
    const observer = new MutationObserver(() => {
      const step = desk.getAttribute("data-step");
      if (step && step !== "scope") {
        observer.disconnect();
        if (!AssistantMount.foldChosen) {
          AssistantMount.setFolded(true);
        }
      }
    });
    observer.observe(desk, {attributes: true, attributeFilter: ["data-step"]});
  }

  /**
   * Fold the conversation away, or show it again. The input line stays.
   *
   * :param folded: True to fold it.
   */
  static setFolded(folded) {
    const column = document.querySelector("#assistant");
    App.setClass(column, "is-folded", folded);
    const fold = document.querySelector("#gm-fold");
    fold.setAttribute("aria-expanded", folded ? "false" : "true");
    fold.textContent = folded ? "Show the conversation" : "Hide the conversation";
  }

  /**
   * The model the runtime sends for this site's assistant before any call: the visitor's
   * own model when their setup names one (a connected Otari setup does), else the front
   * agent's, else the network's.
   *
   * :param engine: The runtime's engine.
   * :return: The model's name, or "" when none is set.
   */
  static declaredModel(engine) {
    const network = engine.top ? engine.top.network : null;
    const front = network && typeof network.findFrontMan === "function" ? network.getAgentSpec(network.findFrontMan()) : null;
    const config = network && network.config ? network.config : null;
    return String(engine.modelOverride || front?.llm_config?.model_name || config?.llm_config?.model_name || "").trim();
  }

  /**
   * Say under the conversation that a model answers and who pays, and give the model to the board,
   * which names it under "How your data moves" and in the record of what left this browser.
   *
   * :param engine: The runtime's engine.
   * :param model: The model's name.
   */
  static showModel(engine, model) {
    if (!App.page) {
      return;
    }
    const line = AssistantMount.modelLine({
      mock: Boolean(engine.mockLLM),
      paidBySite: Boolean(engine.publisherFundedLLM),
      needsKey: AssistantMount.needsKey(engine),
    });
    App.page.setModelInUse(engine.mockLLM ? "the demo mock" : model, line);
  }

  /**
   * The line under the conversation that says an AI model answers and who pays for it. Its identifier
   * is under "How your data moves" (App.setModelInUse()).
   *
   * :param route: {mock, paidBySite, needsKey}.
   * :return: The line.
   */
  static modelLine(route) {
    if (route.mock) {
      return "The demo mock answers here, no real AI model.";
    }
    const who = "An AI model answers as the guildmaster and as every member's agent";
    if (route.needsKey) {
      return `${who}, once you add your AI provider key.`;
    }
    return route.paidBySite
      ? `${who}; Guild Street pays for it, up to a daily limit.`
      : `${who}, on your own AI account.`;
  }

  /**
   * Say each change the assistant makes to the page in one plain line in the chat. The
   * runtime's notice (runtime/action-notice.js) still builds the entry, with the action,
   * its site, its arguments and the outcome, before the change runs; this keeps all of it,
   * writes the plain line as its title, and says the arguments in words under it. Spec 3.1 asks
   * that the destination and the arguments be shown before a write: both are, without opening
   * anything, in words a visitor reads (callWords(), and the site on the fold's own line). The exact
   * call as it is sent is folded under them, as the skill's confirmation dialog keeps it
   * under "Technical details". A change this cannot say whole in words keeps its exact call open.
   *
   * :param engine: The runtime's engine.
   */
  static plainNotices(engine) {
    const show = engine.onActionNotice;
    if (typeof show !== "function") {
      return;
    }
    engine.onActionNotice = (item) => {
      const notice = show(item);
      if (!notice || !notice.element) {
        return notice;
      }
      AssistantMount.dressNotice(notice.element, item, false, null);
      return {
        element: notice.element,
        done: (receipt) => {
          notice.done?.(receipt);
          AssistantMount.dressNotice(notice.element, item, true, receipt);
        },
      };
    };
  }

  /**
   * How a reply says how many packages there are: "three packages", "3 work packages", "that
   * makes four". Not the board's limit ("a board holds four packages").
   */
  static COUNT_SAID = /(?<!\b(?:holds?|holding|up to|at most|only|maximum of|limit of|than)\s+)\b(\d+|one|two|three|four|five|six|seven|eight)\s+(?:(?:new|work|separate)\s+)*packages?\b|\b(?:makes|totals?(?:\s+of)?)\s+(\d+|one|two|three|four|five|six|seven|eight)\b/gi;

  /**
   * Add the board's own count under a reply that says another number of packages, so the
   * number the visitor is left with is the one code counted (a reply once said "three
   * packages", then "that makes four"). The assistant is told to give the board's summary, which holds the
   * count; this is for when it counts all the same. Its words are never changed.
   *
   * :param text: The reply.
   * :param count: How many packages the board has now.
   * :return: The reply, with the line when it says another number.
   */
  static countChecked(text, count) {
    const words = ["", "one", "two", "three", "four", "five", "six", "seven", "eight"];
    const said = [...String(text).matchAll(AssistantMount.COUNT_SAID)].map((match) => (match[1] || match[2]).toLowerCase());
    const wrong = said.some((number) => (/^\d/.test(number) ? Number(number) : words.indexOf(number)) !== count);
    return count > 0 && wrong ? `${text}\n\nThe board counts ${Figures.count(count, "package", "packages")}.` : text;
  }

  /**
   * The board's count as countPackages() last added it under a reply, until markCount() has
   * found it in the chat; "" for none.
   */
  static countLine = "";

  /**
   * Once the runtime shows a reply with the board's count under it, mark that line as the
   * page's own (board-world.css .gm-board-count), so it does not read as the guildmaster's.
   */
  static markCount() {
    const messages = typeof MutationObserver === "undefined" ? null : document.querySelector("#ns-msgs");
    if (!messages) {
      return;
    }
    new MutationObserver(() => {
      if (!AssistantMount.countLine) {
        return;
      }
      const line = [...messages.querySelectorAll(".ns-msg.bot > p:last-child")].findLast((p) => p.textContent === AssistantMount.countLine);
      if (line) {
        line.classList.add("gm-board-count");
        AssistantMount.countLine = "";
      }
    }).observe(messages, {childList: true, subtree: true});
  }

  /**
   * Check each reply's count of packages against the board (countChecked()), before the
   * runtime shows it, and note what the reply offers to add.
   *
   * :param engine: The runtime's engine.
   */
  static countPackages(engine) {
    AssistantMount.markCount();
    const run = engine.runTurn;
    if (typeof run !== "function") {
      return;
    }
    engine.runTurn = async (...args) => {
      const result = await run.apply(engine, args);
      if (result && typeof result.text === "string") {
        // What he offers to add, for a "Yes, please." that names no work (js/visitor-words.js).
        const parts = result.presentation && Array.isArray(result.presentation.components) ? result.presentation.components : [];
        VisitorWords.replied([result.text, ...parts.map((part) => part.title).filter((title) => typeof title === "string")].join("\n"));
      }
      if (result && typeof result.text === "string" && App.page && !App.page.replay) {
        const checked = AssistantMount.countChecked(result.text, App.page.packages.length);
        AssistantMount.countLine = checked === result.text ? "" : checked.slice(result.text.length).trim();
        result.text = checked;
      }
      return result;
    };
  }

  /**
   * The arguments of each of the page's writes that callWords() has words for, by action, and
   * those of each package and each piece left out (site-actions.js, inputSchema).
   */
  static SAID = {
    set_request: ["request", "deadline"],
    set_work_packages: ["packages", "leftOut"],
    choose_team_option: ["option"],
  };

  static SAID_PACKAGE = ["kind", "size", "label", "follows"];

  static SAID_LEFT_OUT = ["words", "kind"];

  /**
   * What a change sends, in words: the request as it is written with its date; every package by
   * its name, its kind, its size and what it comes after, and what is left out; or the team
   * chosen. All of it or none: an argument with no words here, or a value the words cannot say,
   * gives "", and the notice then keeps the exact call open, so nothing sent is hidden.
   *
   * :param item: The write: {action, origin, effect, arguments}.
   * :return: The words, one sentence a line, or "" for a change these cannot say whole.
   */
  static callWords(item) {
    const args = item.arguments;
    if (!Object.hasOwn(AssistantMount.SAID, item.action) || !AssistantMount.holdsOnly(args, AssistantMount.SAID[item.action])) {
      return "";
    }
    if (item.action === "set_request") {
      return AssistantMount.requestWords(args);
    }
    if (item.action === "set_work_packages") {
      return AssistantMount.packageWords(args);
    }
    return AssistantMount.teamWords(args);
  }

  /**
   * Say whether a value is a plain object with no name outside a list.
   */
  static holdsOnly(value, names) {
    return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((name) => names.includes(name));
  }

  /**
   * A text that was sent, on one line, so it cannot pass for another line of the notice; "" for
   * anything that is not a text.
   */
  static oneLine(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  /**
   * The words for set_request. A date is said as a day only when it is a day of the calendar:
   * "2027-02-30" stays as it was sent, not read as the second of March.
   */
  static requestWords(args) {
    const said = [];
    if (args.request !== undefined) {
      const request = AssistantMount.oneLine(args.request);
      if (!request) {
        return "";
      }
      said.push(`“${request}”`);
    }
    if (args.deadline !== undefined) {
      const deadline = AssistantMount.oneLine(args.deadline);
      if (!deadline) {
        return "";
      }
      said.push(`Due ${Figures.isDate(args.deadline) ? Figures.dayText(args.deadline) : deadline}.`);
    }
    return said.join(" ");
  }

  /**
   * The board's name for a kind of work, in lower case, or "" when the text before it already
   * says it: "Landing page design" needs no "(design)".
   */
  static kindUnsaid(text, kind) {
    const name = Packages.kind(kind).label.toLowerCase();
    return ` ${text.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, " ")} `.includes(` ${name} `) ? "" : name;
  }

  /**
   * The words for set_work_packages: a line for each package, then the size they all share,
   * then what is left out.
   */
  static packageWords(args) {
    const list = args.packages;
    const left = args.leftOut === undefined ? [] : args.leftOut;
    const known = (entry) => AssistantMount.holdsOnly(entry, AssistantMount.SAID_PACKAGE)
      && Packages.kind(entry.kind) !== null && Packages.size(entry.size) !== null && AssistantMount.oneLine(entry.label) !== "";
    if (!Array.isArray(list) || !Array.isArray(left) || !list.every(known)) {
      return "";
    }
    const shared = list.length > 1 && list.every((entry) => entry.size === list[0].size);
    const said = [];
    for (const entry of list) {
      const label = AssistantMount.oneLine(entry.label);
      const details = [AssistantMount.kindUnsaid(label, entry.kind), shared ? "" : entry.size].filter(Boolean).join(", ");
      let after = "";
      if (entry.follows !== undefined && entry.follows !== null && entry.follows !== "") {
        const first = list.find((other) => other.kind === entry.follows);
        if (!first) {
          return "";
        }
        // Two packages can have one name: the kind then says which is meant.
        const name = AssistantMount.oneLine(first.label);
        const twice = list.filter((other) => AssistantMount.oneLine(other.label).toLowerCase() === name.toLowerCase()).length > 1;
        after = twice ? ` after ${name} (${Packages.kind(first.kind).label.toLowerCase()})` : ` after ${name}`;
      }
      said.push(`${label}${details ? ` (${details})` : ""}${after}.`);
    }
    if (!list.length) {
      said.push("Removes every work package from your board.");
    } else if (shared) {
      said.push(`All ${list[0].size} size.`);
    }
    const out = [];
    for (const entry of left) {
      const words = AssistantMount.holdsOnly(entry, AssistantMount.SAID_LEFT_OUT) ? AssistantMount.oneLine(entry.words) : "";
      const other = entry?.kind === AskedWork.OTHER;
      if (!words || (!other && Packages.kind(entry.kind) === null)) {
        return "";
      }
      const kind = other ? "other work" : AssistantMount.kindUnsaid(words, entry.kind);
      out.push(kind ? `${words} (${kind})` : words);
    }
    if (out.length) {
      said.push(`Left out: ${out.join("; ")}.`);
    }
    return said.join("\n");
  }

  /**
   * The words for choose_team_option: the team's name on the board, which tells two teams of
   * the same members apart, and who is in it.
   */
  static teamWords(args) {
    const round = App.page && App.page.round;
    const option = round && round.teams && typeof args.option === "string" ? round.option(args.option) : null;
    if (!option) {
      return "";
    }
    const team = round.optionState(option);
    const name = team.withYours
      ? App.optionName(team, round.teams.combinations.filter((combination) => combination.withYours).length, true)
      : App.chosenName(team, round.teams);
    return `${name}: ${[...new Set(team.work.map((entry) => entry.member))].join(" + ")}.`;
  }

  /**
   * Make the runtime's title the plain line, for one notice, or bring it up to date; before the
   * change runs, say in words what it sends, and fold the exact call under them. The runtime
   * rewrites the title and the outcome, so no element is added; all of them stay in the entry and
   * stay visible (skin.css).
   *
   * :param element: The runtime's notice entry.
   * :param item: The write: {action, origin, effect, arguments}.
   * :param finished: False while the change runs, true once the runtime gave its outcome.
   * :param receipt: The runtime's receipt, or null when nothing ran.
   */
  static dressNotice(element, item, finished, receipt) {
    let line = element.querySelector(".ns-action-notice-title");
    if (!line) {
      // An entry without the runtime's title: the plain line goes at the end.
      line = element.querySelector(".gm-note-line");
      if (!line) {
        line = (element.ownerDocument || document).createElement("p");
        line.className = "gm-note-line";
        element.append(line);
      }
    }
    if (!String(element.className ?? "").includes("gm-note")) {
      App.setClass(element, "gm-note", true);
      // The arguments can run longer than their box: let the keyboard reach it to scroll.
      const args = element.querySelector(".ns-action-notice-args");
      if (args) {
        args.setAttribute("tabindex", "0");
        args.setAttribute("role", "group");
        args.setAttribute("aria-label", `Arguments of ${item.action}`);
      }
      const said = element.querySelector(".ns-action-notice-said");
      const exact = element.querySelector(".ns-action-notice-exact");
      const words = AssistantMount.callWords(item);
      if (said && exact && words) {
        said.textContent = words;
        exact.querySelector("summary").textContent = `Call to ${new URL(item.origin).host}`;
        exact.open = false;
      }
    }
    const board = finished ? AssistantMount.boardWords(item, receipt) : "";
    const said = element.querySelector(".ns-action-notice-said");
    if (board && said) {
      said.textContent = board;
    }
    line.textContent = AssistantMount.noteText(item, finished, receipt);
  }

  /**
   * The words of set_work_packages once it has run, when the board holds a package under
   * another name than the one sent, or did not take one: the chat then names the packages as
   * the board does, and says that the names as sent are in the exact call, folded under them.
   *
   * :param item: The write: {action, origin, effect, arguments}.
   * :param receipt: The runtime's receipt, or null when nothing ran.
   * :return: The words, or "" to leave what was said before the change ran.
   */
  static boardWords(item, receipt) {
    const result = receipt && receipt.status === "succeeded" ? receipt.result : null;
    // With no words for the call as it was sent, the exact call stays open and nothing changes.
    if (item.action !== "set_work_packages" || !result || result.ok === false || !Array.isArray(result.packages) || !AssistantMount.callWords(item)) {
      return "";
    }
    const sent = item.arguments.packages;
    const board = result.packages.map(({kind, size, label, follows}) => ({kind: kind, size: size, label: label, follows: follows}));
    const renamed = board.filter((entry) => sent.some((old) => old.kind === entry.kind && AssistantMount.oneLine(old.label) !== entry.label)).length;
    const dropped = sent.filter((old) => !board.some((entry) => entry.kind === old.kind));
    if (!renamed && !dropped.length) {
      return "";
    }
    const words = AssistantMount.packageWords({...item.arguments, packages: board});
    if (!words) {
      return "";
    }
    const left = dropped.map((old) => `The board did not take the ${Packages.kind(old.kind).label.toLowerCase()} package.`);
    const note = renamed ? [`The board reworded ${renamed === 1 ? "one name" : `${renamed} names`}. The call below has ${renamed === 1 ? "it" : "them"} as sent.`] : [];
    return [words, ...left, ...note].join("\n");
  }

  /**
   * The plain line for one change to the page: what the guildmaster did, or why nothing
   * changed. The words come from the receipt's outcome, as runtime/action-notice.js reads
   * it; the one count in them is the board's, from the site's own result.
   *
   * :param item: The write: {action, origin, effect, arguments}.
   * :param finished: False while the change runs.
   * :param receipt: The runtime's receipt once finished: status "succeeded" (result.ok
   *   false when the site refused), "unknown" or "cancelled", or null when nothing ran.
   * :return: The line.
   */
  static noteText(item, finished, receipt) {
    if (!finished) {
      return "The guildmaster is changing your board…";
    }
    if (!receipt) {
      return "This change did not run. Nothing changed.";
    }
    const status = receipt.status;
    const result = receipt.result;
    if (status === "succeeded" && result && result.ok === false) {
      return `The board refused it, so nothing changed: ${String(result.reason || "")}`;
    }
    if (status === "succeeded") {
      if (item.action === "set_work_packages" && result && Array.isArray(result.packages)) {
        if (!result.packages.length) {
          return "The guildmaster cleared the work packages from your board.";
        }
        return `The guildmaster put ${Figures.count(result.packages.length, "work package", "work packages")} on your board.`;
      }
      return Object.hasOwn(AssistantMount.DONE, item.action) ? AssistantMount.DONE[item.action] : AssistantMount.DONE_OTHER;
    }
    if (status === "unknown") {
      return `This change may or may not have happened. Check the board before trying again: ${String(receipt.error || "")}`;
    }
    return "This change did not run. Nothing changed.";
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js: a site that pays for
   * the model (the publisher-funded relay) needs no key from the visitor.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Say in the status line whether the chat can answer yet, and, when it can, put this
   * site's greeting in place of the runtime's general first message.
   *
   * :param engine: The runtime's engine.
   * :param status: The status line's element.
   */
  static showReadiness(engine, status) {
    const needsKey = AssistantMount.needsKey(engine);
    status.textContent = needsKey
      ? "Assistant needs your AI provider key. Add it in AI model settings below."
      : "Assistant connected to this page.";
    if (!needsKey) {
      AssistantMount.greet();
    }
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * The connector that asks members' agents, set after boot; null until then.
   */
  static calls = null;

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact another site,
   * unless they already approved this exact call on the board. Focus the card while it
   * waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
   */
  static async consent(info) {
    // A call the visitor approved on the board, to that site with that sentence, gets no
    // second card; a late call from a round that ended is declined. Anything else, such
    // as a site a member's agent tries to reach, gets the runtime's card.
    const verdict = AssistantMount.calls ? AssistantMount.calls.verdict(info) : null;
    if (verdict !== null) {
      return verdict;
    }
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    // The desk has no irreversible action yet, so no action has details of its own.
    return {};
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
