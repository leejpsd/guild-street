// The contract between the desk and the arbiter (planning/protocol-v2-proposal.md, section
// 3.6): on the same member data and the same clock, every package's start and finish on a
// team option the desk shows equals the arbiter's signed receipt for that team, and what
// each package waits for, and why, is the same.
//
// Both sides run their real code. The desk runs a whole round (js/member-round.js): each
// member's answer is read, their get_profile and quote_work are read (here answered by the
// member sites' own rules module on the same data, as their bridges would), and the team
// options are worked out (js/team-options.js). The settle step's own request builder
// (js/settle-terms.js) turns each option into the arbiter's request, and the arbiter's
// settle() answers it from the same data, published on fake member sites.
//
// Cases: scenes A and B of the proposal (section 5), the same with the board's "follows"
// added to JP's own start rule, one member with two packages (and two such members), and
// 200 random boards. Last, the desk's label filter against the arbiter's label rule
// (qa/T25-T26-report.md, defect 1).
// Node tests may import across folders; the pages do not.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { isLabel, settle } from "../../../services/arbiter/src/settle.js";
import { MemberRules } from "../../../services/arbiter/src/rules.js";
import { FakeWeb as ArbiterWeb, makeDeps, makeKeys, sample, SCENE_NOW, SCENE_SITES, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";
import { App } from "../js/board.js";
import { Figures } from "../js/figures.js";
import { MemberRound } from "../js/member-round.js";
import { Packages } from "../js/packages.js";
import { SettleTerms } from "../js/settle-terms.js";
import { verifyReceipt } from "../js/verify-receipt.js";

/**
 * An attempt counter that never refuses, so the contract checks many teams.
 */
const UNLIMITED = {take: async () => ({allowed: true, remaining: 1, retryAt: 0})};

/**
 * A small seeded random number generator (mulberry32), so a failure repeats.
 *
 * :param seed: The seed.
 * :return: A function giving numbers in [0, 1).
 */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs the desk's side and the arbiter's side on the same data.
 */
class Contract {
  /**
   * Run one round on the desk, as the page runs it after the visitor's approval: each
   * member's agent answers (scripted: it takes what it is given and declines the rest),
   * and each member's site answers get_profile and quote_work with the member sites'
   * own rules on the same data and clock the arbiter uses.
   *
   * :param board: {packages, deadline, nowMs, members}: the board's packages in board
   *   order; the deadline; the clock; and each member {data, site, asked, takes}.
   * :return: The finished round.
   */
  static async deskRound(board) {
    const byHandle = new Map(board.members.map((member) => [member.data.handle, member]));
    const round = new MemberRound({
      id: 1,
      scope: "",
      packages: board.packages,
      deadline: board.deadline,
      today: MemberRules.today("UTC", board.nowMs),
      members: board.members.map((member) => ({
        handle: member.data.handle,
        name: member.data.name,
        sample: member.data.sample,
        siteAddress: new URL(member.site).host,
        siteUrl: member.site,
        networkUrl: `${member.site}${member.data.handle}_agent`,
        packages: [...member.asked],
        requestText: "A sentence the visitor approved.",
      })),
    });
    const calls = {
      ask: (list) => list.map((call) => {
        const member = byHandle.get(call.handle);
        const declines = member.asked.filter((kind) => !member.takes.includes(kind));
        return Promise.resolve({ok: true, text: `TAKES: ${member.takes.join(", ") || "none"}\nDECLINES: ${declines.join(", ") || "none"}\nCONDITIONS: none`});
      }),
      read: async (member, name, args) => {
        const data = byHandle.get(member.handle).data;
        if (name === "get_profile") {
          return {ok: true, result: JSON.parse(JSON.stringify(MemberRules.profile(data, member.siteUrl, board.nowMs)))};
        }
        return {ok: true, result: JSON.parse(JSON.stringify(MemberRules.quote(data, args, board.nowMs)))};
      },
    };
    await round.run(calls, () => {});
    for (const member of round.members) {
      assert.equal(member.status, "stands", `${member.handle}: ${member.problem} ${JSON.stringify(member.mismatches)}`);
    }
    return round;
  }

  /**
   * Settle one of the round's options with the arbiter, from the request the settle step
   * builds, and check the signature with the desk's copy of the arbiter's check.
   *
   * :param round: The round.
   * :param option: The option, from round.optionState().
   * :param mandate: The client's private mandate, as the settle step reads it.
   * :param deps: The arbiter's dependencies.
   * :return: {body, receipt}.
   */
  static async settleOption(round, option, mandate, deps) {
    const built = SettleTerms.buildRequest({packages: round.packages, deadline: round.deadline, option: option, mandate: mandate, nonce: SettleTerms.nonce()});
    assert.equal(built.ok, true, built.reason);
    // The page sends the text it shows; the arbiter parses that text.
    const sent = JSON.parse(SettleTerms.requestText(built.body));
    const result = await settle(sent, deps, {caller: "contract"});
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal((await verifyReceipt(result.body, deps.keys.keySet)).ok, true);
    assert.equal(SettleTerms.matchesRequest(result.body.receipt, built.body), true);
    // The receipt of the same request, sent another time or with no nonce, does not answer it.
    for (const nonce of [SettleTerms.nonce(), undefined]) {
      const other = await settle(JSON.parse(JSON.stringify({...sent, nonce: nonce})), deps, {caller: "contract"});
      assert.equal(SettleTerms.settlesSame(other.body.receipt, built.body), true);
      assert.equal(SettleTerms.matchesRequest(other.body.receipt, built.body), false);
      assert.equal(SettleTerms.matchesRequest(other.body.receipt, {...built.body, nonce: undefined}), false);
    }
    return {body: built.body, receipt: result.body.receipt};
  }

  /**
   * Check a deal's receipt against the option: each package's member, start, finish and
   * what it waits for and why; and each package's price when no term changed.
   *
   * :param option: The option.
   * :param receipt: A deal's receipt.
   * :return: The number of packages compared.
   */
  static assertSameDates(option, receipt) {
    assert.equal(receipt.outcome, "deal");
    const signed = new Map();
    for (const member of receipt.members) {
      for (const item of member.packages) {
        signed.set(item.packageId, {handle: member.handle, item: item});
      }
    }
    assert.deepEqual([...signed.keys()].sort(), option.work.map((entry) => entry.kind).sort());
    for (const entry of option.work) {
      const found = signed.get(entry.kind);
      const where = `${entry.kind} (${entry.handle})`;
      assert.equal(found.handle, entry.handle, where);
      assert.equal(found.item.start.date, entry.start.date, `${where}: start`);
      assert.equal(found.item.earliestFinish.date, entry.finish.date, `${where}: finish`);
      const waits = (list) => list.map((wait) => [wait.kind || wait.packageId, [...wait.because].sort()]).sort();
      assert.deepEqual(waits(found.item.waitsFor), waits(entry.waitsFor), `${where}: waits for`);
      if (!receipt.terms.changed.length) {
        assert.equal(found.item.publicQuote.cents, entry.priceCents, `${where}: price`);
      }
    }
    assert.deepEqual(SettleTerms.dateDifferences(receipt, option), []);
    assert.equal(SettleTerms.differenceLine(SettleTerms.dateDifferences(receipt, option)), "");
    return option.work.length;
  }

  /**
   * The demo board's packages (tests/demo_fixtures.mjs): the privacy notice is its own
   * package and nobody on the scene's team takes it.
   *
   * :param follows: What the front end follows on the board: a kind or null.
   * :return: The packages.
   */
  static scenePackages(follows) {
    return [
      {kind: "design", size: "standard", label: "Landing page design", follows: null},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: follows},
      {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
      {kind: "translation", size: "small", label: "Privacy notice in Japanese", follows: null},
    ];
  }

  /**
   * The scene's members, from members/data/ (the data the arbiter's own scene tests
   * publish): Mina designs, JP builds, Aiko writes the copy and declines the notice. The
   * tight-budget scenes put Tomás on the front end, since JP has no sealed terms.
   *
   * :param frontEnd: Who builds the front end: "jp" (the default) or "tomas".
   * :return: The members.
   */
  static async sceneMembers(frontEnd = "jp") {
    return [
      {data: (await sample("mina")).data, site: SCENE_SITES.mina, asked: ["design"], takes: ["design"]},
      {data: (await sample(frontEnd)).data, site: SCENE_SITES[frontEnd], asked: ["frontend"], takes: ["frontend"]},
      {data: (await sample("aiko")).data, site: SCENE_SITES.aiko, asked: ["copy", "translation"], takes: ["copy"]},
    ];
  }
}

/**
 * Draws random boards and members.
 */
class Draw {
  constructor(seed) {
    this.next = random(seed);
  }

  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }

  chance(probability) {
    return this.next() < probability;
  }

  /**
   * A few distinct items of a list, in a random order.
   */
  some(list, count) {
    const pool = [...list];
    const chosen = [];
    while (chosen.length < count && pool.length) {
      chosen.push(pool.splice(Math.floor(this.next() * pool.length), 1)[0]);
    }
    return chosen;
  }

  /**
   * A member's public data offering some kinds, some with a start rule (which may name a
   * kind not in the job, or make packages wait for each other).
   */
  member(handle, kinds) {
    const packages = kinds.map((id) => {
      const small = this.int(2, 24);
      const standard = small + this.int(0, 24);
      const large = standard + this.int(0, 30);
      const item = {id: id, label: `Work on ${id}`, hours: {small: small, standard: standard, large: large}};
      if (this.chance(0.3)) {
        item.startsAfter = this.some(Packages.ids().filter((other) => other !== id), this.int(1, 2));
      }
      return item;
    });
    const smallest = Math.min(...packages.map((item) => item.hours.small));
    return {
      handle: handle,
      name: `Test ${handle}`,
      headline: "Random test member",
      location: "Nowhere",
      timezone: this.pick(["UTC", "Asia/Seoul", "Europe/Lisbon", "America/Los_Angeles", "Pacific/Kiritimati"]),
      languages: ["English"],
      roles: ["Maker"],
      skills: ["Making"],
      sample: true,
      rate: {amount: this.int(20, 150), currency: "USD", per: "hour"},
      rushSurchargePct: this.pick([0, 10, 20, 30]),
      rushWithinDays: this.int(0, 14),
      weeklyHours: this.int(8, 40),
      workDays: this.pick([["Mon", "Tue", "Wed", "Thu", "Fri"], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], ["Tue", "Thu"], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]]),
      availableFrom: MemberRules.addDays("2027-01-04", this.int(-5, 15)),
      minHours: this.int(1, smallest),
      packages: packages,
      workingRules: [],
      portfolio: [],
    };
  }

  /**
   * A board of one to four packages, with "follows" between some (never in a loop), and
   * two to four members who offer some of its kinds.
   */
  board(index, nowMs) {
    const kinds = this.some(Packages.ids(), this.int(1, 4));
    const packages = kinds.map((kind) => ({
      kind: kind,
      size: this.pick(Packages.sizeIds()),
      label: `Package for ${kind}`,
      follows: null,
    }));
    for (const item of packages) {
      if (this.chance(0.3)) {
        const other = this.pick(packages);
        item.follows = other === item ? null : other.kind;
      }
    }
    if (Packages.checkOrder(packages) !== null) {
      for (const item of packages) {
        item.follows = null;
      }
    }
    const members = [];
    const count = this.int(2, 4);
    for (let number = 0; number < count; number += 1) {
      const handle = `m${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26) % 26)}${String.fromCharCode(97 + number)}`;
      const offered = this.some(kinds, this.int(1, kinds.length));
      const data = this.member(handle, offered);
      const asked = kinds.filter((kind) => offered.includes(kind));
      const takes = asked.filter((kind) => {
        const item = packages.find((entry) => entry.kind === kind);
        return MemberRules.quote(data, {packageId: kind, size: item.size}, nowMs).ok && !this.chance(0.15);
      });
      members.push({data: data, site: `http://${handle}.test/`, asked: asked, takes: takes});
    }
    const today = MemberRules.today("UTC", nowMs);
    return {packages: packages, deadline: MemberRules.addDays(today, this.int(10, 90)), nowMs: nowMs, members: members};
  }
}

