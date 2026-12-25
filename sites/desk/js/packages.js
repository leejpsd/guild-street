// The kinds and sizes of work package Guild Street uses, and the checks every package list
// must pass. The kinds, the sizes and the reference hours come from package-kinds.js, a
// generated copy of shared/package-kinds.json, the same table the member sites use. This
// file keeps no list of its own.
// This file has no page code, so the action bridge (bridge/bridge-actions.js) can load it.
import { Languages } from "./languages.js";
import { PACKAGE_KINDS } from "./package-kinds.js";

/**
 * The package kinds and sizes, Guild Street's reference hours, and the package list check.
 *
 * The board (js/board.js), the member directory (js/directory.js) and the actions use
 * these ids, so the model can only name a kind and a size that exist. A package has a kind,
 * a size, a short label and, optionally, the package it follows. It has no hours: each
 * member quotes from their own hours for the size, and the board shows Guild Street's
 * reference range only as a typical range.
 */
export class Packages {
  /**
   * Each kind of work package: its id, label, a short hint and the reference hours by size.
   */
  static KINDS = PACKAGE_KINDS.kinds;

  /**
   * The sizes a package comes in: small, standard and large, each with a label and a hint.
   */
  static SIZES = PACKAGE_KINDS.sizes;

  /**
   * The most packages one board holds. A client message can ask at most four partner
   * sites, so four packages keep one member per package within that limit.
   */
  static MAX_PACKAGES = 4;

  /**
   * The longest label a package may have, the same as the page's label field. Members see
   * the label, so it stays short: a name for the job, not a description of the client.
   */
  static MAX_LABEL = 40;

  /**
   * The most words a label may have.
   */
  static MAX_LABEL_WORDS = 6;

  /**
   * The longest label with the language of its words at its end (" in English"), which the
   * page may add (js/asked-language.js) and the two limits above do not count. The arbiter
   * takes no longer one (SettleTerms.MAX_LABEL).
   */
  static MAX_WITH_LANGUAGE = 60;

  /**
   * Both limits in words, for every refusal that asks for a label: a model that is told only
   * to make one label for two pieces may write one too long and be refused again (pre-deploy
   * QA 12/24).
   */
  static LABEL_LIMIT = `${Packages.MAX_LABEL} characters and ${Packages.MAX_LABEL_WORDS} words`;

  /**
   * Words a label may not hold because they only appear when someone states a budget or a
   * currency, matched as whole words in any case. Members see the label, so it never
   * carries a budget or an amount. Digits are refused anyway, so ordinary scope words
   * such as "payment", "pricing", "rate" or "cost" are allowed: they name a page or a
   * feature, never an amount.
   */
  static MONEY_WORDS = /\b(?:budgets?|dollars?|usd|euros?|eur|gbp|jpy|krw|cny|rmb|inr|chf|aud|rupees?|yuan)\b/i;

