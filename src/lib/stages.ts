import type { Priority, StageId } from "./types";

export interface StageDef {
  id: StageId;
  label: string;
  short: string;
  description: string;
  /** "terminal" stages are excluded from active-pipeline totals. */
  kind: "active" | "won" | "terminal";
}

/** The ATM capital-raising flow, in order. */
export const STAGES: StageDef[] = [
  {
    id: "sourced",
    label: "Sourced",
    short: "Sourced",
    description: "Identified as a potential ATM issuer.",
    kind: "active",
  },
  {
    id: "screening",
    label: "Screening",
    short: "Screen",
    description: "Reviewing filings, liquidity, runway and shelf status.",
    kind: "active",
  },
  {
    id: "qualified",
    label: "Qualified",
    short: "Qualified",
    description: "Meets ATM criteria: S-3 eligible, capital need, liquidity.",
    kind: "active",
  },
  {
    id: "compliance",
    label: "In Compliance",
    short: "Compliance",
    description: "Report and approach with compliance for review. Nothing goes out until it is approved.",
    kind: "active",
  },
  {
    id: "outreach",
    label: "Outreach",
    short: "Outreach",
    description: "Initial contact with management / CFO.",
    kind: "active",
  },
  {
    id: "discussions",
    label: "In Discussions",
    short: "Discuss",
    description: "Active dialogue on program size, fees and timing.",
    kind: "active",
  },
  {
    id: "mandate",
    label: "Mandate Signed",
    short: "Mandate",
    description: "Engagement / equity distribution agreement executed.",
    kind: "won",
  },
  {
    id: "shelf",
    label: "Shelf & Docs",
    short: "Docs",
    description: "S-3 effective; ATM prospectus supplement being filed.",
    kind: "won",
  },
  {
    id: "live",
    label: "ATM Live",
    short: "Live",
    description: "Program active and selling shares.",
    kind: "won",
  },
  {
    id: "passed",
    label: "Passed / Closed",
    short: "Passed",
    description: "Declined, lost, or no longer a fit.",
    kind: "terminal",
  },
  {
    id: "stale",
    label: "Stale",
    short: "Stale",
    description: "Went cold or fell off the radar. Parked here to revisit later.",
    kind: "terminal",
  },
];

/** Stages shown as columns on the board. Stale is shown separately, in its own box underneath. */
export const BOARD_STAGES = STAGES.filter((s) => s.id !== "stale");

export const STAGE_IDS = STAGES.map((s) => s.id) as [StageId, ...StageId[]];

export const stageById = (id: StageId): StageDef =>
  STAGES.find((s) => s.id === id) ?? STAGES[0];

export const stageIndex = (id: StageId): number =>
  STAGES.findIndex((s) => s.id === id);

export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "high", label: "High" },
  { id: "medium", label: "Medium" },
  { id: "low", label: "Low" },
];
