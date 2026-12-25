// Reads which language the visitor wants the words of their work in, out of their own words
// ("in English", "for our French customers"), and puts it at the end of the copy and
// translation packages' labels, so every member asked about them is asked about that language
// (QA 12/24: a member who writes Japanese took the copy of an English site, up to a signed
// deal, because the question named no language). Code reads it, never a model. When the words
// name no language for a package, or two that do not agree, nothing is added: the member's
// agent then answers from the member's own rules. Once a card has asked which language the words
// should be in, what the visitor writes next is read as its answer (reply()): "Write it in
// English, please.", "we need Portuguese actually". And it takes that language off the design's and
// the build's labels as the splitter writes them (take()): "Japanese landing page design" made a
// designer's agent say who has to bring the Japanese text, which the copy package holds (12/25).
// README.md, "The language of the words", has the rules, and tests/asked-language.test.mjs has a
// case for each.
// This file has no page code, so the tests load it alone.

import { Languages } from "./languages.js";
import { MemberRules } from "./member-rules.js";
import { Packages } from "./packages.js";
import { VisitorWords } from "./visitor-words.js";

/**
 * The language the visitor's words name, and the labels that carry it.
 */
export class AskedLanguage {
  /**
   * The kinds whose work is words in a language.
   */
  static KINDS = ["copy", "translation"];

  /**
   * The kinds whose work is the page those words stand on: their labels name no language (take()).
   */
  static PAGE_WORK = ["design", "frontend"];

  /**
   * The most texts of the visitor's kept after the request's own.
   */
  static MAX_TEXTS = 24;

  /**
   * The parts of the patterns below. MANNER may stand before a language ("in plain English");
   * after "in English" the text ends or goes on with punctuation or one of NEXT, so "in French
   * restaurants" and "in English-speaking countries" name no language for the work, and neither
   * does "in English or French", which leaves it open.
   */
  static MANNER = "(?:(?:the|both|plain|simple|clear|good|natural|fluent|native|proper|correct|british|american|us|uk|brazilian|european|latin american|simplified|traditional)\\s+)*";
  static NEXT = `(?!\\s*(?:,|/|&|\\+|\\band\\b|\\bor\\b)\\s*(?:(?:and|or)\\s+)?(?:in\\s+)?${Languages.NAME})(?=\\s*(?:$|[.,;:!?()\\[\\]"'\\u2013\\u2014&+]|-\\s|(?:language|and|but|for|with|by|on|of|to|from|at|in|please|only|too|also|as|so|that|which|because|since|while|before|until|ready|live|due|within|is|are|ideally|preferably|first|then|we|i|our|my|the|a|an|not|no|if|when|plus)\\b))`;

  /**
   * What a page's copy is for: a page to build (Packages.PAGE_WORDS), and the plainer words a
   * visitor uses for one, "a page for my bakery", "an online shop", "a blog". "A one-page flyer"
   * is a flyer. They count for the language only: which requests build a page is not theirs to say.
   */
  static PAGES = `(?:${Packages.PAGE_WORDS}|pages?(?!\\s+(?:flyers?|leaflets?|brochures?|letters?|documents?|pdfs?|menus?)\\b)|(?:online|web|e)[\\s-]?(?:shops?|stores?)|web[\\s-]?apps?|blogs?|portfolios?)`;

  /**
   * Things written in a language, right after its name: "French copy", "an English version".
   */
  static WRITTEN = "(?:copy|copywriting|texts?|words|wording|content|versions?|translations?|captions?|subtitles|newsletters?|brochures?|leaflets?|flyers?)(?!\\s+(?:machines?|shops?|agenc(?:y|ies)|studios?|houses?|bureaus?|writers?|editors?|services?)\\b)";

  /**
   * The people work is for, whose language it should then be in.
   */
  static PEOPLE = "(?:customers?|clients?|audiences?|readers?|users?|visitors?|markets?|guests?|tourists?|travell?ers?|speakers?|people|buyers?|shoppers?|families|community)";

  /**
   * How the visitor names the language of the result, each with the language or languages as
   * its first group: "in English"; "translated into French"; "French copy", "a German
   * landing page"; "English." or "Language: English" as an answer of its own; "English and
   * Portuguese if possible"; "the copy: English", "in our language, Portuguese".
   */
  static FORMS = [
    `\\bin\\s+${AskedLanguage.MANNER}(${Languages.LIST})${AskedLanguage.NEXT}`,
    `\\binto\\s+${AskedLanguage.MANNER}(${Languages.LIST})${AskedLanguage.NEXT}`,
    `\\b(?:translat\\w*|locali[sz]\\w*|${Languages.NAME})(?:\\s+(?!into\\b)[\\w'-]+){0,8}?\\s+to\\s+${AskedLanguage.MANNER}(${Languages.LIST})`,
    `(?<![\\w-])(${Languages.LIST})(?:[- ]language)?\\s+(?:(?:one-page|single-page|small|simple|short|new)\\s+)*(?:${AskedLanguage.PAGES}|${AskedLanguage.WRITTEN})\\b`,
    `(?:^|[.!?\\n(])\\s*(?:(?:just|only|yes|ok|okay|please|it's|sorry|actually|and)[\\s,]+)*(${Languages.LIST})(?=\\s*(?:please|only|is fine|is good|works)?\\s*(?:$|[.,;!?\\n)]))${AskedLanguage.NEXT}`,
    `\\blanguages?\\s*(?:is|are|:|-)?\\s*(${Languages.LIST})${AskedLanguage.NEXT}`,
    `(?<=,\\s*)(?:just|only)\\s+(${Languages.LIST})(?=\\s*(?:please)?\\s*(?:$|[.,;!?\\n)]))`,
    `(?:^|[.!?;\\n(-]|(?<!${Languages.NAME}\\s*),)\\s*(?:(?:and|so|ideally|preferably|both)[\\s,]+)*(${Languages.LIST})\\s+(?:if\\s+(?:possible|you\\s+can|that\\s+works|it\\s+(?:works|fits))|both|ideally|preferably)\\b`,
    `\\b(?:copy|texts?|words|wording|content|our\\s+(?:own\\s+)?language)\\s*[:,]\\s*(${Languages.LIST})${AskedLanguage.NEXT}`,
  ];

