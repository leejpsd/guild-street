// Checks the street's empty lot (T28, part B; design/t28/README.md, section 4.1):
// - the lot's states and inputs (js/lot-control.js): pointing, focus, a press, the hybrid touch
//   (a first touch on the plot previews with a button, a touch on the sign goes), Escape, a
//   touch elsewhere; the preview's rise and fall;
// - the way into the shop view: the camera and the colour, and "go" at 300ms on the same clock;
// - the build: only startReturn() starts it, and only js/lot-link.js calls that, on the shop's
//   "open" event from this tab; its frames, camera, colour, dust and events at the spec's
//   moments; the sign "<name> / in this browser"; the card;
// - a reload, a save, a removal and another tab's change: the house or the empty lot, no build;
// - reduced motion: the preview at once, the shop view at once, the end state of the build;
// - the card's words in a live and a recorded run, and that part B offers no job (part C);
// - your house's sprites (street/lot.js): one storey, smaller than every member's shop, the
//   only shingled roof, every frame the same size and anchor; the street paints it as a shop;
//   building it moves no tree, and no tree stands in front of a shop's door (p44);
// - the markup and the styles.
// The lot's behaviour in a browser (the canvas, the camera, focus, touch, the three widths) is
// checked by qa/dev-t28b/shoot.mjs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PAGE_HTML } from "./site_harness.mjs";
import { LotControl } from "../js/lot-control.js";
import { LotLink } from "../js/lot-link.js";
import { MemberRules } from "../js/member-rules.js";
import { MyShop } from "../js/my-shop.js";
import { ShopData } from "../js/shop-data.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";
import { houseSprites, plotOutline, yoursHouse } from "../street/lot.js";
import { layoutFor } from "../street/layout.js";
import { boardBox, chooseScale, keepBox, signBox } from "../street/scale.js";
import { COLORS, paintMarket, projector } from "../street/world.js";

MemberRules.fixedToday = "2026-12-15";
const B = LotControl.BUILD;
const NOOR = {name: "Noor Haddad"};

/**
 * A lot with no shop yet; still() says whether reduced motion is asked for.
 */
function emptyLot(options = {}) {
  return new LotControl({still: () => Boolean(options.still), recorded: options.recorded});
}

/**
 * Valid member data for the design's example visitor (tests/shop.test.mjs has the same form).
 */
function shopData(name = NOOR.name) {
  const form = {
    ...ShopData.defaults({timeZone: "Europe/Lisbon", languages: ["en-GB", "pt-PT"]}),
    name: name, headline: "Websites for small shops and cafes", location: "Lisbon", works: [{kind: "design", small: "8", standard: "18", large: "40"}],
    rate: "55", weeklyHours: "25", rules: [""], roles: "Web designer", skills: "Web design",
  };
  const {data, problems} = ShopData.check(form, "noorhaddad");
  assert.deepEqual(problems, []);
  return data;
}

/**
 * A Storage stand-in.
 */
class StubStorage {
  constructor() {
    this.items = new Map();
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    this.items.set(key, String(value));
  }

  removeItem(key) {
    this.items.delete(key);
  }
}

/**
 * A lot, views and shop view that write down what was asked of them.
 */
function stage() {
  const calls = [];
  const lot = {
    returnAndBuild: (shop) => calls.push(["build", shop]),
    setShop: (shop) => calls.push(["setShop", shop]),
    rest: () => calls.push(["rest"]),
  };
  const views = {show: (view, push, options) => calls.push(["show", view, push, options || null])};
  const shopView = {focusTitle: () => calls.push(["focusTitle"])};
  return {calls, lot, views, shopView};
}

test("the lot's timings are the spec's (README 4.1)", () => {
  assert.deepEqual([LotControl.RISE, LotControl.FALL, LotControl.LIFT], [200, 120, 6]);
  assert.deepEqual([LotControl.LEAVE, LotControl.VEIL_IN, LotControl.GO_AT, LotControl.RETURN, LotControl.PULL], [280, 120, 300, 160, 360]);
  assert.deepEqual({...B}, {footings: 90, frame: 360, walls: 640, done: 920, lit: 1040, pull: 1040, sign: 1400, note: 1580, end: 1800});
  assert.deepEqual([LotControl.GHOST, LotControl.FIRM, LotControl.ZOOM, LotControl.GRACE, LotControl.DUST], [0.8, 0.82, 1.45, 260, 420]);
  // From the street coming back to the card: 0.16s of colour, then 1.58s; about 1.8s in all.
  assert.equal(LotControl.RETURN + B.note, 1740);
  assert.equal(LotControl.RETURN + B.end, 1960);
});

