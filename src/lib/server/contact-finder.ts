import type { ContactSuggestion, ContactSuggestions, FilingRef } from "@/lib/types";
import { getFilingList, getFilingText, getRawDocument, listFilingFiles } from "./edgar";
import { cached } from "./http";

/**
 * Finds people to contact from the company's own SEC filings, with no AI involved (nothing is guessed):
 *  - officers and directors, from the ownership forms (Form 4) insiders file with the SEC;
 *  - investor-relations contacts (name, email, phone) printed at the end of earnings press releases attached to 8-Ks.
 * Every result links to the filing it came from, so it can be checked.
 */

const MAX_FORM4 = 40;
const MAX_PRESS_RELEASES = 4;
const WINDOW_DAYS = 730;

const unescapeXml = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'");
const tag = (xml: string, name: string) => unescapeXml(xml.match(new RegExp(`<${name}>\\s*([\\s\\S]*?)\\s*</${name}>`, "i"))?.[1]?.trim() ?? "");
const flag = (xml: string, name: string) => /^(1|true)$/i.test(tag(xml, name));

const SMALL = new Set(["jr", "sr", "ii", "iii", "iv", "md", "phd", "cpa"]);
/** The SEC prints names as "LAST FIRST MIDDLE" in capitals; this returns "First Middle Last" in normal case. */
export function tidyOwnerName(raw: string): string {
  const parts = raw.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (parts.length === 0) return "";
  const suffixes: string[] = [];
  while (parts.length > 1 && SMALL.has(parts[parts.length - 1].toLowerCase().replace(/\./g, ""))) suffixes.unshift(parts.pop()!);
  const [last, ...rest] = parts;
  const cased = [...rest, last, ...suffixes].map((w) =>
    SMALL.has(w.toLowerCase().replace(/\./g, ""))
      ? /^(jr|sr)$/i.test(w.replace(/\./g, "")) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toUpperCase()
      : w.replace(/[A-Za-z]+/g, (x) => x[0].toUpperCase() + x.slice(1).toLowerCase()),
  );
  return cased.join(" ");
}

interface Owner {
  name: string;
  title: string | null;
  officer: boolean;
  director: boolean;
}

/** The people named in one Form 3/4/5 XML document who are officers or directors (10% holders alone are skipped). */
export function parseOwners(xml: string): Owner[] {
  const out: Owner[] = [];
  for (const m of xml.matchAll(/<reportingOwner>([\s\S]*?)<\/reportingOwner>/gi)) {
    const block = m[1];
    const name = tidyOwnerName(tag(block, "rptOwnerName"));
    const officer = flag(block, "isOfficer");
    const director = flag(block, "isDirector");
    if (!name || (!officer && !director)) continue;
    // A company or fund filing as a director is not a person to call.
    if (/\b(LLC|L\.?P\.?|LTD|INC|CORP|TRUST|FUND|PARTNERS|CAPITAL|HOLDINGS|MANAGEMENT)\b/i.test(name)) continue;
    const title = tag(block, "officerTitle") || null;
    out.push({ name, title, officer, director });
  }
  return out;
}

