// Copy Guild Street's shared tables into each site as generated modules.
//
// Usage, from anywhere:
//   node tools/gen-shared.mjs [--check]
//
// shared/package-kinds.json is the only list of package kinds and sizes, with Guild
// Street's reference hours for each. A site cannot import from outside its own folder,
// so this script writes the same table as a JavaScript module into:
//   sites/desk/js/package-kinds.js       the desk
//   sites/desk/js/shop-kinds.js          the desk, from shared/shop-kinds.json: the kinds of work
//                                        only a visitor's shop may take
//   members/template/package-kinds.js    the member template; tools/gen-member.mjs copies it
//                                        unchanged into every member site
// So run it before tools/gen-member.mjs (npm run build does). Neither site keeps a list
// of its own.
//
// It also copies two of the arbiter's files into the desk, each with a generated header:
//   services/arbiter/src/schedule.js -> sites/desk/js/team-schedule.js
//       the shared scheduler, so the board and the arbiter date a team with the same code
//       (docs/08-member-reply-protocol.md, section 6);
//   services/arbiter/src/verify.js   -> sites/desk/js/verify-receipt.js
//       the receipt check, so the desk's settle step checks the arbiter's signature in the
//       visitor's browser with the same code as the arbiter's own tests.
// A page cannot import from outside its site, so each source must have no imports; the
// script refuses to copy one that has.
//
// And it writes the desk's arbiter settings:
//   shared/site-addresses.json ("use", "arbiter") + shared/arbiter-keys.json
//       -> sites/desk/js/arbiter-config.js
//   the arbiter's address for the chosen "use" (local or production), and its signing key,
//   pinned: the settle step checks a signed term sheet with this key, not with whatever
//   key the arbiter serves at the time. New keys (npm run keys:arbiter) or a new address
//   need npm run build, and npm run check fails until then.
//
// And where the shops visitors put online are:
//   shared/site-addresses.json ("use", "desk", "shops" and every site's address)
//       -> sites/desk/js/shops-config.js
//   the publishing service, the pattern of the shops' addresses, the desk that may save to it,
//   and the names Guild Street's own addresses use, which no shop may take. The desk and
//   services/shops/ read the same file, so they cannot disagree.
//
// And the model routers of the desk's manifest:
//   shared/site-addresses.json ("use", "arbiter") -> "llm_router" in sites/desk/agent-manifest.json
//   base_url is the arbiter's model relay, <arbiter>llm/v1 (services/arbiter/src/llm-relay.mjs),
//   which Guild Street pays for (publisher_funded: true); byok_router stays hosted Otari,
//   where a visitor's own key goes. The script replaces only "llm_router" and keeps every
//   other field as it is. tools/gen-directory.mjs writes "partner_sites" and
//   "allowed_peers" in the same way, and the rest is written by hand. tools/gen-member.mjs
//   gives each member's manifest the same router block (SharedTables.llmRouter).
//
// And the lettering, from shared/type/ (tools/type-face.mjs builds the fonts from their rows of
// squares and says which site gets what):
//   shared/type/pinboard-eleven.mjs, pinboard-seven.mjs -> sites/desk/fonts/, sites/arbiter/fonts/
//       and, each inside a style sheet, members/template/fonts/
//   shared/type/Jersey15-Regular.ttf, as it came -> sites/desk/fonts/
//   Each font's licence file goes next to every copy.
//
// Which addresses and keys: "use" in shared/site-addresses.json, "local" for this machine
// or "production". The environment variable GUILD_USE, when set, overrides it for this run
// (every generator reads it the same way, through SharedTables.withUse), so a production
// build needs no edit to a committed file: GUILD_USE=production npm run build. The keys
// follow: "local" takes the development keys at the top of shared/arbiter-keys.json,
// "production" the keys under its "production" (deploy/README.md says how to make them).
//
// With --check it writes nothing and exits with 1 when a copy is missing or out of date.
// It exits with 1 when the table is invalid, and with 2 on a bad command line.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ShopAddress } from "../sites/desk/js/shop-address.js";
import { GeneratedFiles } from "./generated-files.mjs";
import { TypeFace } from "./type-face.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Checks the shared package table and writes its copies.
 */
