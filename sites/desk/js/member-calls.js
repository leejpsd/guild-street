// The desk's contacts with members' sites, for one round the visitor approved on the board.
// site.js makes one of these after the runtime boots and gives it to the board.
//
// How a round asks (spec 3.2 "Consent", docs/08-member-reply-protocol.md):
// - No agent lists a member's network in its tools (guild_desk.hocon), so no model can call
//   one. This page code does, up to four a round: the runtime allows four calls to other
//   sites per visitor message and one per network.
// - ask() notes which member each call is for and the exact sentence approved for it, then
//   makes each call once through the runtime, in one composition with runTurn's limits. The
//   runtime asks engine.onConsent, where site.js lets an approved call through without a
//   second card (verdict). Any other contact still gets the runtime's card.
// - Then, before anything is fetched, the runtime holds the member's address against the peer
//   policy this site publishes (agent-manifest.json; contact(), and again in the runtime's
//   resolveRemote): the directory's members against allowed_peers, which the build writes
//   from the same table as their addresses; a shop the visitor brings, by its address or kept
//   in this browser, against peer_policy.visitor_brought (callerManifest()). An address that
//   is neither is refused, whatever asked for it.
// - A file of a member's site, or their bridge page, that does not come in time is asked for
//   again by the runtime (runtime/more-tries.js), before anything is sent. When the network loses
//   a member's agent in the middle of its answer (its model call got no reply at all, or a broken
//   one), this connector asks that member once more by itself, when the visitor's 90 seconds have
//   room for it (secondAsk()). An answer the AI service refused, an empty one, a decline and an
//   answer this page cannot use are never asked again but by the visitor, with Ask again.
// - When every call has answered, failed or run out of time, the round is over: a call still
//   waiting for a slow site then stops, and nothing more is fetched for it.
// - read() reads a member's shared reads (quote_work, get_profile) through that member's
//   bridge, only for members approved in the latest round, under the same peer policy.
// - The member's agent runs in this browser too, on the same bridge, so this connector keeps
//   the two apart (keepLabelFromAgents): the agent's quote_work takes no label, whatever the
//   member's site shares, and only this page's own reads pass one. So no refusal by the
//   member's word list (labelRules) reaches the agent before it has judged the owner's rules
//   itself (docs/08, sections 2 and 4). It holds for a site made from an older template too.
// - Every sentence and every read is noted in "sent" as it goes, word for word, for the
//   page's "What left this browser" panel (js/settle-step.js). The log holds only what
//   this connector sends: the approved sentences and the reads' arguments. A sentence goes
//   once its consent, the peer policy and the member's own files have let it: one that was
//   declined, refused or never got that far is in "unsent" instead, with the reason
//   (js/not-sent.js).
// - The visitor's shop (T28 part C) is asked and read exactly so: its network address is in
//   this site's my-shop/ folder (js/shop-host.js), and the runtime treats it as a site of its
//   own (runtime/remote.js, isKept), so its call comes to verdict() like a member's. Its notes
//   are marked yours, so the panel lists them apart from members' sites. forget() drops the
//   runtime's copy of its network after the shop is saved, so the next round reads it again.
import { Directory } from "./directory.js";
import { Figures } from "./figures.js";
import { ModelAccess } from "./model-access.js";
import { validateData } from "../runtime/actions.js";
import { AnswerBrokeOff } from "../runtime/llm.js";
import { dispatchToolCall } from "../runtime/runner.js";
import { fetchManifest, RemoteRegistry } from "../runtime/remote.js";
import { registerRemoteActions } from "../runtime/action-transport.js";
import { MoreTries } from "../runtime/more-tries.js";
import { randomUuid } from "../runtime/web-crypto.js";

/**
 * Asks members' agents through the runtime and reads members' sites.
 */
export class MemberCalls {
  /**
   * What a round's calls are called on the way to verdict(), one per member asked: the
   * runtime allows four calls to other sites per message.
   */
  static PLACES = ["member_1", "member_2", "member_3", "member_4"];

