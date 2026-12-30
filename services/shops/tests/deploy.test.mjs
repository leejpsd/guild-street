// The service as it would run on Vercel (deploy/), with stand-ins for Blob, the Runtime Cache and
// the CDN (vercel_stand_in.mjs): the same behaviour as on one computer, what it costs of the plan's
// amounts, how long a page taken offline can still show, and what pack.mjs would deploy.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { BlobStore } from "../deploy/blob-store.mjs";
import { createFunction } from "../deploy/function.mjs";
import { ENTRY, modules, project } from "../deploy/pack.mjs";
import { OFFLINE_MINUTES, PAGE_SECONDS } from "../src/limits.mjs";
import { ShopPages } from "../src/pages.mjs";
import { FOLDERS, HOSTS, SECRETS, shop, TOKEN } from "./helpers.mjs";
import { BlobStandIn, CdnStandIn } from "./vercel_stand_in.mjs";

const RULES = JSON.parse(await readFile(new URL("../deploy/vercel.json", import.meta.url), "utf8"));
const FILES = await project();

/**
 * The project, running: Blob, the CDN and as many instances of the function as are asked for.
 *
 * :param places: HOSTS or FOLDERS.
 * :return: {clock, blob, cdn, ask, save, remove, page, instance}.
 */
function running(places = HOSTS) {
  const clock = {time: Date.parse("2026-12-30T09:00:00Z")};
  const now = () => clock.time;
  const blob = new BlobStandIn(now);
  const cdn = new CdnStandIn(now, RULES, FILES);
  const env = {...SECRETS, SHOPS_SECRET: "a-secret-of-the-tests"};
  const instance = () => createFunction({blob: blob, functions: cdn, env: env, places: places, now: now, log: () => {}});
  let current = instance();
  const ask = async (method, url, headers = {}, body = undefined) => {
    const request = new Request(url, {method: method, headers: {host: new URL(url).host, "x-real-ip": "203.0.113.7", ...headers}, body: body});
    const response = await cdn.answer(request, (asked) => current.fetch(asked));
    return {status: response.status, headers: response.headers, text: await response.text()};
  };
  const api = (name) => `${places.service}v1/shops/${name}`;
  const headers = {origin: "https://guildstreet.site", authorization: `Bearer ${TOKEN}`, "content-type": "application/json"};
  return {
    clock: clock,
    blob: blob,
    cdn: cdn,
    ask: ask,
    save: (name, data = shop(name)) => ask("PUT", api(name), headers, JSON.stringify({data: data})),
    remove: (name) => ask("DELETE", api(name), headers),
    page: (name, file = "") => ask("GET", `${places.address.replace("{name}", name)}${file}`),
    // A new instance: nothing of the last one's memory.
    instance: () => {
      current = instance();
    },
  };
}

test("on Vercel's parts a shop goes online, changes at once and goes offline at once", async () => {
  for (const places of [HOSTS, FOLDERS]) {
    const there = running(places);
    assert.equal((await there.page("noor")).status, 404);
    assert.equal((await there.save("noor")).status, 200);
    there.instance();
    // The copy of the missing page was dropped by the save.
    assert.ok((await there.page("noor")).text.includes("Noor Haddad"));
    there.clock.time += 1000;
    await there.save("noor", shop("noor", {headline: "Menus and signs"}));
    there.instance();
    assert.ok((await there.page("noor")).text.includes("Menus and signs"), "Not the copy from before, though Blob's CDN still has it.");
    assert.equal((await there.remove("noor")).status, 200);
    there.instance();
    for (const file of ["", "member.json", "noor_agent.network.json"]) {
      assert.equal((await there.page("noor", file)).status, 404, file);
    }
    assert.deepEqual([...there.blob.files.keys()], ["register.json"]);
  }
});

test("what one shop costs: a save, a month of visits, and names nobody has", async () => {
  const there = running();
  await there.save("noor");
  assert.deepEqual([there.blob.advanced, there.blob.simple], [2, 2], "Two writes; the register read twice, because there was none.");
  await there.save("noor", shop("noor", {headline: "Menus"}));
  assert.deepEqual([there.blob.advanced, there.blob.simple], [4, 3], "Two writes and one read.");
  const [advanced, simple] = [there.blob.advanced, there.blob.simple];
  // Thirty days of a visit every ten minutes, each on another instance.
  for (let visit = 0; visit < 30 * 24 * 6; visit += 1) {
    there.clock.time += 10 * 60 * 1000;
    if (visit % 50 === 0) {
      there.instance();
    }
    assert.equal((await there.page("noor")).status, 200);
  }
  assert.equal(there.blob.advanced, advanced);
  assert.ok(there.blob.simple - simple <= 2, `${there.blob.simple - simple} reads: the register and the shop, once each`);
  // Someone trying names, and paths, all day.
  const before = there.blob.simple;
  for (let number = 0; number < 1000; number += 1) {
    assert.equal((await there.page(`nobody${number}`)).status, 404);
    assert.equal((await there.page("noor", `nothing${number}`)).status, 404);
  }
  assert.equal(there.blob.simple, before);
});

test("a page asked for again within its time is the CDN's, and reaches no function", async () => {
  const there = running();
  await there.save("noor");
  const page = await there.page("noor");
  const asked = there.cdn.asked;
  for (let visit = 0; visit < 100; visit += 1) {
    assert.equal((await there.page("noor")).text, page.text);
  }
  assert.equal(there.cdn.asked, asked);
  // Scripts, styles, fonts and the runtime never reach it.
  for (const file of FILES.keys()) {
    if (file.startsWith("public/")) {
      assert.equal((await there.page("noor", file.slice("public/".length))).status, 200, file);
    }
  }
  assert.equal(there.cdn.asked, asked);
  there.clock.time += PAGE_SECONDS * 1000;
  await there.page("noor");
  assert.equal(there.cdn.asked, asked + 1);
  // What Vercel's CDN is told stays with it.
  assert.equal(page.headers.get("cache-control"), "public, max-age=0, must-revalidate");
});

