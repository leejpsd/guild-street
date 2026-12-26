// POST /deal (rules version 4, receipt /4), POST /quote and POST /check-seller, worked by
// hand on the two sample sellers of planning/arbiter-service-design.md, section 2.8, and on
// the sample Guild Street members.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
//
// Harbor Inn (offer, EUR): room-night EUR 120 (x2), breakfast EUR 14 (x4): EUR 296 public.
//   Sealed floors EUR 104 and EUR 12: EUR 256. Concessions: 4% with 100% upfront, 6% for a
//   non-refundable payment. Terms listed: upfront, nonRefundable.
// Lantern Walks (offer, EUR): harbor-walk EUR 30 (x2): EUR 60 public. Sealed floor EUR 26:
//   EUR 52. Concession: 5% with 50% or more upfront. Terms listed: upfront.
// Public total EUR 356. What the sellers allow, by terms:
//   as asked: Harbor Inn 40 / 296 = 13.51%, Lantern Walks 8 / 60 = 13.33%: 13.33%;
//   50% or 75% upfront: Lantern Walks EUR 49.40, 17.67%; Harbor Inn still 13.51%;
//   100% upfront: Harbor Inn EUR 245.76, 16.97%; Lantern Walks 17.67%: 16.97%.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { SELLER_LIMIT, SELLER_WINDOW_HOURS } from "../src/policy.js";
import { checkSeller, deal, guardedSeller, quoteSellers, sampleOnly } from "../src/deal.js";
import { settle } from "../src/settle.js";
import { canonicalJson, verifyReceipt } from "../src/verify.js";
import * as helpers from "./helpers.mjs";
import {
  exampleDeal,
  FakeWeb,
  HARBOR,
  LANTERN,
  makeDeps,
  makeKeys,
  MINA,
  MINA_PAYS,
  NOW,
  sample,
  SCENE_LABELS,
  SCENE_NOW,
  SCENE_SITES,
  sceneWeb,
  sellerWeb,
  teamRequest,
  TOMAS,
  withoutConditions,
} from "./helpers.mjs";
import { receiptV4Cases } from "./receipt-v4-cases.mjs";

/**
 * The two sample sellers with "sample": false, for the tests of the limits on different
 * questions, which count only sellers that are real and sealed to this arbiter (core.js,
 * guardedSeller). Both publish sealed terms.
 */
const REAL_SELLERS = {"harbor-inn": {offer: {sample: false}}, "lantern-walks": {offer: {sample: false}}};

/**
 * Settle a deal and return the receipt, checking the signature.
 *
 * :param keys: The arbiter keys.
 * :param web: The sellers' sites.
 * :param request: The request.
 * :param options: Options for makeDeps.
 * :return: The receipt.
 */
async function receiptFor(keys, web, request, options = {}) {
  const result = await deal(request, makeDeps(keys, web, options), {caller: "test"});
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal((await verifyReceipt(result.body, keys.keySet)).ok, true);
  return result.body.receipt;
}

/**
 * The amounts of a deal, as displayed.
 *
 * :param receipt: The receipt.
 * :return: [[id, amount display, public price display]].
 */
function amounts(receipt) {
  return receipt.sellers.map((seller) => [seller.id, seller.amount.display, seller.publicQuote.display]);
}

test("the worked example (design 2.8), to the cent: EUR 305 with up to 100% upfront settles at 15% off, EUR 302.60", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  // EUR 305 needs 51 / 356 = 14.33% off. As asked the sellers allow 13.33%: no deal. 25% upfront
  // is under both sellers' thresholds; 50% and 75% satisfy Lantern Walks but not Harbor Inn, so
  // the sellers still allow 13.51%. At 100% they allow 16.97%. Halfway is 15.65%; the nearest
  // step is 15%, the one step between. 15% off EUR 356 is EUR 302.60: EUR 251.60 and EUR 51.
  const receipt = await receiptFor(keys, web, exampleDeal(305, {upfront: {upToPct: 100}}, {nonce: "Zt3c0rV9mQ1x"}));
  assert.equal(receipt.format, "guild-arbiter-receipt/4");
  assert.equal(receipt.rulesVersion, "4");
  assert.equal(receipt.rules, "http://arbiter.test/rules");
  assert.equal(receipt.issuedAt, new Date(NOW).toISOString());
  assert.deepEqual(receipt.request, {
    deadline: null,
    nonce: "Zt3c0rV9mQ1x",
    sellers: [
      {site: HARBOR, id: "harbor-inn", items: [{id: "room-night", quantity: 2}, {id: "breakfast", quantity: 4}]},
      {site: LANTERN, id: "lantern-walks", items: [{id: "harbor-walk", quantity: 2}]},
    ],
  });
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.basis, "halfway");
  assert.deepEqual(receipt.discount, {
    pct: 15,
    stepPct: 2.5,
    text: "Settled halfway between the discount the budget needed and the most the sellers' own terms allow, in steps of 2.5%: 15% off every public price.",
  });
  assert.deepEqual(receipt.terms, {
    changed: ["upfront"],
    deadline: null,
    upfront: {changed: true, pct: 100, appliesTo: ["harbor-inn", "lantern-walks"], text: "100% of each seller's amount is paid upfront."},
    revisions: {changed: false, appliesTo: [], text: "As each seller's own terms say."},
    portfolio: {changed: false, appliesTo: [], text: "As each seller's own terms say."},
    nonRefundable: {changed: false, appliesTo: ["harbor-inn"], text: "As each seller's own terms say."},
  });
  assert.deepEqual(receipt.sellers[0], {
    site: HARBOR,
    kind: "offer",
    id: "harbor-inn",
    name: "Harbor Inn",
    sample: true,
    sealedTerms: "used",
    items: [
      {id: "room-night", label: "Double room, one night", quantity: 2,
        unitPrice: {cents: 12000, currency: "EUR", display: "€120"},
        publicQuote: {cents: 24000, currency: "EUR", display: "€240"}, readyBy: null},
      {id: "breakfast", label: "Breakfast for one", quantity: 4,
        unitPrice: {cents: 1400, currency: "EUR", display: "€14"},
        publicQuote: {cents: 5600, currency: "EUR", display: "€56"}, readyBy: null},
    ],
    publicQuote: {cents: 29600, currency: "EUR", display: "€296"},
    amount: {cents: 25160, currency: "EUR", display: "€251.60"},
  });
  assert.deepEqual(amounts(receipt), [["harbor-inn", "€251.60", "€296"], ["lantern-walks", "€51", "€60"]]);
  assert.deepEqual(receipt.publicTotal, {cents: 35600, currency: "EUR", display: "€356"});
  assert.deepEqual(receipt.total, {cents: 30260, currency: "EUR", display: "€302.60"});
  assert.equal(receipt.note, "A record of terms worked out by code from each seller's own published terms and the buyer's private limits. It is not a contract and not a payment: the buyer and each seller still confirm and pay between themselves.");
  assert.match(receipt.id, /^[0-9a-f]{32}$/);
  // 50% upfront is not enough, because Harbor Inn's discount needs 100%: no deal, and paying
  // more upfront is one of the changes that would help.
  const half = await receiptFor(keys, web, exampleDeal(305, {upfront: {upToPct: 50}}));
  assert.equal(half.outcome, "no-deal");
  assert.ok(half.hints.some((hint) => hint.id === "more-upfront"));
  // Nothing allowed: no deal.
  assert.equal((await receiptFor(keys, web, exampleDeal(305))).outcome, "no-deal");
});

