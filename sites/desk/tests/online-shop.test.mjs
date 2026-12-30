// Checks "Put your shop online" on the desk's side (js/online-shop.js, js/online-panel.js, the
// street's card in js/lot-link.js and js/lot-control.js), against the real publishing service
// (services/shops/) in a folder of its own:
// - a shop opened before any of this existed (shop_record_1229.json, written by the code at commit
//   d6c25ff7: js/my-shop.js and js/shop-data.js as they were on the live site) opens without loss
//   and goes online with one press;
// - publishing, saving again, taking offline; what is sent, and what this browser keeps;
// - what the page says before the press and after it, for each answer of the service's;
// - an answer that never came, a name that is taken, a shop whose time ran out, a browser that
//   keeps nothing, and removing a shop that is, or may be, online;
// - no refusal and no late answer loses the only right to take a page down, or brings one back;
// - no sentence stays after what it says is over, in this tab or by another's doing;
// - what the service would refuse in the form's text is refused on its field, and no name the
//   service keeps is offered;
// - the card on the street: the way to put the shop online, then its address.
// In a browser: qa/share-link/run.mjs.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PAGE_HTML } from "./site_harness.mjs";
import { StubDocument } from "./stub_document.mjs";
import { LotControl } from "../js/lot-control.js";
import { LotLink } from "../js/lot-link.js";
import { MyShop } from "../js/my-shop.js";
import { OnlinePanel } from "../js/online-panel.js";
import { OnlineShop } from "../js/online-shop.js";
import { ShopData } from "../js/shop-data.js";
import { isKept, keptNames } from "../../../services/shops/src/names.mjs";
import { createServer } from "../../../services/shops/server.mjs";

// Page code: after the harness made the document it touches as it loads.
const { ShopView } = await import("../js/shop-view.js");

const DAY = 24 * 60 * 60 * 1000;

/**
 * Where the shops are in production, whatever the last build was for.
 */
const PLACES = {
  desk: "https://guildstreet.site/",
  service: "https://shops.guildstreet.site/",
  address: "https://{name}.guildstreet.site/",
  kept: ["aiko", "arbiter", "guildstreet", "harborinn", "jp", "lanternwalks", "mina", "shops", "tomas"],
};

/**
 * What a browser kept of a shop on 29 December, by the code of commit d6c25ff7.
 */
const KEPT_BEFORE = JSON.parse(await readFile(new URL("shop_record_1229.json", import.meta.url), "utf8"));

/**
 * A Storage stand-in. "full" refuses every write of the key it names.
 */
class StubStorage {
  constructor(items = {}, full = "") {
    this.items = new Map(Object.entries(items));
    this.full = full;
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    if (key === this.full) {
      throw new Error("QuotaExceededError");
    }
    this.items.set(key, String(value));
  }

  removeItem(key) {
    this.items.delete(key);
  }
}

/**
 * The real service, asked without a network: what the page's fetch() sends goes to its handler.
 *
 * :param t: The test context.
 * :return: {fetch, sent, clock, shops, down}: fetch() for OnlineShop, every request it got, the
 *   clock both sides use, the service's Shops, and a list whose first word says what goes wrong
 *   with the next request: "lost" (it arrives, its answer does not), "away" (it does not), a
 *   promise (it arrives, its answer waits for that), or {status, code} (it is refused with that).
 */
async function service(t) {
  const folder = await mkdtemp(path.join(tmpdir(), "guild-online-"));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const clock = {time: Date.parse("2026-12-30T09:00:00Z")};
  const {handler, shops} = createServer({folder: folder, places: PLACES, now: () => clock.time, memoSeconds: 0, log: () => {}});
  const sent = [];
  const down = [];
  return {
    sent: sent,
    clock: clock,
    shops: shops,
    down: down,
    fetch: async (url, options) => {
      sent.push({url: url, ...options});
      const fault = down.shift() || "";
      if (fault === "away") {
        throw new TypeError("Failed to fetch");
      }
      if (fault.code) {
        return new Response(JSON.stringify({error: {code: fault.code, message: "No."}}), {status: fault.status});
      }
      const request = new Request(url, {
        method: options.method,
        headers: {...options.headers, origin: new URL(PLACES.desk).origin, host: new URL(url).host},
        body: options.body,
      });
      const response = await handler.handle(request, "203.0.113.7");
      if (fault === "lost") {
        throw new TypeError("Failed to fetch");
      }
      await fault;
      return response;
    },
    page: async (name) => {
      const url = PLACES.address.replace("{name}", name);
      const response = await handler.handle(new Request(url, {headers: {host: new URL(url).host}}), "203.0.113.9");
      return {status: response.status, text: await response.text()};
    },
  };
}

/**
 * The shop view with its panel, on the page's own markup. Its form is the shop's own, changed by
 * edit(); what the stand-in page can't do, the preview and the rows, is left out.
 *
 * :param storage: The browser's storage.
 * :param there: service().
 * :param locks: The browser's locks, or null for one that has none.
 * :return: The page's parts, and what a test does and reads on it.
 */
