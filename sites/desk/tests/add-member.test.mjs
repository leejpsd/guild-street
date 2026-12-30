// "Add a member by address" (js/member-address.js, js/added-members.js, js/add-member.js, the
// board's addedChanged()): another site's member, such as a shop moved with "Move to my own
// address", goes on the board by its site's address and from there takes the path every
// member takes.
// - The address: https, http only for this computer while the page is on it too, nothing
//   private and no port of its own on a public page, the folder read from a file or network
//   name, the page's own site refused.
// - The read: GET only, no cookies, credentials or referrer, redirects followed to the site
//   where agent-manifest.json is, at most 64 KB and 8 seconds a file; each failure told apart
//   (unreachable, blocked by the browser, not a member's site, a failed check with its fields,
//   too large, too slow, a member already on the board, a handle taken, the list full).
// - Kept in this browser like the shop; on the board under each package they take, with their
//   address, ticked when added, never by the default ticks, off in a recorded run.
// - End to end, with no model: a moved shop served on another local origin with its own
//   vercel.json headers is added by address, asked through the real runtime and connector (a
//   scripted model answers for its agent; its bridge's reads run its own code), teamed, and
//   settled by a real local Tally House that reads the shop's member.json over HTTP; the page
//   checks the signed sheet with the pinned key.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { cp, readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { App, AssistantMount, BASE, DeskHarness, Directory, SettleStep, SettleTerms } from "./site_harness.mjs";
import { DeskEngine } from "./member_fixtures.mjs";
import { MemberHost } from "./member_host.mjs";
import { movedShop } from "./moved_shop.mjs";
import { LlmClient } from "../runtime/llm.js";
import { AddedMembers } from "../js/added-members.js";
import { MemberAddress } from "../js/member-address.js";
import { ShopData } from "../js/shop-data.js";
// The arbiter itself: Node tests may import across folders; the pages do not.
import { createArbiterHandler } from "../../../services/arbiter/server.mjs";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { createGuardedFetch } from "../../../services/arbiter/src/guarded-fetch.mjs";
import { verifyReceipt } from "../../../services/arbiter/src/verify.js";
import { makeKeys } from "../../../services/arbiter/tests/helpers.mjs";

// The step's view imports the board, which the harness loads once its stand-in page is in place.
const { AddMember } = await import("../js/add-member.js");
const { KeepSheet } = await import("../js/keep-sheet.js");
const { MemberCalls } = await import("../js/member-calls.js");

const ROOT = new URL("../../../", import.meta.url);

/**
 * This page's address in these tests (on this computer), and Guild Street's public one.
 */
const LOCAL_PAGE = `${BASE}/`;
const PUBLIC_PAGE = "https://guildstreet.site/";

/**
 * The design's shop (design/t28/create/lib/sample-shop.json): QA data, not a person.
 */
const SHOP = JSON.parse(await readFile(new URL("design/t28/create/lib/sample-shop.json", ROOT), "utf8")).shop;

const MOVED = await movedShop(SHOP);
const MANIFEST = JSON.parse(await readFile(path.join(MOVED.folder, "agent-manifest.json"), "utf8"));
const MEMBER = JSON.parse(await readFile(path.join(MOVED.folder, "member.json"), "utf8"));
// The moved shop's folder goes with the tests.
process.on("exit", () => rmSync(MOVED.root, {recursive: true, force: true}));

/**
 * The same shop, which also takes the kind of work only shops may (shared/shop-kinds.json).
 */
const PLANNING = {id: "planning", label: "Product planning", hours: {small: 6, standard: 20, large: 50}};
const MOVED_TOO = await movedShop({...SHOP, packages: [PLANNING, ...SHOP.packages]});
process.on("exit", () => rmSync(MOVED_TOO.root, {recursive: true, force: true}));

/**
 * A web of JSON files for MemberAddress.read(), with every request logged.
 *
 * :param files: {url: value}: a value is JSON, or a function (init) => Response (or throws).
 * :return: {fetch, calls}.
 */
function fakeWeb(files) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const text = String(url);
    calls.push({url: text, init: init});
    const value = files[text];
    if (typeof value === "function") {
      return value(init);
    }
    if (value === undefined) {
      return new Response("Not found", {status: 404});
    }
    return new Response(typeof value === "string" ? value : JSON.stringify(value), {status: 200, headers: {"content-type": "application/json"}});
  };
  return {fetch: fetcher, calls: calls};
}

/**
 * A response that says it came from another address, as a followed redirect does.
 *
 * :param body: The JSON value.
 * :param url: The address it ended at.
 * :return: The response.
 */
function movedResponse(body, url) {
  const response = new Response(JSON.stringify(body), {status: 200});
  Object.defineProperty(response, "url", {value: url});
  return response;
}

/**
 * The shop's two files at one site, for fakeWeb().
 *
 * :param site: The site, ending in "/".
 * :param changes: {manifest, member}: changed copies.
 * :return: The files.
 */
function shopFiles(site, changes = {}) {
  return {
    [`${site}agent-manifest.json`]: changes.manifest || MANIFEST,
    [`${site}member.json`]: changes.member || MEMBER,
  };
}

/**
 * Every text under an element, joined.
 *
 * :param element: A stand-in element.
 * :return: The text.
 */
const text = (element) => DeskHarness.allTexts(element).join(" ");

/**
 * Put the board in a state: a request, these packages, members found, nothing asked.
 *
 * :param packages: The packages.
 */
function board(packages) {
  App.page.selected = [];
  App.page.round = null;
  App.page.replay = null;
  assert.equal(App.page.recordRequest({request: "A landing page for our bakery.", deadline: App.dates()[4].date}).ok, true);
  assert.equal(App.page.setWorkPackages(packages).ok, true);
  assert.equal(App.page.findCandidates().ok, true);
}

