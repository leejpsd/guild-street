// The arbiter's decisions, worked by hand on the two sample members.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
//
// The clock is Tue, Dec 1, 2026, 03:00 UTC (helpers.mjs). Public data: members/data/.
// Private terms: members/private/ (sealed to a test key here).
//
// Mina, standard design: 20 of her hours. Starts Thu Dec 3 (availableFrom), 4 hours a
//   working day, so 5 working days: done Wed Dec 9. Public: 20 x $70 = $1,400 (no rush
//   with a deadline 7 or more days away). Minimum: 20 x $58 = $1,160; 10% off with at
//   least 7 spare days (so $1,044 for a Dec 31 deadline: 22 spare days); 5% off for one
//   round of revisions; 5% off for portfolio use.
// Tomás, standard front end: 40 of his hours. Starts Tue Dec 1, 3 hours a working day, so
//   14 working days: done Fri Dec 18. Public: 40 x $55 = $2,200 (no rush 10 or more days
//   away). Minimum: 40 x $51 = $2,040; 5% off with at least 50% upfront; 10% off with at
//   least 14 spare days (Dec 31 leaves 13; Jan 7 leaves 20).
//
// Rules version 3 prices every deal by one discount off every public quote, in steps of
// 2.5%: the step nearest halfway between the discount the budget needs, (public total -
// budget) / public total or none, and the most the team allows, the smallest (public quote
// - minimum) / public quote. Together, $3,600 public. What the team allows, by terms:
//   Mina: $1,044 of $1,400 with 7 or more spare days, 25.43% (with revisions or portfolio
//     use 5% more off each: $986, 29.57%; both: $928, 33.71%).
//   Tomás: $2,040 of $2,200, 7.27%; 50% upfront: $1,938, 11.91%; 14 or more spare days:
//     $1,836, 16.55%; both: $1,734, 21.18%.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { ATTEMPT_LIMIT, CALLER_LIMIT, GLOBAL_LIMIT, SELLER_LIMIT, SELLER_WINDOW_HOURS } from "../src/policy.js";
import { MemberRules } from "../src/rules.js";
import { combinations, minimumCents, settle, shareCap, splitPrice } from "../src/settle.js";
import { canonicalJson, verifyReceipt } from "../src/verify.js";
import {
  FakeWeb,
  makeDeps,
  makeKeys,
  MINA,
  MINA_PAYS,
  NOW,
  sample,
  SCENE_LABELS,
  SCENE_NOW,
  SCENE_SITES,
  sceneRequest,
  sceneWeb,
  sampleWeb,
  teamRequest,
  TOMAS,
  withoutConditions,
} from "./helpers.mjs";

/**
 * Both members as real people ("sample": false): the question limits apply only to a team
 * with at least one member that is real and sealed to this arbiter (core.js,
 * guardedSeller); Mina and Tomás both publish sealed terms.
 */
const REAL_MEMBERS = {mina: {data: {sample: false}}, tomas: {data: {sample: false}}};

/**
 * Settle and return the receipt, checking the signature.
 *
 * :param keys: The arbiter keys.
 * :param web: The member sites.
 * :param request: The request.
 * :param options: Options for makeDeps.
 * :return: The receipt.
 */
async function receiptFor(keys, web, request, options = {}) {
  const result = await settle(request, makeDeps(keys, web, options), {caller: "test"});
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal((await verifyReceipt(result.body, keys.keySet)).ok, true);
  return result.body.receipt;
}

/**
 * The amounts of a deal, as displayed.
 *
 * :param receipt: The receipt.
 * :return: [[handle, amount display, public quote display]].
 */
function amounts(receipt) {
  return receipt.members.map((member) => [member.handle, member.amount.display, member.publicQuote.display]);
}

/**
 * A request for Mina alone: one package, with a cap and allowances.
 *
 * :param packageId: The package.
 * :param size: The size.
 * :param deadline: The deadline.
 * :param cap: The cap, in dollars.
 * :param canGive: What the client could give.
 * :return: The request.
 */
function minaRequest(packageId, size, deadline, cap, canGive = {}) {
  return {
    scope: [{packageId: packageId, size: size}],
    deadline: deadline,
    team: [{site: MINA, packages: [packageId]}],
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: canGive},
  };
}

test("a budget over the public total with a sealed team: halfway, 2.5% off every public quote", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $4,000 covers the $3,600: the budget needs no discount. The team allows 7.27% (Tomás,
  // with 13 spare days, under his 14). Halfway is 3.64%; the nearest step is 2.5%. The
  // total is $3,600 less 2.5%, $3,510: $1,365 and $2,145. Rules version 2 signed $3,600.
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 4000, {extraDays: 14, upfrontUpToPct: 100}));
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "halfway");
  assert.deepEqual(receipt.discount, {
    pct: 2.5,
    stepPct: 2.5,
    text: "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 2.5% off every public quote.",
  });
  // The budget allowed a later deadline and upfront payment; neither was needed for a deal,
  // so neither was spent.
  assert.deepEqual(receipt.terms.changed, []);
  assert.deepEqual(amounts(receipt), [["mina", "$1,365", "$1,400"], ["tomas", "$2,145", "$2,200"]]);
  assert.deepEqual(receipt.total, {cents: 351000, currency: "USD", display: "$3,510"});
  assert.deepEqual(receipt.terms.deadline, {changed: false, date: "2026-12-31", display: "Thu, Dec 31, 2026", requested: {date: "2026-12-31", display: "Thu, Dec 31, 2026"}});
  assert.deepEqual(receipt.publicTotal, {cents: 360000, currency: "USD", display: "$3,600"});
  assert.deepEqual(receipt.members.map((member) => [member.earliestFinish.date, member.hours, member.rush, member.sealedTerms]),
    [["2026-12-09", 20, false, "used"], ["2026-12-18", 40, false, "used"]]);
  assert.match(receipt.note, /not a contract and not a payment/);
  // A version 1 request (no label, follows or notCovered) is still valid; the receipt is
  // version 3 and records the missing fields as null and [].
  assert.equal(receipt.format, "guild-arbiter-receipt/3");
  assert.equal(receipt.rulesVersion, "3");
  assert.deepEqual(receipt.request.scope, [
    {packageId: "design", size: "standard", label: null, follows: null},
    {packageId: "frontend", size: "standard", label: null, follows: null},
  ]);
  assert.deepEqual(receipt.request.notCovered, []);
  assert.deepEqual(receipt.notCovered, []);
  assert.deepEqual(receipt.members.map((member) => member.packages.map((item) => item.waitsFor)), [[[]], [[]]]);
  // With Tomás unsealed he accepts only his public quote: the team allows no discount, and
  // the deal is at the public quotes, whatever Mina's terms are.
  const open = await sampleWeb(keys, {tomas: {terms: null}});
  const plain = await receiptFor(keys, open.web, teamRequest("2026-12-31", 4000, {extraDays: 14, upfrontUpToPct: 100}));
  assert.equal(plain.basis, "public-quotes");
  assert.deepEqual(plain.discount, {
    pct: 0,
    stepPct: 2.5,
    text: "At the public quotes: Tomás's site has no terms sealed for Tally House, so the public quotes are the price.",
  });
  assert.deepEqual(amounts(plain), [["mina", "$1,400", "$1,400"], ["tomas", "$2,200", "$2,200"]]);
  assert.equal(plain.total.display, "$3,600");
  const bothOpen = await sampleWeb(keys, {mina: {terms: null}, tomas: {terms: null}});
  assert.equal((await receiptFor(keys, bothOpen.web, teamRequest("2026-12-31", 4000))).discount.text,
    "At the public quotes: Mina's and Tomás's sites have no terms sealed for Tally House, so the public quotes are the price.");
});

test("each quote is the member's own site's quote, from the member sites' rules", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 4000));
  for (const member of receipt.members) {
    const { MemberRules: SiteRules } = await import(`../../../sites/members/${member.handle}/member-rules.js`);
    const { MEMBER } = await import(`../../../sites/members/${member.handle}/member-data.js`);
    const own = SiteRules.quote(MEMBER, {packageId: member.packages[0].packageId, size: member.packages[0].size, deadline: "2026-12-31"}, NOW);
    assert.equal(member.publicQuote.display, own.priceDisplay);
    assert.equal(member.earliestFinish.date, own.earliestFinish.date);
  }
  // The arbiter reads both files from each member's own site, every time, and keeps nothing.
  assert.deepEqual(web.fetched.sort(), [`${MINA}member.json`, `${MINA}sealed-terms.json`, `${TOMAS}member.json`, `${TOMAS}sealed-terms.json`]);
  await receiptFor(keys, web, teamRequest("2026-12-31", 4000));
  assert.equal(web.fetched.length, 8);
});

test("when no step lies between the two limits, the budget is shared: the total is the budget", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $3,400 of $3,600: the budget needs 5.56% off; the team allows 7.27%. The steps either
  // side are 5% (under what the budget needs) and 7.5% (over what Tomás allows), so no step
  // fits, and the budget is shared in proportion to the public quotes, as rules version 2
  // did: $1,322.22 and $2,077.78 (the cent left over goes to the larger remainder).
  // Tomás's $2,077.78 is above his $2,040; Mina's above her $1,044.
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 3400));
  assert.equal(receipt.basis, "budget-shared");
  assert.deepEqual(receipt.discount, {
    pct: null,
    stepPct: 2.5,
    text: "No 2.5% step lies between the discount the budget needed and the most the team's own terms allow, so the budget is shared in proportion to the public quotes: every member takes the same share off.",
  });
  assert.deepEqual(receipt.terms.changed, []);
  assert.deepEqual(amounts(receipt), [["mina", "$1,322.22", "$1,400"], ["tomas", "$2,077.78", "$2,200"]]);
  assert.equal(receipt.total.display, "$3,400");
  // At $3,300 the budget needs 8.33% off, more than the 7.27% Tomás allows, and nothing else
  // is allowed.
  assert.equal((await receiptFor(keys, web, teamRequest("2026-12-31", 3300))).outcome, "no-deal");
});

test("a deal reached through a later deadline", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $3,200: the budget needs 11.11% off; Tomás allows 7.27%. One more week (Jan 7) leaves
  // him 20 spare days: 10% off, $1,836, so he allows 16.55%. Halfway is 13.83%; the nearest
  // step is 15%: $1,190 and $1,870, $3,060 in all. (Two weeks give the same price, and the
  // earlier deadline wins.) Rules version 2 signed the whole $3,200.
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {extraDays: 14}));
  assert.deepEqual(receipt.terms.changed, ["deadline"]);
  assert.deepEqual(receipt.terms.deadline, {changed: true, date: "2027-01-07", display: "Thu, Jan 7, 2027", requested: {date: "2026-12-31", display: "Thu, Dec 31, 2026"}});
  assert.equal(receipt.basis, "halfway");
  assert.equal(receipt.discount.pct, 15);
  assert.deepEqual(amounts(receipt), [["mina", "$1,190", "$1,400"], ["tomas", "$1,870", "$2,200"]]);
  assert.equal(receipt.total.display, "$3,060");
  // Six extra days are less than one step: no deal.
  assert.equal((await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {extraDays: 6}))).outcome, "no-deal");
});

