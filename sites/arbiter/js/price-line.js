// The two letters over Tally House's scale, and the price that comes to hang between them.
//
// It is the street's own picture of a settlement (js/letters.js, a generated copy of the desk's file):
// each side's private number in its own opened envelope, the sellers' under wax, a string from one to
// the other, and the price on a slip that hangs from it. Here the letters lie on the table from the
// start, with nothing between them but the button. A settlement runs the twine from the buyer's letter
// to the sellers', pulls it tight, and a folded slip falls on it and opens. With no price each letter
// keeps its own loose end.
//
// The slip takes the button's place: the room for it is kept from the start (styles.css .price-slip),
// so nothing on the page moves when it comes, and the page never has to scroll to it.
//
// Display only, and the visitor's budget is one of the two numbers: only landing.js uses it. Drawn on
// one canvas in whole art pixels, at most 30 drawings a second, worked out from the time alone; with
// prefers-reduced-motion the finished picture is simply there.
import { Dom } from "./dom.js";
import { Letters } from "./letters.js";
import { FrameSnap } from "./pixel-scale.js";

/**
 * The letters, the string and the slip.
 */
export class PriceLine {
  /**
   * How wide an envelope and the slip are on this table, as Letters takes it: [art pixels, CSS
   * pixels]. The table is wider than the desk's sheet, so both are larger here.
   */
  static SIZES = {POST: [138, 230], LEAST: [104, 190], SLIP: [158, 310], UNDER: [170, 290], SAG: 6};

  /**
   * When each thing happens, in drawings of 1/30 s, in the first settlement of a visit and in every
   * later one: the twine is at the sellers' letter at run and still at taut; the slip falls from there,
   * is on the string at land, and is open at open.
   */
  static FIRST = {run: 13, taut: 17, land: 24, open: 31, done: 34};
  static AGAIN = {run: 7, taut: 10, land: 15, open: 19, done: 21};

  /**
   * The string as it is pulled tight, how far down it is as the slip comes to hang on it, how far it
   * hangs slack and from how high the slip falls, as on the street (sites/desk/js/deal-moment.js).
   */
  static TIGHT = [0.45, -0.15, 0.08, 0];
  static DIP = [0.5, 1.1, 1.35, 1.2, 0.9, 0.95, 1];
  static SLACK = 9;
  static FALL = 34;

  /**
   * A price that is the whole budget hangs from the buyer's letter and a nail, not from the sellers'
   * letter (Letters.string()). The street's nail is as dark as this table's cloth, where the string
   * looked cut, so here the same nail is iron, in the tones of the price's counter.
   */
  static IRON = ["#d5d6d8", "#a3a6b0", "#6f7488", "#474a5e"];

  /**
   * Nothing between the letters.
   */
  static NOTHING = {laid: null, slip: null, ends: 0};

  /**
   * :param root: What holds the letters and the words over them (.between).
   */
  constructor(root) {
    this.root = root;
    this.scene = root.querySelector(".two-letters");
    this.slip = root.querySelector(".price-slip");
    this.lede = root.querySelector(".lede");
    this.shown = 0;
  }

  /**
   * The colours to draw one of the street's pictures in on this table: its own, but for the nail.
   *
   * :param rows: The picture (Letters.pixels()).
   * :param colours: The street's colours for it.
   * :return: The colours here.
   */
  static tones(rows, colours) {
    return rows === Letters.NAIL ? PriceLine.IRON : colours;
  }

  /**
   * Draw the letters, now and whenever their room changes.
   */
  start() {
    const {pixels} = Letters;
    Object.assign(Letters, PriceLine.SIZES, {
      pixels: (pen, rows, colours, x, y) => pixels(pen, rows, PriceLine.tones(rows, colours), x, y),
    });
    Letters.part = PriceLine.NOTHING;
    this.fit();
    Letters.watch(this.scene);
    const again = () => {
      this.fit();
      Letters.now();
    };
    window.addEventListener("pixelscale", again);
    new ResizeObserver(again).observe(this.lede);
    Letters.now();
    this.coil = FrameSnap.image("art/coil.png").catch(() => null);
    this.root.classList.add("is-drawn");
  }

  /**
   * Make room for a reader's larger text. The words stand on the string only while they are as short as
   * the room kept for them there, and over the letters otherwise (is-worded); a sum too wide for its
   * paper is drawn in until it fits (--fit).
   */
  fit() {
    this.root.classList.remove("is-worded");
    const room = parseFloat(getComputedStyle(this.lede.parentElement).minHeight);
    this.root.classList.toggle("is-worded", this.lede.offsetHeight > room + 1);
    for (const sum of this.root.querySelectorAll(".post-sum, .price-sum")) {
      sum.style.setProperty("--fit", "1");
      const paper = getComputedStyle(sum.parentElement);
      const free = sum.parentElement.clientWidth - parseFloat(paper.paddingLeft) - parseFloat(paper.paddingRight);
      const part = Math.min(sum.clientWidth, free) / sum.scrollWidth;
      if (part < 1) {
        sum.style.setProperty("--fit", String(Math.floor(part * 100) / 100));
      }
    }
  }

