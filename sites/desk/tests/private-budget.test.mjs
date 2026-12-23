// Checks that the client's private budget cap never reaches an action result, an agent,
// a member's agent, a request to a member's site or a published file. It fails if the cap ever shows up in any of them.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runAgent } from "../runtime/runner.js";
import {
  App,
  AssistantMount,
  DeskHarness,
  Packages,
  PrivateBudget,
  ScriptedModel,
  SettleStep,
  SettleTerms,
} from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";

// A cap no other number on the board looks like, in each form it could be written.
const BUDGET = 73519;
const BUDGET_FORMS = ["73519", "73,519", "73.519", "73 519", "7351900"];

// What the client can give, in the settle step: the mandate's names and the choices'
// words. None of them may reach anything but the arbiter.
const TERMS_FORMS = ["budgetCap", "canGive", "extraDays", "upfrontUpToPct", "oneRevisionRound", "showInPortfolio", "mandate", "Up to 28 days later", "Up to 75% upfront"];

/**
 * Checks that keep the private budget cap away from everything an agent or another site
 * can read.
 */
class PrivateBudgetTest {
  /**
   * Fail when a text holds the cap in any of its forms.
   *
   * :param text: The text to scan, such as a JSON action result.
   * :param where: What the text is, for the message.
   * :raises AssertionError: When the text holds the cap.
   */
  static assertNoBudget(text, where) {
    for (const form of BUDGET_FORMS) {
      assert.ok(!String(text).includes(form), `The private budget cap (${form}) appears in ${where}.`);
    }
    for (const form of TERMS_FORMS) {
      assert.ok(!String(text).includes(form), `The client's private terms (${form}) appear in ${where}.`);
    }
  }

  /**
   * Give the settle step's private terms, as the client would: a later deadline, an
   * upfront share, one round of revisions and portfolio use.
   */
  static giveTerms() {
    for (const [id, value] of [["settle-extra-days", "28"], ["settle-upfront", "75"]]) {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatch("change", {target: field});
    }
    for (const id of ["settle-revisions", "settle-portfolio"]) {
      const box = document.getElementById(id);
      box.checked = true;
      box.dispatch("change", {target: box});
    }
    assert.deepEqual(SettleStep.step.mandate(), {cap: BUDGET, extraDays: 28, upfrontUpToPct: 75, oneRevisionRound: true, showInPortfolio: true});
  }

  /**
   * Type the cap into the settle step's private field, as the client would. It is the
   * only field that takes it.
   */
  static typeBudget() {
    const field = document.getElementById("settle-cap");
    field.value = String(BUDGET);
    field.dispatch("input", {target: field});
    assert.equal(PrivateBudget.get(), BUDGET, "The page did not keep the cap, so this test would prove nothing.");
  }

  /**
   * Fill the board, so every action has something to return.
   */
  static fillBoard() {
    assert.equal(App.page.setRequest("I need a landing page for my bakery in two weeks.").ok, true);
    assert.equal(App.page.setDeadline("2026-12-15").ok, true);
    assert.equal(App.page.setWorkPackages(DeskHarness.bakeryPackages()).ok, true);
    assert.equal(App.page.findCandidates().ok, true);
  }