test("a later deadline can drop the rush surcharge, for a member with no sealed terms", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, {mina: {terms: null}});
  // A small logo package: 6 hours, Thu Dec 3 and Fri Dec 4. Due Dec 4, 3 days away: rush,
  // $420 + 20% = $504. Mina has no sealed terms, so she takes only her public quote. Due
  // Dec 11, 10 days away: no rush, $420, which fits under $450.
  const receipt = await receiptFor(keys, web, minaRequest("logo", "small", "2026-12-04", 450, {extraDays: 7}));
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "public-quotes");
  assert.deepEqual(receipt.terms.changed, ["deadline"]);
  assert.equal(receipt.terms.deadline.date, "2026-12-11");
  assert.equal(receipt.members[0].sealedTerms, "none");
  assert.equal(receipt.members[0].rush, false);
  assert.deepEqual(amounts(receipt), [["mina", "$420", "$420"]]);
  // Without the extra week, $450 is under her rushed public quote: no deal.
  assert.equal((await receiptFor(keys, web, minaRequest("logo", "small", "2026-12-04", 450))).outcome, "no-deal");
});

test("a deal reached through an upfront share", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $3,200 with up to 50% upfront: Tomás takes 5% off at 50% or more, $1,938, so he allows
  // 11.91%. The budget needs 11.11%. No step lies between (10% is under what the budget
  // needs, 12.5% over what Tomás allows), so the budget is shared, as rules version 2 did.
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {upfrontUpToPct: 50}));
  assert.deepEqual(receipt.terms.changed, ["upfront"]);
  assert.deepEqual(receipt.terms.upfront, {changed: true, pct: 50, text: "50% of each member's amount is paid before work starts."});
  assert.equal(receipt.basis, "budget-shared");
  assert.deepEqual(amounts(receipt), [["mina", "$1,244.44", "$1,400"], ["tomas", "$1,955.56", "$2,200"]]);
  // Up to 49%: the only step allowed is 25%, below what Tomás asks. No deal.
  assert.equal((await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {upfrontUpToPct: 49}))).outcome, "no-deal");
  // With both a later deadline and an upfront share allowed, one change is enough. Rules
  // version 2 signed $3,200 either way and the earlier deadline won the tie, so it took the
  // upfront share. Now a week later gives 15% off, $3,060 (the test above), and 50% upfront
  // only the shared $3,200: the lower total wins, and the client pays $140 less.
  const both = await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {extraDays: 14, upfrontUpToPct: 100}));
  assert.deepEqual(both.terms.changed, ["deadline"]);
  assert.equal(both.total.display, "$3,060");
});

test("a deal reached through one round of revisions", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // Mina alone, standard design due Dec 31: public $1,400, minimum $1,044 (22 spare days).
  // A $1,000 cap needs 15% off: one round of revisions gives 5% more, $986. The budget
  // needs 28.57% off and she allows 29.57%; 27.5% and 30% are outside, so the budget is
  // shared: all $1,000 to her.
  const receipt = await receiptFor(keys, web, minaRequest("design", "standard", "2026-12-31", 1000, {oneRevisionRound: true}));
  assert.deepEqual(receipt.terms.changed, ["revisions"]);
  assert.deepEqual(receipt.terms.revisions, {changed: true, text: "One round of revisions."});
  assert.equal(receipt.basis, "budget-shared");
  assert.deepEqual(amounts(receipt), [["mina", "$1,000", "$1,400"]]);
  assert.equal((await receiptFor(keys, web, minaRequest("design", "standard", "2026-12-31", 1000))).outcome, "no-deal");
});

test("a deal reached through portfolio use", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const receipt = await receiptFor(keys, web, minaRequest("design", "standard", "2026-12-31", 1000, {showInPortfolio: true}));
  assert.deepEqual(receipt.terms.changed, ["portfolio"]);
  assert.deepEqual(receipt.terms.portfolio, {changed: true, text: "Members may show this work in their portfolios."});
  // Both allowed: one is enough, and portfolio use comes before fewer revisions.
  assert.deepEqual((await receiptFor(keys, web, minaRequest("design", "standard", "2026-12-31", 1000, {showInPortfolio: true, oneRevisionRound: true}))).terms.changed, ["portfolio"]);
});

test("a deal reached through a combination of changes", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $3,000: the budget needs 16.67% off. A week later alone lets Tomás allow 16.55%, 50%
  // upfront alone 11.91%: neither is enough. Both give him 15% off, $1,734, so he allows
  // 21.18%. Halfway is 18.92%; the nearest step is 20%: $1,120 and $1,760, $2,880 in all.
  // Rules version 2 signed the whole $3,000.
  const team = await receiptFor(keys, web, teamRequest("2026-12-31", 3000, {extraDays: 14, upfrontUpToPct: 50}));
  assert.deepEqual(team.terms.changed, ["deadline", "upfront"]);
  assert.equal(team.terms.deadline.date, "2027-01-07");
  assert.equal(team.terms.upfront.pct, 50);
  assert.equal(team.discount.pct, 20);
  assert.deepEqual(amounts(team), [["mina", "$1,120", "$1,400"], ["tomas", "$1,760", "$2,200"]]);
  assert.equal(team.total.display, "$2,880");
  // Mina alone at $950 needs 32.14% off: 10% for spare days, revisions and portfolio use
  // take her minimum to $928, so she allows 33.71%. Halfway is 32.93%; the nearest step is
  // 32.5%, the one step between: $945.
  const mina = await receiptFor(keys, web, minaRequest("design", "standard", "2026-12-31", 950, {oneRevisionRound: true, showInPortfolio: true}));
  assert.deepEqual(mina.terms.changed, ["revisions", "portfolio"]);
  assert.equal(mina.discount.pct, 32.5);
  assert.deepEqual(amounts(mina), [["mina", "$945", "$1,400"]]);
});

test("no deal: no amounts, no numbers, only the kinds of change that might help", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // $2,500: Tomás's share, $1,527.78, is under even his lowest minimum, $1,734.
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 2500, {extraDays: 14, upfrontUpToPct: 50}));
  assert.equal(receipt.outcome, "no-deal");
  assert.deepEqual(receipt.hints.map((hint) => hint.id), ["larger-budget", "smaller-scope", "smaller-scope"]);
  assert.deepEqual(receipt.hints.map((hint) => hint.text), [
    "A larger budget might make a deal possible.",
    "Leaving out the Design package might make a deal possible.",
    "Leaving out the Front-end development package might make a deal possible.",
  ]);
  for (const key of ["terms", "total", "basis"]) {
    assert.equal(Object.hasOwn(receipt, key), false, key);
  }
  for (const member of receipt.members) {
    assert.deepEqual(Object.keys(member).sort(), ["handle", "name", "sample", "sealedTerms", "site"]);
  }
  // Apart from the record of what was asked (dates, addresses, the id and the time), the
  // answer holds no digit at all.
  const decision = {outcome: receipt.outcome, hints: receipt.hints, members: receipt.members, note: receipt.note};
  assert.doesNotMatch(JSON.stringify(decision), /[0-9]/);
  // A deadline that cannot be met even with every allowance.
  const late = await receiptFor(keys, web, teamRequest("2026-12-10", 99999));
  assert.equal(late.outcome, "no-deal");
  assert.deepEqual(late.hints.map((hint) => hint.id), ["later-deadline", "smaller-scope"]);
  assert.equal(late.hints[1].packageId, "frontend");
});

test("a price, hours or dates the caller sends are ignored", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const clean = await receiptFor(keys, web, teamRequest("2026-12-31", 3200, {upfrontUpToPct: 50}));
  const noisy = teamRequest("2026-12-31", 3200, {upfrontUpToPct: 50});
  noisy.scope[0].hours = 1;
  noisy.scope[1].price = 1;
  noisy.team[0].quote = {price: 1, priceDisplay: "$1", hours: 1, earliestFinish: "2026-12-02"};
  noisy.team[1].amount = 1;
  noisy.team[1].hours = 1;
  noisy.total = 1;
  noisy.prices = {mina: 1, tomas: 1};
  noisy.start = "2026-12-01";
  noisy.mandate.canGive.floorRate = 1;
  const receipt = await receiptFor(keys, web, noisy);
  assert.deepEqual(receipt, clean);
});

test("a member's sealed terms are refused when another member's site presents them", async () => {
  const keys = await makeKeys();
  const {web, mina} = await sampleWeb(keys);
  const envelope = web.files.get(`${MINA}sealed-terms.json`);
  // Tomás's site serves Mina's sealed terms.
  web.files.set(`${TOMAS}sealed-terms.json`, structuredClone(envelope));
  let result = await settle(teamRequest("2026-12-31", 3000, {extraDays: 14, upfrontUpToPct: 50}), makeDeps(keys, web));
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, "sealed-terms-refused");
  assert.match(result.body.error.message, /for "mina", not "tomas"/);
  // Renamed to Tomás: still refused.
  web.files.set(`${TOMAS}sealed-terms.json`, Object.assign(structuredClone(envelope), {handle: "tomas"}));
  result = await settle(teamRequest("2026-12-31", 3000), makeDeps(keys, web));
  assert.equal(result.body.error.code, "sealed-terms-refused");
  // Mina's own terms, re-hosted next to her data with another public rate: refused.
  const web2 = new FakeWeb();
  await web2.publish(MINA, mina.data, mina.terms, keys);
  web2.files.get(`${MINA}member.json`).rate.amount = 500;
  result = await settle(minaRequest("design", "standard", "2026-12-31", 1000), makeDeps(keys, web2));
  assert.equal(result.status, 422);
  assert.match(result.body.error.message, /member\.json changed after sealing/);
  // None of these refusals holds a private value.
  assert.doesNotMatch(JSON.stringify(result.body), /58|1,160|1160/);
});

test("terms sealed to another arbiter count as none: the member takes only the public quote", async () => {
  const keys = await makeKeys();
  const other = await makeKeys();
  const mina = await sample("mina");
  const tomas = await sample("tomas");
  const web = new FakeWeb();
  await web.publish(MINA, mina.data, mina.terms, other);
  await web.publish(TOMAS, tomas.data, tomas.terms, keys);
  const receipt = await receiptFor(keys, web, teamRequest("2026-12-31", 3400));
  assert.equal(receipt.outcome, "no-deal");
  assert.deepEqual(receipt.members.map((member) => member.sealedTerms), ["other-arbiter", "used"]);
});

