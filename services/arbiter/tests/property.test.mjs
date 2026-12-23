// Properties over many random settlements:
//
// 1. In every deal each member gets at least their own minimum under the agreed terms
//    (worked out here a second way, from the private terms, with each package quoted on
//    its own as planning/protocol-v2-proposal.md section 3.4 says), the total is at most
//    the cap, every package is finished by the agreed deadline, and every changed term is
//    a public step the client allowed.
// 1a. The price (rules version 3), worked out here a second way by trying every step:
//    every member gets the same discount, a step between what the budget needs and what
//    the team allows (each member's (public quote - minimum) / public quote), the step
//    nearest halfway between the two (a tie to the smaller); when no step lies between,
//    the budget is shared in proportion and the total is the budget. A deal is found
//    under the agreed terms only when the budget needs no more than the team allows.
// 2. Every number in every answer can be derived from public data, the cap and the
//    discount step: hours, public quotes (each package's and each member's), the public
//    total, the discount and its step, the total (the public total less the discount,
//    rounded up to the cent, or the cap), each member's share of it, and the upfront step.
//    Nothing else.
// 3. No answer, deal or not, holds a member's floor rate, minimum or concession value, the
//    client's allowances, or the cap unless the total equals it.
// 4. The same request gets the same answer. A deal with a member who has no sealed terms
//    is at the public quotes, and does not change when the other members' private terms
//    are drawn again.
// 5. With random order (the request's follows, members' startsAfter) and packages nobody
//    takes: the arbiter refuses exactly the teams that cannot be dated, and in every deal
//    each package waits for exactly what the rules say, starts the day after the last of
//    those is done (checked against the member's own quote), and one member's packages
//    never overlap. Properties 1 to 3 hold there too.
//
// 6. POST /deal (rules version 4) on random Guild teams with no follows and nothing
//    uncovered gives the same outcome, amounts, terms, dates, basis, discount and hints as
//    POST /settle on the same team.
// 7. On random offers (any sellers): every seller gets at least its minimum under the agreed
//    terms (worked out here a second way), the total fits the budget, the discount is a whole
//    step or the budget is shared, every changed term is a public step the buyer allowed and
//    a seller lists, and no answer holds a floor, a concession value or an allowance.
//
// The random private values are drawn apart from the public ones (odd percentages and
// day counts against even hours; odd cents on floor rates; no value on an upfront step),
// so finding one in an answer means it was copied there, not that it matched by chance.
// The seeds are fixed, so a failure repeats.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { deal } from "../src/deal.js";
import { DEADLINE_STEP_DAYS, DISCOUNT_STEP_BP, DISCOUNT_STEP_PCT, UPFRONT_STEPS } from "../src/policy.js";
import { MemberRules } from "../src/rules.js";
import { settle, splitPrice } from "../src/settle.js";
import { FakeWeb, makeDeps, makeKeys, NOW } from "./helpers.mjs";

/**
 * How many random settlements to run in each property.
 */
const CASES = 400;

/**
 * A small seeded random number generator (mulberry32).
 *
 * :param seed: The seed.
 * :return: A function giving numbers in [0, 1).
 */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Write a number in letters, so handles and names hold no digit: 0 is "a", 27 is "bb".
 *
 * :param value: A whole number.
 * :return: The letters.
 */
function letters(value) {
  let text = "";
  let rest = value;
  do {
    text = String.fromCharCode(97 + (rest % 26)) + text;
    rest = Math.floor(rest / 26);
  } while (rest > 0);
  return text;
}

/**
 * Draws random members and requests.
 */
class Draw {
  constructor(seed) {
    this.next = random(seed);
  }

  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }

  chance(probability) {
    return this.next() < probability;
  }

  /**
   * An even whole number in a range.
   */
  even(min, max) {
    return 2 * this.int(Math.ceil(min / 2), Math.floor(max / 2));
  }

  /**
   * A member's public data, with kinds of work from a list.
   */
  member(handle, kinds) {
    const packages = kinds.map((id) => {
      const small = this.even(2, 30);
      const standard = small + this.even(0, 30);
      const large = standard + this.even(0, 40);
      return {id: id, label: `Work ${id}`, hours: {small: small, standard: standard, large: large}};
    });
    const smallest = Math.min(...packages.map((item) => item.hours.small));
    return {
      handle: handle,
      name: `Test ${handle}`,
      headline: "Random test member",
      location: "Nowhere",
      timezone: this.pick(["UTC", "Asia/Seoul", "Europe/Lisbon", "America/Los_Angeles", "Pacific/Kiritimati", "Pacific/Pago_Pago"]),
      languages: ["English"],
      roles: ["Maker"],
      skills: ["Making"],
      sample: true,
      rate: {amount: this.even(30, 160), currency: "USD", per: "hour"},
      rushSurchargePct: this.pick([0, 10, 20, 30]),
      rushWithinDays: this.int(0, 14),
      weeklyHours: this.int(8, 40),
      workDays: this.pick([["Mon", "Tue", "Wed", "Thu", "Fri"], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], ["Tue", "Thu"], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]]),
      availableFrom: MemberRules.addDays("2026-12-01", this.int(-5, 20)),
      minHours: this.int(1, smallest),
      packages: packages,
      workingRules: [],
      portfolio: [],
    };
  }

  /**
   * Private terms for a member, or null. Values are odd or have odd cents, and no upfront
   * threshold is an upfront step.
   */
  terms(data) {
    if (this.chance(0.12)) {
      return null;
    }
    const pct = () => this.pick([3, 7, 9, 11, 13, 17]);
    const concessions = {};
    if (this.chance(0.6)) {
      concessions.deadlineSlack = {minDays: this.pick([3, 5, 9, 11, 13, 17, 19, 23]), discountPct: pct()};
    }
    if (this.chance(0.6)) {
      concessions.upfrontPayment = {minPct: this.pick([15, 35, 45, 55, 65, 85, 95]), discountPct: pct()};
    }
    if (this.chance(0.5)) {
      concessions.fewerRevisions = {discountPct: pct()};
    }
    if (this.chance(0.5)) {
      concessions.portfolioUse = {discountPct: pct()};
    }
    const fraction = 0.5 + 0.48 * this.next();
    const floor = Math.floor(data.rate.amount * fraction) + this.pick([0.13, 0.37, 0.59, 0.71, 0.93]);
    return {
      handle: data.handle,
      floorRate: {amount: Math.round(floor * 100) / 100, currency: "USD", per: "hour"},
      concessions: concessions,
    };
  }

  /**
   * Some kinds a package starts after, or none: 1 or 2 other kinds from the whole table,
   * so some are not in the job.
   */
  startsAfter(own) {
    if (!this.chance(0.35)) {
      return null;
    }
    const others = MemberRules.PACKAGE_IDS.filter((id) => id !== own).sort(() => this.next() - 0.5);
    return others.slice(0, this.int(1, 2));
  }
}

/**
 * Work out a member's minimum a second way, from the private terms and the quotes of
 * their packages (section 3.4): for each package, the floor rate times its hours plus its
 * rush surcharge when its quote has one; the spare days counted from the last finish.
 *
 * :param terms: The private terms, or null.
 * :param quotes: The member's package quotes at the agreed deadline.
 * :param agreed: {deadline, upfrontPct, oneRevisionRound, showInPortfolio}.
 * :return: The minimum, in cents.
 */
