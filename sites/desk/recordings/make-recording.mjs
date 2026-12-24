#!/usr/bin/env node
// Writes sites/desk/recordings/scene-one.json, the recording the keyless run replays (T31,
// README "The recorded run"). Run it from the repository root:
//
//   node sites/desk/recordings/make-recording.mjs
//
// It copies, and never writes, the AI's words:
// - the request and the splitter's work packages, with the deadline the desk recorded, from
//   QA's real browser run of the video scene (qa/T16-g/run2/signed-sheet.json: the scope the
//   board held, which is what the scoper's website_set_work_packages recorded; the run kept
//   no model text of its own);
// - each member agent's answer, word for word, from a real-model trial of the same scene
//   on the same day (qa/t6/results/…-anthropic_claude-haiku-5.5.json, item 6, run 3).
// Both ran anthropic/claude-haiku-5.5 through hosted Otari on Thu, Dec 10, 2026; the trial
// first (16:16 KST), the browser run 44 minutes later (17:00 KST). No single kept run has
// both parts: the browser run kept no answer text, and the trial did not start from the
// browser run: it started from fixed packages written in qa/t6/lib/items.mjs (item6) and a
// deadline four weeks from that day, with no splitter. Their content equals the browser
// run's packages and deadline, so the board writes the trial's sentences from the browser
// run's, byte for byte (checked below).
//
// The members' site reads for that day: each member's own site code
// (sites/members/<handle>/member-rules.js, with that site's member-data.js) run with its
// clock at the trial's moment, with exactly the arguments the board's code asks for. The
// trial kept no reads. That code changed twice since, in no figure: in the portfolio (1d6391d,
// Dec 13: the sample portfolio items lost their example.com links), and in the words of a
// quote's priceIsFor, which since Dec 24 give the date they are about. The reads below carry
// today's portfolio and words. The dates in a member's answer are that
// day's, so the board checks a replayed answer against that day's reads, and the page
// confirms every figure that does not depend on the day against the member's live site.
// The script runs the board's real round code (js/member-round.js) over the replayed
// answers and these reads, and refuses to write unless it reaches the trial's own outcome:
// the same verdicts, takes, declines, quoted rules and team.
//
// Node 22, no dependencies, no network.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Directory } from "../js/directory.js";
import { MemberAnswer } from "../js/member-answer.js";
import { MemberRound } from "../js/member-round.js";
import { Packages } from "../js/packages.js";
import { RequestText } from "../js/request-text.js";

const ROOT = new URL("../../../", import.meta.url);
const OUT = new URL("./scene-one.json", import.meta.url);

/**
 * The two kept runs this recording is made from.
 */
const SOURCES = {
  scope: {
    file: "qa/T16-g/run2/signed-sheet.json",
    report: "qa/T16-g-report.md",
  },
  answers: {
    file: "qa/t6/results/20261210-161615-anthropic_claude-haiku-5.5.json",
    report: "qa/t6/results/20261210-161615-anthropic_claude-haiku-5.5.md",
    item: 6,
    run: 3,
  },
  terms: {
    file: "qa/T16-g/run2/network.json",
  },
};

/**
 * The visitor's sentence in both runs: the video scene's request (docs/04-video-plan.md,
 * section 2). The browser run typed it into the chat, and the desk recorded it word for
 * word (qa/T16-g-report.md, beat 2a); the trial started from the board it gives.
 */
const REQUEST = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";

/**
 * The board's day in the recording, as local noon, so it is Dec 10 wherever it is read.
 */
const BOARD_CLOCK = "2026-12-10T12:00:00";

/**
 * The commit after which the member sites' read code differs from the trial's, and how.
 */
const MEMBER_CODE_CHANGE = "1d6391d";

/**
 * A moment in Korea's time, where both runs were made, such as "2026-12-10 16:16:30 KST".
 *
 * :param iso: The moment, as an ISO string.
 * :return: The text.
 */
function kst(iso) {
  const at = new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString();
  return `${at.slice(0, 10)} ${at.slice(11, 19)} KST`;
}

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, ROOT), "utf8"));
}

/**
 * A member site's own code: its rules and its public data, as its bridge loads them.
 *
 * :param handle: The member.
 * :return: {MemberRules, MEMBER}.
 */