test("the attempt limit: three different requests a day for the same caller, team and kinds of work", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, REAL_MEMBERS);
  const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
  const run = (request, caller = "client-a", now = NOW) => settle(request, makeDeps(keys, web, {attempts: attempts, now: now}), {caller: caller});
  // A malformed request and a refused one do not count.
  assert.equal((await run(Object.assign(teamRequest("2026-12-31", 3000), {deadline: "soon"}))).status, 400);
  // Three tries with small changes to the cap, the deadline and a size.
  assert.equal((await run(teamRequest("2026-12-31", 3000))).status, 200);
  assert.equal((await run(teamRequest("2027-01-07", 2950))).status, 200);
  const larger = teamRequest("2026-12-31", 2900);
  larger.scope[0].size = "large";
  assert.equal((await run(larger)).status, 200);
  // The fourth is refused, with when to try again and nothing else.
  const fourth = await run(teamRequest("2026-12-31", 2899.99));
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.error.code, "too-many-attempts");
  assert.equal(fourth.body.error.retryAt, "2026-12-02T03:00:00.000Z");
  assert.equal(fourth.body.error.message, "This team has already been asked 3 different questions about these kinds of work in 24 hours. Sending one of those requests again still gets its answer. Try a new one after 2026-12-02T03:00:00.000Z.");
  assert.equal(Object.hasOwn(fourth.body, "receipt"), false);
  // Listing the team in the other order is the same team (and a new request).
  const reordered = teamRequest("2026-12-31", 3000);
  reordered.team.reverse();
  assert.equal((await run(reordered)).status, 429);
  // Another caller, or another team, has its own count.
  assert.equal((await run(teamRequest("2026-12-31", 3000), "client-b")).status, 200);
  assert.equal((await run(minaRequest("design", "standard", "2026-12-31", 1000))).status, 200);
  // A day later the first attempt has left the window.
  assert.equal((await run(teamRequest("2026-12-31", 3000), "client-a", NOW + 24 * 3600000 + 1)).status, 200);
});

test("sending the very same request again is not counted, and gets the same answer", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, REAL_MEMBERS);
  const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
  const run = (request, now = NOW) => settle(request, makeDeps(keys, web, {attempts: attempts, now: now}), {caller: "client-a"});
  const first = await run(teamRequest("2026-12-31", 3000));
  assert.equal(first.status, 200);
  // Ten more times, word for word: every one answered, the same receipt, one attempt used.
  for (let index = 0; index < 10; index += 1) {
    const again = await run(teamRequest("2026-12-31", 3000));
    assert.equal(again.status, 200, `repeat ${index + 1}`);
    assert.deepEqual(again.body.receipt, first.body.receipt);
  }
  assert.deepEqual([...attempts.attempts.values()].map((entries) => entries.length), [1]);
  // An hour later no member's date has changed: still a repeat.
  assert.equal((await run(teamRequest("2026-12-31", 3000), NOW + 3600000)).status, 200);
  // Two other caps use the other two attempts.
  assert.equal((await run(teamRequest("2026-12-31", 2950))).status, 200);
  assert.equal((await run(teamRequest("2026-12-31", 2900))).status, 200);
  // A fourth request that only moves the cap is refused...
  const fourth = await run(teamRequest("2026-12-31", 2899.99));
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.error.code, "too-many-attempts");
  // ...and so is one that moves only an allowance or the deadline.
  const allowance = teamRequest("2026-12-31", 3000);
  allowance.mandate.canGive = Object.assign({}, allowance.mandate.canGive, {oneRevisionRound: true});
  assert.equal((await run(allowance)).status, 429);
  assert.equal((await run(teamRequest("2027-01-07", 3000))).status, 429);
  // The three it has already answered are still answered, at the limit.
  for (const cap of [3000, 2950, 2900]) {
    assert.equal((await run(teamRequest("2026-12-31", cap))).status, 200, `cap ${cap}`);
  }
  assert.deepEqual([...attempts.attempts.values()].map((entries) => entries.length), [3]);
});

test("the nonce is echoed inside the signed receipt, changes nothing else, and is not a new question", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, REAL_MEMBERS);
  const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
  const run = (request) => settle(request, makeDeps(keys, web, {attempts: attempts}), {caller: "client-a"});
  const withNonce = (cap, nonce) => Object.assign(teamRequest("2026-12-31", cap), {nonce: nonce});
  const plain = await run(teamRequest("2026-12-31", 3800));
  assert.equal(plain.body.receipt.outcome, "deal");
  assert.equal(Object.hasOwn(plain.body.receipt.request, "nonce"), false, "A request without a nonce gets the receipt it always got.");
  const first = await run(withNonce(3800, "first-nonce-1"));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.receipt.request.nonce, "first-nonce-1");
  assert.equal(first.body.receipt.format, "guild-arbiter-receipt/3");
  // Signed with the rest: nobody can put another nonce on a receipt.
  assert.equal((await verifyReceipt(first.body, keys.keySet)).ok, true);
  const moved = structuredClone(first.body);
  moved.receipt.request.nonce = "second-nonce-2";
  assert.equal((await verifyReceipt(moved, keys.keySet)).ok, false);
  // Every other field but the id, so every price and date, is what it is without one.
  const rest = (receipt) => {
    const copy = structuredClone(receipt);
    delete copy.id;
    delete copy.request.nonce;
    return copy;
  };
  assert.deepEqual(rest(first.body.receipt), rest(plain.body.receipt));
  // Any number of fresh nonces is still one question.
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await run(withNonce(3800, `fresh-nonce-${index}`))).status, 200, `nonce ${index}`);
  }
  assert.deepEqual([...attempts.attempts.values()].map((entries) => entries.length), [1]);
  // And one nonce kept does not make another question the same.
  assert.equal((await run(withNonce(3790, "first-nonce-1"))).status, 200);
  assert.equal((await run(withNonce(3780, "first-nonce-1"))).status, 200);
  assert.equal((await run(withNonce(3770, "first-nonce-1"))).status, 429);
  // A no-deal answer carries it too.
  const none = (await settle(withNonce(1000, "no-deal-nonce"), makeDeps(keys, web))).body.receipt;
  assert.deepEqual([none.outcome, none.request.nonce], ["no-deal", "no-deal-nonce"]);
});

test("a nonce is 8 to 64 letters, digits, dashes and underscores, as on POST /deal", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const ask = (nonce) => settle(Object.assign(teamRequest("2026-12-31", 3800), {nonce: nonce}), makeDeps(keys, web));
  for (const nonce of ["short77", "x".repeat(65), "has space in it", "accent-é-here", "", 12345678, {}, ["abcdefgh"], false]) {
    const answer = await ask(nonce);
    assert.equal(answer.status, 400, JSON.stringify(nonce));
    assert.deepEqual(answer.body.error, {code: "bad-request", message: "\"nonce\" must be 8 to 64 letters, digits, \"-\" and \"_\"."});
  }
  for (const nonce of ["eight_-8", "x".repeat(64)]) {
    assert.equal((await ask(nonce)).body.receipt.request.nonce, nonce);
  }
  // null is the same as none, as for the other optional fields.
  assert.equal(Object.hasOwn((await ask(null)).body.receipt.request, "nonce"), false);
});

test("the same request is a new question when a member's day or files change", async () => {
  const keys = await makeKeys();
  const {web, mina} = await sampleWeb(keys, REAL_MEMBERS);
  const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
  const run = (now = NOW) => settle(teamRequest("2026-12-31", 3000), makeDeps(keys, web, {attempts: attempts, now: now}), {caller: "client-a"});
  const count = () => [...attempts.attempts.values()].map((entries) => entries.length);
  assert.equal((await run()).status, 200);
  assert.deepEqual(count(), [1]);
  // 16 hours later it is Dec 2 in Seoul (Mina's today): the dates count from another day,
  // so the same words are a second question.
  const later = NOW + 16 * 3600000;
  assert.equal((await run(later)).status, 200);
  assert.deepEqual(count(), [2]);
  assert.equal((await run(later)).status, 200);
  assert.deepEqual(count(), [2]);
  // Mina changes her public data: a third question, then the limit.
  const changed = structuredClone(mina.data);
  changed.headline = `${changed.headline}, now booking January`;
  await web.publish(MINA, changed, mina.terms, keys);
  assert.equal((await run(later)).status, 200);
  assert.deepEqual(count(), [3]);
  await web.publish(MINA, mina.data, mina.terms, keys);
  // Back to her old files: the answer for those is already known, so it is a repeat.
  assert.equal((await run(later)).status, 200);
  changed.headline = `${changed.headline} and February`;
  await web.publish(MINA, changed, mina.terms, keys);
  assert.equal((await run(later)).status, 429);
});

test("the attempt record keeps a keyed hash of the request, never its values", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, REAL_MEMBERS);
  const fingerprints = [];
  for (const fill of [1, 2]) {
    const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
    const deps = Object.assign(makeDeps(keys, web, {attempts: attempts}), {attemptSecret: new Uint8Array(32).fill(fill)});
    const request = teamRequest("2026-12-31", 3123.45);
    request.mandate.canGive = Object.assign({}, request.mandate.canGive, {extraDays: 9});
    assert.equal((await settle(request, deps, {caller: "203.0.113.7"})).status, 200);
    const record = [...attempts.attempts.entries()];
    assert.equal(record.length, 1);
    const [key, entries] = record[0];
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(entries[0]).sort(), ["fingerprint", "time"]);
    assert.match(entries[0].fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(entries[0].time, NOW);
    // Nothing from the request, the caller or the members is in the record.
    const text = JSON.stringify(record);
    for (const value of ["3123", "312345", "2026-12-31", "USD", "203.0.113.7", "mina", "tomas", "design", "frontend", "extraDays"]) {
      assert.equal(text.includes(value), false, value);
    }
    fingerprints.push(entries[0].fingerprint);
  }
  // The same request under two secrets: unrelated fingerprints, so without the arbiter's
  // secret nobody can hash guesses of the cap and compare.
  assert.notEqual(fingerprints[0], fingerprints[1]);
  // A secret that is too short is refused.
  const short = Object.assign(makeDeps(keys, web), {attemptSecret: new Uint8Array(16)});
  await assert.rejects(() => settle(teamRequest("2026-12-31", 3000), short, {caller: "x"}), /attemptSecret/);
});

