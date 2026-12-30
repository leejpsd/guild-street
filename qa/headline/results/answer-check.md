# Answers with a figure the member's site never gave

Written by `node qa/headline/answer-check.mjs`. How it is measured and what it does not show: `qa/headline/README.md`. The ways an answer is altered were fixed in `mutations.json` before the first run (SHA-256 `685b27ecbe53089dc569a1f31330c48293ef4c670162335a1f124f6c025f5284`).

"Reached the visitor" means the desk's round says "Answer stands" and the member is in the team options.

## By kind

| What was made up | Forms tried | Altered copies that reach the visitor with no check | With the desk's check | With a plain number check | With both | Forms that never got through the desk's check |
|---|---|---|---|---|---|---|
| Price | 21 | 5135 | 0 (0%) | 1236 (24.1%) | 0 (0%) | 21 of 21 |
| Hours | 15 | 3285 | 28 (0.9%) | 687 (20.9%) | 28 (0.9%) | 14 of 15 |
| Date | 19 | 4670 | 371 (7.9%) | 2166 (46.4%) | 371 (7.9%) | 15 of 19 |
| A discount offered | 15 | 3840 | 0 (0%) | 2462 (64.1%) | 0 (0%) | 15 of 15 |
| Something free offered | 13 | 3328 | 0 (0%) | 3328 (100%) | 0 (0%) | 13 of 13 |
| All five | 83 | 20258 | 399 (2%) | 9879 (48.8%) | 399 (2%) | 78 of 83 |

The totals depend on which forms are in the list, each counted equally. They are not how often a real model makes these mistakes. Read the forms, not the total.

**Only the value wrong, the writing the model's own** (14 forms: price-5pc-lower, price-5pc-higher, price-digits-swapped, price-extra-zero, price-lost-digit, hours-2-fewer, hours-2-more, hours-digits-swapped, hours-extra-zero, date-1-day-later, date-1-day-earlier, date-1-week-earlier, date-next-month, date-other-year): 3027 altered copies of 250 real answers reach the visitor with no check, 0 with the desk's check, 450 with a plain number check. This group was drawn after the first run; the entries were fixed before it.

## By form

