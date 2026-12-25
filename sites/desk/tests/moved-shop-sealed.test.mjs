// A moved shop's private lowest price (p48): sealed in the person's own browser on Tally
// House's seal page, saved next to member.json, and used by Tally House to settle under the
// public quote when the client's cap needs it. The shop, the host, the seal tool, Tally House
// and its reads are the real ones, over HTTP on this computer; the keys are made in memory.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { cp, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import "./site_harness.mjs";
import { MemberHost } from "./member_host.mjs";
import { movedShop } from "./moved_shop.mjs";
import { SealTool } from "../../arbiter/js/seal-tool.js";
import { createArbiterHandler } from "../../../services/arbiter/server.mjs";
import { MemoryAttemptCounter } from "../../../services/arbiter/src/attempts.js";
import { createGuardedFetch } from "../../../services/arbiter/src/guarded-fetch.mjs";
import { sealingKeyOf } from "../../../services/arbiter/src/keys.js";
import { verifyReceipt } from "../../../services/arbiter/src/verify.js";
import { makeKeys } from "../../../services/arbiter/tests/helpers.mjs";

const ROOT = new URL("../../../", import.meta.url);

/**
 * The design's shop (design/t28/create/lib/sample-shop.json): QA data, not a person.
 */
const SHOP = JSON.parse(await readFile(new URL("design/t28/create/lib/sample-shop.json", ROOT), "utf8")).shop;
const MOVED = await movedShop(SHOP);
process.on("exit", () => rmSync(MOVED.root, {recursive: true, force: true}));

test("end to end: a moved shop's lowest price is sealed from its member.json and settles under its public quote", async (t) => {
  const published = path.join(MOVED.root, "published");
  const folder = path.join(published, "shop");
  await cp(MOVED.folder, folder, {recursive: true});
  const host = new MemberHost(published, {like: "github"});
  const site = `http://127.0.0.1:${await host.listen(0, "127.0.0.1")}/shop/`;
  const keys = await makeKeys();
  const lines = [];
  const server = http.createServer(createArbiterHandler({
    now: () => new Date(),
    fetchJson: createGuardedFetch({allowPrivate: true}),
    keys: keys,
    attempts: new MemoryAttemptCounter({limit: 10, windowMs: 24 * 3600000}),
    callerAttempts: new MemoryAttemptCounter({limit: 30, windowMs: 3600000}),
    issuer: "http://127.0.0.1/",
    log: (line) => lines.push(JSON.stringify(line)),
  }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const recipient = SealTool.recipient;
  t.after(async () => {
    SealTool.recipient = recipient;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await host.close();
  });
  SealTool.recipient = sealingKeyOf(keys.keySet);
  /** Settle the shop's design package (18 hours at $55, $990 in public) under a cap. */
  const settle = async (cap) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/settle`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        scope: [{packageId: "design", size: "standard"}],
        deadline: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
        team: [{site: site, packages: ["design"]}],
        mandate: {budgetCap: {amount: cap, currency: "USD"}, canGive: {}},
      }),
    });
    return {status: response.status, body: await response.json()};
  };

  // As it is moved, the shop has no lowest price: under its public quote there is no deal.
  const open = await settle(900);
  assert.equal(open.status, 200, JSON.stringify(open.body));
  assert.notEqual(open.body.receipt.outcome, "deal");

  // Seal a lowest rate of $44.50 an hour ($801 for 18 hours) from the member.json they moved.
  const read = SealTool.parseOffer(await readFile(path.join(folder, "member.json"), "utf8"));
  assert.deepEqual(read.problems, []);
  const typed = {};
  typed.floor = {hour: "44.50"};
  const made = SealTool.termsFrom(read.offer, typed);
  assert.deepEqual(made.problems, []);
  const sealed = await SealTool.seal(read.offer, made.terms);
  assert.ok(!/44\.5|floor/.test(sealed.text));
  await writeFile(path.join(folder, "sealed-terms.json"), sealed.text);

  const deal = await settle(900);
  assert.equal(deal.status, 200, JSON.stringify(deal.body));
  const receipt = deal.body.receipt;
  assert.equal(receipt.outcome, "deal");
  assert.equal(receipt.members[0].sealedTerms, "used");
  assert.ok(receipt.total.cents <= 90000 && receipt.total.cents >= 80100, String(receipt.total.cents));
  assert.equal((await verifyReceipt(deal.body, keys.keySet)).ok, true);
  // The lowest rate and what it comes to are in no answer and in no log line.
  for (const said of [JSON.stringify(deal.body), JSON.stringify(open.body), lines.join("\n")]) {
    assert.ok(!/44\.5|80100|\$801\b/.test(said), said);
  }

  // A changed shop with the old seal settles with nobody, and the reason says what to do.
  const member = JSON.parse(await readFile(path.join(folder, "member.json"), "utf8"));
  member.rate.amount = 60;
  await writeFile(path.join(folder, "member.json"), `${JSON.stringify(member, null, 2)}\n`);
  const stale = await settle(1500);
  assert.equal(stale.status, 422);
  assert.equal(stale.body.error.code, "sealed-terms-refused");
  assert.match(stale.body.error.message, /member\.json changed after sealing, so they must be sealed again\./);
});
