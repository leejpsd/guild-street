// One file of a member's site that never comes costs nobody their member: the runtime asks for it
// again (runtime/more-tries.js), and drops a bridge page that is not ready in time for a fresh
// one (runtime/action-transport.js, connectFrame). Here Mina's real site is served over HTTP by a
// server that holds one request open for ever, answers slowly or fails once, and the desk's
// real engine and connector ask her agent (its model is scripted) and read her site.
// A Node test has no frames, so FrameStandIn loads the bridge page's real files, by their real
// imports, from that server, stops them when the frame is removed, as a browser does, and
// answers with the member's own code.
// Run from the repository root: node --test "sites/desk/tests/*.test.mjs"
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test, { after, beforeEach } from "node:test";
import { LlmClient } from "../runtime/llm.js";
import { MoreTries } from "../runtime/more-tries.js";
import { ActionBridgeClient } from "../runtime/action-transport.js";
import { keptFetch } from "../runtime/remote.js";
import { AssistantMount } from "./site_harness.mjs";
import { DeskEngine } from "./member_fixtures.mjs";
import { MemberHost } from "./member_host.mjs";
import { MemberCalls } from "../js/member-calls.js";
import { ModelAccess } from "../js/model-access.js";
import { registerActions } from "../../members/mina/bridge/bridge-actions.js";

const PROTOCOL = "nsdeploy-actions-v1";
const SENTENCE = "Can you take a standard design package (Landing page design) due 2030-01-18?";
const ANSWER = "TAKES: design\nDECLINES: none\nCONDITIONS: none";

/**
 * The bridge page of a member's site in a hidden frame, without a browser.
 */
class FrameStandIn {
  static all = [];

  constructor() {
    this.contentWindow = {postMessage: (data, origin, ports) => this.connected(ports[0])};
    this.stop = new AbortController();
    this.timer = null;
    this.executed = [];
    FrameStandIn.all.push(this);
  }

