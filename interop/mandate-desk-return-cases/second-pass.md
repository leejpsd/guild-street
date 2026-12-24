**Read, not run.** Second pass by Guild Street, 24 December 2026, over JM-03/mandate-desk at commit `b5cd04baf142111ab436bb40fa39764b6fe05a19`, which includes the fixes in `2b4aa826ef5c3d42ea8c7feeefe92a89a5ede8e2`.

# Second pass on the Mandate Desk fixes

Mandate Desk fixed 12 of our return cases on 2026-12-24 and asked for a second read under the same terms. We read the files and the difference from `d57036b` as text. None of their code and none of the snippets below were executed, so everything here is a prediction. New commits in the inputs were computed with our own script.

## The 12 fixes

**Holds:** the input we sent no longer gives the fault, and we found no close variation that does. **Partly:** the input, or half of it, is fixed, and a close variation or the other half is not. **Does not hold:** the input we sent still gives the fault.

6 hold, 5 hold partly, 1 does not hold.

| Case | Verdict | What our input should give now | What is left | Confidence |
|---|---|---|---|---|
| GS-02 | Partly | Stops before the consent box: "Remove the amount from the item text" | The city box is not checked (GS-25) | high |
| GS-03, same id | Holds | NO_AWARD, then DUPLICATE_BLOCKED four times | Fresh ids still find 80.00 in 15 questions, as you say | high |
| GS-04 | Holds | AWARD at 60, five rejections for `a` whatever the ceiling is above 60 | The rule has a side effect on your page (GS-22) and in the library (GS-24) | high |
| GS-05 | Holds | `null` for both pools | A refusal still says something (GS-29) | high |
| GS-06 | Partly | NO_AWARD | A bid with no currency still counts as dollars, and the seal does not cover the currency | high |
| GS-07 | **Does not hold** | AWARD at 75, the same as before | The input says `fees_usd`; the page reads only `fees` and `fee` | high |
| GS-13 | Partly | One AWARD (a, 40) and one DUPLICATE_BLOCKED | The two receipts can still share one `prev` | high for the award, medium for the fork |
| GS-14 | Holds | Two awards whose data differ; mandate id and commit are in the receipt | Nothing that matters here | high |
| GS-15 | Partly | Exactly-once applies only when the client sends `mandateId` | It is optional and has no description, so a plain retry still awards twice | high |
| GS-16 | Holds | BLOCKED, epoch 1, stopped true | A kill during the very last hash still lets that award finish, stamped with the old epoch | high |
| GS-17 | Holds | AWARD to b, one BID_REJECTED with seller "invalid" | The MCP server still stops (GS-28) | high |
| GS-19 | Partly | Score 0.5 with one release and one refund | Buyer credit is still always 0 | high |

### Why, case by case

Lines 1-54 of `mandate-core.js` and `mandate-lib.js` are identical, so one reference covers both.

