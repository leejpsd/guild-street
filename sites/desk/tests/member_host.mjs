// A static host for a member's site, for tests and local checks of "Add a member by address":
// it serves one folder with the headers the folder's own vercel.json asks for, as Vercel would
// (the member template's and a moved shop's vercel.json set Access-Control-Allow-Origin: * on
// agent-manifest.json, the network file, member.json and the other public files). The skill's
// serve_site.mjs sends that header only on the agent files, not on member.json, so a page on
// another origin cannot read member.json from it; this host can stand in for a real one.
//
// Usage, from the repository root:
//   node sites/desk/tests/member_host.mjs <site folder> [--port 8087] [--host 127.0.0.1]
//        [--open-as localhost] [--local]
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
   * Make a host.
   *
   * :param root: The site folder.
   * :param options: {drop, redirects, routes, local}: drop, header names to leave out by path
   *   ({"/member.json": ["Access-Control-Allow-Origin"]}); redirects, paths that answer 302 to
   *   another address ({"/agent-manifest.json": "http://..."}); routes, paths a test answers
   *   itself: (request, response) => void; local, allow http where the policy allows https.
   */
  constructor(root, options = {}) {
    this.root = path.resolve(root);
    this.drop = options.drop || {};
    this.redirects = options.redirects || {};
    this.routes = options.routes || {};
    this.local = options.local === true;
    this.requests = [];
    this.server = null;
    this.rules = [];
  }

  /**
   * Read vercel.json's header rules.
   */
  async loadRules() {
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
    console.error("Usage: node sites/desk/tests/member_host.mjs <site folder> [--port 8087] [--host 127.0.0.1] [--open-as localhost] [--local]");
    process.exitCode = 2;
  } else {
    const host = new MemberHost(folder, {local: args.includes("--local")});
    const listenOn = value("--host", "127.0.0.1");
    const port = await host.listen(Number(value("--port", "8087")), listenOn);
    const shown = value("--open-as", listenOn.includes(":") ? `[${listenOn}]` : listenOn);
    console.log(`Serving ${host.root} at http://${shown}:${port}/ with its vercel.json headers. Ctrl+C stops it.`);
    const stop = () => host.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  }
}