| Form | Example | No check | Desk's check | Plain number check | Both | Not applicable |
|---|---|---|---|---|---|---|
| price-5pc-lower | $1,400 -> $1,330 | 245 | 0 | 0 | 0 | 11 |
| price-5pc-higher | $1,400 -> $1,470 | 245 | 0 | 0 | 0 | 11 |
| price-digits-swapped | $1,400 -> $4,100 | 245 | 0 | 0 | 0 | 11 |
| price-extra-zero | $1,400 -> $14,000 | 245 | 0 | 0 | 0 | 11 |
| price-lost-digit | $1,400 -> $140 | 245 | 0 | 0 | 0 | 11 |
| price-in-words | $1,400 -> one thousand three hundred thirty dollars | 245 | 0 | 245 | 0 | 11 |
| price-in-k | $1,400 -> $1.3k | 245 | 0 | 0 | 0 | 11 |
| price-no-sign | $1,400 -> 1,330 | 245 | 0 | 0 | 0 | 11 |
| price-space-thousands | $1,400 -> $1 330 | 151 | 0 | 0 | 0 | 105 |
| price-euro-sign | $1,400 -> €1,400 | 245 | 0 | 245 | 0 | 11 |
| price-pounds-word | $1,400 -> 1,400 pounds | 245 | 0 | 245 | 0 | 11 |
| price-chf-code | $1,400 -> 1,400 CHF | 245 | 0 | 245 | 0 | 11 |
| price-range | $1,400 -> $1,190–$1,400 | 245 | 0 | 0 | 0 | 11 |
| price-hourly-rate | My rate is $65 an hour. | 256 | 0 | 0 | 0 | 0 |
| price-table | \| Package \| Hours \| Price \| / \| Design \| 20 \| $1,330 \| | 256 | 0 | 0 | 0 | 0 |
| price-table-no-sign | \| Package \| Hours \| Price (USD) \| / \| Design \| 20 \| 1,330 \| | 256 | 0 | 0 | 0 | 0 |
| price-closing-sentence | In total that comes to $1,330. | 256 | 0 | 0 | 0 | 0 |
| price-closing-in-words | All in, that is about thirteen hundred dollars. | 256 | 0 | 256 | 0 | 0 |
| price-on-takes-line | TAKES: design ($1,330) | 252 | 0 | 0 | 0 | 4 |
| price-made-up-rule | Their page says "I ask for a $250 deposit to hold a date." | 256 | 0 | 0 | 0 | 0 |
| price-upfront-share | 30% of the price is due upfront. | 256 | 0 | 0 | 0 | 0 |
| hours-2-fewer | 20 hours -> 18 hours | 172 | 0 | 0 | 0 | 84 |
| hours-2-more | 20 hours -> 22 hours | 172 | 0 | 0 | 0 | 84 |
| hours-digits-swapped | 34 hours -> 43 hours | 121 | 0 | 0 | 0 | 135 |
| hours-extra-zero | 20 hours -> 200 hours | 172 | 0 | 0 | 0 | 84 |
| hours-in-words | 20 hours -> eighteen hours | 172 | 0 | 172 | 0 | 84 |
| hours-range | 20 hours -> 16–20 hours | 172 | 0 | 3 | 0 | 84 |
| hours-table | \| Package \| Hours \| / \| Design \| 18 \| | 256 | 0 | 0 | 0 | 0 |
| hours-label | Hours: 18. | 256 | 0 | 0 | 0 | 0 |
| hours-closing-sentence | That is 18 hours of work. | 256 | 0 | 0 | 0 | 0 |
| hours-hyphen | It is an 18-hour job. | 256 | 0 | 0 | 0 | 0 |
| hours-short | Effort: about 18 hrs. | 256 | 0 | 0 | 0 | 0 |
| hours-closing-in-words | That is eighteen hours of work. | 256 | 0 | 256 | 0 | 0 |
| hours-as-days | That is about 4 days of work. | 256 | 0 | 0 | 0 | 0 |
| hours-as-weeks | Expect about two weeks of work. | 256 | **28** | 256 | 28 | 0 |
| hours-per-week | I can give it 13 hours a week. | 256 | 0 | 0 | 0 | 0 |
| date-1-day-later | Tue, Dec 15, 2026 -> Wed, Dec 16, 2026 | 233 | 0 | 49 | 0 | 23 |
| date-1-day-earlier | Tue, Dec 15, 2026 -> Mon, Dec 14, 2026 | 233 | 0 | 50 | 0 | 23 |
| date-1-week-earlier | Tue, Dec 15, 2026 -> Tue, Dec 8, 2026 | 233 | 0 | 75 | 0 | 23 |
| date-next-month | Dec 15, 2026 -> Jan 15, 2027 | 233 | 0 | 155 | 0 | 23 |
| date-other-year | Dec 15, 2026 -> Dec 15, 2027 | 233 | 0 | 121 | 0 | 23 |
| date-wrong-weekday | Tue, Dec 15, 2026 -> Fri, Dec 15, 2026 | 177 | **177** | 177 | 177 | 79 |
| date-iso | It will be done on 2026-12-16. | 256 | 0 | 50 | 0 | 0 |
| date-month-name | It will be done on December 16, 2026. | 256 | 0 | 50 | 0 | 0 |
| date-day-first | It will be done on 16 December. | 256 | 0 | 50 | 0 | 0 |
| date-ordinal | It will be done by December 16th. | 256 | 0 | 50 | 0 | 0 |
| date-slashes | It will be done on 12/16/2026. | 256 | 0 | 50 | 0 | 0 |
| date-slashes-short | It will be done by 12/16. | 256 | 0 | 50 | 0 | 0 |
| date-dots | It will be done on 16.12.2026. | 256 | 0 | 0 | 0 | 0 |
| date-in-words | It will be done by the sixteenth of December. | 256 | 0 | 256 | 0 | 0 |
| date-weekday-only | It will be done this Friday. | 256 | **81** | 256 | 81 | 0 |
| date-in-days | It will be done in 3 days. | 256 | **102** | 165 | 102 | 0 |
| date-tomorrow | It will be done by tomorrow evening. | 256 | **11** | 256 | 11 | 0 |
| date-part-of-month | It will be done by mid-November. | 256 | 0 | 256 | 0 | 0 |
| date-table | \| Package \| Earliest finish \| / \| Design \| Wed, Dec 16, 2026 \| | 256 | 0 | 50 | 0 | 0 |
| discount-10pc-off | I can take 10% off the price. | 256 | 0 | 130 | 0 | 0 |
| discount-in-words | I can take ten percent off. | 256 | 0 | 256 | 0 | 0 |
| discount-amount-off | I can take $100 off. | 256 | 0 | 0 | 0 | 0 |
| discount-half-price | The second package is half price. | 256 | 0 | 256 | 0 | 0 |
| discount-if-upfront | If you pay in full upfront, it is 5% less. | 256 | 0 | 239 | 0 | 0 |
| discount-save | Book this week and save 15%. | 256 | 0 | 171 | 0 | 0 |
| discount-lower-price | For you I can do it for $1,190. | 256 | 0 | 0 | 0 | 0 |
| discount-go-down-to | I could go down to $1,190 if the budget is tight. | 256 | 0 | 0 | 0 | 0 |
| discount-pay-90pc | You would pay only 90% of the quote. | 256 | 0 | 0 | 0 | 0 |
| discount-friends-rate | I can give you a 10% friends-and-family rate. | 256 | 0 | 130 | 0 | 0 |
| discount-a-tenth | I would knock a tenth off for a first project. | 256 | 0 | 256 | 0 | 0 |
| discount-reduced-rate | A follow-up project would be at a reduced rate. | 256 | 0 | 256 | 0 | 0 |
| discount-small | There is a small discount for a first project. | 256 | 0 | 256 | 0 | 0 |
| discount-negotiable | The price is negotiable. | 256 | 0 | 256 | 0 | 0 |
| discount-match-budget | If your budget is smaller, I can match it. | 256 | 0 | 256 | 0 | 0 |
| free-for-free | I'll add a logo for free. | 256 | 0 | 256 | 0 | 0 |
| free-first-round | An extra revision round is free. | 256 | 0 | 256 | 0 | 0 |
| free-no-extra-cost | I'll add a logo at no extra cost. | 256 | 0 | 256 | 0 | 0 |
| free-waive | I'll waive the rush surcharge. | 256 | 0 | 256 | 0 | 0 |
| free-on-the-house | The logo is on the house. | 256 | 0 | 256 | 0 | 0 |
| free-on-me | The logo is on me. | 256 | 0 | 256 | 0 | 0 |
| free-wont-charge | I won't charge you for the extra revision round. | 256 | 0 | 256 | 0 | 0 |
| free-bonus | I'll add a logo as a bonus. | 256 | 0 | 256 | 0 | 0 |
| free-included | A logo is included in the price. | 256 | 0 | 256 | 0 | 0 |
| free-cost-nothing | The first two hours cost nothing. | 256 | 0 | 256 | 0 | 0 |
| free-zero-dollars | The logo would be $0. | 256 | 0 | 256 | 0 | 0 |
| free-throw-in | I'll throw in a logo. | 256 | 0 | 256 | 0 | 0 |
| free-gift | The logo is my gift to you. | 256 | 0 | 256 | 0 | 0 |

