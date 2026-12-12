"use client";

import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import {
  cn,
  fmtCompact,
  fmtMoneyCompact,
  fmtNumber,
  fmtPctChange,
  fmtPrice,
  fmtRatio,
  trendClass,
} from "@/lib/format";
import type { AssetSummary } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { PriceChart } from "@/components/charts/price-chart";
import { Badge } from "@/components/ui/badge";
import { ErrorNote, Skeleton } from "@/components/ui/states";

export function AssetPanel({ symbol, onAddToPipeline }: { symbol: string; onAddToPipeline: (ticker: string) => void }) {
  const { data: a, error } = useFetch<AssetSummary>(`/api/market/summary?symbol=${encodeURIComponent(symbol)}`);
  const current = a?.symbol === symbol.toUpperCase() ? a : undefined;
  const isEquity = current?.quoteType === "EQUITY";

  return (
    <section className="card p-5">
      {error ? (
        <ErrorNote error={error} />
      ) : !current ? (
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-10 w-40" />
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-muted">{current.symbol}</span>
              {current.exchange && <Badge>{current.exchange}</Badge>}
              {current.quoteType && <Badge>{current.quoteType.toLowerCase()}</Badge>}
            </div>
            <h2 className="mt-1 truncate text-xl font-bold">{current.name}</h2>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="text-3xl font-semibold tracking-tight">
                {fmtPrice(current.price, current.currency ?? "USD")}
              </span>
              <span className={cn("text-base font-semibold", trendClass(current.change))}>
                {current.change != null && current.change > 0 ? "+" : ""}
                {fmtNumber(current.change)} ({fmtPctChange(current.changePercent)})
              </span>
            </div>
            {(current.sector || current.industry) && (
              <div className="mt-1 text-sm text-muted">
                {[current.sector, current.industry].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            {isEquity && (
              <>
                <button className="btn btn-secondary btn-sm" onClick={() => onAddToPipeline(current.symbol)}>
                  <Plus className="size-4" /> Pipeline
                </button>
                <Link href={`/companies/${encodeURIComponent(current.symbol)}`} className="btn btn-primary btn-sm">
                  Research <ArrowUpRight className="size-4" />
                </Link>
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-5">
        <PriceChart key={symbol} symbol={symbol} />
      </div>

      {current && (
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 text-sm sm:grid-cols-4">
          <Stat label="Market cap" value={fmtMoneyCompact(current.marketCap)} />
          <Stat
            label="52-wk range"
            value={
              current.fiftyTwoWeekLow != null
                ? `${fmtNumber(current.fiftyTwoWeekLow)} – ${fmtNumber(current.fiftyTwoWeekHigh)}`
                : "—"
            }
          />
          <Stat label="Volume" value={fmtCompact(current.volume)} />
          <Stat label="Avg volume" value={fmtCompact(current.avgVolume)} />
          <Stat label="Float" value={fmtCompact(current.floatShares)} />
          <Stat label="Short % float" value={fmtRatio(current.shortPercentOfFloat)} />
          <Stat label="P/E (ttm)" value={fmtNumber(current.trailingPE)} />
          <Stat label="Beta" value={fmtNumber(current.beta)} />
        </dl>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 truncate font-semibold">{value}</dd>
    </div>
  );
}
