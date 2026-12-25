// Copied from members/template/tests/member.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// Checks this member site's own rules: the three reads, quotes by size from the member's
// own hours, notBefore, the reads the bridge shares, the two-call path Guild Street's desk
// uses and the three-line answer it asks for (docs/08-member-reply-protocol.md), the
// page's quote form, that the package kinds are the shared table's, and that no private
// term from members/private/ reaches any site.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
// The amounts in the "worked by hand" test come from a test member defined here, so they
// hold for every member site. The other tests compare this member's answers with a second,
// day-by-day calculation in site_harness.mjs.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { validateData } from "../runtime/actions.js";
import { runAgent } from "../runtime/runner.js";
import { BatchModel, CALL_BUDGET, Harness, HouseFront, MEMBER, MemberActions, MemberPage, MemberRules, PACKAGE_KINDS, PAGE_HTML, PlankLetters, ReplyForm, TODAY, FrameSnap } from "./site_harness.mjs";

/**
 * A test member, so the hand-worked amounts below do not depend on this site's data.
 * Today is Tue, Dec 1, 2026. Sam works 20 hours a week, Mon–Fri: 4 hours a working day.
 * Sam's own hours: web design 8, 16 and 24 hours; logo design 6, 8 and 12 hours.
 */
const SAM = {
  handle: "sam",
  name: "Sam Test",
  headline: "Test member",
  location: "Nowhere",
  timezone: "UTC",
  languages: ["English"],
  roles: ["Designer"],
  skills: ["Figma"],
  sample: true,
  rate: {
    amount: 70,
    currency: "USD",
    per: "hour",
  },
  rushSurchargePct: 20,
  rushWithinDays: 7,
  weeklyHours: 20,
  workDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  availableFrom: "2026-12-08",
  minHours: 6,
  packages: [
    {
      id: "design",
      label: "Web design",
      hours: {small: 8, standard: 16, large: 24},
    },
    {
      id: "logo",
      label: "Logo design",
      hours: {small: 6, standard: 8, large: 12},
    },
  ],
  workingRules: [],
  portfolio: [],
};

/**
 * The member's own rules, actions, bridge reads, page and privacy.
 */
class MemberSiteTest {
  /**
   * The repository root, four folders up from sites/members/<handle>/tests/.
   */
  static ROOT = new URL("../../../../", import.meta.url);

  /**
   * Make Sam with some fields changed.
   *
   * :param changes: The fields to change.
   * :return: The changed copy.
   */
  static sam(changes) {
    return Object.assign(structuredClone(SAM), changes);
  }

  /**
   * Format a date with Date's own formatter, to check member-rules.js's formatting.
   *
   * :param iso: The date.
   * :return: Such as "Tue, Dec 8, 2026".
   */
  static display(iso) {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  }

