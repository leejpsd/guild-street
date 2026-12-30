// The store in a folder, for one computer and for the tests: the files shops.mjs asks for, as
// files. deploy/blob-store.mjs is the same on Vercel Blob. One process at a time may write to a
// folder: a change is checked against the file's text and then written, with nothing in between in
// this process, but nothing keeps another process out.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Keeps files in a folder.
 */
export class FolderStore {
  /**
   * :param folder: The folder, made when it is not there.
   */
  constructor(folder) {
    this.folder = folder;
    this.writing = Promise.resolve();
  }

  /**
   * Where a file is.
   *
   * :param key: "register.json" or "shops/<name>.json".
   * :return: Its path.
   * :raises Error: For any other key.
   */
  place(key) {
    if (!/^(register|shops\/[a-z][a-z0-9]{1,29})\.json$/.test(key)) {
      throw new Error("Not a file of this store.");
    }
    return path.join(this.folder, key);
  }

  /**
   * Read a file as it is now.
   *
   * :param key: The file.
   * :return: {text, tag}, or null when there is none.
   */
  async readFresh(key) {
    try {
      const text = await readFile(this.place(key), "utf8");
      return {text: text, tag: createHash("sha256").update(text).digest("base64url")};
    } catch (error) {
      if (error.code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  /**
   * Read a file. A folder has no older copy.
   *
   * :param key: The file.
   * :return: As readFresh().
   */
  read(key) {
    return this.readFresh(key);
  }

  /**
   * Write a file whole: to another name first, then moved into place.
   *
   * :param key: The file.
   * :param text: Its text.
   * :param on: {tag}, {isNew: true} or nothing (shops.mjs).
   * :return: True when it was written, false when "on" does not hold.
   */
  write(key, text, on = {}) {
    const next = this.writing.then(async () => {
      if (on.tag !== undefined || on.isNew) {
        const now = await this.readFresh(key);
        if (on.isNew ? now !== null : now === null || now.tag !== on.tag) {
          return false;
        }
      }
      const place = this.place(key);
      await mkdir(path.dirname(place), {recursive: true});
      const half = `${place}.${randomBytes(6).toString("hex")}.tmp`;
      await writeFile(half, text);
      await rename(half, place);
      return true;
    });
    this.writing = next.catch(() => {});
    return next;
  }

  /**
   * Remove a file, when it is there.
   *
   * :param key: The file.
   */
  async remove(key) {
    await rm(this.place(key), {force: true});
  }
}
