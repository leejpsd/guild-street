// "Keep this sheet": the settled sheet as one printed page, to open later and to show to someone
// (design/quest-board/p43-settle). It is built as the sheet is drawn, stays out of sight on the screen,
// and is what two things beside the seal are for, each of which does one thing and then says what it
// did: the button saves it as one file that opens anywhere, and "Print it" opens the browser's print
// window, which makes paper or a PDF. So does the browser's own print command while the sheet is open.
// No server and no one else's code is needed.
//
// - Every fact is the signed receipt's, in the words the sheet on the screen uses for it.
// - What only the visitor knows is not on it: their cap, how far under it the price is, and which terms
//   they allowed. A page to show others says no more than the signed sheet itself does.
// - It says what it is: a record of terms, not a contract and not a payment; that a recorded run is one,
//   and which members are sample profiles.
//
// Only js/settle-step.js uses it, for a deal whose signature checks and that answers the request sent.
import { App } from "./board.js";
import { Figures } from "./figures.js";
import { SettleTerms } from "./settle-terms.js";

export class KeepSheet {
  /**
   * The button's words.
   */
  static BUTTON = "Keep this sheet";

  /**
   * What the button says once the file is on its way: the page hands the browser a file, and cannot
   * see whether it was kept.
   */
  static SENT = "Sent to your downloads";

  /**
   * The second way, and what is said after each: a print window that said it was opening, one that
   * said nothing, and a file that could not be made.
   */
  static PRINT = "Print it";
  static PRINT_SENT = "Sent to your browser's print window.";
  static PRINT_UNSAID = "If no print window opened, keep the sheet and print that file.";
  static NOT_MADE = "The file could not be made. Print the sheet, or try again.";

  /**
   * How long the browser gets to say it opens its print window.
   */
  static WAIT_MS = 1000;

  /**
   * The line the sheet is cut along, in the screen's own steps: a picture, as paper is printed without
   * backgrounds.
   */
  static CUT = (() => {
    const tooth = `${"h1v-1".repeat(6)}${"h1v1".repeat(6)}`;
    const line = `<svg xmlns="http://www.w3.org/2000/svg" width="348" height="9" viewBox="0 0 348 9" shape-rendering="crispEdges"><path d="M0 7.5${tooth.repeat(29)}" fill="none" stroke="#21141f"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(line)}`;
  })();

  /**
   * The page now kept ready: {article, signed, title}, or null.
   */
  static ready = null;

  /**
   * The document's own title while the kept page is printed: a PDF takes its file name from the title.
   */
  static titled = null;

  /**
   * Where the visitor stood when the print window opened. The printed page is shorter than the board,
   * and a browser can come back from it at the top of the board, away from the sheet.
   */
  static stood = 0;

  /**
   * The page's name, which a PDF is saved under.
   *
   * :param receipt: The signed receipt.
   */
  static title(receipt) {
    return `Guild Street deal ${String(receipt.id).slice(0, 8)}`;
  }

  /**
   * Names in a sentence: "Mina Park", "Mina Park and Aiko Tanaka", "Mina Park, Tomás Rivera and Aiko
   * Tanaka".
   */
  static names(names) {
    return SettleTerms.listText(names);
  }

  /**
   * What the page says of a recorded run, as it is read without the site beside it and on another day:
   * the facts of the band's own sentence (RecordedRun.whatText()), with the day in place of "just now".
   *
   * :param replay: App.page.replay, or null in a live run.
   * :param issued: When Tally House signed the sheet, in words.
   * :return: The sentences, or "" for a live run.
   */
  static recordedText(replay, issued) {
    return replay
      ? `From a recorded run. The AI's words were recorded on ${Figures.dayText(replay.recordedOn)}; member sites and Tally House answered live on ${issued}.`
      : "";
  }

  /**
   * Where a person reads how to check a signed sheet: the arbiter's own page.
   */
  static checkAddress() {
    return new URL("developers.html#receipts", SettleTerms.ARBITER).href;
  }

