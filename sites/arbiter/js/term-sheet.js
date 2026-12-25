// The arbiter's signed answer to POST /deal (receipt guild-arbiter-receipt/4): checking it,
// and showing it as a term sheet and as summary lines.
//
// The check is the arbiter's own (js/verify.js, a generated copy of its verify.js) with
// the arbiter's signing key pinned when this site was built (js/arbiter-config.js), never
// a key read at checking time. Then it checks what was signed: this arbiter, format /4,
// and the request that was sent, nonce included (design, section 6).
//
// Every amount, date and sentence comes from the receipt as the arbiter wrote it. The
// summary lines only put the receipt's own display texts and sentences in order; nothing
// here works out a price. The receipt holds no budget, so neither do the lines, except
// that a total equal to the budget shows it (basis "budget-shared"), which the window says
// before the visitor settles.
import { ARBITER_SIGNING_KEYS, ARBITER_URL } from "./arbiter-config.js";
import { Dom } from "./dom.js";
import { QuoteView } from "./quote-view.js";
import { canonicalJson, DEAL_RECEIPT_FORMAT, verifyReceipt } from "./verify.js";

/**
 * Checks and shows a deal receipt.
 */
export class TermSheet {
  /**
   * The arbiter's signing keys this site was built with. Tests set their own, as they
   * sign with keys made in memory.
   */
  static pinnedKeys = ARBITER_SIGNING_KEYS;

  /**
   * The arbiter a receipt must name as its issuer.
   */
  static issuer = ARBITER_URL;

  /**
   * Check a signed answer against the request that was sent.
   *
   * :param signed: The answer of POST /deal: {receipt, signature}.
   * :param sent: The public request sent: {sellers, deadline, nonce}.
   * :return: {ok, kid, text}: whether it checks, the key's id, and what to show.
   */
  static async check(signed, sent) {
    const kid = signed && signed.signature ? signed.signature.kid : null;
    if (!TermSheet.pinnedKeys.keys.some((key) => key.kid === kid)) {
      return {ok: false, kid: kid, text: "Not checked: this answer is signed with a key this site was not built with. Do not rely on it."};
    }
    const verified = await verifyReceipt(signed, TermSheet.pinnedKeys);
    if (!verified.ok) {
      return {ok: false, kid: kid, text: `The signature does not check: ${verified.reason} Do not rely on this answer.`};
    }
    const mismatch = TermSheet.mismatch(signed.receipt, sent);
    if (mismatch) {
      return {ok: false, kid: kid, text: `The signature checks, but ${mismatch} Do not rely on this answer.`};
    }
    return {ok: true, kid: kid, text: `Signature checked in this browser with the arbiter's key ${kid}, pinned when this site was built.`};
  }

  /**
   * Say how a receipt differs from the one expected for a request.
   *
   * :param receipt: The signed receipt.
   * :param sent: {sellers, deadline, nonce}.
   * :return: The difference as the end of a sentence, or "" when there is none.
   */
  static mismatch(receipt, sent) {
    if (receipt.format !== DEAL_RECEIPT_FORMAT) {
      return `it is not a deal receipt (${DEAL_RECEIPT_FORMAT}).`;
    }
    if (receipt.issuer !== TermSheet.issuer) {
      return `it names another arbiter, ${receipt.issuer}.`;
    }
    const request = receipt.request || {};
    if (request.nonce !== sent.nonce) {
      return "it answers another request: its nonce is not the one sent.";
    }
    if (request.deadline !== sent.deadline) {
      return "it answers another deadline.";
    }
    const asked = (request.sellers || []).map((seller) => ({site: seller.site, items: seller.items}));
    if (canonicalJson(asked) !== canonicalJson(sent.sellers)) {
      return "it answers other sellers or items than the ones sent.";
    }
    return "";
  }

  /**
   * Write a changed term in a sentence, from the receipt.
   *
   * :param receipt: The receipt.
   * :param id: The term id.
   * :return: The sentence.
   */
  static termText(receipt, id) {
    if (id === "deadline") {
      const deadline = receipt.terms.deadline;
      return `The deadline moves to ${deadline.display}, from ${deadline.requested.display}.`;
    }
    return receipt.terms[id].text;
  }

