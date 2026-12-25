// The two letters, the string between them and the price that hangs on it: the picture under the
// agreement's cut (design/quest-board/p11-letters; js/settle-step.js chirographParts()). Each private
// number is a note in its own opened envelope, stitched like the field it was written in at the Settle
// step (assets/qb/field-private.png). The team's is under wax that says "sealed". A slip with the price
// hangs from the string that joins them, and Tally House's seal hangs from the slip.
//
// The words are ordinary text in the page; only the things they stand on are drawn, on one canvas under
// them, one art pixel to one canvas pixel, in the board's own colours. Everything is placed by where the
// words are, so one drawing serves every price, every width and every size of an art pixel. It is
// decoration: it says nothing that the words do not.
//
// js/deal-moment.js draws the same picture with less of it there, so the last drawing of the
// settlement is this one.
import { App } from "./board.js";

export class Letters {
  /**
   * How wide an envelope and the price's slip are drawn: so many art pixels, and more where an art
   * pixel is small, to hold their words in as few lines ([art pixels, CSS pixels]). With no room for
   * two envelopes and the slip between them, the slip hangs under them, and may be wider.
   */
  static POST = [108, 216];
  static LEAST = [96, 176];
  static SLIP = [118, 268];
  static UNDER = [176, 264];

  /**
   * The air beside the slip, between two envelopes with nothing between them, and how far under its
   * two ends the string's middle hangs, in art pixels.
   */
  static AIR = 10;
  static BETWEEN = 8;
  static SAG = 6;

  /**
   * The colours, all of them the board's (board-world.css --qb-*, assets/qb/): paper from lit to
   * shaded, ink, the madder thread, twine, and the dark wax over a hidden number, which is not the
   * red of the seal.
   */
  static C = {
    lit: "#f7ecd0", fresh: "#ecdcb4", paper: "#dcc59c", shade: "#c2a986", line: "#9b8379", deep: "#7a5f55",
    ink: "#3e2a2f", madder: "#943537",
    twine: ["#d1b84a", "#a38a2c", "#6e5a1c", "#3e3012"],
    wax: ["#9b8379", "#5a4044", "#3e2a2f", "#21141f"],
    iron: ["#d5d6d8", "#a3a6b0", "#6f7488", "#474a5e", "#2a2a3a", "#140c16"],
  };

  /**
   * The knot the slip hangs by, the string's two ends under it (after assets/qb/knot.png).
   */
  static KNOT = [
    "....bbb....",
    "...baabc...",
    "..baabbcc..",
    "..babbccc..",
    "..bbcccdc..",
    "...cbbcc...",
    "...bc.bc...",
    "..bc...bc..",
    ".bc.....c..",
  ];

  /**
   * What an end of the string hangs from when it is not a letter's: the iron pin that holds every other
   * paper on the board (assets/qb/pin-iron.png). It was a nail of four dots, and the string looked as if
   * it began in the air beside their letter (QA 12/25).
   */
  static PIN = [
    "..bbc....",
    ".baccc...",
    "baaccce..",
    "bccccdef.",
    "ccccddeff",
    ".ccdddfff",
    "..eeeffff",
    "...fffff.",
    "....fff..",
  ];

