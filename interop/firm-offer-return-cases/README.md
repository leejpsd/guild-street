# Return cases for Firm Offer

From Guild Street, 25 December 2026. Repository kovalov/firm-offer, commit `11e09852cf4eb725c34d50d1e44cd2b7e316fb52` (2026-12-24T18:11:31Z).

**Read, not run.** An AI coding agent did the reading. We read the files as text and executed none of Firm Offer's code, so every result below is a prediction. Nothing was sent to the live sites, the ledger or the model proxy.

## What Firm Offer found

From its maker's replies of 2026-12-25 in
[discussion #357](https://github.com/cognizant-ai-labs/agentic-web/discussions/357), where he ran or
read each of the 14 cases against his own code:

- All 14 predictions were right. For FO-08 the check still confirms the offer as predicted; the
  ledger half no longer holds at his newer commit `8ecdcdd`, where the ledger refuses it.
- FO-01, FO-02, FO-03, FO-05 and FO-14 are fixed and live since his commit `f7d46a9`. The other
  nine were not fixed yet when he wrote. The predictions below describe the code before those
  fixes.
- He named the parts he only read and did not run: part of FO-10 and part of FO-13.
- Three more cases are security-sensitive and went through his private reporting. They are not
  in this folder.

## Your three claims

**1. Changed or signed by another key, never "Confirmed": held.** We could not break it by reading. We tried, and each ended in "Not confirmed" or in the same signed value:

- **Another way to write it:** other key order, spaces, `189e2` or `18900.0` (the same number, so the signature is right and the page shows the signed price), a field twice in the JSON (the last one counts for the check and for the display), a `__proto__` key, composed against decomposed letters, a lone surrogate, a number too large for JSON.
- **The signature text:** padding, spaces, standard base64, other spare bits in the last character, 63 or 65 bytes.
- **The key:** a key inside the envelope, a second key with the same `kid`, another key type, a key file behind a redirect, the `kid` of another shop. There is no `alg` field to confuse.
- **A real offer in the wrong place:** of another shop, for another code, another city, from an earlier message, from another set of options.
- **The page:** no error, timeout, missing key or late result of an earlier message leads to "Confirmed". The state starts as not confirmed, and the page uses the copy that was parsed from the signed text.

What stands beside the word is weaker: FO-04, FO-05, FO-09, FO-11, FO-14, and FO-08 for the date.

**2. The ledger.** *Records only with a valid signature of the named shop: held.* The Worker stores the checked copy, the key comes from the origin in the statement or from your stored copy, and two requests at once give one record and one `duplicate`, because the promise and its chain entry are one transaction. An answer of another shop or for another code sets nothing.

*The script finds a change in each entry that a saved checkpoint covers: held as you wrote it.* A changed, dropped, moved or repeated entry and a chain cut under the size of the checkpoint all fail. Every network error and bad status we followed ends with code 1. A checkpoint of size 0 covers nothing and passes against any chain. But "OK" says more than that: FO-03, FO-06, FO-07. And what an entry holds is not what the README says: FO-02.

**3. "Maximum price" and "Needed by" do not go to a shop or a model: held.** We followed both values from the form. They go into `engine.slyData`, into the ranking and into the page itself (the date stands in the heading), and nowhere else:

- No agent of the page has an `allow` rule, so the runtime gives a partner network an empty object. `check_offers` reads no private keys. Reserve sends `slyData: {}`.
- The message text has only product and city, in both rounds. `check_offers` returns the state, and a reason only for an unconfirmed row, so "over your maximum price" does not reach the model.
- They are not in the address, `localStorage` or `sessionStorage`. The history of the chat keeps the model's own answer, not the summary that names a limit. A message typed in the chat deletes both.

One idea inside your stated limit: "Sonar SX-200 137" passes the pattern check also when the field "Maximum price" holds 137. The page knows the value, so it could compare the text with the two fields exactly.

## How to use them

Line numbers are for this commit. `<now>` and the other values in angle brackets are for your test to fill in. Statements are the signed part only: sign them with `signStatement` and the key of a test shop. The names of helpers are from your own tests. Each fix comes with the side effect we expect from it, because advice we gave to another entry had some.

We left out what your README, OFFER.md or tests already state: the pattern list for limits in free text, false delivery days, a ledger changed before the first saved checkpoint, the demo records, two offers with one code, and general words such as "headphones" that match every item.

## The cases, best first

| Case | What happens | Kind |
|---|---|---|
| FO-01 | A second chat message that asks no shop is never checked by the guard | unchecked text shown |
| FO-02 | Extra fields inside `item` and `price` go into the public ledger for good, a city included | privacy, statement in the docs not true |
| FO-03 | verify-ledger.mjs says "OK: 6 entries" when the signed checkpoint covers only 5 | says more than was checked |
| FO-04 | A row that says "Not confirmed" can still be recorded as a promise, and the model hears "confirmed" | two states for one offer |
| FO-05 | "Halo H3+" gets a Confirmed offer for "Halo H3", and the row does not name the item | wrong match |
| FO-06 | The script accepts a `kept` after a final `broken` | missing check |
| FO-07 | A changed `outcome_source` in the ledger's answer is not found | missing check |
| FO-08 | An offer that promises delivery before it was signed is Confirmed and passes every deadline | impossible value accepted |
| FO-09 | After the shop's signed refusal the row still says "Confirmed" | word says more than is true now |
| FO-10 | "Reserved" is shown on the shop's unsigned word, also against its own signed refusal | unsigned value shown |
| FO-11 | The check page keeps "Confirmed" after the offer ended | stale state |
| FO-12 | A very large maximum price silently switches off the deadline | limit lost |
| FO-13 | An offer over 8 KB is Confirmed and "ready", but the ledger refuses it | limit not written down |
| FO-14 | "Nova Pro" gets a Confirmed offer for "Nova Pro Max" | wrong match |

### FO-01. A second chat message that asks no shop is never checked by the guard

- **Kind:** unchecked text shown. **Confidence:** Certain that the guard is skipped. How often the real model writes a number there is not known.
- **Claim:** Beside claim 1: the page never shows a price or a delivery date that the shop did not sign (tests/e2e/unsigned-numbers.spec.js:1)

Input:

```json
{
 "message 1": "Try it in 60 seconds, allow the three shops",
 "message 2, typed in the chat": "Thanks. Which price did Volta Audio give?",
 "model's answer to message 2, no tool call": "Volta Audio sells it for €99 and delivers on 3 January. Corner Gadget is confirmed too."
}
```

**How:** End-to-end with the stub model: for the second message return this text instead of "You are welcome." (tests/e2e/stub-model.js:162).

**Today:** The chat bubble keeps the text, €99 and all, under a table that says €189.00. It has no data-guarded attribute. The table and the text under it do not change.

**After a fix:** The bubble shows no price, date or shop state that the table does not have.

Decided by:

- sites/compare/src/app.js:413-416: when the message asked no shop there are no rows, and the function returns before explain(answer) at 426
- sites/compare/src/app.js:306-320: explain() is the only place that calls the guard on an answer
- vendor/agentic-web/skills/agentify-website/runtime/engine.js:644: the history keeps the model's raw answer, also when the page replaced the bubble. So the model still reads a refused €99 in message 2

**Why it matters:** A follow-up question is the most natural next step for a buyer. The number that the guard refused in the first answer can come back in the second one. With the rogue demo on, the same path can carry "confirmed at €1". The table stays right: this does not break claim 1.

**Possible fix:** Run the guard on every answer of the main agent, with the rows that the table shows now. After a replacement, put the checked text into the last assistant entry of engine.history too. **Side effect:** The summary of the table is an odd answer to "thank you" or to a question that has nothing to do with the offers, so use one neutral sentence there. With no table yet, guardExplanation(text, []) also refuses "I ask 3 shops", because 3 is more than 0 rows.

### FO-02. Extra fields inside `item` and `price` go into the public ledger for good, a city included

- **Kind:** privacy, statement in the docs not true. **Confidence:** Certain.
- **Claim:** Beside claim 2: "An entry has only public data: no offer code, no signature and no city" (README.md:210)

Input:

```json
{
 "statement": {
  "v": 1,
  "kind": "offer",
  "ref": "7KQ2MXRA",
  "shop": "<shop origin>",
  "item": {
   "id": "sx-200",
   "title": "Sonar SX-200",
   "deliver_to": "Kyiv",
   "buyer_note": "for Ivan, 3rd floor"
  },
  "price": {
   "amount_minor": 18900,
   "currency": "EUR",
   "quoted_for": "customer 4711"
  },
  "city": "Kyiv",
  "delivery_date": "<3 days from now>",
  "issued_at": "<now>",
  "expires_at": "<now + 30 min>",
  "alternative": null
 }
}
```

**How:** Sign it with signStatement and send it as POST /ledger/promises to a local Worker, as in tests/http/ledger.test.js. Then read GET /ledger/entries.

**Today:** 201. The chain entry has item.deliver_to, item.buyer_note and price.quoted_for in full. GET /ledger/promises and the MCP tool get_shop_promises give them too. verify-ledger.mjs says OK.

**After a fix:** 201, and the entry has only item.id, item.title, price.amount_minor and price.currency.

Decided by:

- worker/src/ledger.js:93 and 298: STORED_FIELDS filters the top level only, and copies item and price whole
- shared/offer.js:67-68 and 150-154: the shape check needs id, title, amount and currency, and lets other keys through
- worker/src/ledger-chain-store.js:45-46: the entry takes statement.item and statement.price as they are

**Why it matters:** OFFER.md:41 says a shop MAY add fields and the ledger does not keep them, and the record dialog tells the buyer that the ledger does not keep the city (index.html:142). An honest shop that adds a field in the wrong place publishes it in a hash chain, where nobody can delete it without breaking the chain. Your test "signed fields outside the contract are not stored" covers the top level only. MCP verify_offer has the same gap (worker/src/mcp.js:143-144 and 348).

**Possible fix:** Build item and price again from their named keys before the store, and in verify_offer. **Side effect:** signed_sha256 is the hash of the stored statement, so a shop that compares it must drop the same inner fields: say so in OFFER.md. Do not refuse such offers in verifyEnvelope, because OFFER.md allows extra fields. Entries that are already in the chain cannot be cleaned.

### FO-03. verify-ledger.mjs says "OK: 6 entries" when the signed checkpoint covers only 5

- **Kind:** says more than was checked. **Confidence:** Certain by reading.
- **Claim:** Claim 2, second half

Input:

```json
{
 "/ledger/checkpoint": "a genuine checkpoint of size 5, saved earlier",
 "/ledger/entries": "the live chain, now 6 entries",
 "/ledger/key and /ledger/promises": "live"
}
```

**How:** Put a small server in front of the local Worker of tests/http/verify-ledger.test.js that answers /ledger/checkpoint with the saved file and forwards the rest. Run the script with --save, then again with --since <an older checkpoint>. Then run ledger-witness.mjs on a folder that already has 000000000005.json.

**Today:** Last line "OK: 6 entries, head <hash of entry 6>", exit code 0. The saved file covers 5 entries. The witness prints "No new entries. The saved checkpoint is still the newest." and ends with code 0, at each later run too.

**After a fix:** A failure, or at least a last line that says 5 of 6 entries are signed. The witness reports entries without a checkpoint.

Decided by:

- scripts/verify-ledger.mjs:174: fails only when the checkpoint is larger than the chain
- scripts/verify-ledger.mjs:213: prints the number and head of all entries, signed or not
- scripts/verify-ledger.mjs:156: prints issued_at and compares it with nothing
- scripts/ledger-witness.mjs:82-85: the same size means "No new entries"

**Why it matters:** Your claim holds as you wrote it: a change in a covered entry is found. But a person who runs --save today and reads "OK: 500 entries" can hold a file that covers 10, and the other 490 can still change without a trace. An operator only has to serve an old checkpoint, and each run stays green. This is not the stated limit "before anybody saves a checkpoint", because here somebody did.

**Possible fix:** Compare the two sizes. When the chain is longer, read the checkpoint once more. Fail when it is still behind, when its size is under the size of --since, or when issued_at is more than some minutes old. **Side effect:** The checkpoint is read before the entries, so on a busy ledger an honest run can see one or two more entries: without the second read you get false alarms. An age limit depends on the clock of the person who runs the script.

### FO-04. A row that says "Not confirmed" can still be recorded as a promise, and the model hears "confirmed"

- **Kind:** two states for one offer. **Confidence:** Certain by reading.
- **Claim:** Claim 1, the word beside the row

Input:

```json
{
 "a": {
  "v": 1,
  "kind": "offer",
  "ref": "7KQ2MXRA",
  "shop": "<shop origin>",
  "item": {
   "id": "sx-200",
   "title": "Sonar SX-200"
  },
  "price": {
   "amount_minor": 18900,
   "currency": "USD"
  },
  "city": "Kyiv",
  "delivery_date": "<3 days from now>",
  "issued_at": "<now>",
  "expires_at": "<now + 30 min>",
  "alternative": null
 },
 "b": {
  "v": 1,
  "kind": "offer",
  "ref": "7KQ2MXRA",
  "shop": "<shop origin>",
  "item": {
   "id": "sx-200",
   "title": "Sonar SX-200"
  },
  "price": {
   "amount_minor": 18900,
   "currency": "JPY"
  },
  "city": "Kyiv",
  "delivery_date": "<3 days from now>",
  "issued_at": "<now>",
  "expires_at": "<now + 30 min>",
  "alternative": null
 }
}
```

**How:** Let a local shop sign a, then b, and ask for it with the form.

**Today:** The table: "Not confirmed. The signed offer of the shop did not pass the check.", although it did. check_offers returns state "confirmed" to the model. "Record promises in the ledger" is enabled, the dialog lists the offer, and the ledger answers 201. In b the dialog says 189 yen. The shop signed 18,900.

**After a fix:** One state everywhere, and a reason that says the page compares only prices in EUR.

Decided by:

- shared/compare.js:43 and 64-77: rankRows turns a confirmed row in another currency into unconfirmed with bad_signature
- sites/compare/src/app.js:284-290: the page keeps the rows from before that step as shownRows
- sites/compare/src/app.js:358 and results-table.js:376-384: the model gets the state from before that step
- sites/compare/src/ledger-panel.js:150-156: Record takes its rows from the same unranked map
- sites/compare/src/format.js:8: always divides by 100. verify.js:89-92 asks for the digits of the currency

**Why it matters:** Your test "a confirmed row in a currency other than EUR becomes unconfirmed" shows that the first half is on purpose. The other parts of the page do not follow it. OFFER.md allows any currency, and verify.html calls the same offer Confirmed. Your three shops sign in EUR, so this needs another shop.

**Possible fix:** Decide the currency in resolveShop (offer-resolver.js), with its own reason such as currency_mismatch, so that all parts get the same row. Use the formatter of verify.js in format.js. **Side effect:** The new reason needs a text in results-table.js and explain-guard.js. The buyer then cannot record a genuine promise in USD from this page. shop-site/signing/bridge/reserve-window.js:36 divides by 100 too.

### FO-05. "Halo H3+" gets a Confirmed offer for "Halo H3", and the row does not name the item

- **Kind:** wrong match. **Confidence:** Certain for the two functions. Whether the shop's model selects the near item varies.
- **Claim:** Claim 1, what stands beside Confirmed

Input:

```json
{
 "statement": {
  "item": {
   "id": "halo-h3",
   "title": "Halo H3"
  },
  "city": "Kyiv"
 },
 "request": {
  "product": "Halo H3+",
  "city": "Kyiv"
 }
}
```

**How:** requestMismatch(statement, request) and sameName("Halo H3", "Halo H3+") from shared/request-match.js.

**Today:** null and true. On the page: heading "Halo H3+, delivery to Kyiv", row Confirmed with the price of the Halo H3, and no "Signed for Halo H3." note. The signed title is only inside the closed "Signature verified" part.

**After a fix:** item_mismatch, or at least the note with the signed title.

Decided by:

- shared/request-match.js:23 and 85-87: only letters and digits are words, so the plus is gone
- shared/request-match.js:30-32 and 50-52: sameName drops it too, and results-table.js:179 then leaves the note out
- shop-site/signing/item-name.js:5-8: the shop side has the opposite rule, "H3+" is not "H3", with a test (tests/unit/item-name.test.js:26)

**Why it matters:** The shop code refuses the exact match and gives "Halo H3" as a near item. The shop's model can then select it. This check exists for that mistake, and it is the one that does not see it.

**Possible fix:** Use the rule of item-name.js in both places: a plus right after a letter or digit becomes the word "plus". MODEL_WORDS already has it. **Side effect:** Only a plus without a space before it, or "Halo H3 + case" becomes another model. The catalog search in shop-server/handlers.js:139 drops the plus as well; there it only finds near items, so leave it.

### FO-06. The script accepts a `kept` after a final `broken`

- **Kind:** missing check. **Confidence:** Certain.
- **Claim:** Claim 2, second half

Input:

```json
{
 "a": "promiseBody(1, 1), outcomeBody(2, 1, \"broken\"), outcomeBody(3, 1, \"kept\")",
 "b": "promiseBody(1, 1), outcomeBody(2, 1, \"broken\"), { ...outcomeBody(3, 1, \"overdue_unknown\", VOLTA, \"watchdog\"), evidence_sha256: null }",
 "c": "promiseBody(1, 1), { ...outcomeBody(2, 1, \"kept\"), answered_at: \"2026-12-18T10:45:00.000Z\" }  (the offer ended at 10:30)",
 "d": "promiseBody(1, 1), outcomeBody(2, 1, \"returned\")"
}
```

**How:** verifyChain(await chain([...])) and replayChain, with the helpers of tests/unit/ledger-chain.test.js.

**Today:** ok: true for all four. The counts: a) kept 1, broken 0. b) overdue 1, broken 0. c) kept 1. d) nothing, so the page counts it as open.

