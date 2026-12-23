// The arbiter's two key pairs, with the Web Crypto API only, so this runs in Node and in a
// browser: one P-256 ECDH pair that members seal their private terms to, and one P-256
// ECDSA pair that signs receipts. Each key's id (kid) is its RFC 7638 JWK thumbprint, so
// anyone can check that a kid belongs to a key.
//
// Loading keys from files or the environment is Node-only: see node-keys.mjs.
import { base64UrlEncode, canonicalJson } from "./verify.js";

/**
 * The algorithm name the sealing key carries in the published key set. sealed-terms.js
 * says what it means.
 */
export const SEALING_ALG = "ECDH-ES-P256+HKDF-SHA256+A256GCM";

/**
 * The algorithm the signing key carries: ECDSA P-256 with SHA-256.
 */
export const SIGNING_ALG = "ES256";

/**
 * Keep only a P-256 key's public members.
 *
 * :param jwk: A P-256 JWK, public or private.
 * :return: {kty, crv, x, y}.
 * :raises TypeError: When it is not a P-256 key.
 */
export function publicPart(jwk) {
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    throw new TypeError("Expected a P-256 JWK with kty EC, crv P-256, x and y.");
  }
  return {kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y};
}

/**
 * Work out a P-256 key's RFC 7638 thumbprint: SHA-256 over the canonical JSON of its
 * required public members, base64url.
 *
 * :param jwk: The key, public or private.
 * :param subtle: Optional SubtleCrypto.
 * :return: The thumbprint, used as the kid.
 */
export async function thumbprint(jwk, subtle = globalThis.crypto.subtle) {
  const text = canonicalJson(publicPart(jwk));
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return base64UrlEncode(digest);
}

/**
 * Make a new pair of development keys.
 *
 * :param subtle: Optional SubtleCrypto.
 * :return: {sealing, signing}: each a private JWK with kty, crv, x, y and d.
 */
export async function generateKeyJwks(subtle = globalThis.crypto.subtle) {
  const sealing = await subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, true, ["deriveBits"]);
  const signing = await subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, true, ["sign", "verify"]);
  const clean = (jwk) => ({kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d});
  return {
    sealing: clean(await subtle.exportKey("jwk", sealing.privateKey)),
    signing: clean(await subtle.exportKey("jwk", signing.privateKey)),
  };
}

/**
 * Turn the two private JWKs into the keys the arbiter works with. The private keys are
 * imported as not extractable.
 *
 * :param jwks: {sealing, signing}, each a private P-256 JWK.
 * :param subtle: Optional SubtleCrypto.
 * :return: {sealing: {privateKey, publicJwk, kid}, signing: {privateKey, publicJwk, kid}}.
 * :raises TypeError: When a key is not a private P-256 JWK.
 */
export async function importArbiterKeys(jwks, subtle = globalThis.crypto.subtle) {
  for (const name of ["sealing", "signing"]) {
    const jwk = jwks && jwks[name];
    publicPart(jwk);
    if (typeof jwk.d !== "string") {
      throw new TypeError(`The ${name} key has no private part (d).`);
    }
  }
  const strip = (jwk) => ({kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d});
  const sealingKey = await subtle.importKey("jwk", strip(jwks.sealing), {name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
  const signingKey = await subtle.importKey("jwk", strip(jwks.signing), {name: "ECDSA", namedCurve: "P-256"}, false, ["sign"]);
  return {
    sealing: {
      privateKey: sealingKey,
      publicJwk: publicPart(jwks.sealing),
      kid: await thumbprint(jwks.sealing, subtle),
    },
    signing: {
      privateKey: signingKey,
      publicJwk: publicPart(jwks.signing),
      kid: await thumbprint(jwks.signing, subtle),
    },
  };
}

/**
 * Write the public key set the arbiter publishes.
 *
 * :param keys: The keys from importArbiterKeys().
 * :return: {keys: [sealing, signing]}, each with kid, use and alg.
 */
export function publicKeySet(keys) {
  return {
    keys: [
      Object.assign({}, keys.sealing.publicJwk, {kid: keys.sealing.kid, use: "enc", alg: SEALING_ALG}),
      Object.assign({}, keys.signing.publicJwk, {kid: keys.signing.kid, use: "sig", alg: SIGNING_ALG}),
    ],
  };
}

/**
 * Find the sealing key in a published key set.
 *
 * :param keySet: {keys: [...]}.
 * :return: The JWK with use "enc" and the sealing algorithm, or null.
 */
export function sealingKeyOf(keySet) {
  for (const key of (keySet && Array.isArray(keySet.keys)) ? keySet.keys : []) {
    if (key && key.use === "enc" && key.alg === SEALING_ALG) {
      return key;
    }
  }
  return null;
}