export class SharedTables {
  /**
   * The source table.
   */
  static SOURCE = path.join(ROOT, "shared/package-kinds.json");

  /**
   * Where the copies go.
   */
  static TARGETS = [
    path.join(ROOT, "sites/desk/js/package-kinds.js"),
    path.join(ROOT, "members/template/package-kinds.js"),
  ];

  /**
   * The kinds of work only a visitor's shop may take, and the desk's copy of them. Nothing else
   * has one: not the members' sites, not the arbiter.
   */
  static SHOP_KINDS_SOURCE = path.join(ROOT, "shared/shop-kinds.json");
  static SHOP_KINDS_TARGET = path.join(ROOT, "sites/desk/js/shop-kinds.js");

  /**
   * The arbiter's files the desk runs as copies, each with no imports: the source, the
   * copy, and one sentence on why the desk has it, for the copy's header.
   */
  static COPIES = [
    {
      source: path.join(ROOT, "services/arbiter/src/schedule.js"),
      target: path.join(ROOT, "sites/desk/js/team-schedule.js"),
      why: [
        "The arbiter dates its receipts with the same file, so the board's dates and the signed",
        "dates come from the same code.",
      ],
    },
    {
      source: path.join(ROOT, "services/arbiter/src/verify.js"),
      target: path.join(ROOT, "sites/desk/js/verify-receipt.js"),
      why: [
        "The arbiter's tests check its receipts with the same file, so the settle step checks",
        "a receipt's signature in the visitor's browser exactly as the arbiter's own check does.",
      ],
    },
  ];

  /**
   * The addresses table, which says where the arbiter is ("arbiter", picked by "use").
   */
  static ADDRESSES = path.join(ROOT, "shared/site-addresses.json");

  /**
   * The arbiter's public keys, written by npm run keys:arbiter.
   */
  static ARBITER_KEYS = path.join(ROOT, "shared/arbiter-keys.json");

  /**
   * The desk's generated arbiter settings.
   */
  static ARBITER_TARGET = path.join(ROOT, "sites/desk/js/arbiter-config.js");

  /**
   * Where the shops visitors put online are, for the desk and the service.
   */
  static SHOPS_TARGET = path.join(ROOT, "sites/desk/js/shops-config.js");

  /**
   * The desk's manifest. This script writes its "llm_router" only, and
   * tools/gen-directory.mjs its "partner_sites" and "allowed_peers".
   */
  static DESK_MANIFEST = path.join(ROOT, "sites/desk/agent-manifest.json");

  /**
   * Where a visitor's own key goes: hosted Otari, the router the runtime's Connect with
   * Otari and its Otari key preset use.
   */
  static BYOK_ROUTER = "https://api.otari.ai/api/v1";

  /**
   * The model relay's path on the arbiter's origin (services/arbiter/src/llm-relay.mjs,
   * RELAY_PATH), without the leading "/".
   */
  static RELAY_PATH = "llm/v1";

  /**
   * The most hours a reference range may reach.
   */
  static MAX_HOURS = 1000;

