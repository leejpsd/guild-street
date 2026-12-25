// The visitor's sheet on the street's quest board (design/quest-board/p2street2; one note since p42).
//
// There is one note and one "Pin it". The sheet is a form: "What needs doing?", a field on its
// ruled lines, and "Pin it", which nails the sheet to the board and starts the run. In the
// visitor's hand (its field focused, or words on it) the same sheet unfolds over the board's
// planks, with larger lines, which run answers under them, and "Use an example" while it is
// empty; left empty it folds back. The example note, pressed, writes its request on this sheet and
// focus goes to "Pin it". What the visitor typed is never replaced: an example is written on an
// empty sheet only.
//
// With no AI model on (the recorded run), the field holds the recorded run's request, locked, and
// the line under it says why and what to do instead: "Pin it" replays the recording, or "Use
// your own AI" to write your own. Typing into the locked field marks that line and says it again
// to a screen reader; the keys do nothing else (Space no longer scrolls the street behind). Words
// typed while the page still checked stay; "Use the recorded request" swaps them for the
// recording's, and "Put my words back" swaps them back.
//
// This module is the sheet's state and words. The street's picture and its motion are
// street/street.js, which passes hooks for the unfolding (opening, closing), the writing and the
// nailing (pinning); without hooks, as in tests and under reduced motion, all show their end
// states at once.
// No canvas and no runtime: tests drive it with the stand-in page.
import { ModelAccess } from "./model-access.js";
import { Packages } from "./packages.js";
import { TeamOptions } from "./team-options.js";

/**
 * The street's quest sheet and panel.
 */
export class StreetPanel {
  /**
   * The words the empty field asks for: a hint in the sheet's ink, not an error.
   */
  static EMPTY = "Write the job in a sentence, or use the example.";

  /**
   * The one action: pin the job to the board, and the shops answer.
   */
  static PIN = "Pin it";

  /**
   * The link after the line under a locked field.
   */
  static OWN_AI = "Use your own AI";

  /**
   * The line under a locked field (no AI model on): why it is locked, and so what "Pin it" does.
   * "Use your own AI" follows it, as a link.
   */
  static LOCKED = "No AI is on, so this replays a recording.";

  /**
   * The same line once the visitor typed their own job while the page checked for a model, and
   * none is available: their words stay, and cannot run.
   */
  static LOCKED_KEPT = "No AI is on, so this can't run here.";

  /**
   * The same two lines where the address asks for the recorded run (?recorded). An AI may well
   * be on: this address does not look, so the line says only what the address does ("No AI is
   * on" stood here once with Guild Street's own AI on). TRY_LIVE follows it, a link to the same
   * page without ?recorded, which looks.
   */
  static CHOSEN = "This link replays a recording.";
  static CHOSEN_KEPT = "This link replays a recording, so this can't run here.";
  static TRY_LIVE = "Try\u00a0it\u00a0live";

  /**
   * The start of the same line when the assistant itself could not load, by cause
   * (ModelAccess.decide()): a mistake of this page's, not an AI that is off. "Use your own AI"
   * does not follow it: a key does not help an assistant that is not there.
   */
  static NOT_LOADED = {
    network: "This page's agent network has a mistake",
    files: "The assistant's files could not be read",
    error: "The assistant stopped with an error",
  };

  /**
   * The words on the button beside "Pin it": on an empty sheet; on one that holds words the
   * recorded run does not cover; and after that press, the way back.
   */
  static EXAMPLE = "Use an example";
  static USE_RECORDED = "Use the recorded request";
  static PUT_BACK = "Put my words back";

  /**
   * Said to a screen reader once the page has written on the sheet (focus is on "Pin it").
   */
  static WRITTEN = "Written on the sheet:";

  /**
   * The four sample shops drawn on the street, in a fixed order (rotating signs come after
   * the freeze, docs/11 section 4).
   */
  static ON_STREET = ["mina", "tomas", "aiko", "jp"];

  /**
   * Tally House's sign: its name and what it does. "splits the difference" is the fact the
   * agreement states ("Settled halfway between the discount the budget needed and the most
   * the team's own terms allow"): each shop sets its own price, and Tally House only finds the
   * point between two limits. "sets the price" read as a central price-setter.
   */
  static TALLY_SIGN = "Tally House · splits the difference";

  /**
   * The empty lot's sign: a link to the shop view, #shop (T28; docs/11, 4-2 kept it on the
   * street). street/lot.js gives it the lot's behaviour, and once a shop is open in this
   * browser makes it the shop's own sign.
   */
  static LOT_SIGN = "Open a shop";

