/**
 * p44: a house pressed on the street is walked into (street/walk.js, street/street.js walkIn()),
 * and the member's page opens on the view the camera stopped at and settles
 * (members/street/walk-in.js). The two sites share no code, so this holds them to the same numbers.
 *
 * Run: node --test tests/walk.test.mjs
 */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import {StreetPanel} from "../js/street-panel.js";
import {MEMBERS} from "../js/directory-data.js";
import {layoutFor} from "../street/layout.js";
import {chooseScale, keepBox, boardBox, signBox} from "../street/scale.js";
import {BACK, MARK, MOUNT, ROWS, TIME, camera, doorstep, near} from "../street/walk.js";
import {projector} from "../street/world.js";
import {StreetView} from "../../../tools/gen-member.mjs";

const ROOT = new URL("../../../", import.meta.url);
const read = (file) => readFile(new URL(file, ROOT), "utf8");
const JS = await read("sites/desk/street/street.js");
const WALK_IN = await read("members/street/walk-in.js");
const WINDOWS = [[1440, 900, 1], [1440, 789, 2], [1366, 641, 1], [1366, 768, 1.25], [1920, 1080, 1], [390, 844, 3], [360, 800, 3], [320, 640, 2]];

/**
 * Run walk-in.js as the browser runs it, on a stand-in page.
 *
 * :param o: {hash, reduced, phone, width, height, ratio}.
 * :return: {root, replaced, moves, listeners, settle()}: the root element, the addresses put in
 *   the bar, the animations started, what the page listens for, and a run of the settling.
 */
function page(o = {}) {
  const moves = [], replaced = [], listeners = [], timers = [];
  const part = (name, box = {}) => ({name, offsetLeft: 0, offsetTop: 0, ...box, animate: (frames, how) => moves.push({name, frames, how})});
  const unit = 2, width = o.width || 1440;
  const view = part("view"), sign = part("sign", {offsetLeft: 100, offsetTop: 124}), back = part("back");
  const front = {querySelector: (q) => ({".street-view": view, ".sign": sign, ".street-link": back})[q], getBoundingClientRect: () => ({left: 0, width, height: 128 * unit})};
  const main = {...part("main"), querySelector: () => front};
  const props = {"--px": `${unit}px`};
  const root = {dataset: {}, clientWidth: width, style: {setProperty: (k, v) => { props[k] = v; }}, props};
  const context = {
    location: {hash: o.hash ?? MARK, pathname: "/", search: ""},
    history: {state: null, replaceState: (state, title, url) => replaced.push(url)},
    matchMedia: (q) => ({matches: q.includes("reduced-motion") ? Boolean(o.reduced) : Boolean(o.phone)}),
    document: {documentElement: root, currentScript: {dataset: {door: "460", doorPhone: "500"}}, querySelector: () => main, addEventListener: (type) => listeners.push(type)},
    getComputedStyle: (el) => (el === root ? {getPropertyValue: (k) => props[k]} : {backgroundPositionX: o.placed || "50%, 0%"}),
    Image: class { decode() { return Promise.resolve(); } },
    innerHeight: o.height || 900, devicePixelRatio: o.ratio || 1,
    setTimeout: (run) => timers.push(run), requestAnimationFrame: () => {}, Promise, Math, Number, String, parseFloat,
  };
  vm.runInNewContext(WALK_IN, context);
  return {root, replaced, moves, listeners, settle: () => timers.forEach((run) => run())};
}

test("both sites stop at the same view: the window is as many art pixels high, each a whole number of device pixels", () => {
  assert.match(WALK_IN, new RegExp(`static ROWS = ${ROWS};`));
  assert.match(WALK_IN, new RegExp(`static MARK = "${MARK}";`));
  assert.deepEqual({...MOUNT}, {...StreetView.MOUNT}, "the iron is at the same point in street.png");
  for (const [width, height, ratio] of WINDOWS) {
    const a = near(height, ratio);
    assert.ok(Math.abs(a * ratio - Math.round(a * ratio)) < 1e-9, `${width}x${height}@${ratio}`);
    assert.ok(a * ROWS >= height - 1e-9 && (a - 1 / ratio) * ROWS < height);
    const p = page({width, height, ratio});
    assert.equal(parseFloat(p.root.props["--near"]), a);
  }
});

