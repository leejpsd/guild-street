// Copy whose request names no language, taken by a member who writes one. A bakery in Lisbon asked
// for a one-page site; Aiko's agent took "Menu and opening hours text" and wrote only that a small
// Japanese copywriting package is $270, and the signed sheet never said the words would be
// Japanese (6 runs of 6 on 12/25). A member's site now gives the language with the package
// (members/data, language) and gives it back with the quote; the desk's code says it as that site's condition
// on the card and in Teams, and puts it at the end of the package's label, which Tally House signs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { RealRuns } from "./real_runs.mjs";
import { Languages } from "../js/languages.js";
import { MemberData } from "../js/member-data.js";
import { MemberRound } from "../js/member-round.js";
import { MemberRules } from "../js/member-rules.js";
import { SettleTerms } from "../js/settle-terms.js";
import { TeamOptions } from "../js/team-options.js";

const RULE = "I write copy in Japanese only.";
const TAKES = "TAKES: copy\nDECLINES: none\nCONDITIONS: none";
const pack = (kind, label) => ({kind: kind, size: "small", label: label, follows: null});
const card = (answer) => DeskHarness.allTexts(App.answerCard(answer));

/**
 * Aiko alone, asked about one package.
 */
const aiko = async (kind, label, answer = TAKES, data = RealRuns.DATA) => (await RealRuns.run([pack(kind, label)], {aiko: {kinds: [kind], answer: answer}}, "2027-01-22", data)).state();

const MANDATE = {cap: 5000, extraDays: 0, upfrontUpToPct: 50, oneRevisionRound: false, showInPortfolio: false};

test.after(RealRuns.end);

test("the member's site gives the language of the words it sells, to a caller whose label does not name it", () => {
  const quote = (handle, packageId, label) => MemberRules.quote(RealRuns.DATA[handle], {packageId: packageId, size: "standard", ...(label === undefined ? {} : {label: label})}, RealRuns.NOW).language;
  assert.equal(quote("aiko", "copy", "Menu and opening hours text"), "Japanese");
  assert.equal(quote("aiko", "translation", "Menu translation"), "Japanese");
  assert.equal(quote("aiko", "copy", "Japanese landing page copy"), undefined);
  // Her own agent asks without a label, and gets what it always got.
  assert.equal(quote("aiko", "copy"), undefined);
  // Whoever sells no words says nothing of a language.
  assert.equal(quote("tomas", "frontend", "Landing page build"), undefined);
  assert.equal(quote("mina", "design", "Landing page design"), undefined);
});

test("a member's data may name one language, for copy and translation only", () => {
  const problems = (change) => {
    const data = JSON.parse(JSON.stringify(RealRuns.DATA.aiko));
    change(data.packages);
    return new MemberData(MemberRules).validate(data, "aiko");
  };
  assert.deepEqual(problems(() => {}), []);
  assert.deepEqual(problems((packages) => { delete packages[1].language; }), []);
  for (const language of ["", "japanese", "English and Japanese", "Japanese.", 3, null]) {
    assert.deepEqual(problems((packages) => { packages[1].language = language; }), ["\"packages[1].language\" must be the English name of one language, such as \"Japanese\"."], String(language));
  }
  // With no working rule that says so, nobody could be told why another language is refused.
  assert.deepEqual(problems((packages) => { packages[1].language = "Korean"; }), ["\"packages[1].language\" needs a working rule that says so, such as \"I write copy in Korean only.\"."]);
  assert.deepEqual(problems((packages) => { packages.push({id: "design", label: "Design", language: "Japanese", hours: {small: 4, standard: 8, large: 16}}); }), ["\"packages[2].language\" is only for copy and translation packages."]);
});

