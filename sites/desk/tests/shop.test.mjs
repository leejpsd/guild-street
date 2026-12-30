// Checks "Open a shop" (T28, part A; design/t28/README.md, sections 2, 3, 5 and 6):
// - the shared checks: js/member-data.js is the generator's own validate() and values(), so
//   tools/gen-member.mjs and the desk agree on every member and every message, and its two
//   arbiter rules agree with the arbiter's; the desk's copies of the template are current;
//   since part B the checks' one source is shared/member-data.mjs and the desk's copy is
//   generated from it;
// - the form to member data (js/shop-data.js): the six fields and the defaults map onto valid
//   member data, sample is always false, the handle comes from the name, and each problem the
//   generator finds is put on its field in the visitor's words (README 2.6);
// - quotes: only the template's own MemberRules.quote() prices the shop;
// - the preview (js/shop-preview.js): the member template, filled by the same values(), with
//   marked placeholders and never a made-up value;
// - the store (js/my-shop.js): open, save, reload, remove, blocked or full storage, another
//   tab, and the hooks parts B and C use;
// - the markup, the copy and the view switch; the cast's hook for the lot.
// The view's behaviour in a browser (typing, the error box, focus, the three widths) is
// checked by qa/dev-t28a/shoot.mjs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import test from "node:test";
import { App, PAGE_HTML } from "./site_harness.mjs";
import { MemberData } from "../js/member-data.js";
import { MemberRules } from "../js/member-rules.js";
import { MEMBER_PAGE, MEMBER_STYLES } from "../js/member-template.js";
import { MyShop } from "../js/my-shop.js";
import { PriceWords } from "../js/price-words.js";
import { ShopData } from "../js/shop-data.js";
import { ShopPreview } from "../js/shop-preview.js";
import { MemberGenerator } from "../../../tools/gen-member.mjs";
import { MemberRules as TemplateRules } from "../../../members/template/member-rules.js";
import { isMoneyAmount } from "../../../services/arbiter/src/private-terms.js";
import { isStartsAfter } from "../../../services/arbiter/src/public-data.js";

const ROOT = new URL("../../../", import.meta.url);
const TODAY = "2026-12-15";
MemberRules.fixedToday = TODAY;
TemplateRules.fixedToday = TODAY;

/**
 * The design's example visitor, as typed into the six fields (design/t28/tools/make-shop.mjs).
 */
const NOOR = {
  name: "Noor Haddad",
  headline: "Websites for small shops and cafes, designed to be read on a phone",
  // pre-deploy QA 12/17: the visitor writes where they work; code no longer guesses it
  location: "Lisbon",
  works: [{kind: "design", small: "8", standard: "18", large: "40"}],
  rate: "55",
  weeklyHours: "25",
  rules: ["I need a written brief before I start."],
  roles: "Web designer",
  skills: "Web design, Mobile layouts",
};

/**
 * The form as the view would read it: Lisbon's browser, then the visitor's typing.
 */
function form(typed = NOOR) {
  return {...ShopData.defaults({timeZone: "Europe/Lisbon", languages: ["en-GB", "pt-PT", "en"]}), ...typed};
}

/**
 * The problems' messages for a form.
 */
function messages(values) {
  return ShopData.check(form(values), "noorhaddad").problems.map((problem) => problem.text);
}

/**
 * A Storage stand-in. refuse: "read" makes every call throw (storage off), "write" makes
 * setItem throw for the shop's key only (storage full).
 */
class StubStorage {
  constructor(refuse = "") {
    this.items = new Map();
    this.refuse = refuse;
  }

  getItem(key) {
    if (this.refuse === "read") {
      throw new Error("SecurityError");
    }
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    if (this.refuse === "read" || (this.refuse === "write" && key === MyShop.KEY)) {
      throw new Error("QuotaExceededError");
    }
    this.items.set(key, String(value));
  }

  removeItem(key) {
    if (this.refuse === "read") {
      throw new Error("SecurityError");
    }
    this.items.delete(key);
  }
}

/**
 * Each member's data file, by handle.
 */
async function members() {
  const out = {};
  for (const name of (await readdir(new URL("members/data/", ROOT))).sort()) {
    if (name.endsWith(".json")) {
      out[name.slice(0, -5)] = JSON.parse(await readFile(new URL(`members/data/${name}`, ROOT), "utf8"));
    }
  }
  return out;
}

test("the generator and the desk share one set of checks and page values", async () => {
  const shared = new MemberData(TemplateRules);
  for (const [handle, data] of Object.entries(await members())) {
    assert.deepEqual(MemberGenerator.validate(data, handle), [], handle);
    assert.deepEqual(shared.validate(data, handle), []);
    // The generator's values are the shared module's, plus this build's router block.
    assert.deepEqual(MemberGenerator.values(data, false), shared.values(data, false, MemberGenerator.llmRouter), handle);
    assert.deepEqual(MemberGenerator.values(data, false), new MemberData(MemberRules).values(data, false, MemberGenerator.llmRouter), handle);
  }
  // Invalid data: the same sentences, each with its field and kind for a form.
  const bad = {...(await members()).mina, name: "Mina {x}", headline: "", weeklyHours: 90, sample: "yes",
    packages: [{id: "design", label: "Design", hours: {small: 10, standard: 8, large: 36}}]};
  const problems = shared.problems(bad, "mina");
  assert.deepEqual(problems.map((problem) => problem.text), MemberGenerator.validate(bad, "mina"));
  assert.deepEqual(problems.map((problem) => [problem.field, problem.kind]), [
    ["name", "unsafe"], ["headline", "empty"], ["sample", "boolean"], ["weeklyHours", "integer"], ["packages[0].hours.standard", "order"],
  ]);
  assert.deepEqual(shared.validate(null, "x"), ["the file must hold one JSON object."]);
  assert.match(shared.validate({...bad, extra: 1}, "mina")[0], /unknown field "extra"/);
  assert.equal(MemberGenerator.unsafeText("a TODO b"), "must not contain the word TODO: the build treats it as unfinished.");
});

test("the shared money and starts-after rules agree with the arbiter's", () => {
  const shared = new MemberData(TemplateRules);
  for (const value of [55, 55.5, 55.55, 55.555, 0.29, 1.1, 0, -1, 100000, 100000.01, NaN, Infinity, "55", null]) {
    assert.equal(MemberData.isMoneyAmount(value, 100000), isMoneyAmount(value, 100000), String(value));
  }
  for (const [value, own] of [[[], "frontend"], [["design"], "frontend"], [["design"], "design"], [["design", "design"], "copy"], [["nope"], "copy"], ["design", "copy"], [TemplateRules.PACKAGE_IDS, "copy"]]) {
    assert.equal(shared.isStartsAfter(value, own), isStartsAfter(value, own), JSON.stringify(value));
  }
});

