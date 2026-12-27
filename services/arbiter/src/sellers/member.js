// A Guild Street member as a seller (planning/arbiter-service-design.md, section 2.7):
// read member.json and sealed-terms.json from the member's own site, check every package
// with the member sites' own rules (labels included), date the member's packages with the
// shared scheduler, and quote them for the core.
//
//   item and public price   package kind and size; hours x public rate, plus rush
//   ready dates             the member's schedule, through schedule.js
//   lowest price            floorRate x hours, plus rush when it applies
//   concessions             deadlineSlack, upfrontPayment, fewerRevisions, portfolioUse,
//                           read as the terms deadline, upfront, revisions, portfolio
//
// settle.js (a Guild team) and deal.js (any sellers) both use it, so a member is quoted,
// dated and refused the same way on both endpoints.
import { ArbiterError, minimumOf, money, readJsonFile, readSealedFile } from "../core.js";
import { checkPrivateTerms } from "../private-terms.js";
import { checkPublicData } from "../public-data.js";
import { MAX_RULE } from "../policy.js";
import { MemberRules, PACKAGE_KINDS } from "../rules.js";
import { TeamSchedule } from "../schedule.js";
import { openTerms, SealedTermsError } from "../sealed-terms.js";
import { MEMBER_CONCESSION_TERMS, MEMBER_TERMS } from "../terms.js";

/**
 * Return a package kind's label from the shared table, such as "Front-end development".
 *
 * :param id: The package id.
 * :return: The label.
 */
export function kindLabel(id) {
  for (const kind of PACKAGE_KINDS.kinds) {
    if (kind.id === id) {
      return kind.label;
    }
  }
  return id;
}

/**
 * Read one member's public data and sealed terms from their own site, and open the terms.
 *
 * :param entry: {site, packages}: the member's normalised address and the packages they
 *   are asked for, each {packageId, size, label, ...}.
 * :param deps: The dependencies.
 * :param options: {data, unreachable, invalid}. data: the member.json already read at
 *   this address, so it is not read twice. unreachable: the error code when a file cannot
 *   be read. invalid: the error code when member.json is not usable (default
 *   "member-data-invalid").
 * :return: {site, packages, data, terms, sealed}. terms is null when the member published
 *   none, or sealed them to another arbiter's key; sealed says which ("used", "none" or
 *   "other-arbiter").
 * :raises ArbiterError: When the data is invalid or the sealed terms are refused.
 */
export async function loadMember(entry, deps, options = {}) {
  const publicUrl = new URL("member.json", entry.site).href;
  const sealedUrl = new URL("sealed-terms.json", entry.site).href;
  const read = {unreachable: options.unreachable};
  const published = options.data !== undefined ? options.data : readJsonFile(publicUrl, deps, read);
  const [data, envelope] = await Promise.all([
    published,
    readSealedFile(sealedUrl, {url: publicUrl, data: published}, deps, read),
  ]);
  const problems = checkPublicData(data);
  if (problems.length) {
    throw new ArbiterError(422, options.invalid || "member-data-invalid", `${publicUrl} is not usable member data: ${problems[0]}`);
  }
  const member = {
    site: entry.site,
    packages: entry.packages,
    data: data,
    terms: null,
    sealed: "none",
  };
  if (envelope === null) {
    return member;
  }
  let terms;
  try {
    terms = await openTerms(envelope, {publicData: data, sealing: deps.keys.sealing, subtle: deps.subtle});
  } catch (error) {
    if (error instanceof SealedTermsError && error.code === "other-key") {
      member.sealed = "other-arbiter";
      return member;
    }
    if (error instanceof SealedTermsError) {
      throw new ArbiterError(422, "sealed-terms-refused", `The sealed terms at ${sealedUrl} are refused: ${error.message}`);
    }
    throw error;
  }
  if (checkPrivateTerms(terms, {handle: data.handle, currency: data.rate.currency, sealSecret: "forbidden"}).length) {
    throw new ArbiterError(422, "sealed-terms-refused", `The sealed terms at ${sealedUrl} open, but they are not valid private terms.`);
  }
  member.terms = terms;
  member.sealed = "used";
  return member;
}

