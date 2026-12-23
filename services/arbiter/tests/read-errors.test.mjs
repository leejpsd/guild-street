// What a caller is told when a seller's file cannot be read: a fixed sentence that names
// the host and the file, never Node's own error text, a code or an IP address. The raw text
// goes to the server log (deps.log) only.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import { readFailureKind, readJsonFile } from "../src/core.js";
import { checkSeller, deal, quoteSellers } from "../src/deal.js";
import { createGuardedFetch, FetchFailed } from "../src/guarded-fetch.mjs";
import { exampleDeal, HARBOR, makeDeps, makeKeys, sellerWeb } from "./helpers.mjs";

// What no answer may hold: a Node error code, Node's wording, or an IP address.
const INTERNAL = /ECONN|ENOTFOUND|EAI_|ETIMEDOUT|EHOSTUNREACH|EPROTO|ERR_|CERT_|getaddrinfo|connect |socket hang up|\b(?:\d{1,3}\.){3}\d{1,3}\b|\[::1?\]|\b(?:[0-9a-f]{1,4}:){2,}[0-9a-f]{0,4}\b/i;

/**
 * Make a fetchJson that throws a Node-style error.
 *
 * :param message: Node's message.
 * :param code: Node's error code, or undefined.
 * :return: A fetchJson.
 */
function failing(message, code) {
  return async () => {
    throw Object.assign(new Error(message), code ? {code: code} : {});
  };
}

/**
 * Read a file and return the refusal.
 *
 * :param fetchJson: The fetchJson to use.
 * :param url: The file's address.
 * :param options: Options for readJsonFile.
 * :return: {error, log}: the ArbiterError and the lines logged.
 */
async function refusal(fetchJson, url, options = {}) {
  const log = [];
  try {
    await readJsonFile(url, {fetchJson: fetchJson, log: (line) => log.push(line)}, Object.assign({unreachable: "seller-unreachable"}, options));
  } catch (error) {
    return {error: error, log: log};
  }
  assert.fail("the read did not fail");
}

