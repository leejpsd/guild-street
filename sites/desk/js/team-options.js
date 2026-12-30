// Team options from the members whose answers stand. Code works out every one of them; no
// model does, and nothing here is a score: each figure is a member site's quote or a sum
// or latest date of those quotes, which a visitor can check on the members' own sites.
//
// - A combination gives every package someone took to one member who took it. One member
//   may take several packages. A package nobody took is left out of every combination,
//   which says so (notCovered); with no package taken there is no combination.
// - Its price is the sum of the members' quotes, in one currency.
// - Its dates come from TeamSchedule.plan in js/team-schedule.js, a generated copy of the
//   arbiter's own scheduler, so the board and the signed receipt date a team with the
//   same code (docs/08-member-reply-protocol.md, section 6). A package waits for the one
//   it follows on the board, for each kind its member's own site says that package starts
//   after (startsAfter, from get_profile, when that kind is in the job), and for the same
//   member's previous package. Each package is quoted by its member's own site with
//   notBefore set to the latest nextStart of what it waits for. A team that waits in a
//   loop, waits for a package nobody took, or that a site will not quote cannot be dated:
//   it becomes a problem line, not an option.
// - Its finish date is the latest finish of its packages.
// - A combination is unbeaten when no other is both no dearer and no later, and better on
//   one of the two. The three labels go to unbeaten combinations.
// - A combination that finishes after the deadline is kept, with its real finish date and
//   the days past the deadline: it needs a later deadline, which the client may or may
//   not give (docs/08-member-reply-protocol.md, section 3).
// - A combination with the visitor's shop (T28 part C; a member marked yours) is worked out
//   the same way and marked withYours. Tally House cannot settle it (the shop is asked in
//   this browser, at no site it could read terms from), so it is compared only with others like it: it never counts as beating
//   a team that can be settled, and never hides one. Its labels are its own pool's
//   (yoursLabels). unbeatenOverall compares every team, for the chart of every team.
// - A package only the visitor's shop took (yoursOnly) puts the shop in every team, so nothing
//   could be settled, though the street's members take the rest. The teams of members with
//   their own sites are then worked out too, without that package: it is in their notCovered,
//   as one nobody took is. A team is never said to beat one that covers more packages.
// Pure: no DOM and no network; quotes come from the function the caller gives.
import { Figures } from "./figures.js";
import { Languages } from "./languages.js";
import { Packages } from "./packages.js";
import { TeamSchedule } from "./team-schedule.js";

/**
 * Works out every team from the answers and picks Cheapest, Fastest and Fewest conditions.
 */
export class TeamOptions {
  /**
   * The three labels, by key, in the order the board shows them.
   */
  static LABELS = {
    cheapest: "Cheapest",
    fastest: "Fastest",
    fewestConditions: "Fewest conditions",
  };

  /**
   * The marker shape that ties each label to its point on the chart.
   */
  static MARKERS = {
    cheapest: "circle",
    fastest: "triangle",
    fewestConditions: "diamond",
  };

  /**
   * List every way to give each package to one member who took it.
   *
   * :param order: The packages, each taken by at least one member.
   * :param takers: A map of kind to the handles of members who took it.
   * :return: Each assignment as a list of handles, aligned with order.
   */
  static assignments(order, takers) {
    const lists = order.map((item) => takers.get(item.kind));
    const found = [];
    const pick = (index, chosen) => {
      if (index === lists.length) {
        found.push([...chosen]);
        return;
      }
      for (const handle of lists[index]) {
        chosen.push(handle);
        pick(index + 1, chosen);
        chosen.pop();
      }
    };
    pick(0, []);
    return found;
  }

