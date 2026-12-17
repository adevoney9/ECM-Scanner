"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Pencil, Printer, RefreshCw, Save, SlidersHorizontal, Sun } from "lucide-react";
import { fmtCompact, fmtDate, fmtMoneyCompact, fmtNumber } from "@/lib/format";
import { DEFAULT_OPTIONS, THEMES, type ReportOptions } from "@/lib/report-options";
import type { ReportNarrative } from "@/lib/report-schema";
import type { Report } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui/states";
import { IncludeFields, LookFields, RecipientFields, type SetOption } from "./options-fields";

// Colors come from CSS variables set on the page, so the theme can change without touching the markup.
const NAVY = "var(--brand)";
const GOLD = "var(--accent)";
const DASH = "—";

const money = (n: number | null | undefined) => (n == null ? DASH : fmtMoneyCompact(n));
const num = (n: number | null | undefined) => (n == null ? DASH : fmtCompact(n));

export function LegacyReportView({ id }: { id: string }) {
  const { data: report, error, reload } = useFetch<Report>(`/api/reports/${id}`);
  const [opts, setOpts] = useState<ReportOptions>(DEFAULT_OPTIONS);
  const [draft, setDraft] = useState<ReportNarrative | null>(null);
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Load the saved options and text into editable state once the report arrives.
  useEffect(() => {
    if (!report) return;
    const t = setTimeout(() => {
      setOpts({ ...DEFAULT_OPTIONS, ...report.data.options });
      setDraft(structuredClone(report.data.narrative as ReportNarrative));
      setDirty(false);
    }, 0);
    return () => clearTimeout(t);
  }, [report]);

  if (error) return <div className="p-8"><ErrorNote error={error} /></div>;
  if (!report || !draft) return <Skeleton className="m-8 h-[700px]" />;
  const { data: d } = report;
  const n = draft;

  const setOpt: SetOption = (key, value) => {
    setOpts((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };
  const edit = (fn: (n: ReportNarrative) => void) => {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
    setDirty(true);
  };

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const clean = structuredClone(draft!);
      // Bullet lists are edited as one line per bullet; drop blank lines.
      clean.overview.keyPoints = clean.overview.keyPoints.filter((x) => x.trim());
      clean.capitalNeeds.drivers = clean.capitalNeeds.drivers.filter((x) => x.trim());
      clean.atmPitch.whyNow = clean.atmPitch.whyNow.filter((x) => x.trim());
      await fetchJson(`/api/reports/${id}`, { method: "PATCH", body: JSON.stringify({ narrative: clean, options: opts }) });
      setEditing(false);
      reload();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const show = (k: string) => !opts.hide.includes(k);
  const theme = THEMES[opts.theme];
  const compact = opts.density === "compact";
  let sectionNo = 0;
  const next = () => ++sectionNo;

  return (
    <div className="p-4 lg:p-8 print:p-0">
      <div className="mx-auto mb-4 max-w-[860px] space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/reports" className="btn btn-ghost btn-sm">
            <ArrowLeft className="size-4" /> All reports
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => setPanel((v) => !v)}>
              <SlidersHorizontal className="size-4" /> Display
            </button>
            <button className={`btn btn-sm ${editing ? "btn-primary" : "btn-secondary"}`} onClick={() => setEditing((v) => !v)}>
              <Pencil className="size-4" /> {editing ? "Editing text" : "Edit text"}
            </button>
            <Link href={`/reports/new?ticker=${d.company.ticker}&from=${id}`} className="btn btn-secondary btn-sm" title="Run Claude again with different settings (saved as a new report)">
              <RefreshCw className="size-4" /> Regenerate…
            </Link>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer className="size-4" /> Print / PDF
            </button>
            <button className="btn btn-primary btn-sm" onClick={save} disabled={!dirty || saving}>
              {saving ? <Spinner /> : <Save className="size-4" />} {dirty ? "Save changes" : "Saved"}
            </button>
          </div>
        </div>
        {saveError && <ErrorNote error={saveError} />}
        {panel && (
          <div className="card space-y-4 p-4">
            <div>
              <div className="mb-1 text-sm font-semibold">Recipient</div>
              <RecipientFields o={opts} set={setOpt} />
            </div>
            <div>
              <div className="mb-1 text-sm font-semibold">Look</div>
              <LookFields o={opts} set={setOpt} />
            </div>
            <div>
              <div className="mb-1 text-sm font-semibold">Show</div>
              <IncludeFields o={opts} set={setOpt} />
              <p className="mt-1 text-xs text-faint">Hiding something here only changes the page. To have Claude write different content, use Regenerate.</p>
            </div>
          </div>
        )}
        {editing && (
          <p className="text-xs text-muted">Edit any text below directly, then click Save changes. Edits are saved with the report and cost nothing.</p>
        )}
      </div>

      {/* The "paper": always light so it prints and PDFs the same regardless of the app theme. */}
      <article
        className={`mx-auto max-w-[860px] bg-white p-10 text-slate-800 shadow-lg print:max-w-none print:p-0 print:shadow-none ${compact ? "text-[13px] leading-snug" : "text-[14px] leading-relaxed"}`}
        style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact", ["--brand" as string]: theme.brand, ["--accent" as string]: theme.accent }}
      >
        <header className="flex items-end justify-between border-b-4 pb-4" style={{ borderColor: GOLD }}>
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-full" style={{ background: NAVY }}>
              <Sun className="size-6" style={{ color: GOLD }} />
            </div>
            <div>
              <div className="text-xl font-bold tracking-wide" style={{ color: NAVY }}>AC SUNSHINE SECURITIES</div>
              <div className="text-xs tracking-widest text-slate-500 uppercase">Equity Capital Markets</div>
            </div>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div className="font-semibold uppercase" style={{ color: GOLD }}>At-the-Market Offering Report</div>
            <div>{fmtDate(d.asOf)}</div>
          </div>
        </header>

        <div className="mt-6 mb-6">
          <h1 className="text-3xl font-bold" style={{ color: NAVY }}>{d.company.name}</h1>
          <p className="text-slate-500">
            {d.company.exchange ? `${d.company.exchange}: ` : ""}
            {d.company.ticker}
            {d.company.industry ? ` · ${d.company.industry}` : ""}
          </p>
          {(opts.recipientName || opts.fromName) && (
            <p className="mt-2 text-[13px] text-slate-600">
              {opts.recipientName && (
                <>Prepared for <b>{opts.recipientName}</b>{opts.recipientTitle ? `, ${opts.recipientTitle}` : ""}</>
              )}
              {opts.recipientName && opts.fromName && " · "}
              {opts.fromName && <>From <b>{opts.fromName}</b></>}
            </p>
          )}
        </div>

        {show("overview") && (
          <Section n={next()} title="Company overview" compact={compact}>
            {show("keyStats") && (
              <Stats
                items={[
                  ["Market cap", money(d.market.marketCap)],
                  ["Cash & equivalents", money(d.liquidity.cash), d.liquidity.cashAsOf ? `as of ${fmtDate(d.liquidity.cashAsOf)}` : undefined],
                  ["Quarterly cash burn", d.liquidity.cashFlowPositive ? "Cash-flow positive" : money(d.liquidity.quarterlyBurn)],
                  ["Est. runway", d.liquidity.cashFlowPositive ? DASH : d.liquidity.runwayMonths != null ? `${fmtNumber(d.liquidity.runwayMonths, 1)} months` : DASH, "cash ÷ operating burn"],
                ]}
              />
            )}
            <H>Business</H>
            <Txt edit={editing} value={n.overview.business} onChange={(v) => edit((x) => void (x.overview.business = v))} />
            <H>Industry</H>
            <Txt edit={editing} value={n.overview.industry} onChange={(v) => edit((x) => void (x.overview.industry = v))} />
            <H>Operations</H>
            <Txt edit={editing} value={n.overview.operations} onChange={(v) => edit((x) => void (x.overview.operations = v))} />
            <H>Geographic exposure</H>
            <Txt edit={editing} value={n.overview.geographicExposure} onChange={(v) => edit((x) => void (x.overview.geographicExposure = v))} />
            <H>Key points</H>
            <Lines edit={editing} items={n.overview.keyPoints} onChange={(v) => edit((x) => void (x.overview.keyPoints = v))} />
          </Section>
        )}

        {show("financials") && (
          <Section n={next()} title="Financial & capitalization history" compact={compact}>
            <Txt edit={editing} value={n.capitalization.summary} onChange={(v) => edit((x) => void (x.capitalization.summary = v))} />
            {show("financialTable") && d.history.length > 0 && (
              <>
                <H>Annual financials (USD)</H>
                <table className="w-full border-collapse text-right text-[13px]">
                  <thead>
                    <tr className="border-b-2" style={{ borderColor: NAVY, color: NAVY }}>
                      <th className="py-1 text-left">Fiscal year ended</th>
                      {d.history.map((h) => <th key={h.fiscalYearEnd} className="py-1">{fmtDate(h.fiscalYearEnd)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["Revenue", "revenue"],
                        ["Net income (loss)", "netIncome"],
                        ["Operating cash flow", "operatingCashFlow"],
                        ["Equity raised", "equityProceeds"],
                        ["Debt raised", "debtProceeds"],
                        ["Year-end cash", "cash"],
                        ["Accumulated deficit", "accumulatedDeficit"],
                      ] as const
                    ).map(([label, key]) => (
                      <tr key={key} className="border-b border-slate-200">
                        <td className="py-1 text-left">{label}</td>
                        {d.history.map((h) => <td key={h.fiscalYearEnd} className="py-1">{money(h[key])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-xs text-slate-500">Source: XBRL data in the company&apos;s annual reports. A dash means the company did not report that item.</p>
              </>
            )}
            {show("priorRaises") && n.capitalization.priorRaises.length > 0 && (
              <>
                <H>Previous financings</H>
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b-2 text-left" style={{ borderColor: NAVY, color: NAVY }}>
                      <th className="py-1 pr-3">Date</th><th className="py-1 pr-3">Type</th>
                      <th className="py-1 pr-3 text-right">Amount</th><th className="py-1">Details</th>
                      {editing && <th className="print:hidden" />}
                    </tr>
                  </thead>
                  <tbody>
                    {n.capitalization.priorRaises.map((r, i) => (
                      <tr key={i} className="border-b border-slate-200 align-top">
                        <td className="py-1 pr-3 whitespace-nowrap">{r.date ?? DASH}</td>
                        <td className="py-1 pr-3">{r.type}</td>
                        <td className="py-1 pr-3 text-right whitespace-nowrap">{money(r.amountUsd)}</td>
                        <td className="py-1">{r.description}</td>
                        {editing && (
                          <td className="py-1 pl-2 print:hidden">
                            <button className="text-xs text-red-600 underline" onClick={() => edit((x) => void x.capitalization.priorRaises.splice(i, 1))}>
                              remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <H>Debt &amp; other obligations</H>
            <Txt edit={editing} value={n.capitalization.debtAndObligations} onChange={(v) => edit((x) => void (x.capitalization.debtAndObligations = v))} />
            <H>Shelf &amp; existing ATM</H>
            <Txt edit={editing} value={n.capitalization.shelfAndAtmStatus} onChange={(v) => edit((x) => void (x.capitalization.shelfAndAtmStatus = v))} />
            {show("offeringFilings") && d.offeringFilings.length > 0 && (
              <>
                <H>Recent registration &amp; prospectus filings</H>
                <ul className="grid grid-cols-2 gap-x-6 text-[13px]">
                  {d.offeringFilings.slice(0, 10).map((f) => (
                    <li key={f.url}><a href={f.url} className="underline" style={{ color: NAVY }}>{f.form}</a> · {fmtDate(f.date)}</li>
                  ))}
                </ul>
              </>
            )}
          </Section>
        )}

        {show("market") && (
          <Section n={next()} title="Market activity & capital needs" compact={compact}>
            <Stats
              items={[
                ["Share price", d.market.price != null ? `$${fmtNumber(d.market.price, d.market.price < 1 ? 4 : 2)}` : DASH],
                ["Shares outstanding", num(d.market.sharesOutstanding)],
                ["Public float", money(d.market.publicFloat), d.market.publicFloatAsOf ? `per 10-K, ${fmtDate(d.market.publicFloatAsOf)}` : undefined],
                ["Avg daily volume", num(d.market.avgDailyVolume), "shares, 3-month"],
                ["Avg daily value traded", money(d.market.avgDailyDollarVolume), "volume × price"],
                ["Daily turnover", d.market.dailyTurnoverPct != null ? `${fmtNumber(d.market.dailyTurnoverPct, 2)}%` : DASH, "of shares outstanding"],
              ]}
            />
            {show("babyShelfNote") && d.market.babyShelfCeilingUsd != null && (
              <p className="mt-3 rounded border-l-4 bg-slate-50 p-3 text-[13px]" style={{ borderColor: GOLD }}>
                <b>Baby-shelf note:</b> public float is under $75 million, so Form S-3 General Instruction I.B.6 would limit sales to roughly{" "}
                <b>{money(d.market.babyShelfCeilingUsd)}</b> (one-third of public float) in any 12 months. An estimate based on the 10-K cover page; actual capacity is set by current prices.
              </p>
            )}
            <H>Capital needs</H>
            <Txt edit={editing} value={n.capitalNeeds.summary} onChange={(v) => edit((x) => void (x.capitalNeeds.summary = v))} />
            <Lines edit={editing} items={n.capitalNeeds.drivers} onChange={(v) => edit((x) => void (x.capitalNeeds.drivers = v))} />
            <H>Timing</H>
            <Txt edit={editing} value={n.capitalNeeds.timing} onChange={(v) => edit((x) => void (x.capitalNeeds.timing = v))} />
          </Section>
        )}

        {show("pitch") && (
          <Section n={next()} title="The at-the-market opportunity with AC Sunshine Securities" compact={compact}>
            <Txt big edit={editing} value={n.atmPitch.headline} onChange={(v) => edit((x) => void (x.atmPitch.headline = v))} />
            <H>Why now</H>
            <Lines edit={editing} items={n.atmPitch.whyNow} onChange={(v) => edit((x) => void (x.atmPitch.whyNow = v))} />
            <H>Proposed structure</H>
            <Txt edit={editing} value={n.atmPitch.proposedStructure} onChange={(v) => edit((x) => void (x.atmPitch.proposedStructure = v))} />
            <H>Why AC Sunshine Securities</H>
            <Txt edit={editing} value={n.atmPitch.whyAcSunshine} onChange={(v) => edit((x) => void (x.atmPitch.whyAcSunshine = v))} />
            <H>Next step</H>
            <Txt edit={editing} value={n.atmPitch.nextStep} onChange={(v) => edit((x) => void (x.atmPitch.nextStep = v))} />
          </Section>
        )}

        {show("gaps") && n.dataGaps.length > 0 && (
          <div className="mt-6 rounded border border-amber-300 bg-amber-50 p-3 text-[13px] print:hidden">
            <b>Check before sending</b> (this box does not print): items not found in the filings.
            <Bullets items={n.dataGaps} />
          </div>
        )}

        <footer className="mt-8 border-t pt-3 text-[11px] leading-snug text-slate-500">
          <p>
            Sources: {d.sources.map((s, i) => (
              <span key={s.url}>{i > 0 && "; "}<a href={s.url} className="underline">{s.form} filed {fmtDate(s.date)}</a>{s.truncated ? " (partial)" : ""}</span>
            ))}; Yahoo Finance market data as of {fmtDate(d.asOf)}.
          </p>
          <p className="mt-1">
            This material is provided by AC Sunshine Securities for discussion purposes only. It is not an offer to sell or a solicitation of an offer to buy any security, and it is not a commitment to underwrite or place any securities. It is based on public information believed to be reliable but not independently verified. Any offering would be made only by means of a prospectus supplement and accompanying prospectus. DRAFT: subject to compliance review before distribution.
          </p>
        </footer>
      </article>
    </div>
  );
}

function Section({ n, title, children, compact }: { n: number; title: string; children: ReactNode; compact?: boolean }) {
  return (
    <section className={`${compact ? "mb-4" : "mb-7"} break-inside-avoid-page`}>
      <h2 className="mb-3 flex items-center gap-2 border-b pb-1 text-lg font-bold" style={{ color: NAVY, borderColor: "#cbd5e1" }}>
        <span className="grid size-6 place-items-center rounded-full text-sm text-white" style={{ background: GOLD }}>{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export const H = ({ children }: { children: ReactNode }) => (
  <h3 className="mt-4 mb-1 text-[11px] font-bold tracking-wider uppercase" style={{ color: GOLD }}>{children}</h3>
);

export function Bullets({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="list-disc space-y-0.5 pl-5">
      {items.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
}

export function Stats({ items }: { items: [string, string, string?][] }) {
  return (
    <div className="mb-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-4">
      {items.map(([label, value, hint]) => (
        <div key={label} className="rounded border border-slate-200 p-2.5" style={{ borderTopColor: NAVY, borderTopWidth: 3 }}>
          <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">{label}</div>
          <div className="text-lg font-bold" style={{ color: NAVY }}>{value}</div>
          {hint && <div className="text-[10px] text-slate-400">{hint}</div>}
        </div>
      ))}
    </div>
  );
}

/** A paragraph that becomes a text box in edit mode. */
export function Txt({ value, onChange, edit, big }: { value: string; onChange: (v: string) => void; edit: boolean; big?: boolean }) {
  if (!value && !edit) return null;
  if (edit) {
    return (
      <textarea
        className="block w-full rounded border border-sky-300 bg-sky-50 p-2 text-inherit"
        rows={Math.max(2, Math.ceil(value.length / 95))}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return <p className={big ? "text-lg font-semibold" : undefined} style={big ? { color: NAVY } : undefined}>{value}</p>;
}

/** A bullet list that becomes one-bullet-per-line text in edit mode. */
export function Lines({ items, onChange, edit }: { items: string[]; onChange: (v: string[]) => void; edit: boolean }) {
  if (!edit) return <Bullets items={items} />;
  return (
    <textarea
      className="block w-full rounded border border-sky-300 bg-sky-50 p-2 text-inherit"
      rows={Math.max(3, items.length + 1)}
      value={items.join("\n")}
      onChange={(e) => onChange(e.target.value.split("\n"))}
      aria-label="One bullet per line"
    />
  );
}
