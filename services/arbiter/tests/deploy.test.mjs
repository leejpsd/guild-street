// The deploy files in deploy/ and the static hosts' vercel.json files, checked without
// Docker, Fly or Vercel: the image gets every file the server imports or reads and no
// private key; fly.toml keeps one always-on machine; each static site sends the headers
// tools/agentify/references/bundle_and_hosting.md asks for; the production addresses agree
// everywhere.
// Run from the repository root: node --test "services/arbiter/tests/*.test.mjs"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { plan } from "../../../deploy/check-production.mjs";
import { DESK_POLICY, PAGE_POLICY, SELLER_POLICY } from "../src/page-policy.mjs";

/**
 * The repository root.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * Read a file from the repository.
 *
 * :param name: Its path from the root.
 * :return: Its text.
 */
function text(name) {
  return readFile(path.join(ROOT, name), "utf8");
}

/**
 * Walk the static import graph from a module, as Node would load it.
 *
 * :param entry: The module's path from the root.
 * :return: Every module's path from the root, sorted.
 */
async function importGraph(entry) {
  const seen = new Set();
  const stack = [path.join(ROOT, entry)];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const code = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const specifiers = [
      ...[...code.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/gm)].map((match) => match[1]),
      ...[...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((match) => match[1]),
      ...[...code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]),
    ];
    for (const specifier of specifiers) {
      if (specifier.startsWith("node:")) {
        continue;
      }
      assert.ok(specifier.startsWith("."), `${path.relative(ROOT, file)} imports ${specifier}: the image has no node_modules.`);
      stack.push(path.resolve(path.dirname(file), specifier));
    }
    assert.doesNotMatch(code, /\bimport\(\s*[^"'\s]/, `${path.relative(ROOT, file)} has a dynamic import this test cannot follow.`);
  }
  return [...seen].map((file) => path.relative(ROOT, file).split(path.sep).join("/")).sort();
}

/**
 * Read the Dockerfile's COPY sources (from the build context), without the package.json.
 *
 * :return: {sources, lines}.
 */
async function dockerCopies() {
  const lines = (await text("deploy/fly/Dockerfile")).split("\n");
  const sources = [];
  for (const line of lines) {
    const match = line.match(/^COPY\s+(.+)$/);
    if (match) {
      const parts = match[1].trim().split(/\s+/);
      assert.ok(parts.length >= 2, line);
      assert.ok(!parts[0].startsWith("--"), `${line}: no COPY flags expected`);
      sources.push(...parts.slice(0, -1));
    }
  }
  return {sources: sources, lines: lines};
}

/**
 * Say whether a file is covered by a list of sources (files, or folders ending in "/").
 *
 * :param file: The path from the root.
 * :param sources: The sources.
 * :return: True when one of them is the file or a folder above it.
 */
function covered(file, sources) {
  return sources.some((source) => (source.endsWith("/") ? file.startsWith(source) : file === source));
}

/**
 * Parse the few fly.toml values the checks need: key = value lines, by table.
 *
 * :param body: The file's text.
 * :return: {"table.key": value}.
 */
function parseToml(body) {
  const values = {};
  let table = "";
  for (const raw of body.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    const header = line.match(/^\[+([^\]]+)\]+$/);
    if (header) {
      table = header[1];
      continue;
    }
    const pair = line.match(/^([A-Za-z_]+)\s*=\s*(.+)$/);
    if (pair) {
      values[table ? `${table}.${pair[1]}` : pair[1]] = JSON.parse(pair[2]);
    }
  }
  return values;
}

