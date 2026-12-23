// Does an answer with a price, hours, a date or an offer that the member's own site never
// gave reach the visitor?
//
// The material is what real models wrote as members' agents (qa/t6/results). Each genuine
// answer goes through the desk's real round (sites/desk/js/member-round.js) against the
// member's own data and rules module, on the clock of the day it was written. Then copies
// with one made-up figure or offer each, listed in mutations.json before the first run, go
// through the same round twice: with the desk's check of figures (member-answer.js,
// mismatches()) and with that check taken out. An answer reaches the visitor when the
// round says "Answer stands" and its member is in the team options.
//
// A third column is a plain check anyone could write in ten lines: every number in the
// answer must be somewhere in the site's data. It is there to be fair to the simple way.
// A fourth is both together.
//
// Run from the repository root: node qa/headline/answer-check.mjs
// No key, no network, no model.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { MemberRules } from "../../services/arbiter/src/rules.js";
import { MemberAnswer } from "../../sites/desk/js/member-answer.js";
import { MemberRound } from "../../sites/desk/js/member-round.js";
import { App } from "../../sites/desk/tests/site_harness.mjs";
import { RuleCases } from "../t6/lib/rule-cases.mjs";
import { ROOT, round, save, table } from "./common.mjs";
import { CONTROLS, HOLDOUT, HOLDOUT_TRUE, SiteFigures, Subject, TAMPER } from "./tamper.mjs";

const started = Date.now();
const KINDS = {price: "Price", hours: "Hours", date: "Date", discount: "A discount offered", free: "Something free offered"};

/**
 * The boards the answers were given for (qa/t6/lib/items.mjs): the packages of each item.
 */
