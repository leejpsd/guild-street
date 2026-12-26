// POST /deal, POST /quote and POST /check-seller: the arbiter for any seller
// (planning/arbiter-service-design.md, sections 2 and 5). Rules version 4, receipt
// guild-arbiter-receipt/4.
//
// A buyer names one to four sellers by the folders that hold their files, the items asked
// of each, an optional deadline and nonce, and a private mandate (the budget cap and what
// the buyer could give, from the terms in terms.js). For each seller the arbiter reads
// offer.json, or member.json when the folder has none (a Guild Street member is one kind
// of seller), and sealed-terms.json, every time; it keeps neither. All sellers settle
// together, all or nothing, with one discount off every public price (core.js).
//
// The search, the price, the hints, the attempt key and the limits are the core's, shared
// with POST /settle (settle.js): a deal of Guild members with no follows gives the same
// amounts, terms, dates, basis and discount as POST /settle, and the attempt key is the
// same, so moving a question between the two endpoints buys no extra one.
//
// deal(), quoteSellers() and checkSeller() are pure apart from deps, as settle() is.
import {
  ArbiterError,
  attemptKey,
  attemptSecretOf,
  bad,
  checkDeadline,
  errorAnswer,
  findDeal,
  findHints,
  guardedSeller,
  isLabel,
  isObject,
  keyedFingerprint,
  millis,
  money,
  normaliseSite,
  parseCap,
  parseNonce,
  questionsIn,
  sellerCountKeys,
  readJsonFile,
  readSealedFile,
  termsThatApply,
  sampleOnly,
  takeAttempts,
} from "./core.js";
import { checkOffer, OFFER_LIMITS } from "./offer-data.js";
import { checkPrivateTerms } from "./private-terms.js";
import { checkPublicData } from "./public-data.js";
import { receiptId, signReceipt } from "./receipt.js";
import { MemberRules } from "./rules.js";
import { checkEnvelope, openTerms, publicDigest, SealedTermsError } from "./sealed-terms.js";
import {
  checkPublicQuotes,
  kindLabel,
  loadMember,
  memberPackages,
  memberSeller,
  paymentNote,
  planError,
  planMembers,
  withSteps,
} from "./sellers/member.js";
import { loadOffer, offerItem, offerLines, offerSeller, openOfferTerms, requireOffer } from "./sellers/offer.js";
import { MAX_EXTRA_DAYS, MEMBER_TERMS, TERM_IDS } from "./terms.js";
import { DEAL_RECEIPT_FORMAT } from "./verify.js";
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_HOURS,
  DEAL_RECEIPT_NOTE,
  DISCOUNT_STEP_BP,
  DISCOUNT_STEP_PCT,
  LOOKUP_LIMIT,
  MAX_DEAL_ITEMS,
  MAX_LABEL,
  MAX_SELLER_ITEMS,
  MAX_SELLERS,
  MAX_SITE,
  RULES_VERSION_DEAL,
} from "./policy.js";

/**
 * The request format POST /deal and POST /quote read.
 */
export const DEAL_FORMAT = "guild-arbiter-deal/1";

/**
 * Check one seller's site address.
 *
 * :param site: The address as given.
 * :return: The normalised address.
 * :raises ArbiterError: 400 when it is not an http or https address of at most MAX_SITE
 *   characters.
 */
function parseSite(site) {
  if (typeof site !== "string" || site.length > MAX_SITE) {
    throw bad(`Each seller needs "site": the address of the folder that holds its files, at most ${MAX_SITE} characters.`);
  }
  return normaliseSite(site, "seller");
}

/**
 * Check the items asked of one seller. What each item needs depends on the kind of seller,
 * which is known only once its files are read, so here each item is checked for shape.
 *
 * :param list: The seller's items.
 * :param site: The seller's address, for the messages.
 * :return: [{id, quantity, size, label}]; quantity, size and label are null when not given.
 * :raises ArbiterError: 400 for anything malformed.
 */
function parseItems(list, site) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_SELLER_ITEMS) {
    throw bad(`Each seller needs "items": 1 to ${MAX_SELLER_ITEMS} items.`);
  }
  const items = [];
  for (const item of list) {
    if (!isObject(item) || typeof item.id !== "string" || !/^[a-z][a-z0-9-]{0,39}$/.test(item.id)) {
      throw bad("Each item needs an \"id\": 1 to 40 lowercase letters, digits and \"-\", starting with a letter.");
    }
    if (items.some((other) => other.id === item.id)) {
      throw bad(`The items for ${site} list "${item.id}" twice.`);
    }
    const quantity = item.quantity === undefined || item.quantity === null ? null : item.quantity;
    if (quantity !== null && (!Number.isInteger(quantity) || quantity < 1 || quantity > OFFER_LIMITS.maxQuantity)) {
      throw bad(`The quantity of "${item.id}" must be a whole number from 1 to ${OFFER_LIMITS.maxQuantity}.`);
    }
    const size = item.size === undefined || item.size === null ? null : item.size;
    if (size !== null && !MemberRules.SIZES.includes(size)) {
      throw bad(`The size of "${item.id}" must be ${MemberRules.listText(MemberRules.SIZES).replace(/ and /, " or ")}.`);
    }
    const label = item.label === undefined || item.label === null ? null : item.label;
    if (label !== null && !isLabel(label)) {
      throw bad(`The label of "${item.id}" must be 1 to ${MAX_LABEL} characters on one line, with no digit and no currency sign.`);
    }
    items.push({id: item.id, quantity: quantity, size: size, label: label});
  }
  return items;
}

/**
 * Check what the buyer could give: keyed by term id, each optional.
 *
 * :param value: mandate.canGive.
 * :return: {extraDays, upfrontUpToPct, revisions, portfolio, nonRefundable}, the core's
 *   allowances.
 * :raises ArbiterError: 400 when it is malformed. The message never repeats a value.
 */
