import { Suspense } from "react";
import { Activity } from "lucide-react";
import { NavLinks } from "./nav-links";
import { SignOut } from "./sign-out";

export function Sidebar() {
  return (
    <aside className="sticky top-0 print:hidden flex h-screen w-60 shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="grid size-8 place-items-center rounded-lg bg-accent">
          <Activity className="size-4.5 text-white" strokeWidth={2.5} />
        </div>
        <div>
          <div className="text-[15px] leading-tight font-bold">ECM Scanner</div>
          <div className="text-xs text-faint">ATM research desk</div>
        </div>
      </div>

      <Suspense fallback={<NavLinks activePath={null} />}>
        <NavLinks />
      </Suspense>

      <div className="mt-auto space-y-1 border-t border-line px-5 py-4 text-xs text-faint">
        <div className="eyebrow mb-2 text-[0.65rem]!">Data sources</div>
        <div>SEC EDGAR · filings &amp; XBRL</div>
        <div>Yahoo Finance · market data</div>
        <div>Claude Haiku 5.5 · filing scans</div>
        <SignOut />
      </div>
    </aside>
  );
}