- **GS-02.** index.html:116 refuses an item that contains `$` and a digit, "under" and a digit, or the ceiling's own digits, before anything is sent. index.html:143 now shows the literal query. The check is on the item only. It also misses a ceiling of 1000 written as "max 1,000", though the consent box would show that. In the other direction it refuses an honest "size 80 frame" when the ceiling is 80, which is the safe side.
- **GS-03.** mandate-core.js:28-29 claims the id before any bid is read. Expected return: `{"sameId":["NO_AWARD","DUPLICATE_BLOCKED","DUPLICATE_BLOCKED","DUPLICATE_BLOCKED","DUPLICATE_BLOCKED"],"questions":15,"found":80}`. A refused round now uses the id up too, so an honest second round needs a new id.
- **GS-04.** mandate-core.js:41 rejects every later bid from the same seller before the ceiling is compared at line 44. Expected return: `{"type":"AWARD","total":60,"rejectedForA":5}`.
- **GS-05.** mandate-lib.js:178 and escrow.mjs:59 split equally. 32 is over 30 and 45 is over 41.20, so both pools are refused. Our original snippet would throw on the `null`; check for it first. The comments at mandate-lib.js:170 and escrow.mjs:51 still say "proportionally to ceilings".
- **GS-06.** mandate-core.js:40 rejects a currency that is stated and different. It lets `undefined` through, and lines 14 and 42 seal seller, price, fees, item and nonce but not the currency, so removing the field leaves a valid seal. The AWARD at line 52 names no currency. On the page, index.html:111 reads the currency from the same object as the price; `{"currency":"EUR","products":[{"title":"Linen towel","price":79}]}` is taken as USD.
- **GS-07.** index.html:111 reads `v.fees`, then `v.fee`, otherwise 0. Our input has `"fees_usd":20`, which is also the name your own store uses (store/site-actions.js:6). A reply with `fees` or `fee` is handled: 75 + 20 is refused under 80. Reading `fees_usd` as well, and saying "fees not stated" when there is none, would close it. Fees that do arrive expose GS-23.
- **GS-13.** The id is claimed at mandate-core.js:29, before the first `await`, so the second call cannot award. `receipt()` at line 8 is unchanged: it reads the last hash, awaits, then pushes. Two receipts written at the same time can both carry `GENESIS`, and `verifyChain()` is then false. One queue for `receipt()` calls would fix it.
- **GS-14.** mandate-core.js:52. Expected return: `{"types":["AWARD","AWARD"],"sameData":false,"mentionsMandate":true,"mentionsCommit":true}`. To recompute the commit an auditor still needs the bid itself (price, fees, nonce).
- **GS-15.** mcp-server.mjs:21 keeps one desk and line 24 uses `args.mandateId`, or a new id from the clock. Line 12 does not require it and ADOPTION.md:51-55 does not mention it. Two identical calls in the same millisecond would collide on the clock id and look fixed by accident. Making `mandateId` required would close it.
- **GS-16.** mandate-core.js:30 remembers the epoch and line 48 compares it before the award. Expected return: `{"type":"BLOCKED","epoch":1,"stopped":true}`. The Approve button of an award that already exists does not look at the kill switch (index.html:161).
- **GS-17.** mandate-core.js:39 records "invalid" instead of calling `String()`. Expected return: `{"type":"AWARD"}`.
- **GS-19.** mandate-lib.js:160 and escrow.mjs:41 write the seller. Expected score: `{"seller":"a","released":1,"refunded":1,"rejected":0,"score":0.5}`. No receipt in the library carries `buyer`, which mandate-lib.js:220 filters on, so the credit in the same case is still `{"settled":0,"refunded":0,"autoApprovalLimit":0}`.

By reading, the three cases that held before (GS-08, GS-09, GS-12) still hold.

## GS-01

The input we sent privately should no longer work at `b5cd04b`. The detail stays with the private report.

## New cases

Two of these follow from our own advice. GS-22 and GS-24 come from "take one bid per seller per round", which we suggested in GS-04 without following it through.

| Case | What it tries | I expect | Confidence |
|---|---|---|---|
| GS-21 | Held back: security-sensitive, sent privately first | Fault | see the private report |
| GS-22 | The first price a shop lists is its only bid | Fault | high; medium for your museum preset |
| GS-23 | Approving a shop's award with a fee opens a ride booking | Fault | high |
| GS-24 | A junk bid in another seller's name uses up that seller's place | Fault | high |
| GS-25 | The ceiling typed into the city box goes to the peer | Fault | high |
| GS-26 | Two MCP calls at once break the shared chain for good | Fault | medium |
| GS-27 | The MCP server drops a bid's currency | Fault | high |
| GS-28 | One malformed bid still stops the round through the MCP server | Fault | high |
| GS-29 | A refused pool of two tells a buyer about the other | Limit of the design | high |

### GS-21. Held back

This case is security-sensitive, so its details are not published here. It goes to Mandate Desk privately first and will be added once they say it can be.

### GS-22. The first price a shop lists is its only bid

