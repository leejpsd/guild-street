// Generate the generated parts of the arbiter's site and of its two sample sellers.
//
// Usage, from anywhere:
//   node tools/gen-arbiter-site.mjs [--check]
//
// The arbiter as a public service (planning/arbiter-service-design.md, sections 4 and 5)
// has its own agentic site, sites/arbiter/, and its worked example has two sample sellers,
// each a static folder of its own under sites/arbiter-sellers/. Most of the arbiter's site
// is written by hand; this script writes the rest:
//
//   services/arbiter/src/{verify,keys,sealed-terms,offer-data,private-terms,terms}.js
//       -> sites/arbiter/js/<same name>   copies with a generated header, so the pages run
//          the server's own checks and sealing. Each source may import only the others.
//   sites/desk/js/letters.js, sites/desk/assets/qb/{deal/coil,field-private}.png
//       -> sites/arbiter/js/letters.js, sites/arbiter/art/{coil,field-private}.png   the
//          street's own drawing of a settlement's two letters and its twine, and its frame
//          round a private field (STREET_CODE, STREET_ART)
//   services/arbiter/src/verify.js -> sites/arbiter/examples/verify.js   the same copy,
//          next to the page-code buyer, as a buyer copies it next to their own page
//   shared/site-addresses.json ("use", "arbiter", "arbiterService") + shared/arbiter-keys.json
//          + the sellers' offer.json files
//       -> sites/arbiter/js/arbiter-config.js   the API's address, this site's address, the
//          arbiter's public keys pinned, the SHA-256 of verify.js, the sample sellers and
//          the worked example's request, and the arbiter's public step and limits
//          (services/arbiter/src/policy.js), so the pages state the numbers the code uses
//       -> sites/arbiter/examples/buyer.html    the page-code buyer (design 5.4), with the
//          same address and key inline, so it can be copied as it is
//   sites/arbiter-sellers/<id>/offer.json + tools/sample-sellers/<id>.private.json
//       -> sites/arbiter-sellers/<id>/sealed-terms.json   sealed to the arbiter's key,
//          repeatably (tools/seal-offer-terms.mjs); the plaintext never reaches a page
//       -> sites/arbiter-sellers/<id>/index.html          the seller's one-screen page,
//          its prices from offer.json
//       -> sites/arbiter-sellers/<id>/vercel.json         the static host's headers
//          (deploy/vercel.md): CORS and JSON on the two public files, no caching surprises
//   tools/agentify/runtime/** + shared/runtime-fixes/ -> sites/arbiter/runtime/**   the
//          vendored runtime with Guild Street's runtime fixes laid on
//          (tools/runtime-fixes.mjs); files the runtime does not have are deleted
//   tools/agentify/templates/tests/<helpers> -> sites/arbiter/tests/   unchanged copies
//
// Then it runs the agentify skill's build on the site's network, as tools/gen-member.mjs
// does for a member:
//   tools/agentify/scripts/build_network.mjs sites/arbiter/guild_arbiter.hocon --manifest sites/arbiter/agent-manifest.json
//
// Run it after tools/gen-shared.mjs, whose package table the member rules read (npm run
// build does). New keys (npm run keys:arbiter) or new addresses need a new run, and --check
// fails until then. With --check it writes nothing: it reports each generated file that is
// missing, out of date or left over, and passes --check to the build. It exits with 1 when
// a source is invalid or a file is out of date, and with 2 on a bad command line.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sealingKeyOf } from "../services/arbiter/src/keys.js";
import { checkOffer } from "../services/arbiter/src/offer-data.js";
import { SELLER_POLICY } from "../services/arbiter/src/page-policy.mjs";
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_HOURS,
  CALLER_LIMIT,
  DISCOUNT_STEP_BP,
  GLOBAL_LIMIT,
  HOST_FETCH_LIMIT,
  LOOKUP_LIMIT,
  MAX_SELLERS,
  REFUSED_LIMIT,
  SELLER_LIMIT,
  SELLER_WINDOW_HOURS,
} from "../services/arbiter/src/policy.js";
import { TERMS } from "../services/arbiter/src/terms.js";
import { GeneratedFiles } from "./generated-files.mjs";
import { SharedTables } from "./gen-shared.mjs";
import { OfferSealer } from "./seal-offer-terms.mjs";
import { RuntimeFixes } from "./runtime-fixes.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The member rules module, for the money and date formats the arbiter's receipts use.
 */
const { MemberRules } = await import(pathToFileURL(path.join(ROOT, "members/template/member-rules.js")).href);

/**
 * Writes, or checks, the generated files of the arbiter's site and its sample sellers.
 */
export class ArbiterSiteGenerator {
  /**
   * The arbiter's site.
   */
  static SITE_DIR = path.join(ROOT, "sites/arbiter");

  /**
   * The sample sellers' folders.
   */
  static SELLERS_DIR = path.join(ROOT, "sites/arbiter-sellers");

  /**
   * The sample sellers' private terms, <id>.private.json, kept outside sites/ so that no
   * deploy of a site folder can publish them.
   */
  static PRIVATE_DIR = path.join(ROOT, "tools/sample-sellers");

  /**
   * The arbiter's own source files the pages run as copies, in sites/arbiter/js/ under the
   * same names, and why the site has each.
   */
  static COPIES = [
    {name: "verify.js", why: "The arbiter checks its receipts with the same file. Copy it next to your own page and import verifyReceipt: it has no imports. Its SHA-256 is on the arbiter's page."},
    {name: "keys.js", why: "The arbiter's key helpers, which sealed-terms.js needs to seal in the browser."},
    {name: "sealed-terms.js", why: "The arbiter opens sealed terms with the same file, so the seal tool seals in the seller's browser exactly as the arbiter expects."},
    {name: "offer-data.js", why: "The arbiter checks offer.json and the private terms with the same file, so the seal tool refuses what the arbiter would refuse, before anything is sealed."},
    {name: "private-terms.js", why: "The arbiter checks a member's private terms with the same file, so the seal tool refuses what the arbiter would refuse for a member's or a moved shop's member.json."},
    {name: "terms.js", why: "The arbiter's public terms and their steps, so the pages offer the same steps the arbiter applies."},
  ];