const DESIGN = {kind: "design", size: "standard", label: "Landing page design"};
const BUILD = {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"};

// ------------------------------------------------------------------ the address

test("an address is the member's site folder: https by default, http only for this computer from this computer", () => {
  const site = (typed, page = LOCAL_PAGE) => {
    const result = MemberAddress.normalize(typed, page);
    return result.ok ? result.site : `${result.kind}: ${result.reason}`;
  };
  assert.equal(site("noor-shop.vercel.app"), "https://noor-shop.vercel.app/");
  assert.equal(site("  https://noor-shop.vercel.app  "), "https://noor-shop.vercel.app/");
  assert.equal(site("https://noor-shop.vercel.app/index.html?from=x#top"), "https://noor-shop.vercel.app/");
  assert.equal(site("https://noor-shop.vercel.app/noorhaddad_agent"), "https://noor-shop.vercel.app/");
  assert.equal(site("https://noor-shop.vercel.app/member.json"), "https://noor-shop.vercel.app/");
  assert.equal(site("https://example.com/shops/noor"), "https://example.com/shops/noor/");
  assert.equal(site("https://example.com/shops/noor/"), "https://example.com/shops/noor/");
  assert.equal(site("HTTPS://Noor-Shop.Vercel.App"), "https://noor-shop.vercel.app/");
  // On this computer, a site on it may use http.
  assert.equal(site("http://localhost:8087"), "http://localhost:8087/");
  assert.equal(site("http://127.0.0.1:8087/"), "http://127.0.0.1:8087/");
  assert.equal(site("http://[::1]:8087/"), "http://[::1]:8087/");
  // Refused, each with its reason.
  const refusals = [
    ["http://noor-shop.vercel.app/", LOCAL_PAGE, "Use the site's https:// address. Only a site on this computer (localhost, 127.0.0.1 or [::1]) may use http://."],
    ["ftp://noor-shop.vercel.app/", LOCAL_PAGE, "Use the site's https:// address."],
    ["https://noor:secret@noor-shop.vercel.app/", LOCAL_PAGE, "Leave the user name and password out of the address."],
    ["", LOCAL_PAGE, "Paste the address of the member's site first."],
    ["noor shop", LOCAL_PAGE, "That is not a web address. Paste the address of the member's site, such as https://noor-shop.vercel.app/."],
    ["https://", LOCAL_PAGE, "That is not a web address. Paste the address of the member's site, such as https://noor-shop.vercel.app/."],
    [`https://${"a".repeat(300)}.example/`, LOCAL_PAGE, "That address is over 300 characters. Paste the address of the member's site."],
    ["http://127.0.0.1:8080/my-shop/", LOCAL_PAGE, "That is this page's own site, not a member's."],
    // Guild Street's public page: Tally House reads only public sites on the standard port.
    ["http://localhost:8087/", PUBLIC_PAGE, "Use the site's https:// address."],
    ["https://localhost/", PUBLIC_PAGE, "That address is on this computer or a private network. Tally House reads members' sites from the internet, so use the site's public https:// address."],
    ["https://shop.localhost/", PUBLIC_PAGE, null],
    ["https://192.168.1.4/", PUBLIC_PAGE, null],
    ["https://10.0.0.7/", PUBLIC_PAGE, null],
    ["https://172.20.1.1/", PUBLIC_PAGE, null],
    ["https://169.254.169.254/", PUBLIC_PAGE, null],
    ["https://[::1]/", PUBLIC_PAGE, null],
    ["https://[fd12::1]/", PUBLIC_PAGE, null],
    ["https://[::ffff:127.0.0.1]/", PUBLIC_PAGE, null],
    ["https://noor-shop.vercel.app:8443/", PUBLIC_PAGE, "Use the address without a port number: Tally House reads members' sites only on the standard https port."],
    ["https://guildstreet.site/my-shop/", PUBLIC_PAGE, "That is this page's own site, not a member's."],
  ];
  for (const [typed, page, reason] of refusals) {
    const result = MemberAddress.normalize(typed, page);
    assert.equal(result.ok, false, typed);
    assert.equal(result.kind, "address", typed);
    assert.equal(result.reason, reason === null ? "That address is on this computer or a private network. Tally House reads members' sites from the internet, so use the site's public https:// address." : reason, typed);
  }
  // A public address on the public page, and on the standard port written out.
  assert.equal(site("https://noor-shop.vercel.app:443/", PUBLIC_PAGE), "https://noor-shop.vercel.app/");
  assert.equal(site("https://93.184.215.14/shop/", PUBLIC_PAGE), "https://93.184.215.14/shop/");
});

// ------------------------------------------------------------------ the read

test("a moved shop's files pass the generator's checks, read with GET only, no credentials and no referrer", async () => {
  Directory.setAdded([]);
  const web = fakeWeb(shopFiles("https://noor-shop.vercel.app/"));
  const result = await MemberAddress.read("noor-shop.vercel.app", {pageUrl: PUBLIC_PAGE, fetch: web.fetch});
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.site, "https://noor-shop.vercel.app/");
  assert.equal(result.networkUrl, "https://noor-shop.vercel.app/noorhaddad_agent");
  assert.equal(result.moved, false);
  assert.deepEqual(result.data, MEMBER);
  assert.deepEqual(result.entry, {
    handle: "noorhaddad", name: "Noor Haddad", sample: false, roles: ["Web designer"], skills: ["Web design", "Mobile layouts"],
    kinds: ["design"], hours: {design: {small: 8, standard: 18, large: 40}}, minHours: 1, rate: {amount: 55, currency: "USD"},
    siteUrl: "https://noor-shop.vercel.app/", networkUrl: "https://noor-shop.vercel.app/noorhaddad_agent", added: true,
  });
  assert.deepEqual(web.calls.map((call) => call.url), ["https://noor-shop.vercel.app/agent-manifest.json", "https://noor-shop.vercel.app/member.json"]);
  for (const call of web.calls) {
    assert.equal(call.init.method, "GET");
    assert.equal(call.init.credentials, "omit");
    assert.equal(call.init.referrerPolicy, "no-referrer");
    assert.equal(call.init.redirect, "follow");
    assert.equal(call.init.cache, "no-store");
    assert.equal(call.init.headers, undefined);
    assert.ok(call.init.signal instanceof AbortSignal);
  }
});

