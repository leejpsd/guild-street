// Checks "partner_sites" in agent-manifest.json, the desk's list of the sites it works with:
// it matches shared/site-addresses.json and the members' public data for both choices of
// "use", says in plain words which members are sample profiles, and gives "allowed_peers", the
// list the runtime keeps. Also that "npm run check" catches a list that is out of date.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// These tests read the repository's tools/, shared/ and members/; in a downloaded copy of the
// site, without them, all but the last are skipped.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { manifestAllowsPeer } from "../runtime/engine.js";

/**
 * The desk's manifest, and the generator and tables from the repository around this site.
 */
class PartnerSitesTest {
  /**
   * The repository root: three folders above this file.
   */
  static ROOT = new URL("../../../", import.meta.url);

  /**
   * The desk's manifest.
   */
  static MANIFEST = new URL("../agent-manifest.json", import.meta.url);

  /**
   * Read a JSON file.
   *
   * :param file: Its URL, or its path from the repository root.
   * :return: The parsed value.
   */
  static async json(file) {
    return JSON.parse(await readFile(new URL(file, PartnerSitesTest.ROOT), "utf8"));
  }

  /**
   * Load tools/gen-directory.mjs, or skip when this site is not in the repository.
   *
   * :param t: The test context from node:test.
   * :return: The DirectoryGenerator class, or null when skipped.
   */
  static async generator(t) {
    try {
      return (await import(new URL("tools/gen-directory.mjs", PartnerSitesTest.ROOT))).DirectoryGenerator;
    } catch (error) {
      t.skip("No tools/gen-directory.mjs next to this site, as in a downloaded copy.");
      return null;
    }
  }

