// How the desk writes the figures it shows: money and dates. Code writes every figure on
// the board; no model does. Dates are "YYYY-MM-DD" strings and their day math runs in
// UTC, so daylight saving never adds or drops a day. Money is kept in whole cents, so a
// total never picks up a floating-point error.
// This file has no page code, so tests and other modules can load it.

/**
 * Writes money and dates for the board, the same way every time and for every visitor.
 */
export class Figures {
  /**
   * Short weekday names, Sunday first, as Date.getUTCDay() counts.
   */
  static DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  /**
   * Short month names, January first.
   */
  static MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /**
   * A date as the board and the member sites give it.
   */
  static ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

  /**
   * Say whether a text is a real date in YYYY-MM-DD form.
   *
   * :param text: The text.
   * :return: True for a real calendar date.
   */
  static isDate(text) {
    const match = Figures.ISO_DATE.exec(String(text));
    if (!match) {
      return false;
    }
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toISOString().slice(0, 10) === text;
  }

  /**
   * Read a YYYY-MM-DD date at midnight UTC.
   *
   * :param iso: The date.
   * :return: The date.
   */
  static toDate(iso) {
    const match = Figures.ISO_DATE.exec(iso);
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  }

  /**
   * Add whole days to a date.
   *
   * :param iso: The date.
   * :param days: The days to add, negative to go back.
   * :return: The new date as YYYY-MM-DD.
   */
  static addDays(iso, days) {
    const date = Figures.toDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  /**
   * Count whole days from one date to another.
   *
   * :param from: The first date.
   * :param to: The second date.
   * :return: The days, negative when to is earlier.
   */
  static daysBetween(from, to) {
    return Math.round((Figures.toDate(to) - Figures.toDate(from)) / 86400000);
  }

  /**
   * Write a date for people, such as "Tue, Dec 15, 2026": the form the member sites use.
   *
   * :param iso: The date.
   * :return: The date with its weekday.
   */
  static dayText(iso) {
    const date = Figures.toDate(iso);
    return `${Figures.DAY_NAMES[date.getUTCDay()]}, ${Figures.MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
  }

  /**
   * Give a date in both forms: the one code compares and the one people read.
   *
   * :param iso: The date.
   * :return: {date, day}.
   */
  static day(iso) {
    return {
      date: iso,
      day: Figures.dayText(iso),
    };
  }

  /**
   * Turn an amount in currency units into whole cents.
   *
   * :param amount: The amount, such as 187.5.
   * :return: The cents, such as 18750.
   */
  static cents(amount) {
    return Math.round(Number(amount) * 100);
  }

  /**
   * Write an amount of money, with cents only when it has them, such as "$1,400" or
   * "$187.50".
   *
   * :param cents: The amount in whole cents.
   * :param currency: An ISO 4217 code, such as "USD".
   * :return: The amount as people read it.
   */
  static money(cents, currency) {
    const amount = cents / 100;
    const whole = Number.isInteger(amount);
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }

  /**
   * Write a number of hours, such as "1 hour" or "20 hours".
   *
   * :param hours: The hours.
   * :return: The text.
   */
  static hours(hours) {
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }

  /**
   * Write a count of things, such as "1 condition" or "2 conditions".
   *
   * :param count: The count.
   * :param one: The word for one.
   * :param many: The word for more than one, or for none.
   * :return: The text.
   */
  static count(count, one, many) {
    return `${count} ${count === 1 ? one : many}`;
  }
}
