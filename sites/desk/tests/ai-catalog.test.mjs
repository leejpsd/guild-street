// Checks .well-known/ai-catalog.json, the desk's AI Catalog: its shape against the AI
// Catalog specification (v0.9) and the NANDA Index's reader, that it lists the six agentic
// sites and no other, at the addresses of shared/site-addresses.json for both choices of
// "use", that the three sample profiles say so and Eddy Lee's entry does not, that it
// claims no A2A or MCP endpoint, its headers in vercel.json, and that "npm run check"
// catches an older file.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// The tests of the sources read the repository's tools/, shared/ and members/; in a
// downloaded copy of the site, without them, those are skipped.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

/**
 * The catalog, its rules, and the generator and tables from the repository around this site.
 */
class AiCatalogTest {
  /**
   * The repository root: three folders above this file.
   */
  static ROOT = new URL("../../../", import.meta.url);

  /**
   * The catalog.
   */
  static CATALOG = new URL("../.well-known/ai-catalog.json", import.meta.url);

  /**
   * The six agentic sites, by the last part of each identifier, in the catalog's order.
   */
  static SITES = ["desk", "mina", "tomas", "aiko", "jp", "tally-house"];

  /**
   * Read a JSON file.
   *
   * :param file: Its URL, or its path from the repository root.
   * :return: The parsed value.
   */
  static async json(file) {
    return JSON.parse(await readFile(new URL(file, AiCatalogTest.ROOT), "utf8"));
  }

  /**
   * Load tools/gen-directory.mjs, or skip when this site is not in the repository.
   *
   * :param t: The test context from node:test.
   * :return: The DirectoryGenerator class, or null when skipped.
   */
  static async generator(t) {
    try {
      return (await import(new URL("tools/gen-directory.mjs", AiCatalogTest.ROOT))).DirectoryGenerator;
    } catch (error) {
      t.skip("No tools/gen-directory.mjs next to this site, as in a downloaded copy.");
      return null;
    }
  }

  /**
   * The last part of an entry's identifier.
   *
   * :param entry: The entry.
   * :return: The short name.
   */
  static shortName(entry) {
    return entry.identifier.split(":").at(-1);
  }