  /**
   * How long a round waits for each member: the runtime's own limit for one message. The
   * runtime checks its limit only when a call starts, so the page keeps its own.
   */
  static TIME_LIMIT_MS = 90000;

  /**
   * The least time left of those 90 seconds worth asking a member a second time, in
   * milliseconds: a member's agent answers in 6 to 15 seconds, and needs its model twice.
   */
  static SECOND_ASK_MS = 30000;

  /**
   * The longest answer kept from a member's agent.
   */
  static MAX_ANSWER = 4000;

  /**
   * The per-message limits of the runtime's runTurn (runtime/engine.js), used for a round.
   */
  static LIMITS = {
    maxRemoteCalls: 4,
    maxCallsPerPeer: 1,
    maxAgentCalls: 24,
  };

  /**
   * The member's read whose label is for this page's code only, and that input's name
   * (docs/08-member-reply-protocol.md, section 4).
   */
  static LABELLED_READ = "quote_work";
  static CALLER_INPUT = "label";

  /**
   * Make the connector for one engine.
   *
   * :param engine: The runtime's engine, after boot.
   * :param options: {timeLimitMs}: how long to wait for each member (for tests).
   */
  constructor(engine, options = {}) {
    this.engine = engine;
    this.timeLimitMs = options.timeLimitMs || MemberCalls.TIME_LIMIT_MS;
    // The calls of the round in progress: place -> {host, requestText, used}.
    this.approved = new Map();
    // The places of the round that just ended, whose late calls are declined.
    this.ended = new Set();
    // The calls the latest round approved, for read(): network URL -> call.
    this.readable = new Map();
    this.round = 0;
    this.composition = null;
    // What this connector sent on this visit, oldest first: each {at, kind, handle, host,
    // name, text}, where kind is "sentence" or "read", name is the read's action, and text
    // is exactly what went: the sentence, or the read's arguments as JSON.
    this.sent = [];
    // The approved sentences that went nowhere, oldest first: each {at, handle, host, text,
    // reason, yours}.
    this.unsent = [];
    // Called after each change to the two lists, so the page can show it (site.js).
    this.onLog = null;
    // Every call to a member's agent still running, late ones included, so a test can wait
    // for them to end instead of waiting a while.
    this.running = new Set();
    // Members' quote reads as their sites share them, with the label, by the runtime's
    // reference: this page's own reads use these (readBridge()). The runtime's registry, from
    // which it builds an agent's tools, holds a copy without the label.
    this.labelledReads = new Map();
    this.linkFor = this.linkFor.bind(this);
    this.followRegistry();
  }

  /**
   * Take the label out of every quote read as soon as a member's site has registered it: the
   * runtime calls the registry's onChange once a site's shared reads are in
   * (runtime/action-transport.js, registerRemoteActions), before that site's agent starts.
   * The page's own listener (runtime/index.js) still runs.
   */
  followRegistry() {
    const actions = this.engine ? this.engine.actions : null;
    if (!actions) {
      return;
    }
    const before = actions.onChange;
    actions.onChange = () => {
      this.keepLabelFromAgents();
      if (typeof before === "function") {
        before();
      }
    };
  }

  /**
   * Put a copy without the label in place of every quote read another site shares that takes
   * one, and keep the site's own for this page's reads. An agent that gives a label all the
   * same gets the runtime's "Unexpected arguments.label", never the site's refusal.
   */
  keepLabelFromAgents() {
    const actions = this.engine ? this.engine.actions : null;
    for (const [ref, entry] of actions ? [...actions.entries] : []) {
      const inputs = entry.inputSchema.properties;
      if (entry.name !== MemberCalls.LABELLED_READ || entry.availability !== "bridge" || !Object.hasOwn(inputs, MemberCalls.CALLER_INPUT)) {
        continue;
      }
      this.labelledReads.set(ref, entry);
      const kept = {...inputs};
      delete kept[MemberCalls.CALLER_INPUT];
      const schema = {...entry.inputSchema, properties: kept};
      if (Array.isArray(schema.required)) {
        schema.required = schema.required.filter((name) => name !== MemberCalls.CALLER_INPUT);
      }
      actions.entries.set(ref, {...entry, inputSchema: schema});
    }
  }