**After a fix:** ok: false with a reason such as outcome_not_allowed, at seq 3, 3, 2 and 2.

Decided by:

- shared/ledger-chain.js:55-63: outcomeMatches looks at shop, source and evidence hash, never at the outcome before it, the time or the word
- shared/ledger-chain.js:159: the last entry wins
- worker/src/ledger-chain-store.js:182-190 and worker/src/ledger.js:324-334: the Worker has these rules, the script does not

**Why it matters:** OFFER.md:217 says a signed broken is final. Everybody can check that from public data, because answered_at, expires_at and the earlier outcome are in the chain. You say that nobody can check an evidence hash. That makes this rule the only outside sign that somebody erased a broken promise by adding an entry.

**Possible fix:** Keep the last outcome of each promise in verifyChain and apply the rules of replaces() and outcomeFor(). **Side effect:** Run the new rule over the live entries first: one old entry from before a rule makes every run fail for good. Outcomes with source "demo" have no answered_at.

### FO-07. A changed `outcome_source` in the ledger's answer is not found

- **Kind:** missing check. **Confidence:** Certain.
- **Claim:** Claim 2, second half

Input:

```json
{
 "sql": "UPDATE promises SET outcome_source = 'signed_answer' WHERE signature = ''"
}
```

**How:** Local Worker with worker/seed/demo-outcomes.sql. Read GET /ledger/entries once, so that the chain has the seeded rows. Run the SQL as the other tests of verify-ledger.test.js do, then run the script.

