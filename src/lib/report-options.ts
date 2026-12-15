import { z } from "zod";

/** Everything a banker can set for one report: what Claude writes, what it reads, and how the page looks. */

export const SECTIONS = [
  { key: "overview", label: "1. Company overview" },
  { key: "financials", label: "2. Financial & capitalization history" },
  { key: "market", label: "3. Market activity & capital needs" },
  { key: "pitch", label: "4. ATM pitch" },
] as const;

export const BLOCKS = [
  { key: "keyStats", label: "Headline stat tiles (market cap, cash, burn, runway)" },
  { key: "financialTable", label: "Annual financials table" },
  { key: "priorRaises", label: "Previous financings table" },
  { key: "offeringFilings", label: "Recent registration & prospectus filings" },
  { key: "babyShelfNote", label: "Baby-shelf note (when it applies)" },
  { key: "gaps", label: "“Check before sending” box (screen only)" },
] as const;

const HIDE_KEYS = [...SECTIONS.map((s) => s.key), ...BLOCKS.map((b) => b.key)] as [string, ...string[]];

export const EMPHASIS = [
  { key: "runway", label: "Cash runway & funding timeline", prompt: "the cash runway and funding timeline" },
  {
    key: "flexibility",
    label: "ATM flexibility vs. an underwritten follow-on",
    prompt: "ATM flexibility compared with a marketed or underwritten follow-on (control over timing, size and pricing)",
  },
  {
    key: "existingAtm",
    label: "Existing ATM: add capacity or an agent",
    prompt: "the company's existing ATM and how to add capacity or an additional/replacement agent",
  },
  {
    key: "babyShelf",
    label: "Baby-shelf limits & how to work within them",
    prompt: "baby-shelf capacity limits and how to work within them",
  },
  { key: "growth", label: "Funding growth plans & expansions", prompt: "funding the company's growth plans, capex and expansions" },
  {
    key: "liquidity",
    label: "Trading liquidity & capacity to absorb sales",
    prompt: "the stock's trading liquidity and its capacity to absorb ATM sales",
  },
] as const;

export const THEMES = {
  navy: { label: "Navy & gold", brand: "#14284b", accent: "#b8862b" },
  slate: { label: "Slate & teal", brand: "#1e293b", accent: "#0e7490" },
  forest: { label: "Forest & amber", brand: "#14452f", accent: "#b45309" },
} as const;

export const ReportOptionsSchema = z.object({
  // Who it's for (shown on the report)
  recipientName: z.string().max(120).default(""),
  recipientTitle: z.string().max(120).default(""),
  fromName: z.string().max(160).default(""),
  // How Claude writes it
  audience: z.enum(["cfo", "ceo", "board"]).default("cfo"),
  length: z.enum(["brief", "standard", "detailed"]).default("standard"),
  emphasis: z.array(z.enum(EMPHASIS.map((e) => e.key) as [string, ...string[]])).max(6).default([]),
  focusNotes: z.string().max(2000).default(""),
  mustInclude: z.string().max(2000).default(""),
  avoid: z.string().max(1000).default(""),
  // What Claude reads (accession numbers; empty = latest annual + any later quarterly)
  filingAccessions: z.array(z.string().regex(/^[\d-]+$/)).max(6).default([]),
  // How it looks
  theme: z.enum(["navy", "slate", "forest"]).default("navy"),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  hide: z.array(z.enum(HIDE_KEYS)).default([]),
});

export type ReportOptions = z.infer<typeof ReportOptionsSchema>;
export const DEFAULT_OPTIONS: ReportOptions = ReportOptionsSchema.parse({});
