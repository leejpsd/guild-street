// Keeps a place named in the address ("#learn") where the browser put it while the page is still
// being filled in. Above most of those places are parts that get their height after the browser has
// gone there: the sellers' prices, the frames sized to the pixel grid, the assistant. The browser
// goes to the place once, so its heading ended above the window in Chromium and below it in WebKit
// (QA 12/24). Here the place is put back at the window's top each time the page's height changes,
// until the visitor moves the page or presses anything; from then on it is left alone. A page
// that comes back (a reload, back or forward) is held at its address's place again if it was
// there when it was left, and is the browser's otherwise: bringing back a place while the parts
// above it grow is what Chromium did wrong, by up to 2,387 pixels (QA 12/24).
//
// A plain script near the top of <body>, so it hears a visitor who moves the page before the
// modules have loaded. It imports nothing and needs nothing else. Without scripts the browser's
// own jump is all there is.

/**
 * Holds the page at the place its address, or a link inside the page, names.
 */
class PagePlace {
  /**
   * What a visitor does that ends the hold: a wheel, a finger that moves, a press, a key. A
   * scroll bar sends none of these; onScroll() sees it.
   */
  static ACTS = ["wheel", "touchmove", "pointerdown", "keydown"];

  /**
   * How far the place may be from where it was put, in CSS pixels, before a scroll counts as
   * somebody else's: browsers round.
   */
  static SLACK = 2;

  /**
   * The id of the place held, or "" for none; its top in the window and the page's height when
   * it was last put there; and whether the page has loaded (onScroll()).
   */
  static id = "";
  static top = 0;
  static height = 0;
  static loaded = false;

  /**
   * Hold the address's place, unless the browser is bringing back a page that was moved away
   * from it (sayMoved()), and hold each place a link on the page goes to.
   */
  static start() {
    if (!history.state || !history.state.moved) {
      PagePlace.hold(location.hash);
    }
    for (const act of PagePlace.ACTS) {
      window.addEventListener(act, PagePlace.letGo, {capture: true, passive: true});
    }
    window.addEventListener("scroll", PagePlace.onScroll, {passive: true});
    window.addEventListener("load", PagePlace.onLoad);
    document.addEventListener("click", PagePlace.onClick);
    new ResizeObserver(PagePlace.put).observe(document.body);
  }

  /**
   * Hold a place from now on. While it is held the browser's own keeping of the place
   * (overflow-anchor, in Chromium) is off: two hands would move the page.
   *
   * :param hash: The address's part from "#", or "" for none.
   */
  static hold(hash) {
    try {
      PagePlace.id = decodeURIComponent(hash.slice(1));
    } catch (error) {
      // Not an address the browser can go to either.
      PagePlace.id = "";
    }
    PagePlace.height = 0;
    document.documentElement.style.overflowAnchor = PagePlace.id ? "none" : "";
  }

  /**
   * Leave the page where it is from now on, and the keeping of it to the browser.
   */
  static letGo() {
    if (PagePlace.id) {
      PagePlace.hold("");
    }
  }

  /**
   * The page is no longer at its address's place. This visit's own entry in the tab's history
   * keeps that, so a reload, back or forward brings back where the page was, and not the place.
   */
  static sayMoved() {
    if (location.hash && !(history.state && history.state.moved)) {
      history.replaceState(Object.assign({}, history.state, {moved: true}), "");
    }
  }

  /**
   * A link to a place on this page was pressed: hold it. The press itself has let go of the
   * place before, and the browser goes to the new one after this. A press that opens another
   * tab or window moves nothing here.
   *
   * :param event: The click event.
   */
  static onClick(event) {
    const link = event.target.closest("a[href^='#']");
    if (link && link.hash && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      PagePlace.hold(link.hash);
      requestAnimationFrame(PagePlace.put);
    }
  }

  /**
   * Put the place held at the window's top (or as near as the page's end allows), where the
   * browser itself puts it. A place that is not on the page yet waits for the next change.
   */
  static put() {
    const place = PagePlace.id ? document.getElementById(PagePlace.id) : null;
    if (!place) {
      return;
    }
    place.scrollIntoView({block: "start", behavior: "instant"});
    PagePlace.top = place.getBoundingClientRect().top;
    PagePlace.height = document.documentElement.scrollHeight;
  }

  /**
   * The page has loaded: from the second frame on, the browser moves it no more by itself.
   */
  static onLoad() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      PagePlace.loaded = true;
    }));
  }

  /**
   * The page moved. With no place held, that is noted (sayMoved()). With one held, its height is
   * what it was, and the place is no longer where it was put. Until
   * the page has loaded that is the browser: it goes to the address's place again whenever the
   * page is laid out, also while a part is only being measured (FirstScreen in js/pixel-scale.js),
   * which is what left the place 97 pixels above the window. Put it back. Later it is the visitor,
   * with the scroll bar or a screen reader, or the page's own code: let go. A new height is put()'s
   * to follow.
   */
  static onScroll() {
    if (!PagePlace.id) {
      PagePlace.sayMoved();
      return;
    }
    const place = PagePlace.height ? document.getElementById(PagePlace.id) : null;
    if (!place || document.documentElement.scrollHeight !== PagePlace.height || Math.abs(place.getBoundingClientRect().top - PagePlace.top) <= PagePlace.SLACK) {
      return;
    }
    if (PagePlace.loaded) {
      PagePlace.letGo();
      PagePlace.sayMoved();
    } else {
      PagePlace.put();
    }
  }
}

PagePlace.start();
