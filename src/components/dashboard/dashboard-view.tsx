"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AddProspectDialog } from "@/components/pipeline/add-prospect-dialog";
import { Card, PageHeader } from "@/components/ui/card";
import { AssetPanel } from "./asset-panel";
import { MarketStrip } from "./market-strip";
import { NewsFeed } from "./news-feed";
import { PipelineSnapshot } from "./pipeline-snapshot";
import { SymbolSearch } from "./symbol-search";

const DEFAULT_SYMBOL = "^GSPC";

export function DashboardView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const symbol = (params.get("symbol") || DEFAULT_SYMBOL).toUpperCase();

  const [addTicker, setAddTicker] = useState<string | null>(null);
  const [snapshotKey, setSnapshotKey] = useState(0);

  const select = (s: string) => router.replace(`${pathname}?symbol=${encodeURIComponent(s)}`, { scroll: false });

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Dashboard"
        subtitle="Markets, news and your ATM pipeline at a glance"
        actions={<SymbolSearch onSelect={select} className="w-full sm:w-96" />}
      />

      <MarketStrip onSelect={select} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <AssetPanel symbol={symbol} onAddToPipeline={setAddTicker} />
        <Card
          title="Latest news"
          subtitle={`Yahoo Finance · ${symbol}`}
          className="xl:max-h-[640px]"
          bodyClassName="overflow-y-auto"
        >
          <NewsFeed key={symbol} query={symbol} />
        </Card>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-bold">Pipeline overview</h2>
        <PipelineSnapshot key={snapshotKey} />
      </div>

      <AddProspectDialog
        open={addTicker !== null}
        initialTicker={addTicker ?? ""}
        onClose={() => setAddTicker(null)}
        onCreated={() => setSnapshotKey((k) => k + 1)}
      />
    </div>
  );
}
