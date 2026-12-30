// The desk's front door: the street (street/street.js) is the first screen, and the board is
// the same page's second view. "Pin it" on the street's sheet starts the board:
// - with an AI model available (the visitor's own key, or Guild Street's relay while it is
//   on; js/model-access.js), the live run: the request goes to the guildmaster as the
//   visitor's chat message, exactly as if typed in the chat, and the board follows;
// - with none, or with ?recorded in the address, the recorded run (js/recorded-run.js).
// The views share one page, so going back to the street (the "Guild Street" title, or the
// browser's Back) keeps the board as it is: "Pin it" with the same request returns to it.
// #board in the address opens the board view directly.
// T28, part A: a third view, "Open a shop" (js/shop-view.js), at #shop. It needs no model.
// T28, part B: the street's empty lot (street/lot.js) is the way in: pointing at it previews
// your house, pressing it moves the camera into the lot and shows the shop view; after "Open
// my shop" the street comes back and the house is built there (js/lot-link.js connects the shop
// in this browser, the lot and these views).
// T28, part C: the shop is a real candidate on the board. Its site is made and kept in this
// browser (js/shop-host.js, my-shop-sw.js) and asked through the members' own path; once it
// can be asked, "Put your shop on a job" (the lot's card, the shop view) writes a job
// for its kind of work on the street's sheet, or goes back to a board under way; with no AI model,
// "See your shop on the board" shows it there, not askable (design/t28/README.md, 4.2 to 4.9).
//
// Page code only: index.html loads it as a module after the board, the settle step and
// site.js. It reaches site.js (the assistant) with a dynamic import, so the street works at
// once and the run waits for the assistant to boot.
import { App } from "./board.js";
import { BoardArt } from "./board-art.js";
import { Directory } from "./directory.js";
import { KeptRequest } from "./kept-request.js";
import { ModelAccess } from "./model-access.js";
import { RecordedRun } from "./recorded-run.js";
import { RelayCalls } from "./relay-calls.js";
import { LotControl } from "./lot-control.js";
import { LotLink } from "./lot-link.js";
import { MyShop } from "./my-shop.js";
import { PinMoment } from "./pin-moment.js";
import { ShopData } from "./shop-data.js";
import { ShopHost } from "./shop-host.js";
import { ShopView } from "./shop-view.js";
import { StreetPanel } from "./street-panel.js";
import { TeamOptions } from "./team-options.js";
import { MoreTries } from "../runtime/more-tries.js";
import { setKeptFiles } from "../runtime/remote.js";
import { Lot } from "../street/lot.js";
import { startStreet } from "../street/street.js";

/**
 * Connects the street, the board and the two runs.
 */
export class FrontDoor {
  /**
   * The street, once started: {panel, show(), hide()}.
   */
  static street = null;

  /**
   * The run "Pin it" starts, once decided: {mode, model, reason}.
   */
  static decision = null;

  /**
   * The assistant's mount (site.js), once booted, or null when it could not load.
   */
  static mount = null;

  /**
   * The recording, once read: a promise.
   */
  static recording = null;

  /**
   * The recorded run, once started.
   */
  static run = null;

  /**
   * The decision as a promise, while it is being made.
   */
  static decided = null;

  /**
   * A request the visitor pinned that a recorded run took the place of (notRun()), or "".
   */
  static unsent = "";

  /**
   * The shop view (js/shop-view.js), once started.
   */
  static shopView = null;

  /**
   * The street's lot (street/lot.js), and its link to the shop and the views (js/lot-link.js).
   */
  static lot = null;
  static lotLink = null;

  /**
   * The shop's site in this browser (js/shop-host.js), once started.
   */
  static host = null;

  /**
   * True once the visitor pressed "Ask the guildmaster": the board then shows his chat, and
   * the recorded run does not start under it by itself.
   */
  static asked = false;

  /**
   * True once the visitor scrolled, pressed or typed anything on this page (watchVisitor()).
   */
  static touched = false;

