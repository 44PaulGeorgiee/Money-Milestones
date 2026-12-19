import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { serverSecretKey, supabaseEnv } from "@/lib/env";

/**
 * Service-role client. BYPASSES RLS. Server-only; used solely for deleting the
 * signed-in user's auth account. Never import this from a Client Component.
 */
export function createAdminClient() {
  const serviceKey = serverSecretKey();
  if (!serviceKey) {
    throw new Error("SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not set on the server.");
  }
  const { url } = supabaseEnv();
  return createClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