test("scene A: the signed dates are the board's, with JP's build after Mina's design", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: UNLIMITED});
  const round = await Contract.deskRound({packages: Contract.scenePackages(null), deadline: "2027-01-14", nowMs: SCENE_NOW, members: await Contract.sceneMembers()});
  assert.equal(round.teams.options.length, 1);
  const option = round.optionState(round.teams.options[0]);
  const mandate = {cap: 4500, extraDays: 7, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false};
  const {body, receipt} = await Contract.settleOption(round, option, mandate, deps);
  assert.deepEqual(body.notCovered, ["translation"]);
  assert.deepEqual(body.team, [
    {site: SCENE_SITES.mina, packages: ["design"]},
    {site: SCENE_SITES.jp, packages: ["frontend"]},
    {site: SCENE_SITES.aiko, packages: ["copy"]},
  ]);
  assert.equal(Contract.assertSameDates(option, receipt), 3);
  assert.deepEqual(receipt.terms.changed, ["deadline"]);
  assert.equal(receipt.terms.deadline.date, "2027-01-21");
  assert.deepEqual(option.work.map((entry) => [entry.kind, entry.start.date, entry.finish.date]), [
    ["design", "2027-01-04", "2027-01-08"],
    ["frontend", "2027-01-11", "2027-01-15"],
    ["copy", "2027-01-04", "2027-01-06"],
  ]);
  // JP's own rule alone: the board and the signed sheet say it in the same words.
  assert.equal(SettleTerms.sheet(receipt).work[1].waits, "after Landing page design (Eddy Lee's own rule)");
  assert.equal(App.waitsText(option.work[1]), ", after Landing page design (Eddy Lee's own rule)");
});

