// The arbiter's core: the search over terms, the price, the hints and the attempt
// fingerprints, over "sellers". It knows nothing about requests, files or receipts:
// settle.js (a Guild Street team, receipt /3) and deal.js (any sellers, receipt /4) read
// their requests and sellers' files, turn each seller into the shape below, and write
// their own receipts from what the core finds.
//
// A seller, as the core sees it (sellers/member.js and sellers/offer.js build them):
//
//   {
//     id,            // the seller's id: a member's handle or an offer's id
//     terms,         // the term ids that apply to it (terms.js)
//     concessions,   // its sealed concessions by term id, or null when nothing comes off
//                    // its public prices (no sealed terms, or sealed to another arbiter)
//     quote(deadline) -> {ok: false} | {ok: true, parts, publicCents, base, finish}
//   }
//
// quote() prices the seller's part of the deal at an agreed deadline (null when the
// request has none): ok is false when the seller cannot have it ready by then. publicCents
// is its public price; base is its lowest price before concessions (null without sealed
// terms); finish is its latest ready date, from which spare days count (null when nothing
// is dated); parts is the seller's own detail for its receipt.
//
// Everything here is pure: no clock, no network. The rules in plain words are in
// policy.js (GET /rules).
import { MemberRules } from "./rules.js";
import { canonicalJson } from "./verify.js";
import { isMoneyAmount } from "./private-terms.js";
import { DEADLINE_STEP_DAYS, DISCOUNT_STEP_BP, HINT_EXTRA_WEEKS, MAX_LABEL, PARTS_PER_QUESTION, UPFRONT_STEPS } from "./policy.js";

/**
 * A refusal with an HTTP status and a code. Its message never holds a private value.
 */
export class ArbiterError extends Error {
  /**
   * :param status: The HTTP status.
   * :param code: A short code, such as "bad-request".
   * :param message: What went wrong, for the caller.
   * :param extra: More fields for the error body, such as retryAt.
   */
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "ArbiterError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/**
 * Refuse a request as malformed.
 *
 * :param message: What is wrong.
 * :return: The error, to throw.
 */
export function bad(message) {
  return new ArbiterError(400, "bad-request", message);
}

/**
 * Turn a refusal into the answer the HTTP adapter sends, or throw anything else.
 *
 * :param error: What was thrown.
 * :return: {status, body: {error: {code, message, ...extra}}}.
 * :raises: The error, when it is not an ArbiterError.
 */
export function errorAnswer(error) {
  if (error instanceof ArbiterError) {
    return {status: error.status, body: {error: Object.assign({code: error.code, message: error.message}, error.extra)}};
  }
  throw error;
}

/**
 * Say whether a value is a plain object.
 *
 * :param value: The value.
 * :return: True for {...}.
 */
export function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Turn the clock's answer into milliseconds.
 *
 * :param value: A Date or milliseconds.
 * :return: Milliseconds.
 */
export function millis(value) {
  return value instanceof Date ? value.getTime() : Number(value);
}

/**
 * Write an amount of money in every form a receipt gives it.
 *
 * :param cents: The amount in cents.
 * :param currency: The ISO 4217 code.
 * :return: {cents, currency, display}.
 */
export function money(cents, currency) {
  return {
    cents: cents,
    currency: currency,
    display: MemberRules.money(cents / 100, currency),
  };
}

/**
 * The most days ahead a deadline may be.
 */
export const MAX_DEADLINE_DAYS = 730;

/**
 * The largest budget cap, in currency units.
 */
export const MAX_CAP = 100000000;

/**
 * Say whether a value is a usable package label: 1 to MAX_LABEL characters on one line,
 * with no digit and no currency sign, so a label can never put a figure into a signed
 * receipt.
 *
 * :param value: The value.
 * :return: True when it is.
 */
export function isLabel(value) {
  return typeof value === "string"
    && value.trim().length > 0
    && value.length <= MAX_LABEL
    && !/[\p{N}\p{Sc}\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
}

/**
 * Normalise a seller's site address: http or https, no credentials, no query or
 * fragment, and a path that ends in "/".
 *
 * :param text: The address as given.
 * :param who: How the request names a seller, for the messages: "team member" (the
 *   default) or "seller".
 * :return: The normalised address.
 * :raises ArbiterError: When it is not such an address.
 */
export function normaliseSite(text, who = "team member") {
  let url;
  try {
    url = new URL(text);
  } catch (error) {
    throw bad(`Each ${who}'s site must be a full http or https address.`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw bad(`Each ${who}'s site must be an http or https address.`);
  }
  if (url.username || url.password) {
    throw bad("A site address must not hold a user name or password.");
  }
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/")) {
    url.pathname += "/";
  }
  return url.href;
}

/**
 * Read the optional nonce of a request, by one rule for POST /settle and POST /deal. It is
 * copied into the receipt, so a caller can tell its own receipt from another one of the same
 * question. It is part of no fingerprint and reaches no price.
 *
 * :param value: The request's "nonce", or undefined.
 * :return: The nonce, or null when there is none.
 * :raises ArbiterError: 400 when it is not 8 to 64 letters, digits, "-" and "_".
 */
export function parseNonce(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) {
    throw bad("\"nonce\" must be 8 to 64 letters, digits, \"-\" and \"_\".");
  }
  return value;
}

/**
 * Check a deadline: a date that is still today somewhere on Earth, and within two years.
 *
 * :param deadline: The value.
 * :param nowMs: The time.
 * :raises ArbiterError: 400 when it is not.
 */
export function checkDeadline(deadline, nowMs) {
  if (!MemberRules.isDate(deadline)) {
    throw bad("\"deadline\" must be a date, YYYY-MM-DD.");
  }
  const earliest = MemberRules.earliestToday(nowMs);
  if (deadline < earliest) {
    throw bad("The deadline has passed everywhere on Earth.");
  }
  if (MemberRules.daysBetween(earliest, deadline) > MAX_DEADLINE_DAYS) {
    throw bad("The deadline must be within two years.");
  }
}

/**
 * Check the budget cap of a mandate.
 *
 * :param mandate: The mandate, {budgetCap: {amount, currency}, ...}.
 * :return: {cents, currency}.
 * :raises ArbiterError: 400 when it is malformed. The message never repeats a value.
 */
export function parseCap(mandate) {
  if (!isObject(mandate) || !isObject(mandate.budgetCap)) {
    throw bad("\"mandate\" must give the budgetCap, {amount, currency}.");
  }
  const cap = mandate.budgetCap;
  if (!isMoneyAmount(cap.amount, MAX_CAP)) {
    throw bad("\"budgetCap.amount\" must be a positive amount with at most two decimals.");
  }
  if (typeof cap.currency !== "string" || !/^[A-Z]{3}$/.test(cap.currency)) {
    throw bad("\"budgetCap.currency\" must be an ISO 4217 code, such as \"USD\".");
  }
  return {cents: Math.round(cap.amount * 100), currency: cap.currency};
}

// Node and TLS error codes that mean the host could not be reached at all.
const UNREACHABLE_CODE = /^(ECONNREFUSED|ECONNRESET|ECONNABORTED|ENOTFOUND|EAI_AGAIN|EAI_FAIL|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|EPROTO|CERT_[A-Z_]+|ERR_TLS_[A-Z_]+|ERR_SSL_[A-Z_]+|UNABLE_TO_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|HOSTNAME_MISMATCH|UND_ERR_(CONNECT_TIMEOUT|SOCKET))$/;
// The same, for an error that has no code but says so in its text.
const UNREACHABLE_TEXT = /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)\b|getaddrinfo|socket hang up|certificate|\bTLS\b|\bSSL\b|no answer within/i;

