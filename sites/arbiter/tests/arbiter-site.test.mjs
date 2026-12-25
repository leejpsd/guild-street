// Checks the arbiter site's own parts (planning/arbiter-service-design.md, sections 3, 4,
// 5 and 9.2): the list of registered sites, the settle window and the path of a private
// limit through it, the seal tool, the page-code buyer, the sample sellers, which modules
// may read what a visitor types, the landing page's snippets, and the generated files.
// The window and the pages talk to an arbiter in memory that runs the real server code
// (tests/site_harness.mjs, FakeArbiter).
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { deal } from "../../../services/arbiter/src/deal.js";
import { publicKeySet, sealingKeyOf } from "../../../services/arbiter/src/keys.js";
import { checkOffer, sealablePart } from "../../../services/arbiter/src/offer-data.js";
import { checkPrivateTerms } from "../../../services/arbiter/src/private-terms.js";
import { openTerms, publicDigest } from "../../../services/arbiter/src/sealed-terms.js";
import { TERMS } from "../../../services/arbiter/src/terms.js";
import { OfferSealer } from "../../../tools/seal-offer-terms.mjs";
import { DEVELOPERS_HTML, FakeArbiter, Harness, NOW, PAGE_HTML, RegisteredOrigins, ROOT, SITE, TermSheet, config } from "./site_harness.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";

const { SettleWindow } = await import("../bridge/settle-window.js");
const { SealPage, SealTool } = await import("../js/seal-tool.js");
const { Developers } = await import("../js/developers.js");
const { FirstScreen } = await import("../js/pixel-scale.js");
const { CountingBoard } = await import("../js/counting-board.js");

/**
 * The calling site in these tests: the scratch caller registered for this machine.
 */
const CALLER = "http://127.0.0.1:8086";

/**
 * A budget with cents, so its text cannot turn up by chance in a hex receipt id. EUR
 * 305.37 with up to 100% upfront settles as EUR 305 does in the worked example: 15% off,
 * EUR 302.60.
 */
const CAP_TEXT = "305.37";

/**
 * Read a JSON file of this repository.
 *
 * :param relative: Its path from the repository root.
 * :return: The parsed value.
 */
async function json(relative) {
  return JSON.parse(await readFile(new URL(relative, ROOT), "utf8"));
}

/**
 * The sample sellers' private terms, as their files hold them.
 *
 * :return: A map of id to the sealable part.
 */
async function privateTerms() {
  const terms = new Map();
  for (const seller of config.SAMPLE_SELLERS) {
    terms.set(seller.id, sealablePart(await json(`tools/sample-sellers/${seller.id}.private.json`)));
  }
  return terms;
}

/**
 * Load the local development keys, when this machine has them and they are the ones the
 * site was built with.
 *
 * :param t: The test context, to skip without them.
 * :return: The imported keys with keySet, or null after skipping.
 */
async function developmentKeys(t) {
  let keys;
  try {
    const { loadArbiterKeys } = await import("../../../services/arbiter/src/node-keys.mjs");
    keys = (await loadArbiterKeys({})).keys;
  } catch (error) {
    t.skip("No development keys on this machine (npm run keys:arbiter makes them).");
    return null;
  }
  if (keys.signing.kid !== config.ARBITER_SIGNING_KEYS.keys[0].kid || keys.sealing.kid !== config.ARBITER_SEALING_KEY.kid) {
    t.skip("The development keys here are not the ones this site was built with.");
    return null;
  }
  return Object.assign(keys, {keySet: publicKeySet(keys)});
}

/**
 * Run a settle window against an arbiter in memory, with the window's own document.
 */
class WindowRun {
  /**
   * Start a window for a request.
   *
   * :param arbiter: The FakeArbiter.
   * :param args: The public request the assistant passes.
   * :return: The run, with its window and the promise of its result.
   */
  static async start(arbiter, args = {sellers: config.EXAMPLE_REQUEST.sellers}) {
    const run = new WindowRun();
    run.saved = {document: globalThis.document, fetch: globalThis.fetch, keys: TermSheet.pinnedKeys};
    globalThis.document = Harness.windowDocument();
    globalThis.fetch = arbiter.fetch;
    TermSheet.pinnedKeys = arbiter.keys.keySet;
    run.result = SettleWindow.start(args, {callerOrigin: CALLER, requestId: "test-1"});
    run.window = SettleWindow.last;
    await Harness.until(() => run.window.form !== undefined || run.window.held !== null || run.window.done, "the window's quote");
    return run;
  }

  /**
   * Type limits and settle, then wait for the answer.
   *
   * :param cap: The budget cap's text.
   * :param upfront: The upfront share allowed, as the select's value.
   */
  async settle(cap, upfront = "0") {
    this.window.form.cap.value = cap;
    if (this.window.form.upfront) {
      this.window.form.upfront.value = upfront;
    }
    await this.window.settle({preventDefault() {}});
  }

  /**
   * Put back what the run replaced, and end a window a failed test left open.
   */
  restore() {
    if (!this.window.done) {
      this.window.end({ok: false, reason: "The test ended."});
    }
    globalThis.document = this.saved.document;
    globalThis.fetch = this.saved.fetch;
    TermSheet.pinnedKeys = this.saved.keys;
  }
}

/**
 * Tests of the arbiter site.
 */
class ArbiterSiteTest {
  /**
   * registered-origins.json is valid: exact origins, the local list on this machine only,
   * the production list https only, and never "*". The bridge picks the list by where it
   * runs, and refuses a file that is not valid.
   */
  static async testRegisteredOriginsFile() {
    const file = await json("sites/arbiter/registered-origins.json");
    assert.deepEqual(RegisteredOrigins.problems(file), []);
    assert.ok(!JSON.stringify([file.local, file.production]).includes("*"));
    assert.ok(file.local.includes("http://127.0.0.1:8080"), "Guild Street's desk is registered on this machine.");
    assert.ok(file.local.includes(CALLER));
    assert.deepEqual(RegisteredOrigins.listFor(file, "http://localhost:8091/js/registered-origins.js"), file.local);
    assert.deepEqual(RegisteredOrigins.listFor(file, "http://[::1]:8091/bridge/bridge-actions.js"), file.local);
    assert.deepEqual(RegisteredOrigins.listFor(file, "https://arbiter.guildstreet.site/js/registered-origins.js"), file.production);
    // Each kind of bad entry is refused, and a bad file shares the window with nobody.
    const bad = [
      [{about: "x", local: ["*"], production: []}, "\"local[0]\" is \"*\""],
      [{about: "x", local: [], production: ["*"]}, "\"production[0]\" is \"*\""],
      [{about: "x", local: ["http://localhost:8081/"], production: []}, "must be an exact origin"],
      [{about: "x", local: [], production: ["http://partner.example"]}, "must be an https origin"],
      [{about: "x", local: [], production: ["https://localhost:8443"]}, "must be an https origin"],
      [{about: "x", local: ["https://partner.example"], production: []}, "must be on localhost"],
      [{about: "x", local: ["http://localhost:8081", "http://localhost:8081"], production: []}, "twice"],
      [{about: "x", local: [], production: [], callers: []}, "unknown field"],
      [{local: [], production: []}, "\"about\""],
    ];
    for (const [value, words] of bad) {
      const problems = RegisteredOrigins.problems(value);
      assert.ok(problems.some((problem) => problem.includes(words)), `${JSON.stringify(value)}: ${problems.join(" ")}`);
      assert.deepEqual(RegisteredOrigins.listFor(value, "http://localhost:8091/"), []);
    }
  }