**Today:** "OK", exit code 0. GET /ledger/promises and MCP now say that a signed answer set the outcome of records that have no signature. The chain still says "demo".

**After a fix:** FAIL: api_mismatch for the shop.

Decided by:

- scripts/verify-ledger.mjs:104: PROMISE_FIELDS has no outcome_source
- scripts/verify-ledger.mjs:190: compares only the word of the outcome
- shared/ledger-chain.js:159: the replay does not keep the source
- worker/src/mcp.js:55-61: an agent is told to read signed_answer as "the shop's signed answer to a reservation set the outcome"

**Why it matters:** The script's own notes say that an outcome that changes in the database but not in the chain is found too. For deliveries the source is compared, for outcomes it is not. The records keep demo: true, so the counts stay apart.

**Possible fix:** Let replayChain keep the source next to the outcome and compare both. **Side effect:** Your unit tests compare the outcomes map as [id, word], so add a second map and do not change the first. A row where outcome_source is null in the database but the chain has "demo" (ledger-chain-store.js:111) then fails: check the live rows first.

### FO-08. An offer that promises delivery before it was signed is Confirmed and passes every deadline

- **Kind:** impossible value accepted. **Confidence:** Certain.
- **Claim:** Claim 1, the offer contract

Input:

```json
{
 "statement": {
  "v": 1,
  "kind": "offer",
  "ref": "7KQ2MXRA",
  "shop": "<shop origin>",
  "item": {
   "id": "sx-200",
   "title": "Sonar SX-200"
  },
  "price": {
   "amount_minor": 18900,
   "currency": "EUR"
  },
  "city": "Kyiv",
  "delivery_date": "2026-01-12",
  "issued_at": "2026-12-25T10:00:00.000Z",
  "expires_at": "2026-12-25T10:30:00.000Z",
  "alternative": null
 },
 "check at": "2026-12-25T10:05:00Z",
 "limits": {
  "deadline": "2026-12-26",
  "maxPriceMinor": null
 }
}
```

