// Copied from members/template/member-rules.js by tools/gen-member.mjs. Edit the template, not this copy.
// The rules of one Guild member's site: the public profile, when the member can start and
// finish, and what a piece of work costs.
//
// Pure: no DOM, no network and no storage. The page's quote form (page.js), the site's own
// actions (site-actions.js) and the reads shared with other sites (bridge/bridge-actions.js)
// all call these functions, so the three always give the same answer. The generator
// (tools/gen-member.mjs) uses the same formatting, so the page's text matches the actions.
// The package kinds and sizes come from package-kinds.js, a generated copy of Guild
// Street's shared table (shared/package-kinds.json), so the desk and every member agree.
import { PACKAGE_KINDS } from "./package-kinds.js";

/**
 * Works out what one member's public data means for a client.
 *
 * Dates are "YYYY-MM-DD" strings. Day math runs in UTC, so daylight saving never adds or
 * drops a day. today() and earliestToday() are the only places that read the clock. Every
 * function that needs the date takes an optional `now` (a Date or milliseconds), which
 * Guild Street's arbiter passes with its own clock; tests pin the day with fixedToday.
 *
 * "Today" is the date in the member's time zone: the start date and the rush window count
 * from it. A deadline is refused as past only when it is before earliestToday(): the date
 * in UTC−12, the last time zone to reach each date. So a deadline that is still today for
 * a client somewhere (a visitor in Los Angeles on the evening of Dec 1, while it is
 * already Dec 2 in Seoul) is not an error: it is quoted, and the quote says the member
 * cannot finish by it.
 *
 * The schedule model: the member works weeklyHours a week, spread evenly over workDays,
 * starting on the first working day on or after the latest of today, availableFrom and the
 * optional notBefore date a caller gives for work that follows another package.
 * A piece of work needs ceil(hours * workDays / weeklyHours) working days. The rush
 * surcharge applies when the deadline is fewer than rushWithinDays days after today.
 * A quote by size uses the member's own hours for that package and size.
 */
export class MemberRules {
  /**
   * The package ids every member chooses from, from the shared table. Guild Street's desk
   * uses the same ids.
   */
  static PACKAGE_IDS = PACKAGE_KINDS.kinds.map((kind) => kind.id);

  /**
   * The sizes a package comes in, from the shared table: small, standard and large.
   */
  static SIZES = PACKAGE_KINDS.sizes.map((size) => size.id);

  /**
   * The ready-made dates the agent may use: a name and the days from today. The agent
   * takes a date from these or from the request, and never works one out.
   */
  static DATE_CHOICES = [
    ["today", 0],
    ["in one week", 7],
    ["in two weeks", 14],
    ["in three weeks", 21],
    ["in four weeks", 28],
  ];

  /**
   * Short day names, in Date.getUTCDay() order. Members list their working days with these.
   */
  static DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  /**
   * Full day names, in the same order.
   */
  static FULL_DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  /**
   * Short month names.
   */
  static MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /**
   * The most hours one quote or availability check takes.
   */
  static MAX_HOURS = 1000;

  /**
   * A "YYYY-MM-DD" date to use instead of the clock, or null. Tests set it. A pinned day
   * is today everywhere: in every time zone, and for earliestToday(). A `now` passed to a
   * function wins over it.
   */
  static fixedToday = null;

  /**
   * How many hours UTC−12, the last time zone to reach each date, is behind UTC.
   */
  static LAST_ZONE_HOURS_BEHIND = 12;

  /**
   * Turn an optional `now` into milliseconds.
   *
   * :param now: A Date, milliseconds, or undefined for the clock.
   * :return: Milliseconds since the epoch.
   */
  static millis(now) {
    if (now === undefined || now === null) {
      return Date.now();
    }
    return new Date(now).getTime();
  }