/**
 * The arguments for one member quote of a package: its kind, size and, when the request
 * gave one, its label. The label changes no figure; the member's rules read it only
 * against the member's own labelRules (member-rules.js, labelRule()), exactly as their own
 * site's quote_work does.
 *
 * :param item: A package: {packageId, size, label}.
 * :param more: Other arguments, such as {deadline} or {notBefore}.
 * :return: The arguments for MemberRules.quote().
 */
export function quoteArgs(item, more) {
  const args = Object.assign({packageId: item.packageId, size: item.size}, more);
  if (item.label !== null && item.label !== undefined) {
    args.label = item.label;
  }
  return args;
}

/**
 * Check, with public data only, that every member takes every package they are given:
 * each package by size and by its label, as their own site would quote it. A package one
 * of the member's labelRules rules out by its label ("Privacy notice in Japanese" for a
 * member who does not translate legal text) is refused here, so no receipt is ever signed
 * for work the member's own site refuses.
 *
 * :param members: The loaded members.
 * :param deadline: The deadline, or null.
 * :param nowMs: The time.
 * :param options: {code, extra}. code: the error code ("member-refuses" for a Guild team,
 *   "seller-refuses" for a deal). extra(member, item, quote): the fields a refusal by a
 *   label rule carries in the error body besides the rule.
 * :raises ArbiterError: 422 with the member's own public reason. A refusal by a working
 *   rule names the package and its label, quotes the rule as the member wrote it, and
 *   carries the rule in the error body.
 */
export function checkPublicQuotes(members, deadline, nowMs, options) {
  for (const member of members) {
    for (const item of member.packages) {
      const quote = MemberRules.quote(member.data, quoteArgs(item, {deadline: deadline}), nowMs);
      if (!quote.ok && quote.field === "label") {
        throw new ArbiterError(422, options.code, `${MemberRules.shortName(member.data)}'s site refuses the ${kindLabel(item.packageId)} package "${item.label}": ${quote.reason}`,
          Object.assign(options.extra(member, item), {rule: quote.rule}));
      }
      if (!quote.ok) {
        throw new ArbiterError(422, options.code, `${MemberRules.shortName(member.data)}'s site refuses this: ${quote.reason}`);
      }
    }
  }
}

/**
 * Return the kinds a member's own package starts after, from their public data.
 *
 * :param member: The loaded member.
 * :param kind: The package id.
 * :return: The kinds, empty when none.
 */
export function ownStartsAfter(member, kind) {
  const own = MemberRules.findPackage(member.data, kind);
  return own ? MemberRules.startsAfter(own) : [];
}

/**
 * The member's working rules a receipt can quote: one line each, of the length a member's page
 * allows. Such a rule may hold a figure of the member's own; the receipt quotes it and works
 * nothing out from it.
 *
 * :param data: The member's public data.
 * :return: The rules as written.
 */
function quotableRules(data) {
  const rules = Array.isArray(data.workingRules) ? data.workingRules : [];
  return rules.filter((rule) => typeof rule === "string" && rule.trim() !== "" && rule.length <= MAX_RULE && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(rule));
}

/**
 * The member's own rules that go with a package in a receipt, so that nobody signs for the work
 * without them: those the client was shown and sent with it (POST /settle, "conditions"), then
 * those that limit what the client gets and that the package's label leaves open, and those about
 * paying the member (MemberRules.openRules(), where what settles a rule is written down).
 *
 * :param data: The member's public data.
 * :param item: The package: {packageId, label, conditions}, conditions optional.
 * :return: The rules, each once, as the member wrote them; empty for most packages.
 */
export function conditionsOf(data, item) {
  const rules = quotableRules(data);
  const open = MemberRules.openRules({...data, workingRules: rules}, item.packageId, item.label)
    .map((entry) => entry.rule)
    .filter((rule) => rules.includes(rule));
  return [...new Set([...(item.conditions || []), ...open])];
}

/**
 * What an agreed upfront share leaves standing. The share is one for the whole deal, and a member may
 * state another: "I start after 50% is paid upfront." beside 25%. The sentence on the share then says
 * whose own conditions it does not change; those are with their packages. It gives no figure, and does not
 * say that a rule applies to this deal. The other agreed terms, such as one round of revisions, may change
 * what a rule says besides: "this" is the share alone.
 *
 * :param members: The loaded members.
 * :param pct: The agreed share, in percent.
 * :return: The sentence, with a space before it, or "" when the share covers every rule on payment
 *   (MemberRules.upfrontCovers()).
 */
