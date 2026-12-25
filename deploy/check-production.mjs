// Check the deployed Guild Street sites from outside, the way another site and its
// visitors reach them.
//
// Usage, from the repository root:
//   node deploy/check-production.mjs              every check, against the production addresses
//   node deploy/check-production.mjs --dry-run    print what it would check, and send nothing;
//                                                 it works before the production keys exist
//                                                 (deploy/README.md, step 2), with a warning
//   node deploy/check-production.mjs --use local  the same against this machine's addresses
//                                                 (every site served, as in the READMEs)
//
// The addresses come from shared/site-addresses.json, and the keys the pages pin from
// shared/arbiter-keys.json, for the chosen use. It checks:
//   1. each agent site with the agentify skill's check_partner.mjs (manifest, network,
//      links.json, the bridge, and the CORS headers a calling browser needs): the desk,
//      each member, and the arbiter's site;
//   2. the arbiter: GET /rules answers in plain words; GET /keys serves the keys this
//      build pinned; GET /api names the same issuer; registered-origins.json is not cached;
//      the landing page is served on the same origin;
//   3. each sample seller with POST /check-seller: its offer is valid and its sealed terms
//      open with the arbiter's key ("used");
//   4. the model relay at <arbiter>llm/v1 (services/arbiter/src/llm-relay.mjs): the desk's
//      served manifest names it as the publisher-funded router; a preflight from the desk's
//      origin is allowed and one from another origin is refused; GET /llm/v1/models lists
//      the desk network's model and says the relay has its provider key. It makes no model
//      call, so it spends nothing;
//   5. (production only) the page policy each site sends, against its one source,
//      services/arbiter/src/page-policy.mjs: the desk, each member and Tally House send the
//      policy that lets only the site's own script files run; each sample seller sends the one
//      that runs no script; runtime/sandbox-worker.js keeps its own; and no bridge page is
//      forbidden to be framed, since other sites load it in a hidden frame.
// It sends no budget and settles nothing. It exits with 1 when a check fails.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DESK_POLICY, PAGE_POLICY, SELLER_POLICY } from "../services/arbiter/src/page-policy.mjs";

/**
 * The repository root.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The agentify skill's partner check.
 */
const CHECK_PARTNER = path.join(ROOT, "tools/agentify/scripts/check_partner.mjs");

/**
 * Read a JSON file from the repository.
 *
 * :param name: Its path from the root.
 * :return: The parsed value.
 */
async function readJson(name) {
  return JSON.parse(await readFile(path.join(ROOT, name), "utf8"));
}

/**
 * Work out every site to check for one use.
 *
 * :param addresses: The parsed shared/site-addresses.json.
 * :param keySet: The parsed shared/arbiter-keys.json.
 * :param use: "local" or "production".
 * :param options: {allowMissingKeys}: true to plan without the keys for this use (a dry
 *   run before step 2 of deploy/README.md); kids is then empty and missingKeys true.
 * :return: {networks: [{name, url}], arbiter, site, sellers: [{id, site}], kids: [...],
 *   missingKeys}.
 * :raises Error: When an address is missing, or the keys for this use are missing and
 *   not allowed to be.
 */
export function plan(addresses, keySet, use, options = {}) {
  if (!["local", "production"].includes(use)) {
    throw new Error("--use must be local or production.");
  }
  const handles = Object.keys(addresses.local || {});
  const member = (handle) => (use === "production" ? addresses.production.replace("{handle}", handle) : addresses.local[handle]);
  const desk = addresses.desk && addresses.desk[use];
  const arbiter = addresses.arbiter && addresses.arbiter[use];
  const service = addresses.arbiterService || {};
  const site = service.site && service.site[use];
  if (!desk || !arbiter || !site) {
    throw new Error(`shared/site-addresses.json has no "${use}" address for "desk", "arbiter" or "arbiterService.site".`);
  }
  const set = use === "production" ? keySet.production : keySet;
  let kids = (set && Array.isArray(set.keys) ? set.keys : []).map((key) => key.kid);
  const missingKeys = kids.length !== 2;
  if (missingKeys && !options.allowMissingKeys) {
    throw new Error(`shared/arbiter-keys.json has no ${use} keys.`);
  }
  if (missingKeys) {
    kids = [];
  }
  return {
    networks: [
      {name: "desk", url: `${desk}guild_desk`},
      ...handles.map((handle) => ({name: handle, url: `${member(handle)}${handle}_agent`})),
      {name: "arbiter site", url: `${site}guild_arbiter`},
    ],
    arbiter: arbiter,
    relay: `${arbiter}llm/v1`,
    desk: desk,
    site: site,
    sellers: Object.entries(service.sellers || {}).map(([id, where]) => ({id: id, site: where[use]})),
    kids: kids,
    missingKeys: missingKeys,
  };
}

