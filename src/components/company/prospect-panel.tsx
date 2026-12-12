"use client";

import { useState } from "react";
import { MessageSquarePlus, Plus, Trash2 } from "lucide-react";
import { fmtRelative } from "@/lib/format";
import { PRIORITIES, STAGES } from "@/lib/stages";
import type { Priority, Prospect, StageId } from "@/lib/types";
import { fetchJson } from "@/lib/use-fetch";
import { Card } from "@/components/ui/card";
import { ErrorNote, Spinner } from "@/components/ui/states";

/** Pipeline controls for one company: stage, priority, target, tags, notes and activity log. */
export function ProspectPanel({
  prospect,
  onChange,
  onAdd,
}: {
  prospect: Prospect | null;
  onChange: (p: Prospect | null) => void;
  onAdd: () => void;
}) {
  if (!prospect) {
    return (
      <Card title="Pipeline">
        <p className="mb-3 text-sm text-muted">This company isn&apos;t in your pipeline yet.</p>
        <button className="btn btn-primary w-full" onClick={onAdd}>
          <Plus className="size-4" /> Add to pipeline
        </button>
      </Card>
    );
  }
  return <Editor key={prospect.id} prospect={prospect} onChange={onChange} />;
}

function Editor({ prospect: p, onChange }: { prospect: Prospect; onChange: (p: Prospect | null) => void }) {
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState(p.notes);
  const [target, setTarget] = useState(p.targetRaiseUsd ? String(p.targetRaiseUsd / 1e6) : "");
  const [tags, setTags] = useState(p.tags.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fetchJson<Prospect>(`/api/prospects/${p.id}`, { method: "PATCH", body: JSON.stringify(body) }));
      return true;
    } catch (err) {
      setError(err as Error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`Remove ${p.ticker} from the pipeline? Its activity log will be deleted.`)) return;
    setBusy(true);
    try {
      await fetchJson(`/api/prospects/${p.id}`, { method: "DELETE" });
      onChange(null);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  }

  const dirty =
    notes !== p.notes ||
    tags !== p.tags.join(", ") ||
    target !== (p.targetRaiseUsd ? String(p.targetRaiseUsd / 1e6) : "");

  return (
    <Card
      title="Pipeline"
      action={
        <button className="btn btn-ghost btn-sm" onClick={remove} disabled={busy} title="Remove from pipeline">
          <Trash2 className="size-4" />
        </button>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="eyebrow">Stage</span>
            <select
              className="input mt-1"
              value={p.stage}
              onChange={(e) => patch({ stage: e.target.value as StageId })}
              disabled={busy}
            >
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="eyebrow">Priority</span>
            <select
              className="input mt-1"
              value={p.priority}
              onChange={(e) => patch({ priority: e.target.value as Priority })}
              disabled={busy}
            >
              {PRIORITIES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="eyebrow">Target raise ($M)</span>
          <input
            className="input mt-1"
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="e.g. 50"
          />
        </label>
        <label className="block">
          <span className="eyebrow">Tags (comma separated)</span>
          <input
            className="input mt-1"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="biotech, phase 3, warm intro"
          />
        </label>
        <label className="block">
          <span className="eyebrow">Notes</span>
          <textarea className="input mt-1" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {dirty && (
          <button
            className="btn btn-primary w-full"
            disabled={busy}
            onClick={() =>
              patch({
                notes,
                tags: tags
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
                targetRaiseUsd: Number(target) > 0 ? Number(target) * 1e6 : null,
              })
            }
          >
            {busy && <Spinner />} Save changes
          </button>
        )}

        {error && <ErrorNote error={error} />}

        <div className="border-t border-line pt-3">
          <h3 className="eyebrow mb-2">Activity</h3>
          <form
            className="mb-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (note.trim() && (await patch({ addNote: note.trim() }))) setNote("");
            }}
          >
            <input
              className="input"
              placeholder="Log a call, email, meeting…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="btn btn-secondary px-2.5!" disabled={busy || !note.trim()} aria-label="Add note">
              <MessageSquarePlus className="size-4" />
            </button>
          </form>
          <ol className="max-h-80 space-y-2.5 overflow-y-auto">
            {p.activity.map((a) => (
              <li key={a.id} className="relative border-l-2 border-line pl-3 text-sm">
                <div className={a.kind === "note" ? "" : "text-muted"}>{a.text}</div>
                <div className="text-xs text-faint">{fmtRelative(a.at)}</div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Card>
  );
}
