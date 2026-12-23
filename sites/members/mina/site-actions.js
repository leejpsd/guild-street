// Copied from members/template/site-actions.js by tools/gen-member.mjs. Edit the template, not this copy.
// Registers this member's reads with the agent runtime on the member's own page.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// The reads and their rules live in member-actions.js and member-rules.js, which the
// page's quote form and the action bridge use too. The agent's quote_work takes no label
// (member-actions.js, definitions()).
import { MemberActions } from "./member-actions.js";

/**
 * Registers the member's three reads as local-only actions for this page's agent.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of MemberActions.definitions()) {
      actions.register(definition);
    }
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
