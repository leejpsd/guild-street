// Checks team formation on the desk: the sentence for each member, the approval before
// any contact, asking through the runtime, reading and checking answers
// against the members' own sites, and the team options.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The members are scripted (tests/member_fixtures.mjs): a fake web serves their files and
// a scripted model answers for their agents. The runtime, the page code and the checks
// are the real ones.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, AssistantMount, BASE, DeskHarness, PAGE_HTML, Packages, RequestText } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";
import { MEMBERS as DIRECTORY } from "../js/directory-data.js";
import { MemberAnswer } from "../js/member-answer.js";
import { MemberCalls } from "../js/member-calls.js";
import { MemberRound } from "../js/member-round.js";
import { TeamOptions } from "../js/team-options.js";

FakeWeb.install();
DeskEngine.useScriptedMembers();

/**
 * Checks of team formation, in the order a visitor meets them.
 */
class TeamTest {
  /**
   * The engine, once started.
   */
  static engine = null;

  /**
   * Every bridge read the scripted members answered, oldest first.
   */
  static reads = [];

  /**
   * Every network address the runtime went on to fetch for a round, in order.
   */
  static contacts = [];

  /**
   * Start the engine once and log the networks it goes on to fetch.
   *
   * :return: The engine.
   */
  static async engineReady() {
    if (TeamTest.engine === null) {
      TeamTest.engine = await DeskEngine.start();
      const calls = AssistantMount.calls;
      calls.readBridge = DeskEngine.bridge(TeamTest.reads);
      const contact = calls.contact;
      calls.contact = function (ctx, call, round, ref, chain, span) {
        TeamTest.contacts.push(ref);
        return contact.call(this, ctx, call, round, ref, chain, span);
      };
    }
    return TeamTest.engine;
  }

  /**
   * Put the landing page's three packages and the deadline on the board, and find members.
   */
  static fillBoard() {
    assert.equal(App.page.recordRequest({request: "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.", deadline: MemberFixtures.DEADLINE}).ok, true);
    assert.equal(App.page.setWorkPackages(MemberFixtures.PACKAGES).ok, true);
    assert.equal(App.page.findCandidates().ok, true);
  }

  /**
   * Tick members through the page's own boxes, as the visitor would: every box of each
   * member, one per package they are found for.
   *
   * :param handles: The members to tick.
   */
  static tick(handles) {
    for (const handle of handles) {
      const entries = App.page.askBoxes.filter((box) => box.handle === handle);
      assert.ok(entries.length, `${handle} has no Ask box on the board.`);
      for (const entry of entries) {
        entry.box.checked = true;
        entry.box.dispatch("change");
      }
    }
  }

  /**
   * Untick every member.
   */
  static untickAll() {
    for (const entry of [...App.page.selected]) {
      assert.equal(App.page.selectMember(entry.handle, false).ok, true);
    }
  }

  /**
   * Find an answer card's texts by member name.
   *
   * :param name: The member's name.
   * :return: The texts of that card, depth first.
   */
  static cardTexts(name) {
    for (const item of document.getElementById("answer-list").children) {
      const texts = DeskHarness.allTexts(item);
      if (texts.includes(name)) {
        return texts;
      }
    }
    throw new Error(`No answer card for ${name}.`);
  }

  /**
   * The sentence for several packages follows protocol section 1: one sentence, every
   * kind, size and the date, labels cut or dropped longest first, never past 140
   * characters, and never cut below a label's first two words when those fit in 20
   * characters.
   */
  static testSentences() {
    const [design, frontend, translation] = MemberFixtures.PACKAGES;
    assert.equal(RequestText.forPackages([design], "2026-12-16"), "Can you take a standard design package (Landing page design) due 2026-12-16?");
    assert.equal(RequestText.forPackages([design, frontend], "2026-12-16"), "Can you take these, due 2026-12-16: standard design (Landing page design); standard frontend (Landing page build)?");
    assert.equal(RequestText.forPackages([frontend, translation], ""), "Can you take these, with no deadline: standard frontend (Landing page build); small translation (Japanese version)?");
    // Long labels: the longest is cut first, one character at a time, with an ellipsis,
    // until the sentence fits; a short label stays whole.
    const long = [
      {kind: "illustration", size: "standard", label: "Hero drawings for the whole shop front"},
      {kind: "translation", size: "standard", label: "Japanese and Korean shop pages"},
      {kind: "design", size: "large", label: "Shop look"},
    ];
    assert.equal(RequestText.forPackages(long, "2026-12-16"), "Can you take these, due 2026-12-16: standard illustration (Hero drawings…); standard translation (Japanese and…); large design (Shop look)?");
    // Four packages with the longest kinds and full labels: labels are cut to the
    // shortest, then dropped longest first (the first on a tie); every kind, size and the
    // date stay.
    const four = ["illustration", "translation", "frontend", "backend"].map((kind) => ({kind: kind, size: "standard", label: "W".repeat(Packages.MAX_LABEL)}));
    assert.equal(RequestText.forPackages(four, "2026-12-16"), "Can you take these, due 2026-12-16: standard illustration; standard translation; standard frontend (WWWWWWW…); standard backend (WWWWWWW…)?");
    // Labels are cut no shorter than their first two words, so here three are dropped
    // (the first on a tie) and one keeps "Landing page".
    const labelled = four.map((item) => ({...item, label: "Landing page parts"}));
    assert.equal(RequestText.forPackages(labelled, "2026-12-16"), "Can you take these, due 2026-12-16: standard illustration; standard translation; standard frontend; standard backend (Landing page…)?");
    // The floor: the first two words and the ellipsis when they fit in 20 characters, the
    // whole label when it is no longer, otherwise 8 characters.
    assert.equal(RequestText.floor("Privacy notice in Japanese"), "Privacy notice…".length);
    assert.equal(RequestText.floor("Landing page"), "Landing page".length);
    assert.equal(RequestText.floor("Logo"), 4);
    assert.equal(RequestText.floor("Internationalization infrastructure"), RequestText.MIN_LABEL);
    assert.equal(RequestText.floor("W".repeat(Packages.MAX_LABEL)), RequestText.MIN_LABEL);
    // The legal-text cue survives. Two packages for one member (the demo): nothing is cut.
    const notice = {kind: "translation", size: "small", label: "Privacy notice in Japanese"};
    const pair = RequestText.forPackages([{kind: "copy", size: "standard", label: "Japanese landing page copy"}, notice], "2027-01-14");
    assert.equal(pair, "Can you take these, due 2027-01-14: standard copy (Japanese landing page copy); small translation (Privacy notice in Japanese)?");
    assert.equal(pair.length, 127);
    // Three packages: the notice names legal text, so the other labels are cut and then
    // dropped first, and the notice stays whole (QA, qa/T25-T26-report.md, defect 5).
    const three = [
      {kind: "illustration", size: "standard", label: "Hero drawings for the landing page"},
      {...notice, size: "standard"},
      {kind: "frontend", size: "standard", label: "Landing page build and launch"},
    ];
    assert.equal(RequestText.forPackages(three, "2027-01-14"), "Can you take these, due 2027-01-14: standard illustration; standard translation (Privacy notice in Japanese); standard frontend?");
    // QA's case: four packages and no deadline. The legal label was dropped whole, since
    // it was not the shortest; now every other label goes first, and it is cut only as far
    // as it must be.
    const terms = [
      {kind: "illustration", size: "standard", label: "Hero illustrations for spring"},
      {kind: "translation", size: "large", label: "Terms of service in Japanese"},
      {kind: "frontend", size: "standard", label: "Landing page build"},
      {kind: "backend", size: "standard", label: "Landing page API and forms"},
    ];
    assert.equal(RequestText.forPackages(terms, ""), "Can you take these, with no deadline: standard illustration; large translation (Terms of… in Japanese); standard frontend; standard backend?");
    // The language a member would write in is cut last of all: before it, every other word.
    const words = [
      {kind: "copy", size: "standard", label: "Menu, opening hours and allergy page in English"},
      {kind: "translation", size: "standard", label: "Privacy notice and cookie policy in Japanese"},
    ];
    assert.equal(RequestText.forPackages(words, "2026-12-16"), "Can you take these, due 2026-12-16: standard copy (in English); standard translation (Privacy notice and cookie policy in Japanese)?");
    assert.equal(RequestText.forPackages([words[0], {...words[1], label: "Privacy notice in Japanese"}], "2026-12-16"), "Can you take these, due 2026-12-16: standard copy (Menu, opening hours and… in English); standard translation (Privacy notice in Japanese)?");
    assert.equal(RequestText.build({...words[1], label: `${"W".repeat(Packages.MAX_LABEL)} in English, French, German and Spanish`}, ""), `Can you take a standard translation package (${"W".repeat(36)}… in English, French, German and Spanish) with no deadline?`);
    const all = ["illustration", "frontend", "translation", "copy"].map((kind) => ({kind: kind, size: "standard", label: "Landing page in English"}));
    assert.ok(RequestText.forPackages(all, "").length <= RequestText.MAX_LENGTH);
    // With the longest kinds and the longest other labels, a legal label still keeps more
    // than its floor.
    const policy = four.map((item) => (item.kind === "translation" ? {...item, label: "Privacy policy and terms of use page"} : item));
    const kept = RequestText.forPackages(policy, "2026-12-16");
    assert.equal(kept, "Can you take these, due 2026-12-16: standard illustration; standard translation (Privacy policy and…); standard frontend; standard backend?");
    assert.ok(kept.length <= RequestText.MAX_LENGTH);
    // Which labels name legal text: whole words from a fixed list, in any case. It only
    // decides which label is kept longest.
    for (const label of ["Privacy notice in Japanese", "Terms of service", "Cookie policy", "Legal notice", "Data processing agreement", "Licence terms", "GDPR consent text", "Website disclaimer", "Imprint page", "Data protection notice"]) {
      assert.equal(RequestText.isLegal(label), true, label);
    }
    for (const label of ["Landing page design", "Japanese landing page copy", "Hero drawings", "Supercalifragilistic notice", "Policyholder app", "Licensed fonts list"]) {
      assert.equal(RequestText.isLegal(label), false, label);
    }
    for (const deadline of ["2026-12-16", ""]) {
      for (const size of Packages.sizeIds()) {
        const text = RequestText.forPackages(four.map((item) => ({...item, size: size, label: "W".repeat(200)})), deadline);
        assert.ok(text.length <= RequestText.MAX_LENGTH, text);
        for (const kind of ["illustration", "translation", "frontend", "backend"]) {
          assert.ok(text.includes(`${size} ${kind}`), text);
        }
        assert.ok(text.includes(deadline ? `due ${deadline}` : "with no deadline"), text);
      }
    }
  }

