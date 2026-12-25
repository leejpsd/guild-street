// What is on the board already stays still when something else on it changes (js/still-list.js and
// js/board.js): as each member's answer comes in, only that member's card changes; the packages, the
// request's slips and the teams the same. On production every card went out and settled again with
// each answer, one after another (a first rough film, 12/25).
// What the cards look like meanwhile is seen in a browser only.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
import { MemberRules } from "../js/member-rules.js";
import { StillList } from "../js/still-list.js";
import { VisitorWords } from "../js/visitor-words.js";

const $ = (id) => document.getElementById(id);

/**
 * As much of an element or a text as StillList asks for, written here: the harness's stand-in page
 * keeps no places. It notes which items are put in and taken out, since an item put in comes with its
 * entrance, also one that was there.
 */
class Part {
  static moves = [];

  constructor(name, data = null) {
    Object.assign(this, {nodeName: name, data: data, attributes: new Map(), childNodes: [], parent: null, nodeType: data === null ? 1 : 3});
  }

  get children() {
    return this.childNodes.filter((child) => child.nodeType === 1);
  }

  get textContent() {
    return this.data ?? this.childNodes.map((child) => child.textContent).join("");
  }

  get classList() {
    const names = (this.getAttribute("class") || "").split(" ").filter(Boolean);
    const set = (list) => (list.length ? this.setAttribute("class", list.join(" ")) : this.removeAttribute("class"));
    return Object.assign(names, {
      add: (...more) => set([...new Set([...names, ...more])]),
      remove: (...less) => {
        const left = names.filter((name) => !less.includes(name));
        names.splice(0, names.length, ...left);
        set(left);
      },
    });
  }

