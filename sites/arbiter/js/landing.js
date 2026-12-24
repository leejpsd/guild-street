// The landing page's own code: the arbiter's address, keys and limits filled in from
// js/arbiter-config.js, the snippets other teams copy, "Check my folder", and "Try it",
// which settles the worked example from this page's code (path B, design 1.3) and shows it
// on Tally House's counting board (js/counting-board.js, display only). While it settles,
// "Try it" and "Settle" stay focusable (aria-disabled), and the signed sheet is brought into
// view with the keyboard's focus on its heading.
//
// PRIVATE: the try-it form holds what the visitor types as their limits (js/settle-form.js)
// and sends it to the arbiter only, in one POST /deal. index.html loads this module on its
// own. site.js, site-actions.js, the reads (js/arbiter-actions.js) and the bridge never
// import it, so the page's assistant cannot read the form (tests/arbiter-site.test.mjs
// checks the imports).
import { ArbiterActions } from "./arbiter-actions.js";
import { ArbiterApi } from "./api.js";
import {
  ARBITER_SIGNING_KEYS,
  ARBITER_SEALING_KEY,
  ARBITER_URL,
  EXAMPLE_PRESET,
  EXAMPLE_REQUEST,
  NETWORK_URL,
  RULES,
  SAMPLE_SELLERS,
  SITE_URL,
  VERIFY_JS_SHA256,
} from "./arbiter-config.js";
import { CountingBoard } from "./counting-board.js";
import { Dom } from "./dom.js";
import { QuoteView } from "./quote-view.js";
import { SettleForm } from "./settle-form.js";
import { TermSheet } from "./term-sheet.js";
import { base64UrlEncode } from "./verify.js";

/**
 * Runs the landing page.
 */
export class Landing {
  /**
   * The label other sites give the arbiter on their consent card, as suggested.
   */
  static LABEL = "Guild Street Arbiter";

  /**
   * The values the page shows from js/arbiter-config.js, by the name in data-config.
   *
   * :return: The values.
   */
  static configValues() {
    return {
      apiUrl: ARBITER_URL,
      siteUrl: SITE_URL,
      networkUrl: NETWORK_URL,
      signingKid: ARBITER_SIGNING_KEYS.keys.map((key) => key.kid).join(", "),
      sealingKid: ARBITER_SEALING_KEY.kid,
      verifySha256: VERIFY_JS_SHA256,
    };
  }

  /**
   * Give the tool name another site's runtime makes from the arbiter's network URL: the
   * URL's whole path, with "/" as "_".
   *
   * :param networkUrl: The network URL.
   * :return: The tool name, such as "guild_arbiter".
   */
  static toolName(networkUrl) {
    return new URL(networkUrl).pathname.replace(/^\/+/, "").replaceAll("/", "_");
  }

  /**
   * Write the snippets another team copies, with this arbiter's addresses and key.
   *
   * :return: {hocon, manifest, line, check, page}.
   */
  static snippets() {
    const origin = new URL(SITE_URL).origin;
    const tool = Landing.toolName(NETWORK_URL);
    return {
      hocon: `"link_labels": {
    ${JSON.stringify(NETWORK_URL)}: ${JSON.stringify(Landing.LABEL)}
},
...
"tools": [${JSON.stringify(NETWORK_URL)}]`,
      manifest: `"allowed_peers": [${JSON.stringify(origin)}]`,
      line: `- To settle a fair price with sellers that publish an offer, ask ${tool} with the sellers' folder addresses, the items and quantities, and any deadline. Never put a budget or limit in the request: the visitor types it in the arbiter's own window. Pass on its summary lines exactly.`,
      check: `node SKILL_DIR/scripts/build_network.mjs <your network>.hocon --manifest agent-manifest.json
node SKILL_DIR/scripts/check_partner.mjs ${NETWORK_URL} --origin <your site's origin>`,
      page: `import { verifyReceipt } from "./verify.js";   // a copy, next to your page

const ARBITER = ${JSON.stringify(ARBITER_URL)};
const PINNED_KEYS = ${JSON.stringify(ARBITER_SIGNING_KEYS)};

const response = await fetch(\`\${ARBITER}deal\`, {
  method: "POST",
  headers: {"Content-Type": "application/json"},
  body: JSON.stringify(request),   // sellers, items, nonce and mandate, built by your page code
});
const signed = await response.json();
const result = await verifyReceipt(signed, PINNED_KEYS);   // then check issuer, format, request and nonce`,
    };
  }

