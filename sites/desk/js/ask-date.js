// The date the board asks for before any member's agent is asked, in "Who will be asked", right
// above Ask (js/board.js): Tally House settles a deal against one date (POST /settle, "The
// deadline is required."), so a request without one could never be signed, and until 12/24 the
// visitor learned that at the last step, after typing their private terms. Ask stays off until
// there is a date.
//
// The dates to press are the board's own, worked out from today by code (App.dates()); any
// other date goes in the field beside them. Once one is chosen here the question stays, saying
// which, so it can be changed in the same place; a date set anywhere else (the request form,
// the chat) takes it away. A recorded run was answered for one date, so it offers that one only.
// This file writes nothing to the board but the date, through the page's setDeadline().
import { Figures } from "./figures.js";

/**
 * The question for a date in the approval.
 */
export class AskDate {
  /**
   * What to do, and why there has to be a date; also why askSelected() asks nobody without one.
   */
  static WHY = "Pick a date first: members quote against it, and the agreement names it.";

  /**
   * Once there is a date, and how to change it (a recorded run has only the one).
   */
  static SET = "Members will be asked for this date.";
  static CHANGE = "Pick another to change it.";

  /**
   * The same in a recorded run.
   */
  static RECORDED = "The recorded answers are for one date.";

  /**
   * Which of the board's ready dates to offer. Today and one week are left to the field: few
   * packages fit in them.
   */
  static OFFERED = ["in two weeks", "in three weeks", "in four weeks"];

  /**
   * Make the question.
   *
   * :param page: The board, App.page: its deadline, replay and setDeadline() are used.
   */
  constructor(page) {
    this.page = page;
    // The date chosen here, while it still is the board's; "" for none.
    this.chosen = "";
    this.drawn = null;
    this.box = document.querySelector("#ask-deadline");
    this.title = document.querySelector("#ask-deadline-title");
    this.text = document.querySelector("#ask-deadline-text");
    this.dates = document.querySelector("#ask-dates");
    this.other = document.querySelector("#ask-date-other");
    this.field = document.querySelector("#ask-date");
    this.message = document.querySelector("#ask-date-message");
    this.field.addEventListener("change", () => this.choose(this.field.value));
  }

  /**
   * Show the question while the board has no date, or while its date is the one chosen here.
   *
   * :param now: {words, dates, shown}: what to say of the visitor's own words, "" for nothing
   *   (App.unreadText()); the board's ready dates (App.dates()); and the deadline as the page
   *   shows it, or the one a recorded run would show (App.replayDeadline()).
   */
  draw(now) {
    const page = this.page;
    if (page.deadline !== this.chosen) {
      this.chosen = "";
    }
    const asks = page.deadline === "" || this.chosen !== "";
    this.box.hidden = !asks;
    this.title.textContent = !asks ? "" : (page.deadline ? `Due ${Figures.dayText(now.shown)}.` : "No deadline.");
    const why = page.replay ? AskDate.RECORDED : AskDate.WHY;
    this.text.textContent = !asks ? "" : (page.deadline ? (page.replay ? AskDate.SET : `${AskDate.SET} ${AskDate.CHANGE}`) : [now.words, why].filter(Boolean).join(" "));
    this.other.hidden = Boolean(page.replay);
    if (!asks) {
      this.message.textContent = "";
      return;
    }
    const offers = page.replay
      ? [{date: page.replay.deadline, when: "Put back", day: Figures.dayText(now.shown)}]
      : now.dates.filter((entry) => AskDate.OFFERED.includes(entry.when)).map((entry) => ({date: entry.date, when: `${entry.when[0].toUpperCase()}${entry.when.slice(1)}:`, day: entry.day}));
    // The same buttons stay in the page, so the one just pressed keeps the focus.
    const key = JSON.stringify(offers);
    if (key !== this.drawn) {
      this.drawn = key;
      this.dates.replaceChildren(...offers.map((offer) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "linkish";
        // two lines on the slip (board-world.css), and one sentence to a screen reader
        const part = (name, text) => {
          const span = document.createElement("span");
          span.className = name;
          span.textContent = text;
          return span;
        };
        button.append(part("ask-when", offer.when), " ", part("ask-day", offer.day));
        button.addEventListener("click", () => this.choose(offer.date));
        return button;
      }));
    }
    offers.forEach((offer, index) => this.dates.children[index].setAttribute("aria-pressed", offer.date === page.deadline ? "true" : "false"));
    // a date from the field is the field's slip's: it takes the pin, as a pressed date does
    this.other.dataset.chosen = page.deadline && !offers.some((offer) => offer.date === page.deadline) ? "true" : "false";
    if (this.field.value !== page.deadline && document.activeElement !== this.field) {
      this.field.value = page.replay ? "" : page.deadline;
    }
    this.field.min = now.dates[0].date;
  }

  /**
   * Put a date on the board, or take it off again, as the request form's own field does.
   *
   * :param date: YYYY-MM-DD, or "".
   */
  choose(date) {
    const before = this.chosen;
    this.chosen = date;
    const result = this.page.setDeadline(date);
    if (!result.ok) {
      this.chosen = before;
    }
    this.message.textContent = result.ok ? "" : result.reason;
  }

  /**
   * The sentence for a member's agent while there is no date: the one that will go, less the
   * date it waits for. RequestText writes "with no deadline" there, which nobody is sent.
   *
   * :param sentence: From RequestText.
   * :return: The sentence to show.
   */
  static waiting(sentence) {
    return sentence
      .replace(/ with no deadline\?$/, " due (your date)?")
      .replace(/^Can you take these, with no deadline: /, "Can you take these, due (your date): ");
  }
}