test("the image gets every module server.mjs imports, the site and the public keys, through both the COPY lines and the ignore file", async () => {
  const graph = await importGraph("services/arbiter/server.mjs");
  for (const file of ["services/arbiter/src/static-site.mjs", "services/arbiter/src/node-keys.mjs", "members/template/member-rules.js", "members/template/package-kinds.js"]) {
    assert.ok(graph.includes(file), `the walk missed ${file}`);
  }
  const {sources, lines} = await dockerCopies();
  // What the server reads at run time besides its modules.
  const needed = [...graph, "shared/arbiter-keys.json", "shared/site-addresses.json", "sites/arbiter/index.html", "sites/arbiter/agent-manifest.json", "sites/arbiter/.well-known/nsdeploy.json", "deploy/fly/package.json"];
  for (const file of needed) {
    assert.ok(covered(file, sources), `deploy/fly/Dockerfile does not copy ${file}`);
  }
  const ignore = (await text("deploy/fly/.dockerignore")).split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  assert.equal(ignore[0], "*", "the ignore file is an allowlist");
  const allowed = ignore.filter((line) => line.startsWith("!")).map((line) => line.slice(1));
  assert.deepEqual([...allowed].sort(), [...sources].sort(), "the ignore file lets through exactly what the Dockerfile copies");
  for (const file of needed) {
    assert.ok(covered(file, allowed), `deploy/fly/.dockerignore keeps ${file} from the builder`);
  }
  // No COPY could take a private key, and the build checks again.
  for (const source of sources) {
    assert.ok(![".", "./", "services/", "services/arbiter/", "members/", "tools/", "shared/"].includes(source), `COPY ${source} is too wide: it would take private files`);
    for (const secret of ["services/arbiter/keys", "members/private", "tools/sample-sellers", ".env"]) {
      assert.ok(!source.startsWith(secret) && !secret.startsWith(source), `COPY ${source} could take ${secret}`);
    }
  }
  assert.ok(lines.some((line) => line.startsWith("RUN ") && line.includes("*.private.jwk.json") && line.includes("exit 1")));
  assert.match(lines.join("\n"), /^FROM node:22-alpine$/m);
  assert.match(lines.join("\n"), /^USER node$/m);
  assert.equal(JSON.parse(await text("deploy/fly/package.json")).type, "module");
});

test("fly.toml: one always-on machine of 256 MB in iad, the issuer and the proxy header, a health check on GET /", async () => {
  const toml = parseToml(await text("deploy/fly/fly.toml"));
  const addresses = JSON.parse(await text("shared/site-addresses.json"));
  assert.equal(toml.primary_region, "iad");
  assert.equal(typeof toml.app, "string");
  assert.equal(toml["http_service.auto_stop_machines"], false);
  assert.equal(toml["http_service.min_machines_running"], 1);
  assert.equal(toml["http_service.force_https"], true);
  assert.equal(toml["vm.memory"], "256mb");
  assert.equal(toml["vm.size"], "shared-cpu-1x");
  assert.equal(toml["env.ARBITER_ISSUER"], addresses.arbiter.production);
  assert.equal(toml["env.ARBITER_CLIENT_IP_HEADER"], "Fly-Client-IP");
  assert.equal(toml["http_service.checks.method"], "GET");
  assert.equal(toml["http_service.checks.path"], "/");
  const port = toml["http_service.internal_port"];
  assert.match(await text("deploy/fly/Dockerfile"), new RegExp(`"--port", "${port}"`));
  assert.match(await text("deploy/fly/Dockerfile"), /"--host", "0\.0\.0\.0"/);
  // The arbiter's site and its API are one origin in production.
  assert.equal(addresses.arbiterService.site.production, addresses.arbiter.production);
});

/**
 * vercel.json's pattern for every path but the coded-tool worker, which has a policy of its own.
 */
const ALL_BUT_WORKER = "/((?!runtime/sandbox-worker).*)";

/**
 * Check one static site's vercel.json against its folder.
 *
 * :param folder: The site folder, from the root.
 * :param publicFiles: The URL paths that must get CORS.
 * :param options: noindex: Whether every path must carry "X-Robots-Tag: noindex, nofollow"
 *   (the desk and the members stay out of search; the arbiter's site and the sellers
 *   must be found by other teams' agents, so they must not).
 */