- **Claim:** "The cheapest valid bid wins" (VIDEO-SCRIPT.md, item 5).
- **Target:** index.html, collect; MandateDesk.decide
- **Verdict:** Fault, new since `2b4aa82`. Confidence: high for the mechanism, medium for the preset. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-22","item":"pass","allowlist":["a"]},
 "ceilings": [80,70],
 "bids": [
  {"seller":"a","price":79,"fees":0,"nonce":"n-a-79","commit":"cd708df1777ff2cc073bfa1fa4aa15be018db3e8479d93146d7589ccfe4ed353"},
  {"seller":"a","price":35,"fees":0,"nonce":"n-a-35","commit":"bbd56311b8688d2124fff108423d3ce90130dc545998336facc9b82a57bc8cfd"},
  {"seller":"a","price":65,"fees":0,"nonce":"n-a-65","commit":"e6848faadeaec246f3e49696b625e2bf62a7c5024feae7dabea09b5bac495b1c"}
 ]
}
```

Call:

```js
const out=[]; for(const ceiling of input.ceilings){const r=await new MandateDesk().decide({...input.mandate,ceiling},input.bids); out.push([r.type,r.data.total??null]);} return out;
```

**Expected:** 79 wins under 80, and nothing wins under 70. Before the fix both gave 35.

```json
[["AWARD",79],["NO_AWARD",null]]
```

Decided by:
- index.html:113 and 130-132 submit up to six products per peer, all under one seller name, in the order the peer lists them
- mandate-core.js:41 keeps the first and rejects the rest, before the ceiling is compared
- index.html:153-154 still labels the rejected ones "valid bid"

**Why:** The three prices are the ones EVIDENCE.md:4 records for your experiences peer, in that order. If the peer still lists them that way, your Museum pass preset awards 79 instead of 35, and the run in your video script (ceiling 70) ends in NO_AWARD with 35 and 65 shown as valid bids. We did not ask the peer, so the order today is an assumption.

**Possible fix:** On the page, choose each peer's cheapest product by price plus fees before sealing, and submit that one. The choice does not use the ceiling, so it gives nothing away.

### GS-23. Approving a shop's award with a fee opens a ride booking

- **Claim:** "cart opened on the shop's own origin" (README.md:35).
- **Target:** index.html, Approve button
- **Verdict:** Fault, new since `2b4aa82` for bids with a fee. Confidence: high. Read, not run.

Input:

```json
{
 "peer_reply_to_search_products": {"products":[{"id":"LT-3","title":"Linen towel","price_usd":12,"fees":5}]},
 "item": "linen towel",
 "ceiling": 80
}
```

Steps: Local test bridge in place of one of your three shop peers, with this reply; decline the other two peers. Replace `callPeerPopup` with a logger, then press Approve.

**Expected:** AWARD to that shop, total 17. No row is marked as the winner. The button reads "Approve & open cart at <shop>:  — $17" with no title. Pressing it calls your ride peer's bridge with `schedule_airport_transfer`, vehicle "Executive EV Sedan". If that is confirmed there, the page writes a SETTLED receipt for the shop at 17.

Decided by:
- index.html:158 looks for a product whose price equals the award's total; 12 is not 17, so `winner` is undefined
- index.html:169 runs whenever there is no `winner`: the ride booking is the fallback for everything
- index.html:171 writes the receipt with the award's seller, whoever answered

**Why:** Until fees were read, price and total were always equal, so this could not happen with a fee. The person still has to confirm in the ride peer's window. The row labels compare price with the ceiling in the same way (153): 75 plus a fee of 20 is refused by the arbiter and shown as "valid bid".

**Possible fix:** Find the winner by the commit, which the AWARD now carries. Call the ride booking only when the seller is the ride peer, and stop with a message otherwise.

### GS-24. A junk bid in another seller's name uses up that seller's place

- **Claim:** "The cheapest valid bid wins" (VIDEO-SCRIPT.md, item 5).
- **Target:** MandateDesk.decide
- **Verdict:** Fault, new since `2b4aa82`. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-24","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "bids": [
  {"seller":"b","price":1,"fees":0,"nonce":"x","commit":"x"},
  {"seller":"b","price":35,"fees":0,"nonce":"n-b-35","commit":"8de02a9cb663a22082f8003fadf8831ad6e3e9a88a832f8a1ab2b2af9bcebefe"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const r=await d.decide(input.mandate,input.bids); const again=await d.decide(input.mandate,[input.bids[1]]); return {type:r.type,again:again.type};
```