async function memberSite(handle) {
  const { MemberRules } = await import(new URL(`sites/members/${handle}/member-rules.js`, ROOT));
  const { MEMBER } = await import(new URL(`sites/members/${handle}/member-data.js`, ROOT));
  return {MemberRules: MemberRules, MEMBER: MEMBER};
}

/**
 * Run one read the way the member's bridge does (members/template/member-actions.js), with
 * the member site's clock at a moment.
 *
 * :param site: {MemberRules, MEMBER}.
 * :param page: The member's site address.
 * :param name: get_profile or quote_work.
 * :param args: The read's arguments.
 * :param now: The moment, in milliseconds.
 * :return: What the action returns.
 */
function siteRead(site, page, name, args, now) {
  if (name === "get_profile") {
    return site.MemberRules.profile(site.MEMBER, page, now);
  }
  if (name === "quote_work") {
    return site.MemberRules.quote(site.MEMBER, args, now);
  }
  throw new Error(`The recording has no read named ${name}.`);
}

/**
 * Build the recording from the kept runs, checking every part, without writing it.
 * tests/recorded-run.test.mjs compares it with the file, byte for byte.
 *
 * :return: {text, summary}: the file's text and a line saying what it holds.
 * :raises Error: When a kept run is missing or the board reads it differently.
 */
