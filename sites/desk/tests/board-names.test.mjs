// One name for one package (12/25, on camera): the board takes the language of the words off the
// design's and the build's names (js/asked-language.js, take()), and the chat went on saying the
// names as they were sent. The action's result says which packages the board worded otherwise, last,
// and the chat's notice of the change names the packages as the board does once it has run.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { ActionNotice } from "../runtime/action-notice.js";
import { App, AssistantMount, DeskHarness, StubElement } from "./site_harness.mjs";
import { AskedLanguage } from "../js/asked-language.js";
import { VisitorWords } from "../js/visitor-words.js";

const DEMO = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";

/**
 * The split the model sent for the example on the live site.
 */
const SENT = [
  {kind: "design", size: "standard", label: "Japanese landing page design"},
  {kind: "frontend", size: "standard", label: "Japanese landing page build", follows: "design"},
  {kind: "copy", size: "standard", label: "Japanese landing page copy"},
  {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
];

const ON_BOARD = ["Landing page design", "Landing page build", "Japanese landing page copy", "Privacy notice in Japanese"];

/**
 * An empty board with the visitor's message heard and recorded as the request.
 */
async function board(message) {
  App.fixedNow = "2026-12-25T12:00:00";
  App.page.replay = null;
  App.page.editingRequest = false;
  App.page.language = new AskedLanguage();
  VisitorWords.clear();
  DeskHarness.clearBoard();
  App.page.setRequest("");
  App.page.leftOut = [];
  App.page.due = {said: null, byHand: false, days: [], heard: VisitorWords.count};
  VisitorWords.heard(message);
  DeskHarness.notices.length = 0;
  return (await DeskHarness.call("set_request", {request: message})).result;
}

/**
 * The words under the chat's notice of one write, before it runs and after.
 *
 * :param item: The write, as the runtime gives it to the notice.
 * :param receipt: The runtime's receipt.
 * :return: {before, after, exact}: the words, and the exact call's text after.
 */
function notice(item, receipt) {
  const msgs = new StubElement("div");
  let made = null;
  let parts = null;
  const engine = {
    onActionNotice: (write) => {
      made = ActionNotice.show(msgs, write);
      parts = made.element.children;
      const [title, said, exact] = parts;
      made.element.provide(".ns-action-notice-title", [title]);
      made.element.provide(".ns-action-notice-said", [said]);
      made.element.provide(".ns-action-notice-exact", [exact]);
      made.element.provide(".ns-action-notice-args", [exact.children[2]]);
      exact.provide("summary", [exact.children[0]]);
      return made;
    },
  };
  AssistantMount.plainNotices(engine);
  const shown = engine.onActionNotice(item);
  const before = parts[1].textContent;
  shown.done(receipt);
  return {before: before, after: parts[1].textContent, exact: parts[2].children[2].textContent};
}

test.after(async () => {
  await board("");
  VisitorWords.clear();
  App.fixedNow = null;
});

test("the example's result names the board's packages and ends with what was worded otherwise", async () => {
  await board(DEMO);
  const {result} = await DeskHarness.call("set_work_packages", {packages: SENT});
  assert.deepEqual(result.packages.map((item) => item.label), ON_BOARD);
  assert.match(result.summary, /^4 packages on the board: Landing page design, Landing page build, /);
  assert.equal(result.renamed, "The board worded some names its own way: the design package is “Landing page design” and the front-end development package is “Landing page build”. Use the board's names, not the earlier ones.");
  assert.equal(Object.keys(result).at(-1), "renamed");
  assert.doesNotMatch(JSON.stringify(result), /Japanese landing page (design|build)/);
});

test("a list the board takes as written says nothing about names", async () => {
  await board(DEMO);
  const list = SENT.map((item, at) => ({...item, label: ON_BOARD[at]}));
  const {result} = await DeskHarness.call("set_work_packages", {packages: list});
  assert.equal(Object.hasOwn(result, "renamed"), false);
  const [{item, receipt}] = DeskHarness.notices.slice(-1);
  const words = notice(item, receipt);
  assert.equal(words.after, words.before);
});

test("the chat's notice names the packages as the board does once the change has run", async () => {
  await board(DEMO);
  await DeskHarness.call("set_work_packages", {packages: SENT});
  const [{item, receipt}] = DeskHarness.notices.slice(-1);
  const words = notice(item, receipt);
  // Before it runs, the words are what is sent (spec 3.1).
  assert.match(words.before, /^Japanese landing page design \(standard\)\./);
  assert.equal(words.after, [
    "Landing page design (standard).",
    "Landing page build (front-end development, standard) after Landing page design.",
    "Japanese landing page copy (copywriting, standard).",
    "Privacy notice in Japanese (translation, small).",
    "The board reworded 2 names. The call below has them as sent.",
  ].join("\n"));
  assert.match(words.exact, /"Japanese landing page design"/);
});

test("a refused list keeps the words of what was sent", async () => {
  await board(DEMO);
  const list = [SENT[0]];
  const {result} = await DeskHarness.call("set_work_packages", {packages: list});
  assert.equal(result.ok, false);
  const [{item, receipt}] = DeskHarness.notices.slice(-1);
  const words = notice(item, receipt);
  assert.equal(words.after, words.before);
});

test("a package the board did not take is said so under the notice", () => {
  const item = {action: "set_work_packages", origin: "http://127.0.0.1:8080", effect: "write", arguments: {packages: SENT}};
  const taken = [0, 1, 3].map((at) => ({...SENT[at], label: ON_BOARD[at], follows: SENT[at].follows || null}));
  const words = notice(item, {status: "succeeded", result: {ok: true, packages: taken}});
  assert.doesNotMatch(words.after, /landing page copy/);
  assert.match(words.after, /\nThe board did not take the copywriting package\.\n/);
});

test("a language the visitor names later renames the copy, and the request's result says so", async () => {
  await board("A one-page website for my bakery in Lisbon, ready in four weeks.");
  const list = [
    {kind: "design", size: "small", label: "Website design"},
    {kind: "frontend", size: "small", label: "Website build"},
    {kind: "copy", size: "small", label: "Website copy"},
  ];
  assert.equal((await DeskHarness.call("set_work_packages", {packages: list})).result.ok, true);
  VisitorWords.heard("Please write it in French.");
  const {result} = await DeskHarness.call("set_request", {request: "A one-page website for my bakery in Lisbon, ready in four weeks."});
  const label = App.page.packages.find((item) => item.kind === "copy").label;
  assert.equal(label, "Website copy in French");
  assert.equal(result.renamed, `The board worded one name its own way: the copywriting package is “${label}”. Use the board's name, not the earlier one.`);
  assert.equal(Object.keys(result).at(-1), "renamed");
});
