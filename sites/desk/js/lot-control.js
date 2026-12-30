// The street's empty lot, as a control (T28, part B; design/t28/README.md, section 4.1): its
// states, what pointing, focus, a touch, Escape and the build do to it, the moments of its
// motion, and its words. The lot is a building plot in a game: point at it and your house
// appears on it as a preview; press and you go to plan it; come back and it is built there.
//
// No DOM, no canvas and no clock of its own: every input carries the moment it happened (ms,
// performance.now() in the page), so tests drive it with numbers, and any moment of the motion
// can be drawn again exactly. street/lot.js draws the picture and the HTML over it from what
// this module says, and wires the page's events to it.
//
// Honest by construction: the house is built only after "Open my shop" succeeded in this tab
// (startReturn(), which js/lot-link.js calls on the shop's "open" event); a reload, a save or
// another tab's change shows the house with no build (setShop()); the sign says "in this
// browser", and the card offers the shop's address only once its page is online (setOnline()).

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const easeOut = (p) => 1 - (1 - p) ** 3;
const easeIn = (p) => p * p;

/**
 * The lot's state and its motion, as numbers.
 */
export class LotControl {
  /**
   * The preview rises 6 art pixels as it fades in (200ms) and fades out faster (120ms).
   */
  static RISE = 200;
  static FALL = 120;
  static LIFT = 6;

  /**
   * Into the lot: the camera moves in (280ms, ease-in); the shop view's colour comes up over
   * its last 120ms; the view changes at 300ms.
   */
  static LEAVE = 280;
  static VEIL_IN = 120;
  static GO_AT = 300;

  /**
   * Back from "Open my shop": the street comes back close on the lot as the colour clears.
   */
  static RETURN = 160;

  /**
   * The build, in ms from the moment the colour has cleared (README 4.1's table). Frames
   * swap at once, as in a pixel game.
   */
  static BUILD = Object.freeze({footings: 90, frame: 360, walls: 640, done: 920, lit: 1040, pull: 1040, sign: 1400, note: 1580, end: 1800});

  /**
   * The camera pulls back from the lot to the whole street (ease-out).
   */
  static PULL = 360;

  /**
   * The preview fades out over the first 140ms of the build.
   */
  static PREVIEW_OUT = 140;

  /**
   * Dust: a puff at each corner you see when a frame lands, and one at the door; each lasts
   * 420ms. where: "left" (the front corner), "right" (the side), "door".
   */
  static DUST = 420;
  static PUFFS = Object.freeze([
    ...["footings", "frame", "walls", "done"].flatMap((name) => [
      {at: LotControl.BUILD[name], where: "left", dir: -1},
      {at: LotControl.BUILD[name] + 30, where: "right", dir: 1},
    ]),
    {at: LotControl.BUILD.done + 60, where: "door", dir: -1},
  ]);

  /**
   * How solid the preview is, pointed at, and pressed or on its way.
   */
  static GHOST = 0.8;
  static FIRM = 0.82;

  /**
   * How close the camera goes.
   */
  static ZOOM = 1.45;

  /**
   * How long the card stays after the pointer leaves the house, its sign and the card.
   */
  static GRACE = 260;

  /**
   * The lot's words (README section 5).
   */
  static WORDS = Object.freeze({
    sign: "Open a shop",
    href: "#shop",
    tag: "Build your shop here",
    where: "in this browser",
    note: "Your shop is open in this browser",
    card: "Your shop",
    line: "Only you see it on this street.",
    recorded: "No AI model runs here now, so it can't be asked yet.",
    how: "On a job, its agent answers by your rate and rules.",
    cant: "This browser can't run your shop's agent, so it can't be asked here.",
    offBoard: "The board has no {work} jobs, so your shop can't be put on one here.",
    job: "Put your shop on a job",
    board: "See your shop on the board",
    online: "Put it online",
    edit: "Edit your shop",
    ownAi: "Use your own AI",
    close: "Close",
    street: "The street: four shops, each on its own site, and Tally House, the arbiter, at the end",
    streetYours: "The street: four shops, each on its own site; your shop, in this browser; and Tally House, the arbiter, at the end",
  });