  /**
   * How long "Pin it" waits, at most, for the board's pictures (js/board-art.js), in milliseconds.
   */
  static ART_MS = 1200;

  /**
   * Note the visitor's first scroll, touch, press or key.
   */
  static watchVisitor() {
    for (const name of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      addEventListener(name, () => {
        FrontDoor.touched = true;
      }, {once: true, passive: true, capture: true});
    }
  }

  /**
   * Start the street and the views, then decide which run "Pin it" starts.
   */
  static start() {
    FrontDoor.watchVisitor();
    BoardArt.whenIdle();
    KeptRequest.watch(document.querySelector("#agent-app"), () => KeptRequest.of(App.page, FrontDoor.run ? FrontDoor.run.recording.request : "")
      || (FrontDoor.unsent ? {request: FrontDoor.unsent, deadline: ""} : null));
    FrontDoor.recording = RecordedRun.load(FrontDoor.fetchJson);
    FrontDoor.shopView = ShopView.start();
    const shop = MyShop.start();
    // T28 part C: the shop's site, kept in this browser and served under my-shop/.
    FrontDoor.host = ShopHost.start(shop, setKeptFiles);
    // The lot shows the shop kept in this browser: after a reload its house stands, unbuilt
    // by any animation. Its card offers "Put your shop on a job" once the shop can be asked
    // (syncYours(), part C).
    FrontDoor.lot = new Lot({
      shop: LotLink.shopOf(shop.record()),
      go: () => FrontDoor.lotLink.intoShop(),
      edit: () => FrontDoor.lotLink.editShop(),
      putOnline: () => FrontDoor.lotLink.putOnline(),
      job: (from) => FrontDoor.putOnJob(from),
      ownAi: FrontDoor.ownAi,
    });
    FrontDoor.street = startStreet({
      example: "",
      start: FrontDoor.onFind,
      ownAi: FrontDoor.ownAi,
      lot: FrontDoor.lot,
    });
    FrontDoor.lot.attach(FrontDoor.street);
    // Stage 1 conformance: "Ask the guildmaster", beside him on the street, opens his chat.
    const ask = document.querySelector("#ask-gm");
    if (ask) {
      ask.addEventListener("click", () => FrontDoor.askGuildmaster());
    }
    FrontDoor.lotLink = new LotLink({
      shop: shop,
      online: FrontDoor.shopView.panel.online,
      lot: FrontDoor.lot,
      views: FrontDoor,
      shopView: FrontDoor.shopView,
      still: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      rise: [document.querySelector(".site-header"), document.querySelector("#shop-view")],
    }).connect();
    // The developer's screenshots freeze the lot's clock (qa/dev-t28b/shoot.mjs).
    if (new URLSearchParams(location.search).has("debug")) {
      window.__lot = FrontDoor.lot;
    }
    FrontDoor.recording.then((recording) => {
      FrontDoor.street.panel.exampleText = recording.request;
    }, (error) => console.error("The recorded run could not be read.", error));
    // T28 part C: the board's hooks for the shop, and the shop on the board once it can be asked.
    App.hasShop = () => Boolean(shop.record());
    App.onOwnAi = FrontDoor.ownAi;
    App.onEditShop = () => FrontDoor.lotLink.editShop();
    FrontDoor.host.events.addEventListener("change", () => FrontDoor.syncYours());
    shop.events.addEventListener("change", () => FrontDoor.syncYours());
    shop.events.addEventListener("save", () => {
      // The next round reads the saved page again; an answer on the board stays as it was given.
      const url = FrontDoor.host.networkUrl();
      if (url && FrontDoor.mount && FrontDoor.mount.calls) {
        FrontDoor.mount.calls.forget(url);
      }
    });
    FrontDoor.syncYours();
    FrontDoor.show(FrontDoor.viewOf(location.hash), false);
    // The inline line in index.html already set the view, so show() changed nothing: tell
    // the shop view whether it is the one showing.
    FrontDoor.shopView.setShown(document.body.dataset.view === "shop");
    addEventListener("popstate", () => FrontDoor.show(FrontDoor.viewOf(location.hash), false));
    // The board's "Guild Street" goes back to the street, keeping the board.
    const brand = document.querySelector(".site-header .brand");
    if (brand) {
      brand.addEventListener("click", (event) => {
        event.preventDefault();
        FrontDoor.show("street", true);
        document.querySelector("#pinboard").focus({preventScroll: true});
      });
    }
    FrontDoor.decided = FrontDoor.decide();
  }

