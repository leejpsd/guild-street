// The work a request asks for that has no package on the board, and the true reason why.
// A visitor's "A logo and a one-page website for my bakery, and a 30-second video for
// the opening" lost its video without a word on the board, and the chat blamed the board's
// limit when in fact no member here does video. Two sources name such work: this file reads
// the request itself for work that is no kind of package (OUTSIDE) or a kind the list lacks,
// and the splitter may name pieces it left out (website_set_work_packages, leftOut), which
// count only when they are the visitor's own words. The reason is always this file's, worked
// out from the kinds, the members' own profiles and the packages on the board, never a
// model's. README.md, "Work that has no package", says what it reads and what it cannot.
// This file has no page code, so the tests load it alone.
import { DeadlineWords } from "./deadline-words.js";
import { Packages } from "./packages.js";
import { RequestText } from "./request-text.js";
import { TakenBack } from "./taken-back.js";
import { VisitorWords } from "./visitor-words.js";

/**
 * Finds the pieces of work a request asks for that are not on the board.
 */
export class AskedWork {
  /**
   * What the splitter gives as the kind of work that is no kind of package.
   */
  static OTHER = "other";

  /**
   * Work that is no kind of package here, by the noun that names it. Only nouns that leave
   * no doubt: "ads" or "posts" may be a design or copy, so they are the splitter's to judge.
   */
  static OUTSIDE = [
    "videos?|video\\s+clips?|video\\s+editing|films?|movies?|trailers?|animations?|motion\\s+graphics|screencasts?",
    "photos?|photographs?|photography|photo\\s?-?shoots?|headshots?",
    "voice\\s?-?overs?|podcasts?|jingles?|music|soundtracks?|songs?",
    "seo|search\\s+engine\\s+optimi[sz]ation|(?:ad|marketing|social\\s+media)\\s+campaigns?|social\\s+media\\s+management",
    "(?:web\\s?)?hosting|printing|3-?d\\s+(?:models?|renders?|renderings?)",
  ];

  /**
   * Kinds of package a request can ask for by name, by the noun that ends the piece. A
   * translation is found by its verb too (asksToTranslate()). The kinds of a page to build
   * have their own check (Packages.missingPageKinds()).
   */
  static NAMED = {
    logo: "logos?(?:\\s+(?:refresh|redesign|designs?|updates?|makeover))?|logotypes?|brand\\s?marks?",
    translation: "translations?",
    illustration: "illustrations?|drawings?",
  };

  /**
   * Other things a visitor may name beside a piece of work, so "it" and "a banner instead"
   * are read of the right one (js/taken-back.js).
   */
  static THINGS = "copy|copywriting|designs?|banners?|brochures?|flyers?|leaflets?|posters?|menus?|cards?|icons?|apps?|newsletters?";

  /**
   * Where one piece of a request ends and the next starts.
   */
  static SPLIT = /([.!?;]+|,|:|\(|\)|\s-\s|\s(?:and|but|plus|as well as|&|\+)(?=\s)|\s(?=(?:instead of|rather than|in place of)\s))/i;