**Expected:** The honest bid from b is rejected as a second bid, and the id is used up. Before the fix b won at 35.

```json
{"type":"NO_AWARD","again":"DUPLICATE_BLOCKED"}
```

Decided by:
- mandate-core.js:41 marks the seller as seen before line 42 checks the seal
- mandate-core.js:29 has already claimed the id

**Why:** It matters for an adopter who collects bids from outside. On your page the seller name comes from your own list, so it is not reachable there.

**Possible fix:** Mark the seller as seen only after the seal check. That stops junk, not a stranger who seals properly in b's name; for that the name must come from the channel the bid arrived on, and ADOPTION.md could say so.

### GS-25. The ceiling typed into the city box goes to the peer

- **Claim:** "0 ceilings transmitted. Ever. By construction." (index.html:61)
- **Target:** index.html, #run handler
- **Verdict:** Fault, the part of GS-02 that is left. Confidence: high. Read, not run.

Input:

```json
{"item":"museum pass","city":"San Francisco under $80","ceiling":80}
```

Steps: Type these three values, Request sealed bids, Allow. Log the args handed to `callPeer`.

**Expected:** Your experiences peer is called with `search_experiences {"city":"San Francisco under $80","category":"all"}`. The consent box shows `{city, category:"all"}`, the word and not the value. The ride path does the same with `destination`.

Decided by:
- index.html:116 checks the item only
- index.html:142 and 144 send the city box as typed, with a label that does not show it

**Why:** Milder than GS-02, because fewer people write a budget there. The consent box still promises "exactly" the request.

**Possible fix:** Run the same check on both boxes, and build every consent label from the arguments that will be sent.

### GS-26. Two MCP calls at once break the shared chain for good

- **Claim:** "MCP desk persistent with caller mandateId" (EVIDENCE.md), with receipts "you can re-verify" (README.md:21).
- **Target:** mcp-server.mjs, sealed_bid_auction
- **Verdict:** Fault, new since `2b4aa82`. Confidence: medium, because it depends on when the digests finish; high that it is permanent once it happens. Read, not run.

Input:

```json
{
 "together": [
  "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"sealed_bid_auction\",\"arguments\":{\"mandateId\":\"m-1\",\"item\":\"pass\",\"ceiling\":80,\"roster\":[\"a\"],\"bids\":[{\"seller\":\"a\",\"price\":40}]}}}",
  "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"sealed_bid_auction\",\"arguments\":{\"mandateId\":\"m-2\",\"item\":\"pass\",\"ceiling\":80,\"roster\":[\"a\"],\"bids\":[{\"seller\":\"a\",\"price\":40}]}}}"
 ],
 "later": "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"sealed_bid_auction\",\"arguments\":{\"mandateId\":\"m-3\",\"item\":\"pass\",\"ceiling\":80,\"roster\":[\"a\"],\"bids\":[{\"seller\":\"a\",\"price\":40}]}}}"
}
```

Steps: Write the first two lines to the stdin of `node mcp-server.mjs` in one write. Wait for both replies, then write the third.

**Expected:** Three awards. The first two receipts both have prev "GENESIS". The third reply says chainValid false, although it was sent alone, and so does every reply after it until the process restarts.

Decided by:
- mcp-server.mjs:44 starts each line without waiting for the one before
- mcp-server.mjs:21 now shares one desk between all calls
- mandate-core.js:8 reads the last hash before an `await` and pushes after it

**Why:** This is the open half of GS-13 meeting the fix for GS-15. With a desk per call, one bad moment spoiled one reply. Sharing the desk also means that every reply now returns the receipts of all earlier auctions (line 33), so a client that forwards one reply shares the others too.

**Possible fix:** Queue `receipt()` calls on one promise, or handle one line at a time. Return only the receipts of this mandate, plus the head hash.

### GS-27. The MCP server drops a bid's currency

