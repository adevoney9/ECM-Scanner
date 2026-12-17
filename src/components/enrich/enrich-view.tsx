"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Card, PageHeader } from "@/components/ui/card";
import { ErrorNote, Spinner } from "@/components/ui/states";

type Kind = "ticker" | "name" | "cik";
interface Preview {
  headers: string[];
  rowCount: number;
  maxRows: number;
  sample: string[][];
  guess: { column: number; kind: Kind } | null;
}

async function errorOf(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body && typeof body === "object" && "error" in body ? String(body.error) : `Request failed (${res.status})`;
}

export function EnrichView() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [column, setColumn] = useState(0);
  const [kind, setKind] = useState<Kind>("ticker");
  const [busy, setBusy] = useState<"preview" | "enrich" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function choose(f: File | null) {
    setFile(f);
    setPreview(null);
    setResult(null);
    setError(null);
    if (!f) return;
    setBusy("preview");
    try {
      const body = new FormData();
      body.set("file", f);
      const res = await fetch("/api/enrich/preview", { method: "POST", body });
      if (!res.ok) throw new Error(await errorOf(res));
      const p = (await res.json()) as Preview;
      setPreview(p);
      setColumn(p.guess?.column ?? 0);
      setKind(p.guess?.kind ?? "ticker");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function enrich() {
    if (!file) return;
    setBusy("enrich");
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("column", String(column));
      body.set("kind", kind);
      const res = await fetch("/api/enrich", { method: "POST", body });
      if (!res.ok) throw new Error(await errorOf(res));
      const matched = res.headers.get("X-Matched");
      const total = res.headers.get("X-Total");
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: file.name.replace(/\.(xlsx|csv)$/i, "") + "-enriched.xlsx" });
      a.click();
      URL.revokeObjectURL(url);
      setResult(`Done: matched ${matched} of ${total} rows. The file has been downloaded; unmatched rows are marked in red.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function importToPipeline() {
    if (!file) return;
    setBusy("import");
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("column", String(column));
      body.set("kind", kind);
      const res = await fetch("/api/prospects/import", { method: "POST", body });
      if (!res.ok) throw new Error(await errorOf(res));
      const r = (await res.json()) as { added: string[]; existing: string[]; failed: { value: string; reason: string }[] };
      const parts = [`Added ${r.added.length} to the pipeline (Sourced)`];
      if (r.existing.length) parts.push(`${r.existing.length} already there`);
      if (r.failed.length) parts.push(`${r.failed.length} not matched: ${r.failed.map((f) => `${f.value || "blank"} (${f.reason})`).join("; ")}`);
      setResult(parts.join(" · "));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const tooMany = preview ? preview.rowCount > preview.maxRows : false;

  return (
    <div className="mx-auto max-w-[1000px] space-y-5 p-6 lg:p-8">
      <PageHeader
        title="Upload & Enrich"
        subtitle="Upload a spreadsheet of companies (for example, last year's S-3 filers) and get it back with market cap, cash, runway, shares and volume added"
      />

      <Card title="1. Upload your spreadsheet" subtitle="An .xlsx or .csv file with a header row and one company per row. Up to 250 rows.">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong p-8 text-center hover:bg-panel-2">
          <Upload className="size-6 text-muted" />
          <span className="text-sm font-semibold">{file ? file.name : "Choose a file"}</span>
          <span className="text-xs text-faint">It&apos;s read once to build your results and isn&apos;t stored.</span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        </label>
        {busy === "preview" && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Spinner /> Reading file…</p>}
      </Card>

      {preview && (
        <Card title="2. Which column has the companies?" subtitle={`${preview.rowCount} rows found`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">Column</span>
              <select className="input" value={column} onChange={(e) => setColumn(Number(e.target.value))}>
                {preview.headers.map((h, i) => (
                  <option key={i} value={i}>{h}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">It contains</span>
              <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="ticker">Ticker symbols (most accurate)</option>
                <option value="name">Company names</option>
                <option value="cik">SEC CIK numbers</option>
              </select>
            </label>
          </div>
          {!preview.guess && <p className="mt-2 text-xs text-warn">I couldn&apos;t tell which column it is, so check the choice above.</p>}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-faint">
                  {preview.headers.map((h, i) => (
                    <th key={i} className={`px-2 py-1 ${i === column ? "text-info" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((r, ri) => (
                  <tr key={ri} className="border-b border-line/50">
                    {r.map((c, i) => (
                      <td key={i} className={`px-2 py-1 whitespace-nowrap ${i === column ? "font-semibold text-info" : "text-muted"}`}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {tooMany && <ErrorNote className="mt-3" error={`This sheet has ${preview.rowCount} rows; the limit is ${preview.maxRows}. Split it and upload in parts.`} />}
        </Card>
      )}

      {preview && (
        <Card title="3. Enrich">
          <p className="mb-3 text-sm text-muted">
            Adds industry, exchange, price, market cap, shares outstanding, public float, cash &amp; equivalents, quarterly burn, cash runway and average daily
            volume (shares and dollars) to the right of your columns. Your original columns stay exactly as they were.
          </p>
          <button className="btn btn-primary" onClick={enrich} disabled={busy !== null || tooMany}>
            {busy === "enrich" ? <Spinner /> : <FileSpreadsheet className="size-4" />}
            {busy === "enrich" ? "Looking up companies…" : "Enrich and download"}
          </button>
          <button className="btn ml-2" onClick={importToPipeline} disabled={busy !== null || tooMany}>
            {busy === "import" ? <Spinner /> : <Upload className="size-4" />}
            {busy === "import" ? "Adding…" : "Add these companies to the pipeline"}
          </button>
          {busy === "enrich" && (
            <p className="mt-2 text-sm text-muted">
              About one second per company, so a 100-row sheet takes under two minutes. Keep this page open.
            </p>
          )}
          {result && (
            <p className="mt-3 flex items-center gap-2 text-sm text-up"><Download className="size-4" /> {result}</p>
          )}
        </Card>
      )}

      {error && <ErrorNote error={error} />}
    </div>
  );
}
