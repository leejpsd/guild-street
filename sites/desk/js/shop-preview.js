// The shop view's live preview (T28, part A): the shop's own page, as a member's page is made.
// It is the member template (members/template/index.html and styles.css, copied into
// js/member-template.js by tools/gen-member.mjs) filled by the generator's own values() and
// fillFile() (js/member-data.js), so every figure on it (the rate, the hours for each size,
// the week) is written by the template's MemberRules, never typed by a model.
//
// What it leaves out, as design/t28/create/shop-page.js does: the agent's column (the chat and
// its files), the quote form and the site address. The preview runs no script. Above it the view
// says "No address yet", or the shop's address once it is online (js/online-panel.js).
// A field the visitor has not filled yet shows as a marked placeholder (class "ph": "Your
// name", "Your rate"), never as a made-up value.
// The trade sign under the shop's name (it once was "Eddy's key" on every shop). The
// template picks it from the quote form's first kind of work, and the preview leaves the quote
// form out, so every preview fell back to the template's default, the key on Eddy's own house.
// The preview now names the trade itself (data-trade, from the first kind of work, as the
// template's rule does), and before a kind is chosen the sign is an empty dashed frame, the
// placeholders' mark. Pre-deploy QA 12/22 (F4, F5): since the template hangs the street's own
// sign, a shop's trade is hidden until the quote form names it (--trade-display), so the preview
// shows its own, in the street's 12 by 12 picture; and the page opens on the street at once,
// with no strip of wall above it. The location is no longer guessed from the time zone (js/shop-data.js),
// so it shows "Your location" until the visitor writes it.
// No DOM: it returns HTML text, which js/shop-view.js puts in a sandboxed frame.
import { MemberData } from "./member-data.js";
import { MemberRules } from "./member-rules.js";
import { MEMBER_PAGE, MEMBER_STYLES } from "./member-template.js";
import { ShopData } from "./shop-data.js";

/**
 * Makes the preview of a shop's page.
 */
export class ShopPreview {
  /**
   * The generator's page values, with the member template's rules.
   */
  static MEMBER_DATA = ShopData.MEMBER_DATA;

  /**
   * The preview's own styles, after the template's: the placeholders, and one column, since
   * the agent's column is left out. The placeholder's brown is 5.4:1 on the page; on the sign's
   * oak, "Your name" is in the page's cream, 5.2:1 on the wood's lightest grain. The fonts are
   * this site's own copies of the ones a member's page carries (the frame has no files of its
   * own, so without these it fell back to a system font), and the name on the sign is in the
   * guild's lettering, as the finished sign's is: one em is 16 art pixels, its only size.
   */
  static EXTRA_CSS = `
@font-face { font-family: "Atkinson Hyperlegible Next"; src: url("fonts/atkinson-hyperlegible-next-wght.woff2") format("woff2"); font-weight: 200 800; font-display: swap; unicode-range: U+0000-0023, U+0026-002B, U+002D, U+002F, U+003A-10FFFF; }
@font-face { font-family: "Atkinson Figures"; src: url("fonts/nunito.woff2") format("woff2"); font-weight: 200 500; font-display: swap; unicode-range: U+0024-0025, U+002C, U+002E, U+0030-0039; }
@font-face { font-family: "Atkinson Figures"; src: url("fonts/nunito.woff2") format("woff2"); font-weight: 700 800; font-display: swap; unicode-range: U+0024-0025, U+002C, U+002E, U+0030-0039; }
@font-face { font-family: "Pinboard Eleven"; src: url("fonts/pinboard-eleven.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
#member-name { font: 700 calc(16 * var(--u)) "Pinboard Eleven", var(--font-body); }
#member-name .ph { font-style: normal; border-bottom-width: var(--px); }
@media (min-width: 320px) { #member-name .ph { white-space: nowrap; } }
body { overflow-x: hidden; }
.ph { color: inherit; border-bottom: 2px dashed; font-style: italic; font-weight: inherit; }
h1 .ph { font-weight: 600; color: #f7ecd0; }
.member-page[data-trade] { --trade-display: block; }
.member-page[data-trade="compass"] { --house-trade: var(--art-street-emblem-compass); }
.member-page[data-trade="mallet"] { --house-trade: var(--art-street-emblem-mallet); }
.member-page[data-trade="quill"] { --house-trade: var(--art-street-emblem-quill); }
.member-page[data-trade="none"] .sign-trade { background: none; border: var(--px) dashed #b9ab95; }
`;

