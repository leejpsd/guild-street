// The settlement, performed (design/quest-board/p5-deal-moment, direction B, the user's choice,
// 2026-12-23; p11-letters; p43-settle). When Tally House's signed answer comes, the hall does the work on
// a sheet that lies still: the three tools that hang on the wall beside the board leave their hooks one
// after another, do one job each and go home. No hand holds them: code sets the price. Where no rack
// shows (a phone, a tablet, a low window) they come in from the window's right edge.
//
// One act at a time, and the eye is in one place at each (a design jury, 12/25: three acts overlapped in
// different corners, and the total was in two places at once):
//   1. the two letters lie alone on the sheet;
//   2. the twine runs from yours to the team's, slack, and is pulled tight between them;
//   3. a folded slip comes down on it, the string gives and is still, and the slip falls open: the price;
//   4. nothing moves for almost a second;
//   5. the sheet fills from the price outwards: the amounts, what you pay, the terms;
//   6. the shears cut the sheet along its teeth;
//   7. the ladle pours the seal, and beside it stands what can be done with the sheet.
// Five seconds, and three for every later deal of a visit: whoever settles again knows how it goes and
// waits for one number (FIRST, AGAIN). "No deal" is one act of a little over a second: the twine is tied
// at each letter and nothing joins them. The two ends are as long whatever the limits were.
//
// What it keeps to:
// - It is drawn over the finished sheet, which js/settle-step.js has already built from the signed
//   answer. Parts of the sheet are held back, whole, until their beat (.hold-*, .is-blank,
//   board-world.css), and nothing is ever counted up. The words stay in the page for a screen reader
//   all the while.
// - The total can be read nowhere before the slip has fallen open.
// - The wax over the team's lowest price never moves, and no tool goes on their letter.
// - Every key, press, touch and scroll ends it at once, and still does what it does. One quiet word
//   beside the seal's place, "Skip", shows that it can be, and is gone when the seal is whole, before
//   the sheet's button comes to stand there. Nothing takes focus and nothing scrolls the page: the
//   page's own trip to the sheet (App.travel) comes first, and goes to where all of it is in the window
//   (DealMoment.place()).
// - At the end everything added is taken away: what is left is the finished sheet itself.
// - It plays once for a sheet (its id), and never with prefers-reduced-motion, forced colours, or
//   where a picture did not load: then the finished sheet is simply there.
// - One art pixel is one canvas pixel, moved in whole steps, at most 30 drawings a second. What is
//   shown is worked out from the time alone, so a slow frame only leaves drawings out.
import { App } from "./board.js";
import { Letters } from "./letters.js";

/**
 * The hall's tools at work on one sheet: what is shown at each drawing, on canvases over the sheet.
 */
export class DealStage {
  /**
   * The parts of the sheet that are held back by a class on it (board-world.css): the price and what
   * would tell it, the seal, and what stands beside the seal with who signed over the sheet. The lines
   * of the sheet that fill in are held one by one (lines()).
   */
  static PARTS = ["price", "seal", "signed"];

  /**
   * When each thing happens, in drawings of 1/30 s: in the first deal of a visit, in every later one,
   * and in "No deal". The twine leaves its hook at coil, is at your letter at mine and at the team's at
   * theirs, tight and still at taut, and home at home1. The slip falls from fall, is on the string at
   * land, starts to open at open and can be read from price. The lines come in from fill to back, where
   * the shears leave; they cut from run to off. The ladle leaves at ladle, pours from dip, the seal is
   * whole at seal, and it is home at end, when the rest of the sheet is there.
   */
  static FIRST = {coil: 8, mine: 15, theirs: 27, taut: 31, home1: 37, fall: 37, land: 44, open: 50, price: 53, fill: 79, back: 99, run: 105, off: 116, home2: 122, ladle: 122, dip: 127, seal: 138, lift: 139, end: 143, done: 144};
  static AGAIN = {coil: 2, mine: 8, theirs: 16, taut: 20, home1: 24, fall: 24, land: 29, open: 34, price: 36, fill: 49, back: 59, run: 64, off: 72, home2: 76, ladle: 76, dip: 80, seal: 87, lift: 88, end: 92, done: 93};
  static NONE = {coil: 7, mine: 14, theirs: 24, home1: 32, fill: 32, done: 36};

  /**
   * The string as it is pulled tight, drawing by drawing: how much of its slack is left. Then as the
   * slip comes to hang on it: how far it is down to its place. It goes a little past it and back.
   */
  static TIGHT = [0.45, -0.15, 0.08, 0];
  static DIP = [0.5, 1.1, 1.35, 1.2, 0.9, 0.95, 1];

