// The board view on the street's pixel grid (design/quest-board/p2b, step 4b). Display only: it
// reads nothing private and changes no figure.
//
// - The art pixel is the street's: street/street.js sets --px (n device pixels, n whole, from
//   street/scale.js chooseScale()) on the board view's roots and sends "boardgrid". Every
//   picture and frame on the board is a whole multiple of it, drawn pixelated.
// - The page's frame (main#desk, the header, the footer, the shop view) is a whole number of art
//   pixels wide and starts on a whole device pixel (--qb-x, --qb-w), and its two columns, the
//   quest board and the guildmaster's counter, are whole art pixels (--qb-c1, --qb-c2), so every
//   frame laid on a whole art pixel from them lands on the device grid.
// - Frames (parchment, letters, slips, planks, fields, the ledger) are 9-slices. As on Tally
//   House's site (sites/arbiter/js/pixel-scale.js, FrameSnap), each is sized to whole art pixels
//   and painted whole into a canvas, one art pixel to one canvas pixel, shown as its background:
//   a browser draws border-image repeats a fraction of a pixel off at ratios such as 125%.
// - The lamp at the board's top left is its one light: the planks darken away from it in three
//   steps, dithered where the steps meet (a 4 x 4 ordered pattern), never a gradient.
// Without this script the style sheet's border-images and a fixed --px fallback show.

const $ = (selector, root = document) => root.querySelector(selector);

/**
 * The board's grid: the art pixel, the frame and its columns.
 */
export class BoardGrid {
  /**
   * The counter's width and the gap between the columns, in art pixels at the base art pixel of
   * 2 CSS pixels (scaled to keep about 360 and 40 CSS pixels at any art pixel), and the page's
   * gutter, its widest frame, and the width from which there are two columns.
   */
  static COUNTER = 360;
  static GAP = 40;
  /**
   * The counter's width in a recorded run (js/recorded-run.js, chatOff()), in art pixels: the chat is
   * off and he has one line to say, so the board takes the room. As wide as his shelf of tools, which
   * hangs there still (board-world.css, #desk[data-tools]::after).
   */
  static COUNTER_QUIET = 140;
  static GUTTER = 24;
  static WIDEST = 1440;
  static WIDEST_LARGE = 1640;
  static TWO_COLUMNS = 1100;

  /**
   * Below this many CSS pixels an art pixel is a phone's: lettering 7 art pixels high would stand
   * under 13 CSS pixels.
   */
  static FINE = 1.8;

  /**
   * The narrowest bill, in CSS pixels, that holds a member's address on its brass plate
   * ("tomas.guildstreet.site"), and the gap between two bills in art pixels.
   */
  static PLATE = 188;
  static BETWEEN = 7;

  /**
   * A member's bill in art pixels, 80 to 110: four to the board's row (the street's four shops),
   * or three, or two, where four would be narrower than an address.
   *
   * :param row: The row's width in art pixels.
   * :param unit: The art pixel in CSS pixels.
   * :param widest: The widest it gets, in art pixels.
   */
  static bill(row, unit, widest = 110) {
    const across = (count) => Math.floor((row - BoardGrid.BETWEEN * (count - 1)) / count);
    const count = [4, 3].find((many) => across(many) * unit >= BoardGrid.PLATE) || 2;
    return Math.max(80, Math.min(widest, across(count)));
  }

  /**
   * The current art pixel: {n, dpr, unit}, unit in CSS pixels.
   */
  static grid() {
    const dpr = window.devicePixelRatio || 1;
    const desk = document.getElementById("desk");
    const px = desk ? parseFloat(getComputedStyle(desk).getPropertyValue("--px")) : NaN;
    const unit = px > 0 ? px : Math.max(1, Math.round(2 * dpr)) / dpr;
    return { n: Math.max(1, Math.round(unit * dpr)), dpr: dpr, unit: unit };
  }

