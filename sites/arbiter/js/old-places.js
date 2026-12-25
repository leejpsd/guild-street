// Takes an address that names a place this page used to have to where it is now. The parts for
// developers moved to a page of their own (developers.html), and links to them are out in the
// world: Guild Street's agreement links to "#learn", other teams' notes to "#trust". Each place
// keeps its name there, so "#learn" becomes "developers.html#learn", and Back still goes to where
// the visitor came from.
//
// A plain script, the first thing in <body>, so the page is left before any of it is drawn.
// Without scripts, "For developers" at the top leads there.

/**
 * The places that moved.
 */
class OldPlaces {
  /**
   * Every id that was on this page and is on the developers' page (tests/old-places.test.mjs).
   */
  static MOVED = new Set([
    "developers", "how", "learn", "sell", "agent", "page", "receipts", "compare", "trust",
    "how-heading", "learn-heading", "sell-heading", "agent-heading", "page-heading",
    "receipts-heading", "compare-heading", "trust-heading",
    "offer-format", "check-form", "check-site", "check-button", "check-result",
    "snippet-hocon", "snippet-manifest", "snippet-line", "snippet-check", "snippet-page", "pinned-key",
  ]);

  /**
   * Go to the place the address names, when it is one that moved.
   */
  static go() {
    if (OldPlaces.MOVED.has(location.hash.slice(1))) {
      location.replace(`developers.html${location.hash}`);
    }
  }
}

OldPlaces.go();
window.addEventListener("hashchange", OldPlaces.go);
