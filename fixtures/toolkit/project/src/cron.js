/**
 * Returns the first time after `after` that matches a cron expression, as a
 * Date on a whole minute. Strictly after: a match at `after` itself does not
 * count. Everything is in UTC. Returns null if the expression never matches,
 * such as February 30.
 *
 * An expression has five fields separated by whitespace:
 *
 *   minute 0-59, hour 0-23, day of month 1-31, month 1-12, day of week 0-7
 *
 * - Days of the week start at Sunday, which is both 0 and 7.
 * - Months and days of the week also accept three-letter English names, in any
 *   case, wherever a number is allowed.
 * - A field is a comma-separated list of: *, a value, or a range a-b.
 * - Any of these can be followed by /n to take every nth value, counting from
 *   the start of the range. A single value with a step runs to the field's
 *   maximum, so 10/20 in the minutes is 10, 30 and 50. For days of the week that
 *   maximum is 6.
 * - When day of month and day of week are both restricted, a day matches if
 *   either does. A field that begins with * does not count as restricted, even
 *   with a step. If either one is unrestricted, a day has to match both.
 *
 * Throws a SyntaxError for anything else, including values out of bounds, a
 * range that runs backwards and a step of 0.
 */
export function nextRun(expression, after) {
  throw new Error("not implemented");
}
