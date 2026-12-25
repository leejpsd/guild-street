// The street stays in view while its members are asked (p41). The houses over the board stood out of
// the window by the time the answers came, so an answer seemed to come from nowhere (a design jury,
// 12/25). From the moment they are asked the strip of houses holds to the window's top: until the last
// answer is in, where they do not all fit under it, or else until the visitor reads on down the page.
//
// It comes down over the window's top, and what stands there makes room in the same movement: the
// recorded run's band goes under it, the guildmaster's plank and his shelf lower, and the board's
// papers slide from where they stood to where they are. With reduced motion all are simply there.
//
// --qb-strip, on the page's root: how much of the window's top it covers, 0px without it. --qb-hold:
// how much lower the plank and his shelf are held, whole tiles of the wall behind them, so its
// courses stay where they are (board-world.css).
import { PaperMoves } from "./paper-moves.js";

export class StreetStrip {
  /**
   * How long it takes to come and to go, in milliseconds.
   */
  static MS = 420;

  /**
   * How much of the window's top it covers now, in CSS pixels.
   */
  static covers = 0;

  static held = false;

  /**
   * Say whether this page can hold it: the tests' page has no layout.
   */
  static header() {
    const header = typeof document === "undefined" || typeof window === "undefined" || typeof document.querySelector !== "function" ? null : document.querySelector(".site-header");
    return header && document.body && document.body.dataset && typeof header.getBoundingClientRect === "function" && typeof window.getComputedStyle === "function" ? header : null;
  }

  /**
   * What the board shows: hold the strip, or let it go.
   *
   * :param step: The step shown.
   * :param asking: Whether a member's answer is still to come on it.
   * :param follow: Called with how long it takes, and how much of the window's top was covered, when
   *   it goes back up while the answers are being read.
   */
  static show(step, asking, follow) {
    if (step === "members" && asking) {
      StreetStrip.hold();
    } else if (StreetStrip.held && step !== "members") {
      StreetStrip.release(null);
    } else if (StreetStrip.held && !StreetStrip.settled) {
      StreetStrip.settled = true;
      // Once the last answer is laid out: this is called while it is being drawn.
      requestAnimationFrame(() => {
        if (StreetStrip.held && StreetStrip.settled) {
          if (StreetStrip.roomy()) {
            StreetStrip.at = window.scrollY;
            window.addEventListener("scroll", StreetStrip.readOn, {passive: true});
          } else {
            StreetStrip.release(follow);
          }
        }
      });
    }
  }

  /**
   * Everybody has answered and the page moves on: the strip goes, and the page stays the visitor's.
   */
  static readOn() {
    if (Math.abs(window.scrollY - StreetStrip.at) > StreetStrip.READ_ON) {
      StreetStrip.release(() => {});
    }
  }

  /**
   * How far that is, in CSS pixels, and where the page was.
   */
  static READ_ON = 60;
  static at = 0;

  /**
   * Whether the last answer has been seen to since the strip came.
   */
  static settled = false;

  /**
   * Say whether every slip of the answers is in the window under it.
   */
  static roomy() {
    const slips = [...document.querySelectorAll("#answer-list .claims")].map((slip) => slip.getBoundingClientRect().bottom);
    return Math.max(...slips, 0) <= window.innerHeight;
  }

  /**
   * What shares the window's top with it, and where each is now.
   */
  static beside() {
    return ["#replay", "#request", "#assistant"].map((selector) => document.querySelector(selector))
      .filter((node) => node && !node.hidden && window.getComputedStyle(node).position === "sticky")
      .map((node) => [node, node.getBoundingClientRect().top]);
  }

  /**
   * Set the room it takes, for the styles and for the page's own scrolls (App.stickyInset()).
   */
  static measure() {
    const header = StreetStrip.header();
    if (!header) {
      return;
    }
    const unit = PaperMoves.unit();
    const [box, cast] = [header, document.querySelector("#cast")].map((node) => node.getBoundingClientRect());
    // On a phone the site's name stands over the houses: that row is cut off.
    const cut = StreetStrip.held ? Math.max(0, Math.floor((cast.top - box.top) / unit) * unit) : 0;
    StreetStrip.covers = StreetStrip.held ? Math.round(box.height) - cut : 0;
    const root = document.documentElement.style;
    const tile = 48 * unit;
    for (const [name, value] of [["--qb-strip", StreetStrip.covers], ["--qb-strip-cut", cut], ["--qb-hold", Math.ceil(StreetStrip.covers / tile) * tile]]) {
      if (StreetStrip.held) {
        root.setProperty(name, `${value}px`);
      } else {
        root.removeProperty(name);
      }
    }
    window.dispatchEvent(new Event("streetstrip"));
  }

  static hold() {
    const header = StreetStrip.header();
    if (!header || StreetStrip.held) {
      return;
    }
    const shown = Math.max(0, header.getBoundingClientRect().bottom);
    const beside = StreetStrip.beside();
    StreetStrip.held = true;
    StreetStrip.settled = false;
    document.body.dataset.strip = "held";
    StreetStrip.measure();
    window.addEventListener("resize", StreetStrip.measure);
    StreetStrip.move(header, Math.min(0, shown - StreetStrip.covers));
    StreetStrip.make(beside);
  }

  /**
   * Let it go: at once, as the visitor goes to another step, or back up over the window's top.
   *
   * :param follow: As for show(), or null to let it go at once.
   */
  static release(follow) {
    const header = StreetStrip.header();
    if (!header || !StreetStrip.held) {
      return;
    }
    const covered = StreetStrip.covers;
    const beside = StreetStrip.beside();
    const inset = Math.max(covered, ...beside.filter(([node]) => node.id === "replay").map(([node]) => node.getBoundingClientRect().bottom));
    const cut = document.documentElement.style.getPropertyValue("--qb-strip-cut");
    StreetStrip.held = false;
    window.removeEventListener("scroll", StreetStrip.readOn);
    window.removeEventListener("resize", StreetStrip.measure);
    StreetStrip.measure();
    const gone = () => {
      if (!StreetStrip.held) {
        delete document.body.dataset.strip;
        document.documentElement.style.removeProperty("--qb-strip-cut");
      }
    };
    if (follow === null || !PaperMoves.allowed() || window.scrollY <= covered) {
      gone();
    } else {
      // It holds to the top (board-world.css, data-strip) until it is out of the window.
      document.body.dataset.strip = "leaving";
      document.documentElement.style.setProperty("--qb-strip-cut", cut);
      StreetStrip.make(beside);
      PaperMoves.leave(header, {dy: -covered, ms: StreetStrip.MS}).then(gone);
    }
    follow?.(StreetStrip.MS, inset);
  }

  /**
   * Slide what shares the window's top from where it stood to where it is now.
   */
  static make(beside) {
    for (const [node, top] of beside) {
      const dy = top - node.getBoundingClientRect().top;
      StreetStrip.move(node, dy);
      if (node.id === "assistant") {
        StreetStrip.move(document.querySelector("#desk"), dy, "::after");   // his shelf
      }
    }
  }

  /**
   * Slide something large to its place, in time with the strip.
   */
  static move(node, dy, part = undefined) {
    if (Math.abs(dy) >= 1) {
      PaperMoves.bring(node, {dy: dy, ms: StreetStrip.MS, large: true, part: part});
    }
  }
}
