// The page keeps its place on the board (QA 12/23, qa/p3-final-report.md F2, F3, F4 and M3):
// - a redraw never moves the page, in WebKit either, which lays the board's column out once
//   before the new parts have a height;
// - a scroll the page makes ends the moment the visitor, or anything else, moves the page;
// - a recorded run opened by its own address starts at the top, as from the street.
// The windows here behave like the browsers' as measured in Chromium 159 and WebKit 26.5.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { frontDoor } from "./front_door.mjs";
import { App, DeskHarness } from "./site_harness.mjs";

/**
 * A page laid out as WebKit does with a query container: a part that is new since the last
 * layout has no height in the first pass, and a place below the page's end is pulled up to it
 * there and then. The second pass gives the part its height; the place stays where it went.
 *
 * :param lists: The ids of the lists whose items take up room.
 * :param y: Where the page is.
 * :return: {root, place}: the page's root element, and where the page is after a layout.
 */
function webkitPage(lists, y) {
  const ITEM = 200;
  const HEAD = 700;
  let laid = new Set();
  let at = y;
  const items = () => lists.flatMap((id) => document.getElementById(id).children);
  const layout = () => {
    const now = items();
    const least = parseFloat(root.style.minHeight) || 0;
    const tall = (list) => Math.max(least, HEAD + ITEM * list.length);
    for (const height of [tall(now.filter((item) => laid.has(item))), tall(now)]) {
      at = Math.max(0, Math.min(at, height - 600));
    }
    laid = new Set(now);
    return tall(now);
  };
  const root = {
    style: {minHeight: ""},
    get scrollHeight() {
      return layout();
    },
    getBoundingClientRect: () => ({top: -at, bottom: layout() - at, height: layout(), left: 0, right: 800, width: 800}),
  };
  laid = new Set(items());
  return {root: root, place: () => (layout(), at)};
}

test("a redraw leaves the page where it is, though its new parts have no height in WebKit's first pass (F2)", () => {
  App.page.setWorkPackages(DeskHarness.bakeryPackages());
  const before = Object.getOwnPropertyDescriptor(document, "documentElement");
  try {
    for (const [name, list] of [["render", "package-list"], ["renderRound", "quest-tabs"], ["renderAsk", "ask-list"]]) {
      if (name === "renderAsk") {
        App.page.findCandidates();
      }
      const old = [...document.getElementById(list).children];
      assert.ok(old.length > 0, `${list} shows nothing, so this checks nothing`);
      const page = webkitPage([list], 400);
      const start = Math.min(400, 700 + 200 * old.length - 600);
      Object.defineProperty(document, "documentElement", {value: page.root, configurable: true});
      assert.equal(page.place(), start);
      App.page[name]();
      assert.ok(!document.getElementById(list).children.includes(old[0]), `${name}() did not redraw ${list}`);
      assert.equal(page.place(), start, `${name}() moved the page`);
      assert.equal(page.root.style.minHeight, "", `${name}() left the page held at a height`);
    }
    // a date set from the page redraws the members' cards, the approval and the request at once
    const cards = [...document.getElementById("candidate-list").children];
    assert.ok(cards.length > 1);
    const members = webkitPage(["candidate-list"], 700 + 200 * cards.length - 600);
    Object.defineProperty(document, "documentElement", {value: members.root, configurable: true});
    const place = members.place();
    assert.equal(App.page.setDeadline("2026-12-29").ok, true);
    assert.ok(!document.getElementById("candidate-list").children.includes(cards[0]), "a date did not redraw the cards");
    assert.equal(members.place(), place, "a date moved the page");
    assert.equal(members.root.style.minHeight, "");
    // a redraw that fails lets go of the page too
    const page = webkitPage(["quest-tabs"], 100);
    Object.defineProperty(document, "documentElement", {value: page.root, configurable: true});
    assert.throws(() => App.holdPage(() => { throw new Error("no"); }), /no/);
    assert.equal(page.root.style.minHeight, "");
    assert.equal(App.holdPage(() => page.root.style.minHeight), `${page.root.scrollHeight}px`, "the next redraw holds it again");
  } finally {
    if (before) {
      Object.defineProperty(document, "documentElement", before);
    } else {
      delete document.documentElement;
    }
    DeskHarness.clearBoard();
  }
});

