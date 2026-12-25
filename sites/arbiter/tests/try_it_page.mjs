// The first screen's section on the stand-in page, for the tests of js/landing.js: the real page's
// ids, the real server's code in memory, and the two pictures (js/counting-board.js and
// js/price-line.js) replaced by ones that only note what they were told.
import assert from "node:assert/strict";
import { FakeArbiter } from "./site_harness.mjs";

/**
 * Sets the section up.
 */
export class TryItPage {
  /**
   * Give the stand-in page the parts that the pictures look for by class, and let its elements take
   * custom properties.
   */
  static furnish() {
    globalThis.window = {matchMedia: () => ({matches: true}), addEventListener: () => {}, innerHeight: 900};
    const board = document.getElementById("board");
    for (const id of ["counter-need", "counter-price", "wax-mark", "tally-cut", "board-steps", "key-need-value", "key-price-value"]) {
      board.provide(`#${id}`, [document.getElementById(id)]);
    }
    board.getBoundingClientRect = () => ({top: 300, bottom: 800, height: 500});
    const between = document.getElementById("board-between");
    for (const name of [".two-letters", ".price-slip", ".lede"]) {
      between.provide(name, [document.createElement("div")]);
    }
    for (const id of ["letter-budget", "letter-whose", "letter-seen", "budget-slide"]) {
      document.getElementById(id).style = {setProperty: () => {}};
    }
    document.getElementById("budget-slide").hidden = true;
    // an earlier section's handlers are not this one's
    for (const id of ["try-go", "try-form", "budget-slide"]) {
      document.getElementById(id).handlers = {};
    }
    const result = document.getElementById("try-result");
    result.children = [];
    result.provide(".chirograph", []);
  }

  /**
   * The section with its prices read and its handlers set.
   *
   * :param TryIt: From js/landing.js.
   * :param show: What the board does with a settlement, or nothing to show it at once.
   * :return: {tryIt, told, deals, idle}: the section; what the pictures were told, in order; a function
   *   that gives the bodies of the settlements asked for; and one that waits until none is running.
   */
  static async open(TryIt, show = async () => {}) {
    TryItPage.furnish();
    const arbiter = await FakeArbiter.create();
    globalThis.fetch = arbiter.fetch;
    const tryIt = new TryIt();
    const told = [];
    tryIt.board = {
      reset: (need) => told.push(["reset", need]),
      refit: () => {},
      ask: async (need) => told.push(["ask", need]),
      show: (result) => {
        told.push(["show", result]);
        return show(result);
      },
    };
    tryIt.line = {
      start: () => {},
      rest: () => told.push(["rest"]),
      say: (state) => told.push(["say", state]),
      show: async (kind, words) => told.push(["hang", kind, words]),
    };
    await tryIt.start();
    assert.equal(await tryIt.ready, true);
    told.splice(0);
    return {
      tryIt: tryIt,
      told: told,
      deals: () => arbiter.requests.filter((request) => request.url.endsWith("/deal")),
      idle: () => TryItPage.until(() => !tryIt.busy),
    };
  }

  /**
   * Wait until a check holds.
   *
   * :param check: A function that returns true when done.
   */
  static async until(check) {
    for (let turn = 0; !check(); turn += 1) {
      assert.ok(turn < 1000, "Timed out.");
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  }
}
