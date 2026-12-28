"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileDown, FileText, ShieldCheck, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { fmtDate, fmtRelative } from "@/lib/format";
import type { ComplianceItem, Report, ReportSummary } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { downloadReportDocx } from "@/lib/download-docx";
import { complianceStatusOf, latestByReport } from "@/lib/compliance-status";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty, ErrorNote, Skeleton, Spinner } from "@/components/ui/states";

export function ReportsView() {
  const router = useRouter();
  const reports = useFetch<ReportSummary[]>("/api/reports");
  const compliance = useFetch<ComplianceItem[]>("/api/compliance");
  const inCompliance = latestByReport(compliance.data);
  const [ticker, setTicker] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wordBusy, setWordBusy] = useState<string | null>(null);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    const t = ticker.trim().toUpperCase();
    if (!t || busy) return;
    setBusy(t);
    setError(null);
    try {
      const report = await fetchJson<Report>("/api/reports", { method: "POST", body: JSON.stringify({ ticker: t }) });
      router.push(`/reports/${report.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  async function word(r: ReportSummary) {
    setError(null);
    setWordBusy(r.id);
    try {
      await downloadReportDocx(r.id);
    } catch (err) {
      setError(`${r.ticker}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setWordBusy(null);
    }
  }

  async function toCompliance(r: ReportSummary) {
    setError(null);
    setWordBusy(`c:${r.id}`);
    try {
      await fetchJson("/api/compliance", { method: "POST", body: JSON.stringify({ reportId: r.id }) });
      compliance.reload();
    } catch (err) {
      setError(`${r.ticker}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setWordBusy(null);
    }
  }

  async function remove(r: ReportSummary) {
    if (!confirm(`Delete the ${r.ticker} report from ${fmtDate(r.createdAt)}?`)) return;
    await fetchJson(`/api/reports/${r.id}`, { method: "DELETE" });
    reports.reload();
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 p-6 lg:p-8">
      <PageHeader title="Reports" subtitle="AC Sunshine Securities at-the-market reports for outreach, saved for reuse" />

      <Card title="Generate a report" subtitle="Quick generate uses the standard settings. Customize lets you choose the content, filings and look first.">
        <form onSubmit={generate} className="flex flex-wrap items-center gap-3">
          <input
            className="input w-48 font-mono uppercase"
            placeholder="Ticker, e.g. NEOV"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            disabled={!!busy}
            maxLength={12}
            aria-label="Ticker"
          />
          <button className="btn btn-primary" disabled={!ticker.trim() || !!busy}>
            {busy ? <Spinner /> : <Sparkles className="size-4" />} {busy ? `Writing ${busy} report…` : "Quick generate"}
          </button>
          <Link
            href={`/reports/new?ticker=${encodeURIComponent(ticker.trim().toUpperCase())}`}
            className={`btn btn-secondary ${!ticker.trim() || busy ? "pointer-events-none opacity-50" : ""}`}
          >
            <SlidersHorizontal className="size-4" /> Customize…
          </Link>
          {busy && <span className="text-sm text-muted">This takes 30–90 seconds. Keep this page open.</span>}
        </form>
        {error && <ErrorNote error={error} className="mt-3" />}
      </Card>

      <Card title="Report repository" subtitle="Every report generated so far">
        {reports.error ? (
          <ErrorNote error={reports.error} />
        ) : !reports.data ? (
          <Skeleton className="h-40" />
        ) : reports.data.length === 0 ? (
          <Empty icon={<FileText className="size-6" />} title="No reports yet">
            Generate your first report above.
          </Empty>
        ) : (
          <ul className="divide-y divide-line">
            {reports.data.map((r) => (
              <li key={r.id} className="flex items-center gap-4 py-3 text-sm">
                <Link href={`/reports/${r.id}`} className="font-mono w-16 shrink-0 font-semibold hover:text-info">
                  {r.ticker}
                </Link>
                <Link href={`/reports/${r.id}`} className="min-w-0 flex-1 truncate hover:text-info">
                  {r.companyName}
                </Link>
                {inCompliance.get(r.id) && (
                  <Link
                    href="/compliance"
                    title={`Sent to compliance ${fmtDate(inCompliance.get(r.id)!.createdAt)}. Click to open the Compliance tab.`}
                  >
                    <Badge tone={complianceStatusOf(inCompliance.get(r.id)!.status).tone}>
                      <ShieldCheck className="size-3" /> {complianceStatusOf(inCompliance.get(r.id)!.status).label}
                    </Badge>
                  </Link>
                )}
                <span className="hidden text-xs text-faint sm:block" title={`${r.usage.inputTokens.toLocaleString()} in / ${r.usage.outputTokens.toLocaleString()} out tokens`}>
                  {r.model}
                </span>
                <span className="shrink-0 text-xs text-faint" title={r.createdAt}>
                  {fmtDate(r.createdAt)} · {fmtRelative(r.createdAt)}
                </span>
                <Link href={`/reports/${r.id}`} className="btn btn-ghost btn-sm">
                  Open
                </Link>
                <button className="btn btn-ghost btn-sm" onClick={() => word(r)} disabled={wordBusy === r.id} title="Download as a Word document">
                  {wordBusy === r.id ? <Spinner /> : <FileDown className="size-4" />} Word
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => toCompliance(r)}
                  disabled={wordBusy === `c:${r.id}`}
                  title="Send to the Compliance tab as a Word file for review"
                >
                  {wordBusy === `c:${r.id}` ? <Spinner /> : <ShieldCheck className="size-4" />} {inCompliance.has(r.id) ? "Send again" : "Compliance"}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => remove(r)} aria-label={`Delete ${r.ticker} report`}>
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