  /**
   * Start the lot.
   *
   * :param options: {shop, recorded, askable, still}: the shop open in this browser ({name}),
   *   or null; whether the run is the recorded one (no AI model); whether the shop can be put
   *   on a job (part C; false until then); and a function that says whether the visitor asks
   *   for reduced motion. The page others can open comes with setOnline().
   */
  constructor(options = {}) {
    this.shop = options.shop || null;
    this.built = Boolean(this.shop);
    this.recorded = Boolean(options.recorded);
    this.askable = Boolean(options.askable);
    // T28 fix D3: this browser cannot run the shop's site (no service worker).
    this.unhostable = Boolean(options.unhostable);
    // The page others can open: null where there can be none, {url: null} before, {url, shown} once online.
    this.online = null;
    this.still = options.still || (() => false);
    // empty, preview, armed (a first touch), leaving, returning, building, built
    this.state = this.built ? "built" : "empty";
    this.pointer = "mouse";
    this.over = false;
    this.focus = false;
    this.pressed = false;
    this.preview = {on: false, at: -Infinity, off: -Infinity, from: 0};
    this.card = null;
    this.seq = null;
    // When the card is due after the build (BUILD.note), or null.
    this.noteAt = null;
  }

  // ---------------------------------------------------------------- the visitor's inputs

  /**
   * A mouse or pen came over the plot, the sign, or (once built) the card. A touch has no
   * hover, so it changes nothing.
   *
   * :param type: The pointer's type.
   * :param now: The moment.
   */
  enter(type, now) {
    this.pointer = type;
    if (type === "touch" || this.seq) {
      return;
    }
    this.over = true;
    if (this.built) {
      this.openCard("card", false);
      return;
    }
    this.refresh(now);
  }

  /**
   * The mouse or pen left the plot, the sign or the card.
   *
   * :param type: The pointer's type.
   * :param now: The moment.
   * :return: True when the page should wait GRACE ms, then call grace(): the card may close.
   */
  leave(type, now) {
    if (type === "touch" || this.seq) {
      return false;
    }
    this.over = false;
    if (this.built) {
      return Boolean(this.card && !this.card.pinned);
    }
    this.refresh(now);
    return false;
  }

  /**
   * GRACE ms after the pointer left: the card closes unless it is pinned, pointed at again,
   * or holds focus (or its sign does).
   *
   * :param focusInside: True when focus is in the card.
   */
  grace(focusInside) {
    if (this.card && !this.card.pinned && !this.over && !this.focus && !focusInside) {
      this.closeCard();
    }
  }

  /**
   * A pointer went down on the plot or the sign. A mouse or pen presses the preview.
   *
   * :param type: The pointer's type.
   */
  down(type) {
    this.pointer = type;
    if (type === "touch" || this.built || this.seq) {
      return;
    }
    this.pressed = this.preview.on;
  }

  /**
   * A pointer went up anywhere.
   */
  up() {
    this.pressed = false;
  }

  /**
   * A click or tap on the plot.
   *
   * :param now: The moment.
   * :return: "go" (into the shop view), "arm" (a first touch: the preview and the button),
   *   "card" (built: the card, pinned), or null.
   */
  clickPlot(now) {
    if (this.seq) {
      return null;
    }
    if (this.built) {
      this.openCard("card", true);
      return "card";
    }
    if (this.pointer === "touch" && this.state !== "armed") {
      this.state = "armed";
      this.setPreview(true, now);
      return "arm";
    }
    return "go";
  }

  /**
   * A click or tap on the sign, or Enter on it. Empty, it goes at once (a labelled control does
   * what it says on one touch). Built, it pins the card, or unpins and closes it.
   *
   * :return: "go", "card", "close" or null.
   */
  clickSign() {
    if (this.seq) {
      return null;
    }
    if (!this.built) {
      return "go";
    }
    if (this.card && this.card.pinned) {
      this.closeCard();
      return "close";
    }
    this.openCard("card", true);
    return "card";
  }

