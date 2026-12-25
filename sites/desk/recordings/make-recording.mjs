#!/usr/bin/env node
// Writes sites/desk/recordings/scene-one.json, the recording the keyless run replays (T31,
// README "The recorded run"), from one real run of the video scene. Run it from the repository
// root:
//
//   node sites/desk/recordings/make-recording.mjs
//
// record-run.mjs makes the run, keeps it in qa/recorded-run/<day>/ and then runs this; alone,
// this script builds the same file again from the newest day that has a kept run.
//
// It copies, and never writes, the AI's words. From the one run's file come the request, the
// packages and deadline the desk recorded, each member's sentence and their agent's answer word
// for word, the reads of the members' sites with their results, the team chosen, the private
// terms the visitor typed, the model, the reply protocol and the moment.
//
// It refuses to write unless the run meets every rule of the scene (scene.mjs) and unless this
// repository's own code agrees with the run:
// - the board accepts the packages and writes each member's sentence from them, byte for byte;
// - each answer is what the model's own reply said, as it passed on the wire;
// - the board's real round code (js/member-round.js), given the run's answers and reads again,
//   reaches the run's own outcome: the same verdicts, takes, declines and who decided them,
//   quoted rules, conditions and teams.
//
// Node 22, no dependencies, no network.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Directory } from "../js/directory.js";
import { MemberRound } from "../js/member-round.js";
import { Packages } from "../js/packages.js";
import { RequestText } from "../js/request-text.js";
import { Scene } from "./scene.mjs";
import { WireText } from "./wire-text.mjs";

const ROOT = new URL("../../../", import.meta.url);
export const OUT = new URL("./scene-one.json", import.meta.url);

/**
 * The runs made on one day, kept or not, in qa/recorded-run/<day>/: each run's file, and
 * runs.json, which lists them all with why each was kept or not.
 */
export class KeptRuns {
  static HOME = "qa/recorded-run/";

  /**
   * :param day: YYYY-MM-DD.
   * :param list: {about, rules, kept, runs}: the parsed runs.json.
   */
  constructor(day, list) {
    this.day = day;
    this.folder = new URL(`${KeptRuns.HOME}${day}/`, ROOT);
    this.file = new URL("runs.json", this.folder);
    this.list = list;
  }

  /**
   * One day's runs, or an empty list for a day without any.
   *
   * :param day: YYYY-MM-DD.
   * :return: A promise of KeptRuns.
   */
  static async open(day) {
    const none = {
      about: "Every run made for the desk's recorded run on this day, in order, kept or not. Written by sites/desk/recordings/record-run.mjs.",
      rules: Scene.RULES,
      kept: null,
      runs: [],
    };
    const text = await readFile(new URL(`${KeptRuns.HOME}${day}/runs.json`, ROOT), "utf8").catch((error) => {
      if (error.code !== "ENOENT") {
        throw error;
      }
      return null;
    });
    return new KeptRuns(day, text === null ? none : JSON.parse(text));
  }

  /**
   * The newest day that has a kept run.
   *
   * :return: A promise of KeptRuns, or null when no run is kept in this copy.
   */
  static async latest() {
    const names = await readdir(new URL(KeptRuns.HOME, ROOT)).catch(() => []);
    for (const day of names.filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort().reverse()) {
      const runs = await KeptRuns.open(day);
      if (runs.list.kept !== null) {
        return runs;
      }
    }
    return null;
  }

  /**
   * List a run, and keep it when nothing is wrong with it.
   *
   * :param run: The run's file.
   * :param problems: Why it is not the scene (Scene.problems()).
   */
  add(run, problems) {
    // The rules this run was held to, for a day whose rules changed between two commands.
    this.list.rules = Scene.RULES;
    this.list.runs.push({
      run: run.run,
      file: `run-${run.run}.json`,
      startedAt: run.startedAt,
      address: run.address,
      kept: problems.length === 0,
      why: problems.length ? `${problems.join("; ")}.` : "It meets every rule.",
    });
    if (!problems.length) {
      this.list.kept = run.run;
    }
  }

  /**
   * Set the kept run aside for a reason a person gives, so that more runs can be made.
   *
   * :param reason: Why it is not to be kept.
   */
  setAside(reason) {
    const entry = this.list.runs.find((item) => item.run === this.list.kept);
    if (!entry) {
      throw new Error("No run of this day is kept, so there is none to set aside.");
    }
    entry.kept = false;
    entry.why = `It meets every rule, and was set aside: ${reason.replace(/\.$/, "")}.`;
    this.list.kept = null;
  }

