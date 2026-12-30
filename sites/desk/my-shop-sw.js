// The visitor's shop's address on this site (T28 part C; design/t28/README.md, 4.4): a service
// worker scoped to my-shop/ only, which serves the shop's files from this browser's Cache
// Storage, where js/shop-host.js writes them when the shop opens, is saved or the page starts.
// So the shop has a real network address, my-shop/<handle>_agent, its own bridge and its own
// page, and the desk asks it like a member. Nothing about the shop is on the server: every other
// visitor gets 404 here.
//
// What it serves, for GET and HEAD under its scope only:
// - my-shop/ and every file the shop has, from the cache "guildstreet-my-shop" (a missing file,
//   and every address once the shop is removed, is 404);
// - my-shop/runtime/<file>.js: this site's own runtime/<file>.js (the shop references the
//   desk's runtime copy rather than keep a second one);
// - nothing else: an address outside its scope is never answered here (the browser fetches it
//   as if there were no worker), and a method other than GET or HEAD gets 405.
// Each page it serves carries a Content-Security-Policy that lets only this site's own scripts
// run, so even text that escaped the shop's checks could not run as script.
//
// A classic script, so every browser with service workers can run it; route() has no
// browser objects, so tests/t28c.test.mjs runs it in Node.

var MyShopWorker = {
  /**
   * The cache the shop's files are kept in (js/shop-host.js writes it).
   */
  CACHE: "guildstreet-my-shop",

  /**
   * The policy every page the worker serves gets: a member's page's own (PAGE_POLICY in
   * services/arbiter/src/page-policy.mjs), and only this site may frame it.
   */
  POLICY: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-src 'none'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",

  /**
   * Decide what to do with one request.
   *
   * :param url: The request's address.
   * :param scope: The worker's scope, such as "http://127.0.0.1:8080/my-shop/".
   * :param method: The request's method.
   * :return: null for an address outside the scope (not answered here); otherwise
   *   {kind: "cache", key} for a file of the shop (key: its address without query or hash),
   *   {kind: "runtime", url} for the site's own runtime file, {kind: "missing"} for an address
   *   that names no file the shop could have, or {kind: "method"} for a method other than GET
   *   or HEAD.
   */
  route: function (url, scope, method) {
    var target;
    var home;
    try {
      target = new URL(url);
      home = new URL(scope);
    } catch (error) {
      return null;
    }
    if (target.origin !== home.origin || !home.pathname.endsWith("/") || target.pathname.indexOf(home.pathname) !== 0) {
      return null;
    }
    if (method !== "GET" && method !== "HEAD") {
      return {kind: "method"};
    }
    var rest = target.pathname.slice(home.pathname.length);
    if (rest === "") {
      rest = "index.html";
    }
    // Only plain names: no encoding, no dot folders (but .well-known), no ".." and no
    // empty segment.
    if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(rest)) {
      return {kind: "missing"};
    }
    var segments = rest.split("/");
    for (var index = 0; index < segments.length; index += 1) {
      var segment = segments[index];
      if (segment === "." || segment === ".." || (segment.charAt(0) === "." && !(index === 0 && segment === ".well-known"))) {
        return {kind: "missing"};
      }
    }
    if (segments[0] === "runtime") {
      if (segments.length < 2 || !/\.m?js$/.test(rest)) {
        return {kind: "missing"};
      }
      return {kind: "runtime", url: new URL("../runtime/" + segments.slice(1).join("/"), home).href};
    }
    return {kind: "cache", key: home.href + rest};
  },

  /**
   * Answer a request the worker serves.
   *
   * :param route: route()'s answer, not null.
   * :return: A promise of the Response.
   */
  respond: function (route) {
    if (route.kind === "method") {
      return Promise.resolve(new Response("Only GET and HEAD.", {status: 405, headers: {"Content-Type": "text/plain; charset=utf-8", "Allow": "GET, HEAD"}}));
    }
    if (route.kind === "runtime") {
      return fetch(route.url, {credentials: "same-origin"}).then(function (response) {
        if (!response.ok) {
          return MyShopWorker.missing();
        }
        // A new response, so the file keeps its own address in the shop's folder.
        return response.blob().then(function (body) {
          return new Response(body, {status: 200, headers: response.headers});
        });
      }, MyShopWorker.missing);
    }
    if (route.kind === "cache") {
      return caches.open(MyShopWorker.CACHE).then(function (cache) {
        return cache.match(route.key, {ignoreSearch: true});
      }).then(function (found) {
        if (!found) {
          return MyShopWorker.missing();
        }
        if (!/^text\/html\b/.test(found.headers.get("Content-Type") || "")) {
          return found;
        }
        var headers = new Headers(found.headers);
        headers.set("Content-Security-Policy", MyShopWorker.POLICY);
        return found.blob().then(function (body) {
          return new Response(body, {status: 200, headers: headers});
        });
      }, MyShopWorker.missing);
    }
    return Promise.resolve(MyShopWorker.missing());
  },

  /**
   * The answer for a file the shop does not have.
   *
   * :return: A 404 Response.
   */
  missing: function () {
    return new Response("No shop file here. A shop opened on Guild Street is here only in the browser that opened it.", {status: 404, headers: {"Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff"}});
  },
};

if (typeof ServiceWorkerGlobalScope !== "undefined" && self instanceof ServiceWorkerGlobalScope) {
  self.addEventListener("install", function () {
    self.skipWaiting();
  });
  self.addEventListener("activate", function (event) {
    event.waitUntil(self.clients.claim());
  });
  self.addEventListener("fetch", function (event) {
    var route = MyShopWorker.route(event.request.url, self.registration.scope, event.request.method);
    if (route === null) {
      return;
    }
    event.respondWith(MyShopWorker.respond(route));
  });
}
