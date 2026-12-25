// The Guild Street desk's page: the client's request and deadline, the work packages, the
// members found for each package with the sentence the desk would send each one, the
// members the visitor ticks and approves, their agents' answers checked against their own
// sites, and the team options code works out from the answers that stand.
// The page's own fields and buttons, and the assistant (site-actions.js), call the same
// methods on App.page, so both follow one set of rules. Only the visitor's own click on
// the page asks members' agents: no action does.
//
// The private budget cap is NOT part of this page object. It lives in
// js/private-budget.js, which this module never imports, so getState() cannot return it.
//
// T28 part C: the visitor's shop, opened only in this browser, is one more candidate, under
// the board's handle Directory.YOURS ("yours"), matched, ticked, asked and checked by this same
// code through the same connector (design/t28/README.md, 4.2 to 4.9). What differs is said
// where it shows: its card, its row in "Who will be asked", its answer's sign, its teams (never
// settleable: Tally House reads every member's terms from their own site), the cast and the
// log (js/settle-step.js). getState(), the assistant's read, leaves it out entirely, so nothing
// about the shop reaches a model except through its own agent's answer.
//
// A member added by their site's address (js/add-member.js, Directory.added) is a member like
// any other from here on: listed under each package they take, ticked when added
// (addedChanged()), asked, checked, teamed and settled by the same code, through the same
// connector. Only their card says they were added, and in a recorded run their box is off.
// The default ticks leave them out.
import { AskDate } from "./ask-date.js";
import { AskedLanguage } from "./asked-language.js";
import { AskedWork } from "./asked-work.js";
import { AnswerLetters } from "./answer-letters.js";
import { BlankSlips } from "./blank-slips.js";
import { ChatPlace } from "./chat-place.js";
import { DeadlineWords } from "./deadline-words.js";
import { Directory } from "./directory.js";
import { Figures } from "./figures.js";
import { MemberRound } from "./member-round.js";
import { MemberRules } from "./member-rules.js";
import { MemberSearch } from "./member-search.js";
import { Packages } from "./packages.js";
import { RequestText } from "./request-text.js";
import { StillList } from "./still-list.js";
import { StreetStrip } from "./street-strip.js";
import { TeamOptions } from "./team-options.js";
import { VisitorWords } from "./visitor-words.js";

/**
 * Runs the desk's board and keeps its state in page memory.
 *
 * One instance, App.page, exists per page. Its operations check their whole input first,
 * refuse by returning {ok: false, reason, field} and change nothing then. Focus moves and
 * form resets stay in the page's own handlers, so the assistant never moves focus or
 * erases what the visitor typed.
 */
export class App {
  /**
   * The page object that the page and site-actions.js share. Set once below.
   */
  static page = null;

  /**
   * A fixed clock for tests, as a date-time string such as "2026-12-01T10:00:00", or
   * null for the real clock.
   */
  static fixedNow = null;

  /**
   * The board's day during a recorded run (js/recorded-run.js), as a date-time string such
   * as "2026-12-10T12:00:00", or null for today. The board's dates count from it: today, the
   * ready-made dates, the deadline's check and the members' round, so the recording's
   * deadline and the sentences its members answered hold. The clock (now()) is not moved.
   */
  static recordedDay = null;

  /**
   * The longest request the page takes, the same as the request field's maxlength.
   */
  static MAX_REQUEST = 500;

  /**
   * A date as the deadline field and the actions give it.
   */
  static ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

  /**
   * The ready-made dates the board offers the assistant: a name and the days from today.
   * The assistant takes a date from these, or asks the visitor, and never works one out.
   */
  static DATE_CHOICES = [
    ["today", 0],
    ["in one week", 7],
    ["in two weeks", 14],
    ["in three weeks", 21],
    ["in four weeks", 28],
  ];

  /**
   * The size the package form starts on.
   */
  static DEFAULT_SIZE = "standard";

  /**
   * The most members' agents one round asks: the runtime allows four calls to other sites
   * per message, one per site.
   */
  static MAX_ASK = 4;

  /**
   * The gap, in pixels, between the window's top (or foot) and the step tabs the page scrolls to.
   */
  static TABS_GAP = 8;

