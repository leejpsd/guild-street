// Checks the board's steps and the states a visitor can get stuck on: the step list and
// going back without losing work, waiting for members' agents (each card says which site
// it is asking, and the step says who is still asked), a package no member takes (never a
// dead end), and the line that says why Settle terms is off.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The members are scripted (tests/member_fixtures.mjs): a fake web serves their files and
// a scripted model answers for their agents. The runtime, the page code and the checks
// are the real ones.
import assert from "node:assert/strict";
import test from "node:test";
import { App, AssistantMount, BASE, DeskHarness, Directory, PAGE_HTML, PrivateBudget, SettleStep } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";

FakeWeb.install();
DeskEngine.useScriptedMembers();

/**
 * The board's steps and waiting, no-taker and Settle-off states, in the order a visitor
 * meets them.
 */
class BoardStepsTest {
  /**
   * The engine, once started.
   */
  static engine = null;

  /**
   * Every bridge read the scripted members answered, oldest first.
   */
  static reads = [];

  /**
   * Start the engine once, as site.js does after boot.
   *
   * :return: The engine.
   */
  static async engineReady() {
    if (BoardStepsTest.engine === null) {
      BoardStepsTest.engine = await DeskEngine.start();
      AssistantMount.calls.readBridge = DeskEngine.bridge(BoardStepsTest.reads);
    }
    return BoardStepsTest.engine;
  }

  /**
   * Describe the street's cast over the board as the page draws it.
   *
   * :return: One [handle, house, state, word] per building, in order.
   */
  static cast() {
    return document.getElementById("cast").children.map((item) => {
      const word = item.children.find((child) => child instanceof Object && child.className === "cast-state");
      return [item.getAttribute("data-handle"), item.getAttribute("data-house"), item.getAttribute("data-state"), word ? word.textContent : ""];
    });
  }

  /**
   * Describe the step list as the page shows it.
   *
   * :return: {current, where, open, marked}: the step #desk shows (data-step), the
   *   "Step N of 5" line, the steps whose buttons can be pressed, and the step marked
   *   aria-current.
   */
  static steps() {
    return {
      current: document.getElementById("desk").getAttribute("data-step"),
      where: document.getElementById("step-where").textContent,
      open: App.STEPS.filter((step) => document.getElementById(`step-${step.id}`).getAttribute("aria-disabled") !== "true").map((step) => step.id),
      marked: App.STEPS.filter((step) => document.getElementById(`step-${step.id}`).getAttribute("aria-current") === "step").map((step) => step.id),
    };
  }

  /**
   * Put a request, the deadline and packages on the board, untick everyone and clear the
   * members found, as a fresh board would have them.
   *
   * :param packages: The packages.
   */
  static fillBoard(packages) {
    for (const entry of [...App.page.selected]) {
      assert.equal(App.page.selectMember(entry.handle, false).ok, true);
    }
    DeskHarness.clearBoard();
    assert.equal(App.page.recordRequest({request: "A landing page for our app, with a backend and a logo.", deadline: MemberFixtures.DEADLINE}).ok, true);
    assert.equal(App.page.setWorkPackages(packages).ok, true);
  }

  /**
   * Find members, then untick the default ticks (App.defaultTicks) that finding members
   * puts on, as a visitor who chooses others would, so each test ticks its own.
   */
  static findMembers() {
    assert.equal(App.page.findCandidates().ok, true);
    BoardStepsTest.untickAll();
  }

  /**
   * Untick every member, through the board's own operation.
   */
  static untickAll() {
    for (const entry of [...App.page.selected]) {
      assert.equal(App.page.selectMember(entry.handle, false).ok, true);
    }
  }

  /**
   * Tick members through the page's own boxes, as the visitor would.
   *
   * :param ticks: Pairs of [handle, kind].
   */
  static tick(ticks) {
    for (const [handle, kind] of ticks) {
      const entry = App.page.askBoxes.find((box) => box.handle === handle && box.kind === kind);
      assert.ok(entry, `${handle} has no Ask box under ${kind}.`);
      entry.box.checked = true;
      entry.box.dispatch("change");
    }
  }

  /**
   * Find an answer card's texts by member name.
   *
   * :param name: The member's name.
   * :return: The card, and its texts depth first.
   */
  static card(name) {
    for (const item of document.getElementById("answer-list").children) {
      const texts = DeskHarness.allTexts(item);
      if (texts.includes(name)) {
        return {card: item.children[0], texts: texts};
      }
    }
    throw new Error(`No answer card for ${name}.`);
  }