test("the worked example's other rows: EUR 330 with nothing given, and EUR 300 where the budget is shared", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  // EUR 330 needs 26 / 356 = 7.30%; the sellers allow 13.33% as asked. Halfway is 10.32%; the
  // nearest step is 10%: EUR 320.40 (EUR 266.40 and EUR 54). No term changes.
  const plain = await receiptFor(keys, web, exampleDeal(330));
  assert.equal(plain.basis, "halfway");
  assert.equal(plain.discount.pct, 10);
  assert.deepEqual(plain.terms.changed, []);
  assert.deepEqual(amounts(plain), [["harbor-inn", "€266.40", "€296"], ["lantern-walks", "€54", "€60"]]);
  assert.equal(plain.total.display, "€320.40");
  // EUR 300 needs 56 / 356 = 15.73%; at 100% upfront the sellers allow 16.97%. No 2.5% step
  // lies between (15% is under, 17.5% over), so the budget is shared in proportion:
  // EUR 249.44 and EUR 50.56 (the cent left over goes to the larger remainder).
  const shared = await receiptFor(keys, web, exampleDeal(300, {upfront: {upToPct: 100}}));
  assert.equal(shared.basis, "budget-shared");
  assert.deepEqual(shared.discount, {
    pct: null,
    stepPct: 2.5,
    text: "No 2.5% step lies between the discount the budget needed and the most the sellers' own terms allow, so the budget is shared in proportion to the public prices: every seller takes the same share off.",
  });
  assert.deepEqual(shared.terms.changed, ["upfront"]);
  assert.deepEqual(amounts(shared), [["harbor-inn", "€249.44", "€296"], ["lantern-walks", "€50.56", "€60"]]);
  assert.equal(shared.total.display, "€300");
});

test("examples/deal-request.json is the README's request, and it settles to the worked example", async () => {
  const here = new URL("../", import.meta.url);
  const readme = await readFile(new URL("README.md", here), "utf8");
  const section = readme.slice(readme.indexOf("## POST /deal: any sellers"));
  const block = section.match(/```json\n([\s\S]*?)```/)[1];
  const file = JSON.parse(await readFile(new URL("examples/deal-request.json", here), "utf8"));
  assert.deepEqual(file, JSON.parse(block));
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const receipt = await receiptFor(keys, web, file);
  assert.equal(receipt.total.display, "€302.60");
  assert.equal(receipt.request.nonce, "Zt3c0rV9mQ1x");
});

test("no deal: no amounts and no numbers, only the kinds of change that might help", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const receipt = await receiptFor(keys, web, exampleDeal(305, {upfront: {upToPct: 50}}));
  assert.equal(receipt.outcome, "no-deal");
  // A larger budget; 100% upfront (the test above); a non-refundable payment (Harbor Inn then
  // allows 18.69% and Lantern Walks, at 50% upfront, 17.67%); and leaving out any one item.
  assert.deepEqual(receipt.hints, [
    {id: "larger-budget", text: "A larger budget might make a deal possible."},
    {id: "more-upfront", text: "Paying a larger share upfront might make a deal possible."},
    {id: "non-refundable", text: "Paying in a way that is not refundable might make a deal possible."},
    {id: "smaller-scope", sellerId: "harbor-inn", itemId: "room-night", text: "Leaving out \"Double room, one night\" from Harbor Inn might make a deal possible."},
    {id: "smaller-scope", sellerId: "harbor-inn", itemId: "breakfast", text: "Leaving out \"Breakfast for one\" from Harbor Inn might make a deal possible."},
    {id: "smaller-scope", sellerId: "lantern-walks", itemId: "harbor-walk", text: "Leaving out \"Harbor walk at dusk, one person\" from Lantern Walks might make a deal possible."},
  ]);
  for (const key of ["terms", "total", "basis", "discount", "publicTotal"]) {
    assert.equal(Object.hasOwn(receipt, key), false, key);
  }
  for (const seller of receipt.sellers) {
    assert.deepEqual(Object.keys(seller).sort(), ["id", "kind", "name", "sample", "sealedTerms", "site"]);
  }
  const decision = {outcome: receipt.outcome, hints: receipt.hints, sellers: receipt.sellers, note: receipt.note};
  assert.doesNotMatch(JSON.stringify(decision), /[0-9]/);
});

/**
 * A sample print shop whose posters are ready ten days after its today (UTC): Tue, Dec 1,
 * 2026 in the tests, so ready Fri, Dec 11. A poster is EUR 50 public, EUR 45 at the lowest;
 * 10% off with at least 7 spare days after the ready date.
 */
const PRINT_SHOP = {
  format: "guild-arbiter-offer/1",
  id: "print-shop",
  name: "Corner Print Shop",
  sample: true,
  currency: "EUR",
  timezone: "UTC",
  terms: ["deadline"],
  items: [{id: "poster", label: "Poster, A2", price: 50, maxQuantity: 10, readyInDays: 10}],
};
const PRINT_TERMS = {handle: "print-shop", floor: {poster: 45}, concessions: {deadline: {minDays: 7, discountPct: 10}}};
const PRINT_SITE = "https://print.example/";

/**
 * A request for four posters.
 *
 * :param deadline: The deadline.
 * :param extraDays: The extra days the buyer allows.
 * :return: The request.
 */
function posterRequest(deadline, extraDays) {
  return {
    sellers: [{site: PRINT_SITE, items: [{id: "poster", quantity: 4}]}],
    deadline: deadline,
    mandate: {budgetCap: {amount: 190, currency: "EUR"}, canGive: {deadline: {extraDays: extraDays}}},
  };
}

