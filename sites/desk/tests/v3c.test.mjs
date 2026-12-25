// Checks the sticky recorded-run banner on desktop (v3c, user decision 12/15, docs/11 4-3 item 6):
// - skin.css: from 760px the folded banner sticks to the window's top, opaque and above the
//   board, with scroll-padding for it; under 760px it does not (the phone keeps its bar at the foot);
// - the scrolls that put the step tabs, Settle and what is sent in view leave room for it, so the
//   tabs, the Settle heading and the button never end under it, and Settle still fits on 900,
//   768 and 720 px high windows, as in v3b.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App } from "./site_harness.mjs";

const { RecordedRun } = await import("../js/recorded-run.js");

const SKIN = readFileSync(new URL("../skin.css", import.meta.url), "utf8");
const BANNER = 97;

/**
 * A window with a long page whose banner sticks (or not): every element has a place on the
 * page; a sticking banner stays at the top once the page has scrolled to it.
 *
 * :param height: The window's height.
 * :param places: {id: [top, bottom]} on the page.
 * :param sticky: True when #replay computes to position: sticky.
 * :return: {window, scrolls, restore}.
 */
function layout(height, places, sticky) {
  const before = globalThis.window;
  const scrolls = [];
  const world = {
    innerHeight: height,
    scrollY: 0,
    scrollTo: (options) => {
      scrolls.push(options);
      world.scrollY = options.top;
    },
    getComputedStyle: (node) => ({position: sticky && node === document.querySelector("#replay") ? "sticky" : "static"}),
  };
  globalThis.window = world;
  const nodes = [];
  for (const [id, [top, bottom]] of Object.entries(places)) {
    const node = document.querySelector(`#${id}`);
    node.getBoundingClientRect = () => {
      const natural = top - world.scrollY;
      const at = sticky && id === "replay" ? Math.max(0, natural) : natural;
      return {top: at, bottom: at + (bottom - top), height: bottom - top};
    };
    nodes.push(node);
  }
  return {
    window: world,
    scrolls: scrolls,
    restore: () => {
      for (const node of nodes) {
        delete node.getBoundingClientRect;
      }
      globalThis.window = before;
    },
  };
}

function atStep(step, run) {
  const own = Object.getOwnPropertyDescriptor(App.page, "currentStep");
  App.page.currentStep = () => step;
  try {
    run();
  } finally {
    if (own) {
      Object.defineProperty(App.page, "currentStep", own);
    } else {
      delete App.page.currentStep;
    }
  }
}