function minimumOf(terms, quotes, agreed) {
  const publicCents = quotes.reduce((sum, quote) => sum + Math.round(quote.price * 100), 0);
  if (terms === null) {
    return publicCents;
  }
  const floor = Math.round(terms.floorRate.amount * 100);
  let cents = 0;
  let finish = "";
  for (const quote of quotes) {
    const base = quote.hours * floor;
    cents += base + (quote.rush ? Math.round(base * quote.rushSurchargePct / 100) : 0);
    finish = quote.earliestFinish.date > finish ? quote.earliestFinish.date : finish;
  }
  const c = terms.concessions;
  let off = 0;
  if (c.deadlineSlack && MemberRules.daysBetween(finish, agreed.deadline) >= c.deadlineSlack.minDays) {
    off += c.deadlineSlack.discountPct;
  }
  if (c.upfrontPayment && agreed.upfrontPct !== null && agreed.upfrontPct >= c.upfrontPayment.minPct) {
    off += c.upfrontPayment.discountPct;
  }
  if (c.fewerRevisions && agreed.oneRevisionRound) {
    off += c.fewerRevisions.discountPct;
  }
  if (c.portfolioUse && agreed.showInPortfolio) {
    off += c.portfolioUse.discountPct;
  }
  return Math.ceil(cents * (100 - off) / 100 - 1e-9);
}

/**
 * Quote a member's packages one after another, as one member does them when nothing else
 * orders them: each on its own, the next starting no sooner than the day after the last.
 *
 * :param data: The member's public data.
 * :param packages: [{packageId, size}], in working order.
 * :param deadline: The deadline to quote at.
 * :param nowMs: The time.
 * :return: The quotes.
 */
function chainQuotes(data, packages, deadline, nowMs) {
  const quotes = [];
  let notBefore = null;
  for (const item of packages) {
    const quote = MemberRules.quote(data, {packageId: item.packageId, size: item.size, deadline: deadline, notBefore: notBefore}, nowMs);
    quotes.push(quote);
    notBefore = quote.ok ? quote.nextStart.date : notBefore;
  }
  return quotes;
}

/**
 * List the numbers in an answer, leaving out the record of the request and the metadata:
 * dates, times, addresses, the receipt id and the signature.
 */