test("scene A with the board's follows as well: both sides give the same two reasons", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: UNLIMITED});
  const round = await Contract.deskRound({packages: Contract.scenePackages("design"), deadline: "2027-01-14", nowMs: SCENE_NOW, members: await Contract.sceneMembers()});
  const option = round.optionState(round.teams.options[0]);
  const {receipt} = await Contract.settleOption(round, option, {cap: 4500, extraDays: 7, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false}, deps);
  Contract.assertSameDates(option, receipt);
  assert.deepEqual(option.work[1].waitsFor, [{kind: "design", label: "Landing page design", because: ["request", "member-rule"]}]);
  assert.deepEqual(receipt.members[1].packages[0].waitsFor, [{packageId: "design", because: ["request", "member-rule"]}]);
  // The member's own rule reads first, as the reason; the board's follows comes second.
  assert.equal(SettleTerms.sheet(receipt).work[1].waits, "after Landing page design (Eddy Lee's own rule; your board agrees)");
  assert.equal(App.waitsText(option.work[1]), ", after Landing page design (Eddy Lee's own rule; your board agrees)");
});

test("why a package waits reads the same on the board and the signed sheet, from one function, in each case (QA T41-T43, defect 3)", () => {
  const cases = [
    // The board only, the member's rule only, both: the three cases the video can show.
    [["request"], "your board"],
    [["member-rule"], "JP's own rule"],
    [["request", "member-rule"], "JP's own rule; your board agrees"],
    [["member-rule", "request"], "JP's own rule; your board agrees"],
    // The same member's previous package, alone and with the others.
    [["same-member"], "same member"],
    [["request", "same-member"], "your board; same member"],
    [["same-member", "request", "member-rule"], "JP's own rule; your board agrees; same member"],
  ];
  const receipt = {request: {scope: [{packageId: "design", label: "Landing page design"}, {packageId: "frontend", label: "Landing page build"}]}};
  for (const [because, words] of cases) {
    assert.equal(Packages.waitWhy("JP", because), words, because.join(","));
    assert.equal(App.waitsText({member: "JP", waitsFor: [{kind: "design", label: "Landing page design", because: because}]}), `, after Landing page design (${words})`);
    assert.equal(SettleTerms.waitsText(receipt, {name: "JP"}, {waitsFor: [{packageId: "design", because: because}]}), `after Landing page design (${words})`);
  }
  assert.equal(App.waitsText({member: "JP", waitsFor: []}), "");
  assert.equal(SettleTerms.waitsText(receipt, {name: "JP"}, {waitsFor: []}), "");
});

