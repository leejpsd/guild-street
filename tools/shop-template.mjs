// The member template as the desk's shop needs it (T28 part C; design/t28/README.md, 4.4): a
// visitor's shop is a member site made in the visitor's browser and kept in its Cache Storage,
// so its agent answers through the same path as a member's. The browser cannot run the
// agentify build (HOCON to JSON, the discovery files, the bridge), so the build runs here, once,
// on the template filled with sentinel values; the page fills the sentinels with the shop's own
// values, JSON-escaped (sites/desk/js/shop-site.js).
//
// What it makes: the text of sites/desk/js/shop-site-template.js, which tools/gen-member.mjs
// writes as one of the desk's copies (npm run build) and checks (npm run check):
// - files: every template file a member site serves, as the template has it (index.html,
//   styles.css, the scripts, agent-manifest.json, links.json, the .hocon, the bridge's
//   actions). The page fills each with MemberData.fillFile(), the generator's own code.
// - built: the build's outputs for the sentinel values: the network file, agent-mcp.json,
//   the two .well-known files and the bridge's page and manifest, under the names
//   MemberGenerator.BUILD_OUTPUTS gives them ("<network>" for the network name).
// - llmRouter: this build's "llm_router" block, which every member's manifest gets.
// Not in it: README.md, vercel.json and tests/, which are for hosting and development, and
// runtime/, which the shop references (the desk serves its own copy; sites/desk/my-shop-sw.js).
//
// The sentinels:
// - Every value that comes from the handle (the network's name, the front agent's name, the
//   aliases, the network file's name) is the template filled with SENTINEL_HANDLE as the
//   handle: the build needs a valid network name, and the page puts the shop's handle in its
//   place. Which values those are is found by filling with two handles (handleKeys()), so a
//   new handle-derived value is caught, not guessed.
// - Every other text value is "@@GS_<key>@@", each item of a list "@@GS_<key>_<n>@@".
// - Any other value (the llm_router block) is this build's own: the same for every member and
//   every shop, never the visitor's.
// sites/desk/tests/t28c.test.mjs fills the sentinels with each member's data and checks that
// the result is that member's generated site, byte for byte, and runs the real build on hostile
// shop data to check the same.

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Builds the shop's template once, with sentinel values in place of a member's.
 */
export class ShopTemplate {
  /**
   * The handle the template is built with: a valid handle no member or shop can have
   * (js/shop-data.js reserves it), found and replaced by the page.
   */
  static SENTINEL_HANDLE = "zqshopsentinelzq";

  /**
   * The start and end of a text sentinel: "@@GS_<key>@@", or "@@GS_<key>_<n>@@" for one
   * item of a list.
   */
  static SENTINEL_START = "@@GS_";
  static SENTINEL_END = "@@";

  /**
   * Two handles for finding which values come from the handle.
   */
  static PROBES = ["zqprobeazq", "zqprobebzq"];

  /**
   * Template files a member site has that the shop does not serve: hosting and development
   * files. Everything under tests/ is left out too.
   */
  static NOT_SERVED = ["SITE_README.md", "vercel.json"];

  /**
   * Work out the module's text.
   *
   * :param options: {memberData, rules, generator, runtimeFiles, llmRouter, baseData}: the
   *   MemberData instance; MemberData itself (for fillFile); MemberGenerator (for its file
   *   list, names and build outputs); the runtime the sites copy (RuntimeFixes.files()); this
   *   build's llm_router block; and one valid member data file, whose values give each
   *   placeholder's type (none of its words reach the module).
   * :return: The module's text.
   * :raises Error: When the build fails on the sentinel site, or a value cannot be a sentinel.
   */
  static async moduleText(options) {
    const {generator} = options;
    const files = {};
    for (const relative of await generator.templateFiles(generator.TEMPLATE_DIR)) {
      if (relative.startsWith("tests/") || ShopTemplate.NOT_SERVED.includes(relative)) {
        continue;
      }
      files[relative] = await readFile(path.join(generator.TEMPLATE_DIR, relative), "utf8");
    }
    const sentinels = ShopTemplate.sentinelValues(options);
    const built = await ShopTemplate.build(files, sentinels, options);
    const template = {
      handleToken: ShopTemplate.SENTINEL_HANDLE,
      sentinelStart: ShopTemplate.SENTINEL_START,
      sentinelEnd: ShopTemplate.SENTINEL_END,
      llmRouter: options.llmRouter,
      files: files,
      built: built,
    };
    return `// Generated by tools/gen-member.mjs (tools/shop-template.mjs) from members/template/ and the
// agentify build. Do not edit: change the template and run "npm run build" from the repository
// root.
//
// The member template as the shop in this browser needs it (js/shop-site.js): the template's
// files, which the page fills with the generator's own MemberData.fillFile(), and the build's
// outputs for sentinel values, which the page fills with the shop's own values. Loaded only
// when a shop's files are written (js/shop-host.js).
export const SHOP_TEMPLATE = ${JSON.stringify(template, null, 2)};
`;
  }

