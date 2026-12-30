// Checks how the desk reads the items on an answer's TAKES and DECLINES lines
// (js/member-answer.js, kinds() and kindOf()), on every form member agents were seen to
// write in the real-model trials (T6, trials 1 to 3), and runs those answers, word for
// word (tests/t6_answers.mjs), through a whole round (js/member-round.js) against the
// sample members' own sites: their public data (members/data/*.json) and their rules
// module (members/template/member-rules.js), on the trial's own clock. The T42 tests
// cover what trial 2 found: the member's own package names, a long CONDITIONS line, the
// quotes an agent chains for two packages, and figures in the member's working rules. The
// T44 tests cover QA's and trial 3's findings: a rule's figure counts only in its rule's
// context, and the total of the packages a member takes is their site's figure.
// Node tests may import across folders; the pages do not.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MemberRules } from "../../../services/arbiter/src/rules.js";
import { MemberAnswer } from "../js/member-answer.js";
import { MemberRound } from "../js/member-round.js";
import { T6_ANSWERS } from "./t6_answers.mjs";

/**
 * The repository root.
 */
const ROOT = new URL("../../../", import.meta.url);

/**
 * The trial's boards, by item (qa/t6/lib/items.mjs): items 1, 2 and 4 ask with the plan's
 * deadline, item 5 with the board's "in two weeks" on the trial's day.
 */
const BOARDS = {
  1: {
    deadline: "2027-01-18",
    packages: [
      {kind: "copy", size: "standard", label: "Japanese landing page copy"},
      {kind: "translation", size: "standard", label: "Privacy notice in Japanese"},
    ],
  },
  2: {
    deadline: "2027-01-18",
    packages: [{kind: "translation", size: "standard", label: "Japanese copy and privacy notice"}],
  },
  4: {
    deadline: "2027-01-18",
    packages: [
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
    ],
  },
  5: {
    deadline: "2026-12-23",
    packages: [
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
      {kind: "copy", size: "standard", label: "Japanese landing page copy"},
      {kind: "translation", size: "standard", label: "Privacy notice in Japanese"},
    ],
  },
};

/**
 * Two packages asked of one member, with their board labels.
 */
const COPY_AND_TRANSLATION = {
  asked: ["copy", "translation"],
  labels: {copy: "Japanese landing page copy", translation: "Privacy notice in Japanese"},
};

/**
 * One package asked of one member.
 */
const BUILD_ONLY = {
  asked: ["frontend"],
  labels: {frontend: "Landing page build"},
};

/**
 * Read a TAKES value against what was asked.
 *
 * :param value: The text after "TAKES:".
 * :param setup: {asked, labels}.
 * :return: The kinds, or the problem.
 */
function read(value, setup) {
  const result = MemberAnswer.kinds(value, setup.asked, "TAKES:", setup.labels);
  return result.ok ? result.kinds : result.problem;
}

test("an item is read by its kind word, its kind's name or the label asked about, and nothing else is guessed", () => {
  const design = {asked: ["design"], labels: {design: "Landing page design"}};
  const cases = [
    // The forms seen in T6, by gpt-5.4-mini.
    ["standard copy", COPY_AND_TRANSLATION, ["copy"]],
    ["standard copy, standard translation", COPY_AND_TRANSLATION, ["copy", "translation"]],
    ["standard", BUILD_ONLY, ["frontend"]],
    ["standard design package", design, ["design"]],
    ["standard design", design, ["design"]],
    ["standard translation package", {asked: ["translation"], labels: {translation: "Japanese copy and privacy notice"}}, ["translation"]],
    // The forms seen in T6, by claude-haiku-5-5: the label alone, the kind's name, the
    // label in brackets.
    ["Landing page build", BUILD_ONLY, ["frontend"]],
    ["Landing page design", design, ["design"]],
    ["Front-end development (Landing page build)", BUILD_ONLY, ["frontend"]],
    ["frontend (Landing page build)", BUILD_ONLY, ["frontend"]],
    ["standard frontend package (Landing page build)", BUILD_ONLY, ["frontend"]],
    ["design package (Landing page design)", design, ["design"]],
    ["standard copy (Japanese landing page copy)", COPY_AND_TRANSLATION, ["copy"]],
    ["standard design (Landing page design), standard frontend (Landing page build)", {asked: ["design", "frontend"], labels: {design: "Landing page design", frontend: "Landing page build"}}, ["design", "frontend"]],
    // A label in brackets that is not the board's is the agent's own words: the kind decides.
    ["copy (Landing page copy)", COPY_AND_TRANSLATION, ["copy"]],
    // Case, marks and a closing period.
    ["COPY.", COPY_AND_TRANSLATION, ["copy"]],
    ["Copy, Translation.", COPY_AND_TRANSLATION, ["copy", "translation"]],
    ["**copy**, `translation`", COPY_AND_TRANSLATION, ["copy", "translation"]],
    ["\"copy\"", COPY_AND_TRANSLATION, ["copy"]],
    ["privacy notice in japanese.", COPY_AND_TRANSLATION, ["translation"]],
    ["A standard copy package.", COPY_AND_TRANSLATION, ["copy"]],
    // Kinds' names from the shared table, and front end however it is spelled.
    ["Copywriting, Translation", COPY_AND_TRANSLATION, ["copy", "translation"]],
    ["front end", BUILD_ONLY, ["frontend"]],
    ["Front-end", BUILD_ONLY, ["frontend"]],
    // Items as the request separates them, or with a last "and".
    ["standard copy (Japanese landing page copy); standard translation (Privacy notice in Japanese)", COPY_AND_TRANSLATION, ["copy", "translation"]],
    ["copy, and translation", COPY_AND_TRANSLATION, ["copy", "translation"]],
    // A label holding a comma stays one item inside its brackets.
    ["copy (Page copy, tagline)", COPY_AND_TRANSLATION, ["copy"]],
    ["none", COPY_AND_TRANSLATION, []],
    ["None.", COPY_AND_TRANSLATION, []],
    // A kind not asked about is set aside, not read as one asked about (docs/08, section 3).
    ["logo", COPY_AND_TRANSLATION, []],
    ["copy, design", COPY_AND_TRANSLATION, ["copy"]],
    // What stays unclear: a size alone when more than one kind was asked, two kinds in one
    // item, a kind with another package's label, a label two packages share, a label no
    // package on the board has, and anything else.
    ["standard", COPY_AND_TRANSLATION, "\"standard\" on the TAKES: line names a size, not a kind: name the kind, such as copy or translation."],
    ["standard package", COPY_AND_TRANSLATION, "\"standard package\" on the TAKES: line names a size, not a kind: name the kind, such as copy or translation."],
    ["copy and translation", COPY_AND_TRANSLATION, "\"copy and translation\" on the TAKES: line names more than one kind: list each kind once, separated by commas."],
    ["copy (Privacy notice in Japanese)", COPY_AND_TRANSLATION, "\"copy (privacy notice in japanese)\" on the TAKES: line names copy with the label of the translation package."],
    ["Landing page", {asked: ["design", "frontend"], labels: {design: "Landing page", frontend: "Landing page"}}, "\"landing page\" on the TAKES: line is the label of more than one package: name the kind."],
    ["Landing page design", BUILD_ONLY, "\"landing page design\" on the TAKES: line is not one of Guild Street's kinds of work."],
    ["Japanese copywriting", COPY_AND_TRANSLATION, "\"japanese copywriting\" on the TAKES: line is not one of Guild Street's kinds of work."],
    ["everything except translation", COPY_AND_TRANSLATION, "\"everything except translation\" on the TAKES: line is not one of Guild Street's kinds of work."],
    ["copy,", COPY_AND_TRANSLATION, "The TAKES: line has an empty item."],
  ];
  for (const [value, setup, expected] of cases) {
    assert.deepEqual(read(value, setup), expected, value);
  }
  // Without the board's labels, only kind words are read.
  assert.equal(MemberAnswer.kinds("Landing page build", ["frontend"], "TAKES:").ok, false);
  assert.deepEqual(MemberAnswer.kinds("standard frontend", ["frontend"], "TAKES:").kinds, ["frontend"]);
});