/**
 * Fetch with a time limit.
 *
 * :param url: The address.
 * :param init: fetch options.
 * :return: The response.
 */
function get(url, init = {}) {
  return fetch(url, Object.assign({signal: AbortSignal.timeout(15000), redirect: "manual"}, init));
}

/**
 * Run the arbiter's checks.
 *
 * :param checks: From plan().
 * :param fail: Called with a message for each failure.
 */
async function checkArbiter(checks, fail) {
  const api = checks.arbiter;
  const rules = await get(`${api}rules`);
  const text = await rules.text();
  if (rules.status !== 200 || !/^text\/plain/.test(rules.headers.get("content-type") || "") || !text.includes("LIMITS")) {
    fail(`GET ${api}rules: ${rules.status}, not the rules in plain words.`);
  } else {
    console.log(`ok   GET ${api}rules`);
  }
  const keys = await (await get(`${api}keys`)).json();
  const served = (keys.keys || []).map((key) => key.kid);
  if (JSON.stringify(served) !== JSON.stringify(checks.kids)) {
    fail(`GET ${api}keys serves ${served.join(", ") || "no keys"}, but this build pinned ${checks.kids.join(", ")}. Rebuild for this use, or give the server the matching keys.`);
  } else {
    console.log(`ok   GET ${api}keys: the pinned keys (${served.join(", ")})`);
  }
  const index = await get(`${api}api`);
  const about = index.status === 200 ? await index.json() : {};
  if (index.status !== 200 || about.endpoints?.rules !== `${api}rules`) {
    fail(`GET ${api}api: ${index.status}, or it names another issuer than ${api}.`);
  } else {
    console.log(`ok   GET ${api}api`);
  }
  if (new URL(checks.site).origin === new URL(api).origin) {
    const page = await get(checks.site, {headers: {"Accept": "text/html"}});
    if (page.status !== 200 || !/^text\/html/.test(page.headers.get("content-type") || "")) {
      fail(`GET ${checks.site}: ${page.status}, not the landing page.`);
    } else {
      console.log(`ok   GET ${checks.site}: the landing page, on the API's origin`);
    }
  }
  const origins = await get(`${checks.site}registered-origins.json`);
  if (origins.status !== 200 || origins.headers.get("cache-control") !== "no-store") {
    fail(`GET ${checks.site}registered-origins.json: ${origins.status}, Cache-Control ${origins.headers.get("cache-control")}; want 200 and no-store.`);
  } else {
    console.log(`ok   GET ${checks.site}registered-origins.json: no-store`);
  }
  for (const seller of checks.sellers) {
    const response = await get(`${api}check-seller`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({site: seller.site}),
    });
    const body = response.status === 200 ? await response.json() : {};
    if (!body.ready || !body.sealedTerms || body.sealedTerms.state !== "used") {
      fail(`POST ${api}check-seller ${seller.site}: ${response.status}, ${body.text || "not ready, or its sealed terms do not open with this arbiter's key"}.`);
    } else {
      console.log(`ok   POST ${api}check-seller ${seller.site}: ready, sealed terms used`);
    }
  }
}

/**
 * Check the model relay without calling a model.
 *
 * :param checks: From plan().
 * :param fail: Called with a message for each failure.
 */
