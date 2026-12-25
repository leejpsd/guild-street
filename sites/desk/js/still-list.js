// Redraws a list of the board without touching what stays the same in it.
//
// Each redraw made every item anew, and a new item comes with its entrance (board-world.css,
// qb-settle): when one member's answer came in, all the cards went out and settled again, one after
// another, in the middle of a first rough film (12/25). So an item that is in the list already
// stays on the page, and only what differs from the last drawing is changed in it. What others did to
// it since stays as well: a detail the visitor opened, a frame painted on it (js/board-grid.js), the
// clock's seconds. An item that is new comes in as it did.

/**
 * A list whose items are known by a key.
 */
export class StillList {
  /**
   * For each item on the page, {key, drawn}: what it is about, and a copy of it as last drawn.
   */
  static known = new WeakMap();

  /**
   * Show the items, in their order.
   *
   * :param list: The list element.
   * :param entries: Each [key, item]: what the item is about, such as a member in a round, and the
   *   element as it should be now. No two have the same key.
   * :return: A Map from each given item to the one on the page, which is the same one when it is new.
   */
  static draw(list, entries) {
    // The tests' stand-in page keeps no places: its lists are made anew.
    if (typeof list.insertBefore !== "function") {
      list.replaceChildren(...entries.map(([, item]) => item));
      return new Map(entries.map(([, item]) => [item, item]));
    }
    const there = new Map([...list.children].map((item) => [StillList.known.get(item)?.key, item]));
    const shown = new Map();
    for (const [key, item] of entries) {
      const drawn = item.cloneNode(true);
      const was = there.get(key) || item;
      if (was !== item) {
        StillList.change(was, StillList.known.get(was).drawn, item);
      }
      StillList.known.set(was, {key: key, drawn: drawn});
      shown.set(item, was);
    }
    const now = [...shown.values()];
    for (const node of [...list.childNodes]) {
      if (!now.includes(node)) {
        node.remove();
      }
    }
    // Only what is out of place is put in: an item put where it is already would come in again.
    now.forEach((item, at) => {
      if (list.children[at] !== item) {
        list.insertBefore(item, list.children[at] || null);
      }
    });
    return shown;
  }

  /**
   * Change an element on the page by what differs between its last drawing and the next. A button
   * that differs is put in whole, since what it does may differ too.
   *
   * :param node: The element on the page.
   * :param last: It as it was last drawn.
   * :param next: It as it should be; taken apart for the page.
   */
  static change(node, last, next) {
    if (last.isEqualNode(next)) {
      return;
    }
    StillList.changeAttributes(node, last, next);
    const [here, before, after] = [node, last, next].map((each) => [...each.childNodes]);
    if (here.length !== before.length) {
      node.replaceChildren(...after);
      return;
    }
    after.forEach((child, at) => {
      if (at >= before.length) {
        node.append(child);
      } else if (!before[at].isEqualNode(child)) {
        if (before[at].nodeName !== child.nodeName || child.nodeName === "BUTTON") {
          here[at].replaceWith(child);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          StillList.change(here[at], before[at], child);
        } else {
          here[at].data = child.data;
        }
      }
    });
    here.slice(after.length).forEach((child) => child.remove());
  }

  /**
   * The attributes' part of change(). Classes are changed one by one, as others add theirs.
   */
  static changeAttributes(node, last, next) {
    for (const name of new Set([...last.getAttributeNames(), ...next.getAttributeNames()])) {
      const [before, after] = [last.getAttribute(name), next.getAttribute(name)];
      if (before === after) {
        continue;
      }
      if (name === "class") {
        node.classList.remove(...last.classList);
        node.classList.add(...next.classList);
      } else if (after === null) {
        node.removeAttribute(name);
      } else {
        node.setAttribute(name, after);
      }
    }
  }
}
