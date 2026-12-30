// The shops visitors put online: saving one, taking it offline, showing it, and clearing away
// those whose time is over. Everything that decides is here, and nothing here knows where it runs:
// the store, the clock, the secret and what tells the CDN are given to it.
//
// The store keeps two kinds of files (folder-store.mjs on one computer and in the tests,
// deploy/blob-store.mjs on Vercel):
//   register.json        who has which name until when, and the counts (register.mjs)
//   shops/<name>.json    one shop: {v, name, savedAt, expiresAt, data}
// and has these methods, each of which may throw when the store cannot be reached:
//   read(key)            {text, tag} or null; may be up to STORE_SECONDS old; costs little or nothing
//   readFresh(key)       the same, never old
//   write(key, text, on) on: {tag} replaces that very copy, {isNew: true} only when there is none,
//                        nothing replaces whatever is there. False when "on" does not hold.
//   remove(key)          removes it; nothing happens when there is none
//
// The right to change a shop is a random token made in its maker's browser. Only its SHA-256 is
// kept, in the register. Whoever has the token may save the shop and take it offline; there is no
// account and no way to get a lost token back, so a shop whose maker lost theirs goes offline when
// its time is over, or by the operator's hand.
//
// The order of the writes: a save changes the register first (the name is then its maker's), and the
// shop's file second; if the second fails, the same save sent again puts it right. Taking a shop
// offline removes the file first and changes the register second, so what the maker typed is gone
// even if the second fails, and the token still works to try again.
import { createHash, createHmac, randomInt } from "node:crypto";
import { ShopAddress } from "../../../sites/desk/js/shop-address.js";
import { readShop } from "./input.mjs";
import { MEMO_SECONDS } from "./limits.mjs";
import { isKept, keptNames } from "./names.mjs";
import { dayOf, refusal, Register } from "./register.mjs";

/**
 * The register's file.
 */
export const REGISTER = "register.json";

/**
 * How many times a change of the register is tried when another one came first.
 */
const TRIES = 3;

/**
 * How many shops' files are kept made, in this process.
 */
const KEPT_PAGES = 50;

/**
 * The file one shop is kept in.
 *
 * :param name: The shop's name.
 * :return: The key.
 */
export function shopKey(name) {
  if (!ShopAddress.isName(name)) {
    throw new Error("Not a shop's name.");
  }
  return `shops/${name}.json`;
}

/**
 * A token's hash, as the register keeps it.
 *
 * :param token: The token.
 * :return: Its SHA-256, in base64url.
 */
export function tokenHash(token) {
  return createHash("sha256").update(token).digest("base64url");
}

/**
 * Keeps and shows the shops that are online.
 */
export class Shops {
  /**
   * :param parts: {store, pages, kept, secret, now, forget, memoSeconds}: the store, the
   *   ShopPages, the names of Guild Street's own addresses, the service's secret (it makes the
   *   networks' hashes; without one nothing can be saved), () => the time in milliseconds, what
   *   drops the CDN's copies of one shop (async (name) => {}), and how long this process may
   *   answer from what it read.
   */
  constructor(parts) {
    this.store = parts.store;
    this.pages = parts.pages;
    this.names = keptNames(parts.kept);
    this.secret = parts.secret || "";
    this.now = parts.now || (() => Date.now());
    this.forget = parts.forget || (async () => {});
    this.memoSeconds = parts.memoSeconds === undefined ? MEMO_SECONDS : parts.memoSeconds;
    this.memo = new Map();
    this.made = new Map();
    this.changing = Promise.resolve();
  }

  /**
   * A network as the register counts it: a hash made with the secret and the day, so the file does
   * not say who saved what, and tomorrow's is another.
   *
   * :param network: The network (services/arbiter/src/address-guard.mjs, callerNetwork()).
   * :param nowMs: The time.
   * :return: The hash.
   */
  netHash(network, nowMs) {
    return createHmac("sha256", this.secret).update(`${dayOf(nowMs)} ${network}`).digest("base64url").slice(0, 16);
  }

  /**
   * Read a file, or answer from what was read within memoSeconds. Asked twice at once, it is read
   * once.
   *
   * :param key: The file.
   * :return: Its text, or null.
   */
  read(key) {
    const now = this.now();
    const had = this.memo.get(key);
    if (had && had.until > now) {
      return had.text;
    }
    const text = this.store.read(key).then((found) => (found ? found.text : null));
    this.remember(key, text);
    text.catch(() => this.memo.delete(key));
    return text;
  }

