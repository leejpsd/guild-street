// How many different questions one address may ask about one seller with sealed terms,
// whoever else is in the deal (policy.js, SELLER_CALLER_LIMIT; core.js, sellerCountKeys and
// questionsIn), and the counter behind it (attempts.js). Until 2026-12-22 the only
// per-address count was of the same sellers and items, so a $1 seller under a new name
// started it again: 14 questions within an hour gave a limit to the cent
// (qa/headline/results/limit-reveal.md, Set D).
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { placeOf, questionsIn } from "../src/core.js";
import { deal } from "../src/deal.js";
import { ATTEMPT_LIMIT, ATTEMPT_WINDOW_HOURS, CALLER_LIMIT, PARTS_PER_QUESTION, SELLER_CALLER_LIMIT, SELLER_LIMIT } from "../src/policy.js";
import { settle } from "../src/settle.js";
import { FakeWeb, makeDeps, makeKeys, MINA, NOW, sample, SCENE_NOW, sceneRequest, sceneWeb, TOMAS } from "./helpers.mjs";

const DAY = ATTEMPT_WINDOW_HOURS * 3600000;
const REAL = "https://real.example/shop/";

/**
 * An offer with one item for each price.
 */
function offerOf(id, prices, more = {}) {
  return {
    format: "guild-arbiter-offer/1", id: id, name: `Seller ${id}`, sample: false, page: `https://${id}.example/`, currency: "USD",
    timezone: "UTC", terms: [], items: prices.map((price, index) => ({id: `item-${"abcdefghijkl"[index]}`, label: "Work", price: price, maxQuantity: 1})), ...more,
  };
}

/**
 * Publish an offer whose sealed floors are a share of its prices.
 */
async function publish(web, keys, site, offer, share = 0.8) {
  const floor = Object.fromEntries(offer.items.map((item) => [item.id, Math.max(0.01, Math.round(item.price * share * 100) / 100)]));
  await web.publishOffer(site, offer, {handle: offer.id, floor: floor, concessions: {}}, keys);
}

/**
 * The counters the server uses, at their real values.
 */
function serverDeps(keys, web, options = {}) {
  return Object.assign(makeDeps(keys, web, {...options, attempts: new MemoryAttemptCounter({limit: ATTEMPT_LIMIT, windowMs: DAY})}), {
    callerAttempts: new MemoryAttemptCounter({limit: CALLER_LIMIT, windowMs: 3600000}),
    sellerAttempts: new MemoryAttemptCounter({limit: SELLER_LIMIT, windowMs: DAY}),
    callerSellerAttempts: new MemoryAttemptCounter({limit: SELLER_CALLER_LIMIT, windowMs: DAY}),
  });
}

/**
 * Ask about the first item of each site.
 *
 * :param sites: Each address, or [address, item ids].
 */
function ask(deps, sites, cap, caller = "buyer", report = undefined) {
  return deal({
    format: "guild-arbiter-deal/1",
    sellers: sites.map((entry) => (Array.isArray(entry) ? entry : [entry, ["item-a"]])).map(([site, items]) => ({site: site, items: items.map((id) => ({id: id, quantity: 1}))})),
    deadline: null,
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
  }, deps, {caller: caller, attempts: report});
}

const verdict = (answer) => (answer.status === 200 ? 200 : `${answer.status} ${answer.body.error.code}`);
const REFUSED = "429 too-many-attempts";

test("a made-up seller under a new name each time starts no new count: the question after the limit is refused", async () => {
  const keys = await makeKeys();
  const web = new FakeWeb();
  await publish(web, keys, REAL, offerOf("real", [1000]));
  const deps = serverDeps(keys, web);
  const seen = [];
  for (let index = 0; index < SELLER_CALLER_LIMIT + 2; index += 1) {
    const id = `mine-${"abcdefghij"[index]}`;
    await publish(web, keys, `https://${id}.example/`, offerOf(id, [1]), 0.01);
    const report = {};
    const answer = await ask(deps, [REAL, `https://${id}.example/`], 900 - index, "buyer", report);
    seen.push([verdict(answer), report.seller.left]);
    if (answer.status !== 200) {
      assert.match(answer.body.error.message, /^Seller real is asked at most 5 different questions from one address in 24 hours, whoever else is in the deal\./);
      assert.equal(answer.body.error.retryAt, new Date(NOW + DAY).toISOString());
    }
  }
  assert.deepEqual(seen, [[200, 4], [200, 3], [200, 2], [200, 1], [200, 0], [REFUSED, 0], [REFUSED, 0]]);
  // Refused, it used up nothing: the made-up sellers and the address's hour are as they were.
  assert.equal(deps.callerAttempts.attempts.get("caller:buyer").length, SELLER_CALLER_LIMIT);
  // A question already asked is still answered, another address has its own count, and the
  // next day is a new one.
  assert.equal(verdict(await ask(deps, [REAL, "https://mine-a.example/"], 900)), 200);
  assert.equal(verdict(await ask(deps, [REAL], 880, "someone else")), 200);
  const tomorrow = Object.assign({}, deps, {now: () => NOW + DAY + 1000});
  assert.equal(verdict(await ask(tomorrow, [REAL], 880)), 200);
});

