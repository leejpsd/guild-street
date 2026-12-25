// The board after the members answered and a package changed (js/board.js changesSinceAsked(),
// renderAskAgain()): "Write it in English, please." makes the copy another package, and what Aiko
// took was the old one. The page says so where the visitor is looking, with the approval's own
// button right there, and shows the answers as answers to the earlier question.
// Where the approval stands on the page is seen in a browser only: the stand-in page has no tree.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, PAGE_HTML } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
import { MemberRules } from "../js/member-rules.js";
import { VisitorWords } from "../js/visitor-words.js";

const $ = (id) => document.getElementById(id);
const NOW = "2026-12-24T12:00:00";
const RULE = "I write copy in Japanese only.";
const REQUEST = "A one-page site design and the menu and opening hours copy for my bakery, by January 21.";
const DESIGN = {kind: "design", size: "small", label: "One-page site design"};
const COPY = {kind: "copy", size: "small", label: "Menu and opening hours copy"};
const data = Object.fromEntries(["mina", "aiko"].map((handle) => [handle, JSON.parse(readFileSync(new URL(`../../../members/data/${handle}.json`, import.meta.url), "utf8"))]));
const quote = (handle, args) => MemberRules.quote(data[handle], args, Date.parse(NOW));
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Their agent takes what it is asked about, at their site's own figures. */
const calls = {
  problem: () => null,
  forget: () => {},
  ask: (list) => list.map((member) => {
    const kinds = App.page.round.memberOf(member.handle).packages;
    const figures = kinds.map((kind) => quote(member.handle, {packageId: kind, size: "small", deadline: App.page.deadline}));
    return Promise.resolve({ok: true, text: `TAKES: ${kinds.join(", ")}\nDECLINES: none\nCONDITIONS: none\n${figures.map((each) => `${each.priceDisplay}, done ${each.earliestFinish.date}`).join("; ")}.`});
  }),
  read: async (member, name, args) => ({
    ok: true,
    result: plain(name === "get_profile" ? MemberRules.profile(data[member.handle], member.siteUrl, Date.parse(NOW)) : quote(member.handle, args)),
  }),
};

/** The board with both packages asked about and answered. */
async function answered() {
  App.fixedNow = NOW;
  App.page.replay = null;
  App.page.editingRequest = false;
  App.page.round = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  App.page.language = new AskedLanguage();
  VisitorWords.heard(REQUEST);
  await DeskHarness.call("set_request", {request: REQUEST});
  assert.equal((await DeskHarness.call("set_work_packages", {packages: [DESIGN, COPY]})).result.ok, true);
  App.page.calls = calls;
  App.page.findCandidates();
  App.page.selected = [{handle: "mina", kinds: ["design"]}, {handle: "aiko", kinds: ["copy"]}];
  App.page.renderAsk();
  assert.equal(App.page.askSelected().ok, true);
  await App.page.finished;
}

const tabs = () => $("quest-tabs").children.map((slip) => [slip.getAttribute("data-state"), ...slip.children.map((part) => part.textContent)]);
const cards = () => $("answer-list").children.map((item) => DeskHarness.allTexts(item).join(" | "));

test.after(() => {
  App.page.calls = null;
  App.page.round = null;
  App.page.replay = null;
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.fixedNow = null;
});

