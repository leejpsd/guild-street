// Checks the v3b fixes (QA on the v3 port, qa/v3-report.md defects 1 to 5) on the desk's real
// page code, with a stand-in window whose elements move as the page scrolls:
// - a relay refusal shows one notice: the board's (a polite live region), and the chat's own
//   notice becomes a pointer to it;
// - Settle opens in one view wherever the page was, however the team was chosen, and stays in
//   view as the sentence above the button grows; the recorded run shows what goes to Tally
//   House before it settles;
// - the retry time is rounded up to the minute and the wait says the same;
// - the folded recorded banner keeps one height (its CSS), and only a long refusal may wrap.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, SettleStep, StubElement } from "./site_harness.mjs";

const { RecordedRun } = await import("../js/recorded-run.js");

const PAGE = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const SKIN = readFileSync(new URL("../skin.css", import.meta.url), "utf8");

/**
 * A window and page elements laid out on a long page: each element has a place on the page,
 * and its rectangle is that place less how far the window has scrolled, as in a browser.
 *
 * :param height: The window's height.
 * :param places: {id: [top, bottom]} on the page, for ids in index.html.
 * :param fixed: Ids whose rectangle does not move (a bar fixed to the window).
 * :return: {window, scrolls, restore}.
 */
function layout(height, places, fixed = []) {
  const before = globalThis.window;
  const scrolls = [];
  const world = {
    innerHeight: height,
    scrollY: 0,
    scrollTo: (options) => {
      scrolls.push(options);
      world.scrollY = options.top;
    },
    getComputedStyle: (node) => ({position: fixed.includes(node) ? "fixed" : "static"}),
  };
  globalThis.window = world;
  const nodes = [];
  for (const [id, [top, bottom]] of Object.entries(places)) {
    const node = id.startsWith("#") ? document.querySelector(id) : document.querySelector(`#${id}`);
    node.getBoundingClientRect = () => {
      const move = fixed.includes(node) ? 0 : world.scrollY;
      return {top: top - move, bottom: bottom - move, height: bottom - top};
    };
    nodes.push(node);
  }
  return {
    window: world,
    scrolls: scrolls,
    restore: () => {
      for (const node of nodes) {
        delete node.getBoundingClientRect;
      }
      globalThis.window = before;
    },
  };
}

/**
 * Run a function with the board's current step stood in for.
 *
 * :param step: The step's id.
 * :param run: The function.
 */
function atStep(step, run) {
  const own = Object.getOwnPropertyDescriptor(App.page, "currentStep");
  App.page.currentStep = () => step;
  try {
    run();
  } finally {
    if (own) {
      Object.defineProperty(App.page, "currentStep", own);
    } else {
      delete App.page.currentStep;
    }
  }
}

/**
 * One relay refusal is said once: the board's notice is a polite live region, and the
 * runtime's own notice in the chat is replaced by a pointer to it (a message sent from
 * the street's Pin it unfolds the chat, so both used to show).
 */
