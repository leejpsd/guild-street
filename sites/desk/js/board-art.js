// The board's pictures, asked for while the visitor is still on the street. The browser loads the
// pictures of a view only once it shows, so the first "Pin it" used to show the board bare for a
// moment: brown planks with no parchment, no roof and no wall (design/quest-board/p5-deal-moment,
// pin-it-today-first-visit.png). About 100 small pictures, 65 kB in all, the later steps' too.
//
// No list of names to keep in step with the style sheets: the names are read out of the sheets' own
// text. (Not out of document.styleSheets: Chromium leaves a background with a var() in it empty
// there.) The page's fonts come with them: one that only the board uses would otherwise arrive after
// the board, and its words would change shape before the visitor's eyes.
export class BoardArt {
  /**
   * The pictures, kept so that the browser does not drop them, and the promise of them all.
   */
  static kept = [];
  static loading = null;

  /**
   * The names left out: the wall's rack with a tool off its hook, which js/deal-moment.js loads
   * before it needs it.
   */
  static NOT = /\/deal\/rack-/;

  /**
   * The pictures a style sheet names.
   *
   * :param text: The sheet's text.
   * :param base: Its address.
   * :return: Their addresses, each once.
   */
  static named(text, base) {
    const all = [...text.matchAll(/url\(\s*["']?([^"')]+\.png)["']?\s*\)/g)].map(([, name]) => new URL(name, base).href);
    return [...new Set(all)].filter((url) => !BoardArt.NOT.test(url));
  }

  /**
   * Load them, once.
   *
   * :return: A promise of how many there are; a picture that does not load is let go.
   */
  static load() {
    if (!BoardArt.loading) {
      BoardArt.loading = BoardArt.fetchAll().catch(() => 0);
    }
    return BoardArt.loading;
  }

  static async fetchAll() {
    // the street's own pictures are on the page already
    const sheets = [...document.querySelectorAll('head link[rel="stylesheet"]')].map((link) => link.href).filter((href) => !href.includes("/street/"));
    const texts = await Promise.all(sheets.map(async (href) => [await (await fetch(href, {cache: "force-cache"})).text(), href]));
    const urls = [...new Set(texts.flatMap(([text, href]) => BoardArt.named(text, href)))];
    const pictures = urls.map((url) => new Promise((done) => {
      const image = new Image();
      BoardArt.kept.push(image);
      image.onload = done;
      image.onerror = done;
      image.src = url;
    }));
    const fonts = [...(document.fonts || [])].map((face) => face.load().catch(() => null));
    await Promise.all([...pictures, ...fonts]);
    return urls.length;
  }

  /**
   * Load them once the street stands and the browser has nothing better to do.
   */
  static whenIdle() {
    const go = () => {
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(() => BoardArt.load(), {timeout: 1500});
      } else {
        window.setTimeout(() => BoardArt.load(), 300);
      }
    };
    if (document.readyState === "complete") {
      go();
    } else {
      window.addEventListener("load", go, {once: true});
    }
  }

  /**
   * Wait for them, but no longer than this: a slow line is no reason to keep the visitor.
   *
   * :param most: Milliseconds.
   */
  static soon(most) {
    return Promise.race([BoardArt.load(), new Promise((done) => setTimeout(done, most))]);
  }
}
