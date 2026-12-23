// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls the arbiter's network, the bridge loads it in a hidden frame on this site's
// origin, which has no page; a write opens it in a window of its own.
//
// - quote_sellers and check_seller: reads of public facts only (sellers' public prices
//   from their own files, whether a seller's folder is ready), shared with every site
//   ("*"), as references/linking.md allows for reads that show only public facts.
// - settle_terms: the write that opens the arbiter's settle window
//   (bridge/settle-window.js), shared only with the registered sites in
//   registered-origins.json, read each time the bridge loads (js/registered-origins.js).
//   Never "*".
import { ArbiterActions } from "../js/arbiter-actions.js";
import { RegisteredOrigins } from "../js/registered-origins.js";
import { SettleWindow } from "./settle-window.js";

/**
 * Shares the arbiter's two reads with every site and its settle window with registered
 * sites.
 */
class BridgeActions {
  /**
   * Every site on the web. The reads return only public facts.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads, then read the registered sites and register the window.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static async registerActions(actions) {
    for (const definition of ArbiterActions.definitions()) {
      actions.register(Object.assign({}, definition, {
        availability: "bridge",
        callerOrigins: BridgeActions.EVERY_SITE,
      }));
    }
    actions.register(SettleWindow.definition(await RegisteredOrigins.load()));
  }
}

// The bridge calls the module's registerActions export, and waits for it.
export const registerActions = BridgeActions.registerActions;
