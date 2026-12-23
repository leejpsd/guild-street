// The row of houses over the desk's board, drawn by the street's own code.
//
// tools/gen-directory.mjs calls StreetRow.files() and writes what it returns, so `npm run build`
// makes these pictures and `npm run check` fails when one is out of date.
//
// The first screen is a street in three-quarter view. The board hangs on a wall, and over the
// wall you see that street: every house whole, standing on the grass beside a cobbled lane, each
// apart from the next, its name on the wall under it. The buildings are the first screen's at
// half their size (tools/street-row-houses.mjs builds them with the first screen's own mason, so
// roofs, walls, light and the size of a pixel are the same); the grass, the lane and the trees at
// the street's end are painted by the first screen's own ground and sky (street/world.js).
//
// Written to sites/desk/assets/, one image pixel to one art pixel, every house VISIBLE rows high:
//   cast-<handle>.png, cast-<handle>-lit.png   the members with a house on the street, and dark
//                                              or lit windows as the street lights them
//   cast-tally.png, cast-tally-lit.png         Tally House; lit while it is settling
//   cast-lot-planned.png                       your lot, with the preview of your house
//   cast-lot-yours.png, cast-lot-yours-lit.png your house
//   cast-sign.png, cast-sign-lit.png           a member without a house: a board on a stake and
//                                              a street lamp
//   row-street.png                             the street itself: the trees at its end, the grass
//                                              and the lane
//   row-coping*.png                            the wall's coping: its lit edge, foot, a run of
//                                              slabs, a joint, and the shadow under it
//
// A house's picture is as wide as the house and as much more on its right as its shadow needs; the
// page is told both widths (skin.css: --w the house, --pic the picture).

import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { StreetView } from "./gen-member.mjs";
import { RowHouses } from "./street-row-houses.mjs";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Draws the row's pictures from the street's code.
 */
export class StreetRow {
  /**
   * Where the pictures go.
   */
  static DIR = path.join(ROOT, "sites/desk/assets");

  /**
   * How many rows stand over the wall (board-world.css: --row).
   */
  static VISIBLE = 68;

  /**
   * How far above the wall's top each building's lowest pixel stands, in art pixels: they stand
   * along the lane, not on one line.
   */
  static FOOT = { mina: 4, tomas: 2, aiko: 5, jp: 3, tally: 1, yours: 4, sign: 5 };

  /**
   * The rows where the grass begins, under the far trees, and where the lane does.
   */
  static GRASS = 41;
  static LANE = 60;

  /**
   * How wide the street and the coping are before they repeat, in art pixels.
   */
  static PERIOD = { street: 1280, coping: 48 };

  /**
   * The trees on the grass: how far from the picture's right end, the row their foot is on, the
   * kind and the size (world.js conifer(), roundTree()). They stand behind the houses.
   */
  static TREES = [
    [98, 49, "bush", 0.5], [262, 48, "fir", 0.5], [344, 50, "bush", 0.45], [428, 48, "fir", 0.62], [441, 51, "fir", 0.48],
    [474, 50, "oak", 0.5], [530, 49, "bush", 0.5], [566, 48, "fir", 0.55], [579, 50, "oak", 0.46], [622, 51, "fir", 0.5],
  ];

  /**
   * Draw every picture.
   *
   * :param members: The desk's directory entries (gen-directory.mjs), each with its handle and
   *   kinds: a member's kinds of work choose the trade their house is drawn for.
   * :return: A list of {file, content}, content a PNG as a Buffer.
   */
  static async files(members) {
    const pictures = await StreetRow.pictures(members);
    return Object.entries(pictures).map(([name, buf]) => ({ file: path.join(StreetRow.DIR, `${name}.png`), content: StreetRow.encode(buf) }));
  }

  /**
   * Draw every picture as a pix.js Buf.
   *
   * :param members: The directory entries.
   * :return: The pictures by file name, without ".png".
   */
  static async pictures(members) {
    const { world, layout, pix, panel } = await StreetView.street();
    const shops = members.filter((member) => panel.ON_STREET.includes(member.handle))
      .map((member) => ({ handle: member.handle, kind: panel.kindOf(member) }))
      .sort((a, b) => (a.handle < b.handle ? -1 : 1));
    const plans = layout.layoutFor("wide", shops).houses;
    const small = new RowHouses(world, pix);
    const F = StreetRow.FOOT;
    const out = {};
    const put = (name, build, foot, planned = false) => {
      out[name] = StreetRow.stand(pix, planned ? StreetRow.ghost(world, pix, build()) : build(), foot);
      if (!planned) {
        out[`${name}-lit`] = StreetRow.stand(pix, StreetRow.lit(world, pix, build()), foot);
      }
    };
    for (const shop of shops) {
      const plan = plans.find((house) => house.id === shop.handle);
      put(`cast-${shop.handle}`, () => small.shop(plan.kind), F[shop.handle]);
    }
    put("cast-tally", () => small.tally(), F.tally);
    put("cast-lot-yours", () => small.yours(), F.yours);
    put("cast-lot-planned", () => small.yours(), F.yours, true);
    put("cast-sign", () => small.sign(), F.sign);
    out["row-street"] = StreetRow.street(world, pix);
    Object.assign(out, StreetRow.coping(world, pix));
    return out;
  }