  /**
   * Build the page.
   *
   * :param signed: {receipt, signature}, a deal that checks.
   * :param issued: When it was issued, in the visitor's own time (SettleStep.issuedText()).
   * :param recorded: What a recorded run says of itself on paper (recordedText()), or "".
   * :param shown: The members' rules the client was shown before settling (SettleTerms.rulesOf()).
   * :return: The article, #kept-sheet.
   */
  static build(signed, issued, recorded = "", shown = []) {
    const {receipt, signature} = signed;
    const sheet = SettleTerms.sheet(receipt, shown);
    const page = App.element("article", undefined, "kept");
    page.id = "kept-sheet";
    page.setAttribute("lang", "en");
    const add = (parent, tag, text, name) => {
      const node = App.element(tag, text, name);
      parent.append(node);
      return node;
    };
    const head = add(page, "header", undefined, "kept-head");
    add(head, "p", "Guild Street", "kept-name");
    add(head, "h1", "Deal");
    add(head, "p", sheet.total.total, "kept-sum");
    if (recorded) {
      add(page, "p", recorded, "kept-recorded");
    }
    const team = KeepSheet.names(sheet.amounts.map((entry) => entry.member));
    add(page, "p", `Between the client, whom this sheet does not name, and ${team}.`, "kept-parties");
    page.append(KeepSheet.amounts(sheet));
    if (sheet.price) {
      add(page, "p", sheet.price, "kept-price");
    }
    page.append(KeepSheet.terms(sheet));
    if (sheet.late) {
      add(page, "p", sheet.late);
    }
    for (const item of sheet.notCovered) {
      const line = add(page, "p");
      add(line, "strong", `Not covered: ${item.label}.`);
      if (item.text) {
        add(line, "span", ` ${item.text}`);
      }
    }
    page.append(KeepSheet.work(sheet));
    page.append(KeepSheet.foot(sheet, signature, issued));
    return page;
  }

  /**
   * A table with a caption.
   *
   * :param rows: Lists of cells, each a text or a node; the first list is the head.
   */
  static table(name, caption, rows) {
    const table = App.element("table", undefined, name);
    table.append(App.element("caption", caption));
    rows.forEach((cells, at) => {
      const row = App.element("tr");
      for (const cell of cells) {
        const node = App.element(at ? "td" : "th");
        if (!at) {
          node.setAttribute("scope", "col");
        }
        node.append(cell);
        row.append(node);
      }
      table.append(row);
    });
    return table;
  }

  static who(entry) {
    const who = App.element("span", undefined, "kept-who");
    who.append(App.element("b", entry.member), App.element("span", entry.host));
    return who;
  }

  static amounts(sheet) {
    const table = KeepSheet.table("kept-amounts", "Amounts", [
      ["Member", "Public quote", "Agreed"],
      ...sheet.amounts.map((entry) => [KeepSheet.who(entry), entry.publicQuote, entry.amount]),
    ]);
    const total = App.element("tr", undefined, "kept-total");
    const name = App.element("th", "Total");
    name.setAttribute("scope", "row");
    total.append(name, App.element("td", sheet.total.publicTotal), App.element("td", sheet.total.total));
    table.append(total);
    return table;
  }

  static terms(sheet) {
    const list = App.element("dl", undefined, "kept-terms");
    const moved = sheet.deadline.changed ? ` (${sheet.deadline.requested} was asked for)` : "";
    const conditions = sheet.conditions.map((entry) => ["Condition", `${SettleTerms.conditionText(entry)}${entry.signed ? "" : ` ${SettleTerms.NOT_ON_SHEET}`}`]);
    for (const [name, text] of [["Deadline", `${sheet.deadline.agreed}${moved}`], ...conditions, ...sheet.terms.map((term) => [term.title, term.text])]) {
      const pair = App.element("div");
      pair.append(App.element("dt", name), App.element("dd", text));
      list.append(pair);
    }
    return list;
  }

