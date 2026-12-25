// Checks the fixes for the blind reviews of 12/15 (internal notes of 12/15 and
// overall.md), one test per finding whose logic Node can run:
// 1. The split of a free request ends: a full board without a page's copy is taken at once
//    with a note naming what is missing, the visitor's answer in the chat counts, a list over
//    the cap says what to do, and the Scope step never keeps "Splitting…" when nothing changed.
// 2. "N of M answered" counts only finished answers, not those whose site is still read.
// 3. A CONDITIONS sentence that only restates the quote is not a condition.
// 4. An agent's Markdown table shows as plain text, never as markup or raw pipes.
// 5. On a phone the recorded run's bar never covers the page's end, and Next step goes to
//    what the step showed.
// 7. One date form: "Tue, Dec 1, 2026", also for the board's ready-made dates and the sheet's
//    issue time.
// 9. The street's title fades while the lot's camera is in close.
// The recorded run (6), the names (8) and the member pages' relay note (10) are checked in
// recorded-run.test.mjs, street.test.mjs, team.test.mjs and relay-route.test.mjs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, DeskHarness, SettleStep, StubElement } from "./site_harness.mjs";
import { MemberAnswer } from "../js/member-answer.js";
import { MemberRound } from "../js/member-round.js";
import { VisitorWords } from "../js/visitor-words.js";

const { RecordedRun } = await import("../js/recorded-run.js");

const SKIN = readFileSync(new URL("../skin.css", import.meta.url), "utf8");
const STREET_CSS = readFileSync(new URL("../street/street.css", import.meta.url), "utf8");
const HOCON = readFileSync(new URL("../guild_desk.hocon", import.meta.url), "utf8");

/**
 * The overall review's own request: five kinds of work for a page, one over the cap.
 */
const BAKERY = "We need a new logo and a small marketing site for our bakery, built and live before Christmas, plus our cake menu written in Japanese.";

/**
 * The five packages a splitter makes of it.
 */
const FIVE = [
  {kind: "logo", size: "standard", label: "Bakery logo"},
  {kind: "design", size: "small", label: "Marketing site design"},
  {kind: "frontend", size: "small", label: "Marketing site build", follows: "design"},
  {kind: "copy", size: "small", label: "Marketing site copy"},
  {kind: "translation", size: "small", label: "Cake menu in Japanese"},
];