  /**
   * Find every module a module imports, directly or through others, on this site.
   *
   * :param url: The module's file URL.
   * :param seen: The file URLs found so far.
   * :return: A promise of the set of file URLs, the module's own included.
   */
  static async moduleGraph(url, seen = new Set()) {
    if (seen.has(url.href)) {
      return seen;
    }
    seen.add(url.href);
    const source = await readFile(url, "utf8");
    // Static imports, re-exports and dynamic imports with a literal path.
    const pattern = /(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;
    for (const match of source.matchAll(pattern)) {
      const target = match[1] || match[2] || match[3];
      if (target.startsWith(".")) {
        await PrivateBudgetTest.moduleGraph(new URL(target, url), seen);
      }
    }
    return seen;
  }

  /**
   * The scan below finds the cap when it is there, so a pass means something.
   */
  static testTheScanFindsTheCap() {
    assert.throws(() => PrivateBudgetTest.assertNoBudget(JSON.stringify({total: BUDGET}), "a made-up result"));
    assert.throws(() => PrivateBudgetTest.assertNoBudget("$73,519", "a made-up text"));
    assert.throws(() => PrivateBudgetTest.assertNoBudget(JSON.stringify({canGive: {}}), "a made-up result"));
    assert.throws(() => PrivateBudgetTest.assertNoBudget("Up to 75% upfront", "a made-up text"));
    PrivateBudgetTest.assertNoBudget(JSON.stringify({total: 73518}), "a made-up result");
  }

  /**
   * The settle step's private field keeps whole dollars, refuses other text with the
   * site's message and keeps the cap it had then. The page has no other field for it.
   */
  static testTheFieldKeepsTheCap() {
    assert.throws(() => document.getElementById("budget-cap"), "The request panel asks for the cap a second time.");
    const field = document.getElementById("settle-cap");
    PrivateBudgetTest.typeBudget();
    field.value = "about 5k";
    field.dispatch("input", {target: field});
    assert.equal(field.validationMessage, "Enter the budget cap as whole US dollars, such as 2,800.");
    assert.equal(document.getElementById("settle-cap-message").textContent, field.validationMessage);
    assert.equal(PrivateBudget.get(), BUDGET);
    field.value = "";
    field.dispatch("input", {target: field});
    assert.equal(PrivateBudget.get(), null);
    assert.equal(field.validationMessage, "");
    PrivateBudgetTest.typeBudget();
  }

  /**
   * No action result holds the cap: every page action and the bridge's shared read, with
   * every package kind, the requests the desk would send members, refused calls and an
   * empty board.
   */
  static async testNoActionResultHoldsTheCap() {
    PrivateBudgetTest.typeBudget();
    PrivateBudgetTest.fillBoard();
    const results = [];
    results.push(await DeskHarness.call("get_board_state", {}));
    for (const id of Packages.ids()) {
      results.push(await DeskHarness.call("find_members", {kind: id}));
    }
    results.push(await DeskHarness.call("set_request", {request: "A landing page for my bakery.", deadline: "2026-12-22"}));
    results.push(await DeskHarness.call("set_request", {deadline: "2026-11-30"}));
    results.push(await DeskHarness.call("set_work_packages", {packages: DeskHarness.bakeryPackages()}));
    results.push(await DeskHarness.call("set_work_packages", {packages: [{kind: "logo", size: "small", label: "Logo under $500"}]}));
    results.push(await DeskHarness.call("get_board_state", {}));
    for (const [name, definition] of DeskHarness.sharedActions()) {
      for (const id of Packages.ids()) {
        results.push({name: name, result: await definition.execute({kind: id})});
      }
    }
    results.push(await DeskHarness.call("set_work_packages", {packages: []}));
    results.push(await DeskHarness.call("get_board_state", {}));
    assert.equal(results.length, 22);
    for (const result of results) {
      PrivateBudgetTest.assertNoBudget(JSON.stringify(result), "an action result");
    }
    // The board state has no field for it at all.
    const keys = Object.keys(App.page.getState());
    assert.ok(!keys.some((key) => /budget|cap/i.test(key)), `The board state has a key for the budget: ${keys.join(", ")}.`);
  }

  /**
   * In a whole turn, no model call holds the cap: the desk reads the board and the
   * directory, records the request, and the scoper records packages.
   */
  static async testNoAgentSeesTheCap() {
    PrivateBudgetTest.typeBudget();
    PrivateBudgetTest.fillBoard();
    const loaded = await DeskHarness.load();
    const registry = await DeskHarness.registry();
    const model = new ScriptedModel([
      {tool: "website_get_board_state", arguments: {}},
      {tool: "website_set_request", arguments: {request: "I need a landing page for my bakery in two weeks.", deadline: "2026-12-15"}},
      {tool: "website_find_members", arguments: {kind: "design"}},
      {tool: "scoper", arguments: {request: "Landing page for a bakery."}},
      {tool: "website_get_board_state", arguments: {}},
      {tool: "website_set_work_packages", arguments: {packages: DeskHarness.bakeryPackages()}},
      {text: "Recorded three packages."},
      {text: "Your board has three packages."},
    ]);
    const ctx = DeskHarness.context(loaded, registry, model, DeskHarness.approve);
    const result = await runAgent(ctx, "desk", "Scope my request and show who takes design.", null, []);
    assert.equal(result.text, "Your board has three packages.");
    assert.equal(model.calls.length, 8);
    for (const call of model.calls) {
      PrivateBudgetTest.assertNoBudget(JSON.stringify(call), "a model call");
    }
  }

  /**
   * In a whole round with the cap typed, nothing that leaves the page or reaches a model
   * holds it: each sentence sent, every model call of every member's agent (scripted, so
   * the messages are the runtime's real ones), every read of a member's site, the board
   * state with the answers and team options, choosing an option, and the desk's own turn
   * explaining them.
   */
  static async testNoMemberOrRoundResultHoldsTheCap() {
    // Finding members in the test before ticked the real directory's members by default
    // (App.defaultTicks); untick them before the scripted directory replaces it.
    for (const entry of [...App.page.selected]) {
      assert.equal(App.page.selectMember(entry.handle, false).ok, true);
    }
    FakeWeb.install();
    DeskEngine.useScriptedMembers();
    PrivateBudgetTest.typeBudget();
    PrivateBudgetTest.giveTerms();
    await DeskEngine.start();
    const reads = [];
    AssistantMount.calls.readBridge = DeskEngine.bridge(reads);
    App.page.recordRequest({request: "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.", deadline: MemberFixtures.DEADLINE});
    App.page.setWorkPackages(MemberFixtures.PACKAGES);
    App.page.findCandidates();
    for (const handle of ["mina", "tomas", "kenji", "ren"]) {
      assert.equal(App.page.selectMember(handle, true).ok, true);
    }
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;
    assert.ok(FakeWeb.modelCalls.length >= 4, "No member's agent ran, so this test would prove nothing.");
    assert.ok(reads.length > 0);
    const state = App.page.getState();
    assert.ok(state.round.teams.options.length > 0, "No team option was worked out, so this test would prove nothing.");
    for (const call of FakeWeb.modelCalls) {
      PrivateBudgetTest.assertNoBudget(JSON.stringify(call), `a model call of ${call.member}'s agent`);
    }
    PrivateBudgetTest.assertNoBudget(JSON.stringify(reads), "a read of a member's site");
    PrivateBudgetTest.assertNoBudget(JSON.stringify(FakeWeb.fetched), "a request to a member's site");
    PrivateBudgetTest.assertNoBudget(JSON.stringify(state), "the board state");
    const results = [];
    results.push(await DeskHarness.call("get_board_state", {}));
    results.push(await DeskHarness.call("choose_team_option", {option: state.round.teams.options[0].id}));
    results.push(await DeskHarness.call("choose_team_option", {option: "team-99"}));
    for (const result of results) {
      PrivateBudgetTest.assertNoBudget(JSON.stringify(result), "an action result");
    }
    assert.equal(results[1].result.ok, true);
    // The desk explains the round in a turn: no model call holds the cap.
    const loaded = await DeskHarness.load();
    const registry = await DeskHarness.registry();
    const model = new ScriptedModel([
      {tool: "website_get_board_state", arguments: {}},
      {text: "Here are your team options."},
    ]);
    await runAgent(DeskHarness.context(loaded, registry, model, DeskHarness.approve), "desk", "Explain my team options.", null, []);
    assert.ok(JSON.stringify(model.calls[1]).includes(state.round.teams.options[0].price), "The desk did not get the round, so this test would prove nothing.");
    for (const call of model.calls) {
      PrivateBudgetTest.assertNoBudget(JSON.stringify(call), "a model call");
    }
  }

  /**
   * Settling sends the cap and what the client can give to the arbiter, in exactly the
   * request the approval shows, and to nothing else: no member's site, no model call, no
   * action result and not the board state, before or after. Runs after the round above,
   * whose option is chosen.
   */
  static async testTermsGoOnlyToTheArbiter() {
    const sent = [];
    const members = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      sent.push({url: String(url), body: init.body === undefined ? null : String(init.body)});
      if (String(url).startsWith(SettleTerms.ARBITER)) {
        return new Response(JSON.stringify({error: {code: "member-data-invalid", message: "A test arbiter that settles nothing."}}), {status: 422});
      }
      return members(url, init);
    };
    try {
      const fetched = FakeWeb.fetched.length;
      assert.equal(document.getElementById("settle").hidden, false, "No option is chosen, so this test would prove nothing.");
      const button = document.getElementById("settle-button");
      assert.equal(button.disabled, false, document.getElementById("settle-needs").textContent);
      const shown = document.getElementById("settle-body").textContent;
      assert.deepEqual(JSON.parse(shown).mandate, {
        budgetCap: {amount: BUDGET, currency: "USD"},
        canGive: {extraDays: 28, upfrontUpToPct: 75, oneRevisionRound: true, showInPortfolio: true},
      });
      button.dispatch("click");
      await SettleStep.step.finished;
      assert.deepEqual(sent, [{url: "http://127.0.0.1:8090/settle", body: shown}]);
      assert.equal(FakeWeb.fetched.length, fetched, "Settling contacted a member's site.");
      assert.equal(document.getElementById("settle-message").textContent, "The arbiter did not settle: A test arbiter that settles nothing.");
      // Nothing an agent or another site can read holds them, after settling either.
      const results = [await DeskHarness.call("get_board_state", {})];
      for (const [name, definition] of DeskHarness.sharedActions()) {
        results.push({name: name, result: await definition.execute({kind: "design"})});
      }
      for (const result of results) {
        PrivateBudgetTest.assertNoBudget(JSON.stringify(result), "an action result after settling");
      }
      const loaded = await DeskHarness.load();
      const registry = await DeskHarness.registry();
      const model = new ScriptedModel([
        {tool: "website_get_board_state", arguments: {}},
        {text: "Here is your board."},
      ]);
      await runAgent(DeskHarness.context(loaded, registry, model, DeskHarness.approve), "desk", "What did the arbiter say?", null, []);
      for (const call of model.calls) {
        PrivateBudgetTest.assertNoBudget(JSON.stringify(call), "a model call after settling");
      }
      PrivateBudgetTest.assertNoBudget(JSON.stringify(FakeWeb.modelCalls), "a model call of a member's agent");
      PrivateBudgetTest.assertNoBudget(JSON.stringify(AssistantMount.calls.sent), "what was sent to members");
      // The only request that holds them is the arbiter's, and it holds both.
      const holding = sent.filter((entry) => entry.body !== null && entry.body.includes(String(BUDGET)) && entry.body.includes("canGive"));
      assert.equal(holding.length, 1);
    } finally {
      globalThis.fetch = members;
    }
  }

