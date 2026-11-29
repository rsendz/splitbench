/** `line` is a 1-based line number in the input. */
export class CsvError extends Error {
  constructor(message, line) {
    super(`${message} (line ${line})`);
    this.name = "CsvError";
    this.line = line;
  }
}

/**
 * Parses CSV into one object per row, keyed by the header row.
 *
 * - Lines end in LF or CRLF. The line break after the last row is optional.
 * - A byte order mark at the start is dropped.
 * - Lines with no characters at all are skipped. A line holding only "" is not
 *   blank: it is a row with one empty field.
 * - A field that starts with a double quote runs to the matching closing quote.
 *   It can hold separators, line breaks (kept as they are) and doubled quotes,
 *   which stand for one quote. In other fields, a quote is an ordinary character.
 * - Spaces are part of the field.
 * - Fields missing at the end of a row are "".
 * - Input without a header row gives [].
 *
 * Throws a CsvError with the line where:
 * - a row with more fields than the header starts
 * - a quoted field that is never closed opens
 * - something other than a separator or line break follows a closing quote
 * - the header row starts, if it names a column twice
 */
export function parseCsv(text, { separator = "," } = {}) {
  throw new Error("not implemented");
}

/**
 * Writes objects as CSV, with CRLF between lines and none at the end.
 *
 * - Columns are the keys of all rows, in the order they are first seen.
 * - null, undefined and missing values become empty fields. Anything else goes
 *   through String().
 * - Fields are quoted only when parsing them back would otherwise give a
 *   different result.
 * - No rows gives "".
 */
export function formatCsv(rows, { separator = "," } = {}) {
  throw new Error("not implemented");
}