test("requests the arbiter refuses, each with a reason and no private value", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const deps = makeDeps(keys, web);
  const cases = [
    [{}, 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {deadline: "2026-11-29"}), 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {scope: [{packageId: "design", size: "huge"}]}), 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {team: [{site: MINA, packages: ["design"]}]}), 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {team: [{site: "ftp://mina.test/", packages: ["design"]}, {site: TOMAS, packages: ["frontend"]}]}), 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {mandate: {budgetCap: {amount: 3000.001, currency: "USD"}}}), 400, "bad-request"],
    [Object.assign(teamRequest("2026-12-31", 3000), {mandate: {budgetCap: {amount: 3000, currency: "EUR"}}}), 422, "currency-mismatch"],
    [Object.assign(teamRequest("2026-12-31", 3000), {mandate: {budgetCap: {amount: 3000, currency: "USD"}, canGive: {extraDays: 91}}}), 400, "bad-request"],
  ];
  for (const [request, status, code] of cases) {
    const result = await settle(request, deps);
    assert.equal(result.status, status, JSON.stringify(request));
    assert.equal(result.body.error.code, code);
  }
  // Tomás takes work of 20 hours or more: a small web design package is 14 of his hours.
  const small = teamRequest("2026-12-31", 3000);
  small.scope = [{packageId: "design", size: "small"}, {packageId: "frontend", size: "standard"}];
  small.team = [{site: TOMAS, packages: ["design", "frontend"]}];
  const refused = await settle(small, deps);
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error.message, "Tomás's site refuses this: Tomás takes work of 20 hours or more, and Tomás's small web design package is 14 hours.");
  // A site with no member.json.
  const missing = Object.assign(teamRequest("2026-12-31", 3000), {team: [{site: "http://nobody.test/", packages: ["design"]}, {site: TOMAS, packages: ["frontend"]}]});
  assert.equal((await settle(missing, deps)).status, 502);
  // A refused address.
  const guarded = Object.assign({}, deps, {fetchJson: async () => {
    throw Object.assign(new Error("it is a private network address."), {code: "refused"});
  }});
  const result = await settle(teamRequest("2026-12-31", 3000), guarded);
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, "address-refused");
});

test("one member can take two packages: they run one after the other", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  // Tomás, 3 hours a working day. Each package is quoted on its own: standard design (24
  // hours) takes 8 working days from Tue Dec 1, done Thu Dec 10, $1,320; standard front end
  // (40 hours) waits for it (same member), so it starts Fri Dec 11 and takes 14 working
  // days, done Wed Dec 30, $2,200. Together 64 hours and $3,520, the same finish and price
  // as rules version 1 gave by quoting them as one block of 64 hours. His minimum is 64 x
  // $51 = $3,264 (one spare day), so he allows 7.27%; the $4,000 budget needs nothing.
  // Halfway is 3.64%, so 2.5% off: $3,432.
  const request = teamRequest("2026-12-31", 4000);
  request.team = [{site: TOMAS, packages: ["design", "frontend"]}];
  const receipt = await receiptFor(keys, web, request);
  assert.equal(receipt.outcome, "deal");
  const tomas = receipt.members[0];
  assert.deepEqual(tomas.packages.map((item) => ({packageId: item.packageId, size: item.size, hours: item.hours})),
    [{packageId: "design", size: "standard", hours: 24}, {packageId: "frontend", size: "standard", hours: 40}]);
  assert.deepEqual(tomas.packages.map((item) => [item.start.date, item.earliestFinish.date, item.publicQuote.display, item.waitsFor]), [
    ["2026-12-01", "2026-12-10", "$1,320", []],
    ["2026-12-11", "2026-12-30", "$2,200", [{packageId: "design", because: ["same-member"]}]],
  ]);
  assert.equal(tomas.hours, 64);
  assert.equal(tomas.start.date, "2026-12-01");
  assert.equal(tomas.earliestFinish.date, "2026-12-30");
  assert.equal(tomas.publicQuote.display, "$3,520");
  assert.equal(tomas.amount.display, "$3,432");
});

test("D4: a deadline that is still today somewhere is not refused as past", async () => {
  const keys = await makeKeys();
  const {web, mina} = await sampleWeb(keys);
  // QA's case: Dec 1 at 20:00 in Los Angeles is Dec 2 at 13:00 in Seoul. The client's
  // "today", Dec 1, is yesterday for Mina, but it is still Dec 1 in UTC−12.
  const evening = Date.parse("2026-12-02T04:00:00Z");
  assert.equal(MemberRules.today("Asia/Seoul", evening), "2026-12-02");
  assert.equal(MemberRules.earliestToday(evening), "2026-12-01");
  const quote = MemberRules.quote(mina.data, {packageId: "logo", size: "small", deadline: "2026-12-01"}, evening);
  assert.equal(quote.ok, true);
  assert.equal(quote.feasible, false);
  assert.equal(quote.whyNot, "Mina can start on Thu, Dec 3, 2026, after the deadline, Tue, Dec 1, 2026.");
  // The arbiter takes the request and answers with no deal and a hint, not an error.
  const receipt = await receiptFor(keys, web, minaRequest("logo", "small", "2026-12-01", 1000), {now: evening});
  assert.equal(receipt.outcome, "no-deal");
  assert.deepEqual(receipt.hints.map((hint) => hint.id), ["later-deadline"]);
  // Once it is Dec 2 everywhere, Dec 1 has passed.
  const later = Date.parse("2026-12-02T12:00:00Z");
  assert.equal((await settle(minaRequest("logo", "small", "2026-12-01", 1000), makeDeps(keys, web, {now: later}))).status, 400);
  assert.deepEqual(MemberRules.quote(mina.data, {packageId: "logo", size: "small", deadline: "2026-12-01"}, later), {
    ok: false,
    field: "deadline",
    reason: "The deadline, Tue, Dec 1, 2026, is before today, Wed, Dec 2, 2026.",
  });
});

test("the cap is shared to the cent, and the combinations are the public steps", () => {
  assert.deepEqual(shareCap([140000, 220000], 340000), [132222, 207778]);
  assert.deepEqual(shareCap([100, 100, 100], 200), [67, 67, 66]);
  assert.deepEqual(shareCap([1, 1], 1), [1, 0]);
  const list = combinations({extraDays: 20, upfrontUpToPct: 60, oneRevisionRound: true, showInPortfolio: false});
  assert.deepEqual([...new Set(list.map((combo) => combo.extraDays))], [0, 7, 14]);
  assert.deepEqual([...new Set(list.map((combo) => combo.upfrontPct))], [null, 25, 50]);
  assert.equal(list.length, 3 * 3 * 2);
  assert.deepEqual(list[0], {extraDays: 0, upfrontPct: null, oneRevisionRound: false, showInPortfolio: false, changes: 0});
});

test("the price, worked by hand: halfway, a tie, no step between, and no room", () => {
  // Mina and Tomás at Dec 31 (minimums $1,044 and $2,040). A $4,000 budget needs nothing;
  // the team allows 7.27%; halfway 3.64%: one step, 2.5% off.
  assert.deepEqual(splitPrice([140000, 220000], [104400, 204000], 400000), {basis: "halfway", steps: 1, total: 351000, amounts: [136500, 214500]});
  // A tie: one member who allows exactly 12.5% (JP's $2,142 of $2,448) and a budget that
  // needs nothing. Halfway is 6.25%, as near 5% as 7.5%: the smaller discount, 5%.
  assert.deepEqual(splitPrice([244800], [214200], 300000), {basis: "halfway", steps: 2, total: 232560, amounts: [232560]});
  // No step between 5.56% and 7.27%: the budget is shared.
  assert.deepEqual(splitPrice([140000, 220000], [104400, 204000], 340000), {basis: "budget-shared", steps: null, total: 340000, amounts: [132222, 207778]});
  // The budget needs more than the team allows: nothing works.
  assert.equal(splitPrice([140000, 220000], [104400, 204000], 330000), null);
  // A member with no room (no sealed terms: the minimum is the public quote) allows no
  // discount, so a budget under the public total never works and one over it pays the
  // public quotes.
  assert.equal(splitPrice([140000, 220000], [104400, 220000], 359999), null);
  assert.deepEqual(splitPrice([140000, 220000], [104400, 220000], 360000), {basis: "public-quotes", steps: 0, total: 360000, amounts: [140000, 220000]});
  // A minimum above the public quote counts as the public quote.
  assert.deepEqual(splitPrice([1000], [5000], 2000), {basis: "public-quotes", steps: 0, total: 1000, amounts: [1000]});
  // Rounding. A public quote of $1,000.01 and a minimum of $950.00: the member allows
  // 5,001 / 100,001, just over 5%. A budget of $950.01 needs 5,000 / 100,001, just under 5%.
  // Only 5% lies between. 5% off is $950.0095, rounded up to $950.01: within the budget, and
  // above the minimum.
  assert.deepEqual(splitPrice([100001], [95000], 95001), {basis: "halfway", steps: 2, total: 95001, amounts: [95001]});
  // A budget of $950.00 needs just over 5%, exactly what the member allows: a deal, but no
  // step lies between, so the budget is shared, and the member gets exactly their minimum.
  assert.deepEqual(splitPrice([100001], [95000], 95000), {basis: "budget-shared", steps: null, total: 95000, amounts: [95000]});
});

/**
 * Summarise a deal's members: handle, sealed terms, first start, last finish, public quote
 * and agreed amount.
 *
 * :param receipt: The receipt.
 * :return: One list per member.
 */
function lines(receipt) {
  return receipt.members.map((member) => [member.handle, member.sealedTerms, member.start.date, member.earliestFinish.date, member.publicQuote.display, member.amount.display]);
}

// The two settlement scenes of planning/protocol-v2-proposal.md, section 5. Clock: Mon,
// Jan 4, 2027, 03:00 UTC (noon in Seoul and Tokyo). Team: Mina designs (standard, 20 of her
// hours at 4 a working day: Jan 4 to Fri Jan 8, $1,400), JP builds the front end
// (standard, 34 hours at 7 a working day: 5 working days, $2,448; his own page says it
// starts after design), Aiko writes the Japanese copy (standard, 12 hours at 5 a day: Jan 4
// to Wed Jan 6, $540). Nobody on the team takes the small privacy notice translation. Public
// total $4,388. No rush: every deadline is at least 10 days away, and the rush windows are
// 5 to 7 days.

