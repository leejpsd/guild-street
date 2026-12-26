// Checks the keyless recorded run (T31, js/recorded-run.js) on the desk's real board code:
// - the recording's provenance, and that its words, reads and terms equal the one real run it was
//   made from, byte for byte, with every run made for it listed, when those files
//   (qa/recorded-run/) are in the repository;
// - that its site reads give the figures the member sites' own code gives at the run's moment;
// - the rules a run must meet to be kept (recordings/scene.mjs), each broken once;
// - a whole run on the stand-in page, step by step with "Next step": the banner, the chat
//   off, the recorded request and packages, the sentences equal to the recorded ones, each
//   replayed answer equal to the recording, checked against the member's site read "now",
//   the one recorded note in the answers' line, the team, the private terms, a live settle with the real
//   arbiter code (its fetch is the test's) with the deadline moved to today, and the record
//   of what was replayed apart from what was sent;
// - a site that changed since the recording, and an answer the recording does not have.
// - D2b (QA on D2): the answers' line and cards claim a check only when it happened and
//   matched (a site that is down, a site that changed); AI model settings and "How your data
//   moves" say no model runs; a request edited on the board stops the replay; a failed
//   Settle; the recorded terms' note; the relay's refusal offers the recorded run; and the
//   file is the generator's own output.
// The days follow the recording (tests/recording.mjs): a new one changes no test here.
// No model is called: there is no engine and no model in this test.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { App, Directory, PAGE_HTML, SettleStep, SettleTerms, StubElement } from "./site_harness.mjs";
// The arbiter itself, on fake member sites with the sample members' data (its own tests'
// helpers), as tests/demo.test.mjs uses it.
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { settle } from "../../../services/arbiter/src/settle.js";
import { makeDeps, makeKeys, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";
// The relay's own refusal sentences, for the board's one notice (B8).
import { RELAY_LIMITS, RELAY_MESSAGES } from "../../../services/arbiter/src/llm-relay.mjs";
import { Figures } from "../js/figures.js";
import { Scene } from "../recordings/scene.mjs";
import { WireText } from "../recordings/wire-text.mjs";
import { after, dayWords, RECORDED, RECORDING, REPLAYED, rulesSince } from "./recording.mjs";

// After the stand-in page: js/recorded-run.js reaches the board, which looks for the page when
// it loads.
const { MemberRound } = await import("../js/member-round.js");
const { ModelAccess } = await import("../js/model-access.js");
const { RecordedCalls, RecordedRun } = await import("../js/recorded-run.js");

const ROOT = new URL("../../../", import.meta.url);

/**
 * The day this test plays "today": a week after the recording's deadline.
 */
const TODAY = `${REPLAYED.day}T10:00:00`;
const NOW = Date.parse(`${REPLAYED.day}T01:00:00Z`);

/**
 * What the answers' line adds for each rule a member's data has now and the recording had not,
 * when there is one: the page says so by itself, and a test must not fail for it.
 */
const SINCE = [];
for (const {handle} of RECORDING.members) {
  const added = rulesSince(handle, (await memberSite(handle)).MEMBER.workingRules);
  if (added.length) {
    SINCE.push({handle: handle, added: added, said: ` Since the recording, ${nameOf(handle)}'s site added ${added.map((rule) => `“${rule}”`).join(" and ")}`});
  }
}
const said = (...handles) => SINCE.filter((entry) => handles.includes(entry.handle)).map((entry) => entry.said).join("");

/**
 * A member site's own code: its rules and its public data.
 *
 * :param handle: The member.
 * :return: {MemberRules, MEMBER}.
 */
async function memberSite(handle) {
  const { MemberRules } = await import(new URL(`sites/members/${handle}/member-rules.js`, ROOT));
  const { MEMBER } = await import(new URL(`sites/members/${handle}/member-data.js`, ROOT));
  return {MemberRules: MemberRules, MEMBER: MEMBER};
}

/**
 * The live connector's stand-in: each read runs the member site's own code with its clock
 * now, as the member's bridge would; changes give a member other public data.
 */
class LiveSites {
  constructor(now, changes = {}, down = []) {
    this.now = now;
    this.changes = changes;
    this.down = new Set(down);
    this.sent = [];
    this.readable = new Set();
  }

  approveReads(list) {
    this.readable = new Set(list.map((call) => call.networkUrl));
  }

  async read(member, name, args) {
    if (!this.readable.has(member.networkUrl)) {
      return {ok: false, reason: "This member was not approved in the latest round."};
    }
    this.sent.push({at: Date.now(), kind: "read", handle: member.handle, host: new URL(member.networkUrl).host, name: name, text: JSON.stringify(args), models: null});
    if (this.down.has(member.handle)) {
      return {ok: false, reason: "Failed to fetch"};
    }
    const site = await memberSite(member.handle);
    const data = {...site.MEMBER, ...(this.changes[member.handle] || {})};
    const result = name === "get_profile" ? site.MemberRules.profile(data, member.siteUrl, this.now) : site.MemberRules.quote(data, args, this.now);
    return {ok: true, result: JSON.parse(JSON.stringify(result))};
  }
}

/**
 * The recording has the shape the page replays, with its date, model, source and the
 * request, packages, answers and site reads, and it is the scene (recordings/scene.mjs).
 */
function testRecordingShape() {
  assert.equal(RecordedRun.problem(RECORDING), null);
  assert.equal(RECORDING.format, RecordedRun.FORMAT);
  assert.ok(Figures.isDate(RECORDING.recordedOn));
  assert.equal(RECORDING.boardClock, `${RECORDING.recordedOn}T12:00:00`);
  assert.match(RECORDING.model, /^anthropic\/claude-/);
  assert.equal(RECORDING.request, "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.");
  assert.deepEqual(RECORDING.deadline, {date: after(RECORDING.recordedOn, 28), when: "in four weeks", days: 28});
  assert.deepEqual(RECORDING.members.map((member) => [member.handle, member.packages]), [["mina", ["design"]], ["tomas", ["frontend"]], ["aiko", ["copy", "translation"]]]);
  assert.deepEqual(RECORDING.chosenTeam.members, [{handle: "mina", packages: ["design"]}, {handle: "tomas", packages: ["frontend"]}, {handle: "aiko", packages: ["copy"]}]);
  const {note, ...terms} = RECORDING.clientTerms;
  assert.deepEqual(terms, {budgetCap: 3800, currency: "USD", extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false, settleWithout: ["translation"]});
  // One run, on one day: where and when it was made, on which model, its own file, how many runs
  // were made, and why each of the others was not kept.
  const {source} = RECORDING;
  assert.ok(!("sources" in RECORDING), "The recording still names more than one source.");
  assert.match(source.what, /^One run of the scene in a browser /);
  assert.equal(source.model, RECORDING.model);
  assert.equal(new URL(source.address).protocol, "https:");
  assert.ok(Math.abs(Date.parse(source.startedAt) - Date.parse(`${RECORDING.recordedOn}T12:00:00Z`)) < 27 * 3600000, "The run was not made on the recording's day.");
  assert.ok(Date.parse(source.finishedAt) > Date.parse(source.startedAt));
  assert.equal(source.runs.others.length, source.runs.made - 1, "A run made for the recording is not listed.");
  assert.ok(source.runs.others.every((entry) => entry.run !== source.runs.kept && entry.why.length > 10));
  assert.match(source.runs.why, /every rule/);
  // Shapes it refuses.
  assert.ok(RecordedRun.problem(null));
  assert.ok(RecordedRun.problem({...RECORDING, format: "x"}));
  assert.ok(RecordedRun.problem({...RECORDING, members: [{handle: "mina"}]}));
  assert.ok(RecordedRun.problem({...RECORDING, deadline: {date: "soon"}}));
}

/**
 * The file of the run the recording was made from, or null where qa/ is not in the copy (it is
 * left out of the public one): the test then says so and checks nothing.
 *
 * :param context: The test's context.
 * :return: A promise of {run, runs}: the run's file and its day's list of runs.
 */
async function keptRun(context) {
  const file = new URL(RECORDING.source.file, ROOT);
  try {
    await access(file);
  } catch (error) {
    context.skip("The kept run is not in this copy of the repository (qa/ is left out of the public one).");
    return null;
  }
  return {run: JSON.parse(await readFile(file, "utf8")), runs: JSON.parse(await readFile(new URL("runs.json", file), "utf8")), folder: new URL("./", file)};
}

/**
 * The recording's words are the one kept run's own, byte for byte: the request, the packages and
 * deadline, each member's sentence and answer (which is also what the model's reply said on the
 * wire), the reads of the members' sites and the visitor's terms. Every run made for it is
 * listed and kept, with the reason it was not chosen.
 */
async function testWordsEqualTheKeptRun(context) {
  const kept = await keptRun(context);
  if (kept === null) {
    return;
  }
  const {run, runs, folder} = kept;
  assert.equal(run.today, RECORDING.recordedOn);
  assert.equal(run.model.name, RECORDING.model);
  assert.equal(run.model.paidBySite, true, "The run was not on the site's own free AI.");
  assert.equal(run.replyProtocol, RECORDING.replyProtocol);
  assert.equal(run.startedAt, RECORDING.source.startedAt);
  assert.equal(run.request, RECORDING.request);
  assert.equal(run.deadline, RECORDING.deadline.date);
  assert.deepEqual(run.packages, RECORDING.scope.packages);
  for (const member of RECORDING.members) {
    const theirs = run.members.find((entry) => entry.handle === member.handle);
    assert.equal(member.sentence, theirs.sentence, `${member.handle}'s sentence is not the run's.`);
    assert.equal(Buffer.compare(Buffer.from(member.answer, "utf8"), Buffer.from(theirs.answer, "utf8")), 0, `${member.handle}'s answer is not the run's, byte for byte.`);
    const replies = run.modelCalls.filter((call) => call.agent === member.handle && call.text);
    assert.equal(member.answer, WireText.asSent(replies.at(-1).text), `${member.handle}'s answer is not what the model's reply said.`);
    assert.equal(Scene.sameModel(replies.at(-1).model), Scene.sameModel(RECORDING.model));
  }
  for (const read of RECORDING.siteReads) {
    const made = run.siteReads.filter((entry) => entry.handle === read.handle && entry.name === read.name && JSON.stringify(entry.args) === JSON.stringify(read.args));
    assert.ok(made.length, `The run did not make the read ${read.handle} ${read.name} ${JSON.stringify(read.args)}.`);
    assert.ok(made.every((entry) => entry.ok && JSON.stringify(entry.result) === JSON.stringify(read.result)), `${read.handle}'s ${read.name} is not what the run read.`);
  }
  assert.equal(RECORDING.siteReads.length, new Set(run.siteReads.map((read) => JSON.stringify([read.handle, read.name, read.args]))).size, "The recording leaves out a read of the run.");
  const {mandate, notCovered} = run.settle.request;
  assert.deepEqual([RECORDING.clientTerms.budgetCap, RECORDING.clientTerms.upfrontUpToPct, RECORDING.clientTerms.settleWithout], [mandate.budgetCap.amount, mandate.canGive.upfrontUpToPct, notCovered]);
  assert.equal(run.settle.signed.receipt.total.display, "$3,726");
  assert.equal(run.settle.verified, true);
  assert.deepEqual(Scene.problems(run), []);
  // Choosing a run is said, never hidden.
  assert.equal(runs.runs.length, RECORDING.source.runs.made);
  assert.equal(runs.kept, RECORDING.source.runs.kept);
  assert.deepEqual(runs.runs.filter((entry) => entry.kept).map((entry) => entry.run), [runs.kept]);
  for (const entry of runs.runs) {
    const each = JSON.parse(await readFile(new URL(entry.file, folder), "utf8"));
    assert.equal(each.startedAt, entry.startedAt, `${entry.file} is not the run it is listed as.`);
  }
}

/**
 * The rules a run must meet to be kept, each broken once in a copy of the kept run: a run that
 * breaks one is never kept, and the reason says which.
 */
async function testTheRulesAreHeld(context) {
  const kept = await keptRun(context);
  if (kept === null) {
    return;
  }
  const broken = (change) => {
    const run = JSON.parse(JSON.stringify(kept.run));
    change(run);
    return Scene.problems(run).join("; ");
  };
  const aiko = (run) => run.members.find((member) => member.handle === "aiko");
  assert.equal(broken(() => {}), "");
  assert.match(broken((run) => { run.stopped = "the free AI answered HTTP 429 (address-cap)"; }), /^it stopped: .*429/);
  assert.match(broken((run) => { run.request += " Please."; }), /not the example's/);
  assert.match(broken((run) => { run.deadline = after(run.deadline, 1); }), /not 28 days after/);
  assert.match(broken((run) => { run.model.paidBySite = false; }), /free AI/);
  assert.match(broken((run) => { run.modelCalls.at(-1).model = "qwen/qwen3-max"; }), /^some of its words are from another model than anthropic\/claude-haiku-5\.5: qwen\/qwen3-max$/);
  assert.equal(broken((run) => { run.modelCalls.at(-1).model = "claude-haiku-5-5-20261001"; }), "", "The same model by its maker's own name is another model.");
  assert.match(broken((run) => { run.packages.pop(); }), /its packages are/);
  assert.match(broken((run) => { run.members.shift(); }), /the members asked were tomas, aiko/);
  assert.match(broken((run) => { aiko(run).outcome.status = "no_answer"; }), /Aiko Tanaka's answer does not stand/);
  assert.match(broken((run) => { aiko(run).outcome.declines[0].decidedBy = "site"; }), /not declined by Aiko's agent quoting a rule of hers, but by "site"/);
  assert.match(broken((run) => { aiko(run).outcome.declines = []; }), /did not decline the translation/);
  assert.match(broken((run) => { run.teams.options[0].price = "$4,400"; }), /no team is Mina, Tomás and Aiko for \$4,140: \$4,400/);
  assert.match(broken((run) => { run.settle = null; }), /no signed sheet/);
  assert.match(broken((run) => { run.settle.verified = false; }), /no signed sheet/);
  assert.match(broken((run) => { run.settle.signed.receipt.total.display = "$3,900"; }), /does not say \$3,726/);
  // What Mina's agent really wrote in some of the 42 runs of 12/25 (tests/real_runs_1225.json), and
  // what it wrote in others that says no such thing.
  for (const words of ["Mina doesn't write copy, so the Japanese text would need to come from you.", "Mina doesn't write copy, the Japanese text must come from you.", "Mina doesn't write copy, so you would need to supply the text."]) {
    assert.match(broken((run) => { run.members[0].answer += ` ${words}`; }), /^Mina's agent says the text must come from the client/, words);
  }
  for (const words of ["Two rounds of revisions are included, and Mina doesn't write copy.", "Mina does not write copy, so the copy is not included.", "This site can't book Mina, so use Mina's page to proceed."]) {
    assert.equal(broken((run) => { run.members[0].answer += ` ${words}`; }), "", words);
  }
}

/**
 * Each site read in the recording gives the figures, dates and rules that member's own site code
 * gives at the run's moment, with those arguments. What the site says around them may be worded
 * anew since; the read itself is held to the run's, byte for byte, above.
 */
async function testSiteReadsAreTheSitesOwn(context) {
  const now = Date.parse(RECORDING.source.startedAt);
  // What a member's bridge calls for a quote (member-actions.js) reads the clock itself.
  context.mock.timers.enable({apis: ["Date"], now: now});
  assert.ok(RECORDING.siteReads.length >= 6);
  const figures = (quote) => ["ok", "packageId", "size", "hours", "deadline", "notBefore", "feasible", "start", "daysNeeded", "earliestFinish", "nextStart", "rush", "rushSurchargePct", "currency", "basePrice", "rushSurcharge", "price", "priceDisplay", "priceBasis", "language", "field", "rule", "today"].map((field) => [field, quote[field]]);
  for (const read of RECORDING.siteReads) {
    const {MemberRules: rules, MEMBER} = await memberSite(read.handle);
    const { MemberActions } = await import(new URL(`sites/members/${read.handle}/member-actions.js`, ROOT));
    const own = JSON.parse(JSON.stringify(read.name === "get_profile" ? rules.profile(MEMBER, read.result.page, now) : MemberActions.quoteWork(read.args)));
    const what = `${read.handle} ${read.name} ${JSON.stringify(read.args)}`;
    assert.deepEqual(RecordedCalls.changes(read.name, read.result, own), [], `${what} is not their site's own read.`);
    if (read.name === "quote_work") {
      assert.deepEqual(figures(read.result), figures(own), `${what} is not their site's own read.`);
    } else {
      assert.deepEqual([read.result.today, read.result.location, read.result.timeZone, read.result.sample], [own.today, own.location, own.timeZone, own.sample]);
    }
  }
}

/**
 * The arbiter at its address in the page's fetch: its real settle() on the sample members'
 * public data and sealed terms, with its clock at TODAY.
 *
 * :return: {calls, restore}.
 */
async function serveArbiter() {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: NOW, attempts: new MemoryAttemptCounter({limit: 1000})});
  const built = SettleStep.pinnedKeys;
  SettleStep.pinnedKeys = {keys: keys.keySet.keys.filter((key) => key.use === "sig")};
  const before = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const text = String(url);
    calls.push({url: text, method: init.method || "GET", body: init.body === undefined ? null : init.body});
    if (text === `${SettleTerms.ARBITER}keys`) {
      return new Response(JSON.stringify(keys.keySet), {status: 200});
    }
    if (text === `${SettleTerms.ARBITER}settle`) {
      const result = await settle(JSON.parse(init.body), deps, {caller: "desk"});
      return new Response(JSON.stringify(result.body), {status: result.status});
    }
    throw new TypeError(`Failed to fetch ${text}`);
  };
  return {
    calls: calls,
    restore() {
      globalThis.fetch = before;
      SettleStep.pinnedKeys = built;
    },
  };
}

/**
 * Every text inside an element, depth first.
 *
 * :param node: A stand-in element or a text child.
 * :return: The texts.
 */
function texts(node) {
  if (!(node instanceof StubElement)) {
    return [String(node)];
  }
  const found = node.textContent ? [node.textContent] : [];
  for (const child of node.children) {
    found.push(...texts(child));
  }
  return found;
}

/**
 * A whole recorded run, step by step, from the recorded request to a signed sheet.
 */
async function testWholeRun() {
  App.fixedNow = TODAY;
  const $ = (selector) => document.querySelector(selector);
  const input = new StubElement("#ns-input");
  const send = new StubElement("#ns-send");
  document.provide("#ns-input", [input]);
  document.provide("#ns-send", [send]);
  // The runtime's "In use" line, as it reads on a site with the relay: the recorded run hides it.
  const inUse = new StubElement("div");
  inUse.textContent = "In use: anthropic/claude-haiku-5.5 (this site's model) · paid for by this site, no key needed";
  document.provide("#ns-in-use", [inUse]);
  const live = new LiveSites(NOW);
  const run = new RecordedRun(App.page, RECORDING, {live: live});
  App.page.listen(() => run.render());

  // Begin: the banner, the chat off, the model line, the recorded request on the board, and
  // the board's dates counted from the recording's day.
  assert.equal(run.begin().ok, true);
  assert.equal($("#replay").hidden, false);
  // The band says the run's status once for every step: the words are a recording, its
  // day, and what answers live. The recording's own deadline is not in it (that
  // would be two deadlines on one screen); that and the model are under the fold.
  assert.equal($("#replay-what").textContent, `The AI's words were recorded on ${dayWords(RECORDED.day)}; member sites and Tally House answer live, today.`);
  assert.ok(!$("#replay-what").textContent.includes(dayWords(RECORDED.due)) && !$("#replay-what").textContent.includes(dayWords(REPLAYED.due)));
  // One real run, where it was made and on which model, and how many were made to get it.
  const {made, kept: keptOne} = RECORDING.source.runs;
  const choice = {
    only: "It is the only run made for this recording.",
    many: (count, one) => `${count} runs were made for this recording and run ${one} was kept; recordings/scene-one.json on this site says why.`,
  };
  const fold = (chosen) => `One real run on ${dayWords(RECORDED.day)}, in a browser at guildstreet.site, on anthropic/claude-haiku-5.5. The AI split this request into the packages on the board, and each member's agent answered the sentence shown at Members; its answer is replayed here word for word. ${chosen} The recorded request was due in four weeks, on ${dayWords(RECORDED.due)}: that date is in the sentences its members were asked. The deadline on this page is the same 28 days from today. The answers' and the teams' dates count from the recording's day; Tally House dates its sheet from today. Live now: each member's site is read to check the answers, the team options are worked out, and your terms go to Tally House.`;
  assert.equal($("#replay-how-text").textContent, fold(made === 1 ? choice.only : choice.many(made, keptOne)));
  const chosenOf = (runs) => RecordedRun.howText({...RECORDING, source: {...RECORDING.source, runs: runs}});
  assert.equal(chosenOf({made: 1, kept: 1}), fold(choice.only));
  assert.equal(chosenOf({made: 5, kept: 4}), fold(choice.many(5, 4)));
  // Another model, or another street, is named as it is.
  assert.match(RecordedRun.howText({...RECORDING, model: "other/model", source: {...RECORDING.source, address: "http://127.0.0.1:8080/"}}), /in a browser at 127\.0\.0\.1:8080, on other\/model\. /);
  // The band has one shape from the first step, so "Next step" never moves.
  assert.match($("#replay").className || "", /\bis-folded\b/, "The band changes shape after the first step.");
  // One deadline on the page: the same 28 days from today as the recording asked, the one
  // Tally House is sent; the request shows folded from the first step.
  assert.equal($("#request-summary-due").textContent, `Due ${dayWords(REPLAYED.due)}`);
  assert.equal(App.page.shownDeadline(), REPLAYED.due);
  // The Edit form's date field and the words under it say the sheet's date, not the
  // recording's (final QA 12/23, M10). The board keeps the recording's own (below), also
  // when the visitor changes the field and puts that date back.
  const deadlineField = $("#deadline");
  assert.equal(deadlineField.value, REPLAYED.due);
  assert.equal($("#deadline-text").textContent, dayWords(REPLAYED.due));
  const another = after(REPLAYED.due, 9);
  deadlineField.value = another;
  App.page.onDeadlineChange();
  assert.equal(App.page.deadline, another);
  assert.equal($("#request-summary-due").textContent, `Due ${dayWords(another)}`);
  assert.equal($("#deadline-text").textContent, dayWords(another));
  deadlineField.value = REPLAYED.due;
  App.page.onDeadlineChange();
  assert.equal($("#request-summary-due").textContent, `Due ${dayWords(REPLAYED.due)}`);
  assert.equal($("#deadline-text").textContent, dayWords(REPLAYED.due));
  assert.equal(App.page.desk.getAttribute("data-started"), "");
  // AI model settings and "How your data moves" say no model runs, and never that the site
  // pays for one (QA D2, defect 2).
  assert.equal(inUse.hidden, true, "The runtime's In use line still shows during the recorded run.");
  assert.equal(run.settingsNoteNode.textContent, "In use: no AI model. This is the recorded run: no model runs now, and no key is used. To run the board live on your own AI, paste your API key below, then choose Save and start.");
  assert.equal($("#relay-note").textContent, "Recorded run: no AI model runs now, so nothing you do here goes to an AI provider or through Guild Street's relay. This page reads each asked member's site and, when you settle, sends the request to Tally House; What left this browser lists each request.");
  assert.equal($("#own-ai-note").textContent, "With your own AI account connected in AI model settings, the board runs live: your messages and the board's data go straight to your provider, on your key.");
  assert.equal($("#cap-note").textContent, "Your private budget cap never goes to an AI model. In this run it goes only to Tally House, in the settle request, when you settle terms.");
  for (const text of [run.settingsNoteNode.textContent, $("#relay-note").textContent, $("#own-ai-note").textContent, $("#cap-note").textContent, $("#model-in-use").textContent, $("#chat-off-text").textContent]) {
    assert.ok(!/paid for|pays for|no key needed/.test(text), `A recorded-run line says the site pays for a model: ${text}`);
  }
  assert.equal(input.disabled, true, "The chat input is still on.");
  assert.equal(send.disabled, true, "Send is still on.");
  assert.equal(input.getAttribute("placeholder"), "Chat is off");
  assert.equal($("#chat-off").hidden, false);
  // The guildmaster's column is one line during the run (skin.css, .assistant.is-recorded).
  assert.equal($("#chat-off-text").textContent, "Chat is off in this run.");
  assert.match($("#assistant").className, /\bis-recorded\b/);
  assert.equal($("#model-in-use").textContent, "Recorded run: no AI model runs now. An AI model wrote the replayed words when it was recorded.");
  assert.equal($("#model-note").hidden, true);
  assert.equal(App.page.modelInUse, null);
  assert.equal(App.page.request, RECORDING.request);
  assert.equal(App.page.deadline, RECORDED.due);
  assert.equal(App.today().date, RECORDED.day);
  assert.equal(App.now().toISOString(), new Date(TODAY).toISOString(), "The recorded day moved the page's clock.");
  assert.deepEqual(run.nextStep(), {id: "split", label: "Replay the packages the AI made from this request"});
  assert.equal($("#replay-next-what").textContent, "Replay the packages the AI made from this request.");
  assert.equal($("#replay-next").textContent, "Next step");
  // With no packages yet, Scope's line names what brings them, not the assistant, which is off.
  assert.equal($("#packages-empty").textContent, "No work packages yet.");
  // The band says that this is a recorded run, once and whole; beside it nothing repeats it.
  assert.match(PAGE_HTML, /id="replay-title"[^>]*>Recorded run</);
  assert.match($("#replay-what").textContent, /^The AI's words were recorded on /);
  for (const id of ["#chat-off-text", "#packages-empty", "#replay-next-what", "#activity-facts"]) {
    assert.ok([$(id), ...$(id).children].every((node) => !/record/i.test(node.textContent)), id);
  }
  // The folded banner keeps one height (v3b): the next step's words fit beside its button, whole
  // (board-world.css); only a long refusal makes it taller (.is-long).
  assert.equal($("#replay-next-what").getAttribute("title"), "Replay the packages the AI made from this request.");
  assert.doesNotMatch($("#replay-next-what").className || "", /\bis-long\b/);

  // A request edited on the board stops the replay: the recorded packages are never put
  // under it, and the board's own Ask replays nothing (QA D2, defect 3).
  App.page.requestField.value = "A logo for my bakery, in two weeks.";
  App.page.onRequestChange();
  assert.equal(App.page.request, "A logo for my bakery, in two weeks.");
  assert.equal(run.nextStep().id, "other-request");
  run.render();
  assert.equal($("#replay-next").textContent, "Put back the recorded request");
  assert.equal($("#replay-next-what").textContent, "The replay stopped: the request on the board is not the recorded one, and the recording has the AI's words for the recorded request only. Put back the recorded request to go on, or use your own AI to run yours live.");
  assert.equal($("#replay-next-what").getAttribute("title"), $("#replay-next-what").textContent);
  assert.match($("#replay-next-what").className, /\bis-long\b/, "A long refusal must wrap, not end in an ellipsis.");
  assert.equal($("#packages-empty").textContent, "No work packages yet. Add one below.");
  assert.equal($("#replay-own-ai").hidden, false);
  const refused = run.calls.answerFor({handle: "mina", requestText: RECORDING.members[0].sentence});
  assert.equal(refused.ok, false, "An answer was replayed under another request.");
  assert.equal(refused.problem, "The request on the board is not the recorded one, so no recorded answer is replayed. Put back the recorded request, or use your own AI to ask them live.");
  assert.equal(run.next().id, "other-request");
  assert.equal(App.page.packages.length, 0, "The recorded packages went under the edited request.");
  assert.equal(App.page.request, RECORDING.request);
  assert.equal(run.nextStep().id, "split");
  assert.equal($("#replay-next").textContent, "Next step");

  // The splitter's packages, through the board's own check.
  // "How it was recorded" opens over the step's tabs and heading, so it folds when the visitor
  // goes on: by Next step here, and by the board's own steps below.
  const how = $("#replay-how");
  how.open = true;
  assert.equal(run.next().id, "split");
  assert.equal(how.open, false, "How it was recorded stays open over the next step.");
  assert.deepEqual(App.page.packages, RECORDING.scope.packages);
  // The band keeps its one shape.
  assert.match($("#replay").className, /\bis-folded\b/);
  assert.equal(run.next().id, "find");
  assert.equal(App.page.currentStep(), "members");
  how.open = true;
  run.render();
  assert.equal(how.open, true, "It folds only when the step changes: the visitor may be reading it.");
  App.page.goToStep("scope");
  assert.equal(how.open, false, "How it was recorded stays open after a step of the board's own.");
  App.page.goToStep("members");
  // Finding members ticks the default set (App.defaultTicks), which is the recording's:
  // the tick step is done, and Next step goes straight to replaying the answers (B2).
  assert.equal(run.nextStep().id, "ask");
  assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages]), RECORDING.members.map((member) => [member.handle, member.packages]));
  // Edited once the packages are on the board: the replay stops and says the packages there
  // were replayed for the recorded request.
  App.page.requestField.value = "A logo for my bakery, in two weeks.";
  App.page.onRequestChange();
  assert.equal(run.nextStep().id, "other-request");
  assert.match(run.nextStep().label, /The packages and answers on the board were replayed for the recorded request\./);
  assert.equal(run.next().id, "other-request");
  assert.equal(App.page.request, RECORDING.request);
  assert.equal(run.nextStep().id, "ask");
  // The board writes the recorded sentences, byte for byte.
  assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.requestText]), RECORDING.members.map((member) => [member.handle, member.sentence]));
  assert.equal($("#ask-button").textContent, "Replay 3 recorded answers");
  assert.equal($("#ask-note").textContent, App.REPLAY_ASK_NOTE);
  // The label over each sentence says the day it was sent, which its due date counts from: the
  // request on the board counts from today (pre-deploy QA 12/24, item 9). The sentences are
  // untouched, and nothing says that one the visitor's change made was sent.
  const labels = () => texts($("#ask-list")).filter((text) => /sent|recording/i.test(text));
  assert.deepEqual(labels(), RECORDING.members.map(() => `Was sent on ${dayWords(RECORDED.day)}:`));
  assert.ok(texts($("#ask-list")).some((text) => text.includes(`due ${RECORDED.due}`)));
  assert.equal(App.askLabel("Can you take a logo?", App.page.replay), "Not in the recording:");
  assert.equal(App.askLabel("Can you take a logo?", null), "Will be sent:");

  // Replay: each answer is the recording's, checked against the site read now.
  assert.equal(run.next().id, "ask");
  await App.page.finished;
  const round = App.page.round;
  for (const member of RECORDING.members) {
    const kept = round.memberOf(member.handle);
    assert.equal(kept.fullText, member.answer, `${member.handle}'s replayed answer is not the recording's, byte for byte.`);
    assert.equal(kept.status, "stands", `${member.handle}: ${kept.problem} ${JSON.stringify(kept.mismatches)}`);
    assert.deepEqual(kept.replayed, {recordedOn: RECORDED.day, replyProtocol: MemberRound.REPLY_PROTOCOL});
    const [since] = SINCE.filter((entry) => entry.handle === member.handle);
    assert.deepEqual(kept.siteCheck, {state: "matched", detail: "", ...(since ? {added: since.added} : {})});
  }
  assert.deepEqual(round.members.map((member) => [member.handle, member.takes, member.declines]), [["mina", ["design"], []], ["tomas", ["frontend"], []], ["aiko", ["copy"], ["translation"]]]);
  // What happened now is the answers' line; that they are replayed is the band's (12/24).
  assert.equal($("#answers-status").textContent, `3 of 3 answered, each checked against its own site now.${said("mina", "tomas", "aiko")}`);
  const cards = $("#answer-list").children;
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.ok(!texts(card).some((text) => text.startsWith("Recorded ")), "A replayed card still has its own recorded note.");
    assert.ok(!texts(card).some((text) => /refuses it by their rule/.test(text)), "A card gives the refusal to the site's word list.");
  }
  // Aiko's agent judged her rule itself, and her card says so, as in a live run.
  const decided = cards.map((card) => texts(card).filter((text) => /^Decided by/.test(text)));
  assert.deepEqual(decided, [[], [], ["Decided by Aiko's agent. The rule is on Aiko's site, checked by code."]]);
  // Every live read went to a member's site; nothing was sent to an agent.
  assert.ok(live.sent.length >= 6);
  assert.ok(live.sent.every((entry) => entry.kind === "read"));
  assert.ok(live.sent.every((entry) => !("deadline" in JSON.parse(entry.text)) && !("notBefore" in JSON.parse(entry.text))), "A live read carried the recording's dates.");

  // The team, the terms and Tally House, live.
  assert.equal(run.next().id, "teams");
  assert.equal(run.next().id, "choose");
  const chosen = App.page.getState().round.teams.options.find((option) => option.id === App.page.round.chosen);
  assert.equal(chosen.price, "$4,140");
  assert.deepEqual(chosen.work.map((entry) => [entry.kind, entry.handle]), [["design", "mina"], ["frontend", "tomas"], ["copy", "aiko"]]);
  assert.equal(App.page.currentStep(), "settle");
  assert.equal(run.nextStep().id, "terms");
  assert.equal(run.next().id, "terms");
  assert.equal($("#settle-cap").value, "3,800");
  assert.equal($("#settle-upfront").value, "50");
  assert.equal($("#settle-extra-days").value, "0");
  assert.equal($("#settle-without").checked, true);
  assert.equal($("#settle-button").disabled, false, $("#settle-needs").textContent);
  const sent = SettleStep.step.shown.body;
  assert.equal(sent.deadline, REPLAYED.due, "The arbiter is not asked for four weeks from today.");
  const deadlineLine = $("#settle-sends").children.find((item) => item.children[0].textContent === "Deadline:");
  assert.equal(deadlineLine.children[1], `${dayWords(REPLAYED.due)}: 28 days from today`);
  // The one deadline: what is sent is what the board showed.
  assert.equal($("#request-summary-due").textContent, `Due ${Figures.dayText(sent.deadline)}`);
  // Mina's rule on payment is in the recorded read of her site, so the terms say it and carry it, with
  // no new recording.
  const pays = "I start after 50% is paid upfront.";
  assert.equal($("#settle-conditions").hidden, false);
  assert.deepEqual(texts($("#settle-conditions")), [`Mina Park's condition: “${pays}”`]);
  assert.deepEqual(sent.scope.map((item) => item.conditions), [[pays], undefined, undefined, undefined]);
  assert.equal(run.nextStep().id, "settle");
  // The recorded terms keep a note: the recorded visitor's inputs, which can be changed
  // (QA D2, defect 9).
  assert.equal($("#settle-recorded-terms").hidden, false);
  assert.equal($("#settle-recorded-terms").textContent, "The recorded client's own terms. You can change them.");

  // Tally House cannot be reached: Next step says Settle did not go through, and never fills
  // the terms in again over the visitor's (QA D2, defect 7).
  const before = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  try {
    assert.equal(run.next().id, "settle");
    await SettleStep.step.finished;
  } finally {
    globalThis.fetch = before;
  }
  assert.match($("#settle-message").textContent, /^Could not reach the arbiter at /);
  assert.equal(App.page.currentStep(), "settle");
  assert.deepEqual(run.nextStep(), {id: "settle", label: "Settle did not go through: the reason is under Settle terms. Try Tally House again, live"});
  run.render();
  assert.equal($("#replay-next-what").textContent, "Settle did not go through: the reason is under Settle terms. Try Tally House again, live.");
  RecordedRun.fill("#settle-cap", "4000", ["input", "change"]);
  assert.notEqual(run.nextStep().id, "terms", "Next step would fill the recorded terms over the visitor's.");
  run.render();
  assert.equal($("#settle-cap").value.replace(/[^0-9]/g, ""), "4000", "The visitor's cap was overwritten.");
  assert.equal($("#settle-recorded-terms").textContent, "You changed the terms filled in from the recording (a $3,800 cap and up to 50% upfront): these are yours now.");
  // Settle is off: Next step says why, in the settle step's own words, and does nothing.
  RecordedRun.tick("#settle-without", false);
  const off = run.nextStep();
  assert.equal(off.id, "blocked");
  assert.match(off.label, /^Settle terms is off for now\. Tick the box to settle without Privacy notice in Japanese\./);
  run.render();
  assert.equal($("#replay-next").getAttribute("aria-disabled"), "true");
  assert.equal(run.next().id, "blocked");
  assert.equal($("#settle-cap").value.replace(/[^0-9]/g, ""), "4000");
  RecordedRun.tick("#settle-without", true);
  RecordedRun.fill("#settle-cap", "3800", ["input", "change"]);
  run.render();
  assert.equal($("#settle-recorded-terms").textContent, "The recorded client's own terms. You can change them.");
  assert.equal(run.nextStep().id, "settle");
  const arbiter = await serveArbiter();
  try {
    assert.equal(run.next().id, "settle");
    await SettleStep.step.finished;
  } finally {
    arbiter.restore();
  }
  assert.equal(arbiter.calls.filter((call) => call.url.endsWith("/settle")).length, 1);
  const answer = SettleStep.step.answer;
  assert.equal(answer.answer.ok, true, answer.answer.message);
  assert.equal(answer.check.ok, true);
  const receipt = answer.answer.signed.receipt;
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.request.deadline, REPLAYED.due);
  assert.equal(receipt.publicTotal.display, "$4,140");
  assert.equal(receipt.total.display, "$3,726");
  assert.equal(receipt.discount.pct, 10);
  assert.deepEqual(receipt.members.map((member) => member.packages.map((item) => item.conditions)), [[[pays]], [undefined], [undefined]]);
  assert.ok(texts($("#settle-result-body")).includes(`Mina Park, for ${chosen.work[0].package}: “${pays}”`), texts($("#settle-result-body")).join("\n"));
  // The one term that changed is one this request allowed, and the sheet says so ("Changed:
  // 50% of each member's amount..." did not say who changed it, or from what).
  assert.deepEqual([receipt.terms.upfront.changed, receipt.terms.upfront.pct, answer.body.mandate.canGive.upfrontUpToPct], [true, 50, 50]);
  assert.ok(texts($("#settle-result-body")).includes("You allowed this: 50% of each member's amount is paid before work starts."), texts($("#settle-result-body")).join("\n"));
  // The sheet's dates differ from the team's, always, in a recorded run: the band says why at
  // every step, and the sheet does not say it again (12/24).
  assert.ok(SettleStep.step.answer.differences.length > 0);
  assert.ok(!texts($("#settle-result-body")).some((text) => /count from the|differ from this option/.test(text)));
  assert.equal(App.page.currentStep(), "agreement");
  assert.equal(run.nextStep().id, "done");
  // The page shows the banner again when the board's step changes (js/front-door.js watches
  // data-step); the stand-in page has no observer, so the test does it.
  run.render();
  assert.equal($("#replay-next").hidden, true);
  // One sentence says what was recorded and what was not, and no other line stands beside it; its
  // second half is what this sheet is.
  const band = (outcome) => {
    App.page.setAgreementShown(true, outcome);
    run.render();
    assert.equal($("#replay-next-what").textContent, "");
    assert.equal($("#result-recorded").textContent, $("#replay-what").textContent);
    return $("#replay-what").textContent;
  };
  const recorded = `The AI's words were recorded on ${dayWords(RECORDED.day)};`;
  assert.equal(band("no-deal"), `${recorded} member sites and Tally House answered live, just now.`);
  assert.equal(band("unverified"), `${recorded} this sheet is not verified as from Tally House.`);
  assert.equal(band("other-request"), `${recorded} Tally House signed this sheet for another request.`);
  assert.equal(band("deal"), `${recorded} member sites and Tally House answered live, just now.`);
  // The run is over: on a phone the bar leaves the window's foot (skin.css, #replay.is-done).
  assert.match($("#replay").className, /\bis-done\b/);

  // What left this browser: the live reads and the arbiter's requests in the table; what was
  // replayed, apart, word for word.
  SettleStep.step.render();
  assert.equal($("#activity-replayed").hidden, false);
  const replayed = $("#replayed-list").children;
  assert.equal(replayed.length, 5);
  const entries = replayed.map((item) => ({what: item.children[0].textContent, text: item.children[1].textContent}));
  assert.match(entries[0].what, /Replayed: the request and its deadline, as the desk recorded them$/);
  assert.match(entries[1].what, /Replayed: the 4 work packages the AI made from this request$/);
  assert.equal(entries[1].text, JSON.stringify(RECORDING.scope.packages, null, 2));
  for (const [index, member] of RECORDING.members.entries()) {
    const name = Directory.MEMBERS.find((entry) => entry.handle === member.handle).name;
    assert.match(entries[index + 2].what, new RegExp(`Replayed: ${name}'s agent's answer to “`));
    assert.equal(entries[index + 2].text, member.answer, "The record shows a replayed answer other than the recording's.");
  }
  const facts = $("#activity-facts").children.map((item) => item.textContent);
  assert.ok(facts.includes("0 sentences to members' agents"));
  assert.ok(facts.includes("5 items replayed, not sent"));
  assert.ok(!facts.some((fact) => fact.startsWith("Model:")), "The record names a model as in use.");
  assert.equal($("#replayed-note").textContent, "No AI model was called on this visit; these came from the run under How it was recorded, at the top of the board. Everything in the table below was live: this page's reads of each member's site and its requests to Tally House.");
}

