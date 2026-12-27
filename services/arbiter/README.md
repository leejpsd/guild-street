# Guild Street arbiter

A buyer wants a bundle from one to four independent sellers, each on its own site: a room
and a guided walk, or the parts of one job. This arbiter settles one price and one set of
terms for every seller at once, trading price against the deadline, an upfront share,
revisions, portfolio use and a non-refundable payment. No receipt states either side's
limit, except the budget when no 2.5% step fits. It is small, deterministic and
replaceable: pure functions (`src/deal.js` for any sellers, `src/settle.js` for a Guild
Street team, both on `src/core.js`) with their clock, network, keys and attempt counters
passed in, and a thin HTTP adapter (`server.mjs`) with no framework and no dependencies.

Two endpoints settle:

- **`POST /deal`** (rules version 4, receipt `guild-arbiter-receipt/4`) takes any seller
  that publishes an `offer.json` and, optionally, sealed terms. A Guild Street member's
  `member.json` is read as one kind of seller. See "POST /deal: any sellers".
- **`POST /settle`** (rules version 3, receipt `guild-arbiter-receipt/3`) takes a Guild
  Street team, as the desk sends it. It is unchanged, byte for byte, by version 4; the
  rest of this paragraph and the sections from "The request" to "What it never returns"
  describe it.

Rules version 3 (`rulesVersion: "3"`, receipts `guild-arbiter-receipt/3`) sets a fair
price: every member gets the same discount off their public quote, at the public step of
2.5% nearest the point **halfway between the discount the budget needs and the most the
team's own terms allow**. The client and the team split the room between them. No receipt
states either side's limit, except the budget when no 2.5% step fits (see "How the price is
set, and why halfway"). The rest is version 2's: each package is quoted on its own and the
team is dated with the same code Guild Street's board runs (`src/schedule.js`), so the
board's dates and the signed dates agree, and a team may leave some packages out
(`notCovered`). The contract is `docs/08-member-reply-protocol.md`, sections 6 and 7; the
version 2 design and the worked scenes are in `planning/protocol-v2-proposal.md`.

It keeps no seller data. Each member publishes their private terms **on their own site**,
sealed to the arbiter's public key (`sealed-terms.json`, next to `member.json`). The
arbiter reads both from the member's site every time it settles, and works out every quote
itself with the same rules module the member sites run. A member hosted anywhere else is
treated the same way, and a member can seal to a different arbiter's key.

## Run it

From the repository root:

```shell
npm run keys:arbiter     # make development keys (once); writes shared/arbiter-keys.json
npm run build            # seals every member's terms to that key
npm run serve:arbiter    # http://127.0.0.1:8090, allowed to read sites on this machine
npm test                 # includes services/arbiter/tests/
```

`serve:arbiter` runs `node services/arbiter/server.mjs --port 8090 --allow-private-networks`.
Options:

| Option | Environment | What it does |
| --- | --- | --- |
| `--host` | | The address to listen on. Default `127.0.0.1`. |
| `--port` | | Default `8090`. |
| `--issuer <url>` | `ARBITER_ISSUER` | The address receipts name. Default `http://<host>:<port>/`. |
| `--allow-private-networks` | | Lets it read sites on `localhost`, `[::1]` or a private network. Local development only; without it those addresses are refused. |
| `--site <folder>`, `--no-site` | | The arbiter's own agentic site, served on the same origin (see "One origin"). Default `sites/arbiter/` in this repository. |
| `--client-ip-header <name>` | `ARBITER_CLIENT_IP_HEADER` | Behind a proxy that puts the visitor's address in a header (Fly.io: `Fly-Client-IP`), count the per-address limits by it. Never without such a proxy: a visitor could set the header themselves. |
| | `OTARI_API_KEY` | The model relay's provider key, a server secret. Without it the relay answers a chat by saying it is not set up, and the rest runs as usual. See "Paying for visitors' model calls". |
| | `LLM_RELAY_UPSTREAM_URL`, `LLM_RELAY_KEY_VARIABLE`, `LLM_RELAY_ORIGINS`, `LLM_RELAY_DEBUG_ERRORS` | The relay's provider, the variable its key is in, its page origins, and logging a provider's error reply. Same section. |
| | `LLM_RELAY_BACKUP_URL`, `LLM_RELAY_BACKUP_KEY_VARIABLE`, `LLM_RELAY_BACKUP_MODEL`, `LLM_RELAY_BACKUP_INPUT_PRICE`, `LLM_RELAY_BACKUP_OUTPUT_PRICE` | A second provider for the relay, asked when the first fails or stays silent for 8 seconds. None by default. See "A second provider". |

The private keys come from the environment or files (see "Keys"). Without them it does not
start.

### One origin

By default the server also serves `sites/arbiter/`, the arbiter's agentic site (landing
page, settle window, seal tool, examples), so in production the API, the rules, the window
and the issuer that receipts name are one address, `https://arbiter.guildstreet.site/`
(`planning/arbiter-service-design.md`, 7.3). The API routes below come first; every other
`GET` or `HEAD` path is a file of the site (`src/static-site.mjs`), with the headers
`tools/agentify/references/bundle_and_hosting.md` asks a host to send:

- `Access-Control-Allow-Origin: *` on the public bundle files only (`agent-manifest.json`,
  `guild_arbiter.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`,
  `.well-known/nsdeploy-agent.json`), read from the site's manifest, and on
  `.well-known/agent-phonebook.json`, the site's listing file for other directories
  (`tools/site-listings.mjs`);
- `runtime/sandbox-worker.js` with its `Content-Security-Policy`;
- every other file with the pages' own policy (`src/page-policy.mjs`): only this site's script
  files run, and nothing is framed. `examples/buyer.html` is one file to copy, so its script stays
  inside it, and its policy adds that script's SHA-256, worked out from the file as it is served;
- nothing that blocks framing, so other sites can load `bridge/action-bridge.html`;
- `registered-origins.json` with `Cache-Control: no-store`, so a team added to it can open
  the settle window as soon as the file is uploaded; every other file `no-cache` with an
  `ETag`, so browsers revalidate;
- `X-Content-Type-Options: nosniff`; paths outside the folder, and dot files other than
  `.well-known/`, refused.

`GET /` is then the landing page, unless the request asks for JSON
(`Accept: application/json`); `GET /api` is always the JSON index. The site's pages call
the API on the origin they were loaded from (`sites/arbiter/js/api.js`). Locally, the site
can still run on its own origin as well (`npm run serve:arbiter-site`, port 8091), calling
the API on 8090.

To try the request below, serve the three sample members it names, each in its own
terminal, next to the arbiter:

```shell
npm run serve:mina    # http://localhost:8081/
npm run serve:aiko    # http://localhost:8084/
npm run serve:jp      # http://[::1]:8085/
```

and post it (the same request is in `examples/request.json`):

```shell
curl -s -X POST http://127.0.0.1:8090/settle \
  -H "Content-Type: application/json" \
  --data @services/arbiter/examples/request.json
```

The answer is a signed receipt like the deal under "The answer". Its dates and amounts are
worked out from today, so they differ from that example, which was settled on Jan 4, 2027.
The other sample member, Tomás, serves with `npm run serve:tomas` (`http://[::1]:8083/`).
Each address may ask about the same team and the same kinds of work with 3 different
requests a day; sending exactly the same request again does not count (see "Limits on
trying again"). Restart the arbiter to reset the counts.

`POST /deal` takes the same members as sellers (each item `{id, size, label}`), and any
folder that holds an `offer.json`. The two sample sellers of the worked example, Harbor Inn
and Lantern Walks, have their own sites in `sites/arbiter-sellers/` (`npm run serve:harbor`,
`npm run serve:lantern`; their offers are copies of `tests/fixtures/`, sealed to the
development key by `npm run build`). `examples/deal-request.json` names them at `.example`
addresses, as the tests serve them; the arbiter's site (`sites/arbiter/`, "Try it" and
`examples/buyer.html`) sends the same request to their real addresses.

## Endpoints

Every answer carries `Access-Control-Allow-Origin: *`, so a page on any origin can call it,
except the model relay under `/llm/v1`, which answers Guild Street's own pages only (see
"Paying for visitors' model calls"). Nothing uses cookies or credentials.

| Method and path | What it does |
| --- | --- |
| `GET /api` | What this is, the other addresses, both rules versions and the limits. Also `GET /` when the server serves no site, or when the request asks for JSON. |
| `GET /` and every other path | With the site (the default): the arbiter's agentic site, `sites/arbiter/` (see "One origin"). |
| `GET /keys` | The public key set: the sealing key (`use: "enc"`) and the signing key (`use: "sig"`). |
| `GET /rules` | The rules it applies, in plain words, written from the same constants the code uses (`src/policy.js`): version 4, with version 3 as its Guild Street case. |
| `POST /deal` | Settle one deal between a buyer and one to four sellers. Answers with a signed receipt `/4`. |
| `POST /quote` | The sellers' public prices and dates for a deal request. Reads no budget and opens no sealed terms. |
| `POST /check-seller` | Whether a seller's folder is ready: its public file, and the state of its sealed terms. |
| `POST /settle` | Settle terms for a Guild Street team. Answers with a signed receipt `/3`. |
| `POST /verify` | Check a receipt's signature. The same check `src/verify.js` does offline. Answers `{ok: true, id}`, with the `id` of the receipt it checked, or `{ok: false, reason}`. When a field is written twice in the body, only the last one is read and checked. |
| `POST /llm/v1/chat/completions`, `GET /llm/v1/models` | The model relay Guild Street pays for, for Guild Street's own pages. See "Paying for visitors' model calls". |

The server logs one line per request: method, path, status, time and the calling page's
origin (the `Origin` header, when it is an http or https origin, so the log shows which
sites call it). For `POST /deal` it adds `via=<origin>` when the body carries a `via` that
is an origin: the arbiter's own settle window puts there the site whose visitor opened it
(design 7.2). `via` is written to the log and used for nothing else; any caller can put
anything there, and it is not part of the request the receipt records or the attempt
fingerprint. Never a body, never an IP address.

## POST /deal: any sellers

Rules version 4 (`planning/arbiter-service-design.md`, section 2). The price is version 3's
`splitPrice`, unchanged: one discount off every seller's public price, at the 2.5% step
nearest halfway between the discount the budget needs and the most every seller allows.
All sellers settle together or none does.

### The deal request

```json
{
  "format": "guild-arbiter-deal/1",
  "sellers": [
    {"site": "https://harbor-inn.example/deals/",
     "items": [{"id": "room-night", "quantity": 2}, {"id": "breakfast", "quantity": 4}]},
    {"site": "https://lantern-walks.example/",
     "items": [{"id": "harbor-walk", "quantity": 2}]}
  ],
  "deadline": null,
  "nonce": "Zt3c0rV9mQ1x",
  "mandate": {
    "budgetCap": {"amount": 305, "currency": "EUR"},
    "canGive": {"upfront": {"upToPct": 100}, "nonRefundable": false}
  }
}
```

The same request is `examples/deal-request.json` (a test keeps the two the same, and settles
it to the figures below).

| Field | Rule |
| --- | --- |
| `format` | Optional; when given, exactly `guild-arbiter-deal/1`. |
| `sellers` | 1 to 4. `site` is the folder that holds the seller's files: http or https, no user name or password, at most 200 characters. Each site once. |
| `sellers[].items` | 1 to 8 per seller, 12 in all, each id once per seller. For a seller with an `offer.json`: `{id, quantity}`, quantity 1 to the item's `maxQuantity` (1 when not given). For a Guild Street member: `{id, size, label}`, as in a team's scope: the kind, its size, and an optional label (at most 60 characters, no digit, no currency sign) read against the member's `labelRules`. A kind appears once in a deal. |
| `deadline` | Optional `YYYY-MM-DD` or `null`, with the same checks as `/settle`. Without it nothing is checked against a date, rush never applies, and the `deadline` term is not used. |
| `nonce` | Optional, 8 to 64 characters of `A-Z a-z 0-9 _ -`. Copied into the receipt, so a caller can tell its receipt from a replayed one. It is not part of the question: a new nonce is not a new question for the attempt limits. |
| `mandate.budgetCap` | As for `/settle`: a positive amount with at most two decimals, and its currency. Every seller must price in it; the arbiter does not convert. |
| `mandate.canGive` | Keyed by term id, all optional: `deadline: {extraDays}` (0 to 90), `upfront: {upToPct}` (0 to 100), `revisions`, `portfolio`, `nonRefundable` (true or false). Any other key is refused with `400`, so an old `/settle`-shaped allowance (`extraDays`, `upfrontUpToPct`) is never silently dropped. |

Any other field is dropped unread: a price, hours, a floor or a date in the request has no
effect. Which kind of seller a folder holds: the arbiter reads `offer.json`; on `404` it
reads `member.json`.

### The seller's files

**`offer.json`**, public, in the seller's folder (`src/offer-data.js` checks it; it has no
imports, so a seal tool can run the same checks in a browser):

```json
{
  "format": "guild-arbiter-offer/1",
  "id": "harbor-inn",
  "name": "Harbor Inn",
  "sample": true,
  "page": "https://harbor-inn.example/",
  "currency": "EUR",
  "timezone": "Europe/Lisbon",
  "terms": ["upfront", "nonRefundable"],
  "items": [
    {"id": "room-night", "label": "Double room, one night", "price": 120, "maxQuantity": 7},
    {"id": "breakfast", "label": "Breakfast for one", "price": 14, "maxQuantity": 28}
  ],
  "validUntil": "2027-01-31"
}
```

