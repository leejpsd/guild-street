// POST /settle: settle one set of terms for a Guild Street team, or say there is no deal,
// with receipt guild-arbiter-receipt/3 (rules version 3).
//
// settle(request, deps, context) is pure apart from what deps gives it: the clock
// (deps.now), the network (deps.fetchJson), the keys (deps.keys) and the attempt counters
// (deps.attempts, and deps.callerAttempts, deps.sellerAttempts and deps.globalAttempts
// when given), and the secret the attempt fingerprints are keyed with (deps.attemptSecret,
// or one made for this process). It runs the same in Node, in a worker or in a test. The
// HTTP adapter is server.mjs; the rules in plain words are in policy.js (GET /rules).
//
// The limits on different questions guard sealed terms (core.js, guardedSeller and
// takeAttempts). A team with no member that is both real and sealed to this arbiter (every
// member a sample, or with no sealed terms here) is not held to the per-address limit, and
// only such a member is counted towards the per-seller limit. One such member on the team
// brings the per-address limit back for the whole team.
//
// It fetches each member's public data and sealed terms from the member's own site, works
// out every quote itself with the member sites' rules module, and never uses a price,
// hours or date from the request other than the deadline.
//
// The search, the price, the hints and the attempt fingerprints are the core's (core.js),
// shared with POST /deal (deal.js); a member is read, checked and dated by
// sellers/member.js on both endpoints. This file keeps what is a Guild team's own: the
// team request (scope, follows, notCovered, team) and receipt /3, which stay byte for
// byte as they were before the core moved out (settle.test.mjs pins them).
//
// Rules version 2 (docs/08-member-reply-protocol.md, sections 6 and 7): each package is
// quoted on its own, and the team is dated once by the shared scheduler (schedule.js, the
// file Guild Street's board runs too), from the request's "follows" and each member's own
// "startsAfter". Packages nobody on the team takes are listed in "notCovered" and add no
// money, hours or dates. A v1 request (no label, follows or notCovered) is still valid.
//
// Rules version 3 keeps all of that and changes only the price (splitPrice): every member
// gets the same discount off their public quote, set at the public step nearest the point
// halfway between the discount the budget needs and the most the team's own terms allow.
// Version 2 shared the budget whenever it was under the public total, so the total was the
// budget and the client kept none of the room.
import {
  ArbiterError,
  attemptKey,
  attemptSecretOf,
  bad,
  checkDeadline,
  combinations as coreCombinations,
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
  shareCap,
  splitPrice,
  takeAttempts,
} from "./core.js";
import { receiptId, signReceipt } from "./receipt.js";
import { MemberRules } from "./rules.js";
import {
  checkConditions,
  checkPublicQuotes,
  kindLabel,
  loadMember,
  memberPackages,
  memberSeller,
  minimumCents,
  paymentNote,
  planError,
  planMembers,
  withSteps,
} from "./sellers/member.js";
import { MEMBER_TERMS } from "./terms.js";
import { RECEIPT_FORMAT } from "./verify.js";
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_HOURS,
  DISCOUNT_STEP_BP,
  DISCOUNT_STEP_PCT,
  MAX_CONDITIONS,
  MAX_EXTRA_DAYS,
  MAX_LABEL,
  MAX_RULE,
  MAX_SCOPE,
  MAX_TEAM,
  RECEIPT_NOTE,
  RULES_VERSION,
  TERM_IDS,
} from "./policy.js";

export { ArbiterError, isLabel, minimumCents, normaliseSite, shareCap, splitPrice };

/**
 * Check the member's rules a request gives with a package: by shape here, and against the
 * member's own page once it is read (sellers/member.js, checkConditions()).
 *
 * :param list: The package's "conditions", or undefined.
 * :param packageId: The package's id.
 * :return: The rules, empty when none.
 * :raises ArbiterError: 400 when it is malformed. The message never repeats a rule.
 */
function parseConditions(list, packageId) {
  if (list === undefined || list === null) {
    return [];
  }
  const usable = (rule) => typeof rule === "string" && rule.trim() !== "" && rule.length <= MAX_RULE && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(rule);
  if (!Array.isArray(list) || list.length > MAX_CONDITIONS || !list.every(usable) || new Set(list).size !== list.length) {
    throw bad(`"conditions" on ${packageId} must list at most ${MAX_CONDITIONS} of the member's working rules, each once, on one line of at most ${MAX_RULE} characters.`);
  }
  return [...list];
}