  /**
   * The actions module, the bridge's module and the board never import the private budget
   * or the settle step (which holds what the client can give and the arbiter's
   * answers), directly or through other modules, so no action can read them.
   */
  static async testNoActionModuleImportsTheBudget() {
    const budget = new URL("../js/private-budget.js", import.meta.url).href;
    const step = new URL("../js/settle-step.js", import.meta.url).href;
    for (const entry of ["../site-actions.js", "../bridge/bridge-actions.js", "../js/board.js", "../site.js", "../js/settle-terms.js", "../js/member-calls.js"]) {
      const graph = await PrivateBudgetTest.moduleGraph(new URL(entry, import.meta.url));
      assert.ok(graph.size > 0);
      assert.ok(!graph.has(budget), `${entry} reaches js/private-budget.js.`);
      assert.ok(!graph.has(step), `${entry} reaches js/settle-step.js.`);
    }
    // The graph walk does find imports, so the checks above mean something.
    const stepGraph = await PrivateBudgetTest.moduleGraph(new URL("../js/settle-step.js", import.meta.url));
    assert.ok(stepGraph.has(budget));
    // index.html loads the settle step on its own, and no second module takes the cap.
    const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
    assert.ok(page.includes('<script type="module" src="js/settle-step.js"></script>'));
    assert.ok(!page.includes("budget-field"), "index.html loads a second budget module.");
    assert.ok(!page.includes('id="budget-cap"'), "index.html asks for the cap in a second field.");
    const actionsGraph = await PrivateBudgetTest.moduleGraph(new URL("../site-actions.js", import.meta.url));
    assert.ok(actionsGraph.has(new URL("../js/board.js", import.meta.url).href));
    assert.ok(actionsGraph.has(new URL("../js/directory.js", import.meta.url).href));
  }

