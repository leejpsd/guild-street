// The settlement performed (js/deal-moment.js): when it plays, what it holds back, and that every
// way out of it leaves the finished sheet, as it was built. What it looks like, and that the sheet's
// pixels are the same without it, is checked in the browser (design/quest-board/p5-deal-moment).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { App } from "./site_harness.mjs";

// after the harness: it brings in the board, which needs the stand-in page first
const { DealMoment, DealStage } = await import("../js/deal-moment.js");
const { Letters } = await import("../js/letters.js");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

/**
 * A window whose frames, events and place the test sets.
 *
 * :param asks: What this visitor asked for: {reduce, forced}.
 */
function stage(asks = {}) {
  const callbacks = [];
  const listeners = new Map();
  let time = 1000;
  const page = {
    scrollY: 300,
    matchMedia: (query) => ({matches: Boolean(query.includes("reduced-motion") ? asks.reduce : asks.forced)}),
    requestAnimationFrame: (callback) => callbacks.push(callback),
    addEventListener: (name, handler) => listeners.set(name, [...(listeners.get(name) || []), handler]),
    removeEventListener: (name, handler) => listeners.set(name, (listeners.get(name) || []).filter((each) => each !== handler)),
    listening: () => [...listeners.values()].flat().length,
    fire: (name, more = {}) => [...(listeners.get(name) || [])].forEach((handler) => handler({type: name, ...more})),
    frame(ms = 1000 / 60) {
      time += ms;
      callbacks.splice(0).forEach((callback) => callback(time));
    },
    now: () => time,
  };
  // what draws: it only notes what it is asked
  const drawer = {
    length: 64, laid: "here", scroll: null, calls: [],
    set() {
      drawer.calls.push("set");
      drawer.scroll = page.scrollY;
    },
    measure: () => drawer.laid,
    draw: (step) => drawer.calls.push(step),
    clear: () => drawer.calls.push("clear"),
    rest: (ms) => drawer.rested.push(ms),
    rested: [],
  };
  return {page, drawer};
}

/**
 * Run a check in such a window.
 */
function inWindow(asks, check) {
  const kept = [globalThis.window, performance.now, App.trip];
  const {page, drawer} = stage(asks);
  globalThis.window = page;
  performance.now = page.now;
  App.trip = null;
  try {
    check(page, drawer);
  } finally {
    if (DealMoment.now) {
      DealMoment.now.finish();
    }
    [globalThis.window, performance.now, App.trip] = kept;
  }
}

test("a deal comes one act at a time: the string, the price, a still moment, the sheet, the cut, the seal", () => {
  for (const at of [DealStage.FIRST, DealStage.AGAIN]) {
    // each act ends before the next starts
    const acts = ["coil", "mine", "theirs", "taut", "home1", "land", "open", "price", "fill", "back", "run", "off", "home2", "dip", "seal", "lift", "end", "done"];
    acts.slice(1).forEach((name, i) => assert.ok(at[acts[i]] < at[name], `${name} starts before ${acts[i]}`));
    assert.ok(at.fall >= at.home1 && at.ladle >= at.home2, "one tool is off the wall at a time");
    const firsts = Object.fromEntries(DealStage.PARTS.map((part) => [part, Array.from({length: at.done + 1}, (_, n) => n).find((n) => !DealStage.held(n, at).includes(part))]));
    assert.deepEqual(firsts, {price: at.price, seal: at.seal, signed: at.end});
    // once there, a part stays
    for (const part of DealStage.PARTS) {
      for (let n = firsts[part]; n <= at.done; n += 1) {
        assert.ok(!DealStage.held(n, at).includes(part), `${part} is gone again at ${n}`);
      }
    }
    // the string and the slip are at rest while the price stands alone, and the lines come in one by one,
    // the last of them before the shears leave
    assert.ok(at.land + DealStage.DIP.length <= at.price + 1 && at.theirs + DealStage.TIGHT.length <= at.taut + 1);
    assert.deepEqual([DealStage.TIGHT.at(-1), DealStage.DIP.at(-1)], [0, 1]);
    for (const count of [1, 5, 11]) {
      const filled = Array.from({length: at.done + 1}, (_, n) => DealStage.filled(n, at, count));
      assert.deepEqual([filled[at.fill - 1], filled[at.fill], filled[at.back - 1], filled[at.done]], [0, 1, count, count]);
      assert.ok(filled.every((many, n) => !n || (many >= filled[n - 1] && (count > 11 || many - filled[n - 1] <= 2))));
    }
  }
  const seconds = (at, from, to) => (at[to] - at[from]) / 30;
  // five seconds the first time, with most of one for the price alone; about three for every later deal;
  // the quiet ending a little over one
  assert.ok(DealStage.FIRST.done / 30 > 4 && DealStage.FIRST.done / 30 <= 5);
  assert.ok(seconds(DealStage.FIRST, "price", "fill") >= 0.8);
  assert.ok(DealStage.AGAIN.done / 30 > 2.5 && DealStage.AGAIN.done / 30 <= 3.2 && seconds(DealStage.AGAIN, "price", "fill") >= 0.4);
  assert.ok(DealStage.NONE.done / 30 <= 1.3);
});

