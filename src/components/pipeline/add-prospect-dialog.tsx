"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { PRIORITIES, STAGES } from "@/lib/stages";
import type { Priority, Prospect, StageId, TickerMatch } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { ErrorNote, Spinner } from "@/components/ui/states";

export function AddProspectDialog({
  open,
  onClose,
  onCreated,
  initialTicker = "",
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (p: Prospect) => void;
  initialTicker?: string;
}) {
  if (!open) return null;
  // Remount on open so the form starts fresh each time.
  return <DialogBody key={initialTicker} onClose={onClose} onCreated={onCreated} initialTicker={initialTicker} />;
}

function DialogBody({
  onClose,
  onCreated,
  initialTicker,
}: {
  onClose: () => void;
  onCreated: (p: Prospect) => void;
  initialTicker: string;
}) {
  const [ticker, setTicker] = useState(initialTicker.toUpperCase());
  const [picked, setPicked] = useState<TickerMatch | null>(null);
  const [showSuggest, setShowSuggest] = useState(false);
  const [stage, setStage] = useState<StageId>("sourced");
  const [priority, setPriority] = useState<Priority>("medium");
  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = useDebounced(ticker.trim(), 200);
  const suggestions = useFetch<TickerMatch[]>(
    showSuggest && q.length >= 1 ? `/api/edgar/lookup?q=${encodeURIComponent(q)}` : null,
  );

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const targetM = Number(target);
      const p = await fetchJson<Prospect>("/api/prospects", {
        method: "POST",
        body: JSON.stringify({
          ticker: ticker.trim(),
          stage,
          priority,
          targetRaiseUsd: target && targetM > 0 ? targetM * 1_000_000 : null,
          notes,
        }),
      });
      onCreated(p);
      onClose();
    } catch (err) {
      setError(err as Error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-prospect-title"
        className="card w-full max-w-lg shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="add-prospect-title" className="text-lg font-semibold">
            Add prospect
          </h2>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <label className="relative block">
            <span className="eyebrow">Ticker</span>
            <input
              ref={inputRef}
              className="input mt-1.5 font-mono uppercase"
              placeholder="e.g. ACME"
              value={ticker}
              autoComplete="off"
              onChange={(e) => {
                setTicker(e.target.value.toUpperCase());
                setPicked(null);
                setShowSuggest(true);
              }}
              onBlur={() => setTimeout(() => setShowSuggest(false), 150)}
              required
            />
            {picked && <span className="mt-1 block text-xs text-muted">{picked.name}</span>}
            {showSuggest && (suggestions.data?.length ?? 0) > 0 && (
              <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line-strong bg-panel-2 py-1 shadow-xl">
                {suggestions.data!.map((s) => (
                  <li key={s.ticker}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-panel-3"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setTicker(s.ticker);
                        setPicked(s);
                        setShowSuggest(false);
                      }}
                    >
                      <span className="w-16 font-mono font-semibold">{s.ticker}</span>
                      <span className="truncate text-muted">{s.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="eyebrow">Stage</span>
              <select className="input mt-1.5" value={stage} onChange={(e) => setStage(e.target.value as StageId)}>
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="eyebrow">Priority</span>
              <select
                className="input mt-1.5"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="eyebrow">Target raise ($ millions, optional)</span>
            <input
              className="input mt-1.5"
              inputMode="decimal"
              placeholder="e.g. 50"
              value={target}
              onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ""))}
            />
          </label>

          <label className="block">
            <span className="eyebrow">Notes</span>
            <textarea
              className="input mt-1.5"
              rows={3}
              placeholder="Why this company, who to call…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          {error && <ErrorNote error={error} />}
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !ticker.trim()}>
            {saving && <Spinner />}
            Add to pipeline
          </button>
        </div>
      </form>
    </div>
  );
}