  /**
   * The published files other sites and agents read hold no budget cap and name no
   * budget module.
   */
  static async testPublishedFilesHoldNoBudget() {
    PrivateBudgetTest.typeBudget();
    for (const file of ["../guild_desk.network.json", "../agent-manifest.json", "../links.json", "../agent-mcp.json", "../bridge/agent-manifest.json", "../.well-known/nsdeploy.json", "../.well-known/nsdeploy-agent.json"]) {
      const text = await readFile(new URL(file, import.meta.url), "utf8");
      PrivateBudgetTest.assertNoBudget(text, fileURLToPath(new URL(file, import.meta.url)));
      assert.ok(!text.includes("private-budget"), `${file} names the private budget module.`);
    }
  }
}

test("the scan finds the cap when it is there", PrivateBudgetTest.testTheScanFindsTheCap);
test("the private field keeps whole dollars and refuses other text", PrivateBudgetTest.testTheFieldKeepsTheCap);
test("no action result holds the budget cap", PrivateBudgetTest.testNoActionResultHoldsTheCap);
test("no model call holds the budget cap", PrivateBudgetTest.testNoAgentSeesTheCap);
test("no action module imports the private budget", PrivateBudgetTest.testNoActionModuleImportsTheBudget);
test("published files hold no budget cap", PrivateBudgetTest.testPublishedFilesHoldNoBudget);
test("no member's agent, request, read or round result holds the budget cap", PrivateBudgetTest.testNoMemberOrRoundResultHoldsTheCap);
test("the private terms go only to the arbiter, in the request the approval shows", PrivateBudgetTest.testTermsGoOnlyToTheArbiter);
