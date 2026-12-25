// Check a Guild Street arbiter receipt offline, with the arbiter's published public key.
//
// One file with no imports: it runs in Node 22 and in any browser with the Web Crypto API.
// Copy it next to a page, import verifyReceipt, and pass the receipt and the arbiter's key
// set (GET /keys on the arbiter, or shared/arbiter-keys.json in this repository).
//
// A receipt is {receipt, signature}. The signature is ECDSA P-256 with SHA-256 ("ES256"),
// 64 bytes r||s, base64url, over the UTF-8 bytes of canonicalJson(receipt). canonicalJson
// is RFC 8785 (JSON Canonicalization Scheme) for the values receipts hold: objects with
// keys sorted by UTF-16 code units, no whitespace, and strings and numbers as
// JSON.stringify writes them. The arbiter signs with the same function, so a receipt that
// passes here is byte for byte what the arbiter signed.

/**
 * The receipt format the arbiter writes (rules version 3: version 2's per-package dates,
 * what is not covered, the requested deadline and the public total, and a deal's discount,
 * its step and the sentence saying how it was set).
 */
export const RECEIPT_FORMAT = "guild-arbiter-receipt/3";

/**
 * The receipt format POST /deal writes (rules version 4: any sellers, a bundle of up to
 * four settled together, the nonce the caller sent, and the sellers each term applies to).
 */
export const DEAL_RECEIPT_FORMAT = "guild-arbiter-receipt/4";

/**
 * The receipt formats this file checks. The signature covers the whole receipt, so the
 * check is the same for all; version 1 and 2 receipts stay checkable. Check the format
 * yourself too: accept only the ones your page expects.
 */
export const RECEIPT_FORMATS = ["guild-arbiter-receipt/1", "guild-arbiter-receipt/2", "guild-arbiter-receipt/3", DEAL_RECEIPT_FORMAT];

/**
 * The only signature algorithm receipts use.
 */
export const SIGNATURE_ALG = "ES256";

/**
 * Write a JSON value in its one canonical form (RFC 8785 for these values).
 *
 * :param value: null, a boolean, a finite number, a string, an array or a plain object.
 * :return: The canonical JSON text.
 * :raises TypeError: For undefined, a function, a symbol, a bigint or a number that is not
 *   finite, anywhere in the value.
 */
export function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("canonicalJson: numbers must be finite.");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const key of keys) {
      if (value[key] === undefined) {
        throw new TypeError(`canonicalJson: "${key}" is undefined.`);
      }
      parts.push(`${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    }
    return `{${parts.join(",")}}`;
  }
  throw new TypeError(`canonicalJson: cannot write a ${typeof value}.`);
}

/**
 * Encode bytes as base64url with no padding (RFC 4648 section 5).
 *
 * :param bytes: A Uint8Array or ArrayBuffer.
 * :return: The text.
 */
export function base64UrlEncode(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let index = 0; index < view.length; index += 1) {
    binary += String.fromCharCode(view[index]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Decode base64url with no padding.
 *
 * :param text: The text.
 * :return: The bytes, as a Uint8Array.
 * :raises TypeError: When the text is not base64url.
 */
export function base64UrlDecode(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) {
    throw new TypeError("Not base64url text.");
  }
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Find the signing key a receipt names in a key set.
 *
 * :param keySet: {keys: [...]}, a list of JWKs, or one JWK.
 * :param kid: The key id the signature names.
 * :return: The JWK, or null.
 */
function findKey(keySet, kid) {
  let keys = [];
  if (Array.isArray(keySet)) {
    keys = keySet;
  } else if (keySet && Array.isArray(keySet.keys)) {
    keys = keySet.keys;
  } else if (keySet && typeof keySet === "object") {
    keys = [keySet];
  }
  for (const key of keys) {
    if (key && key.kid === kid && key.kty === "EC" && key.crv === "P-256" && (key.use === undefined || key.use === "sig")) {
      return key;
    }
  }
  return null;
}

/**
 * Check a receipt's signature with the arbiter's public key.
 *
 * It answers only whether the arbiter that holds this key signed exactly this receipt.
 * Whether to trust that arbiter, and its key set, is the caller's choice.
 *
 * :param signed: {receipt, signature: {alg, kid, value}}, as the arbiter returned it.
 * :param keySet: The arbiter's public keys: {keys: [...]}, a list of JWKs, or one JWK.
 * :param subtle: Optional SubtleCrypto; the global one by default.
 * :return: {ok: true, receipt} when the signature is good, or {ok: false, reason}. The
 *   receipt is a copy, parsed from the exact text the signature was checked over, so a
 *   change to signed during or after the check does not reach it.
 */
export async function verifyReceipt(signed, keySet, subtle = globalThis.crypto.subtle) {
  if (!signed || typeof signed !== "object" || !signed.receipt || typeof signed.receipt !== "object" || !signed.signature) {
    return {ok: false, reason: "This is not a receipt: it needs receipt and signature."};
  }
  const signature = signed.signature;
  if (signature.alg !== SIGNATURE_ALG) {
    return {ok: false, reason: `The signature must be ${SIGNATURE_ALG}.`};
  }
  if (!RECEIPT_FORMATS.includes(signed.receipt.format)) {
    return {ok: false, reason: `The receipt must be ${RECEIPT_FORMATS.join(" or ")}.`};
  }
  const jwk = findKey(keySet, signature.kid);
  if (jwk === null) {
    return {ok: false, reason: "No key in the key set matches the signature's kid."};
  }
  let bytes;
  try {
    bytes = base64UrlDecode(signature.value);
  } catch (error) {
    return {ok: false, reason: "The signature is not base64url."};
  }
  if (bytes.length !== 64) {
    return {ok: false, reason: "The signature must be 64 bytes."};
  }
  let text;
  try {
    text = canonicalJson(signed.receipt);
  } catch (error) {
    return {ok: false, reason: `The receipt cannot be written canonically: ${error.message}`};
  }
  let key;
  try {
    key = await subtle.importKey(
      "jwk",
      {kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y},
      {name: "ECDSA", namedCurve: "P-256"},
      false,
      ["verify"],
    );
  } catch (error) {
    return {ok: false, reason: "The key is not a P-256 public key."};
  }
  const good = await subtle.verify({name: "ECDSA", hash: "SHA-256"}, key, bytes, new TextEncoder().encode(text));
  if (!good) {
    return {ok: false, reason: "The signature does not match this receipt: it was changed, or another key signed it."};
  }
  return {ok: true, receipt: JSON.parse(text)};
}