test("a package that changed after the answers is not shown as taken, and must be asked about again", async () => {
  await answered();
  assert.deepEqual(tabs(), [["taken", DESIGN.label, "Mina takes it"], ["taken", COPY.label, "Aiko takes it"]]);
  assert.deepEqual([App.page.changesSinceAsked(), $("ask-changed").hidden, $("chat-ask-again").hidden], [null, true, true]);
  assert.deepEqual([$("answers-heading").textContent, $("ask-heading").textContent], ["Answers", "Who will be asked"]);
  assert.ok(cards()[1].includes(App.OTHER_LANGUAGE), cards()[1]);

  VisitorWords.heard("Write it in English, please.");
  App.page.endTurn();
  const english = `${COPY.label} in English`;
  assert.deepEqual(tabs(), [["taken", DESIGN.label, "Mina takes it"], ["changed", english, "Changed since the answers"]]);
  assert.deepEqual(App.page.changesSinceAsked().kinds, ["copy"]);
  assert.equal($("ask-heading").textContent, "Ask again");
  assert.equal($("ask-changed").hidden, false);
  assert.equal($("ask-changed").textContent, `“${COPY.label}” is now “${english}”. The members have not been asked about that.`);
  assert.equal($("chat-ask-again").hidden, false);
  // The approval is the one there is: the same button, with each sentence as it would go.
  assert.deepEqual([$("ask-button").textContent, $("ask-button").disabled], ["Ask 2 agents", false]);
  assert.ok($("ask-list").children.some((item) => DeskHarness.allTexts(item).some((text) => text.includes(english))));
  assert.equal($("ask-why").textContent, App.EARLIER.why);
  // The old answers are answers to the old question.
  assert.equal($("answers-heading").textContent, "Earlier answers");
  assert.ok($("answers-status").textContent.endsWith("They answer what was asked before the board changed."));
  assert.ok(!cards()[0].includes("Answered the earlier question"), cards()[0]);
  assert.ok(cards()[1].includes("Answered the earlier question") && cards()[1].includes(COPY.label), cards()[1]);
  assert.ok(!cards()[1].includes(App.OTHER_LANGUAGE), "It says to do what they just did.");

  // Asked again: her site's rule answers, and nothing speaks of the earlier question any more.
  $("ask-button").dispatch("click");
  assert.deepEqual([$("ask-changed").hidden, $("chat-ask-again").hidden, $("ask-heading").textContent], [true, true, "Who will be asked"]);
  await App.page.finished;
  assert.deepEqual(tabs(), [["taken", DESIGN.label, "Mina takes it"], ["nobody", english, "Nobody took it."]]);
  assert.equal($("answers-heading").textContent, "Answers");
  assert.ok(cards()[1].includes(RULE), cards()[1]);
});

test("what changed is said for a date, a new package and one taken off, and goes when it is put back", async () => {
  await answered();
  App.page.setDeadline("2027-01-28");
  assert.deepEqual(App.page.changesSinceAsked(), {kinds: ["design", "copy"], text: "The deadline is now Thu, Jan 28, 2027."});
  assert.deepEqual(tabs().map((tab) => tab[0]), ["changed", "changed"]);
  App.page.setDeadline("2027-01-21");
  assert.equal(App.page.changesSinceAsked(), null);
  assert.deepEqual([$("ask-changed").hidden, $("ask-changed").textContent, $("answers-heading").textContent], [true, "", "Answers"]);
  const packages = App.page.packages;
  App.page.packages = [{...packages[0], size: "standard"}, {kind: "logo", size: "small", label: "Bakery logo", follows: null}];
  assert.deepEqual(App.page.changesSinceAsked(), {kinds: ["design", "logo"], text: `“${COPY.label}” is off the board. “${DESIGN.label}” is now a standard package. “Bakery logo” is new.`});
  App.page.packages = packages;
});

/** Whom the button would ask now, and about what: [name, "design + logo"], from the sentences shown. */
const asks = () => App.page.toAskState().map((entry) => [entry.handle, entry.packages.join(" + ")]);
const sentences = () => $("ask-list").children.flatMap((item) => DeskHarness.allTexts(item)).filter((text) => text.startsWith("Can you take")).join(" ");
const LOGO = {kind: "logo", size: "small", label: "Bakery logo"};
const TRANSLATION = {kind: "translation", size: "small", label: "Allergen list in Japanese"};
const NOT_ASKED = "The members have not been asked about that.";