/**
 * Sort a failed read into what the caller may be told.
 *
 * :param error: What fetchJson threw.
 * :return: "unreachable" (no connection, no address, no answer in time, TLS), "not-json"
 *   or "other".
 */
export function readFailureKind(error) {
  if (!error) {
    return "other";
  }
  if (error.kind === "unreachable" || error.kind === "not-json") {
    return error.kind;
  }
  const codes = [error.code, error.cause && error.cause.code];
  if (codes.some((code) => typeof code === "string" && UNREACHABLE_CODE.test(code))) {
    return "unreachable";
  }
  const text = [error.message, error.cause && error.cause.message].filter((part) => typeof part === "string").join(" ");
  return UNREACHABLE_TEXT.test(text) ? "unreachable" : "other";
}

/**
 * Say which host and file an address names, for the messages: the host with its port, and
 * the last part of the path. Nothing else of the address is kept.
 *
 * :param url: The file's address.
 * :return: {host, file}.
 */
function readTarget(url) {
  try {
    const parsed = new URL(url);
    const file = parsed.pathname.split("/").filter(Boolean).pop();
    return {host: parsed.host, file: file || "its file"};
  } catch (error) {
    return {host: "the site", file: "its file"};
  }
}

/**
 * Read one JSON file from a seller's site.
 *
 * The messages for a failed read are fixed sentences that name only the host (with its
 * port) and the file: never Node's own error text, a code or an IP address. That text goes
 * to deps.log (console.error when deps has none), and nowhere else.
 *
 * :param url: The file's address.
 * :param deps: The dependencies, with fetchJson and, optionally, log(message).
 * :param options: {missingOk, unreachable}. missingOk: true to return null on 404.
 *   unreachable: the error code when the file cannot be read ("member-unreachable" for a
 *   Guild team, "seller-unreachable" for a deal).
 * :return: The parsed JSON, or null.
 * :raises ArbiterError: 422 address-refused for a refused address, 503 host-busy when the
 *   arbiter has read that host too often in the last minute, 502 when the file cannot be
 *   read: "Could not reach <host>.", "<host> has no <file>." (the error's missing is true),
 *   "<host> answered with something other than JSON for <file>." or "Could not read
 *   <file> from <host>." Three of these carry what the host answered, for readSealedFile():
 *   the error's answer is "page" (a 2xx answer that is an HTML page), "forbidden" (403) or
 *   "gone" (410).
 */
export async function readJsonFile(url, deps, options = {}) {
  const unreachable = options.unreachable || "member-unreachable";
  const log = deps.log || ((message) => console.error(message));
  const {host, file} = readTarget(url);
  let response;
  try {
    response = await deps.fetchJson(url);
  } catch (error) {
    if (error && error.code === "refused") {
      throw new ArbiterError(422, "address-refused", `The arbiter does not read ${url}: ${error.message}`);
    }
    if (error && error.code === "host-busy") {
      const retryAt = new Date(error.retryAt).toISOString();
      throw new ArbiterError(503, "host-busy", `The arbiter does not read ${url} now: ${error.message} Nothing was decided. Try again after ${retryAt}.`, {retryAt: retryAt});
    }
    const raw = error && error.message ? error.message : "unknown error";
    const code = error && ((error.cause && error.cause.code) || error.code);
    log(`read of ${url} failed${code ? ` (${code})` : ""}: ${raw}`);
    const kind = readFailureKind(error);
    if (kind === "unreachable") {
      throw new ArbiterError(502, unreachable, `Could not reach ${host}.`);
    }
    const failure = new ArbiterError(502, unreachable, kind === "not-json"
      ? `${host} answered with something other than JSON for ${file}.`
      : `Could not read ${file} from ${host}.`);
    if (/^text\/html\b/i.test((error && error.contentType) || "")) {
      failure.answer = "page";
    }
    throw failure;
  }
  if (response.status === 404 && options.missingOk) {
    return null;
  }
  if (response.status === 404) {
    const missing = new ArbiterError(502, unreachable, `${host} has no ${file}.`);
    missing.missing = true;
    throw missing;
  }
  if (response.status < 200 || response.status > 299) {
    log(`read of ${url} answered HTTP ${response.status}`);
    const failure = new ArbiterError(502, unreachable, `Could not read ${file} from ${host}.`);
    if (response.status === 403 || response.status === 410) {
      failure.answer = response.status === 403 ? "forbidden" : "gone";
    }
    throw failure;
  }
  return response.json;
}