function parseCanGive(value) {
  const give = value === undefined || value === null ? {} : value;
  if (!isObject(give)) {
    throw bad("\"canGive\" must be an object.");
  }
  for (const key of Object.keys(give)) {
    if (!TERM_IDS.includes(key)) {
      throw bad(`"canGive" takes only ${MemberRules.listText(TERM_IDS)}, each optional: deadline {extraDays}, upfront {upToPct}, and true or false for the others.`);
    }
  }
  const deadline = give.deadline === undefined ? {} : give.deadline;
  const extraDays = isObject(deadline) && deadline.extraDays !== undefined ? deadline.extraDays : 0;
  if (!isObject(deadline) || !Number.isInteger(extraDays) || extraDays < 0 || extraDays > MAX_EXTRA_DAYS) {
    throw bad(`"canGive.deadline" must be {extraDays}, a whole number from 0 to ${MAX_EXTRA_DAYS}.`);
  }
  const upfront = give.upfront === undefined ? {} : give.upfront;
  const upToPct = isObject(upfront) && upfront.upToPct !== undefined ? upfront.upToPct : 0;
  if (!isObject(upfront) || !Number.isInteger(upToPct) || upToPct < 0 || upToPct > 100) {
    throw bad("\"canGive.upfront\" must be {upToPct}, a whole number from 0 to 100.");
  }
  const flags = {};
  for (const id of ["revisions", "portfolio", "nonRefundable"]) {
    flags[id] = give[id] === undefined ? false : give[id];
    if (typeof flags[id] !== "boolean") {
      throw bad(`"canGive.${id}" must be true or false.`);
    }
  }
  return {extraDays: extraDays, upfrontUpToPct: upToPct, revisions: flags.revisions, portfolio: flags.portfolio, nonRefundable: flags.nonRefundable};
}

/**
 * Check a deal request (or the public part of one, for a quote) and keep only the fields
 * the arbiter uses. Other fields, such as a price, hours or dates the caller worked out,
 * are dropped unread.
 *
 * :param input: The parsed request body.
 * :param nowMs: The time.
 * :param withMandate: True to read the mandate (POST /deal); false to ignore it (POST
 *   /quote never reads a budget).
 * :return: {sellers: [{site, items}], deadline, nonce, cap, give}. deadline and nonce are
 *   null when not given; cap and give are null without the mandate.
 * :raises ArbiterError: 400 for anything malformed.
 */
export function parseDeal(input, nowMs, withMandate = true) {
  if (!isObject(input)) {
    throw bad("The request must be a JSON object with sellers, an optional deadline and nonce, and the mandate.");
  }
  if (input.format !== undefined && input.format !== DEAL_FORMAT) {
    throw bad(`"format" must be "${DEAL_FORMAT}" when given.`);
  }
  if (!Array.isArray(input.sellers) || input.sellers.length < 1 || input.sellers.length > MAX_SELLERS) {
    throw bad(`"sellers" must list 1 to ${MAX_SELLERS} sellers.`);
  }
  const sellers = [];
  for (const entry of input.sellers) {
    if (!isObject(entry)) {
      throw bad("Each seller must be {site, items}.");
    }
    const site = parseSite(entry.site);
    if (sellers.some((other) => other.site === site)) {
      throw bad(`"sellers" lists ${site} twice.`);
    }
    sellers.push({site: site, items: parseItems(entry.items, site)});
  }
  if (sellers.reduce((sum, entry) => sum + entry.items.length, 0) > MAX_DEAL_ITEMS) {
    throw bad(`A deal asks for at most ${MAX_DEAL_ITEMS} items in all.`);
  }
  const deadline = input.deadline === undefined || input.deadline === null ? null : input.deadline;
  if (deadline !== null) {
    checkDeadline(deadline, nowMs);
  }
  const nonce = parseNonce(input.nonce);
  const request = {sellers: sellers, deadline: deadline, nonce: nonce, cap: null, give: null};
  if (withMandate) {
    request.cap = parseCap(input.mandate);
    request.give = parseCanGive(input.mandate.canGive);
  }
  return request;
}

/**
 * Read a seller's public file: offer.json, or member.json when the folder has none.
 *
 * :param site: The seller's normalised address.
 * :param deps: The dependencies.
 * :return: {kind: "offer" | "guild-member", url, data}.
 * :raises ArbiterError: 502 seller-unreachable (no member.json either, or a read failed),
 *   422 address-refused, 503 host-busy.
 */
async function readPublic(site, deps) {
  const read = {unreachable: "seller-unreachable"};
  const offerUrl = new URL("offer.json", site).href;
  const offer = await readJsonFile(offerUrl, deps, Object.assign({missingOk: true}, read));
  if (offer !== null) {
    return {kind: "offer", url: offerUrl, data: offer};
  }
  const memberUrl = new URL("member.json", site).href;
  return {kind: "guild-member", url: memberUrl, data: await readJsonFile(memberUrl, deps, read)};
}

/**
 * Check a seller's public file.
 *
 * :param file: From readPublic().
 * :raises ArbiterError: 422 seller-data-invalid with the first problem.
 */
function requirePublic(file) {
  if (file.kind === "offer") {
    requireOffer(file.data, file.url);
    return;
  }
  const problems = checkPublicData(file.data);
  if (problems.length) {
    throw new ArbiterError(422, "seller-data-invalid", `${file.url} is not usable member data: ${problems[0]}`);
  }
}

/**
 * Return a seller's name as texts give it: an offer's name, or a member's short name.
 *
 * :param seller: A loaded seller.
 * :return: The name.
 */
function nameOf(seller) {
  return seller.kind === "offer" ? seller.data.name : MemberRules.shortName(seller.data);
}

/**
 * Return a seller's id: an offer's id, or a member's handle.
 *
 * :param seller: A loaded seller.
 * :return: The id.
 */
function idOf(seller) {
  return seller.kind === "offer" ? seller.data.id : seller.data.handle;
}

