#!/usr/bin/env node
// Makes the recorded run again (README, "The recorded run"): plays the scene (scene.mjs) in a
// real browser, on a Guild Street desk with a working free AI, as a visitor with no key does,
// and keeps the run whole. From the repository root:
//
//   node sites/desk/recordings/record-run.mjs [address] [--runs N] [--instead "why"]
//
// address     the desk's address; https://guildstreet.site/ when none is given
// --runs N    make at most N runs (8 by default). It stops at the first that meets every rule
//             in scene.mjs, and at once when a run breaks off or a quota refuses it
// --instead   today's kept run is not to be kept, and why; more runs are made after it
// --playwright <folder>, or PLAYWRIGHT_CORE in the environment: where playwright-core is, when
//             it is not installed here. This repository has no dependencies, and only this
//             script wants a browser
//
// Every run is written to qa/recorded-run/<the board's day>/run-<n>.json, the ones not kept too,
// with a list of them all and why each was kept or not in runs.json beside them. When a run is
// kept, make-recording.mjs builds scene-one.json from it.
//
// A run's file holds what the page had and what passed on the wire, copied by code and never
// edited: the request, the packages and deadline the desk recorded, each sentence sent and each
// answer word for word, what every model call wrote, each member site's reads with their
// results, the settle request with the visitor's own terms, and Tally House's signed sheet. It
// holds no key (a fresh profile has none) and nothing of a member's sealed terms, which never
// reach a browser.
//
// The browser only presses what a visitor presses. Two of the page's functions are wrapped to
// note what they return: the connector's ask() and read() (js/member-calls.js).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Scene } from "./scene.mjs";
import { WireText } from "./wire-text.mjs";
import { KeptRuns, makeRecording, OUT } from "./make-recording.mjs";

const ROOT = new URL("../../../", import.meta.url);

/**
 * A run that cannot go on: what stopped it.
 */
class RunStopped extends Error {}

/**
 * Plays the scene once in a browser and gives the run's file.
 */
export class RunRecorder {
  static FORMAT = "guild-street-run/1";

  /**
   * The desk a run is made on when no address is given.
   */
  static ADDRESS = "https://guildstreet.site/";

  /**
   * The browser window: a laptop's.
   */
  static WINDOW = {width: 1440, height: 900};

  /**
   * How long each part may take, in milliseconds.
   */
  static LIMITS = {page: 30000, split: 120000, answers: 150000, settle: 45000};

  /**
   * The page's code that decides what a run says, compared with this copy of the repository, so
   * the file says which code ran. Files whose addresses the build writes are not among them.
   */
  static CODE = ["js/board.js", "js/member-calls.js", "js/member-round.js", "js/member-answer.js", "js/team-options.js", "js/settle-step.js"];

  /**
   * :param browser: A Playwright browser.
   * :param address: The desk's address.
   * :param prepare: Called with the browser context before the page opens, for a rehearsal with
   *   scripted answers; null for a real run.
   */
  constructor(browser, address, prepare = null) {
    this.browser = browser;
    this.address = new URL(address).href;
    this.prepare = prepare;
    this.page = null;
    this.modelCalls = [];
    this.replies = [];
    this.refusals = [];
    this.console = [];
    this.open = 0;
    this.lastCall = 0;
  }

  /**
   * Play the scene to its signed sheet, or as far as it goes.
   *
   * :param number: The run's number on its day.
   * :return: A promise of the run's file.
   */
  async run(number) {
    const startedAt = new Date();
    const context = await this.browser.newContext({viewport: RunRecorder.WINDOW, locale: "en-US"});
    let stopped = null;
    const settle = {};
    try {
      if (this.prepare) {
        await this.prepare(context);
      }
      this.listen(context);
      this.page = await context.newPage();
      await this.play(settle);
    } catch (error) {
      stopped = error instanceof RunStopped ? error.message : `${error.message || error}`.split("\n")[0].slice(0, 300);
    }
    await Promise.race([Promise.all(this.replies), RunRecorder.wait(5000)]);
    const board = await this.board().catch(() => null);
    const run = {
      format: RunRecorder.FORMAT,
      about: "One real run of the video's first scene in a browser, as record-run.mjs kept it. Copied by code; do not edit.",
      run: number,
      address: this.address,
      browser: `${this.browser.browserType().name()} ${this.browser.version()}, ${RunRecorder.WINDOW.width}x${RunRecorder.WINDOW.height}, a fresh profile with no key`,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      stopped: stopped,
      refusals: this.refusals,
      ...(board || {today: null, model: {}, request: "", deadline: "", packages: [], members: [], siteReads: [], teams: {options: [], nobodyTook: []}}),
      settle: settle.request ? {request: settle.request, status: settle.status, signed: settle.signed, verified: settle.verified === true} : null,
      modelCalls: this.modelCalls,
      code: await this.code(context),
      console: this.console,
    };
    await context.close();
    return run;
  }