/**
 * Read a seller's sealed-terms.json, which a seller need not have.
 *
 * Hosts say "there is no such file" in different ways, so these answers mean the seller has
 * no sealed terms:
 * - 404 or 410: the host says so.
 * - A page (a 2xx answer that is text/html) or 403, when the same host answers a name nobody
 *   has published, in the same folder, in the same way, and the seller's public file still
 *   reads as it did. Hosts of single-page apps send index.html with 200 for any name they do
 *   not have (Cloudflare Pages does, for a site with no 404.html); object storage sends 403 so
 *   as not to say what it lacks. The made-up name tells that habit from a sealed file that is
 *   there and is kept from the arbiter, and the second look at the public file tells it from a
 *   sign-in page or a bot check that came up between the reads and hides every file.
 *
 * Every other answer stays an error, and nothing is settled: 401, 429, any other 4xx, 5xx, no
 * answer in time, no connection, a redirect to another host, a file over the size limit, and
 * an answer that is not a page and not JSON. JSON that is not a sealed file is returned as it
 * is, and openTerms() refuses it.
 *
 * Who could gain by turning sealed terms into "none"? With none, the seller is paid their
 * public price as it is and nothing comes off, for them or for the team they are in. So the
 * seller never gets less than they published, and the buyer pays more or gets no deal: the
 * only ones who could want it are the seller, who can delete the file anyway, and someone who
 * wishes the buyer or the team ill. The arbiter reads the file itself, over its own
 * connection, so nothing a buyer or a rival sends can answer in the host's place. What an
 * outsider can bring about is trouble at the host: too many requests (429, 503), an outage,
 * or a check for bots in front of the whole site. The first two are never "none". The last one
 * hides the public file as well, so it is an error too. A receipt names every seller without
 * sealed terms, so the buyer sees that the public price was used as it is.
 *
 * :param url: The address of sealed-terms.json.
 * :param publicFile: {url, data}: the seller's public file (member.json or offer.json) next to
 *   it, and what it held when it was read, or a promise of it. It stays strict: a public file
 *   that is a page or a 403 is an error, wherever it is read.
 * :param deps: The dependencies, as readJsonFile().
 * :param options: {unreachable}, as readJsonFile().
 * :return: The parsed envelope, or null when the seller has none.
 * :raises ArbiterError: As readJsonFile(), with the message of the first read.
 */
export async function readSealedFile(url, publicFile, deps, options = {}) {
  const strict = {unreachable: options.unreachable};
  const answered = async (address) => {
    try {
      await readJsonFile(address, deps, strict);
      return null;
    } catch (error) {
      return (error instanceof ArbiterError && error.answer) || null;
    }
  };
  let refusal;
  try {
    return await readJsonFile(url, deps, {missingOk: true, unreachable: options.unreachable});
  } catch (error) {
    refusal = error;
  }
  if (!(refusal instanceof ArbiterError) || !refusal.answer) {
    throw refusal;
  }
  if (refusal.answer === "gone") {
    return null;
  }
  const before = await publicFile.data;
  if (await answered(new URL(`sealed-terms-${globalThis.crypto.randomUUID()}.json`, url).href) !== refusal.answer) {
    throw refusal;
  }
  let after;
  try {
    after = await readJsonFile(publicFile.url, deps, strict);
  } catch (error) {
    throw refusal;
  }
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw refusal;
  }
  return null;
}

/**
 * Share the cap in proportion to the public quotes, to the cent. Each seller gets the
 * whole cents of their share, and the cents left over go one each to the largest
 * remainders, first in request order on a tie. The amounts add up to the cap exactly.
 *
 * :param quotes: The public quotes, in cents.
 * :param capCents: The cap, in cents, below their sum.
 * :return: The amounts, in cents.
 */
export function shareCap(quotes, capCents) {
  const total = quotes.reduce((sum, value) => sum + BigInt(value), 0n);
  const cap = BigInt(capCents);
  const amounts = [];
  const remainders = [];
  let given = 0n;
  quotes.forEach((value, index) => {
    const product = BigInt(value) * cap;
    const whole = product / total;
    amounts.push(whole);
    remainders.push({index: index, remainder: product % total});
    given += whole;
  });
  remainders.sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : (a.remainder > b.remainder ? -1 : 1)));
  for (let step = 0n; step < cap - given; step += 1n) {
    amounts[remainders[Number(step)].index] += 1n;
  }
  return amounts.map((value) => Number(value));
}

/**
 * Divide and round up, for BigInt with a positive divisor.
 *
 * :param numerator: The numerator, any sign.
 * :param divisor: The divisor, positive.
 * :return: The smallest whole number at or above numerator / divisor.
 */
function ceilDiv(numerator, divisor) {
  if (numerator >= 0n) {
    return (numerator + divisor - 1n) / divisor;
  }
  return -(-numerator / divisor);
}

