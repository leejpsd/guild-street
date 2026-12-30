// What only the public service can show, asked of it and measured (deploy/README.md says when).
//
// Usage, from the repository root:
//   node services/shops/scripts/check-live.mjs hosts <file>
//     Writes down how every address Guild Street has already answers: status, headers that matter,
//     a hash of the page, and its certificate. With a file that is there, it compares, and fails on
//     any difference. Before the wildcard, and after it.
//   node services/shops/scripts/check-live.mjs shop
//     Puts a test shop online as the desk would, opens its own https address, asks for a file with
//     HEAD and then with GET, takes the shop offline, and measures how long its page still shows.
//   node services/shops/scripts/check-live.mjs networks
//     Puts test shops online until this network has had its three a day, then asks once more with
//     headers that claim another network: that must be refused too. After it this network can put
//     no new shop online until tomorrow (UTC).
//   Each takes --use local for this machine's service (services/shops/server.mjs).
// It ends with 1 when something is not as it must be; then nothing further may be deployed.
//
// - The addresses are shared/site-addresses.json's, never typed in here.
// - A test shop says what it is, has a random name, and is taken offline whatever happens. If even
//   that fails, the operator's command for it is printed. "shop" costs 3 of Blob's 2,000 writes a
//   month, "networks" 9.
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_MINUTES, ShopAddress } from "../../../sites/desk/js/shop-address.js";
import { ShopData } from "../../../sites/desk/js/shop-data.js";
import { NEW_PER_NETWORK } from "../src/limits.mjs";

const ADDRESSES = new URL("../../../shared/site-addresses.json", import.meta.url);

/**
 * The addresses Guild Street already has: the desk, the members, the sellers and the arbiter.
 *
 * :param table: shared/site-addresses.json, parsed.
 * :return: The production base URLs.
 */
export function hostsOf(table) {
  return [
    table.desk.production,
    ...Object.keys(table.local).map((handle) => table.production.replace("{handle}", handle)),
    ...Object.values(table.arbiterService.sellers).map((seller) => seller.production),
    table.arbiter.production,
  ];
}

/**
 * How one address answers, with the certificate it shows.
 *
 * :param url: The address.
 * :param options: More of https.request()'s options, for a test's own server.
 * :return: A promise of {status, type, policy, page, certificate, fingerprint}, or {error}.
 */
export function look(url, options = {}) {
  return new Promise((resolve) => {
    const request = https.request(url, {agent: false, ...options}, async (response) => {
      const certificate = response.socket.getPeerCertificate();
      const hash = createHash("sha256");
      for await (const chunk of response) {
        hash.update(chunk);
      }
      resolve({
        status: response.statusCode,
        type: response.headers["content-type"] || "",
        policy: response.headers["content-security-policy"] || "",
        page: hash.digest("hex"),
        certificate: `${certificate.subject.CN} (${certificate.subjectaltname}), by ${certificate.issuer.O || certificate.issuer.CN}`,
        fingerprint: certificate.fingerprint256,
      });
    });
    request.setTimeout(20000, () => request.destroy(new Error("no answer in 20 seconds")));
    request.on("error", (error) => resolve({error: error.code || error.message}));
    request.end();
  });
}

/**
 * What differs between two looks at the same addresses.
 *
 * :param before: {<url>: look()}.
 * :param after: The same, later.
 * :return: The differences, as lines. A new certificate for the same names is one too, with a word
 *   on it.
 */
export function differences(before, after) {
  const lines = [];
  for (const url of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [was, is] = [before[url] || {}, after[url] || {}];
    for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (was[key] !== is[key]) {
        const renewed = key === "fingerprint" && was.certificate === is.certificate ? " (a new certificate for the same names: it may only have been renewed)" : "";
        lines.push(`${url} ${key}: was ${was[key]}, is ${is[key]}${renewed}`);
      }
    }
  }
  return lines;
}

/**
 * Asks the publishing service as the desk does.
 */
export class Trial {
  /**
   * :param places: {desk, service, address}, base URLs and the pattern of the shops' addresses.
   * :param parts: {fetch, wait, now, say}: stand-ins for a test: fetch(), (ms) => a promise,
   *   () => the time in milliseconds, and (line) => {}.
   */
  constructor(places, parts = {}) {
    this.address = new ShopAddress(places);
    this.origin = new URL(places.desk).origin;
    this.fetch = parts.fetch || ((...args) => globalThis.fetch(...args));
    this.wait = parts.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = parts.now || (() => Date.now());
    this.say = parts.say || ((line) => console.log(line));
    this.failed = 0;
  }

