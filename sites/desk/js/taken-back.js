// Whether the visitor took a piece of work back: "forget the logo", "we no longer need the
// video", "a banner instead of a logo", in the request itself or in a later message, and whether
// they then took that back too ("actually, keep the logo"). Without it "Actually, forget the logo.
// I need a one-page website instead" was read as a request for a logo: the board named "forget the
// logo" as work left out, and refused the right list for having no logo.
// It reads English by a list of forms, clause by clause, and the last thing said about the work
// counts. When a sentence can be read two ways it leans to "taken back": naming work the visitor
// does not want is worse than leaving out a line about work they do.
// This file has no page code and imports only word lists, so the tests load it alone.
import { DeadlineWords } from "./deadline-words.js";

/**
 * Reads the visitor's texts for work they no longer want.
 */
export class TakenBack {
  /**
   * Words that may stand between a verb and the work: "drop the second logo". Never a
   * preposition, so "remove the background from our logo" says nothing about the logo.
   */
  static FILL = "(?:\\s+(?!(?:from|of|for|in|on|onto|with|to|at|by|than)\\b)[\\w'-]+){0,3}?\\s+";

  /**
   * Verbs that take work off the list.
   */
  static DROP = "(?:forget(?:\\s+about)?|drop(?:ping)?|cancel(?:l?ing)?|remov(?:e|ing)|scrap(?:ping)?|skip(?:ping)?|ditch(?:ing)?|omit(?:ting)?|exclud(?:e|ing)|delet(?:e|ing)|scratch|lose|axe|nix|strike|cross\\s+(?:out|off)|cut\\s+out|leav(?:e|ing)(?:\\s+(?:out|off|aside))?|tak(?:e|ing)\\s+(?:out|off|away)|get(?:ting)?\\s+rid\\s+of|(?:do|go)(?:ing)?\\s+without|hold\\s+off(?:\\s+on)?|postpone|pass\\s+on)";

  /**
   * Other words right before the work that say it is not wanted. "We have no logo" says what is
   * missing, not what to leave out, and "not just a logo" asks for one.
   */
  static UNWANTED = "(?:never\\s?mind(?:\\s+about)?|(?:no\\s+longer|don't|do\\s+not|doesn't|didn't|won't|wouldn't|not|never)\\s+(?:(?:really|actually|even|think\\s+(?:we|i))\\s+)?(?:need|want|require)(?:ing)?|no\\s+need\\s+for|chang(?:ed|ing)\\s+(?:my|our)\\s+minds?\\s+(?:about|on)|decided\\s+against|(?:we|i)(?:'ve|\\s+have)?\\s+(?:dropped|scrapped|cancell?ed|removed)|instead\\s+of|rather\\s+than|in\\s+place\\s+of|without|except(?:\\s+for)?|minus|(?<!\\b(?:have|has|had|got|is|there's)\\s)no(?:\\s+more)?|not(?!\\s+(?:just|only|merely)\\b))";

  /**
   * What says that the work is there already, or that somebody of the visitor's makes it: "we
   * already have a logo", "my cousin will do the logo", "I'll draw the logo myself".
   */
  static HAVE = "(?:(?:already|actually)\\s+(?:have|has|got|own|made|did|bought|ordered|finished)|(?:have|'ve)\\s+(?:already\\s+)?(?:got|made|bought|ordered|finished))";
  static THEIR_OWN = "\\b(?:my|our|an?|the)\\s+(?:[\\w'-]+\\s+){0,2}?(?:cousin|brother|sister|friend|partner|wife|husband|son|daughter|nephew|niece|uncle|aunt|mother|father|colleague|designer|illustrator|agency|team|neighbou?r|someone|somebody)(?:'s)?\\s+(?:(?:will|can|is\\s+going\\s+to|has|is|already)\\s+){0,2}(?:do(?:es|ing|ne)?|did|mak(?:e|es|ing)|made|design(?:s|ed|ing)?|draw(?:s|n|ing)?|drew|handl(?:e|es|ing)|tak(?:es?|ing)\\s+care\\s+of|work(?:s|ing)?\\s+on)";

  /**
   * Words before a DROP verb that turn it round: "don't forget the logo", "why did you drop it".
   */
  static TURNED = "\\b(?:(?:don't|do\\s+not|never|not|can't|cannot|won't|wouldn't|shouldn't)\\s+(?:(?:want|need|have|wish|like)\\s+(?:you\\s+)?to\\s+|you\\s+)?|(?:did|why\\s+(?:did|do|would))\\s+you\\s+)";

