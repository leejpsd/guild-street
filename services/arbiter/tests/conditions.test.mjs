// A member's own rule that limits what the client gets is signed with the package it is about
// (sellers/member.js, conditionsOf()): when the request's label leaves the rule open, and when the
// request gives it as the client was shown it ("conditions"). What settles a rule is in the member
// sites' own rules module (member-rules.js, openRules()). A member's rule about paying them, such as
// Mina's "I start after 50% is paid upfront.", goes with all their work: no label settles it.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { deal, quoteSellers } from "../src/deal.js";
import { paymentNote } from "../src/sellers/member.js";
import { settle } from "../src/settle.js";
import { verifyReceipt } from "../src/verify.js";
import { makeDeps, makeKeys, MINA_PAYS, sample, SCENE_NOW, SCENE_SITES, sceneRequest, sceneWeb } from "./helpers.mjs";
import { LIMITED, PAYMENT, QA_PAYMENT, QA_WORK, ROUNDS, WORK } from "../../../sites/desk/tests/payment-sentences.mjs";

const RULE = "I write copy in Japanese only.";
const TRANSLATES = "I translate from English into Japanese only.";
const LEGAL = "I don't translate legal or medical text.";
const keys = await makeKeys();
const web = await sceneWeb(keys);

/**
 * Aiko alone, for copy and a small translation.
 */
const request = (copy, translation = {label: "Product page in Japanese"}) => ({
  scope: [
    {packageId: "copy", size: "standard", follows: null, ...copy},
    {packageId: "translation", size: "small", follows: null, ...translation},
  ],
  notCovered: [],
  deadline: "2027-01-28",
  team: [{site: SCENE_SITES.aiko, packages: ["copy", "translation"]}],
  mandate: {budgetCap: {amount: 4500, currency: "USD"}},
});
const ask = (body, on = web, options = {}) => settle(body, makeDeps(keys, on, {now: SCENE_NOW, ...options}), {caller: "client"});
const conditions = (answer) => {
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.receipt.outcome, "deal");
  return answer.body.receipt.members[0].packages.map((item) => (Object.hasOwn(item, "conditions") ? item.conditions : null));
};

test("a label that leaves a rule open gets the rule in the signed receipt; one that settles it gets the receipt it got", async () => {
  assert.deepEqual(conditions(await ask(request({label: "Menu copy"}))), [[RULE], null]);
  assert.deepEqual(conditions(await ask(request({label: "Japanese restaurant menu copy"}))), [[RULE], null]);
  assert.deepEqual(conditions(await ask(request({label: "Menu copy in Japanese"}))), [null, null]);
  // With no label nothing was checked, so every rule of hers about that work goes with it.
  assert.deepEqual(conditions(await ask(request({}, {}))), [[RULE], [TRANSLATES, LEGAL]]);
  // It is under the signature with the rest.
  const {body} = await ask(request({label: "Menu copy"}));
  assert.equal((await verifyReceipt(body, keys.keySet)).ok, true);
  const without = structuredClone(body);
  delete without.receipt.members[0].packages[0].conditions;
  assert.equal((await verifyReceipt(without, keys.keySet)).ok, false);
});

test("a condition the client was shown is signed whatever the label says, once, and changes nothing else", async () => {
  const label = "Menu copy in Japanese";
  const plain = await ask(request({label: label}));
  const given = await ask(request({label: label, conditions: [RULE]}));
  assert.deepEqual(conditions(given), [[RULE], null]);
  assert.deepEqual(conditions(await ask(request({label: "Menu copy", conditions: [RULE]}))), [[RULE], null]);
  assert.deepEqual(conditions(await ask(request({label: label, conditions: []}))), [null, null]);
  assert.deepEqual(conditions(await ask(request({label: label, conditions: null}))), [null, null]);
  const bare = (receipt) => {
    const {id, ...rest} = structuredClone(receipt);
    delete rest.members[0].packages[0].conditions;
    return rest;
  };
  assert.deepEqual(bare(given.body.receipt), bare(plain.body.receipt));
  // The scope the receipt copies is what it was: the rule is the member's, so it stands with their package.
  assert.deepEqual(Object.keys(given.body.receipt.request.scope[0]).sort(), ["follows", "label", "packageId", "size"]);
});

