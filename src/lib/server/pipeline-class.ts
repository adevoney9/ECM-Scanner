import { has424bFilings } from "./edgar";
import { listProspects, updateProspect } from "./db";

/**
 * Decides which of the two pipelines a company belongs in: companies that filed a 424B5 prospectus supplement within
 * the last 12 months go in the "with 424B" pipeline, everyone else in the "without" one. Read from the EDGAR filing
 * index; no Claude tokens. Everyone is checked again after a day, since companies move in (new filing) and out (it ages past 12 months).
 */
const RECHECK_NO_MS = 86_400_000;
const PER_CALL = 6;

/** Best guess at add time: null (unknown) if EDGAR can't be reached, so the board checks again later. */
export async function classify424b(cik: string | null): Promise<boolean | null> {
  if (!cik) return false;
  try {
    return await has424bFilings(cik);
  } catch {
    return null;
  }
}

/** Checks a few unclassified (or stale "without") pipeline companies; returns how many still need it. */
export async function refreshPipelineClass(): Promise<{ pending: number }> {
  const all = await listProspects();
  const due = all.filter((p) => {
    if (!p.cik) return p.has424b == null; // no CIK: nothing to look up
    if (p.has424b == null) return true;
    return Date.now() - new Date(p.has424bCheckedAt ?? 0).getTime() > RECHECK_NO_MS;
  });
  const batch = due.slice(0, PER_CALL);
  await Promise.all(
    batch.map(async (p) => {
      const result = await classify424b(p.cik);
      if (result !== null) await updateProspect(p.id, { has424b: result }); // also stamps the checked time
    }),
  );
  return { pending: Math.max(0, due.length - batch.length) };
}
