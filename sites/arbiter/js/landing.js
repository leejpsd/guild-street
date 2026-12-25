// The visitor's page's own code: "Try it", which settles the worked example from this page's code
// (path B, design 1.3) and shows it on Tally House's table: the pieces on the scale
// (js/counting-board.js) and the price on the string between the two letters (js/price-line.js),
// both display only. All of it plays where the button was pressed: the price takes the button's
// place, the sentence that explains it takes the opening line's, and the page is not scrolled. The
// signed sheet, the example's limits and the sellers' public prices come under the table.
//
// Afterwards the budget's gold counter can be dragged (#budget-slide). Dragging only sets the budget,
// here and in the form; Tally House is asked once, when the visitor lets go, as a press on "Settle
// again" asks. With the keyboard the arrows set the budget and Enter or the button settles.
//
// While a settlement runs the buttons stay focusable (aria-disabled). What developers need is on a
// page of its own (developers.html, js/developers.js).
//
// PRIVATE: the try-it form holds what the visitor types as their limits (js/settle-form.js)
// and sends it to the arbiter only, in one POST /deal. index.html loads this module on its
// own. site.js, site-actions.js, the reads (js/arbiter-actions.js) and the bridge never
// import it, so the page's assistant cannot read the form (tests/arbiter-site.test.mjs
// checks the imports).
import { ArbiterActions } from "./arbiter-actions.js";
import { ArbiterApi } from "./api.js";
import { EXAMPLE_PRESET, EXAMPLE_REQUEST, RULES } from "./arbiter-config.js";
import { CountingBoard } from "./counting-board.js";
import { Dom } from "./dom.js";
import { PriceLine } from "./price-line.js";
import { QuoteView } from "./quote-view.js";
import { SettleForm } from "./settle-form.js";
import { TermSheet } from "./term-sheet.js";
import { base64UrlEncode } from "./verify.js";

/**
 * Settles the worked example from this page: the sellers' public prices, the visitor's
 * limits, one POST /deal, and the term sheet checked in this browser.
 *
 * "Try it" settles at once with the example's own limits (EXAMPLE_PRESET: what a visitor would
 * type) and shows the result on the table. Under it come the signed sheet, the limits as a sealed
 * letter and the sellers' public prices, so the visitor can change the limits and settle again.
 */
export class TryIt {
  /**
   * Find the section's elements.
   */
  constructor() {
    this.inputs = document.querySelector("#try-inputs");
    this.quoteBox = document.querySelector("#try-quote");
    this.formElement = document.querySelector("#try-form");
    this.fields = document.querySelector("#try-fields");
    this.button = document.querySelector("#try-settle");
    this.go = document.querySelector("#try-go");
    this.status = document.querySelector("#try-status");
    this.result = document.querySelector("#try-result");
    this.readout = document.querySelector("#board-readout");
    this.table = document.querySelector("#board");
    this.board = new CountingBoard(this.table);
    this.line = new PriceLine(document.querySelector("#board-between"));
    this.slide = document.querySelector("#budget-slide");
    this.hint = document.querySelector("#slide-hint");
    this.letter = {
      whose: document.querySelector("#letter-whose"),
      budget: document.querySelector("#letter-budget"),
      seen: document.querySelector("#letter-seen"),
      unseen: document.querySelector("#letter-unseen"),
    };
    this.form = null;
    this.busy = false;
    this.dragging = false;
  }

  /**
   * Read the sellers' public prices and get the form ready; "Try it" waits for them.
   */
  async start() {
    this.board.reset();
    this.line.start();
    this.board.refit();
    this.go.addEventListener("click", this.tryExample.bind(this));
    this.formElement.addEventListener("submit", this.settle.bind(this));
    this.formElement.addEventListener("input", () => this.changed());
    this.slide.addEventListener("pointerdown", () => { this.dragging = true; });
    this.slide.addEventListener("input", () => this.slid());
    this.slide.addEventListener("change", () => this.letGo());
    this.slide.addEventListener("keydown", (event) => {
      // a press that moved nothing says no "change": what comes next is the keyboard's
      this.dragging = false;
      if (event.key === "Enter") {
        this.settle(null);
      }
    });
    this.ready = this.load();
    if (Dom.takeHeld(this.go)) {
      this.tryExample();
    }
    await this.ready;
  }