test("a rule that is not the member's, word for word, is refused before anything is counted", async () => {
  const attempts = new MemoryAttemptCounter({limit: 1});
  for (const rule of ["I write copy in Japanese only", "I write copy in English.", LEGAL.toUpperCase()]) {
    const answer = await ask(request({label: "Menu copy in Japanese", conditions: [rule]}), web, {attempts: attempts});
    assert.equal(answer.status, 422, rule);
    assert.deepEqual(answer.body, {error: {
      code: "rule-unknown",
      message: "A condition for the Copywriting package is not one of Aiko's working rules, word for word, on Aiko's site now. Read Aiko's page again.",
      member: "aiko",
      packageId: "copy",
    }}, rule);
  }
  assert.equal((await ask(request({label: "Menu copy in Japanese"}), web, {attempts: attempts})).status, 200);
});

test("conditions are read strictly, by shape, and a message repeats none", async () => {
  const message = "\"conditions\" on copy must list at most 12 of the member's working rules, each once, on one line of at most 200 characters.";
  for (const list of ["x", {}, 3, [3], [""], ["  "], ["two\nlines"], ["x".repeat(201)], [RULE, RULE], Array.from({length: 13}, (_, index) => `Rule ${index}`)]) {
    const answer = await ask(request({label: "Menu copy", conditions: list}));
    assert.deepEqual([answer.status, answer.body.error], [400, {code: "bad-request", message: message}], JSON.stringify(list));
  }
  const left = sceneRequest("2027-01-28", 4500);
  left.scope[3].conditions = [LEGAL];
  assert.deepEqual((await ask(left)).body.error, {code: "bad-request", message: "translation is listed in \"notCovered\", so no member's rule goes with it."});
});

test("a request with the client's conditions is no new question", async () => {
  const attempts = new MemoryAttemptCounter({limit: 1});
  const body = (extra) => {
    const scene = sceneRequest("2027-01-28", 4500, {}, null, "tomas");
    Object.assign(scene.scope[2], extra);
    return scene;
  };
  // A real member with sealed terms, so the questions are counted.
  const counted = await sceneWeb(keys, {aiko: {data: {sample: false}}});
  assert.equal((await ask(body({}), counted, {attempts: attempts})).status, 200);
  assert.equal((await ask(body({conditions: [RULE]}), counted, {attempts: attempts})).status, 200);
  assert.equal((await ask({...body({}), deadline: "2027-01-27"}, counted, {attempts: attempts})).status, 429);
});

test("any member: a rule in plain words that names the language counts, others and unusable ones do not", async () => {
  const rulesOf = async (workingRules) => {
    const own = await sceneWeb(keys);
    const {data} = await sample("aiko");
    const {language, ...copy} = data.packages.find((item) => item.id === "copy");
    Object.assign(data, {workingRules: workingRules, packages: [copy, ...data.packages.filter((item) => item.id === "translation").map(({language: _, ...item}) => item)]});
    delete data.labelRules;
    if (workingRules === undefined) {
      delete data.workingRules;
    }
    await own.publish(SCENE_SITES.aiko, data, null, keys);
    return conditions(await ask(request({label: "Menu copy"}), own));
  };
  const french = "I write copy in French and English only, up to 3 pages.";
  assert.deepEqual(await rulesOf([french, "Two rounds of changes."]), [[french], null]);
  assert.deepEqual(await rulesOf(["I answer emails in English only."]), [null, null]);
  for (const unusable of [undefined, "I write copy in French only.", [3, null], ["I write copy in French only.\nSecond line"], [`I write copy in French only${" and slowly".repeat(20)}.`]]) {
    assert.deepEqual(await rulesOf(unusable), [null, null], JSON.stringify(unusable));
  }
});