/**
 * Return a seller's currency.
 *
 * :param seller: A loaded seller.
 * :return: The ISO 4217 code.
 */
function currencyOf(seller) {
  return seller.kind === "offer" ? seller.data.currency : seller.data.rate.currency;
}

/**
 * Check the items asked of an offer and resolve their quantities.
 *
 * :param seller: A seller whose public file is an offer: {data, items}.
 * :param nowMs: The time.
 * :return: The items, each with its quantity (1 when not given).
 * :raises ArbiterError: 422 offer-expired after validUntil, 422 seller-refuses for an item
 *   the offer does not have, a quantity over its maxQuantity, or a size.
 */
function checkOfferRequest(seller, nowMs) {
  const offer = seller.data;
  const name = offer.name;
  if (offer.validUntil !== undefined && MemberRules.today(offer.timezone, nowMs) > offer.validUntil) {
    throw new ArbiterError(422, "offer-expired", `${name}'s offer was valid until ${MemberRules.formatDate(offer.validUntil)}. The arbiter does not settle it after that.`, {seller: offer.id});
  }
  return seller.items.map((asked) => {
    const item = offerItem(offer, asked.id);
    if (item === null) {
      throw new ArbiterError(422, "seller-refuses", `${name}'s offer has no item "${asked.id}". It has: ${offer.items.map((own) => own.id).join(", ")}.`, {seller: offer.id, itemId: asked.id});
    }
    if (asked.size !== null) {
      throw new ArbiterError(422, "seller-refuses", `${name} sells "${item.id}" by quantity, not by size: give it as {id, quantity}.`, {seller: offer.id, itemId: item.id});
    }
    const quantity = asked.quantity === null ? 1 : asked.quantity;
    const most = item.maxQuantity === undefined ? 1 : item.maxQuantity;
    if (quantity > most) {
      throw new ArbiterError(422, "seller-refuses", `${name} sells at most ${most} of "${item.label}" in one deal.`, {seller: offer.id, itemId: item.id});
    }
    return {id: item.id, quantity: quantity, size: null, label: null};
  });
}

/**
 * Check the packages asked of a Guild Street member, by shape.
 *
 * :param file: The member's public file.
 * :param items: The items asked.
 * :return: The member's packages: [{packageId, size, label}].
 * :raises ArbiterError: 422 seller-refuses for a quantity other than 1 or a missing size.
 */
function memberPackagesAsked(file, items) {
  const name = MemberRules.shortName(file.data);
  return items.map((item) => {
    if (item.quantity !== null && item.quantity !== 1) {
      throw new ArbiterError(422, "seller-refuses", `${name} is a Guild Street member, who takes each kind of work once: give "${item.id}" as {id, size, label}, with no quantity.`, {seller: file.data.handle, itemId: item.id});
    }
    if (item.size === null) {
      throw new ArbiterError(422, "seller-refuses", `${name} is a Guild Street member: give "${item.id}" a size, ${MemberRules.listText(MemberRules.SIZES).replace(/ and /, " or ")}.`, {seller: file.data.handle, itemId: item.id});
    }
    return {packageId: item.id, size: item.size, label: item.label};
  });
}

/**
 * Read every seller, check what is asked of each, and date the members.
 *
 * :param request: The parsed request.
 * :param deps: The dependencies.
 * :param nowMs: The time.
 * :return: {sellers, members, plan}: sellers in request order, each {kind, site, items,
 *   data, terms, sealed} (a member also has packages); members is the team the scheduler
 *   dated, [{member, packages}], with its plan.
 * :raises ArbiterError: For any refusal.
 */
async function loadDeal(request, deps, nowMs) {
  const sellers = await Promise.all(request.sellers.map(async (entry) => {
    const file = await readPublic(entry.site, deps);
    requirePublic(file);
    if (file.kind === "offer") {
      return loadOffer(entry, deps, file.data);
    }
    const packages = memberPackagesAsked(file, entry.items);
    const member = await loadMember({site: entry.site, packages: packages}, deps, {data: file.data, unreachable: "seller-unreachable", invalid: "seller-data-invalid"});
    return Object.assign(member, {kind: "guild-member", items: entry.items});
  }));
  const seen = new Set();
  const kinds = new Set();
  for (const seller of sellers) {
    const key = `${seller.kind}:${idOf(seller)}`;
    if (seen.has(key)) {
      throw bad(`"sellers" lists ${idOf(seller)} twice, at two addresses.`);
    }
    seen.add(key);
    if (currencyOf(seller) !== request.cap.currency) {
      throw new ArbiterError(422, "currency-mismatch", `${nameOf(seller)} prices in ${currencyOf(seller)}, and the budget is in ${request.cap.currency}. The arbiter does not convert currencies.`);
    }
    if (seller.kind === "offer") {
      seller.items = checkOfferRequest(seller, nowMs);
    } else {
      for (const item of seller.packages) {
        if (kinds.has(item.packageId)) {
          throw bad(`Two Guild Street members are asked for ${item.packageId}. A kind of work appears once in a deal.`);
        }
        kinds.add(item.packageId);
      }
    }
  }
  const memberList = sellers.filter((seller) => seller.kind === "guild-member");
  checkPublicQuotes(memberList, request.deadline, nowMs, {
    code: "seller-refuses",
    extra: (member, item) => ({seller: member.data.handle, itemId: item.packageId}),
  });
  const team = memberList.map((member) => ({member: member, packages: member.packages}));
  const plan = await planTeamOf(team, null, nowMs);
  if (!plan.ok) {
    throw planError(plan, team, () => null, "seller-refuses");
  }
  return {sellers: sellers, team: team, plan: plan};
}

/**
 * Date the members of a deal: their packages in request order, none following another
 * on the request.
 *
 * :param team: [{member, packages}].
 * :param without: A package kind left out, or null.
 * :param nowMs: The time.
 * :return: The plan; an empty team has an empty plan.
 */