  /**
   * Read the sellers' public prices, show them, and build the limits form (still closed).
   *
   * :return: True when the form is ready.
   */
  async load() {
    const answer = await ArbiterApi.quote(TryIt.publicRequest());
    if (answer.status !== 200 || !answer.body) {
      this.quoteBox.replaceChildren(Dom.element("p", ArbiterApi.problem(answer), "problem"));
      return false;
    }
    if (!answer.body.ok) {
      this.quoteBox.replaceChildren(QuoteView.element(answer.body, "try-quote-heading"));
      return false;
    }
    this.quote = answer.body;
    this.quoteBox.replaceChildren(QuoteView.element(this.quote, "try-quote-heading"));
    this.form = new SettleForm(this.quote, "try");
    this.form.preset(EXAMPLE_PRESET);
    this.fields.replaceChildren(this.form.element);
    const total = this.quote.publicTotal.cents / 100;
    this.slide.min = String(Math.round(total * (1 - ((CountingBoard.COLUMNS - 1) * RULES.stepPct) / 100)));
    this.slide.max = String(Math.round(total));
    this.slide.step = "1";
    this.follow();
    return true;
  }

  /**
   * "Try it": settle the example with its own limits.
   */
  async tryExample() {
    if (this.busy) {
      return;
    }
    if (!this.form) {
      this.status.textContent = "Reading the sellers' public prices…";
      if (!await this.ready) {
        this.status.textContent = "The sellers' prices could not be read, so there is nothing to settle yet.";
        this.inputs.hidden = false;
        return;
      }
    }
    await this.settle(null);
  }

  /**
   * The worked example's public request.
   *
   * :return: {format, sellers, deadline}.
   */
  static publicRequest() {
    return {
      format: ArbiterActions.DEAL_FORMAT,
      sellers: EXAMPLE_REQUEST.sellers,
      deadline: EXAMPLE_REQUEST.deadline,
    };
  }

  /**
   * The discount the budget needs off the public total, in percent: none when the budget
   * covers it. The arbiter's own rule (core.js): (public total - budget) / public total.
   *
   * :param publicCents: The public total, in cents.
   * :param budget: The budget the visitor typed, as an amount.
   * :return: The percentage.
   */
  static needPct(publicCents, budget) {
    const budgetCents = Math.round(budget * 100);
    return publicCents > budgetCents ? ((publicCents - budgetCents) / publicCents) * 100 : 0;
  }

  /**
   * Write an amount in the sellers' currency, as the arbiter writes it.
   *
   * :param amount: The amount.
   * :param currency: The ISO code.
   * :return: The text, such as "€305".
   */
  static money(amount, currency) {
    const whole = Number.isInteger(amount);
    return new Intl.NumberFormat("en-US", {style: "currency", currency: currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2}).format(amount);
  }

