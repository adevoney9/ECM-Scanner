import { cn, fmtNumber } from "@/lib/format";

/** Where the stock sits versus its 52-week high, as a percentage (100 = at the high). */
export function pctOfHigh(price: number | null | undefined, high: number | null | undefined): number | null {
  if (price == null || high == null || high <= 0) return null;
  return Math.min(100, (price / high) * 100);
}

/** Closer to the high is better: green near it, blue in the upper-middle, amber below that, red far below. */
function tone(p: number) {
  if (p >= 90) return { text: "text-up", bar: "bg-up" };
  if (p >= 70) return { text: "text-info", bar: "bg-info" };
  if (p >= 50) return { text: "text-warn", bar: "bg-warn" };
  return { text: "text-down", bar: "bg-down" };
}

/** "87% of 52-wk high" with a small bar. `compact` drops the words for tight table cells. */
export function HighGauge({
  price,
  high,
  compact,
  className,
}: {
  price: number | null | undefined;
  high: number | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  const p = pctOfHigh(price, high);
  if (p == null) return <span className="text-faint">—</span>;
  const t = tone(p);
  return (
    <span
      className={cn("inline-flex flex-col items-start gap-0.5", className)}
      title={`Price $${fmtNumber(price!, 2)} vs 52-week high $${fmtNumber(high!, 2)} (${p >= 100 ? "at the high" : `${fmtNumber(100 - p, 0)}% below it`})`}
    >
      <span className={cn("font-semibold tabular-nums", t.text)}>
        {fmtNumber(p, 0)}%{!compact && <span className="ml-1 font-normal text-faint">of 52-wk high</span>}
      </span>
      <span className="block h-1 w-full min-w-14 overflow-hidden rounded-full bg-panel-3">
        <span className={cn("block h-full rounded-full", t.bar)} style={{ width: `${p}%` }} />
      </span>
    </span>
  );
}