  /**
   * Which picture it is: "rest" before a settlement, "acting" while the pieces work the price out,
   * "hanging" while the string and the slip come, "priced" with a price on the string, or "apart" with
   * none.
   *
   * :param state: The name.
   */
  say(state) {
    this.root.dataset.state = state;
  }

  /**
   * Take the string and the slip away: the button is between the letters again.
   */
  rest() {
    this.kind("between");
    Letters.show(PriceLine.NOTHING);
    this.slip.replaceChildren();
    this.say("rest");
  }

  /**
   * How the price was set, for Letters: "between" the two, "shared" (the whole budget, so the string
   * goes to a nail and not to the sellers' letter) or "apart".
   *
   * :param kind: The name.
   */
  kind(kind) {
    this.scene.className = this.scene.className.replace(/\bis-(between|shared|apart)\b/, `is-${kind}`);
    if (Letters.plotted) {
      Letters.now();
    }
  }

  /**
   * Write the slip's words.
   *
   * :param words: {sum, off, signed}.
   */
  write(words) {
    const sum = Dom.element("p", "", "price-sum");
    // "Total" for a reader who does not see where the number hangs
    sum.append(Dom.element("span", "Total ", "visually-hidden"), words.sum);
    Letters.long(sum, words.sum);
    this.slip.replaceChildren(sum, Dom.element("p", words.off, "price-off"), Dom.element("p", words.signed, "price-signed"));
    this.fit();
  }

  /**
   * Show a settlement: the string, and the price on it, or the two loose ends.
   *
   * :param kind: "between", "shared" or "apart".
   * :param words: The slip's words, as write() takes them, or null for no price.
   * :param still: True to show the end at once.
   * :return: A promise that settles when nothing moves any more.
   */
  async show(kind, words, still) {
    const times = this.shown ? PriceLine.AGAIN : PriceLine.FIRST;
    this.shown += 1;
    this.say("hanging");
    if (words) {
      this.write(words);
    }
    Letters.part = PriceLine.NOTHING;
    this.kind(kind);
    const coil = await this.coil;
    if (kind === "apart") {
      await this.play(still ? 0 : 14, (at) => Letters.show({ends: at < 3 ? 0 : (at < 9 ? 1 : 2)}));
      Letters.show(null);
      this.say("apart");
      return;
    }
    await this.play(still ? 0 : times.done, (at) => this.draw(at, times, coil));
    Letters.show(null);
    this.say("priced");
  }

  /**
   * One drawing of the string and the slip.
   *
   * :param at: How many drawings in.
   * :param times: FIRST or AGAIN.
   * :param coil: The twine's picture, or null.
   */
  draw(at, times, coil) {
    const plan = Letters.plotted;
    if (!plan || !plan.string || !plan.string.knot) {
      return;
    }
    const {from, to} = plan.string;
    if (at < times.taut) {
      const part = Math.min(1, at / times.run);
      const along = part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
      const end = {x: Math.round(from.x + (to.x - from.x) * along), y: Math.round(from.y + (to.y - from.y) * along)};
      const tight = at < times.run ? 1 : PriceLine.TIGHT[Math.min(PriceLine.TIGHT.length - 1, at - times.run)];
      Letters.show({laid: {end: end, slack: PriceLine.SLACK * along * tight}, slip: null});
      if (at < times.run) {
        this.under(coil, end.x - 11, end.y - 11);
      }
      return;
    }
    if (at < times.land) {
      const part = (at - times.taut) / (times.land - times.taut);
      Letters.show({sag: 0, slip: Math.round(PriceLine.FALL * (1 - part * part)), open: -1});
      return;
    }
    const swing = PriceLine.DIP[Math.min(PriceLine.DIP.length - 1, at - times.land)];
    const open = Math.max(-1, Math.min(1, -1 + 2 * ((at - times.land - 2) / Math.max(1, times.open - times.land - 2))));
    const low = Letters.low(plan.string, 1) - Letters.low(plan.string, swing);
    Letters.show({sag: swing, slip: low, open: open});
  }

  /**
   * Draw a picture under everything that is drawn: the coil comes out from under one letter and goes
   * in under the other.
   */
  under(picture, x, y) {
    const canvas = this.scene.querySelector(":scope > canvas");
    const pen = picture && canvas ? canvas.getContext("2d") : null;
    if (pen) {
      pen.globalCompositeOperation = "destination-over";
      pen.drawImage(picture, x, y);
      pen.globalCompositeOperation = "source-over";
    }
  }

  /**
   * Call a drawing for each thirtieth of a second, from the time alone: a slow frame only leaves
   * drawings out. It ends at once in a hidden page, which gets no frames.
   *
   * :param drawings: How many.
   * :param draw: Called with the number of the drawing.
   */
  play(drawings, draw) {
    return new Promise((resolve) => {
      const start = performance.now();
      let last = -1;
      const step = () => {
        const at = Math.floor(((performance.now() - start) / 1000) * 30);
        if (at >= drawings || document.hidden) {
          resolve();
          return;
        }
        if (at !== last) {
          last = at;
          draw(at);
        }
        requestAnimationFrame(step);
      };
      step();
    });
  }
}
