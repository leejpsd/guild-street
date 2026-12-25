// Registers the Guild Street desk's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, the page object js/board.js exports, or the
// directory search in js/member-search.js, so the assistant and the page's own buttons
// share one set of rules. This module imports js/board.js by the same URL index.html
// loads it from, so both use the same page state.
//
// No action takes or returns a number a model made up: packages have a kind and a size,
// not hours; dates come from the board's ready-made dates or the visitor; the sentence to
// a member's agent is written by code (js/request-text.js); and every price and date in
// an answer or a team option comes from a member's own site, through code.
//
// No action asks a member's agent: only the visitor's Ask button on the page does.
//
// PRIVATE: nothing here imports js/private-budget.js or js/settle-step.js, so no action
// can return the client's budget cap (tests/private-budget.test.mjs checks this).
import { App } from "./js/board.js";
import { AskedWork } from "./js/asked-work.js";
import { MemberSearch } from "./js/member-search.js";
import { Packages } from "./js/packages.js";

/**
 * Describes the desk's operations as actions the agents can call.
 *
 * The runtime checks arguments against inputSchema before execute runs. All five
 * actions run at once: two only read, and the three writes change fields, packages and
 * the chosen team, which the visitor can edit, remove or choose again on the page.
 * Operations refuse bad input by returning {ok: false, reason, field} and change nothing
 * then.
 */
class SiteActions {
  /**
   * The longest request text the schema lets through. Looser than the page's own limit
   * (App.MAX_REQUEST), so the visitor gets the site's message instead of a schema error.
   */
  static MAX_REQUEST_SCHEMA = 1000;

  /**
   * The longest label the schema lets through. Looser than the page's own limit
   * (Packages.MAX_LABEL), so the visitor gets the site's message, which says what to
   * change, instead of a schema error.
   */
  static MAX_LABEL_SCHEMA = 100;

