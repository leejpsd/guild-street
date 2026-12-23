// T6 settings: what the visitor's browser would use, read from the repository's own files,
// with the environment variables of qa/t6/README.md on top. The key is read from
// T6_API_KEY only. It is never printed, never written to a file and never put in a
// message: Redactor removes it from every text the tool shows or saves.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * The repository root, two folders above this file's folder.
 */
export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Read a JSON file under the repository root.
 *
 * :param path: The path from the root.
 * :return: The parsed JSON.
 */
export async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, `file://${ROOT}`), "utf8"));
}

/**
 * The tool's settings.
 */
export class Config {
  /**
   * The test items, by number, with a short title.
   */
  static ITEMS = {
    1: "Aiko: copy and privacy-notice translation asked together",
    2: "Aiko: one translation package with the privacy notice inside",
    3: "Desk and scoper: the demo sentence",
    4: "JP and Mina: start and upfront rules in CONDITIONS",
    5: "One round with four members, timed",
    6: "Scene one: Mina design, Tomás build only, Aiko copy and translation",
    7: "Rule judgment: the agent's reading of plain rules against a word list",
  };

  /**
   * Router address for --dry-run. ".invalid" never resolves, and the fetch stand-in
   * answers it in this process, so nothing leaves the machine.
   */
  static DRY_ROUTER = "https://t6-dry-run.invalid/v1";

  /**
   * The stand-in key for --dry-run. The tool checks that it reaches only the stand-in
   * router and appears in no result file, the same checks a real key gets.
   */
  static DRY_KEY = "t6key-not-real-7f3a9c1e5b04d2";

