// Checks the v3 polish bundle's rules on the desk (design/v3/README.md, section 3, with the
// harness's decisions in docs/11 section 4-2), each with numbers from code only:
// - the default ticks: one member per package, different members where possible, the lowest
//   total public price (hours times the public rate from the directory); on the video's data
//   Mina's design, Tomás's build, Aiko's copy and translation;
// - the canonical package order, whatever order the splitter gave;
// - the Settle sentence says exactly what the body sent carries;
// - the agent's note cut only with "…", every word kept under "All their agent wrote", and a
//   condition never cut, shown as its site's rule when it says nothing else;
// - what is left of Tally House's limits, only from its Tally-Attempts header, and its
//   refusals said once;
// - a step change keeps the step tabs in view.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { App, DeskHarness, Directory, MEMBERS, SettleStep, SettleTerms, StubElement } from "./site_harness.mjs";
import { Figures } from "../js/figures.js";

/**
 * The video's packages (docs/04, scene one), as the recording has them.
 */
const VIDEO = [
  {kind: "design", size: "standard", label: "Landing page design", follows: null},
  {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
  {kind: "copy", size: "standard", label: "Japanese landing page copy", follows: null},
  {kind: "translation", size: "small", label: "Privacy notice in Japanese", follows: null},
];

/**
 * Every word of a stand-in element and its children, as a copy of the page gives it.
 *
 * :param node: The element.
 * :return: The text.
 */
function plain(node) {
  if (!(node instanceof StubElement)) {
    return String(node);
  }
  return node.textContent + node.children.map((child) => plain(child)).join("");
}

/**
 * Find the elements under one that a test asks for, depth first.
 *
 * :param node: Where to look.
 * :param wanted: A function of an element.
 * :return: The elements.
 */
function find(node, wanted) {
  if (!(node instanceof StubElement)) {
    return [];
  }
  return [...(wanted(node) ? [node] : []), ...node.children.flatMap((child) => find(child, wanted))];
}

/**
 * The default ticks on the real directory and the video's packages are the scene's team, at
 * the lowest total public price among the choices with three different members. The rule
 * literally "first card per package" would tick JP for the build, whose team ends in No
 * deal at the scene's terms (design/v3/README.md, section 4).
 */
function testDefaultTicksOnTheVideo() {
  assert.equal(Directory.MEMBERS, MEMBERS);
  // The public rate is in the directory, from each member's data (tools/gen-directory.mjs).
  assert.deepEqual(MEMBERS.map((member) => [member.handle, member.rate]), [
    ["aiko", {amount: 45, currency: "USD"}],
    ["jp", {amount: 72, currency: "USD"}],
    ["mina", {amount: 70, currency: "USD"}],
    ["tomas", {amount: 55, currency: "USD"}],
  ]);
  // Hours times rate, in cents.
  assert.deepEqual(App.publicPrice("mina", "design", "standard"), {cents: 140000, currency: "USD"});
  assert.deepEqual(App.publicPrice("tomas", "design", "standard"), {cents: 132000, currency: "USD"});
  assert.deepEqual(App.publicPrice("tomas", "frontend", "standard"), {cents: 220000, currency: "USD"});
  assert.deepEqual(App.publicPrice("jp", "frontend", "standard"), {cents: 244800, currency: "USD"});
  assert.equal(App.publicPrice("mina", "copy", "standard"), null);
  DeskHarness.clearBoard();
  assert.equal(App.page.recordRequest({request: "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.", deadline: "2027-02-02"}).ok, true);
  assert.equal(App.page.setWorkPackages(VIDEO).ok, true);
  assert.deepEqual(App.page.selected, []);
  assert.equal(App.page.findCandidates().ok, true);
  // Mina + Tomás ($1,400 + $2,200) beats Tomás + JP ($1,320 + $2,448) and Mina + JP; Tomás
  // alone for both is one member fewer.
  assert.deepEqual(App.page.selected, [{handle: "mina", kinds: ["design"]}, {handle: "tomas", kinds: ["frontend"]}, {handle: "aiko", kinds: ["copy", "translation"]}]);
  assert.equal(document.getElementById("ask-button").textContent, "Ask 3 agents");
  assert.equal(document.getElementById("ask-why").hidden, false);
  // Ticking is not asking: nothing was sent, and the round has not started.
  assert.equal(App.page.round, null);
  // The visitor's own change hides "Ticked for you"; finding members again keeps their ticks.
  assert.equal(App.page.selectMember("jp", true, "frontend").ok, true);
  assert.equal(document.getElementById("ask-why").hidden, true);
  App.page.findCandidates();
  assert.deepEqual(App.page.selected.map((entry) => entry.handle), ["mina", "tomas", "aiko", "jp"]);
  DeskHarness.clearBoard();
}

/**
 * The rule itself, on made-up candidates: as many different members as possible, then the
 * lowest total, then the cards' order; unpriced or mixed currencies after priced choices; a
 * package no one takes gets no tick.
 */
function testDefaultTicksRule() {
  const usd = (dollars) => ({cents: dollars * 100, currency: "USD"});
  const member = (handle, price, takes = true) => ({handle: handle, takesThisSize: takes, price: price});
  // Different members first, even when one member for both is cheaper.
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", usd(100)), member("b", usd(900))]},
    {kind: "frontend", members: [member("a", usd(100)), member("c", usd(900))]},
  ]), [{handle: "a", kind: "design"}, {handle: "c", kind: "frontend"}]);
  // Among those, the lowest total.
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", usd(500)), member("b", usd(100))]},
    {kind: "frontend", members: [member("a", usd(100)), member("c", usd(900))]},
  ]), [{handle: "b", kind: "design"}, {handle: "a", kind: "frontend"}]);
  // A tie keeps the order the cards are shown in.
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", usd(100)), member("b", usd(100))]},
    {kind: "copy", members: [member("c", usd(100)), member("d", usd(100))]},
  ]), [{handle: "a", kind: "design"}, {handle: "c", kind: "copy"}]);
  // A member whose site does not take the size is never ticked; a package nobody takes
  // gets no tick.
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", usd(10), false), member("b", usd(100))]},
    {kind: "backend", members: []},
    {kind: "logo", members: [member("z", usd(1), false)]},
  ]), [{handle: "b", kind: "design"}]);
  // Unknown or mixed prices come after every priced choice, then card order.
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", null), member("b", usd(700))]},
    {kind: "copy", members: [member("c", {cents: 100, currency: "EUR"}), member("d", usd(100))]},
  ]), [{handle: "b", kind: "design"}, {handle: "d", kind: "copy"}]);
  assert.deepEqual(App.defaultTicks([
    {kind: "design", members: [member("a", null), member("b", null)]},
    {kind: "copy", members: [member("c", null)]},
  ]), [{handle: "a", kind: "design"}, {handle: "c", kind: "copy"}]);
  assert.deepEqual(App.defaultTicks([]), []);
  // Never more different members than one round asks.
  const many = ["a", "b", "c", "d", "e"].map((handle, index) => ({kind: `k${index}`, members: [member(handle, usd(1))]}));
  assert.equal(App.MAX_ASK, 4);
  assert.deepEqual(App.defaultTicks(many), []);
}

