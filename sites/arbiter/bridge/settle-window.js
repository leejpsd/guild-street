// settle_terms: the write this site shares with registered sites' assistants, through its
// action bridge (bridge-actions.js registers it). Based on the agentify skill's
// templates/bridge/write-window.js.
//
// A write runs in a window on this site that the visitor sees, not in the calling page
// (runtime/action-transport.js). Here the window is the only place a visitor's private
// limits are typed (planning/arbiter-service-design.md, section 3):
//
//   1. The calling assistant passes only the public request: sellers, items and an
//      optional deadline. The input has no field for money.
//   2. The window asks the arbiter for the sellers' public prices (POST /quote). A request
//      the arbiter cannot settle gets no form, only the arbiter's reason.
//   3. The visitor types their budget cap and what they could give, here.
//   4. The window sends one request with them, POST /deal, to the arbiter. That is the only
//      request that carries a limit.
//   5. The window checks the signed answer with the arbiter's key pinned at build time
//      (js/term-sheet.js) and shows the term sheet.
//   6. The visitor chooses to send the result to the calling site, or not. What goes back
//      is code-written summary lines and the receipt's id, never what the visitor typed.
//
// The calling runtime waits 3 minutes (CALLER_LIMIT_MS) for a window action's answer,
// from when it sends the request (ActionBridgeClient.request in
// runtime/action-transport.js), and closes the window when the answer comes. The window
// keeps a shorter limit of its own, LIMIT_MS (2 minutes 30 seconds, from when it got the
// request): at that point it says "Time is up" itself, with a Close button, and answers
// {ok: false, outcome: "timed-out"} when the visitor clicks Close or after GRACE_MS, still
// well before the caller gives up (QA T40b, defect 2). Otherwise the caller would close the
// window first, without a word, and its assistant would get only "timed out; outcome
// unknown".
//
// When the public prices cannot be read (QA T40b, defect 7), the window does not end at
// once: it says why in words for the visitor, with a Close button, and answers when the
// visitor clicks it (or at LIMIT_MS). A failed read of a seller's files is told as "The
// arbiter could not read a seller's offer"; the low-level error (a refused connection, a
// DNS or TLS failure) goes to the console only, never to the visitor or the assistant.
import { ArbiterActions } from "../js/arbiter-actions.js";
import { ArbiterApi } from "../js/api.js";
import { RULES } from "../js/arbiter-config.js";
import { Dom } from "../js/dom.js";
import { QuoteView } from "../js/quote-view.js";
import { SettleForm } from "../js/settle-form.js";
import { TermSheet } from "../js/term-sheet.js";
import { base64UrlEncode } from "../js/verify.js";

/**
 * One settlement in the arbiter's own window.
 */
export class SettleWindow {
  /**
   * The site's name, for the window's header and title.
   */
  static SITE_NAME = "Guild Street Arbiter";

  /**
   * How long the calling runtime waits for this window's answer, in milliseconds
   * (runtime/action-transport.js, ActionBridgeClient.request, "execute"). Not this site's
   * to change: the window keeps under it.
   */
  static CALLER_LIMIT_MS = 180000;

  /**
   * How long this window waits for the visitor, in milliseconds: 2 minutes 30 seconds,
   * under the caller's 3 minutes.
   */
  static LIMIT_MS = 150000;

  /**
   * How long "Time is up" stays on screen before the window answers by itself, in
   * milliseconds. LIMIT_MS + GRACE_MS stays under CALLER_LIMIT_MS.
   */
  static GRACE_MS = 10000;

  /**
   * The sentence the visitor sees when a seller's files could not be read.
   */
  static UNREAD = "The arbiter could not read a seller's offer. Nothing was sent.";

  /**
   * How often the countdown changes, in milliseconds.
   */
  static TICK_MS = 1000;

  /**
   * The newest window, so tests can drive it.
   */
  static last = null;

