// A seller's public offer (offer.json) and its private terms (the plaintext inside
// sealed-terms.json): their shapes and checks. planning/arbiter-service-design.md,
// sections 2.1 and 2.2.
//
// One file with no imports: the arbiter checks what it reads with it, and the seal tool
// runs the same file in the seller's browser before sealing. The concession table and its
// limits repeat terms.js's (a test keeps the two the same).
//
// Every message names a field, never a value, so a message about private terms is safe to
// show.
//
//   offer.json
//   {
//     "format": "guild-arbiter-offer/1",
//     "id": "harbor-inn",
//     "name": "Harbor Inn",
//     "sample": true,
//     "page": "https://harbor-inn.example/",
//     "currency": "EUR",
//     "timezone": "Europe/Lisbon",
//     "terms": ["upfront", "nonRefundable"],
//     "items": [{"id": "room-night", "label": "Double room, one night", "price": 120, "maxQuantity": 7}],
//     "validUntil": "2027-01-31"
//   }
//
//   private terms (sealed)
//   {
//     "handle": "harbor-inn",
//     "floor": {"room-night": 104},
//     "concessions": {"upfront": {"minPct": 100, "discountPct": 4}, "nonRefundable": {"discountPct": 6}}
//   }

/**
 * The offer format this arbiter reads.
 */
export const OFFER_FORMAT = "guild-arbiter-offer/1";

/**
 * The terms vocabulary (terms.js, TERM_IDS).
 */
export const OFFER_TERM_IDS = ["deadline", "upfront", "revisions", "portfolio", "nonRefundable"];

/**
 * Each term's concession: the fields it takes besides discountPct, and their ranges
 * (terms.js, CONCESSION_FIELDS).
 */
export const OFFER_CONCESSIONS = {
  deadline: {minDays: [1, 90]},
  upfront: {minPct: [1, 100]},
  revisions: {},
  portfolio: {},
  nonRefundable: {},
};

/**
 * The largest discount one concession may give, and the largest sum, in percent
 * (terms.js).
 */
export const OFFER_MAX_DISCOUNT_PCT = 50;
export const OFFER_MAX_TOTAL_DISCOUNT_PCT = 90;

/**
 * The limits on an offer.
 */
export const OFFER_LIMITS = {
  maxItems: 20,
  maxPrice: 1000000,
  maxQuantity: 99,
  maxReadyInDays: 365,
  maxName: 80,
  maxLabel: 60,
  maxPage: 200,
};

/**
 * Say whether a value is a plain object.
 *
 * :param value: The value.
 * :return: True for {...}.
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Say whether a value is a positive amount of money with at most two decimals, allowing
 * for binary floating point (private-terms.js, isMoneyAmount).
 *
 * :param value: The value.
 * :param max: The largest allowed.
 * :return: True when it is.
 */
function isAmount(value, max) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max
    && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

/**
 * Say whether a value is a whole number in a range.
 *
 * :param value: The value.
 * :param min: The smallest allowed.
 * :param max: The largest allowed.
 * :return: True when it is.
 */
function wholeIn(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Say whether a value is short text on one line with no control character.
 *
 * :param value: The value.
 * :param max: The most characters.
 * :return: True when it is.
 */
function isLine(value, max) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max
    && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
}

/**
 * Say whether a value is a real date written as "YYYY-MM-DD".
 *
 * :param value: The value.
 * :return: True for a date that exists.
 */
export function isOfferDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

/**
 * Say whether a value is an IANA time zone this runtime knows.
 *
 * :param value: The value.
 * :return: True when it is.
 */
