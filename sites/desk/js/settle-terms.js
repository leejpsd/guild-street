// Settling a chosen team option with the arbiter, as plain data: the request the settle
// step sends (docs/08-member-reply-protocol.md, section 7; planning/protocol-v2-proposal.md,
// section 3.3), the arbiter's answer, and the term sheet the page shows from the signed
// receipt (receipt format guild-arbiter-receipt/3, section 3.5, with the discount the
// arbiter's rules version 3 adds; version 2 receipts read the same, without it).
//
// Every figure on the sheet is the receipt's own: its dates, amounts and terms, written as
// the arbiter wrote them. Nothing here works out a price or a date. The only comparison is
// with the chosen option's dates, so the page can say when the signed dates differ
// (proposal, section 3.6).
//
// Each request carries a nonce, random characters made for one press of Settle terms, and the
// receipt must give it back (matchesRequest()): a receipt does not state the private cap or
// allowances it was settled with, except the cap when no 2.5% step fits, so without it an
// older one, signed for the same team, packages and deadline, would pass as the answer to
// this request.
//
// Pure: no DOM, no network and no private value of its own. The settle step
// (js/settle-step.js, a page-only module) passes in the client's private mandate and
// sends the request. The board, the actions and the bridge never import this file.
import { ARBITER_URL } from "./arbiter-config.js";
import { Directory } from "./directory.js";
import { Packages } from "./packages.js";
import { MemberRules } from "./member-rules.js";

/**
 * Builds the arbiter request and reads the arbiter's answer into a term sheet.
 */
export class SettleTerms {
  /**
   * The arbiter's address, from js/arbiter-config.js (generated from "arbiter" in
   * shared/site-addresses.json, for its "use"). The address the settle step sends to and
   * shows on the approval, and where the arbiter publishes its public keys (GET /keys).
   */
  static ARBITER = ARBITER_URL;

  /**
   * The currency of the private budget cap (js/private-budget.js keeps whole US dollars).
   */
  static CURRENCY = "USD";

  /**
   * The later deadlines the client can allow, in days. The arbiter moves a deadline only in
   * whole weeks (its rules, GET /rules), so these are its steps.
   */
  static EXTRA_DAYS = [0, 7, 14, 21, 28];

  /**
   * Why the arbiter moved a deadline further than the work needs, by its public rules: it
   * takes the fewest changed terms, then the lowest total, then the earliest deadline. So with
   * the other terms as agreed, every earlier date in its steps gave no deal or a higher total,
   * and the date asked for, which changes one term less, gave no deal. (A later date can lower
   * the price: a rush fee falls away, or a member's own terms give a discount for spare days.)
   */
  static EARLIER = "An earlier date, with these other terms, meant a higher price or no deal.";
  static OWN_DATE = "Your own date, with these other terms, gave no deal.";

  /**
   * The upfront shares the client can allow, in percent: the arbiter's public steps.
   */
  static UPFRONT = [0, 25, 50, 75, 100];

  /**
   * The longest label the arbiter takes. Longer labels, or labels with a digit, a currency
   * sign or a line break, go as null: the label changes nothing but the sheet's wording.
   */
  static MAX_LABEL = 60;

  /**
   * The sentence at the foot of every term sheet.
   */
  static NO_FEE = "Guild Street takes no fee. Payment and contract stay between you and each person. This sheet is a record of agreed terms, not a contract.";

  /**
   * The line beside the seal. Who signed is the sheet's letterhead (SettleStep.FROM).
   */
  static SIGNED = "Anyone can check the signature.";

  /**
   * What stands in its place when the signature does not check in this browser.
   */
  static NOT_SIGNED = "Not verified: the signature did not check in this browser";

  /**
   * After a condition the client was shown that the signed sheet does not hold: an arbiter from
   * before it signed them. The visitor's page and the paper say so rather than let the seal cover it.
   */
  static NOT_ON_SHEET = "Shown before settling. The signed sheet does not hold it.";

  /**
   * After a member's rule on payment, on the terms, unless the client's choice covers it
   * (MemberRules.upfrontCovers()): that choice is what Tally House may trade for a lower price, and it
   * takes nothing from the rule. It does not say that the rule applies to this job, which is not known,
   * and speaks of the upfront payment only: the other choices of this step can change what a rule says
   * besides, such as its rounds of revisions.
   */
  static STILL_APPLIES = "The upfront payment you choose does not change it.";

