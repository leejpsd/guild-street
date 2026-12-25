// The keyless recorded run (T31, docs/11 section 1): the same board, run by its own code,
// replaying only the AI's words from one real run of the video scene (recordings/scene-one.json,
// recorded by recordings/record-run.mjs and written by recordings/make-recording.mjs).
//
// What is replayed: the request and deadline as the desk recorded them, the splitter's work
// packages, and each member agent's answer to the exact sentence the board writes. What runs
// live: the board's code (the checks, the sentences, the team options, the Settle summary),
// a read of each asked member's own site through its bridge, and Tally House, which settles
// the request today and signs it.
//
// The member checks. A replayed answer states that day's dates ("start Fri, Dec 25"). A
// member's site quotes from today, so the board checks each answer against the site's reads
// for the recording's day, kept in the recording (what the site answered in that very run), and
// this connector reads the site live and refuses to use a recorded read unless every figure
// that does not depend on the day (hours, rate, price, currency, rules, start rules, label
// refusals) is the same today. A site that changed since leaves its answer "Not checked",
// with the reason.
//
// Which reply protocol the answers were recorded under is in the recording (replyProtocol,
// docs/08-member-reply-protocol.md). Under version 2 each member's site had refused a label
// before their agent answered, so the board does not say who decided such an answer's
// declines (MemberRound.tellsWhoDecided()); a recording made under the current one says it.
//
// The visitor steps through with "Next step"; nothing plays on its own. Chat is off: no AI
// model is called on a recorded run.
//
// Page code: it reads and fills the page's own fields as a visitor does. It never imports
// the settle step or the private budget (tests/private-budget.test.mjs); the recorded
// client's terms reach the settle step only through the settle step's own fields.
import { App } from "./board.js";
import { Directory } from "./directory.js";
import { Figures } from "./figures.js";
import { ModelAccess } from "./model-access.js";

/**
 * The board's connector during a recorded run: ask() replays recorded answers, read() reads
 * each member's site live and gives the board the recording day's read when the two agree.
 */
export class RecordedCalls {
  /**
   * :param recording: The recording (recordings/scene-one.json).
   * :param live: The live connector (js/member-calls.js) that reads members' sites through
   *   their bridges, or null when the runtime did not load.
   */
  constructor(recording, live) {
    this.recording = recording;
    this.live = live;
    // Live reads already made, by member, action and arguments, so one read serves every
    // recorded read it confirms.
    this.liveReads = new Map();
    // Called with each recorded member whose answer is replayed.
    this.onReplay = null;
    // What the live check of each member's site found, by handle: {state, detail}, where
    // state is "matched", "unreachable" (their site could not be read now), "changed" (it
    // was read and differs from the recording) or "unrecorded" (the recording has no such
    // read). The first failure stays: the round stops reading a member at it.
    this.siteChecks = new Map();
    // The working rules a member's site has now that it did not have on the recording's day.
    this.addedRules = new Map();
    // Whether the board's request is still the recorded one (RecordedRun sets it). Under
    // another request nothing is replayed.
    this.requestOk = () => true;
  }

  /**
   * The answer to a sentence when the board's request is no longer the recorded one.
   */
  static OTHER_REQUEST = "The request on the board is not the recorded one, so no recorded answer is replayed. Put back the recorded request, or use your own AI to ask them live.";

  /**
   * What the live check of a member's site found, for the board's labels.
   *
   * :param handle: The member.
   * :return: {state, detail}, with added, the rules their site has added since, when there are
   *   any; or null when their site was not read.
   */
  siteCheck(handle) {
    const check = this.siteChecks.get(handle);
    const added = this.addedRules.get(handle) || [];
    return check ? {...check, ...(added.length ? {added: [...added]} : {})} : null;
  }

  /**
   * Keep what the check of a member's site found. A failure is kept over a match, and the
   * first failure over a later one.
   *
   * :param handle: The member.
   * :param state: "matched", "unreachable", "changed" or "unrecorded".
   * :param detail: What it found, in words, or "".
   */
  noteCheck(handle, state, detail) {
    const before = this.siteChecks.get(handle);
    if (before && before.state !== "matched") {
      return;
    }
    if (before && state === "matched") {
      return;
    }
    this.siteChecks.set(handle, {state: state, detail: detail});
  }

  /**
   * What this connector sent: only the live reads of members' sites. A replayed answer
   * sends nothing; the page lists it apart, as replayed (js/settle-step.js).
   *
   * :return: The live connector's log, or an empty list.
   */
  get sent() {
    return this.live && Array.isArray(this.live.sent) ? this.live.sent : [];
  }

  /**
   * Nothing stops a recorded round: it needs no AI model.
   *
   * :return: null.
   */
  problem() {
    return null;
  }

  /**
   * Replay each member's recorded answer, when the board's sentence to them is the recorded
   * one byte for byte, and let the live connector read their sites.
   *
   * :param list: Up to four {handle, networkUrl, requestText}.
   * :return: One promise per member of {ok: true, text, replayed} or {ok: false, problem,
   *   replayed}.
   */
  ask(list) {
    if (this.live && typeof this.live.approveReads === "function") {
      this.live.approveReads(list);
    }
    const answers = list.map((call) => this.answerFor(call));
    const took = list.map((call, at) => (answers[at].ok ? this.recording.members.find((entry) => entry.handle === call.handle).answerMs : null));
    const after = RecordedCalls.playAfter(took);
    return answers.map((answer, at) => (after[at] > 0
      ? new Promise((done) => setTimeout(done, after[at], answer))
      : Promise.resolve(answer)));
  }

  /**
   * How long after "Ask" the first and the last recorded answer play, and the least time between
   * two, in milliseconds. The run took longer (each member's answerMs in the recording); the board
   * says that it plays faster (App.answersStatus()).
   */
  static PLAY = {first: 700, last: 2900, apart: 600};

  /**
   * When each recorded answer plays: in the order they came in the recorded run, spread as they were
   * then, over a few seconds.
   *
   * :param took: For each member asked, how long their agent took, in milliseconds, or null when
   *   there is no recorded answer: that one is said at once.
   * :return: For each, the milliseconds to wait.
   */
  static playAfter(took) {
    const known = took.map((ms, at) => ({ms: ms, at: at})).filter(({ms}) => Number.isFinite(ms)).sort((one, other) => one.ms - other.ms);
    const after = took.map(() => 0);
    const {first, last, apart} = RecordedCalls.PLAY;
    const span = known.length ? known[known.length - 1].ms - known[0].ms : 0;
    let before = -Infinity;
    for (const {ms, at} of known) {
      before = Math.max(before + apart, first + (span > 0 ? (ms - known[0].ms) / span * (last - first) : 0));
      after[at] = Math.round(before);
    }
    return after;
  }

  /**
   * The recorded answer for one call, word for word, or why there is none.
   *
   * :param call: {handle, requestText}.
   * :return: {ok: true, text, replayed: {recordedOn, replyProtocol}}, or {ok: false,
   *   problem, replayed: {recordedOn, missing: true}}.
   */
  answerFor(call) {
    const recordedOn = this.recording.recordedOn;
    if (!this.requestOk()) {
      return {ok: false, problem: RecordedCalls.OTHER_REQUEST, replayed: {recordedOn: recordedOn, missing: true}};
    }
    const member = this.recording.members.find((entry) => entry.handle === call.handle);
    if (!member || member.sentence !== call.requestText) {
      return {
        ok: false,
        problem: "This recording has no answer from their agent to this sentence, so nothing is replayed for them. Use your own AI to ask them live.",
        replayed: {recordedOn: recordedOn, missing: true},
      };
    }
    if (typeof this.onReplay === "function") {
      this.onReplay(member);
    }
    return {ok: true, text: member.answer, replayed: {recordedOn: recordedOn, replyProtocol: RecordedCalls.replyProtocol(this.recording)}};
  }

