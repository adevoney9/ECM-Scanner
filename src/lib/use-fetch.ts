"use client";

import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** fetch() that throws ApiError with the server's `error` message on non-2xx. */
export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body ? String(body.error) : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return body as T;
}

interface FetchState<T> {
  /** Which request (url + reload count) produced `data` / `error`. */
  key: string | null;
  data: T | undefined;
  error: Error | undefined;
}

/**
 * Minimal data-fetching hook. Pass `null` to skip.
 * Previous data stays visible while a new URL loads.
 * `mutate` lets callers update the cached value optimistically.
 */
export function useFetch<T>(url: string | null) {
  const [state, setState] = useState<FetchState<T>>({ key: null, data: undefined, error: undefined });
  const [nonce, setNonce] = useState(0);
  const requestKey = url === null ? null : `${nonce}|${url}`;

  useEffect(() => {
    if (url === null) return;
    let cancelled = false;
    const key = `${nonce}|${url}`;
    fetchJson<T>(url)
      .then((data) => {
        if (!cancelled) setState({ key, data, error: undefined });
      })
      .catch((error: Error) => {
        if (!cancelled) setState((s) => ({ ...s, key, error }));
      });
    return () => {
      cancelled = true;
    };
  }, [url, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const mutate = useCallback(
    (updater: (prev: T | undefined) => T | undefined) => setState((s) => ({ ...s, data: updater(s.data) })),
    [],
  );

  const settled = requestKey !== null && state.key === requestKey;
  return {
    data: state.data,
    // Only report an error for the current request.
    error: settled ? state.error : undefined,
    loading: requestKey !== null && !settled,
    reload,
    mutate,
  };
}
