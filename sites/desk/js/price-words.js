// What a term sheet says about its price, in plain words (design/quest-board/p11-letters). Tally
// House gets two private numbers, the visitor's cap and what the members' own sealed terms come to,
// and sets the price between them. This module says so for each way the price can be set, and says
// nothing where it would not be true. The sheet's own signed sentence stays whole under "How it was
// checked" (js/settle-step.js).
//
// - Every amount is the signed receipt's own, or the cap of the request this page sent. The only
//   thing worked out here is the difference between two of them.
// - "Halfway" never stands alone. The price is not the exact middle: it is the discount off the
//   public quotes, in steps of 2.5%, nearest to it (services/arbiter/src/core.js splitPrice()).
// - The team's lowest price is hidden only when every member's sealed terms were used. A member
//   without them accepts nothing below the public quote (sealedTerms in the receipt).
// - The team did not see the cap, except on a sheet whose total is the cap.
//
// PRIVATE: it is given the cap, so only the settle step uses it (js/settle-step.js).
import { Figures } from "./figures.js";

/**
 * The words round a sheet's price.
 */
export class PriceWords {
  /**
   * Who the price is settled with: the team, or for one member that member's first name.
   *
   * :param receipt: The signed receipt.
   * :return: {one, whose, who, quotes}: whether it is one member, such as "Mina's" or "the team's",
   *   "Mina" or "The team" as a sentence starts, and "public quote" or "public quotes".
   */
  static party(receipt) {
    const members = receipt.members || [];
    if (members.length === 1) {
      const first = String(members[0].name).trim().split(/\s+/)[0];
      return {one: true, whose: `${first}'s`, who: first, quotes: "public quote"};
    }
    return {one: false, whose: "the team's", who: "The team", quotes: "public quotes"};
  }