test("1. a free request's split ends: no repeated question and a clear state", async () => {
  App.fixedNow = "2026-12-15T10:00:00";
  DeskHarness.clearBoard();
  VisitorWords.clear();
  VisitorWords.heard(BAKERY);
  App.page.recordRequest({request: BAKERY});
  // One over the cap, and the one too many is the copy, which only the page's rule adds: the
  // four the visitor asked for are taken at once, with the same note as below.
  const over = await DeskHarness.call("set_work_packages", {packages: FIVE});
  assert.equal(over.result.ok, true, over.result.reason);
  assert.deepEqual(over.result.packages.map((item) => item.kind).sort(), ["design", "frontend", "logo", "translation"]);
  // Five they asked for: the refusal says what to do, so the splitter records once more.
  const asked = await DeskHarness.call("set_work_packages", {packages: FIVE.map((item) => (item.kind === "copy" ? {kind: "illustration", size: "small", label: "Shop window drawing"} : item))});
  assert.deepEqual(asked.result, {ok: false, field: "packages", reason: "A board holds at most 4 packages; this list has 5. Record 4 now, work the visitor asked for before copy they did not ask for, and give the rest in leftOut: the page tells the visitor, who can swap it in."});
  // The splitter leaves the copy out of a full board itself: it has no room for the copy, so
  // it is taken at once, never refused into a loop, with a note that says so.
  const full = FIVE.filter((item) => item.kind !== "copy");
  const taken = await DeskHarness.call("set_work_packages", {packages: full});
  assert.equal(taken.result.ok, true, taken.result.reason);
  assert.equal(taken.result.note, "A page usually needs copywriting too, but a board holds 4 packages. To include it, change or remove one under Add or change a package.");
  assert.equal(document.getElementById("packages-note").hidden, false);
  assert.equal(document.getElementById("packages-note-text").textContent, taken.result.note);
  assert.equal(App.page.splitCheck.refused, 0, "A full board was refused first.");
  assert.doesNotMatch(taken.result.note, /splitter recorded fewer/);

  // A list with room left and no copy is refused once, with what is missing...
  const three = FIVE.filter((item) => ["logo", "design", "frontend"].includes(item.kind));
  const refused = await DeskHarness.call("set_work_packages", {packages: three});
  assert.equal(refused.result.ok, false);
  assert.match(refused.result.reason, /missing: copy\./);
  // ...and the visitor's answer in the chat ("Yes, the copy is done") counts for good: the
  // same list goes through, with no note, and no question comes back.
  VisitorWords.heard("Yes, the copy is done");
  const answered = await DeskHarness.call("set_work_packages", {packages: three});
  assert.equal(answered.result.ok, true, answered.result.reason);
  assert.equal(answered.result.note, undefined);
  assert.equal(document.getElementById("packages-note").hidden, true);
  // Other ways a visitor says a part is theirs, in the chat.
  for (const said of ["We'll write the text ourselves.", "No copy needed.", "We already have the wording."]) {
    VisitorWords.clear();
    VisitorWords.heard(BAKERY);
    VisitorWords.heard(said);
    App.page.recordRequest({request: `${BAKERY} `.trim()});
    assert.equal(App.page.recordWorkPackages(three).ok, true, said);
  }
  // A chat message that does not say so excuses nothing.
  VisitorWords.clear();
  VisitorWords.heard(BAKERY);
  VisitorWords.heard("Drop the copy.");
  App.page.recordRequest({request: "A website for my bakery."});
  assert.equal(App.page.recordWorkPackages(three).ok, false);

  // The instructions say the same: record four at once without asking which to leave out,
  // never ask a question already answered, and one question per reply.
  assert.match(HOCON, /If the project needs more kinds, record four at once: work the visitor asked for comes before copy they did not ask for\. Do not ask which to leave out/);
  assert.match(HOCON, /Never ask the visitor a question they already answered/);
  assert.match(HOCON, /Ask one question per reply: one choice, or one form that holds every field you need\./);
  const network = JSON.parse(readFileSync(new URL("../guild_desk.network.json", import.meta.url), "utf8"));
  assert.ok(JSON.stringify(network).includes("Do not ask which to leave out"), "guild_desk.network.json is not built from the .hocon: run npm run build.");
  VisitorWords.clear();
  App.fixedNow = null;
});

test("1. the Scope step never keeps \"Splitting…\" once a split recorded nothing", () => {
  DeskHarness.clearBoard();
  App.page.setSplitting("s1", true);
  assert.equal(document.getElementById("split-status").textContent, "Splitting your request into work packages…");
  assert.equal(document.getElementById("board-status").textContent, "Splitting your request into work packages…");
  // The assistant's turn ends with a question for the visitor: nothing changed.
  App.page.setSplitting(null, false);
  assert.equal(document.getElementById("split-line").hidden, false);
  assert.equal(document.getElementById("split-status").textContent, App.SPLIT_ENDED);
  assert.equal(document.getElementById("board-status").textContent, "Nothing changed on the board: the guildmaster's answer is in the chat.");
  assert.notEqual(document.getElementById("step-scope-summary").textContent, "Splitting…");
  // The next change to the board takes the line away.
  assert.equal(App.page.setWorkPackages([{kind: "logo", size: "small", label: "Bakery logo"}]).ok, true);
  assert.equal(document.getElementById("split-line").hidden, true);
  // A run that ends with no split running says nothing.
  App.page.setSplitting(null, false);
  assert.equal(document.getElementById("split-line").hidden, true);
  DeskHarness.clearBoard();
});

