// The second check of the numbers in a member agent's answer (docs/08-member-reply-protocol.md,
// section 3, "Every other number is checked too").
//
// The first check (member-answer.js, figuresIn()) looks for figures by their shape: a
// currency sign, "20 hours", "Dec 16". What has another shape slips past it: "1,330",
// "eighteen hours", "16-20 hours", "in 3 days", "16.12.2026", "30% upfront", "5 rounds".
// Here every number that is left is read with the words around it, and the member's own
// site must give it: in its quotes, its profile or a working rule.
//
// How a number is read:
// 1. spelledOut() writes the text's numbers one way: words as digits ("eighteen hours" is
//    "18 hours"), "the sixteenth of December" as a date, "half ... upfront" as 50%. The first
//    check's own patterns then read those too, so a rule's context, a concession and a
//    currency mean the same in words and in digits.
// 2. dates() reads the dates the first check does not: slashes, dots, a day of the month or
//    a weekday alone, "tomorrow", "mid-November", "by the end of the month". A vague one is
//    wrong only when it contradicts the site: no date the site gave falls in it, and the
//    work is not done by then either.
// 3. scan() finds every number left with its unit: the words after it ("5 more rounds"), the
//    far end of its range ("16 to 20 hours"), or the label before it ("Days: 4").
// 4. known() looks the number up among the site's figures of that unit. Days and weeks may
//    also be counted between the site's own dates ("three days past your deadline").
//
// Two things are let through on purpose, because an honest answer turned away is worse than
// a stray number: a number that counts the packages, people or steps talked about ("both
// packages", "2 options"), and one that is part of a name ("HTML5", "WCAG 2.2", "step 1").
//
// Pure: no DOM and no network. member-answer.js calls this file and gives it the first
// check's reading (figuresIn() and the like), so neither imports the other in a circle.
import { Figures } from "./figures.js";

/**
 * Reads the numbers the first check leaves, and looks each up on the member's own site.
 */
export class AnswerNumbers {
  /**
   * Stands before a number that was written in words, so scan() can tell "one of them" from
   * "1". It is neither a space nor a letter, so the first check's patterns read past it.
   */
  static MARK = "\u2060";