function page(storage, there, locks = null) {
  const doc = StubDocument.fromHtml(PAGE_HTML);
  doc.defaultView = {navigator: {clipboard: {writeText: async () => {}}}, open: () => {}};
  doc.provide("#f-days button", []);
  doc.getElementById("shop-form").provide("[aria-invalid]", []);
  doc.getElementById("shop-form").provide(".field-message", []);
  for (const id of ["remove-text", "preview-where"]) {
    doc.getElementById(id).childNodes = [`the page's own words in ${id}`];
  }
  for (const id of ["shop-job", "shop-submit"]) {
    doc.getElementById(id).classList = {toggle: () => {}};
  }
  for (const id of ["shop-online", "shop-title", "form-problems"]) {
    doc.getElementById(id).scrollIntoView = () => {};
  }
  const shop = new MyShop({local: storage});
  // Two saves of a test are never in the same millisecond, as no person's are.
  const save = shop.save.bind(shop);
  shop.save = (data, now) => save(data, now || new Date(there.clock.time += 1000));
  const online = new OnlineShop({storage: storage, places: PLACES, fetch: there.fetch, now: () => there.clock.time, locks: locks});
  const view = new ShopView(doc, shop, {timeZone: "UTC", languages: []}, online);
  let typed = null;
  Object.assign(view, {
    readForm: () => typed || ShopData.formFrom(shop.data()),
    fill: () => {
      typed = null;
    },
    render: () => {},
    renderCast: () => {},
  });
  doc.getElementById("shop-confirm").hidden = true;
  view.panel.mount();
  shop.events.addEventListener("change", (event) => view.onShopChange(event.detail));
  view.renderState();
  const known = (id) => doc.knownIds.has(id);
  return {
    doc: doc,
    view: view,
    panel: view.panel,
    online: online,
    shop: shop,
    text: (id) => (known(id) ? doc.getElementById(id).textContent : `(no #${id})`),
    shown: (id) => known(id) && !doc.getElementById(id).hidden,
    facts: () => doc.getElementById("online-facts").children.map((item) => item.textContent),
    here: () => doc.getElementById("shop-here").children.filter((child) => typeof child === "string").join(""),
    press: (id) => Promise.all((doc.getElementById(id).handlers.click || []).map((handler) => handler({}))),
    // What the visitor writes into the form, before any save.
    edit: (changes) => {
      typed = {...view.readForm(), ...changes};
      view.dirty = true;
    },
    // "Save changes", until what it started is over.
    save: async () => {
      view.onSubmit({preventDefault: () => {}});
      await until(() => !view.panel.busy);
    },
    // Another tab wrote to the storage: both "storage" events, as a browser sends them.
    heard: () => {
      shop.onStorage({key: MyShop.KEY});
      online.changed("other-tab");
    },
  };
}

/**
 * Let everything that waits run on, until something holds.
 *
 * :param holds: () => true when it does.
 */
async function until(holds) {
  for (let turn = 0; turn < 2000; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (holds()) {
      await new Promise((resolve) => setImmediate(resolve));
      return;
    }
  }
  assert.fail("It never came to that.");
}

/**
 * A promise and the way to end it, for an answer that comes when a test says.
 *
 * :return: {promise, end}.
 */
function later() {
  let end;
  const promise = new Promise((resolve) => {
    end = resolve;
  });
  return {promise: promise, end: end};
}

test("a shop opened before publishing existed opens without loss, and one press puts it online", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const before = storage.getItem(MyShop.KEY);
  const {panel, shop, online, text, shown, doc} = page(storage, there);
  // Every value it had, the times too, and the record is not rewritten.
  assert.equal(shop.kept, "local");
  assert.deepEqual(shop.record(), JSON.parse(before));
  assert.equal(shop.record().data.name, "Zoë O'Brien");
  // The form shows the same shop: made again from the form, it is the same data.
  const data = shop.record().data;
  const again = ShopData.check(ShopData.formFrom(data), data.handle);
  assert.deepEqual(again, {data: data, problems: []});
  assert.equal(storage.getItem(MyShop.KEY), before);
  // The panel is there, with an address of the person's own name; one press.
  assert.deepEqual([shown("shop-online"), shown("online-before"), shown("online-after")], [true, true, false]);
  assert.equal(doc.getElementById("online-name").value, "zoeobrien");
  await panel.go();
  assert.equal(there.sent.length, 1);
  assert.deepEqual([shown("online-before"), shown("online-after"), text("online-link"), doc.getElementById("online-link").href],
    [false, true, "zoeobrien.guildstreet.site", "https://zoeobrien.guildstreet.site/"]);
  assert.deepEqual([text("online-title"), text("online-status")], ["Your shop is online", "Anyone with the address can open it now."]);
  const live = await there.page("zoeobrien");
  assert.equal(live.status, 200);
  assert.ok(live.text.includes("Zoë O&#39;Brien"));
  // The shop here is as it was, handle and all; what is new is kept beside it.
  assert.equal(storage.getItem(MyShop.KEY), before);
  assert.deepEqual([...storage.items.keys()].sort(), [MyShop.KEY, OnlineShop.KEY].sort());
  assert.equal(online.record().from, shop.record().updatedAt);
});