async function checkRelay(checks, fail) {
  const relay = checks.relay;
  const deskOrigin = new URL(checks.desk).origin;
  const manifest = await (await get(`${checks.desk}agent-manifest.json`)).json();
  const router = manifest.llm_router || {};
  if (router.base_url !== relay || router.publisher_funded !== true || !router.byok_router || router.byok_router === relay) {
    fail(`${checks.desk}agent-manifest.json: llm_router does not name ${relay} as the publisher-funded router with a different byok_router. Rebuild for this use and deploy the desk again.`);
  } else {
    console.log(`ok   ${checks.desk}agent-manifest.json: publisher-funded ${relay}, visitors' keys to ${router.byok_router}`);
  }
  const preflight = await get(`${relay}/chat/completions`, {
    method: "OPTIONS",
    headers: {"Origin": deskOrigin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"},
  });
  if (preflight.status !== 204 || preflight.headers.get("access-control-allow-origin") !== deskOrigin) {
    fail(`OPTIONS ${relay}/chat/completions from ${deskOrigin}: ${preflight.status}, Access-Control-Allow-Origin ${preflight.headers.get("access-control-allow-origin")}; want 204 and ${deskOrigin}.`);
  } else {
    console.log(`ok   OPTIONS ${relay}/chat/completions from ${deskOrigin}`);
  }
  const foreign = await get(`${relay}/chat/completions`, {method: "OPTIONS", headers: {"Origin": "https://check.invalid"}});
  if (foreign.status !== 403 || foreign.headers.get("access-control-allow-origin") !== null) {
    fail(`OPTIONS ${relay}/chat/completions from another origin: ${foreign.status}; want 403 with no Access-Control-Allow-Origin.`);
  } else {
    console.log(`ok   OPTIONS ${relay}/chat/completions from another origin: refused`);
  }
  const network = await readJson("sites/desk/guild_desk.network.json");
  const model = network.llm_config && network.llm_config.model_name;
  const models = await get(`${relay}/models`, {headers: {"Origin": deskOrigin}});
  const list = models.status === 200 ? await models.json() : {};
  const ids = (list.data || []).map((entry) => entry.id);
  if (models.status !== 200 || models.headers.get("access-control-allow-origin") !== deskOrigin || !ids.includes(model)) {
    fail(`GET ${relay}/models: ${models.status}, models ${ids.join(", ") || "none"}; want 200, CORS for ${deskOrigin}, and ${model}.`);
  } else if (!list.relay || list.relay.configured !== true) {
    fail(`GET ${relay}/models: the relay has no provider key, so visitors without a key are told it is not set up. Set the secret (deploy/README.md, "The model relay's key").`);
  } else {
    console.log(`ok   GET ${relay}/models: ${model}, key set${list.relay.available ? "" : ", but today's allowance is used up"}`);
  }
}

/**
 * Check the Content-Security-Policy each deployed site sends against its source.
 *
 * :param checks: From plan().
 * :param fail: Called with a message for each failure.
 */
async function checkPolicies(checks, fail) {
  const header = "content-security-policy";
  const pages = checks.networks.map((network) => ({
    name: network.name,
    site: new URL(".", network.url).href,
    policy: network.name === "desk" ? DESK_POLICY : PAGE_POLICY,
  }));
  for (const page of pages) {
    const root = await get(page.site);
    const sent = root.headers.get(header);
    if (sent === page.policy) {
      console.log(`ok   ${page.name}: ${page.site} sends the page policy of page-policy.mjs`);
    } else {
      fail(`${page.name}: ${page.site} sends ${sent === null ? "no Content-Security-Policy" : `another Content-Security-Policy than page-policy.mjs: ${sent}`}`);
    }
    const bridge = await get(`${page.site}bridge/action-bridge.html`);
    const bridgePolicy = bridge.headers.get(header) || "";
    if (bridge.status !== 200) {
      fail(`${page.name}: ${page.site}bridge/action-bridge.html answered ${bridge.status}`);
    } else if (/frame-ancestors/i.test(bridgePolicy) || bridge.headers.get("x-frame-options") !== null) {
      fail(`${page.name}: the bridge page may not be framed (frame-ancestors or X-Frame-Options), so no other site can call this one`);
    } else {
      console.log(`ok   ${page.name}: the bridge page can be framed by a calling site`);
    }
    const worker = await get(`${page.site}runtime/sandbox-worker.js`);
    const workerPolicy = worker.headers.get(header) || "";
    if (worker.status !== 200) {
      fail(`${page.name}: ${page.site}runtime/sandbox-worker.js answered ${worker.status}`);
    } else if (!/script-src blob:/.test(workerPolicy) || /script-src 'self'/.test(workerPolicy)) {
      fail(`${page.name}: runtime/sandbox-worker.js does not keep its own policy: ${workerPolicy || "none sent"}`);
    } else {
      console.log(`ok   ${page.name}: runtime/sandbox-worker.js keeps its own policy`);
    }
  }
  for (const seller of checks.sellers) {
    const root = await get(seller.site);
    const sent = root.headers.get(header);
    if (sent === SELLER_POLICY) {
      console.log(`ok   seller ${seller.id}: ${seller.site} sends the policy that runs no script`);
    } else {
      fail(`seller ${seller.id}: ${seller.site} sends ${sent === null ? "no Content-Security-Policy" : `another Content-Security-Policy than page-policy.mjs: ${sent}`}`);
    }
  }
}

/**
 * Check the files that other entries' directories read from the desk and Tally House
 * (tools/site-listings.mjs writes them): JSON, for this address, readable from any origin.
 *
 * :param checks: From plan().
 * :param fail: Called with a message for each failure.
 */
async function checkListings(checks, fail) {
  const lists = (endpoint) => (json) => json.agents?.length === 1 && json.agents[0].endpoint === endpoint;
  const files = [
    [`${checks.desk}.well-known/agent-phonebook.json`, lists(`${checks.desk}guild_desk.network.json`)],
    [`${checks.site}.well-known/agent-phonebook.json`, lists(`${checks.site}guild_arbiter.network.json`)],
    [`${checks.desk}sidereal-domain.json`, (json) => Boolean(json.mineral && json.colour && json.about) && json.about.length <= 140],
  ];
  for (const [url, good] of files) {
    const answer = await get(url);
    const json = await answer.json().catch(() => null);
    const isJson = /^application\/json/.test(answer.headers.get("content-type") || "");
    const open = answer.headers.get("access-control-allow-origin") === "*";
    if (answer.status === 200 && isJson && open && json && good(json)) {
      console.log(`ok   ${url}`);
    } else {
      fail(`${url}: status ${answer.status}, ${isJson ? "JSON" : "not JSON"}, ${open ? "open to any origin" : "no Access-Control-Allow-Origin: *"}, ${json && good(json) ? "right content" : "not the content this build wrote"}`);
    }
  }
}

/**
 * Run the script.
 *
 * :param argv: The arguments after the script name.
 * :return: The exit code.
 */
async function main(argv) {
  let use = "production";
  let dryRun = false;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--dry-run") {
      dryRun = true;
    } else if (argv[index] === "--use" && index + 1 < argv.length) {
      use = argv[index + 1];
      index += 1;
    } else {
      console.error("Usage: node deploy/check-production.mjs [--use local|production] [--dry-run]");
      return 2;
    }
  }
  let checks;
  try {
    checks = plan(await readJson("shared/site-addresses.json"), await readJson("shared/arbiter-keys.json"), use, {allowMissingKeys: dryRun});
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  if (dryRun) {
    if (checks.missingKeys) {
      console.log(`warning: shared/arbiter-keys.json has no ${use} keys yet (deploy/README.md, step 2). The real run refuses until they are there; the plan below leaves the key check out.`);
    }
    for (const network of checks.networks) {
      console.log(`would run: node tools/agentify/scripts/check_partner.mjs ${network.url}`);
    }
    const keys = checks.missingKeys ? "keys: none yet" : `keys ${checks.kids.join(", ")}`;
    console.log(`would check the arbiter at ${checks.arbiter} (rules, ${keys}, api, landing page, registered-origins.json)`);
    for (const seller of checks.sellers) {
      console.log(`would check the seller ${seller.id} at ${seller.site}`);
    }
    console.log(`would check the model relay at ${checks.relay} (the desk's manifest, preflights, models; no model call)`);
    if (use === "production") {
      console.log("would check the page policy each site sends against services/arbiter/src/page-policy.mjs, and the listing files other directories read");
    }
    return 0;
  }
  const failures = [];
  const fail = (message) => {
    failures.push(message);
    console.log(`FAIL ${message}`);
  };
  for (const network of checks.networks) {
    console.log(`\n== ${network.name}: check_partner.mjs ${network.url}`);
    const run = spawnSync(process.execPath, [CHECK_PARTNER, network.url], {encoding: "utf8"});
    process.stdout.write(run.stdout || "");
    process.stderr.write(run.stderr || "");
    if (run.status !== 0) {
      fail(`check_partner.mjs ${network.url} exited with ${run.status}.`);
    }
  }
  console.log(`\n== the arbiter at ${checks.arbiter}`);
  try {
    await checkArbiter(checks, fail);
  } catch (error) {
    fail(`the arbiter at ${checks.arbiter} could not be reached: ${error.message}`);
  }
  console.log(`\n== the model relay at ${checks.relay}`);
  try {
    await checkRelay(checks, fail);
  } catch (error) {
    fail(`the model relay at ${checks.relay} could not be reached: ${error.message}`);
  }
  if (use === "production") {
    console.log("\n== the page policy each site sends");
    try {
      await checkPolicies(checks, fail);
      await checkListings(checks, fail);
    } catch (error) {
      fail(`the page policies or the listing files could not be read: ${error.message}`);
    }
  }
  console.log("");
  if (failures.length) {
    console.log(`FAILED: ${failures.length} check(s).`);
    return 1;
  }
  console.log(`OK: every ${use} site answers as a calling site expects.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
