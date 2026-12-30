// What a shop may be made of: src/input.mjs and src/names.mjs, with everything a hostile sender
// could put in place of what the form makes.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { SHOPS } from "../../../sites/desk/js/shops-config.js";
import { ShopAddress } from "../../../sites/desk/js/shop-address.js";
import { ShopData } from "../../../sites/desk/js/shop-data.js";
import { PACKAGE_KINDS } from "../../../sites/desk/js/package-kinds.js";
import { MAX_BODY, MAX_LINK } from "../src/limits.mjs";
import { readShop } from "../src/input.mjs";
import { isKept, keptNames } from "../src/names.mjs";
import { FOLDERS, HOSTS, shop } from "./helpers.mjs";

/**
 * Send one shop changed by a function, and expect a refusal that repeats nothing of it.
 *
 * :param change: (data) => {}, changing the data in place.
 * :param what: What is wrong with it.
 */
function refused(change, what) {
  const data = shop();
  change(data);
  const read = readShop({data: data}, "noor");
  assert.equal(read.ok, false, `${what} was taken.`);
  assert.match(read.why, /^[\x20-\x7e]{1,120}$/, what);
  assert.doesNotMatch(read.why, /evil|<|script/i, what);
}

test("a shop as the form makes it is taken, and what is kept is this code's own copy", () => {
  const sent = shop();
  const read = readShop({data: sent}, "noor");
  assert.equal(read.ok, true, read.why);
  assert.deepEqual(read.data, sent);
  assert.notEqual(read.data, sent);
  // Every kind of work the form has, the most rules and pieces of work it takes, and a rush fee.
  const full = shop("noor", {
    works: PACKAGE_KINDS.kinds.map((kind) => ({kind: kind.id, small: "1", standard: "2", large: "3"})),
    rules: ["One.", "Two, with a comma.", "Three."],
    shown: [1, 2, 3, 4].map((number) => ({title: `Work ${number}`, url: number === 4 ? "" : `https://example.com/${number}?a=1&b=2`})),
    rush: true,
    rushPct: "20",
    rushDays: "7",
    rate: "68.50",
    name: "佐藤 愛子 “O'Neil” & Søn",
  });
  assert.equal(readShop({data: full}, "noor").ok, true);
});

test("the longest shop the form can make fits in a request", () => {
  const long = (count) => "語".repeat(count);
  const full = shop("noor", {
    name: long(80),
    headline: long(140),
    location: long(80),
    works: PACKAGE_KINDS.kinds.map((kind) => ({kind: kind.id, small: "1000", standard: "1000", large: "1000"})),
    rules: [0, 1, 2].map((number) => number + long(199)),
    shown: [0, 1, 2, 3].map((number) => ({title: number + long(99), url: `https://example.com/${number}${"a".repeat(MAX_LINK - 21)}`})),
    languages: Array.from({length: 12}, (_, number) => `${long(37)}${10 + number}`).join(","),
    roles: Array.from({length: 6}, (_, number) => `${long(58)}${number}`).join(","),
    skills: Array.from({length: 20}, (_, number) => `${long(57)}${10 + number}`).join(","),
  });
  const read = readShop({data: full}, "noor");
  assert.equal(read.ok, true, read.why);
  assert.ok(Buffer.byteLength(JSON.stringify({data: full})) < MAX_BODY, `${Buffer.byteLength(JSON.stringify({data: full}))} bytes`);
});

test("only {data} is taken, and only an object", () => {
  for (const sent of [null, 1, "x", [], {}, {data: null}, {data: []}, {data: "x"}, {data: shop(), more: 1}, shop()]) {
    const read = readShop(sent, "noor");
    assert.equal(read.ok, false, JSON.stringify(sent));
  }
  assert.equal(readShop({data: shop("other")}, "noor").ok, false, "a shop with another shop's handle");
});

