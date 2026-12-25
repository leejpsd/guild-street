// One art pixel, the same size everywhere on the page, and the same size as on Guild Street's
// street in the same window (Guild Street's pixel rule; on a screen with a whole device pixel
// ratio where the street's art pixel is a fraction of a CSS pixel, such as a phone at 3x, the
// next whole CSS pixel: PixelScale.devicePixels()).
//
// Every pixel picture and pixel frame on the page is drawn at a whole number of device pixels
// per art pixel, so no pixel is wider than its neighbour and nothing is smoothed, and walking
// from the street into Tally House does not change the size of its pixels. The rule is the
// street's (sites/desk/street/scale.js chooseScale()): n device pixels per art pixel, the
// largest whole n at which the whole street fits the window. A page cannot import from the
// street's site, so the rule is written out here with the street's own numbers, as the member
// pages write it (PixelScale in their page.js); design/quest-board/p2same/scale-sync.mjs runs
// this rule and the street's over hundreds of windows and reports any window where they differ.
// The page's --px is n / ratio CSS pixels. styles.css uses var(--px) for every picture, frame
// and edge (a whole multiple of it), with image-rendering: pixelated, and has a fallback for
// pages without scripts.
//
// It sets --px and --px-n on <html> and sends "pixelscale" on window whenever they change: a
// resize, a zoom, a move to another screen. It also puts the street picture's middle at the
// frame's middle (--street-x). Display only: it reads nothing private.
// FirstScreen keeps the counting table in the first screen; PlankLetters, below, letters the oak planks in
// the guild's small pixel hand ("Try it", the red one, is set in the street's lettering: styles.css).

/**
 * Works out and keeps the page's art pixel size.
 */
export class PixelScale {
  /**
   * The smallest CSS length that is a whole number of device pixels and that the browser's
   * layout holds exactly (it counts in sixty-fourths of a CSS pixel): what the frame's and the
   * street picture's left edges are rounded to, so their art pixels land on device pixels.
   *
   * :param ratio: The device pixel ratio.
   * :return: The length in CSS pixels.
   */
  static layoutStep(ratio) {
    for (let k = 1; k <= 64; k += 1) {
      const length = k / ratio;
      if (Math.abs(length * 64 - Math.round(length * 64)) < 1e-6) {
        return length;
      }
    }
    return 1 / ratio;
  }

  /**
   * The street's numbers (sites/desk/street/layout.js core, scale.js keepBox(), boardBox(),
   * MARGIN, MIN_K, skyFor(), WIDE_FROM), in art pixels: the wide street and a phone's.
   */
  static WIDE = 900;
  static STREET = {
    wide: { core: [620, 330], keep: [-345, -196, 275, 149], head: [-345, -132, -104, 68], margin: [8, 6, 6], minK: 1.5 },
    tall: { core: [256, 908], keep: [-117, -242, 134, 608], margin: [2, 0, 0], minK: 1 },
  };

  /**
   * The device pixels per art pixel the street uses for a window (sites/desk/street/scale.js
   * modeFor() and chooseScale()): on a window from 900 CSS pixels wide where the whole wide street
   * fits across at its least art pixel (1.5 CSS pixels), the largest whole n at which it fits the
   * window (or, too short for it, at which it fits across with the board in the first screen); on
   * a narrower desktop window, the tall street at that least art pixel; on a phone's window, the
   * largest n at which the tall street fits across.
   *
   * :param width: The window's width in CSS pixels (the document's client width).
   * :param height: The window's height in CSS pixels.
   * :param ratio: The device pixel ratio.
   * :return: A whole number, at least 1.
   */
  static streetPixels(width, height, ratio) {
    const { wide, tall } = PixelScale.STREET;
    const across = (street, n) => Math.ceil(street.margin[0] - street.keep[0]) <= Math.floor(width / (n / ratio) - street.margin[0] - street.keep[2]);
    const down = (n) => Math.ceil(wide.margin[1] - wide.keep[1]) <= Math.floor(height / (n / ratio) - wide.margin[2] - wide.keep[3]);
    if (width >= PixelScale.WIDE) {
      const least = Math.max(1, Math.ceil(wide.minK * ratio - 1e-6));
      if (!across(wide, least)) {
        return least;
      }
      const sky = Math.round(Math.min(176, Math.max(124, height * 0.17)));
      const nCore = Math.max(1, Math.floor(Math.min(width / wide.core[0], (height - sky) / wide.core[1]) * ratio + 1e-6));
      for (let n = nCore + 1; n >= least; n -= 1) {
        if (across(wide, n) && down(n)) {
          return n;
        }
      }
      let wider = 0;
      for (let n = Math.max(nCore, least); n >= least; n -= 1) {
        if (!across(wide, n)) {
          continue;
        }
        const unit = n / ratio;
        const cy = Math.max(Math.ceil(wide.margin[1] - wide.head[1]), Math.min(Math.ceil(wide.margin[1] - wide.keep[1]), Math.floor(height / unit - wide.margin[2] - wide.head[3])));
        if ((cy + wide.head[3] + wide.margin[2]) * unit <= height + 1e-6) {
          return n;
        }
        wider = wider || n;
      }
      return wider || Math.max(nCore, least);
    }
    const nCore = Math.max(1, Math.floor((width / tall.core[0]) * ratio + 1e-6));
    const nMin = Math.max(1, Math.ceil(tall.minK * ratio - 1e-6));
    for (let n = nCore + 1; n >= nMin; n -= 1) {
      if (across(tall, n)) {
        return n;
      }
    }
    return Math.max(nCore, nMin);
  }