test("the six real answers: the card, the team and the request to Tally House say Japanese", async () => {
  for (const id of ["C2-01", "C2-02", "C2-03", "E1-01", "E1-02", "G5-01"]) {
    const round = await RealRuns.round(id);
    const state = round.state();
    const hers = state.answers.find((answer) => answer.handle === "aiko");
    assert.equal(hers.status, "stands", id);
    assert.equal(hers.condition, null, id);
    assert.ok(card(hers).includes(`Condition: The words will be in Japanese. Their site: “${RULE}” The question named no language. ${App.OTHER_LANGUAGE}`), `${id}: ${card(hers).join("\n")}`);
    const label = round.packageOf("copy").label;
    assert.doesNotMatch(label, /Japanese/, id);
    for (const option of state.teams.options) {
      const said = option.conditions.filter((entry) => entry.site);
      assert.deepEqual(said, [{member: "Aiko Tanaka", condition: `the words of “${label}” will be in Japanese. Their site: “${RULE}” The question named no language.`, site: true}], id);
      assert.equal(option.work.find((entry) => entry.kind === "copy").package, `${label} in Japanese`, id);
      // The page shows it, among the conditions it counts and in the table of who does what.
      const row = DeskHarness.allTexts(App.page.optionRow(option, null));
      assert.ok(row.includes(`Aiko Tanaka: ${said[0].condition}`), id);
      assert.ok(row.includes(`${label} in Japanese`), id);
      assert.ok(row.some((text) => text.includes(`${option.conditions.length} condition`)), id);
      // What Tally House signs is the label, and her site quotes that label as it did.
      const {ok, body} = SettleTerms.buildRequest({packages: round.packages, deadline: round.deadline, option: option, mandate: MANDATE, nonce: SettleTerms.nonce()});
      assert.equal(ok, true, id);
      const signed = body.scope.find((item) => item.packageId === "copy").label;
      assert.equal(signed, `${label} in Japanese`, id);
      assert.equal(MemberRules.quote(RealRuns.DATA.aiko, {packageId: "copy", size: "small", label: signed}, RealRuns.NOW).ok, true, id);
    }
  }
});

test("nothing is added when the question named her language, or her agent said it itself", async () => {
  for (const label of ["Japanese landing page copy", "Landing page copy in Japanese"]) {
    const {answers: [hers], teams} = await aiko("copy", label);
    assert.equal(hers.takes[0].languageNote, undefined);
    assert.deepEqual([teams.options[0].conditions, teams.options[0].work[0].package], [[], label]);
  }
  // Her own condition is the one counted; the label still says it.
  const {answers: [hers], teams} = await aiko("copy", "Gym website texts", "TAKES: copy\nDECLINES: none\nCONDITIONS: Aiko writes copy in Japanese only, so the gym website texts must be written in Japanese.");
  assert.equal(card(hers).filter((text) => /^Condition/.test(text)).length, 1);
  // The card still says what that means for these words, and how to ask for others.
  assert.ok(card(hers).includes(`The words will be in Japanese. ${App.OTHER_LANGUAGE}`), card(hers).join("\n"));
  assert.equal(teams.options[0].conditions.length, 1);
  assert.equal(teams.options[0].work[0].package, "Gym website texts in Japanese");
  // The example request: twelve runs, no such line, and the labels as they were.
  for (const id of RealRuns.ids("A-")) {
    const state = (await RealRuns.round(id)).state();
    assert.ok(state.answers.every((answer) => (answer.takes || []).every((take) => take.languageNote === undefined)), id);
    assert.ok(state.teams.options.every((option) => option.conditions.every((entry) => !entry.site) && option.price === "$4,140"), id);
  }
});

test("a request that named another language stays declined by her site", async () => {
  for (const id of ["D-01", "D-02", "Df-01"]) {
    const hers = (await RealRuns.round(id)).state().answers.find((answer) => answer.handle === "aiko");
    assert.deepEqual([hers.takes, hers.declines.map((entry) => entry.kind)], [[], ["copy"]], id);
  }
});

test("a translation says it too, and a long label loses words, never the language", async () => {
  const {answers: [hers], teams} = await aiko("translation", "Menu translation", "TAKES: translation\nDECLINES: none\nCONDITIONS: none");
  assert.match(hers.takes[0].languageNote, /^The words will be in Japanese\. Their site: “I translate from English into Japanese only\.” The question named no language\.$/);
  assert.equal(teams.options[0].work[0].package, "Menu translation in Japanese");
  // A language named for something else says nothing of the words.
  const other = await aiko("copy", "French bakery website copy");
  assert.match(other.answers[0].takes[0].languageNote, /The question named no language\.$/);
  assert.equal(other.teams.options[0].work[0].package, "French bakery website copy in Japanese");
  const long = "Neighbourhood bakery opening announcement wording for visitors";
  const words = MemberRound.wordsIn({quotes: new Map([["copy", {ok: true, language: "Japanese"}]]), siteRules: [], condition: null}, pack("copy", long));
  assert.ok(words.label.endsWith(" in Japanese") && SettleTerms.isLabel(words.label), words.label);
  assert.match(words.note, /Their site gives this work in Japanese\./);
});

