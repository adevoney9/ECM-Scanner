import { cn, fmtNumber } from "@/lib/format";
import { rangePosition } from "@/lib/range";

/** Higher in the range is better: green in the top quarter, blue upper-middle, amber lower-middle, red near the low. */
function tone(p: number) {
  if (p >= 75) return { text: "text-up", bar: "bg-up" };
  if (p >= 50) return { text: "text-info", bar: "bg-info" };
  if (p >= 25) return { text: "text-warn", bar: "bg-warn" };
  return { text: "text-down", bar: "bg-down" };
}

/**
 * Position in the 52-week range, (price − low) ÷ (high − low): "62% of 52-wk range" with a bar.
 * 0% = at the 52-week low, 100% = at the 52-week high. `compact` drops the words for tight table cells.
 */
export function RangeGauge({
  price,
  low,
  high,
  compact,
  className,
}: {
  price: number | null | undefined;
  low: number | null | undefined;
  high: number | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  const frac = rangePosition(price, low, high);
  if (frac == null) return <span className="text-faint">—</span>;
  const p = frac * 100;
  const t = tone(p);
  const usd = (n: number) => `$${fmtNumber(n, n < 1 ? 4 : 2)}`;
  return (
    <span
      className={cn("inline-flex flex-col items-start gap-0.5", className)}
      title={`Price ${usd(price!)} in a 52-week range of ${usd(low!)} (low) to ${usd(high!)} (high): ${fmtNumber(p, 0)}% of the way up from the low`}
    >
      <span className={cn("font-semibold tabular-nums", t.text)}>
        {fmtNumber(p, 0)}%{!compact && <span className="ml-1 font-normal text-faint">of 52-wk range</span>}
      </span>
      <span className="block h-1 w-full min-w-14 overflow-hidden rounded-full bg-panel-3">
        <span className={cn("block h-full rounded-full", t.bar)} style={{ width: `${p}%` }} />
      </span>
    </span>
  );
}