  /**
   * Light a sprite's glass the way the street does (street.js compose()).
   *
   * :param spr: A house or a lamp, changed in place.
   * :return: The sprite.
   */
  static lit(world, pix, spr) {
    for (const [x, y, f] of spr.glass) {
      spr.set(x, y, pix.at(world.COLORS.LIT, 4 - f * 2.2));
    }
    return spr;
  }

  /**
   * The preview of your house: washed pale, its outline a little darker (street/lot.js
   * houseSprites() washes the first screen's preview the same way).
   */
  static ghost(world, pix, spr) {
    const pale = pix.hex("#eef5f1");
    for (let i = 0; i < spr.px.length; i += 1) {
      const c = spr.px[i];
      if (c) {
        spr.px[i] = pix.mix(c, pale, c === world.COLORS.OUT ? 0.08 : 0.34);
      }
    }
    spr.groundShadow = [];
    return spr;
  }

  /**
   * Stand a building in the row: its own pixels, whole, its lowest pixel foot rows over the
   * wall, and its shadow on the ground, one flat tone, thrown as the first screen throws it.
   *
   * :param spr: The sprite.
   * :param foot: How many rows are left under it.
   * :return: A Buf VISIBLE rows high with the house at its left end; house is the house's own
   *   width, an even number of columns.
   */
  static stand(pix, spr, foot) {
    let [x0, y0, x1, y1] = [spr.w, spr.h, -1, -1];
    for (let i = 0; i < spr.px.length; i += 1) {
      if (spr.px[i]) {
        const x = i % spr.w;
        const y = Math.floor(i / spr.w);
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
    }
    const top = StreetRow.VISIBLE - foot - (y1 - y0 + 1);
    if (top < 0) {
      throw new Error(`a building ${y1 - y0 + 1} rows high does not fit the row`);
    }
    const shades = (spr.groundShadow || []).map((outline) => outline.map(([x, y]) => [x - x0, y - y0 + top]));
    const wide = Math.ceil((x1 - x0 + 1) / 2) * 2;
    const reach = Math.ceil(Math.max(wide, ...shades.flat().map(([x]) => x)));
    const out = new pix.Buf(reach, StreetRow.VISIBLE);
    out.house = wide;
    for (const outline of shades) {
      out.poly(outline, (x, y) => (y >= StreetRow.GRASS ? StreetRow.GROUND_SHADE : 0));
    }
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const c = spr.get(x, y);
        if (c) {
          out.set(x - x0, y - y0 + top, c);
        }
      }
    }
    return out;
  }

  /**
   * A building's shadow on the grass and the lane: one cool dark tone, never two on one spot
   * (packed as pix.js packs colours, alpha first).
   */
  static GROUND_SHADE = 0x542a2a12;

  /**
   * The street the houses stand on: the trees at its end, the grass with its tufts and flowers,
   * a few trees, and the lane in front of the houses, painted by the first screen's own sky and
   * ground (world.js paintMarket()); then the same mirrored, so it repeats without a seam. The
   * sky is left clear: the header has the same colour.
   */
  static street(world, pix) {
    const half = StreetRow.PERIOD.street / 2;
    const rows = StreetRow.VISIBLE;
    // the lane runs level across the picture: along it, x + y stays the same
    const c = 8;
    const cam = [half / 2, StreetRow.LANE + 9 - c * world.TH];
    const reach = half / world.TW / 4 + 3;
    const lane = [];
    for (let k = -reach; k <= reach; k += 2) {
      const sway = Math.round(k / 2) % 2 ? 0.06 : -0.06;
      lane.push([c / 2 + k + sway, c / 2 - k + sway]);
    }
    const { W } = world.projector(...cam);
    const L = {
      seed: 29, houses: [], signs: [], lamps: [], stalls: [], props: [], fences: [], plazas: [], ponds: [], dirt: [], beds: [],
      roads: [{ hw: 0.78, pts: lane }],
      trees: StreetRow.TREES.map(([x, y, kind, size]) => [kind, ...W(half - x, y), size]),
      clear: [{ x: 0, y: 0, r: 1e6 }],
    };
    const { buf } = world.paintMarket(L, half, rows, cam, {}, { skyH: StreetRow.GRASS });
    const sky = pix.hex("#cfe5e2");
    StreetRow.clearTop(buf, sky);
    const out = new pix.Buf(half * 2, rows);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < half; x += 1) {
        const colour = buf.get(x, y);
        if (colour !== sky) {
          out.set(half + x, y, colour);
          out.set(half - 1 - x, y, colour);
        }
      }
    }
    return out;
  }

  /**
   * Take away a cloud the picture's top edge would cut through: the header has sky above it.
   */
  static clearTop(buf, sky) {
    const open = [];
    for (let x = 0; x < buf.w; x += 1) {
      open.push([x, 0]);
    }
    while (open.length) {
      const [x, y] = open.pop();
      if (x < 0 || y < 0 || x >= buf.w || y >= StreetRow.GRASS - 12 || buf.get(x, y) === sky) {
        continue;
      }
      buf.set(x, y, sky);
      open.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  }

  /**
   * The wall's coping: slabs of pale stone, one under each house for its name (the joint between
   * two slabs stands between two houses), and a run of slabs up to the first house. Its lit edge,
   * its foot, the run, one joint, and the shadow it throws on the wall below.
   */
  static coping(world, pix) {
    const w = StreetRow.PERIOD.coping;
    const tones = ["#8f8871", "#b3ac94", "#c6bfa7", "#d3ccb6", "#dcd6c3", "#ebe6d6"].map(pix.hex);
    const strip = (rows, width = 1) => {
      const buf = new pix.Buf(width, rows.length);
      rows.forEach((c, y) => buf.px.fill(c >>> 0, y * width, (y + 1) * width));
      return buf;
    };
    const joint = new pix.Buf(2, 1);
    joint.set(0, 0, tones[1]);
    joint.set(1, 0, tones[4]);
    const run = strip(new Array(24).fill(tones[3]), w);
    run.rect(w - 2, 0, 1, 24, tones[1]);
    run.rect(w - 1, 0, 1, 24, tones[4]);
    // a few chisel marks
    for (const [x, y, n] of [[7, 5, 3], [31, 10, 4], [14, 17, 2], [36, 20, 3]]) {
      run.rect(x, y, n, 1, tones[2]);
    }
    return {
      "row-coping": strip([world.COLORS.OUT, tones[5], tones[4], tones[4], tones[3]]),
      "row-coping-foot": strip([tones[2], tones[1], world.COLORS.OUT]),
      "row-coping-run": run,
      "row-coping-joint": joint,
      "row-coping-shade": strip(StreetRow.SHADE),
    };
  }

  /**
   * The coping's shadow on the wall, nearest row first: the wall's own darkest plum, in three
   * strengths (packed as pix.js packs colours, alpha first).
   */
  static SHADE = [0xb0261a1e, 0x80261a1e, 0x40261a1e];

  /**
   * A picture as an indexed PNG with its own transparency, always the same bytes for the same
   * picture.
   *
   * :param buf: A pix.js Buf; 0 is clear.
   * :return: The PNG, as a Buffer.
   */
  static encode(buf) {
    const colours = [...new Set([...buf.px].map((c) => c >>> 0))].sort((a, b) => (a >>> 24) - (b >>> 24) || a - b);
    if (colours.length > 256) {
      throw new Error("a house has more than 256 colours");
    }
    const index = new Map(colours.map((c, i) => [c, i]));
    const rows = Buffer.alloc((buf.w + 1) * buf.h);
    for (let y = 0; y < buf.h; y += 1) {
      for (let x = 0; x < buf.w; x += 1) {
        rows[y * (buf.w + 1) + 1 + x] = index.get(buf.px[y * buf.w + x] >>> 0);
      }
    }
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
    const clear = Buffer.from(colours.map((c) => c >>> 24).filter((alpha) => alpha < 255));
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      StreetRow.chunk("IHDR", header),
      StreetRow.chunk("PLTE", palette),
      ...(clear.length ? [StreetRow.chunk("tRNS", clear)] : []),
      StreetRow.chunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
      StreetRow.chunk("IEND", Buffer.alloc(0)),
    ]);
  }

  /**
   * One chunk of a PNG.
   */
  static chunk(type, body) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, "ascii");
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, "ascii"), body])) >>> 0, 0);
    return Buffer.concat([head, body, sum]);
  }
}