  /**
   * Note what passes on the wire: each model call's words, and any refusal.
   *
   * :param context: The browser context.
   */
  listen(context) {
    const began = new Map();
    const isModel = (request) => request.method() === "POST" && request.url().endsWith("/chat/completions");
    context.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) {
        this.console.push(`${message.type()}: ${message.text().slice(0, 300)}`);
      }
    });
    context.on("weberror", (error) => this.console.push(`page error: ${String(error.error()).slice(0, 300)}`));
    context.on("request", (request) => {
      if (isModel(request)) {
        began.set(request, Date.now());
        this.open += 1;
        this.lastCall = Date.now();
      }
    });
    const ended = (request) => {
      if (began.has(request)) {
        this.open -= 1;
        this.lastCall = Date.now();
      }
    };
    context.on("requestfinished", ended);
    context.on("requestfailed", ended);
    context.on("response", (response) => {
      const request = response.request();
      if (!isModel(request)) {
        return;
      }
      const call = {agent: RunRecorder.agentOf(request.postData()), at: new Date(began.get(request)).toISOString(), ms: null, status: response.status(), provider: response.headers()["guild-relay-provider"] || null};
      this.modelCalls.push(call);
      this.replies.push(response.text().then((text) => {
        call.ms = Date.now() - began.get(request);
        if (response.status() >= 400) {
          this.refusals.push({from: "the free AI", status: response.status(), limit: response.headers()["guild-relay-limit"] || null, said: text.slice(0, 400)});
          return;
        }
        // A stream that names no character set comes here misread; the page read it rightly.
        const named = /charset=/i.test(response.headers()["content-type"] || "");
        Object.assign(call, RunRecorder.wordsOf(named ? text : WireText.asSent(text)));
      }, (error) => {
        call.lost = String(error.message || error).split("\n")[0].slice(0, 200);
      }));
    });
  }

  /**
   * Which agent a model call is for, by the tools it offers: the desk's, its splitter's, or the
   * member's whose sentence it carries.
   *
   * :param body: The call's body.
   * :return: "desk", "splitter", or {sentence} for a member's agent.
   */
  static agentOf(body) {
    let call = {};
    try {
      call = JSON.parse(body || "{}");
    } catch (error) {
      return "unknown";
    }
    const tools = (call.tools || []).map((tool) => tool.function.name);
    if (tools.includes("website_quote_work")) {
      const asked = (call.messages || []).find((message) => message.role === "user");
      return {sentence: asked ? String(asked.content) : ""};
    }
    // The desk's agent can record packages itself too; only it has the splitter as a tool.
    return tools.includes("scoper") ? "desk" : "splitter";
  }

  /**
   * What a model wrote, from its streamed reply.
   *
   * :param stream: The reply, as server-sent events.
   * :return: {model, finish, text, tools: [{name, arguments}]}.
   */
  static wordsOf(stream) {
    // By the index each has in the stream, which need not start at 0.
    const tools = [];
    const said = {model: null, finish: null, text: ""};
    for (const line of stream.split("\n")) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!data || data === "[DONE]") {
        continue;
      }
      let part;
      try {
        part = JSON.parse(data);
      } catch (error) {
        continue;
      }
      said.model = said.model || part.model || null;
      const choice = (part.choices || [])[0];
      if (!choice) {
        continue;
      }
      said.finish = choice.finish_reason || said.finish;
      const delta = choice.delta || {};
      said.text += delta.content || "";
      for (const piece of delta.tool_calls || []) {
        const at = piece.index || 0;
        tools[at] = tools[at] || {name: "", arguments: ""};
        tools[at].name = (piece.function && piece.function.name) || tools[at].name;
        tools[at].arguments += (piece.function && piece.function.arguments) || "";
      }
    }
    said.tools = tools.filter(Boolean);
    return said;
  }

  /**
   * Press what the scene's visitor presses, from the street to the signed sheet.
   *
   * :param settle: Filled with the settle request and its answer.
   */
  async play(settle) {
    const page = this.page;
    const limits = RunRecorder.LIMITS;
    await page.goto(this.address, {waitUntil: "load", timeout: limits.page});
    const mode = await page.waitForFunction(() => ["live", "recorded"].find((run) => document.querySelector("#pinboard").dataset.run === run), null, {timeout: limits.page}).then((handle) => handle.jsonValue());
    if (mode !== "live") {
      throw new RunStopped("the site has no AI on now, so it would replay its recording");
    }
    await this.watchTheConnector();
    // The example note writes the scene's request on the sheet; "Pin it" sends it.
    await page.locator("#note-example").click();
    await page.waitForFunction((request) => document.querySelector("#sheet-job").value === request, Scene.REQUEST, {timeout: 5000}).catch(() => {
      throw new RunStopped("the example note does not hold the scene's request");
    });
    await page.locator("#pin-it").click();
    await this.until(() => document.querySelectorAll("#package-list > li").length > 0, limits.split, "the desk recorded no packages");
    await this.quiet(limits.split);
    await page.locator("#find-members").click();
    await page.waitForFunction(() => !document.querySelector("#ask-button").disabled, null, {timeout: 10000}).catch(() => {
      throw new RunStopped("nobody could be asked");
    });
    await page.locator("#ask-button").click();
    await this.until(async () => {
      const { App } = await import(new URL("js/board.js", document.baseURI).href);
      return Boolean(App.page.round) && App.page.round.status === "done";
    }, limits.answers, "the members' answers did not all come");
    await this.quiet(limits.split);
    // A run that already breaks a rule is not settled: Tally House takes 30 settlements an hour
    // from everyone.
    await Promise.all(this.replies);
    const board = await this.board();
    if (Scene.problemsUnsettled({...board, modelCalls: this.modelCalls}).length) {
      return;
    }
    await page.locator("#see-teams").click();
    await page.locator(`#team-options [data-option="${Scene.teamIn(board).id}"]`).getByRole("button", {name: "Choose"}).click();
    await page.locator("#settle-cap").waitFor({state: "visible", timeout: 10000});
    await this.typeTerms();
    const answered = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/settle"), {timeout: limits.settle});
    await page.locator("#settle-button").click();
    const response = await answered;
    settle.request = JSON.parse(response.request().postData());
    settle.status = response.status();
    settle.signed = null;
    if (settle.status !== 200) {
      const said = (await response.text()).slice(0, 400);
      this.refusals.push({from: "Tally House", status: settle.status, limit: null, said: said});
      throw new RunStopped(`Tally House did not settle: HTTP ${settle.status} ${said}`);
    }
    settle.signed = await response.json();
    await this.until(() => document.querySelector("#desk").dataset.step === "agreement", limits.settle, "the agreement did not open");
    settle.verified = await page.evaluate(async () => {
      const { SettleStep } = await import(new URL("js/settle-step.js", document.baseURI).href);
      await SettleStep.step.finished;
      return Boolean(SettleStep.step.answer && SettleStep.step.answer.check && SettleStep.step.answer.check.ok);
    });
  }

  /**
   * Type the scene's private terms into the Settle step.
   */
  async typeTerms() {
    const page = this.page;
    const terms = Scene.TERMS;
    await page.locator("#settle-cap").fill(String(terms.budgetCap));
    await page.locator("#settle-extra-days").selectOption(String(terms.extraDays));
    await page.locator("#settle-upfront").selectOption(String(terms.upfrontUpToPct));
    await page.locator("#settle-revisions").setChecked(terms.oneRevisionRound);
    await page.locator("#settle-portfolio").setChecked(terms.showInPortfolio);
    if (await page.locator("#settle-without").isVisible()) {
      await page.locator("#settle-without").check();
    }
    await page.waitForFunction(() => !document.querySelector("#settle-button").disabled, null, {timeout: 5000}).catch(async () => {
      throw new RunStopped(`Settle terms stayed off: ${await page.locator("#settle-needs").innerText()}`);
    });
  }

  /**
   * Note what the page's connector gives the board: each agent's answer, with how long it took,
   * and each read of a member's site, with its result. The board gets the same objects.
   */
  async watchTheConnector() {
    const ready = await this.page.evaluate(async () => {
      const { App } = await import(new URL("js/board.js", document.baseURI).href);
      const calls = App.page.calls;
      if (!calls) {
        return false;
      }
      const kept = {answers: [], reads: []};
      globalThis.recordRun = kept;
      const ask = calls.ask.bind(calls);
      const read = calls.read.bind(calls);
      calls.ask = (list) => {
        const at = Date.now();
        const pending = ask(list);
        list.forEach((call, index) => pending[index].then((outcome) => {
          kept.answers.push({handle: call.handle, sentence: call.requestText, ms: Date.now() - at, text: outcome.ok ? outcome.text : null});
        }));
        return pending;
      };
      calls.read = async (member, name, args) => {
        const outcome = await read(member, name, args);
        kept.reads.push(JSON.parse(JSON.stringify({handle: member.handle, name: name, args: args, ok: outcome.ok, result: outcome.ok ? outcome.result : null})));
        return outcome;
      };
      return true;
    });
    if (!ready) {
      throw new RunStopped("the page has no connector to members' sites: the assistant did not load");
    }
  }

  /**
   * The board as it is: the parts of a run's file that come from the page.
   *
   * :return: A promise of {today, model, replyProtocol, request, deadline, packages, members,
   *   siteReads, teams}.
   */
  async board() {
    const now = await this.page.evaluate(async () => {
      const load = (path) => import(new URL(path, document.baseURI).href);
      const { App } = await load("js/board.js");
      const { MemberRound } = await load("js/member-round.js");
      const page = App.page;
      const kept = globalThis.recordRun || {answers: [], reads: []};
      const route = page.calls && page.calls.modelRoute ? page.calls.modelRoute() : null;
      const round = page.round;
      return JSON.parse(JSON.stringify({
        today: App.today().date,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        model: {name: page.modelInUse, host: route ? route.host : null, paidBySite: Boolean(route && route.paidBySite)},
        replyProtocol: MemberRound.REPLY_PROTOCOL,
        request: page.request,
        deadline: page.deadline,
        packages: page.packages,
        members: round ? round.members.map((member) => ({
          handle: member.handle,
          name: member.name,
          site: member.siteUrl,
          packages: member.packages,
          sentence: member.requestText,
          answer: member.fullText,
          state: round.answerState(member),
        })) : [],
        teams: round ? round.teamsState() : null,
        answers: kept.answers,
        reads: kept.reads,
      }));
    });
    const teams = now.teams ? Scene.teams(now.teams) : {options: [], nobodyTook: []};
    teams.options.forEach((option, index) => {
      option.id = now.teams.options[index].id;
    });
    for (const call of this.modelCalls) {
      const theirs = call.agent && call.agent.sentence !== undefined ? now.members.find((member) => call.agent.sentence.includes(member.sentence)) : null;
      call.agent = theirs ? theirs.handle : call.agent;
    }
    return {
      today: now.today,
      timeZone: now.timeZone,
      model: now.model,
      replyProtocol: now.replyProtocol,
      request: now.request,
      deadline: now.deadline,
      packages: now.packages,
      members: now.members.map(({state, ...member}) => {
        const answered = now.answers.find((entry) => entry.handle === member.handle);
        return {...member, answerMs: answered ? answered.ms : null, outcome: Scene.outcome(state)};
      }),
      siteReads: now.reads,
      teams: teams,
    };
  }

  /**
   * Which code the site ran, against this copy of the repository.
   *
   * :param context: The browser context.
   * :return: A promise of [{file, sha256, sameAsHere}].
   */
  async code(context) {
    const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const files = [];
    for (const file of RunRecorder.CODE) {
      try {
        const served = sha(await (await context.request.get(new URL(file, this.address).href)).body());
        files.push({file: file, sha256: served, sameAsHere: served === sha(await readFile(new URL(`../${file}`, import.meta.url)))});
      } catch (error) {
        files.push({file: file, sha256: null, sameAsHere: false});
      }
    }
    return files;
  }

  /**
   * Wait until the page says a condition holds, or stop: at once when the free AI refused a
   * call and nothing is running, otherwise when the time is up.
   *
   * :param condition: Run in the page.
   * :param limit: How long, in milliseconds.
   * :param why: What to say when it never held.
   */
  async until(condition, limit, why) {
    const ends = Date.now() + limit;
    while (Date.now() < ends) {
      if (await this.page.evaluate(condition)) {
        return;
      }
      const last = this.modelCalls.at(-1);
      if (last && last.status >= 400 && this.open <= 0 && Date.now() - this.lastCall > 4000) {
        break;
      }
      await RunRecorder.wait(150);
    }
    const refused = this.refusals.at(-1);
    throw new RunStopped(refused ? `${why}: ${refused.from} answered HTTP ${refused.status}${refused.limit ? ` (${refused.limit})` : ""}` : why);
  }

  /**
   * Wait until the assistant has finished its turn: no model call is running, and none started
   * for a moment.
   *
   * :param limit: How long at most, in milliseconds.
   */
  async quiet(limit) {
    const ends = Date.now() + limit;
    while (Date.now() < ends) {
      const busy = await this.page.evaluate(() => Boolean(document.querySelector("#agent-app .ns-turn-status")));
      if (!busy && this.open <= 0 && Date.now() - this.lastCall > 1500) {
        return;
      }
      await RunRecorder.wait(150);
    }
    throw new RunStopped("the assistant did not finish its turn");
  }

  static wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * The command: runs until one is kept, each written as it ends.
 */
