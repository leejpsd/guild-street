// "Product planning", the kind of work only a visitor's shop may take (shared/shop-kinds.json):
// - the form offers it with its role, skill and typical hours, and a shop of it alone, or beside
//   other work, passes the shop's checks;
// - it works on the shop's page, its quote form, its agent's files, the downloaded shop and the
//   shop put online;
// - the board never has it: not in its own list, not in what the AI that splits a request is
//   offered, not in what that AI may record; the members' sites and Tally House have no copy;
// - the member.json a shop publishes names it apart ("alsoTakes"), so Tally House reads the rest of
//   the shop's work as before;
// - a desk that adds such a shop by its address says what it cannot ask, and never asks something
//   else in its place; the maker's own board does the same.
// The example request's split and its two totals ($3,726 and $3,933) have tests of their own, which
// this kind leaves as they were.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App, BASE, DeskHarness, Directory, PACKAGE_KINDS, Packages, PAGE_HTML } from "./site_harness.mjs";
import { unzip } from "./moved_shop.mjs";
import { MemberAddress } from "../js/member-address.js";
import { MemberRules } from "../js/member-rules.js";
import { MyShop } from "../js/my-shop.js";
import { ShopData } from "../js/shop-data.js";
import { ShopMove } from "../js/shop-move.js";
import { MOVE_TEMPLATE } from "../js/shop-move-template.js";
import { ShopPreview } from "../js/shop-preview.js";
import { ShopSite } from "../js/shop-site.js";
import { SHOP_TEMPLATE } from "../js/shop-site-template.js";
import { SHOP_KINDS } from "../js/shop-kinds.js";
import { SharedTables } from "../../../tools/gen-shared.mjs";
import { MemberGenerator } from "../../../tools/gen-member.mjs";
import { createServer } from "../../../services/shops/server.mjs";
import { checkPublicData } from "../../../services/arbiter/src/public-data.js";
import { MemberRules as ArbiterRules, PACKAGE_KINDS as ARBITER_KINDS } from "../../../services/arbiter/src/rules.js";

const { AddMember } = await import("../js/add-member.js");
const { LotControl } = await import("../js/lot-control.js");

const ROOT = new URL("../../../", import.meta.url);
const NOW = new Date("2026-12-30T09:00:00Z");
const SITE = "https://noor-shop.example/";

/**
 * A shop's data, made by the form's own code.
 *
 * :param works: The kinds of work it takes, each with its hours.
 * :return: The data.
 */
function shop(...works) {
  const kinds = works.map((work) => work.kind);
  const {data, problems} = ShopData.check({
    ...ShopData.defaults({timeZone: "Asia/Seoul", languages: ["en"]}), name: "Noor Haddad", headline: "Plans for small products",
    location: "Seoul", rate: "60", weeklyHours: "20", works: works, roles: ShopData.rolesFor(kinds), skills: ShopData.skillsFor(kinds),
    availableFrom: "2027-01-04",
  }, "noorhaddad");
  assert.deepEqual(problems, []);
  return data;
}

const PLANNING = {kind: "planning", small: "6", standard: "20", large: "50"};
const DESIGN = {kind: "design", small: "8", standard: "18", large: "40"};
const ONLY = shop(PLANNING);
const BOTH = shop(PLANNING, DESIGN);

/**
 * The files a desk reads of a shop at SITE, for MemberAddress.read().
 *
 * :param files: The shop's files (js/shop-site.js).
 * :return: fetch().
 */
const web = (files) => async (url) => {
  const text = files.get(String(url).slice(SITE.length));
  return text === undefined ? new Response("", {status: 404}) : new Response(text, {headers: {"content-type": "application/json"}});
};

/**
 * Read a shop by its address, as a desk does.
 *
 * :param data: The shop's data.
 * :param change: What to change in its member.json, for a hostile one.
 * :return: MemberAddress.read()'s result.
 */
async function readBy(data, change = (member) => member) {
  const files = new Map(ShopSite.files(data, SHOP_TEMPLATE));
  files.set("member.json", JSON.stringify(change(JSON.parse(files.get("member.json")))));
  Directory.setAdded([]);
  return MemberAddress.read(SITE, {pageUrl: "https://guildstreet.site/", fetch: web(files)});
}