  /**
   * Wait until every call to a member's agent has ended, including calls that went on
   * after their round stopped waiting for them.
   *
   * :return: A promise that resolves when none is running.
   */
  async idle() {
    while (this.running.size) {
      await Promise.allSettled([...this.running]);
    }
  }

  /**
   * A member's site as the page's words give it: the host and, for a site in a folder, the
   * folder. The host alone would be another site's (name.github.io, not name.github.io/shop).
   * What is compared with the runtime's own notes (peerOrigin) stays the host.
   *
   * :param networkUrl: The member's network URL.
   * :return: Such as "mina.guildstreet.site" or "name.github.io/shop".
   */
  static address(networkUrl) {
    return Directory.addressText(new URL("./", networkUrl).href);
  }

  /**
   * Note one thing this connector sends, as it sends it.
   *
   * :param kind: "sentence" or "read".
   * :param handle: The member's handle.
   * :param networkUrl: The member's network URL.
   * :param name: The read's action, or null for a sentence.
   * :param text: Exactly what is sent.
   * :param yours: True for the visitor's shop, in this browser.
   */
  note(kind, handle, networkUrl, name, text, yours = false) {
    const entry = {
      at: Date.now(),
      kind: kind,
      handle: handle,
      host: MemberCalls.address(networkUrl),
      name: name,
      text: text,
      models: this.modelRoute(),
    };
    if (yours) {
      entry.yours = true;
    }
    this.sent.push(entry);
    this.logged();
  }

  /**
   * Note a sentence of a round that went nowhere, and why.
   *
   * :param call: The call.
   * :param outcome: Its outcome, {ok: false, problem}.
   * :param round: The round's number.
   */
  noteUnsent(call, outcome, round) {
    let reason = String(outcome.problem || "");
    if (/^The user declined\b/.test(reason)) {
      // verdict() declines a late call of a round that ended; any other decline is the visitor's.
      reason = this.round === round && this.approved.size ? "You declined it." : "The round had ended.";
    }
    const entry = {at: Date.now(), handle: call.handle, host: MemberCalls.address(call.networkUrl), text: call.requestText, reason: reason};
    if (call.yours === true) {
      entry.yours = true;
    }
    this.unsent.push(entry);
    this.logged();
  }

  /**
   * Tell the page that a list changed.
   */
  logged() {
    if (typeof this.onLog === "function") {
      this.onLog();
    }
  }

  /**
   * Drop the runtime's compiled copy of one network, so the next call reads its files again:
   * after the visitor saved their shop, whose network has the same address and new words.
   *
   * :param networkUrl: The network's address.
   */
  forget(networkUrl) {
    const registry = this.engine && this.engine.registry;
    if (!registry || !registry.cache || typeof networkUrl !== "string") {
      return;
    }
    const peer = RemoteRegistry.peerOf(networkUrl, new URL(networkUrl).origin);
    registry.cache.delete(peer.key);
    MoreTries.dropFrames(`${peer.folder}/`);
  }

  /**
   * Say where the model calls of this round's agents go: the router the assistant runs
   * on, which the runtime gives every member's agent too (runtime/engine.js,
   * selectPeerRouter), and whether Guild Street pays for it (its relay) or the visitor's
   * own key does.
   *
   * :return: {host, paidBySite}, or null before the assistant has loaded.
   */
  modelRoute() {
    const llm = this.engine && this.engine.top ? this.engine.top.llm : null;
    if (!llm || !llm.baseUrl) {
      return null;
    }
    let host = llm.baseUrl;
    try {
      host = new URL(llm.baseUrl).host || llm.baseUrl;
    } catch (error) {
      // Not a URL: show it as it is.
    }
    return {host: host, paidBySite: llm.publisherFunded === true};
  }

