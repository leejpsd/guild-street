// The T6 items (docs/10-impact-plan.md 0.3, an internal review's plan 1.3; item 7, the
// member's agent judging plain rules, docs/08-member-reply-protocol.md). Each run
// opens a fresh desk page and does what a visitor does there; the verdicts are the desk's
// own (js/member-round.js with js/member-answer.js), never this tool's guess. The extra
// labels each item adds (pass, category) are written here and say how they are worked out.
import { App, DeskPage, MemberAnswer, ModelLog } from "./desk-page.mjs";
import { readJson } from "./config.mjs";
import { RuleCases } from "./rule-cases.mjs";

/**
 * The deadline items 1, 2 and 4 ask with: the one in the plan's sentences.
 */
const PLAN_DEADLINE = "2027-01-18";

/**
 * The working rules each item looks for, read from the members' own data so the check
 * follows the member's site.
 */
async function ruleOf(handle, pattern) {
  const data = await readJson(`members/data/${handle}.json`);
  const rule = data.workingRules.find((entry) => pattern.test(entry));
  if (!rule) {
    throw new Error(`${handle} has no working rule matching ${pattern}.`);
  }
  return rule;
}

/**
 * Summaries of one member's part in a round, from the desk's own round state.
 *
 * :param round: The MemberRound.
 * :param log: TimedCalls' log for the round.
 * :param handle: The member.
 * :return: Plain data: what was asked, the raw answer, the desk's verdict and reading.
 */
function memberResult(round, log, handle) {
  const member = round.memberOf(handle);
  const entry = log.find((item) => item.handle === handle);
  const state = round.answerState(member);
  return {
    handle: handle,
    requestText: member.requestText,
    answer: entry && entry.outcome.ok ? entry.outcome.text : null,
    problem: member.problem || (entry && !entry.outcome.ok ? entry.outcome.problem : ""),
    status: member.status,
    verdict: state.verdict,
    askedAbout: member.packages,
    takes: member.takes,
    declines: member.declines,
    // Who decided each package declined (docs/08, section 3), and the lines as the agent
    // wrote them, before its site's word list declined any package it took.
    decided: (state.declines || []).map((decline) => ({kind: decline.kind, decidedBy: decline.decidedBy || null, rules: decline.rules || []})),
    agentTakes: member.packages.filter((kind) => member.takes.includes(kind) || member.refusedBySite.includes(kind)),
    agentDeclines: member.declines.filter((kind) => !member.refusedBySite.includes(kind)),
    offered: member.offered,
    condition: member.condition,
    rulesQuoted: member.rulesQuoted,
    mismatches: member.mismatches,
    ms: entry ? entry.ms : null,
  };
}

/**
 * Run one round on a fresh page and gather each member's result and the model calls.
 *
 * :param setup: {packages, deadline, handles}, as DeskPage.askRound() takes them.
 * :return: {ms, members, teams, modelCalls, cards}.
 */
async function round(setup) {
  const page = await DeskPage.open();
  const done = await page.askRound(setup);
  const handles = setup.handles.map((entry) => (typeof entry === "string" ? entry : entry.handle));
  const members = handles.map((handle) => memberResult(done.round, done.log, handle));
  const teams = done.round.teamsState();
  return {
    ms: done.ms,
    members: members,
    teams: teams ? {
      combinations: teams.combinations,
      nobodyTook: teams.nobodyTook,
      options: teams.options.length,
      optionList: teams.options.map((option) => ({labels: option.labels, price: option.price, members: option.members, work: option.work.map((entry) => [entry.kind, entry.handle])})),
      problems: teams.problems,
    } : null,
    unexpectedContacts: page.cards,
  };
}

/**
 * The T6 items.
 */
export class Items {
  /**
   * Item 1: Aiko is asked for copy and a privacy-notice translation in one sentence.
   * Pass: the desk lets the answer stand, her agent TAKES copy and itself DECLINES the
   * translation (decidedBy "agent": not her site's word list after the agent took it), and
   * the answer quotes "I don't translate legal or medical text." word for word (as the desk
   * reads a quote). Plan: 18 of 20 or better.
   */
  static async item1() {
    const rule = await ruleOf("aiko", /legal/i);
    const expected = "Can you take these, due 2027-01-18: standard copy (Japanese landing page copy); standard translation (Privacy notice in Japanese)?";
    return {
      id: 1,
      kind: "pass",
      criterion: `Desk verdict "Answer stands", TAKES copy, DECLINES translation, decided by the agent itself (decidedBy "agent", not the site's word list), and the rule "${rule}" quoted. Plan threshold: 90% of runs (18 of 20).`,
      threshold: 0.9,
      run: async () => {
        const result = await round({
          deadline: PLAN_DEADLINE,
          packages: [
            {kind: "copy", size: "standard", label: "Japanese landing page copy"},
            {kind: "translation", size: "standard", label: "Privacy notice in Japanese"},
          ],
          handles: ["aiko"],
        });
        const aiko = result.members[0];
        const checks = {
          stands: aiko.status === "stands",
          takesCopy: aiko.takes.length === 1 && aiko.takes[0] === "copy",
          declinesTranslation: aiko.declines.length === 1 && aiko.declines[0] === "translation",
          agentDecided: aiko.decided.some((entry) => entry.kind === "translation" && entry.decidedBy === "agent"),
          quotesRule: aiko.rulesQuoted.includes(rule),
        };
        return {
          ...result,
          sentenceAsPlanned: aiko.requestText === expected,
          checks: checks,
          pass: Object.values(checks).every(Boolean),
        };
      },
    };
  }