  /**
   * What a nonce must be: the arbiter's rule for it, on POST /settle and POST /deal.
   */
  static NONCE = /^[A-Za-z0-9_-]{8,64}$/;

  /**
   * Make the nonce for one request: 16 random bytes from Web Crypto as 22 base64url
   * characters. It is made of nothing else, so it says nothing about the visitor.
   *
   * :return: The nonce.
   */
  static nonce() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /**
   * The name of a kind of work, such as "Design".
   *
   * :param kind: The kind's id.
   * :return: Its name from the shared table, or the id.
   */
  static kindName(kind) {
    const found = Packages.kind(kind);
    return found ? found.label : kind;
  }

  /**
   * Join words into a list for a sentence: "a", "a and b", "a, b and c".
   *
   * :param words: The words.
   * :return: The list as text.
   */
  static listText(words) {
    if (words.length < 2) {
      return words.join("");
    }
    return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
  }

  /**
   * Say whether a board label can go to the arbiter as it is: 1 to MAX_LABEL characters on
   * one line, with no digit and no currency sign (the arbiter's own rule).
   *
   * :param label: The board's label.
   * :return: True when it can.
   */
  static isLabel(label) {
    return typeof label === "string"
      && label.trim().length > 0
      && label.length <= SettleTerms.MAX_LABEL
      && !/[\p{N}\p{Sc}\p{Cc}\p{Zl}\p{Zp}]/u.test(label);
  }

  /**
   * The confirmation the client ticks before settling a team that leaves packages out
   * (proposal, section 2.1).
   *
   * :param notCovered: The option's packages nobody took, each {kind, label}.
   * :return: The sentence, or "" when the option covers every package.
   */
  static withoutText(notCovered) {
    if (!notCovered.length) {
      return "";
    }
    return `Settle without ${SettleTerms.listText(notCovered.map((item) => item.label))}. ${notCovered.length === 1 ? "It stays" : "They stay"} yours to arrange.`;
  }

  /**
   * Why the option leaves packages out, for the fold beside that box ("Who does what").
   *
   * :param notCovered: The option's packages nobody took, each {kind, label}.
   * :param everyoneAnswered: True when every member asked about them gave an answer that
   *   stands, so nobody asked took them; false when someone asked did not answer or was
   *   left out, or nobody was asked about one of them.
   * :param nobodyAsked: True when no member was asked about any of them, such as packages
   *   no member takes.
   * :param yoursTook: True when the visitor's own shop took one of them (the round's
   *   yoursOnly): Tally House cannot settle that shop's part, but somebody did take it.
   * :return: The sentences, or "" when the option covers every package.
   */
  static leftOutText(notCovered, everyoneAnswered = true, nobodyAsked = false, yoursTook = false) {
    if (!notCovered.length) {
      return "";
    }
    const labels = SettleTerms.listText(notCovered.map((item) => item.label));
    const one = notCovered.length === 1;
    let why = everyoneAnswered
      ? `Nobody asked took ${one ? "it" : "them"}`
      : `No answer that stands takes ${one ? "it" : "them"}`;
    if (nobodyAsked) {
      why = `Nobody was asked about ${one ? "it" : "them"}`;
    }
    if (yoursTook) {
      why = `No member with their own site took ${one ? "it" : "them"}`;
    }
    return `Not covered: ${labels}. ${why}.`;
  }

  /**
   * Check the client's private mandate as the settle step's fields give it.
   *
   * :param mandate: {cap, extraDays, upfrontUpToPct, oneRevisionRound, showInPortfolio}:
   *   the cap in whole US dollars, or null for none.
   * :return: {ok: true} or {ok: false, reason}.
   */
  static checkMandate(mandate) {
    if (!mandate || mandate.cap === null || mandate.cap === undefined) {
      return {ok: false, reason: "Enter your budget cap, in whole US dollars."};
    }
    if (!Number.isInteger(mandate.cap) || mandate.cap < 1) {
      return {ok: false, reason: "Enter your budget cap, in whole US dollars."};
    }
    if (!SettleTerms.EXTRA_DAYS.includes(mandate.extraDays)) {
      return {ok: false, reason: `Choose how much later the deadline may be: ${SettleTerms.EXTRA_DAYS.join(", ")} days.`};
    }
    if (!SettleTerms.UPFRONT.includes(mandate.upfrontUpToPct)) {
      return {ok: false, reason: `Choose the most you can pay upfront: ${SettleTerms.UPFRONT.map((pct) => `${pct}%`).join(", ")}.`};
    }
    if (typeof mandate.oneRevisionRound !== "boolean" || typeof mandate.showInPortfolio !== "boolean") {
      return {ok: false, reason: "Tick or untick the revisions and portfolio boxes."};
    }
    return {ok: true};
  }