  /**
   * Lay the page's frame on the grid: --dp (one device pixel), --qb-w and --qb-x (the frame's
   * width in whole art pixels and its left edge on a whole device pixel), --qb-c1 and --qb-c2
   * (the board's and the counter's columns, whole art pixels), on each root of the board view.
   */
  static layout() {
    const { dpr, unit } = BoardGrid.grid();
    const width = document.documentElement.clientWidth;
    const widest = width >= 1760 ? BoardGrid.WIDEST_LARGE : BoardGrid.WIDEST;
    const gutter = width < 641 ? 14 : BoardGrid.GUTTER;
    const art = (css) => Math.floor(css / unit) * unit;
    const frame = art(Math.min(widest, width - 2 * gutter));
    const x = Math.round(((width - frame) / 2) * dpr) / dpr;
    const two = width >= BoardGrid.TWO_COLUMNS;
    const quiet = two && $("#assistant.is-recorded") !== null;
    const counter = quiet ? BoardGrid.COUNTER_QUIET * unit : art(width >= 1760 ? 420 : BoardGrid.COUNTER);
    const gap = art(width >= 1760 ? 48 : BoardGrid.GAP);
    const board = two ? frame - counter - gap : frame;
    // the cobbles under the whole page share the art pixel (body is not the page's root)
    document.body.style.setProperty("--qb-root-u", `${unit}px`);
    // the wall's courses start where the columns do (board-world.css, p3 wall)
    document.body.style.setProperty("--qb-wall-x", `${x}px`);
    for (const root of [$("#desk"), $(".site-header"), $(".site-footer"), $("#shop-view")]) {
      if (!root) {
        continue;
      }
      root.style.setProperty("--dp", `${1 / dpr}px`);
      // a phone's art pixel: the red planks take the taller lettering (board-world.css)
      root.toggleAttribute("data-fine", unit < BoardGrid.FINE);
      root.style.setProperty("--qb-w", `${frame}px`);
      root.style.setProperty("--qb-x", `${x}px`);
      // N1 (pre-deploy QA 12/17): the right margin as it is, not the left one again: x is rounded
      // to a device pixel, so at 1099 px the header's sky ran 1 px past the window's edge
      root.style.setProperty("--qb-r", `${Math.max(0, width - frame - x)}px`);
      root.style.setProperty("--qb-c1", `${board}px`);
      root.style.setProperty("--qb-c2", `${two ? counter : frame}px`);
      root.style.setProperty("--qb-gap", `${gap}px`);
      root.style.setProperty("--qb-bill", `${BoardGrid.bill(Math.floor((board - 28 * unit) / unit), unit, quiet ? 128 : 110) * unit}px`);
    }
  }

  // ------------------------------------------------------------------ the lamp's light
  /**
   * The 4 x 4 ordered dither, thresholds 0 to 15.
   */
  static BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  /**
   * The shade of the planks at a distance from the lamp, in art pixels: 0 (lit) to 3 (far),
   * with each step's edge dithered over 12 art pixels.
   *
   * :param d: The distance.
   * :param x: The art pixel's column, for the dither.
   * :param y: Its row.
   * :return: The step, 0 to 3.
   */
  static shadeAt(d, x, y) {
    const edges = [120, 230, 360];
    const band = 12;
    let step = 0;
    for (const edge of edges) {
      if (d >= edge + band / 2) {
        step += 1;
        continue;
      }
      if (d > edge - band / 2) {
        const t = (d - (edge - band / 2)) / band;
        if (t * 16 > BoardGrid.BAYER[(y % 4) * 4 + (x % 4)]) {
          step += 1;
        }
      }
      break;
    }
    return step;
  }

  /**
   * The darkness of each step: a plum, the oak's own shadow colour, at these alphas.
   */
  static STEPS = [0, 46, 84, 112];

  /**
   * Paint the light over the board, one art pixel to one canvas pixel: a band as wide as the
   * board and 420 art pixels high from its top (the rest of the board is the farthest step, a
   * flat colour under it). Shown as a background layer of the board (board-world.css reads
   * --qb-light).
   *
   * :param width: The board's width in art pixels.
   * :return: A data URL, or "" without a canvas.
   */
  static paintLight(width) {
    const height = 420;
    const canvas = document.createElement("canvas");
    if (!canvas.getContext) {
      return "";
    }
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const image = context.createImageData(width, height);
    // the lamp hangs under the roof at the board's top left
    const lx = 14, ly = 6;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        // the light falls wider than deep: the board is lit along its top first
        const d = Math.hypot((x - lx) * 0.78, (y - ly) * 1.12);
        const alpha = BoardGrid.STEPS[BoardGrid.shadeAt(d, x, y)];
        const i = (y * width + x) * 4;
        image.data[i] = 33;
        image.data[i + 1] = 20;
        image.data[i + 2] = 31;
        image.data[i + 3] = alpha;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png");
  }

