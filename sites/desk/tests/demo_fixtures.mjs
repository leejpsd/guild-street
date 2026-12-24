// The demo board's members for tests/demo.test.mjs: Mina, JP and Aiko, the sample members
// of the video's first scene (docs/10-impact-plan.md, section 3; planning/
// protocol-v2-proposal.md, section 5.1). Every one of them is invented and marked Sample.
//
// Their working rules, packages and hours are their public data in members/data/*.json.
// Aiko's site refuses the privacy notice by her rule read against its label
// (LABEL_REFUSALS); her translation quote below is the one her site gives with no label.
// Their quotes are what members/template/member-rules.js gave for that data on Mon,
// Jan 4, 2027 (2027-01-04T03:00:00Z, noon in Seoul and Tokyo), with the unit tests'
// fixed deadline, Thu, Jan 14, 2027 (D+10; the filmed sentence says "four weeks", D+28).
// They are written out here, not computed, so this test does not depend on another folder.
// JP's front end starts after design (startsAfter, protocol section 5), as the protocol's
// lane 1 adds to his public data. The contract test that
// runs the arbiter on the same data comes after both lanes land.
//
// The scripted answers follow docs/08-member-reply-protocol.md: Mina takes design with her
// upfront condition; JP takes front end and quotes his start rule; Aiko takes the copy and
// declines the privacy notice, quoting her rule about legal text.
import { Figures } from "../js/figures.js";
import { App } from "./site_harness.mjs";
import { DeskEngine, FakeWeb, MemberFixtures } from "./member_fixtures.mjs";

/**
 * The demo's members, board and quotes.
 */
export class DemoFixtures {
  /**
   * The demo's clock: Monday, Jan 4, 2027, local noon.
   */
  static NOW = "2027-01-04T12:00:00";

  /**
   * Today and the deadline the client gives. Kept at Jan 14 (D+10) for the scene-A unit
   * tests, which need a deadline the team misses by a day. The sentence below says "four
   * weeks", the video's wording (D+28); the two are deliberately not the same date.
   */
  static TODAY = "2027-01-04";
  static DEADLINE = "2027-01-14";

  /**
   * The client's request, stating what already exists (proposal, section 1.2).
   */
  static REQUEST = "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.";