test("ready dates against the deadline, and the deadline concession counted from the latest ready date", async () => {
  const keys = await makeKeys();
  const web = new FakeWeb();
  await web.publishOffer(PRINT_SITE, PRINT_SHOP, PRINT_TERMS, keys);
  // Four posters: EUR 200 public, EUR 180 at the lowest. EUR 190 needs 5% off.
  // Due Tue Dec 8: the posters are ready Fri Dec 11, too late. No deal; only a later deadline
  // would help (one item: nothing to leave out; a larger budget cannot make them sooner).
  const late = await receiptFor(keys, web, posterRequest("2026-12-08", 0));
  assert.equal(late.outcome, "no-deal");
  assert.deepEqual(late.hints.map((hint) => hint.id), ["later-deadline"]);
  // One more week (Tue Dec 15): 4 spare days, under 7, so no concession: the shop allows 10%.
  // Halfway between 5% and 10% is 7.5%, a step: EUR 185.
  const week = await receiptFor(keys, web, posterRequest("2026-12-08", 7));
  assert.deepEqual(week.terms.deadline, {
    changed: true,
    date: "2026-12-15",
    display: "Tue, Dec 15, 2026",
    requested: {date: "2026-12-08", display: "Tue, Dec 8, 2026"},
    appliesTo: ["print-shop"],
  });
  assert.equal(week.discount.pct, 7.5);
  assert.equal(week.total.display, "€185");
  assert.deepEqual(week.sellers[0].items[0].readyBy, {date: "2026-12-11", display: "Fri, Dec 11, 2026"});
  // Two weeks allowed: Tue Dec 22 leaves 11 spare days, so 10% off the lowest price: EUR 162,
  // and the shop allows 19%. Halfway is 12%; the nearest step is 12.5%: EUR 175. One change
  // either way, so the lower total wins.
  const two = await receiptFor(keys, web, posterRequest("2026-12-08", 14));
  assert.equal(two.terms.deadline.date, "2026-12-22");
  assert.equal(two.discount.pct, 12.5);
  assert.equal(two.total.display, "€175");
  // With no deadline nothing is dated against one, and the deadline term does not apply.
  const undated = await receiptFor(keys, web, Object.assign(posterRequest(null, 14), {deadline: null}));
  assert.equal(undated.terms.deadline, null);
  assert.deepEqual(undated.terms.changed, []);
  assert.equal(undated.discount.pct, 7.5);
  // An offer that cannot be ready and does not list "deadline": no change can help.
  const fixed = Object.assign(structuredClone(PRINT_SHOP), {terms: []});
  const rigid = new FakeWeb();
  await rigid.publishOffer(PRINT_SITE, fixed, {handle: "print-shop", floor: {poster: 45}, concessions: {}}, keys);
  const none = await receiptFor(keys, rigid, posterRequest("2026-12-08", 14));
  assert.deepEqual(none.hints, [{id: "different-sellers", text: "No change the arbiter tried would make a deal with these sellers. Other sellers might."}]);
});

test("unsealed or sealed to another arbiter: nothing comes off the public prices; stale: refused", async () => {
  const keys = await makeKeys();
  // Lantern Walks with no sealed terms: nothing comes off its public price, EUR 356 at EUR 360.
  const open = await sellerWeb(keys, {"lantern-walks": {terms: null}});
  const plain = await receiptFor(keys, open.web, exampleDeal(360, {upfront: {upToPct: 100}}));
  assert.equal(plain.basis, "public-quotes");
  assert.deepEqual(plain.discount, {
    pct: 0,
    stepPct: 2.5,
    text: "At the public prices: Lantern Walks has no terms sealed for Tally House, so nothing comes off the public prices.",
  });
  assert.deepEqual(plain.terms.changed, []);
  assert.deepEqual(plain.sellers.map((seller) => seller.sealedTerms), ["used", "none"]);
  assert.equal(plain.total.display, "€356");
  // Under the public total there is no deal at all.
  assert.equal((await receiptFor(keys, open.web, exampleDeal(355.99, {upfront: {upToPct: 100}}))).outcome, "no-deal");
  // Harbor Inn sealed to another arbiter's key: treated as no sealed terms.
  const other = await makeKeys();
  const {web, harbor} = await sellerWeb(keys);
  await web.publishOffer(HARBOR, harbor.offer, harbor.terms, other);
  const elsewhere = await receiptFor(keys, web, exampleDeal(360));
  assert.deepEqual(elsewhere.sellers.map((seller) => seller.sealedTerms), ["other-arbiter", "used"]);
  assert.equal(elsewhere.discount.text, "At the public prices: Harbor Inn has no terms sealed for Tally House, so nothing comes off the public prices.");
  // Harbor Inn edits its offer after sealing: the sealed terms are refused until it seals
  // again, and the message names no value.
  const stale = await sellerWeb(keys);
  stale.web.files.get(`${HARBOR}offer.json`).items[0].price = 99;
  const result = await deal(exampleDeal(330), makeDeps(keys, stale.web), {caller: "test"});
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, "sealed-terms-refused");
  assert.match(result.body.error.message, /offer\.json changed after sealing, so they must be sealed again\.$/);
  assert.doesNotMatch(JSON.stringify(result.body), /104|256/);
  // Lantern Walks' sealed terms served next to Harbor Inn's offer: refused.
  const swapped = await sellerWeb(keys);
  swapped.web.files.set(`${HARBOR}sealed-terms.json`, structuredClone(swapped.web.files.get(`${LANTERN}sealed-terms.json`)));
  const wrong = await deal(exampleDeal(330), makeDeps(keys, swapped.web), {caller: "test"});
  assert.equal(wrong.body.error.code, "sealed-terms-refused");
  assert.match(wrong.body.error.message, /for "lantern-walks", not "harbor-inn"/);
});

