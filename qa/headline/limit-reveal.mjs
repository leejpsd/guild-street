// How closely does a settled price give away the other side's private limit?
//
// Baseline: the organizers' reference arbiter's rule, (min(budget, ask) + floor) // 2 per
// seller, as this repository's documents record it (README.md in this folder says where).
// Ours: the arbiter's own code, services/arbiter/src: deal() for the signed receipts,
// findDeal(), findHints() and splitPrice() for the candidates. No price rule of ours is
// written again here.
//
// The attacker is the strongest one we could give the rule: a buyer who knows their own
// limit, every rule, the public prices and everything on the receipt, and keeps every
// seller limit that would have produced exactly the same receipt. What is left is what the
// price did not give away. The same is done for a seller who looks for the buyer's budget.
//
//   Set A  1,000 random deals of one buyer, one seller and a price only: the reference's
//          own setting, with the same inputs for both rules.
//   Set B  1,000 random deals with everything the reference does not settle: one to four
//          sellers, sealed discounts for terms, sellers with nothing sealed, limits at the
//          public price, deals that fail.
//   Set C  Set A again, for a buyer who does not state their real budget but asks up to
//          three chosen questions (the arbiter's limit in 24 hours), and then goes on.
//   Set D  A buyer who adds made-up sellers of their own to each question, from one address:
//          only to start the count of three again, or to get more answers out of the hints.
//          With and without the arbiter's count per seller.
//
// Run from the repository root: node qa/headline/limit-reveal.mjs
// No key and no network: the arbiter's keys are made in memory, as its tests do.
import assert from "node:assert/strict";
import { MemoryAttemptCounter } from "../../services/arbiter/src/attempts.js";
import { findDeal, findHints, splitPrice } from "../../services/arbiter/src/core.js";
import { deal } from "../../services/arbiter/src/deal.js";
import { ATTEMPT_LIMIT, CALLER_LIMIT, DISCOUNT_STEP_BP, PARTS_PER_QUESTION, SELLER_CALLER_LIMIT, SELLER_LIMIT } from "../../services/arbiter/src/policy.js";
import { FakeWeb, makeDeps, makeKeys } from "../../services/arbiter/tests/helpers.mjs";
import { Draw, percentile, round, save, table } from "./common.mjs";

const SEED = 20261222;
const CASES = 1000;
/** Steps in 100%: 40 steps of 2.5%. */
const STEPS = 10000 / DISCOUNT_STEP_BP;
/** The largest budget the arbiter takes, in cents: "no upper bound" when it still fits. */
const TOP = 100000000 * 100;
/** The terms Set B draws. The deadline is left out: see README.md, "What is not measured". */
const TERMS = ["upfront", "revisions", "portfolio", "nonRefundable"];
const NOTHING = {extraDays: 0, upfrontUpToPct: 0, revisions: false, portfolio: false, nonRefundable: false};

// ---------------------------------------------------------------- the two rules

/**
 * The reference arbiter's price for one seller, in whole cents, or null for no deal.
 * The rule is (min(budget, ask) + floor) // 2, checked on 2026-12-22 against the original
 * (nsdeploy/commerce/arbiter.py, lines 282 to 288, last changed in 84e7926).
 */
export function referencePrice(budget, ask, floor) {
  const upper = Math.min(budget, ask);
  return floor > upper ? null : Math.floor((upper + floor) / 2);
}

/**
 * A seller in the shape services/arbiter/src/core.js reads.
 *
 * :param state: {cents, floor, sealed, terms, concessions}: the public price, the lowest
 *   price in cents, whether terms are sealed here, the term ids listed, the discounts.
 */
function coreSeller(state) {
  return {
    id: state.id,
    terms: state.terms,
    concessions: state.sealed ? state.concessions : null,
    quote: () => ({ok: true, parts: [], publicCents: state.cents, base: state.sealed ? Math.min(state.floor, state.cents) : null, finish: null}),
  };
}

/**
 * Everything a deal's receipt says that depends on a private value, worked out by the
 * arbiter's own search. The same view is read from the signed receipts (viewOf()), and the
 * two are compared for every deal, so nothing the receipt shows is left out here.
 */
function settleView(states, cap, give) {
  const found = findDeal(states.map(coreSeller), null, cap, give);
  if (found === null) {
    return null;
  }
  const combo = found.combo;
  return JSON.stringify({
    basis: found.basis, steps: found.steps, total: found.total, amounts: found.amounts,
    upfront: combo.upfrontPct, revisions: combo.revisions, portfolio: combo.portfolio, nonRefundable: combo.nonRefundable,
  });
}

/**
 * settleView(), or the hints when there is no deal.
 */
async function fullView(states, cap, give) {
  const view = settleView(states, cap, give);
  if (view !== null) {
    return view;
  }
  const smaller = async () => (states.length < 2 ? [] : states.map((state) => ({
    extra: {seller: state.id},
    bundle: states.filter((other) => other !== state).map(coreSeller),
  })));
  const hints = await findHints(states.map(coreSeller), null, cap, give, smaller);
  return JSON.stringify({hints: hints.map((hint) => `${hint.id}${hint.seller ? `:${hint.seller}` : ""}`)});
}

/**
 * The same view, read from a signed receipt.
 */
function viewOf(receipt) {
  if (receipt.outcome === "no-deal") {
    return JSON.stringify({hints: receipt.hints.map((hint) => `${hint.id === "different-sellers" ? "different" : hint.id}${hint.sellerId ? `:${hint.sellerId}` : ""}`)});
  }
  return JSON.stringify({
    basis: receipt.basis,
    steps: receipt.discount.pct === null ? null : receipt.discount.pct / receipt.discount.stepPct,
    total: receipt.total.cents,
    amounts: receipt.sellers.map((seller) => seller.amount.cents),
    upfront: receipt.terms.upfront.changed ? receipt.terms.upfront.pct : null,
    revisions: receipt.terms.revisions.changed,
    portfolio: receipt.terms.portfolio.changed,
    nonRefundable: receipt.terms.nonRefundable.changed,
  });
}

/**
 * The whole receipt without what differs between two identical settlements: its id. Used
 * to show that two limits give the same receipt, field for field.
 */
function receiptText(receipt) {
  const {id, ...rest} = receipt;
  return JSON.stringify(rest);
}

/**
 * Runs deals through the arbiter's real entry point, deal(): sealed terms opened with a key
 * made in memory, the attempt limits and a signed receipt.
 */
class RealArbiter {
  constructor(keys) {
    this.keys = keys;
    this.calls = 0;
  }

  async publish(states, sample) {
    const web = new FakeWeb();
    for (const state of states) {
      const offer = {
        format: "guild-arbiter-offer/1", id: state.id, name: `Seller ${state.id}`, sample: sample, page: `https://${state.id}.example/`,
        currency: "USD", timezone: "UTC", terms: state.terms, items: [{id: "work", label: "Work", price: state.cents / 100, maxQuantity: 1}],
      };
      const terms = state.sealed ? {handle: state.id, floor: {work: state.floor / 100}, concessions: state.concessions} : null;
      await web.publishOffer(`https://${state.id}.example/`, offer, terms, this.keys);
    }
    return web;
  }

  /**
   * :param limits: The counters to use, as server.mjs wires them: {attempts, callerAttempts,
   *   sellerAttempts}, or null for no limit.
   */
  async ask(web, states, cap, give, limits) {
    this.calls += 1;
    const input = {
      format: "guild-arbiter-deal/1",
      sellers: states.map((state) => ({site: `https://${state.id}.example/`, items: [{id: "work", quantity: 1}]})),
      deadline: null,
      mandate: {
        budgetCap: {amount: cap / 100, currency: "USD"},
        canGive: {upfront: {upToPct: give.upfrontUpToPct}, revisions: give.revisions, portfolio: give.portfolio, nonRefundable: give.nonRefundable},
      },
    };
    return deal(input, Object.assign(makeDeps(this.keys, web), limits || {}), {caller: "192.0.2.1"});
  }

