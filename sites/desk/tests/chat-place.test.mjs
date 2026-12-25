// The chat's place in the window while the board above it changes (js/chat-place.js), on a stand-in
// page: a column of boxes that a scroll moves. How it looks is seen in a browser only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** A page of parts under each other, as tall as they are, that scrolls as a browser's does. */
class Column {
  constructor(parts, inner = 844) {
    this.parts = parts;
    this.y = 0;
    this.inner = inner;
    this.left = 0;
    this.moves = [];
  }

  get height() {
    return this.parts.reduce((sum, part) => sum + part.height, 0);
  }

  get end() {
    return Math.max(0, this.height - this.inner);
  }

  /** A browser never lets the page stand past its end. */
  settle() {
    this.y = Math.min(Math.max(0, this.y), this.end);
  }

  scrollBy({top}) {
    this.moves.push(top);
    this.y += top;
    this.settle();
  }

  node(id) {
    const part = this.parts.find((each) => each.id === id);
    return part === undefined ? null : part.node;
  }
}

class Box {
  constructor(page, part, side = 0) {
    Object.assign(this, {id: part.id, page: page, part: part, side: side, children: []});
  }

  getBoundingClientRect() {
    let top = -this.page.y;
    for (const each of this.page.parts) {
      if (each === this.part) {
        break;
      }
      top += each.height;
    }
    return {top: top, bottom: top + this.part.height, height: this.part.height, left: this.side, right: this.side + 390};
  }

  /** The parts here are headings and cards; the chat's Send is a control. */
  closest() {
    return this.id === "ns-input" ? this : null;
  }

  getClientRects() {
    return this.part.height > 0 ? [this.getBoundingClientRect()] : [];
  }

  contains(node) {
    return node === this || (this.part.id === "assistant" && ["ns-log", "ns-input", "chat-ask-again"].includes(node.part?.id));
  }
}

/** The page at 390x844 with the visitor at the chat, its top 265px down the window. */
function phone({beside = false} = {}) {
  const page = new Column([
    {id: "request", height: 200}, {id: "members-heading", height: 40}, {id: "ask-panel", height: 0},
    {id: "answers-heading", height: 40}, {id: "answer-list", height: 1500}, {id: "assistant", height: 1},
    {id: "ns-log", height: 299}, {id: "ns-input", height: 210}, {id: "chat-ask-again", height: 49}, {id: "foot", height: 900},
  ]);
  for (const part of page.parts) {
    part.node = new Box(page, part, beside && part.id === "assistant" ? 1000 : 0);
  }
  // The chat is as tall as its field and the line under it here.
  page.node("assistant").getBoundingClientRect = function box() {
    const own = Box.prototype.getBoundingClientRect.call(this);
    return {...own, bottom: own.top + 560, height: 560};
  };
  const board = {getBoundingClientRect: () => ({left: 0, right: 390})};
  const classes = new Set();
  globalThis.Node = Box;
  globalThis.window = {
    get scrollY() { return page.y; },
    get innerHeight() { return page.inner; },
    scrollBy: page.scrollBy.bind(page),
    requestAnimationFrame: (step) => page.frames.push(step),
  };
  page.frames = [];
  globalThis.document = {
    activeElement: null,
    documentElement: {
      get scrollHeight() { return page.height; },
      classList: {contains: (name) => classes.has(name), toggle: (name, on) => (on ? classes.add(name) : classes.delete(name))},
    },
    querySelector: (selector) => (selector === "#board" ? board : page.node(selector.slice(1))),
  };
  page.classes = classes;
  return page;
}

const { ChatPlace } = await import("../js/chat-place.js");
const topOf = (page, id) => page.node(id).getBoundingClientRect().top;

function atChat(page, more = {}) {
  const place = new ChatPlace({moving: () => false, time: () => 0, ...more});
  page.y = 1780 - 265;
  place.atChat = true;
  place.note();
  return place;
}

/** The board changes, the browser lays it out, and then says so. */
function change(page, place, id, height) {
  page.parts.find((part) => part.id === id).height = height;
  page.settle();
  place.look();
}

test("the chat stays where it is in the window, however often the board above it changes", () => {
  const page = phone();
  const place = atChat(page);
  assert.equal(topOf(page, "assistant"), 265);
  for (const height of [891, 903, 820, 0, 891]) {
    change(page, place, "ask-panel", height);
    assert.equal(topOf(page, "assistant"), 265, `Ask again ${height}px tall`);
  }
  // The browser would do it a second time.
  assert.ok(page.classes.has("keeps-place"));
  assert.match(readFileSync(new URL("../skin.css", import.meta.url), "utf8"), /html\.keeps-place \{ overflow-anchor: none; \}/);
});

