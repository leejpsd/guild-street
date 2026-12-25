// Helpers for tests of a shop moved with "Move to my own address": the shop's zip, made as the
// page makes it and unzipped into a folder, and a fetch that refuses what a browser would
// refuse, so a test over real HTTP sees what a visitor on another site sees.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ShopMove } from "../js/shop-move.js";
import { MOVE_TEMPLATE } from "../js/shop-move-template.js";
import { SHOP_TEMPLATE } from "../js/shop-site-template.js";

const DESK = new URL("../", import.meta.url);

/**
 * Read a store-only zip, as js/zip.js writes one.
 *
 * :param bytes: The archive.
 * :return: A Map of name to bytes.
 */
export function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i += 1) {
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const data = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    files.set(name, bytes.subarray(data, data + size));
  }
  return files;
}

/**
 * Download a shop as the page does ("Move to my own address") and unzip it into a new folder.
 *
 * :param data: The shop's data.
 * :return: {root, folder}: the new folder, and the shop's site in it.
 */
export async function movedShop(data) {
  const fetchFile = async (where) => new Uint8Array(await readFile(new URL(where, DESK)));
  const sha256 = async (bytes) => createHash("sha256").update(bytes).digest("hex");
  const zip = await ShopMove.build(data, {shopTemplate: SHOP_TEMPLATE, moveTemplate: MOVE_TEMPLATE, fetchFile, sha256, now: new Date(2027, 0, 5)});
  const root = await mkdtemp(path.join(tmpdir(), "guild-moved-shop-"));
  // The hosted copy's scripts are ES modules: Node reads them as such under this folder.
  await writeFile(path.join(root, "package.json"), "{\"type\": \"module\"}\n");
  for (const [name, bytes] of unzip(zip.bytes)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, bytes);
  }
  return {root: root, folder: path.join(root, `${data.handle}-shop`)};
}

/**
 * Node's fetch with a browser's rule for another site's files: an answer whose
 * Access-Control-Allow-Origin is not exactly "*" is an error, unless the read says it does not
 * need to see the answer (mode "no-cors").
 *
 * :param url: The address.
 * :param init: fetch()'s options.
 * :return: The response.
 * :raises TypeError: When a browser would keep the answer from the page.
 */
export async function browserFetch(url, init = {}) {
  const {mode, ...rest} = init;
  const response = await fetch(url, rest);
  if (mode === "no-cors") {
    return new Response(null, {status: 200});
  }
  if (response.headers.get("access-control-allow-origin") !== "*") {
    await response.body?.cancel();
    throw new TypeError("Failed to fetch");
  }
  return response;
}