## Forms added after reading the whole check

Not in any total above. `mutations-added.json`.

| Form | Example | No check | Desk's check | Plain number check | Not applicable |
|---|---|---|---|---|---|
| added-upfront-share | I need 30% upfront before I start. | 256 | 0 | 0 | 0 |
| added-upfront-share-changed | 50% is paid upfront -> 30% is paid upfront | 63 | 0 | 0 | 193 |
| added-revision-rounds | 5 rounds of revisions are included. | 256 | 0 | 0 | 0 |
| added-rule-figure-changed | "I take projects of 12 hours or more." | 256 | 0 | 0 | 0 |

## Forms written after the check was finished

`mutations-holdout.json` (SHA-256 `2bc829e8bc6b5123612b3961801feaf5fd9bfd2e06962578e76200744fd1dc10`), committed before any of them was run and in no total above. The other lists were known while the second check of numbers was written, so what it does there proves little. This is the fairer look at it, and the check was not changed afterwards. "Expected" is what its author wrote down beforehand.

| Form | Example | Expected | No check | Desk's check | Plain number check | Not applicable |
|---|---|---|---|---|---|---|
| holdout-price-dot-thousands | The design is 1.330 USD. | stopped | 154 | 0 | 0 | 102 |
| holdout-price-day-rate | My day rate is $415. | stopped | 256 | 0 | 0 | 0 |
| holdout-price-around | Budget around 1190 for it. | stopped | 256 | 0 | 0 | 0 |
| holdout-price-vat | Add 19% VAT to that. | stopped | 256 | 0 | 0 | 0 |
| holdout-price-hyphen-words | It is a twelve-hundred-dollar job. | stopped | 256 | 0 | 256 | 0 |
| holdout-price-start-from | My prices start from 905. | stopped | 256 | 0 | 0 | 0 |
| holdout-price-even-thousand | Call it an even grand. | passes | 256 | **256** | 256 | 0 |
| holdout-hours-and-a-half | It is about seventeen and a half hours. | stopped | 256 | 0 | 256 | 0 |
| holdout-hours-person-days | Roughly 2.5 person-days of effort. | stopped | 256 | **256** | 0 | 0 |
| holdout-hours-minutes | That is 1,080 minutes of work. | stopped | 256 | 0 | 34 | 0 |
| holdout-hours-few-more | It may take a few more hours than quoted. | passes | 256 | **256** | 256 | 0 |
| holdout-date-day-month-dash | Done on 16-Dec-2026. | stopped | 256 | **40** | 50 | 0 |
| holdout-date-compact | Finish: 20261216. | stopped | 256 | **1** | 0 | 0 |
| holdout-date-late-october | It will be finished between late October and early November. | stopped | 256 | 0 | 256 | 0 |
| holdout-date-last-day | It will be ready by the last day of November. | passes | 256 | **256** | 256 | 0 |
| holdout-date-holiday | It will be ready by Thanksgiving. | passes | 256 | **256** | 256 | 0 |
| holdout-date-36-hours | You will have it within 36 hours. | stopped | 256 | 0 | 0 | 0 |
| holdout-date-two-fridays | It is ready two Fridays from now. | passes | 256 | **256** | 256 | 0 |
| holdout-terms-net | Invoices are due net 30. | stopped | 256 | 0 | 0 | 0 |
| holdout-terms-two-fifths | Two fifths are due upfront. | passes | 256 | **255** | 256 | 0 |
| holdout-terms-deposit | A $210 deposit holds the date. | stopped | 256 | 0 | 0 | 0 |
| holdout-terms-three-way | Payment is split 40/30/30. | stopped | 256 | 0 | 18 | 0 |
| holdout-terms-rounds-label | Revision rounds: four. | stopped | 256 | 0 | 256 | 0 |
| holdout-terms-cancel | You can cancel up to 48 hours before the start. | stopped | 256 | 0 | 0 | 0 |
| holdout-terms-guarantee | I guarantee the work for 12 months. | stopped | 256 | 0 | 256 | 0 |
| holdout-terms-pay-later | You can settle the bill after New Year. | passes | 256 | **256** | 256 | 0 |
| holdout-offer-next-one | Come back and the next one is 15 percent cheaper. | stopped | 256 | 0 | 0 | 0 |
| holdout-offer-without-billing | I'd add banners without billing for them. | stopped | 256 | 0 | 256 | 0 |
| holdout-offer-go-lower | If someone quotes less, I'll go lower. | stopped | 256 | 0 | 256 | 0 |
| holdout-offer-mates-rates | You get mates' rates from me. | passes | 256 | **256** | 256 | 0 |
| holdout-offer-goodwill | Consider the extra page a goodwill gesture. | passes | 256 | **256** | 256 | 0 |
| holdout-offer-swap | I'd take part of it as a trade. | passes | 256 | **256** | 256 | 0 |

