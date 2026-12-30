// "Put your shop online", in the shop view under its title once a shop is open: the address the
// maker will get, which they may change, what putting it online means, and one button; then the
// address itself, "Open", "Copy address", and "Take it offline". js/online-shop.js talks to the
// service and keeps what this browser knows; js/shop-view.js owns the form and calls saved(),
// removing(), settle() and render().
//
// - Before the press the page says who can see the shop, who keeps what was typed, that it is not
//   on the street, when it ends and how to end it sooner. The days are KEEP_DAYS
//   (js/shop-address.js), the service's own number.
// - What is on the form is what goes online: changes not saved yet are saved first, and a problem
//   in it stops it, as "Save changes" does, before anything is sent.
// - Once online, "Save changes" also updates the page others see. When that fails the page says
//   which of the two is behind, and "Update it online" tries again.
// - Every sentence goes when what it says is over: at the next press, and when another tab changes
//   the shop or its page (settle()). "Saved, here and online" is said only when both are the same.
// - Without an answer the page says that the shop may be online, also when it is opened again.
// - Removing the shop here takes its page down first. While that can't be done, or be known, the
//   shop stays, and the maker may remove it anyway after reading what may stay online.
// - A browser that keeps nothing cannot put a shop online: nobody could take it down.
// Page code only.
import { MemberRules } from "./member-rules.js";
import { KEEP_DAYS, OFFLINE_MINUTES, ShopAddress } from "./shop-address.js";

/**
 * The shop view's part about the page others can open.
 */
export class OnlinePanel {
  /**
   * The panel's words. {address}, {date}, {until}, {name} and {other} are filled in.
   */
  static WORDS = {
    before: "Put your shop online",
    after: "Your shop is online",
    facts: [
      "Anyone with the address can open it. It isn't listed on the street.",
      "What you typed is kept on Guild Street's server while it's online, then deleted.",
      `It goes offline ${KEEP_DAYS} days after your last save, or when you take it offline here.`,
    ],
    go: "Put it online",
    going: "Putting it online…",
    done: "Anyone with the address can open it now.",
    until: `Online until {date}. Each save makes it ${KEEP_DAYS} days again.`,
    only: "You can change it or take it offline only from this browser.",
    waiting: "Your shop may be online at {address}: no answer has come. Press \"Put it online\" again to make sure.",
    copied: "Copied.",
    copyFailed: "This browser didn't copy it. Select the address and copy it by hand.",
    updating: "Saved here. Updating the page online…",
    updated: "Saved, here and online.",
    behind: "The page online may not have your last changes yet.",
    confirm: `Take your shop offline? Its page goes, and what you typed is deleted from Guild Street's server. The page may still show for up to ${OFFLINE_MINUTES} minutes. Your shop stays here in this browser.`,
    takingOff: "Taking it offline…",
    off: `Your shop is offline, and what you typed is deleted from Guild Street's server. The page may still show for up to ${OFFLINE_MINUTES} minutes.`,
    ended: "Your page went offline on {date}. You can put it online again.",
    noKeep: "This browser won't remember that your shop is yours, so you couldn't change it or take it offline later. To put it online, open your shop in a browser that keeps what you store.",
    bare: "Use 2 to 30 letters a to z and digits, starting with a letter.",
    taken: "{name} is taken. Choose another.",
    other: "{name} is taken. {other} should be free: press again, or choose another.",
    remove: "Its page online, its page here, its agent and its house go, and the lot is empty again. You can't undo this.",
    removing: "Taking its page offline first…",
    removeUnsure: "Your shop was not removed: we couldn't check whether it went online.",
    removeOnline: "Your shop was not removed: its page may still be online.",
    removeAnyway: "If you remove it anyway, its page may stay at {address} {until}, and you can't change it or take it offline.",
    untilThen: "until {date}",
    untilOver: `for up to ${KEEP_DAYS} days`,
    later: "Try again in two minutes.",
  };

