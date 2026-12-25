// An answer comes from its member's house (p41). When a member's answer has passed the page's checks,
// the light goes on in their house over the board (js/board.js, castState()), a letter goes from its
// door to that person's bill, and there the answer is pinned: what the member turns down first, right
// under their address, and what they take a beat after it.
//
// The answer is real and is held back for no longer than its letter's way: half a second, and up to a
// sixth more when another member's letter has just left. No letter comes from a member whose answer did
// not come or did not stand. With reduced motion, or where the house or the bill is not in the window,
// there is no letter and the answer is there at once; what it says is the same.
import { PaperMoves } from "./paper-moves.js";

export class AnswerLetters {
  /**
   * How long a letter is on its way, and the least time between two of them, in milliseconds.
   */
  static WAY_MS = 400;
  static APART_MS = 160;

  /**
   * How long an answer's slips take to be pinned, the beat between them included, with some to spare
   * (board-world.css, is-landed).
   */
  static PINNED_MS = 2000;

  /**
   * When the last one left.
   */
  static left = 0;

  static wait(ms) {
    return new Promise((done) => setTimeout(done, ms));
  }

  /**
   * Take a member's answer from their house to their bill.
   *
   * :param handle: The member.
   * :return: A promise that it is there.
   */
  static async carry(handle) {
    const now = Date.now();
    const wait = Math.min(AnswerLetters.APART_MS, Math.max(0, AnswerLetters.left + AnswerLetters.APART_MS - now));
    if (!PaperMoves.allowed() || document.hidden || !AnswerLetters.way(handle)) {
      return;
    }
    AnswerLetters.left = now + wait;
    if (wait > 0) {
      await AnswerLetters.wait(wait);
    }
    const way = AnswerLetters.way(handle);
    if (!way) {
      return;
    }
    const letter = document.createElement("div");
    letter.className = "answer-letter";
    letter.setAttribute("aria-hidden", "true");
    letter.style.left = `${way.to.x}px`;
    letter.style.top = `${way.to.y}px`;
    document.body.append(letter);
    await PaperMoves.bring(letter, {dx: way.from.x - way.to.x, dy: way.from.y - way.to.y, ms: AnswerLetters.WAY_MS});
    letter.remove();
  }

  /**
   * Where a letter leaves and where it arrives, in the window: from the house's door to the foot of
   * the bill, where the answer is pinned.
   *
   * :return: {from, to}, or null when one of them is not in the window.
   */
  static way(handle) {
    const unit = PaperMoves.unit();
    const [house, bill] = [`#cast [data-handle="${handle}"]`, `#answer-list [data-handle="${handle}"] .shop-front`].map((selector) => document.querySelector(selector));
    if (!house || !bill || !house.getClientRects().length || !bill.getClientRects().length) {
      return null;
    }
    const [door, foot, names] = [house, bill, house.querySelector(".cast-name")].map((node) => node.getBoundingClientRect());
    const half = 11 * unit;
    const from = {x: Math.round(door.left + door.width / 2 - half), y: Math.round(names.top - 24 * unit)};
    const to = {x: Math.round(foot.left + foot.width / 2 - half), y: Math.round(foot.bottom - 5 * unit)};
    return from.y > -half && to.y > from.y && to.y < window.innerHeight ? {from: from, to: to} : null;
  }

  /**
   * An answer has just been drawn on its bill: its slips are pinned now, not again when the visitor
   * comes back to this step.
   *
   * :param handle: The member.
   * :param held: True in a recorded run, whose answers wait for nobody: a longer beat.
   */
  static land(handle, held) {
    const card = PaperMoves.allowed() ? document.querySelector(`#answer-list [data-handle="${handle}"]`) : null;
    if (!card) {
      return;
    }
    const names = held ? ["is-landed", "is-held"] : ["is-landed"];
    card.classList.add(...names);
    setTimeout(() => card.classList.remove(...names), AnswerLetters.PINNED_MS);
  }
}
