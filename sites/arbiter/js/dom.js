// Small helpers for building the pages' elements with text only. Nothing here parses HTML,
// so the pages work under a Trusted Types policy and no text a seller or a caller wrote can
// become markup.

/**
 * Makes elements from tag names and text.
 */
export class Dom {
  /**
   * Make an element with text and an optional class.
   *
   * :param tag: The tag name.
   * :param text: The text, or "" for none.
   * :param className: The class, or "" for none.
   * :return: The element.
   */
  static element(tag, text = "", className = "") {
    const element = document.createElement(tag);
    if (text) {
      element.textContent = text;
    }
    if (className) {
      element.className = className;
    }
    return element;
  }

  /**
   * Make a link that opens in the same tab.
   *
   * :param href: The address.
   * :param text: The link's text.
   * :return: The link.
   */
  static link(href, text) {
    const link = Dom.element("a", text);
    link.href = href;
    return link;
  }

  /**
   * Make a select with options.
   *
   * :param id: The select's id.
   * :param options: [[value, text]], the first selected.
   * :return: The select.
   */
  static select(id, options) {
    const select = Dom.element("select");
    select.id = id;
    select.name = id;
    for (const [value, text] of options) {
      const option = Dom.element("option", text);
      option.value = String(value);
      select.append(option);
    }
    select.value = String(options[0][0]);
    return select;
  }

  /**
   * Make a labelled field: a label, the control and an optional hint.
   *
   * :param control: The input or select, with its id set.
   * :param label: The label's text.
   * :param hint: A hint under the control, or "".
   * :return: The field's wrapper.
   */
  static field(control, label, hint = "") {
    const wrap = Dom.element("div", "", "field");
    const caption = Dom.element("label", label);
    caption.htmlFor = control.id;
    wrap.append(caption, control);
    if (hint) {
      const note = Dom.element("p", hint, "field-note");
      note.id = `${control.id}-hint`;
      control.setAttribute("aria-describedby", note.id);
      wrap.append(note);
    }
    return wrap;
  }

  /**
   * Make a checkbox with its label around it, and an optional hint.
   *
   * :param id: The box's id.
   * :param label: The label's text.
   * :param hint: A hint under it, or "".
   * :return: {wrap, box}.
   */
  static checkbox(id, label, hint = "") {
    const wrap = Dom.element("div", "", "field check");
    const box = Dom.element("input");
    box.type = "checkbox";
    box.id = id;
    box.name = id;
    const caption = Dom.element("label");
    caption.htmlFor = id;
    caption.append(box, Dom.element("span", label));
    wrap.append(caption);
    if (hint) {
      const note = Dom.element("p", hint, "field-note");
      note.id = `${id}-hint`;
      box.setAttribute("aria-describedby", note.id);
      wrap.append(note);
    }
    return {wrap: wrap, box: box};
  }

  /**
   * Whether a form or button was pressed before this code had loaded (js/early-press.js): the
   * press is acted on now, once.
   *
   * :param pressed: The form or button.
   * :return: True when it was.
   */
  static takeHeld(pressed) {
    const held = Boolean(pressed.dataset.held);
    delete pressed.dataset.early;
    delete pressed.dataset.held;
    return held;
  }
}
