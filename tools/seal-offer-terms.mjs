// Seal a seller's private terms for its offer folder, repeatably, for
// tools/gen-arbiter-site.mjs.
//
// The sellers' seal tool (sites/arbiter/seal.html) seals in the seller's browser with a
// fresh random ephemeral key, which is what a real seller does. Guild Street's own sample
// sellers are sealed by the build instead, and a build must give the same file twice, or
// `npm run check` could never pass. So the ephemeral key is derived exactly as
// tools/seal-terms.mjs derives a member's (TermsSealer.ephemeralKey):
//
//   HMAC-SHA-256(sealSecret, canonical JSON of {format, kid, publicSha256, terms, block} || counter)
//
// where terms is the sealed part {handle, floor, concessions}, handle being the offer's
// id. sealSecret is 32 random bytes in the seller's private file
// (tools/sample-sellers/<id>.private.json); it never reaches a generated file. The
// envelope is the arbiter's own (services/arbiter/src/sealed-terms.js), bound to the offer's
// id and the digest of offer.json, so the arbiter opens it as any browser-sealed file.
import { readFile } from "node:fs/promises";
import { checkOffer, checkOfferTerms, sealablePart } from "../services/arbiter/src/offer-data.js";
import { publicDigest, SEAL_BLOCK, sealTerms, SEALED_FORMAT } from "../services/arbiter/src/sealed-terms.js";
import { canonicalJson } from "../services/arbiter/src/verify.js";
import { TermsSealer } from "./seal-terms.mjs";

/**
 * Seals sellers' private terms to the arbiter key in shared/arbiter-keys.json.
 */
export class OfferSealer {
  /**
   * Read and check a seller's private file against its offer.
   *
   * :param file: The private file's absolute path.
   * :param offer: The seller's offer, valid (checkOffer gives no problem).
   * :param name: The file's name from the repository root, for messages.
   * :return: The checked private terms, with their sealSecret.
   * :raises Error: When the file is missing, not JSON or not valid, naming each problem but
   *   no value.
   */
  static async readPrivate(file, offer, name) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      throw new Error(`cannot read ${name} (${error.code === "ENOENT" ? "it does not exist" : error.message}).`);
    }
    let terms;
    try {
      terms = JSON.parse(text);
    } catch (error) {
      throw new Error(`${name} is not JSON.`);
    }
    const problems = checkOfferTerms(terms, offer, {sealSecret: "allowed"});
    if (typeof terms.sealSecret !== "string") {
      problems.push("\"sealSecret\" is missing: 32 random bytes as base64url, for repeatable sealing.");
    }
    if (problems.length) {
      throw new Error(`${name}: ${problems.join(" ")}`);
    }
    return terms;
  }

  /**
   * Seal a seller's private terms for its folder.
   *
   * :param offer: The seller's offer, exactly as its offer.json holds it.
   * :param terms: Its checked private terms, with sealSecret (readPrivate()).
   * :param recipient: The arbiter's sealing key, a public JWK with kid and alg; by default
   *   the one in shared/arbiter-keys.json.
   * :return: The text of sealed-terms.json.
   * :raises Error: When the offer is not valid or the arbiter keys are not usable.
   */
  static async sealedFile(offer, terms, recipient = null) {
    const problems = checkOffer(offer);
    if (problems.length) {
      throw new Error(`offer.json for "${offer && offer.id}" is not valid: ${problems[0]}`);
    }
    const key = recipient || await TermsSealer.sealingKey();
    const sealed = sealablePart(terms);
    const context = canonicalJson({
      format: SEALED_FORMAT,
      kid: key.kid,
      publicSha256: await publicDigest(offer),
      terms: sealed,
      // How far the text is filled up (sealed-terms.js): another text needs another key.
      block: SEAL_BLOCK,
    });
    const envelope = await sealTerms(sealed, {
      publicData: offer,
      handle: offer.id,
      recipient: key,
      ephemeral: TermsSealer.ephemeralKey(terms.sealSecret, context),
    });
    return `${JSON.stringify(envelope, null, 2)}\n`;
  }
}