  /**
   * How far down the slack string hangs between the letters, at most, in art pixels.
   */
  static SLACK = 9;

  /**
   * The pictures: the board's own, and the tools off their hooks. The wax is as many pictures of the
   * seal's size side by side, from the first drop to the whole seal without its mark
   * (design/quest-board/p43-settle/tools/seal.py).
   */
  static BOARD_ART = ["chiro-edge", "chiro-edge-top", "oak", "seal-hung"];
  static TOOL_ART = ["shears", "shears-lying", "shears-lying-shut", "coil", "ladle", "wax", "rack-c", "rack-s", "rack-l"];
  static WAX = 4;

  /**
   * Where the ladle stands as it pours, from the seal's corner: its bowl over the middle of the wax.
   */
  static POUR = {x: 15, y: 1};

  /**
   * The strip of the cut, in art pixels: how high it is, and where your half's teeth start in it
   * (board-world.css .chiro-cut).
   */
  static STRIP = 18;
  static TEETH = 3;

  /**
   * :param sheet: The finished sheet, #settle-result.
   * :param scene: "deal", or "no-deal".
   * :param art: The pictures by name.
   * :param again: Whether a deal was performed on this visit before.
   */
  constructor(sheet, scene, art, again = false) {
    this.sheet = sheet;
    this.scene = scene;
    this.art = art;
    this.times = scene === "deal" ? (again ? DealStage.AGAIN : DealStage.FIRST) : DealStage.NONE;
    this.desk = sheet.closest("#desk");
    this.on = [];
    this.lines = [];
  }

  $(selector) {
    return this.sheet.querySelector(selector);
  }

  static canvas(width, height, name = "") {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    if (name) {
      canvas.className = name;
      canvas.setAttribute("aria-hidden", "true");
    }
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = false;
    return [canvas, pen];
  }

  /**
   * Where the sheet and its cut are now, to see whether the page laid them out again.
   */
  measure() {
    const [sheet, cut] = [this.sheet, this.$(".chiro-cut")].map((node) => node ? node.getBoundingClientRect() : {left: 0, top: 0, width: 0});
    return [sheet.left, sheet.width, sheet.height, cut.top - sheet.top, cut.width, sheet.top + window.scrollY].map(Math.round).join(" ");
  }

  /**
   * Lay the canvases over the sheet as it stands now and hold its parts back. Called again when the
   * page has laid the sheet out anew.
   */
  set() {
    this.clear();
    this.laid = this.measure();
    this.scroll = window.scrollY;
    this.unit = parseFloat(getComputedStyle(this.desk).getPropertyValue("--px"));
    this.shades = {};
    this.string = Letters.plotted.string;
    this.sheet.classList.add("is-acting");
    this.places = this.read();
    this.lines = this.toFill();
    this.setFloor();
    this.setRack();
    const P = this.places;
    const edge = Math.ceil((window.innerWidth - this.sheet.getBoundingClientRect().left) / this.unit) + 6;
    // each tool's places: its hook, or the window's edge at the height of its work, and its work
    const hook = (name, y) => this.rack.full ? this.rack[name] : {x: edge, y: y};
    // the twine stands beside each letter, or under its foot where the string goes through that, never on one
    const {from, to} = this.string;
    const lift = Letters.plotted.stacked ? -4 : 13;
    this.at = {
      coil: hook("coil", P.scene.y + from.y - lift - 1),
      mine: {x: P.scene.x + from.x - 23, y: P.scene.y + from.y - lift},
      theirs: {x: P.scene.x + to.x + 3, y: P.scene.y + to.y - lift},
    };
    if (this.scene === "deal") {
      this.setBand();
      this.setSkip();
      this.setSlip();
      Object.assign(this.at, {
        left: {x: P.band.x - 40, y: P.band.y + 1},
        right: {x: P.band.x + P.band.w + 4, y: P.band.y + 1},
        shears: hook("shears", P.band.y - 6),
        ladle: hook("ladle", P.seal.y - 4),
        seal: {x: P.seal.x + DealStage.POUR.x, y: P.seal.y + DealStage.POUR.y},
      });
      this.setWax();
    }
    this.draw(0);
  }

