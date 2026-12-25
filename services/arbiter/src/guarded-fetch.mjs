// The arbiter's only way onto the network: read one JSON file from a member's site.
// Node-only (node:http, node:https, node:dns).
//
// - http and https only, no user names or passwords (address-guard.mjs);
// - private network addresses refused unless allowPrivate is set for local development.
//   The check runs on every address the host name resolves to, inside the connection's own
//   lookup, so a name cannot resolve to a public address for the check and a private one
//   for the connection;
// - ports 80 and 443 only, unless allowPrivate is set;
// - redirects followed only to the same host name, at most maxRedirects;
// - at most maxBytes read, and the whole read within timeoutMs;
// - at most hostLimit requests to one host (name and port) in hostWindowMs, from every
//   caller together, so the arbiter cannot be used to flood a seller's site;
// - no cookies or credentials sent.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { AddressRefused, checkAddress, isPublicIP } from "./address-guard.mjs";
import { MemoryAttemptCounter } from "./attempts.js";
import { HOST_FETCH_LIMIT, HOST_FETCH_WINDOW_SECONDS } from "./policy.js";

/**
 * A failed read that is not a refusal. Its code is "failed". The message is for the
 * server's log only: a message made from Node's own error text must never reach a caller
 * (core.js's readJsonFile says what the caller is told).
 */
export class FetchFailed extends Error {
  /**
   * :param message: What happened.
   * :param options: {kind, cause, contentType}. kind is "unreachable" (no connection, no
   *   address, no answer in time) or "not-json"; leave it out for any other failure. cause is
   *   the Node error this wraps, so its code can be told apart. contentType: the type a 2xx
   *   answer gave for what could not be taken (not JSON, or too large), so a page in place of
   *   a file can be told apart (core.js, readSealedFile()).
   */
  constructor(message, options = {}) {
    super(message);
    this.name = "FetchFailed";
    this.code = "failed";
    this.kind = options.kind || null;
    this.cause = options.cause || null;
    this.contentType = options.contentType || null;
  }
}

/**
 * A read refused because the arbiter has read that host too often lately. Its code is
 * "host-busy"; retryAt is when the oldest read leaves the window, in milliseconds.
 */
export class HostBusy extends Error {
  /**
   * :param message: What happened.
   * :param retryAt: When to try again, in milliseconds.
   */
  constructor(message, retryAt) {
    super(message);
    this.name = "HostBusy";
    this.code = "host-busy";
    this.retryAt = retryAt;
  }
}

/**
 * Make the fetchJson function the arbiter's core takes.
 *
 * :param options: {allowPrivate, anyPort, maxBytes, timeoutMs, maxRedirects, lookup,
 *   hostLimit, hostWindowMs, now}. lookup is dns.lookup's shape, for tests. anyPort lets a
 *   test read a public-looking name on a test port. hostLimit and hostWindowMs default to
 *   the policy's (HOST_FETCH_LIMIT in HOST_FETCH_WINDOW_SECONDS); now() is the clock in
 *   milliseconds.
 * :return: async fetchJson(url) -> {status, json}. json is set for 2xx answers.
 */
