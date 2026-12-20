"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, Search } from "lucide-react";
import { PRIORITIES, stageById } from "@/lib/stages";
import type { Priority, Prospect, StageId } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { PageHeader } from "@/components/ui/card";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui/states";
import { AddProspectDialog } from "./add-prospect-dialog";
import { KanbanBoard } from "./kanban-board";

export function PipelineView() {
  const { data, error, mutate, reload } = useFetch<Prospect[]>("/api/prospects");
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState<Priority | "all">("all");
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<Error | null>(null);
  // Two pipelines: companies that have filed 424B prospectuses, and those that haven't.
  const [which, setWhich] = useState<"with" | "without">("with");
  const [notice, setNotice] = useState<string | null>(null);

  // Works out which pipeline each company belongs in (a few per call, from EDGAR's filing index) and reloads as results arrive.
  useEffect(() => {
    if (!data || data.length === 0) return;
    const now = Date.now();
    const due = data.some((p) => p.has424b == null || (p.has424b === false && now - new Date(p.has424bCheckedAt ?? 0).getTime() > 86_400_000));
    if (!due) return;
    let cancelled = false;
    (async () => {
      try {
        let pending = 1;
        while (pending > 0 && !cancelled) {
          pending = (await fetchJson<{ pending: number }>("/api/prospects/pipeline", { method: "POST" })).pending;
          if (!cancelled) reload();
        }
      } catch {
        /* companies stay where they are until the next try */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.length]);

  // Shelf sizes are read from EDGAR a few companies at a time; reload the board when new ones arrive.
  useEffect(() => {
    if (!data || !data.some((p) => p.cik && p.shelf == null)) return;
    let cancelled = false;
    (async () => {
      try {
        let pending = 1;
        while (pending > 0 && !cancelled) {
          pending = (await fetchJson<{ pending: number }>("/api/prospects/shelf", { method: "POST" })).pending;
          if (!cancelled) reload();
        }
      } catch {
        /* the board still works without shelf sizes */
      }
    })();
    return () => {
      cancelled = true;
    };
    // Run once per set of prospects, not after every reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.length]);

  // Prices (and the % of 52-week high on each card) refresh on their own when the saved quotes are missing or over 15 minutes old.
  useEffect(() => {
    if (!data || data.length === 0) return;
    const stale = data.some((p) => !p.snapshot || p.snapshot.fiftyTwoWeekLow === undefined || Date.now() - new Date(p.snapshot.updatedAt).getTime() > 15 * 60_000);
    if (!stale) return;
    let cancelled = false;
    fetchJson<Prospect[]>("/api/prospects/refresh", { method: "POST" })
      .then((updated) => {
        if (!cancelled) mutate(() => updated);
      })
      .catch(() => {
        /* the saved prices stay; the Refresh button shows any error */
      });
    return () => {
      cancelled = true;
    };
    // Once per page load (and when prospects are added or removed), not after every update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.length]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter(
      (p) =>
        ((p.has424b === true) === (which === "with")) &&
        (priority === "all" || p.priority === priority) &&
        (!q ||
          p.ticker.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))),
    );
  }, [data, query, priority, which]);

  const inPipeline = (w: "with" | "without") => (data ?? []).filter((p) => (p.has424b === true) === (w === "with"));
  const withCount = inPipeline("with").length;
  const withoutCount = inPipeline("without").length;
  const activeCount = (which === "with" ? inPipeline("with") : inPipeline("without")).filter((p) => stageById(p.stage).kind !== "terminal").length;

  async function move(id: string, stage: StageId) {
    const current = data?.find((p) => p.id === id);
    if (!current || current.stage === stage) return;
    setActionError(null);
    // Optimistic update; the server response replaces it with the logged version.
    const now = new Date().toISOString();
    mutate((list) => list?.map((p) => (p.id === id ? { ...p, stage, stageChangedAt: now } : p)));
    try {
      const updated = await fetchJson<Prospect>(`/api/prospects/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ stage }),
      });
      mutate((list) => list?.map((p) => (p.id === id ? updated : p)));
    } catch (err) {
      setActionError(err as Error);
      reload();
    }
  }

  async function refreshPrices() {
    setRefreshing(true);
    setActionError(null);
    try {
      const updated = await fetchJson<Prospect[]>("/api/prospects/refresh", { method: "POST" });
      mutate(() => updated);
    } catch (err) {
      setActionError(err as Error);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-5 p-6 lg:p-8">
      <PageHeader
        title="Pipeline"
        subtitle={
          data
            ? `${activeCount} active prospects in this pipeline · drag cards between stages`
            : "Manage prospects through the ATM capital-raising flow"
        }
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
              <input
                className="input w-56 pl-8"
                placeholder="Filter ticker, name, tag"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              className="input w-36"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority | "all")}
              aria-label="Priority filter"
            >
              <option value="all">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              className="btn btn-secondary"
              onClick={refreshPrices}
              disabled={refreshing || !data?.length}
              title="Refresh prices from Yahoo Finance"
            >
              {refreshing ? <Spinner /> : <RefreshCw className="size-4" />} Prices
            </button>
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Add prospect
            </button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-line bg-panel p-0.5 text-sm" role="tablist" aria-label="Pipeline">
          {(
            [
              ["with", "With 424B filings", withCount, "Companies that have filed a 424B prospectus (supplement), e.g. an existing ATM"],
              ["without", "Without 424B filings", withoutCount, "Companies with no 424B prospectus on file yet"],
            ] as const
          ).map(([id, label, count, tip]) => (
            <button
              key={id}
              role="tab"
              aria-selected={which === id}
              title={tip}
              onClick={() => setWhich(id)}
              className={`rounded-md px-3 py-1.5 font-medium ${which === id ? "bg-accent text-white" : "text-muted hover:text-text"}`}
            >
              {label} <span className="opacity-70">({count})</span>
            </button>
          ))}
        </div>
        {notice && <span className="text-sm text-muted">{notice}</span>}
      </div>

      {(error || actionError) && <ErrorNote error={(error ?? actionError)!} />}

      {!data && !error ? (
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-96 w-72 shrink-0" />
          ))}
        </div>
      ) : (
        <KanbanBoard prospects={filtered} onMove={move} />
      )}

      <AddProspectDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(p) => {
          mutate((list) => [...(list ?? []), p]);
          const w = p.has424b === true ? "with" : "without";
          setWhich(w);
          setNotice(`${p.ticker} was added to the ${w === "with" ? "With" : "Without"} 424B pipeline.`);
        }}
      />
    </div>
  );
}
