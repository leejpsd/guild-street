// The operator's check of the public service (scripts/check-live.mjs), against the real service in a
// folder and an https server of this test's own: what is right passes, and each thing that could be
// wrong only in production stops it, with the test shop taken offline again.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { differences, hostsOf, look, Trial } from "../scripts/check-live.mjs";
import { createServer } from "../server.mjs";
import { HOSTS } from "./helpers.mjs";

/**
 * A Trial against the real service, and what stands between the two.
 *
 * :param t: The test context.
 * :param between: async (ask, request) => a Response, to change what comes back; ask(request) is
 *   the service's own answer.
 * :param callerOf: (request) => the address the service is told.
 * :return: {trial, lines, live}: live() gives the names that are online.
 */
async function setUp(t, between = (ask, request) => ask(request), callerOf = () => "203.0.113.7") {
  const folder = await mkdtemp(path.join(tmpdir(), "guild-live-"));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const clock = {time: Date.parse("2026-12-30T09:00:00Z")};
  const {handler, shops} = createServer({folder: folder, places: HOSTS, now: () => clock.time, memoSeconds: 0, log: () => {}});
  const lines = [];
  const ask = (request) => handler.handle(request, callerOf(request));
  const trial = new Trial(HOSTS, {
    fetch: (url, options = {}) => between(ask, new Request(url, {...options, headers: {...options.headers, host: new URL(url).host}}), clock),
    wait: async (ms) => {
      clock.time += ms;
    },
    now: () => clock.time,
    say: (line) => lines.push(line),
  });
  return {trial: trial, lines: lines, live: async () => (await shops.operate({do: "status"})).shops.map((shop) => shop.name)};
}

test("a service that is right passes, and nothing of the test shop stays", async (t) => {
  const {trial, lines, live} = await setUp(t);
  assert.equal(await trial.shop(), 0, lines.join("\n"));
  assert.equal(lines.length, 7);
  assert.ok(lines.every((line) => line.startsWith("OK ")), lines.join("\n"));
  assert.match(lines[1], /https:\/\/trial[0-9a-f]{8}\.guildstreet\.site\/: 200$/);
  assert.deepEqual(await live(), []);
});

test("an address that does not open stops it: the desk is not deployed on that", async (t) => {
  const {trial, lines, live} = await setUp(t, (ask, request) => {
    if (request.url.startsWith("https://trial")) {
      throw Object.assign(new TypeError("fetch failed"), {cause: {code: "ERR_TLS_CERT_ALTNAME_INVALID"}});
    }
    return ask(request);
  });
  assert.equal(await trial.shop(), 1);
  assert.match(lines.at(-1), /^STOP its own address opens, .*: ERR_TLS_CERT_ALTNAME_INVALID$/);
  // Taken offline all the same.
  assert.deepEqual(await live(), []);
});

test("a HEAD kept and given for a GET, and a page that stays too long, stop it", async (t) => {
  const kept = await setUp(t, async (ask, request) => {
    const answer = await ask(request);
    return request.url.endsWith("member-data.js") ? new Response(null, {status: 200, headers: answer.headers}) : answer;
  });
  await kept.trial.shop();
  assert.ok(kept.lines.some((line) => /^STOP HEAD, then GET of the same file: 200, then 200 with 0 characters$/.test(line)), kept.lines.join("\n"));

  const copies = new Map();
  const slow = (seconds) => async (ask, request, clock) => {
    if (request.method === "DELETE") {
      copies.set("off", clock.time);
    }
    if (request.method === "GET" && request.url.endsWith(".site/") && copies.has("off") && clock.time - copies.get("off") < seconds * 1000) {
      return new Response("an old copy");
    }
    return ask(request);
  };
  const late = await setUp(t, slow(260));
  assert.equal(await late.trial.shop(), 0, late.lines.join("\n"));
  assert.match(late.lines.at(-1), /^OK {3}taken offline, its page showed for 260 seconds more, then 404/);
  copies.clear();
  const never = await setUp(t, slow(10000));
  assert.equal(await never.trial.shop(), 1);
  assert.match(never.lines.at(-1), /^STOP taken offline, its page showed for 33\d seconds more, then 200; the page promises 300 at most$/);
});

test("a service that believes the headers a visitor writes is found out", async (t) => {
  const right = await setUp(t);
  assert.equal(await right.trial.networks(), 0, right.lines.join("\n"));
  assert.deepEqual(await right.live(), []);
  const wrong = await setUp(t, undefined, (request) => request.headers.get("x-real-ip") || "203.0.113.7");
  assert.equal(await wrong.trial.networks(), 1);
  assert.match(wrong.lines[1], /^STOP one more, claiming to come from another network: taken$/);
  assert.deepEqual(await wrong.live(), []);
  // Everyone taken for one, or no one for the same: the first line says so.
  let calls = 0;
  const none = await setUp(t, undefined, () => `203.0.113.${calls += 1}`);
  assert.equal(await none.trial.networks(), 2);
});

test("every existing address is looked at, its page and its certificate, and any difference is said", async (t) => {
  const table = JSON.parse(await readFile(new URL("../../../shared/site-addresses.json", import.meta.url), "utf8"));
  assert.deepEqual(hostsOf(table).map((url) => new URL(url).host).sort(), [
    "aiko.guildstreet.site", "arbiter.guildstreet.site", "guildstreet.site", "harbor-inn.guildstreet.site", "jp.guildstreet.site",
    "lantern-walks.guildstreet.site", "mina.guildstreet.site", "tomas.guildstreet.site",
  ]);
  const folder = await mkdtemp(path.join(tmpdir(), "guild-look-"));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const start = async (name) => {
    const made = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${name}/O=Test`, "-addext", `subjectAltName=DNS:${name}`,
      "-keyout", path.join(folder, "key"), "-out", path.join(folder, "crt")], {encoding: "utf8"});
    assert.equal(made.status, 0, made.stderr);
    const [key, cert] = [await readFile(path.join(folder, "key")), await readFile(path.join(folder, "crt"))];
    const page = {text: "Mina"};
    const server = https.createServer({key: key, cert: cert}, (request, response) => {
      response.writeHead(200, {"content-type": "text/html"}).end(page.text);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const url = "https://mina.guildstreet.site/";
    return {page: page, look: async () => ({[url]: await look(url, {hostname: "127.0.0.1", port: server.address().port, ca: cert, servername: "mina.guildstreet.site"})})};
  };
  const own = await start("mina.guildstreet.site");
  const before = await own.look();
  assert.deepEqual(before["https://mina.guildstreet.site/"].certificate, "mina.guildstreet.site (DNS:mina.guildstreet.site), by Test");
  assert.deepEqual(differences(before, await own.look()), []);
  own.page.text = "No shop is open here";
  assert.match(differences(before, await own.look()).join("\n"), /^https:\/\/mina\.guildstreet\.site\/ page: was [0-9a-f]{64}, is [0-9a-f]{64}$/);
  own.page.text = "Mina";
  // The same page, but by the wildcard's certificate: the explicit name lost its own.
  const wildcard = await start("*.guildstreet.site");
  assert.match(differences(before, await wildcard.look())[0], /certificate: was mina\.guildstreet\.site \(.*\), by Test, is \*\.guildstreet\.site/);
  // The same names in a new certificate.
  const renewed = await start("mina.guildstreet.site");
  const lines = differences(before, await renewed.look());
  assert.equal(lines.length, 1);
  assert.match(lines[0], /may only have been renewed\)$/);
  // Not answering at all.
  assert.deepEqual(Object.keys(await look("https://mina.guildstreet.site/", {hostname: "127.0.0.1", port: 1})), ["error"]);
});
