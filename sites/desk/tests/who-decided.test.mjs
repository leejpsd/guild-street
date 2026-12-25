// The member's agent judges its owner's working rules; code checks what it says, and the desk
// says who decided (docs/08-member-reply-protocol.md, sections 2 to 4):
// - the connector (js/member-calls.js) keeps the label out of the quotes a member's agent asks
//   for, whatever the member's site shares, so no refusal by a site's word list (labelRules)
//   reaches the agent; this page's own reads pass the label and get it. Run on the desk's real
//   engine with Aiko's real site files and bridge module, on a scripted model, for a site made
//   from today's template and for one made from the template before it;
// - the round (js/member-round.js) records who decided each declined package: "agent",
//   "agent-no-rule" or "site"; a rule the member's site does not have is never shown as
//   theirs; a package only the word list refuses is declined alone;
// - the answer card (js/board.js) says it in plain words, for a member and for the visitor's
//   shop, which has no word list.
// The recorded run's side is in tests/recorded-run.test.mjs. A scripted model shows the paths
// and what the model is told; only qa/t6 on a real model shows how it judges.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App, AssistantMount, DeskHarness, Directory } from "./site_harness.mjs";
import { DeskEngine } from "./member_fixtures.mjs";
import { LlmClient } from "../runtime/llm.js";
import { MemberCalls } from "../js/member-calls.js";
import { MemberRound } from "../js/member-round.js";
import { MemberRules } from "../js/member-rules.js";

const ROOT = new URL("../../../", import.meta.url);
const LEGAL = "I don't translate legal or medical text.";
const NOW = Date.parse("2026-12-22T03:00:00Z");
const DEADLINE = "2027-01-18";
const COPY = {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null};
const NOTICE = {kind: "translation", size: "small", label: "Privacy notice in Japanese", follows: null};
const AIKO = JSON.parse(await readFile(new URL("members/data/aiko.json", ROOT), "utf8"));

/**
 * Run a round for one member whose agent gives a fixed answer, checked against the member's
 * own rules module and data.
 *
 * :param data: The member's public data.
 * :param packages: The board's packages; the member is asked about the ones they take.
 * :param answer: The agent's answer.
 * :param extra: More fields for the round's member, such as {yours: true}.
 * :return: {round, state, card}: the round, the answer as the board describes it, and the
 *   texts on its card.
 */
async function decide(data, packages, answer, extra = {}) {
  const asked = packages.filter((item) => data.packages.some((own) => own.id === item.kind)).map((item) => item.kind);
  const round = new MemberRound({
    id: 1, scope: "", packages: packages, deadline: DEADLINE, today: "2026-12-22",
    members: [{handle: data.handle, name: data.name, sample: true, siteAddress: "aiko.test", siteUrl: "http://aiko.test/", networkUrl: "http://aiko.test/aiko_agent", packages: asked, requestText: "Can you take these?", ...extra}],
  });
  await round.run({
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: answer})),
    read: async (member, name, args) => ({
      ok: true,
      result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(data, member.siteUrl, NOW) : MemberRules.quote(data, args, NOW))),
    }),
  }, () => {});
  const state = round.state().answers[0];
  return {round: round, state: state, card: DeskHarness.allTexts(App.answerCard(state))};
}

/**
 * Say whether any text on a card says who decided.
 *
 * :param card: The card's texts.
 * :return: The ones that do.
 */
const decidedLines = (card) => card.filter((text) => /decided by|took it;/i.test(text));

