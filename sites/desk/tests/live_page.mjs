// The stand-in page as a tree. The plain stand-in (stub_document.mjs) hands out an element by its
// id for ever, so code that throws one of the page's own elements away and looks it up again passes
// every test and fails in a browser. Here an element has one place at a time: putting it somewhere
// takes it from where it was, emptying its holder takes it off the page, and what is off the page is
// not found by its id. LivePage.open() puts a new page in place of the last one, as loading it does.
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";

/**
 * Opens a page whose elements are where index.html has them.
 */
export class LivePage {
  /**
   * The elements HTML gives no end tag.
   */
  static VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

  /**
   * A comment, a script or a style (whose text is no markup), or one tag.
   */
  static MARKUP = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;

  /**
   * Which element holds each element, and each element's own text.
   */
  static holders = new WeakMap();
  static words = new WeakMap();

  /**
   * The nearest element with an id around each element with an id.
   *
   * :param html: The page's HTML.
   * :return: A map of id to id, with null where there is none around it.
   */
  static nesting(html) {
    const around = new Map();
    const open = [];
    for (const [, , end, tag, attributes] of html.matchAll(LivePage.MARKUP)) {
      if (!tag) {
        continue;
      }
      const name = tag.toLowerCase();
      if (end) {
        const at = open.findLastIndex((entry) => entry.name === name);
        if (at >= 0) {
          open.length = at;
        }
        continue;
      }
      const id = /\sid="([^"]+)"/.exec(attributes)?.[1] || null;
      if (id) {
        around.set(id, open.findLast((entry) => entry.id)?.id || null);
      }
      if (!LivePage.VOID.has(name) && !/\/$/.test(attributes)) {
        open.push({name: name, id: id});
      }
    }
    return around;
  }

  /**
   * Take an element from where it is.
   *
   * :param node: The element.
   */
  static take(node) {
    const holder = LivePage.holders.get(node);
    if (holder) {
      holder.children.splice(holder.children.indexOf(node), 1);
      LivePage.holders.delete(node);
    }
  }

  /**
   * Put nodes in an element.
   *
   * :param holder: The element.
   * :param nodes: Elements, each taken from where it was, and texts.
   * :param first: True to put them before what it holds.
   */
  static put(holder, nodes, first = false) {
    const elements = nodes.filter((node) => node instanceof StubElement);
    elements.forEach(LivePage.take);
    holder.children.splice(first ? 0 : holder.children.length, 0, ...nodes);
    elements.forEach((node) => LivePage.holders.set(node, holder));
  }

  /**
   * Empty an element.
   *
   * :param holder: The element.
   */
  static empty(holder) {
    holder.children.filter((node) => node instanceof StubElement).forEach(LivePage.take);
    holder.children = [];
  }

  /**
   * Whether an element is on the page.
   *
   * :param node: The element.
   * :return: True when what holds it leads up to the page's body.
   */
  static onPage(node) {
    let at = node;
    while (at && at !== globalThis.document.body) {
      at = LivePage.holders.get(at);
    }
    return Boolean(at);
  }

  /**
   * Make the stand-in's elements behave so, in this test's process.
   */
  static behave() {
    Object.assign(StubElement.prototype, {
      append(...nodes) {
        LivePage.put(this, nodes);
      },
      appendChild(node) {
        LivePage.put(this, [node]);
        return node;
      },
      prepend(...nodes) {
        LivePage.put(this, nodes, true);
      },
      replaceChildren(...nodes) {
        LivePage.empty(this);
        LivePage.words.set(this, "");
        LivePage.put(this, nodes);
      },
      remove() {
        this.removed = true;
        LivePage.take(this);
      },
    });
    Object.defineProperties(StubElement.prototype, {
      parentElement: {
        configurable: true,
        get() {
          return LivePage.holders.get(this) || null;
        },
      },
      isConnected: {
        configurable: true,
        get() {
          return LivePage.onPage(this);
        },
      },
      // Writing an element's text empties it. Reading gives its own text, as the plain stand-in does.
      textContent: {
        configurable: true,
        get() {
          return LivePage.words.get(this) || "";
        },
        set(text) {
          LivePage.empty(this);
          LivePage.words.set(this, String(text));
        },
      },
    });
  }

  /**
   * Open a page: it takes the last one's place as "document".
   *
   * :param html: The page's HTML.
   * :param url: Its address.
   * :return: The page.
   */
  static open(html, url) {
    LivePage.behave();
    const page = StubDocument.fromHtml(html, url);
    const byId = page.getElementById.bind(page);
    for (const [id, holder] of LivePage.nesting(html)) {
      LivePage.put(holder ? byId(holder) : page.body, [byId(id)]);
    }
    page.getElementById = (id) => {
      const node = byId(id);
      return LivePage.onPage(node) ? node : null;
    };
    globalThis.document = page;
    return page;
  }
}
