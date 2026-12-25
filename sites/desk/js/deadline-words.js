// Reads a deadline out of the visitor's own words: "by the end of January" is a date that
// code works out, never a model ("by the end of January" once became "No
// deadline", and four members were asked with none). What names one day becomes that day;
// what does not, such as "before Christmas" or "next month", is never guessed: the reading
// says so and the board asks for the date. README.md, "A deadline in the visitor's words",
// has every rule in one table, and tests/deadline-words.test.mjs has a case for each.
// "Today" is given by the caller: the visitor's own local date, as in the rest of the desk.
// This file has no page code, so the tests load it alone.

/**
 * Turns the words of a deadline into a date, or says why they do not name one.
 */
export class DeadlineWords {
  /**
   * How many days ago a day named without a year may lie before it means next year. "By
   * November 30" on December 24 is a day just gone by, not eleven months away, so it is
   * asked about.
   */
  static JUST_PASSED = 60;

  /**
   * The parts of the patterns below. Each is matched in any case.
   */
  static MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  static MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
  static WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  static WEEKDAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)\\b\\.?";
  static DAY = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?![\\d:%]|\\s*%)";
  static YEAR = "20\\d\\d\\b";
  static NUMBERS = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90,
  };
  static NUMBER = `(?:\\d{1,3}|${Object.keys(DeadlineWords.NUMBERS).join("|")})`;
  static UNIT = "(?:day|week|fortnight|month)s?\\b(?:'s?)?";

  /**
   * Words right before a day that make it the deadline: "by", "before", "due", "deadline:",
   * "no later than", "ready for", "live on". "On", "in" and "for" alone do not: "a video of
   * our party on March 3" names a day, not a deadline.
   */
  static CUE = "(?:on or before|no later than|not later than|at the latest(?: by)?|latest by|by|before|until|till|(?:deadline(?: date)?|(?:exact|due|end|target|delivery|finish) date|due)(?:\\s+(?:is|on|by|of|would be|(?:is |has |was )?(?:now|moved(?: to)?|changed to)|for (?:this|it)(?: is)?))?\\s*[:=-]?|date\\s*:|(?:needed|need(?: it| them| this| that| everything| all of it)?|ready|live|done|finished|complete|completed|delivered|wanted|want(?: it| them| this)?|online|launched)\\s+(?:by|on|for|before))";

  /**
   * What a cue may hold between itself and the day.
   */
  static CUE_GAP = "\\s*(?:the\\s+)?(?:(?:end|close)\\s+of\\s+(?:the\\s+)?(?:day|business)(?:\\s+on)?,?\\s+)?";

  /**
   * Words that make a time only roughly known.
   */
  static ROUGH = "(?:about|around|roughly|approximately|approx\\.?|circa|ca\\.?|maybe|perhaps|some\\s?time|less than|under|more than|over|up to|at least|almost|nearly)";

  /**
   * Words before "by", "before" or "until" with which a day is no deadline: the work must not
   * come sooner ("not before January 12", "nothing before"), need not come by then ("does not
   * need to be done by"), or the day is about something else ("open until", "we are away
   * before", "travelling until", "by courier before", "a poster for the concert before"). The
   * board then asks whether that day is the deadline.
   */
  static NOT_DUE = /(?:\b(?:not|nothing|never|cannot|\w+n't)(?:\s+(?!(?:and|but|so|or|then|because)\b)[\w']+){0,4}|\b(?:away|closed?|open|valid|shut|busy|booked|off|out|abroad|travell?ing|unavailable|available|sale|offer|lasts?|runs?|running|on\s+(?:holiday|vacation|leave|sale|tour|(?:a|the|our|my)\s+(?:trip|tour|road))|by\s+(?:courier|post|mail)|(?:for|of|about|before|after)\s+(?:an?|the|our|my|their)\s+(?:[\w'-]+\s+)?(?:concert|gig|play|match|exhibition|fair|conference|wedding|party|birthday|trip|meeting)))\s+$/i;

  /**
   * The same said after the day: "until January 20 the shop is closed", "by January 5th at the
   * earliest", "January 5 or later", "January 20 or a bit later".
   */
  static NOT_DUE_AFTER = /^,?\s*(?:at the (?:very )?earliest\b|or\s+(?:(?:an?\s+)?(?:bit|little|day|week|few\s+days|day\s+or\s+two|slightly|shortly|soon)\s+)?(?:later|after|so|thereabouts)\b|onwards?\b|(?:[\w']+\s+){1,4}?(?:(?:is|are|am|will be)\s+|(?<='(?:s|re|m|ll be)\s))(?:closed|shut|open|away|busy|off|on (?:holiday|vacation|leave))\b)/i;

  /**
   * What starts or ends "in two weeks" when that is no deadline ("our lease ends in two weeks",
   * "it's my wife's birthday in three weeks"),
   * and words after a day that count back from it ("we open in three weeks and need the site a
   * week before").
   */
  static BACK = /\b(?:an?|one|two|three|four|\d{1,2}|some|a\s+few)\s+(?:days?|weeks?)\s+(?:before|earlier|ahead|prior)\b/i;
  static HAPPENS = /\b(?:starts?|starting|begins?|ends?|expires?|leaves?|moves?|closes?|returns?|runs?\s+out)\s+$|\b(?:it's|it\s+is|there's|there\s+is|we\s+have|i\s+have)\s+(?:[\w']+\s+){0,4}(?:birthday|anniversary|wedding|party|opening|launch|fair|event|conference|exhibition|concert|show|holidays?|graduation)\s+$/i;

  /**
   * Events and seasons that name no day by themselves, after "before", "by" or "in time for".
   * The visitor's own events are here too: the page cannot know when their opening is. So is
   * Christmas: whether "before Christmas" leaves the holidays free is the visitor's to say.
   */
  static OCCASION = "(?:christmas(?:\\s+(?:day|eve|time))?|x-?mas|the\\s+holidays?|the\\s+(?:christmas|winter|summer|spring|school|festive)\\s+\\w+|new\\s+year(?:'?s)?(?:\\s+(?:eve|day))?|the\\s+new\\s+year|easter|thanksgiving|halloween|valentine'?s?(?:\\s+day)?|hanukkah|ramadan|eid|diwali|(?:lunar|chinese)\\s+new\\s+year|black\\s+friday|cyber\\s+monday|mother'?s\\s+day|father'?s\\s+day|(?:the\\s+)?(?:next\\s+)?(?:spring|summer|autumn|fall|winter)|(?:the|our|my|their|this|next)\\s+(?:[\\w'-]+\\s+){0,2}?(?:opening|launch|event|wedding|party|fair|show|conference|festival|season|sale|birthday|anniversary|exhibition|release|demo|pitch|weekend|quarter))\\b";

  /**
   * Words that only answer "what is the deadline?": a message made of these and one day
   * gives that day as the deadline, without a cue ("January 31, please").
   */
  static ANSWER_WORDS = new Set("a an and at be by can cool could date day deadline do due exact exactly fine for good great hi how i i'd i'll i'm in is it it's latest let lets let's like make maybe my need no ok okay on our perfect please pls prefer say so sorry sure thank thanks that that'd that's the then this to want we we'd we'll well were with work works would yes yep yeah you your go about let us me of set choose pick selected picked".split(" "));

  /**
   * Read the deadline one message gives.
   *
   * :param text: The visitor's message.
   * :param today: Today, as a Date in the visitor's local time.
   * :return: Null when it says nothing about when. Otherwise {words, date}, with the
   *   visitor's words as written and the day as YYYY-MM-DD; {words, date: "", none: true}
   *   for "no deadline"; or {words, date: null, why}, with weak true when the words may not be
   *   about the deadline at all. The reasons: "no-day" (the words name no single day),
   *   "passed" (the day is gone by), "two-ways" (3/4), "several" (more than one day is given
   *   as the deadline), "weekday" (the weekday and the date disagree) and "bare" (a day is
   *   named, not said to be the deadline).
   */
  static read(text, today) {
    const source = DeadlineWords.flat(text);
    const found = DeadlineWords.mentions(source, today);
    const none = DeadlineWords.noDeadline(source);
    // "No rush, but by March 1 please" gives one after all, and "no fixed deadline but January 20
    // would be great" names a day to ask about.
    const later = none === null ? [] : found.filter((mention) => mention.start >= none.end && (mention.cued || (mention.day && (none.rush || /^[,;.]?\s*but\b/i.test(source.slice(none.end))))));
    if (none !== null && !later.length) {
      return {words: none.words, date: "", none: true};
    }
    const answers = found.length === 1 && DeadlineWords.onlyAnswers(source, found[0]);
    const said = found.filter((mention) => mention.cued || answers);
    const named = said.filter((mention) => mention.date !== null);
    const days = [...new Set(named.map((mention) => mention.date))];
    if (days.length === 1) {
      const mention = named[0];
      const reading = {words: mention.words, date: mention.date};
      if (mention.weeks) {
        reading.weeks = mention.weeks;
      }
      return reading;
    }
    if (days.length > 1) {
      return {words: named.at(-1).words, date: null, why: "several"};
    }
    const unread = said.find((mention) => !mention.weak) || said[0];
    if (unread) {
      return {words: unread.words, date: null, why: unread.why, ...(unread.weak ? {weak: true} : {})};
    }
    const bare = found.find((mention) => mention.day);
    return bare ? {words: bare.words, date: null, why: bare.why || "bare", weak: true} : null;
  }

  /**
   * List the days one message names, whether or not it says they are the deadline: what the
   * assistant may give as the deadline.
   *
   * :param text: The visitor's message.
   * :param today: Today, as a Date in the visitor's local time.
   * :return: One {words, date} per day named, in the message's order.
   */
  static days(text, today) {
    return DeadlineWords.mentions(DeadlineWords.flat(text), today)
      .filter((mention) => mention.date !== null)
      .map((mention) => ({words: mention.words, date: mention.date}));
  }

  /**
   * Put a text in one form for matching: straight quotation marks, plain hyphens, and one space
   * for any run of spaces and line ends, so a pasted page of blanks costs the patterns nothing.
   *
   * :param text: The text.
   * :return: The text in that form.
   */
  static flat(text) {
    return String(text ?? "").normalize("NFC").replace(/[‘’‚‛`´]/g, "'").replace(/[“”„‟]/g, "\"").replace(/[‐‑‒–—―−]/g, "-").replace(/\s+/g, " ");
  }

  /**
   * Find words that say there is no deadline, or take one back: "no deadline", "without a
   * deadline", "drop the deadline", "no rush".
   *
   * :param source: The flat text.
   * :return: {words, end, rush}: the words, where they end, and whether they only say that there
   *   is no hurry; or null.
   */
  static noDeadline(source) {
    const match = /\b(?:(?:no|without|don't have|do not have|remove|drop|clear|forget|cancel|skip|delete)\s+(?:a|an|any|the|that|my|our|fixed|hard|real)?\s*(?:fixed |hard |real |particular )?(?:deadline|due date|end date)|there(?:'s| is) no (?:rush|hurry)|no (?:rush|hurry)|whenever (?:you|they) can)\b/i.exec(source);
    return match ? {words: match[0].replace(/ +/g, " "), end: match.index + match[0].length, rush: /(?:rush|hurry)$/i.test(match[0])} : null;
  }

  /**
   * Say whether a message is only a day and words that answer a question about it.
   *
   * :param source: The flat text.
   * :param mention: The one mention in it.
   * :return: True when nothing else is said.
   */
  static onlyAnswers(source, mention) {
    const rest = `${source.slice(0, mention.start)} ${source.slice(mention.end)}`.toLowerCase();
    return (rest.match(/[\p{L}\p{N}']+/gu) || []).every((word) => DeadlineWords.ANSWER_WORDS.has(word));
  }

  /**
   * Find every day, or time that is no single day, in a text. Each pattern takes its words
   * out before the next looks, so "Friday, January 29" is one date and not also a Friday.
   *
   * :param source: The flat text.
   * :param today: Today.
   * :return: The mentions in order: {start, end, words, date, why, cued, weak, day, weeks}.
   */
  static mentions(source, today) {
    const words = DeadlineWords;
    const found = [];
    let left = source;
    const take = (pattern, read) => {
      const seek = new RegExp(pattern, "gi");
      for (const match of [...left.matchAll(seek)]) {
        const at = match.index;
        const end = at + match[0].length;
        if (left.slice(at, end) !== match[0]) {
          continue;   // an earlier match of this pattern took part of it
        }
        const result = read(match.groups || {}, match[0]);
        if (result === null) {
          continue;
        }
        found.push(words.mention(source, at, end, result));
        left = `${left.slice(0, at)}${"\u0000".repeat(end - at)}${left.slice(end)}`;
      }
    };
    const day = `(?:(?<weekday>${words.WEEKDAY})(?:,?\\s*\\(\\s*|,?\\s+)(?:the\\s+)?)?`;
    const vague = {date: null, why: "no-day"};

    // Counted from something else than today, or only roughly known: no single day.
    take(`\\b${words.WEEKDAY},?\\s+(?:of\\s+)?(?:the\\s+)?week\\s+after(?:\\s+next)?\\b`, () => ({...vague, day: true}));
    take(`\\b(?:${words.NUMBER}|a few|a couple of|several|some|the)\\s+(?:${words.UNIT}|weekend|evening|night)\\s+(?:before|after|from(?!\\s+(?:now|today)\\b))\\b(?:\\s+[\\w',.-]+){1,5}`, () => ({...vague, cued: true}));
    take(`\\b(?:in|within)\\s+(?:the\\s+next\\s+)?(?:(?:${words.ROUGH}\\s+)${words.NUMBER}|(?:${words.ROUGH}\\s+)?(?:a few|a couple(?: of)?|couple(?: of)?|several|some|${words.NUMBER}\\s*(?:-|to|or)\\s*${words.NUMBER}))[\\s-]+(?:(?:working|business|week|calendar)\\s?)?(?:${words.UNIT}|hours?)`, () => ({...vague, cued: true}));
    // "In two weeks, maybe three".
    take(`\\b(?:in|within)\\s+(?:the\\s+next\\s+)?${words.NUMBER}\\s+${words.UNIT},?\\s+(?:or\\s+)?(?:maybe|perhaps|possibly)\\s+(?:in\\s+)?(?:${words.NUMBER}|a\\s+few|more|less)\\b(?:\\s+${words.UNIT})?`, () => ({...vague, cued: true}));
    take(`\\b(?:in|within)\\s+(?:the\\s+next\\s+)?${words.NUMBER}\\s+(?:(?:working|business|week)\\s?${words.UNIT}|hours?\\b)`, () => ({...vague, cued: true}));
    take(`\\b(?:by|before|around|in|for|until)\\s+(?:around\\s+|about\\s+)?(?:the\\s+)?(?:early|mid|late|the\\s+)?[\\s-]*(?:(?:beginning|start|middle|first\\s+(?:week|half|days)|second\\s+(?:week|half)|third\\s+week|last\\s+week)\\s+of\\s+)?(?:the\\s+)?(?<=(?:early|mid|late|beginning of|start of|middle of|week of|half of|days of|the)[\\s-]+)(?:${words.MONTH}(?:\\s+${words.YEAR})?|(?:next|this|the)\\s+(?:month|year|week|quarter)\\b)`, () => ({...vague, cued: true}));

    // Dates written out.
    take(`${day}\\b(?<year>20\\d\\d)[-/.](?<month>\\d{1,2})[-/.](?<dom>\\d{1,2})\\b`, (part) => words.onDay(part, today));
    take(`${day}\\b(?<name>${words.MONTH})\\s+(?:the\\s+)?(?<dom>${words.DAY})(?:,?\\s+(?<year>${words.YEAR}))?(?<range>\\s*(?:-|to|or)\\s*(?:${words.MONTH}\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\b)?`, (part) => words.onDay(part, today));
    take(`${day}(?:\\b(?:the\\s+)?(?<range>\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|to|or)\\s*))?\\b(?<dom>${words.DAY})\\s+(?:of\\s+)?(?<name>${words.MONTH})(?:,?\\s+(?<year>${words.YEAR}))?`, (part) => words.onDay(part, today));
    take(`${day}\\b(?<first>\\d{1,2})(?<sign>[/.])(?<second>\\d{1,2})\\k<sign>(?<year>(?:20)?\\d\\d)\\b`, (part) => words.onFigures(part, today));
    take(`${day}(?<=\\b${words.CUE}${words.CUE_GAP}(?:${words.WEEKDAY},?\\s+)?)(?<first>\\d{1,2})/(?<second>\\d{1,2})\\b(?![/\\d])`, (part) => words.onFigures(part, today));

    // The end of a month or a year.
    take(`\\bend(?:\\s+of)?\\s+(?:the\\s+)?(?<name>${words.MONTH})(?:'s)?(?:,?\\s+(?<year>${words.YEAR}))?`, (part) => words.endOfMonth(part, today));
    take(`\\b(?<name>${words.MONTH})(?:'s)?\\s+end\\b`, (part) => words.endOfMonth(part, today));
    take("\\bend\\s+of\\s+(?:(?:the|this|next)\\s+)?(?:week|quarter|season|summer|winter|spring|autumn|fall|q[1-4])\\b", () => ({...vague}));
    take("\\b(?:end\\s+of\\s+(?:(?:the|this)\\s+(?:current\\s+)?)?month|month(?:'s)?[\\s-]end)\\b", () => words.day(words.date(today.getFullYear(), today.getMonth() + 1, 0), today, {span: true}));
    take("\\bend\\s+of\\s+next\\s+month\\b", () => words.day(words.date(today.getFullYear(), today.getMonth() + 2, 0), today, {span: true}));
    take("\\b(?:end\\s+of\\s+(?:(?:the|this)\\s+)?year|year(?:'s)?[\\s-]end)\\b", () => words.day(words.date(today.getFullYear(), 11, 31), today, {span: true}));
    take("\\bend\\s+of\\s+next\\s+year\\b", () => words.day(words.date(today.getFullYear() + 1, 11, 31), today, {span: true}));
    take(`\\bend\\s+of\\s+(?<year>${words.YEAR})`, (part) => words.day(words.date(Number(part.year), 11, 31), today, {span: true}));

    // "In a week or two", "in 3 weeks or 4", "in a month and a half".
    take(`\\b(?:(?:in|within)\\s+(?:the\\s+next\\s+)?)?${words.NUMBER}\\s+${words.UNIT}\\s+(?:or\\s+(?:so\\b|(?:\\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\\b(?:\\s+${words.UNIT})?|an?\\s+${words.UNIT})|and\\s+(?:a\\s+half|half|a\\s+bit|some|a\\s+few\\s+days|${words.NUMBER}\\s+${words.UNIT}))`, (part, all) => ({...vague, cued: /^(?:in|within)\b/i.test(all), day: true}));

    // Counted from today.
    const count = `(?<count>${words.NUMBER})[\\s]+(?<unit>${words.UNIT})(?!\\s+(?:of|old|ago|each|per|long|trial|free))`;
    take(`\\b(?:in|within)\\s+(?:the\\s+next\\s+)?${count}(?:\\s+time\\b)?`, (part) => words.counted(part, today, true));
    take(`\\b${count}\\s+from\\s+(?:now|today)\\b`, (part) => words.counted(part, today, true));
    take(`\\b${count}`, (part) => words.counted(part, today, false));

    // Days of the week, tomorrow, and a day of the month with no month.
    take(`\\b(?:today|tonight|end\\s+of\\s+(?:the\\s+)?day(?!,?\\s+(?:on\\s+)?(?:${words.WEEKDAY}|${words.MONTH}|tomorrow|\\d)))\\b`, () => words.day(today, today));
    // "Friday the 8th" is the 8th, when that is a Friday; "the Friday after next" is no one day.
    take(`\\b(?<weekday>${words.WEEKDAY}),?\\s+(?:the\\s+(?<dom>\\d{1,2})(?:st|nd|rd|th)?|(?<dom2>\\d{1,2})(?:st|nd|rd|th))(?![\\w:/%]|[-.,]\\d)(?:\\s+of\\s+(?:the|this|next)\\s+month)?`, (part, all) => words.withWeekday(part.weekday, words.onDayOfMonth({dom: part.dom || part.dom2}, all, today)));
    take(`\\b(?:the\\s+)?${words.WEEKDAY}\\s+(?:after|before|following)\\b(?!\\s+(?:noon|midday|midnight|lunch|work|close|closing|all|then|(?:the\\s+)?end|\\d))(?:\\s+[\\w']+){1,2}`, () => ({...vague, day: true}));
    // "Friday week" is a week after Friday to some and nothing to others; "Monday or Tuesday" is two days.
    take(`\\b${words.WEEKDAY}\\s+week\\b(?!\\s+after)`, () => ({...vague, day: true}));
    take(`\\b${words.WEEKDAY}\\s*(?:or|/|-|to)\\s*(?:on\\s+|next\\s+)?${words.WEEKDAY}`, () => ({...vague}));
    take(`\\b(?:(?<which>this|next|coming|this coming)\\s+)?(?<weekday>${words.WEEKDAY})(?<later>\\s+(?:(?:of\\s+)?next\\s+week|(?:of\\s+)?the\\s+following\\s+week))?`, (part) => words.onWeekday(part, today));
    take("\\btomorrow\\b", () => words.day(words.date(today.getFullYear(), today.getMonth(), today.getDate() + 1), today));
    take("\\b(?:the\\s+)?(?<dom>\\d{1,2})(?:st|nd|rd|th)(?:\\s+of\\s+(?:the|this|next)\\s+month)?(?=\\s*(?:$|[.,;:!?)]|at the latest|please|and\\b|or\\b|is\\b|works\\b|would\\b))", (part, all) => words.onDayOfMonth(part, all, today));

    // Times that name no day.
    take(`(?<=\\b(?:by|before|until|till|in time for)\\s+)${words.OCCASION}`, () => ({...vague, cued: true, lead: "by|before|until|till|in time for"}));
    take("(?<=\\b(?:by|before|until|till|within)\\s+)(?:the\\s+)?(?:(?:next|this|coming)\\s+(?:month|week|weekend|year|quarter)|weekend)\\b", () => ({...vague, cued: true, lead: "by|before|until|till|within"}));
    take(`(?<=\\b(?:by|before|until|till)\\s+)${words.MONTH}(?:\\s+${words.YEAR})?`, () => ({...vague, cued: true, lead: "by|before|until|till"}));
    take(`(?<=\\bin\\s+)${words.MONTH}(?:\\s+${words.YEAR})?`, () => ({...vague, cued: true, weak: true, lead: "in"}));
    take("(?<=\\bin\\s+)(?:the\\s+)?(?:new\\s+year|spring|summer|autumn|fall|winter)\\b", () => ({...vague, cued: true, weak: true, lead: "in"}));
    take("\\b(?:next|this)\\s+(?:month|week|weekend|quarter)\\b", () => ({...vague, day: true}));
    take("\\b(?:asap|a\\.s\\.a\\.p\\.?|as\\s+soon\\s+as\\s+(?:possible|you\\s+can|they\\s+can)|as\\s+quickly\\s+as\\s+possible|right\\s+away|straight\\s+away|immediately|urgent(?:ly)?)", () => ({...vague, cued: true}));
    return found.sort((a, b) => a.start - b.start);
  }

  /**
   * Put one match with the words that make it the deadline: the cue before it and "at the
   * latest" after it. "Before" a day means the day before it is the last one, except before
   * the end of a month or a year, whose last day it is.
   *
   * :param source: The flat text.
   * :param start: Where the match starts.
   * :param end: Where it ends.
   * :param result: What the match reads: {date, why, cued, weak, span, today, lead}.
   * :return: The mention.
   */
  static mention(source, start, end, result) {
    const words = DeadlineWords;
    const before = source.slice(0, start);
    let cue = new RegExp(`(?:^|[^\\w'-])(${words.CUE})${words.CUE_GAP}$`, "i").exec(before);
    // Not a deadline after all: a day named, which the board asks about.
    const idle = cue !== null && (/\b(?:by|before|until|till)$/i.test(cue[1].trim()) && !/^(?:no|not) later/i.test(cue[1]) && words.NOT_DUE.test(before.slice(0, cue.index + cue[0].indexOf(cue[1]))));
    const rest = source.slice(end);
    const counted = /^in\b/i.test(source.slice(start, end)) && (words.HAPPENS.test(before) || words.BACK.test(rest));
    if (result.date && (idle || counted || words.NOT_DUE_AFTER.test(rest))) {
      cue = null;
      result = {...result, cued: false, day: true};
    }
    const rough = new RegExp(`(?:^|[^\\w'-])(${words.CUE})\\s*(?:the\\s+)?${words.ROUGH}\\s+$`, "i").exec(before);
    const after = /^,?\s*(?:at the (?:very )?latest|latest|deadline|max(?:imum)?|at (?:the )?most|tops|turnaround|otherwise)\b/i.exec(source.slice(end));
    // "By January 20 if possible, February 1 otherwise" gives two days, so neither is taken.
    const otherwise = Boolean(result.date) && /\b(?:otherwise|failing that|if not),?\s+(?:by\s+|on\s+)?$/i.test(before);
    const led = result.lead ? new RegExp(`(?:^|[^\\w'-])((?:${result.lead})\\s+)$`, "i").exec(before) : null;
    const lead = cue || rough || led;
    let from = lead ? start - (before.length - (lead.index + lead[0].indexOf(lead[1]))) : start;
    // "Ready by January 31" is quoted from its "by".
    const short = lead ? /^(?!on or )\S.*\s(?=(?:by|before)\b[^a-z]*(?:the\s)?)/i.exec(source.slice(from, start)) : null;
    from += short ? short[0].length : 0;
    // "Friday (8 January)" is quoted with its closing bracket.
    const open = source.slice(start, end).includes("(") && source[end] === ")" ? 1 : 0;
    const to = after ? end + after[0].length : end + open;
    const mention = {
      start: from,
      end: to,
      words: source.slice(from, to).replace(/ +/g, " ").replace(/^ | ?\.?$/g, ""),
      date: result.date,
      cued: Boolean(result.cued || cue || rough || after || otherwise),
      day: Boolean(result.day),
    };
    if (result.why) {
      mention.why = result.why;
    }
    if (result.weak) {
      mention.weak = true;
    }
    if (result.weeks && !after) {
      mention.weeks = result.weeks;
    }
    if (rough && !cue && mention.date !== null) {
      return {...mention, date: null, why: "no-day"};
    }
    if (cue && /^before$/i.test(cue[1].trim().split(/\s+/).at(-1)) && !/^on or before$/i.test(cue[1]) && mention.date !== null && !result.span) {
      const day = words.parse(mention.date);
      const last = words.day(words.date(day.getFullYear(), day.getMonth(), day.getDate() - 1), result.today);
      return {...mention, date: last.date, ...(last.why ? {why: last.why} : {})};
    }
    return mention;
  }

  /**
   * Make a date in local time, with a two-digit year's trap avoided and months that carry over.
   */
  static date(year, month, day) {
    return new Date(year, month, day);
  }

  /**
   * Write a date as YYYY-MM-DD, in local time.
   */
  static iso(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  /**
   * Read YYYY-MM-DD as a local date.
   */
  static parse(text) {
    const [year, month, day] = text.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  /**
   * Whole days from one date to another, whatever the clocks do between them.
   */
  static between(from, to) {
    return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
  }

  /**
   * What a match that names one day reads: the day, or "passed" when it is before today.
   *
   * :param date: The day.
   * :param today: Today.
   * :param more: More for the mention, such as {span: true} for the last day of a month.
   * :return: {date, day, today, ...more}, with why "passed" and no date for a day gone by.
   */
  static day(date, today, more = {}) {
    const passed = DeadlineWords.between(today, date) < 0;
    return {date: passed ? null : DeadlineWords.iso(date), day: true, today: today, ...(passed ? {why: "passed"} : {}), ...more};
  }

  /**
   * Find the day a month and a day of the month mean without a year: the next time it comes,
   * today included; unless it went by in the last JUST_PASSED days, which is asked about.
   *
   * :param make: A function from a year to the date in it, or to null when it has none.
   * :param today: Today.
   * :param more: More for the mention.
   * :return: What day() gives.
   */
  static nextTime(make, today, more = {}) {
    const words = DeadlineWords;
    const last = make(today.getFullYear() - 1);
    const now = make(today.getFullYear());
    if (now !== null && words.between(today, now) >= 0) {
      const gone = last === null ? null : words.between(last, today);
      return gone !== null && gone <= words.JUST_PASSED ? words.day(last, today, more) : words.day(now, today, more);
    }
    if (now !== null && words.between(now, today) <= words.JUST_PASSED) {
      return words.day(now, today, more);
    }
    const next = make(today.getFullYear() + 1);
    return next === null ? {date: null, why: "no-day", day: true} : words.day(next, today, more);
  }

  /**
   * Make a date that exists: null for February 30.
   *
   * :param year: The year.
   * :param month: The month, from 0.
   * :param day: The day of the month.
   * :return: The date or null.
   */
  static real(year, month, day) {
    const date = new Date(year, month, day);
    return month >= 0 && month < 12 && day >= 1 && date.getMonth() === month && date.getDate() === day ? date : null;
  }

  /**
   * Read a date with a month's name or an ISO date: {weekday, year, month, name, dom, range}.
   */
  static onDay(part, today) {
    const words = DeadlineWords;
    if (part.range) {
      return {date: null, why: "no-day", day: true};
    }
    const month = part.name ? words.MONTHS.indexOf(part.name.slice(0, 3).toLowerCase()) : Number(part.month) - 1;
    const dom = Number.parseInt(part.dom, 10);
    return words.withWeekday(part.weekday, part.year
      ? words.exact(Number(part.year), month, dom, today)
      : words.nextTime((year) => words.real(year, month, dom), today));
  }

  /**
   * A day with its year: that day, "passed" when it is before today, and no day when it does
   * not exist.
   */
  static exact(year, month, dom, today) {
    const date = DeadlineWords.real(year, month, dom);
    return date === null ? {date: null, why: "no-day", day: true} : DeadlineWords.day(date, today);
  }

  /**
   * Check a weekday written beside a date: when the two disagree, one of them is a slip, and
   * which one is the visitor's to say.
   */
  static withWeekday(name, result) {
    if (!name || result.date === null) {
      return result;
    }
    const day = DeadlineWords.WEEKDAYS.indexOf(name.slice(0, 3).toLowerCase());
    return DeadlineWords.parse(result.date).getDay() === day ? result : {...result, date: null, why: "weekday"};
  }

  /**
   * Read a date in figures: {weekday, first, second, year}. Day first or month first differs
   * by country, so it is a date only when one of the two cannot be a month, or both are the
   * same.
   */
  static onFigures(part, today) {
    const words = DeadlineWords;
    const first = Number(part.first);
    const second = Number(part.second);
    const months = [first, second].filter((value) => value >= 1 && value <= 12).length;
    if (!first || !second || first > 31 || second > 31 || months === 0) {
      return null;
    }
    if (months === 2 && first !== second) {
      return {date: null, why: "two-ways", day: true};
    }
    const month = (first <= 12 ? first : second) - 1;
    const dom = first <= 12 ? second : first;
    if (!part.year) {
      return words.withWeekday(part.weekday, words.nextTime((year) => words.real(year, month, dom), today));
    }
    const year = Number(part.year) + (part.year.length === 2 ? 2000 : 0);
    return words.withWeekday(part.weekday, words.exact(year, month, dom, today));
  }

  /**
   * Read the end of a named month: its last day, leap years included.
   */
  static endOfMonth(part, today) {
    const words = DeadlineWords;
    const month = words.MONTHS.indexOf(part.name.slice(0, 3).toLowerCase());
    return part.year
      ? words.day(words.date(Number(part.year), month + 1, 0), today, {span: true})
      : words.nextTime((year) => words.date(year, month + 1, 0), today, {span: true});
  }

  /**
   * Read a count of days, weeks or months from today: {count, unit}. Months keep the day of
   * the month, or take the month's last day when it has fewer. Without "in", "within" or
   * "from now" it is only the deadline after a cue ("deadline: two weeks").
   */
  static counted(part, today, cued) {
    const words = DeadlineWords;
    const count = /^\d/.test(part.count) ? Number(part.count) : words.NUMBERS[part.count.toLowerCase()];
    const unit = part.unit.toLowerCase();
    if (!count) {
      return null;
    }
    if (unit.startsWith("month")) {
      const last = words.date(today.getFullYear(), today.getMonth() + count + 1, 0).getDate();
      return {...words.day(words.date(today.getFullYear(), today.getMonth() + count, Math.min(today.getDate(), last)), today), day: cued, cued: cued};
    }
    const each = unit.startsWith("week") ? 7 : (unit.startsWith("fortnight") ? 14 : 1);
    const date = words.date(today.getFullYear(), today.getMonth(), today.getDate() + count * each);
    return {...words.day(date, today), day: cued, cued: cued, ...(cued && each === 7 ? {weeks: count} : {})};
  }

  /**
   * Read a day of the week: {which, weekday, later}. Friday is the first Friday after today;
   * "next Friday" is the Friday of next week, weeks running Monday to Sunday. The day it is
   * today is not guessed: it may be today or a week on.
   */
  static onWeekday(part, today) {
    const words = DeadlineWords;
    const day = words.WEEKDAYS.indexOf(part.weekday.slice(0, 3).toLowerCase());
    const short = part.weekday.replace(".", "").length <= 3 || /^(?:tues|thur|thurs)$/i.test(part.weekday.replace(".", ""));
    if (short && !part.which && !part.later && part.weekday[0] !== part.weekday[0].toUpperCase()) {
      return null;   // "sat", "sun" and "wed" are words too
    }
    if (part.later && /following/i.test(part.later)) {
      return {date: null, why: "no-day", day: true};
    }
    const week = (date) => (date + 6) % 7;   // Monday is 0
    const ahead = (day - today.getDay() + 7) % 7;
    const next = /^next$/i.test(part.which || "") || Boolean(part.later);
    if (!next && ahead === 0) {
      return {date: null, why: "no-day", day: true};
    }
    const add = next ? 7 - week(today.getDay()) + week(day) : ahead;
    const found = words.day(words.date(today.getFullYear(), today.getMonth(), today.getDate() + add), today);
    return {...found, day: Boolean(part.which || part.later)};   // "our Friday market" asks nothing
  }

  /**
   * Read a day of the month with no month, such as "the 31st": the next time that day comes,
   * today included, in this month or the next; a month that has no such day is not guessed.
   */
  static onDayOfMonth(part, all, today) {
    const words = DeadlineWords;
    const dom = Number(part.dom);
    const next = /next month/i.test(all);
    const here = words.real(today.getFullYear(), today.getMonth(), dom);
    if (/this month/i.test(all) && here !== null) {
      return words.day(here, today);
    }
    if (!next && here !== null && words.between(today, here) >= 0) {
      return words.day(here, today);
    }
    const month = words.date(today.getFullYear(), today.getMonth() + 1, 1);
    const there = words.real(month.getFullYear(), month.getMonth(), dom);
    return there === null || (!next && here === null) ? {date: null, why: "no-day", day: true} : words.day(there, today);
  }
}
