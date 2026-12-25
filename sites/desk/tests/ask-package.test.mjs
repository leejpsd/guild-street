// Checks three rules of the desk's board (T55):
// - Ask is per package: each member box on a card is one package, a member is asked only
//   about the packages ticked for them, and the round reads and prices only those. The
//   video's first scene asks Mina about the design, Tomás about the build only and Aiko
//   about the copy and the privacy notice, and gets one team with all three labels.
// - The assistant's package list for a page to build must hold design, frontend and copy
//   unless the visitor said one is done; the board refuses it twice, then takes it with
//   a note.
// - The assistant records the visitor's request in their own words, trimmed only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The scene round runs the real page code on the sample members' own data, read by the
// member sites' rules module (as tests/contract.test.mjs does); their agents' answers are
// scripted. Node tests may import across folders; the pages do not.
import assert from "node:assert/strict";
import test from "node:test";
import { App, AssistantMount, DeskHarness, Packages, RequestText } from "./site_harness.mjs";
import { MemberRules } from "../../../services/arbiter/src/rules.js";
import { sample } from "../../../services/arbiter/tests/helpers.mjs";
import { TraceBus } from "../runtime/trace.js";
import { VisitorWords } from "../js/visitor-words.js";

/**
 * The scene's board and clock (planning/t45-filming-dates.md, "T49b 확인", (가), the
 * Jan 5 column): today Tue, Jan 5, 2027, the deadline four weeks on.
 */