test("2. \"N of M answered\" counts only finished answers", () => {
  const round = new MemberRound({
    id: 1,
    scope: "{}",
    packages: [{kind: "design", size: "standard", label: "Landing page design", follows: null}],
    deadline: "",
    today: "2026-12-15",
    members: ["Mina Park", "Tomás Rivera", "Aiko Tanaka", "Eddy Lee"].map((name, index) => ({handle: `m${index}`, name: name, siteUrl: `https://m${index}.example/`, siteAddress: `m${index}.example`, packages: ["design"], requestText: "x"})),
  });
  round.status = "asking";
  const [mina, tomas, aiko, eddy] = round.members;
  mina.status = "stands";
  tomas.status = "unclear";
  aiko.status = "reading";
  eddy.status = "reading";
  const state = round.state();
  // The status once said "4 of 4 answered." while two cards said "Checking their own site".
  assert.equal(state.answered, 2);
  assert.equal(state.finished, 2);
  assert.equal(App.answersStatus(state), "2 of 4 answered. Checking the answers of Aiko Tanaka and Eddy Lee against their own sites.");
  aiko.status = "rejected";
  assert.equal(App.answersStatus(round.state()), "3 of 4 answered. Checking the answer of Eddy Lee against their own site.");
  eddy.status = "waiting";
  assert.equal(App.answersStatus(round.state(), 90), "3 of 4 answered. Still asking Eddy Lee; Guild Street waits up to 90 seconds for each.");
  assert.deepEqual(MemberRound.ANSWERED, ["stands", "unclear", "rejected", "unchecked"]);
  assert.ok(MemberRound.ANSWERED.every((status) => MemberRound.FINAL.includes(status)), "An answered status is not final.");
});

