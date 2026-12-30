// The register: one small file that says which names are taken until when, by the hash of whose
// token, and what this month's writes and today's saves are. It is what lets the service
// - answer an address nobody has without reading anything of a shop's;
// - hold the limits although a function keeps nothing between two calls: the counts are in the file
//   every save writes anyway, so they cost no write of their own;
// - stop before the plan's monthly amount of writes is used up (limits.mjs).
//
//   {v: 1, closed: false,
//    live: {"noor": [expiresAt, tokenHash]},       times in milliseconds
//    barred: {"name": until},                      names the operator took down
//    spent: {"2026-12-30": 4},                     writes of a file, by day (UTC)
//    today: {day: "2026-12-30", saves: 2, nets: {"<keyed hash>": [new shops, saves]}}}
//
// It holds nothing a maker typed but the shop's name, no token and no network address: a network
// is a hash made with the service's own secret and the day (shops.mjs), and is dropped the day
// after. Everything here is pure; shops.mjs reads and writes the file.
import {
  DAY, KEEP_DAYS, MAX_LIVE, MONTH_DAYS, NEW_PER_NETWORK, REMOVE_WRITES, SAVES_PER_DAY, SAVES_PER_NETWORK, SAVE_WRITES,
  WRITES_PER_MONTH,
} from "./limits.mjs";
import { ShopAddress } from "../../../sites/desk/js/shop-address.js";

/**
 * A refusal: the HTTP status, a code for the desk's own words, and a sentence for anyone else.
 *
 * :param status: The status.
 * :param code: The code.
 * :param message: The sentence.
 * :return: {ok: false, status, code, message}.
 */
export function refusal(status, code, message) {
  return {ok: false, status: status, code: code, message: message};
}

/**
 * The day a time is in, in UTC.
 *
 * :param nowMs: The time.
 * :return: "YYYY-MM-DD".
 */