test("the same seller under another address, spelling, copy or id is still the same seller; one with the same id is not", async () => {
  const keys = await makeKeys();
  const used = async () => {
    const web = new FakeWeb();
    const offer = offerOf("real", [1000]);
    await publish(web, keys, REAL, offer);
    const deps = serverDeps(keys, web);
    for (let index = 0; index < ATTEMPT_LIMIT; index += 1) {
      assert.equal(verdict(await ask(deps, [REAL], 900 - index)), 200);
    }
    // The other two of the five, with partners, so that only the count per seller is full.
    for (const id of ["one", "two"]) {
      await publish(web, keys, `https://${id}.example/`, offerOf(id, [50]));
      assert.equal(verdict(await ask(deps, [REAL, `https://${id}.example/`], 900)), 200);
    }
    return {web, deps, offer};
  };
  // Every address below serves the seller's own files, byte for byte.
  const copies = [
    "https://real.example./shop/", "https://REAL.example/shop", "https://real.example:443/shop/", "http://real.example/shop/",
    "https://real.example//shop/", "https://real.example/%73hop/", "https://real.example:8443/shop/", "https://copy.example/real/",
  ];
  for (const site of copies) {
    const {web, deps} = await used();
    await publish(web, keys, "https://three.example/", offerOf("three", [50]));
    const base = new URL(site.endsWith("/") ? site : `${site}/`).href;
    for (const file of ["offer.json", "sealed-terms.json"]) {
      web.files.set(new URL(file, base).href, web.files.get(new URL(file, REAL).href));
    }
    assert.equal(verdict(await ask(deps, [site, "https://three.example/"], 900)), REFUSED, site);
  }
  // The seller takes a new id and seals again at the same address: what this buyer has
  // learned about its limit still counts.
  const renamed = await used();
  await publish(renamed.web, keys, REAL, offerOf("real-renamed", [1000]));
  assert.equal(verdict(await ask(renamed.deps, [REAL], 850)), REFUSED);
  // A copy of the public file under another id does not open the sealed terms at all.
  const forged = await used();
  forged.web.files.set("https://copy.example/offer.json", {...forged.offer, id: "someone-else"});
  forged.web.files.set("https://copy.example/sealed-terms.json", forged.web.files.get(new URL("sealed-terms.json", REAL).href));
  assert.equal(verdict(await ask(forged.deps, ["https://copy.example/"], 850)), "422 sealed-terms-refused");
  // Another seller who happens to have the same id has a count of its own.
  const twin = await used();
  await publish(twin.web, keys, "https://twin.example/", offerOf("real", [400]), 0.7);
  await publish(twin.web, keys, "https://three.example/", offerOf("three", [50]));
  assert.equal(verdict(await ask(twin.deps, ["https://twin.example/", "https://three.example/"], 400)), 200);
  assert.equal(verdict(await ask(twin.deps, [REAL, "https://three.example/"], 900)), REFUSED);
});

test("an address is spelled one way", () => {
  assert.equal(placeOf("https://real.example./a//b/"), "real.example/a/b/");
  assert.equal(placeOf("http://real.example/%61/b/"), "real.example/a/b/");
  assert.equal(placeOf("https://real.example:8443/"), "real.example:8443/");
  assert.equal(placeOf("https://real.example/%E0%A4%A/"), "real.example/%E0%A4%A/");
  assert.notEqual(placeOf("https://real.example/a/"), placeOf("https://real.example/b/"));
});

test("a buyer who means it is not stopped: three budgets, a new partner, one more budget", async () => {
  const keys = await makeKeys();
  const web = new FakeWeb();
  await publish(web, keys, REAL, offerOf("real", [1000]));
  await publish(web, keys, "https://ana.example/", offerOf("ana", [500]));
  await publish(web, keys, "https://ben.example/", offerOf("ben", [450]));
  const deps = serverDeps(keys, web);
  const day = [
    [[REAL, "https://ana.example/"], 1100], [[REAL, "https://ana.example/"], 1200], [[REAL, "https://ana.example/"], 1250],
    [[REAL, "https://ben.example/"], 1250], [[REAL, "https://ben.example/"], 1300],
  ];
  assert.equal(day.length, SELLER_CALLER_LIMIT);
  for (const [sites, cap] of day) {
    assert.equal(verdict(await ask(deps, sites, cap)), 200, `${sites} ${cap}`);
  }
  // Sending any of them again is free; the partners have their own counts.
  assert.equal(verdict(await ask(deps, ...day[0])), 200);
  assert.equal(verdict(await ask(deps, ["https://ana.example/"], 450)), 200);
  assert.equal(verdict(await ask(deps, [REAL], 900)), REFUSED);
});