  /**
   * The device pixels per art pixel this page uses: the street's, except on a screen whose
   * device pixel ratio is a whole number of 2 or more where the street's n is not a multiple of
   * it. There one art pixel would be a fraction of a CSS pixel (4/3 at 390x844@3), which the
   * browser's layout, counting in sixty-fourths of a CSS pixel, cannot hold: the frames drawn in
   * nine slices (the planks, the paper, the window) would slip a device pixel here and there. So
   * the page takes the next larger multiple of the ratio (390x844@3: 6, 2 CSS pixels), when its
   * layout still fits the window (fits()); otherwise the street's. Such a phone's pixels are then
   * larger than its street's, by design: every pixel on the page stays the same size.
   *
   * :param width: The window's width in CSS pixels (the document's client width).
   * :param height: The window's height in CSS pixels.
   * :param ratio: The device pixel ratio.
   * :return: A whole number, at least 1.
   */
  static devicePixels(width, height, ratio) {
    const n = PixelScale.streetPixels(width, height, ratio);
    if (!Number.isInteger(ratio) || ratio < 2 || n % ratio === 0) {
      return n;
    }
    const whole = Math.ceil(n / ratio) * ratio;
    return PixelScale.fits(width, whole / ratio) ? whole : n;
  }

  /**
   * Whether the page's layout fits a window at an art pixel of this many CSS pixels: on a
   * phone's window the narrowest layout (the window picture beside a column of words, the wall's
   * gutters) needs 180 art pixels; on a wide one, the two columns (352 CSS pixels or 104 art
   * pixels, and 448 CSS pixels), the gap between them and the gutters (22 art pixels).
   *
   * :param width: The window's width in CSS pixels.
   * :param unit: One art pixel in CSS pixels.
   * :return: True when it fits.
   */
  static fits(width, unit) {
    if (width < PixelScale.WIDE) {
      return 180 * unit <= width;
    }
    return Math.max(352, 104 * unit) + 22 * unit + 448 <= width;
  }

  /**
   * The size of one art pixel in CSS pixels, as set on the page now.
   *
   * :return: The size.
   */
  static cssPixels() {
    const ratio = window.devicePixelRatio || 1;
    return PixelScale.devicePixels(document.documentElement.clientWidth, window.innerHeight, ratio) / ratio;
  }

  /**
   * The page's frame: at most 384 art pixels wide, with 6 art pixels of wall on each side.
   */
  static FRAME = 384;
  static GUTTER = 6;

  /**
   * Below this many CSS pixels an art pixel is a phone's: the main button takes the headings'
   * taller lettering there (styles.css), as on the board (sites/desk/js/board-grid.js).
   */
  static FINE = 1.8;

