// The sentences this page did not send, in the "Not sent" box of "What left this browser"
// (QA 12/24): one the visitor declined, one the peer policy refused, or one whose site could not
// be read, each with the reason. The panel's table (js/settle-step.js) lists only what went.
// js/member-calls.js keeps both lists. Page only: index.html loads it after the board.
import { App } from "./board.js";
import { SettleStep } from "./settle-step.js";

/**
 * The list of unsent sentences.
 */
export class NotSent {
  /**
   * Follow the board.
   *
   * :param page: The board (App.page).
   */
  static start(page) {
    page.listen(() => NotSent.render(page));
    NotSent.render(page);
  }

  /**
   * Show the list, or hide it while everything approved went out.
   *
   * :param page: The board.
   */
  static render(page) {
    const unsent = page.calls && Array.isArray(page.calls.unsent) ? page.calls.unsent : [];
    const list = document.querySelector("#unsent-list");
    list.hidden = unsent.length === 0;
    list.replaceChildren(...unsent.map((entry) => App.element("li", NotSent.line(entry))));
  }

  /**
   * One unsent sentence in words: when, whose agent it was for, the reason and the sentence.
   *
   * :param entry: The connector's note ({at, handle, host, text, reason, yours}).
   * :return: The line.
   */
  static line(entry) {
    const whose = entry.yours ? "your shop's agent" : `${SettleStep.memberName(entry.handle)}'s agent (${entry.host})`;
    return `${SettleStep.clock(entry.at)}, a sentence to ${whose}: \u201c${entry.text}\u201d Not sent. ${entry.reason}`;
  }
}

if (typeof document !== "undefined" && document.querySelector("#unsent-list") && App.page) {
  NotSent.start(App.page);
}
