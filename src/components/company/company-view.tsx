"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Sparkles } from "lucide-react";
import { cn, fmtNumber, fmtPctChange, fmtPrice, trendClass } from "@/lib/format";
import type { AssetSummary, EdgarCompany, FilingAnalysis, FilingRef, Prospect } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { PriceChart } from "@/components/charts/price-chart";
import { NewsFeed } from "@/components/dashboard/news-feed";
import { AddProspectDialog } from "@/components/pipeline/add-prospect-dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { RangeGauge } from "@/components/ui/range-gauge";
import { Empty, ErrorNote, Skeleton } from "@/components/ui/states";
import { AnalysisCard } from "./analysis-card";
import { AskPanel } from "./ask-panel";
import { AtmCalculator } from "./atm-calculator";
import { AtmReadiness } from "./atm-readiness";
import { ContactsPanel } from "./contacts-panel";
import { FilingsTable } from "./filings-table";
import { ProspectPanel } from "./prospect-panel";

export function CompanyView({ ticker: rawTicker }: { ticker: string }) {
  const ticker = decodeURIComponent(rawTicker).toUpperCase();

  const summary = useFetch<AssetSummary>(`/api/market/summary?symbol=${encodeURIComponent(ticker)}`);
  const edgar = useFetch<EdgarCompany>(`/api/edgar/company/${encodeURIComponent(ticker)}`);
  const cik = edgar.data?.cik;
  const analyses = useFetch<FilingAnalysis[]>(cik ? `/api/analyses?cik=${cik}` : null);
  const prospects = useFetch<Prospect[]>("/api/prospects");

  const [analyzing, setAnalyzing] = useState<Set<string>>(new Set());
  const [analyzeError, setAnalyzeError] = useState<Error | null>(null);
  const [adding, setAdding] = useState(false);

  const prospect = prospects.data?.find((p) => p.ticker === ticker || (cik && p.cik === cik)) ?? null;
  const s = summary.data;
  const e = edgar.data;
  const name = s?.name ?? e?.name ?? ticker;

  function setProspect(p: Prospect | null) {
    prospects.mutate((list) => {
      const rest = (list ?? []).filter((x) => x.ticker !== ticker);
      return p ? [...rest, p] : rest;
    });
  }

  async function analyze(f: FilingRef) {
    if (!cik) return;
    setAnalyzeError(null);
    setAnalyzing((set) => new Set(set).add(f.accession));
    try {
      const a = await fetchJson<FilingAnalysis>("/api/analyze", {
        method: "POST",
        body: JSON.stringify({
          cik,
          ticker,
          accession: f.accession,
          primaryDocument: f.primaryDocument,
          form: f.form,
          filingDate: f.filingDate,
        }),
      });
      analyses.mutate((list) => [a, ...(list ?? [])]);
      if (prospect) prospects.reload(); // pick up the new activity entry
      requestAnimationFrame(() =>
        document.getElementById("analyses")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (err) {
      setAnalyzeError(err as Error);
    } finally {
      setAnalyzing((set) => {
        const next = new Set(set);
        next.delete(f.accession);
        return next;
      });
    }
  }

  // Where the "back" link goes: the page that sent you here (only known in-app pages), otherwise the pipeline.
  const from = useSearchParams().get("from");
  const back =
    from === "/enrich"
      ? { href: "/enrich", label: "Upload & Enrich" }
      : from === "/compliance"
        ? { href: "/compliance", label: "Compliance" }
        : { href: "/pipeline", label: "Pipeline" };

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-6 lg:p-8">
      <Link href={back.href} className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" /> {back.label}
      </Link>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-muted">{ticker}</span>
            {s?.exchange && <Badge>{s.exchange}</Badge>}
            {e?.filerCategory && <Badge>{e.filerCategory}</Badge>}
            {e && <Badge className="font-mono">CIK {Number(e.cik)}</Badge>}
          </div>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight">{name}</h1>
          <div className="mt-1 text-sm text-muted">
            {[s?.sector, s?.industry ?? e?.sicDescription, e?.stateOfIncorporation && `Inc. ${e.stateOfIncorporation}`]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="text-right">
          {s ? (
            <>
              <div className="text-3xl font-semibold tracking-tight">{fmtPrice(s.price, s.currency ?? "USD")}</div>
              <div className={cn("font-semibold", trendClass(s.change))}>
                {s.change != null && s.change > 0 ? "+" : ""}
                {fmtNumber(s.change)} ({fmtPctChange(s.changePercent)}) today
              </div>
            </>
          ) : summary.loading ? (
            <Skeleton className="h-14 w-40" />
          ) : null}
          <div className="mt-2 flex justify-end gap-3 text-xs">
            {e && (
              <a href={e.edgarUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-info">
                EDGAR <ExternalLink className="size-3" />
              </a>
            )}
            <a
              href={`https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-muted hover:text-info"
            >
              Yahoo Finance <ExternalLink className="size-3" />
            </a>
            {s?.website && (
              <a href={s.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-info">
                Website <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </div>
      </div>

      {summary.error && edgar.error && <ErrorNote error={`${ticker}: ${summary.error.message}`} />}

      <AtmReadiness summary={s} edgar={e} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <Card title="Price">
            {s && s.fiftyTwoWeekLow != null && s.fiftyTwoWeekHigh != null && (
              <div className="mb-4 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
                <div>
                  <div className="text-xs text-faint">12-month low</div>
                  <div className="font-semibold tabular-nums">{fmtPrice(s.fiftyTwoWeekLow, s.currency ?? "USD")}</div>
                </div>
                <div>
                  <div className="text-xs text-faint">12-month high</div>
                  <div className="font-semibold tabular-nums">{fmtPrice(s.fiftyTwoWeekHigh, s.currency ?? "USD")}</div>
                </div>
                <div className="w-44">
                  <div className="mb-0.5 text-xs text-faint" title="(price − low) ÷ (high − low): 0% = at the 12-month low, 100% = at the high">
                    Position in 12-month range
                  </div>
                  <RangeGauge price={s.price} low={s.fiftyTwoWeekLow} high={s.fiftyTwoWeekHigh} className="w-full" />
                </div>
              </div>
            )}
            <PriceChart symbol={ticker} defaultRange="1y" height={260} />
          </Card>

          <AskPanel ticker={ticker} />

          <Card
            title="SEC filings"
            subtitle={e ? `${e.filings.length} most recent filings from EDGAR` : undefined}
          >
            {analyzeError && <ErrorNote error={analyzeError} className="mb-3" />}
            {edgar.error ? (
              <ErrorNote error={edgar.error} />
            ) : !e ? (
              <Skeleton className="h-64" />
            ) : (
              <FilingsTable
                filings={e.filings}
                analyzing={analyzing}
                analyzedAccessions={new Set((analyses.data ?? []).map((a) => a.accession))}
                onAnalyze={analyze}
              />
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <AtmCalculator summary={s} />
          {prospects.data ? (
            <ProspectPanel prospect={prospect} onChange={setProspect} onAdd={() => setAdding(true)} />
          ) : (
            <Skeleton className="h-48" />
          )}
          <ContactsPanel ticker={ticker} summary={s} />
          {s?.description && (
            <Card title="Business">
              <p className="line-clamp-[10] text-sm leading-relaxed text-muted">{s.description}</p>
            </Card>
          )}
          <Card title="News" subtitle="Yahoo Finance" className="max-h-[560px]" bodyClassName="overflow-y-auto">
            <NewsFeed query={ticker} count={10} />
          </Card>
        </div>
      </div>

      <section id="analyses" className="scroll-mt-6">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="size-5 text-accent" />
          <h2 className="text-lg font-bold">AI filing analyses</h2>
          <span className="text-sm text-muted">Claude Haiku 5.5</span>
        </div>
        {analyses.data?.length ? (
          <div className="space-y-3">
            {analyses.data.map((a, i) => (
              <AnalysisCard key={a.id} analysis={a} defaultOpen={i === 0} />
            ))}
          </div>
        ) : (
          <div className="card">
            <Empty icon={<Sparkles className="size-6" />} title="No analyses yet">
              Click <b>Analyze</b> on a 10-Q, 10-K, S-3 or 424B filing above. Claude reads the whole document and pulls
              out liquidity, shelf/ATM status, financings, risks and an ATM-fit score.
            </Empty>
          </div>
        )}
      </section>

      <AddProspectDialog
        open={adding}
        initialTicker={ticker}
        onClose={() => setAdding(false)}
        onCreated={(p) => setProspect(p)}
      />
    </div>
  );
}