test("3. a CONDITIONS sentence that only restates the quote is not a condition", () => {
  const read = (line, kind = "translation") => MemberAnswer.parse(`TAKES: ${kind}\nDECLINES: none\nCONDITIONS: ${line}`, [kind]);
  // The overall review's two cases: a quote and "it fits your deadline" are no conditions.
  const quote = read("Standard English to Japanese translation is 16 hours at $45/hour, $720 total, finishing by Fri, Jan 8, 2027.");
  assert.equal(quote.condition, null);
  assert.equal(quote.aside, "Standard English to Japanese translation is 16 hours at $45/hour, $720 total, finishing by Fri, Jan 8, 2027.");
  const fits = read("Both fit your 2026-12-22 deadline with no rush surcharge.", "design");
  assert.equal(fits.condition, null);
  // A real condition stays in the agent's words; the quote beside it is set aside.
  const mixed = read("Mina starts after 50% is paid upfront. The standard package is 20 hours at $70/hour, $1,400, with the earliest finish on Tue, Dec 15, 2026, before your Dec 23 deadline, and no rush surcharge.", "design");
  assert.equal(mixed.condition, "Mina starts after 50% is paid upfront.");
  assert.match(mixed.aside, /^The standard package is 20 hours/);
  // Conditions the protocol and the recordings have keep every word.
  for (const line of [
    "50% is paid upfront before I start.",
    "The deadline moves to 2026-12-21, because I don't work weekends.",
    "Mina starts after 50% is paid upfront; two rounds of revisions are included.",
    "“I don't work weekends.”",
    "The frontend deadline cannot be met; Tomás says, “The earliest finish is Fri, Dec 25, 2026, after the deadline, Wed, Dec 23, 2026.”",
    "I deliver on weekdays.",
  ]) {
    assert.equal(read(line).condition, line, line);
    assert.equal(read(line).aside, undefined, line);
  }
  assert.equal(read("none").condition, null);
  assert.equal(read("**none**").condition, null);
  // "None." with the quote after it, word for word from production (qa/p7-prod/logs/D-m-llm.json,
  // QA 12/24, item 13): it was shown as "Condition: None." and counted as one.
  const none = read("none. Standard copy is $540 (12 hours at $45/hour), finishing by Thu, Jan 21, 2027, with no rush surcharge.", "copy");
  assert.equal(none.condition, null);
  assert.equal(none.aside, "None. Standard copy is $540 (12 hours at $45/hour), finishing by Thu, Jan 21, 2027, with no rush surcharge.");
  for (const line of [
    "None. The price is $540. The earliest finish is Mon, Dec 28, 2026.",
    "None; the copy is $540.",
    "None, the deadline works.",
    "None - it fits your deadline.",
    "None (the copy is $540).",
    "None: well before your deadline.",
  ]) {
    assert.equal(read(line).condition, null, line);
    assert.ok(read(line).aside, line);
  }
  for (const line of ["None.", "none!", "None needed.", "None required.", "None apply."]) {
    assert.deepEqual([read(line).condition, read(line).aside], [null, undefined], line);
  }
  // Other ways to say there is none (QA 12/24, S5), alone or with the quote after or before them.
  for (const none of ["N/A", "n/a.", "NA", "N.A.", "Not applicable.", "No conditions", "No conditions.", "No special conditions.", "No additional conditions apply.", "No extra conditions needed.", "No other conditions!", "No further requirements.", "**No conditions.**"]) {
    assert.deepEqual([read(none).condition, read(none).aside], [null, undefined], none);
    const bare = none.replace(/[*.!]+$/, "").replace(/^\*+/, "");
    for (const line of [`${bare}. The copy is $540.`, `${bare} - it fits your deadline.`, `The copy is $540. ${bare}.`]) {
      assert.equal(read(line).condition, null, line);
      assert.ok(read(line).aside, line);
    }
    if (/^[A-Z]/.test(bare)) {
      assert.equal(read(`50% is paid upfront. ${bare}.`).condition, "50% is paid upfront.", none);
    }
    assert.equal(read(`${bare}. 50% is paid upfront.`).condition, "50% is paid upfront.", none);
  }
  // What follows is a condition after all: never lost, whatever words it is in.
  for (const line of [
    "None beyond the 50% paid upfront.",
    "None beyond the 20% rush surcharge.",
    "None beyond Mina's usual start, Jan 4, 2027.",
    "None other than the price of $540, paid on delivery.",
    "None except that the brief arrives by Mon, Dec 28, 2026.",
    "None, but Mina starts after 50% is paid upfront.",
    "None, as long as the brief is final.",
    "Nonetheless, 50% is paid upfront.",
    "None, except a signed brief.",
    "N/A except for the 50% paid upfront.",
    "No conditions beyond 50% upfront.",
    "No conditions other than a signed brief.",
    "No conditions, except that Mina works on Tuesdays.",
    "No conditions, but 50% is paid upfront.",
    "No special conditions, provided the brief is final.",
    "No condition of mine is waived.",
    "No conditions can be added later.",
    "No work on weekends.",
    "Not applicable to a rush: that needs a call.",
    "National holidays are off.",
  ]) {
    assert.deepEqual([read(line).condition, read(line).aside], [line, undefined], line);
  }
  const after = read("None. Mina starts after 50% is paid upfront. The price is $1,400.", "design");
  assert.equal(after.condition, "Mina starts after 50% is paid upfront.");
  assert.equal(after.aside, "None. The price is $1,400.");
  const beyond = read("None beyond the 20% rush surcharge. The price is $1,400.", "design");
  assert.equal(beyond.condition, "None beyond the 20% rush surcharge.");
  // A team counts conditions from the condition only: the quote is no condition.
  assert.equal([quote, fits, mixed].filter((parsed) => parsed.condition !== null).length, 1);
  // Figures in a set-aside sentence are still checked against the member's site.
  const wrong = "TAKES: translation\nDECLINES: none\nCONDITIONS: The translation is $999.";
  assert.deepEqual(MemberAnswer.mismatches(wrong, MemberAnswer.siteFigures([], []), []).map((entry) => entry.said), ["$999"]);
});