/**
 * Check the scope: each package's kind, size, optional label, optional follows and optional
 * conditions.
 *
 * :param list: The request's scope.
 * :return: [{packageId, size, label, follows, conditions}], label and follows null when not given,
 *   conditions a list.
 * :raises ArbiterError: 400 for anything malformed, a package that follows itself or
 *   one not in the scope, and packages that wait for each other through follows alone.
 */
function parseScope(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_SCOPE) {
    throw bad(`"scope" must list 1 to ${MAX_SCOPE} packages.`);
  }
  const scope = [];
  for (const item of list) {
    if (!isObject(item) || !MemberRules.PACKAGE_IDS.includes(item.packageId) || !MemberRules.SIZES.includes(item.size)) {
      throw bad(`Each scope package needs a packageId (${MemberRules.PACKAGE_IDS.join(", ")}) and a size (${MemberRules.SIZES.join(", ")}).`);
    }
    if (scope.some((other) => other.packageId === item.packageId)) {
      throw bad(`"scope" lists ${item.packageId} twice.`);
    }
    const label = item.label === undefined ? null : item.label;
    if (label !== null && !isLabel(label)) {
      throw bad(`The label of ${item.packageId} must be 1 to ${MAX_LABEL} characters on one line, with no digit and no currency sign.`);
    }
    const follows = item.follows === undefined ? null : item.follows;
    scope.push({packageId: item.packageId, size: item.size, label: label, follows: follows, conditions: parseConditions(item.conditions, item.packageId)});
  }
  for (const item of scope) {
    if (item.follows !== null && (item.follows === item.packageId || !scope.some((other) => other.packageId === item.follows))) {
      throw bad(`"follows" on ${item.packageId} must be the kind of another package in the scope, or null.`);
    }
  }
  // Each package follows at most one other, so a loop is a walk that comes back.
  for (const item of scope) {
    const seen = [item.packageId];
    let current = item;
    while (current.follows !== null) {
      if (seen.includes(current.follows)) {
        const loop = seen.slice(seen.indexOf(current.follows));
        throw bad(`"follows" makes ${MemberRules.listText(loop)} wait for each other.`);
      }
      seen.push(current.follows);
      current = scope.find((other) => other.packageId === current.follows);
    }
  }
  return scope;
}

/**
 * Check the request and keep only the fields the arbiter uses. Other fields, such as a
 * price, hours or dates the caller worked out, are dropped unread.
 *
 * :param input: The parsed request body.
 * :param nowMs: The time.
 * :return: {scope, notCovered, deadline, nonce, team, cap: {cents, currency}, canGive}.
 *   nonce is null when not given. Each team entry's packages are the scope's own entries.
 * :raises ArbiterError: 400 for anything malformed.
 */
export function parseRequest(input, nowMs) {
  if (!isObject(input)) {
    throw bad("The request must be a JSON object with scope, deadline, team and mandate.");
  }
  const scope = parseScope(input.scope);
  const notCovered = input.notCovered === undefined ? [] : input.notCovered;
  if (!Array.isArray(notCovered) || new Set(notCovered).size !== notCovered.length
    || notCovered.some((id) => !scope.some((item) => item.packageId === id))) {
    throw bad("\"notCovered\" must list package ids from the scope, once each.");
  }
  checkDeadline(input.deadline, nowMs);
  if (!Array.isArray(input.team) || input.team.length < 1 || input.team.length > MAX_TEAM) {
    throw bad(`"team" must list 1 to ${MAX_TEAM} members.`);
  }
  const team = [];
  const assigned = new Set();
  for (const entry of input.team) {
    if (!isObject(entry) || typeof entry.site !== "string" || !Array.isArray(entry.packages) || !entry.packages.length) {
      throw bad("Each team member needs a site address and the packages they take.");
    }
    const site = normaliseSite(entry.site);
    if (team.some((other) => other.site === site)) {
      throw bad(`"team" lists ${site} twice.`);
    }
    const packages = [];
    for (const packageId of entry.packages) {
      const item = scope.find((candidate) => candidate.packageId === packageId);
      if (!item) {
        throw bad(`The team takes "${packageId}", which is not in the scope.`);
      }
      if (assigned.has(packageId)) {
        throw bad(`More than one member takes ${packageId}.`);
      }
      if (notCovered.includes(packageId)) {
        throw bad(`${packageId} is listed in "notCovered", and a member takes it.`);
      }
      assigned.add(packageId);
      packages.push(item);
    }
    team.push({site: site, packages: packages});
  }
  for (const item of scope) {
    if (item.conditions.length && notCovered.includes(item.packageId)) {
      throw bad(`${item.packageId} is listed in "notCovered", so no member's rule goes with it.`);
    }
    if (!assigned.has(item.packageId) && !notCovered.includes(item.packageId)) {
      throw bad(`Nobody on the team takes ${item.packageId}. List it in "notCovered" to settle without it.`);
    }
  }
  if (!assigned.size) {
    throw bad("The team must take at least one package.");
  }
  return {
    scope: scope,
    notCovered: [...notCovered],
    deadline: input.deadline,
    nonce: parseNonce(input.nonce),
    team: team,
    ...parseMandate(input.mandate),
  };
}