test("scene A: the front end waits for the design, so the team needs one more week; the arbiter signs", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // JP's front end starts the day after the design is done: notBefore Sat Jan 9, so Mon
  // Jan 11 to Fri Jan 15, past the Thu Jan 14 deadline. One more week (Thu Jan 21) fits.
  // JP has no sealed terms and the total, $4,388, is under the $4,500 cap: public quotes.
  const receipt = await receiptFor(keys, web, sceneRequest("2027-01-14", 4500, {extraDays: 7}), {now: SCENE_NOW});
  assert.equal(receipt.format, "guild-arbiter-receipt/3");
  assert.equal(receipt.outcome, "deal");
  // Rules version 3: JP accepts only his public quote, so the team allows no discount and
  // the deal stays at the public quotes, as in version 2.
  assert.equal(receipt.basis, "public-quotes");
  assert.deepEqual(receipt.discount, {
    pct: 0,
    stepPct: 2.5,
    text: "At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price.",
  });
  assert.deepEqual(receipt.terms.changed, ["deadline"]);
  assert.deepEqual(receipt.terms.deadline, {
    changed: true,
    date: "2027-01-21",
    display: "Thu, Jan 21, 2027",
    requested: {date: "2027-01-14", display: "Thu, Jan 14, 2027"},
  });
  assert.equal(receipt.terms.upfront.changed, false);
  assert.deepEqual(lines(receipt), [
    ["mina", "used", "2027-01-04", "2027-01-08", "$1,400", "$1,400"],
    ["jp", "none", "2027-01-11", "2027-01-15", "$2,448", "$2,448"],
    ["aiko", "used", "2027-01-04", "2027-01-06", "$540", "$540"],
  ]);
  assert.deepEqual(receipt.members[1], {
    site: SCENE_SITES.jp,
    handle: "jp",
    name: "Eddy Lee",
    sample: false,
    sealedTerms: "none",
    packages: [{
      packageId: "frontend",
      size: "standard",
      hours: 34,
      waitsFor: [{packageId: "design", because: ["member-rule"]}],
      start: {date: "2027-01-11", display: "Mon, Jan 11, 2027"},
      earliestFinish: {date: "2027-01-15", display: "Fri, Jan 15, 2027"},
      rush: false,
      publicQuote: {cents: 244800, currency: "USD", display: "$2,448"},
    }],
    hours: 34,
    start: {date: "2027-01-11", display: "Mon, Jan 11, 2027"},
    earliestFinish: {date: "2027-01-15", display: "Fri, Jan 15, 2027"},
    rush: false,
    publicQuote: {cents: 244800, currency: "USD", display: "$2,448"},
    amount: {cents: 244800, currency: "USD", display: "$2,448"},
  });
  assert.deepEqual(receipt.members[0].packages[0].waitsFor, []);
  assert.deepEqual(receipt.members[2].packages[0].waitsFor, []);
  assert.deepEqual(receipt.publicTotal, {cents: 438800, currency: "USD", display: "$4,388"});
  assert.deepEqual(receipt.total, {cents: 438800, currency: "USD", display: "$4,388"});
  assert.deepEqual(receipt.request.scope.map((item) => [item.packageId, item.label, item.follows]), [
    ["design", SCENE_LABELS.design, null],
    ["frontend", SCENE_LABELS.frontend, null],
    ["copy", SCENE_LABELS.copy, null],
    ["translation", SCENE_LABELS.translation, null],
  ]);
  assert.deepEqual(receipt.request.notCovered, ["translation"]);
  assert.deepEqual(receipt.notCovered, [{
    packageId: "translation",
    size: "small",
    label: "Privacy notice in Japanese",
    text: "Not covered: nobody on this team takes the Translation package. It is not part of these terms.",
  }]);
  // The board's follows: "design" as well gives the same receipt; only the reason JP waits
  // and the record of the request change.
  const both = await receiptFor(keys, web, sceneRequest("2027-01-14", 4500, {extraDays: 7}, "design"), {now: SCENE_NOW});
  assert.deepEqual(both.members[1].packages[0].waitsFor, [{packageId: "design", because: ["request", "member-rule"]}]);
  const same = (value) => {
    const copy = structuredClone(value);
    delete copy.id;
    copy.request.scope[1].follows = null;
    copy.members[1].packages[0].waitsFor[0].because = ["member-rule"];
    return copy;
  };
  assert.deepEqual(same(both), same(receipt));
  // With no extension allowed there is no deal. A later deadline would help, and so would
  // leaving out the design (the client supplies it, so JP no longer waits) or the front end.
  const tight = await receiptFor(keys, web, sceneRequest("2027-01-14", 4500), {now: SCENE_NOW});
  assert.equal(tight.outcome, "no-deal");
  assert.deepEqual(tight.hints.map((hint) => [hint.id, hint.packageId]), [
    ["later-deadline", undefined],
    ["smaller-scope", "design"],
    ["smaller-scope", "frontend"],
  ]);
  assert.deepEqual(tight.notCovered, receipt.notCovered);
});

// The tight-budget scenes. JP is the owner, who runs the arbiter, so his page has no sealed
// terms and he accepts only his public quote: a team with JP allows no discount (scene A
// above). These scenes put Tomás on the front end instead, with his sealed sample terms.
// Clock: Mon, Jan 4, 2027, as above. Tomás builds the front end (standard, 40 of his hours
// at 3 a working day: 14 working days, Jan 4 to Thu Jan 21, $2,200; no start rule, and the
// board's follows is null), beside Mina's design ($1,400, done Fri Jan 8) and Aiko's copy
// ($540, done Wed Jan 6). Public total $4,140. Deadline Mon Jan 25: no rush (25 days away;
// Tomás's window is 10). Spare days: Mina 17 (her 7: 10% off), Aiko 19 (her 5: 8% off),
// Tomás 4 (under his 14: none). Each member's minimum at Jan 25, worked by hand:
//   Mina   20 x $58 = $1,160, less 10%: $1,044. She allows 356 / 1,400 = 25.43%.
//   Aiko   12 x $38 = $456, less 8%: $419.52 (22.31%); with 30% or more upfront, less 12%:
//          $401.28 (25.69%).
//   Tomás  40 x $51 = $2,040 (7.27%); with 50% or more upfront, less 5%: $1,938 (11.91%).
// So the team allows 7.27% as asked, and 11.91% at 50% upfront.

test("scene B: the cap is under the public total, and an upfront share makes the deal", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // Cap $3,700 of $4,140: the budget needs 440 / 4,140 = 10.63% off. As asked the team
  // allows 7.27%; 25% upfront is under Tomás's 50%; at 50% it allows 11.91%. No step lies
  // between 10.63% and 11.91% (10% and 12.5% are outside), so the budget is shared: each
  // member gets 3,700 / 4,140 of their public quote: $1,251.21, $1,966.18 and $482.61.
  // Tomás's $1,966.18 is above his $1,938.
  const request = sceneRequest("2027-01-25", 3700, {upfrontUpToPct: 50}, null, "tomas");
  const receipt = await receiptFor(keys, web, request, {now: SCENE_NOW});
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "budget-shared");
  assert.equal(receipt.discount.pct, null);
  assert.deepEqual(receipt.terms.changed, ["upfront"]);
  assert.deepEqual(receipt.terms.upfront, {changed: true, pct: 50, text: "50% of each member's amount is paid before work starts."});
  assert.deepEqual(receipt.terms.deadline, {
    changed: false,
    date: "2027-01-25",
    display: "Mon, Jan 25, 2027",
    requested: {date: "2027-01-25", display: "Mon, Jan 25, 2027"},
  });
  assert.deepEqual(lines(receipt), [
    ["mina", "used", "2027-01-04", "2027-01-08", "$1,400", "$1,251.21"],
    ["tomas", "used", "2027-01-04", "2027-01-21", "$2,200", "$1,966.18"],
    ["aiko", "used", "2027-01-04", "2027-01-06", "$540", "$482.61"],
  ]);
  assert.deepEqual(receipt.members.map((member) => member.amount.cents), [125121, 196618, 48261]);
  assert.deepEqual(receipt.publicTotal, {cents: 414000, currency: "USD", display: "$4,140"});
  assert.deepEqual(receipt.total, {cents: 370000, currency: "USD", display: "$3,700"});
  assert.equal(receipt.notCovered.length, 1);
  // No upfront allowed: no deal, and each kind of change that would help on its own.
  const none = await receiptFor(keys, web, sceneRequest("2027-01-25", 3700, {}, null, "tomas"), {now: SCENE_NOW});
  assert.equal(none.outcome, "no-deal");
  assert.deepEqual(none.hints.map((hint) => [hint.id, hint.packageId]), [
    ["later-deadline", undefined],
    ["larger-budget", undefined],
    ["more-upfront", undefined],
    ["smaller-scope", "design"],
    ["smaller-scope", "frontend"],
    ["smaller-scope", "copy"],
  ]);
  // With JP on the front end (no sealed terms) he takes only his public quote, which the
  // cap's share cannot give, whatever is paid upfront.
  const withJp = await receiptFor(keys, web, sceneRequest("2027-01-18", 3700, {upfrontUpToPct: 50}), {now: SCENE_NOW});
  assert.equal(withJp.outcome, "no-deal");
  assert.deepEqual(withJp.hints.map((hint) => [hint.id, hint.packageId]), [
    ["larger-budget", undefined],
    ["smaller-scope", "design"],
    ["smaller-scope", "frontend"],
  ]);
});