  /**
   * Set --px and --px-n on the root element, with --dp (one device pixel) and --frame-x (the
   * centred frame's left edge, on a whole device pixel), and send "pixelscale" on window when
   * the art pixel changes.
   */
  static apply() {
    const ratio = window.devicePixelRatio || 1;
    const root = document.documentElement;
    const width = root.clientWidth;
    const n = PixelScale.devicePixels(width, window.innerHeight, ratio);
    const unit = n / ratio;
    const frame = Math.min(width - 2 * PixelScale.GUTTER * unit, PixelScale.FRAME * unit);
    // a place on a whole device pixel that the browser can also hold exactly (its layout counts in
    // sixty-fourths of a CSS pixel: at a ratio of 3 a whole CSS pixel, at 1.25 four), and on the
    // art pixel grid from the page's left edge, so the street, the frame and everything on the
    // wall share one grid
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const device = Math.round(PixelScale.layoutStep(ratio) * ratio);
    const step = ((n * device) / gcd(n, device)) / ratio;
    const snap = (value) => Math.round(value / step) * step;
    root.style.setProperty("--dp", `${1 / ratio}px`);
    root.style.setProperty("--frame-x", `${snap((width - frame) / 2)}px`);
    // the street picture (art/street.png, 960 art pixels wide) centred on the frame
    root.style.setProperty("--street-x", `${snap(snap(width / 2) - 480 * unit)}px`);
    const px = `${Math.ceil(unit * 1e6) / 1e6}px`;
    if (root.style.getPropertyValue("--px") === px) {
      return;
    }
    root.style.setProperty("--px", px);
    root.style.setProperty("--px-n", String(n));
    root.toggleAttribute("data-fine", unit < PixelScale.FINE);
    window.dispatchEvent(new CustomEvent("pixelscale", { detail: { n: n, ratio: ratio } }));
  }

  /**
   * Keep --px right as the window is resized, zoomed or moved to another screen.
   */
  static start() {
    PixelScale.apply();
    window.addEventListener("resize", PixelScale.apply);
    const watchRatio = () => {
      window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener("change", () => {
        PixelScale.apply();
        watchRatio();
      }, { once: true });
    };
    watchRatio();
  }

  /**
   * Show the way back to Guild Street: the local desk for a site served on this computer,
   * otherwise the public street.
   *
   * :param link: The link, hidden until it has its address.
   */
  static streetLink(link) {
    const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(location.hostname);
    link.href = local ? "http://127.0.0.1:8080/" : "https://guildstreet.site/";
    link.hidden = false;
  }
}

/**
 * Keeps the counting table in the first screen, whole. The page opens on the street outside the
 * hall, then the hall's sign, and the table with the two letters, the button and the scale; on a
 * phone and in a short window (a laptop at 125% or 150%) that is more than one screen. There the
 * page gets the class is-short on its root element, and styles.css shows less of the street and the
 * cornice and draws the spaces in. In a window shorter still (a small laptop under its browser's
 * bars) it also gets is-shorter, which draws the spaces in further, and the street gives up its
 * top rows (--street-trim), as many as are missing and no more: the clock's face and the name in
 * the frieze always show. A window with room for all of it keeps all of it. Display only.
 */
export class FirstScreen {
  /**
   * A window narrower than this, in CSS pixels, is a phone's or an upright tablet's: always short, and
   * never shorter, so the page does not change under the visitor's finger when the browser's own bars
   * fold away and the window grows. There styles.css alone gives the street its height.
   */
  static PHONE = PixelScale.WIDE;

  /**
   * The least space under the table, in art pixels, for the page to count as fitting.
   */
  static SPARE = 4;

  /**
   * The most rows the short street gives up, in art pixels: down to just above the clock's face (row
   * 31 of art/street.png).
   */
  static TRIM = 25;

  /**
   * Whether the first screen has to be the short one.
   *
   * :param width: The window's width in CSS pixels.
   * :param height: The window's height in CSS pixels.
   * :param bottom: The table's lower edge from the page's top, in CSS pixels, with nothing
   *   drawn in.
   * :param unit: One art pixel in CSS pixels.
   * :return: True for the short one.
   */
  static isShort(width, height, bottom, unit) {
    return width < FirstScreen.PHONE || bottom + FirstScreen.SPARE * unit > height;
  }

  /**
   * The rows of the street to give up so the table fits.
   *
   * :param height: The window's height in CSS pixels.
   * :param bottom: The table's lower edge, in CSS pixels, with the spaces drawn in.
   * :param unit: One art pixel in CSS pixels.
   * :return: A whole number from 0 to TRIM.
   */
  static trim(height, bottom, unit) {
    const missing = Math.ceil((bottom - height) / unit + FirstScreen.SPARE - 1e-6);
    return Math.max(0, Math.min(FirstScreen.TRIM, missing));
  }

