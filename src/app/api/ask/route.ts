import { z } from "zod";
import { askAboutCompany } from "@/lib/server/company-qa";
import { handle } from "@/lib/server/http";

const Body = z.object({
  ticker: z.string().trim().min(1).max(12),
  question: z.string().trim().min(3).max(1000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(20).default([]),
});

// POST /api/ask { ticker, question, history? }  → Claude answers from the company's SEC filings
export function POST(req: Request) {
  return handle(async () => {
    const { ticker, question, history } = Body.parse(await req.json());
    return Response.json(await askAboutCompany(ticker, question, history));
  });
}