  /**
   * Where the lot's sign goes: the shop view of this page.
   */
  static LOT_HREF = "#shop";

  /**
   * T28 part C, "Put your shop on a job" (design/t28/README.md, 4.2): the job written for a
   * kind of work the example request does not need. The example request is used for the
   * kinds it needs.
   */
  static JOBS = {
    logo: "A logo for our new bakery, in three weeks.",
    backend: "An order form for our bakery's website that emails us each order, in four weeks.",
    illustration: "Three illustrations for our bakery's menu, in three weeks.",
  };

  /**
   * The kinds of work the example request needs.
   */
  static EXAMPLE_KINDS = ["design", "frontend", "copy", "translation"];

  /**
   * The job "Put your shop on a job" writes: the example request when it needs one of the
   * shop's kinds of work, otherwise the sentence for the shop's first kind that has one; and
   * the line on the sheet that says where the shop is asked.
   *
   * :param kinds: The shop's kinds of work, in its order.
   * :param example: The example request (the recorded run's), or "".
   * :return: {text, kinds, line}: the job, the kinds it asks the shop about, and the line
   *   ("" when it asks about none).
   */
  static jobFor(kinds, example) {
    const needed = kinds.filter((kind) => StreetPanel.EXAMPLE_KINDS.includes(kind));
    const own = kinds.find((kind) => Object.hasOwn(StreetPanel.JOBS, kind));
    let job = {text: example || "", kinds: example ? needed : []};
    if (!(needed.length && example) && own) {
      job = {text: StreetPanel.JOBS[own], kinds: [own]};
    }
    const labels = job.kinds.map((kind) => Packages.kind(kind).label.toLowerCase());
    return {...job, line: labels.length ? `Your shop is asked wherever this job needs ${TeamOptions.listText(labels, "or")}.` : ""};
  }

  /**
   * A shop's look from the work its owner sells (design/v2/first/make.mjs).
   *
   * :param member: A directory member, with kinds.
   * :return: "words", "build", "studio" or "workshop".
   */
  static kindOf(member) {
    const ids = new Set(member.kinds);
    if (ids.has("translation") || ids.has("copy")) {
      return "words";
    }
    if (ids.has("design") && ids.has("frontend")) {
      return "build";
    }
    return ids.has("design") ? "studio" : "workshop";
  }

  /**
   * The street's shops for the picture: the four on the street, by handle.
   *
   * :param members: The directory's members (js/directory-data.js).
   * :return: One {handle, name, kind, site, sample} each, sorted by handle.
   */
  static shops(members) {
    return members.filter((member) => StreetPanel.ON_STREET.includes(member.handle))
      .sort((left, right) => (left.handle < right.handle ? -1 : 1))
      .map((member) => ({handle: member.handle, name: member.name.split(" ")[0], kind: StreetPanel.kindOf(member), site: member.siteUrl, sample: Boolean(member.sample)}));
  }

  /**
   * The address boards on the street: each shop's own site, Tally House's, and the lot's. A
   * shop's board shows the name people call them by, as the cast over the board does
   * ("Tomás", "Eddy"), and under it their site's whole address ("jp.guildstreet.site"), so
   * a visitor can tell whose house it is (the boards once read "tomas" and
   * "jp" while the words under them said "Tomás" and "Eddy").
   *
   * :param members: The directory's members.
   * :param arbiter: The arbiter's address (js/arbiter-config.js).
   * :return: One {handle, href, className, who, dom} each.
   */
  static signs(members, arbiter) {
    const list = [];
    for (const handle of StreetPanel.ON_STREET) {
      const member = members.find((entry) => entry.handle === handle);
      if (!member) {
        continue;
      }
      const first = typeof member.name === "string" ? member.name.trim().split(/\s+/)[0] : "";
      list.push({handle: handle, href: member.siteUrl, className: "plank", who: first || handle, dom: new URL(member.siteUrl).host});
    }
    list.push({handle: "arbiter", href: arbiter, className: "plank stone", who: StreetPanel.TALLY_SIGN, dom: ""});
    list.push({handle: "lot", href: StreetPanel.LOT_HREF, className: "plank pine", who: StreetPanel.LOT_SIGN, dom: ""});
    return list;
  }

