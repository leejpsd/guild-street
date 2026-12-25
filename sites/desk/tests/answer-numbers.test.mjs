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
import { MemberAnswer } from "../js/member-answer.js";
import { MemberRound } from "../js/member-round.js";
import { RequestText } from "../js/request-text.js";
import { App, DeskHarness } from "./site_harness.mjs";
import { MemberRules } from "../../../members/template/member-rules.js";
// The arbiter itself, on fake member sites with the sample members' data, as tests/demo.test.mjs uses it.
import { settle } from "../../../services/arbiter/src/settle.js";
import { makeDeps, makeKeys, SCENE_LABELS, SCENE_NOW, SCENE_SITES, sceneRequest, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";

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
 * :param when: Another day and deadline than the tests' own: {now, today, deadline}.
 * :return: The member of the round.
 */
async function answer(handle, sentence, condition = false, data = members[handle], when = {now: NOW, today: "2026-12-09", deadline: "2027-01-18"}) {
  const {packages, lines} = ASKED[handle];
  const text = condition ? `${lines}\nCONDITIONS: ${sentence}` : `${lines}\nCONDITIONS: none\n\n${sentence}`;
  const round = new MemberRound({
    id: 1, scope: "", packages: packages, deadline: when.deadline, today: when.today,
    members: [{handle: handle, name: data.name, sample: true, siteAddress: "m.example", siteUrl: "https://m.example/", networkUrl: "https://m.example/agent", packages: packages.map((item) => item.kind), requestText: "Can you take it?"}],
  });
  await round.run({
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: text})),
    read: async (member, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(data, "https://m.example/", when.now) : MemberRules.quote(data, args, when.now)))}),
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
    ["It will be done by the fourteenth of December.", "date", "fourteenth of December"],
    ["Finished between Dec 9 and 12.", "date", "Dec 12"],
    ["Finished by the 14th.", "date", "the 14th"],
    ["It will be done this Friday.", "date", "this Friday"],
    ["It will be done by tomorrow evening.", "date", "tomorrow"],
    ["It will be done by mid-November.", "date", "mid-November"],
    ["The earliest finish is 2027-01-18.", "date", "2027-01-18 as the finish"],
    ["It is finished on Wed, Dec 9, 2026.", "date", "Wed, Dec 9, 2026 as the finish"],
  ]);
  await stand("mina", [
    "Done on 15.12.2026.", "Done on 12/15/2026.", "Done by the fifteenth of December.", "It runs Dec 9–15.", "Finished by the 15th.",
    "It will be done by mid-December.", "Ready by Tuesday next week.", "Ask me anything before Friday.", "I work Monday to Friday.",
    "You may first want to send the brief.", "Maybe 5 working days.",
  ]);
  await stand("tomas", ["I don't work on Saturday or Sunday."]);
});

// An answer on 2026-12-24 about a deadline of Thu, Jan 21, 2027; its card; and the card's notes on a day's name.
const when = {now: Date.parse("2026-12-24T05:00:00Z"), today: "2026-12-24", deadline: "2027-01-21"};
const on = (handle, sentence, condition = false) => answer(handle, sentence, condition, members[handle], when);
const cardOf = (member) => App.answerCard(new MemberRound({id: 1, scope: "", packages: [DESIGN, BUILD, COPY, NOTICE], deadline: when.deadline, today: when.today, members: []}).answerState(member));
const lines = (node) => (node.children || []).flatMap((child) => (child.className === "weekday-slip" ? [child] : lines(child)));
const notes = (card) => lines(card).map((line) => DeskHarness.allTexts(line).join(""));