  /**
   * Measure the page as it is in a tall window, and draw it in as far as this one needs.
   *
   * :param table: The counting table.
   */
  static apply(table) {
    const root = document.documentElement;
    const unit = PixelScale.cssPixels();
    const bottom = () => table.getBoundingClientRect().bottom + window.scrollY;
    root.classList.remove("is-short", "is-shorter");
    root.style.removeProperty("--street-trim");
    if (!FirstScreen.isShort(root.clientWidth, window.innerHeight, bottom(), unit)) {
      return;
    }
    root.classList.add("is-short");
    if (root.clientWidth < FirstScreen.PHONE || bottom() + FirstScreen.SPARE * unit <= window.innerHeight) {
      return;
    }
    root.classList.add("is-shorter");
    root.style.setProperty("--street-trim", String(FirstScreen.trim(window.innerHeight, bottom(), unit)));
  }

  /**
   * Keep it right: now, once the board has its steps and the page its font, and whenever the
   * window changes, at once and after its frames are sized. A page without the table (the seal
   * tool) is left alone.
   */
  static start() {
    const table = document.getElementById("board");
    if (!table) {
      return;
    }
    const apply = () => FirstScreen.apply(table);
    apply();
    window.addEventListener("load", apply);
    window.addEventListener("resize", () => {
      apply();
      requestAnimationFrame(apply);
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(apply);
    }
  }
}

/**
 * Keeps every 9-slice frame on the art pixel grid. A frame (a sheet, a board, a plank) is a
 * picture cut in nine; its edges and middle repeat, and the browser centres the repeats in
 * each part. When a part's length is not a whole number of art pixels, or its leftover after
 * the repeats is odd, the centred pattern lands part of an art pixel off, and its pixels come
 * out uneven. So each frame's size is nudged to a whole number of art pixels with an even
 * leftover: a frame sized by its text grows by at most two art pixels, and one sized by its
 * column shrinks by at most two. Display only.
 */
export class FrameSnap {
  /**
   * The frames on the page: a selector, how it is sized ("fit" to its content, or "fill" its
   * column), and its picture's slices and middle tile in art pixels: [left, right, top,
   * bottom, tile width, tile height], and true for a frame painted whole (paint()).
   */
  static FRAMES = [
    [".bills .seller, .book, .tool, main.window", "fill", 9, 11, 9, 12, 54, 54, true],
    [".chirograph .sheet", "fill", 9, 11, 0, 12, 54, 54],
    [".letter", "fill", 9, 11, 9, 12, 12, 12, true],
    [".cloth-frame", "fit", 8, 11, 8, 12, 8, 8, true, "frame only"],
    [".assistant", "fill", 18, 12, 9, 13, 45, 54, true],
    [".plank, .page form button, .window button, .tool button, .street-link, #agent-app #ns-send", "fit", 5, 7, 5, 7, 8, 8],
  ];

  /**
   * The elements already watched.
   */
  static watched = new WeakSet();

  /**
   * The next whole number of art pixels at or past a length whose part between the slices
   * leaves an even remainder against the tile.
   *
   * :param length: The length, in art pixels (any number).
   * :param ends: The two slices, in art pixels.
   * :param tile: The middle tile, in art pixels.
   * :param up: True to round up, false to round down.
   * :return: The length, in whole art pixels.
   */
  static fit(length, ends, tile, up) {
    let whole = up ? Math.ceil(length - 0.01) : Math.floor(length + 0.01);
    if ((whole - ends - tile) % 2 !== 0) {
      whole += up ? 1 : -1;
    }
    return whole;
  }

  /**
   * Pictures already loaded, by address.
   */
  static images = new Map();

