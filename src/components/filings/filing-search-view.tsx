"use client";

import Link from "next/link";
import { useState } from "react";
import { ExternalLink, FileSearch, Plus, Search } from "lucide-react";
import { fmtDate } from "@/lib/format";
import type { FullTextResults } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { AddProspectDialog } from "@/components/pipeline/add-prospect-dialog";
import { FormBadge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty, ErrorNote, Skeleton, Spinner } from "@/components/ui/states";

interface Query {
  q: string;
  forms: string;
  startdt: string;
  enddt: string;
}

const isoDaysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);

/** Saved searches that surface likely ATM candidates. */
const PRESETS: { label: string; hint: string; query: Omit<Query, "startdt" | "enddt">; days: number }[] = [
  {
    label: "New ATM prospectus supplements",
    hint: "424B5s mentioning an at-the-market offering",
    query: { q: '"at the market offering"', forms: "424B5" },
    days: 30,
  },
  {
    label: "New shelf registrations",
    hint: "S-3 shelves that could support an ATM",
    query: { q: '"from time to time"', forms: "S-3" },
    days: 30,
  },
  {
    label: "Going-concern 10-Qs",
    hint: "Companies disclosing substantial doubt",
    query: { q: '"substantial doubt" "going concern"', forms: "10-Q" },
    days: 60,
  },
  {
    label: "Sales agreements (8-K)",
    hint: "Equity distribution / sales agreements",
    query: { q: '"equity distribution agreement" OR "sales agreement"', forms: "8-K" },
    days: 30,
  },
  {
    label: "ATM terminations",
    hint: "Programs ended: a possible opening for a new agent",
    query: { q: '"termination of" "sales agreement"', forms: "8-K" },
    days: 90,
  },
];

const PAGE_SIZE = 100; // EDGAR full-text search returns 100 hits per page

export function FilingSearchView() {
  // Dates are filled in when a preset is clicked (not at render time, which Next.js prerenders).
  const [form, setForm] = useState<Query>({ ...PRESETS[0].query, startdt: "", enddt: "" });
  const [submitted, setSubmitted] = useState<Query | null>(null);
  const [page, setPage] = useState(0);
  const [addTicker, setAddTicker] = useState<string | null>(null);

  const url = submitted
    ? `/api/edgar/search?${new URLSearchParams({ ...submitted, from: String(page * PAGE_SIZE) })}`
    : null;
  const { data, error, loading } = useFetch<FullTextResults>(url);

  function run(q: Query) {
    setForm(q);
    setSubmitted(q);
    setPage(0);
  }

  const totalPages = data ? Math.ceil(Math.min(data.total, 10_000) / PAGE_SIZE) : 0;

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Filing Search"
        subtitle="Full-text search across SEC EDGAR filings to source new ATM prospects"
      />

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            className="card px-3.5 py-2.5 text-left transition-colors hover:border-line-strong"
            onClick={() => run({ ...p.query, startdt: isoDaysAgo(p.days), enddt: "" })}
          >
            <div className="text-sm font-semibold">{p.label}</div>
            <div className="text-xs text-muted">{p.hint}</div>
          </button>
        ))}
      </div>

      <Card>
        <form
          className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem_10rem_10rem_auto] md:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            // A forms-only search with no dates would return filings from every year; default to the last 30 days.
            run(!form.q.trim() && !form.startdt ? { ...form, startdt: isoDaysAgo(30) } : form);
          }}
        >
          <label className="block">
            <span className="eyebrow">Search terms (optional)</span>
            <input
              className="input mt-1"
              value={form.q}
              onChange={(e) => setForm({ ...form, q: e.target.value })}
              placeholder='Leave blank to search by form type only'
            />
          </label>
          <label className="block">
            <span className="eyebrow">Forms</span>
            <input
              className="input mt-1 font-mono"
              value={form.forms}
              onChange={(e) => setForm({ ...form, forms: e.target.value })}
              placeholder="424B5,S-3"
            />
          </label>
          <label className="block">
            <span className="eyebrow">From</span>
            <input
              type="date"
              className="input mt-1"
              value={form.startdt}
              onChange={(e) => setForm({ ...form, startdt: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="eyebrow">To</span>
            <input
              type="date"
              className="input mt-1"
              value={form.enddt}
              onChange={(e) => setForm({ ...form, enddt: e.target.value })}
            />
          </label>
          <button className="btn btn-primary" disabled={(!form.q.trim() && !form.forms.trim()) || loading}>
            {loading ? <Spinner /> : <Search className="size-4" />} Search
          </button>
        </form>
        <p className="mt-2 text-xs text-faint">
          Search terms are optional: enter just form types (e.g. 424B5, S-3) to list every recent filing of that type. With no dates, form-only searches cover the last 30 days. Use quotes for exact phrases; OR between alternatives.
        </p>
      </Card>

      {error && <ErrorNote error={error} />}

      {!submitted ? (
        <div className="card">
          <Empty icon={<FileSearch className="size-6" />} title="Pick a preset or run a search">
            Results link to each filing on SEC.gov, to the company&apos;s research page, and straight into your pipeline.
          </Empty>
        </div>
      ) : loading && !data ? (
        <Skeleton className="h-96" />
      ) : data ? (
        <Card
          title={`${data.total.toLocaleString()}${data.total >= 10_000 ? "+" : ""} filings`}
          subtitle={`Page ${page + 1} of ${Math.max(totalPages, 1)}`}
          action={
            totalPages > 1 && (
              <>
                <button className="btn btn-secondary btn-sm" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={page + 1 >= totalPages || loading}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </>
            )
          }
        >
          {data.hits.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No filings match.</p>
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-5!">Filed</th>
                    <th>Company</th>
                    <th>Form</th>
                    <th>Document</th>
                    <th className="pr-5! text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.hits.map((h) => (
                    <tr key={h.id}>
                      <td className="pl-5! whitespace-nowrap text-muted">{fmtDate(h.fileDate)}</td>
                      <td className="max-w-xs">
                        <div className="truncate font-semibold" title={h.companyName}>
                          {h.companyName}
                        </div>
                        {h.ticker && <div className="font-mono text-xs text-muted">{h.ticker}</div>}
                      </td>
                      <td>
                        <FormBadge form={h.form} />
                      </td>
                      <td className="max-w-xs truncate text-muted" title={h.description ?? undefined}>
                        {h.description ?? "—"}
                      </td>
                      <td className="pr-5!">
                        <div className="flex justify-end gap-1">
                          {h.url && (
                            <a href={h.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" title="Open on SEC.gov">
                              <ExternalLink className="size-3.5" />
                            </a>
                          )}
                          {h.ticker && (
                            <>
                              <Link href={`/companies/${encodeURIComponent(h.ticker)}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm">
                                Research
                              </Link>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => setAddTicker(h.ticker)}
                                title="Add to pipeline"
                              >
                                <Plus className="size-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      <AddProspectDialog
        open={addTicker !== null}
        initialTicker={addTicker ?? ""}
        onClose={() => setAddTicker(null)}
        onCreated={() => undefined}
      />
    </div>
  );
}
