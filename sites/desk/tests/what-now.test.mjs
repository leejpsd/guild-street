// What the page tells a first-time visitor, once and where the eye already is (12/24):
// - the recorded run's status is said in one place, the band and its fold, and no step says it
//   again; every fact a step used to say is still in the band, in the fold, or in the step's
//   own words;
// - a shop just opened says what a job does with it and offers one, and on every later visit a
//   plank under its sign offers it again, one press from the job.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { App, PAGE_HTML } from "./site_harness.mjs";
import { LotControl } from "../js/lot-control.js";
import { layoutFor } from "../street/layout.js";
import { yoursHouse } from "../street/lot.js";
import { keepBox, signBox, SIGN_MARGIN } from "../street/scale.js";
import { StreetPanel } from "../js/street-panel.js";
import { MEMBERS } from "../js/directory-data.js";
import { dayWords, RECORDED, RECORDING } from "./recording.mjs";

const { RecordedRun } = await import("../js/recorded-run.js");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the band says the recorded run's three facts once: a recording, its day, what is live", () => {
  const live = {deal: /member sites and Tally House answered live, just now/, "other-request": /Tally House signed this sheet for another request/, unverified: /this sheet is not verified as from Tally House/};
  for (const outcome of [null, "deal", "no-deal", "unverified", "other-request"]) {
    const band = RecordedRun.whatText(RECORDING, outcome);
    for (const fact of [/words were recorded on/, new RegExp(dayWords(RECORDED.day)), outcome === null ? /member sites and Tally House answer live, today/ : live[outcome] || live.deal]) {
      assert.equal((band.match(new RegExp(fact, "g")) || []).length, 1, `${fact} in "${band}"`);
    }
    // one sentence, short enough for two lines on a 390 px phone
    assert.match(band, /^[^.\n]+\.$/);
    assert.ok(band.length <= 110, `${band.length} characters`);
  }
});

