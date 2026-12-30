// Add a member by address: read another site's agent-manifest.json and member.json, and check
// them with the generator's own checks (js/member-data.js, the desk's copy of
// shared/member-data.mjs), before the board lists that member (js/add-member.js).
//
// What it reads is untrusted: anyone can host a page. So:
// - Only https, and http only for localhost, 127.0.0.1 or [::1] while this page is on one of
//   those too (local development). On a public page, no address on this computer or a private
//   network, and no port other than https's own: Tally House reads members' sites the same way
//   (services/arbiter/src/address-guard.mjs), and a member it cannot read cannot be settled.
// - GET only, with no cookies or credentials and no referrer, at most 64 KB a file (what
//   Tally House reads of one file) and 8 seconds a file. Redirects are followed, and the
//   address where agent-manifest.json ends up is the member's site: it is checked like the
//   typed one, shown, and used for every later read, so nothing reads the typed address again.
// - The values are data, never markup: the board writes them with textContent, and the
//   generator's checks refuse markup, braces and line breaks in every text.
// Each failure says which of these it is (kind) and, in plain words, what to do next.
// No page code: tests give it a fetch of their own.
import { Directory } from "./directory.js";
import { MemberData } from "./member-data.js";
import { MemberRules } from "./member-rules.js";
import { ShopData } from "./shop-data.js";
import { SHOP_KINDS } from "./shop-kinds.js";
import { TeamOptions } from "./team-options.js";
import { MoreTries } from "../runtime/more-tries.js";

/**
 * Reads and checks a member's site by its address.
 */
export class MemberAddress {
  /**
   * The most bytes read of one file: what Tally House reads of one (guarded-fetch.mjs).
   */
  static MAX_BYTES = 65536;

  /**
   * How long one file may take, headers and body, in milliseconds: a first try of three
   * seconds, and a second one with the rest when nothing came of the first (readFile()).
   */
  static TIMEOUT_MS = 8000;

  /**
   * The longest address the field takes.
   */
  static MAX_INPUT = 300;

  /**
   * The host names that may use http, and only while this page is on one of them.
   */
  static LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

  /**
   * The tag a Guild Street member's network carries in its agent-manifest.json.
   */
  static TAG = "guild-member";

  /**
   * The reads the board makes through a member's bridge (js/member-round.js).
   */
  static READS = ["get_profile", "quote_work"];

  /**
   * The generator's checks, with the member template's rules. A visitor's shop may name, under
   * "alsoTakes", work of the kinds only shops take (shared/shop-kinds.json).
   */
  static CHECK = new MemberData(MemberRules, {alsoTakes: SHOP_KINDS.map((kind) => kind.id)});

  /**
   * Every kind of failure, for tests and the page: what could not be done.
   */
  static KINDS = ["address", "duplicate", "clash", "full", "unreachable", "blocked", "not-member", "invalid", "no-work", "too-large", "timeout"];

  /**
   * Make a failure.
   *
   * :param kind: One of KINDS.
   * :param reason: What went wrong and what to do, in plain words.
   * :param more: Other fields, such as {fields} for a failed check.
   * :return: {ok: false, kind, reason, ...more}.
   */
  static failure(kind, reason, more = {}) {
    return {ok: false, kind: kind, reason: reason, ...more};
  }

  /**
   * Say whether this page runs on this computer, where http is allowed for a site on it too.
   *
   * :param pageUrl: This page's address.
   * :return: True on localhost, 127.0.0.1 or [::1].
   */
  static isLocalPage(pageUrl) {
    try {
      return MemberAddress.LOOPBACK.includes(new URL(pageUrl).hostname);
    } catch (error) {
      return false;
    }
  }