  /**
   * Read the settings from the command line, the environment and the repository.
   *
   * :param argv: The command-line arguments after the script.
   * :param env: The environment.
   * :return: The settings, or {help: true}.
   * :raises Error: On a bad argument or a missing key, with a message for the person.
   */
  static async load(argv, env) {
    const flags = Config.flags(argv);
    if (flags.help) {
      return {help: true};
    }
    const manifest = await readJson("sites/desk/agent-manifest.json");
    const network = await readJson("sites/desk/guild_desk.network.json");
    const defaultRouter = manifest.llm_router?.byok_router || manifest.llm_router?.base_url || "";
    const defaultModel = network.llm_config?.model_name || "";
    const dryRun = flags.dryRun === true;
    const runs = Config.integer(flags.runs ?? env.T6_RUNS ?? "20", "T6_RUNS", 1, 200);
    const ruleRuns = Config.integer(flags.ruleRuns ?? env.T6_RULE_RUNS ?? "3", "T6_RULE_RUNS", 1, 20);
    const only = Config.only(flags.only ?? env.T6_ONLY ?? "");
    const today = String(flags.today ?? env.T6_TODAY ?? "").trim();
    if (today && !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      throw new Error("T6_TODAY must be a date such as 2026-12-03, or left unset for today.");
    }
    let key = String(env.T6_API_KEY || "").trim();
    let baseUrl = String(env.T6_BASE_URL || defaultRouter).trim().replace(/\/$/, "");
    if (dryRun) {
      // A dry run never sends anything to a real router, even when a key is set.
      key = Config.DRY_KEY;
      baseUrl = Config.DRY_ROUTER;
    } else if (!key) {
      throw new Error("Set T6_API_KEY first (see qa/t6/README.md), or run with --dry-run to check the tool without a model.");
    }
    let parsed;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error("T6_BASE_URL must be a full https:// address, such as the default https://api.otari.ai/api/v1.");
    }
    if (!dryRun && parsed.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
      throw new Error("T6_BASE_URL must use https (http only for a router on this machine).");
    }
    return {
      help: false,
      dryRun: dryRun,
      key: key,
      baseUrl: baseUrl,
      routerOrigin: parsed.origin,
      model: String(env.T6_MODEL || "").trim(),
      defaultModel: defaultModel,
      defaultRouter: defaultRouter,
      runs: runs,
      ruleRuns: ruleRuns,
      only: only,
      today: today,
      callTimeoutMs: Config.integer(env.T6_CALL_TIMEOUT_MS ?? "120000", "T6_CALL_TIMEOUT_MS", 5000, 600000),
      // Only qa/t6/selftest.mjs sets this, to keep its files out of results/.
      resultsDir: String(env.T6_RESULTS_DIR || "").trim(),
    };
  }

  /**
   * Read the command-line flags. A key is never taken from the command line, where it
   * would stay in the shell's history and the process list.
   *
   * :param argv: The arguments.
   * :return: {dryRun, help, only, runs, ruleRuns, today}.
   */
  static flags(argv) {
    const flags = {};
    for (const arg of argv) {
      if (arg === "--dry-run") {
        flags.dryRun = true;
      } else if (arg === "--help" || arg === "-h") {
        flags.help = true;
      } else if (arg.startsWith("--only=")) {
        flags.only = arg.slice(7);
      } else if (arg.startsWith("--runs=")) {
        flags.runs = arg.slice(7);
      } else if (arg.startsWith("--rule-runs=")) {
        flags.ruleRuns = arg.slice(12);
      } else if (arg.startsWith("--today=")) {
        flags.today = arg.slice(8);
      } else if (/^--(?:key|api-key|token)/.test(arg)) {
        throw new Error("The key is read only from T6_API_KEY, never from the command line.");
      } else {
        throw new Error(`Unknown argument "${arg.slice(0, 40)}". Use --dry-run, --only=1,3, --runs=N, --rule-runs=N or --today=YYYY-MM-DD.`);
      }
    }
    return flags;
  }

  /**
   * Read a whole number in a range.
   *
   * :param text: The value.
   * :param name: Its name, for the message.
   * :param min: The least allowed.
   * :param max: The most allowed.
   * :return: The number.
   */
  static integer(text, name, min, max) {
    const value = Number(String(text).trim());
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
    }
    return value;
  }

  /**
   * Read the item numbers to run, such as "1,3" or "5". Empty means all.
   *
   * :param text: The list.
   * :return: The item numbers, in order.
   */
  static only(text) {
    const all = Object.keys(Config.ITEMS).map(Number);
    const value = String(text).trim();
    if (!value) {
      return all;
    }
    const chosen = [];
    for (const piece of value.split(",")) {
      const number = Number(piece.trim());
      if (!all.includes(number)) {
        throw new Error(`T6_ONLY takes item numbers from 1 to ${all.length}, such as "1,3".`);
      }
      if (!chosen.includes(number)) {
        chosen.push(number);
      }
    }
    return chosen.sort((a, b) => a - b);
  }
}

/**
 * Removes the key, and anything shaped like a key or an Authorization header, from text.
 */
export class Redactor {
  /**
   * Shapes of provider keys and bearer headers, removed even when they are not this key.
   */
  static PATTERNS = [
    /Bearer\s+[^\s"',}]+/gi,
    /\b(?:sk|rk|pk|or|ot)-[A-Za-z0-9_\-]{12,}/g,
  ];

  /**
   * Make a redactor for one key.
   *
   * :param secret: The key.
   */
  constructor(secret) {
    this.secret = String(secret || "");
    // Providers often echo a masked key, such as "sk-proj-****abcd". Remove its first and
    // last characters too, when the key is long enough for that to be safe to search.
    this.pieces = [];
    if (this.secret) {
      this.pieces.push(this.secret);
      if (this.secret.length >= 20) {
        this.pieces.push(this.secret.slice(0, 10), this.secret.slice(-6));
      }
    }
  }

  /**
   * Remove the key from a text.
   *
   * :param value: Any value; it is turned into text.
   * :return: The text without the key.
   */
  text(value) {
    let text = typeof value === "string" ? value : String(value);
    for (const piece of this.pieces) {
      text = text.split(piece).join("[redacted]");
    }
    for (const pattern of Redactor.PATTERNS) {
      text = text.replace(pattern, "[redacted]");
    }
    return text;
  }

  /**
   * Say whether a text still holds the key.
   *
   * :param text: The text.
   * :return: True when the full key is in it.
   */
  leaks(text) {
    return this.secret.length > 0 && String(text).includes(this.secret);
  }
}
