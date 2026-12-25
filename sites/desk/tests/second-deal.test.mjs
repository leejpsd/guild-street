// More than one settlement in one visit: whatever Tally House answered before, the next answer is
// drawn as it would be were it the first. A sheet once took a piece of the page with it when it was
// cleared: the deal after another team, another round or a request that failed had no letters and no
// seal, and never came to the visitor's eyes. The step runs on a page that is a tree
// (tests/live_page.mjs), with the arbiter's own code on the sample members' terms.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, BASE, DeskHarness, PAGE_HTML, PrivateBudget, SettleStep, SettleTerms } from "./site_harness.mjs";
import { LivePage } from "./live_page.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { verifyReceipt } from "../js/verify-receipt.js";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { settle } from "../../../services/arbiter/src/settle.js";
import { makeDeps, makeKeys, SCENE_LABELS, SCENE_NOW, SCENE_SITES, sceneWeb } from "../../../services/arbiter/tests/helpers.mjs";

const { Letters } = await import("../js/letters.js");
const { Figures } = await import("../js/figures.js");

const keys = await makeKeys();
const other = await makeKeys();
const web = await sceneWeb(keys);
const signing = (set) => ({keys: set.keySet.keys.filter((key) => key.use === "sig")});

// A browser's observer refuses anything that is no element, and so does this one.
globalThis.window = {addEventListener() {}};
globalThis.ResizeObserver = class {
  observe(target) {
    if (!(target instanceof StubElement)) {
      throw new TypeError("Failed to execute 'observe' on 'ResizeObserver': parameter 1 is not of type 'Element'.");
    }
  }

  disconnect() {}
};

// The page's clock is the arbiter's, so a recorded run's deadline counts from the same day.
App.fixedNow = "2027-01-04T12:00:00";

// Nothing is laid out here, so the picture under the letters' words has no place to be drawn at.
StubElement.prototype.getClientRects = () => [];

/** Every element under one that a test asks for, in reading order. */
const find = (node, wanted) => DeskHarness.find(node, wanted);
const named = (node, name) => find(node, (each) => String(each.className || "").split(" ").includes(name));

/**
 * The board as the settle step reads it: two teams, with Tomás or with JP on the front end.
 */
class Board {
  constructor(replay = null) {
    this.replay = replay;
    this.calls = {sent: []};
    this.shown = [];
    this.round = null;
    this.ask();
    this.choose("tomas");
  }

  /** Ask the members again: a new round, with no team chosen yet. */
  ask() {
    const work = (kind, handle, member, start, finish) => ({kind: kind, package: SCENE_LABELS[kind], member: member, siteUrl: SCENE_SITES[handle], start: Figures.day(start), finish: Figures.day(finish)});
    const option = (id, member, price, finish) => ({
      id: id, labels: [], price: price, currency: "USD", finish: Figures.day(finish),
      work: [work("design", "mina", "Mina Park", "2027-01-04", "2027-01-08"), work("frontend", id, member, "2027-01-11", finish), work("copy", "aiko", "Aiko Tanaka", "2027-01-04", "2027-01-06")],
      notCovered: [{kind: "translation", label: SCENE_LABELS.translation}],
    });
    const teams = [option("tomas", "Tomás Rivera", "$4,140", "2027-01-18"), option("jp", "Eddy Lee", "$4,388", "2027-01-15")];
    this.round = {
      id: `round ${Number(/\d+$/.exec(this.round ? this.round.id : "0")[0]) + 1}`,
      status: "done", scope: "same", chosen: null, deadline: "2027-01-25",
      packages: ["design", "frontend", "copy", "translation"].map((kind) => ({kind: kind, size: kind === "translation" ? "small" : "standard", follows: null})),
      teams: {options: teams, combinations: teams},
      option: (id) => teams.find((each) => each.id === id),
      optionState: (each) => each,
      everyoneAnswered: () => true,
      wasAsked: () => true,
    };
    this.tell?.();
  }

  choose(id) {
    this.round.chosen = id;
    this.tell?.();
  }

  listen(handler) {
    this.tell = handler;
  }

  scopeText() {
    return "same";
  }

  setAgreementShown(shown, outcome) {
    this.shown.push(shown ? outcome : null);
  }

  goToStep() {
    return {ok: this.shown.at(-1) !== null};
  }
}

/**
 * One visit: the page as it loads, the settle step on it, and Tally House.
 */
