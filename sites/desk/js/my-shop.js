// The visitor's shop, kept in this browser (T28, part A; design/t28/README.md, section 3).
// Nothing here is published or listed: the shop is a member data file in this browser's
// storage, and other visitors never see this copy. Its maker can put it online
// (js/online-shop.js), which leaves this record as it is.
//
// - One shop per browser, under localStorage["guildstreet.shop"]: {v: 1, openedAt, updatedAt,
//   data}, data being the member data (members/data/*.json shape, sample false). It is read
//   back only when the generator's own checks pass on it (js/member-data.js).
// - Storage off or full: sessionStorage, which lasts until the tab is closed; failing that,
//   memory, which lasts until the page is left or reloaded. kept says which, and the view
//   says it in words.
// - Another tab's change arrives as a "storage" event: the shop is read again.
//
// Hooks for the parts that come next:
// - events (an EventTarget): "open" when the shop opens (part B builds its house on the
//   street's lot), "save", "remove", and "change" for any of them or another tab's change.
//   Each event's detail is {type, record, data, kept, source}: source "this-tab" or
//   "other-tab".
// - data(): the shop's member data, a copy, or null (part C asks it on the board).
// - record(): {v, openedAt, updatedAt, data}, a copy, or null.
// - quote(args, now): the template's own MemberRules.quote() on the shop's data, the same
//   function a member's site and agent quote with. Never a number from anywhere else.
// No DOM: storage objects are passed in, so tests give stand-ins. In a browser,
// MyShop.start() makes the page's one store from localStorage and sessionStorage.
import { MemberRules } from "./member-rules.js";
import { ShopData } from "./shop-data.js";

/**
 * The visitor's shop in this browser's storage.
 */
export class MyShop {
  /**
   * The storage key.
   */
  static KEY = "guildstreet.shop";

  /**
   * The record's version.
   */
  static VERSION = 1;

  /**
   * The generator's checks, with the member template's rules.
   */
  static MEMBER_DATA = ShopData.MEMBER_DATA;

  /**
   * The page's store, once MyShop.start() made it.
   */
  static page = null;

  /**
   * Choose where the shop is kept and read it.
   *
   * :param stores: {local, session}: localStorage and sessionStorage, or stand-ins; either
   *   may be null when the browser refuses it.
   */
  constructor(stores = {}) {
    this.events = new EventTarget();
    this.stores = {local: stores.local || null, session: stores.session || null};
    this.kept = "memory";
    this.storage = null;
    for (const name of ["local", "session"]) {
      if (MyShop.works(this.stores[name])) {
        this.kept = name;
        this.storage = this.stores[name];
        break;
      }
    }
    this.memory = null;
    this.current = this.read();
    // A shop saved while local storage was full went to session storage (write()).
    if (!this.current && this.kept === "local" && MyShop.works(this.stores.session)) {
      let saved = null;
      try {
        saved = MyShop.parse(this.stores.session.getItem(MyShop.KEY));
      } catch (error) {
        saved = null;
      }
      if (saved) {
        this.kept = "session";
        this.storage = this.stores.session;
        this.current = saved;
      }
    }
  }

  /**
   * Make the page's store, once, from this browser's storage, and follow other tabs.
   *
   * :return: The store.
   */
  static start() {
    if (MyShop.page) {
      return MyShop.page;
    }
    MyShop.page = new MyShop(MyShop.browserStores());
    if (typeof addEventListener === "function") {
      addEventListener("storage", (event) => MyShop.page.onStorage(event));
    }
    return MyShop.page;
  }

  /**
   * This browser's localStorage and sessionStorage. Reading either can throw when the
   * browser blocks storage; that one is then null.
   *
   * :return: {local, session}.
   */
  static browserStores() {
    const get = (name) => {
      try {
        return globalThis[name] || null;
      } catch (error) {
        return null;
      }
    };
    return {local: get("localStorage"), session: get("sessionStorage")};
  }

  /**
   * Say whether a storage object can be written and read now.
   *
   * :param store: The storage object, or null.
   * :return: True when it can.
   */
  static works(store) {
    if (!store) {
      return false;
    }
    const probe = `${MyShop.KEY}.probe`;
    try {
      store.setItem(probe, "1");
      const ok = store.getItem(probe) === "1";
      store.removeItem(probe);
      return ok;
    } catch (error) {
      return false;
    }
  }

  /**
   * Read a kept record: only one this version wrote, whose data passes the generator's
   * checks and is not marked sample.
   *
   * :param text: The stored text, or null.
   * :return: The record, or null.
   */
  static parse(text) {
    if (typeof text !== "string" || !text) {
      return null;
    }
    let record;
    try {
      record = JSON.parse(text);
    } catch (error) {
      return null;
    }
    if (!MyShop.isRecord(record)) {
      return null;
    }
    return record;
  }

  /**
   * Say whether a record is one this version keeps.
   *
   * :param record: The record.
   * :return: True when it is.
   */
  static isRecord(record) {
    return Boolean(record && typeof record === "object" && record.v === MyShop.VERSION
      && typeof record.openedAt === "string" && typeof record.updatedAt === "string"
      && MyShop.problems(record.data).length === 0);
  }

