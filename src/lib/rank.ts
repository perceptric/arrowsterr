// Fractional ranks for drag-to-order on the Content plan board: plain text keys that sort as plain ASCII, so a move
// writes one row. Keys use only 0-9 and a-z (digits sort before letters in every collation Postgres uses). The database
// makes some too (supabase/117_one_status.sql): "b", 16 digits and "1". The digits are the time a new piece was
// written, in microseconds, or its place in the site's plan for a piece older than that. So a new piece goes after the
// ones added before it, but a card someone dragged to the end of a column ("n") stays below it. No key ends in "0", so
// there is always room before and after it. Before 117, a piece got 'a0' (shared) or 'a00001', 'a00002'.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
/** A key that has run out: below every digit. */
const ENDED = -1;
const HALF = 2;

const digitOf = (s: string | null): number => {
  if (s === null) return BASE;
  return s ? DIGITS.indexOf(s[0]!) : ENDED;
};

function check(key: string | null) {
  if (key !== null && [...key].some((ch) => !DIGITS.includes(ch))) throw new Error(`rank: "${key}" holds a character outside 0-9 and a-z`);
}

/** The rest of a key after `a` (what's left of the lower key) and before `b` (what's left of the upper, null: no bound). */
function mid(a: string, b: string | null): string {
  const lo = digitOf(a);
  const hi = digitOf(b);
  if (lo === ENDED) {
    // `a` is used up: anything not empty is after it; only `b` bounds us.
    if (hi === ENDED) throw new Error("rank: nothing fits between these keys");
    if (hi > 1) return DIGITS[Math.floor(hi / HALF)]!;
    // Under a 1, a "0" here leaves the rest free; under a 0, `b` still bounds the next place.
    return `0${mid("", hi === 1 ? null : b!.slice(1))}`;
  }
  if (hi - lo > 1) return DIGITS[Math.floor((lo + hi) / HALF)]!;
  if (hi - lo === 1) return `${a[0]}${mid(a.slice(1), null)}`;
  return `${a[0]}${mid(a.slice(1), b!.slice(1))}`;
}

/**
 * A rank strictly between `a` and `b` (either may be null for the start or the end), using only 0-9 and a-z.
 * Throws when `a` is not before `b`, or when nothing can fit (b is a followed by only zeros, as "a" and "a0").
 */
export function rankBetween(a: string | null, b: string | null): string {
  check(a);
  check(b);
  if (a !== null && b !== null && a >= b) throw new Error(`rank: "${a}" is not before "${b}"`);
  return mid(a ?? "", b);
}

/** `count` ranks in order, all before `first` (null: an empty board), for cards added together at the top. */
export function ranksBefore(first: string | null, count: number): string[] {
  // The stem is below `first` in one of its digits, so anything added to it stays below too. The last "1" is so no key ends in "0".
  const stem = rankBetween(null, first);
  const width = String(count).length;
  return Array.from({ length: count }, (_, i) => `${stem}${String(i).padStart(width, "0")}1`);
}
