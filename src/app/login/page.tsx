"use client";

import { useState } from "react";
import { Activity } from "lucide-react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/states";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Sign-in failed.");
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    // Covers the whole window, including the sidebar the layout draws behind it.
    <div className="fixed inset-0 z-50 grid place-items-center overflow-auto bg-bg p-6">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-accent">
            <Activity className="size-5 text-white" strokeWidth={2.5} />
          </div>
          <div>
            <div className="text-lg leading-tight font-bold">ECM Scanner</div>
            <div className="text-xs text-faint">Enter the password to continue</div>
          </div>
        </div>
        <input
          type="password"
          autoFocus
          className="input"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        {error && <p className="text-sm text-down">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy || !password}>
          {busy ? <Spinner /> : null} Sign in
        </button>
      </form>
    </div>
  );
}