function numbersIn(body) {
  const copy = structuredClone(body);
  delete copy.signature;
  delete copy.receipt.id;
  delete copy.receipt.issuedAt;
  delete copy.receipt.rulesVersion;
  delete copy.receipt.format;
  const text = JSON.stringify(copy)
    .replace(/\d{4}-\d{2}-\d{2}/g, " ")
    .replace(/(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}, \d{4}/g, " ")
    .replace(/https?:\/\/[^"]*/g, " ");
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((token) => Number(token.replace(/,/g, "")));
}

/**
 * Read the agreed terms from a deal.
 *
 * :param receipt: A deal receipt.
 * :return: {deadline, upfrontPct, oneRevisionRound, showInPortfolio}.
 */
function agreedOf(receipt) {
  return {
    deadline: receipt.terms.deadline.date,
    upfrontPct: receipt.terms.upfront.changed ? receipt.terms.upfront.pct : null,
    oneRevisionRound: receipt.terms.revisions.changed,
    showInPortfolio: receipt.terms.portfolio.changed,
  };
}

/**
 * Work out the price rules version 3 gives, a second way: try every step, checking the
 * budget and each member's minimum directly, then take the one nearest halfway.
 *
 * :param publics: Each member's public quote, in cents.
 * :param minimums: Each member's minimum under the agreed terms, in cents.
 * :param capCents: The cap, in cents.
 * :return: null when the budget needs more than the team allows; {basis: "budget-shared"}
 *   when no step lies between; otherwise {basis, steps}.
 */
function expectedPrice(publics, minimums, capCents) {
  const n = BigInt(10000 / DISCOUNT_STEP_BP);
  const quotes = publics.map((value) => BigInt(value));
  const floors = minimums.map((value, index) => BigInt(Math.min(value, publics[index])));
  const total = quotes.reduce((sum, value) => sum + value, 0n);
  const cap = BigInt(capCents);
  // A deal at all: every member's exact share of the cap covers their minimum.
  if (cap < total && quotes.some((quote, index) => quote * cap < floors[index] * total)) {
    return null;
  }
  // A step k works when the budget covers the total less k steps, and every member's quote
  // less k steps covers their minimum.
  const works = (k) => total * (n - k) <= n * cap && quotes.every((quote, index) => quote * (n - k) >= n * floors[index]);
  const fitting = [];
  for (let k = 0n; k <= n; k += 1n) {
    if (works(k)) {
      fitting.push(k);
    }
  }
  if (!fitting.length) {
    return {basis: "budget-shared"};
  }
  // Halfway between need / total and the tightest (quote - floor) / quote. Twice its
  // distance from step k, over the common denominator n * total * quote of the tightest:
  // |2k * total * quote - n * (need * quote + (quote - floor) * total)|.
  let tight = 0;
  quotes.forEach((quote, index) => {
    if ((quote - floors[index]) * quotes[tight] < (quotes[tight] - floors[tight]) * quote) {
      tight = index;
    }
  });
  const need = total > cap ? total - cap : 0n;
  const centre = n * (need * quotes[tight] + (quotes[tight] - floors[tight]) * total);
  const distance = (k) => {
    const value = 2n * k * total * quotes[tight] - centre;
    return value < 0n ? -value : value;
  };
  let best = fitting[0];
  for (const k of fitting) {
    if (distance(k) < distance(best)) {
      best = k;
    }
  }
  return {basis: best === 0n ? "public-quotes" : "halfway", steps: Number(best)};
}

/**
 * Check the parts of a deal that do not depend on how it was dated: the changed terms are
 * public steps the client allowed; each member's amount is at least the minimum given;
 * the total, the public total and the split; and collect every number a deal may hold.
 *
 * :param receipt: A deal receipt.
 * :param request: The request.
 * :param minimums: Each member's minimum under the agreed terms, in cents.
 * :param where: The case, for messages.
 * :param counts: The counters to add to.
 * :return: The set of numbers the answer may hold.
 */
function checkDeal(receipt, request, minimums, where, counts) {
  const canGive = request.mandate.canGive;
  const capCents = Math.round(request.mandate.budgetCap.amount * 100);
  const agreed = agreedOf(receipt);
  const extra = MemberRules.daysBetween(request.deadline, agreed.deadline);
  assert.ok(extra >= 0 && extra % DEADLINE_STEP_DAYS === 0 && extra <= canGive.extraDays, where);
  assert.ok(agreed.upfrontPct === null || (UPFRONT_STEPS.includes(agreed.upfrontPct) && agreed.upfrontPct <= canGive.upfrontUpToPct), where);
  assert.ok(!agreed.oneRevisionRound || canGive.oneRevisionRound, where);
  assert.ok(!agreed.showInPortfolio || canGive.showInPortfolio, where);
  assert.equal(receipt.terms.changed.length, (extra > 0) + (agreed.upfrontPct !== null) + agreed.oneRevisionRound + agreed.showInPortfolio);
  assert.deepEqual(receipt.terms.deadline.requested, MemberRules.day(request.deadline), where);
  if (receipt.terms.changed.length) {
    counts.changed += 1;
  }
  const allowed = new Set();
  const addMoney = (cents) => {
    allowed.add(cents);
    allowed.add(cents / 100);
  };
  const publics = [];
  receipt.members.forEach((shown, position) => {
    assert.ok(shown.amount.cents >= minimums[position], `${where}: ${shown.handle} gets ${shown.amount.cents}, minimum ${minimums[position]}`);
    assert.equal(shown.publicQuote.cents, shown.packages.reduce((sum, item) => sum + item.publicQuote.cents, 0), where);
    assert.equal(shown.hours, shown.packages.reduce((sum, item) => sum + item.hours, 0), where);
    assert.equal(shown.rush, shown.packages.some((item) => item.rush), where);
    assert.equal(shown.start.date, shown.packages.map((item) => item.start.date).sort()[0], where);
    assert.equal(shown.earliestFinish.date, shown.packages.map((item) => item.earliestFinish.date).sort().pop(), where);
    for (const item of shown.packages) {
      assert.ok(item.earliestFinish.date <= agreed.deadline, `${where}: ${item.packageId} finishes after the agreed deadline`);
      allowed.add(item.hours);
      addMoney(item.publicQuote.cents);
    }
    allowed.add(shown.hours);
    addMoney(shown.publicQuote.cents);
    addMoney(shown.amount.cents);
    publics.push(shown.publicQuote.cents);
  });
  const total = receipt.members.reduce((sum, member) => sum + member.amount.cents, 0);
  const publicTotal = publics.reduce((sum, value) => sum + value, 0);
  assert.equal(receipt.total.cents, total, where);
  assert.equal(receipt.publicTotal.cents, publicTotal, where);
  assert.ok(total <= capCents, `${where}: total ${total} over the cap ${capCents}`);
  addMoney(total);
  addMoney(publicTotal);
  // The price: the same discount for everyone, the step the rules give (worked out here by
  // trying every step), and amounts that depend only on the public quotes and that step,
  // or on the public quotes and the cap when no step fits.
  const expected = expectedPrice(publics, minimums, capCents);
  assert.notEqual(expected, null, `${where}: a deal the cap and the minimums do not allow`);
  assert.equal(receipt.basis, expected.basis, where);
  assert.equal(receipt.discount.stepPct, DISCOUNT_STEP_PCT, where);
  assert.equal(typeof receipt.discount.text, "string", where);
  let shared = capCents;
  if (expected.basis === "budget-shared") {
    assert.equal(receipt.discount.pct, null, where);
    assert.equal(total, capCents, where);
    counts.budgetShared += 1;
  } else {
    const n = 10000 / DISCOUNT_STEP_BP;
    assert.equal(receipt.discount.pct, expected.steps * DISCOUNT_STEP_PCT, where);
    shared = Number((BigInt(publicTotal) * BigInt(n - expected.steps) + BigInt(n) - 1n) / BigInt(n));
    assert.equal(total, shared, `${where}: the total is not the public total less ${receipt.discount.pct}%`);
    allowed.add(receipt.discount.pct);
    if (expected.steps === 0) {
      assert.deepEqual(receipt.members.map((member) => member.amount.cents), publics, where);
      counts.publicOnly += 1;
    } else {
      counts.halfway += 1;
    }
  }
  receipt.members.forEach((member, position) => {
    const exact = publics[position] * shared / publicTotal;
    assert.ok(Math.abs(member.amount.cents - exact) < 1, `${where}: ${member.amount.cents} is not the public share ${exact}`);
  });
  allowed.add(DISCOUNT_STEP_PCT);
  if (agreed.upfrontPct !== null) {
    allowed.add(agreed.upfrontPct);
  }
  return allowed;
}

/**
 * Check that every number in an answer is one a public value gives, and that no private
 * value is in it.
 *
 * :param body: The answer, {receipt, signature}.
 * :param allowed: The numbers public values give (empty for no deal).
 * :param people: The members, with their private terms.
 * :param request: The request.
 * :param minimumsAt: (agreed) -> the members' minimums under those terms, in cents, for
 *   the terms worth checking; or null when none can be worked out.
 * :param where: The case, for messages.
 */
function checkNumbers(body, allowed, people, request, minimumsAt, where) {
  const receipt = body.receipt;
  const numbers = numbersIn(body);
  for (const number of numbers) {
    assert.ok(allowed.has(number), `${where}: the answer holds ${number}, which no public value gives`);
  }
  const canGive = request.mandate.canGive;
  const capCents = Math.round(request.mandate.budgetCap.amount * 100);
  const secret = new Set();
  const addMoney = (cents) => {
    secret.add(cents);
    secret.add(cents / 100);
  };
  for (const person of people) {
    if (person.terms === null) {
      continue;
    }
    addMoney(Math.round(person.terms.floorRate.amount * 100));
    for (const item of Object.values(person.terms.concessions)) {
      for (const value of Object.values(item)) {
        secret.add(value);
      }
    }
  }
  if (minimumsAt !== null) {
    const plain = {deadline: request.deadline, upfrontPct: null, oneRevisionRound: false, showInPortfolio: false};
    const best = {deadline: MemberRules.addDays(request.deadline, canGive.extraDays - (canGive.extraDays % 7)), upfrontPct: 100, oneRevisionRound: true, showInPortfolio: true};
    const tries = [plain, best].concat(receipt.outcome === "deal" ? [agreedOf(receipt)] : []);
    for (const agreed of tries) {
      for (const value of minimumsAt(agreed)) {
        if (value !== null) {
          addMoney(value);
        }
      }
    }
  }
  for (const value of [canGive.extraDays, canGive.upfrontUpToPct]) {
    if (value > 0) {
      secret.add(value);
    }
  }
  if (!(receipt.outcome === "deal" && receipt.total.cents === capCents)) {
    addMoney(capCents);
  }
  for (const number of numbers) {
    // A private value that is also a public one (a member's amount that equals their
    // minimum to the cent) was checked above to come from the public formula.
    assert.ok(!secret.has(number) || allowed.has(number), `${where}: the answer holds the private value ${number}`);
  }
}

/**
 * Draw a random mandate for a request.
 *
 * :param draw: The Draw.
 * :param rough: About the public total, in dollars.
 * :return: {budgetCap, canGive}.
 */
function mandateOf(draw, rough) {
  const cap = Math.round((Math.floor(rough * (0.45 + 0.85 * draw.next())) + draw.pick([0.07, 0.33, 0.61, 0.89])) * 100) / 100;
  return {
    budgetCap: {amount: cap, currency: "USD"},
    canGive: {
      extraDays: draw.pick([0, 5, 9, 11, 13, 19, 23, 27, 33, 41]),
      upfrontUpToPct: draw.pick([0, 33, 45, 55, 67, 85, 99]),
      oneRevisionRound: draw.chance(0.5),
      showInPortfolio: draw.chance(0.5),
    },
  };
}

test("in every deal each member gets their minimum and the total fits the cap, and no answer holds a private value", async (t) => {
  const keys = await makeKeys();
  const draw = new Draw(20261201);
  const counts = {deal: 0, "no-deal": 0, budgetShared: 0, halfway: 0, changed: 0, publicOnly: 0, same: 0, rerun: 0};
  for (let index = 0; index < CASES; index += 1) {
    const size = draw.int(1, 4);
    const kinds = [...MemberRules.PACKAGE_IDS].sort(() => draw.next() - 0.5);
    const people = [];
    const scope = [];
    const team = [];
    for (let member = 0; member < size; member += 1) {
      const own = kinds.splice(0, draw.int(1, 2));
      const data = draw.member(`m${letters(index)}x${letters(member)}`, own);
      const packages = own.map((id) => ({packageId: id, size: draw.pick(MemberRules.SIZES)}));
      people.push({site: `http://m${member}.test/`, data: data, terms: draw.terms(data), packages: packages});
      scope.push(...packages);
      team.push({site: `http://m${member}.test/`, packages: own});
    }
    const deadline = MemberRules.addDays("2026-12-01", draw.int(0, 45));
    // A cap around the public total at the deadline, with odd cents.
    const later = MemberRules.addDays(deadline, 60);
    const rough = people.reduce((sum, person) => sum + chainQuotes(person.data, person.packages, later, NOW).reduce((part, quote) => part + quote.price, 0), 0);
    const request = {scope: scope, deadline: deadline, team: team, mandate: mandateOf(draw, rough)};
    const web = new FakeWeb();
    for (const person of people) {
      await web.publish(person.site, person.data, person.terms, keys);
    }
    const result = await settle(request, makeDeps(keys, web), {caller: "property"});
    const where = `case ${index}: ${JSON.stringify(request)}`;
    assert.equal(result.status, 200, `${where} -> ${JSON.stringify(result.body)}`);
    const receipt = result.body.receipt;
    counts[receipt.outcome] += 1;
    // With no order on the request and no member rules, each member's packages run one
    // after the other in their own order, and members do not wait for each other.
    const minimumsAt = (agreed) => people.map((person) => {
      const quotes = chainQuotes(person.data, person.packages, agreed.deadline, NOW);
      return quotes.every((quote) => quote.ok) ? minimumOf(person.terms, quotes, agreed) : null;
    });
    let allowed = new Set();
    if (receipt.outcome === "deal") {
      const agreed = agreedOf(receipt);
      // Each package: the member's own quote, chained after their previous package.
      people.forEach((person, position) => {
        const shown = receipt.members[position];
        const quotes = chainQuotes(person.data, person.packages, agreed.deadline, NOW);
        shown.packages.forEach((item, at) => {
          const quote = quotes[at];
          assert.ok(quote.ok && quote.feasible, where);
          assert.deepEqual([item.packageId, item.size, item.hours, item.start.date, item.earliestFinish.date, item.rush, item.publicQuote.cents],
            [person.packages[at].packageId, person.packages[at].size, quote.hours, quote.start.date, quote.earliestFinish.date, quote.rush, Math.round(quote.price * 100)], where);
          assert.deepEqual(item.waitsFor, at === 0 ? [] : [{packageId: person.packages[at - 1].packageId, because: ["same-member"]}], where);
        });
      });
      allowed = checkDeal(receipt, request, minimumsAt(agreed), where, counts);
    } else {
      for (const key of ["terms", "total", "basis", "publicTotal"]) {
        assert.equal(Object.hasOwn(receipt, key), false, where);
      }
      for (const hint of receipt.hints) {
        assert.doesNotMatch(hint.text, /[0-9]/, where);
      }
    }
    checkNumbers(result.body, allowed, people, request, minimumsAt, where);

    // The same request gets the same answer (every fourth case, to keep the run short).
    if (index % 4 === 0) {
      const again = await settle(request, makeDeps(keys, web), {caller: "property"});
      assert.deepEqual(again.body.receipt, receipt, where);
      counts.same += 1;
    }
    // A member with no sealed terms allows no discount: the deal is at the public quotes,
    // and the other members' private terms change nothing.
    if (receipt.outcome === "deal" && people.some((person) => person.terms === null)) {
      assert.equal(receipt.basis, "public-quotes", where);
      const again = new FakeWeb();
      for (const person of people) {
        await again.publish(person.site, person.data, person.terms === null ? null : draw.terms(person.data) || person.terms, keys);
      }
      const rerun = await settle(request, makeDeps(keys, again), {caller: "property"});
      assert.deepEqual(rerun.body.receipt, receipt, where);
      counts.rerun += 1;
    }
  }
  // Every kind of outcome came up, so the properties were tested on each.
  assert.ok(counts.deal > 40 && counts["no-deal"] > 40, JSON.stringify(counts));
  // The budget is shared only when the two bounds are within one step, which random caps
  // rarely hit; the price test at the end of this file aims at that case thousands of times.
  assert.ok(counts.halfway > 20 && counts.publicOnly > 10 && counts.budgetShared > 0 && counts.changed > 10, JSON.stringify(counts));
  assert.ok(counts.same >= CASES / 4 && counts.rerun > 5, JSON.stringify(counts));
  t.diagnostic(`${CASES} random settlements: ${JSON.stringify(counts)}`);
});

/**
 * Say which kinds a package waits for under the rules, before same-member order: the
 * kind it follows on the request and the kinds its member's page says it starts after,
 * each when that kind is in the job.
 *
 * :param item: The scope entry.
 * :param starts: The member's startsAfter for it.
 * :param inJob: The kinds in the scope.
 * :return: Map from kind to its reasons.
 */
function ruleWaits(item, starts, inJob) {
  const waits = new Map();
  const add = (kind, because) => {
    if (kind !== null && kind !== item.packageId && inJob.has(kind)) {
      waits.set(kind, (waits.get(kind) || []).concat([because]));
    }
  };
  add(item.follows, "request");
  for (const kind of starts) {
    add(kind, "member-rule");
  }
  return waits;
}

test("with random order and packages nobody takes, every package waits for what the rules say and no answer holds a private value", async (t) => {
  const keys = await makeKeys();
  const draw = new Draw(20261202);
  const counts = {deal: 0, "no-deal": 0, "order-loop": 0, "waits-for-uncovered": 0, budgetShared: 0, halfway: 0, changed: 0, publicOnly: 0,
    request: 0, memberRule: 0, sameMember: 0, acrossMembers: 0, notCovered: 0, ignoredRule: 0};
  for (let index = 0; index < CASES; index += 1) {
    const size = draw.int(1, 4);
    const kinds = [...MemberRules.PACKAGE_IDS].sort(() => draw.next() - 0.5);
    const people = [];
    const team = [];
    let scope = [];
    for (let member = 0; member < size; member += 1) {
      const own = kinds.splice(0, draw.int(1, 2));
      const data = draw.member(`p${letters(index)}x${letters(member)}`, own);
      for (const item of data.packages) {
        const starts = draw.startsAfter(item.id);
        if (starts !== null) {
          item.startsAfter = starts;
        }
      }
      const packages = own.map((id) => ({packageId: id, size: draw.pick(MemberRules.SIZES), label: `Work ${id}`, follows: null}));
      people.push({site: `http://p${member}.test/`, data: data, terms: draw.terms(data), packages: packages});
      scope.push(...packages);
      team.push({site: `http://p${member}.test/`, packages: own});
    }
    // Sometimes a package nobody on the team takes, anywhere in the scope.
    const notCovered = [];
    if (kinds.length && draw.chance(0.35)) {
      const id = kinds.shift();
      notCovered.push(id);
      scope.splice(draw.int(0, scope.length), 0, {packageId: id, size: draw.pick(MemberRules.SIZES), label: `Work ${id}`, follows: null});
    }
    // The board's order: a package may follow one listed before it, so follows alone never
    // loops; members' rules may still make a loop.
    scope = scope.map((item, at) => (at > 0 && draw.chance(0.3) ? Object.assign({}, item, {follows: scope[draw.int(0, at - 1)].packageId}) : item));
    for (const person of people) {
      person.packages = person.packages.map((item) => scope.find((entry) => entry.packageId === item.packageId));
    }
    const deadline = MemberRules.addDays("2026-12-01", draw.int(0, 60));
    const later = MemberRules.addDays(deadline, 60);
    const rough = people.reduce((sum, person) => sum + chainQuotes(person.data, person.packages, later, NOW).reduce((part, quote) => part + quote.price, 0), 0);
    const request = {scope: scope, notCovered: notCovered, deadline: deadline, team: team, mandate: mandateOf(draw, rough)};
    const web = new FakeWeb();
    for (const person of people) {
      await web.publish(person.site, person.data, person.terms, keys);
    }
    const result = await settle(request, makeDeps(keys, web), {caller: "property"});
    const where = `case ${index}: ${JSON.stringify(request)} ${JSON.stringify(people.map((person) => person.data.packages))}`;

    // What the rules say, worked out here: each covered package's waits, whether one waits
    // for a package nobody takes, and whether the waits make a loop.
    const memberOf = new Map();
    people.forEach((person, position) => person.packages.forEach((item) => memberOf.set(item.packageId, position)));
    const inJob = new Set(scope.map((item) => item.packageId));
    const waits = new Map();
    let waitsForUncovered = false;
    for (const item of scope.filter((entry) => memberOf.has(entry.packageId))) {
      const own = MemberRules.findPackage(people[memberOf.get(item.packageId)].data, item.packageId);
      const starts = own.startsAfter || [];
      counts.ignoredRule += starts.some((kind) => !inJob.has(kind)) ? 1 : 0;
      const list = ruleWaits(item, starts, inJob);
      waitsForUncovered = waitsForUncovered || [...list.keys()].some((kind) => notCovered.includes(kind));
      waits.set(item.packageId, list);
    }
    const reaches = (from, to, seen = new Set()) => [...waits.get(from).keys()].some((next) => next === to || (!seen.has(next) && memberOf.has(next) && (seen.add(next), reaches(next, to, seen))));
    const loop = [...waits.keys()].some((kind) => reaches(kind, kind));
    if (waitsForUncovered || loop) {
      const code = waitsForUncovered ? "waits-for-uncovered" : "order-loop";
      assert.equal(result.status, 422, `${where} -> ${JSON.stringify(result.body)}`);
      assert.equal(result.body.error.code, code, `${where} -> ${JSON.stringify(result.body)}`);
      assert.doesNotMatch(result.body.error.message, /[0-9]/, where);
      counts[code] += 1;
      continue;
    }
    assert.equal(result.status, 200, `${where} -> ${JSON.stringify(result.body)}`);
    const receipt = result.body.receipt;
    counts[receipt.outcome] += 1;
    counts.notCovered += notCovered.length ? 1 : 0;
    assert.deepEqual(receipt.request.notCovered, notCovered, where);
    assert.deepEqual(receipt.notCovered.map((item) => [item.packageId, item.size, item.label]),
      notCovered.map((id) => [id, scope.find((item) => item.packageId === id).size, `Work ${id}`]), where);

    let allowed = new Set();
    let minimumsAt = null;
    if (receipt.outcome === "deal") {
      const agreed = agreedOf(receipt);
      const shownBy = new Map();
      receipt.members.forEach((member) => member.packages.forEach((item) => shownBy.set(item.packageId, item)));
      // Each package waits for exactly what the rules say, plus its member's previous
      // package; the member's packages, in the order they start, run one after another.
      receipt.members.forEach((shown, position) => {
        const sorted = [...shown.packages].sort((a, b) => (a.start.date < b.start.date ? -1 : 1));
        sorted.forEach((item, at) => {
          const expected = new Map(waits.get(item.packageId));
          if (at > 0) {
            const previous = sorted[at - 1];
            assert.ok(item.start.date > previous.earliestFinish.date, `${where}: ${shown.handle}'s packages overlap`);
            expected.set(previous.packageId, (expected.get(previous.packageId) || []).concat(["same-member"]));
          }
          assert.deepEqual(new Map(item.waitsFor.map((entry) => [entry.packageId, entry.because])), expected, `${where}: ${item.packageId} waits for the wrong packages`);
          for (const entry of item.waitsFor) {
            counts.request += entry.because.includes("request") ? 1 : 0;
            counts.memberRule += entry.because.includes("member-rule") ? 1 : 0;
            counts.sameMember += entry.because.includes("same-member") ? 1 : 0;
            counts.acrossMembers += memberOf.get(entry.packageId) !== position ? 1 : 0;
          }
        });
      });
      // Each package starts no sooner than the day after the last package it waits for,
      // and its dates, hours, rush and price are the member's own quote from that day.
      const quoteAt = (deadlineAt) => {
        const quotes = new Map();
        for (const [kind, item] of shownBy) {
          const after = item.waitsFor.map((entry) => MemberRules.addDays(shownBy.get(entry.packageId).earliestFinish.date, 1)).sort();
          const data = people[memberOf.get(kind)].data;
          quotes.set(kind, MemberRules.quote(data, {packageId: kind, size: item.size, deadline: deadlineAt, notBefore: after.length ? after[after.length - 1] : null}, NOW));
        }
        return quotes;
      };
      const quotes = quoteAt(agreed.deadline);
      for (const [kind, item] of shownBy) {
        const quote = quotes.get(kind);
        assert.ok(quote.ok && quote.feasible, where);
        assert.deepEqual([item.hours, item.start.date, item.earliestFinish.date, item.rush, item.publicQuote.cents],
          [quote.hours, quote.start.date, quote.earliestFinish.date, quote.rush, Math.round(quote.price * 100)], `${where}: ${kind}`);
      }
      minimumsAt = (terms) => {
        const at = quoteAt(terms.deadline);
        return people.map((person) => {
          const own = person.packages.map((item) => at.get(item.packageId));
          return own.every((quote) => quote.ok) ? minimumOf(person.terms, own, terms) : null;
        });
      };
      allowed = checkDeal(receipt, request, minimumsAt(agreed), where, counts);
    } else {
      for (const hint of receipt.hints) {
        assert.doesNotMatch(hint.text, /[0-9]/, where);
        assert.ok(hint.packageId === undefined || memberOf.has(hint.packageId), `${where}: a hint leaves out a package nobody takes`);
      }
    }
    checkNumbers(result.body, allowed, people, request, minimumsAt, where);
  }
  assert.ok(counts.deal > 40 && counts["no-deal"] > 40, JSON.stringify(counts));
  assert.ok(counts["order-loop"] > 5 && counts["waits-for-uncovered"] > 5, JSON.stringify(counts));
  assert.ok(counts.request > 20 && counts.memberRule > 20 && counts.sameMember > 20 && counts.acrossMembers > 20, JSON.stringify(counts));
  assert.ok(counts.halfway > 10 && counts.publicOnly > 5 && counts.budgetShared > 0 && counts.changed > 10 && counts.notCovered > 10 && counts.ignoredRule > 20, JSON.stringify(counts));
  t.diagnostic(`${CASES} random settlements with order: ${JSON.stringify(counts)}`);
});

test("the price over thousands of random teams: within both limits, the step nearest halfway, exact to the cent", (t) => {
  const draw = new Draw(20261209);
  const n = 10000 / DISCOUNT_STEP_BP;
  const counts = {none: 0, publicQuotes: 0, halfway: 0, budgetShared: 0, atMinimum: 0, totalIsCap: 0};
  for (let index = 0; index < 4000; index += 1) {
    const size = draw.int(1, 4);
    const publics = [];
    const minimums = [];
    for (let member = 0; member < size; member += 1) {
      const quote = draw.int(500, 900000);
      publics.push(quote);
      // A member with no sealed terms (the minimum is the quote), one whose minimum is above
      // it, or one who leaves some room, in odd cents.
      const kind = draw.next();
      minimums.push(kind < 0.1 ? quote : (kind < 0.15 ? quote + draw.int(1, 5000) : Math.floor(quote * (0.55 + 0.45 * draw.next()))));
    }
    const total = publics.reduce((sum, value) => sum + value, 0);
    const room = Math.min(...publics.map((quote, at) => 1 - Math.min(minimums[at], quote) / quote));
    // Half the caps anywhere around the public total; half aimed at a budget that needs
    // from 1.2% more than the team allows to 2.8% less, where often no step lies between.
    const cap = draw.chance(0.5)
      ? Math.max(1, Math.floor(total * (0.6 + 0.6 * draw.next())))
      : Math.max(1, Math.ceil(total * (1 - room + (draw.next() - 0.3) * 0.04)));
    const where = `case ${index}: ${JSON.stringify({publics, minimums, cap})}`;
    const result = splitPrice(publics, minimums, cap);
    const expected = expectedPrice(publics, minimums, cap);
    if (expected === null) {
      assert.equal(result, null, where);
      counts.none += 1;
      continue;
    }
    assert.notEqual(result, null, where);
    assert.equal(result.basis, expected.basis, where);
    // Within both limits, after rounding: the total adds up, is within the budget, and every
    // member gets at least their minimum (or their public quote, when that is lower).
    assert.equal(result.amounts.reduce((sum, value) => sum + value, 0), result.total, where);
    assert.ok(result.total <= cap, where);
    result.amounts.forEach((amount, at) => {
      assert.ok(amount >= Math.min(minimums[at], publics[at]), `${where}: member ${at} gets ${amount}`);
      assert.ok(Math.abs(amount - publics[at] * result.total / total) < 1, `${where}: member ${at} is not their share`);
      counts.atMinimum += amount === Math.min(minimums[at], publics[at]) ? 1 : 0;
    });
    if (expected.basis === "budget-shared") {
      assert.equal(result.steps, null, where);
      assert.equal(result.total, cap, where);
      counts.budgetShared += 1;
    } else {
      assert.equal(result.steps, expected.steps, where);
      assert.equal(result.total, Math.ceil(total * (n - expected.steps) / n - 1e-9), where);
      counts[expected.steps === 0 ? "publicQuotes" : "halfway"] += 1;
      counts.totalIsCap += result.total === cap ? 1 : 0;
    }
  }
  assert.ok(counts.none > 300 && counts.publicQuotes > 300 && counts.halfway > 1000 && counts.budgetShared > 300, JSON.stringify(counts));
  t.diagnostic(`4000 random prices: ${JSON.stringify(counts)}`);
});

/**
 * Turn a Guild team request into the same question as a deal: the members in team order,
 * each package with its kind, size and label; the allowances by term id.
 *
 * :param request: The team request, with no follows and nothing in notCovered.
 * :param nonRefundable: Whether the buyer also allows a non-refundable payment, which no
 *   member lists, so it must change nothing.
 * :return: The deal request.
 */
function asDeal(request, nonRefundable) {
  const give = request.mandate.canGive;
  return {
    format: "guild-arbiter-deal/1",
    sellers: request.team.map((entry) => ({
      site: entry.site,
      items: entry.packages.map((id) => {
        const item = request.scope.find((own) => own.packageId === id);
        return {id: id, size: item.size, label: item.label === undefined ? null : item.label};
      }),
    })),
    deadline: request.deadline,
    nonce: "equivalence-test",
    mandate: {
      budgetCap: request.mandate.budgetCap,
      canGive: {
        deadline: {extraDays: give.extraDays},
        upfront: {upToPct: give.upfrontUpToPct},
        revisions: give.oneRevisionRound,
        portfolio: give.showInPortfolio,
        nonRefundable: nonRefundable,
      },
    },
  };
}

test("a deal of Guild members gives what POST /settle gives: amounts, terms, dates, basis, discount and hints, on random teams", async (t) => {
  const keys = await makeKeys();
  const draw = new Draw(20261210);
  const counts = {deal: 0, "no-deal": 0, refused: 0, changed: 0, halfway: 0, publicOnly: 0, budgetShared: 0, waits: 0, hints: 0};
  const cases = 200;
  for (let index = 0; index < cases; index += 1) {
    const size = draw.int(1, 4);
    const kinds = [...MemberRules.PACKAGE_IDS].sort(() => draw.next() - 0.5);
    const people = [];
    const scope = [];
    const team = [];
    for (let member = 0; member < size; member += 1) {
      const own = kinds.splice(0, draw.int(1, 2));
      const data = draw.member(`e${letters(index)}x${letters(member)}`, own);
      // Some members' packages start after other kinds, so members wait for each other.
      for (const item of data.packages) {
        const starts = draw.startsAfter(item.id);
        if (starts !== null) {
          item.startsAfter = starts;
        }
      }
      const packages = own.map((id) => ({packageId: id, size: draw.pick(MemberRules.SIZES), label: draw.chance(0.5) ? `Work ${id}` : null}));
      people.push({site: `http://e${member}.test/`, data: data, terms: draw.terms(data), packages: packages});
      scope.push(...packages);
      team.push({site: `http://e${member}.test/`, packages: own});
    }
    const deadline = MemberRules.addDays("2026-12-01", draw.int(0, 45));
    const later = MemberRules.addDays(deadline, 60);
    const rough = people.reduce((sum, person) => sum + chainQuotes(person.data, person.packages, later, NOW).reduce((part, quote) => part + (quote.ok ? quote.price : 0), 0), 0);
    const request = {scope: scope, deadline: deadline, team: team, mandate: mandateOf(draw, Math.max(rough, 100))};
    const web = new FakeWeb();
    for (const person of people) {
      await web.publish(person.site, person.data, person.terms, keys);
    }
    const where = `case ${index}: ${JSON.stringify(request)}`;
    const team3 = await settle(request, makeDeps(keys, web), {caller: "equivalence"});
    const team4 = await deal(asDeal(request, draw.chance(0.5)), makeDeps(keys, web), {caller: "equivalence"});
    if (team3.status !== 200) {
      // The same refusal: an order the members' own rules make impossible.
      assert.equal(team4.status, team3.status, `${where} -> ${JSON.stringify(team3.body)} / ${JSON.stringify(team4.body)}`);
      const code = (body) => (body.error.code === "member-refuses" ? "seller-refuses" : body.error.code);
      assert.equal(code(team4.body), code(team3.body), where);
      if (team3.body.error.code === "order-loop") {
        assert.equal(team4.body.error.message, team3.body.error.message, where);
      }
      counts.refused += 1;
      continue;
    }
    assert.equal(team4.status, 200, `${where} -> ${JSON.stringify(team4.body)}`);
    const r3 = team3.body.receipt;
    const r4 = team4.body.receipt;
    assert.equal(r4.format, "guild-arbiter-receipt/4");
    assert.equal(r4.outcome, r3.outcome, where);
    counts[r3.outcome] += 1;
    assert.deepEqual(r4.sellers.map((seller) => [seller.kind, seller.id, seller.name, seller.sample, seller.sealedTerms]),
      r3.members.map((member) => ["guild-member", member.handle, member.name, member.sample, member.sealedTerms]), where);
    if (r3.outcome === "no-deal") {
      const hints3 = r3.hints.map((hint) => [hint.id, hint.packageId]);
      const hints4 = r4.hints.map((hint) => [hint.id === "different-sellers" ? "different-team" : hint.id, hint.itemId]);
      assert.deepEqual(hints4, hints3, where);
      counts.hints += hints3.length;
      continue;
    }
    assert.equal(r4.basis, r3.basis, where);
    assert.equal(r4.discount.pct, r3.discount.pct, where);
    assert.equal(r4.discount.stepPct, r3.discount.stepPct, where);
    assert.deepEqual(r4.terms.changed, r3.terms.changed, where);
    for (const key of ["changed", "date", "display", "requested"]) {
      assert.deepEqual(r4.terms.deadline[key], r3.terms.deadline[key], `${where}: deadline ${key}`);
    }
    assert.equal(r4.terms.upfront.changed, r3.terms.upfront.changed, where);
    assert.equal(r4.terms.upfront.pct, r3.terms.upfront.pct, where);
    assert.equal(r4.terms.revisions.changed, r3.terms.revisions.changed, where);
    assert.equal(r4.terms.portfolio.changed, r3.terms.portfolio.changed, where);
    assert.equal(r4.terms.nonRefundable.changed, false, where);
    assert.deepEqual(r4.terms.nonRefundable.appliesTo, [], where);
    r3.members.forEach((member, position) => {
      const seller = r4.sellers[position];
      for (const key of ["packages", "hours", "start", "earliestFinish", "rush", "publicQuote", "amount"]) {
        assert.deepEqual(seller[key], member[key], `${where}: ${member.handle} ${key}`);
      }
      counts.waits += member.packages.filter((item) => item.waitsFor.length).length;
    });
    assert.deepEqual(r4.publicTotal, r3.publicTotal, where);
    assert.deepEqual(r4.total, r3.total, where);
    counts.changed += r3.terms.changed.length ? 1 : 0;
    counts[r3.basis === "halfway" ? "halfway" : (r3.basis === "public-quotes" ? "publicOnly" : "budgetShared")] += 1;
  }
  assert.ok(counts.deal > 30 && counts["no-deal"] > 20 && counts.hints > 20, JSON.stringify(counts));
  assert.ok(counts.halfway > 10 && counts.publicOnly > 3 && counts.changed > 5 && counts.waits > 5, JSON.stringify(counts));
  t.diagnostic(`${cases} random teams through both endpoints: ${JSON.stringify(counts)}`);
});

/**
 * Draw a random offer and its private terms. Prices are whole or with even cents; floors and
 * concession values are odd, so finding one in an answer means it was copied there.
 *
 * :param draw: The Draw.
 * :param id: The offer's id.
 * :return: {offer, terms}. terms is null for a seller with no sealed terms.
 */
function randomOffer(draw, id) {
  const count = draw.int(1, 3);
  const items = [];
  for (let at = 0; at < count; at += 1) {
    const item = {id: `item-${letters(at)}`, label: `Thing ${letters(at)}`, price: draw.even(20, 900) + draw.pick([0, 0.5, 0.2]), maxQuantity: draw.int(1, 6)};
    if (draw.chance(0.4)) {
      item.readyInDays = draw.int(0, 30);
    }
    items.push(item);
  }
  const dated = items.some((item) => item.readyInDays !== undefined);
  const terms = ["upfront", "revisions", "portfolio", "nonRefundable"].filter(() => draw.chance(0.5));
  if (dated && draw.chance(0.6)) {
    terms.unshift("deadline");
  }
  const offer = {
    format: "guild-arbiter-offer/1",
    id: id,
    name: `Seller ${id}`,
    sample: true,
    currency: "EUR",
    timezone: draw.pick(["UTC", "Europe/Lisbon", "Asia/Seoul", "Pacific/Kiritimati", "Pacific/Pago_Pago"]),
    terms: terms,
    items: items,
  };
  if (draw.chance(0.12)) {
    return {offer: offer, terms: null};
  }
  const floor = {};
  for (const item of items) {
    if (draw.chance(0.85)) {
      floor[item.id] = Math.round((Math.floor(item.price * (0.5 + 0.5 * draw.next())) + draw.pick([0.13, 0.37, 0.59, 0.71, 0.93])) * 100) / 100;
    }
  }
  const pct = () => draw.pick([3, 7, 9, 11, 13, 17]);
  const concessions = {};
  for (const term of terms) {
    if (!draw.chance(0.6)) {
      continue;
    }
    if (term === "deadline") {
      concessions.deadline = {minDays: draw.pick([3, 5, 9, 11, 13]), discountPct: pct()};
    } else if (term === "upfront") {
      concessions.upfront = {minPct: draw.pick([15, 35, 45, 55, 65, 85, 95]), discountPct: pct()};
    } else {
      concessions[term] = {discountPct: pct()};
    }
  }
  return {offer: offer, terms: {handle: id, floor: floor, concessions: concessions}};
}

/**
 * Work out an offer's minimum a second way, from its private terms, for the items asked
 * and the agreed terms.
 *
 * :param seller: {offer, terms, items}: items are [{id, quantity}].
 * :param agreed: {deadline, upfrontPct, revisions, portfolio, nonRefundable}.
 * :param today: The seller's today.
 * :return: {publicCents, minimum}.
 */
function offerMinimum(seller, agreed, today) {
  let publicCents = 0;
  let base = 0;
  let finish = null;
  for (const asked of seller.items) {
    const item = seller.offer.items.find((own) => own.id === asked.id);
    const unit = Math.round(item.price * 100);
    publicCents += unit * asked.quantity;
    const floor = seller.terms && seller.terms.floor[item.id] !== undefined ? Math.min(Math.round(seller.terms.floor[item.id] * 100), unit) : unit;
    base += floor * asked.quantity;
    if (item.readyInDays !== undefined) {
      const ready = MemberRules.addDays(today, item.readyInDays);
      finish = finish === null || ready > finish ? ready : finish;
    }
  }
  if (seller.terms === null) {
    return {publicCents: publicCents, minimum: publicCents};
  }
  const c = seller.terms.concessions;
  let off = 0;
  if (c.deadline && agreed.deadline !== null && finish !== null && MemberRules.daysBetween(finish, agreed.deadline) >= c.deadline.minDays) {
    off += c.deadline.discountPct;
  }
  if (c.upfront && agreed.upfrontPct !== null && agreed.upfrontPct >= c.upfront.minPct) {
    off += c.upfront.discountPct;
  }
  for (const id of ["revisions", "portfolio", "nonRefundable"]) {
    if (c[id] && agreed[id]) {
      off += c[id].discountPct;
    }
  }
  return {publicCents: publicCents, minimum: Math.ceil(base * (100 - off) / 100 - 1e-9)};
}

test("on random offers every seller gets its minimum, the total fits the budget, and no answer holds a private value", async (t) => {
  const keys = await makeKeys();
  const draw = new Draw(20261211);
  const counts = {deal: 0, "no-deal": 0, halfway: 0, publicOnly: 0, budgetShared: 0, changed: 0, partial: 0, dated: 0};
  const cases = 200;
  for (let index = 0; index < cases; index += 1) {
    const sellers = [];
    const size = draw.int(1, 4);
    for (let at = 0; at < size; at += 1) {
      const {offer, terms} = randomOffer(draw, `s${letters(index)}-${letters(at)}`);
      const items = offer.items.filter((item, position) => position === 0 || draw.chance(0.6)).map((item) => ({id: item.id, quantity: draw.int(1, item.maxQuantity)}));
      sellers.push({site: `https://o${at}.test/`, offer: offer, terms: terms, items: items});
    }
    const publicTotal = sellers.reduce((sum, seller) => sum + offerMinimum(seller, {deadline: null, upfrontPct: null}, "2026-12-01").publicCents, 0) / 100;
    const deadline = draw.chance(0.5) ? MemberRules.addDays("2026-12-01", draw.int(0, 40)) : null;
    const cap = Math.round((Math.floor(publicTotal * (0.5 + 0.7 * draw.next())) + draw.pick([0.07, 0.33, 0.61, 0.89])) * 100) / 100;
    const give = {
      deadline: {extraDays: draw.pick([0, 5, 9, 13, 19, 27, 41])},
      upfront: {upToPct: draw.pick([0, 33, 45, 55, 67, 85, 99])},
      revisions: draw.chance(0.5),
      portfolio: draw.chance(0.5),
      nonRefundable: draw.chance(0.5),
    };
    const request = {
      sellers: sellers.map((seller) => ({site: seller.site, items: seller.items})),
      deadline: deadline,
      mandate: {budgetCap: {amount: Math.max(cap, 1), currency: "EUR"}, canGive: give},
    };
    const web = new FakeWeb();
    for (const seller of sellers) {
      await web.publishOffer(seller.site, seller.offer, seller.terms, keys);
    }
    const result = await deal(request, makeDeps(keys, web), {caller: "property"});
    const where = `case ${index}: ${JSON.stringify({request, sellers: sellers.map((seller) => ({offer: seller.offer, terms: seller.terms}))})}`;
    assert.equal(result.status, 200, `${where} -> ${JSON.stringify(result.body)}`);
    const receipt = result.body.receipt;
    counts[receipt.outcome] += 1;
    const capCents = Math.round(request.mandate.budgetCap.amount * 100);
    // The private values: floors (each, and times each quantity), concession values, the
    // buyer's allowances, and the cap unless the total equals it.
    const secret = new Set();
    for (const seller of sellers) {
      if (seller.terms === null) {
        continue;
      }
      for (const [id, amount] of Object.entries(seller.terms.floor)) {
        const cents = Math.round(amount * 100);
        const asked = seller.items.find((item) => item.id === id);
        for (const value of [cents, asked ? cents * asked.quantity : cents]) {
          secret.add(value);
          secret.add(value / 100);
        }
      }
      for (const concession of Object.values(seller.terms.concessions)) {
        for (const value of Object.values(concession)) {
          secret.add(value);
        }
      }
    }
    for (const value of [give.deadline.extraDays, give.upfront.upToPct]) {
      if (value > 0) {
        secret.add(value);
      }
    }
    if (receipt.outcome === "no-deal") {
      for (const hint of receipt.hints) {
        assert.doesNotMatch(hint.text.replace(/"[^"]*"|Seller [a-z-]+/g, ""), /[0-9]/, where);
      }
      secret.add(capCents);
      secret.add(capCents / 100);
    } else {
      const agreed = {
        deadline: receipt.terms.deadline === null ? null : receipt.terms.deadline.date,
        upfrontPct: receipt.terms.upfront.changed ? receipt.terms.upfront.pct : null,
        revisions: receipt.terms.revisions.changed,
        portfolio: receipt.terms.portfolio.changed,
        nonRefundable: receipt.terms.nonRefundable.changed,
      };
      // Every changed term is a public step the buyer allowed and at least one seller lists.
      const listed = new Set(sellers.flatMap((seller) => seller.offer.terms));
      for (const id of receipt.terms.changed) {
        assert.ok(listed.has(id), `${where}: ${id} changed, and no seller lists it`);
      }
      if (agreed.deadline !== null) {
        const extra = MemberRules.daysBetween(deadline, agreed.deadline);
        assert.ok(extra >= 0 && extra % DEADLINE_STEP_DAYS === 0 && extra <= give.deadline.extraDays, where);
      }
      assert.ok(agreed.upfrontPct === null || (UPFRONT_STEPS.includes(agreed.upfrontPct) && agreed.upfrontPct <= give.upfront.upToPct), where);
      for (const id of ["revisions", "portfolio", "nonRefundable"]) {
        assert.ok(!agreed[id] || give[id], `${where}: ${id}`);
      }
      counts.changed += receipt.terms.changed.length ? 1 : 0;
      counts.partial += receipt.terms.changed.some((id) => receipt.terms[id].appliesTo.length < sellers.length) ? 1 : 0;
      // Every seller at or above its minimum, worked out a second way; each item ready by the
      // agreed deadline; the total within the budget and the right share of it.
      const publics = [];
      const minimums = [];
      sellers.forEach((seller, position) => {
        const shown = receipt.sellers[position];
        const today = MemberRules.today(seller.offer.timezone, NOW);
        const own = offerMinimum(seller, agreed, today);
        assert.equal(shown.publicQuote.cents, own.publicCents, where);
        assert.ok(shown.amount.cents >= Math.min(own.minimum, own.publicCents), `${where}: ${shown.id} gets ${shown.amount.cents}, minimum ${own.minimum}`);
        for (const item of shown.items) {
          if (item.readyBy !== null) {
            counts.dated += 1;
            assert.ok(agreed.deadline === null || item.readyBy.date <= agreed.deadline, `${where}: ${item.id} is ready after the deadline`);
          }
        }
        publics.push(own.publicCents);
        minimums.push(own.minimum);
      });
      const total = receipt.sellers.reduce((sum, seller) => sum + seller.amount.cents, 0);
      assert.equal(receipt.total.cents, total, where);
      assert.ok(total <= capCents, where);
      const expected = expectedPrice(publics, minimums, capCents);
      assert.notEqual(expected, null, where);
      assert.equal(receipt.basis, expected.basis, where);
      if (expected.basis === "budget-shared") {
        assert.equal(total, capCents, where);
        assert.equal(receipt.discount.pct, null, where);
        counts.budgetShared += 1;
      } else {
        assert.equal(receipt.discount.pct, expected.steps * DISCOUNT_STEP_PCT, where);
        counts[expected.steps === 0 ? "publicOnly" : "halfway"] += 1;
      }
      if (total !== capCents) {
        secret.add(capCents);
        secret.add(capCents / 100);
      }
      // A private value that is also a public one (an amount that equals a floor to the
      // cent, or a unit price) was checked above to come from the public formula.
      for (const seller of receipt.sellers) {
        for (const value of [seller.amount.cents, seller.publicQuote.cents, seller.amount.cents / 100, seller.publicQuote.cents / 100]) {
          secret.delete(value);
        }
        for (const item of seller.items) {
          for (const value of [item.unitPrice.cents, item.publicQuote.cents, item.unitPrice.cents / 100, item.publicQuote.cents / 100, item.quantity]) {
            secret.delete(value);
          }
        }
      }
      for (const value of [receipt.total.cents, receipt.total.cents / 100, receipt.publicTotal.cents, receipt.publicTotal.cents / 100, receipt.discount.pct, agreed.upfrontPct]) {
        secret.delete(value);
      }
    }
    // Every number in the answer, but the record of the request and the metadata.
    const copy = structuredClone(receipt);
    for (const key of ["id", "issuedAt", "rulesVersion", "format", "request"]) {
      delete copy[key];
    }
    const text = JSON.stringify(copy)
      .replace(/\d{4}-\d{2}-\d{2}/g, " ")
      .replace(/(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}, \d{4}/g, " ")
      .replace(/https?:\/\/[^"]*/g, " ");
    for (const token of text.match(/\d[\d,]*(?:\.\d+)?/g) || []) {
      const number = Number(token.replace(/,/g, ""));
      assert.ok(!secret.has(number), `${where}: the answer holds the private value ${number}`);
    }
  }
  assert.ok(counts.deal > 40 && counts["no-deal"] > 20, JSON.stringify(counts));
  assert.ok(counts.halfway > 20 && counts.publicOnly > 5 && counts.changed > 10 && counts.partial > 3 && counts.dated > 10, JSON.stringify(counts));
  t.diagnostic(`${cases} random deals of offers: ${JSON.stringify(counts)}`);
});