function testARefusalIsSaidOnce() {
  assert.match(PAGE, /<p id="relay-down" class="relay-down" role="status" aria-live="polite" hidden>/);
  const own = "Too many messages from this address in the last few minutes. Wait a little, or connect your own AI account in ⚙ AI model settings.";
  const bubble = (className, text) => {
    const node = new StubElement("div");
    node.className = className;
    node.textContent = text;
    return node;
  };
  // The runtime's error line becomes the pointer; nothing of the refusal is said twice.
  const line = bubble("ns-msg bot ns-stop", own);
  assert.equal(RecordedRun.pointAtNotice(line), true);
  assert.equal(line.textContent, RecordedRun.CHAT_POINTER);
  assert.doesNotMatch(line.textContent, /too many|free AI|allowance|try again|minutes/i);
  assert.equal(line.getAttribute("data-relay-pointer"), "");
  // The visitor's own message, and the guildmaster's answers, are left as they are.
  const mine = bubble("ns-msg user", "my own words");
  const answer = bubble("ns-msg bot", "Here are the packages.");
  assert.equal(RecordedRun.pointAtNotice(mine), false);
  assert.equal(RecordedRun.pointAtNotice(answer), false);
  assert.equal(mine.textContent, "my own words");
  assert.equal(RecordedRun.pointAtNotice(null), false);
  // The watch: it waits for the line, skips other bubbles, and ends once it has replaced it.
  const watchers = [];
  class FakeObserver {
    constructor(callback) {
      this.callback = callback;
      this.live = true;
      watchers.push(this);
    }

    observe(node, options) {
      this.node = node;
      this.options = options;
    }

    disconnect() {
      this.live = false;
    }
  }
  const messages = new StubElement("div");
  const first = RecordedRun.pointChatAtNotice(messages, FakeObserver, 1000000);
  assert.equal(first, watchers[0]);
  assert.deepEqual(first.options, {childList: true});
  const later = bubble("ns-msg bot ns-stop", "");
  first.callback([{addedNodes: [mine, answer]}]);
  assert.equal(first.live, true);
  first.callback([{addedNodes: [later]}]);
  assert.equal(later.textContent, RecordedRun.CHAT_POINTER);
  assert.equal(first.live, false);
  // A second refusal in the same turn watches again, and the first watch is ended.
  const second = RecordedRun.pointChatAtNotice(messages, FakeObserver, 1000000);
  const third = RecordedRun.pointChatAtNotice(messages, FakeObserver, 1000000);
  assert.equal(second.live, false);
  assert.equal(third.live, true);
  third.disconnect();
  // No chat (the runtime did not load) or no observer: nothing to watch.
  assert.equal(RecordedRun.pointChatAtNotice(null, FakeObserver), null);
  assert.equal(RecordedRun.pointChatAtNotice(messages, undefined), null);
  // The board's notice is shown before its words are set, so a live region reads them.
  const notice = document.querySelector("#relay-down");
  notice.hidden = true;
  const order = [];
  let hidden = notice.hidden;
  Object.defineProperty(notice, "hidden", {configurable: true, get: () => hidden, set: (value) => { hidden = value; order.push(`hidden=${value}`); }});
  const set = notice.replaceChildren.bind(notice);
  notice.replaceChildren = (...nodes) => { order.push("words"); set(...nodes); };
  try {
    RecordedRun.offerSwitch("http://127.0.0.1:8080/#board", {relayLimit: "burst", retryAfter: "360", error: own}, {now: new Date(2026, 11, 15, 6, 12, 20).getTime()});
  } finally {
    delete notice.hidden;
    notice.hidden = false;
    delete notice.replaceChildren;
  }
  assert.deepEqual(order.slice(0, 2), ["hidden=false", "words"]);
  notice.hidden = true;
}

/**
 * The retry time is the next whole minute at or after the moment the relay allows another
 * call, so trying again at the time shown works; "in about N minutes" counts to that same
 * minute, and nothing says "under a minute" (defect 4).
 */
function testRetryTimeIsRoundedUp() {
  const shown = (text) => {
    const [, hour, minute, half] = text.match(/^(\d{1,2}):(\d{2}) ([AP])M/);
    return (Number(hour) % 12 + (half === "P" ? 12 : 0)) * 60 + Number(minute);
  };
  // The report's case: 30 seconds at 6:12:20 is 6:12:50, and 6:12 would still be refused.
  let now = new Date(2026, 11, 15, 6, 12, 20).getTime();
  assert.equal(RecordedRun.timeText(now + 30000, now), "6:13 AM");
  assert.equal(RecordedRun.waitText(30, now), "in about a minute");
  assert.match(RecordedRun.relayNotice({relayLimit: "burst", retryAfter: "30"}, now).after, /^ Try again at 6:13 AM, in about a minute\./);
  // 360 seconds at 6:13:10 is 6:19:10: the time shown is 6:20 and the wait is 7 minutes.
  now = new Date(2026, 11, 15, 6, 13, 10).getTime();
  assert.equal(RecordedRun.timeText(now + 360000, now), "6:20 AM");
  assert.equal(RecordedRun.waitText(360, now), "in about 7 minutes");
  // On a whole minute nothing is added: 6:15:00 stays 6:15.
  now = new Date(2026, 11, 15, 6, 9, 0).getTime();
  assert.equal(RecordedRun.timeText(now + 360000, now), "6:15 AM");
  assert.equal(RecordedRun.waitText(360, now), "in about 6 minutes");
  // Tomorrow is still said, from the rounded moment.
  now = new Date(2026, 11, 15, 23, 59, 30).getTime();
  assert.equal(RecordedRun.timeText(now + 45000, now), "12:01 AM tomorrow");
  // For every wait and every second of the minute: the time shown is never before the moment
  // the relay allows (it ends the refusal), less than a minute after it, and the minutes said
  // are the minutes to that time. Never "under a minute".
  for (let second = 0; second < 60; second += 7) {
    for (const seconds of [1, 29, 30, 59, 60, 61, 119, 120, 350, 360, 361, 600, 1799]) {
      now = new Date(2026, 11, 15, 9, 5, second, 400).getTime();
      const at = now + seconds * 1000;
      const text = RecordedRun.timeText(at, now);
      const minutes = shown(text) - (9 * 60 + 5);
      assert.ok(minutes * 60000 >= at - new Date(2026, 11, 15, 9, 5).getTime(), `${text} is before the relay allows another call (${seconds} s at :${second}).`);
      assert.ok(minutes * 60000 - (at - new Date(2026, 11, 15, 9, 5).getTime()) < 60000, `${text} is more than a minute late.`);
      const wait = RecordedRun.waitText(seconds, now);
      assert.doesNotMatch(wait, /under/);
      const said = wait === "in about a minute" ? 1 : Number(wait.match(/\d+/)[0]);
      assert.equal(said, Math.max(1, Math.ceil((minutes * 60000 - (now - new Date(2026, 11, 15, 9, 5).getTime())) / 60000)), `${wait} does not count to ${text}.`);
      assert.doesNotMatch(RecordedRun.relayNotice({relayLimit: "burst", retryAfter: String(seconds)}, now).after, /under a minute/);
    }
  }
}

