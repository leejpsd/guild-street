# Security

What the design is meant to guarantee, how to check each point, and what it does not
guarantee. Guild Street is a small project made for a challenge; nobody outside it has audited
it.

## A visitor's own AI key

**Guarantee.** A key or sign-in a visitor adds goes from their browser straight to the model
provider. It is not sent to Guild Street's servers.

- The browser keeps it in its own storage for that site. On local host names only, the runtime
  also copies it into a cookie that other local pages on that host can read.
- Guild Street's one server is the arbiter, which also runs a model relay for visitors who
  have no key. A visitor with their own key is moved off the relay: the runtime sends the key
  only to the provider the key belongs to (it recognizes Otari, OpenAI, Anthropic, Google,
  Groq and OpenRouter keys by their first characters), to the provider address the visitor
  enters, or otherwise to the site's `byok_router` (hosted Otari).
- The build refuses a manifest in which the relay and `byok_router` are the same address
  (`tools/agentify/scripts/build_network.mjs`). The relay also drops any `Authorization`
  header it receives (`services/arbiter/src/llm-relay.mjs`).

**Check.** Connect a key and watch the browser's Network panel. Tests:
`sites/desk/tests/relay-route.test.mjs`, `sites/desk/tests/key-leak.test.mjs`,
`services/arbiter/tests/llm-relay.test.mjs`.

**Without a key**, your messages and the board data the assistant reads pass through the relay
to the model provider, on Guild Street's account. The relay's log holds the time, a hash of the
address, the model, token counts and the status, never a message.

## The buyer's budget and terms

The budget and what the buyer could give are typed into private fields that no agent's tool
reads, and go in one request to the arbiter. They are in no model call and nothing sent to a
member's site. Test: `sites/desk/tests/private-budget.test.mjs`.

## No third-party scripts, fonts self-hosted

The pages load their scripts, styles and fonts from their own origin. They do talk to other
origins on purpose: the other Guild Street sites, the arbiter, and the model provider.

**Check.** Read the pages' HTML, or filter the Network panel by domain. Since 2026-12-25 every
site also sends a Content-Security-Policy header that enforces it:
`curl -sI https://guildstreet.site/ | grep -i content-security-policy`. Only the site's own
script files run (`script-src 'self'`: no inline script, no script from another origin), there
is no `<base>` and no plug-in content, and member pages and Tally House open no frames. The two
sample seller pages run no script at all. The policies are in
`services/arbiter/src/page-policy.mjs`, and `deploy/check-production.mjs` compares what
production sends with that file.

**Not guaranteed.** Styles may still be inline (`style-src 'unsafe-inline'`). `connect-src`
allows any `https:` host, because a visitor's key goes to the provider they choose and the
sites call each other. The policy sets no `frame-ancestors`, because other sites frame a
site's bridge page in order to call it. Trusted Types are not used.

## The arbiter reads terms from the sellers' own sites

A deal request carries addresses and items, never a price, hours or a floor: any such field is
dropped. The arbiter fetches `offer.json` or `member.json`, and `sealed-terms.json`, from each
seller's site every time. When it fetches, it refuses private, loopback and link-local
addresses (checked on the resolved address), ports other than 80 and 443, redirects to another
host, large or slow files, and it sends no cookies.

**Check.** `services/arbiter/tests/guard.test.mjs`, `services/arbiter/tests/deal.test.mjs`;
`services/arbiter/README.md`, "Address guards".

## A visitor's shop online

- Putting a shop online sends what its maker typed in the form, and nothing else, to
  `shops.guildstreet.site`. The form says so before the press. It is kept as one private file until
  60 days after the last save, or until its maker takes it offline; then it is deleted. A copy may
  still show for up to 5 minutes.
- The service takes data, never a page, a file or a script. It checks every field and makes the page
  itself, under `script-src 'self'`.
- Only the browser that put a shop online can change it or take it offline: it holds a random token,
  and the service keeps the token's SHA-256. There is no account, so a lost token cannot be given back.
- Nobody checks who made a shop. Each page says so, has a link to report it, and asks search engines
  not to list it. The maker of Guild Street can take any shop offline.
