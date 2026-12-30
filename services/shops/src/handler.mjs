// The publishing service over HTTP, as one function from a web Request to a web Response, so it
// runs the same behind Node's own server (server.mjs) and as a Vercel Function (deploy/).
//
// On the service's own address (shops-config.js "service"):
//   PUT    /v1/shops/<name>   put a shop online or save it again: {"data": <member data>}, with
//                             "Authorization: Bearer <the maker's token>". Answers {ok, url,
//                             isNew, savedAt, expiresAt}, the times in ISO 8601.
//   DELETE /v1/shops/<name>   take it offline, with the same header. Answers {ok}.
//   GET    /v1/sweep          remove the shops whose time is over; the host's daily call, with
//                             "Authorization: Bearer <CRON_SECRET>", which comes to the host's
//                             own address of the project, so it is answered at any host
//   POST   /v1/operator       the operator's orders (scripts/operator.mjs), with
//                             "Authorization: Bearer <SHOPS_OPERATOR_TOKEN>"
// Everywhere a shop is (js/shop-address.js): GET and HEAD of the shop's files.
//
// - Saving and taking offline are for the desk's own page only: any request to /v1/shops/ whose
//   Origin is not exactly the desk's is refused before anything else, and only the desk's origin is
//   named in the CORS headers. A shop's own page, at whichever address, is another origin. (A
//   program can send any Origin it likes; it then has a token of its own making, and meets the
//   same checks and limits.) Nothing uses cookies.
// - A refusal is {error: {code, message}}; the desk has its own words for each code.
// - One line is logged per request of /v1/: the method, what it was, the status and the time. Never
//   a name, an address or anything that was sent, and of an error only its kind and where in the
//   code it was.
import { createHash, timingSafeEqual } from "node:crypto";
import { ShopAddress } from "../../../sites/desk/js/shop-address.js";
import { callerNetwork } from "../../arbiter/src/address-guard.mjs";
import { MAX_BODY, MISSING_SECONDS, PAGE_SECONDS } from "./limits.mjs";

/**
 * A maker's token: 32 random bytes in base64url.
 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The page for an address where no shop is, and for when the store cannot be read.
 *
 * :param title: Its heading.
 * :param line: The sentence under it.
 * :param desk: The desk's address.
 * :return: The HTML. It holds nothing from the request.
 */
