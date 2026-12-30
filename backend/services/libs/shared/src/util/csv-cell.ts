// Spreadsheet apps treat a cell starting with = + - @ (or tab / CR) as a formula, so a
// user-entered value such as =HYPERLINK(...) would run when the export is opened.
const FORMULA_START = /^[=+\-@\t\r]/;
// Plain numbers are left alone, negative ones included: carbon data has many.
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/;

/** Neutralises a formula by prefixing ' so the spreadsheet shows it as text. */
export function neutraliseFormula(text: string): string {
  return FORMULA_START.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;
}

/** One CSV cell: formula neutralised, quoted, embedded quotes doubled. */
export function toCsvCell(value: unknown): string {
  const text = value === undefined || value === null ? "" : String(value);
  return `"${neutraliseFormula(text).replace(/"/g, '""')}"`;
}