  /**
   * An amount written in words with a currency that is also an ordinary word, such as
   * "a million won" or "fifty pounds". "Won", "pound" and the like are refused only after
   * a number word, so "Pound cake menu" and "Awards we won" pass.
   */
  static AMOUNT_IN_WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|grand)s?\s+(?:won|pounds?|yen|bucks?|cents?|francs?|pesos?|quid|cad)\b/i;

  /**
   * Shapes of an email address a label may not hold: an at sign (also the full-width
   * forms), "(at)" or "[at]", and a spelled-out address such as "jo at bakery dot com" or
   * "jo at bakery.com".
   */
  static EMAIL_SHAPES = [
    /[@＠﹫]/,
    /[(\[{<]\s*at\s*[)\]}>]/i,
    /\bat\s+\S+\s*(?:\.|\bdot\b)\s*[a-z]{2,}\b/i,
  ];

  /**
   * The kinds every page or site to build needs, unless the client says one is done.
   */
  static PAGE_KINDS = ["design", "frontend", "copy"];

  /**
   * Words that name a page or site, as a pattern matched as whole words in any case.
   */
  static PAGE_WORDS = "(?:(?:landing|home|web|app|product|pricing|sign[- ]?up|about|portfolio|launch|sales)\\s?pages?|homepages?|web\\s?sites?|micro-?sites?|sites?|one-?pagers?)";

  /**
   * A word between an article or a verb and the page words, such as "simple" in "a simple
   * landing page": not a preposition or a possessive, so "a logo for our website" names a
   * logo, not a page to build.
   */
  static PAGE_FILLER = "(?!(?:for|of|on|to|in|into|from|with|at|by|our|my|their|your|the|its|his|her)\\b)[\\w'-]+";

  /**
   * Words that change what exists rather than build something new.
   */
  static CHANGE_WORDS = "(?:translat\\w*|locali[sz]\\w*|fix\\w*|updat\\w*|redesign\\w*|refresh\\w*|proofread\\w*|edit\\w*|review\\w*|audit\\w*|migrat\\w*|maintain\\w*|versions?|seo)";

  /**
   * Patterns that say a request builds a page, from PAGE_WORDS and PAGE_FILLER: the
   * request starts with the page ("A landing page for ...", "Landing page for ..."); an
   * article or "new" comes right before it ("we need a simple website"); or a verb that
   * builds ("build us a landing page").
   */
  static BUILD_PATTERNS = [
    `^\\s*(?:(?:a|an|one|new)\\s+)?(?:${Packages.PAGE_FILLER}\\s+){0,2}?${Packages.PAGE_WORDS}\\b`,
    `\\b(?:a|an|one|new)\\s+(?:${Packages.PAGE_FILLER}\\s+){0,3}?${Packages.PAGE_WORDS}\\b`,
    `\\b(?:build|make|create|launch|set\\s+up|code|develop)\\s+(?:(?:us|me|our|my|their|the|a|an|new)\\s+){0,3}(?:${Packages.PAGE_FILLER}\\s+){0,3}?${Packages.PAGE_WORDS}\\b`,
  ];

  /**
   * A verb that builds right before the page words ("build a new landing page"): the
   * request builds that page even when it also changes another ("redesign our website and
   * build a new landing page").
   */
  static BUILD_VERB = `\\b(?:build|create|develop)\\s+(?:(?:us|me|our|my|their|the|a|an|new)\\s+){0,3}(?:${Packages.PAGE_FILLER}\\s+){0,3}?(${Packages.PAGE_WORDS})\\b`;

  /**
   * Patterns that say a request changes a page that exists: a change word shortly before
   * or after the page words ("translate our website", "our homepage updated").
   */
  static CHANGE_PATTERNS = [
    `\\b${Packages.CHANGE_WORDS}\\s+(?:[\\w'-]+\\s+){0,4}?${Packages.PAGE_WORDS}\\b`,
    `\\b${Packages.PAGE_WORDS}\\s+(?:[\\w'-]+\\s+){0,2}?${Packages.CHANGE_WORDS}\\b`,
  ];

  /**
   * The words a client may use for each page kind, as patterns.
   */
  static PAGE_KIND_WORDS = {
    design: "designs?|mock-?ups?|wireframes?|figma\\s+files?|layouts?|visuals?|ui",
    frontend: "front[- ]?end|build|code|coding|html|development",
    copy: "copy|copywriting|text|texts|words|wording|content",
  };

  /**
   * Say whether a request asks for a page or site to be built (BUILD_PATTERNS) and does
   * not only change one that exists (CHANGE_PATTERNS), or builds one with a verb
   * (BUILD_VERB), whatever else it changes. "A landing page for our app, with our privacy
   * notice translated" builds one, and so does "Redesign our website and build a new
   * landing page"; "Translate our website" and "A new logo for our website" do not. Code
   * cannot read every request: this only decides when the board checks a package list
   * for the page's kinds.
   *
   * :param request: The client's request.
   * :return: The page words found, in lower case, such as "landing page", or null when it
   *   builds none.
   */
  static pageToBuild(request) {
    const text = String(request || "");
    const page = new RegExp(`\\b${Packages.PAGE_WORDS}\\b`, "i").exec(text);
    if (!page) {
      return null;
    }
    const verb = new RegExp(Packages.BUILD_VERB, "i").exec(text);
    if (verb) {
      return verb[1].toLowerCase().replace(/\s+/g, " ");
    }
    const builds = Packages.BUILD_PATTERNS.some((pattern) => new RegExp(pattern, "i").test(text));
    const changes = Packages.CHANGE_PATTERNS.some((pattern) => new RegExp(pattern, "i").test(text));
    return builds && !changes ? page[0].toLowerCase().replace(/\s+/g, " ") : null;
  }

  /**
   * Say whether the client said one page kind is done or theirs already: "we already have
   * the design", "our own copy", "the design is done", "no copy", "we'll write the text".
   *
   * :param request: The client's request.
   * :param kind: One of PAGE_KINDS.
   * :return: True when the request excuses that kind.
   */
  static kindExcused(request, kind) {
    const words = `(?:${Packages.PAGE_KIND_WORDS[kind]})`;
    const patterns = [
      `\\b(?:already|our\\s+own|my\\s+own|their\\s+own|existing|finished|ready-made)\\b(?:\\s+[\\w'-]+){0,4}?\\s+${words}\\b`,
      `\\b${words}\\b(?:\\s+[\\w'-]+){0,3}?\\s+(?:is|are|was|were|'s)\\s+(?:already\\s+)?(?:done|ready|finished|written|complete|made|built|covered|sorted)\\b`,
      `\\b${words}\\b(?:\\s+[\\w'-]+){0,3}?\\s+already\\s+(?:exists?|done|written|made|finished|built)\\b`,
      `\\b(?:no|without|skip|except|minus)\\s+(?:the\\s+|any\\s+)?${words}\\b`,
      `\\b${words}\\b\\s+(?:is\\s+|are\\s+)?not\\s+needed\\b`,
      `\\b(?:we|i)(?:\\s+will|'ll|\\s+can)\\s+(?:write|do|supply|provide|handle|bring|make)\\s+(?:the\\s+|our\\s+|my\\s+|all\\s+the\\s+)?${words}\\b`,
    ];
    return patterns.some((pattern) => new RegExp(pattern, "i").test(String(request || "")));
  }

  /**
   * Check that a package list for a page or site to build has design, frontend and copy,
   * unless the client said one is already done. Lists for anything else, and an empty
   * list, pass.
   *
   * :param request: The client's request on the board.
   * :param list: The packages, each with a kind.
   * :param said: Optional: the visitor's other messages, which may excuse a kind too.
   * :return: {page, missing}: the page words and the missing kinds in PAGE_KINDS order,
   *   or null when nothing is missing.
   */
  static missingPageKinds(request, list, said = []) {
    if (!Array.isArray(list) || !list.length) {
      return null;
    }
    const page = Packages.pageToBuild(request);
    if (page === null) {
      return null;
    }
    // The visitor may say a part is done in the request or in any later message, such as
    // their answer to the assistant's question "Is the copy done?" (once "Yes,
    // the copy is done" in the chat was not read, and the same question came back).
    const words = [request, ...(Array.isArray(said) ? said : [])].map((text) => String(text || "")).join("\n");
    const kinds = list.map((item) => item && item.kind);
    const missing = Packages.PAGE_KINDS.filter((kind) => !kinds.includes(kind) && !Packages.kindExcused(words, kind));
    return missing.length ? {page: page, missing: missing} : null;
  }

  /**
   * Write the refusal for a page's package list that leaves out a kind.
   *
   * :param found: The result of missingPageKinds().
   * :return: The refusal.
   */
  static missingPageRefusal(found) {
    return Packages.refusal(`A page or site needs design, frontend and copy unless the visitor said one is already done; missing: ${found.missing.join(", ")}. Add the missing packages and record the whole list again, or ask the visitor which part is done.`, "packages");
  }

  /**
   * List the package kind ids, in the table's order.
   *
   * :return: The ids.
   */
  static ids() {
    const ids = [];
    for (const kind of Packages.KINDS) {
      ids.push(kind.id);
    }
    return ids;
  }

  /**
   * List the size ids, smallest first.
   *
   * :return: The ids.
   */
  static sizeIds() {
    const ids = [];
    for (const size of Packages.SIZES) {
      ids.push(size.id);
    }
    return ids;
  }

  /**
   * Find a kind by id.
   *
   * :param id: The kind's id.
   * :return: The kind, or null when no kind has that id.
   */
  static kind(id) {
    for (const kind of Packages.KINDS) {
      if (kind.id === id) {
        return kind;
      }
    }
    return null;
  }

  /**
   * Find a size by id.
   *
   * :param id: The size's id.
   * :return: The size, or null when no size has that id.
   */
  static size(id) {
    for (const size of Packages.SIZES) {
      if (size.id === id) {
        return size;
      }
    }
    return null;
  }

  /**
   * List the kinds as plain data, for the board's read action.
   *
   * :return: One {id, label} per kind.
   */
  static kinds() {
    const kinds = [];
    for (const kind of Packages.KINDS) {
      kinds.push({
        id: kind.id,
        label: kind.label,
      });
    }
    return kinds;
  }

  /**
   * List the sizes as plain data, for the board's read action.
   *
   * :return: One {id, label} per size.
   */
  static sizes() {
    const sizes = [];
    for (const size of Packages.SIZES) {
      sizes.push({
        id: size.id,
        label: size.label,
      });
    }
    return sizes;
  }

  /**
   * Return Guild Street's reference hours for a kind at a size: a typical range, never a
   * quote.
   *
   * :param kind: A kind id.
   * :param size: A size id.
   * :return: [min, max], a copy.
   */
  static typicalHours(kind, size) {
    return [...Packages.kind(kind).referenceHours[size]];
  }

  /**
   * Write a range of hours as the page shows it.
   *
   * :param range: [min, max].
   * :return: Such as "16–32 hours".
   */
  static rangeText(range) {
    return range[0] === range[1] ? `${range[0]} hours` : `${range[0]}–${range[1]} hours`;
  }

  /**
   * Explain the kinds in one line, for an action's input description.
   *
   * :return: Such as "design (visual and UI design), logo (a logo or brand mark), ...".
   */
  static kindsHelp() {
    const parts = [];
    for (const kind of Packages.KINDS) {
      parts.push(`${kind.id} (${kind.hint})`);
    }
    return parts.join(", ");
  }

  /**
   * Explain the sizes in one line, for an action's input description.
   *
   * :return: Such as "small (one page, one asset or a few changes), ...".
   */
  static sizesHelp() {
    const parts = [];
    for (const size of Packages.SIZES) {
      parts.push(`${size.id} (${size.hint})`);
    }
    return parts.join(", ");
  }

  /**
   * Build a refusal: nothing changed, and the reason says what to fix.
   *
   * :param reason: The message for the visitor.
   * :param field: The input the message is about.
   * :return: The refusal.
   */
  static refusal(reason, field) {
    return {
      ok: false,
      reason: reason,
      field: field,
    };
  }

  /**
   * Say what keeps a label from being sent to members, and what to remove. Members'
   * agents see each label in the request the desk sends them, so a label holds no digit
   * at all (no amount, phone number or date), no other numeral either (such as "½", "Ⅱ",
   * "①" or "²"), no currency symbol, no word that only states a budget or a currency, no
   * amount in words with a currency, nothing shaped like an email address, no tab, line
   * break or other control character, and at most MAX_LABEL characters and
   * MAX_LABEL_WORDS words, without the language of its words at its end (js/languages.js). It cannot tell a person's name from a word, so the visitor
   * still checks the exact sentence for each member before approving the contact.
   *
   * A label also goes to the arbiter when the client settles terms, so every character
   * the arbiter's own label rule refuses (any numeral, currency sign, control character
   * or line separator: isLabel in services/arbiter/src/settle.js) is refused here first.
   * tests/contract.test.mjs runs both rules on the same labels.
   *
   * :param label: The trimmed label.
   * :param kindLabel: The package kind's name, such as "Logo", for the message.
   * :return: The reason the label is refused, saying what to remove, or null when it may
   *   be sent.
   */
  static labelProblem(label, kindLabel) {
    const where = `the ${kindLabel} package's label: members see it.`;
    if (/\p{Nd}/u.test(label)) {
      return `Remove the digits from ${where}`;
    }
    const numeral = /\p{N}/u.exec(label);
    if (numeral) {
      return `Remove "${numeral[0]}" from ${where} A label holds no number of any kind.`;
    }
    if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) {
      return `Keep the ${kindLabel} package's label on one line, with no tabs or other control characters: members see it.`;
    }
    const money = Packages.MONEY_WORDS.exec(label) || Packages.AMOUNT_IN_WORDS.exec(label);
    if (/\p{Sc}/u.test(label) || money) {
      const what = money ? `"${money[0]}"` : "the currency sign";
      return `Remove ${what} from ${where} Budgets and amounts stay with you.`;
    }
    for (const shape of Packages.EMAIL_SHAPES) {
      if (shape.test(label)) {
        return `Remove the email address from ${where}`;
      }
    }
    const {base} = Languages.split(label);
    if (base.length > Packages.MAX_LABEL || base.split(/\s+/).length > Packages.MAX_LABEL_WORDS || label.length > Packages.MAX_WITH_LANGUAGE) {
      return `Keep the ${kindLabel} package's label to ${Packages.LABEL_LIMIT}: members see it.`;
    }
    return null;
  }

  /**
   * Find the first kind a list has more than once. A board has one package of each kind: a
   * package is known by its kind on the board, in the members' replies, the schedule and the
   * arbiter's request (planning/t41-repeated-kinds.md). Two pieces of one kind are therefore
   * one package, whose label names both.
   *
   * :param list: The packages, unchecked.
   * :return: {kind, labels}: the kind, from KINDS, and the pieces' labels as given, or null.
   */
  static repeatedKind(list) {
    for (const kind of Packages.KINDS) {
      const same = list.filter((item) => item !== null && typeof item === "object" && item.kind === kind.id);
      if (same.length > 1) {
        return {kind: kind, labels: same.map((item) => (typeof item.label === "string" && item.label.trim()) || kind.label)};
      }
    }
    return null;
  }

  /**
   * Say whether a package's label names a piece of work: whether it has a word of the piece's
   * own label that the other pieces' labels do not have. A language counts only when it is the
   * piece's one own word: "Website copy in English" does not name "our menu in English". A
   * piece with no word of its own cannot be told apart, and counts as named.
   *
   * :param label: The package's label.
   * :param piece: The piece's label.
   * :param others: The other pieces' labels.
   * :return: True when it is named.
   */
  static namesPiece(label, piece, others) {
    const words = (text) => text.toLowerCase().match(/\p{L}{3,}/gu) || [];
    const known = new Set(["and", "the", "for", "our", "your", ...others.flatMap(words)]);
    const own = words(piece).filter((word) => !known.has(word));
    const things = own.filter((word) => !Languages.named(word).length);
    const held = words(label);
    return !own.length || (things.length ? things : own).some((word) => held.includes(word));
  }

  /**
   * Check a whole package list and return it cleaned, without changing anything.
   *
   * Each package has a kind from KINDS, used once, a size from SIZES, a label, and
   * optionally the kind of another package in the list that it follows.
   *
   * :param list: The packages, each {kind, size, label, follows}.
   * :return: {ok: true, packages} with trimmed labels and follows null when none, or a
   *   refusal that names the first problem.
   */
  static check(list) {
    if (!Array.isArray(list)) {
      return Packages.refusal("Give the packages as a list.", "packages");
    }
    // Before the cap: with the pieces of one kind together, the list may fit.
    const repeated = Packages.repeatedKind(list);
    if (repeated !== null) {
      const labels = repeated.labels.map((label) => `“${label}”`);
      return Packages.refusal(`A board holds one ${repeated.kind.label} package, and this list has ${labels.length}: ${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}. Make them one package, named in one label of at most ${Packages.LABEL_LIMIT}.`, "kind");
    }
    if (list.length > Packages.MAX_PACKAGES) {
      // Say what to do, so the splitter records once more instead of asking the visitor
      // (the cap and the page's kinds once made a loop of questions).
      return Packages.refusal(`A board holds at most ${Packages.MAX_PACKAGES} packages; this list has ${list.length}. Record ${Packages.MAX_PACKAGES} now, work the visitor asked for before copy they did not ask for, and give the rest in leftOut: the page tells the visitor, who can swap it in.`, "packages");
    }
    const packages = [];
    for (const item of list) {
      if (item === null || typeof item !== "object") {
        return Packages.refusal("Each package needs a kind, a size and a label.", "packages");
      }
      const kind = Packages.kind(item.kind);
      if (kind === null) {
        return Packages.refusal(`There is no package kind "${item.kind}". Use one of: ${Packages.ids().join(", ")}.`, "kind");
      }
      if (Packages.size(item.size) === null) {
        return Packages.refusal(`Give the ${kind.label} package a size: ${Packages.sizeIds().join(", ")}.`, "size");
      }
      const label = typeof item.label === "string" ? item.label.trim() : "";
      if (!label) {
        return Packages.refusal(`Give the ${kind.label} package a short label.`, "label");
      }
      const problem = Packages.labelProblem(label, kind.label);
      if (problem !== null) {
        return Packages.refusal(problem, "label");
      }
      const follows = item.follows === undefined || item.follows === null || item.follows === "" ? null : item.follows;
      packages.push({
        kind: item.kind,
        size: item.size,
        label: label,
        follows: follows,
      });
    }
    const order = Packages.checkOrder(packages);
    if (order !== null) {
      return order;
    }
    return {
      ok: true,
      packages: packages,
    };
  }

  /**
   * Check that each "follows" names another package in the list and that no package
   * waits, directly or through others, for itself.
   *
   * :param packages: The packages, already checked one by one.
   * :return: A refusal, or null when the order is valid.
   */
  static checkOrder(packages) {
    const byKind = new Map();
    for (const item of packages) {
      byKind.set(item.kind, item);
    }
    for (const item of packages) {
      if (item.follows === null) {
        continue;
      }
      const label = Packages.kind(item.kind).label;
      if (item.follows === item.kind) {
        return Packages.refusal(`The ${label} package cannot follow itself.`, "follows");
      }
      if (!byKind.has(item.follows)) {
        return Packages.refusal(`The ${label} package follows "${item.follows}", which is not in the list.`, "follows");
      }
    }
    // Every "follows" now names a package in the list, so each chain can be walked.
    for (const item of packages) {
      const label = Packages.kind(item.kind).label;
      // With at most four packages, a chain longer than the list is a loop.
      let current = item;
      for (let step = 0; step <= packages.length; step += 1) {
        if (current.follows === null) {
          break;
        }
        current = byKind.get(current.follows);
        if (current === item) {
          return Packages.refusal(`The ${label} package waits for itself through the packages it follows.`, "follows");
        }
      }
    }
    return null;
  }

  /**
   * The order the reasons a package waits are read in: the member's own rule first, so it
   * reads as the reason, then the client's board, then the same member's previous package.
   */
  static WAIT_ORDER = ["member-rule", "request", "same-member"];

  /**
   * Say why one package waits for another, in the same short words on the board's team
   * options and on the signed term sheet. The reasons are TeamSchedule's (team-schedule.js):
   * "member-rule" (the member's own start rule, from their site), "request" (the client's
   * board says so) and "same-member" (the member's previous package). The three cases of
   * rule and board read:
   *   the board only:  "your board"
   *   the rule only:   "JP's own rule"
   *   both:            "JP's own rule; your board agrees"
   * and the same member's previous package adds "same member".
   *
   * :param member: The name of the member who takes the waiting package, such as "JP".
   * :param because: The reasons, in any order. Any other reason is kept as written.
   * :return: The words, without brackets, such as "JP's own rule; your board agrees".
   */
  static waitWhy(member, because) {
    const order = (reason) => {
      const index = Packages.WAIT_ORDER.indexOf(reason);
      return index === -1 ? Packages.WAIT_ORDER.length : index;
    };
    const reasons = [...new Set(because)].sort((left, right) => order(left) - order(right));
    const ruled = reasons.includes("member-rule");
    return reasons.map((reason) => {
      if (reason === "member-rule") {
        return `${member}'s own rule`;
      }
      if (reason === "request") {
        return ruled ? "your board agrees" : "your board";
      }
      if (reason === "same-member") {
        return "same member";
      }
      return reason;
    }).join("; ");
  }
}
