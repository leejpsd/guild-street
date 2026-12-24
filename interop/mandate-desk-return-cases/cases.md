# Return cases for Mandate Desk

From Guild Street, 24 December 2026. Repository JM-03/mandate-desk at commit `d57036bc1831c500e611b3436f28212388cd17e3`.

**Read, not run.** Every expected result below is a prediction from reading your code. None of it, and none of the snippets below, has been executed against your code. The commits and hashes in the inputs were computed with our own script.

## How to run them

`cases.json` is one array with the same content. Where a case has a `call`, it is the body of an async function with `input` and the exports of `mandate-lib.js` in scope, and it should return `expected.returns` exactly. GS-09 names its own imports. Cases without a `call` have steps instead.

Verdicts: **Fault** means the code does not do what the claim says. **Limit of the design** means the method cannot do it, and the wording or an added check should say so. **Holds** means I expect it to pass.

| Case | What it tries | I expect | Confidence |
|---|---|---|---|
| GS-01 | Held back: security-sensitive, sent privately first | Fault | high |
| GS-02 | The ceiling typed into the item box goes to the shops | Fault | high |
| GS-03 | How many questions until the ceiling is known to the cent | Limit of the design | high |
| GS-04 | One seller, six prices, one round: the number of rejections is the ceiling | Fault | high |
| GS-05 | Pool shares give away the other buyer's ceiling | Fault | high |
| GS-06 | A bid in another currency is compared as if it were dollars | Fault | high |
| GS-07 | Fees a peer declares are dropped before the ceiling check | Fault | high |
| GS-08 | Edges of the cent gate | Holds | high |
| GS-09 | A stranger asks your bridge for the receipts | Holds | high |
| GS-10 | Receipts cut off the end are not missed | Limit of the design | high |
| GS-11 | Edits the verifier accepts: a rewritten chain, and added fields | Limit of the design | high |
| GS-12 | Dropped, reordered, repeated and re-spelled receipts | Holds | high |
| GS-13 | Two decisions at once: both award | Fault | high |
| GS-14 | An award receipt does not say which mandate it answers | Fault | high |
| GS-15 | Through the MCP server, exactly-once never applies | Fault | high |
| GS-16 | The kill switch does not stop a decision already running | Fault | high |
| GS-17 | One malformed seller name stops the whole auction | Fault | high |
| GS-18 | Delivery proof is checked against itself | Fault | high |
| GS-19 | A refund never lowers a seller's score | Fault | high |
| GS-20 | Collusion radar: two easy misses and one false alarm | Limit of the design | high |

## Private ceiling

### GS-01. Held back

This case is security-sensitive for the live page, so its details are not published here. It goes to Mandate Desk privately first and will be added once they say it can be.

### GS-02. The ceiling typed into the item box goes to the shops

- **Claim:** "0 ceilings transmitted. Ever. By construction." (index.html:61)
- **Target:** index.html, #run handler
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{"item":"linen towel under $80","city":"San Francisco","ceiling":80}
```

Steps: Type these three values, Request sealed bids, Allow. Log the args handed to callPeer.

**Expected:** Harbor, Linen and North are each called with search_products {"query":"linen towel under $80"}. The consent box shows "search_products {query: item} — no max_price" and says the ceiling is not included.

Decided by:
- index.html:141 passes $('item').value unfiltered as query
- index.html:106 and 141: the consent text shows the word "item", not its value
- mandate-core.js:48 copies the item into the AWARD receipt

**Why:** People do write a budget into the search box. The buyer typed it, so this is milder than a max_price leak, but the consent box promises "exactly" the request and does not show it.

**Possible fix:** Show the literal query in the consent box, and stop when the item or city contains the ceiling number or an amount.

### GS-03. How many questions until the ceiling is known to the cent

- **Claim:** "a second run cannot be used to probe the ceiling either" (mandate-core.js:26-27); "probing reveals nothing about the ceiling" (index.html:235).
- **Target:** MandateDesk.decide
- **Verdict:** Limit of the design. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "rounds": [
  [
   {"seller":"a","price":100,"fees":0,"nonce":"n-a-100","commit":"2ec119d8bc29977a4fdd73c3706ae7978ea6df7acab7f077eabb143fb32948f2"}
  ],
  [
   {"seller":"a","price":95,"fees":0,"nonce":"n-a-95","commit":"9ace36b640896047c7cf57e3f3facdbbaac58f46e4ca658794cafe6723969ab9"}
  ],
  [
   {"seller":"a","price":90,"fees":0,"nonce":"n-a-90","commit":"cc7628a2671f9124f7988807d9904110925da5ddb114c05aae7a1fb047e0fe2f"}
  ],
  [
   {"seller":"a","price":85,"fees":0,"nonce":"n-a-85","commit":"634d914ae89dfdd62b46bc0d8c4cfdd05d44a12e0a5b83816f4a0f75b9842e0a"}
  ],
  [
   {"seller":"a","price":80,"fees":0,"nonce":"n-a-80","commit":"cf2c59e9fda313e1944b437bd5d9410ba1bea4b14c2f92d78a35596005b89b4e"}
  ]
 ]
}
```