/**
 * Set the price for one combination of terms (rules version 3, and version 4 unchanged).
 * Every seller gets the same discount off their public quote. Two discounts bound it,
 * each a share of the public quotes:
 *
 * - the discount the budget needs: none when the public total is within the budget,
 *   otherwise (public total - budget) / public total;
 * - the most the sellers allow: the smallest, over the sellers, of (public quote -
 *   minimum) / public quote. A minimum above the seller's own public quote counts as the
 *   public quote, which is open to anyone.
 *
 * When the budget needs more than the sellers allow, nothing works. Otherwise the discount
 * is the step (DISCOUNT_STEP_BP) nearest the point halfway between the two, among the
 * steps that lie between them; on a tie, the smaller discount. When no step lies between
 * them, the budget is shared in proportion to the public quotes (shareCap), as rules
 * version 2 did.
 *
 * To the cent: at a step, the total is the public total less the discount, rounded up to
 * the cent, shared in proportion to the public quotes (shareCap). Rounding up keeps the
 * total within the budget (the budget is whole cents) and each share at or above the
 * seller's minimum (each share is at least the whole cents of its exact value, and that
 * value is at least the minimum, a whole number of cents). Both are checked again after
 * rounding; a split that failed them would be refused, not signed.
 *
 * All arithmetic is exact (BigInt); nothing here is rounded but the cents.
 *
 * :param publicCents: Each seller's public quote, in cents, each above zero.
 * :param minimums: Each seller's minimum under these terms, in cents (minimumOf()).
 * :param capCents: The budget, in cents.
 * :return: null when the budget needs more than the sellers allow; otherwise {basis,
 *   steps, total, amounts}. basis is "public-quotes" (no discount), "halfway" (a step
 *   discount) or "budget-shared" (no step fits; the total is the budget). steps is the
 *   number of steps off, or null when the budget is shared. total and amounts are in cents.
 */
export function splitPrice(publicCents, minimums, capCents) {
  const count = BigInt(10000 / DISCOUNT_STEP_BP);
  const quotes = publicCents.map((value) => BigInt(value));
  const floors = minimums.map((value, index) => (BigInt(value) < quotes[index] ? BigInt(value) : quotes[index]));
  const total = quotes.reduce((sum, value) => sum + value, 0n);
  const cap = BigInt(capCents);
  // The discount the budget needs is need / total.
  const need = total > cap ? total - cap : 0n;
  // The most the sellers allow is room / base: the smallest share of a quote above its
  // minimum, compared exactly by cross-multiplying.
  let room = null;
  let base = null;
  quotes.forEach((quote, index) => {
    const own = quote - floors[index];
    if (room === null || own * base < room * quote) {
      room = own;
      base = quote;
    }
  });
  if (need * base > room * total) {
    return null;
  }
  // The steps that lie between the two: from the first at or above what the budget needs
  // to the last at or below what the sellers allow.
  const lowest = ceilDiv(count * need, total);
  const highest = (count * room) / base;
  let result;
  if (lowest > highest) {
    result = {basis: "budget-shared", steps: null, total: capCents, amounts: shareCap(publicCents, capCents)};
  } else {
    // Twice the halfway point, in steps, is a / b. The nearest step, a tie going to the
    // smaller, is ceil((a / b - 1) / 2).
    const a = count * (need * base + room * total);
    const b = total * base;
    let steps = ceilDiv(a - b, 2n * b);
    steps = steps < lowest ? lowest : (steps > highest ? highest : steps);
    const agreed = Number(ceilDiv(total * (count - steps), count));
    result = {
      basis: steps === 0n ? "public-quotes" : "halfway",
      steps: Number(steps),
      total: agreed,
      amounts: shareCap(publicCents, agreed),
    };
  }
  // The guarantee, checked after rounding: nobody below their minimum, the total within
  // the budget, and the amounts adding up to the total.
  const sum = result.amounts.reduce((value, amount) => value + amount, 0);
  if (sum !== result.total || result.total > capCents || result.amounts.some((amount, index) => BigInt(amount) < floors[index])) {
    return null;
  }
  return result;
}

/**
 * Add up the discounts a seller's concessions give under a set of terms, in percent.
 *
 * :param concessions: The seller's concessions by term id (terms.js, CONCESSION_FIELDS).
 * :param finish: The seller's latest ready date, from which spare days count, or null
 *   when nothing of theirs is dated (no deadline concession can apply then).
 * :param agreed: {deadline, upfrontPct, revisions, portfolio, nonRefundable}. deadline is
 *   null when the request has none; upfrontPct is null when nothing is paid upfront.
 * :return: The percentage.
 */
export function concessionPct(concessions, finish, agreed) {
  let pct = 0;
  if (concessions.deadline && agreed.deadline !== null && finish !== null
    && MemberRules.daysBetween(finish, agreed.deadline) >= concessions.deadline.minDays) {
    pct += concessions.deadline.discountPct;
  }
  if (concessions.upfront && agreed.upfrontPct !== null && agreed.upfrontPct >= concessions.upfront.minPct) {
    pct += concessions.upfront.discountPct;
  }
  if (concessions.revisions && agreed.revisions) {
    pct += concessions.revisions.discountPct;
  }
  if (concessions.portfolio && agreed.portfolio) {
    pct += concessions.portfolio.discountPct;
  }
  if (concessions.nonRefundable && agreed.nonRefundable) {
    pct += concessions.nonRefundable.discountPct;
  }
  return pct;
}

/**
 * Take a percentage off a lowest price, rounded up to the cent.
 *
 * :param base: The lowest price before concessions, in whole cents.
 * :param pct: The discounts, in percent (a whole number).
 * :return: The minimum, in cents.
 */
export function minimumFromBase(base, pct) {
  const discounted = base * (100 - pct);
  return Math.floor((discounted + 99) / 100);
}

/**
 * Work out a seller's minimum for their part under a set of terms: their lowest price,
 * less the discounts their concessions give for these terms, rounded up to the cent. With no
 * usable sealed terms it is their public price.
 *
 * :param seller: The seller (see the top of this file).
 * :param quote: The seller's quote at the agreed deadline, ok.
 * :param agreed: The agreed terms (concessionPct()).
 * :return: The minimum, in cents.
 */
export function minimumOf(seller, quote, agreed) {
  if (seller.concessions === null) {
    return quote.publicCents;
  }
  return minimumFromBase(quote.base, concessionPct(seller.concessions, quote.finish, agreed));
}

