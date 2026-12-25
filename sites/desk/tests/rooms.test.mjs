// Checks the rooms behind the shop fronts (p44): which room a page opens on, from the kinds of
// work; that every room holds every piece of the page once, in its own order; what a page without
// portfolio items leaves out; and that the shop preview opens on the room its page will have.
// How a room looks is checked by eye (design/quest-board/p44-shops).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./site_harness.mjs";
import { MemberData } from "../js/member-data.js";
import { MemberRules } from "../js/member-rules.js";
import { MEMBER_PAGE, MEMBER_STYLES } from "../js/member-template.js";
import { ShopPreview } from "../js/shop-preview.js";
import { ShopSite } from "../js/shop-site.js";
import { SHOP_TEMPLATE } from "../js/shop-site-template.js";
import { StreetPanel } from "../js/street-panel.js";

MemberRules.fixedToday = "2026-12-15";
const ROOMS = ["studio", "build", "words", "workshop"];
const PIECES = ["who", "terms", "ask", "work", "rules", "quote", "about", "portfolio"];
const KINDS = ["design", "logo", "illustration", "frontend", "backend", "copy", "translation"];
const HOURS = {small: 8, standard: 20, large: 44};

/**
 * Member data with these kinds of work and this many portfolio items.
 */
function shop(kinds, items = 0) {
  return {
    handle: "someone", name: "Wilhelmina Featherstonehaugh", sample: false, headline: "What I do, in one line",
    location: "Lisbon, Portugal", languages: ["English"], timezone: "Europe/Lisbon", siteUrl: "http://localhost:8081",
    rate: {amount: 60, currency: "USD", per: "hour"}, weeklyHours: 25, workDays: ["Mon", "Tue"], availableFrom: "2026-12-25",
    minHours: 8, rushSurchargePct: 20, rushWithinDays: 7, workingRules: [], roles: ["Maker"], skills: ["Making"],
    packages: kinds.map((id) => ({id: id, label: `Kind ${id}`, hours: HOURS})),
    portfolio: Array.from({length: items}, (_, index) => ({title: `Item ${index + 1}`})),
  };
}

const page = (data) => MemberData.fillFile(MEMBER_PAGE, new MemberData(MemberRules).values(data, false), "index.html");
const ids = (html) => [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);

test("the room follows the kinds of work as the street's house does", () => {
  const mixes = KINDS.flatMap((one, index) => [[one], ...KINDS.slice(index + 1).map((other) => [one, other])]);
  mixes.push(KINDS, ["design", "frontend", "backend"], ["frontend", "backend"]);
  for (const kinds of mixes) {
    const room = MemberData.roomOf(shop(kinds).packages);
    // the street's rule names design; a logo and an illustration are drawn too
    const drawn = kinds.map((kind) => (kind === "logo" || kind === "illustration" ? "design" : kind));
    assert.equal(room, StreetPanel.kindOf({kinds: drawn}), kinds.join(" and "));
  }
  assert.equal(MemberData.roomOf([]), "workshop");
  // the four on the street: four different rooms
  const own = ["mina", "tomas", "aiko", "jp"].map((handle) => /<main [^>]*data-room="(\w+)"/.exec(readFileSync(new URL(`../../members/${handle}/index.html`, import.meta.url), "utf8"))[1]);
  assert.deepEqual(own, ROOMS);
});

test("every room has every piece once, in an order of its own, and its own walls", () => {
  const orders = new Set();
  for (const room of ROOMS) {
    const plan = new RegExp(`<!-- room: ${room} -->([\\s\\S]*?)<!-- end room -->`).exec(MEMBER_PAGE)[1];
    const put = [...plan.matchAll(/<!-- put: (\w+) -->/g)].map((match) => match[1]);
    assert.deepEqual([...put].sort(), [...PIECES].sort(), room);
    // who this is, then the place to ask their agent, which the first window holds; then the price
    assert.deepEqual(put.slice(0, 3), ["who", "ask", "terms"], room);
    orders.add(put.join(" "));
    // a portrait only of an invented member: Eddy is a real person, and his room has the forge
    for (const part of ["wall", "beam", "floor", ...(room === "workshop" ? [] : ["owner"])]) {
      assert.ok(MEMBER_STYLES.includes(`--room-${part}: var(--art-room-${room}-${part});`), `${room} ${part}`);
      assert.ok(MEMBER_STYLES.includes(`--art-room-${room}-${part}: url("data:image/png;base64,`), `${room} ${part}`);
    }
    assert.equal(MEMBER_STYLES.includes(`--art-room-${room}-owner`), room !== "workshop");
  }
  assert.equal(orders.size, ROOMS.length);
});

