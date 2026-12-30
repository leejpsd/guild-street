// The limits and the register: src/limits.mjs and src/register.mjs. The first tests are the sums
// that keep the plan's monthly amounts from running out, whoever sends what.
// Run from the repository root: node --test "services/shops/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import {
  DAY, KEEP_DAYS, MAX_BODY, MAX_LIVE, MEMO_SECONDS, MONTH_DAYS, NEW_PER_NETWORK, OFFLINE_MINUTES, PAGE_SECONDS,
  REMOVE_WRITES, SAVES_PER_DAY, SAVES_PER_NETWORK, SAVE_WRITES, STORE_SECONDS, WRITES_PER_MONTH,
} from "../src/limits.mjs";
import { Register } from "../src/register.mjs";
import { tokenHash } from "../src/shops.mjs";

/**
 * What Vercel's Hobby plan gives in a month (https://vercel.com/docs/vercel-blob/usage-and-pricing
 * and https://vercel.com/docs/plans/hobby, read 2026-12-30).
 */
const PLAN = {advanced: 2000, simple: 10000, bytes: 1e9};

const NOW = Date.parse("2026-12-30T09:00:00Z");
const MINE = tokenHash("mine");
const OTHERS = tokenHash("another's");

/**
 * Save a shop as shops.mjs does: ask, then do it.
 *
 * :param register: The Register.
 * :param name: The shop's name.
 * :param more: {hash, net, nowMs}.
 * :return: What maySave() said.
 */
function save(register, name, more = {}) {
  const ask = {name: name, hash: MINE, net: "one", nowMs: NOW, ...more};
  register.tidy(ask.nowMs);
  const may = register.maySave(ask);
  if (may.ok) {
    register.save(ask);
  }
  return may;
}

/**
 * A name for a number.
 *
 * :param number: The number.
 * :return: The name.
 */
const nameOf = (number) => `shop${number}`;

test("a page taken offline can show no longer than the page says", () => {
  assert.ok(PAGE_SECONDS + STORE_SECONDS + MEMO_SECONDS <= OFFLINE_MINUTES * 60);
});

test("the writes of a month stay inside the plan, even at the most of every limit", () => {
  assert.ok(WRITES_PER_MONTH < PLAN.advanced);
  // Full of shops, what is left for saves, and one read each time the register is changed.
  const saves = Math.floor((WRITES_PER_MONTH - MAX_LIVE * REMOVE_WRITES) / SAVE_WRITES);
  assert.equal(saves, 850);
  // Reads that cost: one never-old read of the register for each change, and at most one for the
  // register and one for the shop after it, when Blob's CDN has no copy.
  const reads = (saves + MAX_LIVE) * 3;
  assert.ok(reads < PLAN.simple / 2, `${reads} reads`);
  assert.ok(MAX_LIVE * MAX_BODY < PLAN.bytes / 100);
});

test("whoever sends whatever, saves and removals together never pass the month's writes", () => {
  // Everyone at once, from as many networks as they like, for 40 days: save whenever it is allowed,
  // and at the end of every day take a third of the shops offline.
  const register = new Register(null);
  let number = 0;
  const byDay = [];
  for (let day = 0; day < 40; day += 1) {
    const nowMs = NOW + day * DAY;
    let refusals = 0;
    while (refusals < 50) {
      number += 1;
      if (!save(register, nameOf(number % 600), {net: `net${number}`, nowMs: nowMs}).ok) {
        refusals += 1;
      }
    }
    assert.ok(register.today.saves <= SAVES_PER_DAY);
    assert.ok(register.live.size <= MAX_LIVE);
    [...register.live.keys()].filter((_, index) => index % 3 === day % 3).forEach((name) => register.remove(name, nowMs));
    byDay.push(register.writes());
    assert.ok(register.writes() + register.live.size * REMOVE_WRITES <= WRITES_PER_MONTH, `day ${day}: ${register.writes()}`);
  }
  assert.ok(Math.max(...byDay) > WRITES_PER_MONTH - 300, "the test never came near the limit");
  // Every shop left can still be taken offline inside it.
  [...register.live.keys()].forEach((name) => register.remove(name, NOW + 39 * DAY));
  assert.ok(register.writes() <= WRITES_PER_MONTH);
});

