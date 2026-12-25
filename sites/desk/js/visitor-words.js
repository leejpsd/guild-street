// What the visitor typed in the chat on this visit, so the board can check that the request
// the assistant records is the visitor's own words (website_set_request). site.js feeds it
// from the runtime's trace: each visitor message starts a "run" span with the message as
// its input, and a message sent while a turn runs is a "steering" note. The page's own Ask
// round also opens a "run" span, marked pageCode, which is not the visitor's.
// This file has no page code, so tests and the action bridge could load it.

/**
 * Keeps the visitor's latest chat messages and compares a recorded request with them.
 */
export class VisitorWords {
  /**
   * The most messages kept, newest last.
   */
  static MAX_MESSAGES = 12;

  /**
   * The visitor's messages on this visit, oldest first.
   */
  static messages = [];

  /**
   * How many messages were ever kept, so a reader can ask for those after its last look
   * (since()), whatever MAX_MESSAGES let go.
   */
  static count = 0;

  /**
   * What the guildmaster's latest reply offered to add, as the chat shows it, until the visitor
   * writes again; "" for no such question.
   */
  static asked = "";

  /**
   * The offers the visitor said yes to, oldest first. "Yes, please." names no work itself: with
   * "Do you want me to add the pricing page copy?" before it, they asked for that copy. Both
   * halves are read by code, the question from the reply the visitor saw and the answer from
   * the visitor's own message, so the assistant cannot claim a yes it was not given.
   */
  static agreed = [];

  /**
   * A question that offers to put work on the board, and one that is about taking it off or
   * about work that is done.
   */
  static OFFER = /\b(?:add|adding|include|including|record|recording|put|swap|keep|want|need|like|write|bring)\b/i;
  static NO_OFFER = /\b(?:remove|removing|drop|dropping|leave|leaving|skip|skipping|without|take\s+(?:it|them|that|the\s+[\w-]+)?\s*(?:out|off)|already|done|finished)\b/i;

