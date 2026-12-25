// Copied from members/template/page.js by tools/gen-member.mjs. Edit the template, not this copy.
// The member page's own script. It fills in what depends on today's date or on where the
// page is served, and runs the manual quote form: a kind of work, a size with the member's
// own hours for it, hours that replace them, an optional deadline and an optional date to
// start no earlier than. The form calls the
// same function as the agent's quote_work action (member-rules.js), so both give the same
// answer.
// The page works without the assistant: everything else on it is plain HTML.
//
// The other pieces only change how the page looks (PixelScale, HouseFront, PlankLetters,
// AskField and FrameSnap, at the end): the size of one art pixel, the name and the site's
// address lettered on the house's sign in the guild's pixel hands, whatever address the page
// is served from, with the way back to Guild Street, the plank words in the guild's small
// hand, the ledger field's name, and the frames kept on the art pixel grid. Without scripts
// the page keeps its plain text.
import { MEMBER } from "./member-data.js";
import { MemberRules } from "./member-rules.js";

/**
 * The page object: one per page, made when the page loads.
 */
export class MemberPage {
  /**
   * The page object for this page, or null under Node before a document exists.
   */
  static page = null;

  /**
   * The size the quote form starts on.
   */
  static DEFAULT_SIZE = "standard";

  /**
   * Keep references to the page's elements.
   *
   * :param doc: The page's document.
   */
  constructor(doc) {
    this.doc = doc;
    this.form = doc.getElementById("quote-form");
    this.packageField = doc.getElementById("quote-package");
    this.sizeField = doc.getElementById("quote-size");
    this.hoursField = doc.getElementById("quote-hours");
    this.deadlineField = doc.getElementById("quote-deadline");
    this.notBeforeField = doc.getElementById("quote-notbefore");
    this.result = doc.getElementById("quote-result");
  }

  /**
   * Fill in the date-dependent text and the addresses, and connect the quote form.
   */
  start() {
    this.showAddress();
    this.showStart();
    // The earliest deadline the rules accept: a date that is still today somewhere, so a
    // visitor behind this member's time zone can pick their own today.
    this.deadlineField.min = MemberRules.earliestToday();
    // What the visitor chose before this code had loaded stays chosen.
    if (!MemberRules.findPackage(MEMBER, this.packageField.value)) {
      this.packageField.value = MEMBER.packages[0].id;
    }
    this.showSizes();
    this.form.addEventListener("submit", this.onSubmit.bind(this));
    this.packageField.addEventListener("change", this.showSizes.bind(this));
    for (const field of this.fields()) {
      field.addEventListener("input", MemberPage.clearMessage.bind(null, field));
    }
    this.actOnHeld();
  }

  /**
   * "Get a quote" pressed before this code had loaded (early-press.js): answer it now, once. The
   * page takes its final sizes in the same moment and grows above the form, so once it has, the
   * answer is brought back to where the visitor is looking, if it left the window.
   */
  actOnHeld() {
    const held = this.form.dataset.held;
    delete this.form.dataset.early;
    delete this.form.dataset.held;
    if (held) {
      this.onSubmit({preventDefault: () => {}});
      requestAnimationFrame(() => requestAnimationFrame(() => this.result.scrollIntoView({block: "nearest"})));
    }
  }

  /**
   * List the quote form's fields.
   *
   * :return: The kind, size, hours, deadline and not-before fields.
   */
  fields() {
    return [this.packageField, this.sizeField, this.hoursField, this.deadlineField, this.notBeforeField];
  }

  /**
   * Offer each size with the member's own hours for the chosen kind of work, keeping the
   * size the visitor chose.
   */
  showSizes() {
    const item = MemberRules.findPackage(MEMBER, this.packageField.value) || MEMBER.packages[0];
    const kept = MemberRules.SIZES.includes(this.sizeField.value) ? this.sizeField.value : MemberPage.DEFAULT_SIZE;
    const options = [];
    for (const size of MemberRules.SIZES) {
      options.push(new Option(MemberRules.sizeOptionText(item, size), size));
    }
    this.sizeField.replaceChildren(...options);
    this.sizeField.value = kept;
  }

  /**
   * The site's address as its sign gives it: the host and, for a site in a folder, the folder.
   * The host alone would be another site's (name.github.io, not name.github.io/shop).
   *
   * :param page: The page's address.
   * :return: Such as "mina.guildstreet.site" or "name.github.io/shop".
   */
  static siteAddress(page) {
    const url = new URL("./", page);
    return `${url.host}${url.pathname.replace(/\/$/, "")}`;
  }

  /**
   * Show the address the page is served from, and this agent's network address.
   * Under Node there is no location, so both keep the page's own text.
   */
  showAddress() {
    if (typeof location === "undefined") {
      return;
    }
    const address = this.doc.getElementById("site-address");
    address.textContent = MemberPage.siteAddress(location.href);
    address.hidden = false;
    const network = new URL(`./${MEMBER.handle}_agent`, import.meta.url).href;
    this.doc.getElementById("network-url").textContent = network;
  }