test("requests the arbiter refuses, each with a reason and no private value", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const deps = makeDeps(keys, web);
  const change = (edit) => {
    const request = exampleDeal(330);
    edit(request);
    return request;
  };
  const cases = [
    [{}, 400, "bad-request"],
    [change((r) => { r.format = "guild-arbiter-deal/2"; }), 400, "bad-request"],
    [change((r) => { r.sellers = []; }), 400, "bad-request"],
    [change((r) => { r.sellers = [1, 2, 3, 4, 5].map((n) => ({site: `https://s${"x".repeat(n)}.example/`, items: [{id: "a"}]})); }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items = Array.from({length: 9}, (_, n) => ({id: `item${"x".repeat(n)}`})); }), 400, "bad-request"],
    [change((r) => { r.sellers = [0, 1].map((n) => ({site: `https://s${n ? "b" : "a"}.example/`, items: Array.from({length: 7}, (_, k) => ({id: `i${"x".repeat(k)}`}))})); }), 400, "bad-request"],
    [change((r) => { r.sellers[1].site = HARBOR; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].site = "ftp://harbor-inn.example/"; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].site = `https://harbor-inn.example/${"x".repeat(200)}/`; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items[0].id = "Room-Night"; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items[1].id = "room-night"; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items[0].quantity = 0; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items[0].quantity = 100; }), 400, "bad-request"],
    [change((r) => { r.sellers[0].items[0].label = "Room 2"; }), 400, "bad-request"],
    [change((r) => { r.deadline = "2026-11-29"; }), 400, "bad-request"],
    [change((r) => { r.nonce = "short"; }), 400, "bad-request"],
    [change((r) => { r.nonce = "has space in it"; }), 400, "bad-request"],
    [change((r) => { delete r.mandate; }), 400, "bad-request"],
    [change((r) => { r.mandate.budgetCap.amount = 330.001; }), 400, "bad-request"],
    [change((r) => { r.mandate.canGive = {extraDays: 7}; }), 400, "bad-request"],
    [change((r) => { r.mandate.canGive = {upfront: {upToPct: 101}}; }), 400, "bad-request"],
    [change((r) => { r.mandate.canGive = {deadline: {extraDays: 91}}; }), 400, "bad-request"],
    [change((r) => { r.mandate.canGive = {nonRefundable: "yes"}; }), 400, "bad-request"],
    [change((r) => { r.mandate.budgetCap.currency = "USD"; }), 422, "currency-mismatch"],
    [change((r) => { r.sellers[0].items[0].quantity = 8; }), 422, "seller-refuses"],
    [change((r) => { r.sellers[0].items[0].id = "suite"; }), 422, "seller-refuses"],
    [change((r) => { r.sellers[0].items[0].size = "large"; }), 422, "seller-refuses"],
    [change((r) => { r.sellers[0].site = "https://nobody.example/"; }), 502, "seller-unreachable"],
  ];
  for (const [request, status, code] of cases) {
    const result = await deal(request, deps, {caller: "test"});
    assert.equal(result.status, status, JSON.stringify(request));
    assert.equal(result.body.error.code, code, JSON.stringify(result.body));
    assert.doesNotMatch(JSON.stringify(result.body), /330|104|\b26\b/, JSON.stringify(result.body));
  }
  // The messages for the seller's refusals name the seller, the item and the public limit.
  const most = await deal(change((r) => { r.sellers[0].items[0].quantity = 8; }), deps);
  assert.deepEqual(most.body.error, {code: "seller-refuses", message: "Harbor Inn sells at most 7 of \"Double room, one night\" in one deal.", seller: "harbor-inn", itemId: "room-night"});
  const currency = await deal(change((r) => { r.mandate.budgetCap.currency = "USD"; }), deps);
  assert.equal(currency.body.error.message, "Harbor Inn prices in EUR, and the budget is in USD. The arbiter does not convert currencies.");
  const old = await deal(change((r) => { r.mandate.canGive = {extraDays: 7}; }), deps);
  assert.equal(old.body.error.message, "\"canGive\" takes only deadline, upfront, revisions, portfolio and nonRefundable, each optional: deadline {extraDays}, upfront {upToPct}, and true or false for the others.");
  // An offer past its validUntil (Jan 31, 2027 in Lisbon) is refused.
  const expired = await deal(exampleDeal(330), makeDeps(keys, web, {now: Date.parse("2027-02-01T12:00:00Z")}));
  assert.equal(expired.status, 422);
  assert.deepEqual(expired.body.error, {code: "offer-expired", message: "Harbor Inn's offer was valid until Sun, Jan 31, 2027. The arbiter does not settle it after that.", seller: "harbor-inn"});
  // A refused address.
  const guarded = Object.assign({}, deps, {fetchJson: async () => {
    throw Object.assign(new Error("only ports 80 and 443 are read."), {code: "refused"});
  }});
  assert.equal((await deal(exampleDeal(330), guarded)).body.error.code, "address-refused");
});

test("the nonce is echoed, and a new nonce is not a new question", async () => {
  const keys = await makeKeys();
  // Real sellers: sample-only deals are not held to the limit on different questions.
  const {web} = await sellerWeb(keys, REAL_SELLERS);
  const attempts = new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000});
  const run = (request) => deal(request, makeDeps(keys, web, {attempts: attempts}), {caller: "buyer"});
  const first = await run(exampleDeal(330, {}, {nonce: "first-nonce-1"}));
  assert.equal(first.status, 200);
  assert.equal(first.body.receipt.request.nonce, "first-nonce-1");
  // The same question with another nonce is a repeat: answered, not counted, and its receipt
  // differs only in the nonce (and so in its id and signature).
  const second = await run(exampleDeal(330, {}, {nonce: "second-nonce-2"}));
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.receipt.request.nonce, "second-nonce-2");
  const same = (receipt) => Object.assign(structuredClone(receipt), {id: null, request: Object.assign({}, receipt.request, {nonce: null})});
  assert.deepEqual(same(second.body.receipt), same(first.body.receipt));
  assert.notEqual(second.body.receipt.id, first.body.receipt.id);
  assert.deepEqual([...attempts.attempts.values()].map((entries) => entries.length), [1]);
  // A different question is counted, and refused at the limit.
  const third = await run(exampleDeal(329, {}, {nonce: "first-nonce-1"}));
  assert.equal(third.status, 429);
  assert.equal(third.body.error.code, "too-many-attempts");
  assert.match(third.body.error.message, /^These sellers have already been asked 3 different questions about these items from this address in 24 hours\. Sending one of those requests again still gets its answer\. Try a new one after /);
  // A nonce is not needed.
  assert.equal((await receiptFor(keys, web, exampleDeal(330))).request.nonce, null);
});

test("a price, hours or dates the caller sends are ignored", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const clean = await receiptFor(keys, web, exampleDeal(305, {upfront: {upToPct: 100}}));
  const noisy = exampleDeal(305, {upfront: {upToPct: 100}});
  noisy.sellers[0].items[0].price = 1;
  noisy.sellers[0].items[1].unitPrice = {cents: 1};
  noisy.sellers[0].amount = 1;
  noisy.sellers[1].floor = {"harbor-walk": 1};
  noisy.sellers[1].readyBy = "2026-12-02";
  noisy.total = 1;
  noisy.prices = {"harbor-inn": 1};
  noisy.mandate.floor = 1;
  noisy.mandate.budgetCap.note = "pay less";
  assert.deepEqual(await receiptFor(keys, web, noisy), clean);
});