test("a right date with another day's name stands, and the card says so: the real answers of 12/24, and other ways to write it", async () => {
  // Word for word from the desk on production (qa/p7-prod/logs: A-m390, D-w, X-m390fail). The
  // deadline is a Thursday, and each site had given it as "Thu, Jan 21, 2027".
  const slips = [
    ["mina", "A standard brand and web design package is $1,400 (20 hours at $70/hour), priced for finishing by Wed, Jan 21, 2027. It can start Thu, Dec 24, with the earliest finish on Wed, Dec 30, and no rush surcharge applies. Two rounds of revisions are included. This site can't hold the date or take payment, so Mina's page at https://mina.guildstreet.site/ is the next step.", "Wed, Jan 21, 2027"],
    ["tomas", "Standard front-end development (40 hours at $55/hour) is $2,200. It can finish by Tue, Jan 21, 2027, well before the deadline, with the earliest finish on Tue, Jan 12, 2027. Rush pricing does not apply. The profile does not list Japanese among Tomás's languages, so confirm that with Tomás through the page: https://tomas.guildstreet.site/", "Tue, Jan 21, 2027"],
    ["tomas", "The standard front-end development package (40 hours at $55/hour) is $2,200. It can finish by Tue, Jan 21, 2027, with an earliest finish of Tue, Jan 12, 2027. No rush surcharge applies.", "Tue, Jan 21, 2027"],
  ];
  const oneBuild = ASKED.tomas;
  ASKED.tomas = {packages: [BUILD], lines: "TAKES: front-end development\nDECLINES: none"};
  try {
    for (const [handle, sentence, said] of slips) {
      const member = await on(handle, sentence);
      // The date is the site's, so the answer stands (docs/08, section 3), and not without a word.
      assert.equal(member.status, "stands", sentence);
      assert.equal(MemberRound.verdict(member), "Answer stands");
      assert.deepEqual(member.mismatches, []);
      assert.deepEqual(member.weekdaySlips, [{said: said, day: "Thu, Jan 21, 2027", bySite: true}]);
      const card = cardOf(member);
      assert.deepEqual(notes(card), [`Same date, wrong weekday: their agent wrote ${said}; their site states Thu, Jan 21, 2027.`]);
      // Each date is one piece (board-world.css .whole-date): "wrote Wed," never ends a line.
      assert.deepEqual(lines(card)[0].children.filter((child) => child.className === "whole-date").map((child) => child.textContent), [said, "Thu, Jan 21, 2027"]);
      // Right under the name, in the open: not in a list, not in "All their agent wrote".
      const body = card.children[0].children.find((child) => child.className === "shop-body");
      assert.deepEqual(body.children.slice(0, 2).map((child) => child.className), ["weekday-slip", "claims"]);
    }
    // The real answers with the right day stand, and so does each slip once its day is right.
    for (const [handle, sentence] of [
      ["mina", slips[0][1].replace("Wed, Jan 21", "Thu, Jan 21")],
      ["tomas", slips[1][1].replace("Tue, Jan 21", "Thu, Jan 21")],
      ["tomas", "The standard front-end package (40 hours at $55/hour) is $2,200. It can finish by Tue, Jan 12, 2027, ahead of your Thu, Jan 21, 2027 deadline, with no rush surcharge."],
      ["aiko", "Aiko can take the Japanese landing page copy: standard Japanese copywriting, 12 hours at $45/hour, $540. It can finish by Thu, Jan 21, 2027, with no rush surcharge. The earliest finish is Mon, Dec 28, 2026. Aiko declines the privacy notice translation. Aiko's working rules say \"I don't translate legal or medical text,\" and a privacy notice is a legal document. You can find Aiko's page at https://aiko.guildstreet.site/."],
      ["mina", "The work is feasible by your deadline, and the earliest finish is Wed, Dec 30, 2026. Two rounds of revisions are included. This site cannot book Mina or take payment, so you can get in touch through Mina's page at https://mina.guildstreet.site/."],
    ]) {
      const member = await on(handle, sentence);
      assert.deepEqual([member.status, member.mismatches, member.weekdaySlips], ["stands", [], []], sentence);
      assert.deepEqual(notes(cardOf(member)), [], sentence);
    }
  } finally {
    ASKED.tomas = oneBuild;
  }
  // Other ways to write a day and its date.
  for (const [sentence, said] of [
    ["Finished by Wednesday, January 21st, 2027.", "Wed, Jan 21, 2027"],
    ["Finished by Wed 21 January 2027.", "Wed, Jan 21, 2027"],
    ["Finished by **Fri, Jan 21, 2027**.", "Fri, Jan 21, 2027"],
    ["Finished by Sat 2027-01-21.", "Sat, Jan 21, 2027"],
    ["Finished by 2027-01-21 (Wed).", "Wed, Jan 21, 2027"],
    ["Finished by Wednesday (Jan 21, 2027).", "Wed, Jan 21, 2027"],
    ["Finished by Wed, 01/21/2027.", "Wed, Jan 21, 2027"],
  ]) {
    const member = await on("mina", sentence);
    assert.deepEqual([member.status, member.mismatches, member.weekdaySlips], ["stands", [], [{said: said, day: "Thu, Jan 21, 2027", bySite: true}]], sentence);
  }
  assert.deepEqual((await on("mina", "The earliest finish is Tue, Dec 30, 2026.")).weekdaySlips, [{said: "Tue, Dec 30, 2026", day: "Wed, Dec 30, 2026", bySite: true}]);
  // Two in one answer are two lines; the same one twice is one.
  assert.deepEqual((await on("mina", "Finished by Wed, Jan 21, 2027. The earliest finish is Tue, Dec 30, 2026, well before Wed, Jan 21, 2027.")).weekdaySlips.map((entry) => entry.said), ["Wed, Jan 21, 2027", "Tue, Dec 30, 2026"]);
  const condition = await on("mina", "Mina starts after 50% is paid upfront, and the work is finished by Wed, Jan 21, 2027.", true);
  assert.deepEqual([condition.status, condition.weekdaySlips.map((entry) => entry.said)], ["stands", ["Wed, Jan 21, 2027"]]);
  // A date the site did not give is one mismatch, as before, whatever its day, and no slip.
  const wrong = await on("mina", "Finished by Wed, Jan 22, 2027.");
  assert.deepEqual([wrong.status, wrong.mismatches.map((entry) => entry.said), wrong.weekdaySlips], ["rejected", ["Wed, Jan 22, 2027"], []]);
  // Beside a real mismatch the slip changes nothing: rejected, and the card gives the reason first.
  const both = await on("mina", "Finished by Wed, Jan 21, 2027, at $1,330.");
  assert.deepEqual([both.status, both.mismatches.map((entry) => entry.said), both.weekdaySlips.length], ["rejected", ["$1,330"], 1]);
  const order = cardOf(both).children[0].children.find((child) => child.className === "shop-body").children.map((child) => child.className);
  assert.equal(order[0], "verdict");
  assert.ok(order.indexOf("mismatches") > 0 && order.indexOf("weekday-slip") === order.indexOf("mismatches") + 1, order.join(" "));
  // The visitor's own shop, and a date no quote gave back: only what is so is said.
  assert.equal(App.weekdayNote({said: "Wed, Jan 21, 2027", day: "Thu, Jan 21, 2027", bySite: true}, true), "Same date, wrong weekday: your agent wrote Wed, Jan 21, 2027; your shop's page states Thu, Jan 21, 2027.");
  assert.equal(App.weekdayNote({said: "Wed, Jan 21, 2027", day: "Thu, Jan 21, 2027", bySite: false}, false), "Same date, wrong weekday: their agent wrote Wed, Jan 21, 2027; that day is Thu, Jan 21, 2027.");
  // The day right, or none; a date without its year; a day alone; and the end of a week's range.
  for (const sentence of [
    "Finished by Thursday, 21 January 2027.", "Finished by Thurs. Jan 21, 2027.", "Finished by Thu 2027-01-21.", "Finished by 2027-01-21 (Thu).", "Finished by Jan 21, 2027.",
    "Finished by Wed, Jan 21.", "It can start Wed, Dec 24.", "Ask me anything before Friday.", "I work Monday to Friday.",
    "I work Mon-Fri, Jan 21, 2027 is fine.", "I work Monday to Friday, Jan 21, 2027 is fine.",
  ]) {
    const member = await on("mina", sentence);
    assert.deepEqual([member.status, member.mismatches, member.weekdaySlips], ["stands", [], []], sentence);
  }
});