- A shop's address gives it no rights: the relay, the settle window and the desk go by exact
  origins, and no visitor's shop is among them. Its own chat needs the visitor's AI key.
- Limits: 200 shops at once, 3 new shops and 20 saves a day from one network.

How it is done: [`services/shops/README.md`](services/shops/README.md).

## Sealed limits

A seller's lowest terms are encrypted in the seller's browser to the arbiter's public key
(ECDH P-256, HKDF-SHA-256, AES-256-GCM) and bound to the seller's id and the digest of the
public file, so they cannot be moved to another seller or kept beside altered prices. The file
is padded so its length does not tell the numbers. To slow down guessing, the arbiter limits how
many different questions an address may ask, and how many may be asked about one seller.
Samples are not limited.

**Check.** `services/arbiter/src/sealed-terms.js`;
`services/arbiter/tests/sealed-terms.test.mjs`, `attempts.test.mjs`.

## Signed receipts

A receipt is signed with ES256 (ECDSA P-256, SHA-256) over its canonical JSON (RFC 8785). The
public keys are in `shared/arbiter-keys.json` (the `production` block for the live arbiter) and
at `GET /keys`.

**Check one.** `services/arbiter/src/verify.js` has no imports and runs in Node 22 and in
browsers. With a receipt saved as `signed.json`:

```js
// check.mjs, run from the repository root: node check.mjs
import { readFile } from "node:fs/promises";
import { verifyReceipt } from "./services/arbiter/src/verify.js";

const signed = JSON.parse(await readFile("signed.json", "utf8"));
const keys = (JSON.parse(await readFile("shared/arbiter-keys.json", "utf8"))).production;
console.log(await verifyReceipt(signed, keys));   // {ok: true, receipt} or {ok: false, reason}
```

Also check what a signature does not say: that `format` is one you expect, that `issuer` is the
arbiter you meant, and that `request.nonce` is the one you sent (always in
`guild-arbiter-receipt/4`, and in `/3` whenever you sent a nonce to `/settle`). A nonce ties an
answer to your request; it does not name one receipt. A receipt's identity is its `id`, not its
signature text: more than one signature text can pass for the same receipt. Use the `receipt`
that `verifyReceipt` returns: it is a copy of exactly what was signed. Or send the receipt to
`POST /verify`, which answers with the `id` of the receipt it checked.

## The relay's limits

It runs one model (`anthropic/claude-haiku-5.5`), only streamed, with at most 8,192 output
tokens a call and a 256 KB body. It stops at $5 of model calls per UTC day, $1 per caller
address, 300 calls in 10 minutes and 600 a day per address, and 16 calls at once. Its CORS
header allows Guild Street's own pages only. That does not stop a script that sends no
`Origin`; the limits above do. The values are in `services/arbiter/src/policy.js`.

## What is not guaranteed

- **The arbiter must be trusted.** It sees both sides' limits in memory while it settles. It
  keeps no database, no terms and no request bodies, and you have to take that on trust for
  the one we run. You can run your own.
- **A determined prober can learn a limit.** With enough days or addresses the attempt limits
  do not hold; the measured figures are in the README.
- **A settled price tells each side something**: a band about 5% of the public total wide, and
  the exact budget when no 2.5% step fits.
- **The mechanism is not strategy-proof.** A side that misstates its limit moves the price its
  way, at the risk of no deal.
- **The arbiter does not know who owns a site.** It checks that sealed terms belong to the
  public file beside them, not that the site is that person's real one.
- **Attempt and spending counts are in one process's memory**; a restart resets them.
- **Checks on agents' answers read English patterns.** Some false statements get through; see
  the README's measurement.
- **The sample sellers' and members' private terms are public** in this repository. They
  protect nothing and are not meant to.
- **No payments, no contracts, no accounts.**

## Reporting a problem

Report anything security-sensitive privately: on this repository's GitHub page, open the
Security tab and choose "Report a vulnerability"
(https://github.com/leejpsd/guild-street/security/advisories/new). Only the maintainer sees a
report until it is published.

Everything else can go in an issue. Issues are public, so do not include a real key or
anyone's private terms.
