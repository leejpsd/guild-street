#!/usr/bin/env node
// Checks the T6 tool itself, with no model and no outside address:
// 1. --dry-run runs every item through the real runtime and page code on the scripted
//    router, and its result files hold no key. No member's agent is offered quote_work's
//    label, and item 7 asks each of its frozen cases.
// 2. A "real" run against a router on this machine that refuses the key with HTTP 401 and
//    writes the whole key back in its error, as a careless provider might. The tool must
//    stop after the first refusal, exit 1, and print and save no trace of the key.
// The router is a Node server on 127.0.0.1 with a random port, closed at the end. Result
// files go to a temporary folder that is removed afterwards.
//
//   node qa/t6/selftest.mjs
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RUN = fileURLToPath(new URL("./run.mjs", import.meta.url));
// A made-up key in a provider's shape. It is not a key to anything.
const FAKE_KEY = "sk-t6selftest-0123456789abcdefABCDEF";

/**
 * Run the tool as a child process.
 *
 * :param args: Its arguments.
 * :param env: Extra environment.
 * :return: {code, output}.
 */
function runTool(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [RUN, ...args], {env: {...process.env, T6_API_KEY: "", ...env}});
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("close", (code) => resolve({code: code, output: output}));
  });
}

/**
 * Read every file in a folder.
 *
 * :param folder: The folder.
 * :return: The files' texts joined.
 */
async function readAll(folder) {
  const texts = [];
  for (const name of await readdir(folder)) {
    texts.push(await readFile(join(folder, name), "utf8"));
  }
  return {count: texts.length, text: texts.join("\n")};
}

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) {
    failures.push(what);
  }
};

const folder = await mkdtemp(join(tmpdir(), "t6-selftest-"));
let server;
try {
  // 1. Dry run.
  const dryFolder = join(folder, "dry");
  const dry = await runTool(["--dry-run", "--runs=3", "--rule-runs=1"], {T6_RESULTS_DIR: dryFolder, TMPDIR: folder});
  const dryFiles = await readAll(dryFolder);
  check(dry.code === 0, `dry run exits 0 (got ${dry.code})`);
  check(/item\s+result/.test(dry.output) && /\b1\s+PASS 3\/3/.test(dry.output), "dry run prints the summary table, item 1 PASS 3/3");
  check(/dry-run router: (\d+) calls, \1 with the expected key, 0 refused/.test(dry.output), "every dry-run model call carried the key, only to the dry-run router");
  check(/, 0 from an agent whose quote tool takes a label/.test(dry.output), "no member's agent was offered the label input of quote_work");
  const dryData = JSON.parse(await readFile(join(dryFolder, (await readdir(dryFolder)).find((name) => name.endsWith(".json"))), "utf8"));
  const item = (id) => dryData.items.find((entry) => entry.id === id);
  check(item(1).records.every((record) => record.checks.agentDecided && record.members[0].decided[0].decidedBy === "agent"), "item 1 passes only on the agent's own decision, and says so");
  // Item 7: every case is asked once a pass, the word list's column is code's own reading of
  // Aiko's list, and the shops' files are gone.
  const judged = item(7);
  check(judged.records.length === 1 && judged.records[0].whole && judged.records[0].results.length === judged.cases.count && judged.cases.count >= 30, `item 7 asks every case once a pass (${judged.records[0].results.length} of ${judged.cases.count})`);
  check(judged.records[0].results.every((entry) => entry.answer !== null && entry.agent !== "none"), "item 7 reads an answer from every case's agent, the shops' included");
  check(judged.records[0].results.every((entry) => (entry.list === null) === ["member-rule", "written-rule"].includes(entry.group)), "item 7 scores the word list only where the rule has one");
  check(judged.summary.listed.listRight === judged.summary.groups["listed-legal"].judgments + judged.summary.groups.ordinary.judgments, "item 7's word-list score is right on its listed and ordinary groups and wrong on the two others, by their definition");
  const cases = await readFile(new URL("./cases/rule-judgment.json", import.meta.url), "utf8");
  check(!/"(?:expect|group|why)"/.test(cases), "the case file holds no answer");
  check((await readdir(folder)).every((name) => !name.startsWith("t6-shops-")), "the test shops' files are removed");
  check(dryFiles.count === 2, `dry run writes one .json and one .md (got ${dryFiles.count})`);
  check(!dryFiles.text.includes("t6key-not-real-7f3a9c1e5b04d2") && !dry.output.includes("t6key-not-real-7f3a9c1e5b04d2"), "dry-run key is in no output and no file");

  // 2. A local router that refuses and echoes the key.
  let requests = 0;
  let sawKey = false;
  server = createServer((request, response) => {
    requests += 1;
    sawKey = sawKey || request.headers.authorization === `Bearer ${FAKE_KEY}`;
    request.resume();
    response.writeHead(401, {"content-type": "application/json"});
    response.end(JSON.stringify({error: {message: `Incorrect API key provided: ${request.headers.authorization}. Key ${FAKE_KEY.slice(0, 10)}****${FAKE_KEY.slice(-6)}.`}}));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const realFolder = join(folder, "real");
  const real = await runTool(["--only=1,5", "--runs=3"], {
    T6_API_KEY: FAKE_KEY,
    T6_BASE_URL: `http://127.0.0.1:${port}/v1`,
    T6_MODEL: "selftest/model",
    T6_RESULTS_DIR: realFolder,
  });
  const realFiles = await readAll(realFolder);
  check(sawKey, "the key reached the router in the Authorization header");
  check(real.code === 1, `a refused key stops the tool with exit 1 (got ${real.code})`);
  check(/stopping\. The router refused/.test(real.output), "the tool says why it stopped");
  check(requests <= 2, `the tool stops after the first refusal (router got ${requests} requests)`);
  check(realFiles.count === 2, `the refused run still writes its two result files (got ${realFiles.count})`);
  for (const [name, text] of [["console output", real.output], ["result files", realFiles.text]]) {
    check(!text.includes(FAKE_KEY), `${name}: no full key`);
    check(!text.includes(FAKE_KEY.slice(0, 10)) && !text.includes(FAKE_KEY.slice(-6)), `${name}: no masked key pieces`);
    check(!/Bearer\s+sk-/.test(text), `${name}: no Authorization header`);
  }
  check(/\[redacted\]/.test(realFiles.text), "the router's error is kept, with the key replaced by [redacted]");
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(folder, {recursive: true, force: true});
}

console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll checks passed.");
process.exitCode = failures.length ? 1 : 0;
