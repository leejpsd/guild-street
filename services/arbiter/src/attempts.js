// The attempt counter behind the arbiter's limit on repeated settlements.
//
// The interface is two methods:
//
//   take(key, nowMs, fingerprint?, count?) -> Promise<{allowed, remaining, retryAt, repeat}>
//   peek(key, nowMs, fingerprint?, count?) -> Promise<{allowed, remaining, retryAt, repeat}>
//
// take records one attempt for key at nowMs when the key is under its limit, and says
// whether the attempt is allowed, how many remain in the window and, when refused, the
// time (milliseconds) at which the oldest attempt leaves the window. peek answers what
// take would answer and records nothing, so a caller can refuse early without counting.
//
// count is how many attempts one call stands for (1 by default): all of them fit, or none is
// recorded. A count above the limit stands for the whole limit. Refused, remaining is how
// many are left, which may be some, and retryAt is when enough of them have left the window.
//
// The fingerprint is optional. With one, the counter counts different questions rather
// than requests: an attempt whose fingerprint is already in the key's window is a repeat
// (repeat: true). It is allowed, even when the key is at its limit, and records nothing,
// so its time stays the first one. Without a fingerprint every attempt counts. The
// counter keeps the fingerprint as it is given; the arbiter's core gives a keyed hash
// (settle.js, requestFingerprint), so the record holds no value from the request.
//
// MemoryAttemptCounter keeps the counts in this process. A stateless deployment, such as
// a serverless function, needs one shared store with an atomic increment and an expiry:
// for example Redis INCR with EXPIRE on the key, a Cloudflare Durable Object per key, or a
// DynamoDB item updated with a condition and a TTL, each holding the key's fingerprints
// and their times (a Redis sorted set, or a list on the item). The key and the
// fingerprints are already hashes, so the store learns nothing about the team, the scope
// or the request.

/**
 * A sliding-window counter in memory.
 */
export class MemoryAttemptCounter {
  /**
   * :param options: {limit, windowMs, maxKeys}. maxKeys bounds memory. When that many keys
   *   are in their window, a new key is refused rather than an old one forgotten, so
   *   flooding the counter cannot reset anyone's count.
   */
  constructor(options = {}) {
    this.limit = options.limit === undefined ? 3 : options.limit;
    this.windowMs = options.windowMs === undefined ? 24 * 3600000 : options.windowMs;
    this.maxKeys = options.maxKeys === undefined ? 100000 : options.maxKeys;
    // key -> [{time, fingerprint}], oldest first. fingerprint is null when none was given.
    this.attempts = new Map();
  }

  /**
   * Drop the attempts that left the window.
   *
   * :param nowMs: The time.
   */
  prune(nowMs) {
    for (const [key, times] of this.attempts) {
      const kept = times.filter((entry) => entry.time > nowMs - this.windowMs);
      if (kept.length) {
        this.attempts.set(key, kept);
      } else {
        this.attempts.delete(key);
      }
    }
  }

  /**
   * Say whether an attempt would be allowed, and record it when asked to.
   *
   * :param key: The key.
   * :param nowMs: The time, in milliseconds.
   * :param record: Whether to record an allowed attempt.
   * :param fingerprint: The attempt's fingerprint, or null. An attempt whose fingerprint
   *   is already in the window is a repeat: allowed, and not recorded again.
   * :param count: How many attempts this one stands for.
   * :return: {allowed, remaining, retryAt, repeat}. retryAt is null when allowed.
   */
  check(key, nowMs, record, fingerprint = null, count = 1) {
    const wanted = Math.min(count, this.limit) || 1;
    let times = (this.attempts.get(key) || []).filter((entry) => entry.time > nowMs - this.windowMs);
    if (fingerprint !== null && times.some((entry) => entry.fingerprint === fingerprint)) {
      this.attempts.set(key, times);
      return {allowed: true, remaining: Math.max(this.limit - times.length, 0), retryAt: null, repeat: true};
    }
    if (!this.attempts.has(key) && this.attempts.size >= this.maxKeys) {
      this.prune(nowMs);
      if (this.attempts.size >= this.maxKeys) {
        return {allowed: false, remaining: 0, retryAt: nowMs + this.windowMs, repeat: false};
      }
    }
    if (times.length + wanted > this.limit) {
      if (this.attempts.has(key)) {
        this.attempts.set(key, times);
      }
      const leaving = times[times.length + wanted - this.limit - 1];
      return {allowed: false, remaining: Math.max(this.limit - times.length, 0), retryAt: (leaving ? leaving.time : nowMs) + this.windowMs, repeat: false};
    }
    if (!record) {
      return {allowed: true, remaining: this.limit - times.length - wanted, retryAt: null, repeat: false};
    }
    times = times.concat(Array.from({length: wanted}, () => ({time: nowMs, fingerprint: fingerprint})));
    this.attempts.set(key, times);
    return {allowed: true, remaining: this.limit - times.length, retryAt: null, repeat: false};
  }

  /**
   * Record an attempt if the key is under its limit.
   *
   * :param key: The key, such as a hash of the team and the kinds of work.
   * :param nowMs: The time, in milliseconds.
   * :param fingerprint: Optional: a hash of the whole question. A repeat of a fingerprint
   *   already in the window is allowed and not recorded.
   * :param count: Optional: how many attempts this one stands for.
   * :return: {allowed, remaining, retryAt, repeat}. retryAt is null when allowed.
   */
  async take(key, nowMs, fingerprint = null, count = 1) {
    return this.check(key, nowMs, true, fingerprint, count);
  }

  /**
   * Say what take() would answer, without recording anything.
   *
   * :param key: The key.
   * :param nowMs: The time.
   * :param fingerprint: Optional, as for take().
   * :param count: Optional, as for take().
   * :return: {allowed, remaining, retryAt, repeat}: remaining is what would be left after taking.
   */
  async peek(key, nowMs, fingerprint = null, count = 1) {
    return this.check(key, nowMs, false, fingerprint, count);
  }
}