  /**
   * Describe the shared write.
   *
   * :param callers: The registered sites that may open it (js/registered-origins.js).
   * :return: The action definition.
   */
  static definition(callers) {
    return {
      name: "settle_terms",
      description: "Settle one price and set of terms with the same sellers, items and deadline you quoted with website_quote_sellers. Call it only when the visitor asks to settle. A window opens on the arbiter's site, where the visitor checks the public prices and types their own limits, so never ask for a budget or any limit and never put one in a request. It returns once the visitor has settled and chosen to send the result, or cancelled. With ok true, quote the summary lines exactly; receiptId is the signed receipt's id. With ok false, say the reason.",
      effect: "write",
      availability: "bridge",
      callerOrigins: callers,
      // The window shows the request and asks the visitor to settle or cancel, so the
      // bridge's generic dialog of the raw arguments is not needed.
      confirmsInWindow: true,
      inputSchema: ArbiterActions.requestSchema(),
      execute: SettleWindow.start,
    };
  }

  /**
   * Open the window for one request and wait for the visitor.
   *
   * :param args: The validated public request: {sellers, deadline}.
   * :param context: The bridge's call details, with the calling page's origin.
   * :return: A promise of the result for the calling assistant.
   */
  static start(args, context) {
    const settlement = new SettleWindow(args, context);
    SettleWindow.last = settlement;
    return settlement.run();
  }

  /**
   * Keep the request and the caller.
   *
   * :param args: The public request.
   * :param context: {callerOrigin}.
   */
  constructor(args, context) {
    this.args = args;
    this.callerOrigin = context && typeof context.callerOrigin === "string" ? context.callerOrigin : "";
    this.caller = SettleWindow.hostOf(this.callerOrigin);
    this.startedAt = Date.now();
    this.done = false;
    this.busy = false;
    this.quote = null;
    this.sent = null;
    this.receipt = null;
    this.timer = null;
    this.graceTimer = null;
    this.timedOut = false;
    this.held = null;
    this.resolve = null;
  }

  /**
   * Show the window and wait until the visitor sends, declines or cancels.
   *
   * :return: A promise of the result.
   */
  run() {
    return new Promise(this.begin.bind(this));
  }

  /**
   * Build the page, start the countdown and read the public prices.
   *
   * :param resolve: Resolves the action with its result.
   */
  begin(resolve) {
    this.resolve = resolve;
    document.title = SettleWindow.SITE_NAME;
    SettleWindow.addStyles();
    document.body.className = "arbiter-window";
    this.main = Dom.element("main", "", "window");
    this.status = Dom.element("p", "Reading the sellers' public offers…", "status");
    this.status.setAttribute("role", "status");
    this.clock = Dom.element("p", "", "clock");
    this.content = Dom.element("div", "", "window-content");
    this.main.append(this.intro(), this.status, this.content, this.clock);
    document.body.append(SettleWindow.header(), this.main);
    this.tick();
    this.timer = setInterval(this.tick.bind(this), SettleWindow.TICK_MS);
    void this.readQuote();
  }

  /**
   * Add the site's stylesheet, a viewport for the small window, and an empty icon, as the
   * site's pages have, so the browser does not ask for /favicon.ico (QA T40b, defect 5).
   */
  static addStyles() {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    const viewport = document.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = "data:,";
    document.head.append(viewport, icon, sheet);
  }

  /**
   * Make the header, so the visitor sees whose window this is.
   *
   * :return: The header element.
   */
  static header() {
    const header = Dom.element("header", "", "window-header");
    header.append(Dom.element("span", SettleWindow.SITE_NAME, "brand"));
    return header;
  }

  /**
   * Say which site asked, and where the visitor's limits go.
   *
   * :return: The intro section.
   */
  intro() {
    const intro = Dom.element("section", "", "intro");
    intro.append(
      Dom.element("h1", "Settle terms with the arbiter"),
      Dom.element("p", `The assistant on ${this.caller} asked the arbiter to settle terms with the sellers below. Type your limits here, not in the chat. They go only to the arbiter, for this one settlement, and are kept nowhere.`),
    );
    return intro;
  }

  /**
   * Show how long the calling assistant waits, at most, and stop when it is over.
   */
  tick() {
    if (this.timedOut) {
      return;
    }
    const left = Math.max(0, SettleWindow.LIMIT_MS - (Date.now() - this.startedAt));
    const seconds = Math.ceil(left / 1000);
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    this.clock.textContent = `This window stays open for ${SettleWindow.spoken(SettleWindow.LIMIT_MS)} from when the assistant asked: ${text} left.`;
    if (left === 0 && !this.done) {
      this.timeUp();
    }
  }

