// Copied from members/street/walk-in.js by tools/gen-member.mjs. Edit that file, not this copy.
// Walked here from Guild Street: the page opens on what the street's camera last saw, this house's
// door up close, and settles into the room. A plain script in <head>, so the first thing drawn is
// already that. Only a house on the street has this file; it knows the visitor walked by the
// address alone (Guild Street adds #walk-in when a house is pressed), takes that off the address
// at once, and keeps nothing. A visitor who comes any other way, comes back, or asks for less
// motion gets the page at rest.

/**
 * The walk's end.
 */
class WalkIn {
  static MARK = "#walk-in";

  /**
   * The window at the door is this many art pixels high, as where the street's camera stops
   * (Guild Street's street/walk.js), whatever the band's height is at rest (styles.css).
   */
  static ROWS = 132;

  /**
   * How long the page takes to settle, and how long it waits at the door for its own code, so
   * that nothing on it moves once it is seen.
   */
  static SETTLE = 640;
  static WAIT = 1000;

  /**
   * The picture's width in art pixels.
   */
  static WIDTH = 960;

  /**
   * One art pixel at the door, in CSS pixels: a whole number of device pixels.
   *
   * :param height: The window's height in CSS pixels.
   * :param ratio: The device pixel ratio.
   * :return: The length.
   */
  static near(height, ratio) {
    return Math.ceil((height * ratio) / WalkIn.ROWS) / ratio;
  }

  /**
   * Open at the door, when the visitor walked here.
   *
   * :param script: This script's element: data-door is the door's column in street.png, and
   *   data-door-phone the one in street-phone.png, the picture of a window under 900 (styles.css).
   */
  static start(script) {
    if (location.hash !== WalkIn.MARK) {
      return;
    }
    history.replaceState(history.state, "", location.pathname + location.search);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const root = document.documentElement;
    const phone = matchMedia("(max-width: 899px)").matches;
    const walk = { door: Number(phone ? script.dataset.doorPhone : script.dataset.door), near: WalkIn.near(innerHeight, devicePixelRatio || 1) };
    root.style.setProperty("--door", String(walk.door));
    root.style.setProperty("--near", `${walk.near}px`);
    root.dataset.walkIn = "";
    let settled = false;
    const settle = () => {
      if (!settled) {
        settled = true;
        WalkIn.settle(root, walk);
      }
    };
    const picture = new Image();
    picture.src = phone ? "street-phone.png" : "street.png";
    const ready = new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
    Promise.all([ready, picture.decode().catch(() => {})]).then(() => requestAnimationFrame(() => requestAnimationFrame(settle)));
    setTimeout(settle, WalkIn.WAIT);
  }

  /**
   * From the door to the page at rest: the street draws back to its place over the room, and the
   * room comes up under it.
   *
   * :param root: The root element.
   * :param walk: {door, near}: the door's column, and one art pixel at the door in CSS pixels.
   */
  static settle(root, walk) {
    delete root.dataset.walkIn;
    const house = document.querySelector("main");
    const front = house && house.querySelector(".street-front");
    const view = front && front.querySelector(".street-view");
    if (!view || !view.animate) {
      return;
    }
    const unit = parseFloat(getComputedStyle(root).getPropertyValue("--px"));
    const wide = root.clientWidth;
    const box = front.getBoundingClientRect();
    // where the picture's left edge is at rest: a length once page.js has placed it, or a share
    const at = getComputedStyle(view).backgroundPositionX.split(",")[0];
    const left = at.endsWith("%") ? ((box.width - WalkIn.WIDTH * unit) * parseFloat(at)) / 100 : parseFloat(at);
    const scale = walk.near / unit;
    // at the door the roof's edge is under the window's foot, ROWS below its top
    const down = WalkIn.ROWS * walk.near - box.height;
    const across = wide / 2 - walk.door * walk.near - box.left - scale * left;
    const how = { duration: WalkIn.SETTLE, easing: "cubic-bezier(.2, .7, .2, 1)" };
    house.animate([{ transform: `translateY(${down}px)` }, { transform: "none" }], how);
    // the picture and the sign that hangs on it, larger about the band's own corner
    const sign = front.querySelector(".sign");
    for (const part of [view, sign]) {
      const corner = part === view ? "0 0" : `${-part.offsetLeft}px ${-part.offsetTop}px`;
      part.animate([{ transform: `translate(${across}px, ${-down}px) scale(${scale})`, transformOrigin: corner }, { transform: "none", transformOrigin: corner }], how);
    }
    sign.animate([{ opacity: 0 }, { opacity: 1 }], { duration: WalkIn.SETTLE / 4 });
    // the way back to the street stands in the window, not on the picture: it comes last
    const back = front.querySelector(".street-link");
    back.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], { duration: WalkIn.SETTLE });
  }
}

WalkIn.start(document.currentScript);