async function findInsiders(cik: string, filings: FilingRef[]): Promise<ContactSuggestion[]> {
  const cutoff = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const forms = filings.filter((f) => /^[345](\/A)?$/.test(f.form) && f.filingDate >= cutoff && f.primaryDocument).slice(0, MAX_FORM4);
  const found = new Map<string, ContactSuggestion>();
  // A few at a time: the SEC allows about 10 requests a second and getRawDocument already spaces them out.
  for (let i = 0; i < forms.length; i += 6) {
    const batch = await Promise.all(
      forms.slice(i, i + 6).map(async (f) => {
        // The index lists an HTML rendering ("xslF345X05/doc.xml"); the raw XML sits one level up.
        const raw = f.primaryDocument.split("/").pop()!;
        try {
          return { f, owners: parseOwners(await getRawDocument(cik, f.accession, raw)) };
        } catch {
          return { f, owners: [] as Owner[] };
        }
      }),
    );
    for (const { f, owners } of batch) {
      for (const o of owners) {
        const key = o.name.toLowerCase().replace(/[^a-z ]/g, "");
        const title = o.title ?? (o.director ? "Director" : null);
        const prev = found.get(key);
        // Filings are newest first, so the first sighting has the most current title.
        if (!prev) found.set(key, { kind: "insider", name: o.name, title, email: null, phone: null, source: { form: f.form, filed: f.filingDate, url: f.url } });
        else if (!prev.title && title) prev.title = title;
      }
    }
  }
  // Executives first, then directors.
  const rank = (c: ContactSuggestion) => (c.title && c.title !== "Director" ? 0 : 1);
  return [...found.values()].sort((a, b) => rank(a) - rank(b));
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g;
const HEADING = /(investor\s+(?:relations|contacts?)|media\s+(?:relations|contacts?)|for\s+more\s+information|contacts?)\s*:?/gi;
const NOT_A_NAME = /investor|relations|media|contact|press|release|inc\b|corp|company|ltd|llc|email|phone|tel\b|www|about|forward|safe harbor|nasdaq|nyse|for more/i;

/** Contact blocks at the end (or start) of a press release: heading, then a name with an email and/or phone. */
export function extractIrContacts(text: string): { name: string; heading: string; email: string | null; phone: string | null }[] {
  const out: { name: string; heading: string; email: string | null; phone: string | null }[] = [];
  const seen = new Set<string>();
  // Contact blocks sit in the last part of a release (or the first lines); skip the body to avoid stray emails.
  const zones = [text.slice(-2500), text.slice(0, 1200)];
  for (const zone of zones) {
    for (const h of zone.matchAll(HEADING)) {
      const after = zone.slice(h.index! + h[0].length, h.index! + h[0].length + 260);
      const email = after.match(EMAIL)?.[0] ?? null;
      const phone = after.match(PHONE)?.[0] ?? null;
      if (!email && !phone) continue;
      // The name is the capitalised words between the heading and the first email/phone.
      const lead = after.slice(0, Math.min(...[email ? after.indexOf(email) : 260, phone ? after.indexOf(phone) : 260]));
      const name = (lead.match(/[A-Z][\w'’.-]+(?:[ \t]+[A-Z][\w'’.-]*\.?){1,3}/g) ?? []).find((c) => !NOT_A_NAME.test(c)) ?? "";
      // The same person is often listed twice (and one copy may have a clipped email), so match on the phone number first.
      const key = phone ? phone.replace(/\D/g, "").slice(-10) : (email ?? "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: name.trim(), heading: h[1].replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase()), email, phone });
    }
  }
  return out;
}

async function findIrContacts(cik: string, filings: FilingRef[]): Promise<ContactSuggestion[]> {
  const cutoff = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const eightKs = filings.filter((f) => f.form === "8-K" && f.filingDate >= cutoff).slice(0, 12);
  const out = new Map<string, ContactSuggestion>();
  let looked = 0;
  for (const f of eightKs) {
    if (looked >= MAX_PRESS_RELEASES) break;
    try {
      const files = await listFilingFiles(cik, f.accession);
      // The press release is usually exhibit 99.1.
      const ex = files.find((n) => /(^|[^a-z0-9])(ex|exhibit)[-_]?99([-_.]?0?1)?[^0-9]*\.(htm|html|txt)$/i.test(n) || /ex99/i.test(n));
      if (!ex) continue;
      looked++;
      const text = await getFilingText(cik, f.accession, ex);
      for (const c of extractIrContacts(text)) {
        const key = c.phone ? c.phone.replace(/\D/g, "").slice(-10) : (c.email ?? "").toLowerCase();
        if (out.has(key)) continue;
        out.set(key, { kind: "ir", name: c.name, title: c.heading, email: c.email, phone: c.phone, source: { form: "8-K (press release)", filed: f.filingDate, url: `${f.url.replace(/[^/]*$/, "")}${ex}` } });
      }
    } catch {
      /* skip filings that can't be read */
    }
  }
  return [...out.values()];
}

export function suggestContacts(cik: string): Promise<ContactSuggestions> {
  return cached(`contacts:suggest:v2:${cik}`, 6 * 3_600_000, async () => {
    const filings = await getFilingList(cik);
    const [people, ir] = await Promise.all([findInsiders(cik, filings), findIrContacts(cik, filings)]);
    return { people, ir };
  });
}
