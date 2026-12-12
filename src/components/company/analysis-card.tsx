import type { ReactNode } from "react";
import { AlertTriangle, ExternalLink, Lightbulb, Target } from "lucide-react";
import { fmtDate, fmtMoneyCompact, fmtNumber, fmtRelative } from "@/lib/format";
import type { FilingAnalysis } from "@/lib/types";
import { Badge, FormBadge, ScoreBadge } from "@/components/ui/badge";

const LABELS: Record<string, string> = {
  effective: "Effective",
  filed_not_effective: "Filed, not yet effective",
  none_mentioned: "Not mentioned",
  unclear: "Unclear",
  active: "Active",
  exhausted: "Exhausted",
  terminated: "Terminated",
  yes: "Yes",
  no: "No",
};

export function AnalysisCard({ analysis, defaultOpen }: { analysis: FilingAnalysis; defaultOpen?: boolean }) {
  const r = analysis.result;
  return (
    <details open={defaultOpen} className="group card overflow-hidden" id={`analysis-${analysis.id}`}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4 hover:bg-panel-2">
        <FormBadge form={analysis.form} />
        <span className="text-sm font-semibold">Filed {fmtDate(analysis.filingDate)}</span>
        <ScoreBadge score={r.atmFitScore} />
        {r.goingConcernWarning && (
          <Badge tone="down">
            <AlertTriangle className="size-3" /> Going concern
          </Badge>
        )}
        <span className="ml-auto text-xs text-faint">
          {analysis.model} · {fmtRelative(analysis.createdAt)}
        </span>
        <p className="w-full text-sm text-muted group-open:hidden">{r.summary}</p>
      </summary>

      <div className="space-y-5 border-t border-line px-5 py-5 text-sm">
        <p className="leading-relaxed">{r.summary}</p>

        <div className="grid gap-4 md:grid-cols-3">
          <Section title="Liquidity">
            <Row label="Cash & investments" value={fmtMoneyCompact(r.liquidity.cashAndEquivalentsUsd)} />
            <Row label="Quarterly burn" value={fmtMoneyCompact(r.liquidity.quarterlyCashBurnUsd)} />
            <Row
              label="Runway"
              value={r.liquidity.runwayMonths != null ? `${fmtNumber(r.liquidity.runwayMonths, 1)} months` : "—"}
            />
            <Row label="As of" value={fmtDate(r.liquidity.asOfDate)} />
            <p className="mt-2 text-muted">{r.liquidity.commentary}</p>
          </Section>

          <Section title="Shelf & existing ATM">
            <Row label="Shelf (S-3)" value={LABELS[r.shelfRegistration.status]} />
            <Row label="Baby-shelf limited" value={LABELS[r.babyShelfLimited]} />
            <Row label="ATM program" value={LABELS[r.existingAtmProgram.status]} />
            {r.existingAtmProgram.salesAgents.length > 0 && (
              <Row label="Agents" value={r.existingAtmProgram.salesAgents.join(", ")} />
            )}
            <Row label="Program size" value={fmtMoneyCompact(r.existingAtmProgram.programSizeUsd)} />
            <Row label="Sold to date" value={fmtMoneyCompact(r.existingAtmProgram.soldToDateUsd)} />
            <p className="mt-2 text-muted">
              {[r.shelfRegistration.details, r.existingAtmProgram.details].filter(Boolean).join(" ")}
            </p>
          </Section>

          <Section title="Capital needs">
            <p>{r.capitalNeeds}</p>
            {r.useOfProceeds && (
              <p className="mt-2 text-muted">
                <span className="font-semibold text-text">Use of proceeds: </span>
                {r.useOfProceeds}
              </p>
            )}
          </Section>
        </div>

        {r.recentFinancings.length > 0 && (
          <Section title="Recent financings">
            <ul className="divide-y divide-line">
              {r.recentFinancings.map((f, i) => (
                <li key={i} className="flex gap-3 py-2">
                  <span className="w-24 shrink-0 text-muted">{fmtDate(f.date)}</span>
                  <span className="w-40 shrink-0 font-semibold">{f.type}</span>
                  <span className="w-20 shrink-0">{fmtMoneyCompact(f.amountUsd)}</span>
                  <span className="min-w-0 text-muted">{f.description}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Section title="Risk flags">
            <ChipList items={r.riskFlags} tone="down" empty="None noted" />
          </Section>
          <Section title="Catalysts">
            <ChipList items={r.catalysts} tone="info" empty="None noted" />
          </Section>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Callout icon={<Target className="size-4 text-info" />} title="Why this score">
            {r.atmFitRationale}
          </Callout>
          <Callout icon={<Lightbulb className="size-4 text-warn" />} title="Recommended next step">
            {r.recommendedNextStep}
          </Callout>
        </div>

        <div className="flex items-center justify-between text-xs text-faint">
          <span>
            {analysis.usage.inputTokens.toLocaleString()} input · {analysis.usage.outputTokens.toLocaleString()} output
            tokens · AI-generated; verify against the filing.
          </span>
          <a href={analysis.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-info">
            Open filing <ExternalLink className="size-3" />
          </a>
        </div>
      </div>
    </details>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="eyebrow mb-2">{title}</h4>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <span className="text-muted">{label}</span>
      <span className="text-right font-semibold">{value}</span>
    </div>
  );
}

function ChipList({ items, tone, empty }: { items: string[]; tone: "down" | "info"; empty: string }) {
  if (items.length === 0) return <p className="text-muted">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((t, i) => (
        <Badge key={i} tone={tone} className="font-normal whitespace-normal">
          {t}
        </Badge>
      ))}
    </div>
  );
}

function Callout({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-panel-2 p-3.5">
      <div className="mb-1 flex items-center gap-2 font-semibold">
        {icon}
        {title}
      </div>
      <p className="text-muted">{children}</p>
    </div>
  );
}