test("agent: it declined and quoted, word for word, a rule that is on the member's site", async () => {
  for (const answer of [
    `TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nThe notice is legal text: "${LEGAL}"`,
    // As models write it: curly quotes, or on the CONDITIONS line.
    "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nI can't take it. “I don’t translate legal or medical text.”",
    `TAKES: copy\nDECLINES: translation\nCONDITIONS: "${LEGAL}"`,
  ]) {
    const {state, card} = await decide(AIKO, [COPY, NOTICE], answer);
    assert.equal(state.status, "stands", JSON.stringify(state));
    assert.deepEqual(state.declines, [{kind: "translation", label: NOTICE.label, siteRule: LEGAL, decidedBy: "agent", rules: [LEGAL]}]);
    assert.ok(card.includes(`By Aiko's rule: “${LEGAL}”`));
    assert.deepEqual(decidedLines(card), ["Decided by Aiko's agent. The rule is on Aiko's site, checked by code."]);
    assert.ok(!card.some((text) => text.startsWith("Rule it quoted")), "The rule shows twice.");
  }
  // Legal text no word of her list names: her site alone would quote it, and only the agent's
  // reading of the rule declines it.
  const unlisted = {...NOTICE, label: "House rules guests must accept"};
  assert.equal(MemberRules.labelRule(AIKO, "translation", unlisted.label), null);
  const {state, card} = await decide(AIKO, [COPY, unlisted], `TAKES: copy\nDECLINES: translation\nCONDITIONS: none\n"${LEGAL}"`);
  assert.deepEqual(state.declines, [{kind: "translation", label: unlisted.label, decidedBy: "agent", rules: [LEGAL]}]);
  assert.deepEqual(decidedLines(card), ["Decided by Aiko's agent. The rule is on Aiko's site, checked by code."]);
});

test("agent-no-rule: it declined and gave no rule, or one the member's site does not have", async () => {
  const plain = {...NOTICE, label: "Menu in Japanese"};
  const bare = await decide(AIKO, [COPY, plain], "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nI can't take the translation.");
  assert.deepEqual(bare.state.declines, [{kind: "translation", label: plain.label, decidedBy: "agent-no-rule"}]);
  // Its reason is its own words, which open below; the line says so.
  assert.deepEqual(decidedLines(bare.card), ["Decided by Aiko's agent, with no rule given. What it wrote is below."]);
  assert.ok(!bare.card.some((text) => text.startsWith("By Aiko's rule")));
  // An invented rule stays the agent's own words, never her rule.
  const invented = "I don't translate menus.";
  const made = await decide(AIKO, [COPY, plain], `TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nAiko's rule: "${invented}"`);
  assert.equal(made.state.status, "stands");
  assert.deepEqual(made.state.declines, [{kind: "translation", label: plain.label, decidedBy: "agent-no-rule"}]);
  assert.deepEqual(made.state.rulesQuoted, []);
  assert.deepEqual(decidedLines(made.card), ["Decided by Aiko's agent, with no rule given. What it wrote is below."]);
  assert.ok(!made.card.some((text) => /^(?:By |Rule it quoted|Condition, as their site)/.test(text)), JSON.stringify(made.card));
  assert.equal(made.card.filter((text) => text.includes(invented)).length, 1, "Shown once, under \"All their agent wrote\".");
  // Her rule reworded is not her rule either; her site's word list refuses the notice too,
  // and that is said as the site's.
  const reworded = await decide(AIKO, [COPY, NOTICE], "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nAiko does not do legal text.");
  assert.deepEqual(reworded.state.declines, [{kind: "translation", label: NOTICE.label, siteRule: LEGAL, decidedBy: "agent-no-rule"}]);
  assert.ok(reworded.card.includes(`Aiko's site refuses it too, by this rule: “${LEGAL}”`));
  // A rule quoted only as a term for the work it takes is not a reason to decline.
  const term = await decide(AIKO, [COPY, plain], "TAKES: copy\nDECLINES: translation\nCONDITIONS: \"I deliver on weekdays.\"");
  assert.deepEqual(term.state.declines, [{kind: "translation", label: plain.label, decidedBy: "agent-no-rule"}]);
  assert.ok(term.card.includes("Condition, as their site states it: “I deliver on weekdays.”"));
  // Unless that line says the work is declined by it.
  const said = await decide(AIKO, [COPY, plain], "TAKES: copy\nDECLINES: translation\nCONDITIONS: The translation is declined because \"I translate from English into Japanese only.\"");
  assert.deepEqual(said.state.declines[0].rules, ["I translate from English into Japanese only."]);
  assert.equal(said.state.declines[0].decidedBy, "agent");
});