test("a tight budget, settled halfway: $3,800 for the $4,140 team, 10% off every public quote", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // Scene B's team and deadline with a $3,800 budget: it needs 340 / 4,140 = 8.21% off. As
  // asked, Tomás allows 7.27%, so there is no deal without a change; 25% upfront is under
  // Tomás's 50% and Aiko's 30%. At 50% upfront Tomás allows 11.91% (Mina 25.43%, Aiko
  // 25.69%). Halfway is 10.06%; the nearest step is 10%, the one step between (8.21% to
  // 11.91%). 10% off: $1,260, $1,980 and $486, $3,726 in all, $74 under the budget.
  // Tomás's $1,980 is above his $1,938. Rules version 2 would have signed exactly $3,800,
  // so the members would have learned the budget.
  const receipt = await receiptFor(keys, web, sceneRequest("2027-01-25", 3800, {upfrontUpToPct: 50}, null, "tomas"), {now: SCENE_NOW});
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "halfway");
  assert.deepEqual(receipt.discount, {
    pct: 10,
    stepPct: 2.5,
    text: "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 10% off every public quote.",
  });
  assert.deepEqual(receipt.terms.changed, ["upfront"]);
  assert.equal(receipt.terms.upfront.pct, 50);
  assert.deepEqual(lines(receipt), [
    ["mina", "used", "2027-01-04", "2027-01-08", "$1,400", "$1,260"],
    ["tomas", "used", "2027-01-04", "2027-01-21", "$2,200", "$1,980"],
    ["aiko", "used", "2027-01-04", "2027-01-06", "$540", "$486"],
  ]);
  assert.deepEqual(receipt.total, {cents: 372600, currency: "USD", display: "$3,726"});
  // A larger budget moves the price up by about half as much, a step at a time. At $4,000
  // no change is needed: the budget needs 140 / 4,140 = 3.38%, Tomás allows 7.27% as asked,
  // and 5% is the one step between. 5% off: $3,933, Tomás $2,090 (his minimum is $2,040).
  // From the receipt the client can tell only that the team allows from 5% to under 7.5%.
  const more = await receiptFor(keys, web, sceneRequest("2027-01-25", 4000, {upfrontUpToPct: 50}, null, "tomas"), {now: SCENE_NOW});
  assert.deepEqual(more.terms.changed, []);
  assert.equal(more.discount.pct, 5);
  assert.equal(more.members[1].amount.display, "$2,090");
  assert.equal(more.total.display, "$3,933");
  // With a budget that needs nothing ($4,500), halfway between 0% and 7.27% is 3.64%,
  // nearer 2.5% than 5%: 2.5% off $4,140 is $4,036.50 ($1,365, $2,145 and $526.50).
  const ample = await receiptFor(keys, web, sceneRequest("2027-01-25", 4500, {}, null, "tomas"), {now: SCENE_NOW});
  assert.equal(ample.basis, "halfway");
  assert.equal(ample.discount.text, "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 2.5% off every public quote.");
  assert.deepEqual(lines(ample).map((line) => [line[0], line[1], line[5]]), [["mina", "used", "$1,365"], ["tomas", "used", "$2,145"], ["aiko", "used", "$526.50"]]);
  assert.equal(ample.total.display, "$4,036.50");
});

test("worked by hand: dating the front end after the design takes away Tomás's spare-days discount", async () => {
  const tomas = await sample("tomas");
  const member = {terms: tomas.terms};
  const plain = {deadline: "2027-02-08", upfrontPct: null, oneRevisionRound: false, showInPortfolio: false};
  const quote = (notBefore) => MemberRules.quote(tomas.data, {packageId: "frontend", size: "standard", deadline: "2027-02-08", notBefore: notBefore}, SCENE_NOW);
  // Tomás's sample terms: $51 an hour at the lowest, 10% off with 14 or more spare days, 5%
  // off with 50% or more upfront. 40 hours x $51 = $2,040. Deadline Mon Feb 8, no rush.
  // Dated as rules version 1 did, ignoring the order: done Thu Jan 21, 18 spare days, 10%
  // off: $1,836.
  assert.equal(quote(null).earliestFinish.date, "2027-01-21");
  assert.equal(minimumCents(member, [{quote: quote(null)}], plain), 183600);
  // Dated after the design (the board's follows): from Mon Jan 11, done Thu Jan 28, 11
  // spare days, no discount: $2,040.
  assert.equal(quote("2027-01-09").earliestFinish.date, "2027-01-28");
  assert.equal(minimumCents(member, [{quote: quote("2027-01-09")}], plain), 204000);
  // 25% upfront is under his 50%; 50% gives 5% off: $1,938.
  assert.equal(minimumCents(member, [{quote: quote("2027-01-09")}], Object.assign({}, plain, {upfrontPct: 25})), 204000);
  assert.equal(minimumCents(member, [{quote: quote("2027-01-09")}], Object.assign({}, plain, {upfrontPct: 50})), 193800);
  // With no sealed terms the minimum is the public quote, as for JP.
  assert.equal(minimumCents({terms: null}, [{quote: quote("2027-01-09")}], plain), 220000);
  assert.equal((await sample("jp")).terms, null);
});

test("a package nobody takes adds nothing: the same amounts and dates as leaving it out, and it is listed", async () => {
  const keys = await makeKeys();
  // Tomás is real here, so the question limit applies to this team (a team of samples is exempt).
  const web = await sceneWeb(keys, {tomas: {data: {sample: false}}});
  const attempts = new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000});
  const withIt = sceneRequest("2027-01-25", 3700, {upfrontUpToPct: 50}, null, "tomas");
  const first = await settle(withIt, makeDeps(keys, web, {now: SCENE_NOW, attempts: attempts}), {caller: "client"});
  assert.equal(first.status, 200);
  const without = sceneRequest("2027-01-25", 3700, {upfrontUpToPct: 50}, null, "tomas");
  without.scope = without.scope.filter((item) => item.packageId !== "translation");
  delete without.notCovered;
  const plain = await receiptFor(keys, web, without, {now: SCENE_NOW});
  const covered = first.body.receipt;
  for (const key of ["outcome", "basis", "discount", "terms", "members", "publicTotal", "total"]) {
    assert.deepEqual(covered[key], plain[key], key);
  }
  assert.equal(covered.notCovered.length, 1);
  assert.deepEqual(plain.notCovered, []);
  // The attempt limit counts the kinds the team takes, so listing a package as not
  // covered is the same team and the same kinds: the second try is the same attempt.
  const again = await settle(without, makeDeps(keys, web, {now: SCENE_NOW, attempts: attempts}), {caller: "client"});
  assert.equal(again.status, 429);
});

test("a member's start rule applies only when the kind it waits for is in the job", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // JP alone: design is not in the job, so his front end starts at once, Mon Jan 4.
  const receipt = await receiptFor(keys, web, {
    scope: [{packageId: "frontend", size: "standard", label: "Landing page build"}],
    deadline: "2027-01-14",
    team: [{site: SCENE_SITES.jp, packages: ["frontend"]}],
    mandate: {budgetCap: {amount: 4000, currency: "USD"}},
  }, {now: SCENE_NOW});
  assert.deepEqual(lines(receipt), [["jp", "none", "2027-01-04", "2027-01-08", "$2,448", "$2,448"]]);
  assert.deepEqual(receipt.members[0].packages[0].waitsFor, []);
});

test("order the arbiter cannot date: packages that wait for each other, or for one nobody takes", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const attempts = new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000});
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: attempts});
  // The board says design follows the front end; JP's page says his front end starts after
  // design.
  const loop = sceneRequest("2027-01-28", 4500);
  loop.scope[0].follows = "frontend";
  let result = await settle(loop, deps, {caller: "client"});
  assert.equal(result.status, 422);
  assert.deepEqual(result.body.error, {
    code: "order-loop",
    message: "Design and Front-end development wait for each other (Design: the request; Front-end development: Eddy's start rule).",
  });
  // Nobody on the team takes design, and JP's front end starts after it.
  const noDesign = sceneRequest("2027-01-28", 4500);
  noDesign.notCovered = ["design", "translation"];
  noDesign.team = noDesign.team.slice(1);
  result = await settle(noDesign, deps, {caller: "client"});
  assert.equal(result.status, 422);
  assert.deepEqual(result.body.error, {
    code: "waits-for-uncovered",
    message: "Front-end development waits for Design (Eddy's start rule), which nobody on this team takes. Find a member for Design, or remove the wait.",
  });
  // The board says the copy follows the translation, which nobody takes.
  const afterTranslation = sceneRequest("2027-01-28", 4500);
  afterTranslation.scope[2].follows = "translation";
  result = await settle(afterTranslation, deps, {caller: "client"});
  assert.equal(result.body.error.code, "waits-for-uncovered");
  assert.equal(result.body.error.message, "Copywriting waits for Translation (the request), which nobody on this team takes. Find a member for Translation, or remove the wait.");
  // None of these refusals counted as an attempt: the one allowed is still there.
  assert.equal((await settle(sceneRequest("2027-01-28", 4500), deps, {caller: "client"})).status, 200);
});

test("v2 requests the arbiter refuses: notCovered, follows and labels", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: SCENE_NOW});
  const change = (edit) => {
    const request = sceneRequest("2027-01-28", 4500);
    edit(request);
    return request;
  };
  const cases = [
    [change((r) => { delete r.notCovered; }), "Nobody on the team takes translation. List it in \"notCovered\" to settle without it."],
    [change((r) => { r.notCovered = ["logo"]; }), "\"notCovered\" must list package ids from the scope, once each."],
    [change((r) => { r.notCovered = ["translation", "translation"]; }), "\"notCovered\" must list package ids from the scope, once each."],
    [change((r) => { r.notCovered = "translation"; }), "\"notCovered\" must list package ids from the scope, once each."],
    [change((r) => { r.notCovered = ["translation", "copy"]; }), "copy is listed in \"notCovered\", and a member takes it."],
    [change((r) => { r.scope[1].follows = "frontend"; }), "\"follows\" on frontend must be the kind of another package in the scope, or null."],
    [change((r) => { r.scope[1].follows = "logo"; }), "\"follows\" on frontend must be the kind of another package in the scope, or null."],
    [change((r) => { r.scope[1].follows = 7; }), "\"follows\" on frontend must be the kind of another package in the scope, or null."],
    [change((r) => { r.scope[0].follows = "frontend"; r.scope[1].follows = "copy"; r.scope[2].follows = "design"; }), "\"follows\" makes design, frontend and copy wait for each other."],
  ];
  const labelMessage = (id) => `The label of ${id} must be 1 to 60 characters on one line, with no digit and no currency sign.`;
  for (const label of ["Landing page v2", "Landing page for $", "Landing page for €", "Page ٣", "x".repeat(61), "  ", "", "Two\nlines", 5]) {
    cases.push([change((r) => { r.scope[0].label = label; }), labelMessage("design")]);
  }
  for (const [request, message] of cases) {
    const result = await settle(request, deps);
    assert.equal(result.status, 400, JSON.stringify(request.scope));
    assert.deepEqual(result.body.error, {code: "bad-request", message: message});
  }
  // A label at the limit, in any script, is fine; null is the same as none.
  const ok = change((r) => { r.scope[0].label = "x".repeat(60); r.scope[1].label = "Page d'accueil, été"; r.scope[2].label = null; });
  const receipt = await receiptFor(keys, web, ok, {now: SCENE_NOW});
  assert.deepEqual(receipt.request.scope.map((item) => item.label), ["x".repeat(60), "Page d'accueil, été", null, SCENE_LABELS.translation]);
});