export function paymentNote(members, pct) {
  const names = members
    .filter((member) => MemberRules.paymentRules(quotableRules(member.data)).some((rule) => !MemberRules.upfrontCovers(rule, pct)))
    .map((member) => `${MemberRules.shortName(member.data)}'s`);
  return names.length ? ` This does not change ${MemberRules.listText(names)} own conditions.` : "";
}

/**
 * Check that every condition the request gives is the member's rule, word for word, on their site now.
 * A client who read an older page, or a caller who writes a rule of their own, gets no receipt
 * that quotes the member with it.
 *
 * :param members: The loaded members.
 * :raises ArbiterError: 422 rule-unknown, naming the member and the package.
 */
export function checkConditions(members) {
  for (const member of members) {
    const rules = quotableRules(member.data);
    for (const item of member.packages) {
      if ((item.conditions || []).some((rule) => !rules.includes(rule))) {
        const name = MemberRules.shortName(member.data);
        throw new ArbiterError(422, "rule-unknown", `A condition for the ${kindLabel(item.packageId)} package is not one of ${name}'s working rules, word for word, on ${name}'s site now. Read ${name}'s page again.`,
          {member: member.data.handle, packageId: item.packageId});
      }
    }
  }
}

/**
 * Date members' packages once with the shared scheduler (schedule.js). The dates do not
 * depend on the deadline, so the plan holds for every combination of terms.
 *
 * :param team: [{member, packages}]: each member and the packages they take.
 * :param packages: Every package the team takes, in request order, each {kind, size,
 *   label, follows}.
 * :param uncovered: The kinds in the job that nobody on this team takes.
 * :param nowMs: The time.
 * :return: The plan: {ok: true, order, steps, finish} or {ok: false, code, kinds, ...}.
 */
export async function planMembers(team, packages, uncovered, nowMs) {
  const assignment = new Map();
  team.forEach((entry, index) => {
    for (const item of entry.packages) {
      assignment.set(item.packageId, index);
    }
  });
  return TeamSchedule.plan({
    packages: packages,
    uncovered: uncovered,
    assignment: assignment,
    startsAfter: (index, kind) => ownStartsAfter(team[index].member, kind),
    quote: (index, item, notBefore) => {
      const quote = MemberRules.quote(team[index].member.data, quoteArgs({packageId: item.kind, size: item.size, label: item.label}, {notBefore: notBefore}), nowMs);
      if (!quote.ok) {
        return quote;
      }
      return {ok: true, start: quote.start.date, finish: quote.earliestFinish.date, nextStart: quote.nextStart.date};
    },
  });
}

/**
 * Give each team entry its steps from the plan, in the order the member lists them.
 *
 * :param team: [{member, packages}].
 * :param plan: A plan that worked.
 * :return: [{member, packages, steps}].
 */
export function withSteps(team, plan) {
  return team.map((entry) => ({
    member: entry.member,
    packages: entry.packages,
    steps: entry.packages.map((item) => plan.steps.find((step) => step.kind === item.packageId)),
  }));
}

/**
 * Say why a package waits for another, in words: "the request", "JP's start rule".
 *
 * :param team: [{member, packages}].
 * :param followsOf: (kind) -> the kind the request says it follows, or null.
 * :param kind: The package that waits.
 * :param other: The package it waits for.
 * :return: The reasons, possibly empty.
 */
function reasonsFor(team, followsOf, kind, other) {
  const reasons = [];
  if (followsOf(kind) === other) {
    reasons.push("the request");
  }
  const entry = team.find((candidate) => candidate.packages.some((own) => own.packageId === kind));
  if (entry && ownStartsAfter(entry.member, kind).includes(other)) {
    reasons.push(`${MemberRules.shortName(entry.member.data)}'s start rule`);
  }
  return reasons;
}

/**
 * Turn a plan that did not work into a refusal. Messages name kinds and members, never a
 * value.
 *
 * :param plan: {ok: false, code, kinds, text, member}.
 * :param team: [{member, packages}].
 * :param followsOf: (kind) -> the kind the request says it follows, or null.
 * :param refuses: The code for a member who refuses a package ("member-refuses" or
 *   "seller-refuses").
 * :return: The error, to throw.
 */
