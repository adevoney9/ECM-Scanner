import { z } from "zod";
import { insertProspect, listProspects, newId } from "@/lib/server/db";
import { lookupTicker } from "@/lib/server/edgar";
import { handle, UserFacingError } from "@/lib/server/http";
import { classify424b } from "@/lib/server/pipeline-class";
import { snapshotFor } from "@/lib/server/prospects";
import { STAGE_IDS } from "@/lib/stages";
import type { Prospect } from "@/lib/types";

// GET /api/prospects  → every prospect in the pipeline
export function GET() {
  return handle(async () => Response.json(await listProspects()));
}

const CreateBody = z.object({
  ticker: z.string().trim().min(1).max(12),
  stage: z.enum(STAGE_IDS).default("sourced"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  targetRaiseUsd: z.number().positive().nullable().default(null),
  notes: z.string().max(20_000).default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

// POST /api/prospects  → add a company to the pipeline
export function POST(req: Request) {
  return handle(async () => {
    const body = CreateBody.parse(await req.json());
    const ticker = body.ticker.toUpperCase();

    const [sec, snapshot] = await Promise.all([lookupTicker(ticker).catch(() => null), snapshotFor(ticker)]);
    if (!sec && !snapshot) {
      throw new UserFacingError(`Couldn't find "${ticker}" on SEC EDGAR or Yahoo Finance.`, 404);
    }

    const now = new Date().toISOString();
    const prospect = await insertProspect({
      id: newId(),
      ticker,
      // Yahoo's name is properly cased ("Acme Corp."); SEC's is often all caps.
      name: snapshot?.name ?? sec?.name ?? ticker,
      cik: sec?.cik ?? null,
      stage: body.stage,
      priority: body.priority,
      targetRaiseUsd: body.targetRaiseUsd,
      tags: body.tags,
      notes: body.notes,
      snapshot: snapshot?.snapshot ?? null,
      createdAt: now,
      updatedAt: now,
      stageChangedAt: now,
      has424b: await classify424b(sec?.cik ?? null),
      activity: [{ id: newId(), at: now, kind: "created", text: "Added to pipeline" }],
    } satisfies Prospect);
    return Response.json(prospect, { status: 201 });
  });
}
