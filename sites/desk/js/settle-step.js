// The settle step: the client settles the chosen team option with the arbiter and sees the
// signed term sheet. Then the "What left this browser" panel: every request the page's own
// code sent on this visit, with exactly what it carried.
//
// PRIVATE: this module holds the client's private mandate (the budget cap, through
// js/private-budget.js, and what they can give) and the arbiter's answers. index.html
// loads it on its own. The board (js/board.js), the actions (site-actions.js), the bridge
// and site.js never import it, so no action, agent or member can read anything here
// (tests/private-budget.test.mjs checks the imports). It follows the board through
// App.page.listen() and reads the board; the board reads nothing back.
//
// The steps, in order (planning/protocol-v2-proposal.md, sections 2.1, 3.3, 3.5 and 3.6):
// 1. The client's private terms: the budget cap and what they can give.
// 2. When the option leaves packages out, a box the client ticks: "Settle without …".
// 3. The approval: the arbiter's address and the exact request body, shown before
//    anything is sent. The button sends that text and nothing else. The text has a nonce made
//    for that one press (SettleTerms.nonce()), which the sheet must give back.
// 4. The answer: a signed term sheet (deal or no deal), checked in this browser with
//    js/verify-receipt.js (a generated copy of the arbiter's own check) and the arbiter's
//    signing key pinned at build time (js/arbiter-config.js), or the arbiter's refusal.
//    The keys the arbiter serves at GET /keys are read too, only to say when they differ.
//    The sheet is headed "Signed by Tally House" and built in reading order: the
//    line on what you pay, the amounts, the terms, what is not covered, how the price was
//    set (two letters and the price between them, js/letters.js) with who signed it, the
//    schedule and the fee line, so a screen reader meets it as the eye does. A sheet whose
//    signature does not check says so from the letterhead and the title down; one that Tally
//    House did sign, but for another request, from the title down. Nothing on either looks
//    settled, with no letters and no seal.
// 5. The same request is not sent twice: once the arbiter answered it, Settle stays off
//    until the terms or the team change. When the arbiter refuses more attempts (HTTP
//    429), the page says when the team can be settled again, from its retryAt. When the
//    arbiter's answer says what is left of its limits (its Tally-Attempts header), a line
//    under Settle says so before they run out; the page never counts by itself.
// 6. In a recorded run (js/recorded-run.js, App.page.replay) the board's dates are the
//    recording's day; the request to the arbiter is live, so its deadline moves to today:
//    as many days from today as the recorded request asked for ("in four weeks"). The
//    "What goes to Tally House" list says so, and the sheet's dates are today's.
import { ARBITER_SIGNING_KEYS } from "./arbiter-config.js";
import { AskedWork } from "./asked-work.js";
import { App } from "./board.js";
import { DealMoment } from "./deal-moment.js";
import { Directory } from "./directory.js";
import { Figures } from "./figures.js";
import { KeepSheet } from "./keep-sheet.js";
import { Letters } from "./letters.js";
import { PriceWords } from "./price-words.js";
import { PrivateBudget } from "./private-budget.js";
import { SettleTerms } from "./settle-terms.js";
import { verifyReceipt } from "./verify-receipt.js";
import { MoreTries } from "../runtime/more-tries.js";

/**
 * Runs the settle step and the sent panel on the desk's page.
 */
export class SettleStep {
  /**
   * The one settle step on the page, once started.
   */
  static step = null;

  /**
   * The arbiter's signing keys this site was built with ({keys: [...]}, from
   * js/arbiter-config.js). Every receipt is checked with these and nothing else. Tests set
   * their own, as they sign with keys made in memory.
   */
  static pinnedKeys = ARBITER_SIGNING_KEYS;

  /**
   * The sheet's title for each outcome.
   */
  static TITLES = {
    "deal": "Deal",
    "no-deal": "No deal",
    "unverified": "Unverified",
  };

  /**
   * The sheet's letterhead: who signed it, over the price and the amounts, so the first window has
   * the three together at every size (p37); and what it says when the signature did not check in
   * this browser, so it never claims a signer it cannot show.
   */
  static FROM = "Signed by Tally House";
  static FROM_UNVERIFIED = "Not verified as from Tally House, the arbiter";

  /**
   * What the page says while the settle request is on its way.
   */
  static WAITING = "Waiting for Tally House's answer.";

  /**
   * The longest wait setTimeout takes, in milliseconds.
   */
  static MAX_TIMER = 2147483647;

  /**
   * What the log does not list, as index.html has it, and the sentence added once the
   * visitor's shop was asked (T28 part C; design/t28/README.md, 4.6).
   */
  static NOT_LISTED = "Not listed: while each asked member's agent decides, it runs in this browser and reads its own site through that site's bridge (its profile and quotes); the runtime loads each asked member's agent files from their site; and the model calls of the assistant and of members' agents go straight to your own provider, on your key, or, when you have added none, through Guild Street's relay to its AI provider, and may go to a second one when the first does not answer. None of them carries your budget cap or what you can give.";
  static NOT_LISTED_YOURS = "Your shop's agent runs on the same AI model, and its page goes to the model with its answer, like any member's.";

  /**
   * Find the step's elements. Nothing is shown until start().
   *
   * :param page: The board's page object, App.page.
   */
  constructor(page) {
    this.page = page;
    this.section = document.querySelector("#settle");
    this.capField = document.querySelector("#settle-cap");
    this.extraField = document.querySelector("#settle-extra-days");
    this.upfrontField = document.querySelector("#settle-upfront");
    this.revisionsBox = document.querySelector("#settle-revisions");
    this.portfolioBox = document.querySelector("#settle-portfolio");
    this.withoutBox = document.querySelector("#settle-without");
    this.button = document.querySelector("#settle-button");
    this.result = document.querySelector("#settle-result");
    this.resultBody = document.querySelector("#settle-result-body");
    // Where Tally House's half of the sheet goes (chirographParts()). Held from here on: a sheet
    // takes it into its body, and a body emptied for the next answer takes it off the page, where
    // looking it up by its id would find nothing and the next deal would have no letters and no seal.
    this.chiro = document.querySelector("#settle-chiro");
    // The way back to the terms, and its place at the sheet's foot: on a settled sheet it stands beside
    // the seal, after "Keep this sheet" (sheetNext()).
    this.back = document.querySelector("#agreement-back");
    this.backPlace = this.back ? this.back.parentElement : null;
    // A phone's recorded run: what was recorded and what is live. On a settled sheet it stands over the
    // two letters, as the page stops there and the sheet's top is out of the window.
    this.recorded = document.querySelector("#result-recorded");
    this.recordedPlace = this.recorded ? this.recorded.parentElement : null;
    // Why the cap the client last typed was refused, or "" when it was kept.
    this.capProblem = "";
    // The nonce of the request the approval shows, made for one press (SettleTerms.nonce()),
    // and whether a press has sent it: then the next request gets another.
    this.nonce = SettleTerms.nonce();
    this.nonceSent = false;
    // The exact request text the approval shows now, and the body it is, or null.
    this.shown = null;
    // A settle request on its way, or null.
    this.pending = null;
    // The latest answer, for the round and option it settled: {round, option, body,
    // answer, check, differences}, or null.
    this.answer = null;
    // What this step sent on this visit, oldest first: {at, kind, host, url, text, status}.
    this.sent = [];
    // The latest settle started by the button, as a promise.
    this.finished = Promise.resolve();
    // The answer the result shows now, so it is built once, not on every change.
    this.drawn = null;
    // What the sheet shown says, "deal", "no-deal", "unverified" or "other-request", or
    // null when none is shown. The board names its Agreement step for it.
    this.outcome = null;
    // The last request the arbiter answered, {round, option, question}, so the same request
    // (whatever its nonce) is not sent again until the terms or the team change; or null.
    this.answered = null;
    // After the arbiter refused more attempts: {round, option, until, kind}, with until in
    // milliseconds from its retryAt, and kind "team" (this team's limit), "address" (the
    // limit for this address, whatever the team) or "other"; or null.
    this.blocked = null;
    // The round and option the step showed last, to clear the "Settle without" box when
    // they change.
    this.shownFor = null;
    // The timer that shows the step again when a refusal's wait is over.
    this.retryTimer = null;
    // What was pressed last since the cap got the focus, or null (onCapLeave()).
    this.pressed = null;
  }

  /**
   * Fill the choices, connect the fields and the button, follow the board and show the
   * step as the board is now.
   */
  start() {
    const days = SettleTerms.EXTRA_DAYS.map((value) => App.option(String(value), value === 0 ? "None" : `Up to ${value} days`));
    this.extraField.replaceChildren(...days);
    this.extraField.value = "0";
    const shares = SettleTerms.UPFRONT.map((value) => App.option(String(value), value === 0 ? "None" : `Up to ${value}%`));
    this.upfrontField.replaceChildren(...shares);
    this.upfrontField.value = "0";
    this.capField.addEventListener("input", this.onCapInput.bind(this));
    this.capField.addEventListener("change", this.onCapChange.bind(this));
    this.capField.addEventListener("focus", () => { this.pressed = null; });
    this.capField.addEventListener("blur", this.onCapLeave.bind(this));
    document.addEventListener("pointerdown", (event) => { this.pressed = event.target; }, true);
    for (const field of [this.extraField, this.upfrontField, this.revisionsBox, this.portfolioBox, this.withoutBox]) {
      field.addEventListener("change", this.render.bind(this));
    }
    this.button.addEventListener("click", this.onSettleClick.bind(this));
    this.page.listen(this.render.bind(this));
    this.render();
  }