  /**
   * Find the values that come from the handle alone: filled with two different handles,
   * they differ, and each is the other with one handle put for the other.
   *
   * :param options: As moduleText().
   * :return: The keys.
   * :raises Error: For a value that changes with the handle but is not made from it alone.
   */
  static handleKeys(options) {
    const [first, second] = ShopTemplate.PROBES.map((handle) => options.memberData.values({...options.baseData, handle: handle}, false, options.llmRouter));
    const keys = [];
    for (const key of Object.keys(first)) {
      const a = JSON.stringify(first[key]);
      const b = JSON.stringify(second[key]);
      if (a === b) {
        continue;
      }
      if (a.replaceAll(ShopTemplate.PROBES[0], ShopTemplate.PROBES[1]) !== b) {
        throw new Error(`The member template's value "${key}" changes with the handle but is not made from it alone, so the shop's template cannot hold it as a sentinel.`);
      }
      keys.push(key);
    }
    return keys;
  }

  /**
   * The values the template is filled with for the build: the handle's values with
   * SENTINEL_HANDLE, a sentinel for every other text and list of texts, and this build's
   * own value for anything else.
   *
   * :param options: As moduleText().
   * :return: The values by placeholder name.
   * :raises Error: For a value that is none of these.
   */
  static sentinelValues(options) {
    const handleKeys = ShopTemplate.handleKeys(options);
    const sentinelData = {...options.baseData, handle: ShopTemplate.SENTINEL_HANDLE};
    const base = options.memberData.values(sentinelData, false, options.llmRouter);
    const values = {};
    const mark = (text) => `${ShopTemplate.SENTINEL_START}${text}${ShopTemplate.SENTINEL_END}`;
    for (const [key, value] of Object.entries(base)) {
      if (handleKeys.includes(key)) {
        values[key] = value;
      } else if (typeof value === "string") {
        values[key] = mark(key);
      } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
        values[key] = value.map((item, index) => mark(`${key}_${index}`));
      } else if (key === "llmRouterJson") {
        values[key] = value;
      } else {
        throw new Error(`The member template's value "${key}" is not text, a list of texts or the llm_router block, so the shop's template cannot hold it.`);
      }
    }
    return values;
  }

  /**
   * Run the agentify build on the template filled with the sentinel values, in a folder of
   * its own that is deleted afterwards, and read its outputs.
   *
   * :param files: The template's files, by relative path.
   * :param values: The sentinel values.
   * :param options: As moduleText().
   * :return: The outputs' text, by the name MemberGenerator.BUILD_OUTPUTS gives them.
   * :raises Error: When the build fails.
   */
  static async build(files, values, options) {
    const {generator, rules} = options;
    const networkName = values.networkName;
    const folder = await mkdtemp(path.join(tmpdir(), "guild-shop-template-"));
    try {
      const write = async (relative, content) => {
        const file = path.join(folder, ...relative.split("/"));
        await mkdir(path.dirname(file), {recursive: true});
        await writeFile(file, content);
      };
      for (const [relative, content] of options.runtimeFiles) {
        await write(`runtime/${relative}`, content);
      }
      for (const [relative, text] of Object.entries(files)) {
        await write(generator.outputName(relative, networkName), rules.fillFile(text, values, relative));
      }
      const run = spawnSync(process.execPath, [
        path.join(ROOT, "tools/agentify/scripts/build_network.mjs"),
        path.join(folder, `${networkName}.hocon`),
        "--manifest",
        path.join(folder, "agent-manifest.json"),
      ], {encoding: "utf8"});
      if (run.status !== 0) {
        throw new Error(`the agentify build failed on the shop's sentinel template:\n${run.stdout}${run.stderr}`);
      }
      const built = {};
      for (const output of generator.BUILD_OUTPUTS) {
        built[output] = await readFile(path.join(folder, ...output.replace("<network>", networkName).split("/")), "utf8");
      }
      return built;
    } finally {
      await rm(folder, {recursive: true, force: true});
    }
  }
}
