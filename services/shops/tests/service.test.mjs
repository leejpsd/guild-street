// The service over HTTP, as a browser, a stranger and the operator meet it: putting a shop online,
// saving it, taking it offline, its time running out, the limits, the operator's orders, and what
// is kept and logged of all this.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { MAX_BODY, MAX_LIVE, NEW_PER_NETWORK, SAVES_PER_NETWORK } from "../src/limits.mjs";
import { REGISTER, shopKey, Shops, tokenHash } from "../src/shops.mjs";
import { ShopPages } from "../src/pages.mjs";
import { readCommand, report } from "../scripts/operator.mjs";
import { FOLDERS, HOSTS, OTHER_TOKEN, service, SECRETS, shop, TOKEN } from "./helpers.mjs";

/**
 * Everything the service keeps, as one text.
 *
 * :param folder: Its folder.
 * :return: {names, text}.
 */
async function kept(folder) {
  const names = (await readdir(folder, {recursive: true, withFileTypes: true})).filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name))).sort();
  return {names: names, text: (await Promise.all(names.map((name) => readFile(path.join(folder, name), "utf8")))).join("\n")};
}

/**
 * A store in memory that counts what each method was asked, and can fail.
 */
class CountingStore {
  constructor() {
    this.files = new Map();
    this.counts = {read: 0, readFresh: 0, write: 0, remove: 0};
    this.fail = "";
    this.beforeWrite = null;
  }

  count(method) {
    this.counts[method] += 1;
    if (this.fail === method) {
      throw Object.assign(new Error("noor typed this"), {name: "StoreError"});
    }
  }

  async read(key) {
    this.count("read");
    return this.files.has(key) ? {text: this.files.get(key), tag: this.files.get(key)} : null;
  }

  async readFresh(key) {
    this.count("readFresh");
    return this.files.has(key) ? {text: this.files.get(key), tag: this.files.get(key)} : null;
  }

  async write(key, text, on = {}) {
    this.count("write");
    if (this.beforeWrite) {
      await this.beforeWrite(key);
    }
    const had = this.files.get(key);
    if ((on.isNew && had !== undefined) || (on.tag !== undefined && had !== on.tag)) {
      return false;
    }
    this.files.set(key, text);
    return true;
  }

  async remove(key) {
    this.count("remove");
    this.files.delete(key);
  }
}

/**
 * Shops in a CountingStore.
 *
 * :param more: More of Shops's parts.
 * :return: {shops, store, clock, save}.
 */
function counted(more = {}) {
  const store = new CountingStore();
  const clock = {time: Date.parse("2026-12-30T09:00:00Z")};
  const shops = new Shops({store: store, pages: new ShopPages(), kept: HOSTS.kept, secret: "secret", now: () => clock.time, ...more});
  const save = (name, token = TOKEN, network = "203.0.113.7", data = shop(name)) => shops.save({name: name, token: token, network: network, sent: {data: data}});
  return {shops: shops, store: store, clock: clock, save: save};
}

test("a shop goes online, changes, and goes offline, at a host of its own", async (t) => {
  const there = await service(t);
  assert.equal((await there.page("noor")).status, 404);
  const put = await there.save("noor");
  assert.equal(put.status, 200);
  assert.deepEqual(put.json(), {ok: true, url: "https://noor.guildstreet.site/", isNew: true, savedAt: "2026-12-30T09:00:00.000Z", expiresAt: "2027-02-28T09:00:00.000Z"});
  const page = await there.page("noor");
  assert.equal(page.status, 200);
  assert.ok(page.text.includes('<h1 id="member-name">Noor Haddad</h1>'));
  // Any other desk finds what it asks a member for (js/member-address.js).
  assert.equal((await there.page("noor", "member.json")).json().handle, "noor");
  assert.equal((await there.page("noor", "agent-manifest.json")).status, 200);
  assert.equal((await there.page("noor", "noor_agent.network.json")).status, 200);
  assert.equal((await there.page("noor", "runtime/remote.js")).status, 200);
  there.clock.pass(3);
  const again = await there.save("noor", shop("noor", {headline: "Menus and signs"}));
  assert.deepEqual([again.json().isNew, again.json().expiresAt], [false, "2027-03-03T09:00:00.000Z"]);
  assert.ok((await there.page("noor")).text.includes("Menus and signs"));
  assert.equal((await there.remove("noor")).status, 200);
  for (const file of ["", "member.json", "agent-manifest.json", "noor_agent.network.json"]) {
    assert.equal((await there.page("noor", file)).status, 404, file);
  }
  // What was typed is gone; what stays is the counts.
  const rest = await kept(there.folder);
  assert.deepEqual(rest.names, [REGISTER]);
  assert.doesNotMatch(rest.text, /noor|Haddad|Menus|Lisbon/i);
});