  /**
   * Return today's date in a time zone, or the pinned date.
   *
   * :param timeZone: An IANA time zone, such as "Asia/Seoul".
   * :param now: Optional: the moment, as a Date or milliseconds. Without it, the pinned
   *   date when a test set one, or the clock.
   * :return: Today as "YYYY-MM-DD".
   */
  static today(timeZone, now) {
    if ((now === undefined || now === null) && MemberRules.fixedToday) {
      return MemberRules.fixedToday;
    }
    const parts = {};
    const format = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    for (const part of format.formatToParts(new Date(MemberRules.millis(now)))) {
      parts[part.type] = part.value;
    }
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  /**
   * Return the earliest date that is still today somewhere on Earth: today in UTC−12
   * ("anywhere on Earth"). A deadline before it has passed for every client, wherever
   * they are. It is never later than today() in any time zone.
   *
   * :param now: Optional: the moment, as a Date or milliseconds. Without it, the pinned
   *   date when a test set one, or the clock.
   * :return: The date as "YYYY-MM-DD".
   */
  static earliestToday(now) {
    if ((now === undefined || now === null) && MemberRules.fixedToday) {
      return MemberRules.fixedToday;
    }
    const behind = MemberRules.millis(now) - MemberRules.LAST_ZONE_HOURS_BEHIND * 3600000;
    return new Date(behind).toISOString().slice(0, 10);
  }

  /**
   * Say whether a value is a real date written as "YYYY-MM-DD".
   *
   * :param value: The value to check.
   * :return: True for a date that exists, such as "2026-12-01", and false for "2026-02-30".
   */
  static isDate(value) {
    return typeof value === "string"
      && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && MemberRules.addDays(value, 0) === value;
  }

  /**
   * Turn a "YYYY-MM-DD" string into a Date at midnight UTC.
   *
   * :param iso: The date.
   * :return: The Date.
   */
  static toDate(iso) {
    const parts = iso.split("-");
    return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  }

  /**
   * Add whole days to a date.
   *
   * :param iso: The date.
   * :param days: The number of days, which may be negative.
   * :return: The new date as "YYYY-MM-DD".
   */
  static addDays(iso, days) {
    const date = MemberRules.toDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  /**
   * Count the days from one date to another.
   *
   * :param from: The first date.
   * :param to: The second date.
   * :return: The number of days, negative when to comes first.
   */
  static daysBetween(from, to) {
    return Math.round((MemberRules.toDate(to) - MemberRules.toDate(from)) / 86400000);
  }

  /**
   * Return a date's short day name.
   *
   * :param iso: The date.
   * :return: A name from DAY_NAMES, such as "Tue".
   */
  static dayName(iso) {
    return MemberRules.DAY_NAMES[MemberRules.toDate(iso).getUTCDay()];
  }

  /**
   * Format a date for people, such as "Tue, Dec 1, 2026". It does not use the browser's
   * locale, so every visitor and every test sees the same text.
   *
   * :param iso: The date.
   * :return: The formatted date.
   */
  static formatDate(iso) {
    const date = MemberRules.toDate(iso);
    const day = MemberRules.DAY_NAMES[date.getUTCDay()];
    const month = MemberRules.MONTH_NAMES[date.getUTCMonth()];
    return `${day}, ${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
  }

  /**
   * Give a date in both forms: the one the actions take and the one people read.
   *
   * :param iso: The date.
   * :return: {date, display}.
   */
  static day(iso) {
    return {
      date: iso,
      display: MemberRules.formatDate(iso),
    };
  }

  /**
   * Describe today in the member's time zone.
   *
   * :param member: The member's public data.
   * :param now: Optional: the moment, as a Date or milliseconds.
   * :return: {date, weekday, display, timeZone}.
   */
  static todayInfo(member, now) {
    const today = MemberRules.today(member.timezone, now);
    return {
      date: today,
      weekday: MemberRules.FULL_DAY_NAMES[MemberRules.toDate(today).getUTCDay()],
      display: MemberRules.formatDate(today),
      timeZone: member.timezone,
    };
  }

  /**
   * Format an amount of money, with cents only when it has them, such as "$1,120" or
   * "$187.50".
   *
   * :param amount: The amount in currency units.
   * :param currency: An ISO 4217 code, such as "USD".
   * :return: The formatted amount.
   */
  static money(amount, currency) {
    const whole = Number.isInteger(amount);
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }

  /**
   * Write a number of hours, such as "1 hour" or "16 hours".
   *
   * :param hours: The number of hours.
   * :return: The text.
   */
  static hoursText(hours) {
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }

  /**
   * Return a size's label from the shared table, such as "Standard".
   *
   * :param size: A size id from SIZES.
   * :return: The label.
   */
  static sizeLabel(size) {
    for (const item of PACKAGE_KINDS.sizes) {
      if (item.id === size) {
        return item.label;
      }
    }
    return size;
  }

  /**
   * Return a package kind's label from the shared table, such as "Design".
   *
   * :param id: A package id from PACKAGE_IDS.
   * :return: The label.
   */
  static kindLabel(id) {
    for (const kind of PACKAGE_KINDS.kinds) {
      if (kind.id === id) {
        return kind.label;
      }
    }
    return id;
  }

  /**
   * Return the kinds of work a package starts after: its startsAfter, or none.
   *
   * :param item: One of the member's packages.
   * :return: A new list of package ids, empty when the package starts after nothing.
   */
  static startsAfter(item) {
    return Array.isArray(item.startsAfter) ? [...item.startsAfter] : [];
  }

  /**
   * Write what a package starts after, such as "Starts after: Design", or "" when it starts
   * after nothing. When the job has a package of one of these kinds, this package starts
   * the day after the last of them is finished, whoever does it
   * (docs/08-member-reply-protocol.md, section 6).
   *
   * :param item: One of the member's packages.
   * :return: The text, or "".
   */
  static startsAfterText(item) {
    const kinds = MemberRules.startsAfter(item);
    if (!kinds.length) {
      return "";
    }
    return `Starts after: ${MemberRules.listText(kinds.map((kind) => MemberRules.kindLabel(kind)))}`;
  }

  /**
   * Write a package's own hours for every size, such as
   * "Small: 10 hours · Standard: 20 hours · Large: 36 hours".
   *
   * :param item: One of the member's packages, with hours by size.
   * :return: The text.
   */
  static sizesText(item) {
    const parts = [];
    for (const size of MemberRules.SIZES) {
      parts.push(`${MemberRules.sizeLabel(size)}: ${MemberRules.hoursText(item.hours[size])}`);
    }
    return parts.join(" · ");
  }

  /**
   * Write one size as the quote form offers it, such as "Standard (20 hours)".
   *
   * :param item: One of the member's packages, with hours by size.
   * :param size: A size id from SIZES.
   * :return: The text.
   */
  static sizeOptionText(item, size) {
    return `${MemberRules.sizeLabel(size)} (${MemberRules.hoursText(item.hours[size])})`;
  }

  /**
   * The languages a package's label may name (labelLanguages()), and the codes that stand for
   * some of them, written in capitals or in brackets.
   */
  static LANGUAGES = [
    "English", "Japanese", "French", "German", "Spanish", "Italian", "Portuguese", "Dutch",
    "Swedish", "Norwegian", "Danish", "Finnish", "Icelandic", "Polish", "Czech", "Slovak",
    "Hungarian", "Romanian", "Bulgarian", "Croatian", "Serbian", "Slovenian", "Greek", "Turkish",
    "Russian", "Ukrainian", "Lithuanian", "Latvian", "Estonian", "Catalan", "Basque", "Welsh",
    "Irish", "Arabic", "Hebrew", "Persian", "Hindi", "Urdu", "Bengali", "Tamil", "Chinese",
    "Mandarin", "Cantonese", "Korean", "Thai", "Vietnamese", "Indonesian", "Malay", "Tagalog",
    "Swahili",
  ];
  static LANGUAGE_CODES = {
    EN: "English", ENG: "English", JA: "Japanese", JP: "Japanese", FR: "French", DE: "German", ES: "Spanish",
    PT: "Portuguese", NL: "Dutch", SV: "Swedish", PL: "Polish", KO: "Korean", ZH: "Chinese",
  };

  /**
   * How a label says the language of its words, each with the languages as its first group: "in
   * English", "translated to English", "(English)", "- English" or "English" at its end, "English:"
   * at its start, "English website copy" with only words for a page or a document between, and
   * "English-language". "French bakery website copy" says nothing of its words. BETWEEN and
   * WRITTEN are those words; a translation's own adjective may be the language it is from
   * ("English menu translation"), so there it must stand right before "translation".
   */
  static LANGUAGE_FORMS = MemberRules.languageForms();

  /**
   * Put the patterns of LANGUAGE_FORMS together.
   *
   * :return: {both, copy, translation}: patterns for any label, and for each kind only.
   */
  static languageForms() {
    const name = `(?:(?:british|american|brazilian|european|latin american|simplified|traditional|plain|both)\\s+)*(?:${MemberRules.LANGUAGES.join("|")})\\b`;
    const list = `(${name}(?:(?:\\s*[,/&+]\\s*(?:and\\s+)?|\\s+(?:and|or)\\s+)${name})*)`;
    const end = "(?=\\s*(?:$|[^\\p{L}\\p{N}\\s]|(?:only|and|or|for|with|from|language|version)\\b))";
    const between = "(?:(?:and|&|one|single|two|web|website|site|landing|home|homepage|page|pages|menu|menus|hours|opening|product|products|about|pricing|shop|store|online|app|blog|marketing|sales|short|full|small|standard|large|new|main|brochure|leaflet|flyer|newsletter|email|document|legal|privacy|notice|language)[\\s-]+)*";
    const written = "(?:copy|copywriting|texts?|words|wording|content|versions?|captions?|subtitles|descriptions?)\\b";
    return {
      both: [
        `\\b(?:in|into|to)\\s+${list}${end}`,
        `[(\\[]\\s*(?:in\\s+|all\\s+)?${list}(?:[\\s-]+(?:only|language|version|text|copy))?\\s*[)\\]]`,
        `(?<!\\b(?:from|not)\\s+|\\bnon-)${list}(?:[\\s-]+(?:only|language|version))?\\s*$`,
        `^\\s*${list}\\s*[:|\\u2013\\u2014-]\\s`,
        `${list}[\\s-]language\\b`,
      ],
      copy: [`(?<!\\b(?:from|not)\\s+|\\bnon-)${list}[\\s-]+${between}${written}`],
      translation: [`(?<!\\b(?:from|not)\\s+|\\bnon-)${list}[\\s-]+(?:translations?|versions?)\\b`],
    };
  }

  /**
   * Words that keep their capital inside a sentence when a role or label starts with one:
   * the names of languages, and the peoples and places they are named for, as a member may
   * write them ("English to Japanese translation", "Japanese copywriting").
   */
  static PROPER_WORDS = new Set([...MemberRules.LANGUAGES, "Brazilian", "British", "Filipino", "Latin"]);

  /**
   * Lowercase the first letter of a role or label for use inside a sentence, unless the
   * first word is an abbreviation, such as "UI design", or a proper word from PROPER_WORDS,
   * such as "English to Japanese translation".
   *
   * :param text: The text.
   * :return: The text with its first letter lowercased when that reads right.
   */
  static lowerFirst(text) {
    const second = text.charAt(1);
    if (second && second === second.toUpperCase() && second !== second.toLowerCase()) {
      return text;
    }
    const first = text.split(/[^\p{L}]/u)[0];
    if (MemberRules.PROPER_WORDS.has(first)) {
      return text;
    }
    return text.charAt(0).toLowerCase() + text.slice(1);
  }

  /**
   * List the ready-made dates from today, each in the form the actions take and with its
   * weekday, such as "in two weeks Tue 2026-12-15". The quote's deadline description gives
   * them, so the agent never works out a date.
   *
   * :param member: The member's public data.
   * :return: The dates as one line of text.
   */
  static dateChoicesText(member) {
    const today = MemberRules.today(member.timezone);
    const parts = [];
    for (const [name, days] of MemberRules.DATE_CHOICES) {
      const date = MemberRules.addDays(today, days);
      parts.push(`${name} ${MemberRules.dayName(date)} ${date}`);
    }
    return parts.join(", ");
  }

  /**
   * Join items as people write lists: "a", "a and b", "a, b and c".
   *
   * :param items: The items.
   * :return: The text.
   */
  static listText(items) {
    if (items.length <= 1) {
      return items.join("");
    }
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  /**
   * Put working days in week order, starting on Monday.
   *
   * :param workDays: Day names from DAY_NAMES.
   * :return: The same names, Monday first.
   */
  static weekOrder(workDays) {
    const order = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const sorted = [];
    for (const name of order) {
      if (workDays.includes(name)) {
        sorted.push(name);
      }
    }
    return sorted;
  }

  /**
   * Write the working days, such as "Mon–Fri", "every day" or "Mon, Wed and Fri".
   *
   * :param workDays: Day names from DAY_NAMES.
   * :return: The text.
   */
  static workDaysText(workDays) {
    const order = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const sorted = MemberRules.weekOrder(workDays);
    if (sorted.length === 7) {
      return "every day";
    }
    const first = order.indexOf(sorted[0]);
    const last = order.indexOf(sorted[sorted.length - 1]);
    if (sorted.length > 2 && last - first === sorted.length - 1) {
      return `${sorted[0]}–${sorted[sorted.length - 1]}`;
    }
    return MemberRules.listText(sorted);
  }

  /**
   * Words of a business's name, and first words that no person's name has.
   */
  static BUSINESS_WORDS = new Set((
    "shop store studio studios workshop works lab labs agency company co inc ltd llc group team house home web website "
    + "websites digital media software tech design designs creative art arts photo photography print press books copy "
    + "translation translations consulting services solutions freelance bakery cafe café coffee kitchen restaurant bar hotel"
  ).split(" "));
  static NO_FIRST_NAMES = new Set("a an the my our your new demo test testing trial sample example".split(" "));

  /**
   * Return the name the page and the agent use for the member, such as "Mina".
   *
   * A first name only when the whole name reads as a person's: two words, each a capital and
   * letters, with no word of a business's in them ("Mina Park"). Any other name is used whole, so
   * a shop called "Demo Shop", "9 Lives Studio" or "Claire's Corner" is never "Demo", "9" or
   * "Claire's".
   *
   * :param member: The member's public data, or anything with a name.
   * :return: shortName when the data has one, else the first or the whole name.
   */
  static shortName(member) {
    const name = member.name.trim();
    const words = name.split(/\s+/);
    const low = words.map((word) => word.toLowerCase());
    const person = words.length === 2 && words.every((word) => /^\p{Lu}[\p{L}\p{M}'’-]*$/u.test(word) && !/['’]s$/.test(word))
      && !MemberRules.NO_FIRST_NAMES.has(low[0]) && !low.some((word) => MemberRules.BUSINESS_WORDS.has(word));
    return member.shortName || (person ? words[0] : name);
  }

  /**
   * Write the public rate, such as "$70/hour".
   *
   * :param member: The member's public data.
   * :return: The text.
   */
  static rateText(member) {
    return `${MemberRules.money(member.rate.amount, member.rate.currency)}/${member.rate.per}`;
  }

  /**
   * Say whether the member charges a rush surcharge at all.
   *
   * :param member: The member's public data.
   * :return: True when both the surcharge and its window are above zero.
   */
  static hasRush(member) {
    return member.rushSurchargePct > 0 && member.rushWithinDays > 0;
  }

  /**
   * Write the rush rule, such as "+20% when the deadline is less than 7 days away".
   *
   * :param member: The member's public data.
   * :return: The text.
   */
  static rushText(member) {
    if (!MemberRules.hasRush(member)) {
      return "No rush surcharge";
    }
    const days = member.rushWithinDays === 1 ? "1 day" : `${member.rushWithinDays} days`;
    return `+${member.rushSurchargePct}% when the deadline is less than ${days} away`;
  }

  /**
   * Write how much time the member gives a week, such as "20 hours a week, Mon–Fri".
   *
   * :param member: The member's public data.
   * :return: The text.
   */
  static weekText(member) {
    return `${MemberRules.hoursText(member.weeklyHours)} a week, ${MemberRules.workDaysText(member.workDays)}`;
  }

  /**
   * Build the public profile, as the page shows it.
   *
   * :param member: The member's public data.
   * :param page: The address of the member's page.
   * :param now: Optional: the moment, as a Date or milliseconds.
   * :return: The profile, with the working rules as the owner wrote them and today's date.
   *   Each package carries startsAfter, always a list: the kinds of work it starts after.
   */
  static profile(member, page, now) {
    const packages = [];
    for (const item of member.packages) {
      packages.push({
        id: item.id,
        label: item.label,
        hours: Object.assign({}, item.hours),
        display: MemberRules.sizesText(item),
        startsAfter: MemberRules.startsAfter(item),
      });
    }
    const portfolio = [];
    for (const item of member.portfolio) {
      // An item has a url only when its member gave one.
      portfolio.push(item.url === undefined ? {title: item.title} : {title: item.title, url: item.url});
    }
    return {
      name: member.name,
      shortName: MemberRules.shortName(member),
      handle: member.handle,
      sample: member.sample,
      headline: member.headline,
      location: member.location,
      timeZone: member.timezone,
      languages: [...member.languages],
      roles: [...member.roles],
      skills: [...member.skills],
      rate: {
        amount: member.rate.amount,
        currency: member.rate.currency,
        per: member.rate.per,
        display: MemberRules.rateText(member),
      },
      rush: {
        surchargePct: MemberRules.hasRush(member) ? member.rushSurchargePct : 0,
        whenDeadlineWithinDays: MemberRules.hasRush(member) ? member.rushWithinDays : 0,
        display: MemberRules.rushText(member),
      },
      minHours: member.minHours,
      packages: packages,
      workingRules: [...member.workingRules],
      portfolio: portfolio,
      page: page,
      today: MemberRules.todayInfo(member, now),
    };
  }

  /**
   * Say whether the member works on a date.
   *
   * :param member: The member's public data.
   * :param iso: The date.
   * :return: True on one of the member's working days.
   */
  static worksOn(member, iso) {
    return member.workDays.includes(MemberRules.dayName(iso));
  }

  /**
   * Find the first day the member can work on new work.
   *
   * :param member: The member's public data.
   * :param today: Today's date.
   * :param notBefore: Optional: a date the work cannot start before, or null.
   * :return: The first working day on or after the latest of today, availableFrom and
   *   notBefore.
   */
  static startDate(member, today, notBefore = null) {
    let date = member.availableFrom > today ? member.availableFrom : today;
    if (MemberRules.given(notBefore) && notBefore > date) {
      date = notBefore;
    }
    // workDays is never empty (the generator checks it), so this ends within a week.
    for (let step = 0; step < 7 && !MemberRules.worksOn(member, date); step += 1) {
      date = MemberRules.addDays(date, 1);
    }
    return date;
  }

  /**
   * Count the working days a number of hours needs.
   *
   * :param member: The member's public data.
   * :param hours: The hours of work.
   * :return: ceil(hours * workDays / weeklyHours).
   */
  static daysNeeded(member, hours) {
    return Math.ceil((hours * member.workDays.length) / member.weeklyHours);
  }

  /**
   * Find the working day on which work started on a date is done.
   *
   * :param member: The member's public data.
   * :param start: The first working day.
   * :param days: The working days needed, 1 or more.
   * :return: The date of the last working day.
   */
  static finishDate(member, start, days) {
    let date = start;
    let counted = 0;
    for (;;) {
      if (MemberRules.worksOn(member, date)) {
        counted += 1;
        if (counted >= days) {
          return date;
        }
      }
      date = MemberRules.addDays(date, 1);
    }
  }

  /**
   * Return a refusal: nothing was worked out, and why.
   *
   * :param field: The argument that was refused.
   * :param reason: The reason, written for the client.
   * :return: {ok: false, reason, field}.
   */
  static refuse(field, reason) {
    return {
      ok: false,
      reason: reason,
      field: field,
    };
  }

  /**
   * Check a number of hours.
   *
   * :param hours: The value given.
   * :return: A refusal, or null when it is a whole number from 1 to MAX_HOURS.
   */
  static checkHours(hours) {
    if (!Number.isInteger(hours) || hours < 1 || hours > MemberRules.MAX_HOURS) {
      return MemberRules.refuse("hours", `Give the hours as a whole number from 1 to ${MemberRules.MAX_HOURS}.`);
    }
    return null;
  }

  /**
   * Say when the member can start and, for a number of hours, when they would finish.
   *
   * :param member: The member's public data.
   * :param args: {hours} or {}.
   * :param now: Optional: the moment, as a Date or milliseconds.
   * :return: Today, the first working day, the hours a week, the working days and the
   *   minimum hours; with hours, also the working days needed and the earliest finish.
   *   {ok: false, reason, field} for hours that are not a whole number from 1 to MAX_HOURS.
   */
  static availability(member, args, now) {
    const today = MemberRules.today(member.timezone, now);
    const start = MemberRules.startDate(member, today);
    const result = {
      ok: true,
      today: MemberRules.todayInfo(member, now),
      availableFrom: MemberRules.day(member.availableFrom),
      start: MemberRules.day(start),
      weeklyHours: member.weeklyHours,
      workDays: MemberRules.weekOrder(member.workDays),
      minHours: member.minHours,
    };
    if (args && args.hours !== undefined) {
      const refusal = MemberRules.checkHours(args.hours);
      if (refusal) {
        return refusal;
      }
      const days = MemberRules.daysNeeded(member, args.hours);
      result.hours = args.hours;
      result.daysNeeded = days;
      result.earliestFinish = MemberRules.day(MemberRules.finishDate(member, start, days));
      if (args.hours < member.minHours) {
        result.belowMinHours = `${MemberRules.shortName(member)} takes work of ${MemberRules.hoursText(member.minHours)} or more.`;
      }
    }
    return result;
  }

  /**
   * Find one of the member's packages by id.
   *
   * :param member: The member's public data.
   * :param id: The package id.
   * :return: The package, or null when the member does not take that kind of work.
   */
  static findPackage(member, id) {
    for (const item of member.packages) {
      if (item.id === id) {
        return item;
      }
    }
    return null;
  }

  /**
   * Say whether an optional argument was given. null counts as not given.
   *
   * :param value: The argument.
   * :return: True when it is neither undefined nor null.
   */
  static given(value) {
    return value !== undefined && value !== null;
  }

  /**
   * Put a label or a word in the form labels are compared in: lower case, every run of
   * characters that are not letters or digits made one space, and a space at each end, so
   * "Privacy-notice" holds " privacy " and "terms & conditions" holds " terms ".
   *
   * :param text: The text.
   * :return: The compared form.
   */
  static labelWords(text) {
    return ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  }

  /**
   * Find the member's working rule that rules out a package by its label: the first entry
   * of labelRules that covers the package's kind and one of whose words (or phrases) is a
   * whole word of the label, in any case. The member writes each entry in the public data
   * file: the rule as written in workingRules, the kinds it covers and the words that name
   * the work it rules out. It is a floor under the agent's own reading of the rules, not the
   * reading itself: only callers' code and the arbiter pass a label, never the member's agent
   * (docs/08-member-reply-protocol.md, sections 2 and 4).
   *
   * :param member: The member's public data.
   * :param packageId: The package's kind.
   * :param label: The package's label from the request, or undefined.
   * :return: {rule, word}, or null when no rule rules the package out or no label is given.
   */
  static labelRule(member, packageId, label) {
    if (typeof label !== "string" || !label.trim() || !Array.isArray(member.labelRules)) {
      return null;
    }
    const words = MemberRules.labelWords(label);
    for (const entry of member.labelRules) {
      if (!entry.kinds.includes(packageId)) {
        continue;
      }
      for (const word of entry.words) {
        if (words.includes(MemberRules.labelWords(word))) {
          return {
            rule: entry.rule,
            word: word,
          };
        }
      }
    }
    return null;
  }

  /**
   * The languages a label says its words are in, by any spelling of LANGUAGE_FORMS.
   *
   * :param label: The label.
   * :param packageId: "copy" or "translation".
   * :return: Names from LANGUAGES, each once, in the label's order; "Bilingual" among them for a
   *   label that only says there are several.
   */
  static labelLanguages(label, packageId) {
    const codes = Object.keys(MemberRules.LANGUAGE_CODES).join("|");
    const text = String(label)
      .replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${codes})(?![\\p{L}\\p{N}])`, "gu"), (code) => MemberRules.LANGUAGE_CODES[code])
      .replace(new RegExp(`(?<=[(\\[]\\s*)(?:${codes})(?=\\s*[)\\]])`, "giu"), (code) => MemberRules.LANGUAGE_CODES[code.toUpperCase()]);
    const places = [];
    for (const form of [...MemberRules.LANGUAGE_FORMS.both, ...(MemberRules.LANGUAGE_FORMS[packageId] || [])]) {
      for (const match of text.matchAll(new RegExp(form, "giu"))) {
        places.push([match.index, match[1]]);
      }
    }
    const names = [];
    for (const [, list] of places.sort((a, b) => a[0] - b[0])) {
      for (const [word] of list.matchAll(/\p{L}+/gu)) {
        const name = MemberRules.LANGUAGES.find((entry) => entry.toLowerCase() === word.toLowerCase());
        if (name !== undefined && !names.includes(name)) {
          names.push(name);
        }
      }
    }
    const several = /\b(?:bi|tri|multi)-?lingual\b|\b(?:dual|two|three|both)[\s-]languages?\b/i.exec(text);
    return several !== null && names.length < 2 ? [...names, "Bilingual"] : names;
  }

