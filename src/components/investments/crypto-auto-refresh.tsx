"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { refreshCryptoPrices } from "@/lib/actions/investments";

/**
 * Re-prices crypto holdings in the background when the server says they are
 * stale (older than 15 minutes). Runs once per page view; the server action
 * re-checks staleness, so extra calls cost nothing.
 */
export function CryptoAutoRefresh({ stale, showStatus = false }: { stale: boolean; showStatus?: boolean }) {
  const router = useRouter();
  const started = useRef(false);
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<"idle" | "updating" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!stale || started.current) return;
    started.current = true;
    startTransition(async () => {
      setStatus("updating");
      const result = await refreshCryptoPrices(true);
      if (result.ok) {
        setStatus("done");
        router.refresh();
      } else {
        setStatus("error");
        setError(result.error ?? "Could not update crypto prices");
      }
    });
  }, [stale, router]);

  if (!showStatus || status === "idle") return null;
  return (
    <p role="status" className="text-xs text-muted">
      {status === "updating" ? "Updating crypto prices…" : status === "done" ? "Crypto prices updated." : error}
    </p>
  );
}
