// The language the visitor names for the words reaches every member asked about them
// (js/asked-language.js, js/languages.js): in a real run of 12/24, for an English
// site, Aiko, who writes Japanese, was asked for "Menu and opening hours copy", took it, and a
// deal was signed. Code reads the language in the visitor's words and puts it at the end of the
// copy and translation labels; with no language named nothing is added, and the member's agent
// answers from the member's own rules. Aiko's site holds her rule in code too.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App, DeskHarness, SettleTerms } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
import { Languages } from "../js/languages.js";
import { MemberRules } from "../js/member-rules.js";
import { MemberRound } from "../js/member-round.js";
import { Packages } from "../js/packages.js";
import { RequestText } from "../js/request-text.js";
import { VisitorWords } from "../js/visitor-words.js";

const ROOT = new URL("../../../", import.meta.url);
const AIKO = JSON.parse(await readFile(new URL("members/data/aiko.json", ROOT), "utf8"));
const RULE = "I write copy in Japanese only.";
const DEMO = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";
const ENGLISH = "A one-page website for my bakery in Lisbon, in English, with the words written for us, ready in four weeks.";
const JUDGE = "A logo and a one-page website for my bakery, and a 30-second video for the opening. In English, by the end of January.";
const BAKERY = "We need a new logo and a small marketing site for our bakery, built and live before Christmas, plus our cake menu written in Japanese.";

/**
 * An empty board with the visitor's messages heard and the first recorded as the request, and
 * packages recorded as the assistant does.
 *
 * :param messages: The visitor's messages.
 * :param packages: The packages, or none.
 * :return: The labels on the board.
 */
async function board(messages, packages = []) {
  App.fixedNow = "2026-12-24T22:15:00";
  App.page.replay = null;
  App.page.editingRequest = false;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.setRequest("");
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  for (const message of messages) {
    VisitorWords.heard(message);
  }
  if (messages.length) {
    assert.equal((await DeskHarness.call("set_request", {request: messages[0]})).result.ok, true);
  }
  if (packages.length) {
    const {result} = await DeskHarness.call("set_work_packages", {packages: packages});
    assert.equal(result.ok, true, result.reason);
  }
  return labels();
}
const labels = () => App.page.packages.map((item) => item.label);
const copy = (label, more = {}) => ({kind: "copy", size: "small", label: label, ...more});
const translation = (label, more = {}) => ({kind: "translation", size: "small", label: label, ...more});
const PAGE = [{kind: "design", size: "small", label: "Website design"}, {kind: "frontend", size: "small", label: "Website build"}];

test.after(async () => {
  await board([]);
  App.fixedNow = null;
});

test("the language of the result is read from the visitor's words, for the package it is said of", () => {
  const read = (kind, label, ...texts) => AskedLanguage.read(kind, label, texts).join(" + ");
  const cases = [
    // Said of the page, of its words, or of everything.
    [["copy", "Landing page copy", DEMO], "Japanese"],
    [["copy", "Website copy", ENGLISH], "English"],
    [["copy", "Bakery website copy", JUDGE], "English"],
    [["copy", "Website copy", "a website for my bakery in english"], "English"],
    [["copy", "Website copy", "A website for my bakery and cafe in English"], "English"],
    [["copy", "Website copy", "An English website for my school"], "English"],
    [["copy", "Website copy", "A Japanese version of our landing page"], "Japanese"],
    [["copy", "Website copy", "A site with copy in Spanish, please"], "Spanish"],
    [["copy", "Website copy", "A website, written in French"], "French"],
    [["copy", "Website copy", "We need it all in Portuguese: a website and a logo"], "Portuguese"],
    [["copy", "Website copy", "A website for my bakery", "English please"], "English"],
    [["copy", "Website copy", "A website for my bakery. Language: German"], "German"],
    // More than one.
    [["copy", "Website copy", "A website in English and Japanese for a hotel"], "English + Japanese"],
    [["copy", "Website copy", "A website in English, French and German."], "English + French + German"],
    [["copy", "Website copy", "A site (English/Japanese) for tourists"], "English + Japanese"],
    [["copy", "Website copy", "we sort of need everything? a website, somebody should also write the texts because none of us can write. English and Portuguese if possible. we have about 4k"], "English + Portuguese"],
    [["copy", "Website copy", "A website for my bakery in Lisbon, English and Portuguese if possible, live in four weeks."], "English + Portuguese"],
    [["copy", "Website copy", "A website for my cafe. The copy: English"], "English"],
    [["copy", "Website copy", "A landing page in our language, Portuguese"], "Portuguese"],
    // The people it is for, unless the language is named outright.
    [["copy", "Website copy", "A website for our French customers"], "French"],
    [["copy", "Website copy", "Our customers speak Spanish. We need a website"], "Spanish"],
    [["copy", "Website copy", "A website in English for our French customers"], "English"],
    [["copy", "Website copy", "A website in English", "It is for our Japanese customers"], "English"],
    // What they said last.
    [["copy", "Website copy", "A website in English", "Actually, in French"], "French"],
    // Each thing its own language.
    [["translation", "Menu translation", "A new website in English, and our menu translated into French"], "French"],
    [["copy", "Website copy", "A new website in English, and our menu translated into French"], "English"],
    [["translation", "Menu translation", "Translate our menu to French and print it"], "French"],
    [["copy", "Cake menu text", BAKERY], "Japanese"],
    [["copy", "Cake menu text", BAKERY, "The site in English, please"], "Japanese"],
    [["copy", "Website copy", BAKERY], ""],
    [["copy", "Website and cake menu copy", BAKERY], ""],
    [["translation", "Privacy notice", DEMO], ""],
    // No language for the result: nothing is guessed.
    [["copy", "Pricing page copy", "A pricing page for our SaaS and a 30-second explainer video, budget about $2,000, by the end of January."], ""],
    [["copy", "Website copy", "A website for my French restaurant"], ""],
    [["copy", "Website copy", "Our site is in English. We need a pricing page."], ""],
    [["copy", "Website copy", "We already have the copy in English. We need a site."], ""],
    [["copy", "Website copy", "A website, not in French"], ""],
    [["copy", "Website copy", "A website in English or French"], ""],
    [["copy", "Website copy", "A website in English-speaking countries"], ""],
    [["copy", "Website copy", "A website that explains our course in English literature"], ""],
    [["copy", "Website copy", "A website for a language school that teaches French, German and Spanish"], ""],
    [["copy", "Website copy", "A website for a school that teaches French, German and Spanish if possible in the evening"], ""],
    [["copy", "Website copy", "Please polish copy for our website"], ""],
    [["copy", "Website copy", "A logo for our website in English"], ""],
  ];
  for (const [args, names] of cases) {
    assert.equal(read(...args), names, JSON.stringify(args));
  }
});