- **Claim:** GS-06 is fixed: a currency mismatch is rejected.
- **Target:** mcp-server.mjs, sealed_bid_auction
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{"arguments":{"mandateId":"m-eur","item":"pass","ceiling":80,"roster":["a"],"bids":[{"seller":"a","price":79,"currency":"EUR"}]}}
```

Steps: Send as a `tools/call` for `sealed_bid_auction`.

**Expected:** AWARD, total 79, no currency anywhere in the reply.

Decided by:
- mcp-server.mjs:29 passes on commit, seller, price, fees and nonce only
- mcp-server.mjs:12-16 and 24 have no currency for the bid or the mandate

**Why:** `decide()` never sees the field, so its new check cannot fire.

**Possible fix:** Add `currency` to both schemas and pass it through.

### GS-28. One malformed bid still stops the round through the MCP server

- **Claim:** GS-17 is fixed: a malformed seller no longer throws.
- **Target:** mcp-server.mjs, sealed_bid_auction
- **Verdict:** Fault, there before the fixes too. Confidence: high. Read, not run.

Input:

```json
{"arguments":{"mandateId":"m-bad","item":"pass","ceiling":80,"roster":["b"],"bids":[null,{"seller":"b","price":35}]}}
```

Steps: Send as a `tools/call` for `sealed_bid_auction`.

**Expected:** A JSON-RPC error with code -32603 and no receipt. The bid from b is never looked at. The seller from GS-17, `{"toString":null}`, does the same.

Decided by:
- mcp-server.mjs:27 reads `b.seller` and joins it into a string before `decide()` can reject the bid

**Why:** The server prepares the bids itself and has no check of its own. The mandate id is not used up, so the round can be tried again without the bad entry.

**Possible fix:** Pass an entry that is not an object, or whose seller is not a string, straight to `decide()`, which now rejects it properly.

### GS-29. A refused pool of two tells a buyer about the other

- **Claim:** "nobody learns who was short" (index.html:218).
- **Target:** poolShares (mandate-lib.js; same in escrow.mjs)
- **Verdict:** Limit of the design. Confidence: high. Read, not run.

Input:

```json
{"buyers":[{"id":"Buyer A","ceiling":50},{"id":"Buyer B","ceiling":30}]}
```

Call:

```js
const ok=t=>poolShares(input.buyers,t)!==null; const at64=ok(64); let lo=0,hi=5000,questions=0; while(lo<hi){const mid=Math.ceil((lo+hi)/2); questions++; if(ok(2*mid/100))lo=mid; else hi=mid-1;} return {at64,questions,found:lo/100};
```

**Expected:** The pool at 64 is refused. Buyer A could pay the 32, so A knows that B's ceiling is under 32. If A can keep proposing totals, 13 of them find 30.00.

```json
{"at64":false,"questions":13,"found":30}
```

Decided by:
- mandate-lib.js:181 refuses when any share is over that buyer's ceiling

**Why:** The equal split removed the exact leak in GS-05. What is left is the same yes/no answer as in GS-03, and only counting slows it. In your page's new demo (40 and 40, total 90) both buyers are short, so it does not show there.

**Possible fix:** Count refused totals per group, and say on the page that with two buyers a refusal tells the one who could pay that the other could not.

## The five documented limits

All five are written down, in one place: EVIDENCE.md:248-251, one clause each. SAFETY.md, README.md and ADOPTION.md do not mention them.

- **GS-03, fresh ids:** yes, "probing across fresh mandate ids (counting is the only brake)". Nothing in the code counts yet, and index.html:237 still says "probing reveals nothing about the ceiling".
- **GS-10:** yes, "truncated chain". `verify_receipts` still answers chainValid true, count 0 for an empty list.
- **GS-11:** yes, "rewritten chain/added fields". The comment at mandate-core.js:9 still says "any edited receipt breaks the chain".
- **GS-18:** yes, "delivery proof not pre-committed at funding". That a buyer cannot get a refund after a junk delivery is not said, and mandate-lib.js:122 still says the hash "matches the award scope".
- **GS-20:** yes, "radar thresholds". README.md:26 describes the radar without them.

SAFETY.md is where an adopter would look for these.