  /**
   * The working rule that rules out a package whose label names another language than the one the
   * member works in for that kind (packages[].language): "Website copy (English)" for one who
   * writes copy in Japanese only. It is the site's own check, as labelRule() is, for every way
   * of writing it that no word list holds. A translation may name the language it is from
   * beside the member's own.
   *
   * :param member: The member's public data.
   * :param item: The package, with language when they work in one only.
   * :param label: The label from the request, or undefined.
   * :return: {rule, word}, or null when the label names no other language or no rule says so.
   */
  static languageRule(member, item, label) {
    if (item.language === undefined || typeof label !== "string" || !label.trim()) {
      return null;
    }
    const names = MemberRules.labelLanguages(label, item.id);
    const other = names.find((name) => name !== item.language);
    if (other === undefined || (item.id === "translation" && names.includes(item.language) && other !== "Bilingual")) {
      return null;
    }
    const rule = MemberRules.ruleOfLanguage(member.workingRules, item.id, item.language);
    return rule === null ? null : {rule: rule, word: other};
  }

  /**
   * How a working rule names the work it is about, for the two kinds whose work is words.
   *
   * :param packageId: "copy" or "translation".
   * :return: The pattern.
   */
  static wordsWork(packageId) {
    return packageId === "translation" ? /\btranslat/i : /\b(?:copy|writ(?:e|es|ing)|texts?|words)\b/i;
  }