test("scene B: the cap is shared and 50% upfront makes the deal; the dates are still the board's", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: UNLIMITED});
  // Tomás on the front end (JP has no sealed terms, so a team with him allows no discount).
  const round = await Contract.deskRound({packages: Contract.scenePackages(null), deadline: "2027-01-25", nowMs: SCENE_NOW, members: await Contract.sceneMembers("tomas")});
  const option = round.optionState(round.teams.options[0]);
  assert.equal(option.meetsDeadline, true);
  const {receipt} = await Contract.settleOption(round, option, {cap: 3700, extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false}, deps);
  assert.equal(receipt.basis, "budget-shared");
  assert.deepEqual(receipt.terms.changed, ["upfront"]);
  assert.equal(receipt.total.display, "$3,700");
  assert.equal(Contract.assertSameDates(option, receipt), 3);
});

test("one member with two packages: the same member's chain and the board's follows agree", async () => {
  const keys = await makeKeys();
  const web = new ArbiterWeb();
  const sites = {tomas: "http://[::1]:8083/", aiko: SCENE_SITES.aiko, mina: SCENE_SITES.mina};
  const people = {};
  for (const handle of ["tomas", "aiko", "mina"]) {
    const person = await sample(handle);
    await web.publish(sites[handle], person.data, person.terms, keys);
    people[handle] = person.data;
  }
  const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: UNLIMITED});
  const packages = [
    {kind: "design", size: "standard", label: "Landing page design", follows: null},
    {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
    {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
    {kind: "translation", size: "standard", label: "Japanese shop pages", follows: null},
  ];
  const members = [
    {data: people.tomas, site: sites.tomas, asked: ["design", "frontend"], takes: ["design", "frontend"]},
    {data: people.aiko, site: sites.aiko, asked: ["copy", "translation"], takes: ["copy", "translation"]},
    {data: people.mina, site: sites.mina, asked: ["design"], takes: ["design"]},
  ];
  const round = await Contract.deskRound({packages: packages, deadline: "2027-02-26", nowMs: SCENE_NOW, members: members});
  assert.equal(round.teams.combinations.length, 2);
  let compared = 0;
  let chained = 0;
  for (const combination of round.teams.combinations) {
    const option = round.optionState(combination);
    const {receipt} = await Contract.settleOption(round, option, {cap: 100000, extraDays: 0, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false}, deps);
    compared += Contract.assertSameDates(option, receipt);
    chained += option.work.filter((entry) => entry.waitsFor.some((wait) => wait.because.includes("same-member"))).length;
  }
  assert.equal(compared, 8);
  // Aiko's translation waits for her copy in both teams; Tomás's build waits for his own
  // design in one, for the board's reason and his own.
  assert.equal(chained, 3);
});

