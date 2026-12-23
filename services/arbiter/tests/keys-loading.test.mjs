// Where the server's private keys come from: ARBITER_PRIVATE_KEY (JSON or base64), the
// pair of variables, ARBITER_KEYS_DIR, the development folder, or nowhere (it refuses to
// start). And scripts/production-keys.mjs, which makes production keys outside the
// repository and publishes only their public halves. No message may quote a key.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { generateKeyJwks, thumbprint } from "../src/keys.js";
import { KEY_FILES, loadArbiterKeys, parsePrivateKeyValue, readKeyJwks } from "../src/node-keys.mjs";
import { main as productionKeys, OUTPUT_FILES } from "../scripts/production-keys.mjs";

/**
 * The server script.
 */
const SERVER = fileURLToPath(new URL("../server.mjs", import.meta.url));

/**
 * Make a scratch folder, removed after the test.
 *
 * :param t: The test context.
 * :return: Its path.
 */
async function scratch(t) {
  const folder = await mkdtemp(path.join(os.tmpdir(), "arbiter-keys-"));
  t.after(() => rm(folder, {recursive: true, force: true}));
  return folder;
}

/**
 * Collect every private value ("d") of a key pair.
 *
 * :param jwks: {sealing, signing}.
 * :return: The secrets.
 */
function secrets(jwks) {
  return [jwks.sealing.d, jwks.signing.d];
}

test("ARBITER_PRIVATE_KEY, as JSON or base64, comes first; a pair of variables, a folder, or the default folder after it", async (t) => {
  const jwks = await generateKeyJwks();
  const kid = await thumbprint(jwks.sealing);
  const json = JSON.stringify(jwks);
  const base64 = Buffer.from(json).toString("base64");
  const base64url = Buffer.from(json).toString("base64url");
  for (const value of [json, base64, base64url, `\n${base64}\n`]) {
    const loaded = await loadArbiterKeys({ARBITER_PRIVATE_KEY: value}, "/nonexistent");
    assert.equal(loaded.source, "ARBITER_PRIVATE_KEY");
    assert.equal(loaded.keys.sealing.kid, kid);
  }
  // The pair, as before.
  const pair = await loadArbiterKeys({ARBITER_SEALING_KEY: JSON.stringify(jwks.sealing), ARBITER_SIGNING_KEY: JSON.stringify(jwks.signing)}, "/nonexistent");
  assert.equal(pair.keys.sealing.kid, kid);
  // A folder, given or default.
  const folder = await scratch(t);
  for (const [name, file] of Object.entries(KEY_FILES)) {
    await writeFile(path.join(folder, file), JSON.stringify(jwks[name]));
  }
  assert.equal((await loadArbiterKeys({ARBITER_KEYS_DIR: folder}, "/nonexistent")).source, folder);
  assert.equal((await loadArbiterKeys({}, folder)).keys.signing.kid, await thumbprint(jwks.signing));
  // ARBITER_PRIVATE_KEY wins over a folder.
  const other = await generateKeyJwks();
  assert.equal((await loadArbiterKeys({ARBITER_PRIVATE_KEY: JSON.stringify(other), ARBITER_KEYS_DIR: folder})).keys.sealing.kid, await thumbprint(other.sealing));
});

test("missing or broken keys: an error that says what to do and never quotes a key", async (t) => {
  const jwks = await generateKeyJwks();
  const hidden = secrets(jwks);
  const refuse = async (env, defaultDir, pattern) => {
    await assert.rejects(loadArbiterKeys(env, defaultDir), (error) => {
      assert.match(error.message, pattern);
      for (const secret of hidden) {
        assert.ok(!error.message.includes(secret), "the message quotes a private key");
      }
      return true;
    });
  };
  const empty = await scratch(t);
  await refuse({}, empty, /does not exist\. For development, run: npm run keys:arbiter\. In production, set ARBITER_PRIVATE_KEY or ARBITER_KEYS_DIR\./);
  await refuse({ARBITER_KEYS_DIR: empty}, "/x", /Check ARBITER_KEYS_DIR/);
  await refuse({ARBITER_PRIVATE_KEY: "not a key"}, empty, /must be the JSON/);
  await refuse({ARBITER_PRIVATE_KEY: JSON.stringify({sealing: jwks.sealing})}, empty, /must be the JSON/);
  // Broken JSON that contains a key's text: the parser's message would quote it.
  await refuse({ARBITER_PRIVATE_KEY: `${JSON.stringify(jwks)}}`}, empty, /must be the JSON/);
  await refuse({ARBITER_PRIVATE_KEY: JSON.stringify(jwks), ARBITER_SEALING_KEY: "{}"}, empty, /not both/);
  await refuse({ARBITER_SEALING_KEY: JSON.stringify(jwks.sealing)}, empty, /both/);
  await refuse({ARBITER_SEALING_KEY: `${JSON.stringify(jwks.sealing)}x`, ARBITER_SIGNING_KEY: JSON.stringify(jwks.signing)}, empty, /must each be a JWK/);
  const broken = await scratch(t);
  await writeFile(path.join(broken, KEY_FILES.sealing), `${JSON.stringify(jwks.sealing)},`);
  await writeFile(path.join(broken, KEY_FILES.signing), JSON.stringify(jwks.signing));
  await refuse({ARBITER_KEYS_DIR: broken}, empty, /is not JSON/);
  // Public keys only: not the arbiter's private keys.
  const publicOnly = {sealing: Object.assign({}, jwks.sealing, {d: undefined}), signing: jwks.signing};
  await refuse({ARBITER_PRIVATE_KEY: JSON.stringify(publicOnly)}, empty, /not the arbiter's two private P-256 keys/);
  assert.deepEqual(Object.keys(parsePrivateKeyValue(JSON.stringify(jwks))), ["sealing", "signing"]);
  assert.equal((await readKeyJwks({ARBITER_PRIVATE_KEY: JSON.stringify(jwks)})).source, "ARBITER_PRIVATE_KEY");
});

test("the server refuses to start without keys", async (t) => {
  const empty = await scratch(t);
  const run = spawnSync(process.execPath, [SERVER, "--port", "0", "--no-site"], {
    encoding: "utf8",
    env: {PATH: process.env.PATH, ARBITER_KEYS_DIR: empty},
    timeout: 20000,
  });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /^The arbiter does not start without its keys\. Cannot read the sealing key/);
});

