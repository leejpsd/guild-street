// The settlement, performed (design/quest-board/p5-deal-moment, direction B; the user's choice,
// 2026-12-23). When Tally House's signed answer comes, the sheet lies still and the hall does the
// work: the three tools that hang on the wall beside the board leave their hooks one after another,
// do one job each and go home. The twine ties your cap round the stick, the shears shut on it at the
// agreed price and then cut the sheet along its teeth, the ladle leaves the seal. No hand holds
// them: code sets the price. Where no rack shows (a phone, a tablet, a low window) they come in from
// the window's right edge. About two seconds.
//
// What it keeps to:
// - It is drawn over the finished sheet, which js/settle-step.js has already built from the signed
//   answer. Parts of the sheet are held back, whole, until their beat (.hold-*, board-world.css),
//   and nothing is ever counted up. The words stay in the page for a screen reader all the while.
// - The wax over the team's limit never moves, and no tool goes near it.
// - Every key, press, touch and scroll ends it at once, and still does what it does. Nothing takes
//   focus and nothing scrolls the page: the page's own trip to the sheet (App.travel) comes first.
// - At the end everything added is taken away: what is left is the finished sheet itself.
// - It plays once for a sheet (its id), and never with prefers-reduced-motion, forced colours, or
//   where a picture did not load: then the finished sheet is simply there.
// - One art pixel is one canvas pixel, moved in whole steps, at most 30 drawings a second. What is
//   shown is worked out from the time alone, so a slow frame only leaves drawings out.
import { App } from "./board.js";

/**
 * The hall's tools at work on one sheet: what is shown at each drawing, on canvases over the sheet.
 */
export class DealStage {
  /**
   * The parts of the sheet that can be held back, each a class on it (board-world.css).
   */
  static PARTS = ["price", "why", "terms", "cap", "cut", "wax", "seal", "signed", "from"];

  /**
   * When each thing happens, in drawings of 1/30 s: a deal's, and a "No deal"'s. From the price to
   * the shears' leaving it is a third of a second: the eye reads the figure before it is led away.
   */
  static DEAL = {coil: 1, tied: 10, untie: 13, home1: 20, shears: 9, over: 18, price: 23, back: 33, run: 44, off: 56, home2: 63, ladle: 50, dip: 58, seal: 59, lift: 61, end: 62, home3: 69, done: 70};
  static NONE = {shears: 2, there: 9, back: 15, done: 23};

  /**
   * The pictures: the board's own, and the tools off their hooks.
   */
  static BOARD_ART = ["chiro-edge", "chiro-edge-top", "chiro-word-yours", "chiro-word-theirs", "oak", "wax-strip-l", "wax-strip"];
  static TOOL_ART = ["word-whole", "shears", "shears-up", "shears-up-shut", "shears-lying", "shears-lying-shut", "coil", "ladle", "rack-c", "rack-cs", "rack-s", "rack-sl", "rack-l"];

  /**
   * :param sheet: The finished sheet, #settle-result.
   * :param scene: "deal", or "no-deal".
   * :param art: The pictures by name.
   */
  constructor(sheet, scene, art) {
    this.sheet = sheet;
    this.scene = scene;
    this.art = art;
    this.desk = sheet.closest("#desk");
    this.on = [];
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
    this.wide = window.innerWidth > 640;
    this.sheet.classList.add("is-acting");
    this.places = this.read();
    this.setFloor();
    this.setRack();
    const edge = Math.ceil((window.innerWidth - this.sheet.getBoundingClientRect().left) / this.unit) + 6;
    const P = this.places;
    if (this.scene !== "deal") {
      const y = Math.round(P.sheet.h * 0.45);
      this.at = {shears: this.rack.full ? this.rack.shears : {x: edge, y: y}, there: {x: P.sheet.w - 6, y: y}};
      this.draw(0);
      return;
    }
    this.setBand();
    // each tool's places: its hook, its work, and the way between
    const off = (y) => ({x: edge, y: y});
    this.at = {
      left: {x: P.band.x - 40, y: P.band.y + 7},
      right: {x: P.band.x + P.band.w + 4, y: P.band.y + 7},
      shears: this.rack.full ? this.rack.shears : off(P.band.y + 20),
      ladle: this.rack.full ? this.rack.ladle : off((P.seal || P.band).y - 20),
    };
    if (P.seal) {
      this.at.seal = {x: P.seal.x + 10, y: P.seal.y + P.seal.h - 40};
    }
    // a price that has no stick (the public quotes, or the budget shared) has nothing to tie or cut
    // there: it is on the sheet from the start, and the shears go straight to the teeth
    this.first = P.stick ? 0 : DealStage.DEAL.back;
    if (P.stick) {
      this.setWax();
      this.at.coil = this.rack.full ? this.rack.coil : off(P.stick.y - 12);
      this.at.tie = {x: Math.max(P.string.x - 12, P.quotes.x + P.quotes.w + 2), y: P.stick.y - 24};
      this.at.shears = this.rack.full ? this.rack.shears : off(P.stick.y + 8);
      this.at.under = {x: P.cut.x - 7, y: P.stick.y - 2};
      this.at.low = P.cap.y + P.cap.h + 6;
    }
    this.draw(0);
  }