**How:** verifyEnvelope, then rankRows with the limits.

**Today:** confirmed, group 1, delivery "12 Jan 2026". At equal prices it stands above every real offer. In an option set it counts as the fastest. The ledger takes it.

**After a fix:** unconfirmed. The shop signed something that cannot be true.

Decided by:

- shared/offer.js:155: the date must be a calendar date, nothing more
- shared/compare.js:69: only a date after the deadline is outside the limits
- worker/src/ledger.js:415-417: a delivery report before the day of the offer is refused, with exactly the rule that is missing here

**Why it matters:** A wrong year in January is a common mistake, and this one makes the shop look best and not worst.

**Possible fix:** In the shape check, require delivery_date to be on or after the UTC-12 day of issued_at, as in ledger.js:416, and write the rule in OFFER.md. **Side effect:** Your HTTP tests sign with the real clock and fixed dates such as 2026-12-20, 2026-12-22 and 2026-12-01 (ledger, ledger-outcomes, verify-ledger, watchdog). They would fail at once, and the watchdog tests need a past date to work at all. Another way is to check it only on the page and at the moment of recording.

### FO-09. After the shop's signed refusal the row still says "Confirmed"

- **Kind:** word says more than is true now. **Confidence:** Certain for the code path. Whether it is a fault is your decision.
- **Claim:** Claim 1, what Confirmed stands beside

