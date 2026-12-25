// Two pieces of work of one kind: "Translate our app store page and our privacy notice from
// English to Japanese, done in three weeks." stalled the guildmaster (QA 12/24): the splitter
// was told to record nothing when a kind came twice, and the visitor was asked which document
// to keep. A board holds one package of each kind (planning/t41-repeated-kinds.md says what
// that would take to change), so the two are one package whose label names both, at once, and
// nothing is dropped without a word. The assistant's list goes through the page's action.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness } from "./site_harness.mjs";
import { Packages } from "../js/packages.js";

const REQUEST = "Translate our app store page and our privacy notice from English to Japanese, done in three weeks.";
const STORE = {kind: "translation", size: "standard", label: "App store page in Japanese"};
const NOTICE = {kind: "translation", size: "small", label: "Privacy notice in Japanese"};
const BOTH = {kind: "translation", size: "large", label: "Privacy notice and app store page"};

/**
 * An empty board with the request on it.
 */
function start() {
  DeskHarness.clearBoard();
  assert.equal(App.page.recordRequest({request: REQUEST}).ok, true);
}

/**
 * Record a list as the assistant does.
 *
 * :param packages: The packages.
 * :return: The action's result.
 */
const record = async (...packages) => (await DeskHarness.call("set_work_packages", {packages: packages})).result;
const note = () => (document.getElementById("packages-note").hidden ? "" : document.getElementById("packages-note-text").textContent);

test("the splitter is told to record both pieces as one package, not to record nothing and ask", async () => {
  const {network} = await DeskHarness.load();
  const scoper = network.getAgentSpec("scoper").instructions;
  assert.ok(!/record nothing/.test(scoper), "The splitter is still told to record nothing.");
  assert.match(scoper, /two pieces of one kind, such as two documents to translate, record one package for both: name both in its label/);
  assert.match(network.getAgentSpec("desk").instructions, /two pieces of one kind in one package, name both, and say that a member takes or declines that package whole/);
  // The label it gives as an example is one the board takes.
  assert.equal(Packages.labelProblem(/such as "(Privacy notice and [^"]+)"/.exec(scoper)[1], "Translation"), null);
});

test("two pieces of one kind are refused with what to do, and the one package for both then says so on the board", async () => {
  start();
  const refused = await record(STORE, NOTICE);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, `A board holds one Translation package, and this list has 2: “App store page in Japanese” and “Privacy notice in Japanese”. Make them one package, named in one label of at most 40 characters and 6 words. ${App.ONE_PACKAGE}`);
  // The limits are the ones the label is checked by, so the first retry can be right.
  assert.equal(Packages.LABEL_LIMIT, `${Packages.MAX_LABEL} characters and ${Packages.MAX_LABEL_WORDS} words`);
  // The language at a label's end is not counted: the board may put it there itself.
  assert.equal((await record({...BOTH, label: "Our app store page and privacy notice in Japanese"})).reason, `Keep the Translation package's label to ${Packages.LABEL_LIMIT}: members see it.`);
  assert.deepEqual(App.page.getState().packages, []);
  const taken = await record(BOTH);
  assert.equal(taken.ok, true);
  const said = "“App store page in Japanese” and “Privacy notice in Japanese” are one Translation package here: a board holds one of each kind. A member takes it or declines it whole.";
  assert.equal(taken.note, said);
  assert.equal(note(), said);
  // The next list is a new one: the note goes, and is not said of another.
  assert.equal((await record({...BOTH, size: "standard"})).note, undefined);
  assert.equal(note(), "");
  DeskHarness.clearBoard();
});

test("a piece the one package does not name is never dropped in silence", async () => {
  start();
  await record(STORE, NOTICE);
  assert.equal((await record(NOTICE)).ok, true);
  assert.equal(note(), "“App store page in Japanese” is not on the board: a board holds one Translation package. To ask for it too, press Edit on that package and name it in the label.");
  // For another request, it is no news.
  start();
  await record(STORE, NOTICE);
  App.page.recordRequest({request: "Translate our menu."});
  assert.equal((await record({...NOTICE, label: "Menu in Japanese"})).note, undefined);
  DeskHarness.clearBoard();
});

test("five packages with two of a kind may fit as four: the pieces come before the cap", async () => {
  DeskHarness.clearBoard();
  const page = [{kind: "design", size: "standard", label: "Page design"}, {kind: "frontend", size: "standard", label: "Page build"}, {kind: "copy", size: "standard", label: "Page words"}];
  assert.match((await record(...page, STORE, NOTICE)).reason, /^A board holds one Translation package, and this list has 2:/);
  assert.equal((await record(...page, BOTH)).ok, true);
  DeskHarness.clearBoard();
});

test("the page's own form never replaces a package by one the visitor meant to add", async () => {
  start();
  assert.equal(App.page.savePackage(NOTICE).ok, true);
  const refused = App.page.savePackage(STORE);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "The board has a Translation package, “Privacy notice in Japanese”, and holds one of each kind. Press Edit on it and name both pieces in its label.");
  assert.deepEqual(App.page.packages.map((item) => item.label), [NOTICE.label]);
  // The same package at another size, and an edit, change it as before.
  assert.equal(App.page.savePackage({...NOTICE, size: "large"}).ok, true);
  assert.equal(App.page.savePackage(BOTH, "translation").ok, true);
  assert.deepEqual(App.page.packages.map((item) => [item.label, item.size]), [[BOTH.label, "large"]]);
  DeskHarness.clearBoard();
});
