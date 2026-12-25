// Copied from members/template/member-actions.js by tools/gen-member.mjs. Edit the template, not this copy.
// The three reads a member's agent uses: the profile, availability and a quote.
// site-actions.js registers them for the member's own page, and bridge/bridge-actions.js
// shares them with every other agent site. Both get the same names, descriptions and
// answers, and the same inputs but one: a quote shared with another site also takes the
// package's label, for that site's own code (docs/08-member-reply-protocol.md, sections 2
// and 4). The member's agent never gives a label, so no quote tells it whether a working
// rule rules the work out: it reads the rules and judges. This module reads no page, so the
// bridge frame, which has none, can load it.
import { MEMBER } from "./member-data.js";
import { MemberRules } from "./member-rules.js";

/**
 * Describes the member's reads as actions the agent can call.
 *
 * Each action only wraps a function of member-rules.js, the module the page's own quote
 * form uses. None of them changes anything.
 */
export class MemberActions {
  /**
   * The member's page: the folder that holds this module.
   */
  static PAGE = new URL("./", import.meta.url).href;

  /**
   * The longest label quote_work takes: a caller's label, such as one from Guild Street's
   * board (at most 40 characters), with room to spare.
   */
  static MAX_LABEL = 120;

  /**
   * The names of the actions, in the order they are registered.
   */
  static NAMES = ["get_profile", "get_availability", "quote_work"];

  /**
   * What a quote's nextStart is for, said beside it for the agent that reads the quote.
   */
  static NEXT_START_USE = "only the notBefore of another package that follows this one; this work itself starts on start";

  /**
   * Describe every action, as this member's agent gets them. Descriptions that give today's
   * date work it out now, so call this when the actions are registered.
   *
   * :return: The action definitions, each with its execute function.
   */
  static definitions() {
    return [
      MemberActions.profileAction(),
      MemberActions.availabilityAction(),
      MemberActions.quoteAction(),
    ];
  }

  /**
   * Describe every action as the bridge shares them with other sites: the same, but
   * quote_work also takes the package's label. A calling site's own code passes it when it
   * reads the figures itself, and the member's labelRules, a floor kept in code, then refuse
   * the work they name.
   *
   * :return: The action definitions, each with its execute function.
   */
  static callerDefinitions() {
    return MemberActions.definitions().map((definition) => (definition.name === "quote_work" ? MemberActions.withLabel(definition) : definition));
  }

  /**
   * Add the label to a quote's input. Its description speaks to an agent too: a site that
   * runs this member's agent on the runtime as published offers it this same input.
   *
   * :param definition: quoteAction()'s definition.
   * :return: A copy whose input also takes label.
   */
  static withLabel(definition) {
    return Object.assign({}, definition, {
      inputSchema: Object.assign({}, definition.inputSchema, {
        properties: Object.assign({}, definition.inputSchema.properties, {
          label: {
            type: "string",
            minLength: 1,
            maxLength: MemberActions.MAX_LABEL,
            description: "For a calling site's own code only. An agent always leaves it out, and reads the label itself.",
          },
        }),
      }),
    });
  }

  /**
   * Describe a whole number of hours.
   *
   * :param description: What the hours are for.
   * :return: The schema.
   */
  static hoursField(description) {
    return {
      type: "integer",
      minimum: 1,
      maximum: MemberRules.MAX_HOURS,
      description: description,
    };
  }

  /**
   * Describe the read of the public profile.
   *
   * :return: The action definition.
   */
  static profileAction() {
    const name = MemberRules.shortName(MEMBER);
    return {
      name: "get_profile",
      description: `Read ${name}'s public profile: roles, skills, languages, public rate and rush surcharge, minimum hours, the kinds of work ${name} takes (packages with ${name}'s own hours for each size and startsAfter, the kinds of work each one starts after), ${name}'s working rules as ${name} wrote them, portfolio items (with a link only when ${name} gave one), this page's address and today's date. Changes nothing. Call it in your first reply in each turn that needs it, together with any other read.`,
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: MemberActions.readProfile,
    };
  }