  /**
   * The specification's required members and types, and the limits of the NANDA Index's
   * reader, which drops an entry that breaks one (remoteEntry.ts).
   */
  static async testShape() {
    const text = await readFile(AiCatalogTest.CATALOG, "utf8");
    assert.ok(Buffer.byteLength(text) <= 256 * 1024, "the reader refuses a larger file");
    const catalog = JSON.parse(text);
    assert.equal(catalog.specVersion, "0.9");
    assert.equal(typeof catalog.host.displayName, "string");
    assert.equal(catalog.host.identifier, "guildstreet.site");
    assert.ok(Array.isArray(catalog.entries));
    const identifiers = new Set();
    for (const entry of catalog.entries) {
      const name = entry.identifier;
      // urn:air:<publisher>:<namespace>:<short-name>: the specification's name and kind.
      assert.match(name, /^urn:air:guildstreet\.site:agent:[a-z0-9-]+$/);
      assert.ok(name.length <= 512, name);
      identifiers.add(name);
      assert.equal(typeof entry.type, "string", name);
      assert.ok(entry.type.length <= 128, name);
      assert.equal(entry.mediaType, entry.type, `${name}: the reader's field says the same`);
      assert.equal(Object.hasOwn(entry, "url") !== Object.hasOwn(entry, "data"), true, `${name}: exactly one of url and data`);
      assert.ok(entry.url.length <= 2048, name);
      assert.ok(["http:", "https:"].includes(new URL(entry.url).protocol), name);
      assert.ok(entry.displayName.trim().length > 0 && entry.displayName.length <= 255, name);
      assert.ok(entry.description.length > 0 && entry.description.length <= 2000, name);
      assert.doesNotMatch(entry.description, /[\r\n]/, `${name}: one line`);
      assert.ok(entry.tags.length <= 20 && entry.tags.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 64), name);
      // Extension keys are reverse-DNS names.
      assert.deepEqual(Object.keys(entry.extensions), ["site.guildstreet.agent"], name);
    }
    assert.equal(identifiers.size, catalog.entries.length, "identifiers are unique");
  }

  /**
   * The six agentic sites and nothing else: no sample seller.
   */
  static async testSixSites() {
    const catalog = await AiCatalogTest.json(AiCatalogTest.CATALOG);
    assert.deepEqual(catalog.entries.map(AiCatalogTest.shortName), AiCatalogTest.SITES);
    assert.deepEqual(catalog.entries.map((entry) => entry.displayName), ["Guild Street", "Mina Park", "Tomás Rivera", "Aiko Tanaka", "Eddy Lee", "Tally House"]);
    assert.doesNotMatch(JSON.stringify(catalog), /harbor|lantern/i);
  }

  /**
   * Mina, Tomás and Aiko are marked as sample profiles; the desk, Eddy Lee and Tally House
   * are not.
   */
  static async testSamplesAreMarked() {
    const catalog = await AiCatalogTest.json(AiCatalogTest.CATALOG);
    const marked = [];
    for (const entry of catalog.entries) {
      const extension = entry.extensions["site.guildstreet.agent"];
      if (extension.sampleProfile === true) {
        assert.match(entry.description, /^This is a sample profile made up to show how Guild Street works\. .*no one has hired this person\. /);
        assert.ok(entry.tags.includes("sample-profile"), entry.identifier);
        marked.push(AiCatalogTest.shortName(entry));
      } else {
        assert.equal(extension.sampleProfile, undefined);
        assert.doesNotMatch(JSON.stringify(entry), /sample|invented|made up/i, entry.identifier);
      }
    }
    assert.deepEqual(marked, ["mina", "tomas", "aiko"]);
  }

  /**
   * The sites have no A2A or MCP endpoint, so the catalog names neither and the desk
   * publishes no card for them.
   */
  static async testNoA2aOrMcpClaim() {
    const text = await readFile(AiCatalogTest.CATALOG, "utf8");
    assert.doesNotMatch(text, /a2a|mcp|agent-card|agent card|server-card/i);
    for (const entry of JSON.parse(text).entries) {
      assert.equal(entry.type, "application/json", entry.identifier);
      assert.ok(entry.url.endsWith("/agent-manifest.json"), entry.identifier);
    }
    for (const file of ["../.well-known/agent-card.json", "../.well-known/agent.json", "../.well-known/mcp.json"]) {
      await assert.rejects(readFile(new URL(file, import.meta.url)), {code: "ENOENT"}, file);
    }
  }

  /**
   * For "local" and for "production", every address in the catalog is one that
   * shared/site-addresses.json gives, each network is the one that site's manifest names,
   * and each sentence is one the manifests or the members' data hold.
   *
   * :param t: The test context from node:test.
   */
  static async testAddressesAndSentences(t) {
    const DirectoryGenerator = await AiCatalogTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const addresses = await AiCatalogTest.json("shared/site-addresses.json");
    const manifests = {desk: "sites/desk", "tally-house": "sites/arbiter"};
    for (const handle of Object.keys(addresses.local)) {
      manifests[handle] = `sites/members/${handle}`;
    }
    assert.deepEqual(Object.keys(manifests).sort(), [...AiCatalogTest.SITES].sort());
    for (const use of ["local", "production"]) {
      const {catalog, partnerSites, errors} = await DirectoryGenerator.build({GUILD_USE: use});
      assert.deepEqual(errors, []);
      assert.deepEqual(catalog.entries.map(AiCatalogTest.shortName), AiCatalogTest.SITES);
      const bases = {
        desk: addresses.desk[use],
        "tally-house": addresses.arbiter[use],
      };
      for (const handle of Object.keys(addresses.local)) {
        bases[handle] = use === "production" ? addresses.production.replace("{handle}", handle) : addresses.local[handle];
      }
      for (const entry of catalog.entries) {
        const id = AiCatalogTest.shortName(entry);
        const network = (await AiCatalogTest.json(`${manifests[id]}/agent-manifest.json`)).networks[0];
        assert.equal(entry.url, `${bases[id]}agent-manifest.json`, `${use} ${id}`);
        assert.deepEqual([entry.extensions["site.guildstreet.agent"].network, entry.extensions["site.guildstreet.agent"].networkUrl],
          [network.name, `${bases[id]}${network.name}`], `${use} ${id}`);
        if (id === "desk") {
          assert.equal(entry.description, network.description);
        } else {
          const partner = partnerSites.sites.find((site) => site.network === network.name);
          assert.equal(entry.description, partner.note ? `${partner.note} ${partner.about}` : partner.about, id);
        }
      }
      // No address comes from anywhere else.
      const found = JSON.stringify(catalog).match(/https?:\/\/[^"\s]+/g);
      assert.ok(found.every((url) => Object.values(bases).some((base) => url.startsWith(base))), `${use}: ${found}`);
      assert.equal(found.every((url) => url.startsWith("https://")), use === "production", use);
    }
  }

  /**
   * The file holds this build's catalog, and --check fails on one that is missing or out of
   * date and writes nothing.
   *
   * :param t: The test context from node:test.
   */
  static async testFileIsCurrent(t) {
    const DirectoryGenerator = await AiCatalogTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const current = await readFile(AiCatalogTest.CATALOG, "utf8");
    assert.deepEqual(JSON.parse(current), (await DirectoryGenerator.build()).catalog, "ai-catalog.json is out of date. Run npm run build.");
    const folder = await mkdtemp(path.join(tmpdir(), "guild-ai-catalog-"));
    const target = DirectoryGenerator.CATALOG;
    const log = console.log;
    const lines = [];
    console.log = (...parts) => lines.push(parts.join(" "));
    try {
      DirectoryGenerator.CATALOG = path.join(folder, "ai-catalog.json");
      const older = current.replace("agent-manifest.json", "an-older-manifest.json");
      for (const [text, code, message] of [[older, 1, /ai-catalog\.json is out of date\. Run npm run build\.$/], [null, 1, /ai-catalog\.json does not exist\. Run npm run build\.$/], [current, 0, null]]) {
        await rm(DirectoryGenerator.CATALOG, {force: true});
        if (text !== null) {
          await writeFile(DirectoryGenerator.CATALOG, text);
        }
        lines.length = 0;
        assert.equal(await DirectoryGenerator.main(["--check"]), code, lines.join("\n"));
        if (message !== null) {
          assert.ok(lines.some((line) => message.test(line)), lines.join("\n"));
        }
        if (text === null) {
          await assert.rejects(readFile(DirectoryGenerator.CATALOG), {code: "ENOENT"}, "--check wrote the file.");
        } else {
          assert.equal(await readFile(DirectoryGenerator.CATALOG, "utf8"), text, "--check wrote the file.");
        }
      }
    } finally {
      console.log = log;
      DirectoryGenerator.CATALOG = target;
      await rm(folder, {recursive: true, force: true});
    }
  }

  /**
   * The static host sends the file as JSON that any page may read.
   */
  static async testHostHeaders() {
    const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
    const rule = config.headers.find((item) => item.source === "/.well-known/ai-catalog.json");
    const headers = Object.fromEntries(rule.headers.map((header) => [header.key, header.value]));
    assert.equal(headers["Access-Control-Allow-Origin"], "*");
    assert.equal(headers["Content-Type"], "application/json; charset=utf-8");
  }
}

test("ai-catalog.json has the specification's members and fits the NANDA Index's reader", AiCatalogTest.testShape);
test("ai-catalog.json lists the six agentic sites and no sample seller", AiCatalogTest.testSixSites);
test("ai-catalog.json marks the three sample profiles and no one else", AiCatalogTest.testSamplesAreMarked);
test("ai-catalog.json claims no A2A or MCP endpoint", AiCatalogTest.testNoA2aOrMcpClaim);
test("ai-catalog.json takes every address from the shared table and every sentence from the sites", AiCatalogTest.testAddressesAndSentences);
test("the file holds this build's catalog, and --check catches an older one", AiCatalogTest.testFileIsCurrent);
test("vercel.json sends ai-catalog.json as JSON with CORS", AiCatalogTest.testHostHeaders);
