// "Add a member by address" on the board's Members step (index.html, #add-member): the visitor
// pastes the address of a Guild Street member's own site, such as a shop moved with "Move to
// my own address" (js/shop-move.js) and hosted anywhere. This page reads that site's
// agent-manifest.json and member.json and checks them with the generator's checks
// (js/member-address.js); it then says what it found (name, roles, site address) and puts
// that member on the board: under each package they take, ticked for those they can be asked
// about (App.addedChanged()). From there they are a member like any other: the same approval,
// connector, consent path, wait, answer check, team options, Settle and Agreement.
//
// Nothing is published or listed anywhere: the member stays in this browser (js/added-members.js,
// the way the visitor's shop is kept), and nobody else sees the list. Only the visitor's own
// button reads a site. A recorded run replays only the recording's members, so the field is off
// there, with one line that says why.
import { App } from "./board.js";
import { AddedMembers } from "./added-members.js";
import { Directory } from "./directory.js";
import { MemberAddress } from "./member-address.js";
import { Packages } from "./packages.js";
import { TeamOptions } from "./team-options.js";

/**
 * The Members step's field for adding a member by address, and the list of those added.
 */
export class AddMember {
  /**
   * The page's one view, once started.
   */
  static view = null;

  /**
   * What the step says, besides MemberAddress's reasons.
   */
  static WORDS = {
    recorded: "Off in the recorded run: it replays only the recording's members.",
    error: "The site could not be read",
  };

  /**
   * Make the view.
   *
   * :param page: The board (App.page).
   * :param store: Where the added members are kept (AddedMembers).
   * :param options: {pageUrl, fetch}: this page's address, and a fetch for tests.
   */
  constructor(page, store, options = {}) {
    this.page = page;
    this.store = store;
    this.pageUrl = options.pageUrl || "";
    this.fetch = options.fetch || null;
    this.section = document.querySelector("#add-member");
    this.form = document.querySelector("#add-member-form");
    this.field = document.querySelector("#add-member-address");
    this.button = document.querySelector("#add-member-button");
    this.message = document.querySelector("#add-member-message");
    this.recordedNote = document.querySelector("#add-member-recorded");
    this.list = document.querySelector("#added-list");
    // True while a site is being read: the button then reads nothing more.
    this.reading = false;
    // The latest add's promise, so a test can wait for it.
    this.finished = null;
    // The list as last drawn, so it is rebuilt only when it changes (a rebuild would drop the
    // focus from a Remove button).
    this.listKey = null;
  }

