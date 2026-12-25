// A stranger's shop on an address of their own (p48): the package "Move to my own address" gives
// must work on the hosts people use, with nothing added by hand.
// - The hosts: Vercel, Netlify, Cloudflare Pages and GitHub Pages as their documentation
//   describes them (tests/member_host.mjs, LIKE), and GitHub Pages in a sub-folder. On each,
//   the street reads the shop from another origin, every script has a script's type, the
//   sandbox's worker keeps its own policy, and a file that is not there is a 404.
// - The words when a host keeps the files from other sites: what to do, for each of them.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { BASE, Directory } from "./site_harness.mjs";
import { MemberHost } from "./member_host.mjs";
import { browserFetch, movedShop } from "./moved_shop.mjs";
import { MemberAddress } from "../js/member-address.js";

const ROOT = new URL("../../../", import.meta.url);
const LOCAL_PAGE = `${BASE}/`;

/**
 * The design's shop (design/t28/create/lib/sample-shop.json): QA data, not a person.
 */
const SHOP = JSON.parse(await readFile(new URL("design/t28/create/lib/sample-shop.json", ROOT), "utf8")).shop;
const MOVED = await movedShop(SHOP);
process.on("exit", () => rmSync(MOVED.root, {recursive: true, force: true}));

/**
 * The policy the sandbox's worker must be served with: it runs scripts it makes itself, which
 * the page's own policy refuses.
 */
const WORKER_POLICY = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * Serve a folder as one host would, for the length of a test.
 *
 * :param t: The test's context.
 * :param folder: What is published there.
 * :param options: MemberHost's options.
 * :return: {host, base}: the host and its address, with no slash at the end.
 */
async function serve(t, folder, options) {
  const host = new MemberHost(folder, options);
  const port = await host.listen(0, "127.0.0.1");
  t.after(() => host.close());
  return {host: host, base: `http://127.0.0.1:${port}`};
}

// ------------------------------------------------------------------ the hosts

for (const [name, options, sub] of [
  ["Vercel", {}, ""],
  ["Netlify", {like: "netlify"}, ""],
  ["Cloudflare Pages", {like: "cloudflare"}, ""],
  ["GitHub Pages, in a sub-folder", {like: "github"}, "shop/"],
]) {
  test(`the package works as it is on ${name}: read from the street, scripts run, a missing file is a 404`, async (t) => {
    Directory.setAdded([]);
    let folder = MOVED.folder;
    if (sub) {
      folder = path.join(MOVED.root, "published");
      await mkdir(folder, {recursive: true});
      await cp(MOVED.folder, path.join(folder, sub), {recursive: true});
      // GitHub reads .nojekyll and 404.html at the top of what is published: the repository
      // named "shop" is that top, and its address has /shop/ before it.
      for (const file of [".nojekyll", "404.html"]) {
        await cp(path.join(MOVED.folder, file), path.join(folder, file));
      }
      t.after(() => rm(folder, {recursive: true, force: true}));
    }
    const {base} = await serve(t, folder, options);
    const site = `${base}/${sub}`;
    const read = await MemberAddress.read(site, {pageUrl: LOCAL_PAGE, fetch: browserFetch});
    assert.equal(read.ok, true, read.reason);
    assert.equal(read.data.name, SHOP.name);
    // The other files another agent site reads.
    for (const file of [`${SHOP.handle}_agent.network.json`, "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"]) {
      const response = await browserFetch(`${site}${file}`);
      assert.equal(response.status, 200, file);
      await response.json();
    }
    // Scripts, each with a type a browser runs, wherever the host leaves .mjs without one.
    for (const file of ["site.js", "runtime/langchain-runner.mjs", "runtime/generated/graph.gen.mjs", "runtime/generated/sly_data.gen.mjs", "runtime/generated/validation.gen.mjs"]) {
      const response = await fetch(`${site}${file}`);
      assert.equal(response.status, 200, file);
      assert.match(response.headers.get("content-type"), /^text\/javascript/, file);
      await response.body.cancel();
    }
    // The worker's own policy, whole; the page's would keep it from starting.
    if (!sub) {
      assert.equal((await fetch(`${site}runtime/sandbox-worker.js`)).headers.get("content-security-policy"), WORKER_POLICY);
    }
    // The page the street's frame loads, wherever the host sends its address on to.
    const bridge = await fetch(`${site}bridge/action-bridge.html`);
    assert.equal(bridge.status, 200);
    assert.match(bridge.headers.get("content-type"), /^text\/html/);
    assert.match(await bridge.text(), /Action bridge/);
    // What is not there is not there: Tally House takes a 404 as "no sealed terms".
    const missing = await fetch(`${site}sealed-terms.json`);
    assert.equal(missing.status, 404, "sealed-terms.json");
    await missing.body.cancel();
  });
}

test("the package holds what each host reads, and no header is given twice for one file", async () => {
  const headers = MemberHost.parseHeaders(await readFile(path.join(MOVED.folder, "_headers"), "utf8"));
  // Netlify and Cloudflare Pages join a header that two rules give one file: "*, *" is no
  // permission at all, and two policies together would stop the sandbox's worker.
  const all = headers.find((rule) => rule.source === "/*");
  assert.deepEqual(all.headers.map((entry) => entry.key).sort(), ["Access-Control-Allow-Origin", "Cache-Control", "X-Content-Type-Options", "X-Robots-Tag"]);
  const names = new Set(all.headers.map((entry) => entry.key));
  const sources = headers.map((rule) => rule.source);
  assert.equal(new Set(sources).size, sources.length);
  for (const rule of headers.filter((entry) => entry !== all)) {
    assert.ok(!rule.source.includes("*"), `${rule.source} is one file`);
    assert.ok(rule.headers.every((entry) => !names.has(entry.key)), rule.source);
  }
  // The same words as vercel.json's.
  const vercel = JSON.parse(await readFile(path.join(MOVED.folder, "vercel.json"), "utf8")).headers;
  const everywhere = vercel.find((rule) => rule.source === "/(.*)").headers;
  assert.deepEqual(all.headers.filter((entry) => entry.key !== "Access-Control-Allow-Origin"), everywhere);
  // 404.html stands alone: nothing to load, and no script.
  const page = await readFile(path.join(MOVED.folder, "404.html"), "utf8");
  assert.match(page, /<title>Not here: Noor Haddad<\/title>/);
  assert.ok(!/<script|<link|<img|src=|href=/.test(page), "404.html loads nothing");
  assert.equal(await readFile(path.join(MOVED.folder, ".nojekyll"), "utf8"), "");
});

test("a host that keeps the files from other sites: the street says what to do on the common ones", async (t) => {
  Directory.setAdded([]);
  const {base} = await serve(t, MOVED.folder, {like: "plain"});
  const read = await MemberAddress.read(base, {pageUrl: LOCAL_PAGE, fetch: browserFetch});
  assert.equal(read.kind, "blocked");
  const host = new URL(base).host;
  assert.equal(read.reason, `Your browser could not read agent-manifest.json from ${host}: it is not at that address, the site asks visitors to sign in, or the host keeps its files from other sites. For a moved shop, put its _headers file (Netlify, Cloudflare Pages) or vercel.json (Vercel) next to index.html at the top of the site, and open the address in a private window to check that no one has to sign in.`);
});