  // ------------------------------------------------------------------ the markup
  /**
   * The picture's words, in the order they are read: of a letter what it is, its sum, and who never saw
   * it. The sum stands over the other two (board-world.css .post).
   *
   * :param words: From PriceWords.of().
   * :param seal: What hangs from the price's slip, or null.
   * :return: The element, or null when there is nothing to show.
   */
  static build(words, seal = null) {
    if (!words.price && !words.theirs) {
      return null;
    }
    const scene = App.element("div", undefined, `two-letters is-${words.kind}`);
    const add = (parent, tag, text, name) => {
      const node = App.element(tag, text, name);
      parent.append(node);
      return node;
    };
    const post = (letter, side) => {
      const node = App.element("div", undefined, `post is-${side}${letter.letter ? "" : " is-open"}`);
      add(node, "p", letter.what, "post-what");
      const sum = add(node, "p", undefined, "post-sum");
      if (letter.sum === null) {
        // a sum, by its dollar sign, and what became of it, in words on the wax: the eye and a screen
        // reader get the same word, and the number itself is nowhere in the page
        add(sum, "span", "$", "post-dollar").setAttribute("aria-hidden", "true");
        add(sum, "span", "sealed", "post-wax");
      } else {
        sum.textContent = letter.sum;
        Letters.long(sum, letter.sum);
      }
      // a letter that says it holds the price itself says so only once the price is there (deal-moment.js)
      add(node, "p", letter.who, letter.tells ? "post-who tells-price" : "post-who");
      return node;
    };
    if (words.theirs) {
      scene.append(post(words.theirs, "theirs"));
    }
    if (words.price) {
      const slip = add(scene, "div", undefined, "price-slip");
      Letters.long(add(slip, "p", words.price.sum, "price-sum"), words.price.sum);
      // where the price lies first, then what it is worked out from (price-words.js)
      for (const name of ["means", "detail"]) {
        if (words.price[name]) {
          // "2.5% steps" and "10% off" each stay on one line
          add(slip, "p", words.price[name].replace(/% (?=step|off)/g, "%\u00a0"), `price-${name}`);
        }
      }
      if (seal) {
        slip.append(seal);
      }
    }
    if (words.yours) {
      scene.append(post(words.yours, "yours"));
    }
    return scene;
  }

  /**
   * Say how long a sum is, so the style sheet can keep it in its room (board-world.css .post-sum).
   */
  static long(node, sum) {
    node.setAttribute("style", `--chars: ${Math.max(6, String(sum).length)}`);
  }

  // ------------------------------------------------------------------ where everything is
  /**
   * Give the picture whole art pixels: its width, its envelopes' width, and whether the slip hangs
   * between them or under them. Then see where the words came to stand.
   *
   * :param scene: The element from build(), on the page.
   * :return: The plan paint() draws, in art pixels from the scene's top left corner, or null when it
   *   is not shown.
   */
  static plan(scene) {
    if (!scene.getClientRects().length) {
      return null;
    }
    const unit = parseFloat(getComputedStyle(scene.closest("#desk")).getPropertyValue("--px")) || 2;
    const room = Math.floor(scene.parentElement.clientWidth / unit + 0.01);
    const width = room - (room % 2);
    const wide = ([art, css]) => 2 * Math.ceil(Math.max(art, css / unit) / 2);
    const between = wide(Letters.SLIP);
    const beside = width >= 2 * wide(Letters.LEAST) + between + Letters.AIR;
    const post = Math.min(wide(Letters.POST), Math.floor((width - (beside ? between + Letters.AIR : Letters.BETWEEN)) / 4) * 2);
    // Tally House's half knows it too: its signature's lines stand by the seal (board-world.css)
    const half = scene.closest(".chiro-theirs") || scene;
    half.classList.toggle("is-stacked", !beside);
    const say = (name, value) => half.style.setProperty(name, String(value));
    say("--w", width);
    say("--post", post);
    say("--slip", beside ? between : Math.min(width - 8, wide(Letters.UNDER)));
    // the line over the letters goes between the two envelopes, on the string, where it leaves that free
    const line = beside && half !== scene ? half.querySelector(":scope > .letters-say") : null;
    half.classList.toggle("is-over", Boolean(line));
    if (line && !Letters.over(line, scene, unit)) {
      half.classList.remove("is-over");
    }
    const from = scene.getBoundingClientRect();
    const box = (node) => {
      if (!node || !node.getClientRects().length) {
        return null;
      }
      const r = node.getBoundingClientRect();
      // a word's edge often falls just between two art pixels: the same way every time it is asked
      const at = (css) => Math.floor(css / unit + 0.51);
      const [x, y] = [at(r.left - from.left), at(r.top - from.top)];
      return {x: x, y: y, w: at(r.right - from.left) - x, h: at(r.bottom - from.top) - y};
    };
    const letter = (side) => {
      const node = scene.querySelector(`.post.is-${side}`);
      if (!node) {
        return null;
      }
      return {...box(node), note: box(node.querySelector(".post-sum")), text: box(node.querySelector(".post-what")), wax: box(node.querySelector(".post-wax")), open: node.classList.contains("is-open")};
    };
    const [theirs, yours] = [letter("theirs"), letter("yours")];
    if (theirs) {
      // the slip hangs lower than the string's ends, whatever size the words over the folds are
      say("--hang", Letters.fold(theirs) + Letters.SAG);
    }
    const plan = {
      unit: unit,
      width: width,
      height: Math.ceil(scene.getBoundingClientRect().height / unit - 0.01),
      stacked: !beside,
      theirs: theirs,
      yours: yours,
      slip: box(scene.querySelector(".price-slip")),
      sum: box(scene.querySelector(".price-sum")),
      kind: [...scene.classList].map((name) => /^is-(between|above|shared|apart|none|open|plain)$/.exec(name)).filter(Boolean).map((found) => found[1])[0] || "plain",
    };
    // Two envelopes with no slip end where the longer one's words end, plus its foot. Their boxes are
    // not asked: a browser can give one a few hundredths of a pixel differently after a resize than on
    // a fresh draw, which at half an art pixel is one row more or less
    if (!plan.slip && plan.stacked && theirs && yours) {
      const foot = Math.max(...[...scene.querySelectorAll(".post > p")].map((line) => line.getBoundingClientRect().bottom + parseFloat(getComputedStyle(line.parentElement).paddingBottom)));
      theirs.h = yours.h = Math.floor((foot - from.top) / unit + 0.51) - theirs.y;
    }
    plan.string = Letters.string(plan);
    return plan;
  }