test("a page, a shop, a blog or a portfolio has a language as a website has", () => {
  const read = (label, text) => AskedLanguage.read("copy", label, [text]).join(" + ");
  for (const label of ["Website copy", "One-page site copy", "Bakery page text"]) {
    for (const [text, name] of [
      ["A page for my bakery in English", "English"], ["We want the page in Spanish.", "Spanish"], ["A menu page in English", "English"],
      ["An online shop in English", "English"], ["A web store in English", "English"], ["A blog in English", "English"], ["A portfolio in English", "English"],
      ["A Spanish blog for my cafe", "Spanish"], ["a page for Korean customers", "Korean"], ["The page is for English speaking tourists", "English"],
      ["a page in Korean for our Danish furniture shop", "Korean"], ["page in brazilian portuguese", "Portuguese"],
      // The language may stand beside another that is something else's.
      ["not in French, in English", "English"], ["no French, just English", "English"], ["Website in Portuguese, menu in English", "Portuguese"],
      ["Our site is in French. We need a new one in English.", "English"], ["We teach in Spanish and need a page in English.", "English"],
      ["We write in German but the page must be in English", "English"],
      // What is done or written in a language says nothing of the page.
      ["A site for teaching in English", ""], ["A site for teaching kids in English", ""], ["A page about learning English", ""], ["a page for a book written in French", ""],
      ["a page for a film in French", ""], ["a page for a German newsletter", ""], ["a page for an English content agency", ""], ["a page on French copy machines", ""],
      ["A page for my Japanese restaurant", ""], ["Our page is in English", ""], ["A page in English or French", ""], ["A one-page flyer in English and a website", ""],
      ["A logo for my shop in English", ""], ["not in French or German, a page", ""],
    ]) {
      assert.equal(read(label, text), name, `${label}: ${text}`);
    }
  }
  assert.equal(read("Menu copy", "Website in Portuguese, menu in English"), "English");
});

