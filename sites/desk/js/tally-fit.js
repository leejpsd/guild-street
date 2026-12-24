// The room for the words on the tally stick (the agreement, js/settle-step.js tallyStick()). The
// stick is cut anywhere from its first notch to far along it, the sheet is anything from a phone's to
// a wide screen's, and an art pixel is one to four CSS pixels: which stick to draw and how the words
// stand round it cannot be told from the discount or from the window's width. So they are tried in
// the page, best first, and the first way in which every word has its room is kept:
//
// - every word on the figure's own paper: the seal hangs outside it, beside it or under it;
// - no word on another mark's words or on the string's ends, and air between two that stand side by
//   side;
// - enough of the stick left past the cut to see that it is under wax.
//
// It is done again whenever the room changes: the window, the size of an art pixel, the fonts. Only
// classes change, and board-world.css says what each means; no figure, word or position is made here.

export class TallyFit {
  /**
   * The ways, best first: the stick (its large and its small one, then the small one's notches
   * closer), and the words (in one line beside each other; in two; in rows, for a cut near the
   * stick's left end; in rows and ending at the cut, for one far along it). A smaller stick in one
   * line comes before a larger one in two.
   */
  static WAYS = [
    "stick-l words-one", "stick-m words-one", "stick-l words-two", "stick-m words-two",
    "stick-l words-rows", "stick-m words-rows", "stick-s words-two", "stick-m words-end", "stick-s words-end",
    "stick-xs words-two", "stick-xs words-rows", "stick-xs words-end",
  ];

  static CLASSES = [...new Set(TallyFit.WAYS.join(" ").split(" ")), "is-low"];

  /**
   * The least air between two marks that stand side by side, in CSS pixels, and the least of the
   * stick past the cut, in notches.
   */
  static AIR = 8;
  static WAX = 3;

  /**
   * The most lines each mark's words may take, by how they stand. Where no way keeps to it (the
   * narrowest phones), each may take one more.
   */
  static LINES = {
    "words-one": {cut: 1, wax: 2, need: 1, public: 1},
    "words-two": {cut: 2, wax: 3, need: 2, public: 2},
    "words-rows": {cut: 2, wax: 2, need: 1, public: 1},
    "words-end": {cut: 3, wax: 2, need: 1, public: 1},
  };

  /**
   * Say whether two boxes meet, or stand side by side with less than some air between them.
   *
   * :param a: {left, right, top, bottom}.
   * :param b: The other.
   * :param air: The least air across, in CSS pixels.
   */
  static meet(a, b, air = 0) {
    return a.left < b.right + air - 0.5 && b.left < a.right + air - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  }

  /**
   * Say what is wrong with one way as it stands on the page.
   *
   * :param way: One of WAYS.
   * :param seen: {room: the figure's box, marks: {public, cut, need, wax: the boxes of the lines of
   *   each one's words}, ends: the box of the string's hanging ends, past: how many notches
   *   of the stick lie past the cut}.
   * :param more: How many lines more each mark may take.
   * :return: "" when every word has its room, "low" when only the cap's words and the string's
   *   ends meet, or what else is wrong.
   */
  static wrong(way, {room, marks, ends, past}, more = 0) {
    const lines = TallyFit.LINES[way.split(" ")[1]];
    if (past < TallyFit.WAX) {
      return "wax";
    }
    const names = Object.keys(marks);
    for (const name of names) {
      if (marks[name].some((line) => line.left < room.left - 0.5 || line.right > room.right + 0.5)) {
        return `${name} off the paper`;
      }
      if (new Set(marks[name].filter((line) => !line.amount).map((line) => Math.round(line.top))).size > lines[name] + more) {
        return `${name} in too many lines`;
      }
    }
    for (const [i, name] of names.entries()) {
      for (const other of names.slice(i + 1)) {
        if (marks[name].some((a) => marks[other].some((b) => TallyFit.meet(a, b, TallyFit.AIR)))) {
          return `${name} on ${other}`;
        }
      }
    }
    const on = names.filter((name) => marks[name].some((line) => TallyFit.meet(line, ends))).join();
    return on === "need" ? "low" : (on ? `${on} on the string` : "");
  }