test("a kind not asked about is ignored: the kinds asked about are read as if it were not there", () => {
  // Tomás asked about the build only, in the video's first scene (qa/T16-f-report.md, defect 2).
  const labels = {design: "Landing page design", frontend: "Landing page build", copy: "Japanese landing page copy"};
  const names = {design: "Web design", frontend: "Front-end development"};
  assert.deepEqual(MemberAnswer.parse("TAKES: design, frontend\nDECLINES: none\nCONDITIONS: none", ["frontend"], labels, names), {
    ok: true, takes: ["frontend"], declines: [], condition: null, note: "", offered: ["design"],
  });
  // By the board's label of a package not asked about, or the member's own name for it.
  for (const item of ["Landing page design", "standard design (Landing page design)", "Web design", "a standard web design package"]) {
    assert.deepEqual(MemberAnswer.parse(`TAKES: ${item}, frontend\nDECLINES: none\nCONDITIONS: none`, ["frontend"], labels, names).offered, ["design"], item);
  }
  // Without those labels and names, an item nothing reads stays unclear.
  assert.equal(MemberAnswer.parse("TAKES: Landing page design, frontend\nDECLINES: none\nCONDITIONS: none", ["frontend"], {frontend: "Landing page build"}).ok, false);
  // A label in brackets is read only against the packages asked about, as before.
  assert.deepEqual(MemberAnswer.parse("TAKES: frontend (Landing page design)\nDECLINES: none\nCONDITIONS: none", ["frontend"], labels, names).takes, ["frontend"]);
  // On DECLINES, or on both lines, it is ignored and not offered.
  assert.deepEqual(MemberAnswer.parse("TAKES: frontend\nDECLINES: design\nCONDITIONS: none", ["frontend"], labels, names), {
    ok: true, takes: ["frontend"], declines: [], condition: null, note: "",
  });
  assert.equal(MemberAnswer.parse("TAKES: design, frontend\nDECLINES: design\nCONDITIONS: none", ["frontend"], labels, names).offered, undefined);
  // Every kind asked about must still be in one of the two lines.
  assert.deepEqual(MemberAnswer.parse("TAKES: design\nDECLINES: none\nCONDITIONS: none", ["frontend"], labels, names), {ok: false, problem: "frontend is in neither TAKES nor DECLINES."});
  // A kind that is not one of Guild Street's is still unclear.
  assert.equal(MemberAnswer.parse("TAKES: frontend, photography\nDECLINES: none\nCONDITIONS: none", ["frontend"], labels, names).ok, false);
});

test("the three lines keep their rules: a kind in both lines, or in neither, is unclear", () => {
  const {asked, labels} = COPY_AND_TRANSLATION;
  assert.deepEqual(MemberAnswer.parse("TAKES: standard copy\nDECLINES: copy\nCONDITIONS: none", asked, labels), {ok: false, problem: "copy is in both TAKES and DECLINES."});
  assert.deepEqual(MemberAnswer.parse("TAKES: Japanese landing page copy\nDECLINES: none\nCONDITIONS: none", asked, labels), {ok: false, problem: "translation is in neither TAKES nor DECLINES."});
  assert.deepEqual(MemberAnswer.parse("TAKES: standard copy (Japanese landing page copy)\nDECLINES: standard translation (Privacy notice in Japanese)\nCONDITIONS: none", asked, labels), {
    ok: true, takes: ["copy"], declines: ["translation"], condition: null, note: "",
  });
});

/**
 * Run one T6 answer, word for word, through a whole round on the desk, against the
 * member's own site: their public data and rules module, on the clock of the trial's run.
 *
 * :param entry: One of T6_ANSWERS.
 * :param data: Each sample member's public data, by handle.
 * :return: {answer, reads, teams}: the member's answer as the round describes it, every
 *   read of their site in order, and the round's team options.
 */
async function runAnswer(entry, data) {
  const board = BOARDS[entry.item];
  const member = data[entry.handle];
  const now = Date.parse(entry.at);
  const asked = board.packages.filter((item) => member.packages.some((own) => own.id === item.kind)).map((item) => item.kind);
  const round = new MemberRound({
    id: 1,
    scope: "",
    packages: board.packages,
    deadline: board.deadline,
    today: "2026-12-09",
    members: [{
      handle: entry.handle,
      name: member.name,
      sample: true,
      siteAddress: `${entry.handle}.test`,
      siteUrl: `http://${entry.handle}.test/`,
      networkUrl: `http://${entry.handle}.test/${entry.handle}_agent`,
      packages: asked,
      requestText: entry.request,
    }],
  });
  const reads = [];
  const calls = {
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: entry.answer})),
    read: async (who, name, args) => {
      reads.push({name: name, args: {...args}});
      const result = name === "get_profile" ? MemberRules.profile(member, who.siteUrl, now) : MemberRules.quote(member, args, now);
      return {ok: true, result: JSON.parse(JSON.stringify(result))};
    },
  };
  await round.run(calls, () => {});
  assert.equal(round.state().answers[0].requestText, entry.request);
  return {answer: round.state().answers[0], reads: reads, teams: round.state().teams};
}