test("every kind of failed read gets one fixed sentence, with the original in the log", async () => {
  const url = "https://seller.example/deals/offer.json";
  const cases = [
    ["connection refused", failing("connect ECONNREFUSED 127.0.0.1:8099", "ECONNREFUSED"), "Could not reach seller.example.", /ECONNREFUSED 127\.0\.0\.1:8099/],
    ["no such host", failing("getaddrinfo ENOTFOUND seller.example", "ENOTFOUND"), "Could not reach seller.example.", /ENOTFOUND/],
    ["no address", async () => {
      throw new FetchFailed("seller.example has no address.", {kind: "unreachable"});
    }, "Could not reach seller.example.", /has no address/],
    ["timed out", failing("connect ETIMEDOUT 203.0.113.9:443", "ETIMEDOUT"), "Could not reach seller.example.", /203\.0\.113\.9/],
    ["no answer in time", async () => {
      throw new FetchFailed("no answer within 5000 ms.", {kind: "unreachable"});
    }, "Could not reach seller.example.", /no answer within/],
    ["TLS", failing("write EPROTO 00:error:wrong version number", "EPROTO"), "Could not reach seller.example.", /EPROTO/],
    ["certificate", failing("unable to verify the first certificate", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"), "Could not reach seller.example.", /UNABLE_TO_VERIFY/],
    ["error without a code", failing("socket hang up"), "Could not reach seller.example.", /socket hang up/],
    ["not JSON", async () => {
      throw Object.assign(new Error("the file is not JSON."), {code: "failed", kind: "not-json"});
    }, "seller.example answered with something other than JSON for offer.json.", /not JSON/],
    ["too large", failing("the file is larger than 65536 bytes."), "Could not read offer.json from seller.example.", /larger than/],
    ["anything else", failing("Unexpected thing at 10.0.0.7"), "Could not read offer.json from seller.example.", /10\.0\.0\.7/],
    ["a server error", async () => ({status: 500, json: null}), "Could not read offer.json from seller.example.", /HTTP 500/],
    ["a missing file", async () => ({status: 404, json: null}), "seller.example has no offer.json.", null],
  ];
  for (const [name, fetchJson, sentence, logged] of cases) {
    const {error, log} = await refusal(fetchJson, url);
    assert.equal(error.status, 502, name);
    assert.equal(error.code, "seller-unreachable", name);
    assert.equal(error.message, sentence, name);
    assert.doesNotMatch(error.message, INTERNAL, name);
    if (logged) {
      assert.match(log.join("\n"), logged, name);
    } else {
      assert.deepEqual(log, [], name);
    }
  }
  assert.equal((await refusal(failing("connect ECONNREFUSED 127.0.0.1:8099", "ECONNREFUSED"), "http://localhost:8099/member.json", {unreachable: "member-unreachable"})).error.code, "member-unreachable");
  assert.equal((await refusal(failing("x", "ECONNREFUSED"), "http://localhost:8099/member.json")).error.message, "Could not reach localhost:8099.");
  // A missing file is fine when the caller says so; the read is not logged either.
  assert.equal(await readJsonFile(url, {fetchJson: async () => ({status: 404, json: null})}, {missingOk: true}), null);
});

test("the kinds: codes, causes and wording", () => {
  assert.equal(readFailureKind(Object.assign(new Error("x"), {code: "ECONNREFUSED"})), "unreachable");
  assert.equal(readFailureKind(Object.assign(new Error("x"), {code: "failed", cause: {code: "ENOTFOUND"}})), "unreachable");
  assert.equal(readFailureKind(Object.assign(new Error("x"), {kind: "not-json"})), "not-json");
  assert.equal(readFailureKind(new Error("self signed certificate")), "unreachable");
  assert.equal(readFailureKind(new Error("something else")), "other");
  assert.equal(readFailureKind(null), "other");
});

test("/deal, /quote and /check-seller never pass Node's text on", async () => {
  const keys = await makeKeys();
  const {web} = await sellerWeb(keys);
  const log = [];
  const raw = "connect ECONNREFUSED 127.0.0.1:8099";
  const deps = Object.assign(makeDeps(keys, web), {fetchJson: failing(raw, "ECONNREFUSED"), log: (line) => log.push(line)});
  const settled = await deal(exampleDeal(330), deps, {caller: "buyer"});
  assert.equal(settled.status, 502);
  assert.equal(settled.body.error.code, "seller-unreachable");
  assert.equal(settled.body.error.message, "Could not reach harbor-inn.example.");
  assert.doesNotMatch(JSON.stringify(settled.body), INTERNAL);
  const quoted = await quoteSellers(exampleDeal(330), deps, {caller: "buyer"});
  assert.doesNotMatch(JSON.stringify(quoted.body), INTERNAL);
  assert.match(JSON.stringify(quoted.body), /Could not reach harbor-inn\.example\./);
  const checked = await checkSeller({site: HARBOR}, deps, {caller: "seller"});
  assert.equal(checked.status, 200);
  assert.equal(checked.body.ready, false);
  assert.equal(checked.body.text, "Not ready: Could not reach harbor-inn.example.");
  assert.doesNotMatch(JSON.stringify(checked.body), INTERNAL);
  // The log has the original, once per failed read.
  assert.ok(log.length >= 3);
  assert.ok(log.every((line) => line.includes(raw)), log.join("\n"));
  // A folder with neither file still gets the check's own sentence.
  const empty = await checkSeller({site: "https://nobody.example/"}, makeDeps(keys, web), {caller: "seller"});
  assert.equal(empty.body.text, "Not ready: the folder has neither offer.json nor member.json.");
});

test("real reads: a closed port, an unknown name, TLS on a plain port, a page that is not JSON, a missing file", async (t) => {
  const server = http.createServer((request, response) => {
    if (request.url === "/missing.json") {
      response.statusCode = 404;
      response.end("no");
    } else {
      response.end("<html>not json</html>");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const open = server.address().port;
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const closed = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const local = createGuardedFetch({allowPrivate: true, timeoutMs: 60000});
  const unknown = createGuardedFetch({
    anyPort: true,
    timeoutMs: 60000,
    lookup: (hostname, options, callback) => callback(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), {code: "ENOTFOUND"})),
  });
  const cases = [
    [local, `http://127.0.0.1:${closed}/member.json`, `Could not reach 127.0.0.1:${closed}.`, /ECONNREFUSED/],
    [unknown, "https://gone.example/offer.json", "Could not reach gone.example.", /ENOTFOUND/],
    [local, `https://127.0.0.1:${open}/member.json`, `Could not reach 127.0.0.1:${open}.`, /./],
    [local, `http://127.0.0.1:${open}/offer.json`, `127.0.0.1:${open} answered with something other than JSON for offer.json.`, /not JSON/],
    [local, `http://127.0.0.1:${open}/missing.json`, `127.0.0.1:${open} has no missing.json.`, null],
  ];
  for (const [fetchJson, url, sentence, logged] of cases) {
    const {error, log} = await refusal(fetchJson, url);
    assert.equal(error.status, 502, url);
    assert.equal(error.message, sentence, url);
    // The host is the one thing that may look like an address here: take it out, then
    // nothing internal is left.
    assert.doesNotMatch(error.message.replace(/127\.0\.0\.1:\d+/g, "HOST"), INTERNAL, url);
    if (logged) {
      assert.match(log.join("\n"), logged, url);
    }
  }
});
