// A member's own rule that a receipt or a quote gives with a package ("conditions",
// services/arbiter/README.md) is shown with that package, word for word and in quotation marks:
// on the prices read before settling, on the signed sheet, and in the lines the calling
// assistant quotes. A package without one looks as it did.
// Run from the repository root: node --test "sites/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deal, quoteSellers } from "../../../services/arbiter/src/deal.js";
import { ArbiterActions } from "../js/arbiter-actions.js";
import { QuoteView } from "../js/quote-view.js";
import { FakeArbiter, Harness, ROOT, TermSheet } from "./site_harness.mjs";

const AIKO = "http://localhost:8084/";
const RULE = "I write copy in Japanese only.";
const SHOWN = `Condition: “${RULE}”`;
const arbiter = await FakeArbiter.create();
const data = JSON.parse(await readFile(new URL("members/data/aiko.json", ROOT), "utf8"));
arbiter.files.set(`${AIKO}member.json`, data);

/** Every element under one, itself included. */
const all = (node) => (typeof node === "string" ? [] : [node, ...node.children.flatMap(all)]);

/** Ask the real server code for a quote and a signed deal of Aiko's copywriting. */
async function ask(label) {
  const sent = {sellers: [{site: AIKO, items: [{id: "copy", size: "standard", label: label}]}], deadline: null, nonce: "conditions1"};
  const quote = await quoteSellers({sellers: sent.sellers, deadline: null}, arbiter.deps(), {caller: "test"});
  const settled = await deal({format: "guild-arbiter-deal/1", ...sent, mandate: {budgetCap: {amount: 4500, currency: "USD"}}}, arbiter.deps(), {caller: "test"});
  assert.equal(quote.status, 200, JSON.stringify(quote.body));
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal(settled.body.receipt.outcome, "deal");
  return {quote: quote.body, receipt: settled.body.receipt, check: await TermSheet.check(settled.body, sent)};
}

test("a rule the label leaves open is shown with its package before the deal and on the signed sheet", async () => {
  const pinned = TermSheet.pinnedKeys;
  TermSheet.pinnedKeys = arbiter.keys.keySet;
  try {
    const {quote, receipt, check} = await ask("Menu copy");
    assert.equal(check.ok, true, check.text);
    assert.deepEqual(receipt.sellers[0].packages[0].conditions, [RULE]);

    // On the sheet it is inside the package's own line.
    const line = all(TermSheet.element(receipt, check)).find((part) => part.tag === "li" && part.textContent.startsWith("copy (standard)"));
    assert.deepEqual(line.children.map((part) => [part.textContent, part.className]), [[SHOWN, "sheet-condition"]]);

    // Before settling it is the row under the package's.
    const rows = all(QuoteView.element(quote, "heading")).filter((part) => part.tag === "tr").slice(1);
    assert.deepEqual(rows.map((row) => row.children[0].textContent), ["copy", SHOWN]);
    assert.equal(rows[1].children[0].getAttribute("colspan"), "4");

    // The assistant that asked gets it as well, to read and to quote.
    assert.deepEqual(ArbiterActions.sellerSummary(quote.sellers[0]).items[0].conditions, [RULE]);
    const summary = TermSheet.summary(receipt);
    const amount = summary.findIndex((text) => text.includes(receipt.sellers[0].amount.display));
    assert.equal(summary[amount + 1], `${receipt.sellers[0].name}, copy. ${SHOWN}`);
  } finally {
    TermSheet.pinnedKeys = pinned;
  }
});

test("a package whose label settles the rule has no condition anywhere", async () => {
  const {quote, receipt, check} = await ask("Menu copy in Japanese");
  const said = [Harness.text(TermSheet.element(receipt, check)), Harness.text(QuoteView.element(quote, "heading")), ...TermSheet.summary(receipt)].join("\n");
  assert.ok(said.includes("copy (standard)"));
  assert.equal(said.includes("Condition"), false);
  assert.equal(Object.hasOwn(ArbiterActions.sellerSummary(quote.sellers[0]).items[0], "conditions"), false);
});
