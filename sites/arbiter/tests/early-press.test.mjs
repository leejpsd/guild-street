// "Check my folder" and "Try it" pressed before the page's code has loaded (QA 12/24, defect 2):
// the browser sends no form of this page, nothing goes into the address, and the press is acted
// on once the code is there. js/early-press.js runs here as the browser runs it, a plain script on
// the stand-in page; the page that acts is the real one, on an arbiter that answers nothing.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";
import { ArbiterActions, ArbiterApi, DEVELOPERS_HTML, PAGE_HTML, ROOT, SITE } from "./site_harness.mjs";
import { TryItPage } from "./try_it_page.mjs";

// The one stand-in page here holds the parts of both, as the page did before the developers' part
// moved out of it: what is held and acted on is the same script and the same two starts.
globalThis.document = StubDocument.fromHtml(PAGE_HTML + DEVELOPERS_HTML, "http://localhost:8091/");
const { CountingBoard } = await import("../js/counting-board.js");
const { Developers } = await import("../js/developers.js");
const { Dom } = await import("../js/dom.js");
const { TryIt } = await import("../js/landing.js");
const { PriceLine } = await import("../js/price-line.js");

/**
 * Presses that come before the page's code.
 */
class EarlyPressTest {
  static WAIT = "The page is still loading. No need to press again.";

  /**
   * The two controls that hold a press, one on each page, with where the page says so (data-early).
   */
  static HELD = {"check-form": "check-result", "try-go": "try-status"};

  /**
   * Run js/early-press.js on the stand-in page, with nothing said yet.
   *
   * :return: The handlers it set, by event name.
   */
  static async early() {
    const handlers = {};
    new Function("document", await readFile(new URL("js/early-press.js", SITE), "utf8"))({
      addEventListener: (name, handler) => {
        handlers[name] = handler;
      },
      getElementById: (id) => document.getElementById(id),
    });
    for (const [id, says] of Object.entries(EarlyPressTest.HELD)) {
      document.getElementById(id).dataset.early = says;
      document.getElementById(says).textContent = "";
    }
    return handlers;
  }

  /**
   * Send the folder form.
   *
   * :param handlers: From early().
   * :return: True when the browser would send it.
   */
  static send(handlers) {
    const event = {target: document.getElementById("check-form"), defaultPrevented: false, preventDefault: () => {
      event.defaultPrevented = true;
    }};
    handlers.submit(event);
    return !event.defaultPrevented;
  }

  /**
   * Every form is method="dialog", which does nothing outside a dialog, so no browser sends one
   * without scripts either. The early script is the members' own and no module, and comes before
   * anything a visitor can press: first in the body, after the one that takes an address to where
   * its place is now. It names the elements its page has.
   */
  static async testMarkup() {
    const pages = {
      "try-go": [PAGE_HTML, /<body class="hall">\s*<script src="js\/old-places\.js"><\/script>\s*<script src="js\/early-press\.js"><\/script>/],
      "check-form": [DEVELOPERS_HTML, /<body class="hall back-room">\s*<script src="js\/early-press\.js"><\/script>/],
    };
    for (const [id, [html, first]] of Object.entries(pages)) {
      const page = html.replace(/<!--[\s\S]*?-->/g, "");
      const says = EarlyPressTest.HELD[id];
      const forms = page.match(/<form\b[^>]*>/g);
      assert.equal(forms.length, 1);
      assert.match(forms[0], / method="dialog"/);
      assert.match(page, new RegExp(`<(?:form|button) id="${id}"[^>]* data-early="${says}"`));
      assert.match(page, new RegExp(` id="${says}"[^>]* role="status"`));
      assert.equal(page.match(/data-early=/g).length, 1);
      assert.match(page, first);
    }
    assert.equal(await readFile(new URL("js/early-press.js", SITE), "utf8"), await readFile(new URL("members/template/early-press.js", ROOT), "utf8"));
  }

  /**
   * Both pressed early: neither is lost, each says the page is loading, and the page's code acts
   * on each once.
   */
  static async testHeldThenActedOn() {
    const handlers = await EarlyPressTest.early();
    const at = (id) => document.getElementById(id);
    at("check-site").value = "https://your-site.example/deals/";
    assert.equal(EarlyPressTest.send(handlers), false);
    handlers.click({target: {closest: () => at("try-go")}});
    handlers.click({target: {closest: () => at("try-go")}});
    handlers.click({target: {closest: () => null}});
    for (const says of Object.values(EarlyPressTest.HELD)) {
      assert.equal(at(says).textContent, EarlyPressTest.WAIT);
    }
    for (const selector of ["[data-config]", "[data-rule]", "[data-api-href]", "[data-seller-href]"]) {
      document.provide(selector, []);
    }
    // The counting table is a picture: its parts are named, and it draws nothing here.
    TryItPage.furnish();
    const [check, quote, example] = [ArbiterActions.check, ArbiterApi.quote, TryIt.prototype.tryExample];
    const drawn = [[CountingBoard.prototype, "reset"], [CountingBoard.prototype, "refit"], [PriceLine.prototype, "start"]].map(([owner, name]) => {
      const was = owner[name];
      owner[name] = () => {};
      return () => {
        owner[name] = was;
      };
    });
    const checked = [];
    let tried = 0;
    ArbiterActions.check = async (args) => {
      checked.push(args);
      return {ok: false, reason: "No arbiter here."};
    };
    ArbiterApi.quote = async () => ({status: 0, body: null});
    TryIt.prototype.tryExample = () => {
      tried += 1;
    };
    try {
      Developers.start();
      new TryIt().start();
      await new Promise((resolve) => setTimeout(resolve, 5));
      assert.deepEqual(checked, [{site: "https://your-site.example/deals/"}]);
      assert.equal(tried, 1);
      assert.equal(at("check-result").children[0].textContent, "No arbiter here.");
      // From now on the presses are the code's own: nothing is held, and nothing runs twice.
      handlers.click({target: {closest: () => at("try-go")}});
      for (const id of Object.keys(EarlyPressTest.HELD)) {
        assert.ok(!at(id).dataset.held && !at(id).dataset.early);
      }
      Developers.start();
      new TryIt().start();
      assert.equal(checked.length, 1);
      assert.equal(tried, 1);
    } finally {
      ArbiterActions.check = check;
      ArbiterApi.quote = quote;
      TryIt.prototype.tryExample = example;
      drawn.forEach((putBack) => putBack());
      delete globalThis.window;
    }
  }

  /**
   * Typing in the field after an early press lets go of it.
   */
  static async testLetGo() {
    const handlers = await EarlyPressTest.early();
    EarlyPressTest.send(handlers);
    handlers.input({target: {form: document.getElementById("check-form")}});
    assert.equal(document.getElementById("check-result").textContent, "");
    assert.equal(Dom.takeHeld(document.getElementById("check-form")), false);
    handlers.input({target: {form: null}});
  }
}

test("without scripts no form can be sent, and the early script is the members' own", EarlyPressTest.testMarkup);
test("\"Check my folder\" and \"Try it\" pressed early are held, and acted on once", EarlyPressTest.testHeldThenActedOn);
test("an early press is let go when the visitor types", EarlyPressTest.testLetGo);
