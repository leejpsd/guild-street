// Tally House's counting board: the picture of a settlement on the first screen.
//
// A chequered cloth in columns, one for each public step of the discount, with the tally
// stick above it as the scale and the steps written under the stick from the start. Three
// rows: what the buyer's budget needs (a brass counter), the price code sets (a pewter
// counter) and the sellers' own limits, under wax.
//
// The page never knows the sellers' limits, so before a settlement their wax lies sealed off
// the cloth, past the last column: on no step at all. A settlement tells the buyer a band two
// steps wide that the most the sellers allow must lie in (the arbiter's rules: the price is
// the step nearest halfway between what the budget needs and what the sellers allow), so when
// one comes back the wax is laid on that band, worked out here from the price and the budget's
// need alone. Then the brass counter slides to what the budget needs, the wax comes in from the
// right, and the pewter counter steps column by column to the price, between the two, where the
// stick is cut.
//
// Display only. Every figure it is given comes from the arbiter's signed answer and the
// sellers' public prices, or from the budget the visitor typed (landing.js works those out);
// it computes positions, not prices. It moves in whole art pixels (var(--px)), and with
// prefers-reduced-motion it shows the end at once.
import { RULES } from "./arbiter-config.js";
import { Dom } from "./dom.js";
import { PixelScale } from "./pixel-scale.js";

/**
 * Draws and moves the counting board.
 */
export class CountingBoard {
  /**
   * One column of the cloth, in art pixels: one public step.
   */
  static CELL = 20;

  /**
   * A wide window's columns: 0% to 25% (styles.css, --cols-default).
   */
  static WIDE = 11;

  /**
   * A counter's width in art pixels.
   */
  static COUNTER = 14;

  /**
   * The cloth's frame, in art pixels: the board is this much wider than its columns.
   */
  static FRAME = 19;

  /**
   * The wax bar's ends, in art pixels: the narrowest it is drawn is its two ends.
   */
  static WAX_ENDS = 11;

  /**
   * Time for the pewter counter to cross one column, and the frames it takes (whole art
   * pixels each).
   */
  static HOP_MS = 170;
  static HOP_FRAMES = 5;

  /**
   * Find the board's parts.
   *
   * :param root: The board element (#board).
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
    const refit = () => this.refit();
    window.addEventListener("pixelscale", refit);
    window.addEventListener("resize", refit);
  }

  /**
   * The number of columns the page shows by default: the style sheet's (--cols-default), and on a
   * phone as many more as its width holds, up to a wide window's.
   *
   * :return: A whole number.
   */
  defaultColumns() {
    const least = Number.parseInt(getComputedStyle(this.root).getPropertyValue("--cols-default"), 10) || 7;
    return Math.max(least, Math.min(CountingBoard.WIDE, this.room()));
  }

  /**
   * The most columns that fit the board's place on the page.
   *
   * :return: A whole number, at least the default.
   */
  maxColumns() {
    return Math.max(this.defaultColumns(), this.room());
  }

