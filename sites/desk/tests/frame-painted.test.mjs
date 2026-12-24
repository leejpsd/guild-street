// The painted frames (js/board-grid.js FrameSnap): the Agreement step sets the sheet's classes
// anew for each answer, so a second sheet of the same size must be marked painted again.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { FrameSnap } from "../js/board-grid.js";

/** A sheet as FrameSnap.paint() reads it: its classes, its box, its own style and its data. */
class Sheet {
  constructor(width, height) {
    this.box = { width, height };
    this.dataset = {};
    this.props = new Map();
    this.style = { getPropertyValue: (name) => this.props.get(name) || "" };
    this.classes = new Set(["result", "sheet"]);
    this.classList = {
      contains: (name) => this.classes.has(name),
      add: (name) => this.classes.add(name),
      remove: (name) => this.classes.delete(name),
    };
  }

  matches() {
    return true;
  }

  getBoundingClientRect() {
    return this.box;
  }
}

test("a second sheet of the same size is marked painted again; one never painted is not", async (t) => {
  const had = { window: globalThis.window, document: globalThis.document, style: globalThis.getComputedStyle };
  t.after(() => {
    globalThis.window = had.window;
    globalThis.document = had.document;
    globalThis.getComputedStyle = had.style;
  });
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.document = { getElementById: () => null };
  globalThis.getComputedStyle = () => ({ borderImageSource: 'url("http://127.0.0.1:8080/assets/qb/parch.png")' });
  const spec = [".result.sheet", "fill", 9, 11, 9, 12, 54, 54, true];
  const key = "400x300@2|http://127.0.0.1:8080/assets/qb/parch.png";

  const sheet = new Sheet(800, 600);
  sheet.dataset.frameKey = key;
  sheet.props.set("--qb-frame", 'url("data:image/png;base64,")');
  await FrameSnap.paint(sheet, spec);
  assert.ok(sheet.classes.has("is-painted"));

  // the same key while its picture is still on the way: nothing to show yet
  const waiting = new Sheet(800, 600);
  waiting.dataset.frameKey = key;
  await FrameSnap.paint(waiting, spec);
  assert.ok(!waiting.classes.has("is-painted"));
});