function testStickyRule() {
  const start = SKIN.indexOf("/* v3c: on desktop widths the folded banner sticks");
  assert.ok(start > 0, "skin.css has no v3c sticky block.");
  const block = SKIN.slice(start, SKIN.indexOf("\n}\n", SKIN.indexOf("@media (min-width: 760px)", start)) + 3);
  assert.match(block, /@media \(min-width: 760px\) \{/);
  assert.match(block, /\.replay\.is-folded \{\s*position: sticky; top: 0; z-index: 15;/);
  assert.match(block, /html:has\(#replay\.is-folded:not\(\[hidden\]\)\) \{ scroll-padding-top: var\(--replay-band, 97px\); \}/);
  assert.match(block, /#settle-heading[^{]*\{ scroll-margin-top: 4px; \}/);
  // What stands in the band is in view already: reaching it by keyboard moves no page (p50).
  assert.match(block, /\.replay\.is-folded :is\(a, button, summary\) \{ scroll-margin: calc\(-1 \* var\(--replay-band, 97px\) - 8px\) 0 calc\(var\(--replay-band, 97px\) \+ 8px\); \}/);
  // Nothing sticky under 760px: the phone's bar at the foot stays, and its z-index is above.
  assert.doesNotMatch(SKIN, /@media \(max-width: 759px\)[^@]*\.replay[^{]*\{[^}]*position: sticky/);
  assert.match(SKIN, /@media \(max-width: 759px\) \{\s*#replay \.replay-actions \{\s*position: fixed;[^}]*z-index: 20;/);
  // The banner is opaque (paper), so what scrolls under it does not show through.
  assert.match(SKIN, /\.replay \{[^}]*background: var\(--gs-paper\);/);
  // The unfolded banner and the live path are never sticky.
  assert.doesNotMatch(SKIN, /\n\.replay \{[^}]*position: sticky/);
}

function testInsetIsTheBannerOnlyWhileItSticks() {
  const places = {replay: [0, BANNER]};
  const banner = document.querySelector("#replay");
  banner.hidden = false;
  try {
    let view = layout(900, places, true);
    assert.equal(App.stickyInset(), BANNER);
    view.restore();
    view = layout(900, places, false);
    assert.equal(App.stickyInset(), 0, "A banner that scrolls away (a phone) covers nothing.");
    view.restore();
    banner.hidden = true;
    view = layout(900, places, true);
    assert.equal(App.stickyInset(), 0, "A hidden banner (the live path) covers nothing.");
    view.restore();
    assert.equal(App.stickyInset(), 0, "Without a window: nothing.");
  } finally {
    banner.hidden = true;
  }
}

function testSettleBelowTheStickyBanner() {
  // 1440x900 / 1366x768 / 1280x720 in a recorded run, as measured in a browser
  // (qa/dev-limit-sticky/sticky.mjs): the banner at 193-290 on the page, the tabs at 388, the
  // Settle heading at 468-498, the button at 1075-1123.
  const places = {replay: [193, 193 + BANNER], "board-steps": [388, 448], "settle-heading": [468, 498], "settle-button": [1075, 1123]};
  const banner = document.querySelector("#replay");
  banner.hidden = false;
  App.page.replay = {recordedOn: "2026-12-10", model: "m", deadline: "2027-01-07", deadlineDays: 28, log: []};
  try {
    for (const height of [900, 768, 720]) {
      for (const start of [0, 130, 700, 2000]) {
        const view = layout(height, places, true);
        try {
          view.window.scrollY = start;
          atStep("settle", () => App.page.showSettle());
          const heading = document.querySelector("#settle-heading").getBoundingClientRect();
          const button = document.querySelector("#settle-button").getBoundingClientRect();
          // The button is in the window on all three. The heading is below the banner on a window
          // that has the room (900, 768); on 720 px it may go behind the banner (its lower edge
          // 8 px past), which is the price of keeping the button; 655 px apart, 623 below the banner.
          assert.ok(button.bottom <= height, `${height}px, from ${start}: the Settle button is under the window's foot (${button.bottom}).`);
          assert.ok(heading.bottom >= BANNER - App.TABS_GAP - 1, `${height}px, from ${start}: the Settle heading is far behind the banner (${heading.bottom}).`);
          if (height >= 768) {
            assert.ok(heading.top >= BANNER, `${height}px, from ${start}: the Settle heading is under the banner (${heading.top}).`);
          }
          // the band's lower edge never crosses the step tabs: they are all in view, or all under it
          const tabs = document.querySelector("#board-steps").getBoundingClientRect();
          assert.ok(tabs.top >= BANNER || tabs.bottom <= BANNER, `${height}px, from ${start}: the step tabs are cut by the banner (${tabs.top} to ${tabs.bottom}).`);
          assert.ok(view.scrolls.every((scroll) => scroll.behavior === "instant"), "The page must scroll at once.");
        } finally {
          view.restore();
        }
      }
    }
    // Back to the tabs after a step: when they have scrolled under the banner, the page goes
    // back to just below it; nothing when they are in view.
    let view = layout(900, places, true);
    try {
      view.window.scrollY = 430;
      atStep("teams", () => assert.equal(App.page.revealSteps(), true));
      assert.equal(document.querySelector("#board-steps").getBoundingClientRect().top, BANNER + App.TABS_GAP);
      atStep("teams", () => assert.equal(App.page.revealSteps(), false));
      view.window.scrollY = 200;
      atStep("teams", () => assert.equal(App.page.revealSteps(), false, "Tabs in view below the banner: no move."));
    } finally {
      view.restore();
    }
    // On Settle with the heading in view below the banner, the page stays where it is.
    view = layout(720, places, true);
    try {
      view.window.scrollY = 409;
      atStep("settle", () => assert.equal(App.page.revealSteps(), false, "On Settle the heading may be partly behind the banner on a short window: the page stays."));
    } finally {
      view.restore();
    }
  } finally {
    App.page.replay = null;
    banner.hidden = true;
  }
}

function testShowSendBelowTheStickyBanner() {
  const run = Object.create(RecordedRun.prototype);
  const banner = document.querySelector("#replay");
  banner.hidden = false;
  try {
    const places = {replay: [0, BANNER], "arbiter-heading": [1420, 1450], "settle-button": [1660, 1708]};
    // A short window: the button wins, and the heading may not be reachable; a tall one keeps both in view.
    let view = layout(900, places, true);
    try {
      view.window.scrollY = 1900;
      assert.equal(run.showSend(), true);
      const heading = document.querySelector("#arbiter-heading").getBoundingClientRect().top;
      assert.ok(heading >= BANNER + App.TABS_GAP, `The heading of what is sent is under the banner (${heading}).`);
      assert.ok(document.querySelector("#settle-button").getBoundingClientRect().bottom <= 900 - App.TABS_GAP);
      assert.equal(run.showSend(), false, "In view already: nothing happens.");
    } finally {
      view.restore();
    }
  } finally {
    banner.hidden = true;
  }
}

function testFocusDoesNotUndoTheScroll() {
  // The page was put where it should be (Settle's heading may be partly behind the banner):
  // focusing the heading must not scroll it back.
  const banner = document.querySelector("#replay");
  const heading = document.querySelector("#settle-heading");
  const options = [];
  heading.focus = (given) => options.push(given);
  banner.hidden = false;
  const view = layout(720, {replay: [0, BANNER], "board-steps": [388, 448], "settle-heading": [468, 498]}, true);
  try {
    view.window.scrollY = 409;
    atStep("settle", () => App.page.focusStep("#settle-heading"));
    assert.deepEqual(options, [{preventScroll: true}]);
  } finally {
    view.restore();
    banner.hidden = true;
    delete heading.focus;
  }
  // With no sticky banner (the live path, a phone) the old behaviour stays: focus scrolls when
  // revealSteps() did not.
  options.length = 0;
  heading.focus = (given) => options.push(given);
  const plain = layout(720, {"board-steps": [388, 448], "settle-heading": [468, 498]}, false);
  try {
    plain.window.scrollY = 0;
    atStep("settle", () => App.page.focusStep("#settle-heading"));
    assert.deepEqual(options, [undefined]);
  } finally {
    plain.restore();
    delete heading.focus;
  }
}

test("skin.css: from 760px the folded banner sticks to the window's top, not on a phone", testStickyRule);
test("the covered height is the banner's only while it sticks", testInsetIsTheBannerOnlyWhileItSticks);
test("Settle, the tabs and the button land below the sticky banner on 900, 768 and 720 px", testSettleBelowTheStickyBanner);
test("what is sent lands below the sticky banner", testShowSendBelowTheStickyBanner);
test("focusing a step heading does not undo the page's scroll under a sticky banner", testFocusDoesNotUndoTheScroll);
