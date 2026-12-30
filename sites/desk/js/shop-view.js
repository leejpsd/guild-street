// The desk's third view, "Open a shop" (T28, part A; design/t28/README.md, sections 2, 3, 5
// and 6): body[data-view="shop"], reached by #shop in the address, like #board.
//
// The form makes the same public data file a member has (js/shop-data.js), checked by the
// generator's own rules (js/member-data.js); beside it, the shop's own page as the member
// template makes it (js/shop-preview.js), live. "Open my shop" keeps it in this browser
// (js/my-shop.js); after that the view is "Your shop": Save changes, and Remove from this
// browser with an inline confirm. Opening it publishes nothing. "Put your shop online" does, when
// its maker presses it: js/online-panel.js, which this view asks to follow its state.
//
// Not built in part A (see the desk README, "Open a shop"): "Draft from my intro" (cut first,
// as docs/11 4-3 allows), the lot on the street and its house (part B), and the shop on the
// board with "Put your shop on a job" (part C). The hooks they use:
// - MyShop.page.events: "open", "save", "remove", "change" (js/my-shop.js);
// - MyShop.page.data(): the shop's member data, or null;
// - ShopView.view.showJob(onClick): shows "Put your shop on a job" once a shop is open;
// - ShopView.view.focusTitle(): after FrontDoor.show("shop", true), for the lot's way in.
// Part D adds "Move to my own address" under the shop's actions once a shop is open: it
// downloads the shop as a zip of a complete member site (js/shop-move.js). The download uploads
// nothing.
// Page code only: js/front-door.js starts it.
import { App } from "./board.js";
import { Directory } from "./directory.js";
import { MemberRules } from "./member-rules.js";
import { MyShop } from "./my-shop.js";
import { OnlinePanel } from "./online-panel.js";
import { OnlineShop } from "./online-shop.js";
import { ShopData } from "./shop-data.js";
import { ShopMove } from "./shop-move.js";
import { ShopPreview } from "./shop-preview.js";

/**
 * The shop view: its form, its checks, its preview and its states.
 */
export class ShopView {
  /**
   * The page's view, once started.
   */
  static view = null;

  /**
   * How long typing waits before the preview and the summary follow, in milliseconds.
   */
  static DELAY = 120;

  /**
   * The view's words that change with its state (README section 5).
   */
  static WORDS = {
    here: "It opens in this browser, for you alone. You can put it online after.",
    open: "Open in this browser since {since}.",
    alone: "For you alone, until you put it online.",
    openOnline: "Open since {since}.",
    online: "Anyone with its address can open it.",
    maybe: "It may be online too.",
    keep: "Kept in this browser's storage. Clearing your browsing data removes it.",
    keepOnline: "Kept in this browser's storage. Clearing your browsing data removes it, and then you can't change your page online or take it offline.",
    session: "This browser won't keep it: its storage is off. Your shop lasts until you close this tab.",
    memory: "This browser won't keep it: its storage is off. Your shop lasts until you leave or reload this page.",
    opened: "Your shop is open in this browser.",
    saved: "Your page and your agent use it from now on.",
    removed: "Your shop is removed from this browser.",
  };

  /**
   * Start the page's view, once.
   *
   * :return: The view.
   */
  static start() {
    if (!ShopView.view) {
      const browser = {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        languages: typeof navigator !== "undefined" ? [...(navigator.languages || [navigator.language])] : [],
      };
      ShopView.view = new ShopView(document, MyShop.start(), browser, OnlineShop.start());
      ShopView.view.mount();
    }
    return ShopView.view;
  }

  /**
   * Keep the page, the store and what the browser says.
   *
   * :param doc: The page's document.
   * :param shop: The store (MyShop).
   * :param browser: {timeZone, languages}.
   * :param online: What is known of the page others can open (OnlineShop); one that keeps
   *   nothing by default.
   */
  constructor(doc, shop, browser, online = new OnlineShop()) {
    this.doc = doc;
    this.shop = shop;
    this.browser = browser;
    this.shown = false;
    this.tried = false;
    this.dirty = false;
    this.moving = false;
    this.timer = 0;
    this.frameReady = false;
    this.auto = {roles: "", skills: "", languages: "", from: ""};
    this.taken = Directory.MEMBERS.map((member) => member.handle);
    this.tail = ShopData.newTail();
    this.el = {};
    for (const id of ["shop-view", "desk", "shop-form", "shop-title", "shop-lede", "shop-here", "shop-nostore", "form-problems",
      "problems-title", "problems-list", "shop-name", "shop-headline", "work-rows", "add-work", "shop-rate", "shop-rate-shown", "shop-week",
      "rule-rows", "add-rule", "shown-rows", "add-shown", "filled-in", "filled-sum", "f-from", "f-from-from", "f-location",
      "f-zone", "f-zone-from", "f-languages", "f-languages-from", "f-roles", "f-roles-from", "f-skills", "f-skills-from", "f-rush-none",
      "f-rush-add", "f-rush-fields", "f-rush-pct", "f-rush-days", "f-rush-remove", "f-min", "f-min-unit", "shop-job", "shop-cant",
      "shop-submit", "shop-status", "shop-keep", "shop-remove", "remove-button", "shop-confirm", "remove-yes",
      "remove-no", "shop-preview-box", "shop-preview-frame", "shop-move", "move-facts", "move-change", "move-button", "move-status"]) {
      this.el[id] = doc.getElementById(id);
    }
    this.days = [...doc.querySelectorAll("#f-days button")];
    this.panel = new OnlinePanel(this, online);
  }