  /**
   * Say one thing found.
   *
   * :param good: Whether it is as it must be.
   * :param line: What it is.
   * :return: good.
   */
  found(good, line) {
    this.failed += good ? 0 : 1;
    this.say(`${good ? "OK  " : "STOP"} ${line}`);
    return good;
  }

  /**
   * A test shop that nobody could take for a person's.
   *
   * :return: {name, token, data}.
   */
  static make() {
    const name = `trial${randomBytes(4).toString("hex")}`;
    return {
      name: name,
      token: randomBytes(32).toString("base64url"),
      data: ShopData.toData({
        name: "Test shop",
        headline: "A test of Guild Street's own, gone in a few minutes",
        works: [{kind: "design", small: "1", standard: "2", large: "3"}],
        rate: "1", weeklyHours: "1", rules: [], shown: [], availableFrom: "2027-01-04", workDays: ["Mon"], location: "Nowhere",
        timezone: "UTC", languages: "English", roles: "Test", skills: "Test", rush: false, rushPct: "", rushDays: "", minHours: "1",
      }, name),
    };
  }

  /**
   * Why a request failed.
   *
   * :param error: What fetch() threw.
   * :return: Such as "ENOTFOUND" or "ERR_TLS_CERT_ALTNAME_INVALID".
   */
  static why(error) {
    return String((error.cause && (error.cause.code || error.cause.message)) || error.message);
  }

  /**
   * The operator's command for a test shop nothing else can take down.
   *
   * :param shop: make()'s.
   * :return: The command.
   */
  orders(shop) {
    return `node services/shops/scripts/operator.mjs delete ${shop.name} --service ${this.address.service}`;
  }

  /**
   * Put a shop online, or take it offline.
   *
   * :param method: "PUT" or "DELETE".
   * :param shop: make()'s.
   * :param more: More headers.
   * :return: {status, code}: the code of a refusal, or "". Status 0 is no answer.
   */
  async send(method, shop, more = {}) {
    let response;
    try {
      response = await this.fetch(this.address.apiUrl(shop.name), {
        method: method,
        headers: {origin: this.origin, authorization: `Bearer ${shop.token}`, "content-type": "application/json", ...more},
        body: method === "PUT" ? JSON.stringify({data: shop.data}) : undefined,
      });
    } catch (error) {
      return {status: 0, code: Trial.why(error)};
    }
    const answer = await response.json().catch(() => ({}));
    return {status: response.status, code: answer.ok ? "" : (answer.error && answer.error.code) || "no answer of the service's"};
  }

  /**
   * Take a test shop offline, waiting while the service may not know it yet.
   *
   * :param shop: make()'s.
   * :return: True once it is off.
   */
  async remove(shop) {
    for (let tries = 0; tries < 15; tries += 1) {
      const answer = await this.send("DELETE", shop);
      if (answer.code === "") {
        return true;
      }
      await this.wait(10000);
    }
    this.found(false, `${shop.name} could not be taken offline. As its operator: ${this.orders(shop)}`);
    return false;
  }

  /**
   * "shop": one shop, from the press to the last copy of its page.
   *
   * :return: How many things were not as they must be.
   */
  async shop() {
    const shop = Trial.make();
    const url = this.address.url(shop.name);
    const put = await this.send("PUT", shop);
    if (!this.found(put.code === "", `the service puts a test shop online: ${put.status || "no answer"} ${put.code}`.trim())) {
      if (put.status === 0) {
        this.say(`     Should it be online after all: ${this.orders(shop)}`);
      }
      return this.failed;
    }
    let opened = false;
    try {
      // The store may give the list of shops from before for a minute; a certificate that is not
      // there yet, or an address DNS does not know, is said as it is.
      let page = null;
      let why = "";
      for (let tries = 0; tries < 10 && !page; tries += 1) {
        await this.wait(tries ? 10000 : 0);
        try {
          const response = await this.fetch(url);
          why = `${response.status}`;
          page = response.status === 200 ? {headers: response.headers, text: await response.text()} : null;
        } catch (error) {
          why = Trial.why(error);
        }
      }
      opened = this.found(page !== null, `its own address opens, ${url}: ${why}`);
      if (opened) {
        this.found(page.text.includes("A test of Guild Street&#39;s own") && page.text.includes("Guild Street has not checked who they are"), "it is that shop's page, with the line on who made it");
        this.found(page.headers.get("x-robots-tag") === "noindex, nofollow" && String(page.headers.get("content-security-policy")).includes("script-src 'self'"), "with the shops' own headers");
        // A HEAD that is kept must never be given for the GET after it.
        const file = `${url}member-data.js`;
        const head = await this.fetch(file, {method: "HEAD"});
        const got = await this.fetch(file);
        const length = (await got.text()).length;
        this.found(head.status === 200 && got.status === 200 && length > 100, `HEAD, then GET of the same file: ${head.status}, then ${got.status} with ${length} characters`);
        const runtime = await this.fetch(`${url}runtime/kernel.js`);
        this.found(runtime.status === 200 && (await runtime.text()).length > 1000, `the agent's code: ${runtime.status}`);
      }
    } finally {
      if (await this.remove(shop) && opened) {
        await this.gone(url);
      }
    }
    return this.failed;
  }