  /**
   * Show the first day the member can start, worked out from today.
   */
  showStart() {
    const availability = MemberRules.availability(MEMBER, {});
    const start = availability.start;
    const text = start.date === availability.today.date
      ? `Can start today, ${start.display}`
      : `Can start ${start.display}`;
    this.doc.getElementById("availability-start").textContent = text;
  }

  /**
   * Read the form's fields as the quote's arguments, as the agent would send them.
   *
   * :return: {packageId}, then {size} when the hours field is empty or {hours} as a number
   *   when it is not, and {deadline} and {notBefore} when they are given.
   */
  readForm() {
    const args = {
      packageId: this.packageField.value,
    };
    const hours = String(this.hoursField.value).trim();
    if (hours === "") {
      args.size = this.sizeField.value;
    } else {
      args.hours = Number(hours);
    }
    const deadline = String(this.deadlineField.value).trim();
    if (deadline !== "") {
      args.deadline = deadline;
    }
    const notBefore = String(this.notBeforeField.value).trim();
    if (notBefore !== "") {
      args.notBefore = notBefore;
    }
    return args;
  }

  /**
   * Price a piece of work with the same function the agent's quote_work action calls.
   *
   * :param args: {packageId, size or hours, deadline (optional), notBefore (optional)}.
   * :return: The quote, or {ok: false, reason, field}.
   */
  quote(args) {
    return MemberRules.quote(MEMBER, args);
  }

  /**
   * Answer the quote form: show the quote, or the reason on the field it is about.
   *
   * :param event: The submit event.
   */
  onSubmit(event) {
    event.preventDefault();
    for (const field of this.fields()) {
      field.setCustomValidity("");
    }
    const result = this.quote(this.readForm());
    this.showQuote(result);
    if (!result.ok) {
      this.fieldFor(result.field).setCustomValidity(result.reason);
      this.form.reportValidity();
    }
  }

  /**
   * Find the form field a refusal is about.
   *
   * :param name: The argument name, such as "hours".
   * :return: The field.
   */
  fieldFor(name) {
    if (name === "packageId") {
      return this.packageField;
    }
    if (name === "size") {
      return this.sizeField;
    }
    if (name === "deadline") {
      return this.deadlineField;
    }
    if (name === "notBefore") {
      return this.notBeforeField;
    }
    return this.hoursField;
  }

  /**
   * Show a quote, or a refusal, under the form.
   *
   * :param result: The quote from quote().
   */
  showQuote(result) {
    if (!result.ok) {
      const refused = this.doc.createElement("p");
      refused.className = "quote-refused";
      refused.textContent = result.reason;
      this.result.replaceChildren(refused);
      return;
    }
    const answer = this.doc.createElement("p");
    answer.className = result.feasible ? "quote-feasible" : "quote-not-feasible";
    if (result.deadline === null) {
      answer.textContent = `With no deadline, the earliest finish is ${result.earliestFinish.display}.`;
    } else {
      answer.textContent = result.feasible
        ? `This can be done by ${result.deadline.display}.`
        : `This cannot be done by the deadline. ${result.whyNot}`;
    }
    const list = this.doc.createElement("dl");
    const rows = [
      ["Price", `${result.priceDisplay} (${result.priceBasis})`],
      ["Hours", `${result.hours}, ${result.hoursFrom}`],
      ["Starts", result.start.display],
      ["Working days", String(result.daysNeeded)],
      ["Earliest finish", result.earliestFinish.display],
      ["Rush surcharge", result.rush ? `Yes, ${result.rushSurchargePct}%` : "No"],
    ];
    for (const [label, value] of rows) {
      const term = this.doc.createElement("dt");
      term.textContent = label;
      const detail = this.doc.createElement("dd");
      detail.textContent = value;
      list.append(term, detail);
    }
    const note = this.doc.createElement("p");
    note.className = "quote-note";
    note.textContent = result.feasible
      ? "A quote from the public rate, not a booking."
      : "The price is for finishing on the earliest finish date. A quote from the public rate, not a booking.";
    this.result.replaceChildren(answer, list, note);
  }

  /**
   * Clear a field's message once the visitor changes it.
   *
   * :param field: The field.
   */
  static clearMessage(field) {
    field.setCustomValidity("");
  }
}

