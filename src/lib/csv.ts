/**
 * CSV, for exports an operator opens in a spreadsheet.
 *
 * Two things this does that a `join(',')` does not.
 *
 * **Quoting.** A customer called "Okafor, Ada" or an address with a newline in
 * it silently shifts every column to its right. Values are quoted whenever
 * they contain a comma, a quote or a line break, and embedded quotes are
 * doubled, per RFC 4180.
 *
 * **Formula injection.** A spreadsheet treats a cell beginning `=`, `+`, `-`,
 * `@`, tab or carriage return as a formula, so a customer who names themselves
 * `=HYPERLINK("http://evil","click")` — or, more plainly, any note beginning
 * with a minus sign — becomes executable content in the restaurant owner's
 * Excel. Those cells are prefixed with an apostrophe, which spreadsheets strip
 * on display and treat as text. The data here is attacker-supplied: customers
 * type their own names.
 */

/** Characters a spreadsheet reads as the start of a formula. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return '';

  let text = String(value);

  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

/**
 * Build a CSV document from a header row and body rows.
 *
 * CRLF line endings and a UTF-8 BOM, because the common destination is Excel
 * on Windows: without the BOM it renders `Ada Nwosu` fine but mangles every
 * non-ASCII name and every currency symbol that is not a dollar.
 */
export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[]
): string {
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map(row => row.map(escapeCell).join(',')),
  ];

  return `﻿${lines.join('\r\n')}\r\n`;
}

/** A filename-safe stamp, e.g. `2026-09-14`. */
export function csvDateStamp(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
