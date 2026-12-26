// Checks the demo board end to end, as the video's first scene runs it: the scoper keeps
// the privacy notice as its own package, the desk asks Mina, JP and Aiko, Aiko takes the
// copy and declines the notice by quoting her rule, the team leaves the notice out and
// says so once, and JP's front end is dated after Mina's design because JP's own site
// says so (planning/protocol-v2-proposal.md, section 7.3).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The model is scripted and the members are tests/demo_fixtures.mjs: whether a real small
// model splits the notice out and declines it is the real-model trial's question (T6).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runAgent } from "../runtime/runner.js";
import { App, AssistantMount, DeskHarness, PAGE_HTML, PrivateBudget, RequestText, ScriptedModel, SettleStep, SettleTerms, StubElement } from "./site_harness.mjs";
import { DeskEngine, FakeWeb } from "./member_fixtures.mjs";
import { DemoFixtures } from "./demo_fixtures.mjs";
// The arbiter itself, on fake member sites with the scene's sample data (its own tests'
// helpers): Node tests may import across folders; the pages do not.
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { settle } from "../../../services/arbiter/src/settle.js";
import { sealingKeyOf } from "../../../services/arbiter/src/keys.js";
import { makeDeps, makeKeys, MINA_PAYS, ROOT, SCENE_NOW, SCENE_SITES, sceneRequest, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";
import { attemptsHeaders } from "../../../services/arbiter/server.mjs";
import { ARBITER_SIGNING_KEYS, ARBITER_URL } from "../js/arbiter-config.js";

// after the harness: it brings in the board, which needs the stand-in page first
const { DealMoment } = await import("../js/deal-moment.js");

DemoFixtures.install();

/**
 * The demo board, in the order a visitor meets it.
 */
class DemoTest {
  /**
   * Every bridge read the demo members answered, oldest first.
   */
  static reads = [];

  /**
   * The scoper's instructions keep legal text as a package of its own, and every agent's
   * instructions stay within the build's limit of about 5,000 characters.
   */
  static async testScoperKeepsLegalTextApart() {
    const loaded = await DeskHarness.load();
    const scoper = loaded.network.getAgentSpec("scoper").instructions;
    assert.ok(scoper.includes("- Legal text, such as a privacy notice or terms, is a package of its own, never part of another except as the next rule says: translation if it is put into another language, otherwise copy. A privacy notice the visitor already has, put into Japanese, is translation. Start its label with the document's name, such as \"Privacy notice in Japanese\". Words for the pages are then copy.\n- A board holds one package of each kind. When the project has two pieces of one kind, such as two documents to translate, record one package for both: name both in its label, a legal document first, such as \"Privacy notice and app store page\", choose the size for all of that work, and say in your answer that they are one package, which a member takes or declines whole."));
    // A page to build needs its three kinds, and only these orders are set (T42).
    assert.ok(scoper.includes("- A page or site that must be built needs design, frontend and copy, unless the visitor says one of them is already done. When they name a part only, such as \"a landing page design\", record that part alone.\n- The board checks your list. If it refuses, record again at once as its reason says;"));
    assert.ok(scoper.includes("- Order: frontend follows design; a translation of text written in this project follows that copy; a translation of a document the visitor already has follows nothing. Set no other order unless the visitor gives one."));
    for (const agent of ["desk", "scoper"]) {
      const length = loaded.network.getAgentSpec(agent).instructions.length;
      assert.ok(length <= 5000, `${agent}'s instructions are ${length} characters, over 5,000.`);
    }
  }

  /**
   * The scoper records the four packages for the demo request; the desk then asks Mina,
   * JP and Aiko with the sentences the board shows.
   */
  static async testDemoBoard() {
    App.page.recordRequest({request: DemoFixtures.REQUEST, deadline: DemoFixtures.DEADLINE});
    const loaded = await DeskHarness.load();
    const registry = await DeskHarness.registry();
    const model = new ScriptedModel([
      {tool: "scoper", arguments: {request: DemoFixtures.REQUEST}},
      {tool: "website_set_work_packages", arguments: {packages: DemoFixtures.PACKAGES}},
      {text: "Recorded four packages: design, front end, Japanese copy, and the privacy notice in Japanese as its own translation package."},
      {text: "Your board has four packages."},
    ]);
    await runAgent(DeskHarness.context(loaded, registry, model, DeskHarness.approve), "desk", DemoFixtures.REQUEST, null, []);
    const board = await DeskHarness.readState();
    assert.deepEqual(board.packages.map((item) => [item.kind, item.size, item.label, item.follows]), [
      ["design", "standard", "Landing page design", null],
      ["frontend", "standard", "Landing page build", "design"],
      ["copy", "standard", "Japanese landing page copy", null],
      ["translation", "small", "Privacy notice in Japanese", null],
    ]);
    assert.equal(board.deadline.date, "2027-01-14");
    // Find members, tick the three under every package each takes (Aiko's two), and ask.
    await DeskEngine.start();
    AssistantMount.calls.readBridge = DeskEngine.bridge(DemoTest.reads);
    assert.equal(App.page.findCandidates().ok, true);
    for (const handle of ["mina", "jp", "aiko"]) {
      for (const entry of App.page.askBoxes.filter((box) => box.handle === handle)) {
        entry.box.checked = true;
        entry.box.dispatch("change");
      }
    }
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.requestText]), [
      ["mina", "Can you take a standard design package (Landing page design) due 2027-01-14?"],
      ["jp", "Can you take a standard frontend package (Landing page build) due 2027-01-14?"],
      ["aiko", "Can you take these, due 2027-01-14: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?"],
    ]);
    assert.ok(App.page.getState().toAsk.every((entry) => entry.requestText.length <= RequestText.MAX_LENGTH));
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    assert.deepEqual(FakeWeb.origins().sort(), ["http://[::1]:8085", "http://localhost:8081", "http://localhost:8084"]);
  }

  /**
   * Aiko takes the copy and declines the privacy notice, quoting her rule; her card shows
   * it, with the copy's figures from her own site.
   */
  static testAikoDeclinesTheNotice() {
    const answers = new Map(App.page.getState().round.answers.map((answer) => [answer.handle, answer]));
    assert.deepEqual([...answers.values()].map((answer) => [answer.handle, answer.status]), [["mina", "stands"], ["jp", "stands"], ["aiko", "stands"]]);
    const aiko = answers.get("aiko");
    assert.deepEqual(aiko.takes.map((take) => [take.label, take.quote.hours, take.quote.price, take.quote.finish.day]), [["Japanese landing page copy", 12, "$540", "Wed, Jan 6, 2027"]]);
    // Her agent declined the notice by her rule, which code found on her site: the card shows
    // the rule in her site's words, once, and who decided. Her site's word list, the floor,
    // refuses it too.
    assert.deepEqual(aiko.declines, [{kind: "translation", label: "Privacy notice in Japanese", siteRule: "I don't translate legal or medical text.", decidedBy: "agent", rules: ["I don't translate legal or medical text."]}]);
    assert.deepEqual(aiko.rulesQuoted, ["I don't translate legal or medical text."]);
    const card = DemoTest.cardTexts("Aiko Tanaka");
    for (const text of ["Takes", "Japanese landing page copy", "12 hours", "Done ", "Wed, Jan 6, 2027", "at the earliest", "$540", "Declines", "Privacy notice in Japanese", "By Aiko's rule: “I don't translate legal or medical text.”", "Decided by Aiko's agent. The rule is on Aiko's site, checked by code.", "localhost:8084"]) {
      assert.ok(card.includes(text), `Aiko's card does not show "${text}".`);
    }
    // what she turns down comes first, under her address, so who said no is read with the no
    const place = (words) => card.findIndex((text) => text === words);
    assert.ok(place("localhost:8084") < place("Declines") && place("Declines") < place("Takes"), "Aiko's refusal does not come first under her address.");
    assert.ok(!card.some((text) => text.startsWith("Rule it quoted")), "Aiko's card shows the rule twice.");
    // The desk read her site's quotes with each package's label, and her plain quote for
    // the notice only after the refusal, as the site's own figures.
    assert.deepEqual(DemoTest.reads.filter((read) => read.handle === "aiko" && read.name === "quote_work").map((read) => read.args), [
      {packageId: "copy", size: "standard", label: "Japanese landing page copy", deadline: "2027-01-14"},
      {packageId: "translation", size: "small", label: "Privacy notice in Japanese", deadline: "2027-01-14"},
      {packageId: "translation", size: "small", deadline: "2027-01-14"},
    ]);
    // No answer card is marked Sample: the page's foot says so once.
    assert.ok(!DeskHarness.allTexts(document.getElementById("answer-list")).includes("Sample"));
    assert.equal(document.getElementById("answers-status").textContent, "3 of 3 answered, each from its own site.");
    assert.deepEqual(answers.get("jp").rulesQuoted, ["I start once the design is final."]);
    // JP's own start rule was read from his site's profile.
    assert.ok(DemoTest.reads.some((read) => read.handle === "jp" && read.name === "get_profile"));
  }

  /**
   * One team covers the three packages that were taken. It says once that the privacy
   * notice is not covered, and dates JP's front end after Mina's design, from JP's own
   * site: the board's packages follow nothing.
   */
  static testTeamLeavesTheNoticeOut() {
    const teams = App.page.getState().round.teams;
    assert.deepEqual(teams.nobodyTook, ["Privacy notice in Japanese"]);
    assert.equal(teams.combinations, 1);
    assert.deepEqual(teams.problems, []);
    const option = teams.options[0];
    assert.deepEqual([option.labels, option.price, option.finish.day, option.daysPastDeadline, option.members], [["Cheapest", "Fastest", "Fewest conditions"], "$4,388", "Fri, Jan 15, 2027", 1, 3]);
    assert.deepEqual(option.notCovered, [{kind: "translation", label: "Privacy notice in Japanese"}]);
    assert.deepEqual(option.work.map((entry) => [entry.package, entry.member, entry.price, entry.start.date, entry.finish.date, entry.waitsFor, entry.quoteArgs]), [
      ["Landing page design", "Mina Park", "$1,400", "2027-01-04", "2027-01-08", [], {packageId: "design", size: "standard", label: "Landing page design", deadline: "2027-01-14"}],
      ["Landing page build", "Eddy Lee", "$2,448", "2027-01-11", "2027-01-15", [{kind: "design", label: "Landing page design", because: ["request", "member-rule"]}], {packageId: "frontend", size: "standard", label: "Landing page build", deadline: "2027-01-14", notBefore: "2027-01-09"}],
      ["Japanese landing page copy", "Aiko Tanaka", "$540", "2027-01-04", "2027-01-06", [], {packageId: "copy", size: "standard", label: "Japanese landing page copy", deadline: "2027-01-14"}],
    ]);
    // On the page.
    // One team: no "unbeaten" and no superlative name, since there is nothing to beat (J8).
    // One team needs no sentence over it either: each fact is said once (p50).
    assert.equal(document.getElementById("teams-summary").textContent, "");
    const rows = document.getElementById("team-options").children;
    assert.equal(rows.length, 1);
    const row = DeskHarness.allTexts(rows[0]);
    assert.ok(!row.some((text) => /Cheapest|Fastest|Fewest conditions|unbeaten/.test(text)), row.join(" | "));
    // Who does what, and when: each package's price, its days (the year is in the team's own finish,
    // the whole dates on Settle and the signed sheet), what it waits for, and the member's condition,
    // in their words. A condition is the site's rule when the agent's condition is that rule; else
    // the agent's own words, whole.
    assert.deepEqual(DemoTest.rows(rows[0]), [
      ["Work", "Member", "Price", "Starts", "Done by", "Waits for", "Condition"],
      ["Landing page design", "Mina Park", "$1,400", "Jan 4", "Jan 8", "", "“50% is paid upfront before I start.”"],
      ["Landing page build", "Eddy Lee", "$2,448", "Jan 11", "Jan 15", "after Landing page design (Eddy Lee's own rule; your board agrees)", ""],
      ["Japanese landing page copy", "Aiko Tanaka", "$540", "Jan 4", "Jan 6", "", ""],
    ]);
    const condition = DemoTest.find(rows[0], (node) => node.className === "option-condition");
    assert.deepEqual(condition.map((node) => DeskHarness.allTexts(node)), [["“50% is paid upfront before I start.”"]]);
    for (const text of [
      "The only team",
      "$4,388",
      "Done Fri, Jan 15, 2027",
      "Needs a later deadline: you asked for Thu, Jan 14, 2027; this team is done Fri, Jan 15, 2027, 1 day later.",
    ]) {
      assert.ok(row.includes(text), `The team option does not show "${text}".`);
    }
    // With one team there is nothing to compare, so the chart is not drawn.
    assert.equal(document.getElementById("team-chart").hidden, true);
    // What nobody took is said once on the step, on the slip under the team, with the way to change it.
    const step = ["teams-summary", "team-options", "teams-next", "team-notes"].flatMap((id) => DeskHarness.allTexts(document.getElementById(id)));
    assert.deepEqual(step.filter((text) => /Privacy notice|Nobody|Not covered/.test(text)), ["Privacy notice in Japanese", "Nobody took it."]);
    assert.ok(step.includes("Change packages"));
    assert.deepEqual(DeskHarness.allTexts(document.getElementById("team-notes")), []);
    // The option can be chosen, for settling later.
    assert.equal(App.page.chooseTeamOption(option.id).ok, true);
  }

  /**
   * Every request the page sent to the arbiter: {url, method, body}.
   */
  static arbiterCalls = [];

  /**
   * Serve the arbiter at its address in the page's fetch: GET /keys gives its public keys
   * and POST /settle runs its real settle() on the scene's members (Mina and Aiko with
   * sealed terms, JP without, as in the arbiter's own scene tests). Every other address
   * goes to the members' fake web.
   *
   * The page checks receipts with the signing key it was built with, so by default this
   * pins the in-memory arbiter's signing key in the page (SettleStep.pinnedKeys), as a
   * build with that arbiter's keys would.
   *
   * :param options: {now, ask, change, status, pinned, served, keysDown, callerLimit, headers}:
   *   the arbiter's clock (the scene's Monday by default); a function that changes the request
   *   before it is settled, for an answer to another one; a function that changes the
   *   signed answer before it is sent, as a forger would; a status and body to answer with
   *   instead of settling; the key set the page pins instead of this arbiter's; the key set
   *   GET /keys serves instead of this arbiter's; true to fail GET /keys alone; the
   *   arbiter's limit on settlements an hour from this address, whose count its
   *   Tally-Attempts header then gives as the arbiter's server does (none by default); and
   *   headers to answer a settlement with.
   * :return: A function that puts the members' fake web and the pinned keys back.
   */
  static async serveArbiter(options = {}) {
    const keys = await makeKeys();
    const web = await sceneWeb(keys);
    const deps = makeDeps(keys, web, {now: options.now === undefined ? SCENE_NOW : options.now, attempts: new MemoryAttemptCounter({limit: 1000})});
    if (options.callerLimit) {
      deps.callerAttempts = new MemoryAttemptCounter({limit: options.callerLimit, windowMs: 3600000});
    }
    const built = SettleStep.pinnedKeys;
    SettleStep.pinnedKeys = options.pinned || DemoTest.signingKeys(keys.keySet);
    const members = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const text = String(url);
      if (!text.startsWith(SettleTerms.ARBITER)) {
        return members(url, init);
      }
      DemoTest.arbiterCalls.push({url: text, method: init.method || "GET", body: init.body === undefined ? null : init.body});
      if (options.down) {
        throw new TypeError("Failed to fetch");
      }
      if (text === `${SettleTerms.ARBITER}keys`) {
        if (options.keysDown) {
          throw new TypeError("Failed to fetch");
        }
        return new Response(JSON.stringify(options.served || keys.keySet), {status: 200});
      }
      if (options.status) {
        return new Response(JSON.stringify(options.body), {status: options.status, headers: options.headers || {}});
      }
      // The arbiter's own settle(), and its server's Tally-Attempts from what it counted.
      const report = {};
      const asked = JSON.parse(init.body);
      const result = await settle(options.ask ? options.ask(asked) : asked, deps, {caller: "desk", attempts: report});
      const body = options.change ? options.change(structuredClone(result.body)) : result.body;
      return new Response(JSON.stringify(body), {status: result.status, headers: Object.assign({}, attemptsHeaders(report), options.headers || {})});
    };
    return () => {
      globalThis.fetch = members;
      SettleStep.pinnedKeys = built;
    };
  }

  /**
   * The signing keys of a key set, as the build pins them.
   *
   * :param keySet: {keys: [...]}.
   * :return: {keys: [...]} with only the "sig" keys.
   */
  static signingKeys(keySet) {
    return {keys: keySet.keys.filter((key) => key.use === "sig")};
  }

  /**
   * Find every element under one that a test asks for.
   *
   * :param element: Where to look.
   * :param wanted: A function of an element.
   * :return: The elements, depth first.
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
      found.push(...DemoTest.find(child, wanted));
    }
    return found;
  }

  /**
   * The texts of each row of the tables under an element, cell by cell.
   *
   * :param element: Where to look.
   * :return: One list of cell texts per row.
   */
  static rows(element) {
    return DemoTest.find(element, (node) => node.tag === "tr").map((row) => row.children.map((cell) => DemoTest.text(cell)));
  }

  /**
   * The words of an element and its children, without attribute values.
   *
   * :param element: The element.
   * :return: The texts joined with spaces.
   */
  static text(element) {
    if (!(element instanceof StubElement)) {
      return String(element);
    }
    return [element.textContent, ...element.children.map((child) => DemoTest.text(child))].filter((text) => text !== "").join(" ");
  }

  /**
   * Type into a field and tell the page, as the visitor would.
   *
   * :param id: The field's id.
   * :param value: The text, or for a box, true or false.
   * :param event: "input" or "change".
   */
  static set(id, value, event) {
    const field = document.getElementById(id);
    if (typeof value === "boolean") {
      field.checked = value;
    } else {
      field.value = value;
    }
    field.dispatch(event, {target: field});
  }

  /**
   * How many times a test pressed Settle.
   */
  static presses = 0;

  /**
   * Press Settle and wait for the answer. The page does not send a request the arbiter
   * already answered, so each press after the first raises the cap by a dollar: still a
   * deal, but a new request.
   */
  static async pressSettle() {
    DemoTest.set("settle-cap", String(4500 + DemoTest.presses), "input");
    DemoTest.presses += 1;
    document.getElementById("settle-button").dispatch("click");
    await SettleStep.step.finished;
  }

  /**
   * What the page does with a sheet that has come: where it scrolls, and what is performed.
   *
   * :param press: What makes it come.
   * :return: The two, in order, in words.
   */
  static async watchSheet(press) {
    const seen = [];
    const kept = [App.scrollToTop, DealMoment.play];
    const name = (sheet) => (sheet === document.getElementById("settle-result") ? "settle-result" : "something else");
    App.scrollToTop = (sheet) => seen.push(`to the top: ${name(sheet)}`);
    DealMoment.play = (sheet, {id, outcome}) => {
      seen.push(`performed: ${name(sheet)}, ${id}, ${outcome}`);
      return null;
    };
    try {
      await press();
    } finally {
      [App.scrollToTop, DealMoment.play] = kept;
    }
    return seen;
  }

  /**
   * The text of an element as a copy of the page would give it: every text, with nothing
   * added between them.
   *
   * :param element: The element.
   * :return: The text.
   */
  static plain(element) {
    if (!(element instanceof StubElement)) {
      return String(element);
    }
    return element.textContent + element.children.map((child) => DemoTest.plain(child)).join("");
  }

  /**
   * The settle step appears once a team is chosen. Nothing is sent before the visitor
   * gives the cap, ticks "Settle without …" and presses Settle; the approval shows the
   * arbiter's address and the exact body first. The sheet shows the receipt's own values:
   * each package's member and dates, JP's build after the design from JP's site, the
   * deadline struck through and moved one week, each member's amount, the terms, "Not
   * covered", the signature checked in this browser, and the line about fees.
   */
  static async testSceneASettles() {
    const restore = await DemoTest.serveArbiter();
    try {
      assert.equal(document.getElementById("settle").hidden, false);
      assert.equal(document.getElementById("settle-team-label").textContent, "Your team");
      assert.equal(document.getElementById("settle-team-names").textContent, "Mina Park + Eddy Lee + Aiko Tanaka");
      assert.equal(document.getElementById("settle-team-price").textContent, "$4,388 quoted, done Fri, Jan 15, 2027");
      const button = document.getElementById("settle-button");
      assert.equal(button.disabled, true);
      assert.equal(document.getElementById("settle-needs").textContent, "Enter your budget cap, in whole US dollars. Tick the box above to settle without Privacy notice in Japanese.");
      assert.equal(document.getElementById("settle-uncovered").hidden, false);
      assert.equal(document.getElementById("settle-without-text").textContent, "Settle without Privacy notice in Japanese. It stays yours to arrange.");
      assert.ok(DeskHarness.allTexts(document.getElementById("settle-team-work")).includes("Not covered: Privacy notice in Japanese. Nobody asked took it."));
      // Nothing goes to Tally House yet, so there is no line on it and nothing to approve.
      assert.deepEqual([document.getElementById("settle-what").hidden, document.getElementById("settle-approval").hidden], [true, true]);
      // The private terms: the cap is typed here, the one place the page asks for it.
      DemoTest.set("settle-cap", "4500", "input");
      assert.equal(PrivateBudget.get(), 4500);
      assert.ok(!PAGE_HTML.includes('id="budget-cap"'), "The request panel asks for the cap a second time.");
      DemoTest.set("settle-extra-days", "7", "change");
      assert.equal(button.disabled, true, "Settle is open before the visitor confirms settling without the notice.");
      DemoTest.set("settle-without", true, "change");
      assert.equal(button.disabled, false, document.getElementById("settle-needs").textContent);
      assert.equal(document.getElementById("settle-needs").textContent, "");
      // The approval: where it goes and exactly what, before anything is sent.
      assert.deepEqual(DemoTest.arbiterCalls, []);
      assert.equal(document.getElementById("settle-target").textContent, "POST http://127.0.0.1:8090/settle");
      const shown = document.getElementById("settle-body").textContent;
      // The nonce was made for the next press; the rest is what the client asks.
      const {nonce, ...asked} = JSON.parse(shown);
      assert.match(nonce, /^[A-Za-z0-9_-]{22}$/);
      assert.deepEqual(asked, {
        scope: [
          // Mina's own rule on payment goes with her work, as the terms above say it.
          {packageId: "design", size: "standard", label: "Landing page design", follows: null, conditions: [MINA_PAYS]},
          {packageId: "frontend", size: "standard", label: "Landing page build", follows: "design"},
          {packageId: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
          {packageId: "translation", size: "small", label: "Privacy notice in Japanese", follows: null},
        ],
        notCovered: ["translation"],
        deadline: "2027-01-14",
        team: [
          {site: "http://localhost:8081/", packages: ["design"]},
          {site: "http://[::1]:8085/", packages: ["frontend"]},
          {site: "http://localhost:8084/", packages: ["copy"]},
        ],
        mandate: {
          budgetCap: {amount: 4500, currency: "USD"},
          canGive: {extraDays: 7, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false},
        },
      });
      // v3 (B1): one approval line, right above the button, naming where it goes.
      assert.equal(document.getElementById("settle-approval").textContent, "Settle terms is your approval to send exactly this to 127.0.0.1:8090.");
      // "This" is one sentence after "What goes to Tally House:", and the list and the exact
      // request folded under it: the same body in plain words, written by code from it, with
      // every figure the visitor typed and none typed by hand.
      const sentence = document.getElementById("settle-sentence").textContent;
      assert.equal(sentence, "your team, Mina Park's condition, the deadline Thu, Jan 14, 2027, your $4,500 cap and up to 7 days more.");
      assert.deepEqual(DeskHarness.allTexts(document.getElementById("settle-conditions")), [`Mina Park's condition: “${MINA_PAYS}” ${SettleTerms.STILL_APPLIES}`]);
      assert.deepEqual([document.getElementById("settle-what").hidden, document.getElementById("settle-approval").hidden], [false, false]);
      assert.equal(sentence, SettleStep.sendsSentence(JSON.parse(shown), App.page.round.optionState(App.page.round.option(App.page.round.chosen))));
      assert.deepEqual(document.getElementById("settle-sends").children.map((item) => DeskHarness.childTexts(item)), [
        ["To:", "Tally House, the arbiter, at http://127.0.0.1:8090/settle"],
        ["Team:", "Mina Park (Landing page design); Eddy Lee (Landing page build); Aiko Tanaka (Japanese landing page copy)"],
        ["Condition:", `Mina Park, for Landing page design: “${MINA_PAYS}”`],
        ["Deadline:", "Thu, Jan 14, 2027"],
        ["Your budget cap:", "$4,500 in US dollars"],
        ["Upfront payment you can give:", "none"],
        ["A later deadline you can give:", "up to 7 days"],
        ["Revisions:", "each member's usual"],
        ["Portfolio:", "members may not show this work"],
        ["Settle without:", "Privacy notice in Japanese"],
        ["Request code:", `${nonce}: random, for this press only. The signed sheet must give it back`],
      ]);
      const fetchedBefore = FakeWeb.fetched.length;
      const seen = await DemoTest.watchSheet(() => DemoTest.pressSettle());
      // The sheet goes to the window's top, in this live run as in the recorded one, and then the
      // settlement is performed on it: once, for this sheet's id.
      assert.deepEqual(seen, ["to the top: settle-result", `performed: settle-result, ${SettleStep.step.answer.answer.signed.receipt.id}, deal`]);
      SettleStep.step.render();
      // Exactly the shown text went, once, to the arbiter; then its public keys were read.
      assert.deepEqual(DemoTest.arbiterCalls, [
        {url: "http://127.0.0.1:8090/settle", method: "POST", body: shown},
        {url: "http://127.0.0.1:8090/keys", method: "GET", body: null},
      ]);
      // The sentence the approval named is the body that was sent, word for word.
      assert.equal(SettleStep.sendsSentence(JSON.parse(DemoTest.arbiterCalls[0].body), App.page.round.optionState(App.page.round.option(App.page.round.chosen))), sentence);
      // This arbiter reported no limit (the demo team is samples, and it counts no
      // address), so no line about attempts.
      assert.equal(document.getElementById("settle-attempts").hidden, true);
      assert.equal(FakeWeb.fetched.length, fetchedBefore, "Settling contacted a member's site from the page.");
      // The sheet.
      assert.equal(document.getElementById("settle-result").hidden, false);
      assert.equal(document.getElementById("settle-result-title").textContent, "Deal");
      // The sheet is headed by Tally House, the arbiter, with no seal or stamp.
      assert.equal(document.getElementById("result-from-text").textContent, "Signed by Tally House");
      assert.ok(!PAGE_HTML.includes("settle-seal"), "The page still has the seal.");
      // v3 (B9): who issued it and when, in words, on one line; the id and the exact time
      // are under "How it was checked".
      assert.equal(document.getElementById("settle-result-id").textContent, `Issued by arbiter.test, ${SettleStep.issuedText("2027-01-04T03:00:00.000Z")}`);
      assert.match(SettleStep.issuedText("2027-01-04T03:00:00.000Z"), /^(?:Sun|Mon), Jan [34], 2027, \d{1,2}:00 [AP]M \S+$/);
      const proof = DemoTest.find(document.getElementById("settle-result-body"), (node) => node.className === "result-proof");
      assert.equal(proof.length, 1);
      assert.match(proof[0].textContent, /^Term sheet [0-9a-f]{32}, issued at 2027-01-04T03:00:00\.000Z\.$/);
      const body = document.getElementById("settle-result-body");
      // In reading order, the amounts come before the schedule (design v2: the price
      // sentence, the amounts, the terms, not covered, the signature, the schedule, the fee).
      assert.deepEqual(DemoTest.rows(body), [
        ["Member", "Public quote", "Agreed"],
        ["Mina Park localhost:8081", "$1,400", "$1,400"],
        ["Eddy Lee [::1]:8085", "$2,448", "$2,448"],
        ["Aiko Tanaka localhost:8084", "$540", "$540"],
        ["Total", "$4,388", "$4,388"],
        ["Work", "Member", "Starts", "Done by", "Waits for"],
        ["Landing page design", "Mina Park localhost:8081", "Mon, Jan 4, 2027", "Fri, Jan 8, 2027", "Nothing"],
        ["Landing page build", "Eddy Lee [::1]:8085", "Mon, Jan 11, 2027", "Fri, Jan 15, 2027", "after Landing page design (Eddy Lee's own rule; your board agrees)"],
        ["Japanese landing page copy", "Aiko Tanaka localhost:8084", "Mon, Jan 4, 2027", "Wed, Jan 6, 2027", "Nothing"],
      ]);
      // The deadline is struck through and moved; no amount is. In words, as a screen
      // reader or a copy reads it: "was …, now …", not a range of dates.
      assert.deepEqual(DemoTest.find(body, (node) => node.tag === "s").map((node) => node.textContent), ["Thu, Jan 14, 2027"]);
      const tiles = DemoTest.find(body, (node) => node.tag === "div" && /^trade/.test(node.className)).map((tile) => [tile.className, DemoTest.plain(tile)]);
      assert.deepEqual(tiles, [
        ["trade moved", "DeadlineYou allowed this: was Thu, Jan 14, 2027, now Thu, Jan 21, 2027"],
        ["trade is-condition", `ConditionMina Park, for Landing page design: “${MINA_PAYS}”`],
        ["trade", "UpfrontAs each member's own terms say."],
        ["trade", "RevisionsAs each member's own terms say."],
        ["trade", "PortfolioNot agreed: members ask before showing this work."],
      ]);
      const texts = DeskHarness.allTexts(body);
      for (const text of [
        // JP's site has no sealed terms, so there is no discount: what you pay, then why, and the
        // arbiter's own sentence under how the sheet was checked.
        "You pay $4,388, the public quotes with nothing off. The team never saw your cap.",
        "Eddy Lee's site has no terms sealed for Tally House, so the public quotes are the price.",
        "How Tally House put it: “At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price.”",
        "The work needs until Fri, Jan 15, 2027, so the deadline moved to Thu, Jan 21, 2027, within what you allowed.",
        "Not covered: Privacy notice in Japanese.",
        " Nobody on this team takes the Translation package. It is not part of these terms.",
        "Anyone can check the signature.",
        "Guild Street takes no fee. Payment and contract stay between you and each person. This sheet is a record of agreed terms, not a contract.",
      ]) {
        assert.ok(texts.includes(text), `The sheet does not show "${text}".`);
      }
      assert.ok(texts.some((text) => /^The signature matches this sheet\. Checked in this browser with Tally House's signing key \S+, the one this site was built with\.$/.test(text)), texts.join("\n"));
      // Nothing was hidden from the client here, and no letter is drawn that says so.
      assert.ok(!texts.some((text) => /you never saw it|halfway/i.test(text)), texts.join("\n"));
      // The sheet's order, as a screen reader meets it: what you pay, the amounts, the terms, not
      // covered, how the price was set with who signed it (design/quest-board/p11-letters), the
      // schedule, the fee line.
      const priceLine = DemoTest.find(body, (node) => node.className === "price-why");
      assert.equal(priceLine.length, 1);
      const order = body.children.map((node) => node.tag === "#settle-chiro" ? "#settle-chiro" : node.className);
      assert.deepEqual(order, ["price-why", "term-table term-amounts", "traded", "deadline-why", "not-covered", "#settle-chiro", "term-table term-work", "fineprint"]);
      // "Not covered" once, and no sample line on the sheet: the page's foot says it once.
      const notCovered = DemoTest.find(body, (node) => node.className === "not-covered").map((node) => DemoTest.plain(node));
      assert.deepEqual(notCovered, ["Not covered: Privacy notice in Japanese. Nobody on this team takes the Translation package. It is not part of these terms."]);
      assert.doesNotMatch(DemoTest.text(body), /sample/i, "The sheet names sample profiles.");
      // Each data cell names its column, for the narrow screen's list.
      const workTable = DemoTest.find(body, (node) => node.className === "term-table term-work")[0];
      assert.deepEqual(DemoTest.find(workTable, (node) => node.tag === "td").slice(0, 5).map((cell) => cell.getAttribute("data-label")), ["Work", "Member", "Starts", "Done by", "Waits for"]);
      assert.equal(document.getElementById("settle-result").className, "sheet result is-deal");
      // The same request is not sent twice: Settle stays off until the terms change.
      assert.equal(button.disabled, true);
      assert.equal(document.getElementById("settle-needs").textContent, "Tally House has already answered exactly this request. Change your terms, or choose another team, to settle again.");
      assert.equal(document.getElementById("settle-body").textContent, shown, "\"exactly as sent\" shows another request than the one that went.");
      DemoTest.set("settle-cap", "4501", "input");
      assert.equal(button.disabled, false);
      assert.equal(document.getElementById("settle-needs").textContent, "");
      assert.notEqual(JSON.parse(document.getElementById("settle-body").textContent).nonce, nonce, "The next press would send a nonce that was sent before.");
      // Going back to the answered terms is the same question, though its nonce is new.
      DemoTest.set("settle-cap", "4500", "input");
      assert.equal(button.disabled, true);
      assert.equal(DemoTest.find(body, (node) => node.className === "verify-keys").length, 0, "The published keys match the pinned ones, yet the sheet says they differ.");
      assert.ok(!texts.some((text) => text.startsWith("Dates on the signed sheet differ")), "The sheet says its dates differ, and they do not.");
      assert.ok(!texts.some((text) => /does not answer the request|does not check/.test(text)));
      // Under "How it was checked": what the price gives away has its own table, at Tally House; and the
      // signed sheet can be downloaded, as JSON, to check anywhere.
      const [learn, download] = DemoTest.find(body, (node) => node.tag === "a");
      assert.deepEqual([learn.textContent, learn.getAttribute("href"), learn.getAttribute("target"), learn.getAttribute("rel")], ["What each side can learn", `${SettleTerms.ARBITER}#learn`, "_blank", "noopener noreferrer"]);
      // Tally House takes "#learn" to its developers' page, where the section is (js/old-places.js there).
      assert.ok((await readFile(new URL("sites/arbiter/js/old-places.js", ROOT), "utf8")).includes('"learn"'));
      assert.ok((await readFile(new URL("sites/arbiter/developers.html", ROOT), "utf8")).includes('id="learn"'));
      assert.match(download.getAttribute("download"), /^guild-street-sheet-[0-9a-f]{32}\.json$/);
      const signed = JSON.parse(decodeURIComponent(download.getAttribute("href").replace(/^data:application\/json;charset=utf-8,/, "")));
      assert.equal(signed.receipt.total.display, "$4,388");
      // What left this browser: the three sentences, every read of the members' sites, and
      // the two requests to the arbiter, word for word.
      const log = DemoTest.rows(document.getElementById("activity-log"));
      assert.deepEqual(log[0], ["Time", "What", "Where it went", "Exactly what was sent"]);
      // Each data cell names its column, which a narrow screen shows above the value.
      for (const row of document.getElementById("activity-log").children.slice(1)) {
        assert.deepEqual(row.children.map((cell) => cell.getAttribute("data-label")), log[0]);
      }
      const sentences = log.filter((row) => row[1].startsWith("Sentence to"));
      assert.deepEqual(sentences.map((row) => [row[1], row[2], row[3]]), [
        ["Sentence to Mina Park's agent", "Mina Park's agent (localhost:8081), run in this browser on your AI key", "Can you take a standard design package (Landing page design) due 2027-01-14?"],
        ["Sentence to Eddy Lee's agent", "Eddy Lee's agent ([::1]:8085), run in this browser on your AI key", "Can you take a standard frontend package (Landing page build) due 2027-01-14?"],
        ["Sentence to Aiko Tanaka's agent", "Aiko Tanaka's agent (localhost:8084), run in this browser on your AI key", "Can you take these, due 2027-01-14: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?"],
      ]);
      const reads = log.filter((row) => row[1].startsWith("Read from"));
      assert.equal(reads.length, DemoTest.reads.length);
      assert.ok(reads.some((row) => row[1] === "Read from Eddy Lee's site: quote_work" && row[3] === JSON.stringify({packageId: "frontend", size: "standard", label: "Landing page build", deadline: "2027-01-14", notBefore: "2027-01-09"})));
      const arbiter = log.filter((row) => row[2].startsWith("The arbiter"));
      assert.deepEqual(arbiter.map((row) => [row[1], row[2], row[3]]), [
        ["Settle request, with your private terms. Answered: HTTP 200", "The arbiter (http://127.0.0.1:8090/settle)", shown],
        ["Read of the arbiter's public keys. Answered: HTTP 200", "The arbiter (http://127.0.0.1:8090/keys)", "(nothing: a read of the arbiter's public keys)"],
      ]);
      assert.deepEqual(DeskHarness.allTexts(document.getElementById("activity-facts")), ["3 sentences to members' agents", `${DemoTest.reads.length} reads of members' sites`, "2 requests to Tally House"]);
      // The private terms reached no model call, no member's site and no action result.
      const board = await DeskHarness.readState();
      for (const [where, text] of [["a model call", JSON.stringify(FakeWeb.modelCalls)], ["a read of a member's site", JSON.stringify(DemoTest.reads)], ["a request to a member's site", JSON.stringify(FakeWeb.fetched)], ["the board state", JSON.stringify(board)]]) {
        for (const secret of ["4500", "4,500", "budgetCap", "canGive", "mandate", "extraDays"]) {
          assert.ok(!text.includes(secret), `${secret} appears in ${where}.`);
        }
      }
    } finally {
      restore();
    }
  }

  /**
   * When the arbiter dates the team on another day's clock, the sheet shows its own dates
   * and says, in one line, that they differ from the option's (proposal, section 3.6).
   */
  static async testSheetSaysWhenDatesDiffer() {
    const restore = await DemoTest.serveArbiter({now: SCENE_NOW + 86400000});
    try {
      await DemoTest.pressSettle();
      const texts = DeskHarness.allTexts(document.getElementById("settle-result-body"));
      assert.ok(texts.includes("Dates on the signed sheet differ from this option's: the arbiter dated it from Mina Park's, Eddy Lee's and Aiko Tanaka's sites on its own clock."), texts.join("\n"));
      // The line says it right above the schedule it is about.
      const body = document.getElementById("settle-result-body");
      const differ = body.children.findIndex((node) => node.className === "dates-differ");
      assert.equal(body.children[differ + 1].className, "term-table term-work");
      const rows = DemoTest.rows(body.children[differ + 1]);
      assert.deepEqual(rows[2], ["Landing page build", "Eddy Lee [::1]:8085", "Tue, Jan 12, 2027", "Mon, Jan 18, 2027", "after Landing page design (Eddy Lee's own rule; your board agrees)"]);
    } finally {
      restore();
    }
  }

  /**
   * A sheet changed after signing fails the check in this browser, and the page says not
   * to rely on it.
   */
  static async testChangedSheetFailsTheCheck() {
    const restore = await DemoTest.serveArbiter({change: (signed) => {
      signed.receipt.members[1].amount.display = "$1,448";
      return signed;
    }});
    try {
      await DemoTest.pressSettle();
      const texts = DeskHarness.allTexts(document.getElementById("settle-result-body"));
      assert.ok(texts.includes("The signature does not check: The signature does not match this receipt: it was changed, or another key signed it. Do not rely on this sheet."), texts.join("\n"));
      assert.equal(DemoTest.find(document.getElementById("settle-result-body"), (node) => node.className === "verify is-unverified").length, 1);
      DemoTest.assertUnverified("Deal");
    } finally {
      restore();
    }
  }

  /**
   * A sheet Tally House signed, but for another request. Its signature is checked and it checks,
   * so the page says both: whose sheet it is, from the letterhead to the signature line, and that
   * it is not to be relied on here. Nothing calls it unverified (once the head said
   * "Unverified sheet, said to be issued by" and the foot "Signed by Tally House").
   */
  static async testSheetForAnotherRequest() {
    const restore = await DemoTest.serveArbiter({ask: (body) => ({...body, deadline: "2027-01-21"})});
    try {
      await DemoTest.pressSettle();
      const step = SettleStep.step;
      assert.equal(step.answer.check.ok, true, "The signature was not checked, or did not check.");
      assert.equal(SettleTerms.matchesRequest(step.answer.answer.signed.receipt, step.answer.body), false);
      assert.equal(step.outcome, "other-request");
      assert.equal(document.getElementById("result-from-text").textContent, "Signed by Tally House");
      assert.equal(document.getElementById("settle-result-title").textContent, "Not this request");
      assert.equal(document.getElementById("settle-result").className, "sheet result is-unverified");
      assert.match(document.getElementById("settle-result-id").textContent, /^Issued by arbiter\.test, /);
      const body = document.getElementById("settle-result-body");
      assert.equal(DemoTest.text(body.children[0]), "Tally House signed this sheet, but for another request: its deadline, packages or team differ. Do not rely on it.");
      const texts = DeskHarness.allTexts(body);
      assert.ok(texts.includes(SettleTerms.SIGNED), texts.join("\n"));
      assert.ok(texts.some((text) => text.startsWith("The signature matches this sheet.")), texts.join("\n"));
      const shown = [document.getElementById("result-from-text").textContent, document.getElementById("settle-result-id").textContent, ...texts].join("\n");
      assert.doesNotMatch(shown, /unverified|not verified|said to be|did not check/i);
      // and nothing on it looks settled
      for (const gone of [SettleTerms.NO_FEE, /You pay/, /You allowed this/, /you never saw it/]) {
        assert.ok(!texts.some((text) => (gone instanceof RegExp ? gone.test(text) : text === gone)), String(gone));
      }
      assert.deepEqual([App.page.agreementShown, App.page.agreementOutcome], [true, "other-request"]);
      assert.equal(App.AGREEMENT_NAMES[App.page.agreementOutcome], "Not this request");
    } finally {
      restore();
    }
  }

  /**
   * An older sheet for the same team, packages and deadline, which Tally House signed for a lower
   * cap, does not pass as the answer to this request, nor does a sheet with no nonce, as an
   * arbiter from before /settle took one signs. The page says why, shows nothing settled, and the
   * same terms can be sent again, with another nonce.
   */
  static async testAnOlderSheetForTheSameTeam() {
    let older = null;
    const answers = [
      // Its own request, answered for another cap an hour ago.
      {change: () => older},
      // An arbiter that drops the field unread.
      {ask: ({nonce, ...rest}) => rest},
    ];
    let restore = await DemoTest.serveArbiter({change: (signed) => {
      older = signed;
      return signed;
    }});
    const pinned = SettleStep.pinnedKeys;
    try {
      await DemoTest.pressSettle();
      assert.equal(SettleStep.step.outcome, "deal");
    } finally {
      restore();
    }
    for (const [index, options] of answers.entries()) {
      restore = await DemoTest.serveArbiter(index === 0 ? {...options, pinned: pinned} : options);
      try {
        DemoTest.arbiterCalls.length = 0;
        await DemoTest.pressSettle();
        const step = SettleStep.step;
        const receipt = step.answer.answer.signed.receipt;
        assert.equal(step.answer.check.ok, true, "The signature did not check, so this test would prove nothing.");
        assert.equal(receipt.outcome, "deal");
        assert.equal(SettleTerms.settlesSame(receipt, step.answer.body), true);
        assert.equal(SettleTerms.matchesRequest(receipt, step.answer.body), false);
        assert.equal(step.outcome, "other-request");
        assert.equal(document.getElementById("settle-result-title").textContent, "Not this request");
        assert.equal(document.getElementById("settle-result").className, "sheet result is-unverified");
        const body = document.getElementById("settle-result-body");
        assert.equal(DemoTest.text(body.children[0]), "Tally House signed this sheet, but it does not give back your request's code, so it may answer an earlier request. Do not rely on it. You can settle again.");
        const texts = DeskHarness.allTexts(body);
        for (const gone of [SettleTerms.NO_FEE, /You pay/, /You allowed this/]) {
          assert.ok(!texts.some((text) => (gone instanceof RegExp ? gone.test(text) : text === gone)), String(gone));
        }
        // The same terms again, with a nonce of their own.
        assert.equal(document.getElementById("settle-button").disabled, false, document.getElementById("settle-needs").textContent);
        const sent = JSON.parse(DemoTest.arbiterCalls[0].body);
        const next = JSON.parse(document.getElementById("settle-body").textContent);
        assert.notEqual(next.nonce, sent.nonce);
        assert.equal(SettleTerms.questionText(next), SettleTerms.questionText(sent));
      } finally {
        restore();
      }
    }
    restore = await DemoTest.serveArbiter();
    try {
      document.getElementById("settle-button").dispatch("click");
      await SettleStep.step.finished;
      assert.equal(SettleStep.step.outcome, "deal");
    } finally {
      restore();
    }
  }

  /**
   * Every press sends another nonce, also with the same terms after no answer.
   */
  static async testEveryPressHasItsOwnNonce() {
    const restore = await DemoTest.serveArbiter({down: true});
    try {
      DemoTest.arbiterCalls.length = 0;
      await DemoTest.pressSettle();
      for (let index = 0; index < 3; index += 1) {
        document.getElementById("settle-button").dispatch("click");
        await SettleStep.step.finished;
      }
      const sent = DemoTest.arbiterCalls.map((call) => JSON.parse(call.body));
      assert.equal(sent.length, 4);
      assert.equal(new Set(sent.map((body) => body.nonce)).size, 4);
      assert.equal(new Set(sent.map((body) => SettleTerms.questionText(body))).size, 1);
    } finally {
      restore();
    }
    const made = Array.from({length: 500}, () => SettleTerms.nonce());
    assert.equal(new Set(made).size, 500);
    assert.ok(made.every((nonce) => /^[A-Za-z0-9_-]{22}$/.test(nonce)));
  }

  /**
   * The page checks with the key it was built with: a sheet signed by an arbiter whose key
   * is not that one fails, even when that arbiter's own GET /keys serves its key, and the
   * page says the published keys differ.
   */
  static async testOtherKeyFailsTheCheck() {
    const other = await makeKeys();
    const restore = await DemoTest.serveArbiter({pinned: DemoTest.signingKeys(other.keySet)});
    try {
      await DemoTest.pressSettle();
      const body = document.getElementById("settle-result-body");
      const texts = DeskHarness.allTexts(body);
      assert.ok(texts.includes("Signature could not be checked: this arbiter's key is not the one this site was built with. Do not rely on this sheet."), texts.join("\n"));
      assert.ok(texts.includes("The arbiter at http://127.0.0.1:8090/keys now publishes a different signing key from the one this site was built with. The check above used the built-in key."), texts.join("\n"));
      assert.equal(DemoTest.find(body, (node) => node.className === "verify is-unverified").length, 1);
      assert.ok(!texts.some((text) => text.startsWith("The signature matches this sheet.")));
      DemoTest.assertUnverified("Deal");
    } finally {
      restore();
    }
  }

  /**
   * A sheet whose signature does not check looks unsettled from the top down: the
   * letterhead, the title, the first line and the signature line all say so, and nothing
   * says "Deal", "Signed by Tally House", that anyone can check it or the line about fees, except
   * where the first line names what the unverified sheet claims.
   *
   * :param said: The outcome the sheet claims, such as "Deal".
   */
  static assertUnverified(said) {
    assert.equal(document.getElementById("result-from-text").textContent, "Not verified as from Tally House, the arbiter");
    assert.equal(document.getElementById("settle-result-title").textContent, "Not verified");
    assert.equal(document.getElementById("settle-result").className, "sheet result is-unverified");
    assert.match(document.getElementById("settle-result-id").textContent, /^Unverified sheet, said to be issued by arbiter\.test, /);
    const body = document.getElementById("settle-result-body");
    assert.equal(DemoTest.text(body.children[0]), `This sheet says “${said}”, but its signature did not check in this browser, so nothing on it is confirmed. Do not rely on it.`);
    const texts = DeskHarness.allTexts(body);
    assert.ok(texts.includes(SettleTerms.NOT_SIGNED));
    assert.ok(!texts.includes(SettleTerms.SIGNED));
    assert.ok(!texts.includes(SettleTerms.NO_FEE));
    assert.ok(texts.includes("Download the sheet as it came (JSON)"));
    assert.equal(DemoTest.find(body, (node) => node.className === "trade moved").length, 1, "The moved deadline is still marked; the style mutes it.");
  }

  /**
   * GET /keys only informs: when it serves another key the sheet still checks with the
   * pinned key and one line says they differ; when it cannot be read, the check stands and
   * one line says so.
   */
  static async testPublishedKeysOnlyInform() {
    const other = await makeKeys();
    let restore = await DemoTest.serveArbiter({served: other.keySet});
    try {
      await DemoTest.pressSettle();
      const body = document.getElementById("settle-result-body");
      const texts = DeskHarness.allTexts(body);
      assert.ok(texts.some((text) => text.startsWith("The signature matches this sheet. Checked in this browser with Tally House's signing key")), texts.join("\n"));
      assert.deepEqual(DemoTest.find(body, (node) => node.className === "verify-keys").map((node) => node.textContent), [
        "The arbiter at http://127.0.0.1:8090/keys now publishes a different signing key from the one this site was built with. The check above used the built-in key.",
      ]);
      assert.equal(DemoTest.find(body, (node) => node.className === "verify is-unverified").length, 0);
    } finally {
      restore();
    }
    restore = await DemoTest.serveArbiter({keysDown: true});
    try {
      await DemoTest.pressSettle();
      const body = document.getElementById("settle-result-body");
      const texts = DeskHarness.allTexts(body);
      assert.ok(texts.some((text) => text.startsWith("The signature matches this sheet.")), texts.join("\n"));
      assert.deepEqual(DemoTest.find(body, (node) => node.className === "verify-keys").map((node) => node.textContent), [
        "The arbiter's published keys at http://127.0.0.1:8090/keys could not be read. The check above used the key this site was built with.",
      ]);
    } finally {
      restore();
    }
  }

  /**
   * The page's arbiter address and pinned key come from the generated js/arbiter-config.js:
   * the approval and the requests use that address, and the page pins exactly the
   * signing keys of shared/arbiter-keys.json.
   */
  static async testArbiterComesFromTheBuild() {
    assert.equal(SettleTerms.ARBITER, ARBITER_URL);
    assert.equal(SettleStep.pinnedKeys, ARBITER_SIGNING_KEYS);
    assert.ok(ARBITER_SIGNING_KEYS.keys.length > 0);
    assert.ok(ARBITER_SIGNING_KEYS.keys.every((key) => key.use === "sig" && !("d" in key)));
  }

  /**
   * With no later deadline allowed there is no deal. The answer shows only the arbiter's
   * hints, the kinds of change that might help, and no one's limits; the sheet is still
   * signed and checked.
   */
  static async testNoDealShowsOnlyHints() {
    const restore = await DemoTest.serveArbiter();
    try {
      DemoTest.set("settle-extra-days", "0", "change");
      const seen = await DemoTest.watchSheet(() => DemoTest.pressSettle());
      assert.deepEqual(seen, ["to the top: settle-result", `performed: settle-result, ${SettleStep.step.answer.answer.signed.receipt.id}, no-deal`]);
      assert.equal(document.getElementById("settle-result-title").textContent, "No deal");
      assert.equal(document.getElementById("result-from-text").textContent, "Signed by Tally House");
      // QA step 1, defect 3: the step is not called an agreement when there is no deal, it
      // has its own heading, and the screen has one way back to the terms ("Change my terms").
      assert.equal(document.getElementById("step-where").textContent, "Step 5 of 5: No deal");
      assert.equal(document.getElementById("step-agreement-name").textContent, "No deal");
      assert.equal(document.getElementById("settle-heading").textContent, "5. Tally House's answer");
      assert.equal(document.getElementById("agreement-back").hidden, true);
      const body = document.getElementById("settle-result-body");
      const texts = DeskHarness.allTexts(body);
      assert.deepEqual(DemoTest.find(body, (node) => node.tag === "li").map((node) => node.textContent), [
        "A later deadline might make a deal possible.",
        "Leaving out the Design package might make a deal possible.",
        "Leaving out the Front-end development package might make a deal possible.",
      ]);
      // The dates are in the way here, not the price, so nothing is said of a price and no letter is drawn.
      assert.ok(texts.includes("Not on these terms."));
      assert.ok(texts.includes("Tally House names no one's limit, only changes that might help:"));
      assert.equal(DemoTest.find(body, (node) => /two-letters/.test(node.className)).length, 0);
      assert.ok(texts.includes("Not covered: Privacy notice in Japanese."));
      assert.ok(texts.some((text) => text.startsWith("The signature matches this sheet.")));
      // No amount, date or cap in the words of a no-deal answer. (The download link holds
      // the signed answer, with the request's deadline; "How it was checked" gives the
      // sheet's id and when it was issued, which is no term.)
      for (const proof of DemoTest.find(body, (node) => node.className === "result-proof")) {
        assert.match(proof.textContent, /^Term sheet [0-9a-f]{32}, issued at 2027-01-04T03:00:00\.000Z\.$/);
      }
      const words = DemoTest.text(body).replace(/Term sheet [0-9a-f]{32}, issued at \S+\./, "");
      assert.ok(!/\$|4500|2027/.test(words), words);
      assert.ok(!texts.includes(SettleTerms.NO_FEE));
      DemoTest.set("settle-extra-days", "7", "change");
    } finally {
      restore();
    }
  }

  /**
   * What is left of Tally House's limits shows under Settle terms only when its answer says
   * so (its Tally-Attempts header, worked out by the arbiter's own code here), and the page
   * never counts by itself (v3, B10): five settlements an hour from this address, one used.
   */
  static async testAttemptsLeftFromTheArbiter() {
    let restore = await DemoTest.serveArbiter({callerLimit: 5});
    try {
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-result-title").textContent, "Deal");
      const line = document.getElementById("settle-attempts");
      assert.equal(line.hidden, false);
      assert.equal(line.textContent, "Tally House settles up to 5 times in an hour from your network address: 4 left.");
    } finally {
      restore();
    }
    // A guarded team's own limit, as the arbiter's header gives it.
    restore = await DemoTest.serveArbiter({headers: {"Tally-Attempts": "team=1/3 in 24h, address=20/30 in 1h"}});
    try {
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-attempts").textContent, "Tally House answers up to 3 different sets of terms for this team in 24 hours: 1 left. Sending the same terms again does not count.");
    } finally {
      restore();
    }
    // Plenty left, or no header: no line.
    restore = await DemoTest.serveArbiter({headers: {"Tally-Attempts": "address=29/30 in 1h"}});
    try {
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-attempts").hidden, true);
      assert.equal(document.getElementById("settle-attempts").textContent, "");
    } finally {
      restore();
    }
  }

  /**
   * A refusal shows the arbiter's own reason; an arbiter that cannot be reached says so.
   * Neither shows a sheet.
   */
  static async testRefusalsAreShown() {
    let restore = await DemoTest.serveArbiter({down: true});
    try {
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-result").hidden, true);
      assert.equal(document.getElementById("settle-message").textContent, "Could not reach the arbiter at 127.0.0.1:8090: it is not running, or it does not let this page call it. Nothing was settled.");
      // Nothing answered, so the same request may be sent again.
      assert.equal(document.getElementById("settle-button").disabled, false);
    } finally {
      restore();
    }
    // A request the arbiter refused for its own reason is not sent again unchanged.
    restore = await DemoTest.serveArbiter({status: 400, body: {error: {code: "bad-request", message: "The request has no team."}}});
    try {
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-message").textContent, "Tally House did not settle: The request has no team.");
      assert.equal(document.getElementById("settle-button").disabled, true);
    } finally {
      restore();
    }
    // Too many attempts: what happened and when, in the visitor's time, from retryAt; and
    // Settle stays off for this team until then, whatever the terms.
    const retryAt = "2027-01-05T03:00:00.000Z";
    const when = SettleStep.momentText(Date.parse(retryAt));
    assert.match(when, /^Tue, Jan 5, 2027, |^Mon, Jan 4, 2027, /);
    // The address's hourly limit (the arbiter's server, services/arbiter/server.mjs): one
    // message, with the hour from its Tally-Attempts, and when Settle works again for any team.
    restore = await DemoTest.serveArbiter({status: 429, body: {error: {code: "too-many-attempts", message: `Too many settlements from this address. Try again after ${retryAt}.`, retryAt: retryAt}}, headers: {"Tally-Attempts": "address=0/30 in 1h"}});
    try {
      await DemoTest.pressSettle();
      const message = document.getElementById("settle-message");
      assert.equal(message.textContent, "Tally House has settled as many times as it takes from your network address in an hour. Nothing was settled.");
      assert.match(message.className, /\bis-refusal\b/);
      assert.equal(document.getElementById("settle-needs").textContent, `Settle terms works again after ${when}.`);
      assert.equal(document.getElementById("settle-attempts").hidden, true, "A refusal says it in its own message, not twice.");
    } finally {
      restore();
    }
    SettleStep.step.blocked = null;   // the hour passes
    // The arbiter's own words (services/arbiter/src/settle.js, the per-team limit), with its
    // numbers from that message.
    restore = await DemoTest.serveArbiter({status: 429, body: {error: {code: "too-many-attempts", message: `This team has already been asked 3 different questions about these kinds of work in 24 hours. Sending one of those requests again still gets its answer. Try a new one after ${retryAt}.`, retryAt: retryAt}}, headers: {"Tally-Attempts": "team=0/3 in 24h, address=12/30 in 1h"}});
    try {
      document.getElementById("settle-message").focused = false;
      await DemoTest.pressSettle();
      assert.equal(document.getElementById("settle-result").hidden, true);
      // The reason, once; the time, once, in the visitor's own time, next to the button.
      const message = document.getElementById("settle-message");
      assert.equal(message.textContent, "Tally House has answered 3 different sets of terms for this team in 24 hours, so that no one can find a member's private limit by trying again and again. Choose another team, or come back then. Nothing was settled.");
      assert.match(message.className, /\bis-refusal\b/);
      const button = document.getElementById("settle-button");
      assert.equal(button.disabled, true);
      assert.equal(document.getElementById("settle-needs").textContent, `Settle terms works again for this team after ${when}.`);
      // The button went off, so the focus moves to the message, not to the page.
      assert.ok(PAGE_HTML.includes('<p id="settle-message" class="field-message" aria-live="polite" tabindex="-1"></p>'));
      assert.equal(message.focused, true, "The focus is not on the refusal.");
      DemoTest.set("settle-cap", "9000", "input");
      assert.equal(button.disabled, true, "A changed request for the same team is sent before the arbiter's retryAt.");
      // Once the arbiter's time has passed, Settle comes back.
      const clock = App.fixedNow;
      App.fixedNow = "2027-01-06T12:00:00";
      try {
        SettleStep.step.render();
        assert.equal(button.disabled, false, document.getElementById("settle-needs").textContent);
      } finally {
        App.fixedNow = clock;
        SettleStep.step.render();
      }
    } finally {
      restore();
    }
  }

  /**
   * A new round asks for the client's confirmation again: the "Settle without …" box is
   * cleared, so leaving the notice out is confirmed for each team and round.
   */
  static async testNewRoundAsksAgain() {
    assert.equal(document.getElementById("settle-without").checked, true);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    const option = App.page.getState().round.teams.options[0];
    assert.equal(App.page.chooseTeamOption(option.id).ok, true);
    assert.equal(document.getElementById("settle-without").checked, false);
    assert.match(document.getElementById("settle-needs").textContent, /Tick the box above to settle without Privacy notice in Japanese\.$/);
    assert.equal(document.getElementById("settle-button").disabled, true);
    // The members column no longer tells the visitor to add packages.
    assert.equal(document.getElementById("candidates-empty").textContent, "Press “Find members for each package” to see who takes each one.");
  }

  /**
   * Find an answer card's texts by member name.
   *
   * :param name: The member's name.
   * :return: The texts of that card, depth first.
   */
  static cardTexts(name) {
    for (const item of document.getElementById("answer-list").children) {
      const texts = DeskHarness.allTexts(item);
      if (texts.includes(name)) {
        return texts;
      }
    }
    throw new Error(`No answer card for ${name}.`);
  }
}

test("the scoper keeps legal text as its own package, within the instruction limit", DemoTest.testScoperKeepsLegalTextApart);
test("the demo board: four packages, three members asked", DemoTest.testDemoBoard);
test("Aiko takes the copy and declines the privacy notice, quoting her rule", DemoTest.testAikoDeclinesTheNotice);
test("the team leaves the notice out once and dates the build after the design from JP's site", DemoTest.testTeamLeavesTheNoticeOut);
test("scene A, settled: private terms, the approval, the signed sheet and what left this browser", DemoTest.testSceneASettles);
test("the sheet says in one line when its dates differ from the option's", DemoTest.testSheetSaysWhenDatesDiffer);
test("a sheet changed after signing fails the check in this browser", DemoTest.testChangedSheetFailsTheCheck);
test("a sheet signed for another request: Tally House's from head to foot, and not to be relied on", DemoTest.testSheetForAnotherRequest);
test("no deal shows only the arbiter's hints", DemoTest.testNoDealShowsOnlyHints);
test("an older sheet for the same team, packages and deadline does not answer this request, nor does one with no nonce; the same terms can be sent again", DemoTest.testAnOlderSheetForTheSameTeam);
test("every press of Settle terms sends its own nonce", DemoTest.testEveryPressHasItsOwnNonce);
test("a sheet signed with a key this site was not built with fails the check", DemoTest.testOtherKeyFailsTheCheck);
test("the arbiter's published keys only inform: a different or unreadable set leaves the check", DemoTest.testPublishedKeysOnlyInform);
test("what is left of Tally House's limits shows only when its answer says so", DemoTest.testAttemptsLeftFromTheArbiter);
test("the arbiter's refusal and an unreachable arbiter are shown, with no sheet; a refused team waits for retryAt", DemoTest.testRefusalsAreShown);
test("a new round asks again before settling without a package", DemoTest.testNewRoundAsksAgain);
test("the sheet carries the arbiter's sentence on the price, and none for a receipt without one", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // The arbiter's tight-budget scene: Tomás on the front end, since JP has no sealed terms.
  const tight = (await settle(sceneRequest("2027-01-25", 3800, {upfrontUpToPct: 50}, null, "tomas"), makeDeps(keys, web, {now: SCENE_NOW}), {caller: "desk"})).body.receipt;
  const sheet = SettleTerms.sheet(tight);
  assert.equal(sheet.basis, "halfway");
  assert.equal(sheet.price, "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 10% off every public quote.");
  assert.deepEqual(sheet.total, {publicTotal: "$4,140", total: "$3,726", changed: true});
  // When no step fits the budget is shared, and the arbiter's sentence says how.
  const shared = (await settle(sceneRequest("2027-01-25", 3700, {upfrontUpToPct: 50}, null, "tomas"), makeDeps(keys, web, {now: SCENE_NOW}), {caller: "desk"})).body.receipt;
  assert.equal(SettleTerms.sheet(shared).price, "No 2.5% step lies between the discount the budget needed and the most the team's own terms allow, so the budget is shared in proportion to the public quotes: every member takes the same share off.");
  // A version 2 receipt has no discount: no price line.
  const old = structuredClone(shared);
  delete old.discount;
  assert.equal(SettleTerms.sheet(old).price, "");
});
test("scene A from the generated member sites: JP has no sealed terms, so $4,388 at the public quotes, due Thu, Jan 21", async (t) => {
  // JP's page is the owner's own, and the owner runs the arbiter, so it has no sealed
  // terms: no private file, and no sealed file on his generated site.
  await assert.rejects(readFile(new URL("members/private/jp.json", ROOT)), {code: "ENOENT"});
  await assert.rejects(readFile(new URL("sites/members/jp/sealed-terms.json", ROOT)), {code: "ENOENT"});
  let keys;
  try {
    const { loadArbiterKeys } = await import("../../../services/arbiter/src/node-keys.mjs");
    keys = (await loadArbiterKeys({})).keys;
  } catch (error) {
    t.skip("No development keys on this machine (npm run keys:arbiter makes them).");
    return;
  }
  const keySet = JSON.parse(await readFile(new URL("shared/arbiter-keys.json", ROOT), "utf8"));
  if (sealingKeyOf(keySet).kid !== keys.sealing.kid) {
    t.skip("The development keys here are not the ones shared/arbiter-keys.json names.");
    return;
  }
  // Serve exactly the files the generator wrote under sites/members/, at the scene's
  // addresses: member.json, and sealed-terms.json where there is one.
  const files = new Map();
  for (const handle of ["mina", "jp", "aiko"]) {
    for (const name of ["member.json", "sealed-terms.json"]) {
      try {
        files.set(`${SCENE_SITES[handle]}${name}`, JSON.parse(await readFile(new URL(`sites/members/${handle}/${name}`, ROOT), "utf8")));
      } catch (error) {
        if (error.code !== "ENOENT") {
          throw error;
        }
      }
    }
  }
  const web = {
    fetchJson: async (url) => (files.has(url) ? {status: 200, json: structuredClone(files.get(url))} : {status: 404, json: null}),
  };
  const result = await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), makeDeps(keys, web, {now: SCENE_NOW, attempts: new MemoryAttemptCounter({limit: 1000})}), {caller: "desk"});
  assert.equal(result.status, 200);
  const receipt = result.body.receipt;
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "public-quotes");
  assert.equal(receipt.discount.text, "At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price.");
  assert.deepEqual(receipt.members.map((member) => [member.handle, member.sealedTerms, member.amount.display]), [["mina", "used", "$1,400"], ["jp", "none", "$2,448"], ["aiko", "used", "$540"]]);
  assert.equal(receipt.total.display, "$4,388");
  assert.deepEqual(receipt.terms.changed, ["deadline"]);
  assert.equal(receipt.terms.deadline.display, "Thu, Jan 21, 2027");
});
test("the arbiter's address and pinned key come from the generated js/arbiter-config.js", DemoTest.testArbiterComesFromTheBuild);