test("each failure says which it is and what to do next", async () => {
  Directory.setAdded([]);
  const site = "https://noor-shop.example/";
  const cases = [];
  const check = async (name, files, kind, reason, options = {}) => {
    const web = fakeWeb(files);
    const result = await MemberAddress.read(options.typed || site, {pageUrl: options.page || PUBLIC_PAGE, fetch: web.fetch, timeoutMs: options.timeoutMs});
    assert.equal(result.ok, false, name);
    assert.equal(result.kind, kind, `${name}: ${result.reason}`);
    if (reason instanceof RegExp) {
      assert.match(result.reason, reason, name);
    } else {
      assert.equal(result.reason, reason, name);
    }
    assert.ok(!/[<>{}]/.test(result.reason), name);
    cases.push(kind);
    return {result: result, web: web};
  };
  const down = () => {
    throw new TypeError("Failed to fetch");
  };
  // Not reached: the read fails, and so does a read that does not ask to see the answer.
  await check("unreachable", {[`${site}agent-manifest.json`]: down}, "unreachable", "Could not reach noor-shop.example: the site is down, or the address is wrong. Check it and try again.");
  // Blocked by the browser: the site answers a read that does not see the answer.
  const blocked = await check("blocked", {[`${site}agent-manifest.json`]: (init) => (init.mode === "no-cors" ? new Response(null, {status: 200}) : down())},
    "blocked", "Your browser could not read agent-manifest.json from noor-shop.example: it is not at that address, the site asks visitors to sign in, or the host keeps its files from other sites. For a moved shop, put its _headers file (Netlify, Cloudflare Pages) or vercel.json (Vercel) next to index.html at the top of the site, and open the address in a private window to check that no one has to sign in.");
  assert.deepEqual(blocked.web.calls.map((call) => [call.init.mode || "cors", call.init.credentials, call.init.method]), [["cors", "omit", "GET"], ["no-cors", "omit", "GET"]]);
  await check("member.json blocked", {...shopFiles(site), [`${site}member.json`]: (init) => (init.mode === "no-cors" ? new Response(null, {status: 200}) : down())},
    "blocked", /^Your browser could not read member\.json from noor-shop\.example: it is not at that address, the site asks visitors to sign in, or/);
  // D6 (pre-deploy QA 12/17): a wrong path on a member's site. Its 404 has no header that lets
  // other sites read it, so the browser hides it as it hides a blocked file; the site's own root
  // has a member's agent-manifest.json, so the visitor is told to paste the root instead.
  const missing = await check("wrong path", {...shopFiles(site), [`${site}missing/agent-manifest.json`]: (init) => (init.mode === "no-cors" ? new Response("Not found", {status: 404}) : down())},
    "not-member", "noor-shop.example/missing has no agent-manifest.json this page can read, but noor-shop.example has a Guild Street member's. If that is the member's site, paste noor-shop.example.", {typed: `${site}missing/`});
  assert.deepEqual(missing.web.calls.map((call) => [call.url, call.init.mode || "cors"]), [
    [`${site}missing/agent-manifest.json`, "cors"], [`${site}missing/agent-manifest.json`, "no-cors"], [`${site}agent-manifest.json`, "cors"]]);
  // the root has no member's manifest either: the plain words, one read more
  const bare = await check("wrong path, no member at the root", {[`${site}missing/agent-manifest.json`]: (init) => (init.mode === "no-cors" ? new Response("Not found", {status: 404}) : down())},
    "blocked", /^Your browser could not read agent-manifest\.json from noor-shop\.example: it is not at that address, the site asks visitors to sign in, or the host keeps its files from other sites\./, {typed: `${site}missing/`});
  assert.equal(bare.web.calls.length, 3);
  // the root's member is on the street already: said so, not offered
  const minaSite = Directory.MEMBERS.find((member) => member.handle === "mina").siteUrl;
  const onStreet = await check("wrong path, the root on the street", {[`${minaSite}agent-manifest.json`]: MANIFEST, [`${minaSite}missing/agent-manifest.json`]: (init) => (init.mode === "no-cors" ? new Response("Not found", {status: 404}) : down())},
    "duplicate", /^localhost:8081\/missing has no agent-manifest\.json this page can read\. Mina Park is already on the street, at localhost:8081\.$/, {typed: `${minaSite}missing/`, page: LOCAL_PAGE});
  assert.equal(onStreet.result.handle, "mina");
  // Too slow: no answer within the time.
  const silent = (init) => new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  await check("timeout", {[`${site}agent-manifest.json`]: silent}, "timeout", "noor-shop.example did not send agent-manifest.json within 8 seconds. Try again, or check the address.", {timeoutMs: 30});
  // Too large, by its length and by what arrives.
  const big = "x".repeat(MemberAddress.MAX_BYTES + 1);
  await check("too large", {[`${site}agent-manifest.json`]: () => new Response(big, {status: 200, headers: {"content-length": String(big.length)}})},
    "too-large", "noor-shop.example's agent-manifest.json is over 64 KB, more than this page reads of one file. A member's file is far smaller: check the address.");
  await check("too large, unannounced", {...shopFiles(site), [`${site}member.json`]: () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(big));
      controller.close();
    },
  }), {status: 200})}, "too-large", /^noor-shop\.example's member\.json is over 64 KB/);
  // The site answers, with an error.
  await check("server error", {[`${site}agent-manifest.json`]: () => new Response("Down", {status: 503})}, "unreachable", "noor-shop.example answered HTTP 503 for agent-manifest.json. Try again later, or check the address.");
  // Not a Guild Street member's site.
  await check("no manifest", {}, "not-member", "noor-shop.example has no agent-manifest.json, so it is not an agent site. Paste the address of the member's own page.");
  await check("an HTML page", {[`${site}agent-manifest.json`]: "<!doctype html><title>Shop</title>"}, "not-member", "noor-shop.example's agent-manifest.json is not JSON, so it is not a Guild Street member's site.");
  await check("not a manifest", {[`${site}agent-manifest.json`]: [1, 2]}, "not-member", "noor-shop.example has an agent-manifest.json this page cannot read as one, so it is not a Guild Street member's site.");
  const untagged = {...MANIFEST, networks: MANIFEST.networks.map((network) => ({...network, tags: ["agentified-website"]}))};
  await check("another agent site", shopFiles(site, {manifest: untagged}), "not-member", "noor-shop.example is an agent site, but not a Guild Street member's: its agent-manifest.json names no network tagged \"guild-member\".");
  await check("no member.json", {[`${site}agent-manifest.json`]: MANIFEST}, "not-member", "noor-shop.example is an agent site with no member.json, so it is not a Guild Street member's site.");
  await check("member.json not data", shopFiles(site, {member: ["noorhaddad"]}), "not-member", "noor-shop.example has a member.json that is not a member's data, so it is not a Guild Street member's site.");
  // The generator's checks fail, with the fields.
  const bad = await check("check fails", shopFiles(site, {member: {...MEMBER, name: "Noor <b>Haddad</b>", rate: {...MEMBER.rate, amount: -5}}}),
    "invalid", "noor-shop.example's member.json does not pass Guild Street's member check: \"name\" must not contain braces, angle brackets, backticks, triple quotes or line breaks. Also check \"rate.amount\".");
  assert.deepEqual(bad.result.fields, ["name", "rate.amount"]);
  const extra = await check("unknown field", shopFiles(site, {member: {...MEMBER, privateFloor: 40}}), "invalid", /does not pass Guild Street's member check: unknown field "privateFloor"/);
  assert.deepEqual(extra.result.fields, ["privateFloor"]);
  await check("another network", shopFiles(site, {member: {...MEMBER, handle: "noor"}}), "invalid", "noor-shop.example's agent-manifest.json has no guild-member network named noor_agent, the one for the member in its member.json.");
  const unbridged = {...MANIFEST, actions: {...MANIFEST.actions, bridge: undefined}};
  await check("no bridge", shopFiles(site, {manifest: unbridged}), "invalid", "noor-shop.example's agent-manifest.json shares no bridge for get_profile and quote_work, so this page could not check its answers.");
  // Only work the board has none of (tests/shop-kinds.test.mjs has the rest).
  await check("no work of the board's", shopFiles(site, {member: {...MEMBER, packages: [], alsoTakes: [PLANNING]}}), "no-work",
    "Found Noor Haddad at noor-shop.example. They take product planning only, and this board has no such work, so they can't be asked here. Ask them on their own page.");
  // Already on the board, or a handle the board has: Tally House tells members apart by it.
  const mina = Directory.MEMBERS.find((member) => member.handle === "mina");
  const before = await check("a street member", {}, "duplicate", `Mina Park is already on the street, at ${new URL(mina.siteUrl).host}.`, {typed: mina.siteUrl, page: LOCAL_PAGE});
  assert.equal(before.web.calls.length, 0, "Nothing is read for a site already on the board.");
  const minaManifest = {...MANIFEST, networks: [{...MANIFEST.networks[0], name: "mina_agent"}]};
  await check("Mina's handle elsewhere", shopFiles(site, {manifest: minaManifest, member: {...MEMBER, handle: "mina"}}), "clash",
    `This site's member has the handle "mina", the same as Mina Park (${new URL(mina.siteUrl).host}). Two members on one board can't share a handle: Tally House tells them apart by it. Its owner can open the shop on Guild Street again and download it again: a new shop gets a handle of its own.`);
  const yoursManifest = {...MANIFEST, networks: [{...MANIFEST.networks[0], name: "yours_agent"}]};
  await check("the board's own handle", shopFiles(site, {manifest: yoursManifest, member: {...MEMBER, handle: "yours"}}), "clash",
    "This site's member has the handle \"yours\", which Guild Street keeps for its own use, so this board can't list them.");
  // Added already, at this address; and a full list.
  Directory.setAdded([Directory.addedFrom(MEMBER, site)]);
  await check("added already", shopFiles(site), "duplicate", "You already added Noor Haddad from this address. To read their site again, remove them first.");
  await check("same handle, another address", shopFiles("https://noor-two.example/"), "clash", /the same as Noor Haddad \(noor-shop\.example\)\. Two members .* apart by it\. If this is the same shop at a new address, remove the other one first\. If not, its owner can open the shop on Guild Street again/, {typed: "https://noor-two.example/"});
  Directory.setAdded(["a", "b", "c", "d"].map((letter) => Directory.addedFrom({...MEMBER, handle: `shop${letter}`}, `https://${letter}.example/`)));
  const full = await check("full", shopFiles("https://e.example/"), "full", "You can add up to 4 members by address. Remove one first.", {typed: "https://e.example/"});
  assert.equal(full.web.calls.length, 0);
  Directory.setAdded([]);
  // Every kind but "address" (above) is told apart here.
  assert.deepEqual([...new Set(cases)].sort(), MemberAddress.KINDS.filter((kind) => kind !== "address").sort());
});

