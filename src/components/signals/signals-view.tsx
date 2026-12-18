"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { cn, fmtMoneyCompact, fmtPctChange } from "@/lib/format";
import type { SignalKind, SignalRow } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { SIGNALS_SEEN } from "@/lib/use-filing-poll";
import { PageHeader } from "@/components/ui/card";
import { RangeGauge } from "@/components/ui/range-gauge";
import { ErrorNote, Skeleton } from "@/components/ui/states";

interface SignalsResponse {
  rows: SignalRow[];
  scanned: number;
  total: number;
}

const KINDS: { key: SignalKind; label: string; tone: string; help: string }[] = [
  { key: "atmNearlyUsed", label: "ATM nearly used up", tone: "bg-up/15 text-up", help: "Has an ATM that is mostly or fully sold. Still needs money, so it needs a new program or another agent." },
  { key: "shelfUnused", label: "Shelf effective, unused", tone: "bg-info/15 text-info", help: "An S-3 / F-3 that is effective but has had no prospectus supplement (424B) since." },
  { key: "goingConcern", label: "Going concern", tone: "bg-down/15 text-down", help: "Latest 10-Q / 10-K states substantial doubt about continuing as a going concern." },
  { key: "priceJump", label: "Price jump today", tone: "bg-warn/15 text-warn", help: "Stock is up 10% or more today." },
];