class Visit {
  constructor({replay = null} = {}) {
    PrivateBudget.set("");
    this.page = LivePage.open(PAGE_HTML, `${BASE}/`);
    this.board = new Board(replay);
    this.step = new SettleStep(this.board);
    this.step.start();
  }

  $(id) {
    return this.page.getElementById(id);
  }

  set(id, value, event = "change") {
    const field = this.$(id);
    field[typeof value === "boolean" ? "checked" : "value"] = value;
    field.dispatch(event, {target: field});
  }

  /**
   * Fill in the terms, press Settle and wait for what the page makes of the answer.
   *
   * :param cap: The budget cap, in dollars.
   * :param how: "" for Tally House's own answer; "down", it cannot be reached; "refused", it answers
   *   HTTP 400; "forged", its sheet was changed on the way; "stranger", its key is not the pinned one;
   *   "older", its sheet answers another request.
   * :return: What the visitor has before them (seen()).
   */
  async settle(cap, how = "") {
    const kept = [globalThis.fetch, SettleStep.pinnedKeys];
    SettleStep.pinnedKeys = signing(how === "stranger" ? other : keys);
    globalThis.fetch = async (url, init = {}) => {
      if (how === "down") {
        throw new TypeError("Failed to fetch");
      }
      if (String(url) === `${SettleTerms.ARBITER}keys`) {
        return new Response(JSON.stringify(keys.keySet), {status: 200});
      }
      if (how === "refused") {
        return new Response(JSON.stringify({error: {code: "bad-request", message: "The request has no team."}}), {status: 400});
      }
      const asked = JSON.parse(init.body);
      const deps = makeDeps(keys, web, {now: SCENE_NOW, attempts: new MemoryAttemptCounter({limit: 1000})});
      const {status, body} = await settle(how === "older" ? {...asked, nonce: undefined} : asked, deps, {caller: "desk"});
      if (how === "forged") {
        body.receipt.total.display = "$1";
      }
      return new Response(JSON.stringify(body), {status: status});
    };
    try {
      this.set("settle-cap", String(cap), "input");
      this.set("settle-upfront", "50");
      this.set("settle-without", true);
      assert.equal(this.$("settle-button").disabled, false, this.$("settle-needs").textContent);
      this.$("settle-button").dispatch("click");
      await this.step.finished;
    } finally {
      [globalThis.fetch, SettleStep.pinnedKeys] = kept;
    }
    return this.seen();
  }

