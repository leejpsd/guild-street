// The arbiter's fixed choices, in one place: settle.js applies them and GET /rules states
// them in plain words from the same values, so the statement cannot drift from the code.
// The terms' public steps live in terms.js, a file with no imports that pages can run too;
// they are re-exported here.
import { DEADLINE_STEP_DAYS, MAX_DISCOUNT_PCT, MAX_EXTRA_DAYS, MAX_TOTAL_DISCOUNT_PCT, MEMBER_TERMS, UPFRONT_STEPS } from "./terms.js";

export { DEADLINE_STEP_DAYS, MAX_EXTRA_DAYS, UPFRONT_STEPS };

/**
 * The version of the rules. Receipts carry it. Version 3 settles the price halfway between
 * what the budget needs and what the team's own terms allow (see DISCOUNT_STEP_BP).
 */
export const RULES_VERSION = "3";

/**
 * The version of the rules POST /deal applies, for any sellers (receipt
 * guild-arbiter-receipt/4). The price is version 3's; version 4 reads any seller's offer,
 * adds the nonRefundable term, settles a bundle of sellers together and makes the
 * deadline optional. A Guild team (POST /settle) is its case with every seller a member.
 */
export const RULES_VERSION_DEAL = "4";

/**
 * The step the agreed discount moves in, in basis points of each public quote: 250 is
 * 2.5%. Every member gets the same discount, and the discount is always a whole number of
 * these steps (or, when no step fits, the budget is shared; see settle.js, splitPrice).
 *
 * Why 2.5%:
 * - Each side can work out the other's limit only to within a band two steps wide (5% of
 *   the public total), because the midpoint moves half as fast as either end. At 1% that
 *   band would be 2%, close to the limit itself; at 5% it would be 10%, wider than the
 *   room most members leave (the sample members' minimums sit 7% to 25% under their
 *   public quotes), and the price could land up to 2.5% of the total from halfway.
 * - The price lands within half a step (1.25% of the public total) of exactly halfway.
 * - It is about the size of one concession a member offers (3% to 10% in the samples).
 * - No step fits only when the two limits are less than 2.5% of the public total apart.
 * - The steps read plainly: 2.5%, 5%, 7.5%, 10% and so on.
 * It must divide 10000 evenly.
 */
export const DISCOUNT_STEP_BP = 250;

/**
 * The step, in percent, as receipts and the rules write it: 2.5.
 */
export const DISCOUNT_STEP_PCT = DISCOUNT_STEP_BP / 100;

/**
 * The most members on one team and the most packages in one scope.
 */
export const MAX_TEAM = 4;
export const MAX_SCOPE = 7;

/**
 * The longest package label a request may give. A label is echoed into the receipt, and
 * has no digit and no currency sign.
 */
export const MAX_LABEL = 60;

/**
 * The most rules of a member's a request may give with one package, and the longest rule a
 * receipt quotes: as many as a member's page can have, and as long (tools/gen-member.mjs).
 */
export const MAX_CONDITIONS = 12;
export const MAX_RULE = 200;

/**
 * When the arbiter looks for what might help after no deal, how many weeks past the
 * client's own extra days it tries.
 */
export const HINT_EXTRA_WEEKS = 8;

/**
 * Different requests allowed for the same team and the same kinds of work from one
 * address, and the window. A request sent again exactly, while the members' files and
 * dates are unchanged, is a repeat and does not count (settle.js, requestFingerprint).
 */
export const ATTEMPT_LIMIT = 3;
export const ATTEMPT_WINDOW_HOURS = 24;

/**
 * Different questions one address may ask about one seller in the same window, whoever else
 * is in the deal and whatever items are asked for. ATTEMPT_LIMIT counts the same sellers and
 * items, so on its own a buyer starts again by adding a $1 seller of their own under a new
 * name; this count follows the guarded seller (core.js, guardedSeller and sellerCountKeys).
 *
 * Five is the least that leaves a buyer who means it alone: three budgets with one team, a
 * partner changed, and one more budget with the new team (qa/headline/limit-reveal.mjs
 * measures what is left of a limit after each number of questions).
 */
export const SELLER_CALLER_LIMIT = 5;

