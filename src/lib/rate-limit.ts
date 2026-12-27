import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/**
 * Limits per user. Windows are fixed (counter resets when the window ends).
 * Picked to stay far inside the free plans: open.er-api.com asks for ≤ 1 call/hour per app
 * between its daily updates, CoinGecko Demo allows 30 calls/min and 10,000/month.
 */
export const LIMITS = {
  /** "Update now" on rates and "Add a currency". */
  fxManual: { bucket: "fx:manual", max: 6, windowSeconds: 10 * 60 },
  /** Background rate refresh on page load (also gated by rate age). */
  fxAuto: { bucket: "fx:auto", max: 1, windowSeconds: 60 * 60 },
  /** "Refresh prices" on crypto holdings. */
  cryptoManual: { bucket: "crypto:manual", max: 6, windowSeconds: 5 * 60 },
  /** Background crypto refresh on page load (also gated by price age). */
  cryptoAuto: { bucket: "crypto:auto", max: 4, windowSeconds: 15 * 60 },
  /** Password checks before Reset / Delete account (slows down password guessing). */
  reauth: { bucket: "reauth", max: 5, windowSeconds: 15 * 60 },
} as const;

export type Limit = (typeof LIMITS)[keyof typeof LIMITS];

/**
 * Counts one use of `limit` for the signed-in user. Returns null when allowed, else seconds to wait.
 * Fails open (allows) when the database hasn't run the rate_limits migration yet or errors,
 * so a missing table never breaks the app; the error is logged.
 */
export async function takeRateLimit(supabase: SupabaseClient<Database>, limit: Limit): Promise<number | null> {
  const { data, error } = await supabase.rpc("take_rate_limit", {
    p_bucket: limit.bucket,
    p_max: limit.max,
    p_window_seconds: limit.windowSeconds,
  });
  if (error) {
    console.error(`[rate-limit] ${limit.bucket}: ${error.code ?? ""} ${error.message}`);
    return null;
  }
  return typeof data === "number" && data > 0 ? data : null;
}

/** "Try again in 3 minutes." */
export function retryMessage(seconds: number): string {
  if (seconds < 60) return `Too many tries. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
  const m = Math.ceil(seconds / 60);
  return `Too many tries. Try again in ${m} minute${m === 1 ? "" : "s"}.`;
}
