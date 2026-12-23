// The shared scheduler: the waits, the working order and the dates it gives a team.
// schedule.js is the same file the desk runs as sites/desk/js/team-schedule.js.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { TeamSchedule } from "../src/schedule.js";

/**
 * Add whole days to a YYYY-MM-DD date.
 *
 * :param date: The date.
 * :param days: The days to add.
 * :return: The new date.
 */
function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * A quote function for tests: each kind takes a fixed number of calendar days, starting on
 * notBefore or on the first day. It records every call.
 *
 * :param days: An object from kind to days.
 * :param first: The earliest start.
 * :return: {quote, calls}.
 */
function fixedQuotes(days, first = "2027-01-04") {
  const calls = [];
  const quote = async (member, item, notBefore) => {
    calls.push({member: member, kind: item.kind, notBefore: notBefore});
    const start = notBefore && notBefore > first ? notBefore : first;
    const finish = addDays(start, days[item.kind] - 1);
    return {ok: true, start: start, finish: finish, nextStart: addDays(finish, 1)};
  };
  return {quote: quote, calls: calls};
}

/**
 * A startsAfter function from a table of member to kind to kinds.
 *
 * :param rules: The table.
 * :return: The function.
 */
function rules(table = {}) {
  return (member, kind) => (table[member] && table[member][kind]) || [];
}