  /**
   * The parts of the finished sheet the tools go to, in art pixels from the sheet's top left corner,
   * and how far down the sheet the window's top is.
   */
  read() {
    const sheet = this.sheet.getBoundingClientRect();
    const box = (selector) => {
      const node = this.$(selector);
      if (!node) {
        return null;
      }
      const r = node.getBoundingClientRect();
      return {x: Math.round((r.left - sheet.left) / this.unit), y: Math.round((r.top - sheet.top) / this.unit), w: Math.round(r.width / this.unit), h: Math.round(r.height / this.unit)};
    };
    return {
      sheet: {w: Math.round(sheet.width / this.unit), h: Math.round(sheet.height / this.unit)},
      top: Math.floor(-sheet.top / this.unit),
      band: box(".chiro-cut"), seal: box(".chiro-seal"), scene: box(".two-letters"),
    };
  }

  /**
   * The sheet's lines in the order they come in: from the price outwards. Up the amounts from their
   * total, which is the price again, to the line on what you pay, then down the terms beside them. What
   * is out of the window comes in with the last, and takes no time of its own.
   *
   * :return: A list of lists of elements: each list is one beat.
   */
  toFill() {
    const all = (selector) => [...this.sheet.querySelectorAll(selector)];
    if (this.scene !== "deal") {
      return [all(".nodeal-advice, .nodeal-actions, .not-covered, .verify")];
    }
    const beats = [all(".letters-say"), ...all(".term-amounts tr").reverse().map((row) => [row]), all(".price-why"), ...all(".trade").map((term) => [term])]
      .filter((beat) => beat.length);
    const seen = (node) => {
      const r = node.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    };
    const rest = all(".deadline-why, .not-covered, .dates-differ, .term-work, .fineprint").filter((node) => !node.closest(".verify"));
    return [...beats.filter((beat) => beat.some(seen)), [...beats.filter((beat) => !beat.some(seen)).flat(), ...rest]];
  }

  // ------------------------------------------------------------------ the canvases
  /**
   * The air over the page, as large as the window: its art pixels are the sheet's own, and it goes
   * with the page when that scrolls.
   */
  setFloor() {
    const u = this.unit;
    const sheet = this.sheet.getBoundingClientRect();
    const left = Math.ceil(sheet.left / u);
    const top = Math.ceil(Math.max(0, sheet.top) / u);
    const [canvas, pen] = DealStage.canvas(Math.ceil(window.innerWidth / u) + 2, Math.ceil(window.innerHeight / u) + 2);
    const frame = document.createElement("div");
    frame.className = "act-floor";
    frame.setAttribute("aria-hidden", "true");
    // the whole art pixels that are over the window's top, where the sheet begins above it
    const over = Math.max(0, this.places.top);
    frame.style.cssText = `top:${window.scrollY}px;height:${window.innerHeight}px`;
    canvas.style.cssText = `left:${sheet.left - left * u}px;top:${sheet.top - top * u + over * u}px;width:${canvas.width * u}px;height:${canvas.height * u}px`;
    frame.append(canvas);
    document.body.append(frame);
    this.on.push(frame);
    this.floor = {pen: pen, left: left, top: top - over, width: canvas.width, height: canvas.height};
  }

  /**
   * The one word that says a press ends it, beside where the seal will hang: in the window in every
   * size, and where the sheet's button comes to stand, so it is gone before that comes (offers()). It
   * takes no press itself: any press does, and any key.
   */
  setSkip() {
    const {seal} = this.places;
    const word = document.createElement("span");
    word.className = "act-skip";
    word.setAttribute("aria-hidden", "true");
    word.textContent = "Skip";
    word.style.cssText = `left:${(seal.x + seal.w + 8) * this.unit}px;top:${(seal.y + seal.h - 24) * this.unit}px`;
    this.sheet.append(word);
    this.on.push(word);
    this.word = word;
  }

  /**
   * The slip as it falls, folded, on its own canvas.
   */
  setSlip() {
    const plan = Letters.plotted;
    const crease = Letters.crease(plan);
    const [picture, pen] = DealStage.canvas(plan.slip.w + 1, crease + 1);
    Letters.slip(pen, {x: 0, y: 0, w: plan.slip.w, h: plan.slip.h}, true, -1, crease);
    this.folded = picture;
  }

  /**
   * The wax, poured at the seal's own place.
   */
  setWax() {
    const box = this.$(".chiro-seal");
    const strip = this.art.wax;
    const [canvas, pen] = DealStage.canvas(strip.width / DealStage.WAX, strip.height, "act-wax");
    box.append(canvas);
    this.on.push(canvas);
    this.wax = {pen: pen, width: canvas.width, height: canvas.height, shown: -1};
  }