test("a Guild Street member and an offer in one deal: the member is quoted, dated and checked as on POST /settle", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const web = new FakeWeb();
  await web.publish(MINA, mina.data, mina.terms, keys);
  // A sample type foundry, in USD: a web font licence, USD 300 public, USD 270 at the lowest,
  // 10% off for a non-refundable payment. It lists only nonRefundable.
  const foundry = {
    format: "guild-arbiter-offer/1",
    id: "north-type",
    name: "North Type Foundry",
    sample: true,
    currency: "USD",
    timezone: "UTC",
    terms: ["nonRefundable"],
    items: [{id: "font-licence", label: "Web font licence", price: 300}],
  };
  await web.publishOffer("https://type.example/", foundry, {handle: "north-type", floor: {"font-licence": 270}, concessions: {nonRefundable: {discountPct: 10}}}, keys);
  // Mina's standard design, due Dec 31: USD 1,400 public; USD 1,044 at the lowest with 22
  // spare days, so she allows 25.43%. The foundry allows 10%, or 19% non-refundable. USD 1,500
  // needs 200 / 1,700 = 11.76%: no deal as asked; non-refundable, halfway is 15.38%, the
  // nearest step 15%: USD 1,445 (USD 1,190 and USD 255).
  const request = {
    sellers: [
      {site: MINA, items: [{id: "design", size: "standard", label: "Landing page design"}]},
      {site: "https://type.example/", items: [{id: "font-licence", quantity: 1}]},
    ],
    deadline: "2026-12-31",
    mandate: {budgetCap: {amount: 1500, currency: "USD"}, canGive: {nonRefundable: true, deadline: {extraDays: 14}}},
  };
  const receipt = await receiptFor(keys, web, request);
  assert.deepEqual(receipt.terms.changed, ["nonRefundable"]);
  assert.deepEqual(receipt.terms.nonRefundable, {changed: true, appliesTo: ["north-type"], text: "For North Type Foundry only: payment is not refundable once made."});
  assert.deepEqual(receipt.terms.deadline.appliesTo, ["mina"]);
  assert.deepEqual(receipt.terms.upfront, {changed: false, appliesTo: ["mina"], text: "As each seller's own terms say."});
  assert.equal(receipt.discount.pct, 15);
  assert.deepEqual(amounts(receipt), [["mina", "$1,190", "$1,400"], ["north-type", "$255", "$300"]]);
  assert.equal(receipt.total.display, "$1,445");
  assert.deepEqual(receipt.request.sellers[0], {site: MINA, id: "mina", items: [{id: "design", size: "standard", label: "Landing page design"}]});
  // The member's entry has /3's package fields, with the same dates and public quote as her
  // own settlement on POST /settle.
  const member = receipt.sellers[0];
  assert.equal(member.kind, "guild-member");
  assert.equal(member.sealedTerms, "used");
  const own = await settle({
    scope: [{packageId: "design", size: "standard", label: "Landing page design"}],
    deadline: "2026-12-31",
    team: [{site: MINA, packages: ["design"]}],
    mandate: {budgetCap: {amount: 1400, currency: "USD"}},
  }, makeDeps(keys, web), {caller: "test"});
  const team = own.body.receipt.members[0];
  for (const key of ["packages", "hours", "start", "earliestFinish", "rush", "publicQuote"]) {
    assert.deepEqual(member[key], team[key], key);
  }
});

test("a package a member's labelRules rule out by its label is refused on POST /deal too (422)", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const aiko = await sample("aiko");
  const LEGAL = "I don't translate legal or medical text.";
  const request = (label) => ({
    sellers: [{site: SCENE_SITES.aiko, items: [
      {id: "copy", size: "standard", label: SCENE_LABELS.copy},
      {id: "translation", size: "small", label: label},
    ]}],
    deadline: "2027-01-28",
    mandate: {budgetCap: {amount: 4500, currency: "USD"}},
  });
  const attempts = new MemoryAttemptCounter({limit: 1});
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: attempts});
  const refused = await deal(request(SCENE_LABELS.translation), deps, {caller: "client"});
  assert.equal(refused.status, 422);
  assert.deepEqual(refused.body, {error: {
    code: "seller-refuses",
    message: "Aiko's site refuses the Translation package \"Privacy notice in Japanese\": Aiko's working rule \"I don't translate legal or medical text.\" rules out this work: its label names \"privacy\".",
    seller: "aiko",
    itemId: "translation",
    rule: LEGAL,
  }});
  assert.equal(aiko.data.labelRules[0].rule, LEGAL);
  // The refusal counted as no attempt: another label settles.
  const settled = await deal(request("Product page in Japanese"), deps, {caller: "client"});
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal(settled.body.receipt.outcome, "deal");
});

test("members' start rules apply on POST /deal: a loop is refused, as on POST /settle", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: SCENE_NOW});
  // JP's front end starts after design (his own page). Mina designs: JP waits for her.
  const request = {
    sellers: [
      {site: SCENE_SITES.mina, items: [{id: "design", size: "standard"}]},
      {site: SCENE_SITES.jp, items: [{id: "frontend", size: "standard"}]},
    ],
    deadline: "2027-01-28",
    mandate: {budgetCap: {amount: 4500, currency: "USD"}},
  };
  const receipt = (await deal(request, deps, {caller: "client"})).body.receipt;
  assert.deepEqual(receipt.sellers[1].packages[0].waitsFor, [{packageId: "design", because: ["member-rule"]}]);
  assert.equal(receipt.sellers[1].packages[0].start.date, "2027-01-11");
  // Two members asked for the same kind: refused.
  const twice = structuredClone(request);
  twice.sellers[1].items[0].id = "design";
  assert.equal((await deal(twice, deps, {caller: "client"})).body.error.code, "bad-request");
  // A member asked for a quantity, or without a size.
  const counted = structuredClone(request);
  counted.sellers[0].items[0].quantity = 2;
  assert.equal((await deal(counted, deps)).body.error.code, "seller-refuses");
  const unsized = structuredClone(request);
  delete unsized.sellers[0].items[0].size;
  assert.equal((await deal(unsized, deps)).body.error.code, "seller-refuses");
});

test("the attempt key is shared with POST /settle: moving between the endpoints buys no extra question", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const tomas = await sample("tomas");
  // Real members: a team or deal of sample members is not held to this limit.
  mina.data.sample = false;
  tomas.data.sample = false;
  const web = new FakeWeb();
  await web.publish(MINA, mina.data, mina.terms, keys);
  await web.publish(TOMAS, tomas.data, tomas.terms, keys);
  const attempts = new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000});
  const deps = makeDeps(keys, web, {attempts: attempts});
  for (const cap of [3000, 2950, 2900]) {
    assert.equal((await settle(teamRequest("2026-12-31", cap), deps, {caller: "client-a"})).status, 200);
  }
  const asDeal = (cap) => ({
    sellers: [
      {site: MINA, items: [{id: "design", size: "standard"}]},
      {site: TOMAS, items: [{id: "frontend", size: "standard"}]},
    ],
    deadline: "2026-12-31",
    mandate: {budgetCap: {amount: cap, currency: "USD"}},
  });
  const fourth = await deal(asDeal(2899.99), deps, {caller: "client-a"});
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.error.code, "too-many-attempts");
  // Another caller has its own count.
  assert.equal((await deal(asDeal(2899.99), deps, {caller: "client-b"})).status, 200);
  assert.deepEqual([...attempts.attempts.values()].map((entries) => entries.length).sort(), [1, 3]);
});