/**
 * Settle opens with the step tabs at the top of the window wherever the page was, however the
 * team was chosen (the page's Choose button near the top, the guildmaster's chat, a step tab),
 * and the Settle button is in the window on a laptop (1440x900, 1366x768) and a short one
 * (1280x720), where the page goes down a little more (defect 2). Instant, so reduced motion is
 * the same; no focus moves.
 */
function testSettleOpensInOneView() {
  // On the page: the tabs at 400, the Settle heading at 488, the button at 1111-1159 once the
  // terms are in (719-767 below the tabs at 8, as measured in a browser at 1440).
  const places = {"board-steps": [400, 460], "settle-heading": [488, 524], "settle-button": [1111, 1159], replay: [0, 100]};
  for (const [height, expected] of [[900, 392], [768, 399], [720, 447]]) {
    for (const start of [0, 130, 265, 2000]) {
      const view = layout(height, places);
      try {
        view.window.scrollY = start;
        atStep("settle", () => assert.equal(App.page.showSettle(), start !== expected));
        assert.equal(view.window.scrollY, expected, `${height}px high, from ${start}`);
        assert.ok(view.scrolls.every((scroll) => scroll.behavior === "instant" && scroll.left === 0), "The page must scroll at once.");
        const button = document.querySelector("#settle-button").getBoundingClientRect();
        assert.ok(button.bottom <= height - 8, `The Settle button is under the window's foot (${button.bottom} of ${height}).`);
        assert.ok(document.querySelector("#settle-heading").getBoundingClientRect().top >= 8, "The Settle heading left the window.");
      } finally {
        view.restore();
      }
    }
  }
  // As the visitor fills in the terms the sentence above the button grows a line: it stays in
  // view, and nothing happens while it already is (or on another step).
  const grow = layout(720, places);
  try {
    grow.window.scrollY = 447;
    document.querySelector("#settle-button").getBoundingClientRect = () => ({top: 1111 + 24 - grow.window.scrollY, bottom: 1159 + 24 - grow.window.scrollY, height: 48});
    // The sheet is held to the height of the last frame: it is let go before the page measures.
    document.querySelector("#settle-sends-strip").style.minHeight = "250px";
    atStep("settle", () => assert.equal(App.page.keepSettleInView(), true));
    assert.equal(document.querySelector("#settle-sends-strip").style.minHeight, "");
    assert.equal(grow.window.scrollY, 447 + 24);
    atStep("settle", () => assert.equal(App.page.keepSettleInView(), false));
    grow.window.scrollY = 0;
    atStep("teams", () => assert.equal(App.page.keepSettleInView(), false));
    assert.equal(grow.window.scrollY, 0);
  } finally {
    grow.restore();
  }
  // A small phone: the heading and the button are further apart than the window is high. Once the
  // terms are in, the letter that holds them and the button are in it together; not while the cap is
  // being typed, and never past what has the focus.
  const phone = layout(740, {...places, "settle-terms": [752, 1180], "settle-button": [1379, 1431], "settle-without": [700, 724], "settle-upfront": [1000, 1044]});
  const [button, held] = [document.querySelector("#settle-button"), Object.getOwnPropertyDescriptor(document, "activeElement")];
  const off = button.disabled;
  const from = (focus, disabled) => {
    phone.window.scrollY = 480;
    button.disabled = disabled;
    Object.defineProperty(document, "activeElement", {value: document.querySelector(focus), configurable: true, writable: true});
    atStep("settle", () => App.page.keepSettleInView());
    return phone.window.scrollY;
  };
  try {
    assert.equal(from("#settle-upfront", true), 480, "Settle does not work yet: the heading stays.");
    assert.equal(from("#settle-cap", false), 480, "The page moved while the cap was typed.");
    assert.equal(from("#settle-upfront", false), 1431 - 740 + 8);
    assert.equal(from("#settle-without", false), 700 - 8, "What has the focus left the window.");
  } finally {
    button.disabled = off;
    if (held) {
      Object.defineProperty(document, "activeElement", held);
    } else {
      delete document.activeElement;
    }
    phone.restore();
  }
  // The page never goes down past the Settle heading to reach the button.
  const tall = layout(300, places);
  try {
    atStep("settle", () => App.page.showSettle());
    assert.equal(tall.window.scrollY, 488 - 8, "The heading must stay in view.");
  } finally {
    tall.restore();
  }
  // In a recorded run the banner, which holds Next step, is where the page is put.
  const run = layout(900, {...places, replay: [250, 350], "board-steps": [650, 710], "settle-heading": [738, 774], "settle-button": [1361, 1409]});
  try {
    App.page.replay = {recordedOn: "2026-12-10", model: "m", deadline: "2027-01-07", deadlineDays: 28, log: []};
    document.querySelector("#replay").hidden = false;
    atStep("settle", () => App.page.showSettle());
    assert.equal(run.window.scrollY, 250 - 8 + (1409 - 242 - (900 - 8)), "The page is put at the banner, then down by what the button is missing.");
  } finally {
    App.page.replay = null;
    document.querySelector("#replay").hidden = true;
    run.restore();
  }
  // A step tab to Settle, and Choose from the chat or the page, all call it.
  const calls = [];
  const board = Object.create(App.prototype);
  Object.assign(board, {
    packages: [],
    step: "teams",
    round: {
      status: "done",
      scope: "scope",
      chosen: null,
      teams: {options: [{id: "team-1"}], combinations: [1]},
      option: (id) => (id === "team-1" ? {id: id} : null),
      optionState: () => ({work: [], id: "team-1"}),
    },
    version: 0,
    scopeText: () => "scope",
    renderRound() {},
    renderSteps() {},
    announce() {},
    stepOpen: () => true,
    currentStep() {
      return this.step;
    },
    showSettle() {
      calls.push(`showSettle at ${this.step}`);
    },
  });
  const optionName = App.optionName;
  App.optionName = () => "The only team";
  try {
    assert.equal(board.chooseTeamOption("team-1").ok, true);
    assert.deepEqual(calls, ["showSettle at settle"], "Choosing a team, from the chat or the page, must open Settle in view.");
    board.step = "teams";
    assert.equal(board.goToStep("settle").ok, true);
    assert.deepEqual(calls, ["showSettle at settle", "showSettle at settle"], "A step tab to Settle must open it in view.");
    board.goToStep("settle");
    assert.equal(calls.length, 2, "Staying on Settle must not scroll the page.");
    board.goToStep("teams");
    assert.equal(calls.length, 2, "Other steps are not moved by this.");
  } finally {
    App.optionName = optionName;
  }
}