/**
 * The board keeps Guild Street's order of packages, never the splitter's: kind order, a
 * package after the one it follows. Run 4 of the measurement recorded the scene's packages
 * as translation, copy, design, front end (qa/m20-report.md).
 */
function testCanonicalPackageOrder() {
  const shuffled = [VIDEO[3], VIDEO[2], VIDEO[0], VIDEO[1]];
  DeskHarness.clearBoard();
  assert.equal(App.page.recordRequest({request: "A landing page for our app in Japanese, with our English privacy notice translated, live in four weeks.", deadline: "2027-02-02"}).ok, true);
  assert.equal(App.page.recordWorkPackages(shuffled).ok, true);
  assert.deepEqual(App.page.packages.map((item) => item.kind), ["design", "frontend", "copy", "translation"]);
  // Whatever order they come in.
  const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]];
  for (const order of orders) {
    assert.deepEqual(App.canonicalOrder(order.map((index) => VIDEO[index])).map((item) => item.kind), ["design", "frontend", "copy", "translation"], String(order));
  }
  // A package comes after the one it follows, even when its kind comes first.
  assert.deepEqual(App.canonicalOrder([{kind: "logo"}, {kind: "design", follows: "logo"}]).map((item) => item.kind), ["logo", "design"]);
  // Nothing else in an item changes; anything but a list is left as it is.
  assert.deepEqual(App.canonicalOrder(shuffled)[3], VIDEO[3]);
  assert.equal(App.canonicalOrder("nothing"), "nothing");
  // So the members are asked, and the team's names come, in the scene's order.
  assert.equal(App.page.findCandidates().ok, true);
  assert.deepEqual(App.page.getState().toAsk.map((entry) => entry.name), ["Mina Park", "Tomás Rivera", "Aiko Tanaka"]);
  DeskHarness.clearBoard();
}