  /**
   * Find the sheet's elements and connect them.
   *
   * :param options: {example, hooks}: the request "Use an example" writes (the recorded run's;
   *   until it is read, the example note's own copy), and the hooks: opening() and closing() for
   *   the unfolding, writing() when the page has written on the sheet, pinning(done) for the
   *   nailing, filled() when the sheet's words changed (the street gives them their lines),
   *   start(text, mode) for "Pin it", ownAi() for "Use your own AI".
   */
  constructor(options = {}) {
    this.stage = document.querySelector("#stage");
    this.board = document.querySelector("#pinboard");
    this.field = document.querySelector("#sheet-job");
    this.note = document.querySelector("#sheet-note");
    this.status = document.querySelector("#sheet-status");
    this.pinIt = document.querySelector("#pin-it");
    this.example = document.querySelector("#example");
    this.asked = document.querySelector("#yours-asked");
    this.askedText = document.querySelector("#yours-asked-text");
    this.guildmaster = document.querySelector("#gm-hit");
    this.exampleText = options.example || document.querySelector("#note-example").dataset.request || "";
    this.hooks = options.hooks || {};
    // Whether the sheet is unfolded, and whether it has ever been (the guildmaster stops waving
    // once it has); what had focus before the page wrote on it, to give it back on Esc.
    this.isOpen = false;
    this.opened = false;
    this.openers = [];
    // What the page wrote last, and the visitor's words put aside for the recorded request.
    this.given = "";
    this.aside = "";
    // The run "Pin it" starts: null while the page checks, else {mode, model}.
    this.decision = null;
    this.board.addEventListener("submit", this.onSubmit.bind(this));
    // the form takes focus only from the page's code (the board's "Guild Street" link back to the
    // street): it hands it to its field, and an empty sheet stays folded until the visitor uses it
    this.board.addEventListener("focus", (event) => {
      if (event.target === this.board) {
        this.quietly(this.field);
      }
    });
    this.guildmaster.addEventListener("click", () => {
      this.open();
      StreetPanel.focus(this.field);
    });
    this.example.addEventListener("click", this.onExample.bind(this));
    this.field.addEventListener("input", this.onInput.bind(this));
    this.field.addEventListener("keydown", this.guard.bind(this));
    this.field.addEventListener("focus", () => {
      // a locked field is read from its start, whatever put focus in it
      if (this.field.readOnly && typeof this.field.setSelectionRange === "function") {
        this.field.setSelectionRange(0, 0);
        this.field.scrollTop = 0;
      }
      if (!this.quiet) {
        this.open();
      }
    });
    // left empty, the sheet folds back: once focus has gone somewhere outside it. A press on the
    // sheet itself takes focus from the field in some browsers and gives it to nothing.
    this.board.addEventListener("pointerdown", () => {
      this.pressed = true;
    });
    for (const name of ["pointerup", "pointercancel"]) {
      document.addEventListener(name, () => {
        this.pressed = false;
      });
    }
    this.board.addEventListener("focusout", (event) => this.onLeave(event));
    document.addEventListener("keydown", this.onKey.bind(this));
    this.setDecision(null);
    // typed before this code had loaded: the words are read on the unfolded sheet
    if (this.words()) {
      this.open();
    }
  }

  /**
   * The words on the sheet.
   */
  words() {
    return String(this.field.value || "").trim();
  }

  /**
   * Whether the sheet holds words of the visitor's own: neither the example nor what the page
   * wrote last.
   */
  hasOwnWords() {
    const text = this.words();
    return Boolean(text) && text !== String(this.exampleText || "").trim() && text !== this.given.trim();
  }

  /**
   * Unfold the sheet over the board.
   */
  open() {
    if (this.isOpen) {
      return;
    }
    this.isOpen = true;
    this.opened = true;
    this.stage.dataset.open = "true";
    this.offer();
    if (typeof this.hooks.opening === "function") {
      this.hooks.opening();
    }
  }

