// The words on the tally stick (js/tally-fit.js): the way they stand is chosen by the room they have,
// never by a window width or a discount, and again whenever that room changes. A browser measures the
// real sheet (design/quest-board/p8-agreement-fit/sweep.mjs); here the same choice is made on a model
// of the sheet: the stick's own arithmetic and the words' measured widths.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { TallyFit } from "../js/tally-fit.js";

const CSS = readFileSync(new URL("../board-world.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const STEP = readFileSync(new URL("../js/settle-step.js", import.meta.url), "utf8");
const line = (left, top, width, height, amount = false) => ({left, right: left + width, top, bottom: top + height, amount});

/**
 * A sheet's figure as the style sheet lays it out: its room in CSS pixels, the size of an art pixel,
 * the cut and the string in notches, and how wide each mark's words are, in ems of the words' size
 * (Atkinson, measured in Chromium; two lines are balanced).
 */
class Sheet {
  static EMS = {public: [12.1, 6.6], cut: [20.2, 10.8, 7.3], need: [13.1, 6.9], wax: [20.4, 11.8, 8.3]};
  static AMOUNT = {public: 3.05, need: 3.05, cut: 5};

  constructor({room, unit, cut, need, font = 15}) {
    Object.assign(this, {room, unit, cut, need, font, wide: room > 420});
  }

  see(way, low) {
    const {room, unit: u, cut, need, font} = this;
    const [stick, words] = way.split(" ");
    const large = stick === "stick-l" && this.wide;
    const cell = {"stick-l": large ? 32 : 20, "stick-m": 20, "stick-s": 14, "stick-xs": 8}[stick] * u;
    const cap = (large ? 8 : 6) * u;
    const long = Math.min((cut + 6) * cell, Math.floor((room - 2 * cap) / cell) * cell) + 2 * cap;
    const at = cap + cut * cell;
    const string = cap + Math.round((need * cell) / u) * u;
    const size = (name, max) => Sheet.EMS[name].map((em) => em * font).find((width) => width <= max) ?? Infinity;
    const lines = (name, left, top, max) => {
      const width = size(name, max);
      const many = width === Infinity ? 9 : Sheet.EMS[name].findIndex((em) => em * font === width) + 1;
      return Array.from({length: many}, (_, i) => line(left(Math.min(width, 9999)), top + i * 17, Math.min(width, 9999), 17));
    };
    const amount = (name, left, top) => line(left, top, Sheet.AMOUNT[name] * (name === "cut" ? 24 : 19), 24, true);
    const [over, under] = [100, 200];
    const marks = {};
    const two = words === "words-two";
    if (words === "words-one" || two) {
      marks.public = [amount("public", 0, over), ...lines("public", () => 0, over + 24, two ? 7 * font : Infinity)];
      const most = two ? 7 * font : Infinity;
      const width = Math.max(string - 3 * u, two ? 5.2 * font : size("need", most));
      const needed = low && two ? Math.max(width, Math.min(7 * font, at - 4 * u)) : width;
      const top = under + (low ? 8 : 3) * u;
      marks.need = [line(needed - Sheet.AMOUNT.need * 19, top, Sheet.AMOUNT.need * 19, 24, true), ...lines("need", (w) => needed - w, top + 24, Math.min(most, needed))];
    } else {
      marks.public = [line(0, 40, (Sheet.AMOUNT.public * 19) + 3 * u + size("public", Infinity), 24)];
      const wide = Sheet.AMOUNT.need * 19 + 3 * u + size("need", Infinity);
      marks.need = [line(Math.max(0, Math.min(string - 3 * u, room) - wide), 300, Math.min(wide, room), 24)];
    }
    if (words === "words-end") {
      const end = at - 3 * u;
      marks.cut = [line(end - Sheet.AMOUNT.cut * 24, over - 20, Sheet.AMOUNT.cut * 24, 30, true), ...lines("cut", (w) => end - w, over + 24, end)];
      marks.wax = lines("wax", (w) => long - w, under + 8 * u, 13.25 * font);
    } else {
      const left = at + 3 * u;
      marks.cut = [amount("cut", left, over), ...lines("cut", () => left, over + 30, words === "words-one" ? Infinity : room - left)];
      const wax = long - at - u;
      const more = two ? Math.max(4 * u, 8) : (words === "words-rows" ? 24 : 0);
      marks.wax = lines("wax", (w) => at + u + (wax - w) / 2, under + 8 * u, wax + 2 * more);
    }
    return {
      room: {left: 0, right: room, top: 0, bottom: 400},
      marks: marks,
      ends: {left: string - 3 * u, right: string + 6 * u, top: under - 3 * u, bottom: under + 6 * u},
      past: Math.floor((long - at - u) / cell),
    };
  }
}

test("every discount has a way in which every word has its room, whatever the room and the art pixel", () => {
  let cases = 0;
  const used = new Set();
  for (const [unit, from, to, font] of [[1, 250, 340, 13], [4 / 3, 290, 380, 13], [5 / 3, 350, 400, 13], [2, 430, 1100, 15], [2.4, 620, 1100, 15], [3, 560, 1500, 15], [4, 1000, 2200, 15]]) {
    for (let room = from; room <= to; room += 10) {
      for (let cut = 1; cut <= 9; cut += 1) {
        for (const need of [0, cut / 2, cut - 0.12]) {
          const sheet = new Sheet({room, unit, cut, need, font});
          const chosen = TallyFit.choose((way, low) => sheet.see(way, low));
          assert.equal(chosen.wrong, "", `${cut * 2.5}% in ${room} px at ${unit}: ${chosen.way}`);
          const seen = sheet.see(chosen.way, chosen.low);
          assert.ok(seen.past >= TallyFit.WAX);
          used.add(chosen.way);
          cases += 1;
        }
      }
    }
  }
  assert.ok(cases > 9000, `${cases} cases`);
  assert.ok(used.size >= 6, [...used].join());
});

test("the recorded run's sheet at the video's window keeps the large stick and its words in one line", () => {
  const sheet = new Sheet({room: 836, unit: 2.4, cut: 4, need: 3.29});
  assert.deepEqual(TallyFit.choose((way, low) => sheet.see(way, low)), {way: "stick-l words-one", low: false, wrong: ""});
});

test("what is wrong is named: off the paper, on another mark, on the string, too many lines, no wax left", () => {
  const good = {
    room: {left: 0, right: 500, top: 0, bottom: 200},
    marks: {public: [line(0, 0, 100, 20)], cut: [line(150, 0, 200, 20)], need: [line(0, 100, 100, 20)], wax: [line(150, 100, 200, 20)]},
    ends: {left: 110, right: 130, top: 60, bottom: 110}, past: 6,
  };
  const wrong = (marks, more = {}) => TallyFit.wrong("stick-l words-one", {...good, ...more, marks: {...good.marks, ...marks}});
  assert.equal(wrong({}), "");
  assert.equal(wrong({cut: [line(350, 0, 200, 20)]}), "cut off the paper");
  assert.equal(wrong({wax: [line(-9, 100, 200, 20)], need: []}), "wax off the paper");
  assert.equal(wrong({cut: [line(104, 0, 200, 20)]}), "public on cut", "closer than the least air");
  assert.equal(wrong({need: [line(0, 100, 120, 20)]}), "low", "only the cap's words and the string's ends");
  assert.equal(wrong({cut: [line(150, 0, 200, 20), line(150, 20, 100, 20)]}), "cut in too many lines");
  assert.equal(wrong({}, {past: 2}), "wax");
});

test("a figure is fitted in the page: the first way that stands, and the same again from any other", () => {
  const names = new Set(["tally-figure", ...TallyFit.WAYS.at(-1).split(" ")]);
  const figure = {getClientRects: () => [{}], classList: {add: (...more) => more.forEach((name) => names.add(name)), remove: (...less) => less.forEach((name) => names.delete(name))}};
  const look = TallyFit.look;
  try {
    for (const [room, way] of [[836, "stick-l words-one"], [250, null], [836, "stick-l words-one"]]) {
      const sheet = new Sheet({room, unit: 2, cut: 4, need: 3.29});
      TallyFit.look = () => sheet.see([...names].filter((name) => /^stick-/.test(name)).concat([...names].filter((name) => /^words-/.test(name))).join(" "), names.has("is-low"));
      TallyFit.fit(figure);
      if (way) {
        assert.deepEqual([...names].sort(), ["tally-figure", ...way.split(" ")].sort());
      }
      assert.equal([...names].filter((name) => /^(stick|words)-/.test(name)).length, 2, "one stick, one way of words");
    }
    assert.equal(TallyFit.fit({getClientRects: () => []}), null, "a sheet not shown has no room to measure");
  } finally {
    TallyFit.look = look;
  }
});

test("the sheet is fitted before anything plays over it, and whenever its room changes", () => {
  const seen = [];
  class Observer {
    constructor(run) { seen.push(["made"]); this.run = run; }
    observe(node) { seen.push(["on", node]); }
    disconnect() { seen.push(["off"]); }
  }
  const kept = [globalThis.ResizeObserver, globalThis.document];
  globalThis.ResizeObserver = Observer;
  globalThis.document = {fonts: {addEventListener: (name) => seen.push([name])}};
  try {
    const half = {querySelectorAll: (selector) => selector.split(", "), querySelector: () => null};
    TallyFit.watch(half);
    TallyFit.watch(half);
    assert.deepEqual(seen, [["made"], ["loadingdone"], ["off"], ["on", ".chiro-cut"], ["on", ".tally-says"], ["off"], ["on", ".chiro-cut"], ["on", ".tally-says"]]);
  } finally {
    [globalThis.ResizeObserver, globalThis.document] = kept;
    TallyFit.observer = null;
    TallyFit.half = null;
  }
  assert.ok(STEP.indexOf("TallyFit.now();") > 0 && STEP.indexOf("TallyFit.now();") < STEP.indexOf("DealMoment.play("), "fitted before the performance measures it");
  assert.match(STEP, /this\.resultBody\.replaceChildren\(\.\.\.parts\);\n\s+TallyFit\.watch\(chiro\);/);
});

test("the style sheet says what each way means, and no window width chooses one", () => {
  for (const name of TallyFit.CLASSES) {
    assert.ok(CSS.includes(`.${name}`), name);
  }
  assert.doesNotMatch(CSS, /is-tight|is-late/, "the classes chosen by the discount alone are gone");
  // the notches moved closer are the same wood, cut to fourteen art pixels and to eight
  for (const [file, wide] of [["tally-notch-s", 14], ["tally-notch-xs", 8]]) {
    const png = readFileSync(new URL(`../assets/qb/${file}.png`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [wide, 15]);
  }
});
