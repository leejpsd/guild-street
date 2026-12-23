// "Open a shop" (T28, part A): the shop view's form, turned into the same public data file a
// member has (members/data/<handle>.json), and checked by the generator's own rules.
//
// - toData() maps the six fields and the "Filled in for you" values onto the member data
//   shape (design/t28/README.md, sections 2.2 and 2.3). "sample" is always false.
// - check() runs MemberData.problems() (js/member-data.js, the same code tools/gen-member.mjs
//   runs on every member's data file) and puts each problem on the field it is about, in the
//   visitor's words (README 2.6). It adds no rule of its own about the data: only that a row
//   of hours needs a kind of work.
// - defaults() is what code fills in from the browser: today, Monday to Friday, the time
//   zone, the browser's languages, no rush fee, a smallest job of 1 hour. None is a claim
//   about the person: each is read from the browser, derived from what they typed, or the
//   weakest neutral setting, and each is shown and editable. Pre-deploy QA 12/17 (a reviewer's
//   "Seoul"): the location is no longer the city part of the time zone, which is a guess (a time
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

/**
 * The shop's form and its member data.
 */
export class ShopData {
  /**
   * The generator's checks and page values, with the member template's rules.
   */
  static MEMBER_DATA = new MemberData(MemberRules);

  /**
   * The kinds of work, from Guild Street's shared table (shared/package-kinds.json).
   */
  static KINDS = PACKAGE_KINDS.kinds;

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
   * Make a handle from a name: the ASCII letters and digits, lowercased, starting with a
   * letter, at most 30. "myshop" when fewer than 2 are left. A handle already taken (a
   * member's, or the street's other buildings) gets the next free number: "mina2".
   *
   * :param name: The visitor's name.
   * :param taken: Handles already in use.
   * :return: The handle, valid for the member data.
   */
  static handleFrom(name, taken = []) {
    const ascii = String(name).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    let handle = ascii.replace(/^[^a-z]+/, "").slice(0, 30);
    if (handle.length < 2) {
      handle = "myshop";
    }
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
   * Read a whole number as typed, such as "18".
   *
   * :param text: The field's text.
   * :return: The number, or null when it is not a whole number.
   */
  static whole(text) {
    return /^\s*\d+\s*$/.test(String(text)) ? Number(text) : null;
  }

  /**
   * Read an amount of US dollars as typed: "55", "$55", "1,200" or "55.50".
   *
   * :param text: The field's text.
   * :return: The number, or null when it is not one.
   */
  static money(text) {
    const plain = String(text).trim().replace(/^\$\s*/, "").replaceAll(",", "");
    return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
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
   *   or an amount, is null.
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
      portfolio: [],
    };
  }

  /**
   * Check the form: make the member data and run the generator's checks on it, then put
   * each problem on its field in the visitor's words.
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
    const found = [];
    // The one check of the form's own: hours typed in a row need a kind of work.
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
      found.push(ShopData.say(problem, form, rows, ruleRows));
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
   * :param field: The control's name: "name", "work", "rule" or a "Filled in" field.
   * :param row: The row, for "work" and "rule".
   * :param part: For "work": "kind", "small", "standard" or "large".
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
    const [id, order, msg] = fixed[field];
    return {id: id, msg: msg || `${id}-msg`, order: order};
  }

  /**
   * Put one of the generator's problems in the visitor's words, on its field.
   *
   * :param problem: {field, kind, text} from MemberData.problems().
   * :param form: The form.
   * :param rows: For each package in the data, its row in the form.
   * :param ruleRows: For each working rule in the data, its row in the form.
   * :return: {id, msg, order, text}.
   */
  static say(problem, form, rows, ruleRows) {
    const {field, kind} = problem;
    const text = (empty, long) => {
      if (kind === "unsafe") {
        return ShopData.UNSAFE;
      }
      if (kind === "todo") {
        return ShopData.TODO;
      }
      return kind === "long" ? long : empty;
    };
    const top = field.split(/[.[]/)[0];
    const index = Number((field.match(/^\w+\[(\d+)\]/) || [])[1] || 0);
    if (top === "name" || top === "handle") {
      return {...ShopData.place("name"), text: text("Add your name. It heads your page.", "Keep your name to 80 characters.")};
    }
    if (top === "headline") {
      return {...ShopData.place("headline"), text: text("Add one line about your work.", "Keep this line to 140 characters.")};
    }
    if (top === "packages") {
      if (field === "packages") {
        return {...ShopData.place("work", 0, "kind"), text: "Choose the kind of work you take."};
      }
      const row = rows[index] ?? 0;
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
      return {...ShopData.place("rate"), text: String(form.rate).trim() ? "Write your rate in US dollars, such as 55 or 55.50." : "Add your hourly rate in US dollars."};
    }
    if (top === "weeklyHours") {
      return {...ShopData.place("week"), text: "Add the hours you work a week, from 1 to 80."};
    }
    if (top === "workingRules") {
      return {...ShopData.place("rule", ruleRows[index] ?? 0), text: text("Write the rule in a sentence.", "Keep each rule to 200 characters.")};
    }
    if (top === "location" || top === "timezone") {
      return {...ShopData.place("location"), text: text("Add where you work, such as your city.", "Keep this to 80 characters.")};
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
   * The line under "Filled in for you": every value code filled in, so nothing on the page
   * is a surprise. "Available today, Mon to Fri, English and Portuguese, no rush fee, smallest
   * job 1 hour". Pre-deploy QA 12/17: the location is the visitor's own field now, not here.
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
    let rush = "no rush fee";
    if (Number.isInteger(data.rushSurchargePct) && Number.isInteger(data.rushWithinDays) && MemberRules.hasRush(data)) {
      const within = data.rushWithinDays === 1 ? "1 day" : `${data.rushWithinDays} days`;
      rush = `rush fee ${data.rushSurchargePct}% within ${within}`;
    }
    const smallest = Number.isInteger(data.minHours) && data.minHours > 0 ? `smallest job ${MemberRules.hoursText(data.minHours)}` : "no smallest job";
    return [from, days, languages, rush, smallest].join(", ");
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