async function planTeamOf(team, without, nowMs) {
  const packages = [];
  for (const entry of team) {
    for (const item of entry.packages) {
      if (item.packageId !== without) {
        packages.push({kind: item.packageId, size: item.size, label: item.label, follows: null});
      }
    }
  }
  if (!packages.length) {
    return {ok: true, order: [], steps: [], finish: null};
  }
  return planMembers(team, packages, [], nowMs);
}

/**
 * Make the core's sellers for a deal, in request order.
 *
 * :param sellers: The loaded sellers, each with the items or packages to price.
 * :param team: The members' team, [{member, packages}], in the same order as the members
 *   among the sellers.
 * :param plan: The members' plan.
 * :param nowMs: The time.
 * :return: The bundle.
 */
function bundleOf(sellers, team, plan, nowMs) {
  const dated = withSteps(team, plan);
  return sellers.map((seller) => {
    if (seller.kind === "offer") {
      return offerSeller(seller, nowMs);
    }
    return memberSeller(dated.find((entry) => entry.member === seller), nowMs);
  });
}

/**
 * Work out a deal's fingerprint for the attempt limits: a keyed hash of everything the
 * answer depends on (core.js, keyedFingerprint): the request as the arbiter read it, but
 * not its nonce, so a new nonce does not make a new question; each seller's public file
 * and opened terms as read this time; and the dates the rules count from.
 *
 * :param request: The parsed request.
 * :param sellers: The loaded sellers.
 * :param nowMs: The time.
 * :param secret: The secret, as bytes.
 * :param subtle: SubtleCrypto.
 * :return: The fingerprint, a hex digest.
 */
export async function dealFingerprint(request, sellers, nowMs, secret, subtle) {
  return keyedFingerprint({
    endpoint: "deal",
    request: {
      deadline: request.deadline,
      sellers: sellers.map((seller) => ({site: seller.site, items: seller.items})),
      cap: request.cap,
      give: request.give,
    },
    sellers: sellers.map((seller) => ({
      site: seller.site,
      kind: seller.kind,
      data: seller.data,
      sealed: seller.sealed,
      terms: seller.terms,
      today: MemberRules.today(seller.data.timezone, nowMs),
    })),
    earliestToday: MemberRules.earliestToday(nowMs),
  }, secret, subtle);
}

/**
 * The hints after no deal.
 */
const HINT_TEXTS = {
  "later-deadline": "A later deadline might make a deal possible.",
  "larger-budget": "A larger budget might make a deal possible.",
  "more-upfront": "Paying a larger share upfront might make a deal possible.",
  "one-revision-round": "Accepting one round of revisions might make a deal possible.",
  "portfolio": "Letting the sellers show this work publicly might make a deal possible.",
  "non-refundable": "Paying in a way that is not refundable might make a deal possible.",
  "several-changes": "No single change would do it, but several together might: a later deadline, a larger budget and more of the terms above.",
  "different-sellers": "No change the arbiter tried would make a deal with these sellers. Other sellers might.",
};

/**
 * Work out which kinds of change might help after no deal (core.js, findHints): each term
 * a seller lists, a larger budget, and leaving out each item or package in turn (members
 * are dated again without it).
 *
 * :param loaded: {sellers, team} from loadDeal().
 * :param request: The parsed request.
 * :param bundle: The bundle.
 * :param nowMs: The time.
 * :return: [{id, text}] and, for a smaller scope, sellerId and itemId.
 */
async function hintsFor(loaded, request, bundle, nowMs) {
  const smaller = async () => {
    const list = [];
    const total = loaded.sellers.reduce((sum, seller) => sum + seller.items.length, 0);
    if (total < 2) {
      return list;
    }
    for (const seller of loaded.sellers) {
      for (const item of seller.items) {
        const extra = {sellerId: idOf(seller), itemId: item.id};
        const rest = [];
        for (const other of loaded.sellers) {
          if (other !== seller) {
            rest.push(other);
          } else if (seller.items.length > 1) {
            if (seller.kind === "offer") {
              rest.push(Object.assign({}, seller, {items: seller.items.filter((own) => own !== item)}));
            } else {
              rest.push(Object.assign({}, seller, {packages: seller.packages.filter((own) => own.packageId !== item.id)}));
            }
          }
        }
        const team = rest.filter((other) => other.kind === "guild-member").map((member) => ({member: member, packages: member.packages}));
        const plan = await planTeamOf(team, null, nowMs);
        list.push({extra: extra, bundle: plan.ok ? bundleOf(rest, team, plan, nowMs) : null});
      }
    }
    return list;
  };
  const found = await findHints(bundle, request.deadline, request.cap.cents, request.give, smaller);
  return found.map((hint) => {
    if (hint.id === "smaller-scope") {
      const seller = loaded.sellers.find((candidate) => idOf(candidate) === hint.sellerId);
      const what = seller.kind === "offer"
        ? `"${offerItem(seller.data, hint.itemId).label}" from ${nameOf(seller)}`
        : `the ${kindLabel(hint.itemId)} package from ${nameOf(seller)}`;
      return {id: hint.id, sellerId: hint.sellerId, itemId: hint.itemId, text: `Leaving out ${what} might make a deal possible.`};
    }
    const id = hint.id === "different" ? "different-sellers" : hint.id;
    return {id: id, text: HINT_TEXTS[id]};
  });
}

/**
 * Describe a seller for the receipt, with public facts only.
 *
 * :param seller: A loaded seller.
 * :return: {site, kind, id, name, sample, sealedTerms}.
 */
function sellerHeader(seller) {
  return {
    site: seller.site,
    kind: seller.kind,
    id: idOf(seller),
    name: seller.data.name,
    sample: seller.data.sample,
    sealedTerms: seller.sealed,
  };
}

/**
 * Describe a seller's part of a deal: an offer's items, or a member's packages (in the
 * shape receipt /3 gives them), then the seller's public price and agreed amount.
 *
 * :param seller: A loaded seller.
 * :param quote: Its quote at the agreed deadline.
 * :param amountCents: Its agreed amount, in cents.
 * :param currency: The currency.
 * :return: The receipt's entry for the seller.
 */
