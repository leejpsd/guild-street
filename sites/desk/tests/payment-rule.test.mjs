// A member's own rule on payment stands with their part of the deal, whatever cap and upfront share the
// client gives. Mina's site says "I start after 50% is paid upfront."; the terms step did not say it,
// and a sheet settled without an upfront share said only "As each member's own terms say." (QA gate 16,
// defect 3). Code reads which rule is on payment from the rule's own words (member-rules.js,
// paymentRules()), quotes it, and never works a figure out of it.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { DeskHarness, SettleStep, SettleTerms } from "./site_harness.mjs";
import { conditionRows, keys, named, Visit } from "./settled_visit.mjs";
import { RealRuns } from "./real_runs.mjs";
import { verifyReceipt } from "../js/verify-receipt.js";
import { MemberRules } from "../js/member-rules.js";
import { MINA_PAYS } from "../../../services/arbiter/tests/helpers.mjs";

const { KeepSheet } = await import("../js/keep-sheet.js");

const OWN_TERMS = "As each member's own terms say.";
const LINE = `Mina Park's condition: “${MINA_PAYS}”`;
const ROW = `Mina Park, for Landing page design: “${MINA_PAYS}”`;
const texts = (node) => DeskHarness.allTexts(node);
const termRow = (node, title) => DeskHarness.find(node, (each) => each.tag === "div" && each.children[0]?.textContent === title).map((each) => texts(each.children[1]).join(""));

test.after(RealRuns.end);

test("a rule on payment is read from its own words, and only Mina's site has one", () => {
  for (const [handle, rules] of Object.entries({mina: [MINA_PAYS], tomas: [], aiko: [], jp: []})) {
    assert.deepEqual(MemberRules.paymentRules(RealRuns.DATA[handle].workingRules), rules, handle);
  }
  // It goes with every package she offers, whatever the label says, and comes after the rules on the work.
  for (const {id} of RealRuns.DATA.mina.packages) {
    for (const label of [undefined, "Landing page design", "Half upfront"]) {
      assert.deepEqual(MemberRules.openRules(RealRuns.DATA.mina, id, label).at(-1), {rule: MINA_PAYS, languages: [], payment: true}, `${id} ${label}`);
    }
  }
});

test("a shop's rules in free text: one on payment is read as one, and one on the work that sounds like it is not", () => {
  const payment = ["50% before I start, the rest on delivery.", "Half upfront, half on delivery.", "A 30% deposit holds the date.", "Invoices are paid within 14 days.", "I bill weekly.", "Deposits are non-refundable.", "No refunds once work starts.", "Full amount in advance.", "Fonts and photos are charged at cost.", "A late cancellation costs a 25% fee.", "Bank transfer only.", "$200 before work begins.", "Paid in three instalments.", "I take PayPal."];
  const work = ["I need a written brief before I start.", "Two rounds of revisions are included.", "One round of fixes after launch is included.", "I start once the design is final.", "I don't build payment pages.", "I don't run paid ads.", "No pay-per-click campaigns.", "I pay close attention to contrast.", "You are in charge of the texts.", "I'm half booked until March.", "Tell me two weeks in advance.", "I need the brief up front.", "I don't build invoicing software.", "Rush work costs 20% more.", "I am 100% remote."];
  for (const rule of payment) {
    assert.deepEqual(MemberRules.paymentRules([work[0], rule, rule]), [rule], rule);
  }
  assert.deepEqual(MemberRules.paymentRules(work), []);
  // The share is only compared: it is known when the rule gives one percentage, before the work.
  for (const [rule, share] of [[MINA_PAYS, 50], ["A 30% deposit holds the date.", 30], ["50% before I start, 50% on delivery.", null], ["Half upfront, half on delivery.", null], ["A late cancellation costs a 25% fee.", null], ["$200 before work begins.", null]]) {
    assert.equal(MemberRules.upfrontShare(rule), share, rule);
  }
});