  /**
   * :param part: How much of the wax is poured, 0 to 1, or -1 for none of it.
   */
  drawWax(part) {
    const {pen, width, height, shown} = this.wax;
    const at = part < 0 ? -1 : Math.min(DealStage.WAX - 1, Math.floor(part * DealStage.WAX));
    if (at !== shown) {
      this.wax.shown = at;
      pen.clearRect(0, 0, width, height);
      if (at >= 0) {
        pen.drawImage(this.art.wax, at * width, 0, width, height, 0, 0, width, height);
      }
    }
  }

  /**
   * The strip of the cut across the sheet, drawn column by column: whole paper, cut, or parted.
   */
  setBand() {
    const box = this.$(".chiro-cut");
    const width = this.places.band.w;
    const [canvas, pen] = DealStage.canvas(width, DealStage.STRIP, "act-band");
    canvas.style.cssText = `width:${width * this.unit}px;height:${DealStage.STRIP * this.unit}px`;
    box.append(canvas);
    box.classList.add("is-acted");
    this.on.push(canvas);
    // where your half ends in each column of a tooth, so the fresh cut shows as one dark line
    const [, probe] = DealStage.canvas(12, 12);
    probe.drawImage(this.art["chiro-edge-top"], 0, 0);
    const data = probe.getImageData(0, 0, 12, 12).data;
    const lip = Array.from({length: 12}, (_, x) => {
      let y = 11;
      while (y > 0 && !data[(y * 12 + x) * 4 + 3]) {
        y -= 1;
      }
      return y;
    });
    this.band = {pen: pen, width: width, tooth: ((width - 12) / 2) % 12, lip: lip};
  }

  /**
   * :param point: How far along the cut has come, in art pixels; the halves part behind it.
   */
  drawBand(point) {
    const {pen, width, tooth, lip} = this.band;
    const top = DealStage.TEETH;
    pen.clearRect(0, 0, width, DealStage.STRIP);
    for (let x = 0; x < width && x <= point; x += 1) {
      const gap = Math.min(3, Math.floor((point - x) / 30));
      const t = ((x - tooth) % 12 + 12) % 12;
      pen.drawImage(this.art.oak, x % 60, 0, 1, 7 + gap, x, top, 1, 7 + gap);
      pen.drawImage(this.art["chiro-edge"], t, 0, 1, 12, x, top + gap, 1, 12);
      pen.drawImage(this.art["chiro-edge-top"], t, 0, 1, 12, x, top, 1, 12);
      if (gap === 0) {
        pen.fillStyle = "#4a2a20";
        pen.fillRect(x, top + lip[t], 1, 1);
      }
    }
  }

  /**
   * The rack on the wall beside the sheet (board-world.css, p3 wall): where each tool hangs. Only the
   * full one has the shears, the twine and the ladle.
   */
  setRack() {
    const style = getComputedStyle(this.desk, "::after");
    const full = this.desk.dataset.tools === "full" && style.content !== "none" && style.display !== "none";
    this.rack = {full: full, gone: ""};
    if (!full) {
      return;
    }
    const desk = getComputedStyle(this.desk);
    const sheet = this.sheet.getBoundingClientRect();
    const left = this.desk.getBoundingClientRect().left + parseFloat(desk.paddingLeft) + parseFloat(desk.gridTemplateColumns) + (parseFloat(desk.columnGap) || 0) + parseFloat(style.marginLeft);
    const top = parseFloat(style.top);
    const hook = (x, y) => ({x: Math.round((left - sheet.left) / this.unit) + x, y: Math.round((top - sheet.top) / this.unit) + y});
    Object.assign(this.rack, {shears: hook(79, 132), coil: hook(112, 133), ladle: hook(152, 133)});
  }

  /**
   * :param gone: The tool off its hook: "c" the twine, "s" the shears, "l" the ladle, or "".
   */
  take(gone) {
    if (this.rack.full && gone !== this.rack.gone) {
      this.rack.gone = gone;
      if (gone) {
        this.desk.dataset.off = gone;
      } else {
        delete this.desk.dataset.off;
      }
    }
  }