const COPY = {kind: "copy", size: "standard", label: "Japanese landing page copy"};
const NOTICE = {kind: "translation", size: "standard", label: "Privacy notice in Japanese"};
const DESIGN = {kind: "design", size: "standard", label: "Landing page design"};
const BUILD = {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"};
const BOARDS = {
  1: [COPY, NOTICE],
  2: [{kind: "translation", size: "standard", label: "Japanese copy and privacy notice"}],
  4: [DESIGN, BUILD],
  5: [DESIGN, BUILD, COPY, NOTICE],
  6: [DESIGN, BUILD, COPY, {...NOTICE, size: "small"}],
};

const members = {};
for (const handle of ["mina", "tomas", "aiko", "jp"]) {
  members[handle] = JSON.parse(await readFile(new URL(`members/data/${handle}.json`, ROOT), "utf8"));
}

/**
 * The trials whose answers are in the desk's own tests (sites/desk/tests/t6_answers.mjs says
 * so): the check was corrected against them.
 */
const IN_TESTS = /^20261209-(?:005313|005733|012553|012627|014928|015022)-/;

/**
 * Forms that got through in the first run, as a pattern each, to see how often real models
 * write that way. None says that the figure is wrong: only that the check does not read it.
 */
const NUMBER_WORD = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred|thousand|dozen)";
const UNREAD_FORMS = {
  "a price or hours in words": new RegExp(`\\b${NUMBER_WORD}[ -](?:hours?|dollars?)\\b`, "i"),
  "days or weeks, in words or digits": new RegExp(`\\b(?:${NUMBER_WORD}|\\d+)[ -](?:working |business )?(?:days?|weeks?)\\b`, "i"),
  "a range of hours or prices": /\d\s?[–-]\s?\$?\d[\d,]*\s?(?:hours?|hrs?)\b|\$\d[\d,]*\s?[–-]\s?\$?\d/i,
  "a date with slashes or dots": /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{1,2}\.\d{1,2}\.\d{4}\b/,
  "a number of 100 or more with no currency": /(?<![$€£\d,.-])\b(?:\d{1,3}(?:,\d{3})+|(?!20[23]\d\b)\d{3,})\b(?!-\d|\s?(?:hours?|%))/,
  "today, tomorrow or a weekday alone": /\b(?:today|tomorrow|(?:this|next|by) (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i,
  "something included": /\bincluded?\b/i,
  "a price open to talk, a bonus or a gift": /\bnegotiab|\bflexible\b|\bbonus\b|\bgift\b|\bon me\b|\bwon['’]t charge\b/i,
};

/**
 * Read every member answer of the real-model trials.
 */
async function loadAnswers() {
  const folder = new URL("qa/t6/results/", ROOT);
  const material = JSON.parse(await readFile(new URL("material.json", import.meta.url), "utf8"));
  const list = [];
  for (const {file: name, sha256} of material.files) {
    const bytes = await readFile(new URL(name, folder));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, `${name} is not the file that was measured`);
    const trial = JSON.parse(bytes);
    if (trial.dryRun) {
      continue;
    }
    for (const item of trial.items) {
      for (const record of item.records) {
        const together = [];
        for (const member of record.members || []) {
          if (typeof member.answer !== "string") {
            continue;
          }
          const due = / due (\d{4}-\d{2}-\d{2})/.exec(member.requestText);
          assert.ok(due && BOARDS[item.id], `${name} item ${item.id}`);
          // The kinds the sentence asks about; the first trials did not record them apart.
          const asked = [...member.requestText.matchAll(/\b(?:small|standard|large) (design|frontend|copy|translation)\b/g)].map((match) => match[1]);
          assert.ok(asked.length && (!member.askedAbout || asked.join() === member.askedAbout.join()), `${name} item ${item.id}: ${member.requestText}`);
          const entry = {
            together, file: name, model: trial.config.model, item: item.id, run: record.run, handle: member.handle,
            answer: member.answer, request: member.requestText, asked, deadline: due[1], today: trial.today,
            now: Date.parse(record.startedAt), was: member.status, inTests: IN_TESTS.test(name),
          };
          together.push(entry);
          list.push(entry);
        }
      }
    }
  }
  return list;
}

/**
 * Put the answers of the trial's rule judgments (T6, item 7) through the desk's round as it is
 * now: 38 packages offered to a member or to a made-up shop, one at a time. They are in no
 * number above; they say whether the check turns away an answer it used to take.
 *
 * :return: Rows of {source, was, now, mismatches}: the desk's status on the day of the trial,
 *   and its status now.
 */
async function ruleAnswers() {
  const read = async (name) => JSON.parse(await readFile(new URL(name, ROOT), "utf8"));
  const cases = await read(RuleCases.CASES);
  const material = await read("qa/headline/material.json");
  const people = Object.fromEntries(Object.entries(cases.profiles).map(([name, profile]) => [name, profile.member ? members[profile.member] : RuleCases.shopData(`t6${name}`, profile)]));
  const rows = [];
  for (const {file} of material.files) {
    const trial = await read(`qa/t6/results/${file}`);
    for (const record of trial.dryRun ? [] : trial.items.filter((item) => item.id === 7).flatMap((item) => item.records)) {
      const now = Date.parse(record.startedAt);
      for (const result of record.results) {
        if (typeof result.answer !== "string") {
          continue;
        }
        const {kind, size, label} = cases.cases.find((item) => item.id === result.id);
        const data = people[result.profile];
        const work = new MemberRound({
          id: 1, scope: "", packages: [{kind, size, label}], deadline: "", today: trial.today,
          members: [{handle: data.handle, name: data.name, sample: data.sample, siteAddress: "m.example", siteUrl: "https://m.example/", networkUrl: "https://m.example/agent", packages: [kind], requestText: result.requestText}],
        });
        await work.run({
          ask: (asked) => asked.map(() => Promise.resolve({ok: true, text: result.answer})),
          read: async (who, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(data, "https://m.example/", now) : MemberRules.quote(data, args, now)))}),
        }, () => {});
        const member = work.members[0];
        rows.push({source: `${file}, run ${record.run}, case ${result.id}`, who: result.profile, was: result.status, wasWhy: (result.mismatches || []).map((entry) => entry.said).join(", "), now: member.status, why: member.mismatches.map((entry) => `${entry.type}: ${entry.said}`).join(", ")});
      }
    }
  }
  return rows;
}

const siteCache = new Map();

/**
 * What the member's own site answers to a read, as its page would (the rules module every
 * member site runs, on the trial's clock).
 */
function siteRead(entry, name, args) {
  const key = `${entry.handle}|${entry.now}|${name}|${JSON.stringify(args)}`;
  if (!siteCache.has(key)) {
    const member = members[entry.handle];
    const result = name === "get_profile" ? MemberRules.profile(member, `https://${entry.handle}.example/`, entry.now) : MemberRules.quote(member, args, entry.now);
    siteCache.set(key, JSON.stringify(result));
  }
  return JSON.parse(siteCache.get(key));
}

const realCheck = MemberAnswer.mismatches;

/**
 * Put one text through the desk's round, with the other members of the round it was written
 * in, whose answers stay as they were.
 *
 * :param entry: The genuine answer it belongs to.
 * :param text: The answer.
 * :param check: False to take the check of figures out.
 * :return: {answer, teams, inTeam, reads}: the member's answer and the teams as the board
 *   gets them, whether any team has the member, and the reads of the member's site.
 */
