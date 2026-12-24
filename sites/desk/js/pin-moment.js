// "Pin it", from the street to the board (design/quest-board/p5-deal-moment, pin-it-strip.png; the
// user's decision, 2026-12-23). The nail goes in on the street as before (street/street.js
// pinning()). Then the hall's wall comes up in front of the street, with the visitor's sheet staying
// where it is; the sheet goes to its place on the board, still rolled, and opens there. About half a
// second after the nail.
//
// The wall and the sheet's way are the browser's own View Transition: the page changes once, whole,
// underneath, and what moves are pictures of the two views. The opening is the board's own sheet,
// clipped, on a page that already works. (Named in the transition too, the sheet stays invisible in
// WebKit, which draws no new part that was not on the page before.) Where the browser has no View
// Transitions, with prefers-reduced-motion or forced colours, the board is simply there, as before.
// Nothing is faded or scaled: every step is a whole art pixel, 30 drawings a second. A key, a press,
// a touch or a scroll ends it at once.
export class PinMoment {
  /**
   * How many drawings of 1/30 s each part takes: the wall comes up, the sheet goes over, it opens.
   */
  static RISE = 8;
  static GO = 3;
  static OPEN = 6;
  static FRAME_MS = 1000 / 30;

  /**
   * How far beyond its own edges a sheet is shown (its nail, its shadow), in CSS pixels.
   */
  static ROOM = 40;

  /**
   * What the visitor does that ends it.
   */
  static ENDS = ["keydown", "pointerdown", "touchstart", "wheel", "popstate"];

  /**
   * Say whether this browser and this visitor get it.
   */
  static allowed() {
    return typeof document.startViewTransition === "function" && document.visibilityState !== "hidden"
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !window.matchMedia("(forced-colors: active)").matches;
  }

  /**
   * Quick in the middle: how much of a way is done after a part of its time.
   */
  static both(part) {
    return part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
  }

  /**
   * Every drawing, worked out from the two sheets alone.
   *
   * :param from: The visitor's sheet on the street: {x, y, w, h} in the window, CSS pixels.
   * :param to: Its place on the board, the same.
   * :param height: The window's height.
   * :param unit: The art pixel.
   * :return: A list of {wall, x, y, right, bottom, job, sheet, open}: how far the wall still is below
   *   its place, where the street's sheet is, how much of it is rolled up at its right and its foot,
   *   whether it and the board's sheet show, and how wide that one is open.
   */
  static drawings({from, to, height, unit}) {
    const whole = (css) => Math.round(css / unit) * unit;
    const {RISE, GO, OPEN} = PinMoment;
    const closed = Math.min(to.w, Math.max(whole(from.w), 24 * unit));
    return Array.from({length: RISE + GO + OPEN + 1}, (_, n) => {
      const up = PinMoment.both(Math.min(1, n / RISE));
      const over = Math.min(1, Math.max(0, (n - RISE) / GO));
      const open = Math.min(1, Math.max(0, (n - RISE - GO) / OPEN));
      return {
        wall: up === 1 ? 0 : whole(height * (1 - up)),
        x: whole((to.x - from.x) * over),
        y: whole((to.y - from.y) * over),
        right: whole(Math.max(0, from.w - to.w) * over),
        bottom: whole(Math.max(0, from.h - to.h) * over),
        job: n < RISE + GO,
        sheet: n >= RISE + GO,
        open: open === 1 ? to.w : closed + whole((to.w - closed) * open),
      };
    });
  }

  /**
   * Drawings as keyframes, each held one drawing long.
   *
   * :param drawings: The drawings.
   * :param shape: From one drawing to its styles.
   */
  static frames(drawings, shape) {
    return drawings.map((drawing, n) => ({offset: n / (drawings.length - 1), easing: "steps(1, end)", ...shape(drawing)}));
  }