test("a label carries the language at its end, once, and one that says its own stays", () => {
  assert.equal(AskedLanguage.label("Pricing page copy", ["English"]), "Pricing page copy in English");
  assert.equal(AskedLanguage.label("Website copy", ["English", "French", "German"]), "Website copy in English, French and German");
  assert.equal(AskedLanguage.label("French bakery website copy", ["English"]), "French bakery website copy in English");
  for (const label of ["Japanese landing page copy", "Landing page copy in Japanese", "Privacy notice in Japanese", "English to Japanese menu"]) {
    assert.equal(AskedLanguage.label(label, ["Japanese"]), label);
  }
  assert.equal(AskedLanguage.label("Website copy", []), "Website copy");
  // A label that says a language for its words, anywhere and by any spelling, says it itself.
  for (const [label, kind = "copy"] of [
    ["One-page gym site copy (English)"], ["Website copy - EN"], ["Website copy (EN/PT)"], ["English website copy"], ["Menu copy in English"],
    ["Gym one-page English copy"], ["Gym one-page site English copy"], ["Gym site Portuguese translation", "translation"],
    ["Gym page copy into Portuguese", "translation"], ["Gym one-page Portuguese copy", "translation"], ["Portuguese version of page copy", "translation"],
    ["Portuguese site copy translation", "translation"], ["One-page gym site in Portuguese", "translation"],
  ]) {
    for (const names of [["English", "Portuguese"], ["Portuguese", "English"], ["English"], ["French"], []]) {
      assert.equal(AskedLanguage.label(label, names, kind), label, `${label}: ${names}`);
    }
  }
  assert.equal(AskedLanguage.label("Website copy (small)", ["English"]), "Website copy (small) in English");
  assert.equal(AskedLanguage.label("Bilingual website copy", ["English", "Portuguese"]), "Bilingual website copy in English and Portuguese");
  // The longest label a visitor or the assistant may give still takes it, within what the
  // arbiter takes; a longer list of languages takes the last words' place.
  const longest = "Bakery homepage, menus and allergen copy";
  assert.equal(longest.length, Packages.MAX_LABEL);
  for (const names of [["English"], ["English", "Portuguese"], ["English", "French", "German", "Spanish"]]) {
    const label = AskedLanguage.label(longest, names);
    assert.ok(label.endsWith(Languages.tail(names)), label);
    assert.equal(Packages.labelProblem(label, "Copywriting"), null, label);
    assert.ok(SettleTerms.isLabel(label), label);
  }
  assert.equal(AskedLanguage.label(longest, ["English", "French", "German", "Spanish"]), "Bakery homepage in English, French, German and Spanish");
  // The language is not counted in the label's two limits, and nothing else gets past them.
  assert.match(Packages.labelProblem("The bakery pages we want written now in English", "Copywriting"), /40 characters and 6 words/);
  assert.match(Packages.labelProblem(`${"W".repeat(Packages.MAX_LABEL + 1)} in English`, "Copywriting"), /40 characters and 6 words/);
});

test("copy and a translation share the two languages of one request, and neither is asked for both", async () => {
  const porto = "I run a small gym in Porto and need a one-page site, English and Portuguese if possible, by the end of January.";
  // The labels the real splitter wrote for it in seven runs of 12/25, and how they read on the board.
  for (const [written, wanted = written] of [
    [["One-page gym site copy (English)", "One-page gym site in Portuguese"]],
    [["One-page gym site copy in English", "Gym page copy in Portuguese"]],
    [["Gym one-page site English copy", "Portuguese site copy translation"]],
    [["Gym one-page English copy", "Gym one-page Portuguese copy"]],
    [["One-page gym site copy", "Portuguese version of page copy"], ["One-page gym site copy in English", "Portuguese version of page copy"]],
    [["Gym one-page site English copy", "Gym site Portuguese translation"]],
    [["Gym one-page English copy", "Gym page copy into Portuguese"]],
    // Neither says which is whose: the copy is in the language named first. And the other way round.
    [["Gym site copy", "Gym site translation"], ["Gym site copy in English", "Gym site translation in Portuguese"]],
    [["Gym site copy (Portuguese)", "Gym site translation"], ["Gym site copy (Portuguese)", "Gym site translation in English"]],
    [["Gym site copy", "Gym site copy into English"], ["Gym site copy in Portuguese", "Gym site copy into English"]],
    // The request says "one-page site"; their labels name it otherwise, or not at all.
    ...[["Website copy", "Website translation"], ["Page copy", "Page translation"], ["Website text", "Website text translation"], ["Gym copy", "Translation"], ["Copywriting", "Translation"]]
      .map(([first, second]) => [[first, second], [`${first} in English`, `${second} in Portuguese`]]),
    [["Website copy (Portuguese)", "Website translation"], ["Website copy (Portuguese)", "Website translation in English"]],
    [["Website copy", "Website translation (EN)"], ["Website copy in Portuguese", "Website translation (EN)"]],
    [["Website copy", "Website translation from Portuguese"], ["Website copy in Portuguese", "Website translation from Portuguese in English"]],
    // A label the splitter wrote with both is left as it is.
    [["Website copy in English and Portuguese", "Website translation"], ["Website copy in English and Portuguese", "Website translation in Portuguese"]],
  ]) {
    const [first, second] = written;
    assert.deepEqual((await board([porto], [...PAGE, copy(first), translation(second)])).slice(2), wanted, first);
    for (const [at, kind] of [[2, "copy"], [3, "translation"]]) {
      // Aiko writes and translates into Japanese only, and her site refuses each, but for two: a
      // translation's "Portuguese copy" may be what it is from, so there it is her agent who judges.
      const open = ["Portuguese site copy translation", "Gym one-page Portuguese copy"].includes(labels()[at]);
      assert.equal(MemberRules.languageRule(AIKO, AIKO.packages.find((item) => item.id === kind), labels()[at]) === null, open, labels()[at]);
    }
    // The end of a turn, and the same list recorded again, change nothing more.
    App.page.endTurn();
    assert.deepEqual(labels().slice(2), wanted);
    await DeskHarness.call("set_work_packages", {packages: [...PAGE, copy(first), translation(second)]});
    assert.deepEqual(labels().slice(2), wanted);
  }
  // Copy with no translation beside it is in both, until a translation is added on the page.
  assert.equal((await board([porto], [...PAGE, copy("Gym site copy")]))[2], "Gym site copy in English and Portuguese");
  assert.equal(App.page.savePackage(translation("Gym site translation")).ok, true);
  assert.deepEqual(labels().slice(2), ["Gym site copy in English", "Gym site translation in Portuguese"]);
  assert.equal((await board([porto], [...PAGE, copy("Website copy")]))[2], "Website copy in English and Portuguese");
  assert.equal(App.page.savePackage(translation("Website translation")).ok, true);
  assert.deepEqual(labels().slice(2), ["Website copy in English", "Website translation in Portuguese"]);
  // A translation into a language of its own takes no share.
  assert.deepEqual((await board(["A website for my gym in English and Portuguese, and our menu translated into French."], [...PAGE, copy("Website copy"), translation("Menu translation")])).slice(2),
    ["Website copy in English and Portuguese", "Menu translation in French"]);
  const three = await board(["A website for my gym, in English, French and German."], [...PAGE, copy("Website copy"), translation("Website translation")]);
  assert.deepEqual(three.slice(2), ["Website copy in English", "Website translation in French and German"]);
});

