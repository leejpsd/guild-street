// Hosts the visitor's shop in this browser (T28 part C; design/t28/README.md, 4.4): writes its
// site files (js/shop-site.js) into Cache Storage, registers the service worker that serves
// them under my-shop/ (my-shop-sw.js), and gives the runtime the reader for this page's own
// reads of them (runtime/remote.js, setKeptFiles). Then the shop has a real network address,
// my-shop/<handle>_agent, and the board asks it through the same link slots, consent path,
// limits, bridge reads and answer checker as a member (js/member-calls.js).
//
// - start(): with a shop open, its files are written again on every page start, so they are
//   always the current template's; "open" and "save" write them, "remove" deletes the cache,
//   after which every my-shop/ address is 404.
// - ready: true once the files are written and the worker is active, so the shop can be
//   asked; the page lists it on the board and offers "Put your shop on a job" only then.
//   Without service workers or Cache Storage (an insecure page, some private windows) it is
//   never ready, and the shop is not offered on the board.
// - unhostable: true when this browser cannot run the shop's site ("off", or "failed": the
//   worker was refused or never came). The page says so where the job would be offered (T28
//   fix D3). That is no error of the page's: it logs one console.info, once, and nothing else.
// - Nothing leaves this browser: the files are made here and kept here. Other visitors, and
//   the server, never see them.
// Page code: js/front-door.js starts it. Browser objects are passed in, so tests give
// stand-ins.
import { ShopSite } from "./shop-site.js";

/**
 * Keeps the shop's site in this browser and serves it.
 */
export class ShopHost {
  /**
   * The cache the files go in, the one my-shop-sw.js reads.
   */
  static CACHE = "guildstreet-my-shop";

  /**
   * The service worker's script, beside the page.
   */
  static WORKER = "my-shop-sw.js";

  /**
   * How long to wait for the worker to become active.
   */
  static WORKER_WAIT_MS = 15000;

  /**
   * The page's host, once started.
   */
  static page = null;

  /**
   * The one line the page logs when the shop cannot be hosted here (once per page).
   */
  static INFO = "Your shop can't be hosted in this browser, so it can't be asked here:";

  /**
   * :param options: {shop, base, caches, serviceWorker, loadTemplate, setKeptFiles,
   *   secure}: the store (js/my-shop.js); this site's address; the browser's CacheStorage
   *   and ServiceWorkerContainer (either may be missing); a function that loads
   *   SHOP_TEMPLATE; the runtime's setKeptFiles; and whether the page is a secure context.
   */
  constructor(options) {
    this.shop = options.shop;
    this.base = options.base;
    this.caches = options.caches || null;
    this.serviceWorker = options.serviceWorker || null;
    this.loadTemplate = options.loadTemplate;
    this.setKeptFiles = options.setKeptFiles || null;
    this.secure = options.secure !== false;
    this.folder = ShopSite.folderUrl(this.base);
    this.events = new EventTarget();
    // "off" (cannot host here), "empty" (no shop), "writing", "ready" or "failed".
    this.state = this.supported() ? "empty" : "off";
    this.problem = "";
    this.worker = null;
    // Whether the page has said once why the shop can't be hosted (host()).
    this.told = false;
    // One write at a time, in order.
    this.queue = Promise.resolve();
  }

  /**
   * Start the page's host, once, for the page's shop.
   *
   * :param shop: The page's store (MyShop.page).
   * :param setKeptFiles: The runtime's setKeptFiles (runtime/remote.js).
   * :return: The host.
   */
  static start(shop, setKeptFiles) {
    if (ShopHost.page) {
      return ShopHost.page;
    }
    let caches = null;
    try {
      caches = globalThis.caches || null;
    } catch (error) {
      caches = null;
    }
    ShopHost.page = new ShopHost({
      shop: shop,
      base: new URL("./", location.href).href,
      caches: caches,
      serviceWorker: typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : null,
      loadTemplate: async () => (await import("./shop-site-template.js")).SHOP_TEMPLATE,
      setKeptFiles: setKeptFiles,
      secure: globalThis.isSecureContext !== false,
    });
    ShopHost.page.connect();
    return ShopHost.page;
  }

  /**
   * Say whether this browser can host the shop: service workers and Cache Storage, on a
   * secure page.
   *
   * :return: True when it can.
   */
  supported() {
    return Boolean(this.secure && this.caches && this.serviceWorker && typeof this.serviceWorker.register === "function");
  }

  /**
   * Say whether the shop can be asked now.
   *
   * :return: True once its files are written and the worker serves them.
   */
  get ready() {
    return this.state === "ready";
  }

  /**
   * Say whether this browser cannot run the shop's site: no service worker or Cache Storage
   * ("off"), or the worker was refused or never became active ("failed").
   *
   * :return: True when it cannot.
   */
  get unhostable() {
    return this.state === "off" || this.state === "failed";
  }

