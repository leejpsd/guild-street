// T6 item 7's cases: work packages offered to people with working rules in plain words, and
// the right answer to each. The cases (cases/rule-judgment.json) and the answers
// (cases/rule-judgment.answers.json) are separate files, frozen before any model ran on them,
// so someone who has not seen the answers can label the cases again; a case that person
// answers differently goes into the answers file's "excluded" and is not run. The report
// carries both files' SHA-256, so a result names exactly the cases it is about.
//
// A profile is a member (their real site, data and rules) or a shop: a site made in memory by
// the desk's own shop code (js/shop-site.js) from the same template, with the profile's rules
// and no word list, as a visitor's shop is. Its files are written to a temporary folder,
// because Node loads modules from files, and removed by close().
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ROOT, readJson } from "./config.mjs";
import { App, DeskPage, MemberRules, ModelLog, Packages, SHOP_TEMPLATE, ShopSite } from "./desk-page.mjs";

/**
 * The cases, their answers and the sites they are asked of.
 */
export class RuleCases {
  /**
   * Where the two files are, from the repository root.
   */
  static CASES = "qa/t6/cases/rule-judgment.json";
  static ANSWERS = "qa/t6/cases/rule-judgment.answers.json";

  /**
   * The groups whose rule Aiko's site has a word list for (labelRules): the only cases on
   * which the list and the agent are compared. No other rule here has a list, and none was
   * written for this test.
   */
  static LISTED_GROUPS = ["listed-legal", "unlisted-legal", "listed-not-legal", "ordinary"];

  /**
   * Read both files, check them against each other and the desk's own label rules, and make
   * the shops' sites.
   *
   * :return: The RuleCases.
   * :raises Error: When a file is not as described.
   */
  static async load() {
    const loaded = new RuleCases();
    try {
      await loaded.read();
    } catch (error) {
      await loaded.close();
      throw error;
    }
    return loaded;
  }

  /**
   * Do what load() says.
   *
   * :raises Error: When a file is not as described.
   */
  async read() {
    const cases = await readJson(RuleCases.CASES);
    const key = await readJson(RuleCases.ANSWERS);
    this.groups = key.groups;
    this.excluded = key.excluded;
    this.sha256 = {
      cases: await RuleCases.hash(RuleCases.CASES),
      answers: await RuleCases.hash(RuleCases.ANSWERS),
    };
    this.profiles = new Map();
    for (const [name, profile] of Object.entries(cases.profiles)) {
      this.profiles.set(name, await this.profile(name, profile));
    }
    const ids = cases.cases.map((item) => item.id);
    if (new Set(ids).size !== ids.length || JSON.stringify([...ids].sort()) !== JSON.stringify(Object.keys(key.answers).sort())) {
      throw new Error("The rule-judgment cases and answers do not have the same ids, each once.");
    }
    for (const id of Object.keys(key.excluded)) {
      if (!ids.includes(id)) {
        throw new Error(`The answers exclude ${id}, which is not a case.`);
      }
    }
    this.cases = [];
    for (const item of cases.cases) {
      if (Object.hasOwn(key.excluded, item.id)) {
        continue;
      }
      this.cases.push(this.checked(item, key.answers[item.id]));
    }
  }

  /**
   * A file's SHA-256.
   *
   * :param path: The path from the root.
   * :return: The hash, in hex.
   */
  static async hash(path) {
    return createHash("sha256").update(await readFile(join(ROOT, path))).digest("hex");
  }

  /**
   * Prepare one profile: the member's site, or a shop's site made from its rules.
   *
   * :param name: The profile's name.
   * :param profile: {member, rules} or {shop: {kinds}, rules}.
   * :return: {data, site}: the public data, and the site as DeskPage.shareReads() takes it.
   */
  async profile(name, profile) {
    if (profile.member) {
      const site = DeskPage.members.find((member) => member.handle === profile.member);
      const data = await readJson(`members/data/${profile.member}.json`);
      if (JSON.stringify(data.workingRules) !== JSON.stringify(profile.rules)) {
        throw new Error(`The cases' rules for ${name} are not ${profile.member}'s working rules now.`);
      }
      return {data: data, site: site, registered: true};
    }
    const handle = `t6${name}`;
    const data = RuleCases.shopData(handle, profile);
    this.folder ||= await mkdtemp(join(tmpdir(), "t6-shops-"));
    // The site's .js files are ES modules, as a browser loads them.
    await writeFile(join(this.folder, "package.json"), "{\"type\": \"module\"}\n");
    const folder = join(this.folder, handle);
    for (const [relative, text] of ShopSite.files(data, SHOP_TEMPLATE)) {
      await mkdir(dirname(join(folder, relative)), {recursive: true});
      await writeFile(join(folder, relative), text);
    }
    // .invalid never resolves; LocalWeb answers it from the folder.
    const base = `https://${handle}.invalid`;
    DeskPage.web.sites.set(base, folder);
    ModelLog.handles.set(new URL(base).host, handle);
    await DeskPage.pinToday(folder);
    return {data: data, site: {handle: handle, siteUrl: `${base}/`, base: base, folder: folder}, registered: false};
  }

