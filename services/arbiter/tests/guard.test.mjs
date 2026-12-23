// The address guards: the arbiter reads only http and https on ports 80 and 443, refuses
// private network addresses (unless the local-development setting allows them), follows no
// redirect to another host, reads a limited size within a limited time, and reads one host
// only so often.
// The fetch tests start small servers on 127.0.0.1 with a free port and close them.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { checkAddress, isPublicIP } from "../src/address-guard.mjs";
import { createGuardedFetch } from "../src/guarded-fetch.mjs";

/**
 * The time limit for reads whose test is about something other than time: long enough that
 * a busy machine, which can hold this process back for seconds, cannot turn a size or
 * format check into a timeout. Only the slow-file check uses a short limit.
 */
const ROOMY_MS = 60000;

/**
 * Start a server on 127.0.0.1 with a free port.
 *
 * :param t: The test context; the server closes after the test.
 * :param handler: The request handler.
 * :return: {base, hits}: the address, such as "http://127.0.0.1:50123", and the list of
 *   requests it received.
 */
async function serve(t, handler) {
  const hits = [];
  const server = http.createServer((request, response) => {
    hits.push({url: request.url, headers: request.headers});
    handler(request, response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return {base: `http://127.0.0.1:${server.address().port}`, port: server.address().port, hits: hits};
}

/**
 * Expect a fetch to fail with a code and a message.
 *
 * :param promise: The fetch.
 * :param code: "refused" or "failed".
 * :param pattern: The message's pattern.
 */
async function fails(promise, code, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code, error.message);
    assert.match(error.message, pattern);
    return true;
  });
}

test("only public http and https addresses pass, unless private networks are allowed", () => {
  const refused = [
    "ftp://example.com/member.json",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:application/json,{}",
    "http://user:secret@example.com/member.json",
    "http://127.0.0.1:8081/member.json",
    "http://[::1]:8083/member.json",
    "http://localhost:8081/member.json",
    "http://mina.localhost/member.json",
    "http://10.0.0.1/member.json",
    "http://172.16.5.4/member.json",
    "http://192.168.1.1/member.json",
    "http://100.64.0.1/member.json",
    "http://169.254.169.254/latest/meta-data/",
    "http://0.0.0.0/member.json",
    "http://224.0.0.1/member.json",
    "http://2130706433/member.json",
    "http://0x7f.0.0.1/member.json",
    "http://[::ffff:127.0.0.1]/member.json",
    "http://[::ffff:10.0.0.1]/member.json",
    "http://[64:ff9b::a00:1]/member.json",
    "http://[2002:a00:1::]/member.json",
    "http://[fd00::1]/member.json",
    "http://[fe80::1]/member.json",
    "http://[2001:db8::1]/member.json",
    "http://[::]/member.json",
  ];
  for (const address of refused) {
    assert.throws(() => checkAddress(address), (error) => error.code === "refused", address);
  }
  for (const address of ["https://mina.example.com/member.json", "http://93.184.216.34/member.json", "http://[2606:4700::1111]/member.json", "http://[::ffff:8.8.8.8]/member.json"]) {
    assert.equal(checkAddress(address).href, new URL(address).href, address);
  }
  // Local development: this machine and private networks pass; other schemes and
  // credentials still do not.
  for (const address of ["http://localhost:8081/member.json", "http://[::1]:8083/member.json", "http://127.0.0.1:8081/", "http://10.0.0.1/"]) {
    assert.equal(checkAddress(address, {allowPrivate: true}).protocol, "http:");
  }
  for (const address of ["ftp://localhost/", "http://user:pw@localhost/"]) {
    assert.throws(() => checkAddress(address, {allowPrivate: true}), (error) => error.code === "refused", address);
  }
  assert.equal(isPublicIP("8.8.8.8"), true);
  assert.equal(isPublicIP("2606:4700::1111"), true);
  assert.equal(isPublicIP("198.18.0.1"), false);
  assert.equal(isPublicIP("2001::1"), false);
  assert.equal(isPublicIP("not an address"), false);
});

test("a private address is refused before any connection, and a name that resolves to one too", async (t) => {
  const site = await serve(t, (request, response) => response.end("{}"));
  const fetchJson = createGuardedFetch({timeoutMs: ROOMY_MS});
  await fails(fetchJson(`${site.base}/member.json`), "refused", /private network/);
  // A public-looking name that resolves to a private address, or to a mix. (The test server
  // is on a free port, which only anyPort lets through.)
  for (const addresses of [[{address: "10.0.0.5", family: 4}], [{address: "93.184.216.34", family: 4}, {address: "127.0.0.1", family: 4}]]) {
    const lookup = (hostname, options, callback) => callback(null, addresses);
    await fails(createGuardedFetch({lookup: lookup, anyPort: true, timeoutMs: ROOMY_MS})(`http://members.example:${site.port}/member.json`), "refused", /resolves to a private network address/);
  }
  assert.deepEqual(site.hits, []);
});