// Labels that say the words are in another language, however it is written; and labels that do not.
const OTHERS = {
  copy: ["One-page gym site copy (English)", "Website copy (EN)", "Website copy (en)", "Website copy - English", "Website copy \u2013 EN", "Website copy, English/Portuguese", "Website copy EN/PT", "Website copy: English", "Website copy English",
    "English: website copy", "EN menu copy", "English-language website copy", "Bilingual website copy", "Website copy in two languages", "Website copy (English only)", "English one-page site copy", "Website copy translated to English",
    "Website copy in British English", "Japanese and English website copy", "Website copy in English and Japanese", "One-page gym site copy (English) in Japanese", "French menu copy"],
  translation: ["Menu translation into English", "Menu translation (English)", "English translation of our menu", "Menu translated to French", "Menu translation - EN", "Bilingual menu translation"],
};
const THEIRS = {
  copy: ["Website copy", "Japanese website copy", "Website copy (Japanese)", "Website copy JP", "Landing page copy in Japanese", "Menu copy in Japanese (from English)", "French bakery website copy", "Thai restaurant copy in Japanese", "Danish furniture shop copy", "Copy to polish our site"],
  translation: ["Menu translation", "English to Japanese menu", "Privacy page in Japanese", "English menu translation", "English/Japanese menu translation", "Menu (English to Japanese)", "Japanese version of the app"],
};

test("a member who works in one language is not booked for another, by any spelling, on their site, at the arbiter and here", async () => {
  const quote = (packageId, label) => MemberRules.quote(RealRuns.DATA.aiko, {packageId: packageId, size: "standard", label: label}, RealRuns.NOW);
  const rules = {copy: RULE, translation: "I translate from English into Japanese only."};
  for (const kind of ["copy", "translation"]) {
    for (const label of OTHERS[kind]) {
      const refused = quote(kind, label);
      assert.deepEqual([refused.ok, refused.field, refused.rule], [false, "label", rules[kind]], label);
      // Her agent took it: her site's refusal stands, no team has her for it, and no label is made.
      const {answers: [hers], teams} = await aiko(kind, label, `TAKES: ${kind}\nDECLINES: none\nCONDITIONS: Aiko writes copy in Japanese only.`);
      assert.deepEqual([hers.takes, hers.declines[0].decidedBy, hers.declines[0].rules, teams.options.length], [[], "site", [rules[kind]], 0], label);
    }
    for (const label of THEIRS[kind]) {
      assert.equal(MemberRules.languageRule(RealRuns.DATA.aiko, {id: kind, language: "Japanese"}, label), null, label);
    }
  }
  // A site from an older template quotes it, and says its language: the page holds it to her rule.
  const said = {...quote("copy", "Website copy"), language: "Japanese"};
  const read = (label, rulesOf = RealRuns.DATA.aiko.workingRules) => MemberRound.inTheirLanguage(TeamOptions.readQuote(said), pack("copy", label), rulesOf);
  assert.deepEqual([read("Website copy (English)").ok, read("Website copy (English)").rule], [false, RULE]);
  assert.equal(read("Website copy").ok, true);
  // Whoever has no one language is asked for any.
  assert.equal(MemberRules.languageRule(RealRuns.DATA.tomas, {id: "copy"}, "Website copy (English)"), null);
  assert.deepEqual(MemberRules.LANGUAGES, Languages.NAMES);
});

test("a site's language counts only as one language this page knows by name", () => {
  const quote = {...MemberRules.quote(RealRuns.DATA.aiko, {packageId: "copy", size: "small", label: "Website copy"}, RealRuns.NOW)};
  assert.equal(TeamOptions.readQuote(quote).language, "Japanese");
  for (const language of [undefined, 7, "", "Klingon", "English and French", "<b>x</b>"]) {
    assert.ok(!Object.hasOwn(TeamOptions.readQuote({...quote, language: language}), "language"), String(language));
  }
});
