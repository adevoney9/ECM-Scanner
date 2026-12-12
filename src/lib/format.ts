const DASH = "—";

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** $1.23B, $45.6M, $789K */
export function fmtMoneyCompact(n: number | null | undefined, currency = "USD"): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
}

export function fmtPrice(n: number | null | undefined, currency = "USD"): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  const digits = Math.abs(n) < 1 ? 4 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: digits,
    }).format(n);
  } catch {
    // Index quotes and some instruments have no ISO currency.
    return fmtNumber(n, digits);
  }
}

export function fmtNumber(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n);
}

export function fmtCompact(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
}

/** Input is already a percentage (e.g. 1.25 → "+1.25%"). */
export function fmtPctChange(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

/** Input is a ratio (e.g. 0.125 → "12.5%"). */
export function fmtRatio(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return DASH;
  return `${(n * 100).toFixed(1)}%`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return DASH;
  // Date-only strings (YYYY-MM-DD) are parsed as UTC; keep them on that day.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return fmtDate(iso);
}

export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export function trendClass(n: number | null | undefined): string {
  if (n == null || n === 0) return "text-muted";
  return n > 0 ? "text-up" : "text-down";
}
