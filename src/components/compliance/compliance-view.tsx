"use client";

import { useRef, useState } from "react";
import { Download, FilePlus2, ShieldCheck, Trash2, Upload } from "lucide-react";
import { fmtDate, fmtRelative } from "@/lib/format";
import type { ComplianceItem, ComplianceStatus, ReportSummary } from "@/lib/types";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty, ErrorNote, Skeleton, Spinner } from "@/components/ui/states";

const STATUSES: { id: ComplianceStatus; label: string; tone: "warn" | "down" | "up" | "info" }[] = [
  { id: "in_review", label: "In review", tone: "warn" },
  { id: "changes", label: "Changes requested", tone: "down" },
  { id: "approved", label: "Approved", tone: "up" },
  { id: "sent", label: "Sent", tone: "info" },
];
const statusOf = (id: ComplianceStatus) => STATUSES.find((s) => s.id === id)!;
const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export function ComplianceView() {
  const items = useFetch<ComplianceItem[]>("/api/compliance");
  const reports = useFetch<ReportSummary[]>("/api/reports");
  const [filter, setFilter] = useState<ComplianceStatus | "all">("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // upload form
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [ticker, setTicker] = useState("");
  const [note, setNote] = useState("");
  // submit a saved report
  const [reportId, setReportId] = useState("");
  const [reportNote, setReportNote] = useState("");

  async function guard(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const upload = () =>
    guard("upload", async () => {
      if (!file) return;
      const form = new FormData();
      form.set("file", file);
      form.set("title", title);
      form.set("ticker", ticker);
      form.set("note", note);
      const res = await fetch("/api/compliance", { method: "POST", body: form });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Upload failed (${res.status})`);
      setFile(null);
      setTitle("");
      setTicker("");
      setNote("");
      if (fileRef.current) fileRef.current.value = "";
      items.reload();
    });

  const submitReport = () =>
    guard("report", async () => {
      await fetchJson("/api/compliance", { method: "POST", body: JSON.stringify({ reportId, note: reportNote }) });
      setReportId("");
      setReportNote("");
      items.reload();
    });

  const patch = (id: string, body: Partial<Pick<ComplianceItem, "status" | "notes" | "title">>) =>
    guard(id, async () => {
      const updated = await fetchJson<ComplianceItem>(`/api/compliance/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      items.mutate((list) => list?.map((i) => (i.id === id ? updated : i)));
    });

  const remove = (i: ComplianceItem) =>
    guard(i.id, async () => {
      if (!confirm(`Delete "${i.title}" and its review history? This can't be undone.`)) return;
      await fetchJson(`/api/compliance/${i.id}`, { method: "DELETE" });
      items.reload();
    });

  const all = items.data ?? [];
  const shown = all.filter((i) => filter === "all" || i.status === filter);
  const count = (s: ComplianceStatus) => all.filter((i) => i.status === s).length;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 p-6 lg:p-8">
      <PageHeader title="Compliance" subtitle="Reports sent to compliance for review before they go out, with the reviewer's decision and notes" />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Upload a report" subtitle="A Word (.docx, .doc) or PDF file, up to 4 MB.">
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.doc,.pdf"
              className="input w-full"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
              }}
            />
            <div className="flex gap-3">
              <input className="input min-w-0 flex-1" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <input className="input w-28 font-mono uppercase" placeholder="Ticker" maxLength={12} value={ticker} onChange={(e) => setTicker(e.target.value)} />
            </div>
            <input className="input w-full" placeholder="Note for the reviewer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn btn-primary" onClick={upload} disabled={!file || busy !== null}>
              {busy === "upload" ? <Spinner /> : <Upload className="size-4" />} Submit for review
            </button>
          </div>
        </Card>

        <Card title="Submit a saved report" subtitle="Freezes the report as a Word file, as it reads right now, and sends it for review.">
          <div className="space-y-3">
            <select className="input w-full" value={reportId} onChange={(e) => setReportId(e.target.value)}>
              <option value="">Choose a report…</option>
              {(reports.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.ticker} · {r.companyName} · {fmtDate(r.createdAt)}
                </option>
              ))}
            </select>
            <input className="input w-full" placeholder="Note for the reviewer (optional)" value={reportNote} onChange={(e) => setReportNote(e.target.value)} />
            <button className="btn btn-primary" onClick={submitReport} disabled={!reportId || busy !== null}>
              {busy === "report" ? <Spinner /> : <FilePlus2 className="size-4" />} Submit for review
            </button>
            <p className="text-xs text-faint">If you edit the report afterwards, submit it again so compliance reviews the new wording.</p>
          </div>
        </Card>
      </div>

      {error && <ErrorNote error={error} />}

      <Card
        title="Review queue"
        subtitle="Set the status as compliance responds. Every change is logged with the date."
        action={
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Status filter">
            {([{ id: "all", label: `All (${all.length})` }, ...STATUSES.map((s) => ({ id: s.id, label: `${s.label} (${count(s.id)})` }))] as { id: ComplianceStatus | "all"; label: string }[]).map((f) => (
              <button key={f.id} role="tab" aria-selected={filter === f.id} data-active={filter === f.id} onClick={() => setFilter(f.id)} className="chip h-7! px-2.5!">
                {f.label}
              </button>
            ))}
          </div>
        }
      >
        {items.error ? (
          <ErrorNote error={items.error} />
        ) : !items.data ? (
          <Skeleton className="h-40" />
        ) : shown.length === 0 ? (
          <Empty icon={<ShieldCheck className="size-6" />} title={all.length ? "Nothing with this status" : "Nothing submitted yet"}>
            {all.length ? "Pick another filter above." : "Upload a report or submit a saved one above."}
          </Empty>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((i) => (
              <ItemRow key={i.id} item={i} busy={busy === i.id} onPatch={(b) => patch(i.id, b)} onDelete={() => remove(i)} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function ItemRow({ item: i, busy, onPatch, onDelete }: { item: ComplianceItem; busy: boolean; onPatch: (b: Partial<Pick<ComplianceItem, "status" | "notes">>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(i.notes);
  const st = statusOf(i.status);
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        {i.ticker && <span className="w-16 shrink-0 font-mono font-semibold">{i.ticker}</span>}
        <div className="min-w-0 flex-1">
          <button className="truncate text-left font-semibold hover:text-info" onClick={() => setOpen((o) => !o)}>
            {i.title}
          </button>
          <div className="truncate text-xs text-faint">
            {i.fileName} · {kb(i.size)} · submitted {fmtDate(i.createdAt)} · {fmtRelative(i.createdAt)}
            {i.decidedAt ? ` · decided ${fmtDate(i.decidedAt)}` : ""}
          </div>
        </div>
        <Badge tone={st.tone}>{st.label}</Badge>
        <select className="input w-44 py-1 text-xs" value={i.status} disabled={busy} onChange={(e) => onPatch({ status: e.target.value as ComplianceStatus })} aria-label="Status">
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <a className="btn btn-ghost btn-sm" href={`/api/compliance/${i.id}/file`} title="Download the file exactly as submitted">
          <Download className="size-4" /> File
        </a>
        <button className="btn btn-ghost btn-sm" onClick={onDelete} disabled={busy} aria-label={`Delete ${i.title}`}>
          <Trash2 className="size-4" />
        </button>
      </div>
      {i.notes && !open && <p className="mt-1 ml-0 line-clamp-2 text-xs text-muted">Reviewer notes: {i.notes}</p>}
      {open && (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Reviewer notes</label>
            <textarea className="input min-h-28 w-full" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Comments from compliance" />
            <button className="btn btn-secondary btn-sm mt-2" onClick={() => onPatch({ notes })} disabled={busy || notes === i.notes}>
              Save notes
            </button>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-muted">History</div>
            <ul className="space-y-1 text-xs">
              {i.history.map((h, k) => (
                <li key={k}>
                  <span className="text-faint">{fmtDate(h.at)}</span> · {h.text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}