/**
 * The Settle sentence carries exactly what the body sent carries: every figure in it is the
 * body's, for every choice the fields offer, read back from the sentence's own words.
 */
function testSettleSentenceIsTheBody() {
  const option = {
    currency: "USD",
    work: [
      {siteUrl: "http://localhost:8081/", member: "Mina Park", package: "Landing page design", kind: "design"},
      {siteUrl: "http://[::1]:8083/", member: "Tomás Rivera", package: "Landing page build", kind: "frontend"},
      {siteUrl: "http://localhost:8084/", member: "Aiko Tanaka", package: "Japanese landing page copy", kind: "copy"},
    ],
    notCovered: [{kind: "translation", label: "Privacy notice in Japanese"}],
  };
  let checked = 0;
  for (const cap of [1, 3800, 12500]) {
    for (const extraDays of SettleTerms.EXTRA_DAYS) {
      for (const upfrontUpToPct of SettleTerms.UPFRONT) {
        for (const oneRevisionRound of [false, true]) {
          for (const showInPortfolio of [false, true]) {
            for (const without of [true, false]) {
              const chosen = without ? option : {...option, notCovered: []};
              const built = SettleTerms.buildRequest({packages: VIDEO, deadline: "2027-02-02", option: chosen, mandate: {cap, extraDays, upfrontUpToPct, oneRevisionRound, showInPortfolio}});
              assert.equal(built.ok, true);
              // What the button sends, as the page sends it, read back.
              const body = JSON.parse(SettleTerms.requestText(built.body));
              const sentence = SettleStep.sendsSentence(body, chosen);
              const said = (pattern) => (pattern.exec(sentence) || [])[1];
              assert.equal(Number(said(/your \$([\d,]+) cap/).replace(/,/g, "")), body.mandate.budgetCap.amount, sentence);
              assert.equal(said(/the deadline ([A-Z][a-z]{2}, [A-Z][a-z]{2} \d+, \d{4})/), Figures.dayText(body.deadline), sentence);
              assert.equal(Number(said(/up to (\d+)% upfront/) || 0), body.mandate.canGive.upfrontUpToPct, sentence);
              assert.equal(Number(said(/up to (\d+) days? more/) || 0), body.mandate.canGive.extraDays, sentence);
              assert.equal(sentence.includes("one round of revisions"), body.mandate.canGive.oneRevisionRound, sentence);
              assert.equal(sentence.includes("portfolio use"), body.mandate.canGive.showInPortfolio, sentence);
              assert.equal(said(/its packages \(without ([^)]+)\)/) || "", body.notCovered.map((kind) => chosen.notCovered.find((item) => item.kind === kind).label).join(" and "), sentence);
              const nothing = !body.mandate.canGive.upfrontUpToPct && !body.mandate.canGive.extraDays && !body.mandate.canGive.oneRevisionRound && !body.mandate.canGive.showInPortfolio;
              assert.equal(sentence.endsWith("what you can give: nothing."), nothing, sentence);
              checked += 1;
            }
          }
        }
      }
    }
  }
  assert.equal(checked, 3 * 5 * 5 * 2 * 2 * 2);
}

/**
 * The agent's note is cut only with "…", at a space, and every word stays on the card under
 * "All their agent wrote"; a condition is never cut, and is its site's rule only when it says
 * nothing else. The team's list says the same (whole-conditions.test.mjs has the cases).
 */
