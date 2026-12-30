// The visitor's shop, online: what this browser knows of the page others can open, and the two
// requests that put it there and take it down (services/shops/). The shop itself stays where it
// was, in js/my-shop.js; this module never reads or changes it, so a shop opened before this
// existed is put online like any other.
//
// - Kept under localStorage["guildstreet.shop.online"]: {v: 1, name, token, from, askedAt,
//   savedAt, expiresAt}. "name" is the shop's name in its address; "from" is the updatedAt of the
//   shop that is online, so the page can say when it is behind; askedAt is when this browser first
//   asked for the name; savedAt is null while the first save has no answer yet.
// - The token is what gives this browser the right to change the page or take it down (the
//   operator can take it down too): 32 random bytes made here. It is kept before it is first sent,
//   so an answer lost on the way loses nothing, and the same press again finishes the same save.
//   Nothing can bring a lost token back, so a browser that keeps nothing may not put a shop online.
// - So the token is let go only when it is certain that no page is there for it: a refusal of a
//   save that follows one without an answer proves nothing about that one.
// - One request at a time in this browser, over all its tabs (alone()). Where a browser can't do
//   that, an answer that comes back after another tab changed the record writes nothing here, and
//   what it put online is taken down again.
// - What is sent is the shop's member data and nothing else, with the name as its handle. Each
//   request goes to the service's own address (js/shops-config.js), without cookies.
// - A name the service keeps for Guild Street (js/kept-names.js, the one list) is never offered.
// - Failures are {ok: false, code}: a code of the service's (services/shops/src/), "offline" when
//   no answer came, or one of this module's: "keep", "lost", "new", "unsure" and "elsewhere".
//   js/online-panel.js has the words.
// No DOM: storage, fetch, the clock and the locks are passed in, so tests give stand-ins.
import { isKept, keptNames } from "./kept-names.js";
import { KEEP_DAYS, ShopAddress } from "./shop-address.js";
import { ShopData } from "./shop-data.js";
import { SHOPS } from "./shops-config.js";

/**
 * The page others can open, as this browser knows it.
 */
export class OnlineShop {
  /**
   * The storage key.
   */
  static KEY = "guildstreet.shop.online";

  /**
   * The record's version.
   */
  static VERSION = 1;

  /**
   * How long a request may take, in milliseconds.
   */
  static PATIENCE = 20000;

  /**
   * How long after this browser asked for a name the service may still not know whose it is, in
   * milliseconds: its copy of who has which name can be a minute old, and a little more.
   */
  static SETTLING = 2 * 60 * 1000;

  /**
   * :param parts: {storage, places, fetch, now, locks}: localStorage or a stand-in, null when the
   *   browser refuses it; SHOPS; fetch(); () => the time in milliseconds; and the browser's locks
   *   (navigator.locks), null when it has none.
   */
  constructor(parts = {}) {
    this.storage = parts.storage || null;
    this.address = new ShopAddress(parts.places || SHOPS);
    this.kept = keptNames((parts.places || SHOPS).kept);
    this.locks = parts.locks || null;
    this.turn = Promise.resolve();
    this.fetch = parts.fetch || ((...args) => globalThis.fetch(...args));
    this.now = parts.now || (() => Date.now());
    this.events = new EventTarget();
  }

  /**
   * Make the page's one, from this browser's localStorage.
   *
   * :return: The OnlineShop.
   */
  static start() {
    let storage = null;
    try {
      storage = globalThis.localStorage || null;
    } catch (error) {
      storage = null;
    }
    const online = new OnlineShop({storage: storage, locks: (globalThis.navigator && globalThis.navigator.locks) || null});
    if (typeof addEventListener === "function") {
      addEventListener("storage", (event) => {
        if (event.key === null || event.key === OnlineShop.KEY) {
          online.changed("other-tab");
        }
      });
    }
    return online;
  }

  /**
   * Say that the record changed: the street's lot follows it, and the panel another tab's.
   *
   * :param source: "this-tab" or "other-tab".
   */
  changed(source) {
    this.events.dispatchEvent(new CustomEvent("change", {detail: {source: source}}));
  }