test("what is sent is the shop's data under its address's name, with a token of this browser's, and nothing else", async (t) => {
  const there = await service(t);
  const {panel, shop} = page(new StubStorage(KEPT_BEFORE), there);
  await panel.go();
  const [request] = there.sent;
  assert.deepEqual([request.method, request.url, request.credentials, request.referrerPolicy, request.cache],
    ["PUT", "https://shops.guildstreet.site/v1/shops/zoeobrien", "omit", "no-referrer", "no-store"]);
  assert.deepEqual(JSON.parse(request.body), {data: {...shop.record().data, handle: "zoeobrien"}});
  assert.deepEqual(Object.keys(request.headers).sort(), ["authorization", "content-type"]);
  assert.match(request.headers.authorization, /^Bearer [A-Za-z0-9_-]{43}$/);
  // Two browsers never make one token.
  assert.notEqual(OnlineShop.newToken(), OnlineShop.newToken());
});

test("before the press the page says who can see it, who keeps it, that it is not listed, when it ends and how to end it", async (t) => {
  const there = await service(t);
  const {facts, text} = page(new StubStorage(KEPT_BEFORE), there);
  assert.deepEqual(facts(), [
    "Anyone with the address can open it. It isn't listed on the street.",
    "What you typed is kept on Guild Street's server while it's online, then deleted.",
    "It goes offline 60 days after your last save, or when you take it offline here.",
  ]);
  assert.equal(text("online-title"), "Put your shop online");
  // No words of hosting, files or accounts on this way.
  assert.doesNotMatch(JSON.stringify([OnlinePanel.WORDS, OnlinePanel.WHY]), /\b(host|hosting|deploy|publish|upload|file|files|account|sign up|domain|URL)\b/i);
  assert.doesNotMatch(JSON.stringify([OnlinePanel.WORDS, OnlinePanel.WHY]), /[–—]/);
});

test("saving updates the page online; taking it offline removes it; the shop stays here", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const {panel, shop, view, online, text, shown, doc, here} = page(storage, there);
  await panel.go();
  // Online, the line at the top speaks of everyone, not of this browser alone.
  view.renderState();
  assert.equal(here(), " Anyone with its address can open it.");
  shop.save({...shop.record().data, headline: "Menus and signs for small cafes"}, new Date(there.clock.time));
  view.renderState();
  // Until the update has gone through, the page offers it.
  assert.deepEqual([shown("online-update"), online.record().from === shop.record().updatedAt], [true, false]);
  there.clock.time += 10 * DAY;
  assert.equal(await panel.saved(), "Saved, here and online.");
  assert.equal(shown("online-update"), false);
  assert.ok((await there.page("zoeobrien")).text.includes("Menus and signs for small cafes"));
  assert.equal(text("online-until"), "Online until Wed, Mar 10, 2027. Each save makes it 60 days again. You can change it or take it offline only from this browser.");
  assert.deepEqual(doc.getElementById("preview-where").children, ["zoeobrien.guildstreet.site"]);
  // A save that does not arrive is said, and "Update it online" sends it again.
  shop.save({...shop.record().data, headline: "Signs"}, new Date(there.clock.time));
  there.down.push("away");
  assert.equal(await panel.saved(), "Saved here. The page online may not have your last changes yet. Guild Street's server didn't answer. Check your connection and try again.");
  assert.equal(shown("online-update"), true);
  await panel.go();
  assert.ok((await there.page("zoeobrien")).text.includes("Signs"));
  // Offline. What the page held of the maker's is gone from it, and the page here is as it was.
  await panel.takeOffline();
  assert.equal((await there.page("zoeobrien")).status, 404);
  assert.deepEqual([shown("online-before"), shown("online-after"), online.record(), online.read()], [true, false, null, null]);
  assert.equal(text("online-status"), "Your shop is offline, and what you typed is deleted from Guild Street's server. The page may still show for up to 5 minutes.");
  assert.deepEqual(doc.getElementById("preview-where").children, ["the page's own words in preview-where"]);
  view.renderState();
  assert.equal(here(), " For you alone, until you put it online.");
  assert.equal(shop.record().data.headline, "Signs");
});

test("an answer that never came loses nothing: the same press finishes the same save", async (t) => {
  const there = await service(t);
  const {panel, online, shown, text, doc} = page(new StubStorage(KEPT_BEFORE), there);
  there.down.push("lost");
  await panel.go();
  assert.deepEqual([shown("online-before"), online.record(), online.waiting()], [true, null, true]);
  assert.equal(text("online-status"), "Guild Street's server didn't answer. Check your connection and try again.");
  await panel.go();
  assert.equal(there.sent[0].headers.authorization, there.sent[1].headers.authorization);
  assert.equal(shown("online-after"), true);
  // Under another name after a lost answer: the first is taken down, not left behind.
  await panel.takeOffline();
  there.down.push("lost");
  await panel.go();
  doc.getElementById("online-name").value = "zoe";
  await panel.go();
  assert.deepEqual([online.record() && online.record().name, (await there.page("zoeobrien")).status], ["zoe", 404]);
});

