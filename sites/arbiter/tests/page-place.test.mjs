// A place named in the address ("#learn") stays at the window's top while the page above it gets
// its height, and a visitor who moves the page is left alone (QA 12/24: the heading of "What each
// side can learn" ended above the window in Chromium and below it in WebKit). js/page-place.js runs
// here as the browser runs it, a plain script, on a stand-in page with a real page's behaviour: the
// height changes, the browser reports it, and the place moves with what is above it.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SITE } from "./site_harness.mjs";

const SOURCE = await readFile(new URL("js/page-place.js", SITE), "utf8");
const PAGE = (await readFile(new URL("index.html", SITE), "utf8")).replace(/<!--[\s\S]*?-->/g, "");

/**
 * A window on a page whose places sit below a part that grows.
 */
class Page {
  static WINDOW = 800;

  /**
   * :param options: {hash, visit, learn, trust}: the address's "#" part, how the visitor came
   *   (the navigation entry's type), and how far each place is below the part that grows (null:
   *   not on the page yet).
   */
  constructor({hash = "", visit = "navigate", learn = 0, trust = 3900} = {}) {
    this.above = 2000;
    this.below = 4000;
    this.y = 0;
    this.on = {};
    this.frames = [];
    this.root = {style: {overflowAnchor: ""}};
    Object.defineProperty(this.root, "scrollHeight", {get: () => this.above + this.below});
    this.places = {learn: learn, trust: trust};
    const listen = (name, handler) => {
      (this.on[name] ||= []).push(handler);
    };
    const page = this;
    new Function("window", "document", "location", "performance", "ResizeObserver", "requestAnimationFrame", SOURCE)(
      {addEventListener: listen},
      {
        addEventListener: listen,
        body: {},
        documentElement: this.root,
        getElementById: (id) => (Object.hasOwn(this.places, id) && this.places[id] !== null ? {
          getBoundingClientRect: () => ({top: this.top(id)}),
          scrollIntoView: (options) => {
            assert.deepEqual(options, {block: "start", behavior: "instant"});
            this.scrollTo(this.above + this.places[id]);
          },
        } : null),
      },
      {hash: hash},
      {getEntriesByType: () => [{type: visit}]},
      class {
        constructor(changed) {
          page.changed = changed;
        }
        observe() {
          page.changed();
        }
      },
      (callback) => this.frames.push(callback),
    );
  }

  top(id) {
    return this.above + this.places[id] - this.y;
  }

  /**
   * Move the page as far as it goes, and tell it so, as a browser does before the next frame.
   */
  scrollTo(y) {
    const before = this.y;
    this.y = Math.max(0, Math.min(y, this.above + this.below - Page.WINDOW));
    if (this.y !== before) {
      this.on.scroll.forEach((handler) => handler());
    }
  }

  /**
   * The parts above the place get this much taller.
   */
  grow(by) {
    this.above += by;
    this.changed();
  }

  act(name) {
    this.on[name].forEach((handler) => handler({type: name}));
  }

  /**
   * The page has loaded, and two frames have been drawn.
   */
  load() {
    this.act("load");
    for (let frame = 0; frame < 2; frame += 1) {
      this.frames.splice(0).forEach((callback) => callback());
    }
  }

  /**
   * Press a link to a place on the page: the press, the click, the browser's own jump.
   */
  press(hash, keys = {}) {
    this.act("pointerdown");
    const link = {hash: hash};
    this.on.click.forEach((handler) => handler(Object.assign({target: {closest: () => link}, defaultPrevented: false}, keys)));
    if (!keys.ctrlKey) {
      this.scrollTo(this.above + this.places[hash.slice(1)]);
    }
    this.frames.splice(0).forEach((frame) => frame());
  }
}

test("the script is on the page before anything a visitor can press, a file of this site and no module", () => {
  assert.match(PAGE, /<body class="hall">\s*<script src="js\/early-press\.js"><\/script>\s*<script src="js\/page-place\.js"><\/script>\s*<div/);
  // the places the page's own links name are all on it
  const links = [...PAGE.matchAll(/href="#([a-z-]+)"/g)].map((match) => match[1]);
  assert.ok(links.includes("learn") && links.length >= 9);
  for (const id of links) {
    assert.match(PAGE, new RegExp(` id="${id}"`), id);
  }
});

test("opened at a place: it is at the window's top after every part above it has its height", () => {
  const page = new Page({hash: "#learn"});
  assert.equal(page.top("learn"), 0);
  for (const by of [1100, 381, 1433, -115]) {
    page.grow(by);
    assert.equal(page.top("learn"), 0, `after ${by}`);
  }
  // the browser's own keeping of the place is off meanwhile: both would move the page
  assert.equal(page.root.style.overflowAnchor, "none");
});

test("a place that is not on the page yet waits for it; the last place gets as near the top as the page's end allows, and stays held", () => {
  const page = new Page({hash: "#trust", trust: null});
  page.grow(10);
  assert.equal(page.y, 0);
  page.places.trust = 3900;
  page.grow(10);
  assert.equal(page.top("trust"), Page.WINDOW - 100);
  page.grow(900);
  assert.equal(page.top("trust"), Page.WINDOW - 100);
});

test("while the page loads, the browser's own second jump is put right (the 97 pixels of QA 12/24)", () => {
  const page = new Page({hash: "#learn"});
  // the page is measured with a taller top, the browser follows, and the top goes back
  page.scrollTo(page.y + 115);
  assert.equal(page.top("learn"), 0);
  page.grow(1433);
  assert.equal(page.top("learn"), 0);
});

test("a visitor who moves the page is left alone from then on: wheel, finger, press, key, and a scroll that sends none of them", () => {
  for (const act of ["wheel", "touchmove", "pointerdown", "keydown"]) {
    const page = new Page({hash: "#learn"});
    page.act(act);
    page.scrollTo(500);
    page.grow(1433);
    assert.equal(page.y, 500, act);
    assert.equal(page.root.style.overflowAnchor, "", act);
  }
  const bar = new Page({hash: "#learn"});
  bar.load();
  bar.scrollTo(500);
  bar.grow(1433);
  assert.equal(bar.y, 500, "the scroll bar");
  // a browser that rounds has moved nothing
  const rounded = new Page({hash: "#learn"});
  rounded.load();
  rounded.scrollTo(rounded.y + 1);
  rounded.grow(1433);
  assert.equal(rounded.top("learn"), 0);
});

test("a link pressed inside the page holds its place, also after an earlier one; a press that opens a new tab moves nothing", () => {
  const page = new Page({hash: "#trust"});
  page.press("#learn");
  assert.equal(page.top("learn"), 0);
  page.grow(1433);
  assert.equal(page.top("learn"), 0);
  const other = new Page();
  other.press("#learn", {ctrlKey: true});
  other.grow(1433);
  assert.equal(other.y, 0);
});

test("without a place, on a reload and on the way back, the page is the browser's", () => {
  for (const options of [{}, {hash: "#learn", visit: "reload"}, {hash: "#learn", visit: "back_forward"}, {hash: "#%E0%A4%A"}]) {
    const page = new Page(options);
    page.grow(1433);
    assert.equal(page.y, 0, JSON.stringify(options));
    assert.equal(page.root.style.overflowAnchor, "", JSON.stringify(options));
  }
});
