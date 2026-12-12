"use client";

import { useEffect } from "react";
import { fmtNumber, fmtPctChange } from "@/lib/format";
import type { QuoteLite } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { Metric } from "@/components/ui/metric";
import { ErrorNote, Skeleton } from "@/components/ui/states";

const INDICES = [
  { symbol: "^GSPC", label: "S&P 500" },
  { symbol: "^IXIC", label: "Nasdaq" },
  { symbol: "^RUT", label: "Russell 2000" },
  { symbol: "^NBI", label: "Nasdaq Biotech" },
  { symbol: "^VIX", label: "VIX" },
  { symbol: "^TNX", label: "10Y Treasury" },
];

/** Headline market tiles. Small caps, biotech and volatility drive ATM issuance windows. */
export function MarketStrip({ onSelect }: { onSelect: (symbol: string) => void }) {
  const { data, error, reload } = useFetch<QuoteLite[]>(
    `/api/market/quote?symbols=${encodeURIComponent(INDICES.map((i) => i.symbol).join(","))}`,
  );

  useEffect(() => {
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [reload]);

  if (error) return <ErrorNote error={error} />;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {INDICES.map((idx) => {
        const q = data?.find((d) => d.symbol === idx.symbol);
        if (!data) return <Skeleton key={idx.symbol} className="h-[104px]" />;
        return (
          <button key={idx.symbol} className="text-left" onClick={() => onSelect(idx.symbol)}>
            <Metric
              label={idx.label}
              value={idx.symbol === "^TNX" ? `${fmtNumber(q?.price)}%` : fmtNumber(q?.price)}
              delta={fmtPctChange(q?.changePercent)}
              deltaValue={q?.changePercent}
              className="transition-colors hover:border-line-strong"
            />
          </button>
        );
      })}
    </div>
  );
}