function isTimeZone(value) {
  if (!isLine(value, 60)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", {timeZone: value});
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Say whether a value is an https address of at most OFFER_LIMITS.maxPage characters,
 * with no user name or password.
 *
 * :param value: The value.
 * :return: True when it is.
 */
function isPage(value) {
  if (typeof value !== "string" || value.length > OFFER_LIMITS.maxPage) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch (error) {
    return false;
  }
}

/**
 * Check a seller's offer.json.
 *
 * :param offer: The parsed offer.json.
 * :return: The problems, empty when the arbiter can quote from it. Each names a field.
 */
export function checkOffer(offer) {
  const problems = [];
  if (!isObject(offer)) {
    return ["offer.json must hold one JSON object."];
  }
  if (offer.format !== OFFER_FORMAT) {
    problems.push(`"format" must be "${OFFER_FORMAT}".`);
  }
  if (typeof offer.id !== "string" || !/^[a-z][a-z0-9-]{1,29}$/.test(offer.id)) {
    problems.push("\"id\" must be 2 to 30 lowercase letters, digits and \"-\", starting with a letter.");
  }
  if (!isLine(offer.name, OFFER_LIMITS.maxName)) {
    problems.push(`"name" must be text of 1 to ${OFFER_LIMITS.maxName} characters on one line.`);
  }
  if (typeof offer.sample !== "boolean") {
    problems.push("\"sample\" must be true or false.");
  }
  if (offer.page !== undefined && !isPage(offer.page)) {
    problems.push(`"page" must be an https address of at most ${OFFER_LIMITS.maxPage} characters.`);
  }
  if (typeof offer.currency !== "string" || !/^[A-Z]{3}$/.test(offer.currency)) {
    problems.push("\"currency\" must be an ISO 4217 code, such as \"EUR\".");
  }
  if (!isTimeZone(offer.timezone)) {
    problems.push("\"timezone\" must be an IANA time zone, such as \"Europe/Lisbon\".");
  }
  if (offer.validUntil !== undefined && !isOfferDate(offer.validUntil)) {
    problems.push("\"validUntil\" must be a date, YYYY-MM-DD.");
  }
  let dated = false;
  if (!Array.isArray(offer.items) || offer.items.length < 1 || offer.items.length > OFFER_LIMITS.maxItems) {
    problems.push(`"items" must list 1 to ${OFFER_LIMITS.maxItems} items.`);
  } else {
    const seen = new Set();
    offer.items.forEach((item, index) => {
      const at = `items[${index}]`;
      if (!isObject(item)) {
        problems.push(`"${at}" must be an object.`);
        return;
      }
      if (typeof item.id !== "string" || !/^[a-z][a-z0-9-]{0,39}$/.test(item.id)) {
        problems.push(`"${at}.id" must be 1 to 40 lowercase letters, digits and "-", starting with a letter.`);
      } else if (seen.has(item.id)) {
        problems.push(`"${at}.id" repeats another item's id.`);
      } else {
        seen.add(item.id);
      }
      if (!isLine(item.label, OFFER_LIMITS.maxLabel) || /\p{Sc}/u.test(item.label)) {
        problems.push(`"${at}.label" must be 1 to ${OFFER_LIMITS.maxLabel} characters on one line, with no currency sign.`);
      }
      if (!isAmount(item.price, OFFER_LIMITS.maxPrice)) {
        problems.push(`"${at}.price" must be a positive amount of at most ${OFFER_LIMITS.maxPrice}, with at most two decimals.`);
      }
      if (item.maxQuantity !== undefined && !wholeIn(item.maxQuantity, 1, OFFER_LIMITS.maxQuantity)) {
        problems.push(`"${at}.maxQuantity" must be a whole number from 1 to ${OFFER_LIMITS.maxQuantity}.`);
      }
      if (item.readyInDays !== undefined) {
        if (!wholeIn(item.readyInDays, 0, OFFER_LIMITS.maxReadyInDays)) {
          problems.push(`"${at}.readyInDays" must be a whole number from 0 to ${OFFER_LIMITS.maxReadyInDays}.`);
        } else {
          dated = true;
        }
      }
    });
  }
  if (!Array.isArray(offer.terms) || new Set(offer.terms).size !== offer.terms.length
    || offer.terms.some((id) => !OFFER_TERM_IDS.includes(id))) {
    problems.push(`"terms" must list terms from ${OFFER_TERM_IDS.join(", ")}, once each.`);
  } else if (offer.terms.includes("deadline") && !dated) {
    problems.push("\"terms\" may list \"deadline\" only when an item gives \"readyInDays\".");
  }
  return problems;
}

/**
 * Check a seller's private terms against their offer: the plaintext inside
 * sealed-terms.json, or the form the seal tool reads before sealing.
 *
 * :param terms: The parsed terms.
 * :param offer: The offer they are for (checked with checkOffer()).
 * :param options: {sealSecret}: "allowed" for a private file that may carry a sealSecret
 *   for repeatable sealing (it is dropped before sealing), "forbidden" (the default) for
 *   terms the arbiter opened.
 * :return: The problems, empty when the terms are valid. Each names a field, never a
 *   value.
 */
export function checkOfferTerms(terms, offer, options = {}) {
  const problems = [];
  if (!isObject(terms)) {
    return ["the terms must be one JSON object."];
  }
  const allowed = ["handle", "floor", "concessions"];
  if (options.sealSecret === "allowed") {
    allowed.push("sealSecret");
  }
  for (const key of Object.keys(terms)) {
    if (!allowed.includes(key)) {
      problems.push(`unknown field "${key}".`);
    }
  }
  if (terms.handle !== offer.id) {
    problems.push("\"handle\" must be the offer's id.");
  }
  const itemIds = Array.isArray(offer.items) ? offer.items.map((item) => item && item.id) : [];
  const floor = terms.floor === undefined ? {} : terms.floor;
  if (!isObject(floor)) {
    problems.push("\"floor\" must be an object from item id to the lowest unit price.");
  } else {
    for (const [id, amount] of Object.entries(floor)) {
      if (!itemIds.includes(id)) {
        problems.push(`"floor.${id}" is not an item of the offer.`);
      } else if (!isAmount(amount, OFFER_LIMITS.maxPrice)) {
        problems.push(`"floor.${id}" must be a positive amount of at most ${OFFER_LIMITS.maxPrice}, with at most two decimals.`);
      }
    }
  }
  const listed = Array.isArray(offer.terms) ? offer.terms : [];
  const concessions = terms.concessions === undefined ? {} : terms.concessions;
  if (!isObject(concessions)) {
    problems.push("\"concessions\" must be an object.");
  } else {
    let total = 0;
    for (const [id, item] of Object.entries(concessions)) {
      const fields = OFFER_CONCESSIONS[id];
      if (!fields) {
        problems.push(`"concessions.${id}" is not a term. Use ${OFFER_TERM_IDS.join(", ")}.`);
        continue;
      }
      if (!listed.includes(id)) {
        problems.push(`"concessions.${id}" is for a term the offer does not list in "terms".`);
        continue;
      }
      if (!isObject(item)) {
        problems.push(`"concessions.${id}" must be an object.`);
        continue;
      }
      for (const key of Object.keys(item)) {
        if (key !== "discountPct" && !Object.hasOwn(fields, key)) {
          problems.push(`"concessions.${id}" has an unknown field "${key}".`);
        }
      }
      if (!wholeIn(item.discountPct, 1, OFFER_MAX_DISCOUNT_PCT)) {
        problems.push(`"concessions.${id}.discountPct" must be a whole number from 1 to ${OFFER_MAX_DISCOUNT_PCT}.`);
      } else {
        total += item.discountPct;
      }
      for (const [key, [min, max]] of Object.entries(fields)) {
        if (!wholeIn(item[key], min, max)) {
          problems.push(`"concessions.${id}.${key}" must be a whole number from ${min} to ${max}.`);
        }
      }
    }
    if (total > OFFER_MAX_TOTAL_DISCOUNT_PCT) {
      problems.push(`the discounts must add up to at most ${OFFER_MAX_TOTAL_DISCOUNT_PCT}%.`);
    }
  }
  if (options.sealSecret === "allowed" && terms.sealSecret !== undefined
    && (typeof terms.sealSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(terms.sealSecret))) {
    problems.push("\"sealSecret\" must be 32 random bytes as base64url (43 characters).");
  }
  return problems;
}

/**
 * Keep the part of a seller's private terms that is sealed: everything but sealSecret,
 * with floor and concessions always present.
 *
 * :param terms: The checked terms.
 * :return: {handle, floor, concessions}.
 */
export function sealablePart(terms) {
  return {
    handle: terms.handle,
    floor: structuredClone(terms.floor || {}),
    concessions: structuredClone(terms.concessions || {}),
  };
}