  /**
   * The version of the member reply protocol a recording's answers were made under. A
   * recording that names none is from before the field: version 2.
   *
   * :param recording: The recording.
   * :return: The version.
   */
  static replyProtocol(recording) {
    return Number.isInteger(recording.replyProtocol) ? recording.replyProtocol : 2;
  }

  /**
   * Read one of a member's shared reads for the board: the recording day's read, once the
   * member's site, read now, gives the same figures for everything that does not depend on
   * the day.
   *
   * :param member: The member, with handle and networkUrl.
   * :param name: get_profile or quote_work.
   * :param args: The arguments the board asks with.
   * :return: A promise of {ok: true, result} or {ok: false, reason}.
   */
  async read(member, name, args) {
    const recorded = this.recording.siteReads.find((entry) => entry.handle === member.handle && entry.name === name && RecordedCalls.sameArgs(entry.args, args));
    if (!recorded) {
      this.noteCheck(member.handle, "unrecorded", "");
      return {ok: false, reason: "the recording has no read of their site for this, so the recorded answer cannot be checked."};
    }
    if (!this.live) {
      this.noteCheck(member.handle, "unreachable", "");
      return {ok: false, reason: "the assistant's runtime did not load, so this page cannot read their site now."};
    }
    const plain = RecordedCalls.plainArgs(name, args);
    const key = `${member.handle}|${name}|${JSON.stringify(plain)}`;
    if (!this.liveReads.has(key)) {
      this.liveReads.set(key, this.live.read(member, name, plain));
    }
    const now = await this.liveReads.get(key);
    if (!now || !now.ok) {
      this.noteCheck(member.handle, "unreachable", "");
      return {ok: false, reason: (now && now.reason) || "no answer."};
    }
    const changed = RecordedCalls.changes(name, recorded.result, now.result);
    if (changed.length) {
      const who = RecordedCalls.firstName(member);
      const detail = RecordedCalls.changeText(who, name, changed, recorded.result, now.result);
      this.noteCheck(member.handle, "changed", detail);
      // Whole sentences, said as they are: their site was read, and it differs.
      return {ok: false, changed: true, reason: detail};
    }
    this.noteCheck(member.handle, "matched", "");
    if (name === "get_profile") {
      this.addedRules.set(member.handle, RecordedCalls.addedRules(recorded.result, now.result));
    }
    return {ok: true, result: JSON.parse(JSON.stringify(recorded.result))};
  }

  /**
   * A member's first name, from the round's member or the directory.
   *
   * :param member: The member, with handle and maybe name.
   * :return: The first name, such as "Mina".
   */
  static firstName(member) {
    const name = member.name || RecordedRun.memberName(member.handle);
    return String(name).split(" ")[0];
  }

  /**
   * Say what differs between a recorded read and today's, with the figures where there is
   * one to give, such as "Mina's site now gives a rate of $80 per hour; the recording's was
   * $70 per hour."
   *
   * :param who: The member's first name.
   * :param name: The read's action.
   * :param changed: What differs, from changes().
   * :param recorded: The recording day's result.
   * :param now: Today's result.
   * :return: One or more sentences.
   */
  static changeText(who, name, changed, recorded, now) {
    const money = (amount, currency) => (Number.isFinite(amount) && typeof currency === "string" ? Figures.money(Math.round(amount * 100), currency) : null);
    const rate = (profile) => (profile && profile.rate ? money(profile.rate.amount, profile.rate.currency) : null);
    const per = (profile) => (profile && profile.rate && profile.rate.per ? ` per ${profile.rate.per}` : "");
    const rush = (profile) => (profile && profile.rush && Number.isFinite(profile.rush.surchargePct) ? `+${profile.rush.surchargePct}% when the deadline is less than ${Figures.count(profile.rush.whenDeadlineWithinDays, "day", "days")} away` : "none");
    const what = name === "quote_work" ? ` for ${(recorded && recorded.package) || "this package"}` : "";
    const sentences = [];
    for (const field of changed) {
      if (field === "rate" && rate(recorded) && rate(now)) {
        sentences.push(`${who}'s site now gives a rate of ${rate(now)}${per(now)}; the recording's was ${rate(recorded)}${per(recorded)}.`);
      } else if (field === "rush surcharge") {
        sentences.push(`${who}'s site now gives a rush surcharge of ${rush(now)}; the recording's was ${rush(recorded)}.`);
      } else if (field === "minimum hours" && Number.isFinite(now.minHours) && Number.isFinite(recorded.minHours)) {
        sentences.push(`${who}'s site now gives a minimum of ${Figures.hours(now.minHours)}; the recording's was ${Figures.hours(recorded.minHours)}.`);
      } else if (field === "price" && money(now.basePrice, now.currency) && money(recorded.basePrice, recorded.currency)) {
        sentences.push(`${who}'s site now quotes ${money(now.basePrice, now.currency)}${what}; the recording's quote was ${money(recorded.basePrice, recorded.currency)}.`);
      } else if (field === "hours" && Number.isFinite(now.hours) && Number.isFinite(recorded.hours)) {
        sentences.push(`${who}'s site now quotes ${Figures.hours(now.hours)}${what}; the recording's quote was ${Figures.hours(recorded.hours)}.`);
      } else {
        sentences.push(`${who}'s site now gives other ${field}${what} than the recording's.`);
      }
    }
    return sentences.join(" ");
  }

  /**
   * Join words as a list, such as "rate and packages".
   *
   * :param words: The words.
   * :return: The list.
   */
  static listText(words) {
    return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  }

  /**
   * Say whether two argument objects are the same, whatever the order of their keys.
   *
   * :param left: One.
   * :param right: The other.
   * :return: True when they hold the same values.
   */
  static sameArgs(left, right) {
    const sorted = (value) => JSON.stringify(Object.keys(value || {}).sort().map((key) => [key, value[key]]));
    return sorted(left) === sorted(right);
  }

  /**
   * The arguments of the live read that confirms a recorded one: the same, without the
   * dates (deadline, notBefore), which the recording's day sets and which may have passed.
   *
   * :param name: The read's action.
   * :param args: The board's arguments.
   * :return: The arguments for the live read.
   */
  static plainArgs(name, args) {
    if (name !== "quote_work") {
      return {...args};
    }
    const plain = {};
    for (const key of ["packageId", "size", "hours", "label"]) {
      if (args[key] !== undefined) {
        plain[key] = args[key];
      }
    }
    return plain;
  }

  /**
   * The working rules a member's profile has now and did not have in a recorded read.
   *
   * :param recorded: The recording day's profile.
   * :param now: Today's.
   * :return: The rules, as the member wrote them.
   */
  static addedRules(recorded, now) {
    const before = recorded.workingRules || [];
    return (now.workingRules || []).filter((rule) => !before.includes(rule));
  }

  /**
   * The figures that differ between a recorded read and today's, among those that do not
   * depend on the day.
   *
   * A rule the member added since is no difference: the recorded answer was given under the
   * rules of its day, which the board reads it against, and the answers' line says which rule
   * is newer (App.replayedStatus()). A recorded rule that is gone or reworded is one. Whether
   * the member's site would now refuse the very work, by a new rule too, shows in the quote,
   * which is asked again with the recorded label.
   *
   * :param name: The read's action.
   * :param recorded: The recording day's result.
   * :param now: Today's result.
   * :return: The names of what differs, such as ["price"]; empty when nothing does.
   */
  static changes(name, recorded, now) {
    const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    const differ = [];
    if (!now || typeof now !== "object") {
      return ["answer"];
    }
    if (name === "get_profile") {
      const packages = (profile) => (Array.isArray(profile.packages) ? profile.packages : []).map((item) => [item.id, item.label, item.hours, item.startsAfter]);
      const rate = (profile) => profile.rate ? [profile.rate.amount, profile.rate.currency, profile.rate.per] : null;
      const rush = (profile) => profile.rush ? [profile.rush.surchargePct, profile.rush.whenDeadlineWithinDays] : null;
      for (const [what, read] of [["name", (profile) => [profile.name, profile.handle]], ["rate", rate], ["rush surcharge", rush], ["minimum hours", (profile) => profile.minHours], ["packages", packages], ["working rules", (profile) => profile.workingRules]]) {
        const kept = what === "working rules" ? {...now, workingRules: (now.workingRules || []).filter((rule) => !RecordedCalls.addedRules(recorded, now).includes(rule))} : now;
        if (!same(read(recorded), read(kept))) {
          differ.push(what);
        }
      }
      return differ;
    }
    if (recorded.ok !== now.ok) {
      return ["quote"];
    }
    if (!recorded.ok) {
      // A refusal by a working rule read against the label is the same whatever the day.
      return recorded.field === "label" && (recorded.field !== now.field || recorded.rule !== now.rule || recorded.reason !== now.reason) ? ["refusal"] : [];
    }
    for (const [what, fields] of [["package", ["packageId", "package", "size"]], ["hours", ["hours", "hoursFrom", "daysNeeded"]], ["price", ["currency", "basePrice"]]]) {
      if (fields.some((field) => !same(recorded[field], now[field]))) {
        differ.push(what);
      }
    }
    // Without a deadline the live quote has no rush: its basis matches a recorded quote
    // that had none.
    if (!recorded.rush && !same(recorded.priceBasis, now.priceBasis) && !differ.includes("price")) {
      differ.push("price");
    }
    return differ;
  }
}

