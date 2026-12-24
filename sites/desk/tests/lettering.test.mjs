// The lettering (12/23): Guild Street's own pixel fonts on its large headings and main buttons.
// - every site carries the font files it uses, each beside its licence, and they are what
//   shared/type/ gives; Jersey 15 is the file as its authors made it;
// - a letter is drawn on a grid of art pixels, so each font has one size: 16 art pixels to the em
//   for Pinboard Eleven, 10 for Pinboard Seven, 27 for Jersey 15, on whole art pixels of line, and
//   nothing may space or thicken the letters by less than one;
// - every heading and main button is real text, in letters the font has;
// - no style sheet or page asks for a font that is no longer there.
// Whether the pixels come out whole on a screen is measured in a browser
// (design/quest-board/p4-type/product/tools/crisp.mjs).
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { TypeFace } from "../../../tools/type-face.mjs";

const ROOT = new URL("../../../", import.meta.url);
const bytes = (name) => readFileSync(new URL(name, ROOT));
const read = (name) => bytes(name).toString("utf8");
const plain = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const SITES = ["sites/desk", "sites/arbiter", "members/template", ...readdirSync(new URL("sites/members/", ROOT)).filter((name) => !name.startsWith(".") && !name.includes(".")).map((name) => `sites/members/${name}`)];
const SHEETS = { "sites/desk": ["skin.css", "board-world.css", "street/street.css"], "sites/arbiter": ["styles.css"], "members/template": ["styles.css", "assistant.css"] };
const EM = { "Pinboard Eleven": 16, "Pinboard Seven": 10, "Jersey 15": 27 };

/**
 * Every rule of a style sheet that sets a font, with the lettering font it names first, or null.
 * The desk names the fonts through its tokens (--gs-lettering, --qb-name and their like).
 */
