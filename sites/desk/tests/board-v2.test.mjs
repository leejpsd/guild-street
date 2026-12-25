// Checks what the v2 board (design/v2, ported in D1) adds to the desk's page: the
// signature line, dates in the board's own en-US words, the budget field's "$" and
// thousands comma, the street's cast over the board and what lights it, the folded
// request, one Edit per package, the model in use, and the chat's plain line for each
// change the assistant makes to the page.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionNotice } from "../runtime/action-notice.js";
import { App, AssistantMount, DeskHarness, Directory, PAGE_HTML, PrivateBudget, SettleStep, SettleTerms, StubElement } from "./site_harness.mjs";
import { Figures } from "../js/figures.js";

/**
 * The skin's rules as [selector, declarations] pairs, read from the file the page loads.
 */
const SKIN = [...(await readFile(new URL("../skin.css", import.meta.url), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((match) => [match[1].trim().replace(/\s+/g, " "), match[2].trim().replace(/\s+/g, " ")]);

/**
 * The declarations of every skin rule whose selector list has a part that matches.
 *
 * :param wanted: A RegExp tested against each comma-separated part of a selector.
 * :return: The declaration texts.
 */
function rulesFor(wanted) {
  return SKIN.filter(([selector]) => selector.split(",").some((part) => wanted.test(part.trim()))).map(([, declarations]) => declarations);
}

/**
 * The v2 board's own behaviour, one check per item of the developer list it covers.
 */
class BoardV2Test {
  /**
   * The signature's two sentences on a checked sheet (user decision, 12/13), with no dash: who signed
   * it is the letterhead, over the price and the amounts; that anyone can check it stands at the seal.
   */
  static testSignatureLine() {
    assert.equal(SettleStep.FROM, "Signed by Tally House");
    assert.equal(SettleTerms.SIGNED, "Anyone can check the signature.");
    assert.doesNotMatch(SettleStep.FROM + SettleTerms.SIGNED, /—/);
  }

  /**
   * Dates are written by code in en-US words, the same in any browser or system
   * language: "Sun, Jan 10, 2027". The folded request says "Due …" or "No deadline", and
   * the line under the date field says the date in the same words.
   */
  static testDatesInTheBoardsWords() {
    assert.equal(Figures.dayText("2027-01-10"), "Sun, Jan 10, 2027");
    assert.equal(Figures.dayText("2026-12-01"), "Tue, Dec 1, 2026");
    assert.equal(App.dueText("2027-01-10"), "Due Sun, Jan 10, 2027");
    assert.equal(App.dueText(""), "No deadline");
    assert.equal(App.dueText("2027-02-30"), "No deadline");
    // Figures.dayText reads its names from its own tables, never from Intl's locale data,
    // so no setting of the browser or the system can change the words.
    assert.doesNotMatch(Figures.dayText.toString(), /toLocale|Intl/);
    // On the page: before the board has packages the request is the full form; once it
    // has, it folds to one line with Edit.
    DeskHarness.clearBoard();
    App.page.recordRequest({request: "A landing page for our app in Japanese.", deadline: "2027-01-10"});
    assert.equal(document.getElementById("desk").getAttribute("data-started"), null);
    assert.equal(document.getElementById("request-summary-text").textContent, "A landing page for our app in Japanese.");
    assert.equal(document.getElementById("request-summary-due").textContent, "Due Sun, Jan 10, 2027");
    assert.equal(document.getElementById("deadline-text").textContent, "Sun, Jan 10, 2027");
    App.page.setWorkPackages([{kind: "design", size: "standard", label: "Landing page design"}]);
    assert.equal(document.getElementById("desk").getAttribute("data-started"), "");
    const edit = document.getElementById("request-edit");
    assert.equal(edit.textContent, "Edit");
    assert.equal(edit.getAttribute("aria-expanded"), "false");
    DeskHarness.clearFocus();
    edit.dispatch("click");
    assert.match(document.getElementById("request").className, /\bis-editing\b/);
    assert.equal(edit.textContent, "Done");
    assert.equal(edit.getAttribute("aria-expanded"), "true");
    assert.deepEqual(DeskHarness.focusedIds(), ["request-text"]);
    edit.dispatch("click");
    assert.doesNotMatch(document.getElementById("request").className, /\bis-editing\b/);
    App.page.recordRequest({deadline: ""});
    assert.equal(document.getElementById("request-summary-due").textContent, "No deadline");
    assert.equal(document.getElementById("deadline-text").textContent, "");
    App.page.recordRequest({request: "x"});
    DeskHarness.clearBoard();
  }

  /**
   * The budget field shows a fixed "$" and takes "3,800" as well as "3800"; leaving the
   * field writes the cap with its comma. The cap stays in the private store only.
   */
  static testBudgetFieldTakesACommaAndShowsDollars() {
    assert.ok(PAGE_HTML.includes('<span class="money-field"><span class="money-sign" aria-hidden="true">$</span><input class="input is-private input-figure" id="settle-cap"'));
    assert.ok(PAGE_HTML.includes('<label class="field-label" for="settle-cap">Budget cap <span class="unit">US dollars</span></label>'));
    for (const [typed, dollars] of [["3,800", 3800], ["3800", 3800], ["$3,800", 3800], [" 12,500 ", 12500], ["1,000,000", 1000000]]) {
      assert.deepEqual(PrivateBudget.set(typed), {ok: true}, typed);
      assert.equal(PrivateBudget.get(), dollars, typed);
    }
    for (const typed of ["3,80", "38,00", "3.800", "3,800.50", ",800", "about 5k"]) {
      assert.equal(PrivateBudget.set(typed).ok, false, typed);
      assert.equal(PrivateBudget.get(), 1000000, `${typed} changed the cap it had.`);
    }
    // In the settle step: typed as "3800", shown back as "3,800" once the visitor leaves.
    const field = document.getElementById("settle-cap");
    field.value = "3800";
    field.dispatch("input", {target: field});
    assert.equal(PrivateBudget.get(), 3800);
    field.dispatch("change", {target: field});
    assert.equal(field.value, "3,800");
    assert.equal(SettleStep.capText(1250000), "1,250,000");
    // A refused cap stays as typed, next to the reason.
    field.value = "3,80";
    field.dispatch("input", {target: field});
    field.dispatch("change", {target: field});
    assert.equal(field.value, "3,80");
    assert.equal(field.validationMessage, "Enter the budget cap as whole US dollars, such as 2,800.");
    field.value = "";
    field.dispatch("input", {target: field});
    assert.equal(PrivateBudget.get(), null);
  }

  /**
   * The street's cast over the board, from the round: the four drawn houses in the first
   * screen's order, then Tally House. Before any round nobody has a state; in a round a
   * shop is "answered" once its agent answered, "asking" while it has not, "not asked"
   * when the round did not ask it, "no answer" when it gave none. On Settle and the
   * Agreement only Tally House is lit.
   */
  static testCastFollowsTheRound() {
    assert.deepEqual(Directory.MEMBERS.map((member) => member.handle).sort(), ["aiko", "jp", "mina", "tomas"]);
    const words = (cast) => cast.map((entry) => [entry.handle, entry.house, entry.state, entry.word]);
    assert.deepEqual(words(App.castState(null, "scope")), [
      ["mina", "mina", null, ""],
      ["tomas", "tomas", null, ""],
      ["aiko", "aiko", null, ""],
      ["jp", "jp", null, ""],
      ["arbiter", "arbiter", null, "the arbiter"],
    ]);
    // While the page still reads Aiko's site ("reading"), her card shows no answer yet, so
    // her house is not lit yet either.
    const round = {members: [{handle: "mina", status: "stands"}, {handle: "tomas", status: "waiting"}, {handle: "aiko", status: "reading"}]};
    assert.deepEqual(words(App.castState(round, "members")), [
      ["mina", "mina", "answered", "answered"],
      ["tomas", "tomas", "asking", "asking"],
      ["aiko", "aiko", "asking", "asking"],
      ["jp", "jp", "not-asked", "not asked"],
      ["arbiter", "arbiter", null, "the arbiter"],
    ]);
    // A refusal, or an answer the checks left out, is still an answer; no answer is not.
    const done = {members: [{handle: "mina", status: "rejected"}, {handle: "tomas", status: "no_answer"}, {handle: "aiko", status: "unclear"}]};
    assert.deepEqual(words(App.castState(done, "teams")).slice(0, 4), [
      ["mina", "mina", "answered", "answered"],
      ["tomas", "tomas", "no-answer", "no answer"],
      ["aiko", "aiko", "answered", "answered"],
      ["jp", "jp", "not-asked", "not asked"],
    ]);
    for (const step of ["settle", "agreement"]) {
      const cast = App.castState(done, step);
      assert.deepEqual(cast.map((entry) => entry.state), [null, null, null, null, "lit"], step);
      // Tally House is lit only while no sheet has failed its check: on a forged or unverified
      // sheet it is not lit, and says so.
      const forged = App.castState(done, step, true);
      assert.deepEqual(forged.map((entry) => entry.state), [null, null, null, null, "unverified"], step);
      assert.equal(forged[4].word, "not verified");
    }
    // The names under the houses are the members' first names; the handles stay in data-handle.
    assert.deepEqual(App.castState(null, "scope").map((entry) => entry.name), ["Mina", "Tomás", "Aiko", "Eddy", "Tally House"]);
    // The list is named for what it shows.
    assert.equal(App.castLabel(null, "scope", false), "The street: nobody asked yet");
    assert.equal(App.castLabel(round, "members", false), "The street: who this run has asked");
    assert.equal(App.castLabel(round, "settle", false), "The street: Tally House, the arbiter, gets your terms");
    assert.equal(App.castLabel(round, "agreement", false), "The street: Tally House, the arbiter, answered with this sheet");
    assert.match(App.castLabel(round, "agreement", true), /did not check, so it is not lit/);
    // A member who is not one of the four drawn houses gets a plain sign.
    const directory = Directory.MEMBERS;
    Directory.MEMBERS = [...directory, {...directory[0], handle: "noor", name: "Noor"}];
    try {
      const cast = App.castState({members: [{handle: "noor", status: "stands"}]}, "members");
      assert.deepEqual(words(cast).slice(4), [["noor", "sign", "answered", "answered"], ["arbiter", "arbiter", null, "the arbiter"]]);
      assert.equal(cast[0].state, "not-asked");
    } finally {
      Directory.MEMBERS = directory;
    }
    // On the page: the strip is drawn into #cast, with the state on each building.
    App.page.castKey = null;
    App.page.round = round;
    try {
      App.page.renderCast("members");
      const items = document.getElementById("cast").children;
      assert.deepEqual(items.map((item) => [item.getAttribute("data-handle"), item.getAttribute("data-state")]), [["mina", "answered"], ["tomas", "asking"], ["aiko", "asking"], ["jp", "not-asked"], ["arbiter", null]]);
      assert.equal(document.getElementById("cast").getAttribute("aria-label"), "The street: who this run has asked");
      // On a sheet that failed its check, Tally House is not lit, and the list says why.
      App.page.agreementShown = true;
      App.page.agreementOutcome = "unverified";
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children[4].getAttribute("data-state"), "unverified");
      assert.match(document.getElementById("cast").getAttribute("aria-label"), /did not check/);
      App.page.agreementOutcome = "deal";
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children[4].getAttribute("data-state"), "lit");
      assert.deepEqual(DeskHarness.allTexts(items[3]).filter((text) => text.trim()).slice(-2), ["Eddy", "not asked"]);
    } finally {
      App.page.agreementShown = false;
      App.page.agreementOutcome = "deal";
      App.page.round = null;
      App.page.castKey = null;
      App.page.render();
    }
    assert.ok(PAGE_HTML.includes('<ul class="cast" id="cast" aria-label="The street: who this run has asked"></ul>'));
  }

  /**
   * Tally House is lit only while no sheet has failed its check. A sheet whose signature does
   * not check leaves it unlit, says "not verified", and the list's name says what happened
   * instead of who was asked. One it signed for another request is still its own.
   */
  static testTallyHouseLitOnlyWhenTheSheetVerified() {
    const arbiter = (step, unverified) => App.castState(null, step, unverified).at(-1);
    assert.deepEqual([arbiter("settle", false).state, arbiter("agreement", false).state], ["lit", "lit"]);
    assert.deepEqual([arbiter("settle", true).state, arbiter("agreement", true).state], ["unverified", "unverified"]);
    assert.equal(arbiter("scope", true).state, null, "Tally House is lit or marked before Settle.");
    // On the page the settle step tells the board what the sheet says, which redraws the strip.
    App.page.castKey = null;
    App.page.setAgreementShown(true, "unverified");
    try {
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children.at(-1).getAttribute("data-state"), "unverified");
      App.page.setAgreementShown(true, "deal");
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children.at(-1).getAttribute("data-state"), "lit");
      App.page.setAgreementShown(true, "no-deal");
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children.at(-1).getAttribute("data-state"), "lit", "A signed no-deal sheet is still Tally House's.");
      App.page.setAgreementShown(true, "other-request");
      App.page.renderCast("agreement");
      assert.equal(document.getElementById("cast").children.at(-1).getAttribute("data-state"), "lit", "A sheet signed for another request is still Tally House's.");
      assert.equal(document.getElementById("cast").getAttribute("aria-label"), "The street: Tally House, the arbiter, answered with this sheet");
    } finally {
      App.page.setAgreementShown(false);
      App.page.castKey = null;
      App.page.render();
    }
  }

  /**
   * The model in use is said under the conversation and in the record of what left this
   * browser, from what the runtime reports; before the assistant loads there is none.
   */
  static testModelInUse() {
    assert.ok(PAGE_HTML.includes('<p id="model-in-use" class="assistant-note model-line" hidden></p>'));
    assert.equal(AssistantMount.modelLine({paidBySite: true}), "An AI model answers as the guildmaster and as every member's agent; Guild Street pays for it, up to a daily limit.");
    assert.equal(AssistantMount.modelLine({paidBySite: false}), "An AI model answers as the guildmaster and as every member's agent, on your own AI account.");
    assert.equal(AssistantMount.modelLine({needsKey: true}), "An AI model answers as the guildmaster and as every member's agent, once you add your AI provider key.");
    assert.equal(AssistantMount.modelLine({mock: true}), "The demo mock answers here, no real AI model.");
    // The visitor's own model first, then the front agent's, then the network's.
    const network = (front, whole) => ({findFrontMan: () => "desk", getAgentSpec: () => ({llm_config: {model_name: front}}), config: {llm_config: {model_name: whole}}});
    assert.equal(AssistantMount.declaredModel({modelOverride: "alibaba/qwen3.8-flash", top: {network: network("a/b", "c/d")}}), "alibaba/qwen3.8-flash");
    assert.equal(AssistantMount.declaredModel({modelOverride: "", top: {network: network("a/b", "c/d")}}), "a/b");
    assert.equal(AssistantMount.declaredModel({modelOverride: "", top: {network: network(undefined, "c/d")}}), "c/d");
    assert.equal(AssistantMount.declaredModel({}), "");
    const facts = () => DeskHarness.allTexts(document.getElementById("activity-facts"));
    assert.ok(!facts().some((text) => text.startsWith("Model:")), "The record names a model before the assistant has loaded.");
    App.page.setModelInUse("anthropic/claude-haiku-5.5", AssistantMount.modelLine({paidBySite: true}));
    assert.equal(document.getElementById("model-in-use").hidden, false);
    assert.equal(document.getElementById("model-in-use").textContent, "An AI model answers as the guildmaster and as every member's agent; Guild Street pays for it, up to a daily limit.");
    // Its identifier is for whoever opens "How your data moves" or the record, not for the page.
    const note = document.getElementById("model-note");
    assert.deepEqual([note.hidden, note.textContent], [false, "The model in use: anthropic/claude-haiku-5.5."]);
    const fold = PAGE_HTML.slice(PAGE_HTML.indexOf('<details id="data-notes"'), PAGE_HTML.indexOf("</details>", PAGE_HTML.indexOf('<details id="data-notes"')));
    assert.ok(fold.includes('<p id="model-note" class="assistant-note" hidden></p>'));
    assert.equal(facts().at(-1), "Model: anthropic/claude-haiku-5.5");
    App.page.setModelInUse(null, "");
    assert.equal(document.getElementById("model-in-use").hidden, true);
    assert.equal(note.hidden, true);
    assert.ok(!facts().some((text) => text.startsWith("Model:")));
  }

  /**
   * Each change the assistant makes to the page leads with one plain line in the chat. Under
   * it, before the change runs and with nothing to open, stands what it sends, in words, and the
   * site it goes to (spec 3.1: the destination and the arguments), then the outcome. The exact call
   * is folded under the site's name; a change the page has no words for keeps it open.
   */
  static testChatSaysEachChangeInOneLine() {
    const item = (action, args = {}) => ({action: action, origin: "http://127.0.0.1:8080", effect: "write", arguments: args});
    assert.equal(AssistantMount.noteText(item("set_request"), false, null), "The guildmaster is changing your board…");
    assert.equal(AssistantMount.noteText(item("set_request"), true, {status: "succeeded", result: {ok: true}}), "The guildmaster pinned your request to the board.");
    assert.equal(AssistantMount.noteText(item("set_work_packages"), true, {status: "succeeded", result: {ok: true, packages: [{}, {}, {}, {}]}}), "The guildmaster put 4 work packages on your board.");
    assert.equal(AssistantMount.noteText(item("set_work_packages"), true, {status: "succeeded", result: {ok: true, packages: [{}]}}), "The guildmaster put 1 work package on your board.");
    assert.equal(AssistantMount.noteText(item("choose_team_option"), true, {status: "succeeded", result: {ok: true}}), "The guildmaster marked the team you chose.");
    assert.equal(AssistantMount.noteText(item("something_new"), true, {status: "succeeded", result: {ok: true}}), "The guildmaster updated your board.");
    assert.equal(AssistantMount.noteText(item("set_request"), true, {status: "succeeded", result: {ok: false, reason: "Pick a deadline from today onward."}}), "The board refused it, so nothing changed: Pick a deadline from today onward.");
    assert.equal(AssistantMount.noteText(item("set_request"), true, {status: "unknown", error: "Timed out."}), "This change may or may not have happened. Check the board before trying again: Timed out.");
    assert.equal(AssistantMount.noteText(item("set_request"), true, null), "This change did not run. Nothing changed.");
    assert.equal(AssistantMount.noteText(item("set_request"), true, {status: "cancelled"}), "This change did not run. Nothing changed.");
    // The wrapper keeps the runtime's entry and its outcome, and writes the plain line as its title.
    const msgs = new StubElement("div");
    const outcomes = [];
    const engine = {
      onActionNotice: (write) => {
        const made = ActionNotice.show(msgs, write);
        // The stand-in cannot search, so it is told what the page code looks for in the entry.
        const [title, said, exact] = made.element.children;
        made.element.provide(".ns-action-notice-title", [title]);
        made.element.provide(".ns-action-notice-said", [said]);
        made.element.provide(".ns-action-notice-exact", [exact]);
        made.element.provide(".ns-action-notice-args", [exact.children[2]]);
        exact.provide("summary", [exact.children[0]]);
        return {element: made.element, done: (receipt) => { made.done(receipt); outcomes.push(receipt); }};
      },
    };
    AssistantMount.plainNotices(engine);
    const args = {request: "A landing page for our app in Japanese.", deadline: "2027-01-10"};
    const notice = engine.onActionNotice(item("set_request", args));
    const entry = notice.element;
    assert.match(entry.className, /\bgm-note\b/);
    // The entry's children stay as the runtime made them: title (now the plain line), the words,
    // the exact call (its name, destination, arguments), outcome.
    assert.equal(entry.children.length, 4);
    const [line, words, exact, outcome] = entry.children;
    const [call, where, argsBox] = exact.children;
    assert.equal(line.className, "ns-action-notice-title");
    assert.equal(line.textContent, "The guildmaster is changing your board…");
    assert.equal(words.textContent, "“A landing page for our app in Japanese.” Due Sun, Jan 10, 2027.");
    assert.deepEqual([exact.className, exact.open, call.textContent], ["ns-action-notice-exact", false, "Call to 127.0.0.1:8080"]);
    assert.equal(where.textContent, "set_request on http://127.0.0.1:8080 (write)");
    assert.equal(argsBox.textContent, JSON.stringify(args, null, 2));
    assert.equal(outcome.getAttribute("role"), "status");
    assert.equal(outcome.textContent, "Running…");
    // The words for each change name everything it puts on the board; one without words is left
    // as the runtime made it, its exact call open.
    const packages = (...sizes) => ({packages: ["Landing page design", "Japanese copy"].slice(0, sizes.length).map((label, i) => ({kind: "design", size: sizes[i], label: label}))});
    assert.equal(AssistantMount.callWords(item("set_work_packages", packages("standard", "standard"))), "Landing page design.\nJapanese copy (design).\nAll standard size.");
    assert.equal(AssistantMount.callWords(item("set_work_packages", packages("large", "small"))), "Landing page design (large).\nJapanese copy (design, small).");
    assert.equal(AssistantMount.callWords(item("set_work_packages", {...packages("large"), leftOut: [{words: "a shoe photo", kind: "other"}]})), "Landing page design (large).\nLeft out: a shoe photo (other work).");
    const other = engine.onActionNotice(item("something_new", {a: 1})).element.children;
    assert.deepEqual([other[1].textContent, other[2].open, other[2].children[0].textContent], ["", true, "The exact call"]);
    // Before the write runs, the words, the site, the exact call to open and the outcome are shown:
    // no hidden attribute, and no rule of the skin takes them off the screen or out of sight.
    for (const element of [line, words, exact, call, where, argsBox, outcome]) {
      assert.ok(!element.hidden && element.getAttribute("hidden") === null);
    }
    assert.deepEqual(rulesFor(/^#agent-app \.gm-note > \.ns-action-notice-said:empty$/).map((rule) => rule.trim()), ["display: none;"]);
    for (const part of ["title", "said", "exact", "where", "args", "outcome"]) {
      const rules = rulesFor(new RegExp(`^#agent-app \\.gm-note > \\.ns-action-notice-${part}$|^#agent-app \\.ns-action-notice-exact \\.ns-action-notice-${part}$|^#agent-app \\.ns-action-notice-${part}$`));
      assert.ok(rules.length > 0, `skin.css does not style the notice's ${part}.`);
      for (const declarations of rules) {
        assert.doesNotMatch(declarations, /display:\s*none|visibility:\s*hidden|clip-path|position:\s*absolute|width:\s*1px|height:\s*1px|opacity:\s*0\b/, `${part}: ${declarations}`);
      }
    }
    // The arguments can be scrolled with the keyboard, and are named for it.
    assert.equal(argsBox.getAttribute("tabindex"), "0");
    assert.equal(argsBox.getAttribute("aria-label"), "Arguments of set_request");
    const receipt = {status: "succeeded", result: {ok: true}};
    notice.done(receipt);
    assert.deepEqual(outcomes, [receipt], "The runtime's own outcome was not written.");
    assert.equal(line.textContent, "The guildmaster pinned your request to the board.");
    assert.equal(outcome.textContent, "Done.");
    assert.equal(entry.children.length, 4, "An element was added to the entry.");
    // A refusal is shown in the line and in the outcome.
    const refused = engine.onActionNotice(item("set_request", args));
    refused.done({status: "succeeded", result: {ok: false, reason: "Pick a deadline from today onward."}});
    assert.equal(refused.element.children[3].textContent, "Nothing changed: Pick a deadline from today onward.");
    assert.equal(refused.element.children[0].textContent, "The board refused it, so nothing changed: Pick a deadline from today onward.");
    // An entry whose done() is missing does not break the write.
    const bare = new StubElement("div");
    bare.provide(".ns-action-notice-title", []);
    bare.provide(".gm-note-line", []);
    bare.provide(".ns-action-notice-args", []);
    bare.provide(".ns-action-notice-said", []);
    bare.provide(".ns-action-notice-exact", []);
    const quiet = {onActionNotice: () => ({element: bare})};
    AssistantMount.plainNotices(quiet);
    const bareNotice = quiet.onActionNotice(item("set_request", args));
    assert.doesNotThrow(() => bareNotice.done({status: "succeeded", result: {ok: true}}));
  }

  /**
   * An answer that did not stand is not drawn as one that did: "No answer", "Unclear",
   * "Rejected" and "Not checked" are cards the skin leaves in a muted look with the lantern
   * out and a verdict that is not the success green; an answer that stands has the green.
   */
  static testFailedAnswersAreNotDrawnAsSuccess() {
    const card = (status, verdict) => App.answerCard({status: status, name: "Aiko Tanaka", siteAddress: "localhost:8084", verdict: verdict}).children[0];
    const standing = (takes) => App.answerCard({status: "stands", name: "Aiko Tanaka", siteAddress: "localhost:8084", verdict: "Answer stands", takes: takes, declines: [], rulesQuoted: []}).children[0];
    for (const [status, verdict] of [["no_answer", "No answer"], ["unclear", "Unclear answer"], ["rejected", "Rejected: not what the member's site quoted"], ["unchecked", "Not checked: their site could not be read"]]) {
      const shop = card(status, verdict);
      assert.match(shop.className, /\bis-left-out\b/, status);
      assert.equal(shop.getAttribute("data-status"), status);
    }
    assert.doesNotMatch(standing([{label: "Design", quote: null}]).className, /is-left-out|is-declined/);
    assert.match(standing([]).className, /\bis-declined\b/);
    const colourOf = (selector) => {
      const found = SKIN.filter(([rule]) => rule.split(",").some((part) => part.trim() === selector)).map(([, declarations]) => declarations);
      assert.ok(found.length > 0, `skin.css has no rule for ${selector}.`);
      return found.join(" ");
    };
    assert.match(colourOf(".verdict"), /color:\s*var\(--gs-green\)/);
    assert.match(colourOf(".shop.is-left-out .verdict"), /color:\s*var\(--gs-error\)/);
    assert.doesNotMatch(colourOf(".shop.is-left-out .verdict"), /gs-green/);
    assert.match(colourOf(".shop.is-left-out .shop-sign::before"), /lantern-off\.png/);
    assert.match(colourOf(".shop.is-left-out .shop-body"), /background:\s*var\(--gs-panel-2\)/);
    // A site that answered and declined every package is an answer: plain ink, not success green.
    assert.doesNotMatch(colourOf(".shop.is-declined .verdict"), /gs-green/);
    // The cast strip says the same for no answer: red.
    assert.match(colourOf('.cast [data-state="no-answer"] .cast-state'), /--gs-error/);
  }

  /**
   * The settle step says in one sentence what the request carries, after "What goes to
   * Tally House:", and in a list folded under "Show what it carries" with the exact request,
   * both written by code from the same body, so the approval's "exactly this" points at
   * something shown (v3, B1).
   */
  static testSettleSaysWhatItCarries() {
    const at = (needle) => PAGE_HTML.indexOf(needle);
    assert.ok(at('id="arbiter-heading">What goes to Tally House:</h3>') > 0);
    assert.ok(at('id="arbiter-heading"') < at('id="settle-sentence"'));
    assert.ok(at('id="settle-sentence"') < at('class="carries"'));
    // Folded: where it goes, the list and the exact request.
    for (const id of ["settle-target", "settle-sends", "settle-body"]) {
      assert.ok(at('class="carries"') < at(`id="${id}"`) && at(`id="${id}"`) < PAGE_HTML.indexOf("</details>", at('class="carries"')), `#${id} is not under "Show what it carries".`);
    }
    assert.ok(at('id="settle-target"') < at('id="settle-sends"'));
    // the approval right under the sentence it approves; the fold with the request between it and the button
    assert.ok(at('id="settle-sentence"') < at('id="settle-approval"'));
    assert.ok(at('id="settle-approval"') < at('class="carries"'));
    assert.ok(at('class="carries"') < at('id="settle-button"'));
    const option = {
      work: [
        {siteUrl: "http://localhost:8081/", member: "Mina Park", package: "Logo", kind: "design"},
        {siteUrl: "http://localhost:8081/", member: "Mina Park", package: "Poster", kind: "poster"},
        {siteUrl: "http://localhost:8084/", member: "Aiko Tanaka", package: "Copy", kind: "copy"},
      ],
      notCovered: [{kind: "translation", label: "Notice"}, {kind: "legal", label: "Terms"}],
    };
    const body = {
      deadline: "2027-01-14",
      nonce: "a-nonce-for-this-press",
      team: [{site: "http://localhost:8081/", packages: ["design", "poster"]}, {site: "http://localhost:8084/", packages: ["copy"]}],
      notCovered: ["translation", "legal"],
      mandate: {budgetCap: {amount: 12500, currency: "USD"}, canGive: {extraDays: 14, upfrontUpToPct: 50, oneRevisionRound: true, showInPortfolio: true}},
    };
    assert.deepEqual(SettleStep.sendsLines(body, option, "http://127.0.0.1:8090/settle"), [
      ["To", "Tally House, the arbiter, at http://127.0.0.1:8090/settle"],
      ["Team", "Mina Park (Logo and Poster); Aiko Tanaka (Copy)"],
      ["Deadline", "Thu, Jan 14, 2027"],
      ["Your budget cap", "$12,500 in US dollars"],
      ["Upfront payment you can give", "up to 50%"],
      ["A later deadline you can give", "up to 14 days"],
      ["Revisions", "one round instead of each member's usual"],
      ["Portfolio", "members may show this work"],
      ["Settle without", "Notice and Terms"],
      ["Request code", "a-nonce-for-this-press: random, for this press only. The signed sheet must give it back"],
    ]);
    // The one sentence, from the same body: the deadline, the cap and what is given, in that
    // order. What is left out is in the box the client ticks, on the same view.
    assert.equal(SettleStep.sendsSentence(body, option), "your team, the deadline Thu, Jan 14, 2027, your $12,500 cap, up to 50% upfront, up to 14 days more, one round of revisions and portfolio use.");
    // A member's rule the body carries is said in both, in their words.
    const ruled = {...option, work: option.work.map((entry) => (entry.kind === "copy" ? {...entry, rule: "I write copy in Japanese only."} : entry))};
    assert.deepEqual(SettleStep.sendsLines(body, ruled, "http://127.0.0.1:8090/settle")[2], ["Condition", "Aiko Tanaka, for Copy: “I write copy in Japanese only.”"]);
    assert.ok(SettleStep.sendsSentence(body, ruled).startsWith("your team, Aiko Tanaka's condition, the deadline "));
    // Nothing left out and nothing given: the lines say so, in words.
    const bare = {...body, notCovered: [], mandate: {budgetCap: {amount: 900, currency: "USD"}, canGive: {extraDays: 0, upfrontUpToPct: 0, oneRevisionRound: false, showInPortfolio: false}}};
    const lines = new Map(SettleStep.sendsLines(bare, option, "x"));
    assert.equal(lines.get("Settle without"), "nothing; the team covers every package");
    assert.equal(lines.get("Upfront payment you can give"), "none");
    assert.equal(lines.get("A later deadline you can give"), "none");
    assert.equal(lines.get("Your budget cap"), "$900 in US dollars");
    assert.equal(SettleStep.sendsSentence(bare, option), "your team, the deadline Thu, Jan 14, 2027 and your $900 cap.");
  }

  /**
   * The request's Done button is after its fields in the source, so Tab reaches Done after
   * the text and the date, and the skin draws it first.
   */
  static testRequestDoneComesAfterTheFields() {
    const at = (needle) => PAGE_HTML.indexOf(needle);
    assert.ok(at('id="request-text"') > 0 && at('id="request-text"') < at('id="request-edit"'));
    assert.ok(at('id="deadline"') < at('id="request-edit"'));
    assert.ok(rulesFor(/^#desk\[data-started\] \.request-panel > \.request-summary$/).some((declarations) => /order:\s*-1/.test(declarations)));
  }

  /**
   * The conversation folds away and back; the button says which it does.
   */
  static testConversationFolds() {
    const fold = document.getElementById("gm-fold");
    AssistantMount.setFolded(true);
    assert.match(document.getElementById("assistant").className, /\bis-folded\b/);
    assert.equal(fold.textContent, "Show the conversation");
    assert.equal(fold.getAttribute("aria-expanded"), "false");
    AssistantMount.setFolded(false);
    assert.doesNotMatch(document.getElementById("assistant").className, /\bis-folded\b/);
    assert.equal(fold.textContent, "Hide the conversation");
    assert.equal(fold.getAttribute("aria-expanded"), "true");
    assert.equal(AssistantMount.INPUT_LABEL, "Message the guildmaster");
  }

  /**
   * The page carries no seal, no third-party file, and no repeated "Private" tags; its
   * fonts and pictures are its own.
   */
  static testNoSealAndOwnFiles() {
    assert.doesNotMatch(PAGE_HTML, /settle-seal|<svg|result-kicker|private-tag|private-mark/);
    assert.ok(PAGE_HTML.includes('<link rel="stylesheet" href="skin.css">'));
    assert.ok(PAGE_HTML.includes('<p class="result-from"><span class="tally-mark" aria-hidden="true"></span><span id="result-from-text">From Tally House, the arbiter</span></p>'));
    assert.ok(PAGE_HTML.includes('<details class="carries"><summary>Show what it carries</summary>'));
    assert.ok(PAGE_HTML.includes('<p class="carries-label">The request, exactly as sent:</p>\n                <pre id="settle-body" class="request-body"></pre>\n              </details>'));
  }
}

test("the signature line has no dash", BoardV2Test.testSignatureLine);
test("dates are written in the board's en-US words; the request folds once the board starts", BoardV2Test.testDatesInTheBoardsWords);
test("the budget field shows $ and takes a thousands comma", BoardV2Test.testBudgetFieldTakesACommaAndShowsDollars);
test("the street's cast follows the round: answered, asking, not asked, no answer, Tally House at Settle", BoardV2Test.testCastFollowsTheRound);
test("Tally House is lit only when the sheet verified", BoardV2Test.testTallyHouseLitOnlyWhenTheSheetVerified);
test("the model in use is said under the chat and in the record", BoardV2Test.testModelInUse);
test("each change the assistant makes leads with a plain line, then shows its destination, arguments and outcome", BoardV2Test.testChatSaysEachChangeInOneLine);
test("an answer that did not stand is not drawn as a success", BoardV2Test.testFailedAnswersAreNotDrawnAsSuccess);
test("the settle step says in plain words what the request carries", BoardV2Test.testSettleSaysWhatItCarries);
test("the request's Done comes after its fields in the source", BoardV2Test.testRequestDoneComesAfterTheFields);
test("the conversation folds", BoardV2Test.testConversationFolds);
test("no seal; the skin, letterhead and carried request are in the page", BoardV2Test.testNoSealAndOwnFiles);

/** What the runtime draws starts both controls' words with a gear, which a screen reader reads out. */
test("AI model settings and the Developer switch are named by their words only", async () => {
  const source = await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8");
  const label = /AI_MODEL_SETTINGS_LABEL = "([^"]+)"/.exec(source)[1];
  const drawn = [["#agent-app .ns-settings > summary", `⚙ ${label}`, label], ["#agent-app .ns-devtoggle", "⚙ Developer", "Developer"]];
  assert.ok(source.includes("<summary>⚙ ${AI_MODEL_SETTINGS_LABEL}</summary>") && source.includes(">⚙ Developer</button>"), "The runtime draws them another way now.");
  assert.deepEqual(AssistantMount.GEARED, drawn.map(([selector]) => selector));
  const nodes = drawn.map(([selector, text]) => {
    const node = new StubElement("div");
    node.textContent = text;
    document.provide(selector, [node]);
    return node;
  });
  try {
    AssistantMount.plainNames();
    AssistantMount.plainNames();
    assert.deepEqual(nodes.map((node) => node.textContent), drawn.map(([, , name]) => name));
    // A runtime that draws neither leaves nothing to do.
    drawn.forEach(([selector]) => document.provide(selector, []));
    AssistantMount.plainNames();
  } finally {
    drawn.forEach(([selector]) => document.provide(selector, []));
  }
});
