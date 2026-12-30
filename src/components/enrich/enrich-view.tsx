"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, ListPlus, Pencil, RefreshCw, Trash2, Upload } from "lucide-react";
import { cn, fmtDate, fmtMoneyCompact } from "@/lib/format";
import { rangePosition } from "@/lib/range";
import type { RowStats } from "@/lib/server/company-stats";
import type { EnrichListSummary, EnrichRowView, Prospect } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui/states";
import { StatCells } from "@/components/notifications/notifications-view";

type Kind = "ticker" | "name" | "cik";
interface Preview {
  headers: string[];
  rowCount: number;
  maxRows: number;
  sample: string[][];
  guess: { column: number; kind: Kind } | null;
}
interface Detail {
  list: EnrichListSummary;
  rows: EnrichRowView[];
}

async function errorOf(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body && typeof body === "object" && "error" in body ? String(body.error) : `Request failed (${res.status})`;
}

export function EnrichView() {
  const lists = useFetch<EnrichListSummary[]>("/api/enrich/lists");
  const [selected, setSelectedState] = useState<string | null>(null);
  // Remember which list is open so coming back from a company page returns to it, not to the newest list.
  const setSelected = (id: string | null) => {
    setSelectedState(id);
    try {
      if (id) sessionStorage.setItem("enrich:list", id);
      else sessionStorage.removeItem("enrich:list");
    } catch {
      /* private mode: falls back to the newest list */
    }
  };
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const saved = sessionStorage.getItem("enrich:list");
        if (saved) setSelectedState(saved);
      } catch {
        /* ignore */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [column, setColumn] = useState(0);
  const [kind, setKind] = useState<Kind>("ticker");
  const [listName, setListName] = useState("");
  const [busy, setBusy] = useState<"preview" | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = lists.data ?? [];
  // Open the newest list by default.
  const current = selected && all.some((l) => l.id === selected) ? selected : (all[0]?.id ?? null);

  async function choose(f: File | null) {
    setFile(f);
    setPreview(null);
    setError(null);
    if (!f) return;
    setBusy("preview");
    try {
      const body = new FormData();
      body.set("file", f);
      const res = await fetch("/api/enrich/preview", { method: "POST", body });
      if (!res.ok) throw new Error(await errorOf(res));
      const p = (await res.json()) as Preview;
      setPreview(p);
      setColumn(p.guess?.column ?? 0);
      setKind(p.guess?.kind ?? "ticker");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function create() {
    if (!file) return;
    setBusy("create");
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("column", String(column));
      body.set("kind", kind);
      if (listName.trim()) body.set("name", listName.trim());
      const res = await fetch("/api/enrich/lists", { method: "POST", body });
      if (!res.ok) throw new Error(await errorOf(res));
      const created = (await res.json()) as EnrichListSummary;
      setFile(null);
      setPreview(null);
      setListName("");
      setSelected(created.id);
      lists.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const tooMany = preview ? preview.rowCount > preview.maxRows : false;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-6 lg:p-8">
      <PageHeader
        title="Upload & Enrich"
        subtitle="Upload a spreadsheet of companies and get a list with price, 52-week range, market cap, volume and runway. Each upload becomes its own saved list; an Excel file is made only when you ask for it"
      />

      <Card title="New list" subtitle={`An .xlsx or .csv file with a header row and one company per row. Up to ${preview?.maxRows ?? 2000} companies per list.`}>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong p-6 text-center hover:bg-panel-2">
          <Upload className="size-6 text-muted" />
          <span className="text-sm font-semibold">{file ? file.name : "Choose a file"}</span>
          <span className="text-xs text-faint">The companies are saved as a list you can come back to; the file itself isn&apos;t kept.</span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        </label>
        {busy === "preview" && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Spinner /> Reading file…</p>}

        {preview && (
          <div className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block font-semibold">Column with the companies</span>
                <select className="input" value={column} onChange={(e) => setColumn(Number(e.target.value))}>
                  {preview.headers.map((h, i) => (
                    <option key={i} value={i}>{h}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-semibold">It contains</span>
                <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  <option value="ticker">Ticker symbols (most accurate)</option>
                  <option value="name">Company names</option>
                  <option value="cik">SEC CIK numbers</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-semibold">List name (optional)</span>
                <input className="input" placeholder="Next: automatic (List 1, List 2…)" value={listName} onChange={(e) => setListName(e.target.value)} maxLength={80} />
              </label>
            </div>
            {!preview.guess && <p className="text-xs text-warn">I couldn&apos;t tell which column it is, so check the choice above.</p>}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-faint">
                    {preview.headers.map((h, i) => (
                      <th key={i} className={`px-2 py-1 ${i === column ? "text-info" : ""}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((r, ri) => (
                    <tr key={ri} className="border-b border-line/50">
                      {r.map((c, i) => (
                        <td key={i} className={`px-2 py-1 whitespace-nowrap ${i === column ? "font-semibold text-info" : "text-muted"}`}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {tooMany && <ErrorNote error={`This sheet has ${preview.rowCount} rows; the limit is ${preview.maxRows} per list. Split it and upload in parts.`} />}
            <button className="btn btn-primary" onClick={create} disabled={busy !== null || tooMany}>
              {busy === "create" ? <Spinner /> : <ListPlus className="size-4" />}
              {busy === "create" ? "Creating…" : `Create list from ${preview.rowCount} companies`}
            </button>
          </div>
        )}
      </Card>

      {error && <ErrorNote error={error} />}
      {lists.error && <ErrorNote error={lists.error} />}
      {!lists.data && !lists.error && <Skeleton className="h-40" />}

      {all.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {all.map((l) => (
            <button
              key={l.id}
              onClick={() => setSelected(l.id)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                l.id === current ? "border-info bg-info/15 text-info" : "border-line text-muted hover:bg-panel-2",
              )}
            >
              {l.name} <span className="ml-1 text-faint">{l.total}</span>
              {l.done < l.total && <span className="ml-1 text-warn">· {l.done}/{l.total}</span>}
            </button>
          ))}
        </div>
      )}

      {current && (
        <ListPanel
          key={current}
          id={current}
          onChanged={() => lists.reload()}
          onDeleted={() => {
            setSelected(null);
            lists.reload();
          }}
        />
      )}
    </div>
  );
}

type SortKey = "order" | "marketCap" | "range" | "runway" | "dollarVolume";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "order", label: "Uploaded order" },
  { key: "marketCap", label: "Market cap (largest)" },
  { key: "range", label: "Position in 52-wk range (highest)" },
  { key: "runway", label: "Cash runway (shortest)" },
  { key: "dollarVolume", label: "Avg daily $ volume (largest)" },
];

function statsOf(d: NonNullable<EnrichRowView["data"]>): RowStats {
  return {
    marketCap: d.marketCap,
    price: d.price,
    fiftyTwoWeekHigh: d.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: d.fiftyTwoWeekLow,
    avgVolume: d.avgVolume,
    avgDollarVolume: d.avgDollarVolume,
    runwayMonths: d.runwayMonths,
    cashFlowPositive: d.cashFlowPositive,
    runwayLoaded: true,
  };
}

function ListPanel({ id, onChanged, onDeleted }: { id: string; onChanged: () => void; onDeleted: () => void }) {
  const detail = useFetch<Detail>(`/api/enrich/lists/${id}`);
  const [run, setRun] = useState(0); // bump to (re)start the lookup loop
  const [looking, setLooking] = useState(false);
  const [sort, setSort] = useState<SortKey>("order");
  const [showMisses, setShowMisses] = useState(true);
  const [hideInPipeline, setHideInPipeline] = useState(false);
  const [hidePositive, setHidePositive] = useState(false);
  const [hide424, setHide424] = useState(false);
  const [checking424, setChecking424] = useState(false);
  const [minPriceText, setMinPriceText] = useState("");
  const minPrice = Number(minPriceText) > 0 ? Number(minPriceText) : 0;
  const pipeline = useFetch<Prospect[]>("/api/prospects");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"export" | "pipeline" | "refresh" | null>(null);
  const autoStarted = useRef(false);

  const rows = detail.data?.rows;
  const hasPending = rows?.some((r) => r.status === "pending") ?? false;

  // A list that still has unfinished companies (just created, or the page was closed part-way) keeps going by itself.
  useEffect(() => {
    if (!hasPending || autoStarted.current) return;
    autoStarted.current = true;
    const t = setTimeout(() => setRun((n) => n + 1), 0);
    return () => clearTimeout(t);
  }, [hasPending]);

  // Ticking "hide 424B5" on a list made before the date was kept: fill it in (a few companies at a time) and reload.
  useEffect(() => {
    if (!hide424 || missing424 === 0 || hasPending) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setChecking424(true);
      try {
        let pending = 1;
        while (pending > 0 && !cancelled) {
          pending = (await fetchJson<{ pending: number }>(`/api/enrich/lists/${id}/filings`, { method: "POST" })).pending;
          if (!cancelled) detail.reload();
        }
      } catch {
        /* the box still works for the companies that were checked */
      } finally {
        if (!cancelled) setChecking424(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // Restart only when the box is toggled or the list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hide424, id, hasPending]);

  // Look up a few companies at a time until none are pending, refreshing the list as each batch lands.
  useEffect(() => {
    if (run === 0) return;
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLooking(true);
      try {
        let pending = 1;
        while (pending > 0 && !cancelled) {
          pending = (await fetchJson<{ pending: number }>(`/api/enrich/lists/${id}/process`, { method: "POST" })).pending;
          if (!cancelled) detail.reload();
        }
        if (!cancelled) onChanged();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLooking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `detail.reload` and `onChanged` are stable enough; this must only restart when `run` changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, id]);

  // Companies already in the pipeline (matched by ticker or SEC number), so the box can leave them out.
  const pipelineTickers = useMemo(() => new Set((pipeline.data ?? []).map((p) => p.ticker.toUpperCase())), [pipeline.data]);
  const pipelineCiks = useMemo(() => new Set((pipeline.data ?? []).map((p) => p.cik).filter(Boolean)), [pipeline.data]);
  const inPipeline = (r: EnrichRowView): boolean =>
    !!r.data && ((!!r.data.ticker && pipelineTickers.has(r.data.ticker.toUpperCase())) || (!!r.data.cik && pipelineCiks.has(r.data.cik)));
  // A 424B5 filed in the last 12 months (the date is saved with each company; older lists get it filled in when the box is ticked).
  const since = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  }, []);
  const filed424b5Recently = (r: EnrichRowView): boolean => !!r.data?.last424b5 && r.data.last424b5 >= since;
  const missing424 = (rows ?? []).filter((r) => r.data && r.data.last424b5 === undefined).length;
  const count424 = (rows ?? []).filter(filed424b5Recently).length;
  const positiveCount = (rows ?? []).filter((r) => r.data?.cashFlowPositive).length;
  const inPipelineCount = (rows ?? []).filter(inPipeline).length;

  const view = useMemo(() => {
    const list = (rows ?? []).filter((r) => (showMisses || r.data) && !(hideInPipeline && inPipeline(r)) && !(hidePositive && r.data?.cashFlowPositive) && !(hide424 && filed424b5Recently(r)) && !(minPrice > 0 && r.data && !(r.data.price != null && r.data.price >= minPrice)));
    if (sort === "order") return list;
    const keyOf = (r: EnrichRowView): number | null => {
      const d = r.data;
      if (!d) return null;
      if (sort === "marketCap") return d.marketCap;
      if (sort === "dollarVolume") return d.avgDollarVolume;
      if (sort === "range") return rangePosition(d.price, d.fiftyTwoWeekLow, d.fiftyTwoWeekHigh);
      return d.cashFlowPositive ? Number.POSITIVE_INFINITY : d.runwayMonths;
    };
    const ascending = sort === "runway";
    return [...list].sort((a, b) => {
      const x = keyOf(a);
      const y = keyOf(b);
      if (x == null && y == null) return a.idx - b.idx;
      if (x == null) return 1; // companies without the figure go last
      if (y == null) return -1;
      return ascending ? x - y : y - x;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort, showMisses, hideInPipeline, hidePositive, hide424, minPrice, pipelineTickers, pipelineCiks]);

  async function download() {
    setWorking("export");
    setError(null);
    try {
      const res = await fetch(`/api/enrich/lists/${id}/export`);
      if (!res.ok) throw new Error(await errorOf(res));
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "enriched.xlsx";
      const url = URL.createObjectURL(await res.blob());
      Object.assign(document.createElement("a"), { href: url, download: name }).click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  }

  async function toPipeline() {
    setWorking("pipeline");
    setError(null);
    setMessage(null);
    try {
      const r = await fetchJson<{ added: string[]; existing: string[]; failed: { value: string; reason: string }[] }>(`/api/enrich/lists/${id}/pipeline`, { method: "POST" });
      const parts = [`Added ${r.added.length} to the pipeline (Sourced)`];
      if (r.existing.length) parts.push(`${r.existing.length} already there`);
      if (r.failed.length) parts.push(`${r.failed.length} not matched`);
      setMessage(parts.join(" · "));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  }

  async function refresh() {
    setWorking("refresh");
    setError(null);
    try {
      await fetchJson(`/api/enrich/lists/${id}/refresh`, { method: "POST" });
      detail.reload();
      setRun((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  }

  async function rename(current: string) {
    const name = window.prompt("List name", current)?.trim();
    if (!name || name === current) return;
    try {
      await fetchJson(`/api/enrich/lists/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
      detail.reload();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(name: string) {
    if (!window.confirm(`Delete ${name}? The companies and their data in this list are removed (the pipeline isn't affected).`)) return;
    try {
      await fetchJson(`/api/enrich/lists/${id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (detail.error && !detail.data) return <ErrorNote error={detail.error} />;
  if (!detail.data) return <Skeleton className="h-64" />;

  const { list } = detail.data;
  const doneCount = detail.data.rows.filter((r) => r.status !== "pending").length;
  const unmatched = detail.data.rows.filter((r) => r.status !== "pending" && !r.data).length;
  const asOf = detail.data.rows.map((r) => r.data?.asOf).filter(Boolean).sort().at(-1);

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {list.name}
          <button className="btn btn-ghost h-6! px-1!" onClick={() => rename(list.name)} aria-label="Rename list"><Pencil className="size-3.5" /></button>
        </span>
      }
      subtitle={`${list.fileName} · created ${fmtDate(list.createdAt)} · ${list.matched} of ${list.total} matched${asOf ? ` · data as of ${new Date(asOf).toLocaleString()}` : ""}`}
      action={
        <>
          <button className="btn btn-secondary btn-sm" onClick={download} disabled={working !== null} title="Build an Excel file of this list">
            {working === "export" ? <Spinner /> : <FileSpreadsheet className="size-4" />} Download Excel
          </button>
          <button className="btn btn-secondary btn-sm" onClick={toPipeline} disabled={working !== null || looking}>
            {working === "pipeline" ? <Spinner /> : <Upload className="size-4" />} Add to pipeline
          </button>
          <button className="btn btn-ghost btn-sm" onClick={refresh} disabled={working !== null || looking} title="Look every company up again with current prices">
            {working === "refresh" ? <Spinner /> : <RefreshCw className="size-4" />} Refresh
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => remove(list.name)} aria-label="Delete list"><Trash2 className="size-4" /></button>
        </>
      }
    >
      {looking && (
        <p className="mb-3 flex items-center gap-2 text-sm text-muted">
          <Spinner /> Looking up companies… {doneCount} of {list.total} done. Results appear as they come in; keep this page open (it carries on where it left off if you close it).
        </p>
      )}
      {!looking && hasPending && (
        <p className="mb-3 text-sm text-warn">
          {list.total - doneCount} companies still to look up.{" "}
          <button className="underline" onClick={() => setRun((n) => n + 1)}>Continue</button>
        </p>
      )}
      {message && <p className="mb-3 text-sm text-up">{message}</p>}
      {error && <ErrorNote error={error} className="mb-3" />}

      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted">
        <label className="flex items-center gap-1.5">
          Sort by
          <select className="input w-60 py-1 text-xs" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5" title="Leaves out companies that are already in your pipeline (either one), so you don't review them twice. The Excel file and Add to pipeline are not affected.">
          <input type="checkbox" checked={hideInPipeline} onChange={(e) => setHideInPipeline(e.target.checked)} disabled={!pipeline.data} />
          Hide companies already in the pipeline{pipeline.data ? ` (${inPipelineCount})` : ""}
        </label>
        <label className="flex items-center gap-1.5" title="Leaves out companies that filed a 424B5 prospectus supplement (the usual ATM filing) in the last 12 months. The Excel file and Add to pipeline are not affected.">
          <input type="checkbox" checked={hide424} onChange={(e) => setHide424(e.target.checked)} />
          Hide 424B5 filed in last 12 months{rows ? ` (${count424}${checking424 && missing424 ? "+" : ""})` : ""}
          {checking424 && <Spinner />}
        </label>
        <label className="flex items-center gap-1.5" title="Leaves out companies that are cash-flow positive (not burning cash, so no runway to worry about). The Excel file and Add to pipeline are not affected.">
          <input type="checkbox" checked={hidePositive} onChange={(e) => setHidePositive(e.target.checked)} />
          Hide positive runway ({positiveCount})
        </label>
        <label className="flex items-center gap-1.5" title="Leaves out companies trading below this share price (and any with no price). Unmatched rows are unaffected. The Excel file and Add to pipeline are not affected.">
          Min price $
          <input
            className="input w-20 py-1 text-xs"
            inputMode="decimal"
            placeholder="none"
            value={minPriceText}
            onChange={(e) => setMinPriceText(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
        {unmatched > 0 && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showMisses} onChange={(e) => setShowMisses(e.target.checked)} />
            Show {unmatched} not matched
          </label>
        )}
      </div>

      <ul className="max-h-[640px] divide-y divide-line overflow-y-auto">
        {view.map((r) => (
          <li key={r.idx} className="flex items-center gap-3 py-2 text-sm">
            {r.data ? (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {r.data.ticker ? (
                      <Link href={`/companies/${encodeURIComponent(r.data.ticker)}?from=/enrich`} target="_blank" rel="noopener" className="font-mono font-semibold hover:text-info">
                        {r.data.ticker}
                      </Link>
                    ) : null}
                    <span className="truncate" title={r.data.name}>{r.data.name || r.value}</span>
                    {/approximate/i.test(r.data.how) && <Badge tone="warn">check match</Badge>}
                  </div>
                  <p className="truncate text-xs text-faint">
                    {[r.data.industry, r.data.exchange, r.value && r.value.toUpperCase() !== (r.data.ticker ?? "").toUpperCase() ? `from “${r.value}”` : ""].filter(Boolean).join(" · ")}
                    {r.data.cash != null && ` · cash ${fmtMoneyCompact(r.data.cash)}`}
                  </p>
                </div>
                <StatCells stats={statsOf(r.data)} showPrice />
              </>
            ) : r.status === "pending" ? (
              <div className="flex items-center gap-2 text-xs text-faint"><Spinner /> {r.value || "(blank)"} · waiting to be looked up</div>
            ) : (
              <div className="min-w-0 flex-1 text-xs">
                <span className="font-semibold text-down">{r.value || "(blank)"}</span>
                <span className="text-faint"> · not matched: {r.miss ?? "unknown"}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {view.length === 0 && <p className="py-6 text-center text-sm text-muted">Nothing to show.</p>}
    </Card>
  );
}