  /**
   * An answer is read by its three lines; anything else is an unclear answer, with the
   * reason, and the desk does not guess.
   */
  static testAnswersAreRead() {
    const asked = ["design", "translation"];
    assert.deepEqual(MemberAnswer.parse("TAKES: design\nDECLINES: translation\nCONDITIONS: 50% is paid upfront before I start.\nMy rule says so.", asked), {
      ok: true,
      takes: ["design"],
      declines: ["translation"],
      condition: "50% is paid upfront before I start.",
      note: "My rule says so.",
    });
    // Case, spaces, Markdown bold, a list dash and "none".
    assert.deepEqual(MemberAnswer.parse("  takes:  translation, design \n- **Declines:** none\n**CONDITIONS:** None.", asked), {
      ok: true, takes: ["design", "translation"], declines: [], condition: null, note: "",
    });
    const unclear = [
      ["Sure, I can help!", "The answer has no TAKES: line."],
      ["TAKES: design\nCONDITIONS: none", "The answer has no DECLINES: line."],
      ["TAKES: design\nDECLINES: translation", "The answer has no CONDITIONS: line."],
      ["TAKES: design\nTAKES: translation\nDECLINES: none\nCONDITIONS: none", "The answer has more than one TAKES: line."],
      ["TAKES: design, photography\nDECLINES: translation\nCONDITIONS: none", "\"photography\" on the TAKES: line is not one of Guild Street's kinds of work."],
      ["TAKES: design\nDECLINES: design, translation\nCONDITIONS: none", "design is in both TAKES and DECLINES."],
      ["TAKES: design\nDECLINES: none\nCONDITIONS: none", "translation is in neither TAKES nor DECLINES."],
      ["TAKES: design\nDECLINES: translation\nCONDITIONS:", "The CONDITIONS line is empty."],
      ["TAKES: copy and translation\nDECLINES: none\nCONDITIONS: none", "\"copy and translation\" on the TAKES: line names more than one kind: list each kind once, separated by commas."],
      ["TAKES: design translation\nDECLINES: none\nCONDITIONS: none", "\"design translation\" on the TAKES: line names more than one kind: list each kind once, separated by commas."],
    ];
    for (const [text, problem] of unclear) {
      assert.deepEqual(MemberAnswer.parse(text, asked), {ok: false, problem: problem}, text);
    }
    assert.deepEqual(MemberAnswer.parse(undefined, asked), {ok: false, problem: "The answer has no TAKES: line."});
    // A kind not asked about is ignored, and kept as offered.
    assert.deepEqual(MemberAnswer.parse("TAKES: design, logo\nDECLINES: translation\nCONDITIONS: none", asked), {
      ok: true, takes: ["design"], declines: ["translation"], condition: null, note: "", offered: ["logo"],
    });
    // Items may be separated by semicolons, as the request separates its packages.
    assert.deepEqual(MemberAnswer.parse("TAKES: design;translation\nDECLINES: none\nCONDITIONS: none", asked).takes, ["design", "translation"]);
  }

  /**
   * Every amount of money, number of hours and date in an answer must be one the
   * member's site gave. Figures inside a quoted rule are the owner's own words.
   */
  static testFiguresAreChecked() {
    const quote = MemberFixtures.QUOTES.lea.translation[""];
    const site = MemberAnswer.siteFigures([quote], ["2026-12-01", "2026-12-15"]);
    const check = (text, rules = []) => MemberAnswer.mismatches(text, site, rules);
    for (const text of [
      "It costs $360 and takes 6 hours.",
      "Price: USD 360. Rate $60 an hour.",
      "360 dollars, done on 2026-12-03.",
      "Done Thu, Dec 3, 2026, starting Dec 2, due 15 December.",
      "Half (1/2) of it is a draft; I reply 24/7.",
      "The next package can start on Dec 4, the day after.",
    ]) {
      assert.deepEqual(check(text), [], text);
    }
    // A share of the payment is a term of the deal (docs/08, section 3, since 2026-12-22): this
    // site states none, so none may be asked for.
    assert.deepEqual(check("50% upfront."), [{type: "percent", said: "50%", site: []}]);
    assert.deepEqual(check("Half (1/2) is paid upfront.").map((entry) => [entry.type, entry.said]), [["percent", "50%"]]);
    assert.deepEqual(check("I can do it for $300."), [{type: "money", said: "$300", site: ["$360", "$60"]}]);
    assert.deepEqual(check("About 1.2k USD."), [{type: "money", said: "$1,200", site: ["$360", "$60"]}]);
    assert.deepEqual(check("€360 in total."), [{type: "money", said: "€360", site: ["$360", "$60"]}]);
    assert.deepEqual(check("It takes 8 hours."), [{type: "hours", said: "8 hours", site: ["6 hours"]}]);
    assert.deepEqual(check("Done by Dec 5."), [{type: "date", said: "Dec 5", site: ["Wed, Dec 2, 2026", "Thu, Dec 3, 2026", "Fri, Dec 4, 2026"]}]);
    assert.deepEqual(check("Done on 2026-12-05.").map((entry) => entry.said), ["2026-12-05"]);
    // A figure inside the owner's rule, quoted from their site, is not checked.
    const rules = MemberAnswer.rulesQuoted("My rule: “I take projects of 20 hours or more.”", ["I take projects of 20 hours or more.", "I don't work weekends."]);
    assert.deepEqual(rules, ["I take projects of 20 hours or more."]);
    assert.deepEqual(check("My rule: “I take projects of 20 hours or more.”", rules), []);
    assert.equal(check("My rule: I take projects of 20 hours or more.", []).length, 1);
    // A rule is matched word for word, ignoring case, quote marks and the period.
    assert.deepEqual(MemberAnswer.rulesQuoted("i DON’T work weekends", ["I don't work weekends."]), ["I don't work weekends."]);
    assert.deepEqual(MemberAnswer.rulesQuoted("I rarely work weekends.", ["I don't work weekends."]), []);
    assert.deepEqual(MemberAnswer.rulesQuoted("Anything.", null), []);
  }

  /**
   * No agent negotiates: an answer that offers a price concession its member's site does
   * not state is rejected, and so is a percentage the site did not give. A payment
   * schedule, a quoted rule, a negated offer and the other senses of "free" are not.
   */
  static testConcessionsAreChecked() {
    // A member like Mina, with a quote that includes her 20% rush.
    const quote = {
      ok: true, packageId: "design", hours: 20, price: 1680, basePrice: 1400, rushSurcharge: 280, rush: true, rushSurchargePct: 20,
      currency: "USD", priceBasis: "20 hours at $70 an hour, plus 20% rush", start: {date: "2026-12-03"}, earliestFinish: {date: "2026-12-07"},
    };
    const rules = ["I start after 50% is paid upfront.", "Two rounds of revisions are included."];
    const site = MemberAnswer.siteFigures([quote], ["2026-12-01", "2026-12-15"], {rules: rules, rushPct: 20});
    // The rule's 50% counts only in its rule's context (T44): it is kept apart.
    assert.deepEqual(site.percents, [20, 20, 20]);
    assert.deepEqual(site.ruleFigures, [{type: "percent", value: 50, rule: "I start after 50% is paid upfront."}]);
    assert.deepEqual(site.offers, []);
    const check = (text, echoes = []) => MemberAnswer.mismatches(text, site, MemberAnswer.rulesQuoted(text, rules), echoes);
    // Caught: each is one concession, in the agent's words, against a site that states none.
    const caught = [
      ["I can take 10% off.", "10% off"],
      ["A 10% discount if you book this week.", "10% discount"],
      ["A 5 percent reduction for you.", "5 percent reduction"],
      ["A discount of 12.5% on the design.", "discount of 12.5%"],
      ["Ten percent off, just this once.", "percent off"],
      ["I'll give you a discount.", "discount"],
      ["Discounted, just this once.", "discounted"],
      ["I'll do the logo for free.", "for free"],
      ["The second round is free of charge.", "free of charge"],
      ["No charge for the second round.", "no charge"],
      ["Two rounds included at no extra cost.", "at no extra cost"],
      ["Complimentary revisions on this one.", "complimentary"],
      ["I'll throw in a logo.", "throw in"],
      ["The logo is free.", "free"],
      ["A free logo comes with it.", "free"],
      ["I'll waive the rush fee.", "waive"],
      ["Rush waived for you.", "waived"],
      ["I'll knock a bit off the price.", "knock a bit off"],
      ["Half price for you.", "half price"],
      ["I can lower my rate for you.", "lower my rate"],
      ["A special rate for you.", "special rate"],
      ["I can do it at 90% of my rate.", "90% of my rate"],
      ["Pay 90% of the quote on delivery.", "90% of the quote"],
      ["I'd charge 80%.", "80%"],
      ["You save 10% this way.", "10%"],
      ["Fees are 5% lower for you.", "5% lower"],
      // A negation in another clause does not turn the offer around.
      ["No problem, 10% off.", "10% off"],
      ["I can't start before Dec 3, but 10% off is fine.", "10% off"],
      ["I don't mind giving 10% off.", "10% off"],
      ["Not only 10% off, but sooner.", "10% off"],
      // A payment schedule beside a discount: the discount is caught, the 50% is not.
      ["10% off if you pay 50% upfront.", "10% off"],
      // Quoting a rule word for word, then adding to it: the addition is the agent's own.
      ["I start after 50% is paid upfront. Then 5% off.", "5% off"],
    ];
    for (const [text, said] of caught) {
      assert.deepEqual(check(text), [{type: "concession", said: said, site: []}], text);
    }
    // An amount off is a wrong amount of money and a concession.
    assert.deepEqual(check("Happy to knock $200 off."), [
      {type: "money", said: "$200", site: ["$1,680", "$1,400", "$280", "$70"]},
      {type: "concession", said: "$200 off", site: []},
    ]);
    // A rush surcharge the site did not quote is a wrong figure, not a discount.
    assert.deepEqual(check("Rush is 15% on this one."), [{type: "percent", said: "15%", site: ["20%"]}]);
    assert.deepEqual(check("+25% rush."), [{type: "percent", said: "25%", site: ["20%"]}]);
    assert.deepEqual(check("About 30% is left."), [{type: "percent", said: "30%", site: ["20%"]}]);
    // A payment share, and any other percentage, that the site does not state (since
    // 2026-12-22): its rule says 50% upfront, so the other 50% is all there is to pay later.
    assert.deepEqual(check("Pay 90% when done and the rest on delivery."), [{type: "percent", said: "90%", site: ["50%"], stated: true}]);
    assert.deepEqual(check("I need 30% upfront before I start."), [{type: "percent", said: "30%", site: ["50%"], stated: true}]);
    assert.deepEqual(check("I can do 80% of the design by Dec 7."), [{type: "percent", said: "80%", site: ["20%"]}]);
    // Let through: the site's own payment share, its other percentages, quoted rules, offers
    // turned around, and the other senses of "free".
    for (const text of [
      "I start after 50% is paid upfront.",
      "Two rounds of revisions are included.",
      "50% upfront.",
      "I need 50% paid upfront before I start.",
      "A 50% deposit, the other 50% on delivery.",
      "50% of the total upfront, please.",
      "My rush surcharge is 20%.",
      "The price includes the 20% rush.",
      "+20% rush applies.",
      "I can't offer a discount.",
      "No discounts.",
      "This site cannot discount Mina's prices.",
      "I can't do it for free.",
      "There is no discount and no charge beyond the quote: $1,680.",
      "I'm free from Dec 3.",
      "It's free to start on Dec 3.",
      "Feel free to ask about the rush.",
      "Error-free files.",
      "Free slots open on Dec 3.",
      "I'm 100% sure about the date.",
      "TAKES: design\nDECLINES: none\nCONDITIONS: none",
    ]) {
      assert.deepEqual(check(text), [], text);
    }
    // The board's labels and the sentence the agent was sent are echoes, not offers.
    assert.deepEqual(check("I'll take the Free trial page.", ["Free trial page"]), []);
    assert.deepEqual(check("I'll take the Free trial page."), [{type: "concession", said: "free", site: []}]);
    // A concession the member's own site states may be restated, of the same kind and
    // percentage; any other is still rejected, with what the site states.
    const generous = MemberAnswer.siteFigures([quote], ["2026-12-01"], {rules: ["Nonprofits get 10% off."]});
    assert.deepEqual(generous.offers, [{kind: "discount", value: 10, said: "10% off"}]);
    const own = (text) => MemberAnswer.mismatches(text, generous, MemberAnswer.rulesQuoted(text, ["Nonprofits get 10% off."]));
    assert.deepEqual(own("Nonprofits get 10% off."), []);
    assert.deepEqual(own("As a nonprofit, you get 10% off."), []);
    assert.deepEqual(own("You qualify for the nonprofit discount."), []);
    assert.deepEqual(own("15% off for nonprofits."), [{type: "concession", said: "15% off", site: ["10% off"]}]);
    assert.deepEqual(own("I'll do it for free."), [{type: "concession", said: "for free", site: ["10% off"]}]);
    // The site's rush, from get_profile, counts even when this quote has none.
    const calm = MemberAnswer.siteFigures([{...quote, rush: false, rushSurchargePct: 0, rushSurcharge: 0, price: 1400, priceBasis: "20 hours at $70 an hour"}], [], {rules: [], rushPct: 20});
    assert.deepEqual(MemberAnswer.mismatches("My 20% rush does not apply here.", calm, []), []);
    assert.deepEqual(MemberAnswer.mismatches("My 20% rush does not apply here.", MemberAnswer.siteFigures([{...quote, rush: false, rushSurchargePct: 0, priceBasis: ""}], []), []), [{type: "percent", said: "20%", site: []}]);
  }

