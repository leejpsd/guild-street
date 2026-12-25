// The languages the desk knows by name, and how a package's label says which language its
// words are in: "Bakery website copy in English". Code reads the language out of the
// visitor's words (js/asked-language.js) and puts it at the end of the label, so a member's
// agent is asked about it (QA 12/24: a member who writes Japanese was asked for "Menu and
// opening hours copy" for an English site, and took it).
// This file has no page code and imports nothing, so any module and the tests can load it.

/**
 * The names of languages, and the end of a label that names one.
 */
export class Languages {
  /**
   * The names, as they are written on the page. members/data/aiko.json lists them all but
   * Japanese in her rule about copy; tests/asked-language.test.mjs holds the two together.
   */
  static NAMES = [
    "English", "Japanese", "French", "German", "Spanish", "Italian", "Portuguese", "Dutch",
    "Swedish", "Norwegian", "Danish", "Finnish", "Icelandic", "Polish", "Czech", "Slovak",
    "Hungarian", "Romanian", "Bulgarian", "Croatian", "Serbian", "Slovenian", "Greek", "Turkish",
    "Russian", "Ukrainian", "Lithuanian", "Latvian", "Estonian", "Catalan", "Basque", "Welsh",
    "Irish", "Arabic", "Hebrew", "Persian", "Hindi", "Urdu", "Bengali", "Tamil", "Chinese",
    "Mandarin", "Cantonese", "Korean", "Thai", "Vietnamese", "Indonesian", "Malay", "Tagalog",
    "Swahili",
  ];

  /**
   * One name, and several joined by commas, "and", "&", "+" or "/", as pattern parts to match
   * in any case.
   */
  static NAME = `(?:${Languages.NAMES.join("|")})\\b`;
  static LIST = `${Languages.NAME}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+(?:also\\s+)?|\\s*[&+/]\\s*)(?:in\\s+)?${Languages.NAME})*`;

  /**
   * The end of a label that says the language: " in English", " into English and French".
   */
  static TAIL = new RegExp(`\\s+(?:in|into)\\s+${Languages.LIST}$`, "i");

  /**
   * List the languages a text names, each once, in the text's order and as NAMES writes them.
   *
   * :param text: Such as "english and French".
   * :return: Such as ["English", "French"].
   */
  static named(text) {
    const found = [];
    for (const match of String(text).matchAll(new RegExp(`\\b${Languages.NAME}`, "gi"))) {
      const name = Languages.NAMES.find((entry) => entry.toLowerCase() === match[0].toLowerCase());
      if (!found.includes(name)) {
        found.push(name);
      }
    }
    return found;
  }

  /**
   * Split a label into what it names and the language at its end.
   *
   * :param label: The label.
   * :return: {base, tail}: tail is such as " in English", or "" when the label ends without
   *   a language or is nothing but one.
   */
  static split(label) {
    const match = Languages.TAIL.exec(label);
    if (match === null || !label.slice(0, match.index).trim()) {
      return {base: label, tail: ""};
    }
    return {base: label.slice(0, match.index), tail: match[0]};
  }

  /**
   * Write the end of a label for some languages.
   *
   * :param names: From NAMES, at least one.
   * :return: Such as " in English" or " in English, French and German".
   */
  static tail(names) {
    const last = names.at(-1);
    return ` in ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last}`;
  }
}
