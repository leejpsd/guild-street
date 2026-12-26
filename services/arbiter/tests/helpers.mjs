// Shared setup for the arbiter's tests: keys made in memory, member sites served from a
// map instead of the network, and a pinned clock.
import { readFile } from "node:fs/promises";
import { MemoryAttemptCounter } from "../src/attempts.js";
import { generateKeyJwks, importArbiterKeys, publicKeySet, sealingKeyOf } from "../src/keys.js";
import { sealablePart } from "../src/private-terms.js";
import { receiptId } from "../src/receipt.js";
import { sealTerms } from "../src/sealed-terms.js";

/**
 * The repository root.
 */
export const ROOT = new URL("../../../", import.meta.url);

/**
 * The tests' moment: Tue, Dec 1, 2026 at 03:00 UTC. It is Dec 1 in Seoul (12:00), Lisbon
 * (03:00) and UTC−12 (Nov 30, 15:00), so a deadline of Nov 30 is still today somewhere.
 */
export const NOW = Date.parse("2026-12-01T03:00:00Z");

/**
 * The arbiter address receipts name in tests.
 */
export const ISSUER = "http://arbiter.test/";

/**
 * Make a fresh pair of arbiter keys.
 *
 * :return: The imported keys, with jwks (the private JWKs) and keySet (the public set).
 */
export async function makeKeys() {
  const jwks = await generateKeyJwks();
  const keys = await importArbiterKeys(jwks);
  return Object.assign(keys, {jwks: jwks, keySet: publicKeySet(keys)});
}

/**
 * Read a sample member's public data and private terms from members/.
 *
 * :param handle: A sample member's handle, such as "mina".
 * :return: {data, terms}. terms is the sealable part, without sealSecret, or null for a
 *   member with no private file (JP: the owner's own page has no sealed terms, because the
 *   owner runs the arbiter).
 */
export async function sample(handle) {
  const data = JSON.parse(await readFile(new URL(`members/data/${handle}.json`, ROOT), "utf8"));
  let text;
  try {
    text = await readFile(new URL(`members/private/${handle}.json`, ROOT), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return {data: data, terms: null};
    }
    throw error;
  }
  return {data: data, terms: sealablePart(JSON.parse(text))};
}

/**
 * A set of member sites served from memory.
 */
export class FakeWeb {
  constructor() {
    this.files = new Map();
    this.fetched = [];
    this.fetchJson = this.fetchJson.bind(this);
  }

  /**
   * Publish a member's site: member.json and, with terms, sealed-terms.json.
   *
   * :param site: The site address, ending in "/".
   * :param data: The public data.
   * :param terms: The private terms to seal, or null.
   * :param keys: The arbiter keys to seal to.
   * :return: The envelope, or null.
   */
  async publish(site, data, terms, keys) {
    this.files.set(`${site}member.json`, structuredClone(data));
    if (terms === null) {
      this.files.delete(`${site}sealed-terms.json`);
      return null;
    }
    const envelope = await sealTerms(terms, {publicData: data, recipient: sealingKeyOf(keys.keySet)});
    this.files.set(`${site}sealed-terms.json`, envelope);
    return envelope;
  }

  /**
   * Publish a seller's offer folder: offer.json and, with terms, sealed-terms.json, sealed
   * to the offer's id and offer.json as the seal tool would (a fresh random ephemeral key).
   *
   * :param site: The folder's address, ending in "/".
   * :param offer: The offer.
   * :param terms: The private terms to seal ({handle, floor, concessions}), or null.
   * :param keys: The arbiter keys to seal to.
   * :return: The envelope, or null.
   */
  async publishOffer(site, offer, terms, keys) {
    this.files.set(`${site}offer.json`, structuredClone(offer));
    if (terms === null) {
      this.files.delete(`${site}sealed-terms.json`);
      return null;
    }
    const envelope = await sealTerms(terms, {publicData: offer, handle: offer.id, recipient: sealingKeyOf(keys.keySet)});
    this.files.set(`${site}sealed-terms.json`, envelope);
    return envelope;
  }

  /**
   * Answer a read as a member's site would.
   *
   * :param url: The address.
   * :return: {status, json}.
   */
  async fetchJson(url) {
    this.fetched.push(url);
    if (!this.files.has(url)) {
      return {status: 404, json: null};
    }
    return {status: 200, json: structuredClone(this.files.get(url))};
  }
}

/**
 * Make the core's dependencies.
 *
 * :param keys: The arbiter keys.
 * :param web: A FakeWeb.
 * :param options: {now, attempts}.
 * :return: The deps for settle().
 */
