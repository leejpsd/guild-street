// Where a shop is once its maker has put it online, and how long it stays there: the one place
// both the desk and the publishing service (services/shops/) read it from.
//
// The address is a pattern with {name} in it, shared/site-addresses.json "shops.address". Two
// forms work, and only that line says which one is used:
//   https://{name}.guildstreet.site/        a host of its own for every shop (the default)
//   https://shops.guildstreet.site/{name}/  every shop in a folder of one host (the fallback,
//                                           and what runs on one computer)
// The first gives every shop an origin of its own, as a member's site has. In the second all
// shops share one: services/shops/README.md, "The two address forms", says what that costs.
//
// The name is the shop's handle, so the generator's rule for handles holds: 2 to 30 letters
// a to z and digits, starting with a letter. That also makes it a host name, a folder's name and
// a file's name as it is, and leaves no letter of another script to pass for one of these.
// No DOM, no storage, no network.

/**
 * How many days a shop stays online after it was last saved.
 */
export const KEEP_DAYS = 60;

/**
 * How many minutes a page taken offline may still show in the worst case, when every copy kept
 * on the way was made at the last moment (services/shops/src/limits.mjs adds them up, and its
 * tests fail when the sum is more).
 */
export const OFFLINE_MINUTES = 5;

/**
 * Works out the addresses of the shops that are online.
 */
export class ShopAddress {
  /**
   * What a name may be, the generator's rule for handles (shared/member-data.mjs).
   */
  static NAME = /^[a-z][a-z0-9]{1,29}$/;

  /**
   * :param places: {service, address}: the publishing service's base URL, and the pattern of
   *   the shops' addresses, both ending in "/".
   * :raises Error: When the pattern has neither of the two forms.
   */
  constructor(places) {
    const parts = String(places.address).split("{name}");
    if (parts.length !== 2) {
      throw new Error("The shops' address must have {name} in it once.");
    }
    this.service = places.service;
    this.address = places.address;
    this.before = parts[0];
    this.after = parts[1];
    const host = /^https:\/\/$/.test(this.before) && /^\.[a-z0-9.-]+\/$/.test(this.after);
    const folder = /^https?:\/\/[^/]+\/$/.test(this.before) && this.after === "/";
    if (!host && !folder) {
      throw new Error("The shops' address must be https://{name}.<host>/ or http(s)://<host>/{name}/.");
    }
    this.ownHost = host;
  }

  /**
   * Say whether a text can be a shop's name.
   *
   * :param name: The text.
   * :return: True when it can.
   */
  static isName(name) {
    return typeof name === "string" && ShopAddress.NAME.test(name);
  }

  /**
   * What a typed name becomes: lower case, with the spaces around it gone.
   *
   * :param text: As typed.
   * :return: The name, which isName() still has to check.
   */
  static tidy(text) {
    return String(text).trim().toLowerCase();
  }

  /**
   * The address of a shop.
   *
   * :param name: The shop's name.
   * :return: The base URL of its site.
   * :raises Error: When the name is not one.
   */
  url(name) {
    if (!ShopAddress.isName(name)) {
      throw new Error("A shop's name is 2 to 30 letters a to z and digits, starting with a letter.");
    }
    return `${this.before}${name}${this.after}`;
  }

  /**
   * The address as a person reads it, without the scheme and the last slash.
   *
   * :param name: The shop's name.
   * :return: Such as "noor.guildstreet.site".
   */
  shown(name) {
    return ShopAddress.bare(this.url(name));
  }

  /**
   * What stands before and after the name in the address, for the field the name is typed in.
   *
   * :return: {before, after}, such as {before: "", after: ".guildstreet.site"}.
   */
  around() {
    return {
      before: this.before.replace(/^https?:\/\//, ""),
      after: this.after.replace(/\/$/, ""),
    };
  }

  /**
   * An address without its scheme and last slash.
   *
   * :param url: The address.
   * :return: The text.
   */
  static bare(url) {
    return String(url).replace(/^https?:\/\//, "").replace(/\/$/, "");
  }

  /**
   * Where the service keeps one shop: the address its maker's browser saves it to and takes it
   * offline at.
   *
   * :param name: The shop's name.
   * :return: The address.
   */
  apiUrl(name) {
    this.url(name);
    return `${this.service}v1/shops/${name}`;
  }

  /**
   * Which shop, and which of its files, a request is for.
   *
   * :param host: The request's Host.
   * :param pathname: The request's path, starting with "/".
   * :return: {name, file}: the shop's name and the file's path in its site, "" for its page;
   *   file is null when a shop's folder was asked for without its last "/". null when the
   *   address is no shop's.
   */
  find(host, pathname) {
    const asked = String(host).toLowerCase();
    if (this.ownHost) {
      const end = this.after.slice(0, -1);
      const name = asked.endsWith(end) ? asked.slice(0, -end.length) : "";
      return ShopAddress.isName(name) ? {name: name, file: pathname.slice(1)} : null;
    }
    if (asked !== new URL(this.before).host) {
      return null;
    }
    const slash = pathname.indexOf("/", 1);
    const name = slash < 0 ? pathname.slice(1) : pathname.slice(1, slash);
    return ShopAddress.isName(name) ? {name: name, file: slash < 0 ? null : pathname.slice(slash + 1)} : null;
  }
}