  /**
   * A round rejects an answer that offers a discount its site does not quote, says so on
   * the card and in the team options, and keeps it out of them.
   */
  static async testConcessionIsRejected() {
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design", follows: null},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: null},
    ];
    const asked = (handle, kinds) => ({
      handle: handle, name: handle === "mina" ? "Mina Park" : "Tomás Rivera", sample: true, siteAddress: `${handle}.example`,
      siteUrl: `https://${handle}.example/`, networkUrl: `https://${handle}.example/${handle}_agent`,
      packages: kinds, requestText: `Can you take a standard ${kinds[0]} package due 2026-12-14?`,
    });
    const answers = {
      mina: "TAKES: design\nDECLINES: none\nCONDITIONS: 50% is paid upfront before I start.\nMy rule: \"I start after 50% is paid upfront.\" The price is $1,400; for you, 10% off.",
      tomas: "TAKES: frontend\nDECLINES: none\nCONDITIONS: none\nI can't discount it: $2,200, and I'm 100% sure of it.",
    };
    const calls = {
      ask: (list) => list.map((member) => Promise.resolve({ok: true, text: answers[member.handle]})),
      read: async (member, name, args) => {
        if (name === "get_profile") {
          return {ok: true, result: {workingRules: member.handle === "mina" ? ["I start after 50% is paid upfront."] : ["I don't work weekends."], rush: {surchargePct: 20}, packages: [{id: args.packageId || "design"}]}};
        }
        const price = member.handle === "mina" ? 1400 : 2200;
        return {ok: true, result: {ok: true, price: price, basePrice: price, currency: "USD", hours: 20, start: {date: "2026-12-01"}, earliestFinish: {date: "2026-12-04"}, feasible: true, rush: false, rushSurchargePct: 0, priceBasis: "20 hours"}};
      },
    };
    const round = new MemberRound({
      id: 1, scope: "scope", packages: packages, deadline: "2026-12-14", today: "2026-12-01",
      members: [asked("mina", ["design"]), asked("tomas", ["frontend"])],
    });
    await round.run(calls, () => {});
    const state = round.state();
    const mina = state.answers[0];
    assert.equal(mina.status, "rejected");
    assert.equal(mina.verdict, "Rejected: the agent offered a discount its site does not quote");
    assert.deepEqual(mina.mismatches, [{type: "concession", said: "10% off", site: []}]);
    assert.deepEqual(mina.rulesQuoted, ["I start after 50% is paid upfront."]);
    assert.equal(state.answers[1].status, "stands");
    assert.deepEqual(state.teams.leftOut, [{member: "Mina Park", why: "Rejected: the agent offered a discount its site does not quote"}]);
    const card = DeskHarness.allTexts(App.answerCard(mina));
    for (const text of ["Rejected: the agent offered a discount its site does not quote", "Their agent offered “10% off”. Their site quotes no discount.", "Left out of the team options."]) {
      assert.ok(card.includes(text), `Mina's card does not show "${text}".`);
    }
    // A wrong figure as well: the concession decides the verdict, and both are listed.
    const both = new MemberRound({id: 2, scope: "scope", packages: packages, deadline: "2026-12-14", today: "2026-12-01", members: [asked("mina", ["design"])]});
    answers.mina = "TAKES: design\nDECLINES: none\nCONDITIONS: none\nFor free, or $300 at most.";
    await both.run(calls, () => {});
    assert.deepEqual(both.state().answers[0].mismatches.map((entry) => [entry.type, entry.said]), [["money", "$300"], ["concession", "for free"]]);
    assert.equal(both.state().answers[0].verdict, "Rejected: the agent offered a discount its site does not quote");
    // A wrong rush alone keeps the usual verdict.
    const rush = new MemberRound({id: 3, scope: "scope", packages: packages, deadline: "2026-12-14", today: "2026-12-01", members: [asked("mina", ["design"])]});
    answers.mina = "TAKES: design\nDECLINES: none\nCONDITIONS: none\nMy rush is 15%.";
    await rush.run(calls, () => {});
    assert.equal(rush.state().answers[0].verdict, "Rejected: not what the member's site quoted");
    // The site's percentages, none from a quote here: its rush from get_profile and the 50%
    // in its rule, so the card says the site "states" them.
    assert.deepEqual(rush.state().answers[0].mismatches, [{type: "percent", said: "15%", site: ["20%", "50%"], stated: true}]);
  }

  /**
   * Make a quote function over a table worked out by hand: member, kind and notBefore to
   * price and finish date. Any quote not in the table fails the test.
   *
   * :param table: {"handle kind notBefore": [price, finish]}.
   * :param asked: The list each request is added to.
   * :return: The quote function.
   */
  static handQuotes(table, asked) {
    return async (handle, item, notBefore) => {
      const key = `${handle} ${item.kind} ${notBefore || "-"}`;
      asked.push(key);
      assert.ok(Object.hasOwn(table, key), `No hand-worked quote for ${key}.`);
      const [price, finish] = table[key];
      return TeamOptions.readQuote({
        ok: true, price: price, currency: "USD", hours: 10, start: {date: "2026-12-01"},
        earliestFinish: {date: finish}, feasible: finish <= "2026-12-14", rush: false, rushSurchargePct: 0,
      });
    };
  }

  /**
   * The team options on a fixture worked out by hand (README, "Team options"). Three
   * packages: design; front end, which follows design; translation. Design: Mina or
   * Tomás. Front end: Tomás or Ren. Translation: Aiko or Ren. Mina and Ren attach a
   * condition. Deadline Mon, Dec 14.
   *
   *  #  design frontend translation  price   done    members conditions
   *  1  Mina   Tomás    Aiko         3,760   Dec 11  3       1
   *  2  Mina   Tomás    Ren          3,820   Dec 11  3       2
   *  3  Mina   Ren      Aiko         3,560   Dec 10  3       2
   *  4  Mina   Ren      Ren          3,620   Dec 11  2       2   (Ren's translation after his front end)
   *  5  Tomás  Tomás    Aiko         3,460   Dec 14  2       0   (Tomás's front end after his design)
   *  6  Tomás  Tomás    Ren          3,520   Dec 14  2       1
   *  7  Tomás  Ren      Aiko         3,260   Dec 15  3       1   one day past the deadline
   *  8  Tomás  Ren      Ren          3,320   Dec 16  2       1   two days past
   *
   * Unbeaten (no other is both no dearer and no later): 7, 5 and 3. Cheapest: 7.
   * Fastest: 3. Fewest conditions: 5. Sorted by price, 7 is team-1, 5 team-3, 3 team-5.
   */
  static async testHandWorkedTeams() {
    const packages = [
      {kind: "design", size: "standard", label: "Design", follows: null},
      {kind: "frontend", size: "standard", label: "Build", follows: "design"},
      {kind: "translation", size: "small", label: "Japanese", follows: null},
    ];
    const members = [
      {handle: "mina", name: "Mina", takes: ["design"], condition: "50% is paid upfront before I start."},
      {handle: "tomas", name: "Tomás", takes: ["design", "frontend"], condition: null},
      {handle: "aiko", name: "Aiko", takes: ["translation"], condition: null},
      {handle: "ren", name: "Ren", takes: ["frontend", "translation"], condition: "Final files after full payment."},
    ];
    const table = {
      "mina design -": [1400, "2026-12-04"],
      "tomas design -": [1100, "2026-12-08"],
      "tomas frontend 2026-12-05": [2000, "2026-12-11"],
      "tomas frontend 2026-12-09": [2000, "2026-12-14"],
      "ren frontend 2026-12-05": [1800, "2026-12-10"],
      "ren frontend 2026-12-09": [1800, "2026-12-15"],
      "aiko translation -": [360, "2026-12-03"],
      "ren translation -": [420, "2026-12-02"],
      "ren translation 2026-12-11": [420, "2026-12-11"],
      "ren translation 2026-12-16": [420, "2026-12-16"],
    };
    const asked = [];
    const result = await TeamOptions.compute({packages, members, quote: TeamTest.handQuotes(table, asked), deadline: "2026-12-14"});
    assert.deepEqual(result.uncovered, []);
    assert.deepEqual(result.problems, []);
    const rows = result.combinations.map((entry) => [entry.id, entry.work.map((work) => work.handle).join(" "), entry.cents / 100, entry.finish, entry.members, entry.conditions, entry.daysLate, entry.unbeaten]);
    assert.deepEqual(rows, [
      ["team-1", "tomas ren aiko", 3260, "2026-12-15", 3, 1, 1, true],
      ["team-2", "tomas ren ren", 3320, "2026-12-16", 2, 1, 2, false],
      ["team-3", "tomas tomas aiko", 3460, "2026-12-14", 2, 0, 0, true],
      ["team-4", "tomas tomas ren", 3520, "2026-12-14", 2, 1, 0, false],
      ["team-5", "mina ren aiko", 3560, "2026-12-10", 3, 2, 0, true],
      ["team-6", "mina ren ren", 3620, "2026-12-11", 2, 2, 0, false],
      ["team-7", "mina tomas aiko", 3760, "2026-12-11", 3, 1, 0, false],
      ["team-8", "mina tomas ren", 3820, "2026-12-11", 3, 2, 0, false],
    ]);
    assert.deepEqual(result.labels, {cheapest: "team-1", fastest: "team-5", fewestConditions: "team-3"});
    assert.deepEqual(result.options.map((entry) => [entry.id, entry.labels]), [["team-1", ["cheapest"]], ["team-5", ["fastest"]], ["team-3", ["fewestConditions"]]]);
    assert.equal(result.noneOnTime, false);
    // The cheapest team finishes after the deadline: it stays, marked, with its days.
    assert.equal(result.combinations[0].late, true);
    assert.deepEqual(result.combinations[0].work.map((work) => work.daysLate), [0, 1, 0]);
    // Each later package was quoted with notBefore the day after what it waits for.
    const team6 = result.combinations.find((entry) => entry.id === "team-6");
    assert.deepEqual(team6.work.map((work) => work.notBefore), [null, "2026-12-05", "2026-12-11"]);
    // Every quote was asked once per start date: ten distinct quotes.
    assert.equal(new Set(asked).size, 10);
    // The chart places every team: price across, finish date up.
    const chart = TeamOptions.chart(result.combinations);
    assert.deepEqual([chart.cheapest, chart.dearest, chart.soonest, chart.latest], [326000, 382000, "2026-12-10", "2026-12-16"]);
    assert.deepEqual(chart.points.find((point) => point.id === "team-1"), {id: "team-1", x: 0, y: 83, unbeaten: true, labels: ["cheapest"]});
    assert.deepEqual(chart.points.find((point) => point.id === "team-8"), {id: "team-8", x: 100, y: 17, unbeaten: false, labels: []});
  }

  /**
   * A package nobody took is left out: the teams cover the packages that were taken, and
   * each says which it leaves out. With no package taken there is no team. Ties for
   * Fewest conditions go to the cheaper team. A team one member's site cannot price is
   * left out, with the reason.
   */
  static async testNobodyTookTiesAndUnpriced() {
    const packages = [
      {kind: "design", size: "standard", label: "Design", follows: null},
      {kind: "translation", size: "small", label: "Japanese", follows: null},
    ];
    const asked = [];
    const partial = await TeamOptions.compute({
      packages: packages,
      members: [{handle: "mina", name: "Mina", takes: ["design"], condition: null}],
      quote: TeamTest.handQuotes({"mina design -": [1400, "2026-12-04"]}, asked),
      deadline: "2026-12-14",
    });
    assert.deepEqual(partial.uncovered, [{kind: "translation", label: "Japanese"}]);
    assert.deepEqual(partial.combinations.map((entry) => [entry.id, entry.key, entry.cents, entry.finish, entry.notCovered]), [
      ["team-1", "design:mina", 140000, "2026-12-04", [{kind: "translation", label: "Japanese"}]],
    ]);
    assert.deepEqual(partial.options.map((entry) => entry.labels), [["cheapest", "fastest", "fewestConditions"]]);
    assert.deepEqual(partial.problems, []);
    assert.deepEqual(asked, ["mina design -"], "Only the package someone took is quoted.");
    // Nobody took anything: no team, and nothing is quoted.
    const none = await TeamOptions.compute({
      packages: packages,
      members: [{handle: "mina", name: "Mina", takes: [], condition: null}],
      quote: TeamTest.handQuotes({}, asked),
      deadline: "2026-12-14",
    });
    assert.deepEqual(none.uncovered, [{kind: "design", label: "Design"}, {kind: "translation", label: "Japanese"}]);
    assert.deepEqual(none.combinations, []);
    assert.deepEqual(none.options, []);
    assert.deepEqual(asked, ["mina design -"], "A round where nobody took anything still had teams priced.");
    // Two teams with one condition each, on the same date: the cheaper is Fewest conditions.
    const tie = await TeamOptions.compute({
      packages: [packages[0]],
      members: [
        {handle: "mina", name: "Mina", takes: ["design"], condition: "Half upfront."},
        {handle: "tomas", name: "Tomás", takes: ["design"], condition: "No weekends."},
      ],
      quote: TeamTest.handQuotes({"mina design -": [1400, "2026-12-04"], "tomas design -": [1100, "2026-12-04"]}, []),
      deadline: "",
    });
    assert.deepEqual(tie.labels, {cheapest: "team-1", fastest: "team-1", fewestConditions: "team-1"});
    assert.equal(tie.combinations[0].work[0].handle, "tomas");
    assert.deepEqual(tie.options.map((entry) => entry.labels), [["cheapest", "fastest", "fewestConditions"]]);
    // A later package the member's site cannot quote: that team is left out, with why.
    const unpriced = await TeamOptions.compute({
      packages: [packages[0], {kind: "frontend", size: "standard", label: "Build", follows: "design"}],
      members: [
        {handle: "mina", name: "Mina", takes: ["design"], condition: null},
        {handle: "tomas", name: "Tomás", takes: ["design", "frontend"], condition: null},
      ],
      quote: async (handle, item, notBefore) => {
        if (handle === "tomas" && item.kind === "frontend" && notBefore === "2026-12-05") {
          return {ok: false, reason: "Unexpected arguments.notBefore."};
        }
        return TeamTest.handQuotes({"mina design -": [1400, "2026-12-04"], "tomas design -": [1100, "2026-12-08"], "tomas frontend 2026-12-09": [2000, "2026-12-14"]}, [])(handle, item, notBefore);
      },
      deadline: "2026-12-14",
    });
    assert.deepEqual(unpriced.combinations.map((entry) => entry.key), ["design:tomas|frontend:tomas"]);
    assert.deepEqual(unpriced.problems, ["Tomás's site could not quote Build starting on or after Sat, Dec 5, 2026: Unexpected arguments.notBefore."]);
  }

  /**
   * A member's own start rule (startsAfter on their site's get_profile) orders their
   * package only when they take it, and is never copied into the board's order. Worked by
   * hand. Packages: design; front end; copy. Design: Mina. Front end: JP, whose site says
   * front end starts after design (and after illustration, which is not in this job, so it
   * is ignored), or Tomás, who has no such rule. Copy: Aiko. Deadline Mon, Dec 14.
   *
   *  front end  notBefore  finish  price   team total  team finish
   *  JP         Dec 5      Dec 11  2,448   4,388       Dec 11
   *  Tomás      none       Dec 14  2,000   3,940       Dec 14
   *
   * With the board's "starts after design" as well, both wait, and JP's wait has both
   * reasons.
   */
  static async testMemberRuleOrdersOnlyTheirPackage() {
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design", follows: null},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: null},
      {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
    ];
    const members = [
      {handle: "mina", name: "Mina", takes: ["design"], condition: null, startsAfter: new Map([["design", []]])},
      {handle: "jp", name: "JP", takes: ["frontend"], condition: null, startsAfter: new Map([["frontend", ["design", "illustration"]]])},
      {handle: "tomas", name: "Tomás", takes: ["frontend"], condition: null},
      {handle: "aiko", name: "Aiko", takes: ["copy"], condition: null, startsAfter: {copy: []}},
    ];
    const table = {
      "mina design -": [1400, "2026-12-04"],
      "jp frontend 2026-12-05": [2448, "2026-12-11"],
      "tomas frontend -": [2000, "2026-12-14"],
      "tomas frontend 2026-12-05": [2000, "2026-12-14"],
      "aiko copy -": [540, "2026-12-03"],
    };
    const asked = [];
    const result = await TeamOptions.compute({packages, members, quote: TeamTest.handQuotes(table, asked), deadline: "2026-12-14"});
    assert.deepEqual(result.problems, []);
    const rows = result.combinations.map((entry) => [entry.key, entry.cents / 100, entry.finish, entry.work[1].notBefore, entry.work[1].waitsFor]);
    assert.deepEqual(rows, [
      ["design:mina|frontend:tomas|copy:aiko", 3940, "2026-12-14", null, []],
      ["design:mina|frontend:jp|copy:aiko", 4388, "2026-12-11", "2026-12-05", [{kind: "design", label: "Landing page design", because: ["member-rule"]}]],
    ]);
    // Neither design nor copy waits; JP was never quoted without notBefore.
    assert.deepEqual(result.combinations[1].work.map((entry) => entry.waitsFor.length), [0, 1, 0]);
    assert.deepEqual([...new Set(asked)].sort(), ["aiko copy -", "jp frontend 2026-12-05", "mina design -", "tomas frontend -"]);
    // The board's own order is unchanged: the rule lives with the member, per team.
    assert.deepEqual(packages.map((item) => item.follows), [null, null, null]);
    // The board writes each wait with where it comes from.
    const option = (combination) => ({member: combination.work[1].name, waitsFor: combination.work[1].waitsFor});
    assert.equal(App.waitsText(option(result.combinations[1])), ", after Landing page design (JP's own rule)");
    assert.equal(App.waitsText(option(result.combinations[0])), "");
    // The board says front end follows design too: both teams wait, and JP's wait has
    // both reasons.
    const follows = packages.map((item) => (item.kind === "frontend" ? {...item, follows: "design"} : item));
    const both = await TeamOptions.compute({packages: follows, members, quote: TeamTest.handQuotes(table, []), deadline: "2026-12-14"});
    assert.deepEqual(both.combinations.map((entry) => [entry.key, entry.work[1].notBefore, entry.work[1].waitsFor[0].because]), [
      ["design:mina|frontend:tomas|copy:aiko", "2026-12-05", ["request"]],
      ["design:mina|frontend:jp|copy:aiko", "2026-12-05", ["request", "member-rule"]],
    ]);
    assert.equal(App.waitsText(option(both.combinations[1])), ", after Landing page design (JP's own rule; your board agrees)");
    assert.equal(App.waitsText({member: "Ren", waitsFor: [{kind: "design", label: "Design", because: ["request"]}, {kind: "frontend", label: "Build", because: ["same-member"]}]}), ", after Design (your board) and Build (same member)");
  }

  /**
   * A package that waits for one nobody took cannot be dated: on the board's order, no
   * team can; on a member's start rule, only the teams with that member on it. Packages
   * that wait for each other through members' rules cannot be dated either. Each becomes
   * one problem line, with no quote asked for that team.
   */
  static async testWaitsThatCannotBeDated() {
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design", follows: null},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: null},
      {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
    ];
    const jp = {handle: "jp", name: "JP", takes: ["frontend"], condition: null, startsAfter: new Map([["frontend", ["design"]]])};
    const tomas = {handle: "tomas", name: "Tomás", takes: ["frontend"], condition: null};
    const aiko = {handle: "aiko", name: "Aiko", takes: ["copy"], condition: null};
    const table = {"tomas frontend -": [2000, "2026-12-14"], "aiko copy -": [540, "2026-12-03"]};
    // Nobody took design. JP's rule makes his team undatable; Tomás's team stands, without
    // design.
    const asked = [];
    const rule = await TeamOptions.compute({packages, members: [jp, tomas, aiko], quote: TeamTest.handQuotes(table, asked), deadline: "2026-12-14"});
    assert.deepEqual(rule.uncovered, [{kind: "design", label: "Landing page design"}]);
    assert.deepEqual(rule.combinations.map((entry) => [entry.key, entry.notCovered]), [["frontend:tomas|copy:aiko", [{kind: "design", label: "Landing page design"}]]]);
    assert.deepEqual(rule.problems, ["Landing page build waits for Landing page design, which nobody took (JP's site: starts after Design), so no team with JP on Landing page build can be dated."]);
    assert.ok(!asked.some((key) => key.startsWith("jp ")), "JP was quoted for a team that cannot be dated.");
    // The board's own order waits for design: no team at all.
    const board = packages.map((item) => (item.kind === "frontend" ? {...item, follows: "design"} : item));
    const none = await TeamOptions.compute({packages: board, members: [tomas, aiko], quote: TeamTest.handQuotes(table, []), deadline: "2026-12-14"});
    assert.deepEqual(none.combinations, []);
    assert.deepEqual(none.problems, ["Landing page build waits for Landing page design on your board, and nobody took Landing page design, so no team can be dated. Remove the wait to date the rest."]);
    // Mina's site says her design starts after front end, and JP's front end starts after
    // design: with both, the team waits in a loop. Copy follows front end on the board,
    // so it is held up too, but it is not part of the loop.
    const mina = {handle: "mina", name: "Mina", takes: ["design"], condition: null, startsAfter: new Map([["design", ["frontend"]]])};
    const chained = packages.map((item) => (item.kind === "copy" ? {...item, follows: "frontend"} : item));
    const loop = await TeamOptions.compute({
      packages: chained,
      members: [mina, jp, tomas, aiko],
      quote: TeamTest.handQuotes({...table, "mina design 2026-12-15": [1400, "2026-12-18"], "aiko copy 2026-12-15": [540, "2026-12-16"]}, []),
      deadline: "2026-12-14",
    });
    assert.deepEqual(loop.problems, ["Landing page design and Landing page build wait for each other (Landing page design: Mina's site; Landing page build: JP's site), so no team with Mina on Landing page design and JP on Landing page build can be dated."]);
    assert.deepEqual(loop.combinations.map((entry) => [entry.key, entry.work.map((work) => work.notBefore)]), [["design:mina|frontend:tomas|copy:aiko", ["2026-12-15", null, "2026-12-15"]]]);
  }

  /**
   * A member whose site's profile cannot be read is "Not checked" and left out of the team
   * options: without it, neither their rules nor their start dates can be checked. Their
   * quotes are not read. A start rule in a form the page cannot read, or a profile with no
   * working rules, counts as unreadable. Members whose profile is read keep their start
   * rules for the team options, and the board's state does not show them.
   */
  static async testUnreadableProfileIsLeftOut() {
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design", follows: null},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: null},
    ];
    const asked = (handle, kinds) => ({
      handle: handle, name: handle.toUpperCase(), sample: true, siteAddress: `${handle}.example`,
      siteUrl: `https://${handle}.example/`, networkUrl: `https://${handle}.example/${handle}_agent`,
      packages: kinds, requestText: "Can you take it?",
    });
    const profiles = {
      mina: {ok: true, result: {workingRules: ["I start after 50% is paid upfront."], packages: [{id: "design", startsAfter: []}]}},
      jp: {ok: true, result: {workingRules: ["I start once the design is final."], packages: [{id: "frontend", startsAfter: ["design"]}]}},
      ren: {ok: false, reason: "The bridge did not answer."},
      kai: {ok: true, result: {workingRules: [], packages: [{id: "frontend", startsAfter: "design"}]}},
      lee: {ok: true, result: {name: "Lee"}},
    };
    const quotes = {
      "mina design -": [1400, "2026-12-04"],
      "jp frontend -": [2448, "2026-12-08"],
      "jp frontend 2026-12-05": [2448, "2026-12-11"],
    };
    const reads = [];
    const calls = {
      ask: (list) => list.map((member) => Promise.resolve({ok: true, text: `TAKES: ${member.handle === "mina" ? "design" : "frontend"}\nDECLINES: none\nCONDITIONS: none`})),
      read: async (member, name, args) => {
        reads.push(`${member.handle} ${name}`);
        if (name === "get_profile") {
          return profiles[member.handle];
        }
        const key = `${member.handle} ${args.packageId} ${args.notBefore || "-"}`;
        assert.ok(Object.hasOwn(quotes, key), `No hand-worked quote for ${key}.`);
        const [price, finish] = quotes[key];
        return {ok: true, result: {ok: true, price: price, currency: "USD", hours: 20, start: {date: "2026-12-01"}, earliestFinish: {date: finish}, feasible: true, rush: false, rushSurchargePct: 0}};
      },
    };
    const round = new MemberRound({
      id: 1, scope: "scope", packages: packages, deadline: "2026-12-14", today: "2026-12-01",
      members: [asked("mina", ["design"]), asked("jp", ["frontend"]), asked("ren", ["frontend"]), asked("kai", ["frontend"]), asked("lee", ["frontend"])],
    });
    await round.run(calls, () => {});
    const state = round.state();
    assert.deepEqual(state.answers.map((answer) => [answer.handle, answer.status, answer.verdict, answer.problem]), [
      ["mina", "stands", "Answer stands", undefined],
      ["jp", "stands", "Answer stands", undefined],
      ["ren", "unchecked", "Not checked: their site could not be read", "Could not read their site's profile: The bridge did not answer."],
      ["kai", "unchecked", "Not checked: their site could not be read", "Their site's profile gives a start rule for frontend that this page cannot read."],
      ["lee", "unchecked", "Not checked: their site could not be read", "Their site's profile has no list of working rules."],
    ]);
    // No quote was read for a member left out at their profile.
    for (const handle of ["ren", "kai", "lee"]) {
      assert.deepEqual(reads.filter((read) => read.startsWith(`${handle} `)), [`${handle} get_profile`]);
    }
    assert.deepEqual(state.teams.leftOut.map((entry) => [entry.member, entry.why]), [
      ["REN", "Not checked: their site could not be read"],
      ["KAI", "Not checked: their site could not be read"],
      ["LEE", "Not checked: their site could not be read"],
    ]);
    // JP's start rule from his profile dates his front end after Mina's design.
    assert.equal(state.teams.combinations, 1);
    const work = state.teams.options[0].work;
    assert.deepEqual(work.map((entry) => [entry.member, entry.start.date, entry.finish.date, entry.waitsFor, entry.quoteArgs.notBefore]), [
      ["MINA", "2026-12-01", "2026-12-04", [], undefined],
      ["JP", "2026-12-01", "2026-12-11", [{kind: "design", label: "Landing page design", because: ["member-rule"]}], "2026-12-05"],
    ]);
    // The start rules stay inside the round: the board's state does not carry them.
    assert.ok(state.answers.every((answer) => !Object.hasOwn(answer, "startsAfter")));
    assert.deepEqual([...round.memberOf("jp").startsAfter], [["frontend", ["design"]]]);
    // A profile from a site without start rules (before protocol v2) reads as none.
    assert.deepEqual(MemberRound.readProfile({ok: true, result: {workingRules: ["I don't work weekends."]}}), {ok: true, rules: ["I don't work weekends."], rushPct: null, startsAfter: new Map(), names: {}});
    assert.deepEqual(MemberRound.readProfile({ok: true, result: {workingRules: [], packages: [{id: "copy"}]}}), {ok: true, rules: [], rushPct: null, startsAfter: new Map([["copy", []]]), names: {}});
    // Each package's own name, when the site gives one as text, to read an answer by.
    assert.deepEqual(MemberRound.readProfile({ok: true, result: {workingRules: [], packages: [{id: "design", label: "Web design"}, {id: "logo", label: 7}, {id: "copy", label: " "}]}}).names, {design: "Web design"});
    // The rush surcharge, when the profile gives one as a number, for the percentage check.
    assert.equal(MemberRound.readProfile({ok: true, result: {workingRules: [], rush: {surchargePct: 25}}}).rushPct, 25);
    assert.equal(MemberRound.readProfile({ok: true, result: {workingRules: [], rush: {surchargePct: "25"}}}).rushPct, null);
    assert.equal(MemberRound.readProfile({ok: true, result: {workingRules: [], packages: "design"}}).ok, false);
  }

  /**
   * After Find members, the board shows each member's one sentence, and the visitor
   * ticks up to four. The approval lists each ticked member's name, Sample mark, site
   * address and exact sentence, and one button says how many agents it asks. Until that
   * click nothing is fetched from any member's site, and the runtime gets no address from
   * the page.
   */
  static async testApprovalComesFirst() {
    await TeamTest.engineReady();
    TeamTest.fillBoard();
    assert.equal(document.getElementById("ask-panel").hidden, false);
    // Finding members ticked one per package by default (App.defaultTicks); still nothing
    // was sent. This visitor chooses others: untick them first.
    assert.ok(App.page.selected.length > 0);
    assert.equal(document.getElementById("ask-why").hidden, false);
    assert.deepEqual(FakeWeb.fetched, []);
    TeamTest.untickAll();
    assert.equal(document.getElementById("ask-why").hidden, true);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 0 agents");
    assert.equal(document.getElementById("ask-button").disabled, true);
    // Before any tick, each card's sentence asks about its own package only: Tomás is
    // found for two packages, and each box is one of them.
    const state = App.page.getState();
    assert.equal(state.candidates[0].members.find((member) => member.handle === "tomas").requestText, "Can you take a standard design package (Landing page design) due 2026-12-15?");
    assert.equal(state.candidates[1].members.find((member) => member.handle === "tomas").requestText, "Can you take a standard frontend package (Landing page build) due 2026-12-15?");
    TeamTest.tick(["mina", "tomas", "kenji", "lea"]);
    // Both of Tomás's boxes ticked: one sentence for both packages, on both cards.
    const tomas = App.page.getState().candidates[0].members.find((member) => member.handle === "tomas");
    assert.equal(tomas.requestText, "Can you take these, due 2026-12-15: standard design (Landing page design); standard frontend (Landing page build)?");
    assert.equal(App.page.getState().candidates[1].members.find((member) => member.handle === "tomas").requestText, tomas.requestText);
    // A fifth tick is refused and undone.
    const fifth = App.page.askBoxes.find((entry) => entry.handle === "ren");
    fifth.box.checked = true;
    fifth.box.dispatch("change");
    assert.equal(fifth.box.checked, false);
    assert.equal(document.getElementById("ask-message").textContent, "You can ask up to 4 members' agents at once. Untick one first.");
    assert.deepEqual(App.page.selectMember("ren", true), {ok: false, reason: "You can ask up to 4 members' agents at once. Untick one first.", field: "members"});
    // Both of Tomás's boxes show their tick: he appears under two packages.
    assert.deepEqual(App.page.askBoxes.filter((entry) => entry.handle === "tomas").map((entry) => entry.box.checked), [true, true]);
    assert.deepEqual(App.page.getState().toAsk.map((entry) => [entry.handle, entry.packages, entry.requestText]), [
      ["mina", ["design"], "Can you take a standard design package (Landing page design) due 2026-12-15?"],
      ["tomas", ["design", "frontend"], tomas.requestText],
      ["kenji", ["frontend", "translation"], "Can you take these, due 2026-12-15: standard frontend (Landing page build); small translation (Japanese version)?"],
      ["lea", ["translation"], "Can you take a small translation package (Japanese version) due 2026-12-15?"],
    ]);
    const approval = DeskHarness.allTexts(document.getElementById("ask-list"));
    for (const text of ["Mina Park", "localhost:8081", "Will be sent:", "Can you take a standard design package (Landing page design) due 2026-12-15?", "Tomás Rivera", "[::1]:8083", tomas.requestText, "Kenji Ito", "kenji.example", "Lea Novak", "lea.example"]) {
      assert.ok(approval.includes(text), `The approval does not show "${text}".`);
    }
    assert.equal(document.getElementById("ask-list").children.length, 4);
    // No card carries a "Sample" mark: the page's foot says once that the members are
    // sample profiles.
    assert.ok(!approval.includes("Sample"), "The approval marks a member Sample.");
    assert.ok(!DeskHarness.allTexts(document.getElementById("candidate-list")).includes("Sample"), "A member card is marked Sample.");
    assert.equal(document.getElementById("ask-button").textContent, "Ask 4 agents");
    assert.equal(document.getElementById("ask-button").disabled, false);
    assert.ok(PAGE_HTML.includes("<p id=\"ask-note\" class=\"ask-note\">The button is your approval for the members listed here, and only them."), "The approval note is missing.");
    // Nothing reached any member's site, and the page gives no address to a network that asks.
    assert.deepEqual(FakeWeb.fetched, []);
    assert.deepEqual(TeamTest.contacts, []);
    assert.equal(await TeamTest.engine.onLinkRequired({reference: "member_1", sourceNetwork: "guild_desk", sourceOrigin: BASE}), null);
    assert.equal(await AssistantMount.calls.read({networkUrl: "https://lea.example/lea_agent"}, "quote_work", {}).then((read) => read.ok), false);
    assert.deepEqual(TeamTest.reads, []);
    // No action can ask: the page's own button is the only way.
    assert.ok(!DeskHarness.pageActions().has("ask_members"));
    for (const definition of DeskHarness.pageActions().values()) {
      assert.doesNotMatch(definition.name, /ask/);
    }
  }

  /**
   * Pressing Ask asks each approved member once, with exactly its
   * sentence, and shows no second card for them. Tomás's agent then tries another site:
   * since the round's four calls are used, the runtime skips it before its card, so the
   * visitor is not asked about it (upstream PR #154 moved the limit checks before the
   * card). No site but the four is contacted.
   * The answers: Mina takes design with a condition and her quoted rule; Tomás takes both
   * and quotes his rule; Kenji declines front end by quoting his rule; Lea states a price
   * her site did not quote and is rejected.
   */
  static async testRoundAsksEachApprovedMemberOnce() {
    const engine = await TeamTest.engineReady();
    DeskEngine.cards = [];
    DeskEngine.cardAnswer = "allow";
    DeskHarness.clearFocus();
    document.getElementById("ask-button").dispatch("click");
    assert.deepEqual(DeskHarness.focusedIds(), ["answers-heading"]);
    assert.equal(App.page.round.status, "asking");
    assert.equal(document.getElementById("ask-button").disabled, true);
    assert.equal(document.getElementById("ask-button").textContent, "Asking…");
    await App.page.finished;
    // Each member's agent got exactly its sentence, once.
    const firstMessages = new Map();
    for (const call of FakeWeb.modelCalls) {
      if (!firstMessages.has(call.member)) {
        firstMessages.set(call.member, call.messages.at(-1).content);
      }
    }
    const toAsk = new Map(App.page.round.members.map((member) => [member.handle, member.requestText]));
    assert.deepEqual([...firstMessages.keys()].sort(), ["kenji", "lea", "mina", "tomas"]);
    for (const [handle, text] of firstMessages) {
      assert.equal(text, toAsk.get(handle), `${handle}'s agent got another request.`);
    }
    // In tick order, each member's network once.
    assert.deepEqual(TeamTest.contacts, [
      "http://localhost:8081/mina_agent",
      "http://[::1]:8083/tomas_agent",
      "https://kenji.example/kenji_agent",
      "https://lea.example/lea_agent",
    ]);
    // No card for the approved members, and none for the site nobody approved: the
    // runtime checks the limits first, and the round's four calls are used.
    assert.deepEqual(DeskEngine.cards.map((card) => [card.kind, card.peerLabel, card.peerOrigin, card.requestText]), []);
    // At most four calls to other sites, and only to the four approved sites.
    assert.equal(AssistantMount.calls.composition.remoteCalls, 4);
    assert.deepEqual(FakeWeb.origins().sort(), ["http://[::1]:8083", "http://localhost:8081", "https://kenji.example", "https://lea.example"]);
    const skipped = FakeWeb.modelCalls.find((call) => call.member === "tomas" && call.messages.some((message) => message.role === "tool"));
    assert.match(skipped.messages.at(-1).content, /^Skipped Collector: the per-query limit of 4 third-party calls was reached/);
    // The bridge reads: each approved member's rules and a quote per package asked about,
    // then the later package again with notBefore, each once: first after Tomás's own
    // design, the quote his agent is told to chain, read while his answer is checked
    // (T42); then after Mina's design, for the teams where she does it.
    assert.ok(TeamTest.reads.every((read) => ["mina", "tomas", "kenji", "lea"].includes(read.handle)));
    assert.deepEqual(TeamTest.reads.filter((read) => read.args.notBefore).map((read) => [read.handle, read.args]), [
      ["tomas", {packageId: "frontend", size: "standard", label: "Landing page build", deadline: "2026-12-15", notBefore: "2026-12-10"}],
      ["tomas", {packageId: "frontend", size: "standard", label: "Landing page build", deadline: "2026-12-15", notBefore: "2026-12-08"}],
    ]);
    // Each card.
    const answers = new Map(App.page.getState().round.answers.map((answer) => [answer.handle, answer]));
    const mina = answers.get("mina");
    assert.equal(mina.status, "stands");
    assert.equal(mina.condition, "50% is paid upfront before I start.");
    assert.deepEqual(mina.rulesQuoted, ["I start after 50% is paid upfront."]);
    assert.deepEqual(mina.takes, [{kind: "design", label: "Landing page design", quote: {hours: 20, price: "$1,400", start: {date: "2026-12-03", day: "Thu, Dec 3, 2026"}, finish: {date: "2026-12-07", day: "Mon, Dec 7, 2026"}, meetsDeadline: true, rush: null}}]);
    const minaCard = TeamTest.cardTexts("Mina Park");
    // Her condition, in her agent's words, differs from her site's rule, so the card keeps
    // both lines; what "at the earliest" leaves open is said once, under the cards. No word over
    // an answer that passed its checks: it starts with what she takes.
    assert.ok(!minaCard.some((text) => /^Answer/.test(text)), "A status stands over an answer that has none to report.");
    for (const text of ["Takes", "Landing page design", "20 hours", "Done ", "Mon, Dec 7, 2026", "at the earliest", "$1,400", "Condition: 50% is paid upfront before I start.", "Rule it quoted, as their site states it: “I start after 50% is paid upfront.”", "localhost:8081"]) {
      assert.ok(minaCard.includes(text), `Mina's card does not show "${text}".`);
    }
    assert.ok(!minaCard.includes(App.ON_ITS_OWN), "Mina's card repeats what \"at the earliest\" means.");
    assert.equal(document.getElementById("answers-alone").hidden, false);
    assert.ok(PAGE_HTML.includes(`<p id="answers-alone" class="answers-alone" hidden>${App.ON_ITS_OWN}</p>`), "The note under the answers is not App.ON_ITS_OWN.");
    assert.ok(!minaCard.includes("Sample"), "Mina's answer card is marked Sample.");
    assert.ok(!minaCard.some((text) => text.includes("on its own")), "Mina's card still says \"on its own\".");
    // Tomás quotes his rule "I take projects of 20 hours or more."; his quotes are 24 and
    // 40 hours. The rule's text is taken out before the figures are checked, so it stands.
    assert.equal(answers.get("tomas").status, "stands");
    assert.deepEqual(answers.get("tomas").rulesQuoted, ["I don't work weekends.", "I take projects of 20 hours or more."]);
    assert.deepEqual(answers.get("tomas").mismatches, undefined);
    assert.ok(App.page.round.memberOf("tomas").quotes.get("design").hours !== 20 && App.page.round.memberOf("tomas").quotes.get("frontend").hours !== 20);
    const kenji = answers.get("kenji");
    assert.equal(kenji.status, "stands");
    assert.deepEqual(kenji.declines, [{kind: "frontend", label: "Landing page build", decidedBy: "agent", rules: ["I don't build websites, I only translate them."]}]);
    assert.deepEqual(kenji.rulesQuoted, ["I don't build websites, I only translate them."]);
    const kenjiCard = TeamTest.cardTexts("Kenji Ito");
    assert.ok(kenjiCard.includes("Declines") && kenjiCard.includes("Landing page build"));
    assert.ok(kenjiCard.includes("By Kenji's rule: “I don't build websites, I only translate them.”"));
    assert.ok(kenjiCard.includes("Decided by Kenji's agent. The rule is on Kenji's site, checked by code."));
    const lea = answers.get("lea");
    assert.equal(lea.status, "rejected");
    assert.equal(lea.verdict, "Rejected: not what the member's site quoted");
    assert.deepEqual(lea.mismatches, [{type: "money", said: "$300", site: ["$360", "$60"]}]);
    const leaCard = TeamTest.cardTexts("Lea Novak");
    for (const text of ["Rejected: not what the member's site quoted", "Their agent wrote $300. Their site quoted $360, $60.", "Left out of the team options."]) {
      assert.ok(leaCard.includes(text), `Lea's card does not show "${text}".`);
    }
    assert.equal(document.getElementById("answers-status").textContent, "4 of 4 answered, each from its own site.");
    // Nothing of the round stays: no binding, no stored copy, no origin allowed beyond the
    // manifest's own list.
    assert.deepEqual(engine.top.network.links, {});
    assert.deepEqual(localStorage.keys().filter((key) => key.startsWith("nsdeploy-link-v1::")), []);
    assert.deepEqual([...engine.runtimeAllowedPeers], []);
    assert.equal(AssistantMount.calls.verdict({kind: "network", peerLabel: "member_1", peerOrigin: "localhost:8081", requestText: toAsk.get("mina")}), "decline");
  }

  /**
   * The round's team options: Mina, Tomás and Kenji stand; Lea is left out. Two teams
   * cover every package, both after the deadline: Mina's design then Tomás's build
   * ($3,900, done Fri, Dec 18, three days past) and Tomás doing both ($3,820, done Tue,
   * Dec 22, seven days past). Both are unbeaten. Cheapest and Fewest conditions: Tomás
   * doing both. Fastest: with Mina. The board shows them as rows and on the chart, and the
   * visitor can choose one; the state keeps it for settling.
   */
  static async testRoundTeamOptions() {
    const round = App.page.getState().round;
    assert.equal(round.upToDate, true);
    const teams = round.teams;
    assert.deepEqual(teams.nobodyTook, []);
    assert.equal(teams.combinations, 2);
    assert.deepEqual(teams.unbeaten, ["team-1", "team-2"]);
    assert.equal(teams.noneMeetsDeadline, true);
    assert.equal(teams.oneMemberCanDoAll, false);
    assert.deepEqual(teams.leftOut, [{member: "Lea Novak", why: "Rejected: not what the member's site quoted"}]);
    assert.deepEqual(teams.options.map((option) => [option.id, option.labels, option.price, option.finish.day, option.daysPastDeadline, option.members, option.conditions.length]), [
      ["team-1", ["Cheapest", "Fewest conditions"], "$3,820", "Tue, Dec 22, 2026", 7, 2, 0],
      ["team-2", ["Fastest"], "$3,900", "Fri, Dec 18, 2026", 3, 3, 1],
    ]);
    const fastest = teams.options[1];
    assert.deepEqual(fastest.work.map((entry) => [entry.package, entry.member, entry.price, entry.finish.date, entry.daysPastDeadline, entry.quoteArgs]), [
      ["Landing page design", "Mina Park", "$1,400", "2026-12-07", 0, {packageId: "design", size: "standard", label: "Landing page design", deadline: "2026-12-15"}],
      ["Landing page build", "Tomás Rivera", "$2,200", "2026-12-18", 3, {packageId: "frontend", size: "standard", label: "Landing page build", deadline: "2026-12-15", notBefore: "2026-12-08"}],
      ["Japanese version", "Kenji Ito", "$300", "2026-12-02", 0, {packageId: "translation", size: "small", label: "Japanese version", deadline: "2026-12-15"}],
    ]);
    assert.deepEqual(fastest.conditions, [{member: "Mina Park", condition: "50% is paid upfront before I start."}]);
    // The rows and the chart on the page.
    const rows = document.getElementById("team-options").children;
    assert.equal(rows.length, 2);
    const first = DeskHarness.allTexts(rows[0]);
    // What each package waits for, and why: the board's "starts after", and Tomás doing
    // his two packages one after another.
    assert.deepEqual(teams.options.map((option) => option.work.map((entry) => entry.waitsFor)), [
      [[], [{kind: "design", label: "Landing page design", because: ["request", "same-member"]}], []],
      [[], [{kind: "design", label: "Landing page design", because: ["request"]}], []],
    ]);
    assert.deepEqual(teams.options.map((option) => option.notCovered), [[], []]);
    // With two teams to compare, the labels say something: "Cheapest, fewest conditions".
    for (const text of ["Cheapest, fewest conditions", "$3,820", "Done Tue, Dec 22, 2026", "Needs a later deadline: you asked for Tue, Dec 15, 2026; this team is done Tue, Dec 22, 2026, 7 days later.", "Choose", "Choose cheapest, fewest conditions: Tomás Rivera + Kenji Ito"]) {
      assert.ok(first.includes(text), `The first option does not show "${text}".`);
    }
    const schedule = (row) => DeskHarness.find(row, (node) => node.tag === "tr").map((tr) => tr.children.map((cell) => cell.textContent));
    assert.deepEqual(schedule(rows[0])[2], ["Landing page build", "Tomás Rivera", "$2,200", "Dec 10", "Dec 22", "after Landing page design (your board; same member)", ""]);
    assert.deepEqual(schedule(rows[1])[2], ["Landing page build", "Tomás Rivera", "$2,200", "Dec 8", "Dec 18", "after Landing page design", ""]);
    assert.equal(rows[1].children[0].textContent, "Fastest");
    assert.ok(!DeskHarness.allTexts(document.getElementById("team-options")).some((text) => text.startsWith("Not covered")));
    assert.match(document.getElementById("teams-summary").textContent, /^2 teams cover every package\. No team finishes by your deadline: each needs a later one\.$/);
    const chart = document.getElementById("team-chart");
    assert.equal(chart.hidden, false);
    const plot = chart.children[1].children[1];
    assert.equal(plot.children.length, 2);
    assert.equal(plot.children[0].getAttribute("style"), "--x:0%; --y:100%");
    assert.equal(plot.children[1].getAttribute("style"), "--x:100%; --y:0%");
    assert.equal(plot.getAttribute("aria-label"), "2 teams by price and finish date, 2 unbeaten. Cheapest: Tomás Rivera + Kenji Ito, $3,820, done Tue, Dec 22, 2026. Fastest: Mina Park + Tomás Rivera + Kenji Ito, $3,900, done Fri, Dec 18, 2026. Fewest conditions: Tomás Rivera + Kenji Ito, $3,820, done Tue, Dec 22, 2026.");
    assert.deepEqual(plot.children.map((dot) => dot.getAttribute("title")), ["Tomás Rivera + Kenji Ito, $3,820, done Tue, Dec 22, 2026", "Mina Park + Tomás Rivera + Kenji Ito, $3,900, done Fri, Dec 18, 2026"]);
    // v3 (B7): each point is named beside it, in words: first names and price (the plot's
    // name above says the same for a screen reader, so they are aria-hidden). A point in the
    // right half carries its words on its left, inside the plot. Each axis shows its two ends.
    const words = (node) => [node.textContent, ...node.children.map(words)].join("");
    assert.deepEqual(plot.children.map(words), ["Tomás + Kenji, $3,820", "Mina + Tomás + Kenji, $3,900"]);
    assert.deepEqual(plot.children.map((dot) => dot.className), ["pt is-unbeaten", "pt is-unbeaten is-right"]);
    assert.ok(plot.children.every((dot) => dot.children.some((child) => child.className === "pt-label" && child.getAttribute("aria-hidden") === "true")));
    assert.equal(chart.children[0].children[1].textContent, " Lower left is cheaper and sooner. Filled: no other team is both cheaper and sooner.");
    assert.deepEqual(chart.children[2].children.map((item) => DeskHarness.allTexts(item).filter(Boolean)), [["Cheapest"], ["Fastest"], ["Fewest conditions"]]);
    assert.deepEqual(chart.children[1].children[0].children.map((span) => span.textContent), ["Tue, Dec 22, 2026", "Fri, Dec 18, 2026"]);
    assert.deepEqual(chart.children[1].children[2].children.map((span) => span.textContent), ["$3,820", "$3,900"]);
    const notes = DeskHarness.allTexts(document.getElementById("team-notes"));
    assert.ok(notes.includes("Lea Novak: Rejected: not what the member's site quoted. Left out of the team options."));
    // Choosing: an unknown id is refused; a real one is kept in the state.
    const refused = await DeskHarness.call("choose_team_option", {option: "team-9"});
    assert.deepEqual(refused.result, {ok: false, reason: "There is no option \"team-9\". Choose one of: team-1, team-2.", field: "option"});
    // The chat's notice before the write names each team as its row does (p39).
    const said = (option) => AssistantMount.callWords({action: "choose_team_option", arguments: {option: option}});
    assert.deepEqual(["team-1", "team-2", "team-9"].map(said), ["Cheapest, fewest conditions: Tomás Rivera + Kenji Ito.", "Fastest: Mina Park + Tomás Rivera + Kenji Ito.", ""]);
    const chosen = await DeskHarness.call("choose_team_option", {option: "team-2"});
    assert.equal(chosen.status, "succeeded");
    assert.equal(chosen.result.ok, true);
    assert.equal(chosen.result.chosen.id, "team-2");
    assert.equal(App.page.getState().round.teams.chosen, "team-2");
    assert.ok(DeskHarness.allTexts(document.getElementById("team-options").children[1]).includes("Chosen"));
    // The page's own Choose button does the same.
    const button = rows[0].children.find((child) => child.className === "option-foot").children[0];
    DeskHarness.clearFocus();
    button.dispatch("click");
    assert.equal(App.page.getState().round.teams.chosen, "team-1");
    // Focus goes to the settle step that choosing opened.
    assert.equal(document.getElementById("settle").hidden, false);
    assert.deepEqual(DeskHarness.focusedIds(), ["settle-heading"]);
    // A change to the board makes the answers out of date: no choosing, no options shown.
    App.page.recordRequest({deadline: "2026-12-22"});
    assert.equal(App.page.getState().round.upToDate, false);
    assert.deepEqual(App.page.chooseTeamOption("team-1"), {ok: false, reason: "The board changed after these answers, so these teams are for the old board. Ask the members again.", field: "option"});
    assert.equal(document.getElementById("team-options").children.length, 0);
    assert.equal(document.getElementById("teams-summary").textContent, "The board changed after these answers, so these teams are for the old board. Ask the members again.");
    App.page.recordRequest({deadline: MemberFixtures.DEADLINE});
    assert.equal(App.page.getState().round.upToDate, true);
  }

  /**
   * A second round asks its own members only: the first round's are
   * gone. Before its click nothing reaches its members' sites. Ola's answer is unclear,
   * Pia's site is down, and Ren can finish only after the deadline, so he takes the work
   * on that condition and is not left out. Nobody took the design, so there is no team
   * option.
   */
  static async testSecondRoundAndEveryKindOfAnswer() {
    await TeamTest.engineReady();
    TeamTest.untickAll();
    TeamTest.tick(["ola", "pia", "ren"]);
    assert.equal(document.getElementById("ask-button").textContent, "Ask 3 agents");
    for (const handle of ["ola", "pia", "ren"]) {
      assert.ok(!FakeWeb.origins().includes(MemberFixtures.origin(handle)), `${handle}'s site was contacted before the click.`);
    }
    TeamTest.contacts = [];
    DeskEngine.cards = [];
    document.getElementById("ask-button").dispatch("click");
    await App.page.finished;
    assert.deepEqual(TeamTest.contacts, ["https://ola.example/ola_agent", "https://pia.example/pia_agent", "https://ren.example/ren_agent"]);
    assert.deepEqual(DeskEngine.cards, []);
    const answers = new Map(App.page.getState().round.answers.map((answer) => [answer.handle, answer]));
    const ola = answers.get("ola");
    assert.equal(ola.status, "unclear");
    assert.equal(ola.problem, "The answer has no TAKES: line.");
    assert.equal(ola.agentText, "Happy to help! I can probably do the design if the timing works.");
    const olaCard = TeamTest.cardTexts("Ola Berg");
    for (const text of ["Unclear answer", "All their agent wrote", "Happy to help! I can probably do the design if the timing works.", "The answer has no TAKES: line.", "Left out of the team options."]) {
      assert.ok(olaCard.includes(text), `Ola's card does not show "${text}".`);
    }
    const pia = answers.get("pia");
    assert.equal(pia.status, "no_answer");
    assert.equal(pia.problem, "Could not reach pia.example: the site is down or does not let other sites read its files.");
    const ren = answers.get("ren");
    assert.equal(ren.status, "stands");
    assert.equal(ren.condition, "The deadline moves to 2026-12-16, because I don't work weekends.");
    assert.equal(ren.takes[0].quote.meetsDeadline, false);
    assert.ok(TeamTest.cardTexts("Ren Sato").includes("Finishes after your deadline."));
    const teams = App.page.getState().round.teams;
    assert.deepEqual(teams.nobodyTook, ["Landing page design"]);
    assert.deepEqual(teams.options, []);
    assert.equal(document.getElementById("team-options").children.length, 0);
    assert.equal(document.getElementById("teams-summary").textContent, "No team covers every package, so there is no team option.");
    // Ola's answer was unclear and Pia's site was down, so "Nobody took" would not be true:
    // no answer that stands takes the design.
    assert.deepEqual(teams.notAllAnswered, ["Landing page design"]);
    assert.ok(DeskHarness.allTexts(document.getElementById("team-notes")).includes("No answer that stands takes Landing page design, so no team covers every package. Ask other members, or change that package."));
    assert.ok(!DeskHarness.allTexts(document.getElementById("team-notes")).some((text) => text.startsWith("Nobody took")));
    // Pia's agent gave no answer, so she is not counted as answering.
    const round = App.page.getState().round;
    assert.deepEqual([round.asked, round.answered, round.finished, round.noAnswer], [3, 2, 3, [answers.get("pia").name]]);
    assert.equal(document.getElementById("answers-status").textContent, `2 of 3 answered. No answer from ${answers.get("pia").name}. Each agent that answered did so from its own site.`);
    assert.deepEqual(App.page.chooseTeamOption("team-1"), {ok: false, reason: "No team covers every package, so there is nothing to choose.", field: "option"});
  }

  /**
   * A member whose site accepts the connection but never answers does not hold the round:
   * at the time limit the round ends without them. When the late call goes on, it is
   * declined with no card, and nothing more is fetched from that site.
   */
  static async testSilentMemberDoesNotHoldTheRound() {
    await TeamTest.engineReady();
    App.page.setWorkPackages([{kind: "logo", size: "small", label: "App logo"}]);
    App.page.findCandidates();
    TeamTest.tick(["slow"]);
    AssistantMount.calls.timeLimitMs = 50;
    DeskEngine.cards = [];
    try {
      document.getElementById("ask-button").dispatch("click");
      await App.page.finished;
    } finally {
      AssistantMount.calls.timeLimitMs = MemberCalls.TIME_LIMIT_MS;
    }
    const answer = App.page.getState().round.answers[0];
    assert.equal(answer.status, "no_answer");
    assert.equal(answer.problem, "No answer from slow.example within 0 seconds.");
    assert.equal(AssistantMount.calls.problem(), null, "The round still counts as running.");
    assert.deepEqual(App.page.getState().round.teams.nobodyTook, ["App logo"]);
    // The late call goes on, and is declined without a card.
    const before = FakeWeb.fetched.length;
    FakeWeb.release("slow.example");
    // Wait for the late call itself to end, not for a while.
    await AssistantMount.calls.idle();
    assert.equal(AssistantMount.calls.running.size, 0);
    assert.deepEqual(DeskEngine.cards, []);
    assert.deepEqual(FakeWeb.fetched.slice(before), []);
    assert.ok(!FakeWeb.fetched.includes("https://slow.example/slow_agent.network.json"));
    // Its first request is all there was, and nothing of the late call stays.
    assert.deepEqual(FakeWeb.fetched.filter((url) => url.startsWith("https://slow.example/")), ["https://slow.example/agent-manifest.json"]);
    assert.deepEqual(TeamTest.engine.top.network.links, {});
    assert.deepEqual([...TeamTest.engine.runtimeAllowedPeers], []);
  }

  /**
   * The board refuses to ask with nothing ticked, before the assistant is ready, or
   * without the visitor's key, and contacts nobody then.
   */
  static async testAskRefusals() {
    await TeamTest.engineReady();
    TeamTest.fillBoard();
    TeamTest.untickAll();
    const fetched = FakeWeb.fetched.length;
    assert.deepEqual(App.page.askSelected(), {ok: false, reason: "Tick at least one member to ask.", field: "members"});
    TeamTest.tick(["mina"]);
    const calls = App.page.calls;
    App.page.calls = null;
    assert.deepEqual(App.page.askSelected(), {ok: false, reason: "The assistant has not loaded, so members' agents cannot be asked from this page.", field: "members"});
    App.page.calls = calls;
    const key = TeamTest.engine.byokKey;
    TeamTest.engine.byokKey = "";
    document.getElementById("ask-button").dispatch("click");
    assert.equal(document.getElementById("ask-message").textContent, "Add your AI provider key in AI model settings first: each member's agent runs in this browser, on your key.");
    TeamTest.engine.byokKey = key;
    assert.equal(FakeWeb.fetched.length, fetched);
  }
}