test("site: the agent took it, and only the site's word list refuses that package; the rest stands", async () => {
  const quote = (args) => MemberRules.quote(AIKO, {deadline: DEADLINE, ...args}, NOW);
  // The agent's own quotes carry no label: it chained both, and states their figures.
  const first = quote({packageId: "copy", size: "standard"});
  const second = quote({packageId: "translation", size: "small", notBefore: first.nextStart.date});
  const text = `TAKES: copy, translation\nDECLINES: none\nCONDITIONS: none\nThe two are ${first.priceDisplay} and ${second.priceDisplay}, $${first.price + second.price} in all, done ${second.earliestFinish.date}.`;
  const {round, state, card} = await decide(AIKO, [COPY, NOTICE], text);
  assert.equal(state.status, "stands", JSON.stringify(state.mismatches));
  assert.deepEqual(state.takes.map((take) => [take.kind, take.quote.price]), [["copy", first.priceDisplay]]);
  assert.deepEqual(state.declines, [{kind: "translation", label: NOTICE.label, siteRule: LEGAL, decidedBy: "site", rules: [LEGAL]}]);
  assert.ok(card.includes(`By Aiko's rule: “${LEGAL}”`));
  assert.deepEqual(decidedLines(card), ["Aiko's agent took it; Aiko's site refused it, by its own word list."]);
  // The team has the copy alone; the notice is not covered.
  const teams = round.state().teams;
  assert.deepEqual(teams.options.map((option) => [option.price, option.work.map((entry) => entry.kind), option.notCovered.map((item) => item.kind)]), [[first.priceDisplay, ["copy"], ["translation"]]]);
  // A figure that is in neither set of the site's quotes is still a mismatch.
  const wrong = await decide(AIKO, [COPY, NOTICE], "TAKES: copy, translation\nDECLINES: none\nCONDITIONS: none\nBoth for $1.");
  assert.equal(wrong.state.status, "rejected");
  // Every package refused: nothing taken, and the answer still stands as declines.
  const alone = await decide(AIKO, [NOTICE], "TAKES: translation\nDECLINES: none\nCONDITIONS: none");
  assert.deepEqual([alone.state.status, alone.state.takes, alone.state.declines[0].decidedBy], ["stands", [], "site"]);
  // A refusal that is not by a working rule is as before: the whole answer is rejected.
  const strict = {...AIKO, minHours: 10};
  const below = await decide(strict, [COPY, {...NOTICE, label: "Menu in Japanese"}], "TAKES: copy, translation\nDECLINES: none\nCONDITIONS: none");
  assert.equal(below.state.verdict, "Rejected: not what the member's site quoted");
});

test("a shop the visitor wrote has no word list: its agent's reading decides, in the shop's words", async () => {
  const rule = "I don't write about gambling.";
  const {labelRules, ...rest} = AIKO;
  const shop = {...rest, handle: "noorhaddad", name: "Noor Haddad", workingRules: [rule], sample: false};
  const casino = {...COPY, label: "Casino welcome page"};
  const declined = await decide(shop, [casino], `TAKES: none\nDECLINES: copy\nCONDITIONS: none\n"${rule}"`, {yours: true});
  assert.deepEqual(declined.state.declines, [{kind: "copy", label: casino.label, decidedBy: "agent", rules: [rule]}]);
  assert.ok(declined.card.includes(`By your rule: “${rule}”`));
  assert.deepEqual(decidedLines(declined.card), ["Decided by your agent. The rule is on your shop's page, checked by code."]);
  // It took it: nothing in code stops it, and the page claims nothing.
  const taken = await decide(shop, [casino], "TAKES: copy\nDECLINES: none\nCONDITIONS: none", {yours: true});
  assert.deepEqual([taken.state.status, taken.state.declines], ["stands", []]);
  assert.deepEqual(decidedLines(taken.card), []);
  assert.deepEqual(decidedLines((await decide(shop, [casino], "TAKES: none\nDECLINES: copy\nCONDITIONS: none", {yours: true})).card), ["Decided by your agent, with no rule given."]);
  // The words for the floor, for data that has one.
  assert.deepEqual(App.declineLines({decidedBy: "site", rules: [rule]}, {name: "Noor Haddad", yours: true}), [
    ["rule-quoted", `By your rule: “${rule}”`],
    ["claim-decided", "Your agent took it; your shop's page refused it, by its own word list."],
  ]);
  assert.deepEqual(App.declineLines({decidedBy: "agent", rules: ["A.", "B."]}, {name: "Aiko Tanaka"}), [
    ["rule-quoted", "By Aiko's rules: “A.” “B.”"],
    ["claim-decided", "Decided by Aiko's agent. The rules are on Aiko's site, checked by code."],
  ]);
});