test("a package one of the member's labelRules rules out by its label is refused, as their own site refuses it (QA T41-T43, defect 1)", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const aiko = await sample("aiko");
  const LEGAL = "I don't translate legal or medical text.";
  // QA's request (qa/T41-T43/arbiter-aiko-legal-receipt.json), straight to the arbiter
  // without the desk: Aiko takes the copy and the privacy notice translation.
  const request = (translationLabel, copyLabel = SCENE_LABELS.copy) => ({
    scope: [
      {packageId: "copy", size: "standard", label: copyLabel, follows: null},
      {packageId: "translation", size: "small", label: translationLabel, follows: null},
    ],
    notCovered: [],
    deadline: "2027-01-28",
    team: [{site: SCENE_SITES.aiko, packages: ["copy", "translation"]}],
    mandate: {budgetCap: {amount: 4500, currency: "USD"}},
  });
  // Her own site refuses it, by the same rules module and the same label.
  const own = MemberRules.quote(aiko.data, {packageId: "translation", size: "small", label: SCENE_LABELS.translation, deadline: "2027-01-28"}, SCENE_NOW);
  assert.equal(own.ok, false);
  assert.equal(own.rule, LEGAL);
  const attempts = new MemoryAttemptCounter({limit: 1});
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: attempts});
  const refused = await settle(request(SCENE_LABELS.translation), deps, {caller: "client"});
  assert.equal(refused.status, 422);
  assert.deepEqual(refused.body, {error: {
    code: "member-refuses",
    message: `Aiko's site refuses the Translation package "Privacy notice in Japanese": ${own.reason}`,
    member: "aiko",
    packageId: "translation",
    rule: LEGAL,
  }});
  assert.equal(own.reason, "Aiko's working rule \"I don't translate legal or medical text.\" rules out this work: its label names \"privacy\".");
  // Any case and any of the rule's words: "Terms of use" names "terms".
  assert.equal((await settle(request("Terms of use in Japanese"), deps, {caller: "client"})).body.error.rule, LEGAL);
  // Her copy is in Japanese only, however a label writes another language: her word list has no
  // brackets, and a sheet for "One-page gym site copy (English) in Japanese" was once signed.
  for (const label of ["One-page gym site copy (English)", "One-page gym site copy (English) in Japanese", "Bilingual website copy", "Website copy - EN"]) {
    const other = await settle(request("Product page in Japanese", label), deps, {caller: "client"});
    assert.deepEqual([other.status, other.body.error.code, other.body.error.rule], [422, "member-refuses", "I write copy in Japanese only."], label);
  }
  // The refusals counted as no attempt. The same request with another label settles,
  // and so does one with no label: nothing is refused for a label not given.
  const settled = await settle(request("Product page in Japanese"), deps, {caller: "client"});
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal((await verifyReceipt(settled.body, keys.keySet)).ok, true);
  const receipt = settled.body.receipt;
  assert.equal(receipt.outcome, "deal");
  assert.deepEqual(receipt.request.scope.map((item) => item.label), [SCENE_LABELS.copy, "Product page in Japanese"]);
  assert.equal((await receiptFor(keys, web, request(null), {now: SCENE_NOW})).outcome, "deal");
  // A rule covers only its own kinds: hers covers translation, so copy labelled with one
  // of its words is not refused by it.
  assert.equal((await receiptFor(keys, web, request("Product page in Japanese", "Privacy page copy"), {now: SCENE_NOW})).outcome, "deal");
});

test("a member page's startsAfter is checked like the rest of member.json", async () => {
  const keys = await makeKeys();
  const jp = await sample("jp");
  const request = {
    scope: [{packageId: "frontend", size: "standard"}],
    deadline: "2027-01-28",
    team: [{site: SCENE_SITES.jp, packages: ["frontend"]}],
    mandate: {budgetCap: {amount: 4000, currency: "USD"}},
  };
  const withRule = async (startsAfter) => {
    const data = structuredClone(jp.data);
    data.packages[0].startsAfter = startsAfter;
    const web = new FakeWeb();
    await web.publish(SCENE_SITES.jp, data, null, keys);
    return settle(request, makeDeps(keys, web, {now: SCENE_NOW}));
  };
  for (const startsAfter of ["design", ["frontend"], ["design", "design"], ["painting"], [null], {design: true}, ["design", "logo", "backend", "copy", "translation", "illustration", "frontend"]]) {
    const result = await withRule(startsAfter);
    assert.equal(result.status, 422, JSON.stringify(startsAfter));
    assert.equal(result.body.error.code, "member-data-invalid");
    assert.match(result.body.error.message, /package "frontend" must give "startsAfter" as a list of other kinds from the shared table, once each\.$/);
  }
  // An empty list means none, as does no field.
  assert.equal((await withRule([])).status, 200);
  assert.equal((await withRule(["design", "logo", "backend", "copy", "translation", "illustration"])).status, 200);
});

/**
 * The deps with every settlement limit at its real value (policy.js), as server.mjs makes
 * them.
 *
 * :param keys: The arbiter keys.
 * :param web: The member sites.
 * :return: The deps.
 */
function limitedDeps(keys, web) {
  return Object.assign(makeDeps(keys, web, {now: SCENE_NOW, attempts: new MemoryAttemptCounter({limit: ATTEMPT_LIMIT, windowMs: 24 * 3600000})}), {
    callerAttempts: new MemoryAttemptCounter({limit: CALLER_LIMIT, windowMs: 3600000}),
    sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000}),
    globalAttempts: new MemoryAttemptCounter({limit: GLOBAL_LIMIT, windowMs: 3600000}),
  });
}

/**
 * Ask Mina alone SELLER_LIMIT different questions, as QA T40b's repro does
 * (qa/T40b/seller-limit.mjs): from 34 addresses, 3 each, changing only the budget.
 *
 * :param deps: The deps.
 * :return: The statuses, in order.
 */
async function askMinaFromManyAddresses(deps) {
  const statuses = [];
  for (let index = 0; index < SELLER_LIMIT; index += 1) {
    const address = Math.floor(index / 3);
    const answer = await settle({
      scope: [{packageId: "design", size: "standard"}],
      deadline: "2027-02-15",
      team: [{site: SCENE_SITES.mina, packages: ["design"]}],
      mandate: {budgetCap: {amount: 1000 + index, currency: "USD"}, canGive: {}},
    }, deps, {caller: `attacker-${address}`});
    statuses.push(answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
  }
  return statuses;
}

test("a team of sample members only is not held to the per-seller or per-address question limits (QA T40b, defect 1)", async () => {
  const keys = await makeKeys();
  assert.equal(SELLER_LIMIT, 100);
  // Sample members: 100 different questions to Mina from 34 addresses, then a new
  // visitor's scene A on the desk still settles, and nothing was counted against anyone.
  const deps = limitedDeps(keys, await sceneWeb(keys));
  assert.deepEqual(await askMinaFromManyAddresses(deps), Array(SELLER_LIMIT).fill(200));
  const scene = await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), deps, {caller: "judge"});
  assert.equal(scene.status, 200, JSON.stringify(scene.body));
  assert.equal(scene.body.receipt.outcome, "deal");
  assert.equal(deps.sellerAttempts.attempts.size, 0, "nothing is counted against a sample member");
  assert.equal(deps.attempts.attempts.size, 0, "nothing is counted against a sample team");
  // The same address may ask the sample team more than ATTEMPT_LIMIT different questions.
  for (let index = 0; index <= ATTEMPT_LIMIT; index += 1) {
    assert.equal((await settle(sceneRequest("2027-01-14", 4500 - index, {extraDays: 7}), deps, {caller: "visitor"})).status, 200, String(index));
  }
  // The per-address hourly limit still applies to a sample team.
  const hourly = Object.assign(limitedDeps(keys, await sceneWeb(keys)), {callerAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.equal((await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), hourly, {caller: "v"})).status, 200);
  assert.equal((await settle(sceneRequest("2027-01-14", 4499, {extraDays: 7}), hourly, {caller: "v"})).body.error.code, "too-many-attempts");
  // And so does the global limit.
  const busy = Object.assign(limitedDeps(keys, await sceneWeb(keys)), {globalAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.equal((await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), busy, {caller: "a"})).status, 200);
  assert.equal((await settle(sceneRequest("2027-01-14", 4499, {extraDays: 7}), busy, {caller: "b"})).body.error.code, "too-busy");
});

test("one real member on the team: the per-seller limit refuses the 101st different question, as before", async () => {
  const keys = await makeKeys();
  // Mina is real here; JP and Aiko are samples. Scene A is the 101st question to Mina.
  const deps = limitedDeps(keys, await sceneWeb(keys, {mina: {data: {sample: false}}}));
  assert.deepEqual(await askMinaFromManyAddresses(deps), Array(SELLER_LIMIT).fill(200));
  const scene = await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), deps, {caller: "judge"});
  assert.equal(scene.status, 429);
  assert.equal(scene.body.error.code, "seller-limit");
  assert.match(scene.body.error.message, /^Mina has been asked as many different questions today as the arbiter allows for one seller, from all callers together\./);
  // A question already asked is still answered.
  const again = await settle({
    scope: [{packageId: "design", size: "standard"}],
    deadline: "2027-02-15",
    team: [{site: SCENE_SITES.mina, packages: ["design"]}],
    mandate: {budgetCap: {amount: 1000, currency: "USD"}, canGive: {}},
  }, deps, {caller: "attacker-0"});
  assert.equal(again.status, 200);
  // The per-address question limit applies to a mixed team too.
  const perAddress = limitedDeps(keys, await sceneWeb(keys, {mina: {data: {sample: false}}}));
  for (let index = 0; index < ATTEMPT_LIMIT; index += 1) {
    assert.equal((await settle(sceneRequest("2027-01-14", 4500 - index, {extraDays: 7}), perAddress, {caller: "visitor"})).status, 200, String(index));
  }
  assert.equal((await settle(sceneRequest("2027-01-14", 4400, {extraDays: 7}), perAddress, {caller: "visitor"})).body.error.code, "too-many-attempts");
});

/**
 * A request for JP alone: the standard front end (protocol v1), due Feb 15, 2027.
 *
 * :param cap: The budget cap, in dollars.
 * :return: The request body.
 */
function jpRequest(cap) {
  return {
    scope: [{packageId: "frontend", size: "standard"}],
    deadline: "2027-02-15",
    team: [{site: SCENE_SITES.jp, packages: ["frontend"]}],
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
  };
}

/**
 * A request for JP and Aiko: the standard front end and copy (protocol v1), due Feb 15, 2027.
 *
 * :param cap: The budget cap, in dollars.
 * :return: The request body.
 */
function jpAikoRequest(cap) {
  return {
    scope: [{packageId: "frontend", size: "standard"}, {packageId: "copy", size: "standard"}],
    deadline: "2027-02-15",
    team: [{site: SCENE_SITES.jp, packages: ["frontend"]}, {site: SCENE_SITES.aiko, packages: ["copy"]}],
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
  };
}

/**
 * Send requests and return their statuses, or "status code" for a refusal.
 *
 * :param deps: The deps.
 * :param requests: [[request, caller]].
 * :return: The statuses, in order.
 */