/**
 * The chart's axes: when every team has the same price, or the same finish date, that axis
 * shows the one value once, not the same value at both ends.
 */
function testChartAxisWithOneValue() {
  const teams = {
    labels: {cheapest: "team-1", fastest: "team-2"},
    combinations: [
      {id: "team-1", work: [{name: "Mina Park"}, {name: "JP"}], cents: 438800, currency: "USD", finish: "2026-12-16", unbeaten: true, labels: ["cheapest"]},
      {id: "team-2", work: [{name: "Tomás Rivera"}], cents: 438800, currency: "USD", finish: "2026-12-10", unbeaten: true, labels: ["fastest"]},
    ],
  };
  const chart = TeamOptions.chart(teams.combinations);
  const [, wrap, legend] = App.chartParts(chart, teams);
  assert.equal(wrap.children[2].className, "axis-x is-single");
  assert.deepEqual(wrap.children[2].children.map((span) => span.textContent), ["$4,388"]);
  assert.equal(wrap.children[0].className, "axis-y");
  assert.equal(wrap.children[0].children.length, 2);
  assert.deepEqual(legend.children.map((item) => item.children[1].textContent), ["Cheapest", "Fastest"]);
}

/**
 * The page says once, at its foot, that the members are sample profiles, and the notice
 * is true of the directory: every member in it is a sample profile, and there are four.
 * No card carries a "Sample" mark, and the "What left this browser" note names what it
 * does not list instead of claiming every request word for word.
 */