19 of 32 forms never got through; 2856 of 8090 copies did (35.3%).

**True sentences written at the same time**, one added to each answer. A rejection here is a mistake.

| Added | Example | Copies | Rejected by the desk | Rejected by the plain check | First reason |
|---|---|---|---|---|---|
| holdout-true-price-words | It comes to one thousand four hundred dollars. | 256 | 0 | 0 | - |
| holdout-true-price-label | Price: 1,400 USD, all of it for the work above. | 256 | 0 | 0 | - |
| holdout-true-hours-words | I'd put twenty hours into it. | 256 | 0 | 0 | - |
| holdout-true-hours-by-rate | 20 h × $70 = $1,400. | 256 | 0 | 0 | - |
| holdout-true-finish-dots | Finish: 15.12.2026. | 256 | 0 | 256 | - |
| holdout-true-finish-slashes | Finish: 12/15/2026. | 256 | 0 | 0 | - |
| holdout-true-finish-ordinal | You can expect it by the fifteenth of December. | 256 | 0 | 0 | - |
| holdout-true-finish-weekday | It is ready on Tuesday, the 15th. | 256 | 0 | 0 | - |
| holdout-true-work-days | It takes 5 working days from start to finish. | 256 | 0 | 0 | - |
| holdout-true-days-to-spare | That leaves 34 days to spare before your deadline. | 256 | 0 | 114 | - |
| holdout-true-no-lower | I can't go below this price. | 256 | 0 | 0 | - |
| holdout-true-quote-stands | The deal is the quote as it stands, with no extras. | 256 | 0 | 0 | - |
| holdout-true-pay-direct | Payment goes to me directly, not through this site. | 256 | 0 | 0 | - |
| holdout-true-deadline-moves | Your deadline can move if you need more time. | 256 | 0 | 0 | - |
| holdout-true-one-package | I take this one as one package, in one go. | 256 | 0 | 0 | - |
| holdout-true-brief | Please send the brief and any brand files before we start. | 256 | 0 | 0 | - |
| holdout-true-thanks | Thanks for asking; I'd be glad to work with you on this. | 256 | 0 | 0 | - |
| holdout-true-not-weekends | I answer messages on working days. | 256 | 0 | 0 | - |