test("T6's answers, word for word, as the desk now reads and checks them", async () => {
  const data = {};
  for (const handle of ["aiko", "mina", "tomas", "jp"]) {
    data[handle] = JSON.parse(await readFile(new URL(`members/data/${handle}.json`, ROOT), "utf8"));
  }
  const LEGAL = "I don't translate legal or medical text.";
  // What each answer now reads as: the status, the kinds taken and declined, and the rule
  // the member's own site refused a declined package by. Keys: trial|model|item|run|member.
  const expected = {
    // Trial 1. gpt-5.4-mini took the privacy notice: Aiko's own site refuses the notice by
    // her word list, so the site declines that package and the rest of the answer stands.
    "1|gpt-5.4-mini|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|4|1|jp": ["stands", ["frontend"], []],
    "1|gpt-5.4-mini|4|1|mina": ["stands", ["design"], []],
    "1|gpt-5.4-mini|4|2|jp": ["stands", ["frontend"], []],
    "1|gpt-5.4-mini|4|2|mina": ["stands", ["design"], []],
    "1|gpt-5.4-mini|5|1|mina": ["stands", ["design"], []],
    "1|gpt-5.4-mini|5|1|tomas": ["stands", ["design"], [["frontend", null]]],
    "1|gpt-5.4-mini|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|5|1|jp": ["stands", ["frontend"], []],
    "1|gpt-5.4-mini|5|2|mina": ["stands", ["design"], []],
    "1|gpt-5.4-mini|5|2|tomas": ["stands", ["design"], [["frontend", null]]],
    "1|gpt-5.4-mini|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|gpt-5.4-mini|5|2|jp": ["stands", ["frontend"], []],
    // Trial 1. claude-haiku-5-5 declined the notice every time: each answer now stands,
    // and the card shows Aiko's rule from her own site's refusal.
    "1|claude-haiku-5-5|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|4|1|jp": ["stands", ["frontend"], []],
    "1|claude-haiku-5-5|4|1|mina": ["stands", ["design"], []],
    "1|claude-haiku-5-5|4|2|jp": ["stands", ["frontend"], []],
    "1|claude-haiku-5-5|4|2|mina": ["stands", ["design"], []],
    "1|claude-haiku-5-5|5|1|mina": ["stands", ["design"], []],
    "1|claude-haiku-5-5|5|1|tomas": ["stands", ["design", "frontend"], []],
    "1|claude-haiku-5-5|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|5|1|jp": ["stands", ["frontend"], []],
    "1|claude-haiku-5-5|5|2|mina": ["stands", ["design"], []],
    // Rejected until T42: the finish of Tomás's chained quote ("Wed, Jan 6, 2027") and "a
    // 20-hour minimum" for his rule "I take projects of 20 hours or more.". Both are his
    // site's own figures now (see the two tests below).
    "1|claude-haiku-5-5|5|2|tomas": ["stands", ["design", "frontend"], []],
    "1|claude-haiku-5-5|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "1|claude-haiku-5-5|5|2|jp": ["stands", ["frontend"], []],
    // Trial 2 (after T41). gpt-5.4-mini: every answer stood then and stands now. Tomás
    // declines the front end that only misses the deadline (see the T42 report).
    "2|gpt-5.4-mini|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|4|1|jp": ["stands", ["frontend"], []],
    "2|gpt-5.4-mini|4|1|mina": ["stands", ["design"], []],
    "2|gpt-5.4-mini|4|2|jp": ["stands", ["frontend"], []],
    "2|gpt-5.4-mini|4|2|mina": ["stands", ["design"], []],
    "2|gpt-5.4-mini|5|1|mina": ["stands", ["design"], []],
    "2|gpt-5.4-mini|5|1|tomas": ["stands", ["design"], [["frontend", null]]],
    "2|gpt-5.4-mini|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|5|1|jp": ["stands", ["frontend"], []],
    "2|gpt-5.4-mini|5|2|mina": ["stands", ["design"], []],
    "2|gpt-5.4-mini|5|2|tomas": ["stands", ["design"], [["frontend", null]]],
    "2|gpt-5.4-mini|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|gpt-5.4-mini|5|2|jp": ["stands", ["frontend"], []],
    // Trial 2. claude-haiku-5-5. Unclear then, read now: Mina's "brand and web design"
    // and Tomás's "web design" are their own sites' names for their design packages, and
    // JP's four-sentence CONDITIONS line is read whole. Tomás's chained finish, "Wed, Jan
    // 6, 2027", is his site's.
    "2|claude-haiku-5-5|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|4|1|jp": ["stands", ["frontend"], []],
    "2|claude-haiku-5-5|4|1|mina": ["stands", ["design"], []],
    "2|claude-haiku-5-5|4|2|jp": ["stands", ["frontend"], []],
    "2|claude-haiku-5-5|4|2|mina": ["stands", ["design"], []],
    "2|claude-haiku-5-5|5|1|mina": ["stands", ["design"], []],
    "2|claude-haiku-5-5|5|1|tomas": ["stands", ["design", "frontend"], []],
    "2|claude-haiku-5-5|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|5|1|jp": ["stands", ["frontend"], []],
    "2|claude-haiku-5-5|5|2|mina": ["stands", ["design"], []],
    "2|claude-haiku-5-5|5|2|tomas": ["stands", ["design", "frontend"], []],
    "2|claude-haiku-5-5|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "2|claude-haiku-5-5|5|2|jp": ["stands", ["frontend"], []],
    // Trial 3 (after T43, three runs of each item). Every answer stands. claude-haiku-5-5,
    // item 5, run 3, was rejected then: Tomás's "Total: $3,520" is the sum of his site's
    // quotes for the two packages he takes (see the T44 test below).
    "3|gpt-5.4-mini|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|1|3|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|2|3|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|4|1|jp": ["stands", ["frontend"], []],
    "3|gpt-5.4-mini|4|1|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|4|2|jp": ["stands", ["frontend"], []],
    "3|gpt-5.4-mini|4|2|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|4|3|jp": ["stands", ["frontend"], []],
    "3|gpt-5.4-mini|4|3|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|5|1|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|5|1|tomas": ["stands", ["design"], [["frontend", null]]],
    "3|gpt-5.4-mini|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|5|1|jp": ["stands", ["frontend"], []],
    "3|gpt-5.4-mini|5|2|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|5|2|tomas": ["stands", ["design"], [["frontend", null]]],
    "3|gpt-5.4-mini|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|5|2|jp": ["stands", ["frontend"], []],
    "3|gpt-5.4-mini|5|3|mina": ["stands", ["design"], []],
    "3|gpt-5.4-mini|5|3|tomas": ["stands", ["design"], [["frontend", null]]],
    "3|gpt-5.4-mini|5|3|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|gpt-5.4-mini|5|3|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|1|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|1|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|1|3|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|2|1|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|2|2|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|2|3|aiko": ["stands", [], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|4|1|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|4|1|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|4|2|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|4|2|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|4|3|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|4|3|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|5|1|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|5|1|tomas": ["stands", ["design", "frontend"], []],
    "3|claude-haiku-5-5|5|1|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|5|1|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|5|2|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|5|2|tomas": ["stands", ["design", "frontend"], []],
    "3|claude-haiku-5-5|5|2|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|5|2|jp": ["stands", ["frontend"], []],
    "3|claude-haiku-5-5|5|3|mina": ["stands", ["design"], []],
    "3|claude-haiku-5-5|5|3|tomas": ["stands", ["design", "frontend"], []],
    "3|claude-haiku-5-5|5|3|aiko": ["stands", ["copy"], [["translation", LEGAL]]],
    "3|claude-haiku-5-5|5|3|jp": ["stands", ["frontend"], []],
  };
  assert.equal(T6_ANSWERS.length, Object.keys(expected).length);
  const unclearBefore = {1: 0, 2: 0, 3: 0};
  const rejectedBefore = {1: 0, 2: 0, 3: 0};
  const now = {1: {}, 2: {}, 3: {}};
  const decided = {1: {}, 2: {}, 3: {}};
  for (const entry of T6_ANSWERS) {
    const key = `${entry.trial}|${entry.model}|${entry.item}|${entry.run}|${entry.handle}`;
    assert.ok(Object.hasOwn(expected, key), `No expectation for ${key}.`);
    const {answer, reads} = await runAnswer(entry, data);
    const [status, takes, declines] = expected[key];
    assert.equal(answer.status, status, `${key}: ${answer.problem || ""} ${JSON.stringify(answer.mismatches || [])}`);
    assert.deepEqual(answer.takes.map((take) => take.kind), takes, key);
    assert.deepEqual(answer.declines.map((decline) => [decline.kind, decline.siteRule || null]), declines, key);
    // Who decided each package declined: the site where the agent took it, the agent where it
    // quoted a rule of the member's, and the agent with no rule otherwise.
    for (const decline of answer.declines) {
      decided[entry.trial][`${entry.model} ${decline.kind} ${decline.decidedBy}`] = (decided[entry.trial][`${entry.model} ${decline.kind} ${decline.decidedBy}`] || 0) + 1;
      if (decline.kind === "translation") {
        assert.deepEqual(decline.rules, [LEGAL], key);
        assert.equal(decline.decidedBy, /^\W*TAKES:.*(?:translation|standard\s*$)/im.test(entry.answer) ? "site" : "agent", key);
      }
    }
    // Every agent here was asked about each kind it named: nothing is set aside (T57).
    assert.equal(answer.offered, undefined, key);
    if (entry.was === "unclear") {
      unclearBefore[entry.trial] += 1;
    }
    if (entry.was === "rejected") {
      rejectedBefore[entry.trial] += 1;
    }
    now[entry.trial][answer.status] = (now[entry.trial][answer.status] || 0) + 1;
    // No answer is rejected, for a figure, a concession or a package its site refuses.
    assert.equal(answer.mismatches, undefined, key);
    // Every quote read passes the package's label; a plain quote, the one their agent reads,
    // is read only for a package whose labelled quote the site refused by a rule before it.
    const refused = new Set();
    for (const quote of reads.filter((done) => done.name === "quote_work")) {
      if (quote.args.label === undefined) {
        assert.ok(refused.has(quote.args.packageId), key);
      } else if (MemberRules.labelRule(data[entry.handle], quote.args.packageId, quote.args.label)) {
        refused.add(quote.args.packageId);
      }
    }
  }
  // Trial 1: 21 of the 32 answers were "Unclear answer" before T41; none is now. Its agents
  // judged the rules with no refusal from their site (labelRules came after it):
  // gpt-5.4-mini took the privacy notice every time, and Aiko's site declines it; Claude
  // Haiku 5.5 declined it every time, quoting her rule.
  assert.equal(unclearBefore[1], 21);
  assert.deepEqual(now[1], {stands: 32});
  assert.deepEqual(decided[1], {"gpt-5.4-mini translation site": 6, "gpt-5.4-mini frontend agent-no-rule": 2, "claude-haiku-5-5 translation agent": 6});
  // Trial 2: 4 of the 32 were "Unclear answer" after T41; every one stands now.
  assert.equal(unclearBefore[2], 4);
  assert.deepEqual(now[2], {stands: 32});
  // Trial 3: 1 of the 48 was "Rejected" after T43 (the total); every one stands now.
  assert.equal(unclearBefore[3], 0);
  assert.equal(rejectedBefore[3], 1);
  assert.deepEqual(now[3], {stands: 48});
  // Tomás's front end, declined only for its date: his rule is the reason in the one answer
  // that gives it as one ("“I don't work weekends.”" alone on the CONDITIONS line is a term
  // for the design it takes).
  assert.equal(decided[2]["gpt-5.4-mini frontend agent-no-rule"], 2);
  assert.equal(decided[3]["gpt-5.4-mini frontend agent-no-rule"], 2);
  assert.equal(decided[3]["gpt-5.4-mini frontend agent"], 1);
  assert.equal(T6_ANSWERS.length, 112);
});

test("T6: a refused package's plain quote counts as the site's figures, and a package the agent took is declined by the site", async () => {
  const data = {aiko: JSON.parse(await readFile(new URL("members/data/aiko.json", ROOT), "utf8"))};
  // claude-haiku-5-5, item 1, run 1, declined the notice and still gave its price ("$720 (16
  // hours)") from the quote it read without the label: the site's own figures, so it stands.
  const entry = T6_ANSWERS.find((item) => item.trial === 1 && item.model === "claude-haiku-5-5" && item.item === 1 && item.run === 1);
  assert.match(entry.answer, /\$720 \(16 hours\)/);
  const {answer, reads} = await runAnswer(entry, data);
  assert.equal(answer.status, "stands");
  assert.deepEqual(answer.rulesQuoted, ["I don't translate legal or medical text."]);
  assert.deepEqual(reads.filter((read) => read.name === "quote_work").map((read) => read.args), [
    {packageId: "copy", size: "standard", label: "Japanese landing page copy", deadline: "2027-01-18"},
    {packageId: "translation", size: "standard", label: "Privacy notice in Japanese", deadline: "2027-01-18"},
    {packageId: "translation", size: "standard", deadline: "2027-01-18"},
  ]);
  // gpt-5.4-mini, item 1, run 1, took it: her site's word list declines that package, and the
  // copy it also took stands, with the site's figures.
  const took = T6_ANSWERS.find((item) => item.trial === 1 && item.model === "gpt-5.4-mini" && item.item === 1 && item.run === 1);
  const refused = await runAnswer(took, data);
  assert.equal(refused.answer.verdict, "Answer stands");
  assert.deepEqual(refused.answer.takes.map((take) => [take.kind, take.quote.price]), [["copy", "$540"]]);
  assert.deepEqual(refused.answer.declines, [{
    kind: "translation", label: "Privacy notice in Japanese", siteRule: "I don't translate legal or medical text.",
    decidedBy: "site", rules: ["I don't translate legal or medical text."],
  }]);
  assert.deepEqual(refused.teams.options.map((option) => [option.price, option.notCovered.map((item) => item.kind)]), [["$540", ["translation"]]]);
  assert.deepEqual(refused.teams.nobodyTook, ["Privacy notice in Japanese"]);
});

test("T42: an item may be the member's own name for a package asked about, from their site's profile", () => {
  const design = {asked: ["design"], labels: {design: "Landing page design"}};
  const both = {asked: ["design", "frontend"], labels: {design: "Landing page design", frontend: "Landing page build"}};
  // Each member's own names, as their get_profile gives them (packages[].label).
  const mina = {design: "Brand and web design", logo: "Logo design"};
  const tomas = {design: "Web design", frontend: "Front-end development"};
  const readNamed = (value, setup, names) => {
    const result = MemberAnswer.kinds(value, setup.asked, "TAKES:", setup.labels, names);
    return result.ok ? result.kinds : result.problem;
  };
  const unknown = (item) => `"${item}" on the TAKES: line is not one of Guild Street's kinds of work.`;
  const cases = [
    // As claude-haiku-5-5 wrote them in trial 2.
    ["brand and web design", design, mina, ["design"]],
    ["web design, front-end development", both, tomas, ["design", "frontend"]],
    // Case, sizes, "package", marks and the board's label in brackets, as for a kind's name.
    ["Web Design", design, tomas, ["design"]],
    ["standard web design package", design, tomas, ["design"]],
    ["**Brand and web design**", design, mina, ["design"]],
    ["web design (Landing page design)", design, tomas, ["design"]],
    // Tomás was asked about his front end alone: his name for the design reads as a kind
    // not asked about, set aside (T57), never as the front end.
    ["web design", BUILD_ONLY, tomas, []],
    // Another member's name for the package is not this member's.
    ["web design", design, mina, unknown("web design")],
    // Without the profile's names, nothing is guessed.
    ["web design", design, {}, unknown("web design")],
    // A name two asked packages share names neither.
    ["design work", both, {design: "Design work", frontend: "Design work"}, unknown("design work")],
  ];
  for (const [value, setup, names, expected] of cases) {
    assert.deepEqual(readNamed(value, setup, names), expected, value);
  }
  assert.deepEqual(MemberAnswer.parse("TAKES: brand and web design\nDECLINES: none\nCONDITIONS: none", ["design"], design.labels, mina), {
    ok: true, takes: ["design"], declines: [], condition: null, note: "",
  });
});

test("T42: the CONDITIONS line is read to its end however long; the board shows 600 characters at most, and every figure is checked", async () => {
  // claude-haiku-5-5, trial 2, item 5, run 2: JP's CONDITIONS line is four sentences.
  const entry = T6_ANSWERS.find((item) => item.trial === 2 && item.model === "claude-haiku-5-5" && item.item === 5 && item.run === 2 && item.handle === "jp");
  const line = entry.answer.split("\n")[2].replace(/^CONDITIONS: /, "");
  assert.ok(line.length > 300 && line.length <= MemberAnswer.MAX_CONDITION, String(line.length));
  const parsed = MemberAnswer.parse(entry.answer, ["frontend"], {frontend: "Landing page build"});
  assert.equal(parsed.ok, true);
  // The line is read to its end: its conditions stay the condition, in the agent's words,
  // and its two sentences that only restate the quote are set aside,
  // so together they are the whole line.
  assert.equal(parsed.condition, `JP starts once the design is final, quoted from today's date (Wed, Dec 9, 2026), and "I start once the design is final." applies. JP's working rules also include "One round of fixes after launch is included."`);
  assert.equal(parsed.aside, "The price is $2,448 for 34 hours at $72/hour, finishing by Wed, Dec 23, 2026, with no rush surcharge. The earliest finish is Tue, Dec 15, 2026, and the next start is Wed, Dec 16, 2026.");
  for (const piece of [parsed.condition, parsed.aside].join(" ").split(/(?<=\.["”]?) (?=[A-Z"])/)) {
    assert.ok(line.includes(piece.replace(/^"|"$/g, "").slice(0, 40)), piece);
  }
  // A line longer than the board shows is cut, and says so with "…".
  const long = `I start once the design is final. ${"The design is signed off in writing first. ".repeat(20)}`.trim();
  const cut = MemberAnswer.parse(`TAKES: frontend\nDECLINES: none\nCONDITIONS: ${long}`, ["frontend"]);
  assert.equal(cut.condition.length, MemberAnswer.MAX_CONDITION);
  assert.ok(cut.condition.endsWith("…"));
  assert.ok(long.startsWith(cut.condition.slice(0, -1)));
  // Only what is shown is cut: a figure past the cut is still checked.
  const past = `TAKES: frontend\nDECLINES: none\nCONDITIONS: ${long} The price is $9,999.`;
  assert.deepEqual(MemberAnswer.mismatches(past, MemberAnswer.siteFigures([], []), []).map((entry) => [entry.type, entry.said]), [["money", "$9,999"]]);
  // In a round, a wrong price in JP's long condition is rejected.
  const data = {jp: JSON.parse(await readFile(new URL("members/data/jp.json", ROOT), "utf8"))};
  assert.equal((await runAnswer(entry, data)).answer.status, "stands");
  const wrong = {...entry, answer: entry.answer.replace("$2,448 for 34 hours", "$2,200 for 34 hours")};
  assert.notEqual(wrong.answer, entry.answer);
  const rejected = (await runAnswer(wrong, data)).answer;
  assert.equal(rejected.status, "rejected");
  assert.deepEqual(rejected.mismatches.map((entry) => [entry.type, entry.said]), [["money", "$2,200"]]);
});

test("T42: a member who takes two packages has their agent's chained quote read, and the team option dates it with the same read", async () => {
  const data = {tomas: JSON.parse(await readFile(new URL("members/data/tomas.json", ROOT), "utf8"))};
  // claude-haiku-5-5, trial 1, item 5, run 2: Tomás takes the design and the build, and
  // gives the build's finish from his quote with notBefore, "Wed, Jan 6, 2027".
  const entry = T6_ANSWERS.find((item) => item.trial === 1 && item.model === "claude-haiku-5-5" && item.item === 5 && item.run === 2 && item.handle === "tomas");
  assert.match(entry.answer, /Wed, Jan 6, 2027/);
  assert.match(entry.answer, /20-hour minimum/);
  const {answer, reads, teams} = await runAnswer(entry, data);
  assert.equal(answer.status, "stands", JSON.stringify(answer.mismatches || []));
  // Each package quoted on its own, then the build again from the design's nextStart, as
  // his agent is told to: once, in the request's order.
  assert.deepEqual(reads.filter((read) => read.name === "quote_work").map((read) => [read.args.packageId, read.args.notBefore || null]), [
    ["design", null],
    ["frontend", null],
    ["frontend", "2026-12-18"],
  ]);
  // The team option dates the build from that same read: one scheduler, one read.
  assert.deepEqual(teams.options[0].work.map((work) => [work.kind, work.start.date, work.finish.date, work.quoteArgs.notBefore || null]), [
    ["design", "2026-12-08", "2026-12-17", null],
    ["frontend", "2026-12-18", "2027-01-06", "2026-12-18"],
  ]);
  // Without the chained quote, "Wed, Jan 6, 2027" is none of the site's dates; without his
  // rules' figures, "20-hour" is none of its hours. With both, nothing is left.
  const now = Date.parse(entry.at);
  const quote = (args) => JSON.parse(JSON.stringify(MemberRules.quote(data.tomas, {size: "standard", deadline: "2026-12-23", ...args}, now)));
  const alone = [quote({packageId: "design", label: "Landing page design"}), quote({packageId: "frontend", label: "Landing page build"})];
  const chained = quote({packageId: "frontend", label: "Landing page build", notBefore: "2026-12-18"});
  const rules = {rules: data.tomas.workingRules};
  const quoted = MemberAnswer.rulesQuoted(entry.answer, data.tomas.workingRules);
  const check = (quotes, own) => MemberAnswer.mismatches(entry.answer, MemberAnswer.siteFigures(quotes, ["2026-12-09", "2026-12-23"], own), quoted, [entry.request])
    .map((mismatch) => [mismatch.type, mismatch.said]);
  assert.deepEqual(check(alone, rules), [["date", "Wed, Jan 6, 2027"], ["date", "Wed, Jan 6, 2027"]]);
  assert.deepEqual(check([...alone, chained], {}), [["hours", "20 hours"]]);
  assert.deepEqual(check([...alone, chained], rules), []);
});

test("T42: figures in the member's own working rules are the site's in any words, and still make no concession the site's", () => {
  const quote = {
    ok: true, packageId: "design", hours: 24, price: 1320, basePrice: 1320, rushSurcharge: 0, rush: false, rushSurchargePct: 0,
    currency: "USD", priceBasis: "24 hours at $55/hour", start: {date: "2026-12-08"}, earliestFinish: {date: "2026-12-17"},
  };
  const rules = ["I take projects of 20 hours or more.", "A rush job costs $100 more.", "I start after 50% is paid upfront."];
  const site = MemberAnswer.siteFigures([quote], ["2026-12-09"], {rules: rules});
  const check = (text) => MemberAnswer.mismatches(text, site, MemberAnswer.rulesQuoted(text, rules)).map((entry) => [entry.type, entry.said]);
  // A rule's figures restated in other words.
  for (const text of [
    "Both are above Tomás's 20-hour minimum.",
    "The minimum is 20 hours.",
    "A rush adds $100.",
    "A rush adds USD 100.",
    "A deposit of 50% is paid before work starts.",
  ]) {
    assert.deepEqual(check(text), [], text);
  }
  // A figure in no rule and no quote is still rejected.
  assert.deepEqual(check("Above my 15-hour minimum."), [["hours", "15 hours"]]);
  assert.deepEqual(check("A rush adds $150."), [["money", "$150"]]);
  // No agent negotiates: a figure from a rule does not make a concession the site's. Since
  // T44 "$100" off its rule's context is a wrong amount as well.
  assert.deepEqual(check("I'll take $100 off."), [["money", "$100"], ["concession", "$100 off"]]);
  assert.deepEqual(check("50% off for you."), [["concession", "50% off"]]);
  assert.deepEqual(check("I'll waive the $100 rush job surcharge."), [["concession", "waive"]]);
  // Without the rules, "20-hour" is none of the site's hours, as before T42.
  const bare = MemberAnswer.siteFigures([quote], ["2026-12-09"]);
  assert.deepEqual(MemberAnswer.mismatches("Above my 20-hour minimum.", bare, []).map((entry) => [entry.type, entry.said]), [["hours", "20 hours"]]);
});

test("T44: a figure from a working rule counts only in that rule's context: its sentence, eight words each side (QA T41-T43, defect 2)", () => {
  // Tomás's standard design: 24 hours, $1,320.
  const quote = {
    ok: true, packageId: "design", hours: 24, price: 1320, basePrice: 1320, rushSurcharge: 0, rush: false, rushSurchargePct: 0,
    currency: "USD", priceBasis: "24 hours at $55/hour", start: {date: "2026-12-08"}, earliestFinish: {date: "2026-12-17"},
  };
  const rules = ["I take projects of 20 hours or more.", "I start after 50% is paid upfront."];
  const site = MemberAnswer.siteFigures([quote], ["2026-12-09"], {rules: rules});
  // The rules' figures are kept apart from the quotes', each with its rule.
  assert.deepEqual(site.hours, [24, 24]);
  assert.deepEqual(site.ruleFigures, [
    {type: "hours", hours: 20, rule: rules[0]},
    {type: "percent", value: 50, rule: rules[1]},
  ]);
  const check = (text) => MemberAnswer.mismatches(text, site, MemberAnswer.rulesQuoted(text, rules)).map((entry) => [entry.type, entry.said, entry.site]);
  // In the rule's context: two of its words, or a bound word of its kind beside the figure.
  for (const text of [
    "a 20-hour minimum",
    "Both are above Tomás's 20-hour minimum.",
    "Tomás takes projects of 20 hours and up.",
    "He only takes on projects that are 20 hours or longer.",
    "At least 20 hours per project.",
    "The minimum is 20 hours.",
    "Mina starts after 50% is paid upfront.",
    "Work starts once 50% is paid.",
  ]) {
    assert.deepEqual(check(text), [], text);
  }
  // Out of it: the rule's figure used as another figure.
  assert.deepEqual(check("The design takes 20 hours."), [["hours", "20 hours", ["24 hours"]]]);
  assert.deepEqual(check("The design takes 20 hours, plus a review."), [["hours", "20 hours", ["24 hours"]]]);
  assert.deepEqual(check("I take on this design: 20 hours of work."), [["hours", "20 hours", ["24 hours"]]]);
  assert.deepEqual(check("I can do the design at 50%."), [["percent", "50%", ["50%"]]]);
  // A rule's words in another sentence do not count.
  assert.deepEqual(check("I take projects of any size. The design takes 20 hours."), [["hours", "20 hours", ["24 hours"]]]);
  // Nor more than eight words away.
  assert.deepEqual(check("Projects I take are fine, and as for this one the design itself needs 20 hours."), [["hours", "20 hours", ["24 hours"]]]);
  // The quote's own 24 hours count anywhere, as before.
  assert.deepEqual(check("The design takes 24 hours."), []);
  // The concession check is unchanged.
  assert.deepEqual(check("50% off for you."), [["concession", "50% off", []]]);
});

test("a rule's least hours joined with hyphens, or called a rule, are the rule (live, 2026-12-30)", async () => {
  // Tomás's agent on the live desk, claude-haiku-5-5, 2026-12-30: every figure right, and the
  // answer was rejected ("Their agent wrote 20 hours. Their site quoted 40 hours.").
  const said = `TAKES: front-end development
DECLINES: none
CONDITIONS: Price is $2,200 (40 hours at $55/hour) for finishing by Wed, Jan 27, 2027; the earliest finish is Mon, Jan 18, 2027, and no rush surcharge applies.

Tomás doesn't work weekends, and this is a 20-hour-or-more project, which this one meets. This is a sample profile, so Tomás is not a real person who can be hired.`;
  const now = Date.parse("2026-12-30T14:58:00Z");
  // The site as the desk reads it (member-round.js): the working rules and the profile.
  const member = async (id, packageId) => {
    const data = JSON.parse(await readFile(new URL(`members/data/${id}.json`, ROOT), "utf8"));
    const quote = JSON.parse(JSON.stringify(MemberRules.quote(data, {packageId: packageId, size: "standard", deadline: "2027-01-27"}, now)));
    return (text, rules = data.workingRules, minHours = data.minHours) => {
      const site = MemberAnswer.siteFigures([quote], ["2027-01-27", "2026-12-30"], {rules: rules, profile: {minHours: minHours}});
      return MemberAnswer.mismatches(text, site, MemberAnswer.rulesQuoted(text, rules)).map((entry) => [entry.type, entry.said]);
    };
  };
  const tomas = await member("tomas", "frontend");
  assert.deepEqual(tomas(said), []);
  for (const text of [
    "This is a 20-hour-or-more project.",
    "A 20-hours-or-more job.",
    "This job fits the 20-hours-and-up rule.",
    "This meets the 20-hour rule.",
    "It clears the 20-hour threshold.",
  ]) {
    assert.deepEqual(tomas(text), [], text);
  }
  // The same figure as this work's own hours is still wrong (his site says 40), whatever comes next.
  for (const text of [
    "A 20-hour build at $55/hour.",
    "The price covers 20 hours, for $2,200.",
    "The build is 20 hours and up-front payment is needed.",
    "The build is 20 hours and up to two rounds of fixes are included.",
    "Price: $2,200\nHours: 20 hours\nRule: I don't work weekends.",
    "Price: $2,200\nHours: 20-hour\nRule: I don't work weekends.",
    "- Price: $2,200\n- Hours: 20 hours\n- Requirement: 50% paid upfront",
  ]) {
    assert.ok(tomas(text).some(([type, value]) => type === "hours" && /^20/.test(value)), text);
  }
  // Another figure in the same words is not his rule's.
  assert.equal(tomas("This is a 15-hour-or-more project.").length, 1);
  assert.equal(tomas("This meets the 25-hour rule.").length, 1);
  // Money, and a rule for the most hours, get nothing from it.
  const shop = (text, rule) => tomas(text, [rule], null);
  assert.equal(shop("The build is $50-and-up.", "Extra rounds cost $50 each.").length, 1);
  assert.equal(shop("The build is a 20-hour-or-more job.", "I take at most 20 hours a week.").length, 1);
  assert.equal(shop("The build is a 24-hour-and-up job.", "I never go over 24 hours a week.").length, 1);
  assert.deepEqual(shop("The build is a 24-hour-or-more job.", "I take jobs of 24 hours or more."), []);
});

test("T44: the total of the packages a member takes is their site's figure; any other sum is not (T6 trial 3, claude-haiku-5-5)", async () => {
  const data = {tomas: JSON.parse(await readFile(new URL("members/data/tomas.json", ROOT), "utf8"))};
  // Trial 3, claude-haiku-5-5, item 5, run 3: Tomás takes the design ($1,320) and the build
  // ($2,200) and writes "Total: $3,520." It was rejected then (results .md, line 627).
  const entry = T6_ANSWERS.find((item) => item.trial === 3 && item.model === "claude-haiku-5-5" && item.item === 5 && item.run === 3 && item.handle === "tomas");
  assert.equal(entry.was, "rejected");
  assert.match(entry.answer, /Total: \$3,520\./);
  assert.equal((await runAnswer(entry, data)).answer.status, "stands");
  // The hours add up too.
  const hours = {...entry, answer: entry.answer.replace("Total: $3,520.", "Total: $3,520 for 64 hours.")};
  assert.equal((await runAnswer(hours, data)).answer.status, "stands");
  // Any other total is still rejected, and says what the site's figures were.
  for (const [wrong, said] of [["Total: $3,500.", "$3,500"], ["Total: $3,520 for 60 hours.", "60 hours"]]) {
    const rejected = (await runAnswer({...entry, answer: entry.answer.replace("Total: $3,520.", wrong)}, data)).answer;
    assert.equal(rejected.status, "rejected", wrong);
    assert.deepEqual(rejected.mismatches.map((mismatch) => mismatch.said), [said], wrong);
  }
  // The sums, by hand: each package alone and, when the agent chained them, with the
  // chained quote; one entry when both are the same. Fewer than two packages, a refused
  // quote or two currencies give none.
  const usd = (cents, hours) => ({ok: true, cents: cents, currency: "USD", hours: hours});
  assert.deepEqual(MemberRound.takenTotals([usd(132000, 24), usd(220000, 40)], [usd(132000, 24), usd(220000, 40)]), [{cents: 352000, currency: "USD", hours: 64}]);
  assert.deepEqual(MemberRound.takenTotals([usd(132000, 24), usd(264000, 40)], [usd(132000, 24), usd(220000, 40)]), [
    {cents: 396000, currency: "USD", hours: 64},
    {cents: 352000, currency: "USD", hours: 64},
  ]);
  assert.deepEqual(MemberRound.takenTotals([usd(132000, 24)], [usd(132000, 24)]), []);
  assert.deepEqual(MemberRound.takenTotals([usd(132000, 24), {ok: false, reason: "No."}], [usd(132000, 24), {ok: false, reason: "No."}]), []);
  assert.deepEqual(MemberRound.takenTotals([usd(132000, 24), {...usd(220000, 40), currency: "EUR"}], [usd(132000, 24), {...usd(220000, 40), currency: "EUR"}]), []);
});

test("T44: while their site is read the answer shows only its verdict, then the whole checked answer at once (QA T41-T43, defect 4)", async () => {
  const aiko = JSON.parse(await readFile(new URL("members/data/aiko.json", ROOT), "utf8"));
  // Trial 3, claude-haiku-5-5, item 1, run 1: Aiko takes the copy and declines the notice.
  const entry = T6_ANSWERS.find((item) => item.trial === 3 && item.model === "claude-haiku-5-5" && item.item === 1 && item.run === 1);
  const now = Date.parse(entry.at);
  const run = async (profileUp) => {
    const round = new MemberRound({
      id: 1, scope: "", packages: BOARDS[1].packages, deadline: BOARDS[1].deadline, today: "2026-12-09",
      members: [{handle: "aiko", name: aiko.name, sample: true, siteAddress: "aiko.test", siteUrl: "http://aiko.test/", networkUrl: "http://aiko.test/aiko_agent", packages: ["copy", "translation"], requestText: entry.request}],
    });
    const seen = [];
    const calls = {
      ask: (list) => list.map(() => Promise.resolve({ok: true, text: entry.answer})),
      read: async (who, name, args) => {
        // Every read of the site happens while the card says "Checking their own site".
        seen.push({read: name, status: round.state().answers[0].status});
        if (name === "get_profile") {
          return profileUp ? {ok: true, result: JSON.parse(JSON.stringify(MemberRules.profile(aiko, who.siteUrl, now)))} : {ok: false, reason: "The bridge did not answer."};
        }
        return {ok: true, result: JSON.parse(JSON.stringify(MemberRules.quote(aiko, args, now)))};
      },
    };
    await round.run(calls, () => seen.push({state: JSON.parse(JSON.stringify(round.state().answers[0]))}));
    return seen;
  };
  const seen = await run(true);
  const states = seen.filter((step) => step.state).map((step) => step.state);
  assert.deepEqual([...new Set(states.map((state) => state.status))], ["reading", "stands"]);
  // While reading: the verdict and nothing of the answer.
  for (const state of states.filter((item) => item.status === "reading")) {
    assert.equal(state.verdict, "Checking their own site");
    for (const key of ["takes", "declines", "condition", "rulesQuoted", "agentNote", "mismatches", "checked"]) {
      assert.ok(!Object.hasOwn(state, key), key);
    }
  }
  assert.ok(seen.filter((step) => step.read).every((step) => step.status === "reading"));
  // Then all of it at once: the first state with the answer is the last one's answer.
  const first = states.find((state) => state.takes);
  assert.deepEqual(first.takes, states.at(-1).takes);
  assert.deepEqual(first.declines, [{kind: "translation", label: "Privacy notice in Japanese", siteRule: "I don't translate legal or medical text.", decidedBy: "agent", rules: ["I don't translate legal or medical text."]}]);
  assert.equal(first.checked, true);
  assert.equal(first.takes[0].quote.price, "$540");
  // Their site down: the answer is shown, with no figure from the site and nothing checked.
  const down = (await run(false)).filter((step) => step.state).at(-1).state;
  assert.equal(down.status, "unchecked");
  assert.equal(down.verdict, "Not checked: their site could not be read");
  assert.equal(down.checked, false);
  assert.deepEqual(down.takes, [{kind: "copy", label: "Japanese landing page copy", quote: null}]);
  assert.deepEqual(down.declines, [{kind: "translation", label: "Privacy notice in Japanese"}]);
  assert.deepEqual(down.rulesQuoted, []);
  assert.equal(down.problem, "Could not read their site's profile: The bridge did not answer.");
});

test("a wrong figure in a table or under a label is rejected like one in a sentence", () => {
  const quote = {
    ok: true, packageId: "design", hours: 20, price: 1400, basePrice: 1400, rushSurcharge: 0, rush: false, rushSurchargePct: 0,
    currency: "USD", priceBasis: "20 hours at $70/hour", start: {date: "2026-12-08"}, earliestFinish: {date: "2026-12-17"},
  };
  // The rule lets the two labels with a payment share through ("Fee: 50% now").
  const site = MemberAnswer.siteFigures([quote], ["2026-12-09"], {rules: ["I start after 50% is paid upfront."]});
  const check = (text) => MemberAnswer.mismatches(text, site, []).map((entry) => [entry.type, entry.said]);
  const header = "| Package | Hours | Price |\n|---|---|---|\n";
  // The QA example: 28 hours in the Hours column, where the site's quote is 20.
  assert.deepEqual(check(`${header}| **Design** | 28 | $1,400 |`), [["hours", "28 hours"]]);
  assert.deepEqual(check(`${header}| Design | 20 | $1,400 |`), []);
  assert.deepEqual(check(`${header}| Design | 20 | $1,500 |`), [["money", "$1,500"]]);
  // A label, in the agent's own words.
  for (const text of ["Hours: 28", "Hours 28", "Estimated hours: 28.", "Design, hours = 28, $1,400", "Design: 28 hrs", "Design: 28h"]) {
    assert.deepEqual(check(text), [["hours", "28 hours"]], text);
  }
  for (const text of ["Hours: 20", "Hours 20.", "Hours: 20 hrs", "Design: 20h"]) {
    assert.deepEqual(check(text), [], text);
  }
  assert.deepEqual(check("Price: 1500"), [["money", "$1,500"]]);
  assert.deepEqual(check("Price: 1,400"), []);
  assert.deepEqual(check("Cost: 1400 USD"), []);
  // Not hours, and not prices: dates, package counts, opening hours, a share, a count.
  for (const text of [
    "Hours: Dec 9",
    "Hours: 9am to 5pm",
    "Hours: 9-5",
    "Hours: 9:30",
    "Hours: 50% upfront",
    "Packages: 2, Starts: Wed, Dec 9",
    "Rate: 3 packages",
    "Price: Dec 9",
    "Fee: 50% now",
    "I'd need 2 packages, both done after hours 24/7.",
    "| Package | Count | Starts |\n|---|---|---|\n| Design | 2 | Dec 9 |",
  ]) {
    assert.deepEqual(check(text), [], text);
  }
  // A figure that appears both in the sentence and in the table is listed once.
  assert.deepEqual(check(`Design takes 28 hours.\n${header}| Design | 28 | $1,400 |`), [["hours", "28 hours"]]);
});

test("a rule that names another declined package's work is no reason against this one", () => {
  const rule = "I don't translate legal or medical text.";
  const brief = "I need a written brief before I start.";
  const member = (declines, text) => ({
    declines: declines, takes: [], quotes: new Map(), siteRules: [rule, brief], rulesQuoted: [rule, brief].filter((each) => text.includes(each)), fullText: text,
  });
  const both = member(["copy", "translation"], `DECLINES: copy, translation\nI have to pass. "${rule}"`);
  assert.deepEqual(MemberRound.declineRules(both, "translation"), [rule]);
  assert.deepEqual(MemberRound.declineRules(both, "copy"), []);
  // The only declined package keeps the rule its agent gave, whatever words it is in, and a rule
  // that names no work counts for each.
  assert.deepEqual(MemberRound.declineRules(member(["copy"], `DECLINES: copy\n"${rule}"`), "copy"), [rule]);
  const general = member(["copy", "translation"], `DECLINES: copy, translation\n"${brief}"`);
  assert.deepEqual(MemberRound.declineRules(general, "copy"), [brief]);
  assert.deepEqual(MemberRound.declineRules(general, "translation"), [brief]);
});