  /**
   * A thing over the page, its shadow a little below and to the right of it.
   *
   * :param lift: How far over the page it is, in art pixels.
   * :param picture: What to draw, when it is not one of the pictures by that name.
   */
  put(name, {x, y}, lift = 3, picture = this.art[name]) {
    const {pen, left, top} = this.floor;
    if (!this.shades[name]) {
      const [shade, dark] = DealStage.canvas(picture.width, picture.height);
      dark.drawImage(picture, 0, 0);
      dark.globalCompositeOperation = "source-in";
      dark.fillStyle = "rgba(33,20,31,.44)";
      dark.fillRect(0, 0, picture.width, picture.height);
      this.shades[name] = shade;
    }
    pen.drawImage(this.shades[name], left + x + lift, top + y + lift + 1);
    pen.drawImage(picture, left + x, top + y);
  }

  // ------------------------------------------------------------------ the ways between
  static mix(a, b, part) {
    return Math.round(a + (b - a) * part);
  }

  /**
   * Quick at first and slow at the end, and slow at both ends.
   */
  static out(part) {
    return 1 - (1 - part) ** 2.2;
  }

  static both(part) {
    return part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
  }

  /**
   * Where a tool is between two places: across at one pace and down at another, so its way bends.
   *
   * :param home: True on the way back.
   */
  static way(from, to, step, steps, home = false) {
    const part = Math.min(1, Math.max(0, step / steps));
    return {
      x: DealStage.mix(from.x, to.x, home ? DealStage.out(part) : DealStage.both(part)),
      y: DealStage.mix(from.y, to.y, home ? part * part : DealStage.out(part)),
    };
  }

