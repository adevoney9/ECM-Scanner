"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BellRing, Download, ExternalLink, RefreshCw } from "lucide-react";
import { cn, fmtCompact, fmtDate, fmtMoneyCompact, fmtNumber, fmtRelative } from "@/lib/format";
import type { RowStats } from "@/lib/server/company-stats";
import type { FilingEvent, FilingPollResult } from "@/lib/types";
import { getLastPoll, pollNow, useOnFilingsUpdated } from "@/lib/use-filing-poll";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { Badge, FormBadge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { RangeGauge } from "@/components/ui/range-gauge";
import { Empty, ErrorNote, Skeleton, Spinner } from "@/components/ui/states";

type Family = "S-3" | "F-3" | "424B5";
interface EventsResponse {
  events: FilingEvent[];
  unseen: Record<Family, number> & { total: number };
}

const SECTIONS: { family: Family; title: string; subtitle: string }[] = [
  { family: "S-3", title: "S-3 registrations", subtitle: "Domestic shelf registrations (incl. S-3ASR)" },
  { family: "F-3", title: "F-3 registrations", subtitle: "Foreign private issuer shelf registrations" },
  { family: "424B5", title: "424B5 prospectus supplements", subtitle: "Takedowns and ATMs off an existing shelf" },
];

export function NotificationsView() {
  const s3 = useFetch<EventsResponse>("/api/filings/events?form=S-3&limit=200");
  const f3 = useFetch<EventsResponse>("/api/filings/events?form=F-3&limit=200");
  const b5 = useFetch<EventsResponse>("/api/filings/events?form=424B5&limit=200");
  const lists: Record<Family, typeof s3> = { "S-3": s3, "F-3": f3, "424B5": b5 };

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [polling, setPolling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lastPoll, setLastPoll] = useState<FilingPollResult | null>(getLastPoll());

  // Market cap, volume and runway for every company listed. Runway comes from EDGAR a few companies at a
  // time, so the numbers fill in over a few seconds the first time (then they're cached).
  const [stats, setStats] = useState<Record<string, RowStats>>({});
  const items = useMemo(() => {
    const byCik = new Map<string, string | null>();
    for (const e of [...(s3.data?.events ?? []), ...(f3.data?.events ?? []), ...(b5.data?.events ?? [])]) {
      byCik.set(e.cik, byCik.get(e.cik) ?? e.ticker);
    }
    return [...byCik].map(([cik, ticker]) => ({ cik, ticker }));
  }, [s3.data, f3.data, b5.data]);
  const itemsKey = items.map((i) => i.cik).join(",");
  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    (async () => {
      for (let round = 0; round < 150 && !cancelled; round++) {
        try {
          const res = await fetchJson<{ stats: Record<string, RowStats>; pending: number }>("/api/filings/stats", {
            method: "POST",
            body: JSON.stringify({ items }),
          });
          if (cancelled) return;
          setStats((prev) => ({ ...prev, ...res.stats }));
          if (res.pending === 0) return;
        } catch {
          return; // stats are a convenience; the lists still work without them
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);

  const reloadAll = () => {
    s3.reload();
    f3.reload();
    b5.reload();
    setLastPoll(getLastPoll());
  };
  useOnFilingsUpdated(reloadAll);

  async function checkNow() {
    setPolling(true);
    setMessage(null);
    try {
      await pollNow();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setPolling(false);
    }
  }

  async function markAllSeen() {
    await fetch("/api/filings/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    reloadAll();
    window.dispatchEvent(new Event("filings:updated"));
  }

  function toggle(ids: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }

  async function exportSelected() {
    setExporting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/filings/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected] }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Export failed (${res.status})`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), {
        href: url,
        download: `ecm-filings-${new Date().toISOString().slice(0, 10)}.xlsx`,
      });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  const errors = [...(lastPoll?.errors ?? []), ...(message ? [message] : [])];
  const unseen = s3.data?.unseen;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Notifications"
        subtitle={
          lastPoll
            ? `New shelf registrations and prospectus supplements from EDGAR · checked ${fmtRelative(lastPoll.ranAt)}`
            : "New shelf registrations and prospectus supplements from EDGAR"
        }
        actions={
          <>
            <button className="btn btn-primary" onClick={exportSelected} disabled={selected.size === 0 || exporting}>
              {exporting ? <Spinner /> : <Download className="size-4" />} {exporting ? "Building Excel (a few minutes for large lists)…" : `Export to Excel (${selected.size})`}
            </button>
            <button className="btn btn-secondary" onClick={markAllSeen} disabled={!unseen?.total}>
              Mark all seen
            </button>
            <button className="btn btn-secondary" onClick={checkNow} disabled={polling}>
              {polling ? <Spinner /> : <RefreshCw className="size-4" />} Check now
            </button>
          </>
        }
      />

      {errors.length > 0 && <ErrorNote error={errors.slice(0, 3).join(" | ")} />}

      {SECTIONS.map(({ family, title, subtitle }) => (
        <FamilySection
          key={family}
          title={title}
          subtitle={subtitle}
          unseen={unseen?.[family] ?? 0}
          state={lists[family]}
          stats={stats}
          selected={selected}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}

function FamilySection({
  title,
  subtitle,
  unseen,
  state,
  stats,
  selected,
  onToggle,
}: {
  title: string;
  subtitle: string;
  unseen: number;
  state: { data?: EventsResponse; error?: Error };
  stats: Record<string, RowStats>;
  selected: Set<string>;
  onToggle: (ids: string[], on: boolean) => void;
}) {
  const events = state.data?.events ?? [];
  const ids = events.map((e) => e.id);
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {title} {unseen > 0 && <Badge tone="warn">{unseen} new</Badge>}
        </span>
      }
      subtitle={subtitle}
      action={
        ids.length > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={allSelected} onChange={(e) => onToggle(ids, e.target.checked)} />
            Select all ({ids.length})
          </label>
        )
      }
    >
      {state.error ? (
        <ErrorNote error={state.error} />
      ) : !state.data ? (
        <Skeleton className="h-32" />
      ) : events.length === 0 ? (
        <Empty icon={<BellRing className="size-6" />} title="Nothing yet">
          New filings will appear here as EDGAR publishes them.
        </Empty>
      ) : (
        <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
              <input
                type="checkbox"
                aria-label={`Select ${e.companyName}`}
                checked={selected.has(e.id)}
                onChange={(ev) => onToggle([e.id], ev.target.checked)}
              />
              <FormBadge form={e.form} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {e.ticker ? (
                    <Link href={`/companies/${e.ticker}`} className="font-mono font-semibold hover:text-info">
                      {e.ticker}
                    </Link>
                  ) : null}
                  <Link
                    href={e.ticker ? `/companies/${e.ticker}` : e.url}
                    target={e.ticker ? undefined : "_blank"}
                    className="truncate hover:text-info"
                    title={e.companyName}
                  >
                    {e.companyName}
                  </Link>
                  {!e.seen && <Badge tone="warn">new</Badge>}
                  {e.source === "prospect" && <Badge tone="info">pipeline</Badge>}
                </div>
                {e.description && <p className="truncate text-xs text-faint">{e.description}</p>}
              </div>
              <StatCells stats={stats[e.cik]} />
              <span className="w-24 shrink-0 text-right text-xs text-faint">{fmtDate(e.filingDate)}</span>
              <a href={e.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <ExternalLink className="size-4" /> View {e.form}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Market cap, average daily volume and cash runway, shown in the empty space of each row. */
export function StatCells({ stats, showPrice }: { stats?: RowStats; showPrice?: boolean }) {
  const dash = <span className="text-faint">—</span>;
  const runway = stats?.runwayMonths;
  return (
    <div className="hidden shrink-0 items-center gap-5 text-right text-xs lg:flex">
      {showPrice && (
        <Cell label="Price" width="w-16">
          {stats ? (stats.price != null ? `$${fmtNumber(stats.price, stats.price < 1 ? 4 : 2)}` : dash) : "…"}
        </Cell>
      )}
      <Cell label="Mkt cap" width="w-20">
        {stats ? (stats.marketCap != null ? fmtMoneyCompact(stats.marketCap) : dash) : "…"}
      </Cell>
      <Cell label="52-wk range" width="w-20">
        {stats ? <RangeGauge price={stats.price} low={stats.fiftyTwoWeekLow} high={stats.fiftyTwoWeekHigh} compact /> : "…"}
      </Cell>
      <Cell label="Avg daily vol" width="w-32">
        {stats ? (
          stats.avgVolume != null ? (
            <>
              {fmtCompact(stats.avgVolume)} <span className="text-faint">· {fmtMoneyCompact(stats.avgDollarVolume)}</span>
            </>
          ) : (
            dash
          )
        ) : (
          "…"
        )}
      </Cell>
      <Cell label="Runway" width="w-20">
        {!stats?.runwayLoaded ? (
          "…"
        ) : stats.cashFlowPositive ? (
          <span className="text-up">Positive</span>
        ) : runway != null ? (
          <span className={cn(runway < 6 ? "text-down" : runway < 12 ? "text-warn" : "text-up")}>
            {fmtNumber(runway, 1)} mo
          </span>
        ) : (
          dash
        )}
      </Cell>
    </div>
  );
}

export function Cell({ label, width, children }: { label: string; width: string; children: React.ReactNode }) {
  return (
    <div className={width}>
      <div className="text-[10px] tracking-wide text-faint uppercase">{label}</div>
      <div className="font-semibold">{children}</div>
    </div>
  );
}
