/**
 * Where a price sits inside its 52-week range, as a fraction from 0 to 1:
 * (price − 52-week low) ÷ (52-week high − 52-week low). 0 = at the low, 1 = at the high.
 * Plain arithmetic done in code (no AI). Null when any input is missing or the range has no width.
 * A price outside the range (the day's move beyond a stale high or low) is held to 0 or 1.
 */
export function rangePosition(price: number | null | undefined, low: number | null | undefined, high: number | null | undefined): number | null {
  if (price == null || low == null || high == null || !(high > low)) return null;
  return Math.min(1, Math.max(0, (price - low) / (high - low)));
}
