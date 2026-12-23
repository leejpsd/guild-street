// The web the runtime sees in this process. The desk and the four members' sites are served
// from their folders at their local addresses (shared/site-addresses.json), without a
// server: fetch() reads the files, as a browser would get them from `npm run serve:*`.
// Requests to the router go to the real fetch, or to the dry-run router. Every other
// address is refused, so no agent can reach a site nobody listed, and nothing else leaves
// the machine.
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { ROOT, readJson } from "./config.mjs";

/**
 * The local sites and the fetch stand-in.
 */
export class LocalWeb {
  /**
   * The desk's address, as `npm run serve:desk` opens it.
   */
  static DESK = "http://127.0.0.1:8080";

  /**
   * Content types by file extension.
   */
  static TYPES = {
    ".json": "application/json",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".html": "text/html",
    ".css": "text/css",
  };

  /**
   * Make the stand-in.
   *
   * :param options: {routerOrigin, router}: the router's origin, and a function
   *   (url, init) => Response that answers it, or null for the real fetch.
   */
  constructor(options) {
    this.realFetch = globalThis.fetch;
    this.routerOrigin = options.routerOrigin;
    this.router = options.router || null;
    this.callTimeoutMs = options.callTimeoutMs;
    // origin -> folder on disk
    this.sites = new Map();
    // Every address refused, for the report.
    this.refused = [];
    this.served = 0;
  }

  /**
   * Read the members' local addresses and map each origin to its folder.
   *
   * :return: The members: [{handle, siteUrl, base, folder}].
   */
  async load() {
    this.sites.set(LocalWeb.DESK, join(ROOT, "sites", "desk"));
    const addresses = await readJson("shared/site-addresses.json");
    const members = [];
    for (const [handle, siteUrl] of Object.entries(addresses.local)) {
      const base = siteUrl.replace(/\/$/, "");
      const folder = join(ROOT, "sites", "members", handle);
      this.sites.set(new URL(siteUrl).origin, folder);
      members.push({handle: handle, siteUrl: siteUrl, base: base, folder: folder});
    }
    this.members = members;
    return members;
  }

  /**
   * Put the stand-in in place of the global fetch.
   */
  install() {
    globalThis.fetch = this.fetch.bind(this);
  }

  /**
   * Fetch as the runtime does: a local site's file, the router, or a refusal.
   *
   * :param input: A URL or Request.
   * :param init: The request options.
   * :return: A Response.
   */
  async fetch(input, init = {}) {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (this.sites.has(url.origin)) {
      return this.file(url);
    }
    if (url.origin === this.routerOrigin) {
      // The runtime's model call has no time limit of its own outside a steered turn.
      // Give each call one, so a stuck call ends as an error instead of hanging a run.
      const options = {...init};
      if (!options.signal) {
        options.signal = AbortSignal.timeout(this.callTimeoutMs);
      }
      return this.router ? this.router(url, options) : this.realFetch(url, options);
    }
    this.refused.push(url.origin);
    throw new TypeError(`fetch failed: T6 contacts only the local sites and the router, not ${url.origin}.`);
  }

  /**
   * Serve one file of a local site.
   *
   * :param url: The file's URL.
   * :return: The file, or 404.
   */
  async file(url) {
    const folder = this.sites.get(url.origin);
    let path = normalize(join(folder, decodeURIComponent(url.pathname)));
    if (path !== folder && !path.startsWith(folder + sep)) {
      return new Response("Not found", {status: 404});
    }
    try {
      if ((await stat(path)).isDirectory()) {
        path = join(path, "index.html");
      }
      const body = await readFile(path);
      this.served += 1;
      return new Response(body, {
        status: 200,
        headers: {"content-type": LocalWeb.TYPES[extname(path)] || "application/octet-stream"},
      });
    } catch {
      return new Response("Not found", {status: 404});
    }
  }
}
