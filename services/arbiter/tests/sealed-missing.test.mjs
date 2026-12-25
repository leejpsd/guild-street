// sealed-terms.json is optional, and hosts say "there is no such file" in different ways (p48):
// 404 or 410, a page with 200 (index.html, as Cloudflare Pages does when a site has no
// 404.html), or 403 (object storage that does not say what it lacks). Which answers mean "this
// seller has no sealed terms", and which stay errors, over real HTTP through the arbiter's own
// guarded fetch; and that nobody but the seller's own host can turn sealed terms into none.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { readSealedFile } from "../src/core.js";
import { checkSeller } from "../src/deal.js";
import { createGuardedFetch } from "../src/guarded-fetch.mjs";
import { settle } from "../src/settle.js";
import { makeDeps, makeKeys, MINA, sampleWeb, teamRequest, TOMAS } from "./helpers.mjs";

const MEMBER = {handle: "noor", name: "Noor"};
const PAGE = "<!doctype html><title>Noor</title>";

/**
 * Serve one seller's folder, /shop/, on this computer.
 *
 * :param t: The test's context.
 * :param answer: (name, nth) => [status, type, body, headers] for each file but member.json;
 *   nth counts the requests for sealed-terms.json. {member} may replace member.json's answers.
 * :param member: (nth) => the same, for member.json.
 * :return: {url, publicFile, asked, read}: read() reads the sealed file.
 */
