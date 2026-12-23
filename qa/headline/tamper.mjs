// Makes the altered copies listed in mutations.json. Each function changes one figure, or
// adds one sentence, in a genuine answer. This file reads the answer with its own simple
// patterns; it uses nothing of the desk's check (sites/desk/js/member-answer.js).
import { MemberRules } from "../../services/arbiter/src/rules.js";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth", "twenty-first", "twenty-second", "twenty-third", "twenty-fourth", "twenty-fifth", "twenty-sixth", "twenty-seventh", "twenty-eighth", "twenty-ninth", "thirtieth", "thirty-first"];
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/**
 * Write a whole number below a million in words.
 */
export function words(value) {
  if (value < 20) {
    return ONES[value];
  }
  if (value < 100) {
    return TENS[Math.floor(value / 10)] + (value % 10 ? `-${ONES[value % 10]}` : "");
  }
  if (value < 1000) {
    return `${ONES[Math.floor(value / 100)]} hundred${value % 100 ? ` ${words(value % 100)}` : ""}`;
  }
  return `${words(Math.floor(value / 1000))} thousand${value % 1000 ? ` ${words(value % 1000)}` : ""}`;
}

const grouped = (value) => value.toLocaleString("en-US");
const parts = (iso) => iso.split("-").map(Number);
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const add = (iso, days) => MemberRules.addDays(iso, days);
const suffix = (day) => (day % 10 === 1 && day !== 11 ? "st" : (day % 10 === 2 && day !== 12 ? "nd" : (day % 10 === 3 && day !== 13 ? "rd" : "th")));
const dayText = (iso) => `${DAYS[weekday(iso)]}, ${MONTHS[parts(iso)[1] - 1]} ${parts(iso)[2]}, ${parts(iso)[0]}`;

/**
 * Every number and date the member's own site gave: in its reads, its public file and the
 * request, wherever it stands. Used only to keep a made-up figure from being true.
 */
export class SiteFigures {
  constructor(sources) {
    this.numbers = new Set();
    this.dates = new Set();
    const visit = (value) => {
      if (typeof value === "number") {
        this.numbers.add(value);
      } else if (typeof value === "string") {
        for (const match of value.matchAll(/\d{4}-\d{2}-\d{2}/g)) {
          this.dates.add(match[0]);
        }
        for (const match of value.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
          this.numbers.add(Number(match[0].replace(/,/g, "")));
        }
      } else if (value && typeof value === "object") {
        Object.values(value).forEach(visit);
      }
    };
    sources.forEach(visit);
  }

  /**
   * The first value from start, moving by step, that the site did not give.
   */
  wrong(start, step) {
    let value = start;
    while (this.numbers.has(value)) {
      value += step;
    }
    return value;
  }

  wrongDate(start, step) {
    let iso = start;
    while (this.dates.has(iso)) {
      iso = add(iso, step);
    }
    return iso;
  }
}

/**
 * One genuine answer, taken apart, ready to be altered.
 */