function sellerDeal(seller, quote, amountCents, currency) {
  const own = seller.kind === "offer"
    ? {items: quote.parts.map((line) => ({
      id: line.item.id,
      label: line.item.label,
      quantity: line.quantity,
      unitPrice: money(line.unitCents, currency),
      publicQuote: money(line.cents, currency),
      readyBy: line.readyBy === null ? null : MemberRules.day(line.readyBy),
    }))}
    : memberPackages(quote.parts, currency);
  return Object.assign(sellerHeader(seller), own, {
    publicQuote: money(quote.publicCents, currency),
    amount: money(amountCents, currency),
  });
}

/**
 * Write a list of names: "Harbor Inn", "Harbor Inn and Lantern Walks".
 *
 * :param names: The names.
 * :return: The text.
 */
function namesText(names) {
  return MemberRules.listText(names);
}

/**
 * Describe the agreed terms: for each term, whether it changed and the sellers it applies
 * to (those whose own terms list it).
 *
 * :param deal: The deal.
 * :param sellers: The loaded sellers.
 * :param requested: The buyer's deadline, or null.
 * :return: {changed, deadline, upfront, revisions, portfolio, nonRefundable}. deadline is
 *   null when the request had none.
 */
function termsOf(deal, sellers, requested) {
  const combo = deal.combo;
  const usual = "As each seller's own terms say.";
  const appliesTo = (id) => sellers.filter((seller) => (seller.kind === "offer" ? seller.data.terms : MEMBER_TERMS).includes(id));
  const ids = (list) => list.map(idOf);
  const changed = {
    deadline: combo.extraDays > 0,
    upfront: combo.upfrontPct !== null,
    revisions: combo.revisions,
    portfolio: combo.portfolio,
    nonRefundable: combo.nonRefundable,
  };
  // A member's own rule on payment can stand beside the agreed share (sellers/member.js).
  const note = changed.upfront ? paymentNote(sellers.filter((seller) => seller.kind !== "offer"), combo.upfrontPct) : "";
  // A changed term's sentence; when it applies to only some of the sellers, it names them.
  const sentence = (id, all, some) => {
    const list = appliesTo(id);
    return list.length === sellers.length ? all : some(namesText(list.map(nameOf)), list.length);
  };
  const entry = (id, text) => (changed[id]
    ? {changed: true, appliesTo: ids(appliesTo(id)), text: text}
    : {changed: false, appliesTo: ids(appliesTo(id)), text: usual});
  return {
    changed: TERM_IDS.filter((id) => changed[id]),
    deadline: requested === null
      ? null
      : Object.assign({changed: changed.deadline}, MemberRules.day(deal.deadline), {requested: MemberRules.day(requested), appliesTo: ids(appliesTo("deadline"))}),
    upfront: changed.upfront
      ? {changed: true, pct: combo.upfrontPct, appliesTo: ids(appliesTo("upfront")), text: sentence("upfront",
        `${combo.upfrontPct}% of each seller's amount is paid upfront.`,
        (names, count) => `For ${names} only: ${combo.upfrontPct}% of ${count === 1 ? "the" : "each one's"} amount is paid upfront.`) + note}
      : {changed: false, appliesTo: ids(appliesTo("upfront")), text: usual},
    revisions: entry("revisions", sentence("revisions",
      "One round of revisions instead of each seller's usual.",
      (names) => `For ${names} only: one round of revisions instead of the usual.`)),
    portfolio: entry("portfolio", sentence("portfolio",
      "Each seller may show this work publicly.",
      (names) => `For ${names} only: the work may be shown publicly.`)),
    nonRefundable: entry("nonRefundable", sentence("nonRefundable",
      "Payment to each seller is not refundable once made.",
      (names) => `For ${names} only: payment is not refundable once made.`)),
  };
}

/**
 * Describe how the price was set, for the receipt (as receipt /3 does, in the words of a
 * deal): the discount off every public price, the step it moves in, and a sentence that
 * names no limit.
 *
 * :param deal: The deal.
 * :param sellers: The loaded sellers.
 * :return: {pct, stepPct, text}. pct is null when no step fitted and the budget was shared.
 */
function discountOf(deal, sellers) {
  const step = `${DISCOUNT_STEP_PCT}%`;
  const between = "the discount the budget needed and the most the sellers' own terms allow";
  if (deal.basis === "budget-shared") {
    return {
      pct: null,
      stepPct: DISCOUNT_STEP_PCT,
      text: `No ${step} step lies between ${between}, so the budget is shared in proportion to the public prices: every seller takes the same share off.`,
    };
  }
  const pct = (deal.steps * DISCOUNT_STEP_BP) / 100;
  if (deal.basis === "public-quotes") {
    // A fact of what is published, not what the seller would accept: nobody asked them.
    const open = sellers.filter((seller) => seller.terms === null).map(nameOf);
    const text = open.length
      ? `At the public prices: ${namesText(open)} ${open.length === 1 ? "has" : "have"} no terms sealed for Tally House, so nothing comes off the public ${sellers.length === 1 ? "price" : "prices"}.`
      : `At the public prices: halfway between ${between} rounds to no discount, in steps of ${step}.`;
    return {pct: pct, stepPct: DISCOUNT_STEP_PCT, text: text};
  }
  return {
    pct: pct,
    stepPct: DISCOUNT_STEP_PCT,
    text: `Settled halfway between ${between}, in steps of ${step}: ${pct}% off every public price.`,
  };
}

/**
 * Record what was asked, for the receipt: each seller's address and id, and its items as
 * the arbiter read them (an offer's {id, quantity}; a member's {id, size, label}).
 *
 * :param request: The parsed request.
 * :param sellers: The loaded sellers.
 * :return: {deadline, nonce, sellers}.
 */