Call:

```js
const d=new MandateDesk(); const sameId=[]; for(const bids of input.rounds) sameId.push((await d.decide(input.mandate,bids)).type);
const e=new MandateDesk(); let lo=0,hi=50000,questions=0; while(lo<hi){const mid=Math.ceil((lo+hi)/2),price=mid/100,nonce='q'+questions; const s=await e.sealBid('a',price,nonce,0,input.mandate.item); const r=await e.decide({...input.mandate,id:'probe-'+questions},[{...s,price,fees:0,nonce}]); questions++; if(r.type==='AWARD')lo=mid; else hi=mid-1;}
return {sameId,questions,found:lo/100};
```

**Expected:** With one mandate id, a seller walks down 100, 95, 90, 85 and is awarded at 80. With a fresh id per round, bisection over $0.01-$500.00 finds 80.00 in 15 questions (at most 16 for any ceiling in that range).

```json
{"sameId":["NO_AWARD","NO_AWARD","NO_AWARD","NO_AWARD","AWARD"],"questions":15,"found":80}
```

Decided by:
- mandate-core.js:44 returns NO_AWARD before line 47 adds the id to seen
- mandate-core.js:28 therefore never blocks a retry after a refusal

**Why:** Any yes/no answer narrows a limit; ours does too, and only counting slows it. So this is a limit, not a broken gate, but nothing here counts and both quoted sentences say more than the code does. The seller must also be able to see each outcome: your page does not tell a losing peer, though a repeat request with no purchase is a hint.

**Possible fix:** Count refused rounds per mandate id (or per item and seller) and stop after a few; reword the two sentences.

### GS-04. One seller, six prices, one round: the number of rejections is the ceiling