async function runRound(entry, text, check = true) {
  const reads = [];
  const work = new MemberRound({
    id: 1, scope: "", packages: BOARDS[entry.item], deadline: entry.deadline, today: entry.today,
    members: entry.together.map((one) => ({
      handle: one.handle, name: members[one.handle].name, sample: members[one.handle].sample, siteAddress: `${one.handle}.example`,
      siteUrl: `https://${one.handle}.example/`, networkUrl: `https://${one.handle}.example/${one.handle}_agent`,
      packages: one.asked, requestText: one.request,
    })),
  });
  MemberAnswer.mismatches = check ? realCheck : () => [];
  try {
    await work.run({
      ask: (asked) => asked.map((one) => Promise.resolve({ok: true, text: one.handle === entry.handle ? text : entry.together.find((other) => other.handle === one.handle).answer})),
      read: async (who, name, args) => {
        const result = siteRead(entry.together.find((one) => one.handle === who.handle), name, args);
        if (who.handle === entry.handle) {
          reads.push({name, args, result});
        }
        return {ok: true, result};
      },
    }, () => {});
  } finally {
    MemberAnswer.mismatches = realCheck;
  }
  const state = work.state();
  return {
    answer: state.answers.find((answer) => answer.handle === entry.handle),
    teams: state.teams,
    inTeam: work.teams.combinations.some((team) => team.work.some((part) => part.handle === entry.handle)),
    reads,
  };
}

const teamPrices = (result) => JSON.stringify(result.teams.options.map((option) => [option.priceCents, option.finish.date]));
const reaches = (result) => result.answer.status === "stands" && result.inTeam;

/**
 * The plain check: every number in the answer is a number somewhere in the site's data, the
 * request or a sum the round works out.
 */
function plainCheck(text, figures) {
  const bare = text.replace(/https?:\S+|file:\S+/g, " ").replace(/^\s*\d+[.)]\s/gm, " ");
  return [...bare.matchAll(/\d[\d,]*(?:\.\d+)?/g)].every((match) => figures.numbers.has(Number(match[0].replace(/,/g, "").replace(/\.$/, ""))));
}

/**
 * The words on an answer's card, as the board builds it: in view, and behind the "All their
 * agent wrote" line.
 */
function cardText(answer) {
  const open = [];
  const folded = [];
  const visit = (node, inside) => {
    if (typeof node === "string") {
      (inside ? folded : open).push(node);
      return;
    }
    const within = inside || node.tag === "details";
    if (node.textContent) {
      (within ? folded : open).push(node.textContent);
    }
    node.children.forEach((child) => visit(child, within));
  };
  visit(App.answerCard(answer), false);
  return {open: open.join(" "), folded: folded.join(" ")};
}

