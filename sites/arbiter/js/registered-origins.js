// The sites whose visitors may open the arbiter's settle window (the shared write
// settle_terms), read from registered-origins.json at the time the bridge loads.
//
// A shared write must list the exact sites that may make it, never "*" (the agentify
// skill's references/linking.md, "Share writes"). The arbiter is a public service, so the
// list lives in a plain file next to the site, not in its code: adding a team is an edit
// to that file and an upload, with no rebuild. The bridge reads the file each time it
// loads, so a new origin works from the next call.
//
// The file has two lists. The bridge uses "local" when it runs on this machine (localhost,
// 127.0.0.1 or [::1]) and "production" everywhere else, so one file serves both and a
// local demo origin never reaches the public site.
//
// It fails closed: a file that cannot be read or is not valid shares the write with
// nobody. The reads stay shared with every site; only the window needs registration, and
// any page can still settle directly with POST /deal.

/**
 * Reads and checks the list of registered caller origins.
 */
export class RegisteredOrigins {
  /**
   * The file, next to the site's pages.
   */
  static FILE = new URL("../registered-origins.json", import.meta.url).href;

  /**
   * An address on this site, whose host says which list applies: this module's own.
   * Tests set the site's address instead, as Node loads this module from a file.
   */
  static site = import.meta.url;

  /**
   * The host names that mean "this machine".
   */
  static LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

  /**
   * The most origins one list may hold.
   */
  static MAX = 200;

  /**
   * Find what is wrong with the file.
   *
   * :param file: The parsed registered-origins.json.
   * :return: The problems, empty when it is valid.
   */
  static problems(file) {
    if (file === null || typeof file !== "object" || Array.isArray(file)) {
      return ["registered-origins.json must hold one JSON object."];
    }
    const problems = [];
    for (const key of Object.keys(file)) {
      if (!["about", "local", "production"].includes(key)) {
        problems.push(`unknown field "${key}".`);
      }
    }
    if (typeof file.about !== "string" || !file.about.trim()) {
      problems.push("\"about\" must say what the file is.");
    }
    for (const name of ["local", "production"]) {
      const list = file[name];
      if (!Array.isArray(list) || list.length > RegisteredOrigins.MAX) {
        problems.push(`"${name}" must list at most ${RegisteredOrigins.MAX} origins.`);
        continue;
      }
      const seen = new Set();
      list.forEach((origin, index) => {
        const problem = RegisteredOrigins.originProblem(origin, name === "production");
        if (problem) {
          problems.push(`"${name}[${index}]" ${problem}`);
        } else if (seen.has(origin)) {
          problems.push(`"${name}[${index}]" lists ${origin} twice.`);
        }
        seen.add(origin);
      });
    }
    return problems;
  }

  /**
   * Say what is wrong with one origin.
   *
   * :param origin: The value.
   * :param production: True for the production list, which takes https only and no loopback.
   * :return: The problem, or "" when it is an exact origin.
   */
  static originProblem(origin, production) {
    if (origin === "*") {
      return "is \"*\": the window must list exact sites, never every site.";
    }
    let url;
    try {
      url = new URL(origin);
    } catch (error) {
      return "is not an origin, such as \"https://partner.example\".";
    }
    if (url.origin !== origin) {
      return "must be an exact origin: scheme, host and port only, with no path or trailing \"/\".";
    }
    if (production && (url.protocol !== "https:" || RegisteredOrigins.LOOPBACK.includes(url.hostname))) {
      return "must be an https origin on a public host.";
    }
    if (!production && !RegisteredOrigins.LOOPBACK.includes(url.hostname)) {
      return "must be on localhost, 127.0.0.1 or [::1]: the local list is for this machine.";
    }
    return "";
  }

  /**
   * Pick the list for where the site runs.
   *
   * :param file: The parsed file.
   * :param siteUrl: An address on the site, such as the bridge module's own.
   * :return: The origins, or [] when the file is not valid.
   */
  static listFor(file, siteUrl) {
    if (RegisteredOrigins.problems(file).length) {
      return [];
    }
    let host = "";
    try {
      host = new URL(siteUrl).hostname;
    } catch (error) {
      host = "";
    }
    return [...(RegisteredOrigins.LOOPBACK.includes(host) ? file.local : file.production)];
  }

  /**
   * Read the file now, bypassing any cache, and pick the list for this site.
   *
   * :param siteUrl: An address on the site; RegisteredOrigins.site by default.
   * :return: The origins, or [] when the file cannot be read or is not valid.
   */
  static async load(siteUrl = RegisteredOrigins.site) {
    try {
      const response = await fetch(RegisteredOrigins.FILE, {cache: "no-store", credentials: "omit"});
      if (!response.ok) {
        return [];
      }
      return RegisteredOrigins.listFor(await response.json(), siteUrl);
    } catch (error) {
      return [];
    }
  }
}
