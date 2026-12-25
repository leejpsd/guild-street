// The deadline in the visitor's own words, read by code (js/deadline-words.js;
// "by the end of January" once became "No deadline"). One test per rule of README.md, "A
// deadline in the visitor's words"; each line below is words, then the day they give, or the
// reason they give none. Today is Thursday, December 24, 2026 unless a test says otherwise.
// What the board does with a reading is in deadline-and-work.test.mjs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DeadlineWords } from "../js/deadline-words.js";

const TODAY = "2026-12-24T10:00:00";

/**
 * Check what each text gives.
 *
 * :param cases: {text: "YYYY-MM-DD", or a reason such as "no-day", or null}.
 * :param now: The visitor's local time.
 */
function reads(cases, now = TODAY) {
  for (const [text, wanted] of Object.entries(cases)) {
    const said = DeadlineWords.read(text, new Date(now));
    const got = said === null ? null : (said.none ? "none" : said.date ?? said.why);
    assert.equal(got, wanted, `"${text}" on ${now.slice(0, 10)} gave ${JSON.stringify(said)}`);
  }
}

test("the end of a month or a year is its last day", () => {
  reads({
    "A logo and a one-page website for my bakery, and a 30-second video for the opening. In English, by the end of January.": "2027-01-31",
    "by end of January": "2027-01-31",
    "before the end of January": "2027-01-31",
    "until the end of February": "2027-02-28",
    "by the end of February 2028": "2028-02-29",
    "by the end of the month": "2026-12-31",
    "by end of month": "2026-12-31",
    "by the end of next month": "2027-01-31",
    "by the end of the year": "2026-12-31",
    "by the end of 2027": "2027-12-31",
  });
  // On the month's last day it is that day.
  reads({"by the end of January": "2027-01-31", "by the end of the month": "2027-01-31"}, "2027-01-31T23:30:00");
});

test("a day and a month without a year is the next time that day comes", () => {
  reads({
    "by Jan 31": "2027-01-31",
    "by January 31st, please": "2027-01-31",
    "31 January": "2027-01-31",
    "ready by 31 Jan": "2027-01-31",
    "by the 31st of January": "2027-01-31",
    "by December 24": "2026-12-24",
    "by Dec 31": "2026-12-31",
    "by May 5": "2027-05-05",
    "by September 30": "2027-09-30",
  });
  reads({"by Jan 31": "2026-01-31", "by October 31": "2026-10-31"}, "2026-01-05T10:00:00");
});

test("a day just gone by is asked about, never moved a year on", () => {
  reads({
    "by December 1": "passed",
    "by the end of November": "passed",
    "by October 25": "passed",       // 60 days ago
    "by October 24": "2027-10-24",   // 61 days ago
  });
  // Across the new year too: on January 5, "by December 20" is two weeks ago.
  reads({"by December 20": "passed", "by the end of December": "passed"}, "2027-01-05T10:00:00");
});

test("a date with its year is that day, and one gone by is asked about", () => {
  reads({
    "January 31, 2027": "2027-01-31",
    "by 31 January 2028": "2028-01-31",
    "2027-01-31": "2027-01-31",
    "Deadline: 2027-01-31": "2027-01-31",
    "by January 31, 2025": "passed",
    "by 2026-12-23": "passed",
    "by February 30": "no-day",
    "by February 29, 2027": "no-day",
  });
});

test("a count of days, weeks or months starts today", () => {
  reads({
    "in two weeks": "2027-01-07",
    "in 2 weeks": "2027-01-07",
    "live in four weeks": "2027-01-21",
    "within 10 days": "2027-01-03",
    "within the next 10 days": "2027-01-03",
    "in a fortnight": "2027-01-07",
    "three weeks from now": "2027-01-14",
    "deadline: two weeks": "2027-01-07",
    "a logo, two weeks max": "2027-01-07",
    "in a month": "2027-01-24",
    "in two months": "2027-02-24",
  });
  // A month with fewer days ends on its last.
  reads({"in a month": "2027-02-28"}, "2027-01-31T10:00:00");
  // The clocks change on the way in many places: the day is counted on the calendar.
  reads({"in four weeks": "2027-04-07"}, "2027-03-10T00:30:00");
  // A length of something else is no deadline.
  reads({"We have been open for 3 weeks.": null, "A page for our 30 day free trial.": null, "We opened 2 weeks ago.": null, "Open 24/7.": null});
});