test("independent packages all start on the first day, each with its own member", async () => {
  const {quote, calls} = fixedQuotes({design: 5, frontend: 5});
  const plan = await TeamSchedule.plan({
    packages: [{kind: "design", size: "standard", follows: null}, {kind: "frontend", size: "standard", follows: null}],
    uncovered: [],
    assignment: {design: "mina", frontend: "jp"},
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.order, ["design", "frontend"]);
  assert.deepEqual(plan.steps.map((step) => [step.kind, step.member, step.notBefore, step.waitsFor]), [
    ["design", "mina", null, []],
    ["frontend", "jp", null, []],
  ]);
  assert.equal(plan.finish, "2027-01-08");
  assert.deepEqual(calls.map((call) => call.notBefore), [null, null]);
});

test("follows on the request makes a package start the day after the one it follows", async () => {
  const {quote} = fixedQuotes({design: 5, frontend: 5});
  const plan = await TeamSchedule.plan({
    packages: [{kind: "frontend", size: "standard", follows: "design"}, {kind: "design", size: "standard", follows: null}],
    uncovered: [],
    assignment: new Map([["design", "mina"], ["frontend", "jp"]]),
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  // Working order puts design first; steps stay in request order.
  assert.deepEqual(plan.order, ["design", "frontend"]);
  assert.deepEqual(plan.steps.map((step) => step.kind), ["frontend", "design"]);
  const frontend = plan.steps[0];
  assert.deepEqual(frontend.waitsFor, [{kind: "design", because: ["request"]}]);
  assert.equal(frontend.notBefore, "2027-01-09");
  assert.equal(frontend.quote.start, "2027-01-09");
  assert.equal(plan.finish, "2027-01-13");
});

test("follows and startsAfter on the same kind give one wait with both reasons", async () => {
  const {quote} = fixedQuotes({design: 5, frontend: 5});
  const plan = await TeamSchedule.plan({
    packages: [{kind: "design", size: "standard", follows: null}, {kind: "frontend", size: "standard", follows: "design"}],
    uncovered: [],
    assignment: {design: "mina", frontend: "jp"},
    startsAfter: rules({jp: {frontend: ["design"]}}),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.steps[1].waitsFor, [{kind: "design", because: ["request", "member-rule"]}]);
  assert.equal(plan.steps[1].notBefore, "2027-01-09");
});

test("startsAfter alone adds a wait, and a kind not in the job is ignored", async () => {
  const {quote} = fixedQuotes({design: 3, frontend: 5});
  const plan = await TeamSchedule.plan({
    packages: [{kind: "frontend", size: "standard", follows: null}, {kind: "design", size: "small", follows: null}],
    uncovered: [],
    assignment: {design: "mina", frontend: "jp"},
    startsAfter: rules({jp: {frontend: ["design", "copy"]}}),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.order, ["design", "frontend"]);
  assert.deepEqual(plan.steps[0].waitsFor, [{kind: "design", because: ["member-rule"]}]);
  assert.equal(plan.steps[0].notBefore, "2027-01-07");
});

test("startsAfter depends on who takes the package", async () => {
  const {quote} = fixedQuotes({design: 3, frontend: 5});
  const input = {
    packages: [{kind: "frontend", size: "standard", follows: null}, {kind: "design", size: "small", follows: null}],
    uncovered: [],
    startsAfter: rules({jp: {frontend: ["design"]}}),
    quote: quote,
  };
  const withJp = await TeamSchedule.plan({...input, assignment: {design: "mina", frontend: "jp"}});
  const withTomas = await TeamSchedule.plan({...input, assignment: {design: "mina", frontend: "tomas"}});
  assert.equal(withJp.steps[0].notBefore, "2027-01-07");
  assert.equal(withTomas.steps[0].notBefore, null);
  assert.deepEqual(withTomas.steps[0].waitsFor, []);
});

test("one member's packages run one after another in working order", async () => {
  const {quote, calls} = fixedQuotes({translation: 4, copy: 2, design: 5});
  const plan = await TeamSchedule.plan({
    packages: [
      {kind: "translation", size: "standard", follows: null},
      {kind: "copy", size: "standard", follows: null},
      {kind: "design", size: "standard", follows: null},
    ],
    uncovered: [],
    assignment: {translation: "aiko", copy: "aiko", design: "mina"},
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.order, ["translation", "copy", "design"]);
  assert.deepEqual(plan.steps[1].waitsFor, [{kind: "translation", because: ["same-member"]}]);
  assert.equal(plan.steps[1].notBefore, "2027-01-08");
  assert.equal(plan.steps[1].quote.finish, "2027-01-09");
  // Mina's design does not wait for Aiko.
  assert.equal(plan.steps[2].notBefore, null);
  assert.equal(plan.finish, "2027-01-09");
  assert.deepEqual(calls.map((call) => call.kind), ["translation", "copy", "design"]);
});

test("a same-member wait joins an existing wait on the same kind", async () => {
  const {quote} = fixedQuotes({translation: 4, copy: 2});
  const plan = await TeamSchedule.plan({
    packages: [{kind: "copy", size: "standard", follows: "translation"}, {kind: "translation", size: "standard", follows: null}],
    uncovered: [],
    assignment: {translation: "aiko", copy: "aiko"},
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.order, ["translation", "copy"]);
  assert.deepEqual(plan.steps[0].waitsFor, [{kind: "translation", because: ["request", "same-member"]}]);
  assert.deepEqual(plan.steps[1].waitsFor, []);
});

test("notBefore is the latest nextStart of everything a package waits for", async () => {
  const {quote} = fixedQuotes({design: 5, copy: 2, frontend: 3});
  const plan = await TeamSchedule.plan({
    packages: [
      {kind: "design", size: "standard", follows: null},
      {kind: "copy", size: "small", follows: null},
      {kind: "frontend", size: "standard", follows: "copy"},
    ],
    uncovered: [],
    assignment: {design: "mina", copy: "aiko", frontend: "jp"},
    startsAfter: rules({jp: {frontend: ["design"]}}),
    quote: quote,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.steps[2].waitsFor, [
    {kind: "copy", because: ["request"]},
    {kind: "design", because: ["member-rule"]},
  ]);
  assert.equal(plan.steps[2].notBefore, "2027-01-09");
  assert.equal(plan.finish, "2027-01-11");
});

test("packages that wait for each other cannot be dated", async () => {
  const {quote, calls} = fixedQuotes({design: 5, frontend: 5, copy: 2});
  const plan = await TeamSchedule.plan({
    packages: [
      {kind: "copy", size: "small", follows: null},
      {kind: "frontend", size: "standard", follows: null},
      {kind: "design", size: "standard", follows: "frontend"},
    ],
    uncovered: [],
    assignment: {design: "mina", frontend: "jp", copy: "aiko"},
    startsAfter: rules({jp: {frontend: ["design"]}}),
    quote: quote,
  });
  assert.equal(plan.ok, false);
  assert.equal(plan.code, "order-loop");
  assert.deepEqual(plan.kinds, ["frontend", "design"]);
  assert.equal(plan.text, "frontend, design wait for each other.");
  assert.equal(calls.length, 0);
});

test("a package that waits for one nobody takes cannot be dated", async () => {
  const {quote, calls} = fixedQuotes({frontend: 5});
  const byRule = await TeamSchedule.plan({
    packages: [{kind: "frontend", size: "standard", follows: null}],
    uncovered: ["design"],
    assignment: {frontend: "jp"},
    startsAfter: rules({jp: {frontend: ["design"]}}),
    quote: quote,
  });
  assert.equal(byRule.ok, false);
  assert.equal(byRule.code, "waits-for-uncovered");
  assert.deepEqual(byRule.kinds, ["frontend", "design"]);
  assert.equal(byRule.text, "frontend waits for design, which nobody on this team takes.");
  const byRequest = await TeamSchedule.plan({
    packages: [{kind: "frontend", size: "standard", follows: "design"}],
    uncovered: ["design"],
    assignment: {frontend: "jp"},
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(byRequest.code, "waits-for-uncovered");
  assert.equal(calls.length, 0);
  // An uncovered kind nobody waits for is fine.
  const free = await TeamSchedule.plan({
    packages: [{kind: "frontend", size: "standard", follows: null}],
    uncovered: ["design"],
    assignment: {frontend: "jp"},
    startsAfter: rules(),
    quote: quote,
  });
  assert.equal(free.ok, true);
});

test("a refused quote stops the plan and says who and from when", async () => {
  const {quote} = fixedQuotes({design: 5, frontend: 5});
  const refusing = async (member, item, notBefore) => {
    if (item.kind === "frontend") {
      return {ok: false, reason: "JP is booked then."};
    }
    return quote(member, item, notBefore);
  };
  const plan = await TeamSchedule.plan({
    packages: [{kind: "design", size: "standard", follows: null}, {kind: "frontend", size: "standard", follows: "design"}],
    uncovered: [],
    assignment: {design: "mina", frontend: "jp"},
    startsAfter: rules(),
    quote: refusing,
  });
  assert.deepEqual(plan, {
    ok: false,
    code: "quote-refused",
    kinds: ["frontend"],
    text: "JP is booked then.",
    member: "jp",
    notBefore: "2027-01-09",
  });
  const silent = await TeamSchedule.plan({
    packages: [{kind: "design", size: "standard", follows: null}],
    uncovered: [],
    assignment: {design: "mina"},
    startsAfter: rules(),
    quote: () => null,
  });
  assert.equal(silent.code, "quote-refused");
  assert.equal(silent.text, "No quote.");
  assert.equal(silent.notBefore, null);
});

test("a synchronous quote function works too, and the module has no imports", async () => {
  const plan = await TeamSchedule.plan({
    packages: [{kind: "design", size: "small", follows: null}],
    assignment: {design: "mina"},
    startsAfter: () => undefined,
    quote: () => ({ok: true, start: "2027-01-04", finish: "2027-01-05", nextStart: "2027-01-06"}),
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.finish, "2027-01-05");
  const {readFile} = await import("node:fs/promises");
  const source = await readFile(new URL("../src/schedule.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\b/m);
  assert.deepEqual(TeamSchedule.BECAUSE, ["request", "member-rule", "same-member"]);
});