test("a phone's first window has room for the place to ask", () => {
  // how it measures is checked in a browser (p44-shops/README.md): the field and Send end 661 pixels down
  // at 390 by 844 and 675 at 360 by 740, at most. Here, what that rests on.
  const css = MEMBER_STYLES.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /@media \(max-width: 899px\) \{[^@]*\.member-page \{ --street-rows: 118; --eave-rows: 14; \}/);
  assert.match(css, /@media \(max-width: 899px\) \{\s*\.headline \{ font-size: 22px; \}/);
  const ledger = readFileSync(new URL("../../../members/template/assistant.css", import.meta.url), "utf8");
  assert.match(ledger, /@media \(max-width: 899px\), \(max-height: 820px\) \{\s*#agent-app \.ns-msgs:not\(:has\(> :nth-child\(2\)\)\) \{ min-height: 0; padding: 0; \}/);
});

test("any mix of work and any number of portfolio items makes a whole page", () => {
  const expected = ids(page(shop(["design"], 1))).sort();
  assert.equal(new Set(expected).size, expected.length);
  for (const kinds of [["design"], ["design", "frontend"], ["translation"], ["backend"], KINDS]) {
    for (const items of [0, 1, 12]) {
      const html = page(shop(kinds, items));
      const name = `${kinds.join("+")}, ${items} items`;
      assert.doesNotMatch(html, /<!-- (?:room|end room|piece|end piece|put)\b|<!-- the room -->|\{\{/, name);
      const wanted = items ? expected : expected.filter((id) => id !== "portfolio-heading");
      assert.deepEqual(ids(html).sort(), wanted, name);
      // every item is a line of text; the drawing it hangs on is the style sheet's
      assert.equal((html.match(/<li>Item \d+<\/li>/g) || []).length, items, name);
      assert.doesNotMatch(html.slice(html.indexOf("<main")), /<(?:img|picture|canvas|svg)\b/, name);
      assert.equal((html.match(/<div\b/g) || []).length, (html.match(/<\/div>/g) || []).length, name);
    }
  }
  // no items: no heading over an empty frame
  assert.doesNotMatch(page(shop(["design"])), /class="portfolio"|>Portfolio</);
});

test("a real person's portfolio carries titles only: a picture there would pass for the work", () => {
  // the objects a title stands on, in any shop: paper, cloth and boards, and what they hang by
  const PLAIN = /^--art-room-(?:studio-(?:print|peg|cord)|build-(?:sign-(?:red|blue|green)|chain)|words-volume-[1-4]|workshop-tome-[1-3])$/;
  const css = MEMBER_STYLES.replace(/\/\*[\s\S]*?\*\//g, "");
  const drawn = new Set();
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.includes(".portfolio")) {
      continue;
    }
    const pictures = [...body.matchAll(/var\((--art-[\w-]+)\)/g)].map((match) => match[1]).filter((name) => name !== "--art-h" && !PLAIN.test(name));
    pictures.forEach((name) => drawn.add(name));
    // on a page that says its person is made up, and on no other
    assert.ok(!pictures.length || selectors.trim().includes(":has(.sample-note)"), `${selectors.trim()}: ${pictures}`);
    assert.ok(!/::before/.test(selectors) || !/data-room="(?:studio|words)"\]/.test(selectors) || selectors.includes(":has(.sample-note)"), selectors.trim());
  }
  assert.deepEqual([...drawn].sort(), [1, 2, 3, 4].map((n) => `--art-room-studio-study-${n}`).concat([1, 2].map((n) => `--art-room-words-device-${n}`)));
  // the page a visitor's shop is served and downloaded as, and the desk's preview of it, in every room
  for (const kinds of [["logo"], ["design", "frontend"], ["copy"], ["backend"]]) {
    for (const items of [0, 1, 4]) {
      const {siteUrl, ...data} = shop(kinds, items);   // a shop kept in the browser has no address yet
      const files = new Map(ShopSite.files(data, SHOP_TEMPLATE));
      for (const [where, html] of [["page", files.get("index.html")], ["preview", ShopPreview.documentHtml(data, "2026-12-15")]]) {
        const main = html.slice(html.indexOf("<main"));
        assert.ok(!main.includes("sample-note"), `${kinds}, ${items}, ${where}`);
        assert.equal((main.match(/<li>Item \d<\/li>/g) || []).length, items, `${kinds}, ${items}, ${where}`);
      }
      assert.ok(files.get("styles.css").includes('[data-room="studio"]:has(.sample-note) .portfolio li::before'));
    }
  }
  // and the four on the street: three invented, one real
  const said = ["mina", "tomas", "aiko", "jp"].map((handle) => readFileSync(new URL(`../../members/${handle}/index.html`, import.meta.url), "utf8").includes('class="sample-note"'));
  assert.deepEqual(said, [true, true, true, false]);
});

test("a headline never breaks inside a hyphenated word, and says exactly what its member wrote", () => {
  const whole = (text) => `<span class="whole-word">${text}</span>`;
  assert.equal(MemberData.headlineHtml("Designer and front-end developer"), `Designer and ${whole("front-end")} developer`);
  assert.equal(MemberData.headlineHtml("English-to-Japanese, one-off  jobs - and more-"), `${whole("English-to-Japanese,")} ${whole("one-off")}  jobs - and more-`);
  assert.equal(MemberData.headlineHtml("Signs for <b>ice-cream</b> & tea"), `Signs for ${whole("&lt;b&gt;ice-cream&lt;/b&gt;")} &amp; tea`);
  assert.match(MEMBER_STYLES, /\.whole-word \{ display: inline-block; max-width: 100%; \}/);
  // the page, its title and the preview
  const data = {...shop(["design"]), headline: "Front-end {{name}} for you"};
  assert.ok(page(data).includes(`<p class="headline">${whole("Front-end")} {{name}} for you</p>`) && page(data).includes(": Front-end {{name}} for you</title>"));
  assert.ok(ShopPreview.profileHtml(data, "2026-12-15").includes(`<p class="headline">${whole("Front-end")} {{name}} for you</p>`));
  assert.match(ShopPreview.profileHtml({...data, headline: ""}, "2026-12-15"), /<p class="headline"><[^>]+>What you do, in one line</);
});

test("furnish() leaves a page without pieces alone, and an unknown room gets the last plan", () => {
  assert.equal(MemberData.furnish("<p>plain</p>", "studio"), "<p>plain</p>");
  const html = MemberData.furnish(MEMBER_PAGE, "attic");
  assert.ok(html.includes('class="forge"') && !html.includes('class="easel"'));
  assert.throws(() => MemberData.furnish("<!-- room: a -->\n<!-- put: lamp -->\n<!-- end room -->\n<!-- piece: who -->\nx\n<!-- end piece -->\n", "a"), /no piece "lamp"/);
});

test("the preview opens on the room the finished page will have, also before the hours are in", () => {
  const first = {design: "easel", frontend: "forge", translation: "book"};
  for (const [kind, furniture] of Object.entries(first)) {
    const data = {...shop([kind], 1)};
    data.packages = [{...data.packages[0], hours: {small: null, standard: null, large: null}}];
    const html = ShopPreview.profileHtml(data, "2026-12-15");
    assert.ok(html.includes(`class="${furniture}"`), kind);
    assert.ok(html.includes("Your hours for each size"), kind);
  }
  // nothing chosen yet: the studio, with no portfolio
  const empty = ShopPreview.profileHtml(shop([]), "2026-12-15");
  assert.ok(empty.includes('data-room="studio"') && !empty.includes(">Portfolio<"));
  // what hangs on a frame is placed from its edge, painted by a script or not (the preview has none)
  assert.match(MEMBER_STYLES, /\.room \{ --edge-t: 0; --edge-r: 0; --edge-b: 0; --edge-l: 0; \}/);
});
