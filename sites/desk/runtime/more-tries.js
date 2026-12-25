// Added for Guild Street (desk): another try for a member's file, or their bridge page, that does not come in time, and one frame for all of a member's reads. See sites/desk/README.md, "Runtime changes".
//
// A member's part in a round hangs on some fifteen small files from their own site: the manifest
// and the network, which this page fetches (remote.js), and the bridge page with its scripts,
// which the browser loads in a hidden frame (action-transport.js). One request that is never
// answered used to hold that member until the round's 90 seconds were over, though the same file
// comes in a tenth of a second when it is asked for again. So each wait here is short, and
// what did not come in time is dropped, which ends its requests, and asked for afresh.
//
// How short depends on the connection: the page notes how long the member's own files took, and on a
// slow line it waits longer, since asking again there only starts a slow load over. A stalled file on
// a fast line is still given up after three seconds.
//
// Only what has no effect gets another try: a file read with GET, and a frame that has not said it
// is ready, to which nothing has been sent yet. A call, once sent, is never sent again here.

/**
 * How long to wait for a file or a frame, how often to ask again, and the frames kept for the next
 * read.
 */
export class MoreTries {
  /**
   * The first try's time on an ordinary connection, in milliseconds, and how much longer each later
   * one is: 3, 5 and 10 seconds. A bridge page is ready within 1.1 seconds when all is well, so
   * three seconds are a stalled file, not a slow one.
   */
  static FIRST_MS = 3000;
  static LONGER = [1, 5 / 3, 10 / 3];

  /**
   * How many times the usual time of one of the site's files a try may take: a file, with room for a
   * slower one; and a bridge page, whose files come in four steps, or in nine on a site made before
   * 2026-12-25.
   */
  static FILE_TIMES = 5;
  static FRAME_TIMES = 12;

  /**
   * The most all tries for one thing may take together, in milliseconds: half of the 90 seconds a
   * member has, so that their agent can still answer.
   */
  static MOST_MS = 45000;

  /**
   * For a bridge page that was ready before on this visit, all its tries together, in
   * milliseconds: what the runtime's only try took. So a member whose site goes away in the middle
   * of a round is named no later than with one try. And the shortest try for such a page.
   */
  static AGAIN_MS = 10000;
  static LEAST_MS = 2000;

  /**
   * How long a frame stays on the page after a read, for the next one, and how long a read waits for
   * the frame another read is using, in milliseconds.
   */
  static KEEP_MS = 15000;
  static WAIT_MS = 1500;

  /**
   * How long each bridge page took to be ready the last time: address -> milliseconds.
   */
  static took = new Map();

  /**
   * How long the latest files took, oldest first: {origin, ms}.
   */
  static files = [];

  /**
   * The frames by bridge page: address -> {free: [{frame, port, timer}], used, waiting: [resolve]}.
   */
  static frames = new Map();

  /**
   * The usual time of a file on this connection: the middle one of the site's own latest files, or
   * of any site's when none of its own came yet.
   *
   * :param url: An address on the site.
   * :return: Milliseconds, 0 when nothing is known.
   */
  static pace(url) {
    const {origin} = new URL(url);
    const own = MoreTries.files.filter((file) => file.origin === origin);
    const known = (own.length ? own : MoreTries.files).slice(-5).map((file) => file.ms).sort((a, b) => a - b);
    return known.length ? known[Math.floor((known.length - 1) / 2)] : 0;
  }

  /**
   * Share out a time over at most three tries, each longer than the last. A rest too short for
   * another try goes to the one before.
   *
   * :param first: The first try, in milliseconds.
   * :param most: All of them together.
   * :return: The tries, in milliseconds.
   */
  static tries(first, most) {
    const tries = [];
    let left = most;
    for (const times of MoreTries.LONGER) {
      const next = Math.min(first * times, left);
      if (tries.length && next < first) {
        tries[tries.length - 1] += next;
        break;
      }
      tries.push(next);
      left -= next;
    }
    return tries;
  }

  /**
   * How long each try for one of a site's files may take.
   *
   * :param url: The file's address.
   * :return: The tries, in milliseconds.
   */
  static fileTries(url) {
    return MoreTries.tries(Math.max(MoreTries.FIRST_MS, MoreTries.FILE_TIMES * MoreTries.pace(url)), MoreTries.MOST_MS);
  }

  /**
   * How long each try for a bridge page may take. A page that was ready before gets three times
   * what it took then, twice if they fit, and the last try what is left of AGAIN_MS.
   *
   * :param url: The bridge page's address.
   * :return: The tries, in milliseconds.
   */
  static frameTries(url) {
    if (!MoreTries.took.has(url)) {
      return MoreTries.tries(Math.max(MoreTries.FIRST_MS, MoreTries.FRAME_TIMES * MoreTries.pace(url)), MoreTries.MOST_MS);
    }
    const each = Math.max(MoreTries.LEAST_MS, 3 * MoreTries.took.get(url));
    const tries = [];
    let left = Math.max(MoreTries.AGAIN_MS, each);
    while (tries.length < 2 && left >= 2 * each) {
      tries.push(each);
      left -= each;
    }
    return [...tries, left];
  }

