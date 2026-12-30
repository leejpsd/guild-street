// "Open a shop" (T28, part A): the shop view's form, turned into the same public data file a
// member has (members/data/<handle>.json), and checked by the generator's own rules.
//
// - toData() maps the six fields and the "Filled in for you" values onto the member data
//   shape (design/t28/README.md, sections 2.2 and 2.3). "sample" is always false.
// - check() runs MemberData.problems() (js/member-data.js, the same code tools/gen-member.mjs
//   runs on every member's data file) and puts each problem on the field it is about, in the
//   visitor's words (README 2.6). It adds that a row of hours needs a kind of work, and what
//   can't go online (offline()): a character nobody can see, a very long link. The publishing
//   service (services/shops/) asks offline() too, so nobody meets either first at the server.
// - defaults() is what code fills in from the browser: today, Monday to Friday, the time
//   zone, the browser's languages, no rush fee, a smallest job of 1 hour. None is a claim
//   about the person: each is read from the browser, derived from what they typed, or the
//   weakest neutral setting, and each is shown and editable. The location
//   is no longer the city part of the time zone, which is a guess (a time
//   zone spans a whole country or more: Asia/Seoul gave "Seoul" in Busan too); it starts empty,
//   the preview marks it "Your location", and the visitor writes it.
// No DOM, no storage: js/shop-view.js reads the form into the shape below, and tests use it
// directly.
//
// The form, as js/shop-view.js reads it (every value a string unless said):
//   {name, headline, works: [{kind, small, standard, large}], rate, weeklyHours,
//    rules: [string], availableFrom, workDays: [day names], location, timezone,
//    languages, roles, skills (each a comma-separated list), rush (boolean), rushPct,
//    rushDays, minHours}
import { MemberData } from "./member-data.js";
import { MemberRules } from "./member-rules.js";
import { PACKAGE_KINDS } from "./package-kinds.js";
import { SHOP_KINDS } from "./shop-kinds.js";

/**
 * The shop's form and its member data.
 */
export class ShopData {
  /**
   * The generator's checks and page values, with the member template's rules.
   */
  static MEMBER_DATA = new MemberData(MemberRules, {packages: SHOP_KINDS.map((kind) => kind.id)});

  /**
   * The kinds of work a shop may take: Guild Street's shared table (shared/package-kinds.json),
   * then those only shops take (shared/shop-kinds.json), which the board has no packages of.
   */
  static KINDS = [...PACKAGE_KINDS.kinds, ...SHOP_KINDS];

  /**
   * Say whether Guild Street's board has packages of a kind of work.
   *
   * :param id: The kind's id.
   * :return: False for one only shops take.
   */
  static onBoard(id) {
    return PACKAGE_KINDS.kinds.some((kind) => kind.id === id);
  }

  /**
   * The role a kind of work gives the shop until the visitor writes their own.
   */
  static ROLE_NOUN = {
    design: "Designer",
    logo: "Logo designer",
    frontend: "Front-end developer",
    backend: "Back-end developer",
    copy: "Copywriter",
    translation: "Translator",
    illustration: "Illustrator",
    planning: "Product planner",
  };

  /**
   * The most rules the form takes. The member data allows 12; the first half keeps it short.
   */
  static MAX_RULES = 3;

  /**
   * The days of the week, Monday first, as the member data names them.
   */
  static WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  /**
   * The work days code fills in.
   */
  static WORK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

  /**
   * How many pieces of work the form takes. The member data takes 12.
   */
  static MAX_SHOWN = 4;

  /**
   * Handles a shop may not take: the street's other buildings in the cast and on the lot.
   * Members' handles are added by the caller (the directory).
   */
  static RESERVED = ["arbiter", "lot", "yours", "desk"];

  /**
   * The visitor's words for a text the page cannot show.
   */
  static UNSAFE = "Remove the brackets or backticks: your page can't show them.";
  static TODO = "Your page can't show the word TODO.";

  /**
   * The longest link on a shop's page. The generator's rules set none.
   */
  static MAX_LINK = 500;

  /**
   * How long each text may be, as shared/member-data.js checks it. The page's own fields take
   * 1,000 characters: a pasted text is never cut at the limit without a word (2026-12-31, the
   * first shop a visitor put online ended in "user-centered desi").
   */
  static LIMITS = {
    name: {max: 80, what: "your name"},
    headline: {max: 140, what: "this line"},
    location: {max: 80, what: "this"},
    rule: {max: 200, what: "each rule"},
    shown: {max: 100, what: "each title"},
  };