  /**
   * The words of a design's or a build's label that only say what the work is.
   */
  static PAGE_LABEL = `(?:${AskedLanguage.PAGES}|(?:one|single)-page|(?:visual|ui|ux|responsive)|design|build|development|front-?end)`;

  /**
   * Where the splitter puts the language of a page's words on the label of its design or build, each
   * with the language as the group "name": first, or right after "one-page", and before the page or
   * site word ("Japanese landing page design", "Gym one-page English site build", with what stands
   * between as the group "between"), at the end after the work ("Website build in English"), and in
   * brackets after it ("Site design (French)").
   */
  static ON_PAGE_WORK = [
    `(?<=^|(?:^|\\s)(?:one|single)-page\\s+)(?<name>${Languages.NAME})(?:[- ]language)?\\s+(?<between>(?:[\\p{L}'-]+\\s+){0,4}?)(?=${AskedLanguage.PAGES}\\b)`,
    `(?<=\\b${AskedLanguage.PAGE_LABEL})\\s+in\\s+(?<name>${Languages.NAME})$`,
    `(?<=\\b${AskedLanguage.PAGE_LABEL})\\s*\\((?:in\\s+)?(?<name>${Languages.NAME})\\)`,
  ];

  /**
   * The same through the people the work is for. Read only when no words above name one.
   */
  static PEOPLE_FORMS = [
    `\\bfor\\s+(?:(?:our|my|the|all|mostly|mainly|local|new|young|older)\\s+)*(${Languages.LIST})(?:[- ]speaking)?\\s+${AskedLanguage.PEOPLE}\\b`,
    `\\b${AskedLanguage.PEOPLE}\\s+(?:(?:who|that)\\s+)?(?:(?:all|mostly|mainly|only)\\s+)?speak\\s+(${Languages.LIST})${AskedLanguage.NEXT}`,
  ];

