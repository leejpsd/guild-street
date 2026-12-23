// The arbiter's HTTP API, as the pages call it: POST /quote, POST /deal and POST
// /check-seller. The API answers every origin (Access-Control-Allow-Origin: *) and uses no
// cookies, so these calls send no credentials.
//
// When the arbiter's server serves this site itself (one origin, as in production), the
// pages call the API on the origin they were loaded from, by path: the same calls work at
// the public address and at any other name the server answers to, such as the host's own
// address before the domain points at it. Otherwise (the site on its own origin, as in
// local development on port 8091) they call ARBITER_URL.
import { ARBITER_URL, SITE_URL } from "./arbiter-config.js";

/**
 * Sends requests to the arbiter's API and reads its JSON answers.
 */
export class ArbiterApi {
  /**
   * Work out where the pages send their requests.
   *
   * :param configured: The API's address from js/arbiter-config.js.
   * :param site: This site's address from js/arbiter-config.js.
   * :param here: The page's location, or undefined outside a browser.
   * :return: The API's base URL: the page's own origin and the API's path when the API
   *   serves this site (the build puts both on one origin, or the page was loaded from
   *   the API's origin), and the configured address otherwise.
   */
  static pickBase(configured, site, here) {
    const api = new URL(configured);
    if (!here || !["http:", "https:"].includes(here.protocol)) {
      return configured;
    }
    const oneOrigin = new URL(site).origin === api.origin;
    if (oneOrigin || here.origin === api.origin) {
      return new URL(api.pathname, here.origin).href;
    }
    return configured;
  }

  /**
   * The API's address: see pickBase(). Tests point it at their own stand-in.
   */
  static base = ArbiterApi.pickBase(ARBITER_URL, SITE_URL, globalThis.location);

  /**
   * POST a JSON body to one of the API's routes.
   *
   * :param route: The route without its leading "/", such as "quote".
   * :param body: The body, sent as JSON.
   * :return: {status, body}: the HTTP status and the parsed answer. A request that never
   *   got an answer has status 0 and a body of null; an answer that is not JSON has a body
   *   of null.
   */
  static async post(route, body) {
    let response;
    try {
      response = await fetch(new URL(route, ArbiterApi.base).href, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body),
        credentials: "omit",
      });
    } catch (error) {
      return {status: 0, body: null};
    }
    let parsed = null;
    try {
      parsed = await response.json();
    } catch (error) {
      parsed = null;
    }
    return {status: response.status, body: parsed};
  }

  /**
   * Quote a public request: the sellers' public prices and dates. No budget is sent.
   *
   * :param request: {format, sellers, deadline}.
   * :return: {status, body}.
   */
  static quote(request) {
    return ArbiterApi.post("quote", request);
  }

  /**
   * Settle a deal: the public request with the visitor's private mandate.
   *
   * :param request: {format, sellers, deadline, nonce, mandate} and an optional "via".
   * :return: {status, body}: 200 with a signed receipt, or an error.
   */
  static deal(request) {
    return ArbiterApi.post("deal", request);
  }

  /**
   * Check a seller's folder.
   *
   * :param site: The folder's address.
   * :return: {status, body}.
   */
  static checkSeller(site) {
    return ArbiterApi.post("check-seller", {site: site});
  }

  /**
   * Say what went wrong with an answer that is not a 200, in words for a visitor.
   *
   * :param answer: {status, body} from post().
   * :return: The arbiter's own message, or a sentence for no answer at all.
   */
  static problem(answer) {
    if (answer.status === 0) {
      return `The arbiter at ${ArbiterApi.base} could not be reached. Nothing was settled.`;
    }
    const error = answer.body && answer.body.error;
    if (error && typeof error.message === "string") {
      return error.message;
    }
    return `The arbiter answered with HTTP ${answer.status} and no message.`;
  }
}