export function makeDeps(keys, web, options = {}) {
  return {
    now: () => (options.now === undefined ? NOW : options.now),
    fetchJson: web.fetchJson,
    keys: keys,
    attempts: options.attempts || new MemoryAttemptCounter({limit: 1000}),
    issuer: ISSUER,
  };
}

/**
 * The two sample members' addresses in tests.
 */
export const MINA = "http://mina.test/";
export const TOMAS = "http://tomas.test/";

/**
 * Publish both sample members.
 *
 * :param keys: The arbiter keys.
 * :param changes: Optional {mina: {data, terms}, tomas: {...}} with fields to replace.
 * :return: {web, mina, tomas}.
 */
export async function sampleWeb(keys, changes = {}) {
  const web = new FakeWeb();
  const people = {};
  for (const [handle, site] of [["mina", MINA], ["tomas", TOMAS]]) {
    const person = await sample(handle);
    const change = changes[handle] || {};
    if (change.data) {
      Object.assign(person.data, change.data);
    }
    if (change.terms === null) {
      person.terms = null;
    } else if (change.terms) {
      Object.assign(person.terms, change.terms);
    }
    await web.publish(site, person.data, person.terms, keys);
    people[handle] = person;
  }
  return Object.assign({web: web}, people);
}

/**
 * What Mina's page says about paying her: it goes with her packages in every deal since p56.
 */
export const MINA_PAYS = "I start after 50% is paid upfront.";

/**
 * Take the members' conditions out of a receipt, to compare it with one the arbiter wrote before a
 * rule on payment went with a member's packages. The pinned receipts are from before that.
 *
 * :param receipt: The receipt (/3 or /4).
 * :return: {receipt, conditions}: the receipt without them, with the id of what is left, and each
 *   condition taken out, as [handle or id, packageId, rule].
 */
export async function withoutConditions(receipt) {
  const {id, ...rest} = structuredClone(receipt);
  const conditions = [];
  for (const member of rest.members || rest.sellers || []) {
    for (const item of member.packages || []) {
      conditions.push(...(item.conditions || []).map((rule) => [member.handle || member.id, item.packageId, rule]));
      delete item.conditions;
    }
  }
  return {receipt: {...rest, id: await receiptId(rest)}, conditions: conditions};
}

/**
 * The clock for the two settlement scenes of planning/protocol-v2-proposal.md, section 5:
 * Mon, Jan 4, 2027 at 03:00 UTC, noon in Seoul and Tokyo.
 */
export const SCENE_NOW = Date.parse("2027-01-04T03:00:00Z");

/**
 * The scene members' addresses: their local addresses from shared/site-addresses.json.
 * Tomás is the front end of the tight-budget scenes, the team without JP.
 */
export const SCENE_SITES = {mina: "http://localhost:8081/", jp: "http://[::1]:8085/", aiko: "http://localhost:8084/", tomas: "http://[::1]:8083/"};

/**
 * The scenes' board labels.
 */
export const SCENE_LABELS = {
  design: "Landing page design",
  frontend: "Landing page build",
  copy: "Japanese landing page copy",
  translation: "Privacy notice in Japanese",
};

/**
 * Publish the scene members: Mina, JP, Aiko and Tomás, from members/data/ (JP's front end
 * starts after design) and members/private/. Mina, Aiko and Tomás are sealed. JP has no
 * private file, so his site has no sealed terms and he accepts only his public quote.
 *
 * :param keys: The arbiter keys.
 * :param changes: Optional {handle: {data}} with public fields to replace, such as
 *   {mina: {data: {sample: false}}} for a real member.
 * :return: The FakeWeb.
 */
export async function sceneWeb(keys, changes = {}) {
  const web = new FakeWeb();
  for (const handle of ["mina", "jp", "aiko", "tomas"]) {
    const person = await sample(handle);
    if (changes[handle] && changes[handle].data) {
      Object.assign(person.data, changes[handle].data);
    }
    await web.publish(SCENE_SITES[handle], person.data, person.terms, keys);
  }
  return web;
}

/**
 * Build the scenes' request: Mina designs, JP builds the front end, Aiko writes the
 * Japanese copy, and nobody on the team takes the small privacy notice translation. The
 * tight-budget scenes put Tomás on the front end instead, since JP has no sealed terms.
 *
 * :param deadline: The deadline.
 * :param cap: The budget cap, in dollars.
 * :param canGive: What the client could give.
 * :param follows: What the front end follows on the board: a kind or null.
 * :param frontEnd: Who builds the front end: "jp" (the default) or "tomas".
 * :return: The request body (protocol v2).
 */
