// A member's own rule goes with the work it decides, from the answer card to the printed sheet. Aiko
// writes copy in Japanese only; a bakery asked for "Menu and opening hours text" and saw a green
// "Takes", settled $540 of it, and nothing on the terms step or the signed sheet gave her rule. Code
// finds the rule in what the member's site gives (member-rules.js, openRules()): no model decides it
// or words it, and it holds for any member, a visitor's own shop included. A rule on payment, which no
// label settles, is in payment-rule.test.mjs; Mina is on the settled team here and has one.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness, SettleStep, SettleTerms } from "./site_harness.mjs";
import { conditionRows, named, Visit } from "./settled_visit.mjs";
import { MINA_PAYS } from "../../../services/arbiter/tests/helpers.mjs";
import { RealRuns } from "./real_runs.mjs";
import { MemberRules } from "../js/member-rules.js";
import { MemberRound } from "../js/member-round.js";

const { KeepSheet } = await import("../js/keep-sheet.js");

const RULE = "I write copy in Japanese only.";
const TRANSLATES = "I translate from English into Japanese only.";
const LEGAL = "I don't translate legal or medical text.";
const AIKO = RealRuns.DATA.aiko;
const MANDATE = {cap: 5000, extraDays: 0, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false};
const rulesOpen = (member, kind, label) => MemberRules.openRules(member, kind, label).filter((entry) => !entry.payment).map((entry) => entry.rule);
const pack = (kind, label) => ({kind: kind, size: "small", label: label, follows: null});
const texts = (node) => DeskHarness.allTexts(node);

/**
 * One member's agent takes one package: the answer, the teams and the round.
 */
async function taken(handle, kind, label, conditions = "none", data = RealRuns.DATA) {
  const round = await RealRuns.run([pack(kind, label)], {[handle]: {kinds: [kind], answer: `TAKES: ${kind}\nDECLINES: none\nCONDITIONS: ${conditions}`}}, "2027-01-22", data);
  const state = round.state();
  return {answer: state.answers[0], option: state.teams.options[0], round: round};
}

test.after(RealRuns.end);

test("a rule on the language is settled only by a label that says the words are in it", () => {
  for (const label of ["Menu copy in Japanese", "Japanese landing page copy", "Website copy (Japanese)", "Copy in Japanese"]) {
    assert.deepEqual(rulesOpen(AIKO, "copy", label), [], label);
  }
  // Whose menu it is, or where the shop is, says nothing of the words.
  for (const label of ["Menu copy", "Japanese restaurant menu copy", "Website copy for a shop in Japan", "Menu copy in English and Japanese", "Bilingual menu copy"]) {
    assert.deepEqual(rulesOpen(AIKO, "copy", label), [RULE], label);
  }
  // A translation may name the language it is from beside hers.
  for (const label of ["Menu (English to Japanese)", "Menu in Japanese"]) {
    assert.deepEqual(rulesOpen(AIKO, "translation", label), [], label);
  }
  assert.deepEqual(rulesOpen(AIKO, "translation", "Menu translation"), [TRANSLATES]);
});

test("a rule on work she never does is settled by any label her site quotes, and open without one", () => {
  // A label that names such work is refused by her site, so there is no take to warn over.
  assert.equal(MemberRules.quote(AIKO, {packageId: "translation", size: "small", label: "Privacy notice in Japanese"}, RealRuns.NOW).ok, false);
  assert.deepEqual(rulesOpen(AIKO, "translation", "Menu in Japanese"), []);
  for (const label of [undefined, null, "", "  "]) {
    assert.deepEqual(rulesOpen(AIKO, "translation", label), [TRANSLATES, LEGAL], String(label));
  }
  // A rule goes only with the kinds it is about, and most work has none.
  assert.deepEqual([rulesOpen(AIKO, "copy", undefined), rulesOpen(AIKO, "design", undefined)], [[RULE], []]);
  for (const handle of ["mina", "tomas", "jp"]) {
    for (const item of RealRuns.DATA[handle].packages) {
      assert.deepEqual(rulesOpen(RealRuns.DATA[handle], item.id, undefined), (RealRuns.DATA[handle].labelRules || []).filter((entry) => entry.kinds.includes(item.id)).map((entry) => entry.rule), `${handle} ${item.id}`);
    }
  }
});

