// The sentence the desk sends to a member's agent, under docs/08-member-reply-protocol.md,
// section 1. Code writes it, never a model, so the board shows exactly the sentence the
// member's agent gets, and the approval and the consent card show all of it. It holds the
// packages' kinds, sizes and labels and the board's deadline: never the client's own
// request, a name, an email, a phone number, a price or the budget.
// This file has no page code, so the action bridge could load it too.

import { Languages } from "./languages.js";

/**
 * Writes the request for one package, or one sentence for several packages that go to the
 * same member.
 */
export class RequestText {
  /**
   * The most characters a request may have: what the consent card shows.
   */
  static MAX_LENGTH = 140;

  /**
   * The shortest a label is cut to, with its ellipsis, before labels are dropped, when its
   * first two words do not fit in FLOOR_WORDS_MAX characters.
   */
  static MIN_LABEL = 8;

  /**
   * The most characters a label's first two words may have to be its floor: a label is
   * never cut below them, so "Privacy notice in Japanese" keeps "Privacy notice".
   */
  static FLOOR_WORDS_MAX = 20;

  /**
   * Words that mark a label as naming legal text, matched as whole words in any case. The
   * scoper keeps legal text as a package of its own and starts its label with the
   * document's name, such as "Privacy notice in Japanese" or "Terms of service"; a
   * member's rule may decline that work ("I don't translate legal text."), so its label
   * is the last one shortened or dropped. Code cannot tell legal text in general: this
   * list only decides which label is kept longest. A label without one of these words is
   * treated like any other.
   */
  static LEGAL_WORDS = /\b(?:privacy|terms|polic(?:y|ies)|legal|contracts?|agreements?|disclaimers?|licen[cs](?:e|es|ing)|consent|cookies?|gdpr|eula|nda|imprint|impressum|warrant(?:y|ies)|liability|copyright|data\s+protection)\b/i;

  /**
   * Say whether a label names legal text, by LEGAL_WORDS.
   *
   * :param label: The label.
   * :return: True when it holds one of those words.
   */
  static isLegal(label) {
    return RequestText.LEGAL_WORDS.test(label);
  }

  /**
   * Write the request for one package on the board.
   *
   * The member's agent reads the kind as its packageId, the size as its size and the due
   * date as its deadline, so the sentence names each one exactly as the actions take it.
   * The label is cut short, with an ellipsis, only if the whole would pass MAX_LENGTH; the
   * language at its end (" in English") is never cut.
   *
   * :param item: A package from the board, with kind, size and label.
   * :param deadline: The board's deadline as YYYY-MM-DD, or "" for none.
   * :return: Such as "Can you take a standard design package (Landing page design) due
   *   2026-12-15?".
   */
  static build(item, deadline) {
    const start = `Can you take a ${item.size} ${item.kind} package (`;
    const end = deadline ? `) due ${deadline}?` : ") with no deadline?";
    const room = RequestText.MAX_LENGTH - start.length - end.length;
    let label = item.label;
    if (label.length > room) {
      const {tail} = Languages.split(label);
      label = `${label.slice(0, room - tail.length - 1).trimEnd()}…${tail}`;
    }
    return `${start}${label}${end}`;
  }