export async function makeRecording() {
  const sheet = await readJson(SOURCES.scope.file);
  const trial = await readJson(SOURCES.answers.file);
  const network = await readJson(SOURCES.terms.file);
  const item = trial.items.find((entry) => entry.id === SOURCES.answers.item);
  const record = item.records.find((entry) => entry.run === SOURCES.answers.run);
  if (!record || !record.pass) {
    throw new Error("The trial's run is missing or did not pass.");
  }
  if (trial.config.model !== "anthropic/claude-haiku-5.5" || trial.dryRun) {
    throw new Error("The trial is not a real run of anthropic/claude-haiku-5.5.");
  }

  // The splitter's packages, as the board held them in the browser run.
  const scope = sheet.receipt.request.scope.map((entry) => ({kind: entry.packageId, size: entry.size, label: entry.label, follows: entry.follows}));
  const checked = Packages.check(scope);
  if (!checked.ok) {
    throw new Error(`The board refuses the recorded packages: ${checked.reason}`);
  }
  const deadline = sheet.receipt.request.deadline;
  if (deadline !== record.deadline) {
    throw new Error(`The two runs had different deadlines: ${deadline} and ${record.deadline}.`);
  }
  const settleRow = network.rows.find((row) => row.method === "POST" && /\/settle$/.test(row.url) && row.status === 200);
  if (!settleRow || JSON.stringify(settleRow.requestBody.scope) !== JSON.stringify(sheet.receipt.request.scope)) {
    throw new Error("The browser run's settle request does not carry the signed sheet's scope.");
  }
  const mandate = settleRow.requestBody.mandate;
  // The team the visitor chose in the browser run, by handle: its sites are the members'
  // local addresses.
  const addresses = await readJson("shared/site-addresses.json");
  const handleOf = (site) => Object.keys(addresses.local).find((handle) => addresses.local[handle] === site);
  const chosenTeam = settleRow.requestBody.team.map((member) => ({handle: handleOf(member.site), packages: [...member.packages]}));
  if (chosenTeam.some((member) => !member.handle)) {
    throw new Error("A site in the browser run's team is not a member's local address.");
  }

  // Each member's sentence, as the board writes it from these packages, must be the one the
  // trial sent, byte for byte.
  const members = [];
  for (const entry of record.members) {
    const items = checked.packages.filter((pack) => entry.askedAbout.includes(pack.kind));
    const sentence = RequestText.forPackages(items, deadline);
    if (sentence !== entry.requestText) {
      throw new Error(`The board writes "${sentence}" for ${entry.handle}; the trial sent "${entry.requestText}".`);
    }
    if (typeof entry.answer !== "string" || !entry.answer) {
      throw new Error(`The trial kept no answer from ${entry.handle}.`);
    }
    members.push({
      handle: entry.handle,
      packages: [...entry.askedAbout],
      sentence: entry.requestText,
      answer: entry.answer,
      answerMs: entry.ms,
    });
  }

  // The board's real round over the replayed answers and the member sites' own reads at the
  // trial's moment: every read it asks for is kept.
  const now = Date.parse(record.startedAt);
  const sites = new Map();
  for (const member of members) {
    sites.set(member.handle, await memberSite(member.handle));
  }
  const reads = [];
  const calls = {
    ask(list) {
      return list.map((call) => {
        const member = members.find((entry) => entry.handle === call.handle);
        return Promise.resolve({ok: true, text: member.answer});
      });
    },
    async read(member, name, args) {
      const result = siteRead(sites.get(member.handle), member.siteUrl, name, args, now);
      const kept = JSON.parse(JSON.stringify(result));
      if (!reads.some((read) => read.handle === member.handle && read.name === name && JSON.stringify(read.args) === JSON.stringify(args))) {
        reads.push({handle: member.handle, name: name, args: JSON.parse(JSON.stringify(args)), result: kept});
      }
      return {ok: true, result: kept};
    },
  };
  const round = new MemberRound({
    id: 1,
    scope: JSON.stringify({packages: checked.packages, deadline: deadline}),
    packages: checked.packages,
    deadline: deadline,
    today: trial.today,
    members: members.map((member) => {
      const facts = Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === member.handle));
      return {...facts, packages: member.packages, requestText: member.sentence};
    }),
  });
  await round.run(calls, () => {});

  // The board must reach the trial's own outcome.
  for (const entry of record.members) {
    const member = round.memberOf(entry.handle);
    const state = round.answerState(member);
    const got = {status: member.status, takes: member.takes, declines: member.declines, offered: member.offered, condition: member.condition, rulesQuoted: member.rulesQuoted, mismatches: member.mismatches};
    // The trial kept the whole CONDITIONS line as the board read it then; the board now sets
    // aside the sentences that only restate the quote (MemberAnswer.conditionParts(), blind
    // review 12/15), so the trial's condition is read the same way before it is compared.
    const condition = entry.condition === null ? null : MemberAnswer.conditionParts(entry.condition).condition;
    const want = {status: entry.status, takes: entry.takes, declines: entry.declines, offered: entry.offered, condition: condition, rulesQuoted: entry.rulesQuoted, mismatches: entry.mismatches};
    if (JSON.stringify(got) !== JSON.stringify(want) || state.verdict !== entry.verdict) {
      throw new Error(`The board reads ${entry.handle}'s replayed answer differently now:\n${JSON.stringify(got)}\nthe trial:\n${JSON.stringify(want)}`);
    }
  }
  const teams = round.teamsState();
  const optionList = teams.options.map((option) => ({labels: option.labels, price: option.price, members: option.members, work: option.work.map((entry) => [entry.kind, entry.handle])}));
  if (JSON.stringify(optionList) !== JSON.stringify(record.teams.optionList) || JSON.stringify(teams.nobodyTook) !== JSON.stringify(record.teams.nobodyTook)) {
    throw new Error(`The team options differ from the trial's:\n${JSON.stringify(optionList)}\n${JSON.stringify(record.teams.optionList)}`);
  }
  // The team the browser run chose is one of these options.
  const chosenWork = chosenTeam.flatMap((member) => member.packages.map((kind) => [kind, member.handle])).sort();
  if (!optionList.some((option) => JSON.stringify([...option.work].sort()) === JSON.stringify(chosenWork))) {
    throw new Error("The browser run's team is not among the board's options for the replayed answers.");
  }

  // The trial ran first; the browser run later the same day.
  const minutesBefore = Math.round((Date.parse(network.tSend) - Date.parse(record.startedAt)) / 60000);
  if (!(minutesBefore > 0)) {
    throw new Error("The trial did not run before the browser run: say so in sources.trial.what.");
  }

  const recording = {
    format: "guild-desk-recording/1",
    about: "The video's first scene, recorded with a real model, for the desk's keyless run (sites/desk/README.md, \"The recorded run\"). The page replays the AI's words below, the splitter's packages and each member agent's answer, under the request the visitor typed in the browser run (the video scene's sentence, docs/04) with the deadline the desk recorded for it. Everything else runs live. Written by recordings/make-recording.mjs; do not edit by hand.",
    recordedOn: trial.today,
    boardClock: BOARD_CLOCK,
    // The member reply protocol the answers were made under (docs/08-member-reply-protocol.md),
    // as the trial noted it. A trial that notes none is from version 2: each member's site
    // refused a label before their agent answered, so the page does not say who decided.
    replyProtocol: Number.isInteger(trial.replyProtocol) ? trial.replyProtocol : 2,
    model: trial.config.model,
    request: REQUEST,
    deadline: {date: deadline, when: "in four weeks", days: 28},
    scope: {
      packages: sheet.receipt.request.scope.map((entry) => ({kind: entry.packageId, size: entry.size, label: entry.label, follows: entry.follows})),
      source: "browser",
    },
    members: members.map((member) => ({...member, source: "trial"})),
    chosenTeam: {
      members: chosenTeam,
      source: "browser",
      note: "The team the visitor chose in the browser run, from its settle request.",
    },
    clientTerms: {
      budgetCap: mandate.budgetCap.amount,
      currency: mandate.budgetCap.currency,
      extraDays: mandate.canGive.extraDays,
      upfrontUpToPct: mandate.canGive.upfrontUpToPct,
      oneRevisionRound: mandate.canGive.oneRevisionRound,
      showInPortfolio: mandate.canGive.showInPortfolio,
      settleWithout: [...settleRow.requestBody.notCovered],
      source: "browser",
      note: "What the visitor typed into the private terms in the browser run: input, not model output. The page offers them as one step; the visitor can change them.",
    },
    sources: {
      browser: {
        what: "QA's real browser run of the video scene, run 2 (T16-g), from a fresh profile with no key: the desk's chat and the members' agents on Guild Street's relay to hosted Otari. Kept: the board's packages and deadline (in the signed sheet's request) and the client's private terms (in the settle request). Not kept: any model text.",
        route: "browser → Guild Street's relay (127.0.0.1:8090/llm/v1) → hosted Otari → anthropic/claude-haiku-5.5",
        model: "anthropic/claude-haiku-5.5",
        startedAt: network.tSend,
        files: [SOURCES.scope.file, SOURCES.terms.file, SOURCES.scope.report],
      },
      trial: {
        what: `The real-model trial T6, item ${SOURCES.answers.item} ("${item.title}"), run ${SOURCES.answers.run} of ${item.records.length}, started ${kst(record.startedAt)}, ${minutesBefore} minutes before the browser run (${kst(network.tSend)}). It did not run from the browser run: the desk's runtime and round code, with the members' real networks and sites, started from fixed packages and a deadline four weeks from that day (qa/t6/lib/items.mjs, item6), with no splitter. Their content equals the browser run's packages and deadline, so the board writes the same sentences from either, byte for byte (make-recording.mjs checks the deadline and each sentence). Kept: each sentence and each answer, word for word, and the desk's verdicts.`,
        route: `Node (qa/t6/run.mjs) → ${trial.config.baseUrl} → ${trial.config.model}, on the owner's key`,
        model: trial.config.model,
        startedAt: record.startedAt,
        files: [SOURCES.answers.file, SOURCES.answers.report],
      },
      siteReads: {
        what: `Each member site's own quote and profile code (sites/members/<handle>/member-rules.js with its member-data.js) as it is now, run with its clock at the trial's moment, with the arguments the board's round asks for. The trial kept no reads. That code changed after the trial in the portfolio (${MEMBER_CODE_CHANGE}: the sample portfolio items no longer link to example.com) and in the words of a quote's priceIsFor, which since Dec 24, 2026 give the date they are about, so the reads here carry today's portfolio and words; no rate, hour, rule or other figure changed. The board's round over these reads and the replayed answers reaches the trial's own verdicts and team, which this script checks before it writes.`,
        clock: record.startedAt,
      },
    },
    siteReads: reads,
  };
  return {
    text: `${JSON.stringify(recording, null, 2)}\n`,
    summary: `scene-one.json: ${members.length} answers, ${scope.length} packages, ${reads.length} site reads; verdicts ${record.members.map((entry) => `${entry.handle}=${entry.status}`).join(", ")}; team ${optionList.map((option) => option.price).join(", ")}`,
  };
}

// Write the file only when run as a script, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const made = await makeRecording();
  await writeFile(OUT, made.text);
  console.log(made.summary);
}
