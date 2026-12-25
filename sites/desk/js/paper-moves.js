// How paper moves on the board (design/quest-board/world.md): whole art pixels at a time, at the
// drawings' own pace, straight there and to rest. Nothing turns, grows, bounces or goes on by itself,
// and with prefers-reduced-motion, or where the browser has no Web Animations, nothing travels: what
// it would have ended as is there at once.

/**
 * One move of one piece of paper.
 */
export class PaperMoves {
  /**
   * How long one drawing stands, in milliseconds.
   */
  static DRAWING_MS = 40;

  /**
   * Say whether anything may travel for this visitor, in this browser.
   */
  static allowed() {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      && typeof Element !== "undefined" && typeof Element.prototype.animate === "function"
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      && !window.matchMedia("(forced-colors: active)").matches;
  }

  /**
   * One art pixel, in CSS pixels, as the board has it at this window's size (board-world.css, --px).
   */
  static unit() {
    const desk = typeof document === "undefined" ? null : document.querySelector("#desk");
    return desk && typeof getComputedStyle === "function" ? parseFloat(getComputedStyle(desk).getPropertyValue("--px")) || 2 : 2;
  }

  /**
   * The drawings of a move that starts off its place and comes to rest at it, quick first and slow at
   * the end: each stands still until the next.
   *
   * :param dx: How far off its place it starts, to the right, in CSS pixels.
   * :param dy: And down.
   * :param ms: How long the move takes.
   * :param unit: One art pixel, in CSS pixels.
   * :param drawing: How long one drawing stands, in milliseconds.
   * :return: Keyframes for Element.animate().
   */
  static drawings(dx, dy, ms, unit, drawing = PaperMoves.DRAWING_MS) {
    const count = Math.max(2, Math.round(ms / drawing));
    const whole = (length) => Math.round(length / unit) * unit;
    return Array.from({length: count + 1}, (_, at) => {
      const left = (1 - at / count) ** 2;
      return {transform: `translate(${whole(dx * left)}px, ${whole(dy * left)}px)`, easing: "steps(1, end)"};
    });
  }

  /**
   * Bring something to its place from somewhere else.
   *
   * :param node: The paper, at its place.
   * :param from: {dx, dy, ms, large, part}: where it starts, from its place, and how long it takes.
   *   large: something as wide as the page, moved like the page's own scroll, on every frame and to
   *   whole CSS pixels. part: a pseudo-element of the node, such as "::after", instead of the node.
   * :return: A promise that it has come to rest; at once where nothing travels.
   */
  static async bring(node, {dx = 0, dy = 0, ms = 400, large = false, part = undefined}) {
    if (!PaperMoves.allowed() || document.hidden || !node.getClientRects().length) {
      return;
    }
    const drawings = PaperMoves.drawings(dx, dy, ms, large ? 1 : PaperMoves.unit(), large ? 1000 / 60 : PaperMoves.DRAWING_MS);
    await PaperMoves.play(node, drawings, ms, part);
  }

  /**
   * Take something large from its place: bring(), played the other way.
   */
  static async leave(node, {dx = 0, dy = 0, ms = 400}) {
    if (!PaperMoves.allowed() || document.hidden || !node.getClientRects().length) {
      return;
    }
    await PaperMoves.play(node, PaperMoves.drawings(dx, dy, ms, 1, 1000 / 60).reverse(), ms);
  }

  /**
   * Play drawings, and say when they are over: also when the move was cut short, its paper was taken
   * off the board, or the window was put away meanwhile and draws nothing.
   */
  static async play(node, drawings, ms, part = undefined) {
    const move = node.animate(drawings, {duration: ms, ...(part ? {pseudoElement: part} : {})});
    await Promise.race([move.finished.catch(() => null), new Promise((done) => setTimeout(done, ms + 120))]);
  }
}
