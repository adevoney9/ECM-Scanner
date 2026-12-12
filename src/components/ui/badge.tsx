import type { ReactNode } from "react";
import { cn } from "@/lib/format";
import type { Priority } from "@/lib/types";

const TONES = {
  neutral: "bg-panel-3 text-muted",
  up: "bg-up/12 text-up",
  down: "bg-down/12 text-down",
  warn: "bg-warn/12 text-warn",
  info: "bg-info/12 text-info",
} as const;

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: keyof typeof TONES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const PRIORITY_TONE: Record<Priority, keyof typeof TONES> = { high: "down", medium: "warn", low: "neutral" };

/** Priority shown as text plus tone, never color alone. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge tone={PRIORITY_TONE[priority]} className="capitalize">
      {priority}
    </Badge>
  );
}

/** Form-type chip for SEC filings (S-3, 424B5, 10-Q…). */
export function FormBadge({ form }: { form: string }) {
  const tone = /^(S-3|424B)/.test(form) ? "info" : /^8-K/.test(form) ? "warn" : "neutral";
  return (
    <Badge tone={tone} className="font-mono">
      {form}
    </Badge>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  const s = Math.round(score);
  const tone = s >= 7 ? "up" : s >= 4 ? "warn" : "down";
  return (
    <Badge tone={tone} className="text-[13px]">
      ATM fit {s}/10
    </Badge>
  );
}
