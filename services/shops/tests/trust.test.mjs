// A visitor's shop stands on Guild Street's domain and must gain nothing by it. Each place that
// gives an origin something is checked here with both forms a shop's address can have: the model
// relay, Tally House's settle window, the desk's peers, and this service's own writes
// (tests/service.test.mjs has those). The last test looks for code that would trust a name by how
// it ends.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import http from "node:http";
import test from "node:test";
import { LlmRelay, relayOrigins } from "../../arbiter/src/llm-relay.mjs";
import { isKept, keptNames } from "../src/names.mjs";
import { HOSTS } from "./helpers.mjs";

const ROOT = new URL("../../../", import.meta.url);
const ADDRESSES = JSON.parse(await readFile(new URL("shared/site-addresses.json", ROOT), "utf8"));

/**
 * Where a shop's page runs, in the two forms of its address, here and in production.
 */
const SHOP_ORIGINS = ["https://noor.guildstreet.site", "https://shops.guildstreet.site", "http://127.0.0.1:8095"];

/**
 * A text file of the repository.
 */
const read = (file) => readFile(new URL(file, ROOT), "utf8");

test("the model relay refuses a shop's page, in both forms of its address, and spends nothing", async (t) => {
  for (const use of ["production", "local"]) {
    const origins = relayOrigins(ADDRESSES, use);
    for (const origin of origins) {
      assert.match(origin, /^https?:\/\/[^*{}]+$/, "An exact origin, never a pattern.");
    }
    let spent = 0;
    const relay = LlmRelay.fromEnvironment({LLM_RELAY_KEY_VARIABLE: "STAND_IN", STAND_IN: "stand-in-not-a-key"}, {
      allowedOrigins: origins,
      log: () => {},
      fetchImpl: async () => {
        spent += 1;
        return new Response("data: [DONE]\n\n", {headers: {"content-type": "text/event-stream"}});
      },
    });
    const server = http.createServer((request, response) => relay.handle(request, response, new URL(request.url, "http://relay.invalid").pathname));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const ask = (method, path, origin) => new Promise((resolve, reject) => {
      const request = http.request({host: "127.0.0.1", port: server.address().port, method: method, path: path, headers: {origin: origin, "content-type": "application/json"}}, (response) => {
        response.resume();
        response.on("end", () => resolve({status: response.statusCode, allowed: response.headers["access-control-allow-origin"]}));
      });
      request.on("error", reject);
      request.end(method === "POST" ? JSON.stringify({model: "x", messages: [{role: "user", content: "Hello"}]}) : undefined);
    });
    for (const origin of SHOP_ORIGINS) {
      assert.ok(!origins.includes(origin), origin);
      for (const [method, path] of [["OPTIONS", "/llm/v1/chat/completions"], ["POST", "/llm/v1/chat/completions"], ["GET", "/llm/v1/models"]]) {
        assert.deepEqual(await ask(method, path, origin), {status: 403, allowed: undefined}, `${use} ${origin} ${method}`);
      }
    }
    assert.equal(spent, 0);
    // The desk is let in, so the refusals above are the origin's doing.
    const desk = new URL(ADDRESSES.desk[use]).origin;
    assert.deepEqual(await ask("OPTIONS", "/llm/v1/chat/completions", desk), {status: 204, allowed: desk});
  }
});

test("no shop can take the name of a site that is trusted", () => {
  const names = keptNames(HOSTS.kept);
  const trusted = [
    ...relayOrigins(ADDRESSES, "production"),
    ...Object.values(ADDRESSES.arbiterService.sellers).map((seller) => new URL(seller.production).origin),
    new URL(ADDRESSES.shops.service.production).origin,
  ];
  for (const origin of trusted) {
    const {hostname} = new URL(origin);
    const label = hostname.slice(0, -"guildstreet.site".length).replace(/\.$/, "");
    // The desk has no label, and a name with a hyphen is no shop's.
    assert.ok(label === "" || !/^[a-z][a-z0-9]{1,29}$/.test(label) || isKept(label, names), origin);
  }
});

test("Tally House's settle window opens for listed origins only, and no shop is one", async () => {
  const {local, production} = JSON.parse(await read("sites/arbiter/registered-origins.json"));
  for (const origin of [...local, ...production]) {
    assert.equal(new URL(origin).origin, origin, "An exact origin.");
    assert.ok(!SHOP_ORIGINS.includes(origin), origin);
  }
});

test("the desk's agents may call no shop by themselves", async () => {
  const manifest = JSON.parse(await read("sites/desk/agent-manifest.json"));
  assert.equal(manifest.peer_policy.mode, "closed");
  for (const origin of manifest.allowed_peers) {
    assert.equal(new URL(origin).origin, origin, "An exact origin.");
    assert.ok(!SHOP_ORIGINS.includes(origin), origin);
  }
  assert.match(manifest.peer_policy.visitor_brought.note, /only after the visitor approves it and the exact sentence/);
});

test("no code trusts an address by how it ends", async () => {
  const folders = ["sites/desk/js/", "sites/desk/runtime/", "sites/desk/bridge/", "sites/desk/street/", "members/template/", "services/arbiter/src/", "services/shops/src/", "sites/arbiter/js/", "shared/"];
  const files = ["sites/desk/site.js", "sites/desk/site-actions.js", "sites/desk/my-shop-sw.js", "services/arbiter/server.mjs"];
  for (const folder of folders) {
    for (const entry of await readdir(new URL(folder, ROOT), {recursive: true, withFileTypes: true})) {
      if (entry.isFile() && /\.m?js$/.test(entry.name) && !/tests/.test(entry.parentPath)) {
        files.push(`${folder}${`${entry.parentPath}/${entry.name}`.split(`/${folder}`).pop().replace(/^\/+/, "")}`);
      }
    }
  }
  assert.ok(files.length > 100, String(files.length));
  for (const file of files) {
    const code = (await read(file)).replace(/^\s*(\/\/|\*).*$/gm, "");
    assert.doesNotMatch(code, /(endsWith|includes|indexOf|test|match)\([^)\n]{0,40}guildstreet\\?\.site|\*\.guildstreet|guildstreet\\\.site\$/, file);
  }
});
