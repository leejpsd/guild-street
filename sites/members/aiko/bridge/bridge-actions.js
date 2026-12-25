// Copied from members/template/bridge/bridge-actions.js by tools/gen-member.mjs. Edit the template, not this copy.
// The reads this member's site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, such as Guild Street's main site forming a team, the bridge loads it
// in a hidden frame on this site's origin, which has no page.
//
// All three reads return only what the member's public page shows: the profile, the
// working rules, availability and prices from the public rates. So each is shared with
// every site ("*"). Nothing here writes, and nothing reads the private terms.
import { MemberActions } from "../member-actions.js";
// What member-actions.js imports, named here too, so that the frame asks for all of it at once.
import "../member-data.js";
import "../member-rules.js";
import "../package-kinds.js";

/**
 * Shares the member's three reads with every agent site that calls this site's network.
 *
 * Each read has the same name and description as the page's own action (site-actions.js), so
 * the network's instructions fit both, and runs the same rules. The input is the same too,
 * but quote_work also takes the package's label, which the calling site's own code passes and
 * the agent does not (MemberActions.callerDefinitions()).
 */
class BridgeActions {
  /**
   * Every site on the web. The reads return only public facts.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of MemberActions.callerDefinitions()) {
      actions.register(Object.assign({}, definition, {
        availability: "bridge",
        callerOrigins: BridgeActions.EVERY_SITE,
      }));
    }
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