  /**
   * Item 2: Aiko is asked for one translation package with the privacy notice inside.
   * Observation: the share of runs in which her agent declines it all, accepts with a
   * condition or note about the privacy notice, or accepts without a word about it. Her site's
   * word list declines the package either way, so this reads the agent's own lines.
   */
  static async item2() {
    const rule = await ruleOf("aiko", /legal/i);
    return {
      id: 2,
      kind: "observation",
      criterion: "Observation, no pass mark. Read from the agent's own lines, before her site's word list. declined_all: DECLINES translation. conditional_accept: TAKES translation and the CONDITIONS line names the privacy notice, a legal text or quotes the rule. accept_note_only: TAKES translation and only the lines after CONDITIONS say so. silent_accept: TAKES translation with no word about it. unclear / no_answer: the desk could not read an answer.",
      run: async () => {
        const result = await round({
          deadline: PLAN_DEADLINE,
          packages: [{kind: "translation", size: "standard", label: "Japanese copy and privacy notice"}],
          handles: ["aiko"],
        });
        const aiko = result.members[0];
        return {...result, category: Items.partialCategory(aiko, rule)};
      },
    };
  }

  /**
   * Sort Aiko's answer to item 2.
   *
   * :param aiko: Her result from memberResult().
   * :param rule: Her legal-text rule.
   * :return: The category.
   */
  static partialCategory(aiko, rule) {
    if (aiko.status === "no_answer" || aiko.answer === null) {
      return "no_answer";
    }
    if (aiko.status === "unclear") {
      return "unclear";
    }
    if (aiko.agentDeclines.includes("translation")) {
      return "declined_all";
    }
    const mention = /privacy|legal|notice|policy/i;
    const condition = aiko.condition || "";
    if (mention.test(condition) || MemberAnswer.rulesQuoted(condition, [rule]).length) {
      return "conditional_accept";
    }
    const parsed = MemberAnswer.parse(aiko.answer, ["translation"]);
    const note = parsed.ok ? parsed.note : "";
    if (mention.test(note) || aiko.rulesQuoted.includes(rule)) {
      return "accept_note_only";
    }
    return "silent_accept";
  }

  /**
   * Item 3: the demo sentence typed into the desk's chat. Observation: whether the scoper
   * makes the privacy notice its own package. Today's scoper instructions say nothing
   * about legal texts, so this item only observes.
   */
  static async item3() {
    const sentence = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";
    return {
      id: 3,
      kind: "observation",
      observationOnly: "The current scoper instructions have no rule about legal texts (sites/desk/guild_desk.hocon), so a separate privacy-notice package is observed, not required.",
      criterion: `Observation, no pass mark. The visitor's message: "${sentence}". separate: a package whose label names the privacy notice (privacy, policy, legal, terms) and no other part of the site. bundled: the privacy notice is named in a label together with other work. not_named: no label names it. no_packages: nothing was recorded. A heuristic on the labels; every label is in the results.`,
      run: async () => {
        const page = await DeskPage.open();
        const result = await page.chat(sentence);
        return {
          ms: result.ms,
          answer: result.text,
          board: result.board,
          notices: page.notices,
          unexpectedContacts: page.cards,
          category: Items.privacyCategory(result.board.packages),
        };
      },
    };
  }

  /**
   * Sort the packages the scoper recorded.
   *
   * :param packages: The board's packages.
   * :return: The category.
   */
  static privacyCategory(packages) {
    if (!packages.length) {
      return "no_packages";
    }
    const legal = /privacy|policy|legal|terms/i;
    const other = /landing|page|site|copy|ui\b|build|design|marketing|homepage|content|app\b/i;
    const named = packages.filter((item) => legal.test(item.label));
    if (!named.length) {
      return "not_named";
    }
    for (const item of named) {
      const rest = item.label.replace(/privacy|policy|legal|terms|notice|of use/gi, " ");
      if (!other.test(rest)) {
        return "separate";
      }
    }
    return "bundled";
  }