  /**
   * Run the script and print a summary.
   *
   * :param argv: The arguments after the script name.
   * :return: The process exit code.
   */
  static async main(argv) {
    const check = argv.includes("--check");
    for (const arg of argv) {
      if (arg !== "--check") {
        console.error(`Unknown argument ${arg}. Usage: node tools/gen-shared.mjs [--check]`);
        return 2;
      }
    }
    console.log(`== shared/package-kinds.json -> ${SharedTables.TARGETS.map((file) => path.relative(ROOT, file)).join(", ")}`);
    let table;
    try {
      table = JSON.parse(await readFile(SharedTables.SOURCE, "utf8"));
    } catch (error) {
      console.log(`ERROR: cannot read shared/package-kinds.json: ${error.message}`);
      return 1;
    }
    const errors = SharedTables.validate(table);
    if (errors.length) {
      for (const error of errors) {
        console.log(`ERROR: shared/package-kinds.json: ${error}`);
      }
      return 1;
    }
    const text = SharedTables.moduleText(table);
    const files = [];
    for (const file of SharedTables.TARGETS) {
      files.push({
        file: file,
        content: text,
      });
    }
    console.log(`== shared/shop-kinds.json -> ${path.relative(ROOT, SharedTables.SHOP_KINDS_TARGET)}`);
    let shopKinds;
    try {
      shopKinds = JSON.parse(await readFile(SharedTables.SHOP_KINDS_SOURCE, "utf8"));
    } catch (error) {
      console.log(`ERROR: cannot read shared/shop-kinds.json: ${error.message}`);
      return 1;
    }
    const shopErrors = SharedTables.validateShopKinds(shopKinds, table);
    if (shopErrors.length) {
      for (const error of shopErrors) {
        console.log(`ERROR: shared/shop-kinds.json: ${error}`);
      }
      return 1;
    }
    files.push({
      file: SharedTables.SHOP_KINDS_TARGET,
      content: SharedTables.shopKindsText(shopKinds),
    });
    for (const copy of SharedTables.COPIES) {
      const source = path.relative(ROOT, copy.source);
      console.log(`== ${source} -> ${path.relative(ROOT, copy.target)}`);
      let text;
      try {
        text = await readFile(copy.source, "utf8");
      } catch (error) {
        console.log(`ERROR: cannot read ${source}: ${error.message}`);
        return 1;
      }
      if (SharedTables.hasImports(text)) {
        console.log(`ERROR: ${source} must have no imports: the desk runs a copy of it, and a page cannot import from outside its site.`);
        return 1;
      }
      files.push({
        file: copy.target,
        content: SharedTables.copyText(source, copy.why, text),
      });
    }
    console.log(`== shared/site-addresses.json + shared/arbiter-keys.json -> ${path.relative(ROOT, SharedTables.ARBITER_TARGET)}`);
    const arbiter = await SharedTables.arbiterConfig();
    if (!arbiter.ok) {
      for (const error of arbiter.errors) {
        console.log(`ERROR: ${error}`);
      }
      return 1;
    }
    files.push({
      file: SharedTables.ARBITER_TARGET,
      content: SharedTables.arbiterText(arbiter.url, arbiter.keys),
    });
    console.log(`== shared/site-addresses.json -> ${path.relative(ROOT, SharedTables.SHOPS_TARGET)}`);
    files.push({
      file: SharedTables.SHOPS_TARGET,
      content: SharedTables.shopsText(arbiter.shops),
    });
    console.log(`== shared/site-addresses.json -> llm_router in ${path.relative(ROOT, SharedTables.DESK_MANIFEST)}`);
    let deskManifest;
    try {
      deskManifest = JSON.parse(await readFile(SharedTables.DESK_MANIFEST, "utf8"));
    } catch (error) {
      console.log(`ERROR: cannot read ${path.relative(ROOT, SharedTables.DESK_MANIFEST)}: ${error.message}`);
      return 1;
    }
    files.push({
      file: SharedTables.DESK_MANIFEST,
      content: SharedTables.manifestText(deskManifest, SharedTables.llmRouter(arbiter.url)),
    });
    console.log(`== shared/type/ -> the fonts folders of sites/desk, sites/arbiter and members/template`);
    try {
      files.push(...await TypeFace.files());
    } catch (error) {
      console.log(`ERROR: shared/type/: ${error.message}`);
      return 1;
    }
    const result = await GeneratedFiles.sync(ROOT, files, check);
    const ok = GeneratedFiles.report(result, check);
    if (ok) {
      console.log(`Arbiter: ${arbiter.url}, signing key ${arbiter.keys.map((key) => key.kid).join(", ")}`);
      console.log(`Model relay (publisher-funded): ${SharedTables.relayUrl(arbiter.url)}; visitors' own keys: ${SharedTables.BYOK_ROUTER}`);
    }
    return ok ? 0 : 1;
  }