  /**
   * Verbs that keep work, or bring it back.
   */
  static KEEP = "(?:keep(?:ing)?|(?:put|bring|add)(?:ing)?\\s+back|restor(?:e|ing)|reinstate|includ(?:e|ing)|(?:do|still|did)\\s+(?:need|want)|you(?:'ve|\\s+have)?\\s+(?:dropped|forgot|forgotten|removed|missed|skipped|left\\s+out)|(?:we|i)\\s+forgot(?:\\s+to\\s+(?:say|mention|add|ask\\s+for))?)";

  /**
   * "It", for the work named last, at the end of a clause: "keep it", never "keep it simple".
   */
  static IT = "(?:it|that|this|them|those|these)(?=\\s*(?:$|back\\b|in$|after\\s+all$|instead$))";

  /**
   * Where one clause ends and the next starts, each kept for how the next one goes on.
   */
  static CLAUSES = /([.!?;:()\n]+|,|\s-\s|\s(?:and|or|nor|but|plus|then|so|also|because|&|\+)(?=\s))/i;

  /**
   * Words at a clause's end that change nothing.
   */
  static CLOSING = /(?:\s+(?:please|thanks|thank you|now|for now|yet|either|too|then|any\s?more|any longer|at all|though|anyway))+$/i;

  /**
   * Say whether the visitor's last word on some work is that they do not want it.
   *
   * :param texts: Their texts, oldest first.
   * :param nouns: The work's own nouns, as a pattern without capturing groups: "logos?".
   * :param others: The nouns of all other work, the same way, for "a banner instead" and for
   *   what "it" stands for.
   * :return: True when they took it back.
   */
  static has(texts, nouns, others) {
    const it = {named: false, off: false, last: false, swap: false};
    for (const text of texts) {
      let before = null;   // what the clause before said, for one that is only a noun
      let joint = ".";
      const flat = String(text ?? "").split("\n").map((line) => DeadlineWords.flat(line)).join("\n");
      flat.split(TakenBack.CLAUSES).forEach((part, index) => {
        if (index % 2) {
          joint = part.trim().toLowerCase();
          return;
        }
        const words = part.trim().replace(TakenBack.CLOSING, "");
        if (words) {
          before = TakenBack.clause(it, words, `\\b(?:${nouns})\\b`, `\\b(?:${others})\\b`, TakenBack.goesOn(words, joint) ? before : null);
        }
      });
    }
    return it.off;
  }

