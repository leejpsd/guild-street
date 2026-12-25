// Which run the street's "Pin it" starts: a live run on an AI model this page can use
// now, or the recorded run (js/recorded-run.js) when there is none, or when the address asks
// for it with ?recorded (for review and filming).
//
// A model is available when:
// - the visitor added their own key in AI model settings (the runtime then calls their
//   provider: engine.byokKey, and the site does not pay), or
// - Guild Street's relay is on: the manifest names it as a publisher-funded router
//   (engine.publisherFundedLLM) and its GET /models says it can take a call now
//   (relay.available: it has its provider key and today's allowance is not used up;
//   services/arbiter/src/llm-relay.mjs). This read costs nothing and sends nothing of the
//   visitor's.
// Anything else is no model: no runtime, the runtime's mock, a relay that is off, used up
// or unreachable, or no key. The relay's limit per address is not in /models; a visitor
// over it gets the relay's own sentence in the chat, and the page offers the recorded run
// (relayRefused()).
// No DOM, no import of the page: tests give it stand-ins.

/**
 * Decides between a live and a recorded run.
 */
export class ModelAccess {
  /**
   * The address parameter that asks for the recorded run.
   */
  static FORCE = "recorded";

  /**
   * How long the relay's GET /models may take, in milliseconds: the first try, and the second one
   * when the first got no answer. One lost request must not turn a whole visit into the
   * recorded run. An answer, whatever it says, is not asked for twice.
   */
  static PROBE_MS = [2500, 4000];

  /**
   * Say whether the address asks for the recorded run.
   *
   * :param search: The address's query, such as "?recorded".
   * :return: True when it does.
   */
  static forced(search) {
    return new URLSearchParams(String(search || "")).has(ModelAccess.FORCE);
  }

  /**
   * The same page without ?recorded, where the page looks for an AI model.
   *
   * :param href: The page's address.
   * :return: The address of its street, or "./" when there is none to read.
   */
  static liveAddress(href) {
    if (!href) {
      return "./";
    }
    const url = new URL(href);
    url.searchParams.delete(ModelAccess.FORCE);
    url.hash = "";
    return url.href;
  }

  /**
   * Decide which run to start.
   *
   * :param input: {engine, search, model, fetch}: the runtime's engine after boot, or null
   *   when it did not load; the address's query; the model the page would run
   *   (AssistantMount.declaredModel); the fetch to read the relay with; and problem, why the
   *   engine did not load (AssistantMount.whyNot).
   * :return: A promise of {mode, model, reason}: mode "live" or "recorded"; reason
   *   "own-key", "relay", "forced", "no-runtime", "mock", "relay-off" or "no-key". With
   *   "no-runtime", cause says why: "network", "files" or "error".
   */
  static async decide(input) {
    const engine = input.engine;
    const model = String(input.model || "").trim();
    if (ModelAccess.forced(input.search)) {
      return {mode: "recorded", model: model, reason: "forced"};
    }
    if (!engine || !engine.top) {
      return {mode: "recorded", model: model, reason: "no-runtime", cause: input.problem ? input.problem.kind : "files"};
    }
    if (engine.mockLLM) {
      return {mode: "recorded", model: model, reason: "mock"};
    }
    if (!engine.publisherFundedLLM && engine.byokKey && engine.byokKey !== "demo") {
      return {mode: "live", model: model, reason: "own-key"};
    }
    if (engine.publisherFundedLLM) {
      const on = await ModelAccess.relayOn(engine, input.fetch || globalThis.fetch);
      return on
        ? {mode: "live", model: model, reason: "relay"}
        : {mode: "recorded", model: model, reason: "relay-off"};
    }
    return {mode: "recorded", model: model, reason: "no-key"};
  }

  /**
   * Ask the relay whether it can take a call now: GET /models, relay.available.
   *
   * :param engine: The engine, whose top router is the relay.
   * :param fetchFn: fetch.
   * :return: A promise of true or false. Never rejects.
   */
  static async relayOn(engine, fetchFn) {
    const base = engine.top.llm && engine.top.llm.baseUrl ? String(engine.top.llm.baseUrl) : "";
    if (!base || typeof fetchFn !== "function") {
      return false;
    }
    const url = `${base.replace(/\/+$/, "")}/models`;
    for (const limit of ModelAccess.PROBE_MS) {
      const on = await ModelAccess.probe(url, fetchFn, limit);
      if (on !== null) {
        return on;
      }
    }
    return false;
  }