  /**
   * How a message says yes, and what takes it back in the same breath.
   */
  static YES = /^\W*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|please|go\s+ahead|do\s+(?:it|that|so)|add\s+(?:it|that)|sounds\s+good|of\s+course|absolutely|definitely|certainly|why\s+not|try\s+(?:it\s+)?again)\b/i;
  static BUT_NO = /\b(?:no|not|don't|don\u2019t|never|without|instead)\b/i;

  /**
   * Take in the guildmaster's reply as the chat shows it: the questions in it that offer to add
   * work. One that says "it" ("Should I try adding it again?") is kept with the rest of its
   * paragraph, which says what "it" is.
   *
   * :param text: The reply.
   */
  static replied(text) {
    const offers = [];
    for (const line of String(text ?? "").split(/\n+/)) {
      for (const question of line.match(/[^.!?]*\?/g) || []) {
        if (VisitorWords.OFFER.test(question) && !VisitorWords.NO_OFFER.test(question)) {
          offers.push((/\b(?:it|that|one|them|this)\b/i.test(question) ? line : question).trim());
        }
      }
    }
    VisitorWords.asked = offers.join(" ");
  }

  /**
   * Keep one message the visitor sent.
   *
   * :param text: The message.
   */
  static heard(text) {
    const message = typeof text === "string" ? text.trim() : "";
    if (!message) {
      return;
    }
    if (VisitorWords.asked && VisitorWords.YES.test(message) && !VisitorWords.BUT_NO.test(message)) {
      VisitorWords.agreed = [...VisitorWords.agreed, VisitorWords.asked].slice(-VisitorWords.MAX_MESSAGES);
    }
    VisitorWords.asked = "";
    VisitorWords.messages.push(message);
    VisitorWords.count += 1;
    if (VisitorWords.messages.length > VisitorWords.MAX_MESSAGES) {
      VisitorWords.messages.splice(0, VisitorWords.messages.length - VisitorWords.MAX_MESSAGES);
    }
  }

  /**
   * The messages kept after a reader's last look.
   *
   * :param mark: The count at that look.
   * :return: The messages, oldest first.
   */
  static since(mark) {
    const fresh = VisitorWords.count - mark;
    return fresh > 0 ? VisitorWords.messages.slice(-fresh) : [];
  }

  /**
   * Forget every message, for a test or a new chat.
   */
  static clear() {
    VisitorWords.messages = [];
    VisitorWords.agreed = [];
    VisitorWords.asked = "";
  }

  /**
   * Keep the visitor's messages from a runtime trace event: a "run" span's input when the
   * page's own code did not open it, and a received "steering" note's input.
   *
   * :param event: The trace event's detail.
   */
  static fromTrace(event) {
    if (!event || typeof event !== "object") {
      return;
    }
    if (event.phase === "start" && event.kind === "run" && !event.pageCode) {
      VisitorWords.heard(event.input);
    } else if (event.phase === "note" && event.kind === "steering" && event.state === "received") {
      VisitorWords.heard(event.input);
    }
  }

  /**
   * Fold one character to the form it is compared in: NFKC, lower case, one form for each
   * quotation mark and dash.
   *
   * :param char: One character (one code point).
   * :return: The folded text, which may be longer than one character.
   */
  static fold(char) {
    return char.normalize("NFKC").toLowerCase()
      .replace(/[‘’‚‛`´]/g, "'")
      .replace(/[“”„‟]/g, "\"")
      .replace(/[‐‑‒–—―]/g, "-");
  }

  /**
   * Put a text in the form it is compared in, keeping where each compared character came
   * from: each character folded (fold()), each run of spaces one space, none at the ends.
   * A position right after a line break, or after ".", "!", "?" or ";" and a space, starts
   * a sentence.
   *
   * :param text: The text.
   * :return: {text, from, to, starts}: the compared form; for each of its characters, where
   *   it starts and ends in the text (NFC); and the positions in it that start a sentence,
   *   past any quotation marks and brackets.
   */
  static mapped(text) {
    const source = String(text).normalize("NFC");
    let out = "";
    const from = [];
    const to = [];
    const breaks = new Set([0]);
    let gap = null;
    for (let index = 0; index < source.length;) {
      const char = String.fromCodePoint(source.codePointAt(index));
      const next = index + char.length;
      if (/\s/u.test(char)) {
        if (gap === null) {
          gap = {at: index, line: false};
        }
        gap.line = gap.line || char === "\n";
        index = next;
        continue;
      }
      if (gap !== null && out.length) {
        const sentenceEnd = /[.!?;]/.test(out.at(-1));
        out += " ";
        from.push(gap.at);
        to.push(gap.at + 1);
        if (gap.line || sentenceEnd) {
          breaks.add(out.length);
        }
      }
      gap = null;
      for (const piece of VisitorWords.fold(char)) {
        out += piece;
        from.push(index);
        to.push(next);
      }
      index = next;
    }
    const starts = [];
    for (let at of breaks) {
      while (at < out.length && /["'([{*_ ]/.test(out[at])) {
        at += 1;
      }
      if (at < out.length && !starts.includes(at)) {
        starts.push(at);
      }
    }
    return {text: out, from: from, to: to, starts: starts.sort((a, b) => a - b)};
  }

  /**
   * Put a text in the form it is compared in: one form for each quotation mark and dash,
   * lower case, single spaces.
   *
   * :param text: The text.
   * :return: The compared form.
   */
  static normal(text) {
    return VisitorWords.mapped(text).text;
  }

  /**
   * Split a request into its sentences, at a line break or after ".", "!", "?" or ";" and
   * a space, each in compared form without the spaces, quotation marks and punctuation
   * at its ends.
   *
   * :param request: The request.
   * :return: The sentences in compared form, none empty.
   */
  static sentences(request) {
    const pieces = [];
    for (const piece of String(request).split(/(?<=[.!?;])\s+|\n+/)) {
      const bare = VisitorWords.normal(piece).replace(/^[\s"'([{*_]+|[\s"')\]}*_.,;:!?]+$/g, "");
      if (bare) {
        pieces.push(bare);
      }
    }
    return pieces;
  }

  /**
   * What may follow a sentence of the request in the visitor's words, for it to end
   * where theirs ends or where a closing phrase of theirs starts: the end of their words,
   * punctuation (after any closing marks), a dash between spaces, or "and", "with" or
   * "plus". So "A landing page for our app" ends before ", with our notice translated".
   */
  static PHRASE_END = /^(?:["')\]}*_]*(?:$|[.,;:!?])| - | (?:and|with|plus)\b)/;

  /**
   * The closing brackets and the sentence's end mark kept after a sentence that runs to
   * the end of the visitor's sentence: "(soon)." keeps its ")." when the whole sentence
   * is recorded. Quotation marks are left out, since the opening one is.
   */
  static SENTENCE_END = /^[)\]}]*[.!?;]+|^[)\]}]+(?=$| )/;

  /**
   * Find a request in the visitor's own words: each of its sentences must be, in compared
   * form, the start of one of their sentences (or of several in a row, across messages),
   * up to the end of theirs or of a phrase (PHRASE_END). So a request that leaves out a
   * whole sentence or a closing phrase passes, and so does one put together from several
   * messages; one that leaves out its start or a middle phrase, adds a word or rewords
   * anything does not. With no message kept, there is nothing to compare, and the request
   * passes as it is.
   *
   * :param request: The request the assistant records.
   * :return: The request as the visitor wrote it: for each sentence, the visitor's own
   *   text it matched, with their case and punctuation, single-spaced, joined by a space.
   *   The request itself, trimmed, when no message is kept; null when it is not their
   *   words.
   */
  static words(request) {
    if (!VisitorWords.messages.length) {
      return String(request).trim();
    }
    const source = VisitorWords.messages.join("\n").normalize("NFC");
    const visitor = VisitorWords.mapped(source);
    const said = visitor.text;
    const found = [];
    for (const piece of VisitorWords.sentences(request)) {
      let span = null;
      for (const start of visitor.starts) {
        const end = start + piece.length;
        if (!said.startsWith(piece, start)) {
          continue;
        }
        const rest = said.slice(end);
        const nextStart = rest.startsWith(" ") && visitor.starts.includes(end + 1);
        if (!VisitorWords.PHRASE_END.test(rest) && !nextStart) {
          continue;
        }
        const closing = VisitorWords.SENTENCE_END.exec(rest);
        const last = end + (closing ? closing[0].length : 0) - 1;
        span = source.slice(visitor.from[start], visitor.to[last]).replace(/\s+/g, " ");
        break;
      }
      if (span === null) {
        return null;
      }
      found.push(span);
    }
    return found.join(" ");
  }

  /**
   * Say whether a request is in the visitor's own words (words()).
   *
   * :param request: The request the assistant records.
   * :return: True when it is the visitor's words.
   */
  static matches(request) {
    return VisitorWords.words(request) !== null;
  }
}