test("an English site: every member asked about the words is asked for English", async () => {
  assert.deepEqual(await board([ENGLISH], [...PAGE, copy("Menu and opening hours copy")]), ["Website design", "Website build", "Menu and opening hours copy in English"]);
  assert.equal(App.page.requestTextFor("copy"), "Can you take a small copy package (Menu and opening hours copy in English) due 2027-01-21?");
  App.page.findCandidates();
  const about = App.page.getState().toAsk.filter((entry) => /copy/.test(entry.requestText));
  assert.ok(about.length > 0);
  for (const entry of about) {
    assert.match(entry.requestText, /\(Menu and opening hours copy in English\)/);
  }
  // What the assistant is given back, and what the arbiter is sent, say it too.
  assert.match(App.page.summary(), /Menu and opening hours copy in English/);
  assert.ok(SettleTerms.isLabel(labels()[2]));
});

test("a language two pieces share does not hide the one that is not on the board", async () => {
  await board(["A website for my bakery, and text for our menu, all in English."]);
  const list = [...PAGE, copy("Website copy")];
  const {result} = await DeskHarness.call("set_work_packages", {packages: list, leftOut: [{words: "text for our menu", kind: "copy"}]});
  assert.equal(result.ok, true, result.reason);
  assert.equal(labels()[2], "Website copy in English");
  assert.match(result.summary, /Not on the board: “text for our menu”/);
  assert.equal(Packages.namesPiece("Website copy in English", "our menu in English", []), false);
  assert.equal(Packages.namesPiece("Menu in English", "our menu in English", []), true);
  assert.equal(Packages.namesPiece("Menu in Japanese", "Menu in French", ["Menu in Japanese"]), false);
});

test("no language named: none on the label, and the member's agent has her rule to answer from", async () => {
  assert.deepEqual(await board(["A pricing page for our SaaS, ready in two weeks."], [...PAGE, copy("Pricing page copy")]), ["Website design", "Website build", "Pricing page copy"]);
  assert.ok(MemberRules.profile(AIKO, "http://aiko.test/", Date.parse("2026-12-24T03:00:00Z")).workingRules.includes(RULE));
});

