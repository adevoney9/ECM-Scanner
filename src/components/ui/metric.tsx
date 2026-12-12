import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/format";

/**
 * Streamlit `st.metric`-style tile: small label, large value, colored delta with an arrow
 * (direction is carried by the arrow and sign, not color alone).
 */
export function Metric({
  label,
  value,
  delta,
  deltaValue,
  hint,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** Formatted delta text, e.g. "+1.2%". */
  delta?: ReactNode;
  /** Numeric delta used to pick direction/color. */
  deltaValue?: number | null;
  hint?: ReactNode;
  /** Override value color for status values. */
  tone?: "up" | "down" | "warn";
  className?: string;
}) {
  const dir = deltaValue == null || deltaValue === 0 ? 0 : deltaValue > 0 ? 1 : -1;
  return (
    <div className={cn("card px-4 py-3.5", className)}>
      <div className="truncate text-[13px] text-muted">{label}</div>
      <div
        className={cn(
          "mt-1 truncate text-[1.6rem] leading-tight font-semibold tracking-tight",
          tone === "up" && "text-up",
          tone === "down" && "text-down",
          tone === "warn" && "text-warn",
        )}
      >
        {value}
      </div>
      {delta != null && (
        <div
          className={cn(
            "mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold",
            dir > 0 && "bg-up/12 text-up",
            dir < 0 && "bg-down/12 text-down",
            dir === 0 && "bg-panel-3 text-muted",
          )}
        >
          {dir > 0 && <ArrowUp className="size-3.5" strokeWidth={2.5} />}
          {dir < 0 && <ArrowDown className="size-3.5" strokeWidth={2.5} />}
          {delta}
        </div>
      )}
      {hint && <div className="mt-1.5 truncate text-xs text-faint">{hint}</div>}
    </div>
  );
}