test("pointing at the empty lot raises the preview and the tag; leaving fades it", () => {
  const lot = emptyLot();
  assert.equal(lot.state, "empty");
  assert.deepEqual(lot.signView(), {kind: "link", who: "Open a shop", href: "#shop", hover: false});
  let look = lot.look(0);
  assert.deepEqual([look.alpha, look.tag, look.go, look.scale, look.veil, look.frame], [0, false, false, 1, null, null]);
  lot.enter("mouse", 1000);
  assert.equal(lot.state, "preview");
  assert.equal(lot.signView().hover, true);
  // It rises 6 art pixels as it fades in, over 200ms (ease-out).
  look = lot.look(1000);
  assert.deepEqual([look.alpha, look.dy, look.tag], [0, 6, true]);
  look = lot.look(1100);
  assert.ok(look.alpha > 0.6 && look.alpha < 0.8 && look.dy > 0 && look.dy < 1, JSON.stringify(look));
  look = lot.look(1200);
  assert.deepEqual([look.alpha, look.dy], [0.8, 0]);
  assert.ok(look.plot > 0.99, "The plot's outline shows with the preview.");
  // It leaves faster than it came: 120ms, from where it was.
  lot.leave("mouse", 1300);
  assert.equal(lot.state, "empty");
  assert.equal(lot.look(1300).tag, false);
  assert.ok(Math.abs(lot.look(1360).alpha - 0.4) < 1e-9);
  assert.equal(lot.look(1420).alpha, 0);
  // Leaving half-way up fades from half-way.
  lot.enter("pen", 2000);
  lot.leave("pen", 2100);
  assert.ok(lot.look(2100).alpha < 0.8 && lot.look(2100).alpha > 0.6);
});

test("pressing firms the preview; a click on the plot or the sign goes", () => {
  const lot = emptyLot();
  lot.enter("mouse", 0);
  lot.down("mouse");
  assert.equal(lot.pressed, true);
  let look = lot.look(300);
  assert.deepEqual([look.alpha, look.dy], [0.82, 1]);
  lot.up();
  assert.equal(lot.pressed, false);
  assert.equal(lot.clickPlot(310), "go");
  assert.equal(lot.clickSign(), "go");
  // Nothing pointed at, no press.
  const other = emptyLot();
  other.down("mouse");
  assert.equal(other.pressed, false);
});

test("keyboard: only visible focus on the sign shows the preview; blur and Escape take it away", () => {
  const lot = emptyLot();
  lot.focusSign(false, 0);
  assert.equal(lot.state, "empty", "A mouse's focus showed the preview.");
  lot.focusSign(true, 0);
  assert.equal(lot.state, "preview");
  assert.equal(lot.look(250).tag, true);
  lot.blurSign(300);
  assert.equal(lot.state, "empty");
  // Escape hides the tag and the preview, and focus stays where it is.
  lot.focusSign(true, 400);
  assert.equal(lot.escape(450), false);
  assert.equal(lot.state, "empty");
  assert.equal(lot.look(450).tag, false);
  assert.equal(lot.look(600).alpha, 0);
  // Enter on the sign is its click.
  assert.equal(lot.clickSign(), "go");
});

test("touch is hybrid: a first touch on the plot previews with a button, a touch on the sign goes", () => {
  const lot = emptyLot();
  // A touch has no hover: entering and pressing change nothing.
  lot.enter("touch", 0);
  lot.down("touch");
  assert.deepEqual([lot.state, lot.pressed], ["empty", false]);
  // The first touch on the plot arms it: the preview, and "Build your shop here" as a button, no tag.
  assert.equal(lot.clickPlot(10), "arm");
  assert.equal(lot.state, "armed");
  assert.equal(lot.signView().hover, false, "The sign is underlined while armed.");
  let look = lot.look(300);
  assert.deepEqual([look.alpha, look.go, look.tag], [0.8, true, false]);
  // Leaving (a touch's pointerleave) does not take it back.
  lot.leave("touch", 320);
  assert.equal(lot.state, "armed");
  // A second touch on the plot goes, and so does the button.
  lot.down("touch");
  assert.equal(lot.clickPlot(400), "go");
  assert.equal(lot.clickGo(), "go");
  // A touch elsewhere takes it back.
  lot.outside(500);
  assert.equal(lot.state, "empty");
  assert.equal(lot.look(500).go, false);
  // Escape does too.
  lot.down("touch");
  lot.clickPlot(600);
  lot.escape(610);
  assert.equal(lot.state, "empty");
  // A touch on the sign goes at once: a labelled control does what it says.
  const sign = emptyLot();
  sign.down("touch");
  assert.equal(sign.clickSign(), "go");
});

test("into the lot: the camera moves in, the colour comes up, the shop view at 300ms", () => {
  const lot = emptyLot();
  lot.enter("mouse", 0);
  assert.equal(lot.startLeave(1000), "later");
  assert.equal(lot.state, "leaving");
  assert.equal(lot.startLeave(1010), null, "A second press started it again.");
  let look = lot.look(1000);
  assert.deepEqual([look.scale, look.veil, look.alpha, look.dy, look.tag, look.go], [1, 0, 0.82, 1, false, false]);
  // ease-in to 1.45 over 280ms; the colour over the last 120ms
  assert.ok(Math.abs(lot.look(1140).scale - (1 + 0.45 * 0.25)) < 1e-9);
  assert.equal(lot.look(1160).veil, 0);
  assert.ok(Math.abs(lot.look(1220).veil - 0.5) < 1e-9);
  assert.deepEqual([lot.look(1280).scale, lot.look(1280).veil], [1.45, 1]);
  // Inputs wait while it moves.
  assert.equal(lot.clickPlot(1100), null);
  lot.leave("mouse", 1100);
  assert.equal(lot.state, "leaving");
  assert.deepEqual(lot.step(1299), []);
  assert.deepEqual(lot.step(1300), ["go"]);
  assert.deepEqual(lot.step(1400), [], "The view changed twice.");
  // The shop view took its place: the lot is at rest.
  lot.rest();
  assert.deepEqual([lot.state, lot.seq, lot.look(1500).alpha, lot.look(1500).scale, lot.look(1500).veil], ["empty", null, 0, 1, null]);
});