  /**
   * Keep the cap typed in the settle step in the private store (js/private-budget.js), the
   * only place the page asks for it, and show why it was refused when it is.
   *
   * :param event: The input event.
   */
  onCapInput(event) {
    const result = PrivateBudget.set(event.target.value);
    this.capProblem = result.ok ? "" : result.reason;
    event.target.setCustomValidity(this.capProblem);
    document.querySelector("#settle-cap-message").textContent = this.capProblem;
    this.render();
  }

  /**
   * When the visitor leaves the cap field, write the cap they typed with its thousands
   * comma, such as "3,800", in US English whatever the browser's language. A cap the field
   * refused stays as typed, next to the reason.
   */
  onCapChange() {
    const dollars = PrivateBudget.get();
    if (!this.capProblem && dollars !== null) {
      this.capField.value = SettleStep.capText(dollars);
    }
  }

  /**
   * When the visitor leaves the cap, bring the Settle button into the window (board.js
   * keepSettleInView()): while the cap was typed the page stayed where it was, and on a phone the
   * button is below its foot. Not when another control was pressed to leave it: the page must not
   * move under a press, and what that control does renders the step anyway.
   */
  onCapLeave() {
    setTimeout(() => {
      const pressed = this.pressed && typeof this.pressed.closest === "function"
        && this.pressed.closest("a, button, summary, label, input, select, textarea");
      if (!pressed && document.activeElement !== this.capField && typeof this.page.keepSettleInView === "function") {
        this.page.keepSettleInView();
      }
    }, 0);
  }

  /**
   * Write a cap in whole dollars with its thousands commas, such as "3,800".
   *
   * :param dollars: The cap.
   * :return: The text, without the "$", which the field shows before it.
   */
  static capText(dollars) {
    return new Intl.NumberFormat("en-US", {maximumFractionDigits: 0}).format(dollars);
  }

  /**
   * Say in plain words what the request to the arbiter carries, from the same body the
   * button sends and the same option it was built from, so no figure is typed here: where it
   * goes, the team and each member's packages, the deadline, the cap, the most upfront, the
   * later deadline, the revisions and portfolio choices, the packages settled without, and
   * the request's nonce.
   *
   * :param body: The body SettleTerms.buildRequest() built.
   * :param option: The team option it was built from (MemberRound.optionState()).
   * :param target: The arbiter's address the request is posted to.
   * :return: A list of [what, text], in the order they are shown.
   */
  static sendsLines(body, option, target, replay = null) {
    const given = body.mandate.canGive;
    const name = (site) => (option.work.find((entry) => entry.siteUrl === site) || {}).member || site;
    const label = (kind) => {
      const taken = option.work.find((entry) => entry.kind === kind);
      const left = option.notCovered.find((item) => item.kind === kind);
      return taken ? taken.package : (left ? left.label : kind);
    };
    const team = body.team.map((member) => `${name(member.site)} (${SettleTerms.listText(member.packages.map(label))})`);
    const without = body.notCovered.map(label);
    const rules = SettleTerms.once(SettleTerms.rulesOf(option).filter((entry) => SettleTerms.isRule(entry.rule)));
    return [
      ["To", `Tally House, the arbiter, at ${target}`],
      ["Team", team.join("; ")],
      ...(rules.length ? [[rules.length === 1 ? "Condition" : "Conditions", rules.map(SettleTerms.conditionText).join("; ")]] : []),
      // A recorded run's deadline is the same number of days from today as the recording's
      // request (App.replayDeadline()), the one the board shows; the recording's own date is
      // under "How it was recorded" only.
      ["Deadline", replay
        ? `${Figures.dayText(body.deadline)}: ${Figures.count(replay.deadlineDays, "day", "days")} from today`
        : Figures.dayText(body.deadline)],
      ["Your budget cap", `$${SettleStep.capText(body.mandate.budgetCap.amount)} in US dollars`],
      ["Upfront payment you can give", given.upfrontUpToPct === 0 ? "none" : `up to ${given.upfrontUpToPct}%`],
      ["A later deadline you can give", given.extraDays === 0 ? "none" : `up to ${Figures.count(given.extraDays, "day", "days")}`],
      ["Revisions", given.oneRevisionRound ? "one round instead of each member's usual" : "each member's usual"],
      ["Portfolio", given.showInPortfolio ? "members may show this work" : "members may not show this work"],
      ["Settle without", without.length ? SettleTerms.listText(without) : "nothing; the team covers every package"],
      ["Request code", `${body.nonce}: random, for this press only. The signed sheet must give it back`],
    ];
  }

  /**
   * Say in one sentence what the request to the arbiter carries, after "What goes to Tally
   * House:", from the same body the button sends and the same option it was built from, as
   * sendsLines() does, so no figure is typed here: the team and any condition of a member's that
   * goes with it, the deadline (in a recorded run, the one the board shows: the body carries it),
   * the cap, and what the client can give, in this order, only what is given. The packages it
   * settles without are in the box the client ticks, on the same view.
   *
   * :param body: The body SettleTerms.buildRequest() built.
   * :param option: The team option it was built from (MemberRound.optionState()).
   * :return: The sentence, starting in lower case: "your team, the deadline …".
   */
  static sendsSentence(body, option) {
    const given = body.mandate.canGive;
    const parts = ["your team"];
    const rules = SettleTerms.once(SettleTerms.rulesOf(option).filter((entry) => SettleTerms.isRule(entry.rule)));
    if (rules.length) {
      const whose = [...new Set(rules.map((entry) => `${entry.member}'s`))];
      parts.push(`${SettleTerms.listText(whose)} condition${rules.length === 1 ? "" : "s"}`);
    }
    parts.push(body.deadline ? `the deadline ${Figures.dayText(body.deadline)}` : "no deadline");
    parts.push(`your $${SettleStep.capText(body.mandate.budgetCap.amount)} cap`);
    if (given.upfrontUpToPct > 0) {
      parts.push(`up to ${given.upfrontUpToPct}% upfront`);
    }
    if (given.extraDays > 0) {
      parts.push(`up to ${Figures.count(given.extraDays, "day", "days")} more`);
    }
    if (given.oneRevisionRound) {
      parts.push("one round of revisions");
    }
    if (given.showInPortfolio) {
      parts.push("portfolio use");
    }
    return `${SettleTerms.listText(parts)}.`;
  }

  /**
   * Read the arbiter's Tally-Attempts header: what is left of its limits on this team's
   * different terms, on this address's settlements and, for a member with a private limit, on
   * this address's questions about one member, such as "team=2/3 in 24h, address=27/30 in 1h,
   * seller=4/5 in 24h". Only what the header says is kept.
   *
   * :param text: The header, or null when the answer had none.
   * :return: {team, address}, each {left, limit, hours} (hours null when not given) or
   *   null; and seller, the same, when the header gives it.
   */
  static readAttempts(text) {
    const attempts = {team: null, address: null};
    for (const match of String(text || "").matchAll(/\b(team|address|seller)=(\d+)\/(\d+)(?: in (\d+)h)?/g)) {
      const left = Number(match[2]);
      const limit = Number(match[3]);
      if (limit > 0 && left <= limit) {
        attempts[match[1]] = {left: left, limit: limit, hours: match[4] === undefined ? null : Number(match[4])};
      }
    }
    return attempts;
  }

  /**
   * A window of hours in words: "in an hour", "in 24 hours", or "" when not known.
   *
   * :param hours: Whole hours, or null.
   * :return: The words, with a space before them, or "".
   */
  static windowText(hours) {
    if (!Number.isInteger(hours) || hours < 1) {
      return "";
    }
    return hours === 1 ? " in an hour" : ` in ${hours} hours`;
  }

  /**
   * The line under Settle terms after an answer, from the arbiter's Tally-Attempts only:
   * how many different sets of terms this team has left, once one is used, or how many one
   * of its members has left with any team, when that is fewer; else, when five
   * or fewer are left, how many settlements this address has. Nothing otherwise.
   *
   * :param attempts: From readAttempts(), or null.
   * :return: The line, or "".
   */
  static attemptsLine(attempts) {
    const team = attempts ? attempts.team : null;
    const address = attempts ? attempts.address : null;
    const seller = attempts && attempts.seller ? attempts.seller : null;
    // One member's count runs on when the team changes, so it can be the one to run out.
    if (seller && team && seller.left < team.left) {
      return `Tally House answers up to ${seller.limit} different sets of terms about the same member${SettleStep.windowText(seller.hours)}, whoever else is on the team: ${seller.left} left. Sending the same terms again does not count.`;
    }
    if (team && team.left < team.limit) {
      return `Tally House answers up to ${team.limit} different sets of terms for this team${SettleStep.windowText(team.hours)}: ${team.left} left. Sending the same terms again does not count.`;
    }
    if (address && address.left <= 5) {
      return `Tally House settles up to ${address.limit} times${SettleStep.windowText(address.hours)} from your network address: ${address.left} left.`;
    }
    return "";
  }

  /**
   * Show sendsLines() in the list above "Show what it carries", or empty it.
   *
   * :param lines: The lines, or null when there is no request to show.
   */
  renderSends(lines) {
    const list = document.querySelector("#settle-sends");
    list.replaceChildren(...(lines || []).map(([what, text]) => {
      const item = App.element("li");
      item.append(App.element("span", `${what}:`, "sends-what"), text);
      return item;
    }));
  }