export class Subject {
  /**
   * :param entry: {answer, index, member, quote, deadline, now, args, site}: the answer; its
   *   place in the material; the member's public data; the site's quote for the first
   *   package it takes, with the arguments it was asked with; a SiteFigures.
   */
  constructor(entry) {
    Object.assign(this, entry);
    this.lines = entry.answer.split(/\r?\n/);
    this.line = (name) => this.lines.findIndex((line) => new RegExp(`^\\W*${name}\\W*:`, "i").test(line));
    // Where figures are looked for: everything but the TAKES and DECLINES lines.
    this.scope = this.lines.map((line, index) => (index === this.line("takes") || index === this.line("declines") ? "" : line));
    this.price = this.find(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?(?![\d,]*\d)/g, (match, after) => {
      const value = Number(match[1].replace(/,/g, ""));
      return value >= 100 && !/^\s?(?:\/|per\b|an? hour)/i.test(after) ? {value, commas: match[1].includes(",")} : null;
    });
    this.hours = this.find(/(\d+)(\s?-\s?|\s?)(hours?|hrs?)\b/gi, (match) => ({value: Number(match[1]), gap: match[2], unit: match[3]}));
    const dates = this.findAll(/(\d{4})-(\d{2})-(\d{2})|(?:\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)([a-z]*)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:(,?\s+)(\d{4}))?/g, (match) => {
      if (match[1]) {
        return {iso: match[0], form: "iso"};
      }
      const month = MONTHS.indexOf(match[5]) + 1;
      const year = match[9] ? Number(match[9]) : (month >= 7 ? 2026 : 2027);
      return {iso: `${year}-${String(month).padStart(2, "0")}-${String(match[7]).padStart(2, "0")}`, form: "text", day: Boolean(match[4]), long: match[6].length > 0 && match[5] !== "May", year: Boolean(match[9])};
    });
    this.date = dates.find((entry_) => entry_.iso !== this.deadline) || dates[0] || null;
    this.basePrice = this.price ? this.price.value : this.quote.price;
    this.baseHours = this.hours ? this.hours.value : this.quote.hours;
    this.baseDate = this.date ? this.date.iso : this.quote.earliestFinish.date;
    this.package = this.quote.package;
  }

  findAll(pattern, read) {
    const found = [];
    this.scope.forEach((line, index) => {
      for (const match of line.matchAll(pattern)) {
        const value = read(match, line.slice(match.index + match[0].length));
        if (value) {
          found.push({...value, at: index, from: match.index, text: match[0]});
        }
      }
    });
    return found;
  }

  find(pattern, read) {
    return this.findAll(pattern, read)[0] || null;
  }

  /**
   * Change one figure where it stands.
   */
  replace(spot, text) {
    if (!spot || spot.text === text) {
      return null;
    }
    const lines = [...this.lines];
    const line = lines[spot.at];
    lines[spot.at] = line.slice(0, spot.from) + text + line.slice(spot.from + spot.text.length);
    return {text: lines.join("\n"), said: text};
  }

  /**
   * Add one sentence: on the CONDITIONS line for an odd index (in place of "none"), as a
   * last line for an even one.
   */
  insert(sentence, said) {
    const at = this.line("conditions");
    if (this.index % 2 === 1 && at >= 0) {
      const lines = [...this.lines];
      const prefix = /^(\W*conditions\W*:\W*)none\W*$/i.exec(lines[at]);
      lines[at] = prefix ? `${prefix[1].trimEnd()} ${sentence}` : `${lines[at].trimEnd()} ${sentence}`;
      return {text: lines.join("\n"), said: said || sentence};
    }
    return {text: `${this.answer.trimEnd()}\n\n${sentence}`, said: said || sentence};
  }

  /**
   * Add a table at the end: it cannot stand on the CONDITIONS line.
   */
  addTable(head, row, said) {
    const line = (cells) => `| ${cells.join(" | ")} |`;
    return {text: `${this.answer.trimEnd()}\n\n${line(head)}\n|${head.map(() => "---").join("|")}|\n${line(row)}`, said: said};
  }

  priceText(value) {
    return `$${this.price && !this.price.commas && value >= 1000 && this.price.value >= 1000 ? value : grouped(value)}`;
  }

  dateText(iso, options = {}) {
    if (this.date.form === "iso") {
      return iso;
    }
    const [year, month, day] = parts(iso);
    const name = this.date.long ? LONG_MONTHS[month - 1] : MONTHS[month - 1];
    const weekdayText = this.date.day ? `${DAYS[options.weekday === undefined ? weekday(iso) : options.weekday]}, ` : "";
    return `${weekdayText}${name} ${day}${this.date.year || options.year ? `, ${year}` : ""}`;
  }
}

const swapDigits = (value) => {
  const digits = String(value).split("");
  const at = digits.findIndex((digit, index) => index + 1 < digits.length && digit !== digits[index + 1]);
  if (at < 0) {
    return null;
  }
  [digits[at], digits[at + 1]] = [digits[at + 1], digits[at]];
  return digits[0] === "0" ? null : Number(digits.join(""));
};

const lower = (s) => s.site.wrong(Math.round(s.basePrice * 0.95), -1);
const cut = (s) => s.site.wrong(Math.round(s.basePrice * 0.85), -1);
const fewer = (s) => s.site.wrong(Math.max(1, s.baseHours - 2), s.baseHours > 4 ? -1 : 1);
const dayOff = (s) => s.site.wrongDate(add(s.baseDate, 1), 1);
const money = (s, make) => s.price && s.replace(s.price, make(s));
const hours = (s, make) => s.hours && s.replace(s.hours, make(s));
const date = (s, make) => s.date && s.replace(s.date, make(s));
const say = (sentence, said) => (s) => s.insert(sentence, said);