test("the build runs only from startReturn(): frames, camera, colour, dust and events at the spec's moments", () => {
  const lot = emptyLot();
  // Nothing else builds: pointing, clicking, stepping the clock.
  lot.enter("mouse", 0);
  lot.clickPlot(10);
  for (const t of [100, 1000, 5000]) {
    assert.deepEqual(lot.step(t), []);
    assert.equal(lot.look(t).frame, null);
  }
  assert.equal(lot.built, false);
  // Back from "Open my shop": still close on the lot, under the colour, until the street is drawn.
  assert.deepEqual(lot.startReturn(NOOR, null), []);
  assert.equal(lot.state, "returning");
  assert.deepEqual(lot.step(10000), [], "The clock ran before the street was drawn.");
  let look = lot.look(10000);
  assert.deepEqual([look.scale, look.veil, look.alpha], [1.45, 1, 0.82]);
  lot.setStart(0);
  assert.ok(Math.abs(lot.look(80).veil - 0.5) < 1e-9);
  assert.deepEqual(lot.step(159), []);
  assert.deepEqual(lot.step(160), ["build"]);
  assert.equal(lot.state, "building");
  const at = (e) => lot.look(160 + e);
  // The preview fades over the first 140ms; four frames swap at once, then the windows light.
  assert.deepEqual([at(0).alpha, at(0).veil, at(0).frame], [0.82, null, null]);
  assert.equal(at(140).alpha, 0);
  assert.deepEqual([89, 90, 359, 360, 639, 640, 919, 920, 1039, 1040].map((e) => at(e).frame),
    [null, "footings", "footings", "frame", "frame", "walls", "walls", "full", "full", "lit"]);
  // The camera holds at 1.45 until 1040, then pulls back (ease-out) to 1 at 1400.
  assert.deepEqual([at(0).scale, at(1040).scale, at(1400).scale], [1.45, 1.45, 1]);
  assert.ok(at(1220).scale > 1 && at(1220).scale < 1.1);
  // Dust: two puffs where each frame lands, one at the door; each 420ms, small, big, small.
  assert.deepEqual(at(90).dust.map((d) => [d.where, d.size]), [["left", 1]]);
  assert.deepEqual(at(130).dust.map((d) => [d.where, d.size]), [["left", 1], ["right", 1]]);
  assert.deepEqual(at(90 + 210).dust.map((d) => d.size), [2, 2]);
  assert.deepEqual(at(980).dust.map((d) => [d.where, Math.round(d.q * 420)]), [["left", 340], ["right", 310], ["left", 60], ["right", 30], ["door", 0]]);
  assert.equal(LotControl.PUFFS.length, 9);
  assert.deepEqual(at(1800).dust, []);
  // 1400: the house stands, the sign is hung with the name and no address.
  assert.deepEqual(lot.step(160 + 1399), []);
  assert.deepEqual(lot.step(160 + 1400), ["finish"]);
  assert.equal(lot.built, true);
  assert.equal(at(1400).frame, null, "The frame was drawn over the painted house.");
  assert.deepEqual(lot.signView(), {kind: "button", who: "Noor Haddad", dom: "in this browser", label: "Noor Haddad, your shop, in this browser", expanded: false, hover: false});
  assert.equal(lot.streetLabel(), "The street: four shops, each on its own site; your shop, in this browser; and Tally House, the arbiter, at the end");
  assert.equal(lot.cardView(), null);
  // 1580: the card says so; 1800: the end.
  assert.deepEqual(lot.step(160 + 1580), ["note"]);
  assert.deepEqual(lot.cardView(), {kind: "note", title: "Your shop is open in this browser", line: false, how: false, recorded: false, cant: false, job: null, online: null, edit: true, ownAi: false, close: true});
  assert.equal(lot.signView().expanded, true);
  assert.deepEqual(lot.step(160 + 1800), ["end"]);
  assert.deepEqual([lot.seq, lot.state], [null, "built"]);
  assert.deepEqual(lot.step(10000), []);
});