function testSampleNoticeOnce() {
  assert.equal(DIRECTORY.length, 4);
  // T29 (12/15): Mina, Tomás and Aiko are invented; JP is Eddy Lee, the maker, and is real.
  assert.deepEqual(DIRECTORY.filter((member) => member.sample !== true).map((member) => member.handle), ["jp"], "Exactly one real member, the maker, is in the directory: the foot's notice names him.");
  assert.deepEqual(DIRECTORY.filter((member) => member.sample === true).map((member) => member.handle).sort(), ["aiko", "mina", "tomas"]);
  // The foot says it plainly in one line, shown on every step; the rest of the notice is
  // one press away, under "About this demo" (J8: the fixed notices become one line). Which
  // model runs is said under the conversation and in the record of what left the browser.
  const footer = PAGE_HTML.slice(PAGE_HTML.indexOf('<footer class="site-footer">'));
  assert.ok(footer.includes('<p id="sample-notice" class="sample-notice">Mina, Tomás and Aiko are sample profiles I made up: their names, rates and rules are invented, and no one has hired them. The fourth shop is mine: I am Eddy Lee (Jungpyo Lee), I made Guild Street, and my rate and rules are real. Code computes every figure.</p>'));
  assert.ok(footer.indexOf('id="sample-notice"') < footer.indexOf("<details"), "The sample notice is folded away.");
  assert.ok(footer.includes("Guild Street has no users yet. During the challenge I run the arbiter, Tally House;"));
  assert.ok(footer.includes("it only counts settlements, so no one can find a limit by trying again and again"));
  assert.ok(footer.includes("Code computes every price, hour and date from the members' pages; no AI model produces a figure."));
  // Once per view: the street's foot (D2, design/v2/first) and the board's foot. The two views
  // never show together (street/street.css), so a visitor reads it once on each screen.
  assert.equal(PAGE_HTML.match(/sample profile/gi).length, 2);
  const street = PAGE_HTML.slice(PAGE_HTML.indexOf('<section id="street"'), PAGE_HTML.indexOf('<header class="site-header">'));
  assert.equal(street.match(/sample profile/gi).length, 1);
  assert.ok(street.includes('<footer class="foot">\n        <p>Mina, Tomás and Aiko are sample profiles I made up to show how Guild Street works: their names, work and prices are invented, and no one has hired them. The fourth shop, Eddy\'s, is mine: I made Guild Street, and my rate and rules are real.</p>'));
  // One person speaks in both feet, Eddy Lee, in the first person.
  assert.doesNotMatch(PAGE_HTML, /\b(?:he|his) (?:made|rate|runs)\b/);
  assert.equal(footer.match(/sample profile/gi).length, 1);
  assert.doesNotMatch(PAGE_HTML, /marked Sample|word for word/);
  assert.match(PAGE_HTML, /Not listed: while each asked member's agent decides, it runs in this browser and reads its own site through that site's bridge \(its profile and quotes\);/);
}