  /**
   * Say whether the line between the two envelopes ends over the string: it is one line or two, and
   * more where a reader's text is larger.
   *
   * :param line: The line's element, with is-over on the half it is in.
   */
  static over(line, scene, unit) {
    const [post, what] = [".post.is-theirs", ".post.is-theirs .post-what"].map((selector) => scene.querySelector(selector));
    if (!post || !scene.querySelector(".post.is-yours")) {
      return false;
    }
    const [box, text] = [post, what].map((node) => node.getBoundingClientRect());
    const at = Letters.fold({y: 0, w: Math.round(box.width / unit), text: {y: Math.round((text.top - box.top) / unit)}});
    return line.getBoundingClientRect().bottom <= box.top + at * unit;
  }

  /**
   * The string: from your letter down to the slip's knot and up to theirs. A price that is your cap,
   * because no step fitted, hangs from your letter and a pin, not from theirs. Without letters to
   * join it hangs from two pins, and with no price each letter keeps its own loose end.
   *
   * :param plan: From plan(), without its string.
   * :return: {from, to, knot, nails}: the first three {x, y}, and the ends that are on a pin; or null
   *   when nothing is strung.
   */
  static string(plan) {
    const {theirs, yours, slip, stacked, kind} = plan;
    if (!slip && kind !== "apart") {
      return null;
    }
    if (!theirs || !yours) {
      const mid = slip.x + Math.floor(slip.w / 2);
      const nails = [{x: mid + 30, y: 3}, {x: mid - 30, y: 3}];
      return {from: nails[0], to: nails[1], knot: {x: mid, y: slip.y + 1}, nails: nails};
    }
    // out from under the envelope's fold; an open sheet has none, and takes its string as high
    const side = (letter) => letter.y + Letters.fold(letter.open ? theirs : letter) + 1;
    // over a slip that hangs under them, through a hole in the middle of each letter's foot
    const foot = (letter) => ({x: letter.x + Math.floor(letter.w / 2), y: letter.y + letter.h - 3});
    const [from, to] = stacked
      ? [foot(yours), foot(theirs)]
      : [{x: yours.x, y: side(yours)}, {x: theirs.x + theirs.w - 1, y: side(theirs)}];
    const knot = slip ? {x: slip.x + Math.floor(slip.w / 2), y: slip.y + 1} : null;
    if (kind === "shared") {
      const nail = stacked ? {x: knot.x - 30, y: slip.y - 9} : {x: Math.floor((theirs.x + theirs.w + slip.x) / 2), y: from.y};
      return {from: from, to: nail, knot: knot, nails: [nail]};
    }
    return {from: from, to: to, knot: knot, nails: []};
  }