| Field | Rule |
| --- | --- |
| `format` | Exactly `guild-arbiter-offer/1`. |
| `id` | 2 to 30 lowercase letters, digits and `-`, starting with a letter. Sealed terms are bound to it. |
| `name` | 1 to 80 characters on one line. |
| `sample` | Required, true or false. Receipts copy it, so a page can say "Sample". |
| `page` | Optional https address of the seller's own page, at most 200 characters. |
| `currency` | ISO 4217. |
| `timezone` | IANA time zone. "Today", for ready dates and `validUntil`, counts in it. |
| `terms` | The terms (below) that apply to this seller, each once. `deadline` only when an item gives `readyInDays`. A term not listed never changes this seller's terms, and its sealed terms may not give a discount for it. |
| `items` | 1 to 20. `id`: 1 to 40 lowercase letters, digits and `-`, starting with a letter, each once. `label`: 1 to 60 characters on one line, no currency sign (digits allowed). `price`: positive, at most two decimals, at most 1,000,000. `maxQuantity`: 1 to 99, default 1. `readyInDays`: optional, 0 to 365: ready that many days after the seller's today. |
| `validUntil` | Optional date. After it the arbiter refuses the offer (`422 offer-expired`). |

Other fields are allowed and ignored. The whole file is hashed for the sealed-terms binding,
so any edit means sealing again. At most 64 KB.

**`sealed-terms.json`**, next to it: the same envelope as a member's (`guild-sealed-terms/1`,
see "Sealed terms"), bound to the offer's `id` (as `handle`) and the digest of `offer.json`
(as `publicSha256`). The plaintext:

```json
{
  "handle": "harbor-inn",
  "floor": {"room-night": 104, "breakfast": 12},
  "concessions": {
    "upfront": {"minPct": 100, "discountPct": 4},
    "nonRefundable": {"discountPct": 6}
  }
}
```

- `floor`: the lowest unit price per item id. An item with no floor has none below its public
  price; a floor above the public price counts as the public price.