  /**
   * Read one clause and note what it says of the work.
   *
   * :param it: What is known so far, changed here: named (the work came up), off (taken back),
   *   last (it is the work named last) and swap ("I changed my mind", with nothing more yet).
   * :param words: The clause.
   * :param mine: The work's nouns.
   * :param other: The other work's nouns.
   * :param before: What the clause before said when this one only goes on with it, or null.
   * :return: What this clause said, for the next: "off", "on" or null.
   */
  static clause(it, words, mine, other, before) {
    const named = TakenBack.test(words, mine);
    const theirs = TakenBack.test(words, other);
    let said = null;
    if (named) {
      said = TakenBack.verdict(words, mine) ?? before ?? (TakenBack.asks(words, mine) ? "on" : null);
    } else if (it.last && !theirs) {
      said = TakenBack.verdict(words, `\\b${TakenBack.IT}`);
    }
    if (said !== null) {
      it.off = said === "off";
    }
    const otherSaid = theirs ? TakenBack.verdict(words, other) ?? before : null;
    if (!named) {
      // Other work in its place: "a one-page website instead", "I changed my mind. A banner."
      const news = otherSaid !== "off" && ((theirs && TakenBack.asks(words, other)) || /\b(?:an?|one|(?:just|only)\s+the)\s+[\w'-]+/i.test(words));
      if (it.named && news && (it.swap || /\binstead\b(?!\s+of\b)/i.test(words))) {
        it.off = true;
      }
      const minds = /\bchang(?:ed|ing)\s+(?:my|our)\s+minds?\b(?!\s+(?:about|on)\b)/i.test(words) || /^instead$/i.test(words);
      it.swap = !news && (minds || (it.swap && words.split(/\s+/).length < 3));
    } else {
      it.swap = false;
    }
    it.named = it.named || named;
    it.last = named || (it.last && !theirs);
    return named ? said : otherSaid;
  }

  /**
   * Say what a clause does with some work: takes it back, keeps it, or neither.
   *
   * :param words: The clause.
   * :param work: The work's nouns or a pronoun, as a pattern.
   * :return: "off", "on" or null.
   */
  static verdict(words, work) {
    const {FILL, DROP, UNWANTED, TURNED, KEEP, HAVE, THEIR_OWN} = TakenBack;
    const test = (pattern) => TakenBack.test(words, pattern);
    if (test("^(?:is\\s+it\\s+possible|can|could|may|might)\\b.*\\blater\\b")) {
      return null;   // a question about later takes nothing off now
    }
    if (test(`\\b(?:don't|do\\s+not|not|never|no\\s+longer|no\\s+need)\\s+(?:(?:need\\s+|want\\s+|have\\s+)?to\\s+)?(?:keep|include|add|do|make|have|translate)${FILL}${work}`)
      || test(`\\b${UNWANTED}${FILL}${work}\\s+after\\s+all\\b`)) {
      return "off";
    }
    if (test(`${TURNED}${DROP}${FILL}${work}`)
      || test(`\\b${KEEP}${FILL}${work}`)
      || test(`\\b(?:put|bring|add)${FILL}${work}\\s+back\\b`)
      || test(`\\bleave${FILL}${work}\\s+(?:in|on)\\b`)
      || test(`${work}\\s+(?:(?:is|goes|comes)\\s+back|stays|after\\s+all)\\b`)) {
      return "on";
    }
    if (test(`\\b${DROP}${FILL}${work}`)
      || test(`\\b${UNWANTED}${FILL}${work}`)
      || test(`\\b${DROP}\\s+(?:what|everything|all|anything)\\s+(?:i|we)\\s+(?:said|wrote|asked)\\s+(?:about|on|for)${FILL}${work}`)
      || test(`\\b${HAVE}${FILL}${work}`)
      || test(`\\b(?:we|i)(?:\\s+have|'ve\\s+got)${FILL}${work}\\s+already\\b`)
      || test(`${THEIR_OWN}${FILL}${work}`)
      || test(`\\b(?:we|i)(?:'ll|\\s+will|\\s+can)\\s+[\\w']+${FILL}${work}\\s+(?:myself|ourselves)\\b`)
      || test(`\\b(?:take|cross|strike)${FILL}${work}\\s+(?:out|off|away)\\b`)
      || test(`\\b(?:replace|swap|switch)${FILL}${work}\\s+(?:with|for|by|to)\\b`)
      || test(`\\bcut\\s+(?:the|that|this)\\s+(?:[\\w'-]+\\s+)?${work}$`)
      || test(`${work}\\s+(?:(?:is|are|was|were)\\s+)?(?:not|no\\s+longer|never|isn't|aren't|wasn't)\\s+(?:really\\s+)?(?:needed|necessary|required|wanted)\\b`)
      || test(`${work}\\s+(?:is|are)\\s+(?:off|out|gone|cancell?ed|dropped|scrapped|removed)\\b`)
      || test(`${work}\\s+(?:can|could|may|should)\\s+(?:go|wait|be\\s+(?:dropped|skipped|removed|cancell?ed|left\\s+out|scrapped))\\b`)) {
      return "off";
    }
    return null;
  }

  /**
   * Say whether a clause asks for the work: "a new logo", "we need the logo", "also do a logo".
   */
  static asks(words, work) {
    return TakenBack.test(words, `\\b(?:an?|some|one|two|three|new|need|want|like|add|make|do|get|create|design|draw|build)${TakenBack.FILL}${work}`)
      || TakenBack.test(words, `^${work}`);
  }

  /**
   * Say whether a clause is only a noun that goes on with the clause before: "forget the logo
   * and the video", "no logo or video". "Forget the logo, a video is enough" starts anew.
   *
   * :param words: The clause.
   * :param joint: What joins the two: ",", "and", "or", "." and the like.
   */
  static goesOn(words, joint) {
    if (!/^(?:,|and|or|nor|&|\+|plus)$/.test(joint) || words.split(/\s+/).length > 4 || /\b(?:instead|only|just|is|are|need|want)\b/i.test(words)) {
      return false;
    }
    return /^(?:or|nor)$/.test(joint) || !/^(?:an?|one|two|three|some|new|\d+)\b/i.test(words);
  }

  /**
   * Test a pattern on some words, in any case.
   */
  static test(words, pattern) {
    return new RegExp(pattern, "i").test(words);
  }
}