test("on a wide window the band is one row, no higher than Next step, so the agreement under it is seen down to its signature at 1536x864; a phone's note takes \"Unverified sheet\" on two lines", () => {
  const css = read("../board-world.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const two = css.indexOf(".replay.is-folded .replay-what { grid-column: 1 / 4; grid-row: 2; margin:");
  const wide = css.search(/@media \(min-width: 1340px\) \{\s*html \{ --replay-band: 77px; \}/);
  assert.ok(two > 0 && wide > two, "The one-row rule is missing or comes before the rule it changes.");
  const row = css.slice(wide, css.indexOf("\n}\n", wide));
  // the sentence on two short lines under the title; what is pressed beside both
  assert.match(row, /\.replay-what \{ grid-column: 1 \/ 3; grid-row: 2;[^}]*max-width: 21rem;/);
  assert.match(row, /:is\(\.replay-next-what, \.replay-next, \.replay-own\) \{ grid-row: 1 \/ 3;/);
  // that it was recorded is there all the while the settlement is performed (js/deal-moment.js)
  assert.doesNotMatch(css, /\.(hold-|is-acting)[^{]*(replay|result-recorded)[^{]*\{/);
  // narrower, "Use your own AI" stands on the sentence's row, so it keeps to its own columns
  assert.match(css, /@media \(min-width: 760px\) and \(max-width: 1339px\) \{[^@]*\.replay-own \{ grid-column: 4; grid-row: 2;/);
  const phone = css.slice(css.indexOf("repeat(6, round(down, calc((100% - 10 * var(--u)) / 6), var(--u)))"));
  assert.match(phone.slice(0, phone.indexOf("\n}\n")), /\[aria-current="step"\] \.step-name \{[^}]*white-space: normal;/);
});

test("no step repeats the band, and no fact a step used to say is lost", () => {
  const steps = [read("../js/board.js"), read("../js/settle-step.js"), PAGE_HTML].join("\n");
  for (const gone of [
    "These are the recording's sentences",
    "Their agent was sent, in the recording",
    "in the recording, each replayed word for word",
    "Their dates count from the day of the recording",
    "Dates as recorded, counted from",
    "Tally House dated this sheet from today",
    "Replayed here word for word",
    "In this recorded run nothing goes to their agents",
  ]) {
    assert.ok(!steps.includes(gone), `A step still says "${gone}".`);
  }
  // where each fact is now
  const fold = RecordedRun.howText(RECORDING);
  for (const fact of [
    `One real run on ${dayWords(RECORDED.day)}`,                                 // when the sentences were sent
    "answered the sentence shown at Members",                                    // whose sentences they are
    "replayed here word for word",                                               // the answers are unchanged
    `${dayWords(RECORDED.due)}: that date is in the sentences its members were asked`, // the recording's due date
    "The deadline on this page is the same 28 days from today",                  // and this page's
    "The answers' and the teams' dates count from the recording's day",          // the dates on Answers, Teams, Settle
    "Tally House dates its sheet from today",                                    // the dates on the agreement
    `on ${RECORDING.model}`,                                                     // the model
  ]) {
    assert.ok(fold.includes(fact), `The fold lost "${fact}": ${fold}`);
  }
  // what a step alone knows stays in the step: what the button does, before it is pressed
  assert.match(App.REPLAY_ASK_NOTE, /^This sends nothing to their agents\./);
  assert.match(App.REPLAY_ASK_NOTE, /to this exact sentence, then reads their site now to check it\.$/);
});

test("a shop just built: the card says what a job does with it, and offers one", () => {
  const lot = new LotControl({askable: true, still: () => true});
  assert.equal(lot.nextView(), null, "The empty lot has a next step for a shop that is not there.");
  assert.deepEqual(lot.startReturn({name: "Noor Haddad"}), ["finish", "note"]);
  const card = lot.cardView();
  assert.deepEqual([card.how, card.job], [true, "Put your shop on a job"]);
  assert.ok(PAGE_HTML.includes(`<p class="lot-card-line" id="lot-card-how" hidden>${LotControl.WORDS.how}</p>`));
  // the card has the button, so the plank waits; closed, the plank takes over
  assert.equal(lot.nextView(), null);
  lot.closeCard();
  assert.equal(lot.nextView(), "Put your shop on a job");
});

test("a later visit: the plank is under the sign from the start, and never twice", () => {
  const lot = new LotControl({shop: {name: "Noor Haddad"}, askable: true});
  assert.equal(lot.nextView(), "Put your shop on a job");
  // pointing at the house: the card explains, the plank keeps the button
  lot.enter("mouse", 0);
  assert.deepEqual([lot.cardView().how, lot.cardView().job, lot.nextView()], [true, null, "Put your shop on a job"]);
  // pressed: the card is pinned and has the button, the plank goes
  lot.clickSign();
  assert.deepEqual([lot.cardView().job, lot.nextView()], ["Put your shop on a job", null]);
  // no AI model: the same place shows the shop on the board, and the card does not say it can be asked
  lot.closeCard();
  lot.recorded = true;
  assert.equal(lot.nextView(), "See your shop on the board");
  lot.clickSign();
  assert.deepEqual([lot.cardView().how, lot.cardView().recorded], [false, true]);
  // a browser that can't run the shop's agent offers nothing it can't do; nor does an empty lot
  lot.closeCard();
  lot.askable = false;
  assert.equal(lot.nextView(), null);
  lot.askable = true;
  lot.setShop(null);
  assert.equal(lot.nextView(), null);
});

test("the plank is one real button after the sign and its card, and does what the card's button does", () => {
  assert.ok(PAGE_HTML.includes('<button class="wood lot-next" id="lot-next" type="button" hidden>Put your shop on a job</button>'));
  const lot = read("../street/lot.js");
  assert.match(lot, /this\.el\.next\?\.addEventListener\('click', \(\) => \{ c\.closeCard\(\); this\.changed\(\); this\.job\?\.\(this\.el\.next\); \}\);/);
  assert.ok(lot.includes("box.after(...[this.el.tip, this.el.go, this.el.card, this.el.next].filter(Boolean));"));
  assert.match(read("../street/street.css"), /#street \.wood\.ask-gm, #street \.wood\.lot-next \{[^}]*min-height: 28px;[^}]*max\(13px,/);
});

test("on a wide street the built shop's sign stands clear below the next shop's address", () => {
  const wide = layoutFor("wide", StreetPanel.shops(MEMBERS));
  const sign = wide.signs.find((entry) => entry.handle === "lot");
  const [x, y] = wide.lot.signBuilt;
  // the world's y runs down the screen with x + y: ten art pixels or so further down, no sideways step
  assert.ok(x + y > sign.x + sign.y);
  assert.ok(Math.abs((x - y) - (sign.x - sign.y)) < 1e-6);
  assert.equal(layoutFor("tall", StreetPanel.shops(MEMBERS)).lot.signBuilt, null);
});

test("p44: on a wide street your built house stands clear of the next shop's sign, and the lot's board stays in a 1280 window", () => {
  const wide = layoutFor("wide", StreetPanel.shops(MEMBERS));
  const across = (x, y) => (x - y) * 16;   // world.js projector(): art pixels across the picture
  const aiko = wide.houses.find((house) => house.id === "aiko");
  // Her board hangs 4 art pixels past her corner post and is 89 wide with "aiko.guildstreet.site"
  // on its brass (measured in the browser: 178 CSS px at 2 CSS px an art pixel).
  const signRight = across(aiko.x + aiko.w, aiko.y) + 4 + 89;
  const yours = yoursHouse(wide.lot);
  const wallLeft = across(yours.x, yours.y + yours.d);
  assert.ok(signRight <= wallLeft, `her sign ends at ${signRight}, your wall begins at ${wallLeft}`);
  const keep = keepBox(wide), sign = signBox(wide);
  assert.ok(sign[1] + SIGN_MARGIN - keep[0] <= 640 - 8, "the lot's board would leave a 1280 window");
});