/**
 * A window that scrolls as the browsers do: at once, or by the browser's own smooth scroll,
 * which goes on by itself whatever the visitor does with the page (as measured in both
 * engines after a wheel or a touch); and never past the page's end.
 *
 * :param y: Where the page is.
 * :param reduce: True for a visitor who asked for less motion.
 * :return: The window, with frame() to let one frame pass, fire(name) for an event, and
 *     move(y) for a move that is not the page's: a script, a search in the page.
 */
function browserWindow(y, reduce = false) {
  const callbacks = [];
  const listeners = new Map();
  let time = 1000;
  let smooth = null;
  let at = y;
  const page = {
    calls: 0,
    height: 5000,
    innerHeight: 800,
    root: null,
    // asking for the place lays the page out: never past its end, which a held root puts lower
    get scrollY() {
      at = Math.min(at, Math.max(page.height, parseFloat(page.root?.style.minHeight) || 0) - page.innerHeight);
      return at;
    },
    set scrollY(to) {
      at = to;
    },
    scrollTo({top, behavior}) {
      page.calls += 1;
      const end = Math.max(0, Math.min(top, page.height - page.innerHeight));
      smooth = behavior === "smooth" ? {from: page.scrollY, to: end, began: time} : null;
      page.scrollY = smooth ? page.scrollY : end;
    },
    getComputedStyle: () => ({position: "static"}),
    matchMedia: () => ({matches: reduce}),
    requestAnimationFrame: (callback) => callbacks.push(callback),
    addEventListener: (name, handler) => listeners.set(name, [...(listeners.get(name) || []), handler]),
    removeEventListener: (name, handler) => listeners.set(name, (listeners.get(name) || []).filter((each) => each !== handler)),
    listening: () => [...listeners.values()].flat().length,
    waiting: () => callbacks.length,
    frame() {
      time += 1000 / 60;
      if (smooth) {
        const part = Math.min(1, (time - smooth.began) / 300);
        page.scrollY = smooth.from + (smooth.to - smooth.from) * part;
        smooth = part < 1 ? smooth : null;
      }
      callbacks.splice(0).forEach((callback) => callback(time));
    },
    fire: (name) => [...(listeners.get(name) || [])].forEach((handler) => handler({type: name})),
    move(to) {
      smooth = null;
      page.scrollY = to;
    },
  };
  return page;
}

/**
 * Run a check in such a window, with a page root that gives its height.
 */
function inWindow(page, check) {
  const before = globalThis.window;
  const root = Object.getOwnPropertyDescriptor(document, "documentElement");
  const element = {style: {minHeight: ""}, get scrollHeight() { return Math.max(page.height, parseFloat(element.style.minHeight) || 0); }};
  page.root = element;
  globalThis.window = page;
  Object.defineProperty(document, "documentElement", {value: element, configurable: true});
  try {
    check(element);
  } finally {
    globalThis.window = before;
    App.trip = null;
    if (root) {
      Object.defineProperty(document, "documentElement", root);
    } else {
      delete document.documentElement;
    }
  }
}

test("a page moved before its scroll arrived stays where it was moved to, whatever moved it (F3)", () => {
  for (const reduce of [false, true]) {
    const page = browserWindow(973, reduce);
    inWindow(page, () => {
      let place = 702;
      App.travel(() => place, () => true);
      for (let i = 0; i < 6; i += 1) {
        page.frame();
      }
      assert.ok(reduce ? page.scrollY === 702 : page.scrollY > 702 && page.scrollY < 973, `it is on its way, at ${page.scrollY}`);
      // a script, a search in the page or an assistive tool: no event comes with it
      page.move(0);
      page.frame();
      // the next answer lands, and what is above the place grows
      place = 716;
      for (let i = 0; i < 60; i += 1) {
        page.frame();
      }
      assert.equal(page.scrollY, 0, "the page was pulled back");
      assert.deepEqual([page.waiting(), page.listening(), App.trip], [0, 0, null], "it still follows");
    });
  }
});

test("the visitor's wheel, touch, press or key stops the page's scroll at once, on its way too (M3)", () => {
  for (const name of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    const page = browserWindow(973);
    inWindow(page, () => {
      App.travel(() => 702, () => true);
      for (let i = 0; i < 6; i += 1) {
        page.frame();
      }
      const at = page.scrollY;
      assert.ok(at > 702 && at < 973, `it is on its way, at ${at}`);
      page.fire(name);
      for (let i = 0; i < 60; i += 1) {
        page.frame();
        assert.equal(page.scrollY, at, `the scroll ran on after a ${name}`);
      }
      assert.equal(page.listening(), 0);
    });
  }
});