test("in the fallback's form every shop is a folder of one host", async (t) => {
  const there = await service(t, FOLDERS);
  assert.equal((await there.save("noor")).json().url, "https://shops.guildstreet.site/noor/");
  assert.ok((await there.page("noor")).text.includes("Noor Haddad"));
  assert.equal((await there.page("noor", "noor_agent.network.json")).status, 200);
  const bare = await there.ask("GET", "https://shops.guildstreet.site/noor");
  assert.deepEqual([bare.status, bare.headers.location], [308, "/noor/"]);
  // A host that looks like a shop's is none in this form.
  assert.equal((await there.ask("GET", "https://noor.guildstreet.site/")).status, 404);
  assert.equal((await there.ask("GET", "https://shops.guildstreet.site/")).status, 404);
});

test("only the token that opened a shop changes it or takes it offline", async (t) => {
  const there = await service(t);
  await there.save("noor");
  const other = await there.save("noor", shop("noor", {name: "Somebody Else"}), OTHER_TOKEN);
  assert.deepEqual([other.status, other.json().error.code], [409, "taken"]);
  const gone = await there.remove("noor", OTHER_TOKEN);
  assert.deepEqual([gone.status, gone.json().error.code], [403, "not-yours"]);
  assert.ok((await there.page("noor")).text.includes("Noor Haddad"));
  // No token, or one no browser makes.
  for (const authorization of ["", "Bearer ", "Bearer short", `Basic ${TOKEN}`, `Bearer ${TOKEN}x`, `Bearer ${TOKEN} x`]) {
    const answer = await there.ask("PUT", there.api("noor"), there.headers("", {authorization: authorization}), JSON.stringify({data: shop("noor")}));
    assert.deepEqual([answer.status, answer.json().error.code], [401, "token"], authorization);
  }
  // Once free, a name is anyone's.
  await there.remove("noor");
  assert.equal((await there.save("noor", shop("noor", {name: "Somebody Else"}), OTHER_TOKEN)).status, 200);
});

test("only the desk's own page may save: every other origin is refused before anything is read", async (t) => {
  const there = await service(t);
  const body = JSON.stringify({data: shop("noor")});
  for (const origin of [undefined, "null", "https://noor.guildstreet.site", "https://mina.guildstreet.site", "https://shops.guildstreet.site",
    "https://www.guildstreet.site", "http://guildstreet.site", "https://guildstreet.site.evil.example", "https://evil.example", "https://guildstreet.site:444"]) {
    for (const method of ["PUT", "DELETE", "OPTIONS"]) {
      const headers = there.headers(TOKEN, {origin: origin});
      if (origin === undefined) {
        delete headers.origin;
      }
      const answer = await there.ask(method, there.api("noor"), headers, method === "PUT" ? body : null);
      assert.deepEqual([answer.status, answer.json().error.code, answer.headers["access-control-allow-origin"]], [403, "origin", undefined], `${method} ${origin}`);
    }
  }
  assert.deepEqual((await kept(there.folder)).names, []);
  const ask = await there.ask("OPTIONS", there.api("noor"), {origin: "https://guildstreet.site", "access-control-request-method": "PUT"});
  assert.deepEqual([ask.status, ask.headers["access-control-allow-origin"], ask.headers["access-control-allow-methods"], ask.headers["access-control-allow-headers"], ask.headers.vary, ask.headers["access-control-allow-credentials"]],
    [204, "https://guildstreet.site", "PUT, DELETE", "authorization, content-type", "Origin", undefined]);
});

test("a request that is not a shop is refused, however it is sent", async (t) => {
  const there = await service(t);
  const send = async (body, over = {}) => {
    const answer = await there.ask("PUT", there.api("noor"), there.headers(TOKEN, over), body);
    return [answer.status, answer.json().error.code];
  };
  assert.deepEqual(await send("{"), [400, "json"]);
  assert.deepEqual(await send(""), [400, "json"]);
  assert.deepEqual(await send(Buffer.from([0x7b, 0xff, 0x7d])), [400, "json"]);
  assert.deepEqual(await send(JSON.stringify({data: shop("noor")}), {"content-type": "text/plain"}), [400, "json"]);
  assert.deepEqual(await send(JSON.stringify({data: shop("noor"), html: "<b>"})), [422, "data"]);
  assert.deepEqual(await send(JSON.stringify({data: shop("other")})), [422, "data"]);
  assert.deepEqual(await send(" ".repeat(MAX_BODY + 1)), [413, "long"]);
  // Without a length said first.
  assert.deepEqual(await send(" ".repeat(MAX_BODY + 1), {"transfer-encoding": "chunked"}), [413, "long"]);
  for (const name of ["n", "Noor", "no-or", "no.or", "..", "%2e%2e", "noor/x", "a".repeat(31), "9noor", "constructor%00", ""]) {
    const answer = await there.ask("PUT", `${HOSTS.service}v1/shops/${name}`, there.headers(TOKEN), JSON.stringify({data: shop("noor")}));
    assert.equal(answer.status, 404, name);
  }
  const post = await there.ask("POST", there.api("noor"), there.headers(TOKEN), "{}");
  assert.deepEqual([post.status, post.headers.allow], [405, "PUT, DELETE, OPTIONS"]);
  assert.deepEqual((await kept(there.folder)).names, []);
});