- `concessions`: keyed by term id, only terms the offer lists. `deadline` takes `minDays` (1 to
  90 spare days after the seller's latest ready date), `upfront` takes `minPct` (1 to 100),
  the others only `discountPct`. Each discount is a whole number from 1 to 50; together at most
  90.
- The seller's minimum is the sum of floor times quantity, less the discounts its concessions
  give for the agreed terms, rounded up to the cent.

With no `sealed-terms.json` (which answers mean that: "Errors" below), or one sealed to another
arbiter's key, nothing comes off a seller's public prices.

**A Guild Street member** is a seller whose folder has `member.json` and no `offer.json`:

| General | Guild Street member |
| --- | --- |
| Item and public price | Package kind and size; hours times the public rate, plus rush (`members/template/member-rules.js`) |
| `readyInDays` | The member's schedule, through `src/schedule.js` (start rules and one package after another) |
| `floor` | `floorRate` times hours, plus rush when it applies |
| Concessions by term id | `deadlineSlack`, `upfrontPayment`, `fewerRevisions`, `portfolioUse` |
| `terms` | Always `deadline`, `upfront`, `revisions`, `portfolio` |

A deal of members only, with no `follows`, gives the same amounts, terms, dates, basis and
discount as `POST /settle` (a property test checks this on random teams), and the attempt key
is the same, so moving a question between the two endpoints buys no extra one.

### The terms

A fixed public vocabulary (`src/terms.js`, no imports). Sellers cannot add their own.

| Term id | What the buyer can give | Public steps | The seller's concession |
| --- | --- | --- | --- |
| `deadline` | A later deadline | Whole weeks, up to `extraDays` (at most 90); only with a deadline | `{minDays, discountPct}` |
| `upfront` | A share of each seller's amount paid upfront | 25, 50, 75, 100% | `{minPct, discountPct}` |
| `revisions` | One round of revisions instead of the seller's usual | Yes or no | `{discountPct}` |
| `portfolio` | The seller may show the work publicly | Yes or no | `{discountPct}` |
| `nonRefundable` | Payment is not refundable once made | Yes or no | `{discountPct}` |

The search tries every combination both sides allow among the terms at least one seller
lists (at most 13 x 5 x 2 x 2 x 2 = 520), and picks the one with the fewest changes, then the
lowest total, then the earliest deadline, the smallest upfront share, the usual revisions, no
portfolio use and refundable payment. A changed term applies to the sellers that list it.

### The deal receipt, format `/4`

The worked example (design section 2.8, `tests/deal.test.mjs` pins every field). Harbor Inn
allows 13.51% as asked and Lantern Walks 13.33%; EUR 305 needs 14.33% of the EUR 356 public
total, so there is no deal as asked. 50% upfront satisfies Lantern Walks (17.67%) but not
Harbor Inn, whose discount needs 100%; at 100% the sellers allow 16.97%. Halfway is 15.65%,
the nearest step 15%: EUR 302.60. Abridged:

```json
{
  "receipt": {
    "format": "guild-arbiter-receipt/4",
    "issuer": "http://127.0.0.1:8090/",
    "rulesVersion": "4",
    "rules": "http://127.0.0.1:8090/rules",
    "request": {"deadline": null, "nonce": "Zt3c0rV9mQ1x", "sellers": [{"site": "https://harbor-inn.example/deals/", "id": "harbor-inn", "items": [{"id": "room-night", "quantity": 2}, {"id": "breakfast", "quantity": 4}]}, ...]},
    "outcome": "deal",
    "basis": "halfway",
    "discount": {"pct": 15, "stepPct": 2.5,
                 "text": "Settled halfway between the discount the budget needed and the most the sellers' own terms allow, in steps of 2.5%: 15% off every public price."},
    "terms": {
      "changed": ["upfront"],
      "deadline": null,
      "upfront": {"changed": true, "pct": 100, "appliesTo": ["harbor-inn", "lantern-walks"], "text": "100% of each seller's amount is paid upfront."},
      "revisions": {"changed": false, "appliesTo": [], "text": "As each seller's own terms say."},
      "portfolio": {"changed": false, "appliesTo": [], "text": "As each seller's own terms say."},
      "nonRefundable": {"changed": false, "appliesTo": ["harbor-inn"], "text": "As each seller's own terms say."}
    },
    "sellers": [
      {"site": "https://harbor-inn.example/deals/", "kind": "offer", "id": "harbor-inn", "name": "Harbor Inn", "sample": true, "sealedTerms": "used",
       "items": [{"id": "room-night", "label": "Double room, one night", "quantity": 2,
                  "unitPrice": {"cents": 12000, "currency": "EUR", "display": "€120"},
                  "publicQuote": {"cents": 24000, "currency": "EUR", "display": "€240"}, "readyBy": null}, ...],
       "publicQuote": {"cents": 29600, "currency": "EUR", "display": "€296"},
       "amount": {"cents": 25160, "currency": "EUR", "display": "€251.60"}},
      {"site": "https://lantern-walks.example/", "kind": "offer", "id": "lantern-walks", ...,
       "amount": {"cents": 5100, "currency": "EUR", "display": "€51"}}
    ],
    "publicTotal": {"cents": 35600, "currency": "EUR", "display": "€356"},
    "total": {"cents": 30260, "currency": "EUR", "display": "€302.60"},
    "note": "A record of terms worked out by code from each seller's own published terms and the buyer's private limits. It is not a contract and not a payment: the buyer and each seller still confirm and pay between themselves.",
    "id": "..."
  },
  "signature": {"alg": "ES256", "kid": "...", "value": "..."}
}
```

The same request at EUR 330 with nothing given settles at 10% off, EUR 320.40 (EUR 266.40 and
EUR 54); at EUR 300 with up to 100% upfront no step fits, so the budget is shared: EUR 300
(EUR 249.44 and EUR 50.56).

| Field | Meaning |
| --- | --- |
| `request` | What was asked: `deadline`, `nonce` (or `null`), and each seller's site, id and items as read (an offer's `{id, quantity}`, a member's `{id, size, label}`). |
| `terms` | `changed`, then one entry per term with `appliesTo` (the sellers that list it). A changed term that applies to only some sellers names them in its sentence ("For North Type Foundry only: payment is not refundable once made."). `deadline` is `null` without a deadline, otherwise as in `/3` with `appliesTo`. |
| `sellers[]` | `site`, `kind` (`offer` or `guild-member`), `id`, `name`, `sample`, `sealedTerms` (`used`, `none` or `other-arbiter`). An offer: `items`, each with `unitPrice`, `publicQuote` and `readyBy` (a date, or `null` when the item is not dated). A member: `/3`'s `packages`, `hours`, `start`, `earliestFinish` and `rush`. Then `publicQuote` and `amount`. |
| `basis`, `discount` | As in `/3`, in the words of a deal ("public price", "the sellers' own terms"). |

No deal has `outcome: "no-deal"`, the same `request`, the seller headers and `hints`, with no
amount, percentage or number of days. Hint ids: `later-deadline`, `larger-budget`,
`more-upfront`, `one-revision-round`, `portfolio`, `non-refundable` (each only when a seller
lists that term), `smaller-scope` (with `sellerId` and `itemId`: leaving out one item or
package, members dated again without it), and, when none of those works alone,
`several-changes` or `different-sellers`.

### Errors

`{error: {code, message, ...}}` with no signature: `400 bad-request`, `422 seller-refuses`
(an item the offer does not have, a quantity over `maxQuantity`, a size for an offer item, a
quantity or a missing size for a member, a package the member's rules refuse; with `seller`
and `itemId`, and for a label rule also `rule`, as in `/settle`), `422 offer-expired`,
`422 seller-data-invalid`, `422 sealed-terms-refused` (they do not open, or open as invalid
terms, or were sealed with another version of the public file), `422 currency-mismatch`,
`422 order-loop` (members' own start rules make packages wait for each other),
`422 address-refused`, `502 seller-unreachable`, `503 host-busy` (with `retryAt`; see
"Address guards"), `429 too-many-attempts`, `429 seller-limit`, `503 too-busy` (each with
`retryAt` and `Retry-After`; see "Limits on trying again"), `413`, `404`, `405`.

A read that fails (`502 seller-unreachable`, and `502 member-unreachable` on `/settle`) gets
one fixed sentence that names only the host (with its port) and the file, never Node's
error text, a code or an IP address:

| What happened | The message |
|---|---|
| No connection, no such host, no answer in time, a TLS or certificate failure | `Could not reach <host>.` |
| The server answered 404 | `<host> has no <file>.` |
| The answer is not JSON | `<host> answered with something other than JSON for <file>.` |
| Anything else (a file over 64 KB, too many redirects, another HTTP status) | `Could not read <file> from <host>.` |

`sealed-terms.json` is optional, and hosts say that a file is missing in different ways, so for
that file alone some answers mean "this seller has no sealed terms" (`readSealedFile` in
`src/core.js`; the reasons are in its comment):

| The host's answer for `sealed-terms.json` | What it means |
|---|---|
| 404 or 410 | None: the public prices as they are. |
| 2xx with an HTML page (`text/html`), or 403 | None, when the host answers a made-up name in the same folder in the same way and the seller's public file still reads the same right after. Otherwise an error. |
| Anything else: 401, 429, another 4xx, 5xx, no answer, a redirect to another host, over 64 KB, not JSON and not a page | An error; nothing is settled. |
| JSON | Opened as sealed terms, or `422 sealed-terms-refused`. |

"None" can only leave a seller at the public prices they published, never below, and the receipt
and its sheet name them (`sealedTerms: "none"`, "... no terms sealed for Tally House"). What an
outsider can bring about at someone's host (too many requests, an outage, a bot check in front of
every file) is never "none". `member.json` and `offer.json` are read strictly.

The original text goes to the server's log (`console.error`) and nowhere else.
`/check-seller` shows the same sentence after "Not ready:", except that a folder with
neither `offer.json` nor `member.json` still says so.

### POST /quote

The same request without the mandate (a mandate, if sent, is not read). It reads each
seller's public file only, never `sealed-terms.json`, and answers `200` with:

```json
{
  "ok": true,
  "deadline": null,
  "currency": "EUR",
  "terms": ["upfront", "nonRefundable"],
  "sellers": [
    {"site": "https://harbor-inn.example/deals/", "ok": true, "kind": "offer", "id": "harbor-inn", "name": "Harbor Inn", "sample": true, "currency": "EUR",
     "page": "https://harbor-inn.example/", "terms": ["upfront", "nonRefundable"],
     "items": [{"id": "room-night", "label": "Double room, one night", "quantity": 2, "unitPrice": {...}, "publicQuote": {...}, "readyBy": null, "readyByDeadline": null}, ...],
     "publicQuote": {"cents": 29600, "currency": "EUR", "display": "€296"}},
    ...
  ],
  "problems": [],
  "publicTotal": {"cents": 35600, "currency": "EUR", "display": "€356"},
  "note": "Public prices and dates only, ..."
}
```

A seller that cannot be settled has `{site, ok: false, error: {code, message}}` with the
same codes as `/deal`; a reason that is the bundle's (sellers in several currencies, two
members asked for one kind, members' packages that cannot be dated) is in `problems`. A
member's entry has its dated `packages`, each with `readyByDeadline`, and with `conditions` when
a label leaves one of the member's rules open, as in a receipt. `400` for a malformed
request. It is not a settlement and counts towards no settlement limit.

### POST /check-seller

`{"site": "https://harbor-inn.example/deals/"}`. It reads the folder's public file and its
sealed terms, opens them in memory only to say whether they open, and answers `200` with:

```json
{
  "site": "https://harbor-inn.example/deals/",
  "ready": true,
  "kind": "offer", "id": "harbor-inn", "name": "Harbor Inn", "sample": true,
  "publicFile": {"file": "offer.json", "ok": true, "problems": [], "expired": false},
  "sealedTerms": {"state": "used", "text": "sealed-terms.json opens with this arbiter's key, for offer.json as it is now. The arbiter uses it."},
  "text": "Ready: offer.json is valid and its sealed terms open with this arbiter's key."
}
```

`sealedTerms.state` is `used`, `none`, `other-arbiter` (these three are ready: the last two
at public prices only), `stale` (sealed with another version of the public file),
`refused` (malformed, for another id, or not valid terms for this offer) or `not-checked`
(the public file is not usable yet). `publicFile.problems` lists every problem, each naming a
field. Nothing in the answer is a value from the sealed terms or the name of a private
field.

## The request

This section and the sections after it, to "What it never returns", are about
`POST /settle`, a Guild Street team (rules version 3, receipt `/3`).

```json
{
  "scope": [
    {"packageId": "design", "size": "standard", "label": "Landing page design", "follows": null},
    {"packageId": "frontend", "size": "standard", "label": "Landing page build", "follows": "design"},
    {"packageId": "copy", "size": "standard", "label": "Japanese landing page copy", "follows": null},
    {"packageId": "translation", "size": "small", "label": "Privacy notice in Japanese", "follows": null}
  ],
  "notCovered": ["translation"],
  "deadline": "2027-01-14",
  "nonce": "5vQ0mWc8TtK1yHn2dRzX4A",
  "team": [
    {"site": "http://localhost:8081/", "packages": ["design"]},
    {"site": "http://[::1]:8085/", "packages": ["frontend"]},
    {"site": "http://localhost:8084/", "packages": ["copy"]}
  ],
  "mandate": {
    "budgetCap": {"amount": 4500, "currency": "USD"},
    "canGive": {"extraDays": 7, "upfrontUpToPct": 50, "oneRevisionRound": false, "showInPortfolio": false}
  }
}
```

| Field | Meaning |
| --- | --- |
| `scope` | 1 to 7 packages, each a kind from `shared/package-kinds.json` and a size (`small`, `standard`, `large`), each kind once. |
| `scope[].label` | Optional (absent or `null` for none). The board's label: 1 to 60 characters on one line, with no digit and no currency sign, so a label can never put a figure into a signed receipt. Copied into the receipt; it changes no figure. It is read against the member's own `labelRules` (in their `member.json`) exactly as their site's `quote_work` reads it: a package one of those rules rules out by its label is refused with `422 member-refuses`, naming the member and the package and quoting the rule as written (see "The answer"). Without a label nothing is refused for one. |
| `scope[].conditions` | Optional (absent, `null` or `[]` for none). The member's working rules the client was shown with this package, word for word as the member's page has them: at most 12, each once, on one line of at most 200 characters. The receipt gives them with the package (see `members[].packages[].conditions`). They change no figure and are not part of the question. A rule that is not one of that member's `workingRules` as their site has them now is refused with `422 rule-unknown`, so nobody's receipt quotes a member with words that are not theirs. Conditions on a package in `notCovered` give `400`. |
| `scope[].follows` | Optional (absent or `null` for none). The kind of another scope package this one starts after, as the board says. A package that follows itself or a kind not in the scope, or packages that wait for each other through `follows` alone, give `400`. |
| `notCovered` | Optional, default `[]`. Package ids from `scope`, each once, that nobody on the team takes. Every scope package is taken by exactly one member or listed here, never both, and the team takes at least one. A listed package adds no money, hours or dates; the receipt lists it as not covered. |
| `deadline` | `YYYY-MM-DD`. Refused only when it has passed everywhere on Earth (it is before today's date in UTC−12, the last time zone to reach each date, so a deadline that is still today for a client somewhere is quoted), or is more than two years away. |
| `nonce` | Optional, by the same rule as `/deal`'s: 8 to 64 characters of `A-Z a-z 0-9 _ -`. Copied into the receipt's `request`, so a caller can tell the receipt of this request from an older one of the same team, packages and deadline, whose private cap or allowances were different (the receipt does not state those, except the cap when no 2.5% step fits). It is not part of the question: a new nonce is not a new question for the attempt limits, and it changes no figure. Send fresh random characters, nothing about a person. |
| `team` | 1 to 4 members, each the address of their own site (the folder that holds `member.json`) and the package ids they take. Every package not in `notCovered` is taken by exactly one member; one member may take several. |
| `mandate.budgetCap` | The client's cap: a positive amount with at most two decimals, and its currency. All members must quote in it; the arbiter does not convert. |
| `mandate.canGive` | What the client could give, all optional: `extraDays` (0 to 90, default 0), `upfrontUpToPct` (0 to 100, default 0), `oneRevisionRound` and `showInPortfolio` (default false). |

Any other field is dropped unread. A price, hours, start or finish date in the request has
no effect: the arbiter reads each member's public data from the member's site and quotes
with `members/template/member-rules.js`, the file every member site carries. Members' start
rules (`packages[].startsAfter` in their `member.json`) are read from their sites, never
from the request.

A version 1 request (no `label`, `follows` or `notCovered`) is still valid: it settles as
before, with the packages ordered only by the members' own rules and each member's packages
one after another. Its receipt is version 3, with `label` and `follows` `null` and
`notCovered` `[]`. A v1 request that leaves a package to nobody is refused with
`Nobody on the team takes translation. List it in "notCovered" to settle without it.`

## The answer

`200` with `{receipt, signature}` for a deal and for no deal. Errors are `{error: {code,
message}}` with no signature: `400 bad-request`, `422 member-refuses` (with the member's own
public reason, such as being under their minimum hours; for a package one of the member's
`labelRules` rules out by its label, the body also has `member`, `packageId` and `rule`, the
rule as the member wrote it: `Aiko's site refuses the Translation package "Privacy notice in
Japanese": Aiko's working rule "I don't translate legal or medical text." rules out this
work: its label names "privacy".`), `422 rule-unknown` (a rule in `conditions` that is not on
the member's site, with `member` and `packageId`), `422 order-loop`,
`422 waits-for-uncovered`, `422 member-data-invalid`, `422 sealed-terms-refused`,
`422 currency-mismatch`, `422 address-refused`, `502 member-unreachable`,
`429 too-many-attempts` (with `retryAt` and `Retry-After`; see "Limits on trying again"),
`413`, `404`, `405`.

The two order errors name kinds and members, never a value:

- `order-loop`: packages wait for each other through a member's start rule, such as
  `Design and Front-end development wait for each other (Design: the request; Front-end development: Eddy's start rule).`
- `waits-for-uncovered`: a package waits for one in `notCovered`, such as
  `Front-end development waits for Design (Eddy's start rule), which nobody on this team takes. Find a member for Design, or remove the wait.`

Neither, nor any other refusal, counts towards the limits on settlements; refusals have a
looser limit of their own (see "Limits on trying again").

A deal: scene A of `planning/protocol-v2-proposal.md` (section 5.1), the request above with
`follows: null` on the front end, settled on Mon, Jan 4, 2027. JP's own page says his front
end starts after design, so it waits for Mina's design and finishes a day past the deadline;
the client allows a week, and the deadline moves one week. JP's site has no terms sealed for this
arbiter, so nothing comes off the team's quotes and the price is the public quotes. The
sentence in `discount.text` says that fact of the site; it does not say what JP would accept,
which nobody asked him. Abridged; the test `settle.test.mjs` pins every field:

```json
{
  "receipt": {
    "format": "guild-arbiter-receipt/3",
    "issuer": "http://127.0.0.1:8090/",
    "issuedAt": "2027-01-04T03:00:00.000Z",
    "rulesVersion": "3",
    "rules": "http://127.0.0.1:8090/rules",
    "request": {
      "deadline": "2027-01-14",
      "nonce": "5vQ0mWc8TtK1yHn2dRzX4A",
      "scope": [{"packageId": "design", "size": "standard", "label": "Landing page design", "follows": null}, ...],
      "notCovered": ["translation"],
      "team": [{"site": "http://localhost:8081/", "handle": "mina", "packages": ["design"]}, ...]
    },
    "notCovered": [
      {"packageId": "translation", "size": "small", "label": "Privacy notice in Japanese",
       "text": "Not covered: nobody on this team takes the Translation package. It is not part of these terms."}
    ],
    "outcome": "deal",
    "basis": "public-quotes",
    "discount": {"pct": 0, "stepPct": 2.5,
                 "text": "At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price."},
    "terms": {
      "changed": ["deadline"],
      "deadline": {"changed": true, "date": "2027-01-21", "display": "Thu, Jan 21, 2027",
                   "requested": {"date": "2027-01-14", "display": "Thu, Jan 14, 2027"}},
      "upfront": {"changed": false, "text": "As each member's own terms say."},
      "revisions": {"changed": false, "text": "As each member's own terms say."},
      "portfolio": {"changed": false, "text": "Not agreed: members ask before showing this work."}
    },
    "members": [
      ...,
      {"site": "http://[::1]:8085/", "handle": "jp", "name": "Eddy Lee", "sample": false, "sealedTerms": "none",
       "packages": [{"packageId": "frontend", "size": "standard", "hours": 34,
                     "waitsFor": [{"packageId": "design", "because": ["member-rule"]}],
                     "start": {"date": "2027-01-11", "display": "Mon, Jan 11, 2027"},
                     "earliestFinish": {"date": "2027-01-15", "display": "Fri, Jan 15, 2027"},
                     "rush": false,
                     "publicQuote": {"cents": 244800, "currency": "USD", "display": "$2,448"}}],
       "hours": 34, "start": {...}, "earliestFinish": {...}, "rush": false,
       "publicQuote": {"cents": 244800, "currency": "USD", "display": "$2,448"},
       "amount": {"cents": 244800, "currency": "USD", "display": "$2,448"}},
      ...
    ],
    "publicTotal": {"cents": 438800, "currency": "USD", "display": "$4,388"},
    "total": {"cents": 438800, "currency": "USD", "display": "$4,388"},
    "note": "A record of terms worked out by code ... It is not a contract and not a payment ...",
    "id": "..."
  },
  "signature": {"alg": "ES256", "kid": "...", "value": "..."}
}
```

| Field | Meaning |
| --- | --- |
| `request` | What was asked: `scope` (each `{packageId, size, label, follows}`, `null` when not given), `notCovered` (ids, `[]` when none), `deadline`, `team`, and `nonce` only when the request had one. |
| `notCovered` | Deal and no deal: each package nobody on the team takes, with its size, the request's label (or `null`) and a sentence. `[]` when none. |
| `terms.deadline` | The agreed date, and `requested`: the request's deadline, so a page can strike the old one through. |
| `members[].packages[]` | Each package the member takes: `hours`, `waitsFor` (each `{packageId, because}`, where `because` lists `request` for the request's `follows`, `member-rule` for the member's own `startsAfter`, `same-member` for the member's previous package), `start`, `earliestFinish`, `rush` and `publicQuote`. `conditions` only when there are any: the member's own working rules that limit what the client gets from this package, or that say how the member is paid, word for word. They are the request's `conditions`, then those the package's label leaves open: "Menu copy" from a member who writes copy in Japanese only gets that rule, "Menu copy in Japanese" does not. A rule on payment ("I start after 50% is paid upfront.") goes with every package of that member, whatever the label, the budget and the allowances: `MemberRules.paymentRules()` reads which rules are on payment from their own words: those that plainly say when, how or how much the client pays the member, not those about work to do with payments. `MemberRules.openRules()` in `members/template/member-rules.js` says which rules, and what settles each. |
| `members[]` | `hours` (the sum), `start` (the earliest package start), `earliestFinish` (the latest package finish), `rush` (any package), `publicQuote` (the sum) and `amount`. |
| `publicTotal` | Deals only: the sum of the public quotes, beside `total`. |
| `discount` | Deals only, new in version 3: `pct`, the discount off every public quote in percent (a whole number of steps; `0` at the public quotes; `null` when the budget was shared); `stepPct`, the step (`2.5`); and `text`, a sentence saying how the price was set. |

`basis` is `halfway` (a step discount, halfway between the two bounds), `public-quotes` (no
discount: each member gets their public quote) or `budget-shared` (no step lay between the
bounds, so the budget was shared in proportion to the public quotes and the total is the
budget). The sentences:

| `basis` | `discount.text` |
| --- | --- |
| `halfway` | "Settled halfway between the discount the budget needed and the most the team's own terms allow, in steps of 2.5%: 15% off every public quote." |
| `public-quotes`, a member with no sealed terms | "At the public quotes: Eddy's site has no terms sealed for Tally House, so the public quotes are the price." (two or more: "Eddy's and Tomás's sites have no terms sealed for Tally House, …"; a team of one: "…, so the public quote is the price.") |
| `public-quotes`, every member sealed | "At the public quotes: halfway between the discount the budget needed and the most the team's own terms allow rounds to no discount, in steps of 2.5%." |
| `budget-shared` | "No 2.5% step lies between the discount the budget needed and the most the team's own terms allow, so the budget is shared in proportion to the public quotes: every member takes the same share off." |

The same sentence serves whether or not the budget needed a discount, so the sentence does
not tell the members whether the budget covered the public total. `sealedTerms` is `used`,
`none` (the member published none, so they are settled at their public quote) or `other-arbiter`
(sealed to another key; treated as `none`).

No deal has `outcome: "no-deal"`, the same `request`, `notCovered` and `members` (site,
handle, name, sample, sealedTerms) and `hints`, with no amount, hours, percentage or number
of days:

```json
"hints": [
  {"id": "larger-budget", "text": "A larger budget might make a deal possible."},
  {"id": "smaller-scope", "packageId": "design", "text": "Leaving out the Design package might make a deal possible."}
]
```

Hint ids: `later-deadline`, `larger-budget`, `more-upfront`, `one-revision-round`,
`portfolio`, `smaller-scope` (with `packageId`, for a package the team takes; the team is
dated again without it, so a package that waited for it no longer waits), and, when none of
those works alone, `several-changes` or `different-team`.

### Checking a receipt

The signature is ECDSA P-256 with SHA-256 (`ES256`), 64 bytes `r||s`, base64url, over the
UTF-8 bytes of the receipt's canonical JSON (RFC 8785: keys sorted, no whitespace). `id` is
the first 16 bytes of the SHA-256 of the canonical receipt without `id`, in hex.
`src/verify.js` checks formats `guild-arbiter-receipt/1`, `/2`, `/3` and `/4`
(`RECEIPT_FORMATS`; `/settle` writes `/3`, which is `/2` with `discount` added and `basis`
able to be `halfway`; `/deal` writes `/4`, `DEAL_RECEIPT_FORMAT`). The signature check is the
same for all, so check the format yourself as well: accept only the ones your page expects,
and check that `request.nonce` is the one you sent and `issuer` the arbiter you meant.
A nonce ties an answer to the request that carried it; it does not name one receipt, because
different requests sent with the same nonce get different receipts that all carry it.

`receipt.id` is a receipt's identity; the signature text is not. More than one signature text
passes the check for the same receipt: ECDSA accepts both `s` and `n - s`, and the last
base64url character has spare bits. So compare and store receipts by `id`, once the check has
passed.

`/settle` takes a nonce since late December 2026, and the format is still `/3`: the field is in
the receipt only when the request had it, a request without one gets the same bytes as before
(`tests/fixtures/receipt-v3-pinned.json`), and the signature covers the whole receipt, so
every earlier copy of `verify.js` checks a receipt with a nonce, and this one checks every
earlier receipt. An earlier copy does not say whether the nonce is yours: that is a comparison
the caller makes. An arbiter from before this drops the field unread and signs a receipt without
it, which a caller that sent one must not take as its answer.

`conditions`, in the request and in the receipt, came the same way at the end of December 2026,
and the format is still `/3` (and `/4`): a receipt has the field only on a package that has one,
so a request whose labels settle every rule gets the same bytes as before. An arbiter from before
it drops the request's field unread and signs a receipt without it, so a caller that showed its
client a condition should look for it in the receipt and say when it is not there. Guild Street's
sheet does (`SettleTerms.conditionsOf()`).

A member's rule on payment is among the `conditions` since then too (p56): a receipt with Mina in it
has the field whatever the labels say, and nothing else in it moved. An arbiter from between the two
signs that rule when the request gives it, and leaves it out when the request does not. The field is
the same, so every copy of `verify.js` that checked a receipt before checks this one.

`terms.upfront.text` says "… is paid before work starts." of the one share agreed for the whole deal.
Beside a member's rule on payment it goes on: "This does not change Mina's own conditions." That is left
out when the share covers the rule (`MemberRules.upfrontCovers()`; `paymentNote()` in
`src/sellers/member.js`; `/deal` too). The rule is not worked into the price.

Which rules are on payment is read from their words, so the reading can change between versions of
`member-rules.js`, as it did in p57: "I don't integrate payments." was one before and is not since, and
"Net 30, no exceptions." the other way round. No request is refused for it. A rule the request gives is
checked against the member's working rules, not against that reading, so an arbiter of either version
signs it as given.

`verify.js` has no imports and runs in Node 22 and in browsers;
`tools/gen-shared.mjs` copies it into the desk as `sites/desk/js/verify-receipt.js`, so the
settle step checks a receipt in the visitor's browser with this same file:

```js
import { verifyReceipt } from "./verify.js";
const keys = await (await fetch("http://127.0.0.1:8090/keys")).json();  // or shared/arbiter-keys.json
const result = await verifyReceipt(signed, keys);   // {ok: true, receipt} or {ok: false, reason}
```

`result.receipt` is a copy, parsed from the exact text the signature was checked over: a change
to `signed` during or after the check does not reach it.

A receipt records terms. It is not a contract and not a payment, and says so.

## The rules

`GET /rules` states them in full. In short:

0. **When each package starts** (`src/schedule.js`, the same file the desk runs as
   `sites/desk/js/team-schedule.js`). Each package is quoted on its own by its member's
   rules. A package starts no sooner than the day after every package it waits for is done:
   the one the request says it `follows`; each kind its member's own page lists in
   `startsAfter`, when that kind is in the job (a kind not in the job is ignored); and the
   same member's previous package. Packages are placed in request order, each as soon as
   everything it waits for is placed. The dates do not depend on the deadline, so the team
   is dated once.
1. **Every combination of terms both sides allow**, starting with the terms as asked: the
   deadline later in whole weeks up to the client's extra days; an upfront share of 25,
   50, 75 or 100% up to the client's limit; one round of revisions; portfolio use. For
   each, the arbiter quotes every member (each member's quote is the sum of their
   packages' quotes: each package's own hours times their public rate, plus their rush
   surcharge when the deadline is close, so a later deadline can drop it) and works out
   each member's minimum: for each of their packages, their floor rate times its hours
   plus the rush surcharge when it applies; less the discounts their concessions give for
   those terms, with the spare days counted from their last package's finish; rounded up
   to the cent (for one package, version 1's minimum exactly). A public quote is
   open to anyone, so a minimum above it counts as the public quote; with no sealed terms
   a member's minimum is their public quote.
2. **The price, for each combination** (`splitPrice` in `src/settle.js`). With public
   total `P`, budget `C`, and each member's public quote `q` and minimum `f`:
   - the discount the budget needs, `need = max(0, 1 - C/P)`;
   - the most the team allows, `room = min over members of (1 - f/q)`;
   - if `need > room`, the combination does not work;
   - otherwise the discount is the step of 2.5% (`DISCOUNT_STEP_BP` in `src/policy.js`)
     nearest `(need + room) / 2`, among the steps from `need` to `room`; a tie goes to the
     smaller discount. When any step lies between them, the nearest step to the middle
     always does too;
   - if no step lies between them (they are less than 2.5% apart), the budget is shared in
     proportion to the public quotes, as version 2 did: the total is the budget;
   - to the cent: the total is `P` less the discount, rounded up to the cent, shared in
     proportion to the public quotes (each member the whole cents of their share, the
     cents left over one each to the largest remainders, first in team order on a tie).
     Rounding up keeps the total within the budget (whole cents) and every share at or
     above its minimum (whole cents); the code checks both again after rounding and would
     refuse a split that failed. All arithmetic is exact (BigInt).
   A combination works when every package can be finished by its deadline and the price
   works.
3. **Fewest changes**, then the lowest total, then the earliest deadline, the smallest
   upfront share, the usual revisions and no portfolio use. A term changes only when
   fewer changes give no deal, so an allowance the client offered is never spent for
   nothing, even when spending it would lower the price. Among as many changes, a lower
   total at the same deadline comes from a team that allows more: more room to split.
4. **No deal** otherwise, with hints: each kind of change tried on its own (a later
   deadline up to 8 more weeks, an unlimited budget, 100% upfront, one round of revisions,
   portfolio use, or leaving out one package the team takes, dated again without it).

A member's concessions (in their sealed terms): `deadlineSlack` (a discount when the
deadline leaves at least that many days after their last package's earliest finish), `upfrontPayment` (a
discount when at least that share is paid upfront), `fewerRevisions` (a discount for one
round of revisions) and `portfolioUse` (a discount for permission to show the work).

### What version 3 changed, and why

Only the price. Version 2 paid the public quotes when they fit under the cap and otherwise
shared the cap: whenever the budget was the limit, the total **was** the budget. The client
paid the most it was willing to, kept none of the room, and every member read the client's
cap off the receipt. Version 3 splits the room: the price lands halfway between what the
budget needs and what the team allows, at a public step.

The same scenes under both versions (`settle.test.mjs` works each by hand):

| Case | Version 2 | Version 3 |
| --- | --- | --- |
| Scene A: JP unsealed, $4,500 budget, one more week | $4,388, the public quotes | the same: JP allows no discount |
| Scene A with JP sealed | $4,388 | 5% off, $4,168.60 (JP allows 12.5%; halfway 6.25%, a tie, so the smaller step) |
| Scene B's team, $3,800 budget, 50% upfront allowed | $3,800, the budget | 15% off, $3,729.80 (the budget needs 13.40%, JP allows 16.875% at 50% upfront) |
| Scene B: $3,700 budget, 50% upfront | $3,700, the budget | the same: 15.68% and 16.875% have no step between, so the budget is shared |
| Mina and Tomás, $3,200, up to two weeks later | $3,200 | 15% off, $3,060, one week later |
| Tomás on front end (with Mina and Aiko), $3,800 budget, 50% upfront allowed | $3,800, the budget | 10% off, $3,726 ($1,260 + $1,980 + $486) |
| The same team, $4,000 | — | 5% off, $3,933 |
| The same team, $4,500 | — | 2.5% off, $4,036.50 |
| The same team, $3,700 | — | no step between, so the budget is shared: $3,700 |

The rows that rely on JP's sealed terms used earlier sample data. JP's page is Eddy Lee's own (a real member, `sample: false`, since T29) and publishes no sealed terms, because he runs this arbiter; a team with JP therefore allows no discount, and the tight-budget scene uses Tomás on front end instead.

Which combinations give a deal is the same as in version 2, to the cent: a combination
works when every member's exact share of the budget covers their minimum, which is
`need <= room`. So the hints after no deal are unchanged.

### What version 2 changed, and why

Version 1 quoted a member's packages as one block of their total hours and ignored order,
so its dates could differ from the board's, and it could sign terms that broke a member's
own sealed terms. Scene B (`planning/protocol-v2-proposal.md`, section 5.2) is the case:
version 1 dated JP's front end to finish Fri Jan 8, ten days before the Jan 18 deadline, so
his spare-days discount applied and his minimum came out at $1,970.64. Really his front end
starts after the design and finishes Fri Jan 15, three days before, so no such discount
applies and his minimum is $2,142, above the $2,064.18 his share of the cap gives. Version 2
finds that 50% upfront is needed (his upfront discount brings his minimum to $2,034.90) and
signs that instead. The test `settle.test.mjs` works both figures by hand.

### How the price is set, and why halfway

A deal leaves room on both sides: between the budget and the price for the client, and
between the price and each member's minimum for the team. Halfway between what the budget
needs and what the team allows gives each side about half of it. Inside the team, every
member takes the same share off their own public quote, the proportional rule for dividing
a shortfall among claimants, so no member's terms buy them a better rate than another's.

**Against the Cognizant reference arbiter** (`arbiter.py` in `cognizant-ai-lab/nsdeploy`),
which settles one price at `(upper + floor) // 2`:

| | Reference arbiter | This arbiter |
| --- | --- | --- |
| What is settled | One price | Price, deadline, upfront share, revisions and portfolio use |
| Parties | A buyer and a seller | A client and a team of 1 to 4 members, each on their own site |
| The rule | Halfway between the two limits | Halfway between the discount the budget needs and the most the team allows, one discount for every member, at a public step of 2.5% |
| What the price shows | Each side knows its own limit, so the midpoint gives the other's exactly | A band two steps wide (see below) |
| Terms | Not settled | Changed only in public steps (whole weeks, 25/50/75/100%), and only when fewer changes give no deal |

**Why one discount for everyone, not a split by each member's room.** With a split by
room, each amount depends on every member's own minimum, so the client could solve for
them: two settlements of the same two members with different hours give two equations in
their two floor rates. With one discount, only the tightest member's room enters, as a
step, and the receipt never says whose it is.

**Why steps.** At the exact midpoint each side, knowing its own bound, could work out the
other's exactly: that is what the organizers' note on the reference arbiter means by "the
final price can still reveal clues". A step of 2.5% blurs the midpoint, so each side learns
the other's bound only as a band. The step is a constant (`DISCOUNT_STEP_BP` in
`src/policy.js`), chosen because: the band is two steps wide (5% of the public total), where
1% would leave a 2% band, close to the limit itself, and 5% a 10% band, wider than the room
most members leave (the sample members' minimums sit 7% to 25% under their public quotes);
the price lands within half a step (1.25% of the public total) of exactly halfway; it is
about the size of one concession (3% to 10% in the samples); and no step fits only when the
two bounds are less than 2.5% apart.

**Why the budget is shared when no step fits.** The other choices were the end of the
interval nearer a step, or no deal. The end on the team's side would put the tightest
member at exactly their minimum and, for a team of one, show that minimum to the cent; no
deal would refuse a deal both sides can take. Sharing the budget shows the budget, which
the client stated as its limit, only when less than one step of room is left, and keeps
every member's minimum out of the receipt.

**Honesty does not always pay, and no rule can make it.** A member who states a higher
minimum (if theirs is the tightest), or a client who states a lower budget, moves the
midpoint their way, half as far as they moved their bound and a step at a time, at the
risk of no deal. Version 2 had one real advantage here: members' minimums never moved an
amount, so members gained nothing by misstating them. Version 3 gives that up to stop the
client paying its whole budget. No rule that always finds a deal when there is room, pays
the team exactly what the client pays and keeps everyone within their limits can make
stating the true limit the best choice for both sides (Myerson and Satterthwaite, 1983).

### What each side can learn

`need` and `room` as in "The rules"; the step is 2.5% of the public total.

| Outcome | The client can learn | The members can learn |
| --- | --- | --- |
| `halfway`, a step `k` | `room`, from its own `need`: within a band two steps (5%) wide, and at least `k`. Never which member is tightest. | `need`, only with `room`: a member alone, or members who pool their sealed terms, place the budget's need within two steps; one member alone learns an upper bound on it from their own room. Always: the budget is at least the total. |
| `public-quotes`, a member unsealed | Nothing about the other members' terms. | The budget covers the public total. |
| `public-quotes`, every member sealed | `room` is at most one step (2.5%). | The budget covers the public total. |
| `budget-shared` | `room` is less than one step above its own `need`. | The budget, exactly: the total is the budget. |
| No deal | That the team allows less than the budget needs under every combination allowed, and which single changes would help. | Nothing; they see no receipt unless the client shares it. Then its hints can show which allowance the client did not give: `one-revision-round`, `portfolio` and, on `/deal`, `non-refundable` are tried only when the client did not offer that one, and `more-upfront` only when the client offered less than 100% upfront. They never show how much the client offered. |
| `422 member-refuses` by a label rule (`seller-refuses` on `/deal`) | Which member and package, and the working rule that refuses it: all public on the member's own page (`labelRules` and `workingRules`). Nothing about any sealed term or the budget: the refusal comes before any price is worked out. | Nothing; the arbiter sends them nothing. |
| `POST /quote` | The public prices and dates the sellers' own files give. Nothing about sealed terms: none are read. | Nothing; and the request carries no budget. |
| `POST /check-seller` | Whether the folder's public file is valid (which fields are not), and whether its sealed terms open for it with this key: never a value from them or a private field's name. | Nothing. |

For `POST /deal` read "buyer" for the client and "sellers" for the members: the same table
holds, with the bands measured on the public prices. A term that applies to some sellers
only tells the buyer nothing about the others.

The limits on different questions guard sealed terms. A deal or a team in which no
seller is both real and sealed to this arbiter (every seller a sample, made up for a demo,
or with no sealed terms here) is not held to the per-address limits: its answer depends on
public files and made-up terms only, so anyone may try the worked example, Guild Street's
sample team or a team with a public-price member as often as they like, and the band
narrows only around made-up limits or public prices. The per-seller limit counts only
sellers whose sealed terms open here and that are not samples. One such seller brings the
per-address limit back, for the whole request. Why it is decided per request: a no-deal
hint that leaves out the only seller without sealed terms (for example JP's front end) is
worked out from the other sellers' sealed terms alone.

**When the total still equals the budget.** When no step fits (`budget-shared`), there is no
band: the total is the client's budget to the cent, the receipt says so, and every member who
reads it has the budget. That was 3% of the random deals that closed
(`qa/headline/results/limit-reveal.md`, Set A). It also happens by coincidence when a step
lands exactly on the budget (for example 5% off $4,000 against a $3,800 budget). Then the
sentence says "halfway", and the members cannot tell it from a budget a little above the total.

**Trying again.** The limits on different questions slow a client who moves its budget to
find `room`; they do not hide it. One answer tells three or more parts of the range apart (no
deal, the shared budget, each agreed step), so well-chosen budgets do better than halving. What
is left of the range a member's limit can be in, as a share of the public price (median over
1,000 random members, by a client who knows every rule; `node qa/headline/limit-reveal.mjs`):

| Different questions | Budgets only | With three made-up sellers of the client's own, priced for each question |
|---|---|---|
| 1 | 5.0% | 5.0% |
| 2 | 1.7% | 0.8% |
| 3: the same team and kinds of work, one address, one day | 0.7% | 0.16% |
| 5: one member, whoever else is on the team, one address, one day | 0.17% | 0.006%, and to within two cents for 29 of 100 |

So one address can learn a member's limit to within about 0.2% of the price in a day, and to
within cents when it brings sellers of its own: on no deal, the receipt says for each seller
whether leaving it out would help, and each of those is one more answer. The next day, or
another address, finishes it. Before 2026-12-22 the only per-address count was the first one (3
for the same team), and a $1 seller with a new name started it again: 14 questions within an
hour gave the limit to the cent.

Members send no requests, so they cannot probe the budget; a member who reseals their terms
makes the client's next request count as new.

### What it never returns

A member's floor rate, minimum or discounts and thresholds; the client's extra days,
upfront limit or other allowances, though a no-deal hint can show that the client did not give
one (see the no-deal row of "What each side can learn"); the client's cap, except when no step
fits and the total equals it (members learn the cap in that case). The discount is always a
whole number of 2.5% steps and a changed term is always a public step (a whole week,
25/50/75/100%), so each tells a side only which step it was. Error messages name fields,
never values.

## Sealed terms

`sites/members/<handle>/sealed-terms.json`, made by `tools/gen-member.mjs` from
`members/private/<handle>.json` (see `members/README.md` for that file):

```json
{
  "format": "guild-sealed-terms/1",
  "about": "Private terms, sealed. Only the arbiter that holds the private key for kid can open them. ...",
  "handle": "mina",
  "kid": "<RFC 7638 thumbprint of the arbiter's sealing key>",
  "alg": "ECDH-ES-P256+HKDF-SHA256",
  "enc": "A256GCM",
  "publicSha256": "<SHA-256 of the canonical JSON of member.json, base64url>",
  "epk": {"kty": "EC", "crv": "P-256", "x": "...", "y": "..."},
  "ciphertext": "<base64url>"
}
```

The construction, with the Web Crypto API only (`src/sealed-terms.js`, runs in browsers too):

1. ECDH between an ephemeral P-256 key (`epk`) and the arbiter's sealing key gives `Z`.
2. HKDF-SHA-256 with IKM `Z`, salt `"guild-sealed-terms/1"` and info `epk || recipient`
   (each the 65-byte uncompressed point) gives 44 bytes: the AES-256 key, then the 12-byte
   nonce. Each envelope has its own ephemeral key, so no key and nonce repeat.
3. AES-256-GCM over the canonical JSON of `{handle, floorRate, concessions}`, filled up with
   spaces to a whole number of 1,024-byte blocks (`SEAL_BLOCK`), with the
   canonical JSON of `{alg, enc, format, handle, kid, publicSha256}` as additional data.

**The length says nothing.** AES-GCM keeps the length of what it encrypts, and the file is
public. Without the filling its length told how many digits a member's lowest rate has and
which discounts are sealed. Every member's file is one block now, and so is an offer's with up
to a couple of dozen items (how many items an offer has is public). The spaces stand after the
JSON, so what is opened is the same JSON: files sealed before 2026-12-22, without them, open
as they did, and an arbiter from before then opens the new ones. A file sealed earlier still
shows its length until its owner seals it again: the build does it for members and the sample
sellers (`npm run build`, or `npm run build:production` for the live sites), a seller does it
with the seal tool.

So the terms are bound to the member's handle, to the arbiter key, and to the exact public
data they were sealed with. The arbiter takes the handle and the digest from the
`member.json` it read at the same address, never from the envelope. Mina's file served on
Tomás's site is refused; so is Mina's file re-hosted next to a changed rate or changed
hours (which would let someone probe her minimum with other numbers); so is any changed
byte. This is a short, fully stated ECIES construction, not HPKE (RFC 9180), which is the
standard for the same job.

**Repeatable sealing.** A build must give the same file twice or `npm run check` could
never pass. So `tools/seal-terms.mjs` derives the ephemeral key instead of drawing it:
`HMAC-SHA-256(sealSecret, canonical {format, kid, publicSha256, terms, block} || counter)`,
the first value that is a valid P-256 scalar. `block` is the size the text is filled up to: the
same terms filled up another way are another text, and must not share a key and nonce with the
first. `sealSecret` is 32 random bytes in the member's
own private file. The same terms, data and key give the same file; any change gives a new
ephemeral key. Without the secret, anyone could derive the key from guessed terms and
compare; with it, the file says nothing. The arbiter does not care how the ephemeral key
was chosen: a browser can seal with a random one (`sealTerms` without `ephemeral`).

## Keys

| Key | Algorithm | Where |
| --- | --- | --- |
| Sealing | ECDH P-256 | private: `services/arbiter/keys/sealing.private.jwk.json`, or `ARBITER_PRIVATE_KEY` / `ARBITER_SEALING_KEY` / `ARBITER_KEYS_DIR` |
| Signing | ECDSA P-256, ES256 | private: `services/arbiter/keys/signing.private.jwk.json`, or `ARBITER_PRIVATE_KEY` / `ARBITER_SIGNING_KEY` / `ARBITER_KEYS_DIR` |

- `npm run keys:arbiter` (`scripts/dev-keys.mjs`) makes the development pair if there is
  none and keeps it otherwise, writing the private files readable by this user only, and
  writes both public keys to `shared/arbiter-keys.json` for the generator. `--new`
  replaces them. New keys change `shared/arbiter-keys.json`, so run `npm run build` to
  seal every member again.
- `services/arbiter/.gitignore` ignores `keys/` and `*.private.jwk.json`: private keys
  never enter the repository.
- In production, set `ARBITER_PRIVATE_KEY` to both private keys in one value, the JSON
  `{"sealing": <JWK>, "signing": <JWK>}` as text or as base64 of that text; or
  `ARBITER_SEALING_KEY` and `ARBITER_SIGNING_KEY`, each a private JWK as JSON text; or
  `ARBITER_KEYS_DIR`, a folder (such as a mounted secret) with the two files. The first that
  is set wins, in that order, then the development folder. Without keys the server does not
  start, and no message quotes a key (`src/node-keys.mjs`).
- `scripts/production-keys.mjs --out <folder outside the repository>` makes production keys
  there (`arbiter-private-key.json`, and `fly-secrets.env` for `fly secrets import`, both
  readable by their owner only) and writes their public halves under `"production"` in
  `shared/arbiter-keys.json`; it refuses a folder inside the repository and prints key ids
  only. A production build (`GUILD_USE=production npm run build`) then seals every member
  and sample seller to them and pins them in every page. `deploy/README.md` has the steps.
- Each `kid` is the key's RFC 7638 thumbprint. At start the server says whether it holds
  the development or the production keys of `shared/arbiter-keys.json`, and warns when
  neither.
- `npm test` makes its own keys in memory, so it needs no key files.
- The desk pins the signing key: `tools/gen-shared.mjs` copies the `"sig"` key of
  `shared/arbiter-keys.json` into `sites/desk/js/arbiter-config.js`, with this arbiter's
  address from `"arbiter"` in `shared/site-addresses.json`. The settle step checks every
  receipt with that key and reads `GET /keys` only to say when it differs. So after new
  keys, run `npm run build`, or the desk shows each new receipt as not checkable.

## Limits on trying again

`src/attempts.js` is the counter interface, `take(key, nowMs, fingerprint, count) ->
{allowed, remaining, retryAt, repeat}` and `peek(key, nowMs, fingerprint, count)` (the same
answer, recording nothing), with an in-memory, sliding-window implementation. `count` is how
many attempts one call stands for, 1 by default.

**The team limit counts different questions, not requests.** The limit exists so a client
cannot find a member's private minimum by moving the cap, the deadline or an allowance a
little at a time. A request sent again word for word asks the same question and gets the
same answer, so it tells nothing new. The core files each settlement under a key, a hash of
**(caller address, member handles, kinds of work the team takes)**, with the request's
**fingerprint**, and allows 3 different fingerprints per key in 24 hours. A fingerprint
already in the key's window is a repeat: it is answered and not counted, even when the key
is at its limit, and its time stays the first one (after 24 hours it counts again).

The fingerprint (`requestFingerprint` in `src/settle.js`) is HMAC-SHA-256 over everything
the answer depends on:

- the whole request as the arbiter read it: scope (kinds, sizes, labels, follows, order),
  `notCovered`, deadline, team (addresses and who takes what), cap and allowances, but not
  its nonce or its `conditions` (the member's public words: no figure or term depends on them);
- each member's public data and opened private terms, as read for this settlement;
- the dates the rules count from: each member's today in their time zone, and the earliest
  today on Earth.

So the answer to a repeat is the same answer, recomputed (nothing about the answer is kept).

**One member, whoever else is on the team.** The team limit has a new key for every new set of
sellers, so on its own it starts again when a client adds a made-up seller. So the core also
counts, for each guarded seller in the request, the different questions **this address** has
asked about it: 5 in 24 hours (`SELLER_CALLER_LIMIT`), over `POST /settle` and `POST /deal`,
every item and every partner together (`deps.callerSellerAttempts`; `sellerCountKeys` in
`src/core.js`). Past it the answer is `429 too-many-attempts` with the seller's name; a repeat
is still answered.

- **Why 5.** The least that leaves an ordinary client alone: three budgets with one team, one
  partner changed, and one more budget with the new team are five different questions about
  the member who stays (`tests/attempts.test.mjs`). A client who has used up three teams with
  the same member in one day is stopped until the next.
- **What a seller is.** Two keys, and either can refuse. The first is the seller's kind, its id
  and its opened terms (through a keyed hash). The id is bound into the sealed envelope, so a
  copy of the files at another address opens to the same id and terms and is the same seller,
  and nobody else can put another id on those terms. The id alone would not do: ids are chosen
  freely, so another seller with the same id would share the count. The second is the seller's
  address, spelled one way (`placeOf`: host in lower case without a final dot, no scheme, no
  empty path steps, no needless escapes). It holds when the seller itself takes a new id or
  seals new terms. A seller that moves to a new address with a new id is a new seller.
- **What one question is.** With no deal, the receipt says for each item whether leaving it out
  would help. Each is an answer about the sellers that stay, at another budget, so a client
  with eleven small items of its own would get twelve answers for one question. A request with
  more than 3 items or packages of *other* sellers (`PARTS_PER_QUESTION`) counts as two
  questions about a seller, with more than 6 as three, and so on. A team of four with one part
  each counts as one. This is known before the search, so a refusal says nothing about the
  answer.
- **What one address is.** An IPv4 address, or the first 64 bits of an IPv6 one
  (`callerNetwork` in `src/address-guard.mjs`): the other 64 are the caller's own to change
  with every request. An IPv4 address written inside IPv6 (`::ffff:1.2.3.4`) is that IPv4
  address. This holds for every settlement, lookup and refused-request limit, and for the
  model relay's.

What is left after those five questions is in "Trying again" above: this limit takes away the
hour, not the answer.

**Samples and sellers without sealed terms.** The limits on different questions guard
sealed terms, so they look only at *guarded* sellers (`guardedSeller` in `src/core.js`): a
seller, offer or Guild Street member alike, that is not marked `"sample": true` in its own
public file (an `offer.json` or a `member.json`) and whose sealed terms open with this
arbiter's key. With no `sealed-terms.json`, or terms sealed to another arbiter's key,
nothing comes off a seller's public prices, so asking about it again and again finds
nothing its public file does not say; a sample's limits are made up for the demo.

- **Per address** (this limit): `POST /deal` and `POST /settle` skip it, and record
  nothing, when no seller in the request (no member on the team) is guarded. One guarded
  seller and it applies to the whole request, samples and unsealed sellers included. It
  has to: when a team's only unsealed member takes a package alone, the `smaller-scope`
  hint that leaves that package out is worked out from the other members' sealed terms
  alone, so moving the budget would probe them. Every answer and hint is worked out from
  the request's own sellers, so a request with no guarded seller leaks nothing private.
- **Per seller** (`SELLER_LIMIT`, and `SELLER_CALLER_LIMIT` for one address): only a guarded
  seller has a count. A sample or an
  unsealed seller is never counted, even in a request with a guarded seller, so nobody can
  use up a demo or a public-price member for a day. A prober with many addresses is still
  stopped by the guarded seller's own count.

Whether a seller is guarded is decided from its files at each request, and whether its
terms are sealed here is already public (each receipt's `sealedTerms`, and
`POST /check-seller`), so the exemption tells nothing new. A seller that deletes its
`sealed-terms.json` gives up what the limits guard: from then on it takes only its public
prices, and it is exempt. A seller that seals its terms here is guarded from that request
on; questions asked before told nothing about terms this arbiter could not open.

Before T46 only sample offers were exempt, so 100 different questions to one sample member
(for example from 34 addresses, 3 each) made Guild Street's desk answer `429 seller-limit`
to every visitor for a day. Before T52 the test was "every seller a sample", so a real
member with no sealed terms, such as the developer's own page, brought the limits back
although there was nothing to guard, and a sample member on a team with a real one was
counted per seller. The per-address hourly limit, the global limit and the per-host fetch
limit apply to every request. Receipt `/3` and `/4` are unchanged by it.
**When the answer could change, the request is a new question:** if a member edits their
public data or reseals their terms, or a new day begins in any member's time zone, the same
request has a new fingerprint and counts as another of the 3. A repeat therefore never
returns anything the client has not already been told, and nobody gets a free question by
waiting for a member to change their files. Changing only the order of the team is the same
key but a different fingerprint, so it counts; listing a package in `notCovered` is the same
key (the key holds only the kinds the team takes) and a different fingerprint.

The fingerprint is keyed with a secret only the arbiter holds (`deps.attemptSecret`; when
none is given the core makes 32 random bytes once per process, which lives exactly as long
as the in-memory counter). A plain hash of a request could be turned back into the cap by
hashing every likely amount; a keyed one cannot without the secret. The counter keeps only
the key, the fingerprint and the time: no amount, date, size or address. Several instances
that share one counter must be given the same `attemptSecret`, or a repeat sent to another
instance counts.

The HTTP adapter also allows 30 settlements an hour per address (`CALLER_LIMIT`), repeats
included: it bounds the work one address can cause as well as probing across teams. Both
limits count only a request that passed every check and reached the deal search, because
they exist to stop anyone probing a private limit, and a malformed or refused request
learns nothing about one. The core takes the per-address count just before the team's, so
a request over the per-address limit does not use up a team attempt.

A request that ends without a receipt (malformed JSON, too large, `400`, `422`, `502`, or
`429` from a limit in the core) counts instead towards a looser limit against abuse:
120 an hour per address (`REFUSED_LIMIT`). So a page that retries a bad request 30 times
does not block that address's next real settlement. Past 120, the address gets
`429 too-many-attempts` ("Too many refused settlement requests from this address") for
every settlement, good or bad, until the oldest refusal leaves the hour. The adapter checks
both per-address limits with `peek` before it reads the body. The numbers are in
`src/policy.js`; `GET /` and `GET /rules` state them. When an in-memory counter is full it
refuses new keys rather than forgetting old ones.

Every `/settle` and `/deal` answer, refusals included, carries `Tally-Attempts`: what is left
of the per-caller limits, as left/limit and the window in hours, such as
`Tally-Attempts: team=2/3 in 24h, address=27/30 in 1h, seller=4/5 in 24h`.
`team` is the limit on different questions for these sellers and kinds of work, given only
when the request had a guarded seller (the core counted it: `takeAttempts` fills a report the
adapter passes in); `address` is the settlements an hour from this address, read with `peek`
when the request did not get that far; `seller`, given with `team`, is this address's count for
the guarded seller it has the fewest questions left for. A repeat of the same terms leaves
`team` and `seller` as they were.
`0` means that limit refuses now. The header is outside the signed receipt, and
`Access-Control-Expose-Headers: Retry-After, Tally-Attempts` lets a page on any origin read
it. The desk shows a line from it under Settle terms only when it is there, and never counts
by itself (`sites/desk/js/settle-step.js`). The street's members are three samples and JP, who is real but has no sealed terms, so the
desk's demo team only ever gets `address`.

**New with version 4** (numbers in `src/policy.js`; `GET /` and `GET /rules` state them).
The design left them as proposals; these are the values in the code:

| Limit | Value | Counter | Why |
| --- | --- | --- | --- |
| Different questions per caller, sellers and items | 3 in 24 hours; a repeat is free | `deps.attempts`, the same key as `/settle` (a member is keyed by handle and kind on both endpoints; an offer by `offer:<id>` and `offer:<id>:<item>`) | Probing one seller's floor by moving the budget |
| Different questions per caller and seller, whoever else is in the deal | 5 in 24 hours (`SELLER_CALLER_LIMIT`); a repeat is free; more than 3 parts of other sellers count as more | `deps.callerSellerAttempts`, under two keyed hashes: the seller's id with its opened terms, and its address; only for a guarded seller | A prober who adds or renames throwaway sellers. `429 too-many-attempts` |
| Different questions per seller, all callers | 100 in 24 hours (`SELLER_LIMIT`); a repeat is free | `deps.sellerAttempts`, key `seller:<handle>` or `seller:offer:<id>`, on `/settle` and `/deal`; only for a guarded seller (not a sample, sealed terms that open here) | A prober with many addresses. It lets anyone use up a seller's day, so it is set well above one buyer's need. `429 seller-limit` |
| Settlements in all | 1,000 an hour (`GLOBAL_LIMIT`), repeats included | `deps.globalAttempts` | Bounds the work and the file reads of one instance. `503 too-busy` |
| Quotes and seller checks per address | 60 an hour (`LOOKUP_LIMIT`) | `deps.lookupAttempts` | They read files but nothing private, so they need no attempt count. `429 too-many-lookups` |
| File reads per seller host (name and port) | 60 a minute (`HOST_FETCH_LIMIT`, `HOST_FETCH_WINDOW_SECONDS`) | in `src/guarded-fetch.mjs` | The arbiter must not become a way to flood someone's site. `503 host-busy` |
| Settlements per address, refused requests per address | 30 and 120 an hour, as before | shared by `/settle` and `/deal` | |

The global count and both per-seller counts are looked at first, so a request they refuse uses up
nothing; then the per-address count and the caller's question limit are taken, then the
global and per-seller counts (`takeAttempts` in `src/core.js`). Each counter is optional in
the core and made in memory by `createArbiterHandler` when not given.

A stateless deployment (a serverless function, several instances) needs one shared store
that keeps each key's fingerprints with their times and checks and adds one atomically,
with an expiry: a Redis sorted set (`ZADD` scored by time, `ZREMRANGEBYSCORE`, in a script),
a Cloudflare Durable Object per key, or a DynamoDB item with a conditional update and a
TTL. The key and the fingerprints are already hashes, so the store learns nothing about
the team or the request.

## Address guards

The arbiter fetches addresses its callers give it (`src/address-guard.mjs`,
`src/guarded-fetch.mjs`):

- http and https only; no user name or password in the address.
- Ports 80 and 443 only (`only ports 80 and 443 are read.`).
- Private network addresses refused: loopback, RFC 1918, link-local (including
  `169.254.169.254`), carrier-grade NAT, unique-local and link-local IPv6, multicast,
  unspecified, documentation ranges, `localhost`, and IPv4 inside IPv6 forms (mapped,
  NAT64, 6to4). The check runs on every address a host name resolves to, inside the
  connection's own lookup, so a name cannot pass the check and then connect elsewhere.
  `--allow-private-networks` turns this off for local development.
- Redirects followed only to the same host name, at most 2.
- At most 64 KB per file, and each read within 5 seconds.
- At most 60 reads a minute from one host (host name and port), from every request
  together; past that a read is refused with `503 host-busy` and `retryAt`.
- No cookies or credentials sent.
- `--allow-private-networks` (local development) also allows any port. The per-host budget
  still applies, per host and port, so each local member server has its own.

## Threat model

**Trusted:** the arbiter sees both sides' limits in memory while it settles. It must be
trusted not to log, keep or share them. This one keeps nothing (no database, no logs of
bodies), its code is here, and every answer is checkable. A dishonest arbiter could still
read every member's terms and every client's cap: the sealing protects terms from everyone
**except** the arbiter whose key they are sealed to.

**Protected against:**

- Anyone reading a member's site: `sealed-terms.json` reveals nothing without the private
  key, and `sealSecret` stops guess-and-compare.
- Passing one member's terms off as another's, or next to altered public data (binding to
  handle and `publicSha256`).
- A client trying to get a cheaper price by sending prices or hours: ignored.
- A forged or edited receipt: the signature fails.
- Finding a limit to the cent within the hour from one address, by trying again with small
  changes or with made-up sellers (attempt limits; only sending the very same request again is
  free, and it gets the same answer). What a day still gives is in "Trying again" above.
- Guessing at a limit from the length of `sealed-terms.json`: it is filled up to whole blocks.
- Using the arbiter to reach private network services (address guards).

**Not protected against:**

- A determined prober. One address narrows a member's limit to about 0.2% of the price in a
  day, or to within cents with made-up sellers of its own, and two days or two addresses
  finish it. With many addresses the only bound left is 100 different questions a day per
  seller. Real protection needs settlements to cost something or to come from accountable
  clients. The hint that names a part to leave out is the largest single help to a prober;
  taking it away when a sealed seller is in the deal would leave the "budgets only" column,
  but it changes receipts, so it is not done here.
- A member's identity: the arbiter checks that sealed terms belong to the `member.json`
  beside them, not that the site is the member's real one. Someone can copy a member's
  files to another host; the directory, or a signed member identity, has to say which
  address is theirs.
- Bands of each side's limit: a deal at a step places the most the team allows within 5%
  of the public total for the client, and what the budget needed within the same band for
  members who pool their terms. Version 2 told the client nothing about members' limits
  but "deal or no deal"; version 3 tells it a band, and in return no longer hands members
  the exact cap.
- The cap, when no step fits and the budget is shared: the total equals it, so members
  learn it.
- Misstated limits. The mechanism is not strategy-proof for either side: a client who
  states a lower cap, or a member with the tightest terms who states a higher minimum,
  moves the price their way by about half as much, a step at a time, at the risk of no
  deal. No rule that always finds a deal when there is room, balances what the client pays
  with what the team gets and keeps everyone within their limits can prevent this
  (Myerson and Satterthwaite, 1983).
- Which step was needed: a changed term tells each side the step, and a no-deal hint says
  which kind of change would help. If the client shares that receipt, the hint also shows
  which yes-or-no allowance the client did not give, or that it offered less than 100%
  upfront, but never the figure it offered.
- Caller addresses behind a shared proxy share one count.

## Paying for visitors' model calls

The desk and the member pages chat through the agentify runtime, which calls an
OpenAI-compatible router from the visitor's browser. So that a visitor can
try them without a key, Guild Street pays for those calls during judging, up to a daily
limit, through a small relay on this server: `src/llm-relay.mjs`, at `/llm/v1` on the
arbiter's origin (`http://127.0.0.1:8090/llm/v1` locally,
`https://arbiter.guildstreet.site/llm/v1` in production). It follows
`tools/agentify/references/bundle_and_hosting.md`, "Paying for visitors' model calls".

The pages' manifests name it, generated from `"arbiter"` in `shared/site-addresses.json`
(`tools/gen-shared.mjs` for the desk, `tools/gen-member.mjs` for the members):

```json
"llm_router": {
  "base_url": "http://127.0.0.1:8090/llm/v1",
  "publisher_funded": true,
  "mock": false,
  "byok_router": "https://api.otari.ai/api/v1"
}
```

The runtime then calls the relay with no key and no `Authorization` header, and the first
line of **⚙ AI model settings** says "paid for by this site, no key needed". A visitor who
connects their own account (Connect with Otari, or a pasted key) moves to `byok_router`,
and their key never goes to the relay; the build refuses a manifest where the two match.

What it does with a call, `POST /llm/v1/chat/completions`:

- **One model.** It takes only the models in `RELAY_MODELS` (`src/policy.js`):
  `anthropic/claude-haiku-5.5`, exactly the model the desk's and the members' networks
  name (a test keeps them the same), and passes the name on unchanged. What the settings
  and the trace show is what runs. Any other model gets 400 with a sentence.
- **Guild Street's key, none of the browser's headers.** It builds the provider request
  itself: `Authorization: Bearer <key>` from a server secret (`OTARI_API_KEY`), the JSON
  type, nothing else. An `Authorization` header, cookies or any other header from the
  browser are dropped.
- **Its own request.** It passes on `model`, `messages`, `tools` and `tool_choice` only,
  with `stream: true` (it refuses anything else), `stream_options.include_usage` (so the
  provider reports the tokens) and `max_tokens` set to `RELAY_MAX_TOKENS` (8,192: Haiku
  5.5 thinks by default, and thinking counts as output). Fields such as `n`, a larger
  `max_tokens` or `temperature` are dropped. The body may be at most `RELAY_MAX_BODY`
  (256 KB); a larger one gets 413.
- **The stream unchanged.** The provider's answer is streamed back as it comes; the relay
  only reads the `usage` line on the way.
- **CORS for Guild Street's pages only.** The preflight and every answer, errors included,
  carry `Access-Control-Allow-Origin` for the desk, the four members, the arbiter's site
  and the arbiter's own origin, from `shared/site-addresses.json` (the "local" set when
  the issuer is on this machine, the "production" set otherwise; `LLM_RELAY_ORIGINS`
  replaces the list). A request whose `Origin` is another page's gets 403 before anything
  is read, since a `text/plain` request needs no preflight. A script that sends no
  `Origin` is not stopped by this; the limits below are what stop it.

Limits, all in `src/policy.js`:

| Limit | Value | Answer past it |
| --- | --- | --- |
| Money per UTC day, in all | $5 (`RELAY_DAILY_CAP_NANO`) | a chat reply (below): "Today's free allowance on Guild Street is used up. To keep going, connect your own AI account in ⚙ AI model settings." until midnight UTC |
| Money per UTC day, per caller address | $1 (`RELAY_ADDRESS_DAILY_CAP_NANO`) | a chat reply, with the same pointer to the settings |
| Calls per address | 300 in 10 minutes, 600 in 24 hours | a chat reply with `Retry-After` |
| Calls at once | 16 | a chat reply, "busy", `Retry-After: 5` |
| Body size | 256 KB | 413 |
| The provider's silence, before the first byte of an answer | 25 seconds a try (`RELAY_SILENCE_TIMEOUT_MS`) | another try while there is time, then 502 (below) |
| The first byte of an answer, whichever try brings it | 55 seconds (`RELAY_FIRST_BYTE_MS`) | 502 |
| One call in all, every try and the streaming | 75 seconds (`RELAY_UPSTREAM_TIMEOUT_MS`) | the stream ends, or 502 when none began |
| Tries answered 5xx that count nothing, per caller address | 30 in 10 minutes (`RELAY_FAILED_TRY_LIMIT`) | each further one counts at the estimate, and a call gets one try only |

**What it says when it cannot serve a chat.** A valid request past one of the first four
limits, or while the relay has no key, gets status 200 and an ordinary streamed chat
completion: one sentence as the assistant's text, `finish_reason: "stop"`, and the model name
`guild-street-relay`, since no model wrote it. The organizers' office-hour FAQ (2026-12-17)
allows a site to answer so when its free allowance runs out, and any OpenAI client can show
the sentence. Nothing is sent to the provider, nothing is spent, and the call is not counted.
`Guild-Relay-Limit` is what tells it from an answer: every Guild Street page's runtime
treats a reply with that header as a refusal, exactly as it treats an error status
(`shared/runtime-fixes/README.md`), so the sentence never becomes an agent's answer. A
request the relay does not take keeps its error status and a `text/plain` sentence: 400 (not
a chat request, another model, `stream` not true, no messages), 403 (another page's origin),
404, 405 and 413. These checks come first, so a malformed request gets its 4xx whatever the
allowance is.

**Up to three tries.** Now and then a call to the provider hangs, and now and then the provider
is down for some seconds. When a try is answered 5xx, brings no byte within 25 seconds, ends
without an answer or loses its connection, the relay hangs up on it, waits and asks again, up to
three times in all. The rules:

- Only while the visitor has been sent nothing. The relay waits for the first event of the
  answer before it sends even its own headers. Once a byte is on its way the call is never
  repeated, however it ends, so an answer is never doubled or stitched from two.
- **An answer that breaks off says so.** When the provider hangs up in the middle, runs into the
  75 seconds or closes with neither a `finish_reason` nor `[DONE]`, the relay ends the stream with an
  error event in its own format, `data: {"error":{"message":"The AI provider's answer broke off before
  its end.","type":"upstream_error","code":502}}`, and no `[DONE]` (`brokenEvent()`). It used to close
  it like a finished one, and a card then said "Answer stands" over half a sentence. The pages' runtime
  takes such an answer for a failed call. An older page ignores the event, as before.
- Not for a 4xx, 429 included (the provider refused the request, and would again), not for a
  redirect, not for anything the relay itself declines or refuses, and not when the visitor has
  left.
- **The schedule.** The pauses are 2 and 10 seconds (`RELAY_RETRY_PAUSES_MS`). After errors that
  come at once the tries are sent 0, 2 and 12 seconds into the call: far enough apart to outlast
  a restart or a moment's overload, and a visitor still reads that the AI did not answer after
  some 12 seconds. A silent provider gets two whole tries, at 0 and 27 seconds, and the relay
  gives up at 52. No try starts with less than 5 seconds left (`RELAY_MIN_TRY_MS`).
- **Why 55 seconds for the first byte, of the 75 for a call.** The organizers' Stage 1 check
  gives an answer 60 seconds to begin, and proxies commonly hang up after 60 seconds of silence.
  An answer that begins at the last moment still has 20 seconds to stream, and all of it is under
  the 90 seconds a card on the desk waits for its member. The 25 seconds come from the QA rounds
  of December 2026: of 277 calls, 273 were over, whole, within 5 seconds (median about 2.5), and
  the others took 20, 29, 61 and 66 seconds.
- **An error inside a 200** is no answer. A router in front of a model may send status 200 and
  only then find that the model does not answer; it says so in an event, or in a JSON
  body, or sends a web page. The relay reads that far (`firstEvent()`), and treats it as a failed
  try.
- **When an answer begins.** With its first event that says something: text, reasoning, a
  refusal, a tool call or a `finish_reason`. Comments that a router sends to keep the line open
  are no answer, nor is an event with only a role, an empty delta or usage, such as the one that
  opens most chat streams: with nothing else in 25 seconds (8 with a second provider), the
  provider is silent. A stream that ends with only such events is empty. Once the answer begins,
  the visitor gets everything read so far, unchanged and in order. (On 25 December one call to the
  first provider took 14.6 s for 94 tokens without a switch. A role event followed by silence is
  the likely cause; the log of that run does not prove it.)
- **A redirect** is not followed. Guild Street's key and the visitor's words go to the address the
  relay is set to and nowhere else. It is the provider's fault, answered 502 at once.
- It stays one call of the visitor's for the limits on calls (10 minutes, 24 hours, at once).

It shows in the log (`retry=<why>`, below) and on the answer, as `Guild-Relay-Attempts: 2` or `3`,
which Guild Street's pages can read. An answer from the first try has no such header.

**A provider that goes quiet is cut off, whenever it does.** Every wait of the relay's ends by
itself when the 25 or the 75 seconds are over or the visitor leaves, and the relay then closes the
provider's connection. It does not leave that to `fetch`: after the headers Node ties a read to
its signal only weakly, and once garbage had been collected neither limit fired, so a call kept
its place among the 16 for 301 seconds (QA, 24 December 2026).

**What a failed try counts towards the day's money.** The provider reports a call's tokens only at
the end of its answer, so nobody can say what a dropped try cost.

- Nothing: a 4xx and a redirect (the provider refused the request), a try that never reached the
  provider (no connection was made), and a 5xx in place of an answer, which has no token in it
  and reports none. A provider's outage then does not use up what a visitor may spend today: until
  24 December every call in one counted twice whole, some $0.016 for a call of 40 KB, so about 60
  calls took an address's whole dollar and 300 the day's five for everyone.
- The whole estimate (below, never under the cost): silence, a connection lost after it was made,
  an empty answer (nothing, or `data: [DONE]` alone), an error inside a 200.
- **So that nobody can hammer for free**, one address may have 30 such 5xx tries in 10 minutes, ten
  calls of three. Past that each is counted at the estimate, `no-retry=failed-tries` is in the
  log, and a call gets no second try. Whoever goes on is then stopped by the $1 of an address, as
  for answered calls. Whether some provider does bill for a 5xx cannot be known from here; if one
  did, at most 30 estimates an address in 10 minutes ($0.25 at 40 KB) would go uncounted, and the
  limit on the provider key itself is the backstop (`deploy/README.md`).
- Each later try must fit under both money limits by itself; when it does not, it is not made and
  the visitor gets the last one's failure.

**When the provider fails** and no try is left the relay answers 502, or 429 when the provider
said 429, with `text/plain` and no `Guild-Relay-Limit`. That is an error, not an allowance: the
relay cannot say when it ends, and a 200 would hide an outage from whoever watches the relay or
would try again. The organizers' check reads a 429 and every 5xx alike, as a router that is down
(not as a page that is broken), and then goes on with a visitor's key of its own.

**A second provider** (none by default). With these set, a call the first provider does not begin to
answer goes to another one, before the visitor is told anything:

| Variable | What it is |
| --- | --- |
| `LLM_RELAY_BACKUP_URL` | Its chat completions URL, in the OpenAI format; https only, except on this machine. |
| `LLM_RELAY_BACKUP_KEY_VARIABLE` | The name of the variable that holds its key, itself a server secret. |
| `LLM_RELAY_BACKUP_MODEL` | The model to ask it for, by its own name for it. |
| `LLM_RELAY_BACKUP_INPUT_PRICE`, `LLM_RELAY_BACKUP_OUTPUT_PRICE` | That model's prices in US dollars per million tokens, such as `0.10`. The day's limits count its calls by them, and a prompt past 100,000 tokens by five times them, as Claude Haiku 5.5 costs; without them they would count at another model's. |

On 25 December the first provider gave no byte to any call for 48 seconds: three visitors' calls
waited out 25 seconds, then a second try there was as silent. So with a second provider the relay
does not use up its tries at the first:

- **It turns to the other early**: at once after an error, and after 8 seconds without an answer that
  says something (below; `RELAY_SWITCH_MS`; 98 in 100 whole calls are over within 5). Not when the first refused the
  request itself (400, 413, 422): the other would too. Never after a byte of an answer.
- **When the other fails as well**, the one asked first gets one more try after 2 seconds, unless what
  was wrong there will not pass (a 4xx, a redirect). So three tries at most, in 55 seconds:
  silent all round, they begin at 0, 8 and 35.
- **For the next minute calls begin with the second** (`RELAY_AWAY_MS`), so that the 13 to 15 calls of
  a desk round do not each wait 8 seconds. The rule, held in memory: a call the first provider failed
  and the second served starts the minute; calls the second serves meanwhile do not make it longer.
  After it, one call tries the first again while the others stay with the second. If the first serves
  it, calls begin with the first again; if not, another minute. When the second fails while it is
  asked first, that call goes to the first at once, and if it is served there the first leads again.
- The request is the same but for the model, with its own key and none of the browser's headers.
- Every answer then says whose it is: `Guild-Relay-Provider: <host>`, which Guild Street's pages can
  read, and `provider=<host>` in the log, with the model that ran. A call that began with the second
  and was answered there has no `retry=`: it was one try.
- A try given up after 8 seconds counts whole towards the day's money, as every silent one does.
- **None of them set is no second provider**, and nothing about the relay changes: no header, no log
  field, no different time (a test pins the bytes). Some but not all of them set stops the server at
  the start, naming the missing ones; a key variable with nothing in it leaves the second provider
  out, and the start-up line says so.
- **Before setting it**: the pages name the model their network files name (Claude Haiku 5.5), in the
  settings and the trace. An answer from another model would run under that name there; only the
  header and the log would say otherwise. The visitor's messages would go to that provider too.
- **Claude Haiku 5.5 at its maker** keeps what the pages say true. Anthropic's endpoint in the OpenAI
  format takes what the relay sends, by its documentation
  (<https://platform.claude.com/docs/en/api/openai-sdk>, read 2026-12-25; no call was made):
  `stream`, `stream_options` (the usage at the end), `max_tokens`, `tools` with their schemas,
  `tool_choice: "auto"`, a tool's result by `tool_call_id`, and `Authorization: Bearer`. It ignores
  the `name` on a tool's result, and it puts system messages together at the start, where the pages'
  only one is. It refuses `temperature` or `top_p` below their defaults and `n` over 1, none of
  which the relay passes on. So only the model's name differs, which the relay changes. The key must
  belong to one workspace: a personal or service account key of the whole organization needs a header
  the relay does not send. Anthropic calls this endpoint one for testing and comparing models, not a
  long-term one, which is a reason to have it second. The settings, for `$0.10` and `$0.50` a
  million tokens (<https://platform.claude.com/docs/en/about-claude/pricing>):

  ```
  LLM_RELAY_BACKUP_URL=https://api.anthropic.com/v1/chat/completions
  LLM_RELAY_BACKUP_KEY_VARIABLE=ANTHROPIC_API_KEY
  LLM_RELAY_BACKUP_MODEL=claude-haiku-5-5
  LLM_RELAY_BACKUP_INPUT_PRICE=0.10
  LLM_RELAY_BACKUP_OUTPUT_PRICE=0.50
  ```

  with the key itself in `ANTHROPIC_API_KEY`, a server secret. To switch it off, unset the key or all
  five; four of the five stop the server at the start.

**What one address is**: the same as for the settlement limits, by the same function
(`callerNetwork` in `src/address-guard.mjs`). An IPv4 address, or the first 64 bits of an
IPv6 one, so changing address inside one's own network gives no new allowance; an IPv4
address written inside IPv6 is that IPv4 address. It holds for the 10 minutes, the day and
the money, and for the caller hash in the log.

**What one address can spend**: at most $1 of the day's $5, a fifth. Its 600 calls a day
would come to $0.60 at $0.001 a call and to $2.70 at $0.0045, so above about $0.0017 a call
the money limit is what stops it. A full desk round is 13 to 15 calls and about $0.01
(`qa/m20-report.md`), so ten rounds are about $0.10. It still takes only five networks to
use up a day, and one IPv6 customer may hold more than one network of 64 bits.

Every one of these chat replies carries `Guild-Relay-Limit`, which says why: `burst` (10
minutes), `day` (24 hours), `address-cap` (money per address), `daily-cap` (money in all),
`busy` (calls at once) or `not-configured` (no key). `Access-Control-Expose-Headers:
Retry-After, Guild-Relay-Limit` lets Guild Street's pages read both, so the desk says once
which limit and when to try again, from `Retry-After` (`RELAY_LIMITS` in
`src/llm-relay.mjs`). `not-configured` has no `Retry-After`. A provider's own refusal, passed
on as 429 or 502, has no such header.

Money is counted at Claude Haiku 5.5's list prices ($0.10 per million input tokens and
$0.50 per million output tokens, $0.50 and $2.50 past a 100,000-token prompt), from the
usage the provider reports at the end of the stream. While a call runs it holds an
estimate that is never below its cost (the body's bytes as input tokens plus 1,000, as it
came in or as it goes on, whichever is longer, and the whole `max_tokens` as output), so calls running at once cannot pass the cap together; an
answer with no usage line is counted at that estimate; for a try that brought no answer see
"What a failed try counts", above. The chat shows each of the relay's sentences as written. Behind Fly's
proxy, the address is `Fly-Client-IP` (`--client-ip-header`), as for the other limits.

**The counts live in memory.** A restart (every deploy) starts the day's money and the
per-address counts again, so the real ceiling is also set on the provider key
(`deploy/README.md`, "The model relay's key"). Only one machine runs, so the counts are
not split.

**Without a key** (`OTARI_API_KEY` not set) the arbiter starts as usual and the relay
answers every chat with "Guild Street's free AI is not set up on this server. To chat,
connect your own AI account in ⚙ AI model settings." (status 200 and `Guild-Relay-Limit:
not-configured`, as above). The chat shows that sentence, and
the visitor can connect their own account there. This is what `npm run serve:arbiter`
does on a machine without the variable. To try it locally with a key:

```shell
read -rs OTARI_API_KEY && export OTARI_API_KEY   # paste at the silent prompt
npm run serve:arbiter
```

`GET /llm/v1/models` answers either way, in the OpenAI list format, with a `relay` block:
`configured` (it has a key), `available` (configured and under today's cap), the cap in
dollars and the `max_tokens`. `deploy/check-production.mjs` reads it, and so does the
settings panel when it checks the model.

**What it logs.** One line per call: `relay <time> caller=<hash> model=<model> in=<tokens>
out=<tokens> status=<status> [reason=<why>] [fault=<whose>] [retry=<why>] [no-retry=<limit>]
[provider=<host>] <ms>`. A declined chat is logged with status 200 and its reason, such as
`status=200 reason=daily-cap`.

- `fault` is on every call the provider did not finish, and on no other. `fault=provider`: it
  answered 5xx or 408, redirected, stayed silent or broke off. That is an outage of theirs: wait, or
  set a second provider. `fault=account`: it refused Guild Street's key, credit or rate (401, 402,
  403, 429); somebody has to look at the account. `fault=relay`: it refused what the relay sent (any
  other 4xx); the relay or its settings are wrong. A line without `fault` is an answer, a visitor who
  left (`reason=stopped`) or something the relay itself declined.
- `retry` says that the provider was asked again, and what was wrong with each try before the last,
  in order: `upstream-timeout` (silent), `upstream-unreachable` (no connection, or lost before any
  answer), `upstream-broken` (lost after the headers), `upstream-empty`, `upstream-error-event` (an
  error, or no chat at all, inside a 200, with the error's status where it names one), or `upstream-<status>`. `reason` is the
  last try's; the tokens on the line are too.
- `no-retry` names the limit that had no room for another try: `daily-cap`, `address-cap` or
  `failed-tries`.
- `reason=stopped fault=provider` with status 200 is an answer that ran into the 75 seconds;
  `reason=stream-broken` one the provider broke off or closed before its end.
- `(estimated)` after the tokens: counted at the estimate. Without it a failed try counted nothing.

To watch it: a few `retry=` with status 200 are what the tries are for; `status=502
fault=provider` is what a visitor saw as "did not answer"; with a second provider, `provider=` its host
for a minute or more is the first one's outage; one `fault=account` or `fault=relay` is
enough to look.

The caller is the first 12 hex digits of
a SHA-256 of the address (an IPv6 one's network) with a random salt made at start, so the log never holds an
address and the hash changes with each restart. Never a message, a tool result, a key or a
header. With `LLM_RELAY_DEBUG_ERRORS=1` it also logs the first 300 characters of a
provider's error reply, which can quote the request; leave it off in production. If the
provider repeats Guild Street's key in that reply, the line has `[key removed]` in its place
(as upstream PR #213 does for a visitor's key in the browser runtime). The browser never
gets the provider's reply, only the relay's own sentence (`RELAY_MESSAGES.upstream`).

**Changing the provider.** `LLM_RELAY_UPSTREAM_URL` is the provider's chat completions URL
(default `https://api.otari.ai/api/v1/chat/completions`; https only, except on this
machine), and `LLM_RELAY_KEY_VARIABLE` names the variable that holds its key (default
`OTARI_API_KEY`). The model name passes on unchanged, so a provider that names Haiku 5.5
differently needs `RELAY_MODELS` and the networks' `model_name` changed together.

**What the page says.** The desk says, beside the assistant: "Guild Street pays for this
demo's AI during judging, up to a daily limit. Your messages pass through our relay to its
AI provider, and may go to a second one when the first does not answer; the relay keeps no
copy." Each member page says the same. The relay stores nothing; each provider's own
retention is the provider's.

## Honest limits

- It must be trusted, as above. It is one implementation, not a protocol standard.
- The sealing is a stated ECIES construction, not HPKE.
- The attempt counter lives in one process; restarting it resets the counts. So it runs as
  one always-on machine (`deploy/fly/fly.toml`); a second machine would count apart. The
  model relay's spending count is in the same memory: a restart starts the day again.
- The model relay's limits are per address. Someone with many addresses can use up the
  day's $5 for everyone; past it visitors need their own account.
- There are no accounts, no payments and no contracts. A receipt records terms only.
- The sample members' private files are in this repository in plain text, because they
  are invented and the tests need them. A real member keeps `members/private/<handle>.json`
  on their own machine and publishes only the sealed file.
- One currency per settlement; teams of up to 4 and scopes of up to 7 packages.
- A member's start rule (`startsAfter`) and their sentence about it in `workingRules` are
  separate fields; nothing checks that they agree. The arbiter applies only `startsAfter`.

## Run your own, or replace it

- **Another arbiter:** run this folder with your own keys (`ARBITER_*` variables) at your
  own address. Members who trust you seal to your key and publish the file on their own
  site; terms sealed to another key are reported as `other-arbiter` and treated as none.
- **Another mechanism:** `deal(request, deps, context)` and `settle(request, deps, context)`
  are the whole decision, both on `src/core.js`. Keep the requests, the receipts and the
  sealed-terms format, and swap the search and split in `src/core.js`, or bump the rules
  version and describe the new rules in `src/policy.js`.
- **No intermediary:** when the public quotes fit and a member on the team publishes no
  sealed terms, the price is the public quotes, and any page can see the deal from the
  members' `member.json`. The arbiter is for the case where limits must be compared
  without being shown.

## Files

| Path | What it is |
| --- | --- |
| `server.mjs` | The HTTP adapter (Node `http`, no framework): the API routes, then the site's files. |
| `src/static-site.mjs` | Serves `sites/arbiter/` on the API's origin, with the hosting headers (Node). |
| `src/core.js` | The core over sellers: the search (`combinations`, `findDeal`, `compareDeals`), the price (`splitPrice`, `shareCap`), minimums (`minimumOf`), hints (`findHints`), the attempt key and keyed fingerprint, and every settlement limit (`takeAttempts`). Pure. |
| `src/deal.js` | `POST /deal` (`deal`), `POST /quote` (`quoteSellers`), `POST /check-seller` (`checkSeller`): the general request, reading each seller's folder, and receipt `/4`. |
| `src/settle.js` | `POST /settle`: the Guild team request (scope, follows, notCovered) and receipt `/3`, on the core. |
| `src/sellers/member.js` | A Guild Street member as a seller: reading and opening their files, label rules, dating with the scheduler, their minimum. |
| `src/sellers/offer.js` | A seller's offer as a seller: reading and opening its files, pricing its items, ready dates. |
| `src/offer-data.js` | `checkOffer`, `checkOfferTerms`, `sealablePart` for offers. No imports. |
| `src/terms.js` | The terms vocabulary, its steps and its concessions. No imports. |
| `src/schedule.js` | When each package starts (`TeamSchedule.plan`). No imports; `tools/gen-shared.mjs` copies it into the desk as `sites/desk/js/team-schedule.js`. |
| `src/policy.js` | The fixed choices (steps, including the 2.5% discount step and why, and limits) and the plain-language rules. |
| `src/sealed-terms.js` | Seal and open, Web Crypto only. |
| `src/private-terms.js` | The shape of private terms, checked by the generator and after opening. |
| `src/public-data.js` | Checks a member's fetched `member.json`, including `packages[].startsAfter` (the same rule as `tools/gen-member.mjs`). |
| `src/rules.js` | Imports the member sites' rules module and package table. |
| `src/keys.js` | Key import, thumbprints and the public key set (Web Crypto). |
| `src/node-keys.mjs` | Loads private keys from the environment or files (Node). |
| `src/receipt.js` | Signs receipts. |
| `src/verify.js` | Canonical JSON, base64url and `verifyReceipt` (formats `/1` to `/4`); no imports, runs in browsers. Copied into the desk as `sites/desk/js/verify-receipt.js`. |
| `src/attempts.js` | The attempt counter interface and the in-memory counter. |
| `src/llm-relay.mjs` | The model relay at `/llm/v1` (Node): the model check, the request it builds, the stream, the spending count (`RelaySpend`), the usage reader, CORS and the log line. See "Paying for visitors' model calls". |
| `src/address-guard.mjs`, `src/guarded-fetch.mjs` | Which addresses and ports it reads, how, and how often per host (Node). And what every per-address limit counts as one address (`callerNetwork`). |
| `scripts/dev-keys.mjs` | Development keys (`npm run keys:arbiter`). Keeps the `"production"` block of `shared/arbiter-keys.json`. |
| `scripts/production-keys.mjs` | Production keys, outside the repository; their public halves under `"production"` in `shared/arbiter-keys.json` (`deploy/README.md`). |
| `examples/request.json` | The request under "The request", for trying the arbiter with the sample members (a test keeps the two the same). |
| `examples/deal-request.json` | The request under "POST /deal: any sellers" (a test keeps the two the same). |
| `tests/` | Node tests: sealed terms, receipts `/3` and `/4` (and the desk's copies), settlements worked by hand (including both scenes of the v2 proposal), deals worked by hand (the design's worked example to the cent, ready dates, mixed bundles, every refusal), offer checks, the scheduler, the public data checks, the count of one address's questions about one seller (`attempts.test.mjs`), four property tests (random teams, random order and packages nobody takes, `/deal` equal to `/settle` on random teams, random offers), address guards (ports, per-host reads), the HTTP adapter and its limits, the model relay against a fake provider (`llm-relay.test.mjs`), one-origin serving and its headers (`one-origin.test.mjs`), where keys come from and the production key script (`keys-loading.test.mjs`), and the deploy files checked without Docker (`deploy.test.mjs`: the image's files from the import graph, `fly.toml`, each static site's `vercel.json`, the production addresses). |
| `tests/fixtures/` | The two sample sellers of the worked example, Harbor Inn and Lantern Walks, as the tests serve them: offers and plain-text private terms, sealed to a test key in memory. Their sites are `sites/arbiter-sellers/`. Also receipts `/3` and `/4` pinned byte for byte (`receipt-v3-pinned.json`, `receipt-v4-pinned.json`; the `/4` requests are in `tests/receipt-v4-cases.mjs`). |
| `.gitignore` | Keeps private keys out of the repository. |