  /**
   * For "local" and for "production", the list is every member and then Tally House, each at
   * the address shared/site-addresses.json gives, with the network name its own manifest has.
   *
   * :param t: The test context from node:test.
   */
  static async testListIsTheAddressTable(t) {
    const DirectoryGenerator = await PartnerSitesTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const addresses = await PartnerSitesTest.json("shared/site-addresses.json");
    const handles = (await readdir(new URL("members/data/", PartnerSitesTest.ROOT))).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -".json".length)).sort();
    assert.deepEqual(Object.keys(addresses.local).sort(), handles);
    for (const use of ["local", "production"]) {
      const expected = [];
      for (const handle of handles) {
        const data = await PartnerSitesTest.json(`members/data/${handle}.json`);
        expected.push({
          name: data.name,
          url: use === "production" ? addresses.production.replace("{handle}", handle) : addresses.local[handle],
          network: (await PartnerSitesTest.json(`sites/members/${handle}/agent-manifest.json`)).networks[0].name,
        });
      }
      expected.push({
        name: "Tally House",
        url: addresses.arbiter[use],
        network: (await PartnerSitesTest.json("sites/arbiter/agent-manifest.json")).networks[0].name,
      });
      const built = await DirectoryGenerator.build({GUILD_USE: use});
      assert.deepEqual(built.errors, []);
      assert.deepEqual(built.partnerSites.sites.map(({name, url, network}) => ({name, url, network})), expected, use);
      for (const site of built.partnerSites.sites) {
        assert.match(site.about, /^[^.!?]+\.$/, `${site.name}: one sentence`);
        assert.equal(new URL(site.network, site.url).href, `${site.url}${site.network}`);
        assert.equal(new URL(site.url).protocol === "https:", use === "production", site.url);
      }
      // The local and the production list differ in the addresses only.
      assert.equal(JSON.stringify(built.partnerSites).includes("localhost"), use === "local");
    }
  }

  /**
   * A sample member's entry has the sentence their own page has; a real person's and Tally
   * House's have none. The sentence on a member's work is their own public headline.
   *
   * :param t: The test context from node:test.
   */
  static async testSamplesAreMarked(t) {
    const DirectoryGenerator = await PartnerSitesTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const {partnerSites} = await DirectoryGenerator.build({GUILD_USE: "production"});
    const marked = [];
    for (const site of partnerSites.sites.slice(0, -1)) {
      const handle = site.network.replace(/_agent$/, "");
      const data = await PartnerSitesTest.json(`members/data/${handle}.json`);
      const page = await readFile(new URL(`sites/members/${handle}/index.html`, PartnerSitesTest.ROOT), "utf8");
      assert.ok(site.about.toLowerCase().includes(data.headline.toLowerCase()), site.about);
      assert.deepEqual(Object.keys(site), data.sample ? ["name", "url", "network", "about", "note"] : ["name", "url", "network", "about"]);
      if (data.sample) {
        assert.match(site.note, /^This is a sample profile made up /);
        assert.ok(page.includes(site.note), `${handle}'s page does not say it the same way.`);
        marked.push(handle);
      }
    }
    assert.deepEqual(marked, ["aiko", "mina", "tomas"]);
    assert.deepEqual(Object.keys(partnerSites.sites.at(-1)), ["name", "url", "network", "about"]);
  }

  /**
   * The desk's manifest holds this build's list, and --check fails on one that is missing or
   * out of date and writes nothing.
   *
   * :param t: The test context from node:test.
   */
  static async testManifestIsCurrent(t) {
    const DirectoryGenerator = await PartnerSitesTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const manifest = await PartnerSitesTest.json(PartnerSitesTest.MANIFEST);
    assert.deepEqual(manifest.partner_sites, (await DirectoryGenerator.build()).partnerSites, "partner_sites is out of date. Run npm run build.");
    const folder = await mkdtemp(path.join(tmpdir(), "guild-partner-sites-"));
    const target = DirectoryGenerator.DESK_MANIFEST;
    const log = console.log;
    const lines = [];
    console.log = (...parts) => lines.push(parts.join(" "));
    try {
      DirectoryGenerator.DESK_MANIFEST = path.join(folder, "agent-manifest.json");
      const stale = structuredClone(manifest);
      stale.partner_sites.sites[0].url = "https://an-older-address.example/";
      const missing = structuredClone(manifest);
      delete missing.partner_sites;
      for (const [text, code] of [[stale, 1], [missing, 1], [manifest, 0]].map(([value, wanted]) => [`${JSON.stringify(value, null, 2)}\n`, wanted])) {
        await writeFile(DirectoryGenerator.DESK_MANIFEST, text);
        lines.length = 0;
        assert.equal(await DirectoryGenerator.main(["--check"]), code, lines.join("\n"));
        assert.equal(lines.some((line) => /agent-manifest\.json is out of date\. Run npm run build\.$/.test(line)), code === 1, lines.join("\n"));
        assert.equal(await readFile(DirectoryGenerator.DESK_MANIFEST, "utf8"), text, "--check wrote the file.");
      }
    } finally {
      console.log = log;
      DirectoryGenerator.DESK_MANIFEST = target;
      await rm(folder, {recursive: true, force: true});
    }
  }

  /**
   * The list a person reads and the list the runtime keeps are one: allowed_peers holds the
   * origins of the listed sites, for both choices of "use", and "--check" fails when it is
   * edited by hand, with a site added or left out.
   *
   * :param t: The test context from node:test.
   */
  static async testAllowedPeersAreTheListedSites(t) {
    const DirectoryGenerator = await PartnerSitesTest.generator(t);
    if (DirectoryGenerator === null) {
      return;
    }
    const addresses = await PartnerSitesTest.json("shared/site-addresses.json");
    const manifest = await PartnerSitesTest.json(PartnerSitesTest.MANIFEST);
    for (const use of ["local", "production"]) {
      const {partnerSites} = await DirectoryGenerator.build({GUILD_USE: use});
      const written = JSON.parse(DirectoryGenerator.manifestText(manifest, partnerSites));
      const handles = Object.keys(addresses.local).sort();
      const expected = [...handles.map((handle) => (use === "production" ? addresses.production.replace("{handle}", handle) : addresses.local[handle])), addresses.arbiter[use]];
      assert.deepEqual(written.allowed_peers, expected.map((url) => new URL(url).origin), use);
      assert.deepEqual(written.peer_policy, manifest.peer_policy);
      assert.deepEqual(Object.keys(written), Object.keys(manifest));
    }
    const folder = await mkdtemp(path.join(tmpdir(), "guild-allowed-peers-"));
    const target = DirectoryGenerator.DESK_MANIFEST;
    const log = console.log;
    console.log = () => {};
    try {
      DirectoryGenerator.DESK_MANIFEST = path.join(folder, "agent-manifest.json");
      for (const peers of [[], [...manifest.allowed_peers, "https://extra.example"], manifest.allowed_peers.slice(1)]) {
        await writeFile(DirectoryGenerator.DESK_MANIFEST, `${JSON.stringify({...manifest, allowed_peers: peers}, null, 2)}\n`);
        assert.equal(await DirectoryGenerator.main(["--check"]), 1, JSON.stringify(peers));
      }
    } finally {
      console.log = log;
      DirectoryGenerator.DESK_MANIFEST = target;
      await rm(folder, {recursive: true, force: true});
    }
  }

  /**
   * The runtime allows each listed site and nothing else by the site's own policy, and reads
   * partner_sites nowhere: allowed_peers alone decides.
   */
  static async testListedSitesAndNoOther() {
    const manifest = await PartnerSitesTest.json(PartnerSitesTest.MANIFEST);
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.deepEqual(manifest.linking.imports, []);
    assert.ok(manifest.partner_sites.sites.length > 1);
    for (const site of manifest.partner_sites.sites) {
      assert.equal(manifestAllowsPeer(`${site.url}${site.network}`, manifest), true, site.name);
      assert.equal(manifestAllowsPeer(`${site.url}${site.network}`, {...manifest, allowed_peers: []}), false, site.name);
    }
    for (const other of ["https://outside.example/outside_agent", "http://localhost:1/mina_agent", "https://mina.guildstreet.site.outside.example/mina_agent"]) {
      assert.equal(manifestAllowsPeer(other, manifest), false, other);
    }
    const runtime = new URL("../runtime/", import.meta.url);
    for (const name of (await readdir(runtime, {recursive: true})).filter((file) => file.endsWith(".js"))) {
      assert.ok(!(await readFile(new URL(name, runtime), "utf8")).includes("partner_sites"), `runtime/${name} reads partner_sites.`);
    }
  }
}

test("partner_sites is every member and Tally House at the shared table's addresses, local and production", PartnerSitesTest.testListIsTheAddressTable);
test("partner_sites says which members are sample profiles, as their own pages do", PartnerSitesTest.testSamplesAreMarked);
test("the manifest holds this build's partner_sites, and --check catches an older one", PartnerSitesTest.testManifestIsCurrent);
test("allowed_peers is the listed sites' origins, local and production, and --check catches a hand edit", PartnerSitesTest.testAllowedPeersAreTheListedSites);
test("the closed policy allows the listed sites and no other", PartnerSitesTest.testListedSitesAndNoOther);