/**
 * A recorded run on the desk's board: its banner, its "Next step", its labels, and the
 * chat turned off.
 */
export class RecordedRun {
  /**
   * The recording, beside the page.
   */
  static URL = "recordings/scene-one.json";

  /**
   * The recording format this page replays.
   */
  static FORMAT = "guild-desk-recording/1";

  /**
   * The chat's one line while a recorded run is on: the chat's column folds to it
   * (chatOff()). Why the chat is off is in the band above the board.
   */
  static CHAT_OFF = "Chat is off in this run.";

  /**
   * Scope's line while the board has no packages during a run. The page's own asks the
   * assistant, which is off now: "Next step" brings them, or, once the replay has stopped,
   * only the visitor can.
   */
  static NO_PACKAGES = "No work packages yet.";
  static NO_PACKAGES_STOPPED = "No work packages yet. Add one below.";

  /**
   * Read the recording and check its shape.
   *
   * :param fetchJson: (url) => a promise of the parsed JSON.
   * :param url: Where it is.
   * :return: A promise of the recording.
   * :raises Error: When it cannot be read or is not a recording this page replays.
   */
  static async load(fetchJson, url = RecordedRun.URL) {
    const recording = await fetchJson(url);
    const problem = RecordedRun.problem(recording);
    if (problem) {
      throw new Error(problem);
    }
    return recording;
  }

  /**
   * Say what is wrong with a recording, if anything.
   *
   * :param recording: The parsed file.
   * :return: The problem, or null.
   */
  static problem(recording) {
    if (!recording || recording.format !== RecordedRun.FORMAT) {
      return "The recording is not one this page can replay.";
    }
    if (!Figures.isDate(recording.recordedOn) || typeof recording.model !== "string" || typeof recording.request !== "string") {
      return "The recording has no date, model or request.";
    }
    if (!recording.deadline || !Figures.isDate(recording.deadline.date) || !Number.isInteger(recording.deadline.days)) {
      return "The recording has no deadline.";
    }
    if (!recording.scope || !Array.isArray(recording.scope.packages) || !Array.isArray(recording.members) || !Array.isArray(recording.siteReads)) {
      return "The recording has no packages, answers or site reads.";
    }
    for (const member of recording.members) {
      if (typeof member.handle !== "string" || typeof member.sentence !== "string" || typeof member.answer !== "string" || !Array.isArray(member.packages)) {
        return "An answer in the recording has no member, sentence or text.";
      }
    }
    return null;
  }

  /**
   * Make the run. Nothing changes on the board until begin().
   *
   * :param page: The board, App.page.
   * :param recording: The recording.
   * :param options: {live, onOwnAi}: the live connector (js/member-calls.js) or null, and
   *   what "Use your own AI" does.
   */
  constructor(page, recording, options = {}) {
    this.page = page;
    this.recording = recording;
    this.calls = new RecordedCalls(recording, options.live || null);
    this.calls.onReplay = this.onReplay.bind(this);
    this.onOwnAi = options.onOwnAi || null;
    this.started = false;
    this.facts = null;
    this.message = "";
    // Whether "Next step" has filled in the recorded client's terms, and pressed Settle:
    // it never fills them in twice, so it never overwrites what the visitor changed.
    this.termsFilled = false;
    this.settleTried = false;
    // The note this run puts in AI model settings, once it is there.
    this.settingsNoteNode = null;
    this.calls.requestOk = () => this.onRecordedRequest();
  }

  /**
   * Say whether the board's request is the recorded one. The recording has the AI's words
   * for that request only, so under any other nothing is replayed.
   *
   * :return: True before the run begins, and while the board's request is the recorded one.
   */
  onRecordedRequest() {
    return !this.started || this.page.request === this.recording.request;
  }

  /**
   * The replay facts the board labels its steps with (App.page.replay). They never hold the
   * recorded client's terms.
   *
   * :return: {recordedOn, model, deadline, deadlineDays, sentences, log}: sentences are the ones
   *   its members' agents were sent, which the board writes again byte for byte.
   */
  replayFacts() {
    return {
      recordedOn: this.recording.recordedOn,
      model: this.recording.model,
      deadline: this.recording.deadline.date,
      deadlineDays: this.recording.deadline.days,
      sentences: this.recording.members.map((member) => member.sentence),
      log: [],
    };
  }

  /**
   * The line under the conversation during a recorded run: that no model runs now. The
   * chat's column folds to one line during the run, so this shows only once the visitor
   * opens it with "Use your own AI"; the model and the day are under "How it was recorded".
   *
   * :return: The line.
   */
  static modelLine() {
    return "Recorded run: no AI model runs now. An AI model wrote the replayed words when it was recorded.";
  }

  /**
   * What is live in the recorded run, the second half of its one sentence: while the board is on its
   * way, and once Tally House has answered, by what its sheet says (App.AGREEMENT_NAMES).
   */
  static LIVE = "member sites and Tally House answer live, today";
  static ANSWERED = {
    "deal": "member sites and Tally House answered live, just now",
    "no-deal": "member sites and Tally House answered live, just now",
    "unverified": "this sheet is not verified as from Tally House",
    "other-request": "Tally House signed this sheet for another request",
  };

  /**
   * The recorded run's status, said once for every step, in the band: the AI's words are a
   * recording, its day, and what runs live. No step repeats it (12/24); the model, the
   * recording's own deadline and what is replayed are under "How it was recorded" (howText()).
   * The recorded deadline stays out of this line: two deadlines on one screen confuse
   * a first-time visitor. One sentence says both halves: with a second line at the agreement ("This
   * price is not from the recording: Tally House set it live, just now.") first-time
   * visitors could not tell what was recorded.
   *
   * :param recording: The recording.
   * :param outcome: What Tally House's sheet says, or null while there is none.
   * :return: The sentence.
   */
  static whatText(recording, outcome = null) {
    const live = outcome === null ? RecordedRun.LIVE : (RecordedRun.ANSWERED[outcome] || RecordedRun.ANSWERED.deal);
    return `The AI's words were recorded on ${Figures.dayText(recording.recordedOn)}; ${live}.`;
  }

  /**
   * The same in one line, for the bar at a phone's foot while the run is on.
   *
   * :param recording: The recording.
   * :return: The words: "AI recorded Dec 25; sites checked live."
   */
  static shortText(recording) {
    const day = Figures.toDate(recording.recordedOn);
    return `AI recorded ${Figures.MONTH_NAMES[day.getUTCMonth()]} ${day.getUTCDate()}; sites checked live.`;
  }