  /**
   * Read the arbiter's address and signing keys, and where the shops are, from the shared
   * tables.
   *
   * :return: {ok: true, url, keys, shops} or {ok: false, errors}.
   */
  static async arbiterConfig() {
    const errors = [];
    let addresses = null;
    let keySet = null;
    try {
      addresses = JSON.parse(await readFile(SharedTables.ADDRESSES, "utf8"));
    } catch (error) {
      errors.push(`cannot read shared/site-addresses.json: ${error.message}`);
    }
    try {
      keySet = JSON.parse(await readFile(SharedTables.ARBITER_KEYS, "utf8"));
    } catch (error) {
      errors.push(`cannot read shared/arbiter-keys.json (${error.code === "ENOENT" ? "it does not exist" : error.message}). Run npm run keys:arbiter.`);
    }
    let url = null;
    let shops = null;
    if (addresses !== null) {
      addresses = SharedTables.withUse(addresses);
      const found = SharedTables.arbiterUrl(addresses);
      if (found.error) {
        errors.push(`shared/site-addresses.json: ${found.error}`);
      }
      url = found.url;
      const desk = SharedTables.deskUrl(addresses);
      if (desk.error) {
        errors.push(`shared/site-addresses.json: ${desk.error}`);
      }
      if (!found.error && !desk.error) {
        const places = SharedTables.shopPlaces(addresses);
        if (places.error) {
          errors.push(`shared/site-addresses.json: ${places.error}`);
        }
        shops = places.shops;
      }
    }
    let keys = [];
    if (keySet !== null && addresses !== null) {
      const chosen = SharedTables.keySetFor(keySet, addresses.use);
      const found = chosen.error ? {keys: [], errors: [chosen.error]} : SharedTables.signingKeys(chosen.keySet);
      for (const error of found.errors) {
        errors.push(`shared/arbiter-keys.json: ${error}`);
      }
      keys = found.keys;
    }
    if (errors.length) {
      return {ok: false, errors: errors};
    }
    return {ok: true, url: url, keys: keys, shops: shops};
  }

  /**
   * The environment variable that overrides "use" for one run.
   */
  static USE_VARIABLE = "GUILD_USE";

  /**
   * Apply GUILD_USE, when set, to the addresses table.
   *
   * :param addresses: The parsed shared/site-addresses.json.
   * :param env: The environment, process.env by default.
   * :return: The table, or a copy with "use" replaced. An invalid GUILD_USE is passed on,
   *   so the usual check of "use" reports it.
   */
  static withUse(addresses, env = process.env) {
    const value = env[SharedTables.USE_VARIABLE];
    if (!value || addresses === null || typeof addresses !== "object" || Array.isArray(addresses)) {
      return addresses;
    }
    return Object.assign({}, addresses, {use: value});
  }

  /**
   * Pick the arbiter's public key set for a use: the development keys at the top of
   * shared/arbiter-keys.json for "local", the set under "production" for "production".
   *
   * :param keySet: The parsed shared/arbiter-keys.json.
   * :param use: "local" or "production".
   * :return: {keySet, error}: the chosen set, or null and the problem.
   */
  static keySetFor(keySet, use) {
    if (keySet === null || typeof keySet !== "object" || Array.isArray(keySet)) {
      return {keySet: null, error: "the file must hold one JSON object. Run npm run keys:arbiter."};
    }
    if (use !== "production") {
      return {keySet: keySet, error: ""};
    }
    const production = keySet.production;
    if (production === null || typeof production !== "object" || !Array.isArray(production.keys) || !production.keys.length) {
      return {keySet: null, error: "\"production.keys\" is empty: there are no production keys yet. Make them with services/arbiter/scripts/production-keys.mjs (deploy/README.md, \"Production keys\"), then build again."};
    }
    return {keySet: production, error: ""};
  }

  /**
   * Check the desk's own addresses, "desk": {local, production}. Nothing is generated
   * from them; deploy/ and the arbiter's registered origins use them.
   *
   * :param addresses: The parsed shared/site-addresses.json.
   * :return: {url, error}: the desk's base URL for "use", or null and the problem.
   */
  static deskUrl(addresses) {
    const desk = addresses.desk;
    const problems = [];
    if (!SharedTables.checkKeys("desk", desk, ["local", "production"], problems)) {
      return {url: null, error: `${problems[0]} Each is the desk's base URL, such as "http://127.0.0.1:8080/".`};
    }
    if (!SharedTables.isBaseUrl(desk.local)) {
      return {url: null, error: "\"desk.local\" must be an http or https base URL ending in \"/\"."};
    }
    if (!SharedTables.isBaseUrl(desk.production) || !desk.production.startsWith("https://")) {
      return {url: null, error: "\"desk.production\" must be an https base URL ending in \"/\"."};
    }
    return {url: desk[addresses.use], error: ""};
  }