  /**
   * Read the client's private terms from the fields.
   *
   * :return: {cap, extraDays, upfrontUpToPct, oneRevisionRound, showInPortfolio}, with cap
   *   null when none was given or the last one typed was refused.
   */
  mandate() {
    return {
      cap: this.capProblem ? null : PrivateBudget.get(),
      extraDays: Number(this.extraField.value),
      upfrontUpToPct: Number(this.upfrontField.value),
      oneRevisionRound: Boolean(this.revisionsBox.checked),
      showInPortfolio: Boolean(this.portfolioBox.checked),
    };
  }

  /**
   * Find what the step settles: the chosen option of the latest round, while the board
   * still has the scope its members were asked about.
   *
   * :return: {round, option, chosen} or null when no option is chosen. upToDate says
   *   whether the board is unchanged.
   */
  context() {
    const round = this.page.round;
    if (!round || round.status !== "done" || !round.chosen) {
      return null;
    }
    const combination = round.option(round.chosen);
    if (!combination) {
      return null;
    }
    return {
      round: round,
      option: round.optionState(combination),
      upToDate: round.scope === this.page.scopeText(),
    };
  }

  /**
   * Show the step as it is now (draw()), then tell the board whether the arbiter's sheet
   * is shown, which opens its Agreement step. That one yes or no is all the board learns.
   */
  render() {
    this.draw();
    if (typeof this.page.setAgreementShown === "function") {
      const shown = !this.section.hidden && !this.result.hidden;
      this.page.setAgreementShown(shown, shown ? this.outcome : undefined);
    }
  }

  /**
   * Show the step as it is now: the team, the private terms, the confirmation, the
   * approval with the exact request, the button, why the button is off when it is, the
   * latest answer and the sent panel.
   */
  draw() {
    const context = this.context();
    this.renderSent();
    this.section.hidden = context === null;
    if (context === null) {
      this.shown = null;
      this.renderSends(null);
      this.button.disabled = true;
      return;
    }
    this.renderTeam(context);
    // The pictures the settlement is performed with, while the visitor fills in the terms.
    if (DealMoment.allowed()) {
      DealMoment.load();
    }
    // The client confirms leaving packages out for each team and round, never once for all.
    const shownFor = `${context.round.id}|${context.option.id}`;
    if (this.shownFor !== shownFor) {
      this.shownFor = shownFor;
      this.withoutBox.checked = false;
    }
    const uncovered = document.querySelector("#settle-uncovered");
    uncovered.hidden = context.option.notCovered.length === 0;
    document.querySelector("#settle-without-text").textContent = SettleTerms.withoutText(context.option.notCovered);
    if (!context.option.notCovered.length) {
      this.withoutBox.checked = false;
    }
    // The answer comes first: when its sheet cannot be shown, the same request may be sent again.
    this.renderAnswer(context);
    let built = this.build(context);
    // A nonce is for one press. Once it was sent, the next request gets another; the one the
    // arbiter answered stays shown as it was sent, while Settle is off for it.
    if (built.ok && this.nonceSent && this.pending === null && !this.isAnswered(context, built.body)) {
      this.nonce = SettleTerms.nonce();
      this.nonceSent = false;
      built = this.build(context);
    }
    const target = `${SettleTerms.ARBITER}settle`;
    document.querySelector("#settle-target").textContent = `POST ${target}`;
    const needs = [];
    if (!context.upToDate) {
      needs.push("The board changed after these answers, so this team is for the old board. Ask the members again.");
    }
    if (!built.ok) {
      needs.push(built.reason);
    }
    if (context.option.notCovered.length && !this.withoutBox.checked) {
      needs.push(`Tick the box above to settle without ${SettleTerms.listText(context.option.notCovered.map((item) => item.label))}.`);
    }
    const text = built.ok ? SettleTerms.requestText(built.body) : null;
    // With no request yet there is nothing that goes to Tally House and nothing to approve: the strip
    // says only what is missing.
    for (const id of ["#settle-what", "#settle-approval"]) {
      document.querySelector(id).hidden = !built.ok;
    }
    const wait = this.waitFor(context);
    if (wait) {
      needs.push(this.blocked.kind === "team"
        ? `Settle terms works again for this team after ${SettleStep.momentText(wait)}.`
        : `Settle terms works again after ${SettleStep.momentText(wait)}.`);
    } else if (built.ok && this.isAnswered(context, built.body)) {
      needs.push("Tally House has already answered exactly this request. Change your terms, or choose another team, to settle again.");
    }
    if (built.ok) {
      this.shown = {text: text, body: built.body};
      document.querySelector("#settle-body").textContent = this.shown.text;
      // That it counts settlements, so no one can find a limit by trying again and again,
      // is said once, in the notice at the page's foot.
      // One sentence after "What goes to Tally House:", from the body the button sends; the
      // list and the exact request are folded under "Show what it carries".
      document.querySelector("#settle-sentence").textContent = SettleStep.sendsSentence(built.body, context.option);
      this.renderSends(SettleStep.sendsLines(built.body, context.option, target, this.page.replay));
      document.querySelector("#settle-approval").textContent = `Settle terms is your approval to send exactly this to ${new URL(target).host}.`;
    } else {
      this.shown = null;
      document.querySelector("#settle-body").textContent = "";
      document.querySelector("#settle-sentence").textContent = "";
      this.renderSends(null);
      document.querySelector("#settle-approval").textContent = "";
    }
    document.querySelector("#settle-needs").textContent = needs.join(" ");
    // While the request is on its way the button is off and says "Settling…", and the message under
    // it, which has the focus, says what the page waits for (settle()): once, not in two lines.
    this.button.disabled = needs.length > 0 || this.pending !== null;
    this.button.textContent = this.pending !== null ? "Settling…" : "Settle terms";
    // The visitor filling in the terms makes the sentence above the button longer: keep the
    // button in the window (board.js keepSettleInView()).
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (typeof this.page.keepSettleInView === "function" && active && typeof this.section.contains === "function" && this.section.contains(active)) {
      this.page.keepSettleInView();
    }
  }

  /**
   * Build the request for the chosen option from the fields as they are now.
   *
   * :param context: The step's context.
   * :return: What SettleTerms.buildRequest() gives.
   */
  build(context) {
    return SettleTerms.buildRequest({
      packages: context.round.packages,
      deadline: this.deadlineToSend(context),
      option: context.option,
      mandate: this.mandate(),
      nonce: this.nonce,
    });
  }

  /**
   * The deadline the request to the arbiter carries: the round's, or in a recorded run, the
   * same number of days from today (App.now(), the real clock) as the recorded request asked
   * for, since the arbiter settles today and the recording's deadline may have passed.
   *
   * :param context: The step's context.
   * :return: The deadline as YYYY-MM-DD, or "" for none.
   */
  deadlineToSend(context) {
    const replay = this.page.replay;
    if (!replay || !context.round.deadline) {
      return context.round.deadline;
    }
    return App.replayDeadline(replay);
  }

  /**
   * Say until when the arbiter refuses more settlements for this team, after a refusal.
   *
   * :param context: The step's context.
   * :return: The moment in milliseconds, or null when nothing holds the team back.
   */
  waitFor(context) {
    const blocked = this.blocked;
    if (blocked === null || (blocked.kind !== "address" && (blocked.round !== context.round.id || blocked.option !== context.option.id))) {
      return null;
    }
    return App.now().getTime() < blocked.until ? blocked.until : null;
  }

  /**
   * Say whether the arbiter already answered this same request for this team, whatever its
   * nonce was.
   *
   * :param context: The step's context.
   * :param body: The request body the approval would show.
   * :return: True when it did.
   */
  isAnswered(context, body) {
    const answered = this.answered;
    return answered !== null && answered.round === context.round.id && answered.option === context.option.id && answered.question === SettleTerms.questionText(body);
  }

  /**
   * Write a moment as the visitor's local date and time, with the time zone, such as
   * "Tue, Jan 5, 2027, 12:00 PM GMT+9".
   *
   * :param ms: Milliseconds.
   * :return: The text.
   */
  static momentText(ms) {
    return new Date(ms).toLocaleString("en-US", {weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"});
  }

  /**
   * Show the step again once a refusal's wait is over, so Settle comes back on its own.
   *
   * :param until: The moment, in milliseconds.
   */
  wakeAt(until) {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    const delay = Math.min(SettleStep.MAX_TIMER, Math.max(0, until - App.now().getTime()) + 1000);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.render();
      if (this.blocked !== null && App.now().getTime() < this.blocked.until) {
        this.wakeAt(this.blocked.until);
      }
    }, delay);
    // A waiting timer must not keep Node's test process alive.
    if (this.retryTimer && typeof this.retryTimer.unref === "function") {
      this.retryTimer.unref();
    }
  }

