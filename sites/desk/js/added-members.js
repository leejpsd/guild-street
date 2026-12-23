// The members the visitor added by their site's address (js/add-member.js), kept in this
// browser only, the way the visitor's shop is kept (js/my-shop.js): nothing is sent anywhere,
// and nobody else sees the list.
//
// - One list per browser, under localStorage["guildstreet.added"]: {v: 1, members: [{site,
//   addedAt, data}]}, data being the member.json their site served when added. Storage off or
//   full: sessionStorage, which lasts until the tab is closed; failing that, memory, which lasts
//   until the page is left or reloaded. kept says which.
// - Read back only what still passes: each site an address this page may read
//   (MemberAddress.normalize()), each data file the generator's checks, no handle the board
//   keeps or another member has, no site twice, at most Directory.MAX_ADDED.
// - The data is only for the board's cards and default matching: every round reads the member's
//   site again (get_profile, quote_work), and Tally House reads their member.json itself.
// No DOM: storage objects are passed in, so tests give stand-ins.
import { Directory } from "./directory.js";
import { MemberAddress } from "./member-address.js";
import { ShopData } from "./shop-data.js";

/**
 * The members added by address, in this browser's storage.
 */
export class AddedMembers {
  /**
   * The storage key.
   */
  static KEY = "guildstreet.added";

  /**
   * The record's version.
   */
  static VERSION = 1;

  /**
   * Choose where the list is kept and read it.
   *
   * :param stores: {local, session}: localStorage and sessionStorage, or stand-ins; either
   *   may be null when the browser refuses it.
   * :param pageUrl: This page's address, for the address rules.
   */
  constructor(stores = {}, pageUrl = "") {
    this.stores = {local: stores.local || null, session: stores.session || null};
    this.pageUrl = pageUrl;
    this.kept = "memory";
    this.storage = null;
    for (const name of ["local", "session"]) {
      if (AddedMembers.works(this.stores[name])) {
        this.kept = name;
        this.storage = this.stores[name];
        break;
      }
    }
    this.memory = [];
    this.members = this.read();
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
    const probe = `${AddedMembers.KEY}.probe`;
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
   * Keep only the members that still pass, in order (see the file's comment).
   *
   * :param list: The kept members, each {site, addedAt, data}.
   * :param pageUrl: This page's address.
   * :return: The members that pass, copies.
   */
  static passing(list, pageUrl) {
    const kept = [];
    if (!Array.isArray(list)) {
      return kept;
    }
    for (const item of list) {
      if (kept.length >= Directory.MAX_ADDED || !item || typeof item !== "object" || typeof item.site !== "string" || typeof item.addedAt !== "string") {
        continue;
      }
      const address = MemberAddress.normalize(item.site, pageUrl);
      const data = item.data;
      if (!address.ok || address.site !== item.site || !data || typeof data !== "object"
        || MemberAddress.CHECK.problems(data, typeof data.handle === "string" ? data.handle : "").length) {
        continue;
      }
      const handle = data.handle;
      if (handle === Directory.YOURS || ShopData.RESERVED.includes(handle)
        || Directory.MEMBERS.some((member) => member.handle === handle || member.siteUrl === item.site)
        || kept.some((other) => other.data.handle === handle || other.site === item.site)) {
        continue;
      }
      kept.push(JSON.parse(JSON.stringify({site: item.site, addedAt: item.addedAt, data: data})));
    }
    return kept;
  }

  /**
   * Read a kept list: only one this version wrote.
   *
   * :param text: The stored text, or null.
   * :param pageUrl: This page's address.
   * :return: The members that pass.
   */
  static parse(text, pageUrl) {
    if (typeof text !== "string" || !text) {
      return [];
    }
    let record;
    try {
      record = JSON.parse(text);
    } catch (error) {
      return [];
    }
    if (!record || typeof record !== "object" || record.v !== AddedMembers.VERSION) {
      return [];
    }
    return AddedMembers.passing(record.members, pageUrl);
  }

  /**
   * Read the list from where it is kept.
   *
   * :return: The members that pass.
   */
  read() {
    if (!this.storage) {
      return AddedMembers.passing(this.memory, this.pageUrl);
    }
    try {
      return AddedMembers.parse(this.storage.getItem(AddedMembers.KEY), this.pageUrl);
    } catch (error) {
      return [];
    }
  }

  /**
   * Keep the list. When the storage refuses it (full, or turned off since), the next place
   * keeps it: session storage, then memory.
   */
  write() {
    const text = JSON.stringify({v: AddedMembers.VERSION, members: this.members});
    while (this.storage) {
      try {
        this.storage.setItem(AddedMembers.KEY, text);
        return;
      } catch (error) {
        try {
          this.storage.removeItem(AddedMembers.KEY);
        } catch (ignored) {
          // Nothing more to do.
        }
        const next = this.kept === "local" && AddedMembers.works(this.stores.session) ? "session" : "memory";
        this.kept = next;
        this.storage = next === "session" ? this.stores.session : null;
      }
    }
    this.memory = JSON.parse(text).members;
  }

  /**
   * Keep one more member, as MemberAddress.read() found them.
   *
   * :param found: {site, data}.
   * :param now: When, a Date; the clock by default.
   * :return: True when kept; false when the list is full, or has that site or handle.
   */
  add(found, now = new Date()) {
    const next = AddedMembers.passing([...this.members, {site: found.site, addedAt: now.toISOString(), data: found.data}], this.pageUrl);
    if (next.length !== this.members.length + 1) {
      return false;
    }
    this.members = next;
    this.write();
    return true;
  }

  /**
   * Forget one member.
   *
   * :param site: Their site's address.
   * :return: True when they were in the list.
   */
  remove(site) {
    const next = this.members.filter((member) => member.site !== site);
    if (next.length === this.members.length) {
      return false;
    }
    this.members = next;
    this.write();
    return true;
  }

  /**
   * The members' directory entries, in the order added (Directory.addedFrom()).
   *
   * :return: The entries.
   */
  entries() {
    return this.members.map((member) => Directory.addedFrom(member.data, member.site));
  }
}