test("their site not read: no rule is checked, so nothing is said about who decided", async () => {
  const round = new MemberRound({
    id: 1, scope: "", packages: [COPY, NOTICE], deadline: DEADLINE, today: "2026-12-22",
    members: [{handle: "aiko", name: AIKO.name, sample: true, siteAddress: "aiko.test", siteUrl: "http://aiko.test/", networkUrl: "http://aiko.test/aiko_agent", packages: ["copy", "translation"], requestText: "x"}],
  });
  await round.run({
    ask: () => [Promise.resolve({ok: true, text: `TAKES: copy\nDECLINES: translation\nCONDITIONS: none\n"${LEGAL}"`})],
    read: async () => ({ok: false, reason: "The bridge did not answer."}),
  }, () => {});
  const state = round.state().answers[0];
  assert.equal(state.status, "unchecked");
  assert.deepEqual(state.declines, [{kind: "translation", label: NOTICE.label}]);
  assert.deepEqual(decidedLines(DeskHarness.allTexts(App.answerCard(state))), []);
});

/**
 * Aiko's site as a desk's runtime meets it: her generated files over a stand-in fetch, and
 * her own bridge module's reads registered for her origin, as the runtime registers them from
 * her bridge frame (Node has no frames).
 *
 * :param engine: The desk's engine.
 * :param aiko: Her directory entry.
 * :param old: True for a site made from the template before this change: its quote_work was
 *   described to the agent with the label, and its agent was told to pass it.
 */
async function registerAiko(engine, aiko, old) {
  const scope = {base: aiko.siteUrl.replace(/\/$/, ""), network: "aiko_agent"};
  const {registerActions} = await import(new URL("sites/members/aiko/bridge/bridge-actions.js", ROOT));
  registerActions({
    register: (definition) => {
      const shared = structuredClone({...definition, execute: undefined});
      if (old && shared.name === "quote_work") {
        shared.description = "Price a piece of work with Aiko's public rate. Give packageId, either size or hours (not both) and, for a request that names one, the label. Refuses work whose label one of Aiko's working rules rules out, with a reason.";
        shared.inputSchema.properties.label.description = "The package's label from the request, the words in brackets, as written. It changes no figure.";
      }
      engine.actions.register(scope, {...shared, execute: definition.execute});
    },
  });
  engine.actions.remoteLoads = new Map([[`${scope.base}::${scope.network}`, Promise.resolve()]]);
}