/**
 * Check the client's private mandate.
 *
 * :param mandate: {budgetCap: {amount, currency}, canGive: {extraDays, upfrontUpToPct,
 *   oneRevisionRound, showInPortfolio}}. Everything in canGive is optional.
 * :return: {cap: {cents, currency}, canGive}.
 * :raises ArbiterError: 400 when it is malformed. The message never repeats a value.
 */
function parseMandate(mandate) {
  const cap = parseCap(mandate);
  const give = mandate.canGive === undefined ? {} : mandate.canGive;
  if (!isObject(give)) {
    throw bad("\"canGive\" must be an object.");
  }
  const canGive = {
    extraDays: give.extraDays === undefined ? 0 : give.extraDays,
    upfrontUpToPct: give.upfrontUpToPct === undefined ? 0 : give.upfrontUpToPct,
    oneRevisionRound: give.oneRevisionRound === undefined ? false : give.oneRevisionRound,
    showInPortfolio: give.showInPortfolio === undefined ? false : give.showInPortfolio,
  };
  if (!Number.isInteger(canGive.extraDays) || canGive.extraDays < 0 || canGive.extraDays > MAX_EXTRA_DAYS) {
    throw bad(`"canGive.extraDays" must be a whole number from 0 to ${MAX_EXTRA_DAYS}.`);
  }
  if (!Number.isInteger(canGive.upfrontUpToPct) || canGive.upfrontUpToPct < 0 || canGive.upfrontUpToPct > 100) {
    throw bad("\"canGive.upfrontUpToPct\" must be a whole number from 0 to 100.");
  }
  if (typeof canGive.oneRevisionRound !== "boolean" || typeof canGive.showInPortfolio !== "boolean") {
    throw bad("\"canGive.oneRevisionRound\" and \"canGive.showInPortfolio\" must be true or false.");
  }
  return {
    cap: cap,
    canGive: canGive,
  };
}

/**
 * Read a Guild team's allowances as the core's (core.js, combinations).
 *
 * :param canGive: {extraDays, upfrontUpToPct, oneRevisionRound, showInPortfolio}.
 * :return: {extraDays, upfrontUpToPct, revisions, portfolio, nonRefundable}.
 */
function allowancesOf(canGive) {
  return {
    extraDays: canGive.extraDays,
    upfrontUpToPct: canGive.upfrontUpToPct,
    revisions: canGive.oneRevisionRound,
    portfolio: canGive.showInPortfolio,
    nonRefundable: false,
  };
}

/**
 * List every combination of terms both sides allow for a Guild team, in rules version
 * 3's own shape. The first is "no change".
 *
 * :param canGive: What the client could give: {extraDays, upfrontUpToPct,
 *   oneRevisionRound, showInPortfolio}.
 * :return: [{extraDays, upfrontPct, oneRevisionRound, showInPortfolio, changes}].
 */
export function combinations(canGive) {
  return coreCombinations(allowancesOf(canGive), new Set(MEMBER_TERMS)).map((combo) => ({
    extraDays: combo.extraDays,
    upfrontPct: combo.upfrontPct,
    oneRevisionRound: combo.revisions,
    showInPortfolio: combo.portfolio,
    changes: combo.changes,
  }));
}