test("the desk's copies of the member template are the template's own", async () => {
  const read = async (name) => readFile(new URL(`members/template/${name}`, ROOT), "utf8");
  assert.equal(MEMBER_PAGE, await read("index.html"));
  assert.equal(MEMBER_STYLES, await read("styles.css"));
  const copy = await readFile(new URL("../js/member-rules.js", import.meta.url), "utf8");
  assert.ok(copy.startsWith("// Generated by tools/gen-member.mjs from members/template/member-rules.js."));
  assert.ok(copy.endsWith(await read("member-rules.js")));
  // The shared module has no imports, so both a page and Node can load it.
  const shared = await readFile(new URL("../js/member-data.js", import.meta.url), "utf8");
  assert.doesNotMatch(shared.replace(/\/\/.*$/gm, ""), /^\s*import\b|\bimport\s*\(/m);
});

test("the member data checks live in shared/, and the desk's copy is generated from them (T28, part B)", async () => {
  // One source, beside the generator's other inputs; the tool no longer depends on a site folder.
  const source = await readFile(new URL("shared/member-data.mjs", ROOT), "utf8");
  const copy = await readFile(new URL("../js/member-data.js", import.meta.url), "utf8");
  assert.ok(copy.startsWith("// Generated by tools/gen-member.mjs from shared/member-data.mjs. Do not edit: change\n// shared/member-data.mjs and run \"npm run build\" from the repository root.\n"));
  assert.ok(copy.endsWith(source), "The desk's copy is not the shared module.");
  const tool = await readFile(new URL("tools/gen-member.mjs", ROOT), "utf8");
  assert.ok(tool.includes('import { MemberData } from "../shared/member-data.mjs";'));
  assert.doesNotMatch(tool.replace(/^\s*\/\/.*$/gm, ""), /from\s+["'][^"']*sites\//, "tools/gen-member.mjs imports from a site folder.");
  // The generator writes the copy (npm run build) and --check compares it byte for byte.
  const files = await MemberGenerator.deskFiles();
  const desk = files.find((file) => file.file === MemberGenerator.DESK_DATA);
  assert.ok(desk, "The generator does not write the desk's copy.");
  assert.equal(desk.content, copy);
  assert.equal(MemberGenerator.SHARED_DATA, new URL("shared/member-data.mjs", ROOT).pathname);
  // Both load as the same code: the class the page uses and the one the tool uses agree.
  const { MemberData: Shared } = await import(new URL("shared/member-data.mjs", ROOT));
  assert.deepEqual(Object.keys(Shared.FIELDS), Object.keys(MemberData.FIELDS));
  assert.equal(Shared.SAMPLE_NOTE, MemberData.SAMPLE_NOTE);
});

test("the six fields and the defaults make valid member data, sample false", () => {
  // The data the design proved with the generator (design/t28/tools/make-shop.mjs, its
  // create/lib/sample-shop.json "shop"), written out.
  const proof = {shop: {
    handle: "noorhaddad", name: "Noor Haddad", headline: "Websites for small shops and cafes, designed to be read on a phone",
    location: "Lisbon", timezone: "Europe/Lisbon", languages: ["English", "Portuguese"], roles: ["Web designer"],
    skills: ["Web design", "Mobile layouts"], sample: false, rate: {amount: 55, currency: "USD", per: "hour"},
    rushSurchargePct: 0, rushWithinDays: 0, weeklyHours: 25, workDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    availableFrom: "2026-12-15", minHours: 1, packages: [{id: "design", label: "Design", hours: {small: 8, standard: 18, large: 40}}],
    workingRules: ["I need a written brief before I start."], portfolio: [],
  }};
  const handle = ShopData.handleFrom(NOOR.name, ["mina", "tomas", "aiko", "jp"]);
  assert.equal(handle, "noorhaddad");
  const {data, problems} = ShopData.check(form(), handle);
  assert.deepEqual(problems, []);
  // Key for key, in the order of members/data/*.json.
  assert.deepEqual(data, proof.shop);
  assert.deepEqual(Object.keys(data), Object.keys(proof.shop));
  assert.deepEqual(MemberGenerator.validate(data, handle), []);
  assert.equal(data.sample, false);
  // Whatever the form says, a shop is never a sample.
  assert.equal(ShopData.toData({...form(), sample: true}, handle).sample, false);
  // A line break typed in a rule becomes a space; empty rules and empty list items go.
  const typed = ShopData.toData(form({...NOOR, rules: ["Brief first,\nthen work.", "  "], languages: "English, , Portuguese, English", rate: "$1200.50"}), handle);
  assert.deepEqual(typed.workingRules, ["Brief first, then work."]);
  assert.deepEqual(typed.languages, ["English", "Portuguese"]);
  assert.equal(typed.rate.amount, 1200.5);
  // Several kinds of work: one package each, in order; roles and skills follow the kinds.
  const two = form({...NOOR, works: [{kind: "design", small: "8", standard: "18", large: "40"}, {kind: "logo", small: "4", standard: "8", large: "16"}]});
  const twoData = ShopData.check(two, handle);
  assert.deepEqual(twoData.problems, []);
  assert.deepEqual(twoData.data.packages.map((item) => [item.id, item.label]), [["design", "Design"], ["logo", "Logo"]]);
  assert.equal(ShopData.rolesFor(["design", "logo", "design"]), "Designer, Logo designer");
  assert.equal(ShopData.skillsFor(["frontend", "copy"]), "Front-end development, Copywriting");
  // A rush fee only when its two fields are open.
  const rush = ShopData.check(form({...NOOR, rush: true, rushPct: "20", rushDays: "7"}), handle).data;
  assert.deepEqual([rush.rushSurchargePct, rush.rushWithinDays], [20, 7]);
  assert.deepEqual([ShopData.toData(form({...NOOR, rushPct: "20"}), handle).rushSurchargePct], [0]);
  // And back: the form for an open shop gives the same data again.
  assert.deepEqual(ShopData.toData(ShopData.formFrom(rush), handle), rush);
});

test("a number is published as it was written, or refused: never read as another one (p48)", () => {
  const rate = "Write your rate in digits, with a dot for cents and no commas: 68.50 or 1200.";
  // What is taken, and what the page then says.
  for (const [typed, amount, shown] of [["55", 55, "$55/hour"], ["68.50", 68.5, "$68.50/hour"], ["68.5", 68.5, "$68.50/hour"], [" $68.50 ", 68.5, "$68.50/hour"], ["$ 1200", 1200, "$1,200/hour"]]) {
    const {data, problems} = ShopData.check(form({...NOOR, rate: typed}), "noorhaddad");
    assert.deepEqual([problems, data.rate.amount, ShopData.rateShown(form({...NOOR, rate: typed}))], [[], amount, shown], typed);
  }
  // A comma, a space or a dot before three digits means cents to one reader and thousands to
  // another ("68,50" was published as $6,850), so none is guessed.
  for (const typed of ["68,50", "1,200", "1,200.50", "1.200,50", "1.200", "1 200", "1'200", "55.555", ".5", "55.", "-55", "1e3", "0x10", "fifty", "55 USD", "55/h", "６８"]) {
    const {data, problems} = ShopData.check(form({...NOOR, rate: typed}), "noorhaddad");
    assert.deepEqual(problems, [{id: "shop-rate", msg: "shop-rate-msg", text: rate}], typed);
    assert.equal(data.rate.amount, null, typed);
    assert.equal(ShopData.rateShown(form({...NOOR, rate: typed})), "", typed);
  }
  assert.equal(ShopData.rateShown(form({...NOOR, rate: ""})), "");
  assert.equal(ShopData.rateShown(form({...NOOR, rate: "0"})), "", "what can't be published is not shown as published");
  // The whole numbers: the same.
  const whole = "Write whole hours in digits, such as 8, with no dot or comma.";
  for (const typed of ["8,5", "8.0", "1,000", "1 000", "8h", "eight", "-8"]) {
    for (const [patch, id, text] of [
      [{works: [{kind: "design", small: "1", standard: typed, large: "40"}]}, "work-0-standard", whole],
      [{weeklyHours: typed}, "shop-week", "Write the hours you work a week as a whole number in digits, such as 30."],
      [{minHours: typed}, "f-min", whole],
      [{rush: true, rushPct: typed, rushDays: "7"}, "f-rush-pct", "Write the percent as a whole number in digits, such as 20."],
      [{rush: true, rushPct: "20", rushDays: typed}, "f-rush-days", "Write the days as a whole number in digits, such as 7."],
    ]) {
      const {problems} = ShopData.check(form({...NOOR, ...patch}), "noorhaddad");
      assert.deepEqual(problems.map((problem) => [problem.id, problem.text]), [[id, text]], `${id}: ${typed}`);
      // The same words come from the form alone, for the field the visitor has just left.
      assert.deepEqual(ShopData.unread(form({...NOOR, ...patch})).map((problem) => [problem.id, problem.text]), [[id, text]]);
    }
  }
  assert.deepEqual(ShopData.unread(form()), []);
  assert.deepEqual(ShopData.unread(form({...NOOR, rate: "", weeklyHours: " "})), [], "an empty field is not a mistake yet");
  // No field cuts a number off as it is typed ("1000" in a box of 3 was "100"): each takes more
  // digits than any number it accepts has, and says so when it is too many.
  for (const id of ["shop-rate", "shop-week", "f-rush-pct", "f-rush-days", "f-min"]) {
    assert.match(PAGE_HTML, new RegExp(`<input id="${id}"[^>]* maxlength="20"`), id);
  }
  assert.match(PAGE_HTML, /<p class="field-note" id="shop-rate-shown" hidden><\/p>/);
  assert.match(PAGE_HTML, /<input id="shop-rate"[^>]* aria-describedby="shop-rate-unit shop-rate-shown shop-rate-msg"/);
});

test("a text over its limit is never cut: its field says the limit and the length, the same before and after a submit (2026-12-31)", async () => {
  const long = {name: "n".repeat(81), headline: "h".repeat(1000), location: "l".repeat(81), rules: ["Fine.", "r".repeat(201)], shown: [{title: "t".repeat(101), url: ""}]};
  const over = [
    ["shop-name", "shop-name-msg", "Keep your name to 80 characters. It has 81."],
    ["shop-headline", "shop-headline-msg", "Keep this line to 140 characters. It has 1,000."],
    ["f-location", "f-location-msg", "Keep this to 80 characters. It has 81."],
    ["rule-1", "rule-1-msg", "Keep each rule to 200 characters. It has 201."],
    ["shown-0-title", "shown-0-msg", "Keep each title to 100 characters. It has 101."],
  ];
  const seen = (problems) => problems.map(({id, msg, text}) => [id, msg, text]);
  assert.deepEqual(seen(ShopData.tooLong(form({...NOOR, ...long}))), over);
  assert.deepEqual(seen(ShopData.check(form({...NOOR, ...long}), "noorhaddad").problems), over);
  // At the limit, spaces around it and a rule's line breaks not counted, nothing is said.
  const fits = {name: ` ${"n".repeat(80)} `, headline: "h".repeat(140), location: "l".repeat(80), rules: [`${"r".repeat(100)}\n\n${"r".repeat(99)}`], shown: [{title: "t".repeat(100), url: ""}]};
  assert.deepEqual(ShopData.tooLong(form({...NOOR, ...fits})), []);
  assert.deepEqual(ShopData.check(form({...NOOR, ...fits}), "noorhaddad").problems, []);
  // The fields take more than their limit, or the browser would cut a pasted text without a word.
  const view = await readFile(new URL("../js/shop-view.js", import.meta.url), "utf8");
  for (const id of ["shop-name", "shop-headline", "f-location"]) {
    assert.match(PAGE_HTML, new RegExp(`<input id="${id}"[^>]* maxlength="1000"`), id);
  }
  assert.doesNotMatch(view, /maxlength: "(?:100|200)"/);
});

test("a text over its limit says so once its field is left, and keeps counting while it is shortened (2026-12-31)", async () => {
  const { ShopView } = await import("../js/shop-view.js");
  document.provide("#f-days button", []);
  const view = new ShopView(document, new MyShop({local: new StubStorage()}), {timeZone: "UTC", languages: []});
  view.preview = () => {};
  const [line, message] = ["shop-headline", "shop-headline-msg"].map((id) => document.getElementById(id));
  line.id = "shop-headline";
  const marked = [];
  document.getElementById("shop-form").provide("[aria-invalid]", marked);
  document.getElementById("shop-form").provide(".field-message", [message]);
  const values = form({...NOOR, headline: "h".repeat(173)});
  view.readForm = () => values;
  view.timezone = "UTC";
  document.activeElement = line;
  view.render();
  assert.equal(message.textContent, "", "nothing is said while it is first typed or pasted");
  document.activeElement = null;
  view.render();
  assert.equal(message.textContent, "Keep this line to 140 characters. It has 173.");
  // Back in the field to shorten it: the message stays, and counts.
  marked.push(line);
  document.activeElement = line;
  view.render();
  assert.equal(message.textContent, "Keep this line to 140 characters. It has 173.");
  values.headline = "h".repeat(141);
  view.render();
  assert.deepEqual([message.textContent, line.getAttribute("aria-invalid")], ["Keep this line to 140 characters. It has 141.", "true"]);
  values.headline = "h".repeat(140);
  view.render();
  assert.deepEqual([message.textContent, line.getAttribute("aria-invalid")], ["", null]);
  document.activeElement = null;
});

test("the view shows the rate as it will be published, and a number it can't read once its field is left (p48)", async () => {
  const { ShopView } = await import("../js/shop-view.js");
  document.provide("#f-days button", []);
  const view = new ShopView(document, new MyShop({local: new StubStorage()}), {timeZone: "UTC", languages: []});
  view.preview = () => {};
  document.getElementById("shop-form").provide("[aria-invalid]", []);
  document.getElementById("shop-form").provide(".field-message", ["shop-rate-msg", "shop-week-msg"].map((id) => document.getElementById(id)));
  const values = form({...NOOR, rate: "68,50"});
  view.readForm = () => values;
  view.timezone = "UTC";
  const [rate, shown, message] = ["shop-rate", "shop-rate-shown", "shop-rate-msg"].map((id) => document.getElementById(id));
  // While it is being typed, nothing is said, and no amount is shown as published.
  rate.id = "shop-rate";
  document.activeElement = rate;
  view.render();
  assert.deepEqual([shown.hidden, message.textContent], [true, ""]);
  // Left: the message is beside the field, before "Open my shop" is ever selected.
  document.activeElement = null;
  view.render();
  assert.deepEqual([shown.hidden, message.textContent, rate.getAttribute("aria-invalid")], [true, ShopData.UNREAD.rate, "true"]);
  assert.equal(document.getElementById("form-problems").hidden, true, "the box at the top is for a submit");
  values.rate = "68.50";
  view.render();
  assert.deepEqual([shown.hidden, shown.textContent, message.textContent], [false, "On your page: $68.50/hour", ""]);
});

test("what code fills in comes from the browser, and says so", () => {
  const empty = ShopData.defaults({timeZone: "Europe/Lisbon", languages: ["en-GB", "pt-PT", "en"]});
  assert.deepEqual({from: empty.availableFrom, days: empty.workDays, zone: empty.timezone, where: empty.location, languages: empty.languages, min: empty.minHours, rush: empty.rush},
    {from: TODAY, days: ["Mon", "Tue", "Wed", "Thu", "Fri"], zone: "Europe/Lisbon", where: "", languages: "English, Portuguese", min: "1", rush: false});
  // Nothing about the person is made up: no name, rate, hours or kind, and (pre-deploy QA 12/17)
  // no location: a time zone's city is a guess (Asia/Seoul is all of Korea), so it is not filled in.
  assert.deepEqual([empty.name, empty.headline, empty.rate, empty.weeklyHours, empty.works, empty.rules, empty.roles, empty.skills],
    ["", "", "", "", [{kind: "", small: "", standard: "", large: ""}], [""], "", ""]);
  assert.equal(ShopData.cityFrom, undefined, "the time zone's city is still guessed");
  for (const timeZone of ["Asia/Seoul", "America/New_York", "UTC"]) assert.equal(ShopData.defaults({timeZone, languages: ["en"]}).location, "");
  assert.deepEqual(ShopData.languagesFrom(["ko-KR", "ko", "en-US", "ja", "fr"]), ["Korean", "English", "Japanese"]);
  assert.deepEqual(ShopData.languagesFrom(["zz-ZZ"]), []);
  // A time zone this browser does not know is not used.
  assert.equal(ShopData.defaults({timeZone: "Mars/Olympus", languages: []}).timezone, "UTC");
  assert.equal(ShopData.summary(ShopData.toData(form(), "noorhaddad"), TODAY), "Available today; Mon to Fri; time zone Europe/Lisbon; English and Portuguese; role Web designer; skills Web design and Mobile layouts; no rush fee; smallest job 1 hour");
  const later = ShopData.toData(form({...NOOR, availableFrom: "2027-01-04", workDays: ["Mon", "Wed", "Fri"], rush: true, rushPct: "20", rushDays: "1", minHours: "6"}), "noorhaddad");
  assert.equal(ShopData.summary(later, TODAY), "Available from Mon, Jan 4, 2027; Mon, Wed and Fri; time zone Europe/Lisbon; English and Portuguese; role Web designer; skills Web design and Mobile layouts; rush fee 20% within 1 day; smallest job 6 hours");
  assert.match(ShopData.summary(ShopData.toData(form({...NOOR, works: [], roles: "", skills: ""}), "noorhaddad"), TODAY), /; no role yet; no skill yet; /);
  assert.doesNotMatch(ShopData.summary(later, TODAY), /[–—]/);
  assert.equal(ShopData.sinceText("2026-12-15T09:00:00Z", "Europe/Lisbon", TODAY), "Tue, Dec 15");
  assert.equal(ShopData.sinceText("2025-12-30T09:00:00Z", "Europe/Lisbon", TODAY), "Tue, Dec 30, 2025");
});

test("every fact code fills in is named in the folded line, and once more above the download, with a way back (p48)", async () => {
  // Each field under "Filled in for you" is a fact, and each fact is in the line.
  const data = ShopData.toData(form(), "noorhaddad");
  const part = PAGE_HTML.slice(PAGE_HTML.indexOf('id="filled-in"'), PAGE_HTML.indexOf('class="shop-go"'));
  const facts = ShopData.facts(data);
  assert.deepEqual(facts.map((fact) => fact.label), [...part.matchAll(/<dt[^>]*>(?:<label[^>]*>)?([^<]+)/g)].map((match) => match[1]));
  for (const fact of facts) {
    assert.ok(part.includes(`id="${fact.id}"`), fact.id);
  }
  // Above "Move to my own address", so it is read before one press downloads the page.
  const box = PAGE_HTML.slice(PAGE_HTML.indexOf('id="shop-move"'), PAGE_HTML.indexOf('id="shop-remove"'));
  const order = ['id="move-facts-note"', 'id="move-facts"', 'id="move-change"', 'id="move-button"'].map((mark) => box.indexOf(mark));
  assert.ok(order.every((at, index) => at > (index ? order[index - 1] : -1)), String(order));
  assert.match(box, /<button type="button" id="move-button" aria-describedby="move-facts-note move-note">/);
  // The view fills it from the shop as it is saved: that is what downloads.
  const { ShopView } = await import("../js/shop-view.js");
  for (const id of ["shop-job", "shop-submit"]) {
    document.getElementById(id).classList = {toggle: () => {}};
  }
  document.provide("#f-days button", []);
  const shop = new MyShop({local: new StubStorage()});
  const view = new ShopView(document, shop, {timeZone: "UTC", languages: []});
  shop.open(data);
  view.renderState();
  const list = document.getElementById("move-facts");
  const said = list.children.map((child) => child.textContent);
  assert.deepEqual(said, facts.flatMap((fact) => [fact.label, fact.value]));
  assert.deepEqual(said.slice(0, 6), ["Available from", "Tue, Dec 15, 2026", "Work days", "Mon to Fri", "Time zone", "Europe/Lisbon"]);
  // The way back opens the folded part at its first field.
  const field = document.getElementById("f-from");
  field.scrollIntoView = () => {};
  view.el["filled-in"].contains = (node) => node === field;
  view.el["filled-in"].open = false;
  view.changeFacts();
  assert.equal(view.el["filled-in"].open, true);
  assert.equal(field.focused, true);
});

test("work the person has done: a title and an https link, as written or refused, and shown on the page (p48)", async () => {
  const shown = [
    {title: " My entry ", url: "https://example.com/entry"},
    {title: "A poster", url: ""},
    {title: "", url: " "},
  ];
  const {data, problems} = ShopData.check(form({...NOOR, shown: shown}), "noorhaddad");
  assert.deepEqual(problems, []);
  assert.deepEqual(data.portfolio, [{title: "My entry", url: "https://example.com/entry"}, {title: "A poster"}]);
  assert.deepEqual(MemberGenerator.validate(data, "noorhaddad"), []);
  // Back into the form, the same; a shop opened before this field has none.
  assert.deepEqual(ShopData.formFrom(data).shown, [{title: "My entry", url: "https://example.com/entry"}, {title: "A poster", url: ""}]);
  assert.deepEqual(ShopData.formFrom({...data, portfolio: []}).shown, []);
  assert.deepEqual(ShopData.defaults({timeZone: "UTC", languages: []}).shown, []);
  // Only a whole https address: nothing is added to what was typed, and no other scheme runs.
  assert.equal(ShopData.link("https://example.com/a b"), "https://example.com/a%20b");
  for (const typed of ["example.com", "http://example.com/", "https:example.com", "https://", "javascript:alert(1)", "https://user:pass@example.com/", "https://localhost/x y z\"><script>", "//example.com"]) {
    const link = ShopData.link(typed);
    assert.ok(link === null || (link.startsWith("https://localhost/") && !/[<>"]/.test(link)), typed);
  }
  const bad = (rows) => ShopData.check(form({...NOOR, shown: rows}), "noorhaddad");
  const place = (row, part) => [`shown-${row}-${part}`, `shown-${row}-msg`];
  for (const [rows, id, text] of [
    [[{title: "A", url: "example.com"}], place(0, "url"), "Write the link's whole address, starting with https://, or leave it empty."],
    [[{title: "A", url: ""}, {title: "", url: ""}, {title: "", url: "https://example.com/"}], place(2, "title"), "Add a title for this work, or remove it."],
    [[{title: "x".repeat(101), url: ""}], place(0, "title"), "Keep each title to 100 characters. It has 101."],
    [[{title: "<b>", url: ""}], place(0, "title"), ShopData.UNSAFE],
  ]) {
    const found = bad(rows);
    assert.deepEqual(found.problems, [{id: id[0], msg: id[1], text: text}]);
  }
  assert.ok(!("url" in bad([{title: "A", url: "example.com"}]).data.portfolio[0]), "a link that can't be read is never in the data");
  // The preview shows it as the page will, but its link goes nowhere: a press there would load
  // that site in the preview's frame. Half-typed rows show nothing.
  const page = ShopPreview.profileHtml(data, TODAY);
  assert.match(page, /<li><a>My entry<\/a> <span class="portfolio-host">example\.com<\/span><\/li>\s*<li>A poster<\/li>/);
  assert.ok(!page.includes("https://example.com"));
  assert.ok(!ShopPreview.profileHtml(ShopData.toData(form({...NOOR, shown: [{title: "", url: "https://example.com/"}]}), "x"), TODAY).includes("portfolio-host"));
  // The form: a button and no fields until it is asked for, four at most.
  assert.match(PAGE_HTML, /<legend>Work you have done <span class="optional">\(optional\)<\/span><\/legend>\s*<div class="rule-rows" id="shown-rows"><\/div>\s*<button type="button" class="add-more" id="add-shown">Add work you have done<\/button>/);
  assert.equal(ShopData.MAX_SHOWN, 4);
});

test("the time zone is a choice, and today follows it until the date is the person's own (p48)", async (t) => {
  MemberRules.fixedToday = null;
  t.after(() => {
    MemberRules.fixedToday = TODAY;
  });
  assert.match(PAGE_HTML, /<dt><label for="f-zone">Time zone<\/label><\/dt>\s*<dd><select id="f-zone" aria-describedby="f-zone-from"><\/select><span class="from" id="f-zone-from">From this browser<\/span><\/dd>/);
  const zones = ShopData.zones(["Asia/Seoul", "Mars/Olympus"]);
  assert.ok(zones.includes("Asia/Seoul") && zones.includes("Europe/Lisbon") && zones.includes("UTC"));
  assert.ok(!zones.includes("Mars/Olympus"));
  assert.equal(new Set(zones).size, zones.length);
  assert.ok(zones.every((zone) => ShopData.knownZone(zone)));
  const { ShopView } = await import("../js/shop-view.js");
  document.provide("#f-days button", []);
  const view = new ShopView(document, new MyShop({local: new StubStorage()}), {timeZone: "Asia/Seoul", languages: []});
  const zone = document.getElementById("f-zone");
  const from = document.getElementById("f-from");
  const today = (name) => MemberRules.today(name);
  view.timezone = "Pacific/Kiritimati";
  view.showZones();
  assert.equal(zone.value, "Pacific/Kiritimati");
  view.auto.from = today("Pacific/Kiritimati");
  from.value = view.auto.from;
  zone.value = "Pacific/Pago_Pago";
  view.setZone(zone.value);
  // Those two are 25 hours apart, so today is another day there.
  assert.equal(view.timezone, "Pacific/Pago_Pago");
  assert.equal(from.value, today("Pacific/Pago_Pago"));
  assert.notEqual(from.value, today("Pacific/Kiritimati"));
  from.value = "2027-03-01";
  view.setZone("Asia/Seoul");
  assert.equal(from.value, "2027-03-01", "a date the person chose stays");
});

test("the handle comes from the name and never takes another building's", () => {
  assert.equal(ShopData.handleFrom("Noor Haddad"), "noorhaddad");
  assert.equal(ShopData.handleFrom("Tomás Silva"), "tomassilva");
  assert.equal(ShopData.handleFrom("9 Lives Studio"), "livesstudio");
  assert.equal(ShopData.handleFrom("김민아"), "shop");
  assert.equal(ShopData.handleFrom("J"), "shop");
  // Latin letters with no plain letter inside them (NFKD takes only the accents apart).
  assert.equal(ShopData.handleFrom("Łukasz Ørsted"), "lukaszorsted");
  assert.equal(ShopData.handleFrom("Straße & Æther, Þór Đặng"), "strasseaetherthordang");
  assert.equal(ShopData.handleFrom("A".repeat(40)).length, 30);
  assert.equal(ShopData.handleFrom("Mina", ["mina", "jp"]), "mina2");
  assert.equal(ShopData.handleFrom("Arbiter"), "arbiter2");
  assert.equal(ShopData.handleFrom("Lot"), "lot2");
  assert.equal(ShopData.handleFrom("x".repeat(30), ["x".repeat(30)]), `${"x".repeat(29)}2`);
  for (const name of ["Noor Haddad", "김민아", "Mina", "9 Lives Studio"]) {
    assert.match(ShopData.handleFrom(name, ["mina"]), /^[a-z][a-z0-9]{1,29}$/);
  }
});

test("every new shop's handle ends in letters and digits of its own, so two shops of one name fit on one board (p48)", async () => {
  const tail = ShopData.newTail();
  assert.match(tail, /^[bcdfghjkmnpqrstvwxz2-9]{4}$/);
  const tails = new Set(Array.from({length: 200}, () => ShopData.newTail()));
  assert.ok(tails.size > 195, `${tails.size} of 200 differ`);
  assert.equal(ShopData.handleFrom("Noor Haddad", ["mina"], "k4x7"), "noorhaddadk4x7");
  assert.equal(ShopData.handleFrom("김민아", [], "k4x7"), "shopk4x7");
  assert.equal(ShopData.handleFrom("Mina", ["mina"], "k4x7"), "minak4x7");
  assert.equal(ShopData.handleFrom("x".repeat(40), [], "k4x7"), `${"x".repeat(26)}k4x7`);
  assert.equal(ShopData.handleFrom("Mina", ["minak4x7"], "k4x7"), "minak4x72");
  // The view keeps one tail while the form is filled in, and the open shop its handle; a shop
  // opened after a removal is another shop.
  const { ShopView } = await import("../js/shop-view.js");
  document.provide("#f-days button", []);
  const shop = new MyShop({local: new StubStorage()});
  const view = new ShopView(document, shop, {timeZone: "UTC", languages: []});
  const first = view.handle(form({...NOOR, name: "김민아"}));
  assert.match(first, /^shop[a-z0-9]{4}$/);
  assert.equal(view.handle(form({...NOOR, name: "김민아"})), first);
  assert.equal(view.handle(form()), `noorhaddad${first.slice(4)}`);
  shop.open(ShopData.check(form({...NOOR, name: "김민아"}), first).data);
  assert.equal(view.handle(form()), first, "an open shop keeps its handle, whatever its name becomes");
  shop.remove();
  view.reset = () => {};
  view.setConfirm = () => {};
  document.getElementById("shop-title").scrollIntoView = () => {};
  view.onRemove();
  assert.notEqual(view.handle(form({...NOOR, name: "김민아"})), first);
});

test("a shop's name is used whole, a person's by the first name", () => {
  const page = (name) => ShopPreview.profileHtml(ShopData.toData(form({...NOOR, name: name}), "x"), TODAY);
  for (const [name, called] of [["Demo Shop", "Demo Shop"], ["9 Lives Studio", "9 Lives Studio"], ["Noor Haddad", "Noor"]]) {
    for (const words of [`Work ${called} takes`, `In ${called}'s own words.`, `${called}'s agent`]) {
      assert.ok(page(name).includes(words), `the page of ${name} does not say "${words}"`);
    }
  }
  assert.doesNotMatch(page("Demo Shop"), /Demo(?! Shop)/);
  // the board says it the same way once the shop is in a round
  assert.match(App.declineLines({decidedBy: "agent", rules: []}, {name: "Demo Shop"}).flat().join(" "), /Demo Shop's/);
  assert.equal(App.chartPointText({work: [{name: "Mina Park"}, {name: "Demo Shop"}], cents: 414000, currency: "USD"}).split(",")[0], "Mina + Demo Shop");
  assert.equal(PriceWords.party({members: [{name: "Demo Shop"}]}).whose, "Demo Shop's");
});

test("each problem is on its field, in the visitor's words", () => {
  const blank = {name: "", headline: "", location: "", works: [{kind: "", small: "", standard: "", large: ""}], rate: "", weeklyHours: "", rules: [""], roles: "", skills: ""};
  // An empty form: the visitor's fields, in order (pre-deploy QA 12/17: "Where you work" under
  // the headline, no longer guessed); roles and skills follow the kind, so with no kind they add
  // nothing.
  assert.deepEqual(ShopData.check(form(blank), "myshop").problems, [
    {id: "shop-name", msg: "shop-name-msg", text: "Add your name. It heads your page."},
    {id: "shop-headline", msg: "shop-headline-msg", text: "Add one line about your work."},
    {id: "f-location", msg: "f-location-msg", text: "Add where you work, such as your city."},
    {id: "work-0-kind", msg: "work-0-msg", text: "Choose the kind of work you take."},
    {id: "shop-rate", msg: "shop-rate-msg", text: "Add your hourly rate in US dollars."},
    {id: "shop-week", msg: "shop-week-msg", text: "Add the hours you work a week, from 1 to 80."},
  ]);
  // The design's error state: Large below Standard, and no rate.
  assert.deepEqual(ShopData.check(form({...NOOR, works: [{kind: "design", small: "8", standard: "18", large: "12"}], rate: ""}), "noorhaddad").problems, [
    {id: "work-0-large", msg: "work-0-msg", text: "Large can't be fewer hours than Standard."},
    {id: "shop-rate", msg: "shop-rate-msg", text: "Add your hourly rate in US dollars."},
  ]);
  const unsafe = "Remove the brackets or backticks: your page can't show them.";
  assert.deepEqual(messages({...NOOR, name: "Noor {Haddad}"}), [unsafe]);
  assert.deepEqual(messages({...NOOR, name: "Noor <b>"}), [unsafe]);
  assert.deepEqual(messages({...NOOR, headline: "Sites `fast`"}), [unsafe]);
  assert.deepEqual(messages({...NOOR, headline: "Say \"\"\"hi\"\"\""}), [unsafe]);
  assert.deepEqual(messages({...NOOR, rules: ["TODO write my rules"]}), ["Your page can't show the word TODO."]);
  assert.deepEqual(messages({...NOOR, works: [{kind: "design", small: "8", standard: "", large: "40"}]}), ["Add your hours for all three sizes, in whole hours."]);
  assert.deepEqual(messages({...NOOR, works: [{kind: "design", small: "8.5", standard: "18", large: "40"}]}), ["Write whole hours in digits, such as 8, with no dot or comma."]);
  assert.deepEqual(messages({...NOOR, works: [{kind: "design", small: "0", standard: "18", large: "40"}]}), ["Each size takes 1 to 1,000 hours."]);
  assert.deepEqual(messages({...NOOR, works: [{kind: "design", small: "18", standard: "8", large: "40"}]}), ["Standard can't be fewer hours than Small."]);
  assert.deepEqual(messages({...NOOR, rate: "0"}), ["A rate is above $0 and at most $100,000 an hour."]);
  for (const week of ["0", "81"]) {
    assert.deepEqual(messages({...NOOR, weeklyHours: week}), ["Add the hours you work a week, from 1 to 80."], week);
  }
  // A second row: no kind, or the same kind twice.
  const rows = ShopData.check(form({...NOOR, works: [...NOOR.works, {kind: "", small: "4", standard: "", large: ""}]}), "noorhaddad").problems;
  assert.deepEqual(rows, [{id: "work-1-kind", msg: "work-1-msg", text: "Choose a kind of work, or remove this one."}]);
  const twice = ShopData.check(form({...NOOR, works: [...NOOR.works, {kind: "design", small: "4", standard: "8", large: "16"}]}), "noorhaddad").problems;
  assert.deepEqual(twice, [{id: "work-1-kind", msg: "work-1-msg", text: "You chose this kind of work twice. Choose another, or remove this one."}]);
  // A problem in a later row is put on that row, not the first.
  const second = ShopData.check(form({...NOOR, works: [...NOOR.works, {kind: "logo", small: "8", standard: "4", large: "16"}], rules: ["", "Fine <rule>"]}), "noorhaddad").problems;
  assert.deepEqual(second.map((problem) => problem.id), ["work-1-standard", "rule-1"]);
  // What code filled in, once the visitor has changed it (and the location, the visitor's own, left empty).
  assert.deepEqual(ShopData.check(form({...NOOR, location: "", languages: "", roles: "", skills: "", workDays: [], availableFrom: "", minHours: "0", rush: true, rushPct: "300", rushDays: "x"}), "noorhaddad").problems.map((problem) => [problem.id, problem.text]), [
    ["f-location", "Add where you work, such as your city."],
    ["f-from", "Choose the date you can start."],
    ["f-day-Mon", "Choose at least one day you work."],
    ["f-languages", "Add at least one language you work in."],
    ["f-roles", "Add at least one role, such as Designer."],
    ["f-skills", "Add at least one skill."],
    ["f-rush-pct", "Add the rush fee as a whole percent, from 0 to 200."],
    ["f-min", "Add the smallest job you take, in whole hours from 1 to 1,000."],
  ]);
  // Every message is in words, never the generator's field names.
  for (const problem of ShopData.check(form(blank), "myshop").problems) {
    assert.doesNotMatch(problem.text, /"|must /);
  }
});

test("quotes come only from the template's own MemberRules", () => {
  const store = new MyShop({local: new StubStorage()});
  assert.equal(store.quote({packageId: "design", size: "standard"}), null);
  const {data} = ShopData.check(form(), "noorhaddad");
  store.open(data);
  const args = {packageId: "design", size: "standard", deadline: "2027-01-12", label: "Landing page design"};
  const quote = store.quote(args);
  assert.deepEqual(quote, TemplateRules.quote(data, args));
  // The design's proof (README 2.4): 18 hours, $990, done Fri, Dec 18, 2026.
  assert.deepEqual([quote.hours, quote.price, quote.priceDisplay, quote.earliestFinish.display, quote.feasible], [18, 990, "$990", "Fri, Dec 18, 2026", true]);
  // A size below the shop's smallest job is refused by the same rule a member's site applies.
  store.save({...data, minHours: 10});
  assert.equal(store.quote({packageId: "design", size: "small"}).ok, false);
});

test("the preview is the member template, filled by the same values, never made up", () => {
  const empty = ShopPreview.profileHtml(ShopData.toData(form({name: "", headline: "", works: [{kind: "", small: "", standard: "", large: ""}], rate: "", weeklyHours: "", rules: [""]}), "myshop"), TODAY);
  for (const mark of ["Your name", "What you do, in one line", "Your rate", "Your hours", "The work you take", "Name"]) {
    assert.ok(empty.includes(`<span class="ph">${mark}</span>`), mark);
  }
  assert.ok(empty.includes("<li>No working rules yet.</li>"));
  assert.doesNotMatch(empty, /portfolio-heading|No portfolio items/, "an empty portfolio is left out");
  assert.doesNotMatch(empty, /\$\d|\d+ hours a week|\{\{/);
  // Filled: each value is the generator's own, from the template's rules.
  const data = ShopData.check(form(), "noorhaddad").data;
  const page = ShopPreview.profileHtml(data, TODAY);
  const values = MemberGenerator.values(data, false);
  for (const key of ["rolesHtml", "skillsHtml", "rulesHtml", "packagesHtml", "portfolioHtml"]) {
    assert.ok(page.includes(values[key]), key);
  }
  assert.ok(page.includes(`<h1 id="member-name">Noor Haddad</h1>`));
  assert.ok(page.includes(`<p class="term-main">${TemplateRules.rateText(data)}</p>`));
  assert.ok(page.replace(/<[^>]*>/g, "").includes(TemplateRules.sizesText(data.packages[0])));
  assert.ok(page.includes(TemplateRules.weekText(data)));
  // A shop is no sample, so its page has no sample note; it has no agent column, quote form or
  // address of its own yet.
  assert.doesNotMatch(page, /sample-note|sample profile/);
  assert.doesNotMatch(page, /id="assistant"|id="quote"|id="site-address"|agent-manifest|<script/);
  assert.doesNotMatch(page, /\{\{/);
  // Hours not all typed yet: the kind shows, its hours are a placeholder.
  const partial = ShopPreview.profileHtml(ShopData.toData(form({...NOOR, works: [{kind: "logo", small: "4", standard: "", large: ""}]}), "x"), TODAY);
  assert.ok(partial.includes(`<li>Logo <span class="package-hours"><span class="ph">Your hours for each size</span></span></li>`));
  // The visitor's braces never read as a placeholder.
  const braces = ShopPreview.profileHtml(ShopData.toData(form({...NOOR, location: "{{headline}}", languages: ""}), "x"), TODAY);
  assert.ok(braces.includes("&#123;&#123;headline&#125;&#125;"));
  const doc = ShopPreview.documentHtml(data, TODAY);
  assert.ok(doc.startsWith("<!doctype html><html lang=\"en\">"));
  assert.ok(doc.includes(MEMBER_STYLES));
  assert.doesNotMatch(doc, /<script|<link|https?:\/\//);
  // Its fonts are files this site has: the frame has none of its own.
  const fonts = [...doc.matchAll(/url\("(fonts\/[^"]+)"\)/g)].map((match) => match[1]);
  assert.equal(fonts.length, 4);   // the text face, its figures in two weights, and the lettering
  for (const font of fonts) {
    assert.ok(existsSync(new URL(`../${font}`, import.meta.url)), font);
  }
});

test("the shop is kept in this browser: open, reload, save, remove", () => {
  const local = new StubStorage();
  const first = new MyShop({local: local, session: new StubStorage()});
  assert.equal(first.kept, "local");
  assert.equal(first.data(), null);
  const seen = [];
  first.events.addEventListener("open", (event) => seen.push(["open", event.detail.data.handle, event.detail.source]));
  first.events.addEventListener("save", (event) => seen.push(["save", event.detail.data.headline]));
  first.events.addEventListener("remove", (event) => seen.push(["remove", event.detail.data]));
  first.events.addEventListener("change", (event) => seen.push(["change", event.detail.type]));
  const {data} = ShopData.check(form(), "noorhaddad");
  first.open(data, new Date("2026-12-15T09:00:00Z"));
  const stored = JSON.parse(local.getItem(MyShop.KEY));
  assert.deepEqual(Object.keys(stored), ["v", "openedAt", "updatedAt", "data"]);
  assert.deepEqual([stored.v, stored.openedAt, stored.updatedAt], [1, "2026-12-15T09:00:00.000Z", "2026-12-15T09:00:00.000Z"]);
  assert.deepEqual(stored.data, data);
  assert.equal(stored.data.sample, false);
  assert.throws(() => first.open(data), /already open/);
  // A reload reads it back.
  const reloaded = new MyShop({local: local});
  assert.deepEqual(reloaded.data(), data);
  assert.deepEqual(reloaded.record(), stored);
  // Saving keeps the handle it opened with and when it opened.
  reloaded.events.addEventListener("save", (event) => seen.push(["reloaded save", event.detail.data.handle]));
  reloaded.save({...data, name: "Noor H. Haddad", handle: "noorhhaddad", headline: "Shop sites"}, new Date("2026-12-16T09:00:00Z"));
  const saved = JSON.parse(local.getItem(MyShop.KEY));
  assert.deepEqual([saved.openedAt, saved.updatedAt, saved.data.handle, saved.data.name], ["2026-12-15T09:00:00.000Z", "2026-12-16T09:00:00.000Z", "noorhaddad", "Noor H. Haddad"]);
  // A copy can't change what is kept.
  reloaded.data().name = "changed";
  assert.equal(reloaded.data().name, "Noor H. Haddad");
  first.save({...data, headline: "First tab"});
  // Remove: gone from storage, and from the next reload.
  first.remove();
  assert.equal(local.getItem(MyShop.KEY), null);
  assert.equal(new MyShop({local: local}).data(), null);
  assert.throws(() => first.save(data), /No shop is open/);
  assert.deepEqual(seen, [
    ["open", "noorhaddad", "this-tab"], ["change", "open"],
    ["reloaded save", "noorhaddad"],
    ["save", "First tab"], ["change", "save"],
    ["remove", null], ["change", "remove"],
  ]);
});

test("the store keeps only valid, non-sample data", () => {
  const {data} = ShopData.check(form(), "noorhaddad");
  const store = new MyShop({local: new StubStorage()});
  assert.throws(() => store.open({...data, sample: true}), /sample/);
  assert.throws(() => store.open({...data, rate: {amount: 0, currency: "USD", per: "hour"}}), /rate\.amount/);
  assert.throws(() => store.open({...data, headline: "<script>"}), /headline/);
  assert.equal(store.data(), null);
  // What is read back is checked again: a hand-edited or old record is not used.
  const record = (changes) => JSON.stringify({v: 1, openedAt: "2026-12-15T09:00:00.000Z", updatedAt: "2026-12-15T09:00:00.000Z", data: data, ...changes});
  for (const text of ["not json", record({v: 2}), record({data: {...data, sample: true}}), record({data: {...data, weeklyHours: 200}}), record({openedAt: 5}), "null"]) {
    const local = new StubStorage();
    local.setItem(MyShop.KEY, text);
    assert.equal(new MyShop({local: local}).data(), null, text.slice(0, 40));
  }
  const local = new StubStorage();
  local.setItem(MyShop.KEY, record({}));
  assert.deepEqual(new MyShop({local: local}).data(), data);
});

test("storage off or full: the tab keeps the shop, and the store says where", () => {
  const {data} = ShopData.check(form(), "noorhaddad");
  // Local storage refused: session storage, which lasts until the tab closes.
  const session = new StubStorage();
  const offLocal = new MyShop({local: new StubStorage("read"), session: session});
  assert.equal(offLocal.kept, "session");
  offLocal.open(data);
  assert.deepEqual(new MyShop({local: new StubStorage("read"), session: session}).data(), data);
  // Both refused (or not there at all): memory, which lasts until the page is left.
  for (const stores of [{local: new StubStorage("read"), session: new StubStorage("read")}, {}]) {
    const memory = new MyShop(stores);
    assert.equal(memory.kept, "memory");
    memory.open(data);
    assert.deepEqual(memory.data(), data);
    memory.save({...data, headline: "Still here"});
    assert.equal(memory.data().headline, "Still here");
    memory.remove();
    assert.equal(memory.data(), null);
  }
  // Local storage full when opening: the next place keeps it, and a reload finds it there.
  const full = new StubStorage("write");
  const tab = new StubStorage();
  const store = new MyShop({local: full, session: tab});
  assert.equal(store.kept, "local");
  store.open(data);
  assert.equal(store.kept, "session");
  assert.equal(full.getItem(MyShop.KEY), null);
  const again = new MyShop({local: full, session: tab});
  assert.deepEqual([again.kept, again.data()], ["session", data]);
  // Both full: memory.
  const nowhere = new MyShop({local: new StubStorage("write"), session: new StubStorage("write")});
  nowhere.open(data);
  assert.deepEqual([nowhere.kept, nowhere.data()], ["memory", data]);
});

test("another tab's change is read again", () => {
  const {data} = ShopData.check(form(), "noorhaddad");
  const local = new StubStorage();
  const here = new MyShop({local: local});
  const there = new MyShop({local: local});
  const heard = [];
  here.events.addEventListener("change", (event) => heard.push([event.detail.source, event.detail.data && event.detail.data.handle]));
  there.open(data);
  here.onStorage({key: "something.else", storageArea: local});
  here.onStorage({key: MyShop.KEY, storageArea: new StubStorage()});
  assert.equal(here.data(), null);
  here.onStorage({key: MyShop.KEY, storageArea: local});
  assert.deepEqual(here.data(), data);
  there.remove();
  here.onStorage({key: null, storageArea: local});
  assert.equal(here.data(), null);
  assert.deepEqual(heard, [["other-tab", "noorhaddad"], ["other-tab", null]]);
});

test("the shop view's markup and copy follow the design", async () => {
  const start = PAGE_HTML.indexOf('<main id="shop-view"');
  const view = PAGE_HTML.slice(start, PAGE_HTML.indexOf("</main>", start));
  assert.ok(start > PAGE_HTML.indexOf('<main id="desk">'), "the shop view comes after the board");
  assert.ok(view.startsWith('<main id="shop-view" class="shop-view" hidden>'), "hidden without scripts");
  for (const words of [
    '<h2 id="shop-title" tabindex="-1">Open a shop</h2>',   // p2street2: the page's one h1 is the street's name
    "Your own page, and an agent that answers by your rules.",
    '<span class="pine-key" aria-hidden="true"></span>It opens in this browser, for you alone. You can put it online after.',
    '<label for="shop-name">Your name</label>',
    '<input id="shop-name" name="name" autocomplete="name" maxlength="1000"',
    '<label for="shop-headline">What you do, in one line</label>',
    '<input id="shop-headline" name="headline" maxlength="1000"',
    "<legend>The work you take</legend>",
    "Add another kind of work",
    '<label for="shop-rate">Public rate</label>',
    '<span class="unit" id="shop-rate-unit">US dollars an hour</span>',
    '<label for="shop-week">Hours a week</label>',
    "Monday to Friday, unless you change it below",
    "In your own words. Your agent applies it when it answers.",
    "Add another rule",
    '<span class="filled-title">Filled in for you</span>',
    "Code filled these from this browser and your answers above. They show on your page; change any.",
    // pre-deploy QA 12/17: where the visitor works is a field of their own, not filled in by code
    '<label for="f-location">Where you work</label>',
    '<input id="f-location" name="location" maxlength="1000" placeholder="Your city" autocomplete="off" aria-describedby="f-location-msg">',
    "From your kind of work",
    "Add a rush fee",
    '<button type="submit" class="primary" id="shop-submit">Open my shop</button>',
    '<button type="button" id="shop-job" hidden>Put your shop on a job</button>',
    '<p class="shop-status" id="shop-status" role="status"></p>',
    '<div class="form-problems" id="form-problems" role="alert" tabindex="-1" hidden>',
    // the page others can open (js/online-panel.js; its own tests: tests/online-shop.test.mjs)
    '<section class="shop-online" id="shop-online" aria-labelledby="online-title" hidden>',
    '<button type="button" class="primary" id="online-go">Put it online</button>',
    'aria-expanded="false" aria-controls="shop-confirm">Remove from this browser</button>',
    "<b>Remove your shop from this browser?</b> Its page, its agent and its house go, and the lot is empty again. You can't undo this.",
    '<button type="button" class="danger" id="remove-yes">Remove my shop</button><button type="button" id="remove-no">Keep it</button>',
    '<h2 id="preview-title">Your shop\'s page</h2>',
    '<span class="pine-key" aria-hidden="true"></span>No address yet',
    "Your agent answers from this page.",
    'sandbox="allow-same-origin"',
  ]) {
    assert.ok(view.includes(words), words);
  }
  // The work days are seven toggles, Monday to Friday on.
  assert.equal((view.match(/aria-pressed="true"/g) || []).length, 5);
  assert.equal((view.match(/aria-pressed="false"/g) || []).length, 2);
  // Nothing says a shop just opened is public or listed; no draft (not built in part A); no dashes.
  assert.doesNotMatch(view, /is (now )?(public|listed|published)|Draft from my intro|[–—]|https?:\/\//);
  // The view switch: the inline line before the modules, and the styles.
  assert.ok(PAGE_HTML.includes('<script src="js/early-press.js"></script>'), "The view an address shows: tests/early-press.test.mjs.");
  const skin = await readFile(new URL("../skin.css", import.meta.url), "utf8");
  assert.ok(skin.includes('html body[data-view="shop"] > main#desk { display: none; }'));
  assert.ok(skin.includes('body:not([data-view="shop"]) > #shop-view { display: none; }'));
  assert.doesNotMatch(skin, /url\(["']?desk\/assets\//);
  for (const name of ["pine.png", "cast-lot-planned.png", "cast-lot-yours.png"]) {
    assert.ok((await readFile(new URL(`../assets/${name}`, import.meta.url))).length > 0, name);
  }
  // The view's words for its states.
  const code = await readFile(new URL("../js/shop-view.js", import.meta.url), "utf8");
  for (const words of ["This browser won't keep it: its storage is off. Your shop lasts until you close this tab.", "Kept in this browser's storage. Clearing your browsing data removes it.", "Your page and your agent use it from now on.", "Open in this browser since {since}.", "For you alone, until you put it online.", "Open since {since}.", "Anyone with its address can open it."]) {
    assert.ok(code.includes(words), words);
  }
});

test("the cast ends with your lot while the shop view adds it", () => {
  const cast = document.getElementById("cast");
  const before = App.castExtra;
  try {
    App.castExtra = () => ({label: "The street, and your lot", entries: [{handle: "lot", name: "Your shop", house: "lot", state: null, word: "not open yet", here: true}]});
    App.page.castKey = null;
    App.page.renderCast("scope");
    const last = cast.children[cast.children.length - 1];
    assert.deepEqual([last.getAttribute("data-handle"), last.getAttribute("data-here"), cast.getAttribute("aria-label")], ["lot", "", "The street, and your lot"]);
    assert.equal(cast.children.length, 6);
    App.castExtra = () => null;
    App.page.renderCast("scope");
    assert.equal(cast.children.length, 5);
    assert.equal(cast.children[4].getAttribute("data-handle"), "arbiter");
    assert.equal(cast.getAttribute("aria-label"), "The street: nobody asked yet");
  } finally {
    App.castExtra = before;
  }
});