test("a visitor's shop has rules in plain words only: one that names the language of its words by itself counts, and no other is guessed at", () => {
  const shop = (...rules) => ({workingRules: rules, packages: [{id: "copy", label: "Copy"}, {id: "translation", label: "Translation"}]});
  for (const rule of ["I write copy in French only.", "I only write in French.", "Texts in French only, please."]) {
    assert.deepEqual(rulesOpen(shop(rule), "copy", "Menu copy"), [rule], rule);
    assert.deepEqual(rulesOpen(shop(rule), "copy", "Menu copy in French"), [], rule);
  }
  const two = "I write copy in French and English only.";
  assert.deepEqual([rulesOpen(shop(two), "copy", "Menu copy"), rulesOpen(shop(two), "copy", "Menu copy in English")], [[two], []]);
  for (const rule of ["I answer emails in English only.", "I write to clients in English only.", "I never write copy in French only to have it translated.", "I don't write copy in English.", "Weekday work only.", "I write copy for shops only.", "Two rounds of changes."]) {
    assert.deepEqual(rulesOpen(shop(rule), "copy", "Menu copy"), [], rule);
  }
});

test("the card: a rule that decides the work stands with the heading, which is no plain Takes", async () => {
  const {answer} = await taken("aiko", "copy", "Menu and opening hours text");
  const card = App.answerCard(answer);
  const [take] = named(card, "is-take");
  assert.ok(named(card, "is-conditional").includes(take));
  // Right under the heading, before the price, and outside every fold.
  assert.deepEqual(take.children.slice(0, 2).map((node) => texts(node).join(" ")), ["Takes, in Japanese Menu and opening hours text", `Condition: “${RULE}”`]);
  const folded = DeskHarness.find(card, (node) => node.tag === "details").flatMap(texts);
  assert.ok(!folded.some((text) => text.includes(RULE)));
  // Labelled with the language, it is the plain yes it was.
  const plain = App.answerCard((await taken("aiko", "copy", "Japanese landing page copy")).answer);
  assert.deepEqual([named(plain, "is-conditional").length, named(plain, "is-take").length, texts(plain).includes("Takes")], [0, 1, true]);
  assert.ok(!texts(plain).some((text) => text.includes(RULE)));
});

test("the card says it whatever their agent wrote: nothing, the rule its own way, or a condition of its own", async () => {
  const own = "Aiko writes copy in Japanese only.";
  const more = "She needs the menu by December 28.";
  for (const [conditions, left] of [["none", null], [RULE, null], [own, null], [`${own} ${more}`, more]]) {
    const {answer, option} = await taken("aiko", "copy", "Menu and opening hours text", conditions);
    assert.equal(answer.status, "stands", conditions);
    assert.equal(answer.condition, left, conditions);
    const said = texts(App.answerCard(answer));
    assert.equal(said.filter((text) => text === `Condition: “${RULE}”`).length, 1, said.join("\n"));
    // One rule is one condition in the count, and a condition of her agent's own is another.
    assert.equal(option.conditions.length, left ? 2 : 1, conditions);
  }
});

test("the team: the rule stands on the slip of the work it decides, in her words", async () => {
  const {option} = await taken("aiko", "copy", "Menu and opening hours text");
  assert.deepEqual(option.conditions, [{member: "Aiko Tanaka", condition: `“${RULE}” So the words of “Menu and opening hours text” will be in Japanese.`, site: true}]);
  assert.deepEqual([option.work[0].package, option.work[0].rule], ["Menu and opening hours text in Japanese", RULE]);
  const row = App.page.optionRow(option, null);
  const slip = DeskHarness.find(row, (node) => node.tag === "tr" && named(node, "option-rule").length)[0];
  assert.deepEqual(slip.children.slice(0, 2).map((cell) => cell.textContent), ["Menu and opening hours text in Japanese", "Aiko Tanaka"]);
  assert.deepEqual(named(row, "option-rule").map((node) => texts(node).join("")), [option.conditions[0].condition]);
});

test("a visitor's shop with a rule of its own words gets the same, on the card, in the team and in the request", async () => {
  const rule = "I write copy in French and English only.";
  const data = {...RealRuns.DATA, mina: {...RealRuns.DATA.mina, labelRules: undefined, workingRules: [rule], packages: [...RealRuns.DATA.mina.packages.filter((item) => item.id !== "copy"), {id: "copy", label: "Copy", hours: {small: 8, standard: 12, large: 16}}]}};
  delete data.mina.labelRules;
  const {answer, option, round} = await taken("mina", "copy", "Menu copy", "none", data);
  const card = texts(App.answerCard(answer));
  for (const text of ["Takes, on a condition", `Condition: “${rule}”`, App.CHECK_RULE]) {
    assert.ok(card.includes(text), card.join("\n"));
  }
  // It names two languages, so the page says neither and leaves the label as it was.
  assert.deepEqual([option.work[0].package, option.conditions.map((entry) => entry.condition)], ["Menu copy", [`“${rule}” Check that this fits “Menu copy”.`]]);
  const {body} = SettleTerms.buildRequest({packages: round.packages, deadline: round.deadline, option: option, mandate: MANDATE, nonce: "a-nonce-here"});
  assert.deepEqual(body.scope.map((item) => [item.label, item.conditions]), [["Menu copy", [rule]]]);
});