function plainPage(title, line, desk) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<style>body { max-width: 34rem; margin: 20vh auto 0; padding: 0 1.25rem; font: 1.125rem/1.5 Georgia, serif; color: #2b2118; background: #f6efe0; } a { color: inherit; }</style>
</head>
<body>
<h1>${title}</h1>
<p>${line}</p>
<p><a href="${desk}">Go to Guild Street</a></p>
</body>
</html>
`;
}

/**
 * The headers of plainPage().
 */
const PLAIN_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  "Cache-Control": "public, max-age=0, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

/**
 * Compare a secret with what was sent, without telling by the time it takes how much agrees.
 *
 * :param secret: The secret.
 * :param sent: What was sent.
 * :return: True when they are the same. Never for an empty secret.
 */
function isSecret(secret, sent) {
  const digest = (text) => createHash("sha256").update(text).digest();
  return Boolean(secret) && timingSafeEqual(digest(secret), digest(sent));
}

/**
 * The token a request carries.
 *
 * :param request: The request.
 * :return: The token, or "".
 */
function bearer(request) {
  const found = (request.headers.get("authorization") || "").match(/^Bearer ([^\s]{1,200})$/);
  return found ? found[1] : "";
}

/**
 * Read a request's JSON body, never more of it than MAX_BODY.
 *
 * :param request: The request.
 * :return: {ok: true, value} or {ok: false, status, code, message}.
 */
async function readJson(request) {
  const long = {ok: false, status: 413, code: "long", message: `Send at most ${MAX_BODY} bytes.`};
  const bad = {ok: false, status: 400, code: "json", message: "Send JSON, as application/json."};
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") || "") || !request.body) {
    return bad;
  }
  if (Number(request.headers.get("content-length")) > MAX_BODY) {
    return long;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > MAX_BODY) {
      return long;
    }
    chunks.push(chunk);
  }
  try {
    return {ok: true, value: JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(Buffer.concat(chunks)))};
  } catch (error) {
    return bad;
  }
}

/**
 * Answers the publishing service's requests.
 */
export class Handler {
  /**
   * :param parts: {shops, pages, places, cronSecret, operatorToken, runtime, cacheHeaders, log}:
   *   the Shops and ShopPages; SHOPS from the desk's shops-config.js; the two secrets, "" for none;
   *   async (path) => the bytes of a runtime file, or null, for a server that has no CDN in front
   *   to serve them; (seconds, name) => the headers that have the CDN keep an answer that long and
   *   drop it by the shop's name; and (line) => {}.
   */
  constructor(parts) {
    this.shops = parts.shops;
    this.pages = parts.pages;
    this.address = new ShopAddress(parts.places);
    this.serviceHost = new URL(parts.places.service).host;
    this.desk = parts.places.desk;
    this.deskOrigin = new URL(parts.places.desk).origin;
    this.cronSecret = parts.cronSecret || "";
    this.operatorToken = parts.operatorToken || "";
    this.runtime = parts.runtime || (async () => null);
    this.cacheHeaders = parts.cacheHeaders || (() => ({}));
    this.log = parts.log || ((line) => console.log(line));
    this.shared = parts.pages.shared();
  }

  /**
   * Answer one request.
   *
   * :param request: The web Request. Its Host header says which shop it is for.
   * :param caller: The address it came from, as the host in front knows it.
   * :return: The Response.
   */
  async handle(request, caller) {
    const started = Date.now();
    const {pathname} = new URL(request.url);
    const host = request.headers.get("host") || "";
    const api = pathname === "/v1/sweep" || (host.toLowerCase() === this.serviceHost && pathname.startsWith("/v1/"));
    let kind = "page";
    let response;
    try {
      if (api) {
        kind = pathname.startsWith("/v1/shops/") ? "shop" : ["/v1/sweep", "/v1/operator"].includes(pathname) ? pathname.slice(4) : "other";
        response = await this.act(request, kind, pathname, caller);
      } else {
        response = await this.show(request, host, pathname);
      }
    } catch (error) {
      const where = String(error && error.stack).split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 4).map((line) => line.trim()).join(" ");
      console.error(`error on ${request.method} ${kind}: ${error && error.name}${error && error.code ? ` ${error.code}` : ""} ${where}`);
      response = api
        ? this.json(request, 503, {error: {code: "store", message: "The shops cannot be reached right now. Try again in a minute."}})
        : new Response(plainPage("This shop cannot be shown right now", "Try again in a minute.", this.desk), {status: 503, headers: {...PLAIN_HEADERS, "Cache-Control": "no-store"}});
    }
    if (api) {
      this.log(`${request.method} ${kind} ${response.status} ${Date.now() - started}ms`);
    }
    return response;
  }

  /**
   * Write a JSON answer. Only the desk's page may read one.
   *
   * :param request: The request.
   * :param status: The status.
   * :param body: The value, or null for none.
   * :param more: More headers.
   * :return: The Response.
   */
  json(request, status, body, more = {}) {
    const headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", Vary: "Origin", ...more};
    if (request.headers.get("origin") === this.deskOrigin) {
      headers["Access-Control-Allow-Origin"] = this.deskOrigin;
    }
    if (body !== null) {
      headers["Content-Type"] = "application/json; charset=utf-8";
    }
    return new Response(body === null ? null : JSON.stringify(body), {status: status, headers: headers});
  }

  /**
   * Answer a request to /v1/.
   *
   * :param request: The request.
   * :param kind: "shop", "sweep", "operator" or "other".
   * :param pathname: The path.
   * :param caller: As handle().
   * :return: The Response.
   */
  async act(request, kind, pathname, caller) {
    const refuse = (status, code, message) => this.json(request, status, {error: {code: code, message: message}});
    const give = (result, more = {}) => (result.ok ? this.json(request, 200, {...result, ...more}) : refuse(result.status, result.code, result.message));
    if (kind === "sweep" || kind === "operator") {
      const secret = kind === "sweep" ? this.cronSecret : this.operatorToken;
      if (request.method !== (kind === "sweep" ? "GET" : "POST") || !isSecret(secret, bearer(request))) {
        return refuse(404, "none", "There is nothing here.");
      }
      if (kind === "sweep") {
        return give(await this.shops.sweep());
      }
      const body = await readJson(request);
      return body.ok ? give(await this.shops.operate(body.value)) : refuse(body.status, body.code, body.message);
    }
    const name = pathname.slice("/v1/shops/".length);
    if (kind !== "shop" || !ShopAddress.isName(name)) {
      return refuse(404, "none", "There is nothing here.");
    }
    if (request.headers.get("origin") !== this.deskOrigin) {
      return refuse(403, "origin", "Shops are put online from Guild Street's own page only.");
    }
    if (request.method === "OPTIONS") {
      return this.json(request, 204, null, {
        "Access-Control-Allow-Methods": "PUT, DELETE",
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Max-Age": "600",
      });
    }
    if (request.method !== "PUT" && request.method !== "DELETE") {
      return this.json(request, 405, {error: {code: "method", message: "Use PUT or DELETE."}}, {Allow: "PUT, DELETE, OPTIONS"});
    }
    const token = bearer(request);
    if (!TOKEN.test(token)) {
      return refuse(401, "token", "Send the shop's token.");
    }
    if (request.method === "DELETE") {
      return give(await this.shops.remove({name: name, token: token}));
    }
    const body = await readJson(request);
    if (!body.ok) {
      return refuse(body.status, body.code, body.message);
    }
    const saved = await this.shops.save({name: name, token: token, network: callerNetwork(caller), sent: body.value});
    return saved.ok
      ? this.json(request, 200, {
        ok: true,
        url: this.address.url(name),
        isNew: saved.isNew,
        savedAt: new Date(saved.savedAt).toISOString(),
        expiresAt: new Date(saved.expiresAt).toISOString(),
      })
      : give(saved);
  }

  /**
   * Show a shop's file.
   *
   * :param request: The request.
   * :param host: Its Host.
   * :param pathname: Its path.
   * :return: The Response.
   */
  async show(request, host, pathname) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, {status: 405, headers: {...PLAIN_HEADERS, Allow: "GET, HEAD"}});
    }
    const place = this.address.find(host, pathname);
    const send = (body, status, headers) => new Response(request.method === "HEAD" ? null : body, {status: status, headers: headers});
    if (place !== null && place.file === null) {
      return new Response(null, {status: 308, headers: {...PLAIN_HEADERS, Location: `${pathname}/`}});
    }
    if (place !== null) {
      const same = this.shared.get(place.file) ?? (place.file.startsWith("runtime/") ? await this.runtime(place.file) : null);
      if (same !== null) {
        return send(same, 200, {...this.pages.headers(place.file), ...this.cacheHeaders(PAGE_SECONDS, place.name)});
      }
      const shown = await this.shops.show(place.name, place.file);
      if (shown) {
        return send(shown.text, 200, {...this.pages.headers(shown.file), ...this.cacheHeaders(PAGE_SECONDS, place.name)});
      }
    }
    return send(
      plainPage("No shop is open here", "It may have been taken offline, or its time online may be over.", this.desk),
      404,
      {...PLAIN_HEADERS, ...(place === null ? {} : this.cacheHeaders(MISSING_SECONDS, place.name))},
    );
  }
}
