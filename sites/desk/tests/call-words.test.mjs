// The words the chat's notice says before a change to the page (AssistantMount.callWords(),
// p39): spec 3.1 asks that the arguments be shown before a write, so the words carry every
// argument of the three writes, or the notice keeps the exact call open.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionNotice } from "../runtime/action-notice.js";
import { App, AssistantMount, DeskHarness, StubElement } from "./site_harness.mjs";

/**
 * One check per thing the words must say.
 */
class CallWordsTest {
  /**
   * A write as the runtime gives it to the notice.
   */
  static item(action, args) {
    return {action: action, origin: "http://127.0.0.1:8080", effect: "write", arguments: args};
  }

  static words(action, args) {
    return AssistantMount.callWords(CallWordsTest.item(action, args));
  }

  /**
   * The notice the page makes for one write: what it says, and whether the exact call is open.
   */
  static notice(action, args) {
    const msgs = new StubElement("div");
    const engine = {
      onActionNotice: (write) => {
        const made = ActionNotice.show(msgs, write);
        const [title, said, exact] = made.element.children;
        made.element.provide(".ns-action-notice-title", [title]);
        made.element.provide(".ns-action-notice-said", [said]);
        made.element.provide(".ns-action-notice-exact", [exact]);
        made.element.provide(".ns-action-notice-args", [exact.children[2]]);
        exact.provide("summary", [exact.children[0]]);
        return made;
      },
    };
    AssistantMount.plainNotices(engine);
    const entry = engine.onActionNotice(CallWordsTest.item(action, args)).element;
    return {said: entry.children[1].textContent, open: entry.children[2].open};
  }

  /**
   * Run with a round of two teams of the same members, which only their names tell apart.
   */
  static withRound(run) {
    const work = [{member: "Mina Park"}, {member: "Tomás Rivera"}, {member: "Tomás Rivera"}];
    const options = [{id: "team-1", labels: ["Cheapest"], work: work}, {id: "team-2", labels: ["Fastest"], work: work}];
    const before = App.page.round;
    App.page.round = {
      teams: {combinations: options, options: options},
      option: (id) => options.find((option) => option.id === id) || null,
      optionState: (option) => option,
    };
    try {
      return run();
    } finally {
      App.page.round = before;
    }
  }