async function statusesOf(deps, requests) {
  const statuses = [];
  for (const [request, caller] of requests) {
    const answer = await settle(request, deps, {caller: caller});
    statuses.push(answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
  }
  return statuses;
}

test("T52: a real member with no sealed terms on a team of samples (JP after T29) is held to no question limit and counted nowhere", async () => {
  const keys = await makeKeys();
  const deps = limitedDeps(keys, await sceneWeb(keys, {jp: {data: {sample: false}}}));
  // One address asks scene A's team more than ATTEMPT_LIMIT different questions: all settle.
  for (let index = 0; index <= ATTEMPT_LIMIT + 1; index += 1) {
    const answer = await settle(sceneRequest("2027-01-14", 4500 - index, {extraDays: 7}), deps, {caller: "judge"});
    assert.equal(answer.status, 200, `question ${index + 1}: ${JSON.stringify(answer.body)}`);
    assert.equal(answer.body.receipt.members.find((member) => member.handle === "jp").sealedTerms, "none");
  }
  // JP alone, SELLER_LIMIT + 1 different questions from many addresses: all settle.
  const many = [];
  for (let index = 0; index <= SELLER_LIMIT; index += 1) {
    many.push([jpRequest(2000 + index), `attacker-${Math.floor(index / 3)}`]);
  }
  assert.deepEqual(await statusesOf(deps, many), Array(SELLER_LIMIT + 1).fill(200));
  assert.equal(deps.attempts.attempts.size, 0, "no per-address question is recorded");
  assert.equal(deps.sellerAttempts.attempts.size, 0, "JP, Mina and Aiko are never counted per seller");
  // The per-address hourly limit still applies: the 31st settlement in an hour is refused.
  const hourly = limitedDeps(keys, await sceneWeb(keys, {jp: {data: {sample: false}}}));
  const thirtyOne = Array.from({length: CALLER_LIMIT + 1}, (unused, index) => [jpRequest(3000 + index), "visitor"]);
  const statuses = await statusesOf(hourly, thirtyOne);
  assert.deepEqual(statuses.slice(0, CALLER_LIMIT), Array(CALLER_LIMIT).fill(200));
  assert.equal(statuses[CALLER_LIMIT], "429 too-many-attempts");
  const refused = await settle(jpRequest(4000), hourly, {caller: "visitor"});
  assert.match(refused.body.error.message, /^Too many settlements from this address\. Try again after /);
  // And so does the global limit.
  const busy = Object.assign(limitedDeps(keys, await sceneWeb(keys, {jp: {data: {sample: false}}})), {globalAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.deepEqual(await statusesOf(busy, [[jpRequest(2000), "a"], [jpRequest(2001), "b"]]), [200, "503 too-busy"]);
});

test("T52: a real unsealed member with a real sealed member: the per-address limit applies to the whole team; only the sealed member is counted per seller", async () => {
  const keys = await makeKeys();
  const changes = {jp: {data: {sample: false}}, mina: {data: {sample: false}}};
  const deps = limitedDeps(keys, await sceneWeb(keys, changes));
  for (let index = 0; index < ATTEMPT_LIMIT; index += 1) {
    assert.equal((await settle(sceneRequest("2027-01-14", 4500 - index, {extraDays: 7}), deps, {caller: "judge"})).status, 200, String(index));
  }
  const fourth = await settle(sceneRequest("2027-01-14", 4400, {extraDays: 7}), deps, {caller: "judge"});
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.error.code, "too-many-attempts");
  assert.match(fourth.body.error.message, /^This team has already been asked 3 different questions about these kinds of work in 24 hours\./);
  assert.deepEqual([...deps.sellerAttempts.attempts.keys()], ["seller:mina"], "only Mina is counted per seller");
  // The 101st different question to Mina is refused, on her own or on the team.
  const full = limitedDeps(keys, await sceneWeb(keys, changes));
  assert.deepEqual(await askMinaFromManyAddresses(full), Array(SELLER_LIMIT).fill(200));
  const scene = await settle(sceneRequest("2027-01-14", 4500, {extraDays: 7}), full, {caller: "judge"});
  assert.equal(scene.status, 429);
  assert.equal(scene.body.error.code, "seller-limit");
  assert.match(scene.body.error.message, /^Mina has been asked as many different questions today/);
  // A team of JP and a sample still settles that day, as often as anyone asks: nobody can
  // use JP up by asking about Mina's team.
  const after = [];
  for (let index = 0; index <= ATTEMPT_LIMIT; index += 1) {
    after.push([jpAikoRequest(5000 + index), "judge"]);
  }
  assert.deepEqual(await statusesOf(full, after), Array(ATTEMPT_LIMIT + 1).fill(200));
  assert.deepEqual([...full.sellerAttempts.attempts.keys()], ["seller:mina"]);
});

test("T52: the hint that leaves out the unsealed member's package reads the others' sealed terms, so that team stays limited", async () => {
  const keys = await makeKeys();
  // JP (real, no sealed terms) builds the front end alone; Mina is real and sealed here.
  const team = async (minaFloor) => {
    const web = new FakeWeb();
    for (const handle of ["mina", "jp", "aiko"]) {
      const person = await sample(handle);
      if (handle !== "aiko") {
        person.data.sample = false;
      }
      if (handle === "mina" && minaFloor !== null) {
        person.terms.floorRate.amount = minaFloor;
      }
      await web.publish(SCENE_SITES[handle], person.data, person.terms, keys);
    }
    return web;
  };
  const hintsAt = async (web, cap) => {
    const answer = await settle(sceneRequest("2027-01-14", cap, {extraDays: 7}), makeDeps(keys, web, {now: SCENE_NOW}), {caller: "probe"});
    assert.equal(answer.body.receipt.outcome, "no-deal");
    return answer.body.receipt.hints.map((hint) => (hint.packageId ? `${hint.id}:${hint.packageId}` : hint.id));
  };
  // At $1,700, whether leaving out JP's front end "might make a deal possible" depends on
  // Mina's sealed floor alone ($58 an hour: yes; $70, her public rate: no). JP's public
  // quote and Aiko's are the same in both. This is the one leak the per-request test guards.
  assert.deepEqual(await hintsAt(await team(null), 1700), ["larger-budget", "smaller-scope:frontend"]);
  assert.deepEqual(await hintsAt(await team(70), 1700), ["larger-budget"]);
  // So the team is held to the per-address limit, unsealed JP and all.
  const deps = limitedDeps(keys, await team(null));
  const probes = [1700, 1690, 1680, 1670].map((cap) => [sceneRequest("2027-01-14", cap, {extraDays: 7}), "prober"]);
  assert.deepEqual(await statusesOf(deps, probes), [200, 200, 200, "429 too-many-attempts"]);
});

test("T52: a real member whose terms are sealed to another arbiter is not guarded; sealed here, it is", async () => {
  const keys = await makeKeys();
  const other = await makeKeys();
  const mina = await sample("mina");
  mina.data.sample = false;
  const web = new FakeWeb();
  await web.publish(MINA, mina.data, mina.terms, other);
  const deps = Object.assign(makeDeps(keys, web, {attempts: new MemoryAttemptCounter({limit: ATTEMPT_LIMIT, windowMs: 24 * 3600000})}), {
    sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000}),
  });
  const ask = (cap) => [minaRequest("design", "standard", "2026-12-31", cap), "client-a"];
  assert.deepEqual(await statusesOf(deps, [ask(1000), ask(1100), ask(1200), ask(1300), ask(1400)]), [200, 200, 200, 200, 200]);
  assert.equal(deps.attempts.attempts.size, 0);
  assert.equal(deps.sellerAttempts.attempts.size, 0);
  // Mina seals her terms to this arbiter: from then on she is guarded.
  await web.publish(MINA, mina.data, mina.terms, keys);
  assert.deepEqual(await statusesOf(deps, [ask(1000), ask(1100), ask(1200), ask(1300)]), [200, 200, 200, "429 too-many-attempts"]);
  assert.deepEqual([...deps.sellerAttempts.attempts.keys()], ["seller:mina"]);
});

test("receipt /3, byte for byte: the canonical JSON of seven answers equals the pinned bytes, but for Mina's rule on payment (QA T40b, defect 4; p56)", async () => {
  const pinned = JSON.parse(await readFile(new URL("fixtures/receipt-v3-pinned.json", import.meta.url), "utf8"));
  const keys = await makeKeys();
  const scene = await sceneWeb(keys);
  const {web: pair} = await sampleWeb(keys);
  const refused = sceneRequest("2027-01-14", 4500, {extraDays: 7});
  refused.notCovered = [];
  refused.team[2].packages.push("translation");
  const cases = {
    "scene-a": [scene, SCENE_NOW, sceneRequest("2027-01-14", 4500, {extraDays: 7})],
    "scene-b": [scene, SCENE_NOW, sceneRequest("2027-01-25", 3700, {upfrontUpToPct: 50}, null, "tomas")],
    "halfway": [pair, NOW, teamRequest("2026-12-31", 3800)],
    "no-deal": [pair, NOW, teamRequest("2026-12-31", 2500, {extraDays: 14, upfrontUpToPct: 50})],
    "refused-label": [scene, SCENE_NOW, refused],
    "refused-currency": [pair, NOW, Object.assign(teamRequest("2026-12-31", 3600), {mandate: {budgetCap: {amount: 3600, currency: "EUR"}}})],
    "bad-request": [pair, NOW, Object.assign(teamRequest("2026-12-31", 3600), {deadline: "soon"})],
  };
  assert.deepEqual(Object.keys(cases), Object.keys(pinned));
  for (const [name, [web, now, request]] of Object.entries(cases)) {
    const answer = await settle(request, makeDeps(keys, web, {now: now}), {caller: "pin"});
    assert.equal(answer.status, pinned[name].status, name);
    if (answer.status === 200) {
      // Her rule goes with her part of every deal, and it moves no amount, date or term.
      const {receipt, conditions} = await withoutConditions(answer.body.receipt);
      assert.deepEqual(conditions, answer.body.receipt.outcome === "deal" ? [["mina", "design", MINA_PAYS]] : [], name);
      assert.equal(canonicalJson(receipt), pinned[name].canonical, name);
      // The rest of the answer is the signature over exactly those bytes, and nothing else.
      assert.deepEqual(Object.keys(answer.body).sort(), ["receipt", "signature"], name);
      assert.deepEqual(Object.keys(answer.body.signature).sort(), ["alg", "kid", "value"], name);
      assert.equal(answer.body.signature.kid, keys.signing.kid, name);
      assert.equal((await verifyReceipt(answer.body, keys.keySet)).ok, true, name);
    } else {
      assert.equal(canonicalJson(answer.body), pinned[name].canonical, name);
    }
  }
});
