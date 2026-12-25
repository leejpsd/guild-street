// Receipts: a good one passes offline verification with the published key; a changed one,
// a wrong key or a broken signature fails. verify.js is the same file a browser would use.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { deal } from "../src/deal.js";
import { receiptId, signReceipt } from "../src/receipt.js";
import { settle } from "../src/settle.js";
import { base64UrlDecode, base64UrlEncode, canonicalJson, DEAL_RECEIPT_FORMAT, RECEIPT_FORMAT, RECEIPT_FORMATS, verifyReceipt } from "../src/verify.js";
import { exampleDeal, makeDeps, makeKeys, SCENE_NOW, sceneRequest, sceneWeb, sampleWeb, sellerWeb, teamRequest } from "./helpers.mjs";

test("canonical JSON sorts keys at every depth and has no whitespace", () => {
  assert.equal(canonicalJson({b: 1, a: [true, null, {d: "x", c: 2.5}]}), "{\"a\":[true,null,{\"c\":2.5,\"d\":\"x\"}],\"b\":1}");
  assert.equal(canonicalJson({"é": 1, "e": 2, "Z": 3}), "{\"Z\":3,\"e\":2,\"é\":1}");
  assert.equal(canonicalJson("Tomás \"quoted\""), "\"Tomás \\\"quoted\\\"\"");
  assert.throws(() => canonicalJson({a: undefined}), TypeError);
  assert.throws(() => canonicalJson(Number.NaN), TypeError);
  // Key order in the input does not matter.
  assert.equal(canonicalJson({x: 1, y: {b: 2, a: 1}}), canonicalJson({y: {a: 1, b: 2}, x: 1}));
});

test("base64url round-trips and refuses other text", () => {
  for (const length of [0, 1, 2, 3, 31, 32, 33, 64]) {
    const bytes = Uint8Array.from({length: length}, (_, index) => (index * 37 + 250) % 256);
    assert.deepEqual(base64UrlDecode(base64UrlEncode(bytes)), bytes);
  }
  assert.throws(() => base64UrlDecode("ab+c"), TypeError);
  assert.throws(() => base64UrlDecode("abc="), TypeError);
});

test("a real receipt passes offline, and every kind of change makes it fail", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const signed = (await settle(teamRequest("2026-12-31", 3000, {extraDays: 14, upfrontUpToPct: 50}), makeDeps(keys, web))).body;
  assert.equal(signed.receipt.outcome, "deal");
  // It passes with the published key set, with a list, and with the one key.
  assert.deepEqual(await verifyReceipt(signed, keys.keySet), {ok: true, receipt: signed.receipt});
  assert.equal((await verifyReceipt(signed, keys.keySet.keys)).ok, true);
  assert.equal((await verifyReceipt(signed, keys.keySet.keys[1])).ok, true);
  // It survives a trip through JSON text, with every object's keys in reverse order.
  const reversed = (value) => {
    if (Array.isArray(value)) {
      return value.map(reversed);
    }
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reversed(value[key])]));
    }
    return value;
  };
  const shuffled = JSON.parse(JSON.stringify(reversed(signed)));
  assert.notEqual(JSON.stringify(shuffled.receipt), JSON.stringify(signed.receipt));
  assert.equal((await verifyReceipt(shuffled, keys.keySet)).ok, true);
  // A changed amount, total, term, outcome or member fails.
  const tamper = [
    (r) => { r.members[0].amount.cents += 1; },
    (r) => { r.members[1].amount.display = "$1.00"; },
    (r) => { r.total.cents = 1; },
    (r) => { r.terms.upfront.pct = 25; },
    (r) => { r.outcome = "no-deal"; },
    (r) => { r.members.reverse(); },
    (r) => { r.note = "This is a contract."; },
    (r) => { r.extra = true; },
  ];
  for (const change of tamper) {
    const copy = structuredClone(signed);
    change(copy.receipt);
    const result = await verifyReceipt(copy, keys.keySet);
    assert.equal(result.ok, false, change.toString());
    assert.match(result.reason, /does not match/);
  }
  // A broken signature, another key, or a wrong algorithm fails.
  const bytes = base64UrlDecode(signed.signature.value);
  bytes[10] ^= 1;
  assert.equal((await verifyReceipt(Object.assign({}, signed, {signature: Object.assign({}, signed.signature, {value: base64UrlEncode(bytes)})}), keys.keySet)).ok, false);
  const other = await makeKeys();
  assert.equal((await verifyReceipt(signed, other.keySet)).reason, "No key in the key set matches the signature's kid.");
  const resigned = await signReceipt(signed.receipt, other.signing);
  assert.equal((await verifyReceipt(Object.assign({}, resigned, {signature: Object.assign({}, resigned.signature, {kid: keys.signing.kid})}), keys.keySet)).ok, false);
  assert.equal((await verifyReceipt(Object.assign({}, signed, {signature: Object.assign({}, signed.signature, {alg: "none"})}), keys.keySet)).ok, false);
  assert.equal((await verifyReceipt({receipt: signed.receipt}, keys.keySet)).ok, false);
  // The sealing key in the set never verifies a signature.
  assert.equal((await verifyReceipt(Object.assign({}, signed, {signature: Object.assign({}, signed.signature, {kid: keys.sealing.kid})}), keys.keySet)).ok, false);
});