  /**
   * Keep what a file says for memoSeconds, the last KEPT_PAGES files.
   *
   * :param key: The file.
   * :param text: A promise of its text, or null.
   */
  remember(key, text) {
    this.memo.delete(key);
    this.memo.set(key, {text: text, until: this.now() + this.memoSeconds * 1000});
    if (this.memo.size > KEPT_PAGES) {
      this.memo.delete(this.memo.keys().next().value);
    }
  }

  /**
   * Change the register: decide on it as it is now, and write it back only if nobody else did in
   * between. One change at a time in this process, so they do not get in each other's way.
   *
   * It is decided first on the copy that costs nothing, which has this process's last change in it.
   * So whoever is over a limit, wants a name that is taken or has a wrong token is refused without
   * an operation that counts against the plan, however often and however fast they ask.
   *
   * :param decide: (register, nowMs) => {ok: true, ...} after changing it, or a refusal(). With
   *   "clear", the names in it have their files removed before the register is written.
   * :return: What decide() gave, or a refusal when others kept coming first.
   */
  change(decide) {
    const next = this.changing.then(async () => {
      const early = Register.read(await this.read(REGISTER));
      early.tidy(this.now());
      const guess = decide(early, this.now());
      if (!guess.ok) {
        return guess;
      }
      for (let tries = 0; tries < TRIES; tries += 1) {
        const nowMs = this.now();
        const found = await this.store.readFresh(REGISTER);
        const register = Register.read(found ? found.text : null);
        const ended = register.tidy(nowMs);
        const result = decide(register, nowMs);
        if (!result.ok) {
          this.remember(REGISTER, Promise.resolve(found ? found.text : null));
          return result;
        }
        await this.clear(result.clear || []);
        // A write that came too late may count against the plan's amount too.
        register.spend(tries, nowMs);
        const text = register.text();
        if (await this.store.write(REGISTER, text, found ? {tag: found.tag} : {isNew: true})) {
          this.remember(REGISTER, Promise.resolve(text));
          // An ended shop's name may have been taken again by this very change.
          await this.clear(ended.filter((name) => !register.live.has(name)));
          return result;
        }
        await new Promise((resolve) => setTimeout(resolve, randomInt(50, 250)));
      }
      return refusal(503, "again", "Too many shops are being saved right now. Try again in a minute.");
    });
    this.changing = next.catch(() => {});
    return next;
  }

  /**
   * Remove shops' files, and the CDN's copies of their pages.
   *
   * :param names: The shops' names.
   */
  async clear(names) {
    for (const name of names) {
      await this.store.remove(shopKey(name));
      this.remember(shopKey(name), Promise.resolve(null));
      await this.drop(name);
    }
  }

  /**
   * Have the CDN drop its copies of a shop's pages. When it cannot, they go by themselves within
   * the time the page gives (OFFLINE_MINUTES), so nothing else fails for it.
   *
   * :param name: The shop's name.
   */
  async drop(name) {
    try {
      await this.forget(name);
    } catch (error) {
      console.error(`the CDN did not drop a shop's copies: ${error.name}`);
    }
  }

  /**
   * Put a shop online, or save it again.
   *
   * :param save: {name, token, network, sent}: the name in the address, the maker's token, the
   *   sender's network, and the request's body, parsed.
   * :return: {ok: true, isNew, savedAt, expiresAt} (times in milliseconds) or a refusal().
   */
  async save({name, token, network, sent}) {
    if (!this.secret) {
      return refusal(503, "closed", "This service has no secret yet, so nothing can be saved.");
    }
    if (isKept(name, this.names)) {
      return refusal(409, "taken", "That address is taken. Choose another.");
    }
    const read = readShop(sent, name);
    if (!read.ok) {
      return refusal(422, "data", read.why);
    }
    const hash = tokenHash(token);
    const saved = await this.change((register, nowMs) => {
      const ask = {name: name, hash: hash, net: this.netHash(network, nowMs), nowMs: nowMs};
      const may = register.maySave(ask);
      return may.ok ? {ok: true, isNew: may.isNew, savedAt: nowMs, expiresAt: register.save(ask)} : may;
    });
    if (!saved.ok) {
      return saved;
    }
    const text = JSON.stringify({v: 1, name: name, savedAt: saved.savedAt, expiresAt: saved.expiresAt, data: read.data});
    await this.store.write(shopKey(name), text);
    this.remember(shopKey(name), Promise.resolve(text));
    await this.drop(name);
    // Taken offline from another tab while this was being written: nothing typed may stay behind.
    if (!Register.read(await this.read(REGISTER)).live.has(name)) {
      await this.clear([name]);
    }
    return saved;
  }

