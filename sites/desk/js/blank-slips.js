// The board while a request is being split (p41). Ten to fifteen seconds passed over a bare board and
// a counter, then all the packages were there at once (a design jury, 12/25). The guildmaster now
// tears blank slips off the request and pins them where the packages will hang, one after another.
//
// They are blank because nothing is known yet: they carry no name, no size and no promise of how many
// packages there will be, and screen readers are not told of them (the status line says that the
// request is being split). They stop at one row. When the packages are recorded their slips hang at
// the same places, and the words come in on them; a blank too many is taken down.
import { PaperMoves } from "./paper-moves.js";

export class BlankSlips {
  /**
   * When the first is pinned after the split began, and how long after it each other one: the first
   * comes once the visitor's own request has come to rest on the board.
   */
  static FIRST_MS = 1100;
  static EACH_MS = 1900;

  /**
   * How long a slip takes from the request to its place, and how long the words take to come in on
   * the packages' slips (board-world.css, qb-ink), with some to spare.
   */
  static DOWN_MS = 440;
  static INK_MS = 1200;

  /**
   * :param place: Where the slips hang, #blank-slips.
   * :param list: The packages' own list, #package-list, at the same place.
   */
  constructor(place, list) {
    this.place = place;
    this.list = list;
    this.on = false;
    this.timer = null;
  }

  /**
   * Hang blank slips while the board waits for packages, and take them down when it no longer does.
   *
   * :param waiting: True while a request is being split and the board has no package.
   */
  show(waiting) {
    if (waiting === this.on) {
      return;
    }
    this.on = waiting;
    clearTimeout(this.timer);
    this.place.hidden = !waiting;
    if (waiting) {
      this.next(BlankSlips.FIRST_MS);
      return;
    }
    const hung = this.place.children.length;
    this.place.replaceChildren();
    this.ink(hung);
  }

  /**
   * Pin the next one after a while, unless the row is full.
   */
  next(ms) {
    this.timer = setTimeout(() => {
      if (this.on && this.place.children.length < this.room()) {
        this.pin();
        this.next(BlankSlips.EACH_MS);
      }
    }, ms);
    // A waiting timer must not keep Node's test process alive.
    this.timer?.unref?.();
  }

  /**
   * How many hang in one row; on a phone, where they hang under each other, three.
   */
  room() {
    const columns = typeof getComputedStyle === "function" ? getComputedStyle(this.place).gridTemplateColumns.split(" ").length : 1;
    return columns > 1 ? columns : 3;
  }

  /**
   * Take a slip from under the request to its place, then pin it.
   */
  async pin() {
    const slip = document.createElement("div");
    slip.className = "blank-slip";
    this.place.append(slip);
    const request = document.querySelector("#request");
    if (request && PaperMoves.allowed()) {
      const [from, to] = [request.getBoundingClientRect(), slip.getBoundingClientRect()];
      await PaperMoves.bring(slip, {dy: Math.max(from.top + 8, from.bottom - to.height + 8) - to.top, ms: BlankSlips.DOWN_MS});
    }
    slip.setAttribute("data-pinned", "");
  }

  /**
   * The packages are there: the words come in on the slips that hung, and a package with no slip yet
   * brings its own (board-world.css). Only now: a package changed later is simply changed.
   *
   * :param hung: How many blank slips hung.
   */
  ink(hung) {
    const cards = [...this.list.children];
    if (!hung || !cards.length || !PaperMoves.allowed()) {
      return;
    }
    cards.forEach((card, at) => card.classList.add(at < hung ? "is-inked" : "is-brought"));
    setTimeout(() => cards.forEach((card) => card.classList.remove("is-inked", "is-brought")), BlankSlips.INK_MS);
  }
}
