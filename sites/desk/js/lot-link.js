// The visitor's shop (js/my-shop.js) and the street's lot (street/lot.js), connected through the
// page's views (js/front-door.js). T28, part B; design/t28/README.md, sections 4.1 and 9.
//
// - On the page's start the lot shows the shop as it is kept: a reload with a shop open draws
//   its house standing, with no build and no card (LotLink.shopOf(); FrontDoor makes the Lot
//   with it).
// - "open" from this tab (the shop view's "Open my shop" succeeded): once the shop view has
//   finished with it, the street comes back with no scroll to the top, and the lot builds the
//   house (lot.returnAndBuild). This is the only way the build runs.
// - "save": the sign is renamed, with no build. "remove": the lot is empty again, with no
//   animation. Another tab's change: the house or the lot, as it is now.
// - The shop goes online or offline (js/online-shop.js): the card has the way to put it online, or
//   its address. "Put it online" on the card opens the shop view at that panel.
// - Into the shop view from the lot (after its camera) or from the card's "Edit your shop":
//   the shop view, its title focused; from the lot, it comes up out of the colour.
// No canvas: tests give a stand-in lot, views and shop view.

/**
 * Connects the shop in this browser, the street's lot and the page's views.
 */
export class LotLink {
  /**
   * The lot's view of a kept shop: only its name, for the sign.
   *
   * :param record: MyShop.record(), or null.
   * :return: {name}, or null.
   */
  static shopOf(record) {
    return record && record.data ? {name: record.data.name} : null;
  }

  /**
   * The lot's view of the page others can open.
   *
   * :param shop: The store (MyShop).
   * :param online: What this browser knows of that page (OnlineShop).
   * :return: {url, shown} once it is there; {url: null} while the shop can be put online; null
   *   without a shop, and in a browser that would not remember whose page it is.
   */
  static onlineOf(shop, online) {
    if (!shop.record()) {
      return null;
    }
    const page = online.record();
    if (page) {
      return {url: page.url, shown: page.shown};
    }
    return shop.kept === "local" ? {url: null} : null;
  }

  /**
   * :param options: {shop, online, lot, views, shopView, later, still}: the store (MyShop), what
   *   this browser knows of the shop's page online (OnlineShop; optional), the lot
   *   (Lot, or a stand-in with returnAndBuild(), setShop() and rest()), the views (show(view,
   *   push, options), as FrontDoor.show), the shop view (focusTitle()), a function that runs
   *   another function once the current one is done (setTimeout by default), and one that says
   *   whether reduced motion is asked for.
   */
  constructor(options) {
    this.shop = options.shop;
    this.online = options.online || null;
    this.lot = options.lot;
    this.views = options.views;
    this.shopView = options.shopView;
    this.later = options.later || ((fn) => setTimeout(fn, 0));
    this.still = options.still || (() => false);
    this.rise = options.rise || [];
  }

  /**
   * Listen to the shop's events.
   *
   * :return: This link.
   */
  connect() {
    const events = this.shop.events;
    events.addEventListener("open", (event) => this.onOpen(event.detail));
    events.addEventListener("save", (event) => this.lot.setShop(LotLink.shopOf(event.detail.record)));
    events.addEventListener("remove", () => this.lot.setShop(null));
    events.addEventListener("change", (event) => {
      if (event.detail.source === "other-tab") {
        this.lot.setShop(LotLink.shopOf(event.detail.record));
      }
    });
    if (this.online) {
      const follow = () => this.lot.setOnline(LotLink.onlineOf(this.shop, this.online));
      events.addEventListener("change", follow);
      this.online.events.addEventListener("change", follow);
      follow();
    }
    return this;
  }

  /**
   * The shop opened. In this tab, after the shop view's own handler has finished, the street
   * comes back and the house is built; another tab's opening only draws it (the "change"
   * event).
   *
   * :param detail: The event's detail (js/my-shop.js).
   */
  onOpen(detail) {
    if (detail.source !== "this-tab" || !detail.record) {
      return;
    }
    const shop = LotLink.shopOf(detail.record);
    this.later(() => {
      // Removed again before this ran: nothing to build.
      if (!this.shop.record()) {
        return;
      }
      this.views.show("street", true, {scroll: false});
      this.lot.returnAndBuild(shop);
    });
  }

  /**
   * Into the shop view from the lot, once its camera has moved in: the view, focus on its
   * title, and the view's header and form come up out of the colour (180ms, the form 40ms
   * later; none under reduced motion). The lot is at rest again behind it.
   */
  intoShop() {
    this.views.show("shop", true);
    this.shopView.focusTitle();
    if (!this.still()) {
      this.rise.forEach((element, index) => {
        if (element && typeof element.animate === "function") {
          element.animate([{opacity: 0, translate: "0 10px"}, {opacity: 1, translate: "0 0"}], {duration: 180, delay: index * 40, easing: "cubic-bezier(.16, 1, .3, 1)", fill: "backwards"});
        }
      });
    }
    this.lot.rest();
  }

  /**
   * "Edit your shop" on the card: the shop view, its title focused.
   */
  editShop() {
    this.views.show("shop", true);
    this.shopView.focusTitle();
  }

  /**
   * "Put it online" on the card: the shop view, at the panel that does it.
   */
  putOnline() {
    this.views.show("shop", true);
    this.shopView.panel.focusTitle();
  }
}