/**
 * A member's site that changed since the recording leaves the recorded answer unchecked, and
 * says what changed; the others still stand.
 */
async function testChangedSite() {
  const live = new LiveSites(NOW, {mina: {rate: {amount: 80, currency: "USD", per: "hour"}}});
  const calls = new RecordedCalls(RECORDING, live);
  const round = new MemberRound({
    id: 9,
    scope: "{}",
    packages: RECORDING.scope.packages,
    deadline: RECORDING.deadline.date,
    today: RECORDING.recordedOn,
    members: RECORDING.members.map((member) => ({...Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === member.handle)), packages: member.packages, requestText: member.sentence})),
  });
  await round.run(calls, () => {});
  const mina = round.memberOf("mina");
  assert.equal(mina.status, "unchecked");
  // Their site was read and differs: the card names what differs, with the figures, and
  // never says their site could not be read.
  assert.equal(mina.problem, "Mina's site now gives a rate of $80 per hour; the recording's was $70 per hour.");
  assert.deepEqual(mina.siteCheck, {state: "changed", detail: "Mina's site now gives a rate of $80 per hour; the recording's was $70 per hour."});
  assert.equal(round.memberOf("tomas").status, "stands");
  assert.equal(round.memberOf("aiko").status, "stands");
  const state = round.state();
  const line = App.answersStatus(state);
  assert.equal(line, `3 of 3 answered. 2 checked against their own sites now and matched: ${nameOf("tomas")} and ${nameOf("aiko")}. 1 could not be checked: ${nameOf("mina")}'s site has changed since the recording.${said("tomas", "aiko")}`);
  const card = texts(App.answerCard(state.answers.find((answer) => answer.handle === "mina")));
  assert.ok(card.includes("Not checked: their site has changed since the recording"));
  assert.ok(card.includes("Mina's site now gives a rate of $80 per hour; the recording's was $70 per hour."));
  assert.ok(!card.some((text) => text.includes("could not be read")), "A site that was read is said to be unreadable.");
  assert.ok(!card.some((text) => text.includes("Checked against their site now")), "A card says it was checked and not checked.");
  // The recorded note is in the answers' line only (B5).
  for (const handle of ["mina", "tomas", "aiko"]) {
    const each = texts(App.answerCard(state.answers.find((answer) => answer.handle === handle)));
    assert.ok(!each.some((text) => text.startsWith("Recorded ")), `${handle}'s card has its own recorded note.`);
  }
  // A quote that changed names its figures too.
  const quoted = RECORDING.siteReads.find((read) => read.handle === "mina" && read.name === "quote_work").result;
  assert.equal(RecordedCalls.changeText("Mina", "quote_work", ["price"], quoted, {...quoted, basePrice: 1500}), "Mina's site now quotes $1,500 for Brand and web design; the recording's quote was $1,400.");
  // A rule only added since is no change to a recorded answer, which stands under the rules of
  // its day; one taken away or reworded is, and so is a new one that rules out the very work.
  const profile = RECORDING.siteReads.find((read) => read.handle === "aiko" && read.name === "get_profile").result;
  const rules = (list) => RecordedCalls.changes("get_profile", profile, {...profile, workingRules: list});
  const NEWER = "I answer mail on Fridays only.";
  assert.deepEqual(rules([NEWER, ...profile.workingRules]), []);
  assert.deepEqual(rules(profile.workingRules.slice(1)), ["working rules"]);
  assert.deepEqual(rules(["I translate anything.", ...profile.workingRules.slice(1)]), ["working rules"]);
  const {MEMBER} = await memberSite("aiko");
  // The answers' line says which rule is newer, so nobody takes the answer for one given under it.
  const newer = await recordedRound(new LiveSites(NOW, {aiko: {workingRules: [NEWER, ...profile.workingRules]}}));
  assert.equal(newer.memberOf("aiko").status, "stands", newer.memberOf("aiko").problem);
  assert.deepEqual(newer.memberOf("aiko").siteCheck, {state: "matched", detail: "", added: [NEWER]});
  assert.equal(App.answersStatus(newer.state()), `3 of 3 answered, each checked against its own site now.${said("mina", "tomas")} Since the recording, Aiko Tanaka's site added “${NEWER}”`);
  const strict = {...MEMBER, workingRules: [...MEMBER.workingRules, "No landing pages."], labelRules: [...MEMBER.labelRules, {rule: "No landing pages.", kinds: ["copy"], words: ["landing page"]}]};
  const refused = await recordedRound(new LiveSites(NOW, {aiko: strict}));
  assert.equal(refused.memberOf("aiko").status, "unchecked");
  assert.equal(refused.memberOf("aiko").problem, "Aiko's site now gives other quote for Japanese copywriting than the recording's.");
  assert.equal(RecordedCalls.changeText("Mina", "get_profile", ["working rules"], {}, {}), "Mina's site now gives other working rules than the recording's.");
  // Only what does not depend on the day is compared.
  const recorded = RECORDING.siteReads.find((read) => read.handle === "mina" && read.name === "quote_work").result;
  assert.deepEqual(RecordedCalls.changes("quote_work", recorded, {...recorded, start: {date: REPLAYED.day}, earliestFinish: {date: after(REPLAYED.day, 6)}, today: {date: REPLAYED.day}}), []);
  assert.deepEqual(RecordedCalls.changes("quote_work", recorded, {...recorded, basePrice: 1500}), ["price"]);
  assert.deepEqual(RecordedCalls.changes("quote_work", recorded, {...recorded, hours: 24}), ["hours"]);
  assert.deepEqual(RecordedCalls.plainArgs("quote_work", {packageId: "design", size: "standard", label: "x", deadline: "2027-01-07", notBefore: "2026-12-17"}), {packageId: "design", size: "standard", label: "x"});
}