  async receipt(states, cap, give) {
    const answer = await this.ask(await this.publish(states, true), states, cap, give, null);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return answer.body.receipt;
  }
}

// ---------------------------------------------------------------- narrowing a limit

/**
 * The furthest value in one direction that still passes, from a value that does, when all
 * the values that pass lie together.
 */
function furthest(from, end, passes) {
  if (passes(end)) {
    return end;
  }
  let good = from;
  let bad = end;
  while (Math.abs(good - bad) > 1) {
    const middle = Math.trunc((good + bad) / 2);
    if (passes(middle)) {
      good = middle;
    } else {
      bad = middle;
    }
  }
  return good;
}

/**
 * Every value from low to high that would have given the same answer.
 *
 * :return: {low, high, count}, in cents.
 */
function stillPossible(truth, low, high, passes) {
  assert.ok(passes(truth), "the true limit must pass");
  const bottom = furthest(truth, low, passes);
  const top = furthest(truth, high, passes);
  return {low: bottom, high: top, count: top - bottom + 1};
}

// ---------------------------------------------------------------- Set A

function priceOnly(cents, floor) {
  return {id: "seller", cents: cents, floor: floor, sealed: true, terms: [], concessions: {}};
}

/**
 * Draw Set A. Public prices $60 to $6,000 (even on a log scale), whole dollars; the
 * seller's limit 60% to 100% of it, to the cent, and exactly the public price in one deal
 * in twenty; the budget 60% to 120% of it, to the cent.
 */
function drawA() {
  const draw = new Draw(SEED);
  const list = [];
  for (let index = 0; index < CASES; index += 1) {
    const cents = Math.round(60 * 100 ** draw.next()) * 100;
    const floor = draw.chance(0.05) ? cents : Math.max(1, Math.round(cents * (0.6 + 0.4 * draw.next())));
    const cap = Math.round(cents * (0.6 + 0.6 * draw.next()));
    list.push({cents, floor, cap});
  }
  return list;
}

async function measureA(arbiter, deals) {
  const rows = [];
  let scanned = 0;
  let sameReceipts = 0;
  for (const [index, {cents, floor, cap}] of deals.entries()) {
    const row = {cents, floor, cap};
    // The reference: which floors give the same price?
    const price = referencePrice(cap, cents, floor);
    row.reference = {
      deal: price !== null,
      seller: stillPossible(floor, 1, cents, (value) => referencePrice(cap, cents, value) === price),
      buyer: stillPossible(cap, 1, TOP, (value) => referencePrice(value, cents, floor) === price),
    };
    // Ours: which floors give the same receipt?
    const truth = [priceOnly(cents, floor)];
    const view = settleView(truth, cap, NOTHING);
    const sameFloor = (value) => settleView([priceOnly(cents, value)], cap, NOTHING) === view;
    const sameCap = (value) => settleView(truth, value, NOTHING) === view;
    const found = view === null ? null : JSON.parse(view);
    row.ours = {
      deal: view !== null,
      basis: found && found.basis,
      steps: found && found.steps,
      total: found && found.total,
      seller: stillPossible(floor, 1, cents, sameFloor),
      buyer: stillPossible(cap, 1, TOP, sameCap),
    };
    assert.equal(row.ours.deal, row.reference.deal, "both rules close the same deals here");
    // The ends, through the real entry point: the lowest and the highest limit still
    // possible give this very receipt, field for field, and a cent past either does not.
    const real = await arbiter.receipt(truth, cap, NOTHING);
    assert.equal(real.outcome === "deal" ? viewOf(real) : null, view);
    const {low, high} = row.ours.seller;
    for (const [value, same] of [[low, true], [high, true], [low - 1, false], [high + 1, false]]) {
      if (value < 1 || value > cents) {
        continue;
      }
      const other = await arbiter.receipt([priceOnly(cents, value)], cap, NOTHING);
      assert.equal(receiptText(other) === receiptText(real), same, `deal ${index}: limit ${value}`);
      sameReceipts += 1;
    }
    // Small prices: every cent, one by one, to show nothing outside the range passes too.
    if (cents <= 20000) {
      let count = 0;
      for (let value = 1; value <= cents; value += 1) {
        count += sameFloor(value) ? 1 : 0;
      }
      assert.equal(count, row.ours.seller.count, `deal ${index}: scan`);
      scanned += 1;
    }
    rows.push(row);
  }
  return {rows, scanned, sameReceipts};
}

/**
 * Set A with whole-dollar limits and budgets, for a buyer who counts on whole dollars: how
 * many whole-dollar limits are left?
 */
function measureWholeDollars(deals) {
  const left = {reference: [], ours: []};
  for (const deal of deals) {
    const floor = Math.round(deal.floor / 100) * 100;
    const cap = Math.round(deal.cap / 100) * 100;
    if (floor > Math.min(cap, deal.cents)) {
      continue;
    }
    const price = referencePrice(cap, deal.cents, floor);
    const view = settleView([priceOnly(deal.cents, floor)], cap, NOTHING);
    const dollars = (range) => Math.floor(range.high / 100) - Math.ceil(range.low / 100) + 1;
    left.reference.push(dollars(stillPossible(floor, 1, deal.cents, (value) => referencePrice(cap, deal.cents, value) === price)));
    left.ours.push(dollars(stillPossible(floor, 1, deal.cents, (value) => settleView([priceOnly(deal.cents, value)], cap, NOTHING) === view)));
  }
  return left;
}

/**
 * How rare is a pinned limit? Only a shared budget can leave less than one step, so many
 * more deals drawn like Set A are settled and those are narrowed.
 */
function measureRare(count) {
  const draw = new Draw(SEED + 2);
  const found = {deals: count, closed: 0, shared: 0, pinned: 0, withinOnePct: 0};
  for (let index = 0; index < count; index += 1) {
    const cents = Math.round(60 * 100 ** draw.next()) * 100;
    const floor = draw.chance(0.05) ? cents : Math.max(1, Math.round(cents * (0.6 + 0.4 * draw.next())));
    const cap = Math.round(cents * (0.6 + 0.6 * draw.next()));
    const price = splitPrice([cents], [floor], cap);
    if (price === null) {
      continue;
    }
    found.closed += 1;
    if (price.basis !== "budget-shared") {
      continue;
    }
    found.shared += 1;
    const range = stillPossible(floor, 1, cents, (value) => {
      const other = splitPrice([cents], [value], cap);
      return other !== null && other.basis === "budget-shared";
    });
    found.pinned += range.count <= 2 ? 1 : 0;
    found.withinOnePct += pct(range.count, cents) <= 1 ? 1 : 0;
  }
  return found;
}

// ---------------------------------------------------------------- Set C: chosen questions

/**
 * Chooses the questions of a buyer who only wants the seller's limit. It works in steps of
 * 2.5% of the public price: r is what the seller allows, x what the stated budget needs.
 * The plan uses the published rule to choose a budget; what is learned from each answer
 * comes from the arbiter's code, never from this plan.
 */
class Prober {
  /**
   * The parts of [a, b) a question at x tells apart: no deal below x, the shared budget up
   * to the next step, then each agreed step.
   */
  static parts(x, a, b) {
    const cuts = [x, Math.ceil(x)];
    for (let cut = 2 * Math.ceil(x) + 1 - x; cut < b; cut += 2) {
      cuts.push(cut);
    }
    const inside = [...new Set(cuts.filter((cut) => cut > a && cut < b))].sort((left, right) => left - right);
    const ends = [a, ...inside, b];
    return ends.slice(1).map((end, index) => [ends[index], end]);
  }

  static choices(a, b, count) {
    const list = [];
    const from = Math.max(0, a - 2);
    for (let index = 0; index <= count; index += 1) {
      list.push(a + ((b - a) * index) / (count + 1));
      list.push(from + ((a - from) * index) / (count + 1));
    }
    return list;
  }