  /**
   * What the visitor has before them after an answer: the whole sheet as it stands on the page, the
   * message, and whether Settle is on. What differs from one press to the next by its nature (the
   * sheet's id, its nonce and its signature) is left out.
   */
  seen() {
    const plain = (node) => (node instanceof StubElement
      ? {...StubDocument.describe(node), className: node.className || "", children: node.children.map(plain)}
      : String(node));
    const text = JSON.stringify({
      sheet: this.$("settle-result").hidden ? "none" : plain(this.$("settle-result")),
      message: this.$("settle-message").textContent,
      needs: this.$("settle-needs").textContent,
      settle: this.$("settle-button").disabled ? "off" : "on",
      step: this.board.shown.at(-1),
      drawn: Letters.shown ? Letters.shown.isConnected : false,
    });
    return JSON.parse(text.replace(/data:application\/json[^"]*/g, "data").replace(/\b[0-9a-f]{32}\b/g, "id"));
  }

  /** The deal whole: the cut, the two letters with their price, the seal and who signed. */
  assertWhole() {
    const sheet = this.$("settle-result");
    assert.equal(sheet.hidden, false, "The sheet is not shown.");
    assert.equal(this.$("settle-result-title").textContent, "Deal");
    for (const name of ["chiro-cut", "two-letters", "price-slip", "chiro-seal", "verified"]) {
      assert.equal(named(sheet, name).length, 1, `The sheet has no .${name}.`);
    }
    assert.equal(named(sheet, "post").length, 2, "The two letters are not both there.");
    assert.ok(Letters.shown.isConnected, "The letters' picture is not on the page.");
    assert.equal(this.board.shown.at(-1), "deal", "The Agreement step did not open.");
  }
}

const DEAL = 3800;
const NO_DEAL = 2500;

/**
 * What can stand between one deal and the next.
 */
const BETWEEN = {
  "nothing": async () => {},
  "another team": async (visit) => visit.board.choose("jp"),
  "another team, and back": async (visit) => {
    visit.board.choose("jp");
    visit.board.choose("tomas");
  },
  "the members asked again": async (visit) => {
    visit.board.ask();
    visit.board.choose("tomas");
  },
  "an arbiter that cannot be reached": async (visit) => {
    const seen = await visit.settle(3790, "down");
    assert.match(seen.message, /^Could not reach the arbiter at /);
    assert.equal(seen.sheet, "none");
  },
  "a refusal": async (visit) => {
    const seen = await visit.settle(3790, "refused");
    assert.equal(seen.message, "The arbiter did not settle: The request has no team.");
  },
  "no deal": async (visit) => {
    const seen = await visit.settle(NO_DEAL);
    assert.equal(seen.step, "no-deal");
  },
  "no deal with another team": async (visit) => {
    visit.board.choose("jp");
    const seen = await visit.settle(NO_DEAL);
    assert.equal(seen.step, "no-deal");
    visit.board.choose("tomas");
  },
  "a sheet that does not check": async (visit) => {
    const seen = await visit.settle(3790, "forged");
    assert.equal(seen.step, "unverified");
  },
};

/**
 * Every answer that can come next.
 */
const NEXT = {
  "a deal": [DEAL + 1, ""],
  "no deal": [NO_DEAL + 1, ""],
  "a refusal": [DEAL + 1, "refused"],
  "no answer": [DEAL + 1, "down"],
  "a changed sheet": [DEAL + 1, "forged"],
  "a sheet signed with a stranger's key": [DEAL + 1, "stranger"],
  "a sheet for another request": [DEAL + 1, "older"],
};

test("the page here is a tree: an element that is thrown away is not found again", () => {
  const page = LivePage.open(PAGE_HTML, `${BASE}/`);
  const [chiro, body, sheet] = ["settle-chiro", "settle-result-body", "settle-result"].map((id) => page.getElementById(id));
  assert.deepEqual([chiro.parentElement, body.parentElement], [sheet, sheet]);
  body.replaceChildren(chiro);
  assert.equal(page.querySelector("#settle-chiro"), chiro);
  assert.equal(chiro.parentElement, body);
  body.replaceChildren();
  assert.equal(page.querySelector("#settle-chiro"), null);
});

for (const [between, act] of Object.entries(BETWEEN)) {
  test(`a deal, ${between}, a deal, and a third: each drawn whole`, async () => {
    const visit = new Visit();
    await visit.settle(DEAL);
    visit.assertWhole();
    await act(visit);
    if (between === "another team") {
      // JP's site has no sealed terms: his sheet is cut and sealed, with the public quotes on its slip
      const seen = await visit.settle(4500);
      assert.equal(seen.step, "deal");
      assert.equal(named(visit.$("settle-result"), "chiro-cut").length, 1);
      assert.equal(named(visit.$("settle-result"), "chiro-seal").length, 1);
      visit.board.choose("tomas");
    }
    await visit.settle(DEAL + 1);
    visit.assertWhole();
    await act(visit);
    visit.board.choose("tomas");
    await visit.settle(DEAL + 2);
    visit.assertWhole();
  });
}

for (const [next, [cap, how]] of Object.entries(NEXT)) {
  test(`${next} is drawn after a deal as it is when it comes first`, async () => {
    const first = await new Visit().settle(cap, how);
    for (const [between, act] of Object.entries(BETWEEN)) {
      const visit = new Visit();
      await visit.settle(DEAL);
      await act(visit);
      visit.board.choose("tomas");
      assert.deepEqual(await visit.settle(cap, how), first, `After a deal and ${between}.`);
    }
  });
}

test("a recorded run's deal, then live ones on the same board: each drawn whole", async () => {
  App.recordedDay = "2026-12-24T12:00:00";
  try {
    const replay = {deadlineDays: 28, log: []};
    const visit = new Visit({replay: replay});
    await visit.settle(DEAL);
    visit.assertWhole();
    visit.board.ask();
    visit.board.choose("tomas");
    await visit.settle(DEAL + 1);
    visit.assertWhole();
    // and with the recording over, on the visitor's own AI
    visit.board.replay = null;
    visit.board.ask();
    visit.board.choose("tomas");
    await visit.settle(DEAL + 2);
    visit.assertWhole();
  } finally {
    App.recordedDay = null;
  }
});

/**
 * Break the drawing of the next sheets, as a fault in the page's code would.
 *
 * :return: {said, mend}: what the page told the console, and a function that mends it.
 */
function breakDrawing() {
  const kept = [Letters.build, console.error];
  const said = [];
  Letters.build = () => {
    throw new TypeError("a fault in the page");
  };
  console.error = (...words) => said.push(words.join(" "));
  return {said: said, mend: () => {
    [Letters.build, console.error] = kept;
  }};
}

test("a sheet that cannot be drawn: one line says so, Settle is on for the same terms, and the signed sheet can be downloaded", async () => {
  for (const before of [null, DEAL]) {
    const visit = new Visit();
    if (before) {
      await visit.settle(before);
    }
    const broken = breakDrawing();
    let seen;
    try {
      seen = await visit.settle(DEAL + 1);
      // the board shows the step again whenever anything on it changes: nothing is thrown at it
      visit.board.choose("jp");
      visit.board.choose("tomas");
      visit.set("settle-without", true);
    } finally {
      broken.mend();
    }
    assert.ok(broken.said.every((line) => line === "The sheet could not be shown. TypeError: a fault in the page"), broken.said.join("\n"));
    assert.deepEqual([seen.sheet, seen.step, seen.settle, seen.needs], ["none", null, "on", ""]);
    const message = visit.$("settle-message");
    const link = message.children[1];
    assert.equal(message.children.map((part) => part.textContent ?? part).join(""), "Tally House signed its answer, but this page could not show the sheet. Press Settle terms again, or download the signed sheet (JSON).");
    assert.equal(message.focused, true, "The focus is not on the line.");
    // what is downloaded is the sheet that came, and its signature checks
    const signed = JSON.parse(decodeURIComponent(link.getAttribute("href").replace(/^data:application\/json;charset=utf-8,/, "")));
    assert.equal(link.getAttribute("download"), `guild-street-sheet-${signed.receipt.id}.json`);
    assert.equal((await verifyReceipt(signed, signing(keys))).ok, true);
    // the same terms again, with a nonce of their own
    const sent = visit.step.answer.body;
    assert.equal(visit.$("settle-button").disabled, false);
    await visit.settle(DEAL + 1);
    visit.assertWhole();
    assert.equal(message.textContent, "");
    assert.notEqual(visit.step.answer.body.nonce, sent.nonce);
    assert.equal(SettleTerms.questionText(visit.step.answer.body), SettleTerms.questionText(sent));
  }
});

test("a sheet that cannot be drawn and is not to be relied on: the line says that too", async () => {
  const lines = {
    forged: "An answer came, but this page could not show the sheet, and its signature did not check in this browser. Do not rely on it. Press Settle terms again, or download the sheet as it came (JSON).",
    older: "Tally House signed an answer, but for another request, and this page could not show the sheet. Do not rely on it. Press Settle terms again, or download the signed sheet (JSON).",
  };
  for (const [how, line] of Object.entries(lines)) {
    const visit = new Visit();
    const kept = [visit.step.verifyParts, console.error];
    visit.step.verifyParts = () => {
      throw new TypeError("a fault in the page");
    };
    console.error = () => {};
    try {
      const seen = await visit.settle(DEAL, how);
      assert.deepEqual([seen.sheet, seen.step, seen.settle], ["none", null, "on"]);
      assert.equal(visit.$("settle-message").children.map((part) => part.textContent ?? part).join(""), line);
    } finally {
      [visit.step.verifyParts, console.error] = kept;
    }
  }
});

test("a signed answer that is no term sheet this page can read gets the same line, not a page that waits", async () => {
  const visit = new Visit();
  const [readAnswer, tell] = [SettleTerms.readAnswer, console.error];
  const said = [];
  console.error = (...words) => said.push(words.join(" "));
  SettleTerms.readAnswer = (status, json) => {
    // a deal whose dates are written another way
    for (const member of json.receipt.members) {
      for (const item of member.packages) {
        delete item.start;
      }
    }
    return readAnswer(status, json);
  };
  try {
    const seen = await visit.settle(DEAL);
    assert.deepEqual([seen.sheet, seen.step, seen.settle], ["none", null, "on"]);
    assert.equal(visit.$("settle-button").textContent, "Settle terms");
    assert.match(String(visit.$("settle-message").children[0]), /^An answer came, but this page could not show the sheet/);
    assert.equal(said.length, 1);
  } finally {
    [SettleTerms.readAnswer, console.error] = [readAnswer, tell];
  }
});