test("a taken name: the shop's own handle is offered, and nothing is kept of the first try", async (t) => {
  const there = await service(t);
  const first = page(new StubStorage(KEPT_BEFORE), there);
  await first.panel.go();
  const second = page(new StubStorage(KEPT_BEFORE), there);
  await second.panel.go();
  assert.equal(second.text("online-message"), "zoeobrien is taken. zoeobrienk4x7 should be free: press again, or choose another.");
  assert.deepEqual([second.doc.getElementById("online-name").value, second.doc.getElementById("online-name").getAttribute("aria-invalid"), second.online.read()], ["zoeobrienk4x7", "true", null]);
  await second.panel.go();
  assert.equal(second.text("online-link"), "zoeobrienk4x7.guildstreet.site");
  // The first is untouched.
  assert.ok((await there.page("zoeobrien")).text.includes("Zoë"));
  // A name Guild Street keeps is offered with a number from the start, or refused as taken.
  const data = {...JSON.parse(KEPT_BEFORE[MyShop.KEY]).data, name: "Mina"};
  assert.equal(new OnlineShop({storage: new StubStorage(), places: PLACES}).suggest(data), "mina2");
  // A name in another script: the shop's own handle, which has an ending of its own.
  assert.equal(new OnlineShop({storage: new StubStorage(), places: PLACES}).suggest({...data, name: "이정표", handle: "shopq7m2"}), "shopq7m2");
});

test("a name that is none is said on its field, and nothing is sent", async (t) => {
  const there = await service(t);
  const {panel, doc, text} = page(new StubStorage(KEPT_BEFORE), there);
  for (const typed of ["", "z", "9lives", "zoe-obrien", "zoë", "a".repeat(31), "zoe.obrien", "https://zoe"]) {
    doc.getElementById("online-name").value = typed;
    await panel.go();
    assert.equal(text("online-message"), "Use 2 to 30 letters a to z and digits, starting with a letter.", typed);
  }
  assert.equal(there.sent.length, 0);
  doc.getElementById("online-name").value = " ZoeOBrien ";
  await panel.go();
  assert.equal(text("online-link"), "zoeobrien.guildstreet.site");
});

test("a shop whose time ran out, or that the operator took down, says so and can go online again", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const first = page(storage, there);
  await first.panel.go();
  there.clock.time += 60 * DAY;
  const later = page(storage, there);
  assert.deepEqual([later.shown("online-before"), later.text("online-status")], [true, "Your page went offline on Sun, Feb 28, 2027. You can put it online again."]);
  assert.equal(later.online.read(), null);
  await later.panel.go();
  assert.equal(later.shown("online-after"), true);
  // Taken down by the operator: the next save says so. (Within two minutes of the first press the
  // service may only not know it yet, and the page asks to try again.)
  there.clock.time += 3 * 60 * 1000;
  await there.shops.operate({do: "delete", name: "zoeobrien"});
  later.shop.save({...later.shop.record().data, headline: "Signs"}, new Date(there.clock.time));
  assert.equal(await later.panel.saved(), "Saved here. Your page is no longer online. You can put it online again at another address.");
  assert.deepEqual([later.shown("online-before"), later.online.read()], [true, null]);
});

test("a browser that would forget whose shop it is puts nothing online", async (t) => {
  const there = await service(t);
  // Storage off: the shop is in memory only.
  const off = page(null, there);
  off.shop.open(JSON.parse(KEPT_BEFORE[MyShop.KEY]).data);
  off.view.renderState();
  assert.deepEqual([off.shown("shop-online"), off.shown("online-before")], [true, false]);
  assert.equal(off.text("online-status"), OnlinePanel.WORDS.noKeep);
  // Storage that takes the shop but not the token: the request is never sent.
  const full = page(new StubStorage(KEPT_BEFORE, OnlineShop.KEY), there);
  await full.panel.go();
  assert.equal(full.text("online-status"), "This browser didn't keep what it needs to change your page later, so nothing was put online.");
  assert.equal(there.sent.length, 0);
});

test("removing a shop that is online takes its page down first; while that fails it stays, and may be removed anyway", async (t) => {
  const there = await service(t);
  const {panel, online, shop, view, text, shown} = page(new StubStorage(KEPT_BEFORE), there);
  assert.equal(panel.removing(), null, "Not online: nothing to wait for.");
  await panel.go();
  view.setConfirm(true);
  there.down.push("away");
  await view.onRemove();
  assert.notEqual(shop.record(), null);
  assert.equal(text("remove-status"), "Your shop was not removed: its page may still be online. Guild Street's server didn't answer. Check your connection and try again. If you remove it anyway, its page may stay at zoeobrien.guildstreet.site until Sun, Feb 28, 2027, and you can't change it or take it offline.");
  assert.deepEqual([shown("remove-anyway"), shown("shop-confirm"), online.record() !== null], [true, true, true]);
  // Answered, it goes.
  await view.onRemove();
  assert.deepEqual([shop.record(), online.read(), (await there.page("zoeobrien")).status, text("shop-status")], [null, null, 404, "Your shop is removed from this browser."]);
  // The other way out, with the service away for good: the maker knows what stays.
  const second = page(new StubStorage(KEPT_BEFORE), there);
  await second.panel.go();
  there.down.push("away");
  await second.view.onRemove();
  await second.press("remove-anyway");
  assert.deepEqual([second.shop.record(), second.online.read(), second.text("remove-status"), (await there.page("zoeobrien")).status], [null, null, "", 200]);
});

