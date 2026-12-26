// One round of asking members' agents, after the visitor approved it on the board:
// each approved member is asked once, with exactly the sentence the board showed. Then,
// for each answer, under docs/08-member-reply-protocol.md, section 3:
// - the member's own site is read through its bridge: its working rules, each package's
//   own name and start rule (get_profile), and a quote for each package asked about
//   (quote_work). A member whose profile cannot be read is "Not checked": neither their
//   rules nor their start dates can be checked;
// - the three lines are read (js/member-answer.js), with the member's own names for
//   their packages ("Web design"); an answer that cannot be read is "Unclear answer";
// - the member's agent judges the owner's working rules itself, against each package's label;
//   its own quotes carry no label, so no code tells it the outcome (js/member-calls.js). The
//   page's quotes do pass the label, so the floor a member may keep in code (labelRules, a
//   word list, members/README.md) holds even when their agent misjudges: a package the agent
//   took that the site's word list refuses is declined by the site, that package only;
// - for each package declined, who decided is recorded (decision()): "agent" when their
//   agent declined it and quoted, word for word, a rule that is on the member's own site;
//   "agent-no-rule" when it quoted none; "site" when only the site's word list refused it;
// - a package taken by a member with a rule that limits what the client gets and that the label
//   leaves open, such as copy whose question named no language, taken by one who writes in one
//   language: that rule is the member's condition, in their own words and shown by code, and the
//   package's label says the language from there on (wordsIn());
// - a member who takes two or more packages is quoted again for each later one, in the
//   request's order, with notBefore set to the previous quote's nextStart, as their agent
//   is told to (members/template/network.hocon): those dates are the site's too;
// - a package the agent took that the member's site refuses to quote for any other reason
//   (below the minimum hours, say), or any figure in the text the site did not give (a price,
//   hours, a date, a payment share, a count of days or of revisions, in digits or in words:
//   js/member-answer.js and js/answer-numbers.js), makes
//   the answer "Rejected: not what the member's site quoted". A package the site can only
//   finish after the deadline is not a mismatch: the agent takes it with the condition that
//   the deadline moves (protocol section 2). Nor is a right date with another day's name
//   ("Wed, Jan 21, 2027" for a Thursday): the answer stands, and its card says so
//   (MemberAnswer.weekdaySlips()). No agent negotiates: an answer that offers a
//   price concession its site does not state ("10% off", "for free", "I'll waive the rush
//   fee") is "Rejected: the agent offered a discount its site does not quote"
//   (js/member-answer.js).
// Members whose answers stand go into the team options (js/team-options.js), with their
// start rules, which dates each team with the arbiter's scheduler and quotes each later
// package again with notBefore.
//
// The connector (js/member-calls.js in the browser, a stand-in in tests) does every
// contact: ask(list) and read(member, action, args). This file has no page code and makes
// no contact of its own.
//
// The visitor's shop (T28 part C) is asked and checked by exactly this code, from its own page
// in this browser: a member marked yours. Its answer and its teams are marked too (yours,
// withYours), so the board can say where it answered from and that Tally House cannot settle
// a team with it; state({assistant: true}) leaves it out, so the assistant's read of the board
// says nothing about it.
import { AskedLanguage } from "./asked-language.js";
import { Figures } from "./figures.js";
import { Languages } from "./languages.js";
import { MemberAnswer } from "./member-answer.js";
import { MemberRules } from "./member-rules.js";
import { Packages } from "./packages.js";
import { TeamOptions } from "./team-options.js";
import { TeamSchedule } from "./team-schedule.js";

/**
 * Runs one round and keeps its state: the answers, the checks and the team options.
 */
export class MemberRound {
  /**
   * What each member's status says. The card shows it while a member is waited for and when
   * something is wrong. "Answer stands" is on no card: one that says what they take and what they
   * decline needs no word for it (App.answerCard()). The recorded run was read with this word, and
   * its generator checks every answer against that (recordings/make-recording.mjs).
   */
  static VERDICTS = {
    waiting: "Waiting for their agent",
    reading: "Checking their own site",
    stands: "Answer stands",
    unclear: "Unclear answer",
    rejected: "Rejected: not what the member's site quoted",
    conceded: "Rejected: the agent offered a discount its site does not quote",
    unchecked: "Not checked: their site could not be read",
    changed: "Not checked: their site has changed since the recording",
    no_answer: "No answer",
  };

  /**
   * The statuses that end a member's part of the round.
   */
  static FINAL = ["stands", "unclear", "rejected", "unchecked", "no_answer"];

  /**
   * The statuses of a member whose answer is finished: their agent answered and the page has
   * read their site, whatever the checks found. "reading" (their agent answered, the page
   * still reads their site, and the card says "Checking their own site") is not counted yet,
   * so "4 of 4 answered" never shows while a card still says it is checking.
   */
  static ANSWERED = ["stands", "unclear", "rejected", "unchecked"];

  /**
   * The longest piece of a member agent's text the round keeps.
   */
  static MAX_TEXT = 600;

  /**
   * The version of the member reply protocol this round reads answers under
   * (docs/08-member-reply-protocol.md). 3: the member's agent judges the working rules
   * itself and its quotes carry no label. Under 2 the member's site refused a label before
   * the agent answered, so who decided is not said for an answer recorded under it.
   */
  static REPLY_PROTOCOL = 3;

  /**
   * Who can decline a package (docs/08, section 3): the member's agent, quoting a rule that
   * is on their site; the agent, quoting none; or only the site's own word list, after the
   * agent took the package.
   */
  static DECIDED = {
    agent: "agent",
    noRule: "agent-no-rule",
    site: "site",
  };

  /**
   * Start a round. Nothing is sent until run().
   *
   * :param setup: {id, scope, packages, deadline, today, members}: the round's number; the
   *   board's scope (packages and deadline) as text, to tell later whether the board
   *   changed; copies of the packages in board order; the deadline as YYYY-MM-DD or "";
   *   today as YYYY-MM-DD; and the members the visitor approved, each {handle, name,
   *   sample, siteAddress, siteUrl, networkUrl, packages, requestText}, where packages are
   *   the kinds the sentence asks about.
   */
  constructor(setup) {
    this.id = setup.id;
    this.scope = setup.scope;
    this.packages = setup.packages.map((item) => ({...item}));
    this.deadline = setup.deadline;
    this.today = setup.today;
    this.members = setup.members.map((member) => ({
      ...member,
      packages: [...member.packages],
      status: "waiting",
      // Their answer has passed its checks and is on its way to their card (run(), bring).
      sent: false,
      takes: [],
      declines: [],
      // Of the declined kinds, those the agent took and only the site's word list refused.
      refusedBySite: [],
      offered: [],
      condition: null,
      rulesQuoted: [],
      startsAfter: new Map(),
      agentNote: "",
      agentAside: "",
      parsed: false,
      agentText: "",
      fullText: "",
      problem: "",
      mismatches: [],
      // Right dates with another day's name (MemberAnswer.weekdaySlips()): shown, never a
      // reason to leave the answer out.
      weekdaySlips: [],
      // Those of them in the condition, for the teams, which quote it again.
      conditionSlips: [],
      // By kind, the packages they take under a rule of theirs that the label leaves open, such as
      // the one language their words come out in (wordsIn()).
      wordsIn: new Map(),
      // Their agent's condition when it only told that rule again (dropRetold()).
      ruleRetold: "",
      // The replay facts when the connector replayed this answer from a recording
      // (js/recorded-run.js): {recordedOn}. null for an answer asked live.
      replayed: null,
      // For a replayed answer, what the live check of their site found:
      // {state: "matched" | "unreachable" | "changed" | "unrecorded", detail}.
      siteCheck: null,
      siteRules: [],
      rushPct: null,
      quotes: new Map(),
    }));
    this.status = "asking";
    this.teams = null;
    this.chosen = null;
    this.quoteCache = new Map();
  }