test("the form offers product planning, with its role, its skill and Guild Street's typical hours", () => {
  assert.deepEqual(SHOP_KINDS.map((kind) => kind.id), ["planning"]);
  const kind = ShopData.kind("planning");
  assert.equal(kind.label, "Product planning");
  assert.deepEqual(ShopData.KINDS.map((item) => item.id), [...PACKAGE_KINDS.kinds.map((item) => item.id), "planning"], "After the others, so their order stays.");
  assert.deepEqual([ShopData.rolesFor(["planning", "design"]), ShopData.skillsFor(["planning", "design"])], ["Product planner, Designer", "Product planning, Design"]);
  assert.deepEqual(["small", "standard", "large"].map((size) => ShopData.typical("planning", size)), ["Typical 4 to 10", "Typical 10 to 30", "Typical 30 to 80"]);
  // The form marks every range as Guild Street's own.
  assert.ok(PAGE_HTML.includes("Guild Street's"));
  // Kept in this browser and read back, as any shop.
  const items = new Map();
  const storage = {getItem: (key) => (items.has(key) ? items.get(key) : null), setItem: (key, value) => items.set(key, String(value)), removeItem: (key) => items.delete(key)};
  new MyShop({local: storage}).open(ONLY);
  assert.deepEqual(new MyShop({local: storage}).data(), ONLY);
  assert.deepEqual(ShopData.check(ShopData.formFrom(BOTH), "noorhaddad").data, BOTH);
});

test("the shop's page, its quote form and its agent have it as they have any work", () => {
  const files = ShopSite.files(ONLY, SHOP_TEMPLATE);
  const page = files.get("index.html");
  assert.ok(page.includes('<option value="planning">Product planning</option>'));
  assert.ok(page.includes('<li>Product planning <span class="package-hours">'));
  assert.ok(page.includes('data-room="words"'), "A room there is already.");
  assert.match(files.get("noorhaddad_agent.network.json"), /who takes these kinds of work: product planning\./);
  assert.ok(files.get("member-data.js").includes('"id": "planning"'));
  // Its price comes from the shop's own hours and rate, by the code every member's page uses.
  const quote = MemberRules.quote(ONLY, {packageId: "planning", size: "standard"}, NOW);
  assert.deepEqual([quote.ok, quote.priceDisplay, quote.hours], [true, "$1,200", 20]);
  assert.equal(MemberRules.quote(ONLY, {packageId: "design", size: "standard"}, NOW).ok, false);
  // The trade sign: the quill there is, on the page and in the preview.
  assert.match(files.get("styles.css"), /\[value="copy"\], \[value="translation"\], \[value="planning"\]\)\)\) \{ --house-trade: var\(--art-street-emblem-quill\)/);
  assert.equal(ShopPreview.tradeOf(ONLY), "quill");
  assert.equal(ShopPreview.tradeOf(shop(DESIGN, PLANNING)), "compass", "The first kind's.");
});

test("the member.json it publishes names planning apart, so Tally House reads the rest as before", () => {
  const read = (data) => JSON.parse(ShopSite.files(data, SHOP_TEMPLATE).get("member.json"));
  const both = read(BOTH);
  assert.deepEqual([both.packages.map((item) => item.id), both.alsoTakes.map((item) => item.id)], [["design"], ["planning"]]);
  assert.deepEqual(checkPublicData(both), []);
  const ask = {packageId: "design", size: "standard"};
  assert.deepEqual(ArbiterRules.quote(both, ask, NOW), ArbiterRules.quote(read(shop(DESIGN)), ask, NOW));
  // A shop of planning alone has nothing Tally House could settle.
  assert.deepEqual([read(ONLY).packages, checkPublicData(read(ONLY))], [[], ["\"packages\" must list 1 to 7 packages."]]);
  // A shop without it is written as it always was.
  const plain = shop(DESIGN);
  assert.equal(ShopSite.files(plain, SHOP_TEMPLATE).get("member.json"), `${JSON.stringify(plain, null, 2)}\n`);
});

test("the downloaded shop has it, and its README says where people can ask about it", async () => {
  const fetchFile = async (where) => new Uint8Array(await readFile(new URL(`../${where}`, import.meta.url)));
  const sha256 = async (bytes) => Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  const get = async (data) => {
    const zip = await ShopMove.build(data, {shopTemplate: SHOP_TEMPLATE, moveTemplate: MOVE_TEMPLATE, fetchFile: fetchFile, sha256: sha256, now: NOW});
    const files = new Map([...unzip(zip.bytes)].map(([name, bytes]) => [name.slice(name.indexOf("/") + 1), new TextDecoder().decode(bytes)]));
    return {files: files, readme: files.get("README.txt").replace(/\s+/g, " ")};
  };
  const only = await get(ONLY);
  assert.ok(only.files.get("index.html").includes('<option value="planning">Product planning</option>'));
  assert.deepEqual(JSON.parse(only.files.get("member.json")).alsoTakes.map((item) => item.id), ["planning"]);
  assert.ok(only.readme.includes("Guild Street's board has no product planning jobs, so nobody can add you there. Send people the address"));
  assert.doesNotMatch(only.readme, /Add a member by address|write a job that needs|sealed-terms|LOWEST PRICE/);
  assert.ok(only.readme.includes('Product planning: small 6 hours, standard 20 hours, large 50 hours ("The work you take"; alsoTakes)'));
  const both = await get(BOTH);
  assert.ok(both.readme.includes('write a job that needs design work under "What needs doing?"'));
  assert.ok(both.readme.includes("Guild Street's board has no product planning jobs. People ask you about that on your own page."));
  assert.doesNotMatch((await get(shop(DESIGN))).readme, /planning|alsoTakes/);
});