test("more parts of other sellers than PARTS_PER_QUESTION count as more questions about a seller", async () => {
  assert.deepEqual([0, 1, 3, 4, 6, 7, 11].map(questionsIn), [1, 1, 1, 2, 2, 3, 4]);
  assert.equal(PARTS_PER_QUESTION, 3);
  const keys = await makeKeys();
  const web = new FakeWeb();
  await publish(web, keys, REAL, offerOf("real", [1000]));
  // The buyer's own seller with eight small items: with no deal, the hints would say eight
  // more things about the real seller's limit.
  await publish(web, keys, "https://mine.example/", offerOf("mine", [40, 41, 42, 43, 44, 45, 46, 47]), 0.01);
  const items = "abcdefgh".split("").map((letter) => `item-${letter}`);
  const deps = serverDeps(keys, web);
  const left = async (cap, own) => {
    const report = {};
    const answer = await ask(deps, [REAL, ["https://mine.example/", own]], cap, "buyer", report);
    return [verdict(answer), report.seller.left];
  };
  assert.deepEqual(await left(1100, items), [200, 2]);
  const refused = await ask(deps, [REAL, ["https://mine.example/", items]], 1090);
  assert.equal(verdict(refused), REFUSED);
  assert.match(refused.body.error.message, /^This request holds enough parts of other sellers to count as 3 questions about Seller real, and Seller real is asked at most 5/);
  assert.deepEqual(await left(1090, items.slice(0, 3)), [200, 1]);
  // The same request again is one question already answered.
  assert.deepEqual(await left(1100, items), [200, 1]);
});

test("POST /settle and POST /deal share the count of a Guild Street member; the street's samples have none", async () => {
  const keys = await makeKeys();
  const web = new FakeWeb();
  const mina = await sample("mina");
  mina.data.sample = false;
  await web.publish(MINA, mina.data, mina.terms, keys);
  const tomas = await sample("tomas");
  await web.publish(TOMAS, tomas.data, tomas.terms, keys);
  const deps = serverDeps(keys, web);
  const team = (cap, withTomas) => settle({
    scope: [{packageId: "design", size: "standard"}, ...(withTomas ? [{packageId: "frontend", size: "standard"}] : [])],
    deadline: "2026-12-31",
    team: [{site: MINA, packages: ["design"]}, ...(withTomas ? [{site: TOMAS, packages: ["frontend"]}] : [])],
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
  }, deps, {caller: "buyer"});
  const alone = (cap) => deal({
    sellers: [{site: MINA, items: [{id: "logo", size: "standard"}]}], deadline: "2026-12-31", mandate: {budgetCap: {amount: cap, currency: "USD"}},
  }, deps, {caller: "buyer"});
  assert.deepEqual([
    verdict(await team(1300, false)), verdict(await team(1310, false)), verdict(await team(3500, true)),
    verdict(await alone(650)), verdict(await alone(660)), verdict(await alone(670)), verdict(await team(3510, true)),
  ], [200, 200, 200, 200, 200, REFUSED, REFUSED]);
  // The street as it is: every member a sample, or real with nothing sealed (JP). Nobody is
  // counted, so nobody who tries the desk is stopped.
  const street = serverDeps(keys, await sceneWeb(keys, {jp: {data: {sample: false}}}), {now: SCENE_NOW});
  const answers = [];
  for (let index = 0; index < 2 * SELLER_CALLER_LIMIT; index += 1) {
    const report = {};
    answers.push(verdict(await settle(sceneRequest("2027-01-14", 4500 - index, {extraDays: 7}), street, {caller: "judge", attempts: report})));
    assert.equal(report.seller, undefined);
  }
  assert.deepEqual(answers, Array(2 * SELLER_CALLER_LIMIT).fill(200));
  assert.equal(street.callerSellerAttempts.attempts.size, 0);
});

test("the counter: several attempts in one call all fit or none is recorded", async () => {
  const counter = new MemoryAttemptCounter({limit: 5, windowMs: 1000});
  assert.deepEqual(await counter.take("k", 0, "a", 2), {allowed: true, remaining: 3, retryAt: null, repeat: false});
  assert.deepEqual(await counter.take("k", 100, "b", 2), {allowed: true, remaining: 1, retryAt: null, repeat: false});
  // Two do not fit: the oldest two must leave first, which they do together.
  assert.deepEqual(await counter.peek("k", 200, "c", 2), {allowed: false, remaining: 1, retryAt: 1000, repeat: false});
  assert.deepEqual(await counter.take("k", 200, "c", 4), {allowed: false, remaining: 1, retryAt: 1100, repeat: false});
  assert.deepEqual(await counter.take("k", 200, "a", 2), {allowed: true, remaining: 1, retryAt: null, repeat: true});
  assert.deepEqual(await counter.take("k", 300, "d"), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  assert.deepEqual(await counter.take("k", 1100, "c", 4), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  // More than the limit is the whole limit, not never.
  assert.equal((await counter.take("new", 0, "x", 9)).allowed, true);
  assert.equal((await counter.take("new", 0, "y")).allowed, false);
});