  /**
   * Quotes worked out by hand for Sam: the schedule, the deadline on both sides, the rush
   * window on both sides, weekends, uneven days, cents and the start after the deadline.
   */
  static async testQuotesWorkedByHand() {
    // 16 hours from Tue Dec 8 (availableFrom): 4 working days, Dec 8 to Fri Dec 11.
    const a = MemberRules.quote(SAM, {packageId: "design", hours: 16, deadline: "2026-12-20"});
    assert.equal(a.ok, true, a.reason);
    assert.equal(a.feasible, true);
    assert.equal(a.whyNot, undefined);
    assert.deepEqual(a.start, {date: "2026-12-08", display: "Tue, Dec 8, 2026"});
    assert.equal(a.daysNeeded, 4);
    assert.deepEqual(a.earliestFinish, {date: "2026-12-11", display: "Fri, Dec 11, 2026"});
    // Dec 20 is 19 days away: no rush. 16 x $70 = $1,120.
    assert.equal(a.rush, false);
    assert.equal(a.rushSurchargePct, 0);
    assert.equal(a.price, 1120);
    assert.equal(a.priceDisplay, "$1,120");
    assert.equal(a.priceBasis, "16 hours at $70/hour");
    assert.equal(a.package, "Web design");
    assert.equal(a.size, null);
    assert.equal(a.hours, 16);
    assert.equal(a.hoursFrom, "the hours asked for");
    assert.deepEqual(a.deadline, {date: "2026-12-20", display: "Sun, Dec 20, 2026"});
    assert.equal(a.priceIsFor, "finishing by the deadline, Sun, Dec 20, 2026");
    assert.deepEqual(a.today, {date: "2026-12-01", display: "Tue, Dec 1, 2026"});
    // A deadline on the finish day is met; the day before is not.
    const onTime = MemberRules.quote(SAM, {packageId: "design", hours: 16, deadline: "2026-12-11"});
    assert.equal(onTime.feasible, true);
    const late = MemberRules.quote(SAM, {packageId: "design", hours: 16, deadline: "2026-12-10"});
    assert.equal(late.feasible, false);
    assert.equal(late.whyNot, "The earliest finish is Fri, Dec 11, 2026, after the deadline, Thu, Dec 10, 2026.");
    // The price is then for finishing on Dec 11, 10 days away: no rush.
    assert.equal(late.price, 1120);
    assert.equal(late.priceIsFor, "finishing on the earliest finish date, Fri, Dec 11, 2026");
    // A deadline before the start date.
    const early = MemberRules.quote(SAM, {packageId: "logo", hours: 6, deadline: "2026-12-04"});
    assert.equal(early.whyNot, "Sam can start on Tue, Dec 8, 2026, after the deadline, Fri, Dec 4, 2026.");
    // Available now: 8 hours from today, Tue Dec 1, is 2 days, done Wed Dec 2.
    const now = MemberSiteTest.sam({availableFrom: "2026-11-20"});
    const rush = MemberRules.quote(now, {packageId: "design", hours: 8, deadline: "2026-12-07"});
    assert.deepEqual([rush.start.date, rush.daysNeeded, rush.earliestFinish.date], ["2026-12-01", 2, "2026-12-02"]);
    // Mon Dec 7 is 6 days away, under 7: rush. $560 + 20% = $672.
    assert.equal(rush.rush, true);
    assert.equal(rush.rushSurchargePct, 20);
    assert.equal(rush.basePrice, 560);
    assert.equal(rush.rushSurcharge, 112);
    assert.equal(rush.price, 672);
    assert.equal(rush.priceDisplay, "$672");
    assert.equal(rush.priceBasis, "8 hours at $70/hour, plus 20% rush");
    // Tue Dec 8 is 7 days away: no rush.
    const noRush = MemberRules.quote(now, {packageId: "design", hours: 8, deadline: "2026-12-08"});
    assert.equal(noRush.rush, false);
    assert.equal(noRush.price, 560);
    // A deadline of today cannot be met; finishing Dec 2, 1 day away, is a rush.
    const today = MemberRules.quote(now, {packageId: "design", hours: 8, deadline: TODAY});
    assert.equal(today.ok, true, today.reason);
    assert.equal(today.feasible, false);
    assert.equal(today.rush, true);
    assert.equal(today.price, 672);
    // 20 hours is 5 working days: Tue to Fri, then Mon Dec 7, past the weekend.
    const weekend = MemberRules.quote(now, {packageId: "design", hours: 20, deadline: "2026-12-31"});
    assert.deepEqual([weekend.daysNeeded, weekend.earliestFinish.date], [5, "2026-12-07"]);
    // Mon–Sat at 20 hours a week: 10 hours needs ceil(10 x 6 / 20) = 3 days, done Thu Dec 3.
    const sixDays = MemberSiteTest.sam({availableFrom: "2026-11-20", workDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]});
    const uneven = MemberRules.quote(sixDays, {packageId: "design", hours: 10, deadline: "2026-12-31"});
    assert.deepEqual([uneven.daysNeeded, uneven.earliestFinish.date], [3, "2026-12-03"]);
    // Cents: 3 hours at $62.50 is $187.50, done today.
    const cents = MemberSiteTest.sam({availableFrom: "2026-11-20", minHours: 1, rate: {amount: 62.5, currency: "USD", per: "hour"}});
    const small = MemberRules.quote(cents, {packageId: "logo", hours: 3, deadline: "2026-12-31"});
    assert.equal(small.price, 187.5);
    assert.equal(small.priceDisplay, "$187.50");
    assert.equal(small.earliestFinish.date, TODAY);
    // Available from a Saturday: work starts on Monday.
    const saturday = MemberRules.quote(MemberSiteTest.sam({availableFrom: "2026-12-05"}), {packageId: "logo", hours: 6, deadline: "2026-12-31"});
    assert.equal(saturday.start.date, "2026-12-07");
    // No rush surcharge at all.
    const flat = MemberRules.quote(MemberSiteTest.sam({availableFrom: "2026-11-20", rushSurchargePct: 0}), {packageId: "design", hours: 8, deadline: "2026-12-02"});
    assert.equal(flat.rush, false);
    assert.equal(flat.price, 560);
  }

  /**
   * Quotes by size use the member's own hours for that package and size, worked out by
   * hand for Sam, and a quote with no deadline gives the earliest finish with no rush.
   */
  static async testQuotesBySizeWorkedByHand() {
    // A standard web design package is 16 of Sam's hours: the same as 16 hours asked for.
    const standard = MemberRules.quote(SAM, {packageId: "design", size: "standard", deadline: "2026-12-20"});
    const asked = MemberRules.quote(SAM, {packageId: "design", hours: 16, deadline: "2026-12-20"});
    assert.equal(standard.ok, true, standard.reason);
    assert.equal(standard.size, "standard");
    assert.equal(standard.hours, 16);
    assert.equal(standard.hoursFrom, "Sam's own hours for a standard web design package");
    for (const key of ["start", "daysNeeded", "earliestFinish", "feasible", "rush", "price", "priceDisplay", "priceBasis"]) {
      assert.deepEqual(standard[key], asked[key], key);
    }
    // A large web design package is 24 hours: 6 working days from Tue Dec 8, Dec 8 to Tue
    // Dec 15. 24 x $70 = $1,680. No deadline: no rush, and the price is for the work.
    const large = MemberRules.quote(SAM, {packageId: "design", size: "large"});
    assert.equal(large.ok, true, large.reason);
    assert.equal(large.hours, 24);
    assert.equal(large.deadline, null);
    assert.equal(large.feasible, true);
    assert.equal(large.whyNot, undefined);
    assert.equal(large.daysNeeded, 6);
    assert.deepEqual(large.earliestFinish, {date: "2026-12-15", display: "Tue, Dec 15, 2026"});
    assert.equal(large.rush, false);
    assert.equal(large.price, 1680);
    assert.equal(large.priceDisplay, "$1,680");
    assert.equal(large.priceIsFor, "work with no deadline");
    // Sizes of one package give different hours: a small logo design package is 6 hours.
    const now = MemberSiteTest.sam({availableFrom: "2026-11-20"});
    const small = MemberRules.quote(now, {packageId: "logo", size: "small"});
    assert.deepEqual([small.hours, small.daysNeeded, small.earliestFinish.date, small.price], [6, 2, "2026-12-02", 420]);
    // With no deadline a finish 1 day away is not a rush. With that day as the deadline,
    // it is: $420 + 20% = $504.
    assert.equal(small.rush, false);
    const due = MemberRules.quote(now, {packageId: "logo", size: "small", deadline: "2026-12-02"});
    assert.equal(due.rush, true);
    assert.equal(due.price, 504);
    assert.equal(due.priceBasis, "6 hours at $70/hour, plus 20% rush");
    // A large logo design package is 12 hours: 3 days, done Thu Dec 3, $840.
    const bigLogo = MemberRules.quote(now, {packageId: "logo", size: "large", deadline: "2026-12-31"});
    assert.deepEqual([bigLogo.hours, bigLogo.daysNeeded, bigLogo.earliestFinish.date, bigLogo.price], [12, 3, "2026-12-03", 840]);
  }

  /**
   * Each refusal names one problem and its field, and the minimum hours are accepted.
   */
  static async testRefusalsWorkedByHand() {
    const valid = {packageId: "design", hours: 16, deadline: "2026-12-20"};
    const bySize = {packageId: "design", size: "standard", deadline: "2026-12-20"};
    const cases = [
      [valid, {packageId: "copy"}, "packageId", "Sam does not take that kind of work. Sam takes: Web design, Logo design."],
      [valid, {hours: 5}, "hours", "Sam takes work of 6 hours or more, and 5 hours is below that."],
      [valid, {hours: 2.5}, "hours", "Give the hours as a whole number from 1 to 1000."],
      [valid, {hours: Number.NaN}, "hours", "Give the hours as a whole number from 1 to 1000."],
      [valid, {hours: 1001}, "hours", "Give the hours as a whole number from 1 to 1000."],
      [valid, {hours: null}, "size", "Give a size (small, standard or large) or the hours."],
      [valid, {hours: undefined}, "size", "Give a size (small, standard or large) or the hours."],
      [valid, {size: "standard"}, "hours", "Give a size or hours, not both."],
      [bySize, {size: "huge"}, "size", "There is no size \"huge\". Use small, standard or large."],
      [valid, {deadline: "2026-02-30"}, "deadline", "Give the deadline as a date, YYYY-MM-DD."],
      [valid, {deadline: ""}, "deadline", "Give the deadline as a date, YYYY-MM-DD."],
      [bySize, {deadline: "2026-11-30"}, "deadline", "The deadline, Mon, Nov 30, 2026, is before today, Tue, Dec 1, 2026."],
    ];
    for (const [base, change, field, reason] of cases) {
      assert.deepEqual(MemberRules.quote(SAM, Object.assign({}, base, change)), {ok: false, reason: reason, field: field}, JSON.stringify(change));
    }
    // A size whose hours are below the minimum is refused on the size, with the hours.
    const picky = MemberSiteTest.sam({minHours: 10});
    assert.deepEqual(MemberRules.quote(picky, {packageId: "logo", size: "small"}), {
      ok: false,
      reason: "Sam takes work of 10 hours or more, and Sam's small logo design package is 6 hours.",
      field: "size",
    });
    assert.equal(MemberRules.quote(picky, {packageId: "logo", size: "large"}).ok, true);
    // The limits themselves are accepted, and null means not given.
    assert.equal(MemberRules.quote(SAM, Object.assign({}, valid, {hours: 6})).ok, true);
    assert.equal(MemberRules.quote(SAM, Object.assign({}, valid, {hours: 1000})).ok, true);
    assert.equal(MemberRules.quote(SAM, Object.assign({}, bySize, {deadline: TODAY})).ok, true);
    assert.equal(MemberRules.quote(SAM, Object.assign({}, bySize, {deadline: null, hours: null})).ok, true);
  }

  /**
   * QA's D4: a deadline that is still today for a client somewhere is quoted, not refused
   * as past. Dec 1 at 20:00 in Los Angeles is already Dec 2 at 13:00 in Seoul.
   */
  static async testDeadlineStillTodaySomewhere() {
    const seoul = MemberSiteTest.sam({timezone: "Asia/Seoul", availableFrom: "2026-11-20"});
    const evening = Date.parse("2026-12-02T04:00:00Z");
    assert.equal(MemberRules.today("Asia/Seoul", evening), "2026-12-02");
    assert.equal(MemberRules.today("America/Los_Angeles", evening), "2026-12-01");
    assert.equal(MemberRules.earliestToday(evening), "2026-12-01");
    // The client's today is quoted: Sam starts today, Wed Dec 2, so cannot meet it.
    const quote = MemberRules.quote(seoul, {packageId: "logo", size: "small", deadline: "2026-12-01"}, evening);
    assert.equal(quote.ok, true);
    assert.equal(quote.feasible, false);
    assert.equal(quote.whyNot, "Sam can start on Wed, Dec 2, 2026, after the deadline, Tue, Dec 1, 2026.");
    assert.equal(quote.priceIsFor, `finishing on the earliest finish date, ${quote.earliestFinish.display}`);
    assert.deepEqual(quote.today, {date: "2026-12-02", display: "Wed, Dec 2, 2026"});
    // A date that has passed everywhere is still refused.
    assert.deepEqual(MemberRules.quote(seoul, {packageId: "logo", size: "small", deadline: "2026-11-30"}, evening), {
      ok: false,
      reason: "The deadline, Mon, Nov 30, 2026, is before today, Wed, Dec 2, 2026.",
      field: "deadline",
    });
    // The farthest zones can be two dates apart: at 11:30 UTC on Dec 2 it is Dec 3 in
    // Kiritimati (UTC+14) and still Dec 1 in UTC−12.
    const late = Date.parse("2026-12-02T11:30:00Z");
    assert.equal(MemberRules.today("Pacific/Kiritimati", late), "2026-12-03");
    assert.equal(MemberRules.earliestToday(late), "2026-12-01");
    // A `now` wins over a pinned day, and a pinned day is today everywhere.
    assert.equal(MemberRules.today("UTC", evening), "2026-12-02");
    assert.equal(MemberRules.today("Asia/Seoul"), TODAY);
    assert.equal(MemberRules.earliestToday(), TODAY);
  }

  /**
   * member.json is the public data file as plain JSON, and the page lists it, and the
   * sealed terms when the site has them.
   */
  static async testPublicFiles() {
    const published = JSON.parse(await readFile(new URL("../member.json", import.meta.url), "utf8"));
    assert.deepEqual(published, MEMBER);
    assert.match(PAGE_HTML, /<a href="member\.json">member\.json<\/a>/);
    let envelope = null;
    try {
      envelope = JSON.parse(await readFile(new URL("../sealed-terms.json", import.meta.url), "utf8"));
    } catch (error) {
      envelope = null;
    }
    if (envelope === null) {
      assert.doesNotMatch(PAGE_HTML, /sealed-terms\.json/);
      return;
    }
    assert.match(PAGE_HTML, /<a href="sealed-terms\.json">sealed-terms\.json<\/a>/);
    assert.deepEqual(Object.keys(envelope).sort(), ["about", "alg", "ciphertext", "enc", "epk", "format", "handle", "kid", "publicSha256"]);
    assert.equal(envelope.format, "guild-sealed-terms/1");
    assert.equal(envelope.handle, MEMBER.handle);
  }

  /**
   * Availability worked out by hand for Sam.
   */
  static async testAvailabilityWorkedByHand() {
    const plain = MemberRules.availability(SAM, {});
    assert.equal(plain.ok, true);
    assert.deepEqual(plain.today, {date: TODAY, weekday: "Tuesday", display: "Tue, Dec 1, 2026", timeZone: "UTC"});
    assert.deepEqual(plain.start, {date: "2026-12-08", display: "Tue, Dec 8, 2026"});
    assert.equal(plain.weeklyHours, 20);
    assert.deepEqual(plain.workDays, ["Mon", "Tue", "Wed", "Thu", "Fri"]);
    assert.equal(plain.earliestFinish, undefined);
    const sixteen = MemberRules.availability(SAM, {hours: 16});
    assert.deepEqual([sixteen.daysNeeded, sixteen.earliestFinish.date], [4, "2026-12-11"]);
    assert.equal(sixteen.belowMinHours, undefined);
    const small = MemberRules.availability(SAM, {hours: 3});
    assert.equal(small.belowMinHours, "Sam takes work of 6 hours or more.");
    assert.equal(MemberRules.availability(SAM, {hours: 0}).ok, false);
    assert.equal(MemberRules.workDaysText(["Fri", "Mon", "Wed"]), "Mon, Wed and Fri");
    assert.equal(MemberRules.workDaysText(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]), "every day");
    assert.equal(MemberRules.weekText(SAM), "20 hours a week, Mon–Fri");
    assert.equal(MemberRules.rushText(SAM), "+20% when the deadline is less than 7 days away");
  }

  /**
   * get_profile gives this member's public profile, the working rules as written and
   * today's date with its weekday, and nothing else.
   */
  static async testProfile() {
    const profile = await Harness.result("get_profile", {});
    assert.deepEqual(Object.keys(profile).sort(), [
      "handle", "headline", "languages", "location", "minHours", "name", "packages", "page",
      "portfolio", "rate", "roles", "rush", "sample", "shortName", "skills", "timeZone", "today",
      "workingRules",
    ]);
    for (const key of ["handle", "name", "headline", "location", "languages", "roles", "skills", "sample", "minHours", "workingRules", "portfolio"]) {
      assert.deepEqual(profile[key], MEMBER[key], `get_profile changed ${key}.`);
    }
    assert.equal(profile.timeZone, MEMBER.timezone);
    assert.equal(profile.rate.amount, MEMBER.rate.amount);
    assert.equal(profile.rate.display, `${MemberRules.money(MEMBER.rate.amount, MEMBER.rate.currency)}/hour`);
    assert.equal(profile.page, new URL("../", import.meta.url).href);
    assert.deepEqual(profile.today, {
      date: TODAY,
      weekday: "Tuesday",
      display: "Tue, Dec 1, 2026",
      timeZone: MEMBER.timezone,
    });
    const ids = [];
    profile.packages.forEach((item, index) => {
      ids.push(item.id);
      assert.ok(MemberRules.PACKAGE_IDS.includes(item.id), `${item.id} is not a shared package id.`);
      assert.deepEqual(item.hours, MEMBER.packages[index].hours, `${item.id}: get_profile changed the hours by size.`);
      const sizes = MemberRules.SIZES.map((size) => `${MemberRules.sizeLabel(size)}: ${MemberRules.hoursText(MEMBER.packages[index].hours[size])}`);
      assert.equal(item.display, sizes.join(" · "));
      // startsAfter is always a list: the data file's, or none (docs/08 section 5).
      assert.deepEqual(item.startsAfter, MEMBER.packages[index].startsAfter || [], `${item.id}: get_profile changed startsAfter.`);
      for (const kind of item.startsAfter) {
        assert.ok(MemberRules.PACKAGE_IDS.includes(kind) && kind !== item.id, `${item.id} starts after ${kind}, which is not another shared package id.`);
      }
      assert.equal(new Set(item.startsAfter).size, item.startsAfter.length, `${item.id} lists a kind it starts after twice.`);
      assert.deepEqual(Object.keys(item).sort(), ["display", "hours", "id", "label", "startsAfter"]);
    });
    assert.deepEqual(ids, MEMBER.packages.map((item) => item.id));
  }

  /**
   * The site's package kinds and sizes are the generated copy of Guild Street's shared
   * table, and every list in the site comes from it: the rules, the data check and the
   * quote's size input.
   *
   * :param t: The test context from node:test.
   */
  static async testPackageKindsAreTheSharedTable(t) {
    let shared;
    try {
      shared = JSON.parse(await readFile(new URL("shared/package-kinds.json", MemberSiteTest.ROOT), "utf8"));
    } catch (error) {
      t.skip("No shared/package-kinds.json next to this site, as in a downloaded copy.");
      return;
    }
    assert.deepEqual(PACKAGE_KINDS, shared, "package-kinds.js is out of date with shared/package-kinds.json. Run npm run build.");
    assert.deepEqual(MemberRules.PACKAGE_IDS, shared.kinds.map((kind) => kind.id));
    assert.deepEqual(MemberRules.SIZES, shared.sizes.map((size) => size.id));
    const quote = (await Harness.pageDefinitions()).get("quote_work").inputSchema.properties;
    assert.deepEqual(quote.size.enum, MemberRules.SIZES);
    for (const id of quote.packageId.enum) {
      assert.ok(MemberRules.PACKAGE_IDS.includes(id), `${id} is not a shared package id.`);
    }
    // The site keeps no list of its own: the rules module reads the generated copy.
    const rules = await readFile(new URL("../member-rules.js", import.meta.url), "utf8");
    assert.match(rules, /import \{ PACKAGE_KINDS \} from "\.\/package-kinds\.js";/);
    assert.doesNotMatch(rules, /"illustration"/, "member-rules.js lists the package ids itself.");
    const copy = await readFile(new URL("../package-kinds.js", import.meta.url), "utf8");
    assert.match(copy, /Generated by tools\/gen-shared\.mjs from shared\/package-kinds\.json/);
  }

  /**
   * get_availability gives the start and, for several numbers of hours, the working days
   * and earliest finish of the day-by-day calculation.
   */
  static async testAvailability() {
    const plain = await Harness.result("get_availability", {});
    const expected = Harness.expectedSchedule(MEMBER, 1);
    assert.equal(plain.start.date, expected.start);
    assert.equal(plain.start.display, MemberSiteTest.display(expected.start));
    assert.equal(plain.weeklyHours, MEMBER.weeklyHours);
    const hours = new Set([1, MEMBER.minHours, MEMBER.weeklyHours, MEMBER.weeklyHours + 1, 100]);
    for (const item of MEMBER.packages) {
      for (const size of MemberRules.SIZES) {
        hours.add(item.hours[size]);
      }
    }
    for (const count of hours) {
      const result = await Harness.result("get_availability", {hours: count});
      const schedule = Harness.expectedSchedule(MEMBER, count);
      assert.equal(result.daysNeeded, schedule.days, `${count} hours`);
      assert.equal(result.earliestFinish.date, schedule.finish, `${count} hours`);
      assert.equal(result.belowMinHours !== undefined, count < MEMBER.minHours, `${count} hours`);
    }
  }

  /**
   * quote_work on this member's data gives the day-by-day calculation's hours, schedule,
   * rush and price, for every package, by every size and by hours, around every boundary:
   * the minimum hours, the finish date, the rush window and no deadline.
   */
  static async testQuotes() {
    for (const item of MEMBER.packages) {
      const requests = [];
      for (const size of MemberRules.SIZES) {
        if (item.hours[size] >= MEMBER.minHours) {
          requests.push({packageId: item.id, size: size});
        }
      }
      for (const hours of new Set([MEMBER.minHours, MEMBER.minHours + 7])) {
        requests.push({packageId: item.id, hours: hours});
      }
      for (const request of requests) {
        const hours = Harness.hoursFor(MEMBER, request);
        const finish = Harness.expectedSchedule(MEMBER, hours).finish;
        const deadlines = new Set([
          undefined,
          TODAY,
          Harness.plusDays(finish, -1),
          finish,
          Harness.plusDays(TODAY, MEMBER.rushWithinDays - 1),
          Harness.plusDays(TODAY, MEMBER.rushWithinDays),
          Harness.plusDays(TODAY, 60),
        ]);
        for (const deadline of deadlines) {
          if (deadline !== undefined && deadline < TODAY) {
            continue;
          }
          const args = Object.assign({}, request);
          if (deadline !== undefined) {
            args.deadline = deadline;
          }
          const quote = await Harness.result("quote_work", args);
          const expected = Harness.expectedQuote(MEMBER, args);
          const where = JSON.stringify(args);
          assert.equal(quote.ok, true, `${where}: ${quote.reason}`);
          assert.equal(quote.hours, expected.hours, where);
          assert.equal(quote.size, request.size === undefined ? null : request.size, where);
          assert.equal(quote.start.date, expected.start, where);
          assert.equal(quote.daysNeeded, expected.daysNeeded, where);
          assert.equal(quote.earliestFinish.date, expected.finish, where);
          assert.equal(quote.earliestFinish.display, MemberSiteTest.display(expected.finish), where);
          assert.equal(quote.feasible, expected.feasible, where);
          assert.equal(quote.rush, expected.rush, where);
          assert.equal(quote.price, expected.price, where);
          assert.equal(quote.priceDisplay, MemberRules.money(expected.price, MEMBER.rate.currency), where);
          assert.equal(typeof quote.whyNot === "string", !expected.feasible, where);
          assert.equal(quote.deadline === null, deadline === undefined, where);
        }
      }
    }
  }

  /**
   * A first name is used only of a name that reads as a person's; any other is used whole.
   */
  static testShortName() {
    const short = (name) => MemberRules.shortName({name: name});
    for (const [name, first] of [["Mina Park", "Mina"], ["Tomás Rivera", "Tomás"], ["Noor Haddad", "Noor"], ["Anne-Marie O'Neill", "Anne-Marie"], ["Sam Test", "Sam"], [" Noor  Haddad ", "Noor"]]) {
      assert.equal(short(name), first);
    }
    for (const name of ["Demo Shop", "demo shop", "Test Name", "Claire's Bakery", "Claire's Corner", "9 Lives Studio", "The Harbor", "Studio Noor", "Kitchen Web Co", "Mina", "김민아", "Maria del Carmen", "Harbor & Sons", "noor haddad"]) {
      assert.equal(short(name), name, `"${name}" is not a person's name for sure`);
    }
    assert.equal(MemberRules.shortName({name: "Demo Shop", shortName: "Demo"}), "Demo", "what the member calls themselves goes first");
  }

  /**
   * A quote by size uses this member's own hours for that package and size, and says so.
   * A size whose hours are below the minimum is refused with the hours in the reason.
   */
  static async testQuoteBySizeUsesOwnHours() {
    const name = MemberRules.shortName(MEMBER);
    let quoted = 0;
    for (const item of MEMBER.packages) {
      for (const size of MemberRules.SIZES) {
        const own = item.hours[size];
        const quote = await Harness.result("quote_work", {packageId: item.id, size: size});
        if (own < MEMBER.minHours) {
          assert.equal(quote.ok, false, `${item.id} ${size}`);
          assert.equal(quote.field, "size");
          assert.ok(quote.reason.includes(MemberRules.hoursText(own)), quote.reason);
          continue;
        }
        quoted += 1;
        assert.equal(quote.ok, true, quote.reason);
        assert.equal(quote.hours, own, `${item.id} ${size}`);
        assert.equal(quote.size, size);
        assert.equal(quote.hoursFrom, `${name}'s own hours for a ${size} ${MemberRules.lowerFirst(item.label)} package`);
        assert.equal(quote.price, Math.round(own * Math.round(MEMBER.rate.amount * 100)) / 100, `${item.id} ${size}: no deadline, so no rush.`);
        // The same hours asked for give the same price and dates.
        const asked = await Harness.result("quote_work", {packageId: item.id, hours: own});
        for (const key of ["price", "earliestFinish", "daysNeeded", "rush"]) {
          assert.deepEqual(quote[key], asked[key], `${item.id} ${size} ${key}`);
        }
      }
    }
    assert.ok(quoted > 0, "No size of any package could be quoted, so this test proves nothing.");
  }

  /**
   * quote_work refuses below the minimum hours and a past deadline with the site's reason,
   * and the schema refuses what the site could never take.
   */
  static async testQuoteRefusals() {
    const item = MEMBER.packages[0];
    const deadline = Harness.plusDays(TODAY, 60);
    if (MEMBER.minHours > 1) {
      const below = await Harness.result("quote_work", {packageId: item.id, hours: MEMBER.minHours - 1, deadline: deadline});
      assert.equal(below.ok, false);
      assert.equal(below.field, "hours");
      assert.ok(below.reason.includes(MemberRules.hoursText(MEMBER.minHours)), below.reason);
    }
    const atMinimum = await Harness.result("quote_work", {packageId: item.id, hours: MEMBER.minHours, deadline: deadline});
    assert.equal(atMinimum.ok, true, atMinimum.reason);
    const past = await Harness.result("quote_work", {packageId: item.id, hours: MEMBER.minHours, deadline: Harness.plusDays(TODAY, -1)});
    assert.equal(past.ok, false);
    assert.equal(past.field, "deadline");
    const notOffered = MemberRules.PACKAGE_IDS.find((id) => !MEMBER.packages.some((own) => own.id === id));
    for (const args of [
      {packageId: notOffered, hours: MEMBER.minHours, deadline: deadline},
      {packageId: item.id, hours: 0, deadline: deadline},
      {packageId: item.id, hours: 2.5, deadline: deadline},
      {packageId: item.id, hours: MemberRules.MAX_HOURS + 1, deadline: deadline},
      {packageId: item.id, hours: MEMBER.minHours, deadline: "2026-02-30"},
      {packageId: item.id, size: "huge"},
      {packageId: item.id, size: "standard", notBefore: "2026-02-30"},
      {size: "standard"},
      {packageId: item.id, size: "standard", typicalHours: 10},
      // The agent's quote takes no label: only a calling site's code passes one, by the bridge.
      {packageId: item.id, size: "standard", label: "Landing page"},
    ]) {
      await assert.rejects(Harness.call("quote_work", args), /Invalid arguments|Missing arguments|Unexpected/, JSON.stringify(args));
    }
    const shared = (await Harness.bridgeDefinitions()).get("quote_work");
    for (const label of ["", "x".repeat(MemberActions.MAX_LABEL + 1), 12]) {
      assert.throws(() => validateData(shared.inputSchema, {packageId: item.id, size: "standard", label: label}), /Invalid arguments/, JSON.stringify(label));
    }
    // The schema cannot say "size or hours, one of them": the site refuses both and neither.
    const both = await Harness.result("quote_work", {packageId: item.id, size: "standard", hours: MEMBER.minHours});
    assert.deepEqual([both.ok, both.field], [false, "hours"]);
    const neither = await Harness.result("quote_work", {packageId: item.id, deadline: deadline});
    assert.deepEqual([neither.ok, neither.field], [false, "size"]);
    // No deadline is accepted, and gives the earliest finish.
    const open = await Harness.result("quote_work", {packageId: item.id, hours: MEMBER.minHours});
    assert.equal(open.ok, true, open.reason);
    assert.equal(open.deadline, null);
    // The rules refuse a package the member does not take on their own too, for the page's form.
    const direct = MemberRules.quote(MEMBER, {packageId: notOffered, hours: MEMBER.minHours, deadline: deadline});
    assert.equal(direct.ok, false);
    assert.equal(direct.field, "packageId");
  }

  /**
   * The bridge shares exactly the three reads with every site, with the page's own names,
   * descriptions and inputs, but for the package's label, which a calling site's own code
   * passes to quote_work and the member's agent never does (docs/08, sections 2 and 4). The
   * deadline's description gives today's date.
   */
  static async testBridgeSharesTheThreeReads() {
    const loaded = await Harness.load();
    const page = await Harness.pageDefinitions();
    const shared = await Harness.bridgeDefinitions();
    assert.deepEqual([...shared.keys()], MemberActions.NAMES);
    for (const [name, definition] of shared) {
      assert.equal(definition.effect, "read", `${name} is not a read.`);
      assert.equal(definition.availability, "bridge", `${name} is not shared through the bridge.`);
      assert.deepEqual(definition.callerOrigins, ["*"], `${name} is not shared with every site.`);
      assert.ok(loaded.manifest.actions.agentTools.includes(name), `${name} is not in actions.agentTools.`);
      assert.equal(definition.description, page.get(name).description);
      const inputs = structuredClone(definition.inputSchema);
      if (name === "quote_work") {
        assert.match(inputs.properties.label.description, /calling site's own code only.*agent always leaves it out/);
        assert.ok(!inputs.required.includes("label"));
        delete inputs.properties.label;
      }
      assert.deepEqual(inputs, page.get(name).inputSchema);
      assert.ok(!JSON.stringify(page.get(name)).includes("\"label\""), `The agent's ${name} takes a label.`);
      assert.equal(page.get(name).availability, undefined, `The page's ${name} must stay local-only.`);
    }
    // The deadline's description lists ready-made dates from today, so the agent never
    // works one out.
    const deadline = shared.get("quote_work").inputSchema.properties.deadline.description;
    assert.ok(deadline.includes("today Tue 2026-12-01, in one week Tue 2026-12-08, in two weeks Tue 2026-12-15, in three weeks Tue 2026-12-22, in four weeks Tue 2026-12-29"), deadline);
    assert.ok(deadline.includes("Never work out a date."), deadline);
    const bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    assert.equal(bridge.actions.module, "./bridge-actions.js");
  }

  /**
   * The bridge's reads give the same answers as the page's.
   */
  static async testBridgeAnswersMatchThePage() {
    const page = await Harness.pageDefinitions();
    const shared = await Harness.bridgeDefinitions();
    const item = MEMBER.packages[MEMBER.packages.length - 1];
    const calls = [
      ["get_profile", {}],
      ["get_availability", {}],
      ["get_availability", {hours: item.hours.large}],
      ["quote_work", {packageId: item.id, size: "large", deadline: Harness.plusDays(TODAY, 21)}],
      ["quote_work", {packageId: item.id, size: "small"}],
      ["quote_work", {packageId: item.id, hours: MEMBER.minHours, deadline: TODAY}],
    ];
    for (const [name, args] of calls) {
      assert.deepEqual(await shared.get(name).execute(args), await page.get(name).execute(args), `${name} ${JSON.stringify(args)}`);
    }
  }

  /**
   * Write a request the way Guild Street's desk does: a kind, a size, the package's label
   * and the due date, in one sentence of at most 140 characters (the consent card shows
   * that much). The desk's own tests check that it builds the same sentence.
   *
   * :param kind: The package id.
   * :param size: The size.
   * :param label: The package's label on the desk's board.
   * :param deadline: The due date, or null for none.
   * :return: The request.
   */
  static deskRequest(kind, size, label, deadline) {
    const due = deadline === null ? "with no deadline" : `due ${deadline}`;
    return `Can you take a ${size} ${kind} package (${label}) ${due}?`;
  }

  /**
   * Join the lines of an answer in the caller's form: the three lines, then the sentences.
   *
   * :param takes: The kinds taken, or "none".
   * :param declines: The kinds declined, or "none".
   * :param conditions: The one sentence of conditions, or "none".
   * :param rest: The short sentences after the three lines.
   * :return: The answer.
   */
  static answer(takes, declines, conditions, rest) {
    return `TAKES: ${takes}\nDECLINES: ${declines}\nCONDITIONS: ${conditions}\n${rest}`;
  }

  /**
   * Write a request in the caller's form for several packages, as docs/08 section 1
   * shows it. One package has the single form.
   *
   * :param packages: [{size, kind, label}].
   * :param deadline: The due date, or null for none.
   * :return: The request.
   */
  static callerRequest(packages, deadline) {
    if (packages.length === 1) {
      return MemberSiteTest.deskRequest(packages[0].kind, packages[0].size, packages[0].label, deadline);
    }
    const due = deadline === null ? "with no deadline" : `due ${deadline}`;
    const parts = packages.map((item) => `${item.size} ${item.kind} (${item.label})`);
    return `Can you take these, ${due}: ${parts.join("; ")}?`;
  }

  /**
   * Run the member's agent on a request with a scripted model, on the page or as another
   * site runs it through the bridge.
   *
   * :param steps: The BatchModel's script.
   * :param request: The request.
   * :param isTop: True on the member's own page.
   * :return: {model, text}.
   */
  static async runRequest(steps, request, isTop = true) {
    const loaded = await Harness.load();
    const registry = isTop ? await Harness.registry() : await Harness.bridgeRegistry();
    const model = new BatchModel(steps);
    const ctx = Harness.context(loaded, registry, model, isTop);
    const result = await runAgent(ctx, ctx.frontMan, request, null, []);
    return {
      model: model,
      text: result.text,
    };
  }

  /**
   * Find the first of the member's packages that is big enough at a size to be quoted.
   *
   * :param skip: Package ids to leave out.
   * :return: {id, label, size} or undefined.
   */
  static quotable(skip = []) {
    for (const item of MEMBER.packages) {
      for (const size of ["standard", "large"]) {
        if (!skip.includes(item.id) && item.hours[size] >= MEMBER.minHours) {
          return {id: item.id, label: item.label, size: size};
        }
      }
    }
    return undefined;
  }

  /**
   * Find the member's rule about a start or a payment term, which is a condition.
   *
   * :return: The rule as written, or null.
   */
  static termRule() {
    return MEMBER.workingRules.find((rule) => /\b(?:start|upfront|paid|payment)\b/i.test(rule)) || null;
  }

  /**
   * Find the member's rule about weekends or weekdays, which moves a deadline.
   *
   * :return: The rule as written, or null.
   */
  static weekendRule() {
    return MEMBER.workingRules.find((rule) => /weekend|weekday/i.test(rule)) || null;
  }

  /**
   * A request from Guild Street's desk, which names a kind, a size and a due date, takes
   * two model calls: one reply with website_get_profile and website_quote_work (packageId,
   * size and deadline), then the answer, which starts with the three lines. Both on this
   * page and when another site runs the network with the bridge's reads, each call within
   * the budget. The quote uses the member's own hours for that size.
   *
   * The model is scripted, so this checks the calls, what the model is told and the form
   * of an answer built from the quote, not what a real model writes.
   *
   * :param t: The test context from node:test.
   */
  static async testTwoModelCalls(t) {
    const pick = MemberSiteTest.quotable();
    const item = MEMBER.packages.find((own) => own.id === pick.id);
    const size = pick.size;
    const deadline = Harness.plusDays(TODAY, 14);
    const args = {packageId: item.id, size: size, deadline: deadline};
    const request = MemberSiteTest.deskRequest(item.id, size, "Landing page for a bakery", deadline);
    assert.ok(request.length <= 140, request);
    const expected = await Harness.result("quote_work", args);
    assert.equal(expected.feasible, true, "The two-week deadline in this test must be one the member can meet.");
    const rule = MemberSiteTest.termRule();
    const reply = MemberSiteTest.answer(item.id, "none", rule === null ? "none" : rule, `I can take it for ${expected.priceDisplay}, finishing ${expected.earliestFinish.date}.`);
    for (const isTop of [true, false]) {
      const model = new BatchModel([
        {
          calls: [
            {tool: "website_get_profile", arguments: {}},
            {tool: "website_quote_work", arguments: args},
          ],
        },
        {
          text: reply,
        },
      ]);
      const loaded = await Harness.load();
      const registry = isTop ? await Harness.registry() : await Harness.bridgeRegistry();
      const ctx = Harness.context(loaded, registry, model, isTop);
      const where = isTop ? "on the page" : "from another site";
      const result = await runAgent(ctx, ctx.frontMan, request, null, []);
      assert.equal(result.text, reply);
      assert.equal(model.calls.length, 2, where);
      assert.equal(model.calls[0].messages.at(-1).content, request, `${where}: the agent did not get the request as sent.`);
      const offered = model.toolNames(0).filter((name) => name.startsWith("website_")).sort();
      assert.deepEqual(offered, ["website_get_availability", "website_get_profile", "website_quote_work"], where);
      const results = model.toolResults(1);
      assert.equal(results.length, 2, where);
      for (const receipt of results) {
        assert.equal(receipt.status, "succeeded", `${where}: ${JSON.stringify(receipt)}`);
      }
      assert.deepEqual(results[0].result.workingRules, MEMBER.workingRules, where);
      const quote = results[1].result;
      const worked = Harness.expectedQuote(MEMBER, args);
      assert.equal(quote.hours, item.hours[size], where);
      assert.equal(quote.size, size, where);
      assert.equal(quote.price, worked.price, where);
      assert.equal(quote.earliestFinish.date, worked.finish, where);
      assert.equal(quote.deadline.date, deadline, where);
      // The answer is in the form: three lines, then at most three short sentences, and
      // every amount and date in it is the member's own quote.
      const read = ReplyForm.parseAnswer(result.text, [item.id]);
      assert.equal(read.ok, true, read.problem);
      assert.deepEqual([read.takes, read.declines], [[item.id], []], where);
      assert.ok(ReplyForm.sentenceCount(read.rest) <= 3, where);
      assert.deepEqual(ReplyForm.mismatches(result.text, [quote], MEMBER.workingRules), [], where);
      const sent = model.calls[0];
      const callSize = sent.messages[0].content.length + JSON.stringify(sent.tools).length;
      t.diagnostic(`${where}: one model call sends ${callSize} characters of system prompt and tool definitions.`);
      assert.ok(callSize <= CALL_BUDGET, `${where}: one model call sends ${callSize} characters, more than ${CALL_BUDGET}.`);
      // The agent was told the form: the system prompt on the first call holds it.
      const prompt = sent.messages[0].content;
      for (const line of [
        "TAKES: kind words taken, comma separated, or none",
        "DECLINES: kind words declined, or none",
        "CONDITIONS: one sentence, or none",
        // T6 (qa/t6/results, 2026-12-09): models wrote "standard copy" or the label on these
        // lines, and reworded rules in the third person.
        "Put each kind asked in exactly one of the first two lines, by its kind word only, not its size or label: \"standard copy (Landing page copy)\" is copy.",
        `Quote a rule that makes you decline or add a condition word for word, in quotation marks, as ${MemberRules.shortName(MEMBER)} wrote it.`,
        // The agent judges the label against the rules itself; its quotes carry no label.
        "website_quote_work for each named kind",
        "Judge each package yourself: what work does its label describe, and does any working rule exclude it? Go by what the work is, not by single words.",
        // A rule that leaves work out does not say who does it, and a rule that sets a term stays a
        // condition: "so the text must come from you" stood beside the member who had taken it.
        `A rule that sets a term, such as when ${MemberRules.shortName(MEMBER)} starts or how payment goes, is a condition. A rule that neither excludes a package named nor sets a term stays out of your answer.`,
        "Assume the caller has others for all work and material the request does not name: never mention any of it, except in a rule that sets a term.",
        // What the owner does not take, and every rule that applies, are for an ordinary question.
        `with no TAKES, DECLINES or CONDITIONS lines. If it asks whether ${MemberRules.shortName(MEMBER)} can take work, apply`,
      ]) {
        assert.ok(prompt.includes(line), `${where}: the system prompt lacks "${line}".`);
      }
    }
    assert.deepEqual(ReplyForm.parseRequest(request), {deadline: deadline, packages: [{size: size, kind: item.id, label: "Landing page for a bakery"}]});
  }

  /**
   * A request that names several packages, in the multi-package form of docs/08 section 1,
   * where one is taken and one is declined with the owner's rule quoted. The reply makes
   * every call at once, and the answer follows: two model calls.
   *
   * What is declined depends on the member: a kind they do not take, a size below their
   * minimum hours, or work a working rule rules out. The scripted answer quotes the rule
   * when there is one, and the test checks that it is one of the member's rules, as written.
   */
  static async testSeveralPackagesOneTakenOneDeclined() {
    const taken = MemberSiteTest.quotable();
    const notOffered = MemberRules.PACKAGE_IDS.find((id) => !MEMBER.packages.some((own) => own.id === id));
    // The declined package, and the rule that declines it, for the sample members. A member
    // without an entry here has the declined kind a kind they do not take, and no rule.
    const scenarios = {
      mina: {kind: "copy", size: "standard", label: "Product descriptions", rule: "I don't write copy.", takenKind: "design"},
      tomas: {kind: "design", size: "small", label: "Small banner", rule: "I take projects of 20 hours or more.", takenKind: "frontend"},
      aiko: {kind: "translation", size: "standard", label: "Legal contract translation", rule: "I don't translate legal or medical text.", takenKind: "copy"},
    };
    const scenario = scenarios[MEMBER.handle] || {kind: notOffered, size: "standard", label: "Poster", rule: null, takenKind: taken.id};
    const takenPick = MEMBER.packages.find((own) => own.id === scenario.takenKind);
    const takenSize = takenPick.hours.standard >= MEMBER.minHours ? "standard" : "large";
    if (scenario.rule !== null) {
      assert.ok(MEMBER.workingRules.includes(scenario.rule), `This test's rule "${scenario.rule}" is not one of ${MEMBER.handle}'s working rules.`);
    }
    const deadline = Harness.plusDays(TODAY, 14);
    const request = MemberSiteTest.callerRequest([
      {size: takenSize, kind: takenPick.id, label: takenPick.label},
      {size: scenario.size, kind: scenario.kind, label: scenario.label},
    ], deadline);
    assert.ok(request.length <= 140, `${request.length} characters: ${request}`);
    const asked = ReplyForm.parseRequest(request);
    assert.deepEqual(asked.packages.map((item) => item.kind), [takenPick.id, scenario.kind]);
    // The quotes the first reply asks for: every named kind that is one of the member's, with
    // no label, as the instructions say.
    const takenArgs = {packageId: takenPick.id, size: takenSize, deadline: deadline};
    const calls = [{tool: "website_get_profile", arguments: {}}, {tool: "website_quote_work", arguments: takenArgs}];
    const quotes = [await Harness.result("quote_work", takenArgs)];
    assert.equal(quotes[0].ok, true, quotes[0].reason);
    if (MEMBER.packages.some((own) => own.id === scenario.kind)) {
      const declinedArgs = {packageId: scenario.kind, size: scenario.size, deadline: deadline};
      calls.push({tool: "website_quote_work", arguments: declinedArgs});
      quotes.push(await Harness.result("quote_work", declinedArgs));
    }
    const why = scenario.rule === null ? "That is not one of my packages." : `My rule is "${scenario.rule}"`;
    const reply = MemberSiteTest.answer(takenPick.id, scenario.kind, "none", `${why} I can take ${takenPick.id} for ${quotes[0].priceDisplay}.`);
    for (const isTop of [true, false]) {
      const {model, text} = await MemberSiteTest.runRequest([{calls: calls}, {text: reply}], request, isTop);
      assert.equal(model.calls.length, 2, `${isTop}: two model calls.`);
      const read = ReplyForm.parseAnswer(text, [takenPick.id, scenario.kind]);
      assert.equal(read.ok, true, read.problem);
      assert.deepEqual([read.takes, read.declines], [[takenPick.id], [scenario.kind]]);
      assert.equal(read.conditions, "none");
      assert.ok(ReplyForm.sentenceCount(read.rest) <= 3);
      if (scenario.rule !== null) {
        assert.ok(read.rest.includes(`"${scenario.rule}"`), "The answer does not quote the rule as written.");
      }
      assert.deepEqual(ReplyForm.mismatches(text, quotes, MEMBER.workingRules), []);
      // Every receipt succeeded, and a declined package the member's own site refuses, such
      // as a size below the minimum hours, says so on the result.
      const receipts = model.toolResults(1);
      assert.equal(receipts.length, calls.length);
      for (const receipt of receipts) {
        assert.equal(receipt.status, "succeeded", JSON.stringify(receipt));
      }
    }
    if (MEMBER.handle === "tomas") {
      assert.equal(quotes[1].ok, false);
      assert.equal(quotes[1].field, "size");
    }
    // Aiko's quote for the legal text says nothing of it: her agent declines it by reading her
    // rule, and only a caller that passes the label meets the refusal of her word list.
    if (MEMBER.handle === "aiko") {
      assert.equal(quotes[1].ok, true, quotes[1].reason);
      const shared = (await Harness.bridgeDefinitions()).get("quote_work");
      const floor = await shared.execute({packageId: scenario.kind, size: scenario.size, deadline: deadline, label: scenario.label});
      assert.deepEqual([floor.ok, floor.field, floor.rule], [false, "label", scenario.rule]);
      assert.ok(floor.reason.includes(`"${scenario.rule}"`), floor.reason);
    }
  }

  /**
   * No tool result tells the member's agent whether a working rule rules a package out: the
   * profile gives the rules as written and never the word lists (labelRules), and an agent
   * that passes a label all the same gets the runtime's error, not the site's refusal. The
   * labels here are ones this member's word lists refuse, when it has any.
   */
  static async testAgentIsNeverToldTheOutcome() {
    const pick = MemberSiteTest.quotable();
    const entries = MEMBER.labelRules || [];
    const labels = entries.flatMap((entry) => entry.kinds.flatMap((kind) => entry.words.map((word) => ({packageId: kind, size: "standard", label: `Our ${word} page`}))));
    const calls = labels.length ? labels : [{packageId: pick.id, size: pick.size, label: "Privacy notice in Japanese"}];
    const {model} = await MemberSiteTest.runRequest([
      {calls: [{tool: "website_get_profile", arguments: {}}, ...calls.map((args) => ({tool: "website_quote_work", arguments: args}))]},
      {calls: calls.map(({label, ...args}) => ({tool: "website_quote_work", arguments: args}))},
      {text: MemberSiteTest.answer(pick.id, "none", "none", "")},
    ], MemberSiteTest.deskRequest(pick.id, pick.size, "Privacy notice in Japanese", null));
    const quoteTool = model.calls[0].tools.find((tool) => tool.function.name === "website_quote_work");
    assert.deepEqual(Object.keys(quoteTool.function.parameters.properties).sort(), ["deadline", "hours", "notBefore", "packageId", "size"]);
    const told = model.calls.at(-1).messages.filter((message) => message.role === "tool").map((message) => message.content);
    assert.equal(told.length, 1 + 2 * calls.length);
    const profile = JSON.parse(told[0]).result;
    assert.deepEqual(profile.workingRules, MEMBER.workingRules);
    assert.ok(!Object.hasOwn(profile, "labelRules"));
    for (const text of told.slice(1, 1 + calls.length)) {
      assert.match(text, /Unexpected arguments\.label/);
    }
    for (const text of told.slice(1 + calls.length)) {
      assert.equal(JSON.parse(text).status, "succeeded", text);
      assert.doesNotMatch(text, /"field":"label"|"rule":|rules out/, text);
    }
    // Nor does anything the agent is sent hold a word list.
    for (const entry of entries) {
      assert.ok(!JSON.stringify(model.calls.at(-1)).includes(JSON.stringify(entry.words).slice(1, -1)));
    }
  }

  /**
   * When the only obstacle is the deadline, the agent takes the package with the condition
   * that the deadline moves to the earliest finish date the quote returned (docs/08
   * section 2). The date is the one in the quote and the one a day-by-day calculation gives;
   * a different date would be rejected by the caller.
   */
  static async testDeadlineOnlyObstacleIsACondition() {
    const pick = MemberSiteTest.quotable();
    // Today is a date the member cannot meet: every member needs at least one working day.
    const args = {packageId: pick.id, size: pick.size, deadline: TODAY};
    const quote = await Harness.result("quote_work", args);
    assert.equal(quote.ok, true, quote.reason);
    assert.equal(quote.feasible, false);
    assert.ok(quote.whyNot);
    const worked = Harness.expectedQuote(MEMBER, args);
    assert.equal(worked.feasible, false);
    assert.equal(quote.earliestFinish.date, worked.finish);
    const rule = MemberSiteTest.weekendRule();
    const condition = `The deadline moves to ${quote.earliestFinish.date}.`;
    const rest = rule === null ? "The quote says that is the earliest finish." : `That is the earliest finish, and my rule is "${rule}"`;
    const reply = MemberSiteTest.answer(pick.id, "none", condition, rest);
    const request = MemberSiteTest.callerRequest([{size: pick.size, kind: pick.id, label: "Landing page"}], TODAY);
    for (const isTop of [true, false]) {
      const {model, text} = await MemberSiteTest.runRequest([
        {calls: [{tool: "website_get_profile", arguments: {}}, {tool: "website_quote_work", arguments: args}]},
        {text: reply},
      ], request, isTop);
      assert.equal(model.calls.length, 2);
      const read = ReplyForm.parseAnswer(text, [pick.id]);
      assert.equal(read.ok, true, read.problem);
      assert.deepEqual([read.takes, read.declines], [[pick.id], []]);
      assert.ok(read.conditions.includes(model.toolResults(1)[1].result.earliestFinish.date), read.conditions);
      assert.deepEqual(ReplyForm.mismatches(text, [quote], MEMBER.workingRules), []);
      if (rule !== null) {
        assert.ok(read.rest.includes(`"${rule}"`));
      }
    }
    // The check that goes with it: an answer with another date is caught.
    const other = Harness.plusDays(quote.earliestFinish.date, 2);
    const wrong = reply.replace(quote.earliestFinish.date, other);
    assert.deepEqual(ReplyForm.mismatches(wrong, [quote], MEMBER.workingRules), [`date ${other}`]);
  }

  /**
   * Two packages the member takes run one after the other: the agent quotes the later one
   * again with notBefore set to the previous quote's nextStart, so the deadline condition
   * names the date the whole job ends. That takes a third model call.
   */
  static async testChainedPackagesUseNotBefore(t) {
    const first = MemberSiteTest.quotable();
    const second = first && MemberSiteTest.quotable([first.id]);
    if (!second) {
      t.diagnostic(`${MEMBER.handle} takes one kind of work, so there is nothing to chain.`);
      return;
    }
    const firstArgs = {packageId: first.id, size: first.size, deadline: TODAY};
    const secondArgs = {packageId: second.id, size: second.size, deadline: TODAY};
    const quoteA = await Harness.result("quote_work", firstArgs);
    const alone = await Harness.result("quote_work", secondArgs);
    const chainedArgs = Object.assign({}, secondArgs, {notBefore: quoteA.nextStart.date});
    const chained = await Harness.result("quote_work", chainedArgs);
    // The chained quote starts after the first ends, and its finish is the day-by-day one.
    assert.ok(chained.start.date >= quoteA.nextStart.date);
    assert.equal(chained.earliestFinish.date, Harness.expectedQuote(MEMBER, chainedArgs).finish);
    assert.ok(chained.earliestFinish.date > alone.earliestFinish.date, "Quoting the second alone would give an earlier date than the job needs.");
    assert.equal(chained.notBefore.date, quoteA.nextStart.date);
    const reply = MemberSiteTest.answer(`${first.id}, ${second.id}`, "none", `The deadline moves to ${chained.earliestFinish.date}.`, "The two run one after the other.");
    const request = MemberSiteTest.callerRequest([
      {size: first.size, kind: first.id, label: "Landing page design"},
      {size: second.size, kind: second.id, label: "Landing page build"},
    ], TODAY);
    for (const isTop of [true, false]) {
      const {model, text} = await MemberSiteTest.runRequest([
        {calls: [{tool: "website_get_profile", arguments: {}}, {tool: "website_quote_work", arguments: firstArgs}, {tool: "website_quote_work", arguments: secondArgs}]},
        {calls: [{tool: "website_quote_work", arguments: chainedArgs}]},
        {text: reply},
      ], request, isTop);
      assert.equal(model.calls.length, 3);
      const receipt = model.toolResults(2).at(-1);
      assert.equal(receipt.status, "succeeded");
      assert.deepEqual(receipt.result, chained);
      const read = ReplyForm.parseAnswer(text, [first.id, second.id]);
      assert.equal(read.ok, true, read.problem);
      assert.deepEqual(read.takes, [first.id, second.id]);
      assert.deepEqual(ReplyForm.mismatches(text, [quoteA, chained], MEMBER.workingRules), []);
    }
  }

  /**
   * A visitor who types a question on the member's own page, even one that begins "Can you
   * take", gets an ordinary answer: the three lines are for a request in the caller's form
   * only. The agent tells them apart by the form, which the instructions spell out and
   * this test applies to the page's own sample questions and to near misses.
   */
  static async testDirectVisitorGetsAnOrdinaryAnswer() {
    const loaded = await Harness.load();
    const instructions = loaded.network.getAgentSpec(loaded.network.findFrontMan()).instructions;
    for (const part of [
      "A caller's request is one sentence that starts \"Can you take\"",
      "names each package as a size and a kind with a label in brackets",
      "ends with \"due\" and a year-month-day date or \"with no deadline\"",
      "Anything else, such as a question typed on",
      "is an ordinary question: answer in plain sentences, with no TAKES, DECLINES or CONDITIONS lines.",
      "or when its quote has ok false.",
      "- A quote with feasible false is not a refusal: take the package",
    ]) {
      assert.ok(instructions.includes(part), `The instructions lack "${part}".`);
    }
    // The form, applied: the desk's sentences are requests; nothing a visitor types here is.
    const item = MEMBER.packages[0];
    const due = Harness.plusDays(TODAY, 14);
    assert.notEqual(ReplyForm.parseRequest(MemberSiteTest.deskRequest(item.id, "standard", "Landing page", due)), null);
    assert.notEqual(ReplyForm.parseRequest(MemberSiteTest.deskRequest(item.id, "standard", "Landing page", null)), null);
    const visitor = [
      ...loaded.config.metadata.sample_queries,
      `Can you take a standard ${item.id} package due next week?`,
      `Can you take a ${item.id} project?`,
      `Can you take a standard ${item.id} package (Landing page)?`,
      `Hi! Can you take a standard ${item.id} package (Landing page) due ${due}? Thanks`,
      `What do you charge for a standard ${item.id} package?`,
    ];
    for (const text of visitor) {
      assert.equal(ReplyForm.parseRequest(text), null, text);
    }
    // One such question on the page: two model calls, and a plain answer, not the lines.
    const name = MemberRules.shortName(MEMBER);
    const args = {packageId: item.id, size: "standard"};
    const quote = await Harness.result("quote_work", args);
    const request = `What do you charge for a standard ${item.id} package?`;
    const reply = `${name}'s standard ${item.label.toLowerCase()} package is ${quote.hours} hours, ${quote.priceDisplay}. The earliest finish is ${quote.earliestFinish.date}.`;
    const {model, text} = await MemberSiteTest.runRequest([
      {calls: [{tool: "website_get_profile", arguments: {}}, {tool: "website_quote_work", arguments: args}]},
      {text: reply},
    ], request);
    assert.equal(model.calls.length, 2);
    assert.equal(text, reply);
    assert.equal(ReplyForm.parseAnswer(text, [item.id]).ok, false, "A plain answer is not in the caller's form.");
    assert.deepEqual(ReplyForm.mismatches(text, [quote], MEMBER.workingRules), []);
  }

  /**
   * How a date is written is one thing from the request to the answer. The request gives the
   * due date as the instructions describe it and as quote_work takes it; the quote gives it
   * back with its own weekday, written by code, before the agent answers; and the instructions
   * have it copied from there. Told to write no weekday, agents still wrote one, taken from
   * another date of the quote, or fell back to numbers (QA 12/24 on production).
   */
  static async testADateIsCopiedAsTheQuoteWritesIt() {
    const loaded = await Harness.load();
    const instructions = loaded.network.getAgentSpec(loaded.network.findFrontMan()).instructions;
    assert.equal(/no weekday/i.test(instructions), false, "The instructions still forbid the weekday.");
    assert.ok(instructions.includes("- Never work out a date: take it from the request or website_quote_work."));
    assert.ok(instructions.includes("- State no price, hours or date except from quotes: copy each date's display.\n"));
    const item = MemberSiteTest.quotable();
    const written = /\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat), ([A-Z][a-z]{2} \d{1,2}, \d{4})\b/g;
    for (const days of [3, 60, 61, 62, 63, 64, 65, 66]) {
      const due = Harness.plusDays(TODAY, days);
      const request = MemberSiteTest.deskRequest(item.id, item.size, "Landing page", due);
      assert.ok(request.endsWith(` due ${due}?`));
      const args = {packageId: item.id, size: item.size, deadline: /due (\d{4}-\d{2}-\d{2})\?$/.exec(request)[1]};
      const {model} = await MemberSiteTest.runRequest([
        {calls: [{tool: "website_get_profile", arguments: {}}, {tool: "website_quote_work", arguments: args}]},
        {text: "TAKES: none"},
      ], request);
      const quote = await Harness.result("quote_work", args);
      // Every date the quote gives has the field the instructions name, and the deadline's is
      // the request's own date.
      assert.deepEqual(quote.deadline, {date: due, display: MemberRules.formatDate(due)});
      for (const name of ["start", "earliestFinish", "today"]) {
        assert.equal(quote[name].display, MemberRules.formatDate(quote[name].date), name);
      }
      // Not this one: the agent states a date by its display, and gave it as the work's start.
      assert.deepEqual(quote.nextStart, {date: MemberRules.addDays(quote.earliestFinish.date, 1), use: MemberActions.NEXT_START_USE});
      assert.equal(quote.priceIsFor, `finishing ${quote.feasible ? `by the deadline, ${quote.deadline.display}` : `on the earliest finish date, ${quote.earliestFinish.display}`}`);
      // The agent has it before it writes, with no other day's name beside that date.
      const seen = JSON.stringify(model.calls[1].messages.filter((message) => message.role === "tool"));
      assert.ok(seen.includes(quote.deadline.display), seen);
      const dates = [...seen.matchAll(written)];
      assert.ok(dates.length >= 4, seen);
      for (const [whole, day, rest] of dates) {
        assert.equal(day, MemberRules.DAY_NAMES[new Date(`${rest} UTC`).getUTCDay()], whole);
      }
      // Copied, either way, it is the site's own.
      for (const date of [quote.deadline.display, due]) {
        assert.deepEqual(ReplyForm.mismatches(`Finished by ${date}.`, [quote], MEMBER.workingRules), []);
      }
    }
  }

  /**
   * A sample member's agent says the person is invented when asked whether they are real
   * or can be hired, and only then, so the caller's answer cards do not each repeat it
   * (Guild Street's page says it once, at its foot). A real member's agent has no such line.
   */
  static async testSampleRuleOnlyWhenAsked() {
    const loaded = await Harness.load();
    const instructions = loaded.network.getAgentSpec(loaded.network.findFrontMan()).instructions;
    const name = MemberRules.shortName(MEMBER);
    const line = `- ${name} is invented, a sample profile. Say so only when asked if ${name} is real, can be hired or did the listed work.\n`;
    assert.equal(instructions.split(line).length - 1, MEMBER.sample ? 1 : 0);
    assert.equal(/invented|sample profile/i.test(instructions.replace(line, "")), false, "The instructions mention a sample profile elsewhere.");
    assert.equal(/say once/i.test(instructions), false);
  }

  /**
   * The check of an answer finds what it should: a missing line, a kind that was not asked
   * about, a kind in both lines or in neither, and an amount, hours or a date no quote has.
   */
  static async testReplyFormChecks() {
    const good = MemberSiteTest.answer("design, logo", "none", "none", "Fine.");
    assert.equal(ReplyForm.parseAnswer(good, ["design", "logo"]).ok, true);
    assert.equal(ReplyForm.parseAnswer("  takes : design , logo \n DECLINES: NONE\nconditions: none", ["design", "logo"]).ok, true, "Prefixes ignore case and spaces.");
    for (const [text, asked] of [
      ["TAKES: design\nCONDITIONS: none", ["design"]],
      ["TAKES: design\nDECLINES: none\nCONDITIONS: none", ["design", "logo"]],
      ["TAKES: design, logo\nDECLINES: logo\nCONDITIONS: none", ["design", "logo"]],
      ["TAKES: design, poster\nDECLINES: none\nCONDITIONS: none", ["design"]],
      ["TAKES: design\nDECLINES: logo\nCONDITIONS: none", ["design"]],
      ["Sure, I can do that.", ["design"]],
    ]) {
      assert.equal(ReplyForm.parseAnswer(text, asked).ok, false, text);
    }
    const quote = await Harness.result("quote_work", {packageId: MEMBER.packages[0].id, size: "standard", deadline: Harness.plusDays(TODAY, 21)});
    assert.deepEqual(ReplyForm.mismatches(`${quote.priceDisplay}, ${quote.hours} hours, ${quote.earliestFinish.date}.`, [quote], []), []);
    assert.deepEqual(ReplyForm.mismatches(`$${quote.price + 1}, ${quote.hours + 1} hours.`, [quote], []), [`amount ${quote.price + 1}`, `${quote.hours + 1} hours`]);
    // A rule quoted as written is not read as hours or an amount.
    assert.deepEqual(ReplyForm.mismatches('My rule is "I take projects of 20 hours or more."', [quote], ["I take projects of 20 hours or more."]), []);
  }

  /**
   * A working rule read against a label, worked by hand on Sam (labelRules,
   * members/README.md): a label one of the rule's words names is refused for the kinds the
   * rule covers, whatever the size, with the rule as written; any other label, another
   * kind, or no label at all is quoted as before.
   */
  static async testLabelRulesWorkedByHand() {
    const rule = "I don't design for tobacco or gambling.";
    const sam = MemberSiteTest.sam({
      workingRules: [rule, "Two rounds of revisions are included."],
      labelRules: [{rule: rule, kinds: ["design"], words: ["tobacco", "gambling", "online casino"]}],
    });
    const plain = MemberRules.quote(SAM, {packageId: "design", size: "standard", deadline: "2026-12-20"});
    for (const label of ["Tobacco shop landing page", "GAMBLING tips", "Online-casino banner", "Vape & tobacco", "(tobacco)"]) {
      for (const size of ["small", "standard", "large"]) {
        const refused = MemberRules.quote(sam, {packageId: "design", size: size, deadline: "2026-12-20", label: label});
        assert.equal(refused.ok, false, `${label} ${size}`);
        assert.equal(refused.field, "label");
        assert.equal(refused.rule, rule);
      }
    }
    assert.deepEqual(MemberRules.quote(sam, {packageId: "design", size: "standard", label: "Tobacco shop landing page"}), {
      ok: false,
      reason: "Sam's working rule \"I don't design for tobacco or gambling.\" rules out this work: its label names \"tobacco\".",
      field: "label",
      rule: rule,
    });
    // Whole words only, one kind only, and only with a label: every other quote is Sam's
    // plain quote.
    for (const args of [
      {packageId: "design", size: "standard", deadline: "2026-12-20", label: "Tobacconist history site"},
      {packageId: "design", size: "standard", deadline: "2026-12-20", label: "Online shop for casino chairs"},
      {packageId: "design", size: "standard", deadline: "2026-12-20", label: "Landing page design"},
      {packageId: "design", size: "standard", deadline: "2026-12-20"},
      {packageId: "design", size: "standard", deadline: "2026-12-20", label: null},
    ]) {
      assert.deepEqual(MemberRules.quote(sam, args), plain, JSON.stringify(args));
    }
    const logo = MemberRules.quote(sam, {packageId: "logo", size: "standard", label: "Tobacco shop logo"});
    assert.equal(logo.ok, true, logo.reason);
    // The kind comes first: a kind Sam does not take is refused for that.
    assert.equal(MemberRules.quote(sam, {packageId: "copy", size: "standard", label: "Tobacco"}).field, "packageId");
    // A rule read against a label wins over the minimum hours, so the reason is the rule.
    const strict = MemberSiteTest.sam({workingRules: sam.workingRules, labelRules: sam.labelRules, minHours: 20});
    assert.equal(MemberRules.quote(strict, {packageId: "design", size: "small"}).field, "size");
    assert.equal(MemberRules.quote(strict, {packageId: "design", size: "small", label: "Gambling"}).field, "label");
    assert.deepEqual(MemberRules.labelRule(sam, "design", "An online casino"), {rule: rule, word: "online casino"});
    assert.equal(MemberRules.labelRule(SAM, "design", "Tobacco"), null, "No labelRules, no refusal.");
  }

  /**
   * This member's own labelRules, if any: each rule is one of the working rules as
   * written, and each word, written as a label, is refused for every kind the rule covers
   * by the quote_work callers read through the bridge. A sample member's site refuses the
   * demo's privacy notice to a caller exactly when the rule covers translation.
   */
  static async testThisMembersLabelRules(t) {
    const rules = MEMBER.labelRules || [];
    if (!rules.length) {
      t.diagnostic(`${MEMBER.handle} has no labelRules.`);
    }
    const shared = (await Harness.bridgeDefinitions()).get("quote_work");
    const read = async (args) => {
      validateData(shared.inputSchema, args);
      return shared.execute(args);
    };
    for (const entry of rules) {
      assert.ok(MEMBER.workingRules.includes(entry.rule), `${entry.rule} is not one of the working rules.`);
      for (const kind of entry.kinds) {
        const item = MEMBER.packages.find((own) => own.id === kind);
        assert.ok(item, `${kind} is not one of ${MEMBER.handle}'s packages.`);
        for (const word of entry.words) {
          const args = {packageId: kind, size: "standard", label: `Our ${word} page`};
          const result = await read(args);
          assert.deepEqual([result.ok, result.field, result.rule], [false, "label", entry.rule], JSON.stringify(args));
        }
      }
    }
    const coversTranslation = rules.some((entry) => entry.kinds.includes("translation") && entry.words.includes("privacy"));
    if (MEMBER.packages.some((own) => own.id === "translation")) {
      const demo = await read({packageId: "translation", size: "small", label: "Privacy notice in Japanese"});
      assert.equal(demo.ok, !coversTranslation, demo.reason);
    }
    if (MEMBER.handle === "aiko") {
      assert.equal(coversTranslation, true, "Aiko's rule about legal text must cover the demo's privacy notice.");
      // Her copy package is not covered: a privacy notice to be written is not translation.
      const copy = await read({packageId: "copy", size: "standard", label: "Privacy notice copy"});
      assert.equal(copy.ok, true, copy.reason);
    }
  }

  /**
   * The rules' notBefore against a day-by-day calculation: for every date from the day
   * before today to three weeks on, the quote starts on the first working day on or after
   * the later of that date and the member's own start, and finishes as the second way says.
   */
  static async testNotBeforeMatchesADayByDayCalculation() {
    const pick = MemberSiteTest.quotable();
    for (let offset = -1; offset <= 21; offset += 1) {
      const notBefore = Harness.plusDays(TODAY, offset);
      const args = {packageId: pick.id, size: pick.size, deadline: Harness.plusDays(TODAY, 60), notBefore: notBefore};
      const quote = await Harness.result("quote_work", args);
      const worked = Harness.expectedQuote(MEMBER, args);
      assert.equal(quote.start.date, worked.start, notBefore);
      assert.equal(quote.earliestFinish.date, worked.finish, notBefore);
      assert.equal(quote.price, worked.price, notBefore);
      assert.equal(quote.nextStart.date, Harness.plusDays(worked.finish, 1), notBefore);
      assert.deepEqual(quote.notBefore, MemberRules.day(notBefore));
    }
  }

  /**
   * notBefore worked out by hand for Sam (docs/08 section 4). Today is Tue, Dec 1. Sam
   * can start on Tue, Dec 8, and does 4 hours on each working day Mon–Fri.
   */
  static async testNotBeforeWorkedByHand() {
    // A standard web design package is 16 hours: 4 working days, Dec 8 to Fri Dec 11. The
    // next package can start the day after: Sat Dec 12.
    const design = MemberRules.quote(SAM, {packageId: "design", size: "standard", deadline: "2026-12-18"});
    assert.equal(design.notBefore, null);
    assert.deepEqual(design.earliestFinish, {date: "2026-12-11", display: "Fri, Dec 11, 2026"});
    assert.deepEqual(design.nextStart, {date: "2026-12-12", display: "Sat, Dec 12, 2026"});
    // A standard logo design package is 8 hours: 2 days. After the design it starts on the
    // first working day on or after Sat Dec 12: Mon Dec 14, and finishes Tue Dec 15.
    // 8 x $70 = $560. Dec 18 is 17 days away: no rush, and the deadline is met.
    const logo = MemberRules.quote(SAM, {packageId: "logo", size: "standard", deadline: "2026-12-18", notBefore: design.nextStart.date});
    assert.equal(logo.ok, true, logo.reason);
    assert.deepEqual(logo.notBefore, {date: "2026-12-12", display: "Sat, Dec 12, 2026"});
    assert.deepEqual(logo.start, {date: "2026-12-14", display: "Mon, Dec 14, 2026"});
    assert.equal(logo.daysNeeded, 2);
    assert.deepEqual(logo.earliestFinish, {date: "2026-12-15", display: "Tue, Dec 15, 2026"});
    assert.deepEqual(logo.nextStart, {date: "2026-12-16", display: "Wed, Dec 16, 2026"});
    assert.equal(logo.feasible, true);
    assert.equal(logo.rush, false);
    assert.equal(logo.price, 560);
    // By hours it is the same: 16 hours from Mon Dec 14 is Dec 14 to Thu Dec 17.
    const byHours = MemberRules.quote(SAM, {packageId: "design", hours: 16, notBefore: "2026-12-12"});
    assert.deepEqual([byHours.start.date, byHours.daysNeeded, byHours.earliestFinish.date], ["2026-12-14", 4, "2026-12-17"]);
    // A date that has passed, or comes before the member's own start, changes nothing.
    for (const notBefore of ["2026-11-01", "2026-12-01", "2026-12-03", "2026-12-08"]) {
      const same = MemberRules.quote(SAM, {packageId: "logo", size: "standard", deadline: "2026-12-18", notBefore: notBefore});
      assert.equal(same.start.date, "2026-12-08", notBefore);
      assert.equal(same.earliestFinish.date, "2026-12-09", notBefore);
    }
    // A working day is the start itself: Wed Dec 16, then Thu Dec 17 is the last day.
    const wednesday = MemberRules.quote(SAM, {packageId: "logo", size: "standard", notBefore: "2026-12-16"});
    assert.deepEqual([wednesday.start.date, wednesday.earliestFinish.date, wednesday.deadline], ["2026-12-16", "2026-12-17", null]);
    // After the deadline: Sun Dec 20 means Mon Dec 21, and Fri Dec 18 cannot be met. The
    // price is for finishing on Tue Dec 22, 21 days away: no rush.
    const late = MemberRules.quote(SAM, {packageId: "logo", size: "standard", deadline: "2026-12-18", notBefore: "2026-12-20"});
    assert.equal(late.ok, true, late.reason);
    assert.equal(late.feasible, false);
    assert.equal(late.whyNot, "Sam can start on Mon, Dec 21, 2026, after the deadline, Fri, Dec 18, 2026.");
    assert.equal(late.earliestFinish.date, "2026-12-22");
    assert.equal(late.priceIsFor, "finishing on the earliest finish date, Tue, Dec 22, 2026");
    assert.equal(late.price, 560);
    // A start that leaves the deadline in reach but not by the finish: from Thu Dec 17, two
    // days end on Fri Dec 18, which meets a deadline of Dec 18, and Thu Dec 18 minus a day does not.
    assert.equal(MemberRules.quote(SAM, {packageId: "logo", size: "standard", deadline: "2026-12-18", notBefore: "2026-12-17"}).feasible, true);
    assert.equal(MemberRules.quote(SAM, {packageId: "logo", size: "standard", deadline: "2026-12-17", notBefore: "2026-12-17"}).feasible, false);
    // Not a date: refused on notBefore, and null means not given.
    for (const notBefore of ["2026-02-30", "", "next week", 12]) {
      assert.deepEqual(MemberRules.quote(SAM, {packageId: "logo", size: "standard", notBefore: notBefore}), {ok: false, reason: "Give notBefore as a date, YYYY-MM-DD.", field: "notBefore"}, String(notBefore));
    }
    assert.equal(MemberRules.quote(SAM, {packageId: "logo", size: "standard", notBefore: null}).start.date, "2026-12-08");
    // Another refusal still comes first for the field it is about.
    assert.equal(MemberRules.quote(SAM, {packageId: "copy", size: "standard", notBefore: "2026-02-30"}).field, "packageId");
  }

  /**
   * The reads leave the page as it was and move no focus.
   */
  static async testReadsLeaveThePage() {
    const before = document.snapshot();
    const item = MEMBER.packages[0];
    await Harness.result("get_profile", {});
    await Harness.result("get_availability", {hours: 10});
    await Harness.result("quote_work", {packageId: item.id, hours: Math.max(MEMBER.minHours, 10), deadline: Harness.plusDays(TODAY, 30)});
    await Harness.result("quote_work", {packageId: item.id, size: "large"});
    assert.deepEqual(document.snapshot(), before);
    for (const element of document.elements.values()) {
      assert.notEqual(element.focused, true, `A read focused ${element.tag}.`);
    }
  }

  /**
   * The page shows this member's data file: name, sample note, headline, roles and skills,
   * rate, working rules as written, packages, portfolio and the agent's files.
   */
  static async testPageShowsTheData() {
    const html = PAGE_HTML;
    const has = (text) => html.includes(Harness.escapeHtml(text));
    const words = html.replace(/<[^>]*>/g, "");
    for (const text of [MEMBER.name, MEMBER.headline, MEMBER.location, MemberRules.rateText(MEMBER), MemberRules.weekText(MEMBER)]) {
      assert.ok(has(text), `The page does not show "${text}".`);
    }
    // the headline in the member's own words, with nothing in it but what holds a hyphenated word whole
    const headline = /<p class="headline">(.*)<\/p>/.exec(html)[1];
    assert.equal(headline.replace(/<span class="whole-word">([^<\s]+-[^<\s]+)<\/span>/g, "$1"), Harness.escapeHtml(MEMBER.headline));
    for (const text of [...MEMBER.roles, ...MEMBER.skills, ...MEMBER.workingRules, ...MEMBER.languages]) {
      assert.ok(has(text), `The page does not show "${text}".`);
    }
    for (const item of MEMBER.packages) {
      assert.ok(html.includes(`<option value="${item.id}">${Harness.escapeHtml(item.label)}</option>`), `The quote form has no ${item.id}.`);
      assert.ok(words.includes(Harness.escapeHtml(MemberRules.sizesText(item))), `The page does not show the hours by size for ${item.id}.`);
    }
    // A package that starts after other kinds of work says which, under the package.
    const after = MEMBER.packages.map((item) => MemberRules.startsAfterText(item)).filter((text) => text);
    for (const text of after) {
      assert.ok(html.includes(`<span class="package-after">${Harness.escapeHtml(text)}</span>`), `The page does not show "${text}".`);
    }
    assert.equal((html.match(/class="package-after"/g) || []).length, after.length);
    assert.equal(MemberRules.startsAfterText({startsAfter: ["design"]}), "Starts after: Design");
    assert.equal(MemberRules.startsAfterText({startsAfter: ["design", "copy"]}), "Starts after: Design and Copywriting");
    assert.equal(MemberRules.startsAfterText({}), "");
    // The size choices start with the first package's own hours, on the standard size.
    const first = MEMBER.packages[0];
    for (const size of MemberRules.SIZES) {
      const selected = size === "standard" ? " selected" : "";
      assert.ok(html.includes(`<option value="${size}"${selected}>${Harness.escapeHtml(MemberRules.sizeOptionText(first, size))}</option>`), `The quote form has no ${size} size.`);
    }
    // An item with a url is a link; one without is plain text, never a made-up link.
    for (const item of MEMBER.portfolio) {
      if (item.url === undefined) {
        assert.ok(html.includes(`<li>${Harness.escapeHtml(item.title)}</li>`), `The page has no plain item "${item.title}".`);
        assert.ok(!html.includes(`>${Harness.escapeHtml(item.title)}</a>`), `The page links "${item.title}" without a url.`);
      } else {
        assert.ok(html.includes(`<a href="${Harness.escapeHtml(item.url)}">${Harness.escapeHtml(item.title)}</a>`), `The page has no link to ${item.url}.`);
      }
    }
    // A sample profile has no portfolio link: its work is invented.
    if (MEMBER.sample) {
      assert.ok(MEMBER.portfolio.every((item) => item.url === undefined), "A sample profile links to portfolio work.");
      assert.ok(!/example\.com/.test(html), "A sample page names example.com.");
    }
    if (MemberRules.hasRush(MEMBER)) {
      assert.ok(has(MemberRules.rushText(MEMBER)));
    }
    // A sample profile says so once, in plain words under the name, and nowhere else: no
    // "Sample" badge. A real member's page does not say it at all.
    const note = "This is a sample profile made up to show how Guild Street works. The name, rates, rules and portfolio are invented, and no one has hired this person.";
    assert.equal(html.split(note).length - 1, MEMBER.sample ? 1 : 0);
    assert.equal(/sample-mark|>Sample</.test(html), false);
    assert.equal((html.match(/invented/g) || []).length, MEMBER.sample ? 1 : 0);
    if (MEMBER.sample) {
      const who = html.slice(html.indexOf('<div class="profile-id">'));
      assert.match(who, /^<div class="profile-id">\s*<p class="headline">.*<\/p>\s*<div class="front-notes">\s*<p class="sample-note">/, "The sample note is not under what the member does.");
      for (const later of ['class="terms"', 'id="packages-heading"', 'id="assistant"', 'id="portfolio-heading"', 'id="quote"']) {
        assert.ok(html.indexOf(note) < html.indexOf(later), `The sample note comes after ${later}.`);
      }
    }
    assert.ok(html.includes("made with Guild Street"));
    // No third-party scripts, styles or fonts: every src and href is on this site, a
    // fragment or a portfolio link.
    const portfolio = new Set(MEMBER.portfolio.filter((item) => item.url !== undefined).map((item) => Harness.escapeHtml(item.url)));
    for (const match of html.matchAll(/\s(?:src|href)="([^"]*)"/g)) {
      const url = match[1];
      assert.ok(!/^(https?:)?\/\//.test(url) || portfolio.has(url), `The page loads or links ${url}.`);
    }
  }

  /**
   * The page works out the start date from today, as get_availability does.
   */
  static async testPageShowsTheStart() {
    const start = Harness.expectedSchedule(MEMBER, 1).start;
    const expected = start === TODAY
      ? `Can start today, ${MemberSiteTest.display(start)}`
      : `Can start ${MemberSiteTest.display(start)}`;
    assert.equal(document.getElementById("availability-start").textContent, expected);
    assert.equal(document.getElementById("quote-deadline").min, TODAY);
  }

  /**
   * The sign's room, in art pixels, as page.js works it out (HouseFront.fit()): from the
   * picture's middle to the wall's edge, for phones of 320 to 430 CSS pixels, and for wider
   * windows (a tablet at 3 CSS pixels to an art pixel, a laptop at 2).
   */
  static SIGN_ROOMS = {"320 at 1.5": 97, "360 at 2": 81, "390 at 2": 88, "414 at 2": 94, "430 at 2": 98, "768 at 3, wide": 119, "1440 at 2, wide": 351};

  /**
   * Pre-deploy QA 12/22, F1: at the public addresses, which are longer than the local ones, the
   * name and the address ran off the sign on a phone. The sign's layout is worked out in art
   * pixels: for this member's public address, addresses a downloaded shop may be served from and
   * a name of any length, the board stays in its room, the address is there to its last letter,
   * and it is cut only after a dot or a hyphen while its parts fit a line.
   */
  static async testSignHoldsAnyAddress() {
    const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");
    // the numbers the layout counts with are the style sheet's
    assert.ok(styles.includes(`min-width: calc((var(--lw) + ${HouseFront.RIM} + 2 * var(--pad, ${HouseFront.PAD.wide})) * var(--u));`));
    assert.ok(styles.includes(`left: calc(var(--pad, ${HouseFront.PAD.wide}) * var(--u));`));
    const own = `${MEMBER.handle}.guildstreet.site`;
    const forty = "noor-haddad-translation-studio.pages.dev";
    assert.equal(forty.length, 40);
    const oneWord = `${"bartholomewfeatherstonehaughtranslationsandeditorialwork".slice(0, 56)}.vercel.app`;
    const addresses = [own, "tomas.guildstreet.site", "noorhaddad-shop.vercel.app", forty, oneWord, "noorhaddad.github.io/portfolio-shop", "localhost:8087/shops/noor", "localhost:8081", "[::1]:8083", "192.168.100.101:18081", "only in this browser"];
    const names = [MEMBER.name, "Noor Haddad", "Bartholomew Featherstonehaugh", "Studio 54 & Co.", "Aleksandrina-Konstantinova Papadopoulou-Wolfeschlegel"];
    for (const [phone, room] of Object.entries(MemberSiteTest.SIGN_ROOMS)) {
      const wide = phone.endsWith("wide");
      const pad = wide ? HouseFront.PAD.wide : HouseFront.PAD.phone;
      for (const address of addresses) {
        for (const name of names) {
          for (const trade of [true, false]) {
            const at = `${name} at ${address}, ${phone}`;
            const laid = HouseFront.lay(name, address, room, trade, pad);
            assert.ok(Number.isInteger(laid.width) && laid.width <= room, `${at}: the board is ${laid.width} of ${room}`);
            // the address: every letter, in order, inside the plate
            assert.equal(laid.address.lines.join(""), address, at);
            assert.equal(laid.address.on.length, PlankLetters.rowsFor(address).on.length, `${at}: pixels are missing`);
            assert.ok(laid.address.on.every(([x]) => x >= 0 && x + 1 + HouseFront.RIM + 2 * pad + HouseFront.BOARD < room), `${at}: off the plate`);
            // the name: inside the board, beside the trade's picture
            assert.ok(laid.name, at);
            assert.ok(laid.name.width + 1 + (trade ? HouseFront.TRADE : 0) + HouseFront.BOARD <= room, `${at}: the name is off the board`);
          }
        }
      }
      assert.equal(HouseFront.lay(MEMBER.name, own, room, true, pad).address.broken, false, phone);
      assert.equal(HouseFront.lay(MEMBER.name, forty, room, true, pad).address.broken, false, phone);
      if (!wide) {
        assert.equal(HouseFront.lay(MEMBER.name, oneWord, room, true, pad).address.broken, true, phone);
      }
    }
    // p48: a site in a folder has its folder in its address: name.github.io alone is another site
    assert.deepEqual([
      "https://mina.guildstreet.site/", "https://name.github.io/shop/", "https://name.github.io/shop/index.html?utm_source=x#quote", "http://localhost:8087/shops/noor/",
    ].map((page) => MemberPage.siteAddress(page)), ["mina.guildstreet.site", "name.github.io/shop", "name.github.io/shop", "localhost:8087/shops/noor"]);
    // the member's own part first, the street's under it; on one line where there is room
    const lines = (address, limit) => PlankLetters.layout(address, limit).lines;
    assert.deepEqual(lines("tomas.guildstreet.site", 65), ["tomas.", "guildstreet.site"]);
    assert.deepEqual(lines("tomas.guildstreet.site", 78), ["tomas.", "guildstreet.site"]);
    assert.deepEqual(lines("tomas.guildstreet.site", 200), ["tomas.guildstreet.site"]);
    assert.deepEqual(lines("noorhaddad-shop.vercel.app", 72), ["noorhaddad-", "shop.vercel.app"]);
    // a wide window: the whole name over the whole public address, one line each, and a board
    // exactly as many art pixels as the wider of the two (it was 105.5 for Mina, sized by the
    // plain text under the lettering)
    const laptop = HouseFront.lay(MEMBER.name, own, 351, true, HouseFront.PAD.wide);
    assert.deepEqual([laptop.name, laptop.address.lines], [HouseFront.rowsFor(MEMBER.name), [own]]);
    assert.equal(laptop.width, HouseFront.BOARD + Math.max(HouseFront.TRADE + HouseFront.rowsFor(MEMBER.name).width + 1, HouseFront.RIM + 2 * HouseFront.PAD.wide + PlankLetters.rowsFor(own).width + 1));
    // a second line starts under the first one's descenders and their undercoat
    assert.ok(PlankLetters.layout("gg.gg", 12).on.some(([, y]) => y === 8) && PlankLetters.LINE === 10);
    // the first name where the whole one is too long, as on the street; none the hands lack
    const word = (name, room) => HouseFront.lay(name, own, room, true).name;
    assert.deepEqual(word("Tomás Rivera", 81), HouseFront.rowsFor("Tomás"));
    assert.equal(word("김하늘 스튜디오", 81), null);
    assert.equal(HouseFront.lay(MEMBER.name, "", 81, true).address, null);
  }

  /**
   * Fill in the quote form and submit it, as a visitor would.
   *
   * :param packageId: The package's value.
   * :param size: The size's value.
   * :param hours: The hours field's text, "" to quote by size.
   * :param deadline: The deadline field's value, "" for none.
   * :param notBefore: The start-no-earlier-than field's value, "" for none.
   * :return: The text the page shows under the form.
   */
  static submitQuote(packageId, size, hours, deadline, notBefore = "") {
    document.getElementById("quote-package").value = packageId;
    document.getElementById("quote-size").value = size;
    document.getElementById("quote-hours").value = hours;
    document.getElementById("quote-deadline").value = deadline;
    document.getElementById("quote-notbefore").value = notBefore;
    document.getElementById("quote-form").dispatch("submit");
    return Harness.text(document.getElementById("quote-result"));
  }

  /**
   * The size choices show the chosen package's own hours, start on the standard size, and
   * keep the visitor's size when the kind of work changes.
   */
  static async testSizeChoicesFollowThePackage() {
    const packageField = document.getElementById("quote-package");
    const sizeField = document.getElementById("quote-size");
    assert.equal(packageField.value, MEMBER.packages[0].id);
    assert.equal(sizeField.value, "standard");
    const last = MEMBER.packages[MEMBER.packages.length - 1];
    sizeField.value = "large";
    packageField.value = last.id;
    packageField.dispatch("change");
    const texts = [];
    const values = [];
    for (const option of sizeField.children) {
      texts.push(option.textContent);
      values.push(option.value);
    }
    assert.deepEqual(values, MemberRules.SIZES);
    assert.deepEqual(texts, MemberRules.SIZES.map((size) => MemberRules.sizeOptionText(last, size)));
    assert.equal(sizeField.value, "large");
    sizeField.value = "standard";
  }

  /**
   * The page's quote form shows what quote_work returns for the same input: by size, with
   * hours that replace the size, with no deadline, and a refusal on the field it is about.
   */
  static async testQuoteFormMatchesTheAction() {
    const item = MEMBER.packages.find((own) => own.hours.standard >= MEMBER.minHours) || MEMBER.packages[0];
    const hours = Math.max(MEMBER.minHours, item.hours.small);
    const deadline = Harness.plusDays(TODAY, 28);
    // By size: the hours field is empty, so the member's own hours for the size are used.
    const bySize = await Harness.result("quote_work", {packageId: item.id, size: "standard", deadline: deadline});
    // The agent's nextStart says what it is for, in place of a display; the rest is the same.
    const onPage = MemberPage.page.quote({packageId: item.id, size: "standard", deadline: deadline});
    assert.deepEqual({...onPage, nextStart: onPage.nextStart.date}, {...bySize, nextStart: bySize.nextStart.date});
    let shown = MemberSiteTest.submitQuote(item.id, "standard", "", deadline);
    for (const part of [bySize.priceDisplay, bySize.priceBasis, bySize.start.display, bySize.earliestFinish.display, `Working days ${bySize.daysNeeded}`, `Hours ${bySize.hours}, ${bySize.hoursFrom}`]) {
      assert.ok(shown.includes(part), `The form shows "${shown}", without "${part}".`);
    }
    assert.ok(shown.includes(bySize.feasible ? `This can be done by ${bySize.deadline.display}.` : bySize.whyNot));
    // Hours replace the size.
    const byHours = await Harness.result("quote_work", {packageId: item.id, hours: hours, deadline: deadline});
    shown = MemberSiteTest.submitQuote(item.id, "large", ` ${hours} `, deadline);
    assert.ok(shown.includes(`${byHours.priceDisplay} (${byHours.priceBasis})`), shown);
    assert.ok(shown.includes(`Hours ${hours}, the hours asked for`), shown);
    // No deadline: the earliest finish.
    const open = await Harness.result("quote_work", {packageId: item.id, size: "standard"});
    shown = MemberSiteTest.submitQuote(item.id, "standard", "", "");
    assert.ok(shown.includes(`With no deadline, the earliest finish is ${open.earliestFinish.display}.`), shown);
    assert.ok(shown.includes(open.priceDisplay), shown);
    // A deadline that cannot be met says why.
    const late = await Harness.result("quote_work", {packageId: item.id, size: "standard", deadline: TODAY});
    if (!late.feasible) {
      assert.ok(MemberSiteTest.submitQuote(item.id, "standard", "", TODAY).includes(late.whyNot));
    }
    // A refusal goes on its field and under the form.
    const sizeField = document.getElementById("quote-size");
    const hoursField = document.getElementById("quote-hours");
    const deadlineField = document.getElementById("quote-deadline");
    const notWhole = MemberRules.quote(MEMBER, {packageId: item.id, hours: 2.5});
    assert.equal(MemberSiteTest.submitQuote(item.id, "standard", "2.5", ""), notWhole.reason);
    assert.equal(hoursField.validationMessage, notWhole.reason);
    if (MEMBER.minHours > 1) {
      const below = await Harness.result("quote_work", {packageId: item.id, hours: MEMBER.minHours - 1, deadline: deadline});
      assert.equal(MemberSiteTest.submitQuote(item.id, "standard", String(MEMBER.minHours - 1), deadline), below.reason);
      assert.equal(hoursField.validationMessage, below.reason);
    }
    // A size below the member's minimum is refused on the size field.
    for (const own of MEMBER.packages) {
      for (const size of MemberRules.SIZES) {
        if (own.hours[size] < MEMBER.minHours) {
          const refused = MemberRules.quote(MEMBER, {packageId: own.id, size: size});
          assert.equal(MemberSiteTest.submitQuote(own.id, size, "", ""), refused.reason);
          assert.equal(sizeField.validationMessage, refused.reason);
        }
      }
    }
    const past = MemberRules.quote(MEMBER, {packageId: item.id, size: "standard", deadline: Harness.plusDays(TODAY, -1)});
    assert.equal(MemberSiteTest.submitQuote(item.id, "standard", "", Harness.plusDays(TODAY, -1)), past.reason);
    assert.equal(deadlineField.validationMessage, past.reason);
    assert.equal(hoursField.validationMessage, "", "An old message stayed on the hours field.");
    assert.equal(sizeField.validationMessage, "", "An old message stayed on the size field.");
    // A good quote clears the messages.
    MemberSiteTest.submitQuote(item.id, "standard", "", deadline);
    assert.equal(deadlineField.validationMessage, "");
    // The start-no-earlier-than field gives the quote's notBefore.
    const notBefore = Harness.plusDays(TODAY, 20);
    const chained = await Harness.result("quote_work", {packageId: item.id, size: "standard", deadline: deadline, notBefore: notBefore});
    shown = MemberSiteTest.submitQuote(item.id, "standard", "", deadline, notBefore);
    for (const part of [chained.priceDisplay, chained.start.display, chained.earliestFinish.display]) {
      assert.ok(shown.includes(part), `The form shows "${shown}", without "${part}".`);
    }
    assert.ok(chained.start.date >= notBefore, "The quote starts before notBefore.");
    const notBeforeField = document.getElementById("quote-notbefore");
    MemberSiteTest.submitQuote(item.id, "standard", "", "", "2026-02-30");
    assert.equal(notBeforeField.validationMessage, "Give notBefore as a date, YYYY-MM-DD.");
    MemberSiteTest.submitQuote(item.id, "standard", "", "", "");
    assert.equal(notBeforeField.validationMessage, "");
  }

  /**
   * List every file under a folder.
   *
   * :param folder: The folder's URL.
   * :return: The files' URLs.
   */
  static async filesUnder(folder) {
    const files = [];
    for (const entry of await readdir(folder, {recursive: true, withFileTypes: true})) {
      if (entry.isFile()) {
        files.push(pathToFileURL(path.join(entry.parentPath || entry.path, entry.name)));
      }
    }
    return files;
  }

  /**
   * Collect every key at any depth of a JSON value.
   *
   * :param value: The value.
   * :param keys: The set to add to.
   * :return: The set.
   */
  static keysOf(value, keys = new Set()) {
    if (Array.isArray(value)) {
      for (const item of value) {
        MemberSiteTest.keysOf(item, keys);
      }
    } else if (value !== null && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        keys.add(key);
        MemberSiteTest.keysOf(item, keys);
      }
    }
    return keys;
  }

  /**
   * Collect every leaf value of a JSON value, and every object that holds an amount of
   * money ({amount, currency}).
   *
   * :param value: The value.
   * :param found: {leaves, money} to add to.
   * :return: found.
   */
  static leavesOf(value, found = {leaves: [], money: []}) {
    if (Array.isArray(value)) {
      for (const item of value) {
        MemberSiteTest.leavesOf(item, found);
      }
    } else if (value !== null && typeof value === "object") {
      if (typeof value.amount === "number" && typeof value.currency === "string") {
        found.money.push(value);
      }
      for (const item of Object.values(value)) {
        MemberSiteTest.leavesOf(item, found);
      }
    } else {
      found.leaves.push(value);
    }
    return found;
  }

  /**
   * Escape text for a regular expression.
   *
   * :param text: The text.
   * :return: The escaped text.
   */
  static escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * No private term reaches sites/: this site's data is exactly its public data file, and
   * no file anywhere under sites/ holds a field or value that only members/private/ has.
   *
   * For each private file it looks for: each key the public data files do not use, as a
   * JSON or JavaScript key; each text value the member's public data does not hold; and
   * each amount of money in the form the pages show it, such as "$1,120". Plain numbers such
   * as a discount percentage are too common to search for: the key check and the data
   * check cover them.
   *
   * :param t: The test context from node:test.
   */
  static async testPrivateTermsStayPrivate(t) {
    const root = MemberSiteTest.ROOT;
    let names = [];
    try {
      names = (await readdir(new URL("members/private/", root))).filter((name) => name.endsWith(".json"));
    } catch (error) {
      t.skip("No members/private/ next to this site, as in a downloaded copy.");
      return;
    }
    // This site's data is the public data file, field for field.
    const own = JSON.parse(await readFile(new URL(`members/data/${MEMBER.handle}.json`, root), "utf8"));
    assert.deepEqual(MEMBER, own);
    const publicKeys = new Set();
    for (const name of await readdir(new URL("members/data/", root))) {
      if (name.endsWith(".json")) {
        MemberSiteTest.keysOf(JSON.parse(await readFile(new URL(`members/data/${name}`, root), "utf8")), publicKeys);
      }
    }
    const needles = [];
    for (const name of names) {
      const terms = JSON.parse(await readFile(new URL(`members/private/${name}`, root), "utf8"));
      let shown = {};
      try {
        shown = JSON.parse(await readFile(new URL(`members/data/${terms.handle}.json`, root), "utf8"));
      } catch (error) {
        shown = {};
      }
      const shownValues = MemberSiteTest.leavesOf(shown);
      const shownTexts = new Set(shownValues.leaves.filter((leaf) => typeof leaf === "string").map((leaf) => leaf.toLowerCase()));
      const shownMoney = new Set(shownValues.money.map((money) => MemberRules.money(money.amount, money.currency)));
      for (const key of MemberSiteTest.keysOf(terms)) {
        if (!publicKeys.has(key)) {
          needles.push({
            what: `the private key "${key}" from members/private/${name}`,
            pattern: new RegExp(`(^|[^\\w$])["']?${MemberSiteTest.escapeRegExp(key)}["']?\\s*:`),
            key: true,
          });
        }
      }
      const found = MemberSiteTest.leavesOf(terms);
      for (const leaf of found.leaves) {
        if (typeof leaf === "string" && leaf.length >= 3 && !shownTexts.has(leaf.toLowerCase())) {
          needles.push({
            what: `a private text value from members/private/${name}`,
            pattern: new RegExp(MemberSiteTest.escapeRegExp(leaf), "i"),
          });
        }
      }
      for (const money of found.money) {
        const text = MemberRules.money(money.amount, money.currency);
        if (!shownMoney.has(text)) {
          needles.push({
            what: `a private amount from members/private/${name}`,
            pattern: new RegExp(`${MemberSiteTest.escapeRegExp(text)}(?![0-9])`),
          });
        }
      }
    }
    assert.ok(needles.length > 0, "members/private/ has nothing to look for.");
    const files = await MemberSiteTest.filesUnder(new URL("sites/", root));
    assert.ok(files.length > 0);
    const leaks = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      // The arbiter's site runs copies of the sealed-terms format's own code
      // (tools/gen-arbiter-site.mjs), which name the format's fields; those names are public
      // (services/arbiter/README.md). Such a copy must still hold no member's private value.
      const formatCode = text.startsWith("// Generated by tools/gen-arbiter-site.mjs from services/arbiter/src/");
      for (const needle of needles) {
        if (formatCode && needle.key) {
          continue;
        }
        if (needle.pattern.test(text)) {
          leaks.push(`${file.pathname.slice(root.pathname.length)} holds ${needle.what}.`);
        }
      }
    }
    t.diagnostic(`Looked for ${needles.length} private terms in ${files.length} files under sites/.`);
    assert.deepEqual(leaks, []);
  }
}

