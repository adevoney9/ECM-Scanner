"use client";

import { ExternalLink, Newspaper } from "lucide-react";
import { fmtRelative } from "@/lib/format";
import type { NewsItem } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { Empty, ErrorNote, Skeleton } from "@/components/ui/states";

/** Yahoo Finance articles for a symbol or topic. Opens articles on Yahoo in a new tab. */
export function NewsFeed({ query, count = 12 }: { query: string; count?: number }) {
  const { data, error, loading } = useFetch<{ news: NewsItem[] }>(
    `/api/market/search?q=${encodeURIComponent(query)}&news=${count}`,
  );

  if (error) return <ErrorNote error={error} />;
  if (loading && !data) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }
  const news = data?.news ?? [];
  if (news.length === 0) {
    return <Empty icon={<Newspaper className="size-6" />} title="No recent articles" />;
  }

  return (
    <ul className="-mx-2 divide-y divide-line">
      {news.map((n) => (
        <li key={n.id}>
          <a
            href={n.link}
            target="_blank"
            rel="noreferrer"
            className="group flex gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-panel-2"
          >
            {n.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote thumbnails of unknown size
              <img
                src={n.thumbnail}
                alt=""
                className="size-16 shrink-0 rounded-md bg-panel-2 object-cover"
                loading="lazy"
              />
            ) : (
              <div className="grid size-16 shrink-0 place-items-center rounded-md bg-panel-2 text-faint">
                <Newspaper className="size-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-sm leading-snug font-semibold group-hover:text-info">{n.title}</div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                <span className="truncate">{n.publisher}</span>
                <span>·</span>
                <span className="shrink-0">{fmtRelative(n.publishedAt)}</span>
                <ExternalLink className="ml-auto size-3 shrink-0 opacity-0 group-hover:opacity-100" />
              </div>
              {n.relatedTickers.length > 0 && (
                <div className="mt-1 truncate font-mono text-[11px] text-faint">
                  {n.relatedTickers.slice(0, 5).join(" · ")}
                </div>
              )}
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
