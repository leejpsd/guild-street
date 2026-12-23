// Sign a receipt. verify.js checks it, with the same canonical form.
import { base64UrlEncode, canonicalJson, SIGNATURE_ALG, verifyReceipt } from "./verify.js";

export { verifyReceipt };

/**
 * Give a receipt payload its id: the first 16 bytes of the SHA-256 of its canonical JSON
 * without an id, as hex.
 *
 * :param payload: The receipt without id.
 * :param subtle: Optional SubtleCrypto.
 * :return: The id.
 */
export async function receiptId(payload, subtle = globalThis.crypto.subtle) {
  const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(payload))));
  return Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Sign a receipt payload with the arbiter's signing key: ECDSA P-256 with SHA-256 over the
 * UTF-8 bytes of its canonical JSON. Web Crypto writes the signature as r||s, 64 bytes.
 *
 * :param payload: The receipt.
 * :param signing: {privateKey, kid}.
 * :param subtle: Optional SubtleCrypto.
 * :return: {receipt, signature: {alg, kid, value}}.
 */
export async function signReceipt(payload, signing, subtle = globalThis.crypto.subtle) {
  const bytes = new TextEncoder().encode(canonicalJson(payload));
  const signature = await subtle.sign({name: "ECDSA", hash: "SHA-256"}, signing.privateKey, bytes);
  return {
    receipt: payload,
    signature: {
      alg: SIGNATURE_ALG,
      kid: signing.kid,
      value: base64UrlEncode(signature),
    },
  };
}