test("production keys: made outside the repository, readable by their owner only, only public halves published, never printed", async (t) => {
  // A scratch repository with the two shared files.
  const repo = await scratch(t);
  await mkdir(path.join(repo, "shared"));
  const sharedKeys = path.join(repo, "shared/arbiter-keys.json");
  const addresses = path.join(repo, "shared/site-addresses.json");
  const before = {about: "x", issuer: "http://127.0.0.1:8090/", keys: [{kid: "dev"}], production: {about: "y", issuer: "", keys: []}};
  await writeFile(sharedKeys, `${JSON.stringify(before, null, 2)}\n`);
  await writeFile(addresses, JSON.stringify({arbiter: {local: "http://127.0.0.1:8090/", production: "https://arbiter.guildstreet.site/"}}));
  const paths = {root: repo, sharedKeys: sharedKeys, addresses: addresses};
  const printed = [];
  const log = console.log;
  const error = console.error;
  console.log = (line) => printed.push(String(line));
  console.error = (line) => printed.push(String(line));
  let out;
  try {
    // Inside the repository: refused.
    assert.equal(await productionKeys(["--out", path.join(repo, "keys")], paths), 2);
    assert.equal(await productionKeys([], paths), 2);
    out = path.join(await scratch(t), "keys");
    assert.equal(await productionKeys(["--out", out], paths), 0);
    // A second run keeps the keys.
    assert.equal(await productionKeys(["--out", out], paths), 0);
  } finally {
    console.log = log;
    console.error = error;
  }
  const keysFile = path.join(out, OUTPUT_FILES.keys);
  const flyFile = path.join(out, OUTPUT_FILES.fly);
  const jwks = JSON.parse(await readFile(keysFile, "utf8"));
  assert.equal((await stat(keysFile)).mode & 0o777, 0o600);
  assert.equal((await stat(flyFile)).mode & 0o777, 0o600);
  assert.equal((await stat(out)).mode & 0o777, 0o700);
  // The secret for fly secrets import loads to the same keys.
  const line = (await readFile(flyFile, "utf8")).trim();
  assert.match(line, /^ARBITER_PRIVATE_KEY=[A-Za-z0-9+/=]+$/);
  const loaded = await loadArbiterKeys({ARBITER_PRIVATE_KEY: line.slice("ARBITER_PRIVATE_KEY=".length)});
  // Only the production block changed, with public halves and the production issuer.
  const after = JSON.parse(await readFile(sharedKeys, "utf8"));
  assert.deepEqual(Object.assign({}, after, {production: null}), Object.assign({}, before, {production: null}));
  assert.equal(after.production.issuer, "https://arbiter.guildstreet.site/");
  assert.deepEqual(after.production.keys.map((key) => [key.use, key.kid]), [["enc", loaded.keys.sealing.kid], ["sig", loaded.keys.signing.kid]]);
  for (const key of after.production.keys) {
    assert.equal(Object.hasOwn(key, "d"), false);
  }
  // Nothing printed holds a private value.
  const text = printed.join("\n");
  for (const secret of secrets(jwks)) {
    assert.ok(!text.includes(secret));
    assert.ok(!JSON.stringify(after).includes(secret));
  }
  assert.ok(!text.includes(line.slice("ARBITER_PRIVATE_KEY=".length)));
  assert.match(text, /Keeping the production keys/);
  assert.match(text, /is inside this repository/);
});