test("a language said later takes the place of one said before, on the label the board holds", async () => {
  assert.deepEqual(await board(["A website for my bakery."], [...PAGE, copy("Website copy")]), ["Website design", "Website build", "Website copy"]);
  VisitorWords.heard("In English, please.");
  App.page.endTurn();
  assert.equal(labels()[2], "Website copy in English");
  VisitorWords.heard("Sorry, in French.");
  App.page.endTurn();
  assert.equal(labels()[2], "Website copy in French");
  // Changed in the request on the page: the latest thing they said.
  App.page.requestField.value = "A website for my bakery, in German.";
  App.page.onRequestChange();
  assert.equal(labels()[2], "Website copy in German");
  // A typo put right there loses nothing said in the chat, and words taken out are out.
  await board(["A webste for my bakery."], [...PAGE, copy("Website copy")]);
  VisitorWords.heard("In English, please.");
  App.page.endTurn();
  App.page.requestField.value = "A website for my bakery.";
  App.page.onRequestChange();
  assert.equal(labels()[2], "Website copy in English");
  await board(["A website for my bakery in English."], [...PAGE, copy("Website copy")]);
  App.page.requestField.value = "A website for my bakery.";
  App.page.onRequestChange();
  assert.equal(labels()[2], "Website copy");
  // However long the chat goes on, the request's own language stays.
  await board(["A website for my bakery in English."], [...PAGE, copy("Website copy")]);
  for (let count = 0; count < 2 * AskedLanguage.MAX_TEXTS; count += 1) {
    VisitorWords.heard("And another thing.");
    App.page.endTurn();
  }
  assert.equal(labels()[2], "Website copy in English");
  // Another request starts over.
  await board(["A website for my bakery in English."], [...PAGE, copy("Website copy")]);
  VisitorWords.heard("Now something else: a website for my hotel.");
  await DeskHarness.call("set_request", {request: "Now something else: a website for my hotel."});
  await DeskHarness.call("set_work_packages", {packages: [...PAGE, copy("Hotel website copy")]});
  assert.equal(labels()[2], "Hotel website copy");
});

test("the page's own form adds the language to a new package, and an edit of the visitor's stands", async () => {
  await board([ENGLISH]);
  App.page.setWorkPackages(PAGE);
  assert.equal(App.page.savePackage(copy("")).ok, true);
  assert.equal(labels()[2], "Copywriting in English");
  assert.equal(App.page.savePackage(copy("Menu text"), "copy").ok, true);
  assert.equal(labels()[2], "Menu text");
  VisitorWords.heard("Thanks, go on.");
  App.page.endTurn();
  assert.equal(labels()[2], "Menu text");
  VisitorWords.heard("Make it all in French.");
  App.page.endTurn();
  assert.equal(labels()[2], "Menu text in French");
});

test("once a card asks for a language, naming one is an answer, however it is put", () => {
  const asked = {label: "Menu and opening hours copy", language: "Japanese", others: ["Website design", "Website build", "Bakery logo"]};
  const reply = (text, label = asked.label) => AskedLanguage.reply(text, "copy", {...asked, label: label}).join(" + ");
  const english = ["In English, please.", "English", "english pls", "Write it in English, please.", "Please write it in English.", "Make it English.", "I want English.", "I'd like English", "Use English instead",
    "Change it to English", "Switch to English please", "Not Japanese, English.", "English, not Japanese", "No, English", "For English, please", "I said English", "Another language: English", "It must be English", "it should be English",
    "Ask again in English", "Ask for English", "Let's go with English", "Say it in English", "the copy: English", "It must be readable in English", "I want visitors to read it in English", "the site is for tourists, so English",
    "What about English?", "Is English possible?", "Does Aiko do English?", "Translate it from Japanese to English", "I can't read Japanese, English please", "Why Japanese? My bakery is in Lisbon. English please", "I do not want Japanese but English",
    "does she write English", "Can Aiko write in English?", "english thx", "Everything in English except the logo", "English of course!", "The menu must be English", "English. If not, Portuguese.", "English. My customers are Portuguese.", "Our customers are English"];
  for (const label of [asked.label, "Website copy", "Menu and opening hours copy in Portuguese"]) {
    for (const text of english) {
      assert.equal(reply(text, label), "English", `${label}: ${text}`);
    }
  }
  // Two are both what the visitor wants; "or" leaves the choice, so the first is taken.
  for (const [text, names] of [["we need Portuguese actually", "Portuguese"], ["in our language, Portuguese", "Portuguese"], ["We're a Portuguese bakery, so Portuguese", "Portuguese"], ["English and Portuguese if possible", "English + Portuguese"], ["Both English and Portuguese", "English + Portuguese"],
    ["English, and Portuguese if possible", "English + Portuguese"], ["English. And Portuguese too.", "English + Portuguese"], ["both Japanese and English", "Japanese + English"], ["English or Portuguese", "English"],
    ["The menu in French, the logo in English", "French"]]) {
    assert.equal(reply(text), names, text);
  }
  // A language named for something else, or the card's own again, is no answer.
  for (const text of ["Japanese is fine", "Does it have to be Japanese?", "Why is it in Japanese?", "I can't read Japanese", "Not in English or French", "Is Aiko English?", "Do you speak English?", "I'm Portuguese", "We sell French pastries",
    "It's a Danish furniture shop", "The logo should be in English", "Make the logo text English", "Add an English explainer video", "We already have the English text", "the English text is ready", "how much is English?", "The English copy is done already.", "I'll send you my English text", "Also add an English version of the FAQ", "Ask them again", "yes"]) {
    assert.equal(reply(text), "", text);
  }
  // With no card asking, such words are read as they were: only the plain ways to say it.
  assert.deepEqual(AskedLanguage.answered("Make it English.", {}), "Make it English.");
  assert.deepEqual(AskedLanguage.read("copy", asked.label, ["A page", "We sell English muffins, write that."]), []);
  assert.deepEqual(AskedLanguage.read("copy", asked.label, ["Why is it in Japanese?"]), []);
});