test("a build seen only long after (the street was hidden during it) ends without the card", () => {
  const lot = emptyLot();
  lot.startReturn(NOOR, 0);
  assert.deepEqual(lot.step(160), ["build"]);
  assert.deepEqual(lot.step(60000), ["finish", "end"]);
  assert.deepEqual([lot.built, lot.card], [true, null]);
  // One step that passes everything in time still shows the card.
  const quick = emptyLot();
  quick.startReturn(NOOR, 0);
  assert.deepEqual(quick.step(160), ["build"]);
  assert.deepEqual(quick.step(160 + 1900), ["finish", "note", "end"]);
});

test("reduced motion: the preview at once, the shop view at once, the build's end state", () => {
  const lot = emptyLot({still: true});
  lot.enter("mouse", 500);
  assert.deepEqual([lot.look(500).alpha, lot.look(500).dy], [0.8, 0]);
  lot.leave("mouse", 600);
  assert.equal(lot.look(600).alpha, 0);
  assert.equal(lot.startLeave(700), "now");
  assert.deepEqual([lot.seq, lot.state], [null, "empty"]);
  // Back from "Open my shop": the house, its sign and the card, at once; nothing moves.
  assert.deepEqual(lot.startReturn(NOOR, null), ["finish", "note"]);
  const look = lot.look(800);
  assert.deepEqual([lot.built, lot.seq, look.scale, look.veil, look.frame, look.alpha, look.dust.length], [true, null, 1, null, null, 0, 0]);
  assert.equal(lot.cardView().title, "Your shop is open in this browser");
  assert.equal(lot.signView().who, "Noor Haddad");
});

test("the card: live and recorded, just built and later; part B offers no job", () => {
  const W = LotControl.WORDS;
  assert.deepEqual([W.note, W.card, W.line, W.recorded, W.edit, W.where], [
    "Your shop is open in this browser", "Your shop", "Only you see it on this street.",
    "No AI model runs here now, so it can't be asked yet.", "Edit your shop", "in this browser",
  ]);
  // Part B: the shop is not a candidate on the board yet, so no job and no "Use your own AI".
  for (const recorded of [false, true]) {
    for (const kind of ["note", "card"]) {
      const view = LotControl.cardFor({kind: kind, recorded: recorded, askable: false, pinned: kind === "note"});
      assert.equal(view.job, null);
      assert.equal(view.ownAi, false);
      assert.equal(view.edit, true);
    }
  }
  // A recorded run: the no-model line, just built and later alike (T28 fix N1).
  assert.deepEqual(LotControl.cardFor({kind: "note", recorded: true, askable: false, pinned: true}),
    {kind: "note", title: W.note, line: false, how: false, recorded: true, cant: false, job: null, online: null, edit: true, ownAi: false, close: true});
  assert.deepEqual(LotControl.cardFor({kind: "card", recorded: true, askable: false, pinned: false}),
    {kind: "card", title: W.card, line: true, how: false, recorded: true, cant: false, job: null, online: null, edit: true, ownAi: false, close: false});
  assert.deepEqual(LotControl.cardFor({kind: "card", recorded: false, askable: false, pinned: false}).recorded, false);
  assert.deepEqual(LotControl.cardFor({kind: "note", recorded: false, askable: false, pinned: true}).recorded, false);
  // Part C turns askable on: the spec's buttons.
  assert.equal(LotControl.cardFor({kind: "note", recorded: false, askable: true}).job, "Put your shop on a job");
  assert.deepEqual(LotControl.cardFor({kind: "note", recorded: true, askable: true}),
    {kind: "note", title: W.note, line: false, how: false, recorded: true, cant: false, job: "See your shop on the board", online: null, edit: false, ownAi: true, close: false});
  // T28 fix N1: the card later, in a recorded run, has the no-model line and "Use your own AI"
  // too, and "Edit your shop" stays (README 4.1, 4.8).
  assert.deepEqual(LotControl.cardFor({kind: "card", recorded: true, askable: true}),
    {kind: "card", title: W.card, line: true, how: false, recorded: true, cant: false, job: "See your shop on the board", online: null, edit: true, ownAi: true, close: false});
  assert.deepEqual(LotControl.cardFor({kind: "card", recorded: false, askable: true}),
    {kind: "card", title: W.card, line: true, how: true, recorded: false, cant: false, job: "Put your shop on a job", online: null, edit: true, ownAi: false, close: false});
  // A recorded build says so on its card.
  const lot = emptyLot({still: true, recorded: true});
  lot.startReturn(NOOR, null);
  assert.equal(lot.cardView().recorded, true);
});