  /**
   * Measure how long the page still shows once the shop is offline.
   *
   * :param url: Its address.
   */
  async gone(url) {
    const since = this.now();
    const most = OFFLINE_MINUTES * 60;
    let status = 200;
    let seconds = 0;
    while (seconds <= most + 30) {
      const response = await this.fetch(url);
      await response.arrayBuffer();
      status = response.status;
      seconds = Math.round((this.now() - since) / 1000);
      if (status !== 200) {
        break;
      }
      await this.wait(5000);
    }
    this.found(status === 404 && seconds <= most, `taken offline, its page showed for ${seconds} seconds more, then ${status}; the page promises ${most} at most`);
  }

  /**
   * "networks": whether the limit for one network goes by the visitor's real address.
   *
   * :return: How many things were not as they must be.
   */
  async networks() {
    const online = [];
    let refused = "";
    while (!refused && online.length <= NEW_PER_NETWORK) {
      const shop = Trial.make();
      refused = (await this.send("PUT", shop)).code;
      if (!refused) {
        online.push(shop);
      }
    }
    this.found(refused === "network", `this network had its ${NEW_PER_NETWORK} new shops of today, ${online.length} of them now; the next: ${refused || "taken"}`);
    const claims = {"x-real-ip": "198.51.100.77", "x-forwarded-for": "198.51.100.77", "x-vercel-forwarded-for": "198.51.100.77"};
    const other = Trial.make();
    const claimed = (await this.send("PUT", other, claims)).code;
    if (!claimed) {
      online.push(other);
    }
    this.found(claimed === "network", `one more, claiming to come from another network: ${claimed || "taken"}`);
    for (const shop of online) {
      await this.remove(shop);
    }
    this.say("     Now, from another network (a phone without Wi-Fi), putting a shop online must still work: else everyone counts as one.");
    return this.failed;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rest = process.argv.slice(2);
  const at = rest.indexOf("--use");
  const use = at < 0 ? "production" : rest.splice(at, 2)[1];
  const [what, file, ...more] = rest;
  const table = JSON.parse(await readFile(ADDRESSES, "utf8"));
  if (!["hosts", "shop", "networks"].includes(what) || more.length || Boolean(file) !== (what === "hosts") || !["production", "local"].includes(use)) {
    console.error("Usage: check-live.mjs hosts <file> | shop | networks [--use local]");
    process.exitCode = 2;
  } else if (what === "hosts") {
    const now = Object.fromEntries(await Promise.all(hostsOf(table).map(async (url) => [url, await look(url)])));
    const before = await readFile(file, "utf8").catch(() => null);
    if (before === null) {
      const down = Object.values(now).filter((seen) => seen.status !== 200).length;
      if (!down) {
        await writeFile(file, `${JSON.stringify(now, null, 2)}\n`);
      }
      console.log([
        ...Object.entries(now).map(([url, seen]) => `${seen.status || seen.error} ${url} ${seen.certificate || ""}`.trim()),
        down ? `STOP: ${down} do not answer as they should, so nothing was written.` : `Written to ${file}.`,
      ].join("\n"));
      process.exitCode = down ? 1 : 0;
    } else {
      const lines = differences(JSON.parse(before), now);
      console.log(lines.length ? `STOP: ${lines.length} differ.\n${lines.join("\n")}` : `OK: ${Object.keys(now).length} addresses answer as before, with the same certificates.`);
      process.exitCode = lines.length ? 1 : 0;
    }
  } else {
    const trial = new Trial({desk: table.desk[use], service: table.shops.service[use], address: table.shops.address[use]});
    process.exitCode = (await trial[what]()) ? 1 : 0;
  }
}
