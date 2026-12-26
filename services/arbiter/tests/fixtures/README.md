# Test fixtures: two sample sellers, and receipts /3 and /4 pinned

The worked example of `planning/arbiter-service-design.md`, section 2.8. Both sellers are
invented for the tests and marked `"sample": true`; their prices and limits are made up.

| Folder | What it is |
| --- | --- |
| `harbor-inn/offer.json` | Harbor Inn's public offer (`guild-arbiter-offer/1`). |
| `harbor-inn/private-terms.json` | Its private terms in plain text: the tests seal them to a key made in memory. |
| `lantern-walks/offer.json` | Lantern Walks' public offer. |
| `lantern-walks/private-terms.json` | Its private terms in plain text. |

A real seller never publishes the plain-text terms: it seals them in its own browser and
publishes only `sealed-terms.json`.

## `receipt-v3-pinned.json`

The exact bytes `POST /settle` answers with for seven fixed requests (scenes A and B, a
halfway deal, a no-deal, and three refusals): for a 200, the canonical JSON (RFC 8785, the
bytes the arbiter signs) of the receipt `/3` without its signature; for an error, of the
body. `settle.test.mjs` ("receipt /3, byte for byte") recomputes each and compares the
strings, so any added, dropped or reordered field fails. The values were taken from the
arbiter at commit 10e8035 (before T46) and match the current code byte for byte. They
depend on `members/data/` and `members/private/` of mina, jp, aiko and tomas: when that
sample data changes on purpose, regenerate the file from the code before the change and
check that only the expected fields moved.

T29 (12/15): JP became Eddy Lee, a real member (`sample: false`). The pins were retaken
from the current code and compared with the old ones: only JP's `name` (now "Eddy Lee"), his
`sample` flag, the first word of his name in the arbiter's sentences ("Eddy") and each
receipt id moved (`scene-a`, here, and `members` and `members-no-deal` in /4); every price,
hour and date is unchanged.

p56 (12/26): Mina's rule on payment became one of the `conditions` of her packages. The pins stay as
they were taken: the tests take the conditions out of the receipt, give what is left its id and compare
that (`withoutConditions()` in `../helpers.mjs`), then check that her rule is all they took out
(`scene-a`, here, and `members` in /4).

## `receipt-v4-pinned.json`

The same for `POST /deal` and receipt `/4`: nine fixed requests, listed in
`../receipt-v4-cases.mjs` (the worked example, a halfway deal, a shared budget, a no-deal,
a nonce, a real seller with no sealed terms, two Guild Street members with and without a
deal, and a malformed request). `deal.test.mjs` ("receipt /4, byte for byte") recomputes
and compares them. The values were taken from the arbiter at commit 95691cc (before T52
changed which sellers the question limits count), by running the cases module against that
commit's code, and match the current code byte for byte. To regenerate, run the same cases
against the code before the change and check that only the expected fields moved.