function testAgentWordsAndConditions() {
  const long = "Standard copy is $540 for 12 hours, done Wed, Jan 6, 2027; I can start at once, and I deliver on weekdays, as my owner's rule says, with one round of edits included.";
  const cut = App.trimWords(long);
  assert.ok(cut.length <= App.TRIM_AT + 1);
  assert.ok(cut.endsWith("…"));
  assert.ok(long.startsWith(cut.slice(0, -1)), "A word was changed, not cut.");
  assert.doesNotMatch(cut, /[\s,;:(]…$/);
  assert.match(long.charAt(cut.length - 1), /[ ,;.]/, "The cut is not at the end of a word.");
  // It ends where a sentence or a clause of theirs does, and never before the end of what its date
  // means: the card beside it has the site's own date (production walk 12/24, Tomás's card).
  for (const [said, shown] of [
    ["Standard front-end development (40 hours) is $2,200 at $55/hour, finishing by Thu, Jan 21, 2027. The earliest finish is Tue, Jan 12, 2027.", "Standard front-end development (40 hours) is $2,200 at $55/hour…"],
    ["Standard Japanese copywriting for your landing page is $540 (12 hours at $45/hour), and it can finish by Mon, Dec 28, 2026.", "Standard Japanese copywriting for your landing page is $540 (12 hours at $45/hour)…"],
    ["Mina starts after 50% is paid upfront. The price is $1,400 (20 hours at $70/hour) for finishing by Jan 18, 2027, with one round.", "Mina starts after 50% is paid upfront…"],
    ["Yes — I can take the standard Landing page design package due 2027-01-18, and the quote for all of it is $1,400.", "Yes — I can take the standard Landing page design package…"],
    ["The front-end build can't finish by 2026-12-23, so its deadline moves to its earliest finish, Wed, Jan 6, 2027, by Tomás's rule.", "The front-end build can't finish by 2026-12-23, so its deadline moves to its earliest finish…"],
    ["Aiko's rule is \"I don't translate legal or medical text,\" and a privacy notice counts as legal text to her.", "Aiko's rule is \"I don't translate legal or medical text,\" and a privacy notice counts as legal…"],
  ]) {
    assert.equal(App.trimWords(said), shown);
  }
  assert.equal(App.trimWords("Short and whole."), "Short and whole.");
  assert.equal(App.TRIM_AT, 96);
  // A long condition in the agent's words, with a rule in it: whole, and the rule not twice.
  const base = {handle: "aiko", name: "Aiko Tanaka", siteAddress: "localhost:8084", status: "stands", verdict: "Answer stands", takes: [], declines: [], rulesQuoted: ["I deliver on weekdays."], checked: true};
  const card = App.answerCard({...base, condition: long, agentNote: ""});
  const words = plain(card);
  assert.ok(words.includes(`Condition: ${long}`), words);
  assert.ok(!words.includes("as their site states it"), "The rule shows twice.");
  assert.equal(find(card, (node) => node.className === "agent-words").length, 0);
  // The rule with words that only introduce it: the site's rule, the agent's words kept below.
  const owners = App.answerCard({...base, condition: "My owner's rule: \"I deliver on weekdays.\"", agentNote: ""});
  assert.ok(plain(owners).includes("Condition, as their site states it: “I deliver on weekdays.”"));
  assert.ok(!plain(owners).includes("Condition: "), "The condition shows twice.");
  const all = find(owners, (node) => node.className === "agent-words");
  assert.equal(all.length, 1);
  assert.equal(plain(all[0]), "All their agent wroteTheir agent wrote: My owner's rule: \"I deliver on weekdays.\"");
  // A condition in other words, whole; the note, cut; both whole below, each named.
  const note = "I can also take the translation if the privacy notice is not legal text, which I would need to read first before saying yes or no.";
  const other = App.answerCard({...base, rulesQuoted: [], condition: long, agentNote: note});
  const otherWords = plain(other);
  assert.ok(otherWords.includes(`Condition: ${long}`), otherWords);
  assert.ok(otherWords.includes(`Their agent wrote: ${App.trimWords(note)}`), otherWords);
  const kept = find(other, (node) => node.className === "agent-words")[0];
  assert.deepEqual(kept.children.slice(1).map((line) => plain(line)), [`Condition, as their agent wrote it: ${long}`, `Their agent also wrote: ${note}`]);
  // The site's rule, word for word: one line, nothing cut, nothing folded.
  const same = App.answerCard({...base, condition: "I deliver on weekdays.", agentNote: ""});
  assert.ok(plain(same).includes("Condition, as their site states it: “I deliver on weekdays.”"));
  assert.equal(find(same, (node) => node.className === "agent-words").length, 0);
  // Short words: shown whole, nothing folded.
  const short = App.answerCard({...base, rulesQuoted: [], condition: "50% is paid upfront before I start.", agentNote: "Happy to help."});
  assert.ok(plain(short).includes("Condition: 50% is paid upfront before I start."));
  assert.equal(find(short, (node) => node.className === "agent-words").length, 0);
  // The team's list: every condition whole.
  const page = Object.create(App.prototype);
  page.round = {deadline: "", members: [{name: "Aiko Tanaka", rulesQuoted: ["I deliver on weekdays."]}, {name: "Mina Park", rulesQuoted: []}]};
  const option = {
    id: "team-1", labels: ["Cheapest"], price: "$4,140", finish: {day: "Fri, Jan 29, 2027"}, meetsDeadline: true, daysPastDeadline: 0, members: 2, notCovered: [],
    work: [{package: "Landing page design", member: "Mina Park", price: "$1,400", rush: null, start: {day: "Tue, Jan 5, 2027"}, finish: {day: "Mon, Jan 11, 2027"}, waitsFor: []}],
    conditions: [{member: "Aiko Tanaka", condition: long}, {member: "Mina Park", condition: note}],
  };
  const row = page.optionRow(option, null, 2);
  const list = find(row, (node) => node.className === "option-conditions")[0];
  assert.deepEqual(list.children.map((item) => item.textContent), [`Aiko Tanaka: “${long}”`, `Mina Park: “${note}”`]);
  assert.ok(plain(row).includes(App.CONDITIONS_NOTE));
  assert.equal(App.CONDITIONS_NOTE, "Each condition as the member's site states it, or in their agent's words. Where a date differs, this team's dates above are the ones that count.");
}

/**
 * What is left of Tally House's limits comes from its Tally-Attempts header only, and a line
 * shows once a team's terms were used, or when five or fewer settlements are left; every
 * number in it is the header's. Its refusals say once which limit, with its numbers.
 */
function testAttemptsFromTheHeader() {
  assert.deepEqual(SettleStep.readAttempts("team=2/3 in 24h, address=27/30 in 1h"), {team: {left: 2, limit: 3, hours: 24}, address: {left: 27, limit: 30, hours: 1}});
  assert.deepEqual(SettleStep.readAttempts("address=4/30"), {team: null, address: {left: 4, limit: 30, hours: null}});
  assert.deepEqual(SettleStep.readAttempts(null), {team: null, address: null});
  assert.deepEqual(SettleStep.readAttempts("team=9/3, address=x/30"), {team: null, address: null});
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("team=2/3 in 24h, address=27/30 in 1h")), "Tally House answers up to 3 different sets of terms for this team in 24 hours: 2 left. Sending the same terms again does not count.");
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("team=3/3 in 24h, address=27/30 in 1h")), "");
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("address=5/30 in 1h")), "Tally House settles up to 30 times in an hour from your network address: 5 left.");
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("address=6/30 in 1h")), "");
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("address=2/7")), "Tally House settles up to 7 times from your network address: 2 left.");
  assert.equal(SettleStep.attemptsLine(null), "");
  // One member's own count, whoever else is on the team: shown when it runs out first.
  assert.deepEqual(SettleStep.readAttempts("team=2/3 in 24h, address=27/30 in 1h, seller=1/5 in 24h").seller, {left: 1, limit: 5, hours: 24});
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("team=2/3 in 24h, address=27/30 in 1h, seller=1/5 in 24h")), "Tally House answers up to 5 different sets of terms about the same member in 24 hours, whoever else is on the team: 1 left. Sending the same terms again does not count.");
  assert.equal(SettleStep.attemptsLine(SettleStep.readAttempts("team=2/3 in 24h, address=27/30 in 1h, seller=4/5 in 24h")), "Tally House answers up to 3 different sets of terms for this team in 24 hours: 2 left. Sending the same terms again does not count.");
  const member = {code: "too-many-attempts", message: "Mina is asked at most 5 different questions from one address in 24 hours, whoever else is in the deal. Sending one of those requests again still gets its answer.", retryAt: "2027-01-05T03:00:00.000Z"};
  assert.equal(SettleStep.refusalText(member), "The arbiter did not settle: Mina is asked at most 5 different questions from one address in 24 hours, whoever else is in the deal. It limits attempts, so that nobody can find someone's limit by trying again and again. Nothing was settled.");
  const retryAt = "2027-01-05T03:00:00.000Z";
  const team = {code: "too-many-attempts", message: `This team has already been asked 3 different questions about these kinds of work in 24 hours. Sending one of those requests again still gets its answer. Try a new one after ${retryAt}.`, retryAt: retryAt};
  assert.equal(SettleStep.refusalKind(team), "team");
  assert.equal(SettleStep.refusalText(team), "Tally House has answered 3 different sets of terms for this team in 24 hours, so that no one can find a member's private limit by trying again and again. Choose another team, or come back then. Nothing was settled.");
  // The numbers come from the message; a message that changed them changes the words.
  assert.match(SettleStep.refusalText({...team, message: team.message.replace("asked 3", "asked 5").replace("in 24 hours", "in 12 hours")}), /^Tally House has answered 5 different sets of terms for this team in 12 hours,/);
  const address = {code: "too-many-attempts", message: `Too many settlements from this address. Try again after ${retryAt}.`, retryAt: retryAt};
  assert.equal(SettleStep.refusalKind(address), "address");
  assert.equal(SettleStep.refusalText(address, SettleStep.readAttempts("address=0/30 in 1h")), "Tally House has settled as many times as it takes from your network address in an hour. Nothing was settled.");
  assert.equal(SettleStep.refusalText(address), "Tally House has settled as many times as it takes from your network address. Nothing was settled.");
  const refused = {code: "too-many-attempts", message: `Too many refused settlement requests from this address. Try again after ${retryAt}.`, retryAt: retryAt};
  assert.equal(SettleStep.refusalKind(refused), "other");
  assert.match(SettleStep.refusalText(refused), /^The arbiter did not settle: Too many refused settlement requests from this address\./);
}