  /**
   * The touch button "Build your shop here".
   *
   * :return: "go" or null.
   */
  clickGo() {
    return this.seq ? null : "go";
  }

  /**
   * The sign took keyboard focus. Only focus the keyboard gave (:focus-visible) shows the
   * preview, or once built, the card.
   *
   * :param visible: True when the focus is visible.
   * :param now: The moment.
   */
  focusSign(visible, now) {
    if (!visible || this.seq) {
      return;
    }
    this.focus = true;
    if (this.built) {
      if (!this.card) {
        this.openCard("card", false);
      }
      return;
    }
    this.refresh(now);
  }

  /**
   * The sign lost focus.
   *
   * :param now: The moment.
   */
  blurSign(now) {
    this.focus = false;
    if (!this.built && !this.seq) {
      this.refresh(now);
    }
  }

  /**
   * Escape. The touch button, the tag and the preview go, and focus stays where it is; an
   * open card closes, and focus goes back to the sign.
   *
   * :param now: The moment.
   * :return: True when focus should go back to the sign.
   */
  escape(now) {
    if (this.seq) {
      return false;
    }
    if (this.built) {
      if (!this.card) {
        return false;
      }
      this.closeCard();
      return true;
    }
    if (this.state === "armed" || this.state === "preview") {
      this.over = false;
      this.focus = false;
      this.state = "empty";
      this.refresh(now);
    }
    return false;
  }

  /**
   * A pointer went down somewhere else: a first touch is taken back, a pinned card closes.
   *
   * :param now: The moment.
   */
  outside(now) {
    if (this.state === "armed") {
      this.state = "empty";
      this.refresh(now);
    }
    if (this.card && this.card.pinned) {
      this.closeCard();
    }
  }

  // ---------------------------------------------------------------- the way in and back

  /**
   * Into the lot: the camera moves in and the shop view's colour comes up, then the view
   * changes (GO_AT ms later). Under reduced motion, the view changes at once.
   *
   * :param now: The moment.
   * :return: "now" (go at once), "later" (step() says "go"), or null when already on the way.
   */
  startLeave(now) {
    if (this.seq) {
      return null;
    }
    if (this.still()) {
      this.rest();
      return "now";
    }
    this.setPreview(true, now);
    this.state = "leaving";
    this.pressed = false;
    this.seq = {phase: "leaving", t0: now};
    return "later";
  }

  /**
   * The shop view took the street's place: the lot is at rest, as if nothing pointed at it.
   */
  rest() {
    this.seq = null;
    this.state = this.built ? "built" : "empty";
    this.over = false;
    this.focus = false;
    this.pressed = false;
    this.preview = {on: false, at: -Infinity, off: -Infinity, from: 0};
    if (!this.built) {
      this.card = null;
    }
  }

  /**
   * "Open my shop" succeeded in this tab: the street comes back still close on the lot, the
   * preview standing where it was left, and the house is built there. Under reduced motion,
   * the end at once: the house, its sign and the card.
   *
   * :param shop: The shop: {name}.
   * :param now: The moment the street is drawn again, or null until it is (setStart()).
   * :return: The events that happened (as step()).
   */
  startReturn(shop, now = null) {
    this.shop = shop;
    this.card = null;
    this.over = false;
    this.focus = false;
    this.pressed = false;
    if (this.built) {
      this.seq = null;
      return [];
    }
    if (this.still()) {
      this.seq = null;
      this.finish();
      this.openCard("note", true);
      return ["finish", "note"];
    }
    this.state = "returning";
    this.seq = {phase: "returning", t0: now};
    return [];
  }

  /**
   * The street is drawn again: the return starts now.
   *
   * :param now: The moment.
   */
  setStart(now) {
    if (this.seq && this.seq.t0 === null) {
      this.seq.t0 = now;
    }
  }