  /**
   * Follow the store, give the runtime the reader, and host the shop already open.
   *
   * :return: This host.
   */
  connect() {
    if (this.state === "off") {
      return this;
    }
    if (this.setKeptFiles) {
      this.setKeptFiles(this.folder, (url) => this.read(url));
    }
    const events = this.shop.events;
    events.addEventListener("open", () => this.host());
    events.addEventListener("save", () => this.host());
    events.addEventListener("remove", () => this.unhost());
    events.addEventListener("change", (event) => {
      if (event.detail.source === "other-tab") {
        if (event.detail.record) {
          this.host();
        } else {
          this.unhost();
        }
      }
    });
    if (this.shop.record()) {
      this.host();
    } else {
      // A shop removed in a tab that has since closed may have left its files: no shop, no files.
      this.enqueue(() => this.caches.delete(ShopHost.CACHE).catch(() => false));
    }
    return this;
  }

  /**
   * Run one write or removal after the ones before it.
   *
   * :param work: A function that returns a promise.
   * :return: The promise of its end.
   */
  enqueue(work) {
    this.queue = this.queue.then(work, work);
    return this.queue;
  }

  /**
   * The shop's network address, or null with no shop.
   *
   * :return: The address.
   */
  networkUrl() {
    const data = this.shop.data();
    return data ? ShopSite.networkUrl(this.base, data.handle) : null;
  }

  /**
   * Write the shop's files and make sure the worker serves them. Tells listeners ("change")
   * when the state changes.
   *
   * :return: A promise of the end.
   */
  host() {
    if (this.state === "off") {
      return Promise.resolve();
    }
    this.setState("writing");
    return this.enqueue(async () => {
      const data = this.shop.data();
      if (!data) {
        return;
      }
      try {
        const files = ShopSite.files(data, await this.loadTemplate());
        await this.writeFiles(files);
        await this.activeWorker();
        // The shop may have been removed while this ran.
        this.setState(this.shop.data() ? "ready" : "empty");
      } catch (error) {
        // A browser that blocks service workers, or a private window, refuses the worker: not
        // an error of the page's. The page says so where the job would be (unhostable).
        this.problem = String((error && error.message) || error).slice(0, 300);
        if (!this.told) {
          this.told = true;
          console.info(ShopHost.INFO, this.problem);
        }
        this.setState("failed");
      }
    });
  }

  /**
   * Delete the shop's files: every my-shop/ address is 404 from then on.
   *
   * :return: A promise of the end.
   */
  unhost() {
    if (this.state === "off") {
      return Promise.resolve();
    }
    this.setState("empty");
    return this.enqueue(() => this.caches.delete(ShopHost.CACHE).catch(() => false));
  }

  /**
   * Replace the cache's files with these.
   *
   * :param files: A Map of path in the shop's folder to text (ShopSite.files()).
   */
  async writeFiles(files) {
    const cache = await this.caches.open(ShopHost.CACHE);
    const keep = new Set();
    for (const [relative, text] of files) {
      const url = new URL(relative, this.folder).href;
      keep.add(url);
      await cache.put(url, new Response(text, {headers: {"Content-Type": ShopSite.typeOf(relative), "X-Content-Type-Options": "nosniff"}}));
    }
    // A file the shop no longer has (the handle never changes, so none yet) goes.
    for (const request of await cache.keys()) {
      if (!keep.has(request.url)) {
        await cache.delete(request);
      }
    }
  }

  /**
   * Register the worker for the shop's folder, and wait until it is active.
   *
   * :return: A promise of the active worker.
   * :raises Error: When it cannot be registered or does not become active in time.
   */
  async activeWorker() {
    if (this.worker && this.worker.state === "activated") {
      return this.worker;
    }
    const registration = await this.serviceWorker.register(new URL(ShopHost.WORKER, this.base).href, {scope: this.folder, updateViaCache: "none"});
    // A browser that blocks service workers may give no registration at all.
    if (!registration || typeof registration !== "object") {
      throw new Error("This browser did not register the shop's service worker.");
    }
    if (registration.active) {
      this.worker = registration.active;
      return this.worker;
    }
    const worker = registration.installing || registration.waiting;
    if (!worker) {
      throw new Error("The shop's service worker did not start.");
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The shop's service worker did not become active in time.")), ShopHost.WORKER_WAIT_MS);
      const check = () => {
        if (worker.state === "activated") {
          clearTimeout(timer);
          resolve();
        } else if (worker.state === "redundant") {
          clearTimeout(timer);
          reject(new Error("The shop's service worker stopped before it became active."));
        }
      };
      worker.addEventListener("statechange", check);
      check();
    });
    this.worker = worker;
    return worker;
  }

  /**
   * Read one of the shop's files for this page's runtime, from the cache: what the worker
   * would serve for that address. A file the shop does not have is 404.
   *
   * :param url: The address, in the shop's folder.
   * :return: A promise of the Response.
   */
  async read(url) {
    const missing = () => new Response("No shop file here.", {status: 404, headers: {"Content-Type": "text/plain; charset=utf-8"}});
    if (!String(url).startsWith(this.folder) || !this.caches) {
      return missing();
    }
    // Wait for a write in progress, so a read never sees half a shop.
    await this.queue;
    const target = new URL(url);
    target.search = "";
    target.hash = "";
    const cache = await this.caches.open(ShopHost.CACHE);
    const found = await cache.match(target.href);
    return found || missing();
  }

  /**
   * Change the state and tell listeners.
   *
   * :param state: The new state.
   */
  setState(state) {
    if (state === this.state) {
      return;
    }
    this.state = state;
    if (state !== "failed") {
      this.problem = "";
    }
    this.events.dispatchEvent(new CustomEvent("change", {detail: {state: state}}));
  }
}