test("\"Skip\" is there until the seal is whole, and never together with the sheet's button, which comes to stand in its place", () => {
  for (const at of [DealStage.FIRST, DealStage.AGAIN]) {
    for (let n = 0; n <= at.done; n += 1) {
      const button = !DealStage.held(n, at).includes("signed");
      assert.equal(DealStage.offers(n, at) && button, false, `both at ${n}`);
      assert.equal(DealStage.offers(n, at), n < at.seal, String(n));
    }
    // while it can still be seen there is something left to skip, and a tenth of a second lies between the two
    assert.ok(at.end - at.seal >= 3);
  }
  // each drawing sets it, so a slow frame cannot leave it over the button
  const js = read("../js/deal-moment.js");
  assert.ok(js.includes("this.word.hidden = !DealStage.offers(n, at);"));
  // the button is one of the things held with "signed", and what the word looks like leaves [hidden] alone
  const css = read("../board-world.css");
  assert.match(css, /#desk \.hold-signed :is\(\.result-from, \.result-id, \.verify\) \{ opacity: 0; pointer-events: none; \}/);
  assert.doesNotMatch(/#desk \.act-skip \{([^}]*)\}/.exec(css)[1], /display/);
});

test("the total can be read nowhere before the slip has fallen open", () => {
  const css = read("../board-world.css");
  for (const part of DealStage.PARTS) {
    assert.ok(css.includes(`.hold-${part} `), part);
  }
  assert.match(css, /\.hold-price \.price-slip > p, #desk \.hold-price \.tells-price/);
  assert.match(css, /#desk \.result :is\(\.is-blank, tr\.is-blank > \*\),/);
  // every line that says it is one of those that fill in, and none is in before the price has stood alone
  const nodes = {};
  const line = (name, more = {}) => (nodes[name] = {name: name, getBoundingClientRect: () => ({top: 100, bottom: 120}), closest: () => null, ...more});
  const found = {
    ".letters-say": [line("says")],
    ".term-amounts tr": ["head", "mina", "tomas", "total"].map((name) => line(name)),
    ".price-why": [line("why")],
    ".trade": [line("deadline"), line("upfront"), line("portfolio", {getBoundingClientRect: () => ({top: 9000, bottom: 9020})})],
    ".deadline-why, .not-covered, .dates-differ, .term-work, .fineprint": [line("work"), line("how", {closest: () => ({})})],
  };
  const drawn = new DealStage({closest: () => null, querySelectorAll: (selector) => found[selector] || []}, "deal", {});
  inWindow({}, (page) => {
    page.innerHeight = 800;
    assert.deepEqual(drawn.toFill().map((beat) => beat.map((node) => node.name)),
      [["says"], ["total"], ["tomas"], ["mina"], ["head"], ["why"], ["deadline"], ["upfront"], ["portfolio", "work"]], "from the price outwards, what is out of the window with the last");
  });
  // a cap that is the price says so only then, on the visitor's own letter
  assert.match(read("../js/price-words.js"), /who: seen, letter: true, tells: true/);
});

test("in a low window the page goes as far down the sheet as shows the letters, the price, the seal and the button under it", () => {
  const kept = App.placeUnderBand;
  const box = (top, bottom) => ({getBoundingClientRect: () => ({top: top, bottom: bottom}), top: top});
  try {
    inWindow({}, (page) => {
      App.placeUnderBand = (node) => page.scrollY + node.top;
      const parts = {".price-why": box(80), ".term-amounts": box(150), ".chiro-theirs": box(420), ".chiro-seal": box(700, 800)};
      const sheet = {...box(20), querySelector: (selector) => parts[selector] || null};
      const goes = (height) => {
        page.innerHeight = height;
        return DealMoment.place(sheet) - page.scrollY;
      };
      assert.deepEqual([900, 740, 660, 500, 300].map(goes), [20, 80, 150, 420, 420]);
      // under the seal on a phone is "Keep this sheet": it is in the window too
      parts["#keep-sheet"] = box(830, 880);
      assert.deepEqual([900, 740].map(goes), [20, 150]);
      delete parts[".chiro-seal"];
      assert.equal(goes(300), 20, "a sheet without a seal goes where every other does");
    });
  } finally {
    App.placeUnderBand = kept;
  }
});

test("tools go in whole art pixels, from their hooks to their work and home again", () => {
  const [hook, work] = [{x: 612, y: 133}, {x: 88, y: 201}];
  for (const home of [false, true]) {
    const way = Array.from({length: 9}, (_, n) => DealStage.way(hook, work, n, 8, home));
    assert.deepEqual([way[0], way[8]], [hook, work]);
    assert.ok(way.every(({x, y}) => Number.isInteger(x) && Number.isInteger(y)));
  }
  const round = [{x: 10, y: 10}, {x: 10, y: 40}, {x: -30, y: 40}, {x: -30, y: 5}];
  assert.deepEqual([DealStage.along(round, 0), DealStage.along(round, 1)], [round[0], round[3]]);
  for (let n = 0; n <= 20; n += 1) {
    const {x, y} = DealStage.along(round, n / 20);
    assert.ok(Number.isInteger(x) && Number.isInteger(y));
  }
});

test("it plays each drawing once, in order, after the page stands still, and takes itself away", () => {
  inWindow({}, (page, drawer) => {
    new DealMoment(drawer).start();
    // the page's own trip to the sheet comes first: the clock waits
    App.trip = {};
    for (let i = 0; i < 12; i += 1) {
      page.scrollY += 7;
      page.frame();
    }
    assert.deepEqual(drawer.calls, ["set"]);
    // it starts within a few frames of standing still, on the part of the page now in the window
    for (let i = 0; i < 3; i += 1) {
      page.frame();
    }
    assert.deepEqual(drawer.calls, ["set", "set"]);
    App.trip = null;
    for (let i = 0; i < 200; i += 1) {
      page.frame();
    }
    const drawn = drawer.calls.slice(2, -1);
    assert.deepEqual(drawn, [...drawn].sort((a, b) => a - b));
    assert.equal(new Set(drawn).size, drawn.length, "a drawing drawn twice");
    assert.ok(drawn.length >= 60 && drawn.at(-1) === 63, `${drawn.length} drawings, the last ${drawn.at(-1)}`);
    assert.equal(drawer.calls.at(-1), "clear");
    assert.deepEqual([page.listening(), DealMoment.now], [0, null]);
  });
  // a slow machine leaves drawings out and still ends in time
  inWindow({}, (page, drawer) => {
    new DealMoment(drawer).start();
    for (let i = 0; i < 40; i += 1) {
      page.frame(100);
    }
    assert.ok(drawer.calls.length < 30);
    assert.equal(drawer.calls.at(-1), "clear");
  });
});

test("a key, a press, a touch, a scroll and a new window size end it at once; so does a page moved without any of them", () => {
  for (const name of ["keydown", "pointerdown", "touchstart", "wheel", "resize", "moved"]) {
    inWindow({}, (page, drawer) => {
      new DealMoment(drawer).start();
      for (let i = 0; i < 40; i += 1) {
        page.frame();
      }
      assert.ok(drawer.calls.at(-1) > 5, "it is playing");
      if (name === "moved") {
        page.scrollY += 40;
        page.frame();
      } else {
        page.fire(name);
      }
      assert.equal(drawer.calls.at(-1), "clear", name);
      // a press does not also press the button that comes to stand under it
      assert.deepEqual(drawer.rested, ["pointerdown", "touchstart"].includes(name) ? [DealMoment.REST_MS] : [], name);
      const after = drawer.calls.length;
      for (let i = 0; i < 100; i += 1) {
        page.frame();
      }
      assert.deepEqual([drawer.calls.length, page.listening(), DealMoment.now], [after, 0, null], `it goes on after ${name}`);
    });
  }
  // the key that pressed Settle, still held down, is no new press
  inWindow({}, (page, drawer) => {
    new DealMoment(drawer).start();
    page.fire("keydown", {repeat: true});
    assert.notEqual(drawer.calls.at(-1), "clear");
  });
  // Nothing takes the event from the page: the key, the press and the scroll still do what they do.
  assert.doesNotMatch(read("../js/deal-moment.js"), /preventDefault|stopPropagation|\.focus\(|scrollTo\(|scrollBy\(|scrollIntoView/);
});

test("once for a sheet; never with less motion, forced colours or a picture missing: the finished sheet is simply there", () => {
  const sheet = {hidden: false, getClientRects: () => [{}], closest: () => null};
  const {start} = DealMoment.prototype;
  const {art} = DealMoment;
  let started = 0;
  const times = [];
  DealMoment.prototype.start = function count() {
    started += 1;
    times.push(this.stage.times);
    return this;
  };
  try {
    DealMoment.art = {};
    DealMoment.deals = 0;
    Letters.plotted = {string: {}};
    inWindow({}, () => {
      assert.ok(DealMoment.play(sheet, {id: "agr_one", outcome: "deal"}));
      assert.equal(DealMoment.play(sheet, {id: "agr_one", outcome: "deal"}), null, "the same sheet again");
      assert.ok(DealMoment.play(sheet, {id: "agr_two", outcome: "no-deal"}));
      assert.equal(DealMoment.play(sheet, {id: "agr_three", outcome: "unverified"}), null, "a sheet whose signature does not check");
      assert.equal(DealMoment.play({...sheet, hidden: true}, {id: "agr_four", outcome: "deal"}), null);
      // the page asks before it goes to the sheet, and gets the same answer
      assert.deepEqual([{id: "agr_six", outcome: "deal"}, {id: "agr_one", outcome: "deal"}, {id: "agr_seven", outcome: "no-deal"}].map((facts) => DealMoment.will(facts)), [true, false, false]);
      assert.ok(DealMoment.play(sheet, {id: "agr_six", outcome: "deal"}));
      Letters.plotted = null;
      assert.equal(DealMoment.play(sheet, {id: "agr_seven", outcome: "no-deal"}), null, "a sheet with no letters");
      Letters.plotted = {string: {}};
    });
    assert.deepEqual(times, [DealStage.FIRST, DealStage.NONE, DealStage.AGAIN], "every deal after the first of a visit is the shorter one");
    for (const asks of [{reduce: true}, {forced: true}]) {
      inWindow(asks, () => {
        assert.equal(DealMoment.play(sheet, {id: `agr_${Object.keys(asks)}`, outcome: "deal"}), null);
      });
    }
    // it does not play late either: the sheet has been seen
    inWindow({}, () => assert.equal(DealMoment.play(sheet, {id: "agr_reduce", outcome: "deal"}), null));
    DealMoment.art = null;
    inWindow({}, () => assert.equal(DealMoment.play(sheet, {id: "agr_five", outcome: "deal"}), null, "pictures not here"));
    assert.equal(started, 3);
  } finally {
    Letters.plotted = null;
    DealMoment.deals = 0;
    DealMoment.prototype.start = start;
    DealMoment.art = art;
  }
  for (const name of DealStage.BOARD_ART) {
    assert.ok(existsSync(new URL(`../assets/qb/${name}.png`, import.meta.url)), name);
  }
  for (const name of DealStage.TOOL_ART) {
    assert.ok(existsSync(new URL(`../assets/qb/deal/${name}.png`, import.meta.url)), name);
  }
});

test("taken away, nothing of it is left on the sheet: no part, class, style or rack", () => {
  const classes = (...names) => {
    const all = new Set(names);
    return {all, add: (...more) => more.forEach((name) => all.add(name)), remove: (...less) => less.forEach((name) => all.delete(name))};
  };
  const removed = [];
  const cut = {classList: classes("chiro-cut", "is-acted")};
  const desk = {dataset: {tools: "full", off: "l"}};
  const sheet = {
    classList: classes("sheet", "result", "is-deal", "is-painted", "is-acting", ...DealStage.PARTS.map((part) => `hold-${part}`)),
    closest: () => desk,
    querySelector: (selector) => ({".chiro-cut": cut})[selector] || null,
  };
  // a line that had no class has no empty class attribute after it either
  const line = (...names) => {
    const node = {attributes: new Set(["class"]), removeAttribute: (name) => node.attributes.delete(name), classList: classes(...names)};
    Object.defineProperty(node.classList, "length", {get: () => node.classList.all.size});
    return node;
  };
  const [bare, why] = [line("is-blank"), line("price-why", "is-blank")];
  const drawn = new DealStage(sheet, "deal", {});
  drawn.rack = {full: true, gone: "l"};
  drawn.lines = [[bare], [why]];
  drawn.on = [{remove: () => removed.push("floor")}, {remove: () => removed.push("band")}];
  Letters.part = {laid: null, slip: null};
  drawn.clear();
  assert.equal(Letters.part, null, "the letters are drawn whole again");
  assert.deepEqual([...sheet.classList.all], ["sheet", "result", "is-deal", "is-painted"]);
  assert.deepEqual([...cut.classList.all], ["chiro-cut"]);
  assert.deepEqual([[...bare.attributes], [...why.attributes], [...why.classList.all]], [[], ["class"], ["price-why"]]);
  assert.deepEqual([removed, desk.dataset], [["floor", "band"], {tools: "full"}]);
  drawn.clear();
  assert.deepEqual(removed, ["floor", "band"]);
});

test("the twine goes from your letter to the team's and stands beside each, never on one", () => {
  const scene = {x: 14, y: 200};
  const string = {from: {x: 240, y: 25}, to: {x: 107, y: 25}, knot: {x: 174, y: 33}};
  const kept = [Letters.show, Letters.shown];
  for (const again of [false, true]) {
    Letters.plotted = {kind: "between", string: string, stacked: false};
    const drawn = new DealStage({closest: () => null}, "deal", {}, again);
    Object.assign(drawn, {places: {scene: scene}, string: string});
    drawn.at = {coil: {x: 500, y: 100}, mine: {x: scene.x + string.from.x - 23, y: scene.y + string.from.y - 13}, theirs: {x: scene.x + string.to.x + 3, y: scene.y + string.to.y - 13}};
    const at = drawn.times;
    const [mine, theirs] = [drawn.coilAt(at.mine), drawn.coilAt(at.theirs)];
    // the coil is 23 art pixels wide: right of the team's letter, left of yours
    assert.ok(theirs.x > scene.x + string.to.x && mine.x + 23 <= scene.x + string.from.x);
    for (let n = at.mine; n < at.theirs; n += 1) {
      assert.ok(drawn.coilAt(n + 1).x <= drawn.coilAt(n).x, `it turns back at ${n}`);
    }
    // what it has laid only grows, slack, is pulled tight, and stays while the coil goes home; then the
    // slip hangs on it, folded, and opens
    const strung = [];
    Letters.show = (part) => strung.push(part);
    for (let n = 0; n <= at.done; n += 1) {
      const now = drawn.strungAt(n);
      if (n < at.mine) {
        assert.deepEqual(now, {laid: null, slip: null});
      } else if (n < at.land) {
        assert.equal(now.slip, null);
        assert.ok(now.laid.end.x >= string.to.x);
        assert.ok(n < at.taut || (now.laid.slack === 0 && now.laid.end.x === string.to.x), "tight and still before the slip comes");
      } else {
        assert.ok(now.laid === undefined && (n < at.price ? now.open < 1 : now.open === 1));
      }
      drawn.drawString(n);
    }
    assert.deepEqual(strung.at(-1), {sag: 1, slip: 0, open: 1}, "all of it, as the page has it without the performance");
    assert.ok(strung.length < at.price + 4, "drawn only when it changes");
  }
  [Letters.show, Letters.shown] = kept;
  Letters.plotted = null;
});

test("no deal: an end is tied at each letter, both as long whatever the limits were, and nothing joins them", () => {
  const strand = Letters.strand;
  const drawn = [];
  Letters.strand = (pen, x, y) => drawn.push([x, y]);
  try {
    for (const under of [false, true]) {
      const ends = {from: {x: 240, y: 25}, to: {x: 107, y: 25}};
      drawn.splice(0);
      Letters.ends(null, ends, under, 1);
      const mine = drawn.splice(0);
      Letters.ends(null, ends, under, 2);
      assert.deepEqual(drawn.slice(0, mine.length), mine, "yours first");
      const theirs = drawn.slice(mine.length);
      // each other's mirror picture
      assert.deepEqual(theirs.map(([x, y]) => [x - ends.to.x, y]), mine.map(([x, y]) => [ends.from.x - x, y]));
      assert.ok(Math.min(...mine.map(([x]) => x)) - Math.max(...theirs.map(([x]) => x)) > 90, "far apart");
    }
  } finally {
    Letters.strand = strand;
  }
  // no word to end a second's scene, and nothing of the scene knows the limits
  assert.doesNotMatch(read("../js/deal-moment.js"), /budgetCap|lowest\b.*cents|mandate/);
});