  /**
   * Say in two short sentences how the price came about: what the budget needs off the public total,
   * and where the price lies from there. "Halfway" is the arbiter's rule: the public step nearest
   * halfway between what the budget needs and the most the sellers' sealed terms allow.
   *
   * :param receipt: The signed receipt.
   * :param mandate: What the visitor set.
   * :param needPct: The discount the budget needs.
   * :param check: From TermSheet.check().
   * :return: The paragraph.
   */
  static explain(receipt, mandate, needPct, check) {
    // The example's own budget is not the visitor's: say so until they change it.
    const whose = TryIt.isExampleBudget(mandate) ? "The budget" : "Your budget";
    const need = CountingBoard.pctText(Math.round(needPct * 10) / 10);
    const first = needPct > 0 ? `${whose} needs ${need} off.` : `${whose} covers the public price.`;
    const line = Dom.element("p", "", "read-why");
    if (!check.ok) {
      line.append(Dom.element("strong", "This answer's signature does not check. Do not rely on it."));
      return line;
    }
    if (receipt.outcome !== "deal") {
      line.append(Dom.element("strong", "No deal. "), `${first} No price fits that and every seller's sealed limit.`);
      return line;
    }
    line.append(Dom.element("span", `Total ${receipt.total.display}. `, "visually-hidden"));
    const step = `${receipt.discount.stepPct}%`;
    if (receipt.discount.pct === null) {
      line.append(`${first} No ${step} step fits before the sellers' sealed limit, so the price is the whole budget.`);
      return line;
    }
    const price = receipt.discount.pct > 0 ? `${CountingBoard.pctText(receipt.discount.pct)}` : "0%, the public price";
    line.append(`${first} Halfway from ${needPct > 0 ? "there" : "0%"} to the sellers' sealed limit, the nearest ${step} step is ${price}.`);
    return line;
  }

  /**
   * The words on the price's slip.
   *
   * :param receipt: The signed receipt of a deal whose signature checks.
   * :return: {sum, off, signed}.
   */
  static slipWords(receipt) {
    const pct = receipt.discount.pct;
    const off = pct === null ? `instead of the public ${receipt.publicTotal.display}` : (pct > 0 ? `${CountingBoard.pctText(pct)} off the public ${receipt.publicTotal.display}` : "the public price");
    return {sum: receipt.total.display, off: off, signed: "Signed. This browser checked the signature."};
  }

  /**
   * Tell whether the budget sent is still the example's own (EXAMPLE_PRESET).
   *
   * :param mandate: What the form read.
   * :return: True when the visitor has not changed the budget.
   */
  static isExampleBudget(mandate) {
    return Number(mandate.budgetCap.amount) === Number(EXAMPLE_PRESET.budget);
  }

  /**
   * Hold or free the two buttons that settle. They stay focusable while a settlement runs and
   * the board moves (aria-disabled, not disabled), so the keyboard's focus stays where the
   * visitor left it.
   *
   * :param busy: True while settling.
   */
  hold(busy) {
    for (const button of [this.button, this.go]) {
      if (busy) {
        button.setAttribute("aria-disabled", "true");
      } else {
        button.removeAttribute("aria-disabled");
      }
    }
  }

  /**
   * Show what went into the settlement: the example's limits, to change and settle again, and the
   * sellers' public prices.
   */
  showInputs() {
    this.formElement.hidden = false;
    this.inputs.hidden = false;
  }

  // ------------------------------------------------------------------ the budget, set on the table
  /**
   * Read the budget as it is in the form now, on the buyer's letter and on the slide.
   *
   * :return: What it needs off the public total, in percent. With no amount in the form, both stay on
   *   the last one, and so does this.
   */
  follow() {
    const typed = SettleForm.parseAmount(this.form.cap.value);
    const amount = typed === null ? Number(this.slide.value) : typed;
    const text = TryIt.money(amount, this.quote.currency);
    const need = TryIt.needPct(this.quote.publicTotal.cents, amount);
    this.letter.budget.textContent = text;
    this.letter.budget.style.setProperty("--chars", String(Math.max(6, text.length)));
    // Both letters speak to the same person: the example's buyer, or whoever moved the counter.
    const example = amount === Number(EXAMPLE_PRESET.budget);
    this.letter.whose.textContent = example ? "Buyer's budget" : "Your budget";
    this.letter.unseen.textContent = example ? "the buyer never saw it" : "you never saw it";
    this.slide.value = String(amount);
    this.slide.setAttribute("aria-valuetext", `${text}, ${need > 0 ? `needs ${CountingBoard.pctText(Math.round(need * 10) / 10)} off` : "covers the public price"}`);
    return need;
  }