/**
 * One art pixel, the same size everywhere on the page and the same size as on Guild Street's
 * street in the same window: every pixel picture and pixel frame is drawn at a whole number of
 * device pixels per art pixel, so no pixel is wider than its neighbour and nothing is smoothed,
 * and walking from the street to a house does not change the size of its pixels (but on a
 * screen with a whole device pixel ratio where the street's art pixel is a fraction of a CSS
 * pixel, such as a phone at 3x, where the page takes the next whole CSS pixel: devicePixels()).
 *
 * The rule is the street's (sites/desk/street/scale.js chooseScale()): n device pixels per art
 * pixel, the largest whole n at which the whole street fits the window, at least 1.5 CSS pixels
 * on a wide window (1 on a phone). A page cannot import from the street's site, so the rule is
 * written out here with the street's own numbers: its frame (the layout's core) and the box of
 * everything on it that must be seen (keepBox()), for a wide window and for a phone's (under 900
 * CSS pixels wide). design/quest-board/p2same/scale-sync.mjs runs both rules over hundreds of
 * windows and reports any window where they differ. --px is n / ratio CSS pixels. styles.css
 * draws every picture, frame and edge in whole multiples of var(--px), with image-rendering:
 * pixelated, and has a fallback for pages without scripts. Tally House runs the same code (its
 * js/pixel-scale.js).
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
   * Below this many CSS pixels an art pixel is a phone's: the main button takes the headings'
   * taller lettering there (styles.css), as on the board (sites/desk/js/board-grid.js).
   */
  static FINE = 1.8;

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
   * The page's frame: at most 384 art pixels wide on a phone's window, with 6 art pixels of wall
   * on each side; on a wide window styles.css sizes its columns for their words.
   */
  static FRAME = 384;
  static GUTTER = 6;

  /**
   * The street picture's sign mount, in art pixels: the same point in every member's street.png.
   */
  static MOUNT_X = 480;

  /**
   * Set --px and --px-n on the root element, with --dp (one device pixel), --frame-x (the
   * centred frame's left edge, on a whole device pixel), and --mount-at and --street-x (the
   * street picture's sign mount at the frame's middle, and the picture's left edge), and send
   * "pixelscale" on window when the art pixel changes.
   */
  static apply() {
    const ratio = window.devicePixelRatio || 1;
    const root = document.documentElement;
    const width = root.clientWidth;
    const n = PixelScale.devicePixels(width, window.innerHeight, ratio);
    const unit = n / ratio;
    const px = `${Math.ceil(unit * 1e6) / 1e6}px`;
    const changed = root.style.getPropertyValue("--px") !== px;
    root.style.setProperty("--dp", `${1 / ratio}px`);
    if (changed) {
      root.style.setProperty("--px", px);
      root.style.setProperty("--px-n", String(n));
      root.toggleAttribute("data-fine", unit < PixelScale.FINE);
    }
    // a place on a whole device pixel that the browser can also hold exactly (its layout counts in
    // sixty-fourths of a CSS pixel: at a ratio of 3 a whole CSS pixel, at 1.25 four), and on the
    // art pixel grid from the page's left edge, so the street, the frame and everything on the
    // wall share one grid
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const device = Math.round(PixelScale.layoutStep(ratio) * ratio);
    const step = ((n * device) / gcd(n, device)) / ratio;
    const snap = (value) => Math.round(value / step) * step;
    const house = document.querySelector(".house");
    const frame = house ? house.getBoundingClientRect().width : Math.min(width - 2 * PixelScale.GUTTER * unit, PixelScale.FRAME * unit);
    const frameX = snap((width - frame) / 2);
    const mountAt = snap(frameX + frame / 2);
    root.style.setProperty("--frame-x", `${frameX}px`);
    root.style.setProperty("--mount-at", `${mountAt}px`);
    root.style.setProperty("--street-x", `${snap(mountAt - PixelScale.MOUNT_X * unit)}px`);
    if (changed) {
      window.dispatchEvent(new CustomEvent("pixelscale", { detail: { n: n, ratio: ratio } }));
    }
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
}

/**
 * The house front: the member's name lettered on the sign in the guild's own pixel hand (the
 * Hall hand, drawn for Guild Street) over the brass plate with the site's address, and the way
 * back to Guild Street. The heading and the plate keep their words as text for screen readers
 * and search; the lettering is a picture of them.
 *
 * The board hangs from the house's corner post and has the street's width on that side. It is
 * laid out by its art pixels (lay()), never by the plain text under the lettering: where a phone
 * has no room for it on one line, the address goes on as many as it needs ("tomas." over
 * "guildstreet.site"), always whole and at the same pixel size, and a long name is shortened as
 * the street's boards do. A name with a letter the hands do not have keeps the plain heading.
 */