  static lightWidth = 0;

  /**
   * Paint the board's light again when its width in art pixels changed.
   */
  static light() {
    const desk = $("#desk");
    if (!desk) {
      return;
    }
    const { unit } = BoardGrid.grid();
    const board = parseFloat(desk.style.getPropertyValue("--qb-c1")) || desk.clientWidth;
    const width = Math.round(board / unit);
    if (!(width > 0) || width === BoardGrid.lightWidth) {
      return;
    }
    BoardGrid.lightWidth = width;
    const url = BoardGrid.paintLight(width);
    if (url) {
      desk.style.setProperty("--qb-light", `url("${url}")`);
      desk.style.setProperty("--qb-c1-art", String(width));
    }
  }

  static start() {
    const again = () => {
      BoardGrid.layout();
      BoardGrid.lightWidth = 0;
      BoardGrid.light();
      FrameSnap.later(true);
    };
    again();
    window.addEventListener("boardgrid", again);
    window.addEventListener("resize", () => {
      BoardGrid.layout();
      BoardGrid.light();
    });
    FrameSnap.start();
  }
}

/**
 * Keeps every 9-slice frame of the board on the art pixel grid (the method of Tally House's
 * FrameSnap): each frame grows (fit) or shrinks (fill) to whole art pixels with an even
 * leftover against its middle tile, and is painted whole into a canvas shown as its background,
 * its border's width moved into its padding. The style sheet's border-image stays for pages
 * without scripts.
 */
export class FrameSnap {
  /**
   * [selector, mode, left, right, top, bottom, tile width, tile height, paint] in art pixels.
   * mode: "fill" (sized by its column: shrinks to whole art pixels), "fit" (sized by its words:
   * grows), "centre" (grows, and keeps an even margin each side in its parent, so a centred
   * part starts on a whole art pixel). paint: true (painted whole), "states" (painted with its
   * hover and pressed pictures too: buttons), false (sized only).
   */
  static FRAMES = [
    // parchment sheets and bills: 9, 11, 9, 12 around a 54 x 54 middle
    ["#desk :is(.request-panel:not(.is-editing) > .request-summary, .request-panel.is-editing, .member-card, .ask-panel, .answers-board .shop-front, .team-options > li.option, .team-summary, .result.sheet, .package-form, .next-steps:not([data-torn]), .no-taker, #team-chart, .send-strip, .activity[open], .packages-note, .relay-down, .replay.is-folded .replay-how[open] .replay-how-sheet), #desk #agent-app .ns-settings[open], #shop-view :is(.shop-form, .shop-preview)", "fill", 9, 11, 9, 12, 54, 54, true],
    // the sealed letter
    ["#desk .private-box, #shop-view .shop-confirm", "fill", 9, 11, 9, 12, 12, 12, true],
    // slips: the quest's slips, the steps' notes, packages, answers' slips, the colophon
    ["#desk :is(.quest-tabs > li, .step-link, .package-card, .blank-slip, .claims > li, .replay, .option-schedule tr:not(.head-row), .next-steps[data-torn], .ask-date-choices .linkish, .ask-date-other)", "fill", 4, 6, 5, 6, 20, 13, true],
    // the rail under the answers with the way on (board-world.css, "The way on")
    ["#desk:not(:has(> #replay:not([hidden], .is-done))) #members:not(:has(> .ask-panel)) > #members-foot:has(> #see-teams:not(:disabled, [hidden]))", "fill", 6, 9, 6, 10, 24, 12, true],
    // a slip sized by its words grows to whole art pixels instead
    ["#desk .candidate-package", "fit", 4, 6, 5, 6, 20, 13, true],
    // the guildmaster's ledger and his counter
    ["#desk #agent-app .ns-chat", "fill", 18, 12, 9, 13, 45, 54, true],
    ["#desk .assistant", "fill", 6, 9, 6, 10, 24, 12, true],
    // brass plates with an address; one centred on its bill keeps an even margin each side
    ["#desk :is(.answers-board .shop-sign .addr, .member-bill .site-address)", "fill", 4, 4, 3, 3, 6, 6, true],
    ["#desk :is(.site-address, .shop-sign .addr):not(.answers-board .addr, .member-bill .site-address)", "fit", 4, 4, 3, 3, 6, 6, true],
    // planks (buttons), with their hover and pressed pictures; an off button keeps the style
    // sheet's own picture (bare paper)
    ["#desk :is(#find-members, #ask-button, #see-teams, #teams-forward, #settle-button, #keep-sheet, .replay-next, .option-foot > button, .nodeal-actions > button:first-child, #add-member-button, #save-package, .next-steps:not([data-torn]) button), #shop-view :is(#shop-submit, #move-button)", "fit", 5, 7, 5, 7, 8, 8, "states"],
  ];

