/**
 * Compares two semantic versions and returns -1, 0 or 1.
 *
 * - A version is MAJOR.MINOR.PATCH, optionally followed by -PRERELEASE and
 *   +BUILD, which are dot-separated identifiers of letters, digits and dashes.
 * - Numbers have no leading zeros. That goes for numeric prerelease identifiers
 *   too, but not for build identifiers.
 * - A prerelease comes before its release. Prereleases compare identifier by
 *   identifier: numeric ones as numbers, others in ASCII order, and numeric
 *   before the rest. If all are equal, the one with more identifiers is higher.
 * - Build metadata is ignored.
 *
 * Throws a TypeError for an invalid version.
 */
export function compare(a, b) {
  throw new Error("not implemented");
}

/**
 * Tells whether a version is in a range.
 *
 * A range is one or more sets joined by ||. A set is comparators separated by
 * whitespace, all of which have to match, or a single hyphen range. An empty
 * set matches like *. Versions in a range can be partial: a part may be left
 * out or written as x, X or *, and then so are the parts after it.
 *
 *   1.2.3, =1.2.3    exactly that version. Partial: any version that fits, so
 *                    1.2 is >=1.2.0 <1.3.0
 *   > >= < <=        a missing part means every version that fits, so >1.2 is
 *                    >=1.3.0, and <=1.2 is <1.3.0. >* and <* match nothing
 *   ~1.2.3           >=1.2.3 <1.3.0. Without a minor version, ~1 is 1.x
 *   ^1.2.3           no change to the leftmost non-zero part: ^1.2.3 is <2.0.0,
 *                    ^0.2.3 is <0.3.0, ^0.0.3 is <0.0.4. When that part is
 *                    missing, the last one present may not change, so ^0.0 is
 *                    <0.1.0 and ^0 is <1.0.0
 *   1.2 - 2.3        >=1.2.0 <2.4.0, and 1.2.3 - 2.3.4 is >=1.2.3 <=2.3.4.
 *                    There is always whitespace around the hyphen
 *
 * A prerelease version only matches a set if it satisfies it and one of the
 * versions written in that set has a prerelease and the same MAJOR.MINOR.PATCH.
 * So 1.2.3-beta.2 matches >=1.2.3-beta.1, but 1.2.4-beta.2 does not, and
 * 2.0.0-rc.1 does not match ^1.2.3-beta.
 *
 * There can be whitespace between an operator and its version. Throws a
 * TypeError for an invalid version or range.
 */
export function satisfies(version, range) {
  throw new Error("not implemented");
}