test("the result holds a copy of what was signed: a change made during the check does not reach it", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const signed = (await settle(teamRequest("2026-12-31", 3000, {extraDays: 14, upfrontUpToPct: 50}), makeDeps(keys, web))).body;
  const original = structuredClone(signed.receipt);
  const pages = [await import("../../../sites/desk/js/verify-receipt.js"), await import("../../../sites/arbiter/js/verify.js"), await import("../../../sites/arbiter/examples/verify.js")];
  for (const { verifyReceipt: check } of [{ verifyReceipt }, ...pages]) {
    const mine = structuredClone(signed);
    const pending = check(mine, keys.keySet);
    // After the call, before the promise resolves (issue 1, FR-01).
    mine.receipt.total.cents = 1;
    mine.receipt.members[0].amount.display = "$1.00";
    const result = await pending;
    assert.equal(result.ok, true);
    assert.deepEqual(result.receipt, original);
    assert.notEqual(result.receipt, mine.receipt);
    // And after it, at any depth.
    mine.receipt.members.length = 0;
    assert.deepEqual(result.receipt, original);
    // The changed receipt itself does not pass.
    assert.equal((await check(mine, keys.keySet)).ok, false);
  }
});

test("a no-deal answer is signed too, and its id is the hash of its content", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const signed = (await settle(teamRequest("2026-12-31", 2500), makeDeps(keys, web))).body;
  assert.equal(signed.receipt.outcome, "no-deal");
  assert.equal((await verifyReceipt(signed, keys.keySet)).ok, true);
  const withoutId = Object.assign({}, signed.receipt);
  delete withoutId.id;
  assert.equal(await receiptId(withoutId), signed.receipt.id);
});

