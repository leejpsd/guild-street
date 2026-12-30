// Stand-ins for what the service meets on Vercel, for tests/deploy.test.mjs and the browser run
// (qa/share-link/): a private Blob store, the Runtime Cache, and the CDN with the project's own
// vercel.json in front of the function. They do what Vercel's documents say, at its worst, and
// count what the documents count (https://vercel.com/docs/vercel-blob/usage-and-pricing,
// https://vercel.com/docs/vercel-blob/private-storage, https://vercel.com/docs/caching/cdn-cache,
// read 2026-12-30). What Vercel really does can be seen only there: deploy/README.md lists it.
import { createHash } from "node:crypto";

/**
 * How long Blob's CDN may give the copy from before a write or a removal, in milliseconds.
 */
const LATE = 60 * 1000;

/**
 * The package @vercel/blob, as far as deploy/blob-store.mjs uses it.
 */
export class BlobStandIn {
  /**
   * :param now: () => the time in milliseconds.
   */
  constructor(now) {
    this.now = now;
    this.files = new Map();
    this.copies = new Map();
    this.simple = 0;
    this.advanced = 0;
    this.removed = 0;
    this.down = false;
    this.BlobPreconditionFailedError = class BlobPreconditionFailedError extends Error {};
    this.get = this.get.bind(this);
    this.put = this.put.bind(this);
    this.del = this.del.bind(this);
  }

  /**
   * Refuse everything while the store is said to be down, as over a monthly amount.
   */
  reach() {
    if (this.down) {
      throw new Error("Vercel Blob: This store has been suspended.");
    }
  }

  /**
   * Keep the copy the CDN has of a file as one it may still give for a minute.
   *
   * :param key: The file.
   */
  late(key) {
    const copy = this.copies.get(key);
    if (copy) {
      copy.until = Math.min(copy.until, this.now() + LATE);
    }
  }

  async get(key, options) {
    this.reach();
    if (options.access !== "private") {
      throw new Error("Vercel Blob: Cannot use public access on a private store.");
    }
    const copy = this.copies.get(key);
    let file = options.useCache !== false && copy && copy.until > this.now() ? copy.file : null;
    if (!file) {
      this.simple += 1;
      file = this.files.get(key) || null;
      if (options.useCache !== false && file) {
        this.copies.set(key, {file: file, until: Infinity});
      }
    }
    return file === null ? null : {statusCode: 200, stream: new Blob([file.text]).stream(), blob: {etag: file.etag}};
  }

  async put(key, text, options) {
    this.reach();
    this.advanced += 1;
    const had = this.files.get(key);
    if (options.access !== "private" || options.addRandomSuffix !== false) {
      throw new Error("Vercel Blob: not how this service keeps a file.");
    }
    if (options.ifMatch !== undefined && (!had || had.etag !== options.ifMatch)) {
      throw new this.BlobPreconditionFailedError("Vercel Blob: Precondition failed: ETag mismatch.");
    }
    if (had && options.ifMatch === undefined && !options.allowOverwrite) {
      throw new Error("Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.");
    }
    const file = {text: text, etag: `"${createHash("md5").update(`${text}${this.advanced}`).digest("hex")}"`};
    this.files.set(key, file);
    this.late(key);
    return {etag: file.etag};
  }

  async del(key) {
    this.reach();
    this.removed += 1;
    this.files.delete(key);
    this.late(key);
  }
}

/**
 * The package @vercel/functions, as far as deploy/function.mjs uses it, and the CDN whose copies it
 * drops.
 */
export class CdnStandIn {
  /**
   * :param now: () => the time in milliseconds.
   * :param rules: The project's vercel.json, parsed.
   * :param files: The project's files (deploy/pack.mjs, project()).
   */
  constructor(now, rules, files) {
    this.now = now;
    this.rules = rules;
    this.files = files;
    this.copies = new Map();
    this.recent = new Map();
    this.asked = 0;
    // Without the Runtime Cache: Vercel may empty it at any time.
    this.forgetful = false;
    this.getCache = () => ({
      get: async (key) => {
        const kept = this.recent.get(key);
        return !this.forgetful && kept && kept.until > this.now() ? kept.value : undefined;
      },
      set: async (key, value, {ttl}) => {
        this.recent.set(key, {value: value, until: this.now() + ttl * 1000});
      },
    });
    this.dangerouslyDeleteByTag = async (tag) => {
      for (const [key, copy] of this.copies) {
        if (copy.tag === tag) {
          this.copies.delete(key);
        }
      }
    };
  }

  /**
   * One of vercel.json's sources as Vercel reads it: a whole path; ":name(pattern)" and ":path*"
   * stand for the parts they name.
   *
   * :param source: The source.
   * :return: The RegExp.
   */
  static pattern(source) {
    return new RegExp(`^${source.replace(/\/:[a-z]+\*/g, "(?:/(.*))?").replace(/:[a-z]+\(/g, "(")}$`);
  }

  /**
   * The headers vercel.json gives a path.
   *
   * :param pathname: The path, starting with "/".
   * :return: The headers.
   */
  headersOf(pathname) {
    const headers = {};
    for (const rule of this.rules.headers) {
      if (CdnStandIn.pattern(rule.source).test(pathname)) {
        for (const {key, value} of rule.headers) {
          headers[key] = value;
        }
      }
    }
    return headers;
  }

  /**
   * The file of the project's a path is answered with, before or after its rewrites.
   *
   * :param pathname: The path.
   * :return: Its path in the project, or null: then the function answers.
   */
  fileOf(pathname) {
    if (this.files.has(`public${pathname}`)) {
      return `public${pathname}`;
    }
    const [first] = this.rules.rewrites;
    const found = CdnStandIn.pattern(first.source).exec(pathname);
    const place = found ? `public/runtime/${found[2] || ""}` : "";
    return this.files.has(place) ? place : null;
  }

  /**
   * Answer a request as the project would.
   *
   * :param request: The web Request, with its Host.
   * :param run: The function: async (request) => Response.
   * :return: The Response.
   */
  async answer(request, run) {
    const {pathname, search} = new URL(request.url);
    const reads = request.method === "GET" || request.method === "HEAD";
    const file = reads ? this.fileOf(pathname) : null;
    if (file !== null) {
      const type = {js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", html: "text/html; charset=utf-8", json: "application/json; charset=utf-8", woff2: "font/woff2", txt: "text/plain; charset=utf-8"}[file.split(".").pop()];
      return new Response(request.method === "HEAD" ? null : this.files.get(file), {status: 200, headers: {"Content-Type": type || "application/octet-stream", ...this.headersOf(pathname)}});
    }
    const key = `${request.headers.get("host")}${pathname}${search}`;
    const copy = reads ? this.copies.get(key) : null;
    if (copy && copy.until > this.now()) {
      return new Response(request.method === "HEAD" ? null : copy.body, {status: copy.status, headers: copy.headers});
    }
    this.asked += 1;
    const response = await run(request);
    const headers = new Headers(response.headers);
    const seconds = /max-age=(\d+)/.exec(headers.get("Vercel-CDN-Cache-Control") || "");
    const tag = headers.get("Vercel-Cache-Tag");
    headers.delete("Vercel-CDN-Cache-Control");
    headers.delete("Vercel-Cache-Tag");
    const body = await response.arrayBuffer();
    if (request.method === "GET" && seconds) {
      this.copies.set(key, {status: response.status, headers: headers, body: body, tag: tag, until: this.now() + Number(seconds[1]) * 1000});
    }
    return new Response(body.byteLength ? body : null, {status: response.status, headers: headers});
  }
}