export function planError(plan, team, followsOf, refuses) {
  if (plan.code === "waits-for-uncovered") {
    const [kind, other] = plan.kinds;
    const reasons = reasonsFor(team, followsOf, kind, other);
    const why = reasons.length ? ` (${reasons.join("; ")})` : "";
    return new ArbiterError(422, "waits-for-uncovered", `${kindLabel(kind)} waits for ${kindLabel(other)}${why}, which nobody on this team takes. Find a member for ${kindLabel(other)}, or remove the wait.`);
  }
  if (plan.code === "order-loop") {
    // Of the packages left unplaced, keep those on a loop: the ones that wait for
    // themselves through the others.
    const left = new Set(plan.kinds);
    const waitsOn = (kind) => [...left].filter((other) => other !== kind && reasonsFor(team, followsOf, kind, other).length);
    const onLoop = plan.kinds.filter((kind) => {
      const seen = new Set();
      const stack = waitsOn(kind);
      while (stack.length) {
        const next = stack.pop();
        if (next === kind) {
          return true;
        }
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(...waitsOn(next));
        }
      }
      return false;
    });
    const kinds = onLoop.length ? onLoop : plan.kinds;
    const parts = kinds.map((kind) => {
      const reasons = [];
      for (const other of kinds) {
        for (const reason of reasonsFor(team, followsOf, kind, other)) {
          if (!reasons.includes(reason)) {
            reasons.push(reason);
          }
        }
      }
      return `${kindLabel(kind)}: ${reasons.join(" and ")}`;
    });
    return new ArbiterError(422, "order-loop", `${MemberRules.listText(kinds.map(kindLabel))} wait for each other (${parts.join("; ")}).`);
  }
  const entry = team[plan.member];
  const name = entry ? MemberRules.shortName(entry.member.data) : "A member";
  return new ArbiterError(422, refuses, `${name}'s site refuses this: ${plan.text}`);
}

/**
 * Add up a member's public quote over their packages, in cents.
 *
 * :param parts: [{quote}], one per package.
 * :return: The cents.
 */
export function publicCentsOf(parts) {
  return parts.reduce((sum, part) => sum + Math.round(part.quote.price * 100), 0);
}

/**
 * Work out a member's lowest price for their packages before concessions: for each
 * package, their lowest rate times its hours, plus their rush surcharge when that
 * package's quote has it.
 *
 * :param terms: The member's opened private terms.
 * :param parts: [{quote}], one per package.
 * :return: The cents.
 */
function baseCentsOf(terms, parts) {
  const floorCents = Math.round(terms.floorRate.amount * 100);
  let base = 0;
  let rush = 0;
  for (const part of parts) {
    const cents = part.quote.hours * floorCents;
    base += cents;
    if (part.quote.rush) {
      rush += Math.round((cents * part.quote.rushSurchargePct) / 100);
    }
  }
  return base + rush;
}

/**
 * Return the latest earliest finish of a member's packages: the day spare days count from.
 *
 * :param parts: [{quote}], one per package.
 * :return: The date.
 */
function lastFinishOf(parts) {
  let finish = null;
  for (const part of parts) {
    if (finish === null || part.quote.earliestFinish.date > finish) {
      finish = part.quote.earliestFinish.date;
    }
  }
  return finish;
}

/**
 * Read a member's concessions by term id (terms.js).
 *
 * :param terms: The member's opened private terms, or null.
 * :return: {deadline, upfront, revisions, portfolio} (only those they give), or null when
 *   the member has no usable sealed terms.
 */
export function memberConcessions(terms) {
  if (terms === null) {
    return null;
  }
  const concessions = {};
  for (const [field, id] of Object.entries(MEMBER_CONCESSION_TERMS)) {
    if (terms.concessions && terms.concessions[field]) {
      concessions[id] = terms.concessions[field];
    }
  }
  return concessions;
}

/**
 * Quote each of a member's packages at a deadline, each on its own, starting no sooner
 * than the plan says.
 *
 * :param entry: {member, packages, steps}.
 * :param deadline: The agreed deadline, or null.
 * :param nowMs: The time.
 * :return: [{step, quote, item, data}], one per package: item is the package as asked, data the
 *   member's public data.
 */