test("version 3 receipts: the order, what is not covered, the requested deadline and the discount are signed; versions 1 and 2 still verify, and /4 is checked too", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  // The tight-budget scene (settle.test.mjs): Tomás on the front end, $3,800, 10% off.
  const signed = (await settle(sceneRequest("2027-01-25", 3800, {upfrontUpToPct: 50}, null, "tomas"), makeDeps(keys, web, {now: SCENE_NOW}))).body;
  assert.equal(RECEIPT_FORMAT, "guild-arbiter-receipt/3");
  assert.deepEqual(RECEIPT_FORMATS, ["guild-arbiter-receipt/1", "guild-arbiter-receipt/2", "guild-arbiter-receipt/3", "guild-arbiter-receipt/4"]);
  assert.equal(signed.receipt.format, RECEIPT_FORMAT);
  assert.equal(signed.receipt.discount.pct, 10);
  assert.equal((await verifyReceipt(signed, keys.keySet)).ok, true);
  const tamper = [
    (r) => { r.members[1].packages[0].waitsFor = [{packageId: "design", because: ["request"]}]; },
    (r) => { r.members[1].packages[0].start.date = "2027-01-05"; },
    (r) => { r.notCovered = []; },
    (r) => { r.notCovered[0].label = "Landing page build"; },
    (r) => { r.request.notCovered = []; },
    (r) => { r.request.scope[1].follows = "design"; },
    (r) => { r.terms.deadline.requested.date = "2027-01-21"; },
    (r) => { r.publicTotal.cents += 1; },
    (r) => { r.discount.pct = 20; },
    (r) => { r.discount.text = r.discount.text.replace("10%", "20%"); },
    (r) => { r.basis = "budget-shared"; },
  ];
  for (const change of tamper) {
    const copy = structuredClone(signed);
    change(copy.receipt);
    assert.equal((await verifyReceipt(copy, keys.keySet)).ok, false, change.toString());
  }
  // Version 1 and 2 receipts, as the arbiter signed them before version 3, still verify.
  for (const version of ["1", "2"]) {
    const old = structuredClone(signed.receipt);
    old.format = `guild-arbiter-receipt/${version}`;
    old.rulesVersion = version;
    delete old.discount;
    delete old.id;
    old.id = await receiptId(old);
    assert.equal((await verifyReceipt(await signReceipt(old, keys.signing), keys.keySet)).ok, true, version);
  }
  // Any other format is refused before the signature is checked.
  const other = Object.assign(structuredClone(signed.receipt), {format: "guild-arbiter-receipt/5"});
  assert.deepEqual(await verifyReceipt(await signReceipt(other, keys.signing), keys.keySet), {
    ok: false,
    reason: "The receipt must be guild-arbiter-receipt/1 or guild-arbiter-receipt/2 or guild-arbiter-receipt/3 or guild-arbiter-receipt/4.",
  });
});

test("a /3 receipt with a nonce passes every copy of the check: the format did not change, so a copy taken before /settle had one passes it too", async () => {
  const keys = await makeKeys();
  const web = await sceneWeb(keys);
  const nonce = "5vQ0mWc8TtK1yHn2dRzX4A";
  const signed = (await settle({...sceneRequest("2027-01-14", 4500, {extraDays: 7}), nonce: nonce}, makeDeps(keys, web, {now: SCENE_NOW}))).body;
  assert.equal(signed.receipt.request.nonce, nonce);
  assert.equal(signed.receipt.format, "guild-arbiter-receipt/3");
  for (const file of ["../src/verify.js", "../../../sites/desk/js/verify-receipt.js", "../../../sites/arbiter/js/verify.js", "../../../sites/arbiter/examples/verify.js"]) {
    const { verifyReceipt: check } = await import(file);
    assert.equal((await check(signed, keys.keySet)).ok, true, file);
    for (const change of [(r) => { r.request.nonce = "someone-elses"; }, (r) => { delete r.request.nonce; }]) {
      const copy = structuredClone(signed);
      change(copy.receipt);
      assert.equal((await check(copy, keys.keySet)).ok, false, file);
    }
  }
});

test("version 4 receipts (POST /deal) pass offline with verify.js, and every kind of change makes them fail", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const signed = (await deal(exampleDeal(305, {upfront: {upToPct: 100}}, {nonce: "Zt3c0rV9mQ1x"}), makeDeps(keys, web))).body;
  assert.equal(DEAL_RECEIPT_FORMAT, "guild-arbiter-receipt/4");
  assert.equal(signed.receipt.format, DEAL_RECEIPT_FORMAT);
  assert.deepEqual(await verifyReceipt(signed, keys.keySet), {ok: true, receipt: signed.receipt});
  // Through JSON text, with the keys of every object in reverse order.
  const reversed = (value) => {
    if (Array.isArray(value)) {
      return value.map(reversed);
    }
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reversed(value[key])]));
    }
    return value;
  };
  assert.equal((await verifyReceipt(JSON.parse(JSON.stringify(reversed(signed))), keys.keySet)).ok, true);
  const tamper = [
    (r) => { r.request.nonce = "someone-elses"; },
    (r) => { r.request.sellers[0].items[0].quantity = 1; },
    (r) => { r.sellers[0].amount.cents -= 1; },
    (r) => { r.sellers[1].items[0].unitPrice.display = "€1"; },
    (r) => { r.sellers[0].sample = false; },
    (r) => { r.terms.upfront.appliesTo = ["lantern-walks"]; },
    (r) => { r.terms.nonRefundable.changed = true; },
    (r) => { r.total.cents = 1; },
    (r) => { r.discount.pct = 17.5; },
    (r) => { r.issuer = "https://other-arbiter.example/"; },
    (r) => { r.format = "guild-arbiter-receipt/3"; },
  ];
  for (const change of tamper) {
    const copy = structuredClone(signed);
    change(copy.receipt);
    assert.equal((await verifyReceipt(copy, keys.keySet)).ok, false, change.toString());
  }
  // The id is the hash of the receipt without it, as for /3.
  const withoutId = Object.assign({}, signed.receipt);
  delete withoutId.id;
  assert.equal(await receiptId(withoutId), signed.receipt.id);
  // A no-deal /4 is signed too.
  const none = (await deal(exampleDeal(200), makeDeps(keys, web))).body;
  assert.equal(none.receipt.outcome, "no-deal");
  assert.equal((await verifyReceipt(none, keys.keySet)).ok, true);
  // Another key does not verify it.
  assert.equal((await verifyReceipt(signed, (await makeKeys()).keySet)).ok, false);
});