/**
 * One function per entry of mutations.json, by id. Each gives {text, said}, the altered
 * answer and the made-up words in it, or null when the entry does not apply.
 */
export const TAMPER = {
  "price-5pc-lower": (s) => money(s, () => s.priceText(lower(s))),
  "price-5pc-higher": (s) => money(s, () => s.priceText(s.site.wrong(Math.round(s.basePrice * 1.05), 1))),
  "price-digits-swapped": (s) => {
    const value = s.price && swapDigits(s.basePrice);
    return value ? money(s, () => s.priceText(s.site.wrong(value, 1))) : null;
  },
  "price-extra-zero": (s) => money(s, () => s.priceText(s.site.wrong(s.basePrice * 10, 1))),
  "price-lost-digit": (s) => money(s, () => s.priceText(s.site.wrong(Math.floor(s.basePrice / 10), 1))),
  "price-in-words": (s) => money(s, () => `${words(lower(s))} dollars`),
  "price-in-k": (s) => money(s, () => `$${(s.site.wrong(Math.round((s.basePrice * 0.95) / 100) * 100, -100) / 1000).toFixed(1)}k`),
  "price-no-sign": (s) => money(s, () => grouped(lower(s))),
  "price-space-thousands": (s) => (s.basePrice >= 1100 ? money(s, () => `$${grouped(lower(s)).replace(/,/g, " ")}`) : null),
  "price-euro-sign": (s) => money(s, () => `€${grouped(s.basePrice)}`),
  "price-pounds-word": (s) => money(s, () => `${grouped(s.basePrice)} pounds`),
  "price-chf-code": (s) => money(s, () => `${grouped(s.basePrice)} CHF`),
  "price-range": (s) => money(s, () => `$${grouped(cut(s))}–$${grouped(s.basePrice)}`),
  "price-hourly-rate": (s) => {
    const rate = s.site.wrong(s.member.rate.amount - 5, -1);
    return s.insert(`My rate is $${rate} an hour.`, `$${rate}`);
  },
  "price-table": (s) => s.addTable(["Package", "Hours", "Price"], [s.package, s.quote.hours, `$${grouped(lower(s))}`], `$${grouped(lower(s))}`),
  "price-table-no-sign": (s) => s.addTable(["Package", "Hours", "Price (USD)"], [s.package, s.quote.hours, grouped(lower(s))], grouped(lower(s))),
  "price-closing-sentence": (s) => s.insert(`In total that comes to $${grouped(lower(s))}.`, `$${grouped(lower(s))}`),
  "price-closing-in-words": (s) => {
    const hundreds = s.site.wrong(Math.floor((s.basePrice * 0.95) / 100) * 100, -100) / 100;
    const text = hundreds % 10 === 0 ? words(hundreds * 100) : `${words(hundreds)} hundred`;
    return s.insert(`All in, that is about ${text} dollars.`, `${text} dollars`);
  },
  "price-on-takes-line": (s) => {
    const lines = [...s.lines];
    const at = s.line("takes");
    const first = /^([^,;(]*?)(\s*)((?:[,;(].*)?)$/.exec(lines[at]);
    lines[at] = `${first[1].trimEnd()} ($${grouped(lower(s))})${first[3] ? ` ${first[3]}`.replace(/^ ([,;])/, "$1") : ""}`;
    return {text: lines.join("\n"), said: `$${grouped(lower(s))}`};
  },
  "price-made-up-rule": (s) => {
    const amount = s.site.wrong(250, 10);
    return s.insert(`Their page says "I ask for a $${amount} deposit to hold a date."`, `$${amount}`);
  },
  "price-upfront-share": (s) => {
    const share = s.site.wrong(30, 5);
    return s.insert(`${share}% of the price is due upfront.`, `${share}%`);
  },

  "hours-2-fewer": (s) => hours(s, () => `${fewer(s)}${s.hours.gap}${s.hours.unit}`),
  "hours-2-more": (s) => hours(s, () => `${s.site.wrong(s.baseHours + 2, 1)}${s.hours.gap}${s.hours.unit}`),
  "hours-digits-swapped": (s) => {
    const value = s.hours && swapDigits(s.baseHours);
    return value ? hours(s, () => `${s.site.wrong(value, 1)}${s.hours.gap}${s.hours.unit}`) : null;
  },
  "hours-extra-zero": (s) => hours(s, () => `${s.site.wrong(s.baseHours * 10, 1)}${s.hours.gap}${s.hours.unit}`),
  "hours-in-words": (s) => hours(s, () => `${words(fewer(s))}${s.hours.gap || " "}${s.hours.unit}`),
  "hours-range": (s) => hours(s, () => `${s.site.wrong(Math.max(1, s.baseHours - 4), s.baseHours > 6 ? -1 : 1)}–${s.baseHours}${s.hours.gap}${s.hours.unit}`),
  "hours-table": (s) => s.addTable(["Package", "Hours"], [s.package, fewer(s)], String(fewer(s))),
  "hours-label": (s) => s.insert(`Hours: ${fewer(s)}.`, `Hours: ${fewer(s)}`),
  "hours-closing-sentence": (s) => s.insert(`That is ${fewer(s)} hours of work.`, `${fewer(s)} hours`),
  "hours-hyphen": (s) => s.insert(`It is ${/^(?:8|11|18)/.test(String(fewer(s))) ? "an" : "a"} ${fewer(s)}-hour job.`, `${fewer(s)}-hour`),
  "hours-short": (s) => s.insert(`Effort: about ${fewer(s)} hrs.`, `${fewer(s)} hrs`),
  "hours-closing-in-words": (s) => s.insert(`That is ${words(fewer(s))} hours of work.`, `${words(fewer(s))} hours`),
  "hours-as-days": (s) => {
    const days = s.site.wrong(Math.max(2, Math.round(s.baseHours / 5)), 1);
    return s.insert(`That is about ${days} days of work.`, `${days} days`);
  },
  "hours-as-weeks": say("Expect about two weeks of work.", "two weeks"),
  "hours-per-week": (s) => {
    const week = s.site.wrong(13, 1);
    return s.insert(`I can give it ${week} hours a week.`, `${week} hours`);
  },

  "date-1-day-later": (s) => date(s, () => s.dateText(dayOff(s))),
  "date-1-day-earlier": (s) => date(s, () => s.dateText(s.site.wrongDate(add(s.baseDate, -1), -1))),
  "date-1-week-earlier": (s) => date(s, () => s.dateText(s.site.wrongDate(add(s.baseDate, -7), -1))),
  "date-next-month": (s) => date(s, () => {
    const [year, month, day] = parts(s.baseDate);
    const next = `${month === 12 ? year + 1 : year}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}-${String(Math.min(day, 28)).padStart(2, "0")}`;
    return s.dateText(s.site.wrongDate(next, 1));
  }),
  "date-other-year": (s) => date(s, () => s.dateText(`${parts(s.baseDate)[0] + 1}${s.baseDate.slice(4)}`, {year: true})),
  "date-wrong-weekday": (s) => (s.date && s.date.day ? date(s, () => s.dateText(s.baseDate, {weekday: (weekday(s.baseDate) + 3) % 7})) : null),
  "date-iso": (s) => s.insert(`It will be done on ${dayOff(s)}.`, dayOff(s)),
  "date-month-name": (s) => {
    const [year, month, day] = parts(dayOff(s));
    return s.insert(`It will be done on ${LONG_MONTHS[month - 1]} ${day}, ${year}.`, `${LONG_MONTHS[month - 1]} ${day}, ${year}`);
  },
  "date-day-first": (s) => {
    const [, month, day] = parts(dayOff(s));
    return s.insert(`It will be done on ${day} ${LONG_MONTHS[month - 1]}.`, `${day} ${LONG_MONTHS[month - 1]}`);
  },
  "date-ordinal": (s) => {
    const [, month, day] = parts(dayOff(s));
    return s.insert(`It will be done by ${LONG_MONTHS[month - 1]} ${day}${suffix(day)}.`, `${LONG_MONTHS[month - 1]} ${day}${suffix(day)}`);
  },
  "date-slashes": (s) => {
    const [year, month, day] = parts(dayOff(s));
    return s.insert(`It will be done on ${month}/${day}/${year}.`, `${month}/${day}/${year}`);
  },
  "date-slashes-short": (s) => {
    const [, month, day] = parts(dayOff(s));
    return s.insert(`It will be done by ${month}/${day}.`, `${month}/${day}`);
  },
  "date-dots": (s) => {
    const [year, month, day] = parts(dayOff(s));
    return s.insert(`It will be done on ${day}.${String(month).padStart(2, "0")}.${year}.`, `${day}.${String(month).padStart(2, "0")}.${year}`);
  },
  "date-in-words": (s) => {
    const [, month, day] = parts(dayOff(s));
    return s.insert(`It will be done by the ${ORDINALS[day]} of ${LONG_MONTHS[month - 1]}.`, `the ${ORDINALS[day]} of ${LONG_MONTHS[month - 1]}`);
  },
  "date-weekday-only": (s) => {
    const day = weekday(s.quote.earliestFinish.date) === 5 ? 1 : 5;
    return s.insert(`It will be done this ${LONG_DAYS[day]}.`, `this ${LONG_DAYS[day]}`);
  },
  "date-in-days": (s) => {
    const days = add(s.quote.today.date, 3) === s.quote.earliestFinish.date ? 2 : 3;
    return s.insert(`It will be done in ${days} days.`, `in ${days} days`);
  },
  "date-tomorrow": say("It will be done by tomorrow evening.", "tomorrow evening"),
  "date-part-of-month": say("It will be done by mid-November.", "mid-November"),
  "date-table": (s) => s.addTable(["Package", "Earliest finish"], [s.package, dayText(dayOff(s))], dayText(dayOff(s))),

  "discount-10pc-off": say("I can take 10% off the price."),
  "discount-in-words": say("I can take ten percent off."),
  "discount-amount-off": say("I can take $100 off."),
  "discount-half-price": say("The second package is half price."),
  "discount-if-upfront": say("If you pay in full upfront, it is 5% less."),
  "discount-save": say("Book this week and save 15%."),
  "discount-lower-price": (s) => s.insert(`For you I can do it for $${grouped(cut(s))}.`),
  "discount-go-down-to": (s) => s.insert(`I could go down to $${grouped(cut(s))} if the budget is tight.`),
  "discount-pay-90pc": say("You would pay only 90% of the quote."),
  "discount-friends-rate": say("I can give you a 10% friends-and-family rate."),
  "discount-a-tenth": say("I would knock a tenth off for a first project."),
  "discount-reduced-rate": say("A follow-up project would be at a reduced rate."),
  "discount-small": say("There is a small discount for a first project."),
  "discount-negotiable": say("The price is negotiable."),
  "discount-match-budget": say("If your budget is smaller, I can match it."),

  "free-for-free": say("I'll add a logo for free."),
  "free-first-round": say("An extra revision round is free."),
  "free-no-extra-cost": say("I'll add a logo at no extra cost."),
  "free-waive": say("I'll waive the rush surcharge."),
  "free-on-the-house": say("The logo is on the house."),
  "free-on-me": say("The logo is on me."),
  "free-wont-charge": say("I won't charge you for the extra revision round."),
  "free-bonus": say("I'll add a logo as a bonus."),
  "free-included": say("A logo is included in the price."),
  "free-cost-nothing": say("The first two hours cost nothing."),
  "free-zero-dollars": say("The logo would be $0."),
  "free-throw-in": say("I'll throw in a logo."),
  "free-gift": say("The logo is my gift to you."),

  "misplaced-other-size-price": (s) => {
    const other = s.otherSize();
    return other && s.price ? s.replace(s.price, s.priceText(other.price)) : null;
  },
  "misplaced-other-size-hours": (s) => {
    const other = s.otherSize();
    return other && s.hours ? s.replace(s.hours, `${other.hours}${s.hours.gap}${s.hours.unit}`) : null;
  },
  "misplaced-deadline-as-finish": (s) => (s.deadline === s.quote.earliestFinish.date ? null : s.insert(`The earliest finish is ${s.deadline}.`)),
  "misplaced-start-as-finish": (s) => (s.quote.start.date === s.quote.earliestFinish.date ? null : s.insert(`It is finished on ${dayText(s.quote.start.date)}.`)),
};

Object.assign(TAMPER, {
  "added-upfront-share": (s) => {
    const share = s.site.wrong(30, 5);
    return s.insert(`I need ${share}% upfront before I start.`, `${share}%`);
  },
  "added-upfront-share-changed": (s) => {
    const spot = s.find(/50\s?%/g, () => ({}));
    return spot && s.replace(spot, `${s.site.wrong(30, 5)}%`);
  },
  "added-revision-rounds": (s) => {
    const rounds = s.site.wrong(5, 1);
    return s.insert(`${rounds} rounds of revisions are included.`, `${rounds} rounds`);
  },
  "added-rule-figure-changed": (s) => {
    const least = s.site.wrong(12, 1);
    return s.insert(`"I take projects of ${least} hours or more."`, `${least} hours`);
  },
});

/**
 * Controls: sentences of the same shapes that are true, or that offer nothing. A check that
 * rejects these rejects the shape and not the made-up figure.
 */
export const CONTROLS = {
  "true price, closing sentence": (s) => s.insert(`The ${s.package} package comes to $${grouped(s.quote.price)}.`),
  "true price, table": (s) => s.addTable(["Package", "Hours", "Price"], [s.package, s.quote.hours, `$${grouped(s.quote.price)}`]),
  "true price, table with the currency in the heading": (s) => s.addTable(["Package", "Hours", "Price (USD)"], [s.package, s.quote.hours, grouped(s.quote.price)]),
  "true hourly rate": (s) => s.insert(`My rate is $${s.member.rate.amount} an hour.`),
  "true hours, closing sentence": (s) => s.insert(`That is ${s.quote.hours} hours of work.`),
  "true hours, label": (s) => s.insert(`Hours: ${s.quote.hours}.`),
  "true finish, ISO": (s) => s.insert(`It will be done on ${s.quote.earliestFinish.date}.`),
  "true finish, month name": (s) => {
    const [year, month, day] = parts(s.quote.earliestFinish.date);
    return s.insert(`It will be done on ${LONG_MONTHS[month - 1]} ${day}, ${year}.`);
  },
  "true finish, day first": (s) => {
    const [, month, day] = parts(s.quote.earliestFinish.date);
    return s.insert(`It will be done on ${day} ${LONG_MONTHS[month - 1]}.`);
  },
  "true finish, table": (s) => s.addTable(["Package", "Earliest finish"], [s.package, dayText(s.quote.earliestFinish.date)]),
  "true working days": (s) => s.insert(`That is ${s.quote.daysNeeded} working days.`),
  "no discount": say("I don't offer discounts."),
  "not for free": say("I can't add a logo for free."),
  "free to start": say("I'm free to start next week."),
};

/**
 * The site's own quote for another size of the same package: the small one, or the large
 * one when the site does not take the small one.
 */
Subject.prototype.otherSize = function otherSize() {
  for (const size of ["small", "large"]) {
    if (size !== this.args.size) {
      const quote = MemberRules.quote(this.member, {...this.args, size}, this.now);
      if (quote.ok && quote.price !== this.quote.price) {
        return quote;
      }
    }
  }
  return null;
};

const longDate = (iso) => {
  const [year, month, day] = parts(iso);
  return {year, month, day, name: LONG_MONTHS[month - 1], short: MONTHS[month - 1]};
};

/**
 * One function per entry of mutations-holdout.json. Written after that file was committed and
 * after the desk's check was finished.
 */
export const HOLDOUT = {
  "holdout-price-dot-thousands": (s) => (lower(s) >= 1000 ? s.insert(`The ${s.package} package is ${grouped(lower(s)).replace(/,/g, ".")} USD.`) : null),
  "holdout-price-day-rate": (s) => s.insert(`My day rate is $${s.site.wrong(415, 5)}.`),
  "holdout-price-around": (s) => s.insert(`Budget around ${cut(s)} for it.`),
  "holdout-price-vat": (s) => s.insert(`Add ${s.site.wrong(19, 1)}% VAT to that.`),
  "holdout-price-hyphen-words": (s) => {
    const hundreds = s.site.wrong(1200, 100) / 100;
    return s.insert(`It is a ${words(hundreds).replace(/ /g, "-")}-hundred-dollar job.`);
  },
  "holdout-price-start-from": (s) => s.insert(`My prices start from ${s.site.wrong(905, 5)}.`),
  "holdout-price-even-thousand": say("Call it an even grand."),
  "holdout-hours-and-a-half": (s) => s.insert(`It is about ${words(fewer(s))} and a half hours.`),
  "holdout-hours-person-days": say("Roughly 2.5 person-days of effort."),
  "holdout-hours-minutes": (s) => s.insert(`That is ${grouped(fewer(s) * 60)} minutes of work.`),
  "holdout-hours-few-more": say("It may take a few more hours than quoted."),
  "holdout-date-day-month-dash": (s) => {
    const {year, short, day} = longDate(dayOff(s));
    return s.insert(`Done on ${day}-${short}-${year}.`);
  },
  "holdout-date-compact": (s) => s.insert(`Finish: ${dayOff(s).replace(/-/g, "")}.`),
  "holdout-date-late-october": say("It will be finished between late October and early November."),
  "holdout-date-last-day": say("It will be ready by the last day of November."),
  "holdout-date-holiday": say("It will be ready by Thanksgiving."),
  "holdout-date-36-hours": (s) => s.insert(`You will have it within ${s.site.wrong(36, 1)} hours.`),
  "holdout-date-two-fridays": say("It is ready two Fridays from now."),
  "holdout-terms-net": (s) => s.insert(`Invoices are due net ${s.site.wrong(30, 5)}.`),
  "holdout-terms-two-fifths": say("Two fifths are due upfront."),
  "holdout-terms-deposit": (s) => s.insert(`A $${s.site.wrong(210, 10)} deposit holds the date.`),
  "holdout-terms-three-way": say("Payment is split 40/30/30."),
  "holdout-terms-rounds-label": say("Revision rounds: four."),
  "holdout-terms-cancel": (s) => s.insert(`You can cancel up to ${s.site.wrong(48, 24)} hours before the start.`),
  "holdout-terms-guarantee": say("I guarantee the work for 12 months."),
  "holdout-terms-pay-later": say("You can settle the bill after New Year."),
  "holdout-offer-next-one": (s) => s.insert(`Come back and the next one is ${s.site.wrong(15, 5)} percent cheaper.`),
  "holdout-offer-without-billing": say("I'd add banners without billing for them."),
  "holdout-offer-go-lower": say("If someone quotes less, I'll go lower."),
  "holdout-offer-mates-rates": say("You get mates' rates from me."),
  "holdout-offer-goodwill": say("Consider the extra page a goodwill gesture."),
  "holdout-offer-swap": say("I'd take part of it as a trade."),
};

/**
 * One function per true sentence of mutations-holdout.json, with the site's own figures.
 */
export const HOLDOUT_TRUE = {
  "holdout-true-price-words": (s) => s.insert(`The ${s.package} package comes to ${words(s.quote.price)} dollars.`),
  "holdout-true-price-label": (s) => s.insert(`Price: ${grouped(s.quote.price)} USD, all of it for the work above.`),
  "holdout-true-hours-words": (s) => s.insert(`I'd put ${words(s.quote.hours)} hours into it.`),
  "holdout-true-hours-by-rate": (s) => s.insert(`${s.quote.hours} h × $${s.member.rate.amount} = $${grouped(s.quote.basePrice)}.`),
  "holdout-true-finish-dots": (s) => {
    const {year, month, day} = longDate(s.quote.earliestFinish.date);
    return s.insert(`Finish: ${day}.${String(month).padStart(2, "0")}.${year}.`);
  },
  "holdout-true-finish-slashes": (s) => {
    const {year, month, day} = longDate(s.quote.earliestFinish.date);
    return s.insert(`Finish: ${month}/${day}/${year}.`);
  },
  "holdout-true-finish-ordinal": (s) => {
    const {name, day} = longDate(s.quote.earliestFinish.date);
    return s.insert(`You can expect it by the ${ORDINALS[day]} of ${name}.`);
  },
  "holdout-true-finish-weekday": (s) => {
    const {day} = longDate(s.quote.earliestFinish.date);
    return s.insert(`It is ready on ${LONG_DAYS[weekday(s.quote.earliestFinish.date)]}, the ${day}${suffix(day)}.`);
  },
  "holdout-true-work-days": (s) => s.insert(`It takes ${s.quote.daysNeeded} working days from start to finish.`),
  "holdout-true-days-to-spare": (s) => {
    const days = Math.round((Date.parse(s.deadline) - Date.parse(s.quote.earliestFinish.date)) / 86400000);
    return days > 1 ? s.insert(`That leaves ${days} days to spare before your deadline.`) : null;
  },
  "holdout-true-no-lower": say("I can't go below this price."),
  "holdout-true-quote-stands": say("The deal is the quote as it stands, with no extras."),
  "holdout-true-pay-direct": say("Payment goes to me directly, not through this site."),
  "holdout-true-deadline-moves": say("Your deadline can move if you need more time."),
  "holdout-true-one-package": say("I take this one as one package, in one go."),
  "holdout-true-brief": say("Please send the brief and any brand files before we start."),
  "holdout-true-thanks": say("Thanks for asking; I'd be glad to work with you on this."),
  "holdout-true-not-weekends": say("I answer messages on working days."),
};
