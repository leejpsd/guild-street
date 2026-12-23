// A seller's offer.json and private terms (src/offer-data.js): every rule of
// planning/arbiter-service-design.md, sections 2.1 and 2.2, with messages that name fields
// and never values; and the files pages run as they are have no imports.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  checkOffer,
  checkOfferTerms,
  isOfferDate,
  OFFER_CONCESSIONS,
  OFFER_MAX_DISCOUNT_PCT,
  OFFER_MAX_TOTAL_DISCOUNT_PCT,
  OFFER_TERM_IDS,
  sealablePart,
} from "../src/offer-data.js";
import { CONCESSIONS, MAX_DISCOUNT_PCT as MEMBER_MAX_DISCOUNT, MAX_TOTAL_DISCOUNT_PCT as MEMBER_MAX_TOTAL } from "../src/private-terms.js";
import { CONCESSION_FIELDS, MAX_DISCOUNT_PCT, MAX_TOTAL_DISCOUNT_PCT, MEMBER_CONCESSION_TERMS, TERM_IDS } from "../src/terms.js";
import { SharedTables } from "../../../tools/gen-shared.mjs";
import { sampleSeller } from "./helpers.mjs";

test("the sample offers and their terms are valid", async () => {
  for (const name of ["harbor-inn", "lantern-walks"]) {
    const {offer, terms} = await sampleSeller(name);
    assert.deepEqual(checkOffer(offer), [], name);
    assert.deepEqual(checkOfferTerms(terms, offer), [], name);
    assert.deepEqual(sealablePart(Object.assign({sealSecret: "x".repeat(43)}, terms)), {handle: terms.handle, floor: terms.floor, concessions: terms.concessions});
  }
});

test("every rule of offer.json, each named by its field and never by its value", async () => {
  const {offer} = await sampleSeller("harbor-inn");
  const change = (edit) => {
    const copy = structuredClone(offer);
    edit(copy);
    return checkOffer(copy);
  };
  const cases = [
    [(o) => { o.format = "guild-arbiter-offer/2"; }, "\"format\" must be \"guild-arbiter-offer/1\"."],
    [(o) => { o.id = "Harbor"; }, "\"id\" must be 2 to 30 lowercase letters, digits and \"-\", starting with a letter."],
    [(o) => { o.id = "h"; }, "\"id\" must be 2 to 30 lowercase letters, digits and \"-\", starting with a letter."],
    [(o) => { o.id = "9inn"; }, "\"id\" must be 2 to 30 lowercase letters, digits and \"-\", starting with a letter."],
    [(o) => { o.name = "Two\nlines"; }, "\"name\" must be text of 1 to 80 characters on one line."],
    [(o) => { o.name = "x".repeat(81); }, "\"name\" must be text of 1 to 80 characters on one line."],
    [(o) => { o.sample = "yes"; }, "\"sample\" must be true or false."],
    [(o) => { delete o.sample; }, "\"sample\" must be true or false."],
    [(o) => { o.page = "http://harbor-inn.example/"; }, "\"page\" must be an https address of at most 200 characters."],
    [(o) => { o.page = "https://user:pw@harbor-inn.example/"; }, "\"page\" must be an https address of at most 200 characters."],
    [(o) => { o.currency = "eur"; }, "\"currency\" must be an ISO 4217 code, such as \"EUR\"."],
    [(o) => { o.timezone = "Mars/Olympus"; }, "\"timezone\" must be an IANA time zone, such as \"Europe/Lisbon\"."],
    [(o) => { o.validUntil = "2027-02-30"; }, "\"validUntil\" must be a date, YYYY-MM-DD."],
    [(o) => { o.items = []; }, "\"items\" must list 1 to 20 items."],
    [(o) => { o.items = Array.from({length: 21}, (_, n) => ({id: `i${"x".repeat(n)}`, label: "Thing", price: 1})); }, "\"items\" must list 1 to 20 items."],
    [(o) => { o.items[1].id = "room-night"; }, "\"items[1].id\" repeats another item's id."],
    [(o) => { o.items[0].id = "Room"; }, "\"items[0].id\" must be 1 to 40 lowercase letters, digits and \"-\", starting with a letter."],
    [(o) => { o.items[0].label = "Room for €120"; }, "\"items[0].label\" must be 1 to 60 characters on one line, with no currency sign."],
    [(o) => { o.items[0].label = "x".repeat(61); }, "\"items[0].label\" must be 1 to 60 characters on one line, with no currency sign."],
    [(o) => { o.items[0].price = 0; }, "\"items[0].price\" must be a positive amount of at most 1000000, with at most two decimals."],
    [(o) => { o.items[0].price = 120.001; }, "\"items[0].price\" must be a positive amount of at most 1000000, with at most two decimals."],
    [(o) => { o.items[0].price = 1000000.01; }, "\"items[0].price\" must be a positive amount of at most 1000000, with at most two decimals."],
    [(o) => { o.items[0].maxQuantity = 100; }, "\"items[0].maxQuantity\" must be a whole number from 1 to 99."],
    [(o) => { o.items[0].readyInDays = 366; }, "\"items[0].readyInDays\" must be a whole number from 0 to 365."],
    [(o) => { o.terms = ["upfront", "upfront"]; }, "\"terms\" must list terms from deadline, upfront, revisions, portfolio, nonRefundable, once each."],
    [(o) => { o.terms = ["express"]; }, "\"terms\" must list terms from deadline, upfront, revisions, portfolio, nonRefundable, once each."],
    [(o) => { o.terms = ["deadline"]; }, "\"terms\" may list \"deadline\" only when an item gives \"readyInDays\"."],
  ];
  for (const [edit, message] of cases) {
    assert.deepEqual(change(edit), [message], edit.toString());
  }
  // Digits are allowed in a label ("two nights"); "deadline" is allowed once an item is dated.
  assert.deepEqual(change((o) => { o.items[0].label = "Room, 2 nights"; }), []);
  assert.deepEqual(change((o) => { o.items[0].readyInDays = 0; o.terms = ["deadline"]; }), []);
  assert.deepEqual(checkOffer([]), ["offer.json must hold one JSON object."]);
  assert.equal(isOfferDate("2028-02-29"), true);
  assert.equal(isOfferDate("2027-02-29"), false);
});

