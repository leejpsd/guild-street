// Tally House's first screen (12/25): what it says before "Try it", the scale it settles on, the
// sentence that explains a price, and the budget set on the table by dragging its counter: Tally
// House is asked once, when the counter is let go, and never while it moves or by the arrow keys.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { config, PAGE_HTML, ROOT, SITE, TermSheet } from "./site_harness.mjs";
import { TryItPage } from "./try_it_page.mjs";

const { CountingBoard } = await import("../js/counting-board.js");
const { TryIt } = await import("../js/landing.js");
const { Letters } = await import("../js/letters.js");
const { PriceLine } = await import("../js/price-line.js");

/**
 * The first screen's words, scale and slider.
 */
class CountingTableTest {
  /**
   * Take the stand-in arbiter's answers as signed by the pinned key: its keys are made in memory, so
   * this page's own check refuses them (testUnsigned()).
   *
   * :param run: The test to run meanwhile.
   */
  static async signed(run) {
    const check = TermSheet.check;
    TermSheet.check = async (...args) => Object.assign(await check(...args), {ok: true});
    try {
      await run();
    } finally {
      TermSheet.check = check;
    }
  }

  /**
   * The words of a part of the page's HTML, without its tags.
   *
   * :param html: The HTML.
   * :return: The words, one space apart.
   */
  static words(html) {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  /**
   * What is on the table before anything is pressed: the letter has the example's own budget, in the
   * sellers' currency; the scale says what it measures; and it is short enough to read at a glance.
   */
  static testRest() {
    const table = PAGE_HTML.slice(PAGE_HTML.indexOf('<div id="board"'), PAGE_HTML.indexOf('<p id="slide-hint"'));
    assert.equal(/id="letter-budget"[^>]*>([^<]*)</.exec(table)[1], TryIt.money(Number(config.EXAMPLE_PRESET.budget), "EUR"));
    assert.equal(/id="scale-of"[^>]*>([^<]*)</.exec(table)[1], "Discount off the public price");
    assert.match(table, /<ol id="board-steps"[^>]* aria-labelledby="scale-of">/);
    // what waits (hidden, or said only once a price is there) is not read at rest
    const seen = table.replace(/<noscript>[\s\S]*?<\/noscript>/g, "").replace(/<p class="tag[^"]*"[^>]* hidden>[\s\S]*?<\/p>/g, "").replace(/<p [^>]*class="post-who"[^>]*>[^<]*<\/p>/g, "");
    const words = CountingTableTest.words(seen).split(" ").filter((word) => /[a-z0-9]/i.test(word));
    assert.ok(words.length <= 28, `${words.length} words before the press: ${words.join(" ")}`);
    assert.match(table, /<input id="budget-slide"[^>]* type="range" aria-label="The budget"[^>]* hidden>/);
  }

  /**
   * The assistant is on the page, whole and under the settlement, folded until it is wanted.
   */
  static testAssistantIsFolded() {
    const section = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="assistant"'));
    assert.ok(PAGE_HTML.indexOf('<section id="assistant"') > PAGE_HTML.indexOf('id="try-form"'));
    assert.match(section, /<details id="assistant-fold">\s*<summary><h2 id="assistant-heading">/);
    const fold = section.slice(section.indexOf("<details"), section.indexOf("</details>"));
    for (const part of ['id="assistant-status"', 'id="agent-app"', 'data-ns-slot="chat"', 'data-ns-slot="settings"', 'data-ns-slot="header"', 'data-ns-slot="agents"']) {
      assert.ok(fold.includes(part), part);
    }
  }

  /**
   * The scale: 25% at the sellers' end and 0% at the buyer's, whole art pixels, inside the window on
   * the narrowest phone and the widest desk.
   */
  static testScale() {
    for (const [room, wide] of [[160, false], [180, false], [195, false], [256, false], [320, false], [390, false], [512, true], [640, true], [683, true], [720, true], [1280, true]]) {
      const {width, cell, side} = CountingBoard.fit(room, wide);
      assert.ok([width, cell, side].every(Number.isInteger), `${room}`);
      assert.equal(cell % 2, 0);
      assert.equal(side * 2 + cell * CountingBoard.COLUMNS + CountingBoard.FRAME, width);
      assert.ok(width <= room, `${width} in ${room}`);
      const [deep, none] = [25, 0].map((pct) => CountingBoard.position(pct, 2.5, cell));
      assert.ok(deep >= -1 && deep < none && none + CountingBoard.COUNTER <= cell * CountingBoard.COLUMNS + 1);
      // a budget past the scale lies at its end
      assert.equal(CountingBoard.position(60, 2.5, cell), CountingBoard.position(25, 2.5, cell));
    }
    // the wax is laid on what a deal tells of the sellers' most: from the price on, never past the need
    assert.deepEqual(CountingBoard.sealedBand(15.7, 15.7, 2.5, true), {from: 15.7, to: 17.5});
    const plan = CountingBoard.plan({needPct: 4.5, pricePct: 10, stepPct: 2.5, shared: false}, 60);
    assert.ok(plan.wax.x + plan.wax.w <= Math.round(CountingBoard.centre(10, 2.5, 60)));
    assert.equal(CountingBoard.plan({needPct: 20, pricePct: null, stepPct: 2.5, shared: false}, 60).wax, null);
    // a piece ends where it belongs, in whole art pixels all the way
    const way = CountingBoard.way({x: 0, y: -30}, {x: 101, y: 2}, 460, 6);
    assert.deepEqual(way[way.length - 1], {x: 101, y: 2});
    assert.ok(way.every(({x, y}) => Number.isInteger(x) && Number.isInteger(y)));
  }

  /**
   * One short sentence or two for each way a settlement can end, with the figures of the signed
   * receipt and nothing more.
   */
  static testExplains() {
    const example = {budgetCap: {amount: 305}};
    const own = {budgetCap: {amount: 300}};
    const deal = (pct) => ({outcome: "deal", total: {display: "€302.60"}, publicTotal: {display: "€356"}, discount: {pct: pct, stepPct: 2.5}});
    const say = (...args) => {
      const read = (node) => (typeof node === "string" ? node : (node.children.length ? node.children.map(read).join("") : node.textContent));
      return read(TryIt.explain(...args));
    };
    const good = {ok: true};
    assert.equal(say(deal(15), example, 14.33, good), "Total €302.60. The budget needs 14.3% off. Halfway from there to the sellers' sealed limit, the nearest 2.5% step is 15%.");
    assert.equal(say(deal(null), own, 15.73, good), "Total €302.60. Your budget needs 15.7% off. No 2.5% step fits before the sellers' sealed limit, so the price is the whole budget.");
    assert.equal(say(deal(7.5), {budgetCap: {amount: 400}}, 0, good), "Total €302.60. Your budget covers the public price. Halfway from 0% to the sellers' sealed limit, the nearest 2.5% step is 7.5%.");
    assert.equal(say(deal(0), {budgetCap: {amount: 400}}, 0, good), "Total €302.60. Your budget covers the public price. Halfway from 0% to the sellers' sealed limit, the nearest 2.5% step is 0%, the public price.");
    assert.equal(say({outcome: "no-deal"}, own, 19.94, good), "No deal. Your budget needs 19.9% off. No price fits that and every seller's sealed limit.");
    // an answer that does not check gets no figures at all
    assert.equal(say(deal(15), own, 14.33, {ok: false}), "This answer's signature does not check. Do not rely on it.");
    assert.deepEqual(TryIt.slipWords(deal(15)), {sum: "€302.60", off: "15% off the public €356", signed: "Signed. This browser checked the signature."});
    assert.equal(TryIt.slipWords(deal(null)).off, "instead of the public €356");
  }

  /**
   * "Try it", then the counter dragged: nothing is asked while it moves, one settlement when it is let
   * go, and what is sent is the budget it was let go on.
   */
  static async testDrag() {
    const {tryIt, told, deals, idle} = await TryItPage.open(TryIt);
    assert.equal(tryIt.slide.hidden, true);
    await tryIt.tryExample();
    assert.equal(deals().length, 1);
    assert.deepEqual(told.map(([what]) => what), ["rest", "ask", "say", "show", "hang"]);
    assert.equal(tryIt.slide.hidden, false);
    assert.deepEqual([tryIt.slide.min, tryIt.slide.max, tryIt.slide.step], ["267", "356", "1"]);
    told.splice(0);
    tryIt.slide.dispatch("pointerdown");
    for (const euros of [304, 303, 302, 301, 300]) {
      tryIt.slide.value = String(euros);
      tryIt.slide.dispatch("input");
    }
    assert.equal(deals().length, 1, "A settlement was asked for while the counter moved.");
    assert.equal(tryIt.form.cap.value, "300");
    assert.equal(tryIt.letter.budget.textContent, "€300");
    assert.equal(tryIt.letter.whose.textContent, "Your budget");
    assert.equal(tryIt.letter.unseen.textContent, "you never saw it");
    assert.match(tryIt.slide.getAttribute("aria-valuetext"), /^€300, needs 15\.7% off$/);
    assert.equal(told.filter(([what]) => what === "show").length, 0);
    tryIt.slide.dispatch("change");
    await idle();
    assert.equal(deals().length, 2);
    assert.equal(JSON.parse(deals()[1].body).mandate.budgetCap.amount, 300);
    assert.equal(told.find(([what]) => what === "hang")[1], "shared");
    assert.equal(tryIt.letter.seen.textContent, "it is the price now");
    // a budget no seller can meet: no price, and the letter no longer says it is one
    tryIt.slide.dispatch("pointerdown");
    tryIt.slide.value = "270";
    tryIt.slide.dispatch("input");
    told.splice(0);
    tryIt.slide.dispatch("change");
    await idle();
    assert.deepEqual(told.at(-1), ["hang", "apart", null]);
    assert.equal(tryIt.letter.seen.textContent, "the sellers never saw it");
  }

  /**
   * An answer whose signature does not check puts no price on the table.
   */
  static async testUnsigned() {
    const {tryIt, told} = await TryItPage.open(TryIt);
    tryIt.form.cap.value = "300";
    await tryIt.tryExample();
    const shown = told.find(([what]) => what === "show")[1];
    assert.deepEqual([shown.pricePct, shown.shared], [null, false]);
    assert.deepEqual(told.at(-1), ["hang", "apart", null]);
  }

  /**
   * With the keyboard each arrow says "change": it only sets the budget. Enter settles. A press on the
   * counter that moved nothing does not make the next arrow settle.
   */
  static async testArrows() {
    const {tryIt, deals, idle} = await TryItPage.open(TryIt);
    await tryIt.tryExample();
    tryIt.slide.dispatch("pointerdown");
    for (const euros of [304, 303]) {
      tryIt.slide.dispatch("keydown", {key: "ArrowLeft"});
      tryIt.slide.value = String(euros);
      tryIt.slide.dispatch("input");
      tryIt.slide.dispatch("change");
    }
    await idle();
    assert.equal(deals().length, 1);
    tryIt.slide.dispatch("keydown", {key: "Enter"});
    await idle();
    assert.equal(deals().length, 2);
    assert.equal(JSON.parse(deals()[1].body).mandate.budgetCap.amount, 303);
  }

  /**
   * What is in the form is what is on the table, both ways; with no amount in it the table keeps the
   * last one, and nothing is sent.
   */
  static async testForm() {
    const {tryIt, told, deals, idle} = await TryItPage.open(TryIt);
    await tryIt.tryExample();
    tryIt.form.cap.value = "330.50";
    tryIt.formElement.dispatch("input");
    assert.equal(tryIt.letter.budget.textContent, "€330.50");
    assert.equal(tryIt.slide.value, "330.5");
    told.splice(0);
    tryIt.form.cap.value = "abc";
    tryIt.formElement.dispatch("input");
    assert.equal(tryIt.letter.budget.textContent, "€330.50");
    assert.ok(Math.abs(told.find(([what]) => what === "reset")[1] - ((356 - 330.5) / 356) * 100) < 1e-9);
    await tryIt.settle({preventDefault: () => {}});
    await idle();
    assert.equal(deals().length, 1);
  }

  /**
   * The letters and the coil are the street's own: one file and one picture, copied by the build, with
   * only the two lines changed that name the desk.
   */
  static async testStreetsOwnLetters() {
    const desk = await readFile(new URL("sites/desk/js/letters.js", ROOT), "utf8").catch(() => null);
    if (desk === null) {
      return;   // a downloaded copy of this site alone
    }
    const lines = (await readFile(new URL("js/letters.js", SITE), "utf8")).split("\n");
    const street = new Set(desk.split("\n"));
    const own = lines.filter((line) => !street.has(line) && !line.startsWith("//"));
    assert.equal(own.length, 2, own.join("\n"));
    assert.ok((await readFile(new URL("art/coil.png", SITE))).equals(await readFile(new URL("sites/desk/assets/qb/deal/coil.png", ROOT))));
  }

  /**
   * On this dark cloth the nail that holds the string of a whole budget is iron; nothing else is
   * drawn in other colours than the street's.
   */
  static testNail() {
    assert.equal(PriceLine.tones(Letters.NAIL, Letters.C.wax), PriceLine.IRON);
    assert.equal(PriceLine.tones(Letters.KNOT, Letters.C.twine), Letters.C.twine);
  }
}

test("before the press: the example's budget, what the scale measures, and few words", CountingTableTest.testRest);
test("the assistant is on the page, under the settlement and folded", CountingTableTest.testAssistantIsFolded);
test("the scale fits every window in whole art pixels, 25% at the sellers' end", CountingTableTest.testScale);
test("each way a settlement ends is explained from the receipt's own figures", CountingTableTest.testExplains);
test("dragging the counter asks for nothing until it is let go, then once", () => CountingTableTest.signed(CountingTableTest.testDrag));
test("an answer whose signature does not check puts no price on the table", CountingTableTest.testUnsigned);
test("the arrow keys set the budget and never ask; Enter does", CountingTableTest.testArrows);
test("the form and the table show one budget", CountingTableTest.testForm);
test("the letters and the string are the street's own", CountingTableTest.testStreetsOwnLetters);
test("the nail is iron on the dark cloth, and the rest keeps the street's colours", CountingTableTest.testNail);