const SCENE = {
  now: "2027-01-05T12:00:00",
  nowMs: Date.parse("2027-01-05T03:00:00Z"),
  deadline: "2027-02-02",
  request: "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.",
  packages: [
    {kind: "design", size: "standard", label: "Landing page design"},
    {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
    {kind: "copy", size: "standard", label: "Japanese landing page copy"},
    {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
  ],
  // Each member's agent's scripted answer (docs/08-member-reply-protocol.md).
  answers: {
    mina: "TAKES: design\nDECLINES: none\nCONDITIONS: 50% is paid upfront before I start.\nMy owner's rule: \"I start after 50% is paid upfront.\"",
    tomas: "TAKES: frontend\nDECLINES: none\nCONDITIONS: none",
    aiko: "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nI decline the privacy notice because of my owner's rule: \"I don't translate legal or medical text.\"",
  },
};

/**
 * A stand-in for js/member-calls.js: each member's agent answers from SCENE.answers, and
 * each member's site answers get_profile and quote_work with the member sites' own rules
 * on their sample data, at the scene's clock.
 */
class SceneCalls {
  constructor(data, answers = SCENE.answers) {
    this.data = data;
    this.answers = answers;
    this.sent = [];
  }

  problem() {
    return null;
  }

  ask(list) {
    return list.map((call) => {
      this.sent.push([call.handle, call.requestText]);
      return Promise.resolve({ok: true, text: this.answers[call.handle]});
    });
  }

  async read(member, name, args) {
    const data = this.data[member.handle];
    if (name === "get_profile") {
      return {ok: true, result: JSON.parse(JSON.stringify(MemberRules.profile(data, member.siteUrl, SCENE.nowMs)))};
    }
    return {ok: true, result: JSON.parse(JSON.stringify(MemberRules.quote(data, args, SCENE.nowMs)))};
  }
}

/**
 * The checks, in the order a visitor meets them.
 */
class AskPackageTest {
  /**
   * Click one member box, as the visitor would.
   *
   * :param handle: The member's handle.
   * :param kind: The package the box is under.
   * :param checked: True to tick, false to untick.
   */
  static click(handle, kind, checked) {
    const entry = App.page.askBoxes.find((box) => box.handle === handle && box.kind === kind);
    assert.ok(entry, `${handle} has no Ask box under ${kind}.`);
    entry.box.checked = checked;
    entry.box.dispatch("change");
  }

  /**
   * The member boxes' ticks, as [handle, kind, checked].
   *
   * :param handle: The member's handle.
   * :return: One entry per box of that member.
   */
  static boxes(handle) {
    return App.page.askBoxes.filter((entry) => entry.handle === handle).map((entry) => [entry.kind, entry.box.checked]);
  }

  /**
   * Fill the scene's board and find members.
   */
  static fillScene() {
    App.fixedNow = SCENE.now;
    assert.equal(App.page.recordRequest({request: SCENE.request, deadline: SCENE.deadline}).ok, true);
    assert.equal(App.page.setWorkPackages(SCENE.packages).ok, true);
    assert.equal(App.page.findCandidates().ok, true);
  }

  /**
   * One box is one package: the default ticks put Tomás under the build only, with his
   * design box empty,
   * his sentence asks about the build only, and the button counts members, not boxes.
   * Ticking his second box asks about both in one sentence, as before; unticking it goes
   * back to the build only.
   */
  static testOneBoxIsOnePackage() {
    AskPackageTest.fillScene();
    // Finding members ticks one member per package by the default rule (App.defaultTicks,
    // docs/11 4-2): the scene's team, Mina's design, Tomás's build and Aiko's copy and
    // notice, with nothing sent; the line under the heading says why they are ticked.
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages]), [["mina", ["design"]], ["tomas", ["frontend"]], ["aiko", ["copy", "translation"]]]);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 3 agents");
    assert.equal(document.getElementById("ask-why").hidden, false);
    // Ticking the same boxes again changes nothing.
    AskPackageTest.click("mina", "design", true);
    AskPackageTest.click("tomas", "frontend", true);
    AskPackageTest.click("aiko", "copy", true);
    AskPackageTest.click("aiko", "translation", true);
    assert.deepEqual(AskPackageTest.boxes("tomas"), [["design", false], ["frontend", true]]);
    const build = "Can you take a standard frontend package (Landing page build) due 2027-02-02?";
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages, entry.requestText]), [
      ["mina", ["design"], "Can you take a standard design package (Landing page design) due 2027-02-02?"],
      ["tomas", ["frontend"], build],
      ["aiko", ["copy", "translation"], "Can you take these, due 2027-02-02: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?"],
    ]);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 3 agents");
    const approval = DeskHarness.allTexts(document.getElementById("ask-list"));
    assert.ok(approval.includes(build));
    assert.ok(!approval.some((text) => text.includes("standard design (Landing page design); standard frontend")), "Tomás is still asked about the design.");
    // What Tomás would be asked with his design box ticked too is both packages, in one
    // sentence; with his build box, the build only. The cards no longer repeat it (the
    // approval shows the sentence for the boxes ticked), but the member search says it.
    const both = "Can you take these, due 2027-02-02: standard design (Landing page design); standard frontend (Landing page build)?";
    assert.equal(App.page.sentenceFor("tomas", "design"), both);
    assert.equal(App.page.sentenceFor("tomas", "frontend"), build);
    const design = App.page.findMembers("design").members.find((member) => member.handle === "tomas");
    assert.equal(design.requestText, both);
    // Each box has its own name, and it is true now.
    assert.deepEqual(App.page.askBoxes.filter((entry) => entry.handle === "tomas").map((entry) => entry.box.getAttribute("aria-label")), ["Ask Tomás Rivera (Landing page design)", "Ask Tomás Rivera (Landing page build)"]);
    // Both boxes: both packages, in one sentence, as before.
    AskPackageTest.click("tomas", "design", true);
    assert.deepEqual(App.page.getState().toAsk[1].packages, ["design", "frontend"]);
    assert.equal(App.page.getState().toAsk[1].requestText, both);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 3 agents");
    // Unticking one leaves the other; unticking both unticks the member.
    AskPackageTest.click("tomas", "design", false);
    assert.deepEqual(App.page.getState().toAsk[1].packages, ["frontend"]);
    AskPackageTest.click("tomas", "frontend", false);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => entry.handle), ["mina", "aiko"]);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 2 agents");
    AskPackageTest.click("tomas", "frontend", true);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages]), [["mina", ["design"]], ["aiko", ["copy", "translation"]], ["tomas", ["frontend"]]]);
    // A box for a package the member's site does not take at its size cannot be ticked.
    assert.equal(App.page.selectMember("mina", true, "frontend").ok, false);
  }

  /**
   * The scene's round: each agent gets only its sentence, Tomás's answer is read for the
   * build only, and one team covers design, build and copy with all three labels, at
   * $4,140, done before the deadline (planning/t45-filming-dates.md, (가), Jan 5).
   */
  static async testSceneOneTeamWithThreeLabels() {
    const data = {};
    for (const handle of ["mina", "tomas", "aiko"]) {
      data[handle] = (await sample(handle)).data;
    }
    const calls = new SceneCalls(data);
    App.page.connectMembers(calls);
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;
    assert.deepEqual(calls.sent, [
      ["mina", "Can you take a standard design package (Landing page design) due 2027-02-02?"],
      ["aiko", "Can you take these, due 2027-02-02: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?"],
      ["tomas", "Can you take a standard frontend package (Landing page build) due 2027-02-02?"],
    ]);
    const round = App.page.getState().round;
    const answers = new Map(round.answers.map((answer) => [answer.handle, answer]));
    for (const answer of answers.values()) {
      assert.equal(answer.status, "stands", `${answer.handle}: ${answer.problem} ${JSON.stringify(answer.mismatches)}`);
    }
    // What each was asked about: Tomás the build only.
    assert.deepEqual([...answers.values()].map((answer) => [answer.handle, answer.askedAbout]), [["mina", ["design"]], ["aiko", ["copy", "translation"]], ["tomas", ["frontend"]]]);
    assert.deepEqual(answers.get("tomas").takes.map((take) => take.kind), ["frontend"]);
    // One team, all three labels, $4,140, done Fri, Jan 29, before the deadline.
    const teams = round.teams;
    assert.equal(teams.options.length, 1);
    const option = teams.options[0];
    assert.deepEqual([option.labels, option.price, option.finish.date, option.daysPastDeadline, option.members], [["Cheapest", "Fastest", "Fewest conditions"], "$4,140", "2027-01-29", 0, 3]);
    assert.deepEqual(option.work.map((entry) => [entry.package, entry.member, entry.start.date, entry.finish.date]), [
      ["Landing page design", "Mina Park", "2027-01-05", "2027-01-11"],
      ["Landing page build", "Tomás Rivera", "2027-01-12", "2027-01-29"],
      ["Japanese landing page copy", "Aiko Tanaka", "2027-01-05", "2027-01-07"],
    ]);
    assert.deepEqual(option.notCovered, [{kind: "translation", label: "Privacy notice in Japanese"}]);
    const row = DeskHarness.allTexts(document.getElementById("team-options").children[0]);
    // One team: nothing to be cheapest or fastest against, so no superlatives (J8).
    assert.ok(row.includes("The only team"), row.join(" | "));
    assert.ok(!row.some((text) => /Cheapest|Fastest|Fewest conditions/.test(text)), row.join(" | "));
    // The schedule is the signed sheet's table, with each package's price.
    const schedule = DeskHarness.find(document.getElementById("team-options"), (node) => node.tag === "tr").map((tr) => tr.children.map((cell) => cell.textContent));
    assert.deepEqual(schedule[0], ["Work", "Member", "Price", "Starts", "Done by", "Waits for", "Condition"]);
    assert.ok(schedule.some((cells) => cells[0] === "Landing page build" && cells[1] === "Tomás Rivera" && cells[5] === "after Landing page design"), "The build does not wait for the design on the board's word.");
    // What nobody took is on the slip under the team, not on it.
    assert.ok(!row.some((text) => text.includes("Privacy notice")), row.join(" | "));
    assert.deepEqual(DeskHarness.allTexts(document.getElementById("teams-next")).filter((text) => /Privacy notice|Nobody/.test(text)), ["Privacy notice in Japanese", "Nobody took it."]);
    // T28 fix D1: with no team with the visitor's shop, the Teams step is as it was: no group
    // headings, one row per team straight in the list, named "The only team" in an h4.
    const list = document.getElementById("team-options").children;
    assert.deepEqual(list.map((item) => [item.tag, item.className]), [["li", "option"]]);
    assert.deepEqual([list[0].children[0].tag, list[0].children[0].className, list[0].children[0].textContent], ["h4", "option-name", "The only team"]);
    assert.ok(!DeskHarness.allTexts(document.getElementById("team-options")).some((text) => /Teams you can settle|Teams with your shop|you can settle/.test(text)));
    assert.equal(list[0].querySelectorAll("button")[0].getAttribute("aria-label"), "Choose the only team: Mina Park + Tomás Rivera + Aiko Tanaka");
    // Settle and the announcement, as before: "Your team", "Chosen: The only team, …".
    assert.equal(App.page.chooseTeamOption(option.id).ok, true);
    assert.equal(document.getElementById("settle-team-label").textContent, "Your team");
    assert.equal(document.getElementById("settle-team-label").getAttribute("data-scoped"), null);
    assert.equal(document.getElementById("board-status").textContent, "Chosen: The only team, Mina Park + Tomás Rivera + Aiko Tanaka.");
  }

  /**
   * Tomás, asked about the build only, also takes the design he was not asked about
   * (qa/T16-f-report.md, defect 2): the design is set aside as offered, his answer stands
   * for the build, and the scene still gives one team of three at $4,140. The design's
   * figures from his own site (alone, with the build chained after it, and the total) are
   * the site's, so stating them is no mismatch; a design price his site did not give is.
   */
  static async testSceneTomasOffersTheDesign() {
    const data = {};
    for (const handle of ["mina", "tomas", "aiko"]) {
      data[handle] = (await sample(handle)).data;
    }
    const offers = "TAKES: design, frontend\nDECLINES: none\nCONDITIONS: none\nDesign: $1,320 for 24 hours, done 2027-01-14. The build after it: $2,200, done 2027-02-03. Total: $3,520.";
    const calls = new SceneCalls(data, {...SCENE.answers, tomas: offers});
    App.page.connectMembers(calls);
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;
    assert.deepEqual(calls.sent.find((entry) => entry[0] === "tomas"), ["tomas", "Can you take a standard frontend package (Landing page build) due 2027-02-02?"]);
    const round = App.page.getState().round;
    const tomas = round.answers.find((answer) => answer.handle === "tomas");
    assert.equal(tomas.status, "stands", `${tomas.problem} ${JSON.stringify(tomas.mismatches)}`);
    assert.deepEqual(tomas.takes.map((take) => take.kind), ["frontend"]);
    assert.deepEqual(tomas.offered, [{kind: "design", label: "Landing page design"}]);
    assert.ok(DeskHarness.allTexts(document.getElementById("answer-list")).includes("Also offered design without being asked."));
    const teams = round.teams;
    assert.equal(teams.options.length, 1);
    assert.deepEqual([teams.options[0].labels, teams.options[0].price, teams.options[0].members], [["Cheapest", "Fastest", "Fewest conditions"], "$4,140", 3]);
    assert.deepEqual(teams.options[0].work.map((entry) => [entry.kind, entry.member]), [["design", "Mina Park"], ["frontend", "Tomás Rivera"], ["copy", "Aiko Tanaka"]]);
    // A design price his site did not give is still a mismatch.
    const wrong = new SceneCalls(data, {...SCENE.answers, tomas: "TAKES: design, frontend\nDECLINES: none\nCONDITIONS: none\nDesign: $1,500."});
    App.page.connectMembers(wrong);
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;
    const rejected = App.page.getState().round.answers.find((answer) => answer.handle === "tomas");
    assert.equal(rejected.status, "rejected");
    assert.deepEqual(rejected.mismatches.map((entry) => entry.said), ["$1,500"]);
    // Taking only what was not asked leaves the build in neither line: unclear.
    const only = new SceneCalls(data, {...SCENE.answers, tomas: "TAKES: design\nDECLINES: none\nCONDITIONS: none"});
    App.page.connectMembers(only);
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;
    const unclear = App.page.getState().round.answers.find((answer) => answer.handle === "tomas");
    assert.deepEqual([unclear.status, unclear.problem], ["unclear", "frontend is in neither TAKES nor DECLINES."]);
  }

  /**
   * Which requests ask for a page to build, and which parts a request excuses.
   */
  static testPageKindsBoundary() {
    const missing = (request, kinds) => Packages.missingPageKinds(request, kinds.map((kind) => ({kind: kind})));
    // The demo sentence builds a landing page; the T6 lists that left kinds out fail.
    assert.deepEqual(missing(SCENE.request, ["frontend", "translation"]), {page: "landing page", missing: ["design", "copy"]});
    assert.deepEqual(missing(SCENE.request, ["copy", "translation"]), {page: "landing page", missing: ["design", "frontend"]});
    assert.deepEqual(missing(SCENE.request, ["design", "frontend", "translation"]), {page: "landing page", missing: ["copy"]});
    assert.equal(missing(SCENE.request, ["design", "frontend", "copy", "translation"]), null);
    for (const request of [
      "We need a landing page for our app in Japanese, with our English privacy notice translated.",
      "A website for my bakery.",
      "Landing page for our app, in two weeks.",
      "Build us a simple landing page.",
      // A verb that builds wins over a change to another page (T16-f, defect 3).
      "Can you redesign our website and build a new landing page?",
    ]) {
      assert.notEqual(missing(request, ["frontend"]), null, request);
    }
    // Not a page to build: nothing is checked.
    for (const request of [
      "Translate our privacy notice",
      "Translate our website into Japanese.",
      "We need a new logo for our website.",
      "Fix a bug on our website.",
      "A Japanese version of our landing page.",
      "",
    ]) {
      assert.equal(missing(request, ["translation"]), null, request);
    }
    // The visitor says a part is done or theirs: that part is excused, the others are not.
    assert.equal(missing("A landing page; we already have the design.", ["frontend", "copy"]), null);
    assert.deepEqual(missing("A landing page; we already have the design.", ["frontend"]), {page: "landing page", missing: ["copy"]});
    assert.equal(missing("A landing page. The design is done and we'll write the copy.", ["frontend"]), null);
    assert.equal(missing("A website with our own copy and an existing design.", ["frontend"]), null);
    assert.equal(missing("A landing page, no copy needed.", ["design", "frontend"]), null);
    // An empty list clears the board and is never refused.
    assert.equal(missing(SCENE.request, []), null);
    assert.deepEqual(missing("Can you redesign our website and build a new landing page?", ["frontend"]), {page: "landing page", missing: ["design", "copy"]});
    assert.equal(Packages.missingPageRefusal({page: "landing page", missing: ["design", "copy"]}).reason, "A page or site needs design, frontend and copy unless the visitor said one is already done; missing: design, copy. Add the missing packages and record the whole list again, or ask the visitor which part is done.");
  }

  /**
   * website_set_work_packages refuses a page's list without design, frontend or copy
   * twice for the same request, then takes it with the board's note, which goes when
   * the packages change. A complete list, an excused one, and a list for a request that
   * builds no page, pass at once.
   */
  static async testBoardRefusesAnIncompleteSplitTwice() {
    App.fixedNow = SCENE.now;
    DeskHarness.clearBoard();
    App.page.recordRequest({request: SCENE.request, deadline: SCENE.deadline});
    const short = [
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
      {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
    ];
    const reason = "A page or site needs design, frontend and copy unless the visitor said one is already done; missing: copy. Add the missing packages and record the whole list again, or ask the visitor which part is done.";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const receipt = await DeskHarness.call("set_work_packages", {packages: short});
      assert.equal(receipt.status, "succeeded");
      assert.deepEqual(receipt.result, {ok: false, reason: reason, field: "packages"}, `attempt ${attempt}`);
      assert.deepEqual(App.page.getState().packages, [], "A refused list changed the board.");
    }
    const third = await DeskHarness.call("set_work_packages", {packages: short});
    assert.equal(third.result.ok, true);
    assert.equal(third.result.note, "A page usually needs copywriting too, and there is none on this board. To include it, use Add or change a package.");
    assert.equal(App.page.getState().packagesNote, third.result.note);
    assert.equal(document.getElementById("packages-note-text").textContent, third.result.note);
    assert.equal(document.getElementById("packages-note").hidden, false);
    // The visitor adds the copy on the page: the note goes.
    assert.equal(App.page.savePackage({kind: "copy", size: "standard", label: "Japanese landing page copy"}).ok, true);
    assert.equal(App.page.getState().packagesNote, null);
    assert.equal(document.getElementById("packages-note").hidden, true);
    // The page's own Remove is never refused, even when it leaves a kind out.
    assert.equal(App.page.removePackage("copy").ok, true);
    // A complete list passes at once and starts the count again.
    assert.equal((await DeskHarness.call("set_work_packages", {packages: SCENE.packages})).result.ok, true);
    assert.equal((await DeskHarness.call("set_work_packages", {packages: short})).result.ok, false);
    // A new request starts its own count.
    App.page.recordRequest({request: "A website for my bakery."});
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      assert.equal((await DeskHarness.call("set_work_packages", {packages: [{kind: "frontend", size: "standard", label: "Bakery site build"}]})).result.reason.startsWith("A page or site needs design, frontend and copy"), true);
    }
    assert.equal((await DeskHarness.call("set_work_packages", {packages: [{kind: "frontend", size: "standard", label: "Bakery site build"}]})).result.ok, true);
    // The visitor said the design is theirs: no design package is needed.
    App.page.recordRequest({request: "A landing page for our app. We already have the design."});
    assert.equal((await DeskHarness.call("set_work_packages", {packages: short.slice(1).map((item) => ({...item, follows: undefined})).concat([{kind: "copy", size: "standard", label: "Landing page copy"}])})).result.ok, true);
    // Not a page to build: a translation alone passes.
    App.page.recordRequest({request: "Translate our privacy notice"});
    assert.equal((await DeskHarness.call("set_work_packages", {packages: [{kind: "translation", size: "small", label: "Privacy notice in Japanese"}]})).result.ok, true);
    // Clearing the board is never refused.
    App.page.recordRequest({request: SCENE.request});
    assert.equal((await DeskHarness.call("set_work_packages", {packages: []})).result.ok, true);
  }

  /**
   * website_set_request takes the visitor's words, or each sentence's start up to the end
   * of a phrase of theirs, or a request put together from several of their messages, and
   * records the visitor's own text it matched; it refuses a reworded request, one without
   * its start or a middle phrase, a fragment and an added word, and changes nothing. With
   * no message kept, it cannot compare and takes the request.
   */
  static async testRequestIsTheVisitorsWords() {
    VisitorWords.clear();
    App.page.recordRequest({request: "Earlier request."});
    VisitorWords.heard(`  ${SCENE.request}  `);
    // Haiku's rewording in the T6 trial (qa/t6/results/20261210-133609-claude-haiku-5-5.md).
    const reworded = await DeskHarness.call("set_request", {request: "A landing page for our app in Japanese, plus translation of our English privacy notice into Japanese. Live in four weeks.", deadline: SCENE.deadline});
    assert.deepEqual(reworded.result, {ok: false, reason: App.NOT_THEIR_WORDS, field: "request"});
    assert.equal(App.page.getState().request, "Earlier request.");
    // Word for word, in another case and spacing, or without a closing phrase: the board
    // keeps the visitor's own text, never the assistant's copy.
    const trimmed = "A landing page for our app in Japanese, with our English privacy notice translated";
    for (const [request, kept] of [
      [SCENE.request, SCENE.request],
      ["a LANDING page   for our app in japanese,   with our English privacy notice translated, live in four weeks", SCENE.request],
      [trimmed, trimmed],
      ["“A landing page for our app in Japanese, with our English privacy notice translated.”", trimmed],
      ["A landing page for our app in Japanese", "A landing page for our app in Japanese"],
    ]) {
      const receipt = await DeskHarness.call("set_request", {request: request});
      assert.equal(receipt.result.ok, true, request);
      assert.equal(receipt.result.request, kept, request);
      assert.equal(App.page.getState().request, kept, request);
    }
    // QA's cases (qa/T16-f-report.md, 2d and 2e, defect 1): a middle clause or the start
    // left out, one word, a fragment and an added word are not the visitor's words, and
    // the board keeps what it had.
    for (const request of [
      "A landing page for our app in Japanese, live in four weeks.",
      "A simple landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.",
      "our English privacy notice translated, live in four weeks.",
      "Japanese",
      "A",
      "A landing page for our app",
      "with our English privacy notice translated",
    ]) {
      assert.equal((await DeskHarness.call("set_request", {request: request})).result.ok, false, request);
      assert.equal(App.page.getState().request, "A landing page for our app in Japanese", request);
    }
    // Without its start, the request would not name the landing page, and the split check
    // would be skipped: refused, the board's request still builds one.
    assert.equal(Packages.pageToBuild(App.page.getState().request), "landing page");
    // A deadline alone is not checked.
    assert.equal((await DeskHarness.call("set_request", {deadline: SCENE.deadline})).result.ok, true);
    // Several messages: each sentence is the start of one of theirs. Joining two of
    // their sentences into one is a rewording.
    VisitorWords.clear();
    VisitorWords.heard("We need a landing page for our app in Japanese.");
    VisitorWords.heard("Thanks! Also our English privacy notice translated, live in four weeks.");
    const joined = await DeskHarness.call("set_request", {request: "we need a landing page for our app in Japanese. Also our English privacy notice translated, live in four weeks."});
    assert.equal(joined.result.ok, true);
    assert.equal(joined.result.request, "We need a landing page for our app in Japanese. Also our English privacy notice translated, live in four weeks.");
    for (const request of [
      "We need a landing page for our app in Japanese, also our English privacy notice translated, live in four weeks.",
      "We need a landing page for our app in Japanese and our privacy notice in Japanese.",
    ]) {
      assert.equal((await DeskHarness.call("set_request", {request: request})).result.ok, false, request);
    }
    // A sentence the visitor wrote across two messages, and a steering note during a turn.
    VisitorWords.clear();
    VisitorWords.heard("We need a landing page");
    VisitorWords.heard("in Japanese, live in four weeks.");
    assert.equal((await DeskHarness.call("set_request", {request: "We need a landing page in Japanese."})).result.request, "We need a landing page in Japanese");
    VisitorWords.clear();
    VisitorWords.heard("Make it for a bakery.");
    VisitorWords.heard("Opening hours on the page too.");
    assert.equal((await DeskHarness.call("set_request", {request: "Make it for a bakery. Opening hours on the page too."})).result.request, "Make it for a bakery. Opening hours on the page too.");
    // No message kept (a call from tests or another path): nothing to compare.
    VisitorWords.clear();
    assert.equal((await DeskHarness.call("set_request", {request: "Anything at all."})).result.ok, true);
    // The page's own field is never checked.
    VisitorWords.heard("Something else.");
    assert.equal(App.page.setRequest("Typed on the page.").ok, true);
    VisitorWords.clear();
  }

  /**
   * VisitorWords.words() on its own: where a sentence may end, what it keeps, and a
   * phrase the visitor ended with "and", "with" or a dash.
   */
  static testVisitorWordsEnds() {
    VisitorWords.clear();
    VisitorWords.heard("Build us a site for our bakery and a menu page — soon (by Friday).");
    const cases = [
      ["build us a site for our bakery", "Build us a site for our bakery"],
      ["Build us a site for our bakery and a menu page", "Build us a site for our bakery and a menu page"],
      ["Build us a site for our bakery and a menu page - soon (by Friday)", "Build us a site for our bakery and a menu page — soon (by Friday)."],
      ["Build us a site for our", null],
      ["Build us a site for our bakery and a menu", null],
      ["Build us a site for our bakery and a menu page — soon", null],
      ["a site for our bakery", null],
    ];
    for (const [request, kept] of cases) {
      assert.equal(VisitorWords.words(request), kept, request);
    }
    VisitorWords.clear();
    assert.equal(VisitorWords.words("  Anything.  "), "Anything.");
  }

  /**
   * site.js keeps the visitor's messages from the runtime's trace: a visitor's run and a
   * message sent during a turn, but not the run the page opens for an Ask round.
   */
  static testVisitorWordsFromTheTrace() {
    VisitorWords.clear();
    const engine = {trace: new TraceBus()};
    AssistantMount.followVisitor(engine);
    engine.trace.start("run", {origin: "127.0.0.1:8080", input: SCENE.request});
    engine.trace.start("run", {pageCode: true, origin: "127.0.0.1:8080", input: "Ask 3 members' agents, approved on the board"});
    engine.trace.note("steering", {state: "received", input: "Live in four weeks, please."});
    engine.trace.note("steering", {state: "applied", input: "Live in four weeks, please."});
    engine.trace.start("tool", {input: "Not the visitor."});
    assert.deepEqual(VisitorWords.messages, [SCENE.request, "Live in four weeks, please."]);
    VisitorWords.clear();
  }

  /**
   * The instructions say what the code checks, and stay within the build's limit.
   */
  static async testInstructionsNameTheChecks() {
    const loaded = await DeskHarness.load();
    assert.ok(loaded.network.getAgentSpec("desk").instructions.includes("- When you record the visitor's request, record it in their own words, unchanged."));
    assert.ok(loaded.network.getAgentSpec("scoper").instructions.includes("The board checks your list. If it refuses, record again at once as its reason says;"));
    for (const agent of ["desk", "scoper"]) {
      assert.ok(loaded.network.getAgentSpec(agent).instructions.length <= 5000, agent);
    }
    // The sentence form for one member and several packages is unchanged.
    assert.equal(RequestText.forPackages(SCENE.packages.slice(0, 2), SCENE.deadline), "Can you take these, due 2027-02-02: standard design (Landing page design); standard frontend (Landing page build)?");
  }
}

test("one Ask box is one package", AskPackageTest.testOneBoxIsOnePackage);
test("scene one: Tomás asked about the build only gives one team with three labels", AskPackageTest.testSceneOneTeamWithThreeLabels);
test("scene one: Tomás also offering the design he was not asked about still stands for the build", AskPackageTest.testSceneTomasOffersTheDesign);
test("which requests build a page, and which parts they excuse", AskPackageTest.testPageKindsBoundary);
test("the board refuses a page's split without design, frontend or copy twice", AskPackageTest.testBoardRefusesAnIncompleteSplitTwice);
test("the request is recorded in the visitor's own words", AskPackageTest.testRequestIsTheVisitorsWords);
test("a request's sentence ends where a phrase of the visitor's ends", AskPackageTest.testVisitorWordsEnds);
test("the visitor's words come from the runtime's trace", AskPackageTest.testVisitorWordsFromTheTrace);
test("the instructions name the checks", AskPackageTest.testInstructionsNameTheChecks);
