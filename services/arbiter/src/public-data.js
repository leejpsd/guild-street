// Check a member's public data, as the arbiter fetched it from member.json on the
// member's own site. It is untrusted input: anyone can host a member page. The checks
// cover every field the rules read, with the ranges tools/gen-member.mjs enforces.
import { isMoneyAmount } from "./private-terms.js";
import { MemberRules } from "./rules.js";

/**
 * The fields the arbiter reads, besides the texts.
 */
const NUMERIC_LIMITS = {
  rushSurchargePct: [0, 200],
  rushWithinDays: [0, 60],
  weeklyHours: [1, 80],
  minHours: [1, MemberRules.MAX_HOURS],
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
 * Say whether a value is short, single-line text.
 *
 * :param value: The value.
 * :param max: The most characters.
 * :return: True when it is.
 */
function isText(value, max) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\r\n]/.test(value);
}

/**
 * Say whether a package's startsAfter is usable: a list of kinds from the shared table,
 * each once, never the package's own kind. An empty list means none, as does no field.
 * tools/gen-member.mjs checks the same rule.
 *
 * :param value: The value.
 * :param own: The package's own kind.
 * :return: True when it is.
 */
export function isStartsAfter(value, own) {
  return Array.isArray(value)
    && value.length < MemberRules.PACKAGE_IDS.length
    && new Set(value).size === value.length
    && value.every((kind) => MemberRules.PACKAGE_IDS.includes(kind) && kind !== own);
}

/**
 * Check one member's public data.
 *
 * :param data: The parsed member.json.
 * :return: The problems, empty when the arbiter can quote from it.
 */
export function checkPublicData(data) {
  const problems = [];
  if (!isObject(data)) {
    return ["member.json must hold one JSON object."];
  }
  if (typeof data.handle !== "string" || !/^[a-z][a-z0-9]{1,29}$/.test(data.handle)) {
    problems.push("\"handle\" must be 2 to 30 lowercase letters and digits, starting with a letter.");
  }
  if (!isText(data.name, 80)) {
    problems.push("\"name\" must be text of 1 to 80 characters.");
  }
  if (data.shortName !== undefined && !isText(data.shortName, 40)) {
    problems.push("\"shortName\" must be text of 1 to 40 characters.");
  }
  if (typeof data.sample !== "boolean") {
    problems.push("\"sample\" must be true or false.");
  }
  try {
    if (!isText(data.timezone, 60)) {
      throw new Error("not text");
    }
    new Intl.DateTimeFormat("en-US", {timeZone: data.timezone});
  } catch (error) {
    problems.push("\"timezone\" must be an IANA time zone.");
  }
  const rate = data.rate;
  if (!isObject(rate) || !isMoneyAmount(rate.amount, 100000) || typeof rate.currency !== "string"
    || !/^[A-Z]{3}$/.test(rate.currency) || rate.per !== "hour") {
    problems.push("\"rate\" must be {amount, currency, per: \"hour\"} with a positive amount of at most two decimals.");
  }
  for (const [field, [min, max]] of Object.entries(NUMERIC_LIMITS)) {
    if (!Number.isInteger(data[field]) || data[field] < min || data[field] > max) {
      problems.push(`"${field}" must be a whole number from ${min} to ${max}.`);
    }
  }
  if (!Array.isArray(data.workDays) || !data.workDays.length || data.workDays.length > 7
    || new Set(data.workDays).size !== data.workDays.length
    || data.workDays.some((day) => !MemberRules.DAY_NAMES.includes(day))) {
    problems.push("\"workDays\" must list working days once each.");
  }
  if (!MemberRules.isDate(data.availableFrom)) {
    problems.push("\"availableFrom\" must be a date, YYYY-MM-DD.");
  }
  if (!Array.isArray(data.packages) || !data.packages.length || data.packages.length > MemberRules.PACKAGE_IDS.length) {
    problems.push("\"packages\" must list 1 to 7 packages.");
  } else {
    const seen = new Set();
    for (const item of data.packages) {
      if (!isObject(item) || !MemberRules.PACKAGE_IDS.includes(item.id) || seen.has(item.id) || !isText(item.label, 60)
        || !isObject(item.hours)) {
        problems.push("each package must be {id, label, hours} with a kind from the shared table, once each.");
        break;
      }
      seen.add(item.id);
      if (item.startsAfter !== undefined && !isStartsAfter(item.startsAfter, item.id)) {
        problems.push(`package "${item.id}" must give "startsAfter" as a list of other kinds from the shared table, once each.`);
        break;
      }
      let previous = 0;
      for (const size of MemberRules.SIZES) {
        const hours = item.hours[size];
        if (!Number.isInteger(hours) || hours < 1 || hours > MemberRules.MAX_HOURS || hours < previous) {
          problems.push(`package "${item.id}" must give whole hours from 1 to ${MemberRules.MAX_HOURS} for each size, none fewer than the size before.`);
          break;
        }
        previous = hours;
      }
    }
  }
  return problems;
}