test("a receipt signed with the sentence the arbiter used before still verifies, word for word, here and in both pages' copies", async () => {
  const { readFile } = await import("node:fs/promises");
  const old = JSON.parse(await readFile(new URL("./fixtures/receipts-old-sentence.json", import.meta.url), "utf8"));
  const pages = [await import("../../../sites/desk/js/verify-receipt.js"), await import("../../../sites/arbiter/js/verify.js")];
  const keys = await makeKeys();
  assert.equal(Object.keys(old).length, 3);
  for (const [name, canonical] of Object.entries(old)) {
    const receipt = JSON.parse(canonical);
    assert.match(receipt.discount.text, /accepts nothing below/, name);
    const signed = await signReceipt(receipt, keys.signing);
    assert.equal(canonicalJson(signed.receipt), canonical, name);
    for (const { verifyReceipt: check } of [{ verifyReceipt }, ...pages]) {
      assert.equal((await check(signed, keys.keySet)).ok, true, name);
      // Its sentence is signed too: today's words in yesterday's receipt do not pass.
      const reworded = structuredClone(signed);
      reworded.receipt.discount.text = "At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price.";
      assert.equal((await check(reworded, keys.keySet)).ok, false, name);
    }
  }
});

test("the desk runs the arbiter's own files: generated copies of verify.js and schedule.js, with no imports", async () => {
  const { readFile } = await import("node:fs/promises");
  const { SharedTables } = await import("../../../tools/gen-shared.mjs");
  const root = new URL("../../../", import.meta.url);
  for (const [source, copy] of [["services/arbiter/src/verify.js", "sites/desk/js/verify-receipt.js"], ["services/arbiter/src/schedule.js", "sites/desk/js/team-schedule.js"]]) {
    const original = await readFile(new URL(source, root), "utf8");
    const generated = await readFile(new URL(copy, root), "utf8");
    assert.equal(SharedTables.hasImports(original), false, source);
    assert.ok(generated.startsWith(`// Generated by tools/gen-shared.mjs from ${source}. Do not edit:`), copy);
    assert.ok(generated.endsWith(`\n\n${original}`), `${copy} is not ${source} as it is now: run node tools/gen-shared.mjs.`);
  }
  // The copy checks a receipt exactly as the arbiter's module does.
  const desk = await import("../../../sites/desk/js/verify-receipt.js");
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const signed = (await settle(teamRequest("2026-12-31", 4000), makeDeps(keys, web))).body;
  assert.deepEqual(await desk.verifyReceipt(signed, keys.keySet), await verifyReceipt(signed, keys.keySet));
  assert.equal(desk.RECEIPT_FORMAT, RECEIPT_FORMAT);
  assert.equal(SharedTables.hasImports("import { a } from \"./a.js\";"), true);
  assert.equal(SharedTables.hasImports("export * from \"./a.js\";"), true);
  assert.equal(SharedTables.hasImports("const a = await import(\"./a.js\");"), true);
  assert.equal(SharedTables.hasImports("// import x, in a comment\nexport const a = 1;"), false);
});