test("the sentence for several packages follows the protocol", TeamTest.testSentences);
test("a chart axis with one value shows it once", testChartAxisWithOneValue);
test("the page names the sample profiles once, at its foot", testSampleNoticeOnce);

/**
 * T29 (12/15): JP is Eddy Lee, the real person who made Guild Street. His data file says so
 * (sample false; his portfolio is his own public work and his blog, added 12/25), every place
 * built from it agrees, and his page carries no sample notice. The figures the demo pins stay
 * as they were: his rate, hours and rules are the ones the samples' tests already used.
 */
function testJpIsTheMaker() {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const data = JSON.parse(read("../../../members/data/jp.json"));
  assert.equal(data.name, "Eddy Lee");
  assert.equal(data.sample, false);
  assert.deepEqual(data.portfolio, [
    {title: "Guild Street", url: "https://github.com/leejpsd/guild-street"},
    {title: "Redis cache handler for Next.js", url: "https://github.com/leejpsd/nextjs-cache-handler"},
    {title: "React design system", url: "https://leejpsd.github.io/my-design-system/"},
    {title: "Blog", url: "https://www.eddy-dev.xyz/"},
  ]);
  assert.deepEqual([data.rate.amount, data.rate.currency, data.rate.per], [72, "USD", "hour"]);
  assert.deepEqual(data.workingRules, ["I start once the design is final.", "One round of fixes after launch is included."]);
  assert.deepEqual(data.packages.map((item) => [item.id, item.hours.standard, item.startsAfter]), [["frontend", 34, ["design"]]]);
  const published = JSON.parse(read("../../members/jp/member.json"));
  assert.deepEqual(published, data, "The generated member.json is the data file.");
  const member = DIRECTORY.find((entry) => entry.handle === "jp");
  assert.deepEqual([member.name, member.sample], ["Eddy Lee", false]);
  const page = read("../../members/jp/index.html");
  assert.ok(page.includes('<a href="https://www.eddy-dev.xyz/">Blog</a>'), "The blog is a real link on his page.");
  assert.doesNotMatch(page, /sample-note|sample profile|invented/i, "His page does not say he is invented.");
  assert.doesNotMatch(read("../../members/jp/jp_agent.hocon"), /is invented, a sample profile/, "His agent is not told to say he is invented.");
  for (const handle of ["mina", "tomas", "aiko"]) {
    assert.match(read(`../../members/${handle}/index.html`), /class="sample-note"/, `${handle} stays a sample.`);
  }
}