  /**
   * Say why members cannot be asked now, if anything stops it.
   *
   * :return: The reason, or null when a round can start.
   */
  problem() {
    const engine = this.engine;
    if (!engine || !engine.top) {
      return "The assistant has not loaded, so members' agents cannot be asked from this page.";
    }
    if (!engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo")) {
      return "Add your AI provider key in AI model settings first: each member's agent runs in this browser, on your key.";
    }
    if (this.approved.size) {
      return "A round is still running. Wait for its answers.";
    }
    return null;
  }

  /**
   * The runtime's onLinkRequired hook, in place of its prompt that asks the visitor for a
   * URL. This site's network has no link slot, so only another site's network could ask: it
   * gets no address, and the runtime then contacts nothing.
   *
   * :return: null.
   */
  async linkFor() {
    return null;
  }

  /**
   * The manifest whose peer policy decides whether this page may make a call. For a member of
   * the directory it is this site's own. For a shop the visitor brings (one they added by its
   * address, or their own, kept in this browser) it is this site's with the policy it
   * publishes for those, peer_policy.visitor_brought. A manifest without one leaves them
   * under the site's own policy, which refuses what it does not list.
   *
   * :param call: The call or member, with yours or added true for a shop the visitor brings.
   * :return: The manifest, or null before the assistant has loaded.
   */
  callerManifest(call) {
    const manifest = this.engine.top ? this.engine.top.manifest : null;
    const brought = manifest && manifest.peer_policy ? manifest.peer_policy.visitor_brought : null;
    if (!brought || (call.yours !== true && call.added !== true)) {
      return manifest;
    }
    return {...manifest, allowed_peers: [], peer_policy: brought};
  }

  /**
   * Hold a network's address against the published peer policy, with the runtime's own check.
   *
   * :param networkUrl: The network's address.
   * :param call: The call or member it is for (callerManifest()).
   * :raises Error: When the policy does not allow its origin.
   */
  assertAllowed(networkUrl, call) {
    this.engine._assertAllowedPeer(networkUrl, this.callerManifest(call));
  }

  /**
   * The runtime's step after consent, fetching a member's network, with two checks before it,
   * and the note that the sentence goes once it is fetched:
   * the peer policy, before anything is fetched; and, once their site has answered, that the
   * round still runs. A site that answered too late gets no further request, and its agent
   * does not run.
   *
   * :param ctx: The runner context, with the runtime's own resolveRemote.
   * :param call: The call.
   * :param round: The round's number.
   * :param ref: The network's address, as the runtime gives it.
   * :param chain: The call chain.
   * :param span: The parent trace span.
   * :return: A promise of the runtime's session for that network.
   */
  async contact(ctx, call, round, ref, chain, span) {
    this.assertAllowed(ref, call);
    await fetchManifest(RemoteRegistry.peerOf(ref, ctx.baseOrigin).folder);
    if (this.round !== round || !this.approved.size) {
      throw new Error("This round has ended.");
    }
    const session = await ctx.resolveRemote(ref, chain, span);
    // The runtime now gives the member's agent the sentence, in this same step.
    call.went = true;
    this.note("sentence", call.handle, call.networkUrl, null, call.requestText, call.yours === true);
    return session;
  }

  /**
   * Decide a consent card for site.js: let through, once, the call the visitor approved on
   * the board (its site and its exact sentence), and decline a late call from a round that
   * ended. Everything else gets the runtime's card.
   *
   * :param info: What the runtime's card would show: kind, peerLabel, peerOrigin and
   *   requestText.
   * :return: "allow", "decline", or null for the runtime's card.
   */
  verdict(info) {
    if (!info || info.kind !== "network") {
      return null;
    }
    const entry = this.approved.get(info.peerLabel);
    if (entry) {
      if (!entry.used && info.peerOrigin === entry.host && info.requestText === entry.requestText) {
        entry.used = true;
        return "allow";
      }
      return null;
    }
    return this.ended.has(info.peerLabel) ? "decline" : null;
  }