test("your house later: pointing or focus shows the card, a click pins it, Escape and a touch elsewhere close it", () => {
  const lot = new LotControl({shop: NOOR});
  assert.deepEqual([lot.built, lot.state, lot.card], [true, "built", null]);
  // Pointing at the house: the card, unpinned; leaving: the page waits GRACE ms, then it closes.
  lot.enter("mouse", 0);
  assert.deepEqual(lot.cardView(), {kind: "card", title: "Your shop", line: true, how: false, recorded: false, cant: false, job: null, online: null, edit: true, ownAi: false, close: false});
  assert.equal(lot.signView().hover, true);
  assert.equal(lot.leave("mouse", 10), true);
  lot.enter("mouse", 100);
  lot.grace(false);
  assert.ok(lot.card, "The card closed while the pointer was on it.");
  lot.leave("mouse", 200);
  lot.grace(true);
  assert.ok(lot.card, "The card closed while it held focus.");
  lot.grace(false);
  assert.equal(lot.card, null);
  // Keyboard: visible focus on the sign opens it; Escape closes it and focus goes back to the sign.
  lot.focusSign(true, 300);
  assert.ok(lot.card);
  assert.equal(lot.escape(310), true);
  assert.equal(lot.card, null);
  assert.equal(lot.escape(320), false);
  // A click on the house or its sign pins it (with Close); the sign again closes it.
  lot.blurSign(330);
  assert.equal(lot.clickPlot(400), "card");
  assert.deepEqual([lot.card.pinned, lot.cardView().close], [true, true]);
  assert.equal(lot.leave("mouse", 410), false, "A pinned card waited to close.");
  lot.enter("mouse", 420);
  assert.equal(lot.card.pinned, true, "Pointing unpinned it.");
  assert.equal(lot.clickSign(), "close");
  assert.equal(lot.clickSign(), "card");
  lot.outside(500);
  assert.equal(lot.card, null);
  // Built, nothing goes to the shop view by itself and no preview shows.
  assert.equal(lot.look(600).alpha, 0);
  assert.equal(lot.look(600).tag, false);
});

test("a reload, a save, a removal: the house or the empty lot, with no build", () => {
  // A reload with a shop kept: the house stands, lit, its sign up; no build, no card.
  const reload = new LotControl({shop: NOOR});
  assert.deepEqual([reload.built, reload.seq, reload.card, reload.look(0).frame], [true, null, null, null]);
  assert.equal(reload.signView().who, "Noor Haddad");
  // A save renames the sign; nothing moves.
  reload.setShop({name: "Noor H."});
  assert.deepEqual([reload.built, reload.seq, reload.signView().who], [true, null, "Noor H."]);
  // Removed: the empty lot, "Open a shop", no animation.
  reload.setShop(null);
  assert.deepEqual([reload.built, reload.state, reload.seq, reload.card, reload.signView().kind], [false, "empty", null, null, "link"]);
  assert.equal(reload.streetLabel(), "The street: four shops, each on its own site, and Tally House, the arbiter, at the end");
  // Removed during the build: it stops.
  const during = emptyLot();
  during.startReturn(NOOR, 0);
  during.step(500);
  during.setShop(null);
  assert.deepEqual([during.built, during.seq, during.step(5000)], [false, null, []]);
  // Another tab opened one while this one was at rest: the house, no build.
  const other = emptyLot();
  other.setShop(NOOR);
  assert.deepEqual([other.built, other.seq, other.card], [true, null, null]);
});

test("the build starts only on the shop's own \"open\" from this tab (js/lot-link.js)", () => {
  const {calls, lot, views, shopView} = stage();
  const pending = [];
  const local = new StubStorage();
  const shop = new MyShop({local: local});
  new LotLink({shop: shop, lot: lot, views: views, shopView: shopView, later: (fn) => pending.push(fn)}).connect();
  // On the page's start, the lot gets the kept shop, or none.
  assert.equal(LotLink.shopOf(shop.record()), null);
  // "Open my shop": nothing happens until the shop view has finished with the event.
  shop.open(shopData());
  assert.deepEqual(calls, []);
  assert.equal(pending.length, 1);
  pending.shift()();
  // Then the street, with no scroll to the top, and the build with the shop's name.
  assert.deepEqual(calls, [["show", "street", true, {scroll: false}], ["build", {name: "Noor Haddad"}]]);
  calls.length = 0;
  // A reload: the kept shop, so the house stands from the start, and no "open" fires.
  const reloaded = new MyShop({local: local});
  assert.deepEqual(LotLink.shopOf(reloaded.record()), {name: "Noor Haddad"});
  new LotLink({shop: reloaded, lot: lot, views: views, shopView: shopView, later: (fn) => pending.push(fn)}).connect();
  assert.deepEqual([calls, pending], [[], []]);
  // Save: the sign is renamed; no build, no view change.
  shop.save({...shopData("Noor H.")});
  assert.deepEqual(calls, [["setShop", {name: "Noor H."}]]);
  calls.length = 0;
  // Remove: the empty lot.
  shop.remove();
  assert.deepEqual(calls, [["setShop", null]]);
  calls.length = 0;
  // Another tab opens one: drawn, never built here.
  const there = new MyShop({local: local});
  there.open(shopData());
  shop.onStorage({key: MyShop.KEY, storageArea: local});
  assert.deepEqual([calls, pending], [[["setShop", {name: "Noor Haddad"}]], []]);
  calls.length = 0;
  // Another tab removes it.
  there.remove();
  shop.onStorage({key: MyShop.KEY, storageArea: local});
  assert.deepEqual(calls, [["setShop", null]]);
});