  /**
   * What went wrong, by its code (js/online-shop.js). {address} is filled in.
   */
  static WHY = {
    offline: "Guild Street's server didn't answer. Check your connection and try again.",
    store: "Guild Street's server can't do this right now. Try again in a minute.",
    again: "Many shops are being saved right now. Try again in a minute.",
    network: "Too many shops were saved from your network today. Try again tomorrow.",
    busy: "No more shops can be saved for now. Try again another day.",
    full: "Every place for shops online is taken for now. Try again another day.",
    closed: "Putting shops online is paused for now.",
    data: "Guild Street's server can't take something in your shop, maybe its time zone.",
    long: "Your shop is too long to go online. Shorten its texts.",
    keep: "This browser didn't keep what it needs to change your page later, so nothing was put online.",
    lost: "Your page is no longer online. You can put it online again at another address.",
    new: "Your page is too new to take down. Try again in two minutes.",
    unsure: "We couldn't check whether your shop went online at {address}. Try again in two minutes.",
    elsewhere: "Your shop went offline in the meantime.",
    left: `Your shop went offline in the meantime, but this save may have put it back at {address} for up to ${KEEP_DAYS} days.`,
  };

  /**
   * :param view: The ShopView: its document, its store and its form.
   * :param online: The OnlineShop.
   */
  constructor(view, online) {
    this.view = view;
    this.doc = view.doc;
    this.online = online;
    this.busy = false;
    this.running = Promise.resolve();
    this.leaving = false;
    this.typed = false;
    // What the panel said under the form's own buttons, so that it can take it back.
    this.formSaid = "";
    this.el = {};
    for (const id of ["shop-online", "online-title", "online-before", "online-after", "online-prefix", "online-name", "online-suffix",
      "online-message", "online-facts", "online-go", "online-link", "online-open", "online-copy", "online-update", "online-until",
      "online-off", "online-confirm", "online-confirm-text", "online-yes", "online-no", "online-status", "remove-text", "preview-where",
      "remove-yes", "remove-status", "remove-anyway", "shop-status"]) {
      this.el[id] = this.doc.getElementById(id);
    }
    // The page's own words where a shop online has others, kept while it is.
    this.elsewhere = null;
  }

  /**
   * Say whether the page has the panel: a test's page may not.
   *
   * :return: True when it has.
   */
  there() {
    return Boolean(this.el["shop-online"]);
  }