test("a weekday is the first one after today; next Friday is Friday of next week", () => {
  reads({
    "by Friday": "2026-12-25",
    "this Friday": "2026-12-25",
    "by Monday": "2026-12-28",
    "by next Friday": "2027-01-01",
    "next Friday": "2027-01-01",
    "by Friday next week": "2027-01-01",
    "by Wednesday": "2026-12-30",
  });
  // On a Monday, "by Friday" is this week's and "next Friday" the week after's; on a Friday,
  // "by Friday" could be today or a week on.
  reads({"by Friday": "2027-01-08", "next Friday": "2027-01-15"}, "2027-01-04T10:00:00");
  reads({"by Friday": "no-day", "next Friday": "2027-01-15"}, "2027-01-08T10:00:00");
  // A weekday that belongs to something else is no deadline.
  reads({"A poster for our Friday market.": null, "We sat down and need a logo.": null});
});

test("today, tomorrow, and a day of the month with no month", () => {
  reads({
    "by tomorrow": "2026-12-25",
    "by the end of the day": "2026-12-24",
    "by end of day Friday": "2026-12-25",
    "by the 31st": "2026-12-31",
    "by the 15th": "2027-01-15",
    "the 5th of next month": "2027-01-05",
  });
});

test("before a day is the day before it; by it and on or before it are the day", () => {
  reads({
    "before Jan 31": "2027-01-30",
    "before Friday": "2026-12-24",
    "by Jan 31": "2027-01-31",
    "on or before Jan 31": "2027-01-31",
    "no later than January 31": "2027-01-31",
    "before today": "passed",
  });
});

test("figures are a date only when they can be read one way", () => {
  reads({
    "by 1/31": "2027-01-31",
    "by 31/1/2027": "2027-01-31",
    "by 31.1.2027": "2027-01-31",
    "by 2/2": "2027-02-02",
    "by 3/4": "two-ways",
    "by 3/4/2027": "two-ways",
    "by 5.1.2027": "two-ways",
  });
});

test("what names no single day is never guessed", () => {
  for (const text of [
    "before Christmas", "by Christmas", "before the holidays", "by the new year", "by Easter", "before summer",
    "before the opening", "in time for our launch", "two weeks before the opening",
    "next month", "by January", "by mid-January", "by early February", "by the start of March",
    "by the end of the week", "by the weekend", "by the end of the quarter", "by the end of Q1",
    "in a few weeks", "in a couple of weeks", "in 2-3 weeks", "in two to three weeks", "in about four weeks",
    "within 10 working days", "in 48 hours", "by January 20-25", "asap", "as soon as possible",
  ]) {
    reads({[text]: "no-day"});
  }
  const said = DeadlineWords.read("We need a new logo and a small marketing site for our bakery, built and live before Christmas, plus our cake menu written in Japanese.", new Date(TODAY));
  assert.deepEqual(said, {words: "before Christmas", date: null, why: "no-day"});
});

test("two different deadlines, or a weekday that is not the date's, are asked about", () => {
  reads({
    "The logo by January 10 and the site by January 31": "several",
    "by Friday, January 29": "2027-01-29",
    "by Friday, January 30": "weekday",
  });
});

test("a day not said to be the deadline is asked about; an answer of just a day is one", () => {
  const party = DeadlineWords.read("Our party is on March 3. We need a poster.", new Date(TODAY));
  assert.deepEqual(party, {words: "March 3", date: null, why: "bare", weak: true});
  reads({
    "A poster for our party on March 3, ready by February 20": "2027-02-20",
    "January 31": "2027-01-31",
    "January 31 would be great, thanks": "2027-01-31",
    "I'll go with: Thu, Jan 21, 2027": "2027-01-21",
  });
  // "In January" may be when something else happens: weak, so it never undoes a known deadline.
  assert.equal(DeadlineWords.read("In January we open a second shop.", new Date(TODAY)).weak, true);
});

test("a weekday with its day of the month is that day, when the two agree", () => {
  reads({
    "by Friday the 8th": "2027-01-08",
    "by Friday 8th": "2027-01-08",
    "due Friday, the 8th": "2027-01-08",
    "by Monday the 11th": "2027-01-11",
    "by Friday the 1st": "2027-01-01",
    "by Friday the 25th": "2026-12-25",
    "by Friday the 8th of January": "2027-01-08",
    "by Friday the 9th": "weekday",
    "by Friday": "2026-12-25",
    "by Friday 8 pm": "2026-12-25",
    "by Friday before noon": "2026-12-25",
    "by the Friday after next": "no-day",
    "by the Friday after Christmas": "no-day",
  });
});

test("a count with something added to it is no one day", () => {
  reads({
    "in a week or two": "no-day",
    "in 3 weeks or 4": "no-day",
    "in two weeks or so": "no-day",
    "in a month and a half": "no-day",
    "in two weeks and a half": "no-day",
    "A logo in two weeks or a website": "2027-01-07",
    "in two weeks or sooner": "2027-01-07",
  });
});