class RecordCommand {
  /**
   * Read the command line.
   *
   * :param words: process.argv after the script.
   * :return: {address, runs, instead, playwright}.
   */
  static options(words) {
    const options = {address: RunRecorder.ADDRESS, runs: 8, instead: null, playwright: process.env.PLAYWRIGHT_CORE || null};
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at];
      if (["--runs", "--instead", "--playwright"].includes(word)) {
        at += 1;
        if (words[at] === undefined) {
          throw new Error(`${word} needs a value.`);
        }
        options[word.slice(2)] = word === "--runs" ? Number(words[at]) : words[at];
      } else if (word.startsWith("--")) {
        throw new Error(`There is no option ${word}.`);
      } else {
        options.address = word;
      }
    }
    if (!Number.isInteger(options.runs) || options.runs < 1) {
      throw new Error("--runs needs a whole number, 1 or more.");
    }
    return options;
  }

  /**
   * Playwright's Chromium.
   *
   * :param folder: Where playwright-core is, or null for the one installed here.
   * :return: A promise of the browser.
   */
  static async launch(folder) {
    let playwright;
    try {
      playwright = createRequire(import.meta.url)(folder || "playwright-core");
    } catch (error) {
      throw new Error("This script needs playwright-core and its Chromium: give its folder with --playwright or PLAYWRIGHT_CORE.");
    }
    return playwright.chromium.launch();
  }

  /**
   * Make the runs.
   *
   * :param options: From options().
   * :return: A promise of true when a run is kept and the recording is written.
   */
  static async start(options) {
    const day = new Date();
    const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const kept = await KeptRuns.open(today);
    if (options.instead) {
      kept.setAside(options.instead);
    } else if (kept.list.kept !== null) {
      throw new Error(`Run ${kept.list.kept} of ${today} is kept already. To make more runs, say why it is not to be kept: --instead "...".`);
    }
    await mkdir(kept.folder, {recursive: true});
    const browser = await RecordCommand.launch(options.playwright);
    try {
      for (let made = 0; made < options.runs && kept.list.kept === null; made += 1) {
        const number = kept.list.runs.length + 1;
        const run = await new RunRecorder(browser, options.address).run(number);
        if (run.today !== null && run.today !== today) {
          throw new Error(`The board's day is ${run.today}, not ${today}: midnight passed. Start again.`);
        }
        const problems = Scene.problems(run);
        await writeFile(new URL(`run-${number}.json`, kept.folder), `${JSON.stringify(run, null, 2)}\n`);
        kept.add(run, problems);
        await writeFile(kept.file, kept.text());
        RecordCommand.say(run, problems);
        if (run.stopped || run.refusals.length) {
          console.log("No further run is made after one that broke off or was refused.");
          break;
        }
      }
    } finally {
      await browser.close();
    }
    if (kept.list.kept === null) {
      console.log("No run is kept, so scene-one.json is as it was.");
      return false;
    }
    const made = await makeRecording();
    await writeFile(OUT, made.text);
    console.log(made.summary);
    return true;
  }

  /**
   * Print a run: each answer, word for word, and what became of it.
   *
   * :param run: The run.
   * :param problems: From Scene.problems().
   */
  static say(run, problems) {
    console.log(`\nRun ${run.run}, ${run.startedAt}, ${run.address}, ${run.model.name || "no model"}`);
    console.log(`The site runs this copy's code: ${run.code.map((entry) => `${entry.file} ${entry.sameAsHere ? "yes" : "NO"}`).join(", ")}`);
    console.log(`Packages: ${run.packages.map((item) => `${item.size} ${item.kind} (${item.label})`).join(", ")}; due ${run.deadline || "no date"}`);
    for (const member of run.members) {
      console.log(`\n${member.name}: ${member.sentence}\n${member.answer}`);
    }
    if (run.settle && run.settle.signed) {
      console.log(`\nTally House: ${run.settle.signed.receipt.total.display}, ${run.settle.verified ? "verified" : "NOT verified"}`);
    }
    console.log(problems.length ? `\nNot kept: ${problems.join("; ")}.` : "\nKept: it meets every rule.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await RecordCommand.start(RecordCommand.options(process.argv.slice(2))) ? 0 : 1;
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
