// The visitor's request stays when the page reloads for their own AI (js/kept-request.js; final
// QA 12/23, M7): "Save and start" reloads, and a sign-in leaves and comes back. Only the request
// and its deadline are kept, and never the key.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { frontDoor } from "./front_door.mjs";
import { App, DeskHarness } from "./site_harness.mjs";

const { KeptRequest } = await import("../js/kept-request.js");

/**
 * A tab: its sessionStorage, the settings' buttons, and leaving the page.
 *
 * :return: {store, items, settings, target, press(selector), leave()}.
 */
function tab() {
  const items = new Map();
  const heard = {};
  const on = (name, handler) => {
    heard[name] = handler;
  };
  return {
    items: items,
    store: {getItem: (name) => items.get(name) ?? null, setItem: (name, value) => items.set(name, value), removeItem: (name) => items.delete(name)},
    settings: {addEventListener: on},
    target: {addEventListener: on},
    press: (id) => heard.click({target: {closest: (selector) => (selector.split(", ").includes(id) ? {} : null)}}),
    leave: () => heard.pagehide({persisted: false}),
  };
}

/**
 * Empty the board, as a page that has just loaded has it.
 */
function freshBoard() {
  DeskHarness.clearBoard();
  App.page.replay = null;
  App.page.recordRequest({request: "x", deadline: ""});
  App.page.setRequest("");
  App.page.requestField.value = "";
}

test("the request on the board comes back after Save and start, once, with its deadline and nothing else", () => {
  for (const button of ["#ns-apply", "#ns-connect-otari", "#ns-connect-openrouter"]) {
    const page = tab();
    freshBoard();
    App.page.recordRequest({request: "A landing page for my bakery.", deadline: "2026-12-22"});
    KeptRequest.watch(page.settings, () => KeptRequest.of(App.page), page);
    page.press(button);
    assert.equal(page.items.size, 0, "Kept before the page leaves.");
    page.leave();
    assert.deepEqual([...page.items], [["guildstreet.request", JSON.stringify({request: "A landing page for my bakery.", deadline: "2026-12-22"})]]);
    // The new page: an empty board, and an empty message box.
    freshBoard();
    const input = {value: "", disabled: false};
    assert.equal(KeptRequest.putBack(App.page, KeptRequest.take(page.store), input), true);
    assert.equal(App.page.request, "A landing page for my bakery.");
    assert.equal(App.page.requestField.value, "A landing page for my bakery.");
    assert.equal(App.page.deadline, "2026-12-22");
    assert.equal(document.getElementById("deadline").value, "2026-12-22");
    assert.equal(input.value, "A landing page for my bakery.");
    assert.equal(page.items.size, 0, "Still in the tab after it is back.");
    assert.equal(KeptRequest.take(page.store), null);
  }
});

test("nothing is kept by an ordinary reload, from an empty board, or of the recording's own request", () => {
  const page = tab();
  freshBoard();
  App.page.setRequest("A landing page for my bakery.");
  KeptRequest.watch(page.settings, () => KeptRequest.of(App.page), page);
  page.press("#ns-key");
  page.leave();
  assert.equal(page.items.size, 0);
  assert.equal(KeptRequest.of(App.page, "A landing page for my bakery."), null);
  // A recorded run whose request the visitor changed: theirs, due on the day the page shows.
  App.page.replay = {recordedOn: "2026-12-10", deadline: "2027-01-07", deadlineDays: 28};
  App.page.deadline = "2027-01-07";
  assert.deepEqual(KeptRequest.of(App.page, "The recorded request."), {request: "A landing page for my bakery.", deadline: App.replayDeadline(App.page.replay)});
  freshBoard();
  assert.equal(KeptRequest.of(App.page), null);
});

