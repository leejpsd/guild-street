# What a settled price gives away

Written by `node qa/headline/limit-reveal.mjs`. How it is measured, where the baseline rule comes from and what is not measured: `qa/headline/README.md`. Seed 20261222. A "range" is every limit, to the cent, that would have given exactly the same receipt, as a share of the seller's public price.

## Set A: one buyer, one seller, price only (1,000 random deals)

The reference arbiter's own setting; both rules get the same inputs and close the same 641 deals.

### The buyer looks for the seller's lowest price

| Rule | Limits looked for | Pinned to one value | Pinned to at most two values (one cent apart) | Range left, median | Range left, narrowest | Range left, widest |
|---|---|---|---|---|---|---|
| Reference: halfway, `// 2` | 641 | 9 | 641 | 0.001% | 0% (1 cent) | 0.017% |
| Guild Street arbiter | 641 | 0 | 0 | 4.997% | 0.4192% (50 cents) | 5% |
| of these, settled at a 2.5% step | 621 | 0 | 0 | 4.998% | 2.4981% (183 cents) | 5% |
| of these, no step fits, so the budget is shared | 20 | 0 | 0 | 1.95% | 0.4192% (50 cents) | 2.451% |
| of these, the limit is the public price | 9 | 0 | 0 | 2.5% | 2.4984% (451 cents) | 2.5% |

- Two values, not one, because `// 2` drops half a cent: the midpoint gives the limit or the limit less a cent. With whole-dollar amounts it is one value (below).
- In dollars, the middle range left by our arbiter is $28.85 wide; 3 of 641 limits are left with a range of 1% of the price or less.
- **Our price still says a good deal.** The limits were drawn from 0% to 40% under the public price; one receipt cuts that to a range of about 5%. A buyer who guesses the middle of the range is off by 1.1% of the price (median) and by 2.5% at most.
- A limit can be pinned with our arbiter, only when no step fits. In 100,000 more deals drawn the same way, 65,088 closed, 1,969 shared the budget, and **0 were pinned to at most two values** (0% of the deals that closed); 316 were left with 1% of the price or less.
- The 359 deals that failed: both rules say the same, that the limit is above the buyer's budget. Range left: median 28.754%, narrowest 1.3441% (reference: 28.754% and 1.3441%).

**If the buyer counts on whole-dollar limits** (the same deals, rounded to dollars, 644 closed): one whole-dollar limit is left in 644 of 644 with the reference rule and in 1 of 644 with ours; the median number left is 1 and 28.

### The seller looks for the buyer's budget (a seller who is shown the receipt)

| Rule | Limits looked for | Pinned to one value | Pinned to at most two values (one cent apart) | Range left, median | Range left, narrowest | Range left, widest |
|---|---|---|---|---|---|---|
| Reference, budget below the public price | 320 | 0 | 320 | 0.001% | 0.0002% (2 cents) | 0.017% |
| Guild Street, budget below the public price and bounded | 283 | 20 | 20 | 4.997% | 0% (1 cent) | 5% |
| of these, settled at a 2.5% step | 263 | 0 | 0 | 4.997% | 2.5063% (191 cents) | 5% |
| of these, no step fits, so the budget is shared | 20 | 20 | 20 | 0% | 0% (1 cent) | 0% |

- **When no step fits, the total is the budget: our receipt gives the budget away to the cent in all 20 of 20 such deals** (3.1% of the deals that closed).
- In 37 more deals with a budget below the public price, our receipt gives a lower bound only: no upper bound follows from it.
- In the 321 deals where the budget was at or above the public price, neither rule gives an upper bound (0 and 0 exceptions).

## Set B: everything the reference does not settle (1,000 random deals)

One to four sellers, sealed discounts for terms, sellers with nothing sealed. 495 closed, 71 of them with a changed term and 28 with the budget shared. The limit here is the least a seller would take under the terms on the receipt. For the reference, each seller is settled alone and on price only, with the budget divided in proportion to the public prices: our assumption, since the reference has no bundles.

