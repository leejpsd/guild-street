// N9 (pre-deploy QA 12/17): the street's Tab order follows the screen, top to bottom and left to
// right. No DOM: street.js measures what is on the picture and moves the elements; Node tests
// (tests/predeploy-1217.test.mjs) check the rule.
//
// The rule, for boxes laid over a picture (not in lines of text): the boxes are read in rows. A row
// starts with the highest box not yet read, and holds every box whose top is above that first
// box's foot (they stand side by side); a row is read left to right, then the next row. A box that
// only starts below the first box's foot starts the next row, so a tall box cannot pull a whole
// column into its row.

/**
 * The order to read boxes in: rows from the top, each row left to right.
 *
 * :param items: [{key, top, bottom, left}], in any order (CSS pixels, as getBoundingClientRect()).
 * :return: The keys, in reading order.
 */
export function readingOrder(items) {
  const sorted = [...items].sort((a, b) => (a.top - b.top) || (a.left - b.left));
  const rows = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && it.top < row.foot) row.items.push(it);
    else rows.push({ foot: it.bottom, items: [it] });
  }
  return rows.flatMap((row) => row.items.sort((a, b) => (a.left - b.left) || (a.top - b.top)).map((it) => it.key));
}
