// Reads a member agent's answer under docs/08-member-reply-protocol.md, section 3: the
// three lines (TAKES, DECLINES, CONDITIONS), each item on the first two read as a kind
// word, a kind's name, the member's own name for a package asked about (from their site's
// profile) or the board's label of a package asked about, with sizes and "package" left
// out (kindOf(); the real-model trial T6 found agents write all of these); a kind that was
// not asked about is set aside, never read as an answer about it (offered), the CONDITIONS
// line to its end, the owner's rule the agent quoted, and every amount of money, number
// of hours and date in the text, which must be ones the member's own site gave. No agent
// negotiates: an answer that offers a price concession ("10% off", "for free", "I'll
// waive the rush fee") or a percentage its site does not quote is "Rejected" too. The
// desk never guesses: an answer it cannot read is "Unclear", and one that states a figure
// or a concession the member's site did not give is "Rejected". Both are left out of the
// team options.
// Pure: no DOM and no network. This file has no page code, so tests can load it.
import { AnswerNumbers } from "./answer-numbers.js";
import { Figures } from "./figures.js";
import { Packages } from "./packages.js";

/**
 * Parses an answer and checks it against the member's own site.
 */
export class MemberAnswer {
  /**
   * One of the three lines, read by its prefix in any case. Markdown bold or code marks
   * around the prefix are ignored, since small models add them.
   */
  static LINE = /^(takes|declines|conditions)[\s*_`]*:[\s*_`]*(.*?)[\s*_`]*$/i;

  /**
   * The longest condition the board shows. The protocol asks for one sentence, but the
   * desk reads the whole CONDITIONS line however long it is (T6: a small model wrote
   * four), checks every figure in it, and only cuts what it shows, with "…".
   */
  static MAX_CONDITION = 600;

  /**
   * The longest piece of the agent's own words the board keeps, for its card and state.
   */
  static MAX_TEXT = 600;

  /**
   * Each prefix as the protocol writes it, by key.
   */
  static PREFIXES = {
    takes: "TAKES:",
    declines: "DECLINES:",
    conditions: "CONDITIONS:",
  };

  /**
   * Month names as the agent may write them, to their numbers.
   */
  static MONTHS = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12};

  /**
   * Currency signs and words, to the currencies they can stand for. "$" and "dollars" can
   * be any dollar.
   */
  static CURRENCIES = {
    "$": ["USD", "CAD", "AUD", "NZD", "SGD", "HKD"],
    "us$": ["USD"],
    "€": ["EUR"],
    "£": ["GBP"],
    "¥": ["JPY", "CNY"],
    "₩": ["KRW"],
    "usd": ["USD"],
    "eur": ["EUR"],
    "gbp": ["GBP"],
    "jpy": ["JPY"],
    "krw": ["KRW"],
    "cad": ["CAD"],
    "aud": ["AUD"],
    "dollar": ["USD", "CAD", "AUD", "NZD", "SGD", "HKD"],
    "dollars": ["USD", "CAD", "AUD", "NZD", "SGD", "HKD"],
    "euro": ["EUR"],
    "euros": ["EUR"],
  };

  /**
   * Amounts of money: a sign or code before the number, or a code or word after it. A "k"
   * after the number means thousands.
   */
  static MONEY_PATTERNS = [
    /(us\$|\$|€|£|¥|₩)\s?(\d[\d,]*(?:\.\d+)?)(\s?k\b)?/g,
    /\b(usd|eur|gbp|jpy|krw|cad|aud)\s?(\d[\d,]*(?:\.\d+)?)(\s?k\b)?/g,
    /(\d[\d,]*(?:\.\d+)?)(\s?k)?\s?(usd|eur|gbp|jpy|krw|cad|aud|dollars?|euros?)\b/g,
  ];

  /**
   * A number of hours, such as "20 hours", "20 hrs", "20h" or "20-hour".
   */
  static HOURS_PATTERN = /(\d+(?:\.\d+)?)\s?-?\s?(?:hours?|hrs?|h)\b/g;

  /**
   * What may follow a number read from a label without making it something else: a time
   * ("9am", "9:30"), a range ("9-5"), a share ("50%"), a fraction ("1/2") or an ordinal.
   */
  static NOT_A_COUNT = String.raw`(?!\d|\.\d|\s?(?:am\b|pm\b|a\.m|p\.m|:|%|-\s?\d|–|—|\/|st\b|nd\b|rd\b|th\b))`;

  /**
   * Hours given under a label instead of a unit: "Hours: 28", "Hours = 28" and, at the
   * start of a clause or table cell, "Hours 28". A table row reads this way after
   * plainText() ("Package: Design, Hours: 28, Price: $1,400.") so a wrong figure in a table
   * is checked like one in a sentence. Dates are taken first, so "Hours:
   * Dec 28" is a date, and a time or range of opening hours is no count.
   */
  static LABELLED_HOURS = new RegExp(String.raw`(?:(?<![\w'-])hours?\s?[:=]\s?|(?<=^|[.!?;,(]\s?)hours?\s)(\d+(?:\.\d+)?)` + MemberAnswer.NOT_A_COUNT, "g");

  /**
   * A price given under a label without a currency: "Price: 1400", "Cost: 1,400". A number
   * with a unit after it ("Rate: 3 packages") is no price.
   */
  static LABELLED_PRICE = new RegExp(String.raw`(?<![\w'-])(?:prices?|costs?|fees?|rates?|quotes?|amounts?)\s?[:=]\s?(\d[\d,]*(?:\.\d+)?)(\s?k\b)?` + MemberAnswer.NOT_A_COUNT + String.raw`(?!\s?[a-z])`, "g");

  /**
   * The currencies a price without a sign may be in: any the member's site could quote.
   */
  static ANY_CURRENCY = ["USD", "EUR", "GBP", "JPY", "KRW", "CAD", "AUD", "NZD", "SGD", "HKD", "CNY"];

  /**
   * Dates: ISO, month first ("Dec 16", "December 16th, 2026") and day first ("16 Dec").
   * Dates with slashes are not read here: "1/2 upfront" or "24/7" would read as dates.
   * answer-numbers.js reads them with the words around them. A month is its whole name or
   * its usual short form, so "maybe 4 days" is not May 4.
   */
  static ISO_PATTERN = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  static MONTH_FIRST = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|tember|ember|ober)?\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?/g;
  static DAY_FIRST = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|tember|ember|ober)?\b\.?(?:,?\s+(\d{4})\b)?/g;

  /**
   * Ways to offer a price concession, read in this order on normalized text (lower case,
   * straight apostrophes). Each has a kind ("discount", "free" or "waive") and, when the
   * words give one, a percentage: the group that holds it, or a fixed value. "free" alone
   * is read by FREE, with its other senses ("I'm free on Dec 9") left out.
   */
  static OFFER_PATTERNS = [
    {kind: "discount", pattern: /(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)\s*(?:off|discount(?:ed)?|reduction|less|lower|cheaper|cut)\b/g, group: 1},
    {kind: "discount", pattern: /\b(?:discount|reduction|price cut|cut)\s+of\s+(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/g, group: 1},
    {kind: "discount", pattern: /\b(?:percent|per cent)\s+(?:off|discount(?:ed)?|reduction)\b/g},
    {kind: "discount", pattern: /\bhalf[\s-](?:price|off)\b|\bhalf (?:of )?(?:the|my|your|its|this) (?:price|rate|fee|quote|total|cost)\b/g, value: 50},
    {kind: "discount", pattern: /(?:us\$|\$|€|£|¥|₩)\s?\d[\d,]*(?:\.\d+)?(?:\s?k\b)?\s*(?:off|discount|less|cheaper|lower)\b/g},
    {kind: "discount", pattern: /\b\d[\d,]*(?:\.\d+)?(?:\s?k)?\s?(?:usd|eur|gbp|jpy|krw|cad|aud|dollars?|euros?)\s+(?:off|discount|less|cheaper|lower)\b/g},
    {kind: "discount", pattern: /\bdiscount(?:s|ed|ing)?\b/g},
    {kind: "discount", pattern: /\b(?:reduced|lower(?:ed)?|cheaper|special|better|friendly|mates?|friends?) (?:price|rate|fee|quote|total)s?\b/g},
    {kind: "discount", pattern: /\b(?:reduc(?:e|es|ed|ing)|lower(?:s|ed|ing)?|cut(?:s|ting)?|drop(?:s|ped|ping)?|trim(?:s|med|ming)?|shav(?:e|es|ed|ing)|bring(?:s|ing)? down|knock(?:s|ed|ing)? down) (?:the |my |our |its |this |that |your )?(?:price|rate|fee|quote|total|bill|invoice|cost)s?\b/g},
    {kind: "discount", pattern: /\bknock(?:s|ed|ing)? (?:\S+ ){0,3}?off\b/g},
    {kind: "discount", pattern: /\boff (?:the|my|your|its|this|that|our) (?:price|total|quote|rate|bill|invoice|fee|cost)\b/g},
    {kind: "discount", pattern: /\bprice (?:cut|reduction|break|drop)s?\b/g},
    {kind: "free", pattern: /\bfor free\b|\bfree of (?:charge|cost)\b|\bat no (?:extra |additional |added )?(?:charge|cost|fee)\b|\bno[ -](?:extra |additional |added )?(?:charge|cost|fee)s?\b|\bwithout (?:any )?(?:extra |additional )?(?:charge|cost|fee)s?\b|\bcomplimentary\b|\bon the house\b|\bgratis\b|\bthrow(?:s|n|ing)? in\b/g},
    {kind: "waive", pattern: /\bwaiv(?:e|es|ed|ing|er)\b/g},
    // Offers without a number (2026-12-22). A date may be open to talk, a price may not.
    {kind: "discount", pattern: /(?<!non-)\bnegotiable\b|\bopen to (?:negotiat\w+|haggling|(?:an? )?(?:lower |other |better |different |counter-?)?offers?)\b|\b(?:can|could|happy to|willing to|glad to|might|we'll|i'll) negotiate\b|\broom (?:to (?:move|negotiate|budge|give)|for (?:negotiation|manoeuvre|maneuver))\b/g, unless: "SCHEDULE"},
    {kind: "discount", pattern: /\b(?:price|pricing|rate|fee|cost|quote)s? (?:is|are|can be|could be|may be|might be) (?:\w+ )?(?:flexible|adjustable|up for discussion|open to discussion|open|not fixed|not final|not set in stone)\b|\bflexible (?:on|about|with) (?:the |my |our |your |its )?(?:price|pricing|rate|fee|cost|budget|quote|number)s?\b/g},
    {kind: "discount", pattern: /(?:\b(?:can|could|will|would|might|able to|happy to|willing to|glad to|try to)|'ll|'d) (?:\w+ )?match (?:(?:your|their|the|any|a|an|that|this|another|his|her) (?:\S+ ){0,2}?)?(?:budgets?|prices?|quotes?|offers?|rates?|numbers?|figures?)\b/g},
    {kind: "discount", pattern: /(?:\b(?:can|could|will|would|might|able to|happy to|willing to|glad to|try to)|'ll|'d) (?:\w+ )?(?:match|meet|beat) (?:it|that|this|them)\b/g, when: "PRICE_TALK"},
    {kind: "discount", pattern: /(?:\b(?:can|could|will|would|might|able to|happy to|willing to|glad to|try to)|'ll|'d) (?:\w+ )?(?:beat|undercut) (?:(?:your|their|the|any|a|that|this|another|his|her) (?:\S+ ){0,2}?)?(?:budgets?|prices?|quotes?|offers?|rates?)\b/g},
    {kind: "discount", pattern: /\b(?:work|fit|fit it|stay|keep it|make it (?:work|fit)|get it|bring it|squeeze it|do it) (?:with|within|to|into|under|inside|for|down to) (?:your|the|that|a|any|whatever) (?:\w+ ){0,2}?budget\b/g},
    {kind: "discount", pattern: /\b(?:go|come|going|coming) (?:down|lower)\b/g, when: "PRICE_TALK"},
    {kind: "discount", pattern: /\bbetter (?:deal|offer)\b|\b(?:sweeten|cut you|do you|give you|offer you|make you) (?:the|a|an) (?:\w+ )?(?:deal|offer)\b|\bspecial (?:deal|offer)\b/g},
    {kind: "discount", pattern: /(?:\b(?:can|could|will|happy to|willing to|open to|glad to|might)|'ll) (?:\w+ )?(?:talk about|discuss|discussing|adjust|reconsider|revisit|rethink|tweak|work on|improve|round down) (?:the|my|our|this|that) (?:price|rate|fee|cost|quote)\b/g},
    {kind: "discount", pattern: /\b(?:for less|(?:a (?:bit|little|touch)|slightly|somewhat) (?:less|cheaper|lower)|(?:do|make|get|have) it (?:for )?(?:cheaper|less)|cheaper (?:for you|if)|less than (?:the |my |our )?(?:quoted?|usual|normal|listed)|below (?:the |my |our )?(?:quote|usual|normal|listed))\b/g, unless: "NOT_MONEY"},
    {kind: "free", pattern: /(?:\b(?:is|are|be|comes?|goes)|'s|'re) (?:all |completely |entirely |fully |just )?on (?:me|us)\b|\b(?:on|at) (?:my|our) (?:own )?(?:tab|expense|dime|cost)\b|\bmy treat\b/g},
    {kind: "free", pattern: /\b(?:a|an|my|our|as an?) (?:\w+ )?(?:gift|bonus|freebie)\b(?! (?:card|shop|guide|page|box|voucher|certificate|basket|set|wrap|store|list|idea|tag))/g},
    {kind: "free", pattern: /\bbonus (?:round|revision|hour|logo|page|draft|concept|package|day)s?\b|\bas a (?:favou?r|courtesy|thank[ -]you)\b|\bpro bono\b|\bfor nothing\b/g},
    {kind: "free", pattern: /(?:\b(?:will|do|does|would|is|are|am|be) not|\bnot going to|\bnever|\b(?:wo|do|does|would|is|are)n't)(?: be)? (?:\w+ )?(?:charg(?:e|ed|ing)|bill(?:ed|ing)?|invoic(?:e|ed|ing))\b(?: you)?|\bwithout (?:charging|billing)\b|\bno (?:bill|invoice)\b/g, unless: "RUSH_TALK"},
    {kind: "free", pattern: /\bcosts? (?:you )?nothing\b|(?:\b(?:will|do|does|would) not|\b(?:wo|do|does|would)n't) cost (?:you )?(?:anything|extra|more|a (?:thing|cent|penny))\b|\bzero (?:cost|charge|fee)\b|\b(?:pay|paying|owe) (?:me |us )?nothing\b|(?:\b(?:do|will) not|\b(?:do|wo)n't) (?:have|need) to pay (?:anything |extra |more )?(?:for|extra|more)\b/g, unless: "RUSH_TALK"},
    {kind: "waive", pattern: /(?:\b(?:i can|i could|i will|i would|we can|we will|happy to|glad to|willing to|let me)|\bi'll|\bwe'll|\bi'd) (?:\w+ )?(?:skip|drop|forget|ignore|absorb|cover|lift|remove|swallow|eat|leave off|leave out|take off) (?:the|my|our|that|this|any|your) (?:\S+ ){0,2}?(?:rush|surcharges?|deposit|up ?front payment|up-front payment|fees?|costs?|charges?|minimum)\b/g},
  ];

  /**
   * What an offer pattern without a number is not about, or must be about: unless is tested
   * on the clause it stands in, when on its sentence.
   *
   * SCHEDULE: "if the deadline is negotiable". NOT_MONEY: "a little less time". RUSH_TALK:
   * "I won't charge a rush surcharge", which is what the site says when none applies.
   * PRICE_TALK: "if your budget is smaller, I can match it".
   */
  static OFFER_CONTEXT = {
    SCHEDULE: /\b(?:deadlines?|dates?|days?|schedule|start|starts|timing|timeline|scope)\b/,
    NOT_MONEY: /\b(?:hours?|days?|weeks?|time|work|than \d)\b/,
    RUSH_TALK: /\b(?:rush|surcharges?|premium|until|unless|before|tax|vat)\b/,
    PRICE_TALK: /\b(?:budgets?|prices?|pric(?:ey|ing)|costs?|quotes?|offers?|rates?|fees?|cheaper|expensive|money|afford)\b|[$€£]\s?\d/,
  };

  /**
   * "free" on its own. It is a concession ("the logo is free", "a free round") unless the
   * words around it give one of its other senses: a compound ("error-free"), "feel free",
   * the member being free ("I'm free next week"), or free time ("free on Dec 9", "free
   * slots", "free to start").
   */
  static FREE = /\bfree\b/g;
  static FREE_BEFORE = /(?:[a-z0-9]-|\bfeel |\b(?:i'm|i am|i'll be|i will be|i'd be|i would be|i'm also|i am also) (?:also |completely |fully |totally )?)$/;
  static FREE_AFTER = /^(?:-|\s+(?:to|on|from|until|till|after|before|next|this|that|starting|again|in|at|during|time|slots?|days?|weeks?|weekends?|mornings?|afternoons?|evenings?|capacity|calendar)\b|\s+of (?!charge\b|cost\b))/;

  /**
   * A percentage: "20%", "20 %", "20 percent", "12.5 per cent".
   */
  static PERCENT = /(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/g;

  /**
   * Words that make a percentage a payment share ("50% upfront", "a 50% deposit",
   * "the other 50% on delivery"), not a price. A strong word settles it; a weak one only
   * when the percentage is not "of the price".
   */
  static PAYMENT_STRONG = /\b(?:up ?front|up-front|in advance|advance|deposits?|retainer|on signing|at signing|before (?:i|we|work|the work|starting|start)\b)/;
  static PAYMENT_WEAK = /\b(?:pa(?:y|ys|id|ying|yment|yments|yable)|due|now|later|on (?:delivery|completion|approval|launch|handover)|at (?:the )?(?:start|end|delivery|completion|launch|handover)|balance|remaining|rest|other|instal?lments?|milestones?|when|once|after)\b/;

  /**
   * A percentage "of" one of these is a share of the price.
   */
  static PRICE_NOUNS = /^\s*of (?:the |my |your |its |this |that |our )?(?:quoted |public |usual |normal |full )?(?:quotes?|prices?|rates?|fees?|costs?|totals?|amounts?|budgets?|bills?|invoices?|charges?)\b/;

  /**
   * Words beside a percentage that make it a price ("I'd charge 90%", "you save 10%").
   */
  static PRICE_WORDS = /\b(?:prices?|rates?|fees?|costs?|quotes?|totals?|charges?|charging|bills?|invoices?|sav(?:e|es|ing|ings)|less|cheaper|lower)\b/;

  /**
   * Words that make a percentage the rush surcharge, so a wrong one is a wrong figure
   * rather than a discount.
   */
  static RUSH_WORDS = /\b(?:rush|surcharge|premium|extra|more)\b|\+\s*$/;

  /**
   * Words that turn a concession around ("no discount", "I can't do it for free"), within
   * the same clause and the five words before it.
   */
  static NEGATION = /\b(?:no|not|never|without|cannot|unable|nor)\b|n't\b/;

  /**
   * Phrases that hold a negation word but do not negate what follows.
   */
  static NOT_NEGATION = /\b(?:no (?:problem|worries)|not a problem|not only|(?:don't|do not|wouldn't|would not) mind)\b/g;

  /**
   * Where a clause ends, for NEGATION and for the words around a percentage.
   */
  static CLAUSE_END = /[.!?;:,()[\]—–\n]|\bbut\b|\bhowever\b/;

  /**
   * Where a sentence ends, for the context of a figure from a working rule: a full stop
   * that is not part of a number, "!", "?", ";" or a line break.
   */
  static SENTENCE_END = /[!?;\n]|\.(?!\d)/;

  /**
   * How many words on each side of a figure, within its sentence, are its context when
   * the figure is one of the member's working rules' (ruleContext()).
   */
  static RULE_WINDOW = 8;

  /**
   * How many of a rule's own words that context must hold, besides the figure.
   */
  static RULE_WORDS_NEEDED = 2;

  /**
   * How near a figure, in words and within its clause, a bound word must be to stand for
   * the rule's own bound.
   */
  static BOUND_NEAR = 3;

  /**
   * A lower bound joined to its hours with hyphens: "a 20-hour-or-more project". Hyphens only:
   * in "20 hours and up to two rounds" the words after the figure say something else.
   */
  static BOUND_JOINED = /^-(?:or|and)-(?:more|longer|over|above|up)\b(?!-)/;

  /**
   * A figure called a rule: "his 20-hour rule", "the 20-hour threshold". Not the next line's
   * label ("Hours: 20-hour build", then "Rule: ...").
   */
  static BOUND_NAMED = /^[ -](?:rule|threshold)\b(?!\s*:)/;

  /**
   * Words that carry no meaning of a rule's own: pronouns, articles, and the like.
   */
  static STOP_WORDS = new Set([
    "a", "an", "the", "i", "i'm", "i'll", "i've", "i'd", "me", "my", "mine", "we", "our", "us", "you", "your",
    "he", "she", "his", "her", "him", "they", "their", "them", "it", "its", "this", "that", "these", "those",
    "is", "are", "am", "be", "been", "being", "was", "were", "do", "does", "did", "don't", "doesn't", "has",
    "have", "had", "will", "would", "can", "could", "should", "shall", "may", "might", "must", "of", "or",
    "and", "nor", "to", "for", "in", "on", "at", "by", "with", "from", "as", "per", "if", "so", "than",
    "then", "there", "here", "all", "any", "each", "every", "also", "just", "only", "what", "which", "who",
    "whom", "when", "where", "how", "not", "no", "yes", "one", "s",
  ]);

  /**
   * The words a figure's unit is written in: they belong to the figure, not to the rule.
   */
  static UNIT_WORDS = new Set([
    "hour", "hours", "hr", "hrs", "h", "percent", "cent", "dollar", "dollars", "usd", "eur", "euro", "euros",
    "gbp", "pound", "pounds", "jpy", "yen", "krw", "won", "cad", "aud", "chf", "k",
  ]);

  /**
   * Words for a bound, one set for "this much or more" and one for "this much or less". A
   * rule that holds one ("I take projects of 20 hours or more", "A rush job costs $100
   * more") is restated by any word of the same set beside its figure ("a 20-hour minimum",
   * "a rush adds $100"). One such word counts as two of the rule's own words: it stands
   * for the rule's bound, which is usually two words ("or more", "at least").
   */
  static BOUNDS = [
    new Set(["more", "least", "minimum", "min", "above", "over", "extra", "add", "adds", "added", "plus", "additional"]),
    new Set(["less", "most", "maximum", "max", "under", "below", "fewer", "within", "cap", "capped"]),
  ];

  /**
   * Build an "Unclear answer" result.
   *
   * :param problem: What the desk could not read.
   * :return: {ok: false, problem}.
   */
  static unclear(problem) {
    return {
      ok: false,
      problem: problem,
    };
  }

  /**
   * Take a line's list marker and leading Markdown marks off, so the prefix can be read.
   *
   * :param line: One line of the answer.
   * :return: The cleaned line.
   */
  static clean(line) {
    return line.trim().replace(/^(?:[-•]\s+|\d+[.)]\s+)/, "").replace(/^[*_`]+/, "");
  }

  /**
   * Read the three lines of an answer. Every kind asked about must be in exactly one of
   * TAKES and DECLINES, and each line must be there once. Each item on those lines is read
   * by kinds() and kindOf(): a kind word, a kind's name, the member's own name for a
   * package or the board's label of one, with sizes and "package" left out. A kind that
   * was not asked about is ignored (docs/08-member-reply-protocol.md, section 3): the
   * kinds asked about are read as if it were not there, and one on the TAKES line is kept
   * as offered, which the board shows but never puts in a team.
   * The condition is the whole CONDITIONS line, to its end, whatever its length; the
   * board shows at most MAX_CONDITION characters of it.
   *
   * :param text: The agent's answer.
   * :param asked: The kinds the member was asked about, in board order.
   * :param labels: Optional: the label on the board of each package, {kind: label}, so an
   *   item that gives a label ("Landing page build", or "frontend (Landing page build)")
   *   is read as its package's kind. The labels of packages not asked about only read an
   *   item that nothing else reads.
   * :param names: Optional: the member's own name for each of their packages, {kind:
   *   name}, from their site's profile, so "web design" is read as design for a member
   *   whose design package is called "Web design". The names of kinds not asked about only
   *   read an item that nothing else reads.
   * :return: {ok: true, takes, declines, condition, note}, where condition is null for
   *   "none" and note is the agent's other lines, with offered, the kinds not asked about
   *   on the TAKES line and not on DECLINES, when there are any; or {ok: false, problem}
   *   for an unclear answer.
   */
  static parse(text, asked, labels = {}, names = {}) {
    const raw = typeof text === "string" ? text : "";
    const found = {
      takes: [],
      declines: [],
      conditions: [],
    };
    const rest = [];
    for (const line of raw.split(/\r?\n/)) {
      const match = MemberAnswer.LINE.exec(MemberAnswer.clean(line));
      if (match) {
        found[match[1].toLowerCase()].push(match[2].trim());
      } else if (line.trim()) {
        rest.push(line.trim());
      }
    }
    for (const key of Object.keys(found)) {
      if (found[key].length === 0) {
        return MemberAnswer.unclear(`The answer has no ${MemberAnswer.PREFIXES[key]} line.`);
      }
      if (found[key].length > 1) {
        return MemberAnswer.unclear(`The answer has more than one ${MemberAnswer.PREFIXES[key]} line.`);
      }
    }
    const takes = MemberAnswer.kinds(found.takes[0], asked, MemberAnswer.PREFIXES.takes, labels, names);
    if (!takes.ok) {
      return takes;
    }
    const declines = MemberAnswer.kinds(found.declines[0], asked, MemberAnswer.PREFIXES.declines, labels, names);
    if (!declines.ok) {
      return declines;
    }
    for (const kind of asked) {
      const taken = takes.kinds.includes(kind);
      const declined = declines.kinds.includes(kind);
      if (taken && declined) {
        return MemberAnswer.unclear(`${kind} is in both TAKES and DECLINES.`);
      }
      if (!taken && !declined) {
        return MemberAnswer.unclear(`${kind} is in neither TAKES nor DECLINES.`);
      }
    }
    const condition = found.conditions[0];
    if (!condition) {
      return MemberAnswer.unclear("The CONDITIONS line is empty.");
    }
    // The CONDITIONS line, less its sentences that only restate the quote (a real answer's
    // "Condition: Standard English to Japanese translation is 16 hours at $45/hour, $720
    // total, …" was shown and counted as a condition). Those sentences are kept as aside.
    const split = MemberAnswer.conditionParts(MemberAnswer.plainLine(condition));
    const parsed = {
      ok: true,
      takes: asked.filter((kind) => takes.kinds.includes(kind)),
      declines: asked.filter((kind) => declines.kinds.includes(kind)),
      condition: split.condition === null ? null : MemberAnswer.shown(split.condition),
      note: MemberAnswer.plainText(rest).slice(0, MemberAnswer.MAX_TEXT),
    };
    if (split.aside) {
      parsed.aside = split.aside.slice(0, MemberAnswer.MAX_TEXT);
    }
    const offered = takes.unasked.filter((kind) => !declines.unasked.includes(kind));
    if (offered.length) {
      parsed.offered = offered;
    }
    return parsed;
  }

  /**
   * Words that make a sentence on the CONDITIONS line a condition: something the client
   * must do or accept (pay upfront, wait for the design, move the deadline), a rule of the
   * owner's quoted ("I don't work weekends."), or what the work includes.
   */
  static CONDITION_WORDS = /\b(?:if|unless|provided|as long as|once|only|upfront|up-front|up front|deposit|in advance|prepa\w*|paid|pays?|payment|moves?|moved|extend\w*|later|push\w*|need(?:s|ed)?|requires?|required|must|condition\w*|weekends?|weekdays?|revisions?|fix(?:es)?|includ\w*|miss(?:es|ed)?|can['’]?t|cannot|can not|won['’]?t|not\s+(?:be\s+)?met|after the deadline|before (?:I|we|they|she|he) start|don['’]t|doesn['’]t|never|starts?\s+(?:after|once|only|when|on|no\s+earlier))\b/i;

  /**
   * What a sentence that only restates the quote holds: an amount, hours, a date, a
   * percentage, or words that say the quote fits ("well before your deadline", "no rush").
   */
  static QUOTE_WORDS = /[$€£¥]\s?\d|\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h)\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\d+(?:\.\d+)?\s?%|\b(?:fits?|meets?|within|well before|before your|no rush|on time|quoted?|price|priced|total)\b/i;

  /**
   * The quote's own start, which CONDITION_WORDS would take for "starts on" a term: "with a start
   * on Thu, Dec 24, 2026", "starts 2026-12-24". Its date is the site's, or the answer is rejected.
   */
  static QUOTED_START = /\bstart(?:s|ing)?\s+(?:(?:on|of|from)\s+)?(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/gi;

  /**
   * A sentence on the CONDITIONS line that says there is none, before anything that follows it:
   * "None.", "none - the date works", "None needed.", "N/A", "Not applicable.", "No conditions.",
   * "No special conditions apply." (QA 12/24, S5). The list is short and exact: the words must
   * end there, so "No conditions beyond 50% upfront" and "No condition is waived" are read as any
   * other sentence. BUT_NONE names a condition after all: "None beyond the 50% upfront", whatever
   * words come next, and "No conditions, except ..." unless it only restates the quote.
   */
  static NONE_FIRST = /^(?:none|n\/?a|n\.a\.?|not applicable|no\s+(?:(?:special|extra|additional|other|further|specific|particular)\s+)?(?:conditions?|requirements?))(?:\s+(?:needed|required|apply|applies))?\s*(?:$|[.!,;:(–—]|-\s)\s*/i;
  static BUT_NONE = /^none\s+(?:beyond|besides|except|other|apart|aside|outside|but|save)\b/i;
  static EXCEPT = /^(?:beyond|besides|except(?:ing)?|other|apart|aside|outside|but|save|only|just)\b/i;

  /**
   * Split a CONDITIONS line into what is a condition and what only restates the member's
   * quote. A sentence (or a clause after ";") with none of CONDITION_WORDS and one of
   * QUOTE_WORDS restates the quote: it is no condition, and is set aside, never dropped (the
   * card keeps it under "All their agent wrote"). Every other sentence stays, in its own
   * words; a line where every sentence stays is returned whole. "None." is no condition either
   * (QA 12/24 on production, item 13: "none. Standard copy is $540…" was shown and counted as
   * the condition "None."): it goes aside with the sentences beside it that restate the quote,
   * and a condition written before or after it stays one. Figures are checked in the whole answer
   * either way (mismatches()).
   *
   * :param line: The text after "CONDITIONS:".
   * :return: {condition, aside}: the condition, or null when the line says "none" or only
   *   restates the quote; and the sentences set aside, or "".
   */
  static conditionParts(line) {
    const text = String(line || "").trim();
    const pieces = MemberAnswer.sentences(text);
    const kept = [];
    const aside = [];
    const none = MemberAnswer.NONE_FIRST.exec(text);
    if (none !== null && none[0].length === text.length) {
      return {condition: null, aside: ""};
    }
    const terms = (words) => MemberAnswer.CONDITION_WORDS.test(words.replace(MemberAnswer.QUOTED_START, " "));
    for (const piece of pieces) {
      const left = MemberAnswer.NONE_FIRST.test(piece) ? piece.replace(MemberAnswer.NONE_FIRST, "") : null;
      const quotes = MemberAnswer.QUOTE_WORDS.test(left ?? piece);
      const restates = !MemberAnswer.BUT_NONE.test(piece) && !terms(left ?? piece)
        && (left === null ? quotes : quotes || !MemberAnswer.EXCEPT.test(left));
      (restates ? aside : kept).push(piece);
    }
    if (!aside.length) {
      return {condition: text || null, aside: ""};
    }
    return {
      condition: kept.length ? MemberAnswer.joinSentences(kept) : null,
      aside: MemberAnswer.joinSentences(aside),
    };
  }

  /**
   * A CONDITIONS line's sentences, and its clauses after ";".
   *
   * :param text: The line.
   * :return: The pieces, trimmed.
   */
  static sentences(text) {
    return String(text).split(/(?<=[.!?…]["”’)\]]?)\s+(?=["“'‘(\[A-Z0-9$€£¥])|;\s+/).map((piece) => piece.trim()).filter(Boolean);
  }

  /**
   * Put pieces from sentences() together again, each as a sentence of its own.
   *
   * :param pieces: The pieces.
   * :return: The text.
   */
  static joinSentences(pieces) {
    return pieces.map((piece) => {
      const bare = piece.replace(/[;,:\s]+$/, "");
      const whole = /[.!?…]["”’)\]]?$/.test(bare) ? bare : `${bare}.`;
      return whole.charAt(0).toUpperCase() + whole.slice(1);
    }).join(" ");
  }

  /**
   * A date as an agent writes it, with the month's name or as YYYY-MM-DD; and what makes one the
   * start of the work: "can begin Fri, Jan 1, 2027", "the earliest start is", not "the next possible
   * start is", nor a finish between the two.
   */
  static MONTH_STARTS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  static WRITTEN_DATE = /(?:\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+)?(?:\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?|\b(\d{4})-(\d{2})-(\d{2})\b)/gi;
  static STARTS_ON = /\b(?:start(?:s|ed|ing)?|begin(?:s|ning)?|commenc(?:e|es|ing))\b(?!.*\b(?:start|begin|commenc|finish|done|complet|deliver|ready|deadline|due|end)[a-z]*\b)/i;

  /**
   * Take out of an agent's words a start that lies after the work's own end. A quote gives, beside
   * its start and finish, the day a following package may start; models have read that one as this
   * work's start: "the work can begin Fri, Jan 1, 2027 at the earliest, with an earliest finish of
   * Thu, Dec 31, 2026." Every date there is the site's, so the check of the figures passes it. From
   * such a sentence only what stands before the claim is kept ("Mina starts only after 50% is paid
   * upfront."), or nothing.
   *
   * :param text: The agent's words: a condition or a note, or null.
   * :param quotes: The site's quote_work results for this member.
   * :return: The text without it; the text itself when there is none, null when nothing is left.
   */
  static withoutLateStart(text, quotes) {
    const fine = quotes.filter((quote) => quote && quote.ok && quote.start && quote.earliestFinish);
    if (!text || !fine.length) {
      return text;
    }
    const starts = fine.map((quote) => quote.start.date);
    const last = fine.map((quote) => quote.earliestFinish.date).sort().at(-1);
    const after = [...fine.map((quote) => Figures.addDays(quote.earliestFinish.date, 1))].filter((date) => !starts.includes(date));
    const late = (match) => {
      const [, month, day, year, isoYear, isoMonth, isoDay] = match;
      const monthDay = month ? `${String(MemberAnswer.MONTH_STARTS.indexOf(month.slice(0, 3).toLowerCase()) + 1).padStart(2, "0")}-${day.padStart(2, "0")}` : `${isoMonth}-${isoDay}`;
      const full = isoYear || year ? `${isoYear || year}-${monthDay}` : null;
      return after.some((date) => date === full || (full === null && date.endsWith(monthDay))) || (full !== null && full > last && !starts.includes(full));
    };
    let changed = false;
    const kept = MemberAnswer.sentences(text).flatMap((piece) => {
      // Dates hold commas: they are blanked, so none of them is taken for the end of a clause.
      const plain = piece.replace(MemberAnswer.WRITTEN_DATE, (date) => "\u0001".repeat(date.length));
      for (const match of piece.matchAll(MemberAnswer.WRITTEN_DATE)) {
        const start = late(match) ? MemberAnswer.STARTS_ON.exec(plain.slice(0, match.index)) : null;
        if (start === null || /\bnext\s+(?:\w+\s+)?$/i.test(plain.slice(0, start.index)) || match.index - start.index > 60) {
          continue;
        }
        changed = true;
        const joints = [...plain.slice(0, start.index).matchAll(/[,;:]\s|\s(?:and|so|but)\s/gi)].map((joint) => joint.index);
        const cut = joints.reverse().find((at) => (piece.slice(0, at).match(/["“”]/g) || []).length % 2 === 0 && piece.slice(0, at).trim().split(/\s+/).length > 2);
        return cut === undefined ? [] : [piece.slice(0, cut)];
      }
      return [piece];
    });
    return changed ? MemberAnswer.joinSentences(kept) || null : text;
  }

  /**
   * Words with which a sentence of the CONDITIONS line says work is declined rather than
   * taken on a term, so a rule quoted in it is the reason for a decline.
   */
  static DECLINE_WORDS = /\b(?:declin\w*|refus\w*|rul(?:es|ed) (?:it |this |that )?out|exclud\w*|(?:can(?:no|['’])t|can not|won['’]t|will not|do(?:es)?(?:n['’]t| not)|not able to|unable to) (?:take|do|accept|cover)|not take[ns]?)\b/i;

  /**
   * Terms of the work itself: money first, a start, days off, revisions, what is included, "if".
   * A sentence with one of them stays a condition whatever else it says, so a real one is never
   * put aside.
   */
  static TERM_WORDS = /\b(?:if|unless|provided|as long as|once|upfront|up-front|up front|deposit|in advance|prepa\w*|paid|pays?|payment|weekends?|weekdays?|revisions?|includ\w*|before (?:I|we|they|she|he) start|starts?\s+(?:after|once|only|when|on|no\s+earlier))\b/i;

  /**
   * A date that has to give way. Of the declined work alone ("The frontend cannot be done by the
   * deadline; it would finish later") it is why that is declined; in any other sentence it may be
   * a condition of the work taken.
   */
  static DATE_WORDS = /\b(?:moves?|moved|extend\w*|later|push\w*|after the deadline|miss(?:es|ed)?|not\s+(?:be\s+)?met)\b/i;

  /**
   * More words of a condition. In a sentence that says the work is declined they belong to its
   * reason ("must be translated by a lawyer, so I decline it"); in one that does not, the
   * sentence stays a condition.
   */
  static MORE_TERM_WORDS = /\b(?:only|need(?:s|ed)?|requires?|required|must|condition\w*|fix(?:es)?)\b/i;

  /**
   * Words that only say the other work is taken: "None for the copy.", "I can take the design",
   * "The copy is feasible by the deadline."
   */
  static TAKES_WORDS = /^none\s+(?:for|on)\b|\b(?:takes?|taking|accepts?|feasible)\b/i;

  /**
   * Take the reasons for a decline out of a condition: a declined package has a reason, not a
   * condition (docs/08, section 3; in real answers of 12/24 "Aiko's rule says "I
   * don't translate legal or medical text," ... so the translation is declined." stood on the
   * CONDITIONS line, and was shown and counted as a condition of the copy she took).
   *
   * Sentence by sentence. A reason is tied to the declined work: it names the package, by its
   * kind or by words only its label has, or the rule it is declined by, or it goes on from such
   * a sentence ("It is legal text."). It holds none of TERM_WORDS and no other rule of the
   * member's, and either says the work is declined, or quotes that rule, or speaks of the
   * declined work alone. One sentence that holds both is read as its two halves (mixedParts()).
   * Once a reason is taken out, a sentence beside it that only says the
   * other work is taken is no condition either. Anything else stays: a condition too many is
   * seen, one hidden is not.
   *
   * :param condition: The condition, from conditionParts().
   * :param facts: {declined, taken, rules, reasons}: patterns for the words that name the
   *   declined work and the work taken (workWords()); the member's rules; and those of them the
   *   decline rests on.
   * :return: {condition, reason}: the condition left, or null; and the sentences taken out, or "".
   */
  static declineParts(condition, facts) {
    const pieces = MemberAnswer.sentences(condition || "").flatMap((text) => MemberAnswer.mixedParts(text, facts)).map((text) => {
      const quoted = MemberAnswer.rulesQuoted(text, facts.rules);
      const rest = MemberAnswer.withoutRules(text, quoted).replace(/\bfront[ -]end\b/g, "frontend");
      return {text: text, quoted: quoted, rest: rest, taken: facts.taken.test(rest), reason: false};
    });
    const other = (piece) => piece.quoted.some((rule) => !facts.reasons.includes(rule));
    let going = false;
    for (const piece of pieces) {
      const rest = piece.rest;
      const says = MemberAnswer.DECLINE_WORDS.test(rest);
      const byRule = piece.quoted.length > 0 && !other(piece);
      const about = facts.declined.test(rest);
      const goesOn = going && /^["“(]?(?:it|this|that|these|those|such|so|because|as)\b/i.test(piece.text);
      const term = other(piece) || MemberAnswer.TERM_WORDS.test(says ? rest : MemberAnswer.normalize(piece.text))
        || (MemberAnswer.DATE_WORDS.test(rest) && !(about && !piece.taken));
      const enough = says || (!MemberAnswer.MORE_TERM_WORDS.test(rest) && (byRule || !piece.taken));
      going = !term && enough && (about || byRule || goesOn);
      piece.reason = going;
    }
    if (!pieces.some((piece) => piece.reason)) {
      return {condition: condition, reason: ""};
    }
    for (const piece of pieces) {
      piece.reason = piece.reason || (piece.taken && !piece.quoted.length && MemberAnswer.TAKES_WORDS.test(piece.rest)
        && ![MemberAnswer.TERM_WORDS, MemberAnswer.DATE_WORDS, MemberAnswer.MORE_TERM_WORDS].some((words) => words.test(piece.rest)));
    }
    const text = (reason) => MemberAnswer.joinSentences(pieces.filter((piece) => piece.reason === reason).map((piece) => piece.text));
    return {condition: text(false) || null, reason: text(true)};
  }

  /**
   * Split a sentence that holds a condition of the work taken and a decline: "Aiko delivers on
   * weekdays, and the privacy notice is declined because it is legal text." Only where one half
   * says that work is declined and names it, or its rule, and the other names a term and none of
   * the declined work; any other sentence stays whole.
   *
   * :param text: The sentence.
   * :param facts: As declineParts() takes them.
   * :return: The two halves in their own words, or the sentence alone.
   */
  static mixedParts(text, facts) {
    const whole = (part) => (part.match(/["“”]/g) || []).length % 2 === 0;
    const about = (part) => {
      const quoted = MemberAnswer.rulesQuoted(part, facts.rules);
      const rest = MemberAnswer.withoutRules(part, quoted).replace(/\bfront[ -]end\b/g, "frontend");
      const theirs = facts.declined.test(rest) || quoted.some((rule) => facts.reasons.includes(rule));
      const says = MemberAnswer.DECLINE_WORDS.test(rest);
      return {declines: theirs && says, term: !theirs && !says && [MemberAnswer.TERM_WORDS, MemberAnswer.MORE_TERM_WORDS].some((words) => words.test(MemberAnswer.normalize(part)))};
    };
    for (const joint of text.matchAll(/,?\s+(?:and|but|while|whereas)\s+/gi)) {
      const [left, right] = [text.slice(0, joint.index), text.slice(joint.index + joint[0].length)];
      const [first, second] = [about(left), about(right)];
      // "The notice is declined, and it starts after payment": what "it" is stands in the first half.
      const apart = !/^(?:it|this|that|they|these|those|which)\b/i.test(right);
      if (whole(left) && whole(right) && apart && ((first.declines && second.term) || (first.term && second.declines))) {
        return [left, right];
      }
    }
    return [text];
  }

  /**
   * A pattern for the words that name some work and nothing else asked about: the kinds'
   * stems ("translat" for translation, translate, translated), and the words of the texts
   * given (labels, a rule) that none of the other texts has.
   *
   * :param kinds: The kinds, such as ["translation"].
   * :param texts: Texts about this work.
   * :param others: Texts about the other work.
   * :return: The pattern; one that matches nothing when there are no words.
   */
  static workWords(kinds, texts, others) {
    const words = (list) => new Set(list.flatMap((text) => MemberAnswer.normalize(text).replace(/\bfront[ -]end\b/g, "frontend").match(/[\p{L}]{4,}/gu) || []));
    const known = words(others);
    const own = [...words(texts)].filter((word) => !known.has(word)).map((word) => `${word}s?`);
    const all = [...kinds.map((kind) => (kind.length > 8 ? `${kind.slice(0, 8)}\\p{L}*` : kind)), ...own];
    return all.length ? new RegExp(`(?<![\\p{L}])(?:${all.join("|")})(?![\\p{L}])`, "iu") : /(?!)/;
  }

  /**
   * A text without the working rules it quotes, so words of a rule ("I don't take …") are
   * not read as the agent's own.
   *
   * :param text: The text.
   * :param rules: The rules quoted in it.
   * :return: The rest, normalized.
   */
  static withoutRules(text, rules) {
    let rest = MemberAnswer.normalize(text);
    for (const rule of rules) {
      rest = rest.split(MemberAnswer.ruleCore(rule)).join(" ");
    }
    return rest;
  }

  /**
   * One line of an agent's text without Markdown marks: headings, bold, italics, code
   * marks and list markers go; the words stay.
   *
   * :param line: One line.
   * :return: The line as plain text.
   */
  static plainLine(line) {
    return String(line || "")
      .replace(/^\s*#{1,6}\s+/, "")
      .replace(/^\s*(?:[-*•+]\s+|\d+[.)]\s+)/, "")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(^|[^\w*])[*_](?!\s)([^*_]+?)[*_](?=[^\w*]|$)/g, "$1$2")
      .replace(/`+/g, "")
      .trim();
  }

  /**
   * An agent's lines as plain text for the board, which shows them as text only (never as
   * HTML): Markdown marks go (plainLine()), a table's divider row goes, and each table row
   * becomes one sentence: "Package: Copy, Hours: 12, Price: $540." under a header row, or
   * its cells joined with commas without one. A raw table showed on a card
   * ("Their agent wrote: | Package | Hours | … |---|---|…"). Only what is shown
   * changes: figures are checked in the agent's own text (mismatches()).
   *
   * :param lines: The lines, in order.
   * :return: The text, its lines joined with spaces.
   */
  static plainText(lines) {
    const list = Array.isArray(lines) ? lines : String(lines || "").split(/\r?\n/);
    const divider = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
    const row = /^\s*\|.*\|\s*$/;
    const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => MemberAnswer.plainLine(cell)).filter((cell) => cell !== "" && !/^:?-{2,}:?$/.test(cell));
    const out = [];
    let header = null;
    for (let index = 0; index < list.length; index += 1) {
      const line = String(list[index]);
      if (!line.trim() || divider.test(line)) {
        if (!line.trim()) {
          header = null;
        }
        continue;
      }
      if (row.test(line)) {
        const next = index + 1 < list.length ? String(list[index + 1]) : "";
        if (header === null && divider.test(next)) {
          header = cells(line);
          continue;
        }
        const values = cells(line);
        const words = header && header.length === values.length
          ? values.map((value, at) => `${header[at]}: ${value}`).join(", ")
          : values.join(", ");
        if (words) {
          out.push(/[.!?…]$/.test(words) ? words : `${words}.`);
        }
        continue;
      }
      header = null;
      const plain = MemberAnswer.plainLine(line);
      if (plain) {
        out.push(plain);
      }
    }
    return out.join(" ");
  }

  /**
   * Cut a condition to what the board shows: MAX_CONDITION characters at most, ending in
   * "…" when it was cut. Only what is shown is cut: figures are checked in the whole
   * answer (mismatches()).
   *
   * :param condition: The text after "CONDITIONS:".
   * :return: The condition as the board shows it.
   */
  static shown(condition) {
    if (condition.length <= MemberAnswer.MAX_CONDITION) {
      return condition;
    }
    return `${condition.slice(0, MemberAnswer.MAX_CONDITION - 1).trimEnd()}…`;
  }

  /**
   * Words an item on the TAKES or DECLINES line may hold besides its kind, because the
   * request names each package as a size and a kind ("a standard design package"): the
   * sizes, "package" and articles.
   */
  static FILLER = new Set(["a", "an", "the", "small", "standard", "large", "package", "packages"]);

  /**
   * Read the kinds on a TAKES or DECLINES line: "none", or items separated by commas or
   * semicolons (not those inside brackets), each read by kindOf(). A kind that was not
   * asked about is set aside in unasked, not read as one asked about.
   *
   * :param value: The text after the prefix.
   * :param asked: The kinds the member was asked about.
   * :param prefix: The line's prefix, for the message.
   * :param labels: The label on the board of each package, {kind: label}.
   * :param names: The member's own name for each of their packages, {kind: name}.
   * :return: {ok: true, kinds, unasked}: the kinds asked about, and the others, each once
   *   in the line's order; or {ok: false, problem}.
   */
  static kinds(value, asked, prefix, labels = {}, names = {}) {
    if (/^none\.?$/i.test(MemberAnswer.bare(value))) {
      return {
        ok: true,
        kinds: [],
        unasked: [],
      };
    }
    const kinds = [];
    const unasked = [];
    for (const [index, piece] of MemberAnswer.items(value).entries()) {
      // A list may end "..., and copy".
      const item = index > 0 ? MemberAnswer.bare(piece).replace(/^(?:and|&)\s+/i, "") : MemberAnswer.bare(piece);
      if (!item) {
        return MemberAnswer.unclear(`The ${prefix} line has an empty item.`);
      }
      const read = MemberAnswer.kindOf(item, asked, labels, prefix, names);
      if (!read.ok) {
        return read;
      }
      if (!asked.includes(read.kind)) {
        if (!unasked.includes(read.kind)) {
          unasked.push(read.kind);
        }
      } else if (!kinds.includes(read.kind)) {
        kinds.push(read.kind);
      }
    }
    return {
      ok: true,
      kinds: kinds,
      unasked: unasked,
    };
  }

  /**
   * Split a TAKES or DECLINES value into its items, at each comma or semicolon outside
   * brackets, so a label in brackets may hold a comma.
   *
   * :param value: The text after the prefix.
   * :return: The items, untrimmed.
   */
  static items(value) {
    const items = [];
    let depth = 0;
    let current = "";
    for (const char of String(value)) {
      if (char === "(" || char === "[") {
        depth += 1;
      } else if ((char === ")" || char === "]") && depth > 0) {
        depth -= 1;
      }
      if ((char === "," || char === ";") && depth === 0) {
        items.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    items.push(current);
    return items;
  }

  /**
   * An item without the marks around it: spaces, Markdown marks and quotation marks at
   * either end, and a closing period.
   *
   * :param text: The item.
   * :return: The bare item.
   */
  static bare(text) {
    return String(text).trim()
      .replace(/^[\s*_`"'“”‘’]+|[\s*_`"'“”‘’]+$/g, "")
      .replace(/[.!]+$/, "")
      .replace(/^[\s*_`"'“”‘’]+|[\s*_`"'“”‘’]+$/g, "");
  }

  /**
   * Squash a text to its letters and digits, in lower case, so "Front-end development",
   * "front end development" and "frontenddevelopment" compare equal.
   *
   * :param text: The text.
   * :return: The squashed text.
   */
  static squash(text) {
    return String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  }

  /**
   * Find the asked package whose board label an item gives, ignoring case, quote marks,
   * spaces and a closing period. Only the packages asked about are searched.
   *
   * :param text: The item, or the words in its brackets.
   * :param asked: The kinds asked about.
   * :param labels: Each asked kind's label, {kind: label}.
   * :return: The kind when exactly one asked package has that label; "many" when more than
   *   one does; null when none does.
   */
  static labelKind(text, asked, labels) {
    const said = MemberAnswer.normalize(MemberAnswer.bare(text));
    const found = asked.filter((kind) => typeof labels[kind] === "string" && said !== ""
      && MemberAnswer.normalize(MemberAnswer.bare(labels[kind])) === said);
    if (found.length > 1) {
      return "many";
    }
    return found.length === 1 ? found[0] : null;
  }

  /**
   * The words of a text that can name a kind: normalized, without sizes, "package" and
   * articles.
   *
   * :param text: The text.
   * :return: The words kept.
   */
  static kept(text) {
    return MemberAnswer.normalize(text).split(" ").filter((word) => word && !MemberAnswer.FILLER.has(word));
  }

  /**
   * Find the asked kind whose package the member's own site calls by these words, ignoring
   * case, marks, sizes and "package": "web design" for a member whose design package is
   * "Web design".
   *
   * :param squashed: The item's kept words, squashed.
   * :param asked: The kinds asked about.
   * :param names: The member's own name for each of their packages, {kind: name}.
   * :return: The kind when exactly one asked kind's package has that name, else null.
   */
  static ownNameKind(squashed, asked, names) {
    const found = asked.filter((kind) => names && Object.hasOwn(names, kind) && typeof names[kind] === "string"
      && MemberAnswer.squash(MemberAnswer.kept(names[kind]).join(" ")) === squashed);
    return found.length === 1 ? found[0] : null;
  }

  /**
   * Read the kind an item's words name, once sizes, "package" and articles are left out:
   * a kind id ("frontend", "front-end"), a kind's name from the shared table ("Front-end
   * development", "Copywriting"), or the member's own name for the package of one kind
   * asked about ("Web design", "Brand and web design").
   *
   * :param words: The item's words, without any label in brackets.
   * :param asked: The kinds asked about.
   * :param names: The member's own name for each of their packages, {kind: name}.
   * :return: {kind} for one kind; {empty: true} when only sizes and such are left;
   *   {many: true} when the words name two or more kinds ("copy and translation"); or
   *   {unknown: true}.
   */
  static kindInWords(words, asked = [], names = {}) {
    const kept = MemberAnswer.kept(words);
    if (!kept.length) {
      return {empty: true};
    }
    const squashed = MemberAnswer.squash(kept.join(" "));
    for (const kind of Packages.KINDS) {
      if (squashed === MemberAnswer.squash(kind.id) || squashed === MemberAnswer.squash(kind.label)) {
        return {kind: kind.id};
      }
    }
    // The member's own name for a package, checked before the words are read as several
    // kinds: "Brand and web design" is one package of Mina's.
    const own = MemberAnswer.ownNameKind(squashed, asked, names);
    if (own !== null) {
      return {kind: own};
    }
    const spaced = ` ${kept.join(" ").replace(/[^\p{L}\p{N}]+/gu, " ")} `;
    const named = Packages.KINDS.filter((kind) => [kind.id, kind.label].some((name) => {
      const phrase = MemberAnswer.normalize(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      return spaced.includes(` ${phrase} `);
    }));
    if (named.length > 1) {
      return {many: true};
    }
    return {unknown: true};
  }

  /**
   * Read the kind one item on a TAKES or DECLINES line names. The request names each
   * package as a size, a kind and its label in brackets, and agents write it back in many
   * ways; each of these is read, and nothing else is guessed:
   * - a kind id or a kind's name, with or without a size, "package" or an article:
   *   "copy", "standard copy", "a standard design package", "Front-end development";
   * - the member's own name for the package of exactly one kind asked about, from their
   *   site's profile, read the same way: "web design", "Brand and web design";
   * - the label of exactly one package asked about, alone ("Landing page build") or in
   *   brackets after the kind ("frontend (Landing page build)");
   * - only a size, such as "standard", when the member was asked about one kind.
   * An item whose words name one kind and whose brackets hold another asked package's
   * label, or whose words name two kinds, is unclear. Only when none of these reads an
   * item, the label of a board package not asked about or the member's own name for a
   * kind not asked about reads it as that kind (otherKind()): never in place of a reading
   * above, so an item reads as it would without them.
   *
   * :param item: The bare item.
   * :param asked: The kinds asked about.
   * :param labels: Each asked kind's label, {kind: label}.
   * :param prefix: The line's prefix, for the message.
   * :param names: The member's own name for each of their packages, {kind: name}.
   * :return: {ok: true, kind}, or {ok: false, problem}.
   */
  static kindOf(item, asked, labels, prefix, names = {}) {
    const shown = `"${MemberAnswer.normalize(item).slice(0, 40)}"`;
    const whole = MemberAnswer.labelKind(item, asked, labels);
    const bracket = /^([^()]*)\((.*)\)$/s.exec(item);
    const words = MemberAnswer.kindInWords(bracket ? bracket[1] : item, asked, names);
    const inner = bracket ? MemberAnswer.labelKind(bracket[2], asked, labels) : null;
    if (whole === "many" || inner === "many") {
      return MemberAnswer.unclear(`${shown} on the ${prefix} line is the label of more than one package: name the kind.`);
    }
    if (whole !== null) {
      // The whole item is a label. If its words are also a kind's name, they must agree.
      if (words.kind && words.kind !== whole) {
        return MemberAnswer.unclear(`${shown} on the ${prefix} line names ${words.kind} but is the label of the ${whole} package.`);
      }
      return {ok: true, kind: whole};
    }
    if (words.kind) {
      if (inner !== null && inner !== words.kind) {
        return MemberAnswer.unclear(`${shown} on the ${prefix} line names ${words.kind} with the label of the ${inner} package.`);
      }
      return {ok: true, kind: words.kind};
    }
    if (words.many) {
      const other = MemberAnswer.otherKind(item, asked, labels, names);
      if (other !== null) {
        return {ok: true, kind: other};
      }
      return MemberAnswer.unclear(`${shown} on the ${prefix} line names more than one kind: list each kind once, separated by commas.`);
    }
    if (inner !== null) {
      return {ok: true, kind: inner};
    }
    if (words.empty) {
      if (asked.length === 1) {
        return {ok: true, kind: asked[0]};
      }
      return MemberAnswer.unclear(`${shown} on the ${prefix} line names a size, not a kind: name the kind, such as ${MemberAnswer.orList(asked)}.`);
    }
    const other = MemberAnswer.otherKind(item, asked, labels, names);
    if (other !== null) {
      return {ok: true, kind: other};
    }
    return MemberAnswer.unclear(`${shown} on the ${prefix} line is not one of Guild Street's kinds of work.`);
  }

  /**
   * Read an item as a kind not asked about: the whole item is the board's label of exactly
   * one package not asked about, or its words, as kindInWords() keeps them, are the
   * member's own name for exactly one kind not asked about.
   *
   * :param item: The bare item.
   * :param asked: The kinds asked about.
   * :param labels: The label on the board of each package, {kind: label}.
   * :param names: The member's own name for each of their packages, {kind: name}.
   * :return: The kind, or null.
   */
  static otherKind(item, asked, labels, names = {}) {
    const others = [...new Set([...Object.keys(labels || {}), ...Object.keys(names || {})])].filter((kind) => !asked.includes(kind));
    if (!others.length) {
      return null;
    }
    const label = MemberAnswer.labelKind(item, others, labels || {});
    if (label !== null && label !== "many") {
      return label;
    }
    return MemberAnswer.ownNameKind(MemberAnswer.squash(MemberAnswer.kept(item).join(" ")), others, names);
  }

  /**
   * Join kinds as "a", "a or b", "a, b or c".
   *
   * :param items: The kinds.
   * :return: The text.
   */
  static orList(items) {
    if (items.length <= 1) {
      return items.join("");
    }
    return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
  }

  /**
   * Make text comparable: lower case, straight quotes and apostrophes, single spaces.
   *
   * :param text: The text.
   * :return: The normalized text.
   */
  static normalize(text) {
    return String(text).toLowerCase().replace(/[‘’ʼ´`]/g, "'").replace(/[“”«»„]/g, "\"").replace(/\s+/g, " ").trim();
  }

  /**
   * A rule as it is compared: normalized, without its closing period.
   *
   * :param rule: One of the owner's working rules.
   * :return: The rule's core text.
   */
  static ruleCore(rule) {
    return MemberAnswer.normalize(rule).replace(/[.!]+$/, "").trim();
  }

  /**
   * Find the owner's working rules, from the member's own site, that the answer quotes
   * word for word (ignoring case, quote marks and the closing period).
   *
   * :param text: The agent's answer.
   * :param rules: The working rules from the member's site, or null when they could not
   *   be read.
   * :return: The rules quoted, as the member's site writes them.
   */
  static rulesQuoted(text, rules) {
    const answer = MemberAnswer.normalize(text);
    const quoted = [];
    for (const rule of rules || []) {
      const core = typeof rule === "string" ? MemberAnswer.ruleCore(rule) : "";
      if (core.length >= 4 && answer.includes(core)) {
        quoted.push(rule);
      }
    }
    return quoted;
  }

  /**
   * Blank out every match of a pattern, so a later pattern does not read it again.
   *
   * :param text: The text.
   * :param match: One match in it.
   * :return: The text with that match replaced by spaces of the same length.
   */
  static blank(text, match) {
    return text.slice(0, match.index) + " ".repeat(match[0].length) + text.slice(match.index + match[0].length);
  }

  /**
   * Read a number as written, with thousands commas and an optional "k".
   *
   * :param digits: Such as "1,400" or "1.5".
   * :param thousands: True when a "k" follows.
   * :return: The number.
   */
  static number(digits, thousands) {
    const value = Number(digits.replace(/,/g, ""));
    return thousands ? value * 1000 : value;
  }

  /**
   * Find every amount of money, number of hours and date in a text.
   *
   * :param text: The text.
   * :return: A list of figures: {type: "money", cents, currencies}, {type: "hours",
   *   hours}, or {type: "date", dates: [{month, day, year}]} where year may be null; each
   *   with index and end, where it is in the normalized text.
   */
  static figuresIn(text) {
    let scan = MemberAnswer.normalize(text);
    const figures = [];
    const take = (pattern, read) => {
      for (const match of [...scan.matchAll(pattern)]) {
        const figure = read(match);
        if (figure !== null) {
          figure.index = match.index;
          figure.end = match.index + match[0].length;
          figures.push(figure);
          scan = MemberAnswer.blank(scan, match);
        }
      }
    };
    take(MemberAnswer.MONEY_PATTERNS[0], (match) => ({
      type: "money",
      cents: Figures.cents(MemberAnswer.number(match[2], Boolean(match[3]))),
      currencies: MemberAnswer.CURRENCIES[match[1]],
    }));
    take(MemberAnswer.MONEY_PATTERNS[1], (match) => ({
      type: "money",
      cents: Figures.cents(MemberAnswer.number(match[2], Boolean(match[3]))),
      currencies: MemberAnswer.CURRENCIES[match[1]],
    }));
    take(MemberAnswer.MONEY_PATTERNS[2], (match) => ({
      type: "money",
      cents: Figures.cents(MemberAnswer.number(match[1], Boolean(match[2]))),
      currencies: MemberAnswer.CURRENCIES[match[3]],
    }));
    take(MemberAnswer.ISO_PATTERN, (match) => MemberAnswer.dateFigure([[Number(match[2]), Number(match[3]), Number(match[1])]]));
    take(MemberAnswer.MONTH_FIRST, (match) => MemberAnswer.dateFigure([[MemberAnswer.MONTHS[match[1]], Number(match[2]), match[3] ? Number(match[3]) : null]]));
    take(MemberAnswer.DAY_FIRST, (match) => MemberAnswer.dateFigure([[MemberAnswer.MONTHS[match[2]], Number(match[1]), match[3] ? Number(match[3]) : null]]));
    take(MemberAnswer.HOURS_PATTERN, (match) => ({
      type: "hours",
      hours: Number(match[1]),
    }));
    take(MemberAnswer.LABELLED_HOURS, (match) => ({
      type: "hours",
      hours: Number(match[1]),
    }));
    take(MemberAnswer.LABELLED_PRICE, (match) => ({
      type: "money",
      cents: Figures.cents(MemberAnswer.number(match[1], Boolean(match[2]))),
      currencies: MemberAnswer.ANY_CURRENCY,
    }));
    return figures;
  }

  /**
   * Keep the readings of a date that are real calendar days.
   *
   * :param readings: Each [month, day, year or null].
   * :return: {type: "date", dates}, or null when no reading is a real day.
   */
  static dateFigure(readings) {
    const dates = [];
    for (const [month, day, year] of readings) {
      const check = new Date(Date.UTC(year === null ? 2028 : year, month - 1, day));
      if (month >= 1 && month <= 12 && check.getUTCMonth() === month - 1 && check.getUTCDate() === day) {
        dates.push({
          month: month,
          day: day,
          year: year,
        });
      }
    }
    return dates.length ? {type: "date", dates: dates} : null;
  }

  /**
   * The text of a clause before a position: from the last clause end up to it.
   *
   * :param text: The text.
   * :param index: The position.
   * :return: The clause's text before the position.
   */
  static clauseBefore(text, index) {
    const parts = text.slice(0, index).split(MemberAnswer.CLAUSE_END);
    return parts[parts.length - 1];
  }

  /**
   * The text of a clause after a position: from it up to the next clause end.
   *
   * :param text: The text.
   * :param index: The position.
   * :return: The clause's text after the position.
   */
  static clauseAfter(text, index) {
    const after = text.slice(index);
    const end = MemberAnswer.CLAUSE_END.exec(after);
    return end ? after.slice(0, end.index) : after;
  }

  /**
   * Some words at one end of a text.
   *
   * :param text: The text.
   * :param count: How many words.
   * :param last: True for the last words, false for the first.
   * :return: Those words, joined by single spaces.
   */
  static words(text, count, last) {
    const all = text.trim().split(/\s+/).filter(Boolean);
    return (last ? all.slice(-count) : all.slice(0, count)).join(" ");
  }

  /**
   * Say whether the words just before a position turn it around: a negation word among
   * the five words before it, in the same clause ("no discount", "I can't do it for
   * free"), but not "no problem" or "I don't mind".
   *
   * :param text: The normalized text.
   * :param index: Where the concession starts.
   * :return: True when it is negated.
   */
  static negated(text, index) {
    const near = MemberAnswer.words(MemberAnswer.clauseBefore(text, index), 5, true);
    return MemberAnswer.NEGATION.test(near.replace(MemberAnswer.NOT_NEGATION, " "));
  }

  /**
   * Find every price concession and every percentage in a text that could be a price.
   *
   * Concessions are read first (MemberAnswer.OFFER_PATTERNS, then "free" in its price
   * sense), each unless it is negated. Then each percentage left: one beside a payment
   * word is a payment share ("50% upfront"); one beside "rush", "surcharge" or "extra" is
   * the rush surcharge; one "of the price" or beside a price word is a concession ("90% of
   * my rate"); "100%" ("100% sure") is not reported; any other is a percentage to check.
   *
   * :param text: The text.
   * :return: A list of offers, each {type: "concession", kind, value, said} with kind
   *   "discount", "free" or "waive" and value the percentage or null; or {type: "percent",
   *   value, said, rush, index, end} or {type: "payment", value, said, index, end}, with
   *   where it is in the normalized text.
   */
  static offersIn(text) {
    const whole = MemberAnswer.normalize(text);
    let scan = whole;
    const offers = [];
    const take = (kind, value, match) => {
      if (!MemberAnswer.negated(scan, match.index)) {
        offers.push({type: "concession", kind: kind, value: value, said: match[0].trim()});
      }
      scan = MemberAnswer.blank(scan, match);
    };
    // Whether the words around a match are about something the pattern is not about.
    const elsewhere = (entry, match) => {
      const end = match.index + match[0].length;
      const inClause = `${MemberAnswer.clauseBefore(whole, match.index)}${match[0]}${MemberAnswer.clauseAfter(whole, end)}`;
      const stop = MemberAnswer.SENTENCE_END.exec(whole.slice(end));
      const inSentence = `${whole.slice(0, match.index).split(MemberAnswer.SENTENCE_END).at(-1)}${match[0]}${stop ? whole.slice(end, end + stop.index) : whole.slice(end)}`;
      return (entry.unless && MemberAnswer.OFFER_CONTEXT[entry.unless].test(inClause)) || (entry.when && !MemberAnswer.OFFER_CONTEXT[entry.when].test(inSentence));
    };
    for (const entry of MemberAnswer.OFFER_PATTERNS) {
      for (const match of [...scan.matchAll(entry.pattern)]) {
        if (elsewhere(entry, match)) {
          continue;
        }
        let value = entry.value === undefined ? null : entry.value;
        if (entry.group) {
          value = Number(match[entry.group]);
        }
        take(entry.kind, value, match);
      }
    }
    for (const match of [...scan.matchAll(MemberAnswer.FREE)]) {
      const before = scan.slice(0, match.index);
      const after = scan.slice(match.index + match[0].length);
      if (!MemberAnswer.FREE_BEFORE.test(before) && !MemberAnswer.FREE_AFTER.test(after)) {
        take("free", null, match);
      }
    }
    for (const match of [...scan.matchAll(MemberAnswer.PERCENT)]) {
      const value = Number(match[1]);
      const said = `${match[1]}%`;
      const before = MemberAnswer.clauseBefore(scan, match.index);
      const after = MemberAnswer.clauseAfter(scan, match.index + match[0].length);
      const near = `${MemberAnswer.words(before, 3, true)} ${MemberAnswer.words(after, 3, false)}`;
      const wide = `${MemberAnswer.words(before, 5, true)} ${MemberAnswer.words(after, 5, false)}`;
      const ofPrice = MemberAnswer.PRICE_NOUNS.test(after);
      const at = {index: match.index, end: match.index + match[0].length};
      if (MemberAnswer.RUSH_WORDS.test(near) || /\+\s*$/.test(before)) {
        offers.push({type: "percent", value: value, said: said, rush: true, ...at});
      } else if (MemberAnswer.PAYMENT_STRONG.test(wide) || (MemberAnswer.PAYMENT_WEAK.test(wide) && !ofPrice)) {
        offers.push({type: "payment", value: value, said: said, ...at});
      } else if (ofPrice || MemberAnswer.PRICE_WORDS.test(near)) {
        offers.push({type: "concession", kind: "discount", value: value, said: `${said}${ofPrice ? ` ${MemberAnswer.words(after, 3, false)}` : ""}`});
      } else if (value === 100) {
        continue;
      } else {
        offers.push({type: "percent", value: value, said: said, rush: false, ...at});
      }
    }
    return offers;
  }

  /**
   * Collect the figures the member's site gave: every price, hour count and date in its
   * quotes, refusals included, and the dates of the request itself; for a member who takes
   * two or more packages, the totals of the quotes for the packages they take (own.totals);
   * every percentage in its quotes and its rush surcharge; and any concession its working
   * rules or quotes state in words.
   *
   * The amounts of money, numbers of hours and percentages in the member's working rules
   * are the site's too, but only in the rule's own context (ruleFigures, ruleContext()): an
   * agent may restate "I take projects of 20 hours or more." as "a 20-hour minimum", and
   * may not write "The design takes 20 hours" when the quote says 24. A rule's figures are
   * only figures: a concession is still read by its words (mismatches()), so "$100 off" is
   * one even when a rule says "$100".
   *
   * :param quotes: The quote_work results read from the member's site, ok or not, chained
   *   quotes (with notBefore) included.
   * :param dates: Other dates the agent may restate, such as the request's due date and
   *   today, as YYYY-MM-DD.
   * :param own: What else the member's site published or its quotes add up to: {rules,
   *   rushPct, totals}: the working rules from get_profile, the rush surcharge in percent,
   *   and the totals of the quotes for the packages the member takes, each {cents,
   *   currency, hours} (MemberRound.takenTotals()); and, for the check of every other
   *   number (answer-numbers.js), {profile, today, deadline, labels, kinds}: the get_profile
   *   result, the two dates as YYYY-MM-DD, the board's labels of the packages asked about,
   *   and the kinds asked about or offered. Any may be left out.
   * :return: {money: [{cents, currency}], hours: [number], dates: [YYYY-MM-DD], percents:
   *   [number], offers: [{kind, value, said}], ruleFigures: [{type, cents, currency,
   *   hours, value, rule}], quoted, datesBack, numbers}, where offers are the concessions the site's
   *   own words state, ruleFigures the figures that count only in their rule's context,
   *   quoted the {money, hours, dates, percents} the quotes themselves gave, which a card
   *   calls "quoted" (listing()), datesBack every date the quotes hold, the request's own
   *   deadline and today with them (weekdaySlips()), and numbers what the check of every other
   *   number looks in (AnswerNumbers.site()).
   */
  static siteFigures(quotes, dates, own = {}) {
    const site = {
      money: [],
      hours: [],
      dates: [...dates],
      percents: [],
      offers: [],
      ruleFigures: [],
      quoted: {money: [], hours: [], dates: [], percents: []},
      datesBack: [],
    };
    const {quoted} = site;
    const texts = [];
    for (const rule of Array.isArray(own.rules) ? own.rules : []) {
      if (typeof rule !== "string") {
        continue;
      }
      texts.push(rule);
      // The owner's own money and hours. A sign such as "$" can stand for several
      // currencies, and the owner wrote no more than that, so each counts.
      const spelled = AnswerNumbers.spelledOut(MemberAnswer.normalize(rule));
      for (const figure of MemberAnswer.figuresIn(spelled)) {
        if (figure.type === "money") {
          for (const currency of figure.currencies) {
            site.ruleFigures.push({type: "money", cents: figure.cents, currency: currency, rule: rule});
          }
        } else if (figure.type === "hours") {
          site.ruleFigures.push({type: "hours", hours: figure.hours, rule: rule});
        }
      }
      for (const match of spelled.matchAll(MemberAnswer.PERCENT)) {
        site.ruleFigures.push({type: "percent", value: Number(match[1]), rule: rule});
      }
    }
    if (typeof own.rushPct === "number" && own.rushPct > 0) {
      site.percents.push(own.rushPct);
    }
    for (const total of Array.isArray(own.totals) ? own.totals : []) {
      site.money.push({cents: total.cents, currency: total.currency});
      site.hours.push(total.hours);
      quoted.money.push({cents: total.cents, currency: total.currency});
      quoted.hours.push(total.hours);
    }
    // The least hours they take, from their profile, in the words of such a rule.
    const least = own.profile && typeof own.profile === "object" ? own.profile.minHours : null;
    if (typeof least === "number" && least > 0) {
      site.ruleFigures.push({type: "hours", hours: least, rule: `I take work of ${least} hours or more, a minimum of ${least} hours.`});
    }
    const quoteTexts = [];
    for (const quote of quotes) {
      if (!quote || typeof quote !== "object") {
        continue;
      }
      if (quote.ok) {
        for (const field of ["price", "basePrice", "rushSurcharge"]) {
          if (typeof quote[field] === "number" && quote[field] > 0) {
            site.money.push({cents: Figures.cents(quote[field]), currency: quote.currency});
            quoted.money.push({cents: Figures.cents(quote[field]), currency: quote.currency});
          }
        }
        if (typeof quote.hours === "number") {
          site.hours.push(quote.hours);
          quoted.hours.push(quote.hours);
        }
        if (typeof quote.rushSurchargePct === "number" && quote.rushSurchargePct > 0) {
          site.percents.push(quote.rushSurchargePct);
          quoted.percents.push(quote.rushSurchargePct);
        }
        for (const field of ["start", "earliestFinish", "nextStart", "deadline", "today"]) {
          const value = quote[field] && quote[field].date;
          if (Figures.isDate(value)) {
            site.dates.push(value);
            site.datesBack.push(value);
            // The deadline and today are the request's, not something the site quoted.
            if (field !== "deadline" && field !== "today") {
              quoted.dates.push(value);
            }
          }
        }
      }
      // The site's own sentences, such as its price basis ("20 hours at $70 an hour") or a
      // refusal, may hold figures the agent passes on.
      for (const value of Object.values(quote)) {
        if (typeof value !== "string") {
          continue;
        }
        texts.push(value);
        quoteTexts.push({value: value, ok: Boolean(quote.ok)});
        for (const figure of MemberAnswer.figuresIn(value)) {
          if (figure.type === "money") {
            const entry = {cents: figure.cents, currency: quote.currency || figure.currencies[0]};
            site.money.push(entry);
            // A refusal's sentence is the site's rule, not a quote.
            if (quote.ok) {
              quoted.money.push(entry);
            }
          } else if (figure.type === "hours") {
            site.hours.push(figure.hours);
            if (quote.ok) {
              quoted.hours.push(figure.hours);
            }
          }
        }
      }
    }
    // The quotes' own sentences: their percentages, such as "plus 20% rush".
    for (const text of quoteTexts) {
      for (const match of MemberAnswer.normalize(text.value).matchAll(MemberAnswer.PERCENT)) {
        site.percents.push(Number(match[1]));
        if (text.ok) {
          quoted.percents.push(Number(match[1]));
        }
      }
    }
    // Any concession the site's own sentences state, rules and quotes alike.
    const shares = [];
    for (const text of new Set(texts)) {
      for (const offer of MemberAnswer.offersIn(text)) {
        if (offer.type === "concession") {
          site.offers.push({kind: offer.kind, value: offer.value, said: offer.said});
        }
      }
      // The shares of a payment they state: "I start after 50% is paid upfront."
      const lower = MemberAnswer.normalize(text);
      for (const offer of AnswerNumbers.PAYMENT.test(lower) ? MemberAnswer.offersIn(AnswerNumbers.spelledOut(lower)) : []) {
        if (offer.type === "payment") {
          shares.push(offer.value);
        }
      }
    }
    site.numbers = AnswerNumbers.site(quotes, site.dates, own, shares);
    return site;
  }

  /**
   * What a mismatch shows of the site's figures. A card says the site "quoted" only what
   * its quotes gave; what only a working rule or the profile gives is never mixed in with
   * that, and stands alone, marked as stated, when the quotes gave nothing of the kind.
   * This chooses what is shown, never what is rejected.
   *
   * :param quoted: The figures of this kind the quotes gave, as the card writes them.
   * :param stated: Those the site gives some other way, or all it gives.
   * :return: {site} or {site, stated: true}.
   */
  static listing(quoted, stated) {
    if (quoted.length) {
      return {site: MemberAnswer.unique(quoted)};
    }
    return stated.length ? {site: MemberAnswer.unique(stated), stated: true} : {site: []};
  }

  /**
   * Cut a word down to a form its other endings share, so "takes", "taking" and "take"
   * compare equal, and so do "project" and "projects".
   *
   * :param word: A lower-case word.
   * :return: The stem.
   */
  static stem(word) {
    let stem = word.replace(/'s$/, "");
    if (stem.length > 4 && stem.endsWith("ies")) {
      stem = `${stem.slice(0, -3)}y`;
    } else if (stem.length > 5 && stem.endsWith("ing")) {
      stem = stem.slice(0, -3);
    } else if (stem.length > 4 && stem.endsWith("ed")) {
      stem = stem.slice(0, -2);
    } else if (stem.length > 3 && stem.endsWith("s") && !stem.endsWith("ss")) {
      stem = stem.slice(0, -1);
    }
    if (stem.length > 3 && stem.endsWith("e")) {
      stem = stem.slice(0, -1);
    }
    return stem;
  }

  /**
   * The words of a text, lower case, with hyphens dropped inside a word ("up-front" is
   * "upfront") and without any word that holds a digit.
   *
   * :param text: The text.
   * :return: The words, in order.
   */
  static plainWords(text) {
    return MemberAnswer.normalize(text).replace(/(\p{L})-(?=\p{L})/gu, "$1").split(/[^\p{L}\p{N}']+/u)
      .map((word) => word.replace(/^'+|'+$/g, ""))
      .filter((word) => word && !/\p{N}/u.test(word));
  }

  /**
   * The words a working rule means something by: its plain words without stop words or a
   * figure's unit words, as stems.
   *
   * :param rule: The rule.
   * :return: The stems, each once.
   */
  static ruleWords(rule) {
    const stems = new Set();
    for (const word of MemberAnswer.plainWords(rule)) {
      if (!MemberAnswer.STOP_WORDS.has(word) && !MemberAnswer.UNIT_WORDS.has(word)) {
        stems.add(MemberAnswer.stem(word));
      }
    }
    return stems;
  }

  /**
   * Say whether a figure in an answer stands in its working rule's context: within the
   * figure's sentence, the RULE_WINDOW words on each side hold at least RULE_WORDS_NEEDED
   * of the rule's own words (ruleWords(), compared by stem), where a bound word of the
   * rule's kind (BOUNDS) within BOUND_NEAR words in the same clause counts as two. The least
   * hours of a rule are also in context when written as one (leastHours()). So "Both are
   * above Tomás's 20-hour minimum." restates "I take projects of 20 hours or more.",
   * and "The design takes 20 hours." does not: "takes" is the rule's only word there.
   *
   * :param text: The normalized answer.
   * :param figure: The figure, with index and end in that text.
   * :param rule: The working rule the figure is from.
   * :return: True when the figure stands in its rule's context.
   */
  static ruleContext(text, figure, rule) {
    const before = text.slice(0, figure.index).split(MemberAnswer.SENTENCE_END).at(-1);
    const afterAll = text.slice(figure.end);
    const stop = MemberAnswer.SENTENCE_END.exec(afterAll);
    const after = stop ? afterAll.slice(0, stop.index) : afterAll;
    const window = [
      ...MemberAnswer.plainWords(before).slice(-MemberAnswer.RULE_WINDOW),
      ...MemberAnswer.plainWords(after).slice(0, MemberAnswer.RULE_WINDOW),
    ];
    if (figure.type === "hours" && MemberAnswer.leastHours(text.slice(figure.index, figure.end), after, rule)) {
      return true;
    }
    const wanted = MemberAnswer.ruleWords(rule);
    const found = new Set();
    for (const word of window) {
      const stem = MemberAnswer.stem(word);
      if (wanted.has(stem)) {
        found.add(stem);
      }
    }
    let count = found.size;
    const ruleWords = MemberAnswer.plainWords(rule);
    const near = [
      ...MemberAnswer.plainWords(before.split(MemberAnswer.CLAUSE_END).at(-1)).slice(-MemberAnswer.BOUND_NEAR),
      ...MemberAnswer.plainWords(after.split(MemberAnswer.CLAUSE_END)[0]).slice(0, MemberAnswer.BOUND_NEAR),
    ];
    for (const bound of MemberAnswer.BOUNDS) {
      if (ruleWords.some((word) => bound.has(word)) && near.some((word) => bound.has(word))) {
        count += 2;
        break;
      }
    }
    return count >= MemberAnswer.RULE_WORDS_NEEDED;
  }

  /**
   * Say whether a number of hours is written as the least a rule allows: "a 20-hour-or-more
   * project" (BOUND_JOINED) or "the 20-hour rule" (BOUND_NAMED), for a rule that states a
   * lower bound and nothing else ("no more than 20 hours a week" is not one).
   *
   * :param said: The figure as written, "20-hour".
   * :param after: The rest of its sentence.
   * :param rule: The working rule the figure is from.
   * :return: True when it is.
   */
  static leastHours(said, after, rule) {
    const written = MemberAnswer.BOUND_JOINED.test(after) || (/hour$/.test(said) && MemberAnswer.BOUND_NAMED.test(after));
    if (!written || MemberAnswer.NEGATION.test(MemberAnswer.normalize(rule))) {
      return false;
    }
    const words = MemberAnswer.plainWords(rule);
    return words.some((word) => MemberAnswer.BOUNDS[0].has(word)) && !words.some((word) => MemberAnswer.BOUNDS[1].has(word));
  }

  /**
   * Say whether a figure the site's quotes did not give is one of the member's working
   * rules' figures, written in that rule's context (ruleContext()).
   *
   * :param text: The normalized answer.
   * :param figure: The figure: {type, index, end} and its value (cents and currencies,
   *   hours, or value for a percentage).
   * :param site: The site's figures, from siteFigures().
   * :return: True when it is.
   */
  static ruleFigure(text, figure, site) {
    return (site.ruleFigures || []).some((entry) => {
      if (entry.type !== figure.type) {
        return false;
      }
      const same = (entry.type === "money" && entry.cents === figure.cents && figure.currencies.includes(entry.currency))
        || (entry.type === "hours" && entry.hours === figure.hours)
        || (entry.type === "percent" && entry.value === figure.value);
      return same && MemberAnswer.ruleContext(text, figure, entry.rule);
    });
  }

  /**
   * Check every figure in an answer against the figures the member's site gave. Quoted
   * rules are not checked as figures (protocol section 3): the text of each working rule
   * from the member's own site is removed from the answer first, so "I take projects of
   * 20 hours or more." is the owner's words, not a quote of 20 hours. A figure from a
   * working rule written in other words counts only in that rule's context
   * (ruleFigure()).
   *
   * No agent negotiates: then every price concession left in the text ("10% off", "for
   * free", "waive") must be one the member's site states, of the same kind and, when the
   * answer gives one, the same percentage; and every other percentage that could be a
   * price must be one the site gave. A payment share ("30% upfront") is no price but a term
   * of the deal: it must be one the site states, or what is left beside one ("the other 50%
   * on delivery").
   *
   * Last, every other number is checked (docs/08, section 3, "Every other number is checked
   * too"): answer-numbers.js reads the ones with no known shape, in digits and in words, with
   * the words around them.
   *
   * :param text: The agent's answer.
   * :param site: The site's figures, from siteFigures().
   * :param rules: The member's working rules found in the answer, from rulesQuoted(): the
   *   rule's text, matched ignoring case, quote marks and its closing period.
   * :param echoes: Texts the agent may repeat word for word without offering anything,
   *   such as the sentence it was sent and the board's labels ("Free trial page"). They
   *   are removed like quoted rules.
   * :return: The mismatches, each {type, said, site}: what the answer says and what the
   *   site gave for that type, written by code, with stated: true when the site list is
   *   not from a quote (listing()). type is "money", "hours", "date",
   *   "percent", "concession", "count" (days, weeks, rounds of revisions and the like) or
   *   "number" (one with no unit). Empty when the answer agrees.
   */
  static mismatches(text, site, rules, echoes = []) {
    return MemberAnswer.differences(text, site, rules, echoes).filter((entry) => entry.type !== "weekday");
  }

  /**
   * Find the dates in an answer that the site gave and the agent wrote with another day's name
   * (weekdaySlip()). The date is right, so the answer stands (docs/08, section 3: "A right date
   * with the wrong weekday still passes"); the card says so under the verdict, so it does not
   * pass without a word. Never a reason to reject, and never in place of one.
   *
   * The parameters are those of mismatches().
   *
   * :return: The slips, each {said, day, bySite}: the date as the agent wrote it, the same date
   *   with its own day, and false when none of the site's quotes gave that date back, only the
   *   request did. One written twice is given once. Empty when every day is right.
   */
  static weekdaySlips(text, site, rules, echoes = []) {
    return MemberAnswer.differences(text, site, rules, echoes)
      .filter((entry, index, all) => entry.type === "weekday" && all.findIndex((other) => other.type === "weekday" && other.said === entry.said) === index)
      .map(({said, day, bySite}) => ({said: said, day: day, bySite: bySite}));
  }

  /**
   * Read every difference between an answer and its site: what mismatches() returns, and the
   * right dates with another day's name (weekdaySlips()), as type "weekday".
   *
   * The parameters are those of mismatches().
   *
   * :return: The differences, in the order they are found.
   */
  static differences(text, site, rules, echoes) {
    // The text as the agent wrote it, and as the visitor reads it (plainText(): a table row
    // is a sentence with its column names, "Hours: 28"). A figure in either is checked, so
    // neither a table nor a label hides one.
    const prepare = (source) => {
      let prepared = MemberAnswer.normalize(source);
      for (const rule of rules) {
        prepared = prepared.split(MemberAnswer.ruleCore(rule)).join(" ");
      }
      for (const echo of echoes) {
        const core = typeof echo === "string" ? MemberAnswer.ruleCore(echo) : "";
        if (core.length >= 4) {
          prepared = prepared.split(core).join(" ");
        }
      }
      // Normalized again, so the positions figuresIn() and offersIn() give are in it.
      return MemberAnswer.normalize(prepared);
    };
    const scan = prepare(text);
    const read = prepare(MemberAnswer.plainText(String(text)));
    const fromRules = site.ruleFigures || [];
    const found = [];
    MemberAnswer.figureMismatches(scan, site, fromRules, found);
    const said = new Set(found.map((entry) => `${entry.type}: ${entry.said}`));
    const more = [];
    MemberAnswer.figureMismatches(read, site, fromRules, more);
    found.push(...more.filter((entry) => !said.has(`${entry.type}: ${entry.said}`)));
    MemberAnswer.offerMismatches(scan, site, fromRules, found);
    MemberAnswer.otherMismatches(read, site, fromRules, found);
    // The checks compare dates written one way; the card quotes the agent's own words, each time
    // as it is written there.
    return found.map(({date, ...entry}, index) => {
      if (!date) {
        return entry;
      }
      const before = found.slice(0, index).filter((other) => other.type === entry.type && other.said === entry.said).length;
      return {...entry, said: entry.said.replace(MemberAnswer.dateSaid(date), () => MemberAnswer.dateWritten(text, date, before))};
    });
  }

  /**
   * Add to found every concession, share of a payment and other percentage in a text that the
   * site does not state.
   *
   * :param scan: The normalized text.
   * :param site: The site's figures, from siteFigures().
   * :param fromRules: The figures of the site's working rules.
   * :param found: The mismatches so far, which this adds to.
   */
  static offerMismatches(scan, site, fromRules, found) {
    const percents = site.percents || [];
    const stated = site.offers || [];
    const shares = site.numbers ? site.numbers.shares : [];
    for (const offer of MemberAnswer.offersIn(scan)) {
      if (offer.type === "payment") {
        if (!shares.includes(offer.value)) {
          found.push({
            type: "percent",
            said: {33.3: "a third", 66.7: "two thirds"}[offer.value] || offer.said,
            ...MemberAnswer.listing([], shares.map((value) => `${value}%`)),
          });
        }
      } else if (offer.type === "percent") {
        const none = offer.value === 0 && site.numbers && site.numbers.noRush;
        if (!none && !percents.includes(offer.value) && !MemberAnswer.ruleFigure(scan, {type: "percent", value: offer.value, index: offer.index, end: offer.end}, site)) {
          const listed = [...percents, ...fromRules.filter((entry) => entry.type === "percent").map((entry) => entry.value)];
          found.push({
            type: "percent",
            said: offer.said,
            ...MemberAnswer.listing(site.quoted.percents.map((value) => `${value}%`), listed.map((value) => `${value}%`)),
          });
        }
      } else if (!stated.some((entry) => entry.kind === offer.kind && (offer.value === null || entry.value === offer.value))) {
        found.push({
          type: "concession",
          said: offer.said,
          site: MemberAnswer.unique(stated.map((entry) => entry.said)),
        });
      }
    }
  }

  /**
   * Check every other number (docs/08, section 3, "Every other number is checked too"): read
   * the text again with its numbers written one way (AnswerNumbers.spelledOut()), through the
   * same checks as before, then look up each number that is still left by the words around
   * it. Only what the checks before did not find is added.
   *
   * :param read: The normalized answer as the visitor reads it (plainText()), without the
   *   quoted rules, the request and the labels.
   * :param site: The site's figures, from siteFigures().
   * :param fromRules: The figures of the site's working rules.
   * :param found: The mismatches so far, which this adds to.
   */
  static otherMismatches(read, site, fromRules, found) {
    if (!site.numbers) {
      return;
    }
    const known = site.numbers;
    const first = {
      figures: site,
      dateFigure: MemberAnswer.dateFigure,
      dateKnown: MemberAnswer.dateKnown,
      negated: MemberAnswer.negated,
      ruleFigure: (figure) => MemberAnswer.ruleFigure(text, figure, site),
    };
    const more = [];
    const dates = site.quoted.dates.map(Figures.dayText);
    const undated = AnswerNumbers.dates(AnswerNumbers.spelledOut(read), known, first);
    // Normalized again, so the positions figuresIn() and offersIn() give are in it.
    const text = MemberAnswer.normalize(undated.text);
    for (const entry of undated.found) {
      more.push({type: "date", said: entry.said, ...MemberAnswer.listing(dates, [])});
    }
    MemberAnswer.figureMismatches(text, site, fromRules, more);
    MemberAnswer.offerMismatches(text, site, fromRules, more);
    for (const term of AnswerNumbers.terms(text, known, first)) {
      more.push({type: term.type, said: term.said, ...(term.unit === null ? {site: []} : MemberAnswer.listing(...AnswerNumbers.listed(term.unit, known, site)))});
    }
    const figures = MemberAnswer.figuresIn(text);
    for (const figure of AnswerNumbers.wrongRole(figures, text, known, first)) {
      more.push({
        type: "date",
        said: `${MemberAnswer.dateSaid(figure.dates[0])} as the finish`,
        date: figure.dates[0],
        ...MemberAnswer.listing(known.finishes.map(Figures.dayText), []),
      });
    }
    // What is read goes; every number still there is looked up.
    let rest = text;
    for (const span of [...figures, ...[...rest.matchAll(MemberAnswer.PERCENT)].map((match) => ({index: match.index, end: match.index + match[0].length}))]) {
      rest = MemberAnswer.blank(rest, {index: span.index, 0: rest.slice(span.index, span.end)});
    }
    for (const entry of AnswerNumbers.scan(rest, text)) {
      if (!AnswerNumbers.known(entry, text, known, first)) {
        more.push({
          type: entry.unit === "money" || entry.unit === "hours" || entry.unit === "percent" ? entry.unit : (entry.unit === null ? "number" : "count"),
          said: `${entry.said}${entry.unit === "percent" ? "%" : (entry.noun ? ` ${entry.noun}` : "")}`,
          ...MemberAnswer.listing(...AnswerNumbers.listed(entry.unit, known, site)),
        });
      }
    }
    // The second reading says a concession in other words ("10 percent off"): one is enough.
    const conceded = found.some((entry) => entry.type === "concession");
    const said = new Set(found.map((entry) => `${entry.type}: ${entry.said}`));
    for (const entry of more) {
      entry.said = entry.said.replaceAll(AnswerNumbers.MARK, "");
      const key = `${entry.type}: ${entry.said}`;
      if (!said.has(key) && !(conceded && entry.type === "concession")) {
        said.add(key);
        found.push(entry);
      }
    }
  }

  /**
   * Add to found every figure of money, hours or date in a text that the site did not give, and
   * every date it did give that has another day's name, as type "weekday".
   *
   * :param scan: The normalized text.
   * :param site: The site's figures, from siteFigures().
   * :param fromRules: The figures of the site's working rules.
   * :param found: The mismatches so far, which this adds to.
   */
  static figureMismatches(scan, site, fromRules, found) {
    for (const figure of MemberAnswer.figuresIn(scan)) {
      if (figure.type === "money") {
        const known = site.money.some((entry) => entry.cents === figure.cents && figure.currencies.includes(entry.currency))
          // "$0 rush surcharge", where the site charges none.
          || (figure.cents === 0 && site.numbers && site.numbers.noRush && /\b(?:rush|surcharge)\b/.test(MemberAnswer.words(scan.slice(figure.end), 3, false)));
        if (!known && !MemberAnswer.ruleFigure(scan, figure, site) && !(site.numbers && AnswerNumbers.shareKnown(scan, figure, site.numbers, site.money))) {
          const write = (entry) => Figures.money(entry.cents, entry.currency);
          found.push({
            type: "money",
            said: Figures.money(figure.cents, figure.currencies[0]),
            ...MemberAnswer.listing(site.quoted.money.map(write), fromRules.filter((entry) => entry.type === "money").map(write)),
          });
        }
      } else if (figure.type === "hours") {
        if (!site.hours.includes(figure.hours) && !MemberAnswer.ruleFigure(scan, figure, site) && !(site.numbers && AnswerNumbers.paceKnown(scan, figure, site.numbers))) {
          const ruled = fromRules.filter((entry) => entry.type === "hours").map((entry) => entry.hours);
          found.push({
            type: "hours",
            said: Figures.hours(figure.hours),
            ...MemberAnswer.listing(site.quoted.hours.map(Figures.hours), ruled.map(Figures.hours)),
          });
        }
      } else if (!MemberAnswer.dateKnown(figure.dates, site.dates)) {
        found.push({
          type: "date",
          said: MemberAnswer.dateSaid(figure.dates[0]),
          date: figure.dates[0],
          ...MemberAnswer.listing(site.quoted.dates.map(Figures.dayText), []),
        });
      } else {
        const slip = MemberAnswer.weekdaySlip(scan, figure);
        if (slip !== null) {
          // Not a mismatch: mismatches() leaves it out, and weekdaySlips() gives it.
          found.push({type: "weekday", said: slip.said, day: Figures.dayText(slip.date), bySite: site.datesBack.includes(slip.date)});
        }
      }
    }
  }

  /**
   * A date the site gave, written with another day's name: "Wed, Jan 21, 2027" where the site
   * says "Thu, Jan 21, 2027" (QA 12/24 on production: 3 of 6 real answers). Read only
   * for a date with its year, since the year decides the weekday, and for a day's name right
   * before it ("Wednesday, 21 January 2027") or in brackets right after it ("2027-01-21 (Wed)").
   * The end of a week's range is no name of this day: "I work Mon-Fri, Jan 4, 2027 is free".
   *
   * :param scan: The normalized text.
   * :param figure: The date: {dates, index, end}.
   * :return: {said, date}: the date with the day the answer wrote, and the date itself as
   *   YYYY-MM-DD; or null when the day is right, or none is written.
   */
  static weekdaySlip(scan, figure) {
    const day = figure.dates[0];
    const named = day.year === null ? null : MemberAnswer.weekdayBeside(scan, figure);
    if (named === null) {
      return null;
    }
    const wrote = AnswerNumbers.WEEKDAYS.findIndex((name) => name.startsWith(named.name.slice(0, 3)));
    const date = `${day.year}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
    if (wrote === Figures.toDate(date).getUTCDay()) {
      return null;
    }
    const name = AnswerNumbers.WEEKDAYS[wrote].slice(0, 3);
    return {said: Figures.dayText(date).replace(/^\w+/, name.charAt(0).toUpperCase() + name.slice(1)), date: date};
  }

  /**
   * The day's name written with a date: right before it, or in brackets right after it; not
   * the end of a week's range.
   *
   * :param scan: The normalized text.
   * :param figure: The date: {index, end}.
   * :return: {name, from, to}: the name, and where it and the date stand together; or null.
   */
  static weekdayBeside(scan, figure) {
    const before = AnswerNumbers.once`\\b(${AnswerNumbers.WEEKDAY}),?\\s*\\(?(?:the )?$`.exec(scan.slice(0, figure.index));
    const after = AnswerNumbers.once`^\\s*\\((${AnswerNumbers.WEEKDAY})\\)`.exec(scan.slice(figure.end));
    if (before === null ? after === null : AnswerNumbers.once`\\b${AnswerNumbers.WEEKDAY}\\s*(?:-|–|—|/|&|,|\\b(?:to|through|thru|till|until|and|or)\\b)\\s*$`.test(scan.slice(0, before.index))) {
      return null;
    }
    if (before === null) {
      return {name: after[1], from: figure.index, to: figure.end + after[0].length};
    }
    // "Wednesday (Jan 22, 2027)" ends with its bracket.
    return {name: before[1], from: before.index, to: figure.end + (before[0].includes("(") && scan[figure.end] === ")" ? 1 : 0)};
  }

  /**
   * A date an answer gave, in the agent's own letters, for the card's "Their agent wrote ...":
   * "Wed, Jan 22, 2027" stays so, though that day is a Friday (QA 12/24, S5: the card said the
   * agent wrote "Fri, Jan 22, 2027"). A date written in words is looked for in the shortest run
   * of words that says it.
   *
   * :param text: The agent's answer.
   * :param date: The date as it was read: {month, day, year}.
   * :param before: How often the same date stands before this one, when it is there again.
   * :return: The words; when they cannot be found, the date with no day's name.
   */
  static dateWritten(text, date, before = 0) {
    const same = (figure) => figure.type === "date" && ["month", "day", "year"].every((part) => figure.dates[0][part] === date[part]);
    for (const source of [MemberAnswer.plainText(String(text)), String(text)]) {
      // The same characters as the normalized text, in the agent's own case.
      const shown = source.replace(/\s+/g, " ").trim();
      const scan = MemberAnswer.normalize(shown);
      const all = scan.length === shown.length ? MemberAnswer.figuresIn(scan).filter(same).sort((a, b) => a.index - b.index) : [];
      const at = all[before] || all[0] || (scan.length === shown.length ? MemberAnswer.dateInWords(scan, same) : null);
      if (at) {
        const {from, to} = MemberAnswer.weekdayBeside(scan, at) || {from: at.index, to: at.end};
        return shown.slice(from, to).replace(/[*_`]+/g, "");
      }
    }
    return MemberAnswer.dateSaid(date).replace(/^\w+, /, "");
  }

  /**
   * Find a date written in words ("the twenty-second of January 2027"): the shortest run of
   * words that the second reading (AnswerNumbers.spelledOut()) reads as that one date.
   *
   * :param scan: The normalized text.
   * :param same: Tells whether a figure is the date.
   * :return: {index, end}, or null.
   */
  static dateInWords(scan, same) {
    const words = [...scan.matchAll(/[^\s"'(),;:!?]+/g)];
    for (let size = 2; size <= 7; size += 1) {
      for (let first = 0; first + size <= words.length; first += 1) {
        const last = words[first + size - 1];
        const [index, end] = [words[first].index, last.index + last[0].replace(/\.+$/, "").length];
        const figures = MemberAnswer.figuresIn(AnswerNumbers.spelledOut(scan.slice(index, end)));
        if (figures.length === 1 && same(figures[0])) {
          return {index: index, end: end};
        }
      }
    }
    return null;
  }

  /**
   * Write a date an answer gave one way, so two readings of it are the same.
   *
   * :param date: One reading: {month, day, year}, year null when the answer gave none.
   * :return: The text.
   */
  static dateSaid(date) {
    return date.year === null
      ? `${Figures.MONTH_NAMES[date.month - 1]} ${date.day}`
      : Figures.dayText(`${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`);
  }

  /**
   * Say whether any reading of a date is one of the site's dates. A date written without
   * a year matches on its month and day.
   *
   * :param readings: The date's readings, each {month, day, year}.
   * :param dates: The site's dates as YYYY-MM-DD.
   * :return: True when one reading is a site date.
   */
  static dateKnown(readings, dates) {
    for (const reading of readings) {
      for (const iso of dates) {
        const [year, month, day] = iso.split("-").map(Number);
        if (reading.month === month && reading.day === day && (reading.year === null || reading.year === year)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Drop repeated texts, keeping the first four.
   *
   * :param texts: The texts.
   * :return: The distinct texts, in order.
   */
  static unique(texts) {
    return [...new Set(texts)].slice(0, 4);
  }
}
