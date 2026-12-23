// The browser runtime that Guild Street's generated sites copy: tools/agentify/runtime/
// with the fixes in shared/runtime-fixes/ laid on.
//
// tools/agentify/ is the vendored upstream kit and is never edited. When upstream fixes
// the runtime after the vendored commit, the fix goes in shared/runtime-fixes/: the
// patched file under runtime/, and a line in fixes.json with the SHA-256 of the vendored
// file it was made from. tools/gen-member.mjs and tools/gen-arbiter-site.mjs take the
// runtime from here, so every member site and the arbiter's site get the fix. The desk
// keeps its own runtime copy; its tests check that it carries the same files
// (sites/desk/tests/agentified.test.mjs).
//
// A fix whose vendored file has changed stops the build: the new vendored copy may
// already hold the fix, or may hold other changes the old patched file would undo. Then
// re-check upstream, and either delete the fix (file and fixes.json line) or lay it on
// the new copy and update base_sha256 (shared/runtime-fixes/README.md).

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export class RuntimeFixes {
  /**
   * The vendored runtime.
   */
  static RUNTIME_DIR = path.join(ROOT, "tools/agentify/runtime");

  /**
   * The fixes: fixes.json and runtime/<file> for each.
   */
  static FIXES_DIR = path.join(ROOT, "shared/runtime-fixes");

  /**
   * Read and check the list of fixes.
   *
   * :return: [{file, base_sha256, upstream, why}].
   * :raises Error: When the list is missing, malformed, or a fix's vendored file is not
   *   the one the fix was made from.
   */
  static async list() {
    const where = "shared/runtime-fixes/fixes.json";
    let parsed;
    try {
      parsed = JSON.parse(await readFile(path.join(RuntimeFixes.FIXES_DIR, "fixes.json"), "utf8"));
    } catch (error) {
      throw new Error(`cannot read ${where}: ${error.message}`);
    }
    if (!parsed || !Array.isArray(parsed.fixes)) {
      throw new Error(`${where} has no "fixes" list.`);
    }
    const seen = new Set();
    for (const fix of parsed.fixes) {
      if (!fix || typeof fix.file !== "string" || !/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/i.test(fix.file) || fix.file.split("/").includes("..")) {
        throw new Error(`${where}: each fix needs "file", a path inside the runtime.`);
      }
      if (seen.has(fix.file)) {
        throw new Error(`${where} lists ${fix.file} twice.`);
      }
      seen.add(fix.file);
      if (typeof fix.base_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(fix.base_sha256)) {
        throw new Error(`${where}: ${fix.file} needs "base_sha256", the SHA-256 of the vendored file it was made from.`);
      }
      let base;
      try {
        base = await readFile(path.join(RuntimeFixes.RUNTIME_DIR, ...fix.file.split("/")));
      } catch (error) {
        throw new Error(`${where} fixes ${fix.file}, which tools/agentify/runtime/ does not have. Remove the fix.`);
      }
      const found = createHash("sha256").update(base).digest("hex");
      if (found !== fix.base_sha256) {
        throw new Error(`tools/agentify/runtime/${fix.file} is not the copy shared/runtime-fixes/runtime/${fix.file} was made from (SHA-256 ${found}, not ${fix.base_sha256}). If the new vendored copy has the fix (${fix.upstream || "see the fix"}), delete the fix; otherwise lay it on the new copy and update base_sha256 (shared/runtime-fixes/README.md).`);
      }
    }
    return parsed.fixes;
  }

  /**
   * Every file of the runtime the sites copy: the vendored runtime, each fixed file
   * replaced by its patched copy.
   *
   * :return: A Map of the runtime-relative path, with "/" separators, to its content.
   * :raises Error: As list(), or when a patched copy is missing.
   */
  static async files() {
    const fixes = await RuntimeFixes.list();
    const files = new Map();
    for (const relative of await RuntimeFixes.filesUnder(RuntimeFixes.RUNTIME_DIR)) {
      files.set(relative, await readFile(path.join(RuntimeFixes.RUNTIME_DIR, ...relative.split("/"))));
    }
    for (const fix of fixes) {
      try {
        files.set(fix.file, await readFile(path.join(RuntimeFixes.FIXES_DIR, "runtime", ...fix.file.split("/"))));
      } catch (error) {
        throw new Error(`shared/runtime-fixes/fixes.json lists ${fix.file}, but shared/runtime-fixes/runtime/${fix.file} cannot be read: ${error.message}`);
      }
    }
    return files;
  }

  /**
   * List the files under a folder, relative to it, sorted. Files and folders whose name
   * starts with "." are left out.
   *
   * :param folder: The folder.
   * :return: The relative paths, with "/" separators.
   */
  static async filesUnder(folder) {
    const names = [];
    for (const entry of await readdir(folder, {recursive: true, withFileTypes: true})) {
      if (!entry.isFile()) {
        continue;
      }
      const relative = path.relative(folder, path.join(entry.parentPath || entry.path, entry.name)).split(path.sep).join("/");
      if (relative.split("/").some((segment) => segment.startsWith("."))) {
        continue;
      }
      names.push(relative);
    }
    return names.sort();
  }
}
