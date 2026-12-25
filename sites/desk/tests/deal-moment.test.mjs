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

test("a deal is there part by part: the price on its string, then the words as the shears run, the seal and the signature", () => {
  const at = DealStage.DEAL;
  const firsts = Object.fromEntries(DealStage.PARTS.map((part) => [part, Array.from({length: at.done + 1}, (_, n) => n).find((n) => !DealStage.held(n).includes(part))]));
  assert.deepEqual(firsts, {price: 22, why: 44, terms: 44, seal: 59, signed: 62, from: 62});   // the letterhead says who signed: after the seal
  // once there, a part stays
  for (const part of DealStage.PARTS) {
    for (let n = firsts[part]; n <= at.done; n += 1) {
      assert.ok(!DealStage.held(n).includes(part), `${part} is gone again at ${n}`);
    }
  }
  assert.deepEqual(DealStage.held(at.done), []);
  // every part held back has its rule, and the agreed price is said nowhere before it is on its string
  const css = read("../board-world.css");
  for (const part of DealStage.PARTS) {
    assert.ok(css.includes(`.hold-${part} `), part);
  }
  for (const part of ["price", "why", "terms"]) {
    assert.ok(DealStage.held(at.price - 1).includes(part), `${part} shows the price before it hangs`);
  }
  // the string runs from your letter to the team's before the price comes, and the price has come to
  // rest before the shears start
  assert.ok(at.coil < at.mine && at.mine < at.theirs && at.theirs < at.price && at.price + DealStage.HANGS.length <= at.back);
  assert.deepEqual(DealStage.HANGS.at(-1), [0, 1]);
  // a price that hangs from no letters (the public quotes, the budget shared) has nothing to string: it
  // is on the sheet from the start
  assert.deepEqual(DealStage.held(at.back, false), ["seal", "signed", "from"]);
  assert.deepEqual(DealStage.held(at.back, true, false), ["why", "terms", "seal", "signed"]);
  // the price is alone on the sheet for a third of a second before the shears lead the eye away
  assert.ok((at.back - at.price) / 30 >= 0.3);
  // about two seconds, and the quiet ending less than one
  assert.ok((at.done / 30) > 1.9 && (at.done / 30) < 2.4);
  assert.ok(DealStage.NONE.done / 30 < 0.9);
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
  DealMoment.prototype.start = function count() {
    started += 1;
    return this;
  };
  try {
    DealMoment.art = {};
    inWindow({}, () => {
      assert.ok(DealMoment.play(sheet, {id: "agr_one", outcome: "deal"}));
      assert.equal(DealMoment.play(sheet, {id: "agr_one", outcome: "deal"}), null, "the same sheet again");
      assert.ok(DealMoment.play(sheet, {id: "agr_two", outcome: "no-deal"}));
      assert.equal(DealMoment.play(sheet, {id: "agr_three", outcome: "unverified"}), null, "a sheet whose signature does not check");
      assert.equal(DealMoment.play({...sheet, hidden: true}, {id: "agr_four", outcome: "deal"}), null);
    });
    for (const asks of [{reduce: true}, {forced: true}]) {
      inWindow(asks, () => {
        assert.equal(DealMoment.play(sheet, {id: `agr_${Object.keys(asks)}`, outcome: "deal"}), null);
      });
    }
    // it does not play late either: the sheet has been seen
    inWindow({}, () => assert.equal(DealMoment.play(sheet, {id: "agr_reduce", outcome: "deal"}), null));
    DealMoment.art = null;
    inWindow({}, () => assert.equal(DealMoment.play(sheet, {id: "agr_five", outcome: "deal"}), null, "pictures not here"));
    assert.equal(started, 2);
  } finally {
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
  const attributes = new Map([["style", ""]]);
  const slip = {style: {transform: "translateY(-7px)"}, getAttribute: (name) => attributes.get(name), removeAttribute: (name) => attributes.delete(name)};
  const cut = {classList: classes("chiro-cut", "is-acted")};
  const desk = {dataset: {tools: "full", off: "sl"}};
  const sheet = {
    classList: classes("sheet", "result", "is-deal", "is-painted", "is-acting", ...DealStage.PARTS.map((part) => `hold-${part}`)),
    closest: () => desk,
    querySelector: (selector) => ({".chiro-cut": cut, ".price-slip": slip})[selector] || null,
  };
  const drawn = new DealStage(sheet, "deal", {});
  drawn.rack = {full: true, gone: "sl"};
  drawn.on = [{remove: () => removed.push("floor")}, {remove: () => removed.push("band")}];
  Letters.part = {strung: 1, sag: 0, slip: null};
  drawn.clear();
  assert.equal(Letters.part, null, "the letters are drawn whole again");
  assert.deepEqual([...sheet.classList.all], ["sheet", "result", "is-deal", "is-painted"]);
  assert.deepEqual([...cut.classList.all], ["chiro-cut"]);
  assert.deepEqual([slip.style.transform, attributes.size, removed, desk.dataset], ["", 0, ["floor", "band"], {tools: "full"}]);
  drawn.clear();
  assert.deepEqual(removed, ["floor", "band"]);
});

test("the twine goes from your letter to the team's and stands beside each, never on one", () => {
  const scene = {x: 14, y: 200};
  const string = {from: {x: 240, y: 25}, to: {x: 107, y: 25}, knot: {x: 174, y: 33}};
  for (const stacked of [false, true]) {
    Letters.plotted = {kind: "between", string: string, stacked: stacked};
    const drawn = new DealStage({closest: () => null, classList: {toggle() {}}, querySelector: () => null}, "deal", {});
    Object.assign(drawn, {places: {scene: scene}, string: string});
    const lift = stacked ? 2 : 13;
    drawn.at = {coil: {x: 500, y: 100}, mine: {x: scene.x + string.from.x - 23, y: scene.y + string.from.y - lift}, theirs: {x: scene.x + string.to.x + 3, y: scene.y + string.to.y - lift}};
    const at = DealStage.DEAL;
    const [mine, theirs] = [drawn.coilAt(at.mine), drawn.coilAt(at.theirs)];
    // the coil is 23 art pixels wide: right of the team's letter, left of yours
    assert.ok(theirs.x > scene.x + string.to.x && mine.x + 23 <= scene.x + string.from.x);
    for (let n = at.mine; n < at.theirs; n += 1) {
      assert.ok(drawn.coilAt(n + 1).x <= drawn.coilAt(n).x, `it turns back at ${n}`);
    }
    // the string it has laid only grows, and once tied it stays, while the coil goes home
    const kept = [Letters.show, Letters.shown];
    const strung = [];
    Letters.show = (part) => strung.push(part.strung);
    for (let n = 0; n < at.price; n += 1) {
      drawn.drawString(n);
    }
    [Letters.show, Letters.shown] = kept;
    assert.deepEqual(strung, [...strung].sort((a, b) => a - b));
    assert.deepEqual([strung[0], strung[at.theirs], strung.at(-1)], [0, 1, 1]);
  }
  Letters.plotted = null;
});
