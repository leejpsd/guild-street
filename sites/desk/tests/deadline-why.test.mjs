// Why a deadline moved later although the work ends earlier (a real run of
// 12/24: the work ended Jan 19, the deadline moved from Jan 7 to Feb 4, and the sheet gave the
// work as the reason). Tally House takes the fewest changed terms, then the lowest total, then
// the earliest deadline (its public rules, "HOW IT DECIDES" 3), so it moves a date further than
// the work needs only when every earlier one, with the same other terms, gives no deal or a
// higher total. The sheet says that beside "You allowed this:", and a sweep checks it is true.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { DeskHarness, SettleStep, SettleTerms } from "./site_harness.mjs";
import { makeDeps, makeKeys, sceneWeb, SCENE_SITES } from "../../../services/arbiter/tests/helpers.mjs";
import { settle } from "../../../services/arbiter/src/settle.js";
import { DEADLINE_STEP_DAYS } from "../../../services/arbiter/src/terms.js";
import { MemberRules } from "../js/member-rules.js";

const NOW = Date.parse("2026-12-24T14:35:36Z");
const keys = await makeKeys();
const web = await sceneWeb(keys);
let calls = 0;

/**
 * That run's request, settled by the arbiter's own code.
 *
 * :param deadline: The deadline asked for.
 * :param cap: The budget cap, in dollars.
 * :param canGive: What the client can give.
 * :return: The receipt.
 */
async function l4(deadline, cap, canGive) {
  const body = {
    scope: [
      {packageId: "design", size: "standard", label: "Bakery one-page design", follows: null},
      {packageId: "frontend", size: "standard", label: "Bakery one-page build", follows: "design"},
      {packageId: "copy", size: "standard", label: "Menu and opening hours copy", follows: null},
    ],
    notCovered: [],
    deadline: deadline,
    team: [{site: SCENE_SITES.mina, packages: ["design"]}, {site: SCENE_SITES.tomas, packages: ["frontend"]}, {site: SCENE_SITES.aiko, packages: ["copy"]}],
    mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {extraDays: 0, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false, ...canGive}},
  };
  calls += 1;
  const answer = await settle(body, makeDeps(keys, web, {now: NOW}), {caller: `desk-${calls}`});
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  return answer.body.receipt;
}

/**
 * The words of the sheet's Deadline row, and of the line under the terms, or "".
 */
function said(sheet, allowed = true) {
  const parts = new SettleStep().dealParts(sheet, null, () => allowed).terms;
  const late = parts.find((part) => part.className === "deadline-why");
  return {
    row: DeskHarness.allTexts(parts.find((part) => part.className === "traded").children[0].children[1]).join(""),
    late: late ? late.textContent : "",
  };
}

test("work that ends Jan 19 with a deadline moved to Feb 4: the row says why the date moved past the work's end, and the work is no longer given as the reason", async () => {
  const receipt = await l4("2027-01-07", 3809, {extraDays: 28, upfrontUpToPct: 50});
  assert.deepEqual([receipt.total.display, receipt.terms.deadline.date, receipt.terms.changed], ["$3,622.50", "2027-02-04", ["deadline"]]);
  const sheet = SettleTerms.sheet(receipt);
  assert.deepEqual(said(sheet), {
    row: "You allowed this: was Thu, Jan 7, 2027, now Thu, Feb 4, 2027. An earlier date, with these other terms, meant a higher price or no deal.",
    late: "The last package finishes Tue, Jan 19, 2027, within the agreed deadline, Thu, Feb 4, 2027.",
  });
  // On a sheet not to rely on, neither who allowed it nor why is said.
  assert.equal(said(sheet, false).row, "was Thu, Jan 7, 2027, now Thu, Feb 4, 2027");
});

test("a date moved no further than the work needs, or not at all, reads as it did", async () => {
  const moved = SettleTerms.sheet(await l4("2027-01-07", 3809, {extraDays: 21, upfrontUpToPct: 50}));
  assert.deepEqual(said(moved), {
    row: "You allowed this: was Thu, Jan 7, 2027, now Thu, Jan 21, 2027",
    late: "The work needs until Tue, Jan 19, 2027, so the deadline moved to Thu, Jan 21, 2027, within what you allowed.",
  });
  const kept = SettleTerms.sheet(await l4("2027-01-21", 3809, {upfrontUpToPct: 50}));
  assert.deepEqual(said(kept), {row: "Thu, Jan 21, 2027", late: ""});
});

test("the reason by its dates: the first step the work fits in needs none, one week past a date that fitted is about that date", () => {
  assert.equal(SettleTerms.EXTRA_DAYS[1], DEADLINE_STEP_DAYS);
  const why = SettleTerms.movedFurther;
  assert.equal(why("2027-01-14", "2027-01-15", "2027-01-21"), "");
  assert.equal(why("2027-01-14", "2027-01-21", "2027-01-21"), "");
  assert.equal(why("2027-01-14", "2027-01-14", "2027-01-14"), "");
  assert.equal(why("2027-01-14", "2027-01-14", "2027-01-21"), SettleTerms.OWN_DATE);
  assert.equal(why("2027-01-14", "2027-01-10", "2027-01-28"), SettleTerms.EARLIER);
  assert.equal(why("2027-01-14", "2027-01-15", "2027-01-28"), SettleTerms.EARLIER);
});

test("the reason is true: with the same other terms, no earlier date gave a deal as cheap", async () => {
  let checked = 0;
  for (const asked of ["2027-01-07", "2027-01-14", "2027-01-21", "2027-01-28"]) {
    for (const cap of [3500, 3650, 3809, 4000, 4400]) {
      for (const upfrontUpToPct of [0, 50]) {
        const receipt = await l4(asked, cap, {extraDays: 28, upfrontUpToPct: upfrontUpToPct});
        const why = receipt.outcome === "deal" ? SettleTerms.sheet(receipt).deadline.why : "";
        if (!why) {
          continue;
        }
        checked += 1;
        const others = {upfrontUpToPct: receipt.terms.upfront.changed ? receipt.terms.upfront.pct : 0};
        assert.ok(Number.isInteger(others.upfrontUpToPct));
        for (let days = 0; ; days += DEADLINE_STEP_DAYS) {
          const date = MemberRules.addDays(asked, days);
          if (date >= receipt.terms.deadline.date) {
            break;
          }
          const earlier = await l4(date, cap, others);
          const where = `${asked} ${cap} ${upfrontUpToPct}: ${date}`;
          assert.ok(earlier.outcome === "no-deal" || (why === SettleTerms.EARLIER && earlier.total.cents > receipt.total.cents), where);
        }
      }
    }
  }
  assert.ok(checked >= 5, `Only ${checked} deals moved past the work.`);
});

test("the line under the terms: inside the agreed date reads as inside it; only work past it reads as late", () => {
  const day = (date, display) => ({date, display});
  const asked = day("2027-01-07", "Jan 7"), agreed = day("2027-01-21", "Jan 21");
  const line = SettleTerms.finishLine;
  assert.equal(line(asked, day("2027-01-07", "Jan 7"), asked, false), "");
  assert.equal(line(asked, day("2027-01-19", "Jan 19"), agreed, true), "The last package finishes Jan 19, within the agreed deadline, Jan 21.");
  assert.equal(line(asked, day("2027-01-19", "Jan 19"), agreed, false), "The work needs until Jan 19, so the deadline moved to Jan 21, within what you allowed.");
  // Tally House signs no such sheet: said plainly if one from elsewhere has it
  assert.equal(line(asked, day("2027-01-22", "Jan 22"), agreed, false), "The last package finishes Jan 22, after the agreed deadline, Jan 21.");
});