  /**
   * Read one quote_work result from a member's site into the figures team options use.
   *
   * :param result: The result the member's site returned, or a refusal.
   * :return: {ok: true, cents, currency, hours, start, finish, nextStart, feasible, rush,
   *   rushSurchargePct}, or {ok: false, reason}, with rule when the site refused by one
   *   of the member's working rules. nextStart is the site's own, or the day after the
   *   finish. With language when the site names the one language the words come out in, and
   *   this page knows it by name (js/languages.js).
   */
  static readQuote(result) {
    if (!result || typeof result !== "object") {
      return {ok: false, reason: "The site gave no quote."};
    }
    if (result.ok !== true) {
      const refusal = {ok: false, reason: typeof result.reason === "string" ? result.reason.slice(0, 300) : "The site refused to quote."};
      // A refusal by one of the member's working rules carries the rule as written.
      if (typeof result.rule === "string" && result.rule.length <= 200) {
        refusal.rule = result.rule;
      }
      return refusal;
    }
    const start = result.start && result.start.date;
    const finish = result.earliestFinish && result.earliestFinish.date;
    const fine = typeof result.price === "number" && result.price >= 0 && Number.isFinite(result.price)
      && typeof result.currency === "string" && /^[A-Z]{3}$/.test(result.currency)
      && typeof result.hours === "number" && Figures.isDate(start) && Figures.isDate(finish)
      && typeof result.feasible === "boolean";
    if (!fine) {
      return {ok: false, reason: "The site's quote is missing a price, hours or dates."};
    }
    const next = result.nextStart && result.nextStart.date;
    const [language, ...more] = typeof result.language === "string" ? Languages.named(result.language) : [];
    return {
      ok: true,
      cents: Figures.cents(result.price),
      currency: result.currency,
      hours: result.hours,
      start: start,
      finish: finish,
      nextStart: Figures.isDate(next) && next > finish ? next : Figures.addDays(finish, 1),
      feasible: result.feasible,
      rush: result.rush === true,
      rushSurchargePct: typeof result.rushSurchargePct === "number" ? result.rushSurchargePct : 0,
      ...(language && !more.length ? {language: language} : {}),
    };
  }

  /**
   * Work out every team, mark the unbeaten ones and give the three labels.
   *
   * :param input: {packages, members, quote, deadline}: the board's packages in board
   *   order (kind, size, label, follows); the members whose answers stand, each {handle,
   *   name, takes, condition, startsAfter, yours, wordsIn}, where startsAfter is a Map (or an object) from
   *   kind to the kinds that member's package of that kind starts after, from their site,
   *   or absent for none, and wordsIn a Map from kind to {label, rule, condition} for a package
   *   taken under a rule of the member's that its label leaves open (MemberRound.wordsIn()), or
   *   absent; an async quote(handle, item, notBefore) that returns
   *   readQuote()'s form; and the board's deadline as YYYY-MM-DD, or "".
   * :return: {uncovered, yoursOnly, combinations, labels, yoursLabels, options, problems,
   *   noneOnTime}: the packages nobody took, each {kind, label}; those only the visitor's shop
   *   took; every combination of the packages that were taken, and of those without yoursOnly, sorted by price, with its id, unbeaten flags, withYours, labels and
   *   notCovered; the id for each label among teams that can be settled, and among teams
   *   with the visitor's shop; the labelled combinations, once each, in label order, those
   *   that can be settled first; what could not be dated or priced; and whether no
   *   combination meets the deadline.
   */
  static async compute(input) {
    const takers = new Map();
    for (const item of input.packages) {
      takers.set(item.kind, []);
    }
    const byHandle = new Map();
    for (const member of input.members) {
      byHandle.set(member.handle, member);
      for (const kind of member.takes) {
        if (takers.has(kind)) {
          takers.get(kind).push(member.handle);
        }
      }
    }
    const result = {
      uncovered: [],
      yoursOnly: [],
      combinations: [],
      labels: {},
      yoursLabels: {},
      options: [],
      problems: [],
      noneOnTime: false,
    };
    for (const item of input.packages) {
      if (takers.get(item.kind).length === 0) {
        result.uncovered.push({kind: item.kind, label: item.label});
      }
    }
    const covered = input.packages.filter((item) => takers.get(item.kind).length > 0);
    if (covered.length === 0) {
      return result;
    }
    const problems = new Set();
    for (const assignment of TeamOptions.assignments(covered, takers)) {
      const combination = await TeamOptions.schedule(input, covered, assignment, byHandle, result.uncovered);
      if (combination.problem) {
        problems.add(combination.problem);
      } else {
        result.combinations.push(combination);
      }
    }
    // A package only the shop took: the members' teams that leave it out. One of theirs that
    // waits for it cannot be dated, which is no news: the shop's team has it.
    const own = (handle) => byHandle.get(handle).yours !== true;
    const rest = covered.filter((item) => takers.get(item.kind).some(own));
    result.yoursOnly = covered.filter((item) => !rest.includes(item)).map((item) => ({kind: item.kind, label: item.label}));
    if (result.yoursOnly.length && rest.length) {
      const left = input.packages.filter((item) => !rest.includes(item)).map((item) => ({kind: item.kind, label: item.label}));
      const members = new Map([...takers].map(([kind, handles]) => [kind, handles.filter(own)]));
      for (const assignment of TeamOptions.assignments(rest, members)) {
        const combination = await TeamOptions.schedule(input, rest, assignment, byHandle, left);
        if (!combination.problem) {
          result.combinations.push(combination);
        }
      }
    }
    TeamOptions.oneCurrency(result, problems);
    result.problems = [...problems];
    TeamOptions.rank(result, input.deadline);
    return result;
  }