  /**
   * Ask the relay once.
   *
   * :param url: Its GET /models.
   * :param fetchFn: fetch.
   * :param limit: How long it may take, in milliseconds.
   * :return: A promise of what it says, true or false, or null when no answer came.
   */
  static async probe(url, fetchFn, limit) {
    const stop = typeof AbortController === "function" ? new AbortController() : null;
    const timer = stop ? setTimeout(() => stop.abort(), limit) : null;
    try {
      const response = await fetchFn(url, {method: "GET", cache: "no-store", signal: stop ? stop.signal : undefined});
      if (!response || !response.ok) {
        return false;
      }
      const body = await response.json();
      return Boolean(body && body.relay && body.relay.available === true);
    } catch (error) {
      return null;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  /**
   * Say whether a trace event is Guild Street's relay refusing a model call of a live run
   * it took at its /models read: its limit per address, a busy provider or an error. The
   * runtime fails a call the relay declines, though the reply's status is 200
   * (runtime/llm.js, Guild-Relay-Limit). The page then offers the recorded run
   * (RecordedRun.offerSwitch()).
   *
   * :param detail: The runtime's trace event.
   * :param decision: The run's decision, or null.
   * :return: True for a failed model call on the relay.
   */
  static relayRefused(detail, decision) {
    return Boolean(decision && decision.mode === "live" && decision.reason === "relay"
      // An answer that broke off did come: the AI is there, and the chat or the card says it broke off.
      && detail && detail.kind === "model_call" && detail.phase === "end" && detail.status === "error" && !detail.brokeOff);
  }

  /**
   * Say whether a trace event is Guild Street's relay answering a model call of a live run, with
   * words or with a tool to call. A reply with neither is no sign that the AI answers.
   *
   * :param detail: The runtime's trace event.
   * :param decision: The run's decision, or null.
   * :return: True for an answered model call on the relay.
   */
  static relayAnswered(detail, decision) {
    return Boolean(decision && decision.mode === "live" && decision.reason === "relay"
      && detail && detail.kind === "model_call" && detail.phase === "end" && detail.status === "ok"
      && (detail.contentChars > 0 || (detail.toolCalls || []).length > 0));
  }

  /**
   * The first words of each refusal sentence of Guild Street's relay (RELAY_MESSAGES in
   * services/arbiter/src/llm-relay.mjs), by the limit it names, for a relay that does not
   * send Guild-Relay-Limit yet. tests/recorded-run.test.mjs checks them against the relay's.
   */
  static RELAY_SENTENCES = {
    "burst": "Too many messages from this address",
    "day": "This address has sent today's most messages",
    "address-cap": "This address has used its share of today's free allowance",
    "daily-cap": "Today's free allowance on Guild Street is used up",
    "busy": "Guild Street's free AI is busy",
  };

  /**
   * Which of the relay's limits refused a model call: its Guild-Relay-Limit header, or else
   * the first words of its sentence (RELAY_SENTENCES).
   *
   * :param detail: The runtime's trace event for the failed call, with relayLimit (the
   *   header), error (the relay's sentence) and retryAfter.
   * :return: "burst", "day", "address-cap", "daily-cap", "busy", or null for none of them:
   *   a provider's failure, or a relay with no key ("not-configured"), which is no limit and
   *   has no time to try again.
   */
  static relayLimit(detail) {
    const named = detail && typeof detail.relayLimit === "string" ? detail.relayLimit.trim() : "";
    if (Object.hasOwn(ModelAccess.RELAY_SENTENCES, named)) {
      return named;
    }
    const said = detail && typeof detail.error === "string" ? detail.error.trim() : "";
    for (const [limit, start] of Object.entries(ModelAccess.RELAY_SENTENCES)) {
      if (said.startsWith(start)) {
        return limit;
      }
    }
    return null;
  }

  /**
   * What each of the relay's limits is, in the page's own words: the first sentence of the
   * board's notice (RecordedRun.relayNotice()), and what a member's card says when their agent
   * could not answer for it (js/member-calls.js).
   */
  static RELAY_LEADS = {
    "burst": "Too many requests from your network address.",
    "day": "Your network address has used today's free AI on Guild Street.",
    "address-cap": "Your network address has used today's free AI on Guild Street.",
    "daily-cap": "Today's free AI on Guild Street is used up.",
    "busy": "Guild Street's free AI is busy.",
  };

  /**
   * The sentence for one of the relay's limits.
   *
   * :param limit: What relayLimit() gave.
   * :return: The sentence; for none of the limits, that the AI cannot be reached.
   */
  static relayLead(limit) {
    return limit === null ? "Can't reach the AI now." : ModelAccess.RELAY_LEADS[limit];
  }

  /**
   * The same sentence for a member's card, which stays after the AI answers again: what holds
   * only now, in the notice, is said there as what happened.
   *
   * :param limit: What relayLimit() gave.
   * :return: The sentence.
   */
  static relayLeadThen(limit) {
    return {null: "The AI could not be reached.", "busy": "Guild Street's free AI was busy."}[limit] || ModelAccess.relayLead(limit);
  }

  /**
   * This page's address for the recorded run: with ?recorded, on the board.
   *
   * :param href: This page's address.
   * :return: The address.
   */
  static recordedUrl(href) {
    const url = new URL(href);
    if (!url.searchParams.has(ModelAccess.FORCE)) {
      url.search = url.search ? `${url.search}&${ModelAccess.FORCE}` : `?${ModelAccess.FORCE}`;
    }
    url.hash = "board";
    return url.href;
  }

  /**
   * The first sentence of the note under "How your data moves" when Guild Street's relay
   * is on, and when it is off: word for word the member pages' (RELAY_NOTES in
   * members/template/site.js; a test checks), so the desk and the members' pages say the
   * same thing about the relay, and it is true in both states.
   */
  static RELAY_ON = "Guild Street pays for this demo's AI, up to a daily limit.";
  static RELAY_OFF = "No AI model is available from Guild Street right now: its free AI is off.";

  /**
   * The note at the top of AI model settings while the relay is off, in place of the
   * runtime's "In use" line, which would say the site pays for the model.
   */
  static SETTINGS_OFF = `In use: no AI model. ${ModelAccess.RELAY_OFF} To use the guildmaster, paste your own API key below, then choose Save and start.`;

  /**
   * The note ModelAccess.settingsOffNote() put in the page, or null.
   */
  static offNote = null;

  /**
   * With the relay off, put the true note at the top of AI model settings in place of the
   * runtime's "In use" line, which would name the site's model as paid for by the site. The
   * runtime's line is hidden, not changed (as RecordedRun.settingsNote() does). Nothing
   * happens when the runtime did not load.
   *
   * :param page: The document.
   */
  static settingsOffNote(page) {
    const inUse = page.querySelector("#ns-in-use");
    if (!inUse) {
      return;
    }
    inUse.hidden = true;
    if (!ModelAccess.offNote) {
      ModelAccess.offNote = page.createElement("p");
      ModelAccess.offNote.id = "relay-off-in-use";
      ModelAccess.offNote.className = "ns-in-use recorded-in-use";
      if (typeof inUse.before === "function") {
        inUse.before(ModelAccess.offNote);
      }
    }
    ModelAccess.offNote.hidden = false;
    ModelAccess.offNote.textContent = ModelAccess.SETTINGS_OFF;
  }

  /**
   * The note under "How your data moves" for a decision, or null to leave it: a recorded
   * run asked for by the address says what moves in its own words (js/recorded-run.js).
   *
   * :param decision: {mode, reason}.
   * :return: The note, or null.
   */
  static relayNote(decision) {
    if (!decision || decision.reason === "forced") {
      return null;
    }
    if (decision.reason === "relay") {
      return `${ModelAccess.RELAY_ON} Your messages pass through our relay to its AI provider, and may go to a second one when the first does not answer; the relay keeps no copy.`;
    }
    if (decision.reason === "own-key") {
      return "Your own AI account is connected: your messages and the board's data go straight to your provider, on your key.";
    }
    if (decision.reason === "no-runtime") {
      return "The assistant could not load, so no AI model runs and nothing goes to an AI provider. The board shows a recorded run instead.";
    }
    return `${ModelAccess.RELAY_OFF} The board shows a recorded run instead; to run it live, connect your own AI account in AI model settings.`;
  }

  /**
   * The street panel's status line for a decision, without the "Use your own AI" link that
   * follows a recorded run's line. Which model it is, by its identifier, is for AI model settings
   * and "How your data moves": on the note it says nothing to a visitor.
   *
   * :param decision: {mode}, or null while it is not known yet.
   * :return: The line.
   */
  static statusText(decision) {
    if (decision === null) {
      return "Checking for an AI model…";
    }
    if (decision.mode === "live") {
      return "Read by an AI model.";
    }
    return "Recorded run, no key needed.";
  }
}