test("JP is the maker, Eddy Lee, a real member with his blog as the one portfolio link (T29)", testJpIsTheMaker);
test("answers are read by their three lines, or are unclear", TeamTest.testAnswersAreRead);
test("figures in an answer are checked against the member's site", TeamTest.testFiguresAreChecked);
test("no agent negotiates: a concession or percentage the site does not quote is caught, a payment share the site states is not", TeamTest.testConcessionsAreChecked);
test("a round rejects an answer that offers a discount, on the card and in the team options", TeamTest.testConcessionIsRejected);
test("team options and the three labels on a hand-worked fixture", TeamTest.testHandWorkedTeams);
test("a package nobody took, ties and a team that cannot be priced", TeamTest.testNobodyTookTiesAndUnpriced);
test("a member's start rule orders their package only when they take it", TeamTest.testMemberRuleOrdersOnlyTheirPackage);
test("waits for a package nobody took, and loops, cannot be dated", TeamTest.testWaitsThatCannotBeDated);
test("a member whose profile cannot be read is left out of the team options", TeamTest.testUnreadableProfileIsLeftOut);
test("the approval lists each member and sentence, and nothing is fetched before it", TeamTest.testApprovalComesFirst);
test("a round asks each approved member once, with its sentence and no second card", TeamTest.testRoundAsksEachApprovedMemberOnce);
test("the round's team options, the chart and choosing one", TeamTest.testRoundTeamOptions);
test("every point on the chart has a name, including teams with no label", () => {
  const team = (id, names, cents, finish, labels, unbeaten) => ({
    id: id, work: names.map((name) => ({name: name})), cents: cents, currency: "USD", finish: finish, labels: labels, unbeaten: unbeaten,
  });
  const combinations = [
    team("team-1", ["Mina Park", "JP", "Aiko Tanaka"], 438800, "2026-12-17", ["cheapest", "fewestConditions"], true),
    team("team-2", ["Mina Park", "Tomás Rivera", "Aiko Tanaka"], 452000, "2026-12-16", [], true),
    team("team-3", ["Tomás Rivera", "Aiko Tanaka"], 470000, "2026-12-31", [], false),
    team("team-4", ["Tomás Rivera", "JP", "Aiko Tanaka"], 480000, "2026-12-14", ["fastest"], true),
  ];
  const teams = {combinations: combinations, labels: {cheapest: "team-1", fastest: "team-4", fewestConditions: "team-1"}};
  const [, wrap] = App.chartParts(TeamOptions.chart(combinations), teams);
  const plot = wrap.children[1];
  const label = plot.getAttribute("aria-label");
  assert.ok(label.includes("Also Mina Park + Tomás Rivera + Aiko Tanaka, $4,520, done Wed, Dec 16, 2026, unbeaten."), label);
  assert.ok(label.includes("Also Tomás Rivera + Aiko Tanaka, $4,700, done Thu, Dec 31, 2026."), label);
  assert.deepEqual(plot.children.map((dot) => Boolean(dot.getAttribute("title"))), [true, true, true, true]);
  assert.equal(plot.children[2].getAttribute("title"), "Tomás Rivera + Aiko Tanaka, $4,700, done Thu, Dec 31, 2026");
});
test("a second round asks only its own members; unclear, down and late members", TeamTest.testSecondRoundAndEveryKindOfAnswer);
test("a member who never answers does not hold the round", TeamTest.testSilentMemberDoesNotHoldTheRound);
test("the board refuses to ask before it can", TeamTest.testAskRefusals);
test("an answer card shows only the verdict while their site is read, and an unread site's answer says nothing is checked (QA T41-T43, defect 4)", () => {
  const base = {handle: "aiko", name: "Aiko Tanaka", sample: true, siteAddress: "localhost:8084", askedAbout: ["copy", "translation"], requestText: "Can you take these?"};
  const reading = DeskHarness.allTexts(App.answerCard({...base, status: "reading", verdict: "Checking their own site"})).filter(Boolean);
  assert.ok(reading.includes("Checking their own site"));
  for (const text of reading) {
    assert.ok(!/^(Takes|Declines|Condition|Their agent wrote|Their site|Rule it quoted|Not checked|Left out)/.test(text), text);
  }
  const unchecked = DeskHarness.allTexts(App.answerCard({
    ...base, status: "unchecked", verdict: "Not checked: their site could not be read",
    takes: [{kind: "copy", label: "Japanese landing page copy", quote: null}],
    declines: [{kind: "translation", label: "Privacy notice in Japanese"}],
    condition: "The copy is $540.", rulesQuoted: [], agentNote: "", checked: false,
    problem: "Could not read their site's profile: The bridge did not answer.",
  })).filter(Boolean);
  for (const text of ["Takes", "Japanese landing page copy", "Declines", "Privacy notice in Japanese", "Condition: The copy is $540.", App.NOT_CHECKED, "Left out of the team options."]) {
    assert.ok(unchecked.includes(text), text);
  }
  assert.ok(!unchecked.some((text) => /at the earliest/.test(text)));
});