Input:

```json
{
 "steps": "README, \"Try the last-unit scenario\", steps 1 to 6: two tabs, one unit, both reserve"
}
```

**How:** Look at the row of Volta Audio in the second tab after the shop's window closed.

**Today:** State "✓ Confirmed", the countdown of the offer, first in the table, Reserve button active. The refusal is one line in the last cell. The legend says that Confirmed means the shop signed its stock.

**After a fix:** The state column says that the shop refused, and the offer is not in the group of good offers.

Decided by:

- sites/compare/src/app.js:450-459: a refusal changes only the reserve cell and the options button, not the row
- sites/compare/src/results-table.js:265-297: a refused row gets its button back
- sites/compare/src/app.js:325-344: only the end of the offer changes the state

**Why it matters:** The page holds two signed statements of the same shop, a promise and a refusal, and shows the older one as the state. The ledger already calls this promise broken. The README defines Confirmed as a signed promise, so this may be on purpose; a buyer reads the first column.

**Possible fix:** For the refusals out_of_stock and not_found, show for example "Confirmed, then refused" and rank the row under the others. **Side effect:** Do not set the row to "unconfirmed": recordable() takes only confirmed rows. A signed refusal waits in its own store, but after a refusal without a signature the buyer could not record the promise any more.

### FO-10. "Reserved" is shown on the shop's unsigned word, also against its own signed refusal