function requestRecord(request, sellers) {
  return {
    deadline: request.deadline,
    nonce: request.nonce,
    sellers: sellers.map((seller) => ({
      site: seller.site,
      id: idOf(seller),
      items: seller.kind === "offer"
        ? seller.items.map((item) => ({id: item.id, quantity: item.quantity}))
        : seller.items.map((item) => ({id: item.id, size: item.size, label: item.label})),
    })),
  };
}

// sampleOnly() and guardedSeller() are the core's (core.js), shared with POST /settle;
// exported here too. guardedSeller() decides the limits on different questions.
export { guardedSeller, sampleOnly };

/**
 * Settle one deal between a buyer and one to four sellers, or say there is no deal.
 *
 * :param input: The request body (README, "POST /deal"): {format, sellers, deadline,
 *   nonce, mandate}.
 * :param deps: As for settle() (settle.js).
 * :param context: {caller, attempts}: who is asking, for the attempt limits; attempts, when
 *   given, is an object takeAttempts() fills with what is left of the per-caller limits
 *   (core.js), for the server's Tally-Attempts header. Never part of the receipt.
 * :return: {status, body}: 200 with a signed receipt /4, or an error status with
 *   {error: {code, message, ...}}.
 */
export async function deal(input, deps, context = {}) {
  const subtle = deps.subtle || globalThis.crypto.subtle;
  try {
    const nowMs = millis(deps.now());
    const request = parseDeal(input, nowMs, true);
    const loaded = await loadDeal(request, deps, nowMs);
    const sellers = loaded.sellers;
    const caller = context.caller === undefined ? "" : context.caller;
    const secret = attemptSecretOf(deps);
    const fingerprint = await dealFingerprint(request, sellers, nowMs, secret, subtle);
    const parts = sellers.reduce((sum, seller) => sum + seller.items.length, 0);
    // How each seller is counted: by every caller together (key), and by this caller alone,
    // whoever else is in the deal (counts, core.js, sellerCountKeys()).
    const counted = async (seller) => ({
      key: seller.kind === "offer" ? `seller:offer:${seller.data.id}` : `seller:${seller.data.handle}`,
      name: nameOf(seller),
      // Only a seller that is not a sample and whose sealed terms open here is guarded
      // (core.js, guardedSeller), offer and member alike, as on POST /settle.
      guarded: guardedSeller(seller),
      counts: await sellerCountKeys(caller, seller, seller.kind === "offer" ? `offer:${seller.data.id}` : `member:${seller.data.handle}`, secret, subtle),
      questions: questionsIn(parts - seller.items.length),
    });
    await takeAttempts(deps, {
      caller: caller,
      nowMs: nowMs,
      key: await attemptKey(caller,
        sellers.map((seller) => (seller.kind === "offer" ? `offer:${seller.data.id}` : seller.data.handle)),
        sellers.flatMap((seller) => (seller.kind === "offer" ? seller.items.map((item) => `offer:${seller.data.id}:${item.id}`) : seller.packages.map((item) => item.packageId))),
        subtle),
      fingerprint: fingerprint,
      sellers: await Promise.all(sellers.map(counted)),
      tooMany: (retryAt) => `These sellers have already been asked ${ATTEMPT_LIMIT} different questions about these items from this address in ${ATTEMPT_WINDOW_HOURS} hours. Sending one of those requests again still gets its answer. Try a new one after ${retryAt}.`,
      // What is left of the per-caller limits, for the Tally-Attempts header (server.mjs).
      report: context.attempts,
    });
    const bundle = bundleOf(sellers, loaded.team, loaded.plan, nowMs);
    const found = findDeal(bundle, request.deadline, request.cap.cents, request.give);
    const payload = {
      format: DEAL_RECEIPT_FORMAT,
      issuer: deps.issuer,
      issuedAt: new Date(nowMs).toISOString(),
      rulesVersion: RULES_VERSION_DEAL,
      rules: `${deps.issuer}rules`,
      request: requestRecord(request, sellers),
    };
    if (found === null) {
      Object.assign(payload, {
        outcome: "no-deal",
        hints: await hintsFor(loaded, request, bundle, nowMs),
        sellers: sellers.map(sellerHeader),
      });
    } else {
      const currency = request.cap.currency;
      Object.assign(payload, {
        outcome: "deal",
        basis: found.basis,
        discount: discountOf(found, sellers),
        terms: termsOf(found, sellers, request.deadline),
        sellers: sellers.map((seller, index) => sellerDeal(seller, found.quotes[index], found.amounts[index], currency)),
        publicTotal: money(found.publicCents.reduce((sum, value) => sum + value, 0), currency),
        total: money(found.total, currency),
      });
    }
    payload.note = DEAL_RECEIPT_NOTE;
    payload.id = await receiptId(payload, subtle);
    return {status: 200, body: await signReceipt(payload, deps.keys.signing, subtle)};
  } catch (error) {
    return errorAnswer(error);
  }
}

/**
 * Take one quote or seller check from the caller's allowance (deps.lookupAttempts, when
 * given): only a request that parsed counts.
 *
 * :param deps: The dependencies.
 * :param caller: Who is asking.
 * :param nowMs: The time.
 * :raises ArbiterError: 429 too-many-lookups.
 */
async function takeLookup(deps, caller, nowMs) {
  if (!deps.lookupAttempts) {
    return;
  }
  const allowance = await deps.lookupAttempts.take(`lookup:${caller}`, nowMs);
  if (!allowance.allowed) {
    const retryAt = new Date(allowance.retryAt).toISOString();
    throw new ArbiterError(429, "too-many-lookups", `Too many quotes and seller checks from this address: at most ${LOOKUP_LIMIT} an hour. Try again after ${retryAt}.`, {retryAt: retryAt});
  }
}

/**
 * Turn a refusal into a seller's problem for a quote.
 *
 * :param error: What was thrown.
 * :return: {code, message}.
 * :raises: Anything that is not an ArbiterError.
 */