  /**
   * Say whether a host name is this computer or a private network, by its name or its
   * numbers: localhost, loopback, private, link-local, shared and reserved IPv4 ranges, and
   * the same in IPv6 (unique-local, link-local, IPv4-mapped). A name is checked again where
   * it resolves by Tally House itself.
   *
   * :param hostname: The URL's hostname, IPv6 in brackets.
   * :return: True when it is.
   */
  static isPrivateHost(hostname) {
    const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost")) {
      return true;
    }
    const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (v4) {
      const a = Number(v4[1]);
      const b = Number(v4[2]);
      return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    }
    if (host.includes(":")) {
      return host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host)
        || host.startsWith("::ffff:") || host.startsWith("ff");
    }
    return false;
  }

  /**
   * Check an address against the rules this page reads by: https; http only for this
   * computer while this page is on it too; on a public page, nothing on this computer or a
   * private network and no port of its own; no user name or password; not this page's site.
   *
   * :param url: The parsed address.
   * :param pageUrl: This page's address.
   * :return: null when it may be read, or a failure of kind "address".
   */
  static checkUrl(url, pageUrl) {
    const local = MemberAddress.isLocalPage(pageUrl);
    if (url.username || url.password) {
      return MemberAddress.failure("address", "Leave the user name and password out of the address.");
    }
    if (url.protocol === "http:") {
      if (!(local && MemberAddress.LOOPBACK.includes(url.hostname))) {
        return MemberAddress.failure("address", local
          ? "Use the site's https:// address. Only a site on this computer (localhost, 127.0.0.1 or [::1]) may use http://."
          : "Use the site's https:// address.");
      }
    } else if (url.protocol !== "https:") {
      return MemberAddress.failure("address", "Use the site's https:// address.");
    }
    if (!local) {
      if (MemberAddress.isPrivateHost(url.hostname)) {
        return MemberAddress.failure("address", "That address is on this computer or a private network. Tally House reads members' sites from the internet, so use the site's public https:// address.");
      }
      if (url.port) {
        return MemberAddress.failure("address", "Use the address without a port number: Tally House reads members' sites only on the standard https port.");
      }
    }
    try {
      if (url.origin === new URL(pageUrl).origin) {
        return MemberAddress.failure("address", "That is this page's own site, not a member's.");
      }
    } catch (error) {
      // No page address to compare with.
    }
    return null;
  }

  /**
   * Turn what the visitor typed into the member's site: the folder that holds
   * agent-manifest.json and member.json, ending in "/". "noor.example" reads as
   * https://noor.example/. A path that names a file ("index.html", "member.json") or a
   * network ("noor_agent") means its folder, as the runtime reads a network's address; any
   * other last part is a folder.
   *
   * :param text: What the visitor typed.
   * :param pageUrl: This page's address.
   * :return: {ok: true, site} or a failure of kind "address".
   */
  static normalize(text, pageUrl) {
    const typed = typeof text === "string" ? text.trim() : "";
    if (!typed) {
      return MemberAddress.failure("address", "Paste the address of the member's site first.");
    }
    if (typed.length > MemberAddress.MAX_INPUT) {
      return MemberAddress.failure("address", `That address is over ${MemberAddress.MAX_INPUT} characters. Paste the address of the member's site.`);
    }
    const notAddress = MemberAddress.failure("address", "That is not a web address. Paste the address of the member's site, such as https://noor-shop.vercel.app/.");
    if (/\s/.test(typed)) {
      return notAddress;
    }
    let url;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    } catch (error) {
      return notAddress;
    }
    if (!url.hostname) {
      return notAddress;
    }
    const refused = MemberAddress.checkUrl(url, pageUrl);
    if (refused) {
      return refused;
    }
    url.search = "";
    url.hash = "";
    const path = url.pathname;
    const last = path.slice(path.lastIndexOf("/") + 1);
    let folder = path;
    if (!path.endsWith("/")) {
      folder = last.includes(".") || /_agent$/.test(last) ? path.slice(0, path.length - last.length) : `${path}/`;
    }
    return {ok: true, site: `${url.origin}${folder}`};
  }

  /**
   * Say whether the board already has this site, or cannot take another member.
   *
   * :param site: The site's address, ending in "/".
   * :return: A failure of kind "duplicate" or "full", or null.
   */
  static siteTaken(site) {
    const member = Directory.MEMBERS.find((entry) => entry.siteUrl === site);
    if (member) {
      return MemberAddress.failure("duplicate", `${member.name} is already on the street, at ${Directory.addressText(member.siteUrl)}.`, {handle: member.handle});
    }
    const added = Directory.added.find((entry) => entry.siteUrl === site);
    if (added) {
      return MemberAddress.failure("duplicate", `You already added ${added.name} from this address. To read their site again, remove them first.`, {handle: added.handle});
    }
    if (Directory.added.length >= Directory.MAX_ADDED) {
      return MemberAddress.failure("full", `You can add up to ${Directory.MAX_ADDED} members by address. Remove one first.`);
    }
    return null;
  }

  /**
   * Say whether a member's handle can go on the board: not one the board keeps for its own
   * use, and not a handle another member on it already has (Tally House tells the members of
   * one team apart by handle, and so does the board).
   *
   * :param data: The member's checked data.
   * :return: A failure of kind "clash", or null.
   */
  static handleTaken(data) {
    const handle = data.handle;
    if (handle === Directory.YOURS || ShopData.RESERVED.includes(handle)) {
      return MemberAddress.failure("clash", `This site's member has the handle "${handle}", which Guild Street keeps for its own use, so this board can't list them.`);
    }
    const added = Directory.added.find((entry) => entry.handle === handle);
    const other = Directory.MEMBERS.find((entry) => entry.handle === handle) || added;
    if (other) {
      const again = "its owner can open the shop on Guild Street again and download it again: a new shop gets a handle of its own.";
      const fix = added ? `If this is the same shop at a new address, remove the other one first. If not, ${again}` : `I${again.slice(1)}`;
      return MemberAddress.failure("clash", `This site's member has the handle "${handle}", the same as ${other.name} (${Directory.addressText(other.siteUrl)}). Two members on one board can't share a handle: Tally House tells them apart by it. ${fix}`);
    }
    return null;
  }

  /**
   * Name the work a shop takes that this board has none of.
   *
   * :param data: The member's checked data.
   * :return: Such as "product planning", or "" when it names none.
   */
  static alsoTakes(data) {
    return TeamOptions.listText((data.alsoTakes || []).map((item) => ShopData.kind(item.id).label.toLowerCase()));
  }

  /**
   * The file's name and host, for the messages.
   *
   * :param url: The file's address.
   * :return: {host, file}.
   */
  static where(url) {
    const parsed = new URL(url);
    return {host: parsed.host, file: parsed.pathname.slice(parsed.pathname.lastIndexOf("/") + 1)};
  }

  /**
   * Read a response's body, at most max bytes.
   *
   * :param response: The response.
   * :param max: The most bytes.
   * :return: The bytes, or null when there are more.
   */
  static async body(response, max) {
    const declared = Number(response.headers && typeof response.headers.get === "function" ? response.headers.get("content-length") : NaN);
    if (Number.isFinite(declared) && declared > max) {
      try {
        await response.body.cancel();
      } catch (error) {
        // Nothing more to read.
      }
      return null;
    }
    if (!response.body || typeof response.body.getReader !== "function") {
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length > max ? null : bytes;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > max) {
        try {
          await reader.cancel();
        } catch (error) {
          // Nothing more to read.
        }
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.byteLength;
    }
    return bytes;
  }

  /**
   * Find out why a read failed before any answer: ask again without reading the answer
   * (mode "no-cors", which the browser never blocks for being another site's). An answer
   * then means the site is there and the browser blocked the read; none means it could not
   * be reached.
   *
   * :param fetcher: The fetch function.
   * :param url: The file's address.
   * :param timeoutMs: The most time to wait.
   * :return: True when the site answered.
   */
  static async answers(fetcher, url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 5000));
    try {
      const response = await fetcher(url, {method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store", redirect: "follow", referrerPolicy: "no-referrer", signal: controller.signal});
      try {
        if (response.body && typeof response.body.cancel === "function") {
          await response.body.cancel();
        }
      } catch (error) {
        // Nothing to read.
      }
      return true;
    } catch (error) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Read one JSON file from another site (readOnce()), and once more within the same time when
   * the first request got no answer or the site's server failed.
   *
   * :param url: The file's address.
   * :param options: {fetch, timeoutMs, maxBytes}.
   * :return: What the last read gave.
   */
  static async readFile(url, options = {}) {
    const total = options.timeoutMs || MemberAddress.TIMEOUT_MS;
    const first = Math.min(MoreTries.FIRST_MS, total / 2);
    const read = await MemberAddress.readOnce(url, {...options, timeoutMs: first});
    if (["timeout", "unreachable"].includes(read.kind) || read.status >= 500) {
      return MemberAddress.readOnce(url, {...options, timeoutMs: total - first});
    }
    return read;
  }

  /**
   * Read one JSON file from another site: GET, no cookies, credentials or referrer, redirects
   * followed, within the size and time limits.
   *
   * :param url: The file's address.
   * :param options: {fetch, timeoutMs, maxBytes}.
   * :return: {ok: true, json, finalUrl}, or {ok: false, kind, status}: kind "missing" (404 or
   *   410), "status" (another answer that is not 2xx), "unreachable", "blocked", "timeout",
   *   "too-large" or "not-json".
   */
  static async readOnce(url, options = {}) {
    const fetcher = options.fetch || ((address, init) => globalThis.fetch(address, init));
    const timeoutMs = options.timeoutMs || MemberAddress.TIMEOUT_MS;
    const max = options.maxBytes || MemberAddress.MAX_BYTES;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetcher(url, {method: "GET", credentials: "omit", cache: "no-store", redirect: "follow", referrerPolicy: "no-referrer", signal: controller.signal});
      } catch (error) {
        if (controller.signal.aborted) {
          return {ok: false, kind: "timeout"};
        }
        return {ok: false, kind: await MemberAddress.answers(fetcher, url, timeoutMs) ? "blocked" : "unreachable"};
      }
      if (response.status < 200 || response.status > 299) {
        // The answer is not read: let it go.
        try {
          if (response.body && typeof response.body.cancel === "function") {
            await response.body.cancel();
          }
        } catch (error) {
          // Nothing to read.
        }
        return {ok: false, kind: response.status === 404 || response.status === 410 ? "missing" : "status", status: response.status};
      }
      let bytes;
      try {
        bytes = await MemberAddress.body(response, max);
      } catch (error) {
        return {ok: false, kind: controller.signal.aborted ? "timeout" : "unreachable"};
      }
      if (bytes === null) {
        return {ok: false, kind: "too-large"};
      }
      let json;
      try {
        json = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
      } catch (error) {
        return {ok: false, kind: "not-json"};
      }
      return {ok: true, json: json, finalUrl: response.url || url};
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Say in plain words why a file could not be read, and what to do next.
   *
   * :param read: readFile()'s failure.
   * :param url: The file's address.
   * :param site: The member's site as shown.
   * :return: A failure.
   */
  static explain(read, url, site) {
    const {host, file} = MemberAddress.where(url);
    const seconds = Math.round(MemberAddress.TIMEOUT_MS / 1000);
    switch (read.kind) {
      case "missing":
        return file === "agent-manifest.json"
          ? MemberAddress.failure("not-member", `${site} has no agent-manifest.json, so it is not an agent site. Paste the address of the member's own page.`)
          : MemberAddress.failure("not-member", `${site} is an agent site with no member.json, so it is not a Guild Street member's site.`);
      case "not-json":
        return MemberAddress.failure("not-member", `${site}'s ${file} is not JSON, so it is not a Guild Street member's site.`);
      case "status":
        return MemberAddress.failure("unreachable", `${host} answered HTTP ${read.status} for ${file}. Try again later, or check the address.`);
      case "blocked":
        // D6 (pre-deploy QA 12/17): a page can't tell these two apart. A missing file's 404
        // seldom carries the header that lets other sites read it, so the browser hides it
        // exactly as it hides a file the site keeps to itself, or a sign-in page in its place.
        // The fix named is the moved shop's (js/shop-move.js): the others' is their maker's.
        return MemberAddress.failure("blocked", `Your browser could not read ${file} from ${host}: it is not at that address, the site asks visitors to sign in, or the host keeps its files from other sites. For a moved shop, put its _headers file (Netlify, Cloudflare Pages) or vercel.json (Vercel) next to index.html at the top of the site, and open the address in a private window to check that no one has to sign in.`);
      case "timeout":
        return MemberAddress.failure("timeout", `${host} did not send ${file} within ${seconds} seconds. Try again, or check the address.`);
      case "too-large":
        return MemberAddress.failure("too-large", `${host}'s ${file} is over ${MemberAddress.MAX_BYTES / 1024} KB, more than this page reads of one file. A member's file is far smaller: check the address.`);
      default:
        return MemberAddress.failure("unreachable", `Could not reach ${host}: the site is down, or the address is wrong. Check it and try again.`);
    }
  }

  /**
   * The networks a manifest lists as a Guild Street member's.
   *
   * :param manifest: The parsed agent-manifest.json.
   * :return: Their names, or null when it is not a manifest this page can read.
   */
  static memberNetworks(manifest) {
    if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest) || !Array.isArray(manifest.networks)) {
      return null;
    }
    return manifest.networks
      .filter((entry) => entry && typeof entry.name === "string" && Array.isArray(entry.tags) && entry.tags.includes(MemberAddress.TAG))
      .map((entry) => entry.name);
  }

  /**
   * Say whether a manifest shares the reads the board makes through a bridge.
   *
   * :param manifest: The parsed agent-manifest.json.
   * :return: True when it does.
   */
  static sharesReads(manifest) {
    const actions = manifest.actions;
    return Boolean(actions && typeof actions === "object" && actions.version === 1 && typeof actions.bridge === "string" && actions.bridge
      && Array.isArray(actions.agentTools) && MemberAddress.READS.every((name) => actions.agentTools.includes(name)));
  }

  /**
   * D6 (pre-deploy QA 12/17): an address with a path whose agent-manifest.json the browser
   * could not read (no such file there, or one the site keeps to itself): when the site's own
   * root has an agent-manifest.json naming a member's network, the path was the wrong one, and
   * the visitor is told where the member's files are. One more read, of the same site.
   *
   * :param site: The typed address's folder.
   * :param typedText: The typed address as shown.
   * :param options: readFile()'s options.
   * :return: A failure that names the root, or null.
   */
  static async atRoot(site, typedText, options) {
    let root;
    try {
      root = new URL("/", site).href;
    } catch (error) {
      return null;
    }
    if (root === site) {
      return null;
    }
    const read = await MemberAddress.readFile(new URL("agent-manifest.json", root).href, options);
    const networks = read.ok ? MemberAddress.memberNetworks(read.json) : null;
    if (!networks || !networks.length) {
      return null;
    }
    const rootText = Directory.addressText(root);
    // the root's member may be on the street already: say so, instead of offering it
    const taken = MemberAddress.siteTaken(root);
    if (taken && taken.kind === "duplicate") {
      return MemberAddress.failure(taken.kind, `${typedText} has no agent-manifest.json this page can read. ${taken.reason}`, taken.handle ? {handle: taken.handle} : {});
    }
    return MemberAddress.failure("not-member", `${typedText} has no agent-manifest.json this page can read, but ${rootText} has a Guild Street member's. If that is the member's site, paste ${rootText}.`);
  }

  /**
   * Read a member's site by its address and check it as the generator checks a member:
   * agent-manifest.json names a network tagged guild-member and shares the board's reads
   * through a bridge; member.json passes the generator's checks; its network is
   * <handle>_agent; and the board has no member at that address or with that handle.
   *
   * :param text: What the visitor typed.
   * :param options: {pageUrl, fetch, timeoutMs, maxBytes}.
   * :return: {ok: true, site, networkUrl, data, entry, typed, moved}: the site's address
   *   (where agent-manifest.json ended up), its network's address, the checked data, its
   *   directory entry (Directory.addedFrom()), the address as typed and whether the typed
   *   one moved; or a failure with kind and reason ({fields} for a failed check).
   */
  static async read(text, options = {}) {
    const pageUrl = options.pageUrl || "";
    const address = MemberAddress.normalize(text, pageUrl);
    if (!address.ok) {
      return address;
    }
    const taken = MemberAddress.siteTaken(address.site);
    if (taken) {
      return taken;
    }
    const typedText = Directory.addressText(address.site);
    const manifestUrl = new URL("agent-manifest.json", address.site).href;
    const manifestRead = await MemberAddress.readFile(manifestUrl, options);
    if (!manifestRead.ok) {
      return (manifestRead.kind === "blocked" && await MemberAddress.atRoot(address.site, typedText, options))
        || MemberAddress.explain(manifestRead, manifestUrl, typedText);
    }
    // Where the file ended up is the member's site from here on.
    let final;
    try {
      final = new URL(manifestRead.finalUrl);
    } catch (error) {
      final = new URL(manifestUrl);
    }
    final.search = "";
    final.hash = "";
    if (!final.pathname.endsWith("/agent-manifest.json")) {
      return MemberAddress.failure("not-member", `${typedText} sends this page on to ${final.href}, not to an agent-manifest.json, so it is not a Guild Street member's site.`);
    }
    const refused = MemberAddress.checkUrl(final, pageUrl);
    if (refused) {
      return MemberAddress.failure("address", `${typedText} sends this page on to ${final.origin}. ${refused.reason}`);
    }
    const site = new URL("./", final).href;
    const siteText = Directory.addressText(site);
    if (site !== address.site) {
      const moved = MemberAddress.siteTaken(site);
      if (moved) {
        return moved;
      }
    }
    const manifest = manifestRead.json;
    const networks = MemberAddress.memberNetworks(manifest);
    if (networks === null) {
      return MemberAddress.failure("not-member", `${siteText} has an agent-manifest.json this page cannot read as one, so it is not a Guild Street member's site.`);
    }
    if (!networks.length) {
      return MemberAddress.failure("not-member", `${siteText} is an agent site, but not a Guild Street member's: its agent-manifest.json names no network tagged "${MemberAddress.TAG}".`);
    }
    const memberUrl = new URL("member.json", site).href;
    const memberRead = await MemberAddress.readFile(memberUrl, options);
    if (!memberRead.ok) {
      return MemberAddress.explain(memberRead, memberUrl, siteText);
    }
    if (memberRead.finalUrl !== memberUrl) {
      return MemberAddress.failure("invalid", `${siteText} sends member.json on to another address. A member's files must be in one folder, where Tally House reads them.`, {fields: ["member.json"]});
    }
    const data = memberRead.json;
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return MemberAddress.failure("not-member", `${siteText} has a member.json that is not a member's data, so it is not a Guild Street member's site.`);
    }
    const problems = MemberAddress.CHECK.problems(data, typeof data.handle === "string" ? data.handle : "");
    if (problems.length) {
      // The first problem in full, then the other fields it names, at most three.
      const others = [...new Set(problems.slice(1).map((problem) => problem.field).filter((field) => field && field !== problems[0].field))];
      const shown = others.slice(0, 3).map((field) => `"${field}"`);
      const more = others.length > 3 ? ` and ${others.length - 3} more` : "";
      const also = shown.length ? ` Also check ${shown.join(", ")}${more}.` : "";
      return MemberAddress.failure("invalid", `${siteText}'s member.json does not pass Guild Street's member check: ${problems[0].text}${also}`, {fields: problems.map((problem) => problem.field)});
    }
    const network = `${data.handle}_agent`;
    if (!networks.includes(network)) {
      return MemberAddress.failure("invalid", `${siteText}'s agent-manifest.json has no ${MemberAddress.TAG} network named ${network}, the one for the member in its member.json.`, {fields: ["networks"]});
    }
    if (!MemberAddress.sharesReads(manifest)) {
      return MemberAddress.failure("invalid", `${siteText}'s agent-manifest.json shares no bridge for ${MemberAddress.READS.join(" and ")}, so this page could not check its answers.`, {fields: ["actions"]});
    }
    const clash = MemberAddress.handleTaken(data);
    if (clash) {
      return clash;
    }
    if (!data.packages.length) {
      return MemberAddress.failure("no-work", `Found ${data.name} at ${siteText}. They take ${MemberAddress.alsoTakes(data)} only, and this board has no such work, so they can't be asked here. Ask them on their own page.`);
    }
    const entry = Directory.addedFrom(data, site);
    return {
      ok: true,
      site: site,
      networkUrl: entry.networkUrl,
      data: data,
      entry: entry,
      typed: address.site,
      moved: site !== address.site,
    };
  }
}
