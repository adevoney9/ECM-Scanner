"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";

export function SignOut() {
  const router = useRouter();
  return (
    <button
      className="mt-3 flex items-center gap-1.5 text-xs text-faint hover:text-text"
      onClick={async () => {
        await fetch("/api/login", { method: "DELETE" });
        router.push("/login");
        router.refresh();
      }}
    >
      <LogOut className="size-3.5" /> Sign out
    </button>
  );
}
