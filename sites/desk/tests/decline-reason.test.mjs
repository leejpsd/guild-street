// A declined package has a reason, not a condition (docs/08, section 3).
// In two of three real runs of the example, Aiko's agent wrote why it declined the
// privacy notice on the CONDITIONS line: her card showed it as the decline's rule and again as a
// "Condition", and Teams counted "3 conditions". The answers below are the real model's, word for
// word (real_answers_1224.json). Code takes such a sentence off the conditions before the card,
// the teams and their count read them (MemberAnswer.declineParts(), MemberRound.splitReasons()),
// and never a condition of the work that was taken.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { RealRuns } from "./real_runs.mjs";
import { MemberAnswer } from "../js/member-answer.js";
import { MemberRound } from "../js/member-round.js";
import { MemberRules } from "../js/member-rules.js";

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const REAL = await json("./real_answers_1224.json");
const DATA = {};
for (const handle of ["mina", "tomas", "aiko"]) {
  DATA[handle] = await json(`../../../members/data/${handle}.json`);
}
const LEGAL = "I don't translate legal or medical text.";
const NOW = Date.parse(`${REAL.asked}T12:00:00Z`);
const COPY = {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null};
const NOTICE = {kind: "translation", size: "standard", label: "Privacy notice in Japanese", follows: null};

/**
 * Run a round on fixed answers, each checked against its member's own rules and data.
 *
 * :param packages: The board's packages.
 * :param members: {handle: {kinds, answer}}.
 * :param deadline: YYYY-MM-DD.
 * :return: The round's state().
 */
async function round(packages, members, deadline) {
  const run = new MemberRound({
    id: 1, scope: "", packages: packages, deadline: deadline, today: REAL.asked,
    members: Object.entries(members).map(([handle, member]) => ({handle: handle, name: DATA[handle].name, sample: true, siteAddress: `${handle}.test`, siteUrl: `http://${handle}.test/`, networkUrl: `http://${handle}.test/agent`, packages: member.kinds, requestText: "Can you take these?"})),
  });
  await run.run({
    ask: (list) => list.map((member) => Promise.resolve({ok: true, text: members[member.handle].answer})),
    read: async (member, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(DATA[member.handle], member.siteUrl, NOW) : MemberRules.quote(DATA[member.handle], args, NOW)))}),
  }, () => {});
  return run.state();
}

/**
 * One of the real runs, as the desk reads it now.
 *
 * :param id: "L1" to "L4".
 */
function replay(id) {
  const run = REAL.runs[id];
  const packages = run.packages.map((item) => ({follows: null, ...item}));
  const members = {};
  for (const [handle, member] of Object.entries(run.members)) {
    members[handle] = {kinds: [...member.asked.matchAll(/\b(?:small|standard|large) ([a-z]+)/g)].map((match) => match[1]), answer: member.answer};
  }
  return round(packages, members, /due (\d{4}-\d{2}-\d{2})/.exec(run.members.aiko.asked)[1]);
}

/**
 * Aiko alone, asked about the copy and the notice, with one CONDITIONS line.
 */
const aiko = async (conditions, more = "") => (await round([COPY, NOTICE], {aiko: {kinds: ["copy", "translation"], answer: `TAKES: copy\nDECLINES: translation\nCONDITIONS: ${conditions}${more && `\n${more}`}`}}, "2027-01-21")).answers[0];

const card = (answer) => DeskHarness.allTexts(App.answerCard(answer));

test("three real runs: the decline shows its rule once, and Teams counts two conditions, not three", async () => {
  for (const id of ["L1", "L2", "L3"]) {
    const state = await replay(id);
    const hers = state.answers.find((answer) => answer.name === "Aiko Tanaka");
    assert.equal(hers.status, "stands", id);
    assert.equal(hers.condition, null, `${id}: ${hers.condition}`);
    assert.deepEqual(hers.declines, [{kind: "translation", label: NOTICE.label, siteRule: LEGAL, decidedBy: "agent", rules: [LEGAL]}]);
    const texts = card(hers);
    assert.ok(!texts.some((text) => /^(?:Condition|Rule it quoted)/.test(text)), `${id}: ${texts.join("\n")}`);
    assert.equal(texts.filter((text) => text === `By Aiko's rule: “${LEGAL}”`).length, 1);
    // One team, and its count is the list under it: Mina's and Tomás's.
    const [option] = state.teams.options;
    assert.deepEqual(option.conditions.map((entry) => entry.member), ["Mina Park", "Tomás Rivera"], id);
    assert.deepEqual(option.notCovered.map((item) => item.kind), ["translation"]);
  }
});

