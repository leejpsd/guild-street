// "Pin it" from the street to the board: the board's pictures are asked for beforehand
// (js/board-art.js), and the street's sheet is carried over where the browser can show it
// (js/pin-moment.js). What it looks like is checked in Chromium and in WebKit
// (design/quest-board/p5-deal-moment).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { frontDoor } from "./front_door.mjs";
import { DeskHarness } from "./site_harness.mjs";
import { BoardArt } from "../js/board-art.js";
import { PinMoment } from "../js/pin-moment.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the pictures asked for are the style sheets' own, each there and once, without the wall's half empty racks", () => {
  const base = new URL("../", import.meta.url).href;
  const urls = ["styles.css", "skin.css", "board-world.css"].flatMap((name) => BoardArt.named(read(`../${name}`), `${base}${name}`));
  assert.ok(urls.length > 80, `${urls.length} pictures`);
  assert.equal(new Set(urls).size, urls.length);
  for (const url of urls) {
    assert.ok(existsSync(new URL(url)), url);
  }
  // what a first "Pin it" showed without: the roof, the planks, the wall and the parchment
  for (const name of ["roof", "oak", "parch-fresh", "stone-dusk", "gm-rack", "strap-tl"]) {
    assert.ok(urls.some((url) => url.endsWith(`/qb/${name}.png`)), name);
  }
  assert.ok(!urls.some((url) => url.includes("/deal/rack-")));
  assert.deepEqual(BoardArt.named("a { background: url(\"x/one.png\") 0 0, url('../two.png'), url(one.svg); } b { background: url(x/one.png) }", "http://127.0.0.1:8080/css/a.css"), ["http://127.0.0.1:8080/css/x/one.png", "http://127.0.0.1:8080/two.png"]);
});

test("the page's fonts come with the pictures, and one that does not load holds nobody up", async (t) => {
  const kept = {Image: globalThis.Image, fetch: globalThis.fetch, fonts: Object.getOwnPropertyDescriptor(document, "fonts"), querySelectorAll: document.querySelectorAll};
  t.after(() => {
    globalThis.Image = kept.Image;
    globalThis.fetch = kept.fetch;
    document.querySelectorAll = kept.querySelectorAll;
    delete document.fonts;
    if (kept.fonts) {
      Object.defineProperty(document, "fonts", kept.fonts);
    }
    BoardArt.kept = [];
  });
  const asked = [];
  globalThis.Image = class { set src(url) { asked.push(url); queueMicrotask(() => (url.endsWith("gone.png") ? this.onerror() : this.onload())); } };
  globalThis.fetch = async () => ({text: async () => "a { background: url(one.png) } b { background: url(gone.png) }"});
  document.querySelectorAll = () => [{href: "http://127.0.0.1:8080/board-world.css"}, {href: "http://127.0.0.1:8080/street/street.css"}];
  const face = (name, load) => ({load: async () => { asked.push(name); return load(); }});
  Object.defineProperty(document, "fonts", {configurable: true, value: new Set([face("on the street", () => true), face("on the board only", () => true), face("missing", () => { throw new Error("404"); })])});
  assert.equal(await BoardArt.fetchAll(), 2);
  assert.deepEqual(asked, ["http://127.0.0.1:8080/one.png", "http://127.0.0.1:8080/gone.png", "on the street", "on the board only", "missing"]);
  // a browser with no list of fonts
  Object.defineProperty(document, "fonts", {configurable: true, value: undefined});
  assert.equal(await BoardArt.fetchAll(), 2);
});

test("every drawing in whole art pixels: the wall only comes up, the sheet goes to its place, then only opens", () => {
  // the video's window, and a phone's
  for (const {from, to, height, unit} of [
    {from: {x: 237.6, y: 232.8, w: 278.4, h: 307.2}, to: {x: 81.6, y: 460.8, w: 974.4, h: 122.4}, height: 864, unit: 2.4},
    {from: {x: 68, y: 170.7, w: 254.7, h: 198.7}, to: {x: 27.7, y: 318.7, w: 334.7, h: 148}, height: 844, unit: 4 / 3},
    // a street sheet larger than its place
    {from: {x: 10, y: 10, w: 400, h: 100}, to: {x: 20, y: 300, w: 300, h: 120}, height: 640, unit: 2},
  ]) {
    const drawings = PinMoment.drawings({from, to, height, unit});
    assert.equal(drawings.length, PinMoment.RISE + PinMoment.GO + PinMoment.OPEN + 1);
    const whole = (css) => Math.abs(css / unit - Math.round(css / unit)) < 1e-6;
    drawings.forEach((d, n) => {
      const last = drawings[n - 1];
      assert.ok([d.wall, d.x, d.y, d.right, d.bottom].every(whole), `drawing ${n}`);
      assert.ok(d.open === to.w || whole(d.open), `drawing ${n}`);
      assert.ok(!last || (d.wall <= last.wall && d.open >= last.open), `drawing ${n} goes back`);
      assert.notEqual(d.job, d.sheet, "the sheet is on the way or in its place, never both or neither");
      assert.ok(d.open <= to.w && d.open > 0);
    });
    assert.ok(drawings[0].wall > height - unit && drawings[0].x === 0 && drawings[0].y === 0, "it starts as the street was");
    const end = drawings.at(-1);
    assert.deepEqual([end.wall, end.sheet, end.open], [0, true, to.w], "it ends as the board is");
  }
  // about 0.85 s from the press, with the nail's 0.32 s
  const seconds = (PinMoment.RISE + PinMoment.GO + PinMoment.OPEN) / 30;
  assert.ok(seconds > 0.5 && seconds < 0.6);
  assert.match(read("../street/street.js"), /const NAIL = 280;/);
});