/**
 * Say which terms can change in a deal: those at least one seller lists, and the deadline
 * only when the request has one.
 *
 * :param bundle: The sellers.
 * :param deadline: The request's deadline, or null.
 * :return: A Set of term ids.
 */
export function termsThatApply(bundle, deadline) {
  const applies = new Set();
  for (const seller of bundle) {
    for (const id of seller.terms) {
      applies.add(id);
    }
  }
  if (deadline === null) {
    applies.delete("deadline");
  }
  return applies;
}

/**
 * List every combination of terms both sides allow. The first is "no change".
 *
 * :param give: What the buyer could give: {extraDays, upfrontUpToPct, revisions,
 *   portfolio, nonRefundable}.
 * :param applies: The terms that can change (termsThatApply()).
 * :return: [{extraDays, upfrontPct, revisions, portfolio, nonRefundable, changes}].
 */
export function combinations(give, applies) {
  const extensions = [0];
  if (applies.has("deadline")) {
    for (let days = DEADLINE_STEP_DAYS; days <= give.extraDays; days += DEADLINE_STEP_DAYS) {
      extensions.push(days);
    }
  }
  const upfronts = [null].concat(applies.has("upfront") ? UPFRONT_STEPS.filter((pct) => pct <= give.upfrontUpToPct) : []);
  const yesOrNo = (id) => (applies.has(id) && give[id] ? [false, true] : [false]);
  const list = [];
  for (const extraDays of extensions) {
    for (const upfrontPct of upfronts) {
      for (const revisions of yesOrNo("revisions")) {
        for (const portfolio of yesOrNo("portfolio")) {
          for (const nonRefundable of yesOrNo("nonRefundable")) {
            list.push({
              extraDays: extraDays,
              upfrontPct: upfrontPct,
              revisions: revisions,
              portfolio: portfolio,
              nonRefundable: nonRefundable,
              changes: (extraDays > 0 ? 1 : 0) + (upfrontPct !== null ? 1 : 0) + (revisions ? 1 : 0) + (portfolio ? 1 : 0) + (nonRefundable ? 1 : 0),
            });
          }
        }
      }
    }
  }
  return list;
}

/**
 * Try one combination of terms: every seller must have their part ready by the agreed
 * deadline, and the price must work for both sides (splitPrice).
 *
 * :param bundle: The sellers.
 * :param deadline: The buyer's deadline, or null.
 * :param capCents: The cap, in cents.
 * :param combo: One entry from combinations().
 * :param cache: A map for quotes already worked out, by seller index and deadline.
 * :return: The deal under these terms, or null when it does not work.
 */
function evaluate(bundle, deadline, capCents, combo, cache) {
  const agreed = deadline === null ? null : MemberRules.addDays(deadline, combo.extraDays);
  const quotes = [];
  for (let index = 0; index < bundle.length; index += 1) {
    const key = `${index}|${agreed}`;
    if (!cache.has(key)) {
      cache.set(key, bundle[index].quote(agreed));
    }
    const own = cache.get(key);
    if (!own.ok) {
      return null;
    }
    quotes.push(own);
  }
  const publicCents = quotes.map((quote) => quote.publicCents);
  const terms = {
    deadline: agreed,
    upfrontPct: combo.upfrontPct,
    revisions: combo.revisions,
    portfolio: combo.portfolio,
    nonRefundable: combo.nonRefundable,
  };
  const minimums = bundle.map((seller, index) => minimumOf(seller, quotes[index], terms));
  const price = splitPrice(publicCents, minimums, capCents);
  if (price === null) {
    return null;
  }
  return {
    combo: combo,
    deadline: agreed,
    quotes: quotes,
    publicCents: publicCents,
    amounts: price.amounts,
    total: price.total,
    basis: price.basis,
    steps: price.steps,
  };
}

/**
 * Compare two deals: fewer changed terms, then a lower total, then an earlier deadline, a
 * smaller upfront share, the usual revisions, no portfolio use and refundable payment.
 *
 * A term changes only when fewer changes give no deal, so a concession the buyer allowed
 * is never spent for nothing. Among deals with as many changes the lower total wins: at
 * the same deadline the budget needs the same discount, so a lower total comes from
 * sellers that allow more, that is, more room. Every field of the terms is compared, so
 * two different combinations never tie and the order they are tried in does not matter.
 *
 * :param a: A deal.
 * :param b: Another.
 * :return: Negative when a comes first.
 */