test("the service puts such a shop online like any other", async () => {
  const places = {desk: "https://guildstreet.site/", service: "https://shops.guildstreet.site/", address: "https://{name}.guildstreet.site/", kept: []};
  const {handler, shops} = createServer({folder: "/nonexistent", places: places, log: () => {}});
  const kept = new Map();
  shops.store = {
    read: async (key) => (kept.has(key) ? {text: kept.get(key), tag: kept.get(key)} : null),
    readFresh: async (key) => (kept.has(key) ? {text: kept.get(key), tag: kept.get(key)} : null),
    write: async (key, text) => Boolean(kept.set(key, text)),
    remove: async (key) => void kept.delete(key),
  };
  const send = (data) => handler.handle(new Request("https://shops.guildstreet.site/v1/shops/noorhaddad", {
    method: "PUT",
    headers: {host: "shops.guildstreet.site", origin: "https://guildstreet.site", authorization: `Bearer ${"a".repeat(43)}`, "content-type": "application/json"},
    body: JSON.stringify({data: data}),
  }), "203.0.113.7");
  assert.equal((await send(ONLY)).status, 200);
  const show = async (file) => (await handler.handle(new Request(`https://noorhaddad.guildstreet.site/${file}`, {headers: {host: "noorhaddad.guildstreet.site"}}), "")).text();
  assert.ok((await show("")).includes('<option value="planning">Product planning</option>'));
  assert.deepEqual(JSON.parse(await show("member.json")).alsoTakes.map((item) => item.id), ["planning"]);
  // Only as the form makes it.
  assert.equal((await send({...ONLY, packages: [], alsoTakes: ONLY.packages})).status, 422);
  assert.equal((await send({...ONLY, packages: [{...ONLY.packages[0], id: "strategy"}]})).status, 422);
});

test("the board, the AI that splits a request, the members' sites and Tally House have no such kind", async () => {
  const seven = ["design", "logo", "frontend", "backend", "copy", "translation", "illustration"];
  assert.deepEqual(Packages.KINDS.map((kind) => kind.id), seven);
  assert.deepEqual(ARBITER_KINDS.kinds.map((kind) => kind.id), seven);
  assert.deepEqual(ArbiterRules.PACKAGE_IDS, seven);
  assert.deepEqual(MemberRules.PACKAGE_IDS, seven);
  // What the AI is offered: every action's description and values, and the agents' instructions.
  const offered = JSON.stringify([...DeskHarness.pageActions().values()]);
  assert.ok(offered.includes("illustration"));
  assert.doesNotMatch(offered, /planning/i);
  assert.doesNotMatch(await readFile(new URL("../guild_desk.network.json", import.meta.url), "utf8"), /product planning|"planning"/i);
  // What it may record.
  App.page.recordRequest({request: "Plan our new product.", deadline: App.dates()[4].date});
  const refused = App.page.setWorkPackages([{kind: "planning", size: "standard", label: "Product plan"}]);
  assert.equal(refused.ok, false);
  // The board's own list.
  assert.ok(!Packages.kinds().some((kind) => kind.id === "planning"));
  assert.equal(Packages.kind("planning"), null);
  // Shops only: a member of the street can't have it, and only the desk has the table.
  const mina = JSON.parse(await readFile(new URL("members/data/mina.json", ROOT), "utf8"));
  assert.notDeepEqual(MemberGenerator.validate({...mina, packages: [{id: "planning", label: "Product planning", hours: {small: 1, standard: 2, large: 3}}], labelRules: undefined}, "mina"), []);
  assert.ok(MemberGenerator.validate({...mina, alsoTakes: ONLY.packages}, "mina").some((problem) => problem.includes('unknown field "alsoTakes"')));
  for (const file of ["members/template/package-kinds.js", "members/template/member-rules.js", "sites/members/mina/package-kinds.js", "sites/desk/js/package-kinds.js", "shared/package-kinds.json"]) {
    assert.doesNotMatch(await readFile(new URL(file, ROOT), "utf8"), /planning/i, file);
  }
});

