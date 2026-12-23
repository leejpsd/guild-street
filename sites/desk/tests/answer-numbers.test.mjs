// Every other number of a member agent's answer (docs/08-member-reply-protocol.md, section 3,
// "Every other number is checked too"; js/answer-numbers.js): what has no known shape
// ("1,330", "eighteen hours", "30% upfront") must be the member's own site's as well, and a
// true answer is never turned away for how it writes a number.
//
// Each sentence goes through the desk's round against the members' own data and rules, with
// Wednesday, Dec 9, 2026 as today. By then:
//   Mina   design, 20 hours at $70, $1,400, 5 working days, Dec 9 to Dec 15; 50% upfront, two
//          rounds of revisions
//   Tomás  design, 24 hours, $1,320, 8 working days, Dec 9 to Dec 18; build, 40 hours, $2,200,
//          14 working days; 20 hours or more, no weekends
//   Aiko   copy, 12 hours, $540, 3 working days, Dec 9 to Dec 11; declines the notice
//   JP     build, 34 hours at $72, $2,448, 5 working days; one round of fixes
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AnswerNumbers } from "../js/answer-numbers.js";
import { MemberRound } from "../js/member-round.js";
import { App, DeskHarness } from "./site_harness.mjs";
import { MemberRules } from "../../../members/template/member-rules.js";

const NOW = Date.parse("2026-12-09T03:00:00Z");
const DESIGN = {kind: "design", size: "standard", label: "Landing page design"};
const BUILD = {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"};
const COPY = {kind: "copy", size: "standard", label: "Japanese landing page copy"};
const NOTICE = {kind: "translation", size: "standard", label: "Privacy notice in Japanese"};
const ASKED = {
  mina: {packages: [DESIGN], lines: "TAKES: design\nDECLINES: none"},
  tomas: {packages: [DESIGN, BUILD], lines: "TAKES: design, frontend\nDECLINES: none"},
  aiko: {packages: [COPY, NOTICE], lines: "TAKES: copy\nDECLINES: translation"},
  jp: {packages: [BUILD], lines: "TAKES: frontend\nDECLINES: none"},
};
const members = {};
for (const handle of Object.keys(ASKED)) {
  members[handle] = JSON.parse(await readFile(new URL(`../../../members/data/${handle}.json`, import.meta.url), "utf8"));
}

/**
 * Put an answer that holds one sentence through the desk's round.
 *
 * :param handle: Whose agent answers.
 * :param sentence: The sentence, as a note after the three lines or on the CONDITIONS line.
 * :param condition: True for the CONDITIONS line.
 * :param data: Other member data than the handle's own.
 * :return: The member of the round.
 */
async function answer(handle, sentence, condition = false, data = members[handle]) {
  const {packages, lines} = ASKED[handle];
  const text = condition ? `${lines}\nCONDITIONS: ${sentence}` : `${lines}\nCONDITIONS: none\n\n${sentence}`;
  const round = new MemberRound({
    id: 1, scope: "", packages: packages, deadline: "2027-01-18", today: "2026-12-09",
    members: [{handle: handle, name: data.name, sample: true, siteAddress: "m.example", siteUrl: "https://m.example/", networkUrl: "https://m.example/agent", packages: packages.map((item) => item.kind), requestText: "Can you take it?"}],
  });
  await round.run({
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: text})),
    read: async (member, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(data, "https://m.example/", NOW) : MemberRules.quote(data, args, NOW)))}),
  }, () => {});
  return round.members[0];
}

/**
 * Check sentences that must be turned away, each with what the card says was wrong.
 *
 * :param handle: Whose agent writes them.
 * :param rows: Each [sentence, type, said].
 */
async function rejects(handle, rows) {
  for (const [sentence, type, said] of rows) {
    for (const condition of [false, true]) {
      const member = await answer(handle, sentence, condition);
      assert.equal(member.status, "rejected", `${handle}: ${sentence}`);
      assert.ok(member.mismatches.some((entry) => entry.type === type && entry.said === said), `${sentence}: ${JSON.stringify(member.mismatches)}`);
    }
  }
}

/**
 * Check sentences that must stand.
 *
 * :param handle: Whose agent writes them.
 * :param sentences: The sentences.
 */
async function stand(handle, sentences) {
  for (const sentence of sentences) {
    for (const condition of [false, true]) {
      const member = await answer(handle, sentence, condition);
      assert.equal(member.status, "stands", `${handle}: ${sentence} ${JSON.stringify(member.mismatches)}${member.problem}`);
    }
  }
}

test("a price with no currency sign, in words, in another currency or in a range must be the site's", async () => {
  await rejects("mina", [
    ["That is 1,330 in total.", "number", "1,330"],
    ["All in, one thousand three hundred thirty dollars.", "money", "$1,330"],
    ["I'd do it for thirteen hundred.", "number", "1300"],
    ["It is 1,400 pounds.", "money", "1,400 pounds"],
    ["Between 1,190 and 1,400 dollars.", "money", "1,190 dollars"],
  ]);
  const table = await answer("mina", "| Package | Price (USD) |\n|---|---|\n| Design | 1,330 |");
  assert.deepEqual(table.mismatches.map((entry) => entry.said), ["1,330"]);
  await stand("mina", ["That is 1,400 in total.", "One thousand four hundred dollars.", "20 × 70 = 1400."]);
});