  /**
   * What Tally House shares with the street's own picture of a settlement (sites/desk/): the two
   * letters and the string between them are drawn by the same code, and the coil of twine is the
   * same picture, so neither site can redraw them its own way. "changes" are the lines that name
   * the desk's page, each in the source exactly once, and what they read here.
   */
  static STREET_CODE = [
    {
      from: "sites/desk/js/letters.js",
      to: "js/letters.js",
      why: "Guild Street draws a settlement's two letters, the string between them and the price's slip with the same file, so the picture is one on both sites.",
      changes: [
        ["import { App } from \"./board.js\";", "import { Dom as App } from \"./dom.js\";"],
        ["scene.closest(\"#desk\")", "document.documentElement"],
      ],
    },
  ];
  static STREET_ART = [
    {from: "sites/desk/assets/qb/deal/coil.png", to: "art/coil.png"},
    {from: "sites/desk/assets/qb/field-private.png", to: "art/field-private.png"},
  ];

  /**
   * The agentify skill's test helpers, copied unchanged into the site's tests/.
   */
  static TEST_HELPERS = [
    "scripted_model.mjs",
    "stub_dialog.mjs",
    "stub_document.mjs",
    "stub_element.mjs",
    "stub_option.mjs",
  ];

  /**
   * The network's name: the .hocon file's name.
   */
  static NETWORK = "guild_arbiter";

  /**
   * The worked example (design 2.8): what the buyer asks of each sample seller. The
   * budget and what the buyer could give are typed by the visitor; PRESET only fills the
   * landing page's form and the buyer example with the example's own inputs.
   */
  static EXAMPLE = [
    {seller: "harbor-inn", items: [{id: "room-night", quantity: 2}, {id: "breakfast", quantity: 4}]},
    {seller: "lantern-walks", items: [{id: "harbor-walk", quantity: 2}]},
  ];