test("a day the work must not come before, or that is about something else, is asked about", () => {
  reads({
    "not before January 12": "bare",
    "nothing before January 12, please": "bare",
    "don't start before January 5": "bare",
    "we are away before January 5": "bare",
    "by January 5th at the earliest": "bare",
    "it does not need to be done by January 5": "bare",
    "until January 20 the shop is closed": "bare",
    "open until January 20": "bare",
    "the offer is valid until January 20": "bare",
    "closed before January 20": "bare",
    "for delivery by courier before Friday": "bare",
    "we start in two weeks": "bare",
    "our lease ends in two weeks": "bare",
    "we open in three weeks and need the site a week before": "bare",
    // The month it names has gone past that day.
    "by the 15th of this month": "passed",
    "by the 5th of this month": "passed",
    // The same words beside a real deadline.
    "closed until January 5, page by January 20": "2027-01-20",
    "We have not got a site and need it by January 5": "2027-01-05",
    "Don't be late: by March 1": "2027-03-01",
    "not later than January 12": "2027-01-12",
    "I'd like it by January 5": "2027-01-05",
  });
});

test("no hurry, and a date after all", () => {
  reads({
    "there is no hurry, but by March 1 please": "2027-03-01",
    "no hard deadline, ideally by January 20": "2027-01-20",
    "no rush, March 1": "bare",
    "no deadline, but before summer": "no-day",
    "No deadline after all": "none",
    "Forget the deadline of January 5": "none",
  });
});

test("no deadline is a reading of its own, and words about nothing else are none", () => {
  reads({
    "No deadline": "none",
    "There is no rush": "none",
    "Drop the deadline": "none",
    "A logo for my bakery.": null,
    "We may need more later.": null,
    "A March on May Day": null,
    "1월 말까지": null,
    "": null,
  });
});

test("two days, a day about something else, and a weekday put otherwise are not one day", () => {
  reads({
    "by Friday (8 January)": "2027-01-08",
    "by Friday, (January 8)": "2027-01-08",
    "by Friday (9 January)": "weekday",
    "by Friday week": "no-day",
    "by Monday the week after next": "no-day",
    "by Monday the week after": "no-day",
    "by Monday of next week": "2026-12-28",
    "by Monday or Tuesday": "no-day",
    "in two weeks, maybe three": "no-day",
    "in 10 days, or perhaps 12 days": "no-day",
    "I'm travelling until January 10": "bare",
    "we are abroad until January 10": "bare",
    "it's my wife's birthday in three weeks": "bare",
    "A website for our launch in three weeks": "2027-01-14",
    "a poster for the concert before January 30": "bare",
    "a website for our bakery before January 30": "2027-01-29",
    "by January 20 if possible, February 1 otherwise": "several",
    "by January 20, otherwise February 1": "several",
    "by Jan 20 or a bit later": "bare",
    "by Jan 20 or so": "bare",
    "no fixed deadline but January 20 would be great": "bare",
    "deadline moved to January 28": "2027-01-28",
    "the deadline is now January 28": "2027-01-28",
    "We are open Monday to Friday, by January 20 please": "2027-01-20",
  });
  assert.equal(DeadlineWords.read("by Friday (8 January), please", new Date(TODAY)).words, "by Friday (8 January)");
});

test("the words are quoted as the visitor wrote them", () => {
  const words = (text) => DeadlineWords.read(text, new Date(TODAY)).words;
  assert.equal(words("In English, by the end of January."), "by the end of January");
  assert.equal(words("We need it ready By  the End of\nJanuary!"), "By the End of January");
  assert.equal(words("Live in four weeks."), "in four weeks");
  assert.equal(words("It’s for our bakery – needed by Jan 31."), "by Jan 31");
});

test("a long or hostile text is read at once", () => {
  const fill = (part) => part.repeat(Math.ceil(4000 / part.length));
  const started = performance.now();
  for (const text of [" ", "by ", "in a few ", "1 ", "1/2/", "before the ", "may ", "a", "by January 31 ", "end of the ", "need it by the "]) {
    DeadlineWords.read(fill(text), new Date(TODAY));
  }
  DeadlineWords.read(`in two${" ".repeat(4000)}weeks`, new Date(TODAY));
  // Without one space for a run of spaces, 4,000 of them took more than a minute.
  assert.ok(performance.now() - started < 2000, "Reading took too long.");
});

test("README's table has a row for each rule", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const table = readme.slice(readme.indexOf("### A deadline in the visitor's words"), readme.indexOf("### Work that has no package"));
  for (const words of ["by the end of January", "by the end of the month", "by Jan 31", "in two weeks", "within 10 days", "by Friday", "next Friday", "before Jan 31", "by the 31st", "by 3/4", "before Christmas", "by December 1", "in about four weeks", "no deadline", "by Friday the 8th", "in a week or two", "not before January 12", "open until January 20"]) {
    assert.ok(table.includes(`"${words}"`), `README's table lacks "${words}".`);
  }
});