test("every rule of the private terms, each named by its field and never by its value", async () => {
  const {offer, terms} = await sampleSeller("harbor-inn");
  const change = (edit, options) => {
    const copy = structuredClone(terms);
    edit(copy);
    return checkOfferTerms(copy, offer, options);
  };
  const cases = [
    [(p) => { p.handle = "lantern-walks"; }, "\"handle\" must be the offer's id."],
    [(p) => { p.extra = 1; }, "unknown field \"extra\"."],
    [(p) => { p.sealSecret = "x".repeat(43); }, "unknown field \"sealSecret\"."],
    [(p) => { p.floor = [104]; }, "\"floor\" must be an object from item id to the lowest unit price."],
    [(p) => { p.floor.suite = 300; }, "\"floor.suite\" is not an item of the offer."],
    [(p) => { p.floor["room-night"] = 104.005; }, "\"floor.room-night\" must be a positive amount of at most 1000000, with at most two decimals."],
    [(p) => { p.floor["room-night"] = -1; }, "\"floor.room-night\" must be a positive amount of at most 1000000, with at most two decimals."],
    [(p) => { p.concessions = []; }, "\"concessions\" must be an object."],
    [(p) => { p.concessions.express = {discountPct: 5}; }, "\"concessions.express\" is not a term. Use deadline, upfront, revisions, portfolio, nonRefundable."],
    [(p) => { p.concessions.revisions = {discountPct: 5}; }, "\"concessions.revisions\" is for a term the offer does not list in \"terms\"."],
    [(p) => { p.concessions.upfront = 4; }, "\"concessions.upfront\" must be an object."],
    [(p) => { p.concessions.upfront.minDays = 3; }, "\"concessions.upfront\" has an unknown field \"minDays\"."],
    [(p) => { p.concessions.upfront.minPct = 0; }, "\"concessions.upfront.minPct\" must be a whole number from 1 to 100."],
    [(p) => { delete p.concessions.upfront.minPct; }, "\"concessions.upfront.minPct\" must be a whole number from 1 to 100."],
    [(p) => { p.concessions.nonRefundable.discountPct = 51; }, "\"concessions.nonRefundable.discountPct\" must be a whole number from 1 to 50."],
    [(p) => { p.concessions.nonRefundable.discountPct = 2.5; }, "\"concessions.nonRefundable.discountPct\" must be a whole number from 1 to 50."],
    [(p) => { p.concessions.upfront.discountPct = 50; p.concessions.nonRefundable.discountPct = 41; }, "the discounts must add up to at most 90%."],
  ];
  for (const [edit, message] of cases) {
    const problems = change(edit);
    assert.deepEqual(problems, [message], edit.toString());
  }
  // A floor above the public price is allowed: it counts as the public price.
  assert.deepEqual(change((p) => { p.floor["room-night"] = 150; }), []);
  // An item with no floor has none below its public price; no concessions at all is fine.
  assert.deepEqual(change((p) => { p.floor = {}; p.concessions = {}; }), []);
  assert.deepEqual(change((p) => { delete p.floor; delete p.concessions; }), []);
  // A private file may carry a sealSecret for repeatable sealing; the arbiter never takes one.
  assert.deepEqual(change((p) => { p.sealSecret = "x".repeat(43); }, {sealSecret: "allowed"}), []);
  assert.deepEqual(change((p) => { p.sealSecret = "short"; }, {sealSecret: "allowed"}), ["\"sealSecret\" must be 32 random bytes as base64url (43 characters)."]);
  // A deadline concession needs "deadline" in the offer's terms, which needs a dated item.
  const dated = structuredClone(offer);
  dated.items[0].readyInDays = 3;
  dated.terms = ["deadline", "upfront", "nonRefundable"];
  const withDeadline = Object.assign(structuredClone(terms), {concessions: Object.assign({deadline: {minDays: 7, discountPct: 5}}, terms.concessions)});
  assert.deepEqual(checkOfferTerms(withDeadline, dated), []);
  withDeadline.concessions.deadline.minDays = 91;
  assert.deepEqual(checkOfferTerms(withDeadline, dated), ["\"concessions.deadline.minDays\" must be a whole number from 1 to 90."]);
  // No message holds a value from the terms.
  const all = cases.map(([edit]) => change(edit)).flat().join(" ");
  assert.doesNotMatch(all, /104|300|\b12\b|0\.005|\b51\b|\b41\b/);
});

