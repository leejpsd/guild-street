// Seal a member's private terms for their site, repeatably, for tools/gen-member.mjs.
//
// The envelope format and the sealing itself are the arbiter's
// (services/arbiter/src/sealed-terms.js). Sealing needs one random ephemeral key per
// envelope; a build must give the same file twice, or `npm run check` could never pass.
// So the ephemeral key is derived, not drawn: its private scalar is
//
//   HMAC-SHA-256(sealSecret, canonical JSON of {format, kid, publicSha256, terms, block} || counter)
//
// taking the first counter (0, 1, ...) that gives a valid P-256 scalar. sealSecret is 32
// random bytes in the member's own members/private/<handle>.json. The same terms, public
// data and arbiter key give the same file; any change gives a new ephemeral key, so an
// AES key and nonce are never reused. block is the size the text is filled up to before it is
// sealed (SEAL_BLOCK): a change there changes the text, so it must change the key as well. Without sealSecret, anyone could derive the same key
// from guessed terms and check a guess against the published file; with it, the file
// says nothing about the terms. sealSecret is as private as the terms beside it.
//
// The arbiter does not care how the ephemeral key was chosen: a browser can seal with a
// random one, and the arbiter opens both the same way.
import { createECDH, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sealingKeyOf } from "../services/arbiter/src/keys.js";
import { checkPrivateTerms, sealablePart } from "../services/arbiter/src/private-terms.js";
import { publicDigest, SEAL_BLOCK, sealTerms, SEALED_FORMAT } from "../services/arbiter/src/sealed-terms.js";
import { base64UrlDecode, base64UrlEncode, canonicalJson } from "../services/arbiter/src/verify.js";

/**
 * The repository root: the folder above tools/.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The order of the P-256 group.
 */
const P256_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");

/**
 * Seals members' private terms to the arbiter key in shared/arbiter-keys.json.
 */
export class TermsSealer {
  /**
   * Where members' private terms are.
   */
  static PRIVATE_DIR = path.join(ROOT, "members/private");

  /**
   * The arbiter's public key set.
   */
  static KEYS_FILE = path.join(ROOT, "shared/arbiter-keys.json");

  /**
   * The sealing key, read once.
   */
  static recipient = null;

  /**
   * Read the arbiter's sealing key from shared/arbiter-keys.json.
   *
   * :return: The public JWK with kid and alg.
   * :raises Error: When the file is missing or holds no sealing key.
   */
  static async sealingKey() {
    if (TermsSealer.recipient === null) {
      let keySet;
      try {
        keySet = JSON.parse(await readFile(TermsSealer.KEYS_FILE, "utf8"));
      } catch (error) {
        throw new Error(`cannot read shared/arbiter-keys.json (${error.code === "ENOENT" ? "it does not exist" : error.message}). Run npm run keys:arbiter.`);
      }
      const key = sealingKeyOf(keySet);
      if (key === null) {
        throw new Error("shared/arbiter-keys.json has no sealing key (use \"enc\"). Run npm run keys:arbiter.");
      }
      TermsSealer.recipient = key;
    }
    return TermsSealer.recipient;
  }

  /**
   * Read and check a member's private file.
   *
   * :param data: The member's validated public data.
   * :return: The checked private file, or null when the member has none.
   * :raises Error: When the file is not valid, naming each problem but no value.
   */
  static async readPrivate(data) {
    let text;
    try {
      text = await readFile(path.join(TermsSealer.PRIVATE_DIR, `${data.handle}.json`), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") {
        return null;
      }
      throw error;
    }
    let terms;
    try {
      terms = JSON.parse(text);
    } catch (error) {
      throw new Error(`members/private/${data.handle}.json is not JSON.`);
    }
    const problems = checkPrivateTerms(terms, {handle: data.handle, currency: data.rate.currency, sealSecret: "required"});
    if (problems.length) {
      throw new Error(`members/private/${data.handle}.json: ${problems.join(" ")}`);
    }
    return terms;
  }

  /**
   * Derive the ephemeral key for one envelope.
   *
   * :param secret: The member's sealSecret, base64url.
   * :param context: The canonical JSON that names the envelope's content.
   * :return: A private P-256 JWK.
   */
  static ephemeralKey(secret, context) {
    for (let counter = 0; counter < 256; counter += 1) {
      const scalar = createHmac("sha256", Buffer.from(base64UrlDecode(secret)))
        .update(context, "utf8")
        .update(Buffer.from([counter]))
        .digest();
      const value = BigInt(`0x${scalar.toString("hex")}`);
      if (value === 0n || value >= P256_ORDER) {
        continue;
      }
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(scalar);
      const point = ecdh.getPublicKey();
      return {
        kty: "EC",
        crv: "P-256",
        x: base64UrlEncode(point.subarray(1, 33)),
        y: base64UrlEncode(point.subarray(33, 65)),
        d: base64UrlEncode(scalar),
      };
    }
    throw new Error("no valid P-256 scalar in 256 tries.");
  }

  /**
   * Seal a member's private terms for their site.
   *
   * :param data: The member's validated public data, exactly as member.json holds it.
   * :return: The text of sealed-terms.json, or null when the member has no private file.
   * :raises Error: When the private file or the arbiter keys are not usable.
   */
  static async sealedFile(data) {
    const terms = await TermsSealer.readPrivate(data);
    if (terms === null) {
      return null;
    }
    const recipient = await TermsSealer.sealingKey();
    const sealed = sealablePart(terms);
    const context = canonicalJson({
      format: SEALED_FORMAT,
      kid: recipient.kid,
      publicSha256: await publicDigest(data),
      terms: sealed,
      // How far the text is filled up (sealed-terms.js): another text needs another key.
      block: SEAL_BLOCK,
    });
    const envelope = await sealTerms(sealed, {
      publicData: data,
      recipient: recipient,
      ephemeral: TermsSealer.ephemeralKey(terms.sealSecret, context),
    });
    return `${JSON.stringify(envelope, null, 2)}\n`;
  }
}