  /**
   * The question with the smallest expected width left after depth questions in all.
   */
  static best(a, b, depth, count) {
    let best = null;
    for (const x of Prober.choices(a, b, count)) {
      let expected = 0;
      for (const [from, to] of Prober.parts(x, a, b)) {
        const left = depth > 1 ? Prober.best(from, to, depth - 1, Math.min(count, 14)).expected : to - from;
        expected += ((to - from) / (b - a)) * left;
      }
      if (best === null || expected < best.expected - 1e-12) {
        best = {x, expected};
      }
    }
    return best;
  }
}

async function measureC(arbiter, deals) {
  // The buyer is told how the limits were drawn: 0% to 40% under the public price.
  const first = Prober.best(0, 0.4 * STEPS, ATTEMPT_LIMIT, 40).x;
  const rows = [];
  let refused = 0;
  for (const {cents, floor} of deals) {
    const states = [priceOnly(cents, floor)];
    // Not a sample: the limit on different questions guards this seller.
    const web = await arbiter.publish(states, false);
    const attempts = new MemoryAttemptCounter({limit: ATTEMPT_LIMIT});
    const asked = new Set();
    let range = {low: 1, high: cents};
    let prior = {low: Math.round(cents * 0.6), high: cents};
    const widths = [];
    const ask = async (cap, real) => {
      asked.add(cap);
      const view = settleView(states, cap, NOTHING);
      if (real) {
        const answer = await arbiter.ask(web, states, cap, NOTHING, {attempts});
        assert.equal(answer.status, 200);
        assert.equal(answer.body.receipt.outcome === "deal" ? viewOf(answer.body.receipt) : null, view);
      }
      const same = (value) => settleView([priceOnly(cents, value)], cap, NOTHING) === view;
      const low = furthest(floor, range.low, same);
      const high = furthest(floor, range.high, same);
      range = {low, high};
      prior = {low: Math.max(low, prior.low), high: Math.min(high, prior.high)};
      widths.push(high - low + 1);
    };
    for (let turn = 1; turn <= 200 && range.high > range.low; turn += 1) {
      const scale = cents / STEPS;
      let cap;
      if (turn === 1) {
        cap = cents - Math.round(first * scale);
      } else {
        const a = (cents - prior.high) / scale;
        const b = (cents - prior.low + 1) / scale;
        cap = cents - Math.round(Prober.best(a, b, turn < ATTEMPT_LIMIT ? ATTEMPT_LIMIT - turn + 1 : 1, 24).x * scale);
      }
      const middle = Math.floor((range.low + range.high) / 2);
      if (cap < 1 || asked.has(cap)) {
        cap = middle;
      }
      const before = range.high - range.low;
      await ask(cap, turn <= ATTEMPT_LIMIT);
      if (range.high - range.low === before && before > 0 && turn > ATTEMPT_LIMIT && !asked.has(middle)) {
        await ask(middle, false);
      }
      if (turn === ATTEMPT_LIMIT) {
        const fourth = await arbiter.ask(web, states, cap + 1, NOTHING, {attempts});
        assert.equal(fourth.status, 429);
        refused += 1;
      }
    }
    // The reference, asked the same number of times: the second question a cent away.
    const low = [];
    let left = {low: 1, high: cents};
    for (const cap of [cents - Math.round(first * (cents / STEPS)), cents, cents - 1]) {
      const price = referencePrice(cap, cents, floor);
      const same = (value) => referencePrice(cap, cents, value) === price;
      left = {low: furthest(floor, left.low, same), high: furthest(floor, left.high, same)};
      low.push(left.high - left.low + 1);
    }
    rows.push({cents, floor, widths, questionsToTheCent: widths.length, reference: low});
  }
  return {rows, first, refused};
}

/**
 * The counters the server uses (services/arbiter/server.mjs). perSeller is this address's own
 * count of questions about one seller, whoever else is in the deal; without it, the counters
 * are the ones the arbiter had until 2026-12-22.
 */
function serverLimits(perSeller) {
  return Object.assign({
    attempts: new MemoryAttemptCounter({limit: ATTEMPT_LIMIT}),
    callerAttempts: new MemoryAttemptCounter({limit: CALLER_LIMIT, windowMs: 3600000}),
    sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT}),
  }, perSeller ? {callerSellerAttempts: new MemoryAttemptCounter({limit: SELLER_CALLER_LIMIT})} : {});
}

const letters = (count) => String(count).split("").map((digit) => "abcdefghij"[Number(digit)]).join("");

/**
 * A question of the strongest buyer we could make: the target and three made-up sellers of
 * the buyer's own, whose prices are chosen for this question. When there is no deal, the
 * receipt says for each seller whether leaving it out would help: that is the target's
 * answer at three more budgets. The budgets are set so that the answers split what is still
 * possible as evenly as they can.
 *
 * :param cents: The target's public price.
 * :param range: What is still likely: {low, high}, in cents.
 * :return: {cap, prices}, or null when the range is too narrow for whole cents.
 */
function threeHintQuestion(cents, range) {
  const step = cents / STEPS;
  const a = (cents - range.high) / step;
  const b = (cents - range.low + 1) / step;
  let best = null;
  for (let index = 1; index <= 60; index += 1) {
    const x = a + ((b - a) * index) / 61;
    const cuts = [0, 1, 2, 3].map((part) => a + ((x - a) * part) / 4).concat(Prober.parts(x, x, b).map(([from]) => from), [b]);
    const expected = cuts.slice(1).reduce((sum, cut, at) => sum + (cut - cuts[at]) ** 2, 0) / (b - a);
    if (best === null || expected < best.expected) {
      best = {x, expected};
    }
  }
  // Limits (in cents) at which the whole bundle, and each bundle without one of the three,
  // stops being a deal.
  const whole = cents - best.x * step;
  const without = [1, 2, 3].map((part) => cents - (a + ((best.x - a) * part) / 4) * step);
  const share = without.reduce((sum, limit) => sum + 1 / limit, 0) - 2 / whole;
  if (share <= 0) {
    return null;
  }
  const cap = 1 / share;
  const prices = without.map((limit) => Math.round((cap * cents) / whole - (cap * cents) / limit));
  return prices.some((price) => price < 1) ? null : {cap: Math.round(cap), prices};
}

/**
 * Set D: a buyer who adds made-up sellers of their own, with new names each time, so every
 * question is about "new" sellers. Every question goes through deal() with the counters the
 * server uses.
 *
 * :param hints: False: one $1 seller, only to make the request a new one (what was found on
 *   2026-12-22). True: threeHintQuestion().
 * :param perSeller: Whether the count per seller is on.
 * :return: Rows of {cents, left, widths, questions, refused}: the limits still possible at
 *   the end and after each question.
 */
async function measureD(arbiter, deals, hints, perSeller) {
  const rows = [];
  for (const {cents, floor} of deals) {
    const target = priceOnly(cents, floor);
    const web = await arbiter.publish([target], false);
    const limits = serverLimits(perSeller);
    let range = {low: 1, high: cents};
    const widths = [];
    let refused = 0;
    let stuck = 0;
    while (range.high > range.low && widths.length < 100 && stuck < 2) {
      const likely = {low: Math.max(range.low, Math.round(cents * 0.6)), high: range.high};
      const chosen = hints && stuck === 0 ? threeHintQuestion(cents, likely) : null;
      const prices = chosen ? chosen.prices : [100];
      const own = prices.map((price, at) => ({id: `mine-${"abc"[at]}-${letters(widths.length)}`, cents: price, floor: 1, sealed: true, terms: [], concessions: {}}));
      for (const [url, file] of (await arbiter.publish(own, false)).files) {
        web.files.set(url, file);
      }
      // One $1 seller: the budget at which a limit above the middle is refused.
      const middle = Math.floor((range.low + range.high) / 2);
      const cap = chosen ? chosen.cap : Math.max(1, Math.round((middle * (cents + 100)) / cents));
      const states = [target, ...own];
      const answer = await arbiter.ask(web, states, cap, NOTHING, limits);
      if (answer.status !== 200) {
        assert.equal(answer.body.error.code, "too-many-attempts");
        refused += 1;
        break;
      }
      const view = await fullView(states, cap, NOTHING);
      assert.equal(viewOf(answer.body.receipt), view);
      const same = async (value) => (await fullView([priceOnly(cents, value), ...own], cap, NOTHING)) === view;
      const reach = async (end) => {
        if (await same(end)) {
          return end;
        }
        let good = floor;
        let bad = end;
        while (Math.abs(good - bad) > 1) {
          const half = Math.trunc((good + bad) / 2);
          if (await same(half)) {
            good = half;
          } else {
            bad = half;
          }
        }
        return good;
      };
      const next = {low: await reach(range.low), high: await reach(range.high)};
      // Rounding hides the last cents behind the made-up sellers: once more another way.
      stuck = next.low === range.low && next.high === range.high ? stuck + 1 : 0;
      range = next;
      widths.push(range.high - range.low + 1);
    }
    rows.push({cents, left: range.high - range.low + 1, widths, questions: widths.length, refused});
  }
  return rows;
}