  /**
   * Read the record.
   *
   * :return: The record, or null when there is none this version wrote.
   */
  read() {
    try {
      const record = JSON.parse(this.storage.getItem(OnlineShop.KEY));
      const good = record && record.v === OnlineShop.VERSION && ShopAddress.isName(record.name)
        && /^[A-Za-z0-9_-]{43}$/.test(record.token) && Number.isInteger(record.askedAt)
        && (record.savedAt === null || (Number.isInteger(record.savedAt) && Number.isInteger(record.expiresAt)));
      return good ? record : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Keep the record, and read it back.
   *
   * :param record: The record, or null to forget it.
   * :return: True when this browser kept it.
   */
  write(record) {
    try {
      if (record === null) {
        this.storage.removeItem(OnlineShop.KEY);
        this.changed("this-tab");
        return true;
      }
      const text = JSON.stringify(record);
      this.storage.setItem(OnlineShop.KEY, text);
      this.changed("this-tab");
      return this.storage.getItem(OnlineShop.KEY) === text;
    } catch (error) {
      return false;
    }
  }

  /**
   * The shop that is online.
   *
   * :return: {name, url, shown, from, savedAt, expiresAt}, or null when none is: never put there,
   *   taken down, or over its time.
   */
  record() {
    const record = this.read();
    if (!record || record.savedAt === null || record.expiresAt <= this.now()) {
      return null;
    }
    return {
      name: record.name,
      url: this.address.url(record.name),
      shown: this.address.shown(record.name),
      from: record.from,
      savedAt: record.savedAt,
      expiresAt: record.expiresAt,
    };
  }

  /**
   * When the shop that was online went off by itself.
   *
   * :return: The time in milliseconds, or null when none did.
   */
  ended() {
    const record = this.read();
    return record && record.savedAt !== null && record.expiresAt <= this.now() ? record.expiresAt : null;
  }

  /**
   * Say whether a first save was sent and no answer came: the shop may be online or not. Not for
   * longer than a shop stays online.
   *
   * :return: True when one was.
   */
  waiting() {
    const record = this.read();
    return record !== null && record.savedAt === null
      && this.now() - record.askedAt < KEEP_DAYS * 24 * 60 * 60 * 1000 + OnlineShop.SETTLING;
  }

  /**
   * The address this browser last asked for, whether the shop is there or not.
   *
   * :return: Such as "noor.guildstreet.site", or "" when it holds none.
   */
  asked() {
    const record = this.read();
    return record ? this.address.shown(record.name) : "";
  }

  /**
   * Say whether Guild Street keeps a name for itself: the service refuses it.
   *
   * :param name: The name, one ShopAddress.isName() takes.
   * :return: True when it does.
   */
  isKept(name) {
    return isKept(name, this.kept);
  }

  /**
   * The name to offer: the person's own, unless Guild Street keeps it, then with a number.
   *
   * :param data: The shop's member data.
   * :return: The name.
   */
  suggest(data) {
    if (this.waiting()) {
      return this.read().name;
    }
    // A name in another script leaves nothing to make one from ("shop").
    if (ShopData.handleFrom(data.name).startsWith("shop") && !/shop/i.test(data.name)) {
      return this.spare(data);
    }
    const plain = ShopData.handleFrom(data.name, [...this.kept]);
    return this.isKept(plain) ? this.spare(data) : plain;
  }

  /**
   * The name to offer when another won't do: the shop's own handle, which ends in four characters
   * drawn for it, so nobody has it; with "shop" before those when Guild Street keeps the rest.
   *
   * :param data: The shop's member data.
   * :return: The name.
   */
  spare(data) {
    return this.isKept(data.handle) ? `shop${data.handle.slice(-4)}` : data.handle;
  }

  /**
   * A new token.
   *
   * :return: 32 random bytes, in base64url.
   */
  static newToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }

  /**
   * Send one request to the service.
   *
   * :param method: "PUT" or "DELETE".
   * :param record: The record: the name and the token.
   * :param body: The value to send, or undefined.
   * :return: The service's answer, or {ok: false, code}.
   */
  async send(method, record, body) {
    try {
      const response = await this.fetch(this.address.apiUrl(record.name), {
        method: method,
        headers: {authorization: `Bearer ${record.token}`, "content-type": "application/json"},
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(OnlineShop.PATIENCE),
      });
      const answer = await response.json();
      if (response.ok && answer.ok === true) {
        return answer;
      }
      return {ok: false, code: String((answer.error && answer.error.code) || "store")};
    } catch (error) {
      return {ok: false, code: "offline"};
    }
  }

  /**
   * Do something with the record that no other tab, and nothing else here, may do meanwhile.
   *
   * :param work: () => a promise.
   * :return: What it gives.
   */
  alone(work) {
    if (this.locks) {
      return this.locks.request(OnlineShop.KEY, () => work());
    }
    const turn = this.turn.then(work);
    this.turn = turn.catch(() => {});
    return turn;
  }

  /**
   * Say whether the record is still the one a request was sent with, so its answer is about it.
   *
   * :param record: The record as it was sent.
   * :return: True when it is.
   */
  isStill(record) {
    const now = this.read();
    return now !== null && now.name === record.name && now.token === record.token;
  }

  /**
   * Put the shop online under a name, or save the one that is online again.
   *
   * :param data: The shop's member data (js/my-shop.js).
   * :param from: The shop's updatedAt.
   * :param name: The name for a shop that is not online yet, or null to save one that is, and
   *   never to put it online again.
   * :return: {ok: true} or {ok: false, code}; "elsewhere" with left: true when the page may be
   *   online with nothing here to take it down.
   */
  publish(data, from, name) {
    return this.alone(() => this.publishNow(data, from, name));
  }

  /**
   * publish(), once nothing else is at the record.
   *
   * :param data: As publish().
   * :param from: As publish().
   * :param name: As publish().
   * :return: As publish().
   */
  async publishNow(data, from, name) {
    const online = this.record();
    let record = this.read();
    // When a request that may have put it there was first sent: null when there was none.
    let since = online ? record.askedAt : null;
    if (!online) {
      if (name === null) {
        return {ok: false, code: "elsewhere"};
      }
      // A first save under another name may have gone through although its answer was lost.
      if (this.waiting() && record.name !== name) {
        const gone = await this.takeOfflineNow();
        if (!gone.ok) {
          return gone;
        }
      }
      const again = this.waiting() && record.name === name;
      since = again ? record.askedAt : null;
      record = {
        v: OnlineShop.VERSION,
        name: name,
        token: again ? record.token : OnlineShop.newToken(),
        from: from,
        askedAt: this.now(),
        savedAt: null,
        expiresAt: null,
      };
      if (!this.write(record)) {
        return {ok: false, code: "keep"};
      }
    }
    const answer = await this.send("PUT", record, {data: {...data, handle: record.name}});
    if (!answer.ok) {
      return this.refused(answer, record, online !== null, since);
    }
    if (!this.isStill(record)) {
      // Taken offline, or another shop's by now: this answer may not bring it back.
      const undone = await this.send("DELETE", record);
      return {ok: false, code: "elsewhere", left: !undone.ok && !["gone", "not-yours"].includes(undone.code)};
    }
    const saved = {...record, from: from, savedAt: Date.parse(answer.savedAt), expiresAt: Date.parse(answer.expiresAt)};
    // Where tabs can't wait for each other, a later save may have its answer already.
    if (!(this.read().savedAt > saved.savedAt)) {
      this.write(saved);
    }
    return {ok: true};
  }

  /**
   * What a refused save means for the record: it goes only when no page can be there for it.
   *
   * :param answer: {ok: false, code}.
   * :param record: The record as it was sent.
   * :param online: True when the shop was online.
   * :param since: When a request that may have put it there was sent, or null for none.
   * :return: {ok: false, code}.
   */
  refused(answer, record, online, since) {
    // "taken": another shop has the name. For one that was online, it was taken down, or its time
    // ran out by the service's clock; unless the service still goes by who had the name before.
    const sure = answer.code === "taken"
      ? since === null || this.now() - since >= OnlineShop.SETTLING
      : since === null && !["offline", "store", "again"].includes(answer.code);
    if (sure && this.isStill(record)) {
      this.write(null);
    }
    if (answer.code === "taken" && online) {
      return {ok: false, code: sure ? "lost" : "store"};
    }
    return answer;
  }

  /**
   * Take the shop offline. What the service kept of it is removed there.
   *
   * :return: {ok: true}, also when it was already off, or {ok: false, code}: "new" or "unsure"
   *   when the service may not know it yet, the shop being online or a save without an answer.
   */
  takeOffline() {
    return this.alone(() => this.takeOfflineNow());
  }

  /**
   * takeOffline(), once nothing else is at the record.
   *
   * :return: As takeOffline().
   */
  async takeOfflineNow() {
    const record = this.read();
    if (!record) {
      return {ok: true};
    }
    const waiting = record.savedAt === null;
    const answer = await this.send("DELETE", record);
    if (!answer.ok && answer.code !== "gone" && answer.code !== "not-yours") {
      return answer;
    }
    // Too new for the service to know it for certain: believing it would leave the page online
    // with nobody to take it down. A name asked for and not given may be another shop's.
    if (!answer.ok && this.now() - record.askedAt < OnlineShop.SETTLING && !(waiting && answer.code === "not-yours")) {
      return {ok: false, code: waiting ? "unsure" : "new"};
    }
    if (this.isStill(record)) {
      this.write(null);
    }
    return {ok: true};
  }

  /**
   * Let the shop's page go, wherever it is: nothing here can change it or take it down after this.
   *
   * :return: A promise of the end.
   */
  forget() {
    return this.alone(async () => {
      this.write(null);
    });
  }

  /**
   * Forget a shop whose time ran out.
   */
  forgetEnded() {
    if (this.ended() !== null) {
      this.write(null);
    }
  }
}
