"use client";

import Link from "next/link";
import { useState } from "react";
import { Archive, ChevronLeft, ChevronRight, Clock, RotateCcw } from "lucide-react";
import { cn, daysSince, fmtMoneyCompact, fmtPctChange, fmtPrice, trendClass } from "@/lib/format";
import { BOARD_STAGES, STAGES, stageIndex } from "@/lib/stages";
import type { Prospect, StageId } from "@/lib/types";
import { PriorityBadge } from "@/components/ui/badge";
import { RangeGauge } from "@/components/ui/range-gauge";

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

export function KanbanBoard({
  prospects,
  onMove,
}: {
  prospects: Prospect[];
  onMove: (id: string, stage: StageId) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<StageId | null>(null);

  const stale = prospects
    .filter((p) => p.stage === "stale")
    .sort((a, b) => b.stageChangedAt.localeCompare(a.stageChangedAt));
  const staleOver = overStage === "stale" && dragId !== null;

  return (
    <div className="space-y-4 pb-4">
    <div className="flex min-h-[calc(100vh-18rem)] gap-3 overflow-x-auto pb-2">
      {BOARD_STAGES.map((stage) => {
        const items = prospects
          .filter((p) => p.stage === stage.id)
          .sort(
            (a, b) =>
              PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.updatedAt.localeCompare(a.updatedAt),
          );
        const isOver = overStage === stage.id && dragId !== null;

        return (
          <section
            key={stage.id}
            aria-label={stage.label}
            className={cn(
              "flex w-72 shrink-0 flex-col rounded-xl border bg-panel/60 transition-colors",
              isOver ? "border-info bg-info/5" : "border-line",
              stage.kind === "terminal" && "opacity-80",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setOverStage(stage.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverStage(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/plain");
              setOverStage(null);
              setDragId(null);
              if (id) onMove(id, stage.id);
            }}
          >
            <header className="border-b border-line px-3.5 py-3" title={stage.description}>
              <div className="flex items-center gap-2">
                <span className="grid size-5 place-items-center rounded bg-panel-3 text-[11px] font-bold text-muted">
                  {stageIndex(stage.id) + 1}
                </span>
                <h3 className="truncate text-sm font-semibold">{stage.label}</h3>
                <span className="ml-auto rounded-full bg-panel-3 px-2 text-xs font-semibold text-muted">
                  {items.length}
                </span>
              </div>
              <div className="mt-1 truncate text-xs text-faint">
                {stage.description}
              </div>
            </header>

            <div className="flex min-h-32 flex-1 flex-col gap-2 p-2">
              {items.map((p) => (
                <ProspectCard
                  key={p.id}
                  prospect={p}
                  dragging={dragId === p.id}
                  onDragStart={() => setDragId(p.id)}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverStage(null);
                  }}
                  onMove={onMove}
                />
              ))}
              {items.length === 0 && (
                <div className="grid flex-1 place-items-center rounded-lg border border-dashed border-line text-xs text-faint">
                  Drop here
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>

      <section
        aria-label="Stale"
        className={cn(
          "rounded-xl border border-dashed bg-panel/40 transition-colors",
          staleOver ? "border-info bg-info/5" : "border-line-strong",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOverStage("stale");
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverStage(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("text/plain");
          setOverStage(null);
          setDragId(null);
          if (id) onMove(id, "stale");
        }}
      >
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Archive className="size-4 text-muted" />
          <h3 className="text-sm font-semibold">Stale</h3>
          <span className="rounded-full bg-panel-3 px-2 text-xs font-semibold text-muted">{stale.length}</span>
          <span className="ml-2 truncate text-xs text-faint">
            Went cold or fell off the radar. Drag a card here, or use the archive button on a card.
          </span>
        </header>
        <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {stale.map((p) => (
            <ProspectCard
              key={p.id}
              prospect={p}
              dragging={dragId === p.id}
              onDragStart={() => setDragId(p.id)}
              onDragEnd={() => {
                setDragId(null);
                setOverStage(null);
              }}
              onMove={onMove}
            />
          ))}
          {stale.length === 0 && (
            <div className="col-span-full grid h-16 place-items-center rounded-lg border border-dashed border-line text-xs text-faint">
              Nothing stale. Drop prospects here when they go cold.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function ProspectCard({
  prospect: p,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  prospect: Prospect;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (id: string, stage: StageId) => void;
}) {
  const idx = stageIndex(p.stage);
  const isStale = p.stage === "stale";
  const prev = isStale ? undefined : STAGES[idx - 1];
  const next = isStale || p.stage === "passed" ? undefined : STAGES[idx + 1];
  const s = p.snapshot;
  const days = daysSince(p.stageChangedAt);

  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", p.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "group cursor-grab rounded-lg border border-line bg-panel-2 p-3 transition-all hover:border-line-strong active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-center gap-2">
        <Link
          href={`/companies/${encodeURIComponent(p.ticker)}`}
          className="font-mono text-sm font-bold hover:text-info"
          draggable={false}
        >
          {p.ticker}
        </Link>
        <PriorityBadge priority={p.priority} />
        {s?.changePercent != null && (
          <span className={cn("ml-auto text-xs font-semibold", trendClass(s.changePercent))}>
            {fmtPctChange(s.changePercent)}
          </span>
        )}
      </div>
      <div className="mt-0.5 truncate text-[13px] text-muted" title={p.name}>
        {p.name}
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-faint">Price</div>
          <div className="font-semibold">{fmtPrice(s?.price, s?.currency ?? "USD")}</div>
        </div>
        <div>
          <div className="text-faint">Mkt cap</div>
          <div className="font-semibold">{fmtMoneyCompact(s?.marketCap)}</div>
        </div>
        <div>
          <div className="text-faint">Shelf</div>
          <ShelfValue shelf={p.shelf} />
        </div>
      </div>
      {s?.fiftyTwoWeekHigh != null && s.fiftyTwoWeekLow != null && s.price != null && (
        <div className="mt-2 text-xs">
          <RangeGauge price={s.price} low={s.fiftyTwoWeekLow} high={s.fiftyTwoWeekHigh} />
        </div>
      )}

      {p.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {p.tags.slice(0, 4).map((t) => (
            <span key={t} className="rounded bg-panel-3 px-1.5 py-0.5 text-[11px] text-muted">
              {t}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-1 border-t border-line pt-2 text-xs text-faint">
        <Clock className="size-3" />
        <span title="Days in this stage">{days === 0 ? "Today" : `${days}d in stage`}</span>
        <div className="ml-auto flex opacity-60 transition-opacity group-hover:opacity-100">
          {isStale ? (
            <button
              className="btn btn-ghost h-6! px-1.5! text-xs"
              onClick={() => onMove(p.id, "sourced")}
              title="Move back to Sourced"
            >
              <RotateCcw className="size-3.5" /> Restore
            </button>
          ) : (
            <button
              className="btn btn-ghost h-6! px-1!"
              onClick={() => onMove(p.id, "stale")}
              aria-label="Mark as stale"
              title="Mark as stale"
            >
              <Archive className="size-4" />
            </button>
          )}
          <button
            className="btn btn-ghost h-6! px-1!"
            disabled={!prev}
            onClick={() => prev && onMove(p.id, prev.id)}
            aria-label={prev ? `Move back to ${prev.label}` : "First stage"}
            title={prev ? `← ${prev.label}` : undefined}
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            className="btn btn-ghost h-6! px-1!"
            disabled={!next}
            onClick={() => next && onMove(p.id, next.id)}
            aria-label={next ? `Advance to ${next.label}` : "Last stage"}
            title={next ? `${next.label} →` : undefined}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
    </article>
  );
}

/** Dollar size of the company's latest shelf registration, linked to the filing. */
function ShelfValue({ shelf }: { shelf?: Prospect["shelf"] }) {
  if (shelf === undefined || shelf === null) return <div className="font-semibold text-faint" title="Looking up the shelf…">…</div>;
  const text = shelf.kind === "fixed" ? fmtMoneyCompact(shelf.amountUsd) : shelf.kind === "unlimited" ? "Unlimited" : shelf.kind === "resale" ? "Resale only" : "—";
  const hint =
    shelf.kind === "unlimited"
      ? `${shelf.form} filed ${shelf.filingDate}: an automatic shelf has no fixed dollar limit`
      : shelf.kind === "resale"
        ? `${shelf.form} filed ${shelf.filingDate}: a resale registration for selling stockholders, not a company raise`
        : shelf.kind === "fixed"
          ? `${shelf.form} filed ${shelf.filingDate}`
        : "No shelf amount found in the latest S-3 / F-3";
  return shelf.url ? (
    <a href={shelf.url} target="_blank" rel="noreferrer" className="font-semibold hover:text-info" title={hint} draggable={false}>
      {text}
    </a>
  ) : (
    <div className="font-semibold" title={hint}>{text}</div>
  );
}