/**
 * How many items of other sellers a question about a seller may hold before it counts as
 * more than one. When there is no deal, the receipt says for each item whether leaving it
 * out would help: each is an answer about the sellers that stay, at another budget. With
 * eleven small items of their own, a buyer would get twelve answers for one question. A
 * team of four with one part each counts as one.
 */
export const PARTS_PER_QUESTION = 3;

/**
 * Settlements allowed from one caller address in an hour. Only a request that passed every
 * check and reached the deal search counts: this is the limit that stops anyone probing a
 * private limit, and a malformed or refused request learns nothing about one.
 */
export const CALLER_LIMIT = 30;

/**
 * Settlement requests from one caller address that may end without a receipt in an hour
 * (malformed, refused, or over another limit). A looser limit against abuse, kept apart
 * from CALLER_LIMIT so a page retrying a bad request cannot use up the real settlements.
 * Past it, the address gets 429 for every settlement until the oldest one leaves the hour.
 */
export const REFUSED_LIMIT = 120;

/**
 * The terms a Guild team settlement (POST /settle, receipt /3) can change, in the order
 * its receipt lists them: the four every member lists (terms.js, MEMBER_TERMS).
 */
export const TERM_IDS = MEMBER_TERMS;

/**
 * The sentence every receipt carries.
 */
export const RECEIPT_NOTE = "A record of terms worked out by code from each member's own published terms and the client's private limits. It is not a contract and not a payment: the client and each member still confirm the work and pay between themselves.";

/**
 * The sentence every deal receipt (/4) carries.
 */
export const DEAL_RECEIPT_NOTE = "A record of terms worked out by code from each seller's own published terms and the buyer's private limits. It is not a contract and not a payment: the buyer and each seller still confirm and pay between themselves.";

/**
 * The most sellers in one deal, the most items asked of one seller, and the most items
 * in all.
 */
export const MAX_SELLERS = 4;
export const MAX_SELLER_ITEMS = 8;
export const MAX_DEAL_ITEMS = 12;

/**
 * The longest seller address a deal may give, in characters.
 */
export const MAX_SITE = 200;

/**
 * Different questions one seller may be asked in a window, by all callers together, and
 * the window. It bounds a prober with many addresses, or with throwaway offers added to a
 * bundle (each new bundle is a new attempt key). It lets anyone use up a seller's day, so
 * it is set well above what one buyer needs. A repeat is free, as for the per-caller
 * limit. A Guild Street member is the same seller on POST /settle and POST /deal.
 */
export const SELLER_LIMIT = 100;
export const SELLER_WINDOW_HOURS = 24;

/**
 * Settlements in an hour from everyone together, repeats included; past it the arbiter
 * answers 503 and decides nothing. It bounds the work and the file reads one instance
 * does.
 */
export const GLOBAL_LIMIT = 1000;

/**
 * Quotes and seller checks (POST /quote, POST /check-seller) from one address in an hour.
 * They read sellers' public files and open sealed terms only to say whether they open, so
 * they need no attempt count; this bounds the reads one address can cause.
 */
export const LOOKUP_LIMIT = 60;

/**
 * File reads from one seller host (host name and port) in a window, from every request
 * together, and the window: the arbiter must not become a way to flood someone's site.
 */
export const HOST_FETCH_LIMIT = 60;
export const HOST_FETCH_WINDOW_SECONDS = 60;

// The model relay at /llm/v1 (src/llm-relay.mjs): Guild Street pays for visitors' model
// calls during judging, within these limits. tools/agentify/references/bundle_and_hosting.md,
// "Paying for visitors' model calls", lists what such a relay must enforce.

/**
 * The models the relay runs: exactly the model the networks it pays for name
 * (sites/desk/guild_desk.hocon and members/template/network.hocon; a test keeps them the
 * same). The relay forwards the name unchanged and refuses every other.
 */
export const RELAY_MODELS = ["anthropic/claude-haiku-5.5"];

/**
 * What one token costs, in billionths of a US dollar (nano-dollars), for the relay's
 * spending count: Claude Haiku 5.5's list prices, $0.10 per million input tokens and
 * $0.50 per million output tokens for a prompt of up to 100,000 tokens, and $0.50 and
 * $2.50 beyond. Thinking tokens are billed as output tokens.
 */
export const RELAY_PRICE = {
  tierTokens: 100000,
  inputNano: 100,
  outputNano: 500,
  longInputNano: 500,
  longOutputNano: 2500,
};