  /**
   * Read the public profile.
   *
   * :return: The profile.
   */
  static readProfile() {
    return MemberRules.profile(MEMBER, MemberActions.PAGE);
  }

  /**
   * Describe the read of when the member can start and finish.
   *
   * :return: The action definition.
   */
  static availabilityAction() {
    const name = MemberRules.shortName(MEMBER);
    return {
      name: "get_availability",
      description: `Read when ${name} can start, the hours a week and the working days. With hours, also the working days needed and the earliest finish date. Changes nothing. Call it in the same reply as any other read.`,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          hours: MemberActions.hoursField("Hours of work, to get the earliest finish date. Leave out to ask only when work can start."),
        },
      },
      execute: MemberActions.readAvailability,
    };
  }

  /**
   * Read when the member can start and finish.
   *
   * :param args: The validated arguments, with hours or none.
   * :return: The availability.
   */
  static readAvailability(args) {
    return MemberRules.availability(MEMBER, args);
  }

  /**
   * Describe the quote, as the member's agent gets it: with no label, so a quote never says
   * whether a working rule rules the work out. The deadline's description lists ready-made
   * dates from today, so the model takes a date instead of working one out, without reading
   * the profile first.
   *
   * :return: The action definition.
   */
  static quoteAction() {
    const name = MemberRules.shortName(MEMBER);
    const ids = [];
    for (const item of MEMBER.packages) {
      ids.push(item.id);
    }
    return {
      name: "quote_work",
      description: `Price a piece of work with ${name}'s public rate: by size, with ${name}'s own hours for that kind and size, or by hours. Give packageId and either size or hours (not both). Returns the hours used and where they came from, the working days needed, the earliest finish date, whether the rush surcharge applies, and the price. With a deadline, also whether it can be done in time and, if not, why not; the price is then for finishing on the earliest finish date. Refuses work below the minimum hours, with a reason. It does not check ${name}'s working rules: apply them yourself. For work that follows another package from the same quote request, give notBefore: the nextStart of the previous quote, the day after it ends. This work begins on start, never on nextStart. Changes nothing. Call it in the same reply as website_get_profile.`,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["packageId"],
        properties: {
          packageId: {
            type: "string",
            enum: ids,
            description: "The kind of work: a package id from website_get_profile.",
          },
          size: {
            type: "string",
            enum: MemberRules.SIZES,
            description: `The size from the request. ${name}'s own hours for it are used. Leave out when you give hours.`,
          },
          hours: MemberActions.hoursField("Hours of work, only when the request gives hours and no size."),
          deadline: {
            type: "string",
            format: "date",
            description: `The due date, YYYY-MM-DD, from the request or from these dates in ${name}'s time zone: ${MemberRules.dateChoicesText(MEMBER)}. Never work out a date. Leave out when there is no deadline: the quote then gives the earliest finish.`,
          },
          notBefore: {
            type: "string",
            format: "date",
            description: `Only for a package that follows another one in the same request: the nextStart date from the previous package's quote. The work then cannot start before it. Never work out a date. Leave out for the first package.`,
          },
        },
      },
      execute: MemberActions.quoteWork,
    };
  }

  /**
   * Price a piece of work.
   *
   * :param args: The validated arguments: packageId, size or hours, any deadline and
   *   notBefore, and from a calling site's code (callerDefinitions()) any label.
   * :return: The quote, or {ok: false, reason, field}, with rule when one of the member's
   *   labelRules, or the language they work in, rules out the label. nextStart is {date, use} here:
   *   an agent states a date by its display, and gave this one as the work's own start, a day
   *   after its end. A caller that chains packages reads its date, as ever.
   */
  static quoteWork(args) {
    const quote = MemberRules.quote(MEMBER, args);
    return quote.ok ? {...quote, nextStart: {date: quote.nextStart.date, use: MemberActions.NEXT_START_USE}} : quote;
  }
}