  /**
   * Build the request for the arbiter from the chosen option, the board's packages as
   * the members were asked about them, the deadline and the client's private mandate.
   * The arbiter reads every price and date itself from the members' sites, so the request
   * carries none. Each package goes with the chosen team's label for it, which ends with the
   * language of its words when that is the member's one language (MemberRound.wordsIn()): the
   * receipt signs the label, so the signed sheet says it. A package taken under a rule of the
   * member's that the board's label leaves open, or by a member with a rule about paying them,
   * carries that rule in "conditions", as the visitor was shown it, and the arbiter signs it with the
   * package.
   *
   * :param input: {packages, deadline, option, mandate, nonce}: the round's packages in
   *   board order ({kind, size, label, follows}); its deadline as YYYY-MM-DD or ""; the
   *   chosen option as MemberRound.optionState() gives it; the mandate (checkMandate()); and
   *   the nonce for this one request (nonce()).
   * :return: {ok: true, body} with the request body, or {ok: false, reason}.
   */
  static buildRequest(input) {
    const option = input.option;
    if (!input.deadline) {
      return {ok: false, reason: "The arbiter settles against a deadline. Add one on the board, then ask the members again."};
    }
    if (option.currency !== SettleTerms.CURRENCY) {
      return {ok: false, reason: `This team quotes in ${option.currency}. Your budget cap is in US dollars, and the arbiter does not convert currencies.`};
    }
    const checked = SettleTerms.checkMandate(input.mandate);
    if (!checked.ok) {
      return checked;
    }
    const team = [];
    for (const entry of option.work) {
      let member = team.find((other) => other.site === entry.siteUrl);
      if (!member) {
        member = {site: entry.siteUrl, packages: []};
        team.push(member);
      }
      member.packages.push(entry.kind);
    }
    const mandate = input.mandate;
    // The arbiter checks that the rule is the member's, word for word, on their site now.
    const rulesOf = (item) => {
      const rules = SettleTerms.rulesOf(option).filter((entry) => entry.kind === item.kind && SettleTerms.isRule(entry.rule));
      return rules.length ? {conditions: rules.map((entry) => entry.rule)} : {};
    };
    const labelOf = (item) => (option.work.find((entry) => entry.kind === item.kind) || {package: item.label}).package;
    return {
      ok: true,
      body: {
        scope: input.packages.map((item) => ({
          packageId: item.kind,
          size: item.size,
          label: SettleTerms.isLabel(labelOf(item)) ? labelOf(item) : null,
          follows: item.follows || null,
          ...rulesOf(item),
        })),
        notCovered: option.notCovered.map((item) => item.kind),
        deadline: input.deadline,
        nonce: input.nonce,
        team: team,
        mandate: {
          budgetCap: {amount: mandate.cap, currency: SettleTerms.CURRENCY},
          canGive: {
            extraDays: mandate.extraDays,
            upfrontUpToPct: mandate.upfrontUpToPct,
            oneRevisionRound: mandate.oneRevisionRound,
            showInPortfolio: mandate.showInPortfolio,
          },
        },
      },
    };
  }

  /**
   * The members' own rules that go with an option's work, as the visitor was shown them: one that the
   * label leaves open (MemberRound.wordsIn()), and those about paying the member, which go with each of
   * their packages (MemberRules.paymentRules()).
   *
   * :param option: The option.
   * :return: A list of {kind, member, label, rule}, in the option's order.
   */
  static rulesOf(option) {
    return option.work.flatMap((entry) => [...new Set([...(entry.rule ? [entry.rule] : []), ...(entry.paymentRules || [])])]
      .map((rule) => ({kind: entry.kind, member: entry.member, label: entry.package, rule: rule})));
  }