test("nothing the agent wrote is lost: the reason is kept under \"All their agent wrote\"", async () => {
  const state = await replay("L2");
  const hers = state.answers.find((answer) => answer.name === "Aiko Tanaka");
  assert.match(hers.agentAside, /The privacy notice is declined because Aiko's rule says "I don't translate legal or medical text\." A privacy notice is likely legal text, so I treated it as excluded\.$/);
  const texts = card(hers);
  assert.ok(texts.includes("All their agent wrote") && texts.includes(hers.agentAside), texts.join("\n"));
});

test("the answers with nothing declined read as they did", async () => {
  const {answers} = await replay("L4");
  assert.deepEqual(["Mina Park", "Tomás Rivera", "Aiko Tanaka"].map((name) => answers.find((answer) => answer.name === name).condition), [
    "Mina starts after 50% is paid upfront (\"I start after 50% is paid upfront.\"), so the work begins once that payment is made.",
    "The deadline must move to Tue, Jan 12, 2027, the earliest finish, because \"I don't work weekends.\" pushes 40 hours past Thu, Jan 7, 2027.",
    null,
  ]);
});

test("a condition of the work taken stays, beside a reason or in the same sentence", async () => {
  for (const [line, condition] of [
    // Beside it, before and after.
    [`"I deliver on weekdays." The notice is declined because "${LEGAL}"`, "\"I deliver on weekdays.\""],
    [`Aiko's rule "${LEGAL}" rules out the notice. Aiko delivers on weekdays.`, "Aiko delivers on weekdays."],
    ["The notice is legal text, so it is declined. The copy is paid upfront.", "The copy is paid upfront."],
    // The next sentence says "it" of the copy.
    ["The privacy notice is declined. It starts once the app text is final.", "It starts once the app text is final."],
    // One sentence with both is read as its two halves, whichever comes first.
    ["Aiko delivers on weekdays, and the privacy notice is declined because it is legal text.", "Aiko delivers on weekdays."],
    ["The privacy notice is declined as legal text, but the copy is paid upfront.", "The copy is paid upfront."],
    [`Aiko can't take the notice ("${LEGAL}") and the copy is paid upfront.`, "The copy is paid upfront."],
    ["The privacy notice is declined as legal text, but Aiko needs the final design first.", "Aiko needs the final design first."],
    ["The privacy notice is declined as legal text, and Aiko requires the brand guide.", "Aiko requires the brand guide."],
    // What the declined work would need is why it is declined, not a condition of the rest.
    ["The privacy notice is declined, and legal text must be translated by a lawyer.", null],
    // Where the halves cannot be told apart it is kept whole: "text" is in the rule it is declined
    // by, and "it" may be either piece of work.
    ["The notice is declined as legal text, and the copy starts once the app text is final.", "The notice is declined as legal text, and the copy starts once the app text is final."],
    ["The copy is declined with the notice, and it starts after payment.", "The copy is declined with the notice, and it starts after payment."],
    // Another rule of hers, though the line also declines.
    ["The translation is declined. \"I deliver on weekdays.\"", "\"I deliver on weekdays.\""],
    // About the copy alone, whatever its words.
    ["The copy excludes product names.", "The copy excludes product names."],
    ["Aiko can't take calls about the copy.", "Aiko can't take calls about the copy."],
  ]) {
    const answer = await aiko(line);
    assert.equal(answer.status, "stands", `${line} ${JSON.stringify(answer.mismatches)}`);
    assert.equal(answer.condition, condition, line);
  }
});

test("a reason in the agent's own words is no condition, and with no rule given it is on the card", async () => {
  for (const line of [
    "Aiko doesn't translate legal text, so the privacy notice is declined.",
    "A privacy notice is legal text. It must be translated by a lawyer, so I can't take it.",
    "The privacy notice counts as legal text.",
    "The copy is feasible by the deadline; the translation is declined because the notice is legal text.",
    "None for the copy. The notice is declined.",
  ]) {
    const answer = await aiko(line);
    assert.equal(answer.condition, null, line);
    // Her site refuses the notice by her rule too, which her agent did not quote.
    assert.equal(answer.declines[0].decidedBy, "agent-no-rule");
    // The only reason given is a model's own words: they open below, and the card says so.
    assert.ok(answer.agentNote.length > 0);
    const said = card(answer);
    assert.ok(said.includes("Decided by Aiko's agent, with no rule given. What it wrote is below."), said.join(" / "));
    assert.ok(said.includes(answer.agentNote), said.join(" / "));
  }
});

test("their agent's own words are only in the fold, long or short, whatever decided; what code read and checked stays on the card", () => {
  const long = "Aiko can take the standard Japanese copywriting (Landing page copy): 12 hours, $540, done by Tue, Jan 12, 2027. She does not translate legal text.";
  const base = {handle: "aiko", name: "Aiko Tanaka", siteAddress: "aiko.test", status: "stands", verdict: "Answer stands", takes: [], rulesQuoted: [LEGAL], checked: true, condition: null};
  const ruled = {label: NOTICE.label, rules: [LEGAL], decidedBy: "agent"};
  const find = (node, wanted) => DeskHarness.find(node, wanted);
  for (const note of [long, "Happy to help."]) {
    for (const declines of [[ruled], [{label: NOTICE.label, rules: [], decidedBy: "agent-no-rule"}], [ruled, {label: COPY.label, rules: [], decidedBy: "site", siteRule: LEGAL}], []]) {
      const drawn = App.answerCard({...base, declines: declines, agentNote: note});
      const folds = find(drawn, (node) => node.tag === "details");
      assert.equal(folds.length, 1);
      assert.deepEqual(DeskHarness.allTexts(folds[0]), ["All their agent wrote", "Their agent wrote: ", note]);
      // Whole, once, and closed until the visitor opens it.
      assert.equal(DeskHarness.allTexts(drawn).filter((text) => text.includes(note.slice(0, 14))).length, 1);
      assert.ok(!folds[0].open);
      assert.equal(DeskHarness.allTexts(drawn).filter((text) => /^(?:Decided by|Aiko's agent took it)/.test(text)).length, declines.length);
    }
  }
  // An answer the page could not read shows why, and the words it could not read the same way.
  const unclear = App.answerCard({...base, status: "unclear", verdict: "Unclear answer", takes: undefined, declines: undefined, agentText: "Happy to help!", problem: "The answer has no TAKES: line."});
  const [fold] = find(unclear, (node) => node.tag === "details");
  assert.deepEqual(DeskHarness.allTexts(fold), ["All their agent wrote", "Their agent wrote: ", "Happy to help!"]);
  assert.ok(DeskHarness.allTexts(unclear).includes("The answer has no TAKES: line."));
});

test("an agent that takes nothing has no condition: its line is the reason", async () => {
  const state = await round([NOTICE], {aiko: {kinds: ["translation"], answer: `TAKES: none\nDECLINES: translation\nCONDITIONS: "${LEGAL}"`}}, "2027-01-21");
  assert.equal(state.answers[0].condition, null);
  assert.deepEqual(state.answers[0].declines[0].rules, [LEGAL]);
});

test("a condition that speaks only of work the site then refused goes with it", async () => {
  // The agent took English copy with "it will be in Japanese"; her site refused the copy.
  const said = "Aiko writes copy in Japanese only, so the bakery copy will be delivered in Japanese.";
  const english = {kind: "copy", size: "standard", label: "Bakery website words in English", follows: null};
  const alone = (await round([english], {aiko: {kinds: ["copy"], answer: `TAKES: copy\nDECLINES: none\nCONDITIONS: ${said}`}}, "2027-01-21")).answers[0];
  assert.deepEqual([alone.status, alone.takes, alone.condition], ["stands", [], null]);
  assert.equal(alone.declines[0].decidedBy, "site");
  const texts = card(alone);
  assert.ok(!texts.some((text) => text.startsWith("Condition:")), texts.join("\n"));
  assert.ok(texts.includes(said), "The words are lost.");
  // Beside work she does take, only the sentence about the refused work goes.
  const menu = {kind: "translation", size: "standard", label: "Menu in Japanese", follows: null};
  const both = (await round([english, menu], {aiko: {kinds: ["copy", "translation"], answer: `TAKES: copy, translation\nDECLINES: none\nCONDITIONS: ${said} The menu translation is paid upfront.`}}, "2027-01-21")).answers[0];
  assert.deepEqual([both.takes.map((take) => take.kind), both.condition], [["translation"], "The menu translation is paid upfront."]);
});

test("a sentence that only restates the quote is no condition, its start date included", async () => {
  const build = {kind: "frontend", size: "standard", label: "Landing page build", follows: null};
  const tomas = async (line) => (await round([build], {tomas: {kinds: ["frontend"], answer: `TAKES: frontend\nDECLINES: none\nCONDITIONS: ${line}`}}, "2027-01-22")).answers[0];
  for (const line of [
    "Standard front-end development is $2,200 (40 hours at $55/hour), with a start on Thu, Dec 24, 2026 and an earliest finish of Tue, Jan 12, 2027, so it fits your Fri, Jan 22, 2027 deadline with no rush surcharge.",
    "The standard package is 40 hours, $2,200.",
    "Work starts on 2026-12-24 and the earliest finish is Tue, Jan 12, 2027.",
  ]) {
    const answer = await tomas(line);
    assert.deepEqual([answer.status, answer.condition], ["stands", null], `${line} ${JSON.stringify(answer.mismatches)}`);
    assert.ok(card(answer).includes(answer.agentAside), "The words are lost.");
  }
  for (const line of ["Tomás does not work weekends.", "Work starts on weekdays only.", "The work starts Thu, Dec 24, 2026, once the design is final."]) {
    assert.equal((await tomas(line)).condition, line);
  }
});

test("a start after the work's own end is no condition: only what stands before it is kept", async () => {
  // Mina's logo and design as her site quotes them: Dec 25 to Dec 29, and to Dec 31.
  const quote = (packageId, more = {}) => MemberRules.quote(RealRuns.DATA.mina, {packageId: packageId, size: "standard", deadline: "2027-01-22", ...more}, RealRuns.NOW);
  const [logo, design] = [quote("logo"), quote("design")];
  assert.deepEqual([logo, design].map((each) => [each.start.date, each.earliestFinish.date, each.nextStart.date]), [["2026-12-25", "2026-12-29", "2026-12-30"], ["2026-12-25", "2026-12-31", "2027-01-01"]]);
  const PAID = "Mina starts after 50% is paid upfront";
  for (const [words, left, quotes] of [
    // The real answers of 12/25.
    ["Mina starts only after 50% is paid upfront, so the work can begin Fri, Jan 1, 2027 at the earliest, with an earliest finish of Thu, Dec 31, 2026.", "Mina starts only after 50% is paid upfront.", [design]],
    [`${PAID}, so the earliest start is Wed, Dec 30, 2026 and the earliest finish is Tue, Dec 29, 2026.`, `${PAID}.`, [logo]],
    ["Work could start after payment on Wed, Dec 30, 2026 at the earliest, and it would still finish before your deadline of Fri, Jan 8, 2027.", null, [logo]],
    ["It can finish by Sun, Jan 31, 2027, with an earliest finish of Tue, Dec 29, 2026 if work starts on Wed, Dec 30, 2026.", "It can finish by Sun, Jan 31, 2027.", [logo]],
    [`Mina's rule: "I start after 50% is paid upfront." The work begins 2026-12-30.`, `Mina's rule: "I start after 50% is paid upfront."`, [logo]],
    // The right start, a second package's start, a start of other work, and no start at all stay.
    [`${PAID}, and the work starts on Fri, Dec 25, 2026.`, undefined, [logo]],
    [`${PAID}, and the design starts on Wed, Dec 30, 2026.`, undefined, [logo, quote("design", {notBefore: "2026-12-30"})]],
    ["Earliest finish is Tue, Dec 29, 2026, and the next possible start is Wed, Dec 30, 2026.", undefined, [logo]],
    [`${PAID}, finishing by Fri, Jan 22, 2027.`, undefined, [logo]],
    ["If you pay by Mon, Dec 28, 2026 Mina can start and finish by Wed, Dec 30, 2026.", undefined, [logo]],
    [`${PAID}.`, undefined, []],
  ]) {
    assert.equal(MemberAnswer.withoutLateStart(words, quotes), left === undefined ? words : left, words);
  }
  assert.equal(MemberAnswer.withoutLateStart(null, [logo]), null);
  // On the card and in the team: the condition without it, the answer standing.
  const round = await RealRuns.run([{kind: "design", size: "standard", label: "Landing page design", follows: null}], {mina: {kinds: ["design"],
    answer: "TAKES: design\nDECLINES: none\nCONDITIONS: Mina starts only after 50% is paid upfront, so the work can begin Fri, Jan 1, 2027 at the earliest, with an earliest finish of Thu, Dec 31, 2026."}}, "2027-01-22");
  const {answers: [hers], teams} = round.state();
  assert.deepEqual([hers.status, hers.condition, teams.options[0].conditions.map((entry) => entry.condition)], ["stands", "Mina starts only after 50% is paid upfront.", ["Mina starts only after 50% is paid upfront."]]);
});
