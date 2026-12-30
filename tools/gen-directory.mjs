// Generate the desk's member directory from the members' public data and their addresses.
//
// Usage, from anywhere:
//   node tools/gen-directory.mjs [--check]
//
// It reads every members/data/<handle>.json, checks it with tools/gen-member.mjs's own
// checks, finds the member's site in shared/site-addresses.json and writes
// sites/desk/js/directory-data.js: one entry per member with only public facts (name,
// Sample flag (for the one notice at the foot of the page; no mark is shown on cards), roles, skills, the kinds of work they take, their own hours for each kind
// at each size, their minimum hours and their public hourly rate, which their own site
// shows too) and their site and network addresses. The desk's js/directory.js matches members from it, so the desk
// copies no member fact by hand. From the same members it also draws the row of houses over
// the board, with the street's own code (tools/street-row.mjs), into sites/desk/assets/.
//
// From the same two sources it writes "partner_sites" in the desk's agent-manifest.json: the
// sites the desk works with, for whoever reads the manifest. Each member and Tally House (the
// arbiter, whose address is "arbiter" in shared/site-addresses.json) has a name, a site URL, a
// network name and one sentence on what the site does. The field is information for a reader:
// no runtime, build or check reads it. From that list it writes "allowed_peers", the origins
// of those same sites, which the runtime does enforce: with the closed peer policy the desk
// calls no other origin on its own. So the list a person reads and the list the runtime keeps
// cannot differ. The script replaces only those two fields; tools/gen-shared.mjs writes
// "llm_router" and the rest, "peer_policy" too, is written by hand.
//
// From the same sources and the sites' manifests it writes the desk's AI Catalog,
// sites/desk/.well-known/ai-catalog.json (tools/ai-catalog.mjs): the desk, every member and
// Tally House, each at its agent-manifest.json. A sample member's description starts with
// the sentence their own page has.
//
// And from the same facts it writes the short listing files other directories read from our own
// hosts (tools/site-listings.mjs): .well-known/agent-phonebook.json on the desk and on Tally
// House's site, and the desk's sidereal-domain.json.
//
// shared/site-addresses.json says which addresses to use: "local" maps each handle to a
// site on this machine, and "production" puts the handle into a pattern such as
// https://{handle}.guildstreet.site/. GUILD_USE in the environment overrides "use" for one
// run (tools/gen-shared.mjs, SharedTables.withUse).
//
// With --check it writes nothing and exits with 1 when a file is missing or out of date.
// It exits with 1 when a data file or the addresses are invalid, and with 2 on a bad
// command line.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AiCatalog } from "./ai-catalog.mjs";
import { GeneratedFiles } from "./generated-files.mjs";
import { MemberGenerator } from "./gen-member.mjs";
import { SharedTables } from "./gen-shared.mjs";
import { SiteListings } from "./site-listings.mjs";
import { MemberData } from "../shared/member-data.mjs";
import { StreetRow } from "./street-row.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Builds the desk's directory module and its manifest's list of partner sites.
 */
export class DirectoryGenerator {
  /**
   * The members' public data files.
   */
  static DATA_DIR = path.join(ROOT, "members/data");

  /**
   * Where each member's site is.
   */
  static ADDRESSES = path.join(ROOT, "shared/site-addresses.json");

  /**
   * The generated module.
   */
  static TARGET = path.join(ROOT, "sites/desk/js/directory-data.js");

  /**
   * The desk's manifest. This script writes its "partner_sites" and "allowed_peers" only.
   */
  static DESK_MANIFEST = path.join(ROOT, "sites/desk/agent-manifest.json");

  /**
   * The desk's AI Catalog.
   */
  static CATALOG = path.join(ROOT, "sites/desk/.well-known/ai-catalog.json");

  /**
   * The Agent Phonebook files of the desk and of Tally House, and the desk's Sidereal Domain
   * file (tools/site-listings.mjs).
   */
  static DESK_PHONEBOOK = path.join(ROOT, "sites/desk/.well-known/agent-phonebook.json");
  static ARBITER_PHONEBOOK = path.join(ROOT, "sites/arbiter/.well-known/agent-phonebook.json");
  static SIDEREAL_DOMAIN = path.join(ROOT, "sites/desk/sidereal-domain.json");