export class HouseFront {
  /**
   * The Hall hand: each letter's width in art pixels, then its rows from the top as bit masks
   * (bit 0 is the left column) in hex. Thirteen rows: capitals from row 0, x-height from row
   * 3, descenders to row 12. Drawn in design/quest-board/p2a/tools/art_p2a.py.
   */
  static GLYPHS = {"%":"7:63,33,18,c,6,33,31","&":"6:e,1b,1b,e,6,2f,3b,33,3b,2e","'":"2:3,3,2",",":"2:,,,,,,,,3,3,2","-":"4:,,,,,,f",".":"2:,,,,,,,,3,3",":":"2:,,,3,3,,,,3,3","?":"6:1e,33,30,18,c,c,,,c,c","A":"7:1c,36,63,63,63,7f,63,63,63,63","B":"7:3f,63,63,63,3f,63,63,63,63,3f","C":"6:3c,6,3,3,3,3,3,3,6,3c","D":"7:1f,33,63,63,63,63,63,63,33,1f","E":"6:3f,3,3,3,1f,3,3,3,3,3f","F":"6:3f,3,3,3,1f,3,3,3,3,3","G":"7:3c,66,3,3,3,73,63,63,66,7c","H":"7:42,63,63,63,7f,63,63,63,63,63","I":"4:f,6,6,6,6,6,6,6,6,f","J":"6:20,30,30,30,30,30,30,32,33,1e","K":"7:42,33,1b,f,7,f,1b,33,63,63","L":"6:2,3,3,3,3,3,3,3,3,3f","M":"9:102,1c7,1ef,1bb,193,183,183,183,183,183","N":"8:82,c7,cf,db,f3,e3,c3,c3,c3,c3","O":"7:1c,36,63,63,63,63,63,63,36,1c","P":"7:3f,63,63,63,3f,3,3,3,3,3","Q":"7:1c,36,63,63,63,63,6b,33,36,6c","R":"7:3f,63,63,63,3f,1b,33,63,63,63","S":"6:1e,33,3,3,1e,30,30,30,32,1e","T":"8:ff,18,18,18,18,18,18,18,18,18","U":"7:42,63,63,63,63,63,63,63,36,1c","V":"7:42,63,63,63,63,63,36,36,1c,8","W":"10:222,333,333,333,333,333,333,333,1b6,cc","X":"7:42,63,36,1c,8,1c,36,63,63,63","Y":"8:82,c3,c3,66,3c,18,18,18,18,18","Z":"7:7f,60,30,18,c,6,3,3,3,7f","a":"6:,,,1e,30,3e,33,33,33,3e","b":"6:2,3,3,1f,33,33,33,33,33,1f","c":"5:,,,1e,3,3,3,3,3,1e","d":"6:20,30,30,3e,33,33,33,33,33,3e","e":"6:,,,1e,33,33,3f,3,3,1e","f":"5:1c,6,6,f,6,6,6,6,6,6","g":"6:,,,3e,33,33,33,33,33,3e,30,30,1f","h":"6:2,3,3,1f,33,33,33,33,33,33","i":"2:,2,,2,3,3,3,3,3,3","j":"4:,8,,8,c,c,c,c,c,c,c,c,7","k":"6:2,3,3,23,1b,f,f,1b,33,33","l":"3:2,3,3,3,3,3,3,3,3,6","m":"10:,,,1ff,333,333,333,333,333,333","n":"6:,,,1f,33,33,33,33,33,33","o":"6:,,,1e,33,33,33,33,33,1e","p":"6:,,,1f,33,33,33,33,33,1f,3,3,3","q":"6:,,,3e,33,33,33,33,33,3e,30,30,30","r":"5:,,,12,f,7,3,3,3,3","s":"5:,,,1e,3,3,e,18,18,f","t":"4:,2,3,f,3,3,3,3,3,e","u":"6:,,,22,33,33,33,33,33,3e","v":"6:,,,22,33,33,33,33,1e,c","w":"8:,,,92,db,db,db,db,db,7e","x":"6:,,,22,33,1e,c,1e,33,33","y":"6:,,,22,33,33,33,33,33,3e,30,30,1f","z":"6:,,,3f,30,18,c,6,3,3f","á":"6:,10,c,1e,30,3e,33,33,33,3e","ä":"6:,22,,1e,30,3e,33,33,33,3e","é":"6:,10,c,1e,33,33,3f,3,3,1e","í":"3:,4,3,6,6,6,6,6,6,6","ñ":"6:,14,d,1f,33,33,33,33,33,33","ó":"6:,10,c,1e,33,33,33,33,33,1e","ö":"6:,22,,1e,33,33,33,33,33,1e","ú":"6:,10,c,22,33,33,33,33,33,3e","ü":"6:,22,,22,33,33,33,33,33,3e"};

  /**
   * The paint: cream letters with a dark undercoat one pixel down and to the right, as a
   * sign writer paints on oak.
   */
  static PAINT = "#f7ecd0";
  static UNDERCOAT = "#3a2023";