  /**
   * The view an address shows.
   *
   * :param hash: The address's hash.
   * :return: "board" for #board, "shop" for #shop, otherwise "street".
   */
  static viewOf(hash) {
    if (hash === "#board" || hash === "#shop") {
      return hash.slice(1);
    }
    return "street";
  }

  /**
   * Read a JSON file from this site, asked for again when it does not come in time.
   *
   * :param url: Its address, relative to the page.
   * :return: A promise of the parsed file.
   */
  static async fetchJson(url) {
    const response = await MoreTries.fetch(url, {cache: "no-cache"});
    if (!response.ok) {
      throw new Error(`${url}: HTTP ${response.status}`);
    }
    return response.json();
  }

  /**
   * Wait for the assistant, then decide the run and show it on the street's sheet.
   *
   * :return: A promise of the decision.
   */
  static async decide() {
    let engine = null;
    try {
      const { AssistantMount } = await import("../site.js");
      FrontDoor.mount = AssistantMount;
      engine = AssistantMount.engine || null;
    } catch (error) {
      console.error("The assistant could not load; the street offers the recorded run.", error);
    }
    const model = engine && FrontDoor.mount ? FrontDoor.mount.declaredModel(engine) : "";
    const decision = await ModelAccess.decide({engine: engine, search: location.search, model: model, fetch: globalThis.fetch.bind(globalThis), problem: FrontDoor.mount ? FrontDoor.mount.problem : null});
    FrontDoor.decision = decision;
    // "How your data moves" says whether Guild Street's relay is on, as the members' pages do.
    const relayNote = ModelAccess.relayNote(decision);
    if (relayNote !== null) {
      document.querySelector("#relay-note").textContent = relayNote;
    }
    // The line under the conversation named the relay's model and who pays for it, before the
    // relay was read: while it is off, it says so instead.
    if (decision.reason === "relay-off" && !App.page.replay) {
      App.page.setModelInUse(null, ModelAccess.RELAY_OFF);
      ModelAccess.settingsOffNote(document);
    }
    // The card over your house says when no AI model is available (just built, and later).
    FrontDoor.lot.setRecorded(decision.mode === "recorded");
    FrontDoor.syncYours();
    let request = "";
    try {
      request = (await FrontDoor.recording).request;
    } catch (error) {
      request = "";
    }
    FrontDoor.street.panel.setDecision(decision, request);
    // Back from "Save and start" or a sign-in: the request the visitor had on the board.
    const kept = KeptRequest.take();
    if (decision.mode === "live") {
      KeptRequest.putBack(App.page, kept, document.querySelector("#ns-input"));
    }
    // The relay took the run at its /models read; a model call it refuses later (its limit
    // per address, a busy provider) offers the recorded run, in a new tab. Once it answers a
    // call again, the same notice says so (js/relay-calls.js).
    if (engine && engine.trace && typeof engine.trace.addEventListener === "function") {
      engine.trace.addEventListener("event", (event) => FrontDoor.onRelayCall(event.detail || {}));
    }
    // On the board view with no model and nothing on it yet, the recorded run is the way in.
    // A visitor who asked the guildmaster came for his chat: it stays, with the AI model
    // settings open, since with no model a message has nothing to answer it.
    if (decision.mode === "recorded" && FrontDoor.asked && document.body.dataset.view === "board" && !FrontDoor.run) {
      FrontDoor.openSettings();
    } else if (decision.mode === "recorded" && document.body.dataset.view === "board" && !App.page.request && !App.page.packages.length) {
      await FrontDoor.startRecorded();
      FrontDoor.boardFromTop();
    }
    return decision;
  }

