// The site of a shop that is online: every file a member's site has, made from the shop's data
// each time by the generator's own code, so nothing a maker sends is ever a file here.
//
// It is the site "Move to my own address" downloads (js/shop-move.js), with the same words and
// the same router: whoever chats on the page connects their own AI account. Guild Street's relay
// refuses these pages (services/arbiter/src/llm-relay.mjs answers a fixed list of origins). What
// differs from the download:
// - the page says once, under the name, that a visitor made it and nobody checked who they are,
//   with a link to report it (TEMPLATE_WORDS);
// - the comment at the top of each file says what is true here (NOTE). It has no maker's name in
//   it, so every script and style is the same for every shop, and a host can serve those as plain
//   files without asking this service (shared());
// - what only other hosts read is left out: vercel.json, _headers, 404.html, .nojekyll, README.txt.
//
// The headers are the member sites' own, read from the member template's vercel.json: the page
// policy (only this site's own script files run: no script from data, none from elsewhere), the
// sandbox worker's own, "*" for the files other sites read, noindex, nosniff.
import { MemberData } from "../../../sites/desk/js/member-data.js";
import { ShopMove } from "../../../sites/desk/js/shop-move.js";
import { MOVE_TEMPLATE } from "../../../sites/desk/js/shop-move-template.js";
import { ShopSite } from "../../../sites/desk/js/shop-site.js";
import { SHOP_TEMPLATE } from "../../../sites/desk/js/shop-site-template.js";

/**
 * The comment every file of a shop that is online begins with.
 */
const NOTE = "Part of a shop on Guild Street. A visitor typed what it says; the code is Guild Street's.";

/**
 * Where a page is reported: a new issue on the public repository, with the address filled in.
 */
export const REPORT_URL = "https://github.com/leejpsd/guild-street/issues/new?title=Report%20a%20shop%3A%20";

/**
 * What the page says that a member's does not: [file, the template's text, this copy's text].
 */
const TEMPLATE_WORDS = [
  ["index.html",
    "{{sampleNoteHtml}}",
    `<p class="maker-note">A visitor made this page. Guild Street has not checked who they are. <a href="${REPORT_URL}{{handle}}">Report this page</a></p>`],
];

/**
 * A shop to work out from which files there are and which are the same in every shop. It is never
 * served.
 */
const PLACEHOLDER = {
  handle: "placeholder",
  name: "Placeholder",
  headline: "Placeholder",
  location: "Placeholder",
  timezone: "UTC",
  languages: ["English"],
  roles: ["Designer"],
  skills: ["Design"],
  sample: false,
  rate: {amount: 1, currency: "USD", per: "hour"},
  rushSurchargePct: 0,
  rushWithinDays: 0,
  weeklyHours: 1,
  workDays: ["Mon"],
  availableFrom: "2026-01-01",
  minHours: 1,
  packages: [{id: "design", label: "Design", hours: {small: 1, standard: 1, large: 1}}],
  workingRules: [],
  portfolio: [],
};

/**
 * Makes the files of the shops that are online, and their headers.
 */
export class ShopPages {
  constructor() {
    const template = ShopMove.hostedTemplate(SHOP_TEMPLATE, MOVE_TEMPLATE);
    for (const [file, from, to] of TEMPLATE_WORDS) {
      if (template.files[file].split(from).length !== 2) {
        throw new Error(`The member template's ${file} has changed, so a shop's page cannot say who made it.`);
      }
      template.files[file] = template.files[file].replace(from, () => to);
    }
    this.template = template;
    this.rules = JSON.parse(ShopMove.vercelJson(MemberData.fillFile(
      MOVE_TEMPLATE.vercelJson, ShopSite.MEMBER_DATA.values(PLACEHOLDER, false, MOVE_TEMPLATE.llmRouter, false), "vercel.json"))).headers;
    this.own = new Set();
    this.same = new Map();
    for (const [file, text] of this.files(PLACEHOLDER)) {
      if (ShopPages.isShared(file)) {
        this.same.set(file, text);
      } else {
        this.own.add(ShopPages.withoutName(file, PLACEHOLDER.handle));
      }
    }
  }

  /**
   * Say whether a file is the same in every shop: the template's scripts, styles and licences and
   * the bridge's page. Only member-data.js, among the scripts, holds the shop's data.
   *
   * :param file: The file's path in the site.
   * :return: True when it is.
   */
  static isShared(file) {
    return file === "bridge/action-bridge.html" || (/\.(js|css|txt)$/.test(file) && file !== "member-data.js");
  }

  /**
   * A file's path with the network's name, which has the shop's in it, left out.
   *
   * :param file: The path, such as "noor_agent.network.json".
   * :param name: The shop's name.
   * :return: Such as "<network>.network.json".
   */
  static withoutName(file, name) {
    const network = `${name}_agent.`;
    return file.startsWith(network) ? `<network>.${file.slice(network.length)}` : file;
  }

  /**
   * Every file of a shop's site but the runtime.
   *
   * :param data: The shop's member data.
   * :return: A Map of path to text.
   * :raises Error: When the data does not pass the generator's checks.
   */
  files(data) {
    if (data.sample !== false) {
      throw new Error("A shop is a visitor's own, never a sample.");
    }
    const files = ShopSite.siteFiles(data, this.template, false, false);
    ShopMove.sayTruly(files, data, NOTE);
    return files;
  }

  /**
   * The files that are the same in every shop, but the runtime's.
   *
   * :return: A Map of path to text.
   */
  shared() {
    return new Map(this.same);
  }

  /**
   * The runtime's files: {path, size, sha256} with "text", or to be read from the desk's
   * runtime/ (js/shop-move-template.js).
   *
   * :return: The list, each path in the site, such as "runtime/ui.js".
   */
  runtime() {
    return MOVE_TEMPLATE.runtime.map((entry) => ({...entry, path: `${MOVE_TEMPLATE.runtimeFolder}${entry.path}`}));
  }

  /**
   * Which file of a shop's own a path asks for.
   *
   * :param name: The shop's name.
   * :param path: The path in its site, "" for the page.
   * :return: The file's path, or null when a shop has no such file of its own.
   */
  ownFile(name, path) {
    const file = path === "" ? "index.html" : path;
    return this.own.has(ShopPages.withoutName(file, name)) ? file : null;
  }

  /**
   * The headers of one file of a shop, the member sites' own (the template's vercel.json).
   *
   * :param file: The file's path in the site.
   * :return: The headers.
   */
  headers(file) {
    const headersOf = (source) => (this.rules.find((rule) => rule.source === source) || {headers: []}).headers;
    const worker = "/runtime/sandbox-worker.js";
    const placed = /_agent\.network\.json$/.test(file) ? `${PLACEHOLDER.handle}_agent.network.json` : file;
    const list = [
      ...headersOf("/(.*)"),
      ...(`/${file}` === worker ? headersOf(worker) : headersOf("/((?!runtime/sandbox-worker).*)")),
      ...headersOf(`/${placed}`),
    ];
    const headers = {"Content-Type": /\.mjs$/.test(file) ? "text/javascript; charset=utf-8" : ShopSite.typeOf(file)};
    for (const {key, value} of list) {
      headers[key] = value;
    }
    return headers;
  }
}
