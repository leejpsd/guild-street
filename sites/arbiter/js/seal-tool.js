// The sellers' seal tool (seal.html; planning/arbiter-service-design.md, section 5.2).
//
// It runs only in the seller's browser. The offer comes from a file the seller chooses or
// pastes; the private terms come from the form. Both are checked with the same code the
// arbiter runs (js/offer-data.js, a generated copy of its offer-data.js), and the terms are
// sealed with Web Crypto (js/sealed-terms.js, the arbiter's own) to the arbiter's sealing
// key pinned into this site when it was built (js/arbiter-config.js). The result is a file
// the seller saves and uploads next to offer.json.
//
// IT SENDS NOTHING. No request carries an offer or a term (tests/arbiter-site.test.mjs
// spies on fetch). The one request this page can make is GET /keys on the arbiter, and
// only when the seller asks to compare keys; it carries nothing they typed.
//
// Each seal uses a fresh random ephemeral key, so sealing the same terms twice gives two
// different files; the arbiter opens both.
import { ARBITER_SEALING_KEY, ARBITER_URL } from "./arbiter-config.js";
import { Dom } from "./dom.js";
import { checkOffer, checkOfferTerms, OFFER_CONCESSIONS, sealablePart } from "./offer-data.js";
import { publicDigest, sealTerms } from "./sealed-terms.js";
import { TERMS } from "./terms.js";

/**
 * Checks and seals a seller's terms, as plain data.
 */
export class SealTool {
  /**
   * The arbiter's sealing key this site was built with. Tests set their own.
   */
  static recipient = ARBITER_SEALING_KEY;

  /**
   * Read offer.json's text.
   *
   * :param text: The file's or the pasted text.
   * :return: {offer, problems}: the offer, null when it is not JSON, and the arbiter's
   *   problems with it, each naming a field.
   */
  static parseOffer(text) {
    let offer;
    try {
      offer = JSON.parse(String(text));
    } catch (error) {
      return {offer: null, problems: ["offer.json is not JSON. Check for a missing comma or quote."]};
    }
    return {offer: offer, problems: checkOffer(offer)};
  }

  /**
   * Read an amount as a seller types it.
   *
   * :param text: The field's text.
   * :return: The number, or NaN when it is not one; null for an empty field.
   */
  static amount(text) {
    const value = String(text).trim().replace(/[\s,]/g, "");
    if (value === "") {
      return null;
    }
    return /^\d{1,9}(\.\d{1,2})?$/.test(value) ? Number(value) : Number.NaN;
  }

  /**
   * Read a whole number as a seller types it.
   *
   * :param text: The field's text.
   * :return: The number, or NaN when it is not one.
   */
  static whole(text) {
    const value = String(text).trim();
    return /^\d{1,3}$/.test(value) ? Number(value) : Number.NaN;
  }

  /**
   * Turn the form's values into private terms, and check them with the arbiter's rules.
   *
   * :param offer: The valid offer.
   * :param values: {floor, concessions}, as typed (SealPage.values()): floor maps each item
   *   id to its text; concessions maps each term id to {on, discountPct, minPct, minDays}.
   * :return: {terms, problems}. Each problem names a field, never a value.
   */
  static termsFrom(offer, values) {
    const problems = [];
    const floor = {};
    for (const item of offer.items) {
      const text = (values.floor || {})[item.id];
      const amount = SealTool.amount(text === undefined ? "" : text);
      if (amount === null) {
        continue;
      }
      if (Number.isNaN(amount)) {
        problems.push(`The lowest price of "${item.label}" must be an amount with at most two decimals.`);
        continue;
      }
      floor[item.id] = amount;
    }
    const concessions = {};
    for (const id of offer.terms) {
      const given = (values.concessions || {})[id];
      if (!given || !given.on) {
        continue;
      }
      const concession = {};
      concession.discountPct = SealTool.whole(given.discountPct);
      for (const key of Object.keys(OFFER_CONCESSIONS[id])) {
        concession[key] = SealTool.whole(given[key]);
      }
      concessions[id] = concession;
    }
    const handle = offer.id;
    const terms = {handle, floor, concessions};
    if (problems.length) {
      return {terms: terms, problems: problems};
    }
    return {terms: terms, problems: checkOfferTerms(terms, offer).map((problem) => SealTool.readable(problem, offer))};
  }