test("a shop removed before the build would start is not built", () => {
  const {calls, lot, views, shopView} = stage();
  const pending = [];
  const shop = new MyShop({local: new StubStorage()});
  new LotLink({shop: shop, lot: lot, views: views, shopView: shopView, later: (fn) => pending.push(fn)}).connect();
  shop.open(shopData());
  shop.remove();
  pending.shift()();
  assert.deepEqual(calls, [["setShop", null]]);
});

test("into the shop view from the lot, and \"Edit your shop\"", () => {
  const {calls, lot, views, shopView} = stage();
  const risen = [];
  const element = (name) => ({animate: (frames, options) => risen.push([name, frames, options.duration, options.delay])});
  const link = new LotLink({shop: new MyShop({local: new StubStorage()}), lot: lot, views: views, shopView: shopView, rise: [element("header"), element("view")]});
  link.intoShop();
  assert.deepEqual(calls, [["show", "shop", true, null], ["focusTitle"], ["rest"]]);
  // The header and the form come up out of the colour: 180ms, the form 40ms later.
  assert.deepEqual(risen.map(([name, frames, duration, delay]) => [name, frames[0].opacity, frames[0].translate, duration, delay]), [["header", 0, "0 10px", 180, 0], ["view", 0, "0 10px", 180, 40]]);
  calls.length = 0;
  risen.length = 0;
  new LotLink({shop: new MyShop({local: new StubStorage()}), lot: lot, views: views, shopView: shopView, rise: [element("header")], still: () => true}).intoShop();
  assert.deepEqual(risen, [], "Under reduced motion the view moved.");
  calls.length = 0;
  link.editShop();
  assert.deepEqual(calls, [["show", "shop", true, null], ["focusTitle"]]);
});

test("your house: one storey, smaller than every member's shop, the only shingled roof; its frames line up", () => {
  const shops = StreetPanel.shops(MEMBERS);
  for (const mode of ["wide", "tall"]) {
    const L = layoutFor(mode, shops);
    const o = yoursHouse(L.lot);
    // p2street2: the house rules (world.js RULES): a one-storey wall of 34 (plinth 4 and a storey of 30), a door 25 by 10
    assert.deepEqual([o.id, o.roof, o.mid, o.H, o.rh, o.ridge, o.base, o.chimneyH, o.seed], ["yours", "shingle", 0, 34, 23, "y", 4, 10, 53]);
    // The lot's footprint less 0.08 tile all round.
    assert.ok(Math.abs(o.w - (L.lot.w - 0.16)) < 1e-9 && Math.abs(o.d - (L.lot.d - 0.16)) < 1e-9);
    assert.ok(Math.abs(o.x - (L.lot.x + 0.08)) < 1e-9 && Math.abs(o.y - (L.lot.y + 0.08)) < 1e-9);
    for (const member of L.houses) {
      assert.ok(o.w * o.d < member.w * member.d, `${member.id} is not bigger.`);
      assert.ok(o.H <= member.H, `${member.id} is not taller.`);
      assert.notEqual(member.roof, "shingle");
    }
    assert.deepEqual([o.door.face, o.door.w, o.door.h, o.wins.R.length], ["L", 10, 25, 1]);
    // a front window only where it clears the door
    for (const v of o.wins.L) assert.ok(v.u >= o.door.u + o.door.w + 2, "the front window runs into the door");
    const s = houseSprites(o);
    for (const name of ["ghost", "footings", "frame", "walls", "lit"]) {
      assert.deepEqual([s[name].w, s[name].h, s[name].ax, s[name].ay], [s.full.w, s.full.h, s.full.ax, s.full.ay], `${name} does not line up.`);
    }
    // The roof is found exactly (the shingles), and is new pine: no shingle colour is a tile's.
    const roof = s.roof.reduce((sum, bit) => sum + bit, 0);
    assert.ok(roof > 100, `${roof} roof pixels`);
    const shingle = new Set(COLORS.SHINGLE);
    assert.ok(s.full.px.some((c) => shingle.has(c)));
    assert.ok(!COLORS.SHINGLE.some((c) => COLORS.TILE.includes(c)));
    // The preview is the finished house, washed pale: the same pixels, other colours.
    const count = (b) => b.px.reduce((n, c) => n + (c ? 1 : 0), 0);
    assert.equal(count(s.ghost), count(s.full));
    assert.ok(s.ghost.px.some((c, i) => c && c !== s.full.px[i]));
    // Each frame adds to the last: footings, then the frame with its scaffold, then the walls.
    assert.ok(count(s.footings) < count(s.frame) && count(s.frame) < count(s.walls), [count(s.footings), count(s.frame), count(s.walls)].join(" "));
    // The lit house is the full one with its windows lit.
    assert.ok(s.lit.px.some((c, i) => c !== s.full.px[i]));
    assert.ok(plotOutline(L.lot).px.some(Boolean));
  }
});