  /**
   * The words for one sheet.
   *
   * :param receipt: The signed receipt, a deal or no deal.
   * :param body: The request this page sent, for its cap.
   * :return: {kind, lede, says, theirs, yours, price, strung, agreed, range}:
   *   kind: how the price was set: "between" your cap and their lowest price, "above" (the cap is
   *     above the public quotes, so between those and their lowest price), "none" (halfway is
   *     nothing off), "open" (someone accepts nothing below the public quote), "shared" (the total
   *     is the cap), "apart" (no deal: no price fits both), or "plain" (none of these can be said);
   *   lede: the first line under the title;
   *   says: the line over the letters, or "";
   *   theirs, yours: the two letters, or null: {sum, what, who, letter}; a sum of null is hidden,
   *     one of "" is a letter whose note was taken out, and letter is false for an open sheet;
   *   price: the price on its slip, or null: {sum, rule};
   *   strung: whether a string joins the letters;
   *   agreed: the head of the agreed column;
   *   range: what the price tells of the lowest price, or "".
   */
  static of(receipt, body) {
    const cap = body && body.mandate && body.mandate.budgetCap && Number.isInteger(body.mandate.budgetCap.amount) ? body.mandate.budgetCap : null;
    const party = PriceWords.party(receipt);
    const members = receipt.members || [];
    const sealed = members.length > 0 && members.every((member) => member.sealedTerms === "used");
    const words = {kind: "plain", lede: "", says: "", theirs: null, yours: null, price: null, strung: false, agreed: "Agreed", range: ""};
    const theirs = {
      sum: null,
      what: party.one ? `${party.whose} lowest price` : "The team's lowest price",
      who: "you never saw it",
      letter: true,
    };
    const unseen = party.one ? `${party.who} never saw it` : "the team never saw it";
    if (receipt.outcome !== "deal") {
      return PriceWords.noDeal(words, receipt, {cap, party, sealed, theirs, unseen});
    }
    const quotes = receipt.publicTotal || receipt.total;
    const total = receipt.total;
    const pay = `You pay ${total.display}`;
    const most = cap && cap.currency === total.currency ? cap.amount * 100 : null;
    const capText = most === null ? "" : Figures.money(most, cap.currency);
    // what the other side got, after what you got: true of every settled price (core.js splitPrice()
    // never goes under a member's own lowest)
    const both = (yours) => party.one
      ? `${pay}, ${yours} and no less than ${party.whose} lowest price.`
      : `${pay}, ${yours}. The team gets no less than its lowest price.`;
    words.lede = `${pay}.`;
    words.price = {sum: total.display, rule: ""};
    const pct = receipt.discount && Number.isFinite(receipt.discount.pct) ? receipt.discount.pct : null;
    const step = receipt.discount && Number.isFinite(receipt.discount.stepPct) ? receipt.discount.stepPct : null;
    if (most === null || step === null) {
      return words;
    }
    const range = `The price tells you a range for ${party.whose} lowest price, never the number itself.`;
    if (receipt.basis === "halfway" && pct > 0 && sealed && total.cents <= most) {
      const above = most > quotes.cents;
      const less = above ? quotes.cents - total.cents : most - total.cents;
      Object.assign(words, {
        kind: above ? "above" : "between",
        lede: above
          ? both(`which is ${Figures.money(less, total.currency)} under the ${party.quotes}`)
          : both(less > 0 ? `which is ${Figures.money(less, total.currency)} under your cap` : "your whole cap"),
        says: above
          ? `Your cap covers the ${party.quotes}. Tally House set the price between ${party.one ? "it" : "them"} and ${party.whose} lowest price.`
          : "Only Tally House read both letters. It set the price between them.",
        theirs: theirs,
        yours: above
          ? {sum: quotes.display, what: party.one ? "Public quote" : "Public quotes", who: `your cap is higher, and ${unseen}`, letter: false}
          : {sum: capText, what: "Your cap", who: unseen, letter: true},
        price: {sum: total.display, rule: `Halfway, to the nearest ${step}% step, is ${pct}% off the ${party.quotes}.`},
        strung: true,
        agreed: `Agreed, ${pct}%\u00a0off`,
        range: range,
      });
      return words;
    }
    if (receipt.basis === "budget-shared" && sealed && total.cents === most && total.cents < quotes.cents) {
      return Object.assign(words, {
        kind: "shared",
        lede: both("your whole cap"),
        says: `No ${step}% step off the ${party.quotes} fell between the two letters, so your cap is the price.`,
        theirs: theirs,
        yours: {sum: "", what: "Your cap", who: "this sheet shows it", letter: true},
        price: {sum: total.display, rule: party.one ? "Your whole cap." : "Your cap, split in proportion to the public quotes."},
        range: range,
      });
    }
    if (receipt.basis === "public-quotes" && total.cents === quotes.cents) {
      words.lede = `${pay}, the ${party.quotes} with nothing off. ${party.who} never saw your cap.`;
      if (sealed) {
        return Object.assign(words, {
          kind: "none",
          price: {sum: total.display, rule: `Halfway from the ${party.quotes} to ${party.whose} lowest price, to the nearest ${step}% step, is nothing off.`},
          range: range,
        });
      }
      // who accepts nothing below the public quote, in the arbiter's own words
      const open = /^At the public quotes: (.+? accepts? nothing below (?:the|their) public quotes?), /.exec(String(receipt.discount.text || ""));
      return Object.assign(words, {
        kind: "open",
        price: {sum: total.display, rule: open ? `${open[1]}, so nothing came off.` : ""},
      });
    }
    return words;
  }

  /**
   * The words when there is no deal. The arbiter names no reason: only a larger budget's being one of
   * the changes that might help says that the price was in the way, and not the dates.
   */
  static noDeal(words, receipt, {cap, party, sealed, theirs, unseen}) {
    const price = (receipt.hints || []).some((hint) => hint.id === "larger-budget");
    if (!price) {
      return Object.assign(words, {lede: "Not on these terms."});
    }
    words.lede = "Tally House found no price that fits both limits.";
    if (!sealed || cap === null) {
      return words;
    }
    return Object.assign(words, {
      kind: "apart",
      theirs: theirs,
      yours: {sum: Figures.money(cap.amount * 100, cap.currency), what: "Your cap", who: unseen, letter: true},
      range: `This answer tells you that ${party.whose} lowest price on these terms is above your cap, never by how much.`,
    });
  }
}
