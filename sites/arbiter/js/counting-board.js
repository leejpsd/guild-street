// Tally House's counting table: the scale under the two letters, where a price is worked out.
//
// The table's chequered edge has a column for each public step of the discount, under a tally stick
// with a notch over each. It runs the way the letters above it lie: the sellers' side is the left,
// where the discount is deepest, and the buyer's side the right, so the money grows to the right
// and the price comes to lie between the two. On the first row are the two sides, a brass counter
// for what the budget needs and wax for the sellers' own limit; on the second is the price, a pewter
// counter.
//
// Before a settlement each side's piece lies on its own letter, and the pewter counter on 0%, the
// public price. The brass counter goes to what the budget needs as soon as a settlement is asked
// for: that is the budget against the public prices, both in this page. The page never knows the
// sellers' limits. A settlement tells the buyer a band two steps wide that the most the sellers allow
// must lie in (the arbiter's rules: the price is the step nearest halfway between what the budget
// needs and what the sellers allow), so when an answer comes the wax is laid on that band, worked
// out here from the price and the budget's need alone. Then the pewter counter goes from the public
// price, column by column, to the price, where the stick is cut.
//
// Display only. Every figure it is given comes from the arbiter's signed answer and the
// sellers' public prices, or from the budget the visitor set (landing.js works those out);
// it computes positions, not prices. Everything moves in whole art pixels (var(--px)), and with
// prefers-reduced-motion it shows the end at once.
import { RULES } from "./arbiter-config.js";
import { Dom } from "./dom.js";
import { FrameSnap, PixelScale } from "./pixel-scale.js";

/**
 * Draws the table and moves the pieces on it.
 */
export class CountingBoard {
  /**
   * The scale's columns, 0% to 25% in public steps, and how many of them lie between two figures.
   */
  static COLUMNS = 11;
  static FIGURES = 2;

  /**
   * The table, in art pixels: the narrowest and widest column, one row of the chequered edge, the
   * frame (its left and right sides together), and the cloth left bare at the two ends of the scale
   * together, at least and at most.
   */
  static CELL = [12, 64];
  static ROW = 18;
  static FRAME = 19;
  static BARE = [2, 20];

  /**
   * The wall left beside the table, in art pixels: in a window from PixelScale.WIDE on, and in a
   * narrower one.
   */
  static WALL = [10, 2];

  /**
   * The pieces, in art pixels: a counter's face, and the narrowest the wax is laid (its two ends).
   */
  static COUNTER = 14;
  static WAX = 16;
  static WAX_ENDS = 11;

  /**
   * How long each piece takes, in milliseconds, in the first settlement of a visit and in every later
   * one: whoever settles again knows how it goes and waits for one number. "hop" is one column of the
   * pewter counter.
   */
  static FIRST = {need: 460, wax: 460, hop: 110, rest: 160};
  static AGAIN = {need: 200, wax: 240, hop: 50, rest: 60};

  /**
   * The drawings a second that a piece moves in.
   */
  static RATE = 30;