  /**
   * Have the page's two columns measured again (js/board-grid.js): the chat's opened or folded.
   */
  static layOut() {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new Event("boardgrid"));
    }
  }

  /**
   * How far the recorded run's banner covers the top of the window: its height while it
   * sticks there (desktop widths, once folded; skin.css), else 0. The scrolls that put the step
   * tabs, the Settle step or what is sent in view leave this much room above them, so none
   * ends under the banner. On a phone, and with no recorded run, the banner scrolls away and
   * this is 0.
   *
   * :return: The covered height in pixels.
   */
  static stickyInset() {
    if (typeof document === "undefined" || typeof document.querySelector !== "function" || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
      return 0;
    }
    // The street's houses hold to the top while members are asked (js/street-strip.js), over the band.
    const strip = StreetStrip.covers;
    const banner = document.querySelector("#replay");
    if (!banner || banner.hidden || typeof banner.getBoundingClientRect !== "function") {
      return strip;
    }
    const style = window.getComputedStyle(banner);
    return strip + (style && style.position === "sticky" ? Math.ceil(banner.getBoundingClientRect().height) : 0);
  }

  /**
   * How the page moves to what a step showed (design/quest-board/p2b2): smoothly, unless the
   * visitor asked for less motion (and wherever the page cannot tell), then at once.
   *
   * :return: "smooth" or "instant".
   */
  static scrollBehavior() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return "instant";
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
  }

  /**
   * Put an element's top just under what covers the window's top (the recorded run's band
   * where it sticks), with the step tabs' gap (design/quest-board/p2b2). It moves no focus.
   *
   * :param node: The element.
   * :param goal: Where it ends instead, as travel() takes it, or nothing for the element's top.
   * :return: True when the page was asked to scroll.
   */
  static scrollToTop(node, goal = () => App.placeUnderBand(node)) {
    if (!node || typeof node.getBoundingClientRect !== "function" || typeof window === "undefined" || typeof window.scrollTo !== "function") {
      return false;
    }
    const top = goal();
    if (top === null || Math.abs(top - window.scrollY) < 1) {
      return false;
    }
    App.travel(goal);
    return true;
  }

  /**
   * Go to a place that is measured, not fixed. What stands above it can still change height
   * (as the answers come in, each task in the request gets its line), and a scroll that keeps
   * its first number then leaves the place too high or too low, with a strip of the step tabs
   * showing. So the place is read again on every frame for a moment, or for as long as what
   * is above it goes on changing: on the way the page turns to it, and once there it is held
   * still. The page's next scroll ends that.
   *
   * So does the visitor, at once. The page is moved here one frame at a time, not by the
   * browser's smooth scroll, which would run on for up to half a second under the visitor's own
   * wheel or finger (QA 12/23, M3). And since each frame knows where the last one left the page, a page
   * found anywhere else was moved by somebody: by a wheel, touch, key or scrollbar, or with no
   * event at all, by a script, a search in the page or an assistive tool (F3).
   *
   * The page's own layout must then never move it. After Ask the board is short and the page
   * stands at its end; a part drawn anew with less height for one pass of the layout pulls it up
   * by as much (6 px), and no frame sees the short page: only a page that is not where it was
   * put, as after a visitor's move (QA 12/24: the page never went to the answers). So from one
   * frame to the next the trip keeps the page at the height it had (hold()), and lets it be
   * shorter only while the frame looks at it, after it has read where the page is.
   *
   * What changes after the frame looked is seen in the same frame too, before it is drawn: a sheet
   * above the place takes its frame's whole pixels only then (js/board-grid.js, FrameSnap), and the
   * answers were drawn once 4 px too low with every answer that came in.
   *
   * :param goal: Function that returns where the scroll should end now, in document pixels, or
   *     null when there is no such place.
   * :param changing: Optional function that says whether what is above can still change.
   * :param ms: How long it takes, quick first and slow at the end, in time with something else that
   *     moves (js/paper-moves.js, drawings()); 0 to be there at once and only hold the place. Without
   *     it, as long as travelMs() says.
   */
  static travel(goal, changing = () => false, ms = null) {
    const trip = App.trip = {};
    if (typeof window.requestAnimationFrame !== "function" || typeof window.addEventListener !== "function") {
      window.scrollTo({top: goal(), left: 0, behavior: App.scrollBehavior()});
      return;
    }
    // where this trip last put the page, and where the page was right after
    let put = window.scrollY;
    let left = put;
    const root = typeof document === "undefined" ? null : document.documentElement;
    // the height the page keeps until the next frame, or its own height again
    const hold = (on) => {
      if (root && root.style) {
        root.style.minHeight = on && root.scrollHeight > 0 ? `${root.scrollHeight}px` : "";
      }
    };
    const place = (top) => {
      put = top;
      window.scrollTo({top: top, left: 0, behavior: "instant"});
      left = window.scrollY;
    };
    const from = put;
    let there = ms === 0 || App.scrollBehavior() === "instant";
    if (there) {
      place(goal());
    }
    let tried = null;
    // a place past the page's end is as near as the page can come, and is not asked for again
    const keep = (now) => {
      const end = Math.min(now, App.scrollEnd());
      if (Math.abs(end - left) >= 2 && end !== tried) {
        tried = end;
        place(now);
      }
    };
    const late = typeof ResizeObserver !== "function" || !document.body ? null : new ResizeObserver(() => {
      const now = App.trip === trip && there && Math.abs(window.scrollY - left) < 2 ? goal() : null;
      if (now !== null) {
        keep(now);
      }
    });
    const theirs = ["wheel", "touchstart", "pointerdown", "keydown"];
    const stop = () => {
      late?.disconnect();
      App.trip = App.trip === trip ? null : App.trip;
      theirs.forEach((name) => window.removeEventListener(name, stop));
      if (App.trip === null) {
        hold(false);
        App.anchoring(true);
      }
    };
    theirs.forEach((name) => window.addEventListener(name, stop, {passive: true}));
    App.anchoring(false);
    hold(true);
    late?.observe(document.body);
    // moved there at once (reduced motion), the place is held as long as after a smooth trip
    let until = there ? Date.now() + App.TRIP_MS : 0;
    let began = null;
    let done = 0;
    let aim = null;
    const follow = (time) => {
      if (App.trip !== trip) {
        stop();
        return;
      }
      until = !there || changing() ? Date.now() + App.TRIP_MS : until;
      const here = window.scrollY;
      // A window that got taller, such as a phone's when its address bar goes, takes the page's
      // last place up with it: that is no move of the visitor's.
      const theirMove = Math.abs(here - left) >= 2 && !(here < left && here >= App.scrollEnd() - 2);
      if (theirMove) {
        stop();
        return;
      }
      // its own height again, for this frame: a page that did get shorter shows it here
      hold(false);
      const now = Date.now() <= until ? goal() : null;
      if (now === null) {
        stop();
        return;
      }
      // where a page that did get shorter left it; its place is asked for again from there
      if (window.scrollY !== left) {
        left = window.scrollY;
        tried = null;
      }
      if (!there) {
        began = began === null ? time : began;
        // Between whole pixels the same place can round to its neighbour, and one pixel less
        // leaves a line of the step tabs at a phone's top: a pixel is no new place.
        aim = aim === null || Math.abs(now - aim) >= 2 ? now : aim;
        const part = Math.min(1, (time - began) / (ms || App.travelMs(aim - from)));
        const eased = ms ? 1 - (1 - part) ** 2 : (1 - Math.cos(Math.PI * part)) / 2;
        there = part >= 1;
        // of the way still to go, what this frame's share is, so a place that moves on the way
        // is turned to without a jump
        place(there ? aim : put + (aim - put) * (eased - done) / (1 - done));
        done = eased;
      } else {
        keep(now);
      }
      hold(true);
      window.requestAnimationFrame(follow);
    };
    window.requestAnimationFrame(follow);
  }

  /**
   * The scroll that is following its place now, if any, and how long it does after it arrived
   * and after the last change above it, in milliseconds.
   */
  static trip = null;
  static TRIP_MS = 700;

  /**
   * How long the page takes over a distance: as long as the browsers' own smooth scroll does.
   *
   * :param distance: The distance, in pixels, either way.
   * :return: The time, in milliseconds.
   */
  static travelMs(distance) {
    return Math.min(720, Math.max(1, Math.sqrt(Math.abs(distance)) * 1000 / 60));
  }

  /**
   * The furthest down the page can be scrolled now.
   *
   * :return: The place in document pixels, or Infinity when the page cannot tell.
   */
  static scrollEnd() {
    const root = typeof document === "undefined" ? null : document.documentElement;
    return root && root.scrollHeight > 0 && window.innerHeight > 0 ? Math.max(0, root.scrollHeight - window.innerHeight) : Infinity;
  }

  /**
   * Let the browser keep the page's place when what is above it changes height (scroll
   * anchoring), or not while a trip holds the place itself: two would each move the page for the
   * same change, and a trip would take the browser's move for the visitor's.
   *
   * :param on: True for the browser's own way.
   */
  static anchoring(on) {
    const root = typeof document === "undefined" ? null : document.documentElement;
    if (root && root.style) {
      root.style.overflowAnchor = on ? "" : "none";
    }
  }

  /**
   * Redraw a part of the board without the page losing its place. WebKit lays out a column that
   * is a query container (skin.css, .board-column) twice: new parts in it have no height in the
   * first pass, so for that moment the page is shorter, and a place below its end is pulled up to
   * it, for good (QA 12/23, F2: 582 became 549 as an answer came in, and the step tabs showed
   * under the band). So the page keeps the height it had until the new parts have theirs. It is
   * put back in the same task, before anything is drawn.
   *
   * :param draw: Function that redraws.
   * :return: What draw returns.
   */
  static holdPage(draw) {
    const root = typeof document === "undefined" ? null : document.documentElement;
    if (App.pageHeld || !root || !root.style || !(root.scrollHeight > 0)) {
      return draw();
    }
    const before = root.style.minHeight;
    App.pageHeld = true;
    root.style.minHeight = `${root.scrollHeight}px`;
    try {
      return draw();
    } finally {
      // asking for a box lays the new parts out now, while the page is still held
      root.getBoundingClientRect();
      root.style.minHeight = before;
      App.pageHeld = false;
    }
  }

  /**
   * True while holdPage() keeps the page's height, so a redraw inside another one does not
   * measure or let go of it.
   */
  static pageHeld = false;

  /**
   * Where a scroll to a heading should end, so no strip of the step tabs is left showing: when the
   * lower edge of the recorded run's band (on a phone, where nothing sticks, the window's top) would
   * cross them there, the scroll goes on until they are wholly past it. The heading below them is
   * still whole, only nearer to the edge.
   *
   * :param top: The scroll's planned end, in document pixels.
   * :return: The same end, or a few pixels further down.
   */
  static pastTabs(top) {
    const inset = App.stickyInset();
    const tabs = typeof document === "undefined" ? null : document.querySelector("#board-steps");
    if (!tabs || typeof tabs.getBoundingClientRect !== "function") {
      return top;
    }
    const box = tabs.getBoundingClientRect();
    const [above, below] = [box.top, box.bottom].map((edge) => window.scrollY + edge - top);
    return above < inset && below > inset ? top + Math.ceil(below - inset) : top;
  }

  /**
   * Where a scroll ends that puts a heading at the window's top, under the band where it sticks,
   * with the step's own heading brought along when that one stands right above it ("2. Members"
   * over "Answers"), so nothing is left half under the band.
   *
   * :param node: The heading.
   * :param context: The step's heading that may stand right above it, or null.
   * :param inset: How much of the window's top is covered (App.stickyInset()).
   * :return: The end, in document pixels, or null when the heading is not on the page now.
   */
  static placeUnderBand(node, context = null, inset = App.stickyInset()) {
    if (typeof node.getClientRects === "function" && !node.getClientRects().length) {
      return null;
    }
    let top = node.getBoundingClientRect().top;
    if (context && typeof context.getBoundingClientRect === "function") {
      const box = context.getBoundingClientRect();
      if (box.bottom <= top && top - box.bottom < 72) {
        top = box.top;
      }
    }
    return App.pastTabs(Math.max(0, Math.round(window.scrollY + top - inset - App.TABS_GAP)));
  }

  /**
   * Finish a scroll that left the step tabs cut by the recorded run's band: when the band's lower
   * edge crosses them, go on down until they are wholly under it. The heading below them stays in
   * the window, and what the scroll brought up at the foot only comes further in. It moves no focus.
   *
   * :return: True when the page scrolled.
   */
  static tuckTabs() {
    const inset = App.stickyInset();
    const tabs = inset > 0 ? document.querySelector("#board-steps") : null;
    if (!tabs || typeof tabs.getBoundingClientRect !== "function" || typeof window.scrollTo !== "function") {
      return false;
    }
    const box = tabs.getBoundingClientRect();
    if (!(box.top < inset && box.bottom > inset)) {
      return false;
    }
    App.trip = null;
    window.scrollTo({top: Math.round(window.scrollY + Math.ceil(box.bottom - inset)), left: 0, behavior: "instant"});
    return true;
  }

  /**
   * Say whether the recorded run's "Next step" is in the bar fixed at the window's foot (a
   * phone; skin.css). The banner at the top then holds no button, so the page's scrolls keep
   * the step tabs in view, not the banner.
   *
   * :return: True on a phone during a recorded run.
   */
  static barAtFoot() {
    if (typeof document === "undefined" || typeof document.querySelector !== "function" || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
      return false;
    }
    try {
      const banner = document.querySelector("#replay");
      const actions = banner && !banner.hidden && typeof banner.querySelector === "function" ? banner.querySelector(".replay-actions") : null;
      const style = actions ? window.getComputedStyle(actions) : null;
      return Boolean(style && style.position === "fixed");
    } catch (error) {
      // A page without the banner's parts (the tests' stand-in page) has no bar.
      return false;
    }
  }

  /**
   * How much of the window's foot the recorded run's bar covers, on a phone while the run goes on.
   *
   * :return: The covered height in pixels, 0 where there is no such bar.
   */
  static footInset() {
    const bar = App.barAtFoot() ? document.querySelector("#replay").querySelector(".replay-actions") : null;
    if (!bar || typeof bar.getClientRects !== "function" || !bar.getClientRects().length) {
      return 0;
    }
    return Math.max(0, Math.ceil(window.innerHeight - bar.getBoundingClientRect().top));
  }

  /**
   * Once under the answers: a card's date is the member's for that package on its own, so a team
   * option can date it later. The card itself says "at the earliest".
   */
  static ON_ITS_OWN = "Each date is for that package alone. In a team it can start later; the Teams step shows the team's dates.";

  /**
   * The street's cast over the board, in the order the first screen draws their houses.
   * Each of these handles has its own drawn house (assets/cast-<handle>.png); any other
   * member of the directory gets a plain sign after them.
   */
  static CAST_HOUSES = ["mina", "tomas", "aiko", "jp"];

  /**
   * Buildings after Tally House that another view adds to the cast, or null: a function
   * that returns {label, entries} or null, each entry {handle, name, house, state, word,
   * here}. The shop view (js/shop-view.js) adds the visitor's lot there while it shows
   * (T28, part A); here marks the building the view is about.
   */
  static castExtra = null;

  /**
   * The word under each name in the cast, by state. A shop is "answered" once its own
   * site's agent answered this run's question (a refusal is an answer too).
   */
  static CAST_WORDS = {
    "answered": "answered",
    "asking": "asking",
    "not-asked": "not asked",
    "no-answer": "no answer",
    "unverified": "not verified",
  };

  /**
   * The name of the one option when the round makes only one team: with nothing to
   * compare, "cheapest" or "fastest" would say nothing.
   */
  static ONLY_TEAM = "The only team";

  /**
   * ONLY_TEAM when teams with the visitor's shop are shown beside it (T28 fix D1): there may
   * be more than one team, so "the only team" says which kind it is the only one of.
   */
  static ONLY_SETTLEABLE = "The only team you can settle";

  /**
   * After a team's labels on Settle and in the "Chosen" announcement, with teams with the
   * visitor's shop on the board (chosenName()): the labels are among these teams only.
   */
  static OF_SETTLEABLE = " of the teams you can settle";

  /**
   * The headings the team options are grouped under when teams with the visitor's shop are
   * shown (T28 fix D1): the teams that can be settled first, then the teams with the shop.
   * Without a team with the shop there are no groups and no headings.
   */
  static TEAM_GROUPS = {
    settle: "Teams you can settle",
    yours: "Teams with your shop",
  };

  /**
   * After a condition that a package's words come out in the member's one language: what to do
   * when that is not the one the visitor needs.
   */
  static OTHER_LANGUAGE = "For another language, say which one in the chat, then ask again.";

  /**
   * After a rule of a member's that the label leaves open and that names no one language for these
   * words: the page cannot say what it means for this work.
   */
  static CHECK_RULE = "Check that this fits your job.";

  /**
   * The word over a package a member takes: "Takes", and never by itself when a rule of theirs
   * decides what the client gets: "Takes, in Japanese", or "Takes, on a condition".
   *
   * :param take: One of MemberRound.answerState()'s takes.
   * :return: The heading.
   */
  static takesText(take) {
    if (!take.condition) {
      return "Takes";
    }
    return take.language ? `Takes, in ${take.language}` : "Takes, on a condition";
  }

  /**
   * After a condition that names a date, on the member's slip in a team. A condition is the
   * member's site's rule when their agent wrote nothing else there, and otherwise the agent's own
   * words, whole, about its quotes, which may be for each package alone or chained one after
   * another; the dates that count are the team's, on the same slip.
   */
  static CONDITIONS_NOTE = "The dates above count.";

  /**
   * What makes a condition one that names a date: a month and a day beside each other, or a date
   * in figures.
   */
  static NAMES_A_DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d|\d(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d{4}-\d{2}-\d{2}|\b(?!24\/7\b)\d{1,2}\/\d{1,2}\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/i;

  /**
   * Under an answer whose member's site could not be read: what it shows is their agent's
   * word alone.
   */
  static NOT_CHECKED = "Not checked: their site could not be read, so no figure or rule here is checked against it.";

  /**
   * The same for a replayed answer whose member's site was read now and differs from the
   * recording: what changed is said under it.
   */
  static NOT_CHECKED_CHANGED = "Not checked: their site has changed since the recording, so no figure or rule here is checked against it.";

  /**
   * The refusal when the assistant records a request in words the visitor did not write.
   */
  static NOT_THEIR_WORDS = "Record the client's request exactly as they wrote it in the chat, trimmed only: this wording is not theirs. Copy their message from its start; you may leave out whole sentences or a closing phrase, but do not reword, add or merge anything.";

  /**
   * How many times the assistant's package list for a page is refused for leaving out
   * design, frontend or copy, for one request, before the board takes it with its note (splitNoteText()).
   */
  static MAX_SPLIT_REFUSALS = 2;

  /**
   * What the assistant is told, after the reason, when its list has two pieces of one kind.
   */
  static ONE_PACKAGE = "Record the whole list again now, with one package of that kind for all of that work: its label names every piece, a legal document first, and its size is for all of them. Then tell the visitor that they are one package, which a member takes or declines whole. Do not ask which piece to keep.";

  /**
   * What the board shows when it took a page's package list without design, frontend or
   * copy: a full board (MAX_PACKAGES), which has no room for the missing kind, at once; any
   * other list after refusing it MAX_SPLIT_REFUSALS times. It names the kinds and what the
   * visitor can do.
   *
   * :param missing: The missing kinds, in PAGE_KINDS order.
   * :param full: True when the board was full.
   * :param unasked: True when the visitor did not ask for the copy it lacks.
   * :return: The note.
   */
  static splitNoteText(missing, full, unasked = false) {
    const names = TeamOptions.listText(missing.map((kind) => (Packages.kind(kind) || {label: kind}).label.toLowerCase()));
    const one = missing.length === 1;
    const them = one ? "it" : "them";
    return full
      ? `A page usually needs ${names} too, but a board holds ${Packages.MAX_PACKAGES} packages${unasked && missing.join() === "copy" ? ", and the work you asked for comes first" : ""}. To include ${them}, change or remove one under Add or change a package.`
      : `A page usually needs ${names} too, and ${one ? "there is none" : "they are not"} on this board. To include ${them}, use Add or change a package.`;
  }

  /**
   * Why a page's copy is on the board when nobody asked for it, said beside work that was asked
   * for and has no package, so it does not read as a stand-in for that work.
   */
  static COPY_NEEDED = "Copywriting is here because a page needs its words. If yours are written, press Edit on it and remove it.";

  /**
   * What the assistant is told when a list over the cap lost its copy, so it does not record
   * the list again: the visitor reads the reason in the summary.
   */
  static COPY_GAVE_WAY = "The board left the copy package out on purpose: the visitor did not ask for it, and the work they asked for fills the board. This list is recorded and final. Do not record it again; the summary tells the visitor why.";

  /**
   * What the Scope step says when the assistant's splitter finished without recording a
   * package list: it asked the visitor something, or the board refused its list.
   */
  static SPLIT_ENDED = "Nothing changed on the board: the guildmaster's answer is in the chat.";

  /**
   * What it says when his turn ended with no answer at all, so nobody is sent to the chat for
   * one (QA 12/24, defects 1 and 6): the reason is said here, since on a phone the chat is
   * below the window.
   *
   * :param ended: How his turn ended: {reason, steps}: "empty" (the model sent back nothing),
   *   "steps" (he used up his steps, with how many), "unsent" (his turn never started),
   *   "refused" (the relay declined; the board's notice says why) or "failed" (anything else).
   * :return: The sentence.
   */
  static noAnswerText(ended) {
    switch (ended.reason) {
      case "empty":
        return "The guildmaster's answer came back empty, so no packages were added. Ask again in the chat.";
      case "broken":
        return "The guildmaster's answer broke off before its end, so no packages were added. Send your message again in the chat.";
      case "steps":
        return `The guildmaster used up his ${Figures.count(ended.steps, "step", "steps")} before he could answer, so no packages were added. Ask again in the chat, or send a shorter request.`;
      case "unsent":
        return "The guildmaster did not start on your request, so no packages were added. Send it to him in the chat.";
      case "refused":
        return "The guildmaster could not answer, so no packages were added. The notice at the top of your board says why.";
      default:
        return "The guildmaster could not answer, so no packages were added. The chat says why.";
    }
  }

  /**
   * The board's steps, in order: each one's id, its name in the step list, and the heading
   * that takes focus when the visitor moves to it. The page shows one step at a time
   * (styles.css reads data-step on #desk).
   */
  static STEPS = [
    {id: "scope", name: "Scope", heading: "#scope-heading"},
    {id: "members", name: "Members", heading: "#members-heading"},
    {id: "teams", name: "Teams", heading: "#teams-heading"},
    {id: "settle", name: "Settle", heading: "#settle-heading"},
    {id: "agreement", name: "Agreement", heading: "#settle-result-title"},
  ];

  /**
   * Why a step cannot be opened yet, by step.
   */
  static STEP_CLOSED = {
    members: "Add work packages and find members for them first.",
    teams: "Team options come from the members' answers: ask members first, and wait for their answers.",
    settle: "Choose a team first.",
    agreement: "Settle the terms first: the agreement is Tally House's answer.",
  };

  /**
   * What the Agreement step is called, by what the arbiter's sheet says, so a sheet with no
   * deal never reads as an agreement. A sheet whose signature failed is not an agreement
   * either.
   */
  static AGREEMENT_NAMES = {
    "deal": "Agreement",
    "no-deal": "No deal",
    "unverified": "Unverified sheet",
    "other-request": "Not this request",
  };

  /**
   * The heading and the line under it for the two steps that share the settle panel.
   */
  static SETTLE_HEADINGS = {
    settle: {
      title: "4. Settle the terms",
      lede: "Code settles the terms, not a model: Tally House applies its published rules.",
    },
    // The sheet's letterhead and title say what this is, so the step has no line under
    // its heading (and the heading is read out, not shown: skin.css).
    agreement: {
      title: "5. Tally House's answer",
      lede: "",
    },
  };

  /**
   * The Scope step's line while the assistant splits the request.
   */
  static SPLITTING = "Splitting your request into work packages…";

  /**
   * How long a request sent to the guildmaster may wait for his turn to start, in
   * milliseconds, before the board stops saying he has it (setReading()).
   */
  static READING_MS = 8000;

  /**
   * Under an answer card whose member's agent gave no answer: how to try again. The Ask
   * button is in the fold under the answers by then (renderAskedLayout()), and asks every
   * ticked member, so it says both.
   */
  /**
   * What stands over and beside answers the board has changed since (changesSinceAsked()).
   */
  static EARLIER = {
    asked: "Who will be asked",
    again: "Ask again",
    answers: "Answers",
    earlier: "Earlier answers",
    status: "They answer what was asked before the board changed.",
    verdict: "Answered the earlier question",
    tab: "Changed since the answers",
    why: "To ask someone else, open “Change who is asked” below the answers.",
  };

  static TRY_AGAIN = "To try again, open “Change who is asked” below the answers. Its Ask button asks every ticked member again.";

  /**
   * The approval's note in a recorded run, in place of the live one in index.html: what the
   * button does. That the answers are a recording is the band's to say.
   */
  static REPLAY_ASK_NOTE = "This sends nothing to their agents. It shows the answer each one gave to this exact sentence, then reads their site now to check it.";

  /**
   * The approval's note in a live run, as index.html has it.
   */
  static ASK_NOTE = "The button is your approval for the members listed here, and only them. Each one's agent runs in this browser, on the same AI model as the assistant, with only the sentence shown; then their site gives their working rules and a quote for each package.";

  /**
   * Why boxes are ticked, while the ticks are the default ones, as index.html has it.
   */
  static ASK_WHY = "Pinned for you: one member per package, a different one where possible, at the lowest total public price.";

  /**
   * What the Ask button does, always in sight beside it, as index.html has it: what goes, to
   * whom, and that nothing has gone yet. In a recorded run nothing goes to an agent.
   */
  static ASK_LINE = "each get one question: can you take this, by this date?";
  static ASK_ONE = "gets one question: can you take this, by this date?";
  static ASK_UNTIL = "Nothing goes to any member's site until you press the button.";
  static REPLAY_ASK_LINE = "This replays the answer each one gave, then reads their sites now to check it. Nothing goes to their agents.";

  /**
   * The line that opens the exact words.
   */
  static ASK_WORDS = {will: "Read what will be sent", was: "Read what was sent"};

  /**
   * Under the answers, as index.html has it.
   */
  static ANSWERS_NOTE = "Prices, hours and dates come from each member's own site. An answer that states a figure its site did not give is rejected.";

  /**
   * T28 part C: the board's words for the visitor's shop (design/t28/README.md, 4.3 to 4.7).
   */
  static YOURS_WORDS = {
    why: "Pinned for you: your shop, and one member per package, a different one where possible, at the lowest total public price.",
    askNote: "Your shop's agent works the same way, from your shop's page in this browser.",
    askAddress: "your shop, in this browser",
    cardLine: "Your shop · only in this browser",
    recorded: "Not in the recording: your shop opened after it was made.",
    ownAi: "Use your own AI",
    ownAiAfter: "to ask it live.",
    answersNote: "Prices, hours and dates come from each member's own site, and your shop's from its page here, read by the same code. An answer whose text states a figure its page did not give is rejected.",
    blocked: "Can't be settled: Tally House reads every member's terms from their own site, and your shop has no site.",
    teams: "Teams with your shop show how it compares. Only teams of members with their own sites can be settled.",
    mark: "Your shop · only in this browser",
    openShopAsk: "Do this work yourself?",
    openShop: "Open a shop",
  };

  /**
   * The board's words for a member the visitor added by their site's address
   * (js/add-member.js). Their card shows their site's address like any member's.
   */
  static ADDED_WORDS = {
    card: "Added by you · kept in this browser",
    recorded: "Not in the recording: added after it was made.",
  };

  /**
   * T28 part C, set by js/front-door.js: whether a shop is open in this browser (asked or
   * not: the no-taker note offers "Open a shop" only without one), "Use your own AI" from
   * the shop's card in a recorded run, and "Edit" on the shop's card.
   */
  static hasShop = () => false;

  /**
   * Small counts in words, for a sentence that starts with a number already.
   */
  static NUMBER_WORDS = ["none", "one", "two", "three", "four"];
  static onOwnAi = null;
  static onEditShop = null;

  /**
   * Find the page's elements and start with an empty board.
   */
  constructor() {
    this.request = "";
    // The deadline as YYYY-MM-DD, or "" for none.
    this.deadline = "";
    // How the deadline follows from the visitor's words (hearDeadline()): the latest reading
    // (DeadlineWords.read()), or null; whether the visitor set the date on the page since,
    // which then stands until they write another; the days they named since that are not said
    // to be the deadline, which the assistant may give as one; and how many of their messages
    // were read.
    this.due = {said: null, byHand: false, days: [], heard: 0};
    // The language the visitor's words name for the copy and the translation, and not for the page.
    this.language = new AskedLanguage();
    // Each package is {kind, size, label, follows}.
    this.packages = [];
    // One entry per package kind that members were found for: {kind}. The members are
    // matched again from the directory each time, so they follow the package's size.
    this.candidates = [];
    // The kind of the package the page's form is editing after its Edit button, or null
    // when the form adds a package.
    this.editingKind = null;
    // The packages the visitor ticked to ask, by member, in the order members were first
    // ticked: each {handle, kinds}. A member is asked only about the kinds ticked for them,
    // in one sentence; a round asks at most MAX_ASK members.
    this.selected = [];
    // The connector that asks members' agents and reads their sites (js/member-calls.js),
    // set by site.js once the assistant has booted; null until then.
    this.calls = null;
    // The latest round of asking members, or null before the first.
    this.round = null;
    this.rounds = 0;
    // Each "Ask" box on a member card, one per member and package: {handle, kind, box,
    // text}, where text is the card's sentence, kept up to date as boxes are ticked.
    this.askBoxes = [];
    // How many times the assistant's package list was refused for leaving out a kind a
    // page needs, for one request: {request, refused}. See recordWorkPackages().
    this.splitCheck = {request: "", refused: 0};
    // The note the board shows when it took such a list after refusing it twice, or null.
    this.splitNote = null;
    // The pieces of one kind in a list the board refused, until a list is taken: {request,
    // kind, labels}, or null. See recordWorkPackages().
    this.repeated = null;
    // The pieces of the request the splitter says it left out, each {words, kind}. What the
    // board shows is worked out from them and the request each time (notOnBoard()).
    this.leftOut = [];
    // Goes up on every change to the board, so a reader can tell the board changed.
    this.version = 0;
    // Page-only modules that show more of the board (js/settle-step.js), called after the
    // round is shown. The board never imports them, so they can hold what it must not.
    this.listeners = [];
    // The step the visitor is on (STEPS). The board shows it while it is open, and the
    // latest open step before it otherwise (currentStep()). Moving between steps changes
    // nothing on the board.
    this.step = "scope";
    // Whether the settle step shows the arbiter's answer as a sheet, which opens the
    // Agreement step, and what the sheet says ("deal", "no-deal", "unverified" or "other-request"). The
    // sheet is the arbiter's public answer; js/settle-step.js says so, and these two are
    // all the board learns from that module.
    this.agreementShown = false;
    this.agreementOutcome = "deal";
    // The assistant's runs of the scoper splitting the request now, by trace span id
    // (site.js follows the trace), and when the first of them started, in milliseconds.
    // Once they have put packages on the board, it waits for nothing: what the model still writes
    // after that is the chat's (packagesCame()).
    this.splitting = new Set();
    this.splitDone = false;
    this.splitSince = null;
    // Whether the guildmaster has the request and no answer yet (setReading()), and what ends
    // that when his turn never starts; and whether a request was ever given to him, after which
    // it is the pinned paper, not the form (renderRequest()).
    this.reading = false;
    this.readingTimer = null;
    this.requestGiven = false;
    // The packages when the latest split started, to tell whether it recorded anything, and
    // the board's version when one ended without recording anything (renderSplit()), or null.
    // Within one turn of his, the packages when the turn started: a second split that records
    // the same list again has not left the board as the visitor knew it.
    this.splitFrom = null;
    this.turnFrom = null;
    this.splitEndedAt = null;
    // What the Scope step says then: his answer is in the chat, or he gave none (endTurn()).
    this.splitEnding = App.SPLIT_ENDED;
    // When the visitor approved the latest round, in milliseconds, for the seconds each
    // waiting answer card shows; null before the first round.
    this.askedAt = null;
    // The seconds on the answer cards that wait, rebuilt with the cards, and the clock
    // that moves them on once a second while anything waits (null when nothing does).
    this.elapsedNodes = [];
    this.clock = null;
    // Whether the visitor opened the folded request to edit it (its Edit button).
    this.editingRequest = false;
    // T28 part C: whether the visitor came by "Put your shop on a job", so the default ticks
    // add their shop (withYours()). On a normal visit the shop is listed but not ticked.
    this.yoursOnJob = false;
    // Whether the Members step is laid out for a round (answers first, who was asked
    // folded after them) or for choosing whom to ask; null before the first render.
    this.askedLayout = null;
    // The cast strip as last drawn, so it is rebuilt only when it changes.
    this.castKey = null;
    // The model the assistant and every member's agent run on, as the runtime reports it
    // (site.js), or null before the assistant has loaded.
    this.modelInUse = null;
    // The recorded run this board replays (js/recorded-run.js), or null for a live board:
    // {recordedOn, model, deadline, deadlineDays, log}, where log lists, oldest first, what
    // was replayed from the recording ({at, what, text}). The board only words its labels
    // for it; the replayed answers come through the connector like any other.
    this.replay = null;
    this.desk = document.querySelector("#desk");
    this.cast = document.querySelector("#cast");
    this.requestPanel = document.querySelector("#request");
    this.requestEdit = document.querySelector("#request-edit");
    this.packageMore = document.querySelector("#package-more");
    this.removePackageButton = document.querySelector("#remove-package");
    this.whoAsked = document.querySelector("#who-asked");
    this.requestField = document.querySelector("#request-text");
    this.deadlineField = document.querySelector("#deadline");
    this.packageForm = document.querySelector("#package-form");
    this.kindField = document.querySelector("#package-kind");
    this.sizeField = document.querySelector("#package-size");
    this.labelField = document.querySelector("#package-label");
    this.followsField = document.querySelector("#package-follows");
    this.packageList = document.querySelector("#package-list");
    // Whose answers have just arrived on their cards (bringAnswer()).
    this.landed = [];
    this.blankSlips = new BlankSlips(document.querySelector("#blank-slips"), this.packageList);
    this.candidateList = document.querySelector("#candidate-list");
    this.findButton = document.querySelector("#find-members");
    this.askList = document.querySelector("#ask-list");
    this.askButton = document.querySelector("#ask-button");
    this.askingAgain = false;
    // The changed board "Ask again" was last brought into the window for (showChange()).
    this.changeShown = null;
    // Keeps the chat's place on a phone, once the page runs (js/chat-place.js).
    this.chatPlace = null;
    this.askDate = new AskDate(this);
    this.answerList = document.querySelector("#answer-list");
    this.teamOptions = document.querySelector("#team-options");
    this.teamChart = document.querySelector("#team-chart");
    this.teamNotes = document.querySelector("#team-notes");
    this.teamsNext = document.querySelector("#teams-next");
    this.teamsNote = document.querySelector("#teams-note");
    this.seeTeamsButton = document.querySelector("#see-teams");
  }

  /**
   * Return the current time, or the fixed test clock when one is set.
   *
   * :return: The current date and time.
   */
  static now() {
    return App.fixedNow === null ? new Date() : new Date(App.fixedNow);
  }

  /**
   * Return the moment the board's dates count from: the recorded run's day while one runs
   * (recordedDay), otherwise now().
   *
   * :return: A date and time.
   */
  static day() {
    return App.recordedDay === null ? App.now() : new Date(App.recordedDay);
  }

  /**
   * Write a date as YYYY-MM-DD, in local time.
   *
   * :param date: The date.
   * :return: The date in ISO form.
   */
  static isoDate(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  /**
   * Write a date with its weekday, such as "Tue, Dec 1, 2026": the one form the page shows
   * dates in (Figures.dayText()), so the assistant, which copies the board's ready-made
   * dates, writes them the same way.
   *
   * :param date: The date.
   * :return: The date as a reader sees it.
   */
  static dayText(date) {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  }

  /**
   * Add or remove one class on an element, through its class attribute text, so the
   * page's own code and the tests' stand-in page do the same.
   *
   * :param node: The element.
   * :param name: The class.
   * :param on: True to add it, false to remove it.
   */
  static setClass(node, name, on) {
    const classes = String(node.className || "").split(/\s+/).filter((entry) => entry && entry !== name);
    if (on) {
      classes.push(name);
    }
    node.className = classes.join(" ");
  }

  /**
   * Read a YYYY-MM-DD date as a local date.
   *
   * :param text: The date text.
   * :return: The date at local midnight, or null when the text is not a real date.
   */
  static parseDate(text) {
    const match = App.ISO_DATE.exec(String(text));
    if (!match) {
      return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return null;
    }
    return date;
  }

  /**
   * Count whole days from one date to another, ignoring the time of day and clock changes.
   *
   * :param from: The first date.
   * :param to: The second date.
   * :return: The number of days, negative when to is earlier.
   */
  static daysBetween(from, to) {
    const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
    const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
    return Math.round((end - start) / 86400000);
  }

  /**
   * Describe today, worked out from the clock each time, since the page may stay open
   * past midnight.
   *
   * :return: The date as YYYY-MM-DD and the same day with its weekday.
   */
  static today() {
    const now = App.day();
    return {
      date: App.isoDate(now),
      day: App.dayText(now),
    };
  }

  /**
   * List the ready-made dates from today: today and one to four weeks on, each as
   * YYYY-MM-DD and with its weekday. Worked out from the clock each time.
   *
   * :return: One {when, date, day} per entry of DATE_CHOICES.
   */
  static dates() {
    const now = App.day();
    const dates = [];
    for (const [when, days] of App.DATE_CHOICES) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
      dates.push({
        when: when,
        date: App.isoDate(date),
        day: App.dayText(date),
      });
    }
    return dates;
  }

  /**
   * Check a deadline as the page and the assistant give it.
   *
   * :param text: YYYY-MM-DD, today or later, or "" for no deadline.
   * :return: {ok: true, deadline} with the trimmed text, or a refusal.
   */
  static checkDeadline(text) {
    const value = String(text).trim();
    if (value === "") {
      return {
        ok: true,
        deadline: "",
      };
    }
    const date = App.parseDate(value);
    if (date === null) {
      return Packages.refusal("Give the deadline as a date, such as 2026-12-15.", "deadline");
    }
    if (App.daysBetween(App.day(), date) < 0) {
      return Packages.refusal(`Pick a deadline from today, ${App.today().day}, onward.`, "deadline");
    }
    return {
      ok: true,
      deadline: value,
    };
  }

  /**
   * Create an element with optional text and class. textContent keeps visitor input as data.
   *
   * :param tag: The tag name.
   * :param text: The text, or undefined for none.
   * :param className: The class, or undefined for none.
   * :return: The new element.
   */
  static element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) {
      node.textContent = text;
    }
    if (className) {
      node.className = className;
    }
    return node;
  }

  /**
   * Create a button with an accessible label.
   *
   * :param text: The visible text.
   * :param label: The aria-label.
   * :param handler: The click handler.
   * :return: The new button.
   */
  static button(text, label, handler) {
    const node = App.element("button", text);
    node.type = "button";
    node.setAttribute("aria-label", label);
    node.addEventListener("click", handler);
    return node;
  }

  /**
   * Create an option for a select.
   *
   * :param value: The option's value.
   * :param text: The option's label.
   * :return: The new option.
   */
  static option(value, text) {
    const node = App.element("option", text);
    node.value = value;
    node.setAttribute("value", value);
    return node;
  }

  /**
   * Connect the fields and buttons, fill the kind and size lists and render the empty board.
   */
  start() {
    this.requestField.addEventListener("change", this.onRequestChange.bind(this));
    this.deadlineField.addEventListener("change", this.onDeadlineChange.bind(this));
    this.packageForm.addEventListener("submit", this.onPackageSubmit.bind(this));
    this.packageForm.addEventListener("input", App.clearFieldMessage);
    this.findButton.addEventListener("click", this.onFindClick.bind(this));
    this.askButton.addEventListener("click", this.onAskClick.bind(this));
    this.requestEdit.addEventListener("click", this.onRequestEditClick.bind(this));
    document.querySelector("#set-date").addEventListener("click", this.onSetDateClick.bind(this));
    this.removePackageButton.addEventListener("click", this.onRemoveEditingClick.bind(this));
    // The step list, and each step's Back and next buttons: they move between steps and
    // change nothing on the board.
    for (const step of App.STEPS) {
      document.querySelector(`#step-${step.id}`).addEventListener("click", this.onStepClick.bind(this, step.id));
    }
    for (const [selector, step] of [["#members-back", "scope"], ["#see-teams", "teams"], ["#teams-back", "members"], ["#teams-forward", "settle"], ["#settle-back", "teams"], ["#agreement-back", "settle"]]) {
      document.querySelector(selector).addEventListener("click", this.onStepClick.bind(this, step));
    }
    document.querySelector("#go-ask-again").addEventListener("click", this.onAskAgainClick.bind(this));
    const kinds = [];
    for (const kind of Packages.KINDS) {
      kinds.push(App.option(kind.id, kind.label));
    }
    this.kindField.replaceChildren(...kinds);
    const sizes = [];
    for (const size of Packages.SIZES) {
      const option = App.option(size.id, size.label);
      if (size.id === App.DEFAULT_SIZE) {
        option.setAttribute("selected", "");
      }
      sizes.push(option);
    }
    this.sizeField.replaceChildren(...sizes);
    this.sizeField.value = App.DEFAULT_SIZE;
    this.render();
    if (ChatPlace.canRun()) {
      this.chatPlace = new ChatPlace({moving: () => App.trip !== null, time: (way) => (App.scrollBehavior() === "instant" ? 0 : App.travelMs(way))});
      this.chatPlace.start();
    }
  }

  /**
   * Describe the deadline with its weekday and the days left from today, worked out from
   * the clock each time.
   *
   * :return: {date, day, daysFromToday}, or null when there is no deadline.
   */
  deadlineState() {
    const date = App.parseDate(this.deadline);
    if (date === null) {
      return null;
    }
    return {
      date: this.deadline,
      day: App.dayText(date),
      daysFromToday: App.daysBetween(App.day(), date),
    };
  }

  /**
   * Find the package of one kind on the board.
   *
   * :param kind: A kind id.
   * :return: The package, or undefined when the board has none of that kind.
   */
  packageOf(kind) {
    return this.packages.find(App.hasKind.bind(null, kind));
  }

  /**
   * Write the request for the board's package of one kind on its own, from the package
   * and the deadline as they are now.
   *
   * :param kind: A kind id.
   * :return: The request, or null when the board has no package of that kind.
   */
  requestTextFor(kind) {
    const item = this.packageOf(kind);
    return item ? RequestText.build(item, this.deadline) : null;
  }

  /**
   * Say whether a member's own site takes a package at its size, by the directory's
   * public data.
   *
   * :param handle: The member's handle.
   * :param item: A package on the board.
   * :return: True when the member search lists them as taking it.
   */
  static takes(handle, item) {
    const found = Directory.findMembers(item.kind, item.size, {yours: true});
    return found.members.some((member) => member.handle === handle && member.takesThisSize);
  }

  /**
   * Say whether a member can be ticked to ask about one package: the package is on the
   * board, members were found for it, and the member's own site takes its size.
   *
   * :param handle: The member's handle.
   * :param kind: The package's kind.
   * :return: True when the box may be ticked.
   */
  canAsk(handle, kind) {
    // The visitor's shop: not while it cannot be asked, and never in a recorded run, which
    // replays only the answers it recorded (README 4.8).
    if (handle === Directory.YOURS && (this.replay || !Directory.yours)) {
      return false;
    }
    // A member added by address: never in a recorded run, which has no answer of theirs.
    if (this.replay && Directory.isAdded(handle)) {
      return false;
    }
    const item = this.packageOf(kind);
    if (!item || !this.candidates.some((group) => group.kind === kind)) {
      return false;
    }
    return App.takes(handle, item);
  }

  /**
   * List the kinds of the board's packages a member can be ticked for, in board order.
   *
   * :param handle: The member's handle.
   * :return: The kinds.
   */
  askableKinds(handle) {
    return this.packages.filter((item) => this.canAsk(handle, item.kind)).map((item) => item.kind);
  }

  /**
   * Find the visitor's ticks for one member.
   *
   * :param handle: The member's handle.
   * :return: The entry {handle, kinds}, or undefined when nothing is ticked for them.
   */
  selectedEntry(handle) {
    return this.selected.find((entry) => entry.handle === handle);
  }

  /**
   * Say whether a member is ticked to ask about one package.
   *
   * :param handle: The member's handle.
   * :param kind: The package's kind.
   * :return: True when that box is ticked.
   */
  isTicked(handle, kind) {
    const entry = this.selectedEntry(handle);
    return Boolean(entry && entry.kinds.includes(kind));
  }

  /**
   * List the board's packages a member would be asked about: the ones ticked for them,
   * and, when given, one more, the package a card or a member search is about. Only
   * packages their own site takes at the board's size count.
   *
   * :param handle: The member's handle.
   * :param extra: A kind to add, or null for the ticked ones only.
   * :return: The packages, in board order.
   */
  packagesToAsk(handle, extra = null) {
    const entry = this.selectedEntry(handle);
    const kinds = entry ? entry.kinds : [];
    return this.packages.filter((item) => (kinds.includes(item.kind) || item.kind === extra) && App.takes(handle, item));
  }

  /**
   * Write the one sentence the desk would send a member: the packages ticked for them,
   * under the protocol's rules (js/request-text.js). With a kind, the sentence is the one
   * they would get if that package were ticked too: what a member card and the member
   * search show.
   *
   * :param handle: The member's handle.
   * :param kind: A package's kind to add to the ticked ones, or null.
   * :return: The sentence, or null when there is no package to ask about.
   */
  sentenceFor(handle, kind = null) {
    const items = this.packagesToAsk(handle, kind);
    return items.length ? RequestText.forPackages(items, this.deadline) : null;
  }

  /**
   * List the members ticked, as the approval shows them: name, Sample mark, site address,
   * the packages ticked for them (and only those) and the exact sentence. The visitor's shop
   * is marked yours.
   *
   * :param options: {assistant}: true to leave the visitor's shop out (getState()).
   * :return: One entry per ticked member.
   */
  toAskState(options = {}) {
    const list = [];
    for (const entry of this.selected) {
      const member = Directory.entry(entry.handle);
      if (!member || (options.assistant && entry.handle === Directory.YOURS)) {
        continue;
      }
      const facts = Directory.publicMember(member);
      const item = {
        handle: entry.handle,
        name: facts.name,
        sample: facts.sample,
        siteAddress: facts.siteAddress,
        packages: this.packagesToAsk(entry.handle).map((each) => each.kind),
        requestText: this.sentenceFor(entry.handle),
      };
      if (facts.yours) {
        item.yours = true;
      }
      if (facts.added) {
        item.added = true;
      }
      list.push(item);
    }
    return list;
  }

  /**
   * The board's scope as text: the packages and the deadline. A round's answers are for
   * the scope it was asked about.
   *
   * :return: The scope, as JSON text.
   */
  scopeText() {
    return JSON.stringify({packages: this.packages, deadline: this.deadline});
  }

  /**
   * Describe the latest round: each answer and its check, and the team options, and
   * whether the board still has the scope the members were asked about.
   *
   * :param options: {assistant}: true to leave the visitor's shop out (getState()).
   * :return: The round as plain data, or null before the first round.
   */
  roundState(options = {}) {
    if (this.round === null) {
      return null;
    }
    return {
      ...this.round.state(options),
      upToDate: this.round.scope === this.scopeText(),
    };
  }

  /**
   * What changed on the board since the latest round's members were asked. Their answers are for
   * the board they were asked about: "Menu and opening hours copy" is not "Menu and opening hours
   * copy in English", and nobody took that one.
   *
   * :return: {kinds, text}: the kinds whose question is another one now (their size, label or
   *   deadline; not which package they come after, which no member is asked), and what changed,
   *   in words; or null when the answers are for the board as it is, or there is no round.
   */
  changesSinceAsked() {
    if (this.round === null || !this.round.scope || this.round.scope === this.scopeText()) {
      return null;
    }
    const asked = JSON.parse(this.round.scope);
    const said = [];
    const kinds = [];
    const redated = asked.deadline !== this.deadline;
    for (const was of asked.packages) {
      if (!this.packageOf(was.kind)) {
        said.push(`“${was.label}” is off the board.`);
      }
    }
    for (const item of this.packages) {
      const was = asked.packages.find((each) => each.kind === item.kind);
      const resized = Boolean(was) && was.size !== item.size;
      const renamed = Boolean(was) && was.label !== item.label;
      if (!was || resized || renamed || redated) {
        kinds.push(item.kind);
      }
      const size = resized ? `a ${Packages.size(item.size).label.toLowerCase()} package` : "";
      if (!was) {
        said.push(`“${item.label}” is new.`);
      } else if (renamed) {
        said.push(`“${was.label}” is now “${item.label}”${size && `, ${size}`}.`);
      } else if (resized) {
        said.push(`“${item.label}” is now ${size}.`);
      } else if (was.follows !== item.follows && item.follows !== null) {
        said.push(`“${item.label}” now starts after “${this.packageOf(item.follows).label}”.`);
      } else if (was.follows !== item.follows && this.packageOf(was.follows)) {
        said.push(`“${item.label}” no longer waits for “${this.packageOf(was.follows).label}”.`);
      }
    }
    if (redated) {
      const date = this.deadlineState();
      said.push(date === null ? "The deadline is off the board." : `The deadline is now ${date.day}.`);
    }
    return {
      kinds: kinds,
      text: said.join(" ") || "The packages stand in another order.",
    };
  }

  /**
   * What the Ask button does about what changed since the answers: what "Ask again" says after
   * the change itself. The button asks about each changed package that has a tick; one with none
   * is named, with the reason, so the panel never speaks of a package the button leaves out.
   *
   * :param changes: What changesSinceAsked() found.
   * :return: One or more sentences.
   */
  askAgainWords(changes) {
    if (this.round.status !== "done") {
      return "The members are still answering the earlier question; you can ask again when they are done.";
    }
    const items = changes.kinds.map((kind) => this.packageOf(kind));
    if (!items.length) {
      const gone = JSON.parse(this.round.scope).packages.filter((was) => !this.packageOf(was.kind)).length;
      return gone === 0 ? "Ask again for teams with that order." : `Ask again for teams without ${gone === 1 ? "it" : "them"}.`;
    }
    const left = items.filter((item) => !this.selected.some((entry) => entry.kinds.includes(item.kind)));
    const names = (list) => TeamOptions.listText(list.map((item) => `“${item.label}”`));
    const it = (list) => (list.length === 1 ? "it" : "them");
    const unticked = left.filter((item) => this.hasAskable(item));
    const untaken = left.filter((item) => !this.hasAskable(item));
    const said = [];
    if (left.length < items.length) {
      said.push("The members have not been asked about that.");
    }
    if (unticked.length) {
      said.push(`Nobody is ticked for ${names(unticked)}, so nobody is asked about ${it(unticked)}: tick a member under “Change who is asked”.`);
    }
    if (untaken.length) {
      said.push(`No member here takes ${names(untaken)}, so nobody is asked about ${it(untaken)}.`);
    }
    return said.join(" ");
  }

  /**
   * List the packages for a reader, each with Guild Street's typical range of hours for
   * its kind and size: a reference, never a quote.
   *
   * :return: Copies of the packages, each {kind, size, label, follows, typicalHours}.
   */
  packagesState() {
    const packages = [];
    for (const item of this.packages) {
      packages.push({
        ...item,
        typicalHours: Packages.typicalHours(item.kind, item.size),
      });
    }
    return packages;
  }

  /**
   * List the members found so far, by package, matched again for the package's kind and
   * size as they are now, each with the request the desk would send them now.
   *
   * :param withYours: True to list the visitor's shop too: only the board's own cards do.
   * :param withAdded: False to leave out the members the visitor added by address: only the
   *   default ticks do (defaultTicksNow()).
   * :return: One {kind, label, size, members} per package, as plain JSON.
   */
  candidatesState(withYours = false, withAdded = true) {
    const groups = [];
    for (const group of this.candidates) {
      const item = this.packageOf(group.kind);
      groups.push({
        kind: group.kind,
        label: item.label,
        size: item.size,
        members: this.findMembers(group.kind, withYours, withAdded).members,
      });
    }
    return groups;
  }

  /**
   * Read the board for the assistant: today's date, the ready-made dates, the request and
   * deadline with how it was read, the packages with their typical ranges, the work asked
   * for that has none and why, all of that in one sentence (summary()), the members found so far with the
   * sentence to send each, the members ticked to ask, the latest round's answers, checks
   * and team options, the package kinds and sizes, and the version. It never includes the
   * private budget cap, which this module cannot reach.
   *
   * :return: The state as plain JSON, with copies rather than live objects.
   */
  getState() {
    return {
      today: App.today(),
      dates: App.dates(),
      request: this.request,
      deadline: this.deadlineState(),
      deadlineNote: this.deadlineNote(),
      packages: this.packagesState(),
      notOnBoard: this.notOnBoard().map((entry) => ({words: entry.part ? AskedWork.title(entry) : entry.words, reason: AskedWork.reason(entry, this.packages)})),
      summary: this.summary(),
      candidates: this.candidatesState(),
      toAsk: this.toAskState({assistant: true}),
      round: this.roundState({assistant: true}),
      packagesNote: this.splitNote,
      packageKinds: Packages.kinds(),
      packageSizes: Packages.sizes(),
      version: this.version,
    };
  }

  /**
   * Set the request text the client typed in the page's field.
   *
   * :param text: The request, up to MAX_REQUEST characters after trimming.
   * :return: {ok: true, request, version}, or a refusal.
   */
  setRequest(text) {
    const request = String(text).trim();
    if (request.length > App.MAX_REQUEST) {
      return Packages.refusal(`Keep the request to ${App.MAX_REQUEST} characters.`, "request");
    }
    if (request !== this.request) {
      this.request = request;
      this.version += 1;
      this.renderRequest();
    }
    this.showMessage("#request-message", "");
    return {
      ok: true,
      request: this.request,
      version: this.version,
    };
  }

  /**
   * Set the deadline from the page's field, or clear it.
   *
   * :param text: The date as YYYY-MM-DD, today or later, or "" for no deadline.
   * :return: {ok: true, deadline, version}, or a refusal.
   */
  setDeadline(text) {
    const checked = App.checkDeadline(text);
    if (!checked.ok) {
      return checked;
    }
    const changed = checked.deadline !== this.deadline;
    this.deadline = checked.deadline;
    this.due = {...this.due, byHand: true, days: []};
    // The date is picked in the middle of the Members step, so the page must not move under it.
    App.holdPage(() => {
      if (changed) {
        this.version += 1;
        // The sentences on the member cards and the approval name the deadline, and a round's
        // team options are for the deadline its members were asked about.
        this.renderCandidates();
        this.renderAsk();
        this.renderRound();
        this.renderRequest();
      }
      this.renderDeadlineWords();
    });
    this.deadlineField.setCustomValidity("");
    this.showMessage("#request-message", "");
    return {
      ok: true,
      deadline: this.deadlineState(),
      version: this.version,
    };
  }

  /**
   * Work out the deadline from what the visitor wrote in the chat since the board last
   * looked: code turns their words into a day (DeadlineWords.read()), never the assistant.
   * The latest words that say when win, over a date set on the page earlier too, unless they
   * are the same words again (a request sent once more, js/kept-request.js). Words that name
   * no single day leave the board's date as it is, and the board asks (renderDeadlineWords()).
   * A recorded run's deadline is the recording's, so nothing is read there.
   *
   * :return: {deadline, due}: the deadline and this.due as they should be now. Nothing is
   *   changed here.
   */
  readDeadline() {
    const next = {deadline: this.deadline, due: {...this.due, heard: VisitorWords.count}};
    if (this.replay) {
      return next;
    }
    for (const text of VisitorWords.since(this.due.heard)) {
      App.readInto(next, text);
    }
    return next;
  }

  /**
   * Read one text of the visitor's into a deadline (readDeadline()).
   *
   * :param next: {deadline, due}, changed here.
   * :param text: The text.
   */
  static readInto(next, text) {
    const due = next.due;
    const said = DeadlineWords.read(text, App.day());
    if (said === null || (due.byHand && due.said !== null && due.said.words === said.words)) {
      return;
    }
    if (said.date !== null) {
      next.deadline = said.date;
      next.due = {...due, said: said, byHand: false, days: []};
      return;
    }
    const known = next.deadline !== "" || (due.said !== null && !due.said.weak && !due.byHand);
    next.due = {
      ...due,
      said: said.weak && known ? due.said : said,
      byHand: said.weak && known ? due.byHand : false,
      days: [...due.days, ...DeadlineWords.days(text, App.day())],
    };
  }

  /**
   * Put the deadline the visitor's words give on the board, when it is not there yet: after
   * the assistant recorded packages or ended its turn without recording the request.
   */
  hearDeadline() {
    this.hearLanguage();
    const next = this.readDeadline();
    const changed = next.deadline !== this.deadline;
    const said = next.due.said !== this.due.said;
    if (changed) {
      this.recordRequest({deadline: next.deadline});
    }
    this.due = next.due;
    if (changed || said) {
      this.version += changed ? 0 : 1;
      App.holdPage(() => this.renderDeadlineWords());
    }
  }

  /**
   * Put the language the visitor's words name on the copy and translation packages that are
   * on the board (js/asked-language.js). A recorded run's packages are the recording's.
   *
   * :param edited: True when the visitor changed the request on the page.
   */
  hearLanguage(edited = false) {
    if (this.replay) {
      return;
    }
    if (edited) {
      this.language.edited(this.request, this.languageAsked());
    } else {
      this.language.hear(this.request, this.languageAsked());
    }
    const list = this.language.carry(this.packages, true);
    if (list.some((item, at) => item !== this.packages[at])) {
      const note = this.splitNote;
      this.setWorkPackages(list);
      this.noted({ok: true}, [note || ""]);
    }
  }

  /**
   * The packages whose card asks the visitor for a language now: a member of the round took them
   * in the one language they write, which the question did not name (MemberRound.wordsIn()). What
   * the visitor writes from here on answers that (AskedLanguage.reply()).
   *
   * :return: {kind: {label, language, others}}, for packages still on the board.
   */
  languageAsked() {
    const asked = {};
    for (const member of this.round ? this.round.members : []) {
      for (const [kind, words] of member.wordsIn || []) {
        const item = this.packages.find((entry) => entry.kind === kind);
        if (item && words.language) {
          asked[kind] = {label: item.label, language: words.language, others: this.packages.filter((entry) => entry !== item).map((entry) => entry.label)};
        }
      }
    }
    return asked;
  }

  /**
   * Take the date the assistant gave with the visitor's request, when the visitor's own
   * messages name that day: one they wrote without saying it is the deadline ("we open on
   * March 3"), or one of two. Any other date is the assistant's own working, or its guess at
   * "before Christmas", and is not used: the board asks instead.
   *
   * :param next: From readDeadline(), changed here.
   * :param given: The date the assistant gave, or "" to clear the board's.
   * :return: What the assistant is told when its date was not used, or "".
   */
  static takeGiven(next, given) {
    if (given === next.deadline) {
      return "";
    }
    if (given === "") {
      return "The deadline stays: the visitor did not take it back.";
    }
    const named = next.due.days.findLast((day) => day.date === given);
    if (named) {
      next.deadline = given;
      next.due = {...next.due, said: named, byHand: false, days: []};
      return "";
    }
    if (next.deadline === "" && next.due.said === null) {
      next.due = {...next.due, said: {words: "", date: null, why: "unread"}};
    }
    return `The board did not take ${given}: the visitor's own words do not give that day.`;
  }

  /**
   * What the board says for the assistant about how the deadline was read, or null.
   *
   * :return: One or two sentences.
   */
  deadlineNote() {
    const said = this.due.byHand || this.replay ? null : this.due.said;
    if (said === null) {
      return null;
    }
    if (said.date) {
      return `The site read “${said.words}” as ${Figures.dayText(said.date)}. Say that date.`;
    }
    if (said.none) {
      return null;
    }
    const why = said.why === "unread" ? "" : `${App.unreadText(said)} `;
    const first = this.packages.length ? "" : "Have the request split into packages first: that needs no date. ";
    return `${why}${first}Ask the visitor for the exact date, such as “January 28”; the board asks too.`;
  }

  /**
   * What the board says when the visitor's words about a deadline name no single day.
   *
   * :param said: From DeadlineWords.read(): {words, why}.
   * :return: One short sentence.
   */
  static unreadText(said) {
    const words = `“${said.words}”`;
    switch (said.why) {
      case "passed":
        return `${words} has passed.`;
      case "two-ways":
        return `${words} can be read as two dates.`;
      case "several":
        return "Your words give more than one date.";
      case "weekday":
        return `In ${words}, the weekday and the date do not match.`;
      case "bare":
        return `Is ${words} the deadline?`;
      case "unread":
        return "If you gave a date, set it here.";
      default:
        return `${words} is not one exact date.`;
    }
  }

  /**
   * Record the client's request and deadline from the chat, and show them in the page's
   * fields, where the visitor can change them. Each is optional; one must be given. The
   * whole input is checked before anything changes.
   *
   * :param args: {request, deadline}: the request in the client's words, and the deadline
   *   as YYYY-MM-DD, today or later, or "" to clear it. Leaving one out keeps the board's.
   * :return: {ok: true, request, deadline, version}, or a refusal that changes nothing.
   */
  recordRequest(args) {
    const hasRequest = args.request !== undefined;
    const hasDeadline = args.deadline !== undefined;
    if (!hasRequest && !hasDeadline) {
      return Packages.refusal("Give the request, the deadline or both.", "request");
    }
    let request = this.request;
    if (hasRequest) {
      request = String(args.request).trim();
      if (!request) {
        return Packages.refusal("Give the client's request in their own words.", "request");
      }
      if (request.length > App.MAX_REQUEST) {
        return Packages.refusal(`Keep the request to ${App.MAX_REQUEST} characters.`, "request");
      }
    }
    let deadline = this.deadline;
    if (hasDeadline) {
      const checked = App.checkDeadline(args.deadline);
      if (!checked.ok) {
        return checked;
      }
      deadline = checked.deadline;
    }
    const changed = request !== this.request || deadline !== this.deadline;
    this.request = request;
    this.deadline = deadline;
    this.requestField.value = request;
    this.deadlineField.value = this.shownDeadline();
    this.deadlineField.setCustomValidity("");
    this.showMessage("#request-message", "");
    if (changed) {
      this.version += 1;
      this.render();
      this.announce("The request and deadline are on the board.");
    }
    return {
      ok: true,
      request: this.request,
      deadline: this.deadlineState(),
      version: this.version,
    };
  }

  /**
   * Record the client's request from the chat (website_set_request): as recordRequest(),
   * but the request must be the visitor's own words, trimmed only (VisitorWords.words()):
   * each sentence the start of one of theirs, up to its end or a phrase's. The board keeps
   * the visitor's own text it matched, in their case and punctuation, not the assistant's
   * copy. A request the assistant reworded is refused, and nothing changes.
   *
   * :param args: {request, deadline}, as recordRequest() takes them.
   * The deadline is read out of the visitor's messages by code (readDeadline()), whatever
   * date the assistant gives, which counts only when they named that day (takeGiven()). With
   * no message kept, there is nothing to read, and the date given is checked as before.
   *
   * :return: The result of recordRequest(), with note when the assistant has something to say
   *   or ask about the deadline; or a refusal.
   */
  recordVisitorRequest(args) {
    const record = {...args};
    if (args.request !== undefined) {
      record.request = VisitorWords.words(String(args.request));
      if (record.request === null) {
        return Packages.refusal(App.NOT_THEIR_WORDS, "request");
      }
    }
    if (this.replay || !VisitorWords.messages.length) {
      return this.recordRequest(record);
    }
    const next = this.readDeadline();
    let told = "";
    if (args.deadline !== undefined) {
      const checked = App.checkDeadline(args.deadline);
      const read = next.due.said !== null && next.due.said.date !== null && !next.due.byHand;
      if (!checked.ok && !read) {
        return checked;
      }
      told = checked.ok ? App.takeGiven(next, checked.deadline) : "";
    }
    // Only a new date is checked again: one on the board since yesterday may have passed.
    delete record.deadline;
    if (next.deadline !== this.deadline || args.request === undefined) {
      record.deadline = next.deadline;
    }
    const result = this.recordRequest(record);
    if (!result.ok) {
      return result;
    }
    this.due = next.due;
    this.renderDeadlineWords();
    const before = this.packages;
    this.hearLanguage();
    result.version = this.version;
    const note = [told, this.deadlineNote() || ""].filter(Boolean).join(" ");
    const renamed = App.renamedWords(before, this.packages);
    return {...result, ...(note ? {note: note} : {}), ...(renamed ? {renamed: renamed} : {})};
  }

  /**
   * Record the assistant's package list (website_set_work_packages): as setWorkPackages(),
   * but for a page or site to build, a list without design, frontend or copy is refused
   * unless the visitor said that part is done, in the request or in any chat message
   * (Packages.missingPageKinds()). The request read is the board's, or the visitor's latest
   * message when the board has none. A full board (MAX_PACKAGES) has no room for the missing
   * kind, so it is taken at once; any other list after MAX_SPLIT_REFUSALS refusals for the
   * same request. The board then keeps its note (splitNoteText()) until its packages change
   * again, so a model that keeps leaving a kind out is never stuck, and the visitor is never
   * asked the same thing twice.
   *
   * A list with two pieces of one kind is refused, with what to do instead: one package for
   * both. The board remembers the pieces, and once a list for the same request is taken, its
   * note says that they are one package, or which piece the label does not name, so none is
   * dropped without a word (QA 12/24).
   *
   * A list that passes the check is put in Guild Street's fixed order (canonicalOrder()),
   * not the model's, so the team names and the agreement's rows read the same on every run.
   *
   * What the visitor asked for comes before a page's words they did not ask for
   * (AskedWork.copyUnasked()), but only where there is no room for both: a list over the cap
   * loses its copy, with the reason in the summary, and a full list with that copy and without
   * a piece they asked for is refused back to the assistant to swap the two. With room, the page
   * keeps its copy, whatever else no member here offers: taking it off then would help nothing,
   * and a model that is told a page needs copy records it again and again and calls the board
   * broken. Beside work that has no package, the board says why the copy is there.
   *
   * A piece of a kind the board has room for, or whose place a package nobody here takes has, is
   * refused back too, within the same count of refusals, and so is a list with parts of a page the
   * visitor did not ask for (widerRefusal()). A piece no member here offers stays off, and the
   * board says so itself (notOnBoard()).
   *
   * :param list: Up to four packages, each {kind, size, label, follows}.
   * :param leftOut: The pieces the assistant says have no package, each {words, kind}.
   * :return: The result of setWorkPackages(), with note when the list was taken with the
   *   note, and summary, the board in one sentence for the assistant to pass on; or a
   *   refusal that changes nothing.
   */
  recordWorkPackages(list, leftOut = []) {
    this.hearDeadline();
    const request = this.request || VisitorWords.messages.at(-1) || "";
    const unasked = !this.replay && Array.isArray(list) && AskedWork.copyUnasked(list, [request, ...VisitorWords.messages, ...VisitorWords.agreed]);
    const gave = unasked && list.length > Packages.MAX_PACKAGES;
    if (gave) {
      list = list.filter((item) => item.kind !== "copy");
    }
    const checked = Packages.check(list);
    if (!checked.ok) {
      const repeated = Array.isArray(list) ? Packages.repeatedKind(list) : null;
      if (repeated === null) {
        return checked;
      }
      this.repeated = {request: request, ...repeated};
      return {...checked, reason: `${checked.reason} ${App.ONE_PACKAGE}`};
    }
    list = App.canonicalOrder(list);
    if (this.splitCheck.request !== request) {
      this.splitCheck = {request: request, refused: 0};
    }
    // A full board has no room for a missing kind: refusing it only starts a loop of the
    // same question. It is taken at once, with a note that says so.
    const full = checked.packages.length >= Packages.MAX_PACKAGES;
    const pieces = this.replay || !checked.packages.length ? [] : App.marked(AskedWork.left(request, VisitorWords.messages, checked.packages, leftOut, App.offeredWork()));
    // The visitor's chat messages count too: "the copy is done" answers the question for good.
    const found = AskedWork.missingPageKinds(request, checked.packages, VisitorWords.messages);
    // The parts of the page that need a place: its words may give way, its design and build not.
    const lacks = found !== null && full && !this.replay ? found.missing.filter((kind) => kind !== "copy") : [];
    const refusal = (this.replay ? null : App.widerRefusal(checked.packages, AskedWork.onlyParts(request, VisitorWords.messages, VisitorWords.agreed)))
      || App.pieceRefusal(checked.packages, pieces, full ? {page: found && found.page, lacks: lacks, copy: unasked && !gave} : null)
      || (found !== null && !full ? Packages.missingPageRefusal(found) : null);
    if (refusal !== null && this.splitCheck.refused < App.MAX_SPLIT_REFUSALS) {
      this.splitCheck.refused += 1;
      return refusal;
    }
    if (refusal === null) {
      this.splitCheck = {request: request, refused: 0};
    }
    this.leftOut = this.replay || !Array.isArray(leftOut) ? [] : [
      ...leftOut.map(({words, kind}) => ({words: words, kind: kind})),
      ...lacks.map((kind) => ({words: found.page, kind: kind, part: true})),
    ];
    // A part of the page named among the work with no package needs no second line in the tip.
    const tip = found === null ? [] : found.missing.filter((kind) => !lacks.includes(kind));
    const recorded = this.setWorkPackages(this.replay ? list : this.language.take(list));
    const renamed = recorded.ok ? App.renamedWords(list, recorded.packages) : "";
    this.packagesCame();
    const result = this.noted(recorded, [
      tip.length ? App.splitNoteText(tip, full, unasked) : "",
      this.repeatedNote(request),
      unasked && !gave && pieces.length ? App.COPY_NEEDED : "",
    ]);
    if (!result.ok || this.replay) {
      return result;
    }
    // The new names come last, so they are the last thing the assistant reads before it answers.
    return {...result, summary: this.summary(), ...(gave ? {final: App.COPY_GAVE_WAY} : {}), ...(renamed ? {renamed: renamed} : {})};
  }

  /**
   * What the assistant is told when the board holds a package under another name than the one
   * the assistant knows it by (AskedLanguage.take() and carry() move the words' language): which
   * packages, by the names they have now. The older names are not repeated, so they are not passed on.
   *
   * :param before: The packages under the names the assistant knows, each {kind, label}.
   * :param after: The board's packages.
   * :return: The sentences, or "" when every name is as it was.
   */
  static renamedWords(before, after) {
    const changed = after.filter((item) => before.some((old) => old.kind === item.kind && String(old.label).trim() !== item.label));
    if (!changed.length) {
      return "";
    }
    const one = changed.length === 1;
    const said = TeamOptions.listText(changed.map((item) => `the ${Packages.kind(item.kind).label.toLowerCase()} package is “${item.label}”`));
    return `The board worded ${one ? "one name" : "some names"} its own way: ${said}. Use the board's ${one ? "name" : "names"}, not the earlier ${one ? "one" : "ones"}.`;
  }

  /**
   * The refusal for a list with parts of a page the visitor did not ask for: "I need a landing
   * page design" asks for a design (AskedWork.onlyParts()).
   *
   * :param packages: The checked list.
   * :param only: From onlyParts(), or null.
   * :return: The refusal, or null.
   */
  static widerRefusal(packages, only) {
    const extra = only === null ? [] : packages.map((item) => item.kind).filter((kind) => Packages.PAGE_KINDS.includes(kind) && !only.kinds.includes(kind));
    if (!extra.length) {
      return null;
    }
    return Packages.refusal(`The visitor asked for ${only.words.map((words) => `“${words}”`).join(" and ")} and no more. Record the list again without the ${extra.join(" and ")} package${extra.length === 1 ? "" : "s"}; they can add more on the page.`, "packages");
  }

  /**
   * The refusal for a list that leaves out work a member here takes while there is a place for
   * it, or that puts work no member here offers under another kind. On a full board the place is
   * that of a package nobody here takes, such as a drawing, or of a copy nobody asked for. Work
   * of a kind no member takes is never asked back: the board names it, with the reason.
   *
   * :param packages: The checked list.
   * :param pieces: From marked().
   * :param full: Null while the board has room, else {page, lacks, copy}: the words for the page
   *   asked for, the parts of it the list lacks, and whether its copy may give way.
   * :return: The refusal, or null.
   */
  static pieceRefusal(packages, pieces, full) {
    const wrong = AskedWork.misplaced(packages, pieces);
    if (wrong !== null) {
      return Packages.refusal(`No member here offers “${wrong.words}”, so it is not ${Packages.kind(wrong.item.kind).label} work. Take it out of “${wrong.item.label}” and record the whole list again; the board tells the visitor.`, "packages");
    }
    const missing = [
      ...(full ? full.lacks.map((kind) => ({words: full.page, kind: kind, part: true})) : []),
      ...pieces.filter((entry) => entry.kind !== AskedWork.OTHER && !entry.untaken && !AskedWork.has(packages, entry.kind)),
    ];
    if (!missing.length) {
      return null;
    }
    if (full) {
      const taken = App.taken();
      const idle = packages.find((item) => !taken.has(item.kind));
      if (!idle && !full.copy) {
        return null;
      }
      const why = idle
        ? `in place of “${idle.label}”: no member here takes ${Packages.kind(idle.kind).label.toLowerCase()} work, so that goes in leftOut`
        : "in place of the copy package, which they did not ask for";
      return Packages.refusal(`The visitor asked for ${AskedWork.title(missing[0])} (${missing[0].kind}), and a board holds ${Packages.MAX_PACKAGES} packages. Record the whole list again with that package ${why}.`, "packages");
    }
    const each = missing.map((entry) => `“${entry.words}” (${entry.kind})`).join(" and ");
    return Packages.refusal(`The visitor asked for ${each}, and the board has room. Add ${missing.length === 1 ? "that package" : "those packages"} and record the whole list again.`, "packages");
  }

  /**
   * The members' own words for the work they do, from their public profiles.
   *
   * :return: The texts.
   */
  static offeredWork() {
    return [...Directory.MEMBERS, ...Directory.added].flatMap((member) => [...member.roles, ...member.skills]);
  }

  /**
   * The kinds of work someone here takes: a member, one the visitor added, or their own shop.
   *
   * :return: The kinds' ids, as a Set.
   */
  static taken() {
    return new Set([...Directory.MEMBERS, ...Directory.added, ...(Directory.yours ? [Directory.yours] : [])].flatMap((member) => member.kinds));
  }

  /**
   * Mark the pieces of a kind nobody here takes, such as a drawing.
   *
   * :param pieces: From AskedWork.left().
   * :return: The pieces, those with untaken true.
   */
  static marked(pieces) {
    const taken = App.taken();
    return pieces.map((entry) => (entry.outside || entry.kind === AskedWork.OTHER || taken.has(entry.kind) ? entry : {...entry, untaken: true}));
  }

  /**
   * The work the request asks for that has no package on the board now (AskedWork.left()):
   * worked out each time, so it follows the packages and the request as they change. With no
   * package on the board yet, only what no member here offers: the rest is still to be split.
   * None in a recorded run, whose request and packages are the recording's.
   *
   * :return: One {words, kind, outside} per piece.
   */
  notOnBoard() {
    if (this.replay || !this.request) {
      return [];
    }
    const left = App.marked(AskedWork.left(this.request, VisitorWords.messages, this.packages, this.leftOut, App.offeredWork()));
    return this.packages.length ? left : left.filter((entry) => entry.outside);
  }

  /**
   * The board in one line, for the assistant to pass on: the packages counted and named, the
   * work that has none and why, the board's own note on the split, and the deadline. Code counts, so a reply that gives it cannot
   * say "three packages, that makes four", as one did.
   *
   * :return: The line, or null with no packages.
   */
  summary() {
    if (!this.packages.length) {
      return null;
    }
    const parts = [`${Figures.count(this.packages.length, "package", "packages")} on the board: ${this.packages.map((item) => item.label).join(", ")}.`];
    for (const entry of this.notOnBoard()) {
      parts.push(`Not on the board: ${AskedWork.title(entry)}. ${AskedWork.reason(entry, this.packages)}`);
    }
    if (this.splitNote !== null) {
      parts.push(this.splitNote);
    }
    const due = this.shownDeadline();
    parts.push(due ? `Deadline: ${Figures.dayText(due)}.` : "No deadline yet: pick a date before you ask members.");
    return parts.join(" ");
  }

  /**
   * Put notes on the board beside packages just recorded, and in the result the assistant gets.
   *
   * :param result: The result of setWorkPackages().
   * :param notes: The sentences; "" for none.
   * :return: The result, with note when there is one.
   */
  noted(result, notes) {
    const note = notes.filter(Boolean).join(" ");
    if (result.ok && note) {
      this.splitNote = note;
      this.renderPackages();
      result.note = note;
    }
    return result;
  }

  /**
   * The note for a request whose first list had several pieces of one kind, once the board has
   * a list for it: they are one package, or the package's label leaves a piece out.
   *
   * :param request: The request the list is for.
   * :return: The note, or "" when no list for this request had two of a kind.
   */
  repeatedNote(request) {
    const repeated = this.repeated;
    this.repeated = null;
    if (!repeated || repeated.request !== request) {
      return "";
    }
    const kind = repeated.kind;
    const labels = [...new Set(repeated.labels)];
    if (labels.length < 2) {
      return "";
    }
    const item = this.packageOf(kind.id);
    const left = labels.filter((label, index) => !item || !Packages.namesPiece(item.label, label, labels.filter((other, at) => at !== index)));
    const quoted = (list) => TeamOptions.listText(list.map((label) => `“${label}”`));
    return left.length
      ? `${quoted(left)} ${left.length === 1 ? "is" : "are"} not on the board: a board holds one ${kind.label} package. ${item ? `To ask for ${left.length === 1 ? "it" : "them"} too, press Edit on that package and name ${left.length === 1 ? "it" : "them"} in the label.` : `Add ${left.length === 1 ? "it" : "them"} under Add or change a package if you need ${left.length === 1 ? "it" : "them"}.`}`
      : `${quoted(labels)} are one ${kind.label} package here: a board holds one of each kind. A member takes it or declines it whole.`;
  }

  /**
   * Put a package list in Guild Street's fixed order, so the board, each team's names and the
   * agreement's rows come in the same order whatever order the splitter gave (QA M20, run 4:
   * "Aiko + Mina + Tomás"): the shared table's kind order (design, logo, frontend, backend,
   * copy, translation, illustration), except that a package comes after the one it follows.
   * It depends only on the packages, never on the order they came in. An item of no known
   * kind keeps its place after the known ones. Nothing in an item changes.
   *
   * :param list: The packages, each {kind, follows, ...}, or anything else, returned as is.
   * :return: A new list in that order.
   */
  static canonicalOrder(list) {
    if (!Array.isArray(list)) {
      return list;
    }
    const ids = Packages.KINDS.map((kind) => kind.id);
    const rank = (item) => {
      const at = item && typeof item === "object" ? ids.indexOf(item.kind) : -1;
      return at === -1 ? ids.length : at;
    };
    const waiting = [...list].sort((left, right) => rank(left) - rank(right));
    const kinds = new Set(waiting.map((item) => (item && typeof item === "object" ? item.kind : undefined)));
    const placed = new Set();
    const ordered = [];
    while (waiting.length) {
      // The first package, in kind order, that follows nothing still to come.
      let at = waiting.findIndex((item) => !item || typeof item !== "object" || !item.follows || !kinds.has(item.follows) || placed.has(item.follows));
      if (at === -1) {
        at = 0;   // a loop, which the check refuses before this runs
      }
      const [item] = waiting.splice(at, 1);
      ordered.push(item);
      placed.add(item && typeof item === "object" ? item.kind : undefined);
    }
    return ordered;
  }

  /**
   * Replace the board's work packages with a new list, checked as a whole first. Members
   * found for a kind that is no longer on the board are dropped; the others stay. The
   * page's own form and Remove buttons use this too, so it never asks for a page's kinds.
   * Once members have answered, a package that is new, or whose ticks the change took away, gets
   * its members and a tick of its own (tickChanged()), as "Ask again" says it will be asked about.
   *
   * :param list: Up to four packages, each {kind, size, label, follows}.
   * :return: {ok: true, packages, version}, or a refusal that changes nothing.
   */
  setWorkPackages(list) {
    const checked = Packages.check(list);
    if (!checked.ok) {
      return checked;
    }
    // What the visitor left unticked, though someone here takes it, is theirs to leave.
    const left = this.packages.filter((item) => this.hasAskable(item) && !this.selected.some((entry) => entry.kinds.includes(item.kind))).map((item) => item.kind);
    this.packages = checked.packages;
    this.splitNote = null;
    const kept = [];
    for (const group of this.candidates) {
      if (this.packageOf(group.kind)) {
        kept.push(group);
      }
    }
    const answered = this.round !== null && !this.replay && kept.length > 0;
    this.candidates = answered ? this.packages.map((item) => ({kind: item.kind})) : kept;
    this.version += 1;
    this.clearPackageMessages();
    this.render();
    if (answered) {
      this.tickChanged(left);
    }
    this.announce(this.packages.length === 1 ? "1 work package on the board." : `${this.packages.length} work packages on the board.`);
    return {
      ok: true,
      packages: this.packagesState(),
      version: this.version,
    };
  }

  /**
   * Say whether a package is of a kind.
   *
   * :param kind: The kind to look for.
   * :param item: A package.
   * :return: True when the package has that kind.
   */
  static hasKind(kind, item) {
    return item.kind === kind;
  }

  /**
   * Add a package, or change one, keeping its place. The page's own package form uses
   * this. An empty label takes the kind's name.
   *
   * With editing, the package of that kind is the one changed, even when the form now
   * gives another kind; packages that followed it then follow the changed package.
   * Without it, a new one is added, or the package of that kind and label is changed; one of
   * that kind with another label is never replaced by what the visitor meant to add. The whole
   * list is checked as usual, so a change to a kind already on the board is refused.
   *
   * :param item: {kind, size, label, follows}.
   * :param editing: The kind of the package being edited, or null to add or change by kind.
   * :return: The result of setWorkPackages().
   */
  savePackage(item, editing = null) {
    const kind = Packages.kind(item.kind);
    const label = typeof item.label === "string" && item.label.trim() ? item.label : (kind ? kind.label : "");
    const saved = {
      kind: item.kind,
      size: item.size,
      label: label,
      follows: item.follows || null,
    };
    this.language.wrote(label);
    const target = editing !== null && this.packageOf(editing) ? editing : item.kind;
    const there = this.packageOf(target);
    if (target !== editing && there && there.label !== label.trim()) {
      return Packages.refusal(`The board has a ${kind.label} package, “${there.label}”, and holds one of each kind. Press Edit on it and name both pieces in its label.`, "kind");
    }
    let list = [];
    let replaced = false;
    for (const existing of this.packages) {
      if (existing.kind === target) {
        list.push(saved);
        replaced = true;
      } else {
        list.push({
          ...existing,
          follows: existing.follows === target ? item.kind : existing.follows,
        });
      }
    }
    if (!replaced) {
      list.push(saved);
      list = this.replay ? list : this.language.carry(list, true, saved.kind);
    }
    return this.setWorkPackages(list);
  }

  /**
   * Remove one package. Packages that followed it can then start right away.
   *
   * :param kind: The package's kind.
   * :return: The result of setWorkPackages(), or a refusal when the board has no such package.
   */
  removePackage(kind) {
    if (!this.packageOf(kind)) {
      return Packages.refusal(`The board has no "${kind}" package.`, "kind");
    }
    const list = [];
    for (const existing of this.packages) {
      if (existing.kind !== kind) {
        list.push({
          ...existing,
          follows: existing.follows === kind ? null : existing.follows,
        });
      }
    }
    return this.setWorkPackages(list);
  }

  /**
   * Find the members who take one kind of work. For a package of that kind on the board,
   * each member is marked by whether their own site takes its size, and each who does
   * gets the request the desk would send them. Otherwise the note offers to add the
   * package. Changes nothing. website_find_members runs this on this page.
   *
   * :param kind: A kind id.
   * :param withYours: True to list the visitor's shop too (the board's own cards); the
   *   assistant's website_find_members never does.
   * :param withAdded: False to leave out the members the visitor added by address (the
   *   default ticks). The board's cards and the assistant's read list them, marked added.
   * :return: The result of MemberSearch.result().
   */
  findMembers(kind, withYours = false, withAdded = true) {
    const item = this.packageOf(kind);
    if (!item) {
      return MemberSearch.result(kind, null, null, MemberSearch.NOT_ON_BOARD, withYours, withAdded);
    }
    return MemberSearch.result(kind, item.size, (handle) => this.sentenceFor(handle, kind), null, withYours, withAdded);
  }

  /**
   * Find the members for every package on the board, from the directory, and show them.
   * The page's Find members button uses this. When nothing is ticked yet, the default ticks
   * are ticked (tickDefaults()); ticking sends nothing: only the Ask button asks.
   *
   * :return: {ok: true, candidates, version}, or a refusal when the board has no packages.
   */
  findCandidates() {
    if (!this.packages.length) {
      return Packages.refusal("Add at least one work package first.", "packages");
    }
    const candidates = [];
    for (const item of this.packages) {
      candidates.push({
        kind: item.kind,
      });
    }
    this.candidates = candidates;
    this.version += 1;
    this.step = "members";
    this.showMessage("#members-message", "");
    this.render();
    if (!this.selected.length) {
      this.tickDefaults();
    }
    let count = 0;
    for (const group of this.candidatesState()) {
      for (const member of group.members) {
        if (member.takesThisSize) {
          count += 1;
        }
      }
    }
    this.announce(`Found ${count} member matches for ${candidates.length} packages.`);
    return {
      ok: true,
      candidates: this.candidatesState(),
      version: this.version,
    };
  }

  /**
   * The public price of one member's package: their own hours for its kind at its size times
   * their public hourly rate, both from the directory, which their own site states too. It
   * only decides which boxes are ticked by default (defaultTicks()): it is never shown and is
   * not a quote; their site quotes when asked.
   *
   * :param handle: The member's handle.
   * :param kind: The package's kind.
   * :param size: The package's size.
   * :return: {cents, currency}, or null when the directory has no hours or rate for it.
   */
  static publicPrice(handle, kind, size) {
    const member = Directory.entry(handle);
    const hours = member && member.hours && member.hours[kind] ? member.hours[kind][size] : undefined;
    const rate = member ? member.rate : undefined;
    if (!Number.isFinite(hours) || !rate || !Number.isFinite(rate.amount) || typeof rate.currency !== "string") {
      return null;
    }
    return {cents: hours * Math.round(rate.amount * 100), currency: rate.currency};
  }

  /**
   * The boxes ticked for the visitor when members are found and nothing is ticked yet, by a
   * fixed rule (docs/11, 4-2): one member per package, among those whose own site takes it
   * at its size; as many different members as possible, up to MAX_ASK; among those, the
   * lowest total public price (each package's hours times the member's public rate, from
   * publicPrice()). A choice whose prices are not all known, or not in one currency, comes
   * after every priced one. Ties go to the order the cards are shown in, package by package.
   * A package nobody takes gets no tick. Pure: it reads only its input.
   *
   * :param groups: The packages in board order, each {kind, members}, with each member
   *   {handle, takesThisSize, price}, price {cents, currency} or null, in card order.
   * :return: One {handle, kind} per package ticked, in board order.
   */
  static defaultTicks(groups) {
    const choices = [];
    for (const group of groups) {
      const options = (group.members || []).filter((member) => member.takesThisSize !== false);
      if (options.length) {
        choices.push({kind: group.kind, options: options});
      }
    }
    let best = null;
    const better = (found, than) => {
      if (found.distinct !== than.distinct) {
        return found.distinct > than.distinct;
      }
      if ((found.total === null) !== (than.total === null)) {
        return found.total !== null;
      }
      return found.total !== null && found.total < than.total;
    };
    // Every choice in card order, the first package's first card first, so a tie keeps the
    // one found first.
    const picked = [];
    const visit = (index) => {
      if (index === choices.length) {
        const distinct = new Set(picked.map((member) => member.handle)).size;
        if (distinct > App.MAX_ASK) {
          return;
        }
        const prices = picked.map((member) => member.price || null);
        const currencies = new Set(prices.map((price) => (price ? price.currency : null)));
        const total = prices.every((price) => price && Number.isInteger(price.cents)) && currencies.size === 1
          ? prices.reduce((sum, price) => sum + price.cents, 0)
          : null;
        const found = {distinct: distinct, total: total, members: [...picked]};
        if (best === null || better(found, best)) {
          best = found;
        }
        return;
      }
      for (const member of choices[index].options) {
        picked.push(member);
        visit(index + 1);
        picked.pop();
      }
    };
    if (choices.length) {
      visit(0);
    }
    return best === null ? [] : best.members.map((member, index) => ({handle: member.handle, kind: choices[index].kind}));
  }

  /**
   * The default ticks for the board as it is now (defaultTicks()).
   *
   * :return: One {handle, kind} per package ticked.
   */
  defaultTicksNow() {
    // The directory's members only: a member added by address is ticked when added
    // (addedChanged()), never by the default rule.
    return App.defaultTicks(this.candidatesState(false, false).map((group) => ({
      kind: group.kind,
      members: group.members.map((member) => ({
        handle: member.handle,
        takesThisSize: member.takesThisSize,
        price: App.publicPrice(member.handle, group.kind, group.size),
      })),
    })));
  }

  /**
   * The ticks the board gives the visitor's shop's own packages (README 4.3): the shop is
   * ticked for each package it can be asked about, first, in addition to the ticks given;
   * when that passes max members, the member ticked for the shop's own package gives it up,
   * package by package, until it fits. When it still does not fit, the ticks stay as they
   * were. Pure: it reads only its input.
   *
   * :param ticks: The ticks, each {handle, kind}, in order.
   * :param kinds: The kinds the shop can be asked about, in board order.
   * :param max: The most members one round asks.
   * :param handle: Whose ticks these are: the shop's (the default), or a member added by
   *   address, who is ticked by the same rule when added (addedChanged()).
   * :return: The ticks, the shop's first.
   */
  static withYours(ticks, kinds, max, handle = Directory.YOURS) {
    const others = ticks.filter((tick) => tick.handle !== handle);
    if (!kinds.length) {
      return others;
    }
    const out = [...kinds.map((kind) => ({handle: handle, kind: kind})), ...others];
    const members = () => new Set(out.map((tick) => tick.handle)).size;
    for (const kind of kinds) {
      if (members() <= max) {
        break;
      }
      for (const tick of out.filter((each) => each.kind === kind && each.handle !== handle)) {
        out.splice(out.indexOf(tick), 1);
      }
    }
    return members() <= max ? out : ticks;
  }

  /**
   * The ticks "Ticked for you" stands for: the default ones and, when the visitor came by
   * "Put your shop on a job", their shop's (withYours()).
   *
   * :return: One {handle, kind} per box.
   */
  defaultTicksWithYours() {
    const ticks = this.defaultTicksNow();
    return this.yoursOnJob ? App.withYours(ticks, this.askableKinds(Directory.YOURS), App.MAX_ASK) : ticks;
  }

  /**
   * Tick the default boxes (defaultTicksWithYours()) through selectMember(), so the approval
   * and the limit of MAX_ASK members apply as to the visitor's own ticks. Nothing is sent.
   */
  tickDefaults() {
    for (const tick of this.defaultTicksWithYours()) {
      this.selectMember(tick.handle, true, tick.kind);
    }
  }

  /**
   * After the members answered and the packages changed: tick a member for each package that has
   * no tick, but for those the visitor had left without one. The member is the one the default
   * ticks give it, or, when that would be one member too many (MAX_ASK), the one with the lowest
   * public price among those already ticked. The other ticks stay. Nothing is sent.
   *
   * :param left: The kinds to leave without a tick.
   */
  tickChanged(left) {
    const defaults = this.defaultTicksWithYours();
    for (const item of this.packages) {
      const ticked = () => this.selected.some((entry) => entry.kinds.includes(item.kind));
      if (ticked() || left.includes(item.kind)) {
        continue;
      }
      for (const tick of defaults.filter((each) => each.kind === item.kind)) {
        this.selectMember(tick.handle, true, tick.kind);
      }
      if (!ticked()) {
        const cents = (handle) => {
          const price = App.publicPrice(handle, item.kind, item.size);
          return price === null ? Infinity : price.cents;
        };
        const takers = this.selected.map((entry) => entry.handle).filter((handle) => this.canAsk(handle, item.kind));
        const cheapest = takers.reduce((best, handle) => (best === null || cents(handle) < cents(best) ? handle : best), null);
        if (cheapest !== null) {
          this.selectMember(cheapest, true, item.kind);
        }
      }
    }
  }

  /**
   * Tick the visitor's shop for each package it can be asked about, keeping the ticks there
   * are (withYours()): "Put your shop on a job" on a board already under way. Nothing is
   * sent.
   *
   * :return: True when the shop is ticked now.
   */
  tickYours() {
    const ticks = this.selected.flatMap((entry) => entry.kinds.map((kind) => ({handle: entry.handle, kind: kind})));
    this.setTicks(App.withYours(ticks, this.askableKinds(Directory.YOURS), App.MAX_ASK));
    return Boolean(this.selectedEntry(Directory.YOURS));
  }

  /**
   * The visitor's shop changed in this browser (js/front-door.js): show the board again. Once
   * it is removed, nobody comes by "Put your shop on a job", its ticks go (pruneSelection()),
   * and its answer leaves the latest round, whose team options are worked out again from the
   * quotes already read (MemberRound.dropYours()).
   *
   * :return: A promise of the end.
   */
  async yoursChanged() {
    if (!Directory.yours && !App.hasShop()) {
      this.yoursOnJob = false;
    }
    this.render();
    if (!App.hasShop() && this.round !== null && this.round.members.some((member) => member.yours)) {
      const round = this.round;
      if (await round.dropYours(this.calls) && this.round === round) {
        this.version += 1;
        this.renderAsk();
        this.renderRound();
      }
    }
  }

  /**
   * The members added by address changed (js/add-member.js set Directory.added): show the
   * board again, keeping only ticks that can still be asked (a removed member's go). With a
   * handle, that member was just added: they are ticked for each package on the board they
   * can be asked about, before the ticks there are, by the shop's rule (withYours()): at most
   * MAX_ASK members, giving their own package's place when that passes it. Nothing is sent.
   *
   * :param handle: The member just added, or null.
   * :return: The kinds they are ticked for now, in board order; [] without a handle.
   */
  addedChanged(handle = null) {
    this.version += 1;
    this.render();
    if (handle === null) {
      return [];
    }
    const kinds = this.askableKinds(handle);
    if (kinds.length) {
      const ticks = this.selected.flatMap((entry) => entry.kinds.map((kind) => ({handle: entry.handle, kind: kind})));
      this.setTicks(App.withYours(ticks, kinds, App.MAX_ASK, handle));
    }
    const entry = this.selectedEntry(handle);
    return entry ? this.packages.filter((item) => entry.kinds.includes(item.kind)).map((item) => item.kind) : [];
  }

  /**
   * "Put your shop on a job" with a board already under way (README 4.2): back to its Members
   * step, members found again, the shop ticked beside the ticks there are. Nothing is sent.
   *
   * :return: True when the shop is ticked.
   */
  putYoursOnBoard() {
    this.yoursOnJob = true;
    if (this.packages.length) {
      this.findCandidates();
    }
    const ticked = this.tickYours();
    this.goToStep(this.stepOpen("members") ? "members" : "scope");
    return ticked;
  }

  /**
   * Put the ticks in place of the board's, in their order, each checked as selectMember()
   * checks it. Nothing is sent.
   *
   * :param ticks: The ticks, each {handle, kind}.
   */
  setTicks(ticks) {
    this.selected = [];
    for (const tick of ticks) {
      this.selectMember(tick.handle, true, tick.kind);
    }
    this.renderAsk();
  }

  /**
   * Give the board the connector that asks members' agents and reads their sites. site.js
   * calls it once the assistant has booted.
   *
   * :param calls: A MemberCalls (js/member-calls.js), or a stand-in with the same methods.
   */
  connectMembers(calls) {
    this.calls = calls;
    this.renderAsk();
  }

  /**
   * Tick or untick a member to ask about one package, or about every package they can be
   * ticked for. Changes only what to ask: nothing is sent until the visitor presses the
   * Ask button. Each member box on the page is one package.
   *
   * :param handle: The member's handle.
   * :param ask: True to tick, false to untick.
   * :param kind: The package's kind, or null for all of the member's packages.
   * :return: {ok: true, toAsk}, or a refusal when the member cannot be asked about that
   *   package or a fifth member is ticked.
   */
  selectMember(handle, ask, kind = null) {
    const kinds = kind === null ? this.askableKinds(handle) : [kind];
    if (ask && (!kinds.length || !kinds.every((each) => this.canAsk(handle, each)))) {
      return Packages.refusal("Find members for the packages first, then tick members from those cards.", "members");
    }
    let entry = this.selectedEntry(handle);
    if (ask) {
      if (!entry) {
        if (this.selected.length >= App.MAX_ASK) {
          return Packages.refusal(`You can ask up to ${App.MAX_ASK} members' agents at once. Untick one first.`, "members");
        }
        entry = {handle: handle, kinds: []};
        this.selected.push(entry);
      }
      for (const each of kinds) {
        if (!entry.kinds.includes(each)) {
          entry.kinds.push(each);
        }
      }
    } else if (entry) {
      entry.kinds = kind === null ? [] : entry.kinds.filter((each) => each !== kind);
      if (!entry.kinds.length) {
        this.selected = this.selected.filter((other) => other !== entry);
      }
    }
    this.showMessage("#ask-message", "");
    this.renderAsk();
    return {
      ok: true,
      toAsk: this.toAskState(),
    };
  }

  /**
   * Keep only ticks that can still be asked, after the packages, their sizes or the
   * members found changed. A member left with no ticked package is unticked.
   */
  pruneSelection() {
    const kept = [];
    for (const entry of this.selected) {
      const kinds = entry.kinds.filter((kind) => this.canAsk(entry.handle, kind));
      if (kinds.length) {
        kept.push({handle: entry.handle, kinds: kinds});
      }
    }
    this.selected = kept;
  }

  /**
   * Ask the ticked members' agents: the visitor's approval, given by the page's own Ask
   * button. Each member is asked once, with the sentence the approval shows. No action
   * calls this.
   *
   * :return: {ok: true, asked, round} once the round has started, or a refusal that
   *   contacts nobody.
   */
  askSelected() {
    if (!this.selected.length) {
      return Packages.refusal("Tick at least one member to ask.", "members");
    }
    if (this.selected.length > App.MAX_ASK) {
      return Packages.refusal(`You can ask up to ${App.MAX_ASK} members' agents at once.`, "members");
    }
    if (this.calls === null) {
      return Packages.refusal("The assistant has not loaded, so members' agents cannot be asked from this page.", "members");
    }
    if (this.round !== null && this.round.status !== "done") {
      return Packages.refusal("A round is still running. Wait for its answers.", "members");
    }
    const problem = this.calls.problem();
    if (problem) {
      return Packages.refusal(problem, "members");
    }
    // Tally House settles against a date (js/ask-date.js), so nobody is asked without one.
    if (!this.deadline) {
      return Packages.refusal(AskDate.WHY, "deadline");
    }
    const members = [];
    for (const entry of this.toAskState()) {
      // The visitor's shop's network is in this site's my-shop/ folder (js/shop-host.js): it is
      // asked through the same connector and consent path as a member.
      const facts = Directory.publicMember(Directory.entry(entry.handle));
      members.push({
        ...entry,
        siteUrl: facts.siteUrl,
        networkUrl: facts.networkUrl,
      });
    }
    this.rounds += 1;
    const round = new MemberRound({
      id: this.rounds,
      scope: this.scopeText(),
      packages: this.packages,
      deadline: this.deadline,
      today: App.today().date,
      members: members,
    });
    this.round = round;
    this.version += 1;
    this.step = "members";
    this.askedAt = Date.now();
    this.showMessage("#ask-message", "");
    this.finished = round.run(this.calls, this.onRoundChange.bind(this, round), this.bringAnswer.bind(this, round));
    this.renderAsk();
    this.renderRound();
    this.announce(members.length === 1 ? "Asking 1 member's agent." : `Asking ${members.length} members' agents.`);
    return {
      ok: true,
      asked: members.length,
      round: round.id,
    };
  }

  /**
   * Take a member's answer, once it has passed its checks, from their house to their card; the card
   * shows it when it is there (onRoundChange()).
   *
   * :param round: The round it belongs to.
   * :param member: The member.
   */
  async bringAnswer(round, member) {
    if (this.round === round && this.currentStep() === "members") {
      await AnswerLetters.carry(member.handle);
      this.landed.push(member.handle);
    }
  }

  /**
   * Show a change in a round: an answer, a check or the team options.
   *
   * :param round: The round that changed.
   */
  onRoundChange(round) {
    if (this.round !== round) {
      return;
    }
    this.version += 1;
    this.renderRound();
    this.landed.splice(0).forEach((handle) => AnswerLetters.land(handle, Boolean(this.replay)));
    if (round.status === "done") {
      this.renderAsk();
      const teams = round.teamsState();
      const missing = round.teams.uncovered;
      if (this.onlyYoursTook().length) {
        this.announce(this.onlyYoursText().join(" "));
      } else if (missing.length && teams.options.length) {
        this.announce(`${this.nobodyTookText(missing, (item) => item.label)}. ${Figures.count(teams.combinations, "team covers", "teams cover")} the other packages.`);
      } else if (missing.length) {
        this.announce(`No team covers every package. ${this.nobodyTookText(missing, (item) => item.label)}.`);
      } else {
        this.announce(`${Figures.count(teams.combinations, "team covers", "teams cover")} every package.`);
      }
    }
  }

  /**
   * Say that nobody took some packages of the latest round, and only what is true: "Nobody
   * took …" for packages every member asked about answered and did not take, "No answer
   * that stands takes …" for packages where someone asked did not answer, or gave an
   * answer that was left out, and "Nobody was asked about …" for packages no member was
   * asked about, such as one no member takes.
   *
   * :param items: The packages, each {kind, label}.
   * :param name: A function that writes one package for the sentence.
   * :param last: The word before the last item: "and" (the default) or "or".
   * :return: The sentence, without its full stop.
   */
  nobodyTookText(items, name, last = "and") {
    const asked = items.filter((item) => this.round.wasAsked(item.kind));
    const declined = asked.filter((item) => this.round.everyoneAnswered(item.kind));
    const unanswered = asked.filter((item) => !this.round.everyoneAnswered(item.kind));
    const notAsked = items.filter((item) => !this.round.wasAsked(item.kind));
    const parts = [];
    if (declined.length) {
      parts.push(`Nobody took ${TeamOptions.listText(declined.map(name), last)}`);
    }
    if (unanswered.length) {
      parts.push(`${parts.length ? "no" : "No"} answer that stands takes ${TeamOptions.listText(unanswered.map(name), last)}`);
    }
    if (notAsked.length) {
      parts.push(`${parts.length ? "nobody" : "Nobody"} was asked about ${TeamOptions.listText(notAsked.map(name), last)}`);
    }
    return parts.join(", and ");
  }

  /**
   * Choose one of the team options of the latest round, for the settlement step. It does
   * not hire, pay or contact anyone.
   *
   * :param id: The option's id, such as "team-3".
   * :return: {ok: true, chosen}, with the chosen option, or a refusal that changes nothing.
   */
  chooseTeamOption(id) {
    if (this.round === null || this.round.status !== "done") {
      return Packages.refusal("There are no team options yet. Tick members, ask them, and wait for their answers.", "option");
    }
    if (this.round.scope !== this.scopeText()) {
      return Packages.refusal("The board changed after these answers, so these teams are for the old board. Ask the members again.", "option");
    }
    const option = this.round.option(id);
    if (option !== null && option.withYours) {
      return Packages.refusal(App.YOURS_WORDS.blocked, "option");
    }
    if (option === null) {
      const ids = this.round.teams.options.map((entry) => entry.id);
      if (ids.length) {
        return Packages.refusal(`There is no option "${id}". Choose one of: ${ids.join(", ")}.`, "option");
      }
      return Packages.refusal(this.round.teams.uncovered.length
        ? "No team covers every package, so there is nothing to choose."
        : "No team could be dated and priced from the members' sites, so there is nothing to choose.", "option");
    }
    this.round.chosen = option.id;
    this.version += 1;
    // The chosen team opens the settle step, whoever chose it; only the page's own Choose
    // button moves focus there.
    this.step = "settle";
    this.renderRound();
    // Settle opens in one view, wherever the page is, however the team was chosen.
    this.showSettle();
    const chosen = this.round.optionState(option);
    this.announce(`Chosen: ${App.chosenName(chosen, this.round.teams)}, ${[...new Set(chosen.work.map((entry) => entry.member))].join(" + ")}.`);
    return {
      ok: true,
      chosen: chosen,
      version: this.version,
    };
  }

  /**
   * Rebuild the package list, the "starts after" choices, the members, the approval, the
   * answers, the team options and the button states. It moves no focus.
   */
  render() {
    App.holdPage(() => this.draw());
  }

  /**
   * The redraw itself (render()).
   */
  draw() {
    this.deadlineField.setAttribute("min", App.today().date);
    this.pruneSelection();
    this.renderRequest();
    this.renderPackages();
    this.renderFollowsChoices();
    this.renderCandidates();
    this.renderAsk();
    this.renderRound();
    this.findButton.disabled = this.packages.length === 0;
    this.renderSplit();
    this.renderSteps();
  }

  /**
   * Fold the request once the board has started (it has work packages, or the request was
   * given to the guildmaster, who is splitting it): one line on the
   * pinned paper with the request, "Due <date>" or "No deadline", and Edit, which opens
   * the form again (skin.css reads data-started on #desk and is-editing on #request).
   * The date is written by Figures.dayText(), the same en-US words wherever the page is
   * opened; the date field's own display follows the browser's language, so the line
   * under it says the date in the board's words too.
   */
  renderRequest() {
    // A recorded run's request is the recording's and is on the board from the start: it
    // shows folded, with its one deadline (shownDeadline()), from the first step.
    const started = this.packages.length > 0 || Boolean(this.replay) || (this.requestGiven && this.request !== "");
    if (started) {
      this.desk.setAttribute("data-started", "");
    } else {
      this.desk.removeAttribute("data-started");
    }
    const editing = this.editingRequest || !started;
    App.setClass(this.requestPanel, "is-editing", started && this.editingRequest);
    this.requestEdit.setAttribute("aria-expanded", editing ? "true" : "false");
    this.requestEdit.textContent = this.editingRequest ? "Done" : "Edit";
    document.querySelector("#request-summary-text").textContent = this.request || "No request written yet.";
    // He reads the deadline out of the request: until he has, the paper does not say there is none.
    document.querySelector("#request-summary-due").textContent = this.working() && !this.shownDeadline() ? "" : App.dueText(this.shownDeadline());
    // The form's field and the date in words under it say the paper's own date (typedDeadline()).
    const shown = this.shownDeadline();
    const from = this.deadlineFrom();
    document.querySelector("#deadline-text").textContent = shown ? `${Figures.dayText(shown)}${from ? `, from “${from.words}”` : ""}` : "";
    this.renderDeadlineWords();
    this.renderNotOnBoard();
  }

  /**
   * The visitor's own words the board's deadline was worked out from, while it still is the
   * day they gave: not one set on the page since, and not a recorded run's.
   *
   * :return: The reading, {words, date, weeks}, or null.
   */
  deadlineFrom() {
    const said = this.due.byHand || this.replay ? null : this.due.said;
    return said !== null && said.date && said.date === this.deadline ? said : null;
  }

  /**
   * Under the pinned request's date: the words it was worked out from, or, when they name no
   * single day, that they do not and "Set the date", which opens the date field. The approval
   * asks for the date itself (js/ask-date.js), words or none: Ask waits for it. "In two
   * weeks" and the other whole weeks the board offers itself (DATE_CHOICES) stand in the
   * request right above their date, and need no line of their own.
   */
  renderDeadlineWords() {
    const from = this.deadlineFrom();
    const plain = from !== null && App.DATE_CHOICES.some(([, days]) => days > 0 && days === 7 * from.weeks);
    const line = document.querySelector("#request-summary-from");
    line.textContent = from !== null && !plain ? `from “${from.words}”` : "";
    line.hidden = line.textContent === "";
    const said = this.due.byHand || this.replay || this.working() ? null : this.due.said;
    const text = said !== null && said.date === null ? App.unreadText(said) : "";
    document.querySelector("#request-summary-ask-text").textContent = text;
    document.querySelector("#request-summary-ask").hidden = text === "";
    this.askDate.draw({words: text, dates: App.dates(), shown: this.replay ? App.replayDeadline(this.replay) : this.deadline});
  }

  /**
   * On the pinned request, at every step: the work it asks for that has no package, with the
   * reason (AskedWork.reason()). Nothing while the guildmaster is still splitting it.
   */
  renderNotOnBoard() {
    const lines = [];
    if (!this.working()) {
      for (const entry of this.notOnBoard()) {
        const line = App.element("li");
        line.append(App.element("strong", "Not on the board:"), ` ${AskedWork.title(entry)}. ${AskedWork.reason(entry, this.packages)}`);
        lines.push(line);
      }
    }
    const list = document.querySelector("#request-left-out");
    list.replaceChildren(...lines);
    list.hidden = lines.length === 0;
  }

  /**
   * The deadline on the folded request, such as "Due Sun, Jan 10, 2027".
   *
   * :param deadline: The deadline as YYYY-MM-DD, or "" for none.
   * :return: The text.
   */
  static dueText(deadline) {
    if (!deadline || !Figures.isDate(deadline)) {
      return "No deadline";
    }
    return `Due ${Figures.dayText(deadline)}`;
  }

  /**
   * A recorded run's deadline as the page shows it and sends it to Tally House: the same
   * number of days from today (App.now(), the real clock) as the recorded request asked for,
   * since Tally House settles today and the recording's own deadline may have passed. The
   * recording's own deadline is said only under "How it was recorded" (js/recorded-run.js).
   *
   * :param replay: The board's replay facts, {deadlineDays}.
   * :return: The deadline as YYYY-MM-DD.
   */
  static replayDeadline(replay) {
    const now = App.now();
    return App.isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + replay.deadlineDays));
  }

  /**
   * The one deadline the page shows: the board's, or in a recorded run whose deadline is
   * still the recording's, replayDeadline() (two dates showed once: "Due Thu, Jan 7, 2027 (the
   * recording's)" over the board and "Tue, Jan 12, 2027" at Settle). The board keeps the
   * recording's date itself, for the sentences its members answered.
   *
   * :return: The deadline as YYYY-MM-DD, or "" for none.
   */
  shownDeadline() {
    if (this.replay && this.deadline && this.deadline === this.replay.deadline && Number.isInteger(this.replay.deadlineDays)) {
      return App.replayDeadline(this.replay);
    }
    return this.deadline;
  }

  /**
   * The date in the form's field, as the board keeps it. In a recorded run the field shows
   * this run's date (shownDeadline()), and that date there stands for the recording's own,
   * so a visitor who changes it and puts it back has the recorded deadline again, and its
   * sentences still match. Any other date is the visitor's, kept as typed.
   *
   * :return: The deadline as YYYY-MM-DD, or "" for none.
   */
  typedDeadline() {
    const typed = this.deadlineField.value;
    if (this.replay && Number.isInteger(this.replay.deadlineDays) && typed === App.replayDeadline(this.replay)) {
      return this.replay.deadline;
    }
    return typed;
  }

  /**
   * Show one card per package, each with its size, Guild Street's typical range of hours,
   * and one Edit button, which opens the package form on it; the form's own "Remove this
   * package" removes it.
   */
  renderPackages() {
    const cards = [];
    for (const item of this.packages) {
      const kind = Packages.kind(item.kind);
      const size = Packages.size(item.size);
      const card = App.element("li", undefined, "package-card");
      const head = App.element("div", undefined, "package-head");
      head.append(App.element("strong", item.label, "package-label"), App.element("span", kind.label, "package-kind"));
      const range = Packages.rangeText(Packages.typicalHours(item.kind, item.size));
      // That the hours are typical ones, and no quote, is said once under the slips (index.html).
      const hours = App.element("p", `${size.label} · `, "package-hours");
      hours.append(App.element("span", range, "package-range"));   // one figure: it never breaks across lines
      card.append(head, hours);
      if (item.follows !== null) {
        const before = this.packageOf(item.follows);
        card.append(App.element("p", `Starts after ${before ? before.label : item.follows}`, "package-follows"));
      }
      const actions = App.element("div", undefined, "package-actions");
      actions.append(App.button("Edit", `Edit ${item.label}`, this.onEditClick.bind(this, item.kind)));
      card.append(actions);
      cards.push([item.kind, card]);
    }
    StillList.draw(this.packageList, cards);
    this.renderEditing();
    this.renderEmpty();
    // The note sits in a box marked "Tip:", apart from the column's own notes.
    document.querySelector("#packages-note-text").textContent = this.splitNote || "";
    document.querySelector("#packages-note").hidden = this.splitNote === null;
  }

  /**
   * Say that there are no packages and how to get some, unless there are, or the guildmaster
   * is making them now: then blank slips hang in their place (js/blank-slips.js).
   */
  renderEmpty() {
    document.querySelector("#packages-empty").hidden = this.packages.length > 0 || this.working();
    this.blankSlips.show(this.packages.length === 0 && this.working());
  }

  /**
   * Show which package the form is editing: its legend names it, and "Remove this
   * package" shows only then. A package removed meanwhile, such as by the assistant, ends
   * the edit.
   */
  renderEditing() {
    if (this.editingKind !== null && !this.packageOf(this.editingKind)) {
      this.editingKind = null;
    }
    const editing = this.editingKind === null ? null : this.packageOf(this.editingKind);
    this.removePackageButton.hidden = editing === null;
    this.removePackageButton.setAttribute("aria-label", editing === null ? "Remove this package" : `Remove ${editing.label}`);
    document.querySelector("#package-legend").textContent = editing === null ? "Add or change a package" : `Change ${editing.label}`;
  }

  /**
   * Offer each package on the board as a "starts after" choice in the package form,
   * keeping the visitor's choice when it is still on the board.
   */
  renderFollowsChoices() {
    const current = this.followsField.value;
    const choices = [App.option("", "Nothing, it can start right away")];
    let kept = "";
    for (const item of this.packages) {
      choices.push(App.option(item.kind, item.label));
      if (item.kind === current) {
        kept = current;
      }
    }
    this.followsField.replaceChildren(...choices);
    this.followsField.value = kept;
  }

  /**
   * Show the people who could take the packages, each once (jury 12/25: a member who takes two
   * packages had two cards, and the Ask button stood three windows under the first): the
   * visitor's shop, the members they added, then the street's in its own order, each bill with
   * the address of their own site and the packages on the board they could be asked about. A
   * package no member takes has its note under them.
   */
  renderCandidates() {
    this.askBoxes = [];
    const people = new Map();
    const notes = [];
    for (const group of this.candidatesState(true)) {
      for (const member of group.members) {
        if (!people.has(member.handle)) {
          people.set(member.handle, {member: member, works: []});
        }
        people.get(member.handle).works.push({kind: group.kind, label: group.label, takes: member.takesThisSize !== false, reason: member.reason});
      }
      // The notes are about members, who have their own sites: the visitor's shop, listed
      // first when it takes the package, cannot make a team Tally House can settle.
      const members = group.members.filter((member) => !member.yours);
      const why = !members.length ? "kind" : (members.some((member) => member.takesThisSize) ? null : "size");
      if (why !== null) {
        const item = App.element("li", undefined, "candidate-none");
        item.append(App.element("h4", group.label, "candidate-package"), this.noTakerNote(group, why));
        notes.push(item);
      }
    }
    const bills = [...people.values()]
      .sort((one, other) => App.streetPlace(one.member) - App.streetPlace(other.member))
      .map((person) => this.memberCard(person));
    this.candidateList.replaceChildren(...bills, ...notes);
    const empty = document.querySelector("#candidates-empty");
    empty.hidden = this.candidates.length > 0;
    empty.textContent = this.packages.length
      ? "Press “Find members for each package” to see who takes each one."
      : "Add packages, then find members for them.";
  }

  /**
   * Where a person stands in a row of bills: the visitor's shop, the members they added, then the
   * street's members in the order of their houses over the board (castState()).
   *
   * :param member: Anything with a handle, and yours or added where they are.
   * :return: A number to sort by.
   */
  static streetPlace(member) {
    if (member.yours) {
      return -2;
    }
    const house = App.CAST_HOUSES.indexOf(member.handle);
    if (house >= 0) {
      return house;
    }
    const listed = Directory.MEMBERS.findIndex((entry) => entry.handle === member.handle);
    return listed < 0 ? -1 : App.CAST_HOUSES.length + listed;
  }

  /**
   * Say whether some member's own site takes a package at its size, by the directory's
   * public data.
   *
   * :param item: A package on the board.
   * :return: True when at least one member can be asked about it.
   */
  static hasTaker(item) {
    return Directory.findMembers(item.kind, item.size).members.some((member) => member.takesThisSize);
  }

  /**
   * Say whether anyone the board can ask takes a package at its size: a member, or the
   * visitor's shop.
   *
   * :param item: A package on the board.
   * :return: True when someone can be ticked for it.
   */
  hasAskable(item) {
    return Directory.findMembers(item.kind, item.size, {yours: Boolean(Directory.yours)}).members
      .some((member) => member.takesThisSize && this.canAsk(member.handle, item.kind));
  }

  /**
   * List the kinds of work the members in the directory take, in the shared table's order,
   * such as "design, logo, front-end development, copywriting and translation".
   *
   * :return: The kinds, as words for a sentence.
   */
  static servedKinds() {
    const kinds = Packages.KINDS.filter((kind) => Directory.MEMBERS.some((member) => member.kinds.includes(kind.id)));
    return TeamOptions.listText(kinds.map((kind) => kind.label.toLowerCase()));
  }

  /**
   * The note under a package no member takes: none takes its kind of work, or none takes
   * it at its size. It says why, from the directory, and what the visitor can do next, so
   * the board has no dead end: change or remove the package, or, when other packages have
   * members, go on without it (every team then leaves it out, and the visitor confirms
   * that before settling). With no other package to go on with, it offers to change the
   * request.
   *
   * :param group: The package's group from candidatesState().
   * :param why: "kind" when no member takes its kind of work, "size" when none takes its
   *   size.
   * :return: The note.
   */
  noTakerNote(group, why) {
    const note = App.element("div", undefined, "no-taker");
    const kind = Packages.kind(group.kind).label.toLowerCase();
    const size = Packages.size(group.size).label.toLowerCase();
    note.append(App.element("p", why === "kind" ? "No member takes this yet" : "No member takes this at its size", "no-taker-title"));
    note.append(App.element("p", why === "kind"
      ? `No member on Guild Street takes ${kind} work yet. The members here take ${App.servedKinds()}.`
      : `Each member who takes ${kind} work has a minimum above their own hours for a ${size} package.`, "no-taker-why"));
    const others = this.packages.some((item) => item.kind !== group.kind && App.hasTaker(item));
    note.append(App.element("p", others
      ? "Change it, remove it, or go on without it: every team then leaves it out, and you confirm that before you settle."
      : "Change this package, remove it, or change your request.", "no-taker-next"));
    const actions = App.element("div", undefined, "no-taker-actions");
    actions.append(
      App.button(why === "size" ? "Change its size" : "Change this package", `Change ${group.label}`, this.onChangePackageClick.bind(this, group.kind)),
      App.button("Remove it", `Remove ${group.label}`, this.onRemoveTakerlessClick.bind(this, group.kind)),
    );
    if (!others) {
      actions.append(App.button("Change your request", "Change your request", this.focusRequest.bind(this)));
    }
    note.append(actions);
    // T28 part C: the visitor can take this work themselves, in a shop opened in this browser.
    if (!App.hasShop()) {
      const open = App.element("p", undefined, "no-taker-open");
      const link = App.element("a", App.YOURS_WORDS.openShop);
      link.setAttribute("href", "#shop");
      open.append(`${App.YOURS_WORDS.openShopAsk} `, link);
      note.append(open);
    }
    return note;
  }

  /**
   * Build one person's bill: portrait, name, the link to their own site, and each package they
   * could take with a box to be asked about it. The exact sentence their agent would get is in
   * the approval under the bills (drawAsk()). A package their own site would refuse at its size
   * has the reason instead, and no box. The visitor's shop's bill (README 4.3) is in pine, with
   * "Edit" to the shop view, and in place of a site's address, a plain line that says it is only
   * in this browser.
   *
   * :param person: {member, works}: a member from candidatesState(true), and the packages they are
   *   listed for, each {kind, label, takes, reason}.
   * :return: The bill.
   */
  memberCard(person) {
    const {member, works} = person;
    const W = App.YOURS_WORDS;
    const asks = works.some((work) => work.takes);
    const card = App.element("li", undefined, ["member-card", member.yours ? "is-yours" : (member.added ? "is-added" : ""), asks ? "" : "not-this-size"].filter(Boolean).join(" "));
    // Step 4b: the member's bill, with their drawn portrait (board-world.css, by handle).
    card.setAttribute("data-handle", member.handle);
    const head = App.element("div", undefined, "member-head");
    head.append(App.element("strong", member.name, "member-name"));
    const bill = App.element("div", undefined, "member-bill");
    bill.append(App.bust(), head);
    if (member.yours) {
      const edit = App.element("a", "Edit", "edit-yours");
      edit.setAttribute("href", "#shop");
      edit.setAttribute("aria-label", "Edit your shop");
      edit.addEventListener("click", (event) => {
        if (typeof App.onEditShop === "function") {
          event.preventDefault();
          App.onEditShop();
        }
      });
      head.append(edit);
      const local = App.element("p", undefined, "site-local");
      const key = App.element("span", undefined, "pine-key");
      key.setAttribute("aria-hidden", "true");
      local.append(key, W.cardLine);
      bill.append(local);
    } else {
      const site = App.element("a", member.siteAddress, "site-address");
      site.setAttribute("href", member.siteUrl);
      if (member.added) {
        // A site the visitor added: its address is shown in full, and the link tells it nothing.
        site.setAttribute("rel", "noopener noreferrer");
      }
      bill.append(site);
      if (member.added) {
        bill.append(App.element("p", App.ADDED_WORDS.card, "member-added"));
      }
    }
    card.append(bill);
    // A recorded run has no answer from the visitor's shop, nor from a member added by address:
    // their boxes are off, and their bill says why once.
    const note = this.replay && asks ? this.notRecorded(member) : null;
    if (note !== null) {
      card.append(note);
    }
    const list = App.element("ul", undefined, "ask-works");
    for (const work of works) {
      const item = App.element("li", undefined, work.takes ? "ask-work" : "ask-work member-request");
      if (work.takes) {
        item.append(this.askPick(member, work, note));
      } else {
        item.append(App.element("strong", work.label, "ask-work-label"), App.element("h5", "Not at this size", "member-request-heading"), App.element("p", work.reason, "member-size-reason"));
      }
      list.append(item);
    }
    card.append(list);
    return card;
  }

  /**
   * One package on a person's bill: the box to ask them about it.
   *
   * :param member: The person.
   * :param work: The package, {kind, label}.
   * :param note: The line that says why their boxes are off in a recorded run, or null.
   * :return: The label with its box.
   */
  askPick(member, work, note) {
    const pick = App.element("label", undefined, "ask-pick");
    const box = App.element("input");
    box.type = "checkbox";
    box.setAttribute("type", "checkbox");
    box.checked = this.isTicked(member.handle, work.kind);
    box.setAttribute("aria-label", member.yours ? `Ask ${member.name}, your shop (${work.label})` : `Ask ${member.name} (${work.label})`);
    if (note !== null) {
      box.disabled = true;
      box.setAttribute("disabled", "");
      box.setAttribute("aria-describedby", note.id);
    } else {
      box.addEventListener("change", this.onPickChange.bind(this, member.handle, work.kind, box));
    }
    this.askBoxes.push({handle: member.handle, kind: work.kind, box: box});
    pick.append(box, App.element("span", work.label, "ask-work-label"));
    return pick;
  }

  /**
   * Why a person cannot be asked in a recorded run: their shop, or their site, came after it.
   *
   * :param member: The person.
   * :return: The line, with its id for their boxes; null for a member of the street.
   */
  notRecorded(member) {
    const W = App.YOURS_WORDS;
    if (!member.yours && !member.added) {
      return null;
    }
    const note = App.element("p", member.yours ? undefined : App.ADDED_WORDS.recorded, member.yours ? "yours-recorded" : "added-recorded");
    note.id = member.yours ? "yours-recorded" : `added-recorded-${member.handle}`;
    if (member.yours) {
      const own = App.element("button", W.ownAi, "linkish");
      own.setAttribute("type", "button");
      own.addEventListener("click", () => {
        if (typeof App.onOwnAi === "function") {
          App.onOwnAi();
        }
      });
      note.append(`${W.recorded} `, own, ` ${W.ownAiAfter}`);
    }
    return note;
  }

  /**
   * Show the approval: each ticked member with their name, site address and
   * the exact sentence they will get, and one button that says how many agents it asks.
   * Each member card's box follows the ticks. The visitor's shop's row says it is in this
   * browser, and the note under the list says how its agent works.
   */
  renderAsk() {
    App.holdPage(() => this.drawAsk());
  }

  /**
   * The words over a sentence to a member's agent. In a recorded run, the day it was sent: its
   * due date counts from that day, and the request on the board from today, so without the day
   * one page gave one request two deadlines (pre-deploy QA 12/24). A sentence the visitor's own
   * change made was never sent, and nothing replays for it.
   *
   * :param sentence: The sentence the board writes.
   * :param replay: The board's replay facts, {recordedOn, sentences}, or null in a live run.
   * :return: The label.
   */
  static askLabel(sentence, replay) {
    if (!replay) {
      return "Will be sent:";
    }
    return (replay.sentences || []).includes(sentence) ? `Was sent on ${Figures.dayText(replay.recordedOn)}:` : "Not in the recording:";
  }

  /**
   * The redraw itself (renderAsk()).
   */
  drawAsk() {
    for (const entry of this.askBoxes) {
      entry.box.checked = this.isTicked(entry.handle, entry.kind);
    }
    const items = [];
    // The visitor's shop's row comes first, whether the button or the visitor ticked it (T28
    // fix N3); the others keep their order.
    const toAsk = this.toAskState();
    for (const entry of [...toAsk.filter((each) => each.yours), ...toAsk.filter((each) => !each.yours)]) {
      const item = App.element("li", undefined, entry.yours ? "ask-item is-yours" : "ask-item");
      const head = App.element("div", undefined, "member-head");
      head.append(App.element("strong", entry.name, "member-name"));
      if (entry.yours) {
        const where = App.element("span", undefined, "addr");
        const key = App.element("span", undefined, "pine-key");
        key.setAttribute("aria-hidden", "true");
        where.append(key, App.YOURS_WORDS.askAddress);
        head.append(where);
      } else {
        head.append(App.element("span", entry.siteAddress, "addr"));
      }
      item.append(head, App.element("p", App.askLabel(entry.requestText, this.replay), "ask-label"), App.element("p", this.deadline ? entry.requestText : AskDate.waiting(entry.requestText), "rules-text"));
      items.push(item);
    }
    this.askList.replaceChildren(...items);
    const empty = document.querySelector("#ask-empty");
    empty.hidden = items.length > 0;
    // With no member to tick under any package, say so, not "No member ticked yet".
    const askable = this.packages.some((item) => this.candidates.some((group) => group.kind === item.kind) && this.hasAskable(item));
    empty.textContent = askable
      ? "No member ticked yet."
      : "No member takes any of these packages, so there is no one to ask yet. Change the packages, or your request.";
    // "Ticked for you" says why boxes are ticked, while the ticks are the default ones.
    const why = document.querySelector("#ask-why");
    const yoursTicked = Boolean(this.selectedEntry(Directory.YOURS));
    if (why) {
      const key = (ticks) => ticks.map((tick) => `${tick.handle}:${tick.kind}`).sort().join("|");
      const ticked = this.selected.flatMap((entry) => entry.kinds.map((kind) => ({handle: entry.handle, kind: kind})));
      why.hidden = !ticked.length || key(ticked) !== key(this.defaultTicksWithYours());
      why.textContent = yoursTicked ? App.YOURS_WORDS.why : App.ASK_WHY;
      // Over the earlier answers (renderAskAgain()) the ticks are not above it.
      if (!this.replay && this.changesSinceAsked() !== null) {
        why.hidden = false;
        why.textContent = App.EARLIER.why;
      }
    }
    const count = this.selected.length;
    const running = this.round !== null && this.round.status !== "done";
    // What the button does, in a sentence that is always there: what goes, and to whom.
    const again = !this.replay && this.changesSinceAsked() !== null;
    this.sayAsk(again);
    document.querySelector("#ask-words-summary").textContent = this.replay ? App.ASK_WORDS.was : App.ASK_WORDS.will;
    if (this.replay) {
      // Nothing goes to a member's agent in a recorded run: the button replays the answer
      // each one gave to this exact sentence, and the page then reads their site.
      document.querySelector("#ask-note").textContent = App.REPLAY_ASK_NOTE;
    } else {
      // The shop's agent: the same path, from its page in this browser (README 4.3).
      document.querySelector("#ask-note").textContent = yoursTicked ? `${App.ASK_NOTE} ${App.YOURS_WORDS.askNote}` : App.ASK_NOTE;
    }
    if (this.replay) {
      this.askButton.textContent = running
        ? "Replaying…"
        : (count === 1 ? "Replay 1 recorded answer" : `Replay ${count} recorded answers`);
    } else {
      this.askButton.textContent = running
        ? "Asking…"
        : (count === 1 ? "Ask 1 agent" : `Ask ${count} agents`);
    }
    this.askButton.disabled = count === 0 || running || !this.deadline;
    document.querySelector("#ask-panel").hidden = this.candidates.length === 0;
    this.renderAskChanged();
    this.renderSteps();
  }

  /**
   * Say beside the Ask button what it does, whether or not the exact words are open: who is
   * asked, by name, the one question, and that nothing has gone yet. Over the earlier answers the
   * list of them is open right under it, so it says the last part only.
   *
   * :param again: Whether it is "Ask again" (renderAskAgain()).
   */
  sayAsk(again) {
    const line = document.querySelector("#ask-default");
    const names = this.toAskState().sort((one, other) => App.streetPlace(one) - App.streetPlace(other)).map((entry) => MemberRules.shortName({name: String(entry.name)}));
    if (this.replay) {
      line.replaceChildren(App.REPLAY_ASK_LINE);
      return;
    }
    const asks = again || !names.length ? "" : (names.length === 1
      ? `${names[0]}'s agent ${App.ASK_ONE} `
      : `The agents of ${TeamOptions.listText(names)} ${App.ASK_LINE} `);
    line.replaceChildren(asks, App.element("span", App.ASK_UNTIL, "ask-until"));
  }

  /**
   * Call a function after each change the board shows: a new round, an answer, the team
   * options, a chosen option or a changed board. Page-only modules use it; the board
   * gives them nothing and reads nothing back.
   *
   * :param handler: The function, called with no arguments.
   */
  listen(handler) {
    this.listeners.push(handler);
  }

  /**
   * Call every listener. One that fails is logged and the others still run.
   */
  notify() {
    for (const handler of this.listeners) {
      try {
        handler();
      } catch (error) {
        console.error("A page module could not follow the board", error);
      }
    }
  }

  /**
   * Show the latest round: an answer card for each member asked, and the team options.
   * Then tell the listeners.
   */
  renderRound() {
    App.holdPage(() => {
      this.showRound();
      this.notify();
    });
  }

  /**
   * Show the latest round's answer cards and team options.
   */
  showRound() {
    const section = document.querySelector("#answers");
    this.elapsedNodes = [];
    this.renderAskedLayout();
    this.renderAskAgain();
    if (this.round === null) {
      section.hidden = true;
      document.querySelector("#answers-alone").hidden = true;
      this.renderNotAsked();
      this.renderTeams(null);
      this.runClock();
      this.renderSteps();
      this.renderQuestTabs();
      return;
    }
    const state = this.roundState();
    const changes = this.changesSinceAsked();
    section.hidden = false;
    App.setClass(section, "is-earlier", changes !== null);
    document.querySelector("#answers-heading").textContent = changes === null ? App.EARLIER.answers : App.EARLIER.earlier;
    const limit = this.calls && Number.isFinite(this.calls.timeLimitMs) ? Math.round(this.calls.timeLimitMs / 1000) : null;
    const status = document.querySelector("#answers-status");
    status.textContent = App.answersStatus(state, limit, Boolean(this.replay)) + (changes === null ? "" : ` ${App.EARLIER.status}`);
    const cards = [];
    // In the street's order, as they hung before they were asked and as their houses stand.
    for (const answer of [...state.answers].sort((one, other) => App.streetPlace(one) - App.streetPlace(other))) {
      const earlier = changes !== null && (answer.askedAbout || []).some((kind) => changes.kinds.includes(kind) || !this.packageOf(kind));
      cards.push([`${this.round.id} ${answer.handle || answer.siteAddress}`, App.answerCard(answer, this.trackElapsed.bind(this, this.askedAt), earlier)]);
    }
    // Only the card whose answer came changes. One that still waits stays on the page, so the clock
    // moves on the seconds in it, not those in the one drawn now.
    for (const [card, shown] of StillList.draw(this.answerList, cards)) {
      const seconds = shown === card ? null : shown.querySelector(".elapsed");
      if (seconds !== null && !this.elapsedNodes.some(({node}) => node === seconds)) {
        this.trackElapsed(this.askedAt, seconds);
      }
    }
    this.elapsedNodes = this.elapsedNodes.filter(({node}) => node.isConnected !== false);
    this.renderNotAsked();
    // The note under the answers says where the shop's figures came from (README 4.5).
    document.querySelector("#answers-note").textContent = state.answers.some((answer) => answer.yours) ? App.YOURS_WORDS.answersNote : App.ANSWERS_NOTE;
    // What "at the earliest" leaves open, once under the cards, when a card shows such a date.
    document.querySelector("#answers-alone").hidden = !state.answers.some((answer) => (answer.takes || []).some((take) => take.quote));
    this.renderTeams(state);
    this.runClock();
    this.renderSteps();
    this.renderQuestTabs();
  }

  /**
   * A bill's drawn portrait (step 4b): decoration, drawn by board-world.css from the card's
   * data-handle.
   *
   * :return: The element.
   */
  static bust() {
    const bust = App.element("span", undefined, "bill-bust");
    bust.setAttribute("aria-hidden", "true");
    return bust;
  }

  /**
   * The street's members this round did not ask, each as their bill with nothing pinned on
   * it: "Not asked in this run." (step 4b; no reason is given, because none is known). In its
   * own list beside the answers (#not-asked-list), so the answers' list holds answers only.
   */
  renderNotAsked() {
    const list = document.querySelector("#not-asked-list");
    if (!list) {
      return;
    }
    const asked = this.round === null ? null : new Set(this.round.members.map((member) => member.handle));
    const items = [];
    for (const member of asked === null ? [] : Directory.MEMBERS.filter((each) => !asked.has(each.handle))) {
      const item = App.element("li", undefined, "not-asked");
      const card = App.element("article", undefined, "shop is-not-asked");
      const address = Directory.addressText(member.siteUrl);
      card.setAttribute("aria-label", `${member.name}, ${address}`);
      card.setAttribute("data-handle", member.handle);
      const front = App.element("div", undefined, "shop-front");
      const sign = App.element("header", undefined, "shop-sign");
      sign.append(App.element("h4", member.name, "shop-name face"), App.element("span", address, "addr"));
      front.append(App.bust(), sign);
      card.append(front, App.element("p", "Not asked in this run.", "not-asked-line"));
      item.append(card);
      items.push([member.handle, item]);
    }
    StillList.draw(list, items);
    list.hidden = items.length === 0;
  }

  /**
   * The packages as slips along the foot of the quest sheet (step 4b): before anyone is
   * asked, each hangs there; in a round, a slip a member took is gone (its stub stays, with who
   * took it), one that somebody is still asked about says "Still asking…", one asked about and
   * taken by nobody hangs on and says "Nobody took it.", and one nobody was asked about says
   * so. From the board's packages and the round's own answers; no figure. Each has its second line
   * from the start of the round, so the sheet over the answers does not grow with the first one.
   */
  renderQuestTabs() {
    const list = document.querySelector("#quest-tabs");
    if (!list) {
      return;
    }
    const state = this.round === null ? null : this.roundState();
    const answers = state === null ? [] : state.answers.filter((answer) => answer.status !== "waiting" && answer.status !== "reading");
    const changes = this.changesSinceAsked();
    const items = [];
    for (const item of this.packages) {
      const slip = App.element("li");
      let mark = "open";
      let words = "";
      if (state !== null) {
        const takers = answers.filter((answer) => answer.status === "stands" && (answer.takes || []).some((take) => take.kind === item.kind));
        const asked = state.answers.filter((answer) => (answer.askedAbout || []).includes(item.kind));
        if (changes !== null && changes.kinds.includes(item.kind)) {
          mark = "changed";
          words = App.EARLIER.tab;
        } else if (takers.length) {
          mark = "taken";
          words = `${TeamOptions.listText(takers.map((answer) => MemberRules.shortName({name: String(answer.name)})))} ${takers.length === 1 ? "takes" : "take"} it`;
        } else if (asked.some((answer) => !answers.includes(answer))) {
          words = "Still asking…";
        } else if (asked.length) {
          mark = "nobody";
          words = "Nobody took it.";
        } else {
          mark = "not-asked";
          words = "Nobody was asked.";
        }
      }
      slip.setAttribute("data-state", mark);
      slip.append(App.element("span", item.label, "tab-label"));
      if (words) {
        slip.append(App.element("span", words, "tab-state"));
      }
      // A slip in another state is another slip: torn off, it has no frame, and what was painted for
      // the frame (js/board-grid.js) would stay on it.
      items.push([`${item.kind} ${mark}`, slip]);
    }
    list.hidden = items.length === 0;
    StillList.draw(list, items);
  }

  /**
   * Lay the Members step out for what the visitor does there. Before a round: the
   * members found, the approval, then Back and See teams. Once a round starts: its
   * answers first, then Back and See teams, then "Change who is asked", folded, with the
   * members found and the approval inside. The fold moves in the page itself, not only on
   * screen, so the keyboard meets things in the order the eye does. It changes only when
   * a round starts or the board has none, so it never closes under the visitor's hands.
   */
  renderAskedLayout() {
    const asked = this.round !== null;
    if (this.askedLayout === asked) {
      return;
    }
    this.askedLayout = asked;
    document.querySelector("#who-asked-summary").hidden = !asked;
    this.whoAsked.open = !asked;
    const anchor = document.querySelector(asked ? "#see-teams-note" : "#members-heading");
    // The tests' stand-in page has no tree to move things in.
    if (typeof anchor.after === "function") {
      anchor.after(this.whoAsked);
    }
  }

  /**
   * After the board changed, bring the approval out from "Change who is asked" to the top of the
   * Members step, over the answers, with what changed; and say it beside the chat too, where the
   * change was asked for (on a phone the board is out of sight there). Asking again, or the board
   * put back as it was, folds the approval in again. A recorded run has no answer to a changed
   * question, so its approval stays where it is.
   */
  renderAskAgain() {
    const changes = this.replay ? null : this.changesSinceAsked();
    const again = changes !== null;
    document.querySelector("#ask-heading").textContent = again ? App.EARLIER.again : App.EARLIER.asked;
    this.renderAskChanged();
    document.querySelector("#chat-ask-again").hidden = !again;
    this.showChange(again ? this.scopeText() : null);
    if (this.askingAgain === again) {
      return;
    }
    this.askingAgain = again;
    // Over the answers the bills are folded away: who is asked, and what, is the list, open.
    document.querySelector("#ask-words").open = again;
    const panel = document.querySelector("#ask-panel");
    // The tests' stand-in page has no tree to move things in.
    if (typeof panel.contains !== "function" || typeof panel.after !== "function") {
      return;
    }
    const held = panel.contains(document.activeElement) ? document.activeElement : null;
    if (again) {
      document.querySelector("#members-heading").after(panel);
    } else {
      this.candidateList.after(panel);
    }
    // Moving it takes the focus out of it.
    if (held !== null) {
      held.focus({preventScroll: true});
    }
  }

  /**
   * Say what changed since the answers, and what the Ask button does about it as the ticks are.
   */
  renderAskChanged() {
    const changes = this.replay ? null : this.changesSinceAsked();
    const line = document.querySelector("#ask-changed");
    const text = changes === null ? "" : `${changes.text} ${this.askAgainWords(changes)}`;
    // The line is read out when it changes, not each time it is drawn.
    if (line.textContent !== text) {
      line.textContent = text;
    }
    line.hidden = changes === null;
  }

  /**
   * Bring "Ask again" into the window (revealAskAgain()) once for each change made beside the
   * Members step, in the chat. Where the chat stands under the board (a phone), the visitor is at
   * the chat: it stays where they see it, with "Go to Ask again" under it (js/chat-place.js). Not
   * while they write in the chat, nor when they have gone on to read the board since: what they read
   * stays, and "Go to Ask again" beside it leads there. Nor while the request is being edited: its
   * "Done" does it.
   *
   * :param scope: The changed board's scopeText(), or null when it has not changed.
   */
  showChange(scope) {
    const fresh = scope !== null && scope !== this.changeShown;
    this.changeShown = scope;
    if (!fresh || this.editingRequest || this.chatPlace === null) {
      return;
    }
    // After the redraw this is part of.
    queueMicrotask(() => {
      if (!this.askingAgain) {
        return;
      }
      if (!this.chatPlace.isBeside()) {
        this.chatPlace.show(document.querySelector("#chat-ask-again"));
      } else if (this.currentStep() === "members" && !this.chatPlace.isWriting() && !this.chatPlace.reading) {
        this.revealAskAgain();
      }
    });
  }

  /**
   * Where the page goes to have "Ask again" in the window: nowhere when all of it is there; else
   * with "2. Members" over it at the window's top, or, when its button would then be under the
   * window's foot, with its own top there.
   *
   * :param box: {top, foot, heading, inset, height}: the panel's top, its Ask button's lower edge
   *   and the step's heading's top, from the window's top; how much of the window's top is
   *   covered; and the window's height.
   * :param going: True for the place itself, wherever the page is now.
   * :return: How far to scroll, in pixels; 0 to stay.
   */
  static panelPlace({top, foot, heading, inset, height}, going = false) {
    if (!going && top >= inset && foot <= height) {
      return 0;
    }
    const far = heading - inset - App.TABS_GAP;
    // Half the gap over the panel alone: the heading's lower edge would show in the whole one.
    return foot - far > height ? top - inset - App.TABS_GAP / 2 : far;
  }

  /**
   * Bring "Ask again" into the window, from what changed to its button, unless it is there
   * (panelPlace()): smoothly, or at once with reduced motion. While members still answer the
   * earlier question, the slips above it change, so it is held there until they are done. It
   * moves no focus.
   *
   * :return: True when the page was asked to scroll.
   */
  revealAskAgain() {
    const [panel, button, heading] = ["#ask-panel", "#ask-button", "#members-heading"].map((id) => document.querySelector(id));
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || [panel, button, heading].some((node) => !node || typeof node.getClientRects !== "function")) {
      return false;
    }
    const far = (going) => {
      if (!panel.getClientRects().length || !button.getClientRects().length) {
        return null;
      }
      return App.panelPlace({
        top: panel.getBoundingClientRect().top,
        foot: button.getBoundingClientRect().bottom,
        heading: heading.getBoundingClientRect().top,
        inset: App.stickyInset(),
        height: window.innerHeight,
      }, going);
    };
    if (!far(false)) {
      return false;
    }
    App.travel(() => {
      const way = far(true);
      return way === null ? null : App.pastTabs(Math.max(0, Math.round(window.scrollY + way)));
    }, () => this.answersComing());
    return true;
  }

  /**
   * "Go to Ask again", beside the chat and on Teams: the Members step, where the approval stands
   * over the earlier answers; or Scope, where members are found, when none are on the board.
   */
  onAskAgainClick() {
    if (!this.goToStep("members", true).ok) {
      this.goToStep("scope", true);
    }
  }

  /**
   * Say how many members' agents answered: while they are asked, with how long the page waits for
   * each; after it, from where, with the names of those that gave no answer.
   *
   * :param state: The round's state from roundState().
   * :param limitSeconds: How long the page waits for each member, in seconds, from the
   *   connector (js/member-calls.js), or null when it is not known.
   * :param replaying: Whether the round is a recorded run's.
   * :return: The line.
   */
  static answersStatus(state, limitSeconds = null, replaying = false) {
    const count = `${state.answered} of ${state.asked} answered`;
    // T28 part C: the visitor's shop answers from this browser, members from their sites.
    const yours = state.answers.some((answer) => answer.yours);
    // While they answer, only the number changes: who is still asked, whose answer is being checked
    // and who gave none is on each one's own card. The rest is about as long as what stands here
    // afterwards, so the cards under it stay where they are.
    if (state.status === "asking") {
      const wait = limitSeconds === null ? "" : ` Each has ${Figures.count(limitSeconds, "second", "seconds")}.`;
      return `${count}.${replaying ? " Replayed faster; each is checked against its own site now." : (yours ? " Members answer from their own sites, your shop from this browser." : wait)}`;
    }
    const all = state.answered > 0 && state.answered === state.asked;
    if (yours && all) {
      const members = state.asked - 1;
      const from = members === 0 ? "your shop, from this browser."
        : `${App.NUMBER_WORDS[members] || members} ${members === 1 ? "member from its own site" : "members from their own sites"}, your shop from this browser.`;
      return `${count}: ${from}`;
    }
    // The model the agents ran on is said once, under the conversation and in the record
    // of what left this browser, so this line does not repeat it.
    // A recorded run: the line says how many replayed answers were checked against their
    // site now and matched, and which could not be checked, and why. It never says an
    // answer was checked when its site could not be read or has changed.
    if (state.answers.some((answer) => answer.replayed && !answer.replayed.missing)) {
      return App.replayedStatus(state, count);
    }
    if (all) {
      return `${count}, each from its own site.`;
    }
    const parts = [`${count}.`];
    if (state.noAnswer.length) {
      parts.push(`No answer from ${TeamOptions.listText(state.noAnswer)}.`);
    }
    if (state.answered > 0) {
      parts.push(yours
        ? "Each member's agent that answered did so from its own site; your shop's, from this browser."
        : "Each agent that answered did so from its own site.");
    }
    return parts.join(" ");
  }

  /**
   * The answers' line once a recorded run's round is done: how many answered, how many were
   * checked against their own site now and matched, and each one that could not be checked,
   * with why. That they are replayed, and the day their dates count from, are in the band.
   *
   * :param state: The round's state from roundState().
   * :param count: "N of M answered".
   * :return: The line.
   */
  static replayedStatus(state, count) {
    const replayed = state.answers.filter((answer) => answer.replayed && !answer.replayed.missing);
    const checked = replayed.filter((answer) => ["stands", "rejected"].includes(answer.status));
    const matched = checked.filter((answer) => answer.status === "stands");
    // A rule a member added since is not in the recorded answer: said, so nobody takes the
    // answer for one given under it.
    const since = matched.filter((answer) => answer.siteCheck && answer.siteCheck.added)
      .map((answer) => `Since the recording, ${answer.name}'s site added ${answer.siteCheck.added.map((rule) => `“${rule}”`).join(" and ")}`);
    if (state.answered === state.asked && matched.length === replayed.length) {
      return [`${count}, each checked against its own site now.`, ...since].join(" ");
    }
    const parts = [`${count}.`];
    if (state.noAnswer.length) {
      parts.push(`No answer from ${TeamOptions.listText(state.noAnswer)}.`);
    }
    const names = (list) => TeamOptions.listText(list.map((answer) => answer.name));
    if (matched.length) {
      parts.push(`${matched.length} checked against ${matched.length === 1 ? "its own site" : "their own sites"} now and matched: ${names(matched)}.`);
    }
    const differ = checked.filter((answer) => answer.status !== "stands");
    if (differ.length) {
      parts.push(`${differ.length} checked against ${differ.length === 1 ? "its own site" : "their own sites"} now and did not match: ${names(differ)}.`);
    }
    const unchecked = replayed.filter((answer) => answer.status === "unchecked");
    if (unchecked.length) {
      parts.push(`${unchecked.length} could not be checked: ${unchecked.map((answer) => App.uncheckedReason(answer)).join("; ")}.`);
    }
    const unclear = replayed.filter((answer) => answer.status === "unclear");
    if (unclear.length) {
      parts.push(`${unclear.length} could not be read as an answer: ${names(unclear)}.`);
    }
    return [...parts, ...since].join(" ");
  }

  /**
   * Why a replayed answer could not be checked against its member's site now.
   *
   * :param answer: The answer, with name and siteCheck.
   * :return: The reason, such as "Tomás Rivera's site could not be read now".
   */
  static uncheckedReason(answer) {
    const state = answer.siteCheck ? answer.siteCheck.state : null;
    if (state === "changed") {
      return `${answer.name}'s site has changed since the recording`;
    }
    if (state === "unrecorded") {
      return `the recording has no read of ${answer.name}'s site for it`;
    }
    return `${answer.name}'s site could not be read now`;
  }

  /**
   * Keep one waiting line's seconds, so the clock moves them on.
   *
   * :param since: When the wait started, in milliseconds, or null when not known.
   * :param node: The element that shows the seconds.
   */
  trackElapsed(since, node) {
    if (since === null) {
      return;
    }
    node.textContent = App.secondsText(Date.now() - since);
    this.elapsedNodes.push({node: node, since: since});
  }

  /**
   * Write a wait in whole seconds, such as "12 s". Real time from the clock, never an
   * estimate.
   *
   * :param ms: Milliseconds.
   * :return: The text.
   */
  static secondsText(ms) {
    return `${Math.max(0, Math.floor(ms / 1000))} s`;
  }

  /**
   * Say whether two sentences have the same words, ignoring case, quotes, spaces and the
   * full stop: whether an agent's condition is its site's rule, word for word.
   *
   * :param left: One sentence.
   * :param right: The other.
   * :return: True when they match.
   */
  static sameWords(left, right) {
    return App.plainWords(left) === App.plainWords(right);
  }

  /**
   * A sentence's words for comparing: lower case, without quotes, the full stop or extra
   * spaces.
   *
   * :param text: The sentence.
   * :return: The words.
   */
  static plainWords(text) {
    return String(text).toLowerCase().replace(/[“”"'‘’]/g, "").replace(/[.\s]+$/g, "").replace(/\s+/g, " ").trim();
  }

  /**
   * Words that only introduce a rule ("My owner's rule: …", "Mina's site says …"): a
   * condition with nothing but these beside its rules says no more than the rules do. As
   * plainWords() writes them, without the apostrophe.
   */
  static RULE_INTRO = new Set(["also", "and", "as", "by", "from", "is", "my", "of", "our", "owner", "owners", "per", "quote", "quoted", "rule", "rules", "say", "says", "site", "sites", "state", "stated", "states", "the", "their", "these", "this", "under", "work", "working"]);

  /**
   * Find the rules of their site's that an agent's condition is made of, in the site's
   * words. Only a condition that says nothing else is shown as its rules: a rule in place of
   * a longer sentence dropped the rest of it ("Mina starts after 50% is paid upfront, and
   * 'Two rounds of revisions are included.'" showed the revisions alone, QA 12/24).
   *
   * :param condition: The agent's condition.
   * :param rules: The site's rules the answer quoted.
   * :param name: The member's name, which may introduce a rule ("Mina's rule: …").
   * :return: The rules, when the condition is one or more of them and nothing more; else an
   *     empty list, and the condition is to be shown whole.
   */
  static rulesAsCondition(condition, rules, name = "") {
    let left = App.plainWords(condition);
    const held = [];
    const longest = rules.map((rule) => ({rule: rule, words: App.plainWords(rule)})).sort((one, other) => other.words.length - one.words.length);
    for (const {rule, words} of longest) {
      if (words && left.includes(words)) {
        held.push(rule);
        left = left.split(words).join(" ");
      }
    }
    const names = App.plainWords(name).split(" ").flatMap((word) => [word, `${word}s`]);
    const more = (left.match(/[\p{L}\p{N}$€£¥%]+/gu) || []).some((word) => !App.RULE_INTRO.has(word) && !names.includes(word));
    return more ? [] : rules.filter((rule) => held.includes(rule));
  }

  /**
   * Whether an agent's condition holds a rule, word for word: the rule is then on the card
   * already, with the rest of the sentence.
   *
   * :param condition: The agent's condition, or nothing.
   * :param rule: The rule.
   * :return: True when it does.
   */
  static holdsRule(condition, rule) {
    return Boolean(condition) && App.plainWords(condition).includes(App.plainWords(rule));
  }

  /**
   * What a member's agent wrote, word for word, behind a press: what stands on the card is what code
   * read in it and checked, and a model's own sentence beside that reads as checked too (jury 12/25,
   * where its beginning also stopped half way).
   *
   * :param words: A list of [label, text].
   * :param yours: Whether it is the visitor's own shop's agent.
   * :return: The fold.
   */
  static agentWords(words, yours) {
    const agent = yours ? "Your agent" : "Their agent";
    const mine = (label) => (yours
      ? label.replace(/^Condition, as their agent/, "Condition, as your agent").replace(/^Their agent/, "Your agent").replace("their agent's", "your agent's")
      : label);
    const all = App.element("details", undefined, "agent-words");
    all.append(App.element("summary", yours ? "All your agent wrote" : "All their agent wrote"));
    for (const [label, text] of words) {
      const line = App.element("p");
      line.append(App.element("b", `${words.length === 1 ? `${agent} wrote` : mine(label)}: `), text);
      all.append(line);
    }
    return all;
  }

  /**
   * Start the one-second clock while something waits (the assistant splitting the
   * request, or a member's agent in the round), and stop it when nothing does.
   */
  runClock() {
    const waiting = this.working() || this.elapsedNodes.length > 0;
    if (waiting && this.clock === null) {
      this.clock = setInterval(this.tick.bind(this), 1000);
      // A waiting clock must not keep Node's test process alive.
      if (typeof this.clock.unref === "function") {
        this.clock.unref();
      }
    } else if (!waiting && this.clock !== null) {
      clearInterval(this.clock);
      this.clock = null;
    }
  }

  /**
   * Move every waiting line's seconds on, from the clock.
   */
  tick() {
    const now = Date.now();
    for (const entry of this.elapsedNodes) {
      entry.node.textContent = App.secondsText(now - entry.since);
    }
    if (this.splitSince !== null && this.working()) {
      document.querySelector("#split-elapsed").textContent = App.secondsText(now - this.splitSince);
    }
  }

  /**
   * Say that an answer gives a right date with another day's name: what the agent wrote, what
   * the member's site states, and that only the weekday is wrong. The answer stands with it.
   *
   * :param slip: One of the answer's weekdaySlips (MemberAnswer.weekdaySlips()).
   * :param yours: True for the visitor's own shop.
   * :return: The sentence.
   */
  static weekdayNote(slip, yours) {
    const agent = yours ? "your agent" : "their agent";
    // The site's quotes give the deadline back; when none did, the day is the calendar's.
    const right = slip.bySite ? `${yours ? "your shop's page" : "their site"} states ${slip.day}` : `that day is ${slip.day}`;
    return `Same date, wrong weekday: ${agent} wrote ${slip.said}; ${right}.`;
  }

  /**
   * The same sentence as the card's line. Each of its two dates stays on one line: the line is
   * about the weekday, and "wrote Wed," at a line's end parted it from its date.
   *
   * :param slip: One of the answer's weekdaySlips.
   * :param yours: True for the visitor's own shop.
   * :return: The paragraph.
   */
  static weekdayLine(slip, yours) {
    const line = App.element("p", undefined, "weekday-slip");
    let rest = App.weekdayNote(slip, yours);
    for (const date of [slip.said, slip.day]) {
      const at = rest.indexOf(date);
      if (at >= 0) {
        line.append(rest.slice(0, at), App.element("span", date, "whole-date"));
        rest = rest.slice(at + date.length);
      }
    }
    line.append(rest);
    return line;
  }

  /**
   * Build one member's answer card: what their agent decided, the owner's rule it quoted,
   * and beside it the numbers from the member's own site; or why the answer was left out.
   *
   * While their agent is asked, the card says so with their site's address ("Asking
   * localhost:8081…") and the seconds since the visitor approved the round; while their
   * site is read, the round's verdict ("Checking their own site"). A card whose agent gave
   * no answer says why, and how to try again.
   *
   * :param answer: One answer from MemberRound.answerState().
   * :param track: A function that keeps the element showing a waiting card's seconds, so
   *   the page's clock moves it on; or null for no seconds.
   * :param earlier: True when what they were asked about has changed on the board since.
   * :return: The card.
   */
  static answerCard(answer, track = null, earlier = false) {
    const waiting = answer.status === "waiting" || answer.status === "reading";
    const declinedAll = answer.status === "stands" && answer.takes.length === 0;
    // T28 part C: the visitor's shop hangs the same sign in pine, "only in this browser"
    // where a member's has its address, and its words are "your" where a member's are "their".
    const yours = answer.yours === true;
    const their = yours ? "your shop's page" : "their site";
    let className = yours ? "shop is-yours" : "shop";
    if (waiting) {
      className = `${className} is-waiting`;
    } else if (declinedAll) {
      className = `${className} is-declined`;
    } else if (answer.status !== "stands") {
      className = `${className} is-left-out`;
    }
    const item = App.element("li");
    const card = App.element("article", undefined, className);
    card.setAttribute("aria-label", yours ? `${answer.name}, your shop, ${answer.siteAddress}` : `${answer.name}, ${answer.siteAddress}`);
    card.setAttribute("data-status", answer.status);
    if (waiting) {
      card.setAttribute("aria-busy", "true");
    }
    // Step 4b: the member's bill, their drawn portrait over their name (board-world.css draws it
    // by handle; a member added by address gets the pencilled outline).
    if (answer.handle) {
      card.setAttribute("data-handle", answer.handle);
    }
    const front = App.element("div", undefined, "shop-front");
    const sign = App.element("header", undefined, "shop-sign");
    sign.append(App.element("h4", answer.name, "shop-name face"));
    sign.append(App.element("span", answer.siteAddress, "addr"));
    front.append(App.bust(), sign);
    const body = App.element("div", undefined, "shop-body");
    // What the agent was asked is in the approval and in the record of what left this
    // browser, word for word, so the card does not repeat it.
    const asking = yours ? "Asking your shop's agent, in this browser…" : `Asking ${answer.siteAddress}…`;
    const verdict = App.element("p", answer.status === "waiting" ? asking : (yours ? App.yoursVerdict(answer.verdict) : answer.verdict), "verdict");
    if (earlier && answer.status === "stands") {
      card.setAttribute("data-earlier", "");
      verdict.textContent = App.EARLIER.verdict;
    }
    // An answer that passed every check starts with what they take and what they decline: a word
    // over it ("Answer stands") only made a newcomer ask what else it could do. That code checked
    // it is said once, under the answers (ANSWERS_NOTE).
    if (answer.status !== "stands" || earlier) {
      body.append(verdict);
    }
    // A replayed answer is said once, in the answers' status line (replayedStatus()), not
    // on every card. A card whose check failed still says so below ("Not checked: …").
    if (waiting && track !== null) {
      // Real seconds since the visitor approved the round, moved on by the page's clock.
      const seconds = App.element("span", "", "elapsed");
      if (answer.status === "reading") {
        // The seconds count from the approval, not from the check, so they say so.
        verdict.append(" (", seconds, " since you asked)");
      } else {
        verdict.append(" ", seconds);
      }
      track(seconds);
    }
    // First under the name; on a card turned away for something else, after the reasons, so it
    // neither softens nor hides them.
    const slips = (answer.weekdaySlips || []).map((slip) => App.weekdayLine(slip, yours));
    if (answer.status === "stands") {
      body.append(...slips);
    }
    if (answer.takes) {
      const claims = App.element("ul", undefined, "claims");
      const shown = new Set(answer.takes.map((take) => take.rule).filter(Boolean));
      // What they turn down hangs first, right under their name and address, so that who said no is
      // read with the no. What they take is under it, in the same window.
      for (const decline of answer.declines) {
        const line = App.element("li", undefined, "is-decline");
        const claim = App.element("p", undefined, "claim-line");
        claim.append(App.element("span", "Declines", "claim-verb"), App.element("span", decline.label, "claim-what"));
        line.append(claim);
        for (const [className, text] of App.declineLines(decline, answer)) {
          line.append(App.element("p", text, className));
        }
        for (const rule of [...(decline.rules || []), ...(decline.siteRule ? [decline.siteRule] : [])]) {
          shown.add(rule);
        }
        claims.append(line);
      }
      for (const take of answer.takes) {
        // Taken under a rule of theirs that the label leaves open (MemberRound.wordsIn()): the card
        // never says a plain "Takes" over it, and their own sentence stands with the heading.
        const line = App.element("li", undefined, take.condition ? "is-take is-conditional" : "is-take");
        const claim = App.element("p", undefined, "claim-line");
        claim.append(App.element("span", App.takesText(take), "claim-verb"), App.element("span", take.label, "claim-what"));
        line.append(claim);
        if (take.condition) {
          line.append(App.element("p", take.rule ? `Condition: “${take.rule}”` : `Condition: ${their} gives this work in ${take.language}.`, "rule-quoted claim-rule"));
        }
        if (take.quote) {
          // The member's quote for this package on its own, started now: in a team, a package that
          // waits for another starts later, never sooner, so the date is the earliest one. The team
          // options give the team's dates (#answers-alone).
          const figures = App.element("p", undefined, "figures");
          const done = App.element("span", "Done ");
          // one line says how early and how long: a slip must fit under the street's houses with the
          // others (js/street-strip.js), so nothing on it takes a line that it does not need
          done.append(App.element("span", take.quote.finish.day, "whole-date"), " ", App.element("span", "at the earliest", "whole-date"),
            ". ", App.element("span", Figures.hours(take.quote.hours), "whole-date"), ".");
          figures.append(App.element("span", take.quote.price, "money"), done);
          line.append(figures);
          if (!take.quote.meetsDeadline) {
            line.append(App.element("p", "Finishes after your deadline.", "claim-late"));
          }
          if (take.quote.rush) {
            line.append(App.element("p", take.quote.rush, "claim-rush"));
          }
        }
        if (take.condition && !(take.language && earlier)) {
          // Once the board changed, how to ask for another language is said over the answers.
          line.append(App.element("p", take.language ? App.OTHER_LANGUAGE : App.CHECK_RULE, "claim-cond"));
        }
        claims.append(line);
      }
      body.append(claims);
      if (answer.offered) {
        // Kinds their agent took without being asked: set aside, never in a team.
        body.append(App.element("p", `Also offered ${TeamOptions.listText(answer.offered.map((entry) => entry.kind))} without being asked.`, "claim-offered"));
      }
      // A condition that is one of their site's rules, or several and nothing more, is quoted
      // from the site. Any other is the agent's own, whole: a rule it holds is part of it and
      // never stands for the rest. Words that only introduced a rule are kept under "All
      // their agent wrote".
      const rules = answer.rulesQuoted.filter((rule) => !shown.has(rule));
      const asRules = answer.condition ? App.rulesAsCondition(answer.condition, rules, answer.name) : [];
      const words = [];
      let more = false;
      if (answer.condition && !asRules.length) {
        body.append(App.element("p", `Condition: ${answer.condition}`, "claim-cond"));
        words.push(["Condition, as their agent wrote it", answer.condition]);
      } else if (answer.condition && !App.sameWords(asRules.join(" "), answer.condition)) {
        more = true;
        words.push(["Condition, as their agent wrote it", answer.condition]);
      }
      if (answer.ruleRetold) {
        more = true;
        words.push(["Condition, as their agent wrote it", answer.ruleRetold]);
      }
      for (const rule of rules) {
        if (asRules.includes(rule)) {
          body.append(App.element("p", `Condition, as ${their} states it: “${rule}”`, "rule-quoted"));
        } else if (!App.holdsRule(answer.condition, rule)) {
          body.append(App.element("p", `Rule it quoted, as ${their} states it: “${rule}”`, "rule-quoted"));
        }
      }
      if (answer.agentNote) {
        more = true;
        words.push(["Their agent also wrote", answer.agentNote]);
      }
      // What their agent put on the CONDITIONS line that only restates the quote: no
      // condition, so not shown or counted as one, and kept word for word here.
      if (answer.agentAside) {
        more = true;
        words.push(["Not a condition, on their agent's CONDITIONS line", answer.agentAside]);
      }
      // A condition that is on the card whole, and nothing else, is not said twice.
      if (more) {
        body.append(App.agentWords(words, yours));
      }
      if (answer.checked === false) {
        body.append(App.element("p", yours ? "Not checked: your shop's page could not be read, so no figure or rule here is checked against it." : (answer.siteCheck && answer.siteCheck.state === "changed" ? App.NOT_CHECKED_CHANGED : App.NOT_CHECKED), "figures-source"));
      }
    }
    if (answer.agentText) {
      body.append(App.agentWords([["Their agent wrote", answer.agentText]], yours));
    }
    if (answer.problem) {
      body.append(App.element("p", answer.problem, "answer-problem"));
    }
    if (answer.mismatches) {
      const list = App.element("ul", undefined, "mismatches");
      for (const entry of answer.mismatches) {
        // "quoted" is for what a quote gave; "states" for a rule's or the profile's figure.
        const gave = `${entry.stated ? "states" : "quoted"} ${entry.site.length ? entry.site.join(", ") : "no such figure"}`;
        let text = yours
          ? `Your agent wrote ${entry.said}. Your shop's page ${gave}.`
          : `Their agent wrote ${entry.said}. Their site ${gave}.`;
        if (entry.type === "quote") {
          text = `${entry.said}. ${entry.site.join(" ")}`;
        } else if (entry.type === "concession") {
          // No agent negotiates: the concession, in the agent's words, and what the
          // member's own site states, if anything.
          text = `Their agent offered “${entry.said}”. ${entry.site.length ? `Their site states only: ${entry.site.map((said) => `“${said}”`).join(", ")}.` : "Their site quotes no discount."}`;
        }
        list.append(App.element("li", text));
      }
      body.append(list);
    }
    if (answer.status !== "stands") {
      body.append(...slips);
    }
    if (!waiting && answer.status !== "stands") {
      body.append(App.element("p", "Left out of the team options.", "left-out"));
    }
    // A recorded run has no other answer to replay: asking again changes nothing.
    if (answer.status === "no_answer" && !(answer.replayed && answer.replayed.missing)) {
      body.append(App.element("p", App.TRY_AGAIN, "try-again"));
    }
    card.append(front, body);
    item.append(card);
    return item;
  }

  /**
   * The lines under one declined package on an answer card: the owner's rule, and who decided
   * (docs/08-member-reply-protocol.md, section 3). Every word but the rule is the page's own,
   * and the rule is the member's site's, never only the agent's.
   *
   * - "agent": their agent judged it, by a rule it quoted that code found on their site.
   * - "agent-no-rule": their agent judged it and gave no rule. Their site's word list may
   *   refuse the package too; its rule is then shown as the site's.
   * - "site": their agent took it, and only their site's word list refused it.
   * - none, for an answer recorded before the agent judged the rules itself
   *   (MemberRound.tellsWhoDecided()): the site's refusal alone, as that recording had it.
   *
   * :param decline: One of MemberRound.answerState()'s declines.
   * :param answer: The answer, for the member's name and whether it is the visitor's shop's.
   * :return: The lines, each [class, text].
   */
  static declineLines(decline, answer) {
    const yours = answer.yours === true;
    const first = MemberRules.shortName({name: String(answer.name)});
    const quoted = (rules) => rules.map((rule) => `“${rule}”`).join(" ");
    if (!decline.decidedBy) {
      return decline.siteRule
        ? [["rule-quoted", `${yours ? "Your shop's page refuses it by your rule" : "Their site refuses it by their rule"}: ${quoted([decline.siteRule])}`]]
        : [];
    }
    const agent = yours ? "your agent" : `${first}'s agent`;
    const site = yours ? "your shop's page" : `${first}'s site`;
    const rules = decline.rules || [];
    const many = rules.length > 1;
    const lines = [];
    if (rules.length) {
      lines.push(["rule-quoted", `By ${yours ? "your" : `${first}'s`} rule${many ? "s" : ""}: ${quoted(rules)}`]);
    }
    if (decline.decidedBy === "agent") {
      lines.push(["claim-decided", `Decided by ${agent}. The rule${many ? "s are" : " is"} on ${site}, checked by code.`]);
    } else if (decline.decidedBy === "site") {
      lines.push(["claim-decided", `${agent.charAt(0).toUpperCase()}${agent.slice(1)} took it; ${site} refused it, by its own word list.`]);
    } else {
      lines.push(["claim-decided", `Decided by ${agent}, with no rule given.${answer.agentNote ? " What it wrote is below." : ""}`]);
      if (decline.siteRule) {
        lines.push(["rule-quoted", `${site.charAt(0).toUpperCase()}${site.slice(1)} refuses it too, by this rule: ${quoted([decline.siteRule])}`]);
      }
    }
    return lines;
  }

  /**
   * The verdict on the visitor's shop's answer card, in its words: its page, not "their site".
   *
   * :param verdict: The round's verdict (MemberRound.VERDICTS).
   * :return: The verdict for the shop.
   */
  static yoursVerdict(verdict) {
    return String(verdict)
      .replace("Checking their own site", "Checking your shop's page")
      .replace("not what the member's site quoted", "not what your shop's page quoted")
      .replace("the agent offered a discount its site does not quote", "the agent offered a discount your shop's page does not quote")
      .replace("Not checked: their site could not be read", "Not checked: your shop's page could not be read");
  }

  /**
   * Show the team options of a round: a summary, a row for each labelled option, the
   * chart of every team, and what kept teams from forming.
   *
   * :param state: The round's state from roundState(), or null before the first round.
   */
  renderTeams(state) {
    const placeholder = document.querySelector("#teams-placeholder");
    const summary = document.querySelector("#teams-summary");
    const teams = state === null ? null : state.teams;
    if (teams === null) {
      placeholder.hidden = false;
      placeholder.textContent = state === null
        ? "Team options appear here after members answer."
        : `Team options appear when every member asked has answered or run out of time: ${state.finished} of ${state.asked} so far.`;
      summary.textContent = "";
      this.teamsNote.hidden = true;
      this.teamOptions.replaceChildren();
      this.teamChart.replaceChildren();
      this.teamChart.hidden = true;
      this.teamNotes.replaceChildren();
      this.renderTeamsNext(null);
      return;
    }
    placeholder.hidden = true;
    this.teamsNote.hidden = !(state.upToDate && teams.options.length);
    this.renderTeamsNext(state);
    const notes = [];
    // With team options, the slip under them says what nobody took (renderTeamsNext()).
    // Without, it is one reason there is no option.
    if (!teams.options.length) {
      for (const item of this.round.teams.uncovered) {
        notes.push(App.element("li", `${this.nobodyTookText([item], (entry) => entry.label)}, so no team covers every package. ${this.adviceFor(item)}`));
      }
    }
    for (const entry of teams.leftOut) {
      notes.push(App.element("li", `${entry.member}: ${entry.why}. Left out of the team options.`));
    }
    for (const problem of teams.problems) {
      notes.push(App.element("li", problem));
    }
    this.teamNotes.replaceChildren(...notes);
    const show = state.upToDate && teams.options.length > 0;
    if (!state.upToDate) {
      summary.textContent = "The board changed after these answers, so these teams are for the old board. Ask the members again.";
    } else if (teams.nobodyTook.length && !teams.options.length) {
      summary.textContent = "No team covers every package, so there is no team option.";
    } else if (!teams.options.length) {
      summary.textContent = "No team could be dated and priced from the members' sites.";
    } else {
      // One team needs no sentence: its sheet says what it covers, what it costs and when it is
      // done, and the slip under it what nobody took. With several, how many there are and, when
      // some have no sheet, which are shown and that the chart has every one. With the visitor's
      // shop in some teams, those are compared among themselves (README 4.7).
      const parts = [];
      const missing = this.round.teams.uncovered;
      if (this.onlyYoursTook().length) {
        parts.push(...this.onlyYoursText());
      } else if (teams.combinations > 1) {
        parts.push(`${Figures.count(teams.combinations, "team covers", "teams cover")} ${missing.length ? `all but ${TeamOptions.listText(missing.map((item) => item.label))}` : "every package"}.`);
      }
      if (teams.combinations > 1 && teams.options.length < teams.combinations) {
        parts.push(teams.options.length === 1
          ? `The one below leads on price, speed or conditions; the chart shows all ${teams.combinations}.`
          : `The ${teams.options.length} below lead on price, speed or conditions; the chart shows all ${teams.combinations}.`);
      }
      if (teams.withYours) {
        parts.push(App.YOURS_WORDS.teams);
        if (!teams.options.some((option) => !option.withYours) && !this.onlyYoursTook().length) {
          parts.push("Every team here has your shop, so none can be settled.");
        }
      }
      // One team says it on its own sheet (option-late).
      if (teams.noneMeetsDeadline && teams.combinations > 1) {
        parts.push("No team finishes by your deadline: each needs a later one.");
      }
      summary.textContent = parts.join(" ");
    }
    // Each row with what it is about, so the rows stay as they are when a team is chosen (StillList).
    const rows = [];
    if (show && teams.options.some((option) => option.withYours)) {
      // T28 fix D1: with a team with the visitor's shop shown, the teams are grouped, the ones
      // that can be settled first, and each team is named among the teams of its own group.
      // With no team that can be settled, only the shop's group shows (and the next step).
      const groups = [
        {heading: App.TEAM_GROUPS.settle, options: teams.options.filter((option) => !option.withYours), count: teams.combinations - teams.withYours},
        {heading: App.TEAM_GROUPS.yours, options: teams.options.filter((option) => option.withYours), count: teams.withYours},
      ];
      for (const group of groups) {
        if (group.options.length) {
          rows.push([
            [this.round.id, group.heading, ...group.options.map((option) => option.id)].join(" "),
            this.optionGroup(group.heading, group.options.map((option) => this.optionRow(option, teams.chosen, group.count, true))),
          ]);
        }
      }
    } else if (show) {
      for (const option of teams.options) {
        rows.push([`${this.round.id} ${option.id}`, this.optionRow(option, teams.chosen, teams.combinations)]);
      }
    }
    StillList.draw(this.teamOptions, rows);
    // With one team there is nothing to compare, so no chart: its row says it all.
    const chart = show && this.round.teams.combinations.length > 1 ? TeamOptions.chart(this.round.teams.combinations) : null;
    this.teamChart.hidden = chart === null;
    this.teamChart.replaceChildren(...(chart === null ? [] : App.chartParts(chart, this.round.teams)));
  }

  /**
   * List the members whose own site takes a package at its size and who were not asked
   * about it in the latest round.
   *
   * :param item: A package of the round, {kind, label}.
   * :return: Their handles.
   */
  otherTakers(item) {
    const board = this.packageOf(item.kind);
    if (!board || this.round === null) {
      return [];
    }
    return Directory.findMembers(board.kind, board.size, {yours: Boolean(Directory.yours) && !this.replay, added: !this.replay}).members
      .filter((member) => member.takesThisSize && !this.round.members.some((asked) => asked.handle === member.handle && asked.packages.includes(item.kind)))
      .map((member) => member.handle);
  }

  /**
   * Say whether a member asked about a package gave no answer, because their site or agent
   * could not be reached: they may answer when asked again.
   *
   * :param item: A package of the round, {kind, label}.
   * :return: True when at least one of them may still answer.
   */
  mayAnswerAgain(item) {
    return this.round.members.some((member) => member.packages.includes(item.kind) && ["no_answer", "unchecked"].includes(member.status));
  }

  /**
   * What the visitor can do about one package nobody took, only as far as it can be done
   * here: other members are named only when somebody else takes it at its size and was not
   * asked (pre-deploy QA 12/24, defect 3: with nobody left to ask, the line still said "Ask
   * other members" while the box above it had no such button).
   *
   * :param item: The package, {kind, label}.
   * :return: The sentence.
   */
  adviceFor(item) {
    if (this.otherTakers(item).length) {
      return "Ask other members, or change that package.";
    }
    return this.mayAnswerAgain(item)
      ? "Ask again the members who did not answer, or change that package."
      : "Change that package to go on.";
  }

  /**
   * Under the teams, the packages nobody took in the latest round, each on the slip nobody tore
   * off the request ("Nobody took it."), with buttons for what the visitor can do about it, so such
   * a package is never a dead end: change the packages, and ask other members who take them, when
   * some were not asked. Choosing a team without them needs no line: the settle step asks to
   * confirm that. With no team to settle, a sentence says what is left to do, the request
   * included. Shown only for a round that matches the board.
   *
   * :param state: The round's state from roundState(), or null.
   */
  renderTeamsNext(state) {
    const box = this.teamsNext;
    if (state !== null && state.teams !== null && !state.upToDate && !this.replay) {
      const actions = App.element("div", undefined, "next-steps-actions");
      actions.append(App.button("Go to Ask again", "Go to Ask again", this.onAskAgainClick.bind(this)));
      box.removeAttribute("data-torn");
      box.replaceChildren(App.element("p", this.changesSinceAsked().text, "next-steps-text"), actions);
      box.hidden = false;
      return;
    }
    const ready = state !== null && state.upToDate && state.teams !== null;
    // What only the visitor's shop took is left out of every team that can be settled, like
    // what nobody took (README 4.7).
    const onlyYours = ready ? this.onlyYoursTook() : [];
    const missing = ready ? [...this.round.teams.uncovered, ...onlyYours] : [];
    const hasTeams = ready && state.teams.options.some((option) => onlyYours.length === 0 || !option.withYours);
    // One that a member with their own site can still be asked about: with no team to settle
    // otherwise, that comes first. A member who declined it, or a street where nobody takes
    // it, is no way out, and is never offered as one (QA 12/24).
    const askable = onlyYours.filter((item) => this.otherTakers(item).length > 0);
    if (askable.length && !hasTeams) {
      const text = `To settle, ask a member with their own site for ${TeamOptions.listText(askable.map((item) => item.label))}.`;
      const actions = App.element("div", undefined, "next-steps-actions");
      box.removeAttribute("data-torn");
      actions.append(App.button("Change who is asked", "Change who is asked", this.onChangeWhoClick.bind(this)));
      box.replaceChildren(App.element("p", text, "next-steps-text"), actions);
      box.hidden = false;
      return;
    }
    if (!missing.length) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    const labels = TeamOptions.listText(missing.map((item) => item.label));
    const others = missing.some((item) => this.otherTakers(item).length > 0);
    const retry = missing.some((item) => this.mayAnswerAgain(item));
    const ways = [];
    if (hasTeams) {
      ways.push(`choose a team above and settle without ${labels}`);
    }
    ways.push("change the packages");
    if (others) {
      ways.push("ask other members");
    }
    if (retry) {
      ways.push("ask again the members who did not answer");
    }
    if (!hasTeams) {
      ways.push("change your request");
    }
    const none = onlyYours.map((item) => this.nobodyOnTheStreet(item)).filter(Boolean);
    const text = `${none.map((line) => `${line} `).join("")}Next: ${ways.slice(0, -1).join(", ")}${hasTeams ? "," : ""} or ${ways[ways.length - 1]}.`;
    const actions = App.element("div", undefined, "next-steps-actions");
    if (others) {
      actions.append(App.button("Ask other members", "Ask other members", this.onAskOthersClick.bind(this)));
    }
    if (retry) {
      actions.append(App.button("Ask again", "Ask again", this.onAskOthersClick.bind(this)));
    }
    actions.append(App.button("Change packages", "Change packages", this.onStepClick.bind(this, "scope")));
    if (!hasTeams) {
      actions.append(App.button("Change your request", "Change your request", this.focusRequest.bind(this)));
    }
    // With a team to choose, what nobody took is the slip itself. What only the visitor's shop took is
    // said over the teams (onlyYoursText()), so there the sentence stays.
    const torn = hasTeams && !onlyYours.length;
    box.removeAttribute("data-torn");
    if (torn) {
      box.setAttribute("data-torn", "");
      const slips = App.element("ul", undefined, "torn-slips");
      for (const item of missing) {
        const slip = App.element("li");
        slip.append(App.element("span", item.label, "tab-label"), " ", App.element("span", this.whyLeft(item), "tab-state"));
        slips.append(slip);
      }
      box.replaceChildren(slips, actions);
    } else {
      box.replaceChildren(App.element("p", text, "next-steps-text"), actions);
    }
    box.hidden = false;
  }

  /**
   * Why a package has no member, on its slip, and only what is true (nobodyTookText()).
   *
   * :param item: The package, {kind, label}.
   * :return: The sentence.
   */
  whyLeft(item) {
    if (!this.round.wasAsked(item.kind)) {
      return "Nobody was asked about it.";
    }
    return this.round.everyoneAnswered(item.kind) ? "Nobody took it." : "No answer that stands takes it.";
  }

  /**
   * The packages of the latest round that only the visitor's shop took. Tally House cannot read
   * the shop, so no team that can be settled has them.
   *
   * :return: The packages, each {kind, label}, in board order.
   */
  onlyYoursTook() {
    const teams = this.round && this.round.teams;
    return teams && teams.combinations.length && teams.yoursOnly ? teams.yoursOnly : [];
  }

  /**
   * The team summary's first sentences when only the visitor's shop took some packages: who
   * took them, and how many teams there are with and without them.
   *
   * :return: The sentences.
   */
  onlyYoursText() {
    const only = this.onlyYoursTook();
    const missing = this.round.teams.uncovered;
    const name = (item) => `${TeamOptions.kindName(item.kind)} (${item.label})`;
    const teams = this.round.teams.combinations;
    const shops = teams.filter((combination) => combination.withYours).length;
    const others = teams.length - shops;
    const it = only.length + missing.length === 1 ? "it" : "them";
    return [
      ...(missing.length ? [`${this.nobodyTookText(missing, name, "or")}.`] : []),
      `Only your shop took ${TeamOptions.listText(only.map(name))}, so ${others ? `the teams you can settle leave ${it} out` : "no team here can be settled"}.`,
      `${Figures.count(shops, "team", "teams")} with your shop${others ? `, ${others} without` : ""}.`,
    ];
  }

  /**
   * Say that no member with their own site is left to ask about a package only the visitor's
   * shop took: nobody on the street takes it, or everybody asked declined it.
   *
   * :param item: The package, {kind, label}.
   * :return: The sentence, or "" while somebody can still be asked, or asked again.
   */
  nobodyOnTheStreet(item) {
    const asked = this.round.members.filter((member) => !member.yours && member.packages.includes(item.kind));
    if (this.otherTakers(item).length || asked.some((member) => member.status !== "stands")) {
      return "";
    }
    const who = asked.map((member) => member.name);
    return `Nobody on the street takes ${item.label}${who.length ? `: ${TeamOptions.listText(who)} declined it` : ""}.`;
  }

  /**
   * "Change who is asked": back to the Members step with its fold open, so the visitor can
   * tick a member with their own site.
   */
  onChangeWhoClick() {
    this.goToStep("members", true);
    this.whoAsked.open = true;
  }

  /**
   * Say whether a step can be opened now. Each needs the one before it: Members needs
   * packages and members found for them; Teams, a round whose answers are all in; Settle,
   * a chosen team; Agreement, the arbiter's sheet on the settle step.
   *
   * :param id: A step's id.
   * :return: True when the visitor can move to it.
   */
  stepOpen(id) {
    switch (id) {
      case "scope":
        return true;
      case "members":
        return this.packages.length > 0 && this.candidates.length > 0;
      case "teams":
        return this.stepOpen("members") && this.round !== null && this.round.status === "done";
      case "settle":
        return this.stepOpen("teams") && this.round.chosen !== null;
      case "agreement":
        return this.stepOpen("settle") && this.agreementShown;
      default:
        return false;
    }
  }

  /**
   * The step the board shows: the visitor's step while it is open, or else the latest open
   * step before it, such as Scope once every package is removed.
   *
   * :return: The step's id.
   */
  currentStep() {
    const ids = App.STEPS.map((step) => step.id);
    let index = ids.indexOf(this.step);
    while (index > 0 && !this.stepOpen(ids[index])) {
      index -= 1;
    }
    return ids[Math.max(0, index)];
  }

  /**
   * Move to a step. It keeps everything on the board: packages, members found, ticks,
   * answers, the chosen team and the private terms stay as they are. Moving to Members
   * first finds members for any package that has none found yet, from the directory,
   * which contacts no one.
   *
   * :param id: A step's id.
   * :param focus: True to put focus on the step's heading, for the page's own buttons.
   * :return: {ok: true, step}, or a refusal when the step cannot be opened yet.
   */
  goToStep(id, focus = false) {
    const step = App.STEPS.find((entry) => entry.id === id);
    if (!step) {
      return Packages.refusal(`There is no step "${id}".`, "step");
    }
    if (id === "members" && this.candidates.length && this.packages.some((item) => !this.candidates.some((group) => group.kind === item.kind))) {
      this.candidates = this.packages.map((item) => ({kind: item.kind}));
      this.version += 1;
      this.render();
    }
    if (!this.stepOpen(id)) {
      return Packages.refusal(App.STEP_CLOSED[id], "step");
    }
    const entering = id === "settle" && this.currentStep() !== "settle";
    this.step = id;
    document.querySelector("#step-reason").textContent = "";
    this.renderSteps();
    if (entering) {
      this.showSettle();
    }
    if (focus && id === "members" && this.askingAgain) {
      this.focusAskAgain();
    } else if (focus) {
      this.focusStep(step.heading);
    }
    return {
      ok: true,
      step: id,
    };
  }

  /**
   * Put focus on "Ask again", which is what the Members step is for once the board has changed
   * since the answers, with all of it in the window (revealAskAgain()).
   */
  focusAskAgain() {
    this.revealAskAgain();
    document.querySelector("#ask-heading").focus({preventScroll: true});
  }

  /**
   * Keep the step tabs in view when the step changes: when the board's top (the step tabs,
   * or in a recorded run its banner, which holds Next step and sits right above them) has
   * scrolled above the window, scroll back to just above it, at once. A long step left the
   * page far down; without this the next step would open out of view, or the page would jump
   * to its heading wherever it is. Nothing happens when it is in view.
   *
   * :return: True when the page scrolled.
   */
  revealSteps() {
    const banner = document.querySelector("#replay");
    const inset = App.stickyInset();
    const anchor = this.replay && banner && !banner.hidden && !inset && !App.barAtFoot() ? banner : document.querySelector("#board-steps");
    if (!anchor || typeof anchor.getBoundingClientRect !== "function" || typeof window === "undefined" || typeof window.scrollTo !== "function") {
      return false;
    }
    // A banner that sticks covers the top of the window: the tabs are out of view when they
    // are under it.
    const top = anchor.getBoundingClientRect().top;
    if (!(top < inset)) {
      return false;
    }
    // On Settle the page may sit a little below the tabs, to keep the button in view on a
    // short window (showSettle()); while the Settle heading is in view, leave it there.
    const heading = document.querySelector("#settle-heading");
    if (this.currentStep() === "settle" && heading && typeof heading.getBoundingClientRect === "function"
      && (inset ? heading.getBoundingClientRect().bottom >= inset - App.TABS_GAP - 1 : heading.getBoundingClientRect().top >= 0)) {
      return false;
    }
    App.trip = null;
    window.scrollTo({top: Math.max(0, Math.round(window.scrollY + top - inset - App.TABS_GAP)), left: 0, behavior: "instant"});
    return true;
  }

  /**
   * Bring the Settle step into one view when it opens, whatever the page's scroll: the step
   * tabs go to the top of the window (their banner, in a recorded run, which holds Next step),
   * so the private terms, what goes to Tally House and the Settle button sit below them (below
   * the banner when it sticks to the window's top, with the tabs just under it). When
   * the button still falls under the window's foot (a short laptop window), the page goes on
   * down by what is missing, never past the Settle heading. The jump is instant, so it is
   * the same with reduced motion. It moves no focus.
   *
   * :return: True when the page scrolled.
   */
  showSettle() {
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || typeof document.querySelector !== "function") {
      return false;
    }
    const banner = document.querySelector("#replay");
    const inset = App.stickyInset();
    const anchor = this.replay && banner && !banner.hidden && !inset && !App.barAtFoot() ? banner : document.querySelector("#board-steps");
    if (!anchor || typeof anchor.getBoundingClientRect !== "function") {
      return false;
    }
    const before = window.scrollY;
    App.trip = null;
    window.scrollTo({top: Math.max(0, Math.round(before + anchor.getBoundingClientRect().top - inset - App.TABS_GAP)), left: 0, behavior: "instant"});
    this.keepSettleInView();
    return Math.round(window.scrollY) !== Math.round(before);
  }

  /**
   * Keep the Settle button in the window, on the Settle step: when it is under the window's
   * foot (a short laptop window, or the sentence above it grew a line as the terms filled in),
   * go down by what is missing, never so far that the Settle heading leaves the window, and
   * never up. Nothing happens when the button is in view.
   *
   * On a small phone (360x740) the heading and the button are further apart than the window is high.
   * There the heading may go once the terms are in and Settle works: what stays is the letter with the
   * terms, from its title, or from the cap where the window is lower still, and whatever holds the focus,
   * so what was just filled in and the button are seen together. Not while the cap is being typed: the
   * page does not move under the words. It goes when the cap is left (js/settle-step.js onCapLeave()).
   *
   * :return: True when the page scrolled.
   */
  keepSettleInView() {
    const button = document.querySelector("#settle-button");
    const heading = document.querySelector("#settle-heading");
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || !button || !heading
      || typeof button.getBoundingClientRect !== "function" || typeof heading.getBoundingClientRect !== "function" || this.currentStep() !== "settle") {
      return false;
    }
    App.freeSheet("#settle-sends-strip");
    const foot = App.footInset();
    const missing = button.getBoundingClientRect().bottom - (window.innerHeight - foot - App.TABS_GAP);
    // With no banner over it the heading stays in the window. A banner that sticks takes 97 px of
    // a short window (1280x720: the heading and the button are 655 px apart, the window below the
    // banner 623), so there the heading may go under it, to 8 px past its lower edge, to keep the button.
    const inset = App.stickyInset();
    const box = heading.getBoundingClientRect();
    let room = inset ? box.bottom - inset + App.TABS_GAP : box.top - App.TABS_GAP;
    // Where the letter and the button are further apart than the window is high (390x664, 360x740, or
    // over the recorded run's bar, which takes 103 px), the terms stay from the cap down.
    const terms = document.querySelector("#settle-terms");
    const span = terms && typeof terms.getBoundingClientRect === "function" ? button.getBoundingClientRect().bottom - terms.getBoundingClientRect().top : 0;
    const letter = span > window.innerHeight - foot - inset - 2 * App.TABS_GAP ? document.querySelector("#settle-cap") : terms;
    const active = document.activeElement;
    if (!button.disabled && letter && typeof letter.getBoundingClientRect === "function" && active && active !== document.querySelector("#settle-cap")) {
      // the page itself holds the focus once a phone's keyboard is put away: then the letter alone stays
      const held = active === document.body ? null : active;
      const stays = [letter, held].filter((node) => node && typeof node.getBoundingClientRect === "function").map((node) => node.getBoundingClientRect().top);
      room = Math.max(room, Math.min(...stays) - inset - App.TABS_GAP);
    }
    if (!(missing > 0 && room > 0)) {
      return false;
    }
    App.trip = null;
    window.scrollTo({top: Math.round(window.scrollY + Math.min(missing, room)), left: 0, behavior: "instant"});
    App.tuckTabs();
    return true;
  }

  /**
   * Bring the first team's Choose button into the window as the Teams step opens: "See teams" can
   * be pressed from the window's foot with the page still high (board-world.css, "The way on"), and
   * Choose was then cut by that foot. The page is there at once, lower by what is missing and never so
   * low that the step tabs leave the window, and is held there while the sheets above take their whole
   * pixels (travel()). Choose stands at the team's head, so with the tabs at the window's top it is in
   * every window (p50).
   *
   * :return: True when the page was asked to keep Choose in view.
   */
  keepChooseInView() {
    const tabs = document.querySelector("#board-steps");
    const button = () => document.querySelector("#team-options .option-foot > button");
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function" || !button() || !tabs
      || typeof button().getClientRects !== "function" || !button().getClientRects().length || this.currentStep() !== "teams") {
      return false;
    }
    const start = window.scrollY;
    const furthest = () => Math.max(0, Math.round(window.scrollY + tabs.getBoundingClientRect().top - App.stickyInset() - App.TABS_GAP));
    App.travel(() => {
      const choose = button();
      const whole = choose ? Math.ceil(window.scrollY + choose.getBoundingClientRect().bottom - window.innerHeight + App.TABS_GAP) : start;
      return Math.min(Math.max(start, whole), furthest());
    }, () => false, 0);
    return true;
  }

  /**
   * Put focus on a step's heading after the step changed, with the step tabs in view
   * (revealSteps()): once the page has scrolled back to them, focus does not scroll it again.
   *
   * :param selector: The heading's id selector.
   */
  focusStep(selector) {
    const scrolled = this.revealSteps();
    const node = document.querySelector(selector);
    if (selector === "#members-heading" && this.round === null && this.revealPeople()) {
      node.focus({preventScroll: true});
      return;
    }
    const kept = selector === "#teams-heading" && this.keepChooseInView();
    // revealSteps() has put the page where it should be, also when it left it (Settle, under a
    // sticking banner, may have the heading partly behind it): the focus must not scroll it again.
    if (scrolled || kept || App.stickyInset() > 0) {
      node.focus({preventScroll: true});
    } else {
      node.focus();
    }
  }

  /**
   * Hear from the settle step whether it shows the arbiter's sheet, which opens the
   * Agreement step, and what the sheet says, so the step is named for it.
   *
   * :param shown: True while a sheet is shown.
   * :param outcome: "deal", "no-deal", "unverified" (its signature did not check) or
   *   "other-request" (it did, but the sheet answers another request); "deal" when not given.
   */
  setAgreementShown(shown, outcome = "deal") {
    const kind = Object.hasOwn(App.AGREEMENT_NAMES, outcome) ? outcome : "deal";
    if (this.agreementShown !== Boolean(shown) || (shown && this.agreementOutcome !== kind)) {
      this.agreementShown = Boolean(shown);
      this.agreementOutcome = kind;
      this.renderSteps();
    }
  }

  /**
   * A step's name in the step list: the Agreement step is called for what the arbiter's
   * sheet says.
   *
   * :param step: An entry of STEPS.
   * :return: The name.
   */
  stepName(step) {
    return step.id === "agreement" && this.agreementShown ? App.AGREEMENT_NAMES[this.agreementOutcome] : step.name;
  }

  /**
   * Whether the board is waiting for its packages: a run of the scoper is on that has recorded
   * none yet, or the guildmaster has the request and has recorded none yet.
   */
  working() {
    return (this.splitting.size > 0 && !this.splitDone) || (this.reading && this.packages.length === 0);
  }

  /**
   * The assistant recorded a list while the scoper runs: the board says no more that it is being
   * split, in the same redraw as the packages. The scoper goes on for a while, writing its answer,
   * and the visitor can go on without it (a first rough film, 12/25: "Splitting… 12 s" over four
   * packages). A list that changed nothing leaves the line to the end of the run, which says so.
   */
  packagesCame() {
    if (this.splitting.size > 0 && !this.splitDone && this.splitFrom !== JSON.stringify(this.packages)) {
      this.changeWork(() => {
        this.splitDone = true;
      });
    }
  }

  /**
   * Note that the assistant's scoper started or ended splitting the request, from the
   * runtime's trace (site.js). The Scope step says so while any run is on.
   *
   * :param id: The run's trace span id, or null with running false to end every run.
   * :param running: True when it started, false when it ended.
   */
  setSplitting(id, running) {
    this.changeWork(() => {
      this.splitDone = this.splitDone && !running;
      if (running) {
        this.splitting.add(id);
      } else if (id === null) {
        this.splitting.clear();
      } else {
        this.splitting.delete(id);
      }
    });
  }

  /**
   * Note that the guildmaster was given the request (js/front-door.js "Pin it", or the chat's
   * Send), or that his turn ended (site.js). From the first moment the board shows the request
   * as pinned and that it is being split: he reads it, records it with its deadline and only
   * then starts the scoper, about six seconds in which the board said to ask him.
   *
   * :param on: True when he has it, false when his turn ended or never started.
   */
  setReading(on) {
    clearTimeout(this.readingTimer);
    this.readingTimer = null;
    if (on) {
      this.requestGiven = true;
      this.readingTimer = setTimeout(() => this.endTurn({reason: "unsent"}), App.READING_MS);
      // A waiting timer must not keep Node's test process alive.
      if (this.readingTimer && typeof this.readingTimer.unref === "function") {
        this.readingTimer.unref();
      }
    }
    this.changeWork(() => {
      this.reading = on;
    });
  }

  /**
   * His turn started, so its end will say when the board has stopped waiting. How the turn
   * before it ended is no longer news.
   */
  readingStarted() {
    clearTimeout(this.readingTimer);
    this.readingTimer = null;
    this.turnFrom = JSON.stringify(this.packages);
    if (this.splitEndedAt !== null) {
      this.splitEndedAt = null;
      App.holdPage(() => this.renderSplit());
    }
  }

  /**
   * His turn ended, or never started: the board stops waiting for him, and when no packages
   * came of it the Scope step says how it ended.
   *
   * :param ended: Null when he answered, else {reason, steps} as noAnswerText() takes it.
   */
  endTurn(ended = null) {
    this.hearDeadline();
    const says = ended ? App.noAnswerText(ended) : App.SPLIT_ENDED;
    // The scoper may have ended before he did: the line is up already, and may be wrong now.
    const correct = this.splitEndedAt === this.version && !this.working() && this.splitEnding !== says;
    this.splitEnding = says;
    this.setReading(false);
    this.setSplitting(null, false);
    this.turnFrom = null;
    if (correct) {
      this.announce(says);
      App.holdPage(() => this.renderSplit());
    }
  }

  /**
   * Change what the board waits for, and say and show that it started or ended.
   *
   * :param change: What changes it.
   */
  changeWork(change) {
    const before = this.working();
    change();
    const now = this.working();
    if (!before && now) {
      this.splitSince = Date.now();
      this.splitFrom = this.turnFrom ?? JSON.stringify(this.packages);
      this.splitEndedAt = null;
      this.splitEnding = App.SPLIT_ENDED;
      this.announce(App.SPLITTING);
    } else if (!now) {
      this.splitSince = null;
      // The split ended. When it recorded nothing (the assistant asks the visitor something,
      // or the board refused its list), the Scope step says so and where the answer is, so
      // "Splitting…" is never left as the board's last word. A list it
      // recorded has announced itself (setWorkPackages()).
      if (before && this.splitFrom === JSON.stringify(this.packages)) {
        this.splitEndedAt = this.version;
        this.announce(this.splitEnding);
      }
    }
    App.holdPage(() => {
      this.renderRequest();
      this.renderEmpty();
      this.renderSplit();
      this.runClock();
      this.renderSteps();
    });
  }

  /**
   * Show or hide the Scope step's line while the request is split, with the seconds since
   * it started.
   */
  renderSplit() {
    const splitting = this.working() && this.splitSince !== null;
    // After a split that recorded nothing, until the board changes or another split starts.
    const ended = !splitting && this.splitEndedAt === this.version;
    document.querySelector("#split-line").hidden = !splitting && !ended;
    App.setClass(document.querySelector("#split-line"), "is-working", splitting);
    document.querySelector("#split-status").textContent = splitting ? App.SPLITTING : (ended ? this.splitEnding : "");
    document.querySelector("#split-elapsed").textContent = splitting ? App.secondsText(Date.now() - this.splitSince) : "";
  }

  /**
   * On the Scope step the line stands beside the step's name, where "Find members for each package"
   * hangs once there are packages: that button can do nothing yet, and nothing under it moves when
   * the packages come (p41). Anywhere else, and for what it says when the split is over, the line is
   * over the steps' panels.
   *
   * :param current: The step shown now.
   */
  placeSplitLine(current) {
    const line = document.querySelector("#split-line");
    const actions = document.querySelector("#find-members").parentElement;
    const inStep = current === "scope" && this.working() && this.splitSince !== null;
    if (!actions || inStep === (line.parentElement === actions)) {
      return;
    }
    if (inStep) {
      actions.append(line);
    } else {
      document.querySelector("#board-steps").after(line);
    }
    App.setClass(actions, "is-splitting", inStep);
  }

  /**
   * A short summary of a step in the step list: what it holds now, from the board.
   *
   * :param id: A step's id.
   * :return: The summary, or "" for none.
   */
  stepSummary(id) {
    if (id === "scope") {
      if (this.working()) {
        return "Splitting…";
      }
      return this.packages.length ? Figures.count(this.packages.length, "package", "packages") : "";
    }
    // Answers and team options belong to the board they were asked about: after the board
    // changes, the list says so instead of describing the old round as the board's.
    const stale = this.round !== null && this.round.scope !== this.scopeText();
    if (id === "members") {
      if (stale) {
        return "Board changed";
      }
      if (this.round !== null) {
        const answered = this.round.members.filter((member) => MemberRound.ANSWERED.includes(member.status)).length;
        return `${answered} of ${this.round.members.length} answered`;
      }
      return this.selected.length ? `${this.selected.length} ticked` : "";
    }
    if (id === "teams" && this.stepOpen("teams")) {
      if (stale) {
        return "Board changed";
      }
      return this.round.chosen !== null ? "1 chosen" : Figures.count(this.round.teams.options.length, "option", "options");
    }
    return "";
  }

  /**
   * Fold a recorded run's "How it was recorded" again. It opens over the step's tabs and
   * heading, so it does not stay open when the visitor goes on: to another step, by whatever
   * button (renderSteps()), or by "Next step" within one (js/recorded-run.js).
   */
  foldHow() {
    document.querySelector("#replay-how").open = false;
  }

  /**
   * Let a sheet be as high as its words again, before the page measures where to rest. A sheet is held
   * to whole art pixels (js/board-grid.js, FrameSnap) and measured anew only with the next frame, so one
   * that has just lost or gained a line still has its old height: Teams, where the request stands without
   * its slips, would come to rest too low and lose its own heading over the window's top, and Settle,
   * whose last sheet says less or more as the terms come in, too high or too low.
   *
   * :param selector: The sheet.
   */
  static freeSheet(selector) {
    const sheet = document.querySelector(selector);
    if (sheet && sheet.style) {
      sheet.style.minHeight = "";
    }
  }

  /**
   * Show where the visitor is: the current step in the step list (aria-current), the
   * steps they can open as buttons and the rest disabled, "Step 2 of 5: Members", and
   * the current step's panel (data-step on #desk, read by styles.css). Also the Members
   * step's See teams button, with why it is off.
   */
  renderSteps() {
    const current = this.currentStep();
    if (this.desk.getAttribute("data-step") !== current) {
      this.foldHow();
      App.freeSheet("#request-summary");
    }
    this.desk.setAttribute("data-step", current);
    this.placeSplitLine(current);
    StreetStrip.show(current, this.round !== null && this.round.members.some((member) => !MemberRound.FINAL.includes(member.status)), this.followStrip);
    App.STEPS.forEach((step, index) => {
      const link = document.querySelector(`#step-${step.id}`);
      // A step not open yet stays a button that can be pressed and says why (onStepClick).
      link.setAttribute("aria-disabled", this.stepOpen(step.id) ? "false" : "true");
      const name = this.stepName(step);
      document.querySelector(`#step-${step.id}-name`).textContent = name;
      if (step.id === current) {
        link.setAttribute("aria-current", "step");
        document.querySelector("#step-where").textContent = `Step ${index + 1} of ${App.STEPS.length}: ${name}`;
      } else {
        link.removeAttribute("aria-current");
      }
      document.querySelector(`#step-${step.id}-summary`).textContent = this.stepSummary(step.id);
    });
    // The settle panel serves two steps: each has its own heading and line.
    const heading = App.SETTLE_HEADINGS[current];
    if (heading) {
      document.querySelector("#settle-heading").textContent = heading.title;
      document.querySelector("#settle-lede").textContent = heading.lede;
    }
    this.renderCast(current);
    // Forward from Teams once a team is chosen, as the other steps have.
    document.querySelector("#teams-forward").hidden = !this.stepOpen("settle");
    const teamsOpen = this.stepOpen("teams");
    this.seeTeamsButton.disabled = !teamsOpen;
    // Before anyone is asked the step has one button, Ask.
    this.seeTeamsButton.hidden = this.round === null;
    let why = "";
    if (!teamsOpen) {
      why = this.round === null
        ? ""
        : `Team options appear when every member asked has answered or run out of time: ${this.round.members.filter((member) => MemberRound.FINAL.includes(member.status)).length} of ${this.round.members.length} so far.`;
    }
    document.querySelector("#see-teams-note").textContent = why;
  }

  /**
   * Say whether a member's house still waits for its answer: until the answer has passed its checks and
   * leaves for the board, when the light goes on in it (js/answer-letters.js).
   *
   * :param member: A member of the round.
   */
  static stillAsked(member) {
    return member.status === "waiting" || (member.status === "reading" && member.sent !== true);
  }

  /**
   * Work out the street's cast over the board from the latest round, never from a fixed
   * scene: every member in the directory (the four drawn houses first, in the first
   * screen's order, then anyone else), then Tally House. A member's state says what this
   * run did with their site: "not-asked" when the round did not ask them, "asking" while
   * their agent has not answered or the page still reads their site's quotes (their
   * answer card is not shown yet either), "answered" once their answer is on the board (a
   * refusal is an answer, and so is an answer the checks then left out), "no-answer" when
   * it gave none. Before any
   * round no member has a state. On Settle and the Agreement only Tally House is lit: the
   * terms go to it, not to the shops. It is lit only while no sheet has failed its check:
   * when the signature of the sheet shown did not check it is not lit, and says "not
   * verified". A sheet that answers another request is still Tally House's own. A member is
   * named as the street names them, by the first word of their name ("Mina", "JP"), or by
   * their handle when they have no name.
   *
   * T28 part C: with a shop open in this browser, your house comes after Tally House (README
   * 4.9): "in this browser" until a round asks it, then as a member's, and nothing while
   * Tally House is the news.
   *
   * :param round: The latest MemberRound, or null.
   * :param step: The step the board shows.
   * :param sheetUnverified: True when the sheet the settle step shows failed its check.
   * :param yours: True when a shop is open in this browser.
   * :return: One {handle, name, house, state, word} per building, in order.
   */
  static castState(round, step, sheetUnverified = false, yours = false) {
    const settling = step === "settle" || step === "agreement";
    const handles = Directory.MEMBERS.map((member) => member.handle);
    const ordered = [...App.CAST_HOUSES.filter((handle) => handles.includes(handle)), ...handles.filter((handle) => !App.CAST_HOUSES.includes(handle))];
    const cast = [];
    for (const handle of ordered) {
      let state = null;
      if (round !== null && !settling) {
        const asked = round.members.find((member) => member.handle === handle);
        if (!asked) {
          state = "not-asked";
        } else if (App.stillAsked(asked)) {
          state = "asking";
        } else if (asked.status === "no_answer") {
          state = "no-answer";
        } else {
          state = "answered";
        }
      }
      const named = Directory.MEMBERS.find((member) => member.handle === handle);
      const first = named && typeof named.name === "string" ? named.name.trim().split(/\s+/)[0] : "";
      cast.push({
        handle: handle,
        name: first || handle,
        house: App.CAST_HOUSES.includes(handle) ? handle : "sign",
        state: state,
        word: state === null ? "" : App.CAST_WORDS[state],
      });
    }
    // A member added by address whom this round asked: a plain sign after the street's houses.
    for (const asked of round !== null ? round.members.filter((member) => member.added === true) : []) {
      let state = null;
      if (!settling) {
        state = App.stillAsked(asked) ? "asking" : (asked.status === "no_answer" ? "no-answer" : "answered");
      }
      const first = typeof asked.name === "string" ? asked.name.trim().split(/\s+/)[0] : "";
      cast.push({
        handle: asked.handle,
        name: first || asked.handle,
        house: "sign",
        state: state,
        word: state === null ? "" : App.CAST_WORDS[state],
      });
    }
    let arbiter = {state: null, word: "the arbiter"};
    if (settling) {
      arbiter = sheetUnverified ? {state: "unverified", word: App.CAST_WORDS.unverified} : {state: "lit", word: "the arbiter"};
    }
    cast.push({handle: "arbiter", name: "Tally House", house: "arbiter", state: arbiter.state, word: arbiter.word});
    if (yours) {
      let state = null;
      let word = "in this browser";
      const asked = round !== null && !settling ? round.members.find((member) => member.handle === Directory.YOURS) : undefined;
      if (asked) {
        state = App.stillAsked(asked) ? "asking" : (asked.status === "no_answer" ? "no-answer" : "answered");
        word = App.CAST_WORDS[state];
      }
      cast.push({handle: Directory.YOURS, name: "Your shop", house: "yours", state: state, word: word});
    }
    return cast;
  }

  /**
   * Name the cast list for what it shows now: who this run asked while the board is on the
   * steps before Settle, and what Tally House did on Settle and the Agreement, where the
   * members' states are empty and only Tally House is lit or not.
   *
   * :param round: The latest MemberRound, or null.
   * :param step: The step the board shows.
   * :param sheetUnverified: True when the sheet shown failed its check.
   * :return: The list's accessible name.
   */
  static castLabel(round, step, sheetUnverified) {
    if (step === "settle" || step === "agreement") {
      if (sheetUnverified) {
        return "The street: Tally House, the arbiter, sent a sheet that did not check, so it is not lit";
      }
      return step === "settle"
        ? "The street: Tally House, the arbiter, gets your terms"
        : "The street: Tally House, the arbiter, answered with this sheet";
    }
    return round === null ? "The street: nobody asked yet" : "The street: who this run has asked";
  }

  /**
   * Draw the cast over the board (castState()), when it changed.
   *
   * :param step: The step the board shows.
   */
  renderCast(step) {
    const unverified = this.agreementShown && this.agreementOutcome === "unverified";
    const extra = typeof App.castExtra === "function" ? App.castExtra() : null;
    // The shop view draws your lot itself (castExtra); the board draws your house.
    const cast = App.castState(this.round, step, unverified, !extra && App.hasShop());
    let label = App.castLabel(this.round, step, unverified);
    if (extra) {
      cast.push(...extra.entries);
      label = extra.label || label;
    }
    const key = JSON.stringify([label, cast]);
    if (key === this.castKey) {
      return;
    }
    this.castKey = key;
    this.cast.setAttribute("aria-label", label);
    const items = [];
    for (const entry of cast) {
      const item = App.element("li");
      item.setAttribute("data-handle", entry.handle);
      item.setAttribute("data-house", entry.house);
      if (entry.state !== null) {
        item.setAttribute("data-state", entry.state);
      }
      if (entry.here) {
        item.setAttribute("data-here", "");
      }
      // The state line is always there, empty before anyone is asked, so every name
      // stands at the same height under its house.
      item.append(App.element("span", entry.name, "cast-name"), " ", App.element("span", entry.word, "cast-state"));
      items.push(item);
    }
    this.cast.replaceChildren(...items);
  }

  /**
   * Note the model the assistant and every member's agent run on, as the runtime reports
   * it (site.js). The line under the conversation says in plain words that a model answers and who
   * pays; its identifier is under "How your data moves", and the record of what left this browser
   * lists it too (js/settle-step.js reads modelInUse).
   *
   * :param model: The model's name, such as "anthropic/claude-haiku-5.5".
   * :param line: The sentence under the conversation.
   */
  setModelInUse(model, line) {
    const node = document.querySelector("#model-in-use");
    node.textContent = line;
    node.hidden = !line;
    const named = document.querySelector("#model-note");
    named.textContent = model ? `The model in use: ${model}.` : "";
    named.hidden = !model;
    if (model !== this.modelInUse) {
      this.modelInUse = model || null;
      this.notify();
    }
  }

  /**
   * Mark the board as a recorded run's, or as a live one with null, and show it: the
   * approval and the answer cards then say what was replayed and what runs now.
   *
   * :param replay: {recordedOn, model, deadline, deadlineDays, sentences, log}, or null.
   */
  setReplay(replay) {
    this.replay = replay;
    this.renderRequest();
    this.renderAsk();
    this.renderRound();
  }

  /**
   * Name a team option: its labels, such as "Cheapest, fastest, fewest conditions", or,
   * when the round makes only one team, ONLY_TEAM, since one team is not cheaper or
   * faster than anything. The settle step names the chosen team the same way.
   *
   * :param option: An option from MemberRound.optionState().
   * :param teams: How many teams the round makes (its combinations), or, with teams with the
   *   visitor's shop, how many of the option's own kind.
   * :param grouped: True when teams with the visitor's shop are shown beside it (T28 fix D1):
   *   the one team that can be settled is then ONLY_SETTLEABLE.
   * :return: The name.
   */
  static optionName(option, teams, grouped = false) {
    // A team with the visitor's shop is named among the teams like it, and says so.
    if (option.withYours) {
      if (teams <= 1 || !option.labels.length) {
        return "The team with your shop";
      }
      return `${option.labels.map((label, index) => (index === 0 ? label : label.toLowerCase())).join(", ")} with your shop`;
    }
    if (teams <= 1 || !option.labels.length) {
      return grouped ? App.ONLY_SETTLEABLE : App.ONLY_TEAM;
    }
    return option.labels.map((label, index) => (index === 0 ? label : label.toLowerCase())).join(", ");
  }

  /**
   * Name the chosen team away from the Teams step's groups (T28 fix D1): on Settle and in the
   * "Chosen" announcement there is no "Teams you can settle" heading above it, so with teams
   * with the visitor's shop on the board its labels say which teams they are among: "Cheapest,
   * fewest conditions of the teams you can settle", or ONLY_SETTLEABLE. Without a team with
   * the shop it is optionName(), as before.
   *
   * :param option: The chosen option (MemberRound.optionState()), never one with the shop.
   * :param teams: The round's teams (MemberRound's teams: combinations and options).
   * :return: The name.
   */
  static chosenName(option, teams) {
    const settleable = teams ? teams.combinations.filter((combination) => !combination.withYours).length : 1;
    const grouped = Boolean(teams) && teams.options.some((each) => each.withYours);
    const name = App.optionName(option, settleable, grouped);
    return grouped && name !== App.ONLY_SETTLEABLE ? `${name}${App.OF_SETTLEABLE}` : name;
  }

  /**
   * Build one team option's row: at its head its name, its price and finish date, and Choose
   * beside them, so the way on is in the window however many packages there are; then who does
   * what and when (scheduleTable()), each member's condition on their own slip.
   *
   * :param option: An option from MemberRound.optionState().
   * :param chosen: The id of the chosen option, or null.
   * :param teams: How many teams the round makes, for the option's name.
   * :param grouped: True when the options are grouped under headings (optionGroup()): the
   *   name is then one level below the group's heading, and is named as optionName() says.
   * :return: The row.
   */
  optionRow(option, chosen, teams = 1, grouped = false) {
    const row = App.element("li", undefined, `${option.id === chosen ? "option is-chosen" : "option"}${option.withYours ? " is-yours" : ""}`);
    row.setAttribute("data-option", option.id);
    const title = App.optionName(option, teams, grouped);
    const name = App.element(grouped ? "h5" : "h4", title, "option-name");
    // A team with the visitor's shop: marked, and in place of Choose, why it cannot be settled.
    const mark = option.withYours ? App.element("p", undefined, "option-yours") : null;
    if (mark) {
      const key = App.element("span", undefined, "pine-key");
      key.setAttribute("aria-hidden", "true");
      mark.append(key, App.YOURS_WORDS.mark);
    }
    const names = [];
    for (const entry of option.work) {
      if (!names.includes(entry.member)) {
        names.push(entry.member);
      }
    }
    const total = App.element("p", undefined, "option-total");
    total.append(App.element("span", option.price, "money"), App.element("span", `Done ${option.finish.day}`, "days"));
    const foot = App.element("div", undefined, "option-foot");
    if (option.withYours) {
      foot.append(App.element("p", App.YOURS_WORDS.blocked, "settle-blocked"));
    } else if (option.id === chosen) {
      foot.append(App.element("p", "Chosen", "option-chosen"));
    } else {
      foot.append(App.button("Choose", `Choose ${title.charAt(0).toLowerCase()}${title.slice(1)}: ${names.join(" + ")}`, this.onChooseClick.bind(this, option.id)));
    }
    row.append(name, ...(mark ? [mark] : []), total, foot);
    // The requested deadline and this team's own finish, both named, so neither is taken
    // for the other.
    if (!option.meetsDeadline) {
      const asked = this.round && this.round.deadline ? `you asked for ${Figures.dayText(this.round.deadline)}; ` : "";
      row.append(App.element("p", `Needs a later deadline: ${asked}this team is done ${option.finish.day}, ${Figures.count(option.daysPastDeadline, "day", "days")} later.`, "option-late"));
    }
    row.append(App.scheduleTable(option, this.slipConditions(option)));
    // What nobody took is on the one slip under the teams; what this team leaves out and another
    // here covers (the visitor's shop took it) is said on its own sheet.
    const nobodys = this.round && this.round.teams ? this.round.teams.uncovered : [];
    const left = option.notCovered.filter((item) => !nobodys.some((each) => each.kind === item.kind));
    if (left.length) {
      row.append(App.element("p", `Not covered: ${left.map((item) => item.label).join(", ")}`, "option-not-covered"));
    }
    return row;
  }

  /**
   * The conditions of a team option, each for the slip it stands on: a rule of the member's own that
   * decides the work goes with that work, and their agent's condition, which is about its answer as a
   * whole, with their first package, saying so when they have more. A condition is the member's site's
   * rule when their agent wrote nothing else there, and otherwise the agent's own words, whole,
   * written for its own quotes. A date in it can differ from this team's, which are the ones on the slip.
   *
   * :param option: An option from MemberRound.optionState().
   * :return: A Map from an entry of option.work to its lines.
   */
  slipConditions(option) {
    const slips = new Map();
    for (const entry of option.conditions) {
      const theirs = option.work.filter((work) => work.member === entry.member);
      const work = (entry.site && theirs.find((each) => each.rule && entry.condition.includes(each.rule))) || theirs[0];
      const lines = slips.get(work) || [];
      slips.set(work, lines);
      if (entry.site) {
        lines.push(App.element("p", entry.condition, "option-rule"));
        continue;
      }
      const rules = this.siteRulesIn(entry);
      const words = (rules.length ? rules : [entry.condition]).map((text) => `“${text}”`).join(" ");
      const line = App.element("p", theirs.length > 1 ? `For all their work: ${words}` : words, "option-condition");
      if (!rules.length) {
        line.append(...this.conditionSlips(entry));
      }
      if (App.NAMES_A_DATE.test(words)) {
        line.append(" ", App.element("span", App.CONDITIONS_NOTE, "dates-count"));
      }
      lines.push(line);
    }
    return slips;
  }

  /**
   * One group of team options under its heading (T28 fix D1): "Teams you can settle" or
   * "Teams with your shop", shown only when a team with the visitor's shop is.
   *
   * :param heading: The group's heading.
   * :param rows: Its option rows (optionRow(), grouped).
   * :return: The group, a list item holding the heading and the options' own list.
   */
  optionGroup(heading, rows) {
    const group = App.element("li", undefined, "team-group");
    const list = App.element("ul", undefined, "team-options");
    list.append(...rows);
    group.append(App.element("h4", heading, "team-group-heading"), list);
    return group;
  }

  /**
   * The rules of a member's site that their agent's condition is made of
   * (rulesAsCondition()), from the rules their answer quoted in the latest round.
   *
   * :param entry: One of an option's conditions, {member, condition}.
   * :return: The rules, or an empty list when the condition says more, or something else.
   */
  siteRulesIn(entry) {
    const member = this.round ? this.round.members.find((each) => each.name === entry.member) : undefined;
    return member ? App.rulesAsCondition(entry.condition, member.rulesQuoted || [], member.name) : [];
  }

  /**
   * The card's own line on a right date with another day's name, for one written in the
   * condition: the teams quote it word for word, so they say the same beside it (QA 12/24, S4).
   *
   * :param entry: One of an option's conditions, {member, condition}.
   * :return: The lines, one for each such date in it.
   */
  conditionSlips(entry) {
    const member = this.round ? this.round.members.find((each) => each.name === entry.member) : undefined;
    return ((member && member.conditionSlips) || []).map((slip) => App.weekdayLine(slip, member.yours === true));
  }

  /**
   * Who does what, and when, in one team option: a table with a row for each package, its member,
   * price and dates, what it waits for and the member's condition. Every value comes from the
   * option, which code worked out from the members' own quotes. The dates leave out the weekday
   * and the year, which the team's own finish has over them; whole, they are on Settle ("Who does what,
   * and when") and on the signed sheet. A row that waits for nothing, or has no condition, says nothing there.
   *
   * :param option: An option from MemberRound.optionState().
   * :param conditions: The lines for a row's condition, from slipConditions().
   * :return: The table.
   */
  static scheduleTable(option, conditions = new Map()) {
    const table = App.element("table", undefined, "term-table option-schedule option-team");
    table.append(App.element("caption", "Who does what, and when"));
    const heads = ["Work", "Member", "Price", "Starts", "Done by", "Waits for", "Condition"];
    const head = App.element("tr", undefined, "head-row");
    for (const text of heads) {
      const cell = App.element("th", text);
      cell.setAttribute("scope", "col");
      head.append(cell);
    }
    table.append(head);
    for (const entry of option.work) {
      const row = App.element("tr");
      const cells = [entry.package, entry.member, entry.price, App.shortDay(entry.start.day), App.shortDay(entry.finish.day), App.waitsCell(entry), ""].map((text, index) => {
        const cell = App.element("td", text);
        cell.setAttribute("data-label", heads[index]);
        return cell;
      });
      if (entry.rush) {
        cells[2].append(" ", App.element("span", entry.rush, "rush"));
      }
      cells[6].append(...(conditions.get(entry) || []));
      row.append(...cells);
      table.append(row);
    }
    return table;
  }

  /**
   * A day without its weekday and year, such as "Dec 25", for a slip in a team.
   *
   * :param day: The day as Figures.dayText() writes it, such as "Fri, Dec 25, 2026".
   * :return: The short day.
   */
  static shortDay(day) {
    return day.replace(/^\w+, /, "").replace(/, \d{4}$/, "");
  }

  /**
   * What one package of a team option waits for, for its slip, in the signed sheet's words: such as
   * "after Landing page design (Eddy Lee's own rule)". The visitor's own order needs no "(your
   * board)" there: they set it, on the board.
   *
   * :param entry: One work entry of MemberRound.optionState().
   * :return: The text, or "" when the package waits for nothing.
   */
  static waitsCell(entry) {
    return App.waitsText(entry).replace(/^, /, "").replaceAll(" (your board)", "");
  }

  /**
   * Say what one package of a team option waits for, and where each wait comes from: the
   * member's own site (their start rule), the visitor's board, or the same member doing
   * their packages one after another, in the words the signed term sheet uses too
   * (Packages.waitWhy()). The dates themselves come from code.
   *
   * :param entry: One work entry of MemberRound.optionState().
   * :return: Such as ", after Landing page design (JP's own rule; your board agrees)", or ""
   *   when the package waits for nothing.
   */
  static waitsText(entry) {
    if (!entry.waitsFor.length) {
      return "";
    }
    const waits = entry.waitsFor.map((wait) => `${wait.label} (${Packages.waitWhy(entry.member, wait.because)})`);
    return `, after ${TeamOptions.listText(waits)}`;
  }

  /**
   * Build the chart of every team: price across, finish date up, unbeaten teams filled and
   * the three labels marked.
   *
   * :param chart: The chart from TeamOptions.chart().
   * :param teams: The round's team options, for the labels.
   * :return: The caption and the plot.
   */
  static chartParts(chart, teams) {
    const caption = App.element("figcaption");
    caption.append(App.element("span", "Price and finish date of every team", "chart-title"), App.element("span", " Lower left is cheaper and sooner. Filled: no other team is both cheaper and sooner.", "chart-sub"));
    const wrap = App.element("div", undefined, "plot-wrap");
    // Each axis shows its two ends, or one value when every team has the same.
    const yAxis = App.element("div", undefined, chart.latest === chart.soonest ? "axis-y is-single" : "axis-y");
    yAxis.setAttribute("aria-hidden", "true");
    yAxis.append(...(chart.latest === chart.soonest
      ? [App.element("span", Figures.dayText(chart.latest))]
      : [App.element("span", Figures.dayText(chart.latest)), App.element("span", Figures.dayText(chart.soonest))]));
    const plot = App.element("div", undefined, "plot");
    plot.setAttribute("role", "img");
    // The plot's name lists every team, the labelled ones first and then each point with no
    // label, so no point is left without a name.
    const described = [];
    for (const label of Object.keys(TeamOptions.LABELS)) {
      const combination = teams.combinations.find((entry) => entry.id === teams.labels[label]);
      if (combination) {
        described.push(`${TeamOptions.LABELS[label]}: ${App.chartTeamText(combination)}`);
      }
    }
    const unbeaten = (combination) => (combination.unbeatenOverall === undefined ? combination.unbeaten : combination.unbeatenOverall);
    for (const combination of teams.combinations) {
      if (!combination.labels.length || combination.withYours) {
        described.push(`Also ${App.chartTeamText(combination)}${combination.withYours ? ", with your shop" : ""}${unbeaten(combination) ? ", unbeaten" : ""}`);
      }
    }
    plot.setAttribute("aria-label", `${Figures.count(chart.points.length, "team", "teams")} by price and finish date, ${Figures.count(teams.combinations.filter(unbeaten).length, "unbeaten", "unbeaten")}. ${described.join(". ")}.`);
    // Each point names its team in words beside it, first names and price (the plot's name
    // above says the same for a screen reader); a point in the right half carries its words
    // on its left (is-right), so they stay inside the plot. Each also names its team on hover.
    for (const point of chart.points) {
      const dot = App.element("span", undefined, ["pt", point.unbeaten ? "is-unbeaten" : "is-other", ...(point.x > 55 ? ["is-right"] : []), ...(point.withYours ? ["is-yours"] : [])].join(" "));
      dot.setAttribute("style", `--x:${point.x}%; --y:${point.y}%`);
      dot.setAttribute("data-option", point.id);
      const combination = teams.combinations.find((entry) => entry.id === point.id);
      if (combination) {
        dot.setAttribute("title", `${App.chartTeamText(combination)}${combination.withYours ? ", with your shop" : ""}`);
        const label = App.element("span", App.chartPointText(combination), "pt-label");
        label.setAttribute("aria-hidden", "true");
        dot.append(label);
      }
      if (point.labels.length) {
        for (const label of point.labels) {
          dot.append(App.element("span", undefined, `marker marker-${TeamOptions.MARKERS[label]}`));
        }
      } else {
        dot.append(App.element("i"));
      }
      plot.append(dot);
    }
    const xAxis = App.element("div", undefined, chart.cheapest === chart.dearest ? "axis-x is-single" : "axis-x");
    xAxis.setAttribute("aria-hidden", "true");
    xAxis.append(...(chart.cheapest === chart.dearest
      ? [App.element("span", Figures.money(chart.cheapest, chart.currency))]
      : [App.element("span", Figures.money(chart.cheapest, chart.currency)), App.element("span", Figures.money(chart.dearest, chart.currency))]));
    wrap.append(yAxis, plot, xAxis);
    const legend = App.element("ul", undefined, "chart-legend");
    legend.setAttribute("aria-hidden", "true");
    for (const label of Object.keys(TeamOptions.LABELS)) {
      if (teams.labels[label]) {
        const key = App.element("li");
        const marker = App.element("span", undefined, `marker marker-${TeamOptions.MARKERS[label]}`);
        key.append(marker, App.element("span", TeamOptions.LABELS[label]));
        legend.append(key);
      }
    }
    return [caption, wrap, legend];
  }

  /**
   * The words beside a team's point on the chart: its members' first names and its price,
   * such as "Mina + Tomás + Aiko, $4,140".
   *
   * :param combination: A team from the round's team options.
   * :return: The text.
   */
  static chartPointText(combination) {
    const names = [];
    for (const entry of combination.work) {
      const first = MemberRules.shortName({name: String(entry.name)});
      if (!names.includes(first)) {
        names.push(first);
      }
    }
    return `${names.join(" + ")}, ${Figures.money(combination.cents, combination.currency)}`;
  }

  /**
   * Name one team on the chart: its members, price and finish date, such as
   * "Mina Park + JP, $3,820, done Tue, Dec 22, 2026".
   *
   * :param combination: A team from the round's team options.
   * :return: The text.
   */
  static chartTeamText(combination) {
    const names = [];
    for (const entry of combination.work) {
      if (!names.includes(entry.name)) {
        names.push(entry.name);
      }
    }
    return `${names.join(" + ")}, ${Figures.money(combination.cents, combination.currency)}, done ${Figures.dayText(combination.finish)}`;
  }

  /**
   * Put a message in one of the page's message lines, or clear it.
   *
   * :param selector: The message element's id selector.
   * :param text: The message, or "" to clear it.
   */
  showMessage(selector, text) {
    document.querySelector(selector).textContent = text;
  }

  /**
   * Clear the package form's message and its fields' messages, so an old refusal never
   * sits next to a new result.
   */
  clearPackageMessages() {
    this.showMessage("#package-message", "");
    for (const field of [this.kindField, this.sizeField, this.labelField, this.followsField]) {
      field.setCustomValidity("");
    }
  }

  /**
   * Tell screen readers what changed on the board.
   *
   * :param text: The message.
   */
  announce(text) {
    document.querySelector("#board-status").textContent = text;
  }

  /**
   * Find the package form field a refusal is about.
   *
   * :param field: The refusal's field name.
   * :return: The form field, or null when the refusal is not about one.
   */
  packageField(field) {
    const fields = {
      kind: this.kindField,
      size: this.sizeField,
      label: this.labelField,
      follows: this.followsField,
    };
    return Object.hasOwn(fields, field) ? fields[field] : null;
  }

  /**
   * Handle the request field: keep the text the client typed.
   */
  onRequestChange() {
    const before = this.request;
    const result = this.setRequest(this.requestField.value);
    if (!result.ok) {
      this.showMessage("#request-message", result.reason);
    } else if (this.request !== before && !this.replay) {
      this.readEdited(before);
    }
  }

  /**
   * Read the deadline out of a request the visitor changed on the page, as out of a chat
   * message (readInto()). When the words it came from are no longer in the request, the date
   * stands as theirs and is no longer said to come from those words.
   *
   * :param before: The request before the change.
   */
  readEdited(before) {
    const next = {deadline: this.deadline, due: {...this.due}};
    App.readInto(next, this.request);
    const said = next.due.said;
    if (said !== null && said === this.due.said && said.words && before.includes(said.words) && !this.request.includes(said.words)) {
      next.due = {...next.due, said: null, byHand: next.deadline !== ""};
    }
    if (next.deadline !== this.deadline) {
      this.recordRequest({deadline: next.deadline});
    }
    this.due = next.due;
    this.hearLanguage(true);
    this.renderRequest();
  }

  /**
   * Handle "Set the date" under a deadline that names no single day: open the request form
   * on its date field.
   */
  onSetDateClick() {
    this.editingRequest = true;
    this.renderRequest();
    this.deadlineField.focus();
  }

  /**
   * Take a request put back from this browser (js/kept-request.js) as read before: its date
   * is the one its words give, or one the visitor set.
   */
  readKept() {
    const said = DeadlineWords.read(this.request, App.day());
    this.due = {...this.due, said: said, byHand: this.deadline !== "" && (said === null || said.date !== this.deadline)};
    this.renderRequest();
  }

  /**
   * Handle the deadline field: keep the date, or show the site's message on the field.
   */
  onDeadlineChange() {
    const result = this.setDeadline(this.typedDeadline());
    if (!result.ok) {
      this.deadlineField.setCustomValidity(result.reason);
      this.showMessage("#request-message", result.reason);
    }
  }

  /**
   * Handle the package form: save the package, or show the site's message on the field it
   * is about. Then reset the form.
   *
   * :param event: The submit event.
   */
  onPackageSubmit(event) {
    event.preventDefault();
    const result = this.savePackage({
      kind: this.kindField.value,
      size: this.sizeField.value,
      label: this.labelField.value,
      follows: this.followsField.value,
    }, this.editingKind);
    if (!result.ok) {
      this.showMessage("#package-message", result.reason);
      const field = this.packageField(result.field);
      if (field !== null) {
        field.setCustomValidity(result.reason);
        field.focus();
      }
      return;
    }
    this.editingKind = null;
    this.packageForm.reset();
    this.renderFollowsChoices();
    this.renderEditing();
  }

  /**
   * Handle a package's Edit button: open the package form on it, with its values and its
   * own "Remove this package", and focus the label.
   *
   * :param kind: The package's kind.
   */
  onEditClick(kind) {
    const item = this.packageOf(kind);
    if (!item) {
      return;
    }
    this.clearPackageMessages();
    this.editingKind = item.kind;
    this.kindField.value = item.kind;
    this.sizeField.value = item.size;
    this.labelField.value = item.label;
    this.followsField.value = item.follows || "";
    this.packageMore.open = true;
    this.renderEditing();
    this.labelField.focus();
  }

  /**
   * Handle the package form's "Remove this package": remove the package the form is
   * editing, put the form back on adding, and put focus on the scope heading, since the
   * button is gone.
   */
  onRemoveEditingClick() {
    const kind = this.editingKind;
    if (kind === null) {
      return;
    }
    this.editingKind = null;
    const result = this.removePackage(kind);
    if (!result.ok) {
      this.showMessage("#package-message", result.reason);
    }
    this.packageForm.reset();
    this.renderFollowsChoices();
    this.renderEditing();
    document.querySelector("#scope-heading").focus();
  }

  /**
   * Handle the folded request's Edit button: open the request form, with focus on the
   * request, or fold it again ("Done"), and then, when the answers are to the request as it was,
   * go to "Ask again" on the Members step under it.
   */
  onRequestEditClick() {
    this.editingRequest = !this.editingRequest;
    this.renderRequest();
    if (this.editingRequest) {
      this.requestField.focus();
      // Edit can be pressed from any place on the board where the paper hangs beside it (a recorded
      // run on two columns; js/board-grid.js, hangRequest()): the form's head comes under the band.
      if (typeof this.requestPanel.getBoundingClientRect === "function" && this.requestPanel.getBoundingClientRect().top < App.stickyInset()) {
        App.scrollToTop(this.requestPanel);
      }
    } else if (this.askingAgain && this.currentStep() === "members") {
      this.focusAskAgain();
    }
  }

  /**
   * Handle the Find members button: find them and move to the Members step, whose heading
   * takes focus, since the button is in the Scope step.
   */
  onFindClick() {
    const result = this.findCandidates();
    if (!result.ok) {
      this.showMessage("#members-message", result.reason);
      return;
    }
    this.focusStep("#members-heading");
  }

  /**
   * Handle a button that moves to a step: the step list, Back, See teams and the like.
   * Focus goes to the step's heading; a step that cannot be opened yet says why.
   *
   * :param id: The step's id.
   */
  onStepClick(id) {
    const result = this.goToStep(id, true);
    if (!result.ok) {
      document.querySelector("#step-reason").textContent = result.reason;
      this.announce(result.reason);
    }
  }

  /**
   * Handle "Change this package" under a package no member takes: go to the Scope step and
   * put the package in the form, as its Edit button does.
   *
   * :param kind: The package's kind.
   */
  onChangePackageClick(kind) {
    this.goToStep("scope");
    this.onEditClick(kind);
  }

  /**
   * Handle "Remove it" under a package no member takes: remove it, then put focus on the
   * Members heading, or on the Scope heading when the board has no package left.
   *
   * :param kind: The package's kind.
   */
  onRemoveTakerlessClick(kind) {
    if (this.editingKind === kind) {
      this.editingKind = null;
    }
    this.removePackage(kind);
    this.focusStep(App.STEPS.find((step) => step.id === this.currentStep()).heading);
  }

  /**
   * Put the people of the Members step in the window, "2. Members" at its top, unless all of it,
   * down to the Ask button, is in the window where the page is. At a laptop's size the request and
   * the step notes held the first window, and the people were under its foot.
   *
   * :return: True when the page was asked to scroll.
   */
  revealPeople() {
    const [heading, list, panel] = [document.querySelector("#members-heading"), this.candidateList, document.querySelector("#ask-panel")];
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || [heading, list, panel].some((node) => !node || typeof node.getClientRects !== "function" || !node.getClientRects().length)) {
      return false;
    }
    // The panel holds to the window's foot (board-world.css): where it lies is under the list.
    const foot = list.getBoundingClientRect().bottom + panel.getBoundingClientRect().height;
    if (heading.getBoundingClientRect().top >= App.stickyInset() && foot <= window.innerHeight) {
      return false;
    }
    App.travel(() => App.placeUnderBand(heading));
    return true;
  }

  /**
   * Open the request form, folded once the board has started, and put focus on the
   * request field, for "Change your request".
   */
  focusRequest() {
    this.editingRequest = true;
    this.renderRequest();
    this.requestField.focus();
  }

  /**
   * Handle "Ask other members" and "Ask again" under the teams: go to the Members step
   * with "Change who is asked" open, where the members found and the approval are.
   */
  onAskOthersClick() {
    this.whoAsked.open = true;
    this.onStepClick("members");
  }

  /**
   * Handle a member's Ask box: tick or untick the member for that box's package only. A
   * refused tick is undone, with the site's message. Focus stays on the box.
   *
   * :param handle: The member's handle.
   * :param kind: The package the box is under.
   * :param box: The box.
   */
  onPickChange(handle, kind, box) {
    const result = this.selectMember(handle, Boolean(box.checked), kind);
    if (!result.ok) {
      box.checked = false;
      this.showMessage("#ask-message", result.reason);
    }
  }

  /**
   * Handle the Ask button: the visitor's approval for the members listed above it. The
   * button is disabled while the round runs, so focus moves to the answers, which go to the
   * top of the window (revealAnswers()), under the street's houses. In one movement: the strip of
   * houses comes down (js/street-strip.js) and everybody's bill goes from where it hung before to
   * its place under it.
   */
  onAskClick() {
    const hung = App.billsAt(this.candidateList);
    const result = this.askSelected();
    if (!result.ok) {
      this.showMessage("#ask-message", result.reason);
      return;
    }
    const placed = this.revealAnswers();
    document.querySelector("#answers-heading").focus(placed ? {preventScroll: true} : undefined);
    const now = App.billsAt(this.answerList);
    const same = placed ? [...now.keys()].find((handle) => hung.has(handle)) : undefined;
    // Bills that hung on the board already do not come in as new papers do (board-world.css, qb-settle).
    App.setClass(document.querySelector("#answers"), "is-carried", same !== undefined);
    if (same !== undefined) {
      const most = window.innerHeight / 2;
      // not the whole board: the page finds its place by the heading over them (App.travel())
      StreetStrip.move(document.querySelector("#answers .answers-board"), Math.max(-most, Math.min(most, hung.get(same) - now.get(same))));
    }
  }

  /**
   * The strip of houses goes back up over the window's top once everybody has answered, where the
   * answers do not fit under it: the page goes up with it, so what came last (a refusal, most often)
   * is in the window as it is pinned. Not where the answers hang one under another, as on a phone:
   * nothing more would come into the window, and what is being read would move. Nor when the visitor
   * has moved the page meanwhile.
   *
   * :param ms: How long the strip takes.
   * :param inset: How much of the window's top was covered with the strip.
   */
  followStrip(ms, inset) {
    const heading = document.querySelector("#answers-heading");
    const columns = new Set([...document.querySelectorAll("#answer-list > *")].map((bill) => Math.round(bill.getBoundingClientRect().left)));
    if (columns.size > 1 && Math.abs(heading.getBoundingClientRect().top - inset - App.TABS_GAP) < 24) {
      App.travel(() => App.placeUnderBand(heading), () => false, ms);
    } else {
      App.trip = null;   // the page stays where it is, not a strip's height under the window's top
    }
  }

  /**
   * Where each person's bill hangs in the window now.
   *
   * :param list: The people to ask, or their answers.
   * :return: A Map from each member's handle to their bill's top; empty where there is no layout.
   */
  static billsAt(list) {
    const bills = typeof list.querySelectorAll === "function" && typeof window !== "undefined" && typeof window.scrollTo === "function" ? [...list.querySelectorAll("[data-handle]")] : [];
    return new Map(bills.filter((bill) => typeof bill.getClientRects === "function" && bill.getClientRects().length)
      .map((bill) => [bill.getAttribute("data-handle"), bill.getBoundingClientRect().top]));
  }

  /**
   * Say whether a round is still running: its answers change what stands above them.
   *
   * :return: True until the last member asked has answered or run out of time.
   */
  answersComing() {
    return Boolean(this.round) && this.round.status !== "done";
  }

  /**
   * D3 (pre-deploy QA 12/17): after Ask, the answers go to the top of the window, under the
   * street's houses and the recorded run's band where they hold to it. At the video's size
   * (1536x864 at 125%) the live path left the amounts under the fold (y 826 to 897), where focus
   * alone had scrolled the heading into view. The page is there at once: the bills are moved to
   * their new places by themselves (onAskClick()). "2. Members" stays over the window's top: the
   * step's note says it, and its room is for the answers (p41).
   *
   * :return: True when the page was asked to scroll.
   */
  revealAnswers() {
    const node = document.querySelector("#answers-heading");
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || !node || typeof node.getBoundingClientRect !== "function"
      || (typeof node.getClientRects === "function" && !node.getClientRects().length)) {
      return false;
    }
    App.travel(() => App.placeUnderBand(node), () => this.answersComing(), 0);
    return true;
  }

  /**
   * Handle an option's Choose button, then put focus on the settle step it opens (shown by
   * the page-only settle module as the board changes), or on the teams heading when
   * there is none, since the button is gone.
   *
   * :param id: The option's id.
   */
  onChooseClick(id) {
    const result = this.chooseTeamOption(id);
    if (!result.ok) {
      this.showMessage("#teams-message", result.reason);
      return;
    }
    this.showMessage("#teams-message", "");
    const settle = document.querySelector("#settle");
    this.focusStep(settle && !settle.hidden ? "#settle-heading" : "#teams-heading");
  }

  /**
   * Clear a field's message as soon as the visitor edits it.
   *
   * :param event: The input event.
   */
  static clearFieldMessage(event) {
    if (event.target && typeof event.target.setCustomValidity === "function") {
      event.target.setCustomValidity("");
    }
  }
}

// Start only on the desk's page. Tests import this file with a stand-in page.
if (typeof document !== "undefined" && document.querySelector("#board")) {
  App.page = new App();
  App.page.start();
}
