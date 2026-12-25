// The visitor's request, kept across the one reload the page itself makes: "Save and start" in
// AI model settings saves their key and reloads (runtime/ui.js), and a sign-in with Otari or
// OpenRouter leaves the page and comes back. The board is only in memory, so what they had
// typed was gone (final QA 12/23, M7). Only the request and its deadline are kept, in this
// tab's sessionStorage, from the moment the page leaves until it is back, then removed. The
// packages, the answers and the conversation start again, on the visitor's own AI.
//
// This file never reads the settings' fields: the key stays where the runtime puts it.

/**
 * Keeps the board's request while the page reloads for the visitor's own AI.
 */
export class KeptRequest {
  /**
   * The item in sessionStorage: {request, deadline}.
   */
  static ITEM = "guildstreet.request";

  /**
   * The runtime's buttons that leave the page for the visitor's own AI (runtime/ui.js).
   */
  static LEAVES = "#ns-apply, #ns-connect-otari, #ns-connect-openrouter";

  /**
   * This tab's sessionStorage, or null where the browser closes it.
   *
   * :return: The storage, or null.
   */
  static store() {
    try {
      return globalThis.sessionStorage || null;
    } catch (error) {
      return null;
    }
  }

  /**
   * What the board holds that is the visitor's: its request, with the deadline the page shows.
   * A recorded run's own request is the recording's, not theirs; one they changed is.
   *
   * :param page: The board (App).
   * :param recorded: The recorded run's request while that run is on the board, else "".
   * :return: {request, deadline}, or null.
   */
  static of(page, recorded = "") {
    const request = String((page && page.request) || "").trim();
    if (!request || request === String(recorded || "").trim()) {
      return null;
    }
    return {request: request, deadline: page.shownDeadline()};
  }

  /**
   * Keep the request when the page leaves after one of the LEAVES buttons was pressed. An
   * ordinary reload keeps nothing, as before.
   *
   * :param settings: The assistant's element, which holds the buttons.
   * :param kept: A function that gives what to keep (of()), called as the page leaves.
   * :param options: {target, store}: the window and the storage, or a test's stand-ins.
   */
  static watch(settings, kept, options = {}) {
    const target = options.target || globalThis;
    const store = options.store === undefined ? KeptRequest.store() : options.store;
    if (!settings || !store) {
      return;
    }
    let leaving = false;
    settings.addEventListener("click", (event) => {
      if (event.target && typeof event.target.closest === "function" && event.target.closest(KeptRequest.LEAVES)) {
        leaving = true;
      }
    }, {capture: true});
    target.addEventListener("pagehide", () => {
      const value = leaving ? kept() : null;
      if (!value) {
        return;
      }
      try {
        store.setItem(KeptRequest.ITEM, JSON.stringify(value));
      } catch (error) {
        // A full storage: the request is lost with the page, as before.
      }
    });
  }

  /**
   * Take what was kept, once: it is removed whether or not it can be read.
   *
   * :param store: The storage.
   * :return: {request, deadline}, or null.
   */
  static take(store = KeptRequest.store()) {
    try {
      const raw = store ? store.getItem(KeptRequest.ITEM) : null;
      if (!raw) {
        return null;
      }
      store.removeItem(KeptRequest.ITEM);
      const value = JSON.parse(raw);
      return value && typeof value.request === "string" && value.request.trim()
        ? {request: value.request, deadline: typeof value.deadline === "string" ? value.deadline : ""}
        : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Put a kept request back on an empty board, through the board's own checks, and in the
   * chat's empty message box, where Send gives it to the guildmaster. Nothing is sent by
   * itself: the visitor's own AI account pays from here.
   *
   * :param page: The board (App).
   * :param kept: What take() gave.
   * :param input: The chat's message box, or null.
   * :return: True when the request is on the board.
   */
  static putBack(page, kept, input = null) {
    if (!kept || page.request || page.packages.length) {
      return false;
    }
    // A deadline that has passed since (the page left before midnight) is left out.
    const put = page.recordRequest(kept).ok || page.recordRequest({request: kept.request}).ok;
    if (put && typeof page.readKept === "function") {
      page.readKept();
    }
    if (put && input && !input.disabled && !input.value) {
      input.value = page.request;
    }
    return put;
  }
}