  /**
   * The member sites, whose manifests name their networks.
   */
  static MEMBER_SITES = path.join(ROOT, "sites/members");

  /**
   * The arbiter's site, whose manifest names its network.
   */
  static ARBITER_MANIFEST = path.join(ROOT, "sites/arbiter/agent-manifest.json");

  /**
   * What "partner_sites" says about itself, first.
   */
  static PARTNER_NOTE = "The sites this desk works with; allowed_peers lists the same sites' origins. Being listed is not consent: a member's agent is asked only after the visitor approves it on the board, and Tally House settles only when the visitor presses Settle terms.";

  /**
   * Tally House in "partner_sites": its name on the street, and what it does in one sentence.
   */
  static ARBITER = {
    name: "Tally House",
    about: "Guild Street's arbiter: code, not a model, settles one price and set of terms from each side's private limits by published rules, and signs the result.",
  };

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
        console.error(`Unknown argument ${arg}. Usage: node tools/gen-directory.mjs [--check]`);
        return 2;
      }
    }
    console.log("== members/data/*.json + shared/site-addresses.json -> sites/desk/js/directory-data.js, and the houses over the board");
    const built = await DirectoryGenerator.build();
    for (const warning of built.warnings) {
      console.log(`WARNING: ${warning}`);
    }
    if (built.errors.length) {
      for (const error of built.errors) {
        console.log(`ERROR: ${error}`);
      }
      return 1;
    }
    console.log("== members/data/*.json + shared/site-addresses.json -> partner_sites and allowed_peers in sites/desk/agent-manifest.json");
    let deskManifest;
    try {
      deskManifest = JSON.parse(await readFile(DirectoryGenerator.DESK_MANIFEST, "utf8"));
    } catch (error) {
      console.log(`ERROR: cannot read sites/desk/agent-manifest.json: ${error.message}`);
      return 1;
    }
    console.log("== members/data/*.json + shared/site-addresses.json + the manifests -> sites/desk/.well-known/ai-catalog.json");
    console.log("== the same sources -> .well-known/agent-phonebook.json on sites/desk and sites/arbiter, and sites/desk/sidereal-domain.json");
    const result = await GeneratedFiles.sync(ROOT, [
      {file: DirectoryGenerator.CATALOG, content: AiCatalog.text(built.catalog)},
      {file: DirectoryGenerator.DESK_PHONEBOOK, content: SiteListings.text(built.listings.desk)},
      {file: DirectoryGenerator.ARBITER_PHONEBOOK, content: SiteListings.text(built.listings.arbiter)},
      {file: DirectoryGenerator.SIDEREAL_DOMAIN, content: SiteListings.text(built.listings.star)},
      {file: DirectoryGenerator.TARGET, content: DirectoryGenerator.moduleText(built.members)},
      {file: DirectoryGenerator.DESK_MANIFEST, content: DirectoryGenerator.manifestText(deskManifest, built.partnerSites)},
      ...await StreetRow.files(built.members),
    ], check);
    const ok = GeneratedFiles.report(result, check);
    if (ok) {
      console.log(`Members: ${built.members.map((member) => `${member.handle} at ${member.siteUrl}`).join(", ")}`);
    }
    return ok ? 0 : 1;
  }

  /**
   * Read the data files, the addresses and the sites' manifests, and work out each member's
   * directory entry, the desk's list of partner sites, its AI Catalog and the listing files.
   *
   * :param env: The environment, whose GUILD_USE overrides "use". process.env by default.
   * :return: {members, partnerSites, catalog, listings, errors, warnings}. partnerSites, catalog
   *   and listings ({desk, arbiter, star}) are null with an error.
   */
  static async build(env = process.env) {
    const errors = [];
    const warnings = [];
    let addresses = null;
    try {
      addresses = SharedTables.withUse(JSON.parse(await readFile(DirectoryGenerator.ADDRESSES, "utf8")), env);
    } catch (error) {
      errors.push(`cannot read shared/site-addresses.json: ${error.message}`);
    }
    if (addresses !== null) {
      for (const problem of DirectoryGenerator.validateAddresses(addresses)) {
        errors.push(`shared/site-addresses.json: ${problem}`);
      }
    }
    let arbiter = null;
    let desk = null;
    if (addresses !== null) {
      const found = SharedTables.arbiterUrl(addresses);
      if (found.error) {
        errors.push(`shared/site-addresses.json: ${found.error}`);
      }
      try {
        const manifest = JSON.parse(await readFile(DirectoryGenerator.ARBITER_MANIFEST, "utf8"));
        arbiter = {url: found.url, network: manifest.networks[0].name, entry: manifest.networks[0]};
      } catch (error) {
        errors.push(`cannot read the network's name in sites/arbiter/agent-manifest.json: ${error.message}`);
      }
      const home = SharedTables.deskUrl(addresses);
      if (home.error) {
        errors.push(`shared/site-addresses.json: ${home.error}`);
      }
      try {
        const manifest = JSON.parse(await readFile(DirectoryGenerator.DESK_MANIFEST, "utf8"));
        desk = {url: home.url, brand: manifest.brand, entry: manifest.networks[0]};
      } catch (error) {
        errors.push(`cannot read the network in sites/desk/agent-manifest.json: ${error.message}`);
      }
    }
    const members = [];
    const partners = [];
    const listed = new Map();
    const handles = [];
    for (const name of (await readdir(DirectoryGenerator.DATA_DIR)).sort()) {
      if (!name.endsWith(".json")) {
        continue;
      }
      const handle = name.slice(0, -".json".length);
      handles.push(handle);
      let data;
      try {
        data = JSON.parse(await readFile(path.join(DirectoryGenerator.DATA_DIR, name), "utf8"));
      } catch (error) {
        errors.push(`cannot read members/data/${name}: ${error.message}`);
        continue;
      }
      const problems = MemberGenerator.validate(data, handle);
      if (problems.length) {
        for (const problem of problems) {
          errors.push(`members/data/${name}: ${problem}`);
        }
        continue;
      }
      if (errors.length) {
        continue;
      }
      const siteUrl = DirectoryGenerator.siteUrl(addresses, handle);
      if (siteUrl === null) {
        errors.push(`members/data/${name} has no address: add "${handle}" to "local" in shared/site-addresses.json.`);
        continue;
      }
      const member = DirectoryGenerator.entry(data, siteUrl);
      const partner = DirectoryGenerator.partner(data, siteUrl);
      members.push(member);
      partners.push(partner);
      try {
        const manifest = JSON.parse(await readFile(path.join(DirectoryGenerator.MEMBER_SITES, handle, "agent-manifest.json"), "utf8"));
        listed.set(handle, DirectoryGenerator.listing(member, partner, manifest.networks[0]));
      } catch (error) {
        errors.push(`cannot read the network in sites/members/${handle}/agent-manifest.json: ${error.message}. Run npm run gen:members.`);
      }
    }
    if (addresses !== null && addresses.local && typeof addresses.local === "object") {
      for (const handle of Object.keys(addresses.local)) {
        if (!handles.includes(handle)) {
          warnings.push(`shared/site-addresses.json lists "${handle}", which has no members/data/${handle}.json.`);
        }
      }
    }
    if (!members.length && !errors.length) {
      errors.push("members/data/ has no member.");
    }
    return {
      members: members,
      partnerSites: errors.length ? null : DirectoryGenerator.partnerSites(partners, arbiter),
      catalog: errors.length ? null : DirectoryGenerator.catalog(addresses, desk, listed, arbiter),
      listings: errors.length ? null : {
        desk: SiteListings.deskPhonebook(desk, members),
        arbiter: SiteListings.arbiterPhonebook({...DirectoryGenerator.ARBITER, url: arbiter.url, network: arbiter.network}),
        star: SiteListings.siderealDomain(members),
      },
      errors: errors,
      warnings: warnings,
    };
  }

  /**
   * Work out a member's site address from the addresses file.
   *
   * :param addresses: The validated addresses file.
   * :param handle: The member's handle.
   * :return: The site's base URL, ending in "/", or null when "local" has none for them.
   */
  static siteUrl(addresses, handle) {
    if (addresses.use === "production") {
      return addresses.production.replace("{handle}", handle);
    }
    return Object.hasOwn(addresses.local, handle) ? addresses.local[handle] : null;
  }

  /**
   * Describe one member for the directory, with only public facts. hours gives the
   * member's own hours for each kind they take at each size, and minHours the least work
   * they take: their own site refuses a package whose hours are below it, so the desk
   * can tell before it asks. rate is their public hourly rate ({amount, currency}), the
   * one their site states: the desk ticks members by default at the lowest total public
   * price (hours times rate, js/board.js App.defaultTicks), never as a quote.
   *
   * :param data: The member's validated public data.
   * :param siteUrl: The member's site address.
   * :return: The entry.
   */
  static entry(data, siteUrl) {
    const kinds = [];
    const hours = {};
    for (const item of data.packages) {
      kinds.push(item.id);
      hours[item.id] = {...item.hours};
    }
    return {
      handle: data.handle,
      name: data.name,
      sample: data.sample,
      roles: [...data.roles],
      skills: [...data.skills],
      kinds: kinds,
      hours: hours,
      minHours: data.minHours,
      rate: {amount: data.rate.amount, currency: data.rate.currency},
      siteUrl: siteUrl,
      networkUrl: new URL(`${data.handle}_agent`, siteUrl).href,
    };
  }

  /**
   * Describe one member for the manifest's "partner_sites", with only what their own site
   * shows. A sample member's entry carries the sentence their own page has.
   *
   * :param data: The member's validated public data.
   * :param siteUrl: The member's site address.
   * :return: The entry.
   */
  static partner(data, siteUrl) {
    const entry = {
      name: data.name,
      url: siteUrl,
      network: `${data.handle}_agent`,
      about: `${data.name}'s own site and agent: ${MemberGenerator.lowerFirst(data.headline)}.`,
    };
    if (data.sample) {
      entry.note = MemberData.SAMPLE_NOTE;
    }
    return entry;
  }

  /**
   * The desk manifest's "partner_sites": every member, then Tally House. An entry's agent
   * network is at its url followed by its network.
   *
   * :param partners: The members' entries.
   * :param arbiter: {url, network} of the arbiter for this build's "use".
   * :return: The field's value.
   */
  static partnerSites(partners, arbiter) {
    return {
      note: DirectoryGenerator.PARTNER_NOTE,
      sites: [...partners, {
        name: DirectoryGenerator.ARBITER.name,
        url: arbiter.url,
        network: arbiter.network,
        about: DirectoryGenerator.ARBITER.about,
      }],
    };
  }

  /**
   * The desk manifest's "allowed_peers": the origin of each site in "partner_sites", once.
   *
   * :param partnerSites: The value of "partner_sites".
   * :return: The origins, in the list's order.
   */
  static allowedPeers(partnerSites) {
    return [...new Set(partnerSites.sites.map((site) => new URL(site.url).origin))];
  }

  /**
   * Write the desk's manifest with both lists of the sites it works with, and every other
   * field kept, in place.
   *
   * :param manifest: The parsed manifest.
   * :param partnerSites: The value of "partner_sites".
   * :return: The file's text.
   */
  static manifestText(manifest, partnerSites) {
    const listed = JSON.parse(SharedTables.manifestText(manifest, partnerSites, "partner_sites"));
    return SharedTables.manifestText(listed, DirectoryGenerator.allowedPeers(partnerSites), "allowed_peers");
  }

  /**
   * Describe one member for the AI Catalog, with the sentences "partner_sites" has. A sample
   * member's description starts with the sentence that says so, where a reader that cuts a
   * long description still shows it.
   *
   * :param member: The member's directory entry.
   * :param partner: The member's "partner_sites" entry.
   * :param network: The member's manifest's networks[0].
   * :return: The site, as AiCatalog.document() takes it.
   */
  static listing(member, partner, network) {
    return {
      id: member.handle,
      name: member.name,
      siteUrl: member.siteUrl,
      network: network,
      description: partner.note ? `${partner.note} ${partner.about}` : partner.about,
      tags: member.kinds,
      sample: member.sample,
    };
  }

  /**
   * The AI Catalog: the desk, the members in the order of "local" in the addresses file,
   * then Tally House.
   *
   * :param addresses: The validated addresses file.
   * :param desk: {url, brand, entry} of the desk for this build's "use".
   * :param listed: Each member's handle and listing().
   * :param arbiter: {url, entry} of the arbiter for this build's "use".
   * :return: The document.
   */
  static catalog(addresses, desk, listed, arbiter) {
    const members = Object.keys(addresses.local).filter((handle) => listed.has(handle)).map((handle) => listed.get(handle));
    return AiCatalog.document({
      domain: new URL(addresses.desk.production).hostname,
      host: desk.brand,
      sites: [
        {id: "desk", name: desk.brand, siteUrl: desk.url, network: desk.entry, description: desk.entry.description},
        ...members,
        {id: "tally-house", name: DirectoryGenerator.ARBITER.name, siteUrl: arbiter.url, network: arbiter.entry, description: DirectoryGenerator.ARBITER.about},
      ],
    });
  }

  /**
   * Check a site's base URL.
   *
   * :param value: The URL.
   * :return: True for an http or https URL with no query or fragment that ends in "/".
   */
  static isBaseUrl(value) {
    let url;
    try {
      url = new URL(value);
    } catch (error) {
      return false;
    }
    return ["http:", "https:"].includes(url.protocol) && url.href === value && value.endsWith("/")
      && !url.search && !url.hash;
  }

  /**
   * Check the addresses file.
   *
   * :param addresses: The parsed file.
   * :return: The problems, empty when it is valid.
   */
  static validateAddresses(addresses) {
    const errors = [];
    if (addresses === null || typeof addresses !== "object" || Array.isArray(addresses)) {
      return ["the file must hold one JSON object."];
    }
    // "arbiter" is the desk's arbiter address and "desk" the desk's own: tools/gen-shared.mjs
    // checks them, and "shops", where visitors' shops are. "arbiterService" is
    // tools/gen-arbiter-site.mjs's.
    for (const key of Object.keys(addresses)) {
      if (!["about", "use", "desk", "local", "production", "arbiter", "arbiterService", "shops"].includes(key)) {
        errors.push(`unknown field "${key}".`);
      }
    }
    if (!["local", "production"].includes(addresses.use)) {
      errors.push("\"use\" must be \"local\" or \"production\".");
    }
    if (addresses.local === null || typeof addresses.local !== "object" || Array.isArray(addresses.local)) {
      errors.push("\"local\" must map each handle to its site's base URL.");
    } else {
      for (const [handle, url] of Object.entries(addresses.local)) {
        if (!DirectoryGenerator.isBaseUrl(url)) {
          errors.push(`"local.${handle}" must be an http or https base URL ending in "/", such as "http://localhost:8081/".`);
        }
      }
    }
    const pattern = addresses.production;
    if (typeof pattern !== "string" || !pattern.includes("{handle}")
      || !DirectoryGenerator.isBaseUrl(pattern.replace("{handle}", "member")) || !pattern.startsWith("https://")) {
      errors.push("\"production\" must be an https base URL with {handle} in it, such as \"https://{handle}.guildstreet.site/\".");
    }
    return errors;
  }

  /**
   * Write the module the desk imports.
   *
   * :param members: The directory entries.
   * :return: The module's text.
   */
  static moduleText(members) {
    return `// Generated by tools/gen-directory.mjs from members/data/*.json and
// shared/site-addresses.json. Do not edit: change those files and run "npm run build"
// from the repository root.
//
// Guild Street's member directory: who takes which kinds of work, each member's own
// hours for each kind at each size, the least work they take (minHours), their public
// hourly rate, and where each member's own site and agent network are. Every value is public: each member's own
// site shows it too. Members marked sample are invented people; the site says so once, at the foot of the page, and on that member's own page.
export const MEMBERS = ${JSON.stringify(members, null, 2)};
`;
  }
}

// Run only as a script, so tests can import the class.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await DirectoryGenerator.main(process.argv.slice(2));
}