/**
 * The scene's recording was made under the current reply protocol (docs/08 section 3), in which the
 * agent judges the working rules itself, so its card says who decided. The same recording marked as
 * made under an earlier version, or under none, shows the site's refusal as such a run had it and
 * never says who decided.
 */
async function testWhoDecidedNeedsTheCurrentProtocol() {
  assert.equal(RECORDING.replyProtocol, MemberRound.REPLY_PROTOCOL, "The recording is from an earlier protocol: make it again (recordings/record-run.mjs).");
  const aikoCard = async (recording) => {
    const answer = recording.members.find((member) => member.handle === "aiko");
    const facts = Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === "aiko"));
    const round = new MemberRound({
      id: 1, scope: "", packages: recording.scope.packages, deadline: recording.deadline.date, today: recording.recordedOn,
      members: [{...facts, packages: answer.packages, requestText: answer.sentence}],
    });
    await round.run(new RecordedCalls(recording, new LiveSites(NOW)), () => {});
    const state = round.answerState(round.memberOf("aiko"));
    assert.equal(state.status, "stands", state.problem);
    return {decline: state.declines[0], words: texts(App.answerCard(state))};
  };
  const RULE = "I don't translate legal or medical text.";
  const {replyProtocol, ...before} = RECORDING;
  for (const recording of [before, {...RECORDING, replyProtocol: 2}, {...RECORDING, replyProtocol: 1}]) {
    const old = await aikoCard(recording);
    assert.deepEqual(old.decline, {kind: "translation", label: "Privacy notice in Japanese", siteRule: RULE});
    assert.ok(old.words.includes(`Their site refuses it by their rule: “${RULE}”`));
    assert.ok(!old.words.some((text) => /decided|took it;/i.test(text)), JSON.stringify(old.words));
  }
  const current = await aikoCard(RECORDING);
  assert.equal(current.decline.decidedBy, "agent");
  assert.ok(current.words.includes("Decided by Aiko's agent. The rule is on Aiko's site, checked by code."));
}