  /**
   * Wait until a check holds, a few milliseconds at a time.
   *
   * :param check: A function that returns true when done.
   * :param what: What is waited for, for the message.
   */
  static async until(check, what) {
    for (let index = 0; index < 1000; index += 1) {
      if (check()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    throw new Error(`Timed out waiting for ${what}.`);
  }

  /**
   * The step list is real buttons in a named list, each step heading can take focus, and
   * the board starts on Scope with the later steps closed.
   */
  static testTheStepListStartsOnScope() {
    assert.ok(PAGE_HTML.includes('<nav id="board-steps" class="board-steps" aria-label="Board steps">'));
    for (const step of App.STEPS) {
      assert.ok(PAGE_HTML.includes(`<button id="step-${step.id}" class="step-link" type="button"`), `The ${step.id} step is not a button.`);
      if (step.id !== "agreement") {
        assert.match(PAGE_HTML, new RegExp(`id="${step.heading.slice(1)}"[^>]*tabindex="-1"`), `${step.heading} cannot take focus.`);
      }
    }
    assert.match(PAGE_HTML, /id="settle-result-title" tabindex="-1"/);
    // Every step panel is marked, so the page can show one at a time.
    for (const id of ["scope", "members", "teams", "settle"]) {
      assert.match(PAGE_HTML, new RegExp(`<section id="${id}" class="[^"]*\\bstep-panel\\b`), `#${id} is not a step panel.`);
    }
    DeskHarness.clearBoard();
    assert.deepEqual(BoardStepsTest.steps(), {current: "scope", where: "Step 1 of 5: Scope", open: ["scope"], marked: ["scope"]});
    assert.equal(document.getElementById("step-scope-summary").textContent, "");
    assert.deepEqual(App.page.goToStep("teams"), {ok: false, reason: App.STEP_CLOSED.teams, field: "step"});
    // A closed step's button says why, and changes nothing.
    App.page.onStepClick("members");
    assert.equal(document.getElementById("board-status").textContent, App.STEP_CLOSED.members);
    assert.equal(BoardStepsTest.steps().current, "scope");
    // QA step 1, defect 5: a closed step is aria-disabled, not disabled, so it can be
    // focused and pressed, and the reason shows on the page.
    for (const id of ["members", "teams", "settle", "agreement"]) {
      const link = document.getElementById(`step-${id}`);
      assert.equal(link.disabled, false, `The ${id} step is a disabled button, which cannot say why.`);
      assert.equal(link.getAttribute("aria-disabled"), "true");
    }
    assert.equal(document.getElementById("step-reason").textContent, App.STEP_CLOSED.members);
    assert.match(PAGE_HTML, /<p id="step-reason"[^>]*aria-live="polite"/);
  }

  /**
   * Find members moves to Members and puts focus on its heading. Back goes to Scope and
   * keeps the members found and the ticks; the step list goes forward again. A package
   * added later gets its members found when the visitor comes back to Members.
   */
  static testBackKeepsTheWork() {
    BoardStepsTest.fillBoard(MemberFixtures.PACKAGES);
    assert.equal(document.getElementById("step-scope-summary").textContent, "3 packages");
    assert.deepEqual(BoardStepsTest.steps().open, ["scope"]);
    DeskHarness.clearFocus();
    document.getElementById("find-members").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["members-heading"]);
    assert.deepEqual(BoardStepsTest.steps(), {current: "members", where: "Step 2 of 5: Members", open: ["scope", "members"], marked: ["members"]});
    assert.equal(document.getElementById("see-teams").disabled, true);
    // Nobody asked yet: the step has one button, Ask, and nothing to say about teams.
    assert.equal(document.getElementById("see-teams").hidden, true);
    assert.equal(document.getElementById("see-teams-note").textContent, "");
    // Finding members ticked one per package by default; this visitor ticks Mina only.
    assert.notEqual(document.getElementById("step-members-summary").textContent, "");
    BoardStepsTest.untickAll();
    BoardStepsTest.tick([["mina", "design"]]);
    assert.equal(document.getElementById("step-members-summary").textContent, "1 ticked");
    // Back to Scope: nothing is lost.
    DeskHarness.clearFocus();
    document.getElementById("members-back").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["scope-heading"]);
    assert.deepEqual(BoardStepsTest.steps(), {current: "scope", where: "Step 1 of 5: Scope", open: ["scope", "members"], marked: ["scope"]});
    assert.deepEqual(App.page.candidates.map((group) => group.kind), ["design", "frontend", "translation"]);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages]), [["mina", ["design"]]]);
    // A package changed there keeps the ticks that still hold.
    assert.equal(App.page.savePackage({kind: "translation", size: "standard", label: "Japanese version"}).ok, true);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => entry.handle), ["mina"]);
    // Forward again from the step list, with focus on the heading.
    DeskHarness.clearFocus();
    document.getElementById("step-members").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["members-heading"]);
    assert.equal(BoardStepsTest.steps().current, "members");
    // A package added while on Scope has its members found when Members opens again.
    App.page.goToStep("scope");
    assert.equal(App.page.setWorkPackages([...MemberFixtures.PACKAGES, {kind: "logo", size: "small", label: "App logo"}]).ok, true);
    assert.deepEqual(App.page.candidates.map((group) => group.kind), ["design", "frontend", "translation"]);
    assert.equal(App.page.goToStep("members").ok, true);
    assert.deepEqual(App.page.candidates.map((group) => group.kind), ["design", "frontend", "translation", "logo"]);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages]), [["mina", ["design"]]]);
    // With every package removed, the board shows Scope again.
    App.page.step = "members";
    DeskHarness.clearBoard();
    assert.deepEqual(BoardStepsTest.steps(), {current: "scope", where: "Step 1 of 5: Scope", open: ["scope"], marked: ["scope"]});
  }

  /**
   * While members' agents are asked, each card says which site it is asking and the
   * seconds so far, and the step says who is still asked and how long the page waits for
   * each. Cards change as each answer arrives: one that stands, one whose site is down
   * (said plainly, with how to try again), and one that answers last. Only then do the
   * team options open.
   */
  static async testWaitingForAnswers() {
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
      {kind: "logo", size: "small", label: "App logo"},
    ]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"], ["pia", "frontend"], ["slow", "logo"]]);
    assert.equal(AssistantMount.calls.timeLimitMs, 90000);
    DeskHarness.clearFocus();
    document.getElementById("ask-button").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["answers-heading"]);
    // At once: every card is asking its own site, with the seconds since the approval.
    for (const [name, host] of [["Mina Park", "localhost:8081"], ["Pia Lund", "pia.example"], ["Sam Slow", "slow.example"]]) {
      const {card, texts} = BoardStepsTest.card(name);
      assert.ok(texts.includes(`Asking ${host}…`), `${name}'s card does not say it is asking ${host}.`);
      assert.ok(texts.includes("0 s"), `${name}'s card has no seconds.`);
      assert.equal(card.getAttribute("aria-busy"), "true");
      assert.equal(card.getAttribute("data-status"), "waiting");
    }
    assert.equal(document.getElementById("answers-status").textContent, "0 of 3 answered. Each has 90 seconds.");
    // The street over the board follows this round, never a fixed scene: the three asked
    // are "asking", every other member of the directory "not asked", and members without a
    // drawn house get a plain sign. Tally House is not lit before Settle.
    assert.deepEqual(BoardStepsTest.cast(), [
      ["mina", "mina", "asking", "asking"],
      ["tomas", "tomas", "not-asked", "not asked"],
      ["kenji", "sign", "not-asked", "not asked"],
      ["lea", "sign", "not-asked", "not asked"],
      ["ola", "sign", "not-asked", "not asked"],
      ["pia", "sign", "asking", "asking"],
      ["ren", "sign", "not-asked", "not asked"],
      ["slow", "sign", "asking", "asking"],
      ["arbiter", "arbiter", null, "the arbiter"],
    ]);
    // Once a round starts, who was asked folds under "Change who is asked", after the
    // answers and the way on.
    assert.equal(document.getElementById("who-asked-summary").hidden, false);
    assert.equal(document.getElementById("who-asked").open, false);
    assert.notEqual(App.page.clock, null, "The waiting cards' clock is not running.");
    assert.equal(document.getElementById("step-members-summary").textContent, "0 of 3 answered");
    // Mina's answer stands and Pia's site is down; Sam's agent is still asked.
    await BoardStepsTest.until(() => ["stands", "no_answer"].every((status) => App.page.round.members.some((member) => member.status === status)), "Mina's and Pia's answers");
    assert.equal(App.page.round.memberOf("slow").status, "waiting");
    assert.equal(document.getElementById("answers-status").textContent, "1 of 3 answered. Each has 90 seconds.");   // who is asked and who gave no answer is on the cards: only the number changes
    // Mina's lantern is lit (answered); Pia's site gave no answer, so hers stays dark.
    assert.deepEqual(BoardStepsTest.cast().filter((entry) => ["mina", "pia", "slow"].includes(entry[0])).map((entry) => [entry[0], entry[2], entry[3]]), [["mina", "answered", "answered"], ["pia", "no-answer", "no answer"], ["slow", "asking", "asking"]]);
    assert.ok(BoardStepsTest.card("Mina Park").texts.includes("Takes"));
    const pia = BoardStepsTest.card("Pia Lund").texts;
    for (const text of ["No answer", "Could not reach pia.example: the site is down or does not let other sites read its files.", "Left out of the team options.", App.TRY_AGAIN]) {
      assert.ok(pia.includes(text), `Pia's card does not show "${text}".`);
    }
    assert.ok(BoardStepsTest.card("Sam Slow").texts.includes("Asking slow.example…"));
    assert.equal(document.getElementById("see-teams").disabled, true);
    assert.equal(document.getElementById("see-teams-note").textContent, "Team options appear when every member asked has answered or run out of time: 2 of 3 so far.");
    assert.equal(App.page.goToStep("teams").ok, false);
    // The clock moves the seconds on, from real time.
    for (const entry of App.page.elapsedNodes) {
      entry.since -= 12000;
    }
    App.page.tick();
    assert.ok(BoardStepsTest.card("Sam Slow").texts.includes("12 s"));
    // Sam's site answers at last, but his agent gives no answer (the scripted model has
    // none for him): the card says so in the runtime's own words.
    while (App.page.round.status !== "done") {
      FakeWeb.release("slow.example");
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    await App.page.finished;
    await AssistantMount.calls.idle();
    const problem = App.page.round.memberOf("slow").problem;
    assert.match(problem, /slow\.example/);
    const sam = BoardStepsTest.card("Sam Slow").texts;
    for (const text of ["No answer", problem, "Left out of the team options.", App.TRY_AGAIN]) {
      assert.ok(sam.includes(text), `Sam's card does not show "${text}".`);
    }
    assert.ok(!sam.some((text) => /^\d+ s$/.test(text)), "A card that is done still shows seconds.");
    assert.equal(document.getElementById("answers-status").textContent, "1 of 3 answered. No answer from Pia Lund and Sam Slow. Each agent that answered did so from its own site.");
    assert.equal(App.page.clock, null, "The clock still runs with nothing waiting.");
    // The team options open now, from See teams.
    assert.equal(document.getElementById("see-teams").disabled, false);
    assert.equal(document.getElementById("see-teams-note").textContent, "");
    DeskHarness.clearFocus();
    document.getElementById("see-teams").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["teams-heading"]);
    assert.deepEqual(BoardStepsTest.steps(), {current: "teams", where: "Step 3 of 5: Teams", open: ["scope", "members", "teams"], marked: ["teams"]});
    document.getElementById("teams-back").dispatch("click");
    assert.equal(BoardStepsTest.steps().current, "members");
  }

  /**
   * While the assistant's scoper splits the request, the Scope step says so with the
   * seconds so far, and the step list shows it from any step; site.js follows the
   * runtime's trace for this site's scoper calls only.
   */
  static testSplittingIsShown() {
    const host = new URL(BASE).host;
    const status = document.getElementById("board-status");
    AssistantMount.onSplitTrace({phase: "start", kind: "tool", id: "s-member", tool: "scoper", origin: "localhost:8081"}, host);
    assert.equal(App.page.splitting.size, 0, "A member's own tool call was taken for the desk's scoper.");
    AssistantMount.onSplitTrace({phase: "start", kind: "tool", id: "s1", tool: "scoper", origin: host}, host);
    assert.equal(document.getElementById("split-line").hidden, false);
    assert.equal(document.getElementById("split-status").textContent, "Splitting your request into work packages…");
    assert.equal(document.getElementById("split-elapsed").textContent, "0 s");
    assert.equal(status.textContent, "Splitting your request into work packages…");
    assert.equal(document.getElementById("step-scope-summary").textContent, "Splitting…");
    assert.notEqual(App.page.clock, null);
    App.page.splitSince -= 7000;
    App.page.tick();
    assert.equal(document.getElementById("split-elapsed").textContent, "7 s");
    AssistantMount.onSplitTrace({phase: "end", kind: "tool", id: "s1", tool: "scoper", origin: host}, host);
    // The split recorded nothing (the assistant asks the visitor something): the Scope step
    // says so, and where the answer is, never "Splitting…".
    assert.equal(document.getElementById("split-line").hidden, false);
    assert.equal(document.getElementById("split-status").textContent, "Nothing changed on the board: the guildmaster's answer is in the chat.");
    assert.equal(document.getElementById("split-elapsed").textContent, "");
    assert.equal(status.textContent, "Nothing changed on the board: the guildmaster's answer is in the chat.");
    assert.notEqual(document.getElementById("step-scope-summary").textContent, "Splitting…");
    assert.equal(App.page.clock, null);
    // A turn that ends ends any call left open.
    AssistantMount.onSplitTrace({phase: "start", kind: "tool", id: "s2", tool: "scoper", origin: host}, host);
    AssistantMount.onSplitTrace({phase: "end", kind: "run", id: "r1", pageCode: true}, host);
    assert.equal(App.page.splitting.size, 1, "The page's own round ended the visitor's split.");
    AssistantMount.onSplitTrace({phase: "end", kind: "run", id: "r2"}, host);
    assert.equal(App.page.splitting.size, 0);
    assert.equal(document.getElementById("split-status").textContent, "Nothing changed on the board: the guildmaster's answer is in the chat.");
    // A split that records packages ends without that line, and any change to the board
    // takes the line away.
    AssistantMount.onSplitTrace({phase: "start", kind: "tool", id: "s3", tool: "scoper", origin: host}, host);
    assert.equal(App.page.setWorkPackages([{kind: "logo", size: "small", label: "Bakery logo"}]).ok, true);
    AssistantMount.onSplitTrace({phase: "end", kind: "tool", id: "s3", tool: "scoper", origin: host}, host);
    assert.equal(document.getElementById("split-line").hidden, true);
    assert.equal(document.getElementById("split-status").textContent, "");
    assert.equal(status.textContent, "1 work package on the board.");
    AssistantMount.onSplitTrace({phase: "start", kind: "tool", id: "s4", tool: "scoper", origin: host}, host);
    AssistantMount.onSplitTrace({phase: "end", kind: "tool", id: "s4", tool: "scoper", origin: host}, host);
    assert.equal(document.getElementById("split-line").hidden, false);
    assert.equal(App.page.removePackage("logo").ok, true);
    assert.equal(document.getElementById("split-line").hidden, true);
  }

  /**
   * From "Pin it" to the packages the board says, where the visitor is looking, that the
   * request is being split: the request is the pinned paper, the working line stands under the
   * steps with its seconds, and nothing tells them to ask for what is already happening
   * (on a phone it was six seconds of an empty form).
   */
  static testRequestIsWithTheGuildmaster() {
    DeskHarness.clearBoard();
    const host = new URL(BASE).host;
    const at = (id) => document.getElementById(id);
    const run = (phase, more = {}) => AssistantMount.onSplitTrace({phase: phase, kind: "run", id: "r1", origin: host, ...more}, host);
    const tool = (phase) => AssistantMount.onSplitTrace({phase: phase, kind: "tool", id: "s1", tool: "scoper", origin: host}, host);
    assert.equal(at("packages-empty").hidden, false);
    App.page.deadline = "";
    App.page.setRequest("A landing page, live in four weeks.");
    App.page.setReading(true);
    assert.equal(at("desk").getAttribute("data-started"), "", "The request is still a form while the guildmaster has it.");
    assert.equal(at("request-summary-due").textContent, "", "No deadline is claimed before he has read the request.");
    assert.equal(at("packages-empty").hidden, true);
    assert.equal(at("split-line").hidden, false);
    assert.equal(at("split-status").textContent, App.SPLITTING);
    assert.equal(at("board-status").textContent, App.SPLITTING);
    assert.equal(at("step-scope-summary").textContent, "Splitting…");
    assert.notEqual(App.page.readingTimer, null);
    run("start");
    assert.equal(App.page.readingTimer, null, "A turn that started is ended by its own end.");
    App.page.splitSince -= 5000;
    // the scoper starts: the same line, and its seconds go on
    tool("start");
    App.page.tick();
    assert.equal(at("split-elapsed").textContent, "5 s");
    assert.equal(App.page.setWorkPackages([{kind: "logo", size: "small", label: "Bakery logo"}]).ok, true);
    tool("end");
    assert.equal(at("split-line").hidden, true, "He is still writing his last words, but the packages are there.");
    assert.equal(at("packages-empty").hidden, true);
    assert.equal(at("board-status").textContent, "1 work package on the board.");
    run("end");
    assert.equal(at("split-line").hidden, true);
    assert.equal(App.page.clock, null);
    // A turn that records nothing ends with where his answer is; the request stays pinned.
    assert.equal(App.page.removePackage("logo").ok, true);
    App.page.setReading(true);
    run("start");
    run("end");
    assert.equal(at("split-status").textContent, App.SPLIT_ENDED);
    assert.equal(at("packages-empty").hidden, false);
    assert.equal(at("request-summary-due").textContent, "No deadline");
    assert.equal(at("desk").getAttribute("data-started"), "");
    // The request sent from the chat is the same; any other message is not the request.
    run("start", {input: "What is a work package?"});
    assert.equal(App.page.working(), false);
    run("start", {input: " A landing page, live in four weeks. "});
    assert.equal(App.page.working(), true);
    run("end");
    assert.equal(App.page.working(), false);
    App.page.requestGiven = false;
    DeskHarness.clearBoard();
  }

  /**
   * A turn that ends without an answer (QA 12/24, defects 1 and 6): the board says which, and
   * never that an answer is in the chat. Packages recorded before it stay, with no such line; a
   * later turn that answers, or starts, takes the old line away; and a scoper that ended first
   * does not leave its line wrong.
   */
  static testATurnWithoutAnAnswer() {
    DeskHarness.clearBoard();
    const host = new URL(BASE).host;
    const at = (id) => document.getElementById(id);
    const run = (phase, more = {}) => AssistantMount.onSplitTrace({phase: phase, kind: "run", id: "r1", origin: host, ...more}, host);
    const tool = (phase) => AssistantMount.onSplitTrace({phase: phase, kind: "tool", id: "s1", tool: "scoper", origin: host}, host);
    const failed = (more) => run("end", {status: "error", ...more});
    const notice = at("relay-down");
    notice.hidden = true;
    App.page.setRequest("A landing page, live in four weeks.");
    const cases = [
      [{noAnswer: "empty"}, "The guildmaster's answer came back empty, so no packages were added. Ask again in the chat."],
      [{noAnswer: "steps", maxSteps: 12}, "The guildmaster used up his 12 steps before he could answer, so no packages were added. Ask again in the chat, or send a shorter request."],
      [{error: "Failed to fetch"}, "The guildmaster could not answer, so no packages were added. The chat says why."],
    ];
    for (const [end, says] of cases) {
      App.page.setReading(true);
      run("start");
      failed(end);
      assert.equal(at("split-line").hidden, false);
      assert.equal(at("split-status").textContent, says);
      assert.equal(at("board-status").textContent, says);
      assert.doesNotMatch(says, /answer is in the chat/);
      assert.equal(at("packages-empty").hidden, false);
      // The next turn starts: how the last one ended is no longer said.
      run("start", {input: "What is a work package?"});
      assert.equal(at("split-line").hidden, true);
      run("end", {status: "ok"});
      assert.equal(at("split-line").hidden, true);
    }
    // The relay refused: the board's own notice says why, the chat only points to it.
    notice.hidden = false;
    App.page.setReading(true);
    run("start");
    failed({error: "Too many messages"});
    assert.equal(at("split-status").textContent, "The guildmaster could not answer, so no packages were added. The notice at the top of your board says why.");
    notice.hidden = true;
    // The scoper ended with nothing recorded, and then the turn did, without an answer.
    run("start", {input: "Split it again."});
    tool("start");
    tool("end");
    assert.equal(at("split-status").textContent, App.SPLIT_ENDED);
    failed({noAnswer: "empty"});
    assert.equal(at("split-status").textContent, cases[0][1]);
    assert.equal(at("board-status").textContent, cases[0][1]);
    // The packages are there, and only his closing words are missing: no line at all.
    App.page.setReading(true);
    run("start");
    tool("start");
    assert.equal(App.page.setWorkPackages([{kind: "logo", size: "small", label: "Bakery logo"}]).ok, true);
    tool("end");
    failed({noAnswer: "empty"});
    assert.equal(at("split-line").hidden, true);
    assert.equal(App.page.packages.length, 1);
    assert.equal(at("board-status").textContent, "1 work package on the board.");
    // His turn never started.
    assert.equal(App.page.removePackage("logo").ok, true);
    App.page.setReading(true);
    App.page.endTurn({reason: "unsent"});
    assert.equal(at("split-status").textContent, "The guildmaster did not start on your request, so no packages were added. Send it to him in the chat.");
    App.page.requestGiven = false;
    DeskHarness.clearBoard();
  }

  /**
   * A package no member takes gets a note on its group under Members: why, from the
   * directory, and what to do next, with buttons. It is never a dead end.
   */
  static testPackageNoMemberTakes() {
    BoardStepsTest.fillBoard([
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "backend", size: "standard", label: "App backend"},
    ]);
    App.page.findCandidates();
    // the people first, then each package nobody takes
    const group = document.getElementById("candidate-list").children.at(-1);
    assert.equal(group.className, "candidate-none");
    const note = group.children[1];
    assert.equal(note.className, "no-taker");
    assert.deepEqual(DeskHarness.allTexts(note).slice(0, 3), [
      "No member takes this yet",
      "No member on Guild Street takes back-end development work yet. The members here take design, logo, front-end development and translation.",
      "Change it, remove it, or go on without it: every team then leaves it out, and you confirm that before you settle.",
    ]);
    const [change, remove] = note.children[3].children;
    assert.equal(change.getAttribute("aria-label"), "Change App backend");
    assert.equal(remove.getAttribute("aria-label"), "Remove App backend");
    // Change: back to Scope, with the package in the form.
    DeskHarness.clearFocus();
    change.dispatch("click");
    assert.equal(BoardStepsTest.steps().current, "scope");
    assert.equal(App.page.editingKind, "backend");
    assert.equal(document.getElementById("package-label").value, "App backend");
    assert.deepEqual(DeskHarness.focusedIds(), ["package-label"]);
    App.page.editingKind = null;
    // Remove: the package goes, the design stays, and focus is on Members.
    App.page.goToStep("members");
    DeskHarness.clearFocus();
    remove.dispatch("click");
    assert.deepEqual(App.page.packages.map((item) => item.kind), ["design"]);
    assert.equal(BoardStepsTest.steps().current, "members");
    assert.deepEqual(DeskHarness.focusedIds(), ["members-heading"]);
    assert.equal(document.getElementById("ask-empty").textContent, "No member ticked yet.");
    // With no package any member takes, the note offers to change the request, and the
    // approval says there is no one to ask.
    BoardStepsTest.fillBoard([{kind: "backend", size: "standard", label: "App backend"}]);
    App.page.findCandidates();
    const alone = document.getElementById("candidate-list").children[0].children[1];
    assert.equal(DeskHarness.allTexts(alone)[2], "Change this package, remove it, or change your request.");
    const request = alone.children[3].children[2];
    assert.equal(request.textContent, "Change your request");
    DeskHarness.clearFocus();
    request.dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["request-text"]);
    // The request is folded once the board has packages; "Change your request" opens it.
    assert.match(document.getElementById("request").className, /\bis-editing\b/);
    assert.equal(document.getElementById("request-edit").textContent, "Done");
    document.getElementById("request-edit").dispatch("click");
    assert.doesNotMatch(document.getElementById("request").className, /\bis-editing\b/);
    assert.equal(document.getElementById("request-edit").textContent, "Edit");
    assert.equal(document.getElementById("ask-empty").textContent, "No member takes any of these packages, so there is no one to ask yet. Change the packages, or your request.");
    // A package every member refuses at its size says so, with their own rule.
    const directory = Directory.MEMBERS;
    Directory.MEMBERS = directory.map((member) => ({...member, minHours: 30}));
    try {
      BoardStepsTest.fillBoard([{kind: "design", size: "small", label: "Landing page design"}]);
      App.page.findCandidates();
      const sized = document.getElementById("candidate-list").children.at(-1);
      const sizeNote = sized.children.at(-1);
      assert.equal(sizeNote.className, "no-taker");
      assert.deepEqual(DeskHarness.allTexts(sizeNote).slice(0, 2), [
        "No member takes this at its size",
        "Each member who takes design work has a minimum above their own hours for a small package.",
      ]);
      assert.equal(sizeNote.children[3].children[0].textContent, "Change its size");
    } finally {
      Directory.MEMBERS = directory;
    }
  }

  /**
   * The words on the slip under the teams.
   *
   * :param next: The box (#teams-next).
   * :return: The package and why nobody has it.
   */
  static slip(next) {
    return DeskHarness.allTexts(next.children[0]).filter((text) => text.trim());
  }

  /**
   * After a round, a package nobody was asked about is named so, not "Nobody took"; the
   * Teams step says what to do next, with buttons; and settling without it says the same.
   * A package every member asked declined offers other members who take it. With no team
   * at all, it offers to change the request too.
   */
  static async testNobodyTookHasANextStep() {
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "backend", size: "standard", label: "App backend"},
    ]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    const teams = App.page.getState().round.teams;
    assert.deepEqual([teams.nobodyTook, teams.notAsked, teams.notAllAnswered], [["App backend"], ["App backend"], ["App backend"]]);
    // One team: no sentence over it. What nobody took is said once, on the slip under it.
    assert.equal(document.getElementById("teams-summary").textContent, "");
    const next = document.getElementById("teams-next");
    assert.equal(next.hidden, false);
    assert.deepEqual(BoardStepsTest.slip(next), ["App backend", "Nobody was asked about it."]);
    assert.equal(document.getElementById("teams-note").hidden, false);
    assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Change packages"]);
    // Choosing the team opens Settle, which asks to confirm leaving it out, and says so
    // next to the button.
    App.page.goToStep("teams");
    DeskHarness.clearFocus();
    const option = teams.options[0];
    const receipt = await DeskHarness.call("choose_team_option", {option: option.id});
    assert.equal(receipt.result.ok, true);
    assert.deepEqual(DeskHarness.focusedIds(), [], "Choosing from the chat moved focus.");
    assert.deepEqual(BoardStepsTest.steps(), {current: "settle", where: "Step 4 of 5: Settle", open: ["scope", "members", "teams", "settle"], marked: ["settle"]});
    assert.equal(document.getElementById("step-teams-summary").textContent, "1 chosen");
    assert.equal(document.getElementById("settle-without-text").textContent, "Settle without App backend. It stays yours to arrange.");
    assert.ok(DeskHarness.allTexts(document.getElementById("settle-team-work")).includes("Not covered: App backend. Nobody was asked about it."));
    PrivateBudget.set("");
    document.getElementById("settle-cap").value = "";
    document.getElementById("settle-cap").dispatch("input", {target: document.getElementById("settle-cap")});
    assert.equal(document.getElementById("settle-button").disabled, true);
    assert.equal(document.getElementById("settle-needs").textContent, "Enter your budget cap, in whole US dollars. Tick the box above to settle without App backend.");
    // "Change packages" goes back to Scope and keeps the chosen team.
    DeskHarness.clearFocus();
    App.page.goToStep("teams");
    next.children[1].children[0].dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["scope-heading"]);
    assert.equal(App.page.round.chosen, option.id);
    assert.deepEqual(BoardStepsTest.steps().open, ["scope", "members", "teams", "settle"]);

    // Every member asked declined the build: other members who take it are offered.
    BoardStepsTest.fillBoard([
      {kind: "frontend", size: "standard", label: "Landing page build"},
      {kind: "translation", size: "small", label: "Japanese version"},
    ]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["kenji", "frontend"], ["kenji", "translation"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    assert.deepEqual(BoardStepsTest.slip(next), ["Landing page build", "Nobody took it."]);
    assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Ask other members", "Change packages"]);
    assert.deepEqual(App.page.otherTakers({kind: "frontend", label: "Landing page build"}), ["tomas", "pia", "ren"]);
    App.page.goToStep("teams");
    DeskHarness.clearFocus();
    next.children[1].children[0].dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["members-heading"]);
    assert.equal(BoardStepsTest.steps().current, "members");

    // Nothing taken at all: no team, and the next step offers the request too.
    BoardStepsTest.fillBoard([{kind: "frontend", size: "standard", label: "Landing page build"}]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["kenji", "frontend"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    assert.equal(document.getElementById("teams-summary").textContent, "No team covers every package, so there is no team option.");
    assert.ok(DeskHarness.allTexts(document.getElementById("team-notes")).includes("Nobody took Landing page build, so no team covers every package. Ask other members, or change that package."));
    assert.equal(next.children[0].textContent, "Next: change the packages, ask other members or change your request.");
    assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Ask other members", "Change packages", "Change your request"]);
    // Pre-deploy QA 12/24, defect 3: with nobody else on the street who takes it, neither the
    // line nor the box names other members, and what is left can be done.
    const everybody = Directory.findMembers;
    const only = (...handles) => {
      Directory.findMembers = function find(...given) {
        const found = everybody.apply(this, given);
        return {...found, members: found.members.filter((member) => handles.includes(member.handle))};
      };
    };
    try {
      only("kenji");
      App.page.renderRound();
      const lines = () => DeskHarness.allTexts(document.getElementById("team-notes"));
      assert.ok(lines().includes("Nobody took Landing page build, so no team covers every package. Change that package to go on."), lines().join(" | "));
      assert.equal(next.children[0].textContent, "Next: change the packages or change your request.");
      assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Change packages", "Change your request"]);
      // Pia's site is down: nobody else is left, but she may answer when asked again.
      only("kenji", "pia");
      BoardStepsTest.fillBoard([{kind: "frontend", size: "standard", label: "Landing page build"}]);
      BoardStepsTest.findMembers();
      BoardStepsTest.tick([["kenji", "frontend"], ["pia", "frontend"]]);
      document.getElementById("ask-button").dispatch("click");
      await App.page.finished;
      assert.ok(lines().includes("No answer that stands takes Landing page build, so no team covers every package. Ask again the members who did not answer, or change that package."), lines().join(" | "));
      assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Ask again", "Change packages", "Change your request"]);
    } finally {
      Directory.findMembers = everybody;
    }
    // The board changed after the answers: of the next steps only asking again is offered.
    App.page.setDeadline("2026-12-22");
    assert.deepEqual(next.children[1].children.map((button) => button.textContent), ["Go to Ask again"]);
    App.page.setDeadline(MemberFixtures.DEADLINE);
  }

  /**
   * The line next to Settle terms names what is missing, the button points to it
   * (aria-describedby). While the request is on its way the message line, and only that,
   * says the page waits for the arbiter. A sheet opens the Agreement step; Back and the no-deal buttons return
   * to the step that holds what to change.
   */
  static async testWhySettleIsOff() {
    // The approval line and the line that says why it is off (v3, B1).
    assert.match(PAGE_HTML, /<button id="settle-button"[^>]*aria-describedby="settle-approval settle-needs"/);
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "backend", size: "standard", label: "App backend"},
    ]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    DeskHarness.clearFocus();
    App.page.onChooseClick(App.page.getState().round.teams.options[0].id);
    assert.deepEqual(DeskHarness.focusedIds(), ["settle-heading"]);
    assert.equal(BoardStepsTest.steps().current, "settle");
    const button = document.getElementById("settle-button");
    const needs = document.getElementById("settle-needs");
    const cap = document.getElementById("settle-cap");
    cap.value = "";
    cap.dispatch("input", {target: cap});
    const without = document.getElementById("settle-without");
    without.checked = false;
    without.dispatch("change", {target: without});
    assert.equal(button.disabled, true);
    assert.equal(needs.textContent, "Enter your budget cap, in whole US dollars. Tick the box above to settle without App backend.");
    cap.value = "1500";
    cap.dispatch("input", {target: cap});
    assert.equal(needs.textContent, "Tick the box above to settle without App backend.");
    without.checked = true;
    without.dispatch("change", {target: without});
    assert.equal(button.disabled, false);
    assert.equal(needs.textContent, "");
    // While the request is on its way: off, and why.
    let answer;
    const members = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      if (String(url).startsWith("http://127.0.0.1:8090/")) {
        return new Promise((resolve) => {
          answer = resolve;
        });
      }
      return members(url, init);
    };
    try {
      DeskHarness.clearFocus();
      button.dispatch("click");
      assert.equal(button.disabled, true);
      assert.equal(button.textContent, "Settling…");
      // said once, in the message line below, which has the focus: not here too
      assert.equal(needs.textContent, "");
      // QA step 1, defect 1: the button went off under the focus, so focus moves to the
      // message line, a polite live region that says the page waits.
      assert.deepEqual(DeskHarness.focusedIds(), ["settle-message"]);
      assert.equal(document.getElementById("settle-message").textContent, "Waiting for Tally House's answer.");
      assert.match(PAGE_HTML, /<p id="settle-message"[^>]*aria-live="polite"[^>]*tabindex="-1"/);
      // A change to the board while waiting does not wipe the line.
      SettleStep.step.render();
      assert.equal(document.getElementById("settle-message").textContent, "Waiting for Tally House's answer.");
      answer(new Response(JSON.stringify({error: {code: "member-data-invalid", message: "A test arbiter that settles nothing."}}), {status: 422}));
      await SettleStep.step.finished;
    } finally {
      globalThis.fetch = members;
    }
    assert.equal(document.getElementById("settle-message").textContent, "Tally House did not settle: A test arbiter that settles nothing.");
    assert.equal(needs.textContent, "Tally House has already answered exactly this request. Change your terms, or choose another team, to settle again.");
    // A refusal is not a sheet: Agreement stays closed.
    assert.deepEqual(BoardStepsTest.steps().open, ["scope", "members", "teams", "settle"]);
    // A sheet shown opens Agreement; its Back returns to the terms.
    App.page.setAgreementShown(true);
    assert.equal(App.page.goToStep("agreement").ok, true);
    assert.deepEqual(BoardStepsTest.steps(), {current: "agreement", where: "Step 5 of 5: Agreement", open: ["scope", "members", "teams", "settle", "agreement"], marked: ["agreement"]});
    DeskHarness.clearFocus();
    document.getElementById("agreement-back").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["settle-heading"]);
    assert.equal(BoardStepsTest.steps().current, "settle");
    // The no-deal answer's buttons go back to the step that holds what to change.
    App.page.goToStep("agreement");
    DeskHarness.clearFocus();
    SettleStep.step.backTo("teams", "#teams-heading");
    assert.equal(BoardStepsTest.steps().current, "teams");
    assert.deepEqual(DeskHarness.focusedIds(), ["teams-heading"]);
    App.page.goToStep("agreement");
    SettleStep.step.backTo("settle", "#settle-cap");
    assert.equal(BoardStepsTest.steps().current, "settle");
    // The settle step says again whether a sheet is shown: none is, so Agreement closes.
    SettleStep.step.render();
    assert.equal(App.page.agreementShown, false);
    assert.deepEqual(BoardStepsTest.steps().open, ["scope", "members", "teams", "settle"]);
    // Settle's Back goes to the team options.
    DeskHarness.clearFocus();
    document.getElementById("settle-back").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["teams-heading"]);
    // A new round closes the later steps until its answers are in, and shows Members.
    document.getElementById("ask-button").dispatch("click");
    assert.deepEqual(BoardStepsTest.steps(), {current: "members", where: "Step 2 of 5: Members", open: ["scope", "members"], marked: ["members"]});
    await App.page.finished;
    assert.deepEqual(BoardStepsTest.steps().open, ["scope", "members", "teams"]);
  }

  /**
   * QA step 1, defect 2: with a team chosen, Teams has a forward button to Settle; with
   * none, it has not.
   */
  static async testTeamsHasAForwardButton() {
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([{kind: "design", size: "standard", label: "Landing page design"}]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    App.page.goToStep("teams");
    const forward = document.getElementById("teams-forward");
    assert.match(PAGE_HTML, /<button id="teams-forward" type="button" hidden>Settle with this team<\/button>/);
    assert.equal(forward.hidden, true, "Teams offers Settle before a team is chosen.");
    App.page.onChooseClick(App.page.getState().round.teams.options[0].id);
    assert.equal(BoardStepsTest.steps().current, "settle");
    // Back to Teams: the chosen team has a way forward.
    document.getElementById("settle-back").dispatch("click");
    assert.equal(BoardStepsTest.steps().current, "teams");
    assert.equal(forward.hidden, false);
    DeskHarness.clearFocus();
    forward.dispatch("click");
    assert.equal(BoardStepsTest.steps().current, "settle");
    assert.deepEqual(DeskHarness.focusedIds(), ["settle-heading"]);
  }

  /**
   * QA step 1, defect 3: the Agreement step has its own heading, not the Settle step's,
   * and is named for what the arbiter said: a sheet with no deal is "No deal", one that
   * does not check is "Unverified sheet".
   */
  static async testAgreementHasItsOwnHeading() {
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([{kind: "design", size: "standard", label: "Landing page design"}]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    App.page.onChooseClick(App.page.getState().round.teams.options[0].id);
    assert.equal(document.getElementById("settle-heading").textContent, "4. Settle the terms");
    App.page.setAgreementShown(true);
    assert.equal(App.page.goToStep("agreement").ok, true);
    assert.equal(document.getElementById("settle-heading").textContent, "5. Tally House's answer");
    assert.doesNotMatch(document.getElementById("settle-lede").textContent, /^Code settles/);
    assert.equal(BoardStepsTest.steps().where, "Step 5 of 5: Agreement");
    App.page.setAgreementShown(true, "no-deal");
    assert.equal(BoardStepsTest.steps().where, "Step 5 of 5: No deal");
    assert.equal(document.getElementById("step-agreement-name").textContent, "No deal");
    App.page.setAgreementShown(true, "unverified");
    assert.equal(BoardStepsTest.steps().where, "Step 5 of 5: Unverified sheet");
    // one that Tally House did sign, for another request, is not called that
    App.page.setAgreementShown(true, "other-request");
    assert.equal(BoardStepsTest.steps().where, "Step 5 of 5: Not this request");
    // Back to the terms: the Settle step's own heading and line return.
    App.page.goToStep("settle");
    assert.equal(document.getElementById("settle-heading").textContent, "4. Settle the terms");
    assert.match(document.getElementById("settle-lede").textContent, /^Code settles the terms/);
    // With no sheet the step is named as before.
    App.page.setAgreementShown(false);
    assert.equal(document.getElementById("step-agreement-name").textContent, "Agreement");
  }

  /**
   * QA step 1, defects 4, 6 and 8: after the board changes the step list does not
   * describe the old round as the board's; a card waiting on a site check says the seconds
   * count from the approval; "Next:" offers asking again after a failed member and never
   * says "or" twice.
   */
  static async testStaleSummariesAndWording() {
    await BoardStepsTest.engineReady();
    BoardStepsTest.fillBoard([{kind: "design", size: "standard", label: "Landing page design"}]);
    BoardStepsTest.findMembers();
    BoardStepsTest.tick([["mina", "design"]]);
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    assert.match(document.getElementById("step-members-summary").textContent, /^1 of 1 answered$/);
    App.page.setDeadline("2026-12-22");
    assert.equal(document.getElementById("step-members-summary").textContent, "Board changed");
    assert.equal(document.getElementById("step-teams-summary").textContent, "Board changed");
    App.page.setDeadline(MemberFixtures.DEADLINE);
    assert.match(document.getElementById("step-members-summary").textContent, /^1 of 1 answered$/);
    // A card that checks the member's own site says what the seconds count from.
    const card = App.answerCard({handle: "aiko", name: "Aiko Tanaka", sample: true, siteAddress: "localhost:8084", askedAbout: ["copy"], requestText: "Can you take this?", status: "reading", verdict: "Checking their own site"}, (node) => {
      node.textContent = "9 s";
    });
    assert.ok(DeskHarness.allTexts(card).join("|").includes("Checking their own site| (|9 s| since you asked)"), DeskHarness.allTexts(card).join("|"));
  }

}

test("the step list is real buttons and starts on Scope", BoardStepsTest.testTheStepListStartsOnScope);
test("going back keeps the members found, the ticks and the packages", BoardStepsTest.testBackKeepsTheWork);
test("waiting: each card says which site it asks, and the step who is still asked", BoardStepsTest.testWaitingForAnswers);
test("waiting: the Scope step says while the request is split", BoardStepsTest.testSplittingIsShown);
test("waiting: from \"Pin it\" on, the board says the guildmaster is at the request", BoardStepsTest.testRequestIsWithTheGuildmaster);
test("waiting: a turn without an answer is said as one, never as an answer in the chat", BoardStepsTest.testATurnWithoutAnAnswer);
test("a package no member takes says why and what to do next", BoardStepsTest.testPackageNoMemberTakes);
test("after a round, a package nobody took or was asked about has a next step", BoardStepsTest.testNobodyTookHasANextStep);
test("the line next to Settle terms says why it is off", BoardStepsTest.testWhySettleIsOff);
test("Teams has a forward button to Settle once a team is chosen", BoardStepsTest.testTeamsHasAForwardButton);
test("the Agreement step has its own heading and is named for the arbiter's answer", BoardStepsTest.testAgreementHasItsOwnHeading);
test("stale summaries say the board changed; waiting cards say what the seconds count", BoardStepsTest.testStaleSummariesAndWording);
