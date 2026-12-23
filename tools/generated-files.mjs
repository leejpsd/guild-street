// Write generated files, or check them, for the generators in tools/.
//
// Each generator works out the full text of every file it owns first, then hands the
// list here. Without --check a file is written only when its text changed, so running a
// generator twice changes nothing. With --check nothing is written: each file that is
// missing or differs is reported, and the generator fails.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Writes or checks a set of generated files under the repository root.
 */
export class GeneratedFiles {
  /**
   * Compare a file on disk with the text it should have.
   *
   * :param file: The file's absolute path.
   * :param content: The expected content, as a string or a Buffer.
   * :return: "same", "missing" or "different".
   */
  static async compare(file, content) {
    let current;
    try {
      current = await readFile(file);
    } catch (error) {
      if (error.code === "ENOENT") {
        return "missing";
      }
      throw error;
    }
    const expected = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    return current.equals(expected) ? "same" : "different";
  }

  /**
   * Write each file whose content changed, or, in check mode, report each one that is
   * missing or out of date.
   *
   * :param root: The repository root, for the paths in messages.
   * :param files: A list of {file, content}, each file an absolute path.
   * :param check: True to write nothing and only report.
   * :return: {written, unchanged, problems}: the relative paths written, the number
   *   already up to date, and the problems found in check mode.
   */
  static async sync(root, files, check) {
    const result = {
      written: [],
      unchanged: 0,
      problems: [],
    };
    for (const item of files) {
      const relative = path.relative(root, item.file).split(path.sep).join("/");
      const state = await GeneratedFiles.compare(item.file, item.content);
      if (state === "same") {
        result.unchanged += 1;
        continue;
      }
      if (check) {
        result.problems.push(state === "missing"
          ? `${relative} does not exist. Run npm run build.`
          : `${relative} is out of date. Run npm run build.`);
        continue;
      }
      await mkdir(path.dirname(item.file), { recursive: true });
      await writeFile(item.file, item.content);
      result.written.push(relative);
    }
    return result;
  }

  /**
   * Print what sync() did, in the same form for every generator.
   *
   * :param result: The result of sync().
   * :param check: True when sync() ran in check mode.
   * :return: True when there were no problems.
   */
  static report(result, check) {
    for (const problem of result.problems) {
      console.log(`ERROR: ${problem}`);
    }
    if (check) {
      if (!result.problems.length) {
        console.log(`OK: ${GeneratedFiles.count(result.unchanged)} ${result.unchanged === 1 ? "is" : "are"} up to date.`);
      }
      return result.problems.length === 0;
    }
    for (const relative of result.written) {
      console.log(`wrote ${relative}`);
    }
    console.log(`OK: wrote ${GeneratedFiles.count(result.written.length)}, ${result.unchanged} already up to date.`);
    return true;
  }

  /**
   * Write a number of generated files, such as "1 generated file".
   *
   * :param count: The number.
   * :return: The text.
   */
  static count(count) {
    return count === 1 ? "1 generated file" : `${count} generated files`;
  }

  /**
   * Find what makes a text unsafe to put in a page, a tool description or a network
   * file: braces (the runtime's {placeholders}), angle brackets (the build's <placeholder>
   * check), backticks, triple quotes (HOCON), line breaks and the word TODO.
   *
   * :param value: The text.
   * :return: The problem, or "" when the text is safe.
   */
  static unsafeText(value) {
    if (/[{}<>`\r\n]/.test(value) || value.includes("\"\"\"")) {
      return "must not contain braces, angle brackets, backticks, triple quotes or line breaks.";
    }
    if (/\bTODO\b/.test(value)) {
      return "must not contain the word TODO: the build treats it as unfinished.";
    }
    return "";
  }
}