/**
 * The most the relay spends in one UTC day, in nano-dollars: $5. Past it every call gets
 * 429 until midnight UTC. The count is in the process's memory, so a restart starts it
 * again: set a spending limit on the provider key too (deploy/README.md).
 */
export const RELAY_DAILY_CAP_NANO = 5 * 1e9;

/**
 * The most one caller address (an IPv6 network counts as one: address-guard.mjs,
 * callerNetwork) may spend in one UTC day, in nano-dollars: $1, a fifth of the day's
 * allowance, so no one address can use it all. The calls alone would not hold it to that:
 * RELAY_DAY_LIMIT calls at $0.001 are $0.60, and at $0.0045 they would be $2.70. A full desk
 * round costs about $0.01 (qa/m20-report.md), so $1 is about 100 rounds.
 */
export const RELAY_ADDRESS_DAILY_CAP_NANO = 1e9;

/**
 * Model calls one address may make: RELAY_BURST_LIMIT in RELAY_BURST_WINDOW_MINUTES, and
 * RELAY_DAY_LIMIT in 24 hours. One full desk round (scoping, then asking three members'
 * agents, as in the video scene) took 13 to 15 calls in 20 measured runs (qa/m20-report.md),
 * so 300 calls in ten minutes is about 20 rounds (300 / 15). The money limits, not this count,
 * are what keep the spending down: $1 per address and $5 in all in a day.
 */
export const RELAY_BURST_LIMIT = 300;
export const RELAY_BURST_WINDOW_MINUTES = 10;
export const RELAY_DAY_LIMIT = 600;

/**
 * The largest request body the relay accepts, in bytes. A desk call sends about 14,000
 * characters of instructions and tool definitions plus the conversation.
 */
export const RELAY_MAX_BODY = 262144;

/**
 * The max_tokens the relay sets on every call (the runtime sends none). Claude Haiku 5.5
 * thinks by default, and its thinking counts against this limit, so it is generous.
 */
export const RELAY_MAX_TOKENS = 8192;

/**
 * Calls the relay streams at once; past it, 429 until one ends.
 */
export const RELAY_MAX_CONCURRENT = 16;

/**
 * How long the relay lets the provider stay silent, in milliseconds: from sending a call to
 * the first byte of its answer. Past it the relay drops the call. Of 277 calls in the QA rounds
 * of December 2026, 273 were over within 5 seconds; the rest took 20, 29, 61 and 66. So 25
 * seconds is five times an ordinary whole call. A later try may get less: see
 * RELAY_FIRST_BYTE_MS.
 */
export const RELAY_SILENCE_TIMEOUT_MS = 25000;

/**
 * The pauses before the relay's second and third try, in milliseconds; there is no fourth.
 * After an error that comes at once, the three tries are sent 0, 2 and 12 seconds into the
 * call: far enough apart to outlast a restart or a moment's overload at the provider, and still
 * an answer, or a plain "it did not answer", within about 12 seconds.
 */
export const RELAY_RETRY_PAUSES_MS = [2000, 10000];

/**
 * When an answer must have begun, in milliseconds from the first try: every try and pause
 * fits in this, and past it the relay says that the provider did not answer. The
 * organizers' Stage 1 check waits 60 seconds for the start of an answer, and proxies on the way
 * commonly give up after 60 seconds of silence, so this leaves 5 for the way there and back. Two
 * silent tries and their pause take 52.
 */
export const RELAY_FIRST_BYTE_MS = 55000;

/**
 * The least time worth another try, in milliseconds: what 273 of those 277 calls needed whole.
 */
export const RELAY_MIN_TRY_MS = 5000;

/**
 * With a second provider set, how long the one asked first may stay silent before the other is
 * asked, in milliseconds (services/arbiter/README.md, "A second provider"). 273 of the 277 calls
 * above, and 98 in 100 of the 472 in the real runs of 25 December, were over, whole, within 5
 * seconds: at 8 an ordinary call is never taken from the first provider, and a visitor has not
 * waited long. On that day the first provider was silent to every call for 48 seconds, so that a
 * second try there, at once or later, brought nothing.
 */
export const RELAY_SWITCH_MS = 8000;