  static watched = new WeakSet();
  static images = new Map();
  static observer = null;
  static pending = false;

  static fit(length, ends, tile, up) {
    let whole = up ? Math.ceil(length - 0.01) : Math.floor(length + 0.01);
    if ((whole - ends - tile) % 2 !== 0) {
      whole += up ? 1 : -1;
    }
    return whole;
  }

  static image(url) {
    if (!FrameSnap.images.has(url)) {
      FrameSnap.images.set(url, new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = url;
      }));
    }
    return FrameSnap.images.get(url);
  }

  /**
   * Take a painted frame off, back to the style sheet's own picture.
   */
  static unpaint(element) {
    element.classList.remove("is-painted");
    element.style.padding = "";
    element.style.borderWidth = "";
    for (const name of ["--qb-frame", "--qb-frame-hover", "--qb-frame-down"]) {
      element.style.removeProperty(name);
    }
    delete element.dataset.framePadded;
    delete element.dataset.frameKey;
    delete element.dataset.frameHover;
    delete element.dataset.frameDown;
  }

  /**
   * One 9-slice drawn whole at a size in art pixels, each repeat from its part's start.
   *
   * :return: A data URL.
   */
  static draw(image, width, height, left, right, top, bottom) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = false;
    const sw = image.width - left - right;
    const sh = image.height - top - bottom;
    const dw = width - left - right;
    const dh = height - top - bottom;
    const part = (sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight) => {
      if (sWidth <= 0 || sHeight <= 0 || dWidth <= 0 || dHeight <= 0) {
        return;
      }
      for (let y = 0; y < dHeight; y += sHeight) {
        for (let x = 0; x < dWidth; x += sWidth) {
          const w = Math.min(sWidth, dWidth - x);
          const h = Math.min(sHeight, dHeight - y);
          context.drawImage(image, sx, sy, w, h, dx + x, dy + y, w, h);
        }
      }
    };
    part(0, 0, left, top, 0, 0, left, top);
    part(left, 0, sw, top, left, 0, dw, top);
    part(image.width - right, 0, right, top, width - right, 0, right, top);
    part(0, top, left, sh, 0, top, left, dh);
    part(left, top, sw, sh, left, top, dw, dh);
    part(image.width - right, top, right, sh, width - right, top, right, dh);
    part(0, image.height - bottom, left, bottom, 0, height - bottom, left, bottom);
    part(left, image.height - bottom, sw, bottom, left, height - bottom, dw, bottom);
    part(image.width - right, image.height - bottom, right, bottom, width - right, height - bottom, right, bottom);
    return canvas.toDataURL("image/png");
  }

  /**
   * Paint a frame whole and show it as the element's background (see the class's note).
   */
  static async paint(element, spec) {
    const [selector, , left, right, top, bottom, , , mode] = spec;
    if (!element.matches(selector)) {
      return;
    }
    if (mode === "states" && (element.disabled || element.getAttribute("aria-disabled") === "true")) {
      FrameSnap.unpaint(element);
      return;
    }
    // the picture the style sheet gives it now (a note turns current, a bill old): read with the
    // painted look off and put back at once, in one task, so nothing is drawn in between
    const had = element.classList.contains("is-painted");
    element.classList.remove("is-painted");
    const match = /^url\("?(.*?)"?\)$/.exec(getComputedStyle(element).borderImageSource || "");
    if (had) {
      element.classList.add("is-painted");
    }
    if (!match) {
      element.classList.remove("is-painted");
      return;
    }
    const { unit } = BoardGrid.grid();
    const box = element.getBoundingClientRect();
    const width = Math.round(box.width / unit);
    const height = Math.round(box.height / unit);
    // a plank read while the pointer is on it or pressing it gives its hover or pressed
    // picture: its base is the plain one (p2b2: "plank-red-hover-hover.png" was asked for)
    const base = mode === "states" ? match[1].replace(/-(?:hover|down)\.png$/, ".png") : match[1];
    const key = `${width}x${height}@${unit}|${base}`;
    if (!width || !height || element.dataset.frameKey === key) {
      // the same frame as before, on an element whose classes were set anew (the second sheet of the
      // same size on the Agreement step): it is painted already, and says so again
      if (width && height && element.style.getPropertyValue("--qb-frame")) {
        element.classList.add("is-painted");
      }
      return;
    }
    element.dataset.frameKey = key;
    const sources = [["--qb-frame", base]];
    if (mode === "states") {
      sources.push(["--qb-frame-hover", base.replace(/\.png$/, "-hover.png")], ["--qb-frame-down", base.replace(/\.png$/, "-down.png")]);
    }
    const painted = [];
    for (const [name, url] of sources) {
      try {
        painted.push([name, FrameSnap.draw(await FrameSnap.image(url), width, height, left, right, top, bottom)]);
      } catch {
        // a picture that does not load: that state keeps the base
      }
    }
    if (element.dataset.frameKey !== key || !painted.length) {
      return;
    }
    for (const [name, url] of painted) {
      element.style.setProperty(name, `url("${url}")`);
    }
    if (painted.some(([name]) => name === "--qb-frame-hover")) {
      element.dataset.frameHover = "yes";
    }
    if (painted.some(([name]) => name === "--qb-frame-down")) {
      element.dataset.frameDown = "yes";
    }
    element.classList.add("is-painted");
    if (!element.dataset.framePadded) {
      // the painted frame needs no border: its width goes into the padding, exactly
      element.dataset.framePadded = "yes";
      const style = getComputedStyle(element);
      const pad = (side, slice) => `${parseFloat(style[`padding${side}`]) + slice * unit}px`;
      element.style.padding = `${pad("Top", top)} ${pad("Right", right)} ${pad("Bottom", bottom)} ${pad("Left", left)}`;
      element.style.borderWidth = "0";
    }
  }

  static snapOne(element, spec) {
    const [, how, left, right, top, bottom, tileW, tileH, paint] = spec;
    const { unit } = BoardGrid.grid();
    let mode = how;
    element.style.minHeight = "";
    element.style.minWidth = "";
    if (mode !== "centre") {
      element.style.maxWidth = "";
    }
    // an address plate as wide as its words (a phone's bill) grows to whole art pixels: shrunk
    // by one, its address would break in two
    if (mode === "fill" && element.matches(".addr, .site-address") && getComputedStyle(element).justifySelf === "start") {
      mode = "fit";
    }
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) {
      return;
    }
    const height = FrameSnap.fit(box.height / unit, top + bottom, tileH, true);
    if (Math.abs(height * unit - box.height) > 0.01) {
      element.style.minHeight = `${height * unit}px`;
    }
    let width = FrameSnap.fit(box.width / unit, left + right, tileW, mode !== "fill");
    if (mode === "centre" && element.parentElement) {
      // centred in its parent: what is left over must split evenly, in whole art pixels
      const parent = element.parentElement;
      const style = getComputedStyle(parent);
      const room = Math.round((parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / unit);
      if ((room - width) % 2 !== 0) {
        width += 2;
        if ((room - width) % 2 !== 0) {
          width -= 1;
        }
      }
    }
    if (Math.abs(width * unit - box.width) > 0.01) {
      element.style[mode === "fill" ? "maxWidth" : "minWidth"] = `${width * unit}px`;
    }
    if (paint === "states") {
      FrameSnap.place(element, unit);
    }
    if (paint) {
      requestAnimationFrame(() => FrameSnap.paint(element, spec));
    }
  }

  /**
   * A plank after words of any width ("Back" beside "See teams") starts between two art pixels, and
   * its lettering with it: move it right, by less than one, to the next whole one of the board (or
   * of the shop's sheet).
   */
  static place(element, unit) {
    element.style.left = "";
    const board = element.closest(".shop-form") || document.getElementById("board") || document.getElementById("desk");
    const from = (element.getBoundingClientRect().left - board.getBoundingClientRect().left) / unit;
    const past = from - Math.floor(from + 0.01);
    if (past > 0.01) {
      element.style.left = `${(1 - past) * unit}px`;
    }
  }

  static scan(reset = false) {
    const unit = String(BoardGrid.grid().unit);
    const framed = new Set();
    for (const spec of FrameSnap.FRAMES) {
      for (const element of document.querySelectorAll(spec[0])) {
        framed.add(element);
        if (reset || element.dataset.frameUnit !== unit) {
          FrameSnap.bare(element);
          element.dataset.frameUnit = unit;
        }
        if (!FrameSnap.watched.has(element)) {
          FrameSnap.watched.add(element);
          FrameSnap.observer?.observe(element);
        }
        if (element.getClientRects().length) {
          FrameSnap.snapOne(element, spec);
        }
      }
    }
    // framed only while open (the model settings, on parchment), and closed again: bare, or it
    // keeps the open sheet's height with nothing on it
    for (const element of document.querySelectorAll("#desk .is-painted")) {
      if (!framed.has(element)) {
        FrameSnap.bare(element);
      }
    }
  }

  /**
   * Take a frame's picture and its snapped size off an element.
   */
  static bare(element) {
    for (const property of ["minHeight", "minWidth", "maxWidth", "left"]) {
      element.style[property] = "";
    }
    FrameSnap.unpaint(element);
  }

  static later(reset = false) {
    if (FrameSnap.pending) {
      return;
    }
    FrameSnap.pending = true;
    requestAnimationFrame(() => {
      FrameSnap.pending = false;
      FrameSnap.scan(reset);
    });
  }

  static start() {
    FrameSnap.observer = new ResizeObserver(() => FrameSnap.later(false));
    new MutationObserver(() => FrameSnap.later(false)).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-step", "data-view", "open", "disabled", "aria-disabled", "aria-current", "data-state"] });
    window.addEventListener("resize", () => FrameSnap.later(true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => FrameSnap.later(true));
    }
    FrameSnap.scan(true);
  }
}

