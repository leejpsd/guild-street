// Sealed terms: the envelope opens only for the member, the arbiter key and the public
// data it was sealed with; the generator seals repeatably; the files under sites/ are
// sealed to the key in shared/arbiter-keys.json.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { sealingKeyOf } from "../src/keys.js";
import { checkPrivateTerms, sealablePart } from "../src/private-terms.js";
import { MAX_CIPHERTEXT, openTerms, publicDigest, SEAL_BLOCK, sealedBytes, SealedTermsError, sealTerms } from "../src/sealed-terms.js";
import { base64UrlDecode, base64UrlEncode, canonicalJson } from "../src/verify.js";
import { TermsSealer } from "../../../tools/seal-terms.mjs";
import { makeKeys, ROOT, sample } from "./helpers.mjs";

/**
 * Expect openTerms to refuse with a code.
 *
 * :param promise: The openTerms call.
 * :param code: The SealedTermsError code.
 */
async function refused(promise, code) {
  await assert.rejects(promise, (error) => error instanceof SealedTermsError && error.code === code);
}

test("sealed terms open for the member they were sealed for, and hold exactly the terms", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const envelope = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
  assert.equal(envelope.format, "guild-sealed-terms/1");
  assert.equal(envelope.handle, "mina");
  assert.equal(envelope.kid, keys.sealing.kid);
  assert.equal(envelope.alg, "ECDH-ES-P256+HKDF-SHA256");
  assert.equal(envelope.enc, "A256GCM");
  assert.equal(envelope.publicSha256, await publicDigest(mina.data));
  assert.deepEqual(await openTerms(envelope, {publicData: mina.data, sealing: keys.sealing}), mina.terms);
  // The envelope holds no plaintext: no private key name and no private amount.
  const text = JSON.stringify(envelope);
  for (const needle of ["floorRate", "concessions", "deadlineSlack", "discountPct", "58"]) {
    assert.ok(!text.includes(`"${needle}"`) && !text.includes(`:${needle}`), needle);
  }
  // Each seal makes a fresh ephemeral key, so two seals differ and both open.
  const again = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
  assert.notEqual(again.ciphertext, envelope.ciphertext);
  assert.deepEqual(await openTerms(again, {publicData: mina.data, sealing: keys.sealing}), mina.terms);
});

/**
 * Web Crypto as the sealer had it until 2026-12-22: the terms without the spaces after them.
 */
const UNFILLED = new Proxy(globalThis.crypto.subtle, {
  get: (subtle, name) => (name === "encrypt"
    ? (algorithm, key, bytes) => subtle.encrypt(algorithm, key, new TextEncoder().encode(new TextDecoder().decode(bytes).trimEnd()))
    : subtle[name].bind(subtle)),
});

test("the length of a sealed file tells nothing: not the digits of a limit, not which discounts are sealed", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const offer = {
    format: "guild-arbiter-offer/1", id: "shop", name: "Shop", sample: false, page: "https://shop.example/", currency: "USD", timezone: "UTC",
    terms: ["upfront", "revisions"], items: [{id: "work", label: "Work", price: 2000, maxQuantity: 1}],
  };
  const recipient = sealingKeyOf(keys.keySet);
  const of = async (terms, subtle) => (await sealTerms(terms, {publicData: offer, handle: "shop", recipient, subtle})).ciphertext.length;
  const all = [
    {handle: "shop", floor: {work: 9}, concessions: {}},
    {handle: "shop", floor: {work: 1234.56}, concessions: {}},
    {handle: "shop", floor: {work: 1900}, concessions: {upfront: {minPct: 50, discountPct: 10}, revisions: {discountPct: 5}}},
  ];
  // As it was: three files, three lengths.
  assert.equal(new Set(await Promise.all(all.map((terms) => of(terms, UNFILLED)))).size, 3);
  const lengths = [...await Promise.all(all.map((terms) => of(terms))), (await sealTerms(mina.terms, {publicData: mina.data, recipient})).ciphertext.length];
  // One block and the tag, in base64url: the same for an offer and a member.
  assert.deepEqual([...new Set(lengths)], [Math.ceil(((SEAL_BLOCK + 16) * 4) / 3)]);
  assert.equal(sealedBytes(all[0]).length, SEAL_BLOCK);
});

test("terms longer than a block take whole blocks, and stay under what the arbiter opens", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const most = Math.floor((MAX_CIPHERTEXT * 3) / 4) - 16;
  for (const [length, filled] of [[SEAL_BLOCK, SEAL_BLOCK], [SEAL_BLOCK + 1, 2 * SEAL_BLOCK], [most - 20, most], [most, most]]) {
    const terms = {text: "a".repeat(length - canonicalJson({text: ""}).length)};
    assert.equal(sealedBytes(terms).length, filled, String(length));
    const envelope = await sealTerms(terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
    assert.deepEqual(await openTerms(envelope, {publicData: mina.data, sealing: keys.sealing}), terms);
  }
  // Characters of more than one byte count by their bytes.
  assert.equal(sealedBytes({text: "é".repeat(SEAL_BLOCK / 2)}).length, 2 * SEAL_BLOCK);
});

