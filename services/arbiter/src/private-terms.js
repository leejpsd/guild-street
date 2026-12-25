// The shape of a member's private terms: members/private/<handle>.json on the member's
// own machine, and the plaintext inside sealed-terms.json.
//
//   {
//     "handle": "mina",
//     "floorRate": {"amount": 58, "currency": "USD", "per": "hour"},
//     "concessions": {
//       "deadlineSlack": {"minDays": 7, "discountPct": 10},
//       "upfrontPayment": {"minPct": 50, "discountPct": 5},
//       "fewerRevisions": {"discountPct": 5},
//       "portfolioUse": {"discountPct": 5}
//     },
//     "sealSecret": "<32 random bytes, base64url>"
//   }
//
// sealSecret stays in the private file: tools/gen-member.mjs uses it to make sealing
// repeatable and drops it before sealing, so the sealed plaintext never holds it.
// The generator checks the file before sealing, and the arbiter checks what it opens. The seal
// tool (sites/arbiter/js/seal-tool.js) runs a copy of this file for a moved shop's terms, so it
// imports nothing.

/**
 * Each kind of concession, the fields it takes besides discountPct, and their ranges.
 */
export const CONCESSIONS = {
  deadlineSlack: {minDays: [1, 90]},
  upfrontPayment: {minPct: [1, 100]},
  fewerRevisions: {},
  portfolioUse: {},
};

/**
 * The largest discount one concession may give, in percent.
 */
export const MAX_DISCOUNT_PCT = 50;

/**
 * The largest sum of all discounts, in percent.
 */
export const MAX_TOTAL_DISCOUNT_PCT = 90;

/**
 * Say whether a value is a positive amount of money with at most two decimals. It allows
 * for binary floating point: 0.29 * 100 is 28.999999999999996.
 *
 * :param value: The value.
 * :param max: The largest allowed.
 * :return: True when it is.
 */
export function isMoneyAmount(value, max) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max
    && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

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
 * Check private terms.
 *
 * The messages name fields but never repeat a value, so they are safe to show.
 *
 * :param terms: The parsed terms.
 * :param options: {handle, currency, sealSecret}. handle is the member's handle and
 *   currency their public rate's currency. sealSecret is "required" for a private file
 *   about to be sealed, and "forbidden" for terms the arbiter opened.
 * :return: The problems, empty when the terms are valid.
 */
export function checkPrivateTerms(terms, options) {
  const problems = [];
  if (!isObject(terms)) {
    return ["the terms must be one JSON object."];
  }
  const allowed = ["handle", "floorRate", "concessions"];
  if (options.sealSecret === "required") {
    allowed.push("sealSecret");
  }
  for (const key of Object.keys(terms)) {
    if (!allowed.includes(key)) {
      problems.push(`unknown field "${key}".`);
    }
  }
  if (terms.handle !== options.handle) {
    problems.push(`"handle" must be "${options.handle}".`);
  }
  const floor = terms.floorRate;
  if (!isObject(floor) || Object.keys(floor).some((key) => !["amount", "currency", "per"].includes(key))) {
    problems.push("\"floorRate\" must be {amount, currency, per}.");
  } else {
    if (!isMoneyAmount(floor.amount, 100000)) {
      problems.push("\"floorRate.amount\" must be a positive amount with at most two decimals.");
    }
    if (floor.currency !== options.currency) {
      problems.push("\"floorRate.currency\" must be the public rate's currency.");
    }
    if (floor.per !== "hour") {
      problems.push("\"floorRate.per\" must be \"hour\".");
    }
  }
  const concessions = terms.concessions === undefined ? {} : terms.concessions;
  if (!isObject(concessions)) {
    problems.push("\"concessions\" must be an object.");
  } else {
    let total = 0;
    for (const [kind, item] of Object.entries(concessions)) {
      const fields = CONCESSIONS[kind];
      if (!fields) {
        problems.push(`"concessions.${kind}" is not a kind of concession. Use ${Object.keys(CONCESSIONS).join(", ")}.`);
        continue;
      }
      if (!isObject(item)) {
        problems.push(`"concessions.${kind}" must be an object.`);
        continue;
      }
      for (const key of Object.keys(item)) {
        if (key !== "discountPct" && !Object.hasOwn(fields, key)) {
          problems.push(`"concessions.${kind}" has an unknown field "${key}".`);
        }
      }
      if (!wholeIn(item.discountPct, 1, MAX_DISCOUNT_PCT)) {
        problems.push(`"concessions.${kind}.discountPct" must be a whole number from 1 to ${MAX_DISCOUNT_PCT}.`);
      } else {
        total += item.discountPct;
      }
      for (const [key, [min, max]] of Object.entries(fields)) {
        if (!wholeIn(item[key], min, max)) {
          problems.push(`"concessions.${kind}.${key}" must be a whole number from ${min} to ${max}.`);
        }
      }
    }
    if (total > MAX_TOTAL_DISCOUNT_PCT) {
      problems.push(`the discounts must add up to at most ${MAX_TOTAL_DISCOUNT_PCT}%.`);
    }
  }
  if (options.sealSecret === "required") {
    if (typeof terms.sealSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(terms.sealSecret)) {
      problems.push("\"sealSecret\" must be 32 random bytes as base64url (43 characters). Make one with: node -e \"console.log(crypto.randomBytes(32).toString('base64url'))\"");
    }
  }
  return problems;
}

/**
 * Keep the part of a private file that is sealed: everything but sealSecret, with
 * concessions always present.
 *
 * :param terms: The checked private file.
 * :return: {handle, floorRate, concessions}.
 */
export function sealablePart(terms) {
  return {
    handle: terms.handle,
    floorRate: {
      amount: terms.floorRate.amount,
      currency: terms.floorRate.currency,
      per: terms.floorRate.per,
    },
    concessions: structuredClone(terms.concessions || {}),
  };
}