/**
 * On a phone the Settle button is in the window once the visitor leaves the cap, however they leave it:
 * by a key, or by putting the keyboard away, when nothing on the page holds the focus. Measured at
 * 390x844: settled once, "Back to your terms", then a new cap; and in a recorded run, whose bar takes
 * the window's foot and hid the last 14 px of the button. The page does not move under a press.
 */
async function testSettleIsInViewAfterTheCap() {
  const held = Object.getOwnPropertyDescriptor(document, "activeElement");
  const button = document.querySelector("#settle-button");
  const off = button.disabled;
  button.disabled = false;
  const focus = (node) => Object.defineProperty(document, "activeElement", {value: node, configurable: true, writable: true});
  const at = (scrollY, node, places, bar = null, height = 844) => {
    const view = layout(height, places, bar ? [bar] : []);
    view.window.scrollY = scrollY;
    focus(node);
    try {
      atStep("settle", () => App.page.keepSettleInView());
      return view.window.scrollY;
    } finally {
      view.restore();
    }
  };
  const places = {"settle-heading": [780, 812], "settle-terms": [1004, 1496], "settle-cap": [1137, 1184], "settle-extra-days": [1269, 1314], "settle-button": [1720, 1774]};
  const bar = new StubElement("div");
  bar.getBoundingClientRect = () => ({top: 741, bottom: 844, height: 103});
  bar.getClientRects = () => [1];
  const banner = document.querySelector("#replay");
  const hidden = banner.hidden;
  try {
    document.body ??= new StubElement("body");
    assert.equal(at(687, document.body, places), 1774 - 844 + 8, "The keyboard was put away: the button is under the window's foot.");
    assert.equal(at(687, document.querySelector("#settle-extra-days"), places), 1774 - 844 + 8);
    assert.equal(at(687, document.querySelector("#settle-cap"), places), 780 - 8, "The heading left the window while the cap was typed.");
    // 390 x 664: the letter and the button are further apart than the window, so the cap stays, not the title
    assert.equal(at(687, document.body, places, null, 664), 1774 - 664 + 8, "A low window hides the button.");
    banner.hidden = false;
    banner.provide(".replay-actions", [bar]);
    const run = {"settle-heading": [686, 718], "settle-terms": [902, 1399], "settle-cap": [1035, 1082], "settle-extra-days": [1167, 1212], "settle-button": [1618, 1663]};
    assert.equal(at(908, document.querySelector("#settle-extra-days"), run, bar), 1663 - 741 + 8, "The recorded run's bar covers the button.");
  } finally {
    banner.hidden = hidden;
    banner.provided.delete(".replay-actions");
    button.disabled = off;
  }
  // leaving the cap asks for it once, unless a control was pressed to leave it or the cap has the focus again
  const calls = [];
  const cap = document.querySelector("#settle-cap");
  const step = Object.assign(Object.create(SettleStep.prototype), {capField: cap, pressed: null, page: {keepSettleInView: () => calls.push("keep")}});
  const leave = async (pressed, active) => {
    calls.length = 0;
    step.pressed = pressed;
    focus(active);
    step.onCapLeave();
    await new Promise((done) => setTimeout(done, 5));
    return calls.length;
  };
  try {
    assert.equal(await leave(null, document.body), 1);
    assert.equal(await leave({closest: () => null}, document.body), 1, "A press on the bare page is not a control's.");
    assert.equal(await leave({closest: () => button}, button), 0, "The page moved under a press.");
    assert.equal(await leave(null, cap), 0);
  } finally {
    if (held) {
      Object.defineProperty(document, "activeElement", held);
    } else {
      delete document.activeElement;
    }
  }
}