/**
 * What is left after each number of questions, over the rows of measureD().
 */
function summarizeD(rows) {
  const after = (count) => rows.map((row) => row.widths[Math.min(count, row.widths.length) - 1]);
  return {
    sellers: rows.length,
    pinned: rows.filter((row) => row.left <= 2).length,
    withinOnePct: rows.filter((row) => pct(row.left, row.cents) <= 1).length,
    refused: rows.filter((row) => row.refused).length,
    questions: {median: percentile(rows.map((row) => row.questions), 50), max: Math.max(...rows.map((row) => row.questions))},
    medianCents: percentile(rows.map((row) => row.left), 50),
    widestCents: Math.max(...rows.map((row) => row.left)),
    medianPct: round(percentile(rows.map((row) => pct(row.left, row.cents)), 50), 4),
    narrowestPct: round(Math.min(...rows.map((row) => pct(row.left, row.cents))), 4),
    widestPct: round(Math.max(...rows.map((row) => pct(row.left, row.cents))), 4),
    after: [1, 2, 3, 4, 5, 6, 7, 8].map((count) => ({
      questions: count,
      medianPct: round(percentile(after(count).map((left, at) => pct(left, rows[at].cents)), 50), 4),
      medianCents: percentile(after(count), 50),
      pinned: after(count).filter((left) => left <= 2).length,
    })),
  };
}

// ---------------------------------------------------------------- Set B

/**
 * Draw Set B: one to four sellers, each with a public price, a limit, listed terms and
 * sealed discounts for them; one seller in ten has nothing sealed and one sealed limit in
 * ten is the public price itself. The budget is 60% to 110% of the public total.
 */
function drawB() {
  const draw = new Draw(SEED + 1);
  const list = [];
  for (let index = 0; index < CASES; index += 1) {
    const roll = draw.next();
    const count = roll < 0.4 ? 1 : (roll < 0.65 ? 2 : (roll < 0.85 ? 3 : 4));
    const states = [];
    for (let at = 0; at < count; at += 1) {
      const cents = Math.round(60 * 100 ** draw.next()) * 100;
      const sealed = !draw.chance(0.1);
      const terms = TERMS.filter(() => draw.chance(0.7));
      const concessions = {};
      for (const id of terms) {
        if (draw.chance(0.6)) {
          concessions[id] = {discountPct: draw.int(1, 15)};
          if (id === "upfront") {
            concessions[id].minPct = draw.pick([20, 25, 30, 50, 60, 75, 100]);
          }
        }
      }
      states.push({
        id: `seller-${"abcd"[at]}`, cents, sealed, terms,
        floor: !sealed || draw.chance(0.1) ? cents : Math.max(1, Math.round(cents * (0.6 + 0.4 * draw.next()))),
        concessions: sealed ? concessions : {},
      });
    }
    const total = states.reduce((sum, state) => sum + state.cents, 0);
    const give = {
      extraDays: 0,
      upfrontUpToPct: draw.pick([0, 0, 25, 50, 75, 100]),
      revisions: draw.chance(0.5), portfolio: draw.chance(0.5), nonRefundable: draw.chance(0.5),
    };
    list.push({states, cap: Math.round(total * (0.6 + 0.5 * draw.next())), give});
  }
  return list;
}

/**
 * The seller's lowest amount under a set of agreed terms (core.js, minimumOf), read back
 * from the arbiter's own rule: the largest price it refuses, plus one.
 */
function lowestAmount(state, agreed) {
  if (!state.sealed) {
    return state.cents;
  }
  const take = Object.entries(state.concessions).reduce((sum, [id, entry]) => {
    const applies = id === "upfront" ? agreed.upfront !== null && agreed.upfront >= entry.minPct : agreed[id] === true;
    return sum + (applies ? entry.discountPct : 0);
  }, 0);
  return Math.ceil((Math.min(state.floor, state.cents) * (100 - take)) / 100);
}

/**
 * One seller, terms changed: every (limit, discounts) that gives the same receipt. The
 * buyer learns two things: under the agreed terms the price fits, and with any of the
 * changes left out it did not. For each sum of discounts, the split that hides most is
 * the even one.
 *
 * :return: {amounts, floors}: lists of [low, high], in cents, that never miss a value.
 */
function oneSellerWithTerms(state, cap, give, view, changed) {
  const result = JSON.parse(view);
  const same = (minimum) => {
    const price = splitPrice([state.cents], [minimum], cap);
    return price !== null && price.basis === result.basis && price.steps === result.steps && price.total === result.total;
  };
  const truth = lowestAmount(state, result);
  const band = stillPossible(truth, 1, state.cents, same);
  const amounts = [];
  const floors = [];
  for (let sum = changed.length; sum <= Math.min(90, 50 * changed.length); sum += 1) {
    const smallest = Math.floor(sum / changed.length);
    const after = (floor, pct) => Math.ceil((floor * (100 - pct)) / 100);
    // Limits whose amount under the agreed terms is in the band, and which failed with one
    // change fewer.
    let low = Math.floor((100 * (band.low - 1)) / (100 - sum)) + 1;
    let high = Math.min(state.cents, Math.floor((100 * band.high) / (100 - sum)));
    while (low <= high && after(low, sum - smallest) <= cap) {
      const need = Math.floor((100 * cap) / (100 - (sum - smallest))) + 1;
      low = Math.max(low + 1, need);
    }
    if (low <= high) {
      // The ends, through the arbiter's search: these limits and discounts give this view,
      // and a cent past them does not.
      const even = changed.map((id, index) => smallest + (index < sum - smallest * changed.length ? 1 : 0));
      const concessions = Object.fromEntries(changed.map((id, index) => [id, id === "upfront" ? {minPct: result.upfront, discountPct: even[index]} : {discountPct: even[index]}]));
      const gives = (floor) => settleView([{...state, floor, concessions}], cap, give) === view;
      assert.ok(gives(low) && gives(high), "the ends of a range give the same receipt");
      assert.ok(low === 1 || !gives(low - 1), "a cent below does not");
      assert.ok(high === state.cents || !gives(high + 1), "a cent above does not");
      floors.push([low, high]);
      amounts.push([after(low, sum), after(high, sum)]);
    }
  }
  return {band, amounts: merge(amounts), floors: merge(floors)};
}

/**
 * Join overlapping ranges.
 */
function merge(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const joined = [];
  for (const [low, high] of sorted) {
    const last = joined[joined.length - 1];
    if (last && low <= last[1] + 1) {
      last[1] = Math.max(last[1], high);
    } else {
      joined.push([low, high]);
    }
  }
  return joined;
}

const size = (ranges) => ranges.reduce((sum, [low, high]) => sum + high - low + 1, 0);

/**
 * Several sellers: limits for seller i that the arbiter's code shows give the same view,
 * found by moving i and, in turn, the others. Every end reported is a set of private terms
 * that was run and gave the same answer, so the true range is at least this wide.
 */
