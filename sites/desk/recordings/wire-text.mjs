// A model reply's text as it was sent, when a browser's own tools gave it in another encoding.
// The relay's second provider sends its stream as "text/event-stream" with no character set. The
// page reads it as UTF-8, which event streams always are, but Chromium hands it to Playwright read
// as windows-1252: "Tomás" as "TomÃ¡s". That reading loses nothing, as windows-1252 has a
// character for each of the 256 bytes, so the bytes are had back exactly and read as UTF-8.
// No dependencies, no network.

/**
 * Reads a wire text back to what was sent.
 */
export class WireText {
  /**
   * The byte behind each windows-1252 character.
   */
  static BYTES = new Map([...new TextDecoder("windows-1252").decode(Uint8Array.from({length: 256}, (_, byte) => byte))].map((character, byte) => [character, byte]));

  /**
   * The text as sent: read back when its characters are the bytes of a UTF-8 text, else as given.
   * A text that was read rightly is given back unchanged: an accented letter on its own is no UTF-8.
   *
   * :param text: The text as the browser's tools gave it.
   * :return: The text as it was sent.
   */
  static asSent(text) {
    const bytes = [...text].map((character) => WireText.BYTES.get(character));
    if (bytes.includes(undefined)) {
      return text;
    }
    try {
      return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(Uint8Array.from(bytes));
    } catch (error) {
      return text;
    }
  }
}
