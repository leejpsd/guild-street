// What the publishing service's tests share: a shop as the form makes it, a service in a folder of
// its own, a clock the test moves, and requests sent the way a browser sends them, with the Host of
// the address asked for.
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { ShopData } from "../../../sites/desk/js/shop-data.js";
import { createServer } from "../server.mjs";

/**
 * Where the shops are in production, whatever the last build was for: a host for each, and the
 * fallback, a folder for each.
 */
export const HOSTS = {
  desk: "https://guildstreet.site/",
  service: "https://shops.guildstreet.site/",
  address: "https://{name}.guildstreet.site/",
  kept: ["aiko", "arbiter", "guildstreet", "harborinn", "jp", "lanternwalks", "mina", "shops", "tomas"],
};
export const FOLDERS = {...HOSTS, address: "https://shops.guildstreet.site/{name}/"};

/**
 * Tokens as a browser makes them, and the operator's and the daily call's secrets.
 */
export const TOKEN = "Aa1_-".repeat(8) + "xyz";
export const OTHER_TOKEN = "Bb2_-".repeat(8) + "xyz";
export const SECRETS = {SHOPS_OPERATOR_TOKEN: "operator-secret-of-the-tests", CRON_SECRET: "cron-secret-of-the-tests"};

/**
 * A shop's member data, made by the form's own code.
 *
 * :param name: The shop's name.
 * :param more: Fields of the form to change.
 * :return: The data.
 */
export function shop(name = "noor", more = {}) {
  return ShopData.toData({
    name: "Noor Haddad",
    headline: "Websites for small shops and cafes",
    works: [{kind: "design", small: "8", standard: "18", large: "40"}],
    rate: "55",
    weeklyHours: "25",
    rules: ["I need a written brief before I start."],
    shown: [{title: "A cafe's site", url: "https://example.com/cafe"}],
    availableFrom: "2027-01-04",
    workDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    location: "Lisbon",
    timezone: "Europe/Lisbon",
    languages: "English, Portuguese",
    roles: "Designer",
    skills: "Design",
    rush: false,
    rushPct: "",
    rushDays: "",
    minHours: "1",
    ...more,
  }, name);
}

/**
 * A clock that stands still until it is moved.
 */
export class Clock {
  constructor(text = "2026-12-30T09:00:00Z") {
    this.time = Date.parse(text);
  }

  /**
   * :param days: How many days to move on.
   */
  pass(days) {
    this.time += days * 24 * 60 * 60 * 1000;
  }
}

/**
 * Start a service in a folder of its own, and stop it and remove the folder when the test ends.
 *
 * :param t: The test context.
 * :param places: HOSTS or FOLDERS.
 * :param more: More of createServer()'s parts.
 * :return: {ask, save, remove, page, order, clock, folder, lines, server}.
 */
export async function service(t, places = HOSTS, more = {}) {
  const folder = await mkdtemp(path.join(tmpdir(), "guild-shops-"));
  const clock = new Clock();
  const lines = [];
  const server = createServer({
    folder: folder, places: places, env: SECRETS, now: () => clock.time, memoSeconds: 0, log: (line) => lines.push(line), ...more,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(folder, {recursive: true, force: true});
  });
  const {port} = server.address();
  const ask = (method, url, headers = {}, body = null) => new Promise((resolve, reject) => {
    const {host, pathname, search} = new URL(url);
    const request = http.request({host: "127.0.0.1", port: port, method: method, path: `${pathname}${search}`, headers: {host: host, ...headers}}, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({status: response.statusCode, headers: response.headers, text: text, json: () => JSON.parse(text)});
      });
    });
    request.on("error", reject);
    request.end(body === null ? undefined : body);
  });
  const desk = new URL(places.desk).origin;
  const api = (name) => `${places.service}v1/shops/${name}`;
  const headers = (token, over = {}) => ({origin: desk, authorization: `Bearer ${token}`, "content-type": "application/json", ...over});
  return {
    ask: ask,
    api: api,
    headers: headers,
    save: (name, data = shop(name), token = TOKEN, over = {}) => ask("PUT", api(name), headers(token, over), JSON.stringify({data: data})),
    remove: (name, token = TOKEN) => ask("DELETE", api(name), headers(token)),
    page: (name, file = "") => ask("GET", `${places.address.replace("{name}", name)}${file}`),
    order: (order, token = SECRETS.SHOPS_OPERATOR_TOKEN) => ask("POST", `${places.service}v1/operator`, {authorization: `Bearer ${token}`, "content-type": "application/json"}, JSON.stringify(order)),
    clock: clock,
    folder: folder,
    lines: lines,
    server: server,
  };
}
