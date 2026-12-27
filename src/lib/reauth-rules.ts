/**
 * "Recent sign-in" check for destructive actions (Reset data, Delete account), the same idea as
 * GitHub's sudo mode: a password re-check, or a sign-in in the last few minutes for accounts
 * that use email links and have no password. No imports: unit-tested in reauth-rules.test.ts.
 */

/** How recent a sign-in must be to skip the password, in seconds. */
export const RECENT_SIGN_IN_SECONDS = 10 * 60;

type AmrEntry = { method?: unknown; timestamp?: unknown };

/** Latest sign-in time (unix seconds) from the JWT's `amr` claim, or null. */
export function lastSignInAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  let latest: number | null = null;
  for (const e of amr as AmrEntry[]) {
    const t = typeof e?.timestamp === "number" ? e.timestamp : Number(e?.timestamp);
    if (Number.isFinite(t) && t > 0 && (latest === null || t > latest)) latest = t;
  }
  return latest;
}

/** True when the session was signed into within `windowSeconds` (and not in the future). */
export function signedInRecently(amr: unknown, nowSeconds: number, windowSeconds = RECENT_SIGN_IN_SECONDS): boolean {
  const t = lastSignInAt(amr);
  return t !== null && t <= nowSeconds + 60 && nowSeconds - t <= windowSeconds;
}