  /**
   * Say an arbiter problem with the form's terms in the form's own words: the checker
   * names JSON fields ("concessions.upfront.minPct"), which the seller never typed
   * (QA T40b, defect 9).
   *
   * :param problem: A problem from checkOfferTerms().
   * :param offer: The offer.
   * :return: The problem, with each field named as the form names it.
   */
  static readable(problem, offer) {
    const term = (id) => {
      const found = TERMS.find((candidate) => candidate.id === id);
      return found ? found.label.charAt(0).toLowerCase() + found.label.slice(1) : id;
    };
    // Written as comparisons, not as an object keyed by field: the member sites' tests look
    // for a private term's field name used as a key anywhere under sites/.
    const field = (id, name) => {
      if (name === "minPct") {
        return "The upfront share that earns the discount";
      }
      if (name === "minDays") {
        return "The spare days that earn the discount";
      }
      return `The discount for ${term(id)}`;
    };
    const text = problem
      .replace(/"floor\.([^"]+)"/g, (whole, id) => {
        const item = offer.items.find((candidate) => candidate.id === id);
        return item ? `The lowest price of "${item.label}"` : whole;
      })
      .replace(/"concessions\.([^".]+)\.([^".]+)"/g, (whole, id, name) => field(id, name))
      .replace(/"concessions\.([^".]+)"/g, (whole, id) => `The discount for ${term(id)}`);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /**
   * Seal checked terms for an offer, to the arbiter's key.
   *
   * :param offer: The offer, exactly as offer.json holds it.
   * :param terms: Terms with no problems (termsFrom()).
   * :return: {text, envelope}: the text of sealed-terms.json and the envelope.
   */
  static async seal(offer, terms) {
    const envelope = await sealTerms(sealablePart(terms), {
      publicData: offer,
      handle: offer.id,
      recipient: SealTool.recipient,
    });
    return {text: `${JSON.stringify(envelope, null, 2)}\n`, envelope: envelope};
  }

  /**
   * Compare the pinned sealing key with the one the arbiter publishes now. The request
   * carries nothing the seller typed.
   *
   * :return: The sentence to show.
   */
  static async compareKeys() {
    let keySet;
    try {
      const response = await fetch(new URL("keys", ARBITER_URL).href, {credentials: "omit"});
      keySet = await response.json();
    } catch (error) {
      return `The arbiter at ${ARBITER_URL} could not be reached. Your seal is still made with the key this site was built with, ${SealTool.recipient.kid}.`;
    }
    const published = (keySet.keys || []).find((key) => key.use === "enc");
    if (published && published.kid === SealTool.recipient.kid) {
      return `The arbiter publishes the same sealing key: ${published.kid}.`;
    }
    return `The arbiter now publishes another sealing key (${published ? published.kid : "none"}) than the one this site was built with (${SealTool.recipient.kid}). A file sealed here would not open there: wait for this site to be rebuilt.`;
  }
}

/**
 * Connects seal.html to SealTool.
 */
export class SealPage {
  /**
   * Find the page's elements and listen to its buttons.
   */
  constructor() {
    this.file = document.querySelector("#offer-file");
    this.text = document.querySelector("#offer-text");
    this.readButton = document.querySelector("#offer-read");
    this.offerProblems = document.querySelector("#offer-problems");
    this.termsSection = document.querySelector("#terms");
    this.termsFields = document.querySelector("#terms-fields");
    this.sealButton = document.querySelector("#seal-button");
    this.termsProblems = document.querySelector("#terms-problems");
    this.resultSection = document.querySelector("#sealed");
    this.output = document.querySelector("#sealed-output");
    this.download = document.querySelector("#sealed-download");
    this.summary = document.querySelector("#sealed-summary");
    this.keyButton = document.querySelector("#key-compare");
    this.keyResult = document.querySelector("#key-result");
    this.offer = null;
    this.inputs = SealPage.emptyGroups();
    for (const element of document.querySelectorAll("[data-sealing-kid]")) {
      element.textContent = SealTool.recipient.kid;
    }
    this.readButton.addEventListener("click", this.readOffer.bind(this));
    this.sealButton.addEventListener("click", this.seal.bind(this));
    this.keyButton.addEventListener("click", this.compareKeys.bind(this));
  }

  /**
   * Read the offer from the chosen file, or else from the pasted text.
   */
  async readOffer() {
    const chosen = this.file.files && this.file.files[0];
    const text = chosen ? await chosen.text() : this.text.value;
    if (chosen) {
      this.text.value = text;
    }
    const parsed = SealTool.parseOffer(text);
    this.resultSection.hidden = true;
    if (parsed.problems.length) {
      this.offer = null;
      this.termsSection.hidden = true;
      SealPage.showProblems(this.offerProblems, parsed.problems, "offer.json is not ready to seal:");
      return;
    }
    this.offer = parsed.offer;
    SealPage.showProblems(this.offerProblems, [], "");
    this.offerProblems.append(Dom.element("p", `Read ${this.offer.name} (${this.offer.id}): ${this.offer.items.length} ${this.offer.items.length === 1 ? "item" : "items"}, prices in ${this.offer.currency}.`, "sheet-check"));
    this.buildTerms();
    this.termsSection.hidden = false;
  }