test("4. an agent's Markdown table shows as plain text, and nothing it writes becomes markup", () => {
  const answer = [
    "TAKES: copy",
    "DECLINES: none",
    "CONDITIONS: none",
    "| Package | Hours | Starts | Earliest finish | Price |",
    "|---|---|---|---|---|",
    "| Copy | 12 | Mon, Dec 14 | Fri, Dec 18 | $540 |",
    "**Thanks** for asking.",
  ].join("\n");
  const parsed = MemberAnswer.parse(answer, ["copy"]);
  assert.equal(parsed.note, "Package: Copy, Hours: 12, Starts: Mon, Dec 14, Earliest finish: Fri, Dec 18, Price: $540. Thanks for asking.");
  assert.doesNotMatch(parsed.note, /\||---|\*\*/);
  // An unclear answer's text is shown as plain text too.
  const round = new MemberRound({
    id: 2,
    scope: "{}",
    packages: [{kind: "copy", size: "standard", label: "Landing page copy", follows: null}],
    deadline: "",
    today: "2026-12-15",
    members: [{handle: "aiko", name: "Aiko Tanaka", siteUrl: "https://aiko.example/", siteAddress: "aiko.example", packages: ["copy"], requestText: "x"}],
  });
  const member = round.members[0];
  member.status = "unclear";
  member.problem = "The answer has no TAKES: line.";
  member.agentText = "| a | b |\n|---|---|\n| <img src=x onerror=alert(1)> | `code` |";
  const state = round.answerState(member);
  assert.equal(state.agentText, "a: <img src=x onerror=alert(1)>, b: code.");
  // The card puts it in as text: the stand-in page makes no element of it.
  const card = App.answerCard({...state, siteAddress: "aiko.example", verdict: MemberRound.VERDICTS.unclear});
  const all = DeskHarness.allTexts(card);
  assert.ok(all.some((text) => text.includes("<img src=x onerror=alert(1)>")), all.join(" | "));
  const tags = [];
  const walk = (node) => {
    if (node instanceof StubElement) {
      tags.push(String(node.tagName).toLowerCase());
      for (const child of node.children) {
        walk(child);
      }
    }
  };
  walk(card);
  assert.ok(!tags.includes("img") && !tags.includes("table"), tags.join(","));
});