/**
 * A sentence the recording has no answer to is answered by nobody: the card says so, and
 * does not offer to ask again.
 */
async function testNotInTheRecording() {
  const calls = new RecordedCalls(RECORDING, null);
  const [outcome] = await Promise.all(calls.ask([{handle: "jp", networkUrl: "http://[::1]:8085/jp_agent", requestText: RECORDING.members[1].sentence}]));
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.replayed, {recordedOn: RECORDED.day, missing: true});
  const reworded = await calls.ask([{handle: "mina", networkUrl: "http://localhost:8081/mina_agent", requestText: RECORDING.members[0].sentence.replace(RECORDED.due, after(RECORDED.due, 1))}])[0];
  assert.equal(reworded.ok, false, "An answer was replayed to a sentence the recording does not have.");
  const card = App.answerCard({handle: "jp", name: "JP", siteAddress: "[::1]:8085", status: "no_answer", verdict: "No answer", problem: outcome.problem, replayed: outcome.replayed});
  const words = texts(card);
  assert.ok(words.includes("This recording has no answer from their agent to this sentence, so nothing is replayed for them. Use your own AI to ask them live."));
  assert.ok(!words.includes(App.TRY_AGAIN));
  assert.ok(!words.some((text) => text.startsWith("Recorded ")));
  // Without the live connector the site cannot be read now, and no recorded read is used.
  const read = await calls.read({handle: "mina", networkUrl: "http://localhost:8081/mina_agent"}, "get_profile", {});
  assert.equal(read.ok, false);
}