  /**
   * Pick the arbiter's address from the addresses table.
   *
   * :param addresses: The parsed shared/site-addresses.json.
   * :return: {url, error}: the base URL, or null and the problem.
   */
  static arbiterUrl(addresses) {
    if (addresses === null || typeof addresses !== "object" || Array.isArray(addresses)) {
      return {url: null, error: "the file must hold one JSON object."};
    }
    if (!["local", "production"].includes(addresses.use)) {
      return {url: null, error: `"use" must be "local" or "production"${process.env[SharedTables.USE_VARIABLE] ? `, and so must ${SharedTables.USE_VARIABLE}` : ""}.`};
    }
    const arbiter = addresses.arbiter;
    const problems = [];
    if (!SharedTables.checkKeys("arbiter", arbiter, ["local", "production"], problems)) {
      return {url: null, error: `${problems[0]} Each is the arbiter's base URL, such as "http://127.0.0.1:8090/".`};
    }
    if (!SharedTables.isBaseUrl(arbiter.local)) {
      return {url: null, error: "\"arbiter.local\" must be an http or https base URL ending in \"/\", such as \"http://127.0.0.1:8090/\"."};
    }
    if (!SharedTables.isBaseUrl(arbiter.production) || !arbiter.production.startsWith("https://")) {
      return {url: null, error: "\"arbiter.production\" must be an https base URL ending in \"/\"."};
    }
    return {url: arbiter[addresses.use], error: ""};
  }

  /**
   * Pick where the shops visitors put online are, and work out the names no shop may take
   * because an address of Guild Street's own has them.
   *
   * :param addresses: The parsed shared/site-addresses.json, with "use" and "desk" checked.
   * :return: {shops, error}: shops is {desk, service, address, kept}, or null and the problem.
   */
  static shopPlaces(addresses) {
    const problems = [];
    if (!SharedTables.checkKeys("shops", addresses.shops, ["about", "service", "address"], problems)) {
      return {shops: null, error: problems[0]};
    }
    const {service, address} = addresses.shops;
    for (const [name, block] of [["shops.service", service], ["shops.address", address]]) {
      if (!SharedTables.checkKeys(name, block, ["local", "production"], problems)) {
        return {shops: null, error: problems[0]};
      }
    }
    for (const use of ["local", "production"]) {
      if (!SharedTables.isBaseUrl(service[use]) || (use === "production" && !service[use].startsWith("https://"))) {
        return {shops: null, error: `"shops.service.${use}" must be an ${use === "production" ? "https" : "http or https"} base URL ending in "/".`};
      }
      try {
        const shop = new ShopAddress({service: service[use], address: address[use]});
        if (!SharedTables.isBaseUrl(shop.url("shop")) || (use === "production" && !address[use].startsWith("https://"))) {
          throw new Error("The shops' address must be a base URL, and https in production.");
        }
      } catch (error) {
        return {shops: null, error: `"shops.address.${use}": ${error.message}`};
      }
    }
    return {
      shops: {
        desk: addresses.desk[addresses.use],
        service: service[addresses.use],
        address: address[addresses.use],
        kept: SharedTables.keptNames(addresses),
      },
      error: "",
    };
  }

  /**
   * The names Guild Street's own addresses use: every member's handle, and the first label of
   * every production host in the table, with and without its hyphens. Read from the table, so
   * a new site's name is kept from the day it has an address.
   *
   * :param addresses: The parsed shared/site-addresses.json.
   * :return: The names, sorted.
   */
  static keptNames(addresses) {
    const names = new Set(Object.keys(addresses.local || {}));
    const walk = (node) => {
      if (typeof node === "string" && /^https:\/\/[a-z0-9.-]+\/$/.test(node)) {
        const label = new URL(node).hostname.split(".")[0];
        names.add(label);
        names.add(label.replaceAll("-", ""));
      } else if (node !== null && typeof node === "object") {
        Object.values(node).forEach(walk);
      }
    };
    walk(addresses);
    return [...names].filter((name) => ShopAddress.isName(name)).sort();
  }