  /**
   * The most packages the schema lets through. Looser than the board's own limit
   * (Packages.MAX_PACKAGES), so a splitter that lists one kind too many gets the site's
   * refusal, which says to record four now and name the part left out, instead of a schema
   * error it can only take to the visitor as a question.
   */
  static MAX_PACKAGES_SCHEMA = 8;

  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readBoardAction());
    actions.register(SiteActions.setRequestAction());
    actions.register(SiteActions.setWorkPackagesAction());
    actions.register(SiteActions.findMembersAction());
    actions.register(SiteActions.chooseTeamAction());
  }

  /**
   * Describe the read action that returns the board.
   *
   * :return: The action definition.
   */
  static readBoardAction() {
    return {
      name: "get_board_state",
      description: "Read the board on this page: today's date; ready-made dates (today and in one to four weeks, each as YYYY-MM-DD with its weekday); the client's request and deadline (with days left; deadlineNote says how it was read or what to ask); the work packages (kind, size, label, the package each follows, and Guild Street's typical range of hours, a reference and never a quote); notOnBoard, work asked for without a package, and why; summary, the board in one line; the members found for each package, with the exact sentence the page would send each if ticked for it or why their site would refuse that size; toAsk, the members the visitor ticked, each with only the packages ticked for them and the exact sentence; and round, the latest members asked: each answer's verdict, what their agent took and declined, its condition, the owner's rule it quoted, figures from the member's own site, and why an answer was left out; then the team options with ids, labels, price, finish date, days past the deadline, who does what, what each package waits for and why (your board, the member's own site, or the same member's previous package), the packages a team leaves out because nobody took them (notCovered), and the chosen one. Every figure there comes from members' sites through code. Never contains the client's private budget. Call it before answering about the request, packages, members, answers or teams, and again in each turn that needs it: the page changes.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readBoard,
    };
  }

  /**
   * Return a fresh copy of the board.
   *
   * :return: The board as plain JSON data.
   */
  static readBoard() {
    return App.page.getState();
  }

  /**
   * Describe the write that records the client's request and deadline on the board.
   *
   * :return: The action definition.
   */
  static setRequestAction() {
    return {
      name: "set_request",
      description: "Record the client's request and deadline in the request fields on this page. Call it only when the visitor asks for work, or gives or changes a deadline, in the chat. When they describe a project, call website_get_board_state first for its dates; then, in one reply, call this and ask scoper to split the project, in the visitor's words. Give deadline only as a ready-made date from the board or a full date the visitor gave; the site reads any other wording from their messages itself: never work one out. Leave out what the visitor did not give. Give the request in the visitor's own words, unchanged (trim only): the site refuses wording that is not in their messages. Returns the request, the deadline with days left, the new version and any note on the deadline to pass on, or ok false with a reason. The visitor can edit both fields on the page.",
      // "write" runs at once. The visitor can edit both fields on the page.
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          request: {
            type: "string",
            maxLength: SiteActions.MAX_REQUEST_SCHEMA,
            description: "The client's request exactly as they wrote it, trimmed only. Leave out to keep the board's request.",
          },
          deadline: {
            type: "string",
            maxLength: 10,
            description: "YYYY-MM-DD, from the board's dates or a full date the visitor gave. Leave out otherwise.",
          },
        },
      },
      execute: SiteActions.setRequest,
    };
  }

  /**
   * Record the request and deadline through the page's own operation.
   *
   * :param args: The validated arguments with request, deadline or both.
   * :return: The request, deadline and version, or a refusal.
   */
  static setRequest(args) {
    return App.page.recordVisitorRequest(args);
  }

  /**
   * Describe the write that records the work packages on the board.
   *
   * :return: The action definition.
   */
  static setWorkPackagesAction() {
    return {
      name: "set_work_packages",
      description: "Call it only when the visitor asks to split a project into work packages or to change them. Replaces all packages on the board with this list, at most one per kind: two pieces of one kind are one package whose label names both; send the whole list in one call. To change packages already on the board, call website_get_board_state first. Give each package a kind and a size, never hours: each member quotes from their own hours for the size. The site checks the whole list before changing anything, and refuses it with what to change: a page or site to build needs design, frontend and copy unless the visitor said one is already done (in the request or in the chat). A full list of four may lack one: a note names it. Name work the visitor asked for that has no package here in leftOut: the page tells the visitor why. Returns the packages, each with Guild Street's typical range of hours (a reference, not a quote), the new version and summary, the board in one line, or ok false with a reason. Members found for kinds no longer listed are cleared. The visitor can edit or remove packages on the page.",
      // "write" runs at once. The visitor can edit or remove each package on the page.
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["packages"],
        properties: {
          packages: {
            type: "array",
            maxItems: SiteActions.MAX_PACKAGES_SCHEMA,
            description: "One to four packages for a new project. An empty list clears the board.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["kind", "size", "label"],
              properties: {
                kind: {
                  type: "string",
                  enum: Packages.ids(),
                  description: `Kind of work: ${Packages.kindsHelp()}.`,
                },
                size: {
                  type: "string",
                  enum: Packages.sizeIds(),
                  description: `How much of that kind the project needs: ${Packages.sizesHelp()}.`,
                },
                label: {
                  type: "string",
                  maxLength: SiteActions.MAX_LABEL_SCHEMA,
                  description: `A short label for this project's package, such as "Landing page design": at most ${Packages.MAX_LABEL} characters and ${Packages.MAX_LABEL_WORDS} words, with no digits, money words, names or emails. Members see it.`,
                },
                follows: {
                  type: "string",
                  enum: Packages.ids(),
                  description: "Only if it must wait: the kind of another package in this list that finishes first.",
                },
              },
            },
          },
          leftOut: {
            type: "array",
            maxItems: SiteActions.MAX_PACKAGES_SCHEMA,
            description: "Work the visitor asked for that this list leaves out, if any.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["words", "kind"],
              properties: {
                words: {
                  type: "string",
                  maxLength: SiteActions.MAX_REQUEST_SCHEMA,
                  description: "The visitor's own words for it, such as \"a 30-second video for the opening\".",
                },
                kind: {
                  type: "string",
                  enum: [...Packages.ids(), AskedWork.OTHER],
                  description: `Its kind, or "${AskedWork.OTHER}" for none of these.`,
                },
              },
            },
          },
        },
      },
      execute: SiteActions.setWorkPackages,
    };
  }

  /**
   * Record the packages through the page's own operation.
   *
   * :param args: The validated arguments with packages and, optionally, leftOut.
   * :return: The new packages, version and summary, or a refusal.
   */
  static setWorkPackages(args) {
    return App.page.recordWorkPackages(args.packages, args.leftOut);
  }

  /**
   * Describe the directory search. The bridge shares the same name, description and
   * input with other sites; on this page each member also gets the board's request.
   *
   * :return: The action definition.
   */
  static findMembersAction() {
    return {
      ...MemberSearch.definition(),
      execute: SiteActions.findMembers,
    };
  }

  /**
   * Find the members for one kind of work, with the sentence the desk would send them.
   *
   * :param args: The validated arguments with kind.
   * :return: The matching members, or a refusal.
   */
  static findMembers(args) {
    return App.page.findMembers(args.kind);
  }

  /**
   * Describe the write that chooses one of the latest round's team options.
   *
   * :return: The action definition.
   */
  static chooseTeamAction() {
    return {
      name: "choose_team_option",
      description: "Mark one of the team options on the board as the client's choice, for settling terms later. Call it only when the visitor asks to choose a team. Give the option's id from the board's round. It hires, pays and contacts no one. Returns the chosen option, or ok false with a reason. The visitor can choose another on the page.",
      // "write" runs at once. The visitor can choose another option on the page.
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["option"],
        properties: {
          option: {
            type: "string",
            maxLength: 20,
            description: "The option's id, from the board's team options.",
          },
        },
      },
      execute: SiteActions.chooseTeam,
    };
  }

  /**
   * Choose a team option through the page's own operation.
   *
   * :param args: The validated arguments with option.
   * :return: The chosen option, or a refusal.
   */
  static chooseTeam(args) {
    return App.page.chooseTeamOption(args.option);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