  /**
   * Move the sequence on to this moment.
   *
   * :param now: The moment.
   * :return: The events that happened, in order. Into the lot: "go" (GO_AT ms after the
   *   press: the shop view takes the street's place). Back: "build" (the colour has cleared,
   *   the frames start), "finish" (the house stands and joins the painted street; its sign is
   *   hung), "note" (the card says so), "end". A return seen only long after (the street was
   *   hidden during it) finishes without the card.
   */
  step(now) {
    const events = [];
    const B = LotControl.BUILD;
    if (!this.seq || this.seq.t0 === null) {
      return events;
    }
    if (this.seq.phase === "leaving") {
      if (!this.seq.went && now - this.seq.t0 >= LotControl.GO_AT) {
        this.seq.went = true;
        events.push("go");
      }
      return events;
    }
    if (this.seq.phase === "returning" && now - this.seq.t0 >= LotControl.RETURN) {
      this.seq = {phase: "building", t0: this.seq.t0 + LotControl.RETURN};
      this.state = "building";
      events.push("build");
    }
    if (this.seq.phase !== "building") {
      return events;
    }
    const e = now - this.seq.t0;
    if (e >= B.sign && !this.built) {
      this.finish();
      events.push("finish");
      if (e - B.note <= 1000) {
        this.noteAt = B.note;
      }
    }
    if (e >= B.note && this.noteAt === B.note) {
      this.noteAt = null;
      this.openCard("note", true);
      events.push("note");
    }
    if (e >= B.end) {
      this.seq = null;
      this.noteAt = null;
      events.push("end");
    }
    return events;
  }

  /**
   * The house stands.
   */
  finish() {
    this.built = true;
    this.state = "built";
    this.pressed = false;
    this.preview = {on: false, at: -Infinity, off: -Infinity, from: 0};
  }

  /**
   * The shop as it is in this browser now, with no animation: a reload, a save, a removal,
   * or another tab's change. Removed during a return, the return stops.
   *
   * :param shop: {name}, or null.
   */
  setShop(shop) {
    this.shop = shop || null;
    if (!this.shop) {
      this.built = false;
      this.card = null;
      this.seq = null;
      this.noteAt = null;
      this.state = "empty";
      this.over = false;
      this.pressed = false;
      this.preview = {on: false, at: -Infinity, off: -Infinity, from: 0};
      return;
    }
    if (this.seq && this.seq.phase !== "leaving") {
      return;
    }
    this.seq = null;
    this.finish();
  }

  /**
   * Whether the shop is online (js/online-shop.js).
   *
   * :param online: {url, shown}, {url: null} while it could be put online, or null.
   */
  setOnline(online) {
    this.online = online || null;
  }

  // ---------------------------------------------------------------- the card

  /**
   * Open the card. A pinned card stays as it is when something asks for it unpinned.
   *
   * :param kind: "note" (just built) or "card" (later).
   * :param pinned: True when a click or touch pinned it (it stays until closed).
   */
  openCard(kind, pinned) {
    if (this.card && this.card.pinned && !pinned) {
      return;
    }
    this.card = {kind: kind, pinned: Boolean(pinned)};
  }

  /**
   * Close the card.
   */
  closeCard() {
    this.card = null;
  }

  /**
   * What the card shows.
   *
   * :param options: {kind, pinned, recorded, askable, unhostable, next, online}: next is true while
   *   the plank under the sign (nextView()) holds the job, so the card does not say it twice; online
   *   as setOnline() has it.
   * :return: {kind, title, line, how, recorded, cant, job, online, edit, ownAi, close}: the title; whether
   *   "Only you see it on this street." shows; whether the line on what a job does
   *   shows; whether the no-model line shows; whether the line that this browser can't run the
   *   shop's agent shows; the job button's words or null; {words, url} for the way to put the
   *   shop online (url null) or to its page, or null; whether "Edit your shop" and "Use your own AI" show; whether "Close"
   *   shows.
   */
  static cardFor(options) {
    const W = LotControl.WORDS;
    const note = options.kind === "note";
    // The job (part C) is offered only once the shop really is a candidate on the board.
    const job = options.askable && !options.next ? (options.recorded ? W.board : W.job) : null;
    // T28 fix D3: where this browser can't run the shop's site, the card says so in place of
    // the job; an AI model would not change that, so the no-model line and "Use your own AI"
    // do not show.
    const cant = Boolean(options.unhostable) && !options.askable;
    return {
      kind: note ? "note" : "card",
      title: note ? W.note : W.card,
      line: !note,
      // What the job does with the shop: only where it can be asked now.
      how: Boolean(options.askable) && !options.recorded,
      // T28 fix N1: the no-model line and "Use your own AI" show on the card just built and on
      // the card later alike (README 4.1, 4.8).
      recorded: Boolean(options.recorded) && !cant,
      cant: cant,
      job: job,
      online: options.online ? {words: options.online.url ? options.online.shown : W.online, url: options.online.url} : null,
      edit: !(note && options.recorded && options.askable),
      ownAi: Boolean(options.recorded) && Boolean(options.askable),
      close: Boolean(options.pinned),
    };
  }