  /**
   * The same along a line with corners, each stretch taking its share of the time.
   */
  static along(points, part) {
    const far = points.slice(1).map((point, i) => Math.abs(point.x - points[i].x) + Math.abs(point.y - points[i].y));
    let done = DealStage.both(Math.min(1, Math.max(0, part))) * far.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < far.length - 1 && done > far[i]) {
      done -= far[i];
      i += 1;
    }
    const share = far[i] ? Math.min(1, done / far[i]) : 1;
    return {x: DealStage.mix(points[i].x, points[i + 1].x, share), y: DealStage.mix(points[i].y, points[i + 1].y, share)};
  }

  // ------------------------------------------------------------------ the drawings
  /**
   * What is held back at a deal's drawing: the parts of PARTS not yet in.
   *
   * :param n: The drawing.
   * :param at: The times, FIRST or AGAIN.
   */
  static held(n, at) {
    return [...(n < at.price ? ["price"] : []), ...(n < at.seal ? ["seal"] : []), ...(n < at.end ? ["signed"] : [])];
  }

  /**
   * Whether "Skip" is there at a deal's drawing: until the seal is whole. What is held with the seal's
   * two sides comes after that (held(), "signed"), in the same place.
   */
  static offers(n, at) {
    return n < at.seal;
  }

  /**
   * How many of the lines that fill the sheet are in at a drawing: one beat after another, and the
   * last of them a tenth of a second before the shears leave.
   *
   * :param count: How many beats there are.
   */
  static filled(n, at, count) {
    if (n < at.fill) {
      return 0;
    }
    const time = Math.max(1, (at.back || at.done) - at.fill - 3);
    return Math.min(count, 1 + Math.floor(((n - at.fill) * count) / time));
  }

  /**
   * How many drawings the performance has.
   */
  get length() {
    return this.times.done;
  }

  /**
   * Show one drawing.
   *
   * :param step: The drawing, from 0.
   */
  draw(step) {
    const {pen, width, height} = this.floor;
    pen.clearRect(0, 0, width, height);
    const filled = DealStage.filled(step, this.times, this.lines.length);
    this.lines.forEach((beat, i) => beat.forEach((node) => node.classList.toggle("is-blank", i >= filled)));
    if (this.scene === "deal") {
      this.drawDeal(step);
    } else {
      this.drawNoDeal(step);
    }
  }

  drawDeal(n) {
    const at = this.times;
    const H = this.at;
    const held = DealStage.held(n, at);
    for (const part of DealStage.PARTS) {
      this.sheet.classList.toggle(`hold-${part}`, held.includes(part));
    }
    this.word.hidden = !DealStage.offers(n, at);
    let gone = "";
    this.drawString(n);
    if (n >= at.coil && n < at.home1) {
      gone = "c";
      this.put("coil", this.coilAt(n));
    }
    if (n >= at.fall && n < at.land) {
      this.drawFall(n);
    }
    // the shears along the teeth: the sheet is cut up to their points
    const x = n < at.run ? H.left.x : DealStage.mix(H.left.x, H.right.x, (n - at.run) / (at.off - at.run));
    this.drawBand(n < at.run ? -1 : x - this.places.band.x + 22);
    if (n >= at.back && n < at.home2) {
      gone = "s";
      this.drawShears(n, x);
    }
    this.drawWax(n < at.dip || n >= at.seal ? -1 : (n - at.dip) / (at.seal - at.dip));
    if (n >= at.ladle && n < at.end) {
      gone = "l";
      this.put("ladle", n < at.dip ? DealStage.way(H.ladle, H.seal, n - at.ladle + 1, at.dip - at.ladle)
        : (n < at.lift ? {x: H.seal.x, y: H.seal.y + 2} : DealStage.way(H.seal, H.ladle, n - at.lift + 1, at.end - at.lift, true)));
    }
    this.take(gone);
  }

  /**
   * Where the twine's coil is: off its hook to your letter, along to the team's, a moment there while
   * the string is made fast, and home.
   */
  coilAt(n) {
    const at = this.times;
    const H = this.at;
    const leaves = at.taut || at.theirs;
    if (n < at.mine) {
      return DealStage.way(H.coil, H.mine, n - at.coil + 1, at.mine - at.coil);
    }
    if (n < at.theirs) {
      const part = DealStage.both((n - at.mine) / (at.theirs - at.mine));
      return {x: DealStage.mix(H.mine.x, H.theirs.x, part), y: DealStage.mix(H.mine.y, H.theirs.y, part)};
    }
    return n <= leaves ? H.theirs : DealStage.way(H.theirs, H.coil, n - leaves, at.home1 - leaves, true);
  }

  /**
   * How much of the letters' picture is there at a drawing, as Letters.paint() takes it: the string
   * slack as far as the coil has come with it, pulled tight once it is tied, and the slip on it.
   */
  strungAt(n) {
    const at = this.times;
    const {from, to, knot} = this.string;
    if (n < at.mine) {
      return {laid: null, slip: null};
    }
    // a short string hangs less
    const slack = Math.min(DealStage.SLACK, Math.abs(from.x - to.x) / 12);
    if (n < at.theirs) {
      const {x, y} = this.coilAt(n);
      const end = {x: Math.min(from.x, x - this.places.scene.x + 20), y: Math.round(DealStage.mix(from.y, to.y, (n - at.mine) / (at.theirs - at.mine)))};
      return {laid: {end: end, slack: slack * Math.min(1, (from.x - end.x) / Math.max(1, from.x - to.x))}, slip: null};
    }
    if (n < at.land) {
      const tight = DealStage.TIGHT[Math.min(n - at.theirs, DealStage.TIGHT.length - 1)];
      return {laid: {end: to, slack: slack * tight}, slip: null};
    }
    const sag = DealStage.DIP[Math.min(n - at.land, DealStage.DIP.length - 1)];
    const open = n < at.open ? -1 : Math.min(1, -1 + (2 * (n - at.open + 1)) / (at.price - at.open + 1));
    return {sag: sag, slip: knot.y - Letters.low(this.string, sag), open: open};
  }

  drawString(n) {
    const now = this.strungAt(n);
    const said = JSON.stringify(now);
    if (said !== this.said) {
      this.said = said;
      Letters.show(now);
    }
  }

  /**
   * The slip on its way down, from over the window to the string, faster and faster.
   */
  drawFall(n) {
    const at = this.times;
    const {string, slip} = Letters.plotted;
    const {scene, top} = this.places;
    const rest = scene.y + slip.y - (string.knot.y - Letters.low(string, 0));
    const part = (n - at.fall + 1) / (at.land - at.fall + 1);
    this.put("folded", {x: scene.x + slip.x, y: DealStage.mix(top - this.folded.height, rest, part * part)}, 5, this.folded);
  }

  drawShears(n, x) {
    const at = this.times;
    const H = this.at;
    if (n >= at.off) {
      this.put("shears", DealStage.way({x: H.right.x + 10, y: H.right.y - 6}, H.shears, n - at.off + 1, at.home2 - at.off, true));
    } else if (n >= at.run) {
      this.put((n - at.run) % 4 < 2 ? "shears-lying" : "shears-lying-shut", {x: x, y: H.left.y});
    } else {
      // from the wall along the strip to the sheet's left edge
      this.put("shears-lying", DealStage.along([H.shears, H.right, H.left], (n - at.back + 1) / (at.run - at.back)));
    }
  }

  /**
   * No deal: what it says is there from the start. The twine is tied at your letter, then at the
   * team's, and goes home: an end at each, and nothing between them. Then what might help.
   */
  drawNoDeal(n) {
    const at = this.times;
    const now = {ends: (n > at.mine ? 1 : 0) + (n > at.theirs ? 1 : 0)};
    if (now.ends !== this.said) {
      this.said = now.ends;
      Letters.show(now);
    }
    const out = n >= at.coil && n < at.home1;
    if (out) {
      this.put("coil", this.coilAt(n));
    }
    this.take(out ? "c" : "");
  }

  /**
   * After a press ended it: what stands beside the seal takes no press for a moment.
   */
  rest(ms) {
    this.sheet.classList.add("is-ended");
    setTimeout(() => this.sheet.classList.remove("is-ended"), ms);
  }

  /**
   * Take everything away: what is left is the finished sheet, as it was built.
   */
  clear() {
    this.on.splice(0).forEach((node) => node.remove());
    if (this.rack) {
      this.take("");
    }
    this.said = undefined;
    this.sheet.classList.remove("is-acting", ...DealStage.PARTS.map((part) => `hold-${part}`));
    this.lines.splice(0).flat().forEach((node) => {
      node.classList.remove("is-blank");
      if (!node.classList.length) {
        node.removeAttribute("class");
      }
    });
    const cut = this.$(".chiro-cut");
    if (cut) {
      cut.classList.remove("is-acted");
    }
    if (Letters.part) {
      Letters.show(null);
    }
  }
}

