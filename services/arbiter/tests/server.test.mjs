// The HTTP adapter: the endpoints, CORS for pages on other origins, the per-address limits,
// and the errors. The member sites come from memory; the server listens on 127.0.0.1 with
// a free port and is closed after each test.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createArbiterHandler, originForLog } from "../server.mjs";
import { callerNetwork } from "../src/address-guard.mjs";
import { MemoryAttemptCounter } from "../src/attempts.js";
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_HOURS,
  CALLER_LIMIT,
  GLOBAL_LIMIT,
  HOST_FETCH_LIMIT,
  HOST_FETCH_WINDOW_SECONDS,
  LOOKUP_LIMIT,
  REFUSED_LIMIT,
  SELLER_LIMIT,
  SELLER_WINDOW_HOURS,
} from "../src/policy.js";
import { settle } from "../src/settle.js";
import { verifyReceipt } from "../src/verify.js";
import { exampleDeal, HARBOR, makeDeps, makeKeys, NOW, sampleWeb, sellerWeb, teamRequest } from "./helpers.mjs";

/**
 * Start the arbiter on a free port.
 *
 * :param t: The test context; the server closes after the test.
 * :param options: {callerLimit, refusedLimit, lookupLimit, globalLimit, sellerLimit, log,
 *   realSellers, attemptLimit}. attemptLimit: the limit on different questions (the
 *   helpers' counter allows 1,000).
 *   The defaults are the policy's. log: a list the request log lines are added to.
 * :return: {base, keys}.
 */
async function start(t, options = {}) {
  const keys = await makeKeys();
  // options.realSellers: the two members and the two sellers with "sample": false, for the
  // limits on different questions, which count only real sellers sealed to this arbiter
  // (core.js, guardedSeller); all four publish sealed terms.
  const real = {data: {sample: false}};
  const {web} = await sampleWeb(keys, options.realSellers ? {mina: real, tomas: real} : {});
  // The two sample sellers of the worked example, on the same fake web.
  const sellers = await sellerWeb(keys, options.realSellers ? {"harbor-inn": {offer: {sample: false}}, "lantern-walks": {offer: {sample: false}}} : {});
  for (const [address, file] of sellers.web.files) {
    web.files.set(address, file);
  }
  const deps = Object.assign(makeDeps(keys, web), {
    callerAttempts: new MemoryAttemptCounter({limit: options.callerLimit || CALLER_LIMIT, windowMs: 3600000}),
  });
  if (options.refusedLimit) {
    deps.refusedAttempts = new MemoryAttemptCounter({limit: options.refusedLimit, windowMs: 3600000});
  }
  if (options.lookupLimit) {
    deps.lookupAttempts = new MemoryAttemptCounter({limit: options.lookupLimit, windowMs: 3600000});
  }
  if (options.globalLimit) {
    deps.globalAttempts = new MemoryAttemptCounter({limit: options.globalLimit, windowMs: 3600000});
  }
  if (options.sellerLimit) {
    deps.sellerAttempts = new MemoryAttemptCounter({limit: options.sellerLimit, windowMs: 24 * 3600000});
  }
  if (options.attemptLimit) {
    deps.attempts = new MemoryAttemptCounter({limit: options.attemptLimit, windowMs: ATTEMPT_WINDOW_HOURS * 3600000});
  }
  const server = http.createServer(createArbiterHandler(deps));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  // Keep the adapter's one-line request log out of the test output.
  const log = console.log;
  console.log = (line) => {
    if (options.log) {
      options.log.push(String(line));
    }
  };
  t.after(() => {
    console.log = log;
  });
  return {base: `http://127.0.0.1:${server.address().port}`, keys: keys};
}

/**
 * Send a JSON body.
 *
 * :param url: The address.
 * :param body: The body, an object or text.
 * :return: The response.
 */