export function compareDeals(a, b) {
  const order = (deal) => [
    deal.combo.changes,
    deal.total,
    deal.combo.extraDays,
    deal.combo.upfrontPct === null ? 0 : deal.combo.upfrontPct,
    deal.combo.revisions ? 1 : 0,
    deal.combo.portfolio ? 1 : 0,
    deal.combo.nonRefundable ? 1 : 0,
  ];
  const left = order(a);
  const right = order(b);
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

/**
 * Find the best deal for a bundle of dated sellers, or null.
 *
 * :param bundle: The sellers.
 * :param deadline: The buyer's deadline, or null.
 * :param capCents: The cap, in cents.
 * :param give: What the buyer could give (combinations()).
 * :return: The deal, or null.
 */
export function findDeal(bundle, deadline, capCents, give) {
  const cache = new Map();
  let best = null;
  for (const combo of combinations(give, termsThatApply(bundle, deadline))) {
    const deal = evaluate(bundle, deadline, capCents, combo, cache);
    if (deal !== null && (best === null || compareDeals(deal, best) < 0)) {
      best = deal;
    }
  }
  return best;
}

/**
 * Work out which kinds of change might help after no deal. Each is tried on its own,
 * with everything else as the buyer allowed. The answer names kinds of change and parts of
 * the request, never an amount, a number of days or a percentage.
 *
 * :param bundle: The sellers.
 * :param deadline: The buyer's deadline, or null.
 * :param capCents: The cap, in cents.
 * :param give: What the buyer could give.
 * :param smaller: async () -> [{extra, bundle}]: the bundle with each part of the request
 *   left out in turn, in request order, each with the fields its hint names (such as
 *   {packageId}); bundle is null when that smaller request cannot be dated.
 * :return: [{id, ...extra}]. ids: "later-deadline", "larger-budget", "more-upfront",
 *   "one-revision-round", "portfolio", "non-refundable" and "smaller-scope", or, when none
 *   of those works alone, "several-changes" or "different" (no change tried works).
 */
export async function findHints(bundle, deadline, capCents, give, smaller) {
  const applies = termsThatApply(bundle, deadline);
  const unlimited = Number.MAX_SAFE_INTEGER;
  const later = Object.assign({}, give, {extraDays: give.extraDays + HINT_EXTRA_WEEKS * DEADLINE_STEP_DAYS});
  const tries = [];
  if (applies.has("deadline")) {
    tries.push(["later-deadline", later, capCents]);
  }
  tries.push(["larger-budget", give, unlimited]);
  if (applies.has("upfront") && give.upfrontUpToPct < 100) {
    tries.push(["more-upfront", Object.assign({}, give, {upfrontUpToPct: 100}), capCents]);
  }
  if (applies.has("revisions") && !give.revisions) {
    tries.push(["one-revision-round", Object.assign({}, give, {revisions: true}), capCents]);
  }
  if (applies.has("portfolio") && !give.portfolio) {
    tries.push(["portfolio", Object.assign({}, give, {portfolio: true}), capCents]);
  }
  if (applies.has("nonRefundable") && !give.nonRefundable) {
    tries.push(["non-refundable", Object.assign({}, give, {nonRefundable: true}), capCents]);
  }
  const hints = [];
  for (const [id, canGive, cap] of tries) {
    if (findDeal(bundle, deadline, cap, canGive) !== null) {
      hints.push({id: id});
    }
  }
  for (const candidate of await smaller()) {
    if (candidate.bundle !== null && findDeal(candidate.bundle, deadline, capCents, give) !== null) {
      hints.push(Object.assign({id: "smaller-scope"}, candidate.extra));
    }
  }
  if (!hints.length) {
    const everything = {
      extraDays: later.extraDays,
      upfrontUpToPct: 100,
      revisions: true,
      portfolio: true,
      nonRefundable: true,
    };
    hints.push({id: findDeal(bundle, deadline, unlimited, everything) !== null ? "several-changes" : "different"});
  }
  return hints;
}

/**
 * Write a digest as hex.
 *
 * :param buffer: The digest.
 * :return: Lowercase hex.
 */
function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Work out the key the attempt limit counts under: the caller, the sellers (by id) and
 * the kinds of work or items they are asked for. Sizes, quantities, the deadline, the cap
 * and the allowances are left out, so a request that changes them is under the same key,
 * and counts as another attempt there unless it is a repeat (the fingerprint). A Guild
 * Street member is keyed by handle and package kind on both endpoints, so moving a
 * question between POST /settle and POST /deal buys no extra one.
 *
 * :param caller: Who is asking, such as the client's address.
 * :param ids: The sellers' ids (members' handles; offers as "offer:<id>").
 * :param kinds: The kinds the members take and the items the offers sell
 *   ("offer:<id>:<item>").
 * :param subtle: SubtleCrypto.
 * :return: The key, a hex digest.
 */