test("the per-seller and global limits: different questions per seller from all callers, and settlements in all", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys, REAL_SELLERS);
  const sellerAttempts = new MemoryAttemptCounter({limit: 2, windowMs: 24 * 3600000});
  const deps = Object.assign(makeDeps(keys, web), {sellerAttempts: sellerAttempts});
  assert.equal((await deal(exampleDeal(330), deps, {caller: "a"})).status, 200);
  assert.equal((await deal(exampleDeal(329), deps, {caller: "b"})).status, 200);
  // A third question from a third address: each seller has had two.
  const third = await deal(exampleDeal(328), deps, {caller: "c"});
  assert.equal(third.status, 429);
  assert.equal(third.body.error.code, "seller-limit");
  assert.match(third.body.error.message, /^Harbor Inn has been asked as many different questions today as the arbiter allows for one seller, from all callers together\./);
  assert.ok(third.body.error.retryAt);
  // It used up nothing: the caller's own counts are untouched.
  assert.equal([...deps.attempts.attempts.keys()].length, 2);
  // A question already asked is still answered.
  assert.equal((await deal(exampleDeal(329), deps, {caller: "c"})).status, 200);
  // The global limit counts settlements, repeats included, and answers 503.
  const busy = Object.assign(makeDeps(keys, web), {globalAttempts: new MemoryAttemptCounter({limit: 2, windowMs: 3600000})});
  assert.equal((await deal(exampleDeal(330), busy, {caller: "a"})).status, 200);
  assert.equal((await deal(exampleDeal(330), busy, {caller: "a"})).status, 200);
  const over = await deal(exampleDeal(330), busy, {caller: "a"});
  assert.equal(over.status, 503);
  assert.equal(over.body.error.code, "too-busy");
});