test("an answer to the card changes that package's label, until a later word or another request", async () => {
  const request = "A one-page website for my bakery in Lisbon with a menu and opening hours.";
  const start = () => board([request], [...PAGE, copy("Menu and opening hours copy"), translation("Allergen list")]);
  const say = (text) => {
    VisitorWords.heard(text);
    App.page.endTurn();
    return labels().slice(2);
  };
  const plain = ["Menu and opening hours copy", "Allergen list"];
  await start();
  assert.deepEqual(say("Make it English."), plain, "No card asks yet.");
  await start();
  const before = App.page.round;
  // Aiko took the copy in her one language: her card asks.
  App.page.round = {members: [{wordsIn: new Map([["copy", {language: "Japanese"}]])}, {}]};
  App.page.renderRound = () => {};
  try {
    assert.deepEqual(App.page.languageAsked(), {copy: {label: plain[0], language: "Japanese", others: ["Website design", "Website build", plain[1]]}});
    assert.deepEqual(say("Write it like a baker talks."), plain);
    assert.deepEqual(say("Make it English."), ["Menu and opening hours copy in English", "Allergen list"], "Only the package the card spoke of.");
    assert.deepEqual(say("Thanks!"), ["Menu and opening hours copy in English", "Allergen list"]);
    assert.deepEqual(say("we need Portuguese actually"), ["Menu and opening hours copy in Portuguese", "Allergen list"]);
    assert.deepEqual(say("In French, please."), ["Menu and opening hours copy in French", "Allergen list"]);
    assert.deepEqual(say("English and Portuguese if possible"), ["Menu and opening hours copy in English and Portuguese", "Allergen list"]);
    // The assistant may record the request with the answer in it, and the packages again.
    await DeskHarness.call("set_request", {request: `${request} Make it English.`});
    await DeskHarness.call("set_work_packages", {packages: [...PAGE, copy("Menu and opening hours copy"), translation("Allergen list")]});
    assert.equal(labels()[2], "Menu and opening hours copy in English");
    // The next round asks everyone about the label as it is now, and no card asks any more.
    App.page.round = null;
    assert.deepEqual(say("I'd like English breakfast on it"), ["Menu and opening hours copy in English", "Allergen list"]);
    assert.equal(say("Actually, in French.")[0], "Menu and opening hours copy in French");
  } finally {
    delete App.page.renderRound;
    App.page.round = before;
  }
});

test("the demonstration request: its labels and sentences are as they were", async () => {
  const four = [
    {kind: "design", size: "standard", label: "Landing page design"},
    {kind: "frontend", size: "standard", label: "Landing page build"},
    copy("Japanese landing page copy", {size: "standard"}),
    translation("Privacy notice in Japanese"),
  ];
  assert.deepEqual(await board([DEMO], four), four.map((item) => item.label));
  assert.equal(RequestText.forPackages(App.page.packages.slice(2), "2027-01-14"), "Can you take these, due 2027-01-14: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?");
  // Half of the real runs of it had the copy without its language: it has it now.
  four[2].label = "Landing page copy";
  assert.equal((await board([DEMO], four))[2], "Landing page copy in Japanese");
});