  /**
   * Find a package of the round by kind.
   *
   * :param kind: A kind id.
   * :return: The package.
   */
  packageOf(kind) {
    return this.packages.find((item) => item.kind === kind);
  }

  /**
   * Find a member of the round by handle.
   *
   * :param handle: The member's handle.
   * :return: The member, or undefined.
   */
  memberOf(handle) {
    return this.members.find((member) => member.handle === handle);
  }

  /**
   * Ask every member once, read and check each answer as it comes, then work out the team
   * options. Never throws: a member who cannot be asked or read is left out with the
   * reason.
   *
   * :param calls: The connector, with ask(list) and read(member, action, args).
   * :param changed: Called after each change, so the page can show it.
   * :param bring: Optional: called with a member whose answer has passed its checks, before it
   *   counts as answered; the page takes the answer from their house to their card meanwhile
   *   (js/answer-letters.js). Until its promise resolves the member is still "reading", marked sent.
   * :return: A promise that resolves when the team options are ready.
   */
  async run(calls, changed, bring = null) {
    let pending;
    try {
      pending = calls.ask(this.members.map((member) => ({
        handle: member.handle,
        networkUrl: member.networkUrl,
        requestText: member.requestText,
        ...(member.yours ? {yours: true} : {}),
        // An address the visitor added: another part of the peer policy covers it.
        ...(member.added ? {added: true} : {}),
      })));
    } catch (error) {
      pending = this.members.map(() => Promise.resolve({ok: false, problem: String(error.message || error)}));
    }
    await Promise.all(this.members.map((member, index) => this.follow(member, pending[index], calls, changed, bring)));
    this.status = "pricing";
    changed();
    this.teams = await this.teamsFor(calls, this.members);
    this.status = "done";
    changed();
  }

  /**
   * Work out the team options from the answers that stand, quoting through the round's own
   * cache of reads (quoteRead()).
   *
   * :param calls: The connector.
   * :param members: The round's members to work them out from.
   * :return: A promise of the team options.
   */
  async teamsFor(calls, members) {
    try {
      return await TeamOptions.compute({
        packages: this.packages,
        members: members.filter((member) => member.status === "stands").map((member) => ({
          handle: member.handle,
          name: member.name,
          takes: member.takes,
          condition: member.condition,
          startsAfter: member.startsAfter,
          yours: member.yours === true,
          wordsIn: member.wordsIn,
        })),
        quote: this.quote.bind(this, calls),
        deadline: this.deadline,
      });
    } catch (error) {
      return {uncovered: [], yoursOnly: [], combinations: [], labels: {}, yoursLabels: {}, options: [], problems: [`The team options could not be worked out: ${String(error.message || error)}`], noneOnTime: false};
    }
  }

  /**
   * Take the visitor's shop out of the round once it is removed from this browser (T28 part
   * C, README section 3): its answer goes, and a finished round's team options are worked out
   * again from the answers that stand, with the quotes already read, so nothing is asked or
   * read again. A chosen team stays chosen (it never had the shop: such a team cannot be
   * chosen).
   *
   * :param calls: The connector.
   * :return: A promise of true when the shop was in the round.
   */
  async dropYours(calls) {
    const had = this.members.some((member) => member.yours);
    const members = this.members.filter((member) => !member.yours);
    if (!had || this.status !== "done") {
      this.members = members;
      return had;
    }
    // The answers and the teams change together, once the new teams are worked out, so the
    // board never shows a team whose member has gone.
    const chosen = this.chosen ? this.option(this.chosen) : null;
    const teams = await this.teamsFor(calls, members);
    this.members = members;
    this.teams = teams;
    const kept = chosen ? teams.options.find((combination) => combination.key === chosen.key) : null;
    this.chosen = kept ? kept.id : null;
    return true;
  }

  /**
   * Wait for one member's answer, then read and check it.
   *
   * :param member: The member.
   * :param pending: The promise of the connector's outcome: {ok: true, text} or {ok:
   *   false, problem}.
   * :param calls: The connector.
   * :param changed: Called after each change.
   */
  async follow(member, pending, calls, changed, bring = null) {
    let outcome;
    try {
      outcome = await pending;
    } catch (error) {
      outcome = {ok: false, problem: String(error.message || error)};
    }
    member.replayed = outcome && outcome.replayed ? {...outcome.replayed} : null;
    if (!outcome || !outcome.ok) {
      member.status = "no_answer";
      member.problem = (outcome && outcome.problem) || "Their agent did not answer.";
      changed();
      return;
    }
    try {
      await this.readAnswer(member, outcome.text, calls, changed);
    } catch (error) {
      member.status = "unchecked";
      member.problem = String(error.message || error);
    }
    // A replayed answer: what the live check of their site found (matched, could not be
    // read, or changed since the recording), so the board says exactly that.
    if (member.replayed && calls && typeof calls.siteCheck === "function") {
      member.siteCheck = calls.siteCheck(member.handle);
    }
    if (bring !== null && member.status === "stands") {
      member.status = "reading";
      member.sent = true;
      changed();
      try {
        await bring(member);
      } catch {
        // A letter that could not be shown changes nothing about the answer.
      }
      member.status = "stands";
    }
    changed();
  }