  /**
   * What the card shows now, or null when it is closed.
   *
   * :return: As cardFor().
   */
  cardView() {
    if (!this.card) {
      return null;
    }
    return LotControl.cardFor({kind: this.card.kind, pinned: this.card.pinned, recorded: this.recorded, askable: this.askable, unhostable: this.unhostable, next: Boolean(this.nextView()), online: this.online});
  }

  /**
   * What to do next with the shop, on a plank under its sign: there from the moment the card of
   * the build closes, and on every later visit (12/24: a visitor opened a shop and wrote "not
   * sure how it works, and what we are supposed to do"). It goes while the lot moves, while a
   * pinned card shows the same button, and where the shop can't be asked at all.
   *
   * :return: The plank's words, or null.
   */
  nextView() {
    if (!this.built || this.seq || !this.askable || (this.card && this.card.pinned)) {
      return null;
    }
    return this.recorded ? LotControl.WORDS.board : LotControl.WORDS.job;
  }

  // ---------------------------------------------------------------- the sign and the street

  /**
   * What the lot's sign is.
   *
   * :return: Empty: {kind: "link", who, href}. Built: {kind: "button", who, dom, label,
   *   expanded}. Either with hover: true when it is underlined as pointed at.
   */
  signView() {
    const W = LotControl.WORDS;
    if (!this.built) {
      return {kind: "link", who: W.sign, href: W.href, hover: !this.seq && this.state === "preview"};
    }
    const name = this.shop ? this.shop.name : "";
    return {kind: "button", who: name, dom: W.where, label: `${name}, your shop, ${W.where}`, expanded: Boolean(this.card), hover: this.over};
  }

  /**
   * The street's group label.
   *
   * :return: The label, naming your shop once it stands.
   */
  streetLabel() {
    return this.built ? LotControl.WORDS.streetYours : LotControl.WORDS.street;
  }

  // ---------------------------------------------------------------- the motion

  /**
   * Show or hide the preview, remembering when, so it rises or fades from where it was.
   *
   * :param on: True to show it.
   * :param now: The moment.
   */
  setPreview(on, now) {
    const p = this.preview;
    if (on === p.on) {
      return;
    }
    if (on) {
      p.on = true;
      p.at = now;
      return;
    }
    const q = this.still() ? 1 : easeOut(clamp01((now - p.at) / LotControl.RISE));
    p.from = LotControl.GHOST * q;
    p.on = false;
    p.off = now;
  }

  /**
   * Whether the empty lot should show its preview: pointed at, focused, or armed.
   *
   * :param now: The moment.
   */
  refresh(now) {
    if (this.built || this.seq) {
      return;
    }
    const on = this.state === "armed" || this.over || this.focus;
    if (this.state !== "armed") {
      this.state = on ? "preview" : "empty";
    }
    this.setPreview(on, now);
    if (!on) {
      this.pressed = false;
    }
  }