test("POST /deal and POST /quote give a member's open rule the same way", async () => {
  const body = (label) => ({
    sellers: [{site: SCENE_SITES.aiko, items: [{id: "copy", size: "standard", ...(label ? {label: label} : {})}]}],
    deadline: "2027-01-28",
    mandate: {budgetCap: {amount: 4500, currency: "USD"}},
  });
  const deps = () => makeDeps(keys, web, {now: SCENE_NOW});
  for (const [label, rules] of [[undefined, [RULE]], ["Menu copy", [RULE]], ["Menu copy in Japanese", undefined]]) {
    const dealt = await deal(body(label), deps(), {caller: "client"});
    assert.equal(dealt.status, 200, JSON.stringify(dealt.body));
    assert.deepEqual(dealt.body.receipt.sellers[0].packages[0].conditions, rules, String(label));
    const quoted = await quoteSellers(body(label), deps(), {caller: "client"});
    assert.deepEqual(quoted.body.sellers[0].packages[0].conditions, rules, String(label));
  }
});

/** Every condition a receipt gives, as [handle, packageId, rule]. */
const signedRules = (receipt) => (receipt.members || receipt.sellers).flatMap((member) => member.packages.flatMap((item) => (item.conditions || []).map((rule) => [member.handle || member.id, item.packageId, rule])));
const OWN_TERMS = "As each member's own terms say.";
const HALF = "50% of each member's amount is paid before work starts.";
const settledAt = async (body, on = web) => {
  const answer = await ask(body, on);
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.receipt.outcome, "deal");
  assert.equal((await verifyReceipt(answer.body, keys.keySet)).ok, true);
  return answer.body.receipt;
};

test("a member's rule on payment is signed whatever the cap and the upfront share the client allows", async () => {
  // Mina, Tomás and Aiko, 21 days out. At $3,800 the price needs half upfront. At $3,877 it does not,
  // and the sheet said only "As each member's own terms say." (QA gate 16, defect 3).
  for (const [cap, upTo, total, text] of [
    [3800, 50, "$3,726", HALF],
    [3800, 100, "$3,726", HALF],
    [3877, 50, "$3,877", OWN_TERMS],
    [3877, 0, "$3,877", OWN_TERMS],
    [5000, 50, "$4,036.50", OWN_TERMS],
  ]) {
    const receipt = await settledAt(sceneRequest("2027-01-25", cap, {upfrontUpToPct: upTo}, null, "tomas"));
    const said = `${cap}, up to ${upTo}%`;
    assert.deepEqual([receipt.total.display, receipt.terms.upfront.text], [total, text], said);
    assert.deepEqual(signedRules(receipt), [["mina", "design", MINA_PAYS]], said);
  }
  // It goes with each package of hers, and a team without her has no such rule.
  const own = {...sceneRequest("2027-01-25", 5000), scope: [{packageId: "design", size: "standard", label: "Landing page design"}, {packageId: "logo", size: "small", label: null}], notCovered: [], team: [{site: SCENE_SITES.mina, packages: ["design", "logo"]}]};
  assert.deepEqual(signedRules(await settledAt(own)), [["mina", "design", MINA_PAYS], ["mina", "logo", MINA_PAYS]]);
  const without = sceneRequest("2027-01-25", 5000, {upfrontUpToPct: 50}, null, "tomas");
  without.team = [{site: SCENE_SITES.tomas, packages: ["design", "frontend"]}, without.team[2]];
  without.deadline = "2027-02-15";
  assert.deepEqual(signedRules(await settledAt(without)), []);
});

