// One origin: the arbiter's server serves its own agentic site (sites/arbiter/) next to the
// API, with the headers tools/agentify/references/bundle_and_hosting.md asks for, and API
// routes always win. Also the log's "via" and the caller address behind a proxy.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import http from "node:http";
import test from "node:test";
import { ArbiterApi } from "../../../sites/arbiter/js/api.js";
import { callerAddress, createArbiterHandler, DEFAULT_SITE_DIR, parseArgs, ROUTES } from "../server.mjs";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { PAGE_POLICY, pagePolicy } from "../src/page-policy.mjs";
import { StaticSite, WORKER_CSP } from "../src/static-site.mjs";
import { exampleDeal, makeDeps, makeKeys, sampleWeb, sellerWeb } from "./helpers.mjs";

/**
 * Start the arbiter with the site, on a free port.
 *
 * :param t: The test context.
 * :param options: {log, clientIpHeader, callerLimit}.
 * :return: {base}.
 */
async function start(t, options = {}) {
  const keys = await makeKeys();
  const {web} = await sampleWeb(keys);
  const sellers = await sellerWeb(keys);
  for (const [address, file] of sellers.web.files) {
    web.files.set(address, file);
  }
  const deps = Object.assign(makeDeps(keys, web), {
    site: await StaticSite.open(DEFAULT_SITE_DIR),
    clientIpHeader: options.clientIpHeader || "",
  });
  deps.callerAttempts = new MemoryAttemptCounter({limit: options.callerLimit || 1000, windowMs: 3600000});
  const server = http.createServer(createArbiterHandler(deps));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const log = console.log;
  console.log = (line) => {
    if (options.log) {
      options.log.push(String(line));
    }
  };
  t.after(() => {
    console.log = log;
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return {base: `http://127.0.0.1:${server.address().port}`};
}

test("no API route is also a file or folder of the site", async () => {
  const top = await readdir(DEFAULT_SITE_DIR);
  for (const route of Object.keys(ROUTES)) {
    if (route === "/") {
      continue;
    }
    const name = route.slice(1);
    for (const entry of top) {
      assert.notEqual(entry.replace(/\.[a-z]+$/, ""), name, `sites/arbiter/${entry} would be hidden by the API route ${route}`);
    }
  }
  assert.ok(Object.hasOwn(ROUTES, "/api"));
});

test("GET / is the landing page, GET /api and GET / asking for JSON are the index, and the API routes still answer", async (t) => {
  const {base} = await start(t);
  const page = await fetch(`${base}/`, {headers: {"Accept": "text/html,application/xhtml+xml"}});
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.match(await page.text(), /Guild Street Arbiter/);
  assert.equal(page.headers.get("access-control-allow-origin"), null, "the landing page is not a public bundle file");
  // fetch's default Accept is */*: the page.
  assert.match((await fetch(`${base}/`)).headers.get("content-type"), /^text\/html/);
  for (const [url, init] of [[`${base}/api`, {}], [`${base}/`, {headers: {"Accept": "application/json"}}]]) {
    const index = await fetch(url, init);
    assert.equal(index.status, 200);
    assert.equal(index.headers.get("access-control-allow-origin"), "*");
    const about = await index.json();
    assert.equal(about.name, "Guild Street arbiter");
    assert.equal(about.site, "http://arbiter.test/");
  }
  const rules = await fetch(`${base}/rules`);
  assert.match(rules.headers.get("content-type"), /^text\/plain/);
  assert.equal((await fetch(`${base}/keys`)).headers.get("access-control-allow-origin"), "*");
  const settled = await fetch(`${base}/deal`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(exampleDeal(305, {upfront: {upToPct: 100}}))});
  assert.equal(settled.status, 200);
  assert.equal((await settled.json()).receipt.total.display, "€302.60");
  // A POST to a file, and an unknown path: JSON errors, as before.
  assert.equal((await fetch(`${base}/index.html`, {method: "POST"})).status, 404);
  const missing = await fetch(`${base}/no-such-file.js`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, "not-found");
  // HEAD: headers only.
  const head = await fetch(`${base}/`, {method: "HEAD", headers: {"Accept": "text/html"}});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("the bundle files get CORS, the worker its policy, the bridge no framing block, the registered origins no-store", async (t) => {
  const {base} = await start(t);
  for (const file of ["/agent-manifest.json", "/guild_arbiter.network.json", "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json", "/.well-known/agent-phonebook.json"]) {
    const response = await fetch(`${base}${file}`, {headers: {"Origin": "https://caller.example"}});
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get("access-control-allow-origin"), "*", file);
    assert.match(response.headers.get("content-type"), /^application\/json/, file);
    assert.equal(response.headers.get("cache-control"), "no-cache", file);
  }
  for (const file of ["/index.html", "/seal.html", "/js/api.js", "/registered-origins.json"]) {
    assert.equal((await fetch(`${base}${file}`)).headers.get("access-control-allow-origin"), null, file);
  }
  const worker = await fetch(`${base}/runtime/sandbox-worker.js`);
  assert.equal(worker.headers.get("content-security-policy"), WORKER_CSP);
  assert.match(worker.headers.get("content-type"), /^text\/javascript/);
  const bridge = await fetch(`${base}/bridge/action-bridge.html`);
  assert.equal(bridge.status, 200);
  assert.equal(bridge.headers.get("x-frame-options"), null);
  assert.equal(bridge.headers.get("content-security-policy"), PAGE_POLICY);
  assert.doesNotMatch(PAGE_POLICY, /frame-ancestors/);
  const origins = await fetch(`${base}/registered-origins.json`);
  assert.equal(origins.headers.get("cache-control"), "no-store");
  assert.ok(Array.isArray((await origins.json()).production));
  // Revalidation: the ETag answers 304 with no body.
  const first = await fetch(`${base}/js/api.js`);
  assert.equal(first.headers.get("x-content-type-options"), "nosniff");
  const tag = first.headers.get("etag");
  assert.match(tag, /^W\/"/);
  const again = await fetch(`${base}/js/api.js`, {headers: {"If-None-Match": tag}});
  assert.equal(again.status, 304);
  assert.equal(await again.text(), "");
  // A folder without its "/" is sent to it.
  const folder = await fetch(`${base}/examples`, {redirect: "manual"});
  assert.equal(folder.status, 301);
  assert.equal(folder.headers.get("location"), "/examples/");
});

test("every file but the worker gets the pages' policy; the buyer example runs exactly the script it holds", async (t) => {
  const {base} = await start(t);
  for (const file of ["/", "/index.html", "/seal.html", "/js/api.js", "/agent-manifest.json"]) {
    const response = await fetch(`${base}${file}`);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get("content-security-policy"), PAGE_POLICY, file);
  }
  const page = await fetch(`${base}/examples/buyer.html`);
  const html = await page.text();
  const inline = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((found) => found[1]);
  assert.equal(inline.length, 1);
  const hash = createHash("sha256").update(inline[0]).digest("base64");
  assert.equal(page.headers.get("content-security-policy"), pagePolicy({scripts: `'self' 'sha256-${hash}'`}));
  // The policy is sent with a 304 too, so a browser that kept the page has today's.
  const again = await fetch(`${base}/examples/buyer.html`, {headers: {"If-None-Match": page.headers.get("etag")}});
  assert.equal(again.status, 304);
  assert.equal(again.headers.get("content-security-policy"), page.headers.get("content-security-policy"));
  // Another spelling of the path gets a policy without the hash, or nothing: never a wider one.
  const other = await fetch(`${base}/examples/buyer%2Ehtml`);
  assert.ok(other.status !== 200 || other.headers.get("content-security-policy") === PAGE_POLICY);
});

test("paths outside the site, and dot files other than .well-known, are refused", async (t) => {
  const {base} = await start(t);
  const raw = (target) => new Promise((resolve, reject) => {
    // fetch would normalise "..": send the path as written.
    const url = new URL(base);
    const request = http.request({host: url.hostname, port: url.port, path: target, method: "GET"}, (response) => {
      let body = "";
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => resolve({status: response.statusCode, body: body}));
    });
    request.on("error", reject);
    request.end();
  });
  for (const target of ["/../package.json", "/%2e%2e/package.json", "/js/%2e%2e/%2e%2e/package.json", "/..%2fpackage.json", "/.git/config", "/js/.hidden", "/%00", "/%E0%A4%A"]) {
    const answer = await raw(target);
    assert.ok([400, 403, 404].includes(answer.status), `${target}: ${answer.status}`);
    assert.doesNotMatch(answer.body, /"scripts"/, target);
  }
});

test("POST /deal logs the settle window's via, and nothing else uses it", async (t) => {
  const log = [];
  const {base} = await start(t, {log: log});
  const post = (body) => fetch(`${base}/deal`, {method: "POST", headers: {"Content-Type": "application/json", "Origin": "https://arbiter.guildstreet.site"}, body: JSON.stringify(body)});
  const plain = await (await post(exampleDeal(330, {}, {nonce: "via-test-0001"}))).json();
  const withVia = await (await post(Object.assign(exampleDeal(330, {}, {nonce: "via-test-0001"}), {via: "https://partner.example"}))).json();
  // The same receipt, with no trace of via in it.
  assert.equal(withVia.receipt.id, plain.receipt.id);
  assert.doesNotMatch(JSON.stringify(withVia), /partner\.example/);
  const lines = log.filter((line) => line.startsWith("POST /deal "));
  assert.match(lines[0], /^POST \/deal 200 \d+ms origin=https:\/\/arbiter\.guildstreet\.site$/);
  assert.match(lines[1], /^POST \/deal 200 \d+ms origin=https:\/\/arbiter\.guildstreet\.site via=https:\/\/partner\.example$/);
  // A via that is not an origin is not logged.
  await post(Object.assign(exampleDeal(330), {via: "https://partner.example/path?q=1"}));
  await post(Object.assign(exampleDeal(330), {via: "x".repeat(300)}));
  for (const line of log.filter((entry) => entry.startsWith("POST /deal ")).slice(2)) {
    assert.doesNotMatch(line, /via=/);
  }
});

test("behind a proxy, the per-address limits count by its header; without the option the header is ignored", async (t) => {
  const fake = (headers, remote = "10.0.0.1") => ({headers: headers, socket: {remoteAddress: remote}});
  assert.equal(callerAddress(fake({"fly-client-ip": "203.0.113.7"}), "fly-client-ip"), "203.0.113.7");
  assert.equal(callerAddress(fake({"fly-client-ip": "2001:db8::1"}), "fly-client-ip"), "2001:db8::1");
  assert.equal(callerAddress(fake({"fly-client-ip": "203.0.113.7"}), ""), "10.0.0.1");
  assert.equal(callerAddress(fake({"fly-client-ip": "not an address"}), "fly-client-ip"), "10.0.0.1");
  assert.equal(callerAddress(fake({}), "fly-client-ip"), "10.0.0.1");
  const {base} = await start(t, {clientIpHeader: "fly-client-ip", callerLimit: 1});
  const post = (ip, cap) => fetch(`${base}/deal`, {method: "POST", headers: {"Content-Type": "application/json", "Fly-Client-IP": ip}, body: JSON.stringify(exampleDeal(cap))});
  assert.equal((await post("203.0.113.7", 330)).status, 200);
  assert.equal((await post("203.0.113.8", 330)).status, 200, "another visitor has their own count");
  assert.equal((await post("203.0.113.7", 329)).status, 429);
});

test("the command line and the environment: issuer, site, proxy header", () => {
  const defaults = parseArgs([], {});
  assert.equal(defaults.site, DEFAULT_SITE_DIR);
  assert.equal(defaults.issuer, null);
  assert.equal(defaults.clientIpHeader, "");
  const fromEnv = parseArgs(["--host", "0.0.0.0", "--port", "8080"], {ARBITER_ISSUER: "https://arbiter.guildstreet.site/", ARBITER_CLIENT_IP_HEADER: "Fly-Client-IP"});
  assert.equal(fromEnv.issuer, "https://arbiter.guildstreet.site/");
  assert.equal(fromEnv.clientIpHeader, "fly-client-ip");
  assert.equal(parseArgs(["--no-site"], {}).site, null);
  assert.equal(parseArgs(["--issuer", "https://other.example/"], {ARBITER_ISSUER: "https://arbiter.guildstreet.site/"}).issuer, "https://other.example/");
  assert.throws(() => parseArgs(["--client-ip-header", "bad header"], {}), /header name/);
  assert.throws(() => parseArgs(["--bogus"], {}), /Unknown argument/);
});

test("the site's pages call the API on their own origin when the server serves them", () => {
  const at = (href) => {
    const url = new URL(href);
    return {protocol: url.protocol, origin: url.origin};
  };
  // Production: the build puts the API and the site on one origin; the pages use the origin
  // they were loaded from, even under the host's own name.
  assert.equal(ArbiterApi.pickBase("https://arbiter.guildstreet.site/", "https://arbiter.guildstreet.site/", at("https://arbiter.guildstreet.site/seal.html")), "https://arbiter.guildstreet.site/");
  assert.equal(ArbiterApi.pickBase("https://arbiter.guildstreet.site/", "https://arbiter.guildstreet.site/", at("https://guildstreet-arbiter.fly.dev/")), "https://guildstreet-arbiter.fly.dev/");
  // Local, two origins: the site on 8091 calls the API on 8090.
  assert.equal(ArbiterApi.pickBase("http://127.0.0.1:8090/", "http://localhost:8091/", at("http://localhost:8091/")), "http://127.0.0.1:8090/");
  // Local, one origin: the API's server on 8090 serves the site too.
  assert.equal(ArbiterApi.pickBase("http://127.0.0.1:8090/", "http://localhost:8091/", at("http://127.0.0.1:8090/bridge/action-bridge.html")), "http://127.0.0.1:8090/");
  // Outside a browser, or from a file: the configured address.
  assert.equal(ArbiterApi.pickBase("http://127.0.0.1:8090/", "http://localhost:8091/", undefined), "http://127.0.0.1:8090/");
  assert.equal(ArbiterApi.pickBase("https://arbiter.guildstreet.site/", "https://arbiter.guildstreet.site/", {protocol: "file:", origin: "null"}), "https://arbiter.guildstreet.site/");
});