/**
 * Build the team the search works with.
 *
 * :param members: The loaded members.
 * :param without: A package id to leave out, or null.
 * :return: [{member, packages}], without members left with nothing.
 */
function teamOf(members, without) {
  const team = [];
  for (const member of members) {
    const packages = member.packages.filter((item) => item.packageId !== without);
    if (packages.length) {
      team.push({member: member, packages: packages});
    }
  }
  return team;
}

/**
 * Date a team once with the shared scheduler (schedule.js), from the scope's order and
 * follows and each member's own start rules.
 *
 * :param team: [{member, packages}] from teamOf().
 * :param request: The parsed request.
 * :param nowMs: The time.
 * :param without: A package id left out of the job, or null. A package that followed it,
 *   or that a member's rule starts after it, no longer waits for it.
 * :return: The plan: {ok: true, order, steps, finish} or {ok: false, code, kinds, ...}.
 */
async function planTeam(team, request, nowMs, without = null) {
  const taken = new Set(team.flatMap((entry) => entry.packages.map((item) => item.packageId)));
  const packages = request.scope
    .filter((item) => taken.has(item.packageId))
    .map((item) => ({kind: item.packageId, size: item.size, label: item.label, follows: item.follows === without ? null : item.follows}));
  return planMembers(team, packages, request.notCovered, nowMs);
}

/**
 * Say which kind the request says a package follows.
 *
 * :param request: The parsed request.
 * :return: (kind) -> the kind it follows, or null.
 */
function followsIn(request) {
  return (kind) => {
    const item = request.scope.find((entry) => entry.packageId === kind);
    return item ? item.follows : null;
  };
}

/**
 * Make a dated team the core's sellers.
 *
 * :param team: [{member, packages, steps}], from withSteps().
 * :param nowMs: The time.
 * :return: The sellers.
 */
function bundleOf(team, nowMs) {
  return team.map((entry) => memberSeller(entry, nowMs));
}

/**
 * The hints after no deal, in the order they are listed.
 */
const HINT_TEXTS = {
  "later-deadline": "A later deadline might make a deal possible.",
  "larger-budget": "A larger budget might make a deal possible.",
  "more-upfront": "Paying a larger share upfront might make a deal possible.",
  "one-revision-round": "Accepting one round of revisions might make a deal possible.",
  "portfolio": "Letting the members show this work in their portfolios might make a deal possible.",
  "smaller-scope": "Leaving out the {label} package might make a deal possible.",
  "several-changes": "No single change would do it, but several together might: a later deadline, a larger budget and more of the terms above.",
  "different-team": "No change the arbiter tried would make a deal with this team. Another team might.",
};

/**
 * Work out which kinds of change might help after no deal (core.js, findHints). Leaving
 * out a package dates the team again without it, so a package that waited for it no
 * longer waits. The answer names kinds of change and packages, never an amount, a number
 * of days or a percentage.
 *
 * :param members: The loaded members.
 * :param request: The parsed request.
 * :param team: The dated team, [{member, packages, steps}].
 * :param nowMs: The time.
 * :return: [{id, text}] and, for a smaller scope, packageId.
 */
async function hintsFor(members, request, team, nowMs) {
  const smaller = async () => {
    const covered = request.scope.filter((item) => !request.notCovered.includes(item.packageId));
    const list = [];
    if (covered.length > 1) {
      for (const item of covered) {
        const rest = teamOf(members, item.packageId);
        const plan = await planTeam(rest, request, nowMs, item.packageId);
        list.push({extra: {packageId: item.packageId}, bundle: plan.ok ? bundleOf(withSteps(rest, plan), nowMs) : null});
      }
    }
    return list;
  };
  const found = await findHints(bundleOf(team, nowMs), request.deadline, request.cap.cents, allowancesOf(request.canGive), smaller);
  return found.map((hint) => {
    if (hint.id === "smaller-scope") {
      return {id: hint.id, packageId: hint.packageId, text: HINT_TEXTS["smaller-scope"].replace("{label}", kindLabel(hint.packageId))};
    }
    const id = hint.id === "different" ? "different-team" : hint.id;
    return {id: id, text: HINT_TEXTS[id]};
  });
}