test("the page knows its door: the column the street's own houses put it in, on the wide street and a phone's", async () => {
  for (const m of MEMBERS) {
    const html = await read(`sites/members/${m.handle}/index.html`);
    const [, wide, phone] = /<script src="walk-in\.js" data-door="(\d+)" data-door-phone="(\d+)"><\/script>/.exec(html);
    assert.ok(html.indexOf("walk-in.js") < html.indexOf('rel="stylesheet"'), "it runs before the page waits for its styles");
    for (const [mode, column] of [["wide", wide], ["tall", phone]]) {
      const L = layoutFor(mode, StreetPanel.shops(MEMBERS)), {P} = projector(0, 0);
      const house = L.houses.find((h) => h.id === m.handle), sign = L.signs.find((s) => s.handle === m.handle);
      const left = (sign.corner || house.door.face) === "L";
      const iron = Math.round(P(...(left ? [house.x, house.y + house.d] : [house.x + house.w, house.y]))[0]);
      assert.equal(doorstep(P, house, sign).x - iron + MOUNT.x, Number(column), `${m.handle}, ${mode}`);
      assert.ok(Math.abs(Number(column) - MOUNT.x) < 70, "the door is by the sign");
    }
  }
});

test("the camera brings the door to the middle of the window, on whole device pixels, and never past the picture's edge", () => {
  for (const [vw, vh, dpr] of WINDOWS) {
    const mode = vw >= 900 ? "wide" : "tall";
    const L = layoutFor(mode, StreetPanel.shops(MEMBERS));
    const z = chooseScale({vw, vh, dpr, mode, core: L.core, focus: L.focus, top: L.top, keep: keepBox(L), head: boardBox(L), sign: signBox(L)});
    const {P} = projector(...z.cam);
    for (const house of L.houses) {
      const step = doorstep(P, house, L.signs.find((s) => s.handle === house.id));
      const to = camera({vw, vh, dpr, k: z.k, left: 0, top: 0, W: z.W, H: z.H, step});
      const a = z.k * to.scale;
      assert.ok(Math.abs(a - near(vh, dpr)) < 1e-9);
      for (const v of [to.x, to.y]) assert.ok(Math.abs(v * dpr - Math.round(v * dpr)) < 1e-6, `${v} is whole device pixels at ${dpr}`);
      const door = to.x + step.x * a;
      assert.ok(door > vw * 0.2 && door < vw * 0.8, `${house.id} at ${vw}x${vh}: the door is at ${door}`);
      assert.ok(to.x <= 0 && to.x + z.W * a >= vw - 1, `${house.id} at ${vw}x${vh}: the picture covers the window across`);
      assert.ok(to.y <= 0 && to.y + z.H * a >= vh - 1, `${house.id} at ${vw}x${vh}: and down`);
    }
  }
});

test("only a plain press walks: the browser is given the address first and never kept waiting", () => {
  const walkIn = /\nfunction walkIn\([\s\S]*?\n\}\n/.exec(JS)[0];
  assert.match(walkIn, /if \(event\.defaultPrevented \|\| event\.button !== 0 \|\| event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey \|\| !R\) return;/);
  assert.doesNotMatch(walkIn, /preventDefault|location\.(assign|href)|await/, "the press is the browser's");
  assert.ok(walkIn.indexOf("if (still()) return;") < walkIn.indexOf("marked.hash"), "with less motion asked for, the address is the plain one");
  assert.match(walkIn, /setTimeout\(\(\) => \{ link\.href = there; \}\);/, "the link is itself again");
  assert.ok(TIME <= 600 && BACK > TIME * 5);
  // the street is whole before it is left, so the back button finds it as it was
  assert.match(JS, /addEventListener\('pagehide', stepBack\);/);
  assert.match(JS, /walk\.late = setTimeout\(stepBack, BACK\);/);
  assert.match(JS, /if \(st\.shown\) cameBack\(\);/);
});

