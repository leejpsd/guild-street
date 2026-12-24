// Copied from members/template/early-press.js by tools/gen-member.mjs. Edit the template, not this copy.
// What the page does with a press before its modules have loaded. A plain script, the first thing
// in <body>: the parser waits for it, so it is there before anything on the page can be pressed.
// It imports nothing and needs nothing else.
//
// - No form is ever sent by the browser, which would open the page again with the form's fields
//   in the address and lose the press (QA 12/24, defect 2).
// - A form or button with data-early="<id>" pressed that early is held (data-held), and the
//   element with that id says the page is still loading. The page's own code acts on the press
//   once it is there, and takes data-early away. Changing a field after the press lets go of it.
//
// Without scripts nothing here runs; every form in the page is method="dialog", which does
// nothing outside a dialog.

/**
 * The page before its modules.
 */
class EarlyPress {
  /**
   * What the page says while a press is held.
   */
  static WAIT = "The page is still loading. No need to press again.";

  /**
   * Start to listen.
   */
  static start() {
    document.addEventListener("submit", EarlyPress.onSubmit);
    document.addEventListener("click", EarlyPress.onClick);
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
    EarlyPress.hold(event.target);
  }

  /**
   * A button that sends no form was pressed.
   *
   * :param event: The click event.
   */
  static onClick(event) {
    EarlyPress.hold(event.target.closest("button[data-early]"));
  }

  /**
   * Hold a press, and say so.
   *
   * :param pressed: The form or button, or null.
   */
  static hold(pressed) {
    if (pressed && pressed.dataset.early) {
      pressed.dataset.held = "true";
      document.getElementById(pressed.dataset.early).textContent = EarlyPress.WAIT;
    }
  }

  /**
   * The visitor changed a field: a held press of its form is let go.
   *
   * :param event: The input event.
   */
  static onInput(event) {
    const form = event.target.form;
    if (form && form.dataset.held) {
      delete form.dataset.held;
      document.getElementById(form.dataset.early).textContent = "";
    }
  }
}

EarlyPress.start();
