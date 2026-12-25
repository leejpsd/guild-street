// Fails when a source file still holds the marks of an unfinished merge. A style sheet with
// such marks parses, so the build and the tests pass while the page is broken: it happened to
// sites/desk/street/street.css on 2026-12-25.
//
//   node tools/check-conflicts.mjs
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["sites", "services", "shared", "members", "tools", "deploy"];
const KINDS = new Set([".css", ".hocon", ".html", ".js", ".json", ".md", ".mjs", ".svg", ".toml"]);
const SKIP = new Set(["node_modules", ".vercel", "keys"]);
const MARK = /^(?:<{7}|>{7}|\|{7})(?: |$)/;

/**
 * Yield every source file under a folder.
 *
 * :param folder: The folder's absolute path.
 */
async function* files(folder) {
  let entries;
  try {
    entries = await readdir(folder, {withFileTypes: true});
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) {
        yield* files(full);
      }
    } else if (KINDS.has(path.extname(entry.name))) {
      yield full;
    }
  }
}

let read = 0;
const found = [];
for (const folder of FOLDERS) {
  for await (const file of files(path.join(ROOT, folder))) {
    read += 1;
    (await readFile(file, "utf8")).split("\n").forEach((line, index) => {
      if (MARK.test(line)) {
        found.push(`${path.relative(ROOT, file)}:${index + 1}: ${line.slice(0, 60)}`);
      }
    });
  }
}
if (found.length) {
  console.error(`Merge marks left in ${found.length} line(s):\n${found.join("\n")}`);
  process.exitCode = 1;
} else {
  console.log(`No merge marks in ${read} source files.`);
}