  /**
   * Find the table's parts.
   *
   * :param root: The table (#board).
   */
  constructor(root) {
    this.root = root;
    this.need = root.querySelector("#counter-need");
    this.price = root.querySelector("#counter-price");
    this.wax = root.querySelector("#wax-mark");
    this.cut = root.querySelector("#tally-cut");
    this.steps = root.querySelector("#board-steps");
    this.keyNeed = root.querySelector("#key-need-value");
    this.keyPrice = root.querySelector("#key-price-value");
    this.running = null;
    this.shown = null;
    this.stale = false;
    this.settled = 0;
    const refit = () => this.refit();
    window.addEventListener("pixelscale", refit);
    window.addEventListener("resize", refit);
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(refit).observe(root);
    }
  }

  /**
   * The table's size for a window, in whole art pixels.
   *
   * :param room: The window's width in art pixels.
   * :param wide: Whether it is a wide window.
   * :return: {width, cell, side}: the table with its frame, one column, and the bare cloth at each
   *   end of the scale.
   */
  static fit(room, wide) {
    const [least, most] = CountingBoard.CELL;
    const columns = CountingBoard.COLUMNS;
    const wall = CountingBoard.WALL[wide ? 0 : 1];
    let inner = Math.min(Math.floor(room + 0.01) - 2 * wall - CountingBoard.FRAME, most * columns + CountingBoard.BARE[1]);
    inner -= inner % 2;
    const cell = Math.max(least, 2 * Math.floor(Math.min(most, (inner - CountingBoard.BARE[0]) / columns) / 2));
    return {width: inner + CountingBoard.FRAME, cell: cell, side: Math.max(0, (inner - cell * columns) / 2)};
  }

  /**
   * Write a step in percent as the arbiter writes it: "0%", "2.5%", "15%".
   *
   * :param pct: The percentage.
   * :return: The text.
   */
  static pctText(pct) {
    return `${Number.parseFloat(pct.toFixed(2))}%`;
  }

  /**
   * Where a discount's middle is on the scale: 0% in the last column, the deepest in the first. One
   * deeper than the scale lies at its end.
   *
   * :param pct: The discount, in percent.
   * :param stepPct: One step, in percent.
   * :param cell: One column, in art pixels.
   * :return: Art pixels from the scale's left end (not rounded).
   */
  static centre(pct, stepPct, cell) {
    return Math.max(0, CountingBoard.COLUMNS - 1 - pct / stepPct) * cell + cell / 2;
  }

  /**
   * Where a counter's left edge is for a discount.
   *
   * :param pct: The discount, in percent.
   * :param stepPct: One step, in percent.
   * :param cell: One column, in art pixels.
   * :return: Whole art pixels from the scale's left end.
   */
  static position(pct, stepPct, cell) {
    return Math.round(CountingBoard.centre(pct, stepPct, cell) - CountingBoard.COUNTER / 2);
  }

  /**
   * The band the most the sellers allow must lie in, as the buyer can work it out from a
   * deal: the price is the step nearest halfway between the budget's need and the sellers'
   * most, so the most is within one step of twice the price less the need, and never below
   * the price. When no step fitted and the budget was shared, less than one step of room was
   * left above the need.
   *
   * :param needPct: What the budget needs, in percent.
   * :param pricePct: The price's discount, in percent.
   * :param stepPct: One step, in percent.
   * :param shared: True when the budget was shared (no step fitted).
   * :return: {from, to} in percent.
   */
  static sealedBand(needPct, pricePct, stepPct, shared) {
    if (shared) {
      const next = Math.ceil(needPct / stepPct - 1e-9) * stepPct;
      return {from: needPct, to: next > needPct ? next : needPct + stepPct};
    }
    const mirror = 2 * pricePct - needPct;
    return {from: Math.max(pricePct, mirror - stepPct), to: mirror + stepPct};
  }

  /**
   * Where everything lies on the scale for a settlement.
   *
   * :param result: As show() takes it.
   * :param cell: One column, in art pixels.
   * :return: {needX, priceX (null for no deal), wax: {x, w} (null for no deal)}, in art pixels from
   *   the scale's left end.
   */
  static plan(result, cell) {
    const {needPct, pricePct, stepPct, shared} = result;
    const band = pricePct === null ? null : CountingBoard.sealedBand(needPct, pricePct, stepPct, shared);
    let wax = null;
    if (band) {
      const right = Math.round(CountingBoard.centre(band.from, stepPct, cell));
      const left = Math.round(CountingBoard.centre(band.to, stepPct, cell));
      wax = {x: Math.max(0, Math.min(left, right - CountingBoard.WAX_ENDS)), w: Math.max(CountingBoard.WAX_ENDS, right - left)};
    }
    return {
      needX: CountingBoard.position(needPct, stepPct, cell),
      priceX: pricePct === null ? null : CountingBoard.position(pricePct, stepPct, cell),
      wax: wax,
    };
  }

  /**
   * The way of a piece from where it was to its place, in whole art pixels: quick at first and slow at
   * the end.
   *
   * :param from: {x, y}, where it was.
   * :param to: {x, y}, its place.
   * :param ms: How long it takes.
   * :param lift: How high over a straight way its middle is, in art pixels.
   * :return: The list of {x, y} it is at, one for each drawing, the last one its place.
   */
  static way(from, to, ms, lift = 0) {
    const drawings = Math.max(1, Math.round((ms / 1000) * CountingBoard.RATE));
    return Array.from({length: drawings + 1}, (_, i) => {
      const part = 1 - (1 - i / drawings) ** 2;
      return {x: Math.round(from.x + (to.x - from.x) * part), y: Math.round(from.y + (to.y - from.y) * part - 4 * lift * part * (1 - part))};
    });
  }

  // ------------------------------------------------------------------ where the pieces rest
  /**
   * Put the pieces back as before a settlement: each side's on its own letter, the pewter counter on
   * the public price, the stick whole.
   *
   * :param needPct: What the budget needs, once the visitor sets one of their own: its counter then
   *   stays on the scale, to be dragged. Null before that.
   */
  reset(needPct = null) {
    this.stop();
    this.shown = null;
    this.held = needPct;
    this.stale = false;
    this.root.classList.remove("is-settled", "is-no-deal");
    this.refit();
  }

  /**
   * End every movement where it is.
   */
  stop() {
    if (this.running) {
      this.running.forEach((animation) => animation.cancel());
      this.running = null;
    }
  }

  /**
   * Set a piece's resting place.
   *
   * :param piece: The counter or the wax.
   * :param x: Art pixels from the scale's left end.
   * :param y: Art pixels from its top.
   */
  place(piece, {x, y}) {
    piece.style.setProperty("--x", String(x));
    piece.style.setProperty("--y", String(y));
  }

  /**
   * Where a side's piece lies on its letter: over the middle of the letter's foot.
   *
   * :param side: "theirs" or "yours".
   * :param size: The piece's width, in art pixels.
   * :return: {x, y} in art pixels from the scale's left end and top, or off the table when there is
   *   no letter to be seen.
   */
  onLetter(side, size) {
    const letter = this.root.querySelector(`.post.is-${side}`);
    const cloth = this.root.querySelector(".cloth");
    const unit = PixelScale.cssPixels();
    const [from, box] = [cloth, letter].map((node) => node.getBoundingClientRect());
    return {
      x: Math.round((box.left + box.width / 2 - from.left) / unit) - Math.ceil(size / 2),
      y: Math.round((box.bottom - from.top) / unit) - Math.ceil(size / 2) - 1,
    };
  }

  /**
   * Lay the table out for the window as it is now, and everything on it. A settlement stays on it, each
   * piece on its own step. While the pieces are still moving it waits for them.
   */
  refit() {
    if (this.running) {
      this.stale = true;
      return;
    }
    this.stale = false;
    this.measure();
    this.label();
    const row = (index) => index * CountingBoard.ROW + 2;
    this.wax.classList.remove("is-laid");
    this.wax.style.removeProperty("--w");
    const plan = this.shown ? CountingBoard.plan(this.shown, this.cell) : null;
    const need = plan ? plan.needX : (Number.isFinite(this.held) ? CountingBoard.position(this.held, RULES.stepPct, this.cell) : null);
    this.place(this.need, need === null ? this.onLetter("yours", CountingBoard.COUNTER) : {x: need, y: row(0)});
    if (plan && plan.wax) {
      this.layWax(plan);
    } else {
      this.place(this.wax, this.onLetter("theirs", CountingBoard.WAX));
    }
    this.place(this.price, {x: plan && plan.priceX !== null ? plan.priceX : CountingBoard.position(0, 1, this.cell), y: row(1)});
    this.cut.hidden = !plan || plan.priceX === null;
    if (!this.cut.hidden) {
      this.cut.style.setProperty("--x", String(plan.priceX + CountingBoard.COUNTER / 2));
    }
    this.caption(plan);
    this.draw();
  }

  /**
   * Give the table its size for the window (styles.css --table, --cell, --side).
   */
  measure() {
    const across = document.documentElement.clientWidth;
    const {width, cell, side} = CountingBoard.fit(across / PixelScale.cssPixels(), across >= PixelScale.WIDE);
    this.cell = cell;
    this.side = side;
    const page = document.documentElement;
    for (const [name, value] of [["--table", width], ["--cell-art", cell], ["--side-art", side]]) {
      page.style.setProperty(name, String(value));
    }
  }

  /**
   * Write the scale's figures, once.
   */
  label() {
    if (this.steps.children.length) {
      return;
    }
    const labels = [];
    for (let column = CountingBoard.COLUMNS - 1; column >= 0; column -= CountingBoard.FIGURES) {
      labels.push(Dom.element("li", CountingBoard.pctText(column * RULES.stepPct)));
    }
    this.steps.replaceChildren(...labels);
  }

  /**
   * Lay the wax on the band a deal tells.
   *
   * :param plan: From plan().
   */
  layWax(plan) {
    this.place(this.wax, {x: plan.wax.x, y: 2});
    this.wax.style.setProperty("--w", String(plan.wax.w));
    this.wax.classList.add("is-laid");
  }

  /**
   * Say beside each piece on the scale what it is, where there is room: on its free side.
   *
   * :param plan: From plan(), or null when only a budget lies there.
   */
  caption(plan) {
    const [sealed, need, price] = [".tag-sealed", ".tag-need", ".tag-price"].map((name) => this.root.querySelector(name));
    const needPct = this.shown ? this.shown.needPct : this.held;
    for (const tag of [sealed, need, price]) {
      tag.hidden = true;
    }
    if (!Number.isFinite(needPct)) {
      return;
    }
    const unit = PixelScale.cssPixels();
    const width = this.cell * CountingBoard.COLUMNS;
    const put = (tag, left, right, floor, ceiling, gap = 3) => {
      tag.hidden = false;
      const wide = Math.ceil(tag.getBoundingClientRect().width / unit);
      const x = right + gap + wide <= ceiling ? right + gap : (left - gap - wide >= floor ? left - gap - wide : null);
      tag.hidden = x === null;
      if (x !== null) {
        tag.style.setProperty("--x", String(x));
      }
    };
    const end = plan && plan.wax ? plan.wax.x : 0;
    const needX = Number(this.need.style.getPropertyValue("--x"));
    this.keyNeed.textContent = CountingBoard.pctText(Math.round(needPct * 10) / 10);
    put(need, needX, needX + CountingBoard.COUNTER, plan && plan.wax ? plan.wax.x + plan.wax.w : 0, width, 7);
    this.root.classList.toggle("is-tight", Boolean(plan && plan.wax) && needX - plan.wax.x - plan.wax.w < 6);
    if (plan && plan.wax) {
      // the sellers' side has only its left free: the budget's counter lies at the wax's right
      put(sealed, end, width, 0, width);
    }
    if (plan && plan.priceX !== null) {
      this.keyPrice.textContent = `${CountingBoard.pctText(Math.round(this.shown.pricePct * 10) / 10)} off`;
      put(price, plan.priceX, plan.priceX + CountingBoard.COUNTER, 0, width);
    }
  }

  // ------------------------------------------------------------------ the drawing
  /**
   * Draw the table's cloth, its chequered edge and the stick, one art pixel to one canvas pixel, from
   * the house's own pictures (art/cloth.png, art/tally-*.png), each column as wide as it is now.
   */
  async draw() {
    const canvas = this.root.querySelector(".board-art");
    if (!canvas || typeof canvas.getContext !== "function") {
      return;
    }
    const names = ["cloth", "tally-notch", "tally-cap-l", "tally-cap-r"];
    const [cloth, notch, left, right] = await Promise.all(names.map((name) => FrameSnap.image(`art/${name}.png`)));
    const unit = PixelScale.cssPixels();
    const from = canvas.getBoundingClientRect();
    const at = (selector) => Math.round((this.root.querySelector(selector).getBoundingClientRect().top - from.top) / unit);
    const [width, height] = [Math.round(from.width / unit), Math.round(from.height / unit)];
    const {cell, side} = this;
    const [edge, stick] = [at(".cloth"), at(".tally")];
    const key = [width, height, cell, side, edge, stick].join(" ");
    if (!width || !height || canvas.dataset.key === key) {
      return;
    }
    canvas.dataset.key = key;
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = false;
    // the bare cloth: the dark square's weave, 15 by 6 art pixels of it
    for (let y = 0; y < height; y += 6) {
      for (let x = 0; x < width; x += 15) {
        pen.drawImage(cloth, 21, 1, 15, 6, x, y, 15, 6);
      }
    }
    // the chequered edge: each square has the picture's own two edges and as much of its weave between
    for (let row = 0; row < 2; row += 1) {
      for (let column = 0; column < CountingBoard.COLUMNS; column += 1) {
        const square = ((column + row) % 2) * 20;
        const [x, y] = [side + column * cell, edge + row * CountingBoard.ROW];
        pen.drawImage(cloth, square, 0, 1, 18, x, y, 1, 18);
        for (let c = 1; c < cell - 1; c += 15) {
          const w = Math.min(15, cell - 1 - c);
          pen.drawImage(cloth, square + 1, 0, w, 18, x + c, y, w, 18);
        }
        pen.drawImage(cloth, square + 19, 0, 1, 18, x + cell - 1, y, 1, 18);
      }
    }
    // the stick, a notch over the middle of each column; without room for its two ends it runs on
    // under the frame
    const capped = side >= 9;
    const start = capped ? side : 0;
    const end = capped ? side + CountingBoard.COLUMNS * cell : width;
    for (let x = start; x < end; x += 1) {
      const along = (((x - side) % cell) + cell) % cell - Math.floor(cell / 2) + 10;
      const inside = x >= side && x < side + CountingBoard.COLUMNS * cell && along >= 4 && along < 16;
      pen.drawImage(notch, inside ? along : [0, 1, 2, 3, 16, 17, 18, 19][((x % 8) + 8) % 8], 0, 1, notch.height, x, stick, 1, notch.height);
    }
    if (capped) {
      pen.drawImage(left, start - left.width, stick);
      pen.drawImage(right, end, stick);
    }
  }

  // ------------------------------------------------------------------ the settlement
  /**
   * Move a piece to its place along a way, and leave no transform at rest.
   *
   * :param piece: The counter or the wax, already at its place.
   * :param ways: One way after another, each from way().
   * :param ms: How long all of it takes.
   * :return: A promise that settles when it lies still.
   */
  async slide(piece, ways, ms) {
    const unit = PixelScale.cssPixels();
    const points = ways.flat();
    const place = points[points.length - 1];
    const move = piece.animate(points.map(({x, y}) => ({
      transform: `translate(${(x - place.x) * unit}px, ${(y - place.y) * unit}px)`,
      easing: "steps(1, end)",
    })), {duration: ms});
    this.running.push(move);
    await move.finished.catch(() => null);
  }

  /**
   * Whether the visitor asks for no movement.
   *
   * :return: True when they do.
   */
  static still() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /**
   * The budget's counter goes to what the budget needs, from its letter or from where it lay.
   *
   * :param needPct: What the budget needs, in percent.
   * :return: A promise that settles when it lies there.
   */
  async ask(needPct) {
    const was = {x: Number(this.need.style.getPropertyValue("--x")), y: Number(this.need.style.getPropertyValue("--y"))};
    this.reset(needPct);
    this.times = this.settled ? CountingBoard.AGAIN : CountingBoard.FIRST;
    const place = {x: CountingBoard.position(needPct, RULES.stepPct, this.cell), y: 2};
    if (CountingBoard.still() || (was.x === place.x && was.y === place.y)) {
      return;
    }
    this.running = [];
    const tag = this.root.querySelector(".tag-need");
    const said = tag.hidden;
    tag.hidden = true;
    await this.slide(this.need, [CountingBoard.way(was, place, this.times.need, was.y === place.y ? 0 : 6)], this.times.need);
    tag.hidden = said;
  }

  /**
   * Show a settlement's price: the wax on its band, the pewter counter on the price, the cut. For "no
   * deal" the wax stays on its letter.
   *
   * :param result: {needPct, pricePct (null for no deal), stepPct, shared (true when the
   *   budget was shared)}.
   * :return: A promise that settles when everything lies still.
   */
  async show(result) {
    this.stop();
    const from = this.onLetter("theirs", CountingBoard.WAX);
    this.shown = result;
    this.settled += 1;
    this.refit();
    const plan = CountingBoard.plan(result, this.cell);
    const [sealed, price] = [".tag-sealed", ".tag-price"].map((name) => this.root.querySelector(name));
    this.root.classList.add(plan.priceX === null ? "is-no-deal" : "is-settled");
    if (plan.priceX === null || CountingBoard.still()) {
      return;
    }
    const times = this.times || CountingBoard.FIRST;
    const said = [sealed.hidden, price.hidden];
    this.running = [];
    // the price waits on the public price, and says nothing yet
    this.cut.hidden = true;
    sealed.hidden = true;
    price.hidden = true;
    const start = {x: CountingBoard.position(0, 1, this.cell), y: CountingBoard.ROW + 2};
    this.place(this.price, start);
    // the wax goes as the lump it was, and is pressed flat where it lands
    this.wax.classList.remove("is-laid");
    const landed = {x: plan.wax.x + Math.round((plan.wax.w - CountingBoard.WAX) / 2), y: 2};
    this.place(this.wax, landed);
    await this.slide(this.wax, [CountingBoard.way(from, landed, times.wax, 6)], times.wax);
    this.layWax(plan);
    sealed.hidden = said[0];
    const hops = Math.max(1, Math.round((start.x - plan.priceX) / this.cell));
    const stops = Array.from({length: hops + 1}, (_, hop) => ({x: hop === hops ? plan.priceX : start.x - hop * this.cell, y: start.y}));
    this.place(this.price, stops[hops]);
    if (start.x !== plan.priceX) {
      await this.slide(this.price, stops.slice(1).map((stop, hop) => CountingBoard.way(stops[hop], stop, times.hop, 3)), hops * times.hop);
    }
    this.cut.hidden = false;
    price.hidden = said[1];
    await this.wait(times.rest);
    this.running = null;
    if (this.stale) {
      this.refit();
    }
  }

  /**
   * Wait, as a movement that stop() ends too.
   *
   * :param ms: How long.
   * :return: A promise that settles then.
   */
  async wait(ms) {
    const pause = this.root.animate([], {duration: ms});
    this.running.push(pause);
    await pause.finished.catch(() => null);
  }
}