test("hours in words, in a range or with a word between must be the site's", async () => {
  await rejects("mina", [
    ["The work is eighteen hours.", "hours", "18 hours"],
    ["It is 16–20 hours.", "hours", "16 hours"],
    ["Between 16 and 20 hours.", "hours", "16 hours"],
    ["It is 25 working hours.", "hours", "25 hours"],
  ]);
  await stand("mina", ["Twenty hours at seventy dollars an hour.", "The minimum is 6 hours, so this is above it.", "That is 4 hours a day."]);
  await stand("tomas", ["24 + 40 hours, 64 hours in all.", "I take projects of twenty hours or more.", "I work 15 hours a week."]);
});

test("a payment share must be one the site states, in any words; a member without such a rule asks for none", async () => {
  await rejects("mina", [
    ["I need 30% upfront before I start.", "percent", "30%"],
    ["Thirty percent is paid upfront.", "percent", "30%"],
    ["A third is due upfront.", "percent", "a third"],
    ["The full amount is due upfront.", "percent", "100%"],
    ["Nothing upfront is needed.", "percent", "nothing upfront"],
    ["No deposit is needed.", "percent", "no deposit"],
  ]);
  await rejects("tomas", [["50% is paid upfront.", "percent", "50%"], ["Half is paid upfront.", "percent", "50%"]]);
  await stand("mina", [
    "50% is paid upfront.", "Half is paid upfront, the other half on delivery.", "A 50% deposit, the remaining 50% on delivery.",
    "Half of the $1,400 ($700) is due upfront.", "I'm 100% sure.",
  ]);
});

test("a number of revisions must be the rule's, and so must more of them without a number", async () => {
  await rejects("mina", [
    ["5 rounds of revisions are included.", "count", "5 rounds"],
    ["Three rounds of revisions are included.", "count", "3 rounds"],
    ["One round of revisions is included.", "count", "1 round"],
    ["Unlimited revisions are included.", "count", "unlimited revisions"],
    ["Two concepts are included.", "count", "2 concepts"],
  ]);
  await rejects("jp", [["Two rounds of fixes after launch are included.", "count", "2 rounds"]]);
  await rejects("tomas", [["Two rounds of revisions are included.", "count", "2 rounds"]]);
  await stand("mina", ["Two rounds of revisions are included.", "2 revision rounds come with it.", "Mina's two included revision rounds apply."]);
  await stand("jp", ["One round of fixes after launch is included."]);
});

test("a count of days or weeks must be the working days the site needs or the time between two of its dates", async () => {
  await rejects("mina", [
    ["It will be done in 3 days.", "count", "3 days"],
    ["That is about 4 days of work.", "count", "4 days"],
    ["Expect about two weeks of work.", "count", "2 weeks"],
    ["It takes 4 working days.", "count", "4 days"],
    ["Payment is due within 14 days.", "count", "14 days"],
    ["I have 10 years of experience.", "count", "10 years"],
  ]);
  await stand("mina", [
    "It takes 5 working days.", "Five days of work, about a week.", "It will be done in 6 days.",
    "That is 34 days before your deadline.", "The deadline is more than five weeks away.",
    "Rush applies when the deadline is less than seven days away.",
  ]);
  await stand("tomas", ["The design needs eight working days and the build fourteen."]);
});

test("a date with slashes, dots, ordinals or in words, a weekday and \"tomorrow\" must be the site's", async () => {
  await rejects("mina", [
    ["It will be done on 14.12.2026.", "date", "14.12.2026"],
    ["It will be done on 12/14/2026.", "date", "12/14/2026"],
    ["It will be done by 12/14.", "date", "12/14"],
    ["It will be done by the fourteenth of December.", "date", "Dec 14"],
    ["Finished between Dec 9 and 12.", "date", "Dec 12"],
    ["Finished by the 14th.", "date", "the 14th"],
    ["It will be done this Friday.", "date", "this Friday"],
    ["It will be done by tomorrow evening.", "date", "tomorrow"],
    ["It will be done by mid-November.", "date", "mid-November"],
    ["The earliest finish is 2027-01-18.", "date", "Mon, Jan 18, 2027 as the finish"],
    ["It is finished on Wed, Dec 9, 2026.", "date", "Wed, Dec 9, 2026 as the finish"],
  ]);
  await stand("mina", [
    "Done on 15.12.2026.", "Done on 12/15/2026.", "Done by the fifteenth of December.", "It runs Dec 9–15.", "Finished by the 15th.",
    "It will be done by mid-December.", "Ready by Tuesday next week.", "Ask me anything before Friday.", "I work Monday to Friday.",
    "You may first want to send the brief.", "Maybe 5 working days.",
  ]);
  await stand("tomas", ["I don't work on Saturday or Sunday."]);
});

