// The visitor's shop as a site (T28 part C; design/t28/README.md, 4.4): the files a member's
// site has, made in this browser from the shop's data by the generator's own code, so the
// shop's agent answers through the same path as a member's: its own network address, its own
// bridge, its own page.
//
// - files(data, template): every file the shop serves, by its path in the shop's folder:
//   the member template's files filled by MemberData.fillFile() (index.html, the scripts,
//   agent-manifest.json, links.json, the .hocon), member-data.js and member.json as the
//   generator writes them, and the agentify build's outputs (the network file, agent-mcp.json,
//   the .well-known files, the bridge's page and manifest), which tools/shop-template.mjs
//   built once with sentinel values and this module fills with the shop's own values. Byte
//   for byte what tools/gen-member.mjs would write for the same data (tests/t28c.test.mjs
//   checks it against every member's generated site), except three lines of the page, which
//   say what is true of the copy kept in this browser (T28 fix D2, MemberData.values() with
//   shop true): "in this browser" for the address, who runs the agent from its files, and
//   member.json without the arbiter, which reads members' sites only.
// - The runtime is not among them: the shop's folder references this site's own runtime
//   (my-shop-sw.js serves my-shop/runtime/ from runtime/).
// - Every value is escaped where it goes: HTML-escaped by fillFile() in the page, JSON-escaped
//   by JSON.stringify() in the JSON files, and the data module is JSON. A handle is checked
//   against the generator's rule before anything is made, and the data must pass the
//   generator's own checks, so nothing from the shop's data can run as script.
// No DOM, no storage, no network: js/shop-host.js writes the files to Cache Storage.
import { MemberData } from "./member-data.js";
import { ShopData } from "./shop-data.js";

/**
 * Makes the shop's site files from its data.
 */
export class ShopSite {
  /**
   * The folder of this site the shop is served from (my-shop-sw.js's scope).
   */
  static FOLDER = "my-shop/";

  /**
   * The handle rule, the generator's (shared/member-data.mjs).
   */
  static HANDLE = /^[a-z][a-z0-9]{1,29}$/;

  /**
   * The generator's checks and page values, with the member template's rules.
   */
  static MEMBER_DATA = ShopData.MEMBER_DATA;