  /**
   * Take a shop offline and remove what was kept of it, at its maker's word.
   *
   * :param remove: {name, token}.
   * :return: {ok: true} or a refusal(). "gone" when no shop is there: a shop put online within the
   *   last minute can be missing from the copy this is first decided on, which the maker's page
   *   knows (js/online-shop.js).
   */
  async remove({name, token}) {
    const hash = tokenHash(token);
    const done = await this.change((register, nowMs) => {
      const shop = register.shop(name, nowMs);
      if (!shop) {
        return refusal(404, "gone", "No shop is online at that address.");
      }
      if (shop.hash !== hash) {
        return refusal(403, "not-yours", "This is not that shop's token.");
      }
      register.remove(name, nowMs);
      return {ok: true, clear: [name]};
    });
    if (done.ok) {
      await this.drop(name);
    }
    return done.ok ? {ok: true} : done;
  }

  /**
   * One file of a shop that is online.
   *
   * :param name: The shop's name.
   * :param path: The path in its site, "" for the page.
   * :return: {file, text}, or null when there is no such shop or file. An address no shop may
   *   have, or a file no shop has, is answered without the store; a name nobody has, from the
   *   register alone.
   */
  async show(name, path) {
    const file = this.pages.ownFile(name, path);
    if (file === null || isKept(name, this.names)) {
      return null;
    }
    const nowMs = this.now();
    if (!Register.read(await this.read(REGISTER)).shop(name, nowMs)) {
      return null;
    }
    const text = await this.read(shopKey(name));
    const shop = text === null ? null : JSON.parse(text);
    if (shop === null || shop.v !== 1 || shop.name !== name || !(shop.expiresAt > nowMs)) {
      return null;
    }
    return {file: file, text: this.site(text, shop.data).get(file)};
  }

  /**
   * Every file of a shop's own, made once for each of the last KEPT_PAGES shops asked for: a visit
   * asks for about five.
   *
   * :param text: The shop's file, as kept.
   * :param data: The member data in it.
   * :return: A Map of path to text.
   */
  site(text, data) {
    let files = this.made.get(text);
    if (!files) {
      files = this.pages.files(data);
      this.made.set(text, files);
      if (this.made.size > KEPT_PAGES) {
        this.made.delete(this.made.keys().next().value);
      }
    }
    return files;
  }

  /**
   * Remove the shops whose time is over, once a day. Every other change does it as well, so this
   * writes only when there is one.
   *
   * :return: {ok: true, ended}: how many there were.
   */
  async sweep() {
    const ended = Register.read(await this.read(REGISTER)).tidy(this.now()).length;
    if (!ended) {
      return {ok: true, ended: 0};
    }
    const done = await this.change((register, nowMs) => {
      register.spend(1, nowMs);
      return {ok: true};
    });
    return done.ok ? {ok: true, ended: ended} : done;
  }

  /**
   * What the operator may do (scripts/operator.mjs).
   *
   * :param order: {do, name}: "status"; "delete", which takes the shop at "name" offline, removes
   *   what was kept of it and keeps the name from being taken again for a while; "close", which
   *   stops every save; or "open".
   * :return: {ok: true, ...} or a refusal().
   */
  async operate(order) {
    const what = order && order.do;
    if (what === "status") {
      const found = await this.store.readFresh(REGISTER);
      const register = Register.read(found ? found.text : null);
      register.tidy(this.now());
      return {
        ok: true,
        closed: register.closed,
        shops: [...register.live].map(([name, [expiresAt]]) => ({name: name, until: new Date(expiresAt).toISOString()})),
        barred: [...register.barred.keys()],
        savesToday: register.today.saves,
        writesThisMonth: register.writes(),
      };
    }
    if (what === "close" || what === "open") {
      return this.change((register, nowMs) => {
        register.closed = what === "close";
        register.spend(1, nowMs);
        return {ok: true, closed: register.closed};
      });
    }
    if (what === "delete" && ShopAddress.isName(order.name)) {
      const done = await this.change((register, nowMs) => {
        const was = register.shop(order.name, nowMs) !== null;
        register.remove(order.name, nowMs, true);
        return {ok: true, wasOnline: was, clear: [order.name]};
      });
      await this.drop(order.name);
      return done.ok ? {ok: true, wasOnline: done.wasOnline} : done;
    }
    return refusal(422, "order", "Say \"status\", \"close\", \"open\", or \"delete\" with a shop's name.");
  }
}
