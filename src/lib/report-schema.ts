import { z } from "zod";

/**
 * The written parts of an ATM report, produced by Claude from the company's filings.
 * Numbers that code can compute (market cap, cash, runway, volume…) are NOT in here; they are
 * added by the report builder so Claude can't misquote them.
 * Plain JSON-schema features only (no min/max) so structured outputs accept it.
 */
export const ReportNarrativeSchema = z.object({
  overview: z.object({
    business: z.string().describe("2-4 sentences: what the company does and how it makes (or plans to make) money."),
    industry: z.string().describe("2-3 sentences describing the industry and the company's position in it."),
    operations: z.string().describe("Facilities, products/pipeline, customers, employees: the operating footprint."),
    geographicExposure: z.string().describe("Where operations, customers, revenue and key suppliers are located."),
    keyPoints: z.array(z.string()).describe("3-6 short bullets an ATM banker should know (listing venue, going concern, recent events, ownership…)."),
  }),
  capitalization: z.object({
    summary: z.string().describe("How the company has funded itself to date, in 3-5 sentences."),
    priorRaises: z
      .array(
        z.object({
          date: z.string().nullable().describe("YYYY-MM-DD or YYYY-MM or YYYY; null if unknown."),
          type: z.string().describe("IPO, follow-on, registered direct, PIPE, ATM sales, convertible note, term loan, warrants…"),
          amountUsd: z.number().nullable().describe("Gross proceeds in whole US dollars, or null."),
          description: z.string(),
        }),
      )
      .describe("Equity and debt financings described in the filings, newest first."),
    debtAndObligations: z.string().describe("Outstanding debt, maturities, covenants, preferred stock, warrants overhang. 'None disclosed' if none."),
    shelfAndAtmStatus: z.string().describe("Current shelf (Form S-3/F-3) status and any existing ATM / equity distribution agreement, including agent, size and amount used."),
    existingAtmAgents: z.array(z.string()).describe("Sales agents under any existing ATM program; empty if none."),
  }),
  capitalNeeds: z.object({
    summary: z.string().describe("What the company says it needs capital for and how soon."),
    drivers: z
      .array(z.string())
      .describe("Specific spending drivers: expansions, clinical trials, new facilities, acquisitions, debt maturities, product launches."),
    timing: z.string().describe("When funding pressure is likely to arise, anchored to the runway and any stated milestones."),
  }),
  atmPitch: z.object({
    headline: z.string().describe("One sentence positioning an ATM for this company."),
    whyNow: z.array(z.string()).describe("3-5 company-specific reasons an ATM fits (tie each to a fact in the data)."),
    proposedStructure: z.string().describe("How an ATM could work for them: shelf requirements, baby-shelf limits if relevant, flexibility, sizing logic. No guaranteed proceeds or prices."),
    whyAcSunshine: z.string().describe("Why AC Sunshine Securities as sales agent. ONLY use facts from <firm_profile>; if it is empty, return the placeholder text instructed in the system prompt."),
    nextStep: z.string().describe("A concrete, low-pressure call to action."),
  }),
  dataGaps: z.array(z.string()).describe("Items you could not find in the filings (so the banker can check them before sending)."),
});

export type ReportNarrative = z.infer<typeof ReportNarrativeSchema>;
