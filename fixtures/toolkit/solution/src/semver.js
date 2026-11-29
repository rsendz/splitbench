const NUMBER = "0|[1-9]\\d*";
const PRERELEASE = `(?:-((?:${NUMBER}|\\d*[a-zA-Z-][\\da-zA-Z-]*)(?:\\.(?:${NUMBER}|\\d*[a-zA-Z-][\\da-zA-Z-]*))*))?`;
const BUILD = "(?:\\+[\\da-zA-Z-]+(?:\\.[\\da-zA-Z-]+)*)?";
const PART = `(${NUMBER}|[xX*])`;
const VERSION = new RegExp(`^(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})${PRERELEASE}${BUILD}$`);
const PARTIAL = new RegExp(`^${PART}(?:\\.${PART}(?:\\.${PART}${PRERELEASE}${BUILD})?)?$`);

function parse(text) {
  const match = typeof text === "string" && VERSION.exec(text);
  if (!match) throw new TypeError(`Invalid version: ${text}`);
  return { parts: match.slice(1, 4).map(Number), pre: match[4]?.split(".") ?? [] };
}

/** Parts after a missing one are missing too. */
function parsePartial(text) {
  const match = PARTIAL.exec(text);
  if (!match) throw new TypeError(`Invalid range: ${text}`);
  const parts = [];
  for (const part of match.slice(1, 4)) {
    if (part === undefined || /[xX*]/.test(part)) break;
    parts.push(Number(part));
  }
  return { parts, pre: parts.length === 3 ? (match[4]?.split(".") ?? []) : [] };
}

const sign = (n) => (n > 0 ? 1 : n < 0 ? -1 : 0);

function compareIdentifiers(a, b) {
  const [aNumeric, bNumeric] = [a, b].map((id) => /^\d+$/.test(id));
  if (aNumeric && bNumeric) return sign(Number(a) - Number(b));
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareParsed(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a.parts[i] !== b.parts[i]) return sign(a.parts[i] - b.parts[i]);
  }
  if (a.pre.length === 0 || b.pre.length === 0) return sign(b.pre.length - a.pre.length);
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const order = compareIdentifiers(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  return sign(a.pre.length - b.pre.length);
}

export function compare(a, b) {
  return compareParsed(parse(a), parse(b));
}

const release = (parts) => ({ parts: [0, 1, 2].map((i) => parts[i] ?? 0), pre: [] });
/** Lower than any version with these numbers, prereleases included. */
const below = (parts) => ({ ...release(parts), pre: ["0"] });
const bump = (parts, index) => parts.slice(0, index + 1).map((n, i) => (i === index ? n + 1 : n));
const lowest = (v) => (v.parts.length === 3 ? v : release(v.parts));

const NOTHING = [["<", below([0])]];

/** Turns one comparator into [operator, version] pairs. */
function expand(operator, v) {
  const { parts } = v;
  const full = parts.length === 3;
  if (parts.length === 0) return operator === ">" || operator === "<" ? NOTHING : [];
  const next = () => bump(parts, parts.length - 1);
  switch (operator) {
    case "^": {
      const firstNonZero = parts.findIndex((n) => n > 0);
      const fixed = firstNonZero < 0 ? parts.length - 1 : firstNonZero;
      return [[">=", lowest(v)], ["<", below(bump(parts, fixed))]];
    }
    case "~":
      return [[">=", lowest(v)], ["<", below(bump(parts, Math.min(1, parts.length - 1)))]];
    case ">":
      return full ? [[">", v]] : [[">=", release(next())]];
    case "<=":
      return full ? [["<=", v]] : [["<", below(next())]];
    case "<":
      return full ? [["<", v]] : [["<", below(parts)]];
    case ">=":
      return [[">=", lowest(v)]];
    default:
      return full ? [["=", v]] : [[">=", lowest(v)], ["<", below(next())]];
  }
}

function parseSet(text) {
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  const comparators = hyphen
    ? [[">=", hyphen[1]], ["<=", hyphen[2]]]
    : text
        .replace(/([<>]=?|=|~|\^)\s+/g, "$1")
        .split(/\s+/)
        .filter(Boolean)
        .map((item) => /^([<>]=?|=|~|\^)?(.*)$/.exec(item).slice(1));
  const versions = comparators.map(([operator, version]) => [operator, parsePartial(version)]);
  return {
    tests: versions.flatMap(([operator, version]) => expand(operator, version)),
    prereleases: versions.map(([, version]) => version).filter((v) => v.pre.length > 0),
  };
}

const TESTS = {
  "=": (order) => order === 0,
  ">": (order) => order > 0,
  ">=": (order) => order >= 0,
  "<": (order) => order < 0,
  "<=": (order) => order <= 0,
};

export function satisfies(version, range) {
  const v = parse(version);
  const sets = range.split("||").map((text) => parseSet(text.trim()));
  return sets.some(
    ({ tests, prereleases }) =>
      tests.every(([operator, bound]) => TESTS[operator](compareParsed(v, bound))) &&
      (v.pre.length === 0 ||
        prereleases.some((p) => p.parts.every((n, i) => n === v.parts[i]))),
  );
}