test("at its worst, with the CDN not told and the Runtime Cache empty, a page taken offline shows no longer than the page says", async () => {
  const there = running();
  const said = console.error;
  console.error = () => {};
  try {
    await there.save("noor");
    await there.page("noor");
    there.cdn.forgetful = true;
    there.cdn.dangerouslyDeleteByTag = async () => {
      throw new Error("no purge today");
    };
    assert.equal((await there.remove("noor")).status, 200);
    const from = there.clock.time;
    let last = from;
    for (let second = 0; second <= OFFLINE_MINUTES * 60; second += 5) {
      there.clock.time = from + second * 1000;
      if (second % 30 === 0) {
        there.instance();
      }
      if ((await there.page("noor")).status === 200) {
        last = there.clock.time;
      }
    }
    assert.ok(last - from < OFFLINE_MINUTES * 60 * 1000, `${(last - from) / 1000} seconds`);
    assert.ok(last > from, "The stand-in is as late as Vercel says it may be.");
  } finally {
    console.error = said;
  }
});

test("a store over its monthly amount stops saving and says so; a page the CDN has stays", async () => {
  const there = running();
  await there.save("noor");
  await there.page("noor");
  there.blob.down = true;
  const said = console.error;
  console.error = () => {};
  try {
    const save = await there.save("noor", shop("noor", {headline: "Menus"}));
    assert.deepEqual([save.status, JSON.parse(save.text).error.code], [503, "store"]);
    assert.equal((await there.page("noor")).status, 200);
    there.instance();
    there.cdn.forgetful = true;
    const other = await there.page("ada");
    assert.deepEqual([other.status, other.headers.get("cache-control")], [503, "no-store"]);
  } finally {
    console.error = said;
  }
});

test("two instances at once never write over each other's register", async () => {
  const there = running();
  const blob = there.blob;
  const cache = there.cdn.getCache();
  const [one, two] = [new BlobStore({blob: blob, cache: cache}), new BlobStore({blob: blob, cache: cache})];
  assert.equal(await one.write("register.json", "a", {isNew: true}), true);
  assert.equal(await two.write("register.json", "b", {isNew: true}), false);
  const seen = await two.readFresh("register.json");
  assert.equal(await one.write("register.json", "c", {tag: seen.tag}), true);
  assert.equal(await two.write("register.json", "d", {tag: seen.tag}), false);
  assert.equal((await one.readFresh("register.json")).text, "c");
  assert.equal(await one.readFresh("shops/noor.json"), null);
});

test("vercel.json gives every plain file the headers the service gives it, and leaves the rest to the function", () => {
  const cdn = new CdnStandIn(() => 0, RULES, FILES);
  const pages = new ShopPages();
  const plain = [...FILES.keys()].filter((name) => name.startsWith("public/")).map((name) => name.slice("public/".length));
  assert.deepEqual(plain.sort(), [...pages.shared().keys(), ...pages.runtime().map((entry) => entry.path)].sort());
  for (const file of plain) {
    const {"Content-Type": type, ...headers} = pages.headers(file);
    assert.deepEqual(cdn.headersOf(`/${file}`), headers, file);
    // In the fallback's form a shop's runtime is a folder down.
    if (file.startsWith("runtime/")) {
      assert.deepEqual([cdn.headersOf(`/noor/${file}`), cdn.fileOf(`/noor/${file}`)], [headers, `public/${file}`], file);
    }
  }
  for (const path of ["/", "/noor/", "/member.json", "/noor/member.json", "/member-data.js", "/v1/shops/noor", "/v1/sweep", "/noor_agent.network.json"]) {
    assert.deepEqual([cdn.headersOf(path), cdn.fileOf(path)], [{}, null], path);
  }
  assert.deepEqual(RULES.rewrites.at(-1), {source: "/(.*)", destination: "/api/shops"});
  assert.deepEqual(RULES.crons, [{path: "/v1/sweep", schedule: "17 4 * * *"}]);
});

test("the project has the service's own modules, two packages, and nothing else of the repository", async () => {
  const names = [...FILES.keys()];
  assert.ok(names.includes("api/shops.mjs") && names.includes("services/shops/src/shops.mjs"));
  for (const name of names) {
    assert.match(name, /^(api\/shops\.mjs|vercel\.json|package\.json|public\/|services\/shops\/(src|deploy)\/[a-z-]+\.mjs$|services\/arbiter\/src\/address-guard\.mjs$|sites\/desk\/js\/[a-z-]+\.js$)/);
  }
  const text = names.map((name) => String(FILES.get(name))).join("\n");
  assert.doesNotMatch(text, /BEGIN (RSA |EC )?PRIVATE KEY|"d":\s*"[A-Za-z0-9_-]{40,}"/);
  assert.deepEqual(Object.keys(JSON.parse(FILES.get("package.json")).dependencies), ["@vercel/blob", "@vercel/functions"]);
  assert.deepEqual([...ENTRY.matchAll(/from "([^"]+)"/g)].map((match) => match[1]), ["@vercel/blob", "@vercel/functions", "../services/shops/deploy/function.mjs"]);
  await assert.rejects(modules("services/shops/tests/nothing.mjs"));
});