test("the date the desk asks about, the one the member's agent is told to copy and the one the site states are one date, and either copy stands", async () => {
  for (const handle of ["mina", "tomas", "aiko", "jp"]) {
    const network = JSON.parse(await readFile(new URL(`../../members/${handle}/${handle}_agent.network.json`, import.meta.url), "utf8"));
    const {instructions} = network.tools.find((tool) => tool.instructions);
    assert.ok(instructions.includes("take it from the request or website_quote_work") && instructions.includes("copy each date's display"), handle);
    assert.doesNotMatch(instructions, /no weekday/i);
    assert.match(instructions, /ends with "due" and a year-month-day date/);
  }
  const sentence = RequestText.build({...DESIGN, label: "Landing page design"}, when.deadline);
  const due = /due (\d{4}-\d{2}-\d{2})\?$/.exec(sentence)[1];
  const quote = MemberRules.quote(members.mina, {packageId: "design", size: "standard", deadline: due}, when.now);
  assert.deepEqual([quote.deadline.display, quote.priceIsFor], ["Thu, Jan 21, 2027", "finishing by the deadline, Thu, Jan 21, 2027"]);
  // 12/24 on production, word for word but for the date, now copied: "priced for finishing by ..."
  for (const date of [quote.deadline.display, due]) {
    const member = await on("mina", `A standard brand and web design package is $1,400 (20 hours at $70/hour), priced for finishing by ${date}.`);
    assert.deepEqual([member.status, member.mismatches, member.weekdaySlips], ["stands", [], []], date);
  }
});

