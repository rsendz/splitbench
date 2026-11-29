/** `line` is a 1-based line number in the input. */
export class CsvError extends Error {
  constructor(message, line) {
    super(`${message} (line ${line})`);
    this.name = "CsvError";
    this.line = line;
  }
}

function* readRows(text, separator) {
  let at = text.startsWith("\uFEFF") ? 1 : 0;
  let line = 1;
  const lineBreak = () => (text.startsWith("\r\n", at) ? 2 : text[at] === "\n" ? 1 : 0);

  while (at < text.length) {
    if (lineBreak()) {
      at += lineBreak();
      line++;
      continue;
    }
    const row = { line, fields: [] };
    while (true) {
      let field = "";
      if (text[at] === '"') {
        const opened = line;
        at++;
        while (true) {
          if (at >= text.length) throw new CsvError("Quote is never closed", opened);
          if (text[at] === '"') {
            if (text[at + 1] !== '"') break;
            at++;
          }
          if (text[at] === "\n") line++;
          field += text[at++];
        }
        at++;
        if (at < text.length && !lineBreak() && !text.startsWith(separator, at)) {
          throw new CsvError("Unexpected text after a closing quote", line);
        }
      } else {
        while (at < text.length && !lineBreak() && !text.startsWith(separator, at)) field += text[at++];
      }
      row.fields.push(field);
      if (at >= text.length || lineBreak()) break;
      at += separator.length;
    }
    yield row;
    if (at < text.length) {
      at += lineBreak();
      line++;
    }
  }
}

export function parseCsv(text, { separator = "," } = {}) {
  const [header, ...rows] = readRows(text, separator);
  if (!header) return [];
  const names = header.fields;
  if (new Set(names).size !== names.length) throw new CsvError("Duplicate column", header.line);
  return rows.map(({ line, fields }) => {
    if (fields.length > names.length) throw new CsvError("Too many fields", line);
    return Object.fromEntries(names.map((name, i) => [name, fields[i] ?? ""]));
  });
}

export function formatCsv(rows, { separator = "," } = {}) {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (names.length === 0) return "";
  const quote = (value) => {
    const text = String(value ?? "");
    const special = text.includes(separator) || text.startsWith('"') || /[\r\n]/.test(text);
    // An empty line would be skipped when it is read back.
    const blank = text === "" && names.length === 1;
    return special || blank ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [names, ...rows.map((row) => names.map((name) => row[name]))]
    .map((fields) => fields.map(quote).join(separator))
    .join("\r\n");
}