  /**
   * Put the kept members on the board, connect the form and follow the board.
   */
  start() {
    Directory.setAdded(this.store.entries());
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.finished = this.add(this.field.value);
    });
    this.follow = () => this.render();
    this.page.listen(this.follow);
    if (Directory.added.length) {
      this.page.addedChanged();
    }
    this.render();
  }

  /**
   * Stop following the board (a test's view, once done).
   */
  stop() {
    this.page.listeners = this.page.listeners.filter((handler) => handler !== this.follow);
  }

  /**
   * Show the step as the board is: only once members were found; off in a recorded run, with
   * the reason; and the members added, each with Remove.
   */
  render() {
    const recorded = Boolean(this.page.replay);
    // In a recorded run there is nothing to do here but take off a member added before it.
    this.section.hidden = this.page.candidates.length === 0 || (recorded && Directory.added.length === 0);
    this.field.disabled = recorded;
    this.button.disabled = recorded;
    if (recorded) {
      this.field.setAttribute("disabled", "");
      this.button.setAttribute("disabled", "");
      this.field.setAttribute("aria-describedby", "add-member-recorded");
    } else {
      this.field.removeAttribute("disabled");
      this.button.removeAttribute("disabled");
      this.field.setAttribute("aria-describedby", "add-member-note");
    }
    this.recordedNote.hidden = !recorded;
    this.recordedNote.textContent = recorded ? AddMember.WORDS.recorded : "";
    const key = JSON.stringify(Directory.added.map((member) => [member.siteUrl, member.name]));
    if (key === this.listKey) {
      return;
    }
    this.listKey = key;
    const items = [];
    for (const member of Directory.added) {
      const address = Directory.addressText(member.siteUrl);
      const item = App.element("li", undefined, "added-item");
      const who = App.element("p", undefined, "added-who");
      who.append(App.element("strong", member.name, "member-name"), " ", App.element("span", member.roles.join(" · "), "member-roles"));
      const site = App.element("a", address, "site-address");
      site.setAttribute("href", member.siteUrl);
      site.setAttribute("rel", "noopener noreferrer");
      const remove = App.button("Remove", `Remove ${member.name} (${address})`, () => this.remove(member.siteUrl));
      // D4 (pre-deploy QA 12/17): a link-like button, in the sheet's ink on this parchment
      // (board-world.css lists #add-member with the other sheets; it had the cream meant for oak)
      remove.className = "step-back";
      item.append(who, site, remove);
      items.push(item);
    }
    this.list.replaceChildren(...items);
    this.list.hidden = items.length === 0;
  }

  /**
   * Say one thing under the field, read out politely.
   *
   * :param text: The text, or "".
   * :param kind: The failure's kind, or "" for a plain line.
   */
  show(text, kind = "") {
    this.message.textContent = text;
    if (kind) {
      this.message.setAttribute("data-kind", kind);
    } else {
      this.message.removeAttribute("data-kind");
    }
    // N2 (pre-deploy QA 12/17): the field is marked invalid for a failure only, of any kind (the
    // address as typed added no one: it is the thing to change), never for "Reading…", "Found…"
    // or "Removed…". The line's colour follows data-kind (board-world.css): the error colour for
    // a failure, the sheet's ink otherwise.
    if (kind) {
      this.field.setAttribute("aria-invalid", "true");
    } else {
      this.field.removeAttribute("aria-invalid");
    }
  }

  /**
   * Read a site by its address and, when it is a Guild Street member's, add them: keep them in
   * this browser, put them on the board and tick them. Never throws.
   *
   * :param text: The address as typed.
   * :return: A promise of MemberAddress.read()'s result, with ticked (the kinds the member is
   *   ticked for) when added; or null when nothing was read (a read already running, or a
   *   recorded run).
   */
  async add(text) {
    if (this.reading || this.page.replay) {
      return null;
    }
    const address = MemberAddress.normalize(text, this.pageUrl);
    if (!address.ok) {
      this.show(address.reason, address.kind);
      return address;
    }
    this.reading = true;
    // aria-disabled, never disabled: a disabled button would drop the keyboard focus.
    this.button.setAttribute("aria-disabled", "true");
    this.section.setAttribute("aria-busy", "true");
    this.show(`Reading ${Directory.addressText(address.site)}…`);
    let result;
    try {
      result = await MemberAddress.read(text, {pageUrl: this.pageUrl, ...(this.fetch ? {fetch: this.fetch} : {})});
    } catch (error) {
      result = MemberAddress.failure("unreachable", `${AddMember.WORDS.error}: ${String((error && error.message) || error).slice(0, 200)}`);
    } finally {
      this.reading = false;
      this.button.removeAttribute("aria-disabled");
      this.section.removeAttribute("aria-busy");
    }
    if (result.ok && this.page.replay) {
      // A recorded run started while the site was read.
      result = MemberAddress.failure("address", AddMember.WORDS.recorded);
    }
    if (result.ok && !this.store.add(result)) {
      // Added meanwhile, or the list filled up: say which, as a read would.
      result = MemberAddress.siteTaken(result.site) || MemberAddress.handleTaken(result.data)
        || MemberAddress.failure("full", `You can add up to ${Directory.MAX_ADDED} members by address. Remove one first.`);
    }
    if (!result.ok) {
      this.show(result.reason, result.kind);
      return result;
    }
    Directory.setAdded(this.store.entries());
    const ticked = this.page.addedChanged(result.data.handle);
    this.field.value = "";
    this.show(AddMember.foundText(result, ticked, this.page));
    this.render();
    return {...result, ticked: ticked};
  }

  /**
   * Remove a member added by address: from this browser and from the board, with their ticks.
   * Answers they already gave stay on the board, as given.
   *
   * :param site: Their site's address.
   * :return: True when they were removed.
   */
  remove(site) {
    const member = Directory.added.find((entry) => entry.siteUrl === site);
    if (!member || !this.store.remove(site)) {
      return false;
    }
    Directory.setAdded(this.store.entries());
    this.page.addedChanged();
    const asked = this.page.round !== null && this.page.round.members.some((entry) => entry.handle === member.handle);
    this.show(asked
      ? `Removed ${member.name} from your list. The answer they gave stays on the board.`
      : `Removed ${member.name} from your list.`);
    this.render();
    this.field.focus();
    return true;
  }

  /**
   * Say what was found and what the board did with it: the member's name, roles and site
   * address (where the typed address led, when it moved), then which packages they are
   * ticked for, or why none.
   *
   * :param result: MemberAddress.read()'s result.
   * :param ticked: The kinds they are ticked for.
   * :param page: The board.
   * :return: The sentence.
   */
  static foundText(result, ticked, page) {
    const also = MemberAddress.alsoTakes(result.data);
    const text = AddMember.tickedText(result, ticked, page);
    return also ? `${text} They also take ${also}: this board has no such work, so ask about it on their own page.` : text;
  }

  /**
   * The sentence of foundText() about the work this board has.
   *
   * :param result: MemberAddress.read()'s result.
   * :param ticked: The kinds they are ticked for.
   * :param page: The board.
   * :return: The sentence.
   */
  static tickedText(result, ticked, page) {
    const data = result.data;
    let text = `Found ${data.name} (${data.roles.join(" · ")}) at ${Directory.addressText(result.site)}.`;
    if (result.moved) {
      text += ` ${Directory.addressText(result.typed)} sends visitors there.`;
    }
    if (ticked.length) {
      return `${text} Ticked for ${TeamOptions.listText(ticked.map((kind) => page.packageOf(kind).label))}.`;
    }
    const own = data.packages.map((item) => item.id);
    const matching = page.packages.filter((item) => own.includes(item.kind));
    if (!matching.length) {
      const kinds = TeamOptions.listText(own.map((kind) => Packages.kind(kind).label.toLowerCase()), "or");
      return `${text} No package on this board is ${kinds} work, so they are not ticked.`;
    }
    const sized = matching.filter((item) => App.takes(data.handle, item));
    if (!sized.length) {
      return `${text} Their site does not take ${TeamOptions.listText(matching.map((item) => item.label))} at its size, so they are not ticked.`;
    }
    return `${text} Not ticked: a round asks up to ${App.MAX_ASK} members. Untick one to ask them.`;
  }
}

// Start only on the desk's page, after the board. Tests make their own view.
if (typeof document !== "undefined" && typeof location !== "undefined" && document.querySelector("#add-member") && App.page) {
  AddMember.view = new AddMember(App.page, new AddedMembers(AddedMembers.browserStores(), location.href), {pageUrl: location.href});
  AddMember.view.start();
}