  /**
   * Note that a bridge page said it is ready.
   *
   * :param url: Its address.
   * :param ms: How long it took, in milliseconds.
   */
  static ready(url, ms) {
    MoreTries.took.set(url, ms);
  }

  /**
   * Take a member's frame for a read: one that is free, or the one another read is using, once that
   * read is done. The runtime loads a bridge page anew for every read, and a round reads each
   * member six times and more, so on a slow connection the loads were most of the wait.
   *
   * :param url: The bridge page's address.
   * :return: A promise of {frame, port}, or null when the caller has to load one.
   */
  static async takeFrame(url) {
    const held = MoreTries.frames.get(url);
    if (!held || (!held.free.length && held.used === 0)) {
      return null;
    }
    const kept = held.free.pop() || await new Promise((resolve) => {
      held.waiting.push(resolve);
      setTimeout(() => {
        // The read before it takes long: this one loads a frame of its own.
        if (held.waiting.includes(resolve)) {
          held.waiting.splice(held.waiting.indexOf(resolve), 1);
          resolve(null);
        }
      }, MoreTries.WAIT_MS);
    });
    if (kept) {
      clearTimeout(kept.timer);
      held.used += 1;
    }
    return kept;
  }

  /**
   * Note that a read has loaded a frame of its own, which others may wait for.
   *
   * :param url: The bridge page's address.
   */
  static useFrame(url) {
    if (!MoreTries.frames.has(url)) {
      MoreTries.frames.set(url, {free: [], used: 0, waiting: []});
    }
    MoreTries.frames.get(url).used += 1;
  }

  /**
   * Take a frame back after a read: for the next one waiting, or for KEEP_MS.
   *
   * :param url: The bridge page's address.
   * :param kept: {frame, port}; or null when the frame is gone, since it did not answer.
   */
  static leaveFrame(url, kept) {
    const held = MoreTries.frames.get(url);
    if (!held) {
      return;
    }
    held.used -= 1;
    const next = held.waiting.shift();
    if (next) {
      next(kept);
    } else if (kept) {
      const entry = {frame: kept.frame, port: kept.port, timer: null};
      entry.timer = setTimeout(() => MoreTries.dropFrame(held, entry), MoreTries.KEEP_MS);
      entry.timer.unref?.();
      held.free.push(entry);
    }
  }

  /**
   * Take a free frame off the page.
   */
  static dropFrame(held, entry) {
    clearTimeout(entry.timer);
    held.free = held.free.filter((other) => other !== entry);
    entry.port.close();
    entry.frame.remove();
  }

  /**
   * Take a site's free frames off the page: its files have changed, as the visitor's shop's do when
   * it is saved.
   *
   * :param folder: The start of the site's addresses.
   */
  static dropFrames(folder) {
    for (const [url, held] of MoreTries.frames) {
      if (url.startsWith(folder)) {
        [...held.free].forEach((entry) => MoreTries.dropFrame(held, entry));
      }
    }
  }

  /**
   * Fetch a file, and again when it does not come whole in time, when the connection fails or
   * when the server fails (5xx). Any other answer is the site's own and is given at once. A
   * request that is not a GET, or that has a time limit of its own, goes as it is, once.
   *
   * :param url: The file's address.
   * :param init: fetch's options.
   * :return: A promise of the Response, its body already here.
   * :raises Error: What the last try failed with.
   */
  static async fetch(url, init = {}) {
    if (init.signal || (init.method && init.method !== "GET")) {
      return globalThis.fetch(url, init);
    }
    const {href} = new URL(String(url), globalThis.document?.baseURI || globalThis.location?.href);
    const tries = MoreTries.fileTries(href);
    for (const [index, limit] of tries.entries()) {
      const last = index === tries.length - 1;
      try {
        const since = Date.now();
        const response = await MoreTries.within(url, init, limit);
        MoreTries.files.push({origin: new URL(href).origin, ms: Date.now() - since});
        MoreTries.files.splice(0, MoreTries.files.length - 40);
        if (last || response.status < 500) {
          return response;
        }
      } catch (error) {
        if (last) {
          throw error;
        }
      }
    }
    return undefined;
  }

  /**
   * Fetch a file once, with its whole body, within a time limit.
   *
   * :param url: The file's address.
   * :param init: fetch's options.
   * :param limit: The limit, in milliseconds.
   * :return: A promise of the Response.
   * :raises Error: "No answer in time from …" when the time is up, or fetch's own error.
   */
  static async within(url, init, limit) {
    const controller = new AbortController();
    let timer;
    const late = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`No answer in time from ${url}`));
        controller.abort();
      }, limit);
    });
    const whole = async () => {
      const response = await globalThis.fetch(url, {...init, signal: controller.signal});
      if (!response.body) {
        return response;
      }
      return new Response(await response.arrayBuffer(), {status: response.status, statusText: response.statusText, headers: response.headers});
    };
    try {
      return await Promise.race([whole(), late]);
    } finally {
      clearTimeout(timer);
    }
  }
}
