"use client";

import { useCallback, useEffect, useState } from "react";
import type { FilingPollResult } from "@/lib/types";
import { fetchJson } from "@/lib/use-fetch";

/**
 * Client side of the EDGAR monitor. The sidebar mounts `useFilingBadge` on every page, so polling
 * continues wherever you are in the app. Pages listen for UPDATED to refresh their lists.
 */
export const FILINGS_UPDATED = "filings:updated";
const POLL_EVERY_MS = 5 * 60_000;

let lastPoll: FilingPollResult | null = null;
let polling: Promise<FilingPollResult> | null = null;

export const getLastPoll = () => lastPoll;

/** Ask the server to check EDGAR now, then tell every listener to reload. */
export function pollNow(): Promise<FilingPollResult> {
  polling ??= fetchJson<FilingPollResult>("/api/filings/poll", { method: "POST" })
    .then((r) => {
      lastPoll = r;
      return r;
    })
    .finally(() => {
      polling = null;
      window.dispatchEvent(new Event(FILINGS_UPDATED));
    });
  return polling;
}

/** Re-run `reload` whenever a poll finishes. */
export function useOnFilingsUpdated(reload: () => void) {
  useEffect(() => {
    window.addEventListener(FILINGS_UPDATED, reload);
    return () => window.removeEventListener(FILINGS_UPDATED, reload);
  }, [reload]);
}

/** Runs the 5-minute poll loop and returns the number of unseen notifications. */
export function useFilingBadge(): number {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => {
    fetchJson<{ unseen: { total: number } }>("/api/filings/events?limit=1")
      .then((r) => setCount(r.unseen.total))
      .catch(() => {});
  }, []);
  useOnFilingsUpdated(refresh);

  useEffect(() => {
    const first = setTimeout(() => {
      refresh();
      pollNow().catch(() => {});
    }, 0);
    const timer = setInterval(() => pollNow().catch(() => {}), POLL_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  return count;
}