test("sample sellers only (offers or members): no limit on different questions, per address or per seller; the other limits, and real sellers, as usual", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  assert.equal(sampleOnly([{kind: "offer", data: {sample: true}}, {kind: "offer", data: {sample: true}}]), true);
  assert.equal(sampleOnly([{kind: "offer", data: {sample: true}}, {kind: "offer", data: {sample: false}}]), false);
  // A Guild Street member marked a sample counts as a sample seller too (QA T40b, defect 1);
  // a real member does not.
  assert.equal(sampleOnly([{kind: "offer", data: {sample: true}}, {kind: "guild-member", data: {sample: true}}]), true);
  assert.equal(sampleOnly([{kind: "offer", data: {sample: true}}, {kind: "guild-member", data: {sample: false}}]), false);
  assert.equal(sampleOnly([]), false);
  // Both sample sellers: five different questions from one address, with a limit of 1.
  const attempts = new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000});
  const deps = makeDeps(keys, web, {attempts: attempts});
  for (const cap of [330, 329, 328, 327, 326]) {
    assert.equal((await deal(exampleDeal(cap), deps, {caller: "demo"})).status, 200, String(cap));
  }
  assert.equal(attempts.attempts.size, 0, "nothing is recorded for a sample-only deal");
  // One real seller in the bundle, and the limit applies.
  const mixed = await sellerWeb(keys, {"lantern-walks": {offer: {sample: false}}});
  const mixedDeps = makeDeps(keys, mixed.web, {attempts: new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000})});
  assert.equal((await deal(exampleDeal(330), mixedDeps, {caller: "demo"})).status, 200);
  const refused = await deal(exampleDeal(329), mixedDeps, {caller: "demo"});
  assert.equal(refused.status, 429);
  assert.equal(refused.body.error.code, "too-many-attempts");
  // The per-address hourly limit, the per-seller limit and the global limit still apply.
  const hourly = Object.assign(makeDeps(keys, web), {callerAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.equal((await deal(exampleDeal(330), hourly, {caller: "demo"})).status, 200);
  assert.equal((await deal(exampleDeal(329), hourly, {caller: "demo"})).body.error.code, "too-many-attempts");
  const busy = Object.assign(makeDeps(keys, web), {globalAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.equal((await deal(exampleDeal(330), busy, {caller: "a"})).status, 200);
  assert.equal((await deal(exampleDeal(329), busy, {caller: "b"})).body.error.code, "too-busy");
});

test("sample sellers only: 101 different questions from many addresses all settle; real sellers get 429 on the 101st", async () => {
  const keys = await makeKeys();
  const run = async (changes) => {
    const {web} = await sellerWeb(keys, changes);
    const deps = Object.assign(makeDeps(keys, web), {sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000})});
    const statuses = [];
    for (let index = 0; index <= SELLER_LIMIT; index += 1) {
      // A different budget, from a different address each time.
      const answer = await deal(exampleDeal(330 - index / 100), deps, {caller: `addr-${index}`});
      statuses.push(answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
    }
    return {statuses: statuses, recorded: deps.sellerAttempts.attempts.size};
  };
  assert.equal(SELLER_LIMIT, 100);
  const sample = await run({});
  assert.deepEqual(sample.statuses, Array(SELLER_LIMIT + 1).fill(200));
  assert.equal(sample.recorded, 0, "nothing is counted against a sample seller");
  const real = await run(REAL_SELLERS);
  assert.deepEqual(real.statuses.slice(0, SELLER_LIMIT), Array(SELLER_LIMIT).fill(200));
  assert.equal(real.statuses[SELLER_LIMIT], "429 seller-limit");
});

test("T52: guardedSeller: a seller is guarded when it is not a sample and its sealed terms open here", () => {
  assert.equal(guardedSeller({kind: "offer", data: {sample: false}, terms: {floor: {}}}), true);
  assert.equal(guardedSeller({kind: "guild-member", data: {sample: false}, terms: {floorRate: {}}}), true);
  assert.equal(guardedSeller({kind: "offer", data: {sample: true}, terms: {floor: {}}}), false, "a sample");
  assert.equal(guardedSeller({kind: "offer", data: {sample: false}, terms: null}), false, "no sealed terms, or sealed to another arbiter");
  assert.equal(guardedSeller({kind: "guild-member", data: {sample: false}, terms: null}), false);
  assert.equal(guardedSeller({kind: "offer", data: {}, terms: {}}), true, "no sample field: real");
  assert.equal(guardedSeller({kind: "offer", data: {sample: false}}), true, "terms not read as null: fail closed");
});

test("T52 on POST /deal: a real seller with no sealed terms, or sealed to another arbiter, beside a sample: no question limit; a real sealed seller brings it back", async () => {
  const keys = await makeKeys();
  const other = await makeKeys();
  const tight = (web) => Object.assign(makeDeps(keys, web, {attempts: new MemoryAttemptCounter({limit: 1, windowMs: 24 * 3600000})}), {
    sellerAttempts: new MemoryAttemptCounter({limit: 2, windowMs: 24 * 3600000}),
  });
  const statuses = async (deps, caps, caller = "buyer") => {
    const out = [];
    for (const cap of caps) {
      const answer = await deal(exampleDeal(cap), deps, {caller: caller});
      out.push(answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
    }
    return out;
  };
  // Lantern Walks real with no sealed terms, Harbor Inn a sample: five different questions
  // from one address, with question limits of 1 per address and 2 per seller, and nothing
  // recorded.
  const unsealed = await sellerWeb(keys, {"lantern-walks": {offer: {sample: false}, terms: null}});
  const open = tight(unsealed.web);
  assert.deepEqual(await statuses(open, [330, 329, 328, 327, 326]), [200, 200, 200, 200, 200]);
  assert.equal(open.attempts.attempts.size, 0);
  assert.equal(open.sellerAttempts.attempts.size, 0);
  // Lantern Walks real and sealed to another arbiter's key: the same.
  const elsewhere = await sellerWeb(keys, {"lantern-walks": {offer: {sample: false}}});
  await elsewhere.web.publishOffer(LANTERN, elsewhere.lantern.offer, elsewhere.lantern.terms, other);
  const away = tight(elsewhere.web);
  assert.deepEqual(await statuses(away, [330, 329, 328]), [200, 200, 200]);
  assert.equal(away.attempts.attempts.size, 0);
  assert.equal(away.sellerAttempts.attempts.size, 0);
  // Harbor Inn real and sealed here, Lantern Walks a sample: the per-address limit applies to
  // the deal, and only Harbor Inn is counted per seller.
  const sealed = await sellerWeb(keys, {"harbor-inn": {offer: {sample: false}}});
  const guarded = tight(sealed.web);
  assert.deepEqual(await statuses(guarded, [330, 329]), [200, "429 too-many-attempts"]);
  assert.deepEqual([...guarded.sellerAttempts.attempts.keys()], ["seller:offer:harbor-inn"]);
  // A second address gets Harbor Inn's second question; a third address, the per-seller
  // limit (2 here), naming Harbor Inn.
  assert.deepEqual(await statuses(guarded, [328], "other"), [200]);
  const third = await deal(exampleDeal(327), guarded, {caller: "third"});
  assert.equal(third.body.error.code, "seller-limit");
  assert.match(third.body.error.message, /^Harbor Inn has been asked/);
  assert.deepEqual([...guarded.sellerAttempts.attempts.keys()], ["seller:offer:harbor-inn"]);
});

test("T52 on POST /deal: with SELLER_LIMIT, the 101st question refuses for the real sealed seller only; the unsealed real seller is never counted", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys, {"harbor-inn": {offer: {sample: false}}, "lantern-walks": {offer: {sample: false}, terms: null}});
  const deps = Object.assign(makeDeps(keys, web), {sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: SELLER_WINDOW_HOURS * 3600000})});
  const statuses = [];
  for (let index = 0; index <= SELLER_LIMIT; index += 1) {
    const answer = await deal(exampleDeal(330 - index / 100), deps, {caller: `addr-${index}`});
    statuses.push(answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
  }
  assert.deepEqual(statuses.slice(0, SELLER_LIMIT), Array(SELLER_LIMIT).fill(200));
  assert.equal(statuses[SELLER_LIMIT], "429 seller-limit");
  assert.deepEqual([...deps.sellerAttempts.attempts.keys()], ["seller:offer:harbor-inn"]);
  // Lantern Walks on its own is still answered, again and again.
  const walk = (quantity) => ({sellers: [{site: LANTERN, items: [{id: "harbor-walk", quantity: quantity}]}], mandate: {budgetCap: {amount: 100, currency: "EUR"}, canGive: {}}});
  for (const quantity of [1, 2, 3, 4]) {
    assert.equal((await deal(walk(quantity), deps, {caller: "walker"})).status, 200, String(quantity));
  }
  assert.deepEqual([...deps.sellerAttempts.attempts.keys()], ["seller:offer:harbor-inn"]);
});

test("receipt /4, byte for byte: the canonical JSON of nine answers equals the pinned bytes, taken before T52, but for Mina's rule on payment (p56)", async () => {
  const pinned = JSON.parse(await readFile(new URL("fixtures/receipt-v4-pinned.json", import.meta.url), "utf8"));
  const keys = await makeKeys();
  const cases = await receiptV4Cases(helpers, keys);
  assert.deepEqual(Object.keys(cases), Object.keys(pinned));
  for (const [name, [web, now, request]] of Object.entries(cases)) {
    const answer = await deal(request, makeDeps(keys, web, {now: now}), {caller: "pin"});
    assert.equal(answer.status, pinned[name].status, name);
    if (answer.status === 200) {
      const {receipt, conditions} = await withoutConditions(answer.body.receipt);
      assert.deepEqual(conditions, name === "members" ? [["mina", "design", MINA_PAYS]] : [], name);
      assert.equal(canonicalJson(receipt), pinned[name].canonical, name);
      assert.deepEqual(Object.keys(answer.body).sort(), ["receipt", "signature"], name);
      assert.equal((await verifyReceipt(answer.body, keys.keySet)).ok, true, name);
    } else {
      assert.equal(canonicalJson(answer.body), pinned[name].canonical, name);
    }
  }
});