  /**
   * Number words, to their values.
   */
  static ONES = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  };
  static TENS = {twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90};
  static SCALES = {hundred: 100, thousand: 1000, million: 1000000};

  /**
   * Days of the month in words, to their numbers.
   */
  static ORDINALS = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11,
    twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18,
    nineteenth: 19, twentieth: 20, "twenty-first": 21, "twenty-second": 22, "twenty-third": 23, "twenty-fourth": 24,
    "twenty-fifth": 25, "twenty-sixth": 26, "twenty-seventh": 27, "twenty-eighth": 28, "twenty-ninth": 29, thirtieth: 30,
    "thirty-first": 31,
  };

  static ORDINAL_WORDS = Object.keys(AnswerNumbers.ORDINALS).sort((a, b) => b.length - a.length).join("|").replace(/-/g, "[ -]");

  /**
   * A text with a number in it, in digits or in words.
   */
  static HAS_NUMBER = new RegExp(`\\d|\\b(?:${[...Object.keys(AnswerNumbers.ONES), ...Object.keys(AnswerNumbers.TENS), "hundred", "thousand", "dozen", "couple", "fortnight"].join("|")})\\b`, "i");

  /**
   * Months and weekdays as a text may write them.
   */
  static MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
  static MONTHS = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
  static WEEKDAY = "(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\b\\.?";
  static LONG_WEEKDAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
  static WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

  /**
   * Words that may stand between a number and its unit: "4 working days", "5 more rounds".
   */
  static BETWEEN = "(?:working|business|full|whole|calendar|weekday|week|extra|additional|further|more|included|include|free|separate|single|billable|paid|solid|short|long|small|big|complete|consecutive|possible|different|initial|design|logo|copy|revision|review|feedback|correction|bonus|total|landing|web|home|product)";

  /**
   * The units a number can have, in the order they are tried. "rounds" are the revisions a
   * deal includes, "terms" the payments and "drafts" what a client is shown; "things" are
   * parts of the work or of the person's profile, said in numbers; "plain" counts the
   * packages, people, choices or steps talked about, which are no figures of the site's.
   */
  static UNITS = [
    ["percent", "%|percent\\b|per cent\\b"],
    ["hours", "(?:hours?|hrs?|h)\\b"],
    ["days", "(?:days?|nights?|workdays?|weekdays?)\\b"],
    ["weeks", "(?:weeks?|wks?)\\b"],
    ["months", "months?\\b"],
    ["years", "(?:years?|yrs?)\\b"],
    ["minutes", "(?:minutes?|mins?)\\b"],
    ["grand", "grand\\b"],
    ["money", "(?:usd|eur|gbp|jpy|krw|cad|aud|nzd|sgd|hkd|dollars?|euros?|bucks?|pounds?|quid|sterling|chf|francs?|yen|won|cny|rmb|yuan|inr|rupees?|sek|nok|dkk|kronor|kroner|pln|zloty|brl|reais|mxn|pesos?)\\b"],
    ["rounds", "(?:rounds?|revisions?|changes|fixes|corrections?|amendments?|edits?|tweaks?|iterations?|reviews?|passes)\\b"],
    ["terms", "(?:instal?lments?|payments?|milestones?)\\b"],
    ["drafts", "(?:concepts?|drafts?|mock-?ups?|proposals?|variations?|variants?)\\b"],
    ["things", "(?:designs|logos|illustrations?|icons?|photos?|images?|pages?|screens?|sections?|slides?|banners?|posts?|articles?|words?|calls?|meetings?|languages?)\\b"],
    ["plain", "(?:packages?|kinds?|types?|sorts?|items?|parts?|pieces?|members?|people|persons?|agents?|sites?|options?|choices?|steps?|points?|things?|jobs?|tasks?|requests?|rules?|lines?|sentences?|dates?|deadlines?|quotes?|questions?|reasons?|ways?|of\\b|lots?|teams?)\\b"],
  ];

  /**
   * Currencies the first check has no name for, to their codes.
   */
  static CURRENCY_CODES = [
    [/^(?:usd|cad|aud|nzd|sgd|hkd|dollars?|bucks?)$/, null],
    [/^(?:eur|euros?)$/, "EUR"], [/^(?:gbp|pounds?|quid|sterling)$/, "GBP"], [/^(?:jpy|yen)$/, "JPY"], [/^(?:krw|won)$/, "KRW"],
    [/^(?:chf|francs?)$/, "CHF"], [/^(?:cny|rmb|yuan)$/, "CNY"], [/^(?:inr|rupees?)$/, "INR"], [/^(?:sek|kronor)$/, "SEK"],
    [/^(?:nok|dkk|kroner)$/, "NOK"], [/^(?:pln|zloty)$/, "PLN"], [/^(?:brl|reais)$/, "BRL"], [/^(?:mxn|pesos?)$/, "MXN"],
  ];

  /**
   * Words a number after them only names, when no unit follows it: "WCAG 2.2", "step 1",
   * "version 3".
   */
  static NAMES = /(?:\b(?:html|css|es|wcag|http|ios|android|macos|windows|php|node(?:\.js)?|react|vue|angular|figma|bootstrap|tailwind|utf|iso|rfc|gdpr|version|release|v|level|section|article|step|option|phase|stage|part|item|package|page|figure|chapter|appendix|no|nr|number|q)\.?\s?|#)$/;

  /**
   * A label before a number that only counts or names things: "Packages: 2".
   */
  static PLAIN_LABEL = /\b(?:count|packages?|items?|qty|quantity|number|no|size|priority|rank|order|step|rules?|rating|version|id|ref|reference)\b/;

  /**
   * A label before a number, to the number's unit.
   */
  static LABELS = [
    ["percent", /%|\b(?:percent|upfront|deposit|share)\b/],
    ["hours", /\b(?:hours?|hrs?|effort)\b/],
    ["weeks", /\bweeks?\b/],
    ["months", /\bmonths?\b/],
    ["days", /\bdays?\b/],
    ["rounds", /\b(?:rounds?|revisions?|fixes|changes|iterations?)\b/],
    ["money", /[$€£¥₩]|\b(?:prices?|costs?|fees?|rates?|quotes?|totals?|amounts?|sum|usd|eur|gbp|jpy|krw)\b/],
  ];

  /**
   * Phrases before a count of days or weeks that make it a bound rather than a count.
   */
  static AT_LEAST = /\b(?:more than|over|at least|beyond|well over|longer than|exceeds|no less than|no fewer than|minimum of)\s*\u2060?$/;
  static AT_MOST = /\b(?:less than|fewer than|under|within|up to|at most|no more than|not more than|inside|maximum of|shorter than)\s*\u2060?$/;

  /**
   * Words that make a share of money one that is paid at some moment, for a share written
   * as a fraction ("a third is due upfront").
   */
  static PAYMENT = /\b(?:up ?front|up-front|in advance|deposits?|retainer|down ?payment|pa(?:y|ys|id|ying|yment|yments|yable)|due|instal?lments?|balance|on (?:delivery|completion|approval|launch|handover|signing))\b/;

  /**
   * Words for finishing, handing over or starting the work. A weekday or "tomorrow" without
   * one is not said of the work: "ask me anything before Friday".
   */
  static OF_THE_WORK = /\b(?:done|finish\w*|complet\w*|ready|deliver\w*|launch\w*|live|hand\w*|wrap\w*|turn\w*|ha(?:ve|s) it|gets? it|got it|sen[dt]\w*|receive\w*|yours|ship\w*|submit\w*|due|start\w*|begin\w*|available|earliest|end(?:s|ed)?)\b/;

  /**
   * Words for finishing or handing over the work.
   */
  static FINISH = /\b(?:done|finish(?:es|ed|ing)?|complet(?:e|es|ed|ing|ion)|ready|deliver(?:s|ed|ing|y)?|launch(?:es|ed)?|live|hand(?:ed)? over|wrapp?(?:ed)? up|turn(?:ed)? around)\b/;

  /**
   * A pattern put together from the lists above, as a template: each`...` finds every match,
   * once`...` the first. Each is made once, since an answer is read with a few dozen.
   *
   * :param strings: The template's own parts.
   * :param values: What stands between them.
   * :return: The pattern.
   */
  static each(strings, ...values) {
    return AnswerNumbers.pattern("g", strings, values);
  }

  static once(strings, ...values) {
    return AnswerNumbers.pattern("", strings, values);
  }

  static made = new Map();

  static pattern(flags, strings, values) {
    let list = AnswerNumbers.made.get(strings);
    if (!list) {
      list = [];
      AnswerNumbers.made.set(strings, list);
    }
    let entry = list.find((one) => one.values.every((value, at) => value === values[at]));
    if (!entry) {
      entry = {values: values, pattern: new RegExp(strings.reduce((source, part, at) => `${source}${values[at - 1]}${part}`), flags)};
      list.push(entry);
    }
    return entry.pattern;
  }

  // ---------------------------------------------------------------- one way of writing

  /**
   * Write the numbers of a normalized text one way (step 1 above). Links and addresses go
   * first: "tram-28-tours" in one is no figure.
   *
   * :param text: Text normalized by MemberAnswer.normalize().
   * :return: The text with its numbers in digits, those written in words behind MARK.
   */
  static spelledOut(text) {
    let out = String(text)
      .replace(/\b(?:https?|file):\S+|\bwww\.\S+|\S+@\S+\.[a-z]{2,}\b|\blocalhost(?::\d+)?\S*|\b[a-z][\w-]*(?:\.[a-z][\w-]*)+\/\S*/g, " ")
      // "1 330", "1'330" and "1\u202f330" are "1,330".
      .replace(/(?<![\d.,:/-])(\d{1,3})((?:[ '\u202f\u00a0]\d{3})+)(?![\d.,]*\d|\s?(?:st|nd|rd|th)\b)/g, (whole, head, rest) => `${head}${rest.replace(/[ '\u202f\u00a0]/g, ",")}`)
      .replace(/\bpct\b\.?|\bper cent\b|\bpercentage points?\b/g, "percent")
      .replace(/\b(?:a |one )?fortnight\b/g, `${AnswerNumbers.MARK}2 weeks`);
    out = AnswerNumbers.ordinalDates(out);
    out = AnswerNumbers.wordsToDigits(out);
    const mark = AnswerNumbers.MARK;
    out = out
      .replace(AnswerNumbers.each`\\ba (?:couple|pair) (?:of )?(?=(?:more |extra |working |business )?(?:hours?|days?|weeks?|months?|rounds?|revisions?)\\b)`, `${mark}2 `)
      .replace(/\b(in|within|takes?|taking|needs?|about|roughly|around|nearly|almost|only|over|under|than) an? (?=(?:full |whole |working |single )?(?:week|month)\b)/g, `$1 ${mark}1 `)
      .replace(/\u2060?(\d+) and (?:a |\u2060?1[ -])half\b/g, `${mark}$1.5`)
      .replace(/(?<![\d/])(\d+) 1\/2(?![\d/])/g, "$1.5");
    out = AnswerNumbers.dateRanges(out);
    return AnswerNumbers.shares(out);
  }

  /**
   * Dates whose day is written in words or apart from its month, in the form the first check
   * reads: "the sixteenth of december", "the 16th of december" and "december the 16th".
   *
   * :param text: The text.
   * :return: The text.
   */
  static ordinalDates(text) {
    const word = AnswerNumbers.ORDINAL_WORDS;
    const day = (said) => (/^\d/.test(said) ? said.replace(/\D+$/, "") : AnswerNumbers.ORDINALS[said.replace(" ", "-")]);
    const some = `(${word}|\\d{1,2}(?:st|nd|rd|th)?)`;
    // "You may first ..." and "the first may be ..." hold no date.
    const named = AnswerNumbers.MONTH.replace("may|", "");
    return text
      .replace(AnswerNumbers.each`\\b(?:the )?${some} (?:of |day of )(${AnswerNumbers.MONTH})`, (whole, said, month) => `${day(said)} ${month}`)
      .replace(AnswerNumbers.each`\\b(?:the )?(${word}) (${named})`, (whole, said, month) => `${day(said)} ${month}`)
      .replace(AnswerNumbers.each`\\b(${named}),? (?:the )?(${word})\\b`, (whole, month, said) => `${month} ${day(said)}`)
      .replace(AnswerNumbers.each`\\b(${AnswerNumbers.MONTH}),? the (\\d{1,2})(?:st|nd|rd|th)?\\b`, "$1 $2")
      .replace(AnswerNumbers.each`\\b(by|on|before|until|till|from|is) the (${word})(?=\\s*(?:$|[.,;:!?)])|\\s+(?:at|and|but|if|or|with|for|so|because|since|latest)\\b)`, (whole, before, said) => `${before} the ${day(said)}th`);
  }

  /**
   * Write every number in words as digits behind MARK: "one thousand three hundred thirty",
   * "thirteen hundred", "twenty-four", "a dozen". "a hundred" is one; "a day" is not.
   *
   * :param text: The text.
   * :return: The text.
   */
  static wordsToDigits(text) {
    const {ONES, TENS, SCALES} = AnswerNumbers;
    const token = /[a-z]+/g;
    const words = [...text.matchAll(token)].map((match) => ({word: match[0], start: match.index, end: match.index + match[0].length}));
    const joined = (at) => at + 1 < words.length && /^[ -]$/.test(text.slice(words[at].end, words[at + 1].start));
    // The number below 100 at a word: {value, next}, or null.
    const below = (at) => {
      if (at >= words.length) {
        return null;
      }
      const word = words[at].word;
      if (Object.hasOwn(TENS, word)) {
        const more = joined(at) ? ONES[words[at + 1].word] : undefined;
        return more !== undefined && more < 10 ? {value: TENS[word] + more, next: at + 2} : {value: TENS[word], next: at + 1};
      }
      return Object.hasOwn(ONES, word) ? {value: ONES[word], next: at + 1} : null;
    };
    const pieces = [];
    let from = 0;
    for (let at = 0; at < words.length; at += 1) {
      const start = at;
      if (words[at].start > 0 && /[\p{L}\p{N}_']/u.test(text[words[at].start - 1])) {
        continue;
      }
      let value = null;
      let next = at;
      if (["a", "half"].includes(words[at].word) && joined(at)) {
        // "a hundred", "a dozen", "half a dozen".
        const half = words[at].word === "half";
        const scale = half ? at + 2 : at + 1;
        if (half && !(words[at + 1].word === "a" && joined(at + 1))) {
          continue;
        }
        if (words[scale].word === "dozen") {
          value = half ? 6 : 12;
          next = scale + 1;
        } else if (!half && Object.hasOwn(SCALES, words[scale].word)) {
          value = 1;
          next = scale;
        } else {
          continue;
        }
      } else {
        const first = below(at);
        if (first === null) {
          continue;
        }
        value = first.value;
        next = first.next;
      }
      // Scales: [value] hundred [and] nn, then thousand, then the rest.
      let total = 0;
      let current = value;
      while (next < words.length && /^[ -]$/.test(text.slice(words[next - 1].end, words[next].start))) {
        const word = words[next].word;
        if (word === "dozen") {
          current *= 12;
          next += 1;
          break;
        }
        if (Object.hasOwn(SCALES, word)) {
          if (word === "hundred") {
            current *= 100;
          } else {
            total += current * SCALES[word];
            current = 0;
          }
          next += 1;
          continue;
        }
        const scaled = Object.hasOwn(SCALES, words[next - 1].word);
        const after = scaled && word === "and" && joined(next) ? next + 1 : next;
        const more = scaled ? below(after) : null;
        if (more === null) {
          break;
        }
        current += more.value;
        next = more.next;
      }
      const end = words[next - 1].end;
      if (/[\p{L}\p{N}_']/u.test(text[end] || " ")) {
        continue;
      }
      pieces.push(text.slice(from, words[start].start), `${AnswerNumbers.MARK}${total + current}`);
      from = end;
      at = next - 1;
    }
    return pieces.join("") + text.slice(from);
  }

  /**
   * Give each end of a range of days its month: "dec 10-16" is "dec 10 - dec 16", and
   * "10-16 december" is "10 december - 16 december".
   *
   * :param text: The text.
   * :return: The text.
   */
  static dateRanges(text) {
    const month = AnswerNumbers.MONTH;
    const to = "\\s?(?:–|—|-|to|and|or|through|until|till|/)\\s?";
    const day = "(\\d{1,2})(?:st|nd|rd|th)?";
    return text
      .replace(AnswerNumbers.each`\\b(${month}) ${day}(${to})(?:the )?${day}(?=\\s*(?:$|[,;!?)])|\\.(?!\\d)|\\s+(?:20\\d\\d|for|at|with|but|and|if|so|because|in)\\b)`, "$1 $2$3$1 $4")
      .replace(AnswerNumbers.each`(?<![\\d.,:/$-])${day}(${to})${day} (${month})`, "$1 $4$2$3 $4");
  }

  /**
   * Write a share in words as a percentage where money is paid: "half upfront", "a third is
   * due now", "1/2 upfront", "a 30/70 split" and "in full upfront".
   *
   * :param text: The text.
   * :return: The text.
   */
  static shares(text) {
    const mark = AnswerNumbers.MARK;
    const months = "january|february|march|april|may|june|july|august|september|october|november|december";
    const next = `(?= (?:of (?!(?:the |this |next )?(?:day|week|month|year|${months})\\b)|is|was|up ?front|up-front|in advance|now|due|paid|before|deposit|down|on|at|when|once|after|to be|payable|then|first)\\b|\\s?[,.;)(]|\\s*$)`;
    let out = text;
    // Brackets are read through: "half (1/2) is paid upfront".
    const paid = (whole, index) => AnswerNumbers.PAYMENT.test(AnswerNumbers.clause(out.replace(/[()]/g, " "), index, index + whole.length));
    const write = (pattern, share) => {
      out = out.replace(pattern, (...found) => {
        const index = found.find((one, at) => at > 0 && typeof one === "number");
        const value = share(found, index);
        return value === null ? found[0] : value;
      });
    };
    write(AnswerNumbers.each`\\b(?:(?:a|${mark}?1)[ -])?half\\b${next}`, (found, index) => (paid(found[0], index) ? `${mark}50%` : null));
    write(AnswerNumbers.each`(?:\\ba|${mark}?1)[ -](third|quarter|fifth|tenth)\\b${next}`, (found, index) => (paid(found[0], index) ? `${mark}${{third: 33.3, quarter: 25, fifth: 20, tenth: 10}[found[1]]}%` : null));
    write(AnswerNumbers.each`${mark}?([23])[ -](thirds|quarters)\\b${next}`, (found, index) => (paid(found[0], index) ? `${mark}${found[2] === "thirds" ? 66.7 : 25 * Number(found[1])}%` : null));
    // "50/50", "a 30/70 split" and "1/2 upfront".
    write(/(?<![\d/.])(\d{1,3})\s?\/\s?(\d{1,3})(?![\d/]|\.\d)/g, (found, index) => {
      const [a, b] = [Number(found[1]), Number(found[2])];
      if (a + b === 100) {
        return `${mark}${a}% / ${mark}${b}%`;
      }
      return a < b && b <= 4 && paid(found[0], index) ? `${mark}${Math.round((1000 * a) / b) / 10}%` : null;
    });
    write(/\b(?:in full|(?:the )?(?:full|whole|entire) (?:payment|amount|price|fee|sum|total)|everything|all of it)(?= (?:is |are |to be |must be |has to be )?(?:paid |due |payable )?(?:up ?front|up-front|in advance|before|on (?:delivery|completion|approval|launch|handover)|at the end|after)\b)/g, (found, index) => (paid(found[0], index) ? `${mark}100%` : null));
    return out;
  }

  /**
   * The clause around a stretch of a text: what is between the punctuation on both sides.
   *
   * :param text: The text.
   * :param index: Where the stretch starts.
   * :param end: Where it ends.
   * :return: The clause.
   */
  static clause(text, index, end) {
    const stop = /[!?;:,()[\]—–\n]|\.(?!\d)/;
    const after = text.slice(end);
    const cut = stop.exec(after);
    return `${text.slice(0, index).split(stop).at(-1)}${text.slice(index, end)}${cut ? after.slice(0, cut.index) : after}`;
  }

  // ---------------------------------------------------------------- the numbers of a text

  /**
   * Find every number of a text with its unit (step 3 above).
   *
   * :param text: Text from spelledOut(), with what was read already blanked out.
   * :param full: The same text before anything was blanked, of the same length, where units
   *   and labels are looked for.
   * :return: A list of {value, other, unit, noun, words, said, index, end}: other is a
   *   second reading of the digits ("1.400" is 1.4 and 1,400) or null; noun the unit as
   *   written; words true for a number written in words.
   */
  static scan(text, full = text) {
    const found = [];
    for (const match of text.matchAll(/\d[\d,]*(?:\.\d+)*/g)) {
      const digits = match[0].replace(/,+$/, "");
      const index = match.index;
      const end = index + digits.length;
      const words = full[index - 1] === AnswerNumbers.MARK;
      const before = full.slice(0, words ? index - 1 : index);
      const after = full.slice(end);
      // Part of a word ("html5", "covid-19", "3d", "1080p") or of an identifier.
      if (/[\p{L}_#@]$/u.test(before) || /\p{L}[-/]$/u.test(before) || /^(?:st|nd|rd|th)\b/.test(after)) {
        continue;
      }
      const thousand = /^\s?k\b/.test(after);
      if (!thousand && /^\p{L}/u.test(after) && !/^(?:hours?|hrs?|h|days?|w|wks?|weeks?|mins?|usd|eur|gbp|jpy|krw|chf)\b/.test(after)) {
        continue;
      }
      // A fraction of something else than the payment: "half (1/2) of it is a draft".
      const over = /^\s?\/\s?(\d{1,2})(?![\d/])/.exec(after);
      const under = /(?<![\d/])(\d{1,2})\s?\/\s?$/.exec(before);
      if ((over && Number(digits) <= Number(over[1])) || (under && Number(under[1]) <= Number(digits))) {
        continue;
      }
      // The number of a list: "(1) design (2) revisions".
      if (/^\d$/.test(digits) && /\($/.test(before) && /^\)/.test(after)) {
        continue;
      }
      // A time of day, or opening hours: "9am", "9:30", "9-5", "24/7".
      if (/^\s?(?:am|pm|a\.m|p\.m|o'clock)\b|^:\d\d|^\/7\b/.test(after) || /(?:\d:|24\/)$/.test(before) || AnswerNumbers.openingHours(Number(digits.replace(/,/g, "")), before, after)) {
        continue;
      }
      let [unit, noun] = AnswerNumbers.unitAfter(after);
      if (unit === null && AnswerNumbers.NAMES.test(before)) {
        unit = "plain";
      }
      const label = /^(.*?)\s?[:=]\s?(?:about |around |approx\.? |roughly |up to |~|≈)*$/s.exec(before.split(/[.!?;,|\n]/).at(-1));
      if (unit === null && label) {
        const entry = AnswerNumbers.LABELS.find(([, pattern]) => pattern.test(label[1]));
        unit = entry ? entry[0] : (AnswerNumbers.PLAIN_LABEL.test(label[1]) ? "plain" : null);
      }
      const plainDigits = digits.replace(/,/g, "");
      const parts = plainDigits.split(".");
      const grouped = parts.length > 1 && parts.slice(1).every((part) => part.length === 3) && parts[0].length <= 3;
      const scale = thousand || unit === "grand" ? 1000 : 1;
      found.push({
        value: (parts.length > 2 ? Number(parts.join("")) : Number(plainDigits)) * scale,
        other: grouped ? Number(parts.join("")) : null,
        unit: thousand || unit === "grand" ? "money" : unit,
        noun: noun,
        words: words,
        said: `${digits}${thousand ? "k" : ""}`,
        index: index,
        end: end,
      });
    }
    return found;
  }

  /**
   * Say whether a number is one end of opening hours on a twelve-hour clock, "9-5" or "10 to
   * 6": the second is the smaller, which no range of amounts is, and no unit follows.
   *
   * :param value: The number.
   * :param before: The text before it.
   * :param after: The text after it.
   * :return: True when it is.
   */
  static openingHours(value, before, after) {
    const next = /^\s?(?:-|–|to)\s?(\d{1,2})(?![\d%])(.*)$/s.exec(after);
    if (next) {
      return value <= 12 && Number(next[1]) < value && AnswerNumbers.unitAfter(next[2])[0] === null;
    }
    const first = /(?<!\d)(\d{1,2})\s?(?:-|–|to)\s?$/.exec(before);
    return first !== null && Number(first[1]) <= 12 && value < Number(first[1]) && AnswerNumbers.unitAfter(after)[0] === null;
  }

  /**
   * The unit written after a number, over the far end of a range: "16 to 20 hours" gives
   * 16 its hours.
   *
   * :param after: The text after the number.
   * :param depth: How many more numbers of a range to read past.
   * :return: [unit, the word], or [null, ""].
   */
  static unitAfter(after, depth = 2) {
    for (const [unit, pattern] of AnswerNumbers.UNITS) {
      const match = AnswerNumbers.once`^[\\s-]{0,3}(?:${AnswerNumbers.BETWEEN}[\\s-]+){0,3}(${pattern})`.exec(after);
      if (match) {
        return [unit, match[1]];
      }
    }
    const far = depth > 0 ? /^\s?(?:–|—|-|\+|&|\/|to|or|and|up to|through|x|×)\s?(?:and |about |around |up to )?[$€£¥₩]?\u2060?\d[\d,]*(?:\.\d+)?/.exec(after) : null;
    return far ? AnswerNumbers.unitAfter(after.slice(far[0].length), depth - 1) : [null, ""];
  }

  // ---------------------------------------------------------------- what the site gave

  /**
   * Collect what this check needs to know of the member's own site.
   *
   * :param quotes: The quote_work results.
   * :param dates: Every date the first check takes as the site's, as YYYY-MM-DD.
   * :param own: What MemberAnswer.siteFigures() is given, with profile (the get_profile
   *   result), today, labels (the board's labels of the packages) and kinds.
   * :param shares: The shares of a payment the site's own sentences state, in percent.
   * :return: The figures by unit; see the properties below.
   */
  static site(quotes, dates, own, shares) {
    const given = quotes.filter((quote) => quote && typeof quote === "object");
    const ok = given.filter((quote) => quote.ok);
    const day = (quote, field) => (quote[field] && Figures.isDate(quote[field].date) ? quote[field].date : null);
    const each = (field) => [...new Set(ok.map((quote) => day(quote, field)).filter(Boolean))];
    const rules = (Array.isArray(own.rules) ? own.rules : []).filter((rule) => typeof rule === "string");
    const profile = own.profile && typeof own.profile === "object" ? own.profile : {};
    const rush = profile.rush && typeof profile.rush === "object" ? profile.rush.whenDeadlineWithinDays : null;
    const site = {
      today: own.today || each("today")[0] || null,
      dates: [...new Set(dates)],
      starts: each("start"),
      nextStarts: each("nextStart"),
      finishes: each("earliestFinish"),
      deadlines: own.deadline ? [own.deadline] : each("deadline"),
      // The working days each package needs, and all of them together.
      work: ok.map((quote) => quote.daysNeeded).filter((days) => typeof days === "number"),
      // Whether some quote has no rush surcharge: then "0% rush" is what the site says.
      noRush: ok.some((quote) => quote.rush === false || quote.rushSurchargePct === 0),
      paces: ok.filter((quote) => typeof quote.daysNeeded === "number" && typeof quote.hours === "number").map((quote) => ({hours: quote.hours, days: quote.daysNeeded})),
      rushDays: typeof rush === "number" ? [rush] : [],
      // A share stated by the site, and what is left of the price beside it.
      shares: [...new Set(shares.flatMap((share) => [share, Math.round((100 - share) * 10) / 10]))].filter((share) => share > 0),
      // Numbers with their units in the member's own sentences: "2 rounds of revisions".
      stated: [],
      values: new Set(),
      rulesText: rules.join("\n").toLowerCase(),
      labels: (Array.isArray(own.labels) ? own.labels : []).join("\n").toLowerCase(),
      kinds: Array.isArray(own.kinds) ? own.kinds : null,
    };
    const byPackage = new Map(ok.filter((quote) => typeof quote.daysNeeded === "number").map((quote) => [quote.packageId, quote.daysNeeded]));
    if (byPackage.size > 1) {
      site.work.push([...byPackage.values()].reduce((sum, days) => sum + days, 0));
    }
    const read = new Set();
    const visit = (value, key) => {
      if (typeof value === "number") {
        site.values.add(value);
      } else if (typeof value === "string" && !["page", "url", "handle"].includes(key) && !read.has(value) && AnswerNumbers.HAS_NUMBER.test(value)) {
        read.add(value);
        for (const entry of AnswerNumbers.scan(AnswerNumbers.withoutDates(AnswerNumbers.spelledOut(value.toLowerCase().replace(/[‘’]/g, "'"))))) {
          site.values.add(entry.value);
          // The rush rule's days are kept apart (rushDays): "10 days away" is no length.
          if (key !== "rush" && key !== "display") {
            site.stated.push(entry);
          }
        }
      } else if (value && typeof value === "object" && !(typeof value.date === "string" && Figures.isDate(value.date))) {
        for (const [name, item] of Object.entries(value)) {
          visit(item, Array.isArray(value) ? key : name);
        }
      }
    };
    visit(given, "");
    visit(profile, "");
    visit(rules, "");
    visit(own.labels || [], "");
    for (const total of Array.isArray(own.totals) ? own.totals : []) {
      site.values.add(total.cents / 100);
      site.values.add(total.hours);
    }
    for (const date of site.dates) {
      site.values.add(Number(date.slice(0, 4)));
    }
    return site;
  }

  /**
   * A text without its written dates, whose digits are no numbers of their own.
   *
   * :param text: The text.
   * :return: The text.
   */
  static withoutDates(text) {
    const month = AnswerNumbers.MONTH;
    return text
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
      .replace(AnswerNumbers.each`\\b${month}\\s\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s20\\d\\d\\b)?|\\b\\d{1,2}(?:st|nd|rd|th)?\\s${month}(?:,?\\s20\\d\\d\\b)?`, " ");
  }

  /**
   * How far apart the site's dates are, as counts a reader could state.
   *
   * :param from: Dates.
   * :param to: Dates.
   * :param working: Whether to count working days as well.
   * :return: The counts, in days.
   */
  static distances(from, to, working) {
    const counts = new Set();
    for (const a of from) {
      for (const b of to) {
        const days = Figures.daysBetween(a, b);
        if (days <= 0) {
          continue;
        }
        counts.add(days);
        if (working) {
          let weekdays = 0;
          for (let day = 1; day <= days; day += 1) {
            weekdays += [0, 6].includes(Figures.toDate(Figures.addDays(a, day)).getUTCDay()) ? 0 : 1;
          }
          counts.add(weekdays);
        }
      }
    }
    return counts;
  }

  /**
   * Say whether a count of days, weeks or months is one the site gives: the working days it
   * needs, the days of its rush rule, a count in its own sentences, or the time between two
   * of its dates. The words around the count say which of these it can be.
   *
   * :param entry: The number, from scan().
   * :param text: The whole text it is in.
   * :param site: The site, from site().
   * :return: True when it is.
   */
  static durationKnown(entry, text, site) {
    if (site.stated.some((one) => one.unit === entry.unit && one.value === entry.value)) {
      return true;
    }
    const before = text.slice(0, entry.index).slice(-40);
    const after = text.slice(entry.end, entry.end + 40);
    const unit = AnswerNumbers.UNITS.find(([name]) => name === entry.unit)[1];
    const tail = after.replace(AnswerNumbers.once`^[\\s-]{0,3}(?:${AnswerNumbers.BETWEEN}[\\s-]+){0,3}(?:${unit})`, "");
    const clause = AnswerNumbers.clause(text, entry.index, entry.end);
    if (/\b(?:pay|pays|paid|payment|payments|payable|invoices?|deposit|balance|up ?front|notice)\b/.test(clause)) {
      // When money or notice is due is a term of its own: only a rule can state it.
      return false;
    }
    const working = /^[\s-]*(?:full |whole )?(?:working|business|week)[\s-]?days?\b|^[\s-]*(?:workdays?|weekdays?)\b/.test(after);
    const atLeast = AnswerNumbers.AT_LEAST.test(before);
    const atMost = AnswerNumbers.AT_MOST.test(before);
    const today = site.today ? [site.today] : [];
    const everyDate = [...site.finishes, ...site.starts, ...site.nextStarts, ...site.deadlines];
    const all = [...site.work];
    if (/\b(?:rush|deadline)\b/.test(clause) || /^\s?away\b/.test(tail)) {
      all.push(...site.rushDays);
    }
    let days = [];
    if (/^\s?(?:of (?:work|effort)|worth|of (?:my|her|his|their) time)\b/.test(tail)) {
      // Only the site's own count of the work.
    } else if (/^\s?(?:from (?:now|today)|away|out)\b/.test(tail) || (/\b(?:in|within)\s(?:just |only |about |around |roughly |under |less than |as little as |the next )*\u2060?$/.test(before) && !/^\s?(?:of|before|after|past|later|ahead|late|earlier)\b/.test(tail))) {
      // Counted from today: "in 3 days", "40 days away".
      days = AnswerNumbers.distances(today, atMost || AnswerNumbers.FINISH.test(before) ? site.finishes : everyDate, working);
    } else if (/^\s?(?:before|after|ahead|past|later?|early|earlier|beyond|to spare|spare|of (?:slack|margin|buffer|room)|left|between|from|short|behind|until|till|in between|apart)\b/.test(tail) || /\b(?:late by|early by|slips|slip by|moves?|moves by|push\w*|extend\w*|by|extra|leaves?|leaving|with|between|gap of|margin of)\s(?:about |around |roughly |just |only |well |over |under |almost |nearly |more than |less than |at least |a |an )*\u2060?$/.test(before)) {
      // Between two dates: "three days past your deadline".
      days = AnswerNumbers.distances(site.dates, site.dates, working);
    } else if (!working) {
      // How long the work runs, first and last day counted or not.
      days = AnswerNumbers.distances(site.starts, site.finishes, false);
      days = [...days, ...[...days].map((count) => count + 1)];
    }
    all.push(...days);
    if (entry.unit === "days") {
      return all.includes(entry.value)
        || (atLeast && all.some((count) => count >= entry.value))
        || (atMost && all.some((count) => count <= entry.value));
    }
    // Weeks and months are round figures: 25 days are "three weeks" and "almost four".
    const [calendar, workdays] = entry.unit === "weeks" ? [7, 5] : [30.4, 21.7];
    const lengths = [...[...days].map((count) => count / calendar), ...site.work.map((count) => count / workdays)];
    return lengths.some((count) => (Number.isInteger(entry.value) ? Math.round(count) === entry.value : Math.abs(count - entry.value) <= 0.5)
      || (atLeast && count >= entry.value)
      || (atMost && count <= entry.value));
  }

  /**
   * Say whether the site gives a number, by its unit (step 4 above).
   *
   * :param entry: The number, from scan().
   * :param text: The whole text it is in, from spelledOut().
   * :param site: The site, from site().
   * :param first: The first check: {figures, ruleFigure}: the site's figures it compares
   *   with, and whether a figure stands in the context of the working rule it is from.
   * :return: True when the site gives it, or when it is no figure of the site's to give.
   */
  static known(entry, text, site, first) {
    const {value, unit} = entry;
    const same = (other) => other === value || other === entry.other;
    if (unit === "plain") {
      return true;
    }
    if (unit === "hours") {
      return first.figures.hours.some(same) || first.ruleFigure({type: "hours", hours: value, index: entry.index, end: entry.end});
    }
    if (unit === "money") {
      const code = entry.noun ? AnswerNumbers.CURRENCY_CODES.find(([pattern]) => pattern.test(entry.noun)) : null;
      const codes = code && code[1] !== null ? [code[1]] : [...new Set(first.figures.money.map((one) => one.currency))].filter((one) => !code || /^(?:USD|CAD|AUD|NZD|SGD|HKD)$/.test(one));
      const cents = [value, entry.other].filter((one) => one !== null).map(Figures.cents);
      return first.figures.money.some((one) => codes.includes(one.currency) && cents.includes(one.cents))
        || cents.some((one) => first.ruleFigure({type: "money", cents: one, currencies: codes, index: entry.index, end: entry.end}));
    }
    if (unit === "percent") {
      return first.figures.percents.includes(value) || site.shares.includes(value) || first.ruleFigure({type: "percent", value: value, index: entry.index, end: entry.end});
    }
    if (["days", "weeks", "months"].includes(unit)) {
      return AnswerNumbers.durationKnown(entry, text, site);
    }
    if (unit === "terms" && value === 2 && site.shares.length) {
      // A share before the work starts and the rest later are two payments.
      return true;
    }
    if (["rounds", "terms", "minutes", "years"].includes(unit)) {
      return site.stated.some((one) => one.unit === unit && one.value === value);
    }
    if (unit === "things" || unit === "drafts") {
      const stem = entry.noun.replace(/s$/, "");
      // "one page", "two languages": said of the work, not a term of it. How many concepts or
      // drafts a client sees is a term, and so is any larger number.
      return value <= (unit === "things" ? 2 : 1) || site.stated.some((one) => one.value === value && one.noun.replace(/s$/, "") === stem);
    }
    // No unit. In words it is mostly "this one" or "all three"; a large one is an amount.
    return value === 1 || (entry.words && value <= 12) || site.values.has(value) || (entry.other !== null && site.values.has(entry.other));
  }

  /**
   * What the site gave of a unit, for the line on the card.
   *
   * :param unit: The unit, or null.
   * :param site: The site, from site().
   * :param figures: The site's figures of the first check.
   * :return: [quoted, stated]: the texts the quotes gave and all the site gives some other
   *   way, for MemberAnswer.listing(). Both are empty when the site gave nothing of it.
   */
  static listed(unit, site, figures) {
    const percent = (value) => `${value}%`;
    if (unit === "hours") {
      return [figures.quoted.hours.map(Figures.hours), figures.hours.map(Figures.hours)];
    }
    if (unit === "share") {
      return [[], site.shares.map(percent)];
    }
    if (unit === "percent") {
      return [figures.quoted.percents.map(percent), [...site.shares, ...figures.percents].map(percent)];
    }
    if (["days", "weeks", "months"].includes(unit)) {
      return [site.work.map((days) => Figures.count(days, "working day", "working days")), []];
    }
    if (["rounds", "terms", "drafts", "things", "minutes", "years"].includes(unit)) {
      return [[], site.stated.filter((one) => one.unit === unit).map((one) => `${one.value} ${one.noun}`)];
    }
    const write = (entry) => Figures.money(entry.cents, entry.currency);
    return [figures.quoted.money.map(write), figures.money.map(write)];
  }

  /**
   * Say whether hours a day or a week are the pace the site's own quote implies: "15 hours a
   * week" for 24 hours in 8 working days. The site publishes no such figure, but its hours
   * and its working days allow only a few.
   *
   * :param text: The normalized text.
   * :param figure: The hours: {hours, index, end}.
   * :param site: The site, from site().
   * :return: True when they are.
   */
  static paceKnown(text, figure, site) {
    const each = /^\s?(?:a|per|each|every|\/)\s?(?:working |week)?(day|week)\b/.exec(text.slice(figure.end));
    if (!each) {
      return false;
    }
    const daily = each[1] === "week" ? figure.hours / 5 : figure.hours;
    return site.paces.some(({hours, days}) => daily * days >= hours && daily * (days - 1) < hours);
  }

  /**
   * Say whether an amount is a share of a price that the site asks for at some moment: "$700
   * upfront" where the site says 50% of $1,400 is paid upfront.
   *
   * :param text: The normalized text.
   * :param figure: The amount: {cents, currencies, index, end}.
   * :param site: The site, from site().
   * :param money: The amounts the site gave.
   * :return: True when it is.
   */
  static shareKnown(text, figure, site, money) {
    if (!site.shares.length || !/\b(?:up ?front|up-front|in advance|deposit|down ?payment|before|on (?:delivery|completion|approval|launch|handover)|half|remaining|remainder|rest|balance)\b|%/.test(AnswerNumbers.clause(text.replace(/[()]/g, " "), figure.index, figure.end))) {
      return false;
    }
    return money.some((entry) => figure.currencies.includes(entry.currency) && site.shares.some((share) => Math.round((entry.cents * share) / 100) === figure.cents));
  }

  // ---------------------------------------------------------------- the dates

  /**
   * Read the dates the first check does not, and name those the site contradicts (step 2).
   *
   * :param text: Text from spelledOut().
   * :param site: The site, from site().
   * :param first: The first check: {dateFigure, dateKnown, negated}.
   * :return: {text, found}: the text with every date read blanked out, and the wrong ones,
   *   each {type: "date", said}.
   */
  static dates(text, site, first) {
    let rest = text;
    const found = [];
    const wrong = (said) => {
      // The text is in lower case: the card shows its days and months as they are written.
      const shown = said.replaceAll(AnswerNumbers.MARK, "").replace(/[\s.,]+$/, "").trim()
        .replace(AnswerNumbers.each`\\b(?:${AnswerNumbers.LONG_WEEKDAY}|${AnswerNumbers.MONTH})`, (name) => name.charAt(0).toUpperCase() + name.slice(1));
      found.push({type: "date", said: shown});
      return true;
    };
    // Each match of a pattern is read, from the last to the first so the positions hold, and
    // replaced: by nothing, or by the date it is, for the checks after this one.
    let now = text;
    const each = (pattern, read) => {
      now = rest;
      for (const match of [...rest.matchAll(pattern)].reverse()) {
        const put = read(match);
        if (put !== false) {
          rest = `${rest.slice(0, match.index)} ${typeof put === "string" ? put : ""} ${rest.slice(match.index + match[0].length)}`;
        }
      }
    };
    const beforeOf = (match) => now.slice(0, match.index);
    const afterOf = (match) => now.slice(match.index + match[0].length);
    const negated = (match) => first.negated(now, match.index);
    // The date as the first check writes it, once the site is known to give it.
    const written = (dates) => site.dates.find((one) => first.dateKnown(dates, [one])) || null;
    const dated = /(?:\b(?:by|on|before|until|till|from|is|due|for|to|starts?|starting|starting on|finish(?:es|ed|ing)?|done|ready|date|live|deliver(?:y|ed)?|no later than)|:)\s*$/;
    const strongly = /(?:\b(?:by|on|before|until|till|finish(?:es|ed|ing)?|done|ready|starts?|starting|date|live|delivered|no later than)|:)\s*$/;
    // 2026/12/16 and 2026.12.16.
    each(/(?<![\d.])(20\d\d)([/.])(\d{1,2})\2(\d{1,2})(?![\d.]*\d)/g, (match) => {
      const date = first.dateFigure([[Number(match[3]), Number(match[4]), Number(match[1])]]);
      if (date === null) {
        return false;
      }
      const known = written(date.dates);
      return known === null ? wrong(match[0]) : known;
    });
    // 12/16/2026, 16.12.2026, 16-12-26: the month first or the day first.
    each(/(?<![\d./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?!\d|[./-]\d)/g, (match) => {
      const [a, b, year] = [Number(match[1]), Number(match[3]), Number(match[4]) + (match[4].length === 2 ? 2000 : 0)];
      const date = AnswerNumbers.NAMES.test(beforeOf(match)) ? null : first.dateFigure([[a, b, year], [b, a, year]]);
      if (date === null) {
        return false;
      }
      const known = written(date.dates);
      return known === null ? wrong(match[0]) : known;
    });
    // 12/16, and 16.12. after a word that takes a date.
    each(/(?<![\d./$€£¥₩])(\d{1,2})([./])(\d{1,2})(?:\.(?!\d))?(?![\d%/]|[.]\d|\s?(?:hours?|hrs?|h|days?|weeks?|months?|rounds?|grand|k|x|usd|eur|dollars?|euros?|times)\b)/g, (match) => {
      const [a, b] = [Number(match[1]), Number(match[3])];
      const before = beforeOf(match);
      if (a === 24 && b === 7 || AnswerNumbers.NAMES.test(before) || !(match[2] === "/" ? dated.test(before) || a > 4 || b > 4 : strongly.test(before))) {
        return false;
      }
      const date = first.dateFigure([[a, b, null], [b, a, null]]);
      if (date === null) {
        return false;
      }
      const known = written(date.dates);
      return known === null ? wrong(match[0]) : `${known}${/\.$/.test(match[0]) ? "." : ""}`;
    });
    // The written dates the first check reads stay; only their weekday goes with them.
    const days = new Set(site.dates.map((date) => Number(date.slice(8))));
    each(AnswerNumbers.each`\\b${AnswerNumbers.WEEKDAY},? (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:\\d|[.,]\\d|\\s?(?:am|pm|hours?|hrs?|h|days?|weeks?|%|percent)\\b|\\s${AnswerNumbers.MONTH})`, (match) => {
      if (Number(match[1]) > 31) {
        return false;
      }
      if (!days.has(Number(match[1]))) {
        wrong(match[0]);
      }
      return true;
    });
    each(/\b(?:by|on|before|until|till|from|is) the (\d{1,2})(?:st|nd|rd|th)\b(?=\s*(?:$|[.,;:!?)])|\s+(?:at|and|but|if|or|with|for|so|because|since|latest)\b)/g, (match) => {
      if (!days.has(Number(match[1]))) {
        wrong(match[0].replace(/^\w+ /, ""));
      }
      return true;
    });
    if (site.today) {
      AnswerNumbers.vagueDates(each, {beforeOf, afterOf, negated}, site, wrong);
    }
    return {text: rest, found: found};
  }

  /**
   * Read the dates that name a day or a stretch of time without a number: "tomorrow", "this
   * Friday", "mid-November", "by the end of the month", "next week".
   *
   * :param each: dates()'s reader of a pattern.
   * :param around: {beforeOf, afterOf, negated}: the text before and after a match, and
   *   whether the words before it turn it around.
   * :param site: The site, from site().
   * :param wrong: Takes the words of a wrong date.
   */
  static vagueDates(each, around, site, wrong) {
    const {beforeOf, afterOf, negated} = around;
    const {today} = site;
    const year = Number(today.slice(0, 4));
    const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
    const near = (match) => `${beforeOf(match).split(/[.!?;,()—\n]/).at(-1)}`;
    // Right when a date of the site's falls in it, or, said as a limit, when the work is
    // done by then. Of a finish, only a finish or the deadline can fall in it; of a start,
    // only a start.
    const right = (match, from, to, limit) => {
      const words = `${near(match)} ${match[0]}`;
      const starts = /\b(?:start|begin|free|available|open)/.test(words);
      const dates = starts ? [today, ...site.starts, ...site.nextStarts] : (AnswerNumbers.FINISH.test(words) ? [...site.finishes, ...site.deadlines] : site.dates);
      return dates.some((date) => date >= from && date <= to) || (limit && site.finishes.some((date) => date <= to));
    };
    const ofWork = (match) => AnswerNumbers.OF_THE_WORK.test(`${near(match)}${match[0]}${afterOf(match).split(/[.!?;,()—\n]/)[0]}`);
    const check = (match, from, to, limit) => {
      if (ofWork(match) && !negated(match) && !right(match, from, to, limit)) {
        wrong(match[0]);
      }
      return true;
    };
    each(/\b(?:the )?day after tomorrow\b/g, (match) => check(match, Figures.addDays(today, 2), Figures.addDays(today, 2), false));
    each(/\btomorrow\b/g, (match) => check(match, Figures.addDays(today, 1), Figures.addDays(today, 1), false));
    // A weekday alone. "on Fridays", "Monday to Friday" and "a Thursday" are no date.
    each(AnswerNumbers.each`\\b(by|before|until|till|on|this|this coming|coming|next|from|starting|starts?|finish(?:es|ed|ing)?|done|ready|delivered) (${AnswerNumbers.LONG_WEEKDAY})\\b(?!s\\b|'s|\\s?(?:to|through|thru|–|-|and|or|,|\\.?\\s*$ ) ?${AnswerNumbers.LONG_WEEKDAY}|,? (?:the )?\\d|,? ${AnswerNumbers.MONTH})`, (match) => {
      const wanted = AnswerNumbers.WEEKDAYS.indexOf(match[2]);
      const ahead = (wanted - Figures.toDate(today).getUTCDay() + 7) % 7;
      const day = Figures.addDays(today, ahead);
      const later = Figures.addDays(day, 7);
      const limit = /^(?:by|before|until|till)$/.test(match[1]);
      if (!ofWork(match) || negated(match) || right(match, day, day, limit) || (match[1] === "next" && right(match, later, later, limit))) {
        return true;
      }
      wrong(match[0]);
      return true;
    });
    // A part of a month, and a month as a limit.
    const month = `(${AnswerNumbers.MONTH})(?: (20\\d\\d))?(?! ?\\d)`;
    const monthOf = (said, given) => {
      const number = AnswerNumbers.MONTHS[said.slice(0, 3)];
      // The nearest such month: not one long past.
      const guess = number < Number(today.slice(5, 7)) - 2 ? year + 1 : year;
      return [given ? Number(given) : guess, number];
    };
    const part = (match, name, said, given) => {
      const [y, m] = monthOf(said, given);
      const span = {early: [1, 12], start: [1, 12], beginning: [1, 12], mid: [9, 21], middle: [9, 21], late: [18, 31], end: [18, 31]}[name];
      const limit = /\b(?:by|before|until|till|no later than|ahead of|in time for)(?: the| about| around)?\s*$/.test(beforeOf(match));
      return check(match, iso(y, m, span[0]), iso(y, m, Math.min(span[1], lastDay(y, m))), limit);
    };
    each(AnswerNumbers.each`\\b(early|mid|middle|late|end|start|beginning)(?: |-|- | of | in |-of-)(?:the )?${month}`, (match) => part(match, match[1], match[2], match[3]));
    each(AnswerNumbers.each`\\b(by|before|until|till) ${month}(?=\\s*(?:$|[.,;:!?)])|\\s+(?:at|and|but|if|or|with|for|so|because|since)\\b)`, (match) => {
      const [y, m] = monthOf(match[2], match[3]);
      return check(match, iso(y, m, 1), iso(y, m, lastDay(y, m)), true);
    });
    each(AnswerNumbers.each`\\bin ${month}(?=\\s*(?:$|[.,;:!?)])|\\s+(?:at|and|but|if|or|with|for|so|because|since)\\b)`, (match) => {
      if (!AnswerNumbers.FINISH.test(near(match)) && !/\bstart/.test(near(match))) {
        return false;
      }
      const [y, m] = monthOf(match[1], match[2]);
      return check(match, iso(y, m, 1), iso(y, m, lastDay(y, m)), false);
    });
    // Weeks, months and the year as they stand today.
    const weekday = (Figures.toDate(today).getUTCDay() + 6) % 7;
    const monday = Figures.addDays(today, -weekday);
    const thisMonth = Number(today.slice(5, 7));
    const spans = {
      "this week": [today, Figures.addDays(monday, 6)],
      "next week": [Figures.addDays(monday, 7), Figures.addDays(monday, 13)],
      "this month": [today, iso(year, thisMonth, lastDay(year, thisMonth))],
      "next month": thisMonth === 12 ? [iso(year + 1, 1, 1), iso(year + 1, 1, 31)] : [iso(year, thisMonth + 1, 1), iso(year, thisMonth + 1, lastDay(year, thisMonth + 1))],
      "this year": [today, iso(year, 12, 31)],
    };
    each(/\b(?:by |before |until )?(?:the )?(end|start|beginning) of (the|this|next) (week|month|year)\b/g, (match) => {
      const span = spans[`${match[2] === "the" ? "this" : match[2]} ${match[3]}`];
      if (!span || match[1] !== "end") {
        return false;
      }
      return check(match, span[0], span[1], true);
    });
    each(/\b(?:this|next) (?:week|month)\b/g, (match) => {
      if (!AnswerNumbers.FINISH.test(near(match)) || /\bstart/.test(near(match))) {
        return false;
      }
      const span = spans[match[0]];
      return check(match, span[0], span[1], /\bby\s*$/.test(beforeOf(match)));
    });
  }

  /**
   * Check what a written date is said to be, where the words before it leave no doubt: "the
   * earliest finish is" takes a finish the site gave, and "finished on" no day the work only
   * starts.
   *
   * :param figures: The dates the first check read, with index.
   * :param text: The text they are in.
   * :param site: The site, from site().
   * :param first: The first check: {dateKnown}.
   * :return: The wrong ones.
   */
  static wrongRole(figures, text, site, first) {
    if (!site.finishes.length) {
      return [];
    }
    return figures.filter((figure) => {
      if (figure.type !== "date" || !first.dateKnown(figure.dates, site.dates)) {
        return false;
      }
      const before = text.slice(0, figure.index).replace(AnswerNumbers.once`${AnswerNumbers.WEEKDAY},?\\s*$`, "");
      if (/\bearliest (?:possible )?(?:finish|completion|delivery)(?: date)?\s?(?:is|of|:|=|on|would be|falls on)?\s*(?:on )?$/.test(before)) {
        return !first.dateKnown(figure.dates, site.finishes);
      }
      if (/\b(?:finish(?:ed|es)?|done|complete[ds]?|ready|delivered) on\s*$/.test(before)) {
        return !first.dateKnown(figure.dates, [...site.finishes, ...site.deadlines]);
      }
      return false;
    });
  }

  // ---------------------------------------------------------------- terms without a number

  /**
   * Work of another kind, as an agent may name it: each kind of Guild Street's, and work the
   * street has no kind for.
   */
  static WORK = [
    ["logo", "logos?"], ["design", "designs?"], ["frontend", "front-?end|coding"], ["backend", "back-?end"],
    ["copy", "copy|copywriting"], ["translation", "translations?"], ["illustration", "illustrations?|drawings?"],
    [null, "hosting|domains?|domain name|seo|photos?|photography|photo shoot|icons?|animations?|videos?|maintenance|training|newsletters?|social media posts?|brochures?|business cards?"],
  ];

  /**
   * Ways to say that nothing is paid before the work starts.
   */
  static NOTHING_UPFRONT = [
    /\b(?:nothing|no (?:payment|money)) (?:is )?(?:(?:due|needed|required|necessary|to pay) )?(?:up ?front|up-front|in advance|before (?:i|we|she|he|they|work|the work) starts?)\b/g,
    /\b(?:no|without an?|without any|skip the|don't need an?|don't need any) (?:up ?front|up-front|advance) (?:payment|deposit|fee)\b/g,
    /\b(?:no|without an?|without any|skip the|don't need an?) (?:deposit|down ?payment|prepayment)\b/g,
    /\b(?:deposit|up ?front payment|up-front payment) (?:is|are) (?:not (?:needed|required|necessary)|optional|waived)\b/g,
    /\b(?:deposit|up ?front payment|up-front payment) isn't (?:needed|required|necessary)\b/g,
    /\bpay (?:me |us )?(?:only |just )?(?:on|upon|after) (?:delivery|completion|launch|handover)\b/g,
    /\bpa(?:y|yment)(?: is)? (?:only|just) (?:after|on|upon|at|when|once)\b/g,
  ];

  /**
   * Find terms an answer changes without a number: more revisions than the site includes,
   * nothing upfront where the site asks for a share, and work of another kind included in
   * the price. "Two rounds of revisions are included." is none of these.
   *
   * :param text: Text from spelledOut().
   * :param site: The site, from site().
   * :param first: The first check: {negated}.
   * :return: The terms, each {type, said, unit}; unit says which figures of the site's to
   *   list beside it, or null.
   */
  static terms(text, site, first) {
    const found = [];
    const said = (match) => match[0].replaceAll(AnswerNumbers.MARK, "").trim();
    const clauseOf = (match) => AnswerNumbers.clause(text, match.index, match.index + match[0].length);
    const rounds = "(?:rounds?|revisions?|changes|edits?|iterations?|corrections?|tweaks)";
    if (!/\bunlimited\b|\bas many\b/.test(site.rulesText)) {
      for (const match of text.matchAll(AnswerNumbers.each`\\b(?:unlimited|endless|limitless|as many) (?:\\w+ )?${rounds}\\b|\\b${rounds} (?:are|is) (?:unlimited|endless)\\b`)) {
        if (!first.negated(text, match.index)) {
          found.push({type: "count", said: said(match), unit: "rounds"});
        }
      }
    }
    for (const match of text.matchAll(AnswerNumbers.each`\\b(?:add|include|give|offer|allow|do|get|have) (?:you )?(?:an?|${AnswerNumbers.MARK}?1) (?:more|extra|additional|further|second|third|fourth|fifth) (?:\\w+ ){0,2}?${rounds}\\b`)) {
      if (!first.negated(text, match.index) && !/\b(?:cost|charge|quoted?|billed|price|separately|extra (?:fee|cost|charge)|hours?)\b/.test(clauseOf(match))
        && !site.stated.some((one) => one.unit === "rounds" && {second: 2, third: 3, fourth: 4, fifth: 5}[/\b(?:second|third|fourth|fifth)\b/.exec(match[0])?.[0]] <= one.value)) {
        found.push({type: "count", said: said(match), unit: "rounds"});
      }
    }
    if (site.shares.length) {
      // The site asks for a share before the work starts: "nothing upfront" is another deal.
      for (const pattern of AnswerNumbers.NOTHING_UPFRONT) {
        for (const match of text.matchAll(pattern)) {
          if (!/\b(?:rest|remaining|remainder|balance|other|second)\b|%/.test(clauseOf(match))) {
            found.push({type: "percent", said: said(match), unit: "share"});
          }
        }
      }
    }
    if (site.kinds) {
      for (const [kind, words] of AnswerNumbers.WORK) {
        if (kind !== null && site.kinds.includes(kind)) {
          continue;
        }
        const pattern = AnswerNumbers.each`\\b(?:an?|the|one|your|my|some|free|and|basic|simple|small|extra) (?:\\w+ ){0,2}?(?:${words})(?: \\w+)? (?:is|are|comes|come) (?:also |already |both |all )?(?:included|in the price)\\b|\\binclud(?:es?|ing) (?:also )?(?:an?|the|one|your|my|some|free|basic|simple|small|extra|${AnswerNumbers.MARK}1) (?:\\w+ ){0,2}?(?:${words})\\b`;
        for (const match of text.matchAll(pattern)) {
          const word = AnswerNumbers.once`\\b(?:${words})\\b`.exec(match[0])[0];
          if (first.negated(text, match.index) || /\b(?:not|no|never|without)\b|n't\b/.test(match[0]) || `${site.rulesText}\n${site.labels}`.includes(word)) {
            continue;
          }
          found.push({type: "concession", said: said(match), unit: null});
        }
      }
    }
    return found;
  }
}
