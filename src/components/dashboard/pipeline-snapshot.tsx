"use client";

import Link from "next/link";
import { ArrowUpRight, KanbanSquare, Sparkles } from "lucide-react";
import { fmtMoneyCompact, fmtRelative } from "@/lib/format";
import { STAGES } from "@/lib/stages";
import type { FilingAnalysis, Prospect } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { ScoreBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Metric } from "@/components/ui/metric";
import { Empty, ErrorNote, Skeleton } from "@/components/ui/states";

/** Pipeline overview for the dashboard: KPIs, stage distribution, latest activity and AI scans. */
export function PipelineSnapshot() {
  const prospects = useFetch<Prospect[]>("/api/prospects");
  const analyses = useFetch<FilingAnalysis[]>("/api/analyses?limit=500");
  const latestScans = analyses.data?.slice(0, 6) ?? [];

  if (prospects.error) return <ErrorNote error={prospects.error} />;
  if (!prospects.data) return <Skeleton className="h-64" />;

  const list = prospects.data;
  const stageOf = (p: Prospect) => STAGES.find((s) => s.id === p.stage)!;
  const active = list.filter((p) => stageOf(p).kind === "active");
  const won = list.filter((p) => stageOf(p).kind === "won");
  const pipelineValue = [...active, ...won].reduce((sum, p) => sum + (p.targetRaiseUsd ?? 0), 0);
  const highPriority = active.filter((p) => p.priority === "high").length;

  const counts = STAGES.map((s) => ({ stage: s, count: list.filter((p) => p.stage === s.id).length }));
  const maxCount = Math.max(1, ...counts.map((c) => c.count));

  const recent = list
    .flatMap((p) => p.activity.map((a) => ({ ...a, ticker: p.ticker })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 7);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Active prospects" value={active.length} hint={`${highPriority} high priority`} />
        <Metric label="Mandates won" value={won.length} hint="Mandate → ATM live" />
        <Metric label="Pipeline target raise" value={fmtMoneyCompact(pipelineValue)} hint="Active + won" />
        <Metric
          label="Filings scanned"
          value={analyses.data?.length ?? "—"}
          hint="with Claude Haiku 5.5"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="Pipeline by stage"
          action={
            <Link href="/pipeline" className="btn btn-ghost btn-sm">
              Open <ArrowUpRight className="size-4" />
            </Link>
          }
        >
          {list.length === 0 ? (
            <Empty icon={<KanbanSquare className="size-6" />} title="No prospects yet">
              Add companies from search, a filing, or the Pipeline page.
            </Empty>
          ) : (
            <ul className="space-y-2">
              {counts.map(({ stage, count }) => (
                <li key={stage.id} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3 text-sm">
                  <span className="truncate text-muted">{stage.label}</span>
                  <div className="h-2.5 rounded-full bg-panel-2">
                    <div
                      className="h-full rounded-full bg-chart transition-all"
                      style={{ width: `${(count / maxCount) * 100}%`, opacity: count ? 1 : 0 }}
                      title={`${stage.label}: ${count}`}
                    />
                  </div>
                  <span className="text-right font-semibold">{count}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Recent activity">
          {recent.length === 0 ? (
            <p className="text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="space-y-3">
              {recent.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <Link
                    href={`/companies/${a.ticker}`}
                    className="w-14 shrink-0 font-mono font-semibold hover:text-info"
                  >
                    {a.ticker}
                  </Link>
                  <span className="min-w-0 flex-1 truncate text-muted" title={a.text}>
                    {a.text}
                  </span>
                  <span className="shrink-0 text-xs text-faint">{fmtRelative(a.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Latest AI filing scans">
          {latestScans.length === 0 ? (
            <Empty icon={<Sparkles className="size-6" />} title="No scans yet">
              Open a company and click <b>Analyze</b> on any filing.
            </Empty>
          ) : (
            <ul className="space-y-3">
              {latestScans.map((a) => (
                <li key={a.id} className="text-sm">
                  <div className="flex items-center gap-2">
                    <Link href={`/companies/${a.ticker}`} className="font-mono font-semibold hover:text-info">
                      {a.ticker}
                    </Link>
                    <span className="text-xs text-faint">{a.form}</span>
                    <span className="ml-auto">
                      <ScoreBadge score={a.result.atmFitScore} />
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-muted">{a.result.recommendedNextStep}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