test("with private networks allowed it reads JSON, sends no credentials, and reports a 404", async (t) => {
  const site = await serve(t, (request, response) => {
    if (request.url === "/member.json") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({handle: "mina"}));
    } else {
      response.statusCode = 404;
      response.end("not here");
    }
  });
  const fetchJson = createGuardedFetch({allowPrivate: true, timeoutMs: ROOMY_MS});
  assert.deepEqual(await fetchJson(`${site.base}/member.json`), {status: 200, json: {handle: "mina"}});
  assert.deepEqual(await fetchJson(`${site.base}/sealed-terms.json`), {status: 404, json: null});
  for (const hit of site.hits) {
    assert.equal(hit.headers.cookie, undefined);
    assert.equal(hit.headers.authorization, undefined);
  }
});

test("redirects: the same host is followed, another host is refused, and loops stop", async (t) => {
  const site = await serve(t, (request, response) => {
    if (request.url === "/moved.json") {
      response.writeHead(302, {Location: "/member.json"});
      response.end();
    } else if (request.url === "/away.json") {
      response.writeHead(302, {Location: `http://localhost:${request.socket.localPort}/member.json`});
      response.end();
    } else if (request.url === "/loop.json") {
      response.writeHead(302, {Location: "/loop.json"});
      response.end();
    } else {
      response.end(JSON.stringify({ok: true}));
    }
  });
  const fetchJson = createGuardedFetch({allowPrivate: true, timeoutMs: ROOMY_MS});
  assert.deepEqual(await fetchJson(`${site.base}/moved.json`), {status: 200, json: {ok: true}});
  await fails(fetchJson(`${site.base}/away.json`), "refused", /redirects to another host, localhost/);
  await fails(fetchJson(`${site.base}/loop.json`), "failed", /too many redirects/);
});

test("a file that is too large, too slow or not JSON is not read", async (t) => {
  const big = "x".repeat(70000);
  const site = await serve(t, (request, response) => {
    if (request.url === "/declared.json") {
      response.setHeader("Content-Length", String(big.length));
      response.end(big);
    } else if (request.url === "/streamed.json") {
      response.write(big.slice(0, 40000));
      response.end(big.slice(40000));
    } else if (request.url === "/slow.json") {
      // Never answers.
    } else {
      response.end("<html>not json</html>");
    }
  });
  // Size and format: a roomy time limit, so a busy machine cannot turn them into timeouts.
  const fetchJson = createGuardedFetch({allowPrivate: true, timeoutMs: ROOMY_MS});
  await fails(fetchJson(`${site.base}/declared.json`), "failed", /larger than 65536 bytes/);
  await fails(fetchJson(`${site.base}/streamed.json`), "failed", /larger than 65536 bytes/);
  await fails(fetchJson(`${site.base}/page.json`), "failed", /not JSON/);
  // Time: a file that never answers is given up after the short limit, and not before.
  // Only a lower bound is checked: a busy machine makes the wait longer, never shorter.
  const impatient = createGuardedFetch({allowPrivate: true, timeoutMs: 300});
  const started = performance.now();
  await fails(impatient(`${site.base}/slow.json`), "failed", /no answer within 300 ms/);
  assert.ok(performance.now() - started >= 250);
});

test("outside local development only ports 80 and 443 are read", async () => {
  for (const address of ["http://example.com:8080/offer.json", "https://example.com:8443/offer.json", "http://93.184.216.34:22/", "https://example.com:0/"]) {
    assert.throws(() => checkAddress(address), (error) => error.code === "refused" && /only ports 80 and 443/.test(error.message), address);
  }
  for (const address of ["http://example.com/offer.json", "http://example.com:80/offer.json", "https://example.com:443/offer.json", "http://example.com:443/", "https://example.com:80/"]) {
    assert.equal(checkAddress(address).hostname, "example.com", address);
  }
  // A private address is refused as private first, whatever its port.
  assert.throws(() => checkAddress("http://10.0.0.1:8080/"), /private network address/);
  // Local development reads any port.
  assert.equal(checkAddress("http://localhost:8081/", {allowPrivate: true}).port, "8081");
  await fails(createGuardedFetch({timeoutMs: ROOMY_MS})("https://example.com:8443/offer.json"), "refused", /only ports 80 and 443/);
});

test("one host is read at most so often, from every request together", async (t) => {
  const site = await serve(t, (request, response) => response.end("{}"));
  const other = await serve(t, (request, response) => response.end("{}"));
  let clock = 1000000;
  const fetchJson = createGuardedFetch({allowPrivate: true, timeoutMs: ROOMY_MS, hostLimit: 2, hostWindowMs: 60000, now: () => clock});
  assert.equal((await fetchJson(`${site.base}/a.json`)).status, 200);
  assert.equal((await fetchJson(`${site.base}/b.json`)).status, 200);
  await assert.rejects(fetchJson(`${site.base}/c.json`), (error) => {
    assert.equal(error.code, "host-busy");
    assert.equal(error.retryAt, 1000000 + 60000);
    assert.match(error.message, /has been read as often as the arbiter allows in 60 seconds/);
    return true;
  });
  // The refused read never reached the site.
  assert.deepEqual(site.hits.map((hit) => hit.url), ["/a.json", "/b.json"]);
  // Another host (here another port) has its own count; a minute later the first is free.
  assert.equal((await fetchJson(`${other.base}/a.json`)).status, 200);
  clock += 60001;
  assert.equal((await fetchJson(`${site.base}/c.json`)).status, 200);
});