  /**
   * The content type each kind of file is served with.
   */
  static TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".hocon": "text/plain; charset=utf-8",
  };

  /**
   * The shop's folder on this site.
   *
   * :param base: This site's address, such as "http://127.0.0.1:8080/".
   * :return: The folder's address, ending in "/".
   */
  static folderUrl(base) {
    return new URL(ShopSite.FOLDER, base).href;
  }

  /**
   * The shop's network address: its folder, then its network's name, as a member's
   * networkUrl is.
   *
   * :param base: This site's address.
   * :param handle: The shop's handle.
   * :return: The address, such as "http://127.0.0.1:8080/my-shop/noorhaddad_agent".
   */
  static networkUrl(base, handle) {
    ShopSite.mustBeHandle(handle);
    return `${ShopSite.folderUrl(base)}${handle}_agent`;
  }

  /**
   * Refuse a handle the generator would refuse.
   *
   * :param handle: The handle.
   * :raises Error: When it is not 2 to 30 lowercase letters and digits, starting with a letter.
   */
  static mustBeHandle(handle) {
    if (typeof handle !== "string" || !ShopSite.HANDLE.test(handle)) {
      throw new Error("The shop's handle must be 2 to 30 lowercase letters and digits, starting with a letter.");
    }
  }

  /**
   * The content type to serve a file with.
   *
   * :param relative: The file's path in the shop's folder.
   * :return: The type.
   */
  static typeOf(relative) {
    const dot = relative.lastIndexOf(".");
    return ShopSite.TYPES[dot >= 0 ? relative.slice(dot) : ""] || "text/plain; charset=utf-8";
  }

  /**
   * Make every file the shop serves.
   *
   * :param data: The shop's member data (members/data/*.json shape, sample false).
   * :param template: SHOP_TEMPLATE from js/shop-site-template.js.
   * :return: A Map of the file's path in the shop's folder to its text.
   * :raises Error: When the data does not pass the generator's checks, or the template's
   *   sentinels do not fit the shop's values.
   */
  static files(data, template) {
    if (data && data.sample !== false) {
      throw new Error("The shop's data does not pass the checks: \"sample\" must be false: a shop is the visitor's own.");
    }
    return ShopSite.siteFiles(data, template, false, true);
  }

  /**
   * Make every file a member site made from this data serves, as files() does, for any
   * member data that passes the generator's checks, sample or not: the tests compare it with
   * each member's generated site.
   *
   * :param data: The member data.
   * :param template: SHOP_TEMPLATE.
   * :param sealed: True for a member whose site also has sealed-terms.json (a shop never
   *   has: it has no private terms), so its page lists it.
   * :param shop: True for the visitor's shop (files() sets it): the page then says what is
   *   true of the copy kept in this browser, where a member's page names its own address
   *   and the sites that read its files (MemberData.values(), T28 fix D2). False gives a
   *   member's site byte for byte.
   * :return: As files().
   * :raises Error: As files().
   */
  static siteFiles(data, template, sealed = false, shop = false) {
    ShopSite.mustBeHandle(data && data.handle);
    const problems = ShopSite.MEMBER_DATA.validate(data, data.handle);
    if (problems.length) {
      throw new Error(`The shop's data does not pass the checks: ${problems[0]}`);
    }
    const values = ShopSite.MEMBER_DATA.values(data, sealed, template.llmRouter, shop);
    const files = new Map();
    for (const [relative, text] of Object.entries(template.files)) {
      files.set(ShopSite.outputName(relative, values.networkName), MemberData.fillFile(text, values, relative));
    }
    files.set("member-data.js", MemberData.dataModule(data));
    files.set("member.json", `${JSON.stringify(ShopSite.MEMBER_DATA.publicData(data), null, 2)}\n`);
    for (const [name, text] of Object.entries(template.built)) {
      files.set(name.replace("<network>", values.networkName), ShopSite.fillBuilt(text, name, values, data.handle, template));
    }
    return files;
  }

  /**
   * A template file's name in the site, as the generator names it: the network's .hocon
   * after the network.
   *
   * :param relative: The template file's path.
   * :param networkName: The network's name.
   * :return: The site file's path.
   */
  static outputName(relative, networkName) {
    return relative === "network.hocon" ? `${networkName}.hocon` : relative;
  }

  /**
   * Fill one of the build's outputs with the shop's values: every sentinel handle with the
   * shop's handle, and every "@@GS_<key>@@" with that value (an item of a list for
   * "@@GS_<key>_<n>@@"). A JSON file is read, filled string by string and written back as
   * the build writes it, so each value is JSON-escaped by JSON.stringify(); its text is
   * never searched again, so a value that looks like a sentinel stays as it is. A file that
   * is not JSON (the bridge's page) must hold no sentinel.
   *
   * :param text: The output's text, with sentinels.
   * :param name: Its name, for messages.
   * :param values: The shop's values (MemberData.values()).
   * :param handle: The shop's handle.
   * :param template: SHOP_TEMPLATE.
   * :return: The filled text.
   * :raises Error: For a sentinel with no such value, or a list of another length.
   */
  static fillBuilt(text, name, values, handle, template) {
    const quote = (part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tokens = new RegExp(`${quote(template.handleToken)}|${quote(template.sentinelStart)}([A-Za-z]+)(?:_(\\d+))?${quote(template.sentinelEnd)}`, "g");
    if (!name.endsWith(".json")) {
      if (tokens.test(text)) {
        throw new Error(`${name} holds a sentinel, but only JSON outputs are filled.`);
      }
      return text;
    }
    const used = new Map();
    const fill = (string) => string.replace(tokens, (match, key, index) => {
      if (key === undefined) {
        return handle;
      }
      const value = values[key];
      if (index === undefined) {
        if (typeof value !== "string") {
          throw new Error(`${name}: the shop has no text value "${key}".`);
        }
        return value;
      }
      if (!Array.isArray(value) || Number(index) >= value.length || typeof value[Number(index)] !== "string") {
        throw new Error(`${name}: the shop's "${key}" has no item ${index}.`);
      }
      used.set(key, Math.max(used.get(key) || 0, Number(index) + 1));
      return value[Number(index)];
    });
    const walk = (node) => {
      if (typeof node === "string") {
        return fill(node);
      }
      if (Array.isArray(node)) {
        return node.map(walk);
      }
      if (node && typeof node === "object") {
        const out = {};
        for (const [key, value] of Object.entries(node)) {
          out[fill(key)] = walk(value);
        }
        return out;
      }
      return node;
    };
    const filled = walk(JSON.parse(text));
    // Every item of a list has its sentinel: a list with more items than the template has
    // places for would lose some.
    for (const [key, count] of used) {
      if (values[key].length !== count) {
        throw new Error(`${name}: the shop's "${key}" has ${values[key].length} items, and the template has places for ${count}.`);
      }
    }
    return `${JSON.stringify(filled, null, 2)}\n`;
  }
}
