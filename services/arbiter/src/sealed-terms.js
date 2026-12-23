// Sealed terms: a member's private terms, encrypted to one arbiter's public key and
// published as a plain file on the member's own site (sealed-terms.json).
//
// The Web Crypto API only, so sealing and opening run in Node and in a browser.
//
// Format "guild-sealed-terms/1" (ECIES with P-256, HKDF-SHA-256 and AES-256-GCM):
//
//   1. The sealer makes an ephemeral P-256 key pair (epk) and does ECDH with the
//      arbiter's sealing key: Z, 32 bytes.
//   2. HKDF-SHA-256 with IKM Z, salt "guild-sealed-terms/1" and info epk || recipient
//      (each the 65-byte uncompressed point) gives 44 bytes: a 32-byte AES key, then a
//      12-byte nonce. Each envelope has its own ephemeral key, so a key and nonce are
//      never used twice.
//   3. AES-256-GCM encrypts the canonical JSON of the terms, filled up with spaces to a
//      whole number of blocks (SEAL_BLOCK bytes), with a 128-bit tag. AES-GCM keeps the
//      length, and the file is public: without the filling, its length told how many digits
//      a limit has and which discounts are sealed. Spaces after JSON are still that JSON, so
//      envelopes sealed before 2026-12-22, without them, open the same way. The
//      additional authenticated data is the canonical JSON of
//      {alg, enc, format, handle, kid, publicSha256}, so the ciphertext is bound to the
//      member's handle, to the arbiter key, and to the member's public data:
//      publicSha256 is the SHA-256 (base64url) of the canonical JSON of member.json.
//      Presented for another handle, next to changed public data (another rate, other
//      hours), or with any header changed, it does not open.
//
// The envelope is JSON: {format, about, handle, kid, alg, enc, publicSha256,
// epk: {kty, crv, x, y}, ciphertext}. kid is the RFC 7638 thumbprint of the arbiter's
// sealing key. The opener never takes handle or publicSha256 from the envelope: it works
// them out from the member.json it read at the same address.
//
// A seller's offer is sealed the same way, byte for byte the same construction: handle is
// the offer's id and publicSha256 the digest of its offer.json (options.handle).
//
// This is not HPKE (RFC 9180), which is the standard for the same job; it is a short,
// fully stated construction from the primitives Web Crypto has.
import { base64UrlDecode, base64UrlEncode, canonicalJson } from "./verify.js";
import { publicPart, SEALING_ALG } from "./keys.js";

/**
 * The format name, also the HKDF salt.
 */
export const SEALED_FORMAT = "guild-sealed-terms/1";

/**
 * The key agreement and key derivation, as the envelope names them.
 */
export const SEAL_ALG = "ECDH-ES-P256+HKDF-SHA256";

/**
 * The content encryption, as the envelope names it.
 */
export const SEAL_ENC = "A256GCM";

/**
 * The largest ciphertext the arbiter opens, in base64url characters.
 */
export const MAX_CIPHERTEXT = 16384;

/**
 * The terms are filled up with spaces to a whole number of blocks of this many bytes before
 * they are sealed, so the length of the file says only which block they end in. One block
 * holds any member's terms and the terms of an offer with a couple of dozen items; how many
 * items an offer has is public.
 */
export const SEAL_BLOCK = 1024;

/**
 * The sentence every envelope carries for people who open the file.
 */
export const ABOUT = "Private terms, sealed. Only the arbiter that holds the private key for kid can open them. See the arbiter's README for the format.";

/**
 * A refusal to open an envelope. code is "format", "other-key", "wrong-handle", "stale"
 * or "cannot-open".
 */
export class SealedTermsError extends Error {
  /**
   * :param code: The kind of refusal.
   * :param message: What went wrong, with no part of the terms.
   */
  constructor(code, message) {
    super(message);
    this.name = "SealedTermsError";
    this.code = code;
  }
}

/**
 * Write a P-256 public key as its 65-byte uncompressed point.
 *
 * :param jwk: The key.
 * :return: 0x04 || x || y.
 * :raises TypeError: When x or y is not 32 bytes.
 */
export function rawPoint(jwk) {
  const x = base64UrlDecode(jwk.x);
  const y = base64UrlDecode(jwk.y);
  if (x.length !== 32 || y.length !== 32) {
    throw new TypeError("A P-256 key's x and y must be 32 bytes each.");
  }
  const raw = new Uint8Array(65);
  raw[0] = 4;
  raw.set(x, 1);
  raw.set(y, 33);
  return raw;
}

/**
 * Work out the digest that binds sealed terms to a member's public data.
 *
 * :param publicData: The member's public data, as in member.json.
 * :param subtle: Optional SubtleCrypto.
 * :return: SHA-256 of its canonical JSON, base64url.
 */