  /**
   * The gold counter was moved: the budget is where it lies now. Nothing is sent. While a settlement
   * runs it stays where it is.
   */
  slid() {
    if (this.busy) {
      this.follow();
      return;
    }
    this.form.cap.value = this.slide.value;
    this.changed();
  }

  /**
   * The gold counter was let go: ask Tally House once. The arrow keys say the same at every step, so
   * only a pointer's letting go counts; with the keyboard, Enter or the button settles.
   */
  letGo() {
    if (!this.dragging) {
      return;
    }
    this.dragging = false;
    this.settle(null);
  }

  /**
   * The limits are no longer the ones last settled: the price is taken off the string, so it is not
   * read as the answer to them, and the button is back in its place. The last sheet stays where it is,
   * so nothing under the visitor's hand moves, and says what it is.
   */
  changed() {
    this.clear();
  }

  /**
   * Take the last answer off the table. The budget's counter lies where the budget in the form puts it,
   * or on its letter as long as it cannot be dragged.
   */
  clear() {
    const needPct = this.follow();
    this.status.textContent = "";
    this.readout.replaceChildren();
    this.line.rest();
    this.board.reset(this.slide.hidden ? null : needPct);
    const sheet = this.result.querySelector(".chirograph");
    if (sheet) {
      sheet.querySelector(".chiro-note").textContent = "From the last limits you settled.";
    }
  }

