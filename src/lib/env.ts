/**
 * Public Supabase config. Read through literal `process.env.NEXT_PUBLIC_*`
 * accesses so Next.js can inline them into the browser bundle.
 *
 * The browser key is the project's publishable key (`sb_publishable_…`).
 * `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the legacy anon JWT) is still accepted as a
 * fallback so older env setups keep working.
 */
function publicKey() {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = publicKey();
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.local and fill them in.",
    );
  }
  return { url, anonKey };
}

export function isSupabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && publicKey());
}

/** Server-only key that bypasses RLS: new `sb_secret_…` key, or the legacy service_role JWT. */
export function serverSecretKey() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