test("a rule on payment the client was shown is signed once; another member's, or one changed by a letter, is refused", async () => {
  const body = (packageId, rule) => {
    const scene = sceneRequest("2027-01-25", 3800, {upfrontUpToPct: 50}, null, "tomas");
    scene.scope.find((item) => item.packageId === packageId).conditions = [rule];
    return scene;
  };
  assert.deepEqual(signedRules(await settledAt(body("design", MINA_PAYS))), [["mina", "design", MINA_PAYS]]);
  for (const [packageId, rule, member] of [["design", "I start after 25% is paid upfront.", "mina"], ["design", MINA_PAYS.slice(0, -1), "mina"], ["frontend", MINA_PAYS, "tomas"]]) {
    const {status, body: refused} = await ask(body(packageId, rule));
    assert.deepEqual([status, refused.error.code, refused.error.member, refused.error.packageId], [422, "rule-unknown", member, packageId], rule);
  }
});

/**
 * Mina and a stranger, who gives 9% for a fifth of the money upfront.
 */
async function withStranger(rules, upTo, minPct = 20, given = null) {
  const own = await sceneWeb(keys);
  const {data, terms} = await sample("tomas");
  Object.assign(data, {handle: "noor", name: "Noor Haddad", workingRules: rules});
  await own.publish(SCENE_SITES.tomas, data, {...terms, handle: "noor", floorRate: {...terms.floorRate, amount: 50}, concessions: {upfrontPayment: {minPct: minPct, discountPct: 9}}}, keys);
  const mandate = {budgetCap: {amount: 3140, currency: "USD"}, canGive: {upfrontUpToPct: upTo}};
  const scope = [{packageId: "design", size: "standard", label: "Landing page design"}, {packageId: "frontend", size: "standard", label: "Landing page build", ...(given ? {conditions: given} : {})}];
  const team = [{site: SCENE_SITES.mina, packages: ["design"]}, {site: SCENE_SITES.tomas, packages: ["frontend"]}];
  return {
    settle: () => settledAt({scope: scope, deadline: "2027-01-25", team: team, mandate: mandate}, own),
    deal: async () => {
      const sellers = team.map(({site, packages: [id]}) => ({site: site, items: [{id: id, size: "standard", label: "Landing page"}]}));
      const answer = await deal({sellers: sellers, deadline: "2027-01-25", mandate: {...mandate, canGive: {upfront: {upToPct: upTo}}}}, makeDeps(keys, own, {now: SCENE_NOW}), {caller: "client"});
      assert.equal(answer.status, 200, JSON.stringify(answer.body));
      return answer.body.receipt;
    },
  };
}

test("an agreed share that does not cover a member's rule is said to leave that member's own conditions as they are", async () => {
  const quarter = "25% of each member's amount is paid before work starts.";
  // The arbiter takes the smallest share that gives the price, so 25% can be agreed beside her 50%.
  const receipt = await (await withStranger(["I don't work weekends."], 50)).settle();
  assert.equal(receipt.terms.upfront.text, `${quarter} This does not change Mina's own conditions.`);
  assert.deepEqual(signedRules(receipt), [["mina", "design", MINA_PAYS]]);
  // How much the client allowed is not in it: the same receipt comes for 25% and for 50%.
  assert.deepEqual(await (await withStranger(["I don't work weekends."], 25)).settle(), receipt);
  // Two members whose rules it does not cover are both named, and one whose share is met is not.
  assert.equal((await (await withStranger(["A 30% deposit holds the date."], 50)).settle()).terms.upfront.text, `${quarter} This does not change Mina's and Noor's own conditions.`);
  assert.equal((await (await withStranger(["Invoices are paid within 14 days."], 50)).settle()).terms.upfront.text, `${quarter} This does not change Mina's and Noor's own conditions.`);
  assert.equal((await (await withStranger(["A 25% deposit holds the date."], 50)).settle()).terms.upfront.text, `${quarter} This does not change Mina's own conditions.`);
  assert.equal((await (await withStranger(["Invoices are paid within 14 days."], 50, 50)).settle()).terms.upfront.text, `${HALF} This does not change Noor's own conditions.`);
  assert.equal((await (await withStranger(["A 30% deposit holds the date."], 50, 50)).settle()).terms.upfront.text, HALF);
  const dealt = await (await withStranger(["I don't work weekends."], 50)).deal();
  assert.equal(dealt.terms.upfront.text, "25% of each seller's amount is paid upfront. This does not change Mina's own conditions.");
  assert.deepEqual(signedRules(dealt), [["mina", "design", MINA_PAYS]]);
});