  /**
   * The build's frame at a moment of the build.
   *
   * :param e: ms since the colour cleared.
   * :return: "footings", "frame", "walls", "full", "lit", or null before the first.
   */
  static frameAt(e) {
    const B = LotControl.BUILD;
    if (e >= B.lit) {
      return "lit";
    }
    if (e >= B.done) {
      return "full";
    }
    if (e >= B.walls) {
      return "walls";
    }
    if (e >= B.frame) {
      return "frame";
    }
    return e >= B.footings ? "footings" : null;
  }

  /**
   * The camera's scale about the house.
   *
   * :param phase: The sequence's phase, or null.
   * :param e: ms since the phase began.
   * :return: 1 at rest.
   */
  static scaleAt(phase, e) {
    const Z = LotControl.ZOOM;
    if (phase === "leaving") {
      return 1 + (Z - 1) * easeIn(clamp01(e / LotControl.LEAVE));
    }
    if (phase === "returning") {
      return Z;
    }
    if (phase === "building") {
      const q = easeOut(clamp01((e - LotControl.BUILD.pull) / LotControl.PULL));
      return q >= 1 ? 1 : Z - (Z - 1) * q;
    }
    return 1;
  }

  /**
   * The shop view's colour over the street.
   *
   * :param phase: The sequence's phase, or null.
   * :param e: ms since the phase began.
   * :return: Its opacity, or null when it is not there.
   */
  static veilAt(phase, e) {
    if (phase === "leaving") {
      return clamp01((e - (LotControl.LEAVE - LotControl.VEIL_IN)) / LotControl.VEIL_IN);
    }
    if (phase === "returning") {
      return 1 - clamp01(e / LotControl.RETURN);
    }
    return null;
  }

  /**
   * The puffs of dust in the air at a moment of the build.
   *
   * :param e: ms since the colour cleared.
   * :return: One {where, dir, q, size} each, q from 0 to 1 over its life, size 1 or 2.
   */
  static dustAt(e) {
    const out = [];
    for (const puff of LotControl.PUFFS) {
      const age = e - puff.at;
      if (age < 0 || age > LotControl.DUST) {
        continue;
      }
      const q = age / LotControl.DUST;
      out.push({where: puff.where, dir: puff.dir, q: q, size: q >= 0.3 && q < 0.7 ? 2 : 1});
    }
    return out;
  }

  /**
   * Everything that moves on the lot at this moment.
   *
   * :param now: The moment.
   * :return: {alpha, dy, plot, frame, scale, veil, dust, tag, go}: the preview's opacity and
   *   how far above its place it is (art px); the plot outline's opacity; the build's frame;
   *   the camera; the colour; the dust; whether the tag and the touch button show.
   */
  look(now) {
    const seq = this.seq;
    const phase = seq ? seq.phase : null;
    const e = seq && seq.t0 !== null ? now - seq.t0 : 0;
    let alpha = 0;
    let dy = 0;
    if (phase === "leaving") {
      alpha = LotControl.FIRM;
      dy = 1;
    } else if (phase === "returning") {
      alpha = LotControl.FIRM;
    } else if (phase === "building") {
      alpha = this.built ? 0 : LotControl.FIRM * (1 - clamp01(e / LotControl.PREVIEW_OUT));
    } else if (!this.built) {
      const p = this.preview;
      if (p.on) {
        const q = this.still() ? 1 : easeOut(clamp01((now - p.at) / LotControl.RISE));
        alpha = LotControl.GHOST * q;
        dy = (1 - q) * LotControl.LIFT;
        if (this.pressed) {
          alpha = LotControl.FIRM;
          dy = 1;
        }
      } else {
        const q = this.still() ? 1 : clamp01((now - p.off) / LotControl.FALL);
        alpha = p.from * (1 - q);
      }
    }
    return {
      alpha: alpha,
      dy: dy,
      plot: alpha > 0 ? Math.min(1, alpha * 1.4) : 0,
      frame: phase === "building" && !this.built ? LotControl.frameAt(e) : null,
      scale: LotControl.scaleAt(phase, e),
      veil: LotControl.veilAt(phase, e),
      dust: phase === "building" ? LotControl.dustAt(e) : [],
      tag: !seq && this.state === "preview",
      go: !seq && this.state === "armed",
    };
  }
}