  /**
   * Write one sentence for every package a member is asked about. One package gives the
   * build() form. Several give "Can you take these, due 2026-12-16: standard design
   * (Landing page design); standard frontend (Landing page build)?", in the order given.
   *
   * When the sentence would pass MAX_LENGTH, the longest label is cut one character at a
   * time, with an ellipsis, down to its floor (floor()); then labels are dropped, the
   * longest first. A kind, a size or the date is never dropped. The floor keeps the cue a
   * member's rules are read against, such as "Privacy notice" (protocol section 1).
   * A label that names legal text (isLegal()) is kept whole the longest: every other
   * label is cut and then dropped first; only then is a legal label cut, down to its
   * floor, and dropped last. So a member can still see that a package is legal text and
   * decline it. The language at a label's end (" in Japanese") is the last to go: a
   * member may write in one language only.
   *
   * :param items: The packages, each with kind, size and label, in board order.
   * :param deadline: The board's deadline as YYYY-MM-DD, or "" for none.
   * :return: The sentence, at most MAX_LENGTH characters.
   */
  static forPackages(items, deadline) {
    if (items.length === 1) {
      return RequestText.build(items[0], deadline);
    }
    const head = deadline ? `Can you take these, due ${deadline}: ` : "Can you take these, with no deadline: ";
    const parts = [];
    for (const item of items) {
      const {base, tail} = Languages.split(item.label);
      parts.push({
        name: `${item.size} ${item.kind}`,
        full: base,
        label: base,
        tail: tail,
        floor: RequestText.floor(base),
        legal: RequestText.isLegal(base),
      });
    }
    const others = parts.filter((part) => !part.legal);
    const legal = parts.filter((part) => part.legal);
    let text = RequestText.joined(head, parts);
    // Other labels first, cut and then dropped; legal ones last, cut and then dropped.
    for (const group of [others, legal]) {
      while (text.length > RequestText.MAX_LENGTH) {
        const longest = RequestText.longestLabel(group, "floor", "label");
        if (longest === null) {
          break;
        }
        longest.label = `${longest.full.slice(0, longest.label.length - 2).trimEnd()}…`;
        text = RequestText.joined(head, parts);
      }
      while (text.length > RequestText.MAX_LENGTH) {
        const longest = RequestText.longestLabel(group, null, "full");
        if (longest === null) {
          break;
        }
        longest.label = null;
        longest.full = "";
        text = RequestText.joined(head, parts);
      }
    }
    // Four packages of the longest kinds leave no room even for two languages.
    for (const part of [...parts].sort((one, other) => other.tail.length - one.tail.length)) {
      if (text.length > RequestText.MAX_LENGTH) {
        part.tail = "";
        text = RequestText.joined(head, parts);
      }
    }
    return text;
  }

  /**
   * The fewest characters a label may be cut to, with its ellipsis: its first two words
   * and the ellipsis when those words fit in FLOOR_WORDS_MAX characters, otherwise
   * MIN_LABEL. A label no longer than its floor is never cut, only dropped.
   *
   * :param label: The label.
   * :return: The floor, in characters.
   */
  static floor(label) {
    const first = label.trim().split(/\s+/).slice(0, 2).join(" ");
    if (first.length <= RequestText.FLOOR_WORDS_MAX) {
      return Math.min(label.length, first.length + 1);
    }
    return RequestText.MIN_LABEL;
  }

  /**
   * Find the part with the longest label that is still longer than a limit. On a tie the
   * first one wins.
   *
   * :param parts: The parts, each with a label, its full text and its floor.
   * :param limit: Only labels longer than this part's field count ("floor"), or any
   *   label (null).
   * :param field: "label" to compare the current labels, "full" the original ones.
   * :return: The part, or null when no label is longer than the limit.
   */
  static longestLabel(parts, limit, field) {
    let found = null;
    for (const part of parts) {
      if (part.label === null) {
        continue;
      }
      const least = limit === null ? 0 : part[limit];
      if (part[field].length > least && (found === null || part[field].length > found[field].length)) {
        found = part;
      }
    }
    return found;
  }

  /**
   * Join the head and the parts into the sentence.
   *
   * :param head: The start, such as "Can you take these, due 2026-12-16: ".
   * :param parts: The parts, each with its name, its label, or null for none, and the
   *   language at the label's end, or "".
   * :return: The sentence.
   */
  static joined(head, parts) {
    const pieces = [];
    for (const part of parts) {
      const label = `${part.label === null ? "" : part.label}${part.tail}`.trim();
      pieces.push(label ? `${part.name} (${label})` : part.name);
    }
    return `${head}${pieces.join("; ")}?`;
  }
}