  // ------------------------------------------------------------------ the drawing
  /**
   * Draw the picture.
   *
   * :param pen: A canvas context at least as large as the plan, its origin the scene's corner.
   * :param plan: From plan().
   * :param now: What of it is there: {laid: the string on its way, {end, slack}, from your letter to a
   *   point and how many art pixels it hangs between them, or null when none of it is there; sag: how far
   *   the string has come down to its knot, 0 to 1; slip: how many art pixels the slip is above its
   *   place, or null when it has not come; open: the slip still folded up at -1, edge on at 0, open at 1;
   *   ends: how many of the two loose ends are tied, yours first}. All of it when left out.
   */
  static paint(pen, plan, now = {}) {
    const {laid, sag = 1, slip = 0, open = 1, ends = 2} = now;
    for (const letter of [plan.theirs, plan.yours]) {
      if (letter) {
        (letter.open ? Letters.sheet : Letters.envelope)(pen, letter);
      }
    }
    if (plan.stacked && plan.string) {
      // the hole in a letter's foot that its end of the string comes through
      for (const end of [plan.string.from, plan.string.to].filter((one) => !plan.string.nails.includes(one))) {
        Letters.rect(pen, Letters.C.ink, end.x - 1, end.y - 2, 3, 2);
      }
    }
    if (plan.kind === "apart") {
      Letters.ends(pen, plan.string, plan.stacked, ends);
      return;
    }
    if (plan.slip && slip !== null) {
      Letters.slip(pen, {...plan.slip, y: plan.slip.y - slip}, Boolean(plan.string), open, Letters.crease(plan));
    }
    if (plan.string && laid !== null) {
      if (laid) {
        Letters.hang(pen, plan.string.from, laid.end, laid.slack);
      } else {
        Letters.twine(pen, plan.string, sag);
      }
      for (const end of plan.string.nails) {
        Letters.pixels(pen, Letters.PIN, Letters.C.iron, end.x - 3, end.y - 3);
      }
      if (slip !== null) {
        Letters.pixels(pen, Letters.KNOT, Letters.C.twine, plan.string.knot.x - 5, Letters.low(plan.string, sag) - 3);
      }
    }
  }

  /**
   * How far down the slip its fold is, in art pixels: half way, or lower, just under the sum.
   */
  static crease({slip, sum}) {
    return Math.min(slip.h - 2, Math.max(Math.ceil(slip.h / 2), sum ? sum.y + sum.h - slip.y + 1 : 0));
  }

  /**
   * How low the string's middle is, in art pixels: at 0 it runs straight between its ends.
   */
  static low(string, sag) {
    const straight = Math.round((string.from.y + string.to.y) / 2);
    return Math.round(straight + (string.knot.y - straight) * sag);
  }

  static rect(pen, colour, x, y, w, h) {
    if (w > 0 && h > 0) {
      pen.fillStyle = colour;
      pen.fillRect(x, y, w, h);
    }
  }

  /**
   * A picture written as rows of letters, each a colour: a the first of them, b the second.
   */
  static pixels(pen, rows, colours, x, y) {
    rows.forEach((row, dy) => [...row].forEach((key, dx) => {
      const colour = colours["abcdef".indexOf(key)];
      if (colour) {
        Letters.rect(pen, colour, x + dx, y + dy, 1, 1);
      }
    }));
  }

  /**
   * How far the pocket's front comes down to its point: three art pixels across to one down, and
   * flatter in a wider envelope.
   */
  static dip(w) {
    return Math.min(18, Math.floor(w / 6));
  }

  /**
   * Where an envelope's fold is, from its top: the point of the pocket ends just over the words.
   */
  static fold({y, w, text}) {
    return Math.max(8, text.y - y - Letters.dip(w) - 2);
  }

