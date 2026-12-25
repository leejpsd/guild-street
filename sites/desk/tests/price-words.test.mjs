// What the agreement says about its price (js/price-words.js) and the picture it says it round
// (js/letters.js), on sheets the arbiter's own code settled from the sample members' terms. What
// these check: every outcome has its own sentences, each true of its sheet; "halfway" is never said as
// exact, and the slip says where the price lies before what it is worked out from, and of what the steps are; the team's lowest price is called sealed only
// when it was, and the cap unseen only where the sheet does not show it; a site without sealed terms is
// said as that fact, never as what the person accepts; no sentence and no picture on a sheet that does
// not check. How it looks at each width is measured in the browser (design/quest-board/p11-letters/tools).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SettleStep, SettleTerms } from "./site_harness.mjs";
import { MemberRules } from "../js/member-rules.js";
import { settle, splitPrice } from "../../../services/arbiter/src/settle.js";
import { makeDeps, makeKeys, SCENE_NOW, SCENE_SITES, sceneRequest, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";

const { Letters } = await import("../js/letters.js");
const { PriceWords } = await import("../js/price-words.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const keys = await makeKeys();
const web = await sceneWeb(keys);
const HALF = {upfrontUpToPct: 50};
const ALL = {extraDays: 28, upfrontUpToPct: 100, oneRevisionRound: true, showInPortfolio: true};

/**
 * Settle with the arbiter's own code.
 *
 * :param cap: The budget cap, in dollars.
 * :param canGive: What the client can give.
 * :param who: "tomas" or "jp" on the front end, or "mina" for her alone.
 * :return: {receipt, body, words, said}, said being the arbiter's own sentence.
 */
async function settled(cap, canGive = {}, who = "tomas") {
  const body = sceneRequest("2027-01-25", cap, canGive, null, who === "mina" ? "tomas" : who);
  if (who === "mina") {
    body.scope = body.scope.filter((item) => item.packageId === "design");
    body.notCovered = [];
    body.team = body.team.filter((member) => member.site === SCENE_SITES.mina);
  }
  const answer = await settle(body, makeDeps(keys, web, {now: SCENE_NOW}), {caller: "desk"});
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const receipt = answer.body.receipt;
  return {receipt: receipt, body: body, words: PriceWords.of(receipt, body), said: SettleTerms.sheet(receipt).price || ""};
}

/** A letter's words on one line, its sum first: a sealed one is "[sealed]". */
const letter = (one) => one && [one.sum === null ? "[sealed]" : one.sum, one.what, one.who].filter(Boolean).join(" | ");

/** The words of an element, in the order they are read. */
const heard = (node) => [node.children.length ? "" : node.textContent, ...node.children.flatMap(heard)].filter(Boolean);

/** Every sentence of a sheet's price, in the order it is read. */
const all = (words) => [words.lede, words.says, letter(words.theirs), words.price && words.price.sum, words.price && words.price.means, words.price && words.price.detail, letter(words.yours), words.range].filter(Boolean);

test("between your cap and the team's lowest price: what you pay, what each side got, on the slip that it lies about halfway, then the discount it is", async () => {
  const {receipt, words} = await settled(3800, HALF);
  assert.equal(receipt.basis, "halfway");
  assert.equal(words.kind, "between");
  assert.deepEqual(all(words), [
    "You pay $3,726, which is $74 under your cap. The team gets no less than its lowest price.",
    "Only Tally House read both letters. It set the price.",
    "[sealed] | The team's lowest price | you never saw it",
    "$3,726",
    "About halfway between two private limits.",
    "10% off the public quotes. Discounts come in 2.5% steps.",
    "$3,800 | Your cap | the team never saw it",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.equal(words.agreed, "Agreed, 10%\u00a0off");
});

test("a price that is the cap itself: not said to lie between the two, nor that the team never saw it", async () => {
  const {receipt, words} = await settled(3726, HALF);
  assert.deepEqual([receipt.basis, receipt.total.cents, words.kind], ["halfway", 372600, "between"]);
  assert.deepEqual(all(words).slice(0, 7), [
    "You pay $3,726, your whole cap. The team gets no less than its lowest price.",
    "Only Tally House read both letters. Halfway between them, rounded to a discount step, comes to your cap.",
    "[sealed] | The team's lowest price | you never saw it",
    "$3,726",
    "Your whole cap.",
    "10% off the public quotes. Discounts come in 2.5% steps.",
    "$3,726 | Your cap | now the price, so it is on this sheet",
  ]);
  assert.doesNotMatch(all(words).join("\n"), /between two|between them\./);
  // one member, her price her client's cap to the cent
  const {receipt: hers} = await settled(1200, {}, "mina");
  const mina = PriceWords.of({...hers, total: {...hers.total, cents: 120000, display: "$1,200"}}, {mandate: {budgetCap: {amount: 1200, currency: "USD"}}});
  assert.deepEqual([mina.lede, mina.yours.who], ["You pay $1,200, your whole cap and no less than Mina's lowest price.", "now the price, so it is on this sheet"]);
});

test("a cap above the public quotes: between the quotes and the lowest price, the quotes an open sheet", async () => {
  const {receipt, words} = await settled(6000);
  assert.equal(receipt.basis, "halfway");
  assert.equal(words.kind, "above");
  const [quotes, total, off] = [receipt.publicTotal.display, receipt.total.display, receipt.discount.pct];
  assert.deepEqual(all(words), [
    `You pay ${total}, which is $${((receipt.publicTotal.cents - receipt.total.cents) / 100).toLocaleString("en-US", {minimumFractionDigits: (receipt.publicTotal.cents - receipt.total.cents) % 100 ? 2 : 0})} under the public quotes. The team gets no less than its lowest price.`,
    "Your cap covers the public quotes, so Tally House started from them.",
    "[sealed] | The team's lowest price | you never saw it",
    total,
    "About halfway to the team's lowest price.",
    `${off}% off the public quotes. Discounts come in 2.5% steps.`,
    `${quotes} | Public quotes | your cap is higher, and the team never saw it`,
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.theirs.letter, words.yours.letter], [true, false]);
});

test("halfway rounds to nothing off: the public quotes, and why no step fitted", async () => {
  // no team of the samples does this: a sheet of theirs, its price put back as the arbiter would
  const {receipt, body} = await settled(6000);
  Object.assign(receipt, {basis: "public-quotes", total: receipt.publicTotal, discount: {...receipt.discount, pct: 0, text: "At the public quotes: halfway between the discount the budget needed and the most the team's own terms allow rounds to no discount, in steps of 2.5%."}});
  const words = PriceWords.of(receipt, body);
  assert.equal(words.kind, "none");
  assert.deepEqual(all(words), [
    "You pay $4,140, the public quotes with nothing off. The team never saw your cap.",
    "$4,140",
    "Nothing off the public quotes.",
    "Discounts come in 2.5% steps; halfway to the team's lowest price was too small for one.",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.theirs, words.yours, words.agreed], [null, null, "Agreed"]);
});

test("the budget shared: your letter shows your cap, now the price, and says that it is on the sheet", async () => {
  const {receipt, words} = await settled(3700, HALF);
  assert.equal(receipt.basis, "budget-shared");
  assert.equal(words.kind, "shared");
  assert.deepEqual(all(words), [
    "You pay $3,700, your whole cap. The team gets no less than its lowest price.",
    "Only Tally House read both letters. No 2.5% discount step fell between them, so the price is your cap.",
    "[sealed] | The team's lowest price | you never saw it",
    "$3,700",
    "Your whole cap.",
    "Every member takes the same share off.",
    "$3,700 | Your cap | now the price, so it is on this sheet",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.equal(words.agreed, "Agreed");
  // of one member there is no share to speak of
  const mina = (await settled(1000, ALL, "mina")).words;
  assert.deepEqual([mina.kind, mina.price.means, mina.price.detail, mina.yours.who], ["shared", "Your whole cap.", "", "now the price, so it is on this sheet"]);
});

test("a site with no sealed terms: said as that fact of the site, not as what its person accepts", async () => {
  const {receipt, words} = await settled(6000, ALL, "jp");
  assert.equal(receipt.members.some((member) => member.sealedTerms !== "used"), true);
  assert.equal(words.kind, "open");
  assert.deepEqual(all(words), [
    `You pay ${receipt.total.display}, the public quotes with nothing off. The team never saw your cap.`,
    receipt.total.display,
    "Eddy Lee's site has no terms sealed for Tally House, so the public quotes are the price.",
  ]);
  assert.deepEqual([words.theirs, words.yours, words.range], [null, null, ""]);
  // several of them, a visitor's own shop among them, and terms sealed to another arbiter
  const team = (...terms) => terms.map((one, i) => ({name: ["Ana Lima", "Ben Oak", "Cy Fell"][i], sealedTerms: one}));
  assert.equal(PriceWords.unsealed(team("used", "other-arbiter")), "Ben Oak's site has no terms sealed for Tally House");
  assert.equal(PriceWords.unsealed(team("none", "used", "none")), "Ana Lima's and Cy Fell's sites have no terms sealed for Tally House");
  assert.equal(PriceWords.unsealed(team("none", "none", "none")), "Ana Lima's, Ben Oak's and Cy Fell's sites have no terms sealed for Tally House");
  assert.equal(PriceWords.unsealed(team("used", "used")), "");
  const alone = PriceWords.of({...receipt, members: receipt.members.filter((member) => member.sealedTerms !== "used")}, {mandate: {budgetCap: {amount: 6000, currency: "USD"}}});
  assert.equal(alone.price.detail, "Eddy Lee's site has no terms sealed for Tally House, so the public quote is the price.");
  assert.doesNotMatch([...all(words), ...all(alone)].join("\n"), /accept/);
});

test("one member: her name in the team's place, one public quote", async () => {
  const {words} = await settled(1300, {}, "mina");
  const text = all(words).join("\n");
  assert.equal(words.kind, "between");
  assert.match(words.lede, /^You pay \$[\d,.]+, which is \$[\d,.]+ under your cap and no less than Mina's lowest price\.$/);
  assert.equal(letter(words.theirs), "[sealed] | Mina's lowest price | you never saw it");
  assert.match(letter(words.yours), /^\$1,300 \| Your cap \| Mina never saw it$/);
  assert.equal(words.price.means, "About halfway between two private limits.");
  assert.match(words.price.detail, /^\d+(?:\.\d)?% off the public quote\. Discounts come in 2\.5% steps\.$/);
  assert.doesNotMatch(text, /team|quotes/);
  // a cap above her one public quote
  const above = (await settled(1700, {}, "mina")).words;
  assert.deepEqual([above.kind, above.says, above.price.means], ["above", "Your cap covers the public quote, so Tally House started from it.", "About halfway to Mina's lowest price."]);
  assert.doesNotMatch(all(above).join("\n"), /team|quotes/);
});

test("no deal: the two letters apart, only when a larger budget is one of the changes that might help", async () => {
  const {receipt, words} = await settled(2500, ALL);
  assert.equal(receipt.outcome, "no-deal");
  assert.ok(receipt.hints.some((hint) => hint.id === "larger-budget"));
  assert.deepEqual(all(words), [
    "Tally House found no price that fits both limits.",
    "[sealed] | The team's lowest price | you never saw it",
    "$2,500 | Your cap | the team never saw it",
    "This answer tells you that the team's lowest price on these terms is above your cap, never by how much.",
  ]);
  assert.deepEqual([words.kind, words.price], ["apart", null]);
  // the dates were in the way: nothing is said of the price
  const dates = PriceWords.of({...receipt, hints: [{id: "later-deadline", text: "A later deadline might make a deal possible."}]}, {mandate: {budgetCap: {amount: 9000, currency: "USD"}}});
  assert.deepEqual([all(dates), dates.kind], [["Not on these terms."], "plain"]);
  // someone's site has no sealed terms: what was in the way is public, and nothing is hidden to draw
  const open = await settled(2500, ALL, "jp");
  assert.deepEqual([all(open.words), open.words.kind], [["The public quotes come to more than your cap. Eddy Lee's site has no terms sealed for Tally House, so nothing can come off."], "plain"]);
});

test("at every cap, each sentence is true of its sheet", async () => {
  const seen = new Set();
  for (const who of ["tomas", "jp", "mina"]) {
    for (const give of [{}, HALF, ALL]) {
      for (let cap = who === "mina" ? 900 : 2900; cap <= (who === "mina" ? 1700 : 4700); cap += who === "mina" ? 100 : 150) {
        const {receipt, words, said} = await settled(cap, give, who);
        const text = all(words).join("\n");
        const at = `${who} ${cap} ${JSON.stringify(give)}: ${text}`;
        seen.add(words.kind);
        assert.ok(all(words).every((line) => typeof line === "string" && !/undefined|null|NaN|\s{2}/.test(line)), at);
        // halfway is said as about or as rounded: never as the middle itself, and never without the
        // steps on the slip
        for (const line of text.split("\n").filter((one) => /halfway/i.test(one))) {
          assert.match(line, /^About halfway between two private limits\.$|^About halfway to (?:the team's|Mina's) lowest price\.$|Halfway between them, rounded to a discount step, comes to your cap\.$/, at);
        }
        assert.equal(/halfway/i.test(text), /Discounts come in 2\.5% steps\./.test(text), at);
        // a price said to be between the two is not one of them, and is said so whenever it is not
        assert.equal(/between two private limits/.test(text), words.kind === "between" && receipt.total.cents < cap * 100, at);
        const sealed = receipt.members.every((member) => member.sealedTerms === "used");
        assert.equal(/you never saw it/.test(text) && !sealed, false, at);
        assert.doesNotMatch(text, /—/, at);
        if (receipt.outcome !== "deal") {
          assert.doesNotMatch(text, /You pay|% off/, at);
          continue;
        }
        const [total, quotes] = [receipt.total.cents, receipt.publicTotal.cents];
        assert.ok(words.lede.startsWith(`You pay ${receipt.total.display},`), at);
        assert.equal(/your whole cap/.test(words.lede), total === cap * 100 && total < quotes, at);
        // a total that is the cap, by the budget's being shared or by a step that lands on it, is on the
        // sheet that the team gets
        assert.equal(/never saw/.test(letter(words.yours) || ""), Boolean(words.yours) && total !== cap * 100, at);
        const off = /^(\d+(?:\.\d)?)% off/.exec(words.price.detail);
        assert.equal(Boolean(off), receipt.basis === "halfway", at);
        if (off) {
          assert.equal(Number(off[1]), receipt.discount.pct, at);
          assert.ok(said.includes(`${off[1]}% off every public quote`), at);
          assert.equal(words.agreed, `Agreed, ${off[1]}%\u00a0off`, at);
        }
        const less = /which is \$([\d,.]+) under (your cap|the public quotes?)/.exec(words.lede);
        if (less) {
          const from = less[2] === "your cap" ? cap * 100 : quotes;
          assert.equal(Math.round(Number(less[1].replace(/,/g, "")) * 100), from - total, at);
        }
      }
    }
  }
  assert.deepEqual([...seen].sort(), ["above", "apart", "between", "open", "plain", "shared"]);
});

test("a changed term is said as allowed only where the request sent allows it", async () => {
  const {receipt, body} = await settled(3300, ALL);
  assert.equal(receipt.outcome, "deal");
  const changed = ["upfront", "revisions", "portfolio"].filter((id) => receipt.terms[id].changed);
  assert.ok(changed.length > 0 && changed.length < 3, String(changed));
  const allowed = (canGive, terms = receipt.terms) => ["upfront", "revisions", "portfolio"].filter((id) => SettleTerms.allowed(id, terms, canGive));
  // the arbiter changes a term only within what the client can give
  assert.deepEqual(allowed(body.mandate.canGive), changed);
  // from a request that allowed less, or none that the page has, nothing is said to be allowed
  assert.deepEqual([allowed({extraDays: 28, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false}), allowed(undefined), allowed(body.mandate.canGive, {})], [[], [], []]);
  const upfront = {upfront: {changed: true, pct: 50}};
  assert.deepEqual([allowed({upfrontUpToPct: 49}, upfront), allowed({upfrontUpToPct: 50}, upfront), allowed({upfrontUpToPct: 75}, upfront)], [[], ["upfront"], ["upfront"]]);
});

test("a deadline moved later is said as allowed only where the request sent gave that many days", async () => {
  const {receipt, body} = await settled(3750, {extraDays: 28});
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.terms.deadline.changed, true);
  const moved = MemberRules.daysBetween(receipt.terms.deadline.requested.date, receipt.terms.deadline.date);
  assert.ok(moved > 0 && moved <= 28, String(moved));
  const allowed = (canGive, terms = receipt.terms) => SettleTerms.allowed("deadline", terms, canGive);
  assert.equal(allowed(body.mandate.canGive), true);
  assert.deepEqual([allowed({extraDays: moved}), allowed({extraDays: moved - 1}), allowed({extraDays: 0}), allowed({}), allowed(undefined)], [true, false, false, false, false]);
  // a deadline the receipt kept, or one with no date asked for, is never said as allowed
  const kept = {deadline: {...receipt.terms.deadline, changed: false}};
  const unasked = {deadline: {...receipt.terms.deadline, requested: undefined}};
  assert.deepEqual([allowed(body.mandate.canGive, kept), allowed(body.mandate.canGive, unasked)], [false, false]);
});

test("the sheet's deadline row says who allowed it, and only on a sheet that can be relied on", async () => {
  const {receipt} = await settled(3750, {extraDays: 28});
  const sheet = SettleTerms.sheet(receipt);
  // a row's words as a reader meets them: its plain strings and its elements' text, in order
  const said = (node) => (typeof node === "string" ? node : node.textContent + node.children.map(said).join(""));
  const row = (allowed) => {
    const parts = new SettleStep().dealParts(sheet, null, allowed).terms;
    return said(parts.find((part) => part.className === "traded").children[0]);
  };
  const dates = `was ${sheet.deadline.requested}, now ${sheet.deadline.agreed}`;
  // the date moved further than the work needs here, so the row says why (deadline-why.test.mjs)
  assert.equal(row(() => true), `DeadlineYou allowed this: ${dates}. ${SettleTerms.EARLIER}`);
  // render() passes no leave for a sheet whose signature does not check or that answers another request
  assert.equal(row(() => false), `Deadline${dates}`);
});

test("the price is the discount step nearest halfway, whatever the two limits are, so \"about halfway\" is true of it", () => {
  // the arbiter keeps to the steps between the limits, and the nearest to halfway is always one of them:
  // never more than half a step away
  const quotes = [140000, 220000, 54000];
  const sum = quotes.reduce((a, b) => a + b, 0);
  let steps = 0;
  for (let floor = 60; floor <= 100; floor += 0.7) {
    const minimums = quotes.map((quote) => Math.ceil(quote * floor / 100));
    for (let cap = Math.round(sum * 0.6); cap <= sum * 1.05; cap += 7300) {
      const price = splitPrice(quotes, minimums, cap);
      if (!price || price.basis === "budget-shared") {
        continue;
      }
      steps += 1;
      const need = Math.max(0, 1 - cap / sum) * 40;
      const room = Math.min(...quotes.map((quote, i) => (quote - minimums[i]) / quote)) * 40;
      assert.ok(Math.abs(price.steps - (need + room) / 2) <= 0.5 + 1e-9, `${floor} ${cap}: ${price.steps} of ${need} and ${room}`);
    }
  }
  assert.ok(steps > 500, String(steps));
});

test("without the cap of the request sent, or from an older receipt, only the amount paid is said", async () => {
  const {receipt} = await settled(3800, HALF);
  assert.deepEqual(all(PriceWords.of(receipt, {mandate: {}})), ["You pay $3,726.", "$3,726"]);
  const old = structuredClone(receipt);
  delete old.discount;
  assert.deepEqual(all(PriceWords.of(old, {mandate: {budgetCap: {amount: 3800, currency: "USD"}}})), ["You pay $3,726.", "$3,726"]);
});

test("the picture's words: read in order, the sealed sum said as sealed, to the eye and to a screen reader, the seal on the price's slip", async () => {
  const {words} = await settled(3800, HALF);
  const seal = SettleStep.seal();
  const scene = Letters.build(words, seal);
  assert.equal(scene.className, "two-letters is-between");
  assert.deepEqual(scene.children.map((part) => part.className), ["post is-theirs", "price-slip", "post is-yours"]);
  const [theirs, slip] = scene.children;
  // the word on the wax is the one both get; the dollar sign alone is for the eye
  assert.deepEqual(theirs.children.map((part) => part.className), ["post-what", "post-sum", "post-who"]);
  assert.deepEqual(theirs.children[1].children.map((part) => [part.className, part.textContent, part.getAttribute("aria-hidden") || "said"]), [["post-dollar", "$", "true"], ["post-wax", "sealed", "said"]]);
  assert.deepEqual(heard(scene), ["The team's lowest price", "$", "sealed", "you never saw it", "$3,726", "About halfway between two private limits.", "10%\u00a0off the public quotes. Discounts come in 2.5%\u00a0steps.", "Your cap", "$3,800", "the team never saw it"]);
  assert.deepEqual(slip.children.map((part) => part.className).slice(0, 3), ["price-sum", "price-means", "price-detail"]);
  assert.equal(slip.children.at(-1), seal);
  assert.equal(seal.getAttribute("aria-hidden"), "true");
  // the notes shared or with nothing to draw
  const shared = Letters.build((await settled(3700, HALF)).words);
  assert.deepEqual([shared.children[2].className, shared.children[2].children[1].textContent], ["post is-yours", "$3,700"]);
  assert.deepEqual(heard(Letters.build((await settled(6000, ALL, "jp")).words)).slice(1), ["Eddy Lee's site has no terms sealed for Tally House, so the public quotes are the price."]);
  assert.equal(Letters.build((await settled(6000)).words).children[2].className, "post is-yours is-open");
  assert.deepEqual(Letters.build((await settled(2500, ALL)).words).children.map((part) => part.className), ["post is-theirs", "post is-yours"]);
  assert.equal(Letters.build((await settled(2500, ALL, "jp")).words), null);
});

test("the string joins the two letters only where the price was set between them, and its middle is the lowest of it", () => {
  const box = (x, w) => ({x: x, y: 0, w: w, h: 60, text: {x: x, y: 44, w: w, h: 12}});
  const plan = {theirs: box(0, 108), yours: box(240, 108), slip: {x: 115, y: 32, w: 118, h: 40}, stacked: false, kind: "between"};
  const string = Letters.string(plan);
  assert.deepEqual(string, {from: {x: 240, y: 25}, to: {x: 107, y: 25}, knot: {x: 174, y: 33}, nails: []});
  assert.deepEqual([Letters.low(string, 0), Letters.low(string, 1)], [25, 33]);
  // one art pixel at a time, from your letter by the knot to theirs
  const path = Letters.path(string.from, string.knot, string.to);
  assert.deepEqual([path[0], path.at(-1)], [string.from, string.to]);
  for (const [i, point] of path.slice(1).entries()) {
    assert.ok(Math.abs(point.x - path[i].x) <= 1 && Math.abs(point.y - path[i].y) <= 1, `a gap at ${i}`);
  }
  // the cap is the price: from your letter to a nail, clear of theirs
  const shared = Letters.string({...plan, kind: "shared"});
  assert.deepEqual([shared.from, shared.nails], [string.from, [shared.to]]);
  assert.ok(shared.to.x > plan.theirs.x + plan.theirs.w && shared.to.x < plan.slip.x);
  // over a slip under them it comes through the middle of each letter's foot
  const under = {theirs: box(0, 96), yours: box(106, 96), slip: {x: 8, y: 76, w: 186, h: 60}, stacked: true, kind: "between"};
  assert.deepEqual(Letters.string(under), {from: {x: 154, y: 57}, to: {x: 48, y: 57}, knot: {x: 101, y: 77}, nails: []});
  const nail = Letters.string({...under, kind: "shared"}).to;
  assert.ok(nail.y > under.theirs.y + under.theirs.h && nail.y < under.slip.y, "the nail is between the letter's foot and the slip");
  assert.equal(Letters.string({...plan, kind: "apart", slip: null}).knot, null, "no price: two loose ends");
  assert.equal(Letters.string({...plan, kind: "none", theirs: null, yours: null}).nails.length, 2);
});

test("a sheet that does not check, or answers another request, gets none of the sentences and no picture", () => {
  const step = read("../js/settle-step.js");
  assert.ok(step.includes("const words = trusted ? PriceWords.of(receipt, this.answer.body) : null;"));
  assert.ok(step.includes("const settled = sheet.outcome === \"deal\" && trusted;"));
  assert.ok(step.includes("const letters = words ? Letters.build(words, settled ? SettleStep.seal() : null) : null;"));
});