test("the design and the build name no language of the words, and keep one that is something else", async () => {
  const PORTO = "I run a small gym in Porto and need a one-page site, English and Portuguese if possible, by the end of January.";
  const page = (design, build) => [{kind: "design", size: "standard", label: design}, {kind: "frontend", size: "standard", label: build}];
  // Labels the real splitter wrote for the demonstration request on 12/25.
  const demo = [...page("Japanese landing page design", "Japanese landing page build"), copy("Japanese landing page copy"), translation("Privacy notice in Japanese")];
  assert.deepEqual(await board([DEMO], demo), ["Landing page design", "Landing page build", "Japanese landing page copy", "Privacy notice in Japanese"]);
  assert.equal(App.page.requestTextFor("design"), "Can you take a standard design package (Landing page design) due 2027-01-21?");
  // The end of a turn, and the same list recorded again, change nothing more.
  App.page.endTurn();
  assert.equal(labels()[0], "Landing page design");
  await DeskHarness.call("set_work_packages", {packages: demo});
  assert.equal(labels()[0], "Landing page design");

  // {request, the words' packages, labels as written, labels on the board where they differ}
  const french = [copy("Website copy")];
  for (const [request, words, written, wanted = written] of [
    [PORTO, [copy("Gym site copy (English)"), translation("Gym site copy in Portuguese")], ["English gym site design", "Gym one-page English site build"], ["Gym site design", "Gym one-page site build"]],
    [DEMO, demo.slice(2), ["Landing page design in Japanese", "Landing page build (Japanese)"], ["Landing page design", "Landing page build"]],
    [DEMO, demo.slice(2), ["Japanese app landing page design", "Japanese-language landing page build"], ["App landing page design", "Landing page build"]],
    ["A website in Thai for my massage studio.", [copy("Website copy")], ["Thai massage studio website design", "Thai website build"], ["Massage studio website design", "Website build"]],
    // Who or what the work is for, whatever language it is in.
    ["A site for our French bakery, in English.", french, ["French bakery site design", "French bakery site build"]],
    ["A site for our French bakery, in French.", french, ["French bakery site design", "French bakery site build in French"], ["French bakery site design", "French bakery site build"]],
    ["A site for our French and Italian bakery, in French.", french, ["French bakery site design", "Italian bakery site build"]],
    ["A site for our restaurant in Japanese. We cook Japanese food.", french, ["Japanese restaurant site design", "Japanese restaurant site build"]],
    ["A website for my Thai massage studio, in English.", french, ["Thai massage studio website", "Thai massage studio website build"]],
    ["A site for learning English, in English.", french, ["English learning site design", "English learning site build"]],
    ["A site for our French customers.", french, ["French customers site design", "French customers site build"]],
    // No page or site word after it, two languages, or one nobody asked for.
    [DEMO, demo.slice(2), ["Japanese design", "English landing page build"]],
    [PORTO, [copy("Gym site copy")], ["English and Portuguese gym site design", "English/Portuguese site build"]],
    [PORTO, [copy("Gym site copy")], ["Gym site design in English and Portuguese", "English-Portuguese site build"]],
    // The visitor's own words.
    ["Japanese landing page design and build, with the copy in Japanese.", [copy("Landing page copy")], ["Japanese landing page design", "Landing page build"]],
  ]) {
    assert.deepEqual((await board([request], [...page(...written), ...words])).slice(0, 2), wanted, `${request} ${written}`);
  }
  // With no copy and no translation on the list, only the page's own label says the language.
  const own = "Design and build a landing page in Japanese. We already have the copy.";
  assert.deepEqual(await board([own], page("Japanese landing page design", "Japanese landing page build")), ["Japanese landing page design", "Japanese landing page build"]);
  // Any other kind is left alone.
  const language = new AskedLanguage();
  language.texts = [DEMO];
  const logo = {kind: "logo", size: "small", label: "Japanese website logo"};
  assert.deepEqual(language.take([logo, ...demo.slice(1)]).map((item) => item.label), ["Japanese website logo", "Landing page build", "Japanese landing page copy", "Privacy notice in Japanese"]);
});

test("a language is not cut out of a longer name or a pair: such a label stays as written", async () => {
  // The first five are QA's (gate 13).
  for (const [request, written, wanted = written] of [
    ["A website in Simplified Chinese for our tea shop.", ["Simplified Chinese website design", "Simplified Chinese website build"]],
    ["A website in Traditional Chinese for our tea shop.", ["Traditional Chinese website design", "Traditional Chinese website build"]],
    ["A landing page in Brazilian Portuguese for our cafe.", ["Brazilian Portuguese landing page design", "Brazilian Portuguese landing page build"]],
    ["A website in American English for our shop.", ["American English website design", "American English website build"]],
    ["A website in English and Japanese for our ryokan.", ["English Japanese website design", "Bilingual English Japanese website build"]],
    // The splitter's own word, the name the other way round, in brackets, and one Languages does not know.
    ["A website in Chinese for our tea shop.", ["Simplified Chinese website design", "Chinese Simplified website build"]],
    ["A website in Chinese for our tea shop.", ["Chinese website design (Simplified)", "Simplified (Chinese) website build"]],
    ["A website in Portuguese for our cafe.", ["Portuguese website design (Brazil)", "Brazilian one-page Portuguese site build"]],
    ["A website in English for our American diner.", ["American English website design", "American (English) website build"]],
    ["A website in English and Khmer for our cafe.", ["English Khmer website design", "Khmer English website build"]],
    ["A site in English for my lessons in English.", ["Site design for lessons in English", "Site build for English lessons"]],
    // What is left is the visitor's own, said apart from the language, or only says what the work is.
    ["A website in Chinese for our tea shop.", ["Chinese tea shop website design", "Website build (Chinese)"], ["Tea shop website design", "Website build"]],
    ["A website in Portuguese for our cafe.", ["One-page Portuguese cafe site design", "Portuguese responsive website build"], ["One-page cafe site design", "Responsive website build"]],
  ]) {
    const list = [{kind: "design", size: "standard", label: written[0]}, {kind: "frontend", size: "standard", label: written[1]}, copy("Website copy")];
    assert.deepEqual((await board([request], list)).slice(0, 2), wanted, `${request} ${written}`);
  }
  // One character too long for the board, so read here alone.
  const both = "Bilingual English Japanese website design";
  assert.equal(AskedLanguage.pageLabel(both, ["English", "Japanese"], ["A website in English and Japanese for our ryokan."]), both);
});