  static work(sheet) {
    // the board is the visitor's own page: someone else reads whose order it is
    const waits = (entry) => (entry.waits || "Nothing").replaceAll("your board", "the client's order");
    return KeepSheet.table("kept-work", "Who does what, and when", [
      ["Work", "Member", "Starts", "Done by", "Waits for"],
      ...sheet.work.map((entry) => [entry.label, entry.member, entry.start, entry.finish, waits(entry)]),
    ]);
  }

  /**
   * Tally House's half: the cut, its seal, who signed and when, the receipt and how it is checked, and
   * what the page is not.
   */
  static foot(sheet, signature, issued) {
    const foot = App.element("footer", undefined, "kept-foot");
    const cut = App.element("img", undefined, "kept-cut");
    cut.setAttribute("alt", "");
    cut.setAttribute("src", KeepSheet.CUT);
    const seal = App.element("img", undefined, "kept-seal");
    seal.setAttribute("alt", "Tally House's seal");
    seal.setAttribute("src", new URL("../assets/qb/seal-hung.png", import.meta.url).href);
    seal.setAttribute("width", "96");
    seal.setAttribute("height", "112");
    const facts = App.element("dl", undefined, "kept-facts");
    for (const [name, text] of [
      ["Signed by", `Tally House, ${new URL(sheet.issuer).host}`],
      ["Issued", issued],
      ["Receipt", sheet.id],
      ["Signing key", signature.kid],
      ["Check it", `Anyone can, with the signed sheet (JSON): ${KeepSheet.checkAddress()}`],
    ]) {
      const pair = App.element("div");
      pair.append(App.element("dt", name), App.element("dd", text));
      facts.append(pair);
    }
    const signed = App.element("div", undefined, "kept-signed");
    signed.append(seal, facts);
    foot.append(cut, signed, App.element("p", `${sheet.note} Guild Street takes no fee.`, "kept-note"));
    if (sheet.samples.length) {
      const one = sheet.samples.length === 1;
      foot.append(App.element("p", `${KeepSheet.names(sheet.samples)} ${one ? "is a sample profile" : "are sample profiles"}.`, "kept-note"));
    }
    return foot;
  }

  /**
   * Keep a page ready for a sheet just drawn, or none. Its picture loads now, so it is there when the
   * page is printed.
   *
   * :param signed: {receipt, signature}, or null.
   * :param issued: As for build(), and so are recorded and shown.
   */
  static set(signed, issued = "", recorded = "", shown = []) {
    if (KeepSheet.ready) {
      KeepSheet.ready.article.remove();
    }
    KeepSheet.ready = null;
    if (!signed) {
      return;
    }
    const article = KeepSheet.build(signed, issued, recorded, shown);
    document.body.append(article);
    KeepSheet.ready = {article: article, signed: signed, title: KeepSheet.title(signed.receipt)};
    KeepSheet.listen();
  }

  static listening = false;

  /**
   * Print under the sheet's own name, also from the browser's own print command.
   */
  static listen() {
    if (KeepSheet.listening || typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }
    KeepSheet.listening = true;
    window.addEventListener("beforeprint", () => KeepSheet.name(true));
    window.addEventListener("afterprint", () => KeepSheet.name(false));
  }

  /**
   * Whether the kept page is what would print now: the sheet is open (keep-sheet.css says the same).
   */
  static prints() {
    const desk = document.querySelector("#desk");
    return KeepSheet.ready !== null && Boolean(desk) && desk.dataset.step === "agreement";
  }

  static name(on) {
    if (on && KeepSheet.titled === null && KeepSheet.prints()) {
      KeepSheet.titled = document.title;
      document.title = KeepSheet.ready.title;
      KeepSheet.stood = window.scrollY;
    } else if (!on && KeepSheet.titled !== null) {
      document.title = KeepSheet.titled;
      KeepSheet.titled = null;
      if (window.scrollY !== KeepSheet.stood) {
        window.scrollTo(window.scrollX, KeepSheet.stood);
      }
    }
  }

