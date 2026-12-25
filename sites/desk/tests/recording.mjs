// The recording the keyless run replays (recordings/scene-one.json) and its dates, for tests: a
// new recording changes the days, never a test. No test in this file. The dates are worked out
// here from the recording's own two (its day and its deadline), not by the page's code.
import { readFile } from "node:fs/promises";

export const RECORDING = JSON.parse(await readFile(new URL("../recordings/scene-one.json", import.meta.url), "utf8"));

/**
 * Days after a date.
 *
 * :param iso: YYYY-MM-DD.
 * :param days: How many days later.
 * :return: YYYY-MM-DD.
 */
export function after(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/**
 * A date as the page writes it, such as "Fri, Dec 25, 2026".
 *
 * :param iso: YYYY-MM-DD.
 * :return: The words.
 */
export function dayWords(iso) {
  return new Intl.DateTimeFormat("en-US", {weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC"}).format(new Date(`${iso}T00:00:00Z`));
}

/**
 * The recording's day and deadline, and a "today" to replay it on: a week after that deadline,
 * with the deadline that day's replay has.
 */
export const RECORDED = {day: RECORDING.recordedOn, due: RECORDING.deadline.date};
export const REPLAYED = {day: after(RECORDED.due, 7), due: after(RECORDED.due, 7 + 28)};

/**
 * The working rules a member's data has now that their recorded profile did not.
 *
 * :param handle: The member.
 * :param rules: Their working rules now.
 * :return: The rules, as the member wrote them.
 */
export function rulesSince(handle, rules) {
  const profile = RECORDING.siteReads.find((read) => read.handle === handle && read.name === "get_profile").result;
  return rules.filter((rule) => !profile.workingRules.includes(rule));
}