  /**
   * Characters that show nothing: control characters, half a surrogate pair, line and paragraph
   * separators, and all that Unicode calls ignorable (zero-width and direction marks, the soft
   * hyphen, Hangul fillers, tag characters, variation selectors, joiners), with the marks of
   * annotations. Text can be hidden in them, turned around, or made to look like another.
   */
  static HIDDEN = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\ufff9-\ufffc]/u;

  /**
   * Where such a character belongs, each once, after what it changes: the three flags spelled with
   * tag characters; a joiner or a variation selector in an emoji; a joiner in the scripts whose
   * letters join; a variation selector after a Han character, as some Japanese names have; and
   * Mongolian's own.
   */
  static BELONGS = new RegExp([
    "\\u{1f3f4}\\u{e0067}\\u{e0062}(?:\\u{e0065}\\u{e006e}\\u{e0067}|\\u{e0073}\\u{e0063}\\u{e0074}|\\u{e0077}\\u{e006c}\\u{e0073})\\u{e007f}",
    "\\p{Extended_Pictographic}(?:\\ufe0f|[\\u{1f3fb}-\\u{1f3ff}])?\\u200d",
    "\\p{Emoji}[\\ufe0e\\ufe0f]",
    `[${["Arab", "Syrc", "Mand", "Nkoo", "Adlm", "Mong", "Deva", "Beng", "Guru", "Gujr", "Orya", "Taml", "Telu", "Knda", "Mlym", "Sinh", "Khmr", "Mymr", "Tibt", "Java", "Bali", "Sund", "Mtei", "Cakm", "Newa"].map((script) => `\\p{Script_Extensions=${script}}`).join("")}][\\u200c\\u200d]`,
    "\\p{Script_Extensions=Han}[\\ufe00-\\ufe02\\u{e0100}-\\u{e01ef}]",
    "\\p{Script_Extensions=Mong}[\\u180b-\\u180f]",
  ].join("|"), "gu");

  /**
   * What each text of the form is called in "There's a hidden character in …".
   */
  static CALLED = {
    name: "your name",
    headline: "the line about your work",
    location: "where you work",
    languages: "your languages",
    roles: "your roles",
    skills: "your skills",
    workingRules: "this rule",
    portfolio: "this title",
  };

  /**
   * What a field says when a number in it can't be read as written (unread()).
   */
  static UNREAD = {
    rate: "Write your rate in digits, with a dot for cents and no commas: 68.50 or 1200.",
    hours: "Write whole hours in digits, such as 8, with no dot or comma.",
    week: "Write the hours you work a week as a whole number in digits, such as 30.",
    link: "Write the link's whole address, starting with https://, or leave it empty.",
    pct: "Write the percent as a whole number in digits, such as 20.",
    days: "Write the days as a whole number in digits, such as 7.",
  };

  /**
   * Find a kind of work in the shared table.
   *
   * :param id: The kind's id, such as "design".
   * :return: The kind, or null.
   */
  static kind(id) {
    return ShopData.KINDS.find((kind) => kind.id === id) || null;
  }

  /**
   * The typical range of hours for a kind at a size, as the form shows it under the field.
   *
   * :param id: The kind's id, or "".
   * :param size: "small", "standard" or "large".
   * :return: Such as "Typical 8 to 16", or "" with no kind.
   */
  static typical(id, size) {
    const kind = ShopData.kind(id);
    const range = kind ? kind.referenceHours[size] : null;
    return range ? `Typical ${range[0]} to ${range[1]}` : "";
  }

  /**
   * Latin letters that have no plain letter inside them for NFKD to take out.
   */
  static LETTERS = {"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ħ": "h", "ŧ": "t", "ŋ": "ng", "ı": "i"};

  /**
   * What a new shop's handle may end in: no vowel, so no word comes out of it, and nothing
   * that reads as another character (0 and o, 1 and l).
   */
  static TAIL = "bcdfghjkmnpqrstvwxz23456789";

  /**
   * Draw the four characters a new shop's handle ends in. A shop is opened in a browser that
   * knows of no other shop, so two people of one name would get one handle, and a board can't
   * hold both (Tally House and the board tell members apart by handle). With 27 characters in
   * four places, two shops of one name differ but once in about 530,000.
   *
   * :return: Such as "k4x7".
   */
  static newTail() {
    const drawn = crypto.getRandomValues(new Uint32Array(4));
    return [...drawn].map((number) => ShopData.TAIL[number % ShopData.TAIL.length]).join("");
  }

  /**
   * Make a handle from a name: its Latin letters and digits without accents, lowercased,
   * starting with a letter, at most 30. "shop" when fewer than 2 are left, as for a name in
   * another script: the page shows the name itself, and a guess at its spelling would be wrong
   * for many. A handle already taken (a member's, or the street's other buildings) gets the
   * next free number: "mina2".
   *
   * :param name: The visitor's name.
   * :param taken: Handles already in use.
   * :param tail: What it ends in (newTail()), or "".
   * :return: The handle, valid for the member data.
   */
  static handleFrom(name, taken = [], tail = "") {
    const plain = String(name).toLowerCase().replace(/[^\x00-\x7f]/g, (letter) => ShopData.LETTERS[letter] || letter);
    const ascii = plain.normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    let base = ascii.replace(/^[^a-z]+/, "");
    if (base.length < 2) {
      base = "shop";
    }
    const handle = `${base.slice(0, 30 - tail.length)}${tail}`;
    const used = new Set([...ShopData.RESERVED, ...taken]);
    if (!used.has(handle)) {
      return handle;
    }
    for (let number = 2; ; number += 1) {
      const suffix = String(number);
      const candidate = `${handle.slice(0, 30 - suffix.length)}${suffix}`;
      if (!used.has(candidate)) {
        return candidate;
      }
    }
  }

  /**
   * The time zones to choose from: every one this browser lists, UTC, and those given (the
   * browser's own and the shop's may be under a name the list does not have).
   *
   * :param more: Time zones to have in it, when they are ones this browser knows.
   * :return: The names, in order, each once.
   */
  static zones(more = []) {
    const listed = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return [...new Set([...listed, "UTC", ...more])].filter((zone) => ShopData.knownZone(zone)).sort();
  }

  /**
   * Say whether a time zone is one the member data takes.
   *
   * :param timeZone: The time zone.
   * :return: True for an IANA time zone this browser knows.
   */
  static knownZone(timeZone) {
    if (typeof timeZone !== "string" || !timeZone || timeZone.length > 60) {
      return false;
    }
    try {
      new Intl.DateTimeFormat("en-US", {timeZone: timeZone});
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * The browser's languages as English names: base tags, each once, at most 3.
   * ["en-GB", "pt-PT", "en"] gives ["English", "Portuguese"].
   *
   * :param tags: navigator.languages.
   * :return: The names; empty when the browser gives none this code can name.
   */
  static languagesFrom(tags) {
    let names;
    try {
      names = new Intl.DisplayNames(["en"], {type: "language", fallback: "none"});
    } catch (error) {
      return [];
    }
    const out = [];
    for (const tag of Array.isArray(tags) ? tags : []) {
      const base = String(tag).split("-")[0].toLowerCase();
      let name;
      try {
        name = names.of(base);
      } catch (error) {
        name = undefined;
      }
      if (name && !out.includes(name)) {
        out.push(name);
      }
    }
    return out.slice(0, 3);
  }

  /**
   * The roles code gives for the kinds of work chosen: one per kind, each once.
   *
   * :param kinds: The kinds' ids, in the form's order.
   * :return: A comma-separated list, or "".
   */
  static rolesFor(kinds) {
    const roles = [];
    for (const id of kinds) {
      const role = ShopData.ROLE_NOUN[id];
      if (role && !roles.includes(role)) {
        roles.push(role);
      }
    }
    return roles.join(", ");
  }

  /**
   * The skills code gives for the kinds of work chosen: each kind's label.
   *
   * :param kinds: The kinds' ids, in the form's order.
   * :return: A comma-separated list, or "".
   */
  static skillsFor(kinds) {
    const skills = [];
    for (const id of kinds) {
      const kind = ShopData.kind(id);
      if (kind && !skills.includes(kind.label)) {
        skills.push(kind.label);
      }
    }
    return skills.join(", ");
  }

  /**
   * The kinds of work chosen in the form, in order.
   *
   * :param form: The form.
   * :return: The kinds' ids.
   */
  static kindsOf(form) {
    return form.works.map((work) => work.kind).filter(Boolean);
  }

  /**
   * What code fills in from the browser, for a new shop's form.
   *
   * :param browser: {timeZone, languages}: Intl's time zone and navigator.languages.
   * :return: The empty form, with the defaults filled in.
   */
  static defaults(browser) {
    const timezone = ShopData.knownZone(browser.timeZone) ? browser.timeZone : "UTC";
    return {
      name: "",
      headline: "",
      works: [{kind: "", small: "", standard: "", large: ""}],
      rate: "",
      weeklyHours: "",
      rules: [""],
      shown: [],
      availableFrom: MemberRules.today(timezone),
      workDays: [...ShopData.WORK_DAYS],
      location: "",
      timezone: timezone,
      languages: ShopData.languagesFrom(browser.languages).join(", "),
      roles: "",
      skills: "",
      rush: false,
      rushPct: "",
      rushDays: "",
      minHours: "1",
    };
  }

  /**
   * The form for a shop already open, to edit it.
   *
   * :param data: The shop's member data.
   * :return: The form.
   */
  static formFrom(data) {
    const rush = data.rushSurchargePct > 0 || data.rushWithinDays > 0;
    return {
      name: data.name,
      headline: data.headline,
      works: data.packages.map((item) => ({
        kind: item.id,
        small: String(item.hours.small),
        standard: String(item.hours.standard),
        large: String(item.hours.large),
      })),
      rate: String(data.rate.amount),
      weeklyHours: String(data.weeklyHours),
      rules: data.workingRules.length ? [...data.workingRules] : [""],
      shown: data.portfolio.map((item) => ({title: item.title, url: item.url || ""})),
      availableFrom: data.availableFrom,
      workDays: ShopData.WEEK.filter((day) => data.workDays.includes(day)),
      location: data.location,
      timezone: data.timezone,
      languages: data.languages.join(", "),
      roles: data.roles.join(", "),
      skills: data.skills.join(", "),
      rush: rush,
      rushPct: rush ? String(data.rushSurchargePct) : "",
      rushDays: rush ? String(data.rushWithinDays) : "",
      minHours: String(data.minHours),
    };
  }

  /**
   * Read a whole number as typed, such as "18": digits only, so nothing in it can mean
   * another number (money()).
   *
   * :param text: The field's text.
   * :return: The number, or null when it is not a whole number.
   */
  static whole(text) {
    return /^\s*\d+\s*$/.test(String(text)) ? Number(text) : null;
  }

  /**
   * Read an amount of US dollars as typed: "55", "$55", "55.5" or "55.50".
   *
   * Digits, with one dot before one or two digits of cents, and nothing else (p48). A comma, a
   * space or a dot before three digits means cents to one reader and thousands to another:
   * "68,50" is 68.50 in most of Europe, and was published as $6,850 while commas were dropped.
   * Which one was meant can't be known from the text, so none is taken; the field says how to
   * write it (UNREAD).
   *
   * :param text: The field's text.
   * :return: The number, or null when it is not one.
   */
  static money(text) {
    const found = String(text).trim().match(/^(?:\$ ?)?(\d{1,9}(?:\.\d{1,2})?)$/);
    return found ? Number(found[1]) : null;
  }

  /**
   * Read a link as typed: a whole https address. Nothing is added to one that is not (which
   * site "example.com/me" means is the person's to say), and no address with a name or a
   * password in it goes on a page.
   *
   * :param text: The field's text.
   * :return: The address, as a browser writes it, or null when it is not one.
   */
  static link(text) {
    const typed = String(text).trim();
    if (!/^https:\/\/[^/]/i.test(typed)) {
      return null;
    }
    try {
      const url = new URL(typed);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * The rate as the shop's page will say it, for the line under its field.
   *
   * :param form: The form.
   * :return: Such as "$68.50/hour", or "" while there is no rate that can be published.
   */
  static rateShown(form) {
    const amount = ShopData.money(form.rate);
    return amount !== null && MemberData.isMoneyAmount(amount, 100000) ? MemberRules.rateText({rate: {amount: amount, currency: "USD", per: "hour"}}) : "";
  }

  /**
   * The numbers and links in the form that can't be read as they are written, each on its
   * field. An empty field is not one of them.
   *
   * :param form: The form.
   * :return: A list of {id, msg, order, text}, in the form's order.
   */
  static unread(form) {
    const found = [];
    const look = (typed, read, place, text) => {
      if (String(typed).trim() && read(typed) === null) {
        // Just before what the generator would say of the same field.
        found.push({...place, order: place.order - 0.0001, text: text});
      }
    };
    form.works.forEach((work, index) => {
      for (const size of MemberRules.SIZES) {
        look(work[size], ShopData.whole, ShopData.place("work", index, size), ShopData.UNREAD.hours);
      }
    });
    look(form.rate, ShopData.money, ShopData.place("rate"), ShopData.UNREAD.rate);
    look(form.weeklyHours, ShopData.whole, ShopData.place("week"), ShopData.UNREAD.week);
    if (form.rush) {
      look(form.rushPct, ShopData.whole, ShopData.place("rushPct"), ShopData.UNREAD.pct);
      look(form.rushDays, ShopData.whole, ShopData.place("rushDays"), ShopData.UNREAD.days);
    }
    look(form.minHours, ShopData.whole, ShopData.place("min"), ShopData.UNREAD.hours);
    form.shown.forEach((item, index) => look(item.url, ShopData.link, ShopData.place("shown", index, "url"), ShopData.UNREAD.link));
    return found;
  }

  /**
   * The texts in the form that are over their limit, each on its field, so that the field can
   * say so as soon as it is left. The generator's own check finds the same ones (say()).
   *
   * :param form: The form.
   * :return: A list of {id, msg, order, text}.
   */
  static tooLong(form) {
    const found = [];
    const look = (typed, limit, place) => {
      const length = ShopData.oneLine(typed).length;
      if (length > limit.max) {
        found.push({...place, text: ShopData.over(limit, length)});
      }
    };
    look(form.name, ShopData.LIMITS.name, ShopData.place("name"));
    look(form.headline, ShopData.LIMITS.headline, ShopData.place("headline"));
    look(form.location, ShopData.LIMITS.location, ShopData.place("location"));
    form.rules.forEach((rule, index) => look(rule, ShopData.LIMITS.rule, ShopData.place("rule", index)));
    form.shown.forEach((item, index) => look(item.title, ShopData.LIMITS.shown, ShopData.place("shown", index, "title")));
    return found;
  }

  /**
   * What a field says when its text is over the limit: the limit, and how much is there.
   *
   * :param limit: One of LIMITS.
   * :param length: The text's length.
   * :return: The message.
   */
  static over(limit, length) {
    return `Keep ${limit.what} to ${limit.max} characters. It has ${length.toLocaleString("en-US")}.`;
  }

  /**
   * Say whether a text has a character in it that shows nothing, where none belongs.
   *
   * :param text: The text.
   * :return: True when it has.
   */
  static hasHidden(text) {
    return ShopData.HIDDEN.test(String(text).replace(ShopData.BELONGS, ""));
  }

  /**
   * Say whether a text shows anything: a letter, a digit or a sign, not only spaces, marks and
   * characters that look like a space.
   *
   * :param text: The text.
   * :return: True when it does.
   */
  static shows(text) {
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(String(text).replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, ""));
  }

  /**
   * What in a shop's data can't go online, although a member's file could have it: a text with a
   * hidden character, or with nothing to see in it, and a link over MAX_LINK.
   *
   * :param data: The member data.
   * :return: A list of {field, kind}, as MemberData.problems() gives: kind "hidden" or "longlink".
   */
  static offline(data) {
    const found = [];
    const look = (field, text) => {
      // An empty text is the generator's to refuse.
      if (typeof text === "string" && text && (ShopData.hasHidden(text) || !ShopData.shows(text))) {
        found.push({field: field, kind: "hidden"});
      }
    };
    for (const field of ["name", "headline", "location"]) {
      look(field, data[field]);
    }
    for (const field of ["languages", "roles", "skills", "workingRules"]) {
      data[field].forEach((text, index) => look(`${field}[${index}]`, text));
    }
    data.portfolio.forEach((item, index) => {
      look(`portfolio[${index}]`, item.title);
      if (item.url !== undefined && item.url.length > ShopData.MAX_LINK) {
        found.push({field: `portfolio[${index}]`, kind: "longlink"});
      }
    });
    return found;
  }

  /**
   * Split a comma-separated list, as typed.
   *
   * :param text: The field's text.
   * :return: The items, trimmed, each once, none empty.
   */
  static list(text) {
    const items = [];
    for (const item of String(text).split(",")) {
      const trimmed = item.trim();
      if (trimmed && !items.includes(trimmed)) {
        items.push(trimmed);
      }
    }
    return items;
  }

  /**
   * A working rule as one line: a line break typed in the box becomes a space.
   *
   * :param text: The rule as typed.
   * :return: The rule.
   */
  static oneLine(text) {
    return String(text).replace(/\s*[\r\n]+\s*/g, " ").trim();
  }

  /**
   * Make the shop's member data from the form, in the order of members/data/*.json.
   * Nothing is checked here: check() does that.
   *
   * :param form: The form.
   * :param handle: The shop's handle.
   * :return: The member data. A number the visitor has not given, or not as a whole number
   *   or an amount, is null; a link that can't be read is left out (unread() says so).
   */
  static toData(form, handle) {
    const packages = [];
    for (const work of form.works) {
      const kind = ShopData.kind(work.kind);
      if (!kind) {
        continue;
      }
      packages.push({
        id: kind.id,
        label: kind.label,
        hours: {
          small: ShopData.whole(work.small),
          standard: ShopData.whole(work.standard),
          large: ShopData.whole(work.large),
        },
      });
    }
    return {
      handle: handle,
      name: String(form.name).trim(),
      headline: String(form.headline).trim(),
      location: String(form.location).trim(),
      timezone: form.timezone,
      languages: ShopData.list(form.languages),
      roles: ShopData.list(form.roles),
      skills: ShopData.list(form.skills),
      sample: false,
      rate: {amount: ShopData.money(form.rate), currency: "USD", per: "hour"},
      rushSurchargePct: form.rush ? ShopData.whole(form.rushPct) : 0,
      rushWithinDays: form.rush ? ShopData.whole(form.rushDays) : 0,
      weeklyHours: ShopData.whole(form.weeklyHours),
      workDays: ShopData.WEEK.filter((day) => form.workDays.includes(day)),
      availableFrom: form.availableFrom,
      minHours: ShopData.whole(form.minHours),
      packages: packages,
      workingRules: form.rules.map(ShopData.oneLine).filter(Boolean),
      portfolio: form.shown.filter(ShopData.isShown).map((item) => {
        const url = ShopData.link(item.url);
        return url === null ? {title: ShopData.oneLine(item.title)} : {title: ShopData.oneLine(item.title), url: url};
      }),
    };
  }

  /**
   * Say whether a row for a piece of work has anything in it. An empty row is no work.
   *
   * :param item: {title, url}, as typed.
   * :return: True when it has.
   */
  static isShown(item) {
    return Boolean(String(item.title).trim() || String(item.url).trim());
  }

  /**
   * Check the form: make the member data and run the generator's checks on it, and offline(),
   * then put each problem on its field in the visitor's words.
   *
   * :param form: The form.
   * :param handle: The shop's handle.
   * :return: {data, problems}: the member data, and a list of {id, msg, text}, in the
   *   form's order, one per message: the control to focus, the element that holds its
   *   message, and the message. Empty when the data is valid.
   */
  static check(form, handle) {
    const data = ShopData.toData(form, handle);
    const rows = [];
    form.works.forEach((work, index) => {
      if (ShopData.kind(work.kind)) {
        rows.push(index);
      }
    });
    const ruleRows = [];
    form.rules.forEach((rule, index) => {
      if (ShopData.oneLine(rule)) {
        ruleRows.push(index);
      }
    });
    const shownRows = [];
    form.shown.forEach((item, index) => {
      if (ShopData.isShown(item)) {
        shownRows.push(index);
      }
    });
    // The form's own checks: what can't be read as written, and hours typed in a row
    // that need a kind of work.
    const found = ShopData.unread(form);
    form.works.forEach((work, index) => {
      if (!ShopData.kind(work.kind) && (index > 0 || rows.length > 0)) {
        found.push({...ShopData.place("work", index, "kind"), text: index === 0 ? "Choose the kind of work you take." : "Choose a kind of work, or remove this one."});
      }
    });
    for (const problem of ShopData.MEMBER_DATA.problems(data, handle)) {
      // Roles and skills follow the kind of work until the visitor writes their own: with no
      // kind chosen yet, "Choose the kind of work you take." is the one thing to fix.
      if (!rows.length && problem.kind === "count" && (problem.field === "roles" || problem.field === "skills")) {
        continue;
      }
      found.push(ShopData.say(problem, form, {work: rows, rule: ruleRows, shown: shownRows}));
    }
    for (const problem of ShopData.offline(data)) {
      found.push(ShopData.say(problem, form, {work: rows, rule: ruleRows, shown: shownRows}));
    }
    found.sort((a, b) => a.order - b.order);
    const problems = [];
    const seen = new Set();
    for (const problem of found) {
      if (!seen.has(problem.msg)) {
        seen.add(problem.msg);
        problems.push({id: problem.id, msg: problem.msg, text: problem.text});
      }
    }
    return {data: data, problems: problems};
  }

  /**
   * Where a problem shows: the control to focus, its message element, and its place in the
   * form's order.
   *
   * :param field: The control's name: "name", "work", "rule", "shown" or a "Filled in" field.
   * :param row: The row, for "work", "rule" and "shown".
   * :param part: For "work": "kind", "small", "standard" or "large"; for "shown": "title" or
   *   "url".
   * :return: {id, msg, order}.
   */
  static place(field, row = 0, part = "kind") {
    const fixed = {
      name: ["shop-name", 10],
      headline: ["shop-headline", 20],
      rate: ["shop-rate", 40],
      week: ["shop-week", 50],
      from: ["f-from", 70],
      days: ["f-day-Mon", 71, "f-days-msg"],
      location: ["f-location", 25],   // pre-deploy QA 12/17: under the headline, the visitor's own
      languages: ["f-languages", 73],
      roles: ["f-roles", 74],
      skills: ["f-skills", 75],
      rushPct: ["f-rush-pct", 76, "f-rush-msg"],
      rushDays: ["f-rush-days", 77, "f-rush-msg"],
      min: ["f-min", 78],
      other: ["shop-submit", 99, "shop-status"],
    };
    if (field === "work") {
      const parts = ["kind", "small", "standard", "large"];
      return {id: `work-${row}-${part}`, msg: `work-${row}-msg`, order: 30 + row * 0.01 + parts.indexOf(part) * 0.001};
    }
    if (field === "rule") {
      return {id: `rule-${row}`, msg: `rule-${row}-msg`, order: 60 + row * 0.01};
    }
    if (field === "shown") {
      return {id: `shown-${row}-${part}`, msg: `shown-${row}-msg`, order: 65 + row * 0.01 + (part === "url" ? 0.001 : 0)};
    }
    const [id, order, msg] = fixed[field];
    return {id: id, msg: msg || `${id}-msg`, order: order};
  }

  /**
   * Put one of the generator's problems in the visitor's words, on its field.
   *
   * :param problem: {field, kind, text} from MemberData.problems(), or {field, kind} from offline().
   * :param form: The form.
   * :param rows: {work, rule, shown}: for each package, working rule and piece of work in the
   *   data, its row in the form.
   * :return: {id, msg, order, text}.
   */
  static say(problem, form, rows) {
    const {field, kind} = problem;
    const top = field.split(/[.[]/)[0];
    const text = (empty, long) => {
      if (kind === "hidden") {
        return `There's a hidden character in ${ShopData.CALLED[top]}. Clear the field and type it again.`;
      }
      if (kind === "unsafe") {
        return ShopData.UNSAFE;
      }
      if (kind === "todo") {
        return ShopData.TODO;
      }
      return kind === "long" ? long : empty;
    };
    const over = (limit, typed) => ShopData.over(limit, ShopData.oneLine(typed ?? "").length);
    const index = Number((field.match(/^\w+\[(\d+)\]/) || [])[1] || 0);
    if (top === "name" || top === "handle") {
      return {...ShopData.place("name"), text: text("Add your name. It heads your page.", over(ShopData.LIMITS.name, form.name))};
    }
    if (top === "headline") {
      return {...ShopData.place("headline"), text: text("Add one line about your work.", over(ShopData.LIMITS.headline, form.headline))};
    }
    if (top === "packages") {
      if (field === "packages") {
        return {...ShopData.place("work", 0, "kind"), text: "Choose the kind of work you take."};
      }
      const row = rows.work[index] ?? 0;
      if (kind === "duplicate") {
        return {...ShopData.place("work", row, "kind"), text: "You chose this kind of work twice. Choose another, or remove this one."};
      }
      const size = (field.match(/\.hours\.(\w+)$/) || [])[1] || "small";
      if (kind === "order") {
        return {...ShopData.place("work", row, size), text: size === "standard" ? "Standard can't be fewer hours than Small." : "Large can't be fewer hours than Standard."};
      }
      const work = form.works[row] || {};
      const typed = [work.small, work.standard, work.large].map(ShopData.whole);
      const allWhole = typed.every((value) => value !== null);
      return {...ShopData.place("work", row, size), text: allWhole ? "Each size takes 1 to 1,000 hours." : "Add your hours for all three sizes, in whole hours."};
    }
    if (top === "rate") {
      return {...ShopData.place("rate"), text: String(form.rate).trim() ? "A rate is above $0 and at most $100,000 an hour." : "Add your hourly rate in US dollars."};
    }
    if (top === "weeklyHours") {
      return {...ShopData.place("week"), text: "Add the hours you work a week, from 1 to 80."};
    }
    if (top === "workingRules") {
      return {...ShopData.place("rule", rows.rule[index] ?? 0), text: text("Write the rule in a sentence.", over(ShopData.LIMITS.rule, form.rules[rows.rule[index] ?? 0]))};
    }
    if (kind === "longlink") {
      return {...ShopData.place("shown", rows.shown[index] ?? 0, "url"), text: `Keep this link to ${ShopData.MAX_LINK} characters.`};
    }
    if (top === "portfolio") {
      return {...ShopData.place("shown", rows.shown[index] ?? 0, "title"), text: text("Add a title for this work, or remove it.", over(ShopData.LIMITS.shown, (form.shown[rows.shown[index] ?? 0] || {}).title))};
    }
    if (top === "location" || top === "timezone") {
      return {...ShopData.place("location"), text: text("Add where you work, such as your city.", over(ShopData.LIMITS.location, form.location))};
    }
    if (top === "languages") {
      const many = ShopData.list(form.languages).length > 12;
      return {...ShopData.place("languages"), text: kind === "count" ? (many ? "List at most 12 languages." : "Add at least one language you work in.") : text("", "Keep each language to 40 characters.")};
    }
    if (top === "roles") {
      const many = ShopData.list(form.roles).length > 6;
      return {...ShopData.place("roles"), text: kind === "count" ? (many ? "List at most 6 roles, separated by commas." : "Add at least one role, such as Designer.") : text("", "Keep each role to 60 characters.")};
    }
    if (top === "skills") {
      const many = ShopData.list(form.skills).length > 20;
      return {...ShopData.place("skills"), text: kind === "count" ? (many ? "List at most 20 skills, separated by commas." : "Add at least one skill.") : text("", "Keep each skill to 60 characters.")};
    }
    if (top === "workDays") {
      return {...ShopData.place("days"), text: "Choose at least one day you work."};
    }
    if (top === "availableFrom") {
      return {...ShopData.place("from"), text: "Choose the date you can start."};
    }
    if (top === "minHours") {
      return {...ShopData.place("min"), text: "Add the smallest job you take, in whole hours from 1 to 1,000."};
    }
    if (top === "rushSurchargePct") {
      return {...ShopData.place("rushPct"), text: "Add the rush fee as a whole percent, from 0 to 200."};
    }
    if (top === "rushWithinDays") {
      return {...ShopData.place("rushDays"), text: "Add how many days before the deadline a rush starts, from 0 to 60."};
    }
    return {...ShopData.place("other"), text: `This can't go on your page: ${problem.text}`};
  }

  /**
   * What code filled in for the person, each as the page will state it, whether they changed
   * it since or not: the page says these as facts about them.
   *
   * :param data: The member data, as toData() makes it.
   * :return: A list of {id, key, label, value}: the field in the form, the name in
   *   member.json, and the words. A value not given is "not given".
   */
  static facts(data) {
    const given = (items) => (items.length ? items.join(", ") : "not given");
    const smallest = Number.isInteger(data.minHours) && data.minHours > 0;
    const days = data.rushWithinDays === 1 ? "1 day" : `${data.rushWithinDays} days`;
    return [
      {id: "f-from", key: "availableFrom", label: "Available from", value: MemberRules.isDate(data.availableFrom) ? MemberRules.formatDate(data.availableFrom) : "not given"},
      {id: "f-day-Mon", key: "workDays", label: "Work days", value: data.workDays.length ? MemberRules.workDaysText(data.workDays).replace("–", " to ") : "not given"},
      {id: "f-zone", key: "timezone", label: "Time zone", value: data.timezone},
      {id: "f-languages", key: "languages", label: "Languages", value: given(data.languages)},
      {id: "f-roles", key: "roles", label: "Roles", value: given(data.roles)},
      {id: "f-skills", key: "skills", label: "Skills", value: given(data.skills)},
      {id: "f-rush-add", key: "rushSurchargePct, rushWithinDays", label: "Rush fee", value: ShopData.hasRush(data) ? `${data.rushSurchargePct}% more when the deadline is less than ${days} away` : "none"},
      {id: "f-min", key: "minHours", label: "Smallest job", value: smallest ? MemberRules.hoursText(data.minHours) : "not given"},
    ];
  }

  /**
   * Say whether the data has a whole rush fee: a percent and its days, both read as numbers.
   *
   * :param data: The member data.
   * :return: True when it has.
   */
  static hasRush(data) {
    return Number.isInteger(data.rushSurchargePct) && Number.isInteger(data.rushWithinDays) && MemberRules.hasRush(data);
  }

  /**
   * The line under "Filled in for you": every value code filled in, so nothing on the page
   * is a surprise. "Available today; Mon to Fri; time zone Europe/Lisbon; English and
   * Portuguese; role Web designer; skills Web design and Mobile layouts; no rush fee; smallest
   * job 1 hour". Each of facts() is in it (p48: the time zone, the roles and the skills were
   * not). Pre-deploy QA 12/17: the location is the visitor's own field now, not here.
   *
   * :param data: The member data from toData().
   * :param today: Today in the shop's time zone, "YYYY-MM-DD".
   * :return: The line.
   */
  static summary(data, today) {
    let from = "no start date";
    if (data.availableFrom === today) {
      from = "Available today";
    } else if (MemberRules.isDate(data.availableFrom)) {
      from = `Available from ${MemberRules.formatDate(data.availableFrom)}`;
    }
    const days = data.workDays.length ? MemberRules.workDaysText(data.workDays).replace("–", " to ") : "no work days";
    const languages = data.languages.length ? MemberRules.listText(data.languages) : "no language";
    const several = (one, items) => (items.length ? `${one}${items.length > 1 ? "s" : ""} ${MemberRules.listText(items)}` : `no ${one} yet`);
    let rush = "no rush fee";
    if (ShopData.hasRush(data)) {
      const within = data.rushWithinDays === 1 ? "1 day" : `${data.rushWithinDays} days`;
      rush = `rush fee ${data.rushSurchargePct}% within ${within}`;
    }
    const smallest = Number.isInteger(data.minHours) && data.minHours > 0 ? `smallest job ${MemberRules.hoursText(data.minHours)}` : "no smallest job";
    return [from, days, `time zone ${data.timezone}`, languages, several("role", data.roles), several("skill", data.skills), rush, smallest].join("; ");
  }

  /**
   * Say when the shop opened, as the view says it: "Tue, Dec 15" this year, with the year
   * otherwise.
   *
   * :param openedAt: When it opened, an ISO timestamp.
   * :param timeZone: The shop's time zone.
   * :param today: Today in that time zone, "YYYY-MM-DD".
   * :return: The date.
   */
  static sinceText(openedAt, timeZone, today) {
    const day = MemberRules.today(timeZone, new Date(openedAt));
    const text = MemberRules.formatDate(day);
    return day.slice(0, 4) === today.slice(0, 4) ? text.replace(/, \d{4}$/, "") : text;
  }
}