  getAttributeNames() {
    return [...this.attributes.keys()];
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  cloneNode() {
    const copy = new Part(this.nodeName, this.data);
    copy.attributes = new Map(this.attributes);
    copy.childNodes = this.childNodes.map((child) => Object.assign(child.cloneNode(), {parent: copy}));
    return copy;
  }

  isEqualNode(other) {
    const plain = (part) => [part.nodeName, part.data, [...part.attributes].sort(), part.childNodes.map(plain)];
    return JSON.stringify(plain(this)) === JSON.stringify(plain(other));
  }

  note(way) {
    if (this.nodeName === "LI") {
      Part.moves.push([way, this.textContent]);
    }
  }

  remove() {
    this.note("out");
    this.parent.childNodes = this.parent.childNodes.filter((child) => child !== this);
    this.parent = null;
  }

  insertBefore(node, next) {
    node.parent?.childNodes.splice(node.parent.childNodes.indexOf(node), 1);
    node.note("in");
    node.parent = this;
    this.childNodes.splice(next === null ? this.childNodes.length : this.childNodes.indexOf(next), 0, node);
  }

  append(...nodes) {
    nodes.forEach((node) => this.insertBefore(typeof node === "string" ? new Part("#text", node) : node, null));
  }

  replaceWith(node) {
    this.parent.insertBefore(node, this);
    this.remove();
  }

  replaceChildren(...nodes) {
    [...this.childNodes].forEach((child) => child.remove());
    this.append(...nodes);
  }
}

globalThis.Node ??= {ELEMENT_NODE: 1};

/** An element with its attributes and what is in it. */
function part(name, attributes = {}, ...inside) {
  const made = new Part(name);
  Object.entries(attributes).forEach(([key, value]) => made.setAttribute(key, value));
  made.append(...inside);
  return made;
}

/** A member's card, as the board makes it anew on every redraw. */
const card = (name, status, price = null) => part("LI", {class: "answer"},
  part("DIV", {class: `card is-${status}`, "data-status": status},
    part("H4", {}, name), part("P", {}, status), ...(price ? [part("P", {class: "price"}, price)] : []), part("DETAILS", {}, "Why")));

test("only the card whose answer came changes; the others are not put in again", () => {
  const list = part("UL");
  const draw = (...states) => {
    const entries = states.map(([name, status, price]) => [name, card(name, status, price)]);
    Part.moves = [];
    StillList.draw(list, entries);
    return list.children;
  };
  const [mina, aiko] = draw(["Mina", "waiting"], ["Aiko", "waiting"]);
  assert.equal(list.children.length, 2);
  // the same again: nothing is touched
  assert.deepEqual([...draw(["Mina", "waiting"], ["Aiko", "waiting"])], [mina, aiko]);
  assert.deepEqual(Part.moves, []);
  // others marked the cards since: a painted frame, a detail the visitor opened
  for (const item of [mina, aiko]) {
    item.children[0].classList.add("is-painted");
    item.children[0].setAttribute("style", "padding: 8px");
    item.children[0].children.at(-1).setAttribute("open", "");
  }
  const still = aiko.cloneNode();
  draw(["Mina", "stands", "$1,440"], ["Aiko", "waiting"]);
  assert.deepEqual([...list.children], [mina, aiko], "a card was made anew");
  assert.deepEqual(mina.children[0].children.map((each) => each.textContent), ["Mina", "stands", "$1,440", "Why"]);
  assert.equal(mina.children[0].getAttribute("data-status"), "stands");
  assert.deepEqual([...mina.children[0].classList].sort(), ["card", "is-painted", "is-stands"]);
  assert.equal(mina.children[0].getAttribute("style"), "padding: 8px", "the frame painted on it is gone");
  assert.ok(aiko.isEqualNode(still), "a card that still waits was changed");
  assert.deepEqual(Part.moves, [], "a card was put in or taken out");
});

test("an item that is new comes in, one that is gone goes out, and no other moves", () => {
  const list = part("UL");
  const item = (name) => [name, part("LI", {}, name)];
  StillList.draw(list, ["design", "copy", "logo"].map(item));
  const [design, , logo] = list.children;
  const entries = ["design", "frontend", "logo"].map(item);
  Part.moves = [];
  const shown = StillList.draw(list, entries);
  assert.deepEqual(list.children.map((each) => each.textContent), ["design", "frontend", "logo"]);
  assert.deepEqual([list.children[0], list.children[2]], [design, logo]);
  assert.deepEqual(entries.map(([, made]) => shown.get(made)), list.children, "it does not say which item is on the page");
  assert.deepEqual(Part.moves, [["out", "copy"], ["in", "frontend"]]);
});

test("a button that differs is put in whole, for what it does may differ too", () => {
  const list = part("UL");
  const row = (word) => ["team-1", part("LI", {}, part("P", {}, "Mina and Aiko"), part("BUTTON", {}, word))];
  StillList.draw(list, [row("Choose")]);
  const [words, button] = list.children[0].children;
  StillList.draw(list, [row("Choose")]);
  assert.equal(list.children[0].children[1], button);
  const next = row("Chosen");
  const made = next[1].children[1];
  StillList.draw(list, [next]);
  assert.equal(list.children[0].children[0], words);
  assert.equal(list.children[0].children[1], made);
});

const NOW = "2026-12-24T12:00:00";
const REQUEST = "A one-page site design, the menu and opening hours copy and a logo for my bakery, by January 21.";
const PACKAGES = [
  {kind: "design", size: "small", label: "One-page site design"},
  {kind: "copy", size: "small", label: "Menu and opening hours copy"},
  {kind: "logo", size: "small", label: "Bakery logo"},
];
const data = Object.fromEntries(["mina", "aiko"].map((handle) => [handle, JSON.parse(readFileSync(new URL(`../../../members/data/${handle}.json`, import.meta.url), "utf8"))]));
const quote = (handle, args) => MemberRules.quote(data[handle], args, Date.parse(NOW));
const plain = (value) => JSON.parse(JSON.stringify(value));
/** Each package's slip on the request: {its label: [state, second line]}. */
const tabs = () => Object.fromEntries($("quest-tabs").children.map((slip) => {
  const [label, words] = slip.children.map((each) => each.textContent);
  return [label, [slip.getAttribute("data-state"), words]];
}));

/** A round in which Mina's and Aiko's agents answer when they are let, and only take their first package. */
async function asking() {
  const open = {};
  App.fixedNow = NOW;
  App.page.round = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  App.page.language = new AskedLanguage();
  VisitorWords.heard(REQUEST);
  await DeskHarness.call("set_request", {request: REQUEST});
  assert.equal((await DeskHarness.call("set_work_packages", {packages: PACKAGES})).result.ok, true);
  App.page.calls = {
    problem: () => null,
    forget: () => {},
    ask: (list) => list.map((member) => new Promise((resolve) => {
      const [first, ...rest] = App.page.round.memberOf(member.handle).packages;
      const figures = quote(member.handle, {packageId: first, size: "small", deadline: App.page.deadline});
      open[member.handle] = () => resolve({ok: true, text: `TAKES: ${first}\nDECLINES: ${rest.join(", ") || "none"}\nCONDITIONS: none\n${figures.priceDisplay}, done ${figures.earliestFinish.date}.`});
    })),
    read: async (member, name, args) => ({
      ok: true,
      result: plain(name === "get_profile" ? MemberRules.profile(data[member.handle], member.siteUrl, Date.parse(NOW)) : quote(member.handle, args)),
    }),
  };
  App.page.findCandidates();
  App.page.selected = [{handle: "mina", kinds: ["design", "logo"]}, {handle: "aiko", kinds: ["copy"]}];
  App.page.renderAsk();
  assert.equal(App.page.askSelected().ok, true);
  return open;
}

/** Wait until the page shows a member's answer. */
async function until(handle) {
  for (let i = 0; i < 200 && !["stands", "declined"].includes(App.page.round.memberOf(handle).status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(App.page.round.memberOf(handle).status, "stands");
}

test.afterEach(() => {
  App.page.calls = null;
  App.page.round = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.fixedNow = null;
});

test("the board draws its cards, slips, packages and teams as lists that stay still", async () => {
  const draw = StillList.draw;
  const drawn = [];
  StillList.draw = (list, entries) => {
    drawn.push([list, entries.map(([key]) => key)]);
    return draw(list, entries);
  };
  const keys = (id) => [...new Set(drawn.filter(([list]) => list === $(id)).map(([, each]) => each.join(", ")))];
  try {
    const open = await asking();
    const kinds = App.page.packages.map((item) => item.kind).join(", ");
    assert.equal(keys("package-list").at(-1), kinds);
    drawn.length = 0;
    open.mina();
    await until("mina");
    open.aiko();
    await until("aiko");
    await App.page.finished;
    const round = App.page.round.id;
    assert.deepEqual(keys("answer-list"), [`${round} mina, ${round} aiko`], "a card is another one after an answer");
    // A slip changes for another only when its package is taken, or nobody took it.
    assert.deepEqual(keys("quest-tabs"), ["design open, logo open, copy open", "design taken, logo nobody, copy open", "design taken, logo nobody, copy taken"]);
    drawn.length = 0;
    const [option] = App.page.round.teams.options;
    assert.equal(App.page.chooseTeamOption(option.id).ok, true);
    assert.equal(keys("team-options").length, 1);
    assert.ok(keys("team-options")[0].startsWith(`${round} ${option.id}`));
  } finally {
    StillList.draw = draw;
  }
});

test("a package's slip has its second line from the start, and says nobody took it only when nobody can", async () => {
  const open = await asking();
  const [design, copy, logo] = PACKAGES.map(({label}) => label);
  assert.deepEqual(tabs(), {[design]: ["open", "Still asking…"], [copy]: ["open", "Still asking…"], [logo]: ["open", "Still asking…"]});
  open.aiko();
  await until("aiko");
  assert.deepEqual(tabs(), {[design]: ["open", "Still asking…"], [copy]: ["taken", "Aiko takes it"], [logo]: ["open", "Still asking…"]});
  open.mina();
  await until("mina");
  await App.page.finished;
  assert.deepEqual(tabs(), {[design]: ["taken", "Mina takes it"], [copy]: ["taken", "Aiko takes it"], [logo]: ["nobody", "Nobody took it."]});
});

test("while members answer, only the number changes in what stands over the answers", async () => {
  const open = await asking();
  const line = () => $("answers-status").textContent;
  const seen = [line()];
  open.aiko();
  await until("aiko");
  seen.push(line());
  open.mina();
  await until("mina");
  await App.page.finished;
  seen.push(line());
  assert.deepEqual(seen, ["0 of 2 answered.", "1 of 2 answered.", "2 of 2 answered, each from its own site."]);
  // With the page's limit, which this test's own connector has none of. The recorded run's line, and
  // one with the visitor's shop, are as long before as after too.
  const state = {status: "asking", asked: 3, answered: 1, noAnswer: ["Pia Lund"], answers: [{status: "stands", name: "Mina Park"}]};
  assert.equal(App.answersStatus(state, 90), "1 of 3 answered. Each has 90 seconds.");
  assert.equal(App.answersStatus(state, 90, true), "1 of 3 answered. Replayed faster; each is checked against its own site now.");
  assert.equal(App.answersStatus({...state, answers: [{status: "stands", name: "Demo Shop", yours: true}]}, 90), "1 of 3 answered. Members answer from their own sites, your shop from this browser.");
  // A slip that is torn off has the sides and the foot of one that hangs, so its words have the
  // same lines: 5 + 6 art pixels of frame over and under, 4 and 6 at its sides with 2 of padding.
  const css = readFileSync(new URL("../board-world.css", import.meta.url), "utf8");
  assert.match(css, /#desk \.quest-tabs > li\[data-state="taken"\] \{[^}]*padding: calc\(7 \* var\(--u\)\) calc\(8 \* var\(--u\)\) calc\(4 \* var\(--u\)\) calc\(6 \* var\(--u\)\);/);
});
