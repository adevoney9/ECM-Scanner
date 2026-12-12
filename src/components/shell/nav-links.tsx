"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileSearch, KanbanSquare, LayoutDashboard } from "lucide-react";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p === "/" },
  {
    href: "/pipeline",
    label: "Pipeline",
    icon: KanbanSquare,
    match: (p: string) => p.startsWith("/pipeline") || p.startsWith("/companies"),
  },
  { href: "/filings", label: "Filing Search", icon: FileSearch, match: (p: string) => p.startsWith("/filings") },
];

/** `activePath` is only passed for the Suspense fallback (no highlight). */
export function NavLinks({ activePath }: { activePath?: string | null }) {
  return activePath === undefined ? <LiveNav /> : <NavList path={activePath} />;
}

function LiveNav() {
  return <NavList path={usePathname()} />;
}

function NavList({ path }: { path: string | null }) {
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
          </Link>
        );
      })}
    </nav>
  );
}
