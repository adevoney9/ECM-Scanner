import type { ComplianceItem, ComplianceStatus } from "./types";

export const COMPLIANCE_STATUSES: { id: ComplianceStatus; label: string; tone: "warn" | "down" | "up" | "info" }[] = [
  { id: "in_review", label: "In review", tone: "warn" },
  { id: "changes", label: "Changes requested", tone: "down" },
  { id: "approved", label: "Approved", tone: "up" },
  { id: "sent", label: "Sent", tone: "info" },
];

export const complianceStatusOf = (id: ComplianceStatus) => COMPLIANCE_STATUSES.find((s) => s.id === id)!;

/** The newest compliance submission for each saved report. */
export function latestByReport(items: ComplianceItem[] | null | undefined): Map<string, ComplianceItem> {
  const out = new Map<string, ComplianceItem>();
  for (const i of items ?? []) {
    if (!i.reportId) continue;
    const prev = out.get(i.reportId);
    if (!prev || i.createdAt > prev.createdAt) out.set(i.reportId, i);
  }
  return out;
}