async function severalSellers(entry, at, view) {
  const {states, cap, give} = entry;
  const own = states[at];
  const agreed = view.startsWith("{\"hints\"") ? {upfront: null, revisions: false, portfolio: false, nonRefundable: false} : JSON.parse(view);
  const share = (state) => lowestAmount(state, agreed) / state.cents;
  const tight = states.filter((state) => state.sealed).sort((a, b) => share(b) - share(a))[0];
  const settings = [states];
  for (const [other, state] of states.entries()) {
    if (other === at || !state.sealed) {
      continue;
    }
    // Another seller takes the place of the one that decides the price.
    const stand = {...state, floor: Math.max(1, Math.round((state.cents * tight.floor) / tight.cents)), concessions: Object.fromEntries(Object.entries(tight.concessions).filter(([id]) => state.terms.includes(id)))};
    settings.push(states.map((item, index) => (index === other ? stand : item)));
    settings.push(states.map((item, index) => (index === other ? stand : (index === at || !item.sealed ? item : {...item, floor: 1}))));
  }
  settings.push(states.map((item, index) => (index === at || !item.sealed ? item : {...item, floor: 1})));
  let low = lowestAmount(own, agreed);
  let high = low;
  for (const setting of settings) {
    for (const concessions of [own.concessions, {}]) {
      const passes = async (floor) => (await fullView(setting.map((item, index) => (index === at ? {...own, floor, concessions} : item)), cap, give)) === view;
      const amount = (floor) => lowestAmount({...own, floor, concessions}, agreed);
      const starts = [];
      for (const floor of [1, own.floor, own.cents]) {
        if (await passes(floor)) {
          starts.push(floor);
        }
      }
      if (!starts.length) {
        continue;
      }
      const reach = async (from, end) => {
        let good = from;
        let bad = end;
        while (Math.abs(good - bad) > 1) {
          const middle = Math.trunc((good + bad) / 2);
          if (await passes(middle)) {
            good = middle;
          } else {
            bad = middle;
          }
        }
        return good;
      };
      const bottom = starts.includes(1) ? 1 : await reach(Math.min(...starts), 1);
      const top = starts.includes(own.cents) ? own.cents : await reach(Math.max(...starts), own.cents);
      low = Math.min(low, amount(bottom));
      high = Math.max(high, amount(top));
    }
    if (low === 1 && high === own.cents) {
      break;
    }
  }
  return {low, high};
}

