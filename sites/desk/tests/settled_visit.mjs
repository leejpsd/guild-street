// One visit to the Agreement step for the tests: the page as a tree (live_page.mjs), a board with two
// teams, the settle step on it, and Tally House's own code answering on the sample members' terms.
// second-deal.test.mjs and keep-sheet.test.mjs settle with it.
import assert from "node:assert/strict";
import { App, BASE, DeskHarness, PAGE_HTML, PrivateBudget, SettleStep, SettleTerms } from "./site_harness.mjs";
import { LivePage } from "./live_page.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { signReceipt } from "../../../services/arbiter/src/receipt.js";
import { settle } from "../../../services/arbiter/src/settle.js";
import { makeDeps, makeKeys, MINA_PAYS, SCENE_LABELS, SCENE_NOW, SCENE_SITES, sceneWeb, withoutConditions } from "../../../services/arbiter/tests/helpers.mjs";

const { Letters } = await import("../js/letters.js");
const { Figures } = await import("../js/figures.js");
const { KeepSheet } = await import("../js/keep-sheet.js");

export const keys = await makeKeys();
const other = await makeKeys();
const web = await sceneWeb(keys);
export const signing = (set) => ({keys: set.keySet.keys.filter((key) => key.use === "sig")});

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
export const find = (node, wanted) => DeskHarness.find(node, wanted);
export const named = (node, name) => find(node, (each) => String(each.className || "").split(" ").includes(name));

/** The rows a sheet, or its printed page, calls "Condition", as they are read. */
export const conditionRows = (node) => find(node, (each) => each.tag === "div" && each.children[0]?.textContent === "Condition").map((each) => DeskHarness.allTexts(each.children[1]).join(""));

/**
 * The board as the settle step reads it: two teams, with Tomás or with JP on the front end. Mina is in
 * both, with her site's rule on payment, as MemberRound.optionState() gives it.
 */
export class Board {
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
      work: [{...work("design", "mina", "Mina Park", "2027-01-04", "2027-01-08"), paymentRules: [MINA_PAYS]}, work("frontend", id, member, "2027-01-11", finish), work("copy", "aiko", "Aiko Tanaka", "2027-01-04", "2027-01-06")],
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
export class Visit {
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
   *   "older", its sheet answers another request; "before-conditions", an arbiter from before it
   *   read "conditions": it drops them unread and signs none of its own.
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
      let {status, body} = await settle(how === "older" ? {...asked, nonce: undefined} : asked, deps, {caller: "desk"});
      if (how === "before-conditions") {
        body = await signReceipt((await withoutConditions(body.receipt)).receipt, keys.signing);
      }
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
    // beside the seal, in this order: keep the sheet, the line for what a press did, then the way back,
    // which is one element for good. This window has no way to print.
    const next = named(sheet, "sheet-next");
    assert.deepEqual(next.map((node) => node.children.map((child) => child.id || child.tag)), [["keep-sheet", "p", "#agreement-back"]]);
    assert.equal(this.$("agreement-back").hidden, false);
    // and the page it prints is this sheet's, and the only one
    const receipt = this.step.answer.answer.signed.receipt;
    assert.deepEqual(this.page.body.children.filter((node) => node.id === "kept-sheet"), [KeepSheet.ready.article]);
    assert.equal(KeepSheet.ready.signed.receipt.id, receipt.id);
    assert.equal(this.board.shown.at(-1), "deal", "The Agreement step did not open.");
  }
}