test("a redirect is followed; where agent-manifest.json ends up is the member's site, checked like the typed address", async () => {
  Directory.setAdded([]);
  const typed = "https://noor.example/";
  const final = "https://www.noor.example/shop/";
  const web = fakeWeb({
    [`${typed}agent-manifest.json`]: () => movedResponse(MANIFEST, `${final}agent-manifest.json`),
    ...shopFiles(final),
  });
  const result = await MemberAddress.read(typed, {pageUrl: PUBLIC_PAGE, fetch: web.fetch});
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.site, final);
  assert.equal(result.typed, typed);
  assert.equal(result.moved, true);
  assert.equal(result.networkUrl, `${final}noorhaddad_agent`);
  // member.json is read where agent-manifest.json was, never at the typed address.
  assert.deepEqual(web.calls.map((call) => call.url), [`${typed}agent-manifest.json`, `${final}member.json`]);
  const view = AddMember.foundText(result, [], {packages: [], packageOf: () => null});
  assert.equal(view, "Found Noor Haddad (Web designer) at www.noor.example/shop. noor.example sends visitors there. No package on this board is design work, so they are not ticked.");
  // Sent on to this computer, or to plain http, from the public page: refused as an address.
  const toLocal = fakeWeb({[`${typed}agent-manifest.json`]: () => movedResponse(MANIFEST, "http://localhost:8087/agent-manifest.json")});
  const local = await MemberAddress.read(typed, {pageUrl: PUBLIC_PAGE, fetch: toLocal.fetch});
  assert.deepEqual([local.kind, local.reason], ["address", "noor.example sends this page on to http://localhost:8087. Use the site's https:// address."]);
  // Sent on to a page that is not the file, or member.json sent elsewhere.
  const toPage = fakeWeb({[`${typed}agent-manifest.json`]: () => movedResponse(MANIFEST, "https://noor.example/welcome")});
  assert.equal((await MemberAddress.read(typed, {pageUrl: PUBLIC_PAGE, fetch: toPage.fetch})).kind, "not-member");
  const split = fakeWeb({...shopFiles(typed), [`${typed}member.json`]: () => movedResponse(MEMBER, "https://elsewhere.example/member.json")});
  const apart = await MemberAddress.read(typed, {pageUrl: PUBLIC_PAGE, fetch: split.fetch});
  assert.deepEqual([apart.kind, apart.fields], ["invalid", ["member.json"]]);
  // Sent on to a member already on the board.
  const minaSite = "https://mina.guildstreet.site/";
  const saved = Directory.MEMBERS;
  Directory.MEMBERS = [...saved, {...saved[0], handle: "minaprod", name: "Mina Park", siteUrl: minaSite}];
  try {
    const toMina = fakeWeb({[`${typed}agent-manifest.json`]: () => movedResponse(MANIFEST, `${minaSite}agent-manifest.json`)});
    const again = await MemberAddress.read(typed, {pageUrl: PUBLIC_PAGE, fetch: toMina.fetch});
    assert.deepEqual([again.kind, again.reason], ["duplicate", "Mina Park is already on the street, at mina.guildstreet.site."]);
  } finally {
    Directory.MEMBERS = saved;
  }
});