test("the button asks about every package the panel names: one added, changed, or both at once", async () => {
  await answered();
  assert.equal(App.page.savePackage(LOGO).ok, true);
  assert.equal($("ask-changed").textContent, `“Bakery logo” is new. ${NOT_ASKED}`);
  assert.deepEqual(asks(), [["mina", "design + logo"], ["aiko", "copy"]]);
  assert.match(sentences(), /small logo \(Bakery logo\)/);
  // The new package has its members under "Change who is asked" too.
  assert.deepEqual(App.page.candidates.map((group) => group.kind).sort(), ["copy", "design", "logo"]);
  $("ask-button").dispatch("click");
  await App.page.finished;
  assert.deepEqual(App.page.round.members.map((member) => [member.handle, member.packages.join(" + ")]), [["mina", "design + logo"], ["aiko", "copy"]]);
  assert.deepEqual([$("ask-changed").hidden, tabs().find((tab) => tab[1] === "Bakery logo")], [true, ["taken", "Bakery logo", "Mina takes it"]]);

  // An addition together with a change, as the assistant records them: one list.
  await answered();
  assert.equal(App.page.setWorkPackages([{...DESIGN, size: "standard"}, COPY, TRANSLATION]).ok, true);
  assert.equal($("ask-changed").textContent, `“${DESIGN.label}” is now a standard package. “${TRANSLATION.label}” is new. ${NOT_ASKED}`);
  assert.deepEqual(asks(), [["mina", "design"], ["aiko", "copy + translation"]]);
  assert.match(sentences(), /standard design package/);

  // Another kind in a package's place is one package off and one new.
  await answered();
  assert.equal(App.page.savePackage(LOGO, "copy").ok, true);
  assert.equal($("ask-changed").textContent, `“${COPY.label}” is off the board. “Bakery logo” is new. ${NOT_ASKED}`);
  assert.deepEqual(asks(), [["mina", "design + logo"]]);
});

test("a package that only went off the board is not something to ask about: the panel says why to ask again", async () => {
  await answered();
  App.page.removePackage("copy");
  assert.equal($("ask-changed").textContent, `“${COPY.label}” is off the board. Ask again for teams without it.`);
  assert.deepEqual([asks(), $("ask-button").textContent], [[["mina", "design"]], "Ask 1 agent"]);
  await answered();
  App.page.savePackage(LOGO);
  $("ask-button").dispatch("click");
  await App.page.finished;
  App.page.setWorkPackages([DESIGN]);
  assert.equal($("ask-changed").textContent, `“${COPY.label}” is off the board. “Bakery logo” is off the board. Ask again for teams without them.`);
});

test("what nobody is ticked for is named, and what the visitor left unticked stays so", async () => {
  await answered();
  App.page.savePackage(LOGO);
  App.page.selectMember("mina", false, "logo");
  assert.deepEqual(asks(), [["mina", "design"], ["aiko", "copy"]]);
  assert.equal($("ask-changed").textContent, "“Bakery logo” is new. Nobody is ticked for “Bakery logo”, so nobody is asked about it: tick a member under “Change who is asked”.");
  // Another change does not tick it again, and the panel says which of the two is left out.
  App.page.savePackage({...COPY, label: "Menu copy"}, "copy");
  assert.deepEqual(asks(), [["mina", "design"], ["aiko", "copy"]]);
  assert.equal($("ask-changed").textContent, `“${COPY.label}” is now “Menu copy”. “Bakery logo” is new. ${NOT_ASKED} Nobody is ticked for “Bakery logo”, so nobody is asked about it: tick a member under “Change who is asked”.`);
  // Work no member offers.
  await answered();
  assert.equal(App.page.setWorkPackages([DESIGN, COPY, {kind: "illustration", size: "small", label: "Shop window drawing"}]).ok, true);
  assert.equal($("ask-changed").textContent, "“Shop window drawing” is new. No member here takes “Shop window drawing”, so nobody is asked about it.");
  assert.deepEqual(asks(), [["mina", "design"], ["aiko", "copy"]]);
});

