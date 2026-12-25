// Generate Guild member sites from one public data file per member.
//
// Usage, from anywhere:
//   node tools/gen-member.mjs <handle> [--check]
//   node tools/gen-member.mjs --all [--check]
//
// For each member it reads members/data/<handle>.json, checks it, and writes
// sites/members/<handle>/: the files in members/template/ filled with the member's data,
// member-data.js, member.json (the same data as plain JSON, for servers such as the
// arbiter), sealed-terms.json when the member has private terms, a copy of
// tools/agentify/runtime with the fixes in shared/runtime-fixes/ laid on
// (tools/runtime-fixes.mjs) and the agentify skill's test helpers. The manifest's "llm_router"
// is Guild Street's model relay on the arbiter for this build's "use" (publisher-funded) with
// hosted Otari for a visitor's own key, the same block the desk gets (SharedTables.llmRouter).
// members/template/package-kinds.js, which tools/gen-shared.mjs writes from
// shared/package-kinds.json, is copied unchanged: run tools/gen-shared.mjs first.
// Then it runs the agentify skill's build on the site's network:
//   tools/agentify/scripts/build_network.mjs <site>/<handle>_agent.hocon --manifest <site>/agent-manifest.json
//
// Without --check it writes each file whose content changed and deletes files the site
// should not have, so a second run changes nothing. With --check it writes nothing: it
// reports each file that is missing, out of date or left over, and passes the build's own
// --check through, which fails when the build's output files are missing or out of date.
//
// It reads members/private/<handle>.json only to seal it (tools/seal-terms.mjs) to the
// arbiter's public key in shared/arbiter-keys.json: the development key, or the production
// key when "use" in shared/site-addresses.json (or GUILD_USE) is "production"
// (tools/gen-shared.mjs, SharedTables.keySetFor). Sealing is repeatable, so a second run
// and --check compare the sealed file byte for byte. The plaintext never reaches a
// generated file.
// The checks of a data file and the values that fill the template are in
// shared/member-data.mjs (MemberData), which this script imports: the desk's shop view makes
// member data in the visitor's browser and checks and fills it with the same code (T28). That
// file has no imports, so the template's MemberRules is passed in.
// For that view the script also writes four copies into the desk, as it writes member sites:
//   shared/member-data.mjs                      -> sites/desk/js/member-data.js
//   members/template/member-rules.js            -> sites/desk/js/member-rules.js
//   members/template/index.html and styles.css  -> sites/desk/js/member-template.js (as text)
//   members/template/ and the agentify build    -> sites/desk/js/shop-site-template.js
//   the member runtime, vercel.json, llm_router -> sites/desk/js/shop-move-template.js
// The fourth is the template a shop in the visitor's browser is made from (T28 part C): its
// files as text, and the build's outputs for sentinel values the page fills
// (tools/shop-template.mjs). The last is what "Move to my own address" adds to make the shop a
// complete member site to download (T28 part D, tools/shop-move-template.mjs): the member
// runtime's file list, the template's vercel.json and the agentify template's visitor-key
// "llm_router".
// A page cannot import from outside its site. --check reports any copy when out of date.
// It exits with code 1 when a data file is invalid, a file is out of date in check mode or
// a build reports errors, and with code 2 on a bad command line.

import { spawnSync } from "node:child_process";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { sealingKeyOf } from "../services/arbiter/src/keys.js";
import { MemberData } from "../shared/member-data.mjs";
import { GeneratedFiles } from "./generated-files.mjs";
import { RuntimeFixes } from "./runtime-fixes.mjs";
import { SharedTables } from "./gen-shared.mjs";
import { ShopMoveTemplate } from "./shop-move-template.mjs";
import { ShopTemplate } from "./shop-template.mjs";
import { TermsSealer } from "./seal-terms.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The template's rules module, for the same formatting the pages and actions use.
 */
const { MemberRules } = await import(pathToFileURL(path.join(ROOT, "members/template/member-rules.js")).href);

/**
 * The data checks and page values (shared/member-data.mjs), with the template's rules.
 */
const MEMBER_DATA = new MemberData(MemberRules);