/**
 * A member's name in the directory.
 *
 * :param handle: The member.
 * :return: The name.
 */
function nameOf(handle) {
  return Directory.MEMBERS.find((entry) => entry.handle === handle).name;
}

/**
 * A recorded round whose members' sites are read by the given live connector.
 *
 * :param live: The live connector's stand-in.
 * :return: A promise of the round, once done.
 */
async function recordedRound(live) {
  const calls = new RecordedCalls(RECORDING, live);
  const round = new MemberRound({
    id: 11,
    scope: "{}",
    packages: RECORDING.scope.packages,
    deadline: RECORDING.deadline.date,
    today: RECORDING.recordedOn,
    members: RECORDING.members.map((member) => ({...Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === member.handle)), packages: member.packages, requestText: member.sentence})),
  });
  await round.run(calls, () => {});
  return round;
}

/**
 * A member's site that is down: the answers' line counts the others as checked and matched
 * and says this one could not be read; its card says "Not checked" and never "Checked
 * against their site now" (QA D2, defect 1).
 */
async function testSiteDown() {
  const round = await recordedRound(new LiveSites(NOW, {}, ["tomas"]));
  const tomas = round.memberOf("tomas");
  assert.equal(tomas.status, "unchecked");
  assert.deepEqual(tomas.siteCheck, {state: "unreachable", detail: ""});
  assert.equal(tomas.problem, "Could not read their site's profile: Failed to fetch");
  const state = round.state();
  const line = App.answersStatus(state);
  assert.equal(line, `3 of 3 answered. 2 checked against their own sites now and matched: ${nameOf("mina")} and ${nameOf("aiko")}. 1 could not be checked: ${nameOf("tomas")}'s site could not be read now.${said("mina", "aiko")}`);
  assert.ok(!line.includes("each checked against"));
  const card = texts(App.answerCard(state.answers.find((answer) => answer.handle === "tomas")));
  assert.ok(card.includes("Not checked: their site could not be read"));
  assert.ok(card.includes(App.NOT_CHECKED));
  assert.ok(!card.some((text) => text.includes("Checked against their site now")), "A card says it was checked and not checked.");
  assert.ok(!card.some((text) => text.includes("this page could not read their site now")), "The reason repeats itself.");
  // Every site down: nothing is said to be checked.
  const none = await recordedRound(new LiveSites(NOW, {}, ["mina", "tomas", "aiko"]));
  const all = App.answersStatus(none.state());
  assert.equal(all, `3 of 3 answered. 3 could not be checked: ${nameOf("mina")}'s site could not be read now; ${nameOf("tomas")}'s site could not be read now; ${nameOf("aiko")}'s site could not be read now.`);
  // Every site matched: the one line that says so.
  const fine = await recordedRound(new LiveSites(NOW));
  assert.equal(App.answersStatus(fine.state()), `3 of 3 answered, each checked against its own site now.${said("mina", "tomas", "aiko")}`);
}