/**
 * The recorded run's last steps put what goes to Tally House in the window before it settles:
 * the heading of that strip down to the Settle button, above the bar a phone fixes at the foot
 * (defect 3).
 */
function testRecordedRunShowsWhatIsSent() {
  const run = Object.create(RecordedRun.prototype);
  // 1440x900: the strip is at 1420-1700 on the page; the page is at the top.
  let view = layout(900, {"arbiter-heading": [1420, 1450], "settle-button": [1660, 1708]});
  try {
    assert.equal(run.showSend(), true);
    assert.equal(view.window.scrollY, 1708 - 892, "The button goes to the window's foot, no further.");
    assert.ok(document.querySelector("#arbiter-heading").getBoundingClientRect().top >= 8, "The heading of what is sent is in view.");
    // Already in view: nothing happens.
    assert.equal(run.showSend(), false);
    assert.equal(view.scrolls.length, 1);
    // Scrolled past it: back up to the least that shows the button, not further.
    view.window.scrollY = 1600;
    assert.equal(run.showSend(), true);
    assert.equal(view.window.scrollY, 1420 - 8, "Back up until the strip's heading is in view.");
  } finally {
    view.restore();
  }
  // 390x844 with the bar fixed at the foot (150 px): the button stays above the bar.
  const bar = new StubElement("div");
  document.provide("#replay .replay-actions", [bar]);
  bar.getBoundingClientRect = () => ({top: 694, bottom: 844, height: 150});
  view = layout(844, {"arbiter-heading": [2000, 2030], "settle-button": [2400, 2448]}, [bar]);
  try {
    assert.equal(run.showSend(), true);
    assert.equal(view.window.scrollY, 2448 - (844 - 150 - 8));
    assert.ok(document.querySelector("#settle-button").getBoundingClientRect().bottom <= 844 - 150 - 8);
  } finally {
    view.restore();
    document.provide("#replay .replay-actions", []);
  }
  // A strip taller than the window: the button, which the last step presses, wins.
  view = layout(400, {"arbiter-heading": [1000, 1030], "settle-button": [1500, 1548]});
  try {
    run.showSend();
    assert.equal(view.window.scrollY, 1548 - 392);
  } finally {
    view.restore();
  }
  // Without a window (Node) or the elements: nothing.
  assert.equal(run.showSend(), false);
}