  /**
   * Show the chosen team: its labels, members, price, finish and each package's member and
   * dates, as the team options gave them; and in the same fold what the team leaves out, and why.
   *
   * :param context: The step's context.
   */
  renderTeam({round: asked, option}) {
    // Named as the team options name it; with one team there is no "cheapest" to say. Teams
    // with the visitor's shop are compared among themselves (T28 part C), so they do not count,
    // and with one on the board the name says it is among the teams you can settle (T28 fix
    // D1, App.chosenName()).
    const round = this.page.round;
    const name = App.chosenName(option, round && round.teams ? round.teams : null);
    const label = document.querySelector("#settle-team-label");
    label.textContent = name === App.ONLY_TEAM ? "Your team" : `Your team: ${name}`;
    // The longer name takes the whole row, above the names and the price (skin.css); without
    // a team with the shop the label has no such mark, as before.
    if (name === App.ONLY_SETTLEABLE || name.endsWith(App.OF_SETTLEABLE)) {
      label.setAttribute("data-scoped", "");
    } else {
      label.removeAttribute("data-scoped");
    }
    const names = [];
    for (const entry of option.work) {
      if (!names.includes(entry.member)) {
        names.push(entry.member);
      }
    }
    document.querySelector("#settle-team-names").textContent = names.join(" + ");
    document.querySelector("#settle-team-price").textContent = `${option.price} quoted, done ${option.finish.day}`;
    const lines = option.work.map((entry) => App.element("li", `${entry.package}: ${entry.member}, ${entry.start.day} to ${entry.finish.day}`));
    if (option.notCovered.length) {
      const everyoneAnswered = option.notCovered.every((item) => asked.everyoneAnswered(item.kind));
      const nobodyAsked = option.notCovered.every((item) => !asked.wasAsked(item.kind));
      const yours = (asked.teams && asked.teams.yoursOnly) || [];
      const yoursTook = option.notCovered.some((item) => yours.some((taken) => taken.kind === item.kind));
      lines.push(App.element("li", SettleTerms.leftOutText(option.notCovered, everyoneAnswered, nobodyAsked, yoursTook), "option-not-covered"));
    }
    document.querySelector("#settle-team-work").replaceChildren(...lines);
    // A rule of a member's that decides what the client gets, or how the member is paid, in their own
    // words, before the terms are sent (MemberRound.wordsIn(), SettleTerms.paymentLines()). Their
    // agents' own conditions stay with the team options.
    const rules = (option.conditions || []).filter((entry) => entry.site).map((entry) => `${entry.member}'s condition: ${entry.condition}`);
    rules.push(...SettleTerms.paymentLines(option, this.mandate().upfrontUpToPct));
    const list = document.querySelector("#settle-conditions");
    list.replaceChildren(...rules.map((text) => App.element("li", text)));
    list.hidden = rules.length === 0;
  }

  /**
   * Handle the Settle button: send the request the approval shows, then show the answer.
   * The promise is kept in "finished", so a test can wait for the answer.
   */
  onSettleClick() {
    this.finished = this.settle();
  }