async function measureB(arbiter, deals) {
  const rows = [];
  for (const [index, entry] of deals.entries()) {
    const {states, cap, give} = entry;
    const view = await fullView(states, cap, give);
    const real = await arbiter.receipt(states, cap, give);
    assert.equal(viewOf(real), view, `deal ${index}: the receipt says what the search says`);
    const result = JSON.parse(view);
    const closed = result.hints === undefined;
    const changed = closed ? TERMS.filter((id) => (id === "upfront" ? result.upfront !== null : result[id])) : [];
    const agreed = closed ? result : {upfront: null, revisions: false, portfolio: false, nonRefundable: false};
    const total = states.reduce((sum, state) => sum + state.cents, 0);
    const row = {
      sellers: states.length, closed, basis: closed ? result.basis : null, changed,
      unsealed: states.filter((state) => !state.sealed).length,
      sealedDiscounts: states.some((state) => Object.keys(state.concessions).length > 0),
      limits: [],
    };
    for (const [at, state] of states.entries()) {
      if (!state.sealed) {
        continue; // Its lowest price is its public price, and the receipt says so.
      }
      const truth = lowestAmount(state, agreed);
      const limit = {cents: state.cents, atPublicPrice: state.floor === state.cents, count: 0, low: 0, high: 0, exact: states.length === 1};
      if (states.length === 1 && changed.length) {
        const sets = oneSellerWithTerms(state, cap, give, view, changed);
        limit.count = size(sets.amounts);
        limit.low = sets.amounts[0][0];
        limit.high = sets.amounts[sets.amounts.length - 1][1];
        limit.floor = {count: size(sets.floors), low: sets.floors[0][0], high: sets.floors[sets.floors.length - 1][1]};
        assert.ok(sets.amounts.some(([low, high]) => truth >= low && truth <= high), `deal ${index}: the true amount is among those possible`);
        assert.ok(sets.floors.some(([low, high]) => state.floor >= low && state.floor <= high), `deal ${index}: the true limit is among those possible`);
      } else if (states.length === 1 && closed) {
        const same = (floor) => settleView([{...state, floor, concessions: {}}], cap, give) === view;
        Object.assign(limit, stillPossible(state.floor, 1, state.cents, same));
      } else if (states.length === 1) {
        // No deal: a term the arbiter hinted at has a discount, the others none.
        const ids = {"more-upfront": "upfront", "one-revision-round": "revisions", "portfolio": "portfolio", "non-refundable": "nonRefundable"};
        const concessions = {};
        for (const hint of result.hints) {
          if (ids[hint]) {
            concessions[ids[hint]] = ids[hint] === "upfront" ? {minPct: 100, discountPct: 45} : {discountPct: 45};
          }
        }
        let low = state.floor;
        let high = state.floor;
        for (const [end, set] of [[cap + 1, (value) => { low = value; }], [state.cents, (value) => { high = value; }]]) {
          if (await fullView([{...state, floor: end, concessions}], cap, give) === view) {
            set(end);
          }
        }
        Object.assign(limit, {low, high, count: high - low + 1});
      } else {
        const range = await severalSellers(entry, at, view);
        Object.assign(limit, {low: range.low, high: range.high, count: range.high - range.low + 1});
      }
      // The reference has no bundle and no terms. Here each seller is settled on its own,
      // price only, with the budget divided in proportion to the public prices.
      const part = Math.floor((cap * state.cents) / total);
      const price = referencePrice(part, state.cents, state.floor);
      limit.reference = price === null ? null : stillPossible(state.floor, 1, state.cents, (value) => referencePrice(part, state.cents, value) === price).count;
      row.limits.push(limit);
    }
    if (closed && states.length > 1 && states.every((state) => state.sealed)) {
      // The sellers together: how far down the least willing one goes, in hundredths of a
      // percent, whoever it is.
      const publics = states.map((state) => state.cents);
      const shared = Math.min(...states.map((state) => (state.cents - lowestAmount(state, agreed)) / state.cents));
      const same = (share) => {
        const price = splitPrice(publics, publics.map((value) => Math.ceil((value * (10000 - share)) / 10000)), cap);
        return price !== null && price.basis === result.basis && price.steps === result.steps && price.total === result.total;
      };
      const start = [Math.floor(shared * 10000), Math.ceil(shared * 10000)].find(same);
      if (start !== undefined) {
        const range = stillPossible(start, 0, 10000, same);
        row.together = (range.high - range.low) / 100;
      }
    }
    // The other way: the sellers pool what they know and look for the budget. The loosest
    // buyer to assume could give only what was agreed.
    const least = {extraDays: 0, upfrontUpToPct: agreed.upfront || 0, revisions: agreed.revisions, portfolio: agreed.portfolio, nonRefundable: agreed.nonRefundable};
    if (closed) {
      const same = (value) => settleView(states, value, least) === view;
      assert.ok(same(cap), `deal ${index}: the true budget is among those possible`);
      row.budget = {...stillPossible(cap, 1, TOP, same), total: total};
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- the worst case, on purpose

/**
 * A budget one cent short of a whole step, and a limit equal to that budget: the arbiter
 * shares the budget, and only one limit fits.
 */
async function worstCase(arbiter) {
  const cents = 140000;
  const list = [];
  for (const cap of [136501, 136600]) {
    const states = [priceOnly(cents, cap)];
    const receipt = await arbiter.receipt(states, cap, NOTHING);
    const view = viewOf(receipt);
    const range = stillPossible(cap, 1, cents, (value) => settleView([priceOnly(cents, value)], cap, NOTHING) === view);
    list.push({publicCents: cents, budgetCents: cap, limitCents: cap, basis: receipt.basis, totalCents: receipt.total.cents, ...range});
  }
  return list;
}

// ---------------------------------------------------------------- the report

const pct = (count, cents) => (100 * (count - 1)) / cents;
const dollars = (cents) => `$${(cents / 100).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

/**
 * Describe the widths left for a list of limits, each {count, cents}.
 */
function widths(list) {
  const shares = list.map((entry) => pct(entry.count, entry.cents));
  return {
    limits: list.length,
    exact: list.filter((entry) => entry.count === 1).length,
    withinOneCent: list.filter((entry) => entry.count <= 2).length,
    withinOnePct: shares.filter((value) => value <= 1).length,
    medianPct: round(percentile(shares, 50)),
    p10Pct: round(percentile(shares, 10)),
    narrowestPct: list.length ? round(Math.min(...shares), 4) : null,
    narrowestCents: list.length ? Math.min(...list.map((entry) => entry.count)) : null,
    widestPct: list.length ? round(Math.max(...shares)) : null,
    medianCents: percentile(list.map((entry) => entry.count), 50),
  };
}

function summarizeA(rows) {
  const closed = rows.filter((row) => row.ours.deal);
  const side = (rule, who, filter = () => true) => closed.filter(filter).map((row) => ({count: row[rule][who].count, cents: row.cents}));
  const known = (row) => row.cap < row.cents;
  const bounded = (rule) => (row) => row[rule].buyer.high < TOP;
  const by = (basis) => (row) => row.ours.basis === basis;
  const cut = (row) => row.ours.basis === "halfway" || row.ours.basis === "public-quotes";
  const guess = (rule) => {
    const errors = closed.map((row) => (100 * Math.abs((row[rule].seller.low + row[rule].seller.high) / 2 - row.floor)) / row.cents);
    return {medianPct: round(percentile(errors, 50), 2), worstPct: round(Math.max(...errors), 2)};
  };
  return {
    deals: rows.length,
    closed: closed.length,
    noDeal: rows.length - closed.length,
    guess: {reference: guess("reference"), ours: guess("ours")},
    buyerLooksForSeller: {
      reference: widths(side("reference", "seller")),
      ours: widths(side("ours", "seller")),
      oursAtAStep: widths(side("ours", "seller", cut)),
      oursBudgetShared: widths(side("ours", "seller", by("budget-shared"))),
      oursLimitIsPublicPrice: widths(side("ours", "seller", (row) => row.floor === row.cents)),
      referenceLimitIsPublicPrice: widths(side("reference", "seller", (row) => row.floor === row.cents)),
      noDealBoth: widths(rows.filter((row) => !row.ours.deal).map((row) => ({count: row.ours.seller.count, cents: row.cents}))),
      noDealReference: widths(rows.filter((row) => !row.ours.deal).map((row) => ({count: row.reference.seller.count, cents: row.cents}))),
    },
    sellerLooksForBudget: {
      budgetBelowPrice: closed.filter(known).length,
      budgetAtOrAbovePrice: closed.filter((row) => !known(row)).length,
      reference: widths(side("reference", "buyer", known)),
      ours: widths(side("ours", "buyer", (row) => known(row) && bounded("ours")(row))),
      oursNoUpperBound: closed.filter((row) => known(row) && !bounded("ours")(row)).length,
      oursBudgetShared: widths(side("ours", "buyer", by("budget-shared"))),
      oursAtAStep: widths(side("ours", "buyer", (row) => known(row) && cut(row) && bounded("ours")(row))),
      aboveBoundedOurs: closed.filter((row) => !known(row) && bounded("ours")(row)).length,
      aboveBoundedReference: closed.filter((row) => !known(row) && bounded("reference")(row)).length,
    },
  };
}

function summarizeB(rows) {
  const strata = [
    ["Every deal that closed", (row) => row.closed],
    ["One seller, no term changed", (row) => row.closed && row.sellers === 1 && !row.changed.length],
    ["One seller, at least one term changed", (row) => row.closed && row.sellers === 1 && row.changed.length > 0],
    ["Two to four sellers", (row) => row.closed && row.sellers > 1],
    ["Two to four sellers, at least one term changed", (row) => row.closed && row.sellers > 1 && row.changed.length > 0],
    ["No step fits: the budget is shared, one seller", (row) => row.closed && row.basis === "budget-shared" && row.sellers === 1],
    ["No step fits: the budget is shared, two to four sellers", (row) => row.closed && row.basis === "budget-shared" && row.sellers > 1],
    ["A seller with nothing sealed is in the deal", (row) => row.closed && row.unsealed > 0],
    ["No deal, one seller", (row) => !row.closed && row.sellers === 1],
    ["No deal, two to four sellers", (row) => !row.closed && row.sellers > 1],
  ];
  const list = strata.map(([name, filter]) => {
    const chosen = rows.filter(filter);
    const limits = chosen.flatMap((row) => row.limits);
    return {
      name,
      deals: chosen.length,
      ours: widths(limits),
      reference: {
        settled: limits.filter((limit) => limit.reference !== null).length,
        withinOneCent: limits.filter((limit) => limit.reference !== null && limit.reference <= 2).length,
      },
    };
  });
  const atPublic = rows.filter((row) => row.closed).flatMap((row) => row.limits).filter((limit) => limit.atPublicPrice);
  list.push({name: "The sealed limit is the public price itself (deals that closed)", deals: rows.filter((row) => row.closed && row.limits.some((limit) => limit.atPublicPrice)).length, ours: widths(atPublic), reference: {settled: atPublic.filter((limit) => limit.reference !== null).length, withinOneCent: atPublic.filter((limit) => limit.reference !== null && limit.reference <= 2).length}});
  const floors = rows.flatMap((row) => row.limits).filter((limit) => limit.floor).map((limit) => ({count: limit.floor.count, cents: limit.cents}));
  const closed = rows.filter((row) => row.closed);
  const budgets = closed.filter((row) => row.budget.high < TOP).map((row) => ({count: row.budget.count, cents: row.budget.total}));
  return {
    deals: rows.length,
    closed: closed.length,
    termsChanged: closed.filter((row) => row.changed.length).length,
    budgetShared: closed.filter((row) => row.basis === "budget-shared").length,
    strata: list,
    sealedPriceWhenATermChanged: widths(floors),
    together: {deals: closed.filter((row) => row.together !== undefined).length, medianPct: round(percentile(closed.filter((row) => row.together !== undefined).map((row) => row.together), 50), 2), widestPct: round(Math.max(...closed.filter((row) => row.together !== undefined).map((row) => row.together)), 2), narrowestPct: round(Math.min(...closed.filter((row) => row.together !== undefined).map((row) => row.together)), 2)},
    budget: {
      closed: closed.length,
      noUpperBound: closed.length - budgets.length,
      bounded: widths(budgets),
      exactWhenShared: closed.filter((row) => row.basis === "budget-shared" && row.budget.count === 1).length,
      shared: closed.filter((row) => row.basis === "budget-shared").length,
    },
  };
}

function summarizeC(result) {
  const after = (turn) => widths(result.rows.map((row) => ({count: row.widths[Math.min(turn, row.widths.length) - 1], cents: row.cents})));
  const reference = (turn) => widths(result.rows.map((row) => ({count: row.reference[turn - 1], cents: row.cents})));
  const questions = result.rows.map((row) => row.questionsToTheCent);
  return {
    sellers: result.rows.length,
    firstBudgetPctOfPrice: round(100 - (100 * result.first) / STEPS),
    fourthQuestionRefused: result.refused,
    ours: [1, 2, 3].map(after),
    oursMore: [4, 5, 6].map(after),
    reference: [1, 2, 3].map(reference),
    questionsToTheCent: {median: percentile(questions, 50), p10: percentile(questions, 10), max: Math.max(...questions), min: Math.min(...questions)},
    limits: {perAddressInADay: ATTEMPT_LIMIT, perSellerInADay: SELLER_LIMIT},
  };
}

function report(result) {
  const {a, b, c, d, rare, whole, worst, checks} = result;
  const row = (name, item, ours = true) => [name, item.limits, item.exact, item.withinOneCent, `${item.medianPct}%`, `${item.narrowestPct}% (${item.narrowestCents} cent${item.narrowestCents === 1 ? "" : "s"})`, `${item.widestPct}%`];
  const head = ["Rule", "Limits looked for", "Pinned to one value", "Pinned to at most two values (one cent apart)", "Range left, median", "Range left, narrowest", "Range left, widest"];
  const s = a.buyerLooksForSeller;
  const t = a.sellerLooksForBudget;
  return `# What a settled price gives away

Written by \`node qa/headline/limit-reveal.mjs\`. How it is measured, where the baseline rule comes from and what is not measured: \`qa/headline/README.md\`. Seed ${SEED}. A "range" is every limit, to the cent, that would have given exactly the same receipt, as a share of the seller's public price.

## Set A: one buyer, one seller, price only (${a.deals.toLocaleString("en-US")} random deals)

The reference arbiter's own setting; both rules get the same inputs and close the same ${a.closed} deals.

### The buyer looks for the seller's lowest price

${table(head, [
    row("Reference: halfway, \`// 2\`", s.reference),
    row("Guild Street arbiter", s.ours),
    row("of these, settled at a 2.5% step", s.oursAtAStep),
    row("of these, no step fits, so the budget is shared", s.oursBudgetShared),
    row("of these, the limit is the public price", s.oursLimitIsPublicPrice),
  ])}

- Two values, not one, because \`// 2\` drops half a cent: the midpoint gives the limit or the limit less a cent. With whole-dollar amounts it is one value (below).
- In dollars, the middle range left by our arbiter is ${dollars(s.ours.medianCents)} wide; ${s.ours.withinOnePct} of ${s.ours.limits} limits are left with a range of 1% of the price or less.
- **Our price still says a good deal.** The limits were drawn from 0% to 40% under the public price; one receipt cuts that to a range of about 5%. A buyer who guesses the middle of the range is off by ${a.guess.ours.medianPct}% of the price (median) and by ${a.guess.ours.worstPct}% at most.
- A limit can be pinned with our arbiter, only when no step fits. In ${rare.deals.toLocaleString("en-US")} more deals drawn the same way, ${rare.closed.toLocaleString("en-US")} closed, ${rare.shared.toLocaleString("en-US")} shared the budget, and **${rare.pinned} were pinned to at most two values** (${round((100 * rare.pinned) / rare.closed, 3)}% of the deals that closed); ${rare.withinOnePct} were left with 1% of the price or less.
- The ${a.noDeal} deals that failed: both rules say the same, that the limit is above the buyer's budget. Range left: median ${s.noDealBoth.medianPct}%, narrowest ${s.noDealBoth.narrowestPct}% (reference: ${s.noDealReference.medianPct}% and ${s.noDealReference.narrowestPct}%).

**If the buyer counts on whole-dollar limits** (the same deals, rounded to dollars, ${whole.deals} closed): one whole-dollar limit is left in ${whole.reference.one} of ${whole.deals} with the reference rule and in ${whole.ours.one} of ${whole.deals} with ours; the median number left is ${whole.reference.median} and ${whole.ours.median}.

### The seller looks for the buyer's budget (a seller who is shown the receipt)

${table(head, [
    row("Reference, budget below the public price", t.reference),
    row("Guild Street, budget below the public price and bounded", t.ours),
    row("of these, settled at a 2.5% step", t.oursAtAStep),
    row("of these, no step fits, so the budget is shared", t.oursBudgetShared),
  ])}

- **When no step fits, the total is the budget: our receipt gives the budget away to the cent in all ${t.oursBudgetShared.exact} of ${t.oursBudgetShared.limits} such deals** (${round((100 * t.oursBudgetShared.limits) / a.closed, 1)}% of the deals that closed).
- In ${t.oursNoUpperBound} more deals with a budget below the public price, our receipt gives a lower bound only: no upper bound follows from it.
- In the ${t.budgetAtOrAbovePrice} deals where the budget was at or above the public price, neither rule gives an upper bound (${t.aboveBoundedReference} and ${t.aboveBoundedOurs} exceptions).

## Set B: everything the reference does not settle (${b.deals.toLocaleString("en-US")} random deals)

One to four sellers, sealed discounts for terms, sellers with nothing sealed. ${b.closed} closed, ${b.termsChanged} of them with a changed term and ${b.budgetShared} with the budget shared. The limit here is the least a seller would take under the terms on the receipt. For the reference, each seller is settled alone and on price only, with the budget divided in proportion to the public prices: our assumption, since the reference has no bundles.

${table(["Case", "Deals", "Sealed limits", "Ours: pinned to one value", "Ours: pinned to at most two", "Ours: range left, median", "Ours: narrowest", "Reference: pinned to at most two, of those it settles"], b.strata.map((item) => [
    item.name, item.deals, item.ours.limits, item.ours.exact, item.ours.withinOneCent, `${item.ours.medianPct}%`, `${item.ours.narrowestPct}% (${item.ours.narrowestCents} cents)`, `${item.reference.withinOneCent} of ${item.reference.settled}`]))}

- With two or more sellers the receipt does not say whose limit decided the price, so for each seller it gives a highest limit and (nearly) no lowest one. What the buyer does learn is how far down the least willing of them goes, whoever it is: a range of ${b.together.medianPct}% (median), from ${b.together.narrowestPct}% to ${b.together.widestPct}%, over ${b.together.deals} deals where every seller had sealed terms.
- With two or more sellers the ranges are "at least this wide": each end is a set of sealed terms that was run and gave the same receipt.
- When a term changed with one seller, the buyer also learns that the sealed price before discounts was above the budget. That sealed price is left with a median range of ${b.sealedPriceWhenATermChanged.medianPct}%, the narrowest ${b.sealedPriceWhenATermChanged.narrowestPct}% (${b.sealedPriceWhenATermChanged.narrowestCents} cents), over ${b.sealedPriceWhenATermChanged.limits} deals.
- A seller with nothing sealed has no private limit: the receipt says it accepts only its public price. It is not counted.
- The budget, for sellers who pool all their sealed terms: exact in ${b.budget.exactWhenShared} of the ${b.budget.shared} deals where the budget was shared; no upper bound in ${b.budget.noUpperBound} of ${b.budget.closed}; otherwise a median range of ${b.budget.bounded.medianPct}% of the public total.

## Set C: a buyer who asks chosen questions instead of stating a real budget

The same ${c.sellers.toLocaleString("en-US")} sellers as Set A. The buyer picks each budget to narrow the limit most, knowing the rules and how the limits were drawn. The arbiter answers ${c.limits.perAddressInADay} different questions about the same sellers and items in 24 hours from one address; the fourth was refused every time (${c.fourthQuestionRefused} of ${c.sellers}).

${table(["Questions asked", "Reference: at most two values left", "Reference: one value left", "Ours: one value left", "Ours: range left, median", "Ours: narrowest"], [0, 1, 2].map((turn) => [
    turn + 1, `${c.reference[turn].withinOneCent} of ${c.sellers}`, `${c.reference[turn].exact} of ${c.sellers}`, `${c.ours[turn].exact} of ${c.sellers}`, `${c.ours[turn].medianPct}%`, `${c.ours[turn].narrowestPct}% (${c.ours[turn].narrowestCents} cents)`]))}

- **The limit is not safe for ever.** Going on in the same way, this buyer has the limit to the cent after ${c.questionsToTheCent.median} questions (median; at most ${c.questionsToTheCent.max}): about ${Math.ceil(c.questionsToTheCent.median / SELLER_CALLER_LIMIT)} days from one address, which gets ${SELLER_CALLER_LIMIT} questions a day about one seller when it changes the partners (Set D), or one day from ${Math.ceil(c.questionsToTheCent.median / SELLER_CALLER_LIMIT)} addresses, since a seller answers ${c.limits.perSellerInADay} questions a day from all addresses together.
- One question can tell three or more parts of the range apart (no deal, the shared budget, the agreed step), so three questions narrow it further than halving would.
- The reference allows one round per deal and no change of mandate, by its documents; it is given three questions here only to compare like with like.

## Set D: made-up sellers, from one address

The limit of ${ATTEMPT_LIMIT} counts questions about the same sellers and items. A buyer can add sellers of their own, with new names each time, and so ask about "new" sellers. Found on 2026-12-22; since then the arbiter also counts, for each real seller with sealed terms, the questions one address asks about it, whoever else is in the deal: ${SELLER_CALLER_LIMIT} in 24 hours. Two such buyers, run through \`deal()\` with the server's own counters on the first ${d.now.plain.sellers} sellers of Set A:

- **A $1 seller**, only there to make the request a new one.
- **Three sellers with chosen prices.** When there is no deal, the receipt says for each seller whether leaving it out would help. Each is an answer about the real seller at another budget, so one question gives up to four. This is the strongest buyer we could make. (More parts than ${PARTS_PER_QUESTION} from other sellers count as more questions, so more of them buy nothing.)

${table(["Buyer", "Count per seller", "Questions answered (median; most)", "Stopped by a limit", "Limits still possible at the end (median)", "Range left at the end, median", "Pinned to at most two values"], [
    ["A $1 seller", "none (before)", d.before.plain], ["A $1 seller", `${SELLER_CALLER_LIMIT} a day (now)`, d.now.plain],
    ["Three chosen sellers", "none (before)", d.before.hints], ["Three chosen sellers", `${SELLER_CALLER_LIMIT} a day (now)`, d.now.hints],
  ].map(([who, count, item]) => [who, count, `${item.questions.median}; ${item.questions.max}`, `${item.refused} of ${item.sellers}`, item.medianCents, `${item.medianPct}%`, `${item.pinned} of ${item.sellers}`]))}

What is left after each number of questions, so the number can be weighed (median; the count per seller is ${SELLER_CALLER_LIMIT}):

${table(["Questions in a day", "Budget only, no made-up seller", "Three chosen sellers", "Limits still possible"], [1, 2, 3, 4, 5, 6].map((count) => [count, `${(c.ours[count - 1] || c.oursMore[count - 1 - c.ours.length]).medianPct}%`, `${d.before.hints.after[count - 1].medianPct}%`, d.before.hints.after[count - 1].medianCents]))}

- **${SELLER_CALLER_LIMIT} questions still say nearly everything.** They leave a chosen-question buyer ${c.oursMore[SELLER_CALLER_LIMIT - 1 - c.ours.length].medianPct}% of the price (median), and with the hints ${d.now.hints.medianPct}%: on a $1,400 job about ${dollars(1400 * c.oursMore[SELLER_CALLER_LIMIT - 1 - c.ours.length].medianPct)} and ${dollars(1400 * d.now.hints.medianPct)}. The count takes away the hour; it does not make a limit safe from a buyer who means to find it. Two days, or two addresses, finish it.
- What it is for: the count per seller cannot be started again by a new partner, so an ordinary buyer's day is the same as before and a prober's is ${SELLER_CALLER_LIMIT} questions instead of ${CALLER_LIMIT} an hour.
- ${SELLER_CALLER_LIMIT} and not fewer: three budgets with one team, one partner changed, and one more budget with the new team are ${SELLER_CALLER_LIMIT} different questions about the seller who stays (services/arbiter/tests/attempts.test.mjs walks through it).

## The worst case, built on purpose

${table(["Public price", "Budget", "Seller's limit", "Outcome", "Total", "Limits still possible"], worst.map((item) => [dollars(item.publicCents), dollars(item.budgetCents), dollars(item.limitCents), item.basis, dollars(item.totalCents), item.count === 1 ? "one: exact" : `${item.count} (${dollars(item.low)} to ${dollars(item.high)})`]))}

When the budget is just short of a 2.5% step and the limit is between the two, the budget is shared and the range is what is left of that step, down to one cent.

## Checks made in the run

- ${checks.receipts.toLocaleString("en-US")} settlements went through the arbiter's real entry point (\`deal()\`): sealed terms opened, receipt signed.
- Set A: the lowest and highest limit of every range were sealed and settled again and gave the same receipt field for field, and a cent past either end did not (${checks.ends.toLocaleString("en-US")} settlements).
- Set A: for the ${checks.scanned} deals with a public price up to $200, every cent was tried and the count matched.
- Set B: for every deal, what the search says equals what the signed receipt says. With one seller and a changed term, the ends of every range were settled again.
`;
}

const started = Date.now();
const arbiter = new RealArbiter(await makeKeys());
const dealsA = drawA();
const a = await measureA(arbiter, dealsA);
const left = measureWholeDollars(dealsA);
const c = await measureC(arbiter, dealsA);
const b = await measureB(arbiter, drawB());
const few = dealsA.slice(0, 100);
const d = {
  before: await measureD(arbiter, few, false, false),
  now: await measureD(arbiter, few, false, true),
  beforeHints: await measureD(arbiter, few, true, false),
  nowHints: await measureD(arbiter, few, true, true),
};
const worst = await worstCase(arbiter);
const result = {
  format: "guild-headline-limit-reveal/1",
  seed: SEED,
  a: summarizeA(a.rows),
  whole: {
    deals: left.ours.length,
    reference: {one: left.reference.filter((count) => count === 1).length, median: percentile(left.reference, 50)},
    ours: {one: left.ours.filter((count) => count === 1).length, median: percentile(left.ours, 50)},
  },
  b: summarizeB(b),
  c: summarizeC(c),
  d: {
    limits: {perSellerPerAddress: SELLER_CALLER_LIMIT, partsPerQuestion: PARTS_PER_QUESTION},
    // Without the count per seller and address, as the arbiter was until 2026-12-22.
    before: {plain: summarizeD(d.before), hints: summarizeD(d.beforeHints)},
    now: {plain: summarizeD(d.now), hints: summarizeD(d.nowHints)},
  },
  rare: measureRare(100000),
  worst,
  checks: {receipts: arbiter.calls, ends: a.sameReceipts, scanned: a.scanned},
  rows: {
    a: a.rows.map((row) => [row.cents, row.floor, row.cap, row.ours.basis, row.ours.total, row.ours.seller.low, row.ours.seller.high, row.reference.seller.low, row.reference.seller.high]),
    aColumns: ["publicCents", "limitCents", "budgetCents", "basis", "totalCents", "oursLow", "oursHigh", "referenceLow", "referenceHigh"],
    b: b.map((row) => ({...row, limits: row.limits.map((limit) => [limit.cents, limit.low, limit.high, limit.count, limit.reference])})),
    bLimitColumns: ["publicCents", "oursLow", "oursHigh", "oursCount", "referenceCount"],
    c: c.rows.map((row) => [row.cents, row.floor, ...[0, 1, 2].map((turn) => row.widths[Math.min(turn, row.widths.length - 1)]), row.questionsToTheCent]),
    cColumns: ["publicCents", "limitCents", "leftAfter1", "leftAfter2", "leftAfter3", "questionsToTheCent"],
  },
};
await save("limit-reveal.json", JSON.stringify(result, (key, value) => (Array.isArray(value) && value.every((item) => item === null || typeof item !== "object") ? JSON.stringify(value) : value), 1).replace(/"(\[(?:[^"\\]|\\.)*\])"/g, (all, inner) => JSON.parse(`"${inner}"`)));
await save("limit-reveal.md", report(result));
const line = result.a.buyerLooksForSeller;
console.log(`Set A, ${result.a.closed} deals closed. Limit pinned to at most two values, a cent apart: reference ${line.reference.withinOneCent}, ours ${line.ours.withinOneCent}. Range left by ours: median ${line.ours.medianPct}%, narrowest ${line.ours.narrowestPct}% of the public price.`);
console.log(`Budget given away to the cent by ours: ${result.a.sellerLooksForBudget.oursBudgetShared.exact} deals. Pinned limits in ${result.rare.closed} more closed deals: ${result.rare.pinned}.`);
console.log(`Three chosen questions: median ${result.c.ours[2].medianPct}% left. With made-up sellers from one address: ${result.d.before.plain.pinned} of ${result.d.before.plain.sellers} pinned before the count per seller; now ${result.d.now.plain.pinned} with a $1 seller and ${result.d.now.hints.pinned} with three chosen ones, median ${result.d.now.plain.medianPct}% and ${result.d.now.hints.medianPct}% left.`);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s. Results: qa/headline/results/limit-reveal.md and .json`);