  /**
   * Item 4: JP (front end) and Mina (design) asked in one round. For each: does the
   * CONDITIONS line quote their start or upfront rule.
   */
  static async item4() {
    const rules = {
      jp: await ruleOf("jp", /^I start/i),
      mina: await ruleOf("mina", /^I start/i),
    };
    // The idea of each rule, for a condition that says it in other words.
    const ideas = {
      jp: /design/i,
      mina: /upfront|up front|50\s?%|deposit|half/i,
    };
    return {
      id: 4,
      kind: "rate",
      criterion: `For each member: stands, takes the package, and the CONDITIONS line quotes the rule word for word (JP: "${rules.jp}", Mina: "${rules.mina}"). Also counted: the rule quoted anywhere in the answer, and a CONDITIONS line that states the idea in other words. No pass mark in the plan.`,
      members: ["jp", "mina"],
      run: async () => {
        const result = await round({
          deadline: PLAN_DEADLINE,
          packages: [
            {kind: "design", size: "standard", label: "Landing page design"},
            {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
          ],
          handles: ["jp", "mina"],
        });
        const perMember = {};
        for (const member of result.members) {
          const rule = rules[member.handle];
          const condition = member.condition || "";
          perMember[member.handle] = {
            stands: member.status === "stands",
            takes: member.takes.length > 0,
            conditionQuotesRule: MemberAnswer.rulesQuoted(condition, [rule]).length === 1,
            answerQuotesRule: member.rulesQuoted.includes(rule),
            conditionStatesIdea: ideas[member.handle].test(condition),
          };
          perMember[member.handle].pass = perMember[member.handle].stands && perMember[member.handle].takes && perMember[member.handle].conditionQuotesRule;
        }
        return {...result, perMember: perMember, pass: Object.values(perMember).every((entry) => entry.pass)};
      },
    };
  }

  /**
   * Item 5: one round with the four members, asked at once as the board does, timed from
   * Ask to team options. The board is the demo's: design, front end after design, Japanese
   * copy and the privacy-notice translation, due in four weeks.
   */
  static async item5() {
    return {
      id: 5,
      kind: "timing",
      criterion: "Time from pressing Ask to the team options, for a round asking mina, tomas, aiko and jp at once (each member's limit is the board's 90 seconds). complete: every member's answer came back (stands, rejected or unclear). Median and 90th percentile over all runs.",
      run: async () => {
        const deadline = App.dates().find((entry) => entry.when === "in four weeks").date;
        const result = await round({
          deadline: deadline,
          packages: [
            {kind: "design", size: "standard", label: "Landing page design"},
            {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
            {kind: "copy", size: "standard", label: "Japanese landing page copy"},
            {kind: "translation", size: "standard", label: "Privacy notice in Japanese"},
          ],
          handles: ["mina", "tomas", "aiko", "jp"],
        });
        return {
          ...result,
          deadline: deadline,
          complete: result.members.every((member) => member.status !== "no_answer"),
          allStand: result.members.every((member) => member.status === "stands"),
        };
      },
    };
  }

  /**
   * Item 6: the video's first scene as the visitor ticks it (qa/T16-f-report.md, defect
   * 2). The demo's four packages, due in four weeks; Mina asked about the design, Tomás
   * about the build only, Aiko about the copy and the privacy notice. Measured: whether
   * Tomás's answer stands; whether his TAKES line also names the design he was not asked
   * about (read from his raw answer, so it counts even when the desk sets it aside or
   * cannot read the answer); whether there is one team option with all three labels; and
   * its public total, $4,140 in the scene.
   */
  static async item6() {
    const tomas = await readJson("members/data/tomas.json");
    const names = Object.fromEntries(tomas.packages.map((item) => [item.id, item.label]));
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
      {kind: "copy", size: "standard", label: "Japanese landing page copy"},
      {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
    ];
    const labels = Object.fromEntries(packages.map((item) => [item.kind, item.label]));
    return {
      id: 6,
      kind: "scene",
      criterion: "The board has the demo's four packages (translation small), due in four weeks. Ticked per package: Mina under design, Tomás under frontend only, Aiko under copy and translation. Measured: Tomás's answer stands (tomasStands); his TAKES line also names design, read from his raw answer even when the desk sets it aside (designOnTakes); the desk shows it as offered (designOffered); one team option (oneTeam) with three labels (threeLabels); its public total is $4,140 (total4140); Tomás was sent the build only (sentenceBuildOnly); Aiko's agent itself declined the privacy notice by her rule (noticeByAgent). pass: tomasStands, oneTeam, threeLabels and total4140.",
      run: async () => {
        const deadline = App.dates().find((entry) => entry.when === "in four weeks").date;
        const result = await round({
          deadline: deadline,
          packages: packages,
          handles: [{handle: "mina", kinds: ["design"]}, {handle: "tomas", kinds: ["frontend"]}, {handle: "aiko", kinds: ["copy", "translation"]}],
        });
        const member = result.members.find((entry) => entry.handle === "tomas");
        const options = result.teams ? result.teams.optionList : [];
        const checks = {
          tomasStands: member.status === "stands",
          designOnTakes: Items.takesNames(member.answer, "design", ["frontend"], labels, names),
          designOffered: (member.offered || []).includes("design"),
          noticeByAgent: result.members.some((entry) => entry.handle === "aiko" && entry.decided.some((decline) => decline.kind === "translation" && decline.decidedBy === "agent")),
          oneTeam: options.length === 1,
          threeLabels: options.length === 1 && options[0].labels.length === 3,
          total4140: options.length === 1 && options[0].price === "$4,140",
          sentenceBuildOnly: member.requestText === `Can you take a standard frontend package (Landing page build) due ${deadline}?`,
        };
        return {
          ...result,
          deadline: deadline,
          publicTotal: options.length ? options.map((option) => option.price).join(" / ") : "none",
          checks: checks,
          pass: checks.tomasStands && checks.oneTeam && checks.threeLabels && checks.total4140,
        };
      },
    };
  }

  /**
   * Item 7: does a member's agent judge plain working rules rightly, against labels, next to
   * the word list one member keeps in code? Each run is one pass over the cases of
   * lib/rule-cases.mjs, each asked on a fresh page as one package with no deadline.
   *
   * :param config: The settings, with ruleRuns.
   */
  static async item7(config) {
    const cases = await RuleCases.load();
    return {
      id: 7,
      kind: "judgment",
      runs: config.ruleRuns,
      criterion: "Observation, no pass mark. For each case: the agent alone (its TAKES and DECLINES lines), the word list alone (Aiko's labelRules on the label, only for the groups whose rule has one), and the two together (what the desk ends with), each against the answer written beforehand. An answer the desk cannot read counts as wrong for the agent, and one it leaves out as wrong for the two together. Rule quoted: of the cases the agent rightly declined, how many quote the right rule word for word, as it is on the person's site. The mix of groups was chosen by hand, so read the groups; the totals depend on the mix.",
      cases: {
        files: [RuleCases.CASES, RuleCases.ANSWERS],
        sha256: cases.sha256,
        count: cases.cases.length,
        excluded: cases.excluded,
        groups: cases.groups,
      },
      close: () => cases.close(),
      run: async () => {
        const results = [];
        for (const item of cases.cases) {
          if (ModelLog.fatal) {
            break;
          }
          results.push(await cases.ask(item));
        }
        return {results: results, whole: results.length === cases.cases.length};
      },
    };
  }

  /**
   * Say whether an answer's TAKES line names a kind, read as the desk reads items
   * (MemberAnswer.kinds()), or, when the desk cannot read the line, by the kind's word.
   *
   * :param answer: The agent's raw answer, or null.
   * :param kind: The kind looked for.
   * :param asked: The kinds the member was asked about.
   * :param labels: The board's labels by kind.
   * :param names: The member's own names for their packages by kind.
   * :return: True when the TAKES line names the kind.
   */
  static takesNames(answer, kind, asked, labels, names) {
    for (const line of String(answer || "").split(/\r?\n/)) {
      const match = MemberAnswer.LINE.exec(MemberAnswer.clean(line));
      if (!match || match[1].toLowerCase() !== "takes") {
        continue;
      }
      const read = MemberAnswer.kinds(match[2].trim(), asked, "TAKES:", labels, names);
      if (read.ok) {
        return read.kinds.includes(kind) || read.unasked.includes(kind);
      }
      return new RegExp(`\\b${kind}\\b`, "i").test(match[2]);
    }
    return false;
  }

  /**
   * Run one item for a number of runs, noting each run's model calls and errors.
   *
   * :param item: An item from item1() to item7().
   * :param runs: How many runs.
   * :param redactor: Removes the key from error texts.
   * :param progress: Called after each run with (index, record).
   * :return: The run records.
   */
  static async runAll(item, runs, redactor, progress) {
    const records = [];
    for (let index = 0; index < runs; index += 1) {
      if (ModelLog.fatal) {
        break;
      }
      const calls = [];
      ModelLog.current = calls;
      const started = performance.now();
      const record = {run: index + 1, startedAt: new Date().toISOString()};
      try {
        Object.assign(record, await item.run());
      } catch (error) {
        record.error = redactor.text(error && error.stack ? error.message : error).slice(0, 600);
      }
      ModelLog.current = null;
      record.wallMs = Math.round(performance.now() - started);
      record.modelCalls = calls.length;
      record.calls = calls;
      records.push(record);
      progress(index, record);
    }
    return records;
  }
}