/**
 * Three lines nobody can read, live and replayed. An agent may write its member's own name for a
 * package ("brand and web design"), which only the member's profile explains: so with the profile
 * unread the answer is "Not checked: their site could not be read", with the profile's problem,
 * and only an answer whose profile was read is "Unclear answer". Both cards keep what the agent
 * wrote, and neither takes part in a team.
 */
async function testUnreadLinesNeedTheProfile() {
  const OWN_NAME = "TAKES: brand and web design\nDECLINES: none\nCONDITIONS: none";
  const NOBODYS_NAME = "TAKES: gardening\nDECLINES: none\nCONDITIONS: none";
  const mina = RECORDING.members.find((member) => member.handle === "mina");
  const item = {id: 12, scope: "{}", packages: RECORDING.scope.packages, deadline: RECORDING.deadline.date, today: RECORDING.recordedOn};
  const facts = {...Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === "mina")), packages: mina.packages, requestText: mina.sentence};
  const live = async (answer, sites) => {
    const round = new MemberRound({...item, members: [{...facts}]});
    await round.run({
      ask: (list) => {
        sites.approveReads(list);
        return list.map(() => Promise.resolve({ok: true, text: answer}));
      },
      read: (member, name, args) => sites.read(member, name, args),
    }, () => {});
    return round;
  };
  const replayed = async (answer, sites) => {
    const recording = {...RECORDING, members: RECORDING.members.map((member) => (member.handle === "mina" ? {...member, answer: answer} : member))};
    const round = new MemberRound({...item, members: [{...facts}]});
    await round.run(new RecordedCalls(recording, sites), () => {});
    return round;
  };
  // A live round is on the day the recording was made; a replay is on a later one.
  for (const [how, run, now] of [["live", live, Date.parse(RECORDING.source.startedAt)], ["replayed", replayed, NOW]]) {
    // Her own name for her work, with her profile read: a clear answer.
    const read = (await run(OWN_NAME, new LiveSites(now))).memberOf("mina");
    assert.equal(read.status, "stands", `${how}: ${read.problem}`);
    assert.deepEqual(read.takes, ["design"]);
    // The same words with her site down: what was not read is her site, not her answer.
    for (const answer of [OWN_NAME, NOBODYS_NAME]) {
      const round = await run(answer, new LiveSites(now, {}, ["mina"]));
      const [state] = round.state().answers;
      assert.equal(state.status, "unchecked", `${how}: ${answer}`);
      assert.equal(state.verdict, "Not checked: their site could not be read");
      assert.equal(state.problem, "Could not read their site's profile: Failed to fetch");
      const card = texts(App.answerCard(state));
      assert.ok(card.includes("Not checked: their site could not be read"), how);
      assert.ok(card.some((text, at) => text.startsWith("TAKES: ") && card[at - 1] === "Their agent wrote: "), `${how}: the card lost what the agent wrote: ${JSON.stringify(card)}`);
      assert.ok(!card.includes("Unclear answer"), how);
      assert.deepEqual(round.state().teams.options, []);
    }
    // A name nobody can explain, with her profile read: unclear, as before.
    const round = await run(NOBODYS_NAME, new LiveSites(now));
    const [state] = round.state().answers;
    assert.equal(state.status, "unclear", how);
    assert.equal(state.verdict, "Unclear answer");
    assert.match(state.problem, /gardening/);
    const card = texts(App.answerCard(state));
    assert.ok(card.includes("Unclear answer"), how);
    assert.ok(card.some((text, at) => text.startsWith("TAKES: gardening") && card[at - 1] === "Their agent wrote: "), how);
    assert.deepEqual(round.state().teams.options, []);
  }
  // Replayed, with her site changed since: the card says what changed, not that she was unclear.
  const changed = await replayed(OWN_NAME, new LiveSites(NOW, {mina: {rate: {amount: 80, currency: "USD", per: "hour"}}}));
  const [state] = changed.state().answers;
  assert.equal(state.status, "unchecked");
  assert.equal(state.verdict, "Not checked: their site has changed since the recording");
  assert.equal(state.problem, "Mina's site now gives a rate of $80 per hour; the recording's was $70 per hour.");
}

