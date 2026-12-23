// Registers the arbiter site's reads with the agent runtime on its own page.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// All three are reads: the quote and the seller check (js/arbiter-actions.js, which the
// action bridge shares too) and this site's own facts. The page registers no settlement:
// on this page a visitor settles the worked example in the try-it form (js/landing.js),
// and the budget never passes through the assistant. settle_terms exists only in the
// bridge, for other sites' assistants (bridge/settle-window.js).
import { ArbiterActions } from "./js/arbiter-actions.js";

/**
 * Registers the page's reads as local-only actions for this page's agent.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of ArbiterActions.definitions()) {
      actions.register(definition);
    }
    actions.register(ArbiterActions.factsDefinition());
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