  /**
   * Fill the page from js/arbiter-config.js and start its forms.
   */
  static start() {
    const values = Landing.configValues();
    for (const element of document.querySelectorAll("[data-config]")) {
      element.textContent = values[element.dataset.config] || "";
    }
    for (const element of document.querySelectorAll("[data-rule]")) {
      element.textContent = String(RULES[element.dataset.rule]);
    }
    for (const link of document.querySelectorAll("[data-api-href]")) {
      link.href = new URL(link.dataset.apiHref, ARBITER_URL).href;
    }
    for (const link of document.querySelectorAll("[data-seller-href]")) {
      const seller = SAMPLE_SELLERS.find((candidate) => candidate.id === link.dataset.sellerHref);
      link.href = seller ? new URL("offer.json", seller.site).href : "#";
    }
    const snippets = Landing.snippets();
    for (const [name, text] of Object.entries(snippets)) {
      document.querySelector(`#snippet-${name}`).textContent = text;
    }
    document.querySelector("#pinned-key").textContent = JSON.stringify(ARBITER_SIGNING_KEYS, null, 2);
    const check = document.querySelector("#check-form");
    check.addEventListener("submit", Landing.checkFolder);
    if (Landing.takeHeld(check)) {
      Landing.checkFolder({preventDefault: () => {}});
    }
    new TryIt().start();
  }

  /**
   * Whether a form or button was pressed before this code had loaded (js/early-press.js): the
   * press is acted on now, once.
   *
   * :param pressed: The form or button.
   * :return: True when it was.
   */
  static takeHeld(pressed) {
    const held = Boolean(pressed.dataset.held);
    delete pressed.dataset.early;
    delete pressed.dataset.held;
    return held;
  }

  /**
   * Check the folder the visitor typed, through the arbiter.
   *
   * :param event: The form's submit event.
   */
  static async checkFolder(event) {
    event.preventDefault();
    const field = document.querySelector("#check-site");
    const button = document.querySelector("#check-button");
    const out = document.querySelector("#check-result");
    const site = field.value.trim();
    if (!/^https?:\/\/\S+$/.test(site)) {
      field.setAttribute("aria-invalid", "true");
      out.replaceChildren(Dom.element("p", "Type the full address of your folder, starting with https://.", "form-error"));
      field.focus();
      return;
    }
    field.setAttribute("aria-invalid", "false");
    button.disabled = true;
    out.replaceChildren(Dom.element("p", "Asking the arbiter…", "status"));
    const result = await ArbiterActions.check({site: site});
    button.disabled = false;
    out.replaceChildren(...Landing.checkResult(result));
  }

  /**
   * Show a folder check.
   *
   * :param result: From ArbiterActions.check().
   * :return: The elements to show.
   */
  static checkResult(result) {
    if (!result.ok) {
      return [Dom.element("p", result.reason, "problem")];
    }
    const shown = [Dom.element("p", result.text, result.ready ? "sheet-check" : "problem")];
    const problems = result.publicFile ? result.publicFile.problems : [];
    if (problems.length > 1) {
      const list = Dom.element("ul");
      for (const problem of problems) {
        list.append(Dom.element("li", problem));
      }
      shown.push(list);
    }
    if (result.sealedTerms && result.publicFile && result.publicFile.ok) {
      shown.push(Dom.element("p", `Sealed terms: ${result.sealedTerms.text}`, "field-note"));
    }
    return shown;
  }
}

/**
 * Settles the worked example from this page: the sellers' public prices, the visitor's
 * limits, one POST /deal, and the term sheet checked in this browser.
 *
 * "Try it" settles at once with the example's own limits (EXAMPLE_PRESET: what a visitor would
 * type), shows the result on the counting board and as the signed sheet, and then opens the
 * limits as a sealed letter, so the visitor can change them and settle again.
 */
export class TryIt {
  /**
   * Find the section's elements.
   */
  constructor() {
    this.quoteBox = document.querySelector("#try-quote");
    this.formElement = document.querySelector("#try-form");
    this.fields = document.querySelector("#try-fields");
    this.button = document.querySelector("#try-settle");
    this.go = document.querySelector("#try-go");
    this.status = document.querySelector("#try-status");
    this.result = document.querySelector("#try-result");
    this.readout = document.querySelector("#board-readout");
    this.board = new CountingBoard(document.querySelector("#board"));
    this.form = null;
    this.busy = false;
  }

