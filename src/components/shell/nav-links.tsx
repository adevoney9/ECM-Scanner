"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, FilePen, FileSearch, FileSpreadsheet, KanbanSquare, LayoutDashboard, ShieldCheck, Zap } from "lucide-react";
import { cn } from "@/lib/format";
import { useFilingBadge, useSignalsBadge } from "@/lib/use-filing-poll";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p === "/" },
  {
    href: "/pipeline",
    label: "Pipeline",
    icon: KanbanSquare,
    match: (p: string) => p.startsWith("/pipeline") || p.startsWith("/companies"),
  },
  { href: "/notifications", label: "Notifications", icon: Bell, match: (p: string) => p.startsWith("/notifications") },
  { href: "/signals", label: "Signals", icon: Zap, match: (p: string) => p.startsWith("/signals") },
  { href: "/reports", label: "Reports", icon: FilePen, match: (p: string) => p.startsWith("/reports") },
  { href: "/compliance", label: "Compliance", icon: ShieldCheck, match: (p: string) => p.startsWith("/compliance") },
  { href: "/enrich", label: "Upload & Enrich", icon: FileSpreadsheet, match: (p: string) => p.startsWith("/enrich") },
  { href: "/filings", label: "Filing Search", icon: FileSearch, match: (p: string) => p.startsWith("/filings") },
];

/** `activePath` is only passed for the Suspense fallback (no highlight). */
export function NavLinks({ activePath }: { activePath?: string | null }) {
  return activePath === undefined ? <LiveNav /> : <NavList path={activePath} />;
}

function LiveNav() {
  return <NavList path={usePathname()} badges={{ "/notifications": useFilingBadge(), "/signals": useSignalsBadge() }} />;
}

function NavList({ path, badges = {} }: { path: string | null; badges?: Record<string, number> }) {
  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {NAV.map(({ href, label, icon: Icon, match }) => {
        const active = path != null && match(path);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors",
              active ? "bg-panel-3 text-text" : "text-muted hover:bg-panel-2 hover:text-text",
            )}
          >
            <Icon className={cn("size-4", active && "text-accent")} />
            {label}
            {badges[href] > 0 && (
              <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-bold text-white">{badges[href]}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