- **Kind:** unsigned value shown. **Confidence:** Certain by reading. It needs a shop that contradicts itself.
- **Claim:** Beside claim 1

Input:

```json
{
 "result of reserve_offer": {
  "reserved": true,
  "reservation_id": "RSV-TEST2345",
  "answer": "a genuine envelope of the shop with kind reservation_refused, reason out_of_stock, for the same ref"
 }
}
```

**How:** A local shop bridge that returns this. Record the promise first, then click Reserve and confirm.

**Today:** The row says "Reserved: RSV-TEST2345" and stays Confirmed after the offer ends. The status line under it says "broken: the shop refused the reservation while its offer was valid".

**After a fix:** The page trusts the signed answer. No "Reserved" for this result.

Decided by:

- sites/compare/src/reserve.js:81-84: takes reserved and reservation_id, and passes the answer on without a look
- sites/compare/src/app.js:451-455: sets the row to reserved, then gives the answer to the ledger panel
- verifyAnswer (shared/offer.js:295) is called only in worker/src/ledger.js

**Why it matters:** Every other value in this row went through a signature check. The page has the key and the function, so the buyer could learn at once that the shop gave no proof of the reservation.

**Possible fix:** Call verifyAnswer with the key that checked the offer, and compare kind, ref and reservation_id. Show "Reserved, without a signed answer" when there is none. **Side effect:** SHOP-KIT.md makes signed answers optional, so a missing answer must not become an error.

