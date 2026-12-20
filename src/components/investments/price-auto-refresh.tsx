"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { refreshCryptoPrices, refreshPsePrices } from "@/lib/actions/investments";

/**
 * Background price refresh on page load, once per page view:
 * - crypto from CoinGecko when the server says a price is stale (> 15 min);
 * - PH stocks from the "market_quotes_PSEI" table whenever there are any
 *   (a cheap database read; it only writes when a newer quote exists).
 * The page re-renders only when a price actually changed.
 */
export function PriceAutoRefresh({
  cryptoStale,
  pse,
  showStatus = false,
}: {
  cryptoStale: boolean;
  pse: boolean;
  showStatus?: boolean;
}) {
  const router = useRouter();
  const started = useRef(false);
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<"idle" | "updating" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if ((!cryptoStale && !pse) || started.current) return;
    started.current = true;
    startTransition(async () => {
      if (cryptoStale) setStatus("updating");
      const results = await Promise.all([
        cryptoStale ? refreshCryptoPrices(true) : null,
        pse ? refreshPsePrices(true) : null,
      ]);
      const failed = results.find((r) => r && !r.ok);
      const changed = results.some((r) => r?.ok && r.message);
      if (changed) router.refresh();
      if (failed && !failed.ok) {
        setStatus("error");
        setError(failed.error ?? "Could not update prices");
      } else {
        setStatus(changed ? "done" : "idle");
      }
    });
  }, [cryptoStale, pse, router]);

  if (!showStatus || status === "idle") return null;
  return (
    <p role="status" className="text-xs text-muted">
      {status === "updating" ? "Updating prices…" : status === "done" ? "Prices updated." : error}
    </p>
  );
}