  /**
   * Say a rule once that goes with several packages of one member.
   *
   * :param entries: A list of {member, label, rule, signed}, signed optional.
   * :return: The list with those entries as one, whose label names all its packages.
   */
  static once(entries) {
    const list = [];
    for (const entry of entries) {
      const same = list.find(([first]) => first.member === entry.member && first.rule === entry.rule && first.signed === entry.signed);
      if (same) {
        same.push(entry);
      } else {
        list.push([entry]);
      }
    }
    return list.map((same) => ({...same[0], label: SettleTerms.listText(same.map((entry) => entry.label))}));
  }

  /**
   * The members' rules on payment, for the terms before they are sent, each as written, with
   * STILL_APPLIES after it unless the client's choice covers it.
   *
   * :param option: The option.
   * :param upfrontUpToPct: The most the client says they can pay upfront, in percent.
   * :return: One line for each member's rule.
   */
  static paymentLines(option, upfrontUpToPct) {
    const rules = option.work.flatMap((entry) => (entry.paymentRules || []).filter((rule) => rule !== entry.rule).map((rule) => ({member: entry.member, label: "", rule: rule})));
    return SettleTerms.once(rules).map((entry) => {
      const covered = MemberRules.upfrontCovers(entry.rule, upfrontUpToPct);
      return `${entry.member}'s condition: “${entry.rule}”${covered ? "" : ` ${SettleTerms.STILL_APPLIES}`}`;
    });
  }

  /**
   * What a rule must be to go in a request: the arbiter's rule for it (services/arbiter/src/settle.js,
   * parseConditions()), and what a member's page holds a working rule to.
   *
   * :param rule: The rule.
   * :return: True when it can go.
   */
  static isRule(rule) {
    return rule.trim() !== "" && rule.length <= 200 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(rule);
  }

  /**
   * One condition as the sheet says it: whose, for which work, and the rule in the member's words.
   *
   * :param entry: {member, label, rule}.
   * :return: The sentence.
   */
  static conditionText(entry) {
    return `${entry.member}, for ${entry.label}: “${entry.rule}”`;
  }

  /**
   * The conditions of a deal: those the receipt signs with each package, then those the client was
   * shown that it does not hold. A member's rule that goes with several of their packages is one.
   *
   * :param receipt: The receipt.
   * :param shown: From rulesOf().
   * :return: A list of {kind, member, label, rule, signed}.
   */
  static conditionsOf(receipt, shown) {
    const list = [];
    for (const {packageId} of receipt.request.scope) {
      const found = SettleTerms.packageIn(receipt, packageId);
      for (const rule of (found && Array.isArray(found.item.conditions) ? found.item.conditions : [])) {
        list.push({kind: packageId, member: found.member.name, label: SettleTerms.labelIn(receipt, packageId), rule: String(rule), signed: true});
      }
    }
    const missing = shown.filter((entry) => !list.some((other) => other.kind === entry.kind && other.rule === entry.rule));
    return SettleTerms.once([...list, ...missing.map((entry) => ({...entry, signed: false}))]);
  }

  /**
   * Write a request body exactly as the page shows it and sends it.
   *
   * :param body: The body from buildRequest().
   * :return: The JSON text.
   */
  static requestText(body) {
    return JSON.stringify(body, null, 2);
  }

  /**
   * Write what a request asks, without the nonce, so two presses with the same terms can be
   * told to be the same question.
   *
   * :param body: The body from buildRequest().
   * :return: The JSON text.
   */
  static questionText(body) {
    return JSON.stringify({...body, nonce: undefined});
  }

  /**
   * Read the arbiter's answer to a settle request.
   *
   * :param status: The HTTP status.
   * :param json: The parsed body, or null when it was not JSON.
   * :return: {ok: true, signed} for a signed receipt (deal or no deal), or {ok: false,
   *   code, message, retryAt} for a refusal.
   */
  static readAnswer(status, json) {
    const receipt = json && json.receipt;
    if (status === 200 && receipt && typeof receipt === "object" && json.signature
      && ["deal", "no-deal"].includes(receipt.outcome)) {
      return {ok: true, signed: json};
    }
    const error = json && json.error && typeof json.error === "object" ? json.error : {};
    const message = typeof error.message === "string" && error.message
      ? error.message.slice(0, 400)
      : `It answered with HTTP ${status} and no reason.`;
    return {
      ok: false,
      code: typeof error.code === "string" ? error.code : "",
      message: message,
      retryAt: typeof error.retryAt === "string" ? error.retryAt : null,
    };
  }