  /**
   * Whether this browser has a print window to ask for.
   */
  static canPrint() {
    return typeof window !== "undefined" && typeof window.print === "function";
  }

  /**
   * "Print it": open the browser's print window, and nothing else. A browser that has the function and
   * opens nothing (some apps' own browsers) never says "beforeprint". Whether anything was printed,
   * no page can know.
   *
   * :return: A promise of true when the browser said it was opening the window.
   */
  static async print() {
    let opened = false;
    const note = () => {
      opened = true;
    };
    window.addEventListener("beforeprint", note);
    window.print();
    if (!opened) {
      await new Promise((done) => setTimeout(done, KeepSheet.WAIT_MS));
    }
    window.removeEventListener("beforeprint", note);
    return opened;
  }

  // ------------------------------------------------------------------ the page as a file
  /**
   * The fonts the page is set in, as its style sheet names them.
   */
  static FONTS = [
    ["Atkinson", "atkinson-hyperlegible-next-wght.woff2", "200 800", "font/woff2", "U+0000-0023, U+0026-002B, U+002D, U+002F, U+003A-10FFFF"],
    ["Atkinson Figures", "nunito.woff2", "200 800", "font/woff2", "U+0024-0025, U+002C, U+002E, U+0030-0039"],
    ["Jersey 15", "Jersey15-Regular.ttf", "100 900", "font/ttf", ""],
  ];

  /**
   * One of this site's own files as a data address, or null when it cannot be read.
   */
  static async inline(path, type) {
    try {
      const response = await fetch(new URL(path, import.meta.url).href);
      if (!response.ok) {
        return null;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192) {
        text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      return `data:${type};base64,${btoa(text)}`;
    } catch (error) {
      return null;
    }
  }

  /**
   * The page as one HTML file that needs nothing else: its style, fonts and picture are in it, and so
   * is the signed sheet, which is what a check needs.
   *
   * :param page: KeepSheet.ready.
   * :return: A promise of the file's text.
   */
  static async file({article, signed, title}) {
    const css = await fetch(new URL("../keep-sheet.css", import.meta.url).href).then((response) => (response.ok ? response.text() : "")).catch(() => "");
    const fonts = await Promise.all(KeepSheet.FONTS.map(async ([family, name, weight, type, range]) => {
      const data = await KeepSheet.inline(`../fonts/${name}`, type);
      return data ? `@font-face { font-family: "${family}"; src: url("${data}"); font-weight: ${weight};${range ? ` unicode-range: ${range};` : ""} }` : "";
    }));
    const copy = article.cloneNode(true);
    const seal = copy.querySelector(".kept-seal");
    const picture = await KeepSheet.inline("../assets/qb/seal-hung.png", "image/png");
    if (picture) {
      seal.setAttribute("src", picture);
    } else {
      seal.remove();
    }
    const link = App.element("a", "Download the signed sheet (JSON)");
    link.setAttribute("href", `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(signed, null, 2))}`);
    link.setAttribute("download", `guild-street-sheet-${signed.receipt.id}.json`);
    const line = App.element("p", undefined, "kept-json");
    line.append(link);
    copy.append(line);
    return `<!doctype html>\n<html lang="en" class="is-kept">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<style>\n${[...fonts.filter(Boolean), css].join("\n")}\n</style>\n</head>\n<body>\n${copy.outerHTML}\n</body>\n</html>\n`;
  }

  /**
   * The name the file is saved under.
   *
   * :param receipt: The signed receipt.
   */
  static fileName(receipt) {
    return `guild-street-sheet-${receipt.id.slice(0, 8)}.html`;
  }

  /**
   * The button: hand the browser the page as a file to download, and nothing else.
   *
   * :param page: KeepSheet.ready.
   * :return: A promise of the file's name.
   */
  static async save(page) {
    const name = KeepSheet.fileName(page.signed.receipt);
    const url = URL.createObjectURL(new Blob([await KeepSheet.file(page)], {type: "text/html"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // The browser has the file once the download starts; the address is freed after.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return name;
  }
}