// ------------------------------------------------------------------ kept in this browser

/**
 * A storage stand-in.
 *
 * :param options: {full}: true to refuse every write after the probe.
 * :return: The store, with its map.
 */
function storage(options = {}) {
  const map = new Map();
  return {
    map: map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (options.full && !key.endsWith(".probe")) {
        throw new Error("QuotaExceededError");
      }
      map.set(key, String(value));
    },
    removeItem: (key) => map.delete(key),
  };
}

test("two shops with one name, or with no Latin letter in either, are both added to one board (p48)", async () => {
  Directory.setAdded([]);
  const store = new AddedMembers({}, LOCAL_PAGE);
  for (const [index, name] of ["김민아", "이수진", "Alex Kim", "Alex Kim"].entries()) {
    const handle = ShopData.handleFrom(name, Directory.MEMBERS.map((member) => member.handle), ShopData.newTail());
    const site = `https://shop-${index}.example/`;
    const manifest = {...MANIFEST, networks: [{...MANIFEST.networks[0], name: `${handle}_agent`}]};
    const web = fakeWeb(shopFiles(site, {manifest: manifest, member: {...MEMBER, handle: handle, name: name}}));
    const read = await MemberAddress.read(site, {pageUrl: PUBLIC_PAGE, fetch: web.fetch});
    assert.equal(read.ok, true, read.reason);
    assert.equal(store.add({site: read.site, data: read.data}), true);
    Directory.setAdded(store.entries());
  }
  assert.deepEqual(Directory.added.map((member) => member.name), ["김민아", "이수진", "Alex Kim", "Alex Kim"]);
  assert.equal(new Set(Directory.added.map((member) => member.networkUrl)).size, 4);
  Directory.setAdded([]);
});

test("added members are kept in this browser like the shop, and read back only while they still pass", () => {
  const local = storage();
  const store = new AddedMembers({local: local, session: storage()}, LOCAL_PAGE);
  assert.equal(store.kept, "local");
  assert.equal(store.add({site: "https://noor-shop.vercel.app/", data: MEMBER}, new Date("2026-12-16T10:00:00Z")), true);
  // Not twice, by site or handle.
  assert.equal(store.add({site: "https://noor-shop.vercel.app/", data: MEMBER}), false);
  assert.equal(store.add({site: "https://noor-two.example/", data: MEMBER}), false);
  const record = JSON.parse(local.map.get(AddedMembers.KEY));
  assert.deepEqual(record, {v: 1, members: [{site: "https://noor-shop.vercel.app/", addedAt: "2026-12-16T10:00:00.000Z", data: MEMBER}]});
  assert.deepEqual(new AddedMembers({local: local}, LOCAL_PAGE).entries(), [Directory.addedFrom(MEMBER, "https://noor-shop.vercel.app/")]);
  // A kept list that no longer passes keeps only what does, at most four.
  const members = [
    {site: "https://ok.example/", addedAt: "x", data: {...MEMBER, handle: "okshop"}},
    {site: "https://bad.example/", addedAt: "x", data: {...MEMBER, handle: "badshop", rate: {amount: 0, currency: "USD", per: "hour"}}},
    {site: "https://mina.example/", addedAt: "x", data: {...MEMBER, handle: "mina"}},
    {site: "https://ok.example/", addedAt: "x", data: {...MEMBER, handle: "twice"}},
    {site: "http://plain.example/", addedAt: "x", data: {...MEMBER, handle: "plain"}},
    {site: "https://b.example/", addedAt: "x", data: {...MEMBER, handle: "bshop"}},
    {site: "https://c.example/", addedAt: "x", data: {...MEMBER, handle: "cshop"}},
    {site: "https://d.example/", addedAt: "x", data: {...MEMBER, handle: "dshop"}},
    {site: "https://e.example/", addedAt: "x", data: {...MEMBER, handle: "eshop"}},
  ];
  local.map.set(AddedMembers.KEY, JSON.stringify({v: 1, members: members}));
  assert.deepEqual(new AddedMembers({local: local}, LOCAL_PAGE).entries().map((entry) => entry.handle), ["okshop", "bshop", "cshop", "dshop"]);
  local.map.set(AddedMembers.KEY, "{not json");
  assert.deepEqual(new AddedMembers({local: local}, LOCAL_PAGE).entries(), []);
  // Removed, and gone from storage.
  const again = new AddedMembers({local: storage()}, LOCAL_PAGE);
  again.add({site: "https://noor-shop.vercel.app/", data: MEMBER});
  assert.equal(again.remove("https://noor-shop.vercel.app/"), true);
  assert.equal(again.remove("https://noor-shop.vercel.app/"), false);
  assert.deepEqual(JSON.parse(again.storage.getItem(AddedMembers.KEY)).members, []);
  // Storage full or off: the session, then memory.
  const full = new AddedMembers({local: storage({full: true}), session: storage()}, LOCAL_PAGE);
  assert.equal(full.add({site: "https://noor-shop.vercel.app/", data: MEMBER}), true);
  assert.equal(full.kept, "session");
  const none = new AddedMembers({}, LOCAL_PAGE);
  assert.equal(none.kept, "memory");
  assert.equal(none.add({site: "https://noor-shop.vercel.app/", data: MEMBER}), true);
  assert.equal(none.entries().length, 1);
});

// ------------------------------------------------------------------ on the board