function quoteParts(entry, deadline, nowMs) {
  return entry.steps.map((step) => {
    const item = entry.packages.find((own) => own.packageId === step.kind);
    return {
      step: step,
      quote: MemberRules.quote(entry.member.data, quoteArgs({packageId: step.kind, size: step.size, label: item ? item.label : null}, {deadline: deadline, notBefore: step.notBefore}), nowMs),
      item: item,
      data: entry.member.data,
    };
  });
}

/**
 * Make a dated member a seller for the core (core.js): their packages quoted at an agreed
 * deadline, their public quote, their lowest price and their concessions by term id.
 *
 * :param entry: {member, packages, steps}, from withSteps().
 * :param nowMs: The time.
 * :return: The seller. Its quote's parts are quoteParts()'s, one per package.
 */
export function memberSeller(entry, nowMs) {
  const member = entry.member;
  return {
    id: member.data.handle,
    terms: MEMBER_TERMS,
    concessions: memberConcessions(member.terms),
    quote(deadline) {
      const parts = quoteParts(entry, deadline, nowMs);
      if (parts.some((part) => !part.quote.ok || !part.quote.feasible)) {
        return {ok: false, parts: parts};
      }
      return {
        ok: true,
        parts: parts,
        publicCents: publicCentsOf(parts),
        base: member.terms === null ? null : baseCentsOf(member.terms, parts),
        finish: lastFinishOf(parts),
      };
    },
  };
}

/**
 * Describe a member's packages in a deal: each with its hours, what it waited for, its
 * dates, its rush and its public quote; the member's own rules that go with it, only when there
 * are any ("conditions", conditionsOf()); and the member's totals. Receipts /3 and /4 give
 * a member's packages in this same shape.
 *
 * :param parts: From memberSeller()'s quote, one per package.
 * :param currency: The currency.
 * :return: {packages, hours, start, earliestFinish, rush}.
 */
export function memberPackages(parts, currency) {
  const packages = parts.map((part) => {
    const conditions = part.item ? conditionsOf(part.data, part.item) : [];
    return {
      packageId: part.step.kind,
      size: part.step.size,
      hours: part.quote.hours,
      waitsFor: part.step.waitsFor.map((entry) => ({packageId: entry.kind, because: [...entry.because]})),
      start: part.quote.start,
      earliestFinish: part.quote.earliestFinish,
      rush: part.quote.rush,
      publicQuote: money(Math.round(part.quote.price * 100), currency),
      ...(conditions.length ? {conditions: conditions} : {}),
    };
  });
  const starts = packages.map((item) => item.start.date).sort();
  const finishes = packages.map((item) => item.earliestFinish.date).sort();
  return {
    packages: packages,
    hours: packages.reduce((sum, item) => sum + item.hours, 0),
    start: MemberRules.day(starts[0]),
    earliestFinish: MemberRules.day(finishes[finishes.length - 1]),
    rush: packages.some((item) => item.rush),
  };
}

/**
 * Work out a member's minimum for their packages under a set of terms: for each package,
 * their lowest rate times its hours, plus their rush surcharge when that package's quote
 * has it; less the discounts their concessions give for these terms, with the spare days
 * counted from their last package's finish; rounded up to the cent. With no sealed
 * terms it is their public quote. For one package this is rules version 1's
 * minimum exactly. The core works it out the same way (core.js, minimumOf).
 *
 * :param member: The loaded member (only its terms are read).
 * :param parts: [{quote}], one per package, each quoted at the agreed deadline.
 * :param terms: {deadline, upfrontPct, oneRevisionRound, showInPortfolio}.
 * :return: The minimum, in cents.
 */
export function minimumCents(member, parts, terms) {
  if (member.terms === null) {
    return publicCentsOf(parts);
  }
  const seller = {concessions: memberConcessions(member.terms)};
  const quote = {publicCents: publicCentsOf(parts), base: baseCentsOf(member.terms, parts), finish: lastFinishOf(parts)};
  return minimumOf(seller, quote, {
    deadline: terms.deadline,
    upfrontPct: terms.upfrontPct,
    revisions: terms.oneRevisionRound,
    portfolio: terms.showInPortfolio,
    nonRefundable: false,
  });
}