/**
 * The folded recorded banner keeps one height from step to step at 1440 (it was 73 to 151 px as
 * the next step's words wrapped): two rows, the title and the buttons over "How it was
 * recorded" and the words on one line with an ellipsis. A browser check measures 97 px for
 * every step (qa/dev-v3b/banner.mjs); this keeps the rules in place (defect 5).
 */
function testFoldedBannerKeepsItsHeight() {
  const rule = (selector) => {
    const found = SKIN.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
    assert.ok(found, `skin.css has no rule for ${selector}`);
    return found[1];
  };
  const wide = SKIN.slice(SKIN.indexOf("@media (min-width: 760px) {\n  .replay.is-folded"));
  assert.ok(wide.startsWith("@media (min-width: 760px)"), "The folded banner's wide layout is missing.");
  const inside = wide.slice(0, wide.indexOf("@media (max-width: 759px)"));
  assert.match(inside, /\.replay\.is-folded \{ grid-template-columns: auto minmax\(0, 1fr\) auto auto; grid-template-rows: minmax\(48px, auto\) auto;/);
  assert.match(inside, /\.replay\.is-folded \.replay-actions \{ display: contents; \}/);
  assert.match(inside, /\.replay\.is-folded \.replay-next-what \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
  assert.match(inside, /\.replay\.is-folded \.replay-next-what\.is-long \{ white-space: normal;/);
  // The old, wrapping layout is gone.
  assert.doesNotMatch(SKIN, /\.replay\.is-folded \.replay-actions \{ grid-column: 2 \/ -1; grid-row: 1 \/ span 2;/);
  // The band has this one shape at every step, with its one line in the
  // first row beside the title, so "Next step" never moves.
  assert.ok(!rule(".replay.is-folded .replay-what").includes("display: none"));
  assert.match(inside, /\.replay\.is-folded \.replay-what \{ grid-column: 2; grid-row: 1;/);
  // Only the next step's words that say why the replay stopped or Settle failed are long.
  assert.ok(RecordedRun.LONG_WORDS >= 60 && RecordedRun.LONG_WORDS <= 90);
  for (const label of ["Replay the packages the AI made from this request.", "Find members for each package.", "Their recorded answers are being replayed and checked against their sites…", "See teams.", "Choose the team the client chose.", "Settle with this team.", "Fill in the private terms the client gave.", "Settle terms with Tally House, live."]) {
    assert.ok(label.length <= RecordedRun.LONG_WORDS, `${label} would wrap and change the banner's height.`);
  }
}

test("a relay refusal is said once: the board's live notice, and a pointer in the chat", testARefusalIsSaidOnce);
test("the retry time is rounded up to the minute and the wait counts to it", testRetryTimeIsRoundedUp);
test("Settle opens in one view from the page's Choose, the chat and a step tab, on 900, 768 and 720 px", testSettleOpensInOneView);
test("on a phone the Settle button is in the window once the cap is left, over a recorded run's bar too", testSettleIsInViewAfterTheCap);
test("the recorded run shows what goes to Tally House before it settles", testRecordedRunShowsWhatIsSent);
test("the folded recorded banner keeps one height", testFoldedBannerKeepsItsHeight);