| Case | Deals | Sealed limits | Ours: pinned to one value | Ours: pinned to at most two | Ours: range left, median | Ours: narrowest | Reference: pinned to at most two, of those it settles |
|---|---|---|---|---|---|---|---|
| Every deal that closed | 495 | 889 | 0 | 0 | 84.991% | 0.6005% (66 cents) | 808 of 808 |
| One seller, no term changed | 212 | 203 | 0 | 0 | 4.997% | 0.8111% (268 cents) | 203 of 203 |
| One seller, at least one term changed | 34 | 34 | 0 | 0 | 4.016% | 0.6005% (194 cents) | 0 of 0 |
| Two to four sellers | 249 | 652 | 0 | 0 | 89.985% | 1.0656% (66 cents) | 605 of 605 |
| Two to four sellers, at least one term changed | 37 | 101 | 0 | 0 | 82.5% | 1.0656% (66 cents) | 54 of 54 |
| No step fits: the budget is shared, one seller | 12 | 12 | 0 | 0 | 1.149% | 0.6005% (194 cents) | 6 of 6 |
| No step fits: the budget is shared, two to four sellers | 16 | 46 | 0 | 0 | 89.403% | 1.4098% (259 cents) | 41 of 41 |
| A seller with nothing sealed is in the deal | 42 | 67 | 0 | 0 | 99.998% | 99.9841% (6300 cents) | 67 of 67 |
| No deal, one seller | 171 | 131 | 0 | 0 | 27.739% | 2.4006% (312 cents) | 0 of 0 |
| No deal, two to four sellers | 334 | 838 | 0 | 0 | 99.995% | 0.2254% (17 cents) | 277 of 277 |
| The sealed limit is the public price itself (deals that closed) | 46 | 50 | 0 | 0 | 99.994% | 1.0656% (66 cents) | 40 of 40 |

- With two or more sellers the receipt does not say whose limit decided the price, so for each seller it gives a highest limit and (nearly) no lowest one. What the buyer does learn is how far down the least willing of them goes, whoever it is: a range of 4.99% (median), from 0.26% to 4.99%, over 216 deals where every seller had sealed terms.
- With two or more sellers the ranges are "at least this wide": each end is a set of sealed terms that was run and gave the same receipt.
- When a term changed with one seller, the buyer also learns that the sealed price before discounts was above the budget. That sealed price is left with a median range of 22.289%, the narrowest 2.4483% (1695 cents), over 34 deals.
- A seller with nothing sealed has no private limit: the receipt says it accepts only its public price. It is not counted.
- The budget, for sellers who pool all their sealed terms: exact in 28 of the 28 deals where the budget was shared; no upper bound in 244 of 495; otherwise a median range of 4.989% of the public total.

## Set C: a buyer who asks chosen questions instead of stating a real budget

The same 1,000 sellers as Set A. The buyer picks each budget to narrow the limit most, knowing the rules and how the limits were drawn. The arbiter answers 3 different questions about the same sellers and items in 24 hours from one address; the fourth was refused every time (1000 of 1000).

| Questions asked | Reference: at most two values left | Reference: one value left | Ours: one value left | Ours: range left, median | Ours: narrowest |
|---|---|---|---|---|---|
| 1 | 871 of 1000 | 0 of 1000 | 0 of 1000 | 4.996% | 1.0824% (79 cents) |
| 2 | 1000 of 1000 | 474 of 1000 | 0 of 1000 | 1.695% | 0.5176% (41 cents) |
| 3 | 1000 of 1000 | 1000 of 1000 | 0 of 1000 | 0.695% | 0.2492% (20 cents) |

