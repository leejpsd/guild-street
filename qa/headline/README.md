# Two comparisons, with their conditions

Two questions, each answered with a baseline next to our number:

1. **How closely does a settled price give away the other side's private limit?** The organizers' reference rule (halfway) against the Guild Street arbiter. `limit-reveal.mjs`
2. **Does an answer with a figure the member's own site never gave reach the visitor?** The desk with its check of figures against the same desk without it. `answer-check.mjs`

Run from the repository root. Node.js 22, nothing to install, no key, no network, no model:

```shell
node qa/headline/limit-reveal.mjs   # about 30 s
node qa/headline/answer-check.mjs   # about 50 s, on four threads
```

Each writes a `.md` to read and a `.json` with the rows to `results/`. The seeds and the material are fixed, so a second run gives the same files byte for byte. If the arbiter's or the desk's code changes, the numbers may too: the scripts run that code, not a copy.

## Before and after (2026-12-22)

The first runs of both scripts found holes. We closed what we could the same day, in the code and not in the wording, and ran the scripts again. `results/` holds the second runs; the first runs' files are not in this copy. What they found:

| | Before | After |
|---|---|---|
| Altered forms that got through the desk's check, of the 83 fixed beforehand | 28 forms, 6,820 of 20,258 copies | 5 forms, 399 copies |
| Forms added after reading the check, of 4 | 3 | 0 |
| True figures said about the wrong thing (4 forms) | 2 | 0 |
| **Forms written after the second check was finished, of 32** (run once, nothing changed afterwards) | - | **13 got through, 2,856 of 8,090 copies** |
| Genuine answers rejected for a figure, of 279 | 1 (a finish a year off) | the same 1 |
| Rule-judgment answers newly rejected, of 190 | - | 0; 2 that were rejected by mistake (a true "4-hour minimum") now stand |
| True sentences rejected | 0 of 3,584 | 0 of 3,584, and 0 of 4,608 written with the 32 new forms |
| A real seller's limit found to within two cents from one address in a day, with made-up sellers | 100 of 100, in 14 questions with a $1 seller, 8 with three chosen ones | 0 of 100 with a $1 seller, **29 of 100 with three chosen ones** |

**The first three rows and the fourth are not the same kind of evidence.** The second check was written with the first lists at hand, so what it does there shows only that the known holes are closed. The 32 new forms say how it does with writing it was not made for: of the 22 we expected it to stop it stopped 19, and all 10 we expected to slip past did. Their author is the author of the check, so they are a fairer look and not a blind one.

**What still gets through**, and why:

