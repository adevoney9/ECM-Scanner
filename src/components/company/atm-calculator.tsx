"use client";

import { useEffect, useState } from "react";
import { fmtCompact, fmtMoneyCompact, fmtNumber } from "@/lib/format";
import type { AssetSummary } from "@/lib/types";
import { Card } from "@/components/ui/card";

const FEE_KEY = "ecm.calc.feePct";
const RATE_KEY = "ecm.calc.ratePct";

/**
 * "Is this deal worth my time?": how long a raise takes to sell at a given share of daily volume, and what it pays.
 * Volume and price come from Yahoo Finance. Participation rate and fee are assumptions the banker sets (and are remembered).
 */
export function AtmCalculator({ summary }: { summary?: AssetSummary }) {
  const price = summary?.price ?? null;
  const avgVolume = summary?.avgVolume ?? null;
  const marketCap = summary?.marketCap ?? null;
  const dollarVolume = price != null && avgVolume != null ? price * avgVolume : null;

  const [raise, setRaise] = useState<string | null>(null); // $ millions; null = use the default
  const [rate, setRate] = useState("8");
  const [fee, setFee] = useState("3");

  // Restore the last participation rate and fee used (they're about the desk, not the company).
  useEffect(() => {
    const t = setTimeout(() => {
      setRate(localStorage.getItem(RATE_KEY) ?? "8");
      setFee(localStorage.getItem(FEE_KEY) ?? "3");
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Default raise: about 10% of market cap, rounded to a tidy number.
  const defaultRaise = marketCap != null ? Math.max(5, Math.round(marketCap / 10 / 5_000_000) * 5) : 25;
  const raiseM = Number(raise ?? defaultRaise);
  const ratePct = Number(rate);
  const feePct = Number(fee);
  const valid = raiseM > 0 && ratePct > 0 && dollarVolume != null && dollarVolume > 0;

  const raiseUsd = raiseM * 1_000_000;
  const dailyCapacity = dollarVolume != null ? dollarVolume * (ratePct / 100) : null;
  const days = valid && dailyCapacity ? raiseUsd / dailyCapacity : null;
  const shares = price ? raiseUsd / price : null;
  const dilution = shares != null && summary?.sharesOutstanding ? (shares / summary.sharesOutstanding) * 100 : null;
  const feeUsd = feePct > 0 ? raiseUsd * (feePct / 100) : null;
  const pctOfCap = marketCap ? (raiseUsd / marketCap) * 100 : null;

  const speedTone = days == null ? "" : days <= 60 ? "text-up" : days <= 130 ? "text-warn" : "text-down";
  const speedNote =
    days == null
      ? ""
      : days <= 60
        ? "Fits comfortably within a quarter."
        : days <= 130
          ? "Takes more than a quarter; the company would need patience."
          : "Too slow at this pace; a smaller raise or a higher participation rate may fit better.";

  const set = (setter: (v: string) => void, key?: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value.replace(/[^\d.]/g, "");
    setter(v);
    if (key) localStorage.setItem(key, v);
  };

  return (
    <Card title="Deal calculator" subtitle="How long the raise takes, and what it pays">
      <div className="grid grid-cols-3 gap-2">
        <label className="block text-xs">
          <span className="text-faint">Raise ($M)</span>
          <input className="input mt-1" inputMode="decimal" value={raise ?? String(defaultRaise)} onChange={set((v) => setRaise(v))} />
        </label>
        <label className="block text-xs">
          <span className="text-faint">% of daily volume</span>
          <input className="input mt-1" inputMode="decimal" value={rate} onChange={set(setRate, RATE_KEY)} />
        </label>
        <label className="block text-xs">
          <span className="text-faint">Fee (%)</span>
          <input className="input mt-1" inputMode="decimal" value={fee} onChange={set(setFee, FEE_KEY)} />
        </label>
      </div>

      {dollarVolume == null ? (
        <p className="mt-3 text-sm text-muted">No volume data from Yahoo Finance for this ticker, so there&apos;s nothing to size against.</p>
      ) : (
        <>
          <dl className="mt-4 space-y-2 text-sm">
            <Row label="Avg daily volume" value={`${fmtCompact(avgVolume)} sh · ${fmtMoneyCompact(dollarVolume)}`} />
            <Row label={`Daily ATM capacity (${fmtNumber(ratePct, 1)}%)`} value={dailyCapacity != null ? fmtMoneyCompact(dailyCapacity) : "—"} />
            <Row
              label="Time to complete"
              value={days != null ? `${fmtNumber(days, 0)} trading days (~${fmtNumber(days / 21, 1)} months)` : "—"}
              valueClass={`font-semibold ${speedTone}`}
            />
            <Row label="Shares to sell" value={shares != null ? `${fmtCompact(shares)}${dilution != null ? ` · ${fmtNumber(dilution, 1)}% dilution` : ""}` : "—"} />
            <Row label="Raise vs. market cap" value={pctOfCap != null ? `${fmtNumber(pctOfCap, 1)}%` : "—"} />
            <Row label={`Estimated fee (${fmtNumber(feePct, 2)}%)`} value={feeUsd != null ? fmtMoneyCompact(feeUsd) : "—"} valueClass="font-semibold" />
          </dl>
          {speedNote && <p className={`mt-3 text-xs ${speedTone}`}>{speedNote}</p>}
        </>
      )}
      <p className="mt-3 text-[11px] leading-snug text-faint">
        Estimate only: average volume from Yahoo Finance, and the participation rate and fee are your assumptions, not quotes. Actual pace depends on the share price and market conditions.
      </p>
    </Card>
  );
}

function Row({ label, value, valueClass }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-faint">{label}</dt>
      <dd className={`text-right ${valueClass ?? "font-medium"}`}>{value}</dd>
    </div>
  );
}
