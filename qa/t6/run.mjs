#!/usr/bin/env node
// T6: Guild Street's members' agents and the desk's scoper on a real model, run in Node
// through the desk's own runtime and page code. See qa/t6/README.md.
//
//   node qa/t6/run.mjs --dry-run            # no key, no network: checks the tool itself
//   T6_API_KEY=... node qa/t6/run.mjs       # a real model (read the README first)
//
// Settings: T6_API_KEY (required for a real run), T6_BASE_URL, T6_MODEL, T6_RUNS,
// T6_RULE_RUNS, T6_ONLY, T6_TODAY, T6_CALL_TIMEOUT_MS; flags --dry-run, --only=1,3,
// --runs=N, --rule-runs=N, --today=YYYY-MM-DD. The key is never printed or saved.
import { Config, Redactor } from "./lib/config.mjs";
import { LocalWeb } from "./lib/local-web.mjs";
import { DryRouter } from "./lib/dry-router.mjs";
import { Report } from "./lib/report.mjs";

const HELP = `Usage: node qa/t6/run.mjs [--dry-run] [--only=1,3] [--runs=N] [--rule-runs=N] [--today=YYYY-MM-DD]

Environment:
  T6_API_KEY       your router key (required unless --dry-run). Never printed or saved.
  T6_BASE_URL      OpenAI-compatible router (default: the desk's router in agent-manifest.json)
  T6_MODEL         model (default: the desk network's model)
  T6_RUNS          runs per item, but for item 7 (default 20)
  T6_RULE_RUNS     passes over item 7's cases (default 3; one pass is about 76 model calls)
  T6_ONLY          items to run, such as 1,3 (default all)
  T6_TODAY         pin "today" for the board and members (default: the real date)
  T6_CALL_TIMEOUT_MS  limit for one model call (default 120000)

Items:
${Object.entries(Config.ITEMS).map(([id, title]) => `  ${id}. ${title}`).join("\n")}
`;

/**
 * The command-line program.
 */