  /**
   * Read one answer and check it against the member's own site.
   *
   * :param member: The member.
   * :param text: Their agent's answer.
   * :param calls: The connector.
   * :param changed: Called after each change.
   */
  async readAnswer(member, text, calls, changed) {
    member.agentText = text.slice(0, MemberRound.MAX_TEXT);
    member.fullText = text;
    // The card shows only "Checking their own site" until every read below is done, then
    // the whole answer at once: nothing it shows before the check can move afterwards.
    member.status = "reading";
    changed();
    // Every package's label on the board: an agent may name a package it was not asked
    // about by its label, which is then set aside as offered, not read as an answer.
    const labels = {};
    for (const item of this.packages) {
      labels[item.kind] = item.label;
    }
    // Their site's profile comes first: it gives the member's own name for each of their
    // packages, which their agent may write for a kind ("Web design"). So an answer that
    // cannot be read is "Unclear answer" only once the profile was read: without it the page
    // does not know those names, and what it could not read is their site (docs/08, section 3).
    const profileRead = await calls.read(member, "get_profile", {});
    const profile = MemberRound.readProfile(profileRead);
    const parsed = MemberAnswer.parse(text, member.packages, labels, profile.ok ? profile.names : {});
    if (!parsed.ok) {
      member.status = profile.ok ? "unclear" : "unchecked";
      member.problem = profile.ok ? parsed.problem : profile.problem;
      return;
    }
    member.takes = parsed.takes;
    member.declines = parsed.declines;
    member.offered = parsed.offered || [];
    member.condition = parsed.condition;
    member.agentNote = parsed.note;
    // The CONDITIONS line's sentences that only restate the quote (MemberAnswer.conditionParts()).
    member.agentAside = parsed.aside || "";
    member.parsed = true;
    if (!profile.ok) {
      member.status = "unchecked";
      member.problem = profile.problem;
      return;
    }
    member.startsAfter = profile.startsAfter;
    member.rulesQuoted = MemberAnswer.rulesQuoted(text, profile.rules);
    member.siteRules = profile.rules;
    member.rushPct = profile.rushPct;
    const raw = [];
    // The kinds the site refuses by a working rule read against their label, each with the
    // same work's quote without it.
    const plainQuotes = new Map();
    for (const kind of member.packages) {
      const item = this.packageOf(kind);
      const read = await this.quoteRead(calls, member, item, null);
      if (!read.ok) {
        member.status = "unchecked";
        member.problem = MemberRound.readProblem(`quote for ${item.label}`, read);
        return;
      }
      raw.push(read.result);
      const quote = MemberRound.inTheirLanguage(TeamOptions.readQuote(read.result), item, member.siteRules);
      member.quotes.set(kind, quote);
      // Their site refused this package by a working rule read against its label. Its
      // quote for the same work without the label is still the site's own figures, the ones
      // their agent read: those count as the site's figures for the check below, never as a
      // quote for the package.
      if (!quote.ok && quote.rule) {
        const plain = await this.quoteRead(calls, member, item, null, false);
        if (plain.ok) {
          raw.push(plain.result);
          plainQuotes.set(kind, TeamOptions.readQuote(plain.result));
        }
      }
    }
    // The floor (docs/08, sections 3 and 4): a package their agent took that their site's
    // word list refuses is declined by the site. Only that package: the rest of the answer
    // is still the agent's, and is checked and used like any.
    const taken = member.takes;
    member.refusedBySite = taken.filter((kind) => MemberRound.siteRule(member, kind) !== null);
    if (member.refusedBySite.length) {
      member.takes = taken.filter((kind) => !member.refusedBySite.includes(kind));
      member.declines = member.packages.filter((kind) => !member.takes.includes(kind));
    }
    // The quotes their agent was told to chain, when it took two or more packages, and what
    // the packages they take add up to, as their site quoted them: an agent may give the
    // total ("Total: $3,520"). When the site refused some of what the agent took, the agent
    // chained and added up those too, without the label: both sets are the site's figures.
    const totals = [];
    for (const kinds of member.refusedBySite.length ? [taken, member.takes] : [taken]) {
      const chained = await this.chainRead(calls, member, kinds, plainQuotes);
      if (!chained.ok) {
        member.status = "unchecked";
        member.problem = chained.problem;
        return;
      }
      raw.push(...chained.results);
      const alone = (kind) => plainQuotes.get(kind) || member.quotes.get(kind);
      totals.push(...MemberRound.takenTotals(
        kinds.map(alone),
        kinds.map((kind) => chained.quotes.get(kind) || alone(kind)),
      ));
    }
    // A board package their agent offered without being asked: its figures from their own
    // site (alone, chained with the packages they take, and the totals) count as the
    // site's in the check below, so an agent that states them is not rejected. They are
    // never a quote for the team options, which use only the packages asked about.
    totals.push(...await this.offeredFigures(calls, member, raw, taken, plainQuotes));
    // A package the member's own site refuses to quote cannot be taken. One the site can
    // only finish after the deadline can: the team options show its real finish date.
    const mismatches = [];
    for (const kind of member.takes) {
      const quote = member.quotes.get(kind);
      if (!quote.ok) {
        mismatches.push({type: "quote", said: `Takes ${this.packageOf(kind).label}`, site: [`Their site refuses it: ${quote.reason}`]});
      }
    }
    const dates = [this.today];
    if (this.deadline) {
      dates.push(this.deadline);
    }
    // The sentence the agent was sent and the board's labels may be repeated word for word:
    // a label such as "Free trial page" offers nothing.
    const echoes = [member.requestText, ...member.packages.map((kind) => this.packageOf(kind).label),
      ...member.offered.filter((kind) => this.packageOf(kind)).map((kind) => this.packageOf(kind).label)];
    const site = MemberAnswer.siteFigures(raw, dates, {
      rules: member.siteRules, rushPct: member.rushPct, totals: totals,
      // For the check of every other number: what else their site says of itself, the two
      // dates every answer turns on, and the work this member was asked about.
      profile: profileRead.result, today: this.today, deadline: this.deadline || null,
      labels: echoes.slice(1), kinds: [...new Set([...member.packages, ...member.offered])],
    });
    mismatches.push(...MemberAnswer.mismatches(text, site, member.rulesQuoted, echoes));
    member.mismatches = mismatches;
    member.weekdaySlips = MemberAnswer.weekdaySlips(text, site, member.rulesQuoted, echoes);
    // Every figure is the site's by now; a start after the work's own end is still none of it.
    member.condition = MemberAnswer.withoutLateStart(member.condition, raw);
    member.agentNote = MemberAnswer.withoutLateStart(member.agentNote, raw) || "";
    member.agentAside = MemberAnswer.withoutLateStart(member.agentAside, raw) || "";
    this.splitReasons(member);
    for (const kind of member.takes) {
      const words = MemberRound.wordsIn(member, this.packageOf(kind));
      if (words !== null) {
        member.wordsIn.set(kind, words);
        this.dropRetold(member, this.packageOf(kind), words);
      }
    }
    member.conditionSlips = MemberAnswer.weekdaySlips(member.condition || "", site, member.rulesQuoted, echoes);
    member.status = mismatches.length ? "rejected" : "stands";
  }

  /**
   * Hold a quote for words against the one language the member's site says they come out in: a
   * package whose label names another ("Website copy (English)") is refused by the member's own
   * rule about it, as their site itself does (MemberRules.languageRule()). A site made from an
   * older template quotes it, since its list of words does not hold every spelling.
   *
   * :param quote: The quote, in TeamOptions.readQuote()'s form.
   * :param item: The package.
   * :param rules: The member's working rules, from their site.
   * :return: The quote, or the refusal in its place.
   */
  static inTheirLanguage(quote, item, rules) {
    const ruled = quote.ok && quote.language
      ? MemberRules.languageRule({workingRules: rules}, {id: item.kind, language: quote.language}, item.label)
      : null;
    return ruled === null ? quote : {ok: false, reason: `Their rule “${ruled.rule}” rules out this work: its label names ${ruled.word}.`, rule: ruled.rule};
  }