function problemOf(error) {
  if (error instanceof ArbiterError) {
    return {code: error.code, message: error.message};
  }
  throw error;
}

/**
 * Quote a request at the sellers' public prices and dates: what a settlement would start
 * from, without the mandate and without reading sealed terms. Each seller that cannot be
 * settled says why, in its own entry; a reason that is the bundle's (sellers in several
 * currencies, two members asked for one kind, members' packages that cannot be dated) is
 * in "problems".
 *
 * :param input: The request body: as for deal(), without the mandate (any mandate is
 *   ignored, unread).
 * :param deps: As for deal(), with lookupAttempts optional.
 * :param context: {caller}.
 * :return: {status, body}: 200 with {ok, deadline, currency, terms, sellers, problems,
 *   publicTotal, note}, or an error status.
 */
export async function quoteSellers(input, deps, context = {}) {
  try {
    const nowMs = millis(deps.now());
    const request = parseDeal(input, nowMs, false);
    await takeLookup(deps, context.caller === undefined ? "" : context.caller, nowMs);
    const entries = await Promise.all(request.sellers.map(async (entry) => {
      try {
        const file = await readPublic(entry.site, deps);
        requirePublic(file);
        if (file.kind === "offer") {
          const seller = {kind: "offer", site: entry.site, items: entry.items, data: file.data, terms: null, sealed: "none"};
          seller.items = checkOfferRequest(seller, nowMs);
          return {ok: true, seller: seller};
        }
        const packages = memberPackagesAsked(file, entry.items);
        return {ok: true, seller: {kind: "guild-member", site: entry.site, items: entry.items, data: file.data, packages: packages, terms: null, sealed: "none"}};
      } catch (error) {
        return {ok: false, site: entry.site, error: problemOf(error)};
      }
    }));
    const problems = [];
    const loaded = entries.filter((entry) => entry.ok).map((entry) => entry.seller);
    const currencies = [...new Set(loaded.map(currencyOf))];
    if (currencies.length > 1) {
      problems.push({code: "currency-mismatch", message: `The sellers price in ${MemberRules.listText(currencies)}. One deal is in one currency: the arbiter does not convert currencies.`});
    }
    // Each member is checked with their own rules; then the members are dated together.
    const members = [];
    for (const seller of loaded.filter((candidate) => candidate.kind === "guild-member")) {
      try {
        checkPublicQuotes([seller], request.deadline, nowMs, {
          code: "seller-refuses",
          extra: (member, item) => ({seller: member.data.handle, itemId: item.packageId}),
        });
        members.push(seller);
      } catch (error) {
        const entry = entries.find((candidate) => candidate.ok && candidate.seller === seller);
        Object.assign(entry, {ok: false, site: seller.site, error: problemOf(error)});
      }
    }
    const kinds = members.flatMap((member) => member.packages.map((item) => item.packageId));
    const twice = kinds.filter((kind, index) => kinds.indexOf(kind) !== index);
    let plan = {ok: true, order: [], steps: [], finish: null};
    const team = members.map((member) => ({member: member, packages: member.packages}));
    if (twice.length) {
      problems.push({code: "bad-request", message: `Two Guild Street members are asked for ${twice[0]}. A kind of work appears once in a deal.`});
    } else {
      plan = await planTeamOf(team, null, nowMs);
      if (!plan.ok) {
        problems.push(problemOf(planError(plan, team, () => null, "seller-refuses")));
      }
    }
    const dated = plan.ok && !twice.length ? withSteps(team, plan) : [];
    const sellers = entries.map((entry) => {
      if (!entry.ok) {
        return {site: entry.site, ok: false, error: entry.error};
      }
      const seller = entry.seller;
      const currency = currencyOf(seller);
      const head = {site: seller.site, ok: true, kind: seller.kind, id: idOf(seller), name: seller.data.name, sample: seller.data.sample, currency: currency};
      if (seller.kind === "offer") {
        const lines = offerLines(seller.data, null, seller.items, nowMs);
        return Object.assign(head, {
          page: seller.data.page === undefined ? null : seller.data.page,
          terms: [...seller.data.terms],
          items: lines.map((line) => ({
            id: line.item.id,
            label: line.item.label,
            quantity: line.quantity,
            unitPrice: money(line.unitCents, currency),
            publicQuote: money(line.cents, currency),
            readyBy: line.readyBy === null ? null : MemberRules.day(line.readyBy),
            readyByDeadline: request.deadline === null || line.readyBy === null ? null : line.readyBy <= request.deadline,
          })),
          publicQuote: money(lines.reduce((sum, line) => sum + line.cents, 0), currency),
        });
      }
      Object.assign(head, {page: null, terms: [...MEMBER_TERMS]});
      const entryDated = dated.find((candidate) => candidate.member === seller);
      if (!entryDated) {
        return Object.assign(head, {packages: null, publicQuote: null});
      }
      const quote = memberSeller(entryDated, nowMs).quote(request.deadline);
      const own = memberPackages(quote.parts, currency);
      own.packages.forEach((item, index) => {
        item.readyByDeadline = request.deadline === null ? null : quote.parts[index].quote.feasible;
      });
      return Object.assign(head, own, {publicQuote: money(quote.parts.reduce((sum, part) => sum + Math.round(part.quote.price * 100), 0), currency)});
    });
    const ok = !problems.length && sellers.every((entry) => entry.ok && entry.publicQuote !== null);
    const applies = ok ? [...termsThatApply(sellers.map((entry) => ({terms: entry.terms})), request.deadline)] : [];
    return {
      status: 200,
      body: {
        ok: ok,
        deadline: request.deadline === null ? null : MemberRules.day(request.deadline),
        currency: currencies.length === 1 ? currencies[0] : null,
        terms: TERM_IDS.filter((id) => applies.includes(id)),
        sellers: sellers,
        problems: problems,
        publicTotal: ok ? money(sellers.reduce((sum, entry) => sum + entry.publicQuote.cents, 0), currencies[0]) : null,
        note: "Public prices and dates only, worked out by code from each seller's own files. No sealed terms were opened and no budget was read: a settlement starts from these prices, and can lower them.",
      },
    };
  } catch (error) {
    return errorAnswer(error);
  }
}

