"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/format";
import type { SearchHit } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { useFetch } from "@/lib/use-fetch";
import { Spinner } from "@/components/ui/states";

/** Search Yahoo Finance for stocks, ETFs, indices, crypto… */
export function SymbolSearch({ onSelect, className }: { onSelect: (symbol: string) => void; className?: string }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const q = useDebounced(text.trim(), 250);
  const { data, loading } = useFetch<{ quotes: SearchHit[] }>(
    q ? `/api/market/search?q=${encodeURIComponent(q)}&news=0` : null,
  );
  const hits = q ? (data?.quotes ?? []) : [];

  function choose(symbol: string) {
    onSelect(symbol);
    setText("");
    setOpen(false);
  }

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <input
        className="input h-10! pr-9 pl-9"
        placeholder="Search any ticker or company…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setHighlight(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setHighlight((h) => Math.min(h + 1, hits.length - 1));
          else if (e.key === "ArrowUp") setHighlight((h) => Math.max(h - 1, 0));
          else if (e.key === "Enter") {
            e.preventDefault();
            const pick = hits[highlight]?.symbol ?? text.trim().toUpperCase();
            if (pick) choose(pick);
          } else if (e.key === "Escape") setOpen(false);
        }}
        aria-label="Search symbols"
      />
      {loading && <Spinner className="absolute top-1/2 right-3 -translate-y-1/2 text-faint" />}
      {open && hits.length > 0 && (
        <ul className="absolute z-30 mt-1.5 max-h-80 w-full overflow-auto rounded-xl border border-line-strong bg-panel-2 py-1 shadow-2xl">
          {hits.map((h, i) => (
            <li key={h.symbol}>
              <button
                className={cn(
                  "flex w-full items-center gap-3 px-3 py-2 text-left text-sm",
                  i === highlight && "bg-panel-3",
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(h.symbol)}
              >
                <span className="w-20 shrink-0 font-mono font-semibold">{h.symbol}</span>
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                <span className="shrink-0 text-xs text-faint">
                  {[h.type, h.exchange].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
