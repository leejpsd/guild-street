// "Keep this sheet" (js/keep-sheet.js): what the kept page says and what it leaves out, when there is
// one, and how it is given: as a file, or through the browser's print window, each by its own press.
// What it looks like on paper is checked in the browser (design/quest-board/p43-settle).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, PAGE_HTML, SettleStep, SettleTerms } from "./site_harness.mjs";
import { find, keys, named, signing, Visit } from "./settled_visit.mjs";
import { verifyReceipt } from "../js/verify-receipt.js";

const { KeepSheet } = await import("../js/keep-sheet.js");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CSS = read("../keep-sheet.css").replace(/\/\*[\s\S]*?\*\//g, "");
const CAP = 3800;

/** A node's words, as they are read. */
const words = (node) => [node.textContent, ...(node.children || []).map((child) => (typeof child === "string" ? child : words(child)))].filter(Boolean).join(" ");

/** The kept page as rows of words: each table row, each pair of a list, each paragraph. */
const lines = (article) => find(article, (node) => ["p", "tr", "h1"].includes(node.tag) || (node.tag === "div" && node.children[0]?.tag === "dt")).map(words);

/**
 * Settle and give what was kept.
 */
async function kept({cap = CAP, how = "", replay = null, choose = "tomas"} = {}) {
  const visit = new Visit({replay: replay});
  visit.board.choose(choose);
  const seen = await visit.settle(cap, how);
  return {visit: visit, seen: seen, ready: KeepSheet.ready, receipt: visit.step.answer.answer?.signed?.receipt};
}

test("the kept page says what the signed sheet says: who, how much, the terms, the work, the receipt and where to check it", async () => {
  const {visit, ready, receipt} = await kept();
  const page = lines(ready.article);
  const sheet = SettleTerms.sheet(receipt);
  assert.equal(page[1], "Deal");
  assert.equal(page[2], receipt.total.display);
  assert.ok(page.includes("Between the client, whom this sheet does not name, and Mina Park, Tomás Rivera and Aiko Tanaka."), page.join("\n"));
  for (const entry of sheet.amounts) {
    assert.ok(page.includes(`${entry.member} ${entry.host} ${entry.publicQuote} ${entry.amount}`), page.join("\n"));
  }
  assert.ok(page.includes(`Total ${sheet.total.publicTotal} ${sheet.total.total}`));
  assert.ok(page.some((line) => line.startsWith(`Deadline ${sheet.deadline.agreed}`)));
  for (const term of sheet.terms) {
    assert.ok(page.includes(`${term.title} ${term.text}`), term.title);
  }
  for (const item of sheet.notCovered) {
    assert.ok(page.includes([`Not covered: ${item.label}.`, item.text && ` ${item.text}`].filter(Boolean).join(" ")), page.join("\n"));
  }
  for (const entry of sheet.work) {
    assert.ok(page.some((line) => line.startsWith(`${entry.label} ${entry.member} ${entry.start} ${entry.finish}`)), entry.label);
  }
  // someone else reads it: "your board" on the screen is the client's order here
  assert.doesNotMatch(page.join("\n"), /your board/);
  assert.ok(page.includes(`Signed by Tally House, ${new URL(receipt.issuer).host}`));
  assert.ok(page.includes(`Issued ${SettleStep.issuedText(receipt.issuedAt)}`));
  assert.ok(page.includes(`Receipt ${receipt.id}`));
  assert.ok(page.includes(`Check it Anyone can, with the signed sheet (JSON): ${SettleTerms.ARBITER}developers.html#receipts`));
  // and what it is not, in the receipt's own words
  assert.match(receipt.note, /not a contract/);
  assert.ok(page.includes(`${receipt.note} Guild Street takes no fee.`));
  assert.ok(page.includes("Mina Park, Tomás Rivera and Aiko Tanaka are sample profiles."));
  // the figures are the ones on the screen
  const screen = DeskHarness.allTexts(visit.$("settle-result-body")).join("\n");
  for (const figure of [receipt.total.display, ...sheet.amounts.flatMap((entry) => [entry.publicQuote, entry.amount])]) {
    assert.ok(screen.includes(figure), figure);
  }
});

test("the visitor's own secret is not on it: no cap, and nothing that is worked out from one", async () => {
  for (const [cap, typed] of [[3800, /3,?800/], [3790, /3,?790/]]) {
    const {visit, ready} = await kept({cap: cap});
    const page = words(ready.article);
    assert.doesNotMatch(page, typed);
    assert.doesNotMatch(page, /under your cap|You allowed|you never saw/i);
    // the screen, which only the visitor sees, does say it
    assert.match(DeskHarness.allTexts(visit.$("settle-result")).join("\n"), typed);
    // nor in the file it is saved as, where the signed sheet is whole
    globalThis.fetch = async () => new Response("", {status: 404});
    ready.article.cloneNode = () => Object.assign(Object.create(ready.article), {querySelector: (selector) => named(ready.article, selector.slice(1))[0], append() {}, outerHTML: page});
    assert.doesNotMatch(await KeepSheet.file(ready), typed);
  }
});

test("a recorded run's page says so before any amount, with both days; a live one says nothing of it", async () => {
  App.recordedDay = "2026-12-24T12:00:00";
  try {
    const {ready, receipt} = await kept({replay: {recordedOn: "2026-12-24", deadlineDays: 28, log: []}});
    const page = lines(ready.article);
    assert.equal(page[3], `From a recorded run. The AI's words were recorded on Thu, Dec 24, 2026; member sites and Tally House answered live on ${SettleStep.issuedText(receipt.issuedAt)}.`);
  } finally {
    App.recordedDay = null;
  }
  const live = await kept();
  assert.doesNotMatch(words(live.ready.article), /recorded/i);
});

test("only a deal whose signature checks, for the request sent, can be kept", async () => {
  for (const [name, asked] of Object.entries({"no deal": {cap: 2500}, "a changed sheet": {how: "forged"}, "a stranger's key": {how: "stranger"}, "another request": {how: "older"}, "no answer": {how: "down"}})) {
    await kept();
    const {visit, ready} = await kept(asked);
    assert.equal(ready, null, name);
    assert.equal(find(visit.$("settle-result"), (node) => node.id === "keep-sheet").length, 0, name);
    assert.equal(visit.page.body.children.filter((node) => node.id === "kept-sheet").length, 0, name);
    // and the way back is at the sheet's foot, where index.html has it
    assert.equal(visit.step.back.parentElement, visit.step.backPlace, name);
    assert.ok(visit.step.back.isConnected, name);
  }
});

test("the way back and the recorded run's sentence are one element each: beside the seal of a deal, and at the foot again when the sheet goes", async () => {
  const {visit} = await kept();
  const back = visit.$("agreement-back");
  assert.equal(back.parentElement.className, "sheet-next");
  // so is a phone's sentence of a recorded run: over the letters, where the page stops
  const recorded = visit.$("result-recorded");
  assert.equal(recorded.parentElement.className, "chiro-theirs");
  assert.equal(recorded.parentElement.children[0], recorded);
  visit.board.choose("jp");
  assert.equal(visit.$("result-recorded"), recorded);
  assert.equal(recorded.parentElement, visit.step.recordedPlace);
  assert.equal(visit.$("settle-result").hidden, true);
  assert.equal(visit.$("agreement-back"), back);
  assert.equal(back.parentElement, visit.step.backPlace);
  assert.equal(KeepSheet.ready, null);
});

/**
 * A window with or without a way to print.
 *
 * :param print: What its print() does with the listeners, or null for a window that has none.
 */
function printer(print) {
  const listeners = new Map();
  const fire = (name) => [...(listeners.get(name) || [])].forEach((handler) => handler());
  return {
    addEventListener: (name, handler) => listeners.set(name, new Set([...(listeners.get(name) || []), handler])),
    removeEventListener: (name, handler) => listeners.get(name)?.delete(handler),
    scrollX: 0,
    scrollY: 590,
    scrollTo(x, y) {
      this.scrollX = x;
      this.scrollY = y;
    },
    ...(print ? {print: () => print(fire)} : {}),
  };
}

/** Settle in a window, with the sheet open, and give the sheet's two ways and the line they speak in. */
async function open(print) {
  globalThis.window = printer(print);
  KeepSheet.listening = false;
  const {visit, receipt} = await kept();
  document.querySelector("#desk").dataset.step = "agreement";
  document.title = "Guild Street";
  const [next] = named(visit.$("settle-result"), "sheet-next");
  const [said] = named(next, "sheet-said");
  assert.deepEqual([said.getAttribute("role"), said.textContent || ""], ["status", ""]);
  assert.equal(next.children[1], said, "under the button it speaks for");
  const by = (id) => next.children.find((node) => node.id === id);
  return {step: visit.step, receipt: receipt, said: said, keep: by("keep-sheet"), print: by("print-sheet")};
}

test("one press does one thing and says what it did: the button saves the file, \"Print it\" opens the print window", async () => {
  const held = [globalThis.window, KeepSheet.save, KeepSheet.WAIT_MS, KeepSheet.listening];
  KeepSheet.WAIT_MS = 5;
  const saved = [];
  const printed = [];
  KeepSheet.save = async (page) => {
    saved.push(page.title);
    return KeepSheet.fileName(page.signed.receipt);
  };
  const prints = (fire) => {
    fire("beforeprint");
    printed.push(document.title);
    // the printed page is short: the browser comes back at the top of the board
    globalThis.window.scrollY = 0;
    fire("afterprint");
  };
  try {
    const both = await open(prints);
    assert.deepEqual([both.keep.textContent, both.print.textContent], ["Keep this sheet", "Print it"]);
    both.keep.dispatch("click");
    await both.step.kept;
    // The file, and no print window. The button is done, and the file's name is under it.
    assert.deepEqual([saved.length, printed.length], [1, 0]);
    assert.equal(both.keep.textContent, "Sent to your downloads");
    assert.equal(both.said.textContent, `guild-street-sheet-${both.receipt.id.slice(0, 8)}.html`);
    both.print.dispatch("click");
    await both.step.kept;
    // The print window, under the sheet's own name, and no second file.
    assert.deepEqual([saved.length, printed], [1, [`Guild Street deal ${both.receipt.id.slice(0, 8)}`]]);
    assert.equal(both.said.textContent, "Sent to your browser's print window.");
    assert.equal(document.title, "Guild Street");
    assert.equal(globalThis.window.scrollY, 590, "back at the sheet");
    // One whose print() opens nothing saves nothing either, and is not said to have opened one.
    const deaf = await open(() => {});
    deaf.print.dispatch("click");
    await deaf.step.kept;
    assert.deepEqual([saved.length, deaf.said.textContent, deaf.keep.textContent], [1, KeepSheet.PRINT_UNSAID, "Keep this sheet"]);
    // One that has no way to print offers none.
    const none = await open(null);
    assert.equal(none.print, undefined);
    KeepSheet.save = async () => {
      throw new Error("no room");
    };
    none.keep.dispatch("click");
    await none.step.kept;
    assert.deepEqual([none.said.textContent, none.keep.textContent], [KeepSheet.NOT_MADE, "Keep this sheet"]);
  } finally {
    [globalThis.window, KeepSheet.save, KeepSheet.WAIT_MS, KeepSheet.listening] = held;
  }
});

test("the saved file carries the signed sheet, and its signature checks", async () => {
  const {ready} = await kept();
  let link = null;
  ready.article.cloneNode = () => ({querySelector: () => ({setAttribute() {}, remove() {}}), append: (line) => {
    link = line.children[0];
  }, outerHTML: "<article></article>"});
  const fetched = globalThis.fetch;
  globalThis.fetch = async () => new Response("", {status: 404});
  try {
    const file = await KeepSheet.file(ready);
    assert.match(file, /^<!doctype html>\n<html lang="en" class="is-kept">/);
    assert.doesNotMatch(file, /<script|src="http|href="http/);
  } finally {
    globalThis.fetch = fetched;
  }
  const signed = JSON.parse(decodeURIComponent(link.getAttribute("href").replace(/^data:application\/json;charset=utf-8,/, "")));
  assert.equal((await verifyReceipt(signed, signing(keys))).ok, true);
});

test("paper gets the kept page alone, only while the sheet is open, and never a background it needs", () => {
  assert.match(PAGE_HTML, /<link rel="stylesheet" href="keep-sheet\.css">/);
  assert.match(CSS, /^\s*\.kept \{ display: none; \}/);
  const print = /@media print \{([\s\S]*?)\n\}/.exec(CSS)[1];
  for (const rule of print.split("}").filter((each) => /\S/.test(each))) {
    assert.match(rule, /#desk\[data-step="agreement"\]/, rule);
  }
  assert.match(print, /> :not\(\.kept\) \{ display: none !important; \}/);
  // the height the board holds its place with (js/board.js, inline on html) is a blank second sheet
  assert.match(print, /html:has\([^{]*\{ min-height: 0 !important;/);
  // one page also on US Letter from Safari, for a recorded run (p50): 13mm and 10pt took two
  assert.match(CSS, /@page \{ margin: 12mm 16mm; \}/);
  assert.match(CSS, /\.kept > \* \+ \* \{ margin-top: 8pt; \}/);
  // browsers leave backgrounds out on paper: the cut and the seal are pictures
  assert.doesNotMatch(CSS, /background[^;}]*url\(/);
  // one primary button: "Keep this sheet" is the red plank, the way back is words
  assert.match(read("../board-world.css"), /#settle-button, #keep-sheet, \.replay-next/);
});
