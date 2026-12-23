// The client's private budget cap. PRIVATE: no agent, member or model may see it.
//
// Only js/settle-step.js imports this module (its budget cap field). The board
// (js/board.js), its state reader, the actions (site-actions.js, js/member-search.js) and the action bridge never import it,
// directly or through another module, so no action can return the cap. A test checks both
// (tests/private-budget.test.mjs). Keep it that way: a later deal check reads the cap here,
// in code, and sends it only to the arbiter.

/**
 * Holds the budget cap the client typed in the settle step, in whole US dollars, in this
 * tab's memory only. Nothing is stored in the browser's storage and nothing is sent anywhere.
 */
export class PrivateBudget {
  /**
   * The highest cap the field accepts, in whole dollars.
   */
  static MAX_DOLLARS = 10000000;

  /**
   * The cap in whole dollars, or null when the client gave none.
   */
  static #dollars = null;

  /**
   * A whole number of dollars, with or without thousands commas: "3800" or "3,800".
   */
  static WHOLE_DOLLARS = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;

  /**
   * Set the cap from the settle step's field, or clear it.
   *
   * :param text: The field's text, such as "2800" or "2,800", or "" to clear the cap. A
   *   "$" in front is allowed, as the field shows one.
   * :return: {ok: true} when stored or cleared, or {ok: false, reason} when the text is
   *   not a whole number of dollars in range. A refusal keeps the cap it had.
   */
  static set(text) {
    const value = String(text).trim().replace(/^\$\s*/, "");
    if (value === "") {
      PrivateBudget.#dollars = null;
      return {
        ok: true,
      };
    }
    if (!PrivateBudget.WHOLE_DOLLARS.test(value)) {
      return {
        ok: false,
        reason: "Enter the budget cap as whole US dollars, such as 2,800.",
      };
    }
    const dollars = Number(value.replaceAll(",", ""));
    if (dollars < 1 || dollars > PrivateBudget.MAX_DOLLARS) {
      return {
        ok: false,
        reason: `Enter a budget cap from $1 to $${PrivateBudget.MAX_DOLLARS.toLocaleString("en-US")}.`,
      };
    }
    PrivateBudget.#dollars = dollars;
    return {
      ok: true,
    };
  }

  /**
   * Read the cap, for code that runs on this page only.
   *
   * :return: The cap in whole dollars, or null when there is none.
   */
  static get() {
    return PrivateBudget.#dollars;
  }
}