  /**
   * Words right before a language that make it something else than the language asked for:
   * "not in French", "from English", "our Japanese website", which is there already.
   */
  static NOT_WANTED = /(?:\b(?:not|never|no|without|except|from|instead of|rather than)|n't)\s+(?:(?!only\b|just\b)[\w']+\s+){0,3}$/i;
  static THEIRS = /\b(?:our|my|your|their|his|her|its|the|this|that|existing|current|old|have|has|got)\s+(?:[\w'-]+\s+)?$/i;
  static ALREADY = /\b(?:already|currently|existing)\b|\b(?:we|i|they)(?:'ve|\s+have|\s+has)(?!\s+to\b)\b|\b(?:which|that)\s+(?:is|are)\b|\b(?:our|my|the|their)\s+(?:[\w'-]+\s+){1,4}(?:is|are|was|were|comes?)\s+(?:(?:all|only|both|mostly|written)\s+)*$/i;

  /**
   * What the work is for or about may have a language of its own: it is done in one ("a site for
   * teaching in English") or written in one ("a page for a book in French", "a page for a German
   * newsletter"). Neither says which language the page is in.
   */
  static DONE_IN = /\b(?:for|about|of)\s+(?!(?:wedding|clothing|building|spring|morning|evening|painting|everything|anything|something)s?\b)[a-z]+ing(?:\s+[\w'-]+){0,2}\s+$/i;
  static HAS_ITS_OWN = /\b(?:for|about|on|of)\s+(?:(?:an?|the|our|my)\s+)?(?:[\w'-]+\s+){0,2}(?:books?|novels?|poems?|films?|movies?|plays?|songs?|podcasts?|magazines?|newsletters?|courses?|class(?:es)?|lessons?)\s+(?:(?:written|published|made|sung|recorded)\s+)?$/i;
  static FOR_IT = /\b(?:for|about|on)\s+(?:(?:an?|the|our|my)\s+)?$/i;

  /**
   * Where one piece of work ends and the next starts.
   */
  static BREAK = /[.;!?\n]|,|\s(?:and|but|plus|with|as well as)\s|\s[\u2013\u2014-]\s/g;

  /**
   * How a piece of its own starts. What starts otherwise after a comma or "and" goes on with
   * the piece before: "a site for my bakery and cafe in English".
   */
  static STARTS = /^\s*(?:an?|the|our|my|your|their|this|one|two|three|some|we|i|it|all|everything|please|also|in|into|for|live|ready|due|by|translate|write|build|make|design|\d+)\b/i;

  /**
   * Words that name no piece of work, so "in English, please" or "we need it all in English"
   * is said of everything.
   */
  static PLAIN = new Set("the and but into this that all everything whole thing you our need needs needed want wants would like love write read readable say said use change switch keep put new please thanks thank okay yes hello hey just only also actually instead sorry both must should has have can could will made make done language languages work job project result everyone everybody not now here sure then too well let's lets with for from preferably ideally possible live ready due before after soon asap within week weeks day days month months end one two three four five six seven eight nine ten january february march april may june july august september october november december it's speaking speak written writing customers customer clients client audience audiences readers users visitors market markets guests tourists travellers travelers speakers people buyers shoppers families community".split(" "));

  /**
   * An answer to a card's question about the language (reply()). It names several with "or" too;
   * AFTER is what may follow a language that is asked for, so "French pastries" is none; the
   * rest name one for something else: what a language is not (NOT_THIS), who or what is of it
   * (IS_ONE, SPEAKS), what they have (HAVE_IT), work that is no copy or translation (OTHER_WORK).
   */
  static ANY = `${Languages.NAME}(?:(?:\\s*,\\s*(?:(?:and|or)\\s+)?|\\s+(?:and|or)\\s+(?:also\\s+|maybe\\s+)?|\\s*[&+/]\\s*)(?:in\\s+)?${Languages.NAME})*`;
  static AFTER = `^(?:\\s*(?:$|[.,;:!?()\\[\\]"'\\u2013\\u2014&+/]|-\\s|-speaking\\b|-language\\b)|\\s+(?:please|pls|plz|only|too|also|instead|rather|actually|again|now|first|then|here|language|speaking|speakers?|writers?|copywriters?|one|ones|is|are|was|it|we|i|you|that|this|which|would|will|should|must|can|could|works?|sounds|makes\\s+sense|if|for|with|and|or|but|not|as|by|on|in|at|to|so|because|since|when|though|thanks|thank|thx|ty|ok|okay|fine|possible|best|preferably|ideally|of\\s+course|${AskedLanguage.PEOPLE}|${AskedLanguage.WRITTEN}|${AskedLanguage.PAGES})\\b)`;
  static NOT_THIS = /^\s*(?:language\s+)?(?:(?:is|are|was|would\s+be|will\s+be|does|do|did|can|could|will)\s*(?:not\b|n't|no\s|wrong|useless|a\s+(?:mistake|problem))|(?:won't|wouldn't|can't|couldn't)\b)/i;
  static IS_ONE = /\b(?:i'm|i\s+am|we're|we\s+are|he's|she's|(?:he|she|aiko)\s+is)\s+(?:an?\s+|all\s+|both\s+)?$|^\W*(?:is|are)\s+[\w']+\s+$/i;
  static SPEAKS = /\b(?:you|he|she|they|aiko)\s+(?:only\s+|also\s+)?(?:speak|write|know|understand|read)s?\s+$/i;
  static ASKS_IF = /^\W*(?:does|do|can|could|would|will)\s+(?:you|he|she|they|aiko)\b(?!.*\bspeak)/i;
  static IS_THERE = /^\s*(?:language\s+)?(?:text|copy|words|wording|version|translation|content)?\s*(?:is|are|was|were)\s+(?:\w+\s+)?(?:ready|done|finished|attached|written|here|there|below|on\s+(?:our|my|the))\b/i;
  static HAVE_IT = /\b(?:already|currently|existing|current|old)\b|(?<!\b(?:can|could|may|should|must)\s)\b(?:we|i|they)(?:'ve|\s+have)(?!\s+to\b)|\b(?:our|my|your|their|his|her)\s+$/i;
  static OTHER_WORK = /\b(?:logos?|posters?|videos?|explainers?|banners?|stickers?|emails?|notices?|cards?|drawings?|illustrations?)\b/i;

  /**
   * Words of a label that do not tell which piece it names.
   */
  static GENERIC = new Set("copy copywriting text texts words wording content writing translation translated version the and for our your with".split(" "));

  /**
   * Start with nothing read.
   */
  constructor() {
    // The request as last heard, and the visitor's texts it is read with, oldest first: the
    // one that holds the request, and what they wrote after it. One written while a card asked for
    // a language is {text, answers}, with the languages it answers by kind (answered()).
    this.request = "";
    this.texts = [];
    // How many of their chat messages were read (VisitorWords.since()).
    this.mark = 0;
    // By kind, the end this code put on its label, so a later wish can take its place, and the
    // languages read for it last, so words that change nothing leave the visitor's edit alone.
    this.tails = {};
    this.names = {};
    // The labels the visitor wrote in the page's own form, in VisitorWords.normal()'s spelling.
    this.typed = new Set();
  }

  /**
   * Note a label the visitor wrote in the page's own form: it stays theirs, word for word, when the
   * assistant records the list again with it (take()).
   *
   * :param label: The label.
   */
  wrote(label) {
    this.typed.add(VisitorWords.normal(label));
  }

  /**
   * Take in what the visitor wrote in the chat since the last time, and the request on the
   * board. A new request starts over: what was said before it was about something else.
   *
   * :param request: The board's request, or "".
   * :param asked: The packages whose card asks for a language now (App.languageAsked()).
   */
  hear(request, asked = {}) {
    const fresh = VisitorWords.since(this.mark).map((text) => AskedLanguage.answered(text, asked));
    this.mark = VisitorWords.count;
    this.texts.push(...fresh);
    if (request !== this.request) {
      const at = request ? this.texts.findLastIndex((text) => AskedLanguage.holds(text, request)) : -1;
      // An answer that is now a sentence of the request itself is still that answer.
      const kept = this.texts.filter((entry) => entry.answers && !fresh.includes(entry) && AskedLanguage.holds(request, entry.text));
      this.texts = at === -1 ? [request, ...kept, ...fresh] : this.texts.slice(at);
      this.request = request;
    }
    // The request's own text always stays.
    this.texts = [...this.texts.slice(0, 1), ...this.texts.slice(1).slice(-AskedLanguage.MAX_TEXTS)];
  }

  /**
   * Take in a request the visitor changed on the page: it replaces the one before, and is the
   * latest thing they said. What they wrote in the chat meanwhile still counts.
   *
   * :param request: The request as it is now.
   * :param asked: As for hear().
   */
  edited(request, asked = {}) {
    this.texts.push(...VisitorWords.since(this.mark).map((text) => AskedLanguage.answered(text, asked)));
    this.mark = VisitorWords.count;
    this.texts = [...this.texts.filter((text) => !AskedLanguage.holds(text, this.request)), request];
    this.request = request;
  }

  /**
   * Say whether a text has the request in it, whatever its case and spacing.
   */
  static holds(text, request) {
    return VisitorWords.normal(AskedLanguage.textOf(text)).includes(VisitorWords.normal(request));
  }

  /**
   * The words of one kept text.
   */
  static textOf(entry) {
    return typeof entry === "string" ? entry : entry.text;
  }

  /**
   * Read a text written while a card asked for a language as the answer to it.
   *
   * :param text: The visitor's text.
   * :param asked: {kind: {label, language, others}}: the package's label, the language the card
   *   says it comes in, and the labels of the board's other packages.
   * :return: The text itself when no card asks, or {text, answers: {kind: languages}}.
   */
  static answered(text, asked) {
    const kinds = Object.keys(asked);
    if (!kinds.length) {
      return text;
    }
    return {text: text, answers: Object.fromEntries(kinds.map((kind) => [kind, AskedLanguage.reply(text, kind, asked[kind])]))};
  }

  /**
   * Read the language or languages an answer asks for, generously: the card has just asked, so
   * naming a language is enough, unless the words name it for something else (the patterns above).
   * Of two joined by "or" the first is taken, since either will do. The language the card itself
   * said counts only beside another one: alone it changes nothing, and a question about it ("does
   * it have to be Japanese?") is no wish for it.
   *
   * :param text: The answer.
   * :param kind: "copy" or "translation".
   * :param asked: {label, language, others}, from answered().
   * :return: Names from Languages.NAMES, or none.
   */
  static reply(text, kind, asked) {
    const label = Languages.split(asked.label).base;
    const plain = AskedLanguage.read(kind, label, [text]);
    const mine = AskedLanguage.words(label).filter((word) => !AskedLanguage.GENERIC.has(word));
    // The noun of each other package, "logo" of "Bakery logo": the bakery is in every label.
    const theirs = asked.others.map((other) => AskedLanguage.words(other).at(-1) || "").filter((word) => !AskedLanguage.GENERIC.has(word) && !mine.includes(word) && !AskedLanguage.isPage(word));
    let names = [];
    let about = [];
    let joined = false;
    const source = AskedLanguage.flat(text);
    // "Everything in Korean except the logo": what is left out is no part of what the sentence is about.
    for (const sentence of source.replace(/,?\s+(?:except|but\s+not|apart\s+from|other\s+than|but)\s+(?:for\s+)?(?:the|our|my)\s+[\w-]+(?=\s*(?:$|[.,;!?\n]))/gi, "").split(/(?<=[.!?;])\s+|\n+/)) {
      const words = AskedLanguage.words(sentence);
      const own = words.some((word) => mine.includes(word));
      if (/^\W*(?:but\s+)?(?:why|how\s+come|who|whose|when|where)\b/i.test(sentence) || (names.length && /^\W*(?:if\s+not|otherwise|or|failing\s+that)\b/i.test(sentence))
        || (!own && (AskedLanguage.OTHER_WORK.test(sentence) || words.some((word) => theirs.includes(word))))
        || (!own && /\b(?:add|also|extra)\b.*\b(?:of|for)\s+(?:the|our|my|an?)\s/i.test(sentence))) {
        continue;
      }
      const said = AskedLanguage.wished(sentence, mine);
      if (!said.length) {
        continue;
      }
      if (new RegExp(`\\b${AskedLanguage.PEOPLE}\\b[^.,;]*\\b(?:are|is|speak)\\b`, "i").test(sentence)) {
        about = said;
      } else {
        const more = names.length > 0 && /^\W*(?:and|plus)\b|\b(?:too|also|as\s+well)\b/i.test(sentence);
        joined = joined || more;
        names = more ? [...new Set([...names, ...said])] : said;
      }
    }
    // Words the page reads at any time say more exactly which piece they are about.
    const plainly = plain.length > 0 && plain.join() !== asked.language && !joined;
    const read = plainly ? plain : (names.length ? names : about);
    return read.join() === asked.language ? [] : read;
  }

  /**
   * The languages one sentence of an answer asks for.
   *
   * :param sentence: The sentence.
   * :param mine: The words of the package's label.
   * :return: Names from Languages.NAMES, each once.
   */
  static wished(sentence, mine) {
    const names = [];
    const seek = new RegExp(`\\b${AskedLanguage.ANY}`, "gi");
    const after = new RegExp(AskedLanguage.AFTER, "i");
    for (let match = seek.exec(sentence); match !== null; match = seek.exec(sentence)) {
      const clause = sentence.slice(0, match.index).split(new RegExp(`[,;:()\\u2013\\u2014]|\\s-\\s|\\b(?:but|and|so)\\b|\\b(?<=\\bfrom\\s+${Languages.NAME}\\s+)to\\b`, "i")).at(-1);
      const rest = sentence.slice(match.index + match[0].length);
      if (AskedLanguage.NOT_WANTED.test(clause) || /\bthan\s+$/i.test(clause)) {
        // "Not Japanese, English.": what comes after the comma is still to be read.
        const comma = match[0].indexOf(",");
        seek.lastIndex = comma === -1 ? seek.lastIndex : match.index + comma + 1;
        continue;
      }
      const next = AskedLanguage.words(rest)[0];
      const fits = after.test(rest) || (next !== undefined && mine.includes(next) && new RegExp(`^\\s+${next}\\b`, "i").test(rest));
      // "Does she write English?" to a card that asked is a wish; "do you speak English?" is not.
      const others = [AskedLanguage.IS_ONE, AskedLanguage.HAVE_IT, ...(AskedLanguage.ASKS_IF.test(sentence) ? [] : [AskedLanguage.SPEAKS])];
      if (!fits || AskedLanguage.NOT_THIS.test(rest) || AskedLanguage.IS_THERE.test(rest) || /\bhow\s+much\b/i.test(clause) || others.some((form) => form.test(clause))) {
        continue;
      }
      const list = Languages.named(match[0]);
      names.push(...(/\bor\b/i.test(match[0]) ? list.slice(0, 1) : list));
    }
    return [...new Set(names)];
  }

  /**
   * Put the language the visitor named at the end of the copy and translation labels. Side by
   * side, the two share the languages of a request that names several (shared()).
   *
   * :param list: Packages, each {kind, size, label, follows}.
   * :param news: True to change only a label whose language reads otherwise than last time.
   * :param added: With news, the kind just added to the list: its label is new, and of the other
   *   package's label only the end this code wrote.
   * :return: The list; an entry whose label changed is a new object.
   */
  carry(list, news = false, added = null) {
    const read = {};
    for (const item of list) {
      if (AskedLanguage.KINDS.includes(item.kind) && typeof item.label === "string") {
        const written = item.label.trim();
        const tail = this.tails[item.kind];
        const ours = Boolean(tail) && written.endsWith(tail);
        const bare = ours ? written.slice(0, -tail.length) : written;
        const names = AskedLanguage.read(item.kind, bare, this.texts);
        read[item.kind] = {ours: ours, bare: bare, names: names, fresh: !news || item.kind === added || this.names[item.kind] !== names.join()};
        // Two languages said to a card about this package alone say nothing of the other.
        read[item.kind].alone = names.length > 1 && names.join() !== AskedLanguage.read(item.kind, bare, this.texts.filter((text) => !text.answers)).join();
        this.names[item.kind] = names.join();
      }
    }
    const shared = AskedLanguage.shared(read.copy, read.translation);
    return list.map((item) => {
      const entry = read[item.kind];
      if (entry === undefined) {
        return item;
      }
      const {bare, names, ours} = entry;
      if (!entry.fresh && !(shared !== null && (added === null ? read.copy.fresh || read.translation.fresh : ours))) {
        return item;
      }
      const label = AskedLanguage.label(bare, shared === null ? names : shared[item.kind], item.kind);
      this.tails[item.kind] = label !== bare ? Languages.split(label).tail : "";
      return label === item.label ? item : {...item, label: label};
    });
  }

  /**
   * Take the splitter's list for the board: the language of the words goes on the labels of the copy
   * and the translation (carry()), and off those of the design and the build.
   *
   * :param list: As for carry().
   * :return: The list; an entry whose label changed is a new object.
   */
  take(list) {
    const carried = this.carry(list);
    // Only a language that a copy or translation beside it says: with neither on the list, the
    // page's language would be nowhere on the board.
    const said = carried.flatMap((item) => (AskedLanguage.KINDS.includes(item.kind) ? AskedLanguage.says(item.label, item.kind) : []));
    return carried.map((item) => {
      if (!AskedLanguage.PAGE_WORK.includes(item.kind) || typeof item.label !== "string") {
        return item;
      }
      const label = this.typed.has(VisitorWords.normal(item.label)) ? item.label : AskedLanguage.pageLabel(item.label, said, this.texts);
      return label === item.label ? item : {...item, label: label};
    });
  }

  /**
   * Write a design's or a build's label without the language of the page's words: "Japanese landing
   * page design" is "Landing page design". Whether a language is that of the words or of something
   * else is decided by the visitor's own words, and a label that leaves a doubt stays as it is:
   * - the visitor asked for the page's words in that language (read()), so "Thai massage studio
   *   site design" for a site in English stays;
   * - it is the only language the label names, anywhere: a page in two languages is more to design
   *   and to build, and "English Japanese website design" is not a Japanese website;
   * - when other words stand between the language and the page ("English gym site build"), they
   *   nowhere use it for something else (isOtherwise()), so "French bakery site design" for "a site
   *   for our French bakery, in French" stays, and so does a label that names people;
   * - what is left says nothing but the work and the visitor's own words (isLeftWhole()), so
   *   "Simplified Chinese website design" does not become "Simplified website design";
   * - a label with the visitor's own words stays.
   *
   * :param label: The label.
   * :param said: The languages the copy's and the translation's labels say.
   * :param texts: The visitor's texts, as for read().
   * :return: The label.
   */
  static pageLabel(label, said, texts) {
    const [name, ...others] = Languages.named(label);
    if (others.length || !said.includes(name) || !AskedLanguage.read("copy", label, texts).includes(name) || texts.some((text) => AskedLanguage.holds(text, label))) {
      return label;
    }
    let bare = label.trim();
    for (const form of AskedLanguage.ON_PAGE_WORK) {
      bare = bare.replace(new RegExp(form, "giu"), (...match) => {
        const {between = ""} = match.at(-1);
        const leave = between.trim() && (new RegExp(`\\b${AskedLanguage.PEOPLE}\\b`, "i").test(between) || AskedLanguage.isOtherwise(name, texts));
        return leave ? match[0] : between;
      });
    }
    bare = bare.replace(/\s+/g, " ").trim();
    if (bare === label.trim() || !AskedLanguage.isLeftWhole(bare, texts)) {
      return label;
    }
    bare = /^\p{Lu}/u.test(label.trim()) ? bare.charAt(0).toUpperCase() + bare.slice(1) : bare;
    return bare && Packages.labelProblem(bare, "Design") === null ? bare : label;
  }

  /**
   * Say whether a label with its language taken off is still a whole one. Each run of words in it that
   * does not say what the work is (PAGE_LABEL) must stand in the visitor's text, and not beside a
   * language there: the "gym" of "a site for my gym" does; the "Simplified" of "in Simplified
   * Chinese", or one the visitor never wrote, may be part of the language's name. No list of such
   * words is needed, and none would be complete.
   *
   * :param bare: The label without the language.
   * :param texts: The visitor's texts.
   * :return: True when nothing in it can be the rest of a language's name.
   */
  static isLeftWhole(bare, texts) {
    const plain = (text) => text.replace(/[^\p{L}\p{N}'-]+/gu, " ").trim();
    const said = texts.map((text) => plain(AskedLanguage.flat(AskedLanguage.textOf(text))));
    const runs = AskedLanguage.flat(bare).split(new RegExp(`(?<![\\p{L}'-])(?:${AskedLanguage.PAGE_LABEL}|for|of|and|with|the|an?|our|your)(?![\\p{L}'-])|[^\\p{L}\\p{N}' -]+`, "iu"));
    return runs.map(plain).filter(Boolean).every((run) => {
      const own = new RegExp(`(?<!\\b${Languages.NAME} (?:(?:and|or) )?)(?<![\\p{L}\\p{N}'-])${run}(?![\\p{L}\\p{N}'-])(?! (?:(?:and|or) )?${Languages.NAME})`, "iu");
      return said.some((text) => own.test(text));
    });
  }

  /**
   * Say whether the visitor's words use a language's name for anything but the language of the
   * result, as mentions() reads it: "our French bakery", "a site for learning English".
   *
   * :param name: From Languages.NAMES.
   * :param texts: The visitor's texts.
   * :return: True when any of them does.
   */
  static isOtherwise(name, texts) {
    return texts.some((text) => {
      const words = AskedLanguage.textOf(text);
      const read = [AskedLanguage.FORMS, AskedLanguage.PEOPLE_FORMS].flatMap((forms) => AskedLanguage.mentions(words, forms));
      return [...AskedLanguage.flat(words).matchAll(new RegExp(`\\b${name}\\b`, "gi"))]
        .some((match) => !read.some(({from, to}) => from <= match.index && match.index < to));
    });
  }

  /**
   * Share the languages of one request between its copy and its translation. "English and
   * Portuguese if possible", split into copy and a translation, is copy in one and a translation
   * into the other, whichever way round their labels say it; where neither says, the copy is in
   * the language named first. Neither is asked to do both. That holds however the translation's
   * label names the thing: "Website translation" for a "one-page site" too.
   *
   * :param copy: The copy package, {bare, names, alone}: its label, the languages read for it, and
   *   whether only an answer to a card about it names them.
   * :param translation: The translation, the same.
   * :return: {copy, translation}, the languages of each, or null when the two do not share them:
   *   one of the packages is missing, the copy has one language, the translation is into a
   *   language that is not one of the copy's, or nothing but an answer about the copy names both.
   */
  static shared(copy, translation) {
    if (!copy || !translation || copy.names.length < 2) {
      return null;
    }
    const all = copy.names;
    const said = AskedLanguage.says(translation.bare, "translation");
    const into = said.length ? said : translation.names;
    if (!into.every((name) => all.includes(name)) || (!into.length && copy.alone)) {
      return null;
    }
    const without = (names) => all.filter((name) => !names.includes(name));
    const own = AskedLanguage.says(copy.bare, "copy").filter((name) => all.includes(name));
    // "Website translation from Portuguese" is of the copy, so that is what the copy is in.
    const from = said.length ? [] : Languages.named(translation.bare).filter((name) => all.includes(name));
    const other = from.length ? from : (into.length ? without(into) : []);
    const written = own.length ? own : (other.length && other.length < all.length ? other : all.slice(0, 1));
    const rest = without(written).length ? without(written) : all.slice(1);
    return {
      copy: written,
      translation: said.length || (into.length && into.length < all.length) ? into : rest,
    };
  }

  /**
   * Write a label with the language of its words. A label that says a language for its words
   * itself, by any spelling the page or a member's site reads ("copy (English)", "Gym one-page site
   * English copy", "copy into Portuguese"), stays as it is: another language at its end would be
   * one it does not mean.
   *
   * :param label: The label.
   * :param names: The languages, or none.
   * :param kind: "copy" or "translation".
   * :return: Such as "Bakery website copy in English".
   */
  static label(label, names, kind = "copy") {
    const has = Languages.named(label);
    if (!names.length || names.every((name) => has.includes(name)) || AskedLanguage.says(label, kind).length) {
      return label;
    }
    return AskedLanguage.withLanguage(label, names);
  }

  /**
   * The languages a label says its words are in: as a member's site and Tally House read it
   * (MemberRules.labelLanguages()), and as this page reads the visitor's own words (FORMS).
   *
   * :param label: The label.
   * :param kind: "copy" or "translation".
   * :return: Names from Languages.NAMES, each once; none for "French bakery website copy".
   */
  static says(label, kind) {
    const names = MemberRules.labelLanguages(label, kind).filter((name) => Languages.NAMES.includes(name));
    for (const form of AskedLanguage.FORMS) {
      for (const match of label.matchAll(new RegExp(form, "gi"))) {
        names.push(...Languages.named(match[1]));
      }
    }
    return [...new Set(names)];
  }

  /**
   * Put languages at the end of a label. One that grows too long loses its last words.
   *
   * :param label: The label.
   * :param names: The languages, at least one.
   * :return: Such as "Menu and opening hours text in Japanese".
   */
  static withLanguage(label, names) {
    const tail = Languages.tail(names);
    const words = label.split(/\s+/);
    while (words.length > 1 && words.join(" ").length + tail.length > Packages.MAX_WITH_LANGUAGE) {
      words.pop();
      while (words.length > 1 && /^(?:and|or|&|for|of|with|the|our|a|an|in|on|to)$/i.test(words.at(-1))) {
        words.pop();
      }
    }
    return `${words.join(" ").replace(/[\s,;:–—-]+$/, "")}${tail}`;
  }

  /**
   * Read the language or languages the visitor wants a package's words in.
   *
   * The latest text that names one for this package counts, but words about the very thing
   * the label names ("our cake menu in Japanese") outlast a later "in English" for the rest.
   * Two answers that do not agree are no answer.
   * An answer to a card's question about this package takes the place of all that was said
   * until then.
   *
   * :param kind: "copy" or "translation".
   * :param label: The package's label, without a language this code put there.
   * :param texts: The visitor's texts, oldest first, as strings or {text, answers}.
   * :return: Names from Languages.NAMES, or none.
   */
  static read(kind, label, texts) {
    // A copy label that names a page beside the thing holds both, so both must agree.
    const mixed = kind === "copy" && AskedLanguage.isPage(label);
    for (const forms of [AskedLanguage.FORMS, AskedLanguage.PEOPLE_FORMS]) {
      let thing = [];
      let rest = [];
      for (const text of texts) {
        const answer = text.answers ? text.answers[kind] : undefined;
        if (answer !== undefined) {
          thing = answer.length ? [] : thing;
          rest = answer.length ? [answer.join()] : rest;
          continue;
        }
        const said = {thing: [], kind: [], all: []};
        for (const mention of AskedLanguage.mentions(AskedLanguage.textOf(text), forms)) {
          const about = AskedLanguage.about(kind, label, mention.piece);
          // "In English, please." to a card about the copy says nothing of the translation.
          if (about !== null && !(about === "all" && text.answers)) {
            said[about].push(mention.names.join());
          }
        }
        thing = said.thing.length ? said.thing : thing;
        rest = said.kind.length ? said.kind : (said.all.length ? said.all : rest);
      }
      if (!thing.length && !rest.length) {
        continue;
      }
      const all = thing.length && !mixed ? thing : [...thing, ...rest];
      const whole = !(mixed && thing.length) || rest.length > 0;
      return whole && all.every((names) => names === all[0]) ? all[0].split(",") : [];
    }
    return [];
  }

  /**
   * Say whether a text names a page or a site.
   */
  static isPage(text) {
    return new RegExp(`\\b${AskedLanguage.PAGES}\\b`, "i").test(text);
  }

  /**
   * Say what a piece of the visitor's text is about, for one package.
   *
   * :param kind: The package's kind.
   * :param label: Its label.
   * :param piece: The piece, without its language.
   * :return: "all" when it names no work, so it is said of everything; "kind" when it names
   *   this kind of work (a page or its words for copy, translating for a translation);
   *   "thing" when it names the thing in the label; otherwise null.
   */
  static about(kind, label, piece) {
    const words = AskedLanguage.words(piece).filter((word) => !AskedLanguage.PLAIN.has(word));
    if (!words.length) {
      return "all";
    }
    const wide = kind === "copy"
      ? new RegExp(`\\b(?:${AskedLanguage.PAGES}|copy|copywriting|texts?|words|wording|content)\\b`, "i").test(piece)
      : /\b(?:translat|locali[sz])/i.test(piece);
    const thing = AskedLanguage.words(label).some((word) => !AskedLanguage.GENERIC.has(word) && words.includes(word));
    if (kind === "translation") {
      return thing ? "thing" : (wide ? "kind" : null);
    }
    return wide ? "kind" : (thing ? "thing" : null);
  }

  /**
   * The words of a text with three letters or more, in lower case, without languages.
   */
  static words(text) {
    const names = new Set(Languages.NAMES.map((name) => name.toLowerCase()));
    return (String(text).toLowerCase().match(/\p{L}[\p{L}'-]{2,}/gu) || []).filter((word) => !names.has(word));
  }

  /**
   * A text as the patterns read it: straight apostrophes, and one space between words.
   */
  static flat(text) {
    return String(text).replace(/[\u2018\u2019]/g, "'").replace(/[ \t\r\f\v]+/g, " ");
  }

  /**
   * Find where a text names a language for the result.
   *
   * :param text: One text of the visitor's.
   * :param forms: FORMS or PEOPLE_FORMS.
   * :return: One {names, piece, from, to} per place: the languages, the piece of the text it is
   *   said of, up to its "for", "about", "at" or "on", and where the languages stand in flat().
   */
  static mentions(text, forms) {
    const source = AskedLanguage.flat(text);
    const found = [];
    for (const form of forms) {
      const seek = new RegExp(form, "gi");
      for (let match = seek.exec(source); match !== null; match = seek.exec(source)) {
        const at = match.index + match[0].lastIndexOf(match[1]);
        // "polish copy for our site" is a verb: Polish is written with a capital.
        const verb = /(?:^|[^\w])polish\b/.test(match[1]) && !/\bin(?:to)?\s/i.test(match[0]);
        const noun = form === AskedLanguage.FORMS[3];
        const {start, end} = AskedLanguage.piece(source, match.index, at + match[1].length);
        const before = source.slice(start, match.index);
        if (AskedLanguage.NOT_WANTED.test(`${before.trimEnd()} `)) {
          // "Not in French, in English": the second is still to be read.
          seek.lastIndex = at + Languages.named(match[1])[0].length;
          continue;
        }
        // "Why is it in Japanese?" asks for no Japanese.
        const why = /(?:^|[.!?\n])\s*(?:but\s+)?(?:why|how\s+come)\b[^.!?\n]*$/i.test(source.slice(0, match.index));
        const theirs = noun && AskedLanguage.FOR_IT.test(before) && !new RegExp(`\\b${AskedLanguage.PAGES}$`, "i").test(match[0]);
        if (verb || why || theirs || AskedLanguage.DONE_IN.test(before) || AskedLanguage.HAS_ITS_OWN.test(before)
          // "The page is for English speaking tourists" says who it is for, not what it is now.
          || (forms === AskedLanguage.PEOPLE_FORMS ? /\b(?:already|current(?:ly)?|existing)\b/i : AskedLanguage.ALREADY).test(`${before.trimEnd()} `) || (noun && AskedLanguage.THEIRS.test(`${before.trimEnd()} `))) {
          continue;
        }
        found.push({names: Languages.named(match[1]), piece: AskedLanguage.core(source.slice(start, end)), from: at, to: at + match[1].length});
      }
    }
    return found;
  }

  /**
   * Find the piece of work a place in a text belongs to.
   *
   * :param source: The text.
   * :param from: Where the words that name the language start.
   * :param to: Where they end.
   * :return: {start, end}.
   */
  static piece(source, from, to) {
    const breaks = [...source.matchAll(AskedLanguage.BREAK)].map((match) => ({at: match.index, after: match.index + match[0].length, hard: /[.;!?\n]/.test(match[0])}));
    const before = breaks.filter((stop) => stop.after <= from);
    let start = 0;
    while (before.length) {
      const stop = before.pop();
      start = stop.after;
      const own = source.slice(start, from);
      // "Website in Portuguese, menu in English": what stands before has its language already.
      const last = source.slice(before.length ? before.at(-1).after : 0, stop.at);
      if (stop.hard || !own.trim() || AskedLanguage.STARTS.test(own) || new RegExp(`\\bin(?:to)?\\s+${AskedLanguage.MANNER}${Languages.NAME}`, "i").test(last)) {
        break;
      }
      start = 0;
    }
    const next = breaks.find((stop) => stop.at >= to);
    return {start: start, end: next ? next.at : source.length};
  }

  /**
   * Cut a piece at what it is for: "a logo | for our website" is about a logo.
   */
  static core(piece) {
    const cut = /^(.*?)\s(?:for|about|at|on)\s/i.exec(piece);
    return cut !== null && cut[1].trim() ? cut[1] : piece;
  }
}
