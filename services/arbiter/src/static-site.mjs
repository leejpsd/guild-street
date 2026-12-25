// Serve the arbiter's own agentic site (sites/arbiter/) from the API's origin, so the
// issuer, the rules, the settle window and the seal tool are at the address receipts name
// (planning/arbiter-service-design.md, 7.3, "one origin"). Node only.
//
// The headers are the ones tools/agentify/references/bundle_and_hosting.md ("Static
// hosting") asks a host to send, as the skill's own serve_site.mjs sends them:
//   - Access-Control-Allow-Origin: * on the public bundle files only: agent-manifest.json,
//     each network file the manifest names, links.json, agent-mcp.json, the two
//     .well-known files and the site's .well-known/agent-phonebook.json, so other agent
//     sites, directories and check_partner.mjs can read them;
//   - runtime/sandbox-worker.js with its Content-Security-Policy, and every other file with
//     the pages' own (page-policy.mjs): only this site's script files run;
//   - nothing that blocks framing (no X-Frame-Options, no frame-ancestors), so other sites
//     can load bridge/action-bridge.html in a hidden frame.
// And for a public host:
//   - registered-origins.json with Cache-Control: no-store, so a team added to it can open
//     the settle window as soon as the file is uploaded;
//   - every other file with Cache-Control: no-cache and an ETag, so a browser revalidates
//     and a new deploy shows at once, without sending unchanged files again;
//   - X-Content-Type-Options: nosniff.
// It refuses paths outside the folder (also through links), and dot files and folders
// except .well-known/.
import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { PAGE_POLICY, policyWithInlineScripts } from "./page-policy.mjs";

/**
 * The policy for the coded-tool worker, from "Static hosting" in bundle_and_hosting.md.
 */
export const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * Pages that keep their script inside them, served with that script's hash in the policy
 * (policyWithInlineScripts()). The buyer example is one file to copy to another site, so its
 * script stays in it; the hash is worked out from the file as it is served, so a new build needs
 * no list kept by hand. Any other page's inline script does not run.
 */
export const INLINE_SCRIPT_PAGES = new Set(["/examples/buyer.html"]);

/**
 * Files served with Cache-Control: no-store.
 */
export const NO_STORE_PATHS = new Set(["/registered-origins.json"]);

/**
 * Content types by file extension. Other files are sent as application/octet-stream.
 */
export const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

/**
 * Serves one site folder's files with the headers above.
 */
export class StaticSite {
  /**
   * Open a site folder.
   *
   * :param folder: The folder, such as sites/arbiter.
   * :return: The StaticSite.
   * :raises Error: When the folder does not exist or has no index.html.
   */
  static async open(folder) {
    const root = await realpath(folder);
    await stat(path.join(root, "index.html"));
    return new StaticSite(root);
  }

  /**
   * :param root: The folder's real path.
   */
  constructor(root) {
    this.root = root;
  }

  /**
   * Say whether a path is the folder or inside it.
   *
   * :param target: An absolute path.
   * :return: True when inside.
   */
  inside(target) {
    return target === this.root || target.startsWith(`${this.root}${path.sep}`);
  }

  /**
   * Turn a URL path into a file inside the folder.
   *
   * :param urlPath: The URL path, not decoded.
   * :return: {file} inside the folder, or {status} 400 or 403.
   */
  async resolve(urlPath) {
    let decoded;
    try {
      decoded = decodeURIComponent(urlPath);
    } catch (error) {
      return {status: 400};
    }
    if (decoded.includes("\0") || decoded.includes("\\")) {
      return {status: 403};
    }
    const segments = decoded.split("/").filter((segment) => segment !== "");
    for (const [index, segment] of segments.entries()) {
      if (segment === "..") {
        return {status: 403};
      }
      if (segment.startsWith(".") && !(index === 0 && segment === ".well-known")) {
        return {status: 403};
      }
    }
    const target = path.resolve(this.root, ...segments);
    if (!this.inside(target)) {
      return {status: 403};
    }
    try {
      const real = await realpath(target);
      return this.inside(real) ? {file: real} : {status: 403};
    } catch (error) {
      return {file: target};
    }
  }

