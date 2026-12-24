// What the page does before its modules have loaded. A plain script, the first thing in <body>:
// the parser waits for it, so it is there before anything on the page can be seen or pressed.
// It imports nothing and needs nothing else.
//
// - It picks the view the address names, so the board does not flash before the street.
// - It keeps every form on the page: one that no code has taken yet is never sent by the
//   browser, which would reload the page and put its fields in the address (QA 12/24, defect 2).
// - "Pin it" pressed that early is held: the line under the field says the page is still
//   loading, and the press is acted on once the page knows which run it starts
//   (js/street-panel.js, actOnHeld()). Typing after the press lets go of it, so nobody's half
//   sentence is pinned.
//
// Without scripts nothing here runs; every form in index.html is method="dialog", which does
// nothing outside a dialog, and the page says that it needs scripts (<noscript>).

/**
 * The page before its modules.
 */
class EarlyPress {
  /**
   * The line under the field while a press is held.
   */
  static WAIT = "The page is still loading. No need to press again.";

  /**
   * Pick the view, and start to listen.
   */
  static start() {
    document.body.dataset.view = {"#board": "board", "#shop": "shop"}[location.hash] || "street";
    document.addEventListener("submit", EarlyPress.onSubmit);
    document.addEventListener("input", EarlyPress.onInput);
  }

  /**
   * A form was sent. The page's own code takes a form on the form itself, before the event
   * comes here, and stops the browser's own sending; any other is stopped here.
   *
   * :param event: The submit event.
   */
  static onSubmit(event) {
    if (event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (event.target.id === "pinboard") {
      event.target.dataset.held = "true";
      const note = document.querySelector("#sheet-note");
      note.textContent = EarlyPress.WAIT;
      note.hidden = false;
      document.querySelector("#sheet-status").textContent = EarlyPress.WAIT;
    }
  }

  /**
   * The visitor typed: a held press is let go.
   *
   * :param event: The input event.
   */
  static onInput(event) {
    const sheet = document.querySelector("#pinboard");
    if (event.target.id === "sheet-job" && sheet.dataset.held) {
      delete sheet.dataset.held;
      const note = document.querySelector("#sheet-note");
      note.textContent = "";
      note.hidden = true;
      document.querySelector("#sheet-status").textContent = "";
    }
  }
}

EarlyPress.start();