  /**
   * Choose the first way in which nothing is wrong.
   *
   * :param see: A function that puts the figure in a way, the cap's words lower or not, and says
   *   how it stands: (way, low) => what wrong() takes.
   * :return: {way, low, wrong}. wrong is "", or when there is no such way what is wrong with the
   *   last, which is then the one returned.
   */
  static choose(see) {
    let found = null;
    for (const more of [0, 1]) {
      for (const way of TallyFit.WAYS) {
        found = {way: way, low: false, wrong: TallyFit.wrong(way, see(way, false), more)};
        if (found.wrong === "low") {
          found = {way: way, low: true, wrong: TallyFit.wrong(way, see(way, true), more)};
        }
        if (!found.wrong) {
          return found;
        }
      }
    }
    return found;
  }

  /**
   * How the figure stands now.
   */
  static look(figure) {
    const box = (node) => {
      const {left, right, top, bottom} = node.getBoundingClientRect();
      return {left, right, top, bottom};
    };
    const marks = {};
    for (const mark of figure.querySelectorAll(".tally-at")) {
      const name = ["public", "need", "cut", "wax"].find((one) => mark.classList.contains(`is-${one}`));
      marks[name] = [...mark.children].flatMap((part) => {
        const range = document.createRange();
        range.selectNodeContents(part);
        return [...range.getClientRects()].map(({left, right, top, bottom}) => ({left, right, top, bottom, amount: part.classList.contains("tally-amount")}));
      });
    }
    const stick = box(figure.querySelector(".tally-stick"));
    const wax = box(figure.querySelector(".tally-wax"));
    const string = box(figure.querySelector(".tally-string"));
    // the string is four art pixels wide; its two ends hang two more to its left and three to its
    // right, six under it (board-world.css .tally-string::after)
    const unit = (string.right - string.left) / 4;
    // one notch, as wide as its picture is drawn
    const notch = parseFloat(getComputedStyle(figure.querySelector(".tally-stick")).backgroundSize.split(",")[2]);
    return {
      room: box(figure),
      marks: marks,
      ends: {left: string.left - 2 * unit, right: string.left + 7 * unit, top: string.bottom - 3 * unit, bottom: string.bottom + 6 * unit},
      past: Math.floor((stick.right - wax.left) / notch),
    };
  }

  /**
   * Fit one figure. One that is not shown has no room to measure and is left as it is: it is fitted
   * when it is shown (watch()).
   */
  static fit(figure) {
    if (!figure || !figure.getClientRects().length) {
      return null;
    }
    const chosen = TallyFit.choose((way, low) => {
      TallyFit.put(figure, way, low);
      return TallyFit.look(figure);
    });
    TallyFit.put(figure, chosen.way, chosen.low);
    return chosen;
  }

  static put(figure, way, low) {
    const names = [...way.split(" "), ...(low ? ["is-low"] : [])];
    const less = TallyFit.CLASSES.filter((name) => !names.includes(name));
    figure.classList.remove(...less);
    figure.classList.add(...names);
  }

  /**
   * The half of the sheet the stick stands on, and what watches its room.
   */
  static half = null;
  static observer = null;

  static now() {
    return TallyFit.half ? TallyFit.fit(TallyFit.half.querySelector(".tally-figure")) : null;
  }

  /**
   * Fit the stick on Tally House's half whenever its room changes. What is watched is what the fit
   * itself never changes the size of: the cut across the sheet, which has the sheet's width and an
   * art pixel's height, and the line over the stick, which has the words' size. It answers before
   * the page is painted, so no window size shows the words in the wrong place.
   *
   * :param half: The chirograph, #settle-chiro, or null.
   */
  static watch(half) {
    if (typeof ResizeObserver !== "function" || !half) {
      return;
    }
    TallyFit.half = half;
    if (!TallyFit.observer) {
      TallyFit.observer = new ResizeObserver(() => TallyFit.now());
      if (document.fonts && typeof document.fonts.addEventListener === "function") {
        document.fonts.addEventListener("loadingdone", () => TallyFit.now());
      }
    }
    TallyFit.observer.disconnect();
    for (const node of half.querySelectorAll(".chiro-cut, .tally-says")) {
      TallyFit.observer.observe(node);
    }
  }
}