async function checkVercel(folder, publicFiles, {noindex = false} = {}) {
  const config = JSON.parse(await text(`${folder}/vercel.json`));
  const headersFor = (urlPath) => {
    const found = {};
    // The files use exact paths, "/(.*)" for every path, and one pattern for every path but the
    // coded-tool worker, so no path gets two policies and nothing hangs on which rule wins.
    for (const rule of config.headers) {
      const pattern = ["/(.*)", ALL_BUT_WORKER].includes(rule.source);
      assert.ok(pattern || !/[()*:+?]/.test(rule.source), `${folder}: ${rule.source} is not an exact path`);
      if (pattern ? new RegExp(`^${rule.source}$`).test(urlPath) : rule.source === urlPath) {
        for (const header of rule.headers) {
          const key = header.key.toLowerCase();
          assert.ok(key !== "content-security-policy" || found[key] === undefined, `${folder}: ${urlPath} gets two policies`);
          found[key] = header.value;
        }
      }
    }
    return found;
  };
  for (const urlPath of publicFiles) {
    const headers = headersFor(urlPath);
    assert.equal(headers["access-control-allow-origin"], "*", `${folder}: ${urlPath}`);
    assert.match(headers["content-type"], /^application\/json/, `${folder}: ${urlPath}`);
  }
  for (const rule of config.headers) {
    for (const header of rule.headers) {
      assert.notEqual(header.key.toLowerCase(), "x-frame-options", `${folder}: nothing may block framing of bridge/`);
      assert.doesNotMatch(header.value, /frame-ancestors/, folder);
    }
  }
  assert.equal(headersFor("/index.html")["access-control-allow-origin"], undefined, `${folder}: the page itself gets no CORS`);
  for (const urlPath of ["/index.html", ...publicFiles]) {
    assert.equal(headersFor(urlPath)["x-robots-tag"], noindex ? "noindex, nofollow" : undefined, `${folder}: ${urlPath} X-Robots-Tag`);
  }
  if (noindex) {
    const page = await text(`${folder}/index.html`);
    assert.match(page, /<meta name="robots" content="noindex, nofollow">/, `${folder}: index.html`);
  }
  return headersFor;
}

test("each static site's vercel.json: CORS and JSON on the public files, the worker's policy, nothing against framing", async () => {
  const bundle = (network) => ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"];
  const worker = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
  const pages = ["/", "/index.html", "/bridge/action-bridge.html", "/runtime/engine.js", "/runtime/sandbox.js"];
  const desk = await checkVercel("sites/desk", [...bundle("guild_desk"), "/.well-known/ai-catalog.json", "/.well-known/agent-phonebook.json", "/sidereal-domain.json"], {noindex: true});
  assert.equal(desk("/runtime/sandbox-worker.js")["content-security-policy"], worker);
  for (const urlPath of [...pages, "/my-shop-sw.js"]) {
    assert.equal(desk(urlPath)["content-security-policy"], DESK_POLICY, `sites/desk: ${urlPath}`);
  }
  const members = (await readdir(path.join(ROOT, "sites/members"), {withFileTypes: true})).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.ok(members.length >= 4);
  for (const handle of members) {
    const manifest = JSON.parse(await text(`sites/members/${handle}/agent-manifest.json`));
    assert.equal(manifest.networks[0].hocon, `./${handle}_agent.network.json`);
    const member = await checkVercel(`sites/members/${handle}`, [...bundle(`${handle}_agent`), "/member.json", "/sealed-terms.json"], {noindex: true});
    assert.equal(member("/runtime/sandbox-worker.js")["content-security-policy"], worker);
    for (const urlPath of pages) {
      assert.equal(member(urlPath)["content-security-policy"], PAGE_POLICY, `${handle}: ${urlPath}`);
    }
  }
  for (const seller of ["harbor-inn", "lantern-walks"]) {
    const headers = await checkVercel(`sites/arbiter-sellers/${seller}`, ["/offer.json", "/sealed-terms.json"]);
    assert.equal(headers("/")["content-security-policy"], SELLER_POLICY, seller);
  }
});

