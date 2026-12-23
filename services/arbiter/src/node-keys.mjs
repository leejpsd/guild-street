// Load the arbiter's private keys in Node: from the environment or a secret file in
// production, or from local files for development. The files are never in the
// repository: services/arbiter/.gitignore ignores keys/.
//
// In order, the first that is set wins:
//   ARBITER_PRIVATE_KEY                        both private keys in one value: the JSON
//                                              {"sealing": <JWK>, "signing": <JWK>}, as
//                                              text or base64 of that text (what
//                                              scripts/production-keys.mjs writes for
//                                              "fly secrets import")
//   ARBITER_SEALING_KEY, ARBITER_SIGNING_KEY   each a private P-256 JWK as JSON text
//   ARBITER_KEYS_DIR                           a folder with the two files below, such as
//                                              a mounted secret
//   (default) services/arbiter/keys/sealing.private.jwk.json and signing.private.jwk.json
//
// With none of them, or keys that do not parse, loading fails and the server does not
// start. No message here ever quotes a key's text: a parse error says which variable or
// file, never what is in it.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importArbiterKeys } from "./keys.js";

/**
 * The arbiter's folder.
 */
export const ARBITER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The default folder for development keys.
 */
export const DEFAULT_KEYS_DIR = path.join(ARBITER_DIR, "keys");

/**
 * The file names in a keys folder.
 */
export const KEY_FILES = {
  sealing: "sealing.private.jwk.json",
  signing: "signing.private.jwk.json",
};

/**
 * Parse JSON without letting the parser's message (which can quote the text) out.
 *
 * :param text: The text.
 * :return: The value, or undefined when it is not JSON.
 */
function parseQuietly(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return undefined;
  }
}

/**
 * Read ARBITER_PRIVATE_KEY: JSON text, or base64 (standard or URL-safe) of JSON text.
 *
 * :param value: The variable's value.
 * :return: {sealing, signing}.
 * :raises Error: When it is neither, or lacks a key; the message never quotes the value.
 */
export function parsePrivateKeyValue(value) {
  const text = String(value).trim();
  let parsed = text.startsWith("{") ? parseQuietly(text) : undefined;
  if (parsed === undefined && !text.startsWith("{") && /^[A-Za-z0-9+/_=-]+$/.test(text)) {
    parsed = parseQuietly(Buffer.from(text.replaceAll("-", "+").replaceAll("_", "/"), "base64").toString("utf8"));
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)
    || parsed.sealing === null || typeof parsed.sealing !== "object"
    || parsed.signing === null || typeof parsed.signing !== "object") {
    throw new Error("ARBITER_PRIVATE_KEY must be the JSON {\"sealing\": <private JWK>, \"signing\": <private JWK>}, as text or as base64 of that text.");
  }
  return {sealing: parsed.sealing, signing: parsed.signing};
}

/**
 * Read the two private JWKs.
 *
 * :param env: The environment, process.env by default.
 * :param defaultDir: The folder to read when no variable is set.
 * :return: {jwks: {sealing, signing}, source}: the keys and where they came from (a
 *   variable's name or a folder, never a key's text).
 * :raises Error: When the keys are missing or not JSON, with what to do.
 */
export async function readKeyJwks(env = process.env, defaultDir = DEFAULT_KEYS_DIR) {
  const pair = Boolean(env.ARBITER_SEALING_KEY || env.ARBITER_SIGNING_KEY);
  if (env.ARBITER_PRIVATE_KEY) {
    if (pair) {
      throw new Error("Set ARBITER_PRIVATE_KEY, or ARBITER_SEALING_KEY and ARBITER_SIGNING_KEY, not both.");
    }
    return {jwks: parsePrivateKeyValue(env.ARBITER_PRIVATE_KEY), source: "ARBITER_PRIVATE_KEY"};
  }
  if (pair) {
    if (!env.ARBITER_SEALING_KEY || !env.ARBITER_SIGNING_KEY) {
      throw new Error("Set both ARBITER_SEALING_KEY and ARBITER_SIGNING_KEY, or neither.");
    }
    const sealing = parseQuietly(env.ARBITER_SEALING_KEY);
    const signing = parseQuietly(env.ARBITER_SIGNING_KEY);
    if (sealing === undefined || signing === undefined) {
      throw new Error("ARBITER_SEALING_KEY and ARBITER_SIGNING_KEY must each be a JWK as JSON text.");
    }
    return {jwks: {sealing: sealing, signing: signing}, source: "ARBITER_SEALING_KEY and ARBITER_SIGNING_KEY"};
  }
  const dir = env.ARBITER_KEYS_DIR ? path.resolve(env.ARBITER_KEYS_DIR) : defaultDir;
  const jwks = {};
  for (const [name, file] of Object.entries(KEY_FILES)) {
    const where = path.join(dir, file);
    let text;
    try {
      text = await readFile(where, "utf8");
    } catch (error) {
      const why = error.code === "ENOENT" ? "it does not exist" : `it cannot be read (${error.code || "error"})`;
      const fix = env.ARBITER_KEYS_DIR
        ? "Check ARBITER_KEYS_DIR."
        : "For development, run: npm run keys:arbiter. In production, set ARBITER_PRIVATE_KEY or ARBITER_KEYS_DIR.";
      throw new Error(`Cannot read the ${name} key at ${where}: ${why}. ${fix}`);
    }
    const parsed = parseQuietly(text);
    if (parsed === undefined) {
      throw new Error(`The ${name} key at ${where} is not JSON.`);
    }
    jwks[name] = parsed;
  }
  return {jwks: jwks, source: dir};
}

/**
 * Load and import the arbiter's keys.
 *
 * :param env: The environment, process.env by default.
 * :param defaultDir: The folder to read when no variable is set.
 * :return: {keys, source}: the keys from importArbiterKeys() and where they came from.
 * :raises Error: When they are missing or not private P-256 keys.
 */
export async function loadArbiterKeys(env = process.env, defaultDir = DEFAULT_KEYS_DIR) {
  const read = await readKeyJwks(env, defaultDir);
  try {
    return {keys: await importArbiterKeys(read.jwks), source: read.source};
  } catch (error) {
    throw new Error(`The keys from ${read.source} are not the arbiter's two private P-256 keys (sealing and signing).`);
  }
}