test("5. on a phone the bar never covers the page's end, and Next step goes to what the step showed", () => {
  // The page ends the bar's own height below its last line, and keeps headings clear of it;
  // once Tally House has answered, the bar leaves the window's foot.
  const phone = SKIN.slice(SKIN.indexOf("@media (max-width: 759px) {\n  #replay .replay-actions"));
  const block = phone.slice(0, phone.indexOf("\n}\n"));
  assert.match(block, /body\[data-view="board"\]:has\(#replay:not\(\[hidden\]\):not\(\.is-done\)\) \{ padding-bottom: calc\(var\(--replay-bar-h, 150px\) \+ 16px\); \}/);
  assert.match(block, /html:has\(#replay:not\(\[hidden\]\):not\(\.is-done\)\) \{ scroll-padding-bottom: calc\(var\(--replay-bar-h, 150px\) \+ 8px\); \}/);
  assert.match(block, /#replay\.is-done \.replay-actions \{ position: static;/);
  // Next step on a phone puts the step's heading at the top of the window.
  const before = globalThis.window;
  const actions = new StubElement("div", "replay-actions-stub");
  const heading = document.getElementById("answers-heading");
  const box = heading.getBoundingClientRect;
  const scrolls = [];
  document.provide("#replay .replay-actions", [actions]);
  heading.getBoundingClientRect = () => ({top: 700, bottom: 726, left: 0, right: 390, width: 390, height: 26});
  globalThis.window = {
    scrollY: 1200,
    innerHeight: 844,
    scrollTo: (options) => scrolls.push(options),
    getComputedStyle: (node) => ({position: node === actions ? "fixed" : "static"}),
  };
  try {
    const run = Object.create(RecordedRun.prototype);
    assert.equal(run.revealResult({id: "ask"}), true);
    assert.deepEqual(scrolls, [{top: 1200 + 700 - App.TABS_GAP, left: 0, behavior: "instant"}]);
    // A step with no result of its own leaves the page to the board's own scroll.
    assert.equal(run.revealResult({id: "settle-step"}), false);
    assert.equal(App.barAtFoot(), false, "The stand-in page has no banner shown.");
    // On a wide window the bar is not fixed: nothing moves here.
    globalThis.window.getComputedStyle = () => ({position: "static"});
    assert.equal(run.revealResult({id: "ask"}), false);
    assert.equal(scrolls.length, 1);
  } finally {
    globalThis.window = before;
    heading.getBoundingClientRect = box;
    document.provide("#replay .replay-actions", []);
  }
});

test("7. one date form on the page: \"Tue, Dec 1, 2026\"", () => {
  assert.equal(App.dayText(new Date(2026, 11, 1)), "Tue, Dec 1, 2026");
  assert.equal(App.dayText(new Date(2027, 0, 12)), "Tue, Jan 12, 2027");
  assert.match(SettleStep.issuedText("2026-12-15T08:34:00.000Z"), /^(?:Tue|Wed), Dec 1[56], 2026, \d{1,2}:34 [AP]M \S+$/);
  // The relay's retry time names the year too.
  const now = new Date(2026, 11, 15, 9, 0).getTime();
  assert.match(RecordedRun.timeText(new Date(2026, 11, 18, 9, 0).getTime(), now), /^9:00 AM on Fri, Dec 18, 2026$/);
});

test("9. the street's title fades while the lot's camera is in close", () => {
  assert.match(STREET_CSS, /#street \.sky\.is-away \.title-block \{ opacity: 0; \}/);
  assert.match(STREET_CSS, /@media \(prefers-reduced-motion: reduce\) \{ #street \.title-block \{ transition: none; \} \}/);
  const lot = readFileSync(new URL("../street/lot.js", import.meta.url), "utf8");
  assert.match(lot, /classList\.toggle\('is-away', look\.scale !== 1 \|\| look\.veil !== null\)/);
  const street = readFileSync(new URL("../street/street.js", import.meta.url), "utf8");
  assert.match(street, /const band = birdBand\(\);/);
});

test("11. with the relay off, AI model settings say no AI is available, not that the site pays", async () => {
  const { ModelAccess } = await import("../js/model-access.js");
  const inUse = new StubElement("div");
  inUse.textContent = "In use: anthropic/claude-haiku-5.5 (this site's model) · paid for by this site, no key needed";
  document.provide("#ns-in-use", [inUse]);
  try {
    ModelAccess.offNote = null;
    ModelAccess.settingsOffNote(document);
    assert.equal(inUse.hidden, true, "The runtime's In use line still shows with the relay off.");
    assert.equal(ModelAccess.offNote.textContent, "In use: no AI model. No AI model is available from Guild Street right now: its free AI is off. To use the guildmaster, paste your own API key below, then choose Save and start.");
    assert.equal(ModelAccess.offNote.textContent, ModelAccess.SETTINGS_OFF);
    assert.ok(!/paid for|pays for|no key needed/.test(ModelAccess.offNote.textContent));
    assert.ok(ModelAccess.SETTINGS_OFF.includes(ModelAccess.RELAY_OFF));
    // The relay on leaves the runtime's line alone: decide() calls this only for "relay-off".
    const source = readFileSync(new URL("../js/front-door.js", import.meta.url), "utf8");
    assert.match(source, /decision\.reason === "relay-off" && !App\.page\.replay\) \{[^}]*ModelAccess\.settingsOffNote\(document\);/);
  } finally {
    ModelAccess.offNote = null;
    document.provide("#ns-in-use", []);
  }
});
