// What the sellers publish, as the arbiter quoted it (POST /quote): each seller's name,
// whether it is a sample, its address, its items with public prices, its subtotal, the public
// total and the deadline. Every amount is the arbiter's own display text; nothing here
// works out a price. Public facts only.
import { Dom } from "./dom.js";

/**
 * Shows a quote.
 */
export class QuoteView {
  /**
   * Build the panel for a quote.
   *
   * :param quote: The arbiter's answer to POST /quote.
   * :param headingId: The id for the panel's heading.
   * :return: The panel.
   */
  static element(quote, headingId) {
    const panel = Dom.element("section", "", "panel quote");
    panel.setAttribute("aria-labelledby", headingId);
    const heading = Dom.element("h2", "What the sellers publish");
    heading.id = headingId;
    panel.append(heading);
    for (const seller of quote.sellers) {
      panel.append(QuoteView.seller(seller));
    }
    for (const problem of quote.problems) {
      panel.append(Dom.element("p", problem.message, "problem"));
    }
    if (quote.publicTotal) {
      const total = Dom.element("p", "", "public-total");
      total.append(Dom.element("span", "Public total"), Dom.element("strong", quote.publicTotal.display));
      panel.append(total);
    }
    panel.append(Dom.element("p", quote.deadline ? `Deadline: ${quote.deadline.display}.` : "No deadline was asked.", "field-note"));
    return panel;
  }

  /**
   * Show one seller's part of a quote.
   *
   * :param seller: One entry of the quote's sellers.
   * :return: The seller's block.
   */
  static seller(seller) {
    const block = Dom.element("div", "", "seller");
    const host = QuoteView.host(seller.site);
    if (!seller.ok) {
      block.append(Dom.element("h3", host), Dom.element("p", seller.error.message, "problem"));
      return block;
    }
    const name = Dom.element("h3", seller.name);
    if (seller.sample) {
      name.append(" ", Dom.element("span", "Sample", "badge"));
    }
    const where = Dom.element("p", "", "host");
    where.append(Dom.link(seller.site, host));
    block.append(name, where);
    const table = Dom.element("table", "", "items");
    const head = Dom.element("thead");
    const headRow = Dom.element("tr");
    const body = Dom.element("tbody");
    if (seller.kind === "offer") {
      for (const title of ["Item", "Quantity", "Each", "Public price"]) {
        headRow.append(QuoteView.header(title));
      }
      for (const item of seller.items) {
        body.append(QuoteView.row([item.label, String(item.quantity), item.unitPrice.display, item.publicQuote.display]));
      }
    } else {
      for (const title of ["Work", "Size", "Earliest finish", "Public price"]) {
        headRow.append(QuoteView.header(title));
      }
      for (const item of seller.packages || []) {
        body.append(QuoteView.row([item.packageId, item.size, item.earliestFinish.display, item.publicQuote.display]));
        for (const condition of QuoteView.conditions(item)) {
          const row = QuoteView.row([condition]);
          row.className = "is-condition";
          row.children[0].setAttribute("colspan", "4");
          body.append(row);
        }
      }
    }
    head.append(headRow);
    table.append(head, body);
    block.append(table);
    if (seller.publicQuote) {
      block.append(Dom.element("p", `Public price: ${seller.publicQuote.display}`, "subtotal"));
    }
    return block;
  }

  /**
   * Write the member's own rules that go with a package, word for word and in quotation marks.
   *
   * :param item: A member's package from a quote or a receipt. It has conditions only when there
   *   are any.
   * :return: One sentence for each rule; empty for most packages.
   */
  static conditions(item) {
    return (item.conditions || []).map((rule) => `Condition: “${rule}”`);
  }

  /**
   * Make a column header.
   *
   * :param text: Its text.
   * :return: The th element.
   */
  static header(text) {
    const cell = Dom.element("th", text);
    cell.setAttribute("scope", "col");
    return cell;
  }

  /**
   * Make a table row.
   *
   * :param values: The cells' texts.
   * :return: The tr element.
   */
  static row(values) {
    const row = Dom.element("tr");
    for (const value of values) {
      row.append(Dom.element("td", value));
    }
    return row;
  }

  /**
   * Give a site's address for people to read: the host and, for a site in a folder, the folder.
   * The host alone would be another site's (name.github.io, not name.github.io/shop).
   *
   * :param site: The address.
   * :return: Such as "mina.guildstreet.site" or "name.github.io/shop"; the address itself when
   *   it is not a URL.
   */
  static host(site) {
    try {
      const url = new URL(site);
      return `${url.host}${url.pathname.replace(/\/$/, "")}`;
    } catch (error) {
      return String(site);
    }
  }
}
