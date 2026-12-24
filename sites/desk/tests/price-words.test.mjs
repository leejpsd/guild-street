// What the agreement says about its price (js/price-words.js) and the picture it says it round
// (js/letters.js), on sheets the arbiter's own code settled from the sample members' terms. What
// these check: every outcome has its own sentences, each true of its sheet; "halfway" never stands
// without its rounding; the team's lowest price is called hidden only when it was sealed, and the cap
// unseen only where the sheet does not show it; no sentence and no picture on a sheet that does not
// check. How it looks at each width is measured in the browser (design/quest-board/p11-letters/tools).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SettleStep, SettleTerms } from "./site_harness.mjs";
import { settle } from "../../../services/arbiter/src/settle.js";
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

/** A letter's words on one line, its sum first: a hidden one is "[hidden]". */
const letter = (one) => one && [one.sum === null ? "[hidden]" : one.sum, one.what, one.who].filter(Boolean).join(" | ");

/** The words of an element, in the order they are read. */
const heard = (node) => [node.children.length ? "" : node.textContent, ...node.children.flatMap(heard)].filter(Boolean);

/** Every sentence of a sheet's price, in the order it is read. */
const all = (words) => [words.lede, words.says, letter(words.theirs), words.price && words.price.sum, words.price && words.price.rule, letter(words.yours), words.range].filter(Boolean);

test("between your cap and the team's lowest price: what you pay, what each side got, and halfway in one breath with its discount", async () => {
  const {receipt, words} = await settled(3800, HALF);
  assert.equal(receipt.basis, "halfway");
  assert.equal(words.kind, "between");
  assert.deepEqual(all(words), [
    "You pay $3,726, which is $74 under your cap. The team gets no less than its lowest price.",
    "Only Tally House read both letters. It set the price between them.",
    "[hidden] | The team's lowest price | you never saw it",
    "$3,726",
    "Halfway, to the nearest 2.5% step, is 10% off the public quotes.",
    "$3,800 | Your cap | the team never saw it",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.strung, words.agreed], [true, "Agreed, 10%\u00a0off"]);
});

test("a cap above the public quotes: between the quotes and the lowest price, the quotes an open sheet", async () => {
  const {receipt, words} = await settled(6000);
  assert.equal(receipt.basis, "halfway");
  assert.equal(words.kind, "above");
  const [quotes, total, off] = [receipt.publicTotal.display, receipt.total.display, receipt.discount.pct];
  assert.deepEqual(all(words), [
    `You pay ${total}, which is $${((receipt.publicTotal.cents - receipt.total.cents) / 100).toLocaleString("en-US", {minimumFractionDigits: (receipt.publicTotal.cents - receipt.total.cents) % 100 ? 2 : 0})} under the public quotes. The team gets no less than its lowest price.`,
    "Your cap covers the public quotes. Tally House set the price between them and the team's lowest price.",
    "[hidden] | The team's lowest price | you never saw it",
    total,
    `Halfway, to the nearest 2.5% step, is ${off}% off the public quotes.`,
    `${quotes} | Public quotes | your cap is higher, and the team never saw it`,
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.theirs.letter, words.yours.letter], [true, false]);
});

test("halfway rounds to nothing off: the public quotes, said as halfway and rounded", async () => {
  // no team of the samples does this: a sheet of theirs, its price put back as the arbiter would
  const {receipt, body} = await settled(6000);
  Object.assign(receipt, {basis: "public-quotes", total: receipt.publicTotal, discount: {...receipt.discount, pct: 0, text: "At the public quotes: halfway between the discount the budget needed and the most the team's own terms allow rounds to no discount, in steps of 2.5%."}});
  const words = PriceWords.of(receipt, body);
  assert.equal(words.kind, "none");
  assert.deepEqual(all(words), [
    "You pay $4,140, the public quotes with nothing off. The team never saw your cap.",
    "$4,140",
    "Halfway from the public quotes to the team's lowest price, to the nearest 2.5% step, is nothing off.",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.theirs, words.yours, words.strung, words.agreed], [null, null, false, "Agreed"]);
});