/**
 * The street as seen from a member's door (design/quest-board/p2same/README.md): each member
 * on Guild Street gets street.png, the band their page opens with. It is the street's own
 * picture, drawn by the street's own code (sites/desk/street/world.js paintMarket(), the
 * layout of a wide window, layout.js), read here and never changed: the same house, the same
 * neighbours, the same pixels. Only what is not the street is left out (the notice board, the
 * guildmaster, the other shops' boards and the lot's stake); the windows and lamps of every
 * shop are lit, as on the street, and this house's door is ajar, as when a pointer wakes it there. Tally House's name is cut in its frieze as the street cuts
 * it (letters.js). One image pixel is one art pixel; the page shows it at its own art pixel.
 *
 * The picture is placed so the house's sign mount (the corner post the iron bracket is
 * bolted to on the street, at the height the street sets) is at MOUNT, the same point for
 * every member: styles.css hangs the page's own sign (name and address) from it.
 */
export class StreetView {
  /**
   * The band in art pixels, and where the sign's mount is in it.
   */
  static SIZE = { width: 960, height: 150 };
  static MOUNT = { x: 480, y: 68 };

  /**
   * The shops on the street, the order the street draws them in (StreetPanel.ON_STREET).
   */
  static modules = null;

  /**
   * Load the street's code once.
   *
   * :return: {world, layout, pix, letters, walk, folk, panel}.
   */
  static async street() {
    if (StreetView.modules === null) {
      const at = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href);
      const [world, layout, pix, letters, walk, folk, panel] = await Promise.all([
        at("sites/desk/street/world.js"), at("sites/desk/street/layout.js"), at("sites/desk/street/pix.js"),
        at("sites/desk/street/letters.js"), at("sites/desk/street/walk.js"), at("sites/desk/street/folk.js"), at("sites/desk/js/street-panel.js"),
      ]);
      StreetView.modules = { world: world, layout: layout, pix: pix, letters: letters, walk: walk, folk: folk, panel: panel.StreetPanel };
    }
    return StreetView.modules;
  }

  /**
   * The picture for a member, or null for a member who has no house on the street.
   *
   * :param handle: The member's handle.
   * :param members: Every member's validated public data, by handle (the street needs its
   *   four shops' kinds of work to draw their houses).
   * :param mode: Which street: "wide", or "tall", a phone's, where every house stands the other
   *   way round (layout.js).
   * :return: {png, door}: the PNG, as a Buffer, and the column the house's door is in; or null.
   */
  static async of(handle, members, mode = "wide") {
    const { world, layout, pix, letters, walk, folk, panel } = await StreetView.street();
    if (!panel.ON_STREET.includes(handle)) {
      return null;
    }
    const shops = panel.ON_STREET.filter((id) => members.has(id)).sort()
      .map((id) => ({ handle: id, kind: panel.kindOf({ kinds: members.get(id).packages.map((item) => item.id) }) }));
    const L = layout.layoutFor(mode, shops);
    const home = L.houses.find((house) => house.id === handle);
    const sign = L.signs.find((entry) => entry.handle === handle);
    if (!home || !sign) {
      return null;
    }
    // what is not the street: the notice board and the guildmaster, and every board (this page
    // hangs its own sign from the mount)
    L.board = null;
    L.gm = null;
    L.signs = [];
    const corner = sign.corner || (home.door.face === "L" ? "L" : "R");
    const [cx, cy] = corner === "L" ? [home.x, home.y + home.d] : [home.x + home.w, home.y];
    const [sx, sy] = world.projector(0, 0).P(cx, cy);
    const { width, height } = StreetView.SIZE;
    const cam = [StreetView.MOUNT.x - Math.round(sx), StreetView.MOUNT.y - Math.round(sy - home.signZ)];
    // no tree grows where the page's sign hangs: beside the mount, on the side away from the house
    const reach = corner === "L" ? [StreetView.MOUNT.x - 160, StreetView.MOUNT.x] : [StreetView.MOUNT.x, StreetView.MOUNT.x + 160];
    const signArea = [reach[0], StreetView.MOUNT.y - 14, reach[1], StreetView.MOUNT.y + 70];
    const { buf, info } = world.paintMarket(L, width, height, cam, {}, { noTrees: [signArea] });
    // every shop's windows and lantern lit, as the street shows them (street.js compose())
    for (const id of panel.ON_STREET) {
      for (const list of [info.houses[id]?.glass || [], info.lamps[id] || []]) {
        for (const [x, y, f] of list) {
          if (x >= 0 && y >= 0 && x < buf.w && y < buf.h) {
            buf.px[y * buf.w + x] = pix.at(world.COLORS.LIT, 4 - f * 2.2);
          }
        }
      }
    }
    // this house is the open one: its lamps lit and its door ajar, as on the street under a pointer
    const open = world.wakeOf(info, handle, 1, folk.person);
    for (let y = 0; open && y < open.buf.h; y++) {
      for (let x = 0; x < open.buf.w; x++) {
        const c = open.buf.get(x, y);
        if (c) {
          buf.set(open.x + x, open.y + y, c);
        }
      }
    }
    // Tally House's name in its frieze, as street.js letterFrieze() cuts it
    const frieze = info.signs.arbiter;
    if (frieze) {
      const spelt = letters.spell("Tally House", "plate");
      const pad = spelt ? Math.max(0, Math.floor((frieze.w - spelt.w) / 2)) : 0;
      const cut = letters.letterCells("Tally House", "plate", "stone", frieze.slant, pad);
      for (const [x, y, colour] of cut ? cut.cells : []) {
        buf.set(frieze.x + pad + x, frieze.y + y, pix.hex(colour));
      }
    }
    const door = StreetView.MOUNT.x + walk.doorstep(world.projector(0, 0).P, home, sign).x - Math.round(sx);
    return { png: StreetView.encode(buf), door: door };
  }

  /**
   * The two pictures of a member's house, or null for a member who has none: street.png, the
   * wide street, and street-phone.png, a phone's (under 900 CSS pixels, as styles.css), so each
   * window opens on the house as its own street shows it.
   *
   * :param handle: The member's handle.
   * :param members: Every member's validated public data, by handle.
   * :return: {wide, tall}, each what of() gives, or null.
   */
  static async both(handle, members) {
    const wide = await StreetView.of(handle, members);
    return wide && { wide: wide, tall: await StreetView.of(handle, members, "tall") };
  }

  /**
   * What the page's <head> has when the member has a house on the street: the picture, asked for
   * at once, and the script that knows a visitor who walked in from the street.
   *
   * :param view: What both() gave.
   * :return: The tags, each on its own line.
   */
  static headHtml(view) {
    return [
      '<link rel="preload" as="image" href="street.png" media="(min-width: 900px)">',
      '<link rel="preload" as="image" href="street-phone.png" media="(max-width: 899px)">',
      `<script src="walk-in.js" data-door="${view.wide.door}" data-door-phone="${view.tall.door}"></script>`,
      "",
    ].join("\n    ");
  }

  /**
   * A picture as an indexed PNG: its colours in a palette, no filter, compressed at the
   * highest level, so the same picture is always the same bytes.
   *
   * :param buf: A pix.js Buf, every pixel opaque.
   * :return: The PNG, as a Buffer.
   */
  static encode(buf) {
    const colours = [];
    const index = new Map();
    const rows = Buffer.alloc((buf.w + 1) * buf.h);
    for (let y = 0; y < buf.h; y++) {
      for (let x = 0; x < buf.w; x++) {
        const c = buf.px[y * buf.w + x] >>> 0;
        if (!index.has(c)) {
          if (colours.length === 256) {
            throw new Error("the street's picture has more than 256 colours");
          }
          index.set(c, colours.length);
          colours.push(c);
        }
        rows[y * (buf.w + 1) + 1 + x] = index.get(c);
      }
    }
    const chunk = (type, body) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(body.length, 0);
      head.write(type, 4, "ascii");
      const sum = Buffer.alloc(4);
      sum.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, "ascii"), body])) >>> 0, 0);
      return Buffer.concat([head, body, sum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(buf.w, 0);
    header.writeUInt32BE(buf.h, 4);
    header[8] = 8;
    header[9] = 3;
    const palette = Buffer.alloc(colours.length * 3);
    colours.forEach((c, i) => {
      palette[i * 3] = c & 255;
      palette[i * 3 + 1] = (c >>> 8) & 255;
      palette[i * 3 + 2] = (c >>> 16) & 255;
    });
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("PLTE", palette),
      chunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

/**
 * Turns member data files into complete, spec-conforming member site folders.
 */
export class MemberGenerator {
  /**
   * Where the public data files are.
   */
  static DATA_DIR = path.join(ROOT, "members/data");

  /**
   * The site template.
   */
  static TEMPLATE_DIR = path.join(ROOT, "members/template");

  /**
   * The script a page has only when its member has a house on the street (StreetView.headHtml()).
   */
  static WALK_IN = path.join(ROOT, "members/street/walk-in.js");

  /**
   * Where the generated sites go.
   */
  static SITES_DIR = path.join(ROOT, "sites/members");

  /**
   * The agentify skill, read only.
   */
  static AGENTIFY_DIR = path.join(ROOT, "tools/agentify");

  /**
   * The agentify skill's test helpers, copied unchanged into each site's tests/.
   */
  static TEST_HELPERS = [
    "scripted_model.mjs",
    "stub_dialog.mjs",
    "stub_document.mjs",
    "stub_element.mjs",
    "stub_option.mjs",
  ];

  /**
   * Template files written under another name.
   */
  static RENAMES = {
    "SITE_README.md": "README.md",
  };

  /**
   * The files the agentify skill's build writes in each site, next to the network's
   * .hocon. The generator leaves them to the build. "<network>" stands for the network name.
   */
  static BUILD_OUTPUTS = [
    "<network>.network.json",
    "agent-mcp.json",
    ".well-known/nsdeploy.json",
    ".well-known/nsdeploy-agent.json",
    "bridge/action-bridge.html",
    "bridge/agent-manifest.json",
  ];

  /**
   * What a sample member's page says, once, under the name (MemberData.SAMPLE_NOTE).
   */
  static SAMPLE_NOTE = MemberData.SAMPLE_NOTE;

  /**
   * Every field a public data file may have, and whether it is required (MemberData.FIELDS).
   */
  static FIELDS = MemberData.FIELDS;

  /**
   * The most entries labelRules may have, and the most words one entry may list.
   */
  static MAX_LABEL_RULES = MemberData.MAX_LABEL_RULES;
  static MAX_LABEL_WORDS = MemberData.MAX_LABEL_WORDS;

  /**
   * The desk's copies, for its shop view: the member data checks (from shared/), the member
   * template's rules, and its page and styles (sites/desk/js/member-template.js holds two
   * files as text).
   */
  static SHARED_DATA = path.join(ROOT, "shared/member-data.mjs");
  static DESK_DATA = path.join(ROOT, "sites/desk/js/member-data.js");
  static DESK_RULES = path.join(ROOT, "sites/desk/js/member-rules.js");
  static DESK_TEMPLATE = path.join(ROOT, "sites/desk/js/member-template.js");
  static DESK_SHOP_TEMPLATE = path.join(ROOT, "sites/desk/js/shop-site-template.js");
  static DESK_MOVE_TEMPLATE = path.join(ROOT, "sites/desk/js/shop-move-template.js");

  /**
   * Parse the command line.
   *
   * :param argv: The arguments after the script name.
   * :return: {handles, all, check}.
   * :raises Error: On an unknown option, or when neither a handle nor --all is given.
   */
  static parseArgs(argv) {
    const options = {
      handles: [],
      all: false,
      check: false,
    };
    for (const arg of argv) {
      if (arg === "--all") {
        options.all = true;
      } else if (arg === "--check") {
        options.check = true;
      } else if (arg.startsWith("-")) {
        throw new Error(`Unknown option ${arg}.`);
      } else {
        options.handles.push(arg);
      }
    }
    if (options.all === (options.handles.length > 0)) {
      throw new Error("Usage: node tools/gen-member.mjs <handle>... [--check] | --all [--check]");
    }
    return options;
  }

  /**
   * Run the generator and print a summary.
   *
   * :param argv: The arguments after the script name.
   * :return: The process exit code.
   */
  static async main(argv) {
    let options;
    try {
      options = MemberGenerator.parseArgs(argv);
    } catch (error) {
      console.error(error.message);
      return 2;
    }
    try {
      TermsSealer.recipient = await MemberGenerator.sealingKey();
      MemberGenerator.llmRouter = await MemberGenerator.routerBlock();
    } catch (error) {
      console.log(`ERROR: ${error.message}`);
      return 1;
    }
    const handles = options.all ? await MemberGenerator.allHandles() : options.handles;
    if (options.all) {
      await MemberGenerator.warnOrphans(handles);
    }
    const failed = [];
    if (!await MemberGenerator.syncDesk(options.check)) {
      failed.push("the desk's copies");
    }
    for (const handle of handles) {
      const ok = await MemberGenerator.generate(handle, options.check);
      if (!ok) {
        failed.push(handle);
      }
    }
    console.log("");
    if (failed.length) {
      console.log(`FAILED: ${failed.join(", ")}`);
      return 1;
    }
    console.log(`OK: ${handles.join(", ")}`);
    return 0;
  }

  /**
   * Pick the arbiter's sealing key for this build's "use" (GUILD_USE or "use" in
   * shared/site-addresses.json).
   *
   * :return: The public sealing JWK.
   * :raises Error: When a file cannot be read, "use" is not valid, or the set for it has no
   *   sealing key.
   */
  static async sealingKey() {
    const read = async (name) => {
      try {
        return JSON.parse(await readFile(path.join(ROOT, name), "utf8"));
      } catch (error) {
        throw new Error(`cannot read ${name} (${error.code === "ENOENT" ? "it does not exist" : "not JSON"}).${name.endsWith("arbiter-keys.json") ? " Run npm run keys:arbiter." : ""}`);
      }
    };
    const addresses = SharedTables.withUse(await read("shared/site-addresses.json"));
    if (!["local", "production"].includes(addresses.use)) {
      throw new Error(`shared/site-addresses.json: "use" must be "local" or "production"${process.env[SharedTables.USE_VARIABLE] ? `, and so must ${SharedTables.USE_VARIABLE}` : ""}.`);
    }
    const chosen = SharedTables.keySetFor(await read("shared/arbiter-keys.json"), addresses.use);
    if (chosen.error) {
      throw new Error(`shared/arbiter-keys.json: ${chosen.error}`);
    }
    const key = sealingKeyOf(chosen.keySet);
    if (key === null) {
      throw new Error(`shared/arbiter-keys.json has no ${addresses.use} sealing key (use "enc"). Run npm run keys:arbiter.`);
    }
    return key;
  }

  /**
   * The "llm_router" block every member's manifest gets, set by main() before any site is
   * written: Guild Street's model relay on the arbiter for this build's "use", paid for by
   * Guild Street, and hosted Otari for a visitor's own key (tools/gen-shared.mjs,
   * SharedTables.llmRouter; the desk's manifest gets the same block).
   */
  static llmRouter = null;

  /**
   * Work out the "llm_router" block for this build's "use".
   *
   * :return: The block.
   * :raises Error: When shared/site-addresses.json has no valid arbiter address.
   */
  static async routerBlock() {
    const addresses = SharedTables.withUse(JSON.parse(await readFile(path.join(ROOT, "shared/site-addresses.json"), "utf8")));
    const found = SharedTables.arbiterUrl(addresses);
    if (found.error) {
      throw new Error(`shared/site-addresses.json: ${found.error}`);
    }
    return SharedTables.llmRouter(found.url);
  }

  /**
   * Work out the desk's copies: the member data checks (DESK_DATA), the member template
   * (DESK_RULES, DESK_TEMPLATE), the shop's template (DESK_SHOP_TEMPLATE) and what its
   * download adds (DESK_MOVE_TEMPLATE).
   *
   * :return: A list of {file, content}.
   */
  static async deskFiles() {
    const read = (name) => readFile(path.join(MemberGenerator.TEMPLATE_DIR, name), "utf8");
    const data = `// Generated by tools/gen-member.mjs from shared/member-data.mjs. Do not edit: change
// shared/member-data.mjs and run "npm run build" from the repository root.
//
// The desk's copy, for its shop view (js/shop-view.js, js/shop-data.js, js/my-shop.js): a shop
// made in the visitor's browser is checked and filled with the generator's own code.

${await readFile(MemberGenerator.SHARED_DATA, "utf8")}`;
    const rules = `// Generated by tools/gen-member.mjs from members/template/member-rules.js. Do not edit:
// change the template and run "npm run build" from the repository root.
//
// The desk's copy, for its shop view (js/shop-view.js): a shop made in the visitor's browser is
// checked, shown and quoted with the member template's own rules. It imports the desk's own
// js/package-kinds.js, which tools/gen-shared.mjs writes from the same table as the template's.

${await read("member-rules.js")}`;
    const template = `// Generated by tools/gen-member.mjs from members/template/index.html and
// members/template/styles.css. Do not edit: change the template and run "npm run build" from
// the repository root.
//
// The member page template and its styles, as text, for the shop view's live preview
// (js/shop-preview.js): it fills the page with a shop's data the way the generator fills a
// member's, with the same values() (js/member-data.js).
export const MEMBER_PAGE = ${JSON.stringify(await read("index.html"))};

export const MEMBER_STYLES = ${JSON.stringify(await read("styles.css"))};
`;
    // The shop's template (T28 part C): the first member's data gives each placeholder's
    // type only; none of its words reach the module (tools/shop-template.mjs).
    const [first] = await MemberGenerator.allHandles();
    const runtimeFiles = await RuntimeFixes.files();
    const shop = await ShopTemplate.moduleText({
      memberData: MEMBER_DATA,
      rules: MemberData,
      generator: MemberGenerator,
      runtimeFiles: runtimeFiles,
      // main() sets it; a caller of deskFiles() alone (the desk's tests) gets this build's own.
      llmRouter: MemberGenerator.llmRouter || await MemberGenerator.routerBlock(),
      baseData: JSON.parse(await readFile(path.join(MemberGenerator.DATA_DIR, `${first}.json`), "utf8")),
    });
    return [
      {file: MemberGenerator.DESK_DATA, content: data},
      {file: MemberGenerator.DESK_RULES, content: rules},
      {file: MemberGenerator.DESK_TEMPLATE, content: template},
      {file: MemberGenerator.DESK_SHOP_TEMPLATE, content: shop},
      // T28 part D: the shop as a member site to download (tools/shop-move-template.mjs).
      {file: MemberGenerator.DESK_MOVE_TEMPLATE, content: await ShopMoveTemplate.moduleText({runtimeFiles: runtimeFiles, templateDir: MemberGenerator.TEMPLATE_DIR})},
    ];
  }

  /**
   * Write the desk's copies (the member data checks and the member template), or check them.
   *
   * :param check: True to write nothing and only report.
   * :return: True when they are, or now are, up to date.
   */
  static async syncDesk(check) {
    console.log("\n== desk: shared/member-data.mjs, members/template/ -> sites/desk/js/member-data.js, member-rules.js, member-template.js, shop-site-template.js, shop-move-template.js");
    try {
      const result = await GeneratedFiles.sync(ROOT, await MemberGenerator.deskFiles(), check);
      return GeneratedFiles.report(result, check);
    } catch (error) {
      console.log(`ERROR: ${error.message}`);
      return false;
    }
  }

  /**
   * List the handles that have a data file.
   *
   * :return: The handles, sorted.
   */
  static async allHandles() {
    const handles = [];
    for (const name of (await readdir(MemberGenerator.DATA_DIR)).sort()) {
      if (name.endsWith(".json")) {
        handles.push(name.slice(0, -".json".length));
      }
    }
    return handles;
  }

  /**
   * Warn about generated sites whose data file is gone. They are left in place: deleting a
   * folder nobody asked about is not the generator's call.
   *
   * :param handles: The handles that have a data file.
   */
  static async warnOrphans(handles) {
    let names = [];
    try {
      names = await readdir(MemberGenerator.SITES_DIR);
    } catch (error) {
      return;
    }
    for (const name of names.sort()) {
      if (!name.startsWith(".") && !handles.includes(name)) {
        console.log(`WARNING: sites/members/${name} has no members/data/${name}.json. Delete the folder if the member is gone.`);
      }
    }
  }

  /**
   * Generate one member's site and build its network.
   *
   * :param handle: The member's handle.
   * :param check: True to pass --check to the build.
   * :return: True when the data is valid and the build reports no errors.
   */
  static async generate(handle, check) {
    console.log(`\n== ${handle}: members/data/${handle}.json -> sites/members/${handle}/`);
    let data;
    try {
      data = JSON.parse(await readFile(path.join(MemberGenerator.DATA_DIR, `${handle}.json`), "utf8"));
    } catch (error) {
      console.log(`ERROR: cannot read members/data/${handle}.json: ${error.message}`);
      return false;
    }
    const errors = MemberGenerator.validate(data, handle);
    if (errors.length) {
      for (const error of errors) {
        console.log(`ERROR: members/data/${handle}.json: ${error}`);
      }
      return false;
    }
    const site = path.join(MemberGenerator.SITES_DIR, handle);
    let synced;
    try {
      synced = await MemberGenerator.writeSite(data, site, check);
    } catch (error) {
      console.log(`ERROR: ${error.message}`);
      return false;
    }
    if (!synced) {
      return false;
    }
    return MemberGenerator.build(handle, check);
  }

  /**
   * Work out every file the generator owns in a site: the filled template, the data
   * module, the runtime and the test helpers.
   *
   * :param data: The member's validated public data.
   * :return: A map of the site-relative path, with "/" separators, to the content.
   */
  static async siteFiles(data) {
    const files = new Map();
    // The vendored runtime with Guild Street's runtime fixes laid on (tools/runtime-fixes.mjs).
    for (const [relative, content] of await RuntimeFixes.files()) {
      files.set(`runtime/${relative}`, content);
    }
    for (const name of MemberGenerator.TEST_HELPERS) {
      files.set(`tests/${name}`, await readFile(path.join(MemberGenerator.AGENTIFY_DIR, "templates/tests", name)));
    }
    const sealed = await TermsSealer.sealedFile(data);
    const values = MemberGenerator.values(data, sealed !== null);
    // The street seen from this member's door, when the member has a house on it (StreetView), and
    // the script that lets a visitor walk in from there.
    const street = await StreetView.both(data.handle, await MemberGenerator.streetMembers(data));
    if (street !== null) {
      files.set("street.png", street.wide.png);
      files.set("street-phone.png", street.tall.png);
      files.set("walk-in.js", `// Copied from members/street/walk-in.js by tools/gen-member.mjs. Edit that file, not this copy.\n${await readFile(MemberGenerator.WALK_IN, "utf8")}`);
      values.streetHeadHtml = StreetView.headHtml(street);
    }
    for (const relative of await MemberGenerator.templateFiles(MemberGenerator.TEMPLATE_DIR)) {
      const text = await readFile(path.join(MemberGenerator.TEMPLATE_DIR, relative), "utf8");
      files.set(MemberGenerator.outputName(relative, values.networkName), MemberGenerator.fillFile(text, values, relative));
    }
    files.set("member-data.js", MemberGenerator.dataModule(data));
    files.set("member.json", `${JSON.stringify(data, null, 2)}\n`);
    if (sealed !== null) {
      files.set("sealed-terms.json", sealed);
    }
    return files;
  }

  /**
   * Every member's public data, for the street's picture (each shop's house comes from its
   * owner's kinds of work): the data files as they are, with this member's own data in place.
   * A file that cannot be read is left out; its own run reports it.
   *
   * :param data: The member being generated, validated.
   * :return: A map of handle to data.
   */
  static async streetMembers(data) {
    const members = new Map();
    for (const handle of await MemberGenerator.allHandles()) {
      try {
        members.set(handle, JSON.parse(await readFile(path.join(MemberGenerator.DATA_DIR, `${handle}.json`), "utf8")));
      } catch (error) {
        continue;
      }
    }
    members.set(data.handle, data);
    return members;
  }

  /**
   * Write the site folder, or check it. Files that changed are written, and files the site
   * should not have are deleted, so no stale file stays and an unchanged file is not
   * touched. In check mode nothing is written: each difference is reported.
   *
   * :param data: The member's validated public data.
   * :param site: The site folder.
   * :param check: True to write nothing and only report.
   * :return: True when the folder is, or now is, up to date.
   */
  static async writeSite(data, site, check) {
    const files = await MemberGenerator.siteFiles(data);
    const list = [];
    for (const [relative, content] of files) {
      list.push({
        file: path.join(site, ...relative.split("/")),
        content: content,
      });
    }
    const result = await GeneratedFiles.sync(ROOT, list, check);
    const keep = new Set(files.keys());
    for (const output of MemberGenerator.BUILD_OUTPUTS) {
      keep.add(output.replace("<network>", `${data.handle}_agent`));
    }
    let present = [];
    try {
      present = await MemberGenerator.templateFiles(site);
    } catch (error) {
      present = [];
    }
    const removed = [];
    for (const relative of present) {
      if (keep.has(relative)) {
        continue;
      }
      const where = `sites/members/${data.handle}/${relative}`;
      if (check) {
        result.problems.push(`${where} is left over: the generator does not write it. Run npm run build.`);
      } else {
        await rm(path.join(site, ...relative.split("/")));
        removed.push(where);
      }
    }
    for (const where of removed) {
      console.log(`deleted ${where}`);
    }
    return GeneratedFiles.report(result, check);
  }

  /**
   * List the template's files, relative to the template folder, sorted.
   *
   * :param folder: The template folder.
   * :return: The relative paths, with "/" separators.
   */
  static async templateFiles(folder) {
    const files = [];
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && !entry.name.startsWith(".")) {
        const full = path.join(entry.parentPath || entry.path, entry.name);
        const relative = path.relative(folder, full).split(path.sep).join("/");
        // Files under a dot folder belong to other tools, such as .vercel/ that "vercel
        // link" writes (deploy/vercel.md): never the generator's, never deleted by it.
        // .well-known/ is the build's.
        if (relative.split("/").slice(0, -1).some((segment) => segment.startsWith(".") && segment !== ".well-known")) {
          continue;
        }
        files.push(relative);
      }
    }
    return files.sort();
  }

  /**
   * Name a template file in the site.
   *
   * :param relative: The template file's relative path.
   * :param networkName: The network name, which names the .hocon.
   * :return: The site file's relative path.
   */
  static outputName(relative, networkName) {
    if (relative === "network.hocon") {
      return `${networkName}.hocon`;
    }
    return MemberGenerator.RENAMES[relative] || relative;
  }

  /**
   * Fill one template file (MemberData.fillFile): {{key}} placeholders, "Json" keys as JSON
   * literals, "Html" keys as they are, other keys HTML-escaped in .html files.
   *
   * :param text: The template file's text.
   * :param values: The values from values().
   * :param relative: The template file's relative path.
   * :return: The filled text.
   * :raises Error: For an unknown placeholder, or a placeholder in a script or stylesheet.
   */
  static fillFile(text, values, relative) {
    return MemberData.fillFile(text, values, relative);
  }

  /**
   * Escape text for HTML content and attribute values (MemberData.escapeHtml).
   *
   * :param text: The text.
   * :return: The escaped text.
   */
  static escapeHtml(text) {
    return MemberData.escapeHtml(text);
  }

  /**
   * Lowercase the first letter of a role or label for use inside a sentence, unless the
   * first word is an abbreviation, such as "UI design". The rules module does it, so the
   * pages and the agent's answers word it the same way.
   *
   * :param text: The text.
   * :return: The text with its first letter lowercased when that reads right.
   */
  static lowerFirst(text) {
    return MemberRules.lowerFirst(text);
  }

  /**
   * Work out every placeholder's value for one member (MemberData.values), with this build's
   * "llm_router" block for the manifest.
   *
   * :param data: The member's validated public data.
   * :param sealed: True when the site has sealed-terms.json.
   * :return: The values by placeholder name.
   */
  static values(data, sealed = false) {
    return MEMBER_DATA.values(data, sealed, MemberGenerator.llmRouter);
  }

  /**
   * Write member-data.js: the public data file as a module, unchanged.
   *
   * :param data: The member's validated public data.
   * :return: The module's text.
   */
  static dataModule(data) {
    return MemberData.dataModule(data);
  }

  /**
   * Run the agentify skill's build on the site's network.
   *
   * :param handle: The member's handle.
   * :param check: True to pass --check.
   * :return: True when the build reports no errors.
   */
  static build(handle, check) {
    const site = `sites/members/${handle}`;
    const args = [
      path.join("tools/agentify/scripts/build_network.mjs"),
      `${site}/${handle}_agent.hocon`,
      "--manifest",
      `${site}/agent-manifest.json`,
    ];
    if (check) {
      args.push("--check");
    }
    console.log(`$ node ${args.join(" ")}`);
    const run = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
    process.stdout.write(run.stdout || "");
    process.stderr.write(run.stderr || "");
    if (run.status !== 0) {
      console.log(`ERROR: the build for ${handle} exited with code ${run.status}.`);
      return false;
    }
    return true;
  }

  /**
   * Check a public data file (MemberData.validate). Every string is checked too: it must not
   * break the page, the network file or the build's own checks.
   *
   * :param data: The parsed data.
   * :param handle: The handle from the file name.
   * :return: The problems, empty when the data is valid.
   */
  static validate(data, handle) {
    return MEMBER_DATA.validate(data, handle);
  }

  /**
   * Find what makes a text unsafe to put in the page, the network file or the build's
   * checks (MemberData.unsafeText).
   *
   * :param value: The text.
   * :return: The problem, or "" when the text is safe.
   */
  static unsafeText(value) {
    return MemberData.unsafeText(value);
  }
}

// Run only as a script, so other tools, such as tools/gen-directory.mjs, can import the
// class and its checks.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await MemberGenerator.main(process.argv.slice(2));
}
