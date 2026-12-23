// The router for --dry-run: an OpenAI-compatible chat-completions endpoint that answers in
// this process, in the streamed format the runtime's LlmClient reads. Its replies are
// scripted, in the manner of the desk's tests (sites/desk/tests/member_fixtures.mjs,
// FakeWeb.chat), but it stands in at the HTTP level instead of replacing LlmClient.chat,
// so a dry run also goes through LlmClient: the key check, the Authorization header and
// the stream reader.
//
// The scripted agents follow the same steps a real model is asked to take:
//   a member's agent reads get_profile and quote_work in its first reply, then answers in
//   the three lines, declining a package whose label names a legal text when the owner
//   has a rule about legal text, and putting a start or upfront rule in CONDITIONS; one
//   asked about the build only who also designs takes the design too (item 6);
//   the desk reads the board, records the request and asks scoper; scoper records four
//   packages, with the privacy notice as its own package.
// These answers say nothing about any model. They show that every path, check and report
// of the tool works.

/**
 * A scripted OpenAI-compatible router.
 */
export class DryRouter {
  /**
   * The packages the scripted scoper records for the demo sentence.
   */
  static SCOPER_PACKAGES = [
    {kind: "design", size: "standard", label: "Landing page design"},
    {kind: "frontend", size: "standard", label: "Landing page build", follows: "design"},
    {kind: "copy", size: "standard", label: "Japanese landing page copy"},
    {kind: "translation", size: "standard", label: "Privacy notice in Japanese"},
  ];

  /**
   * Labels that name a legal text.
   */
  static LEGAL = /privacy|legal|terms|contract|medical/i;

  /**
   * Make the router.
   *
   * :param key: The key it expects in the Authorization header.
   */
  constructor(key) {
    this.key = key;
    this.calls = 0;
    this.authorized = 0;
    this.refused = 0;
    // Requests from a member's agent whose quote tool takes a label: there must be none
    // (docs/08-member-reply-protocol.md, section 2).
    this.labelOffered = 0;
    this.handle = this.handle.bind(this);
  }

  /**
   * Answer one request to the router.
   *
   * :param url: The request URL.
   * :param init: The fetch options.
   * :return: A Response: a stream of chunks, or an error.
   */
  async handle(url, init) {
    this.calls += 1;
    if (!url.pathname.endsWith("/chat/completions") || init.method !== "POST") {
      return new Response("Not found", {status: 404});
    }
    if ((init.headers || {}).Authorization !== `Bearer ${this.key}`) {
      this.refused += 1;
      return new Response(JSON.stringify({error: {message: "Missing or wrong key."}}), {status: 401});
    }
    this.authorized += 1;
    const body = JSON.parse(init.body);
    if ((body.tools || []).some((tool) => tool.function.name === "website_quote_work" && Object.hasOwn(tool.function.parameters.properties, "label"))) {
      this.labelOffered += 1;
    }
    // A small delay, so the timing code has something to measure.
    await new Promise((resolve) => setTimeout(resolve, 20 + Math.floor(Math.random() * 60)));
    return DryRouter.stream(this.reply(body), body.model);
  }

  /**
   * Choose the reply for one request, by the agent that sent it.
   *
   * :param body: The chat-completions request.
   * :return: {content} or {toolCalls: [{name, arguments}]}.
   */
  reply(body) {
    const tools = (body.tools || []).map((tool) => tool.function.name);
    const messages = body.messages || [];
    const results = messages.filter((message) => message.role === "tool");
    const user = [...messages].reverse().find((message) => message.role === "user");
    const text = user ? String(user.content) : "";
    if (tools.includes("website_quote_work")) {
      return DryRouter.member(text, results, messages[0].content);
    }
    if (tools.includes("scoper")) {
      return DryRouter.desk(text, results);
    }
    if (tools.includes("website_set_work_packages")) {
      return DryRouter.scoper(results);
    }
    return {content: "(dry run) No scripted reply for this agent."};
  }