/**
 * The page's change, with a stand-in for the browser's transition.
 *
 * :param asks: {reduce, forced, none, hidden}: what this browser or visitor asks for or lacks.
 */
async function change(asks, check) {
  const listeners = new Map();
  const job = document.querySelector("#pinboard");
  const kept = [globalThis.window, Object.getOwnPropertyDescriptor(document, "documentElement"), job.getClientRects, job.getBoundingClientRect];
  const root = {classes: new Set(), attributes: new Set(["class"]), get className() { return [...root.classes].join(" "); }, classList: {add: (name) => root.classes.add(name), remove: (name) => root.classes.delete(name)}, removeAttribute: (name) => root.attributes.delete(name)};
  const log = [];
  let finish;
  job.getClientRects = () => [{}];
  job.getBoundingClientRect = () => ({left: 10, top: 10, width: 100, height: 100});
  Object.defineProperty(document, "documentElement", {value: root, configurable: true});
  globalThis.window = {
    innerHeight: 800,
    matchMedia: (query) => ({matches: Boolean(query.includes("reduced-motion") ? asks.reduce : asks.forced)}),
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name, handler) => { if (listeners.get(name) === handler) listeners.delete(name); },
  };
  document.visibilityState = asks.hidden ? "hidden" : "visible";
  if (!asks.none) {
    document.startViewTransition = (update) => {
      log.push(`named ${job.style.viewTransitionName}`);
      const done = Promise.resolve().then(update);
      return {updateCallbackDone: done, ready: done.then(() => { throw new Error("skipped"); }), finished: new Promise((resolve) => { finish = resolve; }), skipTransition: () => { log.push("skip"); finish(); }};
    };
  }
  const {opening} = PinMoment;
  PinMoment.opening = () => null;
  try {
    await check({log, root, listeners, job, update: () => log.push("update"), end: () => finish()});
  } finally {
    PinMoment.opening = opening;
    delete document.startViewTransition;
    delete document.visibilityState;
    globalThis.window = kept[0];
    if (kept[1]) {
      Object.defineProperty(document, "documentElement", kept[1]);
    } else {
      delete document.documentElement;
    }
    [job.getClientRects, job.getBoundingClientRect] = kept.slice(2);
    if (!job.getClientRects) {
      delete job.getClientRects;
      delete job.getBoundingClientRect;
    }
  }
}

test("with no View Transitions, less motion, forced colours or a hidden window the board is there at once", async () => {
  for (const asks of [{none: true}, {reduce: true}, {forced: true}, {hidden: true}]) {
    await change(asks, async ({log, listeners, root, update}) => {
      const changed = PinMoment.change(update);
      assert.deepEqual(log, ["update"], `${Object.keys(asks)}: not in the same task`);
      await changed;
      assert.deepEqual([listeners.size, root.classes.size], [0, 0]);
    });
  }
});

test("with them the page changes once, and nothing of the change is left on it", async () => {
  await change({}, async ({log, listeners, root, job, update}) => {
    await PinMoment.change(update);
    assert.deepEqual(log.slice(0, 2), ["named pin-job", "update"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(log.filter((what) => what === "update").length, 1);
    assert.deepEqual([listeners.size, root.classes.size, root.attributes.size, job.style.viewTransitionName], [0, 0, 0, ""]);
  });
  assert.deepEqual(PinMoment.ENDS, ["keydown", "pointerdown", "touchstart", "wheel", "popstate"]);
  assert.doesNotMatch(read("../js/pin-moment.js"), /preventDefault|stopPropagation|\.focus\(/);
});

test("\"Pin it\" waits for the board's pictures, changes the page whole, and sends the request after", async () => {
  const kept = document.body.dataset;
  try {
    for (const mode of ["recorded", "live", "live again"]) {
      const log = [];
      const again = mode === "live again";
      const page = {request: again ? "A logo" : "", packages: again ? [{}] : [], splitting: new Set(), requestField: {}, setRequest: (text) => log.push(`request ${text}`), setReading: (on) => log.push(`reading ${on}`)};
      const door = await frontDoor({
        App: {page: page},
        BoardArt: {soon: async (most) => log.push(most > 0 && most <= 1500 ? "pictures" : "a wait without end")},
        PinMoment: {change: async (update) => { log.push("change"); update(); log.push("changed"); }},
      });
      Object.assign(door, {decision: {mode: mode.split(" ")[0]}, startRecorded: async () => { log.push("run"); return {}; }, show: (view, push) => log.push(`${view} ${push}`), sendToGuildmaster: (text) => log.push(`send ${text}`) > 0});
      DeskHarness.clearFocus();
      await door.onFind(" A logo ");
      const middle = {recorded: ["pictures", "run", "change", "board true", "changed"], live: ["pictures", "change", "board true", "request  A logo ", "reading true", "changed", "send A logo"], "live again": ["pictures", "change", "board true", "changed"]}[mode];
      assert.deepEqual(log, middle, mode);
      assert.deepEqual(DeskHarness.focusedIds(), [mode === "recorded" ? "replay-title" : "scope-heading"]);
    }
  } finally {
    document.body.dataset = kept;
    delete globalThis.frontDoorParts;
  }
});