test("a kept request goes through the board's checks, and never over what is there", () => {
  freshBoard();
  const input = {value: "Hello", disabled: false};
  // The deadline has passed since: the request alone.
  assert.equal(KeptRequest.putBack(App.page, {request: "A logo.", deadline: "2020-01-01"}, input), true);
  assert.deepEqual([App.page.request, App.page.deadline, input.value], ["A logo.", "", "Hello"]);
  assert.equal(KeptRequest.putBack(App.page, {request: "Another.", deadline: ""}, input), false);
  assert.equal(App.page.request, "A logo.");
  freshBoard();
  assert.equal(KeptRequest.putBack(App.page, {request: "x".repeat(App.MAX_REQUEST + 1), deadline: ""}), false);
  assert.equal(KeptRequest.putBack(App.page, null), false);
  assert.equal(App.page.request, "");
  // Broken or closed storage.
  const page = tab();
  for (const raw of ["{", "null", "[]", JSON.stringify({request: 5}), JSON.stringify({request: " "})]) {
    page.items.set(KeptRequest.ITEM, raw);
    assert.equal(KeptRequest.take(page.store), null, raw);
    assert.equal(page.items.size, 0, raw);
  }
  assert.equal(KeptRequest.take(null), null);
  assert.doesNotThrow(() => KeptRequest.watch(page.settings, () => null, {store: null, target: page.target}));
});

test("the page puts the request back when it runs live, and drops it when it does not (M7)", async () => {
  const source = readFileSync(new URL("../js/front-door.js", import.meta.url), "utf8");
  assert.match(source, /KeptRequest\.watch\(document\.querySelector\("#agent-app"\)/);
  assert.doesNotMatch(readFileSync(new URL("../js/kept-request.js", import.meta.url), "utf8"), /ns-key|byok|localStorage/i);
  const was = [globalThis.location, console.error, document.body.dataset];
  const page = tab();
  const input = {value: "", disabled: false};
  document.provide("#ns-input", [input]);
  try {
    globalThis.location = new URL("http://127.0.0.1:8080/#board");
    console.error = () => {};
    document.body.dataset = {view: "board"};
    for (const [mode, reason, request] of [["live", "own-key", "A logo for my bakery."], ["recorded", "relay-off", ""]]) {
      freshBoard();
      input.value = "";
      page.items.set(KeptRequest.ITEM, JSON.stringify({request: "A logo for my bakery.", deadline: ""}));
      const door = await frontDoor({
        App: App,
        KeptRequest: {take: () => KeptRequest.take(page.store), putBack: KeptRequest.putBack},
        ModelAccess: {decide: async () => ({mode: mode, reason: reason}), relayNote: () => null, settingsOffNote: () => {}},
      });
      Object.assign(door, {syncYours: () => {}, lot: {setRecorded: () => {}}, street: {panel: {setDecision: () => {}}}, recording: Promise.resolve({request: "x"}), startRecorded: async () => {}, boardFromTop: () => {}});
      await door.decide();
      assert.equal(App.page.request, request, mode);
      assert.equal(input.value, request, mode);
      assert.equal(page.items.size, 0, mode);
    }
  } finally {
    [globalThis.location, console.error, document.body.dataset] = was;
    delete globalThis.frontDoorParts;
    freshBoard();
  }
});

test("a request pinned before the page knew that no AI is on is said not to have run, and is kept", async () => {
  const was = [globalThis.location, document.body.dataset, document.createElement];
  const placed = [];
  document.provide("#request-summary .request-notes", [{prepend: (line) => placed.push(line)}]);
  const run = {recording: {request: "The example."}};
  try {
    const door = await frontDoor({App: App, KeptRequest: KeptRequest, PinMoment: {}, BoardArt: {}});
    door.notRun("", run);
    door.notRun(" The example. ", run);
    assert.equal(placed.length, 0);
    assert.equal(door.unsent, "");
    door.notRun("A logo for my bakery in Porto, by January 20.", run);
    assert.equal(placed.length, 1);
    assert.match(placed[0].textContent, /your own request was not run: “A logo for my bakery in Porto, by January 20\.” This is the recording of the example\./);
    assert.equal(door.unsent, "A logo for my bakery in Porto, by January 20.");
    door.notRun("x".repeat(500), run);
    assert.ok(placed[1].textContent.length < 330);
  } finally {
    [globalThis.location, document.body.dataset, document.createElement] = was;
    delete globalThis.frontDoorParts;
    freshBoard();
  }
  // Only a request pinned while the page was still deciding: one pinned later is the example.
  const source = readFileSync(new URL("../js/front-door.js", import.meta.url), "utf8");
  assert.match(source, /const waiting = FrontDoor\.decision === null;/);
  assert.match(source, /FrontDoor\.notRun\(waiting && run \? text : "", run\);/);
});