test("while the members still answer, the panel says when the button works again", async () => {
  await answered();
  App.page.askSelected();
  App.page.savePackage(LOGO);
  assert.deepEqual([$("ask-button").disabled, $("ask-changed").textContent], [true, "“Bakery logo” is new. The members are still answering the earlier question; you can ask again when they are done."]);
  await App.page.finished;
  assert.deepEqual([$("ask-button").disabled, $("ask-changed").textContent], [false, `“Bakery logo” is new. ${NOT_ASKED}`]);
  assert.deepEqual(asks(), [["mina", "design + logo"], ["aiko", "copy"]]);
});

test("the panel is brought into the window only when it is not in it", () => {
  // [panel top, button bottom, "2. Members" top, window height] and where the page goes from y 1000.
  const place = (top, foot, heading, height) => App.panelPlace({top: top, foot: foot, heading: heading, inset: 0, height: height});
  assert.equal(place(142, 739, 100, 900), 0, "All of it is there: no jump.");
  assert.equal(place(658, 1233, 610, 900), 602, "Below the window: up, with its step's heading.");
  assert.equal(place(658, 1233, 610, 625), 654, "Too low a window for both: the panel's own top.");
  assert.equal(place(-300, 275, -350, 900), -358, "Above it: back down.");
  assert.equal(place(4, 886, -40, 844), 0, "Taller than the window, and its top is at the window's.");
  assert.equal(place(105, 983, 60, 844), 101);
});

test("on Teams the way back is one press; a recorded run has no second answer to offer", async () => {
  await answered();
  App.page.goToStep("teams");
  App.page.setDeadline("2027-01-28");
  const box = $("teams-next");
  assert.equal(box.hidden, false);
  const [text, actions] = box.children;
  assert.equal(text.textContent, "The deadline is now Thu, Jan 28, 2027.");
  assert.deepEqual(actions.children.map((button) => button.textContent), ["Go to Ask again"]);
  actions.children[0].dispatch("click");
  assert.equal(App.page.currentStep(), "members");
  App.page.goToStep("teams");
  $("go-ask-again").dispatch("click");
  assert.equal(App.page.currentStep(), "members");
  App.page.replay = {recordedOn: "2026-12-10", sentences: []};
  App.page.renderRound();
  assert.deepEqual([$("ask-changed").hidden, $("chat-ask-again").hidden, box.hidden], [true, true, true]);
  // The slip still does not say that they took what they were not asked about.
  assert.deepEqual(tabs().map((tab) => tab[0]), ["changed", "changed"]);
  App.page.replay = null;
});

test("the line beside the chat stands under it, outside what the chat draws itself", () => {
  const at = (text) => PAGE_HTML.indexOf(text);
  assert.ok(at('id="agent-app"') < at('id="chat-ask-again"') && at('id="chat-ask-again"') < at('id="model-in-use"'));
  assert.ok(at('id="ask-panel"') < at('id="ask-changed"') && at('id="ask-changed"') < at('id="ask-list"'));
});

test("beside the board, a change made in the chat takes the visitor to it only while they do not read there", async () => {
  await answered();
  const taken = [];
  App.page.revealAskAgain = () => taken.push("there");
  App.page.chatPlace = {isBeside: () => true, isWriting: () => false, reading: true};
  try {
    App.page.setDeadline("2027-01-28");
    await Promise.resolve();
    assert.equal($("chat-ask-again").hidden, false);
    assert.deepEqual(taken, [], "the card they read is pushed out of view");
    App.page.chatPlace.reading = false;
    App.page.setDeadline("2027-01-29");
    await Promise.resolve();
    assert.deepEqual(taken, ["there"]);
  } finally {
    delete App.page.revealAskAgain;
    App.page.chatPlace = null;
  }
});