test("a file sealed before the filling still opens, and the filled one is still that JSON", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const old = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet), subtle: UNFILLED});
  assert.equal(base64UrlDecode(old.ciphertext).length, new TextEncoder().encode(canonicalJson(mina.terms)).length + 16);
  assert.deepEqual(await openTerms(old, {publicData: mina.data, sealing: keys.sealing}), mina.terms);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(sealedBytes(mina.terms))), mina.terms);
});

test("the build's repeatable key depends on the filling, so an old and a new file never share a key and nonce", async () => {
  const data = JSON.parse(await readFile(new URL("members/data/mina.json", ROOT), "utf8"));
  const built = JSON.parse(await TermsSealer.sealedFile(data));
  const terms = await TermsSealer.readPrivate(data);
  const context = {format: built.format, kid: built.kid, publicSha256: built.publicSha256, terms: sealablePart(terms)};
  // The key of a file built before 2026-12-22 for the same terms.
  const before = TermsSealer.ephemeralKey(terms.sealSecret, canonicalJson(context));
  const now = TermsSealer.ephemeralKey(terms.sealSecret, canonicalJson({...context, block: SEAL_BLOCK}));
  assert.notEqual(built.epk.x, before.x);
  assert.equal(built.epk.x, now.x);
});

test("one member's sealed terms are refused when presented for another", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const tomas = await sample("tomas");
  const envelope = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
  // As published: it says it is Mina's.
  await refused(openTerms(envelope, {publicData: tomas.data, sealing: keys.sealing}), "wrong-handle");
  // With the handle changed: the public digest is still Mina's.
  const renamed = Object.assign({}, envelope, {handle: "tomas"});
  await refused(openTerms(renamed, {publicData: tomas.data, sealing: keys.sealing}), "stale");
  // With the handle and the digest changed to Tomás's: the ciphertext is bound to Mina.
  const forged = Object.assign({}, renamed, {publicSha256: await publicDigest(tomas.data)});
  await refused(openTerms(forged, {publicData: tomas.data, sealing: keys.sealing}), "cannot-open");
});

test("sealed terms do not open next to changed public data, or when changed themselves", async () => {
  const keys = await makeKeys();
  const mina = await sample("mina");
  const envelope = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
  // Re-hosted next to another public rate, to probe the minimum with other numbers.
  const repriced = Object.assign({}, mina.data, {rate: {amount: 500, currency: "USD", per: "hour"}});
  await refused(openTerms(envelope, {publicData: repriced, sealing: keys.sealing}), "stale");
  // One bit of the ciphertext flipped.
  const bytes = base64UrlDecode(envelope.ciphertext);
  bytes[3] ^= 1;
  await refused(openTerms(Object.assign({}, envelope, {ciphertext: base64UrlEncode(bytes)}), {publicData: mina.data, sealing: keys.sealing}), "cannot-open");
  // Another ephemeral public key.
  const other = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(keys.keySet)});
  await refused(openTerms(Object.assign({}, envelope, {epk: other.epk}), {publicData: mina.data, sealing: keys.sealing}), "cannot-open");
  // Not an envelope.
  await refused(openTerms({format: "something else"}, {publicData: mina.data, sealing: keys.sealing}), "format");
  await refused(openTerms(Object.assign({}, envelope, {alg: "none"}), {publicData: mina.data, sealing: keys.sealing}), "format");
});

test("terms sealed to another arbiter's key are recognised, not opened", async () => {
  const ours = await makeKeys();
  const theirs = await makeKeys();
  const mina = await sample("mina");
  const envelope = await sealTerms(mina.terms, {publicData: mina.data, recipient: sealingKeyOf(theirs.keySet)});
  await refused(openTerms(envelope, {publicData: mina.data, sealing: ours.sealing}), "other-key");
  // Even with our kid written on it, our key cannot open it.
  await refused(openTerms(Object.assign({}, envelope, {kid: ours.sealing.kid}), {publicData: mina.data, sealing: ours.sealing}), "cannot-open");
});