  /**
   * The four packages the scoper records for that request: the privacy notice is its own
   * package (translation), and the page words are copy. The build follows the design: the
   * scoper's order rule says so, and JP's own start rule says the same (scene A), so the
   * board's order and his agree.
   */
  static PACKAGES = [
    {kind: "design", size: "standard", label: "Landing page design"},
    {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
    {kind: "copy", size: "standard", label: "Japanese landing page copy"},
    {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
  ];

  /**
   * The members, in the shape tests/member_fixtures.mjs serves: their directory entry,
   * their working rules, their profile's packages and their agent's scripted answer.
   */
  static MEMBERS = [
    {
      handle: "mina", name: "Mina Park", kinds: ["design", "logo"], siteUrl: "http://localhost:8081/",
      rules: ["I start after 50% is paid upfront.", "I don't write copy.", "Two rounds of revisions are included."],
      packages: [
        DemoFixtures.profilePackage("design", "Brand and web design", [10, 20, 36], []),
        DemoFixtures.profilePackage("logo", "Logo design", [6, 10, 16], []),
      ],
      answer: "TAKES: design\nDECLINES: none\nCONDITIONS: 50% is paid upfront before I start.\nMy owner's rule: \"I start after 50% is paid upfront.\"",
    },
    {
      handle: "jp", name: "Eddy Lee", kinds: ["frontend"], siteUrl: "http://[::1]:8085/",
      rules: ["I start once the design is final.", "One round of fixes after launch is included."],
      packages: [DemoFixtures.profilePackage("frontend", "Front-end development", [14, 34, 60], ["design"])],
      answer: "TAKES: frontend\nDECLINES: none\nCONDITIONS: none\nMy owner's rule: \"I start once the design is final.\"",
    },
    {
      handle: "aiko", name: "Aiko Tanaka", kinds: ["translation", "copy"], siteUrl: "http://localhost:8084/",
      rules: ["I translate from English into Japanese only.", "I don't translate legal or medical text.", "I deliver on weekdays."],
      packages: [
        DemoFixtures.profilePackage("translation", "English to Japanese translation", [8, 16, 32], []),
        DemoFixtures.profilePackage("copy", "Japanese copywriting", [6, 12, 24], []),
      ],
      answer: "TAKES: copy\nDECLINES: translation\nCONDITIONS: none\nI take the page copy. I decline the privacy notice because of my owner's rule: \"I don't translate legal or medical text.\"",
    },
  ];

  /**
   * Each member's quote_work result by kind and by the notBefore asked ("" for none).
   */
  static QUOTES = {
    mina: {
      design: {"": DemoFixtures.quote("design", "Brand and web design", "standard", 20, 70, null, "2027-01-04", "2027-01-08", 5)},
    },
    jp: {
      frontend: {
        "": DemoFixtures.quote("frontend", "Front-end development", "standard", 34, 72, null, "2027-01-04", "2027-01-08", 5),
        "2027-01-09": DemoFixtures.quote("frontend", "Front-end development", "standard", 34, 72, "2027-01-09", "2027-01-11", "2027-01-15", 5),
      },
    },
    aiko: {
      copy: {"": DemoFixtures.quote("copy", "Japanese copywriting", "standard", 12, 45, null, "2027-01-04", "2027-01-06", 3)},
      translation: {"": DemoFixtures.quote("translation", "English to Japanese translation", "small", 8, 45, null, "2027-01-04", "2027-01-05", 2)},
    },
  };

  /**
   * Aiko's site refuses her translation package when the label is given: her working rule
   * "I don't translate legal or medical text." is read against the label by her site's
   * code (labelRules in members/data/aiko.json). This is the refusal
   * members/template/member-rules.js gives for "Privacy notice in Japanese".
   */
  static LABEL_REFUSALS = {
    aiko: {
      translation: {
        ok: false,
        reason: "Aiko's working rule \"I don't translate legal or medical text.\" rules out this work: its label names \"privacy\".",
        field: "label",
        rule: "I don't translate legal or medical text.",
      },
    },
  };

  /**
   * One package as a member's get_profile gives it.
   *
   * :param id: The kind.
   * :param label: The member's own name for it.
   * :param hours: Their hours for small, standard and large.
   * :param startsAfter: The kinds it starts after.
   * :return: The package.
   */
  static profilePackage(id, label, hours, startsAfter) {
    const [small, standard, large] = hours;
    return {
      id: id,
      label: label,
      hours: {small: small, standard: standard, large: large},
      display: `Small: ${small} hours · Standard: ${standard} hours · Large: ${large} hours`,
      startsAfter: startsAfter,
    };
  }

  /**
   * One quote_work result, in the shape members/template/member-rules.js returns, for the
   * demo's deadline.
   *
   * :param kind: The kind.
   * :param name: The member's name for the package.
   * :param size: The size.
   * :param hours: The member's hours.
   * :param rate: Their hourly rate in dollars.
   * :param notBefore: The notBefore asked, or null.
   * :param start: The start date.
   * :param finish: The earliest finish.
   * :param days: The working days needed.
   * :return: The quote.
   */
  static quote(kind, name, size, hours, rate, notBefore, start, finish, days) {
    const day = (iso) => ({date: iso, display: Figures.dayText(iso)});
    const feasible = finish <= DemoFixtures.DEADLINE;
    const price = hours * rate;
    const quote = {
      ok: true,
      packageId: kind,
      package: name,
      size: size,
      hours: hours,
      deadline: day(DemoFixtures.DEADLINE),
      notBefore: notBefore === null ? null : day(notBefore),
      feasible: feasible,
      start: day(start),
      daysNeeded: days,
      earliestFinish: day(finish),
      nextStart: day(Figures.addDays(finish, 1)),
      rush: false,
      rushSurchargePct: 0,
      currency: "USD",
      basePrice: price,
      rushSurcharge: 0,
      price: price,
      priceDisplay: `$${price.toLocaleString("en-US")}`,
      priceBasis: `${hours} hours at $${rate}/hour`,
      priceIsFor: feasible ? `finishing by the deadline, ${Figures.dayText(DemoFixtures.DEADLINE)}` : `finishing on the earliest finish date, ${Figures.dayText(finish)}`,
      today: day(DemoFixtures.TODAY),
    };
    if (!feasible) {
      quote.whyNot = `The earliest finish is ${Figures.dayText(finish)}, after the deadline, ${Figures.dayText(DemoFixtures.DEADLINE)}.`;
    }
    return quote;
  }

  /**
   * Serve the demo members in place of the round tests' members, in a fake web, and pin
   * the page's clock to the demo's Monday. Call once, before the engine starts.
   */
  static install() {
    MemberFixtures.MEMBERS = DemoFixtures.MEMBERS;
    MemberFixtures.QUOTES = DemoFixtures.QUOTES;
    MemberFixtures.LABEL_REFUSALS = DemoFixtures.LABEL_REFUSALS;
    MemberFixtures.TODAY = DemoFixtures.TODAY;
    MemberFixtures.DEADLINE = DemoFixtures.DEADLINE;
    FakeWeb.install();
    DeskEngine.useScriptedMembers();
    App.fixedNow = DemoFixtures.NOW;
    App.page.render();
  }
}