  /**
   * Fold the sheet back to its place on the board. Its words stay on it.
   */
  close() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    delete this.stage.dataset.open;
    this.clearHint();
    if (typeof this.hooks.closing === "function") {
      this.hooks.closing();
    }
  }

  /**
   * Focus left something on the sheet: an empty sheet folds once focus is outside it.
   *
   * :param event: The focusout event.
   */
  onLeave(event) {
    const to = event.relatedTarget;
    const inside = Boolean(to) && typeof this.board.contains === "function" && this.board.contains(to);
    const away = typeof document.hasFocus === "function" && !document.hasFocus();
    if (inside || away || this.pressed || this.words()) {
      return;
    }
    this.close();
  }

  /**
   * Put focus on an element of the sheet without unfolding it.
   *
   * :param node: The element.
   */
  quietly(node) {
    this.quiet = true;
    StreetPanel.focus(node);
    this.quiet = false;
  }

  /**
   * The visitor typed: the sheet unfolds under their words, and a hint goes.
   */
  onInput() {
    this.clearHint();
    if (this.words() !== this.given.trim()) {
      this.asked.hidden = true;
    }
    this.open();
    this.offer();
  }

  /**
   * Write words of the page's on the sheet: the example, or a job for the visitor's shop. It
   * unfolds, the words are written line by line, and focus goes to "Pin it": the next thing to
   * do, and on a phone no keyboard comes up over the sheet. Words of the visitor's own are never
   * replaced: then the sheet unfolds as it is.
   *
   * :param text: The words.
   * :param options: {from, asked}: what was pressed, and what stands in for one that has gone by
   *   then, to give focus back on Esc; and the line that says where the visitor's shop is asked.
   * :return: True when the words were written.
   */
  write(text, {from = [], asked = ""} = {}) {
    this.openers = from;
    const mine = this.hasOwnWords();
    if (!mine) {
      this.clearHint();
      this.field.value = text;
      this.given = text;
      this.askedText.textContent = asked;
      this.asked.hidden = !asked;
    }
    this.open();
    this.offer();
    this.filled();
    this.bring(mine ? this.field : this.pinIt);
    if (!mine) {
      this.announce(`${StreetPanel.WRITTEN} ${text}`);
      if (typeof this.hooks.writing === "function") {
        this.hooks.writing();
      }
    }
    return !mine;
  }

  /**
   * The example note on the board, pressed: its request is written on the sheet.
   *
   * :param from: The note.
   */
  useExample(from = null) {
    this.write(this.exampleText, {from: from ? [from] : []});
  }

  /**
   * The button beside "Pin it" (EXAMPLE, USE_RECORDED or PUT_BACK).
   */
  onExample() {
    if (this.board.dataset.typed === "kept") {
      this.aside = this.field.value;
      delete this.board.dataset.typed;
      this.field.value = this.exampleText;
      this.showLocked(StreetPanel.LOCKED);
    } else if (this.aside) {
      this.field.value = this.aside;
      this.aside = "";
      this.board.dataset.typed = "kept";
      this.showLocked(StreetPanel.LOCKED_KEPT);
    } else {
      this.useExample();
      return;
    }
    this.offer();
    this.filled();
    if (this.aside) {
      StreetPanel.focus(this.pinIt);
    }
  }

  /**
   * What the button beside "Pin it" offers now, if anything.
   */
  offer() {
    let words = "";
    if (this.board.dataset.typed === "kept") {
      words = StreetPanel.USE_RECORDED;
    } else if (this.aside) {
      words = StreetPanel.PUT_BACK;
    } else if (!this.field.readOnly && !this.words()) {
      words = StreetPanel.EXAMPLE;
    }
    this.example.hidden = !words;
    if (words) {
      this.example.textContent = words;
    }
  }

  /**
   * Esc: what the page wrote is taken off again, an empty or a locked sheet folds back, and focus
   * goes back to what was pressed. A sheet with the visitor's own words stays as it is.
   *
   * :param event: The keydown event.
   */
  onKey(event) {
    if (event.key !== "Escape" || !this.isOpen) {
      return;
    }
    if (!this.field.readOnly) {
      if (this.words() && this.words() !== this.given.trim()) {
        return;
      }
      this.field.value = "";
      this.given = "";
      this.asked.hidden = true;
    } else if (this.board.dataset.typed === "kept") {
      return;
    }
    event.preventDefault();
    this.close();
    this.filled();
    const back = this.openers.find(StreetPanel.shows);
    this.openers = [];
    this.quiet = true;
    StreetPanel.focusInView(back || this.field);
    this.quiet = false;
  }

  /**
   * A key pressed in the field. N8 (pre-deploy QA 12/17): Enter pins the job, as "Pin it" under the
   * field does (the form is sent, with its checks), and Shift+Enter starts a new line.
   * Enter while an input method is still composing a word (Japanese, Korean) is the input
   * method's, and Enter with Ctrl, Cmd or Alt is left to the browser.
   * In a locked field the keys that would type (Shift+Enter too, and Space, which would scroll
   * the street behind) do nothing, and the line under the field says again why it is locked.
   * Moving through the words, selecting and copying them still work, and Enter pins the
   * recorded request, as "Pin it" does.
   *
   * :param event: The keydown event.
   */
  guard(event) {
    const key = String(event.key || "");
    if (key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      if (typeof this.board.requestSubmit === "function") {
        this.board.requestSubmit();
      } else {
        this.onSubmit(event);
      }
      return;
    }
    if (!this.field.readOnly || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (key.length === 1 || key === "Backspace" || key === "Delete" || key === "Enter") {
      event.preventDefault();
      this.flag();
    }
  }

  /**
   * Mark the line under the locked field (street.css: a marker stroke, two steps), and say it
   * again in the sheet's status for a screen reader.
   */
  flag() {
    delete this.note.dataset.flag;
    void this.note.offsetWidth;
    this.note.dataset.flag = "on";
    this.announce(String(this.note.textContent || "").trim());
  }

  /**
   * Say words in the sheet's status, again too when they are the same.
   *
   * :param words: The words.
   */
  announce(words) {
    this.status.textContent = "";
    setTimeout(() => {
      this.status.textContent = words;
    }, 60);
  }

  /**
   * "Pin it": an empty field gets the hint; words that cannot run (typed while the page checked,
   * and no AI model is on) stay, and the line that says why is marked; otherwise the sheet is
   * nailed and the run starts.
   *
   * :param event: The submit event.
   */
  onSubmit(event) {
    event.preventDefault();
    // Pressed again while the first press waits for the page (js/early-press.js): it still waits.
    if (this.board.dataset.held && this.decision === null) {
      return;
    }
    this.send();
  }

  /**
   * What "Pin it" does (onSubmit()).
   */
  send() {
    const text = this.words();
    if (!text) {
      this.open();
      this.hint();
      return;
    }
    // A recorded run replays its own request only: another request is never started as
    // if it were the recording's.
    if (this.decision && this.decision.mode === "recorded" && text !== String(this.exampleText || "").trim()) {
      this.open();
      this.flag();
      return;
    }
    this.pin(text);
  }

  /**
   * The empty-field hint, under the field, in the sheet's ink.
   */
  hint() {
    if (!this.hinted) {
      this.hinted = {hidden: this.note.hidden, model: this.note.dataset.model, words: [...(this.note.childNodes || this.note.children || [])]};
    }
    delete this.note.dataset.model;
    this.note.dataset.hint = "on";
    this.note.textContent = StreetPanel.EMPTY;
    this.note.hidden = false;
    this.field.setAttribute("aria-invalid", "true");
    this.filled();
    StreetPanel.focus(this.field);
  }

  /**
   * Take the empty-field hint away: the line goes back to what it said.
   */
  clearHint() {
    const was = this.hinted;
    if (!was) {
      return;
    }
    this.hinted = null;
    delete this.note.dataset.hint;
    if (was.model) {
      this.note.dataset.model = was.model;
    }
    this.note.replaceChildren(...was.words);
    this.note.hidden = was.hidden;
    this.field.removeAttribute("aria-invalid");
    this.filled();
  }

  /**
   * Pin the job: the sheet is nailed (street.js), and the run starts.
   *
   * :param text: The job.
   */
  pin(text) {
    this.board.dataset.pinned = "true";
    const go = () => {
      if (typeof this.hooks.start === "function") {
        this.hooks.start(text, this.decision ? this.decision.mode : null);
      }
    };
    if (typeof this.hooks.pinning === "function") {
      this.hooks.pinning(go);
    } else {
      go();
    }
  }

  /**
   * The line under a locked field: why, and "Use your own AI"; or, when the assistant could not
   * load, the cause alone; or, where the address asks for the recording, that and "Try it live".
   *
   * :param words: The sentence before the link (LOCKED or LOCKED_KEPT).
   * :return: The nodes.
   */
  lockedLine(words) {
    if (this.decision.reason === "no-runtime") {
      return [words.replace(/^No AI is on/, StreetPanel.NOT_LOADED[this.decision.cause] || StreetPanel.NOT_LOADED.error)];
    }
    const link = document.createElement("a");
    if (this.decision.reason === "forced") {
      link.textContent = StreetPanel.TRY_LIVE;
      link.setAttribute("href", ModelAccess.liveAddress(typeof location === "undefined" ? "" : location.href));
      link.className = "own-ai";
      link.setAttribute("data-chosen", "");
      return [`${words === StreetPanel.LOCKED ? StreetPanel.CHOSEN : StreetPanel.CHOSEN_KEPT} `, link];
    }
    link.textContent = StreetPanel.OWN_AI;
    link.setAttribute("href", "#board");
    link.className = "own-ai";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (typeof this.hooks.ownAi === "function") {
        this.hooks.ownAi();
      }
    });
    return [`${words} `, link];
  }

  /**
   * Put a locked field's line under it.
   *
   * :param words: LOCKED or LOCKED_KEPT.
   */
  showLocked(words) {
    delete this.note.dataset.model;
    this.note.replaceChildren(...this.lockedLine(words));
    this.note.hidden = false;
  }

  /**
   * Show which run "Pin it" starts. While the page checks, and in a live run, the field is open,
   * and the unfolded sheet names the model (street.css shows a [data-model] line there only). In
   * the recorded run it holds the recorded request, locked, with the line under it that says why
   * and offers "Use your own AI".
   *
   * :param decision: {mode, model} from ModelAccess.decide(), or null while unknown.
   * :param recorded: The recorded run's request, for the locked field.
   */
  setDecision(decision, recorded = this.exampleText) {
    this.decision = decision;
    this.clearHint();
    this.aside = "";
    delete this.board.dataset.typed;
    const mode = decision === null ? "checking" : decision.mode;
    this.board.dataset.run = mode;
    this.field.readOnly = mode === "recorded";
    if (mode === "recorded") {
      if (recorded) {
        this.exampleText = recorded;
      }
      // What the visitor typed while the page checked stays in the field, never replaced
      // without a word: the line says the recording covers its own request only.
      const text = this.words();
      const kept = Boolean(text) && text !== String(recorded || "").trim();
      if (kept) {
        this.board.dataset.typed = "kept";
      } else {
        this.field.value = recorded;
      }
      this.showLocked(kept ? StreetPanel.LOCKED_KEPT : StreetPanel.LOCKED);
    } else if (decision !== null || !this.board.dataset.held) {
      this.note.dataset.model = "on";
      this.note.replaceChildren(ModelAccess.statusText(decision));
      this.note.hidden = false;
    }
    this.offer();
    this.filled();
    if (decision !== null) {
      this.actOnHeld();
    }
  }

  /**
   * "Pin it" pressed before this code had loaded (js/early-press.js holds it): now that the run
   * it starts is known, do what the press does. A visitor who has gone elsewhere in the
   * meantime is left there.
   */
  actOnHeld() {
    if (!this.board.dataset.held) {
      return;
    }
    delete this.board.dataset.held;
    this.status.textContent = "";
    if (document.body.dataset.view !== "street") {
      return;
    }
    this.send();
  }

  /** The page changed what the sheet holds: the street gives its words their lines. */
  filled() {
    if (typeof this.hooks.filled === "function") {
      this.hooks.filled();
    }
  }

  /**
   * Focus something on the sheet, with the sheet in the window: it may have been written on from
   * the street's far end (the visitor's shop, on a phone).
   *
   * :param node: What takes focus.
   */
  bring(node) {
    StreetPanel.focus(node);
    StreetPanel.inView(this.board);
  }

  /**
   * Move focus to an element without scrolling the street.
   *
   * :param node: The element.
   */
  static focus(node) {
    if (node && typeof node.focus === "function") {
      node.focus({preventScroll: true});
    }
  }

  /**
   * Move focus to an element, and bring it into the window when it is outside it: on a phone the
   * street is taller than the window, and focus given back to the sheet from the lot's end of it
   * was 442 px above the window's top (pre-deploy QA 12/24, defect 5). In view, nothing scrolls.
   *
   * :param node: The element.
   */
  static focusInView(node) {
    StreetPanel.focus(node);
    StreetPanel.inView(node);
  }

  /**
   * Bring an element into the window when any of it is outside; in view, nothing scrolls.
   *
   * :param node: The element.
   */
  static inView(node) {
    if (!node || typeof node.getBoundingClientRect !== "function" || typeof node.scrollIntoView !== "function" || typeof window === "undefined") {
      return;
    }
    const box = node.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      node.scrollIntoView({block: "center", behavior: "instant"});
    }
  }

  /**
   * Say whether an element is on the page and shown, so it can take focus.
   *
   * :param node: The element, or nothing.
   * :return: True when it shows.
   */
  static shows(node) {
    return Boolean(node) && node.isConnected !== false && !node.hidden
      && (typeof node.getClientRects !== "function" || node.getClientRects().length > 0);
  }
}