export async function publicDigest(publicData, subtle = globalThis.crypto.subtle) {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(publicData)));
  return base64UrlEncode(digest);
}

/**
 * Write the additional authenticated data for an envelope.
 *
 * :param handle: The member's handle.
 * :param kid: The arbiter sealing key's id.
 * :param publicSha256: The digest of the member's public data.
 * :return: The bytes.
 */
export function associatedData(handle, kid, publicSha256) {
  return new TextEncoder().encode(canonicalJson({
    alg: SEAL_ALG,
    enc: SEAL_ENC,
    format: SEALED_FORMAT,
    handle: handle,
    kid: kid,
    publicSha256: publicSha256,
  }));
}

/**
 * Derive the AES key and nonce from the shared secret.
 *
 * :param shared: Z, the ECDH shared secret.
 * :param epkRaw: The ephemeral public key, uncompressed.
 * :param recipientRaw: The arbiter's public key, uncompressed.
 * :param usage: "encrypt" or "decrypt".
 * :param subtle: SubtleCrypto.
 * :return: {key, iv}.
 */
async function deriveContentKey(shared, epkRaw, recipientRaw, usage, subtle) {
  const info = new Uint8Array(130);
  info.set(epkRaw, 0);
  info.set(recipientRaw, 65);
  const ikm = await subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]);
  const bits = new Uint8Array(await subtle.deriveBits(
    {name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(SEALED_FORMAT), info: info},
    ikm,
    352,
  ));
  const key = await subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, [usage]);
  return {key: key, iv: bits.slice(32, 44)};
}

/**
 * Return the name sealed terms are bound to: options.handle when given (an offer's id),
 * otherwise the public data's handle (a member's).
 *
 * :param options: {publicData, handle}.
 * :return: The name, or undefined.
 */
function handleOf(options) {
  if (options.handle !== undefined) {
    return options.handle;
  }
  return options.publicData ? options.publicData.handle : undefined;
}

/**
 * Write terms as the bytes that are sealed: canonical JSON, then spaces to the end of the
 * block (SEAL_BLOCK). Terms so long that a whole block would not open any more
 * (MAX_CIPHERTEXT) are filled up to that limit instead.
 *
 * :param terms: The terms.
 * :return: The bytes.
 */
export function sealedBytes(terms) {
  const text = new TextEncoder().encode(canonicalJson(terms));
  const most = Math.floor((MAX_CIPHERTEXT * 3) / 4) - 16;
  const length = Math.max(text.length, Math.min(Math.ceil(text.length / SEAL_BLOCK) * SEAL_BLOCK, most));
  const bytes = new Uint8Array(length).fill(0x20);
  bytes.set(text);
  return bytes;
}

/**
 * Seal terms to an arbiter's public key, for one member.
 *
 * :param terms: The terms, a JSON value. They are sealed as canonical JSON, filled up to a
 *   whole block (sealedBytes()).
 * :param options: {publicData, handle, recipient, ephemeral, subtle}. publicData is the
 *   member's public data exactly as their member.json will hold it (or a seller's offer
 *   exactly as their offer.json will hold it); its handle names the member. handle is
 *   optional: the name to bind instead, such as an offer's id. recipient is the arbiter's
 *   sealing key as a public JWK with its kid. ephemeral is an optional private P-256 JWK
 *   (with d, x and y) to use as the ephemeral key, for repeatable output; leave it out to
 *   make a fresh random one, as a browser would. A given key must be used for these terms,
 *   this data and this SEAL_BLOCK only: it fixes the AES key and nonce, and two different
 *   texts under the same ones are no longer secret.
 * :return: The envelope, a plain object.
 * :raises TypeError: When the public data or a key is not usable.
 */