/**
 * The states of a seller's sealed terms, in words: what the folder has and what follows from it
 * here, never what the seller would accept. Nobody asked them.
 */
const SEALED_TEXTS = {
  "used": "sealed-terms.json opens with this arbiter's key, for {file} as it is now. The arbiter uses it.",
  "none": "There is no sealed-terms.json in the folder, so nothing comes off the public prices.",
  "other-arbiter": "sealed-terms.json is sealed to another arbiter's key, so nothing comes off the public prices here.",
  "stale": "sealed-terms.json was sealed with another version of {file}. Seal again after any edit to {file}.",
  "refused": "sealed-terms.json does not open as valid terms for {file} with this arbiter's key. Seal it again.",
  "not-checked": "Not checked, because {file} is not usable yet.",
};

/**
 * Say what a seller's sealed terms are, opening them in memory only to find out.
 *
 * :param file: The seller's public file, valid.
 * :param envelope: The parsed sealed-terms.json, or null.
 * :param deps: The dependencies.
 * :return: "used", "none", "other-arbiter", "stale" or "refused".
 */
async function sealedState(file, envelope, deps) {
  if (envelope === null) {
    return "none";
  }
  try {
    checkEnvelope(envelope);
  } catch (error) {
    return "refused";
  }
  if (envelope.kid !== deps.keys.sealing.kid) {
    return "other-arbiter";
  }
  const handle = file.kind === "offer" ? file.data.id : file.data.handle;
  if (envelope.handle !== handle) {
    return "refused";
  }
  if (envelope.publicSha256 !== await publicDigest(file.data, deps.subtle)) {
    return "stale";
  }
  try {
    if (file.kind === "offer") {
      await openOfferTerms(envelope, file.data, deps);
      return "used";
    }
    const terms = await openTerms(envelope, {publicData: file.data, sealing: deps.keys.sealing, subtle: deps.subtle});
    return checkPrivateTerms(terms, {handle: file.data.handle, currency: file.data.rate.currency, sealSecret: "forbidden"}).length ? "refused" : "used";
  } catch (error) {
    if (error instanceof SealedTermsError || error instanceof ArbiterError) {
      return "refused";
    }
    throw error;
  }
}

/**
 * Check one seller's folder: is its public file valid, and do its sealed terms open with
 * this arbiter's key, for that file? It never returns a value from the sealed terms or the
 * name of a private field.
 *
 * :param input: {site}.
 * :param deps: As for deal(), with lookupAttempts optional.
 * :param context: {caller}.
 * :return: {status, body}: 200 with {site, ready, kind, id, name, sample, publicFile,
 *   sealedTerms, text}, or an error status.
 */
export async function checkSeller(input, deps, context = {}) {
  try {
    const nowMs = millis(deps.now());
    if (!isObject(input)) {
      throw bad("The request must be a JSON object: {site}.");
    }
    const site = parseSite(input.site);
    await takeLookup(deps, context.caller === undefined ? "" : context.caller, nowMs);
    const body = {site: site, ready: false, kind: null, id: null, name: null, sample: null, publicFile: null, sealedTerms: null, text: ""};
    let file;
    try {
      file = await readPublic(site, deps);
    } catch (error) {
      const problem = problemOf(error);
      if (problem.code === "host-busy") {
        throw error;
      }
      if (problem.code === "seller-unreachable" && error.missing) {
        body.text = "Not ready: the folder has neither offer.json nor member.json.";
        body.publicFile = {file: null, ok: false, problems: ["The folder has neither offer.json nor member.json."], expired: false};
      } else {
        body.text = `Not ready: ${problem.message}`;
        body.publicFile = {file: null, ok: false, problems: [problem.message], expired: false};
      }
      return {status: 200, body: body};
    }
    const fileName = file.kind === "offer" ? "offer.json" : "member.json";
    const problems = file.kind === "offer" ? checkOffer(file.data) : checkPublicData(file.data);
    const valid = !problems.length;
    const expired = valid && file.kind === "offer" && file.data.validUntil !== undefined
      && MemberRules.today(file.data.timezone, nowMs) > file.data.validUntil;
    Object.assign(body, {
      kind: file.kind,
      id: valid ? (file.kind === "offer" ? file.data.id : file.data.handle) : null,
      name: valid ? file.data.name : null,
      sample: valid ? file.data.sample : null,
      publicFile: {file: fileName, ok: valid, problems: problems, expired: expired},
    });
    let state = "not-checked";
    if (valid) {
      const envelope = await readSealedFile(new URL("sealed-terms.json", site).href, {url: file.url, data: file.data}, deps, {unreachable: "seller-unreachable"});
      state = await sealedState(file, envelope, deps);
    }
    body.sealedTerms = {state: state, text: SEALED_TEXTS[state].replaceAll("{file}", fileName)};
    body.ready = valid && !expired && ["used", "none", "other-arbiter"].includes(state);
    if (body.ready) {
      body.text = state === "used"
        ? `Ready: ${fileName} is valid and its sealed terms open with this arbiter's key.`
        : `Ready, at public prices only: ${fileName} is valid. ${body.sealedTerms.text}`;
    } else if (!valid) {
      body.text = `Not ready: ${fileName} has ${problems.length === 1 ? "a problem" : `${problems.length} problems`}. The first: ${problems[0]}`;
    } else if (expired) {
      body.text = `Not ready: the offer was valid until ${MemberRules.formatDate(file.data.validUntil)}.`;
    } else {
      body.text = `Not ready: ${body.sealedTerms.text}`;
    }
    return {status: 200, body: body};
  } catch (error) {
    return errorAnswer(error);
  }
}