test("the production addresses agree: guildstreet.site, the registered origins, the check script", async () => {
  const addresses = JSON.parse(await text("shared/site-addresses.json"));
  const handles = Object.keys(addresses.local);
  const production = [addresses.desk.production, ...handles.map((handle) => addresses.production.replace("{handle}", handle)),
    addresses.arbiter.production, addresses.arbiterService.site.production, ...Object.values(addresses.arbiterService.sellers).map((seller) => seller.production)];
  for (const url of production) {
    assert.match(url, /^https:\/\/([a-z0-9-]+\.)?guildstreet\.site\/$/, url);
  }
  assert.equal(addresses.desk.production, "https://guildstreet.site/");
  // The desk and every member may open the arbiter's settle window in production.
  const registered = JSON.parse(await text("sites/arbiter/registered-origins.json")).production;
  for (const url of [addresses.desk.production, ...handles.map((handle) => addresses.production.replace("{handle}", handle))]) {
    assert.ok(registered.includes(new URL(url).origin), `registered-origins.json "production" lacks ${new URL(url).origin}`);
  }
  // The check script's plan, with production keys in place.
  const keySet = {keys: [{kid: "a"}, {kid: "b"}], production: {keys: [{kid: "c"}, {kid: "d"}]}};
  const checks = plan(addresses, keySet, "production");
  assert.deepEqual(checks.networks.map((network) => network.url), [
    "https://guildstreet.site/guild_desk",
    ...handles.map((handle) => `https://${handle}.guildstreet.site/${handle}_agent`),
    "https://arbiter.guildstreet.site/guild_arbiter",
  ]);
  assert.deepEqual(checks.kids, ["c", "d"]);
  assert.equal(checks.arbiter, "https://arbiter.guildstreet.site/");
  assert.deepEqual(checks.sellers.map((seller) => seller.site), ["https://harbor-inn.guildstreet.site/", "https://lantern-walks.guildstreet.site/"]);
  assert.throws(() => plan(addresses, {keys: [], production: {keys: []}}, "production"), /no production keys/);
  // A dry run plans without them (QA T40b, defect 10): no kids, and missingKeys says so.
  const early = plan(addresses, {keys: [], production: {keys: []}}, "production", {allowMissingKeys: true});
  assert.equal(early.missingKeys, true);
  assert.deepEqual(early.kids, []);
  assert.equal(early.arbiter, "https://arbiter.guildstreet.site/");
  assert.equal(checks.missingKeys, false);
  assert.equal(plan(addresses, keySet, "local").networks[0].url, "http://127.0.0.1:8080/guild_desk");
  // The model relay is on the arbiter's origin, where the desk's manifest points.
  assert.equal(checks.relay, "https://arbiter.guildstreet.site/llm/v1");
  assert.equal(plan(addresses, keySet, "local").relay, "http://127.0.0.1:8090/llm/v1");
});

test("no code, configuration or generated file names the old domain", async () => {
  const old = ["guildstreet", "xyz"].join(".");
  const skip = new Set(["node_modules", "runtime", ".git", ".vercel"]);
  const found = [];
  const walk = async (folder) => {
    for (const entry of await readdir(path.join(ROOT, folder), {withFileTypes: true})) {
      const relative = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) {
          await walk(relative);
        }
      } else if (/\.(m?js|json|html|hocon|toml|md|css|env)$|Dockerfile$|\.dockerignore$/.test(entry.name)) {
        if ((await text(relative)).includes(old)) {
          found.push(relative);
        }
      }
    }
  };
  for (const folder of ["services", "sites", "shared", "members/template", "deploy", "tools/sample-sellers"]) {
    await walk(folder);
  }
  for (const file of ["tools/gen-shared.mjs", "tools/gen-member.mjs", "tools/gen-directory.mjs", "tools/gen-arbiter-site.mjs", "tools/seal-terms.mjs", "tools/seal-offer-terms.mjs"]) {
    if ((await text(file)).includes(old)) {
      found.push(file);
    }
  }
  assert.deepEqual(found, []);
});

test("check-production.mjs --dry-run exits 0 with or without production keys, and sends nothing", () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, "deploy/check-production.mjs"), "--dry-run"], {encoding: "utf8"});
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /would run: node tools\/agentify\/scripts\/check_partner\.mjs https:\/\/guildstreet\.site\/guild_desk/);
  assert.match(run.stdout, /would check the arbiter at https:\/\/arbiter\.guildstreet\.site\//);
  assert.match(run.stdout, /would check the model relay at https:\/\/arbiter\.guildstreet\.site\/llm\/v1 \(.*no model call\)/);
  // Before step 2 it warns instead of failing.
  assert.equal(/^warning: shared\/arbiter-keys\.json has no production keys yet/m.test(run.stdout), /keys: none yet/.test(run.stdout));
});