### FO-11. The check page keeps "Confirmed" after the offer ended

- **Kind:** stale state. **Confidence:** Certain.
- **Claim:** Claim 1

Input:

```json
{
 "offer": "a genuine offer that ends in 1 minute"
}
```

**How:** Check it on verify.html and leave the page open for 2 minutes.

**Today:** Still "Confirmed: <shop> signed this offer". Only the row "Valid until" shows the time, and no row says when the check was done.

**After a fix:** "Signature valid: the offer expired" at the end of the offer.

Decided by:

- sites/compare/src/verify.js:114-153: show() runs only after a check, and nothing runs it again
- sites/compare/src/results-table.js:93-125: the comparison page has a countdown for this

**Why it matters:** This is the page that people link to and show on a screen. A screenshot an hour later looks the same as a fresh one.

**Possible fix:** When the state is confirmed or out_of_stock, start a timer for expires_at and show the expired state. Add a row "Checked at". **Side effect:** setTimeout fires at once for a delay over 2^31-1 ms (about 24.8 days), and nothing limits how long an offer is valid. Use the interval of the comparison page.

### FO-12. A very large maximum price silently switches off the deadline

- **Kind:** limit lost. **Confidence:** Certain.
- **Claim:** Beside claim 3

Input:

```json
{
 "product": "Halo H3",
 "city": "Berlin",
 "deadline": "<tomorrow>",
 "max_price_eur": "99999999999999"
}
```

**How:** Send the form with these values (14 nines, for "no limit") and allow the shops.

**Today:** The heading says "needed by <tomorrow>". Offers that come days later are in the first group, with no note that they are too late. Only the console has a warning.

**After a fix:** The deadline works, or the form refuses the price.

Decided by:

- sites/compare/src/app.js:505: 99999999999999 * 100 is over Number.MAX_SAFE_INTEGER
- shared/compare.js:53-55: rankRows throws for it
- sites/compare/src/app.js:283-289: the catch sets both limits to null
- sites/compare/src/index.html:66: the field has min and step, and no max