test("a shop never known to be online is not called online when it is removed, and there is always a way", async (t) => {
  const there = await service(t);
  const {panel, online, shop, view, text, shown, press, doc} = page(new StubStorage(KEPT_BEFORE), there);
  // The connection is cut before the press arrives: the shop was never online, and this page can't know.
  there.down.push("away", "away");
  await panel.go();
  view.setConfirm(true);
  await view.onRemove();
  const all = () => ["shop-status", "online-status", "remove-status"].map(text).join(" ");
  assert.doesNotMatch(all(), /still online/);
  assert.equal(text("remove-status"), "Your shop was not removed: we couldn't check whether it went online. Guild Street's server didn't answer. Check your connection and try again. If you remove it anyway, its page may stay at zoeobrien.guildstreet.site for up to 60 days, and you can't change it or take it offline.");
  assert.deepEqual([shown("remove-anyway"), shop.record() !== null, online.waiting()], [true, true, true]);
  // Connected again at once: the service knows no such shop, but may not know the newest.
  await view.onRemove();
  assert.doesNotMatch(all(), /still online/);
  assert.equal(text("remove-status"), "Your shop was not removed: we couldn't check whether it went online. Try again in two minutes. If you remove it anyway, its page may stay at zoeobrien.guildstreet.site for up to 60 days, and you can't change it or take it offline.");
  // "Keep it" takes the words away with the question.
  view.setConfirm(false);
  assert.deepEqual([text("remove-status"), shown("remove-anyway")], ["", false]);
  // Removed anyway: the shop and the record are gone, whatever the service says.
  await view.onRemove();
  await press("remove-anyway");
  assert.deepEqual([shop.record(), online.read(), text("shop-status")], [null, null, "Your shop is removed from this browser."]);
  assert.equal(doc.getElementById("shop-confirm").hidden, true);
  // Or two minutes later: then the service's word is enough.
  const other = page(new StubStorage(KEPT_BEFORE), there);
  there.down.push("away");
  await other.panel.go();
  there.clock.time += 2 * 60 * 1000;
  await other.view.onRemove();
  assert.deepEqual([other.shop.record(), other.online.read()], [null, null]);
});

test("\"Keep it\" while the page is being taken down keeps the shop", async (t) => {
  const there = await service(t);
  const {panel, online, shop, view, text} = page(new StubStorage(KEPT_BEFORE), there);
  await panel.go();
  const answer = later();
  there.down.push(answer.promise);
  view.setConfirm(true);
  const going = view.onRemove();
  // A second press meanwhile starts nothing.
  view.onRemove();
  await until(() => there.sent.length === 2);
  view.setConfirm(false);
  answer.end();
  await going;
  assert.deepEqual([shop.record() !== null, online.read(), there.sent.length], [true, null, 2]);
  assert.match(text("online-status"), /^Your shop is offline/);
  // Pressed before anything was sent, it stops even that.
  await panel.go();
  view.setConfirm(true);
  const stopped = view.onRemove();
  view.setConfirm(false);
  await stopped;
  assert.deepEqual([shop.record() !== null, online.record() !== null, there.sent.length], [true, true, 3]);
});

test("a refusal after an answer was lost does not lose the right to take the page down", async (t) => {
  for (const refusal of [{status: 422, code: "data"}, {status: 429, code: "network"}, {status: 413, code: "long"}, {status: 409, code: "taken"}]) {
    const there = await service(t);
    const {panel, online, shown} = page(new StubStorage(KEPT_BEFORE), there);
    there.down.push("lost", refusal);
    await panel.go();
    assert.equal((await there.page("zoeobrien")).status, 200, "It is online, and this page does not know.");
    const {token} = online.read();
    await panel.go();
    assert.equal(online.read() && online.read().token, token, refusal.code);
    // The same press once more finishes that first save, and the page can be taken down.
    panel.el["online-name"].value = "zoeobrien";
    await panel.go();
    assert.equal(shown("online-after"), true, refusal.code);
    await panel.takeOffline();
    assert.equal((await there.page("zoeobrien")).status, 404, refusal.code);
  }
  // A first try refused for certain leaves nothing behind.
  const there = await service(t);
  const {panel, online} = page(new StubStorage(KEPT_BEFORE), there);
  there.down.push({status: 429, code: "network"});
  await panel.go();
  assert.equal(online.read(), null);
});