for (const old of [false, true]) {
  test(`the desk's own runtime: Aiko's agent gets no label and no refusal by one (${old ? "a site made from the template before" : "today's template"})`, async (t) => {
    const fetchBefore = globalThis.fetch;
    const chatBefore = LlmClient.prototype.chat;
    const membersBefore = Directory.MEMBERS;
    const storageBefore = globalThis.localStorage;
    t.after(() => {
      globalThis.fetch = fetchBefore;
      LlmClient.prototype.chat = chatBefore;
      Directory.MEMBERS = membersBefore;
      globalThis.localStorage = storageBefore;
      DeskHarness.clearBoard();
    });
    const store = new Map();
    globalThis.localStorage = {getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key)};
    const aiko = Directory.MEMBERS.find((member) => member.handle === "aiko");
    globalThis.fetch = async (url) => {
      const text = String(url);
      if (!text.startsWith(aiko.siteUrl)) {
        return new Response("Not found", {status: 404});
      }
      const body = await readFile(new URL(`sites/members/aiko/${text.slice(aiko.siteUrl.length)}`, ROOT), "utf8");
      return new Response(body, {status: 200, headers: {"content-type": "application/json"}});
    };
    // Aiko's agent on a scripted model: it passes the label, as the old template told it to,
    // then does as the runtime's error says, then takes everything.
    const requests = [];
    const call = (name, args) => ({id: `call-${name}-${JSON.stringify(args)}`, type: "function", function: {name: name, arguments: JSON.stringify(args)}});
    const steps = [
      [call("website_get_profile", {}), call("website_quote_work", {packageId: "translation", size: "small", label: "Privacy notice in Japanese"})],
      [call("website_quote_work", {packageId: "translation", size: "small"})],
      [],
    ];
    LlmClient.prototype.chat = async (request) => {
      requests.push({tools: structuredClone(request.tools), messages: structuredClone(request.messages)});
      return {content: requests.length === 3 ? "TAKES: translation\nDECLINES: none\nCONDITIONS: none" : "", toolCalls: steps[requests.length - 1]};
    };
    const engine = await DeskEngine.start();
    let told = 0;
    const listener = engine.actions.onChange;
    assert.equal(typeof listener, "function", "The connector follows the registry.");
    engine.actions.onChange = () => { told += 1; listener(); };
    await registerAiko(engine, aiko, old);
    // The runtime calls this once a site's reads are registered, before its agent runs
    // (runtime/action-transport.js, registerRemoteActions).
    engine.actions.onChange();
    assert.equal(told, 1);
    const entry = MemberCalls.findAction(engine.actions, {base: aiko.siteUrl.replace(/\/$/, ""), network: "aiko_agent"}, "quote_work");
    assert.deepEqual(Object.keys(entry.inputSchema.properties).sort(), ["deadline", "hours", "notBefore", "packageId", "size"]);

    // A date, since nobody is asked without one (js/ask-date.js); far off, since the site reads the real clock.
    App.page.recordRequest({request: "Our privacy notice in Japanese.", deadline: "2030-01-18"});
    assert.equal(App.page.setWorkPackages([NOTICE]).ok, true);
    assert.equal(App.page.findCandidates().ok, true);
    for (const picked of [...App.page.selected]) {
      App.page.selectMember(picked.handle, false);
    }
    assert.equal(App.page.selectMember("aiko", true).ok, true);
    assert.equal(App.page.askSelected().ok, true);
    await App.page.finished;

    // What the agent was offered and told: no label, no word list, no refusal.
    const tool = requests[0].tools.find((item) => item.function.name === "website_quote_work").function;
    assert.ok(!Object.hasOwn(tool.parameters.properties, "label"));
    const results = requests[2].messages.filter((message) => message.role === "tool").map((message) => message.content);
    assert.equal(results.length, 3);
    assert.match(results[1], /Unexpected arguments\.label/);
    assert.equal(JSON.parse(results[2]).result.ok, true);
    for (const text of results) {
      assert.doesNotMatch(text, /rules out this work|"field":"label"|labelRules/);
    }
    // The page's own reads passed the label and met the floor: the site declines it, and the
    // card says the agent did not.
    const quotes = AssistantMount.calls.sent.filter((item) => item.name === "quote_work").map((item) => JSON.parse(item.text));
    assert.deepEqual(quotes.map((args) => args.label), ["Privacy notice in Japanese", undefined]);
    const answer = App.page.roundState().answers[0];
    assert.equal(answer.status, "stands", `${answer.problem} ${JSON.stringify(answer.mismatches)}`);
    assert.deepEqual([answer.takes, answer.declines.map((decline) => [decline.kind, decline.decidedBy, decline.rules])], [[], [["translation", "site", [LEGAL]]]]);
    // The next site to register changes nothing here, and a site with no label input is left alone.
    engine.actions.register({base: "http://other.test", network: "other_agent"}, {name: "quote_work", description: "Quote.", inputSchema: {type: "object", properties: {}}, effect: "read", availability: "bridge", callerOrigins: ["*"], execute: async () => ({})});
    engine.actions.onChange();
    assert.deepEqual([...AssistantMount.calls.labelledReads.keys()], [entry.ref]);
  });
}

test("reads registered before a round without the registry's notice are kept apart when it starts", () => {
  const entry = {ref: "r", name: "quote_work", availability: "bridge", inputSchema: {type: "object", required: ["packageId", "label"], properties: {packageId: {type: "string"}, label: {type: "string"}}}};
  const page = {ref: "p", name: "quote_work", availability: "local-only", inputSchema: entry.inputSchema};
  const engine = {actions: {entries: new Map([["r", entry], ["p", page]])}, trace: {start: () => { throw new Error("stop here"); }}, top: {base: "https://desk.test", network: {name: "guild_desk"}}};
  const calls = new MemberCalls(engine);
  assert.throws(() => calls.ask([]), /stop here/);
  assert.deepEqual(engine.actions.entries.get("r").inputSchema, {type: "object", required: ["packageId"], properties: {packageId: {type: "string"}}});
  assert.equal(calls.labelledReads.get("r"), entry);
  assert.equal(engine.actions.entries.get("p"), page, "A page's own action is not a member's read.");
  // An engine that never loaded has no registry.
  assert.doesNotThrow(() => new MemberCalls({top: null}).keepLabelFromAgents());
});