  /**
   * Show a recorded run that started by itself, on a board opened by its address, from the top
   * of the page: where it starts from the street too (show()). #board names a view, but the page
   * has an element of that name, so the browser scrolls to it; the run's band then came up over
   * whatever was there, through the step tabs in most windows, and on a phone out of sight above
   * (QA 12/23, F4). A visitor who has already scrolled, pressed or typed keeps their place.
   *
   * :return: True when the page was put at its top.
   */
  static boardFromTop() {
    if (FrontDoor.touched || document.body.dataset.view !== "board") {
      return false;
    }
    // Until the page has loaded, WebKit goes to the element again after a scroll of the page's:
    // with the whole page as its margin, that ends at the top as well.
    document.querySelector("#board").style.scrollMarginTop = "100000px";
    window.scrollTo({top: 0, left: 0, behavior: "instant"});
    return true;
  }

  /**
   * Keep the board's notice about Guild Street's relay true to its last calls: which limit and
   * when, from the relay's own headers (the desk's runtime keeps Retry-After and
   * Guild-Relay-Limit in the trace), and, once it answers again, that it does. Only a failure
   * with no answer since brings the notice into the window; what the board already shows is not
   * touched.
   *
   * :param detail: The runtime's trace event.
   */
  static onRelayCall(detail) {
    const now = RelayCalls.page.take(detail, FrontDoor.decision);
    if (now === "failed") {
      RecordedRun.offerSwitch(location.href, detail, {onOwnAi: FrontDoor.ownAi});
    } else if (now === "answering") {
      RecordedRun.sayAnswering(RelayCalls.page);
    }
    if (ModelAccess.relayRefused(detail, FrontDoor.decision)) {
      // The runtime's own line for this failure, in the chat, becomes a pointer to the notice.
      RecordedRun.pointChatAtNotice(document.querySelector("#ns-msgs"));
    }
    if (now === "failed") {
      FrontDoor.showNotice();
    }
  }