test("left alone, the page reaches its place, holds it while what is above grows, and then rests", () => {
  for (const reduce of [false, true]) {
    const page = browserWindow(973, reduce);
    inWindow(page, (root) => {
      let place = 702;
      let coming = true;
      let last = page.scrollY;
      App.travel(() => place, () => coming);
      for (let i = 0; i < 40; i += 1) {
        // a place that moves on the way is turned to, with no way back and no jump
        place = i >= 8 ? 690 : 702;
        page.frame();
        assert.ok(page.scrollY <= last && last - page.scrollY < (reduce ? 300 : 60), `from ${last} to ${page.scrollY} in one frame`);
        last = page.scrollY;
      }
      assert.equal(page.scrollY, 690);
      assert.equal(root.style.overflowAnchor, "none", "the browser would move the page for the same change");
      place = 716;
      page.frame();
      assert.equal(page.scrollY, 716, "the heading keeps its place in the window");
      // the page gets shorter for good: its place is as far down as there is page
      page.height = 1400;
      page.frame();
      assert.equal(page.scrollY, 600);
      const calls = page.calls;
      for (let i = 0; i < 20; i += 1) {
        page.frame();
      }
      assert.ok(page.calls - calls <= 1, `${page.calls - calls} scrolls to a place the page cannot reach`);
      page.height = 5000;
      page.frame();
      assert.equal(page.scrollY, 716, "back at its place once there is room");
      // the last answer is in: it holds a moment longer, then lets go
      const {now} = Date;
      try {
        coming = false;
        page.frame();
        Date.now = () => now() + App.TRIP_MS + 50;
        page.frame();
        page.frame();
      } finally {
        Date.now = now;
      }
      assert.deepEqual([page.waiting(), page.listening(), App.trip, root.style.overflowAnchor], [0, 0, null, ""]);
    });
  }
});

/**
 * The layout of a page that stands at its end draws a part anew, which has less height for one
 * pass: the place is pulled up there and then, and by the next frame the page is as tall as before
 * (measured after Ask: 884 became 870 with the page 1748 tall before and 1752 after). A root held
 * at a height, as the browsers do it, is never shorter than that.
 *
 * :param page: The window, from browserWindow().
 * :param root: The page's root element.
 * :param less: How much shorter the page is in that pass.
 */
function dip(page, root, less) {
  const height = Math.max(page.height - less, parseFloat(root.style.minHeight) || 0);
  page.scrollY = Math.min(page.scrollY, height - page.innerHeight);
}

test("a layout that is shorter for one pass is not the visitor's move: the page goes on to its place", () => {
  for (const reduce of [false, true]) {
    for (const less of [6, 14, 300]) {
      const page = browserWindow(884, reduce);
      page.height = 884 + page.innerHeight;
      inWindow(page, (root) => {
        App.travel(() => 716, () => true);
        for (let i = 0; i < 60; i += 1) {
          if (i % 3 === 0) {
            dip(page, root, less);
          }
          page.frame();
        }
        assert.equal(page.scrollY, 716, `${less} px shorter for one pass ended the trip`);
        assert.notEqual(App.trip, null);
        // the visitor's own move in the very frame of such a pass is still theirs
        page.move(300);
        dip(page, root, less);
        page.frame();
        for (let i = 0; i < 60; i += 1) {
          page.frame();
        }
        assert.equal(page.scrollY, 300, "the page was pulled back");
        assert.deepEqual([page.waiting(), page.listening(), App.trip, root.style.minHeight], [0, 0, null, ""], "the page is still held");
      });
    }
  }
});

test("the visitor's wheel lets go of the page's height too, and a page that did get shorter shows it", () => {
  const page = browserWindow(884);
  page.height = 884 + page.innerHeight;
  inWindow(page, (root) => {
    App.travel(() => 716, () => true);
    page.frame();
    assert.equal(root.style.minHeight, `${page.height}px`);
    page.height -= 100;
    page.frame();
    assert.equal(root.style.minHeight, `${page.height}px`, "the page keeps a height it no longer has");
    page.fire("wheel");
    assert.equal(root.style.minHeight, "");
  });
});