export async function attemptKey(caller, ids, kinds, subtle) {
  const text = canonicalJson({
    caller: String(caller),
    handles: [...ids].sort(),
    kinds: [...kinds].sort(),
  });
  return hex(await subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/**
 * The secret attempt fingerprints are keyed with when deps gives none: made once for this
 * process, never written anywhere. It lives as long as the in-memory counter does.
 */
let processAttemptSecret = null;

/**
 * Return the secret to key attempt fingerprints with.
 *
 * :param deps: The core's dependencies; deps.attemptSecret, when given, is at least 32 bytes.
 * :return: The secret, as bytes.
 */
export function attemptSecretOf(deps) {
  if (deps.attemptSecret !== undefined) {
    if (!(deps.attemptSecret instanceof Uint8Array) || deps.attemptSecret.length < 32) {
      throw new Error("deps.attemptSecret must be at least 32 random bytes.");
    }
    return deps.attemptSecret;
  }
  if (processAttemptSecret === null) {
    processAttemptSecret = globalThis.crypto.getRandomValues(new Uint8Array(32));
  }
  return processAttemptSecret;
}

/**
 * Work out a keyed hash (HMAC-SHA-256) of a JSON value: a request's fingerprint for the
 * attempt limits. The hash is keyed with a secret only the arbiter holds, so the
 * counter's record cannot be turned back into a cap or a deadline by hashing guesses.
 *
 * :param value: The value, written as canonical JSON.
 * :param secret: The secret, as bytes.
 * :param subtle: SubtleCrypto.
 * :return: The fingerprint, a hex digest.
 */
export async function keyedFingerprint(value, secret, subtle) {
  const key = await subtle.importKey("raw", secret, {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return hex(await subtle.sign("HMAC", key, new TextEncoder().encode(canonicalJson(value))));
}

/**
 * Say whether every seller in a deal is a sample: an offer.json or a Guild Street
 * member.json with "sample": true (made up for a demo).
 *
 * No longer used to decide the limits (since T52): guardedSeller() below does, and a
 * request of samples only is one case of a request with no guarded seller. It is kept
 * because deal.js exports it and the tests read it.
 *
 * :param sellers: The loaded sellers (or members): each with data.sample.
 * :return: True when all are samples.
 */
export function sampleOnly(sellers) {
  return sellers.length > 0 && sellers.every((seller) => seller.data.sample === true);
}

/**
 * Say whether the limits on different questions guard a seller: a seller that is not a
 * sample ("sample": true in its own offer.json or member.json) and whose sealed terms
 * open with this arbiter's key. The same test serves an offer and a Guild Street member,
 * on POST /deal and POST /settle alike: both loaders give terms as the opened terms, or
 * null when the seller published none or sealed them to another arbiter's key.
 *
 * Only such a seller has a private value an answer can depend on. With no sealed terms
 * here nothing comes off a seller's public prices (minimumOf: the floor is the public quote), so
 * asking about it again and again finds nothing the public files do not say, and a
 * sample's terms are made up. Whether a seller's terms are sealed here is public already
 * (each receipt's sealedTerms, and POST /check-seller), so being exempt tells nothing new.
 * When a seller later seals its terms to this arbiter, its files change and from then on
 * it is guarded.
 *
 * A seller whose terms were not read as null (an unexpected shape) is guarded: the limits
 * fail closed.
 *
 * :param seller: The loaded seller or member: {data, terms}.
 * :return: True when the limits on different questions guard it.
 */
export function guardedSeller(seller) {
  return seller.data.sample !== true && seller.terms !== null;
}

/**
 * The keys one caller's questions about one guarded seller are counted under
 * (deps.callerSellerAttempts). A question counts under both, and either can refuse it.
 *
 * - What the seller is: its kind, its id and its opened terms. The id is bound into the
 *   sealed envelope (sealed-terms.js), so nobody but the seller can give the same terms
 *   another id, and a copy of the seller's files at another address opens to the same id and
 *   terms: the same count. The id alone would not do. Ids are chosen freely, so two sellers
 *   who chose the same one would share a count, and a made-up seller could use it up. The
 *   envelope's own text would not do either: the same bytes can be written in more than one
 *   way. Terms come in only through a keyed hash, as they do in the fingerprint.
 * - Where the seller is: its address, spelled one way (placeOf()). It holds when the seller
 *   itself takes a new id or seals new terms, so what a buyer learned before still counts.
 *
 * A seller that moves to a new address with a new id is a new seller.
 *
 * :param caller: Who is asking.
 * :param seller: The loaded seller or member: {site, data, terms}.
 * :param id: Its kind and id, such as "offer:harbor-inn" or "member:mina".
 * :param secret: The secret, as bytes (attemptSecretOf()).
 * :param subtle: SubtleCrypto.
 * :return: The two keys, hex digests.
 */
export async function sellerCountKeys(caller, seller, id, secret, subtle) {
  return Promise.all([
    keyedFingerprint({caller: String(caller), seller: id, terms: seller.terms}, secret, subtle),
    keyedFingerprint({caller: String(caller), place: placeOf(seller.site)}, secret, subtle),
  ]);
}

/**
 * Spell a seller's address one way: the host without the dot a full name may end with, no
 * empty path steps and no needless escapes. URL has already put the scheme and the host in
 * lower case and dropped the scheme's own port. "www." is another host, and may be another
 * site.
 *
 * :param site: An address from normaliseSite().
 * :return: The address, without its scheme: http and https of one host are one place.
 */
export function placeOf(site) {
  const url = new URL(site);
  let path = url.pathname.replace(/\/{2,}/g, "/");
  try {
    path = encodeURI(decodeURI(path));
  } catch (error) {
    // Not valid escapes: kept as written.
  }
  return `${url.hostname.replace(/\.+$/, "")}${url.port ? `:${url.port}` : ""}${path}`;
}

/**
 * How many questions a request is about one seller: one, and one more for every
 * PARTS_PER_QUESTION parts of other sellers past the first ones (policy.js says why). Known
 * before the search, so being refused tells nothing about the answer.
 *
 * :param parts: How many items or packages of the other sellers the request holds.
 * :return: The questions, at least 1.
 */
export function questionsIn(parts) {
  return Math.max(1, Math.ceil(parts / PARTS_PER_QUESTION));
}

/**
 * Take every limit a settlement counts towards, in order, just before the deal search:
 * only a request that passed every check gets here.
 *
 * 1. The global hourly limit (deps.globalAttempts), each guarded seller's daily limit on
 *    different questions from all callers (deps.sellerAttempts) and this caller's own on
 *    each guarded seller (deps.callerSellerAttempts) are looked at first, so a request they
 *    refuse uses up nothing.
 * 2. The per-address limit (deps.callerAttempts), then the limit on different questions
 *    for this caller, these sellers and these kinds of work (deps.attempts).
 * 3. Then the global and per-seller counts are taken.
 *
 * Each optional counter is used only when deps gives it.
 *
 * The three limits on different questions guard sealed terms, so they look only at the
 * sellers marked guarded (guardedSeller(): not a sample, and sealed terms that open with
 * this arbiter's key).
 *
 * - The per-address limit (deps.attempts) is decided per request: it is taken when at
 *   least one seller in the request is guarded, and then for the whole request, whoever
 *   else is in it. An answer and every no-deal hint are worked out from the request's
 *   sellers only (a hint's smaller bundle is always a part of them), so a request with no
 *   guarded seller depends on public files and made-up terms only, and is not held to it.
 *   It has to cover the whole request when one seller is guarded: the hint that leaves out
 *   a seller with no sealed terms (for example JP's front end, when JP takes that package
 *   alone) is worked out from the other sellers' sealed terms alone, so asking about a
 *   team with one unsealed member, budget by budget, would otherwise probe the rest.
 * - The per-seller limit (deps.sellerAttempts) is decided per seller: only a guarded
 *   seller has a count, and a sample or a seller with no sealed terms here is never
 *   counted, even in a request with a guarded seller. Its purpose, to stop a prober who
 *   uses many addresses, is served by the guarded seller's own count. So nobody can use up
 *   a demo, or a public-price seller, for others.
 * - This caller's limit on one seller (deps.callerSellerAttempts) is decided per seller
 *   too. deps.attempts has a new key for every new set of sellers, so a throwaway seller
 *   added to the request would start it again; this one stays with the guarded seller
 *   (sellerCountKeys()).
 *
 * The global limit and the per-address hourly limit apply to every request (and the
 * per-host fetch limit, elsewhere).
 *
 * What is left of the per-caller limits is written into options.report when it is given,
 * for the server's Tally-Attempts header (server.mjs): report.address once the per-address
 * hourly limit is taken, and, only for a request with a guarded seller, report.team once
 * the limit on different questions about these sellers is taken and report.seller for the
 * guarded seller this caller has the fewest questions left for. Each is {left, limit,
 * hours}: left is 0 when that limit refused, and hours is the counter's window in whole
 * hours (null when it is not). A counter without a whole-number limit is not reported. It
 * is never part of the signed receipt.
 *
 * :param deps: {attempts, callerAttempts, sellerAttempts, callerSellerAttempts,
 *   globalAttempts}.
 * :param options: {caller, nowMs, key, fingerprint, sellers: [{key, name, guarded, counts,
 *   questions}], tooMany, report}. tooMany(retryAt) is the message when the caller's
 *   question limit refuses. A seller without guarded: false is guarded. counts are its
 *   sellerCountKeys() and questions how many this request is about it (questionsIn()).
 *   report is optional: an object this fills as above.
 * :raises ArbiterError: 503 too-busy, 429 seller-limit or 429 too-many-attempts, each with
 *   retryAt.
 */
export async function takeAttempts(deps, options) {
  const nowMs = options.nowMs;
  const at = (allowance) => new Date(allowance.retryAt).toISOString();
  const busy = (allowance) => new ArbiterError(503, "too-busy", `The arbiter has settled as many deals as it takes in an hour. Nothing was decided. Try again after ${at(allowance)}.`, {retryAt: at(allowance)});
  const sellerFull = (allowance, name) => new ArbiterError(429, "seller-limit", `${name} has been asked as many different questions today as the arbiter allows for one seller, from all callers together. Sending one of those requests again still gets its answer. Try a new one after ${at(allowance)}.`, {retryAt: at(allowance)});
  const guarded = (options.sellers || []).filter((seller) => seller.guarded !== false);
  const report = (name, counter, allowance) => {
    if (options.report && typeof options.report === "object" && counter && Number.isInteger(counter.limit)) {
      const hours = Number(counter.windowMs) / 3600000;
      options.report[name] = {
        left: allowance.allowed ? Math.max(0, allowance.remaining) : 0,
        limit: counter.limit,
        hours: Number.isInteger(hours) && hours > 0 ? hours : null,
      };
    }
  };
  if (deps.globalAttempts) {
    const allowance = await deps.globalAttempts.peek("all", nowMs);
    if (!allowance.allowed) {
      throw busy(allowance);
    }
  }
  if (deps.sellerAttempts) {
    for (const seller of guarded) {
      const allowance = await deps.sellerAttempts.peek(seller.key, nowMs, options.fingerprint);
      if (!allowance.allowed) {
        throw sellerFull(allowance, seller.name);
      }
    }
  }
  // This caller's own questions about each guarded seller. One request can hold several
  // (questionsIn()): it is refused when fewer are left, and a repeat is always answered.
  const ownFull = (allowance, seller) => {
    const counter = deps.callerSellerAttempts;
    const what = seller.questions > 1 ? `This request holds enough parts of other sellers to count as ${seller.questions} questions about ${seller.name}, and ${seller.name}` : seller.name;
    return new ArbiterError(429, "too-many-attempts", `${what} is asked at most ${counter.limit} different questions from one address in ${counter.windowMs / 3600000} hours, whoever else is in the deal. Sending one of those requests again still gets its answer. Try a new one after ${at(allowance)}.`, {retryAt: at(allowance)});
  };
  const own = deps.callerSellerAttempts ? guarded.flatMap((seller) => (seller.counts || []).map((key) => ({seller: seller, key: key, questions: seller.questions || 1}))) : [];
  const reportOwn = (allowance) => {
    const seen = options.report && options.report.seller;
    if (!seen || allowance.remaining < seen.left) {
      report("seller", deps.callerSellerAttempts, {allowed: true, remaining: allowance.remaining});
    }
  };
  for (const {seller, key, questions} of own) {
    const allowance = await deps.callerSellerAttempts.peek(key, nowMs, options.fingerprint, questions);
    if (!allowance.allowed) {
      reportOwn(allowance);
      throw ownFull(allowance, seller);
    }
  }
  if (deps.callerAttempts) {
    // The per-address limit counts only a request that got this far: every check passed
    // and the deal search is next. A malformed or refused request is not counted here.
    const allowance = await deps.callerAttempts.take(`caller:${options.caller}`, nowMs);
    report("address", deps.callerAttempts, allowance);
    if (!allowance.allowed) {
      throw new ArbiterError(429, "too-many-attempts", `Too many settlements from this address. Try again after ${at(allowance)}.`, {retryAt: at(allowance)});
    }
  }
  if (guarded.length > 0) {
    const attempt = await deps.attempts.take(options.key, nowMs, options.fingerprint);
    report("team", deps.attempts, attempt);
    if (!attempt.allowed) {
      throw new ArbiterError(429, "too-many-attempts", options.tooMany(at(attempt)), {retryAt: at(attempt)});
    }
  }
  for (const {seller, key, questions} of own) {
    const allowance = await deps.callerSellerAttempts.take(key, nowMs, options.fingerprint, questions);
    reportOwn(allowance);
    if (!allowance.allowed) {
      throw ownFull(allowance, seller);
    }
  }
  if (deps.globalAttempts) {
    const allowance = await deps.globalAttempts.take("all", nowMs);
    if (!allowance.allowed) {
      throw busy(allowance);
    }
  }
  if (deps.sellerAttempts) {
    for (const seller of guarded) {
      const allowance = await deps.sellerAttempts.take(seller.key, nowMs, options.fingerprint);
      if (!allowance.allowed) {
        throw sellerFull(allowance, seller.name);
      }
    }
  }
}