  /**
   * The member's own rule that limits what the client gets from a package they take, when the
   * package's label leaves it open (MemberRules.openRules() says what settles one). An agent asked
   * for "Menu and opening hours text" mostly takes it without a word about the language, and the
   * client of an English or Portuguese site would settle for Japanese copy without having read so.
   * Code finds the rule in what the member's site gives, and never asks the agent or a model.
   * A rule about paying the member is not about what this package is: it goes to the terms step with
   * all their work (optionState(), paymentRules).
   *
   * :param member: The member, read and checked.
   * :param item: A package they take.
   * :return: {rule, language, label, condition}, or null when nothing is open. rule: the rule, word for
   *   word, or null when the site only gives the package a language. language: the one language the
   *   words come out in, or undefined when the rule names several or the label names another. label:
   *   the package's label, with that language at its end, for the teams and the arbiter. condition:
   *   the member's condition as the teams and the terms say it.
   */
  static wordsIn(member, item) {
    const quote = member.quotes.get(item.kind);
    if (!quote || !quote.ok) {
      return null;
    }
    const data = {workingRules: member.siteRules, packages: [{id: item.kind, ...(quote.language ? {language: quote.language} : {})}]};
    const [open] = MemberRules.openRules(data, item.kind, item.label).filter((entry) => !entry.payment);
    if (open === undefined) {
      return null;
    }
    const others = MemberRules.labelLanguages(item.label, item.kind).some((name) => !open.languages.includes(name));
    const language = open.languages.length === 1 && !others ? open.languages[0] : undefined;
    const said = open.rule ? `“${open.rule}”` : `Their site gives this work in ${language}.`;
    return {
      rule: open.rule,
      language: language,
      label: language ? AskedLanguage.withLanguage(item.label, [language]) : item.label,
      condition: language ? `${said} So the words of “${item.label}” will be in ${language}.` : `${said} Check that this fits “${item.label}”.`,
    };
  }

  /**
   * Words that add nothing to a rule about the language of the words, when an agent puts the rule
   * its own way: "Aiko writes copy in Japanese only, so the texts must be written in Japanese."
   */
  static RULE_WORDS = new Set((
    "a an the so and as for of in into to by be is are was will would must should can i she he they her his their it its this that these all any only just "
    + "write writes writing written wrote deliver delivers delivered provide provides provided produce produced come comes out "
    + "copy copywriting text texts word words wording content translate translates translated translation translations language work working rule rules says states because which means"
  ).split(" "));