/**
 * The agreement's head says who issued it and when in words; the id and the exact time are
 * under "How it was checked" (B9).
 */
function testAgreementHead() {
  assert.equal(SettleStep.hostOf("https://arbiter.guildstreet.site/"), "arbiter.guildstreet.site");
  assert.equal(SettleStep.hostOf("not an address"), "not an address");
  assert.match(SettleStep.issuedText("2026-12-14T19:56:00.000Z"), /^(?:Mon|Tue), Dec 1[45], 2026, \d{1,2}:56 [AP]M \S+$/);
  assert.equal(SettleStep.issuedText("whenever"), "whenever");
}

/**
 * A step change brings the step tabs back into view when the page has scrolled past them,
 * at once, and focus then does not scroll again; in a recorded run its banner, with Next
 * step, is what stays in view (B13).
 */
function testStepChangeKeepsTheTabsInView() {
  const scrolls = [];
  const before = globalThis.window;
  globalThis.window = {scrollY: 1244, scrollTo: (options) => scrolls.push(options)};
  const steps = document.getElementById("board-steps");
  const banner = document.getElementById("replay");
  const heading = document.getElementById("teams-heading");
  const focused = [];
  heading.focus = (options) => focused.push(options);
  try {
    steps.getBoundingClientRect = () => ({top: -1100});
    App.page.focusStep("#teams-heading");
    assert.deepEqual(scrolls, [{top: 1244 - 1100 - 8, left: 0, behavior: "instant"}]);
    assert.deepEqual(focused, [{preventScroll: true}]);
    // In view: no scroll, and focus as usual.
    steps.getBoundingClientRect = () => ({top: 40});
    App.page.focusStep("#teams-heading");
    assert.equal(scrolls.length, 1);
    assert.deepEqual(focused, [{preventScroll: true}, undefined]);
    // A recorded run keeps its banner (Next step) in view, just above the tabs.
    App.page.replay = {recordedOn: "2026-12-10", model: "m", deadline: "2027-01-07", deadlineDays: 28, log: []};
    banner.hidden = false;
    banner.getBoundingClientRect = () => ({top: -300});
    assert.equal(App.page.revealSteps(), true);
    assert.deepEqual(scrolls[1], {top: 1244 - 300 - 8, left: 0, behavior: "instant"});
  } finally {
    App.page.replay = null;
    banner.hidden = true;
    delete steps.getBoundingClientRect;
    delete banner.getBoundingClientRect;
    delete heading.focus;
    globalThis.window = before;
  }
}

test("the default ticks on the video's data are Mina's design, Tomás's build and Aiko's copy and translation", testDefaultTicksOnTheVideo);
test("the default-tick rule: different members, then the lowest total public price, then card order", testDefaultTicksRule);
test("packages keep Guild Street's order, not the splitter's", testCanonicalPackageOrder);
test("the Settle sentence carries exactly what the body sent carries", testSettleSentenceIsTheBody);
test("the agent's words are cut only with …, kept whole below, and a quoted site rule is the condition", testAgentWordsAndConditions);
test("what is left of Tally House's limits comes from its header only, and a refusal is said once", testAttemptsFromTheHeader);
test("the agreement's head says who issued it and when, in words", testAgreementHead);
test("a step change keeps the step tabs in view", testStepChangeKeepsTheTabsInView);
