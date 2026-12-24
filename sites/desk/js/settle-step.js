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
//    anything is sent. The button sends that text and nothing else.
// 4. The answer: a signed term sheet (deal or no deal), checked in this browser with
//    js/verify-receipt.js (a generated copy of the arbiter's own check) and the arbiter's
//    signing key pinned at build time (js/arbiter-config.js), or the arbiter's refusal.
//    The keys the arbiter serves at GET /keys are read too, only to say when they differ.
//    The sheet is headed "From Tally House, the arbiter" and built in reading order: the
//    price sentence, the amounts, the terms, what is not covered, the signature, the
//    schedule and the fee line, so a screen reader meets it as the eye does. A sheet whose
//    signature does not check, or that answers another request, says so from the
//    letterhead and the title down: nothing on it looks settled. No seal or stamp.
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
import { App } from "./board.js";
import { DealMoment } from "./deal-moment.js";
import { Directory } from "./directory.js";
import { Figures } from "./figures.js";
import { PrivateBudget } from "./private-budget.js";
import { SettleTerms } from "./settle-terms.js";
import { verifyReceipt } from "./verify-receipt.js";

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
   * The sheet's letterhead: who it is from, and what it says when its signature did not
   * check in this browser, so it never claims a sender it cannot show.
   */
  static FROM = "From Tally House, the arbiter";
  static FROM_UNVERIFIED = "Not verified as from Tally House, the arbiter";

  /**
   * What the page says while the settle request is on its way.
   */
  static WAITING = "Waiting for the arbiter's answer.";

  /**
   * The longest wait setTimeout takes, in milliseconds.
   */
  static MAX_TIMER = 2147483647;

  /**
   * What the log does not list, as index.html has it, and the sentence added once the
   * visitor's shop was asked (T28 part C; design/t28/README.md, 4.6).
   */
  static NOT_LISTED = "Not listed: while each asked member's agent decides, it runs in this browser and reads its own site through that site's bridge (its profile and quotes); the runtime loads each asked member's agent files from their site; and the model calls of the assistant and of members' agents go through Guild Street's relay to its AI provider when you have added no key of your own, or straight to your own provider, on your key. None of them carries your budget cap or what you can give.";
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
    // Why the cap the client last typed was refused, or "" when it was kept.
    this.capProblem = "";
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
    // What the sheet shown says, "deal", "no-deal" or "unverified" (TITLES), or
    // null when none is shown. The board names its Agreement step for it.
    this.outcome = null;
    // The last request the arbiter answered, {round, option, text}, so the same request is
    // not sent again until the terms or the team change; or null.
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
  }

  /**
   * Fill the choices, connect the fields and the button, follow the board and show the
   * step as the board is now.
   */
  start() {
    const days = SettleTerms.EXTRA_DAYS.map((value) => App.option(String(value), value === 0 ? "No later deadline" : `Up to ${value} days later`));
    this.extraField.replaceChildren(...days);
    this.extraField.value = "0";
    const shares = SettleTerms.UPFRONT.map((value) => App.option(String(value), value === 0 ? "No upfront payment" : `Up to ${value}% upfront`));
    this.upfrontField.replaceChildren(...shares);
    this.upfrontField.value = "0";
    this.capField.addEventListener("input", this.onCapInput.bind(this));
    this.capField.addEventListener("change", this.onCapChange.bind(this));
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
   * later deadline, the revisions and portfolio choices, and the packages settled without.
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
    return [
      ["To", `Tally House, the arbiter, at ${target}`],
      ["Team", team.join("; ")],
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
    ];
  }

  /**
   * Say in one sentence what the request to the arbiter carries, after "What goes to Tally
   * House:", from the same body the button sends and the same option it was built from, as
   * sendsLines() does, so no figure is typed here: the team, its packages and any it settles
   * without, the deadline (in a recorded run, the one the board shows: the body carries it),
   * the cap, and what the client can give, in this order, only what is given.
   *
   * :param body: The body SettleTerms.buildRequest() built.
   * :param option: The team option it was built from (MemberRound.optionState()).
   * :param replay: The board's replay facts in a recorded run, or null; kept for callers, the
   *   sentence no longer depends on it.
   * :return: The sentence, starting in lower case: "your team, its packages, …".
   */
  static sendsSentence(body, option, replay = null) {
    const given = body.mandate.canGive;
    const label = (kind) => {
      const left = option.notCovered.find((item) => item.kind === kind);
      const taken = option.work.find((entry) => entry.kind === kind);
      return left ? left.label : (taken ? taken.package : kind);
    };
    const packages = body.notCovered.length
      ? `its packages (without ${SettleTerms.listText(body.notCovered.map(label))})`
      : "its packages";
    let deadline = "no deadline";
    if (body.deadline) {
      deadline = `the deadline ${Figures.dayText(body.deadline)}`;
    }
    const gives = [];
    if (given.upfrontUpToPct > 0) {
      gives.push(`up to ${given.upfrontUpToPct}% upfront`);
    }
    if (given.extraDays > 0) {
      gives.push(`up to ${Figures.count(given.extraDays, "day", "days")} more`);
    }
    if (given.oneRevisionRound) {
      gives.push("one round of revisions");
    }
    if (given.showInPortfolio) {
      gives.push("portfolio use");
    }
    return `your team, ${packages}, ${deadline}, your $${SettleStep.capText(body.mandate.budgetCap.amount)} cap and what you can give: ${gives.length ? SettleTerms.listText(gives) : "nothing"}.`;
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
    this.renderTeam(context.option);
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
    const everyoneAnswered = context.option.notCovered.every((item) => context.round.everyoneAnswered(item.kind));
    const nobodyAsked = context.option.notCovered.every((item) => !context.round.wasAsked(item.kind));
    document.querySelector("#settle-without-text").textContent = SettleTerms.withoutText(context.option.notCovered, everyoneAnswered, nobodyAsked);
    if (!context.option.notCovered.length) {
      this.withoutBox.checked = false;
    }
    const built = SettleTerms.buildRequest({
      packages: context.round.packages,
      deadline: this.deadlineToSend(context),
      option: context.option,
      mandate: this.mandate(),
    });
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
    const wait = this.waitFor(context);
    if (wait) {
      needs.push(this.blocked.kind === "team"
        ? `Settle terms works again for this team after ${SettleStep.momentText(wait)}.`
        : `Settle terms works again after ${SettleStep.momentText(wait)}.`);
    } else if (text !== null && this.isAnswered(context, text)) {
      needs.push("The arbiter has already answered exactly this request. Change your terms, or choose another team, to settle again.");
    }
    if (built.ok) {
      this.shown = {text: text, body: built.body};
      document.querySelector("#settle-body").textContent = this.shown.text;
      // That it counts settlements, so no one can find a limit by trying again and again,
      // is said once, in the notice at the page's foot.
      // One sentence after "What goes to Tally House:", from the body the button sends; the
      // list and the exact request are folded under "Show what it carries".
      document.querySelector("#settle-sentence").textContent = SettleStep.sendsSentence(built.body, context.option, this.page.replay);
      this.renderSends(SettleStep.sendsLines(built.body, context.option, target, this.page.replay));
      document.querySelector("#settle-approval").textContent = `Settle terms is your approval to send exactly this to ${new URL(target).host}.`;
    } else {
      this.shown = null;
      document.querySelector("#settle-body").textContent = "";
      document.querySelector("#settle-sentence").textContent = "";
      this.renderSends(null);
      document.querySelector("#settle-approval").textContent = "The request appears here, exactly as it will be sent, once your terms are in.";
    }
    document.querySelector("#settle-needs").textContent = needs.join(" ");
    // While the request is on its way the button is off and says "Settling…", and the message under
    // it, which has the focus, says what the page waits for (settle()): once, not in two lines.
    this.button.disabled = needs.length > 0 || this.pending !== null;
    this.button.textContent = this.pending !== null ? "Settling…" : "Settle terms";
    this.renderAnswer(context);
    // The visitor filling in the terms makes the sentence above the button longer: keep the
    // button in the window (board.js keepSettleInView()).
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (typeof this.page.keepSettleInView === "function" && active && typeof this.section.contains === "function" && this.section.contains(active)) {
      this.page.keepSettleInView();
    }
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
   * Say whether the arbiter already answered this exact request for this team.
   *
   * :param context: The step's context.
   * :param text: The request text the approval would show.
   * :return: True when it did.
   */
  isAnswered(context, text) {
    const answered = this.answered;
    return answered !== null && answered.round === context.round.id && answered.option === context.option.id && answered.text === text;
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
   * dates, as the team options gave them.
   *
   * :param option: The chosen option.
   */
  renderTeam(option) {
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
    // N4 (pre-deploy QA 12/17): in a recorded run the team's dates count from the recording's
    // day, while the request's deadline above counts from today: said once, as Teams says it.
    const recorded = document.querySelector("#settle-team-recorded");
    if (recorded) {
      const replay = this.page.replay;
      const day = replay && Figures.isDate(replay.recordedOn) ? Figures.dayText(replay.recordedOn) : "";
      recorded.textContent = day ? `Dates as recorded, counted from ${day}.` : "";
      recorded.hidden = !day;
    }
    const lines = option.work.map((entry) => App.element("li", `${entry.package}: ${entry.member}, ${entry.start.day} to ${entry.finish.day}`));
    for (const item of option.notCovered) {
      lines.push(App.element("li", `Not covered: ${item.label}`, "option-not-covered"));
    }
    document.querySelector("#settle-team-work").replaceChildren(...lines);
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
    // could not be reached or failed on its side may be tried again.
    if (status === 429) {
      const until = Date.parse(answer.retryAt || "");
      if (Number.isFinite(until)) {
        this.blocked = {round: context.round.id, option: context.option.id, until: until, kind: SettleStep.refusalKind(answer)};
        this.wakeAt(until);
      }
    } else if (status > 0 && status < 500) {
      this.answered = {round: context.round.id, option: context.option.id, text: shown.text};
    }
    this.answer = {
      round: context.round.id,
      option: context.option.id,
      body: shown.body,
      answer: answer,
      attempts: attempts,
      check: check,
      differences: answer.ok && answer.signed.receipt.outcome === "deal"
        ? SettleTerms.dateDifferences(answer.signed.receipt, context.option)
        : [],
    };
    this.render();
    // A sheet opens the board's Agreement step, which shows it; its title takes focus, with
    // the step tabs kept in view.
    if (answer.ok && this.page.goToStep && this.page.goToStep("agreement").ok) {
      if (typeof this.page.focusStep === "function") {
        this.page.focusStep("#settle-result-title");
      } else {
        document.querySelector("#settle-result-title").focus();
      }
      // The sheet itself goes to the top of the window, so "Deal", the amounts and Tally House's
      // half are seen together (design/quest-board/p2b2), in a live run as in the recorded one. The
      // page's trip there ends the moment the visitor moves the page (board.js travel()).
      if (typeof App.scrollToTop === "function") {
        App.scrollToTop(this.result);
      }
      // Then the hall's tools settle it before the visitor's eyes, once for each sheet.
      DealMoment.play(this.result, {id: answer.signed.receipt.id, outcome: this.outcome});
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
        ? {ok: true, kid: kid, text: `Checked in this browser with the arbiter's signing key ${kid}, the one this site was built with: the signature matches this sheet.`}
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
      const response = await fetch(url);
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
      this.result.hidden = true;
      this.resultBody.replaceChildren();
      message.textContent = this.pending !== null ? SettleStep.WAITING : "";
      this.drawn = null;
      this.outcome = null;
      return;
    }
    if (this.drawn === this.answer) {
      return;
    }
    this.drawn = this.answer;
    const answer = this.answer.answer;
    if (!answer.ok) {
      this.result.hidden = true;
      this.outcome = null;
      this.resultBody.replaceChildren();
      // The arbiter's own message names fields and kinds, never a value. After too many
      // attempts the page says when, in the visitor's own time, from the arbiter's retryAt.
      message.textContent = answer.code === "unreachable" ? answer.message : SettleStep.refusalText(answer, this.answer.attempts);
      return;
    }
    message.textContent = "";
    const receipt = answer.signed.receipt;
    let sheet;
    try {
      sheet = SettleTerms.sheet(receipt);
    } catch (error) {
      this.result.hidden = true;
      this.outcome = null;
      this.resultBody.replaceChildren();
      message.textContent = "The arbiter's answer is signed, but it cannot be read as a term sheet. Nothing is shown from it.";
      return;
    }
    // A sheet is shown as settled only when its signature checks with the pinned key and it
    // answers the request sent. Otherwise the letterhead, the title and the first line all
    // say not to rely on it.
    const signatureOk = this.answer.check.ok;
    const matches = SettleTerms.matchesRequest(receipt, this.answer.body);
    const trusted = signatureOk && matches;
    const said = SettleStep.TITLES[sheet.outcome];
    this.result.hidden = false;
    this.outcome = trusted ? sheet.outcome : "unverified";
    // A no-deal sheet has its own buttons back to what to change; one way back is enough.
    document.querySelector("#agreement-back").hidden = this.outcome === "no-deal";
    let look = sheet.outcome === "deal" ? "is-deal" : "is-nodeal";
    if (!trusted) {
      look = "is-unverified";
    }
    this.result.className = `sheet result ${look}`;
    // Only a signature that checks with the pinned key shows the sheet is Tally House's.
    document.querySelector("#result-from-text").textContent = signatureOk ? SettleStep.FROM : SettleStep.FROM_UNVERIFIED;
    document.querySelector("#settle-result-title").textContent = trusted ? said : (signatureOk ? "Not this request" : "Not verified");
    // Who issued it and when, in words, on one line; the sheet's id and its exact time are
    // under "How it was checked" (verifyParts()).
    const issued = `${SettleStep.hostOf(sheet.issuer)}, ${SettleStep.issuedText(sheet.issuedAt)}`;
    document.querySelector("#settle-result-id").textContent = trusted
      ? `Issued by ${issued}`
      : `Unverified sheet, said to be issued by ${issued}`;
    // In reading order, the order the sheet shows: the terms (for a deal, the price
    // sentence, the amounts, the terms and what is not covered), the signature, then the
    // schedule and the fee line. When the arbiter shared the visitor's cap, the total is
    // the cap: the sheet says so under the amounts rather than leave it to be noticed.
    let parts;
    const schedule = [];
    if (sheet.outcome === "deal") {
      const deal = this.dealParts(sheet, SettleStep.totalIsCap(receipt, this.answer.body));
      parts = deal.terms;
      schedule.push(deal.work);
    } else {
      parts = this.noDealParts(sheet);
    }
    if (!matches) {
      parts.unshift(App.element("p", "This sheet does not answer the request sent: its deadline, packages or team differ. Do not rely on it.", "answer-problem"));
    }
    if (!signatureOk) {
      parts.unshift(App.element("p", `This sheet says “${said}”, but its signature did not check in this browser, so nothing on it is confirmed. Do not rely on it.`, "answer-problem"));
    }
    // Step 4b, second pass (design/quest-board/p2b2): Tally House's half comes right under the
    // amounts and the terms, before the signature, so the deal, its figures and the tally stick
    // are seen together (blind review 12/16: the stick was a page below "Deal"). The chirograph's
    // place moves into the sheet's body, in reading order; for a sheet that is not a deal it
    // stays there, empty and hidden.
    const chiro = document.querySelector("#settle-chiro");
    if (chiro) {
      chiro.replaceChildren(...(sheet.outcome === "deal" ? SettleStep.chirographParts(receipt, this.answer.body, trusted, sheet.price) : []));
      chiro.hidden = sheet.outcome !== "deal";
      parts.push(chiro);
    }
    parts.push(...this.verifyParts(answer.signed, this.answer.check));
    // A difference in dates is said right above the schedule it is about.
    const line = this.page.replay && this.answer.differences.length
      ? SettleStep.replayDatesLine(this.page.replay)
      : SettleTerms.differenceLine(this.answer.differences);
    if (line) {
      schedule.unshift(App.element("p", line, "dates-differ"));
    }
    parts.push(...schedule);
    if (sheet.outcome === "deal" && trusted) {
      parts.push(App.element("p", SettleTerms.NO_FEE, "fineprint"));
    }
    this.resultBody.replaceChildren(...parts);
  }

  /**
   * Step 4b (design/quest-board/p2b): the sheet as a chirograph. The terms above are your
   * half; under the zigzag cut through "Tally House" (written across both halves) is Tally
   * House's half: the tally stick, notched every 2.5%, cut where the price was settled, a
   * string where your budget needed it, and past the cut the team's own limit under wax (the
   * page does not know it and draws no place for it). Tally House's seal hangs from its half
   * only when the signature checks and the sheet answers the request sent. Every position is
   * worked out here from the signed receipt and the request sent; no new figure is shown.
   *
   * :param receipt: The signed receipt.
   * :param body: The request sent.
   * :param trusted: True when the signature checks and the sheet answers the request.
   * :param price: The arbiter's own sentence on the price ("… in steps of 2.5%: 10% off every
   *   public quote."), or "".
   * :return: The parts, for #settle-chiro under the sheet's own parts.
   */
  static chirographParts(receipt, body, trusted, price = "") {
    const cut = App.element("div", undefined, "chiro-cut");
    cut.setAttribute("aria-hidden", "true");
    const half = App.element("section", undefined, "chiro-theirs");
    half.setAttribute("aria-label", "Tally House's half");
    half.append(App.element("h4", "Tally House's half"));
    const stick = SettleStep.tallyStick(receipt, body, price);
    if (stick) {
      half.append(App.element("p", SettleStep.STICK_SAYS, "tally-says"), stick);
    }
    const parts = [cut, half];
    if (trusted) {
      // hung from the sheet itself, below Tally House's half
      const seal = App.element("div", undefined, "chiro-seal");
      seal.setAttribute("aria-hidden", "true");
      parts.push(seal);
    }
    return parts;
  }

  /**
   * One notch on the stick, in percent off the public quotes: Tally House's own step.
   */
  static NOTCH = 2.5;

  /**
   * What the stick is, over it (12/23: the owner and three first readers could not tell): what it
   * measures, which way it grows, and one notch. True of every stick; with no stick, as on a sheet
   * with no deal, it is not shown.
   */
  static STICK_SAYS = `The discount grows to the right, ${SettleStep.NOTCH}% a notch.`;

  /**
   * The tally stick for a price settled halfway: where the settled discount and the discount
   * your budget needed fall, in art pixels along a stick of 2.5% notches (20 art pixels each),
   * or null when the price was not settled halfway (public quotes, or the budget shared).
   *
   * :param receipt: The signed receipt.
   * :param body: The request sent.
   * :param price: The arbiter's sentence on the price: the settled discount is read from it
   *   ("10% off"), so the stick says what the sheet says.
   * :return: The figure, or null.
   */
  static tallyStick(receipt, body, price = "") {
    const publicCents = receipt && receipt.publicTotal ? receipt.publicTotal.cents : null;
    const totalCents = receipt && receipt.total ? receipt.total.cents : null;
    const cap = body && body.mandate && body.mandate.budgetCap ? body.mandate.budgetCap.amount : null;
    if (receipt.basis !== "halfway" || !(publicCents > 0) || !(totalCents > 0) || !Number.isInteger(cap)) {
      return null;
    }
    const said = /(\d+(?:\.\d+)?)% off/.exec(String(price || ""));
    const agreed = said ? Number(said[1]) : NaN;
    const needed = Math.max(0, (1 - (cap * 100) / publicCents) * 100);
    if (!(agreed > 0) || needed > agreed) {
      return null;
    }
    // Positions in notches (2.5% each) from the stick's left end, where the public quotes stand:
    // the style sheet multiplies them by the notch's width in art pixels (board-world.css).
    const notches = (percent) => Math.round((percent / SettleStep.NOTCH) * 100) / 100;
    const cols = Math.ceil(agreed / SettleStep.NOTCH) + 6;
    const currency = receipt.publicTotal.currency || (receipt.total && receipt.total.currency) || "USD";
    // Where the cut is near the stick's left end, or far along it (a large discount), the labels have
    // no room side by side, sooner on the smaller stick: they stand in rows (board-world.css).
    const at = notches(agreed);
    const near = [at < 3 ? "is-tight" : "", at < 4 ? "is-tight-small" : "", at > 4 ? "is-late-small" : "", at > 6 ? "is-late" : ""];
    const figure = App.element("figure", undefined, ["tally-figure", ...near].filter(Boolean).join(" "));
    figure.setAttribute("style", `--cols: ${cols}; --cut-n: ${notches(agreed)}; --need-n: ${notches(needed)}`);
    const stick = App.element("div", undefined, "tally-stick");
    stick.setAttribute("aria-hidden", "true");
    stick.append(App.element("span", undefined, "tally-wax"), App.element("span", undefined, "tally-string"), App.element("span", undefined, "tally-cut"));
    // Step 4b, second pass: each mark says its amount on the stick itself. Every amount is a
    // signed fact or the cap sent: the public total and the agreed total from the receipt, the
    // cap from the request; nothing is worked out here but where each one falls.
    const marks = App.element("ul", undefined, "tally-marks");
    const mark = (className, amount, words) => {
      const item = App.element("li", undefined, `tally-at ${className}`);
      if (amount) {
        item.append(App.element("b", amount, "tally-amount"));
      }
      item.append(App.element("span", words, "tally-words"));
      return item;
    };
    // Each says whose it is. The price falls on a notch, the one nearest halfway (the arbiter's
    // README and settle.js); halfway between what, the sheet's own first line says. A cap that covers
    // the public quotes needed no discount. The team's limit may be anywhere from the cut on, the
    // cut included, so it is said of the wax's whole length and marked nowhere.
    const covered = !(needed > 0);
    marks.append(
      mark("is-public", Figures.money(publicCents, currency), "public quotes, nothing off"),
      mark(covered ? "is-need is-covered" : "is-need", Figures.money(cap * 100, currency), covered ? "your cap, needs nothing off" : "your cap, the most you'd pay"),
      mark("is-cut", Figures.money(totalCents, currency), `agreed at ${said[1]}% off, the notch nearest halfway`),
      mark("is-wax", "", "the team's limit: hidden, somewhere in here"),
    );
    figure.append(marks, stick);
    return figure;
  }

  /**
   * The line above a recorded run's schedule: the arbiter dated the sheet today, while the
   * board's team dates are the recording's.
   *
   * :param replay: The board's replay facts, {recordedOn}.
   * :return: The line.
   */
  static replayDatesLine(replay) {
    // The recording's day, when the replay has it, so the two sets of dates each say where
    // they come from (design/quest-board/p2b2).
    const day = replay && Figures.isDate(replay.recordedOn) ? `, ${Figures.dayText(replay.recordedOn)}` : "";
    return day
      ? `Tally House dated this sheet from today, live. The team's dates on the board count from the recording's day${day}.`
      : "Tally House dated this sheet from today, live. The team's dates on the board count from the day of the recording.";
  }

  /**
   * The line under a deal's amounts when the arbiter shared the budget, so the total is
   * the cap. Under the arbiter's rules version 3 that happens only when no discount step
   * lies between what the budget needed and what the team allowed (basis
   * "budget-shared"); a deal settled halfway at a step leaves the total under the cap.
   */
  static TOTAL_IS_CAP = "When the budget is the limit, the total is the budget.";

  /**
   * Say whether the arbiter shared the budget cap of the request sent: the receipt says
   * the budget was shared, the price came down, and the total is the cap.
   *
   * :param receipt: The signed receipt.
   * :param body: The request sent.
   * :return: True when it did.
   */
  static totalIsCap(receipt, body) {
    const cap = body && body.mandate ? body.mandate.budgetCap : null;
    const total = receipt.total;
    const before = receipt.publicTotal || total;
    return Boolean(receipt.basis === "budget-shared" && cap && total && Number.isInteger(cap.amount)
      && cap.currency === total.currency && total.cents === cap.amount * 100 && before.cents > total.cents);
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
   * Say why the arbiter did not settle, in one message. After too many attempts (a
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
    const until = Date.parse(answer.retryAt || "");
    if (answer.code !== "too-many-attempts" || !Number.isFinite(until)) {
      return `The arbiter did not settle: ${answer.message}`;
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
    return `The arbiter did not settle: ${reason} It limits attempts, so that nobody can find someone's limit by trying again and again. Nothing was settled.`;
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
   * Build a deal's sheet: how the price was set, the amounts, the terms and what is not
   * covered, in that order, and apart from them who does what and when, which the sheet
   * shows after the signature. Every value is the receipt's.
   *
   * :param sheet: From SettleTerms.sheet().
   * :param capLine: True to say under the amounts that the total is the budget
   *   (totalIsCap()).
   * :return: {terms, work}: the parts in order, and the schedule's table.
   */
  dealParts(sheet, capLine = false) {
    const parts = [];
    // The arbiter's own sentence on how it set the price, such as "Settled halfway between
    // the discount the budget needed and the most the team's own terms allow, in steps of
    // 2.5%: 15% off every public quote." It takes the deadline line's style.
    if (sheet.price) {
      parts.push(App.element("p", sheet.price, "deadline-why price-why"));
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
    const amountHeads = ["Member", "Public quote", "Agreed"];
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
    const publicTotal = App.element("td", sheet.total.publicTotal);
    publicTotal.setAttribute("data-label", amountHeads[1]);
    total.append(name, publicTotal, agreed);
    amounts.append(total);
    parts.push(amounts);
    if (capLine) {
      parts.push(App.element("p", SettleStep.TOTAL_IS_CAP, "fineprint cap-line"));
    }
    const traded = App.element("dl", undefined, "traded");
    traded.setAttribute("aria-label", "Terms");
    traded.append(SettleStep.trade("Deadline", sheet.deadline.changed, SettleStep.moved(sheet.deadline.changed ? sheet.deadline.requested : null, sheet.deadline.agreed)));
    traded.append(SettleStep.trade("Price", sheet.total.changed, SettleStep.moved(sheet.total.changed ? sheet.total.publicTotal : null, sheet.total.total)));
    for (const term of sheet.terms) {
      traded.append(SettleStep.trade(term.title, term.changed, [term.changed ? `Changed: ${term.text}` : term.text]));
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
   * Build a no-deal answer: no one's limits, only the kinds of change that might help.
   *
   * :param sheet: From SettleTerms.sheet().
   * :return: The parts, in order.
   */
  noDealParts(sheet) {
    const parts = [App.element("p", "Not on these terms. The arbiter's answer names no one's limits, yours or the members': only the kinds of change that might help.", "nodeal-line")];
    const advice = App.element("div", undefined, "nodeal-advice");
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
   * The signature lines: who signed, the check in this browser, and how anyone can check.
   *
   * :param signed: {receipt, signature}.
   * :param check: From check().
   * :return: The parts.
   */
  verifyParts(signed, check) {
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
    // The sheet's id and the exact time it was issued, as the receipt has them.
    how.append(App.element("p", `Term sheet ${signed.receipt.id}, issued at ${signed.receipt.issuedAt}.`, "result-proof"));
    const download = App.element("a", check.ok ? "Download the signed sheet (JSON)" : "Download the sheet as it came (JSON)", "btn btn-secondary btn-sm");
    download.setAttribute("href", `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(signed, null, 2))}`);
    download.setAttribute("download", `guild-street-sheet-${signed.receipt.id}.json`);
    how.append(download);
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
    const facts = [
      App.element("li", `${Figures.count(counts.sentences, "sentence", "sentences")} to members' agents`),
    ];
    if (counts.yours) {
      facts.push(App.element("li", `${counts.yours} to your shop's agent, in this browser`));
    }
    facts.push(
      App.element("li", `${Figures.count(counts.reads, "read", "reads")} of members' sites`),
      App.element("li", `${Figures.count(counts.arbiter, "request", "requests")} to the arbiter`),
    );
    const notListed = document.querySelector("#activity-not-listed");
    if (notListed) {
      notListed.textContent = counts.yours ? `${SettleStep.NOT_LISTED} ${SettleStep.NOT_LISTED_YOURS}` : SettleStep.NOT_LISTED;
    }
    // The model the assistant and members' agents ran on, as the runtime reports it
    // (docs/02 section 5, principle 3). Before the assistant has loaded there is none.
    if (this.page.modelInUse) {
      facts.push(App.element("li", `Model: ${this.page.modelInUse}`));
    }
    const replay = this.page.replay;
    if (replay) {
      facts.push(App.element("li", `${Figures.count(replay.log.length, "item", "items")} replayed from the recording`));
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
    document.querySelector("#replayed-note").textContent = `Replayed here word for word from two real runs on ${replay.model} (when: How it was recorded, at the top of the board): one split this request into packages in a browser, the other asked each member's agent about those packages. No AI model was called on this visit. Everything in the table below was live: this page's reads of each member's site and its requests to Tally House.`;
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