test("a kept name is refused as taken, and never shown", async (t) => {
  const there = await service(t);
  for (const name of ["mina", "jp", "arbiter", "shops", "www", "login", "paypal", "guildstreet", "myguildstreet", "tallyhouseoffice", "claude"]) {
    const answer = await there.save(name);
    assert.deepEqual([answer.status, answer.json().error.code], [409, "taken"], name);
    assert.equal((await there.page(name)).status, 404, name);
  }
  assert.deepEqual((await kept(there.folder)).names, []);
  // A name an object has by itself is a name like any other.
  assert.equal((await there.page("constructor")).status, 404);
  assert.equal((await there.save("constructor")).status, 200);
  assert.equal((await there.page("constructor")).status, 200);
});

test("a shop goes off when its time is over, and the daily call removes what was kept of it", async (t) => {
  const there = await service(t);
  await there.save("noor");
  there.clock.pass(59.99);
  assert.equal((await there.page("noor")).status, 200);
  there.clock.pass(0.01);
  assert.equal((await there.page("noor")).status, 404);
  assert.ok((await kept(there.folder)).names.includes("shops/noor.json"));
  const sweep = (token) => there.ask("GET", "https://guild-street-shops.vercel.app/v1/sweep", token ? {authorization: `Bearer ${token}`} : {});
  for (const token of ["", "wrong", SECRETS.SHOPS_OPERATOR_TOKEN]) {
    assert.equal((await sweep(token)).status, 404, token);
  }
  assert.deepEqual((await sweep(SECRETS.CRON_SECRET)).json(), {ok: true, ended: 1});
  assert.deepEqual((await kept(there.folder)).names, [REGISTER]);
  assert.deepEqual((await sweep(SECRETS.CRON_SECRET)).json(), {ok: true, ended: 0});
  // Without the daily call, the next save of anyone's does it.
  await there.save("ada");
  there.clock.pass(60);
  await there.save("grace");
  assert.deepEqual((await kept(there.folder)).names, [REGISTER, "shops/grace.json"]);
});

test("one network opens a few shops a day, then has to wait; what is online stays its maker's", async (t) => {
  const there = await service(t);
  for (let number = 0; number < NEW_PER_NETWORK; number += 1) {
    assert.equal((await there.save(`maker${number}`)).status, 200);
  }
  const more = await there.save("another");
  assert.deepEqual([more.status, more.json().error.code], [429, "network"]);
  for (let number = NEW_PER_NETWORK; number < SAVES_PER_NETWORK; number += 1) {
    assert.equal((await there.save("maker0")).status, 200);
  }
  assert.equal((await there.save("maker0")).json().error.code, "network");
  assert.equal((await there.remove("maker0")).status, 200, "Taking a shop offline has no such limit.");
  there.clock.pass(1);
  assert.equal((await there.save("another")).status, 200);
});

test("asking for what is refused, however often, costs nothing of the plan's amounts", async () => {
  const {shops, store, save} = counted();
  await save("noor");
  const before = {...store.counts};
  for (let number = 0; number < 200; number += 1) {
    assert.equal((await save("noor", OTHER_TOKEN)).code, "taken");
    assert.equal((await save("mina")).code, "taken");
    assert.equal((await shops.remove({name: "noor", token: OTHER_TOKEN})).code, "not-yours");
    assert.equal((await shops.remove({name: `nobody${number}`, token: OTHER_TOKEN})).code, "gone");
    assert.equal(await shops.show(`nobody${number}`, ""), null);
    assert.equal(await shops.show("noor", `nothing${number}`), null);
  }
  assert.deepEqual(store.counts, before);
  // The operations that count, for one save: one never-old read of the register, two writes.
  assert.deepEqual([before.readFresh, before.write], [1, 2]);
});