/** The page running, as it is before anybody has touched it, with its listeners to call. */
function running(more = {}) {
  const page = phone(more);
  const heard = new Map();
  const listen = (name, handler) => heard.set(name, [...(heard.get(name) || []), handler]);
  globalThis.document.addEventListener = listen;
  globalThis.window.addEventListener = listen;
  globalThis.document.body = page.node("request");
  globalThis.ResizeObserver = class {
    observe() {}
  };
  page.node("assistant").parentElement = {children: []};
  const place = new ChatPlace({moving: () => false, time: () => 0});
  place.start();
  page.y = 1780 - 265;
  const act = (type, id = "request", more = {}) => {
    const event = {type: type, target: page.node(id), isTrusted: true, ...more};
    for (const handler of heard.get(type) || []) {
      handler(event);
    }
  };
  // How far the page moves as the packages come in above the chat, and back again.
  const moved = () => {
    place.look();
    page.moves = [];
    const y = page.y;
    change(page, place, "ask-panel", 600);
    const by = page.y - y;
    change(page, place, "ask-panel", 0);
    page.y = y;
    place.look();
    return by;
  };
  return {page: page, place: place, act: act, moved: moved};
}

test("what the page itself presses, fills or focuses in the chat does not take the visitor there", () => {
  const {page, place, act, moved} = running();
  assert.equal(moved(), 0, "Nobody has touched the page.");
  // "Pin it" (js/front-door.js sendToGuildmaster()): the visitor's press on the board, the page's
  // press of the chat's Send, and its focus in the message box.
  act("click", "request");
  page.node("ns-input").value = "A one-page website for my bakery";
  act("input", "ns-input", {isTrusted: false});
  act("click", "ns-input", {isTrusted: false});
  act("focusin", "ns-input");
  assert.deepEqual([moved(), place.atChat, page.classes.has("keeps-place")], [0, false, false]);
  // Enter on "Pin it" is let go when the focus is in the chat already.
  act("keydown", "request", {key: "Enter"});
  act("focusin", "ns-input");
  act("keydown", "ns-input", {key: "Enter", repeat: true});
  act("keyup", "ns-input", {key: "Enter"});
  assert.equal(moved(), 0);
  // Nor do the keys that scroll the page, with the focus where the page left it.
  act("keydown", "ns-input", {key: "PageDown"});
  assert.equal(moved(), 0);
  // Nor is a request the page put there the visitor's writing.
  document.activeElement = page.node("ns-input");
  assert.equal(place.isWriting(), false);
});

test("the visitor's own press, typing or Tab does, until they go on elsewhere", () => {
  const {page, place, act, moved} = running();
  const there = [["click", "ns-input"], ["input", "ns-input"], ["keydown", "ns-input", {key: "Enter"}], ["keyup", "ns-input", {key: "Tab"}]];
  const away = [["click", "request"], ["keydown", "request", {key: "Enter"}], ["keyup", "members-heading", {key: "Tab"}], ["focusin", "members-heading"]];
  for (const [index, act1] of there.entries()) {
    act(...act1);
    assert.equal(moved(), 600, act1.join(" "));
    // The page's own press or focus in the chat ends nothing either.
    act("focusin", "ns-input");
    act("click", "ns-input", {isTrusted: false});
    assert.equal(moved(), 600);
    act(...away[index]);
    assert.equal(moved(), 0, away[index].join(" "));
  }
  // Tab counts where it arrives, not where it leaves.
  act("keydown", "ns-input", {key: "Tab"});
  assert.equal(place.atChat, false);
  page.node("ns-input").value = "and a logo";
  act("input", "ns-input");
  document.activeElement = page.node("ns-input");
  assert.equal(place.isWriting(), true);
  page.node("ns-input").value = "";
  assert.equal(place.isWriting(), false, "It has been sent.");
});

test("parts of a pixel do not add up where the browser scrolls whole pixels only", () => {
  const page = phone();
  const place = atChat(page);
  const scrollBy = window.scrollBy;
  window.scrollBy = ({top}) => scrollBy({top: Math.trunc(top)});
  for (let height = 0.6; height < 30; height += 1.6) {
    change(page, place, "ask-panel", height);
    assert.ok(Math.abs(topOf(page, "assistant") - 265) < 1, `${height}: ${topOf(page, "assistant")}`);
  }
});

test("the visitor's own scrolling is added to, never taken back", () => {
  const page = phone();
  const place = atChat(page);
  page.y -= 40;
  change(page, place, "ask-panel", 891);
  assert.equal(topOf(page, "assistant"), 305, "40px further down, as they scrolled.");
  page.y += 100;
  place.look();
  assert.deepEqual([topOf(page, "assistant"), page.moves], [205, [891]]);
});

test("a page cut short by the browser is no scrolling of the visitor's", () => {
  assert.equal(ChatPlace.kept({place: 1000, y: 700}, {place: 700, y: 600, end: 600}), 400);
  assert.equal(ChatPlace.kept({place: 1000, y: 700}, {place: 700, y: 600, end: 900}), 300);
  assert.equal(ChatPlace.kept({place: 1000, y: 700}, {place: 1891, y: 700, end: 2000}), 1591);
});