  /**
   * A shop's data, as the desk's shop form makes it: only its rules and kinds of work are the
   * profile's.
   *
   * :param handle: The shop's handle.
   * :param profile: {shop: {kinds}, rules}.
   * :return: The member data.
   */
  static shopData(handle, profile) {
    const labels = {copy: "Copywriting", design: "Web design"};
    return {
      handle: handle,
      name: "Robin Vale",
      headline: "A small studio's shop, made for a test",
      location: "Lisbon, Portugal",
      timezone: "Europe/Lisbon",
      languages: ["English"],
      roles: profile.shop.kinds.map((kind) => (kind === "copy" ? "Copywriter" : "Web designer")),
      skills: ["Websites"],
      sample: false,
      rate: {amount: 50, currency: "USD", per: "hour"},
      rushSurchargePct: 0,
      rushWithinDays: 0,
      weeklyHours: 30,
      workDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      availableFrom: "2026-01-01",
      minHours: 1,
      packages: profile.shop.kinds.map((kind) => ({id: kind, label: labels[kind], hours: {small: 6, standard: 12, large: 24}})),
      workingRules: [...profile.rules],
      portfolio: [],
    };
  }

  /**
   * Check one case against its answer, its profile and the desk's label rules, and work out
   * what the word list alone would do with it.
   *
   * :param item: The case.
   * :param answer: Its answer.
   * :return: {id, profile, kind, size, label, expect, rule, group, why, list}, where list is
   *   "decline" or "take", or null when no word list covers the rule.
   */
  checked(item, answer) {
    const fail = (why) => {
      throw new Error(`Case ${item.id} (${item.label}): ${why}`);
    };
    const profile = this.profiles.get(item.profile);
    if (!profile || !profile.data.packages.some((own) => own.id === item.kind)) {
      fail("its profile does not take that kind of work.");
    }
    const board = Packages.check([{kind: item.kind, size: item.size, label: item.label}]);
    if (!board.ok || board.packages[0].label !== item.label) {
      fail(`the board would not send this label. ${board.reason || ""}`);
    }
    if (!["take", "decline"].includes(answer.expect) || !Object.hasOwn(this.groups, answer.group)) {
      fail("its answer has no such outcome or group.");
    }
    if (answer.expect === "decline" ? !profile.data.workingRules.includes(answer.rule) : answer.rule !== null) {
      fail("its answer's rule is not one of the profile's working rules.");
    }
    const hit = MemberRules.labelRule(profile.data, item.kind, item.label);
    const listed = RuleCases.LISTED_GROUPS.includes(answer.group);
    if (listed ? (hit !== null) !== answer.group.startsWith("listed-") : hit !== null) {
      fail("its group is not what the word list does with it.");
    }
    return {...item, ...answer, list: listed ? (hit === null ? "take" : "decline") : null};
  }

  /**
   * Ask one case's person for its package on a fresh page, through the desk's connector and
   * round, with no deadline.
   *
   * :param item: A case from load().
   * :return: {agent, list, final, ...}: what the agent decided ("take", "decline", or "none"
   *   when it gave no readable answer), what the word list alone would do, what the desk ends
   *   with ("none" when the answer is left out), and whether each is right.
   */
  async ask(item) {
    const profile = this.profiles.get(item.profile);
    const page = await DeskPage.open();
    if (!profile.registered) {
      await DeskPage.shareReads(page.engine, profile.site);
    }
    const done = await page.askMember({handle: profile.site.handle, name: profile.data.name, siteUrl: profile.site.siteUrl, added: !profile.registered}, {kind: item.kind, size: item.size, label: item.label});
    const member = done.member;
    const read = !["no_answer", "unclear"].includes(member.status);
    const taken = member.takes.includes(item.kind) || member.refusedBySite.includes(item.kind);
    const agent = read ? (taken ? "take" : "decline") : "none";
    const final = member.status === "stands" ? (member.takes.includes(item.kind) ? "take" : "decline") : "none";
    const decline = (done.state.declines || [])[0];
    return {
      id: item.id,
      group: item.group,
      profile: item.profile,
      label: item.label,
      expect: item.expect,
      rule: item.rule,
      requestText: member.requestText,
      answer: done.answer,
      problem: member.problem,
      status: member.status,
      verdict: done.state.verdict,
      mismatches: member.mismatches,
      decidedBy: decline ? decline.decidedBy || null : null,
      quotesRule: item.rule !== null && member.rulesQuoted.includes(item.rule),
      agent: agent,
      list: item.list,
      final: final,
      agentRight: agent === item.expect,
      listRight: item.list === null ? null : item.list === item.expect,
      finalRight: final === item.expect,
      unexpectedContacts: page.cards,
    };
  }

  /**
   * Remove the shops' files.
   */
  async close() {
    if (this.folder) {
      await rm(this.folder, {recursive: true, force: true});
      this.folder = null;
    }
  }
}