test("full: no new shop, and every shop that is online can still be saved and taken offline", async () => {
  const {shops, clock, save} = counted();
  for (let number = 0; number < MAX_LIVE; number += 1) {
    clock.time += 30 * 60 * 1000;
    assert.equal((await save(`maker${number}`, TOKEN, `198.51.100.${number}`)).ok, true, String(number));
  }
  assert.equal((await save("onemore", TOKEN, "192.0.2.1")).code, "full");
  assert.equal((await save("maker0", TOKEN, "192.0.2.1")).ok, true);
  assert.equal((await shops.remove({name: "maker0", token: TOKEN})).ok, true);
  assert.equal((await save("onemore", TOKEN, "192.0.2.1")).ok, true);
});

test("two makers at once: both are kept, or one is told to try again; nobody's shop is lost", async () => {
  const store = new CountingStore();
  const [one, two] = ["one", "two"].map(() => new Shops({store: store, pages: new ShopPages(), kept: HOSTS.kept, secret: "secret", now: () => 1e12, memoSeconds: 0}));
  const ask = (shops, name) => shops.save({name: name, token: TOKEN, network: name, sent: {data: shop(name)}});
  const done = await Promise.all([ask(one, "ada"), ask(two, "grace"), ask(one, "joan"), ask(two, "mary")]);
  assert.deepEqual(done.map((result) => result.ok), [true, true, true, true]);
  assert.deepEqual(Object.keys(JSON.parse(store.files.get(REGISTER)).live).sort(), ["ada", "grace", "joan", "mary"]);
  // The same new name at once: one has it.
  const race = await Promise.all([one.save({name: "noor", token: TOKEN, network: "a", sent: {data: shop("noor")}}), two.save({name: "noor", token: OTHER_TOKEN, network: "b", sent: {data: shop("noor", {name: "Somebody Else"})}})]);
  assert.deepEqual(race.map((result) => result.ok).sort(), [false, true]);
  const winner = race[0].ok ? TOKEN : OTHER_TOKEN;
  assert.equal(JSON.parse(store.files.get(REGISTER)).live.noor[1], tokenHash(winner));
  assert.equal(JSON.parse(store.files.get(shopKey("noor"))).data.name, race[0].ok ? "Noor Haddad" : "Somebody Else");
  // Somebody else always first: told to try again, after a few tries and no more.
  let turn = 0;
  store.beforeWrite = (key) => {
    if (key === REGISTER) {
      turn += 1;
      const register = JSON.parse(store.files.get(REGISTER));
      register.spent[`1999-01-0${turn}`] = turn;
      store.files.set(REGISTER, JSON.stringify(register));
    }
  };
  assert.equal((await ask(one, "late")).code, "again");
  assert.equal(turn, 3);
});

test("a shop taken offline while it is being saved leaves nothing behind", async () => {
  const {shops, store, save} = counted();
  await save("noor");
  store.beforeWrite = async (key) => {
    if (key === shopKey("noor")) {
      store.beforeWrite = null;
      assert.equal((await shops.remove({name: "noor", token: TOKEN})).ok, true);
    }
  };
  await save("noor", TOKEN, "203.0.113.7", shop("noor", {headline: "Menus"}));
  assert.deepEqual([...store.files.keys()], [REGISTER]);
  assert.equal(await shops.show("noor", ""), null);
});

test("when the store cannot be reached, nothing is guessed and nothing typed is logged", async (t) => {
  const said = [];
  const error = console.error;
  console.error = (...parts) => said.push(parts.join(" "));
  t.after(() => {
    console.error = error;
  });
  const there = await service(t);
  await there.save("noor");
  const {store} = there.server.shops;
  const fail = (method) => {
    store[method] = async () => {
      throw Object.assign(new Error("Noor Haddad noor"), {name: "StoreError", code: "EIO"});
    };
  };
  const own = {write: store.write, remove: store.remove, read: store.read};
  fail("write");
  const save = await there.save("noor", shop("noor", {headline: "Menus"}));
  assert.deepEqual([save.status, save.json().error.code], [503, "store"]);
  store.write = own.write.bind(store);
  // A removal that fails leaves the token's right to try again.
  fail("remove");
  assert.equal((await there.remove("noor")).status, 503);
  store.remove = own.remove.bind(store);
  assert.equal((await there.remove("noor")).status, 200);
  fail("read");
  const page = await there.page("noor");
  assert.deepEqual([page.status, page.headers["cache-control"], page.text.includes("This shop cannot be shown right now")], [503, "no-store", true]);
  // A register this service did not write stops saving; it is never written over.
  store.read = own.read.bind(store);
  await store.write(REGISTER, '{"v":2}');
  assert.equal((await there.save("ada")).status, 503);
  assert.equal((await store.read(REGISTER)).text, '{"v":2}');
  assert.ok(said.length >= 4 && said.every((line) => /^error on (PUT|DELETE|GET) (shop|page): /.test(line)));
  assert.doesNotMatch(said.join("\n"), /noor|haddad|menus/i);
});