test("scrolled up from the chat to the answers, the answers stay", () => {
  const page = phone();
  const place = atChat(page);
  page.y = 260;
  place.look();
  const seen = topOf(page, "answer-list");
  change(page, place, "ask-panel", 891);
  assert.deepEqual([topOf(page, "answer-list"), page.moves], [seen, [891]]);
});

test("nor does the chat's head at the window's foot push what the visitor scrolled up to off the top", () => {
  // The packages come in between what they read and the chat, 700 of 844px down.
  const page = phone();
  const place = atChat(page);
  page.y = 1780 - 700;
  place.look();
  change(page, place, "answer-list", 1500 + 473);
  assert.deepEqual([topOf(page, "assistant"), page.moves], [700 + 473, []]);
  assert.equal(place.show(page.node("chat-ask-again")), false);
  // Its message box in the window is enough: they are at it.
  page.y = 1780 + 473 - 500;
  place.look();
  change(page, place, "answer-list", 1500);
  assert.equal(topOf(page, "assistant"), 500);
});

test("beside the board, what the visitor reads stays where it is while the board above it changes", () => {
  // Measured at 1536x864: a language asked for in the chat put "Ask again" over the answers, and the
  // card they had gone on to read went 890px down, out of the window.
  const {page, place, act} = running({beside: true});
  const reads = (id, to) => {
    page.y = to;
    act("wheel");
    act("scroll");
    assert.equal(place.reading, true);
    page.moves = [];
    const seen = topOf(page, id);
    change(page, place, "ask-panel", 730);
    assert.deepEqual([topOf(page, id), page.moves], [seen, [730]]);
    change(page, place, "ask-panel", 0);
    assert.equal(topOf(page, id), seen);
  };
  // they sent it, and nothing since: the page may take them to what they asked for
  act("click", "ns-input");
  assert.equal(place.reading, false);
  change(page, place, "ask-panel", 730);
  assert.deepEqual(page.moves, []);
  change(page, place, "ask-panel", 0);
  // they went on to the answers with the wheel
  reads("answer-list", 500);
  // the chat is beside it, and is not what keeps its place
  act("input", "ns-input");
  assert.equal(place.reading, false);
  reads("answer-list", 900);
  // a press on a card is reading too; one on a button does something, and ends it
  act("keydown", "ns-input", {key: "Enter"});
  act("click", "answer-list");
  assert.equal(place.reading, true);
  page.node("answer-list").closest = () => page.node("answer-list");
  act("click", "answer-list");
  assert.equal(place.reading, false);
  // the page's own scroll is not the visitor's
  place.hands = 0;
  act("scroll");
  assert.equal(place.reading, false);
});

test("under the board the chat keeps its place as before, whatever the visitor scrolled", () => {
  const {page, act, moved} = running();
  act("click", "ns-input");
  act("wheel");
  act("scroll");
  assert.equal(moved(), 600);
  act("click", "request");
  assert.equal(moved(), 0, "a press on the board keeps nothing there");
  assert.equal(page.classes.has("keeps-place"), false);
});

test("nothing is moved beside the board, away from the chat, or on a trip of the page's own", () => {
  for (const [name, page, more, at] of [["beside", phone({beside: true}), {}, true], ["at the board", phone(), {}, false], ["a trip", phone(), {moving: () => true}, true]]) {
    const place = atChat(page, more);
    place.atChat = at;
    place.note();
    change(page, place, "ask-panel", 891);
    assert.deepEqual(page.moves, [], name);
    assert.equal(page.classes.has("keeps-place"), name === "a trip", name);
  }
});

test("the line under the chat comes into the window with it, once, unless the visitor writes or scrolls", () => {
  let page = phone();
  let place = atChat(page);
  const line = page.node("chat-ask-again");
  assert.equal(place.show(line), false, "It is there: 824 of 844px.");
  // From the start of what they sent, further down the window.
  page.y -= 83;
  place.look();
  page.moves = [];
  assert.equal(place.show(line), true);
  assert.deepEqual([line.getBoundingClientRect().bottom, page.moves], [836, [71]]);
  // Smoothly, while the board goes on changing above: the way is the same.
  page = phone();
  place = atChat(page, {time: () => 100});
  page.y -= 83;
  place.look();
  assert.equal(place.show(page.node("chat-ask-again")), true);
  for (const now of [0, 50, 100]) {
    page.frames.shift()(now);
    change(page, place, "ask-panel", 300 + now);
  }
  assert.deepEqual([page.frames.length, page.node("chat-ask-again").getBoundingClientRect().bottom], [0, 836]);
  // They write their next message, or their finger is on the page.
  for (const hold of [() => { page.node("ns-input").value = place.typed = "and"; document.activeElement = page.node("ns-input"); }, () => { document.activeElement = null; place.hands = Date.now(); }]) {
    page.y -= 83;
    place.look();
    hold();
    assert.equal(place.show(page.node("chat-ask-again")), false);
  }
});