test("on the board: listed under the packages they take with their address, ticked when added, never by default", () => {
  Directory.setAdded([]);
  board([DESIGN, BUILD]);
  const defaults = App.page.selected.map((entry) => [entry.handle, entry.kinds]);
  const site = "https://noor-shop.vercel.app/";
  Directory.setAdded([Directory.addedFrom(MEMBER, site)]);
  try {
    // The default ticks are the directory's, as before.
    assert.deepEqual(App.page.defaultTicksNow().map((tick) => tick.handle).sort(), defaults.map((entry) => entry[0]).sort());
    const ticked = App.page.addedChanged("noorhaddad");
    assert.deepEqual(ticked, ["design"]);
    assert.deepEqual(App.page.selected[0], {handle: "noorhaddad", kinds: ["design"]});
    assert.deepEqual(App.page.selected.slice(1).map((entry) => [entry.handle, entry.kinds]), defaults);
    // The bill: first in the row, with its address and the line that says it was added.
    const card = document.getElementById("candidate-list").children[0];
    assert.equal(card.className, "member-card is-added");
    assert.ok(text(card).includes("Noor Haddad"));
    assert.ok(text(card).includes("noor-shop.vercel.app"));
    assert.ok(text(card).includes("Added by you · kept in this browser"));
    const link = card.children[0].children.find((child) => child.className === "site-address");
    assert.deepEqual([link.getAttribute("href"), link.getAttribute("rel")], [site, "noopener noreferrer"]);
    // One bill, with a box for the package they take and none for one they do not.
    assert.deepEqual(App.page.askBoxes.filter((entry) => entry.handle === "noorhaddad").map((entry) => entry.kind), ["design"]);
    assert.ok(!text(document.getElementById("candidate-list").children[1]).includes("Noor Haddad"));
    // Who will be asked: their address and their exact sentence.
    const row = document.getElementById("ask-list").children[0];
    assert.ok(text(row).includes("noor-shop.vercel.app"));
    assert.ok(text(row).includes(`Can you take a standard design package (Landing page design) due ${App.page.deadline}?`));
    // The assistant reads them as a member, marked added.
    const state = App.page.getState();
    assert.equal(state.toAsk[0].added, true);
    assert.equal(state.candidates[0].members[0].added, true);
    assert.equal(state.candidates[0].members[0].siteAddress, "noor-shop.vercel.app");
    // A site in a folder shows its folder.
    assert.equal(Directory.publicMember(Directory.addedFrom(MEMBER, "https://example.com/shops/noor/")).siteAddress, "example.com/shops/noor");
    // In a recorded run their box is off, with the reason.
    App.page.replay = {recordedOn: "2026-12-10", deadline: "2027-01-07"};
    App.page.render();
    assert.equal(App.page.canAsk("noorhaddad", "design"), false);
    const off = document.getElementById("candidate-list").children[0];
    const box = App.page.askBoxes.find((entry) => entry.handle === "noorhaddad").box;
    assert.equal(box.disabled, true);
    assert.equal(box.getAttribute("aria-describedby"), "added-recorded-noorhaddad");
    assert.ok(text(off).includes("Not in the recording: added after it was made."));
    assert.ok(!App.page.selected.some((entry) => entry.handle === "noorhaddad"), "A recorded run keeps no tick it cannot ask.");
    App.page.replay = null;
    App.page.render();
  } finally {
    // Removed: their ticks and card go.
    Directory.setAdded([]);
    App.page.addedChanged();
  }
  assert.ok(!App.page.selected.some((entry) => entry.handle === "noorhaddad"));
  assert.ok(!text(document.getElementById("candidate-list")).includes("Noor Haddad"));
});

test("the view: one field and one button, what was found, every failure in words, off in a recorded run", async () => {
  Directory.setAdded([]);
  board([DESIGN]);
  const site = "https://noor-shop.vercel.app/";
  const web = fakeWeb(shopFiles(site));
  const view = new AddMember(App.page, new AddedMembers({}, PUBLIC_PAGE), {pageUrl: PUBLIC_PAGE, fetch: web.fetch});
  view.start();
  const field = document.getElementById("add-member-address");
  const message = document.getElementById("add-member-message");
  try {
    assert.equal(document.getElementById("add-member").hidden, false);
    assert.equal(document.getElementById("added-list").hidden, true);
    field.value = "noor-shop.vercel.app";
    document.getElementById("add-member-form").dispatch("submit");
    const result = await view.finished;
    assert.equal(result.ok, true, result.reason);
    assert.equal(message.textContent, "Found Noor Haddad (Web designer) at noor-shop.vercel.app. Ticked for Landing page design.");
    assert.equal(field.value, "");
    assert.ok(App.page.isTicked("noorhaddad", "design"));
    const list = document.getElementById("added-list");
    assert.equal(list.hidden, false);
    assert.ok(text(list).includes("Noor Haddad"));
    assert.ok(text(list).includes("noor-shop.vercel.app"));
    const remove = list.children[0].children.find((child) => child.tag === "button");
    assert.equal(remove.getAttribute("aria-label"), "Remove Noor Haddad (noor-shop.vercel.app)");
    // A failure, in words, with its kind.
    field.value = "https://noor-shop.vercel.app/";
    document.getElementById("add-member-form").dispatch("submit");
    assert.equal((await view.finished).kind, "duplicate");
    assert.equal(message.textContent, "You already added Noor Haddad from this address. To read their site again, remove them first.");
    assert.equal(message.getAttribute("data-kind"), "duplicate");
    // N2 (pre-deploy QA 12/17): every failure marks the field; "Found…" and "Removed…" never do
    assert.equal(field.getAttribute("aria-invalid"), "true");
    field.value = "http://noor-shop.vercel.app/";
    document.getElementById("add-member-form").dispatch("submit");
    assert.equal((await view.finished).kind, "address");
    assert.equal(message.textContent, "Use the site's https:// address.");
    assert.equal(field.getAttribute("aria-invalid"), "true");
    // Removed: from the list, the board and this browser.
    remove.dispatch("click");
    assert.equal(message.textContent, "Removed Noor Haddad from your list.");
    assert.deepEqual(Directory.added, []);
    assert.equal(list.hidden, true);
    assert.ok(!App.page.selected.some((entry) => entry.handle === "noorhaddad"));
    // A recorded run: the field and button are off, with one line that says why.
    App.page.replay = {recordedOn: "2026-12-10", deadline: "2027-01-07"};
    App.page.render();
    assert.equal(field.disabled, true);
    assert.equal(document.getElementById("add-member-button").disabled, true);
    assert.equal(document.getElementById("add-member-recorded").hidden, false);
    assert.equal(document.getElementById("add-member-recorded").textContent, "Off in the recorded run: it replays only the recording's members.");
    assert.equal(field.getAttribute("aria-describedby"), "add-member-recorded");
    assert.equal(await view.add("noor-shop.vercel.app"), null);
    App.page.replay = null;
    App.page.render();
    assert.equal(field.disabled, false);
    assert.equal(document.getElementById("add-member-recorded").hidden, true);
  } finally {
    App.page.replay = null;
    view.stop();
    Directory.setAdded([]);
    App.page.addedChanged();
  }
});