  /**
   * Write where the shops are, for the desk and the publishing service.
   *
   * :param shops: {desk, service, address, kept} from shopPlaces().
   * :return: The module's text.
   */
  static shopsText(shops) {
    return `// Generated by tools/gen-shared.mjs from shared/site-addresses.json. Do not edit: change that
// file and run "npm run build" from the repository root.
//
// Where the shops visitors put online are: "service" saves them and takes them offline, for
// pages of "desk" only; "address" is the pattern of their addresses (js/shop-address.js); "kept"
// are the names Guild Street's own addresses use, which no shop may take. services/shops/ reads
// this same file; js/kept-names.js has every other name that is kept.
export const SHOPS = ${JSON.stringify(shops, null, 2)};
`;
  }

  /**
   * Say whether a text is a base URL: http or https, written as the URL parser writes it,
   * ending in "/", with no query or fragment.
   *
   * :param value: The text.
   * :return: True when it is one.
   */
  static isBaseUrl(value) {
    if (typeof value !== "string") {
      return false;
    }
    let url;
    try {
      url = new URL(value);
    } catch (error) {
      return false;
    }
    return ["http:", "https:"].includes(url.protocol) && url.href === value && value.endsWith("/")
      && !url.search && !url.hash && !url.username && !url.password;
  }

  /**
   * Pick the arbiter's signing keys (use "sig") from its public key set, with only the
   * public fields a check needs.
   *
   * :param keySet: The parsed shared/arbiter-keys.json.
   * :return: {keys, errors}.
   */
  static signingKeys(keySet) {
    const errors = [];
    const keys = [];
    if (keySet === null || typeof keySet !== "object" || !Array.isArray(keySet.keys)) {
      return {keys: keys, errors: ["\"keys\" must list the arbiter's public keys. Run npm run keys:arbiter."]};
    }
    const text = /^[A-Za-z0-9_-]{16,128}$/;
    keySet.keys.forEach((key, index) => {
      if (!key || key.use !== "sig") {
        return;
      }
      if (key.kty !== "EC" || key.crv !== "P-256" || key.alg !== "ES256"
        || ![key.kid, key.x, key.y].every((value) => typeof value === "string" && text.test(value))) {
        errors.push(`keys[${index}] must be a public ES256 key: kty "EC", crv "P-256", alg "ES256", and base64url kid, x and y.`);
        return;
      }
      if ("d" in key) {
        errors.push(`keys[${index}] holds a private part ("d"). Only public keys belong in this file.`);
        return;
      }
      keys.push({kty: key.kty, crv: key.crv, x: key.x, y: key.y, kid: key.kid, use: key.use, alg: key.alg});
    });
    if (!keys.length && !errors.length) {
      errors.push("there is no signing key (use \"sig\"). Run npm run keys:arbiter.");
    }
    return {keys: keys, errors: errors};
  }

  /**
   * Write the desk's arbiter settings module.
   *
   * :param url: The arbiter's base URL.
   * :param keys: Its public signing keys.
   * :return: The module's text.
   */
  static arbiterText(url, keys) {
    return `// Generated by tools/gen-shared.mjs from shared/site-addresses.json ("arbiter") and
// shared/arbiter-keys.json. Do not edit: change those files and run "npm run build" from
// the repository root.
//
// Where the desk's arbiter is, and its signing key as it was when this site was built. The
// settle step sends only to this address and checks a signed term sheet with this key,
// never with a key read from the arbiter at the time: an arbiter that changed its key, or
// one that is not Guild Street's, cannot make a sheet check here.
export const ARBITER_URL = ${JSON.stringify(url)};

export const ARBITER_SIGNING_KEYS = ${JSON.stringify({keys: keys}, null, 2)};
`;
  }

  /**
   * The model relay's address: the arbiter's address followed by "llm/v1".
   *
   * :param arbiterUrl: The arbiter's base URL, ending in "/".
   * :return: The relay's base URL, with no trailing "/", as llm_router.base_url is written.
   */
  static relayUrl(arbiterUrl) {
    return new URL(SharedTables.RELAY_PATH, arbiterUrl).href;
  }