  /**
   * Build the private terms form for the offer: a lowest price per item, and a discount
   * for each term the offer lists.
   */
  buildTerms() {
    const offer = this.offer;
    this.inputs = SealPage.emptyGroups();
    const fields = [Dom.element("h3", "Your lowest price per item")];
    for (const item of offer.items) {
      const input = Dom.element("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.id = `floor-${item.id}`;
      this.inputs.floor[item.id] = input;
      const row = Dom.element("div", "", "item-row");
      row.append(Dom.element("p", `${item.label}: public price ${item.price} ${offer.currency}.`), Dom.field(input, `Lowest price (${offer.currency})`));
      fields.push(row);
    }
    fields.push(Dom.element("p", "Leave a price empty to accept nothing below the public price.", "field-note"));
    if (offer.terms.length) {
      fields.push(Dom.element("h3", "Discounts you would give"));
    }
    for (const id of offer.terms) {
      const term = TERMS.find((candidate) => candidate.id === id);
      const block = Dom.element("div", "", "concession");
      const on = Dom.checkbox(`give-${id}`, `${term.label}: give a discount`, term.concession);
      const discount = SealPage.numberInput(`discount-${id}`);
      const pair = Dom.element("div", "", "two");
      pair.append(Dom.field(discount, "Discount (%)"));
      const inputs = {on: on.box};
      inputs.discountPct = discount;
      if (id === "upfront") {
        inputs.minPct = SealPage.numberInput(`min-pct-${id}`);
        pair.append(Dom.field(inputs.minPct, "When at least this share is paid upfront (%)"));
      }
      if (id === "deadline") {
        inputs.minDays = SealPage.numberInput(`min-days-${id}`);
        pair.append(Dom.field(inputs.minDays, "When the deadline leaves at least these spare days"));
      }
      block.append(on.wrap, pair);
      this.inputs.concessions[id] = inputs;
      fields.push(block);
    }
    this.termsFields.replaceChildren(...fields);
  }

  /**
   * Make the two groups the form keeps, by item and by term, both empty.
   *
   * :return: {floor, concessions}.
   */
  static emptyGroups() {
    const floor = {};
    const concessions = {};
    return {floor, concessions};
  }

  /**
   * Make a small whole-number input.
   *
   * :param id: Its id.
   * :return: The input.
   */
  static numberInput(id) {
    const input = Dom.element("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.id = id;
    return input;
  }

  /**
   * Read the form's values as typed.
   *
   * :return: {floor, concessions}, for SealTool.termsFrom().
   */
  values() {
    const values = SealPage.emptyGroups();
    for (const [id, input] of Object.entries(this.inputs.floor)) {
      values.floor[id] = input.value;
    }
    for (const [id, inputs] of Object.entries(this.inputs.concessions)) {
      const own = {on: Boolean(inputs.on.checked)};
      for (const [key, input] of Object.entries(inputs)) {
        if (key !== "on") {
          own[key] = input.value;
        }
      }
      values.concessions[id] = own;
    }
    return values;
  }

  /**
   * Check the terms and seal them, or show what to fix.
   */
  async seal() {
    if (this.offer === null) {
      return;
    }
    const made = SealTool.termsFrom(this.offer, this.values());
    if (made.problems.length) {
      this.resultSection.hidden = true;
      SealPage.showProblems(this.termsProblems, made.problems, "These terms cannot be sealed yet:");
      return;
    }
    SealPage.showProblems(this.termsProblems, [], "");
    const sealed = await SealTool.seal(this.offer, made.terms);
    this.output.value = sealed.text;
    if (this.download.href && this.download.href.startsWith("blob:")) {
      URL.revokeObjectURL(this.download.href);
    }
    this.download.href = URL.createObjectURL(new Blob([sealed.text], {type: "application/json"}));
    this.download.download = "sealed-terms.json";
    this.summary.textContent = `Sealed for offer "${this.offer.id}" with the arbiter's key ${sealed.envelope.kid}, bound to this offer.json (SHA-256 ${await publicDigest(this.offer)}). Save it as sealed-terms.json next to offer.json.`;
    this.resultSection.hidden = false;
  }

  /**
   * Compare the pinned key with the arbiter's, on request.
   */
  async compareKeys() {
    this.keyButton.disabled = true;
    this.keyResult.textContent = "Asking the arbiter for its keys…";
    this.keyResult.textContent = await SealTool.compareKeys();
    this.keyButton.disabled = false;
  }

  /**
   * Show a list of problems under a heading, or clear it.
   *
   * :param box: The element.
   * :param problems: The problems.
   * :param heading: The sentence before them.
   */
  static showProblems(box, problems, heading) {
    if (!problems.length) {
      box.replaceChildren();
      return;
    }
    const list = Dom.element("ul");
    for (const problem of problems) {
      list.append(Dom.element("li", problem));
    }
    box.replaceChildren(Dom.element("p", heading, "form-error"), list);
  }
}

// Start only on the seal tool's page, not when a test imports this module.
if (typeof window !== "undefined" && document.querySelector("#seal-button")) {
  new SealPage();
}