  /**
   * The page appended the frame: load its page, then say it is ready until connected.
   */
  async load() {
    try {
      const html = await this.text(this.src);
      const seen = new Set();
      const script = new URL(/<script type="module" src="([^"]+)"/.exec(html)[1], this.src).href;
      const first = await this.module(script, seen);
      // What the page's script asks for at once (runtime/action-bridge.js), by its own words.
      const names = [...(/for \(const name of \[([^\]]+)\]/.exec(first) || ["", ""])[1].matchAll(/"([^"]+)"/g)].map((match) => `./${match[1]}.js`);
      const early = names.length ? [...names, "./action-transport.js"].map((name) => new URL(name, script).href) : [];
      const [manifest] = await Promise.all([
        this.text(new URL("agent-manifest.json", this.src).href),
        ...[...early, new URL("bridge-actions.js", this.src).href].map((url) => this.module(url, seen)),
      ]);
      await this.module(new URL(JSON.parse(manifest).actions.module, this.src).href, seen);
    } catch (error) {
      return;
    }
    const say = () => globalThis.window.tell({source: this.contentWindow, origin: new URL(this.src).origin, data: {protocol: PROTOCOL, type: "ready"}});
    this.timer = setInterval(say, 20);
    say();
  }

  /**
   * Fetch one file until the frame is removed.
   */
  async text(url) {
    const response = await fetch(url, {signal: this.stop.signal});
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return response.text();
  }

  /**
   * Fetch a module and what it imports, side by side, as a browser does.
   */
  async module(url, seen) {
    if (seen.has(url)) {
      return "";
    }
    seen.add(url);
    const text = await this.text(url);
    await Promise.all([...text.matchAll(/^import (?:[^;"]*?from )?"(\.[^"]+)";/gms)].map((match) => this.module(new URL(match[1], url).href, seen)));
    return text;
  }

  /**
   * Answer the page's calls with the member's own shared reads.
   */
  connected(port) {
    clearInterval(this.timer);
    this.port = port;
    const actions = new Map();
    registerActions({register: (definition) => actions.set(definition.name, definition)});
    port.onmessage = async ({data}) => {
      if (data.type === "catalog") {
        port.postMessage({id: data.id, ok: true, value: [...actions.values()].map((action) => JSON.parse(JSON.stringify(action)))});
        return;
      }
      this.executed.push(data);
      port.postMessage({id: data.id, ok: true, value: JSON.parse(JSON.stringify(await actions.get(data.name).execute(data.args, {})))});
    };
  }

  remove() {
    this.removed = true;
    clearInterval(this.timer);
    this.stop.abort();
    if (this.port) {
      this.port.close();
    }
  }
}

/**
 * Mina's site on a local server whose files can be held, slowed or failed.
 */
class Site {
  static ROOT = fileURLToPath(new URL("../../members/mina/", import.meta.url));

  static async open() {
    const site = new Site();
    site.host = new MemberHost(Site.ROOT);
    site.port = await site.host.listen(0);
    site.base = `http://127.0.0.1:${site.port}`;
    site.networkUrl = `${site.base}/mina_agent`;
    return site;
  }

  /**
   * Answer a file in another way for its first requests.
   *
   * :param path: The file.
   * :param how: (request, response, serve) => void; serve() answers as usual.
   * :param times: For how many requests.
   */
  spoil(path, how, times = 1) {
    let left = times;
    this.host.routes[path] = (request, response) => {
      const serve = () => {
        const route = this.host.routes[path];
        delete this.host.routes[path];
        // handle() has listed this request already.
        this.host.requests.pop();
        const served = this.host.handle(request, response);
        this.host.routes[path] = route;
        return served;
      };
      left -= 1;
      if (left < 0) {
        serve();
      } else {
        how(request, response, serve);
      }
    };
  }

  asked(path) {
    return this.host.requests.filter((request) => request.path === path).length;
  }
}

const NEVER = () => {};
const FAIL = (request, response) => {
  response.writeHead(503);
  response.end("Down");
};
const HANG_UP = (request) => request.socket.destroy();

const site = await Site.open();
const listeners = new Set();
const saved = {
  chat: LlmClient.prototype.chat, first: MoreTries.FIRST_MS, most: MoreTries.MOST_MS, least: MoreTries.LEAST_MS, again: MoreTries.AGAIN_MS,
  window: globalThis.window, append: document.body.append, create: document.createElement, storage: globalThis.localStorage,
};
globalThis.window ||= {};
const addBefore = window.addEventListener;
const removeBefore = window.removeEventListener;
window.addEventListener = (type, listener) => (type === "message" ? listeners.add(listener) : addBefore && addBefore.call(window, type, listener));
window.removeEventListener = (type, listener) => (type === "message" ? listeners.delete(listener) : removeBefore && removeBefore.call(window, type, listener));
window.tell = (event) => [...listeners].forEach((listener) => listener(event));
document.createElement = (tag) => (tag === "iframe" ? new FrameStandIn() : saved.create.call(document, tag));
document.body.append = (...nodes) => {
  for (const node of nodes) {
    if (node instanceof FrameStandIn) {
      node.load();
    } else {
      saved.append.call(document.body, node);
    }
  }
};
globalThis.localStorage ||= {getItem: () => null, setItem: () => {}, removeItem: () => {}};
// A tenth of the page's own waits: the server is on this computer.
MoreTries.FIRST_MS = 300;
MoreTries.MOST_MS = 4500;
MoreTries.AGAIN_MS = 3000;
MoreTries.LEAST_MS = 300;

after(async () => {
  LlmClient.prototype.chat = saved.chat;
  await site.host.close();
});

/**
 * Mina's agent on a scripted model: it reads her profile and a quote, then answers.
 */
const agent = {calls: 0, lose: 0};
LlmClient.prototype.chat = async function (request) {
  agent.calls += 1;
  const span = this.trace.start("model_call", {parent: request.parentSpan, model: request.model});
  if (agent.lose > 0) {
    agent.lose -= 1;
    this.trace.fail(span, new Error("Couldn’t connect to the AI router."));
    throw new Error("Couldn’t connect to the AI router.");
  }
  this.trace.end(span, {});
  const results = request.messages.filter((message) => message.role === "tool");
  if (results.length === 0) {
    const tool = (name, args) => ({id: `call-${name}`, type: "function", function: {name: `website_${name}`, arguments: JSON.stringify(args)}});
    return {content: "", toolCalls: [tool("get_profile", {}), tool("quote_work", {packageId: "design", size: "standard", deadline: "2030-01-18"})]};
  }
  agent.results = results.map((message) => message.content);
  return {content: ANSWER, toolCalls: []};
};

/**
 * A first visit to a site that has every file.
 */
function anew() {
  site.host.routes = {};
  site.host.requests.length = 0;
  MoreTries.dropFrames(site.base);
  FrameStandIn.all.length = 0;
  MoreTries.took.clear();
  MoreTries.files.length = 0;
}

beforeEach(() => {
  anew();
  agent.calls = 0;
  agent.lose = 0;
  agent.results = [];
});

/**
 * Ask Mina's agent once through the board's connector, then read her site as the board does.
 *
 * :return: {outcome, reads, took, calls}.
 */
async function round(timeLimitMs = MemberCalls.TIME_LIMIT_MS) {
  const engine = await DeskEngine.start();
  engine.top.manifest = {...engine.top.manifest, allowed_peers: [site.base]};
  const calls = AssistantMount.calls;
  calls.timeLimitMs = timeLimitMs;
  const since = Date.now();
  const [outcome] = await Promise.all(calls.ask([{handle: "mina", networkUrl: site.networkUrl, requestText: SENTENCE}]));
  const took = Date.now() - since;
  await calls.idle();
  const reads = [];
  if (outcome.ok) {
    reads.push(await calls.read({handle: "mina", networkUrl: site.networkUrl}, "get_profile", {}));
    reads.push(await calls.read({handle: "mina", networkUrl: site.networkUrl}, "quote_work", {packageId: "design", size: "standard", label: "Landing page design"}));
  }
  return {outcome: outcome, reads: reads, took: took, calls: calls};
}

/**
 * Check that Mina answered, her site was read, and every call to her reads ran exactly once.
 */
function answered(result, why) {
  assert.deepEqual(result.outcome, {ok: true, text: ANSWER}, why);
  assert.deepEqual(result.reads.map((read) => read.ok), [true, true], `${why}: ${JSON.stringify(result.reads)}`);
  assert.ok(agent.results.length === 2 && agent.results.every((text) => /"ok":true|"status":"succeeded"/.test(text)), `${why}: her agent's reads failed: ${agent.results}`);
  const executed = FrameStandIn.all.flatMap((frame) => frame.executed);
  assert.equal(executed.length, 4, `${why}: four reads were asked for.`);
  assert.equal(new Set(executed.map((call) => call.requestId)).size, 4, `${why}: a call was sent twice.`);
  assert.equal(result.calls.sent.filter((entry) => entry.kind === "sentence").length, 1, `${why}: the sentence went twice.`);
  // One frame stays for the next read, and only for a while.
  assert.deepEqual(FrameStandIn.all.map((frame) => Boolean(frame.removed)), FrameStandIn.all.map((frame, index, all) => index < all.length - 1), `${why}: frames left on the page.`);
}

test("the site as it is: one frame for the agent's reads and the page's, every file of it asked for once", async () => {
  answered(await round(), "healthy");
  assert.equal(FrameStandIn.all.length, 1);
  for (const file of ["/bridge/action-bridge.html", "/runtime/action-bridge.js", "/runtime/action-transport.js", "/runtime/actions.js", "/bridge/bridge-actions.js", "/member-actions.js", "/member-rules.js", "/member-data.js"]) {
    assert.equal(site.asked(file), 1, file);
  }
  MoreTries.dropFrames(site.base);
  assert.ok(FrameStandIn.all[0].removed);
  // It goes by itself after a while, and the next read loads one of its own.
  const keep = MoreTries.KEEP_MS;
  MoreTries.KEEP_MS = 30;
  try {
    anew();
    await round();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.ok(FrameStandIn.all[0].removed);
    assert.equal((await AssistantMount.calls.read({handle: "mina", networkUrl: site.networkUrl}, "get_profile", {})).ok, true);
    assert.equal(FrameStandIn.all.length, 2);
  } finally {
    MoreTries.KEEP_MS = keep;
  }
});

test("the bridge page asks for its files in four steps, none waiting for another it does not need", async () => {
  // Each file takes a while: the page is ready after about four of them, where nine came one by one.
  const DELAY = 60;
  const {handle} = site.host;
  site.host.handle = function (request, response) {
    return new Promise((resolve) => setTimeout(resolve, DELAY)).then(() => handle.call(this, request, response));
  };
  try {
    const client = new ActionBridgeClient(`${site.base}/bridge/action-bridge.html`, "Mina");
    await client.connect();
    client.dispose();
  } finally {
    site.host.handle = handle;
  }
  const took = MoreTries.took.get(`${site.base}/bridge/action-bridge.html`);
  assert.ok(took >= 4 * DELAY && took < 6.5 * DELAY, `${took} ms`);
});

test("reads made at once wait for the member's one frame; a read that takes long is not waited for", async () => {
  const url = `${site.base}/bridge/action-bridge.html`;
  const read = async (args = {}) => {
    const client = new ActionBridgeClient(url, "Mina");
    await client.connect();
    try {
      return await client.request("execute", {name: "get_profile", args: args, requestId: `r${Math.random()}`});
    } finally {
      client.dispose();
    }
  };
  await read();
  assert.deepEqual((await Promise.all([read(), read(), read()])).map((profile) => profile.name), ["Mina Park", "Mina Park", "Mina Park"]);
  assert.equal(FrameStandIn.all.length, 1);
  const wait = MoreTries.WAIT_MS;
  MoreTries.WAIT_MS = 40;
  try {
    const busy = new ActionBridgeClient(url, "Mina");
    await busy.connect();
    FrameStandIn.all[0].port.onmessage = () => {};
    const never = busy.request("execute", {name: "get_profile", args: {}, requestId: "stuck"});
    assert.equal((await read()).name, "Mina Park");
    assert.equal(FrameStandIn.all.length, 2);
    // A frame that owes an answer is not used again.
    busy.dispose();
    await assert.rejects(never, /outcome unknown/);
    assert.equal(FrameStandIn.all[0].removed, true);
  } finally {
    MoreTries.WAIT_MS = wait;
  }
});

test("a file of the bridge page held open for ever is asked for again, whichever it is", async () => {
  for (const file of ["/bridge/action-bridge.html", "/runtime/actions.js", "/runtime/form-actions.js", "/runtime/discovered-actions.js", "/bridge/agent-manifest.json", "/bridge/bridge-actions.js", "/member-actions.js", "/member-data.js"]) {
    anew();
    site.spoil(file, NEVER);
    const result = await round();
    answered(result, file);
    assert.equal(FrameStandIn.all.length, 2, `${file}: one frame more than usual.`);
    assert.ok(result.took >= 300 && result.took < 2500, `${file}: ${result.took} ms`);
  }
});

test("two files held are one new frame, the same file held twice two", async () => {
  site.spoil("/runtime/actions.js", NEVER);
  site.spoil("/member-actions.js", NEVER);
  answered(await round(), "two held");
  // Both are asked for at once now, so one new frame is enough.
  assert.equal(FrameStandIn.all.length, 2);
  // The same file twice takes a third.
  anew();
  site.spoil("/runtime/actions.js", NEVER, 2);
  answered(await round(), "held twice");
  assert.equal(FrameStandIn.all.length, 3);
});

test("a file held at a later look, after the member's frame has gone", async () => {
  // The first frame has it; the second one does not.
  let asked = 0;
  site.spoil("/member-rules.js", (request, response, serve) => {
    asked += 1;
    if (asked !== 2) {
      serve();
    }
  }, 3);
  const {calls} = await round();
  MoreTries.dropFrames(site.base);
  assert.equal((await calls.read({handle: "mina", networkUrl: site.networkUrl}, "get_profile", {})).ok, true);
  assert.equal(FrameStandIn.all.length, 3);
});

test("the manifest and the network file, which the page fetches itself, are asked for again", async () => {
  for (const file of ["/agent-manifest.json", "/mina_agent.network.json", "/links.json"]) {
    for (const how of [NEVER, FAIL, HANG_UP]) {
      anew();
      site.spoil(file, how);
      answered(await round(), `${file} ${how.name}`);
      assert.equal(site.asked(file), file === "/agent-manifest.json" ? 3 : 2, `${file} ${how.name}`);
    }
  }
});

test("a body that stops half way is a file that did not come", async () => {
  site.spoil("/mina_agent.network.json", (request, response) => {
    response.writeHead(200, {"Content-Type": "application/json"});
    response.write("{\"tools\":");
  });
  answered(await round(), "half a body");
});

test("a file of the bridge page that fails once is asked for again", async () => {
  for (const how of [FAIL, HANG_UP]) {
    anew();
    site.spoil("/bridge/bridge-actions.js", how);
    answered(await round(), how.name);
    assert.equal(FrameStandIn.all.length, 2);
  }
});

test("on a slow line a frame that is only slow is not dropped, and every member answers", async () => {
  // Every file takes longer than the first try gives a whole frame on a fast line.
  const {handle} = site.host;
  site.host.handle = function (request, response) {
    return new Promise((resolve) => setTimeout(resolve, 120)).then(() => handle.call(this, request, response));
  };
  try {
    answered(await round(), "slow");
    assert.equal(FrameStandIn.all.length, 1, "A slow frame was dropped.");
    assert.ok(MoreTries.took.get(`${site.base}/bridge/action-bridge.html`) > MoreTries.FIRST_MS, "It was not slow enough to say anything.");
  } finally {
    site.host.handle = handle;
  }
});

test("a site that never sends a file is said not to have answered in time, with no window to open, and nothing was sent", async () => {
  site.spoil("/bridge/bridge-actions.js", NEVER, Infinity);
  MoreTries.FIRST_MS = 60;
  try {
    const {outcome, took, calls} = await round();
    assert.deepEqual(outcome, {ok: false, problem: `127.0.0.1:${site.port} did not answer in time, though this page asked more than once: their site or this connection is slow. Ask again in a moment.`});
    assert.ok(took >= 60 * 6 && took < 3000, `${took} ms`);
    assert.equal(FrameStandIn.all.length, 3);
    assert.equal(agent.calls, 0);
    assert.deepEqual(calls.sent.filter((entry) => entry.kind === "sentence"), []);
    assert.equal(calls.unsent.length, 1);
    // The same for a file the page fetches.
    anew();
    site.spoil("/agent-manifest.json", NEVER, Infinity);
    const gone = await round();
    assert.equal(gone.outcome.problem, outcome.problem);
    assert.equal(site.asked("/agent-manifest.json"), 3);
  } finally {
    MoreTries.FIRST_MS = 300;
  }
});

test("a site that refuses the connection is named at once", async () => {
  const gone = await Site.open();
  await gone.host.close();
  const engine = await DeskEngine.start();
  engine.top.manifest = {...engine.top.manifest, allowed_peers: [gone.base]};
  const since = Date.now();
  const [outcome] = await Promise.all(AssistantMount.calls.ask([{handle: "mina", networkUrl: gone.networkUrl, requestText: SENTENCE}]));
  assert.match(outcome.problem, /^Could not reach 127\.0\.0\.1:\d+: the site is down/);
  assert.ok(Date.now() - since < 250);
});

test("the waits: short on a fast line, longer on a slow one, never longer in all than before for a page that was ready", () => {
  const own = {FIRST_MS: MoreTries.FIRST_MS, MOST_MS: MoreTries.MOST_MS, AGAIN_MS: MoreTries.AGAIN_MS, LEAST_MS: MoreTries.LEAST_MS};
  Object.assign(MoreTries, {FIRST_MS: saved.first, MOST_MS: saved.most, AGAIN_MS: saved.again, LEAST_MS: saved.least});
  const rounded = (tries) => tries.map(Math.round);
  try {
    const url = "https://mina.example/bridge/action-bridge.html";
    const paced = (...files) => {
      MoreTries.files = files.map((ms) => ({origin: "https://mina.example", ms: ms}));
      return [rounded(MoreTries.fileTries(url)), rounded(MoreTries.frameTries(url))];
    };
    // Nothing known, an ordinary line, and one slow file among fast ones: 3, 5 and 10 seconds.
    for (const files of [[], [60, 80, 70, 60], [2900, 60, 70, 60], [250, 250]]) {
      assert.deepEqual(paced(...files), [[3000, 5000, 10000], [3000, 5000, 10000]], String(files));
    }
    for (const [ms, file, frame] of [[500, [3000, 5000, 10000], [6000, 10000, 20000]], [1000, [5000, 8333, 16667], [12000, 20000, 13000]], [2500, [12500, 32500], [45000]], [6000, [45000], [45000]]]) {
      assert.deepEqual(paced(ms, ms, ms), [file, frame], `${ms} ms a file`);
      assert.ok(frame.reduce((sum, each) => sum + each, 0) <= MemberCalls.TIME_LIMIT_MS / 2);
    }
    // Another site's files say what the line is like until this one's came.
    MoreTries.files = [{origin: "https://tomas.example", ms: 1000}];
    assert.equal(MoreTries.pace(url), 1000);
    for (const [took, tries] of [[100, [2000, 2000, 6000]], [850, [2550, 2550, 4900]], [1500, [4500, 5500]], [2500, [10000]], [9000, [27000]]]) {
      MoreTries.ready(url, took);
      assert.deepEqual(MoreTries.frameTries(url), tries, `${took} ms`);
    }
  } finally {
    Object.assign(MoreTries, own);
    anew();
  }
});

test("what has an effect goes once: a POST, a call already sent, a window", async () => {
  const before = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = async () => {
    posts += 1;
    throw new TypeError("Failed to fetch");
  };
  try {
    await assert.rejects(keptFetch(`${site.base}/_nsdeploy/links`, {method: "POST", body: "{}"}), /Failed to fetch/);
    assert.equal(posts, 1);
  } finally {
    globalThis.fetch = before;
  }
  // A frame that goes silent after the call: the call fails, with no second one.
  const url = `${site.base}/bridge/action-bridge.html`;
  const client = new ActionBridgeClient(url, "Mina");
  await client.connect();
  const [frame] = FrameStandIn.all;
  frame.port.onmessage = ({data}) => frame.executed.push(data);
  const answer = client.request("execute", {name: "get_profile", args: {}, requestId: "r1"});
  await new Promise((resolve) => setTimeout(resolve, 50));
  client.dispose();
  await assert.rejects(answer, /outcome unknown/);
  assert.equal(frame.executed.length, 1);
  assert.equal(FrameStandIn.all.length, 1);
});

test("a call that is stopped loads no further frame", async () => {
  site.spoil("/bridge/bridge-actions.js", NEVER, Infinity);
  const stop = new AbortController();
  const client = new ActionBridgeClient(`${site.base}/bridge/action-bridge.html`, "Mina");
  stop.signal.addEventListener("abort", () => client.dispose());
  const opening = client.connect(false, stop.signal);
  setTimeout(() => stop.abort(), 60);
  await assert.rejects(opening, /closed/);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(FrameStandIn.all.length, 1);
});

test("an answer the network lost is asked for once more, by itself, when there is time", async () => {
  agent.lose = 1;
  const {outcome, calls} = await round();
  assert.deepEqual(outcome, {ok: true, text: ANSWER});
  assert.equal(agent.calls, 3, "One lost call, then her agent's two.");
  // The page's log says it went twice, since it did.
  assert.deepEqual(calls.sent.filter((entry) => entry.kind === "sentence").map((entry) => entry.text), [SENTENCE, SENTENCE]);
  assert.equal(calls.problem(), null, "The round still counts as running.");
  assert.deepEqual(DeskEngine.cards, [], "The runtime's own consent card came up.");
  // Lost twice: once more is all, and the card says why.
  agent.calls = 0;
  agent.lose = 5;
  const twice = await round();
  assert.match(twice.outcome.problem, /^Error from 127\.0\.0\.1:\d+: Couldn’t connect to the AI router\./);
  assert.equal(agent.calls, 2);
  // Not enough of the member's time left: not asked.
  agent.calls = 0;
  agent.lose = 1;
  assert.equal((await round(MemberCalls.SECOND_ASK_MS - 1000)).outcome.ok, false);
  assert.equal(agent.calls, 1);
});

test("an answer refused by the AI service, or empty, is the visitor's to ask for again", () => {
  const spans = new Map([["r1", {id: "r1", kind: "run", parent: null}], ["mina", {id: "mina", kind: "remote_call", parent: "r1", peerOrigin: "mina.test"}]]);
  const calls = Object.create(MemberCalls.prototype);
  calls.engine = {trace: {spans: spans, events: []}};
  const last = (fields) => {
    spans.set("m1", {id: "m1", kind: "model_call", parent: "mina", ...fields});
    return calls.lostCall("mina.test", "r1");
  };
  assert.equal(last({status: "error"}), true);
  assert.equal(last({status: "error", httpStatus: 502}), false);
  assert.equal(last({status: "error", httpStatus: 200, relayLimit: "upstream"}), false);
  assert.equal(last({status: "ok"}), false);
  spans.delete("m1");
  assert.equal(calls.lostCall("mina.test", "r1"), false);
});

test("one lost request to the relay does not turn the visit into the recorded run", async () => {
  const engine = {top: {llm: {baseUrl: "https://relay.example/llm/v1/"}}};
  const tries = ModelAccess.PROBE_MS;
  ModelAccess.PROBE_MS = [30, 60];
  try {
    const on = () => new Response(JSON.stringify({relay: {available: true}}));
    const off = () => new Response(JSON.stringify({relay: {available: false}}));
    const hold = (init) => new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    const lost = () => {
      throw new TypeError("Failed to fetch");
    };
    for (const [answers, expected, count] of [[[on], true, 1], [[off], false, 1], [[hold, on], true, 2], [[lost, on], true, 2], [[hold, hold], false, 2]]) {
      let asked = 0;
      assert.equal(await ModelAccess.relayOn(engine, async (url, init) => {
        assert.equal(url, "https://relay.example/llm/v1/models");
        asked += 1;
        return answers[asked - 1](init);
      }), expected);
      assert.equal(asked, count);
    }
  } finally {
    ModelAccess.PROBE_MS = tries;
  }
});
