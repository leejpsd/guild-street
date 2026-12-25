// A static host for a member's site, for tests and local checks of "Add a member by address":
// it serves one folder with the headers the folder's own vercel.json asks for, as Vercel would
// (the member template's and a moved shop's vercel.json set Access-Control-Allow-Origin: * on
// agent-manifest.json, the network file, member.json and the other public files). The skill's
// serve_site.mjs sends that header only on the agent files, not on member.json, so a page on
// another origin cannot read member.json from it; this host can stand in for a real one.
//
// It can also stand in for three other hosts (options.like, --like), each as its documentation
// described it on 2026-12-25; what was read, and where, is on LIKE below. None of them reads
// vercel.json.
//
// Usage, from the repository root:
//   node sites/desk/tests/member_host.mjs <site folder> [--port 8087] [--host 127.0.0.1]
//        [--open-as localhost] [--local] [--like netlify|cloudflare|github|plain]
// It listens on 127.0.0.1 by default, prints the address, and stops with Ctrl+C.
//
// Only vercel.json's "headers" are read, with a source that is an exact path or a pattern in
// brackets, such as "/(.*)". Tests can add changes of their own (MemberHost.start options): headers
// to drop, redirects, slow or broken answers. --local lets the pages' Content-Security-Policy frame
// and call http addresses too: in production every site is https, here every site is http.
import { readFile, realpath, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Serves one site folder with its vercel.json headers.
 */
export class MemberHost {
  /**
   * Content types by extension.
   */
  static TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
  };

  /**
   * The hosts this one can stand in for, besides Vercel (the default):
   * - netlify: a "_headers" file at the top of what is published, headers of its own on no
   *   file, no fallback page: a missing file is 404, with 404.html as its page
   *   (docs.netlify.com/manage/routing/headers, .../redirects/redirect-options). Whether .mjs
   *   gets a script's type is not documented, so here it does not (mjs).
   * - cloudflare: Cloudflare Pages. Access-Control-Allow-Origin: * on every file, a "_headers"
   *   file that overrides the defaults, a ".html" address sent on to the one without it, and
   *   for a missing file the nearest 404.html, or index.html with 200 when there is none
   *   (developers.cloudflare.com/pages/configuration/serving-pages and .../headers).
   * - github: GitHub Pages. Access-Control-Allow-Origin: * on every file (seen on
   *   pages.github.com; not in GitHub's documentation), no header file, 404.html, and names that
   *   start with "." or "_" left out unless there is a .nojekyll
   *   (docs.github.com, "About GitHub Pages and Jekyll", "Creating a GitHub Pages site").
   * - plain: a server that only hands out files, such as python3 -m http.server.
   */
  static LIKE = {
    netlify: {headersFile: true, defaults: {}, mjs: "application/octet-stream"},
    cloudflare: {headersFile: true, defaults: {"Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff"}, mjs: "application/octet-stream", prettyHtml: true, fallback: true},
    github: {headersFile: false, defaults: {"Access-Control-Allow-Origin": "*"}, jekyll: true},
    plain: {headersFile: false, defaults: {}},
  };

  /**
   * Make a host.
   *
   * :param root: The site folder.
   * :param options: {like, drop, redirects, routes, local}: like, a name from LIKE to stand in
   *   for that host in place of Vercel; drop, header names to leave out by path
   *   ({"/member.json": ["Access-Control-Allow-Origin"]}); redirects, paths that answer 302 to
   *   another address ({"/agent-manifest.json": "http://..."}); routes, paths a test answers
   *   itself: (request, response) => void; local, allow http where the policy allows https.
   */
  constructor(root, options = {}) {
    this.root = path.resolve(root);
    this.like = options.like ? MemberHost.LIKE[options.like] : null;
    if (options.like && !this.like) {
      throw new Error(`There is no host called "${options.like}" here. Use one of: ${Object.keys(MemberHost.LIKE).join(", ")}.`);
    }
    this.drop = options.drop || {};
    this.redirects = options.redirects || {};
    this.routes = options.routes || {};
    this.local = options.local === true;
    this.requests = [];
    this.server = null;
    this.rules = [];
  }

  /**
   * Read a "_headers" file as Netlify and Cloudflare Pages do: a line that starts with "/" is a
   * path, where "*" is any text, and the indented "Name: value" lines under it are its headers.
   *
   * :param text: The file's text.
   * :return: [{source, headers: [{key, value}]}].
   */
  static parseHeaders(text) {
    const rules = [];
    for (const line of text.split("\n")) {
      if (!line.trim() || line.trim().startsWith("#")) {
        continue;
      }
      if (/^\S/.test(line)) {
        rules.push({source: line.trim(), headers: []});
        continue;
      }
      const at = line.indexOf(":");
      rules[rules.length - 1].headers.push({key: line.slice(0, at).trim(), value: line.slice(at + 1).trim()});
    }
    return rules;
  }

  /**
   * Read vercel.json's header rules, or the "_headers" file of a host that has one.
   */
  async loadRules() {
    if (this.like) {
      this.rules = [];
      if (this.like.headersFile) {
        try {
          this.rules = MemberHost.parseHeaders(await readFile(path.join(this.root, "_headers"), "utf8"));
        } catch (error) {
          this.rules = [];
        }
      }
      return;
    }
    try {
      const config = JSON.parse(await readFile(path.join(this.root, "vercel.json"), "utf8"));
      this.rules = Array.isArray(config.headers) ? config.headers : [];
    } catch (error) {
      this.rules = [];
    }
  }

  /**
   * The headers vercel.json gives one path.
   *
   * :param urlPath: The path, starting with "/".
   * :return: The headers.
   */
  headersFor(urlPath) {
    if (this.like) {
      return this.likeHeaders(urlPath);
    }
    const headers = {};
    for (const rule of this.rules) {
      if (rule.source.includes("(") ? new RegExp(`^${rule.source}$`).test(urlPath) : rule.source === urlPath) {
        for (const entry of rule.headers || []) {
          headers[entry.key] = this.local && entry.key === "Content-Security-Policy" ? entry.value.replaceAll(" https:", " https: http:") : entry.value;
        }
      }
    }
    for (const name of this.drop[urlPath] || []) {
      delete headers[name];
    }
    return headers;
  }

  /**
   * The headers the host stood in for gives one path: its own, then its "_headers" file's, which
   * take their place. A header the file gives twice is joined with a comma, as both hosts do:
   * two "*" are then "*, *", which no browser takes.
   *
   * :param urlPath: The path, starting with "/".
   * :return: The headers.
   */
  likeHeaders(urlPath) {
    const headers = {...this.like.defaults};
    const given = new Set();
    for (const rule of this.rules) {
      const pattern = rule.source.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
      if (!new RegExp(`^${pattern}$`).test(urlPath)) {
        continue;
      }
      for (const entry of rule.headers) {
        const name = entry.key.toLowerCase();
        const value = this.local && name === "content-security-policy" ? entry.value.replaceAll(" https:", " https: http:") : entry.value;
        const kept = Object.keys(headers).find((key) => key.toLowerCase() === name);
        if (given.has(name)) {
          headers[kept] = `${headers[kept]}, ${value}`;
          continue;
        }
        given.add(name);
        delete headers[kept];
        headers[entry.key] = value;
      }
    }
    for (const name of this.drop[urlPath] || []) {
      delete headers[name];
    }
    return headers;
  }

  /**
   * Find the file the host stood in for answers a path with.
   *
   * :param urlPath: The path, starting with "/".
   * :return: {status, file} with the file null for a plain 404, or {location} for a redirect.
   */
  async likeFile(urlPath) {
    const isFile = async (relative) => {
      try {
        const file = await realpath(path.join(this.root, relative));
        return (file === this.root || file.startsWith(`${this.root}${path.sep}`)) && (await stat(file)).isFile() ? file : null;
      } catch (error) {
        return null;
      }
    };
    const hidden = this.like.jekyll && !(await isFile(".nojekyll")) && urlPath.split("/").some((part) => /^[._]/.test(part));
    const settings = this.like.headersFile && urlPath === "/_headers";
    if (!hidden && !settings) {
      if (this.like.prettyHtml && urlPath.endsWith(".html") && await isFile(urlPath)) {
        return {location: urlPath.replace(/(index)?\.html$/, "")};
      }
      const found = await isFile(urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath)
        || (this.like.prettyHtml ? await isFile(`${urlPath}.html`) : null);
      if (found) {
        return {status: 200, file: found};
      }
      if (!urlPath.endsWith("/") && await isFile(`${urlPath}/index.html`)) {
        return {location: `${urlPath}/`};
      }
    }
    // The nearest 404.html for Cloudflare Pages; the top one for the others.
    const folders = this.like.fallback ? urlPath.split("/").slice(0, -1).map((_, index, all) => all.slice(0, all.length - index).join("/")) : [""];
    for (const folder of folders) {
      const page = await isFile(`${folder}/404.html`);
      if (page) {
        return {status: 404, file: page};
      }
    }
    const index = this.like.fallback ? await isFile("/index.html") : null;
    return index ? {status: 200, file: index} : {status: 404, file: null};
  }

  /**
   * Answer one request as the host stood in for does.
   *
   * :param urlPath: The path.
   * :param request: The request.
   * :param response: The response.
   */
  async handleLike(urlPath, request, response) {
    const answer = await this.likeFile(urlPath);
    const headers = this.headersFor(urlPath);
    if (answer.location) {
      response.writeHead(308, {...headers, "Location": answer.location});
      response.end();
      return;
    }
    const extension = answer.file ? path.extname(answer.file).toLowerCase() : ".txt";
    const type = extension === ".mjs" && this.like.mjs ? this.like.mjs : MemberHost.TYPES[extension] || "application/octet-stream";
    const own = Object.keys(headers).some((key) => key.toLowerCase() === "content-type") && answer.status === 200 ? {} : {"Content-Type": type};
    const body = answer.file ? await readFile(answer.file) : Buffer.from("Not found");
    response.writeHead(answer.status, {...headers, ...own, "Content-Length": body.length});
    response.end(request.method === "HEAD" ? "" : body);
  }

  /**
   * Answer one request.
   *
   * :param request: The request.
   * :param response: The response.
   */
  async handle(request, response) {
    const urlPath = decodeURIComponent(new URL(request.url, "http://host").pathname);
    this.requests.push({method: request.method, path: urlPath, origin: request.headers.origin || null, cookie: request.headers.cookie !== undefined, authorization: request.headers.authorization !== undefined, referer: request.headers.referer || null});
    if (this.routes[urlPath]) {
      this.routes[urlPath](request, response);
      return;
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, {"Allow": "GET, HEAD"});
      response.end();
      return;
    }
    if (this.redirects[urlPath]) {
      response.writeHead(302, {...this.headersFor(urlPath), "Location": this.redirects[urlPath]});
      response.end();
      return;
    }
    if (this.like) {
      await this.handleLike(urlPath, request, response);
      return;
    }
    let file = path.join(this.root, urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath);
    try {
      file = await realpath(file);
      if (!(file === this.root || file.startsWith(`${this.root}${path.sep}`)) || !(await stat(file)).isFile()) {
        throw new Error("outside");
      }
    } catch (error) {
      response.writeHead(404, {"Content-Type": "text/plain; charset=utf-8", ...this.headersFor(urlPath)});
      response.end("Not found");
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, {
      "Content-Type": MemberHost.TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": body.length,
      ...this.headersFor(urlPath),
    });
    response.end(request.method === "HEAD" ? "" : body);
  }

  /**
   * Start listening.
   *
   * :param port: The port, or 0 for a free one.
   * :param host: The address to listen on.
   * :return: The port.
   */
  async listen(port = 0, host = "127.0.0.1") {
    // The folder as the file system names it (on macOS the temporary folder is a link), so a
    // file's real path can be compared with it.
    this.root = await realpath(this.root);
    await this.loadRules();
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((error) => {
        response.writeHead(500);
        response.end(String(error.message || error));
      });
    });
    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, host, resolve);
    });
    return this.server.address().port;
  }

  /**
   * Stop listening.
   *
   * :return: A promise that resolves when closed.
   */
  close() {
    if (!this.server) {
      return Promise.resolve();
    }
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (name, fallback) => {
    const at = args.indexOf(name);
    return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
  };
  const folder = args.find((arg, index) => !arg.startsWith("--") && (index === 0 || !args[index - 1].startsWith("--")));
  if (!folder) {
    console.error("Usage: node sites/desk/tests/member_host.mjs <site folder> [--port 8087] [--host 127.0.0.1] [--open-as localhost] [--local] [--like netlify|cloudflare|github|plain]");
    process.exitCode = 2;
  } else {
    const host = new MemberHost(folder, {local: args.includes("--local"), like: value("--like", "")});
    const listenOn = value("--host", "127.0.0.1");
    const port = await host.listen(Number(value("--port", "8087")), listenOn);
    const shown = value("--open-as", listenOn.includes(":") ? `[${listenOn}]` : listenOn);
    console.log(`Serving ${host.root} at http://${shown}:${port}/ ${value("--like", "") ? `as ${value("--like", "")} would` : "with its vercel.json headers"}. Ctrl+C stops it.`);
    const stop = () => host.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  }
}