test("nothing kept or logged says who saved: no token, no address, nothing typed", async (t) => {
  const there = await service(t);
  await there.save("noor");
  await there.save("noor", shop("noor", {headline: "Menus"}));
  await there.page("noor");
  await there.save("noor", shop("noor"), OTHER_TOKEN);
  await there.remove("noor");
  assert.deepEqual(there.lines.map((line) => line.replace(/\d+ms$/, "ms")), ["PUT shop 200 ms", "PUT shop 200 ms", "PUT shop 409 ms", "DELETE shop 200 ms"]);
  await there.save("noor");
  const {text} = await kept(there.folder);
  for (const secret of [TOKEN, OTHER_TOKEN, "127.0.0.1", "::ffff", SECRETS.CRON_SECRET, SECRETS.SHOPS_OPERATOR_TOKEN]) {
    assert.ok(!text.includes(secret));
  }
  // A network's hash changes with the day, and yesterday's is dropped.
  const nets = async () => Object.keys(JSON.parse(await readFile(path.join(there.folder, REGISTER), "utf8")).today.nets);
  const [today] = await nets();
  there.clock.pass(1);
  await there.save("noor");
  const tomorrow = await nets();
  assert.equal(tomorrow.length, 1);
  assert.notEqual(tomorrow[0], today);
});

test("without its secret the service saves nothing, and shows what is there", async () => {
  const {save, shops} = counted({secret: ""});
  assert.equal((await save("noor")).code, "closed");
  assert.equal(await shops.show("noor", ""), null);
});

test("the operator closes and opens saving, takes one shop down for good, and sees the counts", async (t) => {
  const there = await service(t);
  await there.save("noor");
  await there.save("ada");
  for (const token of ["", "wrong", TOKEN, SECRETS.CRON_SECRET]) {
    assert.equal((await there.order({do: "delete", name: "noor"}, token)).status, 404, token);
  }
  assert.deepEqual((await there.order({do: "close"})).json(), {ok: true, closed: true});
  const closed = await there.save("noor");
  assert.deepEqual([closed.status, closed.json().error.code], [503, "closed"]);
  assert.equal((await there.save("grace")).json().error.code, "closed");
  assert.equal((await there.page("noor")).status, 200, "What is online stays.");
  assert.equal((await there.remove("ada")).status, 200, "And its maker can take it offline.");
  assert.deepEqual((await there.order({do: "open"})).json(), {ok: true, closed: false});
  assert.deepEqual((await there.order({do: "delete", name: "noor"})).json(), {ok: true, wasOnline: true});
  assert.equal((await there.page("noor")).status, 404);
  assert.deepEqual((await kept(there.folder)).names, [REGISTER]);
  assert.equal((await there.save("noor")).json().error.code, "taken", "Not by its maker either.");
  const status = (await there.order({do: "status"})).json();
  assert.deepEqual([status.closed, status.shops, status.barred, status.savesToday, status.writesThisMonth], [false, [], ["noor"], 2, 8]);
  there.clock.pass(60);
  assert.equal((await there.save("noor")).status, 200);
  for (const order of [null, {}, {do: "delete"}, {do: "delete", name: "../register"}, {do: "drop"}]) {
    assert.equal((await there.order(order)).status, 422);
  }
});

test("the operator's command: what it takes, and what it says", () => {
  const place = {service: "https://shops.guildstreet.site/"};
  const read = (line) => readCommand([...line.split(" "), "--service", place.service]);
  assert.deepEqual(read("status"), {order: {do: "status"}, ...place});
  assert.deepEqual(read("delete noor"), {order: {do: "delete", name: "noor"}, ...place});
  for (const line of ["", "delete", "status noor", "delete noor ada", "drop", "open now"]) {
    assert.equal(read(line), null, line);
  }
  assert.equal(readCommand(["status", "--service", "shops.guildstreet.site"]), null);
  assert.deepEqual(report({do: "status"}, {closed: false, savesToday: 2, writesThisMonth: 8, shops: [{name: "noor", until: "2027-02-28T09:00:00.000Z"}], barred: ["ada"]}), [
    "Saving is open. 2 saves today, 8 of 1900 writes in the last 31 days.",
    "1 online:",
    "  noor  until 2027-02-28",
    "Taken down, name kept: ada",
  ]);
});