test("200 random boards: every option's signed dates are the board's", async () => {
  const keys = await makeKeys();
  const draw = new Draw(20261202);
  const nowMs = Date.parse("2027-01-04T03:00:00Z");
  let boards = 0;
  let options = 0;
  let packages = 0;
  let deals = 0;
  let uncovered = 0;
  for (let index = 0; index < 200; index += 1) {
    const board = draw.board(index, nowMs);
    const web = new ArbiterWeb();
    for (const member of board.members) {
      await web.publish(member.site, member.data, null, keys);
    }
    const deps = makeDeps(keys, web, {now: nowMs, attempts: UNLIMITED});
    const round = await Contract.deskRound(board);
    if (!round.teams.combinations.length) {
      continue;
    }
    boards += 1;
    // The options the visitor can choose, and a few other teams too.
    const chosen = [...round.teams.options];
    for (const combination of round.teams.combinations) {
      if (chosen.length >= round.teams.options.length + 3) {
        break;
      }
      if (!chosen.includes(combination)) {
        chosen.push(combination);
      }
    }
    for (const combination of chosen) {
      const option = round.optionState(combination);
      if (option.notCovered.length) {
        uncovered += 1;
      }
      const {receipt} = await Contract.settleOption(round, option, {cap: 10000000, extraDays: 28, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false}, deps);
      options += 1;
      // With an unlimited cap and no sealed terms, a deal needs only every package done by
      // a deadline at most four weeks later: the arbiter and the board agree on when.
      const late = Figures.daysBetween(board.deadline, option.finish.date);
      assert.equal(receipt.outcome === "deal", late <= 28, `board ${index}: ${late} days late, ${receipt.outcome}`);
      if (receipt.outcome === "deal") {
        deals += 1;
        packages += Contract.assertSameDates(option, receipt);
      }
    }
  }
  // Enough cases ran for a pass to mean something.
  assert.ok(boards >= 150, `${boards} boards had a team`);
  assert.ok(deals >= 300, `${deals} deals`);
  assert.ok(packages >= 700, `${packages} packages compared`);
  assert.ok(uncovered >= 20, `${uncovered} options left a package out`);
  assert.ok(options > deals, "No option failed for lateness, so that branch was never checked.");
});