test("offer-data.js repeats the vocabulary of terms.js, which matches the members' concessions", () => {
  assert.deepEqual(OFFER_TERM_IDS, TERM_IDS);
  assert.deepEqual(OFFER_CONCESSIONS, CONCESSION_FIELDS);
  assert.equal(OFFER_MAX_DISCOUNT_PCT, MAX_DISCOUNT_PCT);
  assert.equal(OFFER_MAX_TOTAL_DISCOUNT_PCT, MAX_TOTAL_DISCOUNT_PCT);
  assert.equal(MEMBER_MAX_DISCOUNT, MAX_DISCOUNT_PCT);
  assert.equal(MEMBER_MAX_TOTAL, MAX_TOTAL_DISCOUNT_PCT);
  // A member's concession field is the same concession as the term it maps to.
  for (const [field, id] of Object.entries(MEMBER_CONCESSION_TERMS)) {
    assert.deepEqual(CONCESSIONS[field], CONCESSION_FIELDS[id], field);
  }
});

test("the files pages run as they are have no imports: offer-data.js, terms.js and verify.js", async () => {
  for (const name of ["offer-data.js", "terms.js", "verify.js"]) {
    const text = await readFile(new URL(`../src/${name}`, import.meta.url), "utf8");
    assert.equal(SharedTables.hasImports(text), false, name);
  }
});
