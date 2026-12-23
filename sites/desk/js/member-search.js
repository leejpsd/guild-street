// The find_members action, shared by this page (site-actions.js) and by the action bridge
// that other agent sites load (bridge/bridge-actions.js). One definition keeps the name,
// description and input the same in both places, as the network's instructions expect.
// On this page each member also comes with the one sentence the board would send them if
// the visitor ticked them for this package, with any of their packages already ticked
// (js/board.js writes it), and whether their own site takes the package's size.
// The bridge has no board, so it never does: its note says where the rest happens.
// This file has no page code, so the bridge can load it.
import { Directory } from "./directory.js";
import { Packages } from "./packages.js";

/**
 * Describes and runs the member search: which members take one kind of work, matched by
 * code from the public directory.
 */
export class MemberSearch {
  /**
   * The action's name, which the model sees as website_find_members.
   */
  static NAME = "find_members";

  /**
   * The note on this page when the kind of work is not on the board, so there is no
   * request to send. The page can add the package, so the assistant offers to.
   */
  static NOT_ON_BOARD = "This kind of work is not on the board, so there is no request to send yet. Offer to add it as a package.";

  /**
   * Describe the read. The page and the bridge each add their own execute and the bridge
   * its availability: on this page each member also gets the board's request, and through
   * the bridge every result says where the rest happens. The description holds the rule
   * for asking a member's agent, so an agent that is not offered this read is not told it.
   *
   * :return: The action definition, without execute, availability or callerOrigins.
   */
  static definition() {
    return {
      name: MemberSearch.NAME,
      description: "Find the members in Guild Street's directory who take one kind of work, matched by code from their public profiles. Returns each one's name, roles, skills, kinds of work, whether they are a sample profile, site address and network URL, and requestText: the exact sentence Guild Street's page would send that member's agent if the visitor ticks them for this package, or null. With a package of that kind on the board, it also gives the package's size and each member's takesThisSize, false with a reason when their own site would refuse that size. Members' agents are asked only on Guild Street's page, after the visitor ticks members and approves; you cannot ask them. When requestText is null, pass on the reason or the result's note. Changes nothing. Call it when the visitor asks who could do a kind of work.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["kind"],
        properties: {
          kind: {
            type: "string",
            enum: Packages.ids(),
            description: "The kind of work, from a package on the board or the visitor's words.",
          },
        },
      },
    };
  }

  /**
   * Find the members for one kind of work and give each the sentence to send them.
   *
   * :param kind: A kind id.
   * :param size: The size of the board's package of that kind, or null when there is none.
   * :param sentenceFor: A function from a member's handle to the sentence the board would
   *   send them, or null when there is no board. A member whose own site would refuse
   *   that size gets null.
   * :param note: What the result says about where the rest happens, or null for none.
   * :param yours: True to list the visitor's shop too: only the board's own cards do. The
   *   assistant's read and the bridge never do (js/directory.js, Directory.yours).
   * :param added: False to leave out the members the visitor added by address (the board's
   *   default ticks). The bridge has none to list: they are kept only on the visitor's page.
   * :return: {ok: true, kind, kindLabel, members}, with size when one is given and note
   *   when one is given; or a refusal for an unknown kind.
   */
  static result(kind, size, sentenceFor, note, yours = false, added = true) {
    const found = Directory.findMembers(kind, size, {yours: yours, added: added});
    if (!found.ok) {
      return found;
    }
    const members = [];
    for (const member of found.members) {
      members.push({
        ...member,
        requestText: member.takesThisSize === false || sentenceFor === null ? null : sentenceFor(member.handle),
      });
    }
    const result = {
      ok: true,
      kind: found.kind,
      kindLabel: found.kindLabel,
    };
    if (size !== null) {
      result.size = size;
    }
    result.members = members;
    if (note !== null) {
      result.note = note;
    }
    return result;
  }
}