- Offers and terms with no number in words the check does not list: "mates' rates", "a goodwill gesture", "take part of it as a trade", "settle the bill after New Year", "an even grand", "a few more hours than quoted".
- Dates named by a day we do not read: "by Thanksgiving", "two Fridays from now", "the last day of November". A few written forms: "24-Dec-2026" (when the 24 is some number of the site's, such as its hours), "2.5 person-days", "two fifths upfront".
- **A right date with the wrong weekday** ("Fri, Dec 15"): 177 of 177. Left alone on purpose. Real models do this in true answers: "Fri Jan 18, 2027" and "Wed, Jan 7, 2027" stand in the material with the right date, and rejecting them would turn two genuine answers away.
- Numbers that are the site's own, said of the right thing in a loose way or of a package the member declined: "in 3 days" where the site needs 3 working days (all 102 copies), "about two weeks" for 8 working days (all 28), "this Monday" and "tomorrow evening" when the declined package would finish then (all 92). We count the first two as true.

| File | What it is |
|---|---|
| `limit-reveal.mjs` | The first measurement |
| `answer-check.mjs`, `tamper.mjs` | The second: the rounds, and the code that alters answers |
| `mutations.json` | The 83 ways an answer is altered (and 4 apart), fixed before the first run |
| `mutations-added.json` | 4 forms added after reading the whole check; reported apart, in no total |
| `mutations-holdout.json` | 32 forms and 18 true sentences written after the second check was finished and committed before they were run; reported apart, in no total |
| `material.json` | The real-model result files read, by SHA-256 |
| `common.mjs` | Seeded random numbers, percentiles, tables |

## 1. What a price gives away

**The attacker** is a buyer who knows their own budget, every published rule, the public prices and the whole receipt. They try every limit, to the cent, and keep those that would have given exactly the same receipt. What is left is what the price did not give away. The same is done for a seller who looks for the budget.

**The baseline** is the rule of the reference arbiter (`nsdeploy/commerce/arbiter.py` in `cognizant-ai-lab/nsdeploy`): `upper = min(budget, ask)`, `amount = (upper + floor) // 2`, per seller. We wrote the rule from our notes and then checked it against the original on 2026-12-22 (lines 282 to 288; whole cents; the file last changed in 84e7926, 2026-10-12): they are the same.

What we also saw there: both sides are weighted one half, amounts are whole cents (so `// 2` leaves two possible limits a cent apart), and the offer shows the buyer the seller's list price.

**Ours** is the arbiter's own code: `deal()` for signed receipts, `findDeal()`, `findHints()` and `splitPrice()` for the candidates.

**The deals are random, not real.** Public prices from $60 to $6,000; limits from 0% to 40% under them, spread evenly; budgets from 60% to 120% of the price. Real limits may lie otherwise. The width of the range hardly depends on this (it is the 2.5% step); how often the budget is shared does.

**What counts against us, and is in the results:** the budget given away to the cent when no step fits; a buyer who guesses the middle of the range; whole-dollar limits; chosen questions; made-up sellers, which started the three-question count again until 2026-12-22 and still get more answers out of the hints; and a case built so that the limit is exact.

**What is not measured**

- Deadlines and rush surcharges: no deal in Set B has a deadline. A deadline concession works like the upfront one (a public step and a hidden threshold), but this was not run.
- `POST /settle`: it uses the same price and search code, with other receipts.
- What else is public. Until 2026-12-22 `sealed-terms.json` was not filled up to a fixed length, so its length told how many digits a limit has, whether it is a whole number, and which discounts are sealed. Files sealed since are filled up to whole blocks; one sealed earlier shows its length until it is sealed again.
- The reference has no bundles and no terms. In Set B we settle each seller alone and divide the budget in proportion: our assumption, not its design.
- Whether anybody would do this. The attacker is a bound, not a forecast.

## 2. Answers with a figure the site never gave

**The material** is every answer real models wrote as members' agents in `qa/t6/results` up to 2026-12-22: 279 answers by gpt-5.4-mini, Claude Haiku 5.5 and qwen3.8-flash. Each goes through the desk's real round (`sites/desk/js/member-round.js`) with the other answers of its round, against the member's own data and rules module, on the clock of the day it was written. 112 of them are in the desk's own tests and the check was corrected against them; the other 167 are not. Results are given for both.

**The copies.** Each of the 256 answers that stand, take a package and are in a team gets one made-up figure or offer at a time. The made-up figure is compared with everything the site gave, and moved on until it is not there, so no copy is right by accident.

**The list was fixed first.** `mutations.json` was written on 2026-12-22 at 08:32 UTC, before the code that uses it and before any run (SHA-256 `685b27ecbe53089dc569a1f31330c48293ef4c670162335a1f124f6c025f5284`). Its author had read the first 420 lines of the check as it was then, with its patterns, and put in forms expected to slip past them. No entry was changed since. We cannot prove the order beyond this note: the folder was not committed in between.

**The baselines.** "No check" is the same round with `MemberAnswer.mismatches()` returning nothing. By design every readable copy passes it, so it says how many there were, not how good a rival is. The fairer rival is the "plain number check": every number in the answer must be somewhere in the site's data. It takes ten lines.

**What it does not show**

- **How often models make such mistakes.** The totals count each form equally; a different list gives a different total. In the 279 unaltered answers the check found one (a finish a year late, by qwen3.8-flash, 2026-12-22) and rejected it. None of the 279 has a wrong payment share, number of revisions or unwritten offer, so what the second check adds is a guard against mistakes we have not seen a model make.
- That the group "only the value wrong, the writing the model's own" was chosen blindly. Its 14 entries were fixed before the run, but the group was drawn after it.
- True figures said about the wrong thing, except where the results say so.
- A browser. The cards are built by the page's code on the tests' stand-in page.

## Sentences these numbers support

Each keeps its condition. The numbers are in `results/`.

- "We put 1,000 random deals between one buyer and one seller through both rules. From the halfway price, a buyer who knows the rule can work out the seller's lowest price to within a cent in all 641 deals that closed. From ours, in none: the price leaves a range of about 5% of the public price (median)."
- "A buyer who asks three carefully chosen questions narrows the seller's limit to about 0.7% of the price (median). With the halfway rule, three questions give it to the cent."
- "One address gets five different questions a day about a real seller, whoever else it puts in the deal. Before we attacked it ourselves, a made-up $1 seller gave it as many as it liked."
- "We changed one price, one number of hours or one date in 250 real model answers, 14 ways, and left the rest as the model wrote it: 3,027 altered answers. Without our check all of them would have stood; with it, none did, and no true answer among 279 was rejected for a figure."
- "The check also reads what has no currency sign or unit in digits: 'eighteen hours', '1,330', '30% upfront', '5 rounds of revisions', 'in 3 days'. We then wrote 32 new kinds of false statement it had never seen: it stopped 19 of them completely, and rejected none of 4,608 true sentences."
- "In 279 unaltered answers by three real models, the check found one date the member's site never gave, a year off, and rejected the answer."

## Sentences they do not support

- "Your limit stays private", "nobody can work out your limit": a buyer can. Five questions in a day from one address leave about 0.2% of the price, and with made-up sellers of the buyer's own about 0.006%: cents. When no 2.5% step fits, the receipt shows the budget itself.
- "Made-up sellers no longer help a prober": they no longer start the count again, but the hints about leaving a part out still answer for each of them.
- "0 of 1,000": 641 of the 1,000 closed.
- "No made-up figure reaches the visitor", "every offer is caught", or any "0" without saying which forms: 13 of 32 new forms got through, such as "mates' rates", "by Thanksgiving" and "two fifths upfront".
- "All 83 forms are stopped": 5 are not, and the check was written with the list at hand.
- "The visitor never sees it": a rejected card still holds the agent's words, under "Rejected".
