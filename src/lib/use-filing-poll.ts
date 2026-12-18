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

// ---------- Signals badge ----------

export const SIGNALS_SEEN = "signals:seen";

/**
 * Counts new trigger events for the sidebar. Every few minutes it reads the filings of any companies that are
 * due for a rescan (a couple per request), then asks how many triggers appeared since the Signals page was last opened.
 */
export function useSignalsBadge(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        let pending = 1;
        for (let i = 0; i < 12 && pending > 0 && !cancelled; i++) {
          pending = (await fetchJson<{ pending: number }>("/api/signals/scan", { method: "POST" })).pending;
        }
        const r = await fetchJson<{ unseen: number }>("/api/signals");
        if (!cancelled) setCount(r.unseen);
      } catch {
        /* the badge is a convenience */
      }
    };
    const first = setTimeout(refresh, 2000);
    const timer = setInterval(refresh, POLL_EVERY_MS);
    const onSeen = () => setCount(0);
    window.addEventListener(SIGNALS_SEEN, onSeen);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener(SIGNALS_SEEN, onSeen);
    };
  }, []);

  return count;
}