export function sceneRequest(deadline, cap, canGive = {}, follows = null, frontEnd = "jp") {
  return {
    scope: [
      {packageId: "design", size: "standard", label: SCENE_LABELS.design, follows: null},
      {packageId: "frontend", size: "standard", label: SCENE_LABELS.frontend, follows: follows},
      {packageId: "copy", size: "standard", label: SCENE_LABELS.copy, follows: null},
      {packageId: "translation", size: "small", label: SCENE_LABELS.translation, follows: null},
    ],
    notCovered: ["translation"],
    deadline: deadline,
    team: [
      {site: SCENE_SITES.mina, packages: ["design"]},
      {site: SCENE_SITES[frontEnd], packages: ["frontend"]},
      {site: SCENE_SITES.aiko, packages: ["copy"]},
    ],
    mandate: {
      budgetCap: {amount: cap, currency: "USD"},
      canGive: canGive,
    },
  };
}

/**
 * Build a request for a standard design package (Mina) and a standard front-end package
 * (Tomás) due on a date.
 *
 * :param deadline: The deadline.
 * :param cap: The budget cap, in dollars.
 * :param canGive: What the client could give.
 * :return: The request body.
 */
export function teamRequest(deadline, cap, canGive = {}) {
  return {
    scope: [
      {packageId: "design", size: "standard"},
      {packageId: "frontend", size: "standard"},
    ],
    deadline: deadline,
    team: [
      {site: MINA, packages: ["design"]},
      {site: TOMAS, packages: ["frontend"]},
    ],
    mandate: {
      budgetCap: {amount: cap, currency: "USD"},
      canGive: canGive,
    },
  };
}

/**
 * The two sample sellers' folders in tests (planning/arbiter-service-design.md, 2.8).
 */
export const HARBOR = "https://harbor-inn.example/deals/";
export const LANTERN = "https://lantern-walks.example/";

/**
 * Read a sample seller's offer and private terms from tests/fixtures/.
 *
 * :param name: "harbor-inn" or "lantern-walks".
 * :return: {offer, terms}.
 */
export async function sampleSeller(name) {
  const folder = new URL(`fixtures/${name}/`, import.meta.url);
  return {
    offer: JSON.parse(await readFile(new URL("offer.json", folder), "utf8")),
    terms: JSON.parse(await readFile(new URL("private-terms.json", folder), "utf8")),
  };
}

/**
 * Publish both sample sellers, each on its own site.
 *
 * :param keys: The arbiter keys.
 * :param changes: Optional {"harbor-inn": {offer, terms}, ...}: fields to replace, or
 *   terms: null for no sealed terms.
 * :return: {web, harbor, lantern}.
 */
export async function sellerWeb(keys, changes = {}) {
  const web = new FakeWeb();
  const people = {};
  for (const [name, site] of [["harbor-inn", HARBOR], ["lantern-walks", LANTERN]]) {
    const seller = await sampleSeller(name);
    const change = changes[name] || {};
    if (change.offer) {
      Object.assign(seller.offer, change.offer);
    }
    if (change.terms === null) {
      seller.terms = null;
    } else if (change.terms) {
      Object.assign(seller.terms, change.terms);
    }
    await web.publishOffer(site, seller.offer, seller.terms, keys);
    people[name] = seller;
  }
  return {web: web, harbor: people["harbor-inn"], lantern: people["lantern-walks"]};
}

/**
 * Build the worked example's request (planning/arbiter-service-design.md, 2.4 and 2.8):
 * two room nights and four breakfasts at Harbor Inn, two harbor walks with Lantern Walks.
 *
 * :param cap: The budget cap, in euros.
 * :param canGive: What the buyer could give, by term id.
 * :param more: Other top-level fields, such as {deadline, nonce}.
 * :return: The request body.
 */
export function exampleDeal(cap, canGive = {}, more = {}) {
  return Object.assign({
    format: "guild-arbiter-deal/1",
    sellers: [
      {site: HARBOR, items: [{id: "room-night", quantity: 2}, {id: "breakfast", quantity: 4}]},
      {site: LANTERN, items: [{id: "harbor-walk", quantity: 2}]},
    ],
    deadline: null,
    mandate: {budgetCap: {amount: cap, currency: "EUR"}, canGive: canGive},
  }, more);
}