  /**
   * What "How it was recorded" says, from the recording file: the one run it is, with its day,
   * where it was made and its model; how many runs were made to get it (the file says why the
   * others were not kept); which dates count from which day; and what is live.
   *
   * :param recording: The recording.
   * :return: The text.
   */
  static howText(recording) {
    const source = recording.source || {};
    const day = Figures.dayText(recording.recordedOn);
    const where = source.address ? ` at ${Directory.addressText(source.address)}` : "";
    const run = `One real run on ${day}, in a browser${where}, on ${recording.model}. The AI split this request into the packages on the board, and each member's agent answered the sentence shown at Members; its answer is replayed here word for word.`;
    // The recording's own deadline is said here, and only here: the board shows the deadline
    // the same number of days from today, the one Tally House is sent.
    const deadline = recording.deadline && Figures.isDate(recording.deadline.date)
      ? ` The recorded request was due ${recording.deadline.when ? `${recording.deadline.when}, ` : ""}on ${Figures.dayText(recording.deadline.date)}: that date is in the sentences its members were asked. The deadline on this page is the same ${Figures.count(recording.deadline.days, "day", "days")} from today.`
      : "";
    const dates = "The answers' and the teams' dates count from the recording's day; Tally House dates its sheet from today.";
    const live = "Live now: each member's site is read to check the answers, the team options are worked out, and your terms go to Tally House.";
    return `${run}${RecordedRun.choiceText(source.runs)}${deadline} ${dates} ${live}`;
  }

  /**
   * How many runs were made for the recording, and which one it is. Choosing one is said, never
   * hidden; why the others were not kept is in the recording file, too long for the page.
   *
   * :param runs: {made, kept}, from the recording, or undefined.
   * :return: The sentence, after a space, or "" when the recording does not say.
   */
  static choiceText(runs) {
    if (!runs || !Number.isInteger(runs.made) || !Number.isInteger(runs.kept)) {
      return "";
    }
    return runs.made === 1
      ? " It is the only run made for this recording."
      : ` ${runs.made} runs were made for this recording and run ${runs.kept} was kept; ${RecordedRun.URL} on this site says why.`;
  }

  /**
   * The note at the top of AI model settings during a recorded run, in place of the
   * runtime's "In use" line, which names the model the page would use live and who pays.
   */
  static SETTINGS_NOTE = "In use: no AI model. This is the recorded run: no model runs now, and no key is used. To run the board live on your own AI, paste your API key below, then choose Save and start.";

  /**
   * "How your data moves" during a recorded run, by paragraph: no model runs, so nothing
   * goes to an AI provider or through Guild Street's relay.
   */
  static DATA_NOTES = {
    "#relay-note": "Recorded run: no AI model runs now, so nothing you do here goes to an AI provider or through Guild Street's relay. This page reads each asked member's site and, when you settle, sends the request to Tally House; What left this browser lists each request.",
    "#own-ai-note": "With your own AI account connected in AI model settings, the board runs live: your messages and the board's data go straight to your provider, on your key.",
    "#cap-note": "Your private budget cap never goes to an AI model. In this run it goes only to Tally House, in the settle request, when you settle terms.",
  };

  /**
   * The button's word when the replay can go on, and when it stopped for another request.
   */
  static NEXT = "Next step";

  /**
   * The next step's words longer than this many characters wrap on the folded banner instead of
   * ending in an ellipsis: they say why the replay stopped or why Settle did not go through,
   * and must be readable in full.
   */
  static LONG_WORDS = 80;

  static PUT_BACK = "Put back the recorded request";

  /**
   * Note one replayed item in the board's replay log.
   *
   * :param what: What it is.
   * :param text: Its exact words.
   */
  log(what, text) {
    if (this.facts) {
      this.facts.log.push({at: Date.now(), what: what, text: text});
      this.page.notify();
    }
  }

  /**
   * Log a member's answer as the connector replays it.
   *
   * :param member: The recorded member: {handle, sentence, answer}.
   */
  onReplay(member) {
    const name = RecordedRun.memberName(member.handle);
    this.log(`Replayed: ${name}'s agent's answer to “${member.sentence}”`, member.answer);
  }

  /**
   * A member's name from the directory, or the handle.
   *
   * :param handle: The handle.
   * :return: The name.
   */
  static memberName(handle) {
    const member = Directory.MEMBERS.find((entry) => entry.handle === handle);
    return member ? member.name : handle;
  }

