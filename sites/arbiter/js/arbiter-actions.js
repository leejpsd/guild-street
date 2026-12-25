// The arbiter site's reads, for its own page's assistant (site-actions.js) and for other
// sites' assistants through the action bridge (bridge/bridge-actions.js). Each read asks
// the arbiter's API for public facts only: sellers' public prices from their own files,
// and whether a seller's folder is ready. None takes or returns a budget, a lowest price
// or any other private value, and none changes anything.
//
// This module never imports the settle form, the term sheet or the landing page's code, so
// no read can reach what a visitor types (tests/arbiter-site.test.mjs checks the imports).
import { ArbiterApi } from "./api.js";
import { ARBITER_URL, EXAMPLE_REQUEST, SAMPLE_SELLERS, SITE_URL } from "./arbiter-config.js";
import { TERMS } from "./terms.js";

/**
 * The reads' definitions and what they do.
 */
export class ArbiterActions {
  /**
   * The request format the arbiter reads.
   */
  static DEAL_FORMAT = "guild-arbiter-deal/1";

  /**
   * The input of a quote and of a settlement: sellers, items and an optional deadline.
   * There is no field for money: a budget or limit can never be passed through a tool.
   *
   * :return: The input schema.
   */
  static requestSchema() {
    return {
      type: "object",
      additionalProperties: false,
      required: ["sellers"],
      properties: {
        sellers: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          description: "One to four sellers, settled together.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["site", "items"],
            properties: {
              site: {
                type: "string",
                minLength: 8,
                maxLength: 200,
                description: "Full address of the folder that holds the seller's offer.json, from the request or a tool result.",
              },
              items: {
                type: "array",
                minItems: 1,
                maxItems: 8,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["id"],
                  properties: {
                    id: {type: "string", minLength: 1, maxLength: 40, description: "Item id from the seller's offer, or a Guild Street member's kind of work."},
                    quantity: {type: "integer", minimum: 1, maximum: 99, description: "How many. Not for a Guild Street member."},
                    size: {type: "string", minLength: 1, maxLength: 20, description: "Guild Street member only: the size of the work."},
                    label: {type: "string", minLength: 1, maxLength: 60, description: "Guild Street member only: a short label with no digit."},
                  },
                },
              },
            },
          },
        },
        deadline: {
          type: "string",
          format: "date",
          description: "Deadline as YYYY-MM-DD, only when the visitor gave one.",
        },
      },
    };
  }

  /**
   * Describe the two reads both the page and the bridge register: the quote and the seller
   * check. Each is a local-only page action here; the bridge shares the same definitions.
   *
   * :return: The action definitions.
   */
  static definitions() {
    return [
      {
        name: "quote_sellers",
        description: "Quote sellers' public prices and dates through the arbiter, worked out by code from each seller's own offer.json (or a Guild Street member's member.json). Pass each seller's folder address, the item ids with quantities, and a deadline only if the visitor gave one. There is no field for a budget. Reads nothing private and changes nothing. Returns each seller's items with public prices, the public total and the terms a buyer could offer, or why a seller cannot be settled. A settlement starts from these prices.",
        effect: "read",
        inputSchema: ArbiterActions.requestSchema(),
        execute: ArbiterActions.quote,
      },
      {
        name: "check_seller",
        description: "Check whether a seller's folder is ready for the arbiter: whether its offer.json is valid, with each problem, and whether its sealed-terms.json opens with the arbiter's key. Never returns a sealed value. Changes nothing.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["site"],
          properties: {
            site: {
              type: "string",
              minLength: 8,
              maxLength: 200,
              description: "Full address of the seller's folder.",
            },
          },
        },
        execute: ArbiterActions.check,
      },
    ];
  }

  /**
   * Describe the page's read of this site's own facts. Only the page registers it: another
   * site's assistant names its own sellers.
   *
   * :return: The action definition.
   */
  static factsDefinition() {
    return {
      name: "get_arbiter_facts",
      description: "Read this site's facts: the two sample sellers, which are made up for the demo, with their folder addresses and item ids; the worked example's request; and links to this page, the try-it form, the seal tool, the arbiter's rules and keys. Changes nothing. Call it before quoting the sample sellers, or when asked how to sell or buy through the arbiter.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      execute: ArbiterActions.facts,
    };
  }

  /**
   * Turn a quote's or a settlement's arguments into the arbiter's public request.
   *
   * :param args: {sellers, deadline}, as the input schema allows.
   * :return: {format, sellers, deadline}: each item only with the fields it was given.
   */
  static publicRequest(args) {
    return {
      format: ArbiterActions.DEAL_FORMAT,
      sellers: args.sellers.map((seller) => ({
        site: seller.site,
        items: seller.items.map((item) => {
          const own = {id: item.id};
          for (const key of ["quantity", "size", "label"]) {
            if (item[key] !== undefined) {
              own[key] = item[key];
            }
          }
          return own;
        }),
      })),
      deadline: args.deadline === undefined ? null : args.deadline,
    };
  }

  /**
   * Quote a request at the sellers' public prices.
   *
   * :param args: {sellers, deadline}.
   * :return: The quote for the model (quoteSummary), or {ok: false, reason}.
   */
  static async quote(args) {
    const answer = await ArbiterApi.quote(ArbiterActions.publicRequest(args));
    if (answer.status !== 200 || !answer.body) {
      return {ok: false, reason: ArbiterApi.problem(answer)};
    }
    return ArbiterActions.quoteSummary(answer.body);
  }

  /**
   * Keep what an assistant needs from the arbiter's quote: amounts as the arbiter wrote
   * them, never worked out here.
   *
   * :param body: The answer of POST /quote.
   * :return: {ok, currency, deadline, terms, sellers, problems, publicTotal, note}.
   */
  static quoteSummary(body) {
    return {
      ok: body.ok,
      currency: body.currency,
      deadline: body.deadline,
      terms: body.terms.map((id) => ({id: id, label: TERMS.find((term) => term.id === id).label})),
      sellers: body.sellers.map(ArbiterActions.sellerSummary),
      problems: body.problems.map((problem) => problem.message),
      publicTotal: body.publicTotal ? body.publicTotal.display : null,
      note: body.note,
    };
  }

  /**
   * Keep what an assistant needs from one seller's quote.
   *
   * :param seller: One entry of the quote's sellers.
   * :return: The seller's site, name, items and public price, or why it cannot be settled.
   */
  static sellerSummary(seller) {
    if (!seller.ok) {
      return {site: seller.site, ok: false, problem: seller.error.message};
    }
    const own = {
      site: seller.site,
      ok: true,
      kind: seller.kind,
      name: seller.name,
      sample: seller.sample,
      terms: seller.terms,
    };
    if (seller.kind === "offer") {
      own.items = seller.items.map((item) => ({
        id: item.id,
        label: item.label,
        quantity: item.quantity,
        unitPrice: item.unitPrice.display,
        publicPrice: item.publicQuote.display,
        readyBy: item.readyBy === null ? null : item.readyBy.display,
        readyByDeadline: item.readyByDeadline,
      }));
    } else if (seller.packages) {
      own.items = seller.packages.map((item) => ({
        id: item.packageId,
        size: item.size,
        publicPrice: item.publicQuote.display,
        earliestFinish: item.earliestFinish.display,
        readyByDeadline: item.readyByDeadline,
        ...(item.conditions ? {conditions: item.conditions} : {}),
      }));
    } else {
      own.items = null;
    }
    own.publicPrice = seller.publicQuote ? seller.publicQuote.display : null;
    return own;
  }

  /**
   * Check a seller's folder.
   *
   * :param args: {site}.
   * :return: The arbiter's answer with ok true, or {ok: false, reason}.
   */
  static async check(args) {
    const answer = await ArbiterApi.checkSeller(args.site);
    if (answer.status !== 200 || !answer.body) {
      return {ok: false, reason: ArbiterApi.problem(answer)};
    }
    return Object.assign({ok: true}, answer.body);
  }

  /**
   * Read this site's own facts, from js/arbiter-config.js.
   *
   * :return: The sample sellers, the worked example and the site's links.
   */
  static facts() {
    return {
      about: "The Guild Street Arbiter settles one price and set of terms between a buyer and one to four sellers, by code, from each seller's own published offer and sealed lowest terms. The buyer types their limits in the arbiter's own form; no model sees them.",
      sampleSellers: SAMPLE_SELLERS.map((seller) => ({
        name: seller.name,
        sample: seller.sample,
        site: seller.site,
        currency: seller.currency,
        items: seller.items.map((item) => ({id: item.id, label: item.label, mostPerDeal: item.maxQuantity})),
      })),
      sampleNote: "Both sample sellers are made up for the demo: their offers, prices and sealed limits are not real.",
      workedExample: EXAMPLE_REQUEST,
      links: {
        page: SITE_URL,
        tryIt: `${SITE_URL}#try`,
        developers: `${SITE_URL}developers.html`,
        sealTool: `${SITE_URL}seal.html`,
        buyerExample: `${SITE_URL}examples/buyer.html`,
        rules: `${ARBITER_URL}rules`,
        keys: `${ARBITER_URL}keys`,
      },
      settleOnThisPage: "On this page, the try-it form settles the worked example: the visitor types a budget there. Another site settles through its own assistant, which opens the arbiter's window, or through its page code.",
    };
  }
}