test("quotes worked by hand on a test member", MemberSiteTest.testQuotesWorkedByHand);
test("quotes by size worked by hand on a test member", MemberSiteTest.testQuotesBySizeWorkedByHand);
test("each refusal names one problem, worked by hand", MemberSiteTest.testRefusalsWorkedByHand);
test("D4: a deadline that is still today somewhere is quoted, not refused as past", MemberSiteTest.testDeadlineStillTodaySomewhere);
test("member.json is the public data file, and the page lists the terms files", MemberSiteTest.testPublicFiles);
test("availability worked by hand on a test member", MemberSiteTest.testAvailabilityWorkedByHand);
test("get_profile gives the public profile, the rules as written and today", MemberSiteTest.testProfile);
test("the package kinds and sizes are the shared table's", MemberSiteTest.testPackageKindsAreTheSharedTable);
test("get_availability gives the start and the earliest finish", MemberSiteTest.testAvailability);
test("quote_work matches a day-by-day calculation around every boundary", MemberSiteTest.testQuotes);
test("a first name is used of a person only, never the first word of a shop's name", MemberSiteTest.testShortName);
test("a quote by size uses the member's own hours", MemberSiteTest.testQuoteBySizeUsesOwnHours);
test("quote_work refuses with the site's reason, and the schema refuses bad input", MemberSiteTest.testQuoteRefusals);
test("the bridge shares exactly the three reads with every site", MemberSiteTest.testBridgeSharesTheThreeReads);
test("the bridge's reads answer as the page's do", MemberSiteTest.testBridgeAnswersMatchThePage);
test("a desk-style request takes two model calls and is answered in the three-line form, here and from another site", MemberSiteTest.testTwoModelCalls);
test("several packages: one taken and one declined, with the owner's rule quoted", MemberSiteTest.testSeveralPackagesOneTakenOneDeclined);
test("no tool result tells the agent whether a rule rules a package out: it reads the rules and judges", MemberSiteTest.testAgentIsNeverToldTheOutcome);
test("when the deadline is the only obstacle, the package is taken with the quote's earliest finish as the condition", MemberSiteTest.testDeadlineOnlyObstacleIsACondition);
test("packages that run one after another are quoted again with notBefore", MemberSiteTest.testChainedPackagesUseNotBefore);
test("a visitor on the member's page gets an ordinary answer, not the three lines", MemberSiteTest.testDirectVisitorGetsAnOrdinaryAnswer);
test("a date goes from the request to the answer in one form: the instructions, the request and the quote agree", MemberSiteTest.testADateIsCopiedAsTheQuoteWritesIt);
test("a sample member's agent says the person is invented only when asked", MemberSiteTest.testSampleRuleOnlyWhenAsked);
test("the answer check finds an unclear answer and a number the site did not quote", MemberSiteTest.testReplyFormChecks);
test("notBefore worked by hand on a test member", MemberSiteTest.testNotBeforeWorkedByHand);
test("a working rule read against a label, worked by hand on a test member", MemberSiteTest.testLabelRulesWorkedByHand);
test("this member's label rules refuse the work they name, with the rule as written", MemberSiteTest.testThisMembersLabelRules);
test("notBefore matches a day-by-day calculation", MemberSiteTest.testNotBeforeMatchesADayByDayCalculation);
test("the reads leave the page as it was", MemberSiteTest.testReadsLeaveThePage);
test("the page shows the data file", MemberSiteTest.testPageShowsTheData);
test("the page works out the start date from today", MemberSiteTest.testPageShowsTheStart);
test("F1: the sign holds the whole address and a name in every window, in whole art pixels, at any address the site is served from", MemberSiteTest.testSignHoldsAnyAddress);
test("the size choices follow the kind of work", MemberSiteTest.testSizeChoicesFollowThePackage);
test("the quote form shows what quote_work returns", MemberSiteTest.testQuoteFormMatchesTheAction);
test("no private term reaches sites/", MemberSiteTest.testPrivateTermsStayPrivate);
test("a role or label keeps its capital inside a sentence only for an abbreviation or a language's name (QA T41-T43, defect 7)", () => {
  for (const [text, expected] of [
    ["English to Japanese translation", "English to Japanese translation"],
    ["Japanese copywriting", "Japanese copywriting"],
    ["UI design", "UI design"],
    ["Brand and web design", "brand and web design"],
    ["Front-end development", "front-end development"],
    ["Englishness review", "englishness review"],
  ]) {
    assert.equal(MemberRules.lowerFirst(text), expected, text);
  }
});
test("the chat's ask field and buttons are set in the page's own font, not the browser's", async () => {
  const css = await readFile(new URL("../assistant.css", import.meta.url), "utf8");
  // the family the page hands the runtime, self-hosted: and the rule that gives it to the
  // controls, which do not inherit it
  assert.match(css, /--ns-font: "Atkinson Hyperlegible Next"/);
  assert.ok(css.includes("#agent-app :is(input, textarea, select, button) { font-family: var(--ns-font); }"));
});
test("closing the model settings gives the parchment its height back (QA 12/23, F1)", () => {
  // a fold opening or closing is heard: a frame held at its min-height does not change size
  assert.ok(["open", "hidden"].every((name) => FrameSnap.CHANGES.attributeFilter.includes(name)));
  // and every frame's old nudge is off before the first is measured
  const held = () => ({ style: { minHeight: "900px", minWidth: "", maxWidth: "" }, dataset: {} });
  const frames = FrameSnap.FRAMES.map(held);
  const real = { select: document.querySelectorAll, snap: FrameSnap.snapOne, observer: FrameSnap.observer };
  const seen = [];
  document.querySelectorAll = (selector) => [frames[FrameSnap.FRAMES.findIndex((spec) => spec[0] === selector)]];
  FrameSnap.snapOne = () => seen.push(frames.filter((frame) => frame.style.minHeight).length);
  FrameSnap.observer = { observe() {} };
  try {
    FrameSnap.scan(false);
  } finally {
    Object.assign(FrameSnap, { snapOne: real.snap, observer: real.observer });
    document.querySelectorAll = real.select;
  }
  assert.equal(seen[0], 0);
});
test("a short wide window sets a long headline in two lines, so the ask field stays above its foot (QA 12/23, M4)", async () => {
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  // after the headline's own rule, or it would not take
  const rule = "@media (min-width: 900px) and (max-height: 700px) { .headline { font-size: 26px; } }";
  assert.ok(css.indexOf(rule) > css.indexOf(".headline { margin: 0;") && css.includes(rule));
  // less of the street too, but never less than the whole sign: it hangs from row 62, and its foot
  // is 46 rows further down
  const rows = Number(/max-height: 700px\) \{\s*\.member-page \{ --street-rows: (\d+); \}/.exec(css)[1]);
  assert.ok(rows >= 62 + 46 && rows < Number(/--street-rows: (\d+);/.exec(css)[1]));
});