  /**
   * Fill the form (the open shop, or the defaults), connect it, and show the right state.
   */
  mount() {
    const record = this.shop.record();
    this.timezone = record ? record.data.timezone : ShopData.defaults(this.browser).timezone;
    this.fill(record ? ShopData.formFrom(record.data) : ShopData.defaults(this.browser));
    const form = this.el["shop-form"];
    form.addEventListener("input", (event) => this.onEdit(event));
    form.addEventListener("change", (event) => this.onEdit(event));
    form.addEventListener("submit", (event) => this.onSubmit(event));
    // A number that can't be read as written says so once its field is left, not while typing.
    form.addEventListener("focusout", () => this.later());
    for (const button of this.days) {
      button.addEventListener("click", () => {
        button.setAttribute("aria-pressed", button.getAttribute("aria-pressed") === "true" ? "false" : "true");
        this.onEdit({target: button});
      });
    }
    this.el["add-work"].addEventListener("click", () => {
      const row = this.addWork({kind: "", small: "", standard: "", large: ""});
      row.querySelector("select").focus();
      this.onEdit({target: row});
    });
    this.el["add-rule"].addEventListener("click", () => {
      const row = this.addRule("");
      row.querySelector("textarea").focus();
      this.onEdit({target: row});
    });
    this.el["add-shown"].addEventListener("click", () => {
      const row = this.addShown({title: "", url: ""});
      row.querySelector("input").focus();
      this.onEdit({target: row});
    });
    this.el["f-rush-add"].addEventListener("click", () => {
      this.setRush(true, "", "");
      this.el["f-rush-pct"].focus();
      this.onEdit({target: this.el["f-rush-add"]});
    });
    this.el["f-rush-remove"].addEventListener("click", () => {
      this.setRush(false, "", "");
      this.el["f-rush-add"].focus();
      this.onEdit({target: this.el["f-rush-remove"]});
    });
    this.el["problems-list"].addEventListener("click", (event) => {
      const link = event.target.closest("a");
      if (link) {
        event.preventDefault();
        this.focusField(link.getAttribute("href").slice(1));
      }
    });
    this.el["remove-button"].addEventListener("click", () => this.setConfirm(this.el["shop-confirm"].hidden));
    this.el["remove-no"].addEventListener("click", () => {
      this.setConfirm(false);
      this.el["remove-button"].focus();
    });
    this.el["remove-yes"].addEventListener("click", () => this.onRemove());
    if (this.el["move-button"]) {
      this.el["move-button"].addEventListener("click", () => this.onMove());
      this.el["move-change"].addEventListener("click", () => this.changeFacts());
    }
    this.panel.mount();
    this.shop.events.addEventListener("change", (event) => this.onShopChange(event.detail));
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => this.fitFrame()).observe(this.el["shop-preview-frame"]);
    }
    App.castExtra = () => this.castEntry();
    this.renderState();
    this.render();
  }

  /**
   * Show or hide the view (js/front-door.js calls it when the view changes). The board's
   * <main> is hidden while it shows, so the page has one main at a time.
   *
   * :param on: True when the shop view shows.
   */
  setShown(on) {
    this.shown = on;
    this.el["shop-view"].hidden = !on;
    if (this.el.desk) {
      this.el.desk.hidden = on;
    }
    this.doc.title = on ? `Guild Street: ${this.shop.record() ? "Your shop" : "Open a shop"}` : "Guild Street";
    this.renderCast();
    if (on) {
      this.render();
    }
  }

  /**
   * Put focus on the view's title, for a way in that should announce it (the lot, part B).
   */
  focusTitle() {
    this.el["shop-title"].focus({preventScroll: true});
  }

  /**
   * Offer "Put your shop on a job" once a shop is open (part C writes the job on the street's sheet).
   *
   * :param onClick: What the button does.
   */
  showJob(onClick) {
    this.jobHandler = onClick;
    if (!this.jobWired) {
      this.jobWired = true;
      this.el["shop-job"].addEventListener("click", () => this.jobHandler && this.jobHandler());
    }
    this.renderState();
  }

  /**
   * Say, in place of "Put your shop on a job", that this browser can't run the shop's agent
   * (T28 fix D3: no service worker; js/shop-host.js, unhostable).
   *
   * :param cant: True when this browser can't run it, or the board has no work of its kinds.
   * :param words: The sentence that says which, or "" to leave it.
   */
  showCant(cant, words = "") {
    this.cant = Boolean(cant);
    if (words && this.el["shop-cant"]) {
      this.el["shop-cant"].textContent = words;
    }
    this.renderState();
  }

  /**
   * The cast's last building while the view shows: the lot with the pale preview of your
   * house, or your house once the shop is open (README 4.9).
   *
   * :return: {label, entries}, or null when the view is not shown.
   */
  castEntry() {
    if (!this.shown) {
      return null;
    }
    const open = Boolean(this.shop.record());
    return {
      label: open ? "The street, and your shop in this browser" : "The street, and your lot",
      entries: [{handle: open ? "yours" : "lot", name: "Your shop", house: open ? "yours" : "lot", state: null, word: open ? "in this browser" : "not open yet", here: true}],
    };
  }

  /**
   * Draw the cast again, with or without the lot.
   */
  renderCast() {
    if (App.page) {
      App.page.renderCast(App.page.currentStep());
    }
  }

  // ------------------------------------------------------------------ the form

  /**
   * Put a form's values in the fields.
   *
   * :param form: The form, from ShopData.defaults() or ShopData.formFrom().
   */
  fill(form) {
    this.el["shop-name"].value = form.name;
    this.el["shop-headline"].value = form.headline;
    this.el["work-rows"].replaceChildren();
    for (const work of form.works.length ? form.works : [{kind: "", small: "", standard: "", large: ""}]) {
      this.addWork(work);
    }
    this.el["shop-rate"].value = form.rate;
    this.el["shop-week"].value = form.weeklyHours;
    this.el["rule-rows"].replaceChildren();
    for (const rule of form.rules.length ? form.rules : [""]) {
      this.addRule(rule);
    }
    this.el["shown-rows"].replaceChildren();
    for (const item of form.shown) {
      this.addShown(item);
    }
    this.el["f-from"].value = form.availableFrom;
    for (const button of this.days) {
      button.setAttribute("aria-pressed", form.workDays.includes(button.dataset.day) ? "true" : "false");
    }
    this.el["f-location"].value = form.location;
    this.showZones();
    this.el["f-languages"].value = form.languages;
    this.el["f-roles"].value = form.roles;
    this.el["f-skills"].value = form.skills;
    this.setRush(form.rush, form.rushPct, form.rushDays);
    this.el["f-min"].value = form.minHours;
    // What code fills in, so a field keeps following it until the visitor writes their own.
    const defaults = ShopData.defaults(this.browser);
    const kinds = ShopData.kindsOf(form);
    this.auto = {
      roles: ShopData.rolesFor(kinds),
      skills: ShopData.skillsFor(kinds),
      languages: defaults.languages,
      from: MemberRules.today(this.timezone),
    };
    if (!form.roles) {
      this.el["f-roles"].value = this.auto.roles;
    }
    if (!form.skills) {
      this.el["f-skills"].value = this.auto.skills;
    }
    this.renumber();
    this.dirty = false;
  }

  /**
   * Read the fields into the form's shape (js/shop-data.js).
   *
   * :return: The form.
   */
  readForm() {
    const works = [...this.el["work-rows"].children].map((row) => ({
      kind: row.querySelector("select").value,
      small: row.querySelector('[data-size="small"]').value,
      standard: row.querySelector('[data-size="standard"]').value,
      large: row.querySelector('[data-size="large"]').value,
    }));
    return {
      name: this.el["shop-name"].value,
      headline: this.el["shop-headline"].value,
      works: works,
      rate: this.el["shop-rate"].value,
      weeklyHours: this.el["shop-week"].value,
      rules: [...this.el["rule-rows"].querySelectorAll("textarea")].map((box) => box.value),
      shown: [...this.el["shown-rows"].children].map((row) => {
        const [title, url] = row.querySelectorAll("input");
        return {title: title.value, url: url.value};
      }),
      availableFrom: this.el["f-from"].value,
      workDays: this.days.filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.dataset.day),
      location: this.el["f-location"].value,
      timezone: this.timezone,
      languages: this.el["f-languages"].value,
      roles: this.el["f-roles"].value,
      skills: this.el["f-skills"].value,
      rush: !this.el["f-rush-fields"].hidden,
      rushPct: this.el["f-rush-pct"].value,
      rushDays: this.el["f-rush-days"].value,
      minHours: this.el["f-min"].value,
    };
  }

  /**
   * Fill the list of time zones, with this.timezone chosen.
   */
  showZones() {
    const select = this.el["f-zone"];
    select.replaceChildren(...ShopData.zones([this.browser.timeZone, this.timezone]).map((zone) => this.make("option", {value: zone}, zone.replaceAll("_", " "))));
    select.value = this.timezone;
  }

  /**
   * Take another time zone. "Available from" follows to today there while it is still the
   * today code filled in.
   *
   * :param zone: The time zone.
   */
  setZone(zone) {
    const following = this.el["f-from"].value === this.auto.from;
    this.timezone = zone;
    this.auto.from = MemberRules.today(zone);
    if (following) {
      this.el["f-from"].value = this.auto.from;
    }
  }

  /**
   * "Change these", above the download: open "Filled in for you" at its first field.
   */
  changeFacts() {
    this.focusField("f-from");
  }

  /**
   * The shop's handle: the open shop's, or one made from the name with an ending of its own.
   *
   * :param form: The form.
   * :return: The handle.
   */
  handle(form) {
    const record = this.shop.record();
    return record ? record.data.handle : ShopData.handleFrom(form.name, this.taken, this.tail);
  }

  /**
   * Make an element.
   *
   * :param tag: The tag.
   * :param attributes: Its attributes.
   * :param text: Its text, if any.
   * :return: The element.
   */
  make(tag, attributes = {}, text = "") {
    const element = this.doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    if (text) {
      element.textContent = text;
    }
    return element;
  }

  /**
   * Add a row for a kind of work: the kind, and the visitor's hours for each size, each
   * with Guild Street's typical range under it.
   *
   * :param work: {kind, small, standard, large}.
   * :return: The row.
   */
  addWork(work) {
    const row = this.make("li", {class: "work-row"});
    const pick = this.make("div", {class: "kind-pick"});
    const label = this.make("label", {class: "visually-hidden"}, "Kind of work");
    const select = this.make("select", {class: "work-kind"});
    select.append(new Option("Choose a kind of work", ""));
    for (const kind of ShopData.KINDS) {
      select.append(new Option(kind.label, kind.id));
    }
    select.value = work.kind;
    pick.append(label, select);
    const hours = this.make("div", {class: "hours-pick"});
    const group = this.make("p", {class: "group-label"}, "Your hours for each size");
    const sizes = this.make("ul", {class: "size-hours", role: "group"});
    for (const size of MemberRules.SIZES) {
      const item = this.make("li", {role: "none"});   // the group's parts, not a list's (p52)
      const sizeLabel = this.make("label", {}, MemberRules.sizeLabel(size));
      const input = this.make("input", {"inputmode": "numeric", "autocomplete": "off", "maxlength": "20", "data-size": size});
      input.value = work[size];
      item.append(sizeLabel, input, this.make("span", {class: "typical"}));
      sizes.append(item);
    }
    hours.append(group, sizes);
    const fields = this.make("div", {class: "kind-row"});
    fields.append(pick, hours);
    row.append(fields, this.make("p", {class: "field-message"}));
    const remove = this.make("button", {type: "button", class: "add-more row-remove"}, "Remove this kind of work");
    remove.addEventListener("click", () => {
      row.remove();
      this.renumber();
      this.el["add-work"].focus();
      this.onEdit({target: this.el["add-work"]});
    });
    row.append(remove);
    select.addEventListener("change", () => this.typical(row));
    this.el["work-rows"].append(row);
    this.typical(row);
    this.renumber();
    return row;
  }

  /**
   * Add a box for a working rule.
   *
   * :param text: The rule.
   * :return: The row.
   */
  addRule(text) {
    const row = this.make("div", {class: "rule-row"});
    const label = this.make("label");
    const box = this.make("textarea", {rows: "2", maxlength: "1000"});
    box.value = text;
    row.append(label, box, this.make("p", {class: "field-message"}));
    const remove = this.make("button", {type: "button", class: "add-more row-remove"}, "Remove this rule");
    remove.addEventListener("click", () => {
      row.remove();
      this.renumber();
      this.el["add-rule"].focus();
      this.onEdit({target: this.el["add-rule"]});
    });
    row.append(remove);
    this.el["rule-rows"].append(row);
    this.renumber();
    return row;
  }

  /**
   * Add a row for a piece of work the person has done: its title, and a link when it has one.
   *
   * :param item: {title, url}.
   * :return: The row.
   */
  addShown(item) {
    const row = this.make("div", {class: "rule-row shown-row"});
    const title = this.make("input", {autocomplete: "off", maxlength: "1000"});
    title.value = item.title;
    const url = this.make("input", {autocomplete: "off", inputmode: "url", spellcheck: "false", placeholder: "https://"});
    url.value = item.url;
    const link = this.make("label");
    link.append("Link ", this.make("span", {class: "optional"}, "(optional)"));
    row.append(this.make("label"), title, link, url, this.make("p", {class: "field-message"}));
    const remove = this.make("button", {type: "button", class: "add-more row-remove"}, "Remove this work");
    remove.addEventListener("click", () => {
      row.remove();
      this.renumber();
      this.el["add-shown"].focus();
      this.onEdit({target: this.el["add-shown"]});
    });
    row.append(remove);
    this.el["shown-rows"].append(row);
    this.renumber();
    return row;
  }

  /**
   * Give the rows their ids and labels after a row is added or removed, so each problem
   * finds its field: work-0-kind, work-0-small, work-0-msg, rule-0, rule-0-msg, shown-0-title,
   * shown-0-url, shown-0-msg. The first kind of work and the first rule cannot be removed. Kinds chosen in one row are not offered in another.
   */
  renumber() {
    const works = [...this.el["work-rows"].children];
    const chosen = works.map((row) => row.querySelector("select").value);
    works.forEach((row, index) => {
      const id = `work-${index}`;
      const select = row.querySelector("select");
      select.id = `${id}-kind`;
      select.setAttribute("aria-describedby", `${id}-msg`);
      const label = row.querySelector(".kind-pick label");
      label.htmlFor = select.id;
      label.textContent = index === 0 ? "Kind of work" : `Kind of work ${index + 1}`;
      row.querySelector(".group-label").id = `${id}-hours-label`;
      row.querySelector(".size-hours").setAttribute("aria-labelledby", `${id}-hours-label`);
      for (const input of row.querySelectorAll("input[data-size]")) {
        const size = input.dataset.size;
        input.id = `${id}-${size}`;
        input.previousElementSibling.htmlFor = input.id;
        input.nextElementSibling.id = `${id}-${size}-typical`;
        input.setAttribute("aria-describedby", `${id}-${size}-typical ${id}-msg`);
      }
      row.querySelector(".field-message").id = `${id}-msg`;
      row.querySelector(".row-remove").hidden = index === 0;
      for (const option of select.options) {
        option.disabled = option.value !== "" && option.value !== select.value && chosen.includes(option.value);
      }
    });
    this.el["add-work"].hidden = works.length >= ShopData.KINDS.length;
    const rules = [...this.el["rule-rows"].children];
    rules.forEach((row, index) => {
      const box = row.querySelector("textarea");
      box.id = `rule-${index}`;
      box.setAttribute("aria-describedby", `rule-note rule-${index}-msg`);
      const label = row.querySelector("label");
      label.htmlFor = box.id;
      label.replaceChildren(index === 0 ? "A working rule " : "Another working rule ", this.make("span", {class: "optional"}, "(optional)"));
      row.querySelector(".field-message").id = `rule-${index}-msg`;
      row.querySelector(".row-remove").hidden = index === 0;
    });
    this.el["add-rule"].hidden = rules.length >= ShopData.MAX_RULES;
    const shown = [...this.el["shown-rows"].children];
    shown.forEach((row, index) => {
      const labels = row.querySelectorAll("label");
      labels[0].textContent = index === 0 ? "Title" : `Title ${index + 1}`;
      [...row.querySelectorAll("input")].forEach((input, at) => {
        input.id = `shown-${index}-${at === 0 ? "title" : "url"}`;
        input.setAttribute("aria-describedby", `shown-${index}-msg`);
        labels[at].htmlFor = input.id;
      });
      row.querySelector(".field-message").id = `shown-${index}-msg`;
    });
    this.el["add-shown"].textContent = shown.length ? "Add another" : "Add work you have done";
    this.el["add-shown"].hidden = shown.length >= ShopData.MAX_SHOWN;
  }

  /**
   * Show Guild Street's typical range under each size for the row's kind of work.
   *
   * :param row: The row.
   */
  typical(row) {
    const kind = row.querySelector("select").value;
    for (const input of row.querySelectorAll("input[data-size]")) {
      input.nextElementSibling.textContent = ShopData.typical(kind, input.dataset.size);
    }
  }

  /**
   * Open or close the rush fee's two fields.
   *
   * :param on: True to show them.
   * :param pct: The percent, as typed.
   * :param days: The days, as typed.
   */
  setRush(on, pct, days) {
    this.el["f-rush-none"].hidden = on;
    this.el["f-rush-fields"].hidden = !on;
    this.el["f-rush-pct"].value = pct;
    this.el["f-rush-days"].value = days;
  }

  /**
   * Open or close the inline confirm under "Remove from this browser".
   *
   * :param open: True to open it.
   */
  setConfirm(open) {
    this.el["shop-confirm"].hidden = !open;
    this.el["remove-button"].setAttribute("aria-expanded", String(open));
    if (!open) {
      this.panel.staying();
    }
  }

  /**
   * Move focus to a problem's field, opening "Filled in for you" when it is there.
   *
   * :param id: The field's id.
   */
  focusField(id) {
    const field = this.doc.getElementById(id);
    if (!field) {
      return;
    }
    if (this.el["filled-in"].contains(field)) {
      this.el["filled-in"].open = true;
    }
    field.focus({preventScroll: true});
    field.scrollIntoView({block: "center"});
  }

  // ------------------------------------------------------------------ what happens

  /**
   * The visitor changed something: the roles and skills follow the kinds of work until
   * the visitor writes their own; a status from before goes; the preview follows.
   *
   * :param event: The input or change event, or {target}.
   */
  onEdit(event) {
    const target = event.target;
    // The address the shop goes online at is not one of the shop's own fields.
    if (target && target.id === "online-name") {
      return;
    }
    if (target && target.classList && target.classList.contains("work-kind")) {
      this.renumber();
      const kinds = ShopData.kindsOf(this.readForm());
      for (const field of ["roles", "skills"]) {
        const box = this.el[`f-${field}`];
        const next = field === "roles" ? ShopData.rolesFor(kinds) : ShopData.skillsFor(kinds);
        if (box.value === this.auto[field]) {
          box.value = next;
        }
        this.auto[field] = next;
      }
    }
    if (target && target === this.el["f-zone"]) {
      this.setZone(target.value);
    }
    this.dirty = true;
    this.el["shop-status"].textContent = "";
    this.later();
  }

  /**
   * Draw what follows the form shortly, once however often it is asked.
   */
  later() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.render(), ShopView.DELAY);
  }

  /**
   * "Open my shop" or "Save changes": check the whole form, show every problem at once,
   * or keep the shop. With the shop online, saving updates the page others open as well.
   *
   * :param event: The submit event.
   */
  onSubmit(event) {
    event.preventDefault();
    const opening = !this.shop.record();
    if (!this.keep()) {
      return;
    }
    if (opening) {
      this.el["shop-status"].textContent = ShopView.WORDS.opened;
      this.el["shop-title"].focus({preventScroll: true});
      this.el["shop-title"].scrollIntoView({block: "nearest"});
      return;
    }
    const saved = () => this.el["shop-status"].replaceChildren(this.make("span", {class: "shop-saved"}, "Saved."), ` ${ShopView.WORDS.saved}`);
    if (!this.panel.online.record()) {
      saved();
      return;
    }
    this.panel.saved().then((text) => {
      // Taken offline while this waited: then it is saved here, as any shop. Removed: nothing is.
      if (text === null && this.shop.record()) {
        saved();
      }
    });
  }

  /**
   * Check the whole form, and show every problem at once.
   *
   * :return: The member data, or null when there is a problem in it.
   */
  checked() {
    const form = this.readForm();
    const {data, problems} = ShopData.check(form, this.handle(form));
    this.tried = problems.length > 0;
    this.showProblems(problems, true);
    return problems.length ? null : data;
  }

  /**
   * Check the whole form, and show every problem at once or keep the shop in this browser.
   *
   * :return: True when it is kept.
   */
  keep() {
    const data = this.checked();
    if (data === null) {
      return false;
    }
    try {
      if (this.shop.record()) {
        this.shop.save(data);
      } else {
        this.shop.open(data);
      }
    } catch (error) {
      this.el["shop-status"].textContent = error.message;
      return false;
    }
    this.dirty = false;
    this.renderState();
    this.render();
    return true;
  }

  /**
   * "Remove my shop": remove it from this browser, and start the form again. A shop that is, or
   * may be, online is taken offline first; while that fails it stays here too, because its maker
   * can take it down only from here, and the panel says why and what "Remove it anyway" leaves.
   *
   * :return: A promise of the end when it may be online, else nothing.
   */
  onRemove() {
    const going = this.panel.removing();
    if (going === null) {
      this.removeHere();
      return undefined;
    }
    return going.then((gone) => (gone ? this.removeHere() : this.renderState()));
  }

  /**
   * Remove the shop from this browser: its page is not online, or its maker let it go.
   */
  removeHere() {
    this.panel.reset();
    this.shop.remove();
    this.tail = ShopData.newTail();
    this.setConfirm(false);
    this.reset();
    this.el["shop-status"].textContent = ShopView.WORDS.removed;
    this.el["shop-title"].focus({preventScroll: true});
    this.el["shop-title"].scrollIntoView({block: "nearest"});
  }

  /**
   * Empty the form: the defaults again, no problems shown.
   */
  reset() {
    this.timezone = ShopData.defaults(this.browser).timezone;
    this.fill(ShopData.defaults(this.browser));
    this.tried = false;
    this.showProblems([], false);
    this.renderState();
    this.render();
  }

  /**
   * The store changed. From another tab: show the shop as it is now, unless the visitor is
   * in the middle of changing it here.
   *
   * :param detail: The event's detail (js/my-shop.js).
   */
  onShopChange(detail) {
    this.renderCast();
    if (detail.source !== "other-tab") {
      return;
    }
    if (!this.dirty) {
      if (detail.data) {
        this.timezone = detail.data.timezone;
        this.fill(ShopData.formFrom(detail.data));
      } else {
        this.timezone = ShopData.defaults(this.browser).timezone;
        this.fill(ShopData.defaults(this.browser));
      }
    }
    this.panel.elsewhereChanged();
    this.renderState();
    this.render();
  }

  // ------------------------------------------------------------------ drawing

  /**
   * Show the problems: the box at the top, focused when asked, each a link to its field;
   * the same message under each field, which is marked aria-invalid. An empty list clears
   * them.
   *
   * :param problems: From ShopData.check().
   * :param focus: True to move focus to the box.
   */
  showProblems(problems, focus) {
    this.markFields(problems);
    const items = [];
    for (const problem of problems) {
      const item = this.make("li");
      item.append(this.make("a", {href: `#${problem.id}`}, problem.text));
      items.push(item);
    }
    this.el["problems-title"].textContent = problems.length === 1 ? "1 thing to fix" : `${problems.length} things to fix`;
    this.el["problems-list"].replaceChildren(...items);
    this.el["form-problems"].hidden = problems.length === 0;
    if (problems.length && focus) {
      this.el["form-problems"].focus({preventScroll: true});
      this.el["form-problems"].scrollIntoView({block: "nearest"});
    }
  }

  /**
   * Put each problem's message under its field, which is marked aria-invalid, and take away
   * every other.
   *
   * :param problems: A list of {id, msg, text}.
   */
  markFields(problems) {
    const form = this.el["shop-form"];
    for (const field of form.querySelectorAll("[aria-invalid]")) {
      // The address the shop goes online at says its own problems (js/online-panel.js).
      if (field.id !== "online-name") {
        field.removeAttribute("aria-invalid");
      }
    }
    for (const message of form.querySelectorAll(".field-message")) {
      message.textContent = "";
    }
    for (const problem of problems) {
      const message = this.doc.getElementById(problem.msg);
      if (message) {
        message.textContent = problem.text;
      }
      const field = this.doc.getElementById(problem.id);
      if (field && field.tagName !== "BUTTON") {
        field.setAttribute("aria-invalid", "true");
      }
      if (field && this.el["filled-in"].contains(field)) {
        this.el["filled-in"].open = true;
      }
    }
  }

  /**
   * Say whether this browser can make the shop's files and hand them over as a download
   * (T28 part D): a hash for the runtime check, and Blob addresses.
   *
   * :return: True when it can.
   */
  static canDownload() {
    return Boolean(globalThis.crypto && globalThis.crypto.subtle && typeof Blob === "function"
      && typeof URL !== "undefined" && typeof URL.createObjectURL === "function");
  }

  /**
   * "Move to my own address": make the shop's files here and download them as one zip
   * (js/shop-move.js). A plain reason under the button when they can't be made; nothing is
   * logged, nothing is uploaded.
   *
   * :return: A promise of the end.
   */
  async onMove() {
    const data = this.shop.data();
    const button = this.el["move-button"];
    const status = this.el["move-status"];
    if (!data || this.moving) {
      return;
    }
    // The saved shop is what downloads; edits not saved yet would be left out without a word.
    if (this.dirty) {
      status.textContent = ShopMove.WORDS.unsaved;
      button.focus({preventScroll: true});
      return;
    }
    // aria-disabled and a guard, not "disabled": a button that is disabled while it has the
    // focus drops it to the page, and a keyboard visitor would start again from the top.
    this.moving = true;
    button.setAttribute("aria-disabled", "true");
    status.textContent = ShopMove.WORDS.making;
    try {
      const name = await ShopMove.download(this.doc, data);
      status.textContent = ShopMove.WORDS.done.replace("{file}", () => name);
    } catch (error) {
      const reason = String((error && error.message) || error).slice(0, 300);
      status.textContent = ShopMove.WORDS.failed.replace("{reason}", () => reason);
    } finally {
      this.moving = false;
      button.removeAttribute("aria-disabled");
    }
  }

  /**
   * Show the view's state: "Open a shop" before the shop opens, "Your shop" after, and
   * where the shop is kept.
   */
  renderState() {
    const record = this.shop.record();
    const kept = this.shop.kept;
    const online = Boolean(record && this.panel.online.record());
    const maybe = Boolean(record && !online && this.panel.online.waiting());
    const keptText = kept === "local" ? (online || maybe ? ShopView.WORDS.keepOnline : ShopView.WORDS.keep) : ShopView.WORDS[kept];
    const here = this.el["shop-here"];
    const key = this.make("span", {"class": "pine-key", "aria-hidden": "true"});
    if (record) {
      const since = ShopData.sinceText(record.openedAt, record.data.timezone, MemberRules.today(record.data.timezone));
      here.replaceChildren(key, this.make("b", {}, (online ? ShopView.WORDS.openOnline : ShopView.WORDS.open).replace("{since}", since)), ` ${online ? ShopView.WORDS.online : maybe ? ShopView.WORDS.maybe : ShopView.WORDS.alone}`);
    } else {
      here.replaceChildren(key, ShopView.WORDS.here);
    }
    this.el["shop-title"].textContent = record ? "Your shop" : "Open a shop";
    this.el["shop-lede"].hidden = Boolean(record);
    this.el["shop-nostore"].textContent = keptText;
    this.el["shop-nostore"].hidden = Boolean(record) || kept === "local";
    this.el["shop-submit"].textContent = record ? "Save changes" : "Open my shop";
    const job = Boolean(record && this.jobHandler);
    this.el["shop-job"].hidden = !job;
    this.el["shop-job"].classList.toggle("primary", job);
    if (this.el["shop-cant"]) {
      this.el["shop-cant"].hidden = !(record && !job && this.cant);
    }
    this.el["shop-submit"].classList.toggle("primary", !record || !job);
    this.el["shop-keep"].textContent = keptText;
    this.el["shop-keep"].hidden = !record;
    this.el["shop-remove"].hidden = !record;
    // T28 part D: only with a shop open, and only where this browser can make a download.
    if (this.el["shop-move"]) {
      this.el["shop-move"].hidden = !(record && ShopView.canDownload());
      // What code filled in, once more, from the shop as it is saved: that is what downloads (p48).
      this.el["move-facts"].replaceChildren(...(record ? ShopData.facts(record.data) : []).flatMap((fact) => [this.make("dt", {}, fact.label), this.make("dd", {}, fact.value)]));
      if (!record) {
        this.el["move-status"].textContent = "";
      }
    }
    this.panel.render();
    if (!record) {
      this.setConfirm(false);
    }
    if (this.shown) {
      this.doc.title = `Guild Street: ${record ? "Your shop" : "Open a shop"}`;
    }
    this.renderCast();
  }

  /**
   * Make the preview, the summary line, the rate as it will be published and the source lines
   * follow the form; after a submit with problems, the problems follow too (without moving
   * focus). Before one, only a number that can't be read as written and a text over its limit
   * say so, when their field is not the one being typed in; a text keeps saying so while it is
   * being shortened.
   */
  render() {
    clearTimeout(this.timer);
    const form = this.readForm();
    const handle = this.handle(form);
    const data = ShopData.toData(form, handle);
    const today = MemberRules.today(this.timezone);
    this.el["filled-sum"].textContent = ShopData.summary(data, today);
    this.el["f-min-unit"].textContent = data.minHours === 1 ? "hour or more" : "hours or more";
    this.auto.from = today;
    // Each source line says where a value came from while it is still code's.
    this.el["f-from-from"].hidden = form.availableFrom !== this.auto.from;
    this.el["f-zone-from"].hidden = form.timezone !== this.browser.timeZone;
    this.el["f-languages-from"].hidden = !form.languages || form.languages !== this.auto.languages;
    this.el["f-roles-from"].hidden = !form.roles || form.roles !== this.auto.roles;
    this.el["f-skills-from"].hidden = !form.skills || form.skills !== this.auto.skills;
    const rate = ShopData.rateShown(form);
    this.el["shop-rate-shown"].hidden = !rate;
    this.el["shop-rate-shown"].textContent = rate ? `On your page: ${rate}` : "";
    if (this.tried) {
      this.showProblems(ShopData.check(form, handle).problems, false);
    } else {
      const here = this.doc.activeElement ? this.doc.activeElement.id : "";
      // A text that is over its limit keeps its message, with the count, while it is shortened.
      const said = (id) => this.doc.getElementById(id)?.getAttribute("aria-invalid") === "true";
      this.markFields([
        ...ShopData.unread(form).filter((problem) => problem.id !== here),
        ...ShopData.tooLong(form).filter((problem) => problem.id !== here || said(problem.id)),
      ]);
    }
    this.preview(data, today);
  }

  /**
   * Draw the preview: the first time as the frame's document, then by replacing its body,
   * so it does not flash or lose its scroll. The frame is sandboxed with no scripts; it
   * shares this page's origin only so the page can size it.
   *
   * :param data: The member data.
   * :param today: Today in the shop's time zone.
   */
  preview(data, today) {
    const frame = this.el["shop-preview-frame"];
    const doc = this.frameReady ? frame.contentDocument : null;
    if (doc && doc.body) {
      doc.body.innerHTML = ShopPreview.profileHtml(data, today);
      this.fitFrame();
      return;
    }
    if (this.frameLoading) {
      this.frameLater = [data, today];
      return;
    }
    this.frameLoading = true;
    frame.addEventListener("load", () => {
      this.frameLoading = false;
      this.frameReady = true;
      if (this.frameLater) {
        const [later, laterToday] = this.frameLater;
        this.frameLater = null;
        this.preview(later, laterToday);
      }
      this.fitFrame();
      // The page's fonts come after its text, and change its height.
      frame.contentDocument?.fonts?.ready.then(() => this.fitFrame());
    }, {once: true});
    frame.srcdoc = ShopPreview.documentHtml(data, today);
  }

  /**
   * Make the frame as tall as its page; the box around it scrolls.
   */
  fitFrame() {
    const frame = this.el["shop-preview-frame"];
    const doc = this.frameReady ? frame.contentDocument : null;
    const main = doc ? doc.querySelector("main") : null;
    if (!main || !this.shown) {
      return;
    }
    const height = Math.ceil(main.getBoundingClientRect().bottom + doc.defaultView.scrollY);
    if (height > 0) {
      frame.style.height = `${height}px`;
    }
  }
}