test("beside a rule for some clients or some work only, the sheet does not say that the rule applies", async () => {
  // QA gate 21: "Noor's own condition on payment still holds." was signed beside a job due in five weeks.
  const rule = "Any work due in a week is paid in full upfront.";
  const receipt = await (await withStranger([rule], 50, 50)).settle();
  assert.equal(receipt.terms.upfront.text, `${HALF} This does not change Noor's own conditions.`);
  assert.deepEqual(signedRules(receipt), [["mina", "design", MINA_PAYS], ["noor", "frontend", rule]]);
  const note = (each, pct) => paymentNote([{data: {name: "Noor Haddad", workingRules: [each]}}], pct);
  for (const [each, share] of Object.entries(LIMITED)) {
    for (const pct of [25, 50, 75, 100]) {
      assert.equal(note(each, pct), share !== null && pct >= share ? "" : " This does not change Noor's own conditions.", `${pct}: ${each}`);
    }
  }
  // Whatever was read as a rule on payment, right or wrong, has that sentence or none.
  for (const each of [...QA_PAYMENT, ...PAYMENT, ...QA_WORK, ...WORK]) {
    for (const pct of [25, 50, 75, 100]) {
      assert.ok(["", " This does not change Noor's own conditions."].includes(note(each, pct)), `${pct}: ${each}`);
    }
  }
});

test("a rule that also gives the rounds of revisions, settled with one round: our sentence is on the share alone", async () => {
  // "Noor's own conditions stand as written." would be untrue here: two rounds are written, and one is agreed.
  for (const rule of ROUNDS) {
    const own = await sceneWeb(keys);
    const {data, terms} = await sample("tomas");
    Object.assign(data, {handle: "noor", name: "Noor Haddad", workingRules: [rule]});
    await own.publish(SCENE_SITES.tomas, data, {...terms, handle: "noor", floorRate: {...terms.floorRate, amount: 40}, concessions: {upfrontPayment: {minPct: 20, discountPct: 6}, fewerRevisions: {discountPct: 6}}}, keys);
    const receipt = await settledAt({
      scope: [{packageId: "frontend", size: "standard", label: "Landing page build", conditions: [rule]}],
      deadline: "2027-01-28",
      team: [{site: SCENE_SITES.tomas, packages: ["frontend"]}],
      mandate: {budgetCap: {amount: 1500, currency: "USD"}, canGive: {upfrontUpToPct: 25, oneRevisionRound: true}},
    }, own);
    assert.deepEqual(receipt.terms.changed, ["upfront", "revisions"]);
    assert.equal(receipt.terms.upfront.text, "25% of each member's amount is paid before work starts. This does not change Noor's own conditions.");
    assert.equal(receipt.terms.revisions.text, "One round of revisions.");
    assert.deepEqual(signedRules(receipt), [["noor", "frontend", rule]]);
  }
});

test("a rule about work that has to do with payments is no condition; one an older desk gives as shown is signed as given", async () => {
  // QA gate 20, defect 1: this rule was signed as a condition, with "Noor's own condition on payment still holds."
  const rule = "I don't integrate payments.";
  const receipt = await (await withStranger([rule], 50, 50)).settle();
  assert.equal(receipt.terms.upfront.text, HALF);
  assert.deepEqual(signedRules(receipt), [["mina", "design", MINA_PAYS]]);
  // A desk tab from before still shows it and sends it. It is a rule on the member's page, word for word.
  const given = await (await withStranger([rule], 50, 50, [rule])).settle();
  assert.equal(given.terms.upfront.text, HALF);
  assert.deepEqual(signedRules(given), [["mina", "design", MINA_PAYS], ["noor", "frontend", rule]]);
});