  /**
   * Get the table into the window when part of it is not, before anything on it moves: from the form
   * under it, or in a low window. The page moves only as far as it must, and not at all when the
   * whole table is there. A window lower than the table gets the place where the price will hang.
   */
  look() {
    const box = this.table.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) {
      return;
    }
    const part = box.height > window.innerHeight ? this.table.querySelector("#board-slip") : this.table;
    part.scrollIntoView({block: "nearest", behavior: CountingBoard.still() ? "auto" : "smooth"});
  }

  /**
   * Send the visitor's limits with the public request, and show the checked answer on the
   * table and as the signed sheet.
   *
   * :param event: The form's submit event, or null for "Try it".
   */
  async settle(event) {
    if (event) {
      event.preventDefault();
    }
    if (this.busy || !this.form) {
      return;
    }
    const read = this.form.read();
    if (!read.ok) {
      // The last result answered other limits: clear it, so it is not read as the answer
      // to what is in the form now (QA T40b, defect 8).
      this.result.replaceChildren();
      this.clear();
      return;
    }
    // One press is one settlement, until its sheet is shown: a press while the board still moves
    // would ask Tally House again and start the board over under the first (QA 12/24, S3).
    this.busy = true;
    this.hold(true);
    this.look();
    try {
      await this.settleWith(read.mandate);
    } finally {
      this.busy = false;
      this.hold(false);
    }
  }

  /**
   * Ask Tally House for one settlement, and show it, from the asking to the sheet.
   *
   * :param mandate: The visitor's limits, as the form read them.
   */
  async settleWith(mandate) {
    this.readout.replaceChildren();
    this.line.rest();
    this.status.textContent = "Settling with Tally House…";
    const sent = {
      sellers: this.quote.sellers.map((seller) => ({site: seller.site, items: seller.items.map((item) => ({id: item.id, quantity: item.quantity}))})),
      deadline: EXAMPLE_REQUEST.deadline,
      nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(16))),
    };
    // What the budget needs off the public prices is known here: its counter goes there while Tally
    // House is asked.
    const asked = this.board.ask(TryIt.needPct(this.quote.publicTotal.cents, mandate.budgetCap.amount));
    const answer = await ArbiterApi.deal(Object.assign({format: ArbiterActions.DEAL_FORMAT}, sent, {mandate: mandate}));
    await asked;
    this.status.textContent = "";
    if (answer.status !== 200 || !answer.body) {
      const problem = TryIt.clocked(ArbiterApi.problem(answer));
      this.form.showProblem(problem);
      this.clear();
      // Say it where the visitor pressed, too: the letter with the problem may be off screen.
      this.status.textContent = problem;
      this.showInputs();
      this.result.replaceChildren();
      return;
    }
    const check = await TermSheet.check(answer.body, sent);
    const receipt = answer.body.receipt;
    const publicCents = (receipt.publicTotal || this.quote.publicTotal).cents;
    const needPct = TryIt.needPct(publicCents, mandate.budgetCap.amount);
    let pricePct = null;
    if (receipt.outcome === "deal" && check.ok) {
      pricePct = receipt.discount.pct !== null ? receipt.discount.pct : ((publicCents - receipt.total.cents) / publicCents) * 100;
    }
    const shared = pricePct !== null && receipt.discount.pct === null;
    this.present();
    this.line.say("acting");
    this.letter.seen.textContent = shared ? "it is the price now" : "the sellers never saw it";
    await this.board.show({needPct: needPct, pricePct: pricePct, stepPct: receipt.discount ? receipt.discount.stepPct : RULES.stepPct, shared: shared});
    if (pricePct === null) {
      await this.line.show("apart", null, CountingBoard.still());
    } else {
      await this.line.show(shared ? "shared" : "between", TryIt.slipWords(receipt), CountingBoard.still());
    }
    this.readout.replaceChildren(TryIt.explain(receipt, mandate, needPct, check));
    this.result.replaceChildren(TryIt.chirograph(TermSheet.element(receipt, check), check));
    this.showInputs();
    this.go.textContent = "Settle again";
    this.button.textContent = "Settle again";
  }

  /**
   * The price is about to take the button's place: the budget's counter can be dragged from now on,
   * and a keyboard that was on the button goes to it.
   */
  present() {
    const pressed = document.activeElement === this.go;
    this.slide.hidden = false;
    this.hint.hidden = false;
    if (pressed) {
      this.slide.focus({preventScroll: true});
    }
  }

  /**
   * Say a moment as the visitor's own clock does: the arbiter's words give it for a program.
   *
   * :param text: The arbiter's words, such as "Try again after 2026-12-25T06:10:11.843Z."
   * :return: The same words, such as "Try again after Dec 25, 3:10 PM."
   */
  static clocked(text) {
    return text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (moment) => new Date(moment).toLocaleString("en-US", {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"}));
  }

  /**
   * Lay the signed sheet out as Tally House's half of a chirograph: the top cut in a zigzag
   * through the name written across both halves, and, when the signature checks, Tally
   * House's seal hanging from its foot.
   *
   * :param sheet: The term sheet from TermSheet.element().
   * :param check: From TermSheet.check().
   * :return: The element.
   */
  static chirograph(sheet, check) {
    const wrap = Dom.element("div", "", `chirograph${check.ok ? " is-signed" : ""}`);
    const cut = Dom.element("div", "", "chiro-cut");
    cut.setAttribute("aria-hidden", "true");
    // One line on what the cut is and whether the signature checks, said once; the key's id and
    // the receipt's number, for whoever wants them, are folded under it.
    const note = Dom.element("p", check.ok
      ? "Your half of the tally. This browser checked the signature."
      : "Your half of the tally, but its signature does not check.", "chiro-note");
    sheet.prepend(note);
    const details = Dom.element("details", "", "sheet-details");
    details.append(Dom.element("summary", "Receipt details"), ...[...sheet.children].filter((part) => /^sheet-(check|meta)$/.test(part.className)));
    sheet.append(details);
    wrap.append(cut, sheet);
    if (check.ok) {
      const seal = document.createElement("img");
      seal.className = "chiro-seal";
      seal.src = "art/seal.png";
      seal.alt = "Tally House's seal: the signature checks.";
      seal.width = 32;
      seal.height = 40;
      wrap.append(seal);
    }
    return wrap;
  }
}

// Start only on the visitor's page, not when a test imports this module.
if (typeof window !== "undefined" && document.querySelector("#try-form")) {
  new TryIt().start();
}
