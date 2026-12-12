import { z } from "zod";

/**
 * Structured output Claude returns when it scans an EDGAR filing.
 * Shared by the server (to request/parse) and the client (to render).
 * Keep to plain JSON-schema features (no min/max) so structured outputs accept it.
 */
export const AnalysisSchema = z.object({
  summary: z
    .string()
    .describe("3-5 sentence plain-English summary of what this filing says and why it matters."),
  liquidity: z.object({
    cashAndEquivalentsUsd: z
      .number()
      .nullable()
      .describe("Cash, cash equivalents and short-term investments in whole US dollars, or null if not stated."),
    quarterlyCashBurnUsd: z
      .number()
      .nullable()
      .describe("Approximate net operating cash used per quarter in whole US dollars (positive number), or null."),
    runwayMonths: z
      .number()
      .nullable()
      .describe("Months of runway the company states or that follow directly from the figures, or null."),
    asOfDate: z.string().nullable().describe("Balance sheet date for the cash figure, YYYY-MM-DD, or null."),
    commentary: z.string().describe("One or two sentences on the liquidity position."),
  }),
  goingConcernWarning: z
    .boolean()
    .describe("True only if the filing contains substantial-doubt / going-concern language about the company."),
  shelfRegistration: z.object({
    status: z.enum(["effective", "filed_not_effective", "none_mentioned", "unclear"]),
    details: z.string().describe("Shelf size, registration number and effectiveness date if stated."),
  }),
  existingAtmProgram: z.object({
    status: z.enum(["active", "exhausted", "terminated", "none_mentioned", "unclear"]),
    salesAgents: z.array(z.string()).describe("Named sales agents / placement agents, if any."),
    programSizeUsd: z.number().nullable().describe("Maximum aggregate offering amount, whole USD, or null."),
    soldToDateUsd: z.number().nullable().describe("Gross proceeds sold under the program to date, whole USD, or null."),
    details: z.string(),
  }),
  babyShelfLimited: z
    .enum(["yes", "no", "unclear"])
    .describe("Whether the filing indicates sales are limited by Form S-3 General Instruction I.B.6 (public float under $75M)."),
  capitalNeeds: z.string().describe("What the company says it needs capital for and how urgently."),
  useOfProceeds: z.string().nullable(),
  recentFinancings: z
    .array(
      z.object({
        date: z.string().nullable(),
        type: z.string().describe("e.g. ATM sales, registered direct, PIPE, convertible note, term loan, warrants."),
        amountUsd: z.number().nullable(),
        description: z.string(),
      }),
    )
    .describe("Equity or debt financings described in the filing."),
  riskFlags: z.array(z.string()).describe("Short phrases: delisting notices, defaults, reverse splits, litigation, etc."),
  catalysts: z.array(z.string()).describe("Upcoming events that could move the stock or create a raise window."),
  atmFitScore: z
    .number()
    .describe("Integer 1-10: how good a candidate this company is for a new or upsized ATM program right now."),
  atmFitRationale: z.string().describe("Two or three sentences justifying the score."),
  recommendedNextStep: z.string().describe("One concrete next action for the banker."),
});

export type AnalysisResult = z.infer<typeof AnalysisSchema>;