  /**
   * The "llm_router" block of a Guild Street manifest: the relay Guild Street pays for as
   * the default router, and hosted Otari for a visitor's own key. The two differ, as the
   * agentify build requires: the runtime sends a visitor's key to byok_router only.
   *
   * :param arbiterUrl: The arbiter's base URL.
   * :return: The block.
   */
  static llmRouter(arbiterUrl) {
    return {
      base_url: SharedTables.relayUrl(arbiterUrl),
      publisher_funded: true,
      mock: false,
      byok_router: SharedTables.BYOK_ROUTER,
    };
  }

  /**
   * Write a manifest with one generated field replaced and every other field kept, in place.
   *
   * :param manifest: The parsed manifest.
   * :param block: The field's value.
   * :param field: The field, "llm_router" by default.
   * :return: The file's text.
   */
  static manifestText(manifest, block, field = "llm_router") {
    const copy = {};
    for (const [key, value] of Object.entries(manifest)) {
      copy[key] = key === field ? block : value;
    }
    if (!Object.hasOwn(copy, field)) {
      copy[field] = block;
    }
    return `${JSON.stringify(copy, null, 2)}\n`;
  }

  /**
   * Write the module every site imports.
   *
   * :param table: The validated table.
   * :return: The module's text.
   */
  static moduleText(table) {
    return `// Generated by tools/gen-shared.mjs from shared/package-kinds.json. Do not edit: change
// that file and run "npm run build" from the repository root.
//
// Guild Street's package kinds and sizes, with its own reference hours for each kind at
// each size. The reference hours are an editorial table, shown as a typical range and
// never as a quote: each member quotes from their own hours.
export const PACKAGE_KINDS = ${JSON.stringify(table, null, 2)};
`;
  }

  /**
   * Write the desk's module of the kinds only a shop may take.
   *
   * :param table: The validated table.
   * :return: The module's text.
   */
  static shopKindsText(table) {
    return `// Generated by tools/gen-shared.mjs from shared/shop-kinds.json. Do not edit: change that
// file and run "npm run build" from the repository root.
//
// The kinds of work only a visitor's shop may take, with Guild Street's own editorial hours.
// js/shop-data.js offers them in the form. The board never reads this file: it has no such work.
export const SHOP_KINDS = ${JSON.stringify(table.kinds, null, 2)};
`;
  }

  /**
   * Check the table of kinds only a shop may take: as shared/package-kinds.json's kinds, with
   * its sizes, and none that is there already.
   *
   * :param table: The parsed shared/shop-kinds.json.
   * :param shared: The validated shared/package-kinds.json.
   * :return: The problems, empty when it is valid.
   */
  static validateShopKinds(table, shared) {
    const errors = [];
    if (!SharedTables.checkKeys("the file", table, ["about", "kinds"], errors)) {
      return errors;
    }
    errors.push(...SharedTables.validate({about: table.about, sizes: shared.sizes, kinds: table.kinds}));
    for (const kind of Array.isArray(table.kinds) ? table.kinds : []) {
      if (kind && shared.kinds.some((own) => own.id === kind.id || own.label === kind.label)) {
        errors.push(`"${kind.id}" is a kind of shared/package-kinds.json already.`);
      }
    }
    return errors;
  }

