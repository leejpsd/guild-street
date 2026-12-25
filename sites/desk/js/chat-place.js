// Keeps the chat where the visitor sees it while the board above it changes. Under 1100px the chat
// stands under the board, and what the visitor asks for in it changes the board: a package added
// after the answers put "Ask again", about 900px of it, above the chat, and the chat went out of
// the window at 390x844. A browser's own scroll anchoring does not help: WebKit has none, and
// Chromium leaves it out where the page's own height is set (js/board.js holdPage()).
//
// Only while the visitor is at the chat: the last thing they pressed or typed in is in it. The page
// presses the chat's Send itself, after "Pin it", and puts focus in its message box: neither says
// that the visitor looks there, and what they do look at, the packages coming in, must not move.
// From then on the page moves by as much as the chat did in the document, before anything is drawn,
// however often the board changes. That adds to the visitor's own scrolling and never takes it back.
// When they have scrolled up from the chat to read, what they read keeps its place instead.
// Beside the board (1100px and more) the board's changes do not move the chat, but they move what the
// visitor reads: "Ask again" came in over the answers and pushed the card they read 700px and more down.
// So there, while the last thing they did was to scroll the page or to press a part of it that does
// nothing, what they read keeps its place in the same way.

/**
 * The visitor's place on the page while the chat stands under the board.
 */
export class ChatPlace {
  /**
   * What stays on the page through a redraw of the board, top to bottom: when the chat is out of
   * the window, the last of these above the reader's line keeps its place. A list whose items are
   * drawn anew is followed by the item's number.
   */
  static MARKS = ["#request", "#board-steps", "#scope-heading", "#package-list", "#members-heading", "#candidate-list", "#answers-heading", "#answers-status", "#answer-list", "#answers-note", "#teams-heading", "#team-options", "#settle-heading", "#settle-result", "#sent-panel"];

  static LISTS = ["#package-list", "#candidate-list", "#answer-list", "#team-options"];

  /**
   * What does something when pressed; the gap, in pixels, between the window's foot and a line
   * brought into it; and how long after the visitor's wheel or finger moved the page that is left to
   * them, in milliseconds.
   */
  static CONTROLS = "a, button, input, select, textarea, summary, label";
  static GAP = 8;
  static HANDS_MS = 700;

  /**
   * :param page: {moving, time}: whether the page is on a trip of its own (App.trip), which keeps
   *   its place itself; and how long the page takes over a distance, in milliseconds, 0 for at
   *   once (App.travelMs(), scrollBehavior()).
   */
  constructor(page) {
    this.page = page;
    this.chat = document.querySelector("#assistant");
    this.board = document.querySelector("#board");
    // Whether the visitor is at the chat, the message they have typed, what keeps its place, and
    // when they last scrolled.
    this.atChat = false;
    // Whether the last thing they did was to scroll the page, or to press where nothing happens.
    this.reading = false;
    this.typed = "";
    this.spot = null;
    this.hands = 0;
    this.gliding = null;
    // What is left of the last moves, under a pixel: WebKit scrolls whole pixels only.
    this.rest = 0;
  }

  /**
   * Whether this page can keep a place: the tests' stand-in page has no boxes.
   */
  static canRun() {
    return typeof ResizeObserver === "function" && typeof window !== "undefined" && typeof window.scrollBy === "function";
  }

  /**
   * Follow where the visitor is, and every change of the page's height.
   */
  start() {
    for (const name of ["click", "input", "keydown", "keyup", "focusin"]) {
      document.addEventListener(name, this.went.bind(this), true);
    }
    for (const name of ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"]) {
      window.addEventListener(name, () => {
        this.gliding = null;
        this.hands = /^(?:wheel|touch)/.test(name) ? Date.now() : this.hands;
      }, {passive: true});
    }
    const look = this.look.bind(this);
    window.addEventListener("scroll", () => {
      this.reading ||= !this.page.moving() && Date.now() - this.hands < ChatPlace.HANDS_MS;
      look();
    }, {passive: true});
    // Called after the layout and before the page is drawn.
    const sizes = new ResizeObserver(look);
    for (const node of [document.body, ...this.chat.parentElement.children]) {
      sizes.observe(node);
    }
  }