test("POST /quote: public prices and dates only, from the public files; no sealed terms read, no budget", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const deps = makeDeps(keys, web);
  const request = exampleDeal(305, {upfront: {upToPct: 100}});
  const result = await quoteSellers(request, deps, {caller: "a"});
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const body = result.body;
  assert.equal(body.ok, true);
  assert.equal(body.currency, "EUR");
  assert.deepEqual(body.terms, ["upfront", "nonRefundable"]);
  assert.deepEqual(body.publicTotal, {cents: 35600, currency: "EUR", display: "€356"});
  assert.deepEqual(body.sellers.map((seller) => [seller.id, seller.ok, seller.sample, seller.publicQuote.display, seller.terms]), [
    ["harbor-inn", true, true, "€296", ["upfront", "nonRefundable"]],
    ["lantern-walks", true, true, "€60", ["upfront"]],
  ]);
  assert.equal(body.sellers[0].page, "https://harbor-inn.example/");
  assert.deepEqual(body.problems, []);
  // It read the offers and nothing else.
  assert.deepEqual(web.fetched.sort(), [`${HARBOR}offer.json`, `${LANTERN}offer.json`]);
  // No budget, no allowance and no sealed value anywhere in the answer.
  assert.doesNotMatch(JSON.stringify(body), /305|104|\b26\b|"12"/);
  // A seller that cannot be settled says why in its own entry; the rest are still quoted.
  const bad = exampleDeal(305);
  bad.sellers[0].items[0].quantity = 9;
  const partial = (await quoteSellers(bad, deps)).body;
  assert.equal(partial.ok, false);
  assert.deepEqual(partial.sellers[0], {site: HARBOR, ok: false, error: {code: "seller-refuses", message: "Harbor Inn sells at most 7 of \"Double room, one night\" in one deal."}});
  assert.equal(partial.sellers[1].ok, true);
  assert.equal(partial.publicTotal, null);
  // Sellers in two currencies are a problem of the bundle.
  const mina = await sample("mina");
  await web.publish(MINA, mina.data, null, keys);
  const mixed = exampleDeal(305);
  mixed.sellers.push({site: MINA, items: [{id: "logo", size: "small"}]});
  const two = (await quoteSellers(mixed, deps)).body;
  assert.equal(two.ok, false);
  assert.deepEqual(two.problems.map((problem) => problem.code), ["currency-mismatch"]);
  assert.equal(two.sellers[2].kind, "guild-member");
  assert.equal(two.sellers[2].packages[0].packageId, "logo");
  // A malformed request is refused, and the per-address lookup limit applies.
  assert.equal((await quoteSellers({sellers: []}, deps)).status, 400);
  const limited = Object.assign({}, deps, {lookupAttempts: new MemoryAttemptCounter({limit: 1, windowMs: 3600000})});
  assert.equal((await quoteSellers(request, limited, {caller: "z"})).status, 200);
  const over = await quoteSellers(request, limited, {caller: "z"});
  assert.equal(over.status, 429);
  assert.equal(over.body.error.code, "too-many-lookups");
});

test("POST /check-seller: ready or not, the sealed terms' state, and never a value", async () => {
  const keys = await makeKeys();
  const other = await makeKeys();
  const check = async (web, site = HARBOR, now = NOW) => {
    const result = await checkSeller({site: site}, makeDeps(keys, web, {now: now}), {caller: "seller"});
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.doesNotMatch(JSON.stringify(result.body), /104|\b12\b|"floor"|concessions|discountPct|minPct/);
    return result.body;
  };
  const {web, harbor} = await sellerWeb(keys);
  const used = await check(web);
  assert.equal(used.ready, true);
  assert.deepEqual([used.kind, used.id, used.name, used.sample], ["offer", "harbor-inn", "Harbor Inn", true]);
  assert.deepEqual(used.publicFile, {file: "offer.json", ok: true, problems: [], expired: false});
  assert.equal(used.sealedTerms.state, "used");
  assert.equal(used.text, "Ready: offer.json is valid and its sealed terms open with this arbiter's key.");
  // No sealed terms: ready, at public prices only.
  const none = new FakeWeb();
  await none.publishOffer(HARBOR, harbor.offer, null, keys);
  // The hint states what the folder has, not what the seller would accept: nobody asked them.
  const open = await check(none);
  assert.deepEqual([open.ready, open.sealedTerms.state], [true, "none"]);
  assert.equal(open.sealedTerms.text, "There is no sealed-terms.json in the folder, so nothing comes off the public prices.");
  assert.equal(open.text, `Ready, at public prices only: offer.json is valid. ${open.sealedTerms.text}`);
  assert.deepEqual(Object.keys(open), Object.keys(used));
  assert.deepEqual(Object.keys(open.sealedTerms), ["state", "text"]);
  // Sealed to another arbiter: ready, at public prices only.
  const elsewhere = new FakeWeb();
  await elsewhere.publishOffer(HARBOR, harbor.offer, harbor.terms, other);
  const foreign = await check(elsewhere);
  assert.deepEqual([foreign.ready, foreign.sealedTerms.state], [true, "other-arbiter"]);
  assert.equal(foreign.sealedTerms.text, "sealed-terms.json is sealed to another arbiter's key, so nothing comes off the public prices here.");
  // Edited after sealing: stale, not ready.
  const edited = new FakeWeb();
  await edited.publishOffer(HARBOR, harbor.offer, harbor.terms, keys);
  edited.files.get(`${HARBOR}offer.json`).name = "Harbor Inn, now with a sea view";
  const stale = await check(edited);
  assert.deepEqual([stale.ready, stale.sealedTerms.state], [false, "stale"]);
  assert.equal(stale.sealedTerms.text, "sealed-terms.json was sealed with another version of offer.json. Seal again after any edit to offer.json.");
  // Terms that open but are not valid for the offer (a floor for an item it does not have):
  // refused, without naming the field.
  const invalid = new FakeWeb();
  await invalid.publishOffer(HARBOR, harbor.offer, Object.assign({}, harbor.terms, {floor: {suite: 300}}), keys);
  assert.deepEqual([(await check(invalid)).ready, (await check(invalid)).sealedTerms.state], [false, "refused"]);
  // An invalid offer: each problem names a field; the sealed terms are not checked.
  const broken = new FakeWeb();
  await broken.publishOffer(HARBOR, Object.assign({}, harbor.offer, {currency: "euro", terms: ["deadline"]}), null, keys);
  const wrong = await check(broken);
  assert.equal(wrong.ready, false);
  assert.deepEqual(wrong.publicFile.problems, [
    "\"currency\" must be an ISO 4217 code, such as \"EUR\".",
    "\"terms\" may list \"deadline\" only when an item gives \"readyInDays\".",
  ]);
  assert.equal(wrong.sealedTerms.state, "not-checked");
  // Expired.
  const late = await check(web, HARBOR, Date.parse("2027-02-02T00:00:00Z"));
  assert.deepEqual([late.ready, late.publicFile.expired], [false, true]);
  // A Guild Street member's folder, and an empty folder.
  const mina = await sample("mina");
  const members = new FakeWeb();
  await members.publish(MINA, mina.data, mina.terms, keys);
  const member = await check(members, MINA);
  assert.deepEqual([member.ready, member.kind, member.id, member.publicFile.file, member.sealedTerms.state], [true, "guild-member", "mina", "member.json", "used"]);
  const empty = await check(new FakeWeb(), "https://empty.example/");
  assert.equal(empty.ready, false);
  assert.equal(empty.text, "Not ready: the folder has neither offer.json nor member.json.");
});
