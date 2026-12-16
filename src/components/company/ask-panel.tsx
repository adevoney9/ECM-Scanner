"use client";

import { useRef, useState } from "react";
import { ExternalLink, MessageCircleQuestion, Send, Trash2 } from "lucide-react";
import { fmtDate } from "@/lib/format";
import type { QaResult } from "@/lib/server/company-qa";
import { fetchJson } from "@/lib/use-fetch";
import { Card } from "@/components/ui/card";
import { ErrorNote, Spinner } from "@/components/ui/states";

interface Turn {
  question: string;
  result?: QaResult;
  error?: string;
}

const SUGGESTIONS = [
  "Does it have an ATM sales agent? How much has it sold so far?",
  "Has it filed any 424B5s recently, and how much did each raise?",
  "How much is it looking to raise and what for?",
  "Any going-concern, Nasdaq deficiency or debt covenant issues?",
];

/** Ask Claude questions about this one company; it answers from the company's SEC filings and cites them. */
export function AskPanel({ ticker }: { ticker: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    setInput("");
    const history = turns.flatMap((t) =>
      t.result ? [{ role: "user" as const, content: t.question }, { role: "assistant" as const, content: t.result.answer }] : [],
    );
    setTurns((prev) => [...prev, { question: q }]);
    try {
      const result = await fetchJson<QaResult>("/api/ask", { method: "POST", body: JSON.stringify({ ticker, question: q, history }) });
      setTurns((prev) => prev.map((t, i) => (i === prev.length - 1 ? { ...t, result } : t)));
    } catch (e) {
      setTurns((prev) => prev.map((t, i) => (i === prev.length - 1 ? { ...t, error: e instanceof Error ? e.message : String(e) } : t)));
    } finally {
      setBusy(false);
      requestAnimationFrame(() => bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  }

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <MessageCircleQuestion className="size-4 text-accent" /> Ask Claude about {ticker}
        </span>
      }
      subtitle="Answers come from this company's SEC filings, with the filings cited. Takes 15–60 seconds."
      action={
        turns.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => setTurns([])} disabled={busy}>
            <Trash2 className="size-4" /> Clear
          </button>
        )
      }
    >
      {turns.length === 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <div className="ml-auto w-fit max-w-[90%] rounded-lg bg-panel-3 px-3 py-2 text-sm">{t.question}</div>
            {t.error ? (
              <ErrorNote error={t.error} />
            ) : t.result ? (
              <div className="rounded-lg border border-line p-3 text-sm">
                <div className="leading-relaxed whitespace-pre-wrap">{t.result.answer.replace(/\*\*/g, "")}</div>
                {t.result.sources.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 text-xs text-muted">
                    <span className="text-faint">Read:</span>
                    {t.result.sources.map((s) => (
                      <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-info">
                        {s.form} · {fmtDate(s.date)} <ExternalLink className="size-3" />
                      </a>
                    ))}
                  </div>
                )}
                <div className="mt-1 text-[11px] text-faint">
                  {t.result.usage.toolCalls} lookups · {t.result.usage.inputTokens.toLocaleString()} input +{" "}
                  {t.result.usage.outputTokens.toLocaleString()} output tokens
                  {t.result.usage.cachedTokens > 0 && ` (+${t.result.usage.cachedTokens.toLocaleString()} cached)`}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted">
                <Spinner /> Searching and reading {ticker}&apos;s filings…
              </div>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        <input
          className="input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask anything about ${ticker}…`}
          maxLength={1000}
          disabled={busy}
          aria-label={`Question about ${ticker}`}
        />
        <button className="btn btn-primary" disabled={busy || input.trim().length < 3}>
          {busy ? <Spinner /> : <Send className="size-4" />} Ask
        </button>
      </form>
    </Card>
  );
}