  /**
   * Write the result as short lines, for the calling assistant to quote exactly.
   *
   * :param receipt: The checked receipt.
   * :return: The lines.
   */
  static summary(receipt) {
    if (receipt.outcome !== "deal") {
      return [
        "No deal, signed by the Guild Street arbiter: with the terms the visitor allowed, no price fits both the budget and every seller's own terms.",
        ...receipt.hints.map((hint) => hint.text),
      ];
    }
    const lines = ["Deal, signed by the Guild Street arbiter."];
    for (const seller of receipt.sellers) {
      lines.push(`${seller.name}${seller.sample ? " (sample seller)" : ""}: ${seller.amount.display} instead of ${seller.publicQuote.display}.`);
      for (const item of seller.packages || []) {
        lines.push(...QuoteView.conditions(item).map((condition) => `${seller.name}, ${item.packageId}. ${condition}`));
      }
    }
    lines.push(`Total ${receipt.total.display} instead of ${receipt.publicTotal.display}.`);
    lines.push(receipt.discount.text);
    for (const id of receipt.terms.changed) {
      lines.push(`Changed: ${TermSheet.termText(receipt, id)}`);
    }
    if (receipt.terms.deadline && !receipt.terms.changed.includes("deadline")) {
      lines.push(`Deadline: ${receipt.terms.deadline.display}.`);
    }
    return lines;
  }

  /**
   * Build the term sheet for a receipt and its check.
   *
   * :param receipt: The receipt.
   * :param check: From check().
   * :return: The sheet.
   */
  static element(receipt, check) {
    const deal = receipt.outcome === "deal";
    const sheet = Dom.element("section", "", `sheet ${check.ok ? (deal ? "is-deal" : "is-no-deal") : "is-unverified"}`);
    sheet.setAttribute("aria-label", "The arbiter's signed result");
    sheet.append(Dom.element("p", check.ok ? (deal ? "Deal" : "No deal") : "Not verified", "seal"));
    if (!check.ok) {
      sheet.append(Dom.element("p", check.text, "warning"));
    }
    if (deal) {
      sheet.append(Dom.element("h2", `Total ${receipt.total.display}`, "sheet-total"));
      sheet.append(Dom.element("p", `instead of ${receipt.publicTotal.display} at the public prices`, "sheet-public"));
      for (const seller of receipt.sellers) {
        sheet.append(TermSheet.sellerBlock(seller));
      }
      sheet.append(Dom.element("p", receipt.discount.text, "sheet-price"));
      const terms = Dom.element("ul", "", "sheet-terms");
      for (const id of receipt.terms.changed) {
        terms.append(Dom.element("li", `Changed: ${TermSheet.termText(receipt, id)}`));
      }
      if (receipt.terms.deadline && !receipt.terms.changed.includes("deadline")) {
        terms.append(Dom.element("li", `Deadline: ${receipt.terms.deadline.display}.`));
      }
      terms.append(Dom.element("li", receipt.terms.changed.length ? "Every other term: as each seller's own terms say." : "No term changed: as each seller's own terms say."));
      sheet.append(terms);
    } else {
      sheet.append(Dom.element("h2", "No deal", "sheet-total"));
      sheet.append(Dom.element("p", "With the terms you allowed, no price fits both your budget and every seller's own terms. Nothing was agreed.", "sheet-price"));
      if (receipt.hints.length) {
        const hints = Dom.element("ul", "", "sheet-terms");
        for (const hint of receipt.hints) {
          hints.append(Dom.element("li", hint.text));
        }
        sheet.append(hints);
      }
    }
    if (check.ok) {
      sheet.append(Dom.element("p", check.text, "sheet-check"));
    }
    const meta = Dom.element("p", `Receipt ${receipt.id}, issued ${receipt.issuedAt}, rules version ${receipt.rulesVersion}. `, "sheet-meta");
    meta.append(Dom.link(receipt.rules, "The rules"));
    sheet.append(meta, Dom.element("p", receipt.note, "sheet-note"));
    return sheet;
  }

  /**
   * Show one seller's part of a deal.
   *
   * :param seller: One entry of the receipt's sellers.
   * :return: The seller's block.
   */
  static sellerBlock(seller) {
    const block = Dom.element("div", "", "sheet-seller");
    const name = Dom.element("h3", seller.name);
    if (seller.sample) {
      name.append(" ", Dom.element("span", "Sample", "badge"));
    }
    block.append(name);
    const lines = Dom.element("ul", "", "sheet-items");
    for (const item of seller.items || []) {
      lines.append(Dom.element("li", `${item.quantity} × ${item.label}: ${item.publicQuote.display} at the public price`));
    }
    for (const item of seller.packages || []) {
      const line = Dom.element("li", `${item.packageId} (${item.size}): ${item.publicQuote.display} at the public price, earliest finish ${item.earliestFinish.display}`);
      line.append(...QuoteView.conditions(item).map((condition) => Dom.element("p", condition, "sheet-condition")));
      lines.append(line);
    }
    block.append(lines);
    block.append(Dom.element("p", `${seller.amount.display} instead of ${seller.publicQuote.display}`, "sheet-amount"));
    return block;
  }
}
