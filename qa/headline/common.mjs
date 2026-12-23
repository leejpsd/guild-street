// Small helpers shared by the two headline measurements: a seeded random generator, order
// statistics and Markdown tables. No network, no clock, no keys.
import { mkdir, writeFile } from "node:fs/promises";

/**
 * The repository root.
 */
export const ROOT = new URL("../../", import.meta.url);

/**
 * Draws repeatable random values (mulberry32, as services/arbiter/tests/property.test.mjs).
 */
export class Draw {
  constructor(seed) {
    this.state = seed >>> 0;
  }

  /**
   * :return: A number in [0, 1).
   */
  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * :return: A whole number from min to max, both included.
   */
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }

  chance(probability) {
    return this.next() < probability;
  }
}

/**
 * A percentile of a list (nearest rank).
 *
 * :param values: The numbers, in any order.
 * :param p: From 0 to 100.
 * :return: The value, or null for an empty list.
 */
export function percentile(values, p) {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/**
 * Round for the results files.
 */
export function round(value, digits = 3) {
  return value === null || value === undefined ? null : Number(value.toFixed(digits));
}

/**
 * Write a Markdown table.
 *
 * :param head: The column names.
 * :param rows: The rows, each a list of cells.
 * :return: The table.
 */
export function table(head, rows) {
  const line = (cells) => `| ${cells.map((cell) => String(cell === null || cell === undefined ? "-" : cell).replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(head), `|${head.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
}

/**
 * Write a results file under qa/headline/results/.
 */
export async function save(name, text) {
  const folder = new URL("results/", import.meta.url);
  await mkdir(folder, {recursive: true});
  await writeFile(new URL(name, folder), text.endsWith("\n") ? text : `${text}\n`);
}