/**
 * Describe the agreed terms.
 *
 * :param deal: The deal.
 * :param members: The loaded members: a rule of theirs on payment can stand beside an upfront share.
 * :param requested: The client's deadline.
 * :return: {changed, deadline, upfront, revisions, portfolio}. deadline also gives the
 *   requested date, so a page can show what changed.
 */
function termsOf(deal, members, requested) {
  const combo = deal.combo;
  const usual = "As each member's own terms say.";
  const changed = {
    deadline: combo.extraDays > 0,
    upfront: combo.upfrontPct !== null,
    revisions: combo.revisions,
    portfolio: combo.portfolio,
  };
  return {
    changed: TERM_IDS.filter((id) => changed[id]),
    deadline: Object.assign({changed: changed.deadline}, MemberRules.day(deal.deadline), {requested: MemberRules.day(requested)}),
    upfront: changed.upfront
      ? {changed: true, pct: combo.upfrontPct, text: `${combo.upfrontPct}% of each member's amount is paid before work starts.${paymentNote(members, combo.upfrontPct)}`}
      : {changed: false, text: usual},
    revisions: changed.revisions
      ? {changed: true, text: "One round of revisions."}
      : {changed: false, text: usual},
    portfolio: changed.portfolio
      ? {changed: true, text: "Members may show this work in their portfolios."}
      : {changed: false, text: "Not agreed: members ask before showing this work."},
  };
}

/**
 * Describe how the price was set, for the receipt: the discount off every public quote, the
 * step it moves in, and a sentence. The sentence names no limit: only the step, the
 * discount, and the members whose sites have no terms sealed for this arbiter (the receipt
 * already gives each one's sealedTerms).
 *
 * :param deal: The deal.
 * :param members: The loaded members, in team order.
 * :return: {pct, stepPct, text}. pct is the discount in percent, 0 at the public quotes,
 *   or null when no step fitted and the budget was shared.
 */
function discountOf(deal, members) {
  const step = `${DISCOUNT_STEP_PCT}%`;
  const between = "the discount the budget needed and the most the team's own terms allow";
  if (deal.basis === "budget-shared") {
    return {
      pct: null,
      stepPct: DISCOUNT_STEP_PCT,
      text: `No ${step} step lies between ${between}, so the budget is shared in proportion to the public quotes: every member takes the same share off.`,
    };
  }
  const pct = (deal.steps * DISCOUNT_STEP_BP) / 100;
  if (deal.basis === "public-quotes") {
    // A fact of the site, not what the person would accept: nobody asked them.
    const open = members.filter((member) => member.terms === null).map((member) => `${MemberRules.shortName(member.data)}'s`);
    const price = members.length === 1 ? "the public quote is the price" : "the public quotes are the price";
    const text = open.length
      ? `At the public quotes: ${MemberRules.listText(open)} ${open.length === 1 ? "site has" : "sites have"} no terms sealed for Tally House, so ${price}.`
      : `At the public quotes: halfway between ${between} rounds to no discount, in steps of ${step}.`;
    return {pct: pct, stepPct: DISCOUNT_STEP_PCT, text: text};
  }
  return {
    pct: pct,
    stepPct: DISCOUNT_STEP_PCT,
    text: `Settled halfway between ${between}, in steps of ${step}: ${pct}% off every public quote.`,
  };
}

/**
 * Describe a member for the receipt, with public facts only.
 *
 * :param member: The loaded member.
 * :return: {site, handle, name, sample, sealedTerms}.
 */
function memberHeader(member) {
  return {
    site: member.site,
    handle: member.data.handle,
    name: member.data.name,
    sample: member.data.sample,
    sealedTerms: member.sealed,
  };
}

/**
 * Describe a member's part of a deal: each package, then the member's totals and agreed
 * amount.
 *
 * :param member: The loaded member.
 * :param parts: [{step, quote}], one per package.
 * :param publicCents: The member's public quote, in cents.
 * :param amountCents: The member's agreed amount, in cents.
 * :param currency: The currency.
 * :return: The receipt's entry for the member.
 */
function memberDeal(member, parts, publicCents, amountCents, currency) {
  return Object.assign(memberHeader(member), memberPackages(parts, currency), {
    publicQuote: money(publicCents, currency),
    amount: money(amountCents, currency),
  });
}

