"use client";

import { useState } from "react";
import { CheckCircle2, ExternalLink, Sparkles } from "lucide-react";
import { fmtDate } from "@/lib/format";
import type { FilingRef } from "@/lib/types";
import { FormBadge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/states";

const FILTERS = [
  { id: "all", label: "All", test: (f: string) => !/^[345](\/A)?$/.test(f) },
  { id: "offerings", label: "Offerings", test: (f: string) => /^(S-3|S-1|F-3|424B|FWP|EFFECT)/.test(f) },
  { id: "periodic", label: "10-K / 10-Q", test: (f: string) => /^(10-K|10-Q|20-F|40-F|6-K)/.test(f) },
  { id: "current", label: "8-K", test: (f: string) => /^8-K/.test(f) },
  { id: "insider", label: "Insider", test: (f: string) => /^[345](\/A)?$/.test(f) },
] as const;

const PAGE = 25;

export function FilingsTable({
  filings,
  analyzedAccessions,
  analyzing,
  onAnalyze,
}: {
  filings: FilingRef[];
  analyzedAccessions: Set<string>;
  analyzing: Set<string>;
  onAnalyze: (f: FilingRef) => void;
}) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [limit, setLimit] = useState(PAGE);
  const test = FILTERS.find((f) => f.id === filter)!.test;
  const rows = filings.filter((f) => test(f.form));

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            className="chip"
            data-active={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setLimit(PAGE);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="-mx-5 overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th className="pl-5!">Filed</th>
              <th>Form</th>
              <th>Description</th>
              <th className="pr-5! text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((f) => {
              const busy = analyzing.has(f.accession);
              const done = analyzedAccessions.has(f.accession);
              const scannable = !!f.primaryDocument && !/\.pdf$/i.test(f.primaryDocument);
              return (
                <tr key={f.accession + f.primaryDocument}>
                  <td className="pl-5! whitespace-nowrap text-muted">{fmtDate(f.filingDate)}</td>
                  <td>
                    <FormBadge form={f.form} />
                  </td>
                  <td className="max-w-md truncate text-muted" title={f.description ?? undefined}>
                    {f.description ?? f.primaryDocument}
                  </td>
                  <td className="pr-5!">
                    <div className="flex justify-end gap-1">
                      <a href={f.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" title="Open on SEC.gov">
                        <ExternalLink className="size-3.5" />
                      </a>
                      {scannable && (
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => onAnalyze(f)}
                          title="Scan this filing with Claude Haiku 5.5"
                        >
                          {busy ? (
                            <Spinner className="size-3.5" />
                          ) : done ? (
                            <CheckCircle2 className="size-3.5 text-up" />
                          ) : (
                            <Sparkles className="size-3.5 text-accent" />
                          )}
                          {busy ? "Scanning…" : done ? "Re-scan" : "Analyze"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="py-6 text-center text-sm text-muted">No filings of this type.</p>}
      {rows.length > limit && (
        <div className="mt-3 text-center">
          <button className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + PAGE)}>
            Show more ({rows.length - limit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