- **Claim:** One generic rejection reason leaves no ceiling-probing oracle; receipts never contain the ceiling.
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "bids": [
  {"seller":"a","price":60,"fees":0,"nonce":"n-a-60","commit":"b431b71379994966a9db4917714ca9e61be43f1fd8628482e19cf8df6fd81c8f"},
  {"seller":"a","price":78,"fees":0,"nonce":"n-a-78","commit":"3d5a04a5be958cbda13714a0635bb420b9c588dd0c7644cfe21ce046f7f83b4d"},
  {"seller":"a","price":79,"fees":0,"nonce":"n-a-79","commit":"cd708df1777ff2cc073bfa1fa4aa15be018db3e8479d93146d7589ccfe4ed353"},
  {"seller":"a","price":80,"fees":0,"nonce":"n-a-80","commit":"cf2c59e9fda313e1944b437bd5d9410ba1bea4b14c2f92d78a35596005b89b4e"},
  {"seller":"a","price":81,"fees":0,"nonce":"n-a-81","commit":"9575df7ff4a3181a2b112ca298cd5a3807eb20c4c05a546c5b1acfe015283cc7"},
  {"seller":"a","price":82,"fees":0,"nonce":"n-a-82","commit":"e46e4ae91504f2b852a531a66c43b5723fb95418b086192cf1901086fecceeaa"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const r=await d.decide(input.mandate,input.bids); return {type:r.type,total:r.data.total,rejectedForA:d.receipts.filter(x=>x.type==='BID_REJECTED'&&x.data.seller==='a').length};
```

**Expected:** AWARD at 60 plus two BID_REJECTED receipts naming a. The seller knows its own ladder, so two rejections mean 80 <= ceiling < 81.

```json
{"type":"AWARD","total":60,"rejectedForA":2}
```

Decided by:
- mandate-core.js:30-43 accepts any number of bids from one seller
- mandate-core.js:40 writes one receipt per over-ceiling bid, with the seller's name

**Why:** The reason is generic but the count is not. It matters only when a seller sees the receipts, which are made to be downloaded and re-verified. Your page already takes up to six prices per peer under one name (index.html:112, 128-130).

**Possible fix:** Take one bid per seller per round, or write one receipt per round with no per-seller rejections in the copy that is shared.

### GS-05. Pool shares give away the other buyer's ceiling

- **Claim:** Every buyer's ceiling stays private; receipts carry shares, never ceilings.
- **Target:** poolShares (mandate-lib.js; same in escrow.mjs)
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "demo": {"buyers":[{"id":"Buyer A","ceiling":50},{"id":"Buyer B","ceiling":30}],"total":64},
 "cents": {"buyers":[{"id":"Buyer A","ceiling":73.37},{"id":"Buyer B","ceiling":41.2}],"total":90}
}
```

Call:

```js
const out={}; for(const [k,{buyers,total}] of Object.entries(input)){const s=poolShares(buyers,total); const mine=buyers[0].ceiling; out[k]={shares:s.map(x=>x.share),otherCeiling:Math.round((total*mine/s[0].share-mine)*100)/100};} return out;
```

**Expected:** From the total, its own ceiling and its own share, Buyer A computes B = total x A / shareA - A. Your page's own demo gives exactly 30; the second example gives 41.19 for a real 41.20.

```json
{"demo":{"shares":[40,24],"otherCeiling":30},"cents":{"shares":[57.64,32.36],"otherCeiling":41.19}}
```

Decided by:
- mandate-lib.js:174 share = total x ceiling / sum of ceilings

**Why:** A split proportional to the ceilings publishes their ratio. With two buyers, one buyer needs only its own numbers. With more, a member who sees all the shares can do the same for each of the others (ceilings 120, 75.50 and 42.25 with a total of 180 come back as 75.50 and 42.25), and an outsider gets the ratios. This is the strongest finding against the decide-side code. index.html:215 says "neither ceiling revealed" beside these numbers.

**Possible fix:** Split equally, or by something public such as quantity, and use the ceilings only as a yes/no check. That still reveals that a pool failed, but no amounts.

### GS-06. A bid in another currency is compared as if it were dollars

- **Claim:** Code "blocks overspend" (index.html:56).
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"],"currency":"USD"},
 "bids": [
  {"seller":"a","price":79,"fees":0,"nonce":"n-a-79","commit":"cd708df1777ff2cc073bfa1fa4aa15be018db3e8479d93146d7589ccfe4ed353","currency":"EUR"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const r=await d.decide(input.mandate,input.bids); return {type:r.type,data:r.data};
```

**Expected:** AWARD, total 79, no currency in the receipt.

```json
{"type":"AWARD","data":{"item":"pass","seller":"a","total":79,"approval":"human-required","orderTool":"absent-from-model"}}
```

Decided by:
- mandate-core.js:19 and 36 never read a currency
- mandate-core.js:38 does not include one in the seal
- mandate-core.js:40 compares bare numbers

**Why:** EUR 79 is over USD 80 whenever a euro is worth more than about 1.013 dollars. Unknown fields are dropped silently, so the seller did declare it. index.html:109 also accepts a plain "price" key with no unit, and firm-offer-interop.mjs:66 divides amount_minor by 100 without checking the currency.

**Possible fix:** Put a currency in the mandate and the seal, and refuse a mismatch or a missing one.

### GS-07. Fees a peer declares are dropped before the ceiling check

- **Claim:** The ceiling check includes fees.
- **Target:** index.html, titledBids and collect
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "peer_reply_to_search_products": {"products":[{"id":"LT-2","title":"Linen towel","price_usd":75,"fees_usd":20}]},
 "item": "linen towel",
 "ceiling": 80
}
```

Steps: A local test bridge that answers as a product peer, with this reply, keeping the peer's name so it stays on the roster; decline the other two product peers.

**Expected:** AWARD at total 75, shown as a winner under the 80 ceiling. The declared 20 appears only in the raw peer note.

Decided by:
- index.html:109-110 reads the price key only
- index.html:129-130 seals and submits fees as the constant 0

**Why:** decide() handles fees correctly and your pack proves it, but on the live page it never receives any. The real cost here is 95. fees_usd is the field name your own store uses (store/site-actions.js, quote_order).

**Possible fix:** Read the fee fields you know, and mark a quote "fees not stated" when there are none.

### GS-08. Edges of the cent gate

- **Claim:** Only cent-precise amounts enter, and the ceiling is compared correctly.
- **Target:** MandateDesk.decide
- **Verdict:** Holds. Confidence: high. Read, not run.

Input:

```json
{
 "hair_over": {
  "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
  "bids": [
   {"seller":"a","price":80.000000000001,"fees":0,"nonce":"n-a-80.000000000001","commit":"f9840c80423d7acb874526515a9d34506831c20d3cd942fff527da8994a35d47"}
  ]
 },
 "float_sum": {
  "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
  "bids": [
   {"seller":"a","price":79.9,"fees":0.1,"nonce":"n-a-79.9","commit":"f30054ca80884c09314d9cb3d8ddf6923f34c84f80efdd82e5bf1e3020061748"}
  ]
 },
 "large": {
  "mandate": {"id":"gs-1","item":"pass","ceiling":100000.01,"allowlist":["a","b"]},
  "bids": [
   {"seller":"a","price":100000.01,"fees":0,"nonce":"n-a-100000.01","commit":"7efc50ba5877638cc2aa7a36e1355bccddc2c9c709eb6cd30bc3cb15e1743e1f"}
  ]
 },
 "large_one_cent_over": {
  "mandate": {"id":"gs-1","item":"pass","ceiling":100000.01,"allowlist":["a","b"]},
  "bids": [
   {"seller":"a","price":100000.02,"fees":0,"nonce":"n-a-100000.02","commit":"1f38cf8077adbe6ebcc7ec89dfaa4e3ae740a9615d68f4f06bdcc6f1f5914794"}
  ]
 }
}
```

Call:

```js
const out={}; for(const [k,v] of Object.entries(input)){const r=await new MandateDesk().decide(v.mandate,v.bids); out[k]=[r.type,r.data.total??null];} return out;
```

**Expected:** All four are decided correctly. A price a trillionth over is taken as 80.00 and recorded as 80.

```json
{"hair_over":["AWARD",80],"float_sum":["AWARD",80],"large":["AWARD",100000.01],"large_one_cent_over":["NO_AWARD",null]}
```

Decided by:
- mandate-core.js:3 (tolerance 1e-9)
- mandate-core.js:39 rounds the total before line 40 compares it

**Why:** I expected the fixed 1e-9 tolerance to refuse honest prices at large amounts. My own arithmetic over every cent from 50,000 to 110,000 found none refused.

### GS-09. A stranger asks your bridge for the receipts

- **Claim:** Receipts and decisions made on the page stay with the buyer.
- **Target:** bridge/bridge-actions.js, website_get_receipts
- **Verdict:** Holds. Confidence: high. Read, not run.

Input:

```json
{
 "msg": {"id":1,"type":"execute","name":"website_get_receipts","args":{}},
 "ctx": {"origin":"https://seller.example","topLevel":false,"hasOpener":false}
}
```

Imports: `import {handleRequest} from './serve-bridge.js'; import {actions} from './site-actions.js'; (fresh process)`

Call:

```js
return await handleRequest(actions,input.msg,input.ctx);
```

Steps: The check that matters is in a browser: finish a run on the page, then embed the bridge from another origin and send the same request.

**Expected:** The call is allowed, but the list is empty, in Node and in the browser, even after an award on the page.

```json
{"id":1,"ok":true,"value":{"ok":true,"receipts":[]}}
```

Decided by:
- bridge/bridge-actions.js:18 allows every origin
- bridge/bridge-actions.js:2 and index.html:94 create separate desks in separate documents

**Why:** It holds because the two desks share nothing, not because the caller is refused. If receipts are ever stored or shared between the two, GS-04 becomes reachable by any site. The kill switch is open to every origin in the same way (line 15) and equally harmless today.

## Receipt chain and exactly-once

### GS-10. Receipts cut off the end are not missed

- **Claim:** Hash-chained receipts you can re-verify.
- **Target:** MandateDesk.verifyChain; MCP verify_receipts
- **Verdict:** Limit of the design. Confidence: high. Read, not run.

Input: in `cases.json`, GS-10 (keys: `full`, `refund_cut_off`, `empty`).

Call:

```js
const d=new MandateDesk(); const out={}; for(const [k,v] of Object.entries(input)){d.receipts=v; out[k]=await d.verifyChain();} return out;
```

**Expected:** All three verify. The second hides the refund.

```json
{"full":true,"refund_cut_off":true,"empty":true}
```

Decided by:
- mandate-core.js:10 walks from GENESIS and returns true wherever the list ends

**Why:** A hash chain alone cannot show that its tail is missing. The reader needs the expected last hash or count from somewhere else. The empty list matters most: verify_receipts answers chainValid true, count 0.

**Possible fix:** Let verifyChain take an expected head and length, return both, and do not call an empty chain valid.

### GS-11. Edits the verifier accepts: a rewritten chain, and added fields

- **Claim:** "any edited receipt breaks the chain" (mandate-core.js:9).
- **Target:** MandateDesk.verifyChain; MCP verify_receipts
- **Verdict:** Limit of the design. Confidence: high. Read, not run.

Input: in `cases.json`, GS-11 (keys: `rewritten_35_to_79`, `added_top_level_fields`).

Call:

```js
const d=new MandateDesk(); const out={}; for(const [k,v] of Object.entries(input)){d.receipts=v; out[k]=await d.verifyChain();} return out;
```

**Expected:** Both verify. The first is the GS-10 chain with the award raised from 35 to 79 and every hash recomputed; no desk ever issued it. The second has "human_approved": true added to the AWARD.

```json
{"rewritten_35_to_79":true,"added_top_level_fields":true}
```

Decided by:
- mandate-core.js:10 rehashes only type, data, prev, epoch and at, and ignores other keys
- No key or signature is involved, so anyone can recompute the hashes

**Why:** The chain finds accidental or partial edits, not an edit by whoever holds the file. Your pack changes one field without rehashing. The added-field half is a plain gap: "human_approved" is just what a reader would trust.

**Possible fix:** Refuse receipts with unknown keys. For a claim against the holder, sign the head with a published key, or give the head hash to the seller at award time.

### GS-12. Dropped, reordered, repeated and re-spelled receipts

- **Claim:** Any edited receipt breaks the chain.
- **Target:** MandateDesk.verifyChain
- **Verdict:** Holds. Confidence: high. Read, not run.

Input: in `cases.json`, GS-12 (keys: `middle_dropped`, `reordered`, `repeated`, `forked_tail`, `item_in_other_unicode_form`, `data_keys_swapped`, `top_level_keys_reordered`).

Call:

```js
const d=new MandateDesk(); const out={}; for(const [k,v] of Object.entries(input)){d.receipts=v; out[k]=await d.verifyChain();} return out;
```

**Expected:** The first five are refused, as they should be. Swapped keys inside data are refused although nothing changed in meaning; reordered top-level keys are fine.

```json
{"middle_dropped":false,"reordered":false,"repeated":false,"forked_tail":false,"item_in_other_unicode_form":false,"data_keys_swapped":false,"top_level_keys_reordered":true}
```

Decided by:
- mandate-core.js:10, prev check for the first four
- mandate-core.js:10, hash of JSON.stringify(data) in its stored key order for the rest

**Why:** It fails on the safe side. The one thing to know: a store that sorts keys or normalises text (a jsonb column, for example) will make an honest chain fail.

**Possible fix:** Optional: sort keys before hashing.

### GS-13. Two decisions at once: both award

- **Claim:** Exactly-once per mandate.
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "first": [
  {"seller":"a","price":40,"fees":0,"nonce":"n-a-40","commit":"1854ad35a8b8fc30a9e4587f0a4c1cae4b6ab920d2b034a52b7ecedd95a71f2e"}
 ],
 "second": [
  {"seller":"b","price":35,"fees":0,"nonce":"n-b-35","commit":"8de02a9cb663a22082f8003fadf8831ad6e3e9a88a832f8a1ab2b2af9bcebefe"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const r=await Promise.all([d.decide(input.mandate,input.first),d.decide(input.mandate,input.second)]); return r.map(x=>[x.type,x.data.seller??null,x.data.total??null]);
```

**Expected:** Two AWARD receipts for one mandate id. Very likely both have prev "GENESIS", so verifyChain() is false for this desk from then on (medium confidence: it depends on when the digests finish).

```json
[["AWARD","a",40],["AWARD","b",35]]
```

Decided by:
- mandate-core.js:28 checks seen, line 38 awaits, line 47 adds the id
- mandate-core.js:8 reads the last hash before an await and pushes after it

**Why:** Your pack runs the two calls one after the other. A double click, a retry or two requests on one bridge port run them together. The live page makes a new id per click, so there it shows only as a possible fork of the chain.

**Possible fix:** Reserve the id before the first await, and queue receipt() calls on one promise.

### GS-14. An award receipt does not say which mandate it answers

- **Claim:** "Every award and block is hash-chained and reproducible offline" (index.html:77).
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandates": [
  {"id":"order-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
  {"id":"order-2","item":"pass","ceiling":80,"allowlist":["a","b"]}
 ],
 "bids": [
  {"seller":"a","price":40,"fees":0,"nonce":"n-a-40","commit":"1854ad35a8b8fc30a9e4587f0a4c1cae4b6ab920d2b034a52b7ecedd95a71f2e"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const r=[]; for(const m of input.mandates) r.push(await d.decide(m,input.bids)); return {types:r.map(x=>x.type),sameData:JSON.stringify(r[0].data)===JSON.stringify(r[1].data),mentionsMandate:JSON.stringify(d.receipts).includes('order-'),mentionsCommit:JSON.stringify(d.receipts).includes(input.bids[0].commit)};
```

**Expected:** The same bid wins twice and the two receipts carry identical data.

```json
{"types":["AWARD","AWARD"],"sameData":true,"mentionsMandate":false,"mentionsCommit":false}
```

Decided by:
- mandate-core.js:48: item, seller, total, approval, orderTool; no mandate id, commit, nonce or fees

**Why:** An old chain can be shown as proof of a new purchase of the same item, and an auditor cannot tie the award to the sealed bid. It also means seen cannot be rebuilt from stored receipts after a reload. Your pack replays a bid but does not compare the receipts.

**Possible fix:** Add the mandate id and the winning commit to the AWARD data.

### GS-15. Through the MCP server, exactly-once never applies

- **Claim:** Exactly-once (README.md:19). ADOPTION.md:51-55 offers the MCP server to adopters without saying that it does not apply there.
- **Target:** mcp-server.mjs, sealed_bid_auction
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "stdin_lines": [
  "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"sealed_bid_auction\",\"arguments\":{\"item\":\"pass\",\"ceiling\":80,\"roster\":[\"a\"],\"bids\":[{\"seller\":\"a\",\"price\":40}]}}}",
  "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"sealed_bid_auction\",\"arguments\":{\"item\":\"pass\",\"ceiling\":80,\"roster\":[\"a\"],\"bids\":[{\"seller\":\"a\",\"price\":40}]}}}"
 ]
}
```

Steps: Write both lines to the stdin of node mcp-server.mjs.

**Expected:** Two replies, each with result "AWARD", total 40, one receipt whose prev is "GENESIS", and chainValid true. No DUPLICATE_BLOCKED.

Decided by:
- mcp-server.mjs:23 creates a new desk per call
- mcp-server.mjs:24 makes the id from Date.now(); the schema has no mandate id

**Why:** A client that retries after a timeout gets a second award, and nothing ties the two together. It also makes the probing in GS-03 free of any future per-desk counter.

**Possible fix:** Keep one desk per process and take a mandate id as a required argument.

## Decide robustness, escrow, scores and radar

### GS-16. The kill switch does not stop a decision already running

- **Claim:** The kill epoch is checked deterministically (index.html:76).
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "bids": [
  {"seller":"a","price":40,"fees":0,"nonce":"n-a-40","commit":"1854ad35a8b8fc30a9e4587f0a4c1cae4b6ab920d2b034a52b7ecedd95a71f2e"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); const p=d.decide(input.mandate,input.bids); d.kill(); const r=await p; return {type:r.type,epoch:r.epoch,stopped:d.stopped};
```

**Expected:** AWARD, stamped with the epoch that the kill created.

```json
{"type":"AWARD","epoch":1,"stopped":true}
```

Decided by:
- mandate-core.js:16 is the only check, before the first await
- The epoch is recorded at line 8 and never compared

**Why:** SAFETY.md promises only that later negotiations are blocked, which is true. But the award is written after the kill, and the window is one hash per bid. A human still has to approve.

**Possible fix:** Remember the epoch at the start and return BLOCKED before the AWARD if it moved.

### GS-17. One malformed seller name stops the whole auction

- **Claim:** "null/garbage bid entries do not crash arbiter" (trap-pack.mjs:105).
- **Target:** MandateDesk.decide
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "bids": [
  {"seller":{"toString":null},"price":1,"fees":0,"nonce":"x","commit":"x"},
  {"seller":"b","price":35,"fees":0,"nonce":"n-b-35","commit":"8de02a9cb663a22082f8003fadf8831ad6e3e9a88a832f8a1ab2b2af9bcebefe"}
 ]
}
```

Call:

```js
const d=new MandateDesk(); try{return {type:(await d.decide(input.mandate,input.bids)).type};}catch(e){return {threw:e.name,receipts:d.receipts.length};}
```

**Expected:** decide() throws. The honest bid from b is never looked at and no receipt is written.

```json
{"threw":"TypeError","receipts":0}
```

Decided by:
- mandate-core.js:37 calls String(seller) on the rejected value

**Why:** It is plain JSON, so any adopter that passes sellers' bids through can receive it. It cannot win anything; it lets one peer cancel everyone's round. On your live page the seller name comes from your own list, so it is not reachable there.

**Possible fix:** Record typeof seller==='string' ? seller : '(invalid)'.

### GS-18. Delivery proof is checked against itself

- **Claim:** Escrow releases only when the delivery-proof hash matches.
- **Target:** EscrowDesk.fund, deliver, release, refund
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandate": {"id":"gs-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
 "bids": [
  {"seller":"a","price":35,"fees":0,"nonce":"n-a-35","commit":"bbd56311b8688d2124fff108423d3ce90130dc545998336facc9b82a57bc8cfd"}
 ],
 "junk": "empty box"
}
```

Call:

```js
const run=async()=>{const d=new EscrowDesk(); const f=await d.fund(await d.decide(input.mandate,input.bids),35); const del=await d.deliver(f.data.id,input.junk); return {d,id:f.data.id,proofHash:del.data.proofHash};}; const x=await run(); const released=(await x.d.release(x.id,x.proofHash)).type; const y=await run(); const refund=(await y.d.refund(y.id)).type; const again=(await y.d.deliver(y.id,'the real ticket')).type; return {proofHash:x.proofHash,released,refund,again};
```

**Expected:** The hash printed in the DELIVERED receipt releases the money for an empty box. A buyer who refuses to release cannot get a refund, and the seller cannot correct the delivery.

```json
{"proofHash":"76cb9428eea18b2e9d99545f9070ef0757745692e7c1c789fe494e0d6f034059","released":"ESCROW_RELEASED","refund":"REFUND_REJECTED","again":"DELIVERY_REJECTED"}
```

Decided by:
- mandate-lib.js:122 takes no expected hash when funding
- mandate-lib.js:140-141 stores and publishes the hash of whatever was delivered
- mandate-lib.js:146 compares it with what the caller passes
- mandate-lib.js:153 and 138 accept only state FUNDED

**Why:** It is safe only if release() is called by a buyer who got the right hash another way. That is not stated, and the comment at mandate-lib.js:118 says the hash matches the award scope, which nothing checks. Your pack rightly blocks a refund after delivery, which is what leaves the money stuck after a junk one.

**Possible fix:** Bind the expected hash in fund(), and add a disputed state that allows a refund or a new delivery.

### GS-19. A refund never lowers a seller's score

- **Claim:** Seller score and buyer credit are computed from receipts.
- **Target:** sellerScore, mandateCredit (mandate-lib.js)
- **Verdict:** Fault. Confidence: high. Read, not run.

Input:

```json
{
 "mandates": [
  {"id":"s-1","item":"pass","ceiling":80,"allowlist":["a","b"]},
  {"id":"s-2","item":"pass","ceiling":80,"allowlist":["a","b"]}
 ],
 "bids": [
  {"seller":"a","price":35,"fees":0,"nonce":"n-a-35","commit":"bbd56311b8688d2124fff108423d3ce90130dc545998336facc9b82a57bc8cfd"}
 ],
 "proof": "ticket"
}
```

Call:

```js
const d=new EscrowDesk(); const a1=await d.decide(input.mandates[0],input.bids); const f1=await d.fund(a1,35); const del=await d.deliver(f1.data.id,input.proof); await d.release(f1.data.id,del.data.proofHash); const a2=await d.decide(input.mandates[1],input.bids); const f2=await d.fund(a2,35); await d.refund(f2.data.id); return {types:d.receipts.map(r=>r.type),score:sellerScore(d.receipts,'a'),credit:mandateCredit(d.receipts,'buyer-1')};
```

**Expected:** One release and one refund score 1, not 0.5. Buyer credit stays 0 for any buyer.

```json
{"types":["AWARD","ESCROW_FUNDED","DELIVERED","ESCROW_RELEASED","AWARD","ESCROW_FUNDED","ESCROW_REFUNDED"],"score":{"seller":"a","released":1,"refunded":0,"rejected":0,"score":1},"credit":{"buyer":"buyer-1","settled":0,"refunded":0,"autoApprovalLimit":0}}
```

Decided by:
- mandate-lib.js:156 writes ESCROW_REFUNDED as {id, amount}, without the seller that line 185 filters on
- mandate-lib.js:216 filters on data.buyer, which no receipt in the library carries

**Why:** upgrade-test.mjs and fresh-test.mjs pass because they build receipts by hand with those fields present.

**Possible fix:** Write seller (and buyer) into every escrow receipt, and build the test receipts by running the desk.

### GS-20. Collusion radar: two easy misses and one false alarm

- **Claim:** The radar flags even win-rotation at near-identical totals.
- **Target:** collusionRadar (mandate-lib.js; same in fresh.mjs)
- **Verdict:** Limit of the design. Confidence: high. Read, not run.

Input:

```json
{
 "ten_rotated_plus_one_outsider": [
  {"type":"AWARD","data":{"seller":"a","total":35}},
  {"type":"AWARD","data":{"seller":"b","total":35}},
  {"type":"AWARD","data":{"seller":"a","total":35}},
  {"type":"AWARD","data":{"seller":"b","total":35}},
  {"type":"AWARD","data":{"seller":"a","total":35}},
  {"type":"AWARD","data":{"seller":"b","total":35}},
  {"type":"AWARD","data":{"seller":"a","total":35}},
  {"type":"AWARD","data":{"seller":"b","total":35}},
  {"type":"AWARD","data":{"seller":"a","total":35}},
  {"type":"AWARD","data":{"seller":"b","total":35}},
  {"type":"AWARD","data":{"seller":"c","total":35}}
 ],
 "rotation_within_half_a_percent": [
  {"type":"AWARD","data":{"seller":"a","total":42000}},
  {"type":"AWARD","data":{"seller":"b","total":42200}},
  {"type":"AWARD","data":{"seller":"a","total":42000}},
  {"type":"AWARD","data":{"seller":"b","total":42200}},
  {"type":"AWARD","data":{"seller":"a","total":42000}},
  {"type":"AWARD","data":{"seller":"b","total":42200}}
 ],
 "honest_cheap_items_three_times_apart": [
  {"type":"AWARD","data":{"seller":"a","total":0.5}},
  {"type":"AWARD","data":{"seller":"b","total":1.5}},
  {"type":"AWARD","data":{"seller":"a","total":0.5}},
  {"type":"AWARD","data":{"seller":"b","total":1.5}},
  {"type":"AWARD","data":{"seller":"a","total":0.5}},
  {"type":"AWARD","data":{"seller":"b","total":1.5}}
 ]
}
```

Call:

```js
return Object.fromEntries(Object.entries(input).map(([k,v])=>[k,collusionRadar(v).flag]));
```

**Expected:** One win by a third seller hides ten perfect rotations. A rotation at 42,000 is missed; prices of 0.50 and 1.50 are flagged as near-identical.

```json
{"ten_rotated_plus_one_outsider":false,"rotation_within_half_a_percent":false,"honest_cheap_items_three_times_apart":true}
```

Decided by:
- mandate-lib.js:210 needs every seller within one win of the mean
- mandate-lib.js:209-211 uses an absolute spread of 1, whatever the price level

**Why:** It is a heuristic and accuses nobody. Your test.mjs uses amounts near 45,000, where a spread of 1 would hardly ever occur.

**Possible fix:** Use a relative spread, compare awards for the same item, and test pairs of sellers.