  /**
   * Load a picture once.
   *
   * :param url: Its address (a data URL or a file beside the page).
   * :return: A promise of the loaded image.
   */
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
   * Paint a frame whole, one art pixel to one canvas pixel, and show it as the element's
   * background in place of its border-image. The browser draws a border-image's repeats at a
   * fractional device pixel ratio (such as a laptop at 125%) with tiles a fraction of a pixel
   * off; a background picture it draws exactly. Here every repeat starts at its part's start.
   * The style sheet's border-image stays as it is for pages without scripts.
   *
   * :param element: The frame.
   * :param spec: Its entry from FRAMES: [selector, mode, left, right, top, bottom, ...].
   */
  static async paint(element, spec) {
    const [, , left, right, top, bottom] = spec;
    if (!element.dataset.frameSource) {
      const source = getComputedStyle(element).borderImageSource;
      const match = /^url\("?(.*?)"?\)$/.exec(source || "");
      if (!match) {
        return;
      }
      element.dataset.frameSource = match[1];
    }
    const ratio = window.devicePixelRatio || 1;
    const unit = PixelScale.devicePixels(document.documentElement.clientWidth, window.innerHeight, ratio) / ratio;
    const box = element.getBoundingClientRect();
    const width = Math.round(box.width / unit);
    const height = Math.round(box.height / unit);
    const key = `${width}x${height}`;
    if (!width || !height || element.dataset.frameKey === key) {
      return;
    }
    element.dataset.frameKey = key;
    const image = await FrameSnap.image(element.dataset.frameSource);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = false;
    const sw = image.width - left - right;
    const sh = image.height - top - bottom;
    const dw = width - left - right;
    const dh = height - top - bottom;
    // one part: the source rectangle tiled from the destination rectangle's start, clipped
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
    if (spec[9] !== "frame only") {
      part(left, top, sw, sh, left, top, dw, dh);
    }
    part(image.width - right, top, right, sh, width - right, top, right, dh);
    part(0, image.height - bottom, left, bottom, 0, height - bottom, left, bottom);
    part(left, image.height - bottom, sw, bottom, left, height - bottom, dw, bottom);
    part(image.width - right, image.height - bottom, right, bottom, width - right, height - bottom, right, bottom);
    if (element.dataset.frameKey !== key) {
      return;
    }
    element.style.background = `url("${canvas.toDataURL("image/png")}") 0 0 / 100% 100% no-repeat`;
    element.style.borderImage = "none";
    if (!element.dataset.framePadded) {
      // The browser rounds a border's width down to a whole CSS pixel, which at 125% is not a
      // whole art pixel; the painted frame needs no border, so its width goes into the padding,
      // exactly, and the content keeps its place on the grid.
      element.dataset.framePadded = "yes";
      const style = getComputedStyle(element);
      const pad = (side, slice) => `${parseFloat(style[`padding${side}`]) + slice * unit}px`;
      element.style.padding = `${pad("Top", top)} ${pad("Right", right)} ${pad("Bottom", bottom)} ${pad("Left", left)}`;
      element.style.borderWidth = "0";
    }
  }

  /**
   * Nudge one frame onto the grid, when it is off it.
   *
   * :param element: The frame.
   * :param spec: Its entry from FRAMES.
   */
  static snapOne(element, spec) {
    const [, mode, left, right, top, bottom, tileW, tileH] = spec;
    const ratio = window.devicePixelRatio || 1;
    const unit = PixelScale.devicePixels(document.documentElement.clientWidth, window.innerHeight, ratio) / ratio;
    // measure the frame as its content makes it, without an earlier nudge
    element.style.minHeight = "";
    element.style.minWidth = "";
    element.style.maxWidth = "";
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) {
      return;
    }
    const height = FrameSnap.fit(box.height / unit, top + bottom, tileH, true);
    if (Math.abs(height * unit - box.height) > 0.01) {
      element.style.minHeight = `${height * unit}px`;
    }
    const width = FrameSnap.fit(box.width / unit, left + right, tileW, mode === "fit");
    if (Math.abs(width * unit - box.width) > 0.01) {
      element.style[mode === "fit" ? "minWidth" : "maxWidth"] = `${width * unit}px`;
    }
    if (spec[8]) {
      requestAnimationFrame(() => FrameSnap.paint(element, spec));
    }
  }

  /**
   * Find the frames on the page, watch new ones for size changes, and snap them all.
   *
   * :param reset: True to clear earlier nudges first (after a resize).
   */
  static scan(reset = false) {
    for (const spec of FrameSnap.FRAMES) {
      for (const element of document.querySelectorAll(spec[0])) {
        if (reset) {
          for (const property of ["minHeight", "minWidth", "maxWidth", "padding", "borderWidth", "background", "borderImage"]) {
            element.style[property] = "";
          }
          delete element.dataset.framePadded;
          delete element.dataset.frameKey;
        }
        if (!FrameSnap.watched.has(element)) {
          FrameSnap.watched.add(element);
          FrameSnap.observer.observe(element);
        }
        FrameSnap.snapOne(element, spec);
      }
    }
  }