  /**
   * Find the working rule about the one language a member writes or translates into.
   *
   * :param rules: The working rules.
   * :param packageId: "copy" or "translation".
   * :param language: The language.
   * :return: The rule as written, or null.
   */
  static ruleOfLanguage(rules, packageId, language) {
    const work = MemberRules.wordsWork(packageId);
    return rules.find((rule) => work.test(rule) && MemberRules.labelWords(rule).includes(MemberRules.labelWords(language))) || null;
  }

  /**
   * The language or languages the words of a member's copy or translation come out in, and the
   * working rule that says so. A package's `language` gives it as data. Without it, a rule in
   * plain words gives it when it says so by itself ("I write copy in French only."): it is about
   * writing or translating, it says "only", and it names a language as a label would
   * (labelLanguages()). What follows a "no" or a "never" is left out of that reading, and a rule
   * about talking ("I answer emails in English only.") says nothing of the work. A visitor's shop
   * has only such rules.
   *
   * :param rules: The working rules.
   * :param packageId: The package's kind.
   * :param language: The package's language, or undefined.
   * :return: {rule, languages}, rule null when the data names a language no rule speaks of, or
   *   null when nothing limits the language.
   */
  static languageLimit(rules, packageId, language) {
    if (packageId !== "copy" && packageId !== "translation") {
      return null;
    }
    if (language !== undefined) {
      return {rule: MemberRules.ruleOfLanguage(rules, packageId, language), languages: [language]};
    }
    const work = MemberRules.wordsWork(packageId);
    const talk = /\b(?:repl(?:y|ies)|answers?|speak|talk|e-?mails?|calls?|meet(?:ings?)?|messages?|write\s+to)\b/i;
    for (const rule of rules) {
      const said = rule.split(/\b(?:no|not|never)\b|n['’]t\b/i)[0];
      if (work.test(said) && /\bonly\b/i.test(said) && !talk.test(said)) {
        const languages = MemberRules.labelLanguages(said, packageId).filter((name) => name !== "Bilingual");
        if (languages.length) {
          return {rule: rule, languages: languages};
        }
      }
    }
    return null;
  }

  /**
   * The longest rule paymentRules() reads, in characters: a shop's form and the arbiter take none longer
   * (services/arbiter/src/policy.js, MAX_RULE). A rule comes from somebody else's site, and one of
   * thousands of digits held the visitor's tab for seconds.
   */
  static MAX_RULE = 200;

  /**
   * The working rules about paying the member: when, how, or how much. They go with every package the
   * member takes, whatever its label says, since no label pays anybody.
   *
   * No field of member.json says which rule is one, so it is read from the rule's own words, in
   * English, by the shape of its sentences and never by a model (PaymentWords.isPayment()). A rule about
   * work that has to do with payments is about the work. A rule is only ever quoted, whole.
   *
   * :param rules: The working rules.
   * :return: Those rules as written, in their order, each once; none longer than MAX_RULE.
   */
  static paymentRules(rules) {
    return [...new Set(rules)].filter((rule) => rule.length <= MemberRules.MAX_RULE && PaymentWords.isPayment(rule));
  }

  /**
   * The share a payment rule asks for before the work starts, when it has one share in it: 50 for "I
   * start after 50% is paid upfront.", and for "New clients pay half upfront." too, whoever the client
   * is. So it is never written anywhere; only upfrontCovers() uses it.
   *
   * :param rule: A rule from paymentRules().
   * :return: The percentage, or null when the rule gives none, several, or not before the work.
   */
  static upfrontShare(rule) {
    const text = PaymentWords.plain(rule);
    const shares = text.match(/\d+(?:\.\d+)?%|\bhalf\b/g) || [];
    const first = /\bupfront\b|\bin advance\b|\bbefore (?:i|we|work|the work) (?:start|begin)s?\b|\bdeposit\b/;
    if (shares.length !== 1 || !first.test(text)) {
      return null;
    }
    return shares[0] === "half" ? 50 : Number.parseFloat(shares[0]);
  }

  /**
   * Tell whether an upfront share is all a rule on payment asks for. Beside every other rule, the terms
   * (of the client's choice) and the signed sheet (of the agreed share) say that the share does not
   * change it. That is true of any rule, whomever it is for and even if it was read as one on payment by
   * mistake, so a wrong answer here can leave the sentence out and never makes it untrue.
   *
   * :param rule: A rule from paymentRules().
   * :param pct: The upfront share, in percent.
   * :return: True when the rule asks for one share upfront and this one is at least that.
   */
  static upfrontCovers(rule, pct) {
    const share = MemberRules.upfrontShare(rule);
    return share !== null && share <= pct;
  }

  /**
   * The working rules that limit what a client gets from a package the member takes, and that the
   * package's label leaves open. Whoever shows or signs that the member takes it shows these with
   * it, in the member's own words (docs/08-member-reply-protocol.md, sections 3 and 7).
   *
   * What settles a rule in the member's favour, so that there is nothing left to say:
   *
   * - A rule on the language of the words (languageLimit()): only a label that says the words are
   *   in that language. "Menu copy in Japanese" does. "Menu copy" does not, and neither does
   *   "Japanese restaurant menu copy", which says whose menu it is. A translation's label may name
   *   the language it is from as well.
   * - A rule on work the member never does (an entry of labelRules, such as "I don't translate
   *   legal or medical text."): any label. One that names such work is refused (labelRule()), and
   *   one that passes the member's own list of words names other work, from which the rule takes
   *   nothing. With no label nothing was checked, so the rule stays open.
   * - A rule about paying the member (paymentRules()): nothing in a label.
   *
   * A rule in plain words that is none of these (a visitor's shop, whose rules carry no kinds and no
   * words) is not in the list: no data says which work it limits. The member's agent reads it.
   *
   * :param member: {workingRules, packages, labelRules}: the member's public data, or what a caller
   *   read of it. labelRules is optional.
   * :param packageId: The package's kind.
   * :param label: The package's label from the request, or undefined or null.
   * :return: A list of {rule, languages}, languages empty for a rule about something else, and
   *   payment: true on a rule about paying the member, which come last.
   */
  static openRules(member, packageId, label) {
    const named = typeof label === "string" && label.trim() ? MemberRules.labelLanguages(label, packageId) : null;
    const open = [];
    const item = MemberRules.findPackage(member, packageId);
    const limit = MemberRules.languageLimit(member.workingRules, packageId, item === null ? undefined : item.language);
    if (limit !== null) {
      const theirs = (name) => limit.languages.includes(name);
      const settled = named !== null && named.length > 0
        && (packageId === "translation" ? named.some(theirs) && !named.includes("Bilingual") : named.every(theirs));
      if (!settled) {
        open.push(limit);
      }
    }
    if (named === null && Array.isArray(member.labelRules)) {
      for (const entry of member.labelRules) {
        if (entry.kinds.includes(packageId) && !open.some((other) => other.rule === entry.rule)) {
          open.push({rule: entry.rule, languages: []});
        }
      }
    }
    for (const rule of MemberRules.paymentRules(member.workingRules)) {
      if (!open.some((other) => other.rule === rule)) {
        open.push({rule: rule, languages: [], payment: true});
      }
    }
    return open;
  }

  /**
   * The language a package's words come out in, for a caller whose label does not name it: a
   * calling site can then say so, whatever the member's agent wrote. A quote without a label,
   * as the member's own agent asks for it, never carries it: the agent has the rules to read.
   *
   * :param item: The member's package, with language when they work in one only.
   * :param label: The package's label from the caller's request, or undefined.
   * :return: {language}, or {} when there is nothing to say.
   */
  static languageNote(item, label) {
    if (item.language === undefined || typeof label !== "string" || !label.trim()
      || MemberRules.labelWords(label).includes(MemberRules.labelWords(item.language))) {
      return {};
    }
    return {language: item.language};
  }

  /**
   * Check a quote request before anything is worked out. Each refusal names one problem.
   *
   * A label that one of the member's labelRules covers, or that names another language than the
   * one they work in for that kind (languageRule()), is refused right after the kind,
   * whatever the size: the refusal quotes the working rule as the member wrote it, and
   * carries it as `rule` too, so a caller can show the member's own words.
   *
   * :param member: The member's public data.
   * :param args: {packageId, size or hours, deadline (optional), notBefore (optional),
   *   label (optional)}.
   * :param today: Today's date in the member's time zone.
   * :param earliest: The earliest date that is still today somewhere (earliestToday()). A
   *   deadline is refused as past only when it is before this. Defaults to today.
   * :return: A refusal, or null when the request can be priced.
   */
  static checkQuote(member, args, today, earliest = today) {
    const name = MemberRules.shortName(member);
    const item = MemberRules.findPackage(member, args.packageId);
    if (item === null) {
      const labels = [];
      for (const candidate of member.packages) {
        labels.push(candidate.label);
      }
      return MemberRules.refuse("packageId", `${name} does not take that kind of work. ${name} takes: ${labels.join(", ")}.`);
    }
    const ruledOut = MemberRules.labelRule(member, item.id, args.label) || MemberRules.languageRule(member, item, args.label);
    if (ruledOut !== null) {
      return Object.assign(MemberRules.refuse("label", `${name}'s working rule "${ruledOut.rule}" rules out this work: its label names "${ruledOut.word}".`), {
        rule: ruledOut.rule,
      });
    }
    const bySize = MemberRules.given(args.size);
    const byHours = MemberRules.given(args.hours);
    if (bySize && byHours) {
      return MemberRules.refuse("hours", "Give a size or hours, not both.");
    }
    if (!bySize && !byHours) {
      return MemberRules.refuse("size", `Give a size (${MemberRules.listText(MemberRules.SIZES).replace(/ and /, " or ")}) or the hours.`);
    }
    if (bySize && !MemberRules.SIZES.includes(args.size)) {
      return MemberRules.refuse("size", `There is no size "${args.size}". Use ${MemberRules.listText(MemberRules.SIZES).replace(/ and /, " or ")}.`);
    }
    if (byHours) {
      const badHours = MemberRules.checkHours(args.hours);
      if (badHours) {
        return badHours;
      }
    }
    const hours = bySize ? item.hours[args.size] : args.hours;
    if (hours < member.minHours) {
      const why = bySize
        ? `${name}'s ${args.size} ${MemberRules.lowerFirst(item.label)} package is ${MemberRules.hoursText(hours)}`
        : `${MemberRules.hoursText(hours)} is below that`;
      return MemberRules.refuse(bySize ? "size" : "hours", `${name} takes work of ${MemberRules.hoursText(member.minHours)} or more, and ${why}.`);
    }
    if (MemberRules.given(args.notBefore) && !MemberRules.isDate(args.notBefore)) {
      return MemberRules.refuse("notBefore", "Give notBefore as a date, YYYY-MM-DD.");
    }
    if (MemberRules.given(args.deadline)) {
      if (!MemberRules.isDate(args.deadline)) {
        return MemberRules.refuse("deadline", "Give the deadline as a date, YYYY-MM-DD.");
      }
      // Past only when it has passed everywhere: a date before the member's today can still
      // be today for the client, and is then quoted as one the member cannot meet.
      if (args.deadline < earliest) {
        return MemberRules.refuse("deadline", `The deadline, ${MemberRules.formatDate(args.deadline)}, is before today, ${MemberRules.formatDate(today)}.`);
      }
    }
    return null;
  }

  /**
   * Price a piece of work with the member's public rate and check it against the deadline.
   *
   * The hours are the member's own hours for the package at the size given, or the hours
   * given. With a deadline that can be met, the price is for finishing by it. When it
   * cannot be met, the price is for finishing on the earliest finish date, so that date
   * decides the rush surcharge instead. With no deadline there is no rush, and the quote
   * gives the earliest finish.
   *
   * A deadline before the member's today that is still today somewhere (see
   * earliestToday()) is quoted, not refused: the member cannot meet it, so the quote is
   * not feasible and says why.
   *
   * notBefore is for a package that follows another (docs/08-member-reply-protocol.md,
   * section 4): the work cannot start before that date, so the start is the first working
   * day on or after the latest of today, availableFrom and notBefore. A notBefore that has
   * passed changes nothing. Every quote gives nextStart, the day after its earliest finish,
   * which is the notBefore for the package that follows.
   *
   * label is the package's label from the caller's request, such as "Privacy notice in
   * Japanese". It changes no figure: it is read against the member's labelRules
   * (labelRule()) and the language they work in (languageRule()), and a label one of them covers is
   * refused with the rule as written; and for
   * copy or a translation that a member does in one language, a label that does not name it gets
   * that language back (languageNote()).
   * A quote without a label is never refused for one: the member's agent asks for that one.
   *
   * :param member: The member's public data.
   * :param args: {packageId, size or hours, deadline (optional), notBefore (optional),
   *   label (optional)}.
   * :param now: Optional: the moment, as a Date or milliseconds. Guild Street's arbiter
   *   passes its own clock here.
   * :return: The quote: the hours used and where they came from; feasible and, if not,
   *   whyNot; the start, the working days needed and the earliest finish; whether the
   *   rush surcharge applies; the price as a number and as text; and any language. {ok: false, reason,
   *   field} when the request is refused, such as below the member's minimum hours, and
   *   {ok: false, reason, field: "label", rule} when a working rule rules out the label.
   */
  static quote(member, args, now) {
    const today = MemberRules.today(member.timezone, now);
    const refusal = MemberRules.checkQuote(member, args, today, MemberRules.earliestToday(now));
    if (refusal) {
      return refusal;
    }
    const name = MemberRules.shortName(member);
    const item = MemberRules.findPackage(member, args.packageId);
    const bySize = MemberRules.given(args.size);
    const hours = bySize ? item.hours[args.size] : args.hours;
    const deadline = MemberRules.given(args.deadline) ? args.deadline : null;
    const notBefore = MemberRules.given(args.notBefore) ? args.notBefore : null;
    const start = MemberRules.startDate(member, today, notBefore);
    const days = MemberRules.daysNeeded(member, hours);
    const finish = MemberRules.finishDate(member, start, days);
    const feasible = deadline === null || finish <= deadline;
    // The date the price is for: the deadline when it can be met, otherwise the earliest
    // finish. With no deadline nothing is rushed.
    let decisive = null;
    if (deadline !== null) {
      decisive = feasible ? deadline : finish;
    }
    const rush = decisive !== null && MemberRules.hasRush(member)
      && MemberRules.daysBetween(today, decisive) < member.rushWithinDays;
    // Work in cents, so no amount picks up a floating-point error.
    const rateCents = Math.round(member.rate.amount * 100);
    const baseCents = hours * rateCents;
    const rushCents = rush ? Math.round((baseCents * member.rushSurchargePct) / 100) : 0;
    const totalCents = baseCents + rushCents;
    const currency = member.rate.currency;
    let basis = `${MemberRules.hoursText(hours)} at ${MemberRules.rateText(member)}`;
    if (rush) {
      basis += `, plus ${member.rushSurchargePct}% rush`;
    }
    // With its date, day's name and all: agents repeat these words, and gave the deadline the
    // weekday of another date in the quote when they had none (QA 12/24).
    let priceIsFor = "work with no deadline";
    if (deadline !== null) {
      priceIsFor = `finishing ${feasible ? "by the deadline" : "on the earliest finish date"}, ${MemberRules.formatDate(decisive)}`;
    }
    const result = {
      ok: true,
      packageId: item.id,
      package: item.label,
      ...MemberRules.languageNote(item, args.label),
      size: bySize ? args.size : null,
      hours: hours,
      hoursFrom: bySize
        ? `${name}'s own hours for a ${args.size} ${MemberRules.lowerFirst(item.label)} package`
        : "the hours asked for",
      deadline: deadline === null ? null : MemberRules.day(deadline),
      notBefore: notBefore === null ? null : MemberRules.day(notBefore),
      feasible: feasible,
    };
    if (!feasible) {
      result.whyNot = start > deadline
        ? `${name} can start on ${MemberRules.formatDate(start)}, after the deadline, ${MemberRules.formatDate(deadline)}.`
        : `The earliest finish is ${MemberRules.formatDate(finish)}, after the deadline, ${MemberRules.formatDate(deadline)}.`;
    }
    return Object.assign(result, {
      start: MemberRules.day(start),
      daysNeeded: days,
      earliestFinish: MemberRules.day(finish),
      nextStart: MemberRules.day(MemberRules.addDays(finish, 1)),
      rush: rush,
      rushSurchargePct: rush ? member.rushSurchargePct : 0,
      currency: currency,
      basePrice: baseCents / 100,
      rushSurcharge: rushCents / 100,
      price: totalCents / 100,
      priceDisplay: MemberRules.money(totalCents / 100, currency),
      priceBasis: basis,
      priceIsFor: priceIsFor,
      today: MemberRules.day(today),
    });
  }
}

/**
 * Reads whether a working rule says when, how or how much the client pays the member, from the shape
 * of its sentences and never from one word: "I don't translate invoices." has the word and is about the
 * work, "Net 30, no exceptions." has none and is about paying. English only, fixed patterns, no model.
 *
 * How one sentence is read (saysPayment(), with the lists of patterns()):
 *
 * 1. It is left out when the money in it is somebody else's (ELSEWHERE): "Your customers pay on delivery."
 * 2. What the member does is taken out of it (member), up to the next "until", "before", "once" and the
 *    like. "I don't build stores that take payments" leaves nothing; "I send the files once the invoice
 *    is paid" leaves "once the invoice is paid". Where what they do is to ask for the money (asks), or to
 *    say how they take it or give it back (takes), the rule is on payment.
 * 3. What is left must have the shape of a term of payment (shapes, portions). A word for money has to
 *    stand by itself in it: "a deposit before", never "a deposit slip"; "half the fee", never "half the texts".
 *
 * Where it is not sure it says no. A rule it misses is on the member's page and with their agent, as
 * every rule is; one it takes by mistake would be on a signed sheet as a condition on payment. The
 * sentences it is held to are in sites/desk/tests/payment-sentences.mjs: add the one it got wrong there
 * before changing a pattern.
 */
class PaymentWords {
  /**
   * The patterns, put together from the words they share. They read what plain() gives: lower case,
   * single spaces, "50%", "upfront".
   *
   * :return: {member, asks, takes, shapes, portions, material}: regular expressions, and lists of them.
   */
  static patterns() {
    const currency = "(?:(?:us |swiss )?(?:dollars?|francs?)|usd|chf|euros?|eur|pounds?|gbp|yen|cents?)";
    const amount = `(?:\\p{Sc} ?\\d[\\d.,]*k?|(?:\\d[\\d.,]*k?|five|ten|twenty|fifty|hundred) ${currency})(?![\\w%])`;
    const price = "(?:price|fee|rate|total|amount|sum|cost|quote|estimate|budget|invoice|bill|balance|money|payment)";
    const part = "(?<![\\w.,])(?:\\d+(?:\\.\\d+)?%|(?:one )?half|(?:a|one|two|three) quarters?|(?:a|one|two|three|first|second|final|last) thirds?)";
    // "50%", "a third of the fee", "half"; not "half-finished". What follows a share has to fit as well.
    const share = `${part}(?: (?:of )?(?:(?:the|my|your|our|each|agreed|total|quoted|full|whole|final|project) )*${price}| of it)?(?![\\w%-])`;
    const full = `(?:full|whole|entire|remaining) (?:\\w+ )?${price}`;
    const money = `(?:${share}|${full}|${amount})`;
    const deposit = "(?:deposits?|retainers?|prepayments?|(?:down|upfront|advance|initial|first|full|final|last|milestone) payments?"
      + "|(?:upfront|booking|cancellation|kill|late|no-show|flat|fixed|rush|licen[cs]e|transfer) fees?|(?:flat|fixed) (?:price|rate))";
    // What the client pays: "the balance", "half the fee", "the whole thing".
    const owed = `(?:the |an? |your |my )?(?:rest|deposit|invoice|bill|balance|remainder|money|fee|whole \\w+|${money})`;
    const method = "(?:paypal|venmo|wise|revolut|stripe|cash|cheques?|checks?|(?:(?:credit|debit|bank) )?cards?"
      + `|(?:bank|wire) transfers?|${currency})(?![\\w-])`;
    const methods = `(?:by |via |in )?${method}(?:(?:, or|,| or| and) (?:by |via |in )?(?:${method}|crypto(?![\\w-])))*`;
    const number = "(?:\\d+|an?|one|two|three|four|five|six|seven|ten|fourteen|thirty|sixty)";
    const event = "(?:delivery|completion|approval|signature|signing|booking|kickoff|launch|start|beginning|end|handover|acceptance|signoff|receipt|release"
      + "|midpoint|halfway|milestones?|drafts?|sketch(?:es)?|proofs?|contract|agreement|files|shoot|concepts?|month|week)";
    // When: "upfront", "on delivery", "before I start", "within 14 days".
    const when = "(?:upfront|in advance|beforehand|down|midway|halfway|to (?:start|begin|book|reserve|hold|secure|confirm)"
      + "|(?:now|first|later|today|before|after|afterwards?)(?= and | for |[,:]|$)"
      + `|(?:on|upon|at|by|before|after|with|from) (?:(?:the|your|my|our|each|every|any|an?|project|final|first|last|signed|rough) )*${event}`
      + "|(?:before|after|when|once|until|as soon as) (?:i|we|you|work|any|anything)|(?:when|once|until|as soon as) the"
      + `|(?:within|in|inside|after) ${number} (?:\\w+ )?(?:days?|weeks?|months?|hours)|\\d+ (?:\\w+ )?days (?:after|from))(?![\\w-])`;
    // When, or how: "monthly", "by the hour", "in three instalments", "by bank transfer", "at cost".
    const how = `(?:${when}|(?:hourly|daily|weekly|monthly|per|every|each|separately|automatically|extra|late|as|like)(?![\\w-])|net \\d`
      + "|the (?:\\w+ )?(?:\\w*day|week|month|moment)(?!\\w)|(?:before|after) the|(?:through|via) \\w+"
      + `|at (?:cost|half|double|time and|${amount}|\\d+%|(?:my|the|an?) (?:\\w+ )*(?:rate|price|fee))`
      + "|for (?:the |each |every |what |as )?(?:hours|time|days|words|you|i)(?!\\w)"
      + "|by (?:the |each )?(?:hour|day|word|page|piece|project|milestone|minute|image|line|\\d+(?:st|th))"
      + "|on (?:the )?(?:\\d+(?:st|nd|rd|th)|(?:first|last) \\w+|\\w+days?|time)"
      + `|in (?:one go|full|halves|thirds|(?:${number}|equal|monthly|weekly) (?:\\w+ )?(?:parts?|halves|instal?lments?|payments?|stages?|milestones?))`
      + `|(?:by|via|in|with|through) ${method})`;
    // What may come after a word that stands by itself: "a deposit before", never "a deposit slip".
    const end = "(?= ?(?:$|[,:]))";
    const next = "(?= ?(?:$|[,:])| (?:(?:is|are)(?! (?:shown|displayed|designed|drawn|written|translated|built|coded|tested|checked|explained|handled|printed|set)\\b)"
      + "|has|have|must|before|after|until|when|once|if|on|at|in|within|upfront|by|for|from|to|with|without|due|paid|required|needed|only|per|every|first|then|as|and an?|and the"
      + "|holds|books|secures|reserves|confirms|covers|stays|goes|comes|lands|gets|starts?|plus|of (?:\\p{Sc}|\\d))(?!\\w))";
    const be = "(?: (?:is|are|gets?|must|has|have|to|be|been|needs?|should|will|falls?|comes?|becomes?|shows?|as|still|always|only|all|then|fully|actually|more|than|up|days?|weeks?|months?|\\d+|an?))*";
    const client = "(?:you|(?:\\w+ )?(?:clients?|customers|companies|agencies|startups|no-shows)|first-timers|everyone|they)";
    const clientDoes = `(?:(?:^|[,:] |please |then |just |and |but |so )|\\b${client}(?:'ll)?(?: (?:can|may|must|should|have|has|need|needs|always|only|will|usually|still|to|don't|do not))* )`;
    const list = (texts) => texts.map((text) => new RegExp(text, "u"));
    return {
      // From "I" or "we" to where the sentence turns to something else
      member: new RegExp("\\b(?:i|we)\\b(?: once)?.*?(?=$|[,:]| (?:before|after|until|till|unless|once|when|while|if|without|but|because|so|than|otherwise)(?!\\w)"
        + "| and (?:i|we|you|the|half|expect|ask|take|need|invoice|bill|charge|get|\\d+%)(?!\\w)"
        + `|(?<!ask|work|you) (?:with|for|against|on|at) (?:an? |the )?(?:(?:\\S+ )?${deposit}|${money}))`, "gu"),
      // What the member asks for, after "I"; not after "I don't", unless an "until" or the like follows
      asks: list([
        // "need half the money", "ask for a retainer"
        "^ (?:need|want|like|require|expect|ask|ask (?:you )?for|take|get|receive|collect|request|accept|prefer|work on|work with)(?: only| at least| about| just)? (?:.* and an? )?"
          + `(?:(?:the|an?|my|your|any|non-refundable|refundable|small|flat|monthly|weekly|\\d+%|${amount}) )*(?:${money}|${deposit}|payment|(?<=(?:the|my|your|any) )(?:money|balance|fee))${next}`,
        // "keep the deposit", "keep half if you cancel", "have a 25% cancellation fee"
        `^ (?:keep|have|hold) (?:(?:the|an?|my|your|any|\\d+%|${amount}) )*(?:${deposit}${next}|${money}(?= ?$| (?:if|when|once|even)(?!\\w)))`,
        // "charge per word", "invoice monthly"
        "^ (?:\\w+ and )?(?:charge|bill|invoice)(?!\\w)(?! (?:myself|nothing|no|my|your|into|through|ahead)(?!\\w))",
        // "send one invoice at the end"
        `^ (?:send|issue) (?:(?:one|an?|my|the|single|final|weekly|monthly) )*(?:invoice|bill)s?${next}`,
        // "get paid on delivery"
        "^ (?:(?:count|insist) on )?(?:(?:be|been|being|get|getting) )?paid(?! to )",
        // "ask clients to pay half upfront"
        "^ (?:ask|want|need|require|expect|like|prefer) (?:\\w+ ){1,3}to (?:pay|settle|prepay)(?! attention)(?!\\w)",
        // "add VAT to every invoice"
        `^ add (?:${amount}|vat|gst|tax|${share} (?:to|on|for|per|an?|if|when|every) |(?:it|that|this|them) to (?:the|your) ${price})`,
      ]),
      // How they take it or give it back, after "I" and after "I don't" alike
      takes: list([
        // "accept card or PayPal", "take payment in euros"
        `^ (?:accept|take)(?: only)? (?:payments? (?:in|by|via|with|through) |.* as payment(?!\\w)|${methods}(?= ?$|[,:] ?(?:in|no|not|never|just|only)(?!\\w)| (?:only|in|for payment|if|when|on)(?!\\w)))`,
        // "offer refunds"
        "^ (?:refund|(?:give|offer|do|issue|make|allow) (?:(?:no|partial|full|any) )*refunds?)(?!\\w)",
        // "do net 60"
        "^ (?:(?:accept|offer|work on) )?net \\d",
      ]),
      // What the rest of the sentence says
      shapes: list([
        // "net 30"; not ".NET 10"
        "(?<![.\\w])net[ -]?(?:7|\\d\\d)(?!\\w)",
        // "paid in three instalments", "billed at cost", "once you've paid"; not "paid ads"
        `\\b(?:(?:pre)?paid(?: for(?= \\w))?|payable|prepay|billed|invoiced|(?<!batter.*)charged)(?= ?(?:$|[,:])| (?:for (?:as|each|every|when) |(?:(?:to )?(?:me|us)|it|${how}|${owed})(?!\\w)|(?:only|all) ))`,
        // "priced per page"
        "\\bpriced (?:per|by the) ",
        // "you pay half", "new clients pay in advance", "please pay within a week"; not "pay attention"
        `${clientDoes}(?:pays?|owes?) (?:me|us|up|only|everything|it all|nothing|on|in|by|(?:my|our) \\w+|for (?:what|(?:the |${number} )(?:\\w+ )?(?:hours|days|time|session|work))|${owed}|${how})(?!\\w)`,
        // "settle the invoice", "transfer the balance", "fund the milestone"
        `${clientDoes}(?:settles? (?:up|within|(?:every |each )?${owed})|(?:wire|transfer) (?:me |us )?${owed}|fund (?:the|each|every|your) (?:\\w+ )?milestone)(?!\\w)`,
        // "as soon as you pay", "seven days to pay", "send payment"
        `\\b${client} pays?${end}`,
        `\\b${number} (?:\\w+ )?(?:days|weeks) to (?:pay|settle)(?!\\w)`,
        `\\bsend (?:me |us )?(?:the |your )?payments?${next}`,
        // "the balance is due", "half is still owed", "when the money lands"
        `(?:${money}|\\b(?:${deposit}|payments?|invoices?|bills?|balance|amount|instal?lments?|fees?|money|transfer))${be} (?:due|paid|payable|owed|settled|collected|received|required`
          + "|cleared|closed|outstanding|overdue|unpaid|late|arrives?|arrived|clears?|lands?|landed|comes in|(?<=is )in(?= ?(?:$|[,:]))|in my|reaches me|(?:not |non-?)?refund(?:able|ed))(?![\\w-])",
        // "payment on delivery", "invoices every two weeks"; not "payments via Stripe need two days of testing"
        `(?:^|[,:] )(?:(?:full|final|all|the|my|your|our|each|first|partial|${part}) )*(?:payments?|billing|invoic(?:e|es|ing)|balance(?! comes?| first| is first))`
          + `(?: is| are| comes?| goes?| go)?(?: out)?(?: only)? ${how}(?!.* (?:needs?|takes?|tested|testing|plugin|setup|integration)(?!\\w))`,
        // "after payment"; not where a page of a shop is what comes after it
        "^(?!.*\\b(?:page|screen|checkout|button|form|flow|email)\\b).*\\b(?:after|before|until|till|once|without|unless|on|upon|for|receipt of) (?:(?:an?|the|any|your|my|complete) )*payment"
          + "(?= ?(?:$|[,:])| (?:is|has|lands|clears|arrives|of|for|in|from|by)(?!\\w))",
        // "a deposit books the week", "a rush fee applies"; not "the printer's deposit", "no rush fees"
        `(?<!'s |\\bno )\\b${deposit}(?! (?:on|in|from|for|to) your (?:shop|store|site|app))(?:${next}| (?:applies|apply)(?!\\w))`,
        // "no deposit, no start", "money first"
        "(?:^|[,:] )(?:no (?:money|payment|deposit), no |money(?: [\\w-]+){0,5} first(?= ?(?:$|[,:])))",
        // "a 25% fee", "a fee of 2%"
        `(?:${part}|${amount}) (?:[a-z-]+ ){0,2}(?:fee|surcharge|deposit)(?!\\w)`,
        `\\b(?:fee|advance) of (?:${part}|${amount})`,
        // "extra rounds are $80 each", "logos start at $600"
        `(?:^|[,:] |\\b(?:is|are|that's|it's|costs?|runs?|adds?|another|extra|flat|minimum|fee|rate|starts? at|from|plus|then) )(?:(?:an?|another|extra|flat|only|about) )*${amount}`,
        `(?<!\\b(?:of|under|over|above|below) )${amount} (?:each|apiece|per|extra|flat|minimum|(?:hour|dai|week|month)ly|an? \\w+)(?!\\w)`,
        // "costs 25% more, due in advance"
        `\\bcosts? .*, (?:due|paid|payable) ${when}`,
        // "bank transfer only", "card or PayPal", "cash is fine", "in escrow"
        `^(?:payment by |only )?${methods},? (?:only|please|preferred|${when})`,
        `^(?:payment by )?${method}(?: or| and|, or|,) ${methods}${end}`,
        `\\b${method}(?: payments?)?(?: on the day)? (?:is|are) (?:fine|ok|okay|best|preferred)(?!\\w)`,
        "\\b(?:in|into|via|through) escrow\\b",
        // "no refunds once work starts", "half your money back"
        "(?:^|[,:] )(?:no|full|partial) refunds?(?= ?(?:$|,)| (?:once|after|on|for|if|when|unless)(?!\\w))",
        "(?:^|[,:] )refunds? (?:(?:are |is )?(?:only|possible|available|given|not (?:possible|available|given))|stop|end|cover|apply|until|before)(?!\\w)",
        `(?:${money}|\\b(?:money|deposit|fee)) back(?!\\w)`,
        // "VAT is added", "prices include VAT"
        "\\b(?:vat|gst|sales tax)(?: is| are)? (?:added|extra|on top|charged|not included|excluded|comes)(?! by )",
        "\\b(?:prices?|rates?|quotes?|invoices?) (?:include|exclude|don't include|do not include|are (?:before|without|plus)) (?:vat|gst|tax)",
        // "three payments", "payment is split", "payment terms: 14 days"
        "\\b(?:two|three|four|\\d) (?:equal |monthly )?(?:payments|instal?lments)|\\bpayments?(?: is| are)? split",
        `\\bpayment (?:terms|schedule)(?::| (?:is|are) (?:\\d|${number} |net|half|on|due|upfront|monthly|weekly))`,
        // "added to your final invoice", "you'll get an invoice after", "overdue invoices pause the work"
        `(?:\\b(?:added|goes|go|put|comes?) (?:on|to|onto|on to)|\\byou(?:'ll| will)? (?:get|receive)) (?:an|my|one|the|your) (?:(?:final|next) )?(?:invoice|bill)${next}`,
        "(?:^|[,:] |\\b(?:two|if|when|and|on|to) )(?:late|overdue|unpaid) (?:payments|invoices|bills)",
      ]),
      // A share or an amount and when it is due. A share can be of something else: see material.
      portions: list([
        // "half upfront", "$200 in advance"
        `(?<!\\b(?:at|on|in|of|be|is|are) (?:(?:the|my|your) )?(?:(?:first|second|other|last|final) )?)${money} (?:upfront|in advance|down|to start)(?!\\w)|^in full, (?:and )?(?:upfront|in advance)`,
        // "50% before I start", "half on delivery"; not "tested 100% before launch"
        `(?:^|[,:…] ?|\\b(?:and|then|plus|or|with|for|needs?|requires?|takes?|costs?|pays?|just|only|another) )(?:(?:the|my|your) )?(?:(?:first|second|other|remaining|last|final) )?${money}`
          + `(?: comes?| goes?| is| are)? ${when}`,
      ]),
      // A share of what the client sends: "I need the photos, at least half upfront", "first half of the text now, half later"
      material: new RegExp(`\\b(?:need|send|give|want|get|have|show|share|expect)\\b[^,:]*[,:] (?:and )?(?:at least |around |about )?${share}`
        + "|^(?!.*\\b(?:upfront|in advance|down)\\b).*\\b(?:texts?|manuscript|chapters?|photos?|footage|feedback|book|pages|recordings)\\b", "u"),
    };
  }

  static PATTERNS = PaymentWords.patterns();

  /**
   * The member, up to the verb: "we", "I don't", "I'd rather".
   */
  static SUBJECT = /^(?:i|we)(?:'(?:m|re|ve|ll|d))?(?: (?:do|don't|not|never|won't|can|can't|cannot|will|would|may|must|am|are|have|only|always|usually|also|normally|just|generally|then|typically|still|rather|like to|prefer to|need to|expect to)(?!\w))*/;

  /**
   * Money that is not between the client and the member: the client's own customers, a printer, a host.
   */
  static ELSEWHERE = new RegExp(["\\byour (?:shop|store|site|app) (?:takes?|sells?|charges?|collects?|accepts?)\\b",
    "(?<!client|month|week|project|job|milestone|chapter)'s (?:own )?(?:deposit|invoice|fee|bill)s?\\b",
    "\\b(?:hosting|domains?)(?: fees?| renewals?| names?)? (?:is|are|costs?|gets?|runs?)\\b",
    "\\b(?:your|their) (?:own )?(?:customers?|buyers?|shoppers?|users?|visitors?|guests?|subscribers?|readers?|donors?|members?|accounts?|card)\\b",
    "\\b(?:shoppers|buyers|donors|subscribers|guests|users|visitors)\\b",
    "\\byourself\\b|\\b(?:your|their) own\\b|\\bto the (?:print|host|foundry|shop|platform)"].join("|"));

  /**
   * Whole tens in words, as people write them before "percent".
   */
  static TENS = {"ten": 10, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100, "a hundred": 100, "one hundred": 100};

  /**
   * Write a rule the one way the patterns read.
   *
   * :param rule: The rule as the member wrote it.
   * :return: It in lower case, with single spaces, "50%" for "fifty per cent" and "upfront" for "up front".
   */
  static plain(rule) {
    return rule.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
      .replace(/\b(?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|(?:(?:a|one) )?hundred)(?= ?(?:%|per ?cent\b))/g, (word) => PaymentWords.TENS[word])
      .replace(/ ?(?:%|\bper ?cent\b)/g, "%")
      .replace(/\bup[ -]front\b/g, "upfront")
      .replace(/\b(money|payment|deposit|invoice|bill|balance|fee|half|everything)'s(?= (?:in|due|late|paid|cleared|arrived|settled|landed|through|all)\b)/g, "$1 is")
      .replace(/\b(kick|sign)[ -]off\b/g, "$1off");
  }

  /**
   * Tell whether a rule says when, how or how much the client pays the member.
   *
   * :param rule: The rule as the member wrote it.
   * :return: True when one of its sentences plainly does.
   */
  static isPayment(rule) {
    return PaymentWords.plain(rule)
      // "Payment (by bank transfer) within 14 days" reads on through its brackets; other asides stand apart.
      .replace(/\(((?:by|via|in|with|through) [^()]*)\)/g, "$1")
      .replace(/ ?[()] ?/g, ", ")
      .split(/[.;!?]+(?= |$)| [–—-] |—/)
      .some((sentence) => PaymentWords.saysPayment(sentence.trim()));
  }

  /**
   * Tell the same of one sentence.
   *
   * :param sentence: A sentence of plain() text.
   * :return: True when it plainly does.
   */
  static saysPayment(sentence) {
    const {member, asks, takes, shapes, portions, material} = PaymentWords.PATTERNS;
    if (PaymentWords.ELSEWHERE.test(sentence)) {
      return false;
    }
    let asked = false;
    const rest = sentence.replace(member, (clause, at) => {
      const [subject] = clause.match(PaymentWords.SUBJECT);
      const does = clause.slice(subject.length);
      // "I don't charge for a first call" asks for nothing; "I don't charge until you approve" does.
      const refuses = /(?:not|never|n't)(?!\w)/.test(subject)
        && !/^ (?:before|until|till|unless|without|after|once)(?!\w)/.test(sentence.slice(at + clause.length));
      asked = asked || takes.some((shape) => shape.test(does)) || (!refuses && asks.some((shape) => shape.test(does)));
      // The subject stays, for "50% before I start".
      return `${clause.match(/^\w+/)[0]} …`;
    });
    return asked || shapes.some((shape) => shape.test(rest))
      || (portions.some((shape) => shape.test(rest)) && !material.test(sentence));
  }
}
