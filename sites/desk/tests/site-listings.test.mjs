// Checks the listing files other sites' directories read: .well-known/agent-phonebook.json on the
// desk and on Tally House's site, and the desk's sidereal-domain.json. Each holds exactly the
// fields it should, at the addresses of shared/site-addresses.json for both choices of "use",
// counts the sample profiles from the members' data, is sent as JSON that any page may read, and
// is guarded by "npm run check".
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
// These tests read the repository's tools/, shared/ and members/; in a downloaded copy of the
// site, without them, they are skipped.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DeskHarness } from "./site_harness.mjs";

/**
 * The generator, or null in a downloaded copy.
 */
const ROOT = new URL("../../../", import.meta.url);
let DirectoryGenerator = null;
let SiteListings = null;
try {
  ({ DirectoryGenerator } = await import(new URL("tools/gen-directory.mjs", ROOT)));
  ({ SiteListings } = await import(new URL("tools/site-listings.mjs", ROOT)));
} catch (error) {
  DirectoryGenerator = null;
}
const options = {skip: DirectoryGenerator === null ? "No tools/ next to this site, as in a downloaded copy." : false};

const DESK = "Describe a project in one sentence. Guild Street splits it into work packages and, after you approve each one, asks independent members' own sites; code turns their answers into team options. Three of the four members are sample profiles. Other sites can call one read, find_members.";

test("in production the files are what we said we would publish, and nothing else", options, async () => {
  const {listings, errors} = await DirectoryGenerator.build({GUILD_USE: "production"});
  assert.deepEqual(errors, []);
  assert.deepEqual(listings.desk, {
    agents: [{
      name: "Guild Street",
      description: DESK,
      endpoint: "https://guildstreet.site/guild_desk.network.json",
      protocol: "nsweb",
      homepage: "https://guildstreet.site/",
      tags: ["open-agentic-web", "freelance", "teams"],
    }],
  });
  assert.deepEqual(listings.arbiter, {
    agents: [{
      name: "Tally House",
      description: `${DirectoryGenerator.ARBITER.about} Its assistant quotes sellers' public prices and checks whether a seller's folder is ready.`,
      endpoint: "https://arbiter.guildstreet.site/guild_arbiter.network.json",
      protocol: "nsweb",
      homepage: "https://arbiter.guildstreet.site/",
      tags: ["open-agentic-web", "arbiter", "signed-receipts"],
    }],
  });
  assert.deepEqual(listings.star, {
    mineral: "topaz",
    colour: "sherry",
    about: "A street, not a mall: one sentence of work, answered by each member's own site. Three of the four members are sample profiles.",
  });
  assert.ok(listings.star.about.length <= 140, "The map takes a line of at most 140 characters.");
  // No member is listed: the sample profiles stay out of other sites' directories.
  assert.doesNotMatch(JSON.stringify(listings), /mina|tom[aá]s|aiko|eddy/i);
});

test("the network each file names is the site's own, and the one read it offers is one the desk shares", options, async () => {
  const {listings} = await DirectoryGenerator.build({GUILD_USE: "local"});
  for (const [site, listing] of [["sites/desk", listings.desk], ["sites/arbiter", listings.arbiter]]) {
    const [agent] = listing.agents;
    const file = path.posix.basename(new URL(agent.endpoint).pathname);
    assert.equal(new URL(file, agent.homepage).href, agent.endpoint);
    const manifest = JSON.parse(await readFile(new URL(`${site}/agent-manifest.json`, ROOT), "utf8"));
    assert.equal(manifest.networks[0].hocon, `./${file}`);
    await readFile(new URL(`${site}/${file}`, ROOT));
  }
  assert.deepEqual([...DeskHarness.sharedActions().keys()], ["find_members"]);
});

test("the sample profiles are counted, not typed", options, () => {
  const members = (samples, all) => Array.from({length: all}, (item, index) => ({sample: index < samples}));
  assert.equal(SiteListings.samples(members(3, 4)), "Three of the four members are sample profiles.");
  assert.equal(SiteListings.samples(members(1, 5)), "One of the five members is a sample profile.");
  assert.equal(SiteListings.samples(members(0, 4)), "");
});

test("the files hold this build's listings, and --check catches an older one", options, async () => {
  const {listings} = await DirectoryGenerator.build();
  const files = {DESK_PHONEBOOK: listings.desk, ARBITER_PHONEBOOK: listings.arbiter, SIDEREAL_DOMAIN: listings.star};
  const folder = await mkdtemp(path.join(tmpdir(), "guild-listings-"));
  const log = console.log;
  const lines = [];
  console.log = (...parts) => lines.push(parts.join(" "));
  try {
    for (const [name, listing] of Object.entries(files)) {
      const target = DirectoryGenerator[name];
      assert.equal(await readFile(target, "utf8"), SiteListings.text(listing), `${target} is out of date. Run npm run build.`);
      DirectoryGenerator[name] = path.join(folder, `${name}.json`);
      try {
        await writeFile(DirectoryGenerator[name], "{}\n");
        lines.length = 0;
        assert.equal(await DirectoryGenerator.main(["--check"]), 1);
        assert.ok(lines.some((line) => line.includes(`${name}.json is out of date`)), lines.join("\n"));
        assert.equal(await readFile(DirectoryGenerator[name], "utf8"), "{}\n", "--check wrote the file.");
      } finally {
        DirectoryGenerator[name] = target;
      }
    }
  } finally {
    console.log = log;
    await rm(folder, {recursive: true, force: true});
  }
});

test("vercel.json sends the desk's two files as JSON with CORS, and changes no other header", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  for (const source of ["/.well-known/agent-phonebook.json", "/sidereal-domain.json"]) {
    assert.deepEqual(config.headers.find((item) => item.source === source).headers, [
      {key: "Content-Type", value: "application/json; charset=utf-8"},
      {key: "Access-Control-Allow-Origin", value: "*"},
    ]);
  }
});