test("the budget shared: the sheet shows the cap, so nothing says the team did not see it", async () => {
  const {receipt, words} = await settled(3700, HALF);
  assert.equal(receipt.basis, "budget-shared");
  assert.equal(words.kind, "shared");
  assert.deepEqual(all(words), [
    "You pay $3,700, your whole cap. The team gets no less than its lowest price.",
    "No 2.5% step off the public quotes fell between the two letters, so your cap is the price.",
    "[hidden] | The team's lowest price | you never saw it",
    "$3,700",
    "Your cap, split in proportion to the public quotes.",
    "Your cap | this sheet shows it",
    "The price tells you a range for the team's lowest price, never the number itself.",
  ]);
  assert.deepEqual([words.strung, words.agreed, words.yours.sum], [false, "Agreed", ""]);
});

test("a member who accepts nothing below the public quote: his own page says so, so nothing is hidden", async () => {
  const {receipt, words} = await settled(6000, ALL, "jp");
  assert.equal(receipt.members.some((member) => member.sealedTerms !== "used"), true);
  assert.equal(words.kind, "open");
  assert.deepEqual(all(words), [
    `You pay ${receipt.total.display}, the public quotes with nothing off. The team never saw your cap.`,
    receipt.total.display,
    "Eddy accepts nothing below the public quote, so nothing came off.",
  ]);
  assert.deepEqual([words.theirs, words.yours, words.range], [null, null, ""]);
});

