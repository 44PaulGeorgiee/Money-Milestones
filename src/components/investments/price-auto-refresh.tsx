"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { refreshCryptoPrices, refreshPsePrices } from "@/lib/actions/investments";
import { fetchLatestRates } from "@/lib/actions/settings";

/**
 * Background price refresh on page load, once per page view:
 * - crypto from CoinGecko when the server says a price is stale (> 15 min);
 * - PH stocks from the "market_quotes_PSEI" table whenever there are any
 *   (a cheap database read; it only writes when a newer quote exists).
 * - FX rates (USD, …) when a rate you use is 12+ hours old, so every peso
 *   value stays on a current rate without anyone pressing a button.
 * The page re-renders only when a price or rate actually changed.
 */
export function PriceAutoRefresh({
  cryptoStale,
  pse,
  fxStale = false,
  showStatus = false,
}: {
  cryptoStale: boolean;
  pse: boolean;
  fxStale?: boolean;
  showStatus?: boolean;
}) {
  const router = useRouter();
  const started = useRef(false);
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<"idle" | "updating" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if ((!cryptoStale && !pse && !fxStale) || started.current) return;
    started.current = true;
    startTransition(async () => {
      if (cryptoStale || fxStale) setStatus("updating");
      // A failed network call must not break the page: treat it as "couldn't update".
      const safe = (p: Promise<{ ok: boolean; message?: string; error?: string }>) =>
        p.catch(() => ({ ok: false as const, error: "Couldn't reach the price service" }));
      const results = await Promise.all([
        cryptoStale ? safe(refreshCryptoPrices(true)) : null,
        pse ? safe(refreshPsePrices(true)) : null,
        fxStale ? safe(fetchLatestRates(true)) : null,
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
  }, [cryptoStale, pse, fxStale, router]);

  if (!showStatus || status === "idle") return null;
  return (
    <p role="status" className="text-xs text-muted">
      {status === "updating" ? "Updating prices and rates…" : status === "done" ? "Prices and rates updated." : error}
    </p>
  );
}
