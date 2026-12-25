// Copied from members/template/site.js by tools/gen-member.mjs. Edit the template, not this copy.
// Mounts the assistant inside the member's page. index.html loads it with:
//   <script type="module" src="site.js"></script>
// It is the agentify skill's templates/site.js with this member's greeting. The member's
// actions are all reads, so DIALOGS is empty and every confirmation would go to the
// runtime's own dialog.
import { MEMBER } from "./member-data.js";
import { MemberRules } from "./member-rules.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action listed in DIALOGS, it would
 * show its own confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = `I'm ${MemberRules.shortName(MEMBER)}'s agent. Ask what ${MemberRules.shortName(MEMBER)} takes on, when ${MemberRules.shortName(MEMBER)} can start or what a job costs.`;

  /**
   * Who the chat says is working while an answer is made, by the agent's id in the network
   * (runtime/turn-status.js). Without it the line would be made of the id: "Jp is working…".
   */
  static AGENT_NAMES = {[MEMBER.handle]: `${MemberRules.shortName(MEMBER)}'s agent`};

  /**
   * The confirmation dialog's words for each irreversible action. The member site has
   * none yet, so this is empty.
   */
  static DIALOGS = {};

  /**
   * The note above the chat, by what the relay says now (relayState()). The first sentence
   * of "on" and of "off" is word for word the desk's (ModelAccess.RELAY_ON and RELAY_OFF in
   * the desk's js/model-access.js; a desk test checks), so the two sites never disagree
   * (this page once said Guild Street pays while the desk said no AI model is available).
   * Each is true in its own state; the page reads the state as the desk does.
   */
  static RELAY_NOTES = {
    on: "Guild Street pays for this demo's AI, up to a daily limit. Your messages pass through Guild Street's relay to its AI provider, and may go to a second one when the first does not answer; the relay keeps no copy. With your own AI account connected in the settings below, they go straight to your provider instead.",
    off: "No AI model is available from Guild Street right now: its free AI is off. To chat with this agent, connect your own AI account in the settings below; your messages then go straight to your provider.",
    own: "Your own AI account is connected: your messages go straight to your provider, on your key.",
  };

  /**
   * The note at the top of AI model settings while the relay is off, in place of the
   * runtime's "In use" line, which would name the site's model as paid for by the site
   * while nobody does. The first sentence is RELAY_NOTES.off's, word for word.
   */
  static SETTINGS_OFF = "In use: no AI model. No AI model is available from Guild Street right now: its free AI is off. To chat with this agent, paste your own API key below, then choose Save and start.";

  /**
   * The status line while the relay is off, in one sentence: the free AI is off, and what to
   * do to chat. The longer note under the chat (RELAY_NOTES.off) says where messages go.
   */
  static RELAY_OFF_STATUS = "Guild Street's free AI is off right now: add your own key in AI model settings to chat.";

  /**
   * How long the relay's GET /models may take, in milliseconds (the desk's PROBE_MS).
   */
  static PROBE_MS = 4000;

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      booted.engine.agentNames = AssistantMount.AGENT_NAMES;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      AssistantMount.plainNames();
      AssistantMount.showReadiness(booted.engine, status);
      // Read without waiting for it: the relay's answer only changes the words above the chat.
      AssistantMount.relayShown = AssistantMount.showRelay(booted.engine, status);
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The agent could not load. You can still use this page directly.";
      const note = document.querySelector("#ai-note");
      if (note) {
        note.hidden = true;
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * The runtime's two controls whose words start with a gear character. No eye sees it here, and a
   * screen reader reads it out in their names.
   */
  static GEARED = ["#agent-app .ns-settings > summary", "#agent-app .ns-devtoggle"];

  /**
   * Name "AI model settings" and "Developer" by their words only. The runtime writes them once, when
   * it mounts, and after that only changes their classes.
   */
  static plainNames() {
    for (const selector of AssistantMount.GEARED) {
      const control = document.querySelector(selector);
      if (control) {
        control.textContent = control.textContent.replace(/^\s*⚙\uFE0F?\s*/, "");
      }
    }
  }

  /**
   * Say which way the chat's AI runs now, the way the desk decides it (the desk's
   * js/model-access.js): the visitor's own key; else Guild Street's relay, on when its GET
   * /models says relay.available (it has its provider key and today's allowance is not used
   * up), and off otherwise; else nothing to say. The read costs nothing and sends nothing of
   * the visitor's.
   *
   * :param engine: The runtime's engine.
   * :param fetchFn: fetch.
   * :return: A promise of "own", "on", "off" or null (no relay and no key: the page's own
   *   words stand, as on a copy hosted elsewhere).
   */
  static async relayState(engine, fetchFn = globalThis.fetch) {
    if (!engine || engine.mockLLM) {
      return null;
    }
    if (!engine.publisherFundedLLM) {
      return engine.byokKey && engine.byokKey !== "demo" ? "own" : null;
    }
    const base = engine.top && engine.top.llm && engine.top.llm.baseUrl ? String(engine.top.llm.baseUrl) : "";
    if (!base || typeof fetchFn !== "function") {
      return "off";
    }
    const stop = typeof AbortController === "function" ? new AbortController() : null;
    const timer = stop ? setTimeout(() => stop.abort(), AssistantMount.PROBE_MS) : null;
    try {
      const response = await fetchFn(`${base.replace(/\/+$/, "")}/models`, {method: "GET", cache: "no-store", signal: stop ? stop.signal : undefined});
      if (!response || !response.ok) {
        return "off";
      }
      const body = await response.json();
      return body && body.relay && body.relay.available === true ? "on" : "off";
    } catch (error) {
      return "off";
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  /**
   * Put the relay's state in the note above the chat (RELAY_NOTES), and, while it is off,
   * say in the status line that the agent can't answer.
   *
   * :param engine: The runtime's engine.
   * :param status: The status line's element.
   * :param fetchFn: fetch.
   * :return: A promise of the state.
   */
  static async showRelay(engine, status, fetchFn = globalThis.fetch) {
    const state = await AssistantMount.relayState(engine, fetchFn ? fetchFn.bind(globalThis) : fetchFn);
    const note = document.querySelector("#ai-note");
    if (note && state !== null) {
      note.textContent = AssistantMount.RELAY_NOTES[state];
    }
    if (state === "off" && status) {
      status.textContent = AssistantMount.RELAY_OFF_STATUS;
    }
    if (state === "off") {
      AssistantMount.settingsOffNote();
    }
    return state;
  }

  /**
   * Put the true note at the top of AI model settings in place of the runtime's "In use"
   * line, which says "paid for by this site, no key needed". The runtime's line is hidden,
   * not changed. Saving a key reloads the page, so the state is read again then. Nothing
   * happens when the runtime did not draw the line.
   */
  static settingsOffNote() {
    const inUse = document.querySelector("#ns-in-use");
    if (!inUse) {
      return;
    }
    inUse.hidden = true;
    let note = document.querySelector("#relay-off-in-use");
    if (!note) {
      note = document.createElement("div");
      note.id = "relay-off-in-use";
      note.className = "ns-in-use";
      inUse.before(note);
    }
    note.hidden = false;
    note.textContent = AssistantMount.SETTINGS_OFF;
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js: a site that pays for
   * the model (the publisher-funded relay) needs no key from the visitor.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Say in the status line whether the chat can answer yet, and, when it can, put this
   * site's greeting in place of the runtime's general first message.
   *
   * :param engine: The runtime's engine.
   * :param status: The status line's element.
   */
  static showReadiness(engine, status) {
    const needsKey = AssistantMount.needsKey(engine);
    status.textContent = needsKey
      ? "The agent needs your AI provider key. Add it in AI model settings below."
      : "The agent is connected to this page.";
    if (needsKey) {
      AssistantMount.foldSettings();
    } else {
      AssistantMount.greet();
    }
  }

  /**
   * Fold AI model settings again. The runtime opens them on a page whose visitor has no key
   * yet, and a shop on its own address would start with a long form where its work and its
   * price should be. The status line says where the key goes, and a Send without a key opens
   * the settings and moves to the key field. They stay open under a second message in the
   * chat: that is a sign-in that failed, and the settings say why.
   */
  static foldSettings() {
    const settings = document.querySelector("#agent-app .ns-settings");
    if (settings && document.querySelectorAll("#ns-msgs .ns-msg.bot").length < 2) {
      settings.open = false;
    }
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action. The member site has no
   * irreversible action yet, so there are none.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    return {};
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the greeting and dialogs.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
