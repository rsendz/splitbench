const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const FIELDS = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12, names: MONTHS, offset: 1 },
  { min: 0, max: 7, stepMax: 6, names: DAYS, offset: 0 },
];

// Leap days are up to eight years apart, as from 2096 to 2104.
const MAX_YEARS = 9;

function parseField(text, { min, max, stepMax = max, names = [], offset = 0 }) {
  const invalid = () => new SyntaxError(`Invalid cron field: "${text}"`);
  const read = (token) => {
    const named = names.indexOf(token.toLowerCase());
    const value = named >= 0 ? named + offset : /^\d+$/.test(token) ? Number(token) : Number.NaN;
    if (!(value >= min && value <= max)) throw invalid();
    return value;
  };
  const values = new Set();
  for (const part of text.split(",")) {
    const [range, step, ...more] = part.split("/");
    if (more.length > 0 || (step !== undefined && !/^\d+$/.test(step))) throw invalid();
    const by = step === undefined ? 1 : Number(step);
    if (by === 0) throw invalid();
    let from = min;
    let to = stepMax;
    if (range !== "*") {
      const ends = range.split("-");
      if (ends.length > 2) throw invalid();
      from = read(ends[0]);
      if (ends.length === 2) to = read(ends[1]);
      else if (step === undefined) to = from;
      if (from > to && !(ends.length === 1 && step !== undefined)) throw invalid();
    }
    values.add(from);
    for (let value = from; value <= to; value += by) values.add(value);
  }
  return values;
}

export function nextRun(expression, after) {
  const texts = expression.trim().split(/\s+/);
  if (texts.length !== FIELDS.length) throw new SyntaxError(`Invalid cron expression: "${expression}"`);
  const [minutes, hours, days, months, weekdays] = texts.map((text, i) => parseField(text, FIELDS[i]));
  if (weekdays.has(7)) weekdays.add(0);
  const either = !texts[2].startsWith("*") && !texts[4].startsWith("*");

  const start = new Date(Math.floor(after.getTime() / 60_000) * 60_000 + 60_000);
  const day = new Date(start);
  day.setUTCHours(0, 0, 0, 0);
  const lastYear = day.getUTCFullYear() + MAX_YEARS;
  const ordered = (set) => [...set].sort((a, b) => a - b);

  for (; day.getUTCFullYear() <= lastYear; day.setUTCDate(day.getUTCDate() + 1)) {
    if (!months.has(day.getUTCMonth() + 1)) continue;
    const inMonth = days.has(day.getUTCDate());
    const inWeek = weekdays.has(day.getUTCDay());
    if (!(either ? inMonth || inWeek : inMonth && inWeek)) continue;
    for (const hour of ordered(hours)) {
      for (const minute of ordered(minutes)) {
        const time = new Date(day);
        time.setUTCHours(hour, minute);
        if (time >= start) return time;
      }
    }
  }
  return null;
}
