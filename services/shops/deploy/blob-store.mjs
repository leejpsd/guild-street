// The store on Vercel Blob, a private store: nothing in it has a public address. The same methods
// as src/folder-store.mjs, which src/shops.mjs says more about.
//
// What each method costs of the plan's monthly amounts
// (https://vercel.com/docs/vercel-blob/usage-and-pricing, read 2026-12-30):
//   read(key)       nothing while Vercel's CDN has a copy, one simple operation when it has none.
//                   The CDN keeps one for up to 30 days and may give the one before last for up to
//                   60 seconds after a write or a removal
//                   (https://vercel.com/docs/vercel-blob/private-storage). To close that minute,
//                   a file written or removed here is also put in the Runtime Cache for a little
//                   longer, and read from there first. That cache may lose it at any time; the
//                   minute is then as long as Blob says.
//   readFresh(key)  one simple operation, always.
//   write(key)      one advanced operation. With a tag it is Blob's own conditional write (ifMatch).
//   remove(key)     nothing.
//
// It uses the npm package @vercel/blob, because Vercel documents plain HTTP for reading a private
// blob only, not for writing one, removing one or writing on a condition. The package and the
// Runtime Cache are given to it, so tests/deploy.test.mjs runs it with stand-ins.
import { STORE_SECONDS } from "../src/limits.mjs";

/**
 * How long the Runtime Cache keeps what was just written, in seconds: longer than the CDN may be
 * behind.
 */
const RECENT_SECONDS = 3 * STORE_SECONDS;

/**
 * How long Blob's CDN may keep a copy, in seconds.
 */
const COPY_SECONDS = 30 * 24 * 60 * 60;

/**
 * Keeps files in a private Vercel Blob store.
 */
export class BlobStore {
  /**
   * :param parts: {blob, cache}: the package's {get, put, del, BlobPreconditionFailedError}, and
   *   the Runtime Cache ({get, set}).
   */
  constructor({blob, cache}) {
    this.blob = blob;
    this.cache = cache;
  }

  /**
   * Read a file, from the cheapest place that has it.
   *
   * :param key: The file.
   * :return: {text, tag}, or null when there is none.
   */
  async read(key) {
    let recent;
    try {
      recent = await this.cache.get(key);
    } catch (error) {
      recent = undefined;
    }
    if (recent && typeof recent === "object" && "text" in recent) {
      return recent.text === null ? null : {text: recent.text, tag: recent.tag};
    }
    return this.take(key, true);
  }

  /**
   * Read a file as it is now.
   *
   * :param key: The file.
   * :return: As read().
   */
  readFresh(key) {
    return this.take(key, false);
  }

  /**
   * Read a file from Blob.
   *
   * :param key: The file.
   * :param useCache: Whether the CDN's copy will do.
   * :return: As read().
   */
  async take(key, useCache) {
    const found = await this.blob.get(key, {access: "private", useCache: useCache});
    if (!found || found.statusCode !== 200) {
      return null;
    }
    return {text: await new Response(found.stream).text(), tag: found.blob.etag};
  }

  /**
   * Write a file.
   *
   * :param key: The file.
   * :param text: Its text.
   * :param on: {tag}, {isNew: true} or nothing (src/shops.mjs).
   * :return: True when it was written, false when "on" does not hold.
   */
  async write(key, text, on = {}) {
    let put;
    try {
      put = await this.blob.put(key, text, {
        access: "private",
        contentType: "application/json; charset=utf-8",
        addRandomSuffix: false,
        cacheControlMaxAge: COPY_SECONDS,
        ...(on.tag !== undefined ? {ifMatch: on.tag} : {allowOverwrite: !on.isNew}),
      });
    } catch (error) {
      // The package has a class for a tag that no longer holds, and none for a file that is there.
      if (error instanceof this.blob.BlobPreconditionFailedError || (on.isNew && /already exists/i.test(error.message))) {
        return false;
      }
      throw error;
    }
    await this.keep(key, {text: text, tag: put.etag});
    return true;
  }

  /**
   * Remove a file, when it is there.
   *
   * :param key: The file.
   */
  async remove(key) {
    await this.blob.del(key);
    await this.keep(key, {text: null, tag: null});
  }

  /**
   * Remember what was just written or removed. Without the Runtime Cache the CDN's minute stays, so
   * nothing fails for it.
   *
   * :param key: The file.
   * :param copy: {text, tag}, text null for a removed file.
   */
  async keep(key, copy) {
    try {
      await this.cache.set(key, copy, {ttl: RECENT_SECONDS});
    } catch (error) {
      console.error(`the Runtime Cache did not keep a file: ${error.name}`);
    }
  }
}
