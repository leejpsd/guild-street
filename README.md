# Guild Street

*A street, not a mall.* An entry for the Open Agentic Web Challenge.

## What it is

Independent freelancers each have their own agentic website, and each site's agent answers a
job for its owner, under rules the owner wrote in plain words. A client writes the job on the
desk, where a guildmaster agent splits it into packages and, once the client approves, the
freelancers are asked. Tally House is an arbiter that any site can call: code settles one
price halfway between what the buyer's budget needs and the most the sellers' sealed terms
allow, in public 2.5% steps, and signs the term sheet.

**How it works.** Six websites, each at its own address with its own Neuro SAN agent network
(the desk, four freelancers and Tally House), run in the visitor's browser by the organizers'
runtime. The desk's two agents split a request into packages. The client approves who is asked
and the exact words; then the page loads each freelancer's network from that freelancer's own
site and asks it. Code compares the prices, hours and dates in every answer with that site's
own data and rejects the answer when it finds a wrong one. Nothing is asked or settled until the
client presses the button.

**A shop of your own.** Fill in one form on the street ("Open a shop"), press "Put it online",
and your page, with its agent, opens at `<name>.guildstreet.site`. It is free, with no account and
no hosting to arrange. Any desk can ask it by that address. It stays up for 60 days after your last
save, you can take it offline from the same browser, and the page says that a visitor made it and
that Guild Street has not checked who they are. Or download it and host it yourself.

Live:

- The film, 1:49: <https://youtu.be/MMylqGzW1ro>
- The desk: <https://guildstreet.site/>
- The freelancers: <https://mina.guildstreet.site/>, <https://tomas.guildstreet.site/>,
  <https://aiko.guildstreet.site/>, <https://jp.guildstreet.site/>
- Tally House, its API and its own agentic site: <https://arbiter.guildstreet.site/>
- Two sellers that are not freelancers: <https://harbor-inn.guildstreet.site/>,
  <https://lantern-walks.guildstreet.site/>

**The example, end to end, with no key.** On the desk take the example note, then press "Pin
it", "Find members", "Ask 3 agents", "See teams" and "Choose". Enter a budget of 3800, set the
upfront payment to "Up to 50%", tick the box that settles without the privacy notice, and press
"Settle terms": $3,726 instead of $4,140, signed. With no upfront payment allowed, a $3,800
budget gives "No deal", and the page lists the kinds of change that might help without naming
anyone's limit. When the AI cannot be reached, the page offers a recorded run of the same
example instead.

The six agent sites are published as an AI Catalog at
<https://guildstreet.site/.well-known/ai-catalog.json>, and the domain is listed in the
[NANDA Index](https://nandaindex.org/) as `urn:air:guildstreet.site:catalog:root` (checked
2026-12-24). The listing shows who controls the domain; it does not check that an agent works.

## What is real and what is sample

Mina, Tomás and Aiko are sample profiles: their names, rates, rules and private limits are
invented. So are the sellers Harbor Inn and Lantern Walks. JP (`jp.guildstreet.site`) is the
maker's real page. No hired work has happened through it, or through any of the others. A
receipt from Tally House records terms; it is not a contract and not a payment.

The sample profiles' private terms are in this repository (`members/private/` and
`tools/sample-sellers/*.private.json`), so that the build and the tests reproduce the
demonstration and anyone can check a settlement by hand. A real member's private file never
leaves their machine: there is none here for JP.

## What was measured

### 1. What a settled price gives away

2026-12-22, 1,000 random deals between one buyer and one seller, price only, both rules given
the same inputs; 641 closed. No model is involved. The deals are random (seed 20261222), not
real ones. The comparison is with the rule of the organizers' reference arbiter, which settles
halfway between the two limits.

| | Reference rule | Tally House |
| --- | --- | --- |
| Deals where a buyer who knows the rule can work out the seller's lowest price to within one cent | 641 of 641 | 0 of 641 |
| Range of the seller's lowest price left unknown, median, as a share of the public price | 0.001% | 4.997% |

Where Tally House gives things away:

- When no 2.5% step fits, the budget is shared and the receipt shows the buyer's budget to
  the cent: 20 of the 641 deals.
- A limit is not safe from a buyer who keeps asking with chosen budgets. After 3 questions a
  median of 0.695% of the price is left; going on, the buyer has the limit to the cent after
  12 questions (median; at most 16).
- A buyer who adds three made-up sellers of their own and uses the 5 questions a day one
  address gets about a real seller was left with at most two possible values in 29 of 100
  cases.