export function createGuardedFetch(options = {}) {
  const settings = {
    allowPrivate: Boolean(options.allowPrivate),
    anyPort: Boolean(options.anyPort),
    maxBytes: options.maxBytes || 65536,
    timeoutMs: options.timeoutMs || 5000,
    maxRedirects: options.maxRedirects === undefined ? 2 : options.maxRedirects,
    lookup: options.lookup || dns.lookup,
  };
  const now = options.now || Date.now;
  const hosts = new MemoryAttemptCounter({
    limit: options.hostLimit || HOST_FETCH_LIMIT,
    windowMs: options.hostWindowMs || HOST_FETCH_WINDOW_SECONDS * 1000,
    maxKeys: 10000,
  });

  /**
   * Count one request to a host, or refuse it when the host has had its share.
   *
   * :param url: The parsed URL.
   * :raises HostBusy: When the host is at its limit.
   */
  async function takeHost(url) {
    const allowance = await hosts.take(url.host, now());
    if (!allowance.allowed) {
      throw new HostBusy(`${url.host} has been read as often as the arbiter allows in ${Math.round(hosts.windowMs / 1000)} seconds.`, allowance.retryAt);
    }
  }

  /**
   * Resolve a host name and refuse private addresses, in the shape http.request wants.
   */
  function guardedLookup(hostname, lookupOptions, callback) {
    settings.lookup(hostname, Object.assign({}, lookupOptions, {all: true}), (error, addresses) => {
      if (error) {
        callback(error);
        return;
      }
      const list = Array.isArray(addresses) ? addresses : [{address: addresses, family: isIP(addresses)}];
      if (!list.length) {
        callback(new FetchFailed(`${hostname} has no address.`, {kind: "unreachable"}));
        return;
      }
      if (!settings.allowPrivate && list.some((entry) => !isPublicIP(entry.address))) {
        callback(new AddressRefused(`${hostname} resolves to a private network address.`));
        return;
      }
      if (lookupOptions && lookupOptions.all) {
        callback(null, list);
      } else {
        callback(null, list[0].address, list[0].family);
      }
    });
  }

  /**
   * Make one request, with no redirect handling.
   *
   * :param url: The parsed, checked URL.
   * :param signal: The abort signal for the whole read.
   * :return: {status, location, body, contentType}.
   */
  function requestOnce(url, signal) {
    return new Promise((resolve, reject) => {
      const client = url.protocol === "https:" ? https : http;
      const request = client.request({
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          "Accept": "application/json",
          "User-Agent": "guild-street-arbiter/1",
        },
        lookup: guardedLookup,
        signal: signal,
        agent: false,
      }, (response) => {
        const status = response.statusCode;
        if (status >= 300 && status < 400) {
          response.resume();
          resolve({status: status, location: response.headers.location || null, body: null});
          return;
        }
        const contentType = response.headers["content-type"] || null;
        const tooLarge = () => new FetchFailed(`the file is larger than ${settings.maxBytes} bytes.`, status >= 200 && status <= 299 ? {contentType: contentType} : {});
        const declared = Number(response.headers["content-length"]);
        if (Number.isFinite(declared) && declared > settings.maxBytes) {
          response.destroy();
          reject(tooLarge());
          return;
        }
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > settings.maxBytes) {
            response.destroy();
            reject(tooLarge());
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({status: status, location: null, body: Buffer.concat(chunks), contentType: contentType}));
        response.on("error", (error) => reject(new FetchFailed(error.message, {cause: error})));
      });
      request.on("error", (error) => {
        if (error instanceof AddressRefused) {
          reject(error);
        } else if (error && error.name === "AbortError") {
          reject(new FetchFailed(`no answer within ${settings.timeoutMs} ms.`, {kind: "unreachable"}));
        } else {
          reject(new FetchFailed(error && error.message ? error.message : "the connection failed.", {cause: error}));
        }
      });
      request.end();
    });
  }

  /**
   * Read one JSON file.
   *
   * :param address: The file's address.
   * :return: {status, json}.
   * :raises AddressRefused: When the address, or a redirect, is refused.
   * :raises HostBusy: When the host has been read as often as allowed lately.
   * :raises FetchFailed: When it cannot be read in time, is too large or is not JSON.
   */
  return async function fetchJson(address) {
    let url = checkAddress(address, settings);
    const host = url.hostname;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      for (let redirects = 0; ; redirects += 1) {
        await takeHost(url);
        const answer = await requestOnce(url, controller.signal);
        if (answer.status >= 300 && answer.status < 400) {
          if (!answer.location) {
            throw new FetchFailed(`HTTP ${answer.status} with no Location.`);
          }
          if (redirects >= settings.maxRedirects) {
            throw new FetchFailed("too many redirects.");
          }
          const next = checkAddress(new URL(answer.location, url).href, settings);
          if (next.hostname !== host) {
            throw new AddressRefused(`it redirects to another host, ${next.hostname}.`);
          }
          url = next;
          continue;
        }
        if (answer.status < 200 || answer.status > 299) {
          return {status: answer.status, json: null};
        }
        try {
          return {status: answer.status, json: JSON.parse(answer.body.toString("utf8"))};
        } catch (error) {
          throw new FetchFailed("the file is not JSON.", {kind: "not-json", contentType: answer.contentType});
        }
      }
    } finally {
      clearTimeout(timer);
    }
  };
}