test("private terms are checked, and the messages never repeat a value", () => {
  const good = {
    handle: "sam",
    floorRate: {amount: 41.5, currency: "USD", per: "hour"},
    concessions: {
      deadlineSlack: {minDays: 7, discountPct: 10},
      upfrontPayment: {minPct: 50, discountPct: 5},
      fewerRevisions: {discountPct: 5},
      portfolioUse: {discountPct: 5},
    },
    sealSecret: "A".repeat(43),
  };
  assert.deepEqual(checkPrivateTerms(good, {handle: "sam", currency: "USD", sealSecret: "required"}), []);
  // What the arbiter opens never holds the seal secret.
  assert.equal(checkPrivateTerms(good, {handle: "sam", currency: "USD", sealSecret: "forbidden"}).length, 1);
  assert.deepEqual(checkPrivateTerms(sealablePart(good), {handle: "sam", currency: "USD", sealSecret: "forbidden"}), []);
  const cases = [
    [{handle: "tom"}, "\"handle\" must be \"sam\"."],
    [{floorRate: {amount: 41.555, currency: "USD", per: "hour"}}, "\"floorRate.amount\" must be a positive amount with at most two decimals."],
    [{floorRate: {amount: 41, currency: "EUR", per: "hour"}}, "\"floorRate.currency\" must be the public rate's currency."],
    [{concessions: {bribe: {discountPct: 5}}}, "\"concessions.bribe\" is not a kind of concession. Use deadlineSlack, upfrontPayment, fewerRevisions, portfolioUse."],
    [{concessions: {portfolioUse: {discountPct: 60}}}, "\"concessions.portfolioUse.discountPct\" must be a whole number from 1 to 50."],
    [{concessions: {deadlineSlack: {discountPct: 5}}}, "\"concessions.deadlineSlack.minDays\" must be a whole number from 1 to 90."],
    [{extra: true}, "unknown field \"extra\"."],
  ];
  for (const [change, problem] of cases) {
    const problems = checkPrivateTerms(Object.assign({}, good, change), {handle: "sam", currency: "USD", sealSecret: "required"});
    assert.deepEqual(problems, [problem], JSON.stringify(change));
  }
  const greedy = Object.assign({}, good, {concessions: {
    deadlineSlack: {minDays: 1, discountPct: 50},
    portfolioUse: {discountPct: 45},
  }});
  assert.deepEqual(checkPrivateTerms(greedy, {handle: "sam", currency: "USD", sealSecret: "required"}), ["the discounts must add up to at most 90%."]);
});

test("the generator seals repeatably, and any change to the terms or the data changes the file", async () => {
  const mina = await sample("mina");
  const first = await TermsSealer.sealedFile(mina.data);
  assert.equal(await TermsSealer.sealedFile(mina.data), first);
  // The derived ephemeral key depends on the content and the member's secret.
  const secret = base64UrlEncode(new Uint8Array(32).fill(7));
  const a = TermsSealer.ephemeralKey(secret, "{\"terms\":1}");
  assert.deepEqual(TermsSealer.ephemeralKey(secret, "{\"terms\":1}"), a);
  assert.notDeepEqual(TermsSealer.ephemeralKey(secret, "{\"terms\":2}"), a);
  assert.notDeepEqual(TermsSealer.ephemeralKey(base64UrlEncode(new Uint8Array(32).fill(8)), "{\"terms\":1}"), a);
  // Public data that changes gives a new file: the terms stay bound to the data.
  const moved = Object.assign({}, mina.data, {headline: "Brand design"});
  assert.notEqual(await TermsSealer.sealedFile(moved), first);
});

test("each sample site's sealed terms are addressed to the arbiter key in shared/ and bound to its own data", async () => {
  const keySet = JSON.parse(await readFile(new URL("shared/arbiter-keys.json", ROOT), "utf8"));
  const recipient = sealingKeyOf(keySet);
  assert.ok(recipient, "shared/arbiter-keys.json has a sealing key");
  for (const handle of ["mina", "tomas"]) {
    const site = new URL(`sites/members/${handle}/`, ROOT);
    const published = JSON.parse(await readFile(new URL("member.json", site), "utf8"));
    const own = JSON.parse(await readFile(new URL(`members/data/${handle}.json`, ROOT), "utf8"));
    assert.deepEqual(published, own);
    const envelope = JSON.parse(await readFile(new URL("sealed-terms.json", site), "utf8"));
    assert.equal(envelope.handle, handle);
    assert.equal(envelope.kid, recipient.kid);
    assert.equal(envelope.publicSha256, await publicDigest(own));
    assert.equal(`${JSON.stringify(envelope, null, 2)}\n`, await TermsSealer.sealedFile(own));
  }
});

test("with the local development keys, each sample site's sealed terms open to its private file", async (t) => {
  let keys;
  try {
    const { loadArbiterKeys } = await import("../src/node-keys.mjs");
    keys = (await loadArbiterKeys({})).keys;
  } catch (error) {
    t.skip("No development keys on this machine (npm run keys:arbiter makes them).");
    return;
  }
  const keySet = JSON.parse(await readFile(new URL("shared/arbiter-keys.json", ROOT), "utf8"));
  if (sealingKeyOf(keySet).kid !== keys.sealing.kid) {
    t.skip("The development keys here are not the ones shared/arbiter-keys.json names.");
    return;
  }
  for (const handle of ["mina", "tomas"]) {
    const person = await sample(handle);
    const envelope = JSON.parse(await readFile(new URL(`sites/members/${handle}/sealed-terms.json`, ROOT), "utf8"));
    assert.deepEqual(await openTerms(envelope, {publicData: person.data, sealing: keys.sealing}), person.terms);
  }
});