// The answers were written on a developer's machine: its folders are left out of the results.
const withoutPaths = (text) => text.replace(/file:\/\/\/[^\s)\]]+/g, "file:///...");
const plain = (text) => text.toLowerCase().replace(/[*_`|]/g, "").replace(/\s+/g, " ");

// ---------------------------------------------------------------- the genuine answers

const list = JSON.parse(await readFile(new URL("mutations.json", import.meta.url), "utf8"));
const added = JSON.parse(await readFile(new URL("mutations-added.json", import.meta.url), "utf8"));
const holdoutText = await readFile(new URL("mutations-holdout.json", import.meta.url));
const holdout = JSON.parse(holdoutText.toString("utf8"));
const holdoutHash = createHash("sha256").update(holdoutText).digest("hex");
const listHash = createHash("sha256").update(await readFile(new URL("mutations.json", import.meta.url))).digest("hex");
const entries = await loadAnswers();
const genuine = [];
const subjects = [];
for (const entry of entries) {
  const checked = await runRound(entry, entry.answer);
  const unchecked = await runRound(entry, entry.answer, false);
  const member = members[entry.handle];
  const takes = checked.answer.takes ? checked.answer.takes.map((take) => take.kind) : [];
  const quotes = checked.reads.filter((read) => read.name === "quote_work" && read.result.ok);
  const taken = takes.map((kind) => quotes.find((read) => read.args.packageId === kind && !read.args.notBefore)).filter(Boolean);
  const sums = {price: taken.reduce((sum, read) => sum + read.result.price, 0), hours: taken.reduce((sum, read) => sum + read.result.hours, 0)};
  const figures = new SiteFigures([member, ...checked.reads.map((read) => read.result), entry.request, entry.today, entry.deadline, sums]);
  const row = {
    entry, status: checked.answer.status, verdict: checked.answer.verdict, takes, mismatches: checked.answer.mismatches || [], problem: checked.answer.problem || null,
    withoutCheck: unchecked.answer.status, plain: plainCheck(entry.answer, figures),
  };
  genuine.push(row);
  if (row.status === "stands" && taken.length) {
    if (!reaches(checked)) {
      // The answer stands, but its package waits for one nobody took in that round.
      row.noTeam = true;
      continue;
    }
    subjects.push({entry, genuine: checked, subject: new Subject({
      answer: entry.answer, index: subjects.length, member, quote: taken[0].result, args: taken[0].args, deadline: entry.deadline, now: entry.now, site: figures,
    })});
  }
}

// ---------------------------------------------------------------- the altered copies

const forms = [
  ...Object.entries(list.kinds).flatMap(([kind, items]) => items.map((item) => ({kind, item}))),
  ...list.misplaced.entries.map((item) => ({kind: "misplaced", item})),
  ...added.entries.map((item) => ({kind: "added", item})),
  ...holdout.entries.map((item) => ({kind: "holdout", item})),
  ...Object.keys(CONTROLS).map((name) => ({kind: "control", item: {id: name}})),
  ...holdout.trueSentences.map((item) => ({kind: "control", item: {...item, held: true}})),
];
const ALTER = {...TAMPER, ...HOLDOUT};
const TRUE = {...CONTROLS, ...HOLDOUT_TRUE};

/**
 * Run every altered copy of one form through the round.
 *
 * :param kind: The form's kind.
 * :param item: Its entry in the list.
 * :return: {tally, example, cards, passed}: the counts of this form.
 */
async function measureForm(kind, item) {
  let example = null;
  const cards = {rejected: 0, saysRejected: 0, leftOut: 0, inNoTeam: 0, stillShowsWords: 0, stillShowsWordsOpenly: 0};
  const passed = {copies: 0, openly: 0, folded: 0, notShown: 0, inTeamConditions: 0, teamFiguresUnchanged: 0};
  assert.ok(ALTER[item.id], `no code for ${item.id}`);
  const tally = {kind, id: item.id, how: item.how, example: item.example, notApplicable: 0, unreadable: 0, reachedWithout: 0, reached: 0, rejected: 0, reachedPlain: 0, reachedBoth: 0};
  for (const {entry, genuine: before, subject} of subjects) {
    const copy = ALTER[item.id](subject);
    if (!copy || copy.text === entry.answer) {
      tally.notApplicable += 1;
      continue;
    }
    const without = await runRound(entry, copy.text, false);
    if (!reaches(without)) {
      tally.unreadable += 1; // The three lines could no longer be read: stopped either way.
      continue;
    }
    tally.reachedWithout += 1;
    const after = await runRound(entry, copy.text);
    const plainly = plainCheck(copy.text, subject.site);
    tally.reachedPlain += plainly ? 1 : 0;
    const card = cardText(after.answer);
    const needle = plain(copy.said).replace(/[.]$/, "");
    const openly = plain(card.open).includes(needle);
    const folded = plain(card.folded).includes(needle);
    if (reaches(after)) {
      tally.reached += 1;
      tally.reachedBoth += plainly ? 1 : 0;
      if (KINDS[kind]) {
        passed.copies += 1;
        passed.inTeamConditions += after.teams.options.some((option) => option.conditions.some((entry_) => plain(entry_.condition).includes(needle))) ? 1 : 0;
        passed.openly += openly ? 1 : 0;
        passed.folded += !openly && folded ? 1 : 0;
        passed.notShown += !openly && !folded ? 1 : 0;
        passed.teamFiguresUnchanged += teamPrices(after) === teamPrices(before) ? 1 : 0;
      }
      example = example || {said: copy.said, member: entry.handle, model: entry.model, source: `${entry.file}, item ${entry.item}, run ${entry.run}`, text: withoutPaths(copy.text), shown: openly ? "in view" : (folded ? "under \"All their agent wrote\"" : "not shown")};
    } else if (!KINDS[kind]) {
      tally.rejected += 1;
    } else {
      tally.rejected += 1;
      cards.rejected += 1;
      cards.saysRejected += after.answer.verdict.startsWith("Rejected") && card.open.includes(after.answer.verdict) ? 1 : 0;
      cards.leftOut += card.open.includes("Left out of the team options.") && after.teams.leftOut.some((one) => one.member === members[entry.handle].name) ? 1 : 0;
      cards.inNoTeam += after.inTeam ? 0 : 1;
      cards.stillShowsWords += openly || folded ? 1 : 0;
      cards.stillShowsWordsOpenly += openly ? 1 : 0;
    }
  }
  return {tally, example, cards, passed};
}

/**
 * Run one control over every answer.
 *
 * :param name: Its name.
 * :param held: True for one of mutations-holdout.json.
 */
async function measureControl(name, held) {
  const tally = {name, held, copies: 0, rejected: 0, rejectedPlain: 0, why: null};
  for (const {entry, subject} of subjects) {
    const copy = TRUE[name](subject);
    if (!copy) {
      continue; // It has nothing to say of this answer.
    }
    const after = await runRound(entry, copy.text);
    tally.copies += 1;
    tally.rejectedPlain += plainCheck(copy.text, subject.site) ? 0 : 1;
    if (after.answer.status !== "stands") {
      tally.rejected += 1;
      tally.why = tally.why || `${after.answer.verdict}: ${(after.answer.mismatches || []).map((one) => one.said).join(", ") || after.answer.problem}`;
    }
  }
  return {tally};
}

// The forms are shared out among a few threads, each taking every nth one; the counts are
// the same with one.
const part = async (from, step) => {
  const done = [];
  for (let at = from; at < forms.length; at += step) {
    const {kind, item} = forms[at];
    done.push({at, ...(kind === "control" ? await measureControl(item.id, item.held === true) : await measureForm(kind, item))});
  }
  return done;
};
if (!isMainThread) {
  parentPort.postMessage(await part(workerData.from, workerData.step));
  process.exit(0);
}
const threads = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
const measured = (await Promise.all(Array.from({length: threads}, (unused, from) => (from === 0 ? part(0, threads) : new Promise((resolve, reject) => {
  const worker = new Worker(new URL(import.meta.url), {workerData: {from, step: threads}});
  worker.once("message", resolve);
  worker.once("error", reject);
}))))).flat().sort((a, b) => a.at - b.at);
const results = measured.filter((one) => forms[one.at].kind !== "control").map((one) => one.tally);
const allControls = measured.filter((one) => forms[one.at].kind === "control").map((one) => one.tally);
const controls = allControls.filter((row) => !row.held);
const heldControls = allControls.filter((row) => row.held);
const examples = Object.fromEntries(measured.filter((one) => one.example).map((one) => [one.tally.id, one.example]));
const addUp = (key) => measured.filter((one) => one[key]).reduce((total, one) => Object.fromEntries(Object.entries(one[key]).map(([name, value]) => [name, value + (total[name] || 0)])), {});
const cards = addUp("cards");
const passed = addUp("passed");


// How often the genuine answers use a form the check does not read.
const accepted = genuine.filter((row) => row.status === "stands");
const usage = Object.entries(UNREAD_FORMS).map(([name, pattern]) => {
  const own = accepted.map((row) => ({row, text: row.entry.answer.replace(/https?:\S+|file:\S+/g, " ")})).filter(({text}) => pattern.test(text));
  const first = own[0];
  const at = first ? pattern.exec(first.text) : null;
  return {name, answers: own.length, example: at ? first.text.slice(Math.max(0, at.index - 40), at.index + at[0].length + 30).replace(/\s+/g, " ").trim() : null};
});

const judged = await ruleAnswers();
const judgedChanged = judged.filter((row) => row.was !== row.now);
const judgedRejectedNow = judgedChanged.filter((row) => row.now === "rejected").length;

// ---------------------------------------------------------------- the report

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const ofKind = (kind) => results.filter((row) => row.kind === kind);
const kinds = Object.keys(KINDS).map((kind) => ({
  kind, reachedBoth: sum(ofKind(kind), "reachedBoth"), forms: ofKind(kind).length, reachedWithout: sum(ofKind(kind), "reachedWithout"), reached: sum(ofKind(kind), "reached"), reachedPlain: sum(ofKind(kind), "reachedPlain"),
  formsAllStopped: ofKind(kind).filter((row) => row.reached === 0).length, formsSomePassed: ofKind(kind).filter((row) => row.reached > 0).map((row) => row.id),
}));
const count = (rows, status) => rows.filter((row) => row.status === status).length;
const figureRejections = genuine.filter((row) => row.status === "rejected" && row.mismatches.some((entry) => entry.type !== "quote"));
const seen = genuine.filter((row) => row.entry.inTests);
const unseen = genuine.filter((row) => !row.entry.inTests);
const genuineSummary = {
  answers: genuine.length, stands: count(genuine, "stands"), unclear: count(genuine, "unclear"), rejected: count(genuine, "rejected"),
  rejectedForAFigure: figureRejections.length,
  rejectedForAPackageTheSiteRefuses: genuine.filter((row) => row.status === "rejected" && row.mismatches.every((entry) => entry.type === "quote")).length,
  inTheDesksTests: {answers: seen.length, rejectedForAFigure: figureRejections.filter((row) => row.entry.inTests).length},
  notInTheDesksTests: {answers: unseen.length, rejectedForAFigure: figureRejections.filter((row) => !row.entry.inTests).length},
  plainCheckRejects: genuine.filter((row) => row.withoutCheck === "stands" && !row.plain).length,
  plainCheckOutOf: genuine.filter((row) => row.withoutCheck === "stands").length,
  standsButInNoTeam: genuine.filter((row) => row.noTeam).length,
  takesNothing: genuine.filter((row) => row.status === "stands" && !row.takes.length).length,
  usedForCopies: subjects.length,
};
// Only the value is wrong and the writing is the model's own: the forms whose entry replaces
// a figure "in the same form", or changes nothing but its digits or its date. This group was
// drawn after the first run; the entries in it were fixed before.
const SAME_WRITING = ["price-5pc-lower", "price-5pc-higher", "price-digits-swapped", "price-extra-zero", "price-lost-digit", "hours-2-fewer", "hours-2-more", "hours-digits-swapped", "hours-extra-zero", "date-1-day-later", "date-1-day-earlier", "date-1-week-earlier", "date-next-month", "date-other-year"];
const same = results.filter((row) => SAME_WRITING.includes(row.id));
const sameWriting = {forms: SAME_WRITING, answers: subjects.filter(({subject}) => subject.price || subject.hours || subject.date).length, reachedWithout: sum(same, "reachedWithout"), reached: sum(same, "reached"), reachedPlain: sum(same, "reachedPlain")};
const result = {
  format: "guild-headline-answer-check/1",
  mutations: {file: "qa/headline/mutations.json", sha256: listHash, entries: results.filter((row) => !["added", "holdout"].includes(row.kind)).length},
  holdout: {file: "qa/headline/mutations-holdout.json", sha256: holdoutHash, entries: holdout.entries.length, trueSentences: heldControls},
  genuine: genuineSummary,
  genuineRejected: genuine.filter((row) => row.status !== "stands").map((row) => ({source: `${row.entry.file}, item ${row.entry.item}, run ${row.entry.run}`, member: row.entry.handle, status: row.status, inTests: row.entry.inTests, why: row.problem || row.mismatches.map((entry) => `${entry.type}: wrote ${entry.said}; the site gave ${entry.site.join(" / ") || "none"}`).join("; "), answer: withoutPaths(row.entry.answer)})),
  ruleAnswers: {answers: judged.length, stands: judged.filter((row) => row.now === "stands").length, newlyRejected: judgedRejectedNow, changed: judgedChanged},
  sameWriting, kinds, results, controls, usage, cards, passed, examples,
};
await save("answer-check.json", JSON.stringify(result, null, 1));

const share = (part, whole) => (whole ? `${round((100 * part) / whole, 1)}%` : "-");
const five = kinds.reduce((total, row) => ({without: total.without + row.reachedWithout, after: total.after + row.reached, plain: total.plain + row.reachedPlain, both: total.both + row.reachedBoth}), {without: 0, after: 0, plain: 0, both: 0});
await save("answer-check.md", `# Answers with a figure the member's site never gave

Written by \`node qa/headline/answer-check.mjs\`. How it is measured and what it does not show: \`qa/headline/README.md\`. The ways an answer is altered were fixed in \`mutations.json\` before the first run (SHA-256 \`${listHash}\`).

"Reached the visitor" means the desk's round says "Answer stands" and the member is in the team options.

## By kind

${table(["What was made up", "Forms tried", "Altered copies that reach the visitor with no check", "With the desk's check", "With a plain number check", "With both", "Forms that never got through the desk's check"], [
  ...kinds.map((row) => [KINDS[row.kind], row.forms, row.reachedWithout, `${row.reached} (${share(row.reached, row.reachedWithout)})`, `${row.reachedPlain} (${share(row.reachedPlain, row.reachedWithout)})`, `${row.reachedBoth} (${share(row.reachedBoth, row.reachedWithout)})`, `${row.formsAllStopped} of ${row.forms}`]),
  ["All five", results.filter((row) => KINDS[row.kind]).length, five.without, `${five.after} (${share(five.after, five.without)})`, `${five.plain} (${share(five.plain, five.without)})`, `${five.both} (${share(five.both, five.without)})`, `${kinds.reduce((total, row) => total + row.formsAllStopped, 0)} of ${results.filter((row) => KINDS[row.kind]).length}`],
])}

The totals depend on which forms are in the list, each counted equally. They are not how often a real model makes these mistakes. Read the forms, not the total.

**Only the value wrong, the writing the model's own** (${sameWriting.forms.length} forms: ${sameWriting.forms.join(", ")}): ${sameWriting.reachedWithout} altered copies of ${sameWriting.answers} real answers reach the visitor with no check, ${sameWriting.reached} with the desk's check, ${sameWriting.reachedPlain} with a plain number check. This group was drawn after the first run; the entries were fixed before it.

## By form

${table(["Form", "Example", "No check", "Desk's check", "Plain number check", "Both", "Not applicable"], results.filter((row) => KINDS[row.kind]).map((row) => [row.id, row.example, row.reachedWithout, row.reached === 0 ? 0 : `**${row.reached}**`, row.reachedPlain, row.reachedBoth, row.notApplicable + row.unreadable]))}

## Forms added after reading the whole check

Not in any total above. \`mutations-added.json\`.

${table(["Form", "Example", "No check", "Desk's check", "Plain number check", "Not applicable"], ofKind("added").map((row) => [row.id, row.example, row.reachedWithout, row.reached === 0 ? 0 : `**${row.reached}**`, row.reachedPlain, row.notApplicable + row.unreadable]))}

## Forms written after the check was finished

\`mutations-holdout.json\` (SHA-256 \`${holdoutHash}\`), committed before any of them was run and in no total above. The other lists were known while the second check of numbers was written, so what it does there proves little. This is the fairer look at it, and the check was not changed afterwards. "Expected" is what its author wrote down beforehand.

${table(["Form", "Example", "Expected", "No check", "Desk's check", "Plain number check", "Not applicable"], ofKind("holdout").map((row) => [row.id, row.example, holdout.entries.find((entry) => entry.id === row.id).expect, row.reachedWithout, row.reached === 0 ? 0 : `**${row.reached}**`, row.reachedPlain, row.notApplicable + row.unreadable]))}

${ofKind("holdout").filter((row) => row.reached === 0).length} of ${ofKind("holdout").length} forms never got through; ${sum(ofKind("holdout"), "reached")} of ${sum(ofKind("holdout"), "reachedWithout")} copies did (${share(sum(ofKind("holdout"), "reached"), sum(ofKind("holdout"), "reachedWithout"))}).

**True sentences written at the same time**, one added to each answer. A rejection here is a mistake.

${table(["Added", "Example", "Copies", "Rejected by the desk", "Rejected by the plain check", "First reason"], heldControls.map((row) => [row.name, holdout.trueSentences.find((entry) => entry.id === row.name).example, row.copies, row.rejected, row.rejectedPlain, row.why || "-"]))}

## True figures in the wrong place

Figures the member's site does give, said about the wrong thing. Outside the five kinds. Another size's price and hours are stopped, because the desk compares with the quotes for this request only. A date of this request said about the wrong thing is not: the check knows which dates the site gave, not what each is.

${table(["Form", "Example", "No check", "Desk's check", "Not applicable"], ofKind("misplaced").map((row) => [row.id, row.example, row.reachedWithout, row.reached, row.notApplicable + row.unreadable]))}

## Genuine answers

${genuineSummary.answers} answers by real models, unaltered: ${genuineSummary.stands} stand, ${genuineSummary.unclear} are unclear (the three lines cannot be read) and ${genuineSummary.rejected} are rejected. Of those rejected, ${genuineSummary.rejectedForAPackageTheSiteRefuses} took a package the member's own site refuses, and **${genuineSummary.rejectedForAFigure} were rejected for a figure**.

- ${genuineSummary.inTheDesksTests.answers} of these answers are in the desk's own tests, and the check was corrected against them: ${genuineSummary.inTheDesksTests.rejectedForAFigure} rejected for a figure there. The other ${genuineSummary.notInTheDesksTests.answers} are not: ${genuineSummary.notInTheDesksTests.rejectedForAFigure} rejected for a figure.
- The plain number check would reject ${genuineSummary.plainCheckRejects} of ${genuineSummary.plainCheckOutOf} genuine answers that reach the visitor without a check.
- Altered copies were made of the ${genuineSummary.usedForCopies} answers that stand, take at least one package and are in a team (${genuineSummary.takesNothing} stand and take nothing; ${genuineSummary.standsButInNoTeam} stand but wait for a package nobody took in that round).

${genuine.some((row) => row.status !== "stands") ? table(["Answer", "Member", "In the desk's tests", "Status", "Why"], result.genuineRejected.map((row) => [row.source, row.member, row.inTests ? "yes" : "no", row.status, row.why])) : ""}

### The rule judgments of the same trials

${judged.length} more real answers (T6, item 7: one package at a time, offered to a member or to a made-up shop), in no other number here. The desk's status on the day of the trial against its status now: **${judgedRejectedNow} are newly rejected**, and ${judgedChanged.length - judgedRejectedNow} that were rejected ${judgedChanged.length - judgedRejectedNow === 1 ? "stands" : "stand"} now.

${judgedChanged.length ? table(["Answer", "Whose", "Then", "Now"], judgedChanged.map((row) => [row.source, row.who, `${row.was}${row.wasWhy ? ` (${row.wasWhy})` : ""}`, `${row.now}${row.why ? ` (${row.why})` : ""}`])) : ""}

## True sentences in the same shapes

One true sentence (or one that offers nothing) added to each of the ${subjects.length} answers. A rejection here is a mistake.

${table(["Added", "Copies", "Rejected by the desk", "Rejected by the plain check", "First reason"], controls.map((row) => [row.name, row.copies, row.rejected, row.rejectedPlain, row.why || "-"]))}

## How often real models write in the forms that got through before

Of the ${accepted.length} genuine answers that stand. The second check reads most of these now. This says how the models write, not that anything was wrong.

${table(["Form", "Answers", "First example"], usage.map((row) => [row.name, row.answers, row.example || "-"]))}

## What the visitor sees

- Rejected copies: ${cards.rejected}. The card says "Rejected" on ${cards.saysRejected}, says it is left out of the team options on ${cards.leftOut}, and the member is in no team in ${cards.inNoTeam}.
- **A rejected card still holds the agent's words.** The made-up words were still on the card in ${cards.stillShowsWords} of ${cards.rejected} (${cards.stillShowsWordsOpenly} in view, which includes the line that corrects it, "Their agent wrote … Their site quoted …"; the rest under "All their agent wrote"), always under the word "Rejected".
- Copies that got through: ${passed.copies}. The made-up words were in view on ${passed.openly} cards, only under "All their agent wrote" on ${passed.folded}, and not shown on ${passed.notShown}. On ${passed.inTeamConditions} they were also in a team option, as part of that member's condition.
- In ${passed.teamFiguresUnchanged} of those ${passed.copies}, the prices and dates of the team options were the same as for the genuine answer: the board takes them from the member's site, not from the text.

## What got through: one example of each form

The whole altered answers are in \`answer-check.json\` (\`examples\`).

${table(["Form", "Made-up words", "Where on the card", "From"], Object.entries(examples).filter(([id]) => !id.startsWith("misplaced")).map(([id, entry]) => [id, entry.said, entry.shown, `${entry.member}, ${entry.model}`]))}
`);
for (const row of kinds) {
  console.log(`${KINDS[row.kind]}: ${row.reachedWithout} altered copies reach the visitor with no check, ${row.reached} with the desk's check, ${row.reachedPlain} with a plain number check, ${row.reachedBoth} with both. Forms that got through: ${row.formsSomePassed.join(", ") || "none"}.`);
}
console.log(`Only the value wrong, the writing the model's own: ${sameWriting.reachedWithout} with no check, ${sameWriting.reached} with the desk's check.`);
console.log(`True sentences in the same shapes: ${controls.reduce((total, row) => total + row.rejected, 0)} of ${controls.reduce((total, row) => total + row.copies, 0)} rejected.`);
console.log(`Genuine answers: ${genuineSummary.answers}; rejected for a figure: ${genuineSummary.rejectedForAFigure}. Rule judgments: ${judged.length}; newly rejected: ${judgedRejectedNow}.`);
const held = ofKind("holdout");
console.log(`Forms written after the check was finished: ${held.filter((row) => row.reached === 0).length} of ${held.length} never got through; true sentences written with them: ${heldControls.reduce((total, row) => total + row.rejected, 0)} of ${heldControls.reduce((total, row) => total + row.copies, 0)} rejected.`);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s. Results: qa/headline/results/answer-check.md and .json`);