export function SignalsView() {
  const { data, error, reload } = useFetch<SignalsResponse>("/api/signals");
  const [active, setActive] = useState<Set<SignalKind>>(new Set());
  // Triggers that were new when this page opened keep their "New" tag until you leave, even after they are marked seen.
  const [newKeys, setNewKeys] = useState<Set<string>>(new Set());
  // Minimum market cap in $ millions (text so the box can be empty); remembered between visits.
  const [minCapM, setMinCapM] = useState("");
  const [progress, setProgress] = useState<{ scanned: number; total: number } | null>(null);

  // Read company filings a couple at a time until everyone has been scanned, refreshing the list as results arrive.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let pending = 1;
        let calls = 0;
        while (pending > 0 && !cancelled) {
          const r = await fetchJson<{ scanned: number; total: number; pending: number }>("/api/signals/scan", { method: "POST" });
          pending = r.pending;
          if (!cancelled) setProgress({ scanned: r.scanned, total: r.total });
          if (!cancelled && ++calls % 5 === 0) reload();
        }
        if (!cancelled) reload();
      } catch {
        /* the list below still works with what has been scanned */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setMinCapM(localStorage.getItem("signals.minCapM") ?? ""), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!data) return;
    const fresh = data.rows.flatMap((r) => r.newKinds.map((k) => `${r.cik}|${k}`));
    if (fresh.length === 0) return;
    const t = setTimeout(() => setNewKeys((prev) => new Set([...prev, ...fresh])), 0);
    // Clear the sidebar badge on the server and in the open sidebar.
    fetchJson("/api/signals/seen", { method: "POST" }).catch(() => {});
    window.dispatchEvent(new Event(SIGNALS_SEEN));
    return () => clearTimeout(t);
  }, [data]);

  const minCap = Number(minCapM) > 0 ? Number(minCapM) * 1e6 : 0;
  // Companies whose market cap is unknown are hidden once a minimum is set.
  const capped = useMemo(() => (minCap > 0 ? (data?.rows ?? []).filter((r) => (r.marketCap ?? 0) >= minCap) : (data?.rows ?? [])), [data, minCap]);
  const rows = useMemo(() => (active.size === 0 ? capped : capped.filter((r) => [...active].every((k) => r.flags[k]))), [capped, active]);

  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k.key, capped.filter((r) => r.flags[k.key]).length])) as Record<SignalKind, number>, [capped]);
  const scanning = progress != null && progress.scanned < progress.total;

  return (
    <div className="space-y-5 p-6 lg:p-8">
      <PageHeader
        title="Signals"
        subtitle="Companies with a trigger event that makes a call timely: a ready shelf, an ATM running out, going-concern doubt, or a sharp price move"
      />

      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => {
          const on = active.has(k.key);
          return (
            <button
              key={k.key}
              title={k.help}
              onClick={() =>
                setActive((prev) => {
                  const next = new Set(prev);
                  if (next.has(k.key)) next.delete(k.key);
                  else next.add(k.key);
                  return next;
                })
              }
              className={cn("rounded-full border px-3 py-1 text-xs font-semibold transition-colors", on ? "border-info bg-info/15 text-info" : "border-line text-muted hover:bg-panel-2")}
            >
              {k.label} <span className="ml-1 text-faint">{counts[k.key]}</span>
            </button>
          );
        })}
        <label className="ml-2 flex items-center gap-1.5 text-xs text-muted" title="Hide companies below this market cap (companies with no market cap data are hidden too)">
          Min market cap $
          <input
            type="number"
            min={0}
            inputMode="decimal"
            placeholder="0"
            className="input w-20 py-1 text-xs"
            value={minCapM}
            onChange={(e) => {
              setMinCapM(e.target.value);
              localStorage.setItem("signals.minCapM", e.target.value);
            }}
          />
          M
        </label>
        {scanning && (
          <span className="ml-auto text-xs text-faint">
            Reading filings… {progress.scanned} of {progress.total} companies. Keep this page open; results appear as they come in.
          </span>
        )}
      </div>

      {error && <ErrorNote error={error} />}
      {!data && !error && <Skeleton className="h-96" />}
      {data && rows.length === 0 && (
        <div className="card p-8 text-center text-sm text-muted">
          {scanning ? "Nothing yet. Still reading filings." : active.size || minCap > 0 ? "No companies match the selected signals and market cap filter." : "No trigger events found right now."}
        </div>
      )}

      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.cik} className="card p-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {r.ticker ? (
                <Link href={`/companies/${encodeURIComponent(r.ticker)}`} target="_blank" className="font-mono text-sm font-bold hover:text-info">
                  {r.ticker}
                </Link>
              ) : null}
              <span className="font-semibold">{r.companyName}</span>
              {r.inPipeline && <span className="rounded bg-panel-3 px-1.5 py-0.5 text-[11px] text-muted">In pipeline</span>}
              <span className="ml-auto flex gap-5 text-xs text-muted">
                <span className="flex items-center gap-1.5">52-wk range <RangeGauge price={r.price} low={r.fiftyTwoWeekLow} high={r.fiftyTwoWeekHigh} compact className="w-16" /></span>
                <span>Mkt cap <b className="text-text">{fmtMoneyCompact(r.marketCap)}</b></span>
                <span>Avg daily $ <b className="text-text">{fmtMoneyCompact(r.avgDollarVolume)}</b></span>
                <span>Today <b className={cn(r.priceChangePct != null && r.priceChangePct >= 0 ? "text-up" : "text-down")}>{r.priceChangePct != null ? fmtPctChange(r.priceChangePct) : "—"}</b></span>
              </span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {KINDS.filter((k) => r.flags[k.key]).map((k) => (
                <li key={k.key} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold", k.tone)}>{k.label}</span>
                  {newKeys.has(`${r.cik}|${k.key}`) && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">New</span>}
                  <span className="text-muted">{r.details[k.key]}</span>
                  {k.key === "atmNearlyUsed" && r.periodic && <SourceLink href={r.periodic.url} label={`${r.periodic.form} ${r.periodic.filingDate}`} />}
                  {k.key === "goingConcern" && r.periodic && <SourceLink href={r.periodic.url} label={`${r.periodic.form} ${r.periodic.filingDate}`} />}
                  {k.key === "shelfUnused" && r.shelf && <SourceLink href={r.shelf.url} label={`${r.shelf.form} ${r.shelf.filingDate}`} />}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <p className="text-xs text-faint">
        Filings are read by code; Claude only reads short ATM excerpts, once per new 10-Q / 10-K. ATM figures are as stated in the filing and can be a quarter old, so open the source before you call.
        Covers your pipeline and companies that filed an S-3, F-3 or 424B5 in the last 90 days.
      </p>
    </div>
  );
}

function SourceLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-info hover:underline">
      {label} <ExternalLink className="size-3" />
    </a>
  );
}
