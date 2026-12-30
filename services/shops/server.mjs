// The publishing service on one computer: Node's own http module around src/handler.mjs, with the
// shops in a folder. In production it runs as a Vercel Function instead (deploy/README.md).
//
// Usage, from the repository root:
//   node services/shops/server.mjs [--port 8095] [--host 127.0.0.1] [--folder <folder>]
//
// --folder is where the shops are kept, services/shops/data/ by default (not in the repository).
// The addresses come from sites/desk/js/shops-config.js, so they follow the last npm run build.
// SHOPS_OPERATOR_TOKEN and CRON_SECRET, when set, switch on the operator's command and the daily
// sweep. The secret the networks are hashed with is made anew at every start, so the counts
// per network start again with it.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SHOPS } from "../../sites/desk/js/shops-config.js";
import { FolderStore } from "./src/folder-store.mjs";
import { Handler } from "./src/handler.mjs";
import { ShopPages } from "./src/pages.mjs";
import { Shops } from "./src/shops.mjs";

/**
 * This service's folder.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The desk's runtime copy, which holds the runtime files the shops' sites share with it.
 */
const DESK = path.join(HERE, "../../sites/desk");

/**
 * Read the command line.
 *
 * :param argv: The arguments after the script's name.
 * :return: {port, host, folder}.
 * :raises Error: For an argument it does not know.
 */
export function readOptions(argv) {
  const options = {port: 8095, host: "127.0.0.1", folder: path.join(HERE, "data")};
  for (let index = 0; index < argv.length; index += 2) {
    const [flag, value] = [argv[index], argv[index + 1]];
    if (value === undefined || !["--port", "--host", "--folder"].includes(flag)) {
      throw new Error(`Unknown argument ${flag}. Usage: node services/shops/server.mjs [--port 8095] [--host 127.0.0.1] [--folder <folder>]`);
    }
    options[flag.slice(2)] = flag === "--port" ? Number(value) : flag === "--folder" ? path.resolve(value) : value;
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error("--port must be a port number.");
  }
  return options;
}

/**
 * The runtime's files, read from the module and the desk's runtime/.
 *
 * :param pages: The ShopPages.
 * :return: async (path in a shop's site) => its bytes, or null.
 */
export function runtimeReader(pages) {
  const entries = new Map(pages.runtime().map((entry) => [entry.path, entry]));
  return async (where) => {
    const entry = entries.get(where);
    if (!entry) {
      return null;
    }
    return typeof entry.text === "string" ? entry.text : readFile(path.join(DESK, entry.path));
  };
}

/**
 * Make the http server.
 *
 * :param parts: {folder, places, env, now, memoSeconds, log}: the shops' folder, SHOPS, the
 *   environment, and what the tests set.
 * :return: The server, not listening yet, with "shops" and "handler" on it.
 */
export function createServer(parts) {
  const env = parts.env || {};
  const pages = new ShopPages();
  const places = parts.places || SHOPS;
  const shops = new Shops({
    store: new FolderStore(parts.folder),
    pages: pages,
    kept: places.kept,
    secret: randomBytes(32).toString("base64url"),
    now: parts.now,
    memoSeconds: parts.memoSeconds,
  });
  const handler = new Handler({
    shops: shops,
    pages: pages,
    places: places,
    cronSecret: env.CRON_SECRET,
    operatorToken: env.SHOPS_OPERATOR_TOKEN,
    runtime: runtimeReader(pages),
    log: parts.log,
  });
  const server = http.createServer(async (incoming, outgoing) => {
    let response;
    try {
      const hasBody = !["GET", "HEAD", "OPTIONS"].includes(incoming.method);
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      const request = new Request(new URL(incoming.url, "http://service.invalid"), {
        method: incoming.method,
        headers: headers,
        body: hasBody ? incoming : undefined,
        duplex: hasBody ? "half" : undefined,
      });
      response = await handler.handle(request, incoming.socket.remoteAddress || "unknown");
    } catch (error) {
      response = new Response(null, {status: 400});
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  server.shops = shops;
  server.handler = handler;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = readOptions(process.argv.slice(2));
  const server = createServer({folder: options.folder, env: process.env});
  server.listen(options.port, options.host, () => {
    console.log(`Shops: ${SHOPS.address} on http://${options.host}:${server.address().port}/, kept in ${path.relative(process.cwd(), options.folder) || "."}. Only pages of ${SHOPS.desk} may save.`);
  });
}
