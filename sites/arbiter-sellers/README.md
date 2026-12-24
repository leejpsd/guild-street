# The arbiter's two sample sellers

Harbor Inn and Lantern Walks, the sellers of the arbiter's worked example
(`planning/arbiter-service-design.md`, section 2.8). **Both are invented for the demo**:
their offers, prices and sealed limits are made up, and each says so on its page and in its
`offer.json` (`"sample": true`).

Each folder is a static site of its own, so the example shows "each seller on its own site":

| Folder | Served at, locally | In production (placeholder) |
| --- | --- | --- |
| `harbor-inn/` | http://127.0.0.1:8092/ | `https://harbor-inn.guildstreet.site/` |
| `lantern-walks/` | `http://[::1]:8093/` | `https://lantern-walks.guildstreet.site/` |

The addresses are `arbiterService.sellers` in `shared/site-addresses.json`.

## Files

| Path | What it is |
| --- | --- |
| `<id>/offer.json` | The public offer (`guild-arbiter-offer/1`). **Source**: edit it here. Based on `services/arbiter/tests/fixtures/`, without `page` and with Harbor Inn's `validUntil` moved to 2027-06-30, so the offer outlasts judging. |
| `<id>/sealed-terms.json` | Generated: the private terms sealed to the arbiter's key in `shared/arbiter-keys.json`, bound to the offer's `id` and to this `offer.json`. |
| `<id>/index.html` | Generated: the seller's one-screen page, its prices from `offer.json`. |
| `<id>/vercel.json` | Generated: the static host's headers (`deploy/vercel.md`): CORS and a JSON type on `offer.json` and `sealed-terms.json`, revalidation on everything, and a `Content-Security-Policy` that lets no script run (the page has none). |

The private terms in plain text (lowest prices, discounts) and a `sealSecret`, so the build
seals repeatably, are in `tools/sample-sellers/<id>.private.json`: outside `sites/`, so no
deploy of a site folder can publish them (the member sites' tests check that no private
term is anywhere under `sites/`). They are sample data, kept in the repository as the sample
members' are (`members/private/`).

In production each seller is its own Vercel project, `https://harbor-inn.guildstreet.site/`
and `https://lantern-walks.guildstreet.site/`, sealed to the production key by
`GUILD_USE=production npm run build` (`deploy/README.md`).

`tools/gen-arbiter-site.mjs` writes the generated files (`npm run build`), with
`tools/seal-offer-terms.mjs` for the sealing. Any edit to `offer.json` or a private file, or
new arbiter keys, needs `npm run build`; `node tools/gen-arbiter-site.mjs --check` fails
until then.

A real seller does none of this: it writes `offer.json`, seals its terms in its own browser
with the arbiter's seal tool (`sites/arbiter/seal.html`, a fresh random key each time, no
`sealSecret`), and uploads the two files.

## Serve them

From the repository root:

```shell
node tools/agentify/scripts/serve_site.mjs sites/arbiter-sellers/harbor-inn --port 8092 --open-as 127.0.0.1
node tools/agentify/scripts/serve_site.mjs sites/arbiter-sellers/lantern-walks --host ::1 --port 8093
```

The arbiter reads the files from its server, so a seller needs no CORS header and no framing
rule. Locally, the arbiter must run with `--allow-private-networks` (`npm run serve:arbiter`
does) to read these loopback addresses on ports other than 80 and 443.

Deploy each seller folder as a site of its own: the folder is the seller's whole site.