**Why it matters:** One bad limit takes the good one with it, and the page does not say so. The guard's summary then says "Confirmed offers in your limits". Such a price is rare; the fix is one attribute.

**Possible fix:** Add a max to the field. In the catch, tell the buyer that the limits were not used. **Side effect:** None that we see.

### FO-13. An offer over 8 KB is Confirmed and "ready", but the ledger refuses it

- **Kind:** limit not written down. **Confidence:** Certain.
- **Claim:** Beside claim 2

Input:

```json
{
 "statement": {
  "v": 1,
  "kind": "offer",
  "ref": "7KQ2MXRA",
  "shop": "<shop origin>",
  "item": {
   "id": "sx-200",
   "title": "Sonar SX-200"
  },
  "price": {
   "amount_minor": 18900,
   "currency": "EUR"
  },
  "city": "Kyiv",
  "delivery_date": "<3 days from now>",
  "issued_at": "<now>",
  "expires_at": "<now + 30 min>",
  "alternative": null,
  "terms_text": "<8000 times the letter x>"
 }
}
```

**How:** Sign it, check it on verify.html and check-shop.html, then click Record on the comparison page.

**Today:** Confirmed on both pages, and "<shop> is ready for firm offers". Recording gives 413 and the text "the ledger refused the record". The MCP tool verify_offer gives 413 too.

**After a fix:** OFFER.md names the limit, check-shop.html warns about it, and the page names the reason.

Decided by:

- worker/src/ledger.js:87 and 222-226, worker/src/mcp.js:29: 8 KB for the whole body
- shared/shop-check.js:90 and 225: the size of the key file is checked, the size of the offer is not
- sites/compare/src/ledger-panel.js:31-42 and 351: payload_too_large has no text
- OFFER.md:41: other fields are allowed, with no limit

**Why it matters:** A shop that adds its terms as text learns this from a buyer. Near the limit it is worse: the offer alone fits, the offer with the signed answer does not, and then the page forgets the answer (ledger-panel.js:352).

**Possible fix:** Write a limit for the envelope into OFFER.md, for example 6 KB, and test it in shop-check.js. **Side effect:** A limit in verifyEnvelope itself would change what the check means for offers that exist. Keep it in the shop check.

### FO-14. "Nova Pro" gets a Confirmed offer for "Nova Pro Max"

- **Kind:** wrong match. **Confidence:** Certain.
- **Claim:** Claim 1, what stands beside Confirmed

Input:

```json
{
 "a": {
  "signed": {
   "id": "nova-pro-max",
   "title": "Nova Pro Max"
  },
  "product": "Nova Pro"
 },
 "b": {
  "signed": {
   "id": "halo-h3",
   "title": "Halo H3"
  },
  "product": "Halo H3 Air"
 }
}
```

**How:** requestMismatch({ item: signed, city: "Kyiv" }, { product, city: "Kyiv" })

**Today:** null for both, so Confirmed. The row does say "Signed for Nova Pro Max." and "Signed for Halo H3."

**After a fix:** item_mismatch for a. For b the note may be enough.

Decided by:

- shared/request-match.js:87: all words of the request are in the title, and extra words in the title are not looked at
- shared/request-match.js:88: MODEL_WORDS works in one direction only
- shared/request-match.js:17: the list has no air, se, neo, fe or a second generation number

**Why it matters:** The comment at line 16 says that "Nova Pro Max" is not "Nova Pro". Your test has the other direction (asked for Max, signed Pro). Your catalogs have no such pair today.

**Possible fix:** When the title has a word of MODEL_WORDS that the request does not have, treat it as a mismatch only if the request already names a model word of its own. **Side effect:** Without that condition "Echo" no longer finds "Echo Mini" and "wireless headphones" no longer finds a "Mini". With it, "Halo H3" still accepts "Halo H3 Pro". A longer word list also refuses products whose normal name has "Air" in it.

If a prediction is wrong, please say which one. The correction goes next to the case.