  /**
   * The kinds one member's package of one kind starts after, from their own site.
   *
   * :param member: The member, with startsAfter as a Map or an object, or none.
   * :param kind: The package's kind.
   * :return: The kinds, possibly empty.
   */
  static startsAfterOf(member, kind) {
    const rules = member && member.startsAfter;
    if (!rules) {
      return [];
    }
    const kinds = rules instanceof Map ? rules.get(kind) : (Object.hasOwn(rules, kind) ? rules[kind] : undefined);
    return Array.isArray(kinds) ? kinds : [];
  }

  /**
   * Keep only combinations priced in one currency, so prices can be compared: the one most
   * combinations use (on a tie, the first in alphabetical order). Say which were left out.
   *
   * :param result: The result of compute(), with its combinations; changed in place.
   * :param problems: The set of problem texts; one is added when any are left out.
   */
  static oneCurrency(result, problems) {
    const counts = new Map();
    for (const combination of result.combinations) {
      counts.set(combination.currency, (counts.get(combination.currency) || 0) + 1);
    }
    if (counts.size < 2) {
      return;
    }
    const kept = [...counts.entries()].sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))[0][0];
    const others = [...counts.keys()].filter((currency) => currency !== kept).sort();
    result.combinations = result.combinations.filter((combination) => combination.currency === kept);
    problems.add(`Teams priced in ${others.join(", ")} are left out: only teams in ${kept} can be compared on price.`);
  }

  /**
   * Date and price one assignment with the shared scheduler, quoting each package with
   * the date it can start.
   *
   * :param input: The input of compute().
   * :param covered: The packages someone took, in board order.
   * :param assignment: The handles, aligned with covered.
   * :param byHandle: The members by handle.
   * :param uncovered: The packages nobody took, each {kind, label}.
   * :return: The combination, or {problem} when it could not be dated or priced.
   */
  static async schedule(input, covered, assignment, byHandle, uncovered) {
    const who = new Map(covered.map((item, index) => [item.kind, assignment[index]]));
    const plan = await TeamSchedule.plan({
      packages: covered,
      uncovered: uncovered.map((item) => item.kind),
      assignment: who,
      startsAfter: (handle, kind) => TeamOptions.startsAfterOf(byHandle.get(handle), kind),
      quote: input.quote,
    });
    if (!plan.ok) {
      return {problem: TeamOptions.planProblem(plan, input.packages, who, byHandle)};
    }
    // A package whose words come out in the member's one language says so in its label, and one
    // taken under a rule of the member's carries the rule (MemberRound.wordsIn()).
    const wordsOf = (kind) => (who.has(kind) && byHandle.get(who.get(kind)).wordsIn ? byHandle.get(who.get(kind)).wordsIn.get(kind) : undefined);
    const labelOf = (kind) => (wordsOf(kind) || input.packages.find((item) => item.kind === kind)).label;
    // Board order for people; working order only decided the dates.
    const list = plan.steps.map((step) => ({
      kind: step.kind,
      label: labelOf(step.kind),
      size: step.size,
      handle: step.member,
      name: byHandle.get(step.member).name,
      notBefore: step.notBefore,
      rule: (wordsOf(step.kind) || {}).rule || null,
      ...step.quote,
      waitsFor: step.waitsFor.map((wait) => ({kind: wait.kind, label: labelOf(wait.kind), because: [...wait.because]})),
    }));
    const currencies = new Set(list.map((entry) => entry.currency));
    if (currencies.size > 1) {
      return {problem: `${[...new Set(list.map((entry) => entry.name))].join(", ")} quote in different currencies (${[...currencies].join(", ")}), so their prices cannot be added.`};
    }
    const handles = [];
    for (const entry of list) {
      if (!handles.includes(entry.handle)) {
        handles.push(entry.handle);
      }
    }
    const conditions = [];
    for (const handle of handles) {
      const condition = byHandle.get(handle).condition;
      if (condition) {
        conditions.push({handle: handle, name: byHandle.get(handle).name, text: condition});
      }
      for (const entry of list) {
        const words = entry.handle === handle ? wordsOf(entry.kind) : undefined;
        if (words) {
          conditions.push({handle: handle, name: byHandle.get(handle).name, text: words.condition, site: true});
        }
      }
    }
    let cents = 0;
    for (const entry of list) {
      cents += entry.cents;
    }
    for (const entry of list) {
      entry.daysLate = input.deadline ? Math.max(0, Figures.daysBetween(input.deadline, entry.finish)) : 0;
    }
    const daysLate = input.deadline ? Math.max(0, Figures.daysBetween(input.deadline, plan.finish)) : 0;
    return {
      key: list.map((entry) => `${entry.kind}:${entry.handle}`).join("|"),
      work: list,
      notCovered: uncovered.map((item) => ({kind: item.kind, label: item.label})),
      handles: handles,
      cents: cents,
      currency: list[0].currency,
      finish: plan.finish,
      members: handles.length,
      conditions: conditions.length,
      conditionList: conditions,
      late: daysLate > 0,
      daysLate: daysLate,
      withYours: handles.some((handle) => byHandle.get(handle).yours === true),
    };
  }

  /**
   * Say why one assignment cannot be dated or priced, in the board's words: package labels,
   * members' names, and where each wait comes from ("your board" or a member's site).
   *
   * :param plan: TeamSchedule.plan()'s refusal: {code, kinds, text, member, notBefore}.
   * :param packages: The board's packages.
   * :param who: A map of kind to the handle of the member who takes it.
   * :param byHandle: The members by handle.
   * :return: The problem line.
   */
  static planProblem(plan, packages, who, byHandle) {
    const itemOf = (kind) => packages.find((item) => item.kind === kind);
    const nameOf = (kind) => byHandle.get(who.get(kind)).name;
    if (plan.code === "quote-refused") {
      const kind = plan.kinds[0];
      const when = plan.notBefore ? ` starting on or after ${Figures.dayText(plan.notBefore)}` : "";
      return `${nameOf(kind)}'s site could not quote ${itemOf(kind).label}${when}: ${plan.text}`;
    }
    if (plan.code === "waits-for-uncovered") {
      const [kind, missing] = plan.kinds;
      const label = itemOf(kind).label;
      const other = itemOf(missing).label;
      if (itemOf(kind).follows === missing) {
        return `${label} waits for ${other} on your board, and nobody took ${other}, so no team can be dated. Remove the wait to date the rest.`;
      }
      return `${label} waits for ${other}, which nobody took (${nameOf(kind)}'s site: starts after ${TeamOptions.kindName(missing)}), so no team with ${nameOf(kind)} on ${label} can be dated.`;
    }
    // "order-loop": name only the packages that wait for each other, and why each waits.
    const left = new Set(plan.kinds);
    const waits = new Map();
    for (const kind of plan.kinds) {
      const list = new Map();
      const follows = itemOf(kind).follows;
      if (left.has(follows) && follows !== kind) {
        list.set(follows, ["your board"]);
      }
      for (const other of TeamOptions.startsAfterOf(byHandle.get(who.get(kind)), kind)) {
        if (left.has(other) && other !== kind) {
          list.set(other, [...(list.get(other) || []), `${nameOf(kind)}'s site`]);
        }
      }
      waits.set(kind, list);
    }
    const reaches = (from, to) => {
      const seen = new Set();
      const stack = [...waits.get(from).keys()];
      while (stack.length) {
        const kind = stack.pop();
        if (kind === to) {
          return true;
        }
        if (!seen.has(kind)) {
          seen.add(kind);
          stack.push(...waits.get(kind).keys());
        }
      }
      return false;
    };
    const loop = plan.kinds.filter((kind) => reaches(kind, kind));
    const why = loop.map((kind) => {
      const reasons = [];
      for (const [other, list] of waits.get(kind)) {
        if (loop.includes(other)) {
          reasons.push(...list.filter((reason) => !reasons.includes(reason)));
        }
      }
      return `${itemOf(kind).label}: ${reasons.join(" and ")}`;
    });
    const team = loop.map((kind) => `${nameOf(kind)} on ${itemOf(kind).label}`);
    return `${TeamOptions.listText(loop.map((kind) => itemOf(kind).label))} wait for each other (${why.join("; ")}), so no team with ${TeamOptions.listText(team)} can be dated.`;
  }

  /**
   * The name of a kind of work, such as "Design" for design.
   *
   * :param kind: The kind's id.
   * :return: Its name, or the id when the table has no such kind.
   */
  static kindName(kind) {
    const found = Packages.kind(kind);
    return found ? found.label : kind;
  }

  /**
   * Join words into a list for a sentence: "a", "a and b", "a, b and c".
   *
   * :param words: The words.
   * :param last: The word before the last item: "and" (the default) or "or".
   * :return: The list as text.
   */
  static listText(words, last = "and") {
    if (words.length < 2) {
      return words.join("");
    }
    return `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;
  }

  /**
   * Compare two combinations by a list of fields, smallest first, then by key.
   *
   * :param fields: The field names, most important first.
   * :param left: One combination.
   * :param right: The other.
   * :return: A negative number when left comes first.
   */
  static compare(fields, left, right) {
    for (const field of fields) {
      if (left[field] < right[field]) {
        return -1;
      }
      if (left[field] > right[field]) {
        return 1;
      }
    }
    return left.key < right.key ? -1 : (left.key > right.key ? 1 : 0);
  }

  /**
   * Sort the combinations by price, give them ids, mark the unbeaten ones and label three.
   *
   * :param result: The result of compute(), with its combinations; changed in place.
   * :param deadline: The board's deadline as YYYY-MM-DD, or "".
   */
  static rank(result, deadline) {
    const all = result.combinations;
    all.sort(TeamOptions.compare.bind(null, ["cents", "finish", "members", "conditions"]));
    const beats = (other, combination) => other !== combination && other.work.length >= combination.work.length
      && other.cents <= combination.cents && other.finish <= combination.finish
      && (other.cents < combination.cents || other.finish < combination.finish);
    all.forEach((combination, index) => {
      combination.id = `team-${index + 1}`;
      combination.labels = [];
      combination.withYours = combination.withYours === true;
      // Unbeaten among teams like it: a team with the visitor's shop never beats one that
      // can be settled. Unbeaten overall: by every team, for the chart.
      combination.unbeaten = !all.some((other) => other.withYours === combination.withYours && beats(other, combination));
      combination.unbeatenOverall = !all.some((other) => beats(other, combination));
    });
    result.yoursLabels = result.yoursLabels || {};
    result.noneOnTime = Boolean(deadline) && all.length > 0 && all.every((combination) => combination.late);
    const orders = {
      cheapest: ["cents", "finish", "members", "conditions"],
      fastest: ["finish", "cents", "members", "conditions"],
      fewestConditions: ["conditions", "cents", "finish", "members"],
    };
    // Teams that can be settled first, then teams with the visitor's shop.
    for (const withYours of [false, true]) {
      const pool = all.filter((combination) => combination.unbeaten && combination.withYours === withYours);
      if (!pool.length) {
        continue;
      }
      const labels = withYours ? result.yoursLabels : result.labels;
      for (const [label, fields] of Object.entries(orders)) {
        const best = [...pool].sort(TeamOptions.compare.bind(null, fields))[0];
        labels[label] = best.id;
        best.labels.push(label);
        if (!result.options.includes(best)) {
          result.options.push(best);
        }
      }
    }
  }

  /**
   * Place every combination on a chart of price against finish date: left is cheaper,
   * lower is sooner. Positions are percentages of each axis.
   *
   * :param combinations: The combinations, from compute().
   * :return: {points, cheapest, dearest, soonest, latest, currency}: one point per
   *   combination {id, x, y, unbeaten, labels}, withYours: true on a team with the visitor's
   *   shop, and the ends of each axis. A point
   *   is unbeaten when no team at all is both no dearer and no later; only teams that can be
   *   settled carry the labels' markers.
   */
  static chart(combinations) {
    if (!combinations.length) {
      return null;
    }
    let cheapest = combinations[0].cents;
    let dearest = cheapest;
    let soonest = combinations[0].finish;
    let latest = soonest;
    for (const combination of combinations) {
      cheapest = Math.min(cheapest, combination.cents);
      dearest = Math.max(dearest, combination.cents);
      soonest = combination.finish < soonest ? combination.finish : soonest;
      latest = combination.finish > latest ? combination.finish : latest;
    }
    const span = Figures.daysBetween(soonest, latest);
    const points = [];
    for (const combination of combinations) {
      points.push({
        id: combination.id,
        x: dearest === cheapest ? 50 : Math.round(((combination.cents - cheapest) / (dearest - cheapest)) * 100),
        y: span === 0 ? 50 : Math.round((Figures.daysBetween(soonest, combination.finish) / span) * 100),
        unbeaten: combination.unbeatenOverall === undefined ? combination.unbeaten : combination.unbeatenOverall,
        labels: combination.withYours ? [] : [...combination.labels],
        ...(combination.withYours ? {withYours: true} : {}),
      });
    }
    return {
      points: points,
      cheapest: cheapest,
      dearest: dearest,
      soonest: soonest,
      latest: latest,
      currency: combinations[0].currency,
    };
  }
}