/**
 * What hangs under the guildmaster's plank (board-world.css, p3 wall): his lantern and his
 * tools, drawn only as far as the window has room under the plank. The plank holds the live
 * conversation too, and then there is none; it changes height when that opens or folds, or when
 * "How your data moves" does.
 */
export class WallTools {
  /**
   * How much room each hang needs, in art pixels: under the plank's foot, and across the plank.
   */
  static HANGS = [["full", 184, 130], ["short", 122, 130], ["lamp", 60, 90]];
  /**
   * Where the plank is held while the board scrolls (skin.css, #assistant), in CSS pixels.
   */
  static TOP = 16;

  /**
   * :param room: The room under the plank, in art pixels.
   * :param across: The plank's width, in art pixels.
   * :return: The most that fits: "full", "short", "lamp" or "".
   */
  static hang(room, across) {
    const fits = WallTools.HANGS.find(([, high, wide]) => room >= high && across >= wide);
    return fits ? fits[0] : "";
  }

  /**
   * The air over the request on his plank, in art pixels: its nails stand in it.
   */
  static AIR = 3;

  /**
   * Hang the request on his plank in a recorded run (p50; board-world.css, #desk[data-hung]). The chat
   * is off there and the plank had one line to say, beside a board whose request had long scrolled
   * away: what was asked now stays beside what comes of it, where a live run has the chat's paper.
   *
   * The request keeps its place in the page. "How your data moves" makes room under itself, and the
   * request is laid over that room, held as the plank is: --qb-note is its height, --qb-note-y how far under the
   * plank's top it starts. It stays on the board while it is being edited, and where the plank would
   * then be longer than the window (its notes open on a low one).
   *
   * :param desk: The page's frame.
   * :param plank: The guildmaster's plank.
   * :param two: Whether the page has two columns.
   * :param unit: The art pixel.
   */
  static hangRequest(desk, plank, two, unit) {
    const [request, sheet, notes] = ["#request", "#request-summary", "#data-notes"].map((selector) => $(selector));
    const root = document.body.style;
    if (two && request && sheet && notes && plank.classList.contains("is-recorded") && desk.hasAttribute("data-started") && !request.classList.contains("is-editing")) {
      desk.dataset.hung = "";
      const note = Math.ceil(sheet.getBoundingClientRect().height / unit) * unit;
      root.setProperty("--qb-note", `${note}px`);
      WallTools.placeRequest(plank, notes, unit);
      if (note > 0 && plank.scrollHeight <= plank.clientHeight + 1) {
        return;
      }
    }
    delete desk.dataset.hung;
    root.removeProperty("--qb-note");
    root.removeProperty("--qb-note-y");
  }