function lettered(css, tokens) {
  const rules = [];
  for (const [, selector, body] of plain(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/@font-face/.test(selector)) continue;
    const font = /(?:^|[;\s])font: ([^;]+)/.exec(body)?.[1];
    if (!font) continue;
    const said = font.replace(/var\((--[\w-]+)\)/g, (all, name) => tokens.get(name) ?? all);
    const family = /^[^"]*?"(Pinboard Eleven|Pinboard Seven|Jersey 15)"/.exec(said)?.[1];
    if (family) rules.push({ selector: selector.trim(), font, family, body });
  }
  return rules;
}

/** What each custom property that ends in a lettering font stands for, followed to the end. */
function tokensOf(css) {
  const all = new Map([...plain(css).matchAll(/(--[\w-]+):\s*([^;{}]+);/g)].map(([, name, value]) => [name, value.trim()]));
  const follow = (value, depth = 0) => (depth > 6 ? value : value.replace(/^var\((--[\w-]+)\)/, (whole, name) => (all.has(name) ? follow(all.get(name), depth + 1) : whole)));
  return new Map([...all].map(([name, value]) => [name, follow(value)]).filter(([, value]) => /^"(Pinboard|Jersey)/.test(value)));
}

test("each site carries its lettering, the bytes shared/type/ gives, and each font's licence beside it", async () => {
  for (const { file, content } of await TypeFace.files()) {
    assert.ok(readFileSync(file).equals(Buffer.from(content)), `${file} is out of date`);
  }
  for (const site of SITES) {
    const fonts = readdirSync(new URL(`${site}/fonts/`, ROOT));
    for (const name of ["pinboard-eleven", "pinboard-seven"]) {
      assert.ok(fonts.includes(site === "sites/desk" || site === "sites/arbiter" ? `${name}.ttf` : `${name}.css`), `${site}: ${name}`);
      const licence = read(`${site}/fonts/${name}-OFL.txt`);
      assert.match(licence, /Copyright 2021 The Pixelify Sans Project Authors/);
      assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
      assert.match(licence, /Changes, December 2026:\n- /, "a Modified Version says what was changed");
    }
  }
  assert.match(read("sites/desk/fonts/Jersey15-OFL.txt"), /Copyright \d{4} The Soft Type Project Authors[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
  // the original's name is reserved for the original: ours is not in the fonts under it
  for (const face of [TypeFace.ELEVEN, TypeFace.SEVEN]) assert.ok(!/pixelify/i.test(face.FAMILY));
});

test("Jersey 15 is the file its authors published, unchanged", () => {
  assert.equal(createHash("sha1").update(bytes("sites/desk/fonts/Jersey15-Regular.ttf")).digest("hex"), "631bfffca54fb84254fe81625c260883c41cd802");
});

test("lettering has one size: whole art pixels to the em and to the line, no spacing, and its own font first", () => {
  let found = 0;
  for (const [site, sheets] of Object.entries(SHEETS)) {
    const tokens = tokensOf(sheets.map((name) => read(`${site}/${name}`)).join("\n"));
    for (const name of sheets) {
      for (const { selector, font, family, body } of lettered(read(`${site}/${name}`), tokens)) {
        const at = `${site}/${name}: ${selector}`;
        found += 1;
        const [, em, , line] = /^700 calc\((\d+) \* var\(--(px|u)\)\)(?:\/calc\((\d+) \* var\(--(?:px|u)\)\))? /.exec(font) || [];
        assert.equal(Number(em), EM[family], `${at}: ${font}`);
        // without a line of its own (the member pages and Tally House), --lh is a whole number of art pixels
        const own = /--lh: ([\d.]+)/.exec(body)?.[1];
        const lines = line === undefined ? Number(own ?? 1) * EM[family] : Number(line);
        assert.ok(Number.isInteger(lines), `${at}: a line of ${lines} art pixels`);
        const spacing = /letter-spacing: ([^;]+)/.exec(body)?.[1];
        assert.ok(spacing === undefined || spacing === "0", `${at}: letter-spacing ${spacing}`);
      }
    }
  }
  assert.ok(found >= 12, `${found} rules`);
  // nothing sizes a lettered element again behind that rule's back
  for (const [site, sheets] of Object.entries(SHEETS)) {
    for (const name of sheets) {
      const again = [...plain(read(`${site}/${name}`)).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector, body]) => /(#street \.title|\.pinboard \.q\b|\.pin-it|\.pin-q|\.pin \.wood|\.site-header \.brand|\.result-title|#shop-title|#settle-button|\.replay-next(?!-)|#find-members|#shop-submit|#try-go|\.plank-red|\.quote-form button)(?![\w-])/.test(selector) && /(?:^|[;\s])(font-size|letter-spacing|zoom): (?!0)/.test(body));
      for (const [, selector, body] of again) assert.ok(name === "skin.css" && !/font-size/.test(body), `${site}/${name}: ${selector.trim()} {${body.trim()}}`);
    }
  }
});

test("the fonts say never to thicken them, and a missing letter is the text font's bold", () => {
  for (const sheet of ["sites/desk/skin.css", "sites/arbiter/styles.css", "members/template/fonts/pinboard-eleven.css", "members/template/fonts/pinboard-seven.css"]) {
    const faces = [...plain(read(sheet)).matchAll(/@font-face \{([^}]*)\}/g)].map(([, body]) => body).filter((body) => /Pinboard|Jersey/.test(body));
    assert.ok(faces.length >= 1);
    for (const face of faces) {
      assert.match(face, /font-weight: 100 900;/, "700 must find this face as it is: a browser thickens a face that says 400");
      assert.ok(!/unicode-range/.test(face));
    }
  }
  assert.match(read("sites/desk/skin.css"), /--gs-lettering: "Pinboard Eleven", var\(--gs-font\);/);
  assert.match(read("sites/desk/street/street.css"), /--lettering: "Pinboard Eleven", var\(--font\);/);
});

test("beside words at 600 the figures are as heavy as the words, and never the system's", () => {
  const faces = [...plain(read("sites/desk/skin.css")).matchAll(/@font-face \{([^}]*)\}/g)].map(([, body]) => body);
  const figures = faces.filter((body) => /"Atkinson Figures"/.test(body));
  const range = (body) => /unicode-range: ([^;]+);/.exec(body)[1];
  assert.deepEqual(figures.map((body) => /font-weight: ([^;]+);/.exec(body)[1]), ["200 500", "700 800"]);
  assert.equal(range(figures[0]), range(figures[1]));
  // a family of its own: beside a whole range of weights in the family "Atkinson", Chrome leaves both out
  assert.equal(faces.filter((body) => /"Atkinson"/.test(body)).length, 1);
  for (const [sheet, token] of [["skin.css", "--gs-font"], ["street/street.css", "--font"]]) {
    assert.match(plain(read(`sites/desk/${sheet}`)), new RegExp(`${token}: "Atkinson", "Atkinson Figures", `));
  }
});

test("the panel asks its question in the letters of the sheet it came from", () => {
  const css = plain(read("sites/desk/street/street.css"));
  for (const selector of ["#street .pin-q", "#street .pin .wood"]) {
    const body = css.split(`${selector} {`)[1].split("}")[0];
    assert.match(body, /font: 700 calc\(16 \* var\(--px\)\)\/calc\(1[46] \* var\(--px\)\) var\(--lettering\);/, selector);
  }
});

test("the pages' own headings and main buttons use letters the fonts have", () => {
  const eleven = TypeFace.letters(TypeFace.ELEVEN);
  const seven = TypeFace.letters(TypeFace.SEVEN);
  const missing = (words, letters) => [...words].filter((letter) => letter !== " " && !letters.has(letter));
  // on a phone the planks take the headings' font, so their words are in both
  for (const words of ["Next step", "Find members for each package", "Replay 3 recorded answers", "Ask 3 agents", "See teams", "Settle with this team", "Settle terms", "Choose", "Open my shop", "Move to my own address", "Get a quote", "Try it"]) {
    assert.deepEqual(missing(words, seven), [], words);
    assert.deepEqual(missing(words, eleven), [], words);
  }
  for (const words of ["What needs doing?", "Pin it", "1. Scope", "2. Members", "3. Teams", "4. Settle the terms", "Open a shop", "What the sellers publish"]) {
    assert.deepEqual(missing(words, eleven), [], words);
  }
  // Western Europe's letters, for a visitor's own words
  assert.deepEqual(missing("ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåæçèéêëìíîïñòóôõöøùúûüýÿß", eleven), []);
});

test("the main buttons are text, not pictures of it, and one art pixel size turns them to the taller cut everywhere", () => {
  for (const [file, selector] of [["members/template/page.js", ".quote-form button"], ["sites/arbiter/js/pixel-scale.js", ".plank-red"]]) {
    const targets = /static TARGETS = \[([\s\S]*?)\n {2}\];/.exec(read(file))[1];
    assert.ok(!new RegExp(`\\["${selector.replace(".", "\\.")}"`).test(targets), `${file} paints ${selector}`);
  }
  const fine = ["sites/desk/js/board-grid.js", "members/template/page.js", "sites/arbiter/js/pixel-scale.js"].map((file) => /static FINE = ([\d.]+);/.exec(read(file))?.[1]);
  assert.deepEqual(fine, ["1.8", "1.8", "1.8"]);
  // a plank cut to its words starts them at its left: centred, an odd art pixel left over is half a one
  assert.match(read("sites/desk/board-world.css"), /var\(--qb-lettering-7\);\n {2}letter-spacing: 0;\n {2}white-space: nowrap;\n {2}justify-content: flex-start;/);
});

test("one heading a step is lettering: \"Answers\", under \"2. Members\", is the text font's bold and lower", () => {
  const css = plain(read("sites/desk/board-world.css"));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => /\.answers > h4|#answers-heading/.test(selector));
  assert.ok(rules.length);
  for (const [, selector, body] of rules) assert.ok(!/lettering/.test(body), selector);
  const own = rules.find(([, selector]) => selector.trim() === "#desk .answers > h4")[2];
  assert.match(own, /font: 700 1\.25rem\/1\.2 var\(--qb-font\)/);
  assert.match(css, /max-width: 759px\) \{ #desk \.answers > h4 \{ font-size: 1\.0625rem; \}/);
});

test("no page asks for a font that is gone", () => {
  for (const site of SITES) {
    const files = readdirSync(new URL(`${site}/`, ROOT), { recursive: true }).map(String).filter((name) => /\.(css|html|m?js)$/.test(name) && !name.startsWith("runtime/") && !name.startsWith("tests/"));
    for (const name of files) {
      const text = read(`${site}/${name}`);
      assert.ok(!/fredoka|--(?:gs|qb)-sign\b|var\(--sign\)/i.test(text), `${site}/${name}`);
      if (!name.endsWith("template.js")) {
        for (const [, font] of text.matchAll(/["(](?:\.\.\/)?(fonts\/[\w.-]+\.(?:ttf|woff2|css))[")]/g)) assert.ok(existsSync(new URL(`${site}/${font}`, ROOT)), `${site}/${name}: ${font}`);
      }
    }
  }
});