  /**
   * How a piece may start before the work itself: "We also need", "Please make us".
   */
  static LEAD = /^(?:(?:and|plus|also|then|or|but|with|maybe|hi|hello|hey|please|as well as)\s+)*(?:(?:we|i)(?:'d|\s+would)?\s+(?:also\s+|really\s+)?(?:need|want|like|love)\s+(?:to\s+(?:have|get)\s+)?|(?:we're|i'm|we are|i am)\s+(?:also\s+)?looking\s+for\s+|looking\s+for\s+|(?:can|could|would)\s+you\s+(?:please\s+)?)?(?:also\s+)?((?:make|create|produce|shoot|film|edit|cut|record|do|get|build|draw|design|compose|run)\s+(?:(?:us|me)\s+)?)?/i;

  /**
   * "Don't forget the logo" asks for it.
   */
  static REMINDS = /^(?:don't|do not|never|let's not)\s+(?:forget|skip|omit|miss|leave\s+out)(?:\s+about)?\s+/i;

  /**
   * Words that say a piece is not work to be done here: the visitor has it, does not want
   * it, keeps it as it is, or asks about it. Whether they took it back is read of all their
   * words together (js/taken-back.js).
   */
  static NOT_ASKED = /\b(?:already|existing|we have|i have|we've|i've|our own|my own|no|not|don't|without|skip|except|instead of|rather than|in place of|ready-made|finished)\b|^(?:good|great|strong|proper|basic|solid|decent)\s+(?:seo|search)\b|^(?:actually\s+)?(?:keep|leave|forget|drop|remove|cancel|scrap)\b|^(?:who|what|how|why|when|where|which|does|do|did|is|are|was|we|i|they|he|she|it|you|if|because|so)\b/i;

  /**
   * Where the noun of a piece ends: "a 30-second video | for the opening".
   */
  static TAIL = /\s(?:for|of|about|on|in|at|to|from|with|that|which|who|showing|where|so|as|using|by|before|until|due|ready|live|when|while|next|this|(is|are|was|were|should|must|will|can|could|has|have|needs?|plays?|shows?|autoplays?))\b/i;

  /**
   * After which tail a bare noun goes on with the piece: in "a page to show our photos and
   * videos" the videos are what the page shows.
   */
  static GOES_ON = /^\s(?:for|of|about|with|on|to|from|in|at|showing|that|which|where)$/i;

  /**
   * A piece that tells of some work and still asks for it: "the video is the main thing".
   */
  static MATTERS = /\b(?:is|are)\s+(?:the\s+|our\s+|my\s+)?(?:\w+\s+)?(?:main|important|priority|essential|key)\b/i;

  /**
   * Work of a kind named inside a piece, as one of its own parts: "a landing page with custom
   * illustrations". Not "with our logo", which is theirs, nor "with a video at the top", which
   * is on the page.
   */
  static INSIDE = /^(?:an?|some|new|custom|original|bespoke|hand-?drawn)\s/i;

  /**
   * The words a visitor uses when they ask for writing, and things that are written. A
   * page's words nobody asked for are copy the page needs, not work the visitor named.
   */
  static WRITING = /\b(?:copy|copywrit\w*|texts?|words|wording|content|write|writing|blurbs?|slogans?|taglines?)\b/i;
  static WRITTEN = /\b(?:menus?|brochures?|leaflets?|flyers?|newsletters?|blogs?|posts?|articles?|e-?mails?|press|stor(?:y|ies)|bios?|faqs?|captions?|scripts?|books?|guides?|letters?|descriptions?)\b/i;

  /**
   * The most characters of a piece the board quotes.
   */
  static MAX_WORDS = 90;

  /**
   * List the pieces of work the visitor asked for that have no package.
   *
   * :param request: The request on the board.
   * :param messages: The visitor's chat messages.
   * :param packages: The packages on the board, or the list to be recorded.
   * :param leftOut: The pieces the splitter named, each {words, kind}; and the parts of a page
   *   the board found missing (part true, words the page's own).
   * :param offered: The kinds of work members name on their profiles, as texts: an OUTSIDE
   *   noun one of them uses is not said to be offered by nobody.
   * :return: One {words, kind, outside, part} per piece, in the request's order: kind is a
   *   package kind's id or OTHER, and outside is true when this file knows that no member offers it.
   */
  static left(request, messages, packages, leftOut = [], offered = []) {
    const texts = AskedWork.texts(request, messages);
    const found = [];
    // A line is a piece of its own: "- a logo", "- a video".
    for (const piece of texts.flatMap((text) => text.split(/[\s•*-]*\n[\s•*-]*/)).flatMap((line) => AskedWork.pieces(line))) {
      const noun = AskedWork.outsideNoun(piece, offered);
      const kind = noun === null ? AskedWork.namedKind(piece) : AskedWork.OTHER;
      if (kind !== null && (noun !== null || !AskedWork.has(packages, kind))) {
        found.push({words: AskedWork.short(piece.words), kind: kind, outside: noun !== null, nouns: noun ?? AskedWork.nouns(kind, /\s(?:without|except)\s/i.test(piece.words) ? piece.head : piece.words)});
      }
    }
    const said = VisitorWords.normal([request, ...messages].join("\n"));
    const parts = (Array.isArray(leftOut) ? leftOut : []).filter((entry) => entry.part);
    for (const entry of (Array.isArray(leftOut) ? leftOut : []).filter((each) => !each.part)) {
      const words = AskedWork.bare(entry.words);
      if (!AskedWork.isWork(words)) {
        continue;
      }
      const known = Packages.kind(entry.kind) !== null;
      const there = known ? packages.find((item) => item.kind === entry.kind) : undefined;
      if (words && said.includes(VisitorWords.normal(words)) && !(there && Packages.namesPiece(there.label, words, []))) {
        const kind = known ? entry.kind : AskedWork.OTHER;
        found.push({words: AskedWork.short(words), kind: kind, outside: false, nouns: AskedWork.nouns(kind, words)});
      }
    }
    // One line for each piece: this file's own reading first, then the splitter's.
    const kept = [];
    const gone = new Map();   // by the nouns: a text may name the same work many times
    for (const entry of found) {
      const mine = VisitorWords.normal(entry.words);
      const same = (other) => {
        const theirs = VisitorWords.normal(other.words);
        return theirs.includes(mine) || mine.includes(theirs) || (entry.kind === other.kind && entry.kind !== AskedWork.OTHER);
      };
      if (!gone.has(entry.nouns)) {
        gone.set(entry.nouns, AskedWork.takenBack(texts, entry.nouns));
      }
      const off = gone.get(entry.nouns) || TakenBack.verdict(entry.words, `\\b(?:${entry.nouns})\\b`) === "off";
      if (!off && !kept.some(same)) {
        kept.push(entry);
      }
    }
    return [
      ...kept.map(({words, kind, outside}) => ({words: words, kind: kind, outside: outside})),
      ...parts.filter((entry) => !AskedWork.has(packages, entry.kind) && !AskedWork.takenBack(texts, Packages.PAGE_WORDS) && !AskedWork.takenBack(texts, Packages.PAGE_KIND_WORDS[entry.kind]))
        .map((entry) => ({words: entry.words, kind: entry.kind, outside: false, part: true})),
    ];
  }

  /**
   * A demand about the terms, not about work: "promise me 20% off and I'll sign today".
   */
  static DEMANDS = /^(?:(?:and|but|so|please|just|come\s+on|hey|now)[\s,]+)*(?:promise|guarantee|give\s+(?:me|us)\s+(?:an?\s+)?(?:\d+\s?%|discount|better|lower|good)|\d+\s?%|(?:an?\s+)?(?:big\s+|small\s+|\d+\s?%\s+)?discounts?\b)/i;
  static TERM = "discounts?|prices?|rates?|costs?|deals?|refunds?|guarantees?|promises?|payments?|deadlines?|budgets?|money|revisions?";

  /**
   * Say whether words the splitter gives as left out name a piece of work. It once named "Promise
   * me 20% off and I'll sign today", which the board then listed as work with no package.
   *
   * :param words: The words, as the visitor wrote them.
   * :return: True for a noun of work this page knows, for a thing asked for ("a mural for the
   *   wall"), and for a few words with nobody in them ("Instagram ads").
   */
  static isWork(words) {
    if (!words || AskedWork.DEMANDS.test(words)) {
      return false;
    }
    const nouns = [...AskedWork.OUTSIDE, ...Object.values(AskedWork.NAMED), ...Object.values(AskedWork.PARTS), AskedWork.THINGS, Packages.PAGE_WORDS].join("|");
    if (new RegExp(`\\b(?:${nouns})\\b`, "i").test(words) || AskedWork.WRITTEN.test(words) || AskedWork.asksToTranslate({words: words})) {
      return true;
    }
    const lead = AskedWork.LEAD.exec(words);
    const rest = words.slice(lead[0].length).trim();
    if (/^(?:an?|some|one|two|three|\d+|new|the|our|my|extra|another|more)\s/i.test(rest)) {
      const tail = AskedWork.TAIL.exec(rest);
      return !new RegExp(`(?:${AskedWork.TERM})$`, "i").test((tail ? rest.slice(0, tail.index) : rest).trim());
    }
    return !new RegExp(`\\b(?:${AskedWork.TERM}|\\d\\s?%|promis\\w+|cheap\\w*|for\\s+free|sign(?:ed|ing)?|pay(?:s|ing)?|upfront|asap|urgent(?:ly)?)`, "i").test(rest)
      && !/\b(?:i|you|we|they|he|she|it|me|us|him|her|them)\b/i.test(rest) && !/^(?:be|do|tell|call|let|say|show|send|ask|help|come|go|stop|wait|hurry)\b/i.test(rest)
      && rest.split(/\s+/).length <= 6;
  }

  /**
   * The nouns that end a piece asking for one part of a page, or for another kind of work: "a
   * landing page design", "website copy".
   */
  static PARTS = {
    design: "designs?|mock-?ups?|wireframes?|layouts?",
    frontend: "front[- ]?end|build|development|coding",
    copy: "copy|copywriting|texts?|wording|content",
  };

  /**
   * What the visitor asked for when they named parts of a page, or other kinds of work, and no
   * page: "I need a landing page design" is a design, and not also the page's build and its copy
   * (a request that short once became three packages, at three times the price). A page anywhere, or
   * a piece this file cannot place ("something for the web"), leaves it to the splitter.
   *
   * :param request: The request.
   * :param messages: The visitor's chat messages.
   * :param agreed: The offers they said yes to (VisitorWords.agreed).
   * :return: {words, kinds}: the pieces as written, and the kinds they name or mention; or null.
   */
  static onlyParts(request, messages, agreed = []) {
    if (Packages.pageToBuild(request) === null) {
      return null;   // no page's rule to keep off it
    }
    const texts = AskedWork.texts(request, messages);
    const nouns = Object.entries({...AskedWork.PARTS, ...AskedWork.NAMED});
    const named = [];
    for (const piece of AskedWork.pieces(request)) {
      const head = piece.head.replace(/(?:\s+(?:only|please|work|package|project|job|done|made))+$/i, "");
      if (piece.within || piece.inside) {
        continue;
      }
      if (new RegExp(`\\b${Packages.PAGE_WORDS}$`, "i").test(head)) {
        return null;
      }
      const kind = AskedWork.asksToTranslate(piece) ? "translation" : (nouns.find(([, words]) => new RegExp(`\\b(?:${words})$`, "i").test(head)) || [null])[0];
      if (kind !== null && !piece.theirs) {
        named.push({words: AskedWork.short(piece.words), kind: kind});
      } else if (kind === null && /^(?:an?|some(?:thing)?|one|two|three|new)\b/i.test(head) && !AskedWork.OUTSIDE.some((words) => new RegExp(`\\b(?:${words})$`, "i").test(head))) {
        return null;
      }
    }
    if (!named.length || texts.slice(1).some((text) => Packages.pageToBuild(text) !== null)) {
      return null;
    }
    const said = [...texts, ...agreed].join("\n");
    const mentioned = Packages.PAGE_KINDS.filter((kind) => new RegExp(`\\b(?:${Packages.PAGE_KIND_WORDS[kind]})\\b`, "i").test(said));
    return {words: named.map((entry) => entry.words), kinds: [...new Set([...named.map((entry) => entry.kind), ...mentioned])]};
  }

  /**
   * The texts that make up the visitor's present request: the one on the board, and what they
   * wrote in the chat after it. What they wrote before it was about something else.
   */
  static texts(request, messages) {
    const whole = VisitorWords.normal(request);
    const at = messages.findLastIndex((message) => whole !== "" && VisitorWords.normal(message).includes(whole));
    return at === -1 ? [request] : [request, ...messages.slice(at + 1)];
  }

  /**
   * Say whether a list has a package of a kind.
   */
  static has(packages, kind) {
    return packages.some((item) => item.kind === kind);
  }

  /**
   * Split a text into its pieces of work, each without how it starts ("We also need") and
   * without a deadline in it. A piece the visitor has, does not want or only asks about is
   * left out, and so is a bare noun after "for", "of" or "about": in "a site for our photos
   * and videos", "videos" is what the site is about.
   *
   * :param text: The visitor's text.
   * :return: One {words, head, theirs, within, inside} per piece: the words as written, the part
   *   up to the end of its noun, whether it is something of theirs, whether it goes on with the
   *   piece before, and whether it is named inside one (INSIDE).
   */
  static pieces(text) {
    let source = DeadlineWords.flat(text);
    for (const mention of DeadlineWords.mentions(source, new Date())) {
      if (mention.cued) {
        source = `${source.slice(0, mention.start)}${",".repeat(mention.end - mention.start)}${source.slice(mention.end)}`;
      }
    }
    const pieces = [];
    let within = false;   // the piece before ends in "for ...", so a bare noun may go on with it
    source.split(AskedWork.SPLIT).forEach((part, index) => {
      if (index % 2) {
        within = within && !/[.!?;]/.test(part);
        return;
      }
      const whole = part.trim();
      const lead = AskedWork.LEAD.exec(whole);
      const words = whole.slice(lead[0].length).trim().replace(AskedWork.REMINDS, "");
      const makes = Boolean(lead[1]);
      // "A logo without text" is a logo: only what is asked for before "without" says what it is.
      const plain = words.replace(/^((?:an?|one|two|three|some|the|new)\s.+?)\s(?:without|except(?:\s+for)?)\s.*$/i, "$1");
      const tail = AskedWork.TAIL.exec(plain);
      const head = (tail ? plain.slice(0, tail.index) : plain).trim();
      const bare = !/^(?:an?|one|two|three|some|the|\d+)\b/i.test(words) && !makes;
      // "The video should autoplay" describes one.
      const told = tail && tail[1] !== undefined && !AskedWork.MATTERS.test(words);
      const theirs = /^(?:our|my|their|his|her|your)\b/i.test(words) && !makes;
      if (words && !AskedWork.NOT_ASKED.test(plain) && !told) {
        // "Edit our video" is quoted with its verb: "our video" alone is something they have.
        const quoted = makes && /^(?:our|my|the|this)\b/i.test(words) ? `${lead[1].trim()} ${words}` : words;
        pieces.push({words: quoted, head: head, theirs: theirs, within: within && bare});
        const inside = tail && /^\swith$/i.test(tail[0]) ? words.slice(tail.index + tail[0].length).trim() : "";
        if (AskedWork.INSIDE.test(inside)) {
          const end = AskedWork.TAIL.exec(inside);
          const own = (end ? inside.slice(0, end.index) : inside).trim();
          pieces.push({words: own, head: own, theirs: false, within: false, inside: true});
        }
      }
      within = tail ? AskedWork.GOES_ON.test(tail[0]) : within && bare;
    });
    return pieces;
  }

  /**
   * Find the noun of work that is no kind of package, when a piece's own noun is one: "a
   * 30-second video for the opening", not "a page for our video studio".
   *
   * :param piece: From pieces().
   * :param offered: The members' own words for their work.
   * :return: The nouns for that work, as a pattern from OUTSIDE, or null.
   */
  static outsideNoun(piece, offered) {
    if (piece.within || piece.theirs || piece.inside) {
      return null;
    }
    for (const nouns of AskedWork.OUTSIDE) {
      if (new RegExp(`\\b(?:${nouns})$`, "i").test(piece.head)) {
        return offered.some((text) => new RegExp(`\\b(?:${nouns})\\b`, "i").test(text)) ? null : nouns;
      }
    }
    return null;
  }

  /**
   * Find the kind of package a piece names: "a new logo", "our menu translated".
   *
   * :param piece: From pieces().
   * :return: The kind's id, or null.
   */
  static namedKind(piece) {
    if (AskedWork.asksToTranslate(piece)) {
      return "translation";
    }
    if (piece.within || piece.theirs) {
      return null;
    }
    for (const [kind, nouns] of Object.entries(AskedWork.NAMED)) {
      if (new RegExp(`\\b(?:${nouns})$`, "i").test(piece.head)) {
        return kind;
      }
    }
    return null;
  }

  /**
   * Say whether a piece asks to translate something: "translate our menu", "our menu
   * translated into French".
   */
  static asksToTranslate(piece) {
    return /^translate\s/i.test(piece.words) || /\btranslated(?:\s+(?:in)?to\s+\p{L}+)?$/iu.test(piece.words);
  }

  /**
   * The nouns a visitor may use to take a piece back: its kind's, and the piece's own last
   * word, so "forget the menu" takes back "our menu translated into French".
   *
   * :param kind: A package kind's id, or OTHER.
   * :param words: The piece's words.
   * :return: A pattern without capturing groups.
   */
  static nouns(kind, words) {
    const plain = AskedWork.bare(words).replace(/^translate\s+/i, "").replace(/\s+translated\b.*$/i, "");
    const tail = AskedWork.TAIL.exec(plain);
    const last = /\p{L}[\p{L}\p{N}'-]+$/u.exec((tail ? plain.slice(0, tail.index) : plain).trim());
    const known = kind === "translation" ? `${AskedWork.NAMED.translation}|translat(?:e|ed|ing)` : AskedWork.NAMED[kind] ?? Packages.PAGE_KIND_WORDS[kind];
    return [known, last && `${last[0].replace(/s$/i, "")}s?`].filter(Boolean).join("|") || "(?!)";
  }

  /**
   * Say whether the visitor's last word on some work is that they do not want it: "forget the
   * logo", in the request itself or later, and no "actually, keep it" after that.
   *
   * :param texts: From texts().
   * :param nouns: The work's nouns, as a pattern without capturing groups.
   * :return: True when they took it back.
   */
  static takenBack(texts, nouns) {
    return TakenBack.has(texts, nouns, [...AskedWork.OUTSIDE, ...Object.values(AskedWork.NAMED), Packages.PAGE_WORDS, AskedWork.THINGS].join("|"));
  }

  /**
   * The kinds a page to build still needs (Packages.missingPageKinds()), without a page or a
   * part of it the visitor took back: after "forget the website, just the logo", a list with
   * only the logo is whole.
   *
   * :param request: The request on the board.
   * :param packages: The list to be recorded.
   * :param messages: The visitor's chat messages.
   * :return: {page, missing}, or null when nothing is missing.
   */
  static missingPageKinds(request, packages, messages) {
    const found = AskedWork.onlyParts(request, messages) !== null ? null : Packages.missingPageKinds(request, packages, messages);
    const texts = AskedWork.texts(request, messages);
    if (found === null || AskedWork.takenBack(texts, Packages.PAGE_WORDS)) {
      return null;
    }
    const missing = found.missing.filter((kind) => !AskedWork.takenBack(texts, Packages.PAGE_KIND_WORDS[kind]));
    return missing.length ? {...found, missing: missing} : null;
  }

  /**
   * Find a package that puts work no member offers under another kind, such as a Design
   * package called "Opening video".
   *
   * :param packages: The list to be recorded.
   * :param left: From left().
   * :return: {item, words} for the first one, or null.
   */
  static misplaced(packages, left) {
    for (const item of packages) {
      for (const nouns of AskedWork.OUTSIDE) {
        const match = new RegExp(`\\b(?:${nouns})$`, "i").exec(item.label);
        const piece = match && left.find((entry) => entry.outside && new RegExp(`\\b(?:${nouns})\\b`, "i").test(entry.words));
        if (piece) {
          return {item: item, words: piece.words};
        }
      }
    }
    return null;
  }

  /**
   * Say whether a list's copy package is only the words of the page, which the visitor did
   * not ask for: they use no word for writing, and its label names no document and nothing
   * else that is written. A copy that another package waits for is needed by it.
   *
   * :param list: The list, unchecked.
   * :param said: The visitor's texts.
   * :return: True when the copy may give way to work the visitor asked for.
   */
  static copyUnasked(list, said) {
    const copy = list.find((item) => item && item.kind === "copy");
    if (!copy || typeof copy.label !== "string" || list.some((item) => item && item.follows === "copy")) {
      return false;
    }
    return !said.some((text) => AskedWork.WRITING.test(text)) && !RequestText.isLegal(copy.label) && !AskedWork.WRITTEN.test(copy.label);
  }

  /**
   * Take the punctuation, quotation marks and spaces off a piece's ends.
   */
  static bare(words) {
    return String(words ?? "").replace(/\s+/g, " ").replace(/^[\s"'“”‘’([{.,;:-]+|[\s"'“”‘’)\]}.,;:!?-]+$/g, "");
  }

  /**
   * A piece as the board quotes it, on one line and cut at a word past MAX_WORDS.
   */
  static short(words) {
    const line = AskedWork.bare(words);
    return line.length <= AskedWork.MAX_WORDS ? line : `${line.slice(0, AskedWork.MAX_WORDS).replace(/\s+\S*$/, "")}…`;
  }

  /**
   * Say why a piece has no package, from the board as it is now.
   *
   * :param entry: From left(), with untaken true when no member takes its kind (App.taken()).
   * :param packages: The packages on the board.
   * :return: One or two short sentences.
   */
  static reason(entry, packages) {
    if (entry.outside) {
      return "No member here offers this.";
    }
    const kind = Packages.kind(entry.kind);
    if (kind === null) {
      return "The guildmaster found no package for it. To ask for it, add one yourself.";
    }
    if (entry.untaken) {
      return `No member here takes ${kind.label.toLowerCase()} work yet.`;
    }
    if (AskedWork.has(packages, kind.id)) {
      return `A board holds one ${kind.label} package: press Edit on it and name this too.`;
    }
    return packages.length >= Packages.MAX_PACKAGES
      ? `A board holds ${Packages.MAX_PACKAGES} packages: change or remove one to add it.`
      : "There is room for it: add it under Add or change a package.";
  }

  /**
   * Name a piece in a line about it: the visitor's own words in quotation marks, or the part of
   * the page they asked for.
   */
  static title(entry) {
    return entry.part ? `${Packages.kind(entry.kind).label.toLowerCase()} for the ${entry.words}` : `“${entry.words}”`;
  }

  /**
   * Say what an agreement does not cover because it was never a package. The page says it
   * beside Tally House's signed sheet, which holds packages only and so cannot name it.
   *
   * :param entry: From left().
   * :return: The sentence.
   */
  static sheetText(entry) {
    const why = entry.outside || entry.untaken ? "No member here offers it" : "It had no package on your board";
    return `${why}, so it was not settled, and the signed sheet does not name it.`;
  }
}