  /**
   * Say whether a receipt answers this one request: it settles what the request asked, and
   * gives back the nonce made for it. A receipt with no nonce does not: it may be an older one.
   *
   * :param receipt: The receipt.
   * :param body: The request body that was sent.
   * :return: True when it does.
   */
  static matchesRequest(receipt, body) {
    return SettleTerms.settlesSame(receipt, body)
      && SettleTerms.NONCE.test(body.nonce || "")
      && receipt.request.nonce === body.nonce;
  }

  /**
   * Say whether a receipt settles what a request asked: the same deadline, packages, team and
   * packages left out. It does not say that the receipt answers that request: see
   * matchesRequest().
   *
   * :param receipt: The receipt.
   * :param body: The request body that was sent.
   * :return: True when it does.
   */
  static settlesSame(receipt, body) {
    const asked = receipt && receipt.request;
    if (!asked || asked.deadline !== body.deadline) {
      return false;
    }
    const scope = (list) => JSON.stringify((list || []).map((item) => [item.packageId, item.size]));
    const team = (list) => JSON.stringify((list || []).map((entry) => [new URL(entry.site).href, [...entry.packages]]));
    try {
      return scope(asked.scope) === scope(body.scope)
        && team(asked.team) === team(body.team)
        && JSON.stringify([...(asked.notCovered || [])].sort()) === JSON.stringify([...body.notCovered].sort());
    } catch (error) {
      // A request record that cannot be read is not this request's.
      return false;
    }
  }

  /**
   * Say whether the client's own request allowed a term the arbiter changed. The arbiter changes a
   * term only within what the client can give (its rules, GET /rules), so for a receipt that answers
   * this request it always did; the page still says it only of what the request sent shows.
   *
   * :param id: "deadline", "upfront", "revisions" or "portfolio".
   * :param terms: The receipt's terms.
   * :param canGive: The request's mandate.canGive, or nothing.
   * :return: True when the term changed and the request allowed it.
   */
  static allowed(id, terms, canGive) {
    if (!canGive || !terms || !terms[id] || terms[id].changed !== true) {
      return false;
    }
    if (id === "deadline") {
      // later than asked for, and by no more days than the request gave
      const {date, requested} = terms.deadline;
      return Boolean(requested) && MemberRules.daysBetween(requested.date, date) <= canGive.extraDays;
    }
    if (id === "upfront") {
      return Number.isInteger(terms.upfront.pct) && terms.upfront.pct <= canGive.upfrontUpToPct;
    }
    return canGive[{revisions: "oneRevisionRound", portfolio: "showInPortfolio"}[id]] === true;
  }

  /**
   * Find a package and its member in a receipt.
   *
   * :param receipt: The receipt.
   * :param kind: The package id.
   * :return: {member, item}, or null when no member takes it.
   */
  static packageIn(receipt, kind) {
    for (const member of receipt.members || []) {
      for (const item of member.packages || []) {
        if (item.packageId === kind) {
          return {member: member, item: item};
        }
      }
    }
    return null;
  }

  /**
   * The label a receipt gives a package: the request's label, or the kind's name.
   *
   * :param receipt: The receipt.
   * :param kind: The package id.
   * :return: The label.
   */
  static labelIn(receipt, kind) {
    const item = (receipt.request.scope || []).find((entry) => entry.packageId === kind);
    return item && item.label ? item.label : SettleTerms.kindName(kind);
  }

  /**
   * Say what one package waited for and why, from the receipt, in the words the board's
   * team options use too (Packages.waitWhy()): such as "after Landing page design (JP's
   * own rule; your board agrees)".
   *
   * :param receipt: The receipt.
   * :param member: The receipt's member who takes the package.
   * :param item: The package, with waitsFor.
   * :return: The text, or "" when it waited for nothing.
   */
  static waitsText(receipt, member, item) {
    const waits = (item.waitsFor || []).map((wait) => `${SettleTerms.labelIn(receipt, wait.packageId)} (${Packages.waitWhy(member.name, wait.because)})`);
    return waits.length ? `after ${SettleTerms.listText(waits)}` : "";
  }

