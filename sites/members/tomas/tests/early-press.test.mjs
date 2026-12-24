// Copied from members/template/tests/early-press.test.mjs by tools/gen-member.mjs. Edit the template, not this copy.
// "Get a quote" pressed before the page's code has loaded (QA 12/24, defect 2): the browser sends
// no form of this page, nothing goes into the address, and the press is answered once the code is
// there. early-press.js runs here as the browser runs it, a plain script on the stand-in page; the
// page that answers is the real one.
// Run from the repository root: node --test "sites/members/*/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Harness, MEMBER, MemberPage, PAGE_HTML } from "./site_harness.mjs";

/**
 * Presses that come before the page's code.
 */
class EarlyPressTest {
  static WAIT = "The page is still loading. No need to press again.";

  /**
   * Run early-press.js on the stand-in page, with nothing said yet.
   *
   * :return: {press(taken), change()}: press sends the quote form, as already taken by the
   *   page's code or not, and returns true when the browser would send it; change is the
   *   visitor changing a field.
   */
  static async early() {
    const handlers = {};
    const source = await readFile(new URL("../early-press.js", import.meta.url), "utf8");
    new Function("document", source)({
      addEventListener: (name, handler) => {
        handlers[name] = handler;
      },
      getElementById: (id) => document.getElementById(id),
    });
    const form = document.getElementById("quote-form");
    form.dataset.early = "quote-result";
    EarlyPressTest.result().replaceChildren();
    EarlyPressTest.result().textContent = "";
    return {
      form: form,
      press: (taken = false) => {
        const event = {target: form, defaultPrevented: taken, preventDefault: () => {
          event.defaultPrevented = true;
        }};
        handlers.submit(event);
        return !event.defaultPrevented;
      },
      change: () => handlers.input({target: {form: form}}),
    };
  }

  /**
   * The line under the form.
   *
   * :return: The element.
   */
  static result() {
    return document.getElementById("quote-result");
  }

  /**
   * Without any script no form can be sent: each is method="dialog", which does nothing outside
   * a dialog, and the page says why its form is still. The early script is a file, comes first
   * in the body and is no module; no script or handler is written into the page.
   */
  static testMarkup() {
    const page = PAGE_HTML.replace(/<!--[\s\S]*?-->/g, "");
    const forms = page.match(/<form\b[^>]*>/g);
    assert.equal(forms.length, 1);
    assert.match(forms[0], / id="quote-form"[^>]* method="dialog"[^>]* data-early="quote-result"/);
    assert.match(page, / id="quote-result"/);
    assert.match(page, /<noscript><p class="form-note">[^<]*needs JavaScript\.<\/p><\/noscript>/);
    assert.ok(page.slice(page.indexOf("<body>") + 6).trim().startsWith('<script src="early-press.js"></script>'));
    for (const [, tag, code] of page.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)) {
      assert.match(tag, / src="/);
      assert.equal(code, "");
    }
    assert.doesNotMatch(page, /<[a-z][^>]*\son[a-z]+\s*=/i);
  }

  /**
   * Pressed early, twice, the form is not sent and the page says it is loading. Once the page's
   * code is there it answers the press once, for what the visitor had chosen by then, and the
   * next press is the code's own.
   */
  static async testHeldThenAnswered() {
    const last = MEMBER.packages.at(-1);
    document.getElementById("quote-package").value = last.id;
    document.getElementById("quote-size").value = "large";
    const page = await EarlyPressTest.early();
    assert.equal(page.press(), false);
    assert.equal(page.press(), false);
    assert.equal(EarlyPressTest.result().textContent, EarlyPressTest.WAIT);
    const code = new MemberPage(document);
    const asked = [];
    const quote = code.quote.bind(code);
    code.quote = (args) => {
      asked.push(args);
      return quote(args);
    };
    const frames = [];
    const shown = [];
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    EarlyPressTest.result().scrollIntoView = (options) => shown.push(options);
    code.start();
    // The page grows above the form in its first frames; the answer then comes back into view.
    while (frames.length) {
      frames.shift()();
    }
    delete globalThis.requestAnimationFrame;
    assert.deepEqual(shown, [{block: "nearest"}]);
    assert.deepEqual(asked, [{packageId: last.id, size: "large"}]);
    assert.match(Harness.text(EarlyPressTest.result()), /With no deadline, the earliest finish is /);
    assert.ok(!page.form.dataset.held && !page.form.dataset.early);
    // Pressed again, the page's code has it; nothing is held any more.
    page.press(true);
    assert.ok(!page.form.dataset.held);
  }

  /**
   * A press the visitor changed a field after is let go, and with no press the code asks for
   * nothing by itself.
   */
  static async testLetGo() {
    const page = await EarlyPressTest.early();
    page.press();
    page.change();
    assert.equal(EarlyPressTest.result().textContent, "");
    const code = new MemberPage(document);
    code.quote = () => assert.fail("Nobody asked for a quote.");
    code.start();
    page.change();
  }
}

test("without scripts no form can be sent, and the page runs no inline script", EarlyPressTest.testMarkup);
test("a quote asked for early is held, and answered once the page's code is there", EarlyPressTest.testHeldThenAnswered);
test("an early press is let go when the visitor changes a field", EarlyPressTest.testLetGo);