  /**
   * The example's four packages, as one run recorded them (Dec 25, 2026): each name, the kind
   * where the name does not say it, each size when they differ, and what comes after what. They
   * stand here word for word, because a model names and sizes them a little differently in every
   * run; of the recording in use only this is asked, that no package keeps the exact call open.
   */
  static async testTheExamplesPackages() {
    const packages = [
      {kind: "design", size: "standard", label: "Landing page design"},
      {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
      {kind: "copy", size: "standard", label: "Landing page copy in Japanese"},
      {kind: "translation", size: "small", label: "Privacy notice in Japanese"},
    ];
    assert.equal(CallWordsTest.words("set_work_packages", {packages: packages}), [
      "Landing page design (standard).",
      "Landing page build (front-end development, standard) after Landing page design.",
      "Landing page copy in Japanese (copywriting, standard).",
      "Privacy notice in Japanese (translation, small).",
    ].join("\n"));
    assert.equal(CallWordsTest.words("set_work_packages", {packages: packages.map((entry) => ({...entry, size: "standard"}))}), [
      "Landing page design.",
      "Landing page build (front-end development) after Landing page design.",
      "Landing page copy in Japanese (copywriting).",
      "Privacy notice in Japanese (translation).",
      "All standard size.",
    ].join("\n"));
    const recording = JSON.parse(await readFile(new URL("../recordings/scene-one.json", import.meta.url), "utf8"));
    const recorded = recording.scope.packages.map(({follows, ...rest}) => (follows ? {...rest, follows: follows} : rest));
    for (const list of [packages, recorded]) {
      assert.deepEqual(CallWordsTest.notice("set_work_packages", {packages: list}).open, false);
    }
  }

  /**
   * A kind is left unsaid only when the name holds its whole name as words; two packages of
   * one name are told apart by kind where one comes after the other; a name with line breaks
   * cannot pass for another line.
   */
  static testNames() {
    const one = (label, kind) => CallWordsTest.words("set_work_packages", {packages: [{kind: kind, size: "small", label: label}]});
    assert.equal(one("Bakery Logo", "logo"), "Bakery Logo (small).");
    assert.equal(one("Front-end development, shop", "frontend"), "Front-end development, shop (small).");
    assert.equal(one("Redesign", "design"), "Redesign (design, small).");
    assert.equal(one("Logos", "logo"), "Logos (logo, small).");
    assert.equal(one("Flyer\nAll large size.", "copy"), "Flyer All large size. (copywriting, small).");
    assert.equal(CallWordsTest.words("set_work_packages", {packages: [{kind: "design", size: "small", label: "Menu"}, {kind: "copy", size: "small", label: "Menu", follows: "design"}]}),
      "Menu (design).\nMenu (copywriting) after Menu (design).\nAll small size.");
  }

  /**
   * What is left out is said with its kind, which the board's reason for it goes by.
   */
  static testLeftOut() {
    const packages = [{kind: "design", size: "large", label: "Landing page design"}];
    const leftOut = [{words: "a 30-second video", kind: "other"}, {words: "our menu in English", kind: "translation"}, {words: "a logo", kind: "logo"}];
    assert.equal(CallWordsTest.words("set_work_packages", {packages: packages, leftOut: leftOut}),
      "Landing page design (large).\nLeft out: a 30-second video (other work); our menu in English (translation); a logo.");
    assert.equal(CallWordsTest.words("set_work_packages", {packages: packages, leftOut: []}), "Landing page design (large).");
  }

  /**
   * An empty list clears the board, and the words say so.
   */
  static testEmptyList() {
    assert.equal(CallWordsTest.words("set_work_packages", {packages: []}), "Removes every work package from your board.");
    assert.equal(AssistantMount.noteText(CallWordsTest.item("set_work_packages", {packages: []}), true, {status: "succeeded", result: {ok: true, packages: []}}),
      "The guildmaster cleared the work packages from your board.");
    assert.equal(CallWordsTest.words("set_work_packages", {packages: [], leftOut: [{words: "a film", kind: "other"}]}),
      "Removes every work package from your board.\nLeft out: a film (other work).");
  }

  /**
   * A day of the calendar is said in words; anything else stays as it was sent.
   */
  static testDates() {
    const due = (deadline) => CallWordsTest.words("set_request", {deadline: deadline});
    assert.equal(due("2027-01-22"), "Due Fri, Jan 22, 2027.");
    assert.equal(due("2028-02-29"), "Due Tue, Feb 29, 2028.");
    for (const sent of ["2027-02-30", "2027-02-29", "2027-13-01", "2027-04-31", "2027-01-00", "0027-01-01", "next week"]) {
      assert.equal(due(sent), `Due ${sent}.`);
    }
    assert.equal(CallWordsTest.words("set_request", {request: "A logo.", deadline: "2027-02-30"}), "“A logo.” Due 2027-02-30.");
  }

  /**
   * A team is said by its name on the board and its members, so two teams of the same members
   * are not said alike.
   */
  static testTeam() {
    CallWordsTest.withRound(() => {
      assert.equal(CallWordsTest.words("choose_team_option", {option: "team-1"}), "Cheapest: Mina Park + Tomás Rivera.");
      assert.equal(CallWordsTest.words("choose_team_option", {option: "team-2"}), "Fastest: Mina Park + Tomás Rivera.");
      assert.deepEqual(CallWordsTest.notice("choose_team_option", {option: "team-9"}), {said: "", open: true});
    });
  }

  /**
   * An argument or a value with no words keeps the exact call open, so nothing sent is hidden.
   */
  static testNoWordsKeepsTheCallOpen() {
    const good = {kind: "design", size: "small", label: "Menu"};
    const cases = [
      ["set_request", {request: "A logo.", budget: "900"}],
      ["set_request", {request: ""}],
      ["set_request", {request: "A logo.", deadline: ""}],
      ["set_request", {request: 7}],
      ["set_request", {}],
      ["set_work_packages", {packages: [good], note: "x"}],
      ["set_work_packages", {packages: [{...good, hours: 4}]}],
      ["set_work_packages", {packages: [{...good, kind: "video"}]}],
      ["set_work_packages", {packages: [{...good, size: "huge"}]}],
      ["set_work_packages", {packages: [{...good, label: " "}]}],
      ["set_work_packages", {packages: [{...good, follows: "logo"}]}],
      ["set_work_packages", {packages: [good], leftOut: [{words: "a film", kind: "film"}]}],
      ["set_work_packages", {packages: [good], leftOut: [{words: "a film", kind: "other", why: "x"}]}],
      ["set_work_packages", {packages: "all"}],
      ["set_work_packages", {}],
      ["choose_team_option", {option: "team-1", note: "x"}],
    ];
    CallWordsTest.withRound(() => {
      for (const [action, args] of cases) {
        assert.deepEqual(CallWordsTest.notice(action, args), {said: "", open: true}, `${action} ${JSON.stringify(args)}`);
      }
    });
  }

  /**
   * Arguments for each write that use everything its schema has today.
   */
  static FULL = {
    set_request: {request: "A landing page.", deadline: "2027-01-22"},
    set_work_packages: {
      packages: [
        {kind: "design", size: "standard", label: "Page layout"},
        {kind: "logo", size: "standard", label: "Shop mark"},
        {kind: "frontend", size: "standard", label: "Page build", follows: "design"},
      ],
      leftOut: [{words: "a short film", kind: "other"}],
    },
    choose_team_option: {option: "team-1"},
  };

  /**
   * Another good value for each argument, by its path in the schema ("[]" is the last item of
   * a list). An argument added later and not listed gets a value of its type.
   */
  static OTHER = {
    "set_request.request": "A logo.",
    "set_request.deadline": "2027-01-23",
    "set_work_packages.packages": [{kind: "copy", size: "small", label: "Words"}],
    "set_work_packages.packages[].kind": "backend",
    "set_work_packages.packages[].size": "large",
    "set_work_packages.packages[].label": "Site build",
    "set_work_packages.packages[].follows": "logo",
    "set_work_packages.leftOut": [{words: "a jingle", kind: "other"}],
    "set_work_packages.leftOut[].words": "a jingle",
    "set_work_packages.leftOut[].kind": "translation",
    "choose_team_option.option": "team-2",
  };

  /**
   * List a schema's arguments, nested ones too, each {path, steps, schema, required}.
   */
  static arguments(schema, path, steps = []) {
    return Object.entries(schema.properties).flatMap(([name, property]) => {
      const here = {path: `${path}.${name}`, steps: [...steps, name], schema: property, required: (schema.required || []).includes(name)};
      return property.type === "array" && property.items.properties
        ? [here, ...CallWordsTest.arguments(property.items, `${here.path}[]`, [...here.steps, -1])]
        : [here];
    });
  }

  /**
   * A value of a schema's type, for an argument OTHER does not list.
   */
  static anyValue(schema) {
    const values = {string: schema.enum ? schema.enum.at(-1) : "another", number: 7, integer: 7, boolean: true, array: ["another"], object: {another: 1}};
    assert.ok(Object.hasOwn(values, schema.type), `No value to try for the type "${schema.type}".`);
    return values[schema.type];
  }

  /**
   * A copy of arguments with one changed; undefined takes it out.
   */
  static changed(args, steps, value) {
    const copy = structuredClone(args);
    let at = copy;
    for (const step of steps.slice(0, -1)) {
      at = step === -1 ? at.at(-1) : at[step];
    }
    if (value === undefined) {
      delete at[steps.at(-1)];
    } else {
      at[steps.at(-1)] = value;
    }
    return copy;
  }

  /**
   * Every argument of every write's schema, changed or taken out, changes the words, or leaves
   * the notice with none and so its exact call open. An argument added to a schema fails this
   * unless the words say it or give up.
   */
  static testEverySchemaArgumentIsSaidOrTheCallStaysOpen() {
    const writes = [...DeskHarness.pageActions().values()].filter((action) => action.effect === "write");
    assert.deepEqual(writes.map((action) => action.name).sort(), Object.keys(AssistantMount.SAID).sort());
    CallWordsTest.withRound(() => {
      for (const action of writes) {
        const full = CallWordsTest.FULL[action.name];
        const before = CallWordsTest.words(action.name, full);
        assert.notEqual(before, "", `${action.name}: no words for arguments the schema takes today.`);
        for (const argument of CallWordsTest.arguments(action.inputSchema, action.name)) {
          const known = Object.hasOwn(CallWordsTest.OTHER, argument.path);
          const value = known ? CallWordsTest.OTHER[argument.path] : CallWordsTest.anyValue(argument.schema);
          // Taking out one that FULL does not give changes nothing, so it is not tried.
          const given = argument.steps.reduce((at, step) => (step === -1 ? at?.at(-1) : at?.[step]), full) !== undefined;
          const tries = [value, ...(!argument.required && given ? [undefined] : [])];
          for (const attempt of tries) {
            const args = CallWordsTest.changed(full, argument.steps, attempt);
            const after = CallWordsTest.words(action.name, args);
            assert.notEqual(after, before, `${argument.path} can change and the words stay: ${JSON.stringify(args)}`);
            if (after === "") {
              assert.equal(CallWordsTest.notice(action.name, args).open, true, argument.path);
            }
          }
          if (known) {
            assert.notEqual(CallWordsTest.words(action.name, CallWordsTest.changed(full, argument.steps, value)), "", `${argument.path} has no words.`);
          }
        }
      }
    });
  }
}

test("the example's packages are said with kind, size and order", CallWordsTest.testTheExamplesPackages);
test("a kind, a shared name and a line break in a name are said plainly", CallWordsTest.testNames);
test("what is left out is said with its kind", CallWordsTest.testLeftOut);
test("an empty list is said as removing every package", CallWordsTest.testEmptyList);
test("only a day of the calendar is said as a day", CallWordsTest.testDates);
test("a team is said by its name and members", CallWordsTest.testTeam);
test("what has no words keeps the exact call open", CallWordsTest.testNoWordsKeepsTheCallOpen);
test("every argument of the three writes is said or the call stays open", CallWordsTest.testEverySchemaArgumentIsSaidOrTheCallStaysOpen);