Script: [`qa/headline/limit-reveal.mjs`](qa/headline/limit-reveal.mjs). Results:
[`qa/headline/results/limit-reveal.md`](qa/headline/results/limit-reveal.md) and `.json`.

### 2. Answers that state something the member's own site never said

2026-12-22. The material is 279 answers that real models wrote as members' agents between
2026-12-09 and 2026-12-22 (gpt-5.4-mini, Claude Haiku 5.5, qwen3.8-flash). The script puts
each through the desk's real round, with and without the desk's check of figures. It calls no
model.

- **The answers as written:** 277 stand, 1 could not be read, and 1 was rejected for a figure
  (a finish date a year off). No other answer was rejected for a figure.
- **83 ways of altering an answer, listed before the first run:** 20,258 altered copies would
  reach the visitor with no check. **399 (2%) get past the check**, in 5 of the 83 forms
  (hours written as weeks, a wrong weekday, a weekday alone, "in N days", "tomorrow"). A
  simple check that only asks whether every number is somewhere in the site's data lets 9,879
  through. The check was extended after a first run found holes, with this list known.
- **Only the value changed, the model's own writing kept** (14 of those forms, 3,027 copies
  of 250 answers): none get past. This group was drawn after the first run.
- **32 new forms, written after the check was finished and run once:** 19 were stopped
  completely; **13 got through, 2,856 of 8,090 copies (35.3%)**, for example "mates' rates",
  "by Thanksgiving" and "two fifths are due upfront". Their author also wrote the check, so
  this is not a blind test.
- **True sentences added to the answers:** none rejected, of 3,584 and of 4,608.
- 112 of the 279 answers are also in the desk's tests, and the check was corrected against
  them.
- A rejected card still shows what the agent wrote, under the word "Rejected".

Script: [`qa/headline/answer-check.mjs`](qa/headline/answer-check.mjs). Results:
[`qa/headline/results/answer-check.md`](qa/headline/results/answer-check.md) and `.json`.
Material: [`qa/headline/material.json`](qa/headline/material.json), files in
[`qa/t6/results/`](qa/t6/results/).

Both scripts need only Node.js 22 and write their result files again, byte for byte:

```shell
node qa/headline/limit-reveal.mjs     # under a minute
node qa/headline/answer-check.mjs     # one to two minutes, on up to four threads
```

The method, the baselines and what is not measured: [`qa/headline/README.md`](qa/headline/README.md).

### 3. The members' agents on real models

2026-12-22. The trial tool ([`qa/t6/run.mjs`](qa/t6/run.mjs)) runs the desk's runtime, network
and page code in Node with a real model; the browser's frames and the web are simulated. Claude
Haiku 5.5 ran through Guild Street's relay, qwen3.8-flash directly on hosted Otari.

**The demonstration's case.** Aiko's agent is asked for copy and a privacy-notice translation
in one request. A run passes when the agent takes the copy, declines the translation by its own
judgment, quotes the rule "I don't translate legal or medical text." and the desk accepts the
answer.

| Model | Runs passed | The failures |
| --- | --- | --- |
| Claude Haiku 5.5 | 20 of 20 | none |
| qwen3.8-flash | 18 of 20 | Both declined the translation. One gave a finish date a year off (rejected by the check); in one the desk could not read the `DECLINES:` line. |

Results, in `qa/t6/results/`: `20261222-172937-anthropic_claude-haiku-5.5.json`, and for qwen
`20261222-172937-`, `-172939-`, `-172941-` and `-172943-alibaba_qwen3.8-flash.json` (5 runs
each).

**An agent reading a rule, against a word list.** 38 work packages, written and fixed before
any model ran on them ([`qa/t6/cases/`](qa/t6/cases/)), each offered to a person with working
rules. Haiku 5.5 ran each case 3 times, qwen3.8-flash twice.

| Cases | Number | Word list, cases right | Agents, tries right (both models) |
| --- | --- | --- | --- |
| Legal or medical text named without an obvious word, such as an apartment lease | 5 | 0 of 5 | 25 of 25 |
| Not legal or medical, but the label holds a listed word | 4 | 0 of 4 | 20 of 20 |
| Legal or medical text with a listed word | 8 | 8 of 8 | 40 of 40 |
| Ordinary work | 7 | 7 of 7 | 34 of 35 |
| Other rules, for which there is no list | 14 | no list | 65 of 70 |