/**
 * The text of a notice as a copy of the page gives it.
 *
 * :param node: The element.
 * :return: Its words.
 */
function plain(node) {
  if (!(node instanceof StubElement)) {
    return String(node);
  }
  return node.textContent + node.children.map((child) => plain(child)).join("");
}

/**
 * Guild Street's relay refuses a model call after its /models read took the run: the page
 * says so once, on the board (no second notice by the chat), with which limit and when to
 * try again from the relay's Retry-After, and offers the recorded run, in a new tab, so the
 * visitor's board stays (QA D2, defect 4; v3, B8).
 */
function testRelayRefusalOffersTheRecordedRun() {
  const $ = (selector) => document.querySelector(selector);
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(page.includes(`<p id="relay-down" class="relay-down" role="status" aria-live="polite" hidden>Can't reach the AI now. <a id="relay-down-link" class="relay-down-link" href="?recorded#board" target="_blank" rel="noopener">See the recorded run instead</a>. It opens in a new tab; your board here stays as it is.</p>`), "#relay-down is not on the page.");
  assert.ok(!page.includes("relay-down-chat"), "The chat still has a second notice.");
  assert.equal($("#relay-down").hidden, true);
  const link = () => $("#relay-down").children.find((child) => child instanceof StubElement && child.tag === "a");
  // None of the relay's limits (or a relay that says nothing): it cannot be reached, and no time.
  RecordedRun.offerSwitch("http://127.0.0.1:8080/#board");
  assert.equal($("#relay-down").hidden, false);
  assert.equal(plain($("#relay-down")), "Can't reach the AI now. See the recorded run in a new tab, or use your own AI.");
  assert.equal(link().getAttribute("href"), "http://127.0.0.1:8080/?recorded#board");
  assert.equal(link().getAttribute("target"), "_blank");
  // The burst limit, named by the relay's header: the time from Retry-After, in the visitor's
  // own time, and how many minutes; then the recorded run and "use your own AI".
  const now = new Date(2026, 11, 15, 5, 9, 10).getTime();
  let opened = 0;
  RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", {relayLimit: "burst", retryAfter: "350", error: RELAY_MESSAGES.burst}, {now: now, onOwnAi: () => { opened += 1; }});
  assert.equal(plain($("#relay-down")), "Too many requests from your network address. Try again at 5:15 AM, in about 6 minutes. Until then, see the recorded run in a new tab, or use your own AI.");
  assert.equal($("#relay-down").children[0].tag, "strong");
  assert.equal($("#relay-down").children[0].textContent, "Too many requests from your network address.");
  assert.equal(link().getAttribute("href"), "http://127.0.0.1:8080/?recorded#board");
  const own = $("#relay-down").children.find((child) => child instanceof StubElement && child.tag === "button");
  own.dispatch("click");
  assert.equal(opened, 1, "\"use your own AI\" does not open AI model settings.");
  // Under a minute: the time is the next whole minute (rounded up, so trying again then works),
  // and the wait says the same (v3b).
  RecordedRun.offerSwitch("http://x/", {relayLimit: "burst", retryAfter: "40"}, {now: now});
  assert.match(plain($("#relay-down")), /^Too many requests from your network address\. Try again at 5:10 AM, in about a minute\./);
  // The day's limits: when they reset, from Retry-After; tomorrow says so.
  RecordedRun.offerSwitch("http://x/", {relayLimit: "address-cap", retryAfter: String(4 * 3600)}, {now: now});
  assert.equal(plain($("#relay-down")), "Your network address has used today's free AI on Guild Street. It resets at 9:10 AM. Until then, see the recorded run in a new tab, or use your own AI.");
  RecordedRun.offerSwitch("http://x/", {relayLimit: "day", retryAfter: String(20 * 3600)}, {now: now});
  assert.equal(plain($("#relay-down")), "Your network address has used today's free AI on Guild Street. It resets at 1:10 AM tomorrow. Until then, see the recorded run in a new tab, or use your own AI.");
  RecordedRun.offerSwitch("http://x/", {relayLimit: "daily-cap", retryAfter: "3600"}, {now: now});
  assert.equal(plain($("#relay-down")), "Today's free AI on Guild Street is used up. It resets at 6:10 AM. Until then, see the recorded run in a new tab, or use your own AI.");
  RecordedRun.offerSwitch("http://x/", {relayLimit: "busy", retryAfter: "5"}, {now: now});
  assert.equal(plain($("#relay-down")), "Guild Street's free AI is busy. Try again in a few seconds, see the recorded run in a new tab, or use your own AI.");
  // Without the header, the relay's own sentence names the limit; with no Retry-After no
  // time is said.
  RecordedRun.offerSwitch("http://x/", {error: RELAY_MESSAGES.burst}, {now: now});
  assert.equal(plain($("#relay-down")), "Too many requests from your network address. Try again in a few minutes. Until then, see the recorded run in a new tab, or use your own AI.");
  for (const [limit, message] of [["burst", RELAY_MESSAGES.burst], ["day", RELAY_MESSAGES.day], ["address-cap", RELAY_MESSAGES.addressCap], ["daily-cap", RELAY_MESSAGES.dailyCap], ["busy", RELAY_MESSAGES.busy]]) {
    assert.equal(ModelAccess.relayLimit({error: message}), limit, message);
    assert.equal(ModelAccess.relayLimit({relayLimit: limit}), limit);
  }
  // The header's values are the relay's own; a relay with no key is no limit.
  assert.deepEqual(Object.values(RELAY_LIMITS).filter((limit) => limit !== "not-configured").sort(), Object.keys(ModelAccess.RELAY_SENTENCES).sort());
  // A relay with no key and a provider's own failure are none of these: it cannot be reached.
  for (const detail of [{relayLimit: "not-configured", error: RELAY_MESSAGES.notConfigured, retryAfter: null}, {error: RELAY_MESSAGES.upstream("HTTP 500"), retryAfter: null}]) {
    RecordedRun.offerSwitch("http://x/", detail, {now: now});
    assert.equal(plain($("#relay-down")), "Can't reach the AI now. See the recorded run in a new tab, or use your own AI.");
  }
  // Every refusal has both ways on, and "use your own AI" does what it says in each (QA 12/23, F5:
  // "busy" and a relay with no key named no way to go on with the visitor's own).
  opened = 0;
  for (const limit of Object.values(RELAY_LIMITS)) {
    RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", {relayLimit: limit, retryAfter: null}, {now: now, onOwnAi: () => { opened += 1; }});
    assert.match(plain($("#relay-down")), /[Ss]ee the recorded run in a new tab, or use your own AI\.$/, limit);
    $("#relay-down").children.find((child) => child instanceof StubElement && child.tag === "button").dispatch("click");
  }
  assert.equal(opened, Object.values(RELAY_LIMITS).length);
}

