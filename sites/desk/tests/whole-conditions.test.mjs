// Every condition a member's agent stated, and the desk's check accepted, shows on their card
// and in the teams (QA 12/24: of "Mina starts after 50% is paid upfront, and 'Two rounds of
// revisions are included.'" only the second showed, so the visitor never saw the upfront half).
// A rule of the member's site is shown as the owner's words, never in place of the rest of what
// the agent wrote, and no condition is cut short: its end can be a condition of its own.
// The answers go through the round and the checks, against Mina's and Aiko's real site data.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { MemberRound } from "../js/member-round.js";
import { MemberRules } from "../js/member-rules.js";

const NOW = Date.parse("2026-12-22T03:00:00Z");
const DEADLINE = "2027-01-18";
const DESIGN = {kind: "design", size: "standard", label: "Landing page design", follows: null};
const MINA = JSON.parse(await readFile(new URL("../../../members/data/mina.json", import.meta.url), "utf8"));
const UPFRONT = "I start after 50% is paid upfront.";
const ROUNDS = "Two rounds of revisions are included.";

/**
 * Ask Mina about the design, with a fixed answer from her agent.
 *
 * :param conditions: What her agent wrote after "CONDITIONS:".
 * :return: {card, teams}: the texts on her answer card, and in the teams' lists of conditions.
 */
async function ask(conditions) {
  const round = new MemberRound({
    id: 1, scope: "", packages: [DESIGN], deadline: DEADLINE, today: "2026-12-22",
    members: [{handle: "mina", name: MINA.name, sample: true, siteAddress: "mina.test", siteUrl: "http://mina.test/", networkUrl: "http://mina.test/mina_agent", packages: ["design"], requestText: "Can you take it?"}],
  });
  await round.run({
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: `TAKES: design\nDECLINES: none\nCONDITIONS: ${conditions}`})),
    read: async (member, name, args) => ({
      ok: true,
      result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(MINA, member.siteUrl, NOW) : MemberRules.quote(MINA, args, NOW))),
    }),
  }, () => {});
  const answer = round.state().answers[0];
  assert.equal(answer.status, "stands", JSON.stringify(answer));
  const page = Object.create(App.prototype);
  page.round = round;
  const option = {
    id: "team-1", labels: ["Cheapest"], price: "$1,400", finish: {day: "Mon, Jan 11, 2027"}, meetsDeadline: true, daysPastDeadline: 0, members: 1, notCovered: [],
    work: [{package: DESIGN.label, member: MINA.name, price: "$1,400", rush: null, start: {day: "Tue, Jan 5, 2027"}, finish: {day: "Mon, Jan 11, 2027"}, waitsFor: []}],
    conditions: [{member: MINA.name, condition: answer.condition}],
  };
  const texts = DeskHarness.allTexts(page.optionRow(option, null, 2));
  return {card: DeskHarness.allTexts(App.answerCard(answer)), teams: texts.filter((text) => text.startsWith(`${MINA.name}: “`))};
}

test("a condition with a rule of the site's in it shows whole, on the card and in the teams", async () => {
  assert.ok(MINA.workingRules.includes(UPFRONT) && MINA.workingRules.includes(ROUNDS), "Mina's rules changed: change the sentences here.");
  for (const [said, parts] of [
    // the live answer of 12/24
    [`Mina starts after 50% is paid upfront, and "${ROUNDS}"`, ["50% is paid upfront", "Two rounds of revisions"]],
    [`"${UPFRONT}" The deadline must not move once the work has started.`, ["50% is paid upfront", "The deadline must not move"]],
    [`${ROUNDS} I need the brand files before I start.`, ["Two rounds of revisions", "the brand files"]],
  ]) {
    const {card, teams} = await ask(said);
    assert.ok(card.includes(`Condition: ${said}`), JSON.stringify(card));
    assert.deepEqual(teams, [`Mina Park: “${said}”`]);
    for (const part of parts) {
      assert.equal(card.filter((text) => text.includes(part)).length, 1, `"${part}" does not show once: ${JSON.stringify(card)}`);
    }
  }
});

test("a long condition is not cut: what a client must accept can be at its end", async () => {
  const said = "Mina starts only after 50% is paid upfront, she needs your brand files and the final words of the page before the first day, and two rounds of revisions are included.";
  assert.ok(said.length > App.TRIM_AT);
  const {card, teams} = await ask(said);
  assert.ok(card.includes(`Condition: ${said}`), JSON.stringify(card));
  assert.deepEqual(teams, [`Mina Park: “${said}”`]);
});

test("a condition that is the site's rules and nothing more is quoted from the site, every one of them", async () => {
  for (const said of [`"${UPFRONT}"`, `Mina's rule: "${UPFRONT}"`, `My owner's rule says "${UPFRONT}"`]) {
    const {card, teams} = await ask(said);
    assert.ok(card.includes(`Condition, as their site states it: “${UPFRONT}”`), JSON.stringify(card));
    assert.deepEqual(teams, [`Mina Park: “${UPFRONT}”`]);
  }
  const both = await ask(`"${UPFRONT}" "${ROUNDS}"`);
  for (const rule of [UPFRONT, ROUNDS]) {
    assert.ok(both.card.includes(`Condition, as their site states it: “${rule}”`), JSON.stringify(both.card));
  }
  assert.equal(both.teams.length, 1);
  assert.ok(both.teams[0].includes(UPFRONT) && both.teams[0].includes(ROUNDS), both.teams[0]);
});