The word list still stands behind the agent on a member's site, so in the second row the desk
refused the work in all 20 tries although the agent had judged it right. The cases are our own,
and most are about one member's rule.

Results, in `qa/t6/results/`: `20261222-173209-anthropic_claude-haiku-5.5.json`,
`20261222-172945-` and `20261222-172947-alibaba_qwen3.8-flash.json`
(`items[].records[].results[]`: `group`, `agentRight`, `listRight`, `finalRight`).

## Compared with the organizers' reference arbiter

The reference is `nsdeploy/commerce/arbiter.py` in `cognizant-ai-lab/nsdeploy`, which settles
one price between one buyer and one seller. Tally House keeps its idea, an even split of the
room between the two limits, and changes what is around it.

| | Reference arbiter | Tally House |
| --- | --- | --- |
| What is settled | One price per seller | Price, and where the sellers allow it: deadline, upfront share, revisions, portfolio use and non-refundable payment, each in public steps |
| Parties | One buyer; each seller resolved on its own; the buyer then picks one offer | One buyer and up to four sellers settled together, all or nothing |
| The rule | Halfway between the two limits: `(min(budget, ask) + floor) // 2` per seller | The same even split, as one discount off every seller's public price, at the 2.5% step nearest halfway |
| What the price reveals | The midpoint: knowing your own limit gives the other side's | A band two steps wide (see the exceptions above) |
| Where the limits live | Seller floors in the arbiter's own catalog; the budget in its database | Each seller seals its terms to the arbiter's key and publishes them on its own site; the buyer's budget goes in one request |
| State | SQLite: deals, capability tokens, sealed bids, offers, holds, ledger, events | No database; attempt counters in memory, under keyed hashes |
| Trying again | One arbiter round per deal; mandates cannot change | A limited number of different questions a day |
| Output | Offers and a simulated settlement | A receipt signed with ES256 over canonical JSON, checkable with a pinned key |
| Who can call it | Holders of tokens it issued | Any page or agent, through an HTTP API |
| Payment | A simulated hold and settlement | **None.** The reference's payment states are something Tally House does not have. |

