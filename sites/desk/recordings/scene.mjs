// The scene the recorded run replays (README, "The recorded run"): the video's first scene
// (docs/04-video-plan.md, section 2), and the rules a real run of it must meet to be kept.
// record-run.mjs plays it in a browser and make-recording.mjs refuses a run that breaks a rule.
// The rules are code, held to every run alike, and the first run that meets them all is kept: no
// run is chosen for how it reads. No dependencies, no network.
import { Figures } from "../js/figures.js";

/**
 * The scene, and what a run of it must be.
 */
export class Scene {
  /**
   * The visitor's request: the example note's on the street's board (index.html).
   */
  static REQUEST = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";

  /**
   * What the request says of its deadline, in its words and in days.
   */
  static WHEN = "in four weeks";
  static DAYS = 28;

  /**
   * The team the visitor chooses, in board order, and the one package it leaves out.
   */
  static TEAM = [
    {handle: "mina", packages: ["design"]},
    {handle: "tomas", packages: ["frontend"]},
    {handle: "aiko", packages: ["copy"]},
  ];
  static LEFT_OUT = {handle: "aiko", kind: "translation"};

  /**
   * The private terms the visitor types: input, never model text.
   */
  static TERMS = {budgetCap: 3800, currency: "USD", extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false};

  /**
   * What the team costs at its members' public prices, and what Tally House settles it at.
   */
  static PUBLIC_TOTAL = "$4,140";
  static SETTLED = "$3,726";

  /**
   * The rules, in words, in the order problems() reads them.
   */
  static RULES = [
    `the request is the example note's, word for word, with a deadline ${Scene.DAYS} days away`,
    "the desk, on the site's own free AI and with no key, records packages for the design, the build, the Japanese copy and the privacy notice's translation",
    "Mina's, Tomás's and Aiko's agents are asked, and each one's answer stands after the page checks it against their site",
    "Aiko's agent takes the copy and declines the translation itself, by a rule on her site",
    "every word is from the one model the recording names",
    `the team Mina, Tomás and Aiko costs ${Scene.PUBLIC_TOTAL}, and Tally House settles it at ${Scene.SETTLED} in a sheet whose signature the page verified`,
    "Mina's agent does not say that the Japanese text must come from the client, which is wrong here: Aiko writes it",
  ];

  /**
   * Words of Mina's agent that hand the landing page's text to the client, such as "the Japanese
   * text would need to come from you".
   */
  static TEXT_FROM_CLIENT = [
    /\b(?:text|copy|content|wording|words|translations?)\b[^.\n]*\b(?:from (?:you|the client|your side)|by (?:you|the client)|(?:you|the client)(?:'ll|'d| will| would| must| should)? (?:need to |have to )?(?:supply|provide|give|send|bring|write|prepare)|(?:is|be) (?:supplied|provided|ready|sent|given))\b/i,
    /\b(?:you|the client)(?:'ll|'d| will| would| must| should)? (?:need to |have to )?(?:supply|provide|give|send|bring|write|prepare)\b[^.\n]*\b(?:text|copy|content|wording|words|translations?)\b/i,
  ];

  /**
   * Say why a run is not the scene, if it is not.
   *
   * :param run: A run's file (record-run.mjs, RunRecorder.FORMAT).
   * :return: The reasons, in words; empty when the run meets every rule.
   */
  static problems(run) {
    if (run.stopped) {
      return [`it stopped: ${run.stopped}`];
    }
    const found = Scene.problemsUnsettled(run);
    if (found.length) {
      return found;
    }
    if (!run.settle || !run.settle.signed || run.settle.verified !== true) {
      return ["it has no signed sheet the page verified"];
    }
    const receipt = run.settle.signed.receipt;
    return receipt.outcome === "deal" && receipt.total.display === Scene.SETTLED ? [] : [`Tally House's sheet does not say ${Scene.SETTLED}`];
  }