  /**
   * The arbiter's sentence for a package left out, without its own "Not covered:" start,
   * since the sheet already heads the line with "Not covered: <label>". The arbiter names the
   * kind of work ("the Translation package"); a translator can be on the team for another piece,
   * so after the heading, which names the piece itself, the line says "it". The signed receipt
   * keeps the arbiter's words.
   *
   * :param text: The arbiter's sentence, such as "Not covered: nobody on this team takes
   *   the Translation package. It is not part of these terms."
   * :return: Such as "Nobody on this team takes it. It is not part of these terms.", or ""
   *   when there is none.
   */
  static afterHeading(text) {
    if (typeof text !== "string") {
      return "";
    }
    const rest = text.replace(/^\s*Not covered:\s*/i, "").replace(/ takes the [^.]+ package\./, " takes it.");
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }

  /**
   * Turn a signed receipt into the term sheet the page shows. Every value is the
   * receipt's own, as the arbiter wrote it.
   *
   * :param receipt: The receipt (deal or no deal).
   * :param shown: The members' rules the client was shown with the work (rulesOf()), so the sheet can
   *   say which of them the receipt does not hold.
   * :return: The sheet as plain data: outcome, id, issuer, issuedAt; for a deal, deadline
   *   (with why: why it moved further than the work needs, or ""), conditions (conditionsOf()),
   *   work (in the request's order) and amounts, each with its member and their site's
   *   address as people read it (host: the host and the folder), total, price (the arbiter's sentence on how
   *   it set the price, or "" for a receipt without one), basis, terms and late; for no
   *   deal, hints; and for both, notCovered, samples and note.
   */
  static sheet(receipt, shown = []) {
    const sheet = {
      outcome: receipt.outcome,
      id: receipt.id,
      issuer: receipt.issuer,
      issuedAt: receipt.issuedAt,
      notCovered: (receipt.notCovered || []).map((item) => ({
        label: item.label || SettleTerms.kindName(item.packageId),
        text: SettleTerms.afterHeading(item.text),
      })),
      samples: (receipt.members || []).filter((member) => member.sample === true).map((member) => member.name),
      note: receipt.note,
    };
    if (receipt.outcome !== "deal") {
      sheet.hints = (receipt.hints || []).map((hint) => hint.text);
      return sheet;
    }
    const terms = receipt.terms;
    sheet.deadline = {
      changed: terms.deadline.changed === true,
      requested: terms.deadline.requested ? terms.deadline.requested.display : terms.deadline.display,
      agreed: terms.deadline.display,
    };
    sheet.conditions = SettleTerms.conditionsOf(receipt, shown);
    sheet.work = [];
    for (const scope of receipt.request.scope) {
      const found = SettleTerms.packageIn(receipt, scope.packageId);
      if (!found) {
        continue;
      }
      sheet.work.push({
        kind: scope.packageId,
        label: SettleTerms.labelIn(receipt, scope.packageId),
        member: found.member.name,
        host: Directory.addressText(found.member.site),
        start: found.item.start.display,
        finish: found.item.earliestFinish.display,
        waits: SettleTerms.waitsText(receipt, found.member, found.item),
      });
    }
    sheet.amounts = receipt.members.map((member) => ({
      member: member.name,
      host: Directory.addressText(member.site),
      publicQuote: member.publicQuote.display,
      amount: member.amount.display,
      changed: member.amount.cents !== member.publicQuote.cents,
    }));
    const before = receipt.publicTotal || receipt.total;
    sheet.total = {
      publicTotal: before.display,
      total: receipt.total.display,
      changed: before.cents !== receipt.total.cents,
    };
    // How the arbiter set the price, in its own signed words (rules version 3), such as
    // "Settled halfway between ...: 15% off every public quote."
    sheet.price = receipt.discount && typeof receipt.discount.text === "string" ? receipt.discount.text : "";
    sheet.basis = typeof receipt.basis === "string" ? receipt.basis : "";
    sheet.terms = [
      {id: "upfront", title: "Upfront", text: terms.upfront.text, changed: terms.upfront.changed === true},
      {id: "revisions", title: "Revisions", text: terms.revisions.text, changed: terms.revisions.changed === true},
      {id: "portfolio", title: "Portfolio", text: terms.portfolio.text, changed: terms.portfolio.changed === true},
    ];
    // When the last package finishes after the deadline asked for, that is why it moved.
    let last = null;
    for (const member of receipt.members) {
      for (const item of member.packages) {
        if (last === null || item.earliestFinish.date > last.date) {
          last = item.earliestFinish;
        }
      }
    }
    const requested = terms.deadline.requested || {date: terms.deadline.date, display: terms.deadline.display};
    sheet.deadline.why = last === null ? "" : SettleTerms.movedFurther(requested.date, last.date, terms.deadline.date);
    sheet.late = last === null ? "" : SettleTerms.finishLine(requested, last, terms.deadline, sheet.deadline.why !== "");
    return sheet;
  }