test("one network can open three shops a day and save twenty times", () => {
  const register = new Register(null);
  for (let number = 0; number < NEW_PER_NETWORK; number += 1) {
    assert.equal(save(register, nameOf(number)).ok, true);
  }
  assert.equal(save(register, "another").code, "network");
  for (let number = NEW_PER_NETWORK; number < SAVES_PER_NETWORK; number += 1) {
    assert.equal(save(register, nameOf(0)).ok, true);
  }
  const over = save(register, nameOf(0));
  assert.deepEqual([over.status, over.code], [429, "network"]);
  assert.equal(save(register, "another", {net: "two"}).ok, true, "another network is not held back");
  assert.equal(save(register, "tomorrow", {nowMs: NOW + DAY}).ok, true, "and the next day it may again");
  assert.deepEqual([...register.today.nets.keys()], ["one"], "yesterday's networks are gone");
});

test("no more shops than there are places", () => {
  const register = new Register(null);
  for (let number = 0; number < MAX_LIVE; number += 1) {
    register.live.set(nameOf(number), [NOW + DAY, MINE]);
  }
  const full = save(register, "onemore", {hash: OTHERS});
  assert.deepEqual([full.status, full.code], [503, "full"]);
  assert.equal(save(register, nameOf(5)).ok, true, "one that is online can still be saved");
  register.remove(nameOf(7), NOW);
  assert.equal(save(register, "onemore", {hash: OTHERS}).ok, true);
});

test("a name is its maker's until its time is over", () => {
  const register = new Register(null);
  assert.deepEqual(save(register, "noor"), {ok: true, isNew: true});
  assert.equal(save(register, "noor", {hash: OTHERS, net: "two"}).code, "taken");
  assert.deepEqual(save(register, "noor"), {ok: true, isNew: false});
  assert.equal(register.shop("noor", NOW).expiresAt, NOW + KEEP_DAYS * DAY);
  // A later save moves the end.
  assert.equal(save(register, "noor", {nowMs: NOW + 10 * DAY}).ok, true);
  const end = NOW + (10 + KEEP_DAYS) * DAY;
  assert.notEqual(register.shop("noor", end - 1), null);
  assert.equal(register.shop("noor", end), null);
  assert.deepEqual(register.tidy(end), ["noor"]);
  assert.equal(save(register, "noor", {hash: OTHERS, nowMs: end}).ok, true);
});

test("closed stops every save; taken down keeps the name from its maker too", () => {
  const register = new Register(null);
  save(register, "noor");
  register.closed = true;
  assert.equal(save(register, "noor").code, "closed");
  assert.equal(save(register, "another").code, "closed");
  register.closed = false;
  register.remove("noor", NOW, true);
  assert.equal(save(register, "noor").code, "taken");
  assert.equal(save(register, "noor", {nowMs: NOW + KEEP_DAYS * DAY}).ok, true);
});

test("the register's text is read back as it was, and nothing else is taken for one", () => {
  const register = new Register(null);
  save(register, "noor");
  save(register, "constructor", {net: "two"});
  register.remove("gone", NOW, true);
  const again = Register.read(register.text());
  assert.equal(again.text(), register.text());
  assert.notEqual(again.shop("constructor", NOW), null);
  assert.equal(Register.read(null).shop("constructor", NOW), null);
  for (const text of ["", "null and void", "[]", "{}", "{\"v\":2}", register.text().replace("\"closed\":false,", ""), register.text().replace(MINE, "short"), register.text().replace("\"noor\"", "\"../noor\"")]) {
    assert.throws(() => Register.read(text), undefined, text);
  }
});

test("days that left the month no longer count", () => {
  const register = new Register(null);
  register.spend(100, NOW);
  register.tidy(NOW + (MONTH_DAYS - 1) * DAY);
  assert.equal(register.writes(), 100);
  register.tidy(NOW + MONTH_DAYS * DAY);
  assert.equal(register.writes(), 0);
});