  /**
   * Check a shop's member data: the generator's checks, and sample must be false.
   *
   * :param data: The member data.
   * :return: The problems, empty when it can be kept.
   */
  static problems(data) {
    if (!data || typeof data !== "object") {
      return ["the shop has no data."];
    }
    const problems = MyShop.MEMBER_DATA.validate(data, data.handle);
    if (data.sample !== false) {
      problems.push("\"sample\" must be false: a shop opened here is the visitor's own.");
    }
    return problems;
  }

  /**
   * Read the shop from where it is kept.
   *
   * :return: The record, or null.
   */
  read() {
    if (!this.storage) {
      return this.memory;
    }
    try {
      return MyShop.parse(this.storage.getItem(MyShop.KEY));
    } catch (error) {
      return null;
    }
  }

  /**
   * Keep a record. When the storage refuses it (full, or turned off since), the next place
   * keeps it: session storage, then memory.
   *
   * :param record: The record.
   */
  write(record) {
    const text = JSON.stringify(record);
    while (this.storage) {
      try {
        this.storage.setItem(MyShop.KEY, text);
        return;
      } catch (error) {
        try {
          this.storage.removeItem(MyShop.KEY);
        } catch (ignored) {
          // Nothing more to do: the old copy stays unreadable to this store.
        }
        const next = this.kept === "local" && MyShop.works(this.stores.session) ? "session" : "memory";
        this.kept = next;
        this.storage = next === "session" ? this.stores.session : null;
      }
    }
    this.memory = record;
  }

  /**
   * Open the shop: keep its data for the first time.
   *
   * :param data: The member data, checked.
   * :param now: When, a Date; the clock by default.
   * :return: The record.
   * :raises Error: When a shop is already open, or the data does not pass the checks.
   */
  open(data, now = new Date()) {
    if (this.current) {
      throw new Error("A shop is already open in this browser.");
    }
    MyShop.mustPass(data);
    const at = now.toISOString();
    const record = {v: MyShop.VERSION, openedAt: at, updatedAt: at, data: MyShop.copy(data)};
    this.write(record);
    this.current = record;
    this.emit("open", "this-tab");
    return MyShop.copy(record);
  }

  /**
   * Save changes to the open shop. Its handle stays the one it opened with, so whatever
   * already names it keeps working.
   *
   * :param data: The member data, checked.
   * :param now: When, a Date; the clock by default.
   * :return: The record.
   * :raises Error: When no shop is open, or the data does not pass the checks.
   */
  save(data, now = new Date()) {
    if (!this.current) {
      throw new Error("No shop is open in this browser.");
    }
    const kept = {...MyShop.copy(data), handle: this.current.data.handle};
    MyShop.mustPass(kept);
    const record = {...this.current, updatedAt: now.toISOString(), data: kept};
    this.write(record);
    this.current = record;
    this.emit("save", "this-tab");
    return MyShop.copy(record);
  }

  /**
   * Remove the shop from this browser.
   */
  remove() {
    if (this.storage) {
      try {
        this.storage.removeItem(MyShop.KEY);
      } catch (error) {
        // A store that refuses even this has nothing of ours to remove.
      }
    }
    this.memory = null;
    this.current = null;
    this.emit("remove", "this-tab");
  }

  /**
   * The shop's member data.
   *
   * :return: A copy, or null when no shop is open.
   */
  data() {
    return this.current ? MyShop.copy(this.current.data) : null;
  }

  /**
   * The shop's record.
   *
   * :return: {v, openedAt, updatedAt, data}, a copy, or null.
   */
  record() {
    return this.current ? MyShop.copy(this.current) : null;
  }

  /**
   * Quote a piece of work from the shop's own data, with the member template's
   * MemberRules.quote(), as a member's page and agent do.
   *
   * :param args: {packageId, size or hours, deadline, notBefore, label}, as MemberRules.quote.
   * :param now: Optional: the moment, as MemberRules.quote takes it.
   * :return: The quote, or null when no shop is open.
   */
  quote(args, now) {
    return this.current ? MemberRules.quote(this.current.data, args, now) : null;
  }

  /**
   * Another tab changed the storage: read the shop again.
   *
   * :param event: The "storage" event.
   */
  onStorage(event) {
    if (!this.storage || (event.key !== null && event.key !== MyShop.KEY)) {
      return;
    }
    if (event.storageArea && event.storageArea !== this.storage) {
      return;
    }
    this.current = this.read();
    this.emit("change", "other-tab");
  }

  /**
   * Tell listeners what happened: the event itself, then "change".
   *
   * :param type: "open", "save", "remove" or "change".
   * :param source: "this-tab" or "other-tab".
   */
  emit(type, source) {
    const detail = () => ({type: type, record: this.record(), data: this.data(), kept: this.kept, source: source});
    if (type !== "change") {
      this.events.dispatchEvent(new CustomEvent(type, {detail: detail()}));
    }
    this.events.dispatchEvent(new CustomEvent("change", {detail: detail()}));
  }

  /**
   * Refuse data that does not pass the checks.
   *
   * :param data: The member data.
   * :raises Error: With the first problem.
   */
  static mustPass(data) {
    const problems = MyShop.problems(data);
    if (problems.length) {
      throw new Error(`The shop's data does not pass the checks: ${problems[0]}`);
    }
  }

  /**
   * Copy plain data.
   *
   * :param value: JSON data.
   * :return: A deep copy.
   */
  static copy(value) {
    return JSON.parse(JSON.stringify(value));
  }
}