  /**
   * Ask each member once, with their sentence, in one composition with the runtime's
   * per-message limits. Call it only after the visitor approved these
   * members and sentences.
   *
   * :param list: Up to four {handle, networkUrl, requestText, yours, added}: yours true for
   *   the visitor's shop, and added true for a member they added by address.
   * :return: One promise per member, in order, of {ok: true, text} or {ok: false,
   *   problem}. None rejects.
   */
  ask(list) {
    if (list.length > MemberCalls.PLACES.length) {
      throw new Error(`At most ${MemberCalls.PLACES.length} members can be asked at once.`);
    }
    // Reads registered before this round, by whatever way, are kept apart as well.
    this.keepLabelFromAgents();
    this.approved.clear();
    this.ended.clear();
    this.approveReads(list);
    this.round += 1;
    const round = this.round;
    const engine = this.engine;
    const top = engine.top;
    const ends = Date.now() + this.timeLimitMs;
    this.composition = MemberCalls.composition(ends);
    const chain = [`${top.base}::${top.network.name}`];
    // pageCode: this run is the page's own, not a visitor's message (js/visitor-words.js).
    const span = engine.trace.start("run", {
      pageCode: true,
      origin: new URL(top.base).host,
      input: `Ask ${list.length === 1 ? "1 member's agent" : `${list.length} members' agents`}, approved on the board`,
    });
    // The context runTurn builds for a visitor's message, for page code instead of a model,
    // under the peer policy that covers the call.
    const context = (call) => engine._makeCtx({
      network: top.network,
      base: top.base,
      bundleUrl: top.bundleUrl,
      integrity: top.integrity,
      manifest: this.callerManifest(call),
      llm: top.llm,
      slyData: {},
      chain: chain,
      isTop: true,
      history: [],
      composition: this.composition,
    });
    const calls = list.map((given, index) => {
      const call = {...given, went: false};
      const place = MemberCalls.PLACES[index];
      this.approved.set(place, {
        host: new URL(call.networkUrl).host,
        requestText: call.requestText,
        used: false,
      });
      const ctx = context(call);
      return this.askOne({...ctx, resolveRemote: this.contact.bind(this, ctx, call, round)}, place, call, span, chain, ends, round);
    });
    Promise.all(calls).then(this.endRound.bind(this, round, span));
    return calls;
  }

  /**
   * The runtime's per-message limits, with nothing used yet.
   *
   * :param ends: When they end, in milliseconds.
   * :return: The composition.
   */
  static composition(ends) {
    return {
      remoteCalls: 0,
      peerCalls: new Map(),
      maxRemoteCalls: MemberCalls.LIMITS.maxRemoteCalls,
      maxCallsPerPeer: MemberCalls.LIMITS.maxCallsPerPeer,
      agentCalls: 0,
      maxAgentCalls: MemberCalls.LIMITS.maxAgentCalls,
      deadline: ends,
    };
  }

  /**
   * End a round once every call settled: its late calls stop or are declined.
   *
   * :param round: The round's number.
   * :param span: The round's trace span.
   * :param outcomes: The outcomes of its calls.
   */
  endRound(round, span, outcomes) {
    if (this.round === round) {
      for (const place of this.approved.keys()) {
        this.ended.add(place);
      }
      this.approved.clear();
    }
    const answered = outcomes.filter((outcome) => outcome.ok).length;
    this.engine.trace.end(span, {answerPreview: `${answered} of ${outcomes.length} members' agents answered.`});
  }