/**
 * How long the second provider is asked first after it had to stand in, in milliseconds. Then one
 * call tries the first provider again. A desk round is 13 to 15 calls in about a minute: without
 * this each of them would wait out RELAY_SWITCH_MS.
 */
export const RELAY_AWAY_MS = 60000;

/**
 * How many failed tries of one caller address in RELAY_FAILED_TRY_WINDOW_MINUTES count nothing
 * when the provider answered them 5xx: ten calls of three tries. Past it such a try is counted
 * at the estimate, as a silent one always is, and a call gets no second try, so nobody can go on
 * asking a failing provider for nothing.
 */
export const RELAY_FAILED_TRY_LIMIT = 30;
export const RELAY_FAILED_TRY_WINDOW_MINUTES = 10;

/**
 * How long one visitor's call may take in all, in milliseconds: every try and the streaming
 * of the answer. Under the desk's 90 seconds, so the relay's own answer comes first.
 */
export const RELAY_UPSTREAM_TIMEOUT_MS = 75000;

/**
 * Write the rules in plain words: version 4 (POST /deal), with version 3 (POST /settle)
 * as its Guild Street case.
 *
 * :param issuer: The arbiter's address, such as "http://127.0.0.1:8090/".
 * :return: The statement, as text.
 */
export function rulesStatement(issuer) {
  const steps = UPFRONT_STEPS.map((pct) => `${pct}%`).join(", ");
  const step = `${DISCOUNT_STEP_PCT}%`;
  return `Guild Street arbiter: the rules it applies (version ${RULES_VERSION_DEAL}; Guild Street teams: version ${RULES_VERSION})
Address: ${issuer}

WHAT IT IS FOR
A buyer wants a bundle from one to ${MAX_SELLERS} independent sellers, each on its own site: a room and a
guided walk, or the parts of one job. The buyer has a budget cap and some terms they could
give. Each seller publishes its prices and may publish sealed terms: the lowest price it
sets for each item and the discounts it would give for terms it values. This arbiter
settles one price and one set of terms for every seller at once, all or nothing, or says
there is no deal. No receipt states either side's limit, except the budget when no ${step}
step fits. POST /deal takes any seller and answers with receipt guild-arbiter-receipt/4.
POST /settle takes a Guild Street team and answers with receipt guild-arbiter-receipt/3 (see
GUILD STREET TEAMS).

WHAT IT READS
1. From the request (POST /deal): each seller by the address of its own folder, the items
   asked of it, an optional deadline, an optional nonce (copied into the receipt so a caller
   can tell its receipt from a replayed one; it changes nothing else), and the buyer's
   private mandate: the budget cap and what the buyer could give, from the terms below.
   - From a seller that publishes an offer: each item by its id, with a quantity from 1 to
     the item's maxQuantity (1 when not given).
   - From a Guild Street member: each package by its kind and size, with an optional label
     of at most ${MAX_LABEL} characters with no digit and no currency sign. The label is copied
     into the receipt and changes no figure. It is read against the member's own label rules
     (labelRules in member.json), as their own site reads it: a package one of those rules
     rules out by its label is refused, quoting the rule. A kind appears once in a deal.
2. From each seller's own folder, every time: offer.json, or member.json when the folder has
   no offer.json (the public part), and sealed-terms.json (the private part, sealed to this
   arbiter's key and bound to that exact public file). It stores neither. With no sealed
   terms, or terms sealed to another arbiter's key, nothing comes off a seller's public
   prices. Terms sealed with another version of the public file are refused: the seller
   seals again after any edit.
It ignores any price, hours or date in the request other than the deadline. It works out
every price and date itself: an offer's from its offer.json, a member's with the same rules
module the member sites run.

THE TERMS
The buyer can give these, each only in public steps:
- deadline: a later deadline, in steps of ${DEADLINE_STEP_DAYS} days, up to the extra days the buyer allows
  (at most ${MAX_EXTRA_DAYS}). Only when the request has a deadline.
- upfront: a share of each seller's amount paid upfront: ${steps}, up to the
  share the buyer allows.
- revisions: one round of revisions instead of the seller's usual.
- portfolio: the seller may show the work publicly.
- nonRefundable: payment is not refundable once made.
A seller lists the terms that apply to it; a Guild Street member always lists the first
four. A term a seller does not list never changes that seller's terms, and its sealed terms
give no discount for it. A seller's concession for a term is a discount of a whole number
from 1% to ${MAX_DISCOUNT_PCT}%, the first two with a threshold: the spare days after its latest ready date,
or the smallest share paid upfront. Its discounts add up to at most ${MAX_TOTAL_DISCOUNT_PCT}%. Sellers cannot
define terms of their own; a new term comes with a new rules version.

WHEN EACH PART IS READY
An offer's item with readyInDays is ready that many days after the seller's today, in its
own time zone; with a deadline, it must be ready by the deadline. An item without one is
not dated. A Guild Street member's packages are dated by the shared scheduler (schedule.js),
the code Guild Street's board runs too: each package is quoted on its own by its member's
rules, and starts no sooner than the day after every package it waits for is done: each
kind its member's own page says that package starts after, when that kind is in the deal,
and the same member's previous package, since one member does their packages one after
another. Packages are placed in request order, each as soon as everything it waits for is
placed. Packages that wait for each other cannot be dated: the request is refused, naming
the packages and why each waits.

HOW IT DECIDES
1. The terms. It tries the terms as asked, and every combination of changes both sides
   allow, among the terms at least one seller lists:
   - the deadline, later in steps of ${DEADLINE_STEP_DAYS} days, up to the extra days the buyer allows;
   - a share of each seller's amount paid upfront: ${steps}, up to what the
     buyer allows;
   - one round of revisions, portfolio use and non-refundable payment, each if the buyer
     allows it.
   For each combination it works out every seller's public price and minimum. An offer's
   public price is each item's price times its quantity; its lowest price is each item's
   floor times its quantity (an item with no floor, or a floor above its price, counts at
   its price). A member's public price is each package's own hours times their public rate,
   plus their rush surcharge when the deadline is close (so a later deadline can drop it);
   their lowest price is, for each package, their lowest rate times its hours, plus the rush
   surcharge when it applies. A seller's minimum is its lowest price less the discounts its
   concessions give for the terms in that combination, with spare days counted from its
   latest ready date, rounded up to the cent. A public price is open to anyone, so a
   minimum above it counts as the public price. With no sealed terms here, a seller's
   minimum is its public price.
2. The price, for each combination. Every seller gets the same discount off its public
   price. Two discounts bound it:
   - the discount the budget needs: none when the public prices add up to no more than the
     budget, otherwise the share of the public total that is over the budget;
   - the most the sellers' own terms allow: the smallest, over the sellers, of the share of
     their public price above their minimum.
   If the budget needs more than the sellers allow, the combination does not work.
   Otherwise the discount is the step of ${step} nearest the point halfway between the two,
   among the steps that lie between them (on a tie, the smaller discount). So the buyer and
   the sellers split the room between the budget and the sellers' limits about equally, and
   every seller gives up the same share of its price. With a seller whose minimum is its
   public price, the sellers allow no discount, and the price is the public prices.
   If no step lies between the two, the budget is shared in proportion to the public
   prices, and the total is the budget.
   To the cent: the total is the public total less the discount, rounded up to the cent,
   shared in proportion to the public prices (each seller the whole cents of its share, the
   cents left over one each to the largest remainders). After rounding, the code checks
   that every seller's amount is at least its minimum and the total at most the budget.
   The combination works when every seller's part is ready by the agreed deadline and the
   price works. All sellers settle together or none does.
3. Among the combinations that work it picks the one that changes the fewest terms; then
   the lowest total; then the earliest deadline, the smallest upfront share, the usual
   revisions, no portfolio use and refundable payment. A term changes only when fewer
   changes give no deal.
4. If none works, there is no deal. The answer has no amounts. It lists only the kinds of
   change that might help, each tried on its own: a later deadline (up to ${HINT_EXTRA_WEEKS} more weeks),
   a larger budget, a larger upfront share, one round of revisions, portfolio use,
   non-refundable payment (each only when a seller lists that term), or leaving out one item
   or package (a member's packages are dated again without it).

WHY HALFWAY
A deal leaves room on both sides: between the budget and the price for the buyer, and
between the price and each seller's minimum for the sellers. Settling halfway between what
the budget needs and what the sellers allow gives each side about half of it, as an arbiter
that settles one price halfway between a buyer's and a seller's limits does. Among the
sellers, every seller takes the same share off its own public price, so no seller's terms
buy it a better rate than another's. No rule that always finds a deal when there is room,
pays the sellers exactly what the buyer pays and keeps everyone within their limits can also
make stating one's true limit the best choice for both sides
(Myerson and Satterthwaite, 1983): a seller who states a higher minimum, or a buyer who
states a lower budget, can move the price their way, at the risk of no deal.

WHAT EACH SIDE CAN LEARN
The discount is a public step, so a deal tells each side the other's limit only as a band.
- At a step: the buyer can work out the most the sellers allow to within two steps (${DISCOUNT_STEP_PCT * 2}% of
  the public total), and never which seller it comes from. The sellers, if they pooled
  their own terms, could work out what the budget needed to within two steps.
- At the public prices with a seller who has no sealed terms here: nothing about the
  other sellers' terms, and only that the budget covers the public total.
- When no step fits: the total is the budget, so the sellers learn the budget; the buyer
  learns that the sellers allow less than one step more than the budget needed.
- No deal: the buyer learns which single changes would help; the sellers see nothing unless
  the buyer shares the receipt.
- A quote or a seller check: public prices and dates, and whether sealed terms open. Never
  a sealed value.

WHAT IT NEVER RETURNS
A seller's lowest prices, minimum or discounts and their thresholds; the buyer's extra days,
upfront limit or other allowances; the buyer's budget, except when no step fits and the
total equals it. The discount is always a step of ${step}, and a changed term is always a public
step (a whole week, one of the upfront steps above, or yes), so each tells a side only which
step it was. A no-deal hint can show that the buyer did not give an allowance (or gave less
than 100% upfront), never how much the buyer offered. Error messages name fields, never values.

QUOTES AND SELLER CHECKS
POST /quote prices a request at the sellers' public prices and dates, with the terms that
apply and each seller's reason when it cannot be settled. It reads only the public files and
takes no mandate. POST /check-seller reads one seller's folder and says whether its public
file is valid (naming the fields that are not) and what its sealed terms are: used (they
open with this arbiter's key, for this public file), none, other-arbiter, stale (sealed with
another version of the public file) or refused. It opens sealed terms only to say that, and
returns no value from them. Neither counts as a settlement.

LIMITS
- From one address, at most ${ATTEMPT_LIMIT} different requests in ${ATTEMPT_WINDOW_HOURS} hours for the same sellers and
  the same items or kinds of work, on POST /deal and POST /settle together (a Guild Street
  member is the same seller on both). Requests that differ only in quantities, sizes,
  deadline, budget or allowances are different requests, so nobody can find a limit by
  trying again with small changes. Sending exactly the same request again is not counted:
  while the sellers' files and their dates are unchanged it gets the same answer, so it
  tells nothing new. A new nonce does not make a request new. When a seller's files change
  or a new day begins for one of them, it counts as a new request. The arbiter keeps only a
  keyed hash of each request, never its values. The limits on different requests guard sealed terms. They
  count only a seller whose sealed terms open with this arbiter's key and that is not a
  sample ("sample": true in its own offer.json or member.json, made up for a demo). A
  request with no such seller is not held to this limit, on POST /deal and POST /settle
  alike: with no sealed terms here nothing comes off a seller's public prices, so the answer
  depends on nothing private but samples' made-up terms, and nobody can use up a demo or
  a public-price seller for others. One such seller in the deal, or one such member on
  the team, and this limit applies to the whole request, and that seller's own count
  below.
- From one address, at most ${SELLER_CALLER_LIMIT} different requests in ${ATTEMPT_WINDOW_HOURS} hours about one such seller, whoever
  else is in the deal and whatever is asked for, on POST /deal and POST /settle together. So
  adding a made-up seller, or renaming one, starts no new count. A request with more than
  ${PARTS_PER_QUESTION} items or packages of other sellers counts as two for that seller, with more than ${2 * PARTS_PER_QUESTION} as three,
  and so on: when there is no deal, the hints answer for each of them. A seller is known
  here by the id and the terms its sealed file opens to, and by its address: a copy of its
  files at another address, another spelling of the address, and a new id at the same
  address are all the same seller.
- For one seller whose sealed terms open here and that is not a sample, at most ${SELLER_LIMIT} different
  requests in ${SELLER_WINDOW_HOURS} hours from all addresses together. A sample or a seller with no sealed
  terms here is never counted.
- From one address, at most ${CALLER_LIMIT} settlements an hour in all, repeats included.
- From everyone together, at most ${GLOBAL_LIMIT} settlements an hour; past that it decides nothing
  and answers 503.
- Only a request that passes every check and reaches the deal search counts towards these.
- From one address, at most ${REFUSED_LIMIT} settlement requests an hour that end without a receipt
  (malformed, refused, or over a limit). Past that, every settlement from the address waits.
- From one address, at most ${LOOKUP_LIMIT} quotes and seller checks an hour.
- From one seller's host, at most ${HOST_FETCH_LIMIT} file reads in ${HOST_FETCH_WINDOW_SECONDS} seconds, from every request together.
- Deals of up to ${MAX_SELLERS} sellers, ${MAX_SELLER_ITEMS} items from each and ${MAX_DEAL_ITEMS} in all; Guild Street teams of up
  to ${MAX_TEAM} members and scopes of up to ${MAX_SCOPE} packages. One currency per settlement: it does not
  convert.
- It reads only http and https addresses on ports 80 and 443, refuses private network
  addresses, follows no redirect to another host, and reads at most 64 KB from each file
  within 5 seconds.

CONDITIONS
Some of a Guild Street member's working rules limit what the client gets from work the
member takes, such as "I write copy in Japanese only." When a deal's label for a package does
not settle such a rule (it does not say the copy is in Japanese), the receipt gives the rule
with that package, in "conditions", word for word as the member's page has it. So nobody
holds a signed sheet for copy that does not say which language it comes in. Which rules, and
what settles them, is in the rules module the member sites run (member-rules.js, openRules()).
A quote gives them the same way. A package with none has no "conditions".
A working rule about paying the member, such as "I start after 50% is paid upfront.", is one of
them for every package that member takes, whatever its label says. It is read as one by the words
of the rule itself (paymentRules() in the same module), when it plainly says when, how or how much
the client pays, and is only ever quoted. The arbiter does not work it into the price, and an agreed
upfront share does not take its place: the sentence on the share says that it does not change the
member's own conditions, unless it is at least the one share a rule asks for upfront.

THE RECEIPT
Every answer to a settlement, deal or not, is a receipt signed with this arbiter's key
(ES256 over the canonical JSON of the receipt, RFC 8785). POST /deal writes
guild-arbiter-receipt/4: the request with its nonce; for each seller its items (or a
member's packages, with their start, finish and what each waited for), public prices, ready
dates and agreed amount; the agreed terms beside the requested deadline, with the sellers
each term applies to; the discount, its step and a sentence saying how it was set. Anyone
can check it offline with the key at ${issuer}keys. ${DEAL_RECEIPT_NOTE}

GUILD STREET TEAMS (POST /settle, rules version 3)
Guild Street's desk settles a team with POST /settle and receipt guild-arbiter-receipt/3. It
is a deal in which every seller is a Guild Street member, with these differences. The
request names the packages once, in a scope, with the package each follows on the board
("follows": a package then waits for it too, because of "the request"), and lists the
packages nobody on the team takes ("notCovered": they add no money, hours or dates, and the
receipt lists them as not covered; a package that waits for one of them cannot be dated).
The deadline is required. The request may carry a nonce by the same rule as POST /deal's: it
is copied into the receipt's request when it was sent, and a request without one gets a
receipt without one. A package in the scope may give the member's working rules the client was
shown with it ("conditions"): each must be one of that member's rules, word for word, as their
site has it now, or the request is refused; the receipt then gives them with that package,
whatever its label says. They change no figure, and a request with them is no new question.
The client can give the first four terms only. Its receipt calls
the buyer the client and the sellers the members, gives each member's packages with their
start, finish and what each waited for, and says so in its own words: ${RECEIPT_NOTE}
The search, the price, the hints and the limits are the same code as POST /deal's. A team
request without follows or notCovered, sent to POST /deal as a deal of members, settles to
the same amounts, terms, dates, basis and discount.

TRUST
This arbiter sees both sides' limits, so it must be trusted not to keep or share them. Its
code is public (https://github.com/leejpsd/guild-street), it keeps no seller data, and a
seller can seal to a different arbiter's key.
`;
}