/**
 * Work out a request's fingerprint for the attempt limit: a keyed hash (HMAC-SHA-256) of
 * everything the answer depends on. That is the whole request as the arbiter read it
 * (scope with sizes, labels and order, notCovered, deadline, team, cap and allowances),
 * each member's public data and opened private terms as read this time, and the dates the
 * rules count from (each member's today and the earliest today on Earth). Two requests
 * with one fingerprint get the same answer, so a repeat tells the caller nothing new and
 * is not counted. When a member's files change, or a new day begins for any of them, the
 * same request is a new question and counts again. The request's nonce is left out: a new
 * nonce does not make a new question. So are the conditions it gives: they are the member's public
 * words, copied into the receipt, and no figure or term depends on them.
 *
 * The hash is keyed with a secret only the arbiter holds, so the counter's record cannot
 * be turned back into a cap or a deadline by hashing guesses.
 *
 * :param request: The parsed request (parseRequest()).
 * :param members: The loaded members.
 * :param nowMs: The time.
 * :param secret: The secret, as bytes.
 * :param subtle: SubtleCrypto.
 * :return: The fingerprint, a hex digest.
 */
export async function requestFingerprint(request, members, nowMs, secret, subtle) {
  return keyedFingerprint({
    request: {
      scope: request.scope.map((item) => ({packageId: item.packageId, size: item.size, label: item.label, follows: item.follows === undefined ? null : item.follows})),
      notCovered: [...request.notCovered],
      deadline: request.deadline,
      team: request.team.map((entry) => ({site: entry.site, packages: entry.packages.map((item) => item.packageId)})),
      cap: request.cap,
      canGive: request.canGive,
    },
    members: members.map((member) => ({
      site: member.site,
      data: member.data,
      sealed: member.sealed,
      terms: member.terms,
      today: MemberRules.today(member.data.timezone, nowMs),
    })),
    earliestToday: MemberRules.earliestToday(nowMs),
  }, secret, subtle);
}

/**
 * Settle terms for a team, or say there is no deal.
 *
 * :param input: The request body: {scope, notCovered, deadline, nonce, team, mandate}. See
 *   the README.
 * :param deps: {now, fetchJson, keys, attempts, callerAttempts, sellerAttempts,
 *   globalAttempts, issuer, subtle, attemptSecret}. now() returns a Date or milliseconds.
 *   fetchJson(url) returns {status, json} and throws an error with code "refused" for an
 *   address it will not read. keys is from importArbiterKeys(). attempts has take(key,
 *   nowMs, fingerprint, count) (attempts.js). callerAttempts, sellerAttempts,
 *   callerSellerAttempts and globalAttempts are optional counters for the per-address,
 *   per-seller, per-address-and-seller and global limits (core.js, takeAttempts). issuer is the arbiter's address. attemptSecret is optional:
 *   32 or more random bytes the request fingerprints are keyed with; instances that share
 *   one counter must share it. Without it, one is made for this process.
 * :param context: {caller, attempts}: who is asking, for the attempt limit; attempts, when
 *   given, is an object takeAttempts() fills with what is left of the per-caller limits
 *   (core.js), for the server's Tally-Attempts header. Never part of the receipt.
 * :return: {status, body}: 200 with a signed receipt, or an error status with
 *   {error: {code, message}}.
 */