test("no field the form does not make is taken", () => {
  refused((data) => { data.evil = 1; }, "an unknown field");
  refused((data) => { Object.defineProperty(data, "__proto__", {value: {evil: 1}, enumerable: true}); }, "a __proto__ field");
  refused((data) => { data.shortName = "Evil"; }, "a member's shortName");
  refused((data) => { data.labelRules = [{rule: data.workingRules[0], kinds: ["design"], words: ["evil"]}]; }, "a member's labelRules");
  refused((data) => { data.packages[0].startsAfter = ["copy"]; }, "startsAfter");
  refused((data) => { data.packages[0].label = "Evil design"; }, "a kind of work under another name");
  refused((data) => { data.packages[0].evil = 1; }, "an unknown field in a package");
  refused((data) => { data.rate.evil = 1; }, "an unknown field in the rate");
  refused((data) => { data.portfolio[0].evil = 1; }, "an unknown field in a piece of work");
  refused((data) => { data.sample = true; }, "a sample");
  refused((data) => { delete data.sample; }, "a missing field");
  refused((data) => { data.rate.currency = "EUR"; }, "a currency the form does not offer");
});

test("no markup, script, template or hidden character is taken in any text", () => {
  const places = [
    (data, text) => { data.name = text; },
    (data, text) => { data.headline = text; },
    (data, text) => { data.location = text; },
    (data, text) => { data.languages = [text]; },
    (data, text) => { data.roles = [text]; },
    (data, text) => { data.skills = [text]; },
    (data, text) => { data.workingRules = [text]; },
    (data, text) => { data.portfolio = [{title: text}]; },
  ];
  const hostile = [
    "<script>evil()</script>", "<img src=x onerror=evil()>", "</title><script>", "a {{evil}} b", "${evil}", "`evil`",
    "\"\"\" evil", "two\nlines", "two\rlines", "nul\u0000", "bell\u0007", "\u202Eevil", "a\u2028b", "a\u2066b", "\ufeffa",
    "half \ud83d", " evil ", "", " ", "x".repeat(300),
  ];
  for (const place of places) {
    for (const text of hostile) {
      refused((data) => place(data, text), JSON.stringify(text));
    }
  }
});

test("no invisible or direction mark is taken, wherever it stands, and the form knows each", () => {
  const marks = [
    "\u061c", "\u200b", "\u3164", "\u00ad", "\u{e0001}", "\u{e0041}", "\u{e007f}", "\u034f", "\u115f", "\u1160", "\u17b4", "\u180e", "\u200e",
    "\u200f", "\u202a", "\u2060", "\u2064", "\u206a", "\u2068", "\uffa0", "\ufff9", "\ufffc", "\u{1d173}", "\u{e0100}", "\ufe0f", "\u200c", "\u200d",
  ];
  for (const mark of marks) {
    for (const text of [`No${mark}or`, `Noor${mark}`, `${mark}Noor`]) {
      const name = JSON.stringify([...text].map((letter) => letter.codePointAt(0).toString(16)));
      refused((data) => { data.name = text; }, name);
      refused((data) => { data.portfolio = [{title: text}]; }, name);
      assert.deepEqual(ShopData.offline({...shop(), name: text}), [{field: "name", kind: "hidden"}], name);
    }
  }
  // A letter written with what only an emoji or another script may have after it, and more than one.
  for (const text of ["ا\u200c\u200c\u200cب", "\u{1f600}\ufe0f\ufe0e", "\u{1f600}\u{e0100}", "\u{1f3f4}\u{e0065}\u{e0076}\u{e0069}\u{e006c}\u{e007f}", "\u{1f469}\u200d\u200d\u{1f3a8}"]) {
    refused((data) => { data.headline = text; }, JSON.stringify(text));
  }
});

test("a text has something to see in it", () => {
  for (const text of ["\u3164", "\u3164\u3164", "\u2800", "\u2800 \u2800", "\u0301", "\u00a0\u0301"]) {
    refused((data) => { data.name = text; }, JSON.stringify(text));
    refused((data) => { data.roles = [text]; }, JSON.stringify(text));
  }
});