  /**
   * The worked example's inputs, as the visitor would type them: EUR 305, and up to 100%
   * paid upfront.
   */
  static PRESET = {budget: "305", upfrontUpToPct: 100};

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
        console.error(`Unknown argument ${arg}. Usage: node tools/gen-arbiter-site.mjs [--check]`);
        return 2;
      }
    }
    console.log("== services/arbiter/src + shared/ + sites/arbiter-sellers/ -> sites/arbiter/ and sites/arbiter-sellers/");
    let built;
    try {
      built = await ArbiterSiteGenerator.files();
    } catch (error) {
      console.log(`ERROR: ${error.message}`);
      return 1;
    }
    const result = await GeneratedFiles.sync(ROOT, built.files, check);
    const leftovers = await ArbiterSiteGenerator.leftovers(built.files);
    for (const file of leftovers) {
      const relative = path.relative(ROOT, file).split(path.sep).join("/");
      if (check) {
        result.problems.push(`${relative} is not in tools/agentify/runtime. Run npm run build.`);
      } else {
        await rm(file);
        console.log(`deleted ${relative}`);
      }
    }
    if (!GeneratedFiles.report(result, check)) {
      return 1;
    }
    console.log(`Arbiter API: ${built.config.arbiterUrl}; site: ${built.config.siteUrl}; sellers: ${built.config.sellers.map((seller) => `${seller.id} at ${seller.site}`).join(", ")}`);
    return ArbiterSiteGenerator.build(check) ? 0 : 1;
  }

  /**
   * Work out every generated file.
   *
   * :return: {files: [{file, content}], config}.
   * :raises Error: When a source is missing or invalid.
   */
  static async files() {
    const config = await ArbiterSiteGenerator.readConfig();
    const files = [];
    const site = ArbiterSiteGenerator.SITE_DIR;
    let verifyText = null;
    for (const copy of ArbiterSiteGenerator.COPIES) {
      const source = path.join(ROOT, "services/arbiter/src", copy.name);
      const text = await readFile(source, "utf8");
      ArbiterSiteGenerator.checkImports(copy.name, text);
      const content = ArbiterSiteGenerator.copyText(`services/arbiter/src/${copy.name}`, copy.why, text);
      files.push({file: path.join(site, "js", copy.name), content: content});
      if (copy.name === "verify.js") {
        verifyText = content;
        files.push({file: path.join(site, "examples", copy.name), content: content});
      }
    }
    for (const copy of ArbiterSiteGenerator.STREET_CODE) {
      const text = ArbiterSiteGenerator.changed(copy, await readFile(path.join(ROOT, copy.from), "utf8"));
      files.push({file: path.join(site, copy.to), content: ArbiterSiteGenerator.copyText(copy.from, copy.why, text)});
    }
    for (const copy of ArbiterSiteGenerator.STREET_ART) {
      files.push({file: path.join(site, copy.to), content: await readFile(path.join(ROOT, copy.from))});
    }
    config.verifySha256 = createHash("sha256").update(verifyText, "utf8").digest("hex");
    files.push({file: path.join(site, "js", "arbiter-config.js"), content: ArbiterSiteGenerator.configText(config)});
    files.push({file: path.join(site, "examples", "buyer.html"), content: ArbiterSiteGenerator.buyerText(config)});
    for (const seller of config.sellers) {
      const folder = path.join(ArbiterSiteGenerator.SELLERS_DIR, seller.id);
      const privateFile = path.join(ArbiterSiteGenerator.PRIVATE_DIR, `${seller.id}.private.json`);
      const terms = await OfferSealer.readPrivate(privateFile, seller.offer, `tools/sample-sellers/${seller.id}.private.json`);
      files.push({file: path.join(folder, "sealed-terms.json"), content: await OfferSealer.sealedFile(seller.offer, terms, config.sealingKey)});
      files.push({file: path.join(folder, "index.html"), content: ArbiterSiteGenerator.sellerPage(seller, config)});
      files.push({file: path.join(folder, "vercel.json"), content: ArbiterSiteGenerator.sellerVercelJson()});
    }
    // The vendored runtime with Guild Street's runtime fixes laid on (tools/runtime-fixes.mjs).
    for (const [relative, content] of await RuntimeFixes.files()) {
      files.push({file: path.join(site, "runtime", ...relative.split("/")), content: content});
    }
    for (const name of ArbiterSiteGenerator.TEST_HELPERS) {
      files.push({file: path.join(site, "tests", name), content: await readFile(path.join(ROOT, "tools/agentify/templates/tests", name))});
    }
    return {files: files, config: config};
  }

  /**
   * Read the addresses, the keys and the sellers' offers.
   *
   * :return: {use, arbiterUrl, siteUrl, networkUrl, signingKeys, sealingKey, sellers,
   *   example}. Each seller is {id, site, offer}.
   * :raises Error: With every problem found.
   */
  static async readConfig() {
    const errors = [];
    const addresses = SharedTables.withUse(await ArbiterSiteGenerator.readJson(path.join(ROOT, "shared/site-addresses.json"), "shared/site-addresses.json"));
    const found = SharedTables.arbiterUrl(addresses);
    if (found.error) {
      errors.push(`shared/site-addresses.json: ${found.error}`);
    }
    const service = addresses.arbiterService;
    const problems = ArbiterSiteGenerator.checkService(service);
    for (const problem of problems) {
      errors.push(`shared/site-addresses.json: ${problem}`);
    }
    let keySet;
    try {
      keySet = await ArbiterSiteGenerator.readJson(path.join(ROOT, "shared/arbiter-keys.json"), "shared/arbiter-keys.json");
    } catch (error) {
      throw new Error(`${error.message} Run npm run keys:arbiter.`);
    }
    // The development keys for "local", the production keys for "production".
    const chosen = SharedTables.keySetFor(keySet, addresses.use);
    if (chosen.error) {
      throw new Error(`shared/arbiter-keys.json: ${chosen.error}`);
    }
    keySet = chosen.keySet;
    const signing = SharedTables.signingKeys(keySet);
    for (const error of signing.errors) {
      errors.push(`shared/arbiter-keys.json: ${error}`);
    }
    const sealing = sealingKeyOf(keySet);
    if (sealing === null) {
      errors.push("shared/arbiter-keys.json has no sealing key (use \"enc\"). Run npm run keys:arbiter.");
    }
    if (errors.length) {
      throw new Error(errors.join("\nERROR: "));
    }
    const use = addresses.use;
    const sellers = [];
    for (const [id, where] of Object.entries(service.sellers)) {
      const name = `sites/arbiter-sellers/${id}/offer.json`;
      const offer = await ArbiterSiteGenerator.readJson(path.join(ArbiterSiteGenerator.SELLERS_DIR, id, "offer.json"), name);
      const offerProblems = checkOffer(offer);
      if (offerProblems.length) {
        errors.push(`${name}: ${offerProblems.join(" ")}`);
        continue;
      }
      if (offer.id !== id) {
        errors.push(`${name}: "id" is "${offer.id}", but the folder is ${id}.`);
        continue;
      }
      for (const key of ["name"]) {
        const problem = GeneratedFiles.unsafeText(offer[key]);
        if (problem) {
          errors.push(`${name}: "${key}" ${problem}`);
        }
      }
      for (const item of offer.items) {
        const problem = GeneratedFiles.unsafeText(item.label);
        if (problem) {
          errors.push(`${name}: the label of "${item.id}" ${problem}`);
        }
      }
      sellers.push({id: id, site: where[use], offer: offer});
    }
    const example = [];
    for (const entry of ArbiterSiteGenerator.EXAMPLE) {
      const seller = sellers.find((candidate) => candidate.id === entry.seller);
      if (!seller) {
        errors.push(`the worked example needs the sample seller "${entry.seller}" in "arbiterService.sellers".`);
        continue;
      }
      for (const item of entry.items) {
        const own = seller.offer.items.find((candidate) => candidate.id === item.id);
        if (!own || item.quantity > (own.maxQuantity || 1)) {
          errors.push(`the worked example asks ${entry.seller} for ${item.quantity} of "${item.id}", which its offer.json does not sell.`);
        }
      }
      example.push({site: seller.site, items: entry.items.map((item) => ({id: item.id, quantity: item.quantity}))});
    }
    if (errors.length) {
      throw new Error(errors.join("\nERROR: "));
    }
    return {
      use: use,
      arbiterUrl: found.url,
      siteUrl: service.site[use],
      networkUrl: `${service.site[use]}${ArbiterSiteGenerator.NETWORK}`,
      signingKeys: signing.keys,
      sealingKey: {kty: sealing.kty, crv: sealing.crv, x: sealing.x, y: sealing.y, kid: sealing.kid, use: sealing.use, alg: sealing.alg},
      sellers: sellers,
      example: example,
    };
  }

  /**
   * Check the "arbiterService" block of shared/site-addresses.json.
   *
   * :param service: The block.
   * :return: The problems, empty when it is valid.
   */
  static checkService(service) {
    const problems = [];
    const pair = (where, value) => {
      const errors = [];
      if (!SharedTables.checkKeys(where, value, ["local", "production"], errors)) {
        problems.push(errors[0]);
        return;
      }
      if (!SharedTables.isBaseUrl(value.local)) {
        problems.push(`"${where}.local" must be an http or https base URL ending in "/".`);
      }
      if (!SharedTables.isBaseUrl(value.production) || !value.production.startsWith("https://")) {
        problems.push(`"${where}.production" must be an https base URL ending in "/".`);
      }
    };
    const errors = [];
    if (!SharedTables.checkKeys("arbiterService", service, ["about", "site", "sellers"], errors)) {
      return errors;
    }
    if (typeof service.about !== "string" || !service.about.trim()) {
      problems.push("\"arbiterService.about\" must say what the block is.");
    }
    pair("arbiterService.site", service.site);
    if (service.sellers === null || typeof service.sellers !== "object" || Array.isArray(service.sellers) || !Object.keys(service.sellers).length) {
      problems.push("\"arbiterService.sellers\" must map each sample seller's id to its addresses.");
      return problems;
    }
    for (const [id, where] of Object.entries(service.sellers)) {
      if (!/^[a-z][a-z0-9-]{1,29}$/.test(id)) {
        problems.push(`"arbiterService.sellers.${id}" is not an offer id: 2 to 30 lowercase letters, digits and "-".`);
        continue;
      }
      pair(`arbiterService.sellers.${id}`, where);
    }
    return problems;
  }

  /**
   * Read a JSON file.
   *
   * :param file: Its absolute path.
   * :param name: Its name from the repository root, for messages.
   * :return: The parsed value.
   * :raises Error: When it cannot be read or is not JSON.
   */
  static async readJson(file, name) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      throw new Error(`cannot read ${name} (${error.code === "ENOENT" ? "it does not exist" : error.message}).`);
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error(`${name} is not JSON: ${error.message}`);
    }
  }

  /**
   * Check that a copied source imports only the other copies, by relative name.
   *
   * :param name: The file's name.
   * :param text: Its text.
   * :raises Error: When it imports anything else.
   */
  static checkImports(name, text) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const allowed = ArbiterSiteGenerator.COPIES.map((copy) => `./${copy.name}`);
    for (const match of code.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/gm)) {
      if (!allowed.includes(match[1])) {
        throw new Error(`services/arbiter/src/${name} imports ${match[1]}. The arbiter's site runs a copy of it, and a page cannot import from outside its site: it may import only ${allowed.join(", ")}.`);
      }
    }
    if (/\bimport\s*\(/.test(code) || /\brequire\s*\(/.test(code)) {
      throw new Error(`services/arbiter/src/${name} has a dynamic import or require, which the site's copy cannot follow.`);
    }
  }

  /**
   * Change the lines of one of the street's files that name the street's own page.
   *
   * :param copy: Its entry from STREET_CODE.
   * :param text: Its text.
   * :return: The text for this site.
   * :raises Error: When a line is not there exactly once, or the file imports anything else.
   */
  static changed(copy, text) {
    let made = text;
    for (const [line, here] of copy.changes) {
      if (made.split(line).length !== 2) {
        throw new Error(`${copy.from} no longer has ${line} exactly once, so the arbiter's site cannot use its copy. Change STREET_CODE in tools/gen-arbiter-site.mjs with it.`);
      }
      made = made.replace(line, () => here);
    }
    const imports = [...made.matchAll(/^import\b[^;]*;/gm)].map((found) => found[0]);
    const known = copy.changes.map((change) => change[1]);
    if (imports.some((line) => !known.includes(line))) {
      throw new Error(`${copy.from} imports a file the arbiter's site does not have: ${imports.join(" ")}`);
    }
    return made;
  }

  /**
   * Write the site's copy of one of the arbiter's files.
   *
   * :param source: The source's path from the repository root.
   * :param why: The sentence that says why the site has it.
   * :param text: The source's text.
   * :return: The copy's text: a generated header, then the source unchanged.
   */
  static copyText(source, why, text) {
    const lines = ArbiterSiteGenerator.wrap(why, 86).map((line) => `// ${line}`).join("\n");
    return `// Generated by tools/gen-arbiter-site.mjs from ${source}. Do not edit:
// change that file and run "npm run build" from the repository root.
//
${lines}

${text}`;
  }

  /**
   * Break a sentence into lines of at most a given width.
   *
   * :param text: The text.
   * :param width: The longest line.
   * :return: The lines.
   */
  static wrap(text, width) {
    const lines = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      if (line && line.length + 1 + word.length > width) {
        lines.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    if (line) {
      lines.push(line);
    }
    return lines;
  }

  /**
   * Write the site's settings module.
   *
   * :param config: From readConfig(), with verifySha256.
   * :return: The module's text.
   */
  static configText(config) {
    const sellers = config.sellers.map((seller) => ({
      id: seller.id,
      name: seller.offer.name,
      sample: seller.offer.sample,
      site: seller.site,
      currency: seller.offer.currency,
      items: seller.offer.items.map((item) => ({id: item.id, label: item.label, maxQuantity: item.maxQuantity || 1})),
    }));
    return `// Generated by tools/gen-arbiter-site.mjs from shared/site-addresses.json ("use", "arbiter"
// and "arbiterService"), shared/arbiter-keys.json and the sample sellers' offer.json files.
// Do not edit: change those files and run "npm run build" from the repository root.
//
// Where the arbiter's API and this site are, and the arbiter's public keys as they were
// when this site was built. The pages send only to ARBITER_URL, check every receipt with
// ARBITER_SIGNING_KEYS and nothing else, and the seal tool seals to ARBITER_SEALING_KEY:
// an arbiter that changed its keys, or one that is not this one, cannot make a receipt
// check here.

/**
 * Which addresses these are: "local" for this machine, or "production".
 */
export const ADDRESS_USE = ${JSON.stringify(config.use)};

/**
 * The arbiter's API: POST /deal, /quote and /check-seller, GET /rules and /keys.
 */
export const ARBITER_URL = ${JSON.stringify(config.arbiterUrl)};

/**
 * This site, and its agent network's URL, which other sites put in their "tools".
 */
export const SITE_URL = ${JSON.stringify(config.siteUrl)};
export const NETWORK_URL = ${JSON.stringify(config.networkUrl)};

/**
 * The arbiter's signing key, pinned. Receipts are checked with this and nothing else.
 */
export const ARBITER_SIGNING_KEYS = ${JSON.stringify({keys: config.signingKeys}, null, 2)};

/**
 * The arbiter's sealing key, which sellers seal their lowest terms to.
 */
export const ARBITER_SEALING_KEY = ${JSON.stringify(config.sealingKey, null, 2)};

/**
 * The SHA-256 of js/verify.js (and examples/verify.js, the same file), in hex.
 */
export const VERIFY_JS_SHA256 = ${JSON.stringify(config.verifySha256)};

/**
 * The two sample sellers of the worked example (design 2.8), each on its own site. Their
 * offers, prices and limits are made up for the demo. Prices are not copied here: the
 * pages read them from the arbiter (POST /quote), which reads each seller's offer.json.
 */
export const SAMPLE_SELLERS = ${JSON.stringify(sellers, null, 2)};

/**
 * The worked example's public request: what is asked of each sample seller.
 */
export const EXAMPLE_REQUEST = ${JSON.stringify({sellers: config.example, deadline: null}, null, 2)};

/**
 * The worked example's inputs, which the landing page's form starts with: what a visitor
 * would type. The arbiter works out everything else.
 */
export const EXAMPLE_PRESET = ${JSON.stringify(ArbiterSiteGenerator.PRESET, null, 2)};

/**
 * The arbiter's public step and limits, from services/arbiter/src/policy.js, as GET /rules
 * states them: the discount step in percent, and the limits on asking.
 */
export const RULES = ${JSON.stringify(ArbiterSiteGenerator.rules(), null, 2)};
`;
  }

  /**
   * Collect the arbiter's public step and limits from its policy module.
   *
   * :return: The numbers, by name.
   */
  static rules() {
    return {
      stepPct: DISCOUNT_STEP_BP / 100,
      maxSellers: MAX_SELLERS,
      attemptLimit: ATTEMPT_LIMIT,
      attemptWindowHours: ATTEMPT_WINDOW_HOURS,
      callerLimit: CALLER_LIMIT,
      refusedLimit: REFUSED_LIMIT,
      sellerLimit: SELLER_LIMIT,
      sellerWindowHours: SELLER_WINDOW_HOURS,
      globalLimit: GLOBAL_LIMIT,
      lookupLimit: LOOKUP_LIMIT,
      hostFetchLimit: HOST_FETCH_LIMIT,
    };
  }

  /**
   * Escape text for HTML.
   *
   * :param text: The text.
   * :return: The escaped text.
   */
  static html(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /**
   * Write the page-code buyer example (design 5.4): one fetch to POST /deal and one
   * verifyReceipt, with the arbiter's address and signing key inline.
   *
   * :param config: From readConfig().
   * :return: The page's text.
   */
  static buyerText(config) {
    const h = ArbiterSiteGenerator.html;
    const asked = ArbiterSiteGenerator.EXAMPLE.map((entry) => {
      const offer = config.sellers.find((seller) => seller.id === entry.seller).offer;
      const items = entry.items.map((item) => `${item.quantity} × ${offer.items.find((own) => own.id === item.id).label}`);
      return `    <li>${h(offer.name)}: ${h(items.join("; "))}</li>`;
    }).join("\n");
    const upfront = ArbiterSiteGenerator.PRESET.upfrontUpToPct;
    const keys = JSON.stringify({keys: config.signingKeys});
    const sellers = JSON.stringify(config.example);
    return `<!doctype html>
<!--
  Generated by tools/gen-arbiter-site.mjs. Do not edit here: change the generator, or the
  addresses and keys it reads, and run "npm run build" from the repository root.

  A buyer's page that settles with the Guild Street Arbiter from its own code: one fetch to
  POST /deal, then verifyReceipt with the arbiter's signing key pinned below. To use it on
  your site, copy this file and verify.js (next to it), change SELLERS and the form, and
  keep every check. The budget goes from this page to the arbiter only.
-->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>Buyer example: settle with the Guild Street Arbiter</title>
  <style>
    body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #1e1c1a; }
    label { display: block; margin-top: 0.75rem; }
    button { margin-top: 1rem; font: inherit; padding: 0.4rem 1rem; }
    pre { white-space: pre-wrap; background: #f6f5f2; padding: 1rem; }
  </style>
</head>
<body>
  <h1>Buyer example</h1>
  <p>This page asks the arbiter for:</p>
  <ul>
${asked}
  </ul>
  <p>Both are sample sellers: their prices and limits are made up for the demo. Your budget goes from this page to the arbiter only.</p>
  <form id="buy">
    <label for="budget">Budget cap (EUR)</label>
    <input id="budget" name="budget" inputmode="decimal" value="${ArbiterSiteGenerator.PRESET.budget}" required>
    <label><input id="upfront" name="upfront" type="checkbox" checked> I could pay up to ${upfront}% upfront</label>
    <button id="settle" type="submit">Settle</button>
  </form>
  <pre id="result" aria-live="polite"></pre>
  <script type="module">
    import { verifyReceipt } from "./verify.js";

    const ARBITER = ${JSON.stringify(config.arbiterUrl)};
    // The arbiter's signing key, pinned: check receipts with this key only, never with one fetched when checking.
    const PINNED_KEYS = ${keys};
    const SELLERS = ${sellers};
    const out = document.querySelector("#result");

    async function settle(event) {
      event.preventDefault();
      const nonce = crypto.randomUUID().replaceAll("-", "");
      const request = {
        format: "guild-arbiter-deal/1",
        sellers: SELLERS,
        deadline: null,
        nonce: nonce,
        mandate: {
          budgetCap: {amount: Number(document.querySelector("#budget").value), currency: "EUR"},
          canGive: {upfront: {upToPct: document.querySelector("#upfront").checked ? ${upfront} : 0}},
        },
      };
      out.textContent = "Settling...";
      try {
        const response = await fetch(\`\${ARBITER}deal\`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(request)});
        const signed = await response.json();
        if (!response.ok) {
          out.textContent = \`The arbiter refused: \${signed.error.message}\`;
          return;
        }
        const checked = await verifyReceipt(signed, PINNED_KEYS);
        // the checker's own copy of what was signed, not the object we handed in
        const receipt = checked.ok ? checked.receipt : signed.receipt;
        // Check what was signed, not only that it was signed.
        const asked = JSON.stringify(receipt.request.sellers.map((seller) => ({site: seller.site, items: seller.items})));
        if (!checked.ok || receipt.format !== "guild-arbiter-receipt/4" || receipt.issuer !== ARBITER
          || receipt.request.nonce !== nonce || asked !== JSON.stringify(SELLERS)) {
          out.textContent = \`Not a receipt for this request: \${checked.reason || "it names another arbiter, format or request"} Do not rely on it.\`;
          return;
        }
        const lines = receipt.outcome === "deal"
          ? [\`Deal: \${receipt.total.display} instead of \${receipt.publicTotal.display}.\`,
            ...receipt.sellers.map((seller) => \`\${seller.name}: \${seller.amount.display}\`),
            receipt.discount.text,
            ...receipt.terms.changed.map((id) => (id === "deadline" ? \`Deadline: \${receipt.terms.deadline.display}\` : receipt.terms[id].text))]
          : ["No deal.", ...receipt.hints.map((hint) => hint.text)];
        out.textContent = [...lines, \`Receipt \${receipt.id}, signature checked with key \${signed.signature.kid}.\`].join("\\n");
      } catch (error) {
        out.textContent = \`Could not settle with the arbiter at \${ARBITER}: \${error.message}\`;
      }
    }

    document.querySelector("#buy").addEventListener("submit", settle);
  </script>
</body>
</html>
`;
  }

  /**
   * Write a sample seller's vercel.json: offer.json and sealed-terms.json are public files
   * any page or tool may read, so they get Access-Control-Allow-Origin: * and a JSON
   * content type; everything revalidates, so a new seal shows at once. Its page has no script,
   * and its policy lets none run (SELLER_POLICY).
   *
   * :return: The file's text.
   */
  static sellerVercelJson() {
    const json = [
      {key: "Content-Type", value: "application/json; charset=utf-8"},
      {key: "Access-Control-Allow-Origin", value: "*"},
      {key: "Cache-Control", value: "public, max-age=0, must-revalidate"},
      {key: "X-Content-Type-Options", value: "nosniff"},
    ];
    const config = {
      "$schema": "https://openapi.vercel.sh/vercel.json",
      headers: [
        {source: "/offer.json", headers: json},
        {source: "/sealed-terms.json", headers: json},
        {source: "/(.*)", headers: [{key: "X-Content-Type-Options", value: "nosniff"}, {key: "Content-Security-Policy", value: SELLER_POLICY}]},
      ],
    };
    return `${JSON.stringify(config, null, 2)}\n`;
  }

  /**
   * A picture from Tally House's art folder (sites/arbiter/art/, made by
   * design/quest-board/p2a2/tools/export.py), as a data URI for a seller's page: each seller is
   * its own site, so its pictures travel inside its page.
   *
   * :param name: The picture's name, without ".png".
   * :return: The CSS url().
   */
  static artUrl(name) {
    const bytes = readFileSync(path.join(ROOT, "sites", "arbiter", "art", `${name}.png`));
    return `url("data:image/png;base64,${bytes.toString("base64")}")`;
  }

  /**
   * How each sample seller's house looks: its own house built to the street's rules (the same
   * projection, pitch, plinth, light and palette as the shops on Guild Street; it is not on the
   * street), drawn by design/quest-board/p2same/arbiter-art.mjs with its sign hung from its
   * corner post (art/street-<id>.png, 960 by 150 art pixels), and its roof's edge and its wall up
   * close (art/eave-<house>.png, art/wall-<house>.png, from p2same/art.mjs). Harbor Inn is an inn
   * of stone and timber at the water, under slate; Lantern Walks a guide's lodge of field stone
   * under thatch, lanterns along its path. A seller without an entry gets its name in plain type
   * on Tally House's panelling.
   */
  static SELLER_FRONTS = {
    "harbor-inn": {street: "street-harbor-inn", eave: "eave-inn", wall: "wall-inn"},
    "lantern-walks": {street: "street-lantern-walks", eave: "eave-lodge", wall: "wall-lodge"},
  };

  /**
   * The street's art pixel rule (sites/desk/street/scale.js chooseScale(): the largest whole
   * number of device pixels per art pixel at which the whole street fits the window), written as
   * media queries for a page without a script, so a seller's page shows its pixels at the size
   * the street and Tally House show theirs in the same window. For each common device pixel
   * ratio: the smallest art pixel (1.5 CSS pixels on a wide window, 1 on a phone), then one rule
   * per larger whole number, from the window size at which the street fits at it. The numbers are
   * the street's own (layout.js core, scale.js keepBox() and MARGIN), as the member pages and
   * Tally House write them (PixelScale.STREET); design/quest-board/p2same/scale-sync.mjs checks
   * them against the street. (A window narrower than the wide street at its least art pixel gets
   * the tall street at that same art pixel on the desk, scale.js modeFor(): the first wide rule.)
   * As on the member pages and Tally House (PixelScale.devicePixels()), a whole device pixel ratio
   * of 2 or more where the street's n is not a multiple of it takes the next larger multiple when
   * the page still fits: one art pixel is then a whole number of CSS pixels, which the browser's
   * layout holds exactly, so the nine-slice frames do not slip a device pixel.
   *
   * :return: The CSS.
   */
  static scaleCss() {
    const wide = {core: [620, 330], keep: [-345, -196, 275, 149], margin: [8, 6, 6], minK: 1.5};
    const tall = {core: [256, 908], keep: [-117, -242, 134, 608], margin: [2, 0, 0], minK: 1};
    const len = (value) => `${Math.ceil(value * 1e6) / 1e6}px`;
    // a window size the rule turns on (whole numbers and simple fractions: no float noise)
    const edge = (value) => `${Math.round(value * 1e4) / 1e4}px`;
    const sky = (vh) => Math.round(Math.min(176, Math.max(124, vh * 0.17)));
    // the smallest window height whose street (under its sky) is at least this many art pixels tall
    const heightFor = (need) => {
      let vh = Math.ceil(need);
      while (vh - sky(vh) < need) {
        vh += 1;
      }
      return vh;
    };
    const rules = [];
    for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.625, 2.75, 3, 3.5, 4]) {
      const at = `(resolution: ${ratio}dppx)`;
      // --grid: a place on the art pixel grid that is a whole device pixel the layout holds exactly
      const layoutDevice = Array.from({length: 64}, (_, i) => i + 1).find((k) => Math.abs((k / ratio) * 64 - Math.round((k / ratio) * 64)) < 1e-6) || 1;
      const gcd = (a, b) => (b ? gcd(b, a % b) : a);
      const set = (n) => `:root { --px: ${len(n / ratio)}; --dp: ${len(1 / ratio)}; --grid: ${len((n * layoutDevice) / gcd(n, layoutDevice) / ratio)}; }`;
      // the rule for n where the street's n is in force from this width (and these conditions):
      // then, on a whole ratio of 2 or more, the next multiple of it from the width the page fits
      const push = (conditions, width, n, phone) => {
        rules.push(`@media ${at}${conditions} { ${set(n)} }`);
        if (!Number.isInteger(ratio) || ratio < 2 || n % ratio === 0) {
          return;
        }
        const whole = Math.ceil(n / ratio) * ratio, unit = whole / ratio;
        const fits = phone ? 180 * unit : Math.max(352, 104 * unit) + 22 * unit + 448;
        if (fits > width) {
          rules.push(`@media ${at}${conditions} and (min-width: ${edge(fits)}) { ${set(whole)} }`);
        } else {
          rules[rules.length - 1] = `@media ${at}${conditions} { ${set(whole)} }`;
        }
      };
      const wMin = Math.max(1, Math.ceil(wide.minK * ratio - 1e-6));
      push(" and (min-width: 900px)", 900, wMin, false);
      for (let n = wMin + 1; n <= 24; n += 1) {
        const unit = n / ratio;
        const width = Math.max(900, (wide.margin[0] * 2 + wide.keep[2] - wide.keep[0]) * unit, (wide.core[0] * (n - 1)) / ratio);
        const height = Math.max((wide.margin[1] + wide.margin[2] + wide.keep[3] - wide.keep[1]) * unit, heightFor((wide.core[1] * (n - 1)) / ratio));
        push(` and (min-width: ${edge(width)}) and (min-height: ${edge(height)})`, width, n, false);
      }
      const tMin = Math.max(1, Math.ceil(tall.minK * ratio - 1e-6));
      push(" and (max-width: 899.98px)", 0, tMin, true);
      for (let n = tMin + 1; n <= 24; n += 1) {
        const unit = n / ratio;
        const width = Math.max((tall.margin[0] * 2 + tall.keep[2] - tall.keep[0]) * unit, (tall.core[0] * (n - 1)) / ratio);
        if (width >= 900) {
          break;
        }
        push(` and (min-width: ${edge(width)}) and (max-width: 899.98px)`, width, n, true);
      }
    }
    return rules.join("\n    ");
  }

  /**
   * Write a sample seller's one-screen page, its prices from offer.json: the seller's own house
   * on its ground with its sign (the page's heading), its roof's edge, and under it, on its wall,
   * the public offer on a parchment sheet and the files Tally House reads. Pictures are drawn at
   * a whole number of device pixels per art pixel (--px), set by the street's rule in media
   * queries (scaleCss()), as the page has no script; shadows are drawn into the pictures.
   *
   * :param seller: {id, site, offer}.
   * :param config: From readConfig().
   * :return: The page's text.
   */
  static sellerPage(seller, config) {
    const offer = seller.offer;
    const h = ArbiterSiteGenerator.html;
    const art = ArbiterSiteGenerator.artUrl;
    const front = ArbiterSiteGenerator.SELLER_FRONTS[seller.id] || null;
    const rows = offer.items.map((item) => `        <tr><td>${h(item.label)}</td><td>${h(MemberRules.money(item.price, offer.currency))}</td><td>${item.maxQuantity || 1}</td></tr>`).join("\n");
    const terms = offer.terms.map((id) => TERMS.find((term) => term.id === id).label).join("; ");
    const valid = offer.validUntil === undefined ? "" : ` The offer is valid until ${h(MemberRules.formatDate(offer.validUntil))}.`;
    const title = front
      ? `<h1 class="street"><img src="${art(front.street).slice(5, -2)}" width="960" height="150" alt="${h(offer.name)}"></h1>\n  <div class="eave" aria-hidden="true"></div>`
      : `<h1 class="shop-name">${h(offer.name)}</h1>`;
    const wall = front
      ? `${art(front.wall)} 0 calc(172 * var(--px)) / calc(192 * var(--px)) calc(160 * var(--px)) repeat, #6f6a5c`
      : `${art("panel")} 0 0 / calc(128 * var(--px)) calc(120 * var(--px)) repeat, #21141f`;
    const eave = front ? `.eave { height: calc(22 * var(--px)); background: ${art(front.eave)} 0 0 / calc(192 * var(--px)) calc(22 * var(--px)) repeat-x; }` : "";
    return `<!doctype html>
<!--
  Generated by tools/gen-arbiter-site.mjs from offer.json in this folder. Do not edit:
  change offer.json and run "npm run build" from the repository root.
-->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>${h(offer.name)}: a sample seller for Tally House</title>
  <style>
    :root { --px: 2px; --dp: 1px; --ink: #1e1419; --ink-soft: #3e2a2f; --paper: #ecdcb4; --cream: #f7ecd0; --night: #1b1a26; color-scheme: light; }
    ${ArbiterSiteGenerator.scaleCss()}
    * { box-sizing: border-box; }
    html { background: var(--night); image-rendering: pixelated; }
    body {
      margin: 0;
      min-height: 100dvh;
      overflow-x: clip;
      color: var(--ink);
      font: 17px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
      background: ${wall};
    }
    a { color: var(--ink); text-underline-offset: 0.18em; }
    :focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; box-shadow: 0 0 0 6px #ffd36b; }
    /* the seller's house on its ground, its middle at the window's middle, on a whole device pixel */
    .street { position: relative; height: calc(150 * var(--px)); margin: 0; overflow: hidden; background: #677e20; }
    .street img { position: absolute; top: 0; left: round(down, calc(50% - 480 * var(--px)), var(--grid, var(--dp))); width: calc(960 * var(--px)); height: calc(150 * var(--px)); max-width: none; }
    ${eave}
    /* the sheet is an even number of art pixels wide, so its nine-slice edge, centred, starts on the grid */
    main { --w: round(down, min(100% - 12 * var(--px), calc(300 * var(--px))), calc(2 * var(--px))); width: var(--w); margin: 0 0 calc(16 * var(--px)); margin-left: round(down, calc((100% - var(--w)) / 2), var(--grid, var(--dp))); padding-top: calc(14 * var(--px)); }
    .shop-name { width: min(100% - 12 * var(--px), calc(300 * var(--px))); margin: 0 auto; padding-top: calc(14 * var(--px)); color: var(--cream); font-size: 2rem; line-height: 1.1; }
    .sheet {
      position: relative;
      padding: calc(3 * var(--px)) calc(6 * var(--px)) calc(4 * var(--px));
      border: solid transparent;
      border-width: calc(9 * var(--px)) calc(11 * var(--px)) calc(12 * var(--px)) calc(9 * var(--px));
      border-image: ${art("parch")} 9 11 12 9 fill / calc(9 * var(--px)) calc(11 * var(--px)) calc(12 * var(--px)) calc(9 * var(--px)) repeat;
    }
    .sheet::before { content: ""; position: absolute; top: calc(-7 * var(--px)); left: round(down, calc(50% - 3 * var(--px)), var(--px)); width: calc(5 * var(--px)); height: calc(5 * var(--px)); background: ${art("nail")} 0 0 / 100% 100%; }
    .sample { margin: 0 0 calc(3 * var(--px)); color: var(--ink-soft); font-style: italic; }
    .sample strong { font-style: normal; }
    h2 { font-size: 1.125rem; margin: calc(6 * var(--px)) 0 calc(2 * var(--px)); }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: calc(1 * var(--px)) calc(2 * var(--px)); border-bottom: var(--px) solid #c2a986; }
    th { font-size: 0.875rem; color: var(--ink-soft); }
    td:nth-child(2), td:nth-child(3), th:nth-child(2), th:nth-child(3) { text-align: right; }
    .note { color: var(--ink-soft); }
    details { margin-top: calc(2 * var(--px)); }
    summary { min-height: 32px; font-weight: 700; cursor: pointer; }
    code { font-family: ui-monospace, Menlo, monospace; font-size: 0.875rem; overflow-wrap: anywhere; }
  </style>
</head>
<body>
  ${title}
  <main>
    <div class="sheet">
    <p class="sample"><strong>Sample seller.</strong> A sample seller in Tally House's worked example. It does not exist: its offer, its prices and its sealed lowest terms are made up for the demo.</p>
    <h2>Public offer</h2>
    <table>
      <thead>
        <tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Most per deal</th></tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>
    <p class="note">Prices in ${h(offer.currency)}.${valid} Terms a buyer can offer in return for a lower price: ${h(terms)}.</p>
    <h2>Files Tally House reads</h2>
    <ul>
      <li><a href="offer.json">offer.json</a>: this public offer.</li>
      <li><a href="sealed-terms.json">sealed-terms.json</a>: the lowest prices and the discounts this seller would give, sealed so that only Tally House can open them.</li>
    </ul>
    <details>
      <summary>Which key opens them</summary>
      <p>Only the arbiter holding the private key for kid <code>${h(config.sealingKey.kid)}</code>.</p>
    </details>
    <p>This seller takes no booking or payment here. To see a settlement with it, use <a href="${h(config.siteUrl)}#try">Try it at Tally House</a>.</p>
    </div>
  </main>
</body>
</html>
`;
  }

  /**
   * List every file under a folder, as paths relative to it with "/" separators.
   *
   * :param folder: The folder.
   * :return: The sorted relative paths, or [] when the folder does not exist.
   */
  static async listFiles(folder) {
    let entries;
    try {
      entries = await readdir(folder, {recursive: true, withFileTypes: true});
    } catch (error) {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    }
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
      .sort();
  }

  /**
   * Find the files in the site's runtime/ copy that the runtime does not have.
   *
   * :param files: The generated files.
   * :return: Their absolute paths.
   */
  static async leftovers(files) {
    const runtime = path.join(ArbiterSiteGenerator.SITE_DIR, "runtime");
    const wanted = new Set(files.map((item) => item.file));
    const found = [];
    for (const relative of await ArbiterSiteGenerator.listFiles(runtime)) {
      const file = path.join(runtime, ...relative.split("/"));
      if (!wanted.has(file)) {
        found.push(file);
      }
    }
    return found;
  }

  /**
   * Run the agentify skill's build on the site's network.
   *
   * :param check: True to pass --check.
   * :return: True when the build reports no errors.
   */
  static build(check) {
    const args = [
      path.join("tools/agentify/scripts/build_network.mjs"),
      `sites/arbiter/${ArbiterSiteGenerator.NETWORK}.hocon`,
      "--manifest",
      "sites/arbiter/agent-manifest.json",
    ];
    if (check) {
      args.push("--check");
    }
    console.log(`$ node ${args.join(" ")}`);
    const run = spawnSync(process.execPath, args, {cwd: ROOT, encoding: "utf8"});
    process.stdout.write(run.stdout || "");
    process.stderr.write(run.stderr || "");
    if (run.status !== 0) {
      console.log(`ERROR: the build for sites/arbiter exited with code ${run.status}.`);
      return false;
    }
    return true;
  }
}

// Run only as a script, so tests can import the class.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await ArbiterSiteGenerator.main(process.argv.slice(2));
}