function post(url, body) {
  return fetch(url, {
    method: "POST",
    headers: {"Content-Type": "application/json", "Origin": "http://127.0.0.1:8080"},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("the endpoints answer, with CORS for pages on any origin", async (t) => {
  const {base, keys} = await start(t);
  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  assert.equal(index.headers.get("access-control-allow-origin"), "*");
  const about = await index.json();
  assert.deepEqual(Object.keys(about.endpoints), ["keys", "rules", "deal", "quote", "checkSeller", "settle", "verify"]);
  assert.deepEqual(about.rulesVersions, {deal: "4", settle: "3"});
  // A browser's preflight for a JSON POST.
  const preflight = await fetch(`${base}/settle`, {
    method: "OPTIONS",
    headers: {"Origin": "http://127.0.0.1:8080", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"},
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
  assert.match(preflight.headers.get("access-control-allow-headers"), /Content-Type/i);
  // The public keys.
  const keySet = await (await fetch(`${base}/keys`)).json();
  assert.deepEqual(keySet, keys.keySet);
  assert.deepEqual(keySet.keys.map((key) => [key.use, key.alg]), [["enc", "ECDH-ES-P256+HKDF-SHA256+A256GCM"], ["sig", "ES256"]]);
  for (const key of keySet.keys) {
    assert.equal(Object.hasOwn(key, "d"), false);
  }
  // The rules in plain words.
  const rules = await fetch(`${base}/rules`);
  assert.match(rules.headers.get("content-type"), /^text\/plain/);
  const text = await rules.text();
  for (const heading of ["WHAT IT READS", "HOW IT DECIDES", "WHY HALFWAY", "WHAT EACH SIDE CAN LEARN", "WHAT IT NEVER RETURNS", "LIMITS", "THE RECEIPT", "TRUST"]) {
    assert.ok(text.includes(heading), heading);
  }
  assert.match(text, /version 3\)/);
  assert.match(text, /\(version 4; Guild Street teams: version 3\)/);
  for (const heading of ["THE TERMS", "WHEN EACH PART IS READY", "QUOTES AND SELLER CHECKS", "GUILD STREET TEAMS (POST /settle, rules version 3)"]) {
    assert.ok(text.includes(heading), heading);
  }
  assert.match(text, /nonRefundable: payment is not refundable once made/);
  assert.match(text, /ports 80 and 443/);
  assert.match(text, /steps of 7 days/);
  assert.match(text, /25%, 50%, 75%, 100%/);
  // The price step, from the same constant the code uses, and the bands it leaves.
  assert.match(text, /the step of 2\.5% nearest the point halfway/);
  assert.match(text, /within two steps \(5% of\s+the public total\)/);
  assert.match(text, /Myerson and Satterthwaite, 1983/);
  // What a receipt states of a limit, with its one exception, here and at GET /api.
  const states = "No receipt states either side's limit, except the budget when no 2.5% step fits.";
  assert.ok(text.replace(/\s+/g, " ").includes(states));
  assert.ok((await (await fetch(`${base}/api`)).json()).about.includes(states));
  // It states what a seller's files say and what follows, not what a person would accept.
  assert.doesNotMatch(text, /\baccept/i);
});

test("POST /settle answers with a receipt that verifies with GET /keys, and POST /verify agrees", async (t) => {
  const {base} = await start(t);
  const response = await post(`${base}/settle`, teamRequest("2026-12-31", 3000, {extraDays: 14, upfrontUpToPct: 50}));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const signed = await response.json();
  assert.equal(signed.receipt.outcome, "deal");
  const keySet = await (await fetch(`${base}/keys`)).json();
  assert.equal((await verifyReceipt(signed, keySet)).ok, true);
  assert.deepEqual(await (await post(`${base}/verify`, signed)).json(), {ok: true, id: signed.receipt.id});
  signed.receipt.total.cents -= 100;
  const changed = await (await post(`${base}/verify`, signed)).json();
  assert.equal(changed.ok, false);
  assert.deepEqual(Object.keys(changed), ["ok", "reason"]);
});

test("POST /verify names the receipt it checked, also when the body has a field twice", async (t) => {
  const {base} = await start(t);
  const [first, second] = await Promise.all([3000, 4000].map(async (cap) =>
    (await post(`${base}/settle`, teamRequest("2026-12-31", cap, {extraDays: 14, upfrontUpToPct: 50}))).json()));
  assert.notEqual(first.receipt.id, second.receipt.id);
  // The answer to one raw body, which JSON.stringify could not write.
  const verify = async (text) => (await fetch(`${base}/verify`, {method: "POST", headers: {"Content-Type": "application/json"}, body: text})).json();
  // Another total before the genuine one: the last field counts, so the genuine receipt is
  // what was checked.
  const receipt = JSON.stringify(first.receipt);
  const signature = JSON.stringify(first.signature);
  const before = `{"receipt":{"total":{"cents":1},${receipt.slice(1)},"signature":${signature}}`;
  assert.deepEqual(await verify(before), {ok: true, id: first.receipt.id});
  // After the genuine one, the other total is what was checked, and it fails.
  const after = `{"receipt":${receipt.slice(0, -1)},"total":{"cents":1}},"signature":${signature}}`;
  assert.equal((await verify(after)).ok, false);
  // Two whole receipts: the id says which one the answer is about.
  const both = `{"receipt":${JSON.stringify(second.receipt)},"receipt":${receipt},"signature":${signature}}`;
  assert.deepEqual(await verify(both), {ok: true, id: first.receipt.id});
});

test("errors: bad JSON, too large, wrong method, unknown path, and the per-address limit", async (t) => {
  const {base} = await start(t, {callerLimit: 2});
  const bad = await post(`${base}/settle`, "{not json");
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("access-control-allow-origin"), "*");
  assert.equal((await bad.json()).error.code, "bad-request");
  assert.equal((await post(`${base}/settle`, JSON.stringify({pad: "x".repeat(20000)}))).status, 413);
  const wrong = await fetch(`${base}/settle`);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST, OPTIONS");
  assert.equal((await fetch(`${base}/nothing`)).status, 404);
  // Two settlements from this address are allowed in an hour, then it is refused.
  assert.equal((await post(`${base}/settle`, teamRequest("2026-12-31", 4000))).status, 200);
  assert.equal((await post(`${base}/settle`, teamRequest("2026-12-31", 4000))).status, 200);
  const limited = await post(`${base}/settle`, teamRequest("2026-12-31", 4000));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await limited.json()).error.code, "too-many-attempts");
});

/**
 * A request the arbiter refuses as malformed: a label with a digit.
 *
 * :return: The request.
 */
function labelDigitRequest() {
  const request = teamRequest("2026-12-31", 4000);
  request.scope[0].label = "Phase 2 design";
  return request;
}

test("the limits are the policy's numbers", () => {
  assert.equal(ATTEMPT_LIMIT, 3);
  assert.equal(ATTEMPT_WINDOW_HOURS, 24);
  assert.equal(CALLER_LIMIT, 30);
  assert.equal(REFUSED_LIMIT, 120);
  assert.equal(SELLER_LIMIT, 100);
  assert.equal(SELLER_WINDOW_HOURS, 24);
  assert.equal(GLOBAL_LIMIT, 1000);
  assert.equal(LOOKUP_LIMIT, 60);
  assert.equal(HOST_FETCH_LIMIT, 60);
  assert.equal(HOST_FETCH_WINDOW_SECONDS, 60);
});

test("refused requests do not use up the per-address limit on settlements", async (t) => {
  const {base} = await start(t);
  // As many refused requests as the per-address limit allows settlements: malformed bodies
  // and requests the core refuses.
  for (let index = 0; index < CALLER_LIMIT; index += 1) {
    const refused = await post(`${base}/settle`, index % 3 === 0 ? "{not json" : labelDigitRequest());
    assert.equal(refused.status, 400, `request ${index + 1}`);
  }
  const settled = await post(`${base}/settle`, teamRequest("2026-12-31", 4000));
  assert.equal(settled.status, 200);
  assert.equal((await settled.json()).receipt.outcome, "deal");
  // GET / states both limits.
  const limits = (await (await fetch(`${base}/`)).json()).limits;
  assert.match(limits, new RegExp(`${CALLER_LIMIT} settlements an hour`));
  assert.match(limits, new RegExp(`${REFUSED_LIMIT} settlement requests an hour`));
});

test("refused requests have their own, looser per-address limit", async (t) => {
  const {base} = await start(t, {callerLimit: 2, refusedLimit: 3});
  assert.equal((await post(`${base}/settle`, labelDigitRequest())).status, 400);
  assert.equal((await post(`${base}/settle`, "{not json")).status, 400);
  // A settlement in between counts towards the other limit only.
  assert.equal((await post(`${base}/settle`, teamRequest("2026-12-31", 4000))).status, 200);
  assert.equal((await post(`${base}/settle`, labelDigitRequest())).status, 400);
  // The fourth refused request is answered 429, before the body is read.
  const limited = await post(`${base}/settle`, labelDigitRequest());
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  const error = (await limited.json()).error;
  assert.equal(error.code, "too-many-attempts");
  assert.match(error.message, /^Too many refused settlement requests from this address/);
  // Past it, every settlement from the address waits for the hour.
  assert.equal((await post(`${base}/settle`, teamRequest("2026-12-31", 4000))).status, 429);
  // POST /verify is not limited.
  assert.equal((await post(`${base}/verify`, {})).status, 200);
});

test("the core takes the per-address limit only when the deal search is next", async () => {
  const keys = await makeKeys();
  // Real members, so the team's own question limit is taken too.
  const {web} = await sampleWeb(keys, {mina: {data: {sample: false}}, tomas: {data: {sample: false}}});
  const callerAttempts = new MemoryAttemptCounter({limit: 1, windowMs: 3600000});
  const deps = Object.assign(makeDeps(keys, web), {callerAttempts: callerAttempts});
  const nowMs = Number(new Date(NOW));
  assert.equal((await settle(labelDigitRequest(), deps, {caller: "client-a"})).status, 400);
  assert.equal((await callerAttempts.peek("caller:client-a", nowMs)).allowed, true);
  assert.equal((await settle(teamRequest("2026-12-31", 4000), deps, {caller: "client-a"})).status, 200);
  const again = await settle(teamRequest("2026-12-31", 4000), deps, {caller: "client-a"});
  assert.equal(again.status, 429);
  assert.match(again.body.error.message, /^Too many settlements from this address/);
  // Refused by the per-address limit, the team's own attempt is not used.
  assert.deepEqual([...deps.attempts.attempts.values()].map((times) => times.length), [1]);
});

test("peek says what take would say and records nothing", async () => {
  const counter = new MemoryAttemptCounter({limit: 2, windowMs: 1000});
  assert.deepEqual(await counter.peek("k", 0), {allowed: true, remaining: 1, retryAt: null, repeat: false});
  assert.deepEqual(await counter.take("k", 0), {allowed: true, remaining: 1, retryAt: null, repeat: false});
  assert.deepEqual(await counter.take("k", 10), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  assert.deepEqual(await counter.peek("k", 20), {allowed: false, remaining: 0, retryAt: 1000, repeat: false});
  assert.deepEqual(await counter.peek("k", 1001), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  assert.equal(counter.attempts.get("k").length, 2);
});

test("with fingerprints the counter counts different ones, and a repeat is free", async () => {
  const counter = new MemoryAttemptCounter({limit: 2, windowMs: 1000});
  assert.deepEqual(await counter.take("k", 0, "a"), {allowed: true, remaining: 1, retryAt: null, repeat: false});
  assert.deepEqual(await counter.take("k", 5, "a"), {allowed: true, remaining: 1, retryAt: null, repeat: true});
  assert.deepEqual(await counter.take("k", 10, "b"), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  // At the limit: a repeat is still allowed, a new fingerprint is not.
  assert.deepEqual(await counter.peek("k", 20, "b"), {allowed: true, remaining: 0, retryAt: null, repeat: true});
  assert.deepEqual(await counter.take("k", 20, "a"), {allowed: true, remaining: 0, retryAt: null, repeat: true});
  assert.deepEqual(await counter.take("k", 20, "c"), {allowed: false, remaining: 0, retryAt: 1000, repeat: false});
  assert.deepEqual(await counter.take("k", 20), {allowed: false, remaining: 0, retryAt: 1000, repeat: false});
  // A repeat keeps its first time: once that leaves the window, it counts again.
  assert.deepEqual(await counter.take("k", 1001, "a"), {allowed: true, remaining: 0, retryAt: null, repeat: false});
  assert.deepEqual(counter.attempts.get("k"), [{time: 10, fingerprint: "b"}, {time: 1001, fingerprint: "a"}]);
});

test("examples/request.json is the README's request", async () => {
  const {readFile} = await import("node:fs/promises");
  const here = new URL("../", import.meta.url);
  const readme = await readFile(new URL("README.md", here), "utf8");
  const section = readme.slice(readme.indexOf("## The request"));
  const block = section.match(/```json\n([\s\S]*?)```/)[1];
  const file = JSON.parse(await readFile(new URL("examples/request.json", here), "utf8"));
  assert.deepEqual(file, JSON.parse(block));
});

test("POST /deal answers with a receipt /4 that verifies with GET /keys; the log line names the calling origin", async (t) => {
  const log = [];
  const {base} = await start(t, {log: log});
  const response = await post(`${base}/deal`, exampleDeal(305, {upfront: {upToPct: 100}}, {nonce: "Zt3c0rV9mQ1x"}));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const signed = await response.json();
  assert.equal(signed.receipt.format, "guild-arbiter-receipt/4");
  assert.equal(signed.receipt.total.display, "€302.60");
  const keySet = await (await fetch(`${base}/keys`)).json();
  assert.equal((await verifyReceipt(signed, keySet)).ok, true);
  assert.deepEqual(await (await post(`${base}/verify`, signed)).json(), {ok: true, id: signed.receipt.id});
  // One line per request, with the page's origin and never a body or an address.
  const line = log.find((entry) => entry.startsWith("POST /deal "));
  assert.match(line, /^POST \/deal 200 \d+ms origin=http:\/\/127\.0\.0\.1:8080$/);
  assert.equal(originForLog("https://concierge.example"), "https://concierge.example");
  assert.equal(originForLog("null"), "null");
  for (const value of [undefined, "", "javascript:alert(1)", "https://a.example/path", "not an origin", `https://${"a".repeat(200)}.example`]) {
    assert.equal(originForLog(value), "", String(value));
  }
  // The preflight for a page on another origin.
  const preflight = await fetch(`${base}/deal`, {method: "OPTIONS", headers: {"Origin": "https://concierge.example", "Access-Control-Request-Method": "POST"}});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
});

test("POST /quote and POST /check-seller answer, with their own per-address limit", async (t) => {
  const {base} = await start(t, {lookupLimit: 2});
  const quote = await (await post(`${base}/quote`, exampleDeal(305))).json();
  assert.equal(quote.ok, true);
  assert.equal(quote.publicTotal.display, "€356");
  const check = await (await post(`${base}/check-seller`, {site: HARBOR})).json();
  assert.equal(check.ready, true);
  assert.equal(check.sealedTerms.state, "used");
  // The third lookup from this address is refused before the body is read.
  const limited = await post(`${base}/check-seller`, {site: HARBOR});
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.match((await limited.json()).error.message, /^Too many quotes and seller checks from this address/);
  // Settlements have their own count.
  assert.equal((await post(`${base}/deal`, exampleDeal(330))).status, 200);
  // GET takes no lookup.
  assert.equal((await fetch(`${base}/quote`)).status, 405);
});

test("POST /settle and POST /deal share the per-address limit on settlements", async (t) => {
  const {base} = await start(t, {callerLimit: 2});
  assert.equal((await post(`${base}/settle`, teamRequest("2026-12-31", 4000))).status, 200);
  assert.equal((await post(`${base}/deal`, exampleDeal(330))).status, 200);
  const limited = await post(`${base}/deal`, exampleDeal(330));
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error.message, /^Too many settlements from this address/);
});

test("the global limit answers 503 with Retry-After", async (t) => {
  const busy = await start(t, {globalLimit: 1});
  assert.equal((await post(`${busy.base}/deal`, exampleDeal(330))).status, 200);
  const over = await post(`${busy.base}/deal`, exampleDeal(330));
  assert.equal(over.status, 503);
  assert.ok(Number(over.headers.get("retry-after")) > 0);
  assert.equal((await over.json()).error.code, "too-busy");
});

test("the per-seller limit answers 429, on POST /deal and POST /settle", async (t) => {
  const seller = await start(t, {sellerLimit: 1, realSellers: true});
  assert.equal((await post(`${seller.base}/deal`, exampleDeal(330))).status, 200);
  const full = await post(`${seller.base}/deal`, exampleDeal(329));
  assert.equal(full.status, 429);
  assert.equal((await full.json()).error.code, "seller-limit");
  // A Guild Street member is a seller on POST /settle too.
  assert.equal((await post(`${seller.base}/settle`, teamRequest("2026-12-31", 4000))).status, 200);
  assert.equal((await post(`${seller.base}/settle`, teamRequest("2026-12-31", 3999))).status, 429);
  // A team of sample members only is not held to it (QA T40b, defect 1): the desk's demo
  // team cannot be used up for a day.
  const demo = await start(t, {sellerLimit: 1});
  for (const cap of [4000, 3999, 3998, 3997]) {
    assert.equal((await post(`${demo.base}/settle`, teamRequest("2026-12-31", cap))).status, 200, String(cap));
  }
});

test("Tally-Attempts: every /settle answer says what is left, for a guarded team and for the address, and pages can read it", async (t) => {
  // Mina and Tomás real and sealed: the team's limit on different questions applies.
  const {base} = await start(t, {callerLimit: 4, attemptLimit: 3, realSellers: true});
  const first = await post(`${base}/settle`, teamRequest("2026-12-31", 4000));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("tally-attempts"), "team=2/3 in 24h, address=3/4 in 1h, seller=4/5 in 24h");
  assert.match(first.headers.get("access-control-expose-headers"), /(^|, )Tally-Attempts(,|$)/);
  assert.match(first.headers.get("access-control-expose-headers"), /(^|, )Retry-After(,|$)/);
  // The header is not in the signed body.
  assert.ok(!JSON.stringify(await first.json()).includes("attempt"));
  // The same terms again: the team's count stays, the address's goes down.
  const again = await post(`${base}/settle`, teamRequest("2026-12-31", 4000));
  assert.equal(again.headers.get("tally-attempts"), "team=2/3 in 24h, address=2/4 in 1h, seller=4/5 in 24h");
  // Different terms: both go down.
  const other = await post(`${base}/settle`, teamRequest("2026-12-31", 3900));
  assert.equal(other.headers.get("tally-attempts"), "team=1/3 in 24h, address=1/4 in 1h, seller=3/5 in 24h");
  // A malformed request takes nothing, and still says what is left of the address's.
  const bad = await post(`${base}/settle`, "{not json");
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("tally-attempts"), "address=1/4 in 1h");
  const last = await post(`${base}/settle`, teamRequest("2026-12-31", 3800));
  assert.equal(last.headers.get("tally-attempts"), "team=0/3 in 24h, address=0/4 in 1h, seller=2/5 in 24h");
  // Refused before the body is read: the address has none left.
  const limited = await post(`${base}/settle`, teamRequest("2026-12-31", 3700));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("tally-attempts"), "address=0/4 in 1h");
  // A lookup says nothing about settlements.
  assert.equal((await post(`${base}/quote`, {})).headers.get("tally-attempts"), null);
});

test("an IPv6 home has one count, whatever address in its network it asks from", () => {
  // The first 64 bits: the other 64 are the caller's to change with every request.
  assert.equal(callerNetwork("2001:db8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(callerNetwork("2001:DB8:1:2:ffff:0:0:9"), "2001:db8:1:2::/64");
  assert.equal(callerNetwork("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(callerNetwork("fe80::1%en0"), "fe80:0:0:0::/64");
  assert.notEqual(callerNetwork("2001:db8:1:3::1"), callerNetwork("2001:db8:1:2::1"));
  // An IPv4 address is one address, written either way.
  assert.equal(callerNetwork("203.0.113.7"), "203.0.113.7");
  for (const mapped of ["::ffff:203.0.113.7", "::FFFF:203.0.113.7", "::ffff:cb00:7107", "0:0:0:0:0:ffff:203.0.113.7"]) {
    assert.equal(callerNetwork(mapped), "203.0.113.7", mapped);
  }
  assert.equal(callerNetwork("unknown"), "unknown");
});

test("Tally-Attempts: a team's own limit refuses with team=0, and a team of samples only gets the address's count alone", async (t) => {
  const real = await start(t, {attemptLimit: 1, realSellers: true});
  assert.equal((await post(`${real.base}/settle`, teamRequest("2026-12-31", 4000))).headers.get("tally-attempts"), `team=0/1 in 24h, address=${CALLER_LIMIT - 1}/${CALLER_LIMIT} in 1h, seller=4/5 in 24h`);
  const refused = await post(`${real.base}/settle`, teamRequest("2026-12-31", 3900));
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).error.code, "too-many-attempts");
  assert.equal(refused.headers.get("tally-attempts"), `team=0/1 in 24h, address=${CALLER_LIMIT - 2}/${CALLER_LIMIT} in 1h`);
  // The street's four members are samples: never held to the team's limit (core.js).
  const demo = await start(t, {attemptLimit: 1});
  for (const [index, cap] of [4000, 3999, 3998].entries()) {
    const answer = await post(`${demo.base}/settle`, teamRequest("2026-12-31", cap));
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get("tally-attempts"), `address=${CALLER_LIMIT - index - 1}/${CALLER_LIMIT} in 1h`);
  }
});