test("a date the site did not give is quoted as the agent wrote it, its day's name too, never the calendar's", async () => {
  for (const [sentence, said] of [
    ["Finished by Wed, Jan 22, 2027.", "Wed, Jan 22, 2027"],
    ["Finished by **Wednesday, January 22nd, 2027**, for $1,400.", "Wednesday, January 22nd, 2027"],
    ["Finished by Wed, **Jan 22, 2027**.", "Wed, Jan 22, 2027"],
    ["Finished by 2027-01-22 (Wed).", "2027-01-22 (Wed)"],
    ["Finished by Wednesday (Jan 22, 2027).", "Wednesday (Jan 22, 2027)"],
    ["Finished by 22 January 2027.", "22 January 2027"],
    ["Finished by Jan 22, 2027.", "Jan 22, 2027"],
    ["Finished by Fri, Jan 22.", "Fri, Jan 22"],
    ["Finished by 2027-01-22.", "2027-01-22"],
    ["Finished by the twenty-second of January 2027.", "twenty-second of January 2027"],
    ["I work Monday to Friday, Jan 22, 2027 is fine.", "Jan 22, 2027"],
    ["| Package | Finish |\n|---|---|\n| Design | Wed, Jan 22, 2027 |", "Wed, Jan 22, 2027"],
  ]) {
    for (const inCondition of [false, true]) {
      if (inCondition && sentence.startsWith("|")) {
        continue;
      }
      const member = await on("mina", sentence, inCondition);
      assert.equal(member.status, "rejected", sentence);
      const dates = member.mismatches.filter((entry) => entry.type === "date");
      assert.deepEqual(dates.map((entry) => entry.said), [said], sentence);
      assert.ok(member.mismatches.every((entry) => !("date" in entry)), "The date as read is for the check only.");
      assert.ok(DeskHarness.allTexts(cardOf(member)).some((text) => text.startsWith(`Their agent wrote ${said}. Their site `)), sentence);
    }
  }
  // Two dates that are wrong, one of them written twice in two ways, are each quoted as written.
  const two = await on("mina", "Finished by Wed, Jan 22, 2027 or Sun, Jan 23, 2027, so not Friday, January 22, 2027.");
  assert.deepEqual(two.mismatches.map((entry) => entry.said), ["Wed, Jan 22, 2027", "Sun, Jan 23, 2027", "Friday, January 22, 2027"]);
  // Words that cannot be found again get no day's name: none is made up.
  assert.equal(MemberAnswer.dateWritten("Done soon.", {month: 1, day: 22, year: 2027}), "Jan 22, 2027");
});

test("a wrong weekday in a condition is said in the teams too, beside the agent's own words", async () => {
  const said = "Mina starts after 50% is paid upfront, and the work is finished by Wed, Jan 21, 2027.";
  const member = await on("mina", said, true);
  assert.equal(member.condition, said);
  const note = "Same date, wrong weekday: their agent wrote Wed, Jan 21, 2027; their site states Thu, Jan 21, 2027.";
  assert.deepEqual(notes(cardOf(member)), [note]);
  const page = Object.create(App.prototype);
  const teams = (each) => {
    page.round = {members: [each]};
    const option = {
      id: "team-1", labels: ["Cheapest"], price: "$1,400", finish: {day: "Wed, Dec 30, 2026"}, meetsDeadline: true, daysPastDeadline: 0, members: 1, notCovered: [],
      work: [{package: "Landing page design", member: each.name, price: "$1,400", rush: null, start: {day: "Thu, Dec 24, 2026"}, finish: {day: "Wed, Dec 30, 2026"}, waitsFor: []}],
      conditions: [{member: each.name, condition: each.condition}],
    };
    const list = [];
    const walk = (node) => {
      if (node.className === "option-condition") {
        list.push(node);
      }
      (node.children || []).forEach(walk);
    };
    walk(page.optionRow(option, null, 2));
    return list;
  };
  const [item] = teams(member);
  // The quote is untouched, and the line stands in the same item.
  assert.equal(item.textContent, `“${said}”`);
  // its own line on the wrong weekday, then which dates count
  assert.deepEqual([item.children.map((child) => child.className).filter(Boolean), notes(item)], [["weekday-slip", "dates-count"], [note]]);
  assert.deepEqual(lines(item)[0].children.filter((child) => child.className === "whole-date").map((child) => child.textContent), ["Wed, Jan 21, 2027", "Thu, Jan 21, 2027"]);
  assert.deepEqual(notes(teams({...member, yours: true})[0]), [App.weekdayNote(member.weekdaySlips[0], true)]);
  // A slip outside the condition stays on the card, and a condition with the right day has none.
  const outside = await on("mina", "Finished by Wed, Jan 21, 2027.");
  assert.deepEqual([outside.weekdaySlips.length, outside.conditionSlips], [1, []]);
  const right = await on("mina", said.replace("Wed", "Thu"), true);
  assert.deepEqual([right.weekdaySlips, right.conditionSlips, teams(right)[0].children.map((child) => child.className).filter(Boolean)], [[], [], ["dates-count"]]);
});