test("a late answer brings back no shop taken offline in another tab, and gives a new shop no old address", async (t) => {
  // Browsers without locks, where two tabs can't wait for each other.
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const first = page(storage, there);
  await first.panel.go();
  there.clock.time += 3 * 60 * 1000;
  const second = page(storage, there);
  const answer = later();
  there.down.push(answer.promise);
  first.edit({headline: "Signs"});
  first.view.onSubmit({preventDefault: () => {}});
  await until(() => there.sent.length === 2);
  await second.panel.takeOffline();
  assert.equal(second.online.read(), null);
  answer.end();
  await until(() => !first.panel.busy);
  assert.deepEqual([storage.getItem(OnlineShop.KEY), (await there.page("zoeobrien")).status], [null, 404]);
  assert.equal(first.text("shop-status"), "Saved here. Your shop went offline in the meantime.");
  assert.equal(first.shown("online-before"), true);

  // The save arrives after the other tab took the shop offline: it put the page back, so it is
  // taken down again; the other tab's new shop keeps its own address.
  await first.panel.go();
  there.clock.time += 3 * 60 * 1000;
  const slow = later();
  const send = first.online.fetch;
  first.online.fetch = async (...args) => {
    first.online.fetch = send;
    await slow.promise;
    return send(...args);
  };
  first.edit({headline: "Menus"});
  first.view.onSubmit({preventDefault: () => {}});
  await until(() => first.panel.busy);
  second.heard();
  await second.view.onRemove();
  assert.equal(second.shop.record(), null);
  second.shop.open({...JSON.parse(KEPT_BEFORE[MyShop.KEY]).data, name: "Noor Haddad", handle: "noorhaddadk4x7"});
  second.view.renderState();
  await second.panel.go();
  const kept = storage.getItem(OnlineShop.KEY);
  assert.equal(JSON.parse(kept).name, "noorhaddad");
  slow.end();
  await until(() => !first.panel.busy);
  assert.equal(storage.getItem(OnlineShop.KEY), kept);
  assert.deepEqual([(await there.page("zoeobrien")).status, (await there.page("noorhaddad")).status], [404, 200]);
});

test("in a browser with locks, one tab's request waits for the other's", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const asked = [];
  let turn = Promise.resolve();
  const locks = {
    request: (name, work) => {
      asked.push(name);
      const mine = turn.then(() => work({name: name}));
      turn = mine.catch(() => {});
      return mine;
    },
  };
  const first = page(storage, there, locks);
  await first.panel.go();
  const second = page(storage, there, locks);
  const answer = later();
  there.down.push(answer.promise);
  first.edit({headline: "Signs"});
  first.view.onSubmit({preventDefault: () => {}});
  await until(() => there.sent.length === 2);
  const off = second.panel.takeOffline();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(there.sent.length, 2, "Taking it offline waits.");
  answer.end();
  await off;
  assert.deepEqual(there.sent.map((request) => request.method), ["PUT", "PUT", "DELETE"]);
  assert.deepEqual(asked, [OnlineShop.KEY, OnlineShop.KEY, OnlineShop.KEY]);
  assert.deepEqual([storage.getItem(OnlineShop.KEY), (await there.page("zoeobrien")).status], [null, 404]);
});

test("no sentence stays after what it says is over", async (t) => {
  const there = await service(t);
  const {panel, view, text, edit, save, shown} = page(new StubStorage(KEPT_BEFORE), there);
  await panel.go();
  // Not removed, then updated.
  there.down.push("away");
  view.setConfirm(true);
  await view.onRemove();
  await panel.go();
  assert.deepEqual([text("remove-status"), shown("remove-anyway"), text("shop-status"), text("online-status")], ["", false, "", "Saved, here and online."]);
  // Behind, then updated: the form's sentence goes too.
  edit({headline: "Signs"});
  there.down.push("away");
  await save();
  assert.equal(text("shop-status"), "Saved here. The page online may not have your last changes yet. Guild Street's server didn't answer. Check your connection and try again.");
  await panel.go();
  assert.deepEqual([text("shop-status"), text("online-status")], ["", "Saved, here and online."]);
  // A name refused, then another that goes through.
  const other = page(new StubStorage(KEPT_BEFORE), there);
  await other.panel.go();
  assert.match(other.text("online-message"), /^zoeobrien is taken/);
  await other.panel.go();
  assert.deepEqual([other.text("online-message"), other.shown("online-after")], ["", true]);
});

test("two tabs: \"Saved, here and online.\" is never beside \"may not have your last changes\"", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const first = page(storage, there);
  await first.panel.go();
  const second = page(storage, there);
  const said = ({text}) => `${text("shop-status")} ${text("online-status")}`.trim();
  first.edit({headline: "Signs"});
  await first.save();
  assert.equal(said(first), "Saved, here and online.");
  // The other tab saves again, and its update does not arrive.
  second.heard();
  second.edit({headline: "Menus"});
  there.down.push("away");
  await second.save();
  first.heard();
  assert.equal(said(first), "The page online may not have your last changes yet.");
  assert.equal(first.shown("online-update"), true);
  // It arrives at the second try: the first tab stops saying so.
  await second.panel.go();
  first.heard();
  assert.deepEqual([said(first), first.shown("online-update")], ["", false]);
  // An answer that comes back after the other tab saved something newer.
  const answer = later();
  there.down.push(answer.promise);
  first.edit({headline: "Posters"});
  first.view.onSubmit({preventDefault: () => {}});
  await until(() => there.sent.length === 5);
  second.heard();
  second.shop.save({...second.shop.data(), headline: "Labels"});
  first.heard();
  answer.end();
  await until(() => !first.panel.busy);
  assert.equal(first.text("shop-status"), "Saved here. The page online may not have your last changes yet.");
});