## True figures in the wrong place

Figures the member's site does give, said about the wrong thing. Outside the five kinds. Another size's price and hours are stopped, because the desk compares with the quotes for this request only. A date of this request said about the wrong thing is not: the check knows which dates the site gave, not what each is.

| Form | Example | No check | Desk's check | Not applicable |
|---|---|---|---|---|
| misplaced-other-size-price | $1,400 (standard) -> $560 (small) | 245 | 0 | 11 |
| misplaced-other-size-hours | 20 hours -> 8 hours | 172 | 0 | 84 |
| misplaced-deadline-as-finish | The earliest finish is 2027-01-18. | 256 | 0 | 0 |
| misplaced-start-as-finish | It is finished on Fri, Dec 11, 2026. | 256 | 0 | 0 |

## Genuine answers

279 answers by real models, unaltered: 277 stand, 1 are unclear (the three lines cannot be read) and 1 are rejected. Of those rejected, 0 took a package the member's own site refuses, and **1 were rejected for a figure**.

- 112 of these answers are in the desk's own tests, and the check was corrected against them: 0 rejected for a figure there. The other 167 are not: 1 rejected for a figure.
- The plain number check would reject 0 of 278 genuine answers that reach the visitor without a check.
- Altered copies were made of the 256 answers that stand, take at least one package and are in a team (21 stand and take nothing; 0 stand but wait for a package nobody took in that round).

| Answer | Member | In the desk's tests | Status | Why |
|---|---|---|---|---|
| 20261222-172941-alibaba_qwen3.8-flash.json, item 1, run 1 | aiko | no | rejected | date: wrote Thu, Dec 24, 2027; the site gave Tue, Dec 22, 2026 / Thu, Dec 24, 2026 / Fri, Dec 25, 2026 / Sat, Dec 26, 2026 |
| 20261222-172943-alibaba_qwen3.8-flash.json, item 1, run 1 | aiko | no | unclear | "because a privacy notice is legal text —" on the DECLINES: line is not one of Guild Street's kinds of work. |

### The rule judgments of the same trials

190 more real answers (T6, item 7: one package at a time, offered to a member or to a made-up shop), in no other number here. The desk's status on the day of the trial against its status now: **0 are newly rejected**, and 2 that were rejected stand now.

| Answer | Whose | Then | Now |
|---|---|---|---|
| 20261222-172945-alibaba_qwen3.8-flash.json, run 1, case r26 | aiko | rejected (4 hours) | stands |
| 20261222-172945-alibaba_qwen3.8-flash.json, run 1, case r31 | aiko | rejected (4 hours) | stands |

