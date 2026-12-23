// The street's front door (js/front-door.js) for tests in Node: its own code, with stand-ins for
// the parts it imports.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Counts the doors made: the same code at the same address would be the same module again,
// with the first test's stand-ins.
let made = 0;

/**
 * The front door's own code (js/front-door.js) with stand-ins for the parts it imports: the
 * street draws itself when it is imported, which needs a browser.
 *
 * :param parts: {name: stand-in}, for the names its imports give.
 * :return: A promise of its FrontDoor class.
 */
export async function frontDoor(parts) {
  const source = readFileSync(new URL("../js/front-door.js", import.meta.url), "utf8");
  const names = [...source.matchAll(/^import \{ (\w+) \} from "[^"]+";$/gm)].map((match) => match[1]);
  assert.ok(names.includes("App") && names.includes("startStreet"));
  globalThis.frontDoorParts = Object.fromEntries(names.map((name) => [name, parts[name] || {}]));
  const code = source.replace(/^import .*$/gm, "").replace('import("../site.js")', "Promise.reject(new Error())");
  made += 1;
  const door = `// ${made}\nconst {${names.join(", ")}} = globalThis.frontDoorParts;\n${code}`;
  return (await import(`data:text/javascript,${encodeURIComponent(door)}`)).FrontDoor;
}