  /**
   * Snap the frames now and whenever the page changes: new frames, new text in a frame, a
   * resize or a new pixel size.
   */
  static start() {
    let pending = false;
    const later = (reset) => {
      if (pending) {
        return;
      }
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        FrameSnap.scan(reset);
      });
    };
    // A frame that changes size is snapped again on the next frame, not inside the observer.
    FrameSnap.observer = new ResizeObserver(() => later(false));
    new MutationObserver(() => later(false)).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", () => later(true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => later(true));
    }
    FrameSnap.scan(true);
  }
}

/**
 * Words painted on the planks, in the guild's small hand (the plate hand, drawn in
 * design/quest-board/p2a2/tools/art_p2a2.py), as on the member pages (PlankLetters in their
 * page.js): "Guild Street", "Settle", "Settle again", "Send" and the other oak planks. Each keeps its text, so screen readers, search and copying read the words; the
 * lettering is a picture of them, one art pixel to one canvas pixel, scaled like every other
 * picture. A word with a letter the hand does not have keeps its plain text.
 */
export class PlankLetters {
  /**
   * The plate hand: each letter's width in art pixels, then its rows from the top as bit
   * masks (bit 0 is the left column) in hex. Capitals 7 rows, x-height rows 2 to 6,
   * descenders to row 8.
   */
  static HAND = {"A":"4:6,9,9,f,9,9,9","B":"4:7,9,9,7,9,9,7","C":"4:e,1,1,1,1,1,e","D":"4:7,9,9,9,9,9,7","E":"4:f,1,1,7,1,1,f","F":"4:f,1,1,7,1,1,1","G":"4:6,9,1,d,9,9,e","H":"4:9,9,9,f,9,9,9","I":"3:7,2,2,2,2,2,7","J":"4:c,8,8,8,8,9,6","K":"4:9,9,5,3,5,9,9","L":"4:1,1,1,1,1,1,f","M":"5:11,1b,15,11,11,11,11","N":"4:9,b,b,d,d,9,9","O":"4:6,9,9,9,9,9,6","P":"4:7,9,9,7,1,1,1","Q":"4:6,9,9,9,9,5,a","R":"4:7,9,9,7,5,9,9","S":"4:e,1,1,6,8,8,7","T":"5:1f,4,4,4,4,4,4","U":"4:9,9,9,9,9,9,6","V":"5:11,11,11,a,a,a,4","W":"5:11,11,11,11,15,1b,11","X":"4:9,9,6,6,6,9,9","Y":"5:11,11,a,4,4,4,4","Z":"4:f,8,4,2,1,1,f","a":"4:,,6,8,e,9,e","b":"4:1,1,7,9,9,9,7","c":"4:,,e,1,1,1,e","d":"4:8,8,e,9,9,9,e","e":"4:,,6,9,f,1,e","f":"4:c,2,f,2,2,2,2","g":"4:,,e,9,9,9,e,8,7","h":"4:1,1,7,9,9,9,9","i":"1:1,,1,1,1,1,1","j":"3:4,,4,4,4,4,4,4,3","k":"4:1,1,9,5,3,5,9","l":"2:1,1,1,1,1,1,2","m":"5:,,b,15,15,15,15","n":"4:,,7,9,9,9,9","o":"4:,,6,9,9,9,6","p":"4:,,7,9,9,9,7,1,1","q":"4:,,e,9,9,9,e,8,8","r":"4:,,d,3,1,1,1","s":"4:,,e,1,6,8,7","t":"3:,2,7,2,2,2,4","u":"4:,,9,9,9,9,e","v":"5:,,11,11,a,a,4","w":"5:,,11,11,15,15,a","x":"4:,,9,9,6,9,9","y":"4:,,9,9,9,9,e,8,7","z":"4:,,f,4,2,1,f","0":"4:6,9,d,b,9,9,6","1":"3:2,3,2,2,2,2,7","2":"4:6,9,8,4,2,1,f","3":"4:7,8,8,6,8,8,7","4":"4:4,6,5,5,f,4,4","5":"4:f,1,7,8,8,9,6","6":"4:6,1,1,7,9,9,6","7":"4:f,8,4,4,2,2,2","8":"4:6,9,9,6,9,9,6","9":"4:6,9,9,e,8,8,6",".":"1:,,,,,,1",",":"2:,,,,,,2,1",":":"1:,,1,,,,1","-":"3:,,,,7","/":"4:8,8,4,2,2,1,1","[":"2:3,1,1,1,1,1,3","]":"2:3,2,2,2,2,2,3","'":"1:1,1","?":"4:6,9,8,4,2,,2","%":"4:9,9,4,2,1,9,9","&":"4:2,5,5,2,d,5,a"};