  /**
   * Put the request that hangs on his plank under the notes, folded or not. It changes no size.
   *
   * :param plank: The guildmaster's plank.
   * :param notes: "How your data moves".
   * :param unit: The art pixel.
   */
  static placeRequest(plank, notes, unit) {
    const over = notes.getBoundingClientRect().bottom - plank.getBoundingClientRect().top + WallTools.AIR * unit;
    document.body.style.setProperty("--qb-note-y", `${Math.round(over / unit) * unit}px`);
  }

  /**
   * Measure the plank and hang what fits under it.
   *
   * :param whole: False while the browser is telling of changed sizes: then the request on the plank is
   *     only put in its place. Whether it hangs there, and how high it is, change the plank's own
   *     size, which is for the next frame.
   */
  static measure(whole = true) {
    const desk = $("#desk");
    const plank = $("#assistant");
    if (!desk || !plank) {
      return;
    }
    const { unit } = BoardGrid.grid();
    const two = document.documentElement.clientWidth >= BoardGrid.TWO_COLUMNS;
    if (whole) {
      WallTools.hangRequest(desk, plank, two, unit);
    } else if ("hung" in desk.dataset) {
      WallTools.placeRequest(plank, $("#data-notes"), unit);
    }
    const box = plank.getBoundingClientRect();
    // held lower while the street's houses hold to the window's top (js/street-strip.js)
    const held = parseFloat(document.documentElement.style.getPropertyValue("--qb-hold")) || 0;
    const room = (window.innerHeight - WallTools.TOP - held - box.height) / unit;
    const hang = two && box.height ? WallTools.hang(room, box.width / unit) : "";
    // on the body: the wall behind the board reads it too
    document.body.style.setProperty("--qb-plank", `${Math.round(box.height / unit) * unit}px`);
    if (hang) {
      desk.dataset.tools = hang;
    } else {
      delete desk.dataset.tools;
    }
  }

  static start() {
    const plank = $("#assistant");
    if (!plank) {
      return;
    }
    const sizes = new ResizeObserver(() => {
      WallTools.measure(false);
      requestAnimationFrame(() => WallTools.measure());
    });
    sizes.observe(plank);
    for (const node of [$("#request-summary"), $("#data-notes")]) {
      if (node) {
        sizes.observe(node);
      }
    }
    window.addEventListener("resize", () => WallTools.measure());
    window.addEventListener("boardgrid", () => WallTools.measure());
    window.addEventListener("streetstrip", () => WallTools.measure());
    WallTools.measure();
  }
}

if (typeof window !== "undefined" && typeof window.matchMedia === "function" && typeof ResizeObserver === "function") {
  BoardGrid.start();
  WallTools.start();
}