test("what grows above the place after the frame looked is made good before that frame is drawn", () => {
  // Measured at 1536x864: with every answer the sheet over the answers took its frame's whole pixels
  // after the trip's look at the page, and the cards stood 4 px too low for one frame.
  const watching = new Set();
  const [had, body] = [globalThis.ResizeObserver, Object.getOwnPropertyDescriptor(document, "body")];
  globalThis.ResizeObserver = class {
    constructor(changed) {
      this.changed = changed;
    }

    observe() {
      watching.add(this.changed);
    }

    disconnect() {
      watching.delete(this.changed);
    }
  };
  Object.defineProperty(document, "body", {value: {}, configurable: true});
  const laidOut = () => [...watching].forEach((changed) => changed());
  const page = browserWindow(973);
  try {
    inWindow(page, () => {
      let place = 702;
      App.travel(() => place, () => true);
      for (let i = 0; i < 60; i += 1) {
        page.frame();
        place = i === 3 ? 706 : place;
        const at = page.scrollY;
        laidOut();
        assert.ok(i > 40 || page.scrollY === at, "it jumped to its place on the way there");
      }
      assert.equal(page.scrollY, 706);
      page.frame();
      place = 710;
      laidOut();
      assert.equal(page.scrollY, 710, "it is made good a frame too late");
      // moved by somebody meanwhile, the page is theirs
      page.move(300);
      place = 714;
      laidOut();
      assert.equal(page.scrollY, 300, "the page was pulled back");
      page.frame();
      page.frame();
      assert.deepEqual([page.scrollY, watching.size], [300, 0]);
    });
  } finally {
    globalThis.ResizeObserver = had;
    if (body) {
      Object.defineProperty(document, "body", body);
    } else {
      delete document.body;
    }
  }
});

test("a page moved there at once, with less motion, holds its place too while the sheet grows above it", () => {
  // Measured at 390x844: the sheet's frame was painted a frame after the page got there, and
  // "Deal" stood 128 px too low.
  const page = browserWindow(973, true);
  inWindow(page, () => {
    let place = 702;
    App.travel(() => place, () => false);
    page.frame();
    assert.equal(page.scrollY, 702);
    place = 830;
    page.frame();
    page.frame();
    assert.equal(page.scrollY, 830);
  });
});

test("a place that rounds to its neighbour on the way is no new place: the page ends where it set out for", () => {
  const page = browserWindow(1343);
  inWindow(page, () => {
    // Measured at 390x844, 3 pixels to the dot: 815 from a whole pixel, 814 from between two,
    // which left 1.3 px of the step tabs at the window's top.
    App.travel(() => (Number.isInteger(page.scrollY) ? 815 : 814));
    for (let i = 0; i < 60; i += 1) {
      page.frame();
    }
    assert.equal(page.scrollY, 815);
  });
});

test("a recorded run opened by its own address starts at the top of the page, unless the visitor has moved it (F4)", async () => {
  const kept = [globalThis.location, globalThis.addEventListener, console.error, document.body.dataset];
  const listeners = new Map();
  const board = document.getElementById("board");
  try {
    globalThis.location = new URL("http://127.0.0.1:8080/?recorded#board");
    globalThis.addEventListener = (name, handler) => listeners.set(name, handler);
    // the assistant does not load here, which the page says in the console
    console.error = () => {};
    const door = await frontDoor({
      App: {page: {request: "", packages: []}},
      KeptRequest: {take: () => null},
      ModelAccess: {decide: async () => ({mode: "recorded", reason: "forced"}), relayNote: () => null},
    });
    door.syncYours = () => {};
    door.lot = {setRecorded: () => {}};
    door.street = {panel: {setDecision: () => {}}};
    door.recording = Promise.resolve({request: "A landing page"});
    for (const [name, view, end] of [[null, "board", 0], ["wheel", "board", 491], ["touchstart", "board", 491], ["pointerdown", "board", 491], ["keydown", "board", 491], [null, "street", 491]]) {
      const page = browserWindow(0);
      // the browser went to the element #board names, before the run's band was there
      page.scrollY = 491;
      board.style = {};
      document.body.dataset = {view: view};
      door.touched = false;
      let ran = false;
      door.startRecorded = async () => {
        ran = true;
      };
      globalThis.window = page;
      if (name) {
        door.watchVisitor();
        listeners.get(name)({type: name});
      }
      await door.decide();
      assert.equal(ran, view === "board");
      assert.equal(page.scrollY, end, `after ${name || "nothing"}, on the ${view}`);
      // WebKit goes to the element again until the page has loaded: with this margin, to the top
      assert.equal(parseFloat(board.style.scrollMarginTop) > 50000, end === 0);
    }
  } finally {
    [globalThis.location, globalThis.addEventListener, console.error, document.body.dataset] = kept;
    delete globalThis.window;
    delete globalThis.frontDoorParts;
    board.style = {};
  }
});