test("a design label the visitor wrote on the page, or a recording's, keeps its language", async () => {
  const design = {kind: "design", size: "standard", label: "Japanese landing page design"};
  const list = [design, {kind: "frontend", size: "standard", label: "Japanese landing page build"}, copy("Japanese landing page copy"), translation("Privacy notice in Japanese")];
  await board([DEMO], list);
  assert.equal(App.page.savePackage(design, "design").ok, true);
  assert.equal(labels()[0], "Japanese landing page design");
  // The assistant records the board's list again, with the visitor's label: it stays theirs.
  App.page.endTurn();
  await DeskHarness.call("set_work_packages", {packages: list});
  assert.deepEqual(labels(), ["Japanese landing page design", "Landing page build", "Japanese landing page copy", "Privacy notice in Japanese"]);
  // A recorded run's packages are the recording's.
  await board([DEMO]);
  App.page.language = new AskedLanguage();
  App.page.language.hear(DEMO);
  try {
    App.page.replay = {recordedOn: "2026-12-25", model: "test", deadline: "2027-01-22", log: []};
    assert.equal(App.page.recordWorkPackages(list).ok, true);
    assert.deepEqual(labels(), list.map((item) => item.label));
  } finally {
    App.page.replay = null;
    App.page.language = new AskedLanguage();
  }
});

test("Aiko's site refuses copy in any other language by her rule, whatever her agent says", async () => {
  assert.ok(AIKO.workingRules.includes(RULE));
  const entry = AIKO.labelRules.find((item) => item.rule === RULE);
  assert.deepEqual(entry.kinds, ["copy"]);
  // Every language the desk can put on a label is in her list, but Japanese.
  for (const name of Languages.NAMES) {
    const hit = MemberRules.labelRule(AIKO, "copy", `Website copy${Languages.tail([name])}`);
    assert.equal(hit && hit.rule, name === "Japanese" ? null : RULE, name);
  }
  assert.equal(MemberRules.labelRule(AIKO, "copy", "Website copy in Japanese and English").rule, RULE);
  assert.equal(MemberRules.labelRule(AIKO, "copy", "English website copy").rule, RULE);
  for (const label of ["Japanese landing page copy", "Landing page copy in Japanese", "Thai restaurant copy in Japanese", "Pricing page copy"]) {
    assert.equal(MemberRules.labelRule(AIKO, "copy", label), null, label);
  }
  // A round: her agent takes the English copy, as it did on production, and it is not hers.
  const item = {kind: "copy", size: "small", label: "Menu and opening hours copy in English", follows: null};
  const now = Date.parse("2026-12-24T03:00:00Z");
  const quoted = MemberRules.quote(AIKO, {packageId: "copy", size: "small", deadline: "2027-01-21"}, now);
  const round = new MemberRound({
    id: 1, scope: "", packages: [item], deadline: "2027-01-21", today: "2026-12-24",
    members: [{handle: "aiko", name: AIKO.name, sample: true, siteAddress: "aiko.test", siteUrl: "http://aiko.test/", networkUrl: "http://aiko.test/aiko_agent", packages: ["copy"], requestText: RequestText.build(item, "2027-01-21")}],
  });
  await round.run({
    ask: (list) => list.map(() => Promise.resolve({ok: true, text: `TAKES: copy\nDECLINES: none\nCONDITIONS: none\nMenu and opening hours copy fits Japanese copywriting. ${quoted.priceDisplay}, done ${quoted.earliestFinish.date}.`})),
    read: async (member, name, args) => ({
      ok: true,
      result: JSON.parse(JSON.stringify(name === "get_profile" ? MemberRules.profile(AIKO, member.siteUrl, now) : MemberRules.quote(AIKO, args, now))),
    }),
  }, () => {});
  const [state] = round.state().answers;
  assert.deepEqual(state.takes, []);
  assert.deepEqual(state.declines, [{kind: "copy", label: item.label, siteRule: RULE, decidedBy: "site", rules: [RULE]}]);
  assert.ok(DeskHarness.allTexts(App.answerCard(state)).some((text) => text.includes(RULE)));
});
