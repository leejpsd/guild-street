// The first screen's quest sheet and its panel (design/quest-board/p2street2).
//
// The visitor's sheet on the quest board is a form: "What needs doing?", a field on its ruled
// lines, and "Pin it". "Pin it" is the one action on the first screen: it nails the sheet to the
// board and starts the run, wherever it is pressed (the sheet, or the panel). The panel drops from
// the top when the example note is pressed (its whole request in a bigger field: the video's way
// in), or when a request typed on the sheet cannot run (it says why, with the choices).
//
// With no AI model on (the recorded run), both fields hold the recorded run's request, locked,
// and right under each the same line says why and what to do instead: "Pin it" replays the
// recording, or "Use your own AI" to write your own. Typing into a locked field marks that line
// and says it again to a screen reader; the keys do nothing else (Space no longer scrolls the
// street behind).
//
// This module is the sheet's and the panel's state and words: open and close, where focus goes,
// Esc, the example, the empty-field hint, the line under the field, and the locked request. The
// street's picture and its motion are street/street.js, which passes hooks for the panel's drop,
// and the sheet's nailing (pinning); without hooks, as in tests and under reduced motion, both
// show their end states at once.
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
   * The one action, on the sheet and on the panel: pin the job to the board, and the shops answer.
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
   * "Use an example" in a live run; in a recorded run with the visitor's own text kept in
   * the field, the same button puts the recorded request in its place.
   */
  static EXAMPLE = "Use an example";
  static USE_RECORDED = "Use the recorded request";

  /**
   * What the panel says when the visitor typed their own request while the page checked
   * for a model, and none is available: their text stays, and the recorded run covers only
   * its own request.
   */
  static KEPT = "No AI model is available now, so this page cannot run your request. The recorded run replays one real run of its own request only. Choose “Use the recorded request” to see it, or “Use your own AI” to run yours live.";

  /**
   * The same where the address asks for the recorded run.
   */
  static KEPT_CHOSEN = "This link replays one real run of its own request only, so it cannot run yours. Choose “Use the recorded request” to see it, or “Try it live” to run yours.";

  /**
   * The same when the assistant could not load.
   */
  static KEPT_NOT_LOADED = "The assistant could not load, so this page cannot run your request. The recorded run replays one real run of its own request only. Choose “Use the recorded request” to see it.";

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
   * the line under the panel's buttons that says where the shop is asked.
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
   * Find the sheet's and the panel's elements and connect them.
   *
   * :param options: {example, hooks}: the request "Use an example" puts in the field (the
   *   recorded run's), and the hooks: opening() and closing(done) for the panel's motion,
   *   pinning(done, after) for the sheet's nailing (after: the panel was open and is rolling up),
   *   filled() when the page has put words on the sheet (the street gives them their lines),
   *   start(text, mode) for "Pin it", ownAi() for "Use your own AI".
   */
  constructor(options = {}) {
    this.stage = document.querySelector("#stage");
    // the visitor's sheet on the board
    this.board = document.querySelector("#pinboard");
    this.sheetField = document.querySelector("#sheet-job");
    this.sheetNote = document.querySelector("#sheet-note");
    this.sheetStatus = document.querySelector("#sheet-status");
    this.pinIt = document.querySelector("#pin-it");
    // the panel
    this.panel = document.querySelector("#pin");
    this.form = document.querySelector("#pin-form");
    this.field = document.querySelector("#job");
    this.go = document.querySelector("#go");
    this.closeButton = document.querySelector("#pin-close");
    this.example = document.querySelector("#example");
    this.run = document.querySelector("#run");
    this.message = document.querySelector("#job-msg");
    this.guildmaster = document.querySelector("#gm-hit");
    this.say = document.querySelector("#say");
    this.exampleText = options.example || "";
    this.hooks = options.hooks || {};
    // Whether the panel is open, and whether it has ever been (the guildmaster stops
    // waving once it has); what had focus before it opened, to give it back.
    this.isOpen = false;
    this.opened = false;
    this.openers = [];
    // The run "Pin it" starts: null while the page checks, else {mode, model}.
    this.decision = null;
    this.board.addEventListener("submit", this.onSheetSubmit.bind(this));
    // the form takes focus only from the page's code (the board's "Guild Street" link back to the
    // street): it hands it to its field
    this.board.addEventListener("focus", (event) => {
      if (event.target === this.board) {
        StreetPanel.focus(this.sheetField);
      }
    });
    this.guildmaster.addEventListener("click", () => StreetPanel.focus(this.sheetField));
    this.closeButton.addEventListener("click", () => this.close());
    this.form.addEventListener("submit", this.onSubmit.bind(this));
    this.example.addEventListener("click", this.useExample.bind(this));
    for (const field of [this.field, this.sheetField]) {
      field.addEventListener("input", () => this.clearHint());
      field.addEventListener("keydown", this.guard.bind(this));
      // a locked field is read from its start, whatever put focus in it
      field.addEventListener("focus", () => {
        if (field.readOnly && typeof field.setSelectionRange === "function") {
          field.setSelectionRange(0, 0);
          field.scrollTop = 0;
        }
      });
    }
    document.addEventListener("keydown", this.onKey.bind(this));
    this.setDecision(null);
  }

  /**
   * Open the panel: the paper hangs from the top with the field, and focus moves to it.
   *
   * :param from: What opened it, to give it focus back on Close (the example note, the sheet,
   *   the plank under the visitor's shop), and what stands in for one that has gone by then: the
   *   first that shows takes it, else the sheet's field.
   */
  open(...from) {
    if (this.isOpen) {
      StreetPanel.focus(this.field);
      return;
    }
    this.isOpen = true;
    this.opened = true;
    this.openers = from;
    this.panel.hidden = false;
    this.stage.dataset.open = "true";
    if (typeof this.hooks.opening === "function") {
      this.hooks.opening();
    } else {
      this.say.hidden = true;
    }
    StreetPanel.focus(this.field);
    if (this.decision && this.decision.mode === "recorded" && typeof this.field.setSelectionRange === "function") {
      this.field.setSelectionRange(0, 0);
    }
  }

  /**
   * Close the panel: it rolls up and focus goes back to what opened it. What the panel's field
   * holds goes back onto the board's sheet, so the visitor's words carry on there.
   *
   * :param refocus: False to leave focus where it is (the run starts and the board takes it).
   */
  close(refocus = true) {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    delete this.stage.dataset.open;
    this.say.hidden = false;
    this.carry(this.field, this.sheetField);
    this.filled();
    if (refocus) {
      StreetPanel.focusInView(this.openers.find(StreetPanel.shows) || this.sheetField);
    }
    const hide = () => {
      if (!this.isOpen) {
        this.panel.hidden = true;
      }
    };
    if (typeof this.hooks.closing === "function") {
      this.hooks.closing(hide);
    } else {
      hide();
    }
  }

  /**
   * Copy the words from one field to the other, unless the other is locked on other words.
   *
   * :param from: The field the words are in.
   * :param to: The field they go to.
   */
  carry(from, to) {
    const text = String(from.value || "");
    if (!to.readOnly || text.trim() === String(this.exampleText || "").trim()) {
      to.value = text;
    }
  }

  /**
   * Esc closes the panel and gives focus back.
   *
   * :param event: The keydown event.
   */
  onKey(event) {
    if (event.key === "Escape" && this.isOpen) {
      event.preventDefault();
      this.close();
    }
  }

  /**
   * A key pressed in a field. N8 (pre-deploy QA 12/17): Enter pins the job, as "Pin it" under the
   * field does (the field's own form is sent, with its checks), and Shift+Enter starts a new line.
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
    const field = event.currentTarget || event.target;
    if (!field) {
      return;
    }
    const key = String(event.key || "");
    if (key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      const form = field === this.field ? this.form : this.board;
      if (typeof form.requestSubmit === "function") {
        form.requestSubmit();
      } else if (field === this.field) {
        this.onSubmit(event);
      } else {
        this.onSheetSubmit(event);
      }
      return;
    }
    if (!field.readOnly || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (key.length === 1 || key === "Backspace" || key === "Delete" || key === "Enter") {
      event.preventDefault();
      this.flag(field === this.field ? this.run : this.sheetNote);
    }
  }

  /**
   * Mark the line under a locked field (street.css: a marker stroke, two steps), and say it
   * again in the sheet's status for a screen reader.
   *
   * :param line: The line (the sheet's note or the panel's run line).
   */
  flag(line) {
    if (!line) {
      return;
    }
    delete line.dataset.flag;
    void line.offsetWidth;
    line.dataset.flag = "on";
    if (this.sheetStatus) {
      this.sheetStatus.textContent = "";
      const words = String(line.textContent || "").trim();
      setTimeout(() => {
        this.sheetStatus.textContent = words;
      }, 60);
    }
  }

  /**
   * "Pin it" on the board's sheet: an empty field gets the hint; words that cannot run (typed
   * while the page checked, and no AI model is on) go to the panel, which says why and offers the
   * recorded request or the visitor's own AI; otherwise the sheet is nailed and the run starts.
   *
   * :param event: The submit event.
   */
  onSheetSubmit(event) {
    event.preventDefault();
    // Pressed again while the first press waits for the page (js/early-press.js): it still waits.
    if (this.board.dataset.held && this.decision === null) {
      return;
    }
    this.sendSheet();
  }

  /**
   * What "Pin it" on the board's sheet does (onSheetSubmit()).
   */
  sendSheet() {
    const text = String(this.sheetField.value || "").trim();
    if (!text) {
      this.hint(this.sheetNote, this.sheetField);
      return;
    }
    if (this.decision && this.decision.mode === "recorded" && text !== String(this.exampleText || "").trim()) {
      this.field.value = text;
      this.open(this.sheetField);
      this.showKept();
      return;
    }
    this.pin(text, false);
  }

  /**
   * "Pin it" on the panel: the same checks, then the panel rolls up, its words go onto the
   * board's sheet, the sheet is nailed and the run starts.
   *
   * :param event: The submit event.
   */
  onSubmit(event) {
    event.preventDefault();
    const text = String(this.field.value || "").trim();
    if (!text) {
      this.hint(this.message, this.field);
      return;
    }
    // A recorded run replays its own request only: another request is never started as
    // if it were the recording's.
    if (this.decision && this.decision.mode === "recorded" && text !== String(this.exampleText || "").trim()) {
      this.showKept();
      StreetPanel.focus(this.field);
      return;
    }
    const wasOpen = this.isOpen;
    this.close(false);
    this.pin(text, wasOpen);
  }

  /**
   * The empty-field hint, under the field, in the sheet's ink.
   *
   * :param line: Where it goes.
   * :param field: The field it is about.
   */
  hint(line, field) {
    this.hinted = line;
    line.dataset.was = line.hidden ? "hidden" : "shown";
    line.dataset.hint = "on";
    if (line === this.sheetNote) {
      this.noteWords = [...(line.childNodes || line.children || [])];
    }
    line.textContent = StreetPanel.EMPTY;
    line.hidden = false;
    field.setAttribute("aria-invalid", "true");
    StreetPanel.focus(field);
  }

  /**
   * Pin the job: the sheet is nailed (street.js), and the run starts.
   *
   * :param text: The job.
   * :param after: True when the panel was open and is rolling up first.
   */
  pin(text, after) {
    this.board.dataset.pinned = "true";
    const go = () => {
      if (typeof this.hooks.start === "function") {
        this.hooks.start(text, this.decision ? this.decision.mode : null);
      }
    };
    if (typeof this.hooks.pinning === "function") {
      this.hooks.pinning(go, after);
    } else {
      go();
    }
  }

  /**
   * Keep the visitor's own text in the field during a recorded run, and say why it cannot
   * run, with "Use the recorded request" in place of "Use an example".
   */
  showKept() {
    this.panel.dataset.typed = "kept";
    this.example.textContent = StreetPanel.USE_RECORDED;
    const kept = {"no-runtime": StreetPanel.KEPT_NOT_LOADED, "forced": StreetPanel.KEPT_CHOSEN};
    this.message.textContent = (this.decision && kept[this.decision.reason]) || StreetPanel.KEPT;
    this.message.hidden = false;
  }

  /**
   * "Use an example": put the recorded run's request in the field, ready to send or change.
   */
  useExample() {
    this.field.value = this.exampleText;
    if (this.panel.dataset.typed) {
      delete this.panel.dataset.typed;
      this.example.textContent = StreetPanel.EXAMPLE;
      this.message.hidden = true;
      this.message.textContent = "";
    }
    this.clearHint();
    StreetPanel.focus(this.field);
    if (typeof this.field.setSelectionRange === "function") {
      this.field.setSelectionRange(this.field.value.length, this.field.value.length);
    }
  }

  /**
   * Take the empty-field hint away once the visitor types: the line goes back to what it said.
   */
  clearHint() {
    const line = this.hinted;
    if (!line) {
      return;
    }
    this.hinted = null;
    delete line.dataset.hint;
    if (line === this.sheetNote && this.noteWords) {
      line.replaceChildren(...this.noteWords);
      line.hidden = line.dataset.was === "hidden";
    } else {
      line.hidden = true;
      line.textContent = "";
    }
    this.noteWords = null;
    this.field.removeAttribute("aria-invalid");
    this.sheetField.removeAttribute("aria-invalid");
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
   * Show which run "Pin it" starts. While the page checks, and in a live run, the fields are
   * open; the panel names the model. In the recorded run both fields hold the recorded request,
   * locked, with the line under each that says why and offers "Use your own AI".
   *
   * :param decision: {mode, model} from ModelAccess.decide(), or null while unknown.
   * :param recorded: The recorded run's request, for the locked fields.
   */
  setDecision(decision, recorded = this.exampleText) {
    this.decision = decision;
    if (this.hinted) {
      this.clearHint();
    }
    if (decision !== null && decision.mode === "recorded") {
      this.panel.dataset.run = "recorded";
      this.board.dataset.run = "recorded";
      if (recorded) {
        this.exampleText = recorded;
      }
      // What the visitor typed while the page checked stays in the field, never replaced
      // without a word: the line says the recording covers its own request only.
      const typed = String(this.field.value || "").trim();
      if (typed && typed !== String(recorded || "").trim()) {
        this.showKept();
      } else {
        this.field.value = recorded;
      }
      const own = String(this.sheetField.value || "").trim();
      const kept = Boolean(own) && own !== String(recorded || "").trim();
      if (kept) {
        this.board.dataset.typed = "kept";
      } else {
        delete this.board.dataset.typed;
        this.sheetField.value = recorded;
      }
      for (const field of [this.field, this.sheetField]) {
        field.readOnly = true;
      }
      this.field.setAttribute("aria-describedby", "run job-msg");
      this.run.replaceChildren(...this.lockedLine(StreetPanel.LOCKED));
      this.sheetNote.replaceChildren(...this.lockedLine(kept ? StreetPanel.LOCKED_KEPT : StreetPanel.LOCKED));
      this.sheetNote.hidden = false;
      this.filled();
      this.actOnHeld();
      return;
    }
    const mode = decision === null ? "checking" : "live";
    this.panel.dataset.run = mode;
    this.board.dataset.run = mode;
    delete this.board.dataset.typed;
    if (this.panel.dataset.typed) {
      delete this.panel.dataset.typed;
      this.example.textContent = StreetPanel.EXAMPLE;
      this.message.hidden = true;
      this.message.textContent = "";
    }
    for (const field of [this.field, this.sheetField]) {
      field.readOnly = false;
    }
    this.field.setAttribute("aria-describedby", "run job-msg");
    this.run.replaceChildren(ModelAccess.statusText(decision));
    // the sheet says nothing while the page checks or when a model is on: the panel and the board
    // name the model
    if (decision !== null || !this.board.dataset.held) {
      this.sheetNote.replaceChildren();
      this.sheetNote.hidden = true;
    }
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
    this.sheetStatus.textContent = "";
    if (this.isOpen || document.body.dataset.view !== "street") {
      return;
    }
    this.sendSheet();
  }

  /** The page changed what the sheet holds: the street gives its words their lines. */
  filled() {
    if (typeof this.hooks.filled === "function") {
      this.hooks.filled();
    }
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