test("two members with the right date and another day's name: the team of three stays, and Tally House signs $3,726", async () => {
  // As on production on 12/24, where Mina's agent and Tomás's each slipped in one round.
  const packages = [
    {kind: "design", size: "standard", label: SCENE_LABELS.design}, {kind: "frontend", size: "standard", label: SCENE_LABELS.frontend},
    {kind: "copy", size: "standard", label: SCENE_LABELS.copy}, {kind: "translation", size: "small", label: SCENE_LABELS.translation},
  ];
  const asked = {mina: ["design"], tomas: ["frontend"], aiko: ["copy", "translation"]};
  const answers = {
    mina: "TAKES: design\nDECLINES: none\nCONDITIONS: none\n\nIt can be finished by Tue, Jan 25, 2027 for $1,400.",
    tomas: "TAKES: frontend\nDECLINES: none\nCONDITIONS: none\n\nIt is $2,200, priced for finishing by Wed, Jan 25, 2027.",
    aiko: "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\n\nIt is $540, done by Mon, Jan 25, 2027. My rule: \"I don't translate legal or medical text.\"",
  };
  const round = new MemberRound({
    id: 1, scope: "", packages: packages, deadline: "2027-01-25", today: "2027-01-04",
    members: Object.keys(asked).map((handle) => ({handle: handle, name: members[handle].name, sample: true, siteAddress: `${handle}.example`, siteUrl: SCENE_SITES[handle], networkUrl: `https://${handle}.example/agent`, packages: asked[handle], requestText: "Can you take it?"})),
  });
  await round.run({
    ask: (list) => list.map((call) => Promise.resolve({ok: true, text: answers[Object.keys(answers).find((handle) => call.networkUrl === `https://${handle}.example/agent`)]})),
    read: async (member, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(members[member.handle], member.siteUrl, SCENE_NOW) : MemberRules.quote(members[member.handle], args, SCENE_NOW)))}),
  }, () => {});
  const state = round.state();
  assert.deepEqual(state.answers.map((entry) => [entry.handle, entry.status, entry.verdict, (entry.weekdaySlips || []).map((slip) => slip.said)]), [
    ["mina", "stands", "Answer stands", ["Tue, Jan 25, 2027"]],
    ["tomas", "stands", "Answer stands", ["Wed, Jan 25, 2027"]],
    ["aiko", "stands", "Answer stands", []],
  ]);
  const [team] = state.teams.options;
  assert.deepEqual([team.members, team.price, team.work.map((entry) => [entry.handle, entry.kind])], [3, "$4,140", [["mina", "design"], ["tomas", "frontend"], ["aiko", "copy"]]]);
  // The slip stays on the member's card: no date with another day's name in the teams.
  assert.ok(!/Tue, Jan 25|Wed, Jan 25|weekdaySlips|Same date/.test(JSON.stringify(state.teams)));
  // The same team at Tally House, as the page would send it.
  const body = sceneRequest("2027-01-25", 3800, {upfrontUpToPct: 50}, null, "tomas");
  assert.deepEqual(team.work.map((entry) => ({site: entry.siteUrl, packages: [entry.kind]})), body.team);
  const keys = await makeKeys();
  const {receipt} = (await settle(body, makeDeps(keys, await sceneWeb(keys), {now: SCENE_NOW}), {caller: "desk"})).body;
  assert.deepEqual([receipt.outcome, receipt.publicTotal.display, receipt.total.display, receipt.discount.pct], ["deal", "$4,140", "$3,726", 10]);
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