/**
 * One performance: when it starts, what ends it, and that it plays once for a sheet.
 */
export class DealMoment {
  static FRAME_MS = 1000 / 30;

  /**
   * How long it waits, at most, for the page to stand still before it starts.
   */
  static STILL_MS = 900;

  /**
   * What the visitor does that ends it.
   */
  static ENDS = ["keydown", "pointerdown", "touchstart", "wheel"];

  /**
   * The ids of the sheets it has played for on this visit.
   */
  static played = new Set();

  /**
   * The one playing now, or null, and how many deals were performed on this visit, also those the
   * visitor ended: the later ones play shorter (DealStage.AGAIN).
   */
  static now = null;
  static deals = 0;

  /**
   * How long after a press ended it the parts that were not there yet take no press of their own: the
   * same press would come down on a button nobody saw.
   */
  static REST_MS = 450;

  static loading = null;
  static art = null;

  /**
   * Say whether this browser and this visitor get a performance at all.
   */
  static allowed() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function" || typeof window.requestAnimationFrame !== "function") {
      return false;
    }
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !window.matchMedia("(forced-colors: active)").matches;
  }

  /**
   * Load the pictures, once, before they are needed (the Settle step asks as it opens).
   *
   * :return: A promise of true when they are all here.
   */
  static load() {
    if (!DealMoment.loading) {
      const one = (name, file) => new Promise((done, fail) => {
        const image = new Image();
        image.onload = () => done([name, image]);
        image.onerror = () => fail(new Error(file));
        image.src = new URL(`../assets/qb/${file}.png`, import.meta.url).href;
      });
      DealMoment.loading = Promise.all([...DealStage.BOARD_ART.map((name) => one(name, name)), ...DealStage.TOOL_ART.map((name) => one(name, `deal/${name}`))])
        .then((pictures) => {
          DealMoment.art = Object.fromEntries(pictures);
          return true;
        })
        .catch(() => false);
    }
    return DealMoment.loading;
  }

  /**
   * Perform a sheet that has just been drawn, in the same task, so nothing of it shows before its
   * beat. The finished sheet stays as it is when there is to be no performance.
   *
   * :param sheet: The sheet, #settle-result.
   * :param facts: {id, outcome}: the receipt's id, and "deal" or "no-deal".
   * :return: The performance, or null.
   */
  static play(sheet, {id, outcome}) {
    if (DealMoment.played.has(id) || !["deal", "no-deal"].includes(outcome)) {
      return null;
    }
    // once for a sheet, also when it could not play the first time
    DealMoment.played.add(id);
    if (!DealMoment.allowed() || !DealMoment.art || !sheet || sheet.hidden || !sheet.getClientRects().length) {
      return null;
    }
    // nothing is strung on a sheet without letters or a price (a "No deal" that no price was in the way of)
    if (!Letters.plotted || !Letters.plotted.string) {
      return null;
    }
    DealMoment.end();
    const again = DealMoment.deals > 0;
    DealMoment.deals += outcome === "deal" ? 1 : 0;
    return new DealMoment(new DealStage(sheet, outcome, DealMoment.art, again)).start();
  }

  /**
   * Whether a sheet would be performed: with the same id and outcome, play() then is.
   */
  static will({id, outcome}) {
    return outcome === "deal" && !DealMoment.played.has(id) && DealMoment.allowed() && Boolean(DealMoment.art);
  }

  /**
   * Where the page goes before the performance: the sheet's top, as without one, and in a window too low
   * for that (a phone's) as far down the sheet as it takes for the letters, the price, the seal and the
   * button under it to be in the window together. It stops at the top of a part of the sheet, so none is cut in two.
   *
   * :param sheet: The sheet, #settle-result.
   * :param room: How much of the window's foot stays free under them, in CSS pixels.
   * :return: The scroll's end in document pixels, or null when the sheet is not shown.
   */
  static place(sheet, room = 8) {
    const top = App.placeUnderBand(sheet);
    const seal = sheet.querySelector(".chiro-seal");
    if (top === null || !seal) {
      return top;
    }
    const foot = Math.max(...[seal, sheet.querySelector("#keep-sheet")].filter(Boolean).map((node) => node.getBoundingClientRect().bottom));
    const need = window.scrollY + foot + room - window.innerHeight;
    const parts = [".price-why", ".term-amounts", ".chiro-theirs"].map((selector) => sheet.querySelector(selector)).filter(Boolean);
    const tops = [top, ...parts.map((node) => App.placeUnderBand(node))];
    return tops.find((one) => one >= need) ?? tops.at(-1);
  }

  /**
   * End the one playing, if any.
   */
  static end() {
    if (DealMoment.now) {
      DealMoment.now.finish();
    }
  }

  /**
   * :param stage: What draws: {set(), measure(), laid, scroll, draw(step), length, clear(), rest(ms)}.
   */
  constructor(stage) {
    this.stage = stage;
    this.began = null;
    this.shown = 0;
    this.finish = this.finish.bind(this);
    this.onEnd = (event) => {
      // a key held down since before the answer came is no new press
      if (!event.repeat) {
        this.finish();
        if (event.type === "pointerdown" || event.type === "touchstart") {
          this.stage.rest?.(DealMoment.REST_MS);
        }
      }
    };
  }

  start() {
    DealMoment.now = this;
    this.from = performance.now();
    this.scroll = window.scrollY;
    this.still = 0;
    for (const name of DealMoment.ENDS) {
      window.addEventListener(name, this.onEnd, {capture: true, passive: true});
    }
    window.addEventListener("resize", this.finish);
    try {
      this.stage.set();
    } catch (error) {
      console.error("The settlement could not be performed.", error);
      this.finish();
      return null;
    }
    const step = () => {
      if (DealMoment.now !== this) {
        return;
      }
      try {
        this.tick(performance.now());
      } catch (error) {
        console.error("The settlement could not be performed.", error);
        this.finish();
      }
      if (DealMoment.now === this) {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
    return this;
  }

  /**
   * One frame. The clock starts when the page stands still: the page's own trip to the sheet, and
   * the frames painted on the sheet, come first.
   *
   * :param time: Now, in milliseconds.
   */
  tick(time) {
    const moved = Math.abs(window.scrollY - this.scroll) >= 2;
    this.scroll = window.scrollY;
    if (moved && !App.trip) {
      // no trip of the page's own: the visitor moved it, with or without an event
      this.finish();
      return;
    }
    if (this.stage.measure() !== this.stage.laid) {
      // the page laid the sheet out again: lay the canvases over it as it is now
      this.stage.set();
      this.still = 0;
      if (this.began !== null) {
        this.stage.draw(this.shown);
      }
    }
    if (this.began === null) {
      this.still = moved ? 0 : this.still + 1;
      if (this.still < 3 && time - this.from < DealMoment.STILL_MS) {
        return;
      }
      // the air is as large as the window: lay it over the part of the page now in it
      if (this.stage.scroll !== window.scrollY) {
        this.stage.set();
      }
      this.began = time;
    }
    const step = Math.floor((time - this.began) / DealMoment.FRAME_MS + 0.001);
    if (step >= this.stage.length) {
      this.finish();
    } else if (step !== this.shown) {
      this.shown = step;
      this.stage.draw(step);
    }
  }

  /**
   * End it: the finished sheet, at once.
   */
  finish() {
    if (DealMoment.now !== this) {
      return;
    }
    DealMoment.now = null;
    for (const name of DealMoment.ENDS) {
      window.removeEventListener(name, this.onEnd, {capture: true});
    }
    window.removeEventListener("resize", this.finish);
    this.stage.clear();
  }
}