  /**
   * Start the run on the board: the recording's day for the board's dates, this connector,
   * the labels, the chat off, and the recorded request and deadline, through the same
   * check the assistant's website_set_request goes through. Runs once.
   *
   * :return: {ok: true} or the board's refusal.
   */
  begin() {
    if (this.started) {
      return {ok: true};
    }
    this.started = true;
    App.recordedDay = this.recording.boardClock || `${this.recording.recordedOn}T12:00:00`;
    this.facts = this.replayFacts();
    this.page.connectMembers(this.calls);
    this.page.setReplay(this.facts);
    this.page.setModelInUse(null, RecordedRun.modelLine());
    const result = this.page.recordVisitorRequest({request: this.recording.request, deadline: this.recording.deadline.date});
    if (!result.ok) {
      this.message = `The board refused the recorded request: ${result.reason}`;
    } else {
      // The recording's own date is said only under "How it was recorded".
      this.log("Replayed: the request and its deadline, as the desk recorded them", `${this.recording.request}\nDeadline: ${this.recording.deadline.when} (${Figures.count(this.recording.deadline.days, "day", "days")} from the request)`);
    }
    this.chatOff();
    this.settingsNote();
    this.dataNotes();
    this.render();
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", () => RecordedRun.measureBar());
    }
    RecordedRun.watchBar();
    return result;
  }

  /**
   * Put the recorded run's note at the top of AI model settings, in place of the runtime's
   * "In use" line, which would name the model a live run uses and who pays for it. The
   * runtime's line is hidden, not changed: the runtime only ever sets its text. Nothing
   * happens when the runtime did not load.
   */
  settingsNote() {
    const inUse = RecordedRun.find("#ns-in-use");
    if (!inUse) {
      return;
    }
    inUse.hidden = true;
    // With the relay off, the street's own note (FrontDoor.settingsNote()) gives way to this one.
    const relayOff = RecordedRun.find("#relay-off-in-use");
    if (relayOff) {
      relayOff.hidden = true;
    }
    let note = this.settingsNoteNode || RecordedRun.find("#recorded-in-use");
    if (!note) {
      note = document.createElement("p");
      note.id = "recorded-in-use";
      note.className = "ns-in-use recorded-in-use";
      if (typeof inUse.before === "function") {
        inUse.before(note);
      }
    }
    note.textContent = RecordedRun.SETTINGS_NOTE;
    this.settingsNoteNode = note;
  }

  /**
   * Say in "How your data moves" what moves during a recorded run.
   */
  dataNotes() {
    for (const [selector, text] of Object.entries(RecordedRun.DATA_NOTES)) {
      const node = RecordedRun.find(selector);
      if (node) {
        node.textContent = text;
      }
    }
  }

  /**
   * A moment in the visitor's own time, for the relay's notice: "5:15 AM" today, "9:00 AM
   * tomorrow", or "9:00 AM on Wed, Dec 16, 2026" further on. The clock shows minutes, so the moment
   * is rounded up to the next whole minute: trying again at the time shown always works
   * (rounding down would show a minute at which the relay still refuses).
   *
   * :param at: The moment, in milliseconds.
   * :param now: Now, in milliseconds.
   * :return: The text.
   */
  static timeText(at, now) {
    const when = new Date(Math.ceil(at / 60000) * 60000);
    const time = when.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
    const today = new Date(now);
    const days = Math.round((new Date(when.getFullYear(), when.getMonth(), when.getDate()) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    if (days <= 0) {
      return time;
    }
    return days === 1 ? `${time} tomorrow` : `${time} on ${when.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric", year: "numeric"})}`;
  }

  /**
   * How long to wait, in words, for the burst limit's notice: counted to the minute the notice
   * shows (timeText()), so "in about N minutes" and the time say the same thing, and never
   * "under a minute" when the time shown is the minute after the current one.
   *
   * :param seconds: The relay's Retry-After.
   * :param now: Now, in milliseconds.
   * :return: The words, such as "in about 6 minutes".
   */
  static waitText(seconds, now) {
    const minutes = Math.ceil((Math.ceil((now + seconds * 1000) / 60000) * 60000 - now) / 60000);
    return minutes <= 1 ? "in about a minute" : `in about ${Figures.count(minutes, "minute", "minutes")}`;
  }

  /**
   * The board's one notice when Guild Street's relay refused a model call: which limit, and
   * when to try again, from the relay's Retry-After (seconds) added to now; never a time the
   * relay did not give. None of the relay's limits (it has no key, its provider failed): that
   * the AI cannot be reached, and no time. Each goes on with the two ways on, the recorded run
   * and the visitor's own AI (offerSwitch()).
   *
   * :param detail: The runtime's trace event for the failed call.
   * :param now: Now, in milliseconds.
   * :return: {limit, lead, after, see}: the limit (or null), the sentence in bold, the words
   *   after it up to the recorded run's link, and the link's words.
   */
  static relayNotice(detail, now = Date.now()) {
    const limit = ModelAccess.relayLimit(detail);
    const lead = ModelAccess.relayLead(limit);
    const seconds = Number(detail && detail.retryAfter);
    const known = Number.isFinite(seconds) && seconds > 0;
    const at = known ? RecordedRun.timeText(now + seconds * 1000, now) : "";
    const until = " Until then, ";
    const see = "see the recorded run";
    switch (limit) {
      case "burst": {
        const wait = !known ? "" : RecordedRun.waitText(seconds, now);
        return {limit: limit, lead: lead, after: known ? ` Try again at ${at}, ${wait}.${until}` : ` Try again in a few minutes.${until}`, see: see};
      }
      case "day":
      case "address-cap":
      case "daily-cap":
        return {limit: limit, lead: lead, after: known ? ` It resets at ${at}.${until}` : " For now, ", see: see};
      case "busy":
        return {limit: limit, lead: lead, after: " Try again in a few seconds, ", see: see};
      default:
        return {limit: null, lead: lead, after: " ", see: "See the recorded run"};
    }
  }

  /**
   * Offer the recorded run when Guild Street's relay took the visitor's run at its
   * /models read but refused a model call (its limit per address, a busy provider), in one
   * notice on the board: which limit and when to try again (relayNotice()), a link that
   * opens the recorded run in a new tab, so the board here stays as it is, and "use your own
   * AI". The notice is a polite live region (index.html), so it is read out when it appears.
   * The runtime's own notice in the chat ("No answer. Too many messages…") is a second one for the
   * same refusal: pointChatAtNotice() puts a pointer to this one in its place.
   *
   * :param href: This page's address.
   * :param detail: The runtime's trace event for the failed call, or {} when not known.
   * :param options: {onOwnAi, now}: what "use your own AI" does, and now in milliseconds.
   */
  static offerSwitch(href, detail = {}, options = {}) {
    const url = ModelAccess.recordedUrl(href);
    const node = RecordedRun.find("#relay-down");
    if (!node) {
      return;
    }
    const notice = RecordedRun.relayNotice(detail, options.now === undefined ? Date.now() : options.now);
    // Shown before its words are set, so a screen reader's live region reads them.
    node.hidden = false;
    const link = document.createElement("a");
    link.id = "relay-down-link";
    link.className = "relay-down-link";
    link.setAttribute("href", url);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener");
    link.textContent = notice.see;
    const lead = document.createElement("strong");
    lead.textContent = notice.lead;
    // Offered for every refusal: the visitor's own AI does not go through the relay.
    const own = document.createElement("button");
    own.type = "button";
    own.setAttribute("type", "button");
    own.className = "relay-own";
    own.textContent = "use your own AI";
    if (typeof options.onOwnAi === "function") {
      own.addEventListener("click", options.onOwnAi);
    }
    node.replaceChildren(lead, notice.after, link, " in a new tab, or ", own, ".");
    node.setAttribute("data-limit", notice.limit || "");
    node.hidden = false;
  }

  /**
   * The first words of the notice once Guild Street's relay has answered a call since a failure.
   */
  static ANSWERING_LEAD = "The AI is answering again.";

  /**
   * Change the board's notice once the relay answers again: that it does, how many calls failed
   * and when (the last one's end, on the visitor's clock), and what to do about a missing answer.
   * The notice stays, since the chat and the members' cards point to it for the answer that is
   * missing; the ways round the relay go, as it is no longer in the way.
   *
   * :param calls: The page's record (RelayCalls): failed and failedAt are read.
   * :param now: Now, in milliseconds.
   */
  static sayAnswering(calls, now = Date.now()) {
    const node = RecordedRun.find("#relay-down");
    if (!node) {
      return;
    }
    // The clock's own minute, as a clock on the wall showed it then; timeText() rounds up.
    const at = RecordedRun.timeText(Math.floor(calls.failedAt / 60000) * 60000, now);
    const failed = calls.failed === 1 ? `One call to it failed at ${at}` : `${calls.failed} calls to it failed, the last at ${at}`;
    // Shown before its words are set, so a screen reader's live region reads them.
    node.hidden = false;
    const lead = document.createElement("strong");
    lead.textContent = RecordedRun.ANSWERING_LEAD;
    node.replaceChildren(lead, ` ${failed}. If an answer is missing, ask again.`);
    node.setAttribute("data-limit", "");
  }

  /**
   * What the chat says in place of the runtime's own refusal line, which repeats the board's
   * notice in other words ("Too many messages from this address…").
   */
  static CHAT_POINTER = "No answer. See the notice at the top of your board.";

  /**
   * Replace the runtime's own notice of a turn that ended without an answer (runtime/ui.js
   * showStop(), for the relay's refusal) by a pointer to the board's notice, so a refusal shows
   * one notice with its time, not two. Any other bubble is left as it is.
   *
   * :param node: A node the chat added.
   * :return: True when it was replaced.
   */
  static pointAtNotice(node) {
    if (!node || typeof node.textContent !== "string" || !/\bns-msg\b/.test(String(node.className || "")) || !/\bns-stop\b/.test(String(node.className || ""))) {
      return false;
    }
    node.textContent = RecordedRun.CHAT_POINTER;
    if (typeof node.setAttribute === "function") {
      node.setAttribute("data-relay-pointer", "");
    }
    return true;
  }

  /**
   * After a refusal by Guild Street's relay, watch the chat for the line the runtime is about
   * to add for it, and put a pointer to the board's notice in its place (pointAtNotice()). The
   * watch ends with that line, or after a short while. The runtime's code is not touched.
   *
   * :param messages: The chat's message list (#ns-msgs), or null when the runtime did not load.
   * :param observer: The MutationObserver class; the page's own by default.
   * :param wait: How long to watch, in milliseconds.
   * :return: The observer, or null when nothing is watched.
   */
  static pointChatAtNotice(messages, observer = globalThis.MutationObserver, wait = 20000) {
    if (!messages || typeof observer !== "function") {
      return null;
    }
    if (RecordedRun.chatWatch) {
      RecordedRun.chatWatch.disconnect();
    }
    let timer = null;
    const watch = new observer((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (RecordedRun.pointAtNotice(node)) {
            watch.disconnect();
            clearTimeout(timer);
            return;
          }
        }
      }
    });
    watch.observe(messages, {childList: true});
    timer = setTimeout(() => watch.disconnect(), wait);
    if (typeof timer.unref === "function") {
      // Under Node (the tests) the watch never keeps the process alive.
      timer.unref();
    }
    RecordedRun.chatWatch = watch;
    return watch;
  }

  /**
   * Turn the chat off for the run: the input and Send cannot be used, and the column says
   * why. The runtime's elements may be missing when it did not load.
   */
  chatOff() {
    for (const selector of ["#ns-input", "#ns-send"]) {
      const node = RecordedRun.find(selector);
      if (node) {
        node.disabled = true;
        if (selector === "#ns-input") {
          // Short enough not to be cut off in the field.
          node.setAttribute("placeholder", "Chat is off");
        }
      }
    }
    const note = document.querySelector("#chat-off");
    document.querySelector("#chat-off-text").textContent = RecordedRun.CHAT_OFF;
    note.hidden = false;
    // The chat's column folds to that one line and gives the board its room (skin.css,
    // .assistant.is-recorded; js/board-grid.js) until the visitor chooses "Use your own AI"
    // (js/front-door.js ownAi()).
    const assistant = RecordedRun.find("#assistant");
    if (assistant) {
      App.setClass(assistant, "is-recorded", true);
      App.layOut();
    }
  }

  /**
   * Find an element the runtime makes, or null when it is not there.
   *
   * :param selector: An id selector.
   * :return: The element, or null.
   */
  static find(selector) {
    try {
      return document.querySelector(selector);
    } catch (error) {
      return null;
    }
  }

  /**
   * The recorded members' ticks: one {handle, kind} per package each was asked about.
   *
   * :return: The ticks, in the recording's order.
   */
  ticks() {
    const list = [];
    for (const member of this.recording.members) {
      for (const kind of member.packages) {
        list.push({handle: member.handle, kind: kind});
      }
    }
    return list;
  }

  /**
   * The next thing the recorded visitor did, from the board as it is now, so the board's own
   * buttons and this one stay in step.
   *
   * :return: {id, label}, where id is split, find, tick, ask, wait, teams, choose, settle-step,
   *   terms, settle or done.
   */
  nextStep() {
    const page = this.page;
    const step = page.currentStep();
    if (!page.agreementShown && !this.onRecordedRequest()) {
      const replayedHere = page.packages.length
        ? " The packages and answers on the board were replayed for the recorded request."
        : "";
      return {id: "other-request", label: `The replay stopped: the request on the board is not the recorded one, and the recording has the AI's words for the recorded request only.${replayedHere} Put back the recorded request to go on, or use your own AI to run yours live`};
    }
    if (!page.packages.length) {
      return {id: "split", label: "Replay the packages the AI made from this request"};
    }
    if (!page.candidates.length) {
      return {id: "find", label: "Find members for each package"};
    }
    const round = page.round;
    if (round !== null && round.status !== "done") {
      return {id: "wait", label: "Their recorded answers are being replayed and checked against their sites…"};
    }
    const ticked = this.ticks().every((tick) => page.isTicked(tick.handle, tick.kind)) && page.selected.length === this.recording.members.length;
    if (!ticked && (round === null || step === "members" || step === "scope")) {
      return {id: "tick", label: `Tick the members the recording asked: ${this.tickText()}`};
    }
    if (round === null || round.scope !== page.scopeText()) {
      return {id: "ask", label: "Replay their answers"};
    }
    if (!round.chosen) {
      if (step !== "teams") {
        return {id: "teams", label: "See teams"};
      }
      return {id: "choose", label: "Choose the team the client chose"};
    }
    if (step !== "settle" && step !== "agreement") {
      return {id: "settle-step", label: "Settle with this team"};
    }
    if (page.agreementShown) {
      // nothing is next: what the sheet is, the band's one sentence says (whatText())
      return {id: "done", label: ""};
    }
    const button = document.querySelector("#settle-button");
    // The recorded terms are filled in once, and only into an empty form: never over what
    // the visitor typed or changed.
    if (!this.termsFilled && !document.querySelector("#settle-cap").value) {
      return {id: "terms", label: "Fill in the private terms the client gave"};
    }
    const said = String(document.querySelector("#settle-message").textContent || "").trim();
    if (!button.disabled) {
      return this.settleTried && said
        ? {id: "settle", label: "Settle did not go through: the reason is under Settle terms. Try Tally House again, live"}
        : {id: "settle", label: "Settle terms with Tally House, live"};
    }
    // the sheet's own words, without its "above": on a wide window this band stands over the box (p52)
    const needs = String(document.querySelector("#settle-needs").textContent || "").trim().replace("Tick the box above to", "Tick the box to");
    return {id: "blocked", label: `Settle terms is off for now. ${needs || said || "The Settle step says why."}`.trim()};
  }

  /**
   * The recorded ticks in words, such as "Mina (Landing page design), Tomás (Landing page
   * build), Aiko (Japanese landing page copy, Privacy notice in Japanese)".
   *
   * :return: The text.
   */
  tickText() {
    return this.recording.members.map((member) => {
      const name = RecordedRun.memberName(member.handle).split(" ")[0];
      const labels = member.packages.map((kind) => {
        const item = this.page.packageOf(kind);
        return item ? item.label : kind;
      });
      return `${name} (${labels.join(", ")})`;
    }).join(", ");
  }

  /**
   * Do the next thing the recorded visitor did, with the board's own operations and
   * buttons, then show the banner again.
   *
   * :return: The step that was done: {id, label}.
   */
  next() {
    const step = this.nextStep();
    const page = this.page;
    page.foldHow();
    this.message = "";
    switch (step.id) {
      case "split": {
        const result = page.recordWorkPackages(this.recording.scope.packages);
        if (!result.ok) {
          this.message = `The board refused the recorded packages: ${result.reason}`;
        } else {
          this.log(`Replayed: the ${Figures.count(this.recording.scope.packages.length, "work package", "work packages")} the AI made from this request`, JSON.stringify(this.recording.scope.packages, null, 2));
          // D7: focus stays on Next step (keepFocus())
        }
        break;
      }
      case "find":
        page.onFindClick();
        break;
      case "tick":
        page.goToStep("members");
        for (const tick of this.ticks()) {
          const result = page.selectMember(tick.handle, true, tick.kind);
          if (!result.ok) {
            this.message = result.reason;
          }
        }
        // D7: focus stays on Next step (keepFocus()); Ask is what the next press does
        break;
      case "ask":
        // on the step already, the page stays where it is: the bills go from there to their answers
        if (page.currentStep() !== "members") {
          page.goToStep("members");
        }
        page.onAskClick();
        if (page.finished && typeof page.finished.then === "function") {
          page.finished.then(() => this.render(), () => this.render());
        }
        break;
      case "teams":
        page.onStepClick("teams");
        break;
      case "choose": {
        const id = this.chosenOption();
        if (id === null) {
          this.message = "The board has no team option made of the team the recording chose.";
        } else {
          page.onChooseClick(id);
        }
        break;
      }
      case "settle-step":
        page.onStepClick("settle");
        break;
      case "terms":
        this.fillTerms();
        // What goes to Tally House, its approval line and the button are in view before the
        // last step sends it.
        this.showSend();
        break;
      case "settle":
        this.settleTried = true;
        this.showSend();
        RecordedRun.press("#settle-button");
        break;
      case "other-request": {
        // Put the recorded request back on the board, as it was recorded; the replay goes
        // on from where the board is.
        const result = page.recordRequest({request: this.recording.request});
        if (!result.ok) {
          this.message = `The board refused the recorded request: ${result.reason}`;
        }
        break;
      }
      default:
        break;
    }
    this.render();
    this.keepFocus(step);
    return step;
  }

  /**
   * Bring what goes to Tally House into the window before the recorded run settles: the
   * sentence under "What goes to Tally House", the approval line and the Settle button, so the
   * visitor sees what Settle terms sends before the last Next step sends it. The page scrolls
   * the least it must, at once (so reduced motion is the same), moves no focus, and leaves
   * room for the bar a phone fixes at the foot for "Next step".
   *
   * :return: True when the page scrolled.
   */
  showSend() {
    const head = RecordedRun.find("#arbiter-heading");
    const button = RecordedRun.find("#settle-button");
    if (typeof window === "undefined" || typeof window.scrollTo !== "function" || !head || !button
      || typeof head.getBoundingClientRect !== "function" || typeof button.getBoundingClientRect !== "function") {
      return false;
    }
    const actions = RecordedRun.find("#replay .replay-actions");
    const bar = actions && typeof window.getComputedStyle === "function" && window.getComputedStyle(actions).position === "fixed" ? actions.getBoundingClientRect().height : 0;
    const gap = App.TABS_GAP;
    const down = button.getBoundingClientRect().bottom - (window.innerHeight - bar - gap);
    // On desktop the banner sticks to the window's top: the heading goes below it.
    const up = head.getBoundingClientRect().top - App.stickyInset() - gap;
    // Between "the button is in view" and "the heading is in view"; when both cannot be, the
    // button, which is what the last step presses.
    const move = down <= up ? Math.min(Math.max(0, down), up) : down;
    if (Math.round(move) === 0) {
      return false;
    }
    App.trip = null;
    window.scrollTo({top: Math.max(0, Math.round(window.scrollY + move)), left: 0, behavior: "instant"});
    App.tuckTabs();
    return true;
  }

  /**
   * Keep the visitor on "Next step" after a step, so the next press is one key away, while
   * the page shows what the step did. After Settle the settle step moves focus to Tally
   * House's answer, and it stays there.
   *
   * :param step: The step just done.
   */
  keepFocus(step) {
    if (step.id === "settle" || step.id === "done") {
      // R6 (pre-deploy QA recheck 12/17): the run is over and focus has gone to the agreement; the
      // last step's sentence ("Filled in the private terms...") no longer describes the page
      const said = RecordedRun.find("#replay-said");
      if (said) {
        said.textContent = "";
      }
      return;
    }
    // Step 4b, second pass (design/quest-board/p2b2): what the step showed goes to the top of
    // the window, under the band where it sticks (on a phone, under the window's top: "Next
    // step" is in the bar at the foot), so the eye lands on what changed (at the
    // video's size the answers and the team's price were left under the fold). The steps
    // that open Settle and fill its terms have placed the page themselves (board.js
    // showSettle(), showSend()): what Settle terms sends is in view.
    // D7 (pre-deploy QA 12/17): focus no longer moves to the step's heading (or, on Settle, to
    // its heading and to Settle terms): from there "Next step" was 8 presses of Shift+Tab back,
    // 17 after the private terms. It comes back to "Next step", which is always in view (the
    // band sticks to the window's top; on a phone it is the bar at the foot), so the next press
    // is Enter again; a screen reader hears what the step showed from #replay-said (said()), a
    // polite live region, and the board's own line (#board-status), and reaches the new step by
    // its heading.
    if (step.id !== "settle-step" && step.id !== "terms" && step.id !== "choose" && !this.revealResult(step)
      && typeof this.page.revealSteps === "function") {
      this.page.revealSteps();
    }
    const button = RecordedRun.find("#replay-next");
    if (button && !button.hidden && typeof button.focus === "function") {
      button.focus({preventScroll: true});
    }
    this.said(step);
  }

  /**
   * D7: what the step put on the page, in words, for a screen reader (#replay-said, a polite
   * live region): "Shown: 1. Scope, 4 packages." The words are the page's own: the step's
   * heading and the step list's summary of it.
   *
   * :param step: The step just done.
   * :return: The words said, or "".
   */
  said(step) {
    const node = RecordedRun.find("#replay-said");
    if (!node) {
      return "";
    }
    const heading = RecordedRun.find(RecordedRun.SAID[step.id] || "");
    const name = heading ? String(heading.textContent || "").trim() : "";
    const current = typeof this.page.currentStep === "function" ? this.page.currentStep() : "";
    const summary = name && /^\d\./.test(name) && typeof this.page.stepSummary === "function" ? this.page.stepSummary(current) : "";
    let words = "";
    if (step.id === "terms") {
      words = "Filled in the private terms the client gave in the recording.";
    } else if (name) {
      words = `Shown: ${name}${summary ? `, ${summary}` : ""}.`;
    }
    node.textContent = words;
    return words;
  }

  /**
   * D7: the heading of what each step showed, whose words said() reads out.
   */
  static SAID = {
    "split": "#scope-heading",
    "find": "#members-heading",
    "tick": "#ask-heading",
    "ask": "#answers-heading",
    "teams": "#teams-heading",
    "choose": "#settle-heading",
    "settle-step": "#settle-heading",
    "other-request": "#scope-heading",
  };

  /**
   * What each step shows, by the step's id: the heading the page goes to after it.
   */
  static RESULTS = {
    "split": "#scope-heading",
    "find": "#members-heading",
    "tick": "#members-heading",
    "ask": "#answers-heading",
    "teams": "#teams-heading",
    "other-request": "#scope-heading",
  };

  /**
   * Put what the step showed at the top of the window: on a phone, where "Next step" is in the
   * bar fixed at the window's foot, at the window's top; on a wider window,
   * just under the band that sticks there (design/quest-board/p2b2; at the
   * video's size the answers and the team's price were left under the fold). Smoothly, or at
   * once with reduced motion. Nothing happens when neither a bar nor a sticking band is there.
   * The page stays where it is when all the packages are in the window already: the first Next
   * step brings them up on the board the reader is looking at, as App.revealPeople() does for
   * the people.
   *
   * :param step: The step just done.
   * :return: True when the page is placed, false otherwise.
   */
  revealResult(step) {
    const selector = RecordedRun.RESULTS[step.id];
    const actions = RecordedRun.find("#replay .replay-actions");
    if (!selector || !actions || typeof window === "undefined" || typeof window.getComputedStyle !== "function"
      || typeof window.scrollTo !== "function") {
      return false;
    }
    // A phone: the bar is fixed at the foot, the heading goes to the window's top. A wider
    // window: the band sticks to the top, the heading goes just under it. Under the street's
    // houses, where they hold to the top (App.stickyInset() counts both).
    const atFoot = window.getComputedStyle(actions).position === "fixed";
    if (!atFoot && !(App.stickyInset() > 0)) {
      return false;
    }
    const node = RecordedRun.find(selector);
    if (!node || typeof node.getBoundingClientRect !== "function" || (typeof node.getClientRects === "function" && !node.getClientRects().length)) {
      return false;
    }
    const packages = step.id === "split" ? RecordedRun.find("#package-list") : null;
    if (packages && typeof packages.getBoundingClientRect === "function" && node.getBoundingClientRect().top >= App.stickyInset()
      && packages.getBoundingClientRect().bottom <= (atFoot ? actions.getBoundingClientRect().top : window.innerHeight)) {
      return true;
    }
    // Asking put the page at the answers already, at once (App.revealAnswers()); it is held there
    // while they come in, since what is above them can still change height.
    const ask = step.id === "ask";
    App.travel(() => App.placeUnderBand(node), () => ask && Boolean(this.page) && this.page.answersComing(), ask ? 0 : null);
    return true;
  }

  /**
   * Keep the page's room for the phone's bar at the bar's own height: skin.css reads
   * --replay-bar-h for the space under the page's last line and for scroll-padding-bottom,
   * so nothing ends under the bar (it once covered "Agreed $3,726").
   */
  static measureBar() {
    const actions = RecordedRun.find("#replay .replay-actions");
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (!actions || !root || !root.style || typeof root.style.setProperty !== "function" || typeof window === "undefined"
      || typeof window.getComputedStyle !== "function" || typeof actions.getBoundingClientRect !== "function") {
      return;
    }
    if (window.getComputedStyle(actions).position === "fixed") {
      // R4 (pre-deploy QA recheck 12/17): a bar not laid out yet (the street's view is on, the board's
      // is not) is 0 high; that was kept as the room under the page until the first Next step, and
      // the bar covered the footer's notice. No measure, no property: skin.css's own 150px holds.
      const height = Math.ceil(actions.getBoundingClientRect().height);
      if (height > 0) {
        root.style.setProperty("--replay-bar-h", `${height}px`);
      } else if (typeof root.style.removeProperty === "function") {
        root.style.removeProperty("--replay-bar-h");
      }
    }
  }

  /**
   * R4: the bar's room is measured again whenever the bar's own size changes: when the board's view
   * comes up after the run began, when its words wrap differently, when the window turns. A window
   * resize alone missed the first of these.
   */
  static watchBar() {
    const actions = RecordedRun.find("#replay .replay-actions");
    if (!actions || typeof ResizeObserver !== "function") {
      return;
    }
    new ResizeObserver(() => RecordedRun.measureBar()).observe(actions);
  }

  /**
   * The team option made of the recorded team, by id, or null.
   *
   * :return: The option's id.
   */
  chosenOption() {
    const round = this.page.round;
    if (!round || round.status !== "done" || !round.teams) {
      return null;
    }
    const wanted = (this.recording.chosenTeam ? this.recording.chosenTeam.members : this.recording.members)
      .flatMap((member) => member.packages.filter((kind) => !this.recording.clientTerms || !(this.recording.clientTerms.settleWithout || []).includes(kind)).map((kind) => `${kind}:${member.handle}`)).sort();
    const options = round.teamsState().options;
    const found = options.find((option) => JSON.stringify(option.work.map((entry) => `${entry.kind}:${entry.handle}`).sort()) === JSON.stringify(wanted));
    return found ? found.id : null;
  }

  /**
   * Fill the settle step's fields with the private terms the client gave in the recording,
   * as a visitor types them: each field's own events, so the settle step reads them itself.
   */
  fillTerms() {
    const terms = this.recording.clientTerms;
    if (!terms) {
      this.message = "The recording has no client terms: type your own.";
      return;
    }
    RecordedRun.fill("#settle-cap", String(terms.budgetCap), ["input", "change"]);
    RecordedRun.fill("#settle-extra-days", String(terms.extraDays), ["change"]);
    RecordedRun.fill("#settle-upfront", String(terms.upfrontUpToPct), ["change"]);
    RecordedRun.tick("#settle-revisions", Boolean(terms.oneRevisionRound));
    RecordedRun.tick("#settle-portfolio", Boolean(terms.showInPortfolio));
    const without = document.querySelector("#settle-uncovered");
    if (without && !without.hidden) {
      RecordedRun.tick("#settle-without", true);
    }
    this.termsFilled = true;
    this.renderTermsNote();
    // D7: focus stays on Next step (keepFocus()), whose next press is Settle terms
  }

  /**
   * The note under the private terms once "Next step" filled them in: they are the
   * recorded visitor's inputs, not model output, and the visitor can change them. Once
   * changed, it says the fields hold the visitor's own.
   */
  renderTermsNote() {
    const note = RecordedRun.find("#settle-recorded-terms");
    const terms = this.recording.clientTerms;
    if (!note) {
      return;
    }
    if (!this.termsFilled || !terms) {
      note.hidden = true;
      note.textContent = "";
      return;
    }
    const cap = Figures.money(Math.round(terms.budgetCap * 100), terms.currency || "USD");
    const what = `a ${cap} cap and up to ${terms.upfrontUpToPct}% upfront`;
    note.hidden = false;
    // what they are stands in the fields
    note.textContent = this.termsAsRecorded()
      ? "The recorded client's own terms. You can change them."
      : `You changed the terms filled in from the recording (${what}): these are yours now.`;
  }

  /**
   * Say whether the private terms on the page are still the recorded visitor's.
   *
   * :return: True when every field holds what "Next step" filled in.
   */
  termsAsRecorded() {
    const terms = this.recording.clientTerms;
    const value = (selector) => String(document.querySelector(selector).value || "");
    const digits = (text) => text.replace(/[^0-9.]/g, "");
    return digits(value("#settle-cap")) === String(terms.budgetCap)
      && value("#settle-extra-days") === String(terms.extraDays)
      && value("#settle-upfront") === String(terms.upfrontUpToPct)
      && Boolean(document.querySelector("#settle-revisions").checked) === Boolean(terms.oneRevisionRound)
      && Boolean(document.querySelector("#settle-portfolio").checked) === Boolean(terms.showInPortfolio);
  }

  /**
   * Put a value in a field and send the events typing would.
   *
   * :param selector: The field.
   * :param value: The value.
   * :param events: The events, in order.
   */
  static fill(selector, value, events) {
    const field = document.querySelector(selector);
    field.value = value;
    for (const name of events) {
      RecordedRun.fire(field, name);
    }
  }

  /**
   * Tick or untick a box and send its change event when it changes.
   *
   * :param selector: The box.
   * :param on: True to tick it.
   */
  static tick(selector, on) {
    const box = document.querySelector(selector);
    if (Boolean(box.checked) !== on) {
      box.checked = on;
      RecordedRun.fire(box, "change");
    }
  }

  /**
   * Press a button as a visitor does.
   *
   * :param selector: The button.
   */
  static press(selector) {
    const button = document.querySelector(selector);
    if (button.disabled) {
      return;
    }
    if (typeof button.click === "function") {
      button.click();
    } else {
      RecordedRun.fire(button, "click");
    }
  }

  /**
   * Send one event to an element: a real one in a browser, the stand-in's in tests.
   *
   * :param node: The element.
   * :param name: The event's name.
   */
  static fire(node, name) {
    if (typeof node.dispatchEvent === "function" && typeof Event === "function") {
      node.dispatchEvent(new Event(name, {bubbles: true}));
    } else if (typeof node.dispatch === "function") {
      node.dispatch(name, {target: node});
    }
  }

  /**
   * Show the banner as the board is now: the date and model, what is replayed and what is
   * live, the next step, and any refusal.
   */
  render() {
    const banner = document.querySelector("#replay");
    banner.hidden = !this.started;
    if (!this.started) {
      return;
    }
    const step = this.nextStep();
    const done = step.id === "done";
    const status = RecordedRun.whatText(this.recording, done ? this.page.agreementOutcome : null);
    document.querySelector("#replay-what").textContent = status;
    const short = RecordedRun.find("#replay-short");
    if (short) {
      short.textContent = RecordedRun.shortText(this.recording);
    }
    // R5 (pre-deploy QA recheck 12/17): the same sentence once more at the agreement, for a phone,
    // where the run's end puts the bar back in the band at the top, out of the window (skin.css
    // shows this one only there)
    const atAgreement = RecordedRun.find("#result-recorded");
    if (atAgreement) {
      atAgreement.textContent = status;
    }
    const how = RecordedRun.find("#replay-how-text");
    if (how) {
      how.textContent = RecordedRun.howText(this.recording);
    }
    // The band has one shape at every step, so "Next step" stays in one place: the title,
    // the one line and the buttons, then "How it was recorded" and the next step's words
    // (skin.css, .replay.is-folded; on desktop widths it sticks to the window's top, on a
    // phone its buttons are a bar at the foot). It used to fold only once the board had
    // packages, which moved "Next step" after the first step.
    App.setClass(banner, "is-folded", true);
    const empty = RecordedRun.find("#packages-empty");
    if (empty) {
      empty.textContent = step.id === "other-request" ? RecordedRun.NO_PACKAGES_STOPPED : RecordedRun.NO_PACKAGES;
    }
    const button = document.querySelector("#replay-next");
    button.hidden = done;
    button.textContent = step.id === "other-request" ? RecordedRun.PUT_BACK : RecordedRun.NEXT;
    // While answers are replayed and checked, or while Settle is off, the button stays
    // focusable and does nothing.
    button.setAttribute("aria-disabled", step.id === "wait" || step.id === "blocked" ? "true" : "false");
    const what = document.querySelector("#replay-next-what");
    const words = this.message || (done || /[.!?…]$/.test(step.label) ? step.label : `${step.label}.`);
    what.textContent = words;
    // On the folded banner the words take one line or two beside the button, which is as tall
    // (board-world.css), so its height stays the same from step to step. Only a long refusal
    // makes it taller.
    what.setAttribute("title", words);
    App.setClass(what, "is-long", words.length > RecordedRun.LONG_WORDS);
    // Once Tally House has answered, the run is over: on a phone the bar leaves the window's
    // foot and covers nothing (skin.css, #replay.is-done).
    App.setClass(banner, "is-done", done);
    RecordedRun.measureBar();
    this.renderTermsNote();
  }
}