  /**
   * Take out of the member's condition each sentence in which their agent only says again, in its
   * own words, the rule the page shows from the member's site (wordsIn()): it is that one condition,
   * not a second. A sentence with any word that is not the rule's, the label's, the member's name,
   * the language or one of RULE_WORDS may be a condition of its own and stays, and so does one with
   * a figure. The words are kept for "All their agent wrote".
   *
   * :param member: The member, read and checked.
   * :param item: The package.
   * :param words: What wordsIn() gave for it.
   */
  dropRetold(member, item, words) {
    if (!member.condition || !words.language) {
      return;
    }
    const split = (text) => MemberRules.labelWords(String(text).replace(/['’]s\b/g, "")).trim().split(" ");
    const known = new Set([...split(words.rule || ""), ...split(item.label), ...split(member.name), ...split(words.language)]);
    const retold = (sentence) => {
      const said = split(sentence);
      return said.includes(words.language.toLowerCase()) && said.every((word) => known.has(word) || MemberRound.RULE_WORDS.has(word));
    };
    const pieces = MemberAnswer.sentences(member.condition);
    const gone = pieces.filter(retold);
    if (gone.length) {
      const kept = pieces.filter((piece) => !gone.includes(piece));
      member.condition = kept.length ? MemberAnswer.joinSentences(kept) : null;
      member.ruleRetold = [member.ruleRetold, MemberAnswer.joinSentences(gone)].filter(Boolean).join(" ");
    }
  }

  /**
   * Read the site's figures for the board packages a member's agent offered without being
   * asked (MemberAnswer.parse(), offered): each one's quote, labelled as on the board,
   * and its plain quote, the one their agent reads, when the site refused it by a rule; the
   * quotes chained over the packages taken and offered together, in board order; and their
   * totals. A package not on the board has no size to quote and is skipped, as is a quote
   * the site could not give: these figures only keep an answer that states them from being
   * rejected.
   *
   * :param calls: The connector.
   * :param member: The member, with takes and offered.
   * :param raw: The quote_work results read so far; the offered ones are added to it.
   * :param taken: The kinds their agent took, the ones the site then refused included.
   * :param plainQuotes: A Map of the kinds asked about that the site refuses by their label
   *   to the same work's quote without it, in TeamOptions.readQuote()'s form.
   * :return: A promise of the totals to add, each {cents, currency, hours}.
   */
  async offeredFigures(calls, member, raw, taken, plainQuotes) {
    const offered = member.offered.filter((kind) => this.packageOf(kind));
    if (!offered.length) {
      return [];
    }
    const plainOnes = new Map(plainQuotes);
    const alone = new Map();
    for (const kind of taken) {
      alone.set(kind, plainOnes.get(kind) || member.quotes.get(kind));
    }
    for (const kind of offered) {
      const item = this.packageOf(kind);
      const read = await this.quoteRead(calls, member, item, null);
      if (!read.ok) {
        continue;
      }
      raw.push(read.result);
      const quote = TeamOptions.readQuote(read.result);
      alone.set(kind, quote);
      if (!quote.ok && quote.rule) {
        const plain = await this.quoteRead(calls, member, item, null, false);
        if (plain.ok) {
          raw.push(plain.result);
          plainOnes.set(kind, TeamOptions.readQuote(plain.result));
          alone.set(kind, plainOnes.get(kind));
        }
      }
    }
    const kinds = this.packages.map((item) => item.kind).filter((kind) => alone.has(kind));
    const chained = await this.chainRead(calls, member, kinds, plainOnes);
    if (chained.ok) {
      raw.push(...chained.results);
    }
    const quotes = chained.ok ? chained.quotes : new Map();
    return MemberRound.takenTotals(
      kinds.map((kind) => alone.get(kind)),
      kinds.map((kind) => quotes.get(kind) || alone.get(kind)),
    );
  }

  /**
   * Read the quotes a member's agent is told to chain when it takes two or more packages
   * (members/template/network.hocon): each later package it takes, in the request's
   * order, quoted again with notBefore set to the previous quote's nextStart. The dates
   * come from TeamSchedule, the scheduler the team options and the arbiter use, given
   * only this member's packages: no board order and no start rule, which the agent does
   * not apply, so one member does their packages one after another in the request's
   * order (docs/08-member-reply-protocol.md, section 6). Each read goes through
   * quoteRead(), so the team options reuse it.
   *
   * :param calls: The connector.
   * :param member: The member.
   * :param kinds: The kinds to chain, in order: the ones they take, or for
   *   offeredFigures() those and the ones offered.
   * :param plain: The kinds to quote without their label (a Map or Set of them): the ones
   *   the site refuses by it, which the agent quoted without it.
   * :return: {ok: true, results, quotes}: the chained quote_work results, ok or not, and
   *   the same in TeamOptions.readQuote()'s form by kind; or {ok: false, problem} when one
   *   of them could not be read.
   */
  async chainRead(calls, member, kinds, plain = new Set()) {
    const results = [];
    const quotes = new Map();
    if (kinds.length < 2) {
      return {ok: true, results: results, quotes: quotes};
    }
    let problem = null;
    await TeamSchedule.plan({
      packages: kinds.map((kind) => ({...this.packageOf(kind), follows: null})),
      uncovered: [],
      assignment: new Map(kinds.map((kind) => [kind, member.handle])),
      startsAfter: () => [],
      quote: async (handle, item, notBefore) => {
        const read = await this.quoteRead(calls, member, this.packageOf(item.kind), notBefore, !plain.has(item.kind));
        if (!read.ok) {
          const when = notBefore ? ` starting on or after ${Figures.dayText(notBefore)}` : "";
          problem = MemberRound.readProblem(`quote for ${item.label}${when}`, read);
          return {ok: false, reason: read.reason};
        }
        const quote = TeamOptions.readQuote(read.result);
        // The first package's quote is the one already read without notBefore.
        if (notBefore) {
          results.push(read.result);
          quotes.set(item.kind, quote);
        }
        return quote;
      },
    });
    return problem === null ? {ok: true, results: results, quotes: quotes} : {ok: false, problem: problem};
  }

  /**
   * The totals of the quotes for the packages one member takes, when they take two or
   * more: the sum of each package quoted on its own and, when their agent chained the
   * quotes (chainRead()), the sum with the chained ones, which can differ when a later
   * start changes the rush surcharge. Only these sums count, not those of some of the
   * packages: an agent sums what the member takes.
   *
   * :param alone: The member's quotes for the packages they take, each on its own, in
   *   TeamOptions.readQuote()'s form.
   * :param chained: The same packages' quotes with the chained ones in their place.
   * :return: [{cents, currency, hours}], one entry per different sum; empty for fewer than
   *   two packages, a quote that is not ok or quotes in different currencies.
   */
  static takenTotals(alone, chained) {
    const sum = (quotes) => {
      if (quotes.length < 2 || !quotes.every((quote) => quote && quote.ok && quote.currency === quotes[0].currency)) {
        return null;
      }
      return {
        cents: quotes.reduce((total, quote) => total + quote.cents, 0),
        currency: quotes[0].currency,
        hours: quotes.reduce((total, quote) => total + quote.hours, 0),
      };
    };
    const totals = [];
    for (const total of [sum(alone), sum(chained)]) {
      if (total !== null && !totals.some((entry) => entry.cents === total.cents && entry.currency === total.currency && entry.hours === total.hours)) {
        totals.push(total);
      }
    }
    return totals;
  }

  /**
   * Say why a read of a member's site gives nothing to check against. A recorded run's
   * connector (js/recorded-run.js) reads the site and may find it changed since the
   * recording: it then says what changed in whole sentences (changed: true), given as they
   * are, since their site was read.
   *
   * :param what: What was read, such as "profile" or "quote for Landing page design".
   * :param read: The connector's outcome: {ok: false, reason, changed}.
   * :return: The problem.
   */
  static readProblem(what, read) {
    if (read && read.changed && read.reason) {
      return read.reason;
    }
    return `Could not read their site's ${what}: ${(read && read.reason) || "no answer."}`;
  }

  /**
   * Read what the round needs from a member's get_profile: their working rules, their
   * rush surcharge, the name and the kinds each of their packages starts after
   * (packages[].label and packages[].startsAfter, docs/08, section 5). A site that gives
   * no startsAfter for a package has no start rule for it; one that gives something other
   * than a list of kinds cannot be read. A package without a name as text has none to
   * read an answer by. A site that gives no rush surcharge as a number has none to
   * restate.
   *
   * :param read: The connector's outcome: {ok: true, result} or {ok: false, reason}.
   * :return: {ok: true, rules, rushPct, startsAfter, names}, with rushPct a number or
   *   null, startsAfter a Map from kind to kinds and names an object from kind to the
   *   member's own name for that package, or {ok: false, problem}.
   */
  static readProfile(read) {
    if (!read || !read.ok) {
      return {ok: false, problem: MemberRound.readProblem("profile", read)};
    }
    const result = read.result;
    if (!result || typeof result !== "object" || !Array.isArray(result.workingRules)) {
      return {ok: false, problem: "Their site's profile has no list of working rules."};
    }
    const startsAfter = new Map();
    const names = {};
    if (result.packages !== undefined) {
      if (!Array.isArray(result.packages)) {
        return {ok: false, problem: "Their site's profile lists its packages in a form this page cannot read."};
      }
      for (const item of result.packages) {
        if (!item || typeof item !== "object" || typeof item.id !== "string") {
          return {ok: false, problem: "Their site's profile lists its packages in a form this page cannot read."};
        }
        const kinds = item.startsAfter === undefined ? [] : item.startsAfter;
        if (!Array.isArray(kinds) || !kinds.every((kind) => typeof kind === "string")) {
          return {ok: false, problem: `Their site's profile gives a start rule for ${item.id} that this page cannot read.`};
        }
        startsAfter.set(item.id, [...kinds]);
        if (typeof item.label === "string" && item.label.trim()) {
          names[item.id] = item.label;
        }
      }
    }
    const rush = result.rush && typeof result.rush === "object" ? result.rush.surchargePct : null;
    return {
      ok: true,
      rules: result.workingRules.filter((rule) => typeof rule === "string"),
      rushPct: typeof rush === "number" && Number.isFinite(rush) ? rush : null,
      startsAfter: startsAfter,
      names: names,
    };
  }

  /**
   * The arguments of a member's quote_work for one package: its kind, size and label, the
   * board's deadline and, for a package that waits for others, notBefore. The label is
   * the one the member was asked about: a member's site refuses a package its own word list
   * rules out by it (labelRules, members/README.md), so the floor holds here even when their
   * agent took the package. Their agent's own quotes carry no label (js/member-calls.js).
   *
   * :param item: The package.
   * :param notBefore: The first day the work may start, as YYYY-MM-DD, or null.
   * :param labelled: False to leave the label out: the site's plain quote for the work.
   * :return: The arguments.
   */
  quoteArgs(item, notBefore, labelled = true) {
    const args = {
      packageId: item.kind,
      size: item.size,
    };
    if (labelled) {
      args.label = item.label;
    }
    if (this.deadline) {
      args.deadline = this.deadline;
    }
    if (notBefore) {
      args.notBefore = notBefore;
    }
    return args;
  }

  /**
   * Read a member's quote for one package from their site, once per start date.
   *
   * :param calls: The connector.
   * :param member: The member.
   * :param item: The package.
   * :param notBefore: The first day the work may start, as YYYY-MM-DD, or null.
   * :param labelled: False to read the site's plain quote, without the label.
   * :return: A promise of {ok: true, result} with the site's result, or {ok: false, reason}
   *   when the site could not be read.
   */
  quoteRead(calls, member, item, notBefore, labelled = true) {
    const key = `${member.handle}|${item.kind}|${notBefore || ""}|${labelled ? "label" : "plain"}`;
    if (!this.quoteCache.has(key)) {
      this.quoteCache.set(key, calls.read(member, "quote_work", this.quoteArgs(item, notBefore, labelled)));
    }
    return this.quoteCache.get(key);
  }

  /**
   * The quote function team options use: the member's site's quote, in readQuote()'s form.
   *
   * :param calls: The connector.
   * :param handle: The member's handle.
   * :param item: The package.
   * :param notBefore: The first day the work may start, or null.
   * :return: A promise of the quote.
   */
  async quote(calls, handle, item, notBefore) {
    const read = await this.quoteRead(calls, this.memberOf(handle), item, notBefore);
    return read.ok ? TeamOptions.readQuote(read.result) : {ok: false, reason: read.reason};
  }

  /**
   * Look up a team option by id.
   *
   * :param id: The option's id, such as "team-3".
   * :return: The combination, or null when the round has no such option.
   */
  option(id) {
    if (!this.teams) {
      return null;
    }
    return this.teams.options.find((combination) => combination.id === id) || null;
  }

  /**
   * Describe one quote for a reader: hours, price, start and finish, rush.
   *
   * :param quote: A quote in readQuote()'s form.
   * :return: The quote as plain data, written by code.
   */
  static quoteState(quote) {
    if (!quote || !quote.ok) {
      return null;
    }
    return {
      hours: quote.hours,
      price: Figures.money(quote.cents, quote.currency),
      start: Figures.day(quote.start),
      finish: Figures.day(quote.finish),
      meetsDeadline: quote.feasible,
      rush: quote.rush ? `${quote.rushSurchargePct}% rush included` : null,
    };
  }

  /**
   * The working rule a member's own site refuses a package by, when its word list does: the
   * refusal of a labelled quote carries the rule as written (labelRules, members/README.md).
   * Only a rule that is one of the working rules their profile gave counts, so the board
   * shows the member's own words, from code. It says nothing about what their agent decided
   * (decision()).
   *
   * :param member: The member.
   * :param kind: The package's kind.
   * :return: The rule, or null.
   */
  static siteRule(member, kind) {
    const quote = member.quotes.get(kind);
    if (!quote || quote.ok || typeof quote.rule !== "string" || !member.siteRules.includes(quote.rule)) {
      return null;
    }
    return quote.rule;
  }

  /**
   * The working rules an answer gives as the reason for a decline: rules that are on the
   * member's own site, quoted word for word (MemberAnswer.rulesQuoted()). A rule quoted only
   * on the CONDITIONS line of an answer that takes other work is a term for that work ("I
   * don't work weekends."), not a reason to decline, unless its sentence there says the work
   * is declined, or it is the very rule the site's word list refuses this package by.
   *
   * :param member: The member.
   * :param kind: The declined package's kind.
   * :return: The rules, as the member's site writes them; empty when the answer gives none.
   */
  static declineRules(member, kind) {
    // A rule that names another piece of work they declined, and not this one, is why that one is
    // declined: "I don't translate legal text." is no reason against the copy.
    const others = member.declines.filter((other) => other !== kind);
    return MemberRound.declineRulesOf(member, kind)
      .filter((rule) => !others.some((other) => MemberRound.rulesOn(rule, other)) || MemberRound.rulesOn(rule, kind));
  }

  /**
   * Say whether a working rule names a kind of work by its own word: "translate" for a
   * translation, "copy" or "write" for copy, and so on.
   */
  static rulesOn(rule, kind) {
    const words = {translation: "translat\\w*", copy: "copy\\w*|writ(?:e|es|ing)", design: "design\\w*", logo: "logos?", frontend: "front[- ]?end|build\\w*|develop\\w*|cod(?:e|ing)", illustration: "illustrat\\w*|draw\\w*"}[kind];
    return words !== undefined && new RegExp(`\\b(?:${words})\\b`, "i").test(rule);
  }

  /**
   * declineRules(), whatever other work the answer declines.
   */
  static declineRulesOf(member, kind) {
    const floor = MemberRound.siteRule(member, kind);
    if (floor !== null && member.rulesQuoted.includes(floor)) {
      return [floor];
    }
    const elsewhere = [];
    const conditions = [];
    for (const line of member.fullText.split(/\r?\n/)) {
      const match = MemberAnswer.LINE.exec(MemberAnswer.clean(line));
      if (match && match[1].toLowerCase() === "conditions") {
        conditions.push(match[2]);
      } else if (!match) {
        elsewhere.push(line);
      }
    }
    const quotedIn = (text) => MemberAnswer.rulesQuoted(text, member.rulesQuoted);
    const terms = quotedIn(conditions.join("\n"));
    const reasons = quotedIn(elsewhere.join("\n"));
    const apart = reasons.filter((rule) => !terms.includes(rule));
    if (reasons.length) {
      return apart.length ? apart : reasons;
    }
    if (!member.takes.length) {
      return terms;
    }
    // The sentences there that say it: a rule in another one is a term of the work taken.
    const says = MemberAnswer.sentences(conditions.join("\n")).filter((piece) => MemberAnswer.DECLINE_WORDS.test(MemberAnswer.withoutRules(piece, terms)));
    const said = quotedIn(says.join("\n"));
    return !says.length || said.length ? said : terms;
  }

  /**
   * Take the reasons for what their agent declined out of the member's condition, once their
   * site has been read (MemberAnswer.declineParts()): the card, the teams and their count of
   * conditions all read member.condition. An agent that took nothing has no condition at all.
   * The words are kept: with the aside when the decline shows its rule, and as the agent's own
   * words on the card when it gives none, since they are then the only reason there is.
   *
   * :param member: The member, read and checked.
   */
  splitReasons(member) {
    this.dropRefused(member);
    const declined = member.declines.filter((kind) => !member.refusedBySite.includes(kind));
    if (!declined.length || !member.condition) {
      return;
    }
    const taken = [...member.takes, ...member.refusedBySite];
    const texts = (kinds) => kinds.flatMap((kind) => [this.packageOf(kind).label, (Packages.kind(kind) || {label: kind}).label]);
    const reasons = [...new Set(declined.flatMap((kind) => [...MemberRound.declineRules(member, kind), MemberRound.siteRule(member, kind)]).filter(Boolean))];
    const others = member.siteRules.filter((rule) => !reasons.includes(rule));
    const split = taken.length ? MemberAnswer.declineParts(member.condition, {
      declined: MemberAnswer.workWords(declined, [...texts(declined), ...reasons], [...texts(taken), ...others]),
      taken: MemberAnswer.workWords(taken, texts(taken), texts(declined)),
      rules: member.siteRules,
      reasons: reasons,
    }) : {condition: null, reason: member.condition};
    member.condition = split.condition;
    const join = (...texts) => texts.filter(Boolean).join(" ");
    if (declined.every((kind) => MemberRound.decision(member, kind).rules.length)) {
      member.agentAside = join(member.agentAside, split.reason);
    } else {
      member.agentNote = join(split.reason, member.agentNote);
    }
  }

  /**
   * Take out of the member's condition what it says of a package their agent took and their site
   * then refused: "so the bakery copy will be delivered in Japanese" is no condition of anything
   * once that copy is declined. With no other package taken, the whole of it goes. The words are
   * kept with the aside.
   *
   * :param member: The member, read and checked.
   */
  dropRefused(member) {
    if (!member.refusedBySite.length || !member.condition) {
      return;
    }
    const texts = (kinds) => kinds.flatMap((kind) => [this.packageOf(kind).label, (Packages.kind(kind) || {label: kind}).label]);
    // A language in a label tells no package from another.
    const refused = MemberAnswer.workWords(member.refusedBySite, texts(member.refusedBySite), [...texts(member.takes), ...Languages.NAMES]);
    const taken = MemberAnswer.workWords(member.takes, texts(member.takes), [...texts(member.refusedBySite), ...Languages.NAMES]);
    const pieces = MemberAnswer.sentences(member.condition);
    const gone = pieces.filter((piece) => !member.takes.length || (refused.test(piece) && !taken.test(piece)));
    if (gone.length) {
      const kept = pieces.filter((piece) => !gone.includes(piece));
      member.condition = kept.length ? MemberAnswer.joinSentences(kept) : null;
      member.agentAside = [member.agentAside, MemberAnswer.joinSentences(gone)].filter(Boolean).join(" ");
    }
  }

  /**
   * Who decided one declined package, and by which rule (docs/08, section 3).
   *
   * :param member: The member, read and checked.
   * :param kind: The declined package's kind.
   * :return: {decidedBy, rules}: one of DECIDED, and the member's own rules it rests on.
   */
  static decision(member, kind) {
    if (member.refusedBySite.includes(kind)) {
      return {decidedBy: MemberRound.DECIDED.site, rules: [MemberRound.siteRule(member, kind)]};
    }
    const rules = MemberRound.declineRules(member, kind);
    return {decidedBy: rules.length ? MemberRound.DECIDED.agent : MemberRound.DECIDED.noRule, rules: rules};
  }

  /**
   * Say whether who decided can be told for an answer: always for one asked live; for a
   * replayed one, only when it was recorded under this version of the protocol. Under an
   * earlier one the member's site refused a label before their agent answered.
   *
   * :param member: The member.
   * :return: True when it can.
   */
  static tellsWhoDecided(member) {
    return !member.replayed || member.replayed.replyProtocol === MemberRound.REPLY_PROTOCOL;
  }

  /**
   * Say what a member's status says on the board. An answer rejected for a concession its
   * site does not state says so, whatever else was wrong with it.
   *
   * :param member: The member.
   * :return: The verdict.
   */
  static verdict(member) {
    if (member.status === "rejected" && member.mismatches.some((entry) => entry.type === "concession")) {
      return MemberRound.VERDICTS.conceded;
    }
    if (member.status === "unchecked" && member.siteCheck && member.siteCheck.state === "changed") {
      return MemberRound.VERDICTS.changed;
    }
    return MemberRound.VERDICTS[member.status];
  }

  /**
   * What a package they take carries for a reader when a rule of theirs is open on it.
   *
   * :param words: What wordsIn() gave, or undefined.
   * :return: {condition: true, rule, language}, each of the last two only when there is one, or {}.
   */
  static openState(words) {
    return words === undefined ? {} : {condition: true, ...(words.rule ? {rule: words.rule} : {}), ...(words.language ? {language: words.language} : {})};
  }

  /**
   * Describe one member's answer for a reader, with the numbers from their site's quotes.
   *
   * :param member: The member.
   * :return: The answer as plain data.
   */
  answerState(member) {
    const state = {
      handle: member.handle,
      name: member.name,
      sample: member.sample,
      siteAddress: member.siteAddress,
      askedAbout: member.packages,
      requestText: member.requestText,
      status: member.status,
      verdict: MemberRound.verdict(member),
    };
    if (member.yours) {
      state.yours = true;
    }
    // A member the visitor added by address (js/add-member.js): asked and checked like any.
    if (member.added) {
      state.added = true;
    }
    if (member.replayed) {
      state.replayed = {...member.replayed};
    }
    if (member.siteCheck) {
      state.siteCheck = {...member.siteCheck};
    }
    // While their site is being read ("reading"), the answer is not shown at all: it
    // appears whole once checked. An answer read whose site could not be read
    // ("unchecked") is shown without the site's figures, and says nothing in it is checked.
    const unchecked = member.status === "unchecked" && member.parsed === true;
    if (["stands", "rejected"].includes(member.status) || unchecked) {
      state.takes = member.takes.map((kind) => ({
        kind: kind,
        label: this.packageOf(kind).label,
        quote: unchecked ? null : MemberRound.quoteState(member.quotes.get(kind)),
        // A rule of theirs the label leaves open, word for word from their site (wordsIn()).
        ...MemberRound.openState(member.wordsIn.get(kind)),
      }));
      state.declines = member.declines.map((kind) => {
        const decline = {kind: kind, label: this.packageOf(kind).label};
        if (unchecked) {
          return decline;
        }
        const rule = MemberRound.siteRule(member, kind);
        if (rule !== null) {
          decline.siteRule = rule;
        }
        if (MemberRound.tellsWhoDecided(member)) {
          const decision = MemberRound.decision(member, kind);
          decline.decidedBy = decision.decidedBy;
          if (decision.rules.length) {
            decline.rules = decision.rules;
          }
        }
        return decline;
      });
      if (member.offered.length) {
        // Kinds their agent took without being asked: shown, never in a team.
        state.offered = member.offered.map((kind) => ({kind: kind, label: this.packageOf(kind) ? this.packageOf(kind).label : null}));
      }
      state.condition = member.condition;
      state.rulesQuoted = unchecked ? [] : member.rulesQuoted;
      state.agentNote = member.agentNote;
      if (member.agentAside) {
        state.agentAside = member.agentAside;
      }
      if (member.ruleRetold) {
        state.ruleRetold = member.ruleRetold;
      }
      state.checked = !unchecked;
    }
    if (member.status === "unclear" || (member.status === "unchecked" && !member.parsed && member.agentText)) {
      // What their agent wrote, where the page could not read it as an answer: unclear, or not
      // read because their site was not.
      // As plain text: a Markdown table or marks in it never show raw (MemberAnswer.plainText()).
      state.agentText = MemberAnswer.plainText(member.agentText);
    }
    if (member.problem) {
      state.problem = member.problem;
    }
    if (member.mismatches.length) {
      state.mismatches = member.mismatches.map((entry) => ({...entry, site: [...entry.site]}));
    }
    if (member.weekdaySlips.length) {
      state.weekdaySlips = member.weekdaySlips.map((entry) => ({...entry}));
    }
    return state;
  }

  /**
   * Describe one team option for a reader, with who does what, each price and date, what
   * each package waits for and why, the packages it leaves out, and the arguments each
   * quote used, so a later step can quote it again.
   *
   * :param combination: A combination from TeamOptions.
   * :return: The option as plain data.
   */
  optionState(combination) {
    return {
      id: combination.id,
      // A team with the visitor's shop says so; others are as they were.
      ...(combination.withYours ? {withYours: true} : {}),
      labels: combination.labels.map((label) => TeamOptions.LABELS[label]),
      price: Figures.money(combination.cents, combination.currency),
      priceCents: combination.cents,
      currency: combination.currency,
      finish: Figures.day(combination.finish),
      meetsDeadline: !combination.late,
      daysPastDeadline: combination.daysLate,
      members: combination.members,
      // site: said by code from the member's site, not in their agent's words.
      conditions: combination.conditionList.map((entry) => ({member: entry.name, condition: entry.text, ...(entry.site ? {site: true} : {})})),
      notCovered: combination.notCovered.map((item) => ({kind: item.kind, label: item.label})),
      work: combination.work.map((entry) => {
        const member = this.memberOf(entry.handle);
        const quoteArgs = this.quoteArgs(this.packageOf(entry.kind), entry.notBefore || null);
        const paymentRules = MemberRules.paymentRules(member.siteRules);
        return {
          package: entry.label,
          kind: entry.kind,
          member: entry.name,
          handle: entry.handle,
          siteAddress: member.siteAddress,
          siteUrl: member.siteUrl,
          hours: entry.hours,
          price: Figures.money(entry.cents, entry.currency),
          priceCents: entry.cents,
          start: Figures.day(entry.start),
          finish: Figures.day(entry.finish),
          daysPastDeadline: entry.daysLate,
          rush: entry.rush ? `${entry.rushSurchargePct}% rush included` : null,
          // The member's rule the client accepts with it (wordsIn()): the request to the arbiter
          // names it, and the signed sheet holds it.
          ...(entry.rule ? {rule: entry.rule} : {}),
          // Their site's rules about paying them, whatever their agent wrote: they go the same way.
          ...(paymentRules.length ? {paymentRules: paymentRules} : {}),
          waitsFor: entry.waitsFor.map((wait) => ({kind: wait.kind, label: wait.label, because: [...wait.because]})),
          quoteArgs: quoteArgs,
        };
      }),
    };
  }

  /**
   * Say whether every member asked about a package gave an answer that stands. Only then is
   * "Nobody took it" the whole truth: otherwise someone asked about it did not answer, or
   * their answer was left out, or nobody was asked about it at all (wasAsked()).
   *
   * :param kind: The package's kind.
   * :return: True when at least one member was asked about it and every one of them has
   *   an answer that stands.
   */
  everyoneAnswered(kind) {
    const asked = this.members.filter((member) => member.packages.includes(kind));
    return asked.length > 0 && asked.every((member) => member.status === "stands");
  }

  /**
   * Say whether any member was asked about a package in this round. A package no member
   * takes, or one the visitor ticked nobody for, was asked of no one.
   *
   * :param kind: The package's kind.
   * :param street: True to count only members with their own site, not the visitor's shop.
   * :return: True when at least one member was asked about it.
   */
  wasAsked(kind, street = false) {
    return this.members.some((member) => member.packages.includes(kind) && !(street && member.yours));
  }

  /**
   * Describe the team options for a reader. Every combination is counted; the unbeaten
   * ones are listed with their labels.
   *
   * :param options: {assistant}: true to leave out every team with the visitor's shop.
   * :return: The options as plain data, or null before they are worked out.
   */
  teamsState(options = {}) {
    if (!this.teams) {
      return null;
    }
    const assistant = options.assistant === true;
    const teams = assistant ? MemberRound.withoutYours(this.teams) : this.teams;
    const leftOut = [];
    for (const member of this.members) {
      if (member.status !== "stands" && !(assistant && member.yours)) {
        leftOut.push({member: member.name, why: MemberRound.verdict(member)});
      }
    }
    return {
      nobodyTook: teams.uncovered.map((item) => item.label),
      // Of those, the packages where someone asked did not answer or was left out, or that
      // nobody was asked about, so nobody took them only among the answers that stand.
      notAllAnswered: teams.uncovered.filter((item) => !this.everyoneAnswered(item.kind)).map((item) => item.label),
      // Of those, the packages no member was asked about, such as one no member takes.
      notAsked: teams.uncovered.filter((item) => !this.wasAsked(item.kind, assistant)).map((item) => item.label),
      combinations: teams.combinations.length,
      unbeaten: teams.combinations.filter((combination) => combination.unbeaten).map((combination) => combination.id),
      options: teams.options.map(this.optionState.bind(this)),
      oneMemberCanDoAll: teams.combinations.some((combination) => combination.members === 1),
      noneMeetsDeadline: teams.noneOnTime,
      leftOut: leftOut,
      problems: [...teams.problems],
      chosen: this.chosen,
      // How many teams have the visitor's shop, when any: listed, never settled (Tally House
      // reads every member's terms from their own site).
      ...(teams.combinations.some((combination) => combination.withYours) ? {withYours: teams.combinations.filter((combination) => combination.withYours).length} : {}),
    };
  }

  /**
   * The team options without any team that has the visitor's shop, for the assistant's read.
   *
   * :param teams: The round's team options.
   * :return: A copy without them.
   */
  static withoutYours(teams) {
    const keep = (combination) => !combination.withYours;
    return {
      ...teams,
      // among the members, nobody took what only the shop did
      uncovered: [...teams.uncovered, ...(teams.yoursOnly || [])],
      yoursOnly: [],
      combinations: teams.combinations.filter(keep),
      options: teams.options.filter(keep),
      yoursLabels: {},
    };
  }

  /**
   * Describe the whole round for a reader.
   *
   * :param options: {assistant}: true for the assistant's read, without the visitor's shop.
   * :return: The round as plain data.
   */
  state(options = {}) {
    // The assistant's read leaves the visitor's shop out (its answer and its teams).
    const members = options.assistant ? this.members.filter((member) => !member.yours) : this.members;
    return {
      status: this.status,
      asked: members.length,
      // Members whose agent answered (whatever the check then found), members who are done
      // either way, and the names of those whose agent gave no answer.
      answered: members.filter((member) => MemberRound.ANSWERED.includes(member.status)).length,
      finished: members.filter((member) => MemberRound.FINAL.includes(member.status)).length,
      noAnswer: members.filter((member) => member.status === "no_answer").map((member) => member.name),
      answers: members.map(this.answerState.bind(this)),
      teams: this.teamsState(options),
    };
  }
}