- **The limit is not safe for ever.** Going on in the same way, this buyer has the limit to the cent after 12 questions (median; at most 16): about 3 days from one address, which gets 5 questions a day about one seller when it changes the partners (Set D), or one day from 3 addresses, since a seller answers 100 questions a day from all addresses together.
- One question can tell three or more parts of the range apart (no deal, the shared budget, the agreed step), so three questions narrow it further than halving would.
- The reference allows one round per deal and no change of mandate, by its documents; it is given three questions here only to compare like with like.

## Set D: made-up sellers, from one address

The limit of 3 counts questions about the same sellers and items. A buyer can add sellers of their own, with new names each time, and so ask about "new" sellers. Found on 2026-12-22; since then the arbiter also counts, for each real seller with sealed terms, the questions one address asks about it, whoever else is in the deal: 5 in 24 hours. Two such buyers, run through `deal()` with the server's own counters on the first 100 sellers of Set A:

- **A $1 seller**, only there to make the request a new one.
- **Three sellers with chosen prices.** When there is no deal, the receipt says for each seller whether leaving it out would help. Each is an answer about the real seller at another budget, so one question gives up to four. This is the strongest buyer we could make. (More parts than 3 from other sellers count as more questions, so more of them buy nothing.)

| Buyer | Count per seller | Questions answered (median; most) | Stopped by a limit | Limits still possible at the end (median) | Range left at the end, median | Pinned to at most two values |
|---|---|---|---|---|---|---|
| A $1 seller | none (before) | 14; 18 | 0 of 100 | 1 | 0% | 100 of 100 |
| A $1 seller | 5 a day (now) | 5; 5 | 100 of 100 | 622 | 0.8234% | 0 of 100 |
| Three chosen sellers | none (before) | 8; 11 | 0 of 100 | 1 | 0% | 100 of 100 |
| Three chosen sellers | 5 a day (now) | 5; 5 | 94 of 100 | 4 | 0.0057% | 29 of 100 |

What is left after each number of questions, so the number can be weighed (median; the count per seller is 5):

| Questions in a day | Budget only, no made-up seller | Three chosen sellers | Limits still possible |
|---|---|---|---|
| 1 | 4.996% | 4.9951% | 2407 |
| 2 | 1.695% | 0.8187% | 453 |
| 3 | 0.695% | 0.1606% | 90 |
| 4 | 0.337% | 0.0294% | 18 |
| 5 | 0.169% | 0.0057% | 4 |
| 6 | 0.083% | 0.0012% | 2 |

- **5 questions still say nearly everything.** They leave a chosen-question buyer 0.169% of the price (median), and with the hints 0.0057%: on a $1,400 job about $2.37 and $0.08. The count takes away the hour; it does not make a limit safe from a buyer who means to find it. Two days, or two addresses, finish it.
- What it is for: the count per seller cannot be started again by a new partner, so an ordinary buyer's day is the same as before and a prober's is 5 questions instead of 30 an hour.
- 5 and not fewer: three budgets with one team, one partner changed, and one more budget with the new team are 5 different questions about the seller who stays (services/arbiter/tests/attempts.test.mjs walks through it).

## The worst case, built on purpose

| Public price | Budget | Seller's limit | Outcome | Total | Limits still possible |
|---|---|---|---|---|---|
| $1,400.00 | $1,365.01 | $1,365.01 | budget-shared | $1,365.01 | one: exact |
| $1,400.00 | $1,366.00 | $1,366.00 | budget-shared | $1,366.00 | 100 ($1,365.01 to $1,366.00) |

When the budget is just short of a 2.5% step and the limit is between the two, the budget is shared and the range is what is left of that step, down to one cent.

## Checks made in the run

- 12,940 settlements went through the arbiter's real entry point (`deal()`): sealed terms opened, receipt signed.
- Set A: the lowest and highest limit of every range were sealed and settled again and gave the same receipt field for field, and a cent past either end did not (3,616 settlements).
- Set A: for the 253 deals with a public price up to $200, every cent was tried and the count matched.
- Set B: for every deal, what the search says equals what the signed receipt says. With one seller and a changed term, the ends of every range were settled again.
