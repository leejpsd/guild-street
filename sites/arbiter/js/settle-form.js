// The visitor's private limits: the budget cap and what they could give, as a form.
//
// PRIVATE: what the visitor types here goes to the arbiter's POST /deal and nowhere else.
// Only the settle window (bridge/settle-window.js) and the landing page's try-it form
// (js/landing.js) import this module. The reads (js/arbiter-actions.js), the page's
// actions (site-actions.js) and site.js never do, so no action and no model can read it
// (tests/arbiter-site.test.mjs checks the imports). Nothing here is stored in the
// browser's storage.
//
// Which terms the form offers comes from the arbiter's quote: only the terms at least one
// seller lists, in the arbiter's own public steps (js/terms.js).
import { Dom } from "./dom.js";
import { DEADLINE_STEP_DAYS, MAX_EXTRA_DAYS, TERMS, UPFRONT_STEPS } from "./terms.js";

/**
 * The limits form for one quote.
 */
export class SettleForm {
  /**
   * The upfront shares the visitor can allow, in percent: nothing, or a public step.
   */
  static UPFRONT = [0, ...UPFRONT_STEPS];

  /**
   * The most whole weeks a deadline may move.
   */
  static MAX_WEEKS = Math.floor(MAX_EXTRA_DAYS / DEADLINE_STEP_DAYS);

  /**
   * The largest budget cap the arbiter takes.
   */
  static MAX_AMOUNT = 100000000;

  /**
   * The yes-or-no terms, with the words of each box.
   */
  static FLAGS = [
    ["revisions", "One round of revisions instead of the usual"],
    ["portfolio", "The sellers may show the work publicly"],
    ["nonRefundable", "Payment is not refundable once made"],
  ];

  /**
   * Build the form's fields for a quote.
   *
   * :param quote: The arbiter's answer to POST /quote, with ok true.
   * :param prefix: A prefix for the fields' ids, so two forms can share a page.
   */
  constructor(quote, prefix) {
    this.quote = quote;
    this.prefix = prefix;
    this.currency = quote.currency;
    this.applies = quote.terms;
    this.element = Dom.element("fieldset", "", "limits");
    this.element.append(Dom.element("legend", "Your limits (private)"));
    this.cap = Dom.element("input");
    this.cap.id = `${prefix}-cap`;
    this.cap.name = this.cap.id;
    this.cap.type = "text";
    this.cap.inputMode = "decimal";
    this.cap.autocomplete = "off";
    this.cap.required = true;
    this.cap.maxLength = 20;
    this.element.append(Dom.field(this.cap, `Budget cap (${this.currency})`, "The most you would pay for everything above, in total."));
    this.weeks = null;
    this.upfront = null;
    this.boxes = {};
    const give = Dom.element("fieldset", "", "give");
    give.append(Dom.element("legend", "You could also give"));
    if (this.applies.includes("deadline")) {
      const options = [[0, "No later deadline"]];
      for (let weeks = 1; weeks <= SettleForm.MAX_WEEKS; weeks += 1) {
        options.push([weeks, `Up to ${weeks} ${weeks === 1 ? "week" : "weeks"} later`]);
      }
      this.weeks = Dom.select(`${prefix}-weeks`, options);
      give.append(Dom.field(this.weeks, SettleForm.label("deadline"), this.appliesText("deadline")));
    }
    if (this.applies.includes("upfront")) {
      this.upfront = Dom.select(`${prefix}-upfront`, SettleForm.UPFRONT.map((pct) => [pct, pct === 0 ? "Nothing paid upfront" : `Up to ${pct}% paid upfront`]));
      give.append(Dom.field(this.upfront, SettleForm.label("upfront"), this.appliesText("upfront")));
    }
    for (const [id, words] of SettleForm.FLAGS) {
      if (this.applies.includes(id)) {
        const made = Dom.checkbox(`${prefix}-${id}`, words, this.appliesText(id));
        this.boxes[id] = made.box;
        give.append(made.wrap);
      }
    }
    if (this.weeks === null && this.upfront === null && !Object.keys(this.boxes).length) {
      give.append(Dom.element("p", "These sellers list no term a buyer can give in return for a lower price, so only the budget counts.", "field-note"));
    }
    this.element.append(give);
    this.message = Dom.element("p", "", "form-error");
    this.message.id = `${prefix}-error`;
    this.message.setAttribute("role", "alert");
    this.message.hidden = true;
    this.element.append(this.message);
  }