  /**
   * Say a duration in words, such as "2 minutes 30 seconds".
   *
   * :param ms: The duration, in milliseconds.
   * :return: The words.
   */
  static spoken(ms) {
    const seconds = Math.round(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    const parts = [];
    if (minutes) {
      parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
    }
    if (rest || !minutes) {
      parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
    }
    return parts.join(" ");
  }

  /**
   * Stop waiting for the visitor, before the calling assistant stops waiting for this
   * window. A notice the window is already holding (a quote that failed) is answered with
   * its own reason. Otherwise the window says "Time is up", with a Close button, and
   * answers when the visitor clicks it or after GRACE_MS.
   */
  timeUp() {
    if (this.done || this.timedOut) {
      return;
    }
    this.timedOut = true;
    this.clock.textContent = "Time is up.";
    if (this.held !== null) {
      this.end(this.held);
      return;
    }
    let result;
    let text;
    if (this.receipt !== null) {
      result = {ok: false, outcome: "timed-out", reason: "The arbiter's window ran out of time before the visitor chose to send the result. The arbiter settled, but nothing from its window was shared."};
      text = `The result was not sent to the assistant on ${this.caller}. This window closes.`;
    } else if (this.busy) {
      result = {ok: false, outcome: "timed-out", reason: "The arbiter's window ran out of time while the arbiter was settling. Nothing from its window was shared."};
      text = `Nothing goes back to the assistant on ${this.caller}. This window closes.`;
    } else {
      result = {ok: false, outcome: "timed-out", reason: "The arbiter's window ran out of time. Nothing was sent to the arbiter."};
      text = `Nothing was sent to the arbiter, and nothing goes back to the assistant on ${this.caller}. This window closes.`;
    }
    this.hold(result, "Time is up", text);
    this.graceTimer = setTimeout(() => this.end(result), SettleWindow.GRACE_MS);
  }

  /**
   * Show a last notice with a Close button, and answer only when the visitor clicks it
   * (or when the time is up), so the visitor can read it before the window closes.
   *
   * :param result: The action's result.
   * :param title: The notice's heading.
   * :param text: The notice's sentence.
   */
  hold(result, title, text) {
    if (this.done) {
      return;
    }
    this.held = result;
    const notice = Dom.element("section", "", "panel notice");
    this.closeButton = Dom.element("button", "Close");
    this.closeButton.type = "button";
    this.closeButton.addEventListener("click", () => this.end(result));
    const actions = Dom.element("div", "", "actions");
    actions.append(this.closeButton);
    notice.append(Dom.element("h2", title), Dom.element("p", text), actions);
    this.status.textContent = "";
    this.content.replaceChildren(notice);
    this.closeButton.focus();
  }

  /**
   * Read the sellers' public prices, then show the form, or end with the arbiter's reason.
   */
  async readQuote() {
    const answer = await ArbiterApi.quote(ArbiterActions.publicRequest(this.args));
    if (this.done || this.timedOut) {
      return;
    }
    if (answer.status !== 200 || !answer.body) {
      const reason = ArbiterApi.problem(answer);
      this.hold({ok: false, reason: reason}, "The arbiter cannot settle this", reason);
      return;
    }
    if (!answer.body.ok) {
      const reason = SettleWindow.quoteProblem(answer.body);
      this.hold({ok: false, reason: reason}, "The arbiter cannot settle this", reason);
      return;
    }
    this.quote = answer.body;
    this.showForm();
  }

  /**
   * Say why a quote cannot be settled: every seller's and the bundle's problems.
   *
   * :param quote: A quote with ok false.
   * :return: The reason.
   */
  static quoteProblem(quote) {
    const reasons = [];
    const unread = [];
    for (const seller of quote.sellers) {
      if (!seller.ok && seller.error.code === "seller-unreachable") {
        // The server's message can carry a low-level error (ECONNREFUSED, a DNS or TLS
        // failure): for the console, not for the visitor or the assistant.
        console.error(`settle_terms: ${seller.error.message}`);
        unread.push(SettleWindow.hostOf(seller.site));
      } else if (!seller.ok) {
        reasons.push(`${SettleWindow.hostOf(seller.site)}: ${seller.error.message}`);
      } else if (seller.publicQuote === null) {
        reasons.push(`${seller.name} could not be quoted together with the others.`);
      }
    }
    for (const problem of quote.problems) {
      reasons.push(problem.message);
    }
    if (unread.length) {
      return [SettleWindow.UNREAD, `Not read: ${unread.join(", ")}.`, ...reasons].join(" ");
    }
    return `The arbiter cannot settle this request. ${reasons.join(" ")}`.trim();
  }

  /**
   * Show the public prices, the private form, what goes back, and the buttons.
   */
  showForm() {
    this.status.textContent = "";
    this.form = new SettleForm(this.quote, "settle");
    const form = Dom.element("form", "", "panel settle-form");
    form.noValidate = true;
    const explain = Dom.element("div", "", "explain");
    explain.append(
      Dom.element("p", `After you settle, you choose whether the assistant on ${this.caller} gets the signed result: a deal with its prices and changed terms, or no deal. It never gets what you type here. If less than one ${RULES.stepPct}% step of room is left, the total equals your budget, so the result would show it.`),
      Dom.element("p", `If you typed your budget in the chat on ${this.caller}, its assistant has seen it already: this window cannot undo that.`),
    );
    this.settleButton = Dom.element("button", "Settle with the arbiter");
    this.settleButton.type = "submit";
    this.cancelButton = Dom.element("button", "Cancel", "secondary");
    this.cancelButton.type = "button";
    const actions = Dom.element("div", "", "actions");
    actions.append(this.settleButton, this.cancelButton);
    form.append(this.form.element, explain, actions);
    form.addEventListener("submit", this.settle.bind(this));
    this.cancelButton.addEventListener("click", this.cancel.bind(this));
    this.content.replaceChildren(QuoteView.element(this.quote, "settle-quote-heading"), form);
    this.form.cap.focus();
  }

  /**
   * Build the request this window sends from the quote: each seller as the arbiter read
   * it, an offer's items with their quantities, a member's with size and label.
   *
   * :param quote: The quote, with ok true.
   * :param args: The request the assistant passed.
   * :return: The sellers for POST /deal.
   */
  static dealSellers(quote, args) {
    return quote.sellers.map((seller, index) => {
      if (seller.kind === "offer") {
        return {site: seller.site, items: seller.items.map((item) => ({id: item.id, quantity: item.quantity}))};
      }
      return {
        site: seller.site,
        items: args.sellers[index].items.map((item) => ({
          id: item.id,
          size: item.size === undefined ? null : item.size,
          label: item.label === undefined ? null : item.label,
        })),
      };
    });
  }

  /**
   * Make a nonce for one request, so its receipt cannot be another request's.
   *
   * :return: 16 random bytes, base64url.
   */
  static nonce() {
    return base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
  }

  /**
   * Send the visitor's limits to the arbiter, with the public request, and show the answer.
   *
   * :param event: The form's submit event.
   */
  async settle(event) {
    event.preventDefault();
    if (this.done || this.busy || this.timedOut) {
      return;
    }
    const read = this.form.read();
    if (!read.ok) {
      return;
    }
    this.busy = true;
    this.form.setDisabled(true);
    this.settleButton.disabled = true;
    this.status.textContent = "Settling with the arbiter…";
    this.sent = {
      sellers: SettleWindow.dealSellers(this.quote, this.args),
      deadline: this.args.deadline === undefined ? null : this.args.deadline,
      nonce: SettleWindow.nonce(),
    };
    const body = Object.assign({format: ArbiterActions.DEAL_FORMAT}, this.sent, {mandate: read.mandate});
    if (this.callerOrigin) {
      // Which site asked, for the arbiter's log (design 7.2). The arbiter does not read it
      // when it settles.
      body.via = this.callerOrigin;
    }
    const answer = await ArbiterApi.deal(body);
    this.busy = false;
    if (this.done || this.timedOut) {
      return;
    }
    this.status.textContent = "";
    if (answer.status !== 200 || !answer.body) {
      this.form.showProblem(ArbiterApi.problem(answer));
      this.form.setDisabled(false);
      this.settleButton.disabled = false;
      return;
    }
    this.showResult(answer.body, await TermSheet.check(answer.body, this.sent));
  }

  /**
   * Show the term sheet and ask whether to send it to the calling site.
   *
   * :param signed: The arbiter's signed answer.
   * :param check: From TermSheet.check().
   */
  showResult(signed, check) {
    if (this.done || this.timedOut) {
      return;
    }
    this.receipt = signed.receipt;
    this.check = check;
    const actions = Dom.element("div", "", "actions");
    if (check.ok) {
      this.sendButton = Dom.element("button", `Send this result to ${this.caller}`);
      this.sendButton.type = "button";
      this.keepButton = Dom.element("button", "Don't send", "secondary");
      this.keepButton.type = "button";
      this.sendButton.addEventListener("click", this.send.bind(this));
      this.keepButton.addEventListener("click", this.keep.bind(this));
      actions.append(this.sendButton, this.keepButton);
    } else {
      this.closeButton = Dom.element("button", "Close without sending", "secondary");
      this.closeButton.type = "button";
      this.closeButton.addEventListener("click", this.unchecked.bind(this));
      actions.append(this.closeButton);
    }
    const ask = check.ok
      ? Dom.element("p", `Send this result to the assistant on ${this.caller}? It gets the lines above the receipt id, never your limits.`, "explain")
      : Dom.element("p", "This answer could not be checked, so it cannot be sent as the arbiter's result.", "explain");
    this.content.replaceChildren(TermSheet.element(this.receipt, check), ask, actions);
    (check.ok ? this.sendButton : this.closeButton).focus();
  }

  /**
   * Send the checked result to the calling assistant.
   */
  send() {
    if (this.done || this.timedOut || this.receipt === null || !this.check.ok) {
      return;
    }
    this.finish(SettleWindow.result(this.receipt), "Sent", `The assistant on ${this.caller} has the result now. This window closes.`);
  }

  /**
   * Keep the result in this window: the calling assistant learns only that nothing was sent.
   */
  keep() {
    if (this.done || this.timedOut) {
      return;
    }
    this.finish({ok: false, reason: "The visitor chose not to send the arbiter's result to this site. Nothing from the arbiter's window was shared."}, "Not sent", `Nothing goes to the assistant on ${this.caller}. This window closes.`);
  }

  /**
   * Close after an answer that did not check: it is never passed on as a result.
   */
  unchecked() {
    if (this.done || this.timedOut) {
      return;
    }
    this.finish({ok: false, reason: `The arbiter's answer could not be checked in its window, so nothing was sent back. ${this.check.text}`}, "Not sent", "The answer could not be checked, so nothing was sent back. This window closes.");
  }

  /**
   * End the action without settling, after the visitor clicks Cancel.
   */
  cancel() {
    if (this.done || this.busy || this.timedOut) {
      return;
    }
    this.finish({ok: false, reason: "The visitor cancelled in the arbiter's window. Nothing was settled."}, "Cancelled", `Nothing was sent to the arbiter. This window closes, and the chat on ${this.caller} carries on.`);
  }

  /**
   * Describe a checked receipt for the calling assistant. It leaves out what the visitor
   * typed: that stayed in this window and went only to the arbiter.
   *
   * :param receipt: The checked receipt.
   * :return: {ok, outcome, receiptId, summary, note}.
   */
  static result(receipt) {
    return {
      ok: true,
      outcome: receipt.outcome,
      receiptId: receipt.id,
      summary: TermSheet.summary(receipt),
      note: "The visitor saw the signed receipt in the arbiter's window, where its signature was checked, and chose to send this. Quote the summary lines exactly.",
    };
  }

  /**
   * Show a last notice in the window and end the action.
   *
   * :param result: The action's result.
   * :param title: The notice's heading.
   * :param text: The notice's sentence.
   */
  finish(result, title, text) {
    if (this.done) {
      return;
    }
    const notice = Dom.element("section", "", "panel notice");
    notice.append(Dom.element("h2", title), Dom.element("p", text));
    this.status.textContent = "";
    this.content.replaceChildren(notice);
    this.end(result);
  }

  /**
   * Stop the countdown and resolve the action, once.
   *
   * :param result: The action's result.
   */
  end(result) {
    if (this.done) {
      return;
    }
    this.done = true;
    clearInterval(this.timer);
    clearTimeout(this.graceTimer);
    this.timer = null;
    this.graceTimer = null;
    this.resolve(result);
  }

  /**
   * Give the host of the calling site, for the window's text.
   *
   * :param origin: The caller's origin from the bridge, if any.
   * :return: The host, or "another site" when the origin is missing or not a URL.
   */
  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch (error) {
      return "another site";
    }
  }
}