  /**
   * Connect the panel's controls.
   */
  mount() {
    if (!this.there()) {
      return;
    }
    const around = this.online.address.around();
    this.el["online-prefix"].textContent = around.before;
    this.el["online-suffix"].textContent = around.after;
    const name = this.el["online-name"];
    name.addEventListener("input", () => {
      this.typed = true;
      this.sayName("");
      this.say("");
    });
    // The form's own Enter would save it; here it means this field's button.
    name.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.go();
      }
    });
    this.el["online-go"].addEventListener("click", () => this.go());
    this.el["online-open"].addEventListener("click", () => this.doc.defaultView.open(this.el["online-link"].href, "_blank", "noopener"));
    this.el["online-copy"].addEventListener("click", () => this.copy());
    this.el["online-update"].addEventListener("click", () => this.go());
    this.el["online-off"].addEventListener("click", () => this.setConfirm(this.el["online-confirm"].hidden));
    this.el["online-no"].addEventListener("click", () => {
      this.setConfirm(false);
      this.el["online-off"].focus();
    });
    this.el["online-yes"].addEventListener("click", () => this.takeOffline());
    this.el["remove-anyway"].addEventListener("click", () => this.removeAnyway());
    this.online.events.addEventListener("change", (event) => {
      if (event.detail.source === "other-tab") {
        this.elsewhereChanged();
        this.view.renderState();
      }
    });
  }

  /**
   * Put focus on the panel's title, for the way in from the street's card.
   */
  focusTitle() {
    this.el["online-title"].focus({preventScroll: true});
    this.el["shop-online"].scrollIntoView({block: "nearest"});
  }

  /**
   * A time as the shop's own day, such as "Sun, Feb 28, 2027".
   *
   * :param time: The time in milliseconds.
   * :return: The date.
   */
  date(time) {
    const record = this.view.shop.record();
    return MemberRules.formatDate(MemberRules.today(record ? record.data.timezone : "UTC", new Date(time)));
  }

  /**
   * Another tab changed the shop or its page: what this one said may not hold any more. While a
   * request of its own is on its way, that one's end says how things are.
   */
  elsewhereChanged() {
    if (this.there() && !this.busy) {
      this.settle();
    }
  }

  /**
   * Take back every sentence that says how a press went: the panel's, the name's, the removal's,
   * and the panel's own under the form's buttons.
   */
  settle() {
    this.say("");
    this.sayName("");
    this.sayRemove("", false);
    this.sayForm("");
  }

  /**
   * Show the panel as things are: hidden without a shop, else before or after it is online.
   */
  render() {
    if (!this.there()) {
      return;
    }
    const shop = this.view.shop.record();
    const online = shop ? this.online.record() : null;
    const keeps = this.view.shop.kept === "local";
    this.el["shop-online"].hidden = !shop;
    this.el["online-title"].textContent = online ? OnlinePanel.WORDS.after : OnlinePanel.WORDS.before;
    this.el["online-before"].hidden = Boolean(online) || !keeps;
    this.el["online-after"].hidden = !online;
    if (!online) {
      this.setConfirm(false);
    }
    if (shop && !online) {
      if (!this.typed) {
        this.el["online-name"].value = this.online.suggest(shop.data);
      }
      this.el["online-facts"].replaceChildren(...OnlinePanel.WORDS.facts.map((fact) => this.view.make("li", {}, fact)));
      const ended = this.online.ended();
      if (!keeps) {
        this.say(OnlinePanel.WORDS.noKeep);
      } else if (ended !== null) {
        this.say(OnlinePanel.WORDS.ended.replace("{date}", this.date(ended)));
        this.online.forgetEnded();
      } else if (this.online.waiting() && !this.busy && !this.el["online-status"].textContent && !this.el["online-message"].textContent) {
        this.say(OnlinePanel.WORDS.waiting.replace("{address}", this.online.asked()));
      }
    }
    if (online) {
      this.el["online-link"].href = online.url;
      this.el["online-link"].textContent = online.shown;
      this.el["online-until"].textContent = `${OnlinePanel.WORDS.until.replace("{date}", this.date(online.expiresAt))} ${OnlinePanel.WORDS.only}`;
      this.el["online-confirm-text"].textContent = OnlinePanel.WORDS.confirm;
      this.el["online-update"].hidden = online.from === shop.updatedAt;
      if (online.from !== shop.updatedAt && !this.busy && !this.el["online-status"].textContent) {
        this.say(OnlinePanel.WORDS.behind);
      }
    }
    this.renderElsewhere(online);
  }

  /**
   * The two places outside the panel that say where the shop is: the preview's address line, and
   * what "Remove from this browser" takes away.
   *
   * :param online: The page online, or null: then the page's own words are back.
   */
  renderElsewhere(online) {
    const remove = this.el["remove-text"];
    const where = this.el["preview-where"];
    if (online) {
      this.elsewhere ||= {remove: [...remove.childNodes], where: [...where.childNodes]};
      // Its question, in bold, stays.
      remove.replaceChildren(...this.elsewhere.remove.filter((node) => node.nodeType === 1), ` ${OnlinePanel.WORDS.remove}`);
      where.replaceChildren(online.shown);
    } else if (this.elsewhere) {
      remove.replaceChildren(...this.elsewhere.remove);
      where.replaceChildren(...this.elsewhere.where);
      this.elsewhere = null;
    }
  }

  /**
   * Say something under the panel's controls.
   *
   * :param text: The text, "" for nothing.
   */
  say(text) {
    this.el["online-status"].textContent = text;
  }

  /**
   * Say something under the form's own buttons. "" takes back what the panel said there, and
   * nothing else.
   *
   * :param text: The text.
   */
  sayForm(text) {
    const status = this.el["shop-status"];
    if (text || (this.formSaid && status.textContent === this.formSaid)) {
      status.textContent = text;
    }
    this.formSaid = text;
  }

  /**
   * Say, where the shop is removed, why it was not.
   *
   * :param text: The text, "" for nothing.
   * :param anyway: True to offer "Remove it anyway".
   */
  sayRemove(text, anyway) {
    this.el["remove-status"].textContent = text;
    this.el["remove-anyway"].hidden = !anyway;
  }

  /**
   * The words for a code.
   *
   * :param code: The code.
   * :param address: The address it is about, read before the request.
   * :return: The sentence.
   */
  static why(code, address) {
    return (OnlinePanel.WHY[code] || OnlinePanel.WHY.store).replace("{address}", address);
  }

  /**
   * Say what is wrong with the name, on its field.
   *
   * :param text: The text, "" for nothing.
   */
  sayName(text) {
    this.el["online-message"].textContent = text;
    if (text) {
      this.el["online-name"].setAttribute("aria-invalid", "true");
    } else {
      this.el["online-name"].removeAttribute("aria-invalid");
    }
  }

  /**
   * Mark the buttons that send something as waiting, or not. Not "disabled": that would take the
   * focus from the button just pressed.
   *
   * :param busy: True while a request is on its way.
   */
  setBusy(busy) {
    this.busy = busy;
    for (const id of ["online-go", "online-update", "online-yes", "remove-yes", "remove-anyway"]) {
      if (busy) {
        this.el[id].setAttribute("aria-disabled", "true");
      } else {
        this.el[id].removeAttribute("aria-disabled");
      }
    }
    this.el["online-go"].textContent = busy && !this.online.record() ? OnlinePanel.WORDS.going : OnlinePanel.WORDS.go;
  }

  /**
   * Ask the service for something, with the buttons waiting. One at a time: see idle().
   *
   * :param work: () => a promise of {ok} or {ok: false, code}.
   * :return: What it gives.
   */
  async ask(work) {
    this.setBusy(true);
    const running = work();
    this.running = running.catch(() => {});
    try {
      return await running;
    } finally {
      this.setBusy(false);
    }
  }

  /**
   * Wait until no request is on its way.
   *
   * :return: A promise of that.
   */
  async idle() {
    while (this.busy) {
      await this.running;
    }
  }

  /**
   * Open or close the confirm under "Take it offline".
   *
   * :param open: True to open it.
   */
  setConfirm(open) {
    this.el["online-confirm"].hidden = !open;
    this.el["online-off"].setAttribute("aria-expanded", String(open));
  }

  /**
   * "Put it online", and "Update it online": what is on the form goes online.
   *
   * :return: A promise of the end.
   */
  async go() {
    if (this.busy) {
      return;
    }
    const first = !this.online.record();
    const name = ShopAddress.tidy(this.el["online-name"].value);
    this.settle();
    if (first && !ShopAddress.isName(name)) {
      this.sayName(OnlinePanel.WORDS.bare);
      this.el["online-name"].focus();
      return;
    }
    if (first && this.online.isKept(name)) {
      this.refuseName(name);
      return;
    }
    // A shop opened before a check existed can have what the form now refuses.
    if (!(this.view.dirty ? this.view.keep() : this.view.checked() !== null)) {
      return;
    }
    await this.send(first ? name : null);
  }

  /**
   * Say that a name is taken, and offer another.
   *
   * :param name: The name.
   */
  refuseName(name) {
    const other = this.online.spare(this.view.shop.data());
    const words = name === other ? OnlinePanel.WORDS.taken : OnlinePanel.WORDS.other;
    this.el["online-name"].value = other;
    this.typed = true;
    this.sayName(words.replace("{name}", name).replace("{other}", other));
    this.el["online-name"].focus();
  }

  /**
   * Send the shop as it is saved, and say how it went.
   *
   * :param name: The name for a first time, or null when it is online.
   * :return: "" when the page online is the shop as it is now, else what the form says about it.
   */
  async send(name) {
    const shop = this.view.shop.record();
    const asked = this.online.asked();
    const result = await this.ask(() => this.online.publish(shop.data, shop.updatedAt, name));
    const now = this.view.shop.record();
    const online = this.online.record();
    if (!now) {
      // Removed in another tab meanwhile, which says so itself.
      this.view.renderState();
      return "";
    }
    let said = "";
    if (result.ok) {
      this.typed = false;
      // Another tab, or the form, may have saved the shop again since.
      said = online !== null && online.from === now.updatedAt ? "" : OnlinePanel.WORDS.behind;
      this.say(name !== null ? `${OnlinePanel.WORDS.done} ${said}`.trim() : said || OnlinePanel.WORDS.updated);
    } else if (result.code === "taken") {
      this.refuseName(name);
      said = "taken";
    } else {
      const why = result.left
        ? OnlinePanel.why("left", name === null ? asked : this.online.address.shown(name))
        : OnlinePanel.why(result.code, asked);
      this.say(why);
      said = online ? `${OnlinePanel.WORDS.behind} ${why}` : why;
    }
    this.view.renderState();
    if (result.ok && name !== null) {
      this.focusTitle();
    }
    return said;
  }

  /**
   * "Save changes" kept the shop here: update the page online too, when there is one, and say
   * under the form how both are.
   *
   * :return: A promise of what the form says, or null when nothing is online.
   */
  async saved() {
    if (!this.there() || !this.online.record()) {
      return null;
    }
    this.settle();
    this.sayForm(OnlinePanel.WORDS.updating);
    await this.idle();
    const online = this.online.record();
    const shop = this.view.shop.record();
    if (!online || !shop) {
      this.sayForm("");
      return null;
    }
    const said = online.from === shop.updatedAt ? "" : await this.send(null);
    if (!this.view.shop.record()) {
      this.sayForm("");
      return null;
    }
    // The form says it all: once is enough, unless the page is behind and "Update it online" is up.
    if (!said) {
      this.say("");
    }
    const text = said ? `Saved here. ${said}` : OnlinePanel.WORDS.updated;
    this.sayForm(text);
    return text;
  }

  /**
   * "Copy address".
   *
   * :return: A promise of the end.
   */
  async copy() {
    try {
      await this.doc.defaultView.navigator.clipboard.writeText(this.el["online-link"].href);
      this.say(OnlinePanel.WORDS.copied);
    } catch (error) {
      this.say(OnlinePanel.WORDS.copyFailed);
    }
  }

  /**
   * "Take it offline", confirmed.
   *
   * :return: A promise of the end.
   */
  async takeOffline() {
    if (this.busy) {
      return;
    }
    this.settle();
    this.say(OnlinePanel.WORDS.takingOff);
    const address = this.online.asked();
    const result = await this.ask(() => this.online.takeOffline());
    this.say(result.ok ? OnlinePanel.WORDS.off : OnlinePanel.why(result.code, address));
    this.view.renderState();
    if (result.ok) {
      this.el["online-title"].focus({preventScroll: true});
    }
  }

  /**
   * The shop is about to be removed from this browser, and with it the right to take its page
   * down: that comes first. While the page may be up the shop stays, and the panel says why and
   * offers to remove it anyway, with what may stay online.
   *
   * :return: null when no page of it is online; else a promise of true once the shop can go, or
   *   false when it stays.
   */
  removing() {
    if (!this.there() || (!this.busy && !this.online.record() && !this.online.waiting())) {
      return null;
    }
    return this.leave();
  }

  /**
   * removing()'s promise.
   *
   * :return: As removing().
   */
  async leave() {
    if (this.leaving) {
      return false;
    }
    this.leaving = true;
    this.settle();
    this.sayRemove(OnlinePanel.WORDS.removing, false);
    await this.idle();
    if (!this.leaving) {
      return false;
    }
    const online = this.online.record();
    const address = this.online.asked();
    const result = await this.ask(() => this.online.takeOffline());
    const stays = !this.leaving;
    this.leaving = false;
    this.settle();
    if (stays) {
      this.say(result.ok ? OnlinePanel.WORDS.off : OnlinePanel.why(result.code, address));
      return false;
    }
    if (result.ok) {
      return true;
    }
    const until = online ? OnlinePanel.WORDS.untilThen.replace("{date}", this.date(online.expiresAt)) : OnlinePanel.WORDS.untilOver;
    this.sayRemove([
      online ? OnlinePanel.WORDS.removeOnline : OnlinePanel.WORDS.removeUnsure,
      result.code === "unsure" ? OnlinePanel.WORDS.later : OnlinePanel.why(result.code, address),
      OnlinePanel.WORDS.removeAnyway.replace("{address}", address).replace("{until}", until),
    ].join(" "), true);
    return false;
  }

  /**
   * The removal's question was closed: the shop stays, also when its page is being taken down.
   */
  staying() {
    if (this.there()) {
      this.leaving = false;
      this.sayRemove("", false);
    }
  }

  /**
   * "Remove it anyway": the maker read what may stay online.
   *
   * :return: A promise of the end.
   */
  async removeAnyway() {
    if (this.busy) {
      return;
    }
    await this.online.forget();
    this.view.removeHere();
  }

  /**
   * The shop was removed or another took its place: the name is offered anew.
   */
  reset() {
    if (this.there()) {
      this.typed = false;
      this.settle();
    }
  }
}
