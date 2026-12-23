// Date a team's packages: the one rule Guild Street's board and the arbiter both use.
//
// One file with no imports: it runs in Node 22 and in any browser. tools/gen-shared.mjs
// copies it into the desk as sites/desk/js/team-schedule.js, so the board's team options
// and the arbiter's receipt date a team with the same code (docs/08-member-reply-protocol.md,
// section 6). Each side passes in its own quote function; both quote with the member's own
// rules (members/template/member-rules.js).
//
// - A package waits for the package it follows on the request (because "request"), and for
//   each kind its member's own package lists in startsAfter (because "member-rule"), when
//   that kind is in the job. A kind that is not in the job is ignored. A kind that is in the
//   job but that nobody on the team takes makes the team undatable ("waits-for-uncovered").
// - Working order: again and again, the first package in request order whose waits are all
//   placed. Packages that wait for each other make the team undatable ("order-loop").
// - One member does their packages one after another in working order (because
//   "same-member").
// - Each package is quoted by its member's rules with notBefore set to the latest nextStart
//   of the packages it waits for, or null when it waits for none. A refused quote makes the
//   team undatable ("quote-refused").
//
// Dates are YYYY-MM-DD strings, so they compare and sort as text.

/**
 * Plans when each package of a team starts and finishes.
 */
export class TeamSchedule {
  /**
   * The reasons one package waits for another, in the order they are added.
   */
  static BECAUSE = ["request", "member-rule", "same-member"];

  /**
   * Date every covered package of one team.
   *
   * :param input: {packages, uncovered, assignment, startsAfter, quote}.
   *   packages: the covered packages in request order, each {kind, size, follows}, where
   *     follows is a kind or null.
   *   uncovered: the kinds in the job that nobody on this team takes.
   *   assignment: a Map or an object from kind to the member key that takes it.
   *   startsAfter(member, kind): the kinds that member's package of that kind starts after.
   *   quote(member, item, notBefore): {ok: true, start, finish, nextStart, ...} or
   *     {ok: false, reason}, or a promise of either. item is the package from packages.
   * :return: {ok: true, order, steps, finish}: order is the kinds in working order; steps
   *   is one {kind, size, member, notBefore, waitsFor, quote} per package in request order,
   *   with waitsFor a list of {kind, because}; finish is the latest finish. Or {ok: false,
   *   code, kinds, text}, with member and notBefore as well for "quote-refused".
   */
  static async plan(input) {
    const who = (kind) => (input.assignment instanceof Map ? input.assignment.get(kind) : input.assignment[kind]);
    const covered = new Set(input.packages.map((item) => item.kind));
    const uncovered = new Set(input.uncovered || []);
    const waits = new Map();
    for (const item of input.packages) {
      const list = [];
      const add = (kind, because) => {
        if (kind === null || kind === undefined || kind === item.kind) {
          return null;
        }
        if (uncovered.has(kind)) {
          return {
            ok: false,
            code: "waits-for-uncovered",
            kinds: [item.kind, kind],
            text: `${item.kind} waits for ${kind}, which nobody on this team takes.`,
          };
        }
        if (covered.has(kind)) {
          const found = list.find((entry) => entry.kind === kind);
          if (found) {
            if (!found.because.includes(because)) {
              found.because.push(because);
            }
          } else {
            list.push({kind: kind, because: [because]});
          }
        }
        return null;
      };
      let problem = add(item.follows, "request");
      if (problem) {
        return problem;
      }
      for (const kind of input.startsAfter(who(item.kind), item.kind) || []) {
        problem = add(kind, "member-rule");
        if (problem) {
          return problem;
        }
      }
      waits.set(item.kind, list);
    }
    const placed = [];
    const left = [...input.packages];
    while (left.length) {
      const index = left.findIndex((item) => waits.get(item.kind).every((entry) => placed.includes(entry.kind)));
      if (index === -1) {
        return {
          ok: false,
          code: "order-loop",
          kinds: left.map((item) => item.kind),
          text: `${left.map((item) => item.kind).join(", ")} wait for each other.`,
        };
      }
      placed.push(left.splice(index, 1)[0].kind);
    }
    const lastOf = new Map();
    for (const kind of placed) {
      const member = who(kind);
      if (lastOf.has(member)) {
        const previous = lastOf.get(member);
        const list = waits.get(kind);
        const found = list.find((entry) => entry.kind === previous);
        if (found) {
          found.because.push("same-member");
        } else {
          list.push({kind: previous, because: ["same-member"]});
        }
      }
      lastOf.set(member, kind);
    }
    const next = new Map();
    const steps = new Map();
    let finish = null;
    for (const kind of placed) {
      const item = input.packages.find((entry) => entry.kind === kind);
      const after = waits.get(kind).map((entry) => next.get(entry.kind)).sort();
      const notBefore = after.length ? after[after.length - 1] : null;
      const quote = await input.quote(who(kind), item, notBefore);
      if (!quote || quote.ok !== true) {
        return {
          ok: false,
          code: "quote-refused",
          kinds: [kind],
          text: quote && quote.reason ? quote.reason : "No quote.",
          member: who(kind),
          notBefore: notBefore,
        };
      }
      next.set(kind, quote.nextStart);
      steps.set(kind, {
        kind: kind,
        size: item.size,
        member: who(kind),
        notBefore: notBefore,
        waitsFor: waits.get(kind),
        quote: quote,
      });
      if (finish === null || quote.finish > finish) {
        finish = quote.finish;
      }
    }
    return {
      ok: true,
      order: placed,
      steps: input.packages.map((item) => steps.get(item.kind)),
      finish: finish,
    };
  }
}