test("the step is in the Members step's markup, and reads nothing until the visitor presses its button", async () => {
  const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const members = page.slice(page.indexOf("<section id=\"members\""), page.indexOf("<section id=\"teams\""));
  for (const part of ["<section id=\"add-member\"", "<h4 id=\"add-member-heading\">Add a member by address</h4>", "<input id=\"add-member-address\"", "<button id=\"add-member-button\" type=\"submit\">Add member</button>", "<script type=\"module\" src=\"js/add-member.js\"></script>", "<link rel=\"stylesheet\" href=\"add-member.css\">"]) {
    assert.ok(members.includes(part), part);
  }
  assert.equal(page.split("add-member.js").length, 2, "The step's script is loaded once, in its own markup.");
  // The step's own code makes no request of its own: only MemberAddress reads, through fetch.
  for (const file of ["add-member.js", "added-members.js", "member-address.js"]) {
    const source = await readFile(new URL(`../js/${file}`, import.meta.url), "utf8");
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(source), file);
    assert.ok(!/XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(source), file);
  }
  const reader = await readFile(new URL("../js/member-address.js", import.meta.url), "utf8");
  assert.equal(reader.match(/fetcher\(/g).length, 2, "One read and one check of who answered, both GET.");
  assert.ok(!/method: "(?!GET)/.test(reader));
});

// ------------------------------------------------------------------ end to end

/**
 * Start a local Tally House on a free port: the real HTTP adapter and core, reading members'
 * sites over HTTP with its own guarded fetch (private addresses allowed, as npm run
 * serve:arbiter does on this computer), with keys made in memory.
 *
 * :return: {base, keys, server, log}.
 */
async function startArbiter() {
  const keys = await makeKeys();
  const deps = {
    now: () => new Date(),
    fetchJson: createGuardedFetch({allowPrivate: true}),
    keys: keys,
    attempts: new MemoryAttemptCounter({limit: 3, windowMs: 24 * 3600000}),
    callerAttempts: new MemoryAttemptCounter({limit: 30, windowMs: 3600000}),
    issuer: "http://127.0.0.1/",
  };
  const server = http.createServer(createArbiterHandler(deps));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  return {base: base, keys: keys, server: server};
}

for (const [where, sub, moved, more] of [
  ["at the top of another origin", "", MOVED, ""],
  ["in a folder of another origin, as GitHub Pages puts it", "shops/noor/", MOVED, ""],
  ["that also takes product planning", "", MOVED_TOO, " They also take product planning: this board has no such work, so ask about it on their own page."],
]) {
test(`end to end: a moved shop ${where} is added by address, asked, teamed and settled, and the sheet checks`, async (t) => {
  // The moved shop, served as Vercel would serve it, or in a folder as GitHub Pages would.
  let published = moved.folder;
  if (sub) {
    published = path.join(moved.root, "published");
    await cp(moved.folder, path.join(published, sub), {recursive: true});
  }
  const host = new MemberHost(published, sub ? {like: "github"} : {});
  const port = await host.listen(0, "127.0.0.1");
  const site = `http://127.0.0.1:${port}/${sub}`;
  // The address as every line a person reads gives it: whole, with the folder (p48).
  const shown = `127.0.0.1:${port}${sub ? "/shops/noor" : ""}`;
  const arbiter = await startArbiter();
  const log = console.log;
  console.log = () => {};
  const llmChat = LlmClient.prototype.chat;
  const pinned = SettleStep.pinnedKeys;
  const address = SettleTerms.ARBITER;
  const fixed = App.fixedNow;
  t.after(async () => {
    console.log = log;
    LlmClient.prototype.chat = llmChat;
    SettleStep.pinnedKeys = pinned;
    SettleTerms.ARBITER = address;
    App.fixedNow = fixed;
    Directory.setAdded([]);
    App.page.addedChanged();
    arbiter.server.closeAllConnections();
    await new Promise((resolve) => arbiter.server.close(resolve));
    await host.close();
  });
  // Today, on every side: the board, the shop's own code and Tally House read the clock.
  App.fixedNow = null;
  // The shop's agent, on a scripted model: it takes the design, with no figure in its answer.
  const prompts = [];
  LlmClient.prototype.chat = async (request) => {
    const system = request.messages[0].content;
    prompts.push(system);
    assert.ok(system.includes("Noor Haddad"), "Only the shop's agent runs in this round.");
    return {content: "TAKES: design\nDECLINES: none\nCONDITIONS: none\nI need a written brief before I start, as my rule says: \"I need a written brief before I start.\"", toolCalls: []};
  };
  // The desk's runtime and connector, as site.js makes them after boot.
  const engine = await DeskEngine.start();
  // The shop's bridge runs in a frame on its own origin in a browser. Node has no frames: the
  // same reads, from the hosted copy's own bridge-actions.js, are registered for its origin, so
  // the connector's read (MemberCalls.readBridge) runs the shop's own code on the shop's data.
  const scope = {base: site.replace(/\/$/, ""), network: "noorhaddad_agent"};
  const {registerActions} = await import(pathToFileURL(path.join(moved.folder, "bridge", "bridge-actions.js")).href);
  registerActions({register: (definition) => engine.actions.register(scope, definition)});
  engine.actions.remoteLoads = new Map([[`${scope.base}::${scope.network}`, Promise.resolve()]]);

  // 1. The board, and the shop added by its address through the step's own form.
  Directory.setAdded([]);
  board([DESIGN]);
  for (const entry of [...App.page.selected]) {
    App.page.selectMember(entry.handle, false);
  }
  const view = new AddMember(App.page, new AddedMembers({}, LOCAL_PAGE), {pageUrl: LOCAL_PAGE});
  view.start();
  t.after(() => {
    view.stop();
    // The next run's view gets a form of its own: this one still has this view's listener.
    document.elements.delete("add-member-form");
  });
  document.getElementById("add-member-address").value = site;
  document.getElementById("add-member-form").dispatch("submit");
  const added = await view.finished;
  assert.equal(added.ok, true, added.reason);
  assert.equal(document.getElementById("add-member-message").textContent, `Found Noor Haddad (Web designer) at ${shown}. Ticked for Landing page design.${more}`);
  assert.deepEqual(App.page.selected, [{handle: "noorhaddad", kinds: ["design"]}]);
  // What the step read: two files, GET, no cookies or credentials, the Referer left out.
  assert.deepEqual(host.requests.map((request) => [request.method, request.path]), [["GET", `/${sub}agent-manifest.json`], ["GET", `/${sub}member.json`]]);
  assert.ok(host.requests.every((request) => !request.cookie && !request.authorization && request.referer === null));

  // 2. Asked through the same approval, connector and consent path as a member.
  host.requests.length = 0;
  assert.equal(App.page.askSelected().ok, true);
  await App.page.finished;
  const answer = App.page.roundState().answers[0];
  assert.equal(answer.status, "stands", `${answer.problem} ${JSON.stringify(answer.mismatches)}`);
  assert.equal(answer.added, true);
  assert.equal(answer.siteAddress, shown);
  assert.deepEqual(answer.takes.map((take) => [take.label, take.quote.hours, take.quote.price]), [["Landing page design", 18, "$990"]]);
  assert.deepEqual(answer.rulesQuoted, ["I need a written brief before I start."]);
  assert.equal(prompts.length, 1);
  assert.deepEqual(DeskEngine.cards, [], "The approval on the board is the only consent: no second card.");
  // The runtime read the shop's agent files from its own site.
  const paths = host.requests.map((request) => request.path);
  for (const file of ["agent-manifest.json", "noorhaddad_agent.network.json"]) {
    assert.ok(paths.includes(`/${sub}${file}`), file);
  }
  // What left this browser: the sentence to the shop's agent, and the reads of its site.
  const sent = AssistantMount.calls.sent;
  assert.deepEqual(sent.filter((entry) => entry.kind === "sentence").map((entry) => [entry.handle, entry.host, entry.text]),
    [["noorhaddad", shown, `Can you take a standard design package (Landing page design) due ${App.page.deadline}?`]]);
  assert.ok(sent.filter((entry) => entry.kind === "read").every((entry) => entry.handle === "noorhaddad" && !entry.yours));
  // The answer card shows the site's address; the cast shows the sign.
  assert.ok(text(document.getElementById("answer-list")).includes(shown));
  assert.ok(App.castState(App.page.round, "teams").some((entry) => entry.handle === "noorhaddad" && entry.house === "sign" && entry.state === "answered"));

  // 3. One team, which can be settled: Tally House reads the shop's terms from its own site.
  const option = App.page.roundState().teams.options[0];
  assert.equal(option.withYours, undefined);
  assert.deepEqual(option.work.map((entry) => [entry.handle, entry.siteUrl]), [["noorhaddad", site]]);
  assert.equal(App.page.chooseTeamOption(option.id).ok, true);
  SettleTerms.ARBITER = arbiter.base;
  SettleStep.pinnedKeys = {keys: arbiter.keys.keySet.keys.filter((key) => key.use === "sig")};
  const cap = document.getElementById("settle-cap");
  cap.value = "1500";
  cap.dispatch("input", {target: cap});
  host.requests.length = 0;
  document.getElementById("settle-button").dispatch("click");
  await SettleStep.step.finished;
  const settled = SettleStep.step.answer;
  assert.equal(settled.answer.ok, true, JSON.stringify(settled.answer));
  const receipt = settled.answer.signed.receipt;
  assert.equal(receipt.outcome, "deal");
  assert.deepEqual(receipt.members.map((member) => [member.handle, member.site, member.sealedTerms]), [["noorhaddad", site, "none"]]);
  assert.deepEqual(receipt.request.team, [{site: site, handle: "noorhaddad", packages: ["design"]}]);
  // The shop seals no terms, so it takes its public quote: 18 hours at $55, from its own data.
  assert.equal(receipt.basis, "public-quotes");
  assert.deepEqual(receipt.total, {cents: 99000, currency: "USD", display: "$990"});
  // Tally House read the shop's own files over HTTP, as it reads every member's.
  assert.deepEqual(host.requests.map((request) => request.path).sort(), [`/${sub}member.json`, `/${sub}sealed-terms.json`]);
  // 4. The page checked the sheet with the pinned key, and so does Tally House's own check.
  assert.equal(settled.check.ok, true, settled.check.text);
  assert.equal((await verifyReceipt(settled.answer.signed, arbiter.keys.keySet)).ok, true);
  assert.equal(SettleTerms.matchesRequest(receipt, settled.body), true);
  // 5. The sheet on the page, the kept page and the list of what was sent name the shop's whole
  // address: the host alone would be another site's (name.github.io, not name.github.io/shop).
  const sheet = SettleTerms.sheet(receipt);
  assert.deepEqual([sheet.work[0].host, sheet.amounts[0].host], [shown, shown]);
  assert.equal(text(KeepSheet.amounts(sheet)).split(shown).length, 2);
  assert.ok(text(KeepSheet.amounts(sheet)).includes(shown));
  SettleStep.step.renderSent();
  const went = text(document.querySelector("#activity-log"));
  assert.ok(went.includes(`Noor's agent (${shown}), run in this browser`) || went.includes(`Noor Haddad's agent (${shown}), run in this browser`), went);
  assert.ok(went.includes(`site (${shown}), through its bridge`), went);
});
}

test("a member who can't be reached is named by the whole address (p48)", () => {
  const shop = "https://name.github.io/shop/noorhaddad_agent";
  assert.equal(MemberCalls.address(shop), "name.github.io/shop");
  assert.equal(MemberCalls.address("https://mina.guildstreet.site/mina_agent"), "mina.guildstreet.site");
  assert.equal(MemberCalls.failure(MemberCalls.address(shop), new TypeError("Failed to fetch")).problem, "Could not reach name.github.io/shop: the site is down or does not let other sites read its files.");
});