test("emoji, flags and the scripts that need joiners are taken", () => {
  for (const text of [
    "\u{1f469}\u200d\u{1f3a8} Noor", "\u{1f468}\u{1f3fd}\u200d\u{1f4bb}", "\u{1f469}\u200d\u2764\ufe0f\u200d\u{1f468}", "\u{1f3f3}\ufe0f\u200d\u{1f308}", "1\ufe0f\u20e3", "\u2122\ufe0e",
    "\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f} Cardiff", "\u{1f1f0}\u{1f1f7}", "می\u200cخواهم", "क्\u200dष", "ন\u09cd\u200cন", "അവന്\u200d",
    "ශ\u0dca\u200dරී", "葛\u{e0100}城", "ᠮᠣᠩᠭᠣᠯ\u180eᠠ", "이정표", "محمد", "e\u0301",
  ]) {
    const data = shop();
    data.name = text;
    data.roles = [text];
    const read = readShop({data: data}, "noor");
    assert.equal(read.ok, true, `${JSON.stringify(text)}: ${read.why}`);
  }
});

test("values of another type are refused, never read as text", () => {
  // The few of the values below that the field does take.
  const right = new Set([
    ...["rushSurchargePct", "rushWithinDays", "weeklyHours", "minHours"].map((key) => `${key} 1`),
    ...["workingRules", "portfolio"].map((key) => `${key} []`),
    ...["languages", "roles", "skills", "workingRules"].map((key) => `${key} ["a"]`),
  ]);
  for (const value of [null, 1, true, {}, [], ["a"], {toString: "evil"}, {length: 1}]) {
    for (const key of Object.keys(shop())) {
      if (!right.has(`${key} ${JSON.stringify(value)}`)) {
        refused((data) => { data[key] = value; }, `${key} ${JSON.stringify(value)}`);
      }
    }
    refused((data) => { data.portfolio[0].url = value; }, `url ${JSON.stringify(value)}`);
    refused((data) => { data.portfolio[0].title = value; }, `title ${JSON.stringify(value)}`);
    refused((data) => { data.packages[0].hours = value; }, `hours ${JSON.stringify(value)}`);
    if (value !== 1) {
      refused((data) => { data.packages[0].hours.small = value; }, `small ${JSON.stringify(value)}`);
    }
  }
  refused((data) => { data.portfolio[0].url = ["https://example.com/cafe"]; }, "a link in a list");
});

test("links are https, without a user name, and not too long", () => {
  for (const url of [
    "http://example.com/", "javascript:evil()", "JavaScript:evil()", "data:text/html,evil", "https://evil:evil@example.com/",
    "https://evil@example.com/", "//example.com/", "example.com", "ftp://example.com/", "blob:https://example.com/1",
    "https://example.com/ evil", "https://example.com/\"onmouseover=\"evil()", `https://example.com/${"a".repeat(MAX_LINK)}`,
    "HTTPS://EXAMPLE.COM/", "",
  ]) {
    refused((data) => { data.portfolio[0].url = url; }, url);
  }
});

test("numbers are in their ranges, and no more rules or work than the form takes", () => {
  refused((data) => { data.rate.amount = 0; }, "no rate");
  refused((data) => { data.rate.amount = -5; }, "a rate below nothing");
  refused((data) => { data.rate.amount = 1e9; }, "too high a rate");
  refused((data) => { data.rate.amount = 1.234; }, "a rate with three decimals");
  refused((data) => { data.rate.amount = "55"; }, "a rate as text");
  refused((data) => { data.weeklyHours = 81; }, "too many hours");
  refused((data) => { data.workDays = ["Mon", "Mon"]; }, "a day twice");
  refused((data) => { data.workDays = ["Tue", "Mon"]; }, "days in another order than the form's");
  refused((data) => { data.availableFrom = "2027-02-30"; }, "a day that does not exist");
  refused((data) => { data.timezone = "Evil/Zone"; }, "a time zone that does not exist");
  refused((data) => { data.workingRules = ["1", "2", "3", "4"]; }, "four rules");
  refused((data) => { data.portfolio = [1, 2, 3, 4, 5].map((number) => ({title: `Work ${number}`})); }, "five pieces of work");
});

