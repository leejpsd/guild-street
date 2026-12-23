// Make the arbiter's development keys, and publish their public halves for the generator.
//
// Usage, from the repository root:
//   npm run keys:arbiter                 make the keys if there are none; otherwise keep them
//   node services/arbiter/scripts/dev-keys.mjs --new    replace them with new keys
//
// It writes:
//   services/arbiter/keys/sealing.private.jwk.json   ECDH P-256, members seal to it
//   services/arbiter/keys/signing.private.jwk.json   ECDSA P-256, signs receipts
//   shared/arbiter-keys.json                         the public key set, which
//                                                    tools/gen-member.mjs seals to
//
// The private files are ignored by services/arbiter/.gitignore and written readable by
// this user only. It changes only the development keys at the top of
// shared/arbiter-keys.json and keeps its "production" block as it is. Production keys are
// made apart, outside the repository, by scripts/production-keys.mjs, and the server reads
// them from ARBITER_PRIVATE_KEY or ARBITER_KEYS_DIR (see src/node-keys.mjs).
//
// New keys change shared/arbiter-keys.json, so every member's sealed-terms.json must be
// sealed again: run npm run build afterwards.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyJwks, importArbiterKeys, publicKeySet } from "../src/keys.js";
import { ARBITER_DIR, DEFAULT_KEYS_DIR, KEY_FILES, readKeyJwks } from "../src/node-keys.mjs";

/**
 * The public key set the generator reads.
 */
const SHARED_KEYS = path.resolve(ARBITER_DIR, "../../shared/arbiter-keys.json");

/**
 * The local arbiter's address, as npm run serve:arbiter serves it.
 */
const LOCAL_ISSUER = "http://127.0.0.1:8090/";

/**
 * What shared/arbiter-keys.json says it is.
 */
export const SHARED_ABOUT = "The public keys of Guild Street's arbiter. Sellers and members seal their private terms to the enc key (tools/gen-member.mjs and tools/gen-arbiter-site.mjs do it for the sites in this repository); anyone checks a receipt with the sig key. The arbiter publishes the same set at GET /keys. At the top: the development keys, made by npm run keys:arbiter, used when \"use\" is \"local\". Under \"production\": the production keys, made by services/arbiter/scripts/production-keys.mjs outside the repository, used when \"use\" (or GUILD_USE) is \"production\". The private halves are never in the repository.";

/**
 * The "production" block before production keys exist.
 */
export const EMPTY_PRODUCTION = {
  about: "The production arbiter's public keys. Empty until services/arbiter/scripts/production-keys.mjs fills it (deploy/README.md, \"Production keys\").",
  issuer: "",
  keys: [],
};

/**
 * Write the public key set for the generator.
 *
 * :param keys: The imported keys.
 * :return: True when the file changed.
 */
async function writeSharedKeys(keys) {
  let current = null;
  try {
    current = await readFile(SHARED_KEYS, "utf8");
  } catch (error) {
    current = null;
  }
  let production = null;
  try {
    production = current === null ? null : JSON.parse(current).production || null;
  } catch (error) {
    production = null;
  }
  const text = `${JSON.stringify(Object.assign({
    about: SHARED_ABOUT,
    issuer: LOCAL_ISSUER,
  }, publicKeySet(keys), {production: production || EMPTY_PRODUCTION}), null, 2)}\n`;
  if (current === text) {
    return false;
  }
  await writeFile(SHARED_KEYS, text);
  return true;
}

/**
 * Run the script.
 *
 * :param argv: The arguments after the script name.
 * :return: The exit code.
 */
async function main(argv) {
  for (const arg of argv) {
    if (arg !== "--new") {
      console.error(`Unknown argument ${arg}. Usage: node services/arbiter/scripts/dev-keys.mjs [--new]`);
      return 2;
    }
  }
  const fresh = argv.includes("--new");
  let jwks = null;
  if (!fresh) {
    try {
      jwks = (await readKeyJwks({})).jwks;
      console.log(`Keeping the development keys in ${path.relative(process.cwd(), DEFAULT_KEYS_DIR)}/.`);
    } catch (error) {
      jwks = null;
    }
  }
  if (jwks === null) {
    jwks = await generateKeyJwks();
    await mkdir(DEFAULT_KEYS_DIR, {recursive: true, mode: 0o700});
    for (const [name, file] of Object.entries(KEY_FILES)) {
      await writeFile(path.join(DEFAULT_KEYS_DIR, file), `${JSON.stringify(jwks[name], null, 2)}\n`, {mode: 0o600});
    }
    console.log(`Made new development keys in ${path.relative(process.cwd(), DEFAULT_KEYS_DIR)}/ (ignored by services/arbiter/.gitignore).`);
  }
  const keys = await importArbiterKeys(jwks);
  const changed = await writeSharedKeys(keys);
  console.log(`sealing kid: ${keys.sealing.kid}`);
  console.log(`signing kid: ${keys.signing.kid}`);
  if (changed) {
    console.log(`wrote ${path.relative(process.cwd(), SHARED_KEYS)}. Run npm run build to seal every member's terms to this key.`);
  } else {
    console.log(`${path.relative(process.cwd(), SHARED_KEYS)} is up to date.`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