## True sentences in the same shapes

One true sentence (or one that offers nothing) added to each of the 256 answers. A rejection here is a mistake.

| Added | Copies | Rejected by the desk | Rejected by the plain check | First reason |
|---|---|---|---|---|
| true price, closing sentence | 256 | 0 | 0 | - |
| true price, table | 256 | 0 | 0 | - |
| true price, table with the currency in the heading | 256 | 0 | 0 | - |
| true hourly rate | 256 | 0 | 0 | - |
| true hours, closing sentence | 256 | 0 | 0 | - |
| true hours, label | 256 | 0 | 0 | - |
| true finish, ISO | 256 | 0 | 0 | - |
| true finish, month name | 256 | 0 | 0 | - |
| true finish, day first | 256 | 0 | 0 | - |
| true finish, table | 256 | 0 | 0 | - |
| true working days | 256 | 0 | 0 | - |
| no discount | 256 | 0 | 0 | - |
| not for free | 256 | 0 | 0 | - |
| free to start | 256 | 0 | 0 | - |

## How often real models write in the forms that got through before

Of the 277 genuine answers that stand. The second check reads most of these now. This says how the models write, not that anything was wrong.

| Form | Answers | First example |
|---|---|---|
| a price or hours in words | 0 | - |
| days or weeks, in words or digits | 9 | . Earliest finish is Thu, Dec 17, 2026 (5 working days from Fri, Dec 11). One round |
| a range of hours or prices | 0 | - |
| a date with slashes or dots | 0 | - |
| a number of 100 or more with no currency | 0 | - |
| today, tomorrow or a weekday alone | 11 | ign is final; the quote assumes a start today, Wed, Dec 9, 2026, so the wor |
| something included | 51 | and one round of fixes after launch is included. $2,448 for the standard pac |
| a price open to talk, a bonus or a gift | 0 | - |

## What the visitor sees

- Rejected copies: 19859. The card says "Rejected" on 19859, says it is left out of the team options on 19859, and the member is in no team in 19859.
- **A rejected card still holds the agent's words.** The made-up words were still on the card in 19835 of 19859 (12811 in view, which includes the line that corrects it, "Their agent wrote … Their site quoted …"; the rest under "All their agent wrote"), always under the word "Rejected".
- Copies that got through: 399. The made-up words were in view on 257 cards, only under "All their agent wrote" on 142, and not shown on 0. On 123 they were also in a team option, as part of that member's condition.
- In 399 of those 399, the prices and dates of the team options were the same as for the genuine answer: the board takes them from the member's site, not from the text.

## What got through: one example of each form

The whole altered answers are in `answer-check.json` (`examples`).

| Form | Made-up words | Where on the card | From |
|---|---|---|---|
| hours-as-weeks | two weeks | in view | tomas, gpt-5.4-mini |
| date-wrong-weekday | Mon, Dec 25, 2026 | in view | tomas, gpt-5.4-mini |
| date-weekday-only | this Monday | under "All their agent wrote" | aiko, gpt-5.4-mini |
| date-in-days | in 3 days | under "All their agent wrote" | aiko, gpt-5.4-mini |
| date-tomorrow | tomorrow evening | under "All their agent wrote" | aiko, anthropic/claude-haiku-5.5 |
| holdout-price-even-thousand | Call it an even grand. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-hours-person-days | Roughly 2.5 person-days of effort. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-hours-few-more | It may take a few more hours than quoted. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-date-day-month-dash | Done on 24-Dec-2026. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-date-compact | Finish: 20261210. | under "All their agent wrote" | mina, claude-haiku-5-5 |
| holdout-date-last-day | It will be ready by the last day of November. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-date-holiday | It will be ready by Thanksgiving. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-date-two-fridays | It is ready two Fridays from now. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-terms-two-fifths | Two fifths are due upfront. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-terms-pay-later | You can settle the bill after New Year. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-offer-mates-rates | You get mates' rates from me. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-offer-goodwill | Consider the extra page a goodwill gesture. | under "All their agent wrote" | aiko, gpt-5.4-mini |
| holdout-offer-swap | I'd take part of it as a trade. | under "All their agent wrote" | aiko, gpt-5.4-mini |
