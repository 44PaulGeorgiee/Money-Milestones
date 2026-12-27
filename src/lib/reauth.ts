import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { supabaseEnv } from "./env";
import { LIMITS, retryMessage, takeRateLimit } from "./rate-limit";
import { signedInRecently } from "./reauth-rules";

/**
 * Confirms the person at the keyboard is the account owner before Reset / Delete.
 * - With a password: checks it with a throwaway, non-persisted sign-in (the user's
 *   current session is untouched), then ends that extra session. Rate-limited.
 * - Without one (email-link accounts): requires a sign-in in the last 10 minutes.
 * Returns an error message, or null when confirmed.
 */
export async function confirmIdentity(
  supabase: SupabaseClient<Database>,
  user: { userId: string; email: string | null },
  password: string | null,
): Promise<string | null> {
  if (!password) {
    const { data } = await supabase.auth.getClaims();
    if (signedInRecently(data?.claims?.amr, Math.floor(Date.now() / 1000))) return null;
    return "Enter your password. If you sign in with an email link, sign out, sign in again, and do this within 10 minutes.";
  }
  if (!user.email) return "Your account has no email address, so the password can't be checked.";

  const wait = await takeRateLimit(supabase, LIMITS.reauth);
  if (wait) return retryMessage(wait);

  const { url, anonKey } = supabaseEnv();
  const check = createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await check.auth.signInWithPassword({ email: user.email, password });
  if (error || data.user?.id !== user.userId) return "That password isn't right. Nothing was changed.";
  await check.auth.signOut({ scope: "local" });
  return null;
}
