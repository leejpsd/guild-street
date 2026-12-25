// What a term sheet says about its price, in plain words (design/quest-board/p11-letters, p13-polish). Tally
// House gets two private numbers, the visitor's cap and what the members' own sealed terms come to,
// and sets the price between them. This module says so for each way the price can be set, and says
// nothing where it would not be true. The sheet's own signed sentence stays whole under "How it was
// checked" (js/settle-step.js).
//
// - Every amount is the signed receipt's own, or the cap of the request this page sent. The only
//   thing worked out here is the difference between two of them.
// - "Halfway" is never exact. The price is the discount off the public quotes, in steps of 2.5%,
//   that comes nearest to it (services/arbiter/src/core.js splitPrice(): the nearest step always lies
//   between the two limits). So the slip says "about halfway", and that discounts come in steps.
// - The slip says what the price means before what it is worked out from: a discount read first makes
//   it a coupon, and it is a price between two limits that only Tally House read (12/26). So under the
//   sum stands where the price lies, and under that, smaller, the discount and its steps. A price that
//   is the cap itself is not said to lie between the two: its slip says "Your whole cap."
// - The team's lowest price is hidden only when every member's sealed terms were used. A member's site
//   with none that Tally House can open (sealedTerms in the receipt) is said as that fact, never as
//   what the person would or would not take.
// - The team never saw the cap, except where the price is the cap itself: then this sheet shows that
//   number, so the letter says so, whether a step landed on the cap or none fitted. It is not said that
//   anyone has seen the sheet: the site sends it to no member.
//
// PRIVATE: it is given the cap, so only the settle step uses it (js/settle-step.js).
import { Figures } from "./figures.js";
import { MemberRules } from "./member-rules.js";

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
      const first = MemberRules.shortName({name: String(members[0].name)});
      return {one: true, whose: `${first}'s`, who: first, quotes: "public quote"};
    }
    return {one: false, whose: "the team's", who: "The team", quotes: "public quotes"};
  }

  /**
   * The words for one sheet.
   *
   * :param receipt: The signed receipt, a deal or no deal.
   * :param body: The request this page sent, for its cap.
   * :return: {kind, lede, says, theirs, yours, price, agreed, range}:
   *   kind: how the price was set: "between" your cap and their lowest price, "above" (the cap is
   *     above the public quotes, so between those and their lowest price), "none" (halfway is
   *     nothing off), "open" (someone's site has no terms sealed for Tally House), "shared" (no step
   *     fitted: the total is the cap), "apart" (no deal: no price fits both), or "plain" (none of
   *     these can be said);
   *   lede: the first line under the title;
   *   says: the line over the letters, or "";
   *   theirs, yours: the two letters, or null: {sum, what, who, letter}; a sum of null is sealed,
   *     and letter is false for an open sheet;
   *   price: the price on its slip, or null: {sum, means, detail}: where it lies between the limits,
   *     and what it is of the public quotes and why, each "" when there is nothing to say;
   *   agreed: the head of the agreed column;
   *   range: what the price tells of the lowest price, or "".
   */
  static of(receipt, body) {
    const cap = body && body.mandate && body.mandate.budgetCap && Number.isInteger(body.mandate.budgetCap.amount) ? body.mandate.budgetCap : null;
    const party = PriceWords.party(receipt);
    const members = receipt.members || [];
    const sealed = members.length > 0 && members.every((member) => member.sealedTerms === "used");
    const words = {kind: "plain", lede: "", says: "", theirs: null, yours: null, price: null, agreed: "Agreed", range: ""};
    const theirs = {
      sum: null,
      what: party.one ? `${party.whose} lowest price` : "The team's lowest price",
      who: "you never saw it",
      letter: true,
    };
    const unseen = party.one ? `${party.who} never saw it` : "the team never saw it";
    // a price that is the cap to the cent: the number is on the sheet
    const seen = "now the price, so it is on this sheet";
    if (receipt.outcome !== "deal") {
      return PriceWords.noDeal(words, receipt, {cap, party, members, sealed, theirs, unseen});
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
    words.price = {sum: total.display, means: "", detail: ""};
    const pct = receipt.discount && Number.isFinite(receipt.discount.pct) ? receipt.discount.pct : null;
    const step = receipt.discount && Number.isFinite(receipt.discount.stepPct) ? receipt.discount.stepPct : null;
    if (most === null || step === null) {
      return words;
    }
    const steps = `Discounts come in ${step}% steps`;
    const range = `The price tells you a range for ${party.whose} lowest price, never the number itself.`;
    if (receipt.basis === "halfway" && pct > 0 && sealed && total.cents <= most) {
      const above = most > quotes.cents;
      const less = above ? quotes.cents - total.cents : most - total.cents;
      const read = "Only Tally House read both letters.";
      let says = `${read} It set the price.`;
      let means = "About halfway between two private limits.";
      if (above) {
        says = `Your cap covers the ${party.quotes}, so Tally House started from ${party.one ? "it" : "them"}.`;
        means = `About halfway to ${party.whose} lowest price.`;
      } else if (less === 0) {
        says = `${read} Halfway between them, rounded to a discount step, comes to your cap.`;
        means = "Your whole cap.";
      }
      let yours = {sum: capText, what: "Your cap", who: unseen, letter: true};
      if (above) {
        yours = {sum: quotes.display, what: party.one ? "Public quote" : "Public quotes", who: `your cap is higher, and ${unseen}`, letter: false};
      } else if (less === 0) {
        Object.assign(yours, {who: seen, tells: true});
      }
      return Object.assign(words, {
        kind: above ? "above" : "between",
        lede: above
          ? both(`which is ${Figures.money(less, total.currency)} under the ${party.quotes}`)
          : both(less > 0 ? `which is ${Figures.money(less, total.currency)} under your cap` : "your whole cap"),
        says: says,
        theirs: theirs,
        yours: yours,
        price: {sum: total.display, means: means, detail: `${pct}% off the ${party.quotes}. ${steps}.`},
        agreed: `Agreed, ${pct}%\u00a0off`,
        range: range,
      });
    }
    if (receipt.basis === "budget-shared" && sealed && total.cents === most && total.cents < quotes.cents) {
      return Object.assign(words, {
        kind: "shared",
        lede: both("your whole cap"),
        says: `Only Tally House read both letters. No ${step}% discount step fell between them, so the price is your cap.`,
        theirs: theirs,
        yours: {sum: capText, what: "Your cap", who: seen, letter: true, tells: true},
        price: {sum: total.display, means: "Your whole cap.", detail: party.one ? "" : "Every member takes the same share off."},
        range: range,
      });
    }
    if (receipt.basis === "public-quotes" && total.cents === quotes.cents) {
      words.lede = `${pay}, the ${party.quotes} with nothing off. ${party.who} never saw your cap.`;
      if (sealed) {
        return Object.assign(words, {
          kind: "none",
          price: {sum: total.display, means: `Nothing off the ${party.quotes}.`, detail: `${steps}; halfway to ${party.whose} lowest price was too small for one.`},
          range: range,
        });
      }
      const unsealed = PriceWords.unsealed(members);
      return Object.assign(words, {
        kind: "open",
        price: {sum: total.display, means: "", detail: unsealed && `${unsealed}, so the ${party.quotes} ${party.one ? "is" : "are"} the price.`},
      });
    }
    return words;
  }

  /**
   * Whose sites have no terms that Tally House can open: none published, or sealed to another arbiter.
   * It is a fact of the site, which the receipt states of each member (sealedTerms).
   *
   * :param members: The receipt's members.
   * :return: Such as "Eddy Lee's site has no terms sealed for Tally House", or "" when the receipt
   *   says it of nobody.
   */
  static unsealed(members) {
    const names = members.filter((member) => ["none", "other-arbiter"].includes(member.sealedTerms)).map((member) => `${member.name}'s`);
    if (names.length < 2) {
      return names.length ? `${names[0]} site has no terms sealed for Tally House` : "";
    }
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)} sites have no terms sealed for Tally House`;
  }

  /**
   * The words when there is no deal. The arbiter names no reason: only a larger budget's being one of
   * the changes that might help says that the price was in the way, and not the dates.
   */
  static noDeal(words, receipt, {cap, party, members, sealed, theirs, unseen}) {
    const price = (receipt.hints || []).some((hint) => hint.id === "larger-budget");
    if (!price) {
      return Object.assign(words, {lede: "Not on these terms."});
    }
    words.lede = "Tally House found no price that fits both limits.";
    const unsealed = PriceWords.unsealed(members);
    if (unsealed) {
      // no discount then, for anyone on the team, so what was in the way is public: the quotes
      words.lede = `The ${party.quotes} ${party.one ? "is" : "come to"} more than your cap. ${unsealed}, so nothing can come off.`;
    }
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