test("the page opens at the door only when it was walked to, and takes the mark off its address", () => {
  const plain = page({hash: ""});
  assert.deepEqual([plain.replaced, plain.listeners, "walkIn" in plain.root.dataset], [[], [], false]);
  const less = page({reduced: true});
  assert.deepEqual([less.replaced, "walkIn" in less.root.dataset], [["/"], false], "at rest, and the address clean");
  const walked = page();
  assert.deepEqual([walked.replaced, "walkIn" in walked.root.dataset, walked.root.props["--door"]], [["/"], true, "460"]);
  assert.equal(page({phone: true, width: 390}).root.props["--door"], "500");
  assert.doesNotMatch(WALK_IN, /localStorage|sessionStorage|cookie|indexedDB|referrer/, "it keeps nothing");
});

test("it settles from that view to the page at rest in under a second, once", () => {
  for (const placed of ["50%, 0%", "-240px, 0%"]) {
    const p = page({placed});
    p.settle();
    p.settle();
    assert.ok(!("walkIn" in p.root.dataset));
    assert.deepEqual(p.moves.map((m) => m.name), ["main", "view", "sign", "sign", "back"]);
    assert.ok(p.moves.every((m) => m.how.duration < 1000));
    const [main, view] = p.moves;
    const [, x, y, scale] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(view.frames[0].transform).map(Number);
    // 1440 by 900 at 2: seven CSS pixels to an art pixel at the door, the picture's left edge at -240 at rest
    assert.equal(scale, 3.5);
    assert.equal(x + scale * (-240 + 460 * 2), 720, "the door is in the middle of the window");
    assert.equal(Number(/translateY\(([\d.]+)px\)/.exec(main.frames[0].transform)[1]) + y, 0, "and the picture's head at the window's");
    assert.ok([main, view].every((m) => m.frames.at(-1).transform === "none"));
  }
});

test("from the door the roof's edge is out of sight, in a short window too, and the band's picture covers the way back", async () => {
  const css = (await read("members/template/styles.css")).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(css.includes(`[data-walk-in] .street-front { height: calc(${ROWS} * var(--near)); }`), "the band is the door's window high, whatever it is at rest");
  assert.match(css, /\.street-view \{[^}]*height: calc\(\(var\(--street-rows\) \+ var\(--eave-rows\)\) \* var\(--u\)\);/);
  // every window's own band and eave: together never less than the door's window, or the picture ends too soon as it draws back
  const bands = [...css.matchAll(/--street-rows: (\d+);(?:\s*--eave-rows: (\d+);)?/g)].map(([, rows, eave = 18]) => [Number(rows), Number(eave)]);
  assert.ok(bands.length === 3 && bands.every(([rows, eave]) => rows + eave >= ROWS), JSON.stringify(bands));
  const p = page();
  p.settle();
  assert.equal(Number(/translateY\(([\d.]+)px\)/.exec(p.moves[0].frames[0].transform)[1]), ROWS * 7 - 128 * 2, "the room starts under the window's foot");
});

test("a phone's page opens on the house as a phone's street has it", async () => {
  const css = await read("members/template/styles.css");
  assert.match(css, /@media \(max-width: 899px\) \{\s*\/\*[^*]*\*\/\s*\.member-page:is\([^)]*\) \{ --street-picture: url\("street-phone\.png"\); \}/);
  for (const m of MEMBERS) {
    const [wide, phone] = await Promise.all(["street.png", "street-phone.png"].map((name) => readFile(new URL(`sites/members/${m.handle}/${name}`, ROOT))));
    for (const png of [wide, phone]) assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [StreetView.SIZE.width, StreetView.SIZE.height]);
    assert.notDeepEqual(wide, phone);
  }
  // a shop made on the desk has neither: no house on the street to walk into
  assert.doesNotMatch(await read("sites/desk/js/shop-site-template.js"), /street-phone\.png\\" media|walk-in\.js\\" data-door/);
});