  /**
   * The bridge reads the file when it loads: an unreadable or invalid file registers the
   * window for nobody, while the reads stay shared with every site.
   */
  static async testWindowFailsClosed() {
    const saved = {fetch: globalThis.fetch, site: RegisteredOrigins.site};
    RegisteredOrigins.site = "http://localhost:8091/js/registered-origins.js";
    try {
      globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
      };
      assert.deepEqual(await RegisteredOrigins.load(), []);
      globalThis.fetch = async () => new Response("not json", {status: 200});
      assert.deepEqual(await RegisteredOrigins.load(), []);
      globalThis.fetch = async () => new Response(JSON.stringify({about: "x", local: ["*"], production: []}), {status: 200});
      assert.deepEqual(await RegisteredOrigins.load(), []);
      globalThis.fetch = async () => new Response("", {status: 404});
      assert.deepEqual(await RegisteredOrigins.load(), []);
      const { registerActions } = await import("../bridge/bridge-actions.js");
      const shared = await Harness.definitions(registerActions);
      assert.deepEqual(shared.get("settle_terms").callerOrigins, []);
      assert.deepEqual(shared.get("quote_sellers").callerOrigins, ["*"]);
    } finally {
      globalThis.fetch = saved.fetch;
      RegisteredOrigins.site = saved.site;
    }
  }

  /**
   * The path of a private limit: the window reads public prices, the visitor types the
   * cap here, and exactly one request carries it, POST /deal to the arbiter. The result
   * that goes back to the calling site holds code-written lines and the receipt id: every
   * amount is the receipt's own display text, and no limit is in it.
   */
  static async testCapGoesOnlyToDeal() {
    const arbiter = await FakeArbiter.create();
    const run = await WindowRun.start(arbiter);
    try {
      const page = Harness.text(document.body);
      assert.ok(page.includes(`The assistant on ${new URL(CALLER).host} asked the arbiter to settle terms with the sellers below.`), "The window does not name the calling site.");
      assert.ok(page.includes("Type your limits here, not in the chat."));
      assert.ok(page.includes("This window stays open for 2 minutes 30 seconds from when the assistant asked"));
      assert.ok(page.includes("€356"), "The window does not show the public total from the quote.");
      assert.equal(arbiter.requests.length, 1, "The window sent more than the quote before the visitor settled.");
      assert.equal(arbiter.requests[0].url, `${config.ARBITER_URL}quote`);
      assert.ok(!("mandate" in JSON.parse(arbiter.requests[0].body)));
      await run.settle(CAP_TEXT, "100");
      // Exactly one request carries the cap, or any part of the mandate: POST /deal.
      const carrying = arbiter.carrying(CAP_TEXT);
      assert.equal(carrying.length, 1);
      assert.equal(carrying[0].url, `${config.ARBITER_URL}deal`);
      assert.equal(carrying[0].method, "POST");
      for (const words of ["mandate", "budgetCap", "canGive", "upToPct"]) {
        assert.deepEqual(arbiter.carrying(words).map((request) => request.url), [`${config.ARBITER_URL}deal`]);
      }
      const sent = JSON.parse(carrying[0].body);
      assert.deepEqual(sent.mandate, {budgetCap: {amount: 305.37, currency: "EUR"}, canGive: {upfront: {upToPct: 100}, nonRefundable: false}});
      assert.equal(sent.via, CALLER);
      assert.match(sent.nonce, /^[A-Za-z0-9_-]{22}$/);
      assert.ok(run.window.check.ok, run.window.check.text);
      assert.equal(run.window.receipt.request.nonce, sent.nonce);
      run.window.sendButton.dispatch("click");
      const result = await run.result;
      assert.deepEqual(Object.keys(result), ["ok", "outcome", "receiptId", "summary", "note"]);
      const receipt = run.window.receipt;
      assert.equal(result.ok, true);
      assert.equal(result.outcome, "deal");
      assert.equal(result.receiptId, receipt.id);
      assert.deepEqual(result.summary, [
        "Deal, signed by the Guild Street arbiter.",
        "Harbor Inn (sample seller): €251.60 instead of €296.",
        "Lantern Walks (sample seller): €51 instead of €60.",
        "Total €302.60 instead of €356.",
        "Settled halfway between the discount the budget needed and the most the sellers' own terms allow, in steps of 2.5%: 15% off every public price.",
        "Changed: 100% of each seller's amount is paid upfront.",
      ]);
      // Each amount in the lines is the receipt's own display text.
      assert.equal(receipt.total.display, "€302.60");
      assert.deepEqual(receipt.sellers.map((seller) => [seller.amount.display, seller.publicQuote.display]), [["€251.60", "€296"], ["€51", "€60"]]);
      assert.ok(result.summary.includes(receipt.discount.text));
      const back = JSON.stringify(result);
      for (const words of [CAP_TEXT, "budgetCap", "canGive", "upToPct", "mandate", sent.nonce]) {
        assert.ok(!back.includes(words), `The result for the calling site holds "${words}".`);
      }
      assert.equal(arbiter.requests.length, 2, "The window sent something after the deal.");
      assert.equal(run.window.timer, null, "The countdown still runs after the window ended.");
    } finally {
      run.restore();
    }
  }

  /**
   * No deal: the lines say so and give the arbiter's hints, with no amount.
   */
  static async testNoDealSummary() {
    const arbiter = await FakeArbiter.create();
    const run = await WindowRun.start(arbiter);
    try {
      await run.settle("250");
      assert.ok(run.window.check.ok, run.window.check.text);
      assert.equal(run.window.receipt.outcome, "no-deal");
      run.window.sendButton.dispatch("click");
      const result = await run.result;
      assert.equal(result.ok, true);
      assert.equal(result.outcome, "no-deal");
      assert.match(result.summary[0], /^No deal, signed by the Guild Street arbiter/);
      assert.deepEqual(result.summary.slice(1), run.window.receipt.hints.map((hint) => hint.text));
      assert.ok(result.summary.length > 1);
      assert.doesNotMatch(JSON.stringify(result.summary), /€|250/);
    } finally {
      run.restore();
    }
  }

  /**
   * Don't send keeps the result in the window; Cancel sends nothing to the arbiter. Both
   * return ok false with a reason.
   */
  static async testDontSendAndCancel() {
    let arbiter = await FakeArbiter.create();
    let run = await WindowRun.start(arbiter);
    try {
      await run.settle(CAP_TEXT, "100");
      run.window.keepButton.dispatch("click");
      const kept = await run.result;
      assert.equal(kept.ok, false);
      assert.match(kept.reason, /chose not to send/);
      assert.deepEqual(Object.keys(kept), ["ok", "reason"]);
    } finally {
      run.restore();
    }
    arbiter = await FakeArbiter.create();
    run = await WindowRun.start(arbiter);
    try {
      run.window.form.cap.value = CAP_TEXT;
      run.window.cancelButton.dispatch("click");
      const cancelled = await run.result;
      assert.equal(cancelled.ok, false);
      assert.match(cancelled.reason, /cancelled/);
      assert.deepEqual(arbiter.carrying(CAP_TEXT), []);
      assert.deepEqual(arbiter.requests.map((request) => request.url), [`${config.ARBITER_URL}quote`]);
    } finally {
      run.restore();
    }
  }

  /**
   * A request the arbiter cannot settle gets no form: the window ends with the arbiter's
   * reason and sends no deal.
   */
  static async testRefusesBeforeTheForm() {
    const arbiter = await FakeArbiter.create();
    const sellers = structuredClone(config.EXAMPLE_REQUEST.sellers);
    sellers[0].items.push({id: "suite", quantity: 1});
    const run = await WindowRun.start(arbiter, {sellers: sellers});
    try {
      assert.equal(run.window.form, undefined, "The window showed the form for a request the arbiter refuses.");
      // The window stays open with the reason and a Close button (QA T40b, defect 7): the
      // result goes back only when the visitor closes it.
      assert.equal(run.window.done, false, "The window ended before the visitor could read why.");
      assert.match(Harness.text(document.body), /The arbiter cannot settle this request\..*Harbor Inn's offer has no item "suite"/);
      assert.equal(run.window.closeButton.textContent, "Close");
      run.window.closeButton.dispatch("click");
      const result = await run.result;
      assert.equal(result.ok, false);
      assert.match(result.reason, /The arbiter cannot settle this request\..*Harbor Inn's offer has no item "suite"/);
      assert.deepEqual(arbiter.requests.map((request) => request.url), [`${config.ARBITER_URL}quote`]);
    } finally {
      run.restore();
    }
  }

  /**
   * A seller whose site is down: the visitor and the assistant read a plain sentence, the
   * low-level error goes to the console only, and the window waits for Close.
   */
  static async testUnreadSellerIsToldPlainly() {
    const arbiter = await FakeArbiter.create();
    const down = config.SAMPLE_SELLERS[1].site;
    arbiter.down.add(down);
    const logged = [];
    const error = console.error;
    console.error = (...parts) => logged.push(parts.join(" "));
    let run;
    try {
      run = await WindowRun.start(arbiter);
      const text = Harness.text(document.body);
      assert.match(text, /The arbiter could not read a seller's offer\. Nothing was sent\./);
      assert.match(text, new RegExp(`Not read: ${new URL(down).host.replace(/[.[\]]/g, "\\$&")}\\.`));
      assert.doesNotMatch(text, /ECONNREFUSED/);
      assert.equal(run.window.done, false);
      run.window.closeButton.dispatch("click");
      const result = await run.result;
      assert.equal(result.ok, false);
      assert.match(result.reason, /^The arbiter could not read a seller's offer\. Nothing was sent\./);
      assert.doesNotMatch(result.reason, /ECONNREFUSED/);
      assert.ok(logged.some((line) => /ECONNREFUSED/.test(line)), "The low-level error is not in the console.");
    } finally {
      console.error = error;
      run?.restore();
    }
  }

  /**
   * An answer that does not check is never sent as a result: a changed receipt, and one
   * signed with a key this site was not built with.
   */
  static async testUncheckedAnswerIsNeverSent() {
    for (const kind of ["changed", "other-key"]) {
      const arbiter = await FakeArbiter.create();
      if (kind === "changed") {
        arbiter.tamper = (signed) => {
          signed.receipt.total.display = "€200";
        };
      }
      const run = await WindowRun.start(arbiter);
      if (kind === "other-key") {
        TermSheet.pinnedKeys = (await FakeArbiter.makeKeys()).keySet;
      }
      try {
        await run.settle(CAP_TEXT, "100");
        assert.equal(run.window.check.ok, false, kind);
        assert.equal(run.window.sendButton, undefined, `${kind}: the window offers to send an answer that does not check.`);
        assert.match(Harness.text(document.body), /Not verified/);
        run.window.send();
        assert.equal(run.window.done, false, `${kind}: send() ended the window.`);
        run.window.closeButton.dispatch("click");
        const result = await run.result;
        assert.equal(result.ok, false);
        assert.ok(!("summary" in result));
        assert.match(result.reason, kind === "changed" ? /signature does not check/ : /not built with/);
      } finally {
        run.restore();
      }
    }
  }

  /**
   * The window's own limit is under the caller's (QA T40b, defect 2): at LIMIT_MS it says
   * "Time is up" with a Close button, and answers timed-out when the visitor clicks Close
   * or after GRACE_MS, before the calling runtime's 3 minutes run out.
   */
  static async testTimeUp() {
    assert.equal(SettleWindow.LIMIT_MS, 150000);
    assert.equal(SettleWindow.CALLER_LIMIT_MS, 180000);
    assert.ok(SettleWindow.LIMIT_MS + SettleWindow.GRACE_MS < SettleWindow.CALLER_LIMIT_MS);
    // The caller's limit is the runtime's, for an execute request.
    const transport = await readFile(new URL("sites/arbiter/runtime/action-transport.js", ROOT), "utf8");
    assert.match(transport, /type === "execute" \? 180000 :/);
    const saved = {limit: SettleWindow.LIMIT_MS, tick: SettleWindow.TICK_MS, grace: SettleWindow.GRACE_MS};
    SettleWindow.LIMIT_MS = 300;
    SettleWindow.TICK_MS = 20;
    SettleWindow.GRACE_MS = 60000;
    const arbiter = await FakeArbiter.create();
    let run;
    try {
      // Before settling: Time is up, then Close.
      run = await WindowRun.start(arbiter);
      assert.match(Harness.text(document.body), /This window stays open for 0 seconds from when the assistant asked/);
      await Harness.until(() => run.window.timedOut, "the window's time limit");
      assert.equal(run.window.done, false, "The window ended before the visitor could read Time is up.");
      assert.match(Harness.text(document.body), /Time is up\nNothing was sent to the arbiter, and nothing goes back to the assistant on 127\.0\.0\.1:8086\. This window closes\./);
      run.window.closeButton.dispatch("click");
      const result = await run.result;
      assert.deepEqual(result, {ok: false, outcome: "timed-out", reason: "The arbiter's window ran out of time. Nothing was sent to the arbiter."});
      assert.deepEqual(arbiter.carrying("mandate"), []);
      run.restore();
      // After settling, without Send: the window answers by itself after GRACE_MS, and a
      // late click on Send does nothing.
      SettleWindow.LIMIT_MS = 60000;
      SettleWindow.GRACE_MS = 50;
      run = await WindowRun.start(arbiter);
      await run.settle(CAP_TEXT, "100");
      assert.ok(run.window.receipt);
      run.window.startedAt -= 60000;
      run.window.tick();
      assert.equal(run.window.timedOut, true);
      run.window.send();
      const late = await run.result;
      assert.equal(late.ok, false);
      assert.equal(late.outcome, "timed-out");
      assert.match(late.reason, /before the visitor chose to send the result/);
      assert.ok(!("summary" in late));
    } finally {
      SettleWindow.LIMIT_MS = saved.limit;
      SettleWindow.TICK_MS = saved.tick;
      SettleWindow.GRACE_MS = saved.grace;
      run?.restore();
    }
  }

  /**
   * The seal tool checks the offer and the terms with the arbiter's own rules, seals what
   * the arbiter opens, and sends nothing while it does so.
   */
  static async testSealToolSendsNothing() {
    const keys = await FakeArbiter.makeKeys();
    const saved = {fetch: globalThis.fetch, xhr: globalThis.XMLHttpRequest, socket: globalThis.WebSocket, recipient: SealTool.recipient, document: globalThis.document};
    const sent = [];
    globalThis.fetch = async (url) => {
      sent.push(String(url));
      throw new Error("The seal tool sent a request.");
    };
    globalThis.XMLHttpRequest = class {
      constructor() {
        sent.push("XMLHttpRequest");
      }
    };
    globalThis.WebSocket = class {
      constructor(url) {
        sent.push(String(url));
      }
    };
    SealTool.recipient = sealingKeyOf(keys.keySet);
    try {
      const offerText = await readFile(new URL("sites/arbiter-sellers/harbor-inn/offer.json", ROOT), "utf8");
      const offer = JSON.parse(offerText);
      const own = (await privateTerms()).get("harbor-inn");
      // Through the page, as a seller would: paste, read, type, seal.
      const html = await readFile(new URL("seal.html", SITE), "utf8");
      globalThis.document = StubDocument.fromHtml(html, "http://localhost:8091/seal.html");
      const kid = new StubElement("code");
      document.provide("[data-sealing-kid]", [kid]);
      const page = new SealPage();
      assert.equal(kid.textContent, SealTool.recipient.kid);
      page.text.value = offerText;
      await page.readOffer();
      assert.equal(page.termsSection.hidden, false, Harness.text(page.offerProblems));
      page.inputs.floor["room-night"].value = "104";
      page.inputs.floor.breakfast.value = "12";
      page.inputs.concessions.upfront.on.checked = true;
      page.inputs.concessions.upfront.discountPct.value = "4";
      page.inputs.concessions.upfront.minPct.value = "100";
      page.inputs.concessions.nonRefundable.on.checked = true;
      page.inputs.concessions.nonRefundable.discountPct.value = "6";
      await page.seal();
      assert.equal(page.resultSection.hidden, false, Harness.text(page.termsProblems));
      assert.match(page.download.href, /^blob:/);
      assert.equal(page.download.download, "sealed-terms.json");
      const envelope = JSON.parse(page.output.value);
      assert.equal(envelope.handle, "harbor-inn");
      assert.equal(envelope.kid, keys.sealing.kid);
      assert.equal(envelope.publicSha256, await publicDigest(offer));
      // Names only the plain terms hold. A short figure such as "104" is no test: the sealed
      // text is random letters and digits, and holds any three of them about once in 180 runs.
      assert.ok(!page.output.value.includes("room-night") && !page.output.value.includes("discountPct") && !page.output.value.includes("floor"), "The sealed file shows a term.");
      assert.deepEqual(await openTerms(envelope, {publicData: offer, handle: offer.id, file: "offer.json", sealing: keys.sealing}), own);
      // Bad input is refused with the field, never the value typed.
      page.inputs.concessions.upfront.discountPct.value = "64";
      page.inputs.floor.breakfast.value = "twelve";
      await page.seal();
      assert.equal(page.resultSection.hidden, true);
      const problems = Harness.text(page.termsProblems);
      assert.match(problems, /The lowest price of "Breakfast for one" must be an amount/);
      assert.ok(!problems.includes("twelve"));
      // p48: a comma means cents to one seller and thousands to another, so it is not guessed
      // ("12,50" was sealed as 1250).
      for (const typed of ["12,50", "1,200", "1 200", "1.200"]) {
        assert.ok(Number.isNaN(SealTool.amount(typed)), typed);
      }
      assert.deepEqual([" 12.50 ", "1200", "12.5", ""].map((typed) => SealTool.amount(typed)), [12.5, 1200, 12.5, null]);
      page.inputs.floor.breakfast.value = "12";
      const refused = SealTool.termsFrom(offer, page.values());
      // Named as the form names it, not by its JSON field (QA T40b, defect 9).
      assert.deepEqual(refused.problems, ["The discount for a share paid upfront must be a whole number from 1 to 50."]);
      assert.equal(SealTool.readable("\"concessions.upfront.minPct\" must be a whole number from 1 to 100.", offer), "The upfront share that earns the discount must be a whole number from 1 to 100.");
      assert.equal(SealTool.readable("\"concessions.deadline.minDays\" must be a whole number from 1 to 60.", offer), "The spare days that earn the discount must be a whole number from 1 to 60.");
      assert.equal(SealTool.readable("\"floor.breakfast\" must be a positive amount of at most 100000, with at most two decimals.", offer).startsWith("The lowest price of \"Breakfast for one\""), true);
      assert.equal(SealTool.readable("the discounts must add up to at most 50%.", offer), "The discounts must add up to at most 50%.");
      for (const term of TERMS) {
        assert.doesNotMatch(term.concession, /minPct|minDays|discountPct/, term.id);
      }
      assert.match(SealTool.parseOffer("{").problems[0], /not JSON/);
      assert.ok(SealTool.parseOffer(JSON.stringify(Object.assign({}, offer, {name: ""}))).problems.some((problem) => problem.startsWith("\"name\"")));
      assert.deepEqual(sent, [], "The seal tool sent a request while it sealed.");
    } finally {
      globalThis.fetch = saved.fetch;
      globalThis.XMLHttpRequest = saved.xhr;
      globalThis.WebSocket = saved.socket;
      SealTool.recipient = saved.recipient;
      globalThis.document = saved.document;
    }
  }

  /**
   * The seal tool takes a Guild Street member's or a moved shop's member.json too (p48): one
   * lowest hourly rate and the four terms a member always lists, checked with the arbiter's own
   * rules for members, sealed to what the arbiter opens for them, and nothing is sent.
   */
  static async testSealToolSealsAMember() {
    const keys = await FakeArbiter.makeKeys();
    const saved = {fetch: globalThis.fetch, recipient: SealTool.recipient, document: globalThis.document};
    const sent = [];
    globalThis.fetch = async (url) => {
      sent.push(String(url));
      throw new Error("The seal tool sent a request.");
    };
    SealTool.recipient = sealingKeyOf(keys.keySet);
    try {
      const memberText = await readFile(new URL("sites/members/mina/member.json", ROOT), "utf8");
      const member = JSON.parse(memberText);
      const html = await readFile(new URL("seal.html", SITE), "utf8");
      assert.match(html, /<label for="offer-file">Choose offer\.json or member\.json<\/label>/);
      globalThis.document = StubDocument.fromHtml(html, "http://localhost:8091/seal.html");
      document.provide("[data-sealing-kid]", [new StubElement("code")]);
      const page = new SealPage();
      page.text.value = memberText;
      await page.readOffer();
      assert.equal(page.termsSection.hidden, false, Harness.text(page.offerProblems));
      assert.match(Harness.text(page.offerProblems), new RegExp(`Read ${member.name} \\(${member.handle}\\): public rate ${member.rate.amount} USD an hour\\.`));
      assert.match(Harness.text(page.termsFields), new RegExp(`An hour of your work: public price ${member.rate.amount} USD\\.`));
      assert.deepEqual(Object.keys(page.inputs.floor), ["hour"]);
      assert.deepEqual(Object.keys(page.inputs.concessions), ["deadline", "upfront", "revisions", "portfolio"]);
      // Neither a lowest rate nor a discount: there is nothing to seal, and no file is the same.
      await page.seal();
      assert.equal(page.resultSection.hidden, true);
      assert.match(Harness.text(page.termsProblems), /Type a lowest price or choose a discount\. With neither there is nothing to seal: without sealed-terms\.json you settle at your public rate\./);
      // Nothing is guessed, and no value typed is repeated.
      for (const [typed, problem] of [
        ["50,25", /The lowest price of "An hour of your work" must be an amount in digits/],
        [String(member.rate.amount + 1), /The lowest price of "An hour of your work" is above your public rate\./],
      ]) {
        page.inputs.floor.hour.value = typed;
        await page.seal();
        assert.equal(page.resultSection.hidden, true, typed);
        assert.match(Harness.text(page.termsProblems), problem);
        assert.ok(!Harness.text(page.termsProblems).includes(typed), typed);
      }
      page.inputs.floor.hour.value = "50.25";
      page.inputs.concessions.upfront.on.checked = true;
      page.inputs.concessions.upfront.discountPct.value = "64";
      page.inputs.concessions.upfront.minPct.value = "50";
      page.inputs.concessions.deadline.on.checked = true;
      page.inputs.concessions.deadline.discountPct.value = "10";
      page.inputs.concessions.deadline.minDays.value = "0";
      await page.seal();
      assert.equal(page.resultSection.hidden, true);
      const problems = Harness.text(page.termsProblems);
      assert.match(problems, /The discount for a share paid upfront must be a whole number from 1 to 50\./);
      assert.match(problems, /The spare days that earn the discount must be a whole number from 1 to 90\./);
      page.inputs.concessions.upfront.discountPct.value = "5";
      page.inputs.concessions.deadline.minDays.value = "7";
      await page.seal();
      assert.equal(page.resultSection.hidden, false, Harness.text(page.termsProblems));
      assert.match(page.summary.textContent, /^Sealed for "mina" with the arbiter's key .*, bound to this member\.json \(SHA-256 .*\)\. Save it as sealed-terms\.json next to member\.json\. After any change to member\.json, seal again\.$/);
      const envelope = JSON.parse(page.output.value);
      assert.equal(envelope.handle, member.handle);
      assert.equal(envelope.publicSha256, await publicDigest(member));
      assert.ok(!/floor|discountPct|50\.25/.test(page.output.value), "The sealed file shows a term.");
      // What the arbiter opens for a member (services/arbiter/src/sellers/member.js).
      const opened = await openTerms(envelope, {publicData: member, sealing: keys.sealing});
      const options = {handle: member.handle, currency: member.rate.currency};
      options.sealSecret = "forbidden";
      assert.deepEqual(checkPrivateTerms(opened, options), []);
      // Read field by field: a private term's field written as a key is looked for under sites/.
      const {floorRate, concessions} = opened;
      assert.deepEqual([floorRate.amount, floorRate.currency, floorRate.per], [50.25, "USD", "hour"]);
      assert.deepEqual(Object.keys(concessions).sort(), ["deadlineSlack", "upfrontPayment"]);
      assert.deepEqual([concessions.deadlineSlack.discountPct, concessions.deadlineSlack.minDays], [10, 7]);
      assert.deepEqual([concessions.upfrontPayment.discountPct, concessions.upfrontPayment.minPct], [5, 50]);
      // An amount with cents has two digits of them, as the shop's own page writes it.
      assert.deepEqual([68.5, 70, 0.29, 1200.05].map((amount) => SealTool.price(amount)), ["68.50", "70", "0.29", "1200.05"]);
      page.text.value = JSON.stringify({...member, rate: {...member.rate, amount: 68.5}});
      page.file.files = [];
      await page.readOffer();
      assert.match(Harness.text(page.offerProblems), /public rate 68\.50 USD an hour\./);
      assert.match(Harness.text(page.termsFields), /public price 68\.50 USD\./);
      page.text.value = memberText;
      await page.readOffer();
      page.inputs.concessions.upfront.on.checked = true;
      page.inputs.concessions.upfront.discountPct.value = "5";
      page.inputs.concessions.upfront.minPct.value = "50";
      // Only discounts: the lowest rate is then the public one.
      page.inputs.floor.hour.value = "";
      const only = SealTool.termsFrom(page.offer, page.values());
      assert.deepEqual(only.problems, []);
      assert.equal(only.terms.floorRate.amount, member.rate.amount);
      // A file that is neither, or a member.json that lacks what the terms are bound to.
      assert.match(SealTool.parseOffer("[]").problems[0], /must hold one JSON object/);
      for (const change of [{handle: "Mina!"}, {name: ""}, {rate: {amount: "72", currency: "USD", per: "hour"}}, {rate: null}]) {
        const {problems: found} = SealTool.parseOffer(JSON.stringify({...member, ...change}));
        assert.equal(found.length, 1, JSON.stringify(change));
        assert.match(found[0], /^"(handle|name|rate)" /);
      }
      assert.deepEqual(sent, [], "The seal tool sent a request while it sealed.");
    } finally {
      globalThis.fetch = saved.fetch;
      SealTool.recipient = saved.recipient;
      globalThis.document = saved.document;
    }
  }

  /**
   * The page-code buyer is one fetch to POST /deal and one verifyReceipt, with this
   * arbiter's address and signing key inline, and verify.js next to it. It refuses a
   * receipt the pinned key did not sign, and with the development keys it settles the
   * worked example to EUR 302.60.
   *
   * :param t: The test context from node:test.
   */
  static async testBuyerExample(t) {
    const html = await readFile(new URL("examples/buyer.html", SITE), "utf8");
    const script = /<script type="module">([\s\S]*?)<\/script>/.exec(html)[1];
    assert.equal((script.match(/\bfetch\(/g) || []).length, 1);
    assert.equal((script.match(/\bverifyReceipt\(/g) || []).length, 1);
    assert.deepEqual([...script.matchAll(/import .* from "([^"]+)"/g)].map((match) => match[1]), ["./verify.js"]);
    assert.ok(script.includes(`const ARBITER = ${JSON.stringify(config.ARBITER_URL)};`));
    assert.ok(script.includes(`const PINNED_KEYS = ${JSON.stringify(config.ARBITER_SIGNING_KEYS)};`));
    assert.ok(script.includes(`const SELLERS = ${JSON.stringify(config.EXAMPLE_REQUEST.sellers)};`));
    const verify = await readFile(new URL("js/verify.js", SITE));
    assert.deepEqual(await readFile(new URL("examples/verify.js", SITE)), verify);
    assert.equal(createHash("sha256").update(verify).digest("hex"), config.VERIFY_JS_SHA256);
    // Run the page's script against an arbiter in memory.
    const folder = await mkdtemp(path.join(tmpdir(), "arbiter-buyer-"));
    const saved = {document: globalThis.document, fetch: globalThis.fetch};
    try {
      const file = path.join(folder, "buyer.mjs");
      await writeFile(file, script.replace("\"./verify.js\"", JSON.stringify(new URL("examples/verify.js", SITE).href)));
      globalThis.document = StubDocument.fromHtml(html, "http://localhost:8091/examples/buyer.html");
      document.querySelector("#budget").value = "305";
      document.querySelector("#upfront").checked = true;
      await import(pathToFileURL(file).href);
      const out = document.querySelector("#result");
      const settle = async (arbiter) => {
        globalThis.fetch = arbiter.fetch;
        out.textContent = "";
        document.querySelector("#buy").dispatch("submit");
        await Harness.until(() => out.textContent && out.textContent !== "Settling...", "the buyer's answer");
        return out.textContent;
      };
      // Signed with a key that is not the pinned one: not a receipt to rely on.
      const stranger = await settle(await FakeArbiter.create());
      assert.match(stranger, /^Not a receipt for this request: No key in the key set matches the signature's kid\. Do not rely on it\.$/);
      const keys = await developmentKeys(t);
      if (keys === null) {
        return;
      }
      const lines = (await settle(await FakeArbiter.create({keys: keys}))).split("\n");
      assert.deepEqual(lines.slice(0, 5), [
        "Deal: €302.60 instead of €356.",
        "Harbor Inn: €251.60",
        "Lantern Walks: €51",
        "Settled halfway between the discount the budget needed and the most the sellers' own terms allow, in steps of 2.5%: 15% off every public price.",
        "100% of each seller's amount is paid upfront.",
      ]);
      assert.match(lines[5], new RegExp(`^Receipt [0-9a-f]{32}, signature checked with key ${config.ARBITER_SIGNING_KEYS.keys[0].kid}\\.$`));
    } finally {
      globalThis.document = saved.document;
      globalThis.fetch = saved.fetch;
      await rm(folder, {recursive: true, force: true});
    }
  }

  /**
   * The sample sellers: each offer is valid and in its own folder, each sealed file is
   * bound to the arbiter's key in shared/ and to its own offer.json, and sealing again
   * gives the same file.
   */
  static async testSampleSellers() {
    const keySet = await json("shared/arbiter-keys.json");
    const terms = await privateTerms();
    const folders = (await readdir(new URL("sites/arbiter-sellers/", ROOT), {withFileTypes: true}))
      .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    assert.deepEqual(folders, config.SAMPLE_SELLERS.map((seller) => seller.id).sort());
    for (const seller of config.SAMPLE_SELLERS) {
      const offer = await json(`sites/arbiter-sellers/${seller.id}/offer.json`);
      assert.deepEqual(checkOffer(offer), []);
      assert.equal(offer.id, seller.id);
      assert.equal(offer.sample, true, `${seller.id} is invented, so its offer says sample.`);
      const envelope = await json(`sites/arbiter-sellers/${seller.id}/sealed-terms.json`);
      assert.equal(envelope.handle, seller.id);
      assert.equal(envelope.kid, sealingKeyOf(keySet).kid);
      assert.equal(envelope.publicSha256, await publicDigest(offer));
      const text = await readFile(new URL(`sites/arbiter-sellers/${seller.id}/sealed-terms.json`, ROOT), "utf8");
      const own = await json(`tools/sample-sellers/${seller.id}.private.json`);
      assert.equal(await OfferSealer.sealedFile(offer, own), text);
      for (const value of Object.values(terms.get(seller.id).floor)) {
        assert.ok(!text.includes(`"${value}"`) && !text.includes(`: ${value}`));
      }
      const page = await readFile(new URL(`sites/arbiter-sellers/${seller.id}/index.html`, ROOT), "utf8");
      assert.ok(page.includes("Sample seller"));
      assert.ok(page.includes("made up for the demo"));
      assert.ok(!page.includes(own.sealSecret), "The seller's page shows its sealSecret.");
    }
  }

  /**
   * With the development keys, each sample seller's sealed terms open to its private file,
   * and the worked example settles from the generated files to the figures of design
   * section 2.8, checked with the key the site pins.
   *
   * :param t: The test context from node:test.
   */
  static async testWorkedExampleFromTheGeneratedFiles(t) {
    const keys = await developmentKeys(t);
    if (keys === null) {
      return;
    }
    const terms = await privateTerms();
    const files = new Map();
    for (const seller of config.SAMPLE_SELLERS) {
      const offer = await json(`sites/arbiter-sellers/${seller.id}/offer.json`);
      const envelope = await json(`sites/arbiter-sellers/${seller.id}/sealed-terms.json`);
      assert.deepEqual(await openTerms(envelope, {publicData: offer, handle: offer.id, file: "offer.json", sealing: keys.sealing}), terms.get(seller.id));
      files.set(`${seller.site}offer.json`, offer);
      files.set(`${seller.site}sealed-terms.json`, envelope);
    }
    const deps = {
      now: () => NOW,
      fetchJson: async (url) => (files.has(url) ? {status: 200, json: structuredClone(files.get(url))} : {status: 404, json: null}),
      keys: keys,
      attempts: new MemoryAttemptCounter({limit: 1000}),
      issuer: config.ARBITER_URL,
    };
    const rows = [
      [330, {}, "halfway", "€320.40", ["€266.40", "€54"]],
      [305, {upfront: {upToPct: 100}}, "halfway", "€302.60", ["€251.60", "€51"]],
      [300, {upfront: {upToPct: 100}}, "budget-shared", "€300", ["€249.44", "€50.56"]],
    ];
    const saved = TermSheet.pinnedKeys;
    TermSheet.pinnedKeys = config.ARBITER_SIGNING_KEYS;
    try {
      for (const [cap, canGive, basis, total, amounts] of rows) {
        const sent = {sellers: config.EXAMPLE_REQUEST.sellers, deadline: null, nonce: `example${cap}`};
        const answer = await deal(Object.assign({format: "guild-arbiter-deal/1"}, sent, {mandate: {budgetCap: {amount: cap, currency: "EUR"}, canGive: canGive}}), deps, {caller: "test"});
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const check = await TermSheet.check(answer.body, sent);
        assert.equal(check.ok, true, check.text);
        const receipt = answer.body.receipt;
        assert.equal(receipt.basis, basis);
        assert.equal(receipt.total.display, total);
        assert.deepEqual(receipt.sellers.map((seller) => seller.amount.display), amounts);
        assert.deepEqual(receipt.sellers.map((seller) => seller.sealedTerms), ["used", "used"]);
      }
    } finally {
      TermSheet.pinnedKeys = saved;
    }
  }

  /**
   * What a visitor types as a limit is read only by the settle window and the try-it
   * form: the reads, the page's actions and site.js never import the private form, the
   * term sheet or the landing page's code, and only the window and the landing page
   * import the private form.
   */
  static async testPrivateFormIsNotTheAssistants() {
    const imports = async (file) => {
      const text = await readFile(file, "utf8");
      return [...text.matchAll(/^\s*import\s[^;]*?from\s*"([^"]+)"/gm)]
        .map((match) => match[1])
        .filter((target) => target.startsWith("."))
        .map((target) => fileURLToPath(new URL(target, pathToFileURL(file))));
    };
    const reach = async (start) => {
      const seen = new Set();
      const queue = [fileURLToPath(new URL(start, SITE))];
      while (queue.length) {
        const file = queue.shift();
        if (seen.has(file)) {
          continue;
        }
        seen.add(file);
        queue.push(...await imports(file));
      }
      return [...seen].map((file) => path.relative(fileURLToPath(SITE), file).split(path.sep).join("/"));
    };
    const privateModules = ["js/settle-form.js", "js/landing.js", "js/price-line.js", "js/term-sheet.js", "bridge/settle-window.js"];
    for (const start of ["site-actions.js", "site.js", "js/arbiter-actions.js", "js/seal-tool.js"]) {
      const reached = await reach(start);
      for (const module of privateModules) {
        assert.ok(!reached.includes(module), `${start} reaches ${module}.`);
      }
    }
    const importers = [];
    for (const folder of ["js", "bridge", "."]) {
      for (const name of await readdir(new URL(`${folder}/`, SITE))) {
        if (!name.endsWith(".js")) {
          continue;
        }
        const file = fileURLToPath(new URL(`${folder}/${name}`, SITE));
        if ((await imports(file)).some((target) => target.endsWith(`${path.sep}js${path.sep}settle-form.js`))) {
          importers.push(`${folder === "." ? "" : `${folder}/`}${name}`);
        }
      }
    }
    assert.deepEqual(importers.sort(), ["bridge/settle-window.js", "js/landing.js"]);
    // The private form imports nothing that could send: only element helpers and the terms.
    assert.deepEqual((await imports(fileURLToPath(new URL("js/settle-form.js", SITE)))).map((file) => path.basename(file)).sort(), ["dom.js", "terms.js"]);
  }

  /**
   * The developers' page fills in every address, key and limit from js/arbiter-config.js, and
   * its snippets name this arbiter's network, origin and key.
   */
  static async testDevelopersPage() {
    const values = Developers.configValues();
    for (const match of DEVELOPERS_HTML.matchAll(/data-config="([^"]+)"/g)) {
      assert.ok(values[match[1]], `developers.html asks for config value ${match[1]}, which developers.js does not have.`);
    }
    for (const match of DEVELOPERS_HTML.matchAll(/data-rule="([^"]+)"/g)) {
      assert.equal(typeof config.RULES[match[1]], "number", `developers.html asks for rule ${match[1]}.`);
    }
    const snippets = Developers.snippets();
    for (const name of Object.keys(snippets)) {
      assert.ok(DEVELOPERS_HTML.includes(`id="snippet-${name}"`), `developers.html has no place for the ${name} snippet.`);
    }
    assert.equal(Developers.toolName(config.NETWORK_URL), "guild_arbiter");
    assert.ok(snippets.hocon.includes(JSON.stringify(config.NETWORK_URL)));
    assert.ok(snippets.manifest.includes(JSON.stringify(new URL(config.SITE_URL).origin)));
    assert.ok(snippets.line.includes("Never put a budget or limit in the request"));
    assert.ok(snippets.page.includes(JSON.stringify(config.ARBITER_SIGNING_KEYS)));
    assert.ok(snippets.check.includes(`check_partner.mjs ${config.NETWORK_URL}`));
    // Each page says once, at its foot, that the sellers are samples, and shows no usage count
    // or testimonial. "Try it" and the assistant are on the visitor's page, the rest on the other.
    const sections = {
      "index.html": [PAGE_HTML, ["try", "assistant"]],
      "developers.html": [DEVELOPERS_HTML, ["how", "learn", "sell", "agent", "page", "receipts", "compare", "trust"]],
    };
    for (const [file, [html, ids]] of Object.entries(sections)) {
      assert.equal((html.match(/class="sample-notice"/g) || []).length, 1, file);
      assert.doesNotMatch(html, /trusted by|testimonial|teams use|users/i, file);
      assert.deepEqual([...html.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]), ids, file);
    }
    assert.ok(PAGE_HTML.includes('href="developers.html"'));
    // A folder check shows the arbiter's own words.
    const shown = Developers.checkResult({ok: true, ready: false, text: "Not ready: offer.json has 2 problems.", publicFile: {ok: false, problems: ["\"name\" must be text.", "\"items\" must list items."]}, sealedTerms: {state: "not-checked", text: "Not checked."}});
    assert.deepEqual(shown.map((element) => Harness.text(element)), ["Not ready: offer.json has 2 problems.", "\"name\" must be text.\n\"items\" must list items."]);
  }

  /**
   * Pre-deploy QA 12/22, F2: the street's picture pushed "Try it" below the first screen on
   * phones and in the video's window. Since 12/25 the whole counting table is kept there, so what
   * "Try it" moves is in view. The rule takes the lower edge of what is kept, with nothing drawn in.
   */
  static async testFirstScreen() {
    for (const [width, height, bottom, unit, short] of [
      [360, 800, 946.7, 2, true],
      [390, 844, 946.7, 2, true],
      [414, 896, 948, 2, true],
      [430, 1200, 946.7, 2, true],   // a phone's window is always the short one, at any height
      [820, 1180, 900, 3, true],     // and an upright tablet's
      [1536, 864, 953.6, 2.4, true],
      [1280, 720, 820, 2, true],
      [1440, 900, 821, 2, false],
      [1366, 768, 713.6, 1.6, false],
      [1440, 829, 821, 2, false],
      [1440, 828, 821, 2, true],
    ]) {
      assert.equal(FirstScreen.isShort(width, height, bottom, unit), short, `${width}x${height}`);
    }
    // A window shorter still takes as many rows of the street as it is missing, and no more:
    // the lower edge with the spaces drawn in, as measured in a 1366x650 window.
    assert.equal(FirstScreen.trim(650, 688, 2), 23);
    assert.equal(FirstScreen.trim(700, 688, 2), 0);
    assert.equal(FirstScreen.trim(690, 688, 2), 3);
    assert.equal(FirstScreen.trim(400, 688, 2), FirstScreen.TRIM);
    // The short street still shows the clock tower from its spire (row 5 of art/street.png) and
    // the hall's name in the frieze (down to row 132); at its shortest, the clock's face (from
    // row 31).
    const styles = await readFile(new URL("sites/arbiter/styles.css", ROOT), "utf8");
    const rule = /html\.is-short \{([^}]*)\}/.exec(styles)[1];
    const value = (name) => Number(new RegExp(`--${name}: (?:calc\\()?(\\d+)`).exec(rule)[1]);
    assert.match(rule, /--street-rows: calc\(130 - var\(--street-trim, 0\)\);/);
    assert.match(rule, /--street-from: calc\(4 \+ var\(--street-trim, 0\)\);/);
    assert.ok(value("street-from") + FirstScreen.TRIM < 31);
    assert.ok(value("street-from") <= 5);
    assert.ok(value("street-from") + value("street-rows") > 132);
    assert.ok(value("cornice-from") + value("cornice-rows") <= 22);
  }

  /**
   * The counting table in a window that changes width: a wide window's scale ran past a phone's edge.
   * It is laid out again with columns that fit, both ways; a settlement stays on it, each piece on its
   * own step; and while the pieces move it waits for them.
   */
  static testBoardRefits() {
    const element = () => {
      const styles = new Map();
      const classes = new Set();
      return {styles: styles, classes: classes, hidden: true, style: {setProperty: (name, value) => styles.set(name, value), removeProperty: (name) => styles.delete(name)}, classList: {add: (name) => classes.add(name), remove: (name) => classes.delete(name)}};
    };
    const at = (piece) => Number(piece.styles.get("--x"));
    const board = Object.create(CountingBoard.prototype);
    Object.assign(board, {need: element(), price: element(), wax: element(), cut: element(), running: null, shown: null, held: null, stale: false});
    let laid = 0;
    let room = [195, false];
    Object.assign(board, {
      measure: () => { board.cell = CountingBoard.fit(...room).cell; laid += 1; },
      label: () => {},
      caption: () => {},
      draw: () => {},
      onLetter: (side) => ({x: side, y: -30}),
    });
    // at rest: each side's piece on its own letter, and the pewter counter on 0%, the last column
    board.refit();
    assert.equal(board.cell, 14);
    assert.deepEqual([board.wax, board.need].map((piece) => piece.styles.get("--x")), ["theirs", "yours"]);
    assert.equal(at(board.price), CountingBoard.position(0, 2.5, 14));
    room = [720, true];
    board.refit();
    assert.equal(board.cell, 60);
    assert.equal(at(board.price), CountingBoard.position(0, 2.5, 60));
    // settled (the worked example: the budget needs 14.3%, the price is 15% off), then on a phone: the
    // counters on their steps, the wax on its band inside the scale and against the price
    board.shown = {needPct: 14.33, pricePct: 15, stepPct: 2.5, shared: false};
    for (const [window, cell] of [[[720, true], 60], [[195, false], 14]]) {
      room = window;
      board.refit();
      assert.equal(at(board.need), CountingBoard.position(14.33, 2.5, cell));
      assert.equal(at(board.price), CountingBoard.position(15, 2.5, cell));
      assert.equal(board.cut.hidden, false);
      assert.ok(board.wax.classes.has("is-laid"));
      assert.ok(at(board.wax) >= 0);
      assert.equal(at(board.wax) + Number(board.wax.styles.get("--w")), Math.round(CountingBoard.centre(15, 2.5, cell)));
    }
    // moving: nothing is laid out until the pieces stand still
    laid = 0;
    room = [720, true];
    board.running = [];
    board.refit();
    assert.deepEqual([laid, board.stale, board.cell], [0, true, 14]);
    board.running = null;
    board.refit();
    assert.deepEqual([laid, board.stale, board.cell], [1, false, 60]);
  }

  /**
   * Pre-deploy QA 12/22, F3: the sealed file's line holds a 43-character kid and a 64-character
   * SHA-256, which widened a phone's page; the sheet wraps long words.
   */
  static async testSealToolWraps() {
    const styles = await readFile(new URL("sites/arbiter/styles.css", ROOT), "utf8");
    assert.match(styles, /\.tool \{ overflow-wrap: anywhere; \}/);
    const page = await readFile(new URL("sites/arbiter/seal.html", ROOT), "utf8");
    const sheet = page.slice(page.indexOf('<main class="tool">'), page.indexOf("</main>"));
    for (const id of ["sealed-summary", "key-result", "key-compare"]) {
      assert.ok(sheet.includes(`id="${id}"`), id);
    }
  }

  /**
   * The assistant's Send plank is lettered like the others: its word is a ::after placed in per
   * cent of the button, so the button must be what it is placed against. Without that the word
   * was drawn under "Agents working for you" and the plank was blank (jury of 12/23).
   */
  static async testSendKeepsItsWord() {
    const styles = await readFile(new URL("sites/arbiter/styles.css", ROOT), "utf8");
    assert.match(styles, /\.is-lettered::after \{[^}]*position: absolute;/);
    assert.match(styles, /#agent-app \.ns-inputbar #ns-send \{\s*position: relative;/);
  }

  /**
   * The generated files are up to date: the copies of the arbiter's files, the settings,
   * the buyer example, the sellers' sealed terms and pages, the runtime and the test
   * helpers, with no file left over in runtime/.
   *
   * :param t: The test context from node:test.
   */
  static async testGeneratedFilesAreUpToDate(t) {
    let ArbiterSiteGenerator;
    try {
      ({ ArbiterSiteGenerator } = await import("../../../tools/gen-arbiter-site.mjs"));
    } catch (error) {
      t.skip("No tools/ next to this site, as in a downloaded copy.");
      return;
    }
    const built = await ArbiterSiteGenerator.files();
    for (const item of built.files) {
      const expected = Buffer.isBuffer(item.content) ? item.content : Buffer.from(item.content, "utf8");
      assert.ok((await readFile(item.file)).equals(expected), `${path.relative(fileURLToPath(ROOT), item.file)} is out of date. Run npm run build.`);
    }
    assert.deepEqual(await ArbiterSiteGenerator.leftovers(built.files), []);
  }
}

test("the assistant's Send button has its word on it", ArbiterSiteTest.testSendKeepsItsWord);
test("registered-origins.json lists exact origins, never \"*\", and a bad file shares nothing", ArbiterSiteTest.testRegisteredOriginsFile);
test("the bridge reads the registered sites when it loads, and fails closed", ArbiterSiteTest.testWindowFailsClosed);
test("the window sends the cap in one request, POST /deal, and returns lines without it", ArbiterSiteTest.testCapGoesOnlyToDeal);
test("no deal: the lines say so and give the arbiter's hints", ArbiterSiteTest.testNoDealSummary);
test("Don't send and Cancel return ok false, and Cancel sends nothing", ArbiterSiteTest.testDontSendAndCancel);
test("a request the arbiter refuses gets no form, and the window waits for Close", ArbiterSiteTest.testRefusesBeforeTheForm);
test("a seller whose site is down is told in plain words; the low-level error goes to the console", ArbiterSiteTest.testUnreadSellerIsToldPlainly);
test("an answer that does not check is never sent as a result", ArbiterSiteTest.testUncheckedAnswerIsNeverSent);
test("the window's 2 minutes 30 seconds end before the caller's 3 minutes: Time is up, then timed-out", ArbiterSiteTest.testTimeUp);
test("the seal tool seals what the arbiter opens, refuses bad terms by field, and sends nothing", ArbiterSiteTest.testSealToolSendsNothing);
test("the seal tool seals a member's or a moved shop's lowest rate from member.json (p48)", ArbiterSiteTest.testSealToolSealsAMember);
test("the buyer example is one fetch and one check, and refuses a receipt it cannot check", ArbiterSiteTest.testBuyerExample);
test("the sample sellers' offers are valid and their sealed terms bound to them", ArbiterSiteTest.testSampleSellers);
test("with the development keys, the worked example settles from the generated files", ArbiterSiteTest.testWorkedExampleFromTheGeneratedFiles);
test("only the window and the try-it form read what a visitor types as a limit", ArbiterSiteTest.testPrivateFormIsNotTheAssistants);
test("the developers' page fills in this arbiter's addresses, keys and limits", ArbiterSiteTest.testDevelopersPage);
test("F2: the counting table stays in the first screen: which windows get the short one, and what it keeps of the hall", ArbiterSiteTest.testFirstScreen);
test("the counting table is laid out again when the window changes width, both ways", ArbiterSiteTest.testBoardRefits);
test("F3: a sealed file's kid and digest wrap inside the seal tool's sheet", ArbiterSiteTest.testSealToolWraps);
test("the generated files are up to date", ArbiterSiteTest.testGeneratedFilesAreUpToDate);
