// A member's own rule that limits what the client gets is signed with the package it is about
// (sellers/member.js, conditionsOf()): when the request's label leaves the rule open, and when the
// request gives it as the client was shown it ("conditions"). What settles a rule is in the member
// sites' own rules module (member-rules.js, openRules()).
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { deal, quoteSellers } from "../src/deal.js";
import { settle } from "../src/settle.js";
import { verifyReceipt } from "../src/verify.js";
import { makeDeps, makeKeys, sample, SCENE_NOW, SCENE_SITES, sceneRequest, sceneWeb } from "./helpers.mjs";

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
