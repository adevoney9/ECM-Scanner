"use client";

import { FIRM, SIGNERS } from "@/lib/firm";
import { BLOCKS, SECTIONS, THEMES, type ReportOptions } from "@/lib/report-options";

export type SetOption = <K extends keyof ReportOptions>(key: K, value: ReportOptions[K]) => void;

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function RecipientFields({ o, set }: { o: ReportOptions; set: SetOption }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="Addressed to" hint="Left blank, the CEO listed by Yahoo Finance is used.">
        <input className="input" value={o.recipientName} onChange={(e) => set("recipientName", e.target.value)} placeholder="e.g. Dr. Jane Smith" />
      </Field>
      <Field label="Their title">
        <input className="input" value={o.recipientTitle} onChange={(e) => set("recipientTitle", e.target.value)} placeholder="e.g. Chief Executive Officer" />
      </Field>
      <Field label="Their address (one line per row)" hint="Blank = the company's address from Yahoo Finance.">
        <textarea className="input" rows={3} value={o.recipientAddress} onChange={(e) => set("recipientAddress", e.target.value)} />
      </Field>
      <Field label="Sent by" hint={`Fills in the name and title. Blank = ${FIRM.signatory}.`}>
        <select
          className="input"
          value={SIGNERS.find((s) => s.name === (o.fromName || FIRM.signatory))?.name ?? ""}
          onChange={(e) => {
            const s = SIGNERS.find((x) => x.name === e.target.value);
            if (!s) return;
            set("fromName", s.name);
            set("fromTitle", s.title);
          }}
        >
          {SIGNERS.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}, {s.title}
            </option>
          ))}
          {!SIGNERS.some((s) => s.name === (o.fromName || FIRM.signatory)) && <option value="">Other (typed below)</option>}
        </select>
      </Field>
      <Field label="Signed by" hint={`Blank = ${FIRM.signatory}`}>
        <input className="input" value={o.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder={FIRM.signatory} />
      </Field>
      <Field label="Signer's title" hint={`Blank = ${FIRM.signatoryTitle}`}>
        <input className="input" value={o.fromTitle} onChange={(e) => set("fromTitle", e.target.value)} placeholder={FIRM.signatoryTitle} />
      </Field>
    </div>
  );
}

export function LookFields({ o, set }: { o: ReportOptions; set: SetOption }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Colors">
        <select className="input" value={o.theme} onChange={(e) => set("theme", e.target.value as ReportOptions["theme"])}>
          {Object.entries(THEMES).map(([k, t]) => (
            <option key={k} value={k}>{t.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Layout">
        <select className="input" value={o.density} onChange={(e) => set("density", e.target.value as ReportOptions["density"])}>
          <option value="comfortable">Comfortable</option>
          <option value="compact">Compact (fits more per page)</option>
        </select>
      </Field>
    </div>
  );
}

/** Checked = included. Unchecked items are added to `hide`. */
export function IncludeFields({ o, set, sectionsOnly = false }: { o: ReportOptions; set: SetOption; sectionsOnly?: boolean }) {
  const toggle = (key: string, on: boolean) =>
    set("hide", (on ? o.hide.filter((k) => k !== key) : [...new Set([...o.hide, key])]) as ReportOptions["hide"]);
  const items = sectionsOnly ? [...SECTIONS] : [...SECTIONS, ...BLOCKS];
  return (
    <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
      {!sectionsOnly && (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={o.showAppendix} onChange={(e) => set("showAppendix", e.target.checked)} />
          Add a supporting-data page after the letter (the items below go on it)
        </label>
      )}
      {items.map((i) => (
        <label key={i.key} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={!o.hide.includes(i.key)} onChange={(e) => toggle(i.key, e.target.checked)} />
          {i.label}
        </label>
      ))}
    </div>
  );
}