test("saved again while an update is on its way: the second goes after it, and the page says so once", async (t) => {
  const there = await service(t);
  const {panel, edit, view, text} = page(new StubStorage(KEPT_BEFORE), there);
  await panel.go();
  const answer = later();
  there.down.push(answer.promise);
  edit({headline: "Signs"});
  view.onSubmit({preventDefault: () => {}});
  await until(() => there.sent.length === 2);
  edit({headline: "Menus"});
  view.onSubmit({preventDefault: () => {}});
  assert.equal(text("shop-status"), "Saved here. Updating the page online…");
  answer.end();
  await until(() => there.sent.length === 3 && !panel.busy);
  assert.equal(`${text("shop-status")} ${text("online-status")}`.trim(), "Saved, here and online.");
  assert.ok((await there.page("zoeobrien")).text.includes("Menus"));
});

test("after a lost answer the page says the shop may be online, also when it is opened again", async (t) => {
  const there = await service(t);
  const storage = new StubStorage(KEPT_BEFORE);
  const first = page(storage, there);
  assert.match(first.here(), /For you alone, until you put it online\./);
  there.down.push("lost");
  await first.panel.go();
  assert.match(first.here(), /It may be online too\./);
  const again = page(storage, there);
  assert.equal(again.text("online-status"), 'Your shop may be online at zoeobrien.guildstreet.site: no answer has come. Press "Put it online" again to make sure.');
  assert.match(again.here(), /It may be online too\./);
  assert.match(again.text("shop-keep"), /you can't change your page online or take it offline/);
  await again.panel.go();
  assert.equal(again.text("online-status"), "Anyone with the address can open it now.");
  // Longer than a shop stays online, it says nothing of it any more.
  const old = {...JSON.parse(storage.getItem(OnlineShop.KEY)), savedAt: null, expiresAt: null, askedAt: there.clock.time - 61 * DAY};
  storage.setItem(OnlineShop.KEY, JSON.stringify(old));
  const late = page(storage, there);
  assert.deepEqual([late.text("online-status"), late.panel.removing()], ["", null]);
});

test("what the service would refuse in a text is refused on its field, before anything is sent", async (t) => {
  const there = await service(t);
  const hidden = ["\u061c", "\u200b", "\u3164", "\u00ad", "\u{e0041}", "\u202e", "\u2060"];
  const {panel, edit, doc, text, online} = page(new StubStorage(KEPT_BEFORE), there);
  for (const character of hidden) {
    edit({name: `Zoë${character} O'Brien`});
    await panel.go();
    assert.equal(text("shop-name-msg"), "There's a hidden character in your name. Clear the field and type it again.", JSON.stringify(character));
    assert.equal(doc.getElementById("shop-name").getAttribute("aria-invalid"), "true");
  }
  assert.deepEqual([there.sent.length, online.read()], [0, null]);
  // Each field of the form's text says it of itself.
  const data = JSON.parse(KEPT_BEFORE[MyShop.KEY]).data;
  const form = ShopData.formFrom(data);
  const wrong = {
    headline: "the line about your work", location: "where you work", languages: "your languages", roles: "your roles", skills: "your skills",
  };
  for (const [field, called] of Object.entries(wrong)) {
    const {problems} = ShopData.check({...form, [field]: "a\u200bb"}, data.handle);
    assert.deepEqual(problems.map((problem) => problem.text), [`There's a hidden character in ${called}. Clear the field and type it again.`], field);
    assert.ok(doc.knownIds.has(problems[0].id) && doc.knownIds.has(problems[0].msg), problems[0].id);
  }
  const {problems} = ShopData.check({...form, rules: ["Fine.", "No\u200bne."], shown: [{title: "A\u00add", url: ""}, {title: "B", url: `https://example.com/${"a".repeat(500)}`}]}, data.handle);
  assert.deepEqual(problems.map(({text: words}) => words), [
    "There's a hidden character in this rule. Clear the field and type it again.",
    "There's a hidden character in this title. Clear the field and type it again.",
    "Keep this link to 500 characters.",
  ]);
  assert.equal(new Set(problems.map((problem) => problem.id)).size, 3);
  // A name with nothing to see in it is no name.
  for (const name of ["\u3164\u3164", "\u2800", "\u0301"]) {
    assert.equal(ShopData.check({...form, name: name}, data.handle).problems.length, 1, JSON.stringify(name));
  }
});

test("what looks like a hidden character but belongs stays: emoji, flags, and scripts that join", () => {
  const data = JSON.parse(KEPT_BEFORE[MyShop.KEY]).data;
  const form = ShopData.formFrom(data);
  for (const name of [
    "\u{1f469}\u200d\u{1f3a8} Zoë", "\u{1f468}\u{1f3fd}\u200d\u{1f4bb}", "\u2764\ufe0f\u200d\u{1f525}", "\u{1f3f3}\ufe0f\u200d\u{1f308}", "1\ufe0f\u20e3 Studio",
    "\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}", "\u{1f1f0}\u{1f1f7} 이정표", "می\u200cخواهم", "क्\u200dष", "അവന്\u200d", "ශ\u0dca\u200dරී", "葛\u{e0100}城", "佐藤 愛子",
  ]) {
    assert.deepEqual(ShopData.check({...form, name: name}, data.handle).problems, [], JSON.stringify(name));
  }
});

test("the words about a name reach a screen reader", async () => {
  assert.ok(PAGE_HTML.includes('<p class="online-message" id="online-message" role="status"></p>'));
  assert.ok(PAGE_HTML.includes('<p class="remove-status" id="remove-status" role="status"></p>'));
  // Empty, the lines stay in what a screen reader knows: "display: none" would take them out.
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.(online-message|online-status|remove-status):empty[^{]*\{[^}]*display:\s*none/);
});

test("no name the service keeps is ever offered, and one that is typed is refused before anything is sent", async (t) => {
  const kept = keptNames(PLACES.kept);
  const online = new OnlineShop({storage: new StubStorage(), places: PLACES});
  const data = JSON.parse(KEPT_BEFORE[MyShop.KEY]).data;
  const offered = {Claude: "claude2", "Guild Street Fan": "shopk4x7", Tally: "tally2", "Pay Pal": "paypal2", Mina: "mina2", "Zoë O'Brien": "zoeobrien"};
  for (const [name, expected] of Object.entries(offered)) {
    const handle = ShopData.handleFrom(name, [], "k4x7");
    const suggested = online.suggest({...data, name: name, handle: handle});
    assert.equal(isKept(suggested, kept), false, `${name} was offered ${suggested}.`);
    assert.equal(suggested, expected);
    assert.equal(isKept(online.spare({...data, handle: handle}), kept), false, name);
  }
  // Not one of the whole list, whoever is called so.
  for (const name of kept) {
    const suggested = online.suggest({...data, name: name, handle: `${name.slice(0, 26)}k4x7`});
    assert.equal(isKept(suggested, kept), false, `${name} was offered ${suggested}.`);
  }
  // Typed, it is refused here, in the words for any name that is taken.
  const there = await service(t);
  const typed = page(new StubStorage(KEPT_BEFORE), there);
  typed.doc.getElementById("online-name").value = "claude";
  await typed.panel.go();
  assert.equal(typed.text("online-message"), "claude is taken. zoeobrienk4x7 should be free: press again, or choose another.");
  assert.equal(there.sent.length, 0);
});

test("a record this version did not write, or a broken one, is no shop online", () => {
  const good = {v: 1, name: "noor", token: "a".repeat(43), from: "x", askedAt: 1, savedAt: 2, expiresAt: 9e15};
  const read = (record) => new OnlineShop({storage: new StubStorage({[OnlineShop.KEY]: typeof record === "string" ? record : JSON.stringify(record)}), places: PLACES}).record();
  assert.equal(read(good).url, "https://noor.guildstreet.site/");
  for (const bad of ["", "{", "null", {...good, v: 2}, {...good, name: "evil.example"}, {...good, name: "../x"}, {...good, token: "short"}, {...good, savedAt: "2"}, {...good, expiresAt: null}]) {
    assert.equal(read(bad), null, JSON.stringify(bad));
  }
});

test("the card on the street: the way to put the shop online, then its address", async (t) => {
  const there = await service(t);
  const storage = new StubStorage();
  const {shop, online, panel, view} = page(storage, there);
  const calls = [];
  const lot = new LotControl();
  const views = {show: (name) => calls.push(name)};
  const link = new LotLink({shop: shop, online: online, lot: lot, views: views, shopView: {panel: {focusTitle: () => calls.push("panel")}}, later: () => {}}).connect();
  assert.equal(lot.online, null, "No shop: no way.");
  shop.open(JSON.parse(KEPT_BEFORE[MyShop.KEY]).data);
  lot.setShop({name: "Zoë O'Brien"});
  lot.openCard("note", true);
  assert.deepEqual(lot.cardView().online, {words: "Put it online", url: null});
  link.putOnline();
  assert.deepEqual(calls, ["shop", "panel"]);
  view.renderState();
  await panel.go();
  assert.deepEqual(lot.cardView().online, {words: "zoeobrien.guildstreet.site", url: "https://zoeobrien.guildstreet.site/"});
  await panel.takeOffline();
  assert.deepEqual(lot.cardView().online, {words: "Put it online", url: null});
  shop.remove();
  assert.equal(lot.online, null);
  // Where this browser keeps nothing, the card does not offer it.
  const memory = new MyShop({});
  memory.open(JSON.parse(KEPT_BEFORE[MyShop.KEY]).data);
  assert.equal(LotLink.onlineOf(memory, online), null);
  // The markup: a plank that is a link to the shop view, so it works before the scripts do.
  assert.ok(PAGE_HTML.includes('<a class="wood" id="lot-online" href="#shop" hidden>Put it online</a>'));
});