export async function sealTerms(terms, options) {
  const subtle = options.subtle || globalThis.crypto.subtle;
  const handle = handleOf(options);
  if (typeof handle !== "string" || !handle) {
    throw new TypeError("sealTerms needs the member's public data, with its handle.");
  }
  const digest = await publicDigest(options.publicData, subtle);
  const recipient = options.recipient;
  if (!recipient || typeof recipient.kid !== "string" || (recipient.alg !== undefined && recipient.alg !== SEALING_ALG)) {
    throw new TypeError(`sealTerms needs the arbiter's sealing key, with its kid and alg ${SEALING_ALG}.`);
  }
  const recipientKey = await subtle.importKey("jwk", publicPart(recipient), {name: "ECDH", namedCurve: "P-256"}, false, []);
  let ephemeralPrivate;
  let epk;
  if (options.ephemeral) {
    const jwk = options.ephemeral;
    epk = publicPart(jwk);
    ephemeralPrivate = await subtle.importKey("jwk", {kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d}, {name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
  } else {
    const pair = await subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, true, ["deriveBits"]);
    epk = publicPart(await subtle.exportKey("jwk", pair.publicKey));
    ephemeralPrivate = pair.privateKey;
  }
  const shared = await subtle.deriveBits({name: "ECDH", public: recipientKey}, ephemeralPrivate, 256);
  const content = await deriveContentKey(shared, rawPoint(epk), rawPoint(recipient), "encrypt", subtle);
  const ciphertext = await subtle.encrypt(
    {name: "AES-GCM", iv: content.iv, additionalData: associatedData(handle, recipient.kid, digest), tagLength: 128},
    content.key,
    sealedBytes(terms),
  );
  return {
    format: SEALED_FORMAT,
    about: ABOUT,
    handle: handle,
    kid: recipient.kid,
    alg: SEAL_ALG,
    enc: SEAL_ENC,
    publicSha256: digest,
    epk: epk,
    ciphertext: base64UrlEncode(ciphertext),
  };
}

/**
 * Check an envelope's shape before trying to open it.
 *
 * :param envelope: The parsed sealed-terms.json.
 * :raises SealedTermsError: "format" when it is not a version 1 envelope.
 */
export function checkEnvelope(envelope) {
  const bad = (what) => new SealedTermsError("format", `The sealed terms are not a ${SEALED_FORMAT} envelope: ${what}.`);
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw bad("not a JSON object");
  }
  if (envelope.format !== SEALED_FORMAT) {
    throw bad("unknown format");
  }
  if (envelope.alg !== SEAL_ALG || envelope.enc !== SEAL_ENC) {
    throw bad("unknown algorithm");
  }
  if (typeof envelope.handle !== "string" || typeof envelope.kid !== "string" || typeof envelope.publicSha256 !== "string") {
    throw bad("no handle, kid or publicSha256");
  }
  const epk = envelope.epk;
  if (!epk || epk.kty !== "EC" || epk.crv !== "P-256" || typeof epk.x !== "string" || typeof epk.y !== "string") {
    throw bad("epk is not a P-256 public key");
  }
  if (typeof envelope.ciphertext !== "string" || envelope.ciphertext.length < 24 || envelope.ciphertext.length > MAX_CIPHERTEXT) {
    throw bad("no usable ciphertext");
  }
}

/**
 * Open an envelope for one member, with the arbiter's sealing key.
 *
 * The handle and the public digest come from the member's public data, which the arbiter
 * read at the same address, never from the envelope: terms sealed for one member do not
 * open as another's, nor next to public data other than the data they were sealed with.
 *
 * :param envelope: The parsed sealed-terms.json.
 * :param options: {publicData, handle, file, sealing: {privateKey, publicJwk, kid},
 *   subtle}. handle is optional, as for sealTerms (an offer's id). file names the public
 *   file in messages: "member.json" by default, "offer.json" for an offer.
 * :return: The terms.
 * :raises SealedTermsError: "format" for a malformed envelope, "other-key" when it is
 *   sealed to another arbiter key, "wrong-handle" when it names another member, "stale"
 *   when it was sealed with other public data, and "cannot-open" when it does not
 *   decrypt: changed after sealing, or bound to another member or other public data.
 */
export async function openTerms(envelope, options) {
  const subtle = options.subtle || globalThis.crypto.subtle;
  const sealing = options.sealing;
  const handle = handleOf(options);
  const file = options.file || "member.json";
  checkEnvelope(envelope);
  if (envelope.kid !== sealing.kid) {
    throw new SealedTermsError("other-key", "The terms are sealed to another arbiter's key.");
  }
  if (envelope.handle !== handle) {
    throw new SealedTermsError("wrong-handle", `The sealed terms are for "${envelope.handle}", not "${handle}".`);
  }
  const digest = await publicDigest(options.publicData, subtle);
  if (envelope.publicSha256 !== digest) {
    throw new SealedTermsError("stale", `The sealed terms for "${handle}" were sealed with other public data: ${file} changed after sealing, so they must be sealed again.`);
  }
  let plain;
  try {
    const epkRaw = rawPoint(envelope.epk);
    const epkKey = await subtle.importKey("jwk", publicPart(envelope.epk), {name: "ECDH", namedCurve: "P-256"}, false, []);
    const shared = await subtle.deriveBits({name: "ECDH", public: epkKey}, sealing.privateKey, 256);
    const content = await deriveContentKey(shared, epkRaw, rawPoint(sealing.publicJwk), "decrypt", subtle);
    plain = await subtle.decrypt(
      {name: "AES-GCM", iv: content.iv, additionalData: associatedData(handle, sealing.kid, digest), tagLength: 128},
      content.key,
      base64UrlDecode(envelope.ciphertext),
    );
  } catch (error) {
    throw new SealedTermsError("cannot-open", `The sealed terms do not open for "${handle}": they were sealed for another member or changed after sealing.`);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(plain));
  } catch (error) {
    throw new SealedTermsError("cannot-open", "The sealed terms open, but they are not JSON.");
  }
}