test("a desk that adds a shop of planning alone says it cannot ask it, and adds nobody", async () => {
  const result = await readBy(ONLY);
  assert.deepEqual([result.ok, result.kind], [false, "no-work"]);
  assert.equal(result.reason, "Found Noor Haddad at noor-shop.example. They take product planning only, and this board has no such work, so they can't be asked here. Ask them on their own page.");
});

test("a desk that adds a shop of planning and design asks it for design only, and says so", async () => {
  const result = await readBy(BOTH);
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual([result.entry.kinds, Object.keys(result.entry.hours)], [["design"], ["design"]]);
  const page = {packages: [{kind: "design", size: "standard", label: "Landing page design"}], packageOf: () => ({label: "Landing page design"})};
  assert.equal(AddMember.foundText(result, ["design"], page),
    "Found Noor Haddad (Product planner · Designer) at noor-shop.example. Ticked for Landing page design. They also take product planning: this board has no such work, so ask about it on their own page.");
  // Without design on the board, the line names the work the board could have, never planning.
  assert.equal(AddMember.foundText(result, [], {packages: [{kind: "copy", size: "standard", label: "Copy"}]}),
    "Found Noor Haddad (Product planner · Designer) at noor-shop.example. No package on this board is design work, so they are not ticked. They also take product planning: this board has no such work, so ask about it on their own page.");
  // A shop without it: the sentence as it was.
  const plain = await readBy(shop(DESIGN));
  assert.equal(AddMember.foundText(plain, ["design"], page), "Found Noor Haddad (Designer) at noor-shop.example. Ticked for Landing page design.");
});

test("a member.json that puts planning, or anything else, among the board's kinds is refused", async () => {
  for (const change of [
    (member) => ({...member, packages: [...member.packages, ...member.alsoTakes], alsoTakes: undefined}),
    (member) => ({...member, alsoTakes: [{...member.alsoTakes[0], id: "design"}]}),
    (member) => ({...member, alsoTakes: [{...member.alsoTakes[0], id: "surgery"}]}),
    (member) => ({...member, alsoTakes: [member.alsoTakes[0], member.alsoTakes[0]]}),
    (member) => ({...member, alsoTakes: [{...member.alsoTakes[0], label: "<b>Plans</b>"}]}),
    (member) => ({...member, alsoTakes: []}),
    (member) => ({...member, packages: [], alsoTakes: undefined}),
  ]) {
    const result = await readBy(BOTH, change);
    assert.deepEqual([result.ok, result.kind], [false, "invalid"], String(change));
  }
});

test("the maker's own board: planning is never put on it; a shop of planning alone says so where the job would be", async () => {
  assert.equal(Directory.yoursFrom(ONLY, `${BASE}/my-shop/noorhaddad_agent`), null);
  const entry = Directory.yoursFrom(BOTH, `${BASE}/my-shop/noorhaddad_agent`);
  assert.deepEqual([entry.kinds, Object.keys(entry.hours)], [["design"], ["design"]]);
  assert.equal(LotControl.WORDS.offBoard, "The board has no {work} jobs, so your shop can't be put on one here.");
  // The page's own wiring (js/front-door.js) gives those words to the street's card and the shop view.
  const front = await readFile(new URL("../js/front-door.js", import.meta.url), "utf8");
  assert.ok(front.includes("FrontDoor.lot.setUnhostable(cant, words);") && front.includes("FrontDoor.shopView.showCant(cant, words);"));
});

test("the table is checked like the shared one, and no kind may be in both", async () => {
  const table = JSON.parse(await readFile(new URL("shared/shop-kinds.json", ROOT), "utf8"));
  const shared = JSON.parse(await readFile(new URL("shared/package-kinds.json", ROOT), "utf8"));
  assert.deepEqual(SharedTables.validateShopKinds(table, shared), []);
  assert.ok(SharedTables.validateShopKinds({...table, kinds: [shared.kinds[0]]}, shared).some((error) => error.includes("already")));
  assert.notDeepEqual(SharedTables.validateShopKinds({...table, kinds: [{...table.kinds[0], referenceHours: {small: [9, 1]}}]}, shared), []);
  assert.notDeepEqual(SharedTables.validateShopKinds({...table, more: 1}, shared), []);
});