test("a rule the arbiter would not read is not sent, and is still shown", () => {
  assert.deepEqual([RULE, "x".repeat(200), "x".repeat(201), " ", "two\nlines"].map((rule) => SettleTerms.isRule(rule)), [true, true, false, false, false]);
  const long = `I write copy in French only, ${"and slowly ".repeat(20)}`;
  const option = {currency: "USD", notCovered: [], work: [{kind: "copy", package: "Menu copy", member: "Mina Park", siteUrl: "http://mina.test/", rule: long}]};
  const {body} = SettleTerms.buildRequest({packages: [pack("copy", "Menu copy")], deadline: "2027-01-22", option: option, mandate: MANDATE, nonce: "a-nonce-here"});
  assert.equal(Object.hasOwn(body.scope[0], "conditions"), false);
  assert.ok(!SettleStep.sendsLines(body, option, "x").some(([what]) => what === "Condition"));
  assert.equal(SettleTerms.rulesOf(option).length, 1);
});

/**
 * Settle with Aiko's copy taken under her rule, as the teams give it.
 */
async function settled(how = "") {
  const visit = new Visit();
  const option = visit.board.round.option("tomas");
  const words = MemberRound.wordsIn({quotes: new Map([["copy", {ok: true, language: "Japanese"}]]), siteRules: AIKO.workingRules}, pack("copy", "Menu copy"));
  Object.assign(option.work[2], {package: words.label, rule: words.rule});
  option.conditions = [{member: "Aiko Tanaka", condition: words.condition, site: true}];
  visit.board.choose("tomas");
  const before = visit.$("settle-conditions").hidden ? null : texts(visit.$("settle-conditions"));
  await visit.settle(3800, how);
  const {answer, body} = visit.step.answer;
  return {visit: visit, option: option, before: before, receipt: answer.signed.receipt, body: body};
}

/** What the sheet and the paper say of Mina's rule on payment, signed or not. */
const PAYS = `Mina Park, for Landing page design: “${MINA_PAYS}”`;

test("the terms, the signed sheet and the printed page give it, and the receipt holds it", async () => {
  const {visit, option, before, receipt, body} = await settled();
  assert.deepEqual(before, [`Aiko Tanaka's condition: “${RULE}” So the words of “Menu copy” will be in Japanese.`, `Mina Park's condition: “${MINA_PAYS}” ${SettleTerms.STILL_APPLIES}`]);
  assert.match(SettleStep.sendsSentence(body, option), /^your team, Mina Park's and Aiko Tanaka's conditions, the deadline /);
  assert.deepEqual(body.scope.find((item) => item.packageId === "copy").conditions, [RULE]);
  const signed = receipt.members.flatMap((member) => member.packages).filter((item) => item.conditions);
  assert.deepEqual(signed.map((item) => [item.packageId, item.conditions]), [["design", [MINA_PAYS]], ["copy", [RULE]]]);
  const said = [PAYS, `Aiko Tanaka, for Menu copy in Japanese: “${RULE}”`];
  assert.deepEqual(conditionRows(visit.$("settle-result")), said);
  assert.deepEqual(conditionRows(KeepSheet.ready.article), said);
});

test("an arbiter from before it signed conditions: the sheet and the paper say that it does not hold them", async () => {
  const {visit, receipt} = await settled("before-conditions");
  assert.equal(receipt.outcome, "deal");
  assert.doesNotMatch(JSON.stringify(receipt), /"conditions"|I start after/);
  const said = [PAYS, `Aiko Tanaka, for Menu copy in Japanese: “${RULE}”`].map((text) => `${text} ${SettleTerms.NOT_ON_SHEET}`);
  assert.deepEqual(conditionRows(visit.$("settle-result")), said);
  assert.deepEqual(conditionRows(KeepSheet.ready.article), said);
});

test("a team with no such rule: nothing is added to the terms, the request, the receipt, the sheet or the paper", async () => {
  const visit = new Visit();
  // Tomás does the design as well, which takes longer.
  const {work} = visit.board.round.option("tomas");
  work[0] = {...work[1], kind: work[0].kind, package: work[0].package};
  visit.board.round.deadline = "2027-02-15";
  visit.board.choose("tomas");
  await visit.settle(5000);
  assert.equal(visit.$("settle-conditions").hidden, true);
  const {body, answer} = visit.step.answer;
  assert.doesNotMatch(JSON.stringify([body, answer.signed.receipt]), /"conditions"/);
  assert.deepEqual([conditionRows(visit.$("settle-result")), conditionRows(KeepSheet.ready.article)], [[], []]);
});
