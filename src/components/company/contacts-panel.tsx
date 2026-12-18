"use client";

import { useState } from "react";
import { ExternalLink, Link2 as Linkedin, Mail, Pencil, Phone, Plus, Search, Trash2, UserPlus } from "lucide-react";
import type { AssetSummary, Contact, ContactSuggestion, ContactSuggestions } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import { fetchJson, useFetch } from "@/lib/use-fetch";
import { Card } from "@/components/ui/card";
import { ErrorNote, Spinner } from "@/components/ui/states";

interface Draft {
  id: string | null;
  name: string;
  title: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  notes: string;
}
const EMPTY: Draft = { id: null, name: "", title: "", email: "", phone: "", linkedinUrl: "", notes: "" };

/** "First Last" key so "Dr. Brett P. Monia Ph.D." (Yahoo) and "Brett P Monia" (SEC) count as the same person. */
const personKey = (name: string) => {
  const t = name.toLowerCase().replace(/\b(dr|mr|ms|mrs|prof|jr|sr|ii|iii|iv|m\.?d|ph\.?d|cpa|esq|mba)\b\.?/g, " ").replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  return t.length ? `${t[0]} ${t[t.length - 1]}` : "";
};

const linkedinSearch = (name: string, company: string) =>
  `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${name} ${company}`)}`;

/** Contacts for one company: saved by hand, with the officers from the public profile offered as a starting point. */
export function ContactsPanel({ ticker, summary }: { ticker: string; summary?: AssetSummary }) {
  const contacts = useFetch<Contact[]>(`/api/contacts?ticker=${encodeURIComponent(ticker)}`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [found, setFound] = useState<ContactSuggestions | null>(null);
  const [finding, setFinding] = useState(false);

  async function suggest() {
    setFinding(true);
    setError(null);
    try {
      setFound(await fetchJson<ContactSuggestions>(`/api/contacts/suggest?ticker=${encodeURIComponent(ticker)}`));
    } catch (e) {
      setError(e as Error);
    } finally {
      setFinding(false);
    }
  }

  const saved = contacts.data ?? [];
  const company = summary?.name ?? ticker;
  const savedKeys = new Set(saved.map((c) => personKey(c.name)));
  const suggestions = (summary?.officers ?? []).filter((o) => !savedKeys.has(personKey(o.name)));
  const foundPeople = (found?.people ?? []).filter((p) => !savedKeys.has(personKey(p.name)));
  const foundIr = (found?.ir ?? []).filter((p) => !saved.some((c) => (p.email && c.email?.toLowerCase() === p.email.toLowerCase()) || (p.phone && c.phone === p.phone)));
  const addFound = (p: ContactSuggestion) =>
    setDraft({
      ...EMPTY,
      name: p.name,
      title: p.title ?? "",
      email: p.email ?? "",
      phone: p.phone ?? "",
      notes: `Found in ${p.source.form} filed ${p.source.filed}: ${p.source.url}`,
    });

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ ...draft, ticker });
      if (draft.id) await fetchJson(`/api/contacts/${draft.id}`, { method: "PATCH", body });
      else await fetchJson("/api/contacts", { method: "POST", body });
      setDraft(null);
      contacts.reload();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Contact) {
    if (!confirm(`Delete ${c.name}?`)) return;
    try {
      await fetchJson(`/api/contacts/${c.id}`, { method: "DELETE" });
      contacts.reload();
    } catch (e) {
      setError(e as Error);
    }
  }

  const edit = (c: Contact) =>
    setDraft({ id: c.id, name: c.name, title: c.title ?? "", email: c.email ?? "", phone: c.phone ?? "", linkedinUrl: c.linkedinUrl ?? "", notes: c.notes });
  const field = (k: keyof Draft) => ({ value: draft![k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft!, [k]: e.target.value }) });

  return (
    <Card
      title="Contacts"
      action={
        !draft && (
          <div className="flex gap-1">
            <button className="btn btn-ghost btn-sm" onClick={suggest} disabled={finding} title="Look through the company's SEC filings for officers, directors and investor-relations contacts">
              {finding ? <Spinner /> : <Search className="size-4" />} Suggest contacts
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setDraft(EMPTY)}>
              <Plus className="size-4" /> Add
            </button>
          </div>
        )
      }
    >
      {error && <ErrorNote error={error} className="mb-3" />}

      {draft && (
        <div className="mb-4 space-y-2 rounded-lg border border-line-strong p-3">
          <input className="input" placeholder="Name *" {...field("name")} autoFocus />
          <input className="input" placeholder="Title (e.g. CEO)" {...field("title")} />
          <input className="input" placeholder="Email" type="email" {...field("email")} />
          <input className="input" placeholder="Phone" {...field("phone")} />
          <input className="input" placeholder="LinkedIn link (https://…)" {...field("linkedinUrl")} />
          <textarea className="input" rows={2} placeholder="Notes" {...field("notes")} />
          <div className="flex gap-2">
            <button className="btn btn-primary btn-sm" onClick={save} disabled={busy || !draft.name.trim()}>
              {busy && <Spinner />} {draft.id ? "Save changes" : "Save contact"}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}

      {saved.length === 0 && !draft && (
        <p className="text-sm text-muted">No contacts yet. Add one by hand, or start from the executives listed below.</p>
      )}

      <ul className="space-y-3">
        {saved.map((c) => (
          <li key={c.id} className="rounded-lg border border-line p-3 text-sm">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{c.name}</div>
                {c.title && <div className="text-xs text-muted">{c.title}</div>}
              </div>
              <button className="btn btn-ghost h-6! px-1!" onClick={() => edit(c)} aria-label={`Edit ${c.name}`}><Pencil className="size-3.5" /></button>
              <button className="btn btn-ghost h-6! px-1!" onClick={() => remove(c)} aria-label={`Delete ${c.name}`}><Trash2 className="size-3.5" /></button>
            </div>
            <div className="mt-2 space-y-1 text-xs">
              {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 text-info hover:underline"><Mail className="size-3.5" /> {c.email}</a>}
              {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 text-info hover:underline"><Phone className="size-3.5" /> {c.phone}</a>}
              {c.linkedinUrl ? (
                <a href={c.linkedinUrl} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 text-info hover:underline"><Linkedin className="size-3.5" /> LinkedIn profile</a>
              ) : (
                <a href={linkedinSearch(c.name, company)} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 text-muted hover:text-info"><Linkedin className="size-3.5" /> Search LinkedIn <ExternalLink className="size-3" /></a>
              )}
            </div>
            {c.notes && <p className="mt-2 text-xs whitespace-pre-line text-muted">{c.notes}</p>}
          </li>
        ))}
      </ul>

      {finding && <p className="mt-3 text-xs text-muted">Reading recent SEC filings… this takes 10–20 seconds the first time.</p>}
      {found && !finding && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="eyebrow mb-2 text-[0.65rem]!">Found in SEC filings</div>
          {foundIr.length > 0 && (
            <>
              <div className="mb-1 text-[11px] font-semibold text-muted">Investor relations &amp; media (from earnings press releases)</div>
              <ul className="mb-3 space-y-2">
                {foundIr.map((p) => (
                  <FoundRow key={`${p.email}${p.phone}`} p={p} company={company} onAdd={addFound} />
                ))}
              </ul>
            </>
          )}
          {foundPeople.length > 0 && (
            <>
              <div className="mb-1 text-[11px] font-semibold text-muted">Officers &amp; directors (from Form 4 filings, last 2 years)</div>
              <ul className="space-y-2">
                {foundPeople.map((p) => (
                  <FoundRow key={p.name} p={p} company={company} onAdd={addFound} />
                ))}
              </ul>
            </>
          )}
          {foundIr.length === 0 && foundPeople.length === 0 && <p className="text-xs text-muted">Nothing new found in the filings (or everyone found is already saved).</p>}
          <p className="mt-2 text-[11px] text-faint">
            Everything here comes straight from the filing linked beside it, nothing is guessed. Titles are as of that filing. Direct emails aren&apos;t in filings, so confirm before reaching out; follow your firm&apos;s outreach rules.
          </p>
        </div>
      )}

      {(suggestions.length > 0 || summary?.phone) && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="eyebrow mb-2 text-[0.65rem]!">From the public company profile</div>
          {summary?.phone && (
            <a href={`tel:${summary.phone}`} className="mb-2 flex items-center gap-1.5 text-xs text-info hover:underline">
              <Phone className="size-3.5" /> Main line: {summary.phone}
            </a>
          )}
          <ul className="space-y-1.5">
            {suggestions.map((o) => (
              <li key={o.name} className="flex items-center gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <span className="font-semibold">{o.name}</span>
                  {o.title && <span className="text-muted"> · {o.title}</span>}
                </div>
                <a href={linkedinSearch(o.name, company)} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-6! px-1!" title="Search LinkedIn" aria-label={`Search LinkedIn for ${o.name}`}>
                  <Linkedin className="size-3.5" />
                </a>
                <button className="btn btn-ghost h-6! px-1.5!" onClick={() => setDraft({ ...EMPTY, name: o.name, title: o.title ?? "" })} title="Add as a contact">
                  <UserPlus className="size-3.5" /> Add
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-faint">
            Names and titles come from Yahoo Finance and may be out of date. Emails and direct phone numbers aren&apos;t published there, so add those yourself.
          </p>
        </div>
      )}
    </Card>
  );
}

function FoundRow({ p, company, onAdd }: { p: ContactSuggestion; company: string; onAdd: (p: ContactSuggestion) => void }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      <div className="min-w-0 flex-1">
        <div>
          <span className="font-semibold">{p.name || p.title}</span>
          {p.name && p.title && <span className="text-muted"> · {p.title}</span>}
        </div>
        {(p.email || p.phone) && (
          <div className="mt-0.5 text-muted">
            {p.email && <a href={`mailto:${p.email}`} className="text-info hover:underline">{p.email}</a>}
            {p.email && p.phone && " · "}
            {p.phone && <a href={`tel:${p.phone}`} className="text-info hover:underline">{p.phone}</a>}
          </div>
        )}
        <a href={p.source.url} target="_blank" rel="noreferrer noopener" className="text-[11px] text-faint hover:text-info hover:underline">
          {p.source.form} · {fmtDate(p.source.filed)}
        </a>
      </div>
      {p.name && (
        <a href={linkedinSearch(p.name, company)} target="_blank" rel="noreferrer noopener" className="btn btn-ghost h-6! px-1!" title="Search LinkedIn" aria-label={`Search LinkedIn for ${p.name}`}>
          <Linkedin className="size-3.5" />
        </a>
      )}
      <button className="btn btn-ghost h-6! px-1.5!" onClick={() => onAdd(p)} title="Add as a contact">
        <UserPlus className="size-3.5" /> Add
      </button>
    </li>
  );
}