test("built, the street paints your house as one of its shops: lit glass, a chimney", () => {
  const shops = StreetPanel.shops(MEMBERS);
  const L = layoutFor("tall", shops);
  const empty = paintMarket(structuredClone(L), 420, 700, [210, 60], {}, {skyH: 60, noTrees: []});
  assert.equal(empty.info.houses.yours, undefined);
  const o = yoursHouse(L.lot);
  L.houses.push(o);
  L.lot.built = true;
  const {info} = paintMarket(L, 420, 700, [210, 60], {}, {skyH: 60, noTrees: []});
  assert.ok(info.houses.yours.glass.length > 0, "Its windows cannot be lit.");
  assert.ok(info.chimneys.yours, "It has no chimney smoke.");
});

/**
 * The street as a window shows it, painted with the signs' real sizes (art pixels).
 *
 * @param {string} mode  "wide" or "tall".
 * @param {number} vw  The window's width in CSS pixels.
 * @param {number} vh  The window's height.
 * @param {{w: number, h: number} | null} built  Your board's size once your house stands on the lot, or null.
 * @param {number[][]} [noTrees]  Screen rectangles without trees.
 */
function streetAt(mode, vw, vh, built, noTrees = []) {
  const L = layoutFor(mode, StreetPanel.shops(MEMBERS));
  const window = {vw, vh, dpr: 1, core: L.core, focus: L.focus, top: L.top, keep: keepBox(L), head: boardBox(L), sign: signBox(L), mode};
  const z = chooseScale(window), sign = L.signs.find((entry) => entry.handle === "lot");
  if (built) {
    L.houses.push(yoursHouse(L.lot));
    L.lot.built = true;
    if (L.lot.signBuilt) {
      sign.from = [sign.x, sign.y];
      [sign.x, sign.y] = L.lot.signBuilt;
    }
  }
  const sizes = {mina: {w: 91, h: 32}, tomas: {w: 97, h: 32}, aiko: {w: 89, h: 32}, jp: {w: 82, h: 32}, lot: built || {w: 68, h: 17}};
  const {buf} = paintMarket(L, z.W, z.H, z.cam, sizes, {skyH: z.skyH, noTrees});
  return {L, z, buf, sign: projector(...z.cam).P(sign.x, sign.y)};
}
const WINDOWS = [["wide", 1280, 720], ["wide", 1376, 720], ["wide", 1616, 1080], ["wide", 1952, 641], ["tall", 390, 844]];

test("p44: building your shop moves no tree: away from the lot the street is the same picture", () => {
  for (const [mode, vw, vh] of WINDOWS) {
    const before = streetAt(mode, vw, vh, null), after = streetAt(mode, vw, vh, {w: 80, h: 27});
    const [lx, ly] = after.sign;
    let moved = 0;
    for (let y = 0; y < before.buf.h; y++) {
      for (let x = 0; x < before.buf.w; x++) {
        if ((Math.abs(x - lx) > 110 || Math.abs(y - ly) > 120) && before.buf.px[y * before.buf.w + x] !== after.buf.px[y * after.buf.w + x]) moved++;
      }
    }
    assert.equal(moved, 0, `${mode} ${vw} by ${vh}: ${moved} pixels changed`);
  }
});

test("p44: no tree stands in front of a shop's door", () => {
  for (const [mode, vw, vh] of WINDOWS) {
    const street = streetAt(mode, vw, vh, null), bare = streetAt(mode, vw, vh, null, [[-1e4, -1e4, 1e4, 1e4]]);
    const {P} = projector(...street.z.cam);
    for (const h of street.L.houses) {
      const [dx, dy] = (h.door.face === "L" ? P(h.x + h.door.at[0], h.y + h.d) : P(h.x + h.w, h.y + h.door.at[1])).map(Math.round);
      let covered = 0;
      for (let y = Math.max(0, dy - 24); y < Math.min(dy + 2, street.buf.h); y++) {
        for (let x = Math.max(0, dx - 10); x < Math.min(dx + 10, street.buf.w); x++) covered += street.buf.px[y * street.buf.w + x] !== bare.buf.px[y * bare.buf.w + x] ? 1 : 0;
      }
      assert.ok(covered <= 26, `${h.id}'s door at ${mode} ${vw} by ${vh}: ${covered} of 520 pixels covered`);
    }
  }
});