  /**
   * Bring the relay's notice into the window when it is out of it, as a message sent from
   * the chat may leave the board far above or below. Instant, so reduced motion is the same;
   * focus does not move.
   */
  static showNotice() {
    const notice = document.querySelector("#relay-down");
    if (!notice || typeof notice.getBoundingClientRect !== "function" || typeof notice.scrollIntoView !== "function") {
      return;
    }
    const box = notice.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      notice.scrollIntoView({block: "nearest", behavior: "instant"});
    }
  }

  /**
   * Show the street, the board or the shop view. The others are not shown; the board and
   * the shop view keep their state.
   *
   * :param view: "street", "board" or "shop".
   * :param push: True to add the view to the browser's history.
   * :param options: {scroll}: false to keep the scroll where it is (the lot's build, part B).
   */
  static show(view, push, options = {}) {
    if (document.body.dataset.view === view) {
      return;
    }
    document.body.dataset.view = view;
    if (view === "street") {
      FrontDoor.street.show();
      if (push && location.hash) {
        history.pushState(null, "", `${location.pathname}${location.search}`);
      }
    } else {
      FrontDoor.street.hide();
      if (push && location.hash !== `#${view}`) {
        history.pushState(null, "", `#${view}`);
      }
    }
    if (FrontDoor.shopView) {
      FrontDoor.shopView.setShown(view === "shop");
    }
    if (options.scroll !== false) {
      window.scrollTo(0, 0);
    }
  }

  /**
   * "Pin it": start the run the street's status line names. The street's sheet is carried over to
   * the board where the browser can (js/pin-moment.js); the page changes the same either way.
   *
   * :param text: The request in the field.
   */
  static async onFind(text) {
    const waiting = FrontDoor.decision === null;
    const decision = FrontDoor.decision || await FrontDoor.decided;
    // the board's pictures are here by now, or nearly: never a bare board
    await BoardArt.soon(FrontDoor.ART_MS);
    if (decision.mode === "recorded") {
      const run = await FrontDoor.startRecorded();
      FrontDoor.notRun(waiting && run ? text : "", run);
      await PinMoment.change(() => {
        FrontDoor.show("board", true);
        const title = document.querySelector(run ? "#replay-title" : "#request-heading");
        title.focus({preventScroll: true});
      });
      return;
    }
    // The same request is already on the board: go back to it, as it is.
    const again = App.page.request === text.trim() && (App.page.packages.length || App.page.splitting.size);
    await PinMoment.change(() => {
      FrontDoor.show("board", true);
      document.querySelector("#scope-heading").focus({preventScroll: true});
      if (!again) {
        App.page.requestField.value = text.trim();
        App.page.setRequest(text);
        // from the board's first picture on, the request is pinned and he is at it
        App.page.setReading(true);
      }
    });
    if (!again && !FrontDoor.sendToGuildmaster(text.trim())) {
      App.page.endTurn({reason: "unsent"});
    }
  }

  /**
   * Say that the visitor's own request was not run: they pinned it before the page knew that no AI
   * is on, and the board now replays the example's recording. Their words are kept for "Save and
   * start", which reloads the page with their own AI.
   *
   * :param text: What they had written, or "" when there is nothing to say.
   * :param run: The recorded run.
   */
  static notRun(text, run) {
    const words = String(text || "").trim();
    if (!words || words === run.recording.request.trim()) {
      return;
    }
    FrontDoor.unsent = words;
    const line = document.createElement("p");
    line.id = "request-not-run";
    line.className = "request-not-run";
    line.textContent = `No AI is on now, so your own request was not run: “${words.length > 120 ? `${words.slice(0, 117)}…` : words}” This is the recording of the example. With “Use your own AI” yours runs, and your words are kept.`;
    // On the request sheet, where their words were taken off for the example's; its notes are read
    // out as they come.
    document.querySelector("#request-summary .request-notes").prepend(line);
  }

  /**
   * Send the request to the guildmaster as the visitor's chat message, as the chat's own
   * Send does: the conversation shows it, and the desk records it on the board.
   *
   * :param text: The request.
   * :return: True when it was sent.
   */
  static sendToGuildmaster(text) {
    const input = document.querySelector("#ns-input");
    const send = document.querySelector("#ns-send");
    if (!input || !send || input.disabled) {
      return false;
    }
    if (FrontDoor.mount) {
      FrontDoor.mount.setFolded(false);
    }
    input.value = text;
    send.click();
    return true;
  }

  /**
   * Start the recorded run on the board, once: its banner, its labels, the chat off and the
   * recorded request.
   *
   * :return: A promise of the run, or null when the recording could not be read.
   */
  static async startRecorded() {
    if (FrontDoor.run) {
      return FrontDoor.run;
    }
    let recording;
    try {
      recording = await FrontDoor.recording;
    } catch (error) {
      document.querySelector("#request-message").textContent = "The recorded run could not be read. Use your own AI in AI model settings to run the board live.";
      return null;
    }
    const live = FrontDoor.mount && FrontDoor.mount.calls ? FrontDoor.mount.calls : null;
    const run = new RecordedRun(App.page, recording, {live: live, onOwnAi: FrontDoor.ownAi});
    FrontDoor.run = run;
    run.begin();
    if (FrontDoor.mount) {
      FrontDoor.mount.foldChosen = true;
      FrontDoor.mount.setFolded(true);
    }
    document.querySelector("#replay-next").addEventListener("click", () => run.next());
    // The one "Use your own AI" on the board during a recorded run is the band's.
    document.querySelector("#replay-own-ai").addEventListener("click", FrontDoor.ownAi);
    App.page.listen(() => run.render());
    const later = () => setTimeout(() => run.render(), 0);
    const settle = document.querySelector("#settle");
    for (const name of ["input", "change", "click"]) {
      settle.addEventListener(name, later);
    }
    // A request changed on the board stops the replay at once (RecordedRun.nextStep()).
    document.querySelector("#request-text").addEventListener("change", later);
    new MutationObserver(() => run.render()).observe(document.querySelector("#desk"), {attributes: true, attributeFilter: ["data-step"]});
    // Settle's answer arrives later: when it fails, or Settle turns on or off, the banner's
    // next step follows (a failed Settle says so instead of "Waiting").
    const follow = new MutationObserver(later);
    follow.observe(document.querySelector("#settle-button"), {attributes: true, attributeFilter: ["disabled"]});
    follow.observe(document.querySelector("#settle-message"), {childList: true, characterData: true, subtree: true});
    return run;
  }

  /**
   * Put the visitor's shop on the board as it is now (T28 part C): a candidate while its site
   * is hosted in this browser, nothing once it is removed; and offer "Put your shop on a job"
   * (on the lot's card and in the shop view) only while it can really be asked.
   */
  static syncYours() {
    const host = FrontDoor.host;
    const data = MyShop.page ? MyShop.page.data() : null;
    const entry = data && host && host.ready ? Directory.yoursFrom(data, host.networkUrl()) : null;
    if (data && host && host.ready) {
      Directory.setYours(entry);
    } else if (!data || !host || ["off", "failed", "empty"].includes(host.state)) {
      Directory.setYours(null);
    }
    // While a save rewrites its files the shop stays listed as it was.
    const askable = entry !== null;
    // T28 fix D3: where this browser can't run the shop's site, the lot's card and the shop
    // view say so in place of the job. So they do for a shop that takes only work the board has
    // none of (shared/shop-kinds.json).
    const off = Boolean(data) && !data.packages.some((item) => ShopData.onBoard(item.id));
    const words = off ? LotControl.WORDS.offBoard.replace("{work}", TeamOptions.listText(data.packages.map((item) => item.label.toLowerCase()), "or")) : LotControl.WORDS.cant;
    const cant = Boolean(host) && (off || Boolean(data && host.unhostable));
    if (FrontDoor.lot) {
      FrontDoor.lot.setAskable(askable);
      if (typeof FrontDoor.lot.setUnhostable === "function") {
        FrontDoor.lot.setUnhostable(cant, words);
      }
    }
    const asked = document.querySelector("#yours-asked");
    if (asked && !data) {
      asked.hidden = true;
    }
    if (FrontDoor.shopView) {
      FrontDoor.shopView.showJob(askable ? () => FrontDoor.putOnJob() : null);
      FrontDoor.shopView.showCant(cant, words);
      const button = document.querySelector("#shop-job");
      if (button) {
        button.textContent = FrontDoor.decision && FrontDoor.decision.mode === "recorded" ? "See your shop on the board" : "Put your shop on a job";
      }
    }
    if (App.page) {
      App.page.yoursChanged();
    }
  }

  /**
   * "Put your shop on a job" (the lot's card and the shop view). With no AI model it shows the
   * shop on the board instead (seeOnBoard()). With a board under way, back to its Members step,
   * members found again and the shop ticked; otherwise the street's sheet, with a job
   * already written and a line that says where the shop is asked. Nothing is sent: "Find a
   * team", then the board's own Ask, do that.
   *
   * Esc on the sheet gives focus back to the button pressed. The card's button has closed
   * with its card, and the shop view's is on another view: then to the plank under the shop's
   * sign, which says and does the same.
   *
   * :param from: The button pressed on the street, or null from the shop view.
   * :return: A promise of the end.
   */
  static async putOnJob(from = null) {
    const decision = FrontDoor.decision || await FrontDoor.decided;
    if (decision && decision.mode === "recorded") {
      await FrontDoor.seeOnBoard();
      return;
    }
    const data = MyShop.page ? MyShop.page.data() : null;
    if (!data || !Directory.yours) {
      return;
    }
    const page = App.page;
    if (page.packages.length) {
      FrontDoor.show("board", true);
      page.putYoursOnBoard();
      if (page.round !== null) {
        page.whoAsked.open = true;
      }
      FrontDoor.focusYours();
      return;
    }
    page.yoursOnJob = true;
    let example = "";
    try {
      example = (await FrontDoor.recording).request || "";
    } catch (error) {
      example = "";
    }
    const job = StreetPanel.jobFor(Directory.yours.kinds, example);
    FrontDoor.show("street", true);
    FrontDoor.street.panel.write(job.text, {from: [from, document.querySelector("#lot-next")], asked: job.line});
  }

  /**
   * "See your shop on the board" with no AI model (README 4.8): the recorded run, brought to
   * its Members step with the recording's own steps (its packages, then Find members), where
   * the shop is shown and cannot be ticked.
   *
   * :return: A promise of the end.
   */
  static async seeOnBoard() {
    const run = await FrontDoor.startRecorded();
    FrontDoor.show("board", true);
    if (run) {
      for (let step = 0; step < 2 && ["split", "find"].includes(run.nextStep().id); step += 1) {
        run.next();
      }
    }
    App.page.goToStep(App.page.stepOpen("members") ? "members" : "scope");
    FrontDoor.focusYours();
  }

  /**
   * Bring the shop's card into view and focus its box (or the Members heading).
   */
  static focusYours() {
    const card = document.querySelector("#candidate-list .member-card.is-yours");
    const box = card ? card.querySelector("input[type=checkbox]") : null;
    const target = box && !box.disabled ? box : document.querySelector("#members-heading");
    if (card) {
      card.scrollIntoView({block: "center"});
    }
    if (target) {
      target.focus({preventScroll: Boolean(card)});
    }
  }

  /**
   * "Ask the guildmaster", beside him on the street: the board, with his conversation open
   * and the message box focused. With no AI model available, the AI model settings open
   * under it as well, where a key of your own makes him answer. When the chat is off (a
   * recorded run is on the board) or not loaded, it does what "Use your own AI" does. The
   * board's recorded run does not start under it.
   */
  static askGuildmaster() {
    FrontDoor.asked = true;
    FrontDoor.show("board", true);
    const input = document.querySelector("#ns-input");
    if (!input || input.disabled) {
      FrontDoor.ownAi();
      return;
    }
    if (FrontDoor.mount) {
      FrontDoor.mount.setFolded(false);
    }
    if (FrontDoor.decision && FrontDoor.decision.mode === "recorded") {
      FrontDoor.openSettings();
    }
    // His name at the top of the window, then the message box in it. Instant, so reduced
    // motion is the same.
    document.querySelector("#assistant-heading").scrollIntoView({block: "start", behavior: "instant"});
    input.scrollIntoView({block: "nearest", behavior: "instant"});
    input.focus({preventScroll: true});
  }

  /**
   * Open the AI model settings in the guildmaster's column, without moving focus.
   */
  static openSettings() {
    const settings = document.querySelector("#agent-app .ns-settings");
    if (settings) {
      settings.open = true;
    }
  }

  /**
   * "Use your own AI": open the AI model settings in the guildmaster's column. Saving a key
   * there reloads the page on the board, where it then runs live, with the visitor's request
   * still on it (js/kept-request.js); a ?recorded address loses
   * ?recorded first, so the reload is live.
   */
  static ownAi() {
    const url = new URL(location.href);
    url.searchParams.delete(ModelAccess.FORCE);
    url.hash = "board";
    history.replaceState(null, "", url);
    FrontDoor.show("board", false);
    // A recorded run keeps the chat to one line (RecordedRun.chatOff()): the settings are in
    // the chat's column, so it opens again.
    const assistant = document.querySelector("#assistant");
    App.setClass(assistant, "is-recorded", false);
    App.layOut();
    if (FrontDoor.mount) {
      FrontDoor.mount.setFolded(false);
    }
    const settings = document.querySelector("#agent-app .ns-settings");
    if (!settings) {
      document.querySelector("#assistant-heading").scrollIntoView({block: "start"});
      return;
    }
    settings.open = true;
    settings.scrollIntoView({block: "center"});
    const summary = settings.querySelector("summary");
    if (summary) {
      summary.focus({preventScroll: true});
    }
  }
}

// Start only on the desk's page in a browser.
if (typeof window !== "undefined" && document.querySelector("#street")) {
  FrontDoor.start();
}