test("a name is a host name of letters a to z and digits, and nothing else", () => {
  for (const name of ["no", "noor", "noorhaddadk4x7", "a1", "a".repeat(30)]) {
    assert.equal(ShopAddress.isName(name), true, name);
  }
  for (const name of ["", "a", "1noor", "Noor", "noor-haddad", "noor_haddad", "noor.haddad", "nöor", "nооr", "noor ", "xn--noor", "a".repeat(31), "../noor", "noor/..", null, 5, ["noor"]]) {
    assert.equal(ShopAddress.isName(name), false, JSON.stringify(name));
  }
});

test("the names of Guild Street, of hosts, brands, sign-in and payment pages are kept", () => {
  const names = keptNames(SHOPS.kept);
  const kept = [
    "mina", "tomas", "aiko", "jp", "arbiter", "shops", "harborinn", "lanternwalks", "guildstreet", "lot", "yours", "desk",
    "www", "api", "v1", "mail", "admin", "support", "status", "login", "signin", "account", "verify", "password", "pay",
    "payment", "billing", "bank", "wallet", "vercel", "anthropic", "claude", "openai", "otari", "google", "paypal",
    "tally", "tallyhouse", "mytallyhouse", "guild", "theguildstreet", "guildstreetpay", "runtime", "bridge", "operator",
  ];
  for (const name of kept) {
    assert.equal(isKept(name, names), true, name);
  }
  for (const name of ["noor", "noorhaddad", "minaoh", "constructor", "tostring"]) {
    assert.equal(isKept(name, names), false, name);
  }
  // Every kept name of the generated file is one a shop could have asked for, and is refused.
  for (const name of SHOPS.kept) {
    assert.equal(ShopAddress.isName(name) && isKept(name, names), true, name);
  }
});

test("the two address forms give and find the same shop", () => {
  const hosts = new ShopAddress(HOSTS);
  assert.equal(hosts.url("noor"), "https://noor.guildstreet.site/");
  assert.equal(hosts.shown("noor"), "noor.guildstreet.site");
  assert.deepEqual(hosts.around(), {before: "", after: ".guildstreet.site"});
  assert.deepEqual(hosts.find("noor.guildstreet.site", "/"), {name: "noor", file: ""});
  assert.deepEqual(hosts.find("NOOR.guildstreet.site", "/links.json"), {name: "noor", file: "links.json"});
  for (const host of ["guildstreet.site", "a.noor.guildstreet.site", "noor.guildstreet.site.evil.com", "noorguildstreet.site", "evil.com", "noor.guildstreet.site:8080", "-noor.guildstreet.site", ""]) {
    assert.equal(hosts.find(host, "/"), null, host);
  }
  const folders = new ShopAddress(FOLDERS);
  assert.equal(folders.url("noor"), "https://shops.guildstreet.site/noor/");
  assert.deepEqual(folders.around(), {before: "shops.guildstreet.site/", after: ""});
  assert.deepEqual(folders.find("shops.guildstreet.site", "/noor/runtime/ui.js"), {name: "noor", file: "runtime/ui.js"});
  assert.deepEqual(folders.find("shops.guildstreet.site", "/noor"), {name: "noor", file: null});
  for (const [host, path] of [["shops.guildstreet.site", "/"], ["shops.guildstreet.site", "//noor/"], ["noor.guildstreet.site", "/noor/"], ["shops.guildstreet.site", "/No/"]]) {
    assert.equal(folders.find(host, path), null, `${host}${path}`);
  }
  assert.throws(() => new ShopAddress({service: "https://a.b/", address: "https://a.b/shop/"}));
  assert.throws(() => new ShopAddress({service: "https://a.b/", address: "https://x{name}.b.c/"}));
  assert.throws(() => hosts.url("no.pe"));
  assert.throws(() => hosts.apiUrl("../operator"));
});

test("the form's own handles can be names", () => {
  assert.equal(ShopAddress.isName(ShopData.handleFrom("Noor Haddad", [], ShopData.newTail())), true);
});