  /**
   * Whether an event is the visitor's own act on its target: a press or typing that no script made.
   * Of the keys, Enter counts, which sends, and Tab where it arrives; the others may scroll the page
   * with the focus where the page left it, and typing has its input event. A focus does not count:
   * the browser says the same of one the page moved, and a tap or a click that moves it is a press.
   *
   * :param event: A click, input, keydown, keyup or focusin.
   * :return: True for the visitor's own.
   */
  static isTheirs(event) {
    if (event.isTrusted !== true) {
      return false;
    }
    if (event.type === "keydown") {
      // Held down on "Pin it", the key goes on in the message box, once the focus is there.
      return event.key === "Enter" && !event.repeat;
    }
    if (event.type === "keyup") {
      return event.key === "Tab";
    }
    return event.type === "click" || event.type === "input";
  }

  /**
   * Follow the visitor: to the chat by their own act only, and away from it by any act elsewhere,
   * or when the page takes the focus elsewhere, as "Go to Ask again" does.
   */
  went(event) {
    const inside = event.target instanceof Node && this.chat.contains(event.target);
    const theirs = ChatPlace.isTheirs(event);
    if (theirs && event.type === "input" && event.target.id === "ns-input") {
      this.typed = event.target.value;
    }
    if (theirs || (event.type === "focusin" && !inside)) {
      this.atChat = inside;
      this.reading = theirs && !inside && event.type === "click" && event.target.closest(ChatPlace.CONTROLS) === null;
      this.note();
    }
  }

  /**
   * Whether the visitor is writing in the chat: the page is then left where it is. A request the
   * page put in the message box is not their writing.
   */
  isWriting() {
    const field = document.querySelector("#ns-input");
    return Boolean(field) && document.activeElement === field && typeof field.value === "string" && field.value.trim() !== "" && field.value === this.typed;
  }

  /**
   * Whether the chat stands beside the board, where the board's changes do not move it.
   */
  isBeside() {
    return this.chat.getBoundingClientRect().left >= this.board.getBoundingClientRect().right;
  }

  /**
   * Where the page has to be for a thing to stay where it was in the window. The visitor's own
   * scrolling since then stays as it is. A page that became too short was moved up by the browser,
   * which is not the visitor's doing.
   *
   * :param was: {place, y}: where the thing was in the document, and where the page was.
   * :param now: {place, y, end}: the same now, and the furthest the page can be scrolled.
   * :return: The place, in document pixels.
   */
  static kept(was, now) {
    const cut = now.y < was.y && now.y >= now.end - 1;
    return (cut ? was.y : now.y) + now.place - was.place;
  }

  /**
   * Put the page where what the visitor sees is where it was, when something above it changed.
   */
  look() {
    if (this.spot !== null && !this.page.moving() && this.isKept()) {
      const node = this.spot.find();
      const place = node ? ChatPlace.placeOf(node) : null;
      if (place !== null && place !== this.spot.place) {
        const y = window.scrollY;
        const end = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const by = ChatPlace.kept(this.spot, {place: place, y: y, end: end}) - y + this.rest;
        if (Math.abs(by) >= 1) {
          window.scrollBy({top: by, left: 0, behavior: "instant"});
        }
        const rest = by - (window.scrollY - y);
        this.rest = Math.abs(rest) < 1 ? rest : 0;
      }
    }
    this.note();
  }

  /**
   * Whether places are kept now: the visitor is at the chat and it stands under the board, or it
   * stands beside the board and they read there.
   */
  isKept() {
    return this.isBeside() ? this.reading : this.atChat;
  }

  /**
   * Note what the visitor sees and where it is. Two that each move the page for one change would
   * move it twice, so the browser's own anchoring is off meanwhile (skin.css, .keeps-place).
   */
  note() {
    const kept = this.isKept();
    const root = document.documentElement;
    if (root.classList.contains("keeps-place") !== kept) {
      root.classList.toggle("keeps-place", kept);
    }
    const find = kept ? this.seen() : null;
    this.spot = find === null ? null : {find: find, place: ChatPlace.placeOf(find()), y: window.scrollY};
  }