  /**
   * Send the shown request to the arbiter, read its answer and check the signature in this
   * browser. Never throws: a failure is shown with its reason.
   *
   * :return: A promise that resolves when the answer is shown.
   */
  async settle() {
    const context = this.context();
    this.render();
    if (context === null || this.button.disabled || this.shown === null) {
      return;
    }
    const shown = this.shown;
    const url = `${SettleTerms.ARBITER}settle`;
    const record = this.note("settle", url, shown.text);
    const message = document.querySelector("#settle-message");
    message.textContent = "";
    this.pending = shown;
    this.nonceSent = true;
    this.render();
    // The button is off while the request is on its way, which would drop the focus to the
    // page: move it to the message line, which says the page waits (and is read out), and
    // later says what the arbiter answered.
    message.textContent = SettleStep.WAITING;
    message.focus();
    let answer;
    let status = 0;
    let attempts = null;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: shown.text,
      });
      status = response.status;
      record.status = `Answered: HTTP ${response.status}`;
      // What is left of the arbiter's limits, only as its answer says (never counted here).
      attempts = SettleStep.readAttempts(response.headers && typeof response.headers.get === "function" ? response.headers.get("Tally-Attempts") : null);
      let json = null;
      try {
        json = await response.json();
      } catch (error) {
        json = null;
      }
      answer = SettleTerms.readAnswer(response.status, json);
    } catch (error) {
      record.status = "No answer";
      answer = {ok: false, code: "unreachable", message: `Could not reach the arbiter at ${new URL(url).host}: it is not running, or it does not let this page call it. Nothing was settled.`, retryAt: null};
    }
    let check = null;
    if (answer.ok) {
      check = await this.check(answer.signed);
    }
    this.pending = null;
    // The arbiter answered this request: do not send it again unchanged. After a refusal
    // of more attempts, hold the team until the arbiter's retryAt instead. An arbiter that
    // could not be reached or failed on its side may be tried again, and so may one whose
    // receipt settles the same but does not give this request's nonce back.
    const unbound = answer.ok && SettleTerms.settlesSame(answer.signed.receipt, shown.body)
      && !SettleTerms.matchesRequest(answer.signed.receipt, shown.body);
    if (status === 429) {
      const until = Date.parse(answer.retryAt || "");
      if (Number.isFinite(until)) {
        this.blocked = {round: context.round.id, option: context.option.id, until: until, kind: SettleStep.refusalKind(answer)};
        this.wakeAt(until);
      }
    } else if (status > 0 && status < 500 && !unbound) {
      this.answered = {round: context.round.id, option: context.option.id, question: SettleTerms.questionText(shown.body)};
    }
    this.answer = {
      round: context.round.id,
      option: context.option.id,
      body: shown.body,
      answer: answer,
      attempts: attempts,
      check: check,
      // The work the visitor asked for that never became a package, as it stood when they
      // settled: the sheet cannot name it, so the page does (leftOutParts()).
      leftOut: App.page.notOnBoard(),
      // Where the sheet's dates are not the option's; worked out as the sheet is drawn.
      differences: [],
    };
    this.render();
    // A sheet opens the board's Agreement step, which shows it; its title takes focus, with
    // the step tabs kept in view.
    if (answer.ok && this.page.goToStep && this.page.goToStep("agreement").ok) {
      // The letters are drawn where the shown sheet's words stand, before anything is drawn over them.
      Letters.now();
      if (typeof this.page.focusStep === "function") {
        this.page.focusStep("#settle-result-title");
      } else {
        document.querySelector("#settle-result-title").focus();
      }
      // The sheet itself goes to the top of the window, so "Deal", the amounts and Tally House's
      // half are seen together (design/quest-board/p2b2), in a live run as in the recorded one. The
      // page's trip there ends the moment the visitor moves the page (board.js travel()). In a window
      // too low for all of a settlement that is performed, it goes where the letters, the price and the
      // seal are seen together.
      const facts = {id: answer.signed.receipt.id, outcome: this.outcome};
      if (typeof App.scrollToTop === "function") {
        App.scrollToTop(this.result, DealMoment.will(facts) ? () => DealMoment.place(this.result) : undefined);
      }
      // Then the hall's tools settle it before the visitor's eyes, once for each sheet.
      DealMoment.play(this.result, facts);
    } else if (answer.ok) {
      document.querySelector("#settle-message").focus();
    } else if (this.button.disabled) {
      // The refusal turned the button off, which would drop the focus to the page: move it
      // to the message that says why, and when Settle works again.
      document.querySelector("#settle-message").focus();
    }
  }

  /**
   * Check a receipt's signature in this browser with the signing key this site was built
   * with (SettleStep.pinnedKeys), never with a key read at the time. Then read the keys the
   * arbiter publishes (GET /keys), only to say when they differ from the pinned ones: the
   * check stands either way, and stands when they cannot be read.
   *
   * :param signed: {receipt, signature}.
   * :return: {ok, kid, text, keysNote}: whether it checks, the key's id, what to show, and
   *   a line about the published keys, or "".
   */
  async check(signed) {
    const kid = signed.signature.kid;
    const pinned = SettleStep.pinnedKeys;
    let result;
    if (!pinned.keys.some((key) => key.kid === kid)) {
      result = {ok: false, kid: kid, text: "Signature could not be checked: this arbiter's key is not the one this site was built with. Do not rely on this sheet."};
    } else {
      const verified = await verifyReceipt(signed, pinned);
      result = verified.ok
        ? {ok: true, kid: kid, text: `The signature matches this sheet. Checked in this browser with Tally House's signing key ${kid}, the one this site was built with.`}
        : {ok: false, kid: kid, text: `The signature does not check: ${verified.reason} Do not rely on this sheet.`};
    }
    result.keysNote = await this.publishedKeysNote(pinned);
    return result;
  }

  /**
   * Read the arbiter's published keys and compare its signing keys with the pinned ones.
   *
   * :param pinned: The pinned key set.
   * :return: A line to show when they differ or cannot be read, or "" when they match.
   */
  async publishedKeysNote(pinned) {
    const url = `${SettleTerms.ARBITER}keys`;
    const record = this.note("keys", url, "(nothing: a read of the arbiter's public keys)");
    let served = null;
    try {
      // The signed sheet waits for this read, so one that stalls is dropped and asked again.
      const response = await MoreTries.fetch(url);
      record.status = `Answered: HTTP ${response.status}`;
      const json = await response.json();
      if (response.ok && json && Array.isArray(json.keys)) {
        served = json;
      }
    } catch (error) {
      record.status = record.status || "No answer";
    }
    if (served === null) {
      return `The arbiter's published keys at ${url} could not be read. The check above used the key this site was built with.`;
    }
    if (SettleStep.signingKeyIds(served) !== SettleStep.signingKeyIds(pinned)) {
      return `The arbiter at ${url} now publishes a different signing key from the one this site was built with. The check above used the built-in key.`;
    }
    return "";
  }

  /**
   * Write a key set's signing keys as one comparable text: each key's id, curve and point,
   * sorted.
   *
   * :param keySet: {keys: [...]}.
   * :return: The text.
   */
  static signingKeyIds(keySet) {
    return keySet.keys
      .filter((key) => key && typeof key === "object" && key.kty === "EC" && (key.use === undefined || key.use === "sig"))
      .map((key) => [key.kid, key.crv, key.x, key.y].join(" "))
      .sort()
      .join("\n");
  }

  /**
   * Note one request this step sends, as it sends it.
   *
   * :param kind: "settle" or "keys".
   * :param url: Where it goes.
   * :param text: Exactly what it carries.
   * :return: The entry, so its outcome can be added.
   */
  note(kind, url, text) {
    const entry = {at: Date.now(), kind: kind, host: new URL(url).host, url: url, text: text, status: ""};
    this.sent.push(entry);
    return entry;
  }

  /**
   * Show the latest answer, when it is for the chosen option of the latest round.
   *
   * :param context: The step's context.
   */
  renderAnswer(context) {
    const message = document.querySelector("#settle-message");
    const current = this.answer !== null && this.answer.round === context.round.id && this.answer.option === context.option.id;
    // What is left of Tally House's limits, under the button, only when its answer said so;
    // a refusal says it in its own message instead.
    const refused = current && !this.answer.answer.ok && this.answer.answer.code === "too-many-attempts";
    const left = current && !refused ? SettleStep.attemptsLine(this.answer.attempts) : "";
    const leftLine = document.querySelector("#settle-attempts");
    leftLine.textContent = left;
    leftLine.hidden = left === "";
    App.setClass(message, "is-refusal", refused);
    if (!current) {
      this.clearSheet();
      message.textContent = this.pending !== null ? SettleStep.WAITING : "";
      this.drawn = null;
      return;
    }
    if (this.drawn === this.answer) {
      return;
    }
    this.drawn = this.answer;
    const answer = this.answer.answer;
    if (!answer.ok) {
      this.clearSheet();
      // The arbiter's own message names fields and kinds, never a value. After too many
      // attempts the page says when, in the visitor's own time, from the arbiter's retryAt.
      message.textContent = answer.code === "unreachable" ? answer.message : SettleStep.refusalText(answer, this.answer.attempts);
      return;
    }
    message.textContent = "";
    try {
      this.drawSheet(answer, context);
    } catch (error) {
      console.error("The sheet could not be shown.", error);
      this.notShown(answer.signed);
    }
  }

  /**
   * Take the sheet off the page.
   */
  clearSheet() {
    this.result.hidden = true;
    this.outcome = null;
    this.putBack();
    KeepSheet.set(null);
    this.resultBody.replaceChildren();
  }

  /**
   * Put the way back at the sheet's foot again, and a recorded run's sentence at its head, before the
   * sheet they stand on is taken away.
   */
  putBack() {
    for (const [node, place] of [[this.back, this.backPlace], [this.recorded, this.recordedPlace]]) {
      if (place && node.parentElement !== place) {
        place.append(node);
      }
    }
  }

  /**
   * What can be done with a settled sheet, beside its seal: keep it as a file, print it, and go back
   * to the terms. Each press does one thing, and what it did is said there, by the button's own words
   * or in the line under them (KeepSheet).
   *
   * :return: The element.
   */
  sheetNext() {
    const next = App.element("div", undefined, "sheet-next");
    const keep = App.element("button", KeepSheet.BUTTON, "btn");
    keep.id = "keep-sheet";
    keep.type = "button";
    const said = App.element("p", undefined, "sheet-said");
    said.setAttribute("role", "status");
    keep.addEventListener("click", () => {
      this.kept = KeepSheet.save(KeepSheet.ready).then((name) => {
        keep.textContent = KeepSheet.SENT;
        said.textContent = name;
      }, () => {
        said.textContent = KeepSheet.NOT_MADE;
      });
    });
    next.append(keep, said);
    if (KeepSheet.canPrint()) {
      const print = App.element("button", KeepSheet.PRINT, "step-back");
      print.id = "print-sheet";
      print.type = "button";
      print.addEventListener("click", () => {
        this.kept = KeepSheet.print().then((opened) => {
          said.textContent = opened ? KeepSheet.PRINT_SENT : KeepSheet.PRINT_UNSAID;
        });
      });
      next.append(print);
    }
    if (this.back) {
      next.append(this.back);
    }
    return next;
  }

  /**
   * When a sheet came but drawing it failed, say so in one line under Settle terms, with the two
   * ways on: the same terms can be sent again, and the sheet can be downloaded as it came. The line
   * says too when the sheet is not one to rely on, but not what it settles: that is in the file.
   *
   * :param signed: {receipt, signature}.
   */
  notShown(signed) {
    this.clearSheet();
    this.answered = null;
    const checks = this.answer.check.ok;
    let what = "Tally House signed its answer, but this page could not show the sheet.";
    if (!checks) {
      what = "An answer came, but this page could not show the sheet, and its signature did not check in this browser. Do not rely on it.";
    } else if (!SettleTerms.matchesRequest(signed.receipt, this.answer.body)) {
      what = "Tally House signed an answer, but for another request, and this page could not show the sheet. Do not rely on it.";
    }
    const link = SettleStep.downloadLink(signed, checks ? "download the signed sheet (JSON)" : "download the sheet as it came (JSON)");
    document.querySelector("#settle-message").replaceChildren(`${what} Press Settle terms again, or `, link, ".");
  }

  /**
   * A link that downloads a sheet, receipt and signature, as it came.
   *
   * :param signed: {receipt, signature}.
   * :param text: The link's words.
   * :param name: Its class, or none.
   * :return: The link.
   */
  static downloadLink(signed, text, name = undefined) {
    const link = App.element("a", text, name);
    link.setAttribute("href", `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(signed, null, 2))}`);
    link.setAttribute("download", `guild-street-sheet-${signed.receipt.id}.json`);
    return link;
  }

  /**
   * Draw the arbiter's sheet, whole, and show it.
   *
   * :param answer: From SettleTerms.readAnswer(), with a signed sheet.
   * :param context: The step's context.
   */
  drawSheet(answer, context) {
    const receipt = answer.signed.receipt;
    // The members' rules this visitor was shown before settling: a sheet that leaves one out says so.
    const shown = SettleTerms.rulesOf(context.option);
    const sheet = SettleTerms.sheet(receipt, shown);
    // A sheet is shown as settled only when its signature checks with the pinned key and it
    // answers the request sent. Otherwise the title and the first line say not to rely on it, and
    // where the signature did not check, so does the letterhead.
    const signatureOk = this.answer.check.ok;
    const matches = SettleTerms.matchesRequest(receipt, this.answer.body);
    const trusted = signatureOk && matches;
    const said = SettleStep.TITLES[sheet.outcome];
    this.result.hidden = false;
    // A signature that checks on a sheet for another request is still Tally House's: the page says
    // both, and calls only a sheet whose signature did not check "unverified".
    this.outcome = trusted ? sheet.outcome : (signatureOk ? "other-request" : "unverified");
    this.putBack();
    // A no-deal sheet has its own buttons back to what to change; one way back is enough.
    document.querySelector("#agreement-back").hidden = this.outcome === "no-deal";
    let look = sheet.outcome === "deal" ? "is-deal" : "is-nodeal";
    if (!trusted) {
      look = "is-unverified";
    }
    this.result.className = `sheet result ${look}`;
    // Only a signature that checks with the pinned key shows that Tally House signed the sheet.
    document.querySelector("#result-from-text").textContent = signatureOk ? SettleStep.FROM : SettleStep.FROM_UNVERIFIED;
    document.querySelector("#settle-result-title").textContent = trusted ? said : (signatureOk ? "Not this request" : "Not verified");
    // Who issued it and when, in words, on one line; the sheet's id and its exact time are
    // under "How it was checked" (verifyParts()).
    const issued = `${SettleStep.hostOf(sheet.issuer)}, ${SettleStep.issuedText(sheet.issuedAt)}`;
    document.querySelector("#settle-result-id").textContent = signatureOk
      ? `Issued by ${issued}`
      : `Unverified sheet, said to be issued by ${issued}`;
    // In reading order, the order the sheet shows: the terms (for a deal, what you pay, the
    // amounts, the terms and what is not covered), how the price was set and who signed it, then
    // the schedule and the fee line. What the sheet says of its price in this page's own words
    // (js/price-words.js) is said only of a sheet that checks and answers the request sent.
    const words = trusted ? PriceWords.of(receipt, this.answer.body) : null;
    const settled = sheet.outcome === "deal" && trusted;
    const letters = words ? Letters.build(words, settled ? SettleStep.seal() : null) : null;
    const signed = this.verifyParts(answer.signed, this.answer.check, words, sheet.price || "");
    // The page "Keep this sheet" prints, ready with the sheet it is of, and never with another.
    if (settled) {
      const issuedText = SettleStep.issuedText(sheet.issuedAt);
      KeepSheet.set(answer.signed, issuedText, KeepSheet.recordedText(this.page.replay, issuedText), shown);
      signed[0].append(this.sheetNext());
    } else {
      KeepSheet.set(null);
    }
    let parts;
    const schedule = [];
    if (sheet.outcome === "deal") {
      const deal = this.dealParts(sheet, words, (id) => trusted && SettleTerms.allowed(id, receipt.terms, this.answer.body.mandate.canGive));
      parts = deal.terms;
      schedule.push(deal.work);
    } else {
      parts = this.noDealParts(sheet, words, letters);
    }
    if (!matches) {
      const other = signatureOk ? "Tally House signed this sheet, but for another request" : "This sheet does not answer the request sent";
      // The same deadline, packages and team, without this request's nonce: it may be an older
      // answer, to another cap or other terms you could give. No receipt states those, except
      // the cap when no 2.5% step fits.
      const why = SettleTerms.settlesSame(receipt, this.answer.body)
        ? `${signatureOk ? "Tally House signed this sheet, but it" : "This sheet"} does not give back your request's code, so it may answer an earlier request. Do not rely on it. You can settle again.`
        : `${other}: its deadline, packages or team differ. Do not rely on it.`;
      parts.unshift(App.element("p", why, "answer-problem"));
    }
    if (!signatureOk) {
      parts.unshift(App.element("p", `This sheet says “${said}”, but its signature did not check in this browser, so nothing on it is confirmed. Do not rely on it.`, "answer-problem"));
    }
    // Step 4b (design/quest-board/p2b2, p11-letters): Tally House's half comes under the cut: the two
    // letters, the price that hangs between them, and Tally House's seal with who signed and how it
    // was checked beside it. The chirograph's place moves into the sheet's body, in reading order.
    // A sheet that settled nothing, or that does not check, is not cut: its signature line stands by
    // itself.
    this.chiro.replaceChildren(...(settled ? SettleStep.chirographParts(words, letters, signed) : []));
    if (settled && letters && this.recorded) {
      this.chiro.children[1].prepend(this.recorded);
    }
    this.chiro.hidden = !settled;
    parts.push(this.chiro);
    if (!settled) {
      parts.push(...signed);
    }
    // A difference in dates is said right above the schedule it is about. In a recorded run
    // they always differ, and the band says why at every step.
    this.answer.differences = sheet.outcome === "deal" ? SettleTerms.dateDifferences(receipt, context.option) : [];
    const line = this.page.replay ? "" : SettleTerms.differenceLine(this.answer.differences);
    if (line) {
      schedule.unshift(App.element("p", line, "dates-differ"));
    }
    parts.push(...schedule);
    if (sheet.outcome === "deal" && trusted) {
      parts.push(App.element("p", SettleTerms.NO_FEE, "fineprint"));
    }
    this.resultBody.replaceChildren(...parts);
    // Under the sheet, not on it: these are the page's words (skin.css hides it with the sheet).
    document.querySelector("#settle-left-out")?.replaceChildren(...SettleStep.leftOutParts(this.answer.leftOut));
    Letters.watch(letters);
  }

  /**
   * The sheet as a chirograph. The terms above are your half; under the zigzag cut is Tally House's:
   * how it set the price, as two opened letters and the price that hangs between them (js/letters.js),
   * and its seal, which hangs from the price's slip, with the signature's lines beside it. Only for a
   * deal whose signature checks and that answers the request sent.
   *
   * :param words: From PriceWords.of().
   * :param letters: From Letters.build(), or null.
   * :param signed: The signature's parts, from verifyParts().
   * :return: The parts, for #settle-chiro under the sheet's own parts.
   */
  static chirographParts(words, letters, signed = []) {
    const cut = App.element("div", undefined, "chiro-cut");
    cut.setAttribute("aria-hidden", "true");
    const half = App.element("section", undefined, "chiro-theirs");
    half.setAttribute("aria-label", "How the price was set");
    const says = App.element("h4", words.says ? undefined : "How the price was set", words.says ? "letters-say" : "visually-hidden");
    // a sentence to a line where it stands between the letters (board-world.css .is-over)
    (words.says ? words.says.split(/(?<=\.) /) : []).forEach((sentence, i) => says.append(...(i ? [" "] : []), App.element("span", sentence)));
    half.append(says);
    half.append(...(letters ? [letters] : []), ...signed);
    return [cut, half];
  }

  /**
   * Tally House's seal: only for a sheet whose signature checks and that answers the request sent.
   */
  static seal() {
    const seal = App.element("div", undefined, "chiro-seal");
    seal.setAttribute("aria-hidden", "true");
    return seal;
  }

  /**
   * Which of Tally House's limits refused a settlement, from its message: this team's limit
   * on different terms ("This team has already been asked …"), this address's settlements
   * ("Too many settlements from this address"), or another.
   *
   * :param answer: A refusal from SettleTerms.readAnswer(): {code, message}.
   * :return: "team", "address" or "other".
   */
  static refusalKind(answer) {
    const said = String(answer.message || "");
    if (answer.code === "too-many-attempts" && /^This team has already been asked\b/.test(said)) {
      return "team";
    }
    if (answer.code === "too-many-attempts" && /^Too many settlements from this address\b/.test(said)) {
      return "address";
    }
    return "other";
  }

  /**
   * Say why the arbiter did not settle, in one message. When a member changed a rule since the
   * answers, say what the visitor can do about it. After too many attempts (a
   * retryAt), say which limit and why it limits attempts, with its numbers from the
   * arbiter's own message or its Tally-Attempts header, never typed here. When Settle works
   * again is said once, in the visitor's own time, next to the button (render()), so the
   * arbiter's own time in UTC and its other advice are left out here.
   *
   * :param answer: A refusal from SettleTerms.readAnswer(): {code, message, retryAt}.
   * :param attempts: The answer's Tally-Attempts (readAttempts()), or null.
   * :return: The message.
   */
  static refusalText(answer, attempts = null) {
    if (answer.code === "rule-unknown") {
      // The arbiter tells a calling program to read the member's page again. Here only a fresh page
      // reads it again: asking again on the same page still holds the old rule (QA gate 16b).
      const named = /^.*? is not one of (.+?)'s working rules\b/.exec(answer.message);
      return `Tally House did not settle: ${named ? `${named[1]}'s` : "a member's"} rules have changed since the answers. Reload this page and ask the members again. Nothing was settled.`;
    }
    const until = Date.parse(answer.retryAt || "");
    if (answer.code !== "too-many-attempts" || !Number.isFinite(until)) {
      return `Tally House did not settle: ${answer.message}`;
    }
    const kind = SettleStep.refusalKind(answer);
    if (kind === "team") {
      const said = /asked (\d+) different questions about these kinds of work in (\d+) hours/.exec(answer.message);
      const team = attempts && attempts.team ? attempts.team : null;
      const limit = said ? Number(said[1]) : (team ? team.limit : null);
      const hours = said ? Number(said[2]) : (team ? team.hours : null);
      const how = limit === null
        ? "as many different sets of terms for this team as it takes"
        : `${limit} different sets of terms for this team${SettleStep.windowText(hours)}`;
      return `Tally House has answered ${how}, so that no one can find a member's private limit by trying again and again. Choose another team, or come back then. Nothing was settled.`;
    }
    if (kind === "address") {
      const address = attempts && attempts.address ? attempts.address : null;
      return `Tally House has settled as many times as it takes from your network address${SettleStep.windowText(address ? address.hours : null)}. Nothing was settled.`;
    }
    const first = /^.*?\.(?=\s|$)/.exec(answer.message);
    const reason = first ? first[0] : answer.message;
    return `Tally House did not settle: ${reason} It limits attempts, so that nobody can find someone's limit by trying again and again. Nothing was settled.`;
  }

  /**
   * The host of the sheet's issuer, such as "arbiter.guildstreet.site", or the issuer as
   * written when it is not an address.
   *
   * :param issuer: The receipt's issuer.
   * :return: The text.
   */
  static hostOf(issuer) {
    try {
      return new URL(issuer).host;
    } catch (error) {
      return String(issuer);
    }
  }

  /**
   * When a sheet was issued, in the visitor's own time, such as "Tue, Dec 15, 2026, 4:56 AM
   * GMT+9", or the receipt's time as written when it cannot be read.
   *
   * :param issuedAt: The receipt's issuedAt (ISO 8601).
   * :return: The text.
   */
  static issuedText(issuedAt) {
    const at = Date.parse(issuedAt);
    if (!Number.isFinite(at)) {
      return String(issuedAt);
    }
    return new Date(at).toLocaleString("en-US", {weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"});
  }

  /**
   * Build a deal's sheet: what you pay, the amounts, the terms and what is not covered, in that
   * order, and apart from them who does what and when, which the sheet shows after the
   * signature. Every value is the receipt's. The price is in the amounts and on its slip, and is not
   * said again among the terms.
   *
   * :param sheet: From SettleTerms.sheet().
   * :param words: From PriceWords.of(), or null for a sheet not to rely on.
   * :param allowed: Says whether the client's own request allowed a changed term, by its id
   *   (SettleTerms.allowed()): so the sheet says who changed it.
   * :return: {terms, work}: the parts in order, and the schedule's table.
   */
  dealParts(sheet, words = null, allowed = () => false) {
    const parts = [];
    if (words) {
      parts.push(App.element("p", words.lede, "price-why"));
    }
    const work = App.element("table", undefined, "term-table term-work");
    work.append(App.element("caption", "Who does what, and when"));
    const workHeads = ["Work", "Member", "Starts", "Done by", "Waits for"];
    work.append(SettleStep.row("th", workHeads));
    for (const entry of sheet.work) {
      const row = SettleStep.row("td", [entry.label, undefined, entry.start, entry.finish, entry.waits || "Nothing"], workHeads);
      row.children[1].append(SettleStep.who(entry.member, entry.host));
      work.append(row);
    }
    const amounts = App.element("table", undefined, "term-table term-amounts");
    amounts.append(App.element("caption", "Amounts"));
    const amountHeads = ["Member", "Public quote", words ? words.agreed : "Agreed"];
    amounts.append(SettleStep.row("th", amountHeads));
    for (const entry of sheet.amounts) {
      const row = SettleStep.row("td", [undefined, entry.publicQuote, undefined], amountHeads);
      row.children[0].append(SettleStep.who(entry.member, entry.host));
      row.children[2].append(...SettleStep.moved(entry.changed ? entry.publicQuote : null, entry.amount));
      amounts.append(row);
    }
    const total = App.element("tr", undefined, "total");
    const name = App.element("th", "Total");
    name.setAttribute("scope", "row");
    const agreed = App.element("td");
    agreed.setAttribute("data-label", amountHeads[2]);
    agreed.append(...SettleStep.moved(sheet.total.changed ? sheet.total.publicTotal : null, sheet.total.total));
    Letters.long(agreed, sheet.total.total);
    const publicTotal = App.element("td", sheet.total.publicTotal);
    publicTotal.setAttribute("data-label", amountHeads[1]);
    total.append(name, publicTotal, agreed);
    amounts.append(total);
    parts.push(amounts);
    const traded = App.element("dl", undefined, "traded");
    traded.setAttribute("aria-label", "Terms");
    const dates = SettleStep.moved(sheet.deadline.changed ? sheet.deadline.requested : null, sheet.deadline.agreed);
    if (sheet.deadline.changed && allowed("deadline")) {
      dates.unshift("You allowed this: ");
      if (sheet.deadline.why) {
        dates.push(App.element("span", `. ${sheet.deadline.why}`, "moved-word"));
      }
    }
    traded.append(SettleStep.trade("Deadline", sheet.deadline.changed, dates));
    for (const entry of sheet.conditions) {
      const row = SettleStep.trade("Condition", false, [SettleTerms.conditionText(entry), ...(entry.signed ? [] : [` ${SettleTerms.NOT_ON_SHEET}`])]);
      App.setClass(row, "is-condition", true);
      traded.append(row);
    }
    for (const term of sheet.terms) {
      traded.append(SettleStep.trade(term.title, term.changed, [term.changed ? `${allowed(term.id) ? "You allowed this" : "Changed"}: ${term.text}` : term.text]));
    }
    parts.push(traded);
    if (sheet.late) {
      parts.push(App.element("p", sheet.late, "deadline-why"));
    }
    parts.push(...SettleStep.notCoveredParts(sheet));
    return {
      terms: parts,
      work: work,
    };
  }

  /**
   * What stands over the changes that might help when there is no deal.
   */
  static NO_LIMITS = "Tally House names no one's limit, only changes that might help:";

  /**
   * Build a no-deal answer: no one's limits, only the kinds of change that might help. When the
   * price was in the way, the two letters stand apart with nothing between them.
   *
   * :param sheet: From SettleTerms.sheet().
   * :param words: From PriceWords.of(), or null for a sheet not to rely on.
   * :param letters: From Letters.build(), or null.
   * :return: The parts, in order.
   */
  noDealParts(sheet, words = null, letters = null) {
    const parts = [App.element("p", words ? words.lede : "Not on these terms.", "nodeal-line")];
    if (letters) {
      parts.push(letters);
    }
    const advice = App.element("div", undefined, "nodeal-advice");
    advice.append(App.element("p", SettleStep.NO_LIMITS));
    const list = App.element("ul");
    for (const hint of sheet.hints) {
      list.append(App.element("li", hint));
    }
    advice.append(list);
    parts.push(advice);
    parts.push(...SettleStep.notCoveredParts(sheet));
    const actions = App.element("div", undefined, "row nodeal-actions");
    // Each goes back to the step that holds what to change, then to the field or heading.
    actions.append(
      App.button("Change my terms", "Change my terms", this.backTo.bind(this, "settle", "#settle-cap")),
      App.button("Try another team", "Try another team", this.backTo.bind(this, "teams", "#teams-heading")),
    );
    parts.push(actions);
    return parts;
  }

  /**
   * The signature lines: that anyone can check it, the check in this browser, and how. Who signed is
   * the sheet's letterhead (FROM).
   *
   * :param signed: {receipt, signature}.
   * :param check: From check().
   * :param words: From PriceWords.of(), or null for a sheet not to rely on.
   * :param price: The arbiter's own sentence on how it set the price, or "".
   * :return: The parts.
   */
  verifyParts(signed, check, words = null, price = "") {
    const block = App.element("div", undefined, check.ok ? "verify" : "verify is-unverified");
    block.append(App.element("p", check.ok ? SettleTerms.SIGNED : SettleTerms.NOT_SIGNED, check.ok ? "verified" : "unverified"));
    // A check that failed, and published keys that differ, are said in the open. A check
    // that passed, the download and how anyone can check it fold under one line: the
    // signature line above already says it is signed and can be checked.
    const how = App.element("details", undefined, "verify-more");
    how.append(App.element("summary", check.ok ? "How it was checked" : "How to check it"));
    if (check.ok) {
      how.append(App.element("p", check.text, "verify-result"));
    } else {
      block.append(App.element("p", check.text, "verify-result"));
    }
    if (check.keysNote) {
      block.append(App.element("p", check.keysNote, "verify-keys"));
    }
    // How the price was set, in the arbiter's own signed words, and what the price gives away of the
    // other side's limit, with Tally House's own table of it (sites/arbiter/index.html #learn).
    if (words && price) {
      how.append(App.element("p", `How Tally House put it: “${price}”`, "verify-price"));
    }
    if (words) {
      const learn = App.element("p", words.range ? `${words.range} ` : "", "verify-learn");
      const table = App.element("a", "What each side can learn");
      table.setAttribute("href", `${SettleTerms.ARBITER}#learn`);
      table.setAttribute("target", "_blank");
      table.setAttribute("rel", "noopener noreferrer");
      learn.append(table);
      how.append(learn);
    }
    // The sheet's id and the exact time it was issued, as the receipt has them.
    how.append(App.element("p", `Term sheet ${signed.receipt.id}, issued at ${signed.receipt.issuedAt}.`, "result-proof"));
    how.append(SettleStep.downloadLink(signed, check.ok ? "Download the signed sheet (JSON)" : "Download the sheet as it came (JSON)", "btn btn-secondary btn-sm"));
    how.append(App.element("p", `Anyone can check it: with the arbiter's public keys at ${SettleTerms.ARBITER}keys and its verify.js, or by posting it to ${SettleTerms.ARBITER}verify.`, "fineprint"));
    block.append(how);
    return [block];
  }

  /**
   * The lines for packages the sheet leaves out: "Not covered: <label>." once, then the
   * arbiter's sentence. (The sample profiles are named once, at the foot of the page.)
   *
   * :param sheet: From SettleTerms.sheet().
   * :return: The parts.
   */
  static notCoveredParts(sheet) {
    const parts = [];
    for (const item of sheet.notCovered) {
      const line = App.element("p", undefined, "not-covered");
      line.append(App.element("strong", `Not covered: ${item.label}.`));
      if (item.text) {
        line.append(App.element("span", ` ${item.text}`));
      }
      parts.push(line);
    }
    return parts;
  }

  /**
   * The lines for work the visitor asked for that never became a package (App.notOnBoard()),
   * beside what the signed sheet leaves out: Tally House settles packages only, so these are
   * the page's own words, and each says that the signed sheet does not name it.
   *
   * :param leftOut: The pieces, from App.notOnBoard() when the visitor settled.
   * :return: The parts.
   */
  static leftOutParts(leftOut) {
    const parts = [];
    for (const entry of leftOut || []) {
      const line = App.element("p", undefined, "not-covered");
      line.append(App.element("strong", `Not covered: ${AskedWork.title(entry)}.`), App.element("span", ` ${AskedWork.sheetText(entry)}`));
      parts.push(line);
    }
    return parts;
  }

  /**
   * Build a table row of header or data cells. An undefined text leaves a cell empty, for
   * the caller to fill. Data cells can carry their column's name, which a narrow screen
   * shows beside each value when the table becomes a list (styles.css).
   *
   * :param cell: "th" or "td".
   * :param texts: The cells' texts.
   * :param heads: The column names, for data cells, or none.
   * :return: The row.
   */
  static row(cell, texts, heads = null) {
    const row = App.element("tr", undefined, cell === "th" ? "head-row" : undefined);
    texts.forEach((text, index) => {
      const node = App.element(cell, text);
      if (cell === "th") {
        node.setAttribute("scope", "col");
      } else if (heads) {
        node.setAttribute("data-label", heads[index]);
      }
      row.append(node);
    });
    return row;
  }

  /**
   * A member on the sheet: their name and their site's address.
   *
   * :param name: The name.
   * :param host: The site's address, such as "localhost:8081".
   * :return: The element.
   */
  static who(name, host) {
    const who = App.element("span", undefined, "who");
    who.append(App.element("b", name), App.element("span", host, "addr"));
    return who;
  }

  /**
   * A value that may have changed: "was" and the earlier one struck through, then "now"
   * and the agreed one. The words are on the page, so a screen reader and a copy of the
   * text read "was … , now …", not a range of dates.
   *
   * :param before: The earlier value, or null when it did not change.
   * :param after: The agreed value.
   * :return: The nodes.
   */
  static moved(before, after) {
    if (before === null) {
      return [App.element("span", after)];
    }
    return [
      App.element("span", "was ", "moved-word"),
      App.element("s", before),
      App.element("span", ", now ", "moved-word"),
      App.element("span", after, "moved-to"),
    ];
  }

  /**
   * One term tile: its name and value, tinted when it changed.
   *
   * :param title: The term's name.
   * :param changed: Whether it changed.
   * :param nodes: The value's nodes or texts.
   * :return: The tile.
   */
  static trade(title, changed, nodes) {
    const tile = App.element("div", undefined, changed ? "trade moved" : "trade");
    const value = App.element("dd");
    value.append(...nodes);
    tile.append(App.element("dt", title), value);
    return tile;
  }

  /**
   * Put focus on a page element, such as a field to change.
   *
   * :param selector: The element's id selector.
   */
  static focus(selector) {
    document.querySelector(selector).focus();
  }

  /**
   * Go back to one of the board's steps, which keeps everything on it, and put focus on a
   * field or heading there.
   *
   * :param step: The step's id, such as "settle".
   * :param selector: The element's id selector.
   */
  backTo(step, selector) {
    if (typeof this.page.goToStep === "function") {
      this.page.goToStep(step);
    }
    // The step tabs stay in view (board.js revealSteps()); then focus does not scroll again.
    if (typeof this.page.revealSteps === "function" && this.page.revealSteps()) {
      document.querySelector(selector).focus({preventScroll: true});
      return;
    }
    SettleStep.focus(selector);
  }

  /**
   * Show what left this browser on this visit from the page's own code: the sentences and
   * reads the board's connector sent (js/member-calls.js) and the requests this step sent,
   * oldest first, each with exactly what it carried. What members' agents read from their
   * own sites while they decide is not in it; the panel's note says so.
   */
  renderSent() {
    const calls = this.page.calls;
    const entries = [];
    for (const entry of calls && Array.isArray(calls.sent) ? calls.sent : []) {
      // T28 part C: the visitor's shop is in this browser, logged apart from members' sites.
      if (entry.yours) {
        entries.push(entry.kind === "sentence"
          ? {at: entry.at, what: "Sentence to your shop's agent", to: SettleStep.yoursDestination(entry), text: entry.text, status: ""}
          : {at: entry.at, what: `Read from your shop's page: ${entry.name}`, to: "Your shop's page (this browser), through its bridge", text: entry.text, status: ""});
        continue;
      }
      const name = SettleStep.memberName(entry.handle);
      if (entry.kind === "sentence") {
        entries.push({at: entry.at, what: `Sentence to ${name}'s agent`, to: SettleStep.agentDestination(name, entry), text: entry.text, status: ""});
      } else {
        entries.push({at: entry.at, what: `Read from ${name}'s site: ${entry.name}`, to: `${name}'s site (${entry.host}), through its bridge`, text: entry.text, status: ""});
      }
    }
    for (const entry of this.sent) {
      entries.push({
        at: entry.at,
        what: entry.kind === "settle" ? "Settle request, with your private terms" : "Read of the arbiter's public keys",
        to: `The arbiter (${entry.url})`,
        text: entry.text,
        status: entry.status,
      });
    }
    entries.sort((left, right) => left.at - right.at);
    const sent = calls && Array.isArray(calls.sent) ? calls.sent : [];
    // Reads of the visitor's shop's page are not reads of members' sites: they are left out
    // of that number, and its sentences are counted apart (README 4.6).
    const counts = {
      sentences: sent.filter((entry) => entry.kind === "sentence" && !entry.yours).length,
      reads: sent.filter((entry) => entry.kind === "read" && !entry.yours).length,
      yours: sent.filter((entry) => entry.kind === "sentence" && entry.yours).length,
      arbiter: this.sent.length,
    };
    // a count of nothing is said in the open log, not on the one line it is folded to (board-world.css)
    const fact = (text, count) => App.element("li", text, count ? undefined : "is-open-only");
    const facts = [fact(`${Figures.count(counts.sentences, "sentence", "sentences")} to members' agents`, counts.sentences)];
    if (counts.yours) {
      facts.push(fact(`${counts.yours} to your shop's agent, in this browser`, counts.yours));
    }
    facts.push(
      fact(`${Figures.count(counts.reads, "read", "reads")} of members' sites`, counts.reads),
      fact(`${Figures.count(counts.arbiter, "request", "requests")} to Tally House`, counts.arbiter),
    );
    const notListed = document.querySelector("#activity-not-listed");
    if (notListed) {
      notListed.textContent = counts.yours ? `${SettleStep.NOT_LISTED} ${SettleStep.NOT_LISTED_YOURS}` : SettleStep.NOT_LISTED;
    }
    // The model the assistant and members' agents ran on, as the runtime reports it
    // (docs/02 section 5, principle 3). Before the assistant has loaded there is none.
    if (this.page.modelInUse) {
      facts.push(fact(`Model: ${this.page.modelInUse}`, 0));
    }
    const replay = this.page.replay;
    if (replay) {
      facts.push(fact(`${Figures.count(replay.log.length, "item", "items")} replayed, not sent`, replay.log.length));
    }
    document.querySelector("#activity-facts").replaceChildren(...facts);
    this.renderReplayed(replay);
    document.querySelector("#activity-empty").hidden = entries.length > 0 || Boolean(replay && replay.log.length);
    const table = document.querySelector("#activity-log");
    if (!entries.length) {
      table.replaceChildren();
      return;
    }
    // Each data cell carries its column's name: on a narrow screen every row becomes a short
    // list with the names above the values (styles.css), so no column is squeezed to a letter.
    const heads = ["Time", "What", "Where it went", "Exactly what was sent"];
    const rows = [SettleStep.row("th", heads)];
    for (const entry of entries) {
      const row = SettleStep.row("td", [SettleStep.clock(entry.at), entry.status ? `${entry.what}. ${entry.status}` : entry.what, entry.to, undefined], heads);
      row.children[3].append(App.element("pre", entry.text, "sent-text"));
      rows.push(row);
    }
    table.replaceChildren(...rows);
  }

  /**
   * List what a recorded run replayed, apart from what this page sent: each item, when it
   * was recorded and on which model, and its exact words. Nothing in it left this browser.
   *
   * :param replay: The board's replay facts ({recordedOn, model, log}), or null.
   */
  renderReplayed(replay) {
    const section = document.querySelector("#activity-replayed");
    section.hidden = !replay;
    if (!replay) {
      document.querySelector("#replayed-list").replaceChildren();
      return;
    }
    document.querySelector("#replayed-note").textContent = `No AI model was called on this visit; these came from the run under How it was recorded, at the top of the board. Everything in the table below was live: this page's reads of each member's site and its requests to Tally House.`;
    const items = replay.log.map((entry) => {
      const item = App.element("li", undefined, "replayed-item");
      item.append(App.element("p", `${SettleStep.clock(entry.at)} · ${entry.what}`, "replayed-what"), App.element("pre", entry.text, "sent-text"));
      return item;
    });
    document.querySelector("#replayed-list").replaceChildren(...items);
  }

  /**
   * Where a sentence to a member's agent went, and where that agent's model calls went:
   * Guild Street's relay (it pays, no key) or the visitor's own provider (on their key).
   *
   * :param name: The member's name.
   * :param entry: The connector's note, with host and models (MemberCalls.modelRoute).
   * :return: The text for the "Where it went" column.
   */
  static agentDestination(name, entry) {
    const agent = `${name}'s agent (${entry.host}), run in this browser`;
    if (entry.models && entry.models.paidBySite) {
      return `${agent}; its model calls go through Guild Street's relay (${entry.models.host}), paid for by Guild Street`;
    }
    return `${agent} on your AI key`;
  }

  /**
   * Where a sentence to the visitor's shop's agent went: nowhere outside this browser but the
   * AI model, which every member's agent's sentence reaches too.
   *
   * :param entry: The connector's note, with models (MemberCalls.modelRoute).
   * :return: The text for the "Where it went" column.
   */
  static yoursDestination(entry) {
    const agent = "Your shop (this browser): its agent runs in this browser";
    if (entry.models && entry.models.paidBySite) {
      return `${agent}; its model calls go through Guild Street's relay (${entry.models.host}), paid for by Guild Street`;
    }
    return `${agent} on your AI key`;
  }

  /**
   * A member's name from the directory, or from the members the visitor added by address, or
   * their handle.
   *
   * :param handle: The handle.
   * :return: The name.
   */
  static memberName(handle) {
    const member = Directory.MEMBERS.find((entry) => entry.handle === handle) || Directory.added.find((entry) => entry.handle === handle);
    return member ? member.name : handle;
  }

  /**
   * Write a moment as the visitor's local time of day, such as "14:02:09".
   *
   * :param at: Milliseconds.
   * :return: The time.
   */
  static clock(at) {
    const date = new Date(at);
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map((value) => String(value).padStart(2, "0")).join(":");
  }
}

// Start only on the desk's page, after the board. Tests import this file with a stand-in
// page, as index.html loads it.
if (typeof document !== "undefined" && document.querySelector("#settle") && App.page) {
  SettleStep.step = new SettleStep(App.page);
  SettleStep.step.start();
}