  /**
   * Give a term's label from the arbiter's vocabulary.
   *
   * :param id: The term id.
   * :return: The label, such as "A share paid upfront".
   */
  static label(id) {
    return TERMS.find((term) => term.id === id).label;
  }

  /**
   * Say which sellers a term applies to, from their own offers.
   *
   * :param id: The term id.
   * :return: A sentence, such as "Applies to Harbor Inn and Lantern Walks."
   */
  appliesText(id) {
    const names = this.quote.sellers.filter((seller) => seller.ok && seller.terms.includes(id)).map((seller) => seller.name);
    if (!names.length) {
      return "";
    }
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `Applies to ${list}.`;
  }

  /**
   * Read an amount of money as a visitor types it: digits, at most two decimals, with
   * optional thousands commas or spaces.
   *
   * :param text: The field's text.
   * :return: The amount, or null when it is not one the arbiter takes.
   */
  static parseAmount(text) {
    const value = String(text).trim().replace(/[\s,]/g, "");
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) {
      return null;
    }
    const amount = Number(value);
    if (!(amount > 0) || amount > SettleForm.MAX_AMOUNT) {
      return null;
    }
    return amount;
  }

  /**
   * Put in starting values, such as the worked example's.
   *
   * :param preset: {budget, upfrontUpToPct}, each optional.
   */
  preset(preset) {
    if (preset.budget !== undefined) {
      this.cap.value = String(preset.budget);
    }
    if (preset.upfrontUpToPct !== undefined && this.upfront !== null) {
      this.upfront.value = String(preset.upfrontUpToPct);
    }
  }

  /**
   * Read the form into the arbiter's mandate.
   *
   * :return: {ok: true, mandate} or {ok: false, reason}, after showing the reason on the
   *   form.
   */
  read() {
    const amount = SettleForm.parseAmount(this.cap.value);
    if (amount === null) {
      return this.refuse(`Type the budget cap as an amount in ${this.currency}, such as 305 or 305.50.`);
    }
    this.cap.setCustomValidity("");
    this.cap.setAttribute("aria-invalid", "false");
    this.message.textContent = "";
    this.message.hidden = true;
    const canGive = {};
    if (this.weeks !== null) {
      canGive.deadline = {extraDays: (Number(this.weeks.value) || 0) * DEADLINE_STEP_DAYS};
    }
    if (this.upfront !== null) {
      canGive.upfront = {upToPct: Number(this.upfront.value) || 0};
    }
    for (const [id, box] of Object.entries(this.boxes)) {
      canGive[id] = Boolean(box.checked);
    }
    return {
      ok: true,
      mandate: {
        budgetCap: {amount: amount, currency: this.currency},
        canGive: canGive,
      },
    };
  }

  /**
   * Show why the form cannot be sent, on the budget field.
   *
   * :param reason: The sentence.
   * :return: {ok: false, reason}.
   */
  refuse(reason) {
    this.cap.setCustomValidity(reason);
    this.cap.setAttribute("aria-invalid", "true");
    this.message.textContent = reason;
    this.message.hidden = false;
    this.cap.focus();
    return {ok: false, reason: reason};
  }

  /**
   * Show a problem from the arbiter under the form, such as a limit on trying again.
   *
   * :param text: The arbiter's message.
   */
  showProblem(text) {
    this.message.textContent = text;
    this.message.hidden = false;
  }

  /**
   * Turn every field on or off, while a settlement is on its way.
   *
   * :param disabled: True to turn them off.
   */
  setDisabled(disabled) {
    for (const control of [this.cap, this.weeks, this.upfront, ...Object.values(this.boxes)]) {
      if (control !== null) {
        control.disabled = disabled;
      }
    }
  }
}