  /**
   * An opened envelope, its flap up behind the note that stands in it. The pocket's front comes down
   * to a point, and the words are written on it under that.
   */
  static envelope(pen, {x, y, w, h, note, text, wax}) {
    const C = Letters.C;
    const half = w / 2;
    const dip = Letters.dip(w);
    const fold = Letters.fold({y, w, text});
    // the flap, lined, its edges in even steps
    const slope = Math.min(4, Math.max(2, Math.round((half - 3) / (fold - 1))));
    for (let r = 0; r < fold; r += 1) {
      const wide = Math.min(half, half - slope * (fold - 1 - r));
      if (wide < 3) {
        continue;
      }
      const left = x + half - wide;
      const top = r === 0 || half - slope * (fold - r) < 3;
      Letters.rect(pen, C.paper, left, y + r, 2 * wide, 1);
      if (!top) {
        Letters.rect(pen, C.shade, left + slope + 2, y + r, 2 * (wide - slope - 2), 1);
      }
      Letters.rect(pen, C.lit, left, y + r, top ? 2 * wide : slope, 1);
      Letters.rect(pen, C.line, left + 2 * wide - (top ? 1 : slope), y + r, top ? 1 : slope, 1);
    }
    // inside, behind the note
    Letters.rect(pen, C.line, x, y + fold, w, dip + 2);
    Letters.rect(pen, C.deep, x, y + fold, w, 1);
    if (note) {
      Letters.note(pen, {x: note.x, y: note.y - 2, w: note.w, h: y + fold + dip + 2 - note.y});
    }
    if (wax) {
      Letters.cover(pen, wax);
    }
    // the pocket's front, its edge lit, a thin line of shade over it
    for (let c = 0; c < half; c += 1) {
      const top = y + fold + Math.floor((c * dip) / half);
      for (const px of [x + c, x + w - 1 - c]) {
        Letters.rect(pen, C.line, px, top - 1, 1, 1);
        Letters.rect(pen, C.lit, px, top, 1, 1);
        Letters.rect(pen, C.paper, px, top + 1, 1, y + h - top - 1);
      }
    }
    // where the pocket's sides are glued, as on the letter of the Settle step (letter.png), where the
    // words leave it room
    for (let c = 0; c < 10 && text.y + text.h < y + h - 8; c += 1) {
      Letters.rect(pen, C.shade, x + 2 + c, y + h - 3 - Math.floor(c * 0.6), 1, 1);
      Letters.rect(pen, C.shade, x + w - 3 - c, y + h - 3 - Math.floor(c * 0.6), 1, 1);
    }
    Letters.rect(pen, C.lit, x, y + fold + 1, 1, h - fold - 1);
    Letters.rect(pen, C.shade, x + w - 1, y + fold + 1, 1, h - fold - 1);
    Letters.rect(pen, C.line, x, y + h - 1, w, 1);
  }

  /**
   * A private number's note, stitched round like the field it was written in.
   */
  static note(pen, {x, y, w, h}) {
    const C = Letters.C;
    Letters.rect(pen, C.lit, x, y, w, h);
    Letters.rect(pen, C.ink, x, y, w, 1);
    Letters.rect(pen, C.ink, x, y, 1, h);
    Letters.rect(pen, C.shade, x + w - 1, y, 1, h);
    for (let c = 2; c < w - 2; c += 1) {
      Letters.rect(pen, c % 4 < 2 ? C.madder : C.shade, x + c, y + 1, 1, 1);
    }
    for (let r = 2; r < h; r += 1) {
      Letters.rect(pen, r % 4 < 2 ? C.madder : C.shade, x + 1, y + r, 1, 1);
      Letters.rect(pen, r % 4 < 2 ? C.madder : C.shade, x + w - 2, y + r, 1, 1);
    }
  }

  /**
   * The dark wax poured over a number: it covers the figures whole and never moves.
   */
  static cover(pen, {x, y, w, h}) {
    const [light, soft, face, dark] = Letters.C.wax;
    // a row higher than it stands over its foot: at some sizes the tops of the word's tall letters
    // reached the rim and the note behind it
    const top = y + Math.round(h * 0.16) - 1;
    const foot = y + h - Math.round(h * 0.16);
    for (let c = 0; c < w; c += 1) {
      const end = Math.min(c, w - 1 - c);
      const a = top + (end === 0 ? 2 : 0) + (end === 1 ? 1 : 0) + ((c * 5) % 17 < 6 ? 1 : 0);
      const b = foot - (end === 0 ? 2 : 0) - (end === 1 ? 1 : 0) + ((c + 3) % 11 < 4 && end > 2 ? 1 : 0) + ((c + 3) % 11 === 1 && end > 2 ? 1 : 0);
      Letters.rect(pen, face, x + c, a, 1, b - a);
      Letters.rect(pen, soft, x + c, a, 1, 1);
      Letters.rect(pen, dark, x + c, b - 2, 1, 2);
      // the glint lies on the rim itself: two rows lower it ran under the tops of "sealed"'s letters,
      // where the word on it fell to 3:1
      if ((c + 4) % 13 < 4 && end > 2) {
        Letters.rect(pen, light, x + c, a, 1, 1);
      }
    }
  }