  /**
   * List the URL paths of the public bundle files, from the site's manifest. It reads the
   * manifest each time, so a new deploy needs no restart.
   *
   * :return: A set of URL paths.
   */
  async publicPaths() {
    const paths = new Set(["/agent-manifest.json", "/links.json", "/agent-mcp.json", "/.well-known/agent-phonebook.json"]);
    let manifest = null;
    try {
      manifest = JSON.parse(await readFile(path.join(this.root, "agent-manifest.json"), "utf8"));
    } catch (error) {
      return paths;
    }
    for (const entry of Array.isArray(manifest.networks) ? manifest.networks : []) {
      const file = entry && typeof entry.hocon === "string" ? entry.hocon : "";
      if (file && !/^[a-z][a-z0-9+.-]*:/i.test(file)) {
        paths.add(`/${file.replace(/^(\.\/|\/)+/, "")}`);
      }
    }
    const match = String((manifest.linking || {}).protocol || "").match(/^([a-z][a-z0-9-]*)-link\/v1$/);
    if (match) {
      paths.add(`/.well-known/${match[1]}.json`);
      paths.add(`/.well-known/${match[1]}-agent.json`);
    }
    return paths;
  }

  /**
   * The headers for one file.
   *
   * :param urlPath: The URL path it is served at.
   * :param file: The file.
   * :param info: Its stat.
   * :return: The headers.
   */
  async headersFor(urlPath, file, info) {
    const headers = {
      "Content-Type": CONTENT_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": NO_STORE_PATHS.has(urlPath) ? "no-store" : "no-cache",
      "ETag": `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
    };
    if ((await this.publicPaths()).has(urlPath)) {
      headers["Access-Control-Allow-Origin"] = "*";
    }
    headers["Content-Security-Policy"] = PAGE_POLICY;
    if (urlPath === "/runtime/sandbox-worker.js") {
      headers["Content-Security-Policy"] = WORKER_CSP;
    } else if (INLINE_SCRIPT_PAGES.has(urlPath)) {
      headers["Content-Security-Policy"] = policyWithInlineScripts(await readFile(file, "utf8"),
        (text) => createHash("sha256").update(text, "utf8").digest("base64"));
    }
    return headers;
  }

  /**
   * Answer a GET or HEAD for a file.
   *
   * :param request: The request.
   * :param response: The response.
   * :param urlPath: The URL path, not decoded.
   * :return: {status, error}: the status sent, or the status and an error message for
   *   the caller to send (400, 403 or 404).
   */
  async serve(request, response, urlPath) {
    const found = await this.resolve(urlPath);
    if (found.status) {
      return {status: found.status, error: found.status === 400 ? "The path is not valid." : "That path is not served."};
    }
    let file = found.file;
    let info;
    try {
      info = await stat(file);
    } catch (error) {
      return {status: 404, error: `No ${urlPath} here.`};
    }
    if (info.isDirectory()) {
      if (!urlPath.endsWith("/")) {
        // Relative links in the folder's index.html need the trailing "/".
        response.writeHead(301, {"Location": `${urlPath}/`, "Cache-Control": "no-cache", "Content-Length": "0"});
        response.end();
        return {status: 301};
      }
      file = path.join(file, "index.html");
      try {
        info = await stat(file);
      } catch (error) {
        return {status: 404, error: `No ${urlPath} here.`};
      }
    }
    if (!info.isFile()) {
      return {status: 404, error: `No ${urlPath} here.`};
    }
    const servedAs = urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath;
    const headers = await this.headersFor(servedAs, file, info);
    const match = request.headers["if-none-match"];
    if (match && match.split(",").map((tag) => tag.trim()).includes(headers.ETag)) {
      response.writeHead(304, headers);
      response.end();
      return {status: 304};
    }
    const body = await readFile(file);
    headers["Content-Length"] = String(body.length);
    response.writeHead(200, headers);
    response.end(request.method === "HEAD" ? undefined : body);
    return {status: 200};
  }
}