  /**
   * How many runs were made and which one was kept, for the recording's own notes.
   *
   * :return: {made, kept, why, others}: why as one text, and others as [{run, startedAt,
   *   address, why}].
   */
  choice() {
    const others = this.list.runs.filter((entry) => !entry.kept);
    return {
      made: this.list.runs.length,
      kept: this.list.kept,
      why: `The first run made that met every rule and was not set aside; the runs stop there. The rules it met: ${this.list.rules.join("; ")}.`,
      others: others.map((entry) => ({run: entry.run, startedAt: entry.startedAt, address: entry.address, why: entry.why})),
    };
  }

  /**
   * :return: runs.json's text.
   */
  text() {
    return `${JSON.stringify(this.list, null, 2)}\n`;
  }

  /**
   * The kept run's file, from the repository's root.
   */
  get keptFile() {
    return `${KeptRuns.HOME}${this.day}/${this.list.runs.find((entry) => entry.run === this.list.kept).file}`;
  }
}

/**
 * Refuse unless two values are the same.
 *
 * :param got: What this repository's code gives.
 * :param want: What the run has.
 * :param what: What they are.
 * :raises Error: When they differ.
 */
function mustEqual(got, want, what) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what}: this copy's code and the run disagree.\nNow: ${JSON.stringify(got)}\nThe run: ${JSON.stringify(want)}`);
  }
}

/**
 * The reads the board's round made of the members' sites in a run, each once.
 *
 * :param run: The run.
 * :return: [{handle, name, args, result}].
 * :raises Error: When one failed, or the same one gave two results.
 */
function readsOf(run) {
  const kept = [];
  for (const read of run.siteReads) {
    if (!read.ok) {
      throw new Error(`${read.handle}'s ${read.name} could not be read in the run.`);
    }
    const same = kept.find((entry) => entry.handle === read.handle && entry.name === read.name && JSON.stringify(entry.args) === JSON.stringify(read.args));
    if (same) {
      mustEqual(read.result, same.result, `${read.handle}'s ${read.name}, read twice in the run`);
    } else {
      kept.push({handle: read.handle, name: read.name, args: read.args, result: read.result});
    }
  }
  return kept;
}

/**
 * Run the board's real round over a run's own answers and reads.
 *
 * :param run: The run.
 * :param packages: Its packages, as Packages.check() gives them.
 * :param reads: From readsOf().
 * :return: A promise of the round, once done.
 */
async function replay(run, packages, reads) {
  const calls = {
    ask: (list) => list.map((call) => Promise.resolve({ok: true, text: run.members.find((member) => member.handle === call.handle).answer})),
    async read(member, name, args) {
      const kept = reads.find((read) => read.handle === member.handle && read.name === name && JSON.stringify(read.args) === JSON.stringify(args));
      if (!kept) {
        throw new Error(`The board asks ${member.handle}'s site for a ${name} the run did not read: ${JSON.stringify(args)}.`);
      }
      return {ok: true, result: JSON.parse(JSON.stringify(kept.result))};
    },
  };
  const round = new MemberRound({
    id: 1,
    scope: JSON.stringify({packages: packages, deadline: run.deadline}),
    packages: packages,
    deadline: run.deadline,
    today: run.today,
    members: run.members.map((member) => {
      const facts = Directory.publicMember(Directory.MEMBERS.find((entry) => entry.handle === member.handle));
      return {...facts, packages: member.packages, requestText: member.sentence};
    }),
  });
  await round.run(calls, () => {});
  return round;
}

/**
 * Build the recording from the kept run, checking every part, without writing it.
 * tests/recorded-run.test.mjs compares it with the file, byte for byte.
 *
 * :param kept: The day's runs; the newest day's with a kept run when none is given.
 * :return: A promise of {text, summary}: the file's text and a line saying what it holds.
 * :raises Error: When no run is kept, or the run and this repository's code disagree.
 */