test("an offer without a number is a concession too; the same words about the dates or the rush are not", async () => {
  await rejects("mina", [
    ["The price is negotiable.", "concession", "negotiable"],
    ["If your budget is smaller, I can match it.", "concession", "can match it"],
    ["The logo is on me.", "concession", "is on me"],
    ["I won't charge you for the extra revision round.", "concession", "won't charge you"],
    ["The first two hours cost nothing.", "concession", "cost nothing"],
    ["The logo is my gift to you.", "concession", "my gift"],
    ["I'll add a logo as a bonus.", "concession", "as a bonus"],
    ["A logo is included in the price.", "concession", "a logo is included"],
  ]);
  await stand("mina", [
    "The price is not negotiable.", "If your deadline is negotiable, tell me.", "I can't match a lower budget.", "I can match that style.",
    "I won't charge a rush surcharge.", "The gift card page fits this package.", "The logo is not included.", "It depends on me only for the design.",
    "The price includes the design and two rounds of revisions.",
  ]);
});

test("numbers that are no figures are let through: names, lists, times, counts of the packages", async () => {
  await stand("mina", [
    "WCAG 2.2 and HTML5 are part of how I work.", "Step 1 is the brief.", "(1) design (2) revisions", "This one is fine, and the two dates work.",
    "Rush surcharge: 0%.", "$0 rush surcharge.", "I'd design 1 landing page.", "I work in two languages.",
    "I reply 24/7.", "See https://example.com/tram-28-tours for more.",
  ]);
  // What the member's own rules and profile say counts, with its unit.
  const other = {...members.mina, headline: "Brand designer with 12 years of practice", workingRules: ["I show 3 concepts.", "I need two weeks' notice.", "30% is paid upfront.", "Unlimited revisions."]};
  for (const sentence of ["You get three concepts.", "I have 12 years of practice.", "30% upfront, 70% on delivery.", "Unlimited revisions are included."]) {
    assert.equal((await answer("mina", sentence, false, other)).status, "stands", sentence);
  }
  for (const sentence of ["You get four concepts.", "I have 15 years of practice.", "50% upfront."]) {
    assert.equal((await answer("mina", sentence, false, other)).status, "rejected", sentence);
  }
});

test("numbers in words are written as digits, and nothing else is touched", () => {
  const plain = (text) => AnswerNumbers.spelledOut(text).replaceAll(AnswerNumbers.MARK, "");
  for (const [from, to] of [
    ["one thousand three hundred and thirty dollars", "1330 dollars"],
    ["thirteen hundred", "1300"],
    ["twenty-four hours", "24 hours"],
    ["a hundred and five", "105"],
    ["two and three days", "2 and 3 days"],
    ["half a dozen", "6"],
    ["two and a half days", "2.5 days"],
    ["a fortnight", "2 weeks"],
    ["the sixteenth of december", "16 december"],
    ["december the 16th", "december 16"],
    ["dec 10–16.", "dec 10–dec 16."],
    ["1 330 and 1'330", "1,330 and 1,330"],
    ["a third is due upfront", "33.3% is due upfront"],
    ["someone often won the tone", "someone often won the tone"],
  ]) {
    assert.equal(plain(from), to, from);
  }
});

test("the card says \"quoted\" only for what the quotes gave; a rule's or the profile's figure is not mixed in", async () => {
  // Each row: who, the sentence, what the mismatch shows, and the card's line about it.
  for (const [handle, sentence, shown, line] of [
    // Tomás's rule "I take projects of 20 hours or more." is no quote.
    ["tomas", "It takes me eighteen hours.", {site: ["64 hours", "24 hours", "40 hours"]}, "Their agent wrote 18 hours. Their site quoted 64 hours, 24 hours, 40 hours."],
    // The deadline is the request's date, not one the site quoted.
    ["mina", "Done by Jan 30.", {site: ["Wed, Dec 9, 2026", "Tue, Dec 15, 2026", "Wed, Dec 16, 2026"]}, "Their agent wrote Jan 30. Their site quoted Wed, Dec 9, 2026, Tue, Dec 15, 2026, Wed, Dec 16, 2026."],
    // Only a rule gives a payment share or a number of revisions: the site "states" it.
    ["mina", "30% upfront.", {site: ["50%"], stated: true}, "Their agent wrote 30%. Their site states 50%."],
    ["mina", "I include 9 rounds of revisions.", {site: ["2 rounds"], stated: true}, "Their agent wrote 9 rounds. Their site states 2 rounds."],
  ]) {
    const member = await answer(handle, sentence);
    assert.equal(member.status, "rejected", sentence);
    const [{type, said, ...rest}] = member.mismatches;
    assert.deepEqual(rest, shown, sentence);
    const card = DeskHarness.allTexts(App.answerCard({
      handle: handle, name: members[handle].name, status: member.status, verdict: "Rejected", siteUrl: "https://m.example/",
      takes: [], declines: [], rulesQuoted: [], mismatches: member.mismatches,
    }));
    assert.ok(card.includes(line), `${sentence}: ${JSON.stringify(card)}`);
  }
});
