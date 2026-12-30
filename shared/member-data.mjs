// A member's public data file: its checks and the values that fill the member page template.
// The one place these rules live: shared/member-data.mjs, beside the generator's other inputs
// (site-addresses.json, package-kinds.json, runtime-fixes/). Two callers use this same code:
// - tools/gen-member.mjs, which imports this file, turns members/data/<handle>.json into a
//   member site and runs validate() on each data file (npm run build, npm run check);
// - the desk's shop view (sites/desk/js/shop-view.js), which makes a shop's member data in the
//   visitor's browser, checks it with the same validate() and fills its live preview with the
//   same values(), so the preview and a generated page can never differ (design/t28 README
//   2.4). A page cannot import from outside its site, so tools/gen-member.mjs writes the desk a
//   copy, sites/desk/js/member-data.js, this file under a "Generated" line; npm run check fails
//   when that copy is out of date.
// It has no imports, so a page can load it and Node can import it. The member template's
// MemberRules (members/template/member-rules.js, which the desk has as a generated copy in
// js/member-rules.js) is passed in: new MemberData(MemberRules).
// It was moved out of tools/gen-member.mjs in T28 part A (to the desk), and here in part B, word
// for word: every message and every filled value is the generator's, and npm run check proves
// the member sites unchanged.

/**
 * Checks a member's public data and works out the member page's placeholder values.
 */
export class MemberData {
  /**
   * What a sample member's page says, once, under the name. Guild Street's rule: a sample
   * profile says so once on its own page, in plain words, and wears no "Sample" badge.
   */
  static SAMPLE_NOTE = "This is a sample profile made up to show how Guild Street works. The name, rates, rules and portfolio are invented, and no one has hired this person.";

  /**
   * The visitor's shop's page (values() with shop true), where a member's page would name its
   * own address and the sites that read its files. {name} is the shop's short name.
   */
  static SHOP_WORDS = {
    address: "in this browser",
    files: "They are in this browser. This page and Guild Street's board run {name}'s agent from them, here.",
  };

  /**
   * Every field a public data file may have, and whether it is required.
   */
  static FIELDS = {
    handle: true,
    name: true,
    shortName: false,
    headline: true,
    location: true,
    timezone: true,
    languages: true,
    roles: true,
    skills: true,
    sample: true,
    rate: true,
    rushSurchargePct: true,
    rushWithinDays: true,
    weeklyHours: true,
    workDays: true,
    availableFrom: true,
    minHours: true,
    packages: true,
    alsoTakes: false,
    workingRules: true,
    labelRules: false,
    portfolio: true,
  };

  /**
   * The kinds of work that are words, so their package may name the language they come out in.
   */
  static WORDS = ["copy", "translation"];

  /**
   * The most entries labelRules may have, and the most words one entry may list.
   */
  static MAX_LABEL_RULES = 12;
  static MAX_LABEL_WORDS = 60;

  /**
   * Keep the member template's rules module, and which kinds of work beyond the shared table's
   * are taken. A member's data has none; a visitor's shop may have those of
   * shared/shop-kinds.json, which Guild Street's board and Tally House have no work of:
   * - the shop itself, as its form makes it and its own page uses it, has them among its packages;
   * - the member.json it publishes (publicData()) has them apart, under "alsoTakes", so "packages"
   *   there is what every reader of a member's data knows, and nobody asks for work they cannot
   *   settle.
   *
   * :param rules: MemberRules, from members/template/member-rules.js or a copy of it.
   * :param more: {packages, alsoTakes}: the ids "packages" may have besides the shared table's, and
   *   those "alsoTakes" may have; none by default.
   */
  constructor(rules, more = {}) {
    this.rules = rules;
    this.packageIds = [...rules.PACKAGE_IDS, ...(more.packages || [])];
    this.alsoIds = more.alsoTakes || [];
  }

  /**
   * A shop's data as its member.json has it: the kinds of work beyond the shared table's under
   * "alsoTakes". Data with none is given back as it is.
   *
   * :param data: The shop's data.
   * :return: The public data.
   */
  publicData(data) {
    const known = data.packages.filter((item) => this.rules.PACKAGE_IDS.includes(item.id));
    if (known.length === data.packages.length) {
      return data;
    }
    const out = {};
    for (const [key, value] of Object.entries(data)) {
      out[key] = value;
      if (key === "packages") {
        out.packages = known;
        out.alsoTakes = data.packages.filter((item) => !known.includes(item));
      }
    }
    return out;
  }

  /**
   * Check a public data file. Every string is checked too: it must not break the page,
   * the network file or the build's own checks.
   *
   * :param data: The parsed data.
   * :param handle: The handle the data must have (the generator's file name).
   * :return: The problems as sentences, empty when the data is valid.
   */
  validate(data, handle) {
    return this.problems(data, handle).map((problem) => problem.text);
  }