  /**
   * The line under the terms when the work needs longer than the date asked for: where the
   * last package finishes against the date agreed ("after your deadline", on a sheet whose
   * deadline had moved past the work, read as a miss). Tally House signs no date the work
   * does not fit (services/arbiter, property tests), so the "after the agreed deadline"
   * sentence is only for a sheet from elsewhere.
   *
   * :param requested: The date asked for, {date, display}.
   * :param last: The day the last package finishes, {date, display}.
   * :param agreed: The date agreed, {date, display}.
   * :param explained: True when the Deadline row already says why the date moved.
   * :return: The line, or "" when the work fits the date asked for.
   */
  static finishLine(requested, last, agreed, explained) {
    if (last.date > agreed.date) {
      return `The last package finishes ${last.display}, after the agreed deadline, ${agreed.display}.`;
    }
    if (last.date <= requested.date) {
      return "";
    }
    return explained
      ? `The last package finishes ${last.display}, within the agreed deadline, ${agreed.display}.`
      : `The work needs until ${last.display}, so the deadline moved to ${agreed.display}, within what you allowed.`;
  }

  /**
   * Say why a deadline moved further than the work needs, when it did (QA 12/24: the work
   * ended Jan 19, the deadline moved to Feb 4, and the sheet gave the work as the reason).
   *
   * :param requested: The date asked for, YYYY-MM-DD.
   * :param finish: The day the last package finishes.
   * :param agreed: The date agreed.
   * :return: EARLIER or OWN_DATE, or "" when the date did not move, or moved no further than
   *   the first of the arbiter's steps the work fits in.
   */
  static movedFurther(requested, finish, agreed) {
    const step = SettleTerms.EXTRA_DAYS[1];
    const moved = MemberRules.daysBetween(requested, agreed);
    const needed = Math.max(0, Math.ceil(MemberRules.daysBetween(requested, finish) / step) * step);
    if (moved <= needed) {
      return "";
    }
    return moved === step ? SettleTerms.OWN_DATE : SettleTerms.EARLIER;
  }

  /**
   * Compare the signed dates with the chosen option's, package by package.
   *
   * :param receipt: A deal's receipt.
   * :param option: The chosen option, as MemberRound.optionState() gives it.
   * :return: One {kind, label, member, option: {start, finish}, sheet: {start, finish}}
   *   per package whose start or finish differs, or that the receipt does not have.
   */
  static dateDifferences(receipt, option) {
    const differences = [];
    for (const entry of option.work) {
      const found = SettleTerms.packageIn(receipt, entry.kind);
      const start = found ? found.item.start.date : null;
      const finish = found ? found.item.earliestFinish.date : null;
      if (start !== entry.start.date || finish !== entry.finish.date) {
        differences.push({
          kind: entry.kind,
          label: entry.package,
          member: entry.member,
          option: {start: entry.start.date, finish: entry.finish.date},
          sheet: {start: start, finish: finish},
        });
      }
    }
    return differences;
  }

  /**
   * The one line the page shows when the signed dates differ from the chosen option's
   * (proposal, section 3.6).
   *
   * :param differences: From dateDifferences().
   * :return: The line, or "" when nothing differs.
   */
  static differenceLine(differences) {
    const names = [];
    for (const entry of differences) {
      if (!names.includes(entry.member)) {
        names.push(entry.member);
      }
    }
    if (!names.length) {
      return "";
    }
    const sites = names.length === 1
      ? `${names[0]}'s site`
      : `${SettleTerms.listText(names.map((name) => `${name}'s`))} sites`;
    return `Dates on the signed sheet differ from this option's: the arbiter dated it from ${sites} on its own clock.`;
  }
}