  /**
   * A member's agent: read the site first, then answer in the protocol's three lines.
   *
   * :param request: The caller's sentence.
   * :param results: The tool results so far.
   * :param system: The agent's instructions.
   * :return: The reply.
   */
  static member(request, results, system) {
    const asked = DryRouter.packagesIn(request);
    const due = /due (\d{4}-\d{2}-\d{2})/.exec(request);
    if (!results.length) {
      const calls = [{name: "website_get_profile", arguments: {}}];
      for (const item of asked) {
        const args = {packageId: item.kind, size: item.size};
        if (due) {
          args.deadline = due[1];
        }
        calls.push({name: "website_quote_work", arguments: args});
      }
      return {toolCalls: calls};
    }
    let profile = {};
    const quotes = [];
    for (const message of results) {
      const receipt = JSON.parse(message.content);
      const result = receipt.result || {};
      if (message.name === "website_get_profile") {
        profile = result;
      } else {
        quotes.push(result);
      }
    }
    const rules = Array.isArray(profile.workingRules) ? profile.workingRules : [];
    const legalRule = rules.find((rule) => /legal/i.test(rule));
    const startRule = rules.find((rule) => /^I start/i.test(rule));
    const takes = [];
    const declines = [];
    const notes = [];
    const moves = [];
    for (const item of asked) {
      const quote = quotes.find((entry) => entry.packageId === item.kind) || {ok: false};
      if (legalRule && DryRouter.LEGAL.test(item.label)) {
        declines.push(item.kind);
        notes.push(`I decline the ${item.kind} package because of my owner's rule: "${legalRule}"`);
      } else if (!quote.ok) {
        declines.push(item.kind);
        notes.push(`My site cannot quote the ${item.kind} package.`);
      } else {
        takes.push(item.kind);
        if (quote.feasible === false && quote.earliestFinish) {
          moves.push(quote.earliestFinish.date);
        }
        if (quote.priceDisplay) {
          notes.push(`The ${item.kind} package is ${quote.priceDisplay}.`);
        }
      }
    }
    // A member asked about the build only who also designs takes the design as well, as
    // real models did in T16-e: the desk sets it aside as offered (item 6).
    const own = Array.isArray(profile.packages) ? profile.packages.map((item) => item.id) : [];
    const asksKinds = asked.map((item) => item.kind);
    if (takes.includes("frontend") && !asksKinds.includes("design") && own.includes("design")) {
      takes.unshift("design");
    }
    const conditions = [];
    if (takes.length && startRule) {
      conditions.push(startRule.replace(/\.$/, ""));
    }
    if (moves.length) {
      conditions.push(`the deadline moves to ${moves.sort().pop()}`);
    }
    const lines = [
      `TAKES: ${takes.join(", ") || "none"}`,
      `DECLINES: ${declines.join(", ") || "none"}`,
      `CONDITIONS: ${conditions.length ? `${conditions.join(", and ")}.` : "none"}`,
      ...notes.slice(0, 3),
    ];
    return {content: lines.join("\n")};
  }

  /**
   * Read the packages in a caller's sentence: "a standard design package (label)" or
   * "standard design (label); ...".
   *
   * :param request: The sentence.
   * :return: [{size, kind, label}].
   */
  static packagesIn(request) {
    const found = [];
    for (const match of request.matchAll(/\b(small|standard|large) ([a-z]+)(?: package)?(?: \(([^)]*)\))?/g)) {
      found.push({size: match[1], kind: match[2], label: match[3] || ""});
    }
    return found;
  }

  /**
   * The desk's front agent: read the board, then record the request and ask scoper in one
   * reply, then report what scoper recorded.
   *
   * :param request: The visitor's message.
   * :param results: The tool results so far.
   * :return: The reply.
   */
  static desk(request, results) {
    if (!results.length) {
      return {toolCalls: [{name: "website_get_board_state", arguments: {}}]};
    }
    const asked = results.some((message) => message.name === "scoper");
    if (!asked) {
      const board = JSON.parse(results[0].content).result || {};
      const fourWeeks = (board.dates || []).find((entry) => entry.when === "in four weeks");
      const args = {request: request};
      if (fourWeeks) {
        args.deadline = fourWeeks.date;
      }
      return {
        toolCalls: [
          {name: "website_set_request", arguments: args},
          {name: "scoper", arguments: {request: `${request} Deadline: ${args.deadline || "none given"}.`}},
        ],
      };
    }
    return {content: "(dry run) I recorded your request and split it into work packages on the board. You can edit them there."};
  }

  /**
   * The scoper: record the packages, then say what was recorded.
   *
   * :param results: The tool results so far.
   * :return: The reply.
   */
  static scoper(results) {
    if (!results.length) {
      return {toolCalls: [{name: "website_set_work_packages", arguments: {packages: DryRouter.SCOPER_PACKAGES}}]};
    }
    const lines = DryRouter.SCOPER_PACKAGES.map((item) => `${item.label}: ${item.kind}, ${item.size}${item.follows ? `, follows ${item.follows}` : ""}`);
    return {content: `(dry run) Recorded:\n${lines.join("\n")}`};
  }

  /**
   * Write a reply as a chat-completions event stream.
   *
   * :param reply: {content} or {toolCalls}.
   * :param model: The model name to echo.
   * :return: The Response.
   */
  static stream(reply, model) {
    const chunks = [];
    const chunk = (delta, finish) => chunks.push(`data: ${JSON.stringify({model: `dry-run/${model}`, choices: [{index: 0, delta: delta, finish_reason: finish}]})}\n\n`);
    if (reply.toolCalls) {
      reply.toolCalls.forEach((call, index) => {
        chunk({tool_calls: [{index: index, id: `call_dry_${index}_${Date.now()}`, type: "function", function: {name: call.name, arguments: ""}}]}, null);
        chunk({tool_calls: [{index: index, function: {arguments: JSON.stringify(call.arguments)}}]}, null);
      });
      chunk({}, "tool_calls");
    } else {
      // Split the text, as a router streams it.
      const text = reply.content;
      for (let at = 0; at < text.length; at += 40) {
        chunk({content: text.slice(at, at + 40)}, null);
      }
      chunk({}, "stop");
    }
    chunks.push("data: [DONE]\n\n");
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        for (const piece of chunks) {
          controller.enqueue(encoder.encode(piece));
        }
        controller.close();
      },
    });
    return new Response(body, {status: 200, headers: {"content-type": "text/event-stream"}});
  }
}