/**
 * scene-one.json is the generator's own output from the kept run, byte for byte: nobody edited it
 * by hand, and the board's own code still reaches the run's outcome (makeRecording() refuses
 * otherwise). A run that breaks a rule, or whose words differ from the model's reply, is refused.
 */
async function testTheFileIsTheGenerators(context) {
  const kept = await keptRun(context);
  if (kept === null) {
    return;
  }
  const { KeptRuns, makeRecording } = await import("../recordings/make-recording.mjs");
  const made = await makeRecording();
  const file = await readFile(new URL("../recordings/scene-one.json", import.meta.url), "utf8");
  assert.equal(made.text, file, "scene-one.json is not what make-recording.mjs writes: run it again, never edit the file by hand.");
  const folder = await mkdtemp(join(tmpdir(), "guild-run-"));
  try {
    const refused = async (change) => {
      const run = JSON.parse(JSON.stringify(kept.run));
      change(run);
      const path = join(folder, "run.json");
      await writeFile(path, JSON.stringify(run));
      const runs = new KeptRuns(RECORDING.recordedOn, kept.runs);
      Object.defineProperty(runs, "keptFile", {value: pathToFileURL(path).href});
      return makeRecording(runs).then(() => "written", (error) => error.message);
    };
    const mina = (run) => run.members.find((member) => member.handle === "mina");
    assert.equal(await refused(() => {}), "written");
    assert.match(await refused((run) => { run.request = "A logo."; }), /is not the scene: its request is not the example's/);
    // A word tidied in an answer, a sentence the board would not write, a read the site did not give.
    assert.match(await refused((run) => { mina(run).answer = mina(run).answer.replace("DECLINES", "Declines"); }), /What Mina Park's agent wrote, on the page and on the wire: .* disagree/);
    // The same words with an accent lost are other words, on the page or on the wire.
    assert.match(await refused((run) => { const tomas = run.members.find((member) => member.handle === "tomas"); tomas.answer = tomas.answer.replace("Tomás", "Tomas"); }), /What Tomás Rivera's agent wrote, on the page and on the wire: .* disagree/);
    assert.match(await refused((run) => { mina(run).sentence += " Thanks."; }), /The sentence to Mina Park's agent: .* disagree/);
    assert.match(await refused((run) => { run.siteReads.find((read) => read.handle === "mina" && read.name === "quote_work").result.price = 1500; }), /The team options: .* disagree/);
    assert.match(await refused((run) => { mina(run).outcome.condition = "None."; }), /How the board reads Mina Park's answer: .* disagree/);
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
}

/**
 * A day's runs: the first that meets every rule is kept, one set aside says why, and the
 * recording's notes count them all and give each reason.
 */
async function testEveryRunIsCounted() {
  const { KeptRuns } = await import("../recordings/make-recording.mjs");
  const runs = await KeptRuns.open("2000-01-01");
  assert.throws(() => runs.setAside("a reason"), /none to set aside/);
  const run = (number) => ({run: number, startedAt: `2000-01-01T0${number}:00:00.000Z`, address: "https://guildstreet.site/"});
  runs.add(run(1), ["Mina's agent says the text must come from the client: \"copy must come from you\""]);
  assert.equal(runs.list.kept, null);
  runs.add(run(2), []);
  assert.equal(runs.list.kept, 2);
  runs.setAside("made before the last deploy.");
  assert.equal(runs.list.kept, null);
  runs.add(run(3), []);
  const choice = runs.choice();
  assert.deepEqual([choice.made, choice.kept, runs.keptFile], [3, 3, "qa/recorded-run/2000-01-01/run-3.json"]);
  assert.deepEqual(choice.others.map((entry) => [entry.run, entry.why]), [
    [1, "Mina's agent says the text must come from the client: \"copy must come from you\"."],
    [2, "It meets every rule, and was set aside: made before the last deploy."],
  ]);
  for (const rule of Scene.RULES) {
    assert.ok(choice.why.includes(rule));
  }
}

test("the recording has its date, model, source, request, packages, answers and site reads", testRecordingShape);
test("the recording's words, reads and terms equal the one kept real run, byte for byte", testWordsEqualTheKeptRun);
test("a run that breaks a rule of the scene is never kept, and says which", testTheRulesAreHeld);
test("every run made for the recording is counted, with why it was not kept", testEveryRunIsCounted);
test("the recording's site reads give the member sites' own figures at the run's moment", testSiteReadsAreTheSitesOwn);
test("a whole recorded run: replayed words, live checks, live Tally House, labels and no chat", testWholeRun);
test("the recording says Aiko's agent decided; one from before the agent judged the rules never says who did", testWhoDecidedNeedsTheCurrentProtocol);
test("a site that changed since the recording leaves its answer unchecked, saying what changed", testChangedSite);
test("a sentence the recording has no answer to is answered by nobody", testNotInTheRecording);
test("a member's site that is down: the answers' line and its card never claim a check", testSiteDown);
test("three lines nobody can read are unclear only once the member's profile was read, live and replayed", testUnreadLinesNeedTheProfile);
test("a reply the browser's tools read in the wrong encoding is read back to the very bytes, and no other text is touched", () => {
  const misread = (text) => new TextDecoder("windows-1252").decode(new TextEncoder().encode(text));
  for (const text of ["TAKES: frontend\nTomás doesn’t work weekends — “really”.", "日本語 €540 ✓", "plain words", ""]) {
    assert.equal(WireText.asSent(misread(text)), text);
    assert.equal(WireText.asSent(text), text, "A text read rightly was changed.");
  }
  assert.equal(misread("Tomás"), "TomÃ¡s");
});
test("the relay's refusal of a model call offers the recorded run in a new tab", testRelayRefusalOffersTheRecordedRun);
test("scene-one.json is the generator's output, and the generator refuses a run that was touched", testTheFileIsTheGenerators);
