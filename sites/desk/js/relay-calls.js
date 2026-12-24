// What Guild Street's relay has done with the page's model calls so far: which failed, and
// whether it has answered one since. The board's notice "Can't reach the AI now" stayed up to
// the end of a run in which one call had failed and every later one was answered (QA 12/24 on
// production). js/front-door.js passes every trace event on; js/recorded-run.js words the notice.

import { ModelAccess } from "./model-access.js";

export class RelayCalls {
  constructor() {
    this.failed = 0;
    this.failedAt = 0;
    this.since = null;
    this.answered = null;
  }

  /**
   * Take one trace event of the runtime.
   *
   * A call answered counts as "answering again" by when it started, not by when its answer came,
   * since calls overlap: the visitor may ask three members while the guildmaster's last words are
   * still on their way. After a failure with no limit named (the provider's own), any call started
   * later than the failed one shows the AI answers. After one of the relay's limits, only a call
   * started once the relay had refused does: one it took just before was the last it allowed.
   *
   * :param detail: The runtime's trace event.
   * :param decision: The run's decision (ModelAccess.decide()), or null.
   * :param now: Now, in milliseconds.
   * :return: "failed" when the relay failed this call and has answered none since, "answering"
   *   when it has answered since a failure (one call later, or already when a slow failure ends),
   *   or null when the notice does not change.
   */
  take(detail, decision, now = Date.now()) {
    if (ModelAccess.relayRefused(detail, decision)) {
      const started = Number(detail.startedAt) || 0;
      const from = ModelAccess.relayLimit(detail) === null ? started : started + (Number(detail.durationMs) || 0);
      this.failed += 1;
      this.failedAt = now;
      this.since = this.since === null ? from : Math.max(this.since, from);
      return this.isAnswering() ? "answering" : "failed";
    }
    if (!ModelAccess.relayAnswered(detail, decision)) {
      return null;
    }
    const before = this.isAnswering();
    this.answered = Math.max(this.answered === null ? -Infinity : this.answered, Number(detail.startedAt) || 0);
    return !before && this.isAnswering() ? "answering" : null;
  }

  /**
   * Say whether the relay has answered a call since its last failure.
   *
   * :return: True when it has; false too while nothing has failed.
   */
  isAnswering() {
    return this.since !== null && this.answered !== null && this.answered > this.since;
  }

  /**
   * Say whether the relay failed a call at or after a moment.
   *
   * :param at: The moment, in milliseconds.
   * :return: True when it did.
   */
  failedSince(at) {
    return this.failed > 0 && this.failedAt >= at;
  }
}

/**
 * The page's own record: one per page, as there is one notice.
 */
RelayCalls.page = new RelayCalls();