  /**
   * Find what the visitor sees: the chat where it is under the board, else the last of MARKS that begins above the reader's
   * line, a third down the window.
   *
   * :return: A function that finds it on the page as it is then, or null for nothing.
   */
  seen() {
    if (!this.isBeside() && this.isSeen()) {
      return () => this.chat;
    }
    const line = window.innerHeight / 3;
    const above = (node) => Boolean(node) && ChatPlace.placeOf(node) !== null && node.getBoundingClientRect().top <= line;
    const mark = ChatPlace.MARKS.filter((selector) => above(document.querySelector(selector))).at(-1);
    if (mark === undefined) {
      return null;
    }
    const at = ChatPlace.LISTS.includes(mark) ? [...document.querySelector(mark).children].findLastIndex(above) : -1;
    return () => {
      const node = document.querySelector(mark);
      return (at >= 0 && node.children[at]) || node;
    };
  }

  /**
   * Whether the chat is what the visitor sees: its message box is in the window, or it fills the
   * lower half. Of a visitor who scrolled up to the board, its head may still show at the foot.
   */
  isSeen() {
    const field = document.querySelector("#ns-input");
    return ChatPlace.inWindow(this.chat)
      && ((Boolean(field) && ChatPlace.inWindow(field)) || this.chat.getBoundingClientRect().top <= ChatPlace.foot() / 2);
  }

  /**
   * Where a thing's top is in the document, or null when it is not shown.
   */
  static placeOf(node) {
    return node.getClientRects().length ? node.getBoundingClientRect().top + window.scrollY : null;
  }

  static inWindow(node) {
    const box = node.getBoundingClientRect();
    return node.getClientRects().length > 0 && box.bottom > 0 && box.top < ChatPlace.foot();
  }

  /**
   * The window's foot, over a phone's keyboard when that is open.
   */
  static foot() {
    const seen = window.visualViewport;
    return seen ? Math.min(window.innerHeight, seen.offsetTop + seen.height) : window.innerHeight;
  }

  /**
   * Have a line under the chat in the window with it: the chat stays where it is when the line is
   * there, or goes up by what is missing, never so far that its field goes out at the top. Not
   * while the visitor writes or scrolls, nor when they are not looking at the chat.
   *
   * :param line: The line, inside the chat's own part of the page.
   * :return: True when the page moves for it.
   */
  show(line) {
    // The board may have changed just now, before a look at it.
    this.look();
    if (!this.isKept() || this.page.moving() || this.isWriting() || Date.now() - this.hands < ChatPlace.HANDS_MS
      || !this.isSeen() || !line.getClientRects().length) {
      return false;
    }
    const field = document.querySelector("#ns-input") || this.chat;
    const missing = line.getBoundingClientRect().bottom + ChatPlace.GAP - ChatPlace.foot();
    const by = Math.round(Math.min(missing, field.getBoundingClientRect().top - ChatPlace.GAP));
    if (by <= 0) {
      return false;
    }
    this.glide(by);
    return true;
  }

  /**
   * Move the page by a distance, a part of it each frame, as the visitor would: what changes above
   * the chat meanwhile is met by look() and does not turn the way. Any act of the visitor's ends it.
   *
   * :param by: The distance, in whole pixels.
   */
  glide(by) {
    const time = this.page.time(by);
    if (!(time > 0)) {
      window.scrollBy({top: by, left: 0, behavior: "instant"});
      return;
    }
    const way = this.gliding = {began: null, done: 0};
    const step = (now) => {
      if (this.gliding !== way) {
        return;
      }
      way.began ??= now;
      const part = Math.min(1, (now - way.began) / time);
      const to = Math.round(by * (1 - Math.cos(Math.PI * part)) / 2);
      window.scrollBy({top: to - way.done, left: 0, behavior: "instant"});
      way.done = to;
      if (part < 1) {
        window.requestAnimationFrame(step);
      } else {
        this.gliding = null;
      }
    };
    window.requestAnimationFrame(step);
  }
}
