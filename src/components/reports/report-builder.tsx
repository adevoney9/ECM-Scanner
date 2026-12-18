"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Search, Sparkles } from "lucide-react";
import { fmtDate } from "@/lib/format";
import { DEFAULT_OPTIONS, EMPHASIS, type ReportOptions } from "@/lib/report-options";
import type { EdgarCompany, Report } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { FormBadge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui/states";
import { Field, IncludeFields, LookFields, RecipientFields, type SetOption } from "./options-fields";

const MAX_FILINGS = 6;
const RELEVANT = /^(10-K|10-Q|20-F|40-F|6-K|8-K|S-3|F-3|S-1|F-1|424B|DEF 14A)/;

/** Step 1: pick the company. Step 2: choose what Claude reads and writes, and how the report looks. */
export function ReportBuilder() {
  const router = useRouter();
  const params = useSearchParams();
  const [input, setInput] = useState((params.get("ticker") ?? "").toUpperCase());
  const [ticker, setTicker] = useState((params.get("ticker") ?? "").toUpperCase());
  const [o, setO] = useState<ReportOptions>(DEFAULT_OPTIONS);
  const [picked, setPicked] = useState<string[] | null>(null); // null = the defaults
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const company = useFetch<EdgarCompany>(ticker ? `/api/edgar/company/${encodeURIComponent(ticker)}` : null);

  // "Regenerate with new options": start from an existing report's settings.
  const fromId = params.get("from");
  const from = useFetch<Report>(fromId ? `/api/reports/${fromId}` : null);
  useEffect(() => {
    const prev = from.data?.data.options;
    if (!prev) return;
    const t = setTimeout(() => {
      setO({ ...DEFAULT_OPTIONS, ...prev });
      setPicked(prev.filingAccessions.length ? prev.filingAccessions : null);
    }, 0);
    return () => clearTimeout(t);
  }, [from.data]);

  const set: SetOption = (key, value) => setO((prev) => ({ ...prev, [key]: value }));

  const filings = useMemo(() => (company.data?.filings ?? []).filter((f) => RELEVANT.test(f.form)).slice(0, 30), [company.data]);
  const defaults = useMemo(() => {
    const fs = company.data?.filings ?? [];
    const annual = fs.find((f) => /^(10-K|20-F|40-F)$/.test(f.form));
    const q = annual && fs.find((f) => f.form === "10-Q" && f.filingDate > annual.filingDate);
    return [annual?.accession, q?.accession].filter((x): x is string => !!x);
  }, [company.data]);
  const selected = picked ?? defaults;

  function toggleFiling(acc: string, on: boolean) {
    const next = on ? [...selected, acc] : selected.filter((a) => a !== acc);
    setPicked(next.slice(0, MAX_FILINGS));
  }

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const report = await fetchJson<Report>("/api/reports", {
        method: "POST",
        body: JSON.stringify({ ticker, options: { ...o, filingAccessions: selected } }),
      });
      router.push(`/reports/${report.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1000px] space-y-5 p-6 lg:p-8">
      <Link href="/reports" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" /> Reports
      </Link>
      <PageHeader title="New report" subtitle="Choose the company, tell Claude what to focus on, and set how the report looks" />

      <Card title="1. Company">
        <form
          className="flex items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setTicker(input.trim().toUpperCase());
            setPicked(null);
          }}
        >
          <input className="input w-48 font-mono uppercase" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ticker" maxLength={12} aria-label="Ticker" />
          <button className="btn btn-secondary" disabled={!input.trim()}>
            <Search className="size-4" /> Load company
          </button>
          {company.data && <span className="truncate text-sm text-muted">{company.data.name}</span>}
        </form>
        {company.error && <ErrorNote error={company.error} className="mt-3" />}
      </Card>

      {ticker && company.data && (
        <>
          <Card title="2. Who it's for" subtitle="Shown in the report header">
            <RecipientFields o={o} set={set} />
          </Card>

          <Card title="3. What to write">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Written for">
                <select className="input" value={o.audience} onChange={(e) => set("audience", e.target.value as ReportOptions["audience"])}>
                  <option value="cfo">The CFO (liquidity & mechanics)</option>
                  <option value="ceo">The CEO (strategy & growth)</option>
                  <option value="board">The board (governance & dilution)</option>
                </select>
              </Field>
              <Field label="Writing style">
                <select className="input" value={o.style} onChange={(e) => set("style", e.target.value as ReportOptions["style"])}>
                  <option value="straightforward">Straightforward (plain, relationship tone)</option>
                  <option value="financial">Financial detail (figures & filing cites)</option>
                </select>
              </Field>
              <Field label="Length">
                <select className="input" value={o.length} onChange={(e) => set("length", e.target.value as ReportOptions["length"])}>
                  <option value="brief">Brief</option>
                  <option value="standard">Standard</option>
                  <option value="detailed">Detailed</option>
                </select>
              </Field>
            </div>
            <div className="mt-4">
              <div className="mb-1 text-sm font-semibold">Include</div>
              <IncludeFields o={o} set={set} />
              <p className="mt-1 text-xs text-faint">Unchecked sections aren&apos;t written, which also saves Claude tokens.</p>
            </div>
            <div className="mt-4">
              <div className="mb-1 text-sm font-semibold">Lead the pitch with</div>
              <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {EMPHASIS.map((e) => (
                  <label key={e.key} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={o.emphasis.includes(e.key)}
                      onChange={(ev) => set("emphasis", ev.target.checked ? [...o.emphasis, e.key] : o.emphasis.filter((k) => k !== e.key))}
                    />
                    {e.label}
                  </label>
                ))}
              </div>
            </div>
          </Card>

          <Card title="4. Your input for this company" subtitle="Optional. Claude treats this as the bank's own context, not as something from the filings.">
            <div className="space-y-3">
              <Field label="Angle / what we want to say" hint="e.g. They just announced a second plant. Lead with how an ATM funds the build without a discounted deal.">
                <textarea className="input" rows={3} value={o.focusNotes} onChange={(e) => set("focusNotes", e.target.value)} />
              </Field>
              <Field label="Make sure it covers" hint="e.g. Their Nasdaq compliance deadline; the pending FDA decision">
                <textarea className="input" rows={2} value={o.mustInclude} onChange={(e) => set("mustInclude", e.target.value)} />
              </Field>
              <Field label="Don't mention" hint="e.g. The 2024 reverse split; our competitor by name">
                <textarea className="input" rows={2} value={o.avoid} onChange={(e) => set("avoid", e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card
            title="5. Filings Claude reads"
            subtitle={`Pick up to ${MAX_FILINGS}. The latest 10-K and any later 10-Q are chosen for you. More filings cost more tokens.`}
          >
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {filings.map((f) => {
                const on = selected.includes(f.accession);
                return (
                  <li key={f.accession} className="flex items-center gap-3 py-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && selected.length >= MAX_FILINGS}
                      onChange={(e) => toggleFiling(f.accession, e.target.checked)}
                      aria-label={`${f.form} filed ${f.filingDate}`}
                    />
                    <FormBadge form={f.form} />
                    <span className="text-muted">{fmtDate(f.filingDate)}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-faint">{f.description}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-faint">{selected.length} selected</p>
          </Card>

          <Card title="6. How it looks" subtitle="You can also change this after the report is generated, at no cost.">
            <LookFields o={o} set={set} />
          </Card>

          {error && <ErrorNote error={error} />}
          <div className="flex items-center gap-3">
            <button className="btn btn-primary" onClick={generate} disabled={busy || selected.length === 0}>
              {busy ? <Spinner /> : <Sparkles className="size-4" />} {busy ? `Writing ${ticker} report…` : "Generate report"}
            </button>
            {busy && <span className="text-sm text-muted">This takes 30–90 seconds. Keep this page open.</span>}
          </div>
        </>
      )}
      {ticker && company.loading && <Skeleton className="h-64" />}
    </div>
  );
}