export async function makeRecording(kept = null) {
  const runs = kept || await KeptRuns.latest();
  if (runs === null) {
    throw new Error("No kept run is in qa/recorded-run/: make one with record-run.mjs.");
  }
  const file = runs.keptFile;
  const run = JSON.parse(await readFile(new URL(file, ROOT), "utf8"));
  const problems = Scene.problems(run);
  if (problems.length) {
    throw new Error(`${file} is not the scene: ${problems.join("; ")}.`);
  }

  // The packages, as the board accepts them, and each sentence as it writes it from them.
  const checked = Packages.check(run.packages);
  if (!checked.ok) {
    throw new Error(`The board refuses the run's packages: ${checked.reason}`);
  }
  mustEqual(checked.packages, run.packages, "The packages' form");
  mustEqual(run.settle.request.scope.map((entry) => ({kind: entry.packageId, size: entry.size, label: entry.label, follows: entry.follows})), run.packages, "The packages Tally House was sent");
  const members = run.members.map((member) => {
    const items = checked.packages.filter((pack) => member.packages.includes(pack.kind));
    mustEqual(RequestText.forPackages(items, run.deadline), member.sentence, `The sentence to ${member.name}'s agent`);
    // The page's text of an answer is the model's own last reply, as it came over the wire. A run
    // from before record-run.mjs read such streams back may have noted it misread (wire-text.mjs).
    const said = run.modelCalls.filter((call) => call.agent === member.handle && call.text);
    mustEqual(member.answer, said.length ? WireText.asSent(said.at(-1).text) : null, `What ${member.name}'s agent wrote, on the page and on the wire`);
    return {handle: member.handle, packages: [...member.packages], sentence: member.sentence, answer: member.answer, answerMs: member.answerMs};
  });

  // The board reaches the run's own outcome again from the run's answers and reads.
  const reads = readsOf(run);
  const round = await replay(run, checked.packages, reads);
  for (const member of run.members) {
    mustEqual(Scene.outcome(round.answerState(round.memberOf(member.handle))), member.outcome, `How the board reads ${member.name}'s answer`);
  }
  const bare = (teams) => ({...teams, options: teams.options.map(({id, ...option}) => option)});
  mustEqual(bare(Scene.teams(round.teamsState())), bare(run.teams), "The team options");

  // The team the visitor chose and the terms they typed, from what Tally House was sent.
  const {mandate, team, notCovered} = run.settle.request;
  const chosenTeam = team.map((member) => ({handle: run.members.find((entry) => entry.site === member.site).handle, packages: [...member.packages]}));
  mustEqual(chosenTeam, Scene.TEAM, "The team Tally House was sent");
  const model = run.model.name;
  const choice = runs.choice();
  const recording = {
    format: "guild-desk-recording/1",
    about: "The video's first scene, recorded with a real model in one run, for the desk's keyless run (sites/desk/README.md, \"The recorded run\"). The page replays the AI's words below, the packages the desk's AI made and each member agent's answer, under the request and deadline of the same run. Everything else runs live. Written by recordings/make-recording.mjs from the run's own file; do not edit by hand.",
    recordedOn: run.today,
    // The board's day in the recording, as local noon, so it is that day wherever it is read.
    boardClock: `${run.today}T12:00:00`,
    // The member reply protocol the answers were made under (docs/08-member-reply-protocol.md).
    replyProtocol: run.replyProtocol,
    model: model,
    request: run.request,
    deadline: {date: run.deadline, when: Scene.WHEN, days: Scene.DAYS},
    scope: {packages: checked.packages},
    members: members,
    chosenTeam: {members: chosenTeam, note: "The team the visitor chose, from the run's settle request."},
    clientTerms: {
      budgetCap: mandate.budgetCap.amount,
      currency: mandate.budgetCap.currency,
      extraDays: mandate.canGive.extraDays,
      upfrontUpToPct: mandate.canGive.upfrontUpToPct,
      oneRevisionRound: mandate.canGive.oneRevisionRound,
      showInPortfolio: mandate.canGive.showInPortfolio,
      settleWithout: [...notCovered],
      note: "What the visitor typed into the private terms in the run: input, not model output. The page offers them as one step; the visitor can change them.",
    },
    source: {
      what: `One run of the scene in a browser (${run.browser}) at ${run.address}, on the site's own free AI. The browser was driven by recordings/record-run.mjs, which presses what a visitor presses. Every part of this file is from that run: the packages and deadline as the desk recorded them, each sentence and answer word for word, the reads of the members' sites, and the visitor's terms. Tally House settled it then at ${run.settle.signed.receipt.total.display}; a replay settles again, live.`,
      address: run.address,
      model: model,
      // The provider's host, as the relay named it; none when it named none.
      answeredBy: [...new Set(run.modelCalls.map((call) => call.provider).filter(Boolean))],
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      file: file,
      runs: choice,
    },
    siteReads: reads,
  };
  return {
    text: `${JSON.stringify(recording, null, 2)}\n`,
    summary: `scene-one.json: ${file}, ${choice.made === 1 ? "the only run made" : `run ${choice.kept} of ${choice.made}`} that day; ${members.length} answers, ${checked.packages.length} packages, ${reads.length} site reads; verdicts ${run.members.map((member) => `${member.handle}=${member.outcome.status}`).join(", ")}; settled ${run.settle.signed.receipt.total.display}`,
  };
}

// Write the file only when run as a script, not when a test or record-run.mjs imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const made = await makeRecording();
  await writeFile(OUT, made.text);
  console.log(made.summary);
}
