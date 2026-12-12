"use client";

import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn, fmtCompact, fmtPctChange, fmtPrice } from "@/lib/format";
import type { ChartData } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { ErrorNote, Skeleton } from "@/components/ui/states";

const RANGES = [
  { id: "5d", label: "5D" },
  { id: "1mo", label: "1M" },
  { id: "3mo", label: "3M" },
  { id: "6mo", label: "6M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
  { id: "5y", label: "5Y" },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const UP = "var(--color-up)";
const DOWN = "var(--color-down)";
const GRID = "var(--color-line)";
const AXIS = "var(--color-faint)";

function tickFormatter(range: RangeId) {
  return (t: number) => {
    const d = new Date(t);
    if (range === "5d") return d.toLocaleDateString("en-US", { weekday: "short" });
    if (range === "5y") return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
}

function labelFormatter(range: RangeId, t: number) {
  const d = new Date(t);
  const intraday = range === "5d" || range === "1mo";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: intraday ? undefined : "numeric",
    hour: intraday ? "numeric" : undefined,
    minute: intraday ? "2-digit" : undefined,
  });
}

export function PriceChart({
  symbol,
  defaultRange = "6mo",
  height = 300,
}: {
  symbol: string;
  defaultRange?: RangeId;
  height?: number;
}) {
  const [range, setRange] = useState<RangeId>(defaultRange);
  const { data, error, loading } = useFetch<ChartData>(
    `/api/market/chart?symbol=${encodeURIComponent(symbol)}&range=${range}`,
  );
  const gradientId = useId().replace(/:/g, "");

  const points = data?.symbol === symbol.toUpperCase() ? data.points : [];
  const first = data?.previousClose ?? points[0]?.close ?? null;
  const last = points.at(-1)?.close ?? null;
  const change = first != null && last != null ? last - first : null;
  const changePct = change != null && first ? (change / first) * 100 : null;
  const color = (change ?? 0) >= 0 ? UP : DOWN;
  const currency = data?.currency ?? "USD";
  const hasVolume = points.some((p) => (p.volume ?? 0) > 0);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          {changePct != null && (
            <span className={cn("font-semibold", change! >= 0 ? "text-up" : "text-down")}>
              {change! >= 0 ? "▲" : "▼"} {fmtPrice(Math.abs(change!), currency)} ({fmtPctChange(changePct)})
            </span>
          )}
          <span className="ml-2 text-muted">over {RANGES.find((r) => r.id === range)?.label}</span>
        </div>
        <div className="flex gap-1" role="tablist" aria-label="Chart range">
          {RANGES.map((r) => (
            <button
              key={r.id}
              role="tab"
              aria-selected={range === r.id}
              data-active={range === r.id}
              onClick={() => setRange(r.id)}
              className="chip h-7! px-2.5!"
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorNote error={error} />
      ) : loading && points.length === 0 ? (
        <div style={{ height: height + (hasVolume ? 80 : 0) }}>
          <Skeleton className="h-full w-full" />
        </div>
      ) : points.length === 0 ? (
        <div className="grid place-items-center text-sm text-muted" style={{ height }}>
          No price history for this range.
        </div>
      ) : (
        <div className={cn("transition-opacity", loading && "opacity-60")}>
          <ResponsiveContainer width="100%" height={height}>
            <AreaChart data={points} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} syncId={gradientId}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} strokeDasharray="0" vertical={false} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={tickFormatter(range)}
                stroke={AXIS}
                tick={{ fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                minTickGap={40}
                hide={hasVolume}
              />
              <YAxis
                orientation="right"
                domain={["auto", "auto"]}
                stroke={AXIS}
                tick={{ fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(v: number) => fmtCompact(v)}
              />
              {first != null && <ReferenceLine y={first} stroke={AXIS} strokeDasharray="3 4" />}
              <Tooltip
                cursor={{ stroke: "var(--color-muted)", strokeWidth: 1 }}
                content={({ active, payload }) => {
                  const p = active ? (payload?.[0]?.payload as ChartData["points"][number] | undefined) : undefined;
                  if (!p) return null;
                  return (
                    <div className="rounded-lg border border-line-strong bg-panel-2 px-3 py-2 text-xs shadow-xl">
                      <div className="text-muted">{labelFormatter(range, p.t)}</div>
                      <div className="mt-0.5 text-sm font-semibold">{fmtPrice(p.close, currency)}</div>
                      {p.volume != null && <div className="text-muted">Vol {fmtCompact(p.volume)}</div>}
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="close"
                stroke={color}
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--color-panel)" }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>

          {hasVolume && (
            <ResponsiveContainer width="100%" height={64}>
              {/* Right margin matches the price chart's y-axis width so the x positions line up. */}
              <BarChart data={points} margin={{ top: 4, right: 56, bottom: 0, left: 0 }} syncId={gradientId}>
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={tickFormatter(range)}
                  stroke={AXIS}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={40}
                />
                <Tooltip cursor={{ fill: "var(--color-panel-3)" }} content={() => null} />
                <Bar dataKey="volume" fill="var(--color-line-strong)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
          {hasVolume && <div className="text-right text-[11px] text-faint">Volume</div>}
        </div>
      )}
    </div>
  );
}
