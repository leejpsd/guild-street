// The real model's 42 runs on this street (real_runs_1225.json), replayed for tests: its calls
// that change the board, through the page's own operations, and its members' agents' answers,
// each checked against that member's own data. No test in this file.
import { readFile } from "node:fs/promises";
import { App, DeskHarness } from "./site_harness.mjs";
import { MemberRound } from "../js/member-round.js";
import { MemberRules } from "../js/member-rules.js";
import { VisitorWords } from "../js/visitor-words.js";

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const {runs: RUNS} = await json("./real_runs_1225.json");
const DATA = {};
for (const handle of ["mina", "tomas", "aiko", "jp"]) {
  DATA[handle] = await json(`../../../members/data/${handle}.json`);
}

/**
 * Replays a run by its id, such as "B-01".
 */
export class RealRuns {
  /**
   * The runs by id: {today, turns: [{said, calls, reply}], answers: [{member, asked, answer}]}.
   */
  static RUNS = RUNS;

  /**
   * The members' public data by handle.
   */
  static DATA = DATA;

  /**
   * The moment the runs were made, for the board (the visitor's clock) and the members' sites.
   */
  static CLOCK = "2026-12-25T01:45:00";
  static NOW = Date.parse("2026-12-24T16:45:00Z");

  /**
   * The ids that start with one of some letters.
   */
  static ids(...starts) {
    return Object.keys(RealRuns.RUNS).filter((id) => starts.some((start) => id.startsWith(start)));
  }

  /**
   * An empty board on that night, with nothing said yet.
   */
  static board() {
    App.fixedNow = RealRuns.CLOCK;
    App.page.replay = null;
    VisitorWords.clear();
    DeskHarness.clearBoard();
    App.page.recordRequest({request: "x", deadline: ""});
    App.page.setRequest("");
    App.page.leftOut = [];
    App.page.splitCheck = {request: "", refused: 0};
    App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  }

  /**
   * Put the board and its clock back, after a test file.
   */
  static end() {
    RealRuns.board();
    App.fixedNow = null;
  }

  /**
   * Replay a run's calls, turn by turn.
   *
   * :param id: The run's id.
   * :return: One {sent, results} per turn: the kinds in each list sent, and the board's answers.
   */
  static async replay(id) {
    RealRuns.board();
    const turns = [];
    for (const turn of RealRuns.RUNS[id].turns) {
      VisitorWords.heard(turn.said);
      const told = {sent: [], results: []};
      for (const [tool, args] of turn.calls) {
        const {result} = await DeskHarness.call(tool, args);
        if (tool === "set_work_packages") {
          told.sent.push(args.packages.map((item) => item.kind).sort());
          told.results.push(result);
        }
      }
      VisitorWords.replied(turn.reply);
      turns.push(told);
    }
    return turns;
  }

  /**
   * Replay a run's calls, then its members' answers on the board it left. A date the visitor
   * picked on the page is in no call: the sentence their agents were asked has it.
   *
   * :param id: The run's id.
   * :return: A promise of the round.
   */
  static async round(id) {
    await RealRuns.replay(id);
    const lists = RealRuns.RUNS[id].turns.flatMap((turn) => turn.calls).filter(([tool]) => tool === "set_work_packages");
    if (!App.page.packages.length && lists.length) {
      // The board now sends that list back; its members answered about it all the same.
      App.page.setWorkPackages(App.canonicalOrder(App.page.language.carry(lists.at(-1)[1].packages)));
    }
    const members = {};
    for (const {member, asked, answer} of RealRuns.RUNS[id].answers) {
      members[member] = {kinds: RealRuns.kindsIn(asked), asked: asked, answer: answer};
    }
    const [, due = ""] = /\bdue (\d{4}-\d{2}-\d{2})/.exec(RealRuns.RUNS[id].answers[0].asked) || [];
    return RealRuns.run(App.page.packages, members, due);
  }

  /**
   * The kinds a sentence asks about.
   */
  static kindsIn(sentence) {
    return [...sentence.matchAll(/\b(?:small|standard|large) (design|logo|frontend|backend|copy|translation|illustration)\b/g)].map((match) => match[1]);
  }

  /**
   * Run a round on given answers, each checked against its member's own rules and data.
   *
   * :param packages: The board's packages.
   * :param members: {handle: {kinds, asked, answer}}.
   * :param deadline: YYYY-MM-DD, or "".
   * :param data: The members' data, when a test changes some.
   * :return: A promise of the finished round.
   */
  static async run(packages, members, deadline, data = RealRuns.DATA) {
    const round = new MemberRound({
      id: 1, scope: "", packages: packages, deadline: deadline, today: RealRuns.CLOCK.slice(0, 10),
      members: Object.entries(members).map(([handle, member]) => ({
        handle: handle, name: data[handle].name, sample: data[handle].sample, siteAddress: `${handle}.test`, siteUrl: `http://${handle}.test/`,
        networkUrl: `http://${handle}.test/${handle}_agent`, packages: member.kinds, requestText: member.asked || "Can you take these?",
      })),
    });
    await round.run({
      ask: (list) => list.map((member) => Promise.resolve({ok: true, text: members[member.handle].answer})),
      read: async (member, name, args) => ({ok: true, result: JSON.parse(JSON.stringify(name === "get_profile"
        ? MemberRules.profile(data[member.handle], member.siteUrl, RealRuns.NOW)
        : MemberRules.quote(data[member.handle], args, RealRuns.NOW)))}),
    }, () => {});
    return round;
  }
}
