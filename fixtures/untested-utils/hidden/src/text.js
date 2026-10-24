/** Turns a title into a URL slug: "Crème Brûlée!" becomes "creme-brulee". */
export function slugify(title) {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Shortens text to at most `max` characters, ellipsis included. Cuts at a word
 * boundary when there is one.
 */
export function truncate(text, max) {
  if (max < 1) throw new RangeError("max must be at least 1");
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const UNITS = { s: 1, m: 60, h: 3600, d: 86400 };

/** Reads durations such as "1h 30m" into seconds. Throws on anything else. */
export function parseDuration(text) {
  const parts = text.trim().split(/\s+/);
  let seconds = 0;
  for (const part of parts) {
    const match = /^(\d+)([smhd])$/.exec(part);
    if (!match) throw new SyntaxError(`Invalid duration: "${text}"`);
    seconds += Number(match[1]) * UNITS[match[2]];
  }
  return seconds;
}
