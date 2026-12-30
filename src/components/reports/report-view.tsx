"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { downloadReportDocx } from "@/lib/download-docx";
import { ArrowLeft, FileDown, Pencil, Printer, RefreshCw, Save, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { FIRM, SIGNATURE_FONT_CSS, signatureFor, signerEmail } from "@/lib/firm";
import { fmtDate, fmtNumber } from "@/lib/format";
import { letterTexts, longDate, money, num, salutation, stripCredentials } from "@/lib/report-letter";
import { DEFAULT_OPTIONS, THEMES, type ReportOptions } from "@/lib/report-options";
import { isLetter, type LetterNarrative } from "@/lib/report-schema";
import type { ComplianceItem, Report } from "@/lib/types";
import { complianceStatusOf, latestByReport } from "@/lib/compliance-status";
import { Badge } from "@/components/ui/badge";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui/states";
import { Bullets, H, LegacyReportView, Stats, Txt } from "./legacy-report-view";
import { IncludeFields, LookFields, RecipientFields, type SetOption } from "./options-fields";

const NAVY = "var(--brand)";
const GOLD = "var(--accent)";
const DASH = "—";

export function ReportView({ id }: { id: string }) {
  const { data: report, error } = useFetch<Report>(`/api/reports/${id}`);
  // "?print=1" (the Compliance tab's PDF button) opens the print box once the letter is on screen: choose "Save as PDF".
  const loaded = !!report;
  useEffect(() => {
    if (!loaded || new URLSearchParams(window.location.search).get("print") !== "1") return;
    const t = setTimeout(() => window.print(), 900); // let the logo and fonts load first
    return () => clearTimeout(t);
  }, [loaded]);
  if (error) return <div className="p-8"><ErrorNote error={error} /></div>;
  if (!report) return <Skeleton className="m-8 h-[700px]" />;
  // Reports saved before the letter format keep their original layout.
  if (!isLetter(report.data.narrative)) return <LegacyReportView id={id} />;
  return <LetterView id={id} report={report} />;
}

function LetterView({ id, report }: { id: string; report: Report }) {
  const d = report.data;
  const [opts, setOpts] = useState<ReportOptions>({ ...DEFAULT_OPTIONS, ...d.options });
  const [n, setN] = useState<LetterNarrative>(() => structuredClone(d.narrative as LetterNarrative));
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [wordBusy, setWordBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const compliance = useFetch<ComplianceItem[]>("/api/compliance");
  const latestSent = latestByReport(compliance.data).get(id) ?? null;

  // Reset if the report is reloaded with different saved content.
  useEffect(() => {
    const t = setTimeout(() => {
      setOpts({ ...DEFAULT_OPTIONS, ...d.options });
      setN(structuredClone(d.narrative as LetterNarrative));
      setDirty(false);
    }, 0);
    return () => clearTimeout(t);
  }, [d]);

  const setOpt: SetOption = (key, value) => {
    setOpts((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };
  const edit = (fn: (n: LetterNarrative) => void) => {
    const next = structuredClone(n);
    fn(next);
    setN(next);
    setDirty(true);
  };

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await fetchJson(`/api/reports/${id}`, { method: "PATCH", body: JSON.stringify({ narrative: n, options: opts }) });
      setDirty(false);
      setEditing(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function downloadWord() {
    setWordBusy(true);
    setSaveError(null);
    try {
      await downloadReportDocx(id, { narrative: n, options: opts });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setWordBusy(false);
    }
  }

  // Hands the letter, as it reads on screen right now (unsaved edits included), to the Compliance tab as a Word file.
  async function sendToCompliance() {
    if (dirty && !confirm("You have unsaved edits. The Word file sent to compliance will include them. Send it now?")) return;
    setSending(true);
    setSaveError(null);
    try {
      await fetchJson("/api/compliance", { method: "POST", body: JSON.stringify({ reportId: id, narrative: n, options: opts }) });
      compliance.reload();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  const show = (k: string) => !opts.hide.includes(k);
  const theme = THEMES[opts.theme];
  const compact = opts.density === "compact";
  let sectionNo = 0;

  // The text the page builds in code (recipient, signature, price line, baby-shelf note, sources, disclaimer) comes from
  // the same function the Word download uses, so the two always match.
  const { recipientName, recipientTitle, addressText, addressLines, fromName, fromTitle, valuationDefault, babyShelfDefault, sourcesDefault, disclaimerDefault } =
    letterTexts(d, n, opts);

  // Text the page builds in code can be overridden by hand: the edit is saved under `custom[key]`.
  const ov = (k: string, def: string) => n.custom?.[k] ?? def;
  const setOv = (k: string, v: string) => edit((x) => void (x.custom = { ...x.custom, [k]: v }));
  /** Shows the text (with **bold** markers); in edit mode a box. `long` = multi-line box. */
  const ed = (k: string, def: string, long = false): ReactNode =>
    editing ? (
      long ? (
        <Txt edit value={ov(k, def)} onChange={(v) => setOv(k, v)} />
      ) : (
        <input className="w-full rounded border border-sky-300 bg-sky-50 px-1 py-0.5 text-inherit" value={ov(k, def)} onChange={(e) => setOv(k, e.target.value)} />
      )
    ) : (
      <Rich text={ov(k, def)} />
    );
  const hasText = (k: string, def: string) => editing || !!(n.custom?.[k] ?? def);

  const boxCls = "w-full rounded border border-sky-300 bg-sky-50 px-1 py-0.5 text-inherit";

  return (
    <div className="p-4 lg:p-8 print:p-0">
      <div className="mx-auto mb-4 max-w-[860px] space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/reports" className="btn btn-ghost btn-sm"><ArrowLeft className="size-4" /> All reports</Link>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => setPanel((v) => !v)}><SlidersHorizontal className="size-4" /> Display</button>
            <button className={`btn btn-sm ${editing ? "btn-primary" : "btn-secondary"}`} onClick={() => setEditing((v) => !v)}>
              <Pencil className="size-4" /> {editing ? "Editing text" : "Edit text"}
            </button>
            <Link href={`/reports/new?ticker=${d.company.ticker}&from=${id}`} className="btn btn-secondary btn-sm" title="Run Claude again with different settings (saved as a new report)">
              <RefreshCw className="size-4" /> Regenerate…
            </Link>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}><Printer className="size-4" /> Print / PDF</button>
            <button className="btn btn-secondary btn-sm" onClick={downloadWord} disabled={wordBusy} title="Download this letter as a Word document, including any edits not yet saved">
              {wordBusy ? <Spinner /> : <FileDown className="size-4" />} Word
            </button>
            <button className="btn btn-secondary btn-sm" onClick={sendToCompliance} disabled={sending} title="Send this letter to the Compliance tab as a Word file for review">
              {sending ? <Spinner /> : <ShieldCheck className="size-4" />} Send to compliance
            </button>
            {latestSent && (
              <Link href="/compliance" title={`Sent to compliance ${fmtDate(latestSent.createdAt)}. Click to open the Compliance tab.`}>
                <Badge tone={complianceStatusOf(latestSent.status).tone}>
                  <ShieldCheck className="size-3" /> {complianceStatusOf(latestSent.status).label}
                </Badge>
              </Link>
            )}
            <button className="btn btn-primary btn-sm" onClick={save} disabled={!dirty || saving}>
              {saving ? <Spinner /> : <Save className="size-4" />} {dirty ? "Save changes" : "Saved"}
            </button>
          </div>
        </div>
        {saveError && <ErrorNote error={saveError} />}
        {panel && (
          <div className="card space-y-4 p-4">
            <div><div className="mb-1 text-sm font-semibold">Recipient &amp; signature</div><RecipientFields o={opts} set={setOpt} /></div>
            <div><div className="mb-1 text-sm font-semibold">Look</div><LookFields o={opts} set={setOpt} /></div>
            <div>
              <div className="mb-1 text-sm font-semibold">Show</div>
              <IncludeFields o={opts} set={setOpt} />
              <p className="mt-1 text-xs text-faint">Hiding something here only changes the page. To have Claude write different content, use Regenerate.</p>
            </div>
          </div>
        )}
        {editing && <p className="text-xs text-muted">Every piece of text on the letter is editable, including the date, recipient, headings, labels, price and float lines, signature and disclaimer. Wrap words in **double asterisks** to bold them. Click Save changes when done. Edits cost nothing.</p>}
      </div>

      {/* The "paper": always light so it prints the same regardless of app theme. Letterhead logo repeats on every printed page. */}
      <article
        className={`mx-auto max-w-[860px] bg-white px-14 py-8 text-slate-900 shadow-lg print:max-w-none print:p-0 print:shadow-none ${compact ? "text-[13px] leading-snug" : "text-[14px] leading-relaxed"}`}
        style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact", ["--brand" as string]: theme.brand, ["--accent" as string]: theme.accent }}
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <td className="pb-4 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={FIRM.logo} alt={FIRM.name} className="mx-auto h-[88px] w-auto" />
              </td>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <div className="mb-6 text-center text-[13px]">
                  <div>{FIRM.addressLine}</div>
                  <div className="mt-2">
                    <a href={`mailto:${FIRM.email}`} className="underline" style={{ color: NAVY }}>{FIRM.email}</a>, {FIRM.phone}
                  </div>
                </div>
                <div className="mb-4 h-0.5" style={{ background: GOLD }} />

                <div className="mb-4">{editing ? <input className={boxCls} value={ov("date", longDate(d.asOf))} onChange={(e) => setOv("date", e.target.value)} /> : ov("date", longDate(d.asOf))}</div>

                {editing ? (
                  <div className="mb-4 space-y-1">
                    <input className={boxCls} placeholder="Recipient name" value={recipientName} onChange={(e) => setOv("recipientName", e.target.value)} />
                    <input className={boxCls} placeholder="Recipient title" value={recipientTitle} onChange={(e) => setOv("recipientTitle", e.target.value)} />
                    <input className={boxCls} value={ov("company", d.company.name)} onChange={(e) => setOv("company", e.target.value)} />
                    <textarea className={boxCls} rows={3} placeholder="Address (one line per row)" value={addressText} onChange={(e) => setOv("recipientAddress", e.target.value)} />
                  </div>
                ) : (
                  <div className="mb-4">
                    {recipientName && <div>{stripCredentials(recipientName)}</div>}
                    {recipientTitle && <div>{recipientTitle}</div>}
                    <div>{ov("company", d.company.name)}</div>
                    {addressLines.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                )}

                <div className="mb-4">
                  <b>Subject: </b>
                  {editing ? <input className="w-full rounded border border-sky-300 bg-sky-50 p-1" value={n.subject} onChange={(e) => edit((x) => void (x.subject = e.target.value))} /> : n.subject}
                </div>

                <div className="mb-3">{ed("salutation", `Dear ${recipientName ? salutation(recipientName) : "Sir or Madam"},`)}</div>
                <P edit={editing} value={n.opening} onChange={(v) => edit((x) => void (x.opening = v))} />
                <P edit={editing} value={n.firmIntro} onChange={(v) => edit((x) => void (x.firmIntro = v))} bold={["AC Sunshine Securities LLC"]} />
                <P edit={editing} value={n.situation} onChange={(v) => edit((x) => void (x.situation = v))} />
                <P edit={editing} value={n.strategyLeadIn} onChange={(v) => edit((x) => void (x.strategyLeadIn = v))} />

                {show("tradingProfile") && (
                  <>
                    <Heading n={++sectionNo}>{ed("h1", "Current Trading Profile & Liquidity Analysis")}</Heading>
                    <ul className="mb-3 list-disc space-y-1.5 pl-9">
                      {hasText("valText", valuationDefault) && (
                        <li>
                          <b>{ed("valLabel", "Share Price & Valuation:")}</b> {ed("valText", valuationDefault, true)}
                        </li>
                      )}
                      <li>
                        <b>{ed("implLabel", "Implications for ATM Execution:")}</b>{" "}
                        {editing ? (
                          <Txt edit value={n.tradingImplications} onChange={(v) => edit((x) => void (x.tradingImplications = v))} />
                        ) : (
                          n.tradingImplications
                        )}
                      </li>
                    </ul>
                    {show("babyShelfNote") && hasText("babyShelf", babyShelfDefault) && (
                      <div className="mb-3 rounded border-l-4 bg-slate-50 p-2 text-[13px]" style={{ borderColor: GOLD }}>
                        {ed("babyShelf", babyShelfDefault, true)}
                      </div>
                    )}
                  </>
                )}

                {show("strategy") && (
                  <>
                    <Heading n={++sectionNo}>{ed("h2", "Proposed AC Sunshine ATM Execution Strategy")}</Heading>
                    <ul className="mb-3 list-disc space-y-1.5 pl-9">
                      <li>
                        <b>{ed("approachLabel", "Execution Approach:")}</b>{" "}
                        {editing ? (
                          <Txt edit value={n.tradingApproach ?? FIRM.tradingApproach} onChange={(v) => edit((x) => void (x.tradingApproach = v))} />
                        ) : (
                          n.tradingApproach ?? FIRM.tradingApproach
                        )}
                      </li>
                      {n.strategy.map((s, i) => (
                        <li key={i}>
                          {editing ? (
                            <div className="space-y-1">
                              <input className="w-full rounded border border-sky-300 bg-sky-50 p-1 font-bold" value={s.title} onChange={(e) => edit((x) => void (x.strategy[i].title = e.target.value))} />
                              <Txt edit value={s.text} onChange={(v) => edit((x) => void (x.strategy[i].text = v))} />
                              <button className="text-xs text-red-600 underline print:hidden" onClick={() => edit((x) => void x.strategy.splice(i, 1))}>remove</button>
                            </div>
                          ) : (
                            <>
                              <b>{s.title.replace(/:$/, "")}:</b> {s.text}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <h3 className="mt-4 mb-1 font-bold">{ed("h3", "Next Steps")}</h3>
                <P edit={editing} value={n.nextSteps} onChange={(v) => edit((x) => void (x.nextSteps = v))} />
                <P edit={editing} value={n.closing} onChange={(v) => edit((x) => void (x.closing = v))} />

                <div className="mt-4 break-inside-avoid">
                  <div>{ed("sincerely", "Sincerely,")}</div>
                  <div className="flex h-14 items-end">
                    {signatureFor(fromName) && (
                      <span className="pb-1 text-[32px] leading-none" style={{ fontFamily: SIGNATURE_FONT_CSS, color: theme.brand }}>
                        {signatureFor(fromName)}
                      </span>
                    )}
                  </div>
                  {editing ? (
                    <div className="space-y-1">
                      <input className={`${boxCls} font-bold`} value={fromName} onChange={(e) => setOv("fromName", e.target.value)} />
                      <input className={boxCls} value={fromTitle} onChange={(e) => setOv("fromTitle", e.target.value)} />
                    </div>
                  ) : (
                    <>
                      <p className="font-bold">{fromName}</p>
                      <p>{fromTitle}</p>
                      {signerEmail(fromName) && (
                        <p>
                          <a href={`mailto:${signerEmail(fromName)}`} className="underline" style={{ color: theme.brand }}>
                            {signerEmail(fromName)}
                          </a>
                        </p>
                      )}
                    </>
                  )}
                </div>

                {show("gaps") && n.dataGaps.length > 0 && (
                  <div className="mt-6 rounded border border-amber-300 bg-amber-50 p-3 text-[13px] print:hidden">
                    <b>Check before sending</b> (this box does not print): items not found in the filings.
                    <Bullets items={n.dataGaps} />
                  </div>
                )}

                {opts.showAppendix && <Appendix d={d} opts={opts} show={show} />}

                <footer className="mt-8 border-t pt-3 text-[10.5px] leading-snug text-slate-500">
                  {editing || n.custom?.sources != null ? (
                    <div>{ed("sources", sourcesDefault, true)}</div>
                  ) : (
                    <p>
                      Sources: {d.sources.map((s, i) => (
                        <span key={s.url}>{i > 0 && "; "}<a href={s.url} className="underline">{s.form} filed {fmtDate(s.date)}</a>{s.truncated ? " (partial)" : ""}</span>
                      ))}; Yahoo Finance market data as of {fmtDate(d.asOf)}.
                    </p>
                  )}
                  <div className="mt-1">{ed("disclaimer", disclaimerDefault, true)}</div>
                </footer>
              </td>
            </tr>
          </tbody>
        </table>
      </article>
    </div>
  );
}

function Appendix({ d, opts, show }: { d: Report["data"]; opts: ReportOptions; show: (k: string) => boolean }) {
  return (
    <section className="mt-8 break-before-page">
      <h2 className="mb-3 border-b pb-1 text-lg font-bold" style={{ color: NAVY, borderColor: GOLD }}>Supporting data</h2>
      {show("keyStats") && (
        <Stats
          items={[
            ["Market cap", money(d.market.marketCap)],
            ["Cash & investments", money(d.liquidity.cash), d.liquidity.cashAsOf ? `as of ${fmtDate(d.liquidity.cashAsOf)}` : undefined],
            ["Quarterly cash burn", d.liquidity.cashFlowPositive ? "Cash-flow positive" : money(d.liquidity.quarterlyBurn)],
            ["Est. runway", d.liquidity.cashFlowPositive ? DASH : d.liquidity.runwayMonths != null ? `${fmtNumber(d.liquidity.runwayMonths, 1)} months` : DASH, "cash ÷ operating burn"],
            ["Shares outstanding", num(d.market.sharesOutstanding)],
            ["Public float", money(d.market.publicFloat), d.market.floatShares != null ? "Yahoo float × price" : d.market.publicFloatAsOf ? `per 10-K, ${fmtDate(d.market.publicFloatAsOf)}` : undefined],
            ["Avg daily volume", num(d.market.avgDailyVolume), "shares, 3-month"],
            ["Avg daily value traded", money(d.market.avgDailyDollarVolume), "volume × price"],
          ]}
        />
      )}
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
      <span className="hidden">{opts.theme}</span>
    </section>
  );
}

function Heading({ n, children }: { n: number; children: ReactNode }) {
  return <h3 className="mt-4 mb-1.5 flex gap-1 font-bold"><span>{n}.</span><span className="flex-1">{children}</span></h3>;
}

/** Renders **bold** markers in code-built sentences. */
function Rich({ text }: { text: string }) {
  return <>{text.split("**").map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</>;
}

/** A letter paragraph that becomes a text box in edit mode. */
function P({ value, onChange, edit, bold = [] }: { value: string; onChange: (v: string) => void; edit: boolean; bold?: string[] }) {
  if (!value && !edit) return null;
  if (edit) return <div className="mb-3"><Txt edit value={value} onChange={onChange} /></div>;
  // Bold the firm name where it appears.
  const re = bold.length ? new RegExp(`(${bold.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  return <p className="mb-3">{re ? value.split(re).map((t, i) => (bold.includes(t) ? <b key={i}>{t}</b> : t)) : value}</p>;
}