test("the desk's label filter refuses every label the arbiter refuses (QA defect 1)", () => {
  // Labels that differ only by the characters both rules look at: numerals of any kind,
  // currency signs, control characters and line breaks. Each rule gives the same answer.
  const same = [
    "Phase Ⅱ design", "Page ① build", "Hero image ½ width", "Logo²", "Landing page v2", "Logo v２",
    "Logo ٣ page", "Chapter ⅷ copy", "Logo under €", "Logo ₹ only", "Yen ¥ menu", "Logo\tpage",
    "Logo\npage", "Logo page", "Logo page", "Logo\u0007page",
    "Landing page design", "Privacy notice in Japanese", "Wonderful café sign", "Next.js shop pages",
    "Pricing page", "L".repeat(Packages.MAX_LABEL), "Terms of service in Japanese",
  ];
  for (const label of same) {
    const desk = Packages.labelProblem(label.trim(), "Design") === null;
    assert.equal(desk, isLabel(label), JSON.stringify(label));
    assert.equal(SettleTerms.isLabel(label), isLabel(label), JSON.stringify(label));
  }
  assert.ok(same.filter((label) => isLabel(label)).length >= 6);
  assert.ok(same.filter((label) => !isLabel(label)).length >= 14);
  // Labels the desk refuses for its own reasons (a budget word, an email, too long, too
  // many words) that the arbiter would take: the desk is stricter, never looser. So no
  // label that reaches a member can be refused by the arbiter.
  const stricter = ["Logo under five hundred dollars", "Logo for jo@example.com", "W".repeat(Packages.MAX_LABEL + 1), "A bold new logo for our little corner", "Menu text budget five thousand"];
  for (const label of [...same, ...stricter]) {
    if (Packages.labelProblem(label.trim(), "Design") === null) {
      assert.equal(isLabel(label), true, JSON.stringify(label));
    }
  }
  for (const label of stricter) {
    assert.notEqual(Packages.labelProblem(label, "Design"), null, label);
    assert.equal(isLabel(label), true, label);
  }
});