  /**
   * The trade sign for a kind of work, as the member template's styles pick it from the quote
   * form's first kind (members/template/styles.css): design, logo and illustration the
   * compass; front-end and back-end the mallet; copy, translation and product planning the quill.
   */
  static TRADES = {
    design: "compass", logo: "compass", illustration: "compass",
    frontend: "mallet", backend: "mallet",
    copy: "quill", translation: "quill", planning: "quill",
  };

  /**
   * The trade sign the preview shows: from the shop's first kind of work, or "none" (an empty
   * frame) before one is chosen.
   *
   * :param data: The member data from ShopData.toData().
   * :return: "compass", "mallet", "quill" or "none".
   */
  static tradeOf(data) {
    const first = (data.packages || [])[0];
    return (first && ShopPreview.TRADES[first.id]) || "none";
  }

  /**
   * A marked placeholder.
   *
   * :param text: What goes there, such as "Your name".
   * :return: The markup.
   */
  static mark(text) {
    return `<span class="ph">${MemberData.escapeHtml(text)}</span>`;
  }

  /**
   * The template's page, cut to what the preview shows: its <main>, without the agent's
   * column, the quote form and the site address.
   *
   * :return: The template text, with its {{placeholders}}.
   */
  static template() {
    const start = MEMBER_PAGE.indexOf("<main");
    const end = MEMBER_PAGE.indexOf("</main>") + "</main>".length;
    return MEMBER_PAGE.slice(start, end)
      .replace(/<aside class="side">[\s\S]*?<\/aside>/, "")
      .replace(/<section id="quote"[\s\S]*?<\/section>/, "")
      .replace("{{siteAddressHtml}}", "");
  }

