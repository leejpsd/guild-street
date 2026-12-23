// Make the arbiter's production keys in a folder outside the repository, and publish
// their public halves under "production" in shared/arbiter-keys.json, so that a production
// build (GUILD_USE=production npm run build) seals every member and sample seller to them
// and pins them in every page.
//
// Usage, from the repository root (deploy/README.md, "Production keys"):
//   node services/arbiter/scripts/production-keys.mjs --out <folder outside the repository>
//
// The folder gets, each readable by this user only:
//   arbiter-private-key.json   {"sealing": <private JWK>, "signing": <private JWK>}: what
//                              ARBITER_PRIVATE_KEY holds. Keep it; back it up offline.
//   fly-secrets.env            one line, ARBITER_PRIVATE_KEY=<base64 of that file>, for
//                              "fly secrets import", which reads it from standard input
//
// When the folder already holds arbiter-private-key.json, it keeps those keys and only
// writes their public halves again (and fly-secrets.env if it is missing). It never makes
// new keys over old ones: delete the folder yourself to start again, then reseal (npm run
// build) and redeploy everything.
//
// It never prints a private key, and refuses a folder inside this repository, so the keys
// cannot be committed by accident. It prints the key ids (public thumbprints) and the
// paths only.
import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyJwks, importArbiterKeys, publicKeySet } from "../src/keys.js";
import { ARBITER_DIR, parsePrivateKeyValue } from "../src/node-keys.mjs";

/**
 * The repository root.
 */
const ROOT = path.resolve(ARBITER_DIR, "../..");

/**
 * The public key set the generators read.
 */
const SHARED_KEYS = path.join(ROOT, "shared/arbiter-keys.json");

/**
 * The addresses table, for the production arbiter's address.
 */
const ADDRESSES = path.join(ROOT, "shared/site-addresses.json");

/**
 * The file names in the output folder.
 */
export const OUTPUT_FILES = {
  keys: "arbiter-private-key.json",
  fly: "fly-secrets.env",
};

/**
 * Say whether a folder is inside (or is) another.
 *
 * :param folder: The folder, absolute.
 * :param parent: The other, absolute.
 * :return: True when inside.
 */
function isInside(folder, parent) {
  const relative = path.relative(parent, folder);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Resolve a folder that may not exist yet through its nearest existing parent, so a link
 * cannot hide that it is inside the repository.
 *
 * :param folder: The folder.
 * :return: Its real path.
 */
async function realFolder(folder) {
  const absolute = path.resolve(folder);
  const missing = [];
  let current = absolute;
  for (;;) {
    try {
      return path.join(await realpath(current), ...missing);
    } catch (error) {
      const parent = path.dirname(current);
      if (parent === current) {
        return absolute;
      }
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Write the production block of shared/arbiter-keys.json, keeping everything else.
 *
 * :param keys: The imported keys.
 * :param issuer: The production arbiter's address.
 * :param file: The shared key file.
 * :return: True when the file changed.
 */
export async function writeProductionBlock(keys, issuer, file = SHARED_KEYS) {
  const current = await readFile(file, "utf8");
  const shared = JSON.parse(current);
  shared.production = Object.assign({
    about: "The production arbiter's public keys, made by services/arbiter/scripts/production-keys.mjs. Its private halves are only in the production secret (ARBITER_PRIVATE_KEY) and the folder the script wrote, never in the repository.",
    issuer: issuer,
  }, publicKeySet(keys));
  const text = `${JSON.stringify(shared, null, 2)}\n`;
  if (text === current) {
    return false;
  }
  await writeFile(file, text);
  return true;
}

/**
 * Parse the command line.
 *
 * :param argv: The arguments after the script name.
 * :return: {out}.
 * :raises Error: On a bad command line.
 */
function parseArgs(argv) {
  const usage = "Usage: node services/arbiter/scripts/production-keys.mjs --out <folder outside the repository>";
  if (argv.length !== 2 || argv[0] !== "--out" || !argv[1]) {
    throw new Error(usage);
  }
  return {out: argv[1]};
}

/**
 * Run the script.
 *
 * :param argv: The arguments after the script name.
 * :param paths: {root, sharedKeys, addresses}: the repository and its two shared files.
 *   Tests point them at a scratch copy.
 * :return: The exit code.
 */
export async function main(argv, paths = {root: ROOT, sharedKeys: SHARED_KEYS, addresses: ADDRESSES}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const out = await realFolder(options.out);
  if (isInside(out, await realpath(paths.root))) {
    console.error(`${out} is inside this repository. Choose a folder outside it, such as "$HOME/.guildstreet-arbiter-keys", so the private keys can never be committed.`);
    return 2;
  }
  let issuer;
  try {
    issuer = JSON.parse(await readFile(paths.addresses, "utf8")).arbiter.production;
    new URL(issuer);
  } catch (error) {
    console.error("Cannot read \"arbiter.production\" from shared/site-addresses.json.");
    return 1;
  }
  await mkdir(out, {recursive: true, mode: 0o700});
  const keysFile = path.join(out, OUTPUT_FILES.keys);
  const flyFile = path.join(out, OUTPUT_FILES.fly);
  let jwks;
  let made = false;
  let exists = true;
  try {
    await stat(keysFile);
  } catch (error) {
    exists = false;
  }
  if (exists) {
    try {
      jwks = parsePrivateKeyValue(await readFile(keysFile, "utf8"));
    } catch (error) {
      console.error(`${keysFile} is not a production key file. Move it away, or choose another folder.`);
      return 1;
    }
    console.log(`Keeping the production keys in ${keysFile}.`);
  } else {
    jwks = await generateKeyJwks();
    await writeFile(keysFile, `${JSON.stringify(jwks)}\n`, {mode: 0o600, flag: "wx"});
    made = true;
    console.log(`Made new production keys: ${keysFile} (readable by you only).`);
  }
  let keys;
  try {
    keys = await importArbiterKeys(jwks);
  } catch (error) {
    console.error(`${keysFile} does not hold the arbiter's two private P-256 keys.`);
    return 1;
  }
  let flyExists = true;
  try {
    await stat(flyFile);
  } catch (error) {
    flyExists = false;
  }
  if (!flyExists) {
    const value = Buffer.from(JSON.stringify(jwks), "utf8").toString("base64");
    await writeFile(flyFile, `ARBITER_PRIVATE_KEY=${value}\n`, {mode: 0o600, flag: "wx"});
    console.log(`Wrote ${flyFile} for: fly secrets import < that file (readable by you only).`);
  }
  const changed = await writeProductionBlock(keys, issuer, paths.sharedKeys);
  console.log(`sealing kid: ${keys.sealing.kid}`);
  console.log(`signing kid: ${keys.signing.kid}`);
  console.log(changed
    ? "Wrote their public halves under \"production\" in shared/arbiter-keys.json."
    : "shared/arbiter-keys.json already has them under \"production\".");
  console.log(made
    ? "Next: GUILD_USE=production npm run build, to seal every site to them (deploy/README.md)."
    : "Nothing new to seal if the production build is already up to date.");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
