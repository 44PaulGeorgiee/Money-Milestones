import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { supabaseEnv } from "@/lib/env";

/**
 * Per-request server client. Reads cookies, so callers must render under a
 * <Suspense> boundary (Cache Components) or run in a Server Action / Route Handler.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // supabase-js reads Date.now() while loading the session. With Cache Components
  // that read fails runtime prerenders (link prefetches carry cookies, so
  // cookies() alone doesn't suspend). io() suspends there and is a no-op on real
  // requests, Server Actions and Route Handlers.
  await io();
  const { url, anonKey } = supabaseEnv();

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