test("the lot's markup: the sign is the one control; the plot is a pointer target; no job until part C", async () => {
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.ok(street.includes('<a class="lot-hit" id="lot-hit" href="#shop" tabindex="-1" aria-hidden="true"></a>'));
  assert.ok(street.includes('<p class="lot-tip" id="lot-tip" aria-hidden="true" hidden>Build your shop here</p>'));
  assert.ok(street.includes('<a class="wood lot-go" id="lot-go" href="#shop" hidden>Build your shop here</a>'));
  assert.ok(street.includes('<section class="lot-card" id="lot-card" aria-labelledby="lot-card-title" data-kind="card" hidden>'));
  assert.ok(street.includes('<h2 class="lot-card-title" id="lot-card-title" tabindex="-1">Your shop</h2>'));
  assert.ok(street.includes('<span class="pine-key" aria-hidden="true"></span>Only you see it on this street.</p>'));
  assert.ok(street.includes('<p class="lot-card-line" id="lot-card-recorded" hidden>No AI model runs here now, so it can\'t be asked yet.</p>'));
  assert.ok(street.includes('<button class="wood" id="lot-job" type="button" hidden>Put your shop on a job</button>'), "The job shows before part C.");
  assert.ok(street.includes('<a class="example" id="lot-edit" href="#shop">Edit your shop</a>'));
  assert.ok(street.includes('<button class="example" id="lot-own-ai" type="button" hidden>Use your own AI</button>'));
  // The colour is outside the stage, so the camera does not carry it.
  const stageEnd = street.indexOf('<div class="lot-veil"');
  assert.ok(stageEnd > street.indexOf('id="over"') && street.includes('<div class="lot-veil" id="lot-veil" aria-hidden="true" hidden></div>'));
  // No address and no "published" anywhere on the lot.
  const lotHtml = street.slice(street.indexOf('id="lot-hit"'), street.indexOf('<p class="say"'));
  assert.doesNotMatch(lotHtml, /guildstreet\.site|https?:|published/i);
  // The street's sign for the lot is the link; StreetPanel gives it.
  assert.deepEqual(StreetPanel.signs(MEMBERS, "https://arbiter.example/").at(-1), {handle: "lot", href: "#shop", className: "plank pine", who: "Open a shop", dom: ""});
  const css = await readFile(new URL("../street/street.css", import.meta.url), "utf8");
  for (const rule of ["#street .lot-hit {", "#street .lot-tip {", "#street .lot-go {", "#street .lot-card {", '#street .lot-card[data-place="sheet"] {', "#street .lot-veil {", "#street button.plank {"]) {
    assert.ok(css.includes(rule), `street.css has no ${rule}`);
  }
  assert.match(css, /#street \.lot-hit \{[^}]*cursor: copy;/);
  assert.match(css, /#street \.lot-go \{[^}]*min-height: 44px;/);
  assert.match(css, /#street \.lot-veil \{[^}]*background: #eaf1ee;/);
});

test("the page builds only from the open event; the engine patch is in", async () => {
  const front = await readFile(new URL("../js/front-door.js", import.meta.url), "utf8");
  const lotJs = await readFile(new URL("../street/lot.js", import.meta.url), "utf8");
  const street = await readFile(new URL("../street/street.js", import.meta.url), "utf8");
  const world = await readFile(new URL("../street/world.js", import.meta.url), "utf8");
  // returnAndBuild is called by js/lot-link.js's "open" handler and nowhere else.
  const link = await readFile(new URL("../js/lot-link.js", import.meta.url), "utf8");
  const code = (text) => text.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  assert.equal(code(link).match(/returnAndBuild\(/g).length, 1);
  assert.match(code(link), /onOpen\(detail\) \{\n\s*if \(detail\.source !== "this-tab"/);
  assert.doesNotMatch(front, /returnAndBuild/);
  assert.ok(front.includes("lot: FrontDoor.lot"));
  // The engine patch (design/t28/street/engine.patch): the shingle roof, the stakes gone once built,
  // the lot's hooks.
  assert.ok(world.includes("const SHINGLE = ramp('#6b4a1e', '#8e6a2e', '#ad8a40', '#c9a456', '#dcbb6c', '#ecd28c');"));
  // 12/16: the roofs are one table (world.js ROOFS); your house's shingles are its own row in it
  assert.ok(world.includes("shingle: { R: SHINGLE,"));
  assert.ok(world.includes("if (L.lot && !L.lot.built) {"));
  for (const hook of ["lot?.layout(L, ahead)", "lot?.placed(R);", "lot.tick(); lot.draw(", "lot = options.lot || null;", "rebuild() { build(); }", "light(handle) { st.lit.add(handle); }", "paintAhead(lotSignWidth) { paintAhead(lotSignWidth); }"]) {
    assert.ok(street.includes(hook), `street.js has no ${hook}`);
  }
  // The picture painted ahead is used only when every input matches (the same window, layout and signs).
  assert.ok(street.includes("const kept = ahead && ahead.key === key ? ahead.out : null;"));
  // No third-party script, no network call from the lot.
  assert.doesNotMatch(lotJs, /fetch\(|https?:\/\/|XMLHttpRequest/);
});

test("T28 fix D3: where this browser can't run the shop's site, the card says so in place of the job", () => {
  const W = LotControl.WORDS;
  assert.equal(W.cant, "This browser can't run your shop's agent, so it can't be asked here.");
  for (const recorded of [false, true]) {
    for (const kind of ["note", "card"]) {
      const view = LotControl.cardFor({kind: kind, recorded: recorded, askable: false, unhostable: true, pinned: true});
      // The reason, no job; and no no-model line or "Use your own AI": a model would not help.
      assert.deepEqual([view.cant, view.job, view.recorded, view.ownAi, view.edit], [true, null, false, false, true]);
    }
  }
  // The lot's control carries it to its card.
  const lot = new LotControl({shop: NOOR, unhostable: true});
  lot.openCard("card", true);
  assert.equal(lot.cardView().cant, true);
  lot.unhostable = false;
  assert.equal(lot.cardView().cant, false);
});
