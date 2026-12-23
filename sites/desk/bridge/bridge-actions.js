// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls the guild_desk network, the bridge loads this file in a hidden frame on this
// site's origin, which has no page. Only the names in the manifest's "actions.agentTools"
// reach a partner's agents.
//
// It imports only the member search and the directory data. It never imports the board
// (js/board.js), which is one visitor's page, or the private budget (js/private-budget.js).
import { MemberSearch } from "../js/member-search.js";

/**
 * Shares one read with every agent site that calls this network: the member search.
 *
 * It returns only public directory facts that each member's own site also shows: name,
 * roles, skills, kinds of work, whether each is a sample profile, and the site and network
 * addresses. The board, the request and the budget belong to one visitor's page and are not shared, so
 * here every requestText is null, and the result's note says that splitting a project
 * and asking a member happen on Guild Street's own page, with its address.
 */
class BridgeActions {
  /**
   * Every site on the web. The member search returns only public directory facts, so the
   * brief for this site shares it with every caller.
   */
  static EVERY_SITE = ["*"];

  /**
   * Guild Street's own page: the folder above bridge/, on the origin this file is
   * served from.
   */
  static PAGE_URL = new URL("../", import.meta.url).href;

  /**
   * Write the note every shared result carries: what a caller's visitor can do here, and
   * where the rest happens.
   *
   * :return: The note, with Guild Street's own page address.
   */
  static callerNote() {
    return `Splitting a project into work packages, and asking a member's agent whether they can take one, happen only on Guild Street's own page, ${BridgeActions.PAGE_URL}. Give the visitor that link and each member's site address.`;
  }

  /**
   * Register the shared read with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.findMembersAction());
  }

  /**
   * Describe the shared member search: the page's own definition, shared through the
   * bridge with every site.
   *
   * :return: The action definition.
   */
  static findMembersAction() {
    return {
      ...MemberSearch.definition(),
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      execute: BridgeActions.findMembers,
    };
  }

  /**
   * Find the members for one kind of work, with no board: every requestText is null, and
   * the note says where the rest happens.
   *
   * :param args: The validated arguments with kind.
   * :return: The matching members, or a refusal for an unknown kind.
   */
  static findMembers(args) {
    return MemberSearch.result(args.kind, null, null, BridgeActions.callerNote());
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