  /**
   * Ask one member, and stop waiting at the round's time limit.
   *
   * :param ctx: The runner context for the call.
   * :param place: The call's place in the round, one of PLACES.
   * :param call: {handle, networkUrl, requestText}.
   * :param span: The round's trace span.
   * :param chain: The call chain, with this network.
   * :param ends: When the round stops waiting, in milliseconds.
   * :param round: The round's number.
   * :return: A promise of {ok: true, text} or {ok: false, problem}.
   */
  async askOne(ctx, place, call, span, chain, ends, round) {
    const host = new URL(call.networkUrl).host;
    const address = MemberCalls.address(call.networkUrl);
    let timer;
    const limit = new Promise((resolve) => {
      timer = setTimeout(resolve, Math.max(0, ends - Date.now()), {ok: false, problem: `No answer from ${address} within ${Math.round(this.timeLimitMs / 1000)} seconds.`});
    });
    const ask = (context) => dispatchToolCall(context, {kind: "remote", url: call.networkUrl, label: place}, {request: call.requestText}, span, chain)
      .then((result) => MemberCalls.outcome(result, () => this.silence(host, span), call.yours === true), MemberCalls.failure.bind(null, address));
    const work = ask(ctx)
      .then((outcome) => (this.secondAsk(outcome, place, call, span, ends, round) ? ask({...ctx, composition: MemberCalls.composition(ends)}) : outcome))
      .then((outcome) => {
        if (!call.went) {
          this.noteUnsent(call, outcome, round);
        }
        return outcome;
      })
      .then((outcome) => this.withoutBlame(outcome, host, span, call.yours === true));
    this.running.add(work);
    work.then(() => this.running.delete(work));
    try {
      return await Promise.race([work, limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Say whether to ask a member once more by itself: the network, not their agent or the AI
   * service, lost the answer, and there is time. The visitor approved this sentence to this
   * site, and a member's agent only reads, so nothing can happen twice; it costs the agent's
   * two or three model calls again. The approval is made usable once more here.
   *
   * :param outcome: The first ask's outcome.
   * :param place: The call's place in the round.
   * :param call: The call.
   * :param span: The round's trace span.
   * :param ends: When the round stops waiting, in milliseconds.
   * :param round: The round's number.
   * :return: True to ask again.
   */
  secondAsk(outcome, place, call, span, ends, round) {
    const entry = this.round === round ? this.approved.get(place) : undefined;
    if (outcome.ok || !call.went || !entry || ends - Date.now() < MemberCalls.SECOND_ASK_MS || !this.lostCall(entry.host, span)) {
      return false;
    }
    entry.used = false;
    return true;
  }

  /**
   * Say whether the last model call of a member's agent in a round got no reply at all, or one
   * that broke off: it failed, and the runtime noted neither a status nor a relay limit for it.
   *
   * :param host: The member's site.
   * :param span: The round's trace span.
   * :return: True when the network lost it.
   */
  lostCall(host, span) {
    const spans = this.engine.trace.spans;
    const last = spans ? [...spans.values()].filter((each) => each.kind === "model_call" && this.isTheirs(each, host, span)).at(-1) : null;
    return Boolean(last) && last.status === "error" && !last.httpStatus && !last.relayLimit;
  }

  /**
   * Say whose limit it was when the AI, not the member's site, failed a call. A member's agent
   * runs in this browser, on the model this page uses, and the runtime reports whatever stops it
   * as an error "from" the member's site ("Error from localhost:8081: Today's free allowance…").
   * With Guild Street's free AI that names the wrong one: the limit is Guild Street's (QA 12/23,
   * M12). The words are the board's notice's own, which says when to try again and what else to do;
   * but the card keeps them after the AI answers again, so they are in the past where the notice
   * speaks of now.
   *
   * :param outcome: The outcome from outcome() or failure().
   * :param host: The member's site, such as "localhost:8081".
   * :param span: The round's trace span.
   * :param yours: True for the visitor's shop.
   * :return: The outcome, with its problem said so when Guild Street's AI refused or failed.
   */
  withoutBlame(outcome, host, span, yours = false) {
    if (!outcome.ok && outcome.problem.includes(AnswerBrokeOff.MESSAGE)) {
      return {ok: false, problem: `The AI's answer for ${yours ? "your" : "their"} agent broke off before its end, though this page asked again. Ask once more in a moment.`};
    }
    const refused = outcome.ok ? null : this.refusedCall(host, span);
    if (!refused || !refused.error || !outcome.problem.includes(refused.error.trim().slice(0, 200))) {
      return outcome;
    }
    const lead = ModelAccess.relayLeadThen(ModelAccess.relayLimit(refused));
    return {ok: false, problem: `${yours ? "Your" : "Their"} agent runs on Guild Street's free AI here, and could not answer. ${lead} See the notice at the top of your board.`};
  }

  /**
   * The last model call that Guild Street's free AI refused or failed for one member's agent in
   * a round, from the runtime's trace.
   *
   * :param host: The member's site.
   * :param span: The round's trace span.
   * :return: The call's span, with error, relayLimit and retryAfter, or null.
   */
  refusedCall(host, span) {
    const route = this.modelRoute();
    const spans = this.engine.trace.spans;
    if (!route || !route.paidBySite || !spans) {
      return null;
    }
    return [...spans.values()].filter((each) => each.kind === "model_call" && each.status === "error" && this.isTheirs(each, host, span)).at(-1) || null;
  }

  /**
   * Say whether a span of the runtime's trace belongs to one member's call in a round.
   *
   * :param each: The span.
   * :param host: The member's site.
   * :param span: The round's trace span.
   * :return: True when the call to that site is among its parents, and the round over that.
   */
  isTheirs(each, host, span) {
    const spans = this.engine.trace.spans;
    let theirs = false;
    let at = each;
    for (let steps = 0; at && steps < 50; steps += 1) {
      theirs = theirs || (at.kind === "remote_call" && at.peerOrigin === host);
      if (at.id === span) {
        return theirs;
      }
      at = spans.get(at.parent);
    }
    return false;
  }

  /**
   * Why a member's agent ended with no words, as the runtime noted it in its trace
   * (runtime/runner.js, runAgent()): it used up its steps, or the model's answer was empty.
   * Only the agent that answers the call counts, not one it asked itself.
   *
   * :param host: The member's site.
   * :param span: The round's trace span.
   * :return: The note, {kind: "step_limit", maxSteps} or {kind: "empty_answer"}, or null.
   */
  silence(host, span) {
    const {events, spans} = this.engine.trace;
    return events.findLast((event) => {
      const over = ["step_limit", "empty_answer"].includes(event.kind) ? spans.get(event.parent) : null;
      return Boolean(over) && over.kind === "remote_call" && this.isTheirs(over, host, span);
    }) || null;
  }

  /**
   * Turn what the runtime returned for one call into an outcome. An answer with no words says
   * why there are none, never a reason that is only likely (QA 12/24, S1: an empty answer was
   * said to have used up its steps).
   *
   * :param result: The member network's result ({text}), or the runtime's message.
   * :param silence: A function that gives the runtime's note on an answer with no words
   *   (silence()), or null when it made none, as for a form without words.
   * :param yours: True for the visitor's shop.
   * :return: {ok: true, text} or {ok: false, problem}.
   */
  static outcome(result, silence = () => null, yours = false) {
    if (typeof result === "string") {
      return {ok: false, problem: result.slice(0, 300)};
    }
    const text = result && typeof result.text === "string" ? result.text.trim() : "";
    if (!text) {
      const why = silence();
      const agent = yours ? "Your agent" : "Their agent";
      if (why !== null && why.kind === "step_limit") {
        return {ok: false, problem: `${agent} used up its ${Figures.count(why.maxSteps, "step", "steps")} before it could answer.`};
      }
      return {ok: false, problem: why !== null ? `${agent}'s answer came back empty.` : `${agent}'s answer had no words this page can read.`};
    }
    if (/^(?:Skipped|Error from)\b/.test(text)) {
      return {ok: false, problem: text.slice(0, 300)};
    }
    return {ok: true, text: text.slice(0, MemberCalls.MAX_ANSWER)};
  }

  /**
   * Turn an error from one call into an outcome.
   *
   * :param host: The member's site, as address() gives it, such as "localhost:8081".
   * :param error: The error.
   * :return: {ok: false, problem}.
   */
  static failure(host, error) {
    const message = String((error && error.message) || error);
    // Asked, and asked again, with no answer: slow, or stalled. That the site is down nobody knows.
    if (/^No answer in time\b/.test(message)) {
      return {ok: false, problem: `${host} did not answer in time, though this page asked more than once: their site or this connection is slow. Ask again in a moment.`};
    }
    if (/failed to fetch|fetch failed|networkerror|load failed/i.test(message)) {
      return {ok: false, problem: `Could not reach ${host}: the site is down or does not let other sites read its files.`};
    }
    return {ok: false, problem: `Could not ask ${host}: ${message.slice(0, 240)}`};
  }

  /**
   * Let read() read these members' sites, and no others, without asking their agents: a
   * recorded run (js/recorded-run.js) replays the answers and reads the sites live, after
   * the visitor's own click on the board's button, as ask() does for a live round.
   *
   * :param list: Up to four {networkUrl, yours, added}.
   */
  approveReads(list) {
    this.readable = new Map(list.map((call) => [call.networkUrl, call]));
  }

  /**
   * Read one of a member's shared reads, such as quote_work or get_profile, through their
   * site's bridge. Only members approved in the latest round can be read.
   *
   * :param member: The member, with networkUrl.
   * :param name: The action's name.
   * :param args: Its arguments.
   * :return: A promise of {ok: true, result} with what the site returned, or {ok: false,
   *   reason} when it could not be read.
   */
  async read(member, name, args) {
    const call = this.readable.get(member.networkUrl);
    if (!call) {
      return {ok: false, reason: "This member was not approved in the latest round."};
    }
    try {
      this.assertAllowed(member.networkUrl, call);
    } catch (error) {
      return {ok: false, reason: String(error.message)};
    }
    this.note("read", member.handle, member.networkUrl, name, JSON.stringify(args), member.yours === true);
    try {
      return await this.readBridge(member, name, args);
    } catch (error) {
      return {ok: false, reason: String((error && error.message) || error).slice(0, 240)};
    }
  }

  /**
   * Read a member's shared read through their bridge, as the runtime registers it: in a
   * hidden frame on the member's own origin, with the member's own code. A quote is read as
   * the site shares it, with the package's label (keepLabelFromAgents()).
   *
   * :param member: The member, with networkUrl.
   * :param name: The action's name.
   * :param args: Its arguments.
   * :return: A promise of {ok: true, result} or {ok: false, reason}.
   */
  async readBridge(member, name, args) {
    const target = new URL(member.networkUrl);
    const scope = {
      base: new URL("./", target).href.replace(/\/$/, ""),
      network: target.pathname.split("/").filter(Boolean).pop(),
    };
    const actions = this.engine.actions;
    let entry = MemberCalls.findAction(actions, scope, name);
    if (!entry) {
      const session = this.engine.registry.get(scope.base, scope.network);
      const manifest = session ? session.manifest : (await fetchManifest(scope.base)).manifest;
      await registerRemoteActions(actions, scope, manifest);
      entry = MemberCalls.findAction(actions, scope, name);
    }
    if (!entry) {
      return {ok: false, reason: `${MemberCalls.address(member.networkUrl)} does not share ${name}.`};
    }
    const shared = this.labelledReads.get(entry.ref) || entry;
    validateData(shared.inputSchema, args);
    const receipts = await actions.execute([{entry: shared, args: args}], MemberCalls.approvedRead, randomUuid());
    const receipt = receipts && receipts[0];
    if (receipt && receipt.status === "succeeded") {
      return {ok: true, result: receipt.result};
    }
    return {ok: false, reason: (receipt && receipt.error) || "The read did not run."};
  }

  /**
   * Find a member's shared action in the runtime's registry.
   *
   * :param actions: The runtime's action registry.
   * :param scope: {base, network} of the member's site.
   * :param name: The action's name.
   * :return: The registered entry, or undefined.
   */
  static findAction(actions, scope, name) {
    for (const entry of actions.entries.values()) {
      if (entry.base === scope.base && entry.network === scope.network && entry.name === name) {
        return entry;
      }
    }
    return undefined;
  }

  /**
   * Confirm a read: the visitor approved reading each approved member's site on the board.
   *
   * :return: True.
   */
  static async approvedRead() {
    return true;
  }
}