  /**
   * An open sheet, for what anyone can read.
   */
  static sheet(pen, box) {
    Letters.slip(pen, box, false);
  }

  /**
   * A slip of fresh paper, its top edge torn (after assets/qb/tab.png), a thin line of shade on the
   * paper it lies on. Hung, it has a hole for its string. It can be drawn folded up across its middle,
   * its back to the reader, and falling open.
   *
   * :param open: -1 folded, 0 its lower half edge on, 1 open.
   * :param crease: How far down its fold is.
   */
  static slip(pen, {x, y, w, h: tall}, hung, open = 1, crease = tall) {
    const C = Letters.C;
    const torn = "0011110001110000111001111000".split("").map(Number);
    const h = open < 1 ? crease + Math.max(0, Math.round((tall - crease) * open)) : tall;
    Letters.rect(pen, C.shade, x + 1, y + h, w, 1);
    Letters.rect(pen, C.shade, x + w, y + 2, 1, h - 1);
    for (let c = 0; c < w; c += 1) {
      const top = y + torn[c % torn.length];
      Letters.rect(pen, C.lit, x + c, top, 1, y + h - top);
      Letters.rect(pen, c % 7 < 4 ? C.paper : C.fresh, x + c, top, 1, 1);
    }
    Letters.rect(pen, C.line, x, y + h - 1, w, 1);
    Letters.rect(pen, C.line, x + w - 1, y + 1, 1, h - 1);
    Letters.rect(pen, C.paper, x, y + 1, 1, h - 2);
    if (hung) {
      const mid = x + Math.floor(w / 2);
      Letters.rect(pen, C.ink, mid - 1, y + 4, 3, 2);
    }
    const flap = open < 0 ? Math.round((tall - crease) * -open) : 0;
    if (flap > 0) {
      // the back of its lower half, up over the front
      Letters.rect(pen, C.paper, x, y + h - flap, w, flap);
      Letters.rect(pen, C.lit, x, y + h - flap, w, 1);
      Letters.rect(pen, C.line, x, y + h - flap - 1, w, 1);
      Letters.rect(pen, C.shade, x + w - 1, y + h - flap, 1, flap);
      Letters.rect(pen, C.line, x, y + h - 1, w, 1);
    }
  }

  /**
   * One art pixel's worth of twine, three thick, its strands turning as it goes.
   */
  static strand(pen, x, y, along, steep) {
    const [a, b, c, d] = Letters.C.twine;
    const turn = ((along % 4) + 4) % 4;
    const colours = [turn === 0 ? a : b, turn === 1 ? c : (turn === 3 ? a : b), turn === 2 ? d : c];
    colours.forEach((colour, i) => Letters.rect(pen, colour, steep ? x + i - 1 : x, steep ? y : y + i - 1, 1, 1));
  }

  /**
   * The string, from your letter by the slip's knot to theirs, hanging a little between.
   */
  static twine(pen, string, sag) {
    const {from, to, knot} = string;
    const low = Letters.low(string, sag);
    const points = Letters.path(from, {x: knot.x, y: low}, to);
    const steep = Math.abs(low - from.y) > Math.abs(knot.x - from.x);
    points.forEach(({x, y}, i) => Letters.strand(pen, x, y, i, steep));
  }

  /**
   * The string with nothing on it yet, from one point to another, hanging in one curve between them.
   *
   * :param slack: How far down its middle hangs, in art pixels; a little under 0 as it is pulled tight.
   */
  static hang(pen, from, to, slack) {
    const far = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
    const steep = Math.abs(to.y - from.y) > Math.abs(to.x - from.x);
    for (let i = 0; i <= far; i += 1) {
      const part = i / far;
      Letters.strand(pen, Math.round(from.x + (to.x - from.x) * part), Math.round(from.y + (to.y - from.y) * part + 4 * slack * part * (1 - part)), i, steep);
    }
  }