  /**
   * Read the sellers' public prices and get the form ready; "Try it" waits for them.
   */
  async start() {
    this.board.reset();
    this.go.addEventListener("click", this.tryExample.bind(this));
    this.formElement.addEventListener("submit", this.settle.bind(this));
    this.ready = this.load();
    if (Landing.takeHeld(this.go)) {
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
   * Say what the board shows, in two short lines: whose budget it is and what it needs off
   * the public total, and what the wax means (or that nothing was agreed). The price and the
   * rule's own sentence are on the signed sheet below, once.
   *
   * :param receipt: The signed receipt.
   * :param mandate: What the visitor typed.
   * :param needPct: The discount the budget needs.
   * :return: The paragraphs.
   */
  readoutLines(receipt, mandate, needPct) {
    const budget = TryIt.money(mandate.budgetCap.amount, mandate.budgetCap.currency);
    const total = (receipt.publicTotal || this.quote.publicTotal).display;
    // The example's own budget is not the visitor's: say so until they change it.
    const whose = TryIt.isExampleBudget(mandate) ? `The example's budget, ${budget},` : `Your budget, ${budget},`;
    const lines = [];
    const need = needPct > 0
      ? `${whose} needs ${CountingBoard.pctText(Math.round(needPct * 10) / 10)} off the public ${total}.`
      : `${whose} covers the public ${total}.`;
    lines.push(Dom.element("p", need, "read-need"));
    lines.push(Dom.element("p", receipt.outcome === "deal"
      ? "The wax marks where the sellers' sealed limits can lie, worked out from the price alone."
      : "No price fits both the budget and every seller's own terms. Nothing was agreed.", "read-sealed"));
    return lines;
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
   * Bring the signed sheet into view and put the keyboard's focus on its heading, so the
   * visitor (and a screen reader) is taken to the result. Scrolls at once when the visitor
   * asks for reduced motion.
   */
  present() {
    const sheet = this.result.querySelector(".chirograph");
    const heading = this.result.querySelector(".sheet-total");
    if (!sheet || !heading) {
      return;
    }
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sheet.scrollIntoView({block: "start", behavior: reduce ? "auto" : "smooth"});
  }

  /**
   * Send the visitor's limits with the public request, and show the checked answer on the
   * board and as the signed sheet.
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
      this.readout.replaceChildren();
      this.board.reset();
      return;
    }
    // One press is one settlement, until its sheet is shown: a press while the board still moves
    // would ask Tally House again and start the board over under the first (QA 12/24, S3).
    this.busy = true;
    this.hold(true);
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
    this.status.textContent = "Settling with Tally House…";
    const sent = {
      sellers: this.quote.sellers.map((seller) => ({site: seller.site, items: seller.items.map((item) => ({id: item.id, quantity: item.quantity}))})),
      deadline: EXAMPLE_REQUEST.deadline,
      nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(16))),
    };
    const answer = await ArbiterApi.deal(Object.assign({format: ArbiterActions.DEAL_FORMAT}, sent, {mandate: mandate}));
    this.status.textContent = "";
    if (answer.status !== 200 || !answer.body) {
      this.form.showProblem(ArbiterApi.problem(answer));
      // Say it where the visitor pressed, too: the letter with the problem may be off screen.
      this.status.textContent = ArbiterApi.problem(answer);
      this.formElement.hidden = false;
      this.result.replaceChildren();
      this.readout.replaceChildren();
      this.board.reset();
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
    this.readout.replaceChildren();
    this.result.replaceChildren();
    const shared = receipt.outcome === "deal" && receipt.discount.pct === null;
    await this.board.show({needPct: needPct, pricePct: pricePct, stepPct: receipt.discount ? receipt.discount.stepPct : RULES.stepPct, shared: shared});
    this.readout.replaceChildren(...this.readoutLines(receipt, mandate, needPct));
    this.result.replaceChildren(TryIt.chirograph(TermSheet.element(receipt, check), check));
    this.formElement.hidden = false;
    this.button.textContent = "Settle again";
    this.present();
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
    // One line on what the cut is: the picture's own meaning, said once.
    const note = Dom.element("p", check.ok
      ? "Your half of the tally: the signature below proves it came from Tally House."
      : "Your half of the tally, but its signature does not check.", "chiro-note");
    sheet.prepend(note);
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

// Start only on the landing page, not when a test imports this module.
if (typeof window !== "undefined" && document.querySelector("#try-form")) {
  Landing.start();
}