test("the round gives the rule with her work, from her site's page, though her agent wrote no condition", async () => {
  const packages = [["design", "Landing page design"], ["logo", "Bakery logo"], ["frontend", "Landing page build"]].map(([kind, label]) => ({kind: kind, size: "small", label: label, follows: null}));
  const takes = (kinds) => ({kinds: kinds, answer: `TAKES: ${kinds.join(", ")}\nDECLINES: none\nCONDITIONS: none`});
  const round = await RealRuns.run(packages, {mina: takes(["design", "logo"]), tomas: takes(["frontend"])}, "2027-01-29");
  const state = round.state();
  const [option] = state.teams.options;
  assert.deepEqual(option.work.map((entry) => [entry.kind, entry.paymentRules]), [["design", [MINA_PAYS]], ["logo", [MINA_PAYS]], ["frontend", undefined]]);
  // It is not about what one package is: the card and the teams say of the work what they said.
  assert.deepEqual([option.work.map((entry) => entry.rule), option.conditions], [[undefined, undefined, undefined], []]);
  assert.equal(state.answers[0].condition, null);
  // Each of her packages carries it, and it is read out once.
  const mandate = {cap: 9000, extraDays: 0, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false};
  const {body} = SettleTerms.buildRequest({packages: round.packages, deadline: round.deadline, option: option, mandate: mandate, nonce: "a-nonce-here"});
  assert.deepEqual(body.scope.map((item) => item.conditions), [[MINA_PAYS], [MINA_PAYS], undefined]);
  assert.deepEqual(SettleStep.sendsLines(body, option, "x").filter(([what]) => what === "Condition"), [["Condition", `Mina Park, for Landing page design and Bakery logo: “${MINA_PAYS}”`]]);
  assert.match(SettleStep.sendsSentence(body, option), /^your team, Mina Park's condition, the deadline /);
  assert.deepEqual(SettleTerms.paymentLines(option, 50), [LINE]);
});

test("the terms say it before Settle, and what they carry is what is sent", async () => {
  const visit = new Visit();
  const list = visit.$("settle-conditions");
  // In sight as the step opens, outside every fold, with nothing typed yet.
  assert.deepEqual([list.hidden, texts(list)], [false, [`${LINE} It applies whatever upfront payment you choose here.`]]);
  for (let node = list; node; node = node.parentElement) {
    assert.notEqual(node.tag, "details");
  }
  for (const [upTo, said] of [["25", `${LINE} ${SettleTerms.STILL_APPLIES}`], ["50", LINE], ["100", LINE], ["0", `${LINE} ${SettleTerms.STILL_APPLIES}`]]) {
    visit.set("settle-upfront", upTo);
    assert.deepEqual(texts(list), [said], upTo);
  }
  visit.set("settle-cap", "3877", "input");
  visit.set("settle-without", true);
  assert.match(visit.$("settle-sentence").textContent, /^your team, Mina Park's condition, the deadline /);
  const carried = texts(visit.$("settle-sends")).join(" ");
  assert.ok(carried.includes(ROW), carried);
  assert.deepEqual(JSON.parse(visit.$("settle-body").textContent).scope.map((item) => item.conditions), [[MINA_PAYS], undefined, undefined, undefined]);
  // The text that is opened is the body that goes, and the arbiter takes it.
  await visit.settle(3877);
  assert.equal(visit.$("settle-body").textContent, visit.step.sent.find((entry) => entry.kind === "settle").text);
  assert.deepEqual(visit.step.answer.body.scope[0].conditions, [MINA_PAYS]);
});

test("a rule on payment the arbiter would not read is not sent, and is still shown; one that also limits the work goes once", () => {
  const long = `I start after 50% is paid upfront, ${"and then slowly ".repeat(15)}`.trim();
  const work = (extra) => ({currency: "USD", notCovered: [], work: [{kind: "design", package: "Menu design", member: "Mina Park", siteUrl: "http://mina.test/", ...extra}]});
  const sent = (option) => SettleTerms.buildRequest({packages: [{kind: "design", size: "small", label: "Menu design", follows: null}], deadline: "2027-01-22", option: option, mandate: {cap: 5000, extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false}, nonce: "a-nonce-here"}).body.scope[0].conditions;
  assert.equal(sent(work({paymentRules: [long]})), undefined);
  assert.deepEqual(SettleTerms.paymentLines(work({paymentRules: [long]}), 50), [`Mina Park's condition: “${long}”`]);
  assert.equal(SettleTerms.rulesOf(work({paymentRules: [long]})).length, 1);
  const both = work({rule: MINA_PAYS, paymentRules: [MINA_PAYS]});
  assert.deepEqual([sent(both), SettleTerms.paymentLines(both, 50)], [[MINA_PAYS], []]);
});

test("the sheet and the paper state it at every cap, beside the upfront line", async () => {
  for (const [cap, total, upfront] of [
    [3800, "$3,726", "50% of each member's amount is paid before work starts."],
    // The case of the defect: half was allowed and not used, and the sheet left the rule out.
    [3877, "$3,877", OWN_TERMS],
    [5000, "$4,036.50", OWN_TERMS],
  ]) {
    const visit = new Visit();
    await visit.settle(cap);
    const {answer, check} = visit.step.answer;
    const {receipt} = answer.signed;
    assert.equal(check.ok, true);
    assert.equal((await verifyReceipt(answer.signed, keys.keySet)).ok, true);
    assert.deepEqual([receipt.total.display, receipt.terms.upfront.text], [total, upfront]);
    assert.deepEqual(receipt.members.flatMap((member) => member.packages.map((item) => [member.handle, item.conditions])), [["mina", [MINA_PAYS]], ["tomas", undefined], ["aiko", undefined]]);
    const screen = visit.$("settle-result");
    assert.deepEqual(conditionRows(screen), [ROW], String(cap));
    assert.deepEqual(conditionRows(KeepSheet.ready.article), [ROW], String(cap));
    assert.deepEqual([termRow(screen, "Upfront"), termRow(KeepSheet.ready.article, "Upfront")], [[upfront === OWN_TERMS ? upfront : `You allowed this: ${upfront}`], [upfront]]);
    assert.equal(named(screen, "is-condition").length, 1);
  }
});

test("nothing the client keeps private goes anywhere new", async () => {
  const visit = new Visit();
  await visit.settle(3877);
  const {body, answer: {signed}} = visit.step.answer;
  // The request gains her rule and nothing else; the receipt gives no cap and no share the client allowed.
  assert.deepEqual(Object.keys(body).sort(), ["deadline", "mandate", "nonce", "notCovered", "scope", "team"]);
  assert.deepEqual(Object.keys(body.scope[0]).sort(), ["conditions", "follows", "label", "packageId", "size"]);
  assert.doesNotMatch(JSON.stringify(signed.receipt), /upToPct|budgetCap|canGive|sealed-terms|minPct|floor/i);
  assert.doesNotMatch(texts(KeepSheet.ready.article).join("\n"), /your cap|you allowed/i);
});