  /**
   * Every pixel of the way from one end down to the knot and up to the other, one step at a time
   * along its longer side.
   */
  static path(from, knot, to) {
    const leg = (a, b, down) => {
      const far = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
      const steep = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
      return Array.from({length: far}, (_, i) => {
        const part = i / far;
        // the slip pulls it nearly straight: only a little slack
        const bend = steep ? part : (down ? 1 - (1 - part) ** 1.15 : part ** 1.15);
        return {x: Math.round(a.x + (b.x - a.x) * part), y: Math.round(a.y + (b.y - a.y) * bend)};
      });
    };
    return [...leg(from, knot, true), ...leg(knot, to, false), to];
  }

  /**
   * No price: a short loose end at each letter, and nothing between them. Both are as long, whatever
   * the two limits were.
   *
   * :param tied: How many of them are there: yours, then the team's.
   */
  static ends(pen, {from, to}, under, tied = 2) {
    const lean = [0, 0, 1, 1, 1, 2, 2, 2, 2, 1, 1];
    const drop = [0, 0, 1, 1, 2, 3, 4, 5, 7, 8, 10, 11, 13];
    // yours goes off to the left of its letter, the team's to the right
    for (const [end, way] of [[from, -1], [to, 1]].slice(0, tied)) {
      if (under) {
        lean.forEach((x, i) => Letters.strand(pen, end.x - way * x, end.y + i, i, true));
      } else {
        drop.forEach((y, i) => Letters.strand(pen, end.x + way * (1 + i), end.y + y, i, i > 6));
      }
    }
  }

  // ------------------------------------------------------------------ keeping it so
  static shown = null;
  static plotted = null;
  static observer = null;

  /**
   * How much of the picture is there while the settlement is performed (js/deal-moment.js), as
   * paint() takes it, or null for all of it.
   */
  static part = null;

  /**
   * Place the picture on the page and draw it, on its own canvas under the words.
   *
   * :return: The plan, or null when there is no picture to see.
   */
  static now() {
    const scene = Letters.shown;
    Letters.plotted = scene && scene.isConnected ? Letters.plan(scene) : null;
    const plan = Letters.plotted;
    if (!plan) {
      return null;
    }
    let canvas = scene.querySelector(":scope > canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "letters-art";
      canvas.setAttribute("aria-hidden", "true");
      scene.prepend(canvas);
    }
    // a line of shade may lie one art pixel outside the picture's own box
    canvas.width = plan.width + 2;
    canvas.height = plan.height + 2;
    canvas.style.cssText = `width:${canvas.width * plan.unit}px;height:${canvas.height * plan.unit}px`;
    Letters.show(Letters.part);
    return plan;
  }

  /**
   * Draw it again where it stands, all of it or a part.
   *
   * :param part: What paint() takes as now, or null.
   */
  static show(part) {
    Letters.part = part;
    const canvas = Letters.shown && Letters.plotted ? Letters.shown.querySelector(":scope > canvas") : null;
    const pen = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (pen) {
      pen.clearRect(0, 0, canvas.width, canvas.height);
      Letters.paint(pen, Letters.plotted, part || {});
    }
  }

  /**
   * Draw it now and whenever its room or its words' size changes. It is drawn before the page is
   * painted, so no size of window shows the things apart from their words.
   *
   * :param scene: The element from build(), or null.
   */
  static watch(scene) {
    Letters.shown = scene;
    if (Letters.observer) {
      Letters.observer.disconnect();
    }
    if (!scene || typeof ResizeObserver !== "function") {
      return;
    }
    if (!Letters.observer) {
      Letters.observer = new ResizeObserver(() => Letters.now());
      window.addEventListener("boardgrid", () => Letters.now());
      if (document.fonts && typeof document.fonts.addEventListener === "function") {
        document.fonts.addEventListener("loadingdone", () => Letters.now());
      }
    }
    Letters.observer.observe(scene.parentElement);
  }
}