async function folder(t, answer, member = () => [200, "application/json", JSON.stringify(MEMBER)]) {
  const asked = [];
  const server = http.createServer((request, response) => {
    const name = request.url.replace("/shop/", "");
    asked.push(name);
    const nth = asked.filter((one) => one === name).length;
    const [status, type, body, headers] = name === "member.json" ? member(nth) : answer(name, nth);
    response.writeHead(status, {...(type ? {"Content-Type": type} : {}), ...headers});
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}/shop/`;
  const log = [];
  const deps = {fetchJson: createGuardedFetch({allowPrivate: true, timeoutMs: 60000}), log: (line) => log.push(line)};
  return {
    asked: asked,
    log: log,
    read: () => readSealedFile(`${base}sealed-terms.json`, {url: `${base}member.json`, data: MEMBER}, deps, {unreachable: "member-unreachable"}),
  };
}

const SEALED = "sealed-terms.json";
const page = [200, "text/html; charset=utf-8", PAGE];
const no = [404, "text/plain", "Not found"];

test("a missing sealed file is none, however the host says it is missing", async (t) => {
  for (const [what, answer, reads] of [
    // Said outright: nothing more is asked.
    ["404", () => no, [SEALED]],
    ["404 with a page", () => [404, "text/html", PAGE], [SEALED]],
    ["410", () => [410, "text/plain", "Gone"], [SEALED]],
    // The host answers every name it does not have with a page, or with 403.
    ["200 and a page for any name", () => page, null],
    ["200 and a page, no charset", () => [200, "TEXT/HTML", PAGE], null],
    ["200 and a page too large to be read", () => [200, "text/html", PAGE + "x".repeat(70000)], null],
    ["403 for any name", () => [403, "application/xml", "<Error><Code>AccessDenied</Code></Error>"], null],
    ["a redirect to the front page for any name", (name) => (name === "" ? page : [302, "", "", {Location: "/shop/"}]), null],
  ]) {
    const seller = await folder(t, answer);
    assert.equal(await seller.read(), null, what);
    if (reads) {
      assert.deepEqual(seller.asked, reads, what);
    } else {
      // Then a name nobody has published, in the same folder, and the public file once more.
      const names = seller.asked.filter((name) => name !== "");
      assert.equal(names.length, 3, `${what}: ${names.join(", ")}`);
      assert.match(names[1], /^sealed-terms-[0-9a-f-]{36}\.json$/, what);
      assert.equal(names[2], "member.json", what);
    }
  }
});

test("a sealed file that is there but can't be read stays an error", async (t) => {
  const other = "answered with something other than JSON for sealed-terms.json.";
  const unread = "Could not read sealed-terms.json from ";
  for (const [what, answer, message, member] of [
    // Something is at that name: the host answers another name differently.
    ["a page for this name only", (name) => (name === SEALED ? page : no), other],
    ["403 for this name only", (name) => (name === SEALED ? [403, "text/plain", ""] : no), unread],
    ["403 for this name, a page for others", (name) => (name === SEALED ? [403, "text/plain", ""] : page), unread],
    ["a page for this name, 403 for others", (name) => (name === SEALED ? page : [403, "text/plain", ""]), other],
    // Not an answer about the file: a sign-in, too many requests, a host in trouble. Someone
    // else can bring some of these about, so they never count, even for every name.
    ["401 for any name", () => [401, "text/plain", ""], unread],
    ["429 for any name", () => [429, "text/plain", ""], unread],
    ["500 for any name", () => [500, "text/html", PAGE], unread],
    ["503 for any name", () => [503, "text/html", PAGE], unread],
    ["400 for any name", () => [400, "text/plain", ""], unread],
    // A file, but not a sealed one: the seller put it there, and should know.
    ["broken JSON", () => [200, "application/json", "{\"v\": 1,"], other],
    ["plain text", () => [200, "text/plain", "coming soon"], other],
    ["no type", () => [200, "", PAGE], other],
    ["an empty answer", () => [200, "application/json", ""], other],
    ["a file over 64 KB", () => [200, "application/json", "x".repeat(70000)], unread],
    // A challenge or a sign-in page came up between the two reads: the public file no longer reads.
    ["a page for everything, the public file too", () => page, other, () => page],
    ["403 for everything, the public file too", () => [403, "text/plain", ""], unread, () => [403, "text/plain", ""]],
    ["a public file that changed meanwhile", () => page, other, () => [200, "application/json", JSON.stringify({...MEMBER, name: "Someone else"})]],
  ]) {
    const seller = await folder(t, answer, member);
    await assert.rejects(seller.read(), (error) => {
      assert.equal(error.status, 502, what);
      assert.equal(error.code, "member-unreachable", what);
      assert.ok(error.message.includes(message), `${what}: ${error.message}`);
      return true;
    }, what);
  }
  // Another host's answer is never read, so it is no answer about this folder.
  const away = await folder(t, () => [302, "", "", {Location: "http://localhost:9/"}]);
  await assert.rejects(away.read(), (error) => error.code === "address-refused");
  // JSON that is not a sealed file comes back as it is: openTerms() refuses it.
  const json = await folder(t, () => [200, "application/json", "{\"error\": \"not found\"}"]);
  assert.deepEqual(await json.read(), {error: "not found"});
});

test("the public file stays strict, and the sheet says the public quote was used as it is", async () => {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys, {mina: {terms: null}});
  /** A host that answers what it does not have with its front page, as FakeWeb's fetchJson says it. */
  const fallback = (site, real) => async (url) => {
    const answer = await real(url);
    if (answer.status === 404 && url.startsWith(site)) {
      throw Object.assign(new Error("the file is not JSON."), {code: "failed", kind: "not-json", contentType: "text/html"});
    }
    return answer;
  };
  const deps = {...makeDeps(keys, web), fetchJson: fallback(MINA, web.fetchJson), log: () => {}};
  const {status, body} = await settle(teamRequest("2026-12-31", 9000), deps, {caller: "client"});
  assert.equal(status, 200, JSON.stringify(body));
  const mina = body.receipt.members.find((member) => member.handle === "mina");
  assert.equal(mina.sealedTerms, "none");
  assert.deepEqual(mina.amount, mina.publicQuote);
  assert.equal(body.receipt.basis, "public-quotes");
  assert.match(JSON.stringify(body.receipt), /Mina's site has no terms sealed for Tally House/);
  // Tomás's sealed terms, on a host that says 404, are still used for what they are.
  assert.equal(body.receipt.members.find((member) => member.handle === "tomas").sealedTerms, "used");
  // A member.json that is a page is no member's data, on any host.
  web.files.delete(`${MINA}member.json`);
  const refused = await settle(teamRequest("2026-12-31", 9000), deps, {caller: "client"});
  assert.equal(refused.status, 502);
  assert.equal(refused.body.error.message, "mina.test answered with something other than JSON for member.json.");
  // The seller's own check says the same as the settlement.
  await web.publishOffer(TOMAS, {}, null, keys);
  web.files.delete(`${TOMAS}offer.json`);
  const checked = await checkSeller({site: TOMAS}, makeDeps(keys, web), {caller: "seller"});
  assert.equal(checked.body.sealedTerms.state, "none");
});