  /**
   * Fill the template's <main> with a shop's data, as far as it goes.
   *
   * :param data: The member data from ShopData.toData(): any field may still be empty, or a
   *   number may be null.
   * :param today: Today in the shop's time zone, "YYYY-MM-DD".
   * :return: The filled <main>.
   */
  static profileHtml(data, today) {
    const rules = MemberRules;
    // The marks go into the template before fillFile() runs, so braces in the visitor's text
    // are escaped too: they must never read as a {{placeholder}}.
    const escape = (value) => MemberData.escapeHtml(value).replaceAll("{", "&#123;").replaceAll("}", "&#125;");
    const text = (value) => typeof value === "string" && value.trim() !== "";
    const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    const ok = {
      name: text(data.name),
      headline: text(data.headline),
      location: text(data.location),
      languages: Array.isArray(data.languages) && data.languages.length > 0,
      rate: MemberData.isMoneyAmount(data.rate.amount, 100000),
      week: whole(data.weeklyHours, 1, 80),
      days: data.workDays.length > 0,
      from: rules.isDate(data.availableFrom),
      min: whole(data.minHours, 1, rules.MAX_HOURS),
      rush: whole(data.rushSurchargePct, 0, 200) && whole(data.rushWithinDays, 0, 60),
    };
    const sized = (item) => rules.SIZES.every((size) => whole(item.hours[size], 1, rules.MAX_HOURS));
    const complete = data.packages.filter(sized);
    // Stand-ins only so values() can run: every value they would give is replaced by a mark
    // below, so none of them is ever shown.
    const full = {
      ...data,
      name: ok.name ? data.name : "Your name",
      headline: ok.headline ? data.headline : "-",
      location: ok.location ? data.location : "-",
      languages: ok.languages ? data.languages : ["-"],
      rate: ok.rate ? data.rate : {amount: 1, currency: "USD", per: "hour"},
      weeklyHours: ok.week ? data.weeklyHours : 1,
      workDays: ok.days ? data.workDays : ["Mon"],
      availableFrom: ok.from ? data.availableFrom : today,
      minHours: ok.min ? data.minHours : 1,
      rushSurchargePct: ok.rush ? data.rushSurchargePct : 0,
      rushWithinDays: ok.rush ? data.rushWithinDays : 0,
      // Work with a title, as the page will list it; a row still being typed is not there yet.
      portfolio: data.portfolio.filter((item) => text(item.title)),
      packages: complete.length ? complete : [{id: "design", label: "-", hours: {small: 1, standard: 1, large: 1}}],
    };
    const values = ShopPreview.MEMBER_DATA.values(full, false);
    // A link here goes nowhere: pressed, it would load that site in the preview's own frame.
    values.portfolioHtml = values.portfolioHtml.replace(/<a href="[^"]*">/g, "<a>");
    // The room follows the kinds chosen so far, also before their hours are in.
    values.room = MemberData.roomOf(data.packages.length ? data.packages : full.packages);
    const marks = {};
    if (!ok.name) {
      marks.name = ShopPreview.mark("Your name");
      marks.shortName = ShopPreview.mark("Name");
    }
    if (!ok.headline) {
      marks.headlineHtml = ShopPreview.mark("What you do, in one line");
    }
    if (!ok.location || !ok.languages) {
      const where = ok.location ? escape(data.location) : ShopPreview.mark("Your location");
      const languages = ok.languages ? escape(data.languages.join(", ")) : ShopPreview.mark("Your languages");
      marks.factsLine = `${where} · ${languages} · ${escape(data.timezone)} time`;
    }
    if (!ok.rate) {
      marks.rateDisplay = `${ShopPreview.mark("Your rate")}/hour`;
    }
    if (!ok.min) {
      marks.minHoursDisplay = ShopPreview.mark("your smallest job");
    }
    if (!ok.from) {
      marks.availableFromDisplay = ShopPreview.mark("your start date");
    }
    if (!ok.week || !ok.days) {
      const hours = ok.week ? escape(rules.hoursText(data.weeklyHours)) : ShopPreview.mark("Your hours");
      const days = ok.days ? escape(rules.workDaysText(data.workDays)) : ShopPreview.mark("your work days");
      marks.weekDisplay = `${hours} a week, ${days}`;
    }
    if (!data.packages.length || complete.length !== data.packages.length) {
      const items = data.packages.map((item) => (sized(item)
        ? ShopPreview.MEMBER_DATA.packageItemHtml(item)
        : `<li>${escape(item.label)} <span class="package-hours">${ShopPreview.mark("Your hours for each size")}</span></li>`));
      marks.packagesHtml = items.length ? items.join("\n              ") : `<li>${ShopPreview.mark("The work you take")}</li>`;
    }
    let html = ShopPreview.template().replace('<main class="member-page"', `<main class="member-page" data-trade="${ShopPreview.tradeOf(data)}"`);
    for (const [key, markup] of Object.entries(marks)) {
      html = html.replaceAll(`{{${key}}}`, markup);
    }
    return MemberData.fillFile(html, values, "index.html");
  }

  /**
   * The preview's whole document, for a sandboxed frame: the template's styles, the
   * preview's own, and the filled <main>. No script.
   *
   * :param data: The member data from ShopData.toData().
   * :param today: Today in the shop's time zone, "YYYY-MM-DD".
   * :return: The HTML document.
   */
  static documentHtml(data, today) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview of your shop's page</title><style>${MEMBER_STYLES}\n${ShopPreview.EXTRA_CSS}</style></head><body>${ShopPreview.profileHtml(data, today)}</body></html>`;
  }
}
