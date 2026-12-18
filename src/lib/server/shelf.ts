import type { ProspectShelf } from "@/lib/types";
import { getShelfRows, upsertShelf } from "./db";
import { filingUrl, getCompany, getFilingText, getMainDocumentName } from "./edgar";

/**
 * The dollar size of a company's shelf registration, read from the cover of its latest S-3 / F-3 (no Claude tokens).
 * Automatic shelves (S-3ASR / F-3ASR, for well-known seasoned issuers) have no fixed amount: they're "unlimited".
 * The amount is "the largest figure stated with the registered securities"; it can be wrong for unusual filings,
 * so the card links to the filing.
 */

const SHELF_FORM = /^(S-3|F-3)(ASR)?(\/A)?$/; // not S-3MEF (adds to an existing shelf) or POS AM
const TTL_FOUND_MS = 30 * 86_400_000;
const TTL_UNKNOWN_MS = 86_400_000;
const PER_CALL = 4;

function toDollars(num: string, scale?: string): number | null {
  const n = Number(num.replace(/,/g, "").replace(/\.$/, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const mult = scale?.toLowerCase() === "billion" ? 1e9 : scale?.toLowerCase() === "million" ? 1e6 : 1;
  return Math.round(n * mult);
}

/** Pulls the registered amount out of the opening of a shelf registration statement. */
export function extractShelfAmount(text: string): number | null {
  const head = text.slice(0, 80_000).replace(/\s+/g, " ");
  const money = String.raw`\$\s?([\d,]+(?:\.\d+)?)(?:\s+(million|billion))?`;
  const patterns = [
    // "securities having an aggregate initial offering price of up to $200,000,000"
    new RegExp(String.raw`aggregate\s+(?:initial\s+)?(?:public\s+)?offering\s+price[^$]{0,100}?${money}`, "i"),
    new RegExp(String.raw`maximum\s+aggregate[^$]{0,100}?${money}`, "i"),
    // "offer and sell ... up to $200 million"
    new RegExp(String.raw`(?:offer|sell|issue)[^$]{0,160}?up to\s+(?:an\s+aggregate\s+(?:of|amount\s+of)\s+)?${money}`, "i"),
    new RegExp(String.raw`up to\s+(?:an\s+aggregate\s+(?:of|amount\s+of)\s+)?${money}`, "i"),
  ];
  for (const re of patterns) {
    const m = head.match(re);
    const dollars = m ? toDollars(m[1], m[2]) : null;
    if (dollars && dollars >= 1_000_000) return dollars;
  }
  return null;
}

async function lookup(cik: string): Promise<Omit<ProspectShelf, "updatedAt"> | null> {
  const company = await getCompany(cik);
  const candidates = company.filings.filter((f) => SHELF_FORM.test(f.form)).sort((a, b) => b.filingDate.localeCompare(a.filingDate));
  // Prefer the newest original (not an amendment) filing.
  const f = candidates.find((c) => !c.form.endsWith("/A")) ?? candidates[0];
  if (!f) return null;
  // The listed "primary document" is sometimes an exhibit (the fee table), so find the prospectus itself.
  const doc = (await getMainDocumentName(cik, f.accession).catch(() => null)) ?? f.primaryDocument;
  const base = { form: f.form, filingDate: f.filingDate, accession: f.accession, url: filingUrl(cik, f.accession, doc) };
  if (/ASR/.test(f.form)) return { ...base, kind: "unlimited", amountUsd: null };
  try {
    const text = await getFilingText(cik, f.accession, doc);
    // A resale registration lets holders sell their own shares; the company raises nothing from it.
    const sellers = text.slice(0, 30_000).match(/selling (stock|share)holders?/gi)?.length ?? 0;
    if (sellers >= 3 && /will not receive any (of the )?proceeds/i.test(text.slice(0, 60_000))) {
      return { ...base, kind: "resale", amountUsd: null };
    }
    const amountUsd = extractShelfAmount(text);
    return { ...base, kind: amountUsd ? "fixed" : "unknown", amountUsd };
  } catch {
    return { ...base, kind: "unknown", amountUsd: null };
  }
}

/** Looks up a few missing or stale shelves per call; returns how many companies still need it. */
export async function refreshShelves(ciks: string[]): Promise<{ pending: number }> {
  const unique = [...new Set(ciks)];
  const stored = await getShelfRows(unique);
  const stale = unique.filter((c) => {
    const row = stored.get(c);
    if (!row) return true;
    const age = Date.now() - new Date(row.updatedAt).getTime();
    return age > (row.kind === "unknown" ? TTL_UNKNOWN_MS : TTL_FOUND_MS);
  });
  for (const cik of stale.slice(0, PER_CALL)) {
    let found: Omit<ProspectShelf, "updatedAt"> | null = null;
    try {
      found = await lookup(cik);
    } catch {
      /* SEC hiccup: recorded as unknown and retried tomorrow */
    }
    await upsertShelf(cik, found);
  }
  return { pending: Math.max(0, stale.length - PER_CALL) };
}