  /**
   * Where Guild Street is: the local desk for a site served on this computer, otherwise the
   * public street.
   *
   * :param hostname: The page's host name.
   * :return: The address.
   */
  static streetAddress(hostname) {
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) ? "http://127.0.0.1:8080/" : "https://guildstreet.site/";
  }

  /**
   * The member who made Guild Street, and what his page says once about it, where a sample
   * member's page says it is a sample: the same fact as the foot of Guild Street's own page
   * ("The fourth shop, Eddy's, is mine: I made Guild Street, and my rate and rules are real.").
   * A member's public data file takes no field for it, so the page
   * knows the handle; it is shown only on a real member's page with that handle.
   */
  static MAKER = { handle: "jp", line: "This shop is mine: I made Guild Street, and my rate and rules are real." };

  /**
   * Show the way back to the street, say who the maker is on his own page, and letter the sign.
   *
   * :param doc: The page's document.
   */
  static start(doc) {
    const link = doc.getElementById("street-link");
    if (link) {
      link.href = HouseFront.streetAddress(location.hostname);
      link.hidden = false;
    }
    const notes = doc.querySelector(".front-notes");
    if (notes && MEMBER.handle === HouseFront.MAKER.handle && MEMBER.sample === false && !notes.querySelector(".maker-note")) {
      const line = doc.createElement("p");
      line.className = "maker-note";
      line.textContent = HouseFront.MAKER.line;
      notes.append(line);
    }
    const board = doc.querySelector(".sign-board");
    const title = doc.getElementById("member-name");
    if (!board || !title) {
      return;
    }
    // The lettering is painted once, one art pixel to one canvas pixel, and shown as the
    // background of a box measured in art pixels: the page scales it like every other picture.
    // It goes beside the trade's picture, where the street's boards have the name. Where the
    // whole name is too long for the board's room (a narrow phone), the board says the first
    // name, as the street's boards do ("Tomás"); the heading keeps the whole name.
    const letters = doc.createElement("div");
    letters.className = "sign-letters";
    letters.setAttribute("aria-hidden", "true");
    title.before(letters);
    const fit = () => HouseFront.fit(board);
    fit();
    window.addEventListener("pixelscale", fit);
    window.addEventListener("resize", fit);
    // the plate's words may change after the page starts
    const address = board.querySelector(".site-address");
    if (address) {
      new MutationObserver(fit).observe(address, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    }
  }

  /**
   * The names the board may say, from the whole name to the first name alone, each laid out in
   * the Hall hand. Empty when the hand lacks a letter of the whole name.
   *
   * :param name: The member's name.
   * :return: The layouts from rowsFor().
   */
  static namesFor(name) {
    const rows = HouseFront.rowsFor(name);
    const first = MemberRules.shortName({name: name});
    return rows === null ? [] : [rows, first !== name ? HouseFront.rowsFor(first) : null].filter(Boolean);
  }

  /**
   * Lay out a name in the hand.
   *
   * :param text: The name.
   * :return: {width, on}: the width in art pixels and the inked pixels as [x, y] pairs, or
   *   null when a letter is missing.
   */
  static rowsFor(text) {
    const on = [];
    let x = 0;
    for (const letter of text) {
      if (letter === " ") {
        x += 4;
        continue;
      }
      const glyph = HouseFront.GLYPHS[letter];
      if (glyph === undefined) {
        return null;
      }
      const [width, masks] = glyph.split(":");
      masks.split(",").forEach((mask, y) => {
        const bits = mask === "" ? 0 : parseInt(mask, 16);
        for (let column = 0; column < Number(width); column += 1) {
          if (bits & (1 << column)) {
            on.push([x + column, y]);
          }
        }
      });
      x += Number(width) + 1;
    }
    return on.length ? { width: Math.max(1, x - 1), on: on } : null;
  }

  /**
   * Paint the lettering, one art pixel to one canvas pixel: cream letters with the dark
   * undercoat one pixel down and to the right.
   *
   * :param doc: The page's document.
   * :param rows: From rowsFor().
   * :return: The picture, as a data URL.
   */
  static paint(doc, rows) {
    const canvas = doc.createElement("canvas");
    canvas.width = rows.width + 1;
    canvas.height = 14;
    const context = canvas.getContext("2d");
    const inked = new Set(rows.on.map(([x, y]) => `${x},${y}`));
    context.fillStyle = HouseFront.UNDERCOAT;
    for (const [x, y] of rows.on) {
      if (!inked.has(`${x + 1},${y + 1}`)) {
        context.fillRect(x + 1, y + 1, 1, 1);
      }
    }
    context.fillStyle = HouseFront.PAINT;
    for (const [x, y] of rows.on) {
      context.fillRect(x, y, 1, 1);
    }
    return canvas.toDataURL("image/png");
  }

  /**
   * The board's parts across, in art pixels (styles.css .sign-board and .site-address): what the
   * board adds around its words (its frame, 2 before them and 3 after), the brass plate's frame,
   * the plate's space before and after the address (on a phone, and on a wider window), the
   * trade's picture with its gap, and the most lines a name in the small hand may take.
   */
  static BOARD = 7;
  static RIM = 2;
  static PAD = { phone: 3, wide: 4 };
  static TRADE = 14;
  static NAME_LINES = 3;

  /**
   * A window narrower than this, in CSS pixels, is a phone's.
   */
  static PHONE = 600;

  /**
   * Lay the sign out by its art pixels, in the room it has, so the board, the plate and their
   * letters are whole numbers of them in every window. The address is always whole: on one line
   * if it fits, or on as many as it needs, in the small hand at the page's one pixel size.
   * The name is the first of these that fits: the whole name in the Hall hand, the first name in
   * the Hall hand, then the whole name and the first name in the small hand on up to three
   * lines, without a cut inside a word if either can. A name the hands cannot write is null, and
   * stays a plain heading.
   *
   * :param name: The member's name.
   * :param address: The site's address as the plate says it, or "" for a board without a plate.
   * :param room: The most the board may take across, in whole art pixels.
   * :param trade: True when the board has the trade's picture before the name.
   * :param pad: The plate's space before and after the address, from PAD.
   * :return: {width, name, address}: the board's width in art pixels, and each part's layout:
   *   {width, height, on} and, in the small hand, {lines, broken, small}, or null for a part
   *   that keeps its plain text.
   */
  static lay(name, address, room, trade, pad = HouseFront.PAD.phone) {
    const inner = room - HouseFront.BOARD;
    const forName = inner - (trade ? HouseFront.TRADE : 0);
    const plateAdds = HouseFront.RIM + 2 * pad;
    // the undercoat takes one art pixel after the last letter
    let rows = HouseFront.namesFor(name).find((r) => r.width + 1 <= forName) || null;
    if (rows === null) {
      const small = [name, MemberRules.shortName({name: name})].map((words) => PlankLetters.layout(words, forName - 1))
        .filter((r) => r && r.lines.length <= HouseFront.NAME_LINES);
      const chosen = small.find((r) => !r.broken) || small[0];
      rows = chosen ? { ...chosen, small: true } : null;
    }
    const plate = address ? PlankLetters.layout(address, inner - plateAdds - 1) : null;
    const across = Math.max(rows ? rows.width + 1 + (trade ? HouseFront.TRADE : 0) : 0, plate ? plate.width + 1 + plateAdds : 0);
    return { width: across + HouseFront.BOARD, name: rows, address: plate };
  }

  /**
   * Fit the sign to the room it has (lay()), in every window.
   *
   * :param board: The sign board.
   */
  static fit(board) {
    // The board hangs from the house's corner post and reaches away from the house: it may
    // take the street's width on that side, less 6 art pixels.
    const sign = board.closest(".sign");
    const street = board.closest(".street-front");
    const root = document.documentElement;
    const unit = parseFloat(getComputedStyle(root).getPropertyValue("--px")) || 2;
    const mount = parseFloat(getComputedStyle(root).getPropertyValue("--mount-at"));
    let room = Infinity;
    if (sign && street && Number.isFinite(mount)) {
      const left = getComputedStyle(sign).left === "auto";
      room = Math.floor(((left ? mount : street.clientWidth - mount) - 9 * unit) / unit + 1e-3);
      board.style.maxWidth = `${room * unit}px`;
    }
    const letters = board.querySelector(".sign-letters");
    const plate = board.querySelector(".site-address");
    const name = board.querySelector("#member-name").textContent.trim();
    const address = plate && !plate.hidden ? plate.textContent.trim() : "";
    const trade = board.querySelector(".sign-trade");
    const pad = root.clientWidth < HouseFront.PHONE ? HouseFront.PAD.phone : HouseFront.PAD.wide;
    const laid = HouseFront.lay(name, address, room, Boolean(trade && trade.getClientRects().length), pad);
    board.style.minWidth = "";
    board.style.setProperty("--pad", String(pad));
    board.classList.add("is-laid");
    PlankLetters.engrave(plate, laid.address);
    board.classList.toggle("is-lettered", laid.name !== null);
    if (laid.name !== null) {
      const small = laid.name.small === true;
      const picture = small
        ? PlankLetters.paint(board.ownerDocument, laid.name, HouseFront.PAINT, HouseFront.UNDERCOAT)
        : HouseFront.paint(board.ownerDocument, laid.name);
      letters.classList.toggle("is-small", small);
      letters.style.setProperty("--w", String(laid.name.width + 1));
      letters.style.setProperty("--h", String(small ? laid.name.height + 1 : 14));
      letters.style.backgroundImage = `url("${picture}")`;
    }
    if (laid.name === null || (address && laid.address === null)) {
      // plain words are not a whole number of art pixels wide: the board around them still is
      const across = Math.ceil(parseFloat(getComputedStyle(board).width) / unit - 1e-2);
      board.style.minWidth = `${Math.min(room, across) * unit}px`;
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
    ['[data-room="studio"] .canvas', "fill", 8, 10, 8, 10, 48, 48, true],
    ['[data-room="studio"] .ledge', "fill", 10, 12, 0, 0, 62, 14, true],
    ['[data-room="studio"] .portfolio li', "fit", 3, 5, 3, 5, 22, 22, true],
    ['[data-room="studio"] :is(.card-rules, .card-about, .card-work)', "fill", 3, 5, 3, 5, 22, 22, true],
    ['[data-room="studio"] .term-when', "fill", 3, 5, 12, 7, 32, 21, true],
    ['[data-room="studio"] .drawers', "fill", 44, 46, 6, 14, 46, 46, true],
    ['[data-room="build"] :is(.painted, .portfolio li)', "fill", 8, 10, 9, 11, 24, 24, true],
    ['[data-room="build"] .term-when', "fill", 6, 8, 6, 9, 18, 18, true],
    ['[data-room="build"] .bench .card', "fill", 8, 10, 16, 10, 48, 32, true],
    ['[data-room="build"] .card-about', "fill", 4, 6, 4, 6, 28, 28, true],
    ['[data-room="words"] .book', "fill", 14, 16, 10, 18, 24, 24, true],
    ['[data-room="words"] .term-when', "fill", 6, 8, 16, 10, 22, 16, true],
    ['[data-room="words"] .card-work', "fill", 18, 12, 9, 13, 45, 54, true],
    ['[data-room="words"] .portfolio li', "fill", 14, 16, 34, 20, 24, 24, true],
    ['[data-room="words"] .card-rules', "fill", 6, 8, 9, 12, 24, 22, true],
    ['[data-room="words"] .card-about', "fill", 20, 8, 12, 8, 8, 24, true],
    ['[data-room="workshop"] .tablet', "fill", 10, 12, 10, 12, 32, 32, true],
    ['[data-room="workshop"] .mantel', "fill", 14, 16, 0, 0, 64, 22, true],
    ['[data-room="workshop"] :is(.term-when, .card-work, .card-rules)', "fill", 11, 13, 11, 13, 28, 28, true],
    ['[data-room="workshop"] .hearth', "fill", 24, 24, 28, 4, 12, 16, true],
    ['[data-room="workshop"] .portfolio li', "fill", 22, 16, 5, 8, 24, 14, true],
    ['[data-room="workshop"] .card-about', "fill", 9, 11, 9, 11, 24, 24, true],
    [".card-quote", "fill", 7, 9, 11, 10, 26, 22, true],
    [".term-rate", "fit", 12, 4, 9, 8, 16, 5, true],
    [".assistant", "fill", 18, 12, 9, 13, 45, 54, true],
    [".street-link, .quote-form button, #agent-app #ns-send", "fit", 5, 7, 5, 7, 8, 8],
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
    part(left, top, sw, sh, left, top, dw, dh);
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
      for (const side of ["t", "r", "b", "l"]) {
        // what hangs on the frame is placed from its border's edge (styles.css, --edge-t)
        element.style.setProperty(`--edge-${side}`, "0");
      }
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
    // every nudge comes off before anything is measured: frames share the grid's rows, and one
    // still held at an old height would pass it on to its neighbours
    for (const spec of FrameSnap.FRAMES) {
      for (const element of document.querySelectorAll(spec[0])) {
        element.style.minHeight = "";
        element.style.minWidth = "";
        element.style.maxWidth = "";
      }
    }
    for (const spec of FrameSnap.FRAMES) {
      for (const element of document.querySelectorAll(spec[0])) {
        if (reset) {
          for (const property of ["minHeight", "minWidth", "maxWidth", "padding", "borderWidth", "background", "borderImage"]) {
            element.style[property] = "";
          }
          delete element.dataset.frameSource;   // a wider window may give it another frame, or none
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
   * The changes that can make a frame smaller again. A frame held at its min-height does not
   * change size when what is in it shrinks, so its size observer never hears of it: closing the
   * AI model settings is one of these.
   */
  static CHANGES = { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden"] };

  /**
   * Snap the frames now and whenever the page changes: new frames, new text in a frame, a
   * fold opened or closed, a resize or a new pixel size.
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
    new MutationObserver(() => later(false)).observe(document.body, FrameSnap.CHANGES);
    window.addEventListener("resize", () => later(true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => later(true));
    }
    FrameSnap.scan(true);
  }
}

/**
 * Words painted on wood and engraved in brass, in the guild's small hand (the plate hand,
 * drawn in design/quest-board/p2a2/tools/art_p2a2.py): the plank buttons ("Guild Street",
 * "Get a quote", "Send") and the brass plate with the site's address, on more than one line
 * where the sign's board is narrow (layout()). Each keeps its text,
 * so screen readers, search and copying read the words; the lettering is a picture of them,
 * one art pixel to one canvas pixel, scaled like every other picture. A word with a letter
 * the hand does not have keeps its plain text.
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
   * with a dark undercoat one pixel down and to the right, as on the name board.
   */
  static TARGETS = [
    [".street-link", "#f7ecd0", "#3a2023", "is-lettered"],
    ["#agent-app #ns-send", "#f7ecd0", "#3a2023", "is-lettered"],
  ];

  /**
   * The address plate's cut: dark, with the brass catching the light below it. The sign fits
   * the plate to its board (HouseFront.fit()), so it is not one of TARGETS.
   */
  static BRASS = ["#3b2508", "#f2d98c"];

  /**
   * From one line's top to the next, in art pixels: ascenders, descenders and their undercoat.
   */
  static LINE = 10;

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
   * What it costs to end a line between two characters of an address or a name: nothing after
   * a dot or a space, a little after a hyphen or a slash or before a port's colon, a lot inside
   * a word.
   *
   * :param before: The line's last character.
   * :param after: The next line's first character.
   * :return: The cost; one more line costs 4.
   */
  static cutCost(before, after) {
    if (before === "." || before === " ") {
      return 0;
    }
    return before === "-" || before === "/" || after === ":" ? 1 : 20;
  }

  /**
   * Lay out words in the hand on as few lines as fit a width, cut where an address or a name
   * reads best (cutCost()). Of two cuts that cost the same, the earlier: a member's own part of
   * the address on the first line, the rest under it ("tomas." over "guildstreet.site"); inside
   * a word, the later, which fills the line. No character is ever left out.
   *
   * :param text: The words.
   * :param limit: The most a line may take, in art pixels, without the undercoat.
   * :return: {width, height, on, lines, broken}: rowsFor()'s layout of all the lines, the
   *   lines' text, and true when a line ends inside a word; or null when a letter is missing or
   *   one letter is wider than the limit.
   */
  static layout(text, limit = Infinity) {
    const whole = PlankLetters.rowsFor(text);
    if (whole === null || whole.width <= limit) {
      return whole && { ...whole, lines: [text], broken: false };
    }
    // best[i]: the cheapest way to set the characters from i on
    const best = [];
    best[text.length] = { cost: 0, end: null, broken: false };
    for (let from = text.length - 1; from >= 0; from -= 1) {
      best[from] = null;
      for (let end = from + 1; end <= text.length; end += 1) {
        const rows = PlankLetters.rowsFor(text.slice(from, end).trimEnd());
        if (rows && rows.width > limit) {
          break;
        }
        const cut = end === text.length ? 0 : PlankLetters.cutCost(text[end - 1], text[end]);
        const cost = best[end] ? best[end].cost + cut + 4 : Infinity;
        const least = best[from] ? best[from].cost : Infinity;
        if (rows && (cost < least || (cost === least && cost < Infinity && cut >= 20))) {
          best[from] = { cost: cost, end: end, broken: best[end].broken || cut >= 20 };
        }
      }
    }
    if (!best[0]) {
      return null;
    }
    const lines = [];
    for (let from = 0; from < text.length; from = best[from].end) {
      lines.push(text.slice(from, best[from].end));
    }
    const laid = { width: 0, height: 0, on: [], lines: lines, broken: best[0].broken };
    lines.forEach((line, index) => {
      const rows = PlankLetters.rowsFor(line.trimEnd());
      const top = index * PlankLetters.LINE;
      laid.width = Math.max(laid.width, rows.width);
      laid.height = Math.max(laid.height, top + rows.height);
      for (const [x, y] of rows.on) {
        laid.on.push([x, y + top]);
      }
    });
    return laid;
  }

  /**
   * Engrave the brass plate, or give it back its plain text.
   *
   * :param plate: The plate, or null for a board without one.
   * :param rows: The address from layout(), or null.
   */
  static engrave(plate, rows) {
    if (!plate) {
      return;
    }
    plate.classList.toggle("plate-lettered", rows !== null);
    if (rows !== null) {
      plate.style.setProperty("--letters", `url("${PlankLetters.paint(plate.ownerDocument, rows, ...PlankLetters.BRASS)}")`);
      plate.style.setProperty("--lw", String(rows.width + 1));
      plate.style.setProperty("--lh-art", String(rows.height + 1));
    }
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
   * :param element: The plank.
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

/**
 * The ledger's field: the runtime makes it with a placeholder only, so it gets the
 * ledger's heading as its name ("Ask Mina's agent") once it appears. Display only.
 */
export class AskField {
  static WORDS = "Ask about a job";

  /**
   * Name the field after the heading, and say what it takes. The runtime puts its own words
   * back after every answer ("Type a request…"): they are swapped for this page's again, so
   * the field asks for the same thing before and after. Its words during an answer stay.
   *
   * :param doc: The page's document.
   */
  static start(doc) {
    const name = () => {
      const field = doc.getElementById("ns-input");
      if (!field || field.dataset.named) {
        return Boolean(field);
      }
      field.dataset.named = "yes";
      field.setAttribute("aria-labelledby", "assistant-heading");
      const idle = field.getAttribute("placeholder");
      field.setAttribute("placeholder", AskField.WORDS);
      if (idle && idle !== AskField.WORDS) {
        new MutationObserver(() => {
          if (field.getAttribute("placeholder") === idle) {
            field.setAttribute("placeholder", AskField.WORDS);
          }
        }).observe(field, { attributes: true, attributeFilter: ["placeholder"] });
      }
      return true;
    };
    if (name()) {
      return;
    }
    const watch = new MutationObserver(() => {
      if (name()) {
        watch.disconnect();
      }
    });
    watch.observe(doc.body, { childList: true, subtree: true });
  }
}

// Start in a browser, and under Node once a test has given a stand-in document.
if (typeof document !== "undefined") {
  MemberPage.page = new MemberPage(document);
  MemberPage.page.start();
}
// The look of the page, in a browser only.
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  PixelScale.start();
  HouseFront.start(document);
  PlankLetters.start(document);
  AskField.start(document);
  FrameSnap.start();
}
