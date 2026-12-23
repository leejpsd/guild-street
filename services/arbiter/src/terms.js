// The arbiter's public vocabulary of terms: what a buyer can give besides money, in which
// public steps, and what a seller's sealed concession for each looks like.
//
// One file with no imports, so a page can run it as it is (the seal tool and the settle
// window show the same steps the server applies). The rules in plain words are in
// policy.js (GET /rules); core.js searches over these terms.
//
// A seller lists the terms that apply to it. A term a seller does not list never changes
// that seller's terms, and its sealed terms may not give a discount for it. A Guild Street
// member always lists the first four. Sellers cannot define their own terms in this
// version: a new term comes with a new rules version.

/**
 * The term ids, in the order receipts list them.
 */
export const TERM_IDS = ["deadline", "upfront", "revisions", "portfolio", "nonRefundable"];

/**
 * A later deadline moves in whole weeks.
 */
export const DEADLINE_STEP_DAYS = 7;

/**
 * The most extra days a buyer may offer on the deadline.
 */
export const MAX_EXTRA_DAYS = 90;

/**
 * The upfront shares the arbiter may agree, in percent. A changed term is always one of
 * these public steps, never either side's own limit.
 */
export const UPFRONT_STEPS = [25, 50, 75, 100];

/**
 * Each term's concession in sealed terms: the fields it takes besides discountPct, and
 * their ranges. deadline counts spare days after the seller's latest ready date; upfront
 * is the smallest share paid upfront that earns the discount.
 */
export const CONCESSION_FIELDS = {
  deadline: {minDays: [1, 90]},
  upfront: {minPct: [1, 100]},
  revisions: {},
  portfolio: {},
  nonRefundable: {},
};

/**
 * The largest discount one concession may give, in percent.
 */
export const MAX_DISCOUNT_PCT = 50;

/**
 * The largest sum of all of a seller's discounts, in percent.
 */
export const MAX_TOTAL_DISCOUNT_PCT = 90;

/**
 * The terms a Guild Street member lists: always these four.
 */
export const MEMBER_TERMS = ["deadline", "upfront", "revisions", "portfolio"];

/**
 * A member's concession fields (members/private/<handle>.json) and the term each is for.
 */
export const MEMBER_CONCESSION_TERMS = {
  deadlineSlack: "deadline",
  upfrontPayment: "upfront",
  fewerRevisions: "revisions",
  portfolioUse: "portfolio",
};

/**
 * Each term in words, for the rules, the receipt and the pages: what the buyer can give,
 * its public steps, and what the seller's concession says.
 */
export const TERMS = [
  {
    id: "deadline",
    label: "A later deadline",
    steps: `Whole weeks (${DEADLINE_STEP_DAYS} days), up to the extra days the buyer allows (at most ${MAX_EXTRA_DAYS}). Only with a deadline.`,
    concession: "A discount when the deadline leaves at least a set number of spare days after the seller's latest ready date.",
  },
  {
    id: "upfront",
    label: "A share paid upfront",
    steps: `${UPFRONT_STEPS.map((pct) => `${pct}%`).join(", ")} of each seller's amount, up to the share the buyer allows.`,
    concession: "A discount when at least a set share of the seller's amount is paid upfront.",
  },
  {
    id: "revisions",
    label: "One round of revisions",
    steps: "Yes or no: one round of revisions instead of the seller's usual.",
    concession: "A discount for one round of revisions.",
  },
  {
    id: "portfolio",
    label: "Portfolio use",
    steps: "Yes or no: the seller may show the work publicly.",
    concession: "A discount for permission to show the work.",
  },
  {
    id: "nonRefundable",
    label: "Non-refundable payment",
    steps: "Yes or no: payment is not refundable once made.",
    concession: "A discount for payment that is not refundable.",
  },
];