  /**
   * Change the page from the street to the board, performed where it can be.
   *
   * :param update: What changes it, all at once.
   * :return: A promise of the changed page; the pictures may still be moving.
   */
  static async change(update) {
    const job = document.querySelector("#pinboard");
    if (!PinMoment.allowed() || !job || !job.getClientRects().length) {
      update();
      return;
    }
    const root = document.documentElement;
    const from = PinMoment.box(job);
    let opening = null;
    root.classList.add("is-pinned-over");
    job.style.viewTransitionName = "pin-job";
    const transition = document.startViewTransition(() => {
      PinMoment.unname(job);
      update();
      // held shut from the first picture of the board on
      opening = PinMoment.opening(from);
    });
    const end = () => {
      transition.skipTransition();
      if (opening) {
        opening.end();
      }
    };
    for (const name of PinMoment.ENDS) {
      window.addEventListener(name, end, {capture: true, passive: true});
    }
    transition.ready.then(() => {
      if (!opening) {
        end();
        return;
      }
      PinMoment.over(root, opening.drawings);
      opening.play();
    }).catch(() => {
      // ended before it began (the window went to the back, or the visitor went on): the board is there
      end();
    });
    transition.finished.catch(() => {}).then(() => {
      PinMoment.unname(job);
      root.classList.remove("is-pinned-over");
      if (!root.className) {
        root.removeAttribute("class");
      }
      return opening ? opening.done : null;
    }).then(() => {
      for (const name of PinMoment.ENDS) {
        window.removeEventListener(name, end, {capture: true});
      }
    });
    await transition.updateCallbackDone;
  }

  static box(node) {
    const {left, top, width, height} = node.getBoundingClientRect();
    return {x: left, y: top, w: width, h: height};
  }

  /**
   * The wall comes up and the street's sheet goes over: the two pictures the transition moves.
   */
  static over(root, drawings) {
    const {ROOM, RISE, GO, FRAME_MS} = PinMoment;
    const way = drawings.slice(0, RISE + GO + 1);
    const move = (part, shape) => root.animate(PinMoment.frames(way, shape), {duration: (RISE + GO) * FRAME_MS, fill: "both", pseudoElement: part});
    move("::view-transition-new(root)", (d) => ({translate: `0px ${d.wall}px`}));
    move("::view-transition-group(pin-job)", (d) => ({translate: `${d.x}px ${d.y}px`, opacity: d.job ? 1 : 0}));
    move("::view-transition-old(pin-job)", (d) => ({clipPath: `inset(${-ROOM}px ${d.right || -ROOM}px ${d.bottom || -ROOM}px ${-ROOM}px)`}));
  }

  /**
   * The board's own sheet, not there yet, then rolled to its first words, then opening; its roll is
   * drawn on the panel behind it (.is-unrolling, board-world.css).
   *
   * :param from: The visitor's sheet on the street.
   * :return: {drawings, play(), end(), done}, or null when the board shows no such sheet.
   */
  static opening(from) {
    const panel = document.querySelector("#request");
    const sheet = document.querySelector("#request-summary");
    if (!panel || !sheet || !sheet.getClientRects().length) {
      return null;
    }
    const {ROOM, FRAME_MS} = PinMoment;
    const unit = parseFloat(getComputedStyle(document.querySelector("#desk")).getPropertyValue("--px")) || 2;
    const to = PinMoment.box(sheet);
    const drawings = PinMoment.drawings({from: from, to: to, height: window.innerHeight, unit: unit});
    const timing = {duration: (drawings.length - 1) * FRAME_MS, fill: "backwards"};
    panel.classList.add("is-unrolling");
    const moving = [
      sheet.animate(PinMoment.frames(drawings, (d) => ({
        opacity: d.sheet ? 1 : 0,
        clipPath: `inset(${-ROOM}px ${d.open < to.w ? to.w - d.open : -ROOM}px ${-ROOM}px ${-ROOM}px)`,
      })), timing),
      // the roll at the open edge, a little under the paper; out of sight before and after
      panel.animate(PinMoment.frames(drawings, (d) => ({
        backgroundPositionX: d.sheet && d.open < to.w ? `${d.open - 2 * unit}px` : `${-20 * unit}px`,
      })), timing),
    ];
    moving.forEach((one) => one.pause());
    return {
      drawings: drawings,
      play: () => moving.forEach((one) => one.play()),
      end: () => moving.forEach((one) => one.cancel()),
      done: Promise.allSettled(moving.map((one) => one.finished)).then(() => panel.classList.remove("is-unrolling")),
    };
  }

  static unname(node) {
    node.style.viewTransitionName = "";
    if (!node.getAttribute("style")) {
      node.removeAttribute("style");
    }
  }
}