  /**
   * How many columns the board's place on the page has room for.
   *
   * :return: A whole number, or 0 when it is not known.
   */
  room() {
    const width = this.root.parentElement ? this.root.parentElement.clientWidth : Infinity;
    const fit = Math.floor((width / PixelScale.cssPixels() - CountingBoard.FRAME) / CountingBoard.CELL);
    return Number.isFinite(fit) ? fit : 0;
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
   * The art-pixel position of a discount's centre on the cloth.
   *
   * :param pct: The discount, in percent.
   * :param stepPct: One step, in percent.
   * :return: Art pixels from the cloth's left edge (not rounded).
   */
  static centre(pct, stepPct) {
    return (pct / stepPct) * CountingBoard.CELL + CountingBoard.CELL / 2;
  }

  /**
   * The art-pixel position of a counter's left edge for a discount.
   *
   * :param pct: The discount, in percent.
   * :param stepPct: One step, in percent.
   * :return: Whole art pixels from the cloth's left edge.
   */
  static position(pct, stepPct) {
    return Math.round(CountingBoard.centre(pct, stepPct) - CountingBoard.COUNTER / 2);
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
   * Put the counters back at the left, the wax off the cloth, and the steps under the stick,
   * as before a settlement.
   */
  reset() {
    if (this.running) {
      this.running.forEach((animation) => animation.cancel());
      this.running = null;
    }
    this.shown = null;
    this.stale = false;
    this.root.classList.remove("is-settled", "is-no-deal");
    this.layout(this.defaultColumns(), RULES.stepPct);
    this.place(this.need, CountingBoard.position(0, 1));
    this.place(this.price, CountingBoard.position(0, 1));
    this.park();
    this.cut.hidden = true;
    for (const value of [this.keyNeed, this.keyPrice]) {
      if (value) {
        value.textContent = "";
      }
    }
  }

  /**
   * Set a counter's resting place.
   *
   * :param counter: The counter.
   * :param x: Art pixels from the cloth's left edge.
   */
  place(counter, x) {
    counter.style.setProperty("--x", String(x));
  }

  /**
   * Lay the wax off the cloth, sealed, past the last column.
   */
  park() {
    if (!this.wax) {
      return;
    }
    this.wax.classList.remove("is-laid");
    this.wax.style.removeProperty("--w");
    this.wax.style.setProperty("--x", String(this.columns * CountingBoard.CELL + 1));
  }

  /**
   * Lay out the columns and their step labels.
   *
   * :param columns: How many columns.
   * :param stepPct: One step, in percent.
   */
  layout(columns, stepPct) {
    this.columns = columns;
    this.root.style.setProperty("--cols", String(columns));
    const labels = [];
    for (let column = 0; column < columns; column += 1) {
      labels.push(Dom.element("li", CountingBoard.pctText(column * stepPct)));
    }
    this.steps.replaceChildren(...labels);
    this.steps.hidden = false;
    this.spaceLabels();
  }

  /**
   * Lay the board out again when the window has room for another number of columns: a wide
   * window's 11 columns do not fit a phone's width, and a phone's 7 leave a wide one bare. A
   * settlement on the board stays on it, each piece on its own step. While the pieces are still
   * moving it waits for them.
   */
  refit() {
    if (!this.columns) {
      return;
    }
    if (this.running) {
      this.stale = true;
      return;
    }
    this.stale = false;
    const plan = this.shown ? this.plan(this.shown) : null;
    const columns = plan ? plan.columns : this.defaultColumns();
    if (columns === this.columns) {
      this.spaceLabels();
      return;
    }
    this.layout(columns, plan ? this.shown.stepPct : RULES.stepPct);
    this.park();
    if (plan) {
      this.place(this.need, plan.needX);
      this.layWax(plan);
      this.cutAt(plan);
    }
  }

  /**
   * Where everything lies for a settlement, in the columns that fit the page now.
   *
   * :param result: As show() takes it.
   * :return: {columns, needX, priceX (null for no deal), wax: {from, to} (null for no deal)},
   *   in art pixels from the cloth's left edge.
   */
  plan(result) {
    const stepPct = result.stepPct;
    const band = result.pricePct === null ? null : CountingBoard.sealedBand(result.needPct, result.pricePct, stepPct, result.shared);
    const far = Math.max(result.needPct, result.pricePct === null ? 0 : result.pricePct, band ? band.to : 0);
    const columns = Math.min(this.maxColumns(), Math.max(this.defaultColumns(), Math.ceil(far / stepPct) + 1));
    const last = columns * CountingBoard.CELL;
    const from = band ? Math.round(CountingBoard.centre(band.from, stepPct)) : 0;
    return {
      columns: columns,
      needX: CountingBoard.position(Math.min(result.needPct, (columns - 1) * stepPct), stepPct),
      priceX: result.pricePct === null ? null : CountingBoard.position(result.pricePct, stepPct),
      wax: band ? {from: from, to: Math.min(last, Math.max(from + CountingBoard.WAX_ENDS, Math.round(CountingBoard.centre(band.to, stepPct))))} : null,
    };
  }

  /**
   * Lay the wax on the band a deal tells.
   *
   * :param plan: From plan().
   */
  layWax(plan) {
    if (!plan.wax || !this.wax) {
      return;
    }
    this.wax.style.setProperty("--x", String(plan.wax.from));
    this.wax.style.setProperty("--w", String(plan.wax.to - plan.wax.from));
    this.wax.classList.add("is-laid");
  }

  /**
   * Set the pewter counter on the price, and cut the stick there.
   *
   * :param plan: From plan().
   */
  cutAt(plan) {
    if (plan.priceX === null) {
      return;
    }
    this.place(this.price, plan.priceX);
    this.cut.style.setProperty("--x", String(plan.priceX + CountingBoard.COUNTER / 2));
    this.cut.hidden = false;
  }

  /**
   * Label every other step when a step is too narrow for its words (the street's art pixel
   * is small on a phone): "12.5%" needs about 36 CSS pixels.
   */
  spaceLabels() {
    this.steps.classList.toggle("is-sparse", CountingBoard.CELL * PixelScale.cssPixels() < 38);
  }

  /**
   * Move an element to its place from where it was, a whole number of art pixels per frame,
   * and leave no transform at rest.
   *
   * :param element: The counter or the wax.
   * :param from: Where it was, in art pixels.
   * :param to: Where it goes, in art pixels.
   * :param ms: How long.
   * :param frames: In how many steps.
   * :return: A promise that settles when it stands still.
   */
  async slide(element, from, to, ms, frames) {
    const px = PixelScale.cssPixels();
    const move = element.animate([
      {transform: `translateX(${(from - to) * px}px)`},
      {transform: "translateX(0)"},
    ], {duration: ms, easing: `steps(${Math.max(1, frames)}, end)`});
    this.running.push(move);
    await move.finished.catch(() => null);
  }

  /**
   * Show a settlement: the budget's need, the sellers' band, the price, the cut.
   *
   * :param result: {needPct, pricePct (null for no deal), stepPct, shared (true when the
   *   budget was shared)}.
   * :return: A promise that settles when everything stands still.
   */
  async show(result) {
    this.reset();
    this.shown = result;
    const stepPct = result.stepPct;
    const plan = this.plan(result);
    const { columns, needX, priceX } = plan;
    this.layout(columns, stepPct);
    this.park();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = CountingBoard.position(0, stepPct);
    this.running = [];
    // The brass counter: what the budget needs.
    this.place(this.need, needX);
    if (!reduce) {
      await this.slide(this.need, start, needX, 120 + Math.abs(needX - start) * 9, Math.round(Math.abs(needX - start) / 2));
    }
    // The wax: laid on the band a deal tells, coming in from where it lay sealed.
    if (plan.wax && this.wax) {
      const from = plan.wax.from;
      const parked = columns * CountingBoard.CELL + 1;
      if (!reduce) {
        await this.slide(this.wax, parked, from, 120 + Math.abs(parked - from) * 6, Math.round(Math.abs(parked - from) / 3));
      }
      this.layWax(plan);
    }
    // The pewter counter: the price, column by column, between the two.
    if (priceX !== null) {
      let from = start;
      const hops = Math.round((priceX - start) / CountingBoard.CELL);
      for (let hop = 1; !reduce && hop <= hops; hop += 1) {
        const to = hop === hops ? priceX : start + hop * CountingBoard.CELL;
        this.place(this.price, to);
        await this.slide(this.price, from, to, CountingBoard.HOP_MS, CountingBoard.HOP_FRAMES);
        from = to;
      }
      this.cutAt(plan);
    }
    this.running.forEach((animation) => animation.cancel());
    this.running = null;
    if (this.keyNeed) {
      this.keyNeed.textContent = CountingBoard.pctText(Math.round(result.needPct * 10) / 10);
    }
    if (this.keyPrice && result.pricePct !== null) {
      this.keyPrice.textContent = `${CountingBoard.pctText(Math.round(result.pricePct * 10) / 10)} off`;
    }
    this.root.classList.add(priceX === null ? "is-no-deal" : "is-settled");
    if (this.stale) {
      this.refit();
    }
  }
}