  /**
   * Say whether a script imports anything: a static import, an export from another
   * module, a dynamic import() or a require(). Comments are left out first, so a comment
   * that mentions importing does not count.
   *
   * :param text: The script's text.
   * :return: True when it imports.
   */
  static hasImports(text) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    return /^\s*import\b/m.test(code)
      || /^\s*export\b[^;]*?\bfrom\s*["']/m.test(code)
      || /\bimport\s*\(/.test(code)
      || /\brequire\s*\(/.test(code);
  }

  /**
   * Write the desk's copy of one of the arbiter's files.
   *
   * :param source: The source's path from the repository root.
   * :param why: The lines that say why the desk has the copy.
   * :param text: The source's text.
   * :return: The copy's text: a generated header, then the source unchanged.
   */
  static copyText(source, why, text) {
    return `// Generated by tools/gen-shared.mjs from ${source}. Do not edit:
// change that file and run "npm run build" from the repository root.
//
${why.map((line) => `// ${line}`).join("\n")}

${text}`;
  }

  /**
   * Check a text field.
   *
   * :param where: The field's path, for the message.
   * :param value: The value.
   * :param max: The longest text allowed.
   * :param errors: The list of problems to add to.
   */
  static checkText(where, value, max, errors) {
    if (typeof value !== "string" || !value.trim() || value.length > max) {
      errors.push(`"${where}" must be text of 1 to ${max} characters.`);
      return;
    }
    const problem = GeneratedFiles.unsafeText(value);
    if (problem) {
      errors.push(`"${where}" ${problem}`);
    }
  }

  /**
   * Check that an object has only the keys given.
   *
   * :param where: The object's path, for the message.
   * :param value: The object.
   * :param keys: The keys it must have, in any order.
   * :param errors: The list of problems to add to.
   * :return: True when it is an object with exactly those keys.
   */
  static checkKeys(where, value, keys, errors) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      errors.push(`"${where}" must be an object with ${keys.join(", ")}.`);
      return false;
    }
    const have = Object.keys(value).sort();
    const want = [...keys].sort();
    if (JSON.stringify(have) !== JSON.stringify(want)) {
      errors.push(`"${where}" must have exactly these fields: ${keys.join(", ")}.`);
      return false;
    }
    return true;
  }

  /**
   * Check the whole table.
   *
   * :param table: The parsed JSON.
   * :return: The problems, empty when the table is valid.
   */
  static validate(table) {
    const errors = [];
    if (!SharedTables.checkKeys("(top level)", table, ["about", "sizes", "kinds"], errors)) {
      return errors;
    }
    SharedTables.checkText("about", table.about, 600, errors);
    const sizes = [];
    if (!Array.isArray(table.sizes) || table.sizes.length < 1) {
      errors.push("\"sizes\" must list at least one size.");
    } else {
      table.sizes.forEach((size, index) => {
        const where = `sizes[${index}]`;
        if (!SharedTables.checkKeys(where, size, ["id", "label", "hint"], errors)) {
          return;
        }
        if (typeof size.id !== "string" || !/^[a-z]{2,20}$/.test(size.id) || sizes.includes(size.id)) {
          errors.push(`"${where}.id" must be 2 to 20 lowercase letters, used once.`);
        }
        sizes.push(size.id);
        SharedTables.checkText(`${where}.label`, size.label, 20, errors);
        SharedTables.checkText(`${where}.hint`, size.hint, 100, errors);
      });
    }
    if (!Array.isArray(table.kinds) || table.kinds.length < 1) {
      errors.push("\"kinds\" must list at least one kind.");
      return errors;
    }
    const ids = [];
    table.kinds.forEach((kind, index) => {
      const where = `kinds[${index}]`;
      if (!SharedTables.checkKeys(where, kind, ["id", "label", "hint", "referenceHours"], errors)) {
        return;
      }
      if (typeof kind.id !== "string" || !/^[a-z]{2,20}$/.test(kind.id) || ids.includes(kind.id)) {
        errors.push(`"${where}.id" must be 2 to 20 lowercase letters, used once.`);
      }
      ids.push(kind.id);
      SharedTables.checkText(`${where}.label`, kind.label, 40, errors);
      SharedTables.checkText(`${where}.hint`, kind.hint, 60, errors);
      if (!SharedTables.checkKeys(`${where}.referenceHours`, kind.referenceHours, sizes, errors)) {
        return;
      }
      let previous = null;
      for (const size of sizes) {
        const range = kind.referenceHours[size];
        const at = `${where}.referenceHours.${size}`;
        if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isInteger)
          || range[0] < 1 || range[0] > range[1] || range[1] > SharedTables.MAX_HOURS) {
          errors.push(`"${at}" must be [min, max], whole hours with 1 <= min <= max <= ${SharedTables.MAX_HOURS}.`);
          previous = null;
          continue;
        }
        if (previous !== null && (range[0] < previous[0] || range[1] < previous[1])) {
          errors.push(`"${at}" must not be smaller than the size before it.`);
        }
        previous = range;
      }
    });
    return errors;
  }
}

// Run only as a script, so tests and other tools can import the class.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await SharedTables.main(process.argv.slice(2));
}