class T6 {
  /**
   * Run the tool.
   *
   * :return: The exit code.
   */
  static async main() {
    let config;
    try {
      config = await Config.load(process.argv.slice(2), process.env);
    } catch (error) {
      // These messages never hold the key: Config writes them without it.
      console.error(`t6: ${error.message}`);
      return 2;
    }
    if (config.help) {
      console.log(HELP);
      return 0;
    }
    const redactor = new Redactor(config.key);
    // Any message that reaches the console goes through the redactor.
    process.on("unhandledRejection", (reason) => {
      console.error(`t6: unhandled: ${redactor.text(reason && reason.message ? reason.message : reason)}`);
    });
    const dryRouter = config.dryRun ? new DryRouter(config.key) : null;
    const web = new LocalWeb({
      routerOrigin: config.routerOrigin,
      router: dryRouter ? dryRouter.handle : null,
      callTimeoutMs: config.callTimeoutMs,
    });
    await web.load();
    web.install();
    // Load the desk's page code only now: it reads the stand-in page when it loads.
    const { DeskPage, MemberRound, ModelLog } = await import("./lib/desk-page.mjs");
    const { Items } = await import("./lib/items.mjs");
    await DeskPage.setup(config, web, redactor);
    const model = config.model || config.defaultModel;
    const started = new Date();
    console.log(`T6 ${config.dryRun ? "DRY RUN (scripted router, no model, no network)" : "real model"}`);
    console.log(`router ${config.baseUrl}  model ${model}  runs ${config.runs}${config.only.includes(7) ? ` (item 7: ${config.ruleRuns})` : ""}  items ${config.only.join(",")}  today ${DeskPage.today()}`);
    console.log("key: from T6_API_KEY, not shown and not saved");
    const items = [];
    let stopped = null;
    for (const id of config.only) {
      const item = await Items[`item${id}`](config);
      item.title = Config.ITEMS[id];
      process.stdout.write(`\nitem ${id}: ${item.title}\n`);
      const records = await Items.runAll(item, item.runs || config.runs, redactor, (index, record) => {
        const mark = record.error ? "E" : (record.pass === true || record.complete === true) ? "." : (record.pass === false || record.complete === false) ? "x" : "o";
        process.stdout.write(mark);
        if ((index + 1) % 10 === 0) {
          process.stdout.write(` ${index + 1}\n`);
        }
      });
      process.stdout.write("\n");
      await item.close?.();
      items.push({
        id: item.id,
        title: item.title,
        kind: item.kind,
        criterion: item.criterion,
        observationOnly: item.observationOnly,
        threshold: item.threshold,
        members: item.members,
        cases: item.cases,
        summary: Report.summarize(item, records),
        records: records,
      });
      if (ModelLog.fatal) {
        stopped = `The router refused the request: ${ModelLog.fatal}`;
        console.error(`\nt6: stopping. ${stopped}`);
        break;
      }
    }
    const totals = {
      modelCalls: items.reduce((sum, item) => sum + item.summary.modelCalls, 0),
      requestChars: items.reduce((sum, item) => sum + item.summary.requestChars, 0),
      usage: Report.usage(items.flatMap((item) => item.records)),
    };
    const data = {
      tool: "guild-street-t6",
      version: 1,
      dryRun: config.dryRun,
      startedAt: started.toISOString(),
      finishedAt: new Date().toISOString(),
      today: DeskPage.today(),
      // The version of docs/08-member-reply-protocol.md the desk read these answers under. A
      // recording made from this file (sites/desk/recordings/make-recording.mjs) carries it.
      replyProtocol: MemberRound.REPLY_PROTOCOL,
      baseName: Report.baseName(started, config, model),
      resultsDir: config.resultsDir || undefined,
      config: {
        baseUrl: config.baseUrl,
        model: model,
        modelSource: config.model ? "T6_MODEL" : "guild_desk.network.json llm_config",
        runs: config.runs,
        ruleRuns: config.ruleRuns,
        only: config.only,
        todayPinned: config.today || null,
        callTimeoutMs: config.callTimeoutMs,
        key: "read from T6_API_KEY; not recorded",
      },
      runtime: {
        runtime: "sites/desk/runtime (Engine, manual agent loop, LlmClient), as a static deploy runs it",
        networks: "sites/desk/guild_desk.network.json and sites/members/<name>/<name>_agent.network.json, compiled by the runtime",
        page: "sites/desk/js/board.js, member-calls.js, member-round.js, member-answer.js on the desk tests' stand-in page",
        memberReads: "sites/members/<name>/bridge/bridge-actions.js (member-actions.js, member-rules.js) registered under the member's origin in place of the hidden frame",
      },
      dryRouterCheck: dryRouter ? {calls: dryRouter.calls, withKey: dryRouter.authorized, refused: dryRouter.refused, labelOffered: dryRouter.labelOffered} : null,
      refusedOrigins: [...new Set(web.refused)],
      stopped: stopped,
      totals: totals,
      items: items,
    };
    let paths;
    try {
      paths = await Report.write(data, redactor);
    } catch (error) {
      console.error(`t6: ${redactor.text(error.message)}`);
      return 1;
    }
    console.log("");
    const rows = items.map((item) => Report.row(item, item.summary));
    console.log(redactor.text(Report.table(["item", "result", "median", "p90", "model calls"], rows)));
    console.log("");
    console.log(`model calls ${totals.modelCalls}, request size about ${Math.round(totals.requestChars / 4000)}k tokens (4 characters a token)${totals.usage ? `, router-reported tokens in ${totals.usage.prompt_tokens} out ${totals.usage.completion_tokens}` : ""}`);
    if (dryRouter) {
      console.log(`dry-run router: ${dryRouter.calls} calls, ${dryRouter.authorized} with the expected key, ${dryRouter.refused} refused, ${dryRouter.labelOffered} from an agent whose quote tool takes a label`);
    }
    if (data.refusedOrigins.length) {
      console.log(`blocked addresses: ${data.refusedOrigins.join(", ")}`);
    }
    console.log(`results: ${paths.json}`);
    console.log(`         ${paths.md}`);
    return stopped ? 1 : 0;
  }
}

process.exitCode = await T6.main();
// A member's agent that ran past the round's limit may still be waiting on the router.
// The results are written; do not wait for it.
process.exit(process.exitCode);