  /**
   * The parts of the finished sheet the tools go to, in art pixels from the sheet's top left corner.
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
      band: box(".chiro-cut"), seal: box(".chiro-seal"), stick: box(".tally-stick"), string: box(".tally-string"),
      cut: box(".tally-cut"), wax: box(".tally-wax"), quotes: box(".tally-at.is-public .tally-words"), cap: box(".tally-at.is-need"),
    };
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
    frame.style.cssText = `top:${window.scrollY}px;height:${window.innerHeight}px`;
    canvas.style.cssText = `left:${sheet.left - left * u}px;top:${sheet.top - top * u}px;width:${canvas.width * u}px;height:${canvas.height * u}px`;
    frame.append(canvas);
    document.body.append(frame);
    this.on.push(frame);
    this.floor = {pen: pen, left: left, top: top, width: canvas.width, height: canvas.height};
  }

  /**
   * The strip of the cut across the sheet, drawn column by column: whole, cut, or parted.
   */
  setBand() {
    const box = this.$(".chiro-cut");
    const width = this.places.band.w;
    const [canvas, pen] = DealStage.canvas(width, 27, "act-band");
    canvas.style.cssText = `width:${width * this.unit}px;height:${27 * this.unit}px`;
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
    this.band = {pen: pen, width: width, tooth: ((width - 12) / 2) % 12, word: Math.round((width - 204) / 2), lip: lip};
  }

  /**
   * :param point: How far along the cut has come, in art pixels; the halves part behind it.
   */
  drawBand(point) {
    const {pen, width, tooth, word, lip} = this.band;
    const slice = (name, sx, x, y) => {
      const picture = this.art[name];
      if (sx >= 0 && sx < picture.width) {
        pen.drawImage(picture, sx, 0, 1, picture.height, x, y, 1, picture.height);
      }
    };
    pen.clearRect(0, 0, width, 27);
    for (let x = 0; x < width; x += 1) {
      const gap = point - x < 0 ? -1 : Math.min(3, Math.floor((point - x) / 30));
      if (gap < 0) {
        slice("word-whole", x - word, x, 0);
        continue;
      }
      const t = ((x - tooth) % 12 + 12) % 12;
      pen.drawImage(this.art.oak, x % 60, 0, 1, 7 + gap, x, 12, 1, 7 + gap);
      slice("chiro-edge", t, x, 12 + gap);
      slice("chiro-word-theirs", x - word, x, 12 + gap);
      slice("chiro-edge-top", t, x, 12);
      slice("chiro-word-yours", x - word, x, 0);
      if (gap === 0) {
        pen.fillStyle = "#4a2a20";
        pen.fillRect(x, 12 + lip[t], 1, 1);
      }
    }
  }

  /**
   * The wax from the cap to the cut: the stick is under wax from the visitor's cap on until the
   * shears shut, and only this much of it comes off.
   */
  setWax() {
    const P = this.places;
    const picture = this.art[P.stick.h > 18 ? "wax-strip-l" : "wax-strip"];
    const from = P.string.x + 3;
    const width = Math.max(0, P.wax.x - from);
    const [canvas, pen] = DealStage.canvas(width, picture.height, "act-wax");
    canvas.style.cssText = `left:${(from - P.stick.x) * this.unit}px;top:${-this.unit}px;width:${width * this.unit}px;height:${picture.height * this.unit}px`;
    for (let x = 0; x < width; x += 1) {
      pen.drawImage(picture, ((x - width) % picture.width + picture.width) % picture.width, 0, 1, picture.height, x, 0, 1, picture.height);
    }
    this.$(".tally-stick").append(canvas);
    this.on.push(canvas);
    this.wax = {canvas: canvas, from: from, width: width, height: picture.height};
  }

