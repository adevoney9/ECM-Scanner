import { fullTextSearch, getFilingText, getMainDocumentName } from "./edgar";

/**
 * Does a company already have an at-the-market (ATM) sales agent?
 *
 * This is a rules-based check over EDGAR full-text search (no AI). A company counts as having one when its
 * shelf registrations, prospectus supplements or 8-Ks from the last three years use ATM language.
 * It can't tell whether an agreement was later terminated, so every result carries the filing it was based on.
 */

export type AtmStatus = "has" | "none" | "unclear";

export interface AtmFinding {
  status: AtmStatus;
  note: string;
  evidence: { form: string; date: string; url: string | null } | null;
}

const ATM_QUERY = '"at the market" OR "sales agent" OR "equity distribution agreement" OR "controlled equity offering"';
const OFFERING_FORMS = ["424B5", "424B2", "424B3", "S-3", "S-3ASR", "S-3/A", "F-3", "F-3ASR", "8-K"];
const PERIODIC_FORMS = ["10-K", "10-Q", "20-F"];
const LOOKBACK_YEARS = 3;

export async function findAtmStatus(cik: string): Promise<AtmFinding> {
  const startdt = new Date(Date.now() - LOOKBACK_YEARS * 365 * 86_400_000).toISOString().slice(0, 10);
  try {
    const strong = await fullTextSearch({ q: ATM_QUERY, forms: OFFERING_FORMS, ciks: [cik], startdt });
    const top = strong.hits[0]; // newest first
    if (top) {
      return {
        status: "has",
        note: `ATM language in ${strong.total} offering filing(s) in the last ${LOOKBACK_YEARS} years`,
        evidence: { form: top.form, date: top.fileDate, url: top.url },
      };
    }
    const weak = await fullTextSearch({ q: ATM_QUERY, forms: PERIODIC_FORMS, ciks: [cik], startdt });
    const mention = weak.hits[0];
    if (mention) {
      return {
        status: "unclear",
        note: "Only mentioned in annual/quarterly reports, with no shelf, prospectus or 8-K. Check manually.",
        evidence: { form: mention.form, date: mention.fileDate, url: mention.url },
      };
    }
    return {
      status: "none",
      note: `No ATM language found in the last ${LOOKBACK_YEARS} years of filings`,
      evidence: null,
    };
  } catch (e) {
    return {
      status: "unclear",
      note: `EDGAR search failed: ${e instanceof Error ? e.message : String(e)}`,
      evidence: null,
    };
  }
}

const ATM_PATTERN = /at[- ]the[- ]market|sales agent|equity distribution agreement|controlled equity offering/i;

/**
 * EDGAR's full-text index lags a day or so, so a just-filed shelf or prospectus supplement can't be found by search.
 * Read the filing itself instead.
 */
export async function checkFilingForAtm(
  cik: string,
  accession: string,
  form: string,
  url: string,
): Promise<AtmFinding | null> {
  try {
    const doc = await getMainDocumentName(cik, accession);
    if (!doc) return null;
    const text = (await getFilingText(cik, accession, doc)).slice(0, 600_000);
    if (!ATM_PATTERN.test(text)) return null;
    return {
      status: "has",
      note: `ATM language found in the selected ${form} itself`,
      evidence: { form, date: new Date().toISOString().slice(0, 10), url },
    };
  } catch {
    return null;
  }
}