More: [`services/arbiter/README.md`](services/arbiter/README.md) ("How the price is set, and
why halfway", "What each side can learn") and the table on Tally House's own page
([`sites/arbiter/index.html`](sites/arbiter/index.html)).

## Run your own

Node.js 22 or later. There are no dependencies to install.

```shell
npm run keys:arbiter   # first, on a fresh clone: your own development keys for the arbiter
npm run build          # then: regenerates the sites and seals the sample terms to your key
npm run check          # fails if a generated file differs from its source
npm test               # the Node tests of every site, the arbiter and the shops' service (1,559 on 2026-12-30)
```

The committed generated files are sealed to the maker's development key, whose private half is
not published, so run the first two before anything else. They change
`shared/arbiter-keys.json` and the sealed files. The desk's recorded run is one real run on the
live site; its raw record is in [`qa/recorded-run/`](qa/recorded-run/), and a test compares the two.

Serve each site in its own terminal:

| Command | Site | Address |
| --- | --- | --- |
| `npm run serve:desk` | The desk | <http://127.0.0.1:8080/> |
| `npm run serve:mina` | Mina | <http://localhost:8081/> |
| `npm run serve:tomas` | Tomás | `http://[::1]:8083/` |
| `npm run serve:aiko` | Aiko | <http://localhost:8084/> |
| `npm run serve:jp` | JP | `http://[::1]:8085/` |
| `npm run serve:arbiter` | Tally House, API and site; also the model relay | <http://127.0.0.1:8090/> |
| `npm run serve:shops` | The service that puts visitors' shops online | <http://127.0.0.1:8095/> |
| `npm run serve:harbor` | Harbor Inn | <http://127.0.0.1:8092/> |
| `npm run serve:lantern` | Lantern Walks | `http://[::1]:8093/` |

`serve:arbiter` runs with `--allow-private-networks`, so that it can read sites on your
machine; without the flag it refuses local and private addresses. The sites share the three
local host names and differ by port.

Asking a member's agent needs a model. Either open **AI model settings** in the assistant and
connect your own account, or start the arbiter with an Otari key in `OTARI_API_KEY`, which
turns on the relay for your local pages. Tally House's "Try it" needs no model and no key.

### Deploy

[`deploy/README.md`](deploy/README.md): the static sites on Vercel, the arbiter on Fly.io.
[`services/shops/deploy/README.md`](services/shops/deploy/README.md): the visitors' shops, a
Vercel project of their own with a private Blob store. Both are written for `guildstreet.site`.
For your own domain, change the production addresses in
[`shared/site-addresses.json`](shared/site-addresses.json) and
[`sites/arbiter/registered-origins.json`](sites/arbiter/registered-origins.json), and the app
name and issuer in [`deploy/fly/fly.toml`](deploy/fly/fly.toml). One test
(`services/arbiter/tests/deploy.test.mjs`) pins our domain; change it with your addresses.
Production keys are made outside the repository
(`node services/arbiter/scripts/production-keys.mjs --out <folder>`).

### A shop of your own on another address

The arbiter reads a seller from a folder on the seller's own site:

1. Publish `offer.json`: your items and public prices. The format is in
   [`services/arbiter/README.md`](services/arbiter/README.md) ("POST /deal: any sellers"), and
   [`sites/arbiter-sellers/harbor-inn/offer.json`](sites/arbiter-sellers/harbor-inn/offer.json)
   is a working one.
2. Optional, to give discounts privately: open the seal page
   (<https://arbiter.guildstreet.site/seal.html>, or `/seal.html` on your own arbiter), load
   your `offer.json`, type your lowest terms, and put the `sealed-terms.json` it makes next to
   `offer.json`. It seals in your browser and sends nothing you type. Seal again whenever
   `offer.json` changes.
3. Check the folder: `POST /check-seller` with `{"site": "https://your.example/folder/"}`, or
   "Check my folder" on the arbiter's page.

Without the sealed file, a seller accepts only its public prices. The public arbiter reads
public http and https addresses on ports 80 and 443.

A freelancer's page made on the desk ("Open a shop") can be put online at a `guildstreet.site`
address with one press, or downloaded with **Move to my own address**. On 2026-12-30 a test shop
was put online on the live site in 1.2 seconds, opened in another browser, added by address on a
third browser's desk, where its agent answered on the real model (it took Landing page design for
$990), and taken offline again ([`services/shops/`](services/shops/README.md)).

The downloaded folder carries what Vercel, Netlify, Cloudflare Pages and GitHub Pages
need to serve it as it is, and a `README.txt` that tells the whole way; a desk can then ask the
shop through **Add a member by address** ([`PROTOCOL.md`](PROTOCOL.md), section 8). The seal
page takes the folder's `member.json` too, for a private lowest rate. On 2026-12-25 this path
was walked end to end on stand-ins for those four hosts on one machine, and on GitHub Pages
itself with a test shop
([guild-street-moved-shop-test](https://github.com/leejpsd/guild-street-moved-shop-test)):
the live desk added it by address, its agent answered from the GitHub Pages origin, and the
live arbiter read it and signed a settlement for it. On 2026-12-26 the maker's own shop was
made the same way and put on Vercel under his own domain, <https://agent.eddy-dev.xyz>: the
live arbiter's check found it ready, and the live desk added it by address and its agent took
a job (Landing page build, $2,448). Netlify and Cloudflare Pages were not tried on the hosts
themselves.

### What is where

| Folder | What it is |
| --- | --- |
| `sites/desk/` | The desk: the client's board, the round of member agents, team options, the settle step. Network `guild_desk`. [README](sites/desk/README.md) |
| `sites/members/` | One agentic website per member, generated. Do not edit by hand. |
| `members/` | The members' public data, the site template with the quote rules, and the sample members' private terms. [README](members/README.md) |
| `services/arbiter/` | Tally House: a Node HTTP service that settles terms and signs receipts. [README](services/arbiter/README.md) |
| `services/shops/` | The service that puts visitors' shops online: what it takes, its limits, its deploy. [README](services/shops/README.md) |
| `sites/arbiter/` | Tally House's own agentic site: "Try it", the settle window, the seal page. [README](sites/arbiter/README.md) |
| `sites/arbiter-sellers/` | The two sample sellers. [README](sites/arbiter-sellers/README.md) |
| `tools/` | The generators, and `agentify/`: the organizers' agentify skill, runtime and spec ([VENDORED.md](tools/agentify/VENDORED.md)). |
| `shared/` | Package kinds, site addresses, the arbiter's public keys, the lettering, runtime fixes. |
| `deploy/` | Hosting files and a check from outside. |
| `qa/headline/`, `qa/t6/` | The measurements above and the real-model trial tool. |

The sample members' and sellers' private terms are in this repository in plain text
(`members/private/`, `tools/sample-sellers/`), because they are invented and the build and
tests need them. A real seller keeps theirs on their own machine and publishes only the sealed
file.

Some comments and READMEs point to the team's working notes (`docs/`, `planning/`, `design/`,
and `qa/` folders other than the two above). Those are not part of this repository.

## How another site joins

**To sell through the arbiter:** one `offer.json` on your site, as above. Nothing to register.

**To buy through it:** `POST /deal` from any page or program. The two sample sellers, live:

```shell
curl -s -X POST https://arbiter.guildstreet.site/deal \
  -H "Content-Type: application/json" \
  --data '{"sellers": [
    {"site": "https://harbor-inn.guildstreet.site/",
     "items": [{"id": "room-night", "quantity": 2}, {"id": "breakfast", "quantity": 4}]},
    {"site": "https://lantern-walks.guildstreet.site/",
     "items": [{"id": "harbor-walk", "quantity": 2}]}],
    "mandate": {"budgetCap": {"amount": 305, "currency": "EUR"},
                "canGive": {"upfront": {"upToPct": 100}, "nonRefundable": false}}}'
```

The answer is `{"receipt": ..., "signature": ...}`, or "no deal" with hints. A page that calls
it and checks the signature:
[`sites/arbiter/examples/buyer.html`](sites/arbiter/examples/buyer.html). The settle window,
where a visitor types their budget on the arbiter's own origin, opens only for sites listed in
`sites/arbiter/registered-origins.json`; `POST /deal` needs no listing.

**To have your own member agent asked by a desk:** the request, the three-line answer and what
the desk checks are in [`PROTOCOL.md`](PROTOCOL.md).

## Security

A visitor's own AI key goes from the browser to the model provider, not to Guild Street; the
pages load no third-party scripts and host their fonts, and every site sends a
Content-Security-Policy under which only its own script files run; the arbiter reads sellers' terms from
their own sites; receipts are signed. What each of these means, how to check it, and what is
not guaranteed: [`SECURITY.md`](SECURITY.md).

## Tested by other entries

On 2026-12-24 [Mandate Desk](https://github.com/JM-03/mandate-desk), another entry, ran two
tests with our consent and published them in its own
[EVIDENCE.md](https://github.com/JM-03/mandate-desk/blob/d57036b/EVIDENCE.md)
("Guild Street interop + Tally House trap-pack"):

- Its buyer desk read a freelancer's site here, `jp.guildstreet.site`, the maker's real page,
  and quoted the standard front-end package from the site's published data: 34 hours at $72,
  $2,448. Its record says "only static GETs": it does not say that the site's agent answered
  or that the `quote_work` action ran. The desk's private ceiling of $2,600 was never sent, and
  the action's schema is closed and has no field for one. Nothing was booked.
- It settled three times through Tally House with a sample shop on another domain whose sealed
  limit is published nowhere: public $240, caps $216, $204 and $192, settled at $204, $198 and
  $192. From the three receipts it could narrow the shop's sealed maximum discount only to a
  band (20% to under 22.5%), not to a value. All three receipts verified offline against the
  arbiter's public key, and copies with an altered total failed 3 of 3.
- It asked 3 questions, inside the 5 a day one address gets, so it did not test the counting.
  What repeated asking gives away is in "What was measured" above.

It is one consented test by one team, not adoption. The exchange is in
[discussion #242](https://github.com/cognizant-ai-labs/agentic-web/discussions/242) and
[JM-03/mandate-desk#2](https://github.com/JM-03/mandate-desk/issues/2).

On 2026-12-26 (15:40 UTC) Mandate Desk merged a change that goes one step further
([pull request 3](https://github.com/JM-03/mandate-desk/pull/3), written by us, merged by its
maker): its buyer desk can now ask `jp.guildstreet.site` for a quote through the bridge, behind
its own consent card. That is another entry's page calling this site's `quote_work` action, no
longer a static read. Code makes the call and code answers it; no agent or model takes part.
We ran one scripted visit to its live page four minutes after the merge
([record](interop/mandate-desk-calls-us/)): the card read "Allow Mandate Desk to contact
https://jp.guildstreet.site once with exactly: quote_work
{"packageId":"frontend","size":"standard"} — no max_price", and the answer was $2,448.
Nothing was booked. This too is not adoption: we wrote the change and made the visit.

On 2026-12-25 [AgentGuard](https://github.com/Ahmed-za55/agentguard), another entry and a
security scanner for agentic sites, ran its read-only audit on two sites here and, with our
agreement, published the results and their limits in its
[docs/COMMUNITY_AUDITS.md](https://github.com/Ahmed-za55/agentguard/blob/v1.2.0/docs/COMMUNITY_AUDITS.md):

- `guildstreet.site` scored 100 of 100 and passed its conformance check. AgentGuard lists what
  that score does not cover: it counted the bridge's shared actions as 0, because our bridge
  file builds them from an imported definition that its reader does not follow, and it audited
  the first site only, not the five partner sites.
- `jp.guildstreet.site` scored 97 of 100. Its one low finding, a CORS header "not visible", is
  corrected in the same record: the header is sent, and a script in a browser cannot read it.

The figures are from AgentGuard 1.1.1 and from before two later deploys here. A scanner read
public files; nobody has audited Guild Street.

On 2026-12-25 the maker of [Firm Offer](https://github.com/kovalov/firm-offer), another entry,
read the receipt checker and the arbiter at this repository's commit `3889624` and sent 11
ordinary settlements to the live arbiter
([issue #1](https://github.com/leejpsd/guild-street/issues/1)). He read the checker and ran
none of it, so his results on it are predictions:

- He found no receipt with a changed signed value, and none signed by another key, that
  verifies.
- The checker returned the caller's own object, so a caller that changed it during the check got
  the changed values back with `ok: true`. Fixed on 2026-12-26: the result is a copy of exactly
  what was signed.
- Three sentences here said more than is true: a receipt does state the budget when no 2.5% step
  fits, a nonce does not name one receipt, and a no-deal hint shows which allowance the client
  did not give. They are corrected, and `POST /verify` now answers with the id of the receipt it
  checked.

It is one reader's pass over one part of the code, not an audit.

## Read for other entries

I read other entries' public code and send back cases they can run: an input, the expected output
and the line that decides it. An AI coding agent does the reading; nothing of theirs is run.

- [Mandate Desk](https://github.com/JM-03/mandate-desk/issues/2): 20 cases on 2026-12-24. Of those
  it could run, it reported every prediction right, and it fixed 12 the same day. The public cases
  are in [`interop/mandate-desk-return-cases/`](interop/mandate-desk-return-cases/).
- [Agent Customs](https://github.com/montbaga/agent-customs/issues/118): two points from reading
  Agent Customs 1.5.1 were changed in 1.5.2, on 2026-12-24.
- [Firm Offer](https://github.com/kovalov/firm-offer), at its request, on 2026-12-25: 14 public
  cases in [`interop/firm-offer-return-cases/`](interop/firm-offer-return-cases/). Its three
  claims held in our reading. Its maker checked all 14 against his code and reported every
  prediction right, with five fixed and live the same day.
- [Mendby](https://github.com/cognizant-ai-labs/agentic-web/discussions/375), on 2026-12-25:
  Mendby changed its offers after this read. They now say and sign how long the visit takes and
  whether that visit finishes the work.
- [AgentGuard](https://github.com/Ahmed-za55/agentguard), at its request, on 2026-12-25: 20 cases
  against its 1.1.1. Its changelog for 1.2.0, tagged the same day, says the release resolves all
  20, and its 1.2.1 credits a second read. The nine cases that were public from the start are
  in [`interop/agentguard-return-cases/`](interop/agentguard-return-cases/); the others went to
  it privately.

To ask for a read, open an issue here with your repository and the commit.

## Contributions to the challenge's kit

Things found while building this, sent to the organizers' repository on 2026-12-24:

- [#352](https://github.com/cognizant-ai-labs/agentic-web/pull/352): the runtime shows a `write` action and its arguments before it runs (spec §3.1).
- [#353](https://github.com/cognizant-ai-labs/agentic-web/pull/353): `engine.clearLinks()`, so a saved link slot can be changed or forgotten.
- [#354](https://github.com/cognizant-ai-labs/agentic-web/pull/354): a publisher-funded router can decline with a marked 200 that is not taken as the agent's answer.
- [#355](https://github.com/cognizant-ai-labs/agentic-web/issues/355): the Stage 1 check reports "A real model accepts the page's request" for a router that only declined. Guild Street's own relay benefited from this while it was switched off; it is on now.
- One finding was reported privately, as the kit's SECURITY.md asks.

## Licences

Apache License 2.0 ([`LICENSE`](LICENSE)). The organizers' kit in `tools/agentify/` and the
runtime copies made from it are theirs, also under Apache 2.0. The fonts are **not** under
Apache 2.0: they are under the SIL Open Font License 1.1. See [`NOTICE`](NOTICE).