  /**
   * The wax in three pieces, each fallen by its own number of art pixels: it goes to crumbs on the
   * way, and is gone before the words below.
   */
  dropWax(drops) {
    const {canvas, from, width, height} = this.wax;
    const {pen, left, top} = this.floor;
    const y0 = top + this.places.stick.y - 1;
    // where it breaks: two ragged lines, the same every time
    const rag = [0, 1, 1, 2, 1, 0, 0, -1, -1, 0, 1, 2, 2, 1, 0, -1, 0, 1, 0, 0, 1];
    const edge = (n, y) => n === 0 ? 0 : (n === 3 ? width : Math.round((width * n) / 3) + rag[(y + n * 5) % rag.length]);
    drops.forEach((down, n) => {
      if (down > 60) {
        return;
      }
      const crumbs = down < 26 ? 0 : (down < 50 ? 3 : 5);
      for (let y = 0; y < height; y += 1) {
        const [a, b] = [edge(n, y), edge(n + 1, y)];
        if (!crumbs) {
          if (b > a) {
            pen.drawImage(canvas, a, y, b - a, 1, left + from + a, y0 + y + down, b - a, 1);
          }
          continue;
        }
        for (let x = a; x < b; x += 1) {
          if (((x >> 1) * 7 + (y >> 1) * 5) % 8 >= crumbs) {
            pen.drawImage(canvas, x, y, 1, 1, left + from + x, y0 + y + down, 1, 1);
          }
        }
      }
    });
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
   * :param gone: The tools off their hooks: "c" the twine, "s" the shears, "l" the ladle, in that order.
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
   */
  put(name, {x, y}, lift = 3) {
    const {pen, left, top} = this.floor;
    const picture = this.art[name];
    this.shades = this.shades || {};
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
   * :param stick: Whether the sheet has a stick.
   * :param wide: Whether the letterhead stands beside "Deal", clear of the first beat.
   */
  static held(n, stick = true, wide = true) {
    const at = DealStage.DEAL;
    const held = [];
    if (stick) {
      held.push(...(n < at.tied ? ["cap"] : []), ...(n < at.price ? ["price", "cut"] : []), ...(n < at.run ? ["why", "terms", "wax", ...(wide ? ["from"] : [])] : []));
    }
    held.push(...(n < at.seal ? ["seal"] : []), ...(n < at.end ? ["signed"] : []));
    return held;
  }

  /**
   * How many drawings the performance has.
   */
  get length() {
    return this.scene === "deal" ? DealStage.DEAL.done - (this.first || 0) : DealStage.NONE.done;
  }

  /**
   * Show one drawing.
   *
   * :param step: The drawing, from 0.
   */
  draw(step) {
    const {pen, width, height} = this.floor;
    pen.clearRect(0, 0, width, height);
    if (this.scene === "deal") {
      this.drawDeal(step + this.first);
    } else {
      this.drawNoDeal(step);
    }
  }

  drawDeal(n) {
    const at = DealStage.DEAL;
    const H = this.at;
    const P = this.places;
    const held = DealStage.held(n, Boolean(P.stick), this.wide);
    for (const part of DealStage.PARTS) {
      this.sheet.classList.toggle(`hold-${part}`, held.includes(part));
    }
    if (P.stick) {
      this.drawStick(n);
    }
    // the shears along the teeth: the sheet is cut up to their points
    const x = n < at.run ? H.left.x : DealStage.mix(H.left.x, H.right.x, (n - at.run) / (at.off - at.run));
    this.drawBand(n < at.run ? -1 : x - P.band.x + 22);

    let gone = "";
    if (P.stick && n >= at.coil && n < at.home1) {
      gone += "c";
      this.drawTwine(n);
    }
    if (n >= (P.stick ? at.shears : at.back + 1) && n < at.home2) {
      gone += "s";
      this.drawShears(n, x);
    }
    if (H.seal && n >= at.ladle && n < at.home3) {
      gone += "l";
      const down = {x: H.seal.x, y: H.seal.y + 4};
      this.put("ladle", n < at.dip ? DealStage.way(H.ladle, H.seal, n - at.ladle + 1, at.dip - at.ladle)
        : (n < at.lift ? down : DealStage.way(H.seal, H.ladle, n - at.lift + 1, at.home3 - at.lift, true)));
    }
    this.take(gone);
  }

  /**
   * On the stick: the string goes on from the top down, in three turns, and at the cut the wax
   * between it and the cut comes off.
   */
  drawStick(n) {
    const at = DealStage.DEAL;
    const turns = Math.max(0, Math.min(3, n - at.tied + 3));
    this.$(".tally-string").style.clipPath = turns < 3 ? `inset(0 0 ${100 - (turns * 100) / 3}% 0)` : "";
    this.wax.canvas.style.display = n < at.price ? "" : "none";
    if (n >= at.price) {
      const fallen = n - at.price;
      this.dropWax([1, 0, 2].map((late) => fallen < late ? 0 : (fallen - late + 1) * (fallen - late + 2)));
    }
  }

  drawTwine(n) {
    const at = DealStage.DEAL;
    const H = this.at;
    const P = this.places;
    const there = at.tied - 2;
    const place = n < there ? DealStage.way(H.coil, H.tie, n - at.coil + 1, there - at.coil)
      : (n < at.untie ? H.tie : DealStage.way(H.tie, H.coil, n - at.untie + 1, at.home1 - at.untie, true));
    if (n >= at.tied && n < at.untie + 2) {
      // the twine still runs from the stick to its coil, a little slack
      const a = {x: P.string.x + 2, y: P.stick.y - 2};
      const b = {x: place.x + 16, y: place.y + 20};
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
      const slack = Math.min(4, Math.round(steps / 12));
      for (let i = 0; i <= steps; i += 1) {
        const part = i / steps;
        this.floor.pen.fillStyle = i % 3 ? "#a08a2c" : "#6f5a1c";
        this.floor.pen.fillRect(this.floor.left + DealStage.mix(a.x, b.x, part), this.floor.top + DealStage.mix(a.y, b.y, part) + Math.round(slack * 4 * part * (1 - part)), 1, 1);
      }
    }
    this.put("coil", place);
  }

  drawShears(n, x) {
    const at = DealStage.DEAL;
    const H = this.at;
    if (n >= at.off) {
      this.put("shears", DealStage.way({x: H.right.x + 10, y: H.right.y - 6}, H.shears, n - at.off + 1, at.home2 - at.off, true));
    } else if (n >= at.run) {
      this.put((n - at.run) % 4 < 2 ? "shears-lying" : "shears-lying-shut", {x: x, y: H.left.y});
    } else if (!H.under) {
      // no stick: from the wall along the strip to the sheet's left edge
      this.put("shears-lying", DealStage.along([H.shears, H.right, H.left], (n - at.back) / (at.run - at.back)));
    } else if (n < at.over) {
      this.put(n < at.shears + 4 ? "shears" : "shears-up", DealStage.way(H.shears, H.under, n - at.shears + 1, at.over - at.shears));
    } else if (n < at.back) {
      this.put(n < at.price ? "shears-up" : "shears-up-shut", H.under);
    } else {
      // round to the sheet's left edge, by the part of the sheet that has no words yet
      const round = [H.under, {x: H.under.x, y: H.low}, {x: H.left.x, y: H.low}, H.left];
      this.put(n < at.back + 2 ? "shears-up" : "shears-lying", DealStage.along(round, (n - at.back + 1) / (at.run - at.back)));
    }
  }

  /**
   * No deal: every word is there at once. The shears come as far as the sheet's edge, find nothing
   * to cut, and go back.
   */
  drawNoDeal(n) {
    const at = DealStage.NONE;
    const H = this.at;
    if (n < at.shears || n >= at.done) {
      this.take("");
      return;
    }
    this.take("s");
    this.put("shears", n < at.there ? DealStage.way(H.shears, H.there, n - at.shears + 1, at.there - at.shears)
      : (n < at.back ? H.there : DealStage.way(H.there, H.shears, n - at.back + 1, at.done - at.back, true)));
  }

  /**
   * Take everything away: what is left is the finished sheet, as it was built.
   */
  clear() {
    this.on.splice(0).forEach((node) => node.remove());
    if (this.rack) {
      this.take("");
    }
    this.sheet.classList.remove("is-acting", ...DealStage.PARTS.map((part) => `hold-${part}`));
    const cut = this.$(".chiro-cut");
    if (cut) {
      cut.classList.remove("is-acted");
    }
    const string = this.$(".tally-string");
    if (string) {
      string.style.clipPath = "";
      if (!string.getAttribute("style")) {
        string.removeAttribute("style");
      }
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
   * The one playing now, or null.
   */
  static now = null;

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
    DealMoment.end();
    return new DealMoment(new DealStage(sheet, outcome, DealMoment.art)).start();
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
   * :param stage: What draws: {set(), measure(), laid, scroll, draw(step), length, clear()}.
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