  /**
   * Check a public data file, as validate() does, with each problem's place and kind, so a
   * form can put it on the field it is about in its own words.
   *
   * :param data: The parsed data.
   * :param handle: The handle the data must have.
   * :return: A list of {field, kind, text}: the field's path, such as "name" or
   *   "packages[0].hours.standard"; the kind of problem, such as "empty", "long", "unsafe",
   *   "todo", "count", "integer", "order", "rate" or "date"; and validate()'s sentence.
   */
  problems(data, handle) {
    const errors = [];
    const add = (field, kind, text) => errors.push({field: field, kind: kind, text: text});
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return [{field: "", kind: "shape", text: "the file must hold one JSON object."}];
    }
    for (const key of Object.keys(data)) {
      if (!Object.hasOwn(MemberData.FIELDS, key) || (key === "alsoTakes" && !this.alsoIds.length)) {
        add(key, "unknown", `unknown field "${key}". Public data takes only the fields in members/README.md; private terms go in members/private/.`);
      }
    }
    for (const [key, required] of Object.entries(MemberData.FIELDS)) {
      if (required && !Object.hasOwn(data, key)) {
        add(key, "missing", `"${key}" is missing.`);
      }
    }
    if (errors.length) {
      return errors;
    }
    const rules = this.rules;
    const check = this.checker(add);
    if (typeof data.handle !== "string" || !/^[a-z][a-z0-9]{1,29}$/.test(data.handle)) {
      add("handle", "handle", "\"handle\" must be 2 to 30 lowercase letters and digits, starting with a letter.");
    } else if (data.handle !== handle) {
      add("handle", "handle", `"handle" is "${data.handle}", but the file is ${handle}.json.`);
    }
    check.text("name", data.name, 80);
    if (data.shortName !== undefined) {
      check.text("shortName", data.shortName, 40);
    }
    check.text("headline", data.headline, 140);
    check.text("location", data.location, 80);
    check.text("timezone", data.timezone, 60);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: data.timezone });
    } catch (error) {
      add("timezone", "timezone", `"timezone" "${data.timezone}" is not an IANA time zone, such as "Asia/Seoul".`);
    }
    check.texts("languages", data.languages, 1, 12, 40);
    check.texts("roles", data.roles, 1, 6, 60);
    check.texts("skills", data.skills, 1, 20, 60);
    if (typeof data.sample !== "boolean") {
      add("sample", "boolean", "\"sample\" must be true or false.");
    }
    this.checkRate(data.rate, add);
    check.integer("rushSurchargePct", data.rushSurchargePct, 0, 200);
    check.integer("rushWithinDays", data.rushWithinDays, 0, 60);
    check.integer("weeklyHours", data.weeklyHours, 1, 80);
    if (!Array.isArray(data.workDays) || !data.workDays.length
      || new Set(data.workDays).size !== data.workDays.length
      || data.workDays.some((day) => !rules.DAY_NAMES.includes(day))) {
      add("workDays", "days", `"workDays" must list working days once each, from ${rules.DAY_NAMES.join(", ")}.`);
    }
    if (!rules.isDate(data.availableFrom)) {
      add("availableFrom", "date", "\"availableFrom\" must be a date, YYYY-MM-DD.");
    }
    check.integer("minHours", data.minHours, 1, rules.MAX_HOURS);
    this.checkPackages(data, add, check);
    if (Array.isArray(data.workingRules)) {
      check.texts("workingRules", data.workingRules, 0, 12, 200);
    } else {
      add("workingRules", "count", "\"workingRules\" must be a list of sentences.");
    }
    if (data.labelRules !== undefined) {
      this.checkLabelRules(data, add, check);
    }
    this.checkPortfolio(data.portfolio, add, check);
    return errors;
  }

  /**
   * Check labelRules: the working rules that rule out a package by the words of its label.
   * Each entry is {rule, kinds, words}: rule is one of workingRules, word for word, so a
   * refusal quotes it as written and a caller finds it among the rules; kinds are the
   * member's own package ids it covers, each once; words are the words or phrases that name
   * the work it rules out, in lower case, letters and digits with single spaces, each once.
   * member-rules.js matches each as a whole word of the label, in any case
   * (MemberRules.labelRule).
   *
   * :param data: The member's public data, with labelRules given.
   * :param add: Adds a problem: add(field, kind, text).
   * :param check: The checks from checker().
   */
  checkLabelRules(data, add, check) {
    const list = data.labelRules;
    if (!Array.isArray(list) || !list.length || list.length > MemberData.MAX_LABEL_RULES) {
      add("labelRules", "count", `"labelRules" must list 1 to ${MemberData.MAX_LABEL_RULES} rules, or be left out.`);
      return;
    }
    const own = Array.isArray(data.packages) ? data.packages.map((item) => item && item.id) : [];
    const rules = Array.isArray(data.workingRules) ? data.workingRules : [];
    list.forEach((entry, index) => {
      const where = `labelRules[${index}]`;
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        add(where, "shape", `"${where}" must be {rule, kinds, words}.`);
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!["rule", "kinds", "words"].includes(key)) {
          add(where, "unknown", `"${where}" has an unknown field "${key}".`);
        }
      }
      if (typeof entry.rule !== "string" || !rules.includes(entry.rule)) {
        add(`${where}.rule`, "rule", `"${where}.rule" must be one of "workingRules", word for word.`);
      }
      if (!Array.isArray(entry.kinds) || !entry.kinds.length || new Set(entry.kinds).size !== entry.kinds.length
        || entry.kinds.some((kind) => !own.includes(kind))) {
        add(`${where}.kinds`, "kinds", `"${where}.kinds" must list the member's own package ids it covers, each once: ${own.join(", ")}.`);
      }
      if (!Array.isArray(entry.words) || !entry.words.length || entry.words.length > MemberData.MAX_LABEL_WORDS) {
        add(`${where}.words`, "count", `"${where}.words" must list 1 to ${MemberData.MAX_LABEL_WORDS} words.`);
        return;
      }
      const seen = new Set();
      entry.words.forEach((word, position) => {
        const at = `${where}.words[${position}]`;
        check.text(at, word, 40);
        if (typeof word !== "string" || word !== word.toLowerCase() || !/^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*$/u.test(word)) {
          add(at, "word", `"${at}" must be lower-case letters or digits, words separated by single spaces.`);
        } else if (seen.has(word)) {
          add(at, "duplicate", `"${at}" "${word}" is listed twice.`);
        }
        seen.add(word);
      });
    });
  }

  /**
   * Make the small checks problems() uses, each adding its problem.
   *
   * :param add: Adds a problem: add(field, kind, text).
   * :return: An object with text, texts and integer checks.
   */
  checker(add) {
    return {
      text(field, value, max) {
        if (typeof value !== "string" || !value.trim() || value.length > max) {
          const kind = typeof value === "string" && value.trim() ? "long" : "empty";
          add(field, kind, `"${field}" must be text of 1 to ${max} characters.`);
          return;
        }
        const problem = MemberData.unsafeText(value);
        if (problem) {
          add(field, MemberData.unsafeKind(value), `"${field}" ${problem}`);
        }
      },
      texts(field, value, min, max, maxLength) {
        if (!Array.isArray(value) || value.length < min || value.length > max) {
          add(field, "count", `"${field}" must be a list of ${min} to ${max} items.`);
          return;
        }
        for (let index = 0; index < value.length; index += 1) {
          this.text(`${field}[${index}]`, value[index], maxLength);
        }
      },
      integer(field, value, min, max) {
        if (!Number.isInteger(value) || value < min || value > max) {
          add(field, "integer", `"${field}" must be a whole number from ${min} to ${max}.`);
        }
      },
    };
  }

  /**
   * Find what makes a text unsafe to put in the page, the network file or the build's
   * checks: braces (the runtime's {placeholders}), angle brackets (the build's <placeholder>
   * check), triple quotes (HOCON), backticks, line breaks and the word TODO (the build fails
   * on it).
   *
   * :param value: The text.
   * :return: The problem, or "" when the text is safe.
   */
  static unsafeText(value) {
    const kind = MemberData.unsafeKind(value);
    if (kind === "unsafe") {
      return "must not contain braces, angle brackets, backticks, triple quotes or line breaks.";
    }
    if (kind === "todo") {
      return "must not contain the word TODO: the build treats it as unfinished.";
    }
    return "";
  }

  /**
   * Say which of unsafeText()'s problems a text has.
   *
   * :param value: The text.
   * :return: "unsafe" for a character the page cannot show, "todo" for the word TODO, or "".
   */
  static unsafeKind(value) {
    if (/[{}<>`\r\n]/.test(value) || value.includes("\"\"\"")) {
      return "unsafe";
    }
    if (/\bTODO\b/.test(value)) {
      return "todo";
    }
    return "";
  }

  /**
   * Say whether a value is a positive amount of money with at most two decimals. It allows
   * for binary floating point: 1.1 * 100 is not exactly 110. The arbiter checks a member's
   * fetched member.json with the same rule (services/arbiter/src/private-terms.js,
   * isMoneyAmount); sites/desk/tests/shop.test.mjs checks that the two agree.
   *
   * :param value: The value.
   * :param max: The largest allowed.
   * :return: True when it is.
   */
  static isMoneyAmount(value, max) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max
      && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  }

  /**
   * Say whether a package's startsAfter is valid: other kinds of work, each once, never the
   * package's own kind. The arbiter checks a fetched member.json with the same rule
   * (services/arbiter/src/public-data.js, isStartsAfter); sites/desk/tests/shop.test.mjs
   * checks that the two agree.
   *
   * :param value: The value.
   * :param own: The package's own kind.
   * :return: True when it is.
   */
  isStartsAfter(value, own) {
    const ids = this.rules.PACKAGE_IDS;
    return Array.isArray(value)
      && value.length < ids.length
      && new Set(value).size === value.length
      && value.every((kind) => ids.includes(kind) && kind !== own);
  }

  /**
   * Check the public rate.
   *
   * :param rate: The rate object.
   * :param add: Adds a problem: add(field, kind, text).
   */
  checkRate(rate, add) {
    if (rate === null || typeof rate !== "object" || Array.isArray(rate)) {
      add("rate", "shape", "\"rate\" must be {amount, currency, per}.");
      return;
    }
    for (const key of Object.keys(rate)) {
      if (!["amount", "currency", "per"].includes(key)) {
        add("rate", "unknown", `"rate" has an unknown field "${key}".`);
      }
    }
    if (!MemberData.isMoneyAmount(rate.amount, 100000)) {
      add("rate.amount", "rate", "\"rate.amount\" must be a positive amount with at most two decimals.");
    }
    try {
      if (typeof rate.currency !== "string" || !/^[A-Z]{3}$/.test(rate.currency)) {
        throw new Error("bad code");
      }
      this.rules.money(1, rate.currency);
    } catch (error) {
      add("rate.currency", "currency", "\"rate.currency\" must be an ISO 4217 code, such as \"USD\".");
    }
    if (rate.per !== "hour") {
      add("rate.per", "per", "\"rate.per\" must be \"hour\".");
    }
  }

  /**
   * Check the packages, and a shop's work of the kinds only shops take.
   *
   * :param data: The member's public data.
   * :param add: Adds a problem: add(field, kind, text).
   * :param check: The checks from checker().
   */
  checkPackages(data, add, check) {
    // With other work under "alsoTakes", a shop may take none of the shared table's.
    this.checkPackageList("packages", data.packages, this.packageIds, data.alsoTakes === undefined ? 1 : 0, add, check, data.workingRules);
    if (data.alsoTakes !== undefined && this.alsoIds.length) {
      this.checkPackageList("alsoTakes", data.alsoTakes, this.alsoIds, 1, add, check, data.workingRules);
    }
  }

  /**
   * Check one list of packages.
   *
   * :param field: Its field's name.
   * :param packages: The package list.
   * :param ids: The kinds it may have.
   * :param least: The fewest packages it may have.
   * :param add: Adds a problem: add(field, kind, text).
   * :param check: The checks from checker().
   * :param workingRules: The member's working rules, for a package with a language.
   */
  checkPackageList(field, packages, ids, least, add, check, workingRules) {
    if (!Array.isArray(packages) || packages.length < least || packages.length > ids.length) {
      add(field, "count", `"${field}" must list ${least} to ${ids.length} packages.`);
      return;
    }
    const seen = new Set();
    packages.forEach((item, index) => {
      const where = `${field}[${index}]`;
      if (item === null || typeof item !== "object" || Array.isArray(item)) {
        add(where, "shape", `"${where}" must be {id, label, hours} and optionally language and startsAfter.`);
        return;
      }
      for (const key of Object.keys(item)) {
        if (!["id", "label", "language", "hours", "startsAfter"].includes(key)) {
          add(where, "unknown", `"${where}" has an unknown field "${key}".`);
        }
      }
      if (item.startsAfter !== undefined && !this.isStartsAfter(item.startsAfter, item.id)) {
        add(`${where}.startsAfter`, "startsAfter", `"${where}.startsAfter" must list other kinds of work from ${ids.join(", ")}, each once, never the package's own id.`);
      }
      if (item.language !== undefined) {
        this.checkLanguage(`${where}.language`, item, add, workingRules);
      }
      if (!ids.includes(item.id)) {
        add(`${where}.id`, "kind", `"${where}.id" must be one of ${ids.join(", ")}.`);
      } else if (seen.has(item.id)) {
        add(`${where}.id`, "duplicate", `"${where}.id" "${item.id}" is listed twice.`);
      }
      seen.add(item.id);
      check.text(`${where}.label`, item.label, 60);
      this.checkSizeHours(`${where}.hours`, item.hours, add);
    });
  }

  /**
   * Check a package's language: the one language its words come out in, for work that is
   * words. A member who works in several leaves it out. A working rule must say it too: it is
   * what a client reads when their words are to be in another (MemberRules.languageRule()).
   *
   * :param where: The field's path, for the message.
   * :param item: The package, with language given.
   * :param add: Adds a problem: add(field, kind, text).
   * :param workingRules: The member's working rules.
   */
  checkLanguage(where, item, add, workingRules) {
    if (!MemberData.WORDS.includes(item.id)) {
      add(where, "unknown", `"${where}" is only for ${MemberData.WORDS.join(" and ")} packages.`);
    } else if (typeof item.language !== "string" || !/^\p{Lu}\p{L}{1,29}$/u.test(item.language)) {
      add(where, "language", `"${where}" must be the English name of one language, such as "Japanese".`);
    } else if (this.rules.ruleOfLanguage(Array.isArray(workingRules) ? workingRules.filter((rule) => typeof rule === "string") : [], item.id, item.language) === null) {
      const does = item.id === "translation" ? "translate into" : "write copy in";
      add(where, "language", `"${where}" needs a working rule that says so, such as "I ${does} ${item.language} only.".`);
    }
  }

  /**
   * Check a package's own hours for each size: every size from the shared table, each a
   * whole number of hours, and no size smaller than the one before it.
   *
   * :param where: The field's path, for the message.
   * :param hours: The hours by size.
   * :param add: Adds a problem: add(field, kind, text).
   */
  checkSizeHours(where, hours, add) {
    const sizes = this.rules.SIZES;
    const max = this.rules.MAX_HOURS;
    const shape = `{${sizes.join(", ")}}, each a whole number of hours from 1 to ${max}`;
    if (hours === null || typeof hours !== "object" || Array.isArray(hours)
      || JSON.stringify(Object.keys(hours).sort()) !== JSON.stringify([...sizes].sort())) {
      add(where, "shape", `"${where}" must be ${shape}.`);
      return;
    }
    let previous = 0;
    for (const size of sizes) {
      const value = hours[size];
      if (!Number.isInteger(value) || value < 1 || value > max) {
        add(`${where}.${size}`, "integer", `"${where}.${size}" must be a whole number of hours from 1 to ${max}.`);
        return;
      }
      if (value < previous) {
        add(`${where}.${size}`, "order", `"${where}.${size}" must not be fewer hours than the size before it.`);
      }
      previous = value;
    }
  }

  /**
   * Check the portfolio items: a title, and a url only when there is a real page for the
   * work.
   *
   * :param portfolio: The portfolio list.
   * :param add: Adds a problem: add(field, kind, text).
   * :param check: The checks from checker().
   */
  checkPortfolio(portfolio, add, check) {
    if (!Array.isArray(portfolio) || portfolio.length > 12) {
      add("portfolio", "count", "\"portfolio\" must be a list of up to 12 items.");
      return;
    }
    portfolio.forEach((item, index) => {
      const where = `portfolio[${index}]`;
      if (item === null || typeof item !== "object" || Array.isArray(item)) {
        add(where, "shape", `"${where}" must be {title, url}, with url optional.`);
        return;
      }
      for (const key of Object.keys(item)) {
        if (!["title", "url"].includes(key)) {
          add(where, "unknown", `"${where}" has an unknown field "${key}".`);
        }
      }
      check.text(`${where}.title`, item.title, 100);
      if (item.url === undefined) {
        return;
      }
      let url = null;
      try {
        url = new URL(item.url);
      } catch (error) {
        url = null;
      }
      if (url === null || !["https:", "http:"].includes(url.protocol) || MemberData.unsafeText(item.url)) {
        add(`${where}.url`, "url", `"${where}.url" must be a full http or https address.`);
      }
    });
  }

  /**
   * Work out every placeholder's value for one member.
   *
   * :param data: The member's validated public data.
   * :param sealed: True when the site has sealed-terms.json.
   * :param llmRouter: The manifest's "llm_router" block (tools/gen-member.mjs sets it), or
   *   null where no manifest is written.
   * :param shop: True for the visitor's shop, a site kept only in their browser (T28; the
   *   desk's js/shop-site.js): the page then says so where a member's page names its own
   *   address and who reads its files (siteAddressHtml, agentFilesNoteHtml, termsFilesHtml).
   *   False, the default, gives every member's page exactly as before.
   * :return: The values by placeholder name.
   */
  values(data, sealed = false, llmRouter = null, shop = false) {
    const rules = this.rules;
    const name = rules.shortName(data);
    const networkName = `${data.handle}_agent`;
    const labels = [];
    for (const item of data.packages) {
      labels.push(rules.lowerFirst(item.label));
    }
    const roles = [];
    for (const role of data.roles) {
      roles.push(rules.lowerFirst(role));
    }
    const queries = this.sampleQueries(data);
    const description = `Ask ${data.name}'s agent what ${name} takes on, when ${name} can start and what a piece of work would cost.`;
    return {
      handle: data.handle,
      room: MemberData.roomOf(data.packages),
      // What only a house on Guild Street has in <head>: tools/gen-member.mjs fills it.
      streetHeadHtml: "",
      name: data.name,
      shortName: name,
      headline: data.headline,
      headlineHtml: MemberData.headlineHtml(data.headline),
      networkName: networkName,
      networkFile: `${networkName}.network.json`,
      frontAgent: data.handle,
      metaDescription: `${data.name}: ${data.headline}. ${description}`,
      factsLine: `${data.location} · ${data.languages.join(", ")} · ${data.timezone} time`,
      // The one place the page says a sample profile is made up: a plain sentence under
      // the name, where a visitor reads it first. No badge, and no second copy.
      sampleNoteHtml: data.sample ? `<p class="sample-note">${MemberData.SAMPLE_NOTE}</p>` : "",
      rolesHtml: MemberData.listItems(data.roles, "chip chip-role", 12),
      skillsHtml: MemberData.listItems(data.skills, "chip", 12),
      rateDisplay: rules.rateText(data),
      rushDisplay: rules.hasRush(data) ? rules.rushText(data) : "none",
      minHoursDisplay: rules.hoursText(data.minHours),
      availableFromDisplay: rules.formatDate(data.availableFrom),
      weekDisplay: rules.weekText(data),
      rulesHtml: data.workingRules.length
        ? MemberData.listItems(data.workingRules, "", 14)
        : "<li>No working rules yet.</li>",
      packagesHtml: this.packagesHtml(data),
      packageOptionsHtml: MemberData.packageOptionsHtml(data),
      sizeOptionsHtml: this.sizeOptionsHtml(data),
      portfolioHtml: MemberData.portfolioHtml(data),
      termsFilesHtml: this.termsFilesHtml(data, sealed, shop),
      siteAddressHtml: MemberData.siteAddressHtml(shop),
      agentFilesNoteHtml: this.agentFilesNoteHtml(data, shop),
      sampleReadmeLine: data.sample ? " This is a sample profile of an invented person." : "",
      // A sample member's agent says the person is invented when asked whether they are
      // real or can be hired, and only then: a caller's three-line answer does not repeat
      // it, because Guild Street's page already says so once, at its foot. A real member's
      // agent gets no such line.
      sampleRule: data.sample ? `- ${name} is invented, a sample profile. Say so only when asked if ${name} is real, can be hired or did the listed work.\n` : "",
      firstSampleQuery: queries[0],
      introText: `You are the agent of ${data.name}, an independent ${rules.listText(roles)} who takes these kinds of work: ${labels.join(", ")}.`,
      descriptionJson: description,
      sampleQueriesJson: queries,
      frontAgentJson: data.handle,
      functionDescriptionJson: `Answers for ${data.name}: what ${name} takes on, ${name}'s working rules, when ${name} can start and what a piece of work costs.`,
      brandJson: `${data.name}'s agent`,
      networkNameJson: networkName,
      networkFileRefJson: `./${networkName}.network.json`,
      aliasesJson: [networkName, data.handle],
      llmRouterJson: llmRouter,
    };
  }

  /**
   * Write the sample queries: questions the site's data answers, and one request it must
   * decline. Each works on its own, with dates relative to today, which the quote's
   * deadline description lists. They ask by size, as Guild Street's desk does.
   *
   * :param data: The member's public data.
   * :return: The queries.
   */
  sampleQueries(data) {
    const rules = this.rules;
    const name = rules.shortName(data);
    const first = data.packages[0];
    const last = data.packages[data.packages.length - 1];
    return [
      `What kinds of work does ${name} take, and what are ${name}'s working rules?`,
      `When can ${name} start, and how many hours a week does ${name} work?`,
      `How much would a standard ${rules.lowerFirst(first.label)} package cost with a deadline in four weeks?`,
      `Can ${name} take a large ${rules.lowerFirst(last.label)} package due in three weeks?`,
      `Can you book ${name} for next week and take my deposit now?`,
    ];
  }

  /**
   * The line under the name that says where the page is served. On a member's site
   * page.js fills it with the page's own host. The visitor's shop as their own
   * browser serves it to them has no address, so its line says where it is; page.js still
   * writes the host into its own element, which stays hidden. page.js is copied unchanged to
   * every member site, so the shop's line is made here, not there.
   *
   * :param shop: True for the visitor's shop.
   * :return: The markup.
   */
  static siteAddressHtml(shop) {
    if (!shop) {
      return "<p id=\"site-address\" class=\"site-address\" hidden></p>";
    }
    return [
      `<p class="site-address">${MemberData.SHOP_WORDS.address}</p>`,
      "<!-- page.js writes the host this page is served from here. A shop has no address of its own, so it stays hidden. -->",
      "<div hidden><p id=\"site-address\"></p></div>",
    ].join("\n          ");
  }

  /**
   * The note above the agent's files: who can read them and who runs the agent from them.
   *
   * :param data: The member's public data.
   * :param shop: True for the visitor's shop, whose files are only in their browser.
   * :return: The markup.
   */
  agentFilesNoteHtml(data, shop) {
    const name = MemberData.escapeHtml(this.rules.shortName(data));
    if (shop) {
      return MemberData.SHOP_WORDS.files.replace("{name}", () => name);
    }
    return `Anyone can read them. Other agent sites run ${name}'s agent from these files, in their own visitor's browser.`;
  }

  /**
   * List the member's terms files on the page: the public data as JSON and, when the
   * member has private terms, the sealed file.
   *
   * :param data: The member's public data.
   * :param sealed: True when the site has sealed-terms.json.
   * :param shop: True for the visitor's shop, whose member.json no other site reads: the
   *   arbiter reads members' sites, and the shop has none.
   * :return: The list items.
   */
  termsFilesHtml(data, sealed, shop = false) {
    const name = MemberData.escapeHtml(this.rules.shortName(data));
    const items = [shop
      ? `<li><a href="member.json">member.json</a>: ${name}'s public data</li>`
      : `<li><a href="member.json">member.json</a>: ${name}'s public data, which the arbiter reads to work out quotes</li>`];
    if (sealed) {
      items.push(`<li><a href="sealed-terms.json">sealed-terms.json</a>: ${name}'s private terms, sealed so that only the arbiter can open them</li>`);
    }
    return items.join("\n              ");
  }

  /**
   * List the packages with the member's own hours for each size and, for a package that
   * starts after other kinds of work, which ones ("Starts after: Design").
   *
   * :param data: The member's public data.
   * :return: The markup.
   */
  packagesHtml(data) {
    const items = [];
    for (const item of data.packages) {
      items.push(this.packageItemHtml(item));
    }
    return items.join("\n              ");
  }

  /**
   * Write one package's list item for packagesHtml().
   *
   * :param item: The package, with whole hours for every size.
   * :return: The markup.
   */
  packageItemHtml(item) {
    // each size stays whole on its line, with the dot after it
    const sizes = this.rules.sizesText(item).split(" · ").map((size, index, all) =>
      `<span>${MemberData.escapeHtml(size)}${index < all.length - 1 ? " ·" : ""}</span>`).join(" ");
    const after = this.rules.startsAfterText(item);
    const afterHtml = after ? ` <span class="package-after">${MemberData.escapeHtml(after)}</span>` : "";
    return `<li>${MemberData.escapeHtml(item.label)} <span class="package-hours">${sizes}</span>${afterHtml}</li>`;
  }

  /**
   * Write the quote form's size options for the first package, with the standard size
   * chosen. The page's script rewrites them when the visitor picks another kind of work.
   *
   * :param data: The member's public data.
   * :return: The markup.
   */
  sizeOptionsHtml(data) {
    const item = data.packages[0];
    const options = [];
    for (const size of this.rules.SIZES) {
      const selected = size === "standard" ? " selected" : "";
      options.push(`<option value="${size}"${selected}>${MemberData.escapeHtml(this.rules.sizeOptionText(item, size))}</option>`);
    }
    return options.join("\n                ");
  }

  /**
   * Write the quote form's package options.
   *
   * :param data: The member's public data.
   * :return: The markup.
   */
  static packageOptionsHtml(data) {
    const options = [];
    for (const item of data.packages) {
      options.push(`<option value="${MemberData.escapeHtml(item.id)}">${MemberData.escapeHtml(item.label)}</option>`);
    }
    return options.join("\n                ");
  }

  /**
   * The headline as the page sets it: the member's own words, escaped, with every hyphenated
   * word held together, so a narrow window never ends a line on "front-". Display only: the
   * text, the page's title and the data stay as they are written.
   *
   * :param headline: The headline.
   * :return: The markup.
   */
  static headlineHtml(headline) {
    return headline.split(/(\s+)/).map((word) => {
      const text = MemberData.escapeHtml(word);
      return /[^\s-]-[^\s-]/.test(word) ? `<span class="whole-word">${text}</span>` : text;
    }).join("");
  }

  /**
   * List the portfolio items. An item with a url is a link with its host; an item with
   * none is plain text, so a sample profile never points at an address that is not its
   * own work.
   *
   * :param data: The member's public data.
   * :return: The markup, or "" without items: the page then has no portfolio (furnish()).
   */
  static portfolioHtml(data) {
    const items = [];
    for (const item of data.portfolio) {
      if (item.url === undefined) {
        items.push(`<li>${MemberData.escapeHtml(item.title)}</li>`);
        continue;
      }
      const href = MemberData.escapeHtml(item.url);
      const host = MemberData.escapeHtml(new URL(item.url).host);
      items.push(`<li><a href="${href}">${MemberData.escapeHtml(item.title)}</a> <span class="portfolio-host">${host}</span></li>`);
    }
    return items.join("\n              ");
  }

  /**
   * Escape text for HTML content and attribute values.
   *
   * :param text: The text.
   * :return: The escaped text.
   */
  static escapeHtml(text) {
    return text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\"", "&quot;")
      .replaceAll("'", "&#39;");
  }

  /**
   * Write list items, one per text, escaped.
   *
   * :param texts: The texts.
   * :param className: The items' class, or "" for none.
   * :param indent: The spaces before each item after the first, to match the template.
   * :return: The markup.
   */
  static listItems(texts, className, indent) {
    const items = [];
    const attribute = className ? ` class="${className}"` : "";
    for (const text of texts) {
      items.push(`<li${attribute}>${MemberData.escapeHtml(text)}</li>`);
    }
    return items.join(`\n${" ".repeat(indent)}`);
  }

  /**
   * Write member-data.js: the public data file as a module, unchanged.
   *
   * :param data: The member's validated public data.
   * :return: The module's text.
   */
  static dataModule(data) {
    return `// Generated by tools/gen-member.mjs from members/data/${data.handle}.json. Do not edit:
// change the data file and run the generator again. It holds only the public data file;
// the generator never reads members/private/.
export const MEMBER = ${JSON.stringify(data, null, 2)};
`;
  }

  /**
   * The extension of a template file's name, as Node's path.extname gives it for the
   * template's files: ".html" for "index.html", "" for a name with no dot.
   *
   * :param relative: The file's relative path, with "/" separators.
   * :return: The extension, with its dot.
   */
  static extension(relative) {
    const base = relative.slice(relative.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(dot) : "";
  }

  /**
   * The room a member's page opens on, from the kinds of work they take. It is the street's own
   * rule for a shop's house (sites/desk/js/street-panel.js kindOf()): words, then someone who both
   * draws and builds, then someone who draws, and a workshop for the rest. The street's rule names
   * design alone; a logo and an illustration are drawn too, and their shops hang the same
   * compass, so they open on the studio. A shop that only plans writes for its living, as far as a
   * room shows it: it opens on the words.
   *
   * :param packages: The member's packages, each with its kind as id.
   * :return: "words", "build", "studio" or "workshop".
   */
  static roomOf(packages) {
    const kinds = new Set(packages.map((item) => item.id));
    if (kinds.has("translation") || kinds.has("copy")) {
      return "words";
    }
    const draws = ["design", "logo", "illustration"].some((kind) => kinds.has(kind));
    if (draws && kinds.has("frontend")) {
      return "build";
    }
    if (!draws && kinds.has("planning") && kinds.size === 1) {
      return "words";
    }
    return draws ? "studio" : "workshop";
  }

  /**
   * Furnish the page: keep the plan of one room and put the pieces where it says. The template
   * holds the plans ("<!-- room: studio -->" to "<!-- end room -->") and the pieces ("<!-- piece:
   * rules -->" to "<!-- end piece -->"); a plan names each piece once ("<!-- put: rules -->"), so
   * the order in the HTML is the order in that room. A page without portfolio items has no
   * portfolio piece: an empty frame would only say what is not there.
   *
   * :param html: The template's page, before its placeholders are filled.
   * :param room: The room, from roomOf(). A name with no plan gets the last plan.
   * :param bare: True for a member without portfolio items.
   * :return: The page with one room and its pieces.
   */
  static furnish(html, room, bare = false) {
    const pieces = new Map();
    const plans = new Map();
    let page = html.replace(/ *<!-- piece: (\w+) -->\n([\s\S]*?) *<!-- end piece -->\n/g, (match, name, text) => {
      pieces.set(name, text);
      return "";
    });
    if (!pieces.size) {
      return html;
    }
    page = page.replace(/ *<!-- room: (\w+) -->\n([\s\S]*?) *<!-- end room -->\n/g, (match, name, text) => {
      plans.set(name, text);
      return plans.size === 1 ? "<!-- the room -->" : "";
    });
    const plan = plans.get(room) || [...plans.values()].pop();
    const furnished = plan.replace(/( *)<!-- put: (\w+) -->\n/g, (match, indent, name) => {
      if (!pieces.has(name)) {
        throw new Error(`members/template/index.html has no piece "${name}".`);
      }
      return bare && name === "portfolio" ? "" : pieces.get(name).replace(/^ {6}(?=\S| )/gm, indent);
    });
    return page.replace("<!-- the room -->", () => furnished);
  }

  /**
   * Fill one template file.
   *
   * A placeholder is {{key}}. A key ending in "Json" becomes a JSON literal, one ending in
   * "Html" is inserted as it is (the generator built and escaped it), and any other key is
   * HTML-escaped in .html files and inserted as text elsewhere. Scripts and stylesheets
   * take no placeholders: they get a line saying where they come from. A .json file must
   * parse once filled, and is written back formatted.
   *
   * :param text: The template file's text.
   * :param values: The values from values().
   * :param relative: The template file's relative path.
   * :return: The filled text.
   * :raises Error: For an unknown placeholder, or a placeholder in a script or stylesheet.
   */
  static fillFile(text, values, relative) {
    const extension = MemberData.extension(relative);
    if ([".js", ".mjs", ".css"].includes(extension)) {
      if (/\{\{[A-Za-z]+\}\}/.test(text)) {
        throw new Error(`members/template/${relative} is a script or stylesheet and takes no {{placeholders}}. Read the data from member-data.js instead.`);
      }
      // A template file that another tool generates, such as package-kinds.js, already
      // says where it comes from.
      const note = text.startsWith("// Generated by ")
        ? `Copied unchanged from members/template/${relative} by tools/gen-member.mjs.`
        : `Copied from members/template/${relative} by tools/gen-member.mjs. Edit the template, not this copy.`;
      return extension === ".css" ? `/* ${note} */\n${text}` : `// ${note}\n${text}`;
    }
    const source = extension === ".html" ? MemberData.furnish(text, values.room, values.portfolioHtml === "") : text;
    const filled = source.replace(/\{\{([A-Za-z]+)\}\}/g, (match, key) => {
      if (!Object.hasOwn(values, key)) {
        throw new Error(`members/template/${relative} uses {{${key}}}, which the generator does not fill.`);
      }
      const value = values[key];
      if (key.endsWith("Json")) {
        return JSON.stringify(value);
      }
      if (key.endsWith("Html") || extension !== ".html") {
        return String(value);
      }
      return MemberData.escapeHtml(String(value));
    });
    if (extension === ".json") {
      try {
        return `${JSON.stringify(JSON.parse(filled), null, 2)}\n`;
      } catch (error) {
        throw new Error(`members/template/${relative} is not valid JSON once filled: ${error.message}`);
      }
    }
    return filled;
  }
}