export function dayOf(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Reads and changes the register's contents.
 */
export class Register {
  /**
   * :param value: The parsed file, or null when there is none yet.
   * :raises Error: When it is not a register. Nothing is then guessed: no shop is saved over it.
   */
  constructor(value) {
    if (value === null) {
      value = {v: 1, closed: false, live: {}, barred: {}, spent: {}, today: {day: "", saves: 0, nets: {}}};
    }
    const table = (node) => node !== null && typeof node === "object" && !Array.isArray(node);
    const good = table(value) && value.v === 1 && typeof value.closed === "boolean" && table(value.live) && table(value.barred)
      && table(value.spent) && table(value.today) && table(value.today.nets) && Number.isInteger(value.today.saves)
      && Object.entries(value.live).every(([name, entry]) => ShopAddress.isName(name) && Array.isArray(entry)
        && entry.length === 2 && Number.isInteger(entry[0]) && /^[A-Za-z0-9_-]{43}$/.test(entry[1]))
      && Object.values(value.spent).every((count) => Number.isInteger(count) && count >= 0);
    if (!good) {
      throw new Error("The register is not one this service wrote.");
    }
    // A Map: no name of a shop, such as "constructor", can meet one an object has by itself.
    this.live = new Map(Object.entries(value.live));
    this.barred = new Map(Object.entries(value.barred));
    this.spent = new Map(Object.entries(value.spent));
    this.today = {day: value.today.day, saves: value.today.saves, nets: new Map(Object.entries(value.today.nets))};
    this.closed = value.closed;
  }

  /**
   * Read a register's text.
   *
   * :param text: The file's text, or null when there is no file.
   * :return: The Register.
   * :raises Error: When it is not one.
   */
  static read(text) {
    return new Register(text === null ? null : JSON.parse(text));
  }

  /**
   * The file's text.
   *
   * :return: The text.
   */
  text() {
    return JSON.stringify({
      v: 1,
      closed: this.closed,
      live: Object.fromEntries(this.live),
      barred: Object.fromEntries(this.barred),
      spent: Object.fromEntries(this.spent),
      today: {day: this.today.day, saves: this.today.saves, nets: Object.fromEntries(this.today.nets)},
    });
  }

  /**
   * Drop what is over: shops past their time, names no longer barred, days that left the month,
   * and yesterday's counts and networks.
   *
   * :param nowMs: The time.
   * :return: The names of the shops dropped, whose files are to be removed.
   */
  tidy(nowMs) {
    const ended = [];
    for (const [name, [expiresAt]] of this.live) {
      if (expiresAt <= nowMs) {
        ended.push(name);
        this.live.delete(name);
      }
    }
    for (const [name, until] of this.barred) {
      if (until <= nowMs) {
        this.barred.delete(name);
      }
    }
    const first = dayOf(nowMs - (MONTH_DAYS - 1) * DAY);
    for (const day of this.spent.keys()) {
      if (day < first) {
        this.spent.delete(day);
      }
    }
    const day = dayOf(nowMs);
    if (this.today.day !== day) {
      this.today = {day: day, saves: 0, nets: new Map()};
    }
    return ended;
  }

  /**
   * The writes used in the last MONTH_DAYS days, as counted here.
   *
   * :return: The number.
   */
  writes() {
    return [...this.spent.values()].reduce((sum, count) => sum + count, 0);
  }

  /**
   * Count writes on today.
   *
   * :param count: How many.
   * :param nowMs: The time.
   */
  spend(count, nowMs) {
    const day = dayOf(nowMs);
    this.spent.set(day, (this.spent.get(day) || 0) + count);
  }

  /**
   * The shop at a name, when it is online.
   *
   * :param name: The name.
   * :param nowMs: The time.
   * :return: {expiresAt, hash}, or null.
   */
  shop(name, nowMs) {
    const entry = this.live.get(name);
    return entry && entry[0] > nowMs ? {expiresAt: entry[0], hash: entry[1]} : null;
  }

  /**
   * Say whether a save may go ahead. tidy() comes first.
   *
   * :param save: {name, hash, net, nowMs}: the shop's name, the hash of the token sent, and the
   *   sender's network, hashed.
   * :return: {ok: true, isNew} or a refusal().
   */
  maySave({name, hash, net, nowMs}) {
    const shop = this.shop(name, nowMs);
    if (shop && shop.hash !== hash) {
      return refusal(409, "taken", "That address is taken. Choose another.");
    }
    if (this.barred.has(name)) {
      return refusal(409, "taken", "That address is not available. Choose another.");
    }
    if (this.closed) {
      return refusal(503, "closed", "Putting shops online is paused. Shops that are online stay online.");
    }
    const isNew = shop === null;
    if (isNew && this.live.size >= MAX_LIVE) {
      return refusal(503, "full", "Every place for shops is taken. Try again another day.");
    }
    const [opened, saves] = this.today.nets.get(net) || [0, 0];
    if ((isNew && opened >= NEW_PER_NETWORK) || saves >= SAVES_PER_NETWORK) {
      return refusal(429, "network", "Too many shops saved from your network today. Try again tomorrow.");
    }
    // What is left must still pay for taking every shop offline, this one too.
    const after = this.writes() + SAVE_WRITES + (this.live.size + (isNew ? 1 : 0)) * REMOVE_WRITES;
    if (this.today.saves >= SAVES_PER_DAY || after > WRITES_PER_MONTH) {
      return refusal(503, "busy", "No more shops can be saved for now. Try again another day.");
    }
    return {ok: true, isNew: isNew};
  }

  /**
   * Take a save down, after maySave() said yes.
   *
   * :param save: As maySave().
   * :return: When the shop's time is over, in milliseconds.
   */
  save({name, hash, net, nowMs}) {
    const isNew = this.shop(name, nowMs) === null;
    const expiresAt = nowMs + KEEP_DAYS * DAY;
    this.live.set(name, [expiresAt, hash]);
    const [opened, saves] = this.today.nets.get(net) || [0, 0];
    this.today.nets.set(net, [opened + (isNew ? 1 : 0), saves + 1]);
    this.today.saves += 1;
    this.spend(SAVE_WRITES, nowMs);
    return expiresAt;
  }

  /**
   * Take a shop out.
   *
   * :param name: Its name.
   * :param nowMs: The time.
   * :param bar: True to keep the name from being taken again for KEEP_DAYS (the operator's).
   */
  remove(name, nowMs, bar = false) {
    this.live.delete(name);
    if (bar) {
      this.barred.set(name, nowMs + KEEP_DAYS * DAY);
    }
    this.spend(REMOVE_WRITES, nowMs);
  }
}