export async function settle(input, deps, context = {}) {
  const subtle = deps.subtle || globalThis.crypto.subtle;
  try {
    const nowMs = millis(deps.now());
    const request = parseRequest(input, nowMs);
    const members = await Promise.all(request.team.map((entry) => loadMember(entry, deps)));
    const handles = new Set();
    for (const member of members) {
      if (handles.has(member.data.handle)) {
        throw bad(`"team" lists ${member.data.handle} twice, at two addresses.`);
      }
      handles.add(member.data.handle);
      if (member.data.rate.currency !== request.cap.currency) {
        throw new ArbiterError(422, "currency-mismatch", `${MemberRules.shortName(member.data)} quotes in ${member.data.rate.currency}, and the budget is in ${request.cap.currency}. The arbiter does not convert currencies.`);
      }
    }
    checkPublicQuotes(members, request.deadline, nowMs, {
      code: "member-refuses",
      extra: (member, item) => ({member: member.data.handle, packageId: item.packageId}),
    });
    checkConditions(members);
    const plain = teamOf(members, null);
    const plan = await planTeam(plain, request, nowMs);
    if (!plan.ok) {
      throw planError(plan, plain, followsIn(request), "member-refuses");
    }
    const team = withSteps(plain, plan);
    const covered = request.scope.filter((item) => !request.notCovered.includes(item.packageId)).map((item) => item.packageId);
    const caller = context.caller === undefined ? "" : context.caller;
    const secret = attemptSecretOf(deps);
    const fingerprint = await requestFingerprint(request, members, nowMs, secret, subtle);
    await takeAttempts(deps, {
      caller: caller,
      nowMs: nowMs,
      key: await attemptKey(caller, members.map((member) => member.data.handle), covered, subtle),
      fingerprint: fingerprint,
      // Only a member that is not a sample and whose sealed terms open here is guarded
      // (core.js, guardedSeller): a team with none is not held to the per-address question
      // limit, and only guarded members are counted per seller. As POST /deal does. The
      // per-address hourly and global limits still apply. It changes no receipt byte.
      // counts and questions are this caller's own count of each member, whoever else is on
      // the team (core.js, sellerCountKeys() and questionsIn()), shared with POST /deal.
      sellers: await Promise.all(members.map(async (member) => ({
        key: `seller:${member.data.handle}`,
        name: MemberRules.shortName(member.data),
        guarded: guardedSeller(member),
        counts: await sellerCountKeys(caller, member, `member:${member.data.handle}`, secret, subtle),
        questions: questionsIn(covered.length - member.packages.length),
      }))),
      tooMany: (retryAt) => `This team has already been asked ${ATTEMPT_LIMIT} different questions about these kinds of work in ${ATTEMPT_WINDOW_HOURS} hours. Sending one of those requests again still gets its answer. Try a new one after ${retryAt}.`,
      // What is left of the per-caller limits, for the Tally-Attempts header (server.mjs).
      report: context.attempts,
    });
    const deal = findDeal(bundleOf(team, nowMs), request.deadline, request.cap.cents, allowancesOf(request.canGive));
    const payload = {
      format: RECEIPT_FORMAT,
      issuer: deps.issuer,
      issuedAt: new Date(nowMs).toISOString(),
      rulesVersion: RULES_VERSION,
      rules: `${deps.issuer}rules`,
      request: {
        deadline: request.deadline,
        // Only when the caller sent one: a receipt for a request without it stays byte for
        // byte what it was before /3 could carry one (settle.test.mjs pins them).
        ...(request.nonce === null ? {} : {nonce: request.nonce}),
        scope: request.scope.map((item) => ({packageId: item.packageId, size: item.size, label: item.label, follows: item.follows})),
        notCovered: [...request.notCovered],
        team: request.team.map((entry, index) => ({site: entry.site, handle: members[index].data.handle, packages: entry.packages.map((item) => item.packageId)})),
      },
      notCovered: request.notCovered.map((id) => {
        const item = request.scope.find((entry) => entry.packageId === id);
        return {
          packageId: id,
          size: item.size,
          label: item.label,
          text: `Not covered: nobody on this team takes the ${kindLabel(id)} package. It is not part of these terms.`,
        };
      }),
    };
    if (deal === null) {
      Object.assign(payload, {
        outcome: "no-deal",
        hints: await hintsFor(members, request, team, nowMs),
        members: members.map(memberHeader),
      });
    } else {
      const currency = request.cap.currency;
      Object.assign(payload, {
        outcome: "deal",
        basis: deal.basis,
        discount: discountOf(deal, members),
        terms: termsOf(deal, members, request.deadline),
        members: members.map((member, index) => memberDeal(member, deal.quotes[index].parts, deal.publicCents[index], deal.amounts[index], currency)),
        publicTotal: money(deal.publicCents.reduce((sum, value) => sum + value, 0), currency),
        total: money(deal.total, currency),
      });
    }
    payload.note = RECEIPT_NOTE;
    payload.id = await receiptId(payload, subtle);
    return {status: 200, body: await signReceipt(payload, deps.keys.signing, subtle)};
  } catch (error) {
    return errorAnswer(error);
  }
}
