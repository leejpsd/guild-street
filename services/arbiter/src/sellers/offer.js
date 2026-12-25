// A seller's offer as a seller for the core (planning/arbiter-service-design.md, sections
// 2.1 and 2.2): offer.json (items with public prices, the terms that apply, optional ready
// dates) and sealed-terms.json (the lowest price per item and a discount per term, sealed
// to this arbiter's key), both read from the seller's own folder every time.
//
// - An item's public price is its price times the quantity asked for.
// - An item with readyInDays is ready that many calendar days after the seller's today
//   (in its own time zone); with a deadline, every such item must be ready by it. An item
//   without readyInDays is not dated.
// - The lowest price is the sum of each item's floor times its quantity. An item with no
//   floor has none below its public price, and a floor above the public price counts as
//   the public price, which is open to anyone.
// - Concessions are keyed by term id already (terms.js), and only for terms the offer
//   lists (offer-data.js checks that).
// - With no sealed terms, or terms sealed to another arbiter, nothing comes off a seller's
//   public prices.
import { ArbiterError, readSealedFile } from "../core.js";
import { checkOffer, checkOfferTerms } from "../offer-data.js";
import { MemberRules } from "../rules.js";
import { openTerms, SealedTermsError } from "../sealed-terms.js";

/**
 * Check an offer read from a seller's folder.
 *
 * :param offer: The parsed offer.json.
 * :param url: Its address, for the message.
 * :raises ArbiterError: 422 seller-data-invalid with the first problem (a field, never a
 *   value).
 */
export function requireOffer(offer, url) {
  const problems = checkOffer(offer);
  if (problems.length) {
    throw new ArbiterError(422, "seller-data-invalid", `${url} is not a usable offer: ${problems[0]}`);
  }
}

/**
 * Open a seller's sealed terms for their offer.
 *
 * :param envelope: The parsed sealed-terms.json.
 * :param offer: The offer, checked.
 * :param deps: The dependencies, with keys.
 * :return: {terms, sealed}: the opened terms and "used", or null and "other-arbiter".
 * :raises SealedTermsError: For any other refusal to open ("format", "wrong-handle",
 *   "stale", "cannot-open").
 * :raises ArbiterError: 422 sealed-terms-refused when they open but are not valid terms
 *   for this offer.
 */
export async function openOfferTerms(envelope, offer, deps) {
  let terms;
  try {
    terms = await openTerms(envelope, {publicData: offer, handle: offer.id, file: "offer.json", sealing: deps.keys.sealing, subtle: deps.subtle});
  } catch (error) {
    if (error instanceof SealedTermsError && error.code === "other-key") {
      return {terms: null, sealed: "other-arbiter"};
    }
    throw error;
  }
  if (checkOfferTerms(terms, offer).length) {
    throw new ArbiterError(422, "sealed-terms-refused", "The sealed terms open, but they are not valid terms for this offer.");
  }
  return {terms: terms, sealed: "used"};
}

/**
 * Read a seller's sealed terms next to their offer, and open them.
 *
 * :param entry: {site, items}: the seller's normalised address and the items asked for.
 * :param deps: The dependencies.
 * :param offer: The offer already read at this address (offer.json), checked with
 *   requireOffer().
 * :return: {kind: "offer", site, items, data, terms, sealed}. terms is null when the
 *   seller published none ("none") or sealed them to another arbiter ("other-arbiter").
 * :raises ArbiterError: 422 sealed-terms-refused, or a read error.
 */
export async function loadOffer(entry, deps, offer) {
  const sealedUrl = new URL("sealed-terms.json", entry.site).href;
  const envelope = await readSealedFile(sealedUrl, {url: new URL("offer.json", entry.site).href, data: offer}, deps, {unreachable: "seller-unreachable"});
  const seller = {kind: "offer", site: entry.site, items: entry.items, data: offer, terms: null, sealed: "none"};
  if (envelope === null) {
    return seller;
  }
  try {
    Object.assign(seller, await openOfferTerms(envelope, offer, deps));
  } catch (error) {
    if (error instanceof SealedTermsError) {
      throw new ArbiterError(422, "sealed-terms-refused", `The sealed terms at ${sealedUrl} are refused: ${error.message}`);
    }
    if (error instanceof ArbiterError) {
      throw new ArbiterError(error.status, error.code, `The sealed terms at ${sealedUrl} open, but they are not valid terms for this offer.`);
    }
    throw error;
  }
  return seller;
}

/**
 * Find an offer's item by id.
 *
 * :param offer: The offer.
 * :param id: The item id.
 * :return: The item, or null.
 */
export function offerItem(offer, id) {
  return offer.items.find((item) => item.id === id) || null;
}

/**
 * Price the items asked for: each line's unit price, quantity, public price, lowest
 * price and ready date.
 *
 * :param offer: The offer.
 * :param terms: The opened terms, or null.
 * :param items: The items asked for, each {id, quantity}, every id in the offer.
 * :param nowMs: The time.
 * :return: [{item, quantity, unitCents, cents, floorCents, readyBy}]. readyBy is a date or
 *   null.
 */
export function offerLines(offer, terms, items, nowMs) {
  const today = MemberRules.today(offer.timezone, nowMs);
  return items.map((asked) => {
    const item = offerItem(offer, asked.id);
    const unitCents = Math.round(item.price * 100);
    const floor = terms !== null && terms.floor && terms.floor[item.id] !== undefined ? Math.round(terms.floor[item.id] * 100) : unitCents;
    return {
      item: item,
      quantity: asked.quantity,
      unitCents: unitCents,
      cents: unitCents * asked.quantity,
      floorCents: Math.min(floor, unitCents) * asked.quantity,
      readyBy: item.readyInDays === undefined ? null : MemberRules.addDays(today, item.readyInDays),
    };
  });
}

/**
 * Make a loaded offer a seller for the core (core.js).
 *
 * :param seller: The loaded offer, {data, terms, items}.
 * :param nowMs: The time.
 * :return: The seller. Its quote's parts are offerLines().
 */
export function offerSeller(seller, nowMs) {
  const lines = offerLines(seller.data, seller.terms, seller.items, nowMs);
  const publicCents = lines.reduce((sum, line) => sum + line.cents, 0);
  const base = lines.reduce((sum, line) => sum + line.floorCents, 0);
  const dated = lines.map((line) => line.readyBy).filter((date) => date !== null).sort();
  const finish = dated.length ? dated[dated.length - 1] : null;
  return {
    id: seller.data.id,
    terms: seller.data.terms,
    concessions: seller.terms === null ? null : structuredClone(seller.terms.concessions || {}),
    quote(deadline) {
      if (deadline !== null && finish !== null && finish > deadline) {
        return {ok: false, parts: lines};
      }
      return {ok: true, parts: lines, publicCents: publicCents, base: seller.terms === null ? null : base, finish: finish};
    },
  };
}