test("one member: her name in the team's place, one public quote", async () => {
  const {words} = await settled(1300, {}, "mina");
  const text = all(words).join("\n");
  assert.equal(words.kind, "between");
  assert.match(words.lede, /^You pay \$[\d,.]+, which is \$[\d,.]+ under your cap and no less than Mina's lowest price\.$/);
  assert.equal(letter(words.theirs), "[hidden] | Mina's lowest price | you never saw it");
  assert.match(letter(words.yours), /^\$1,300 \| Your cap \| Mina never saw it$/);
  assert.match(words.price.rule, /% off the public quote\.$/);
  assert.doesNotMatch(text, /team|quotes/);
});

test("no deal: the two letters apart, only when a larger budget is one of the changes that might help", async () => {
  const {receipt, words} = await settled(2500, ALL);
  assert.equal(receipt.outcome, "no-deal");
  assert.ok(receipt.hints.some((hint) => hint.id === "larger-budget"));
  assert.deepEqual(all(words), [
    "Tally House found no price that fits both limits.",
    "[hidden] | The team's lowest price | you never saw it",
    "$2,500 | Your cap | the team never saw it",
    "This answer tells you that the team's lowest price on these terms is above your cap, never by how much.",
  ]);
  assert.deepEqual([words.kind, words.price, words.strung], ["apart", null, false]);
  // the dates were in the way: nothing is said of the price
  const dates = PriceWords.of({...receipt, hints: [{id: "later-deadline", text: "A later deadline might make a deal possible."}]}, {mandate: {budgetCap: {amount: 9000, currency: "USD"}}});
  assert.deepEqual([all(dates), dates.kind], [["Not on these terms."], "plain"]);
  // someone's lowest price is their public quote: nothing hidden to draw
  const open = await settled(2500, ALL, "jp");
  assert.deepEqual([all(open.words), open.words.kind], [["Tally House found no price that fits both limits."], "plain"]);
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
        // halfway is said with its rounding, or not at all
        for (const line of text.split("\n").filter((one) => /halfway/i.test(one))) {
          assert.match(line, /to the nearest 2\.5% step, is (?:\d+(?:\.\d)?% off the public quotes?|nothing off)\.$/, at);
        }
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
        // the total is the cap only by the budget's being shared, or by a step that lands on it
        assert.equal(/never saw/.test(letter(words.yours) || "") && receipt.basis === "budget-shared", false, at);
        const off = / (\d+(?:\.\d)?)% off/.exec(words.price.rule);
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

test("without the cap of the request sent, or from an older receipt, only the amount paid is said", async () => {
  const {receipt} = await settled(3800, HALF);
  assert.deepEqual(all(PriceWords.of(receipt, {mandate: {}})), ["You pay $3,726.", "$3,726"]);
  const old = structuredClone(receipt);
  delete old.discount;
  assert.deepEqual(all(PriceWords.of(old, {mandate: {budgetCap: {amount: 3800, currency: "USD"}}})), ["You pay $3,726.", "$3,726"]);
});

test("the picture's words: read in order, the hidden sum said as hidden, the seal on the price's slip", async () => {
  const {words} = await settled(3800, HALF);
  const seal = SettleStep.seal();
  const scene = Letters.build(words, seal);
  assert.equal(scene.className, "two-letters is-between");
  assert.deepEqual(scene.children.map((part) => part.className), ["post is-theirs", "price-slip", "post is-yours"]);
  const [theirs, slip] = scene.children;
  // the dollar sign and the wax are for the eye; a screen reader hears "Hidden"
  assert.deepEqual(theirs.children[0].children.map((part) => [part.className, part.getAttribute("aria-hidden") || "said"]), [["post-dollar", "true"], ["post-wax", "true"], ["post-hidden", "said"]]);
  assert.deepEqual(heard(scene), ["$", "Hidden", "The team's lowest price", "you never saw it", "$3,726", "Halfway, to the nearest 2.5%\u00a0step, is 10%\u00a0off the public quotes.", "$3,800", "Your cap", "the team never saw it"]);
  assert.equal(slip.children.at(-1), seal);
  assert.equal(seal.getAttribute("aria-hidden"), "true");
  // the notes shared or with nothing to draw
  const shared = Letters.build((await settled(3700, HALF)).words);
  assert.equal(shared.children[2].className, "post is-yours is-empty");
  assert.equal(shared.children[2].children[0].getAttribute("aria-hidden"), "true");
  assert.equal(Letters.build((await settled(6000)).words).children[2].className, "post is-yours is-open");
  assert.deepEqual(Letters.build((await settled(2500, ALL)).words).children.map((part) => part.className), ["post is-theirs", "post is-yours"]);
  assert.equal(Letters.build((await settled(2500, ALL, "jp")).words), null);
});

test("the string is joined only where a price hangs from two limits, and its middle is the lowest of it", () => {
  const box = (x, w) => ({x: x, y: 0, w: w, h: 60, text: {x: x, y: 44, w: w, h: 12}});
  const plan = {theirs: box(0, 108), yours: box(240, 108), slip: {x: 115, y: 32, w: 118, h: 40}, stacked: false, kind: "between"};
  const string = Letters.string(plan);
  assert.deepEqual(string, {from: {x: 240, y: 25}, to: {x: 107, y: 25}, knot: {x: 174, y: 33}});
  assert.deepEqual([Letters.low(string, 0), Letters.low(string, 1)], [25, 33]);
  // one art pixel at a time, from your letter by the knot to theirs
  const path = Letters.path(string.from, string.knot, string.to);
  assert.deepEqual([path[0], path.at(-1)], [string.from, string.to]);
  for (const [i, point] of path.slice(1).entries()) {
    assert.ok(Math.abs(point.x - path[i].x) <= 1 && Math.abs(point.y - path[i].y) <= 1, `a gap at ${i}`);
  }
  assert.equal(Letters.string({...plan, kind: "shared"}), null, "the cap is the price: nothing between two limits");
  assert.equal(Letters.string({...plan, kind: "apart", slip: null}).knot, null, "no price: two loose ends");
  assert.equal(Letters.string({...plan, kind: "none", theirs: null, yours: null}).nailed, true);
});

test("a sheet that does not check, or answers another request, gets none of the sentences and no picture", () => {
  const step = read("../js/settle-step.js");
  assert.ok(step.includes("const words = trusted ? PriceWords.of(receipt, this.answer.body) : null;"));
  assert.ok(step.includes("const settled = sheet.outcome === \"deal\" && trusted;"));
  assert.ok(step.includes("const letters = words ? Letters.build(words, settled ? SettleStep.seal() : null) : null;"));
});