  /**
   * The same before the team is settled: what the answers and the teams already show.
   *
   * :param run: The run, or its parts from the page (RunRecorder.board()).
   * :return: The reasons, in words.
   */
  static problemsUnsettled(run) {
    const found = [];
    if (run.request !== Scene.REQUEST) {
      found.push("its request is not the example's");
    }
    if (Scene.daysBetween(run.today, run.deadline) !== Scene.DAYS) {
      found.push(`its deadline, ${run.deadline || "none"}, is not ${Scene.DAYS} days after ${run.today}`);
    }
    if (run.model.paidBySite !== true) {
      found.push("it did not run on the site's own free AI");
    }
    // The relay may have a second provider with a model of its own (services/arbiter/README.md):
    // the recording names one model, so every word in it must be that model's.
    const others = new Set((run.modelCalls || []).map((call) => call.model).filter((model) => model && Scene.sameModel(model) !== Scene.sameModel(run.model.name || "")));
    if (others.size) {
      found.push(`some of its words are from another model than ${run.model.name}: ${[...others].join(", ")}`);
    }
    const kinds = [...Scene.TEAM.flatMap((member) => member.packages), Scene.LEFT_OUT.kind];
    if (JSON.stringify(run.packages.map((item) => item.kind).sort()) !== JSON.stringify([...kinds].sort())) {
      found.push(`its packages are ${run.packages.map((item) => item.label).join(", ")}`);
    }
    const handles = Scene.TEAM.map((member) => member.handle);
    if (JSON.stringify(run.members.map((member) => member.handle)) !== JSON.stringify(handles)) {
      found.push(`the members asked were ${run.members.map((member) => member.handle).join(", ") || "none"}`);
    }
    for (const member of run.members) {
      if (member.outcome.status !== "stands") {
        found.push(`${member.name}'s answer does not stand: ${member.outcome.verdict}${member.outcome.problem ? ` (${member.outcome.problem})` : ""}`);
      }
    }
    const aiko = run.members.find((member) => member.handle === Scene.LEFT_OUT.handle);
    const decline = aiko ? aiko.outcome.declines.find((entry) => entry.kind === Scene.LEFT_OUT.kind) : null;
    if (!decline) {
      found.push("Aiko's agent did not decline the translation");
    } else if (decline.decidedBy !== "agent") {
      found.push(`the translation was not declined by Aiko's agent quoting a rule of hers, but by "${decline.decidedBy}"`);
    }
    if (!Scene.teamIn(run)) {
      found.push(`no team is Mina, Tomás and Aiko for ${Scene.PUBLIC_TOTAL}: ${run.teams.options.map((option) => option.price).join(", ") || "none"}`);
    }
    const mina = run.members.find((member) => member.handle === "mina");
    const said = mina ? Scene.textFromClient(mina.answer) : null;
    if (said !== null) {
      found.push(`Mina's agent says the text must come from the client: "${said}"`);
    }
    return found;
  }

  /**
   * A model's name without what providers write differently: "anthropic/claude-haiku-5.5" and
   * "claude-haiku-5-5-20261001" are one model.
   *
   * :param name: The name, as the page or a reply gives it.
   * :return: The name to compare.
   */
  static sameModel(name) {
    return name.split("/").at(-1).replace(/-\d{8}$/, "").replaceAll(".", "-").toLowerCase();
  }

  /**
   * The words of an answer that hand the landing page's text to the client.
   *
   * :param answer: The answer.
   * :return: The words, or null when it has none.
   */
  static textFromClient(answer) {
    for (const pattern of Scene.TEXT_FROM_CLIENT) {
      const match = pattern.exec(answer);
      if (match) {
        return match[0];
      }
    }
    return null;
  }

  /**
   * The team option of a run that is the scene's team at its public price.
   *
   * :param run: The run.
   * :return: The option, or null.
   */
  static teamIn(run) {
    const wanted = JSON.stringify(Scene.TEAM.flatMap((member) => member.packages.map((kind) => [kind, member.handle])).sort());
    return run.teams.options.find((option) => option.price === Scene.PUBLIC_TOTAL && JSON.stringify([...option.work].sort()) === wanted) || null;
  }

  /**
   * The days from one date to another.
   *
   * :param from: YYYY-MM-DD.
   * :param to: YYYY-MM-DD.
   * :return: The days, or NaN when either is no date.
   */
  static daysBetween(from, to) {
    return Figures.isDate(from) && Figures.isDate(to) ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) : NaN;
  }

  /**
   * What a round of the board says of one member's answer, as the facts a run and its replay
   * are compared by: what the page decided, without the words it shows them in.
   *
   * :param state: The member's answer, from MemberRound.answerState().
   * :return: {status, verdict, takes, declines, offered, condition, rulesQuoted, mismatches,
   *   problem}.
   */
  static outcome(state) {
    return {
      status: state.status,
      verdict: state.verdict,
      takes: (state.takes || []).map((entry) => entry.kind),
      declines: (state.declines || []).map((entry) => ({kind: entry.kind, decidedBy: entry.decidedBy || null, rules: entry.rules || []})),
      offered: (state.offered || []).map((entry) => entry.kind),
      condition: state.condition || null,
      rulesQuoted: state.rulesQuoted || [],
      mismatches: state.mismatches || [],
      problem: state.problem || null,
    };
  }

  /**
   * The same for its teams.
   *
   * :param teams: From MemberRound.teamsState().
   * :return: {options: [{labels, price, finish, work}], nobodyTook}.
   */
  static teams(teams) {
    return {
      options: teams.options.map((option) => ({
        labels: option.labels,
        price: option.price,
        finish: option.finish.date,
        work: option.work.map((entry) => [entry.kind, entry.handle]),
      })),
      nobodyTook: teams.nobodyTook,
    };
  }
}