  /**
   * What gets lettered, and how: [selector, ink, undercoat, class]. Painted words are cream
   * with a dark undercoat one pixel down and to the right, as on Tally House's own sign.
   */
  static TARGETS = [
    [".street-link", "#f7ecd0", "#3a2023", "is-lettered"],
    [".plank:not(.plank-red), .page form button:not(.secondary), .tool button:not(.secondary)", "#f7ecd0", "#3a2023", "is-lettered"],
    ["#agent-app #ns-send", "#f7ecd0", "#3a2023", "is-lettered"],
  ];

  /**
   * Lay out a line of text in the hand.
   *
   * :param text: The words.
   * :return: {width, height, on}: the size in art pixels and the inked pixels as [x, y]
   *   pairs, or null when a letter is missing.
   */
  static rowsFor(text) {
    const on = [];
    let x = 0;
    let height = 7;
    for (const letter of text) {
      if (letter === " ") {
        x += 3;
        continue;
      }
      const glyph = PlankLetters.HAND[letter];
      if (glyph === undefined) {
        return null;
      }
      const [width, masks] = glyph.split(":");
      masks.split(",").forEach((mask, y) => {
        const bits = mask === "" ? 0 : parseInt(mask, 16);
        for (let column = 0; column < Number(width); column += 1) {
          if (bits & (1 << column)) {
            on.push([x + column, y]);
            height = Math.max(height, y + 1);
          }
        }
      });
      x += Number(width) + 1;
    }
    return on.length ? { width: Math.max(1, x - 1), height: height, on: on } : null;
  }

  /**
   * Paint the lettering with its undercoat one pixel down and to the right.
   *
   * :param doc: The page's document.
   * :param rows: From rowsFor().
   * :param ink: The letters' colour.
   * :param under: The undercoat's colour.
   * :return: The picture, as a data URL.
   */
  static paint(doc, rows, ink, under) {
    const canvas = doc.createElement("canvas");
    canvas.width = rows.width + 1;
    canvas.height = rows.height + 1;
    const context = canvas.getContext("2d");
    const inked = new Set(rows.on.map(([x, y]) => `${x},${y}`));
    context.fillStyle = under;
    for (const [x, y] of rows.on) {
      if (!inked.has(`${x + 1},${y + 1}`)) {
        context.fillRect(x + 1, y + 1, 1, 1);
      }
    }
    context.fillStyle = ink;
    for (const [x, y] of rows.on) {
      context.fillRect(x, y, 1, 1);
    }
    return canvas.toDataURL("image/png");
  }

  /**
   * Letter one element, or give it back its plain text when its words cannot be lettered.
   *
   * :param element: The plank or plate.
   * :param spec: Its entry from TARGETS.
   */
  static letter(element, spec) {
    const [, ink, under, name] = spec;
    const text = element.textContent.trim();
    if (element.dataset.lettered === text) {
      return;
    }
    element.dataset.lettered = text;
    const rows = text && !element.hidden ? PlankLetters.rowsFor(text) : null;
    if (rows === null) {
      element.classList.remove(name);
      return;
    }
    element.style.setProperty("--letters", `url("${PlankLetters.paint(element.ownerDocument, rows, ink, under)}")`);
    element.style.setProperty("--lw", String(rows.width + 1));
    element.style.setProperty("--lh-art", String(rows.height + 1));
    element.classList.add(name);
  }

  /**
   * Letter everything on the page that should be, now and whenever its words change (the
   * runtime's Send reads "Update" while a turn runs).
   *
   * :param doc: The page's document.
   */
  static start(doc) {
    const scan = () => {
      for (const spec of PlankLetters.TARGETS) {
        for (const element of doc.querySelectorAll(spec[0])) {
          PlankLetters.letter(element, spec);
        }
      }
    };
    let pending = false;
    new MutationObserver(() => {
      if (pending) {
        return;
      }
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        scan();
      });
    }).observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
    scan();
  }
}

if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  PixelScale.start();
  document.querySelectorAll(".street-link").forEach(PixelScale.streetLink);
  PlankLetters.start(document);
  FrameSnap.start();
  FirstScreen.start();   // last: it measures the table once FrameSnap has sized what is on it
}
