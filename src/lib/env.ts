/**
 * Public Supabase config. Read through literal `process.env.NEXT_PUBLIC_*`
 * accesses so Next.js can inline them into the browser bundle.
 *
 * The browser key is the project's publishable key (`sb_publishable_…`).
 * `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the legacy anon JWT) is still accepted as a
 * fallback so older env setups keep working.
 *
 * No imports: unit-tested in env.test.ts.
 */

/** Values copied unchanged from .env.example. Treated as "not configured". */
const PLACEHOLDER = /your-project-ref|your-key|your-anon-key|placeholder/i;

/**
 * Returns the project base URL (`https://<ref>.supabase.co`), or null if the
 * value is missing, a placeholder, or not an http(s) URL. Tolerates a pasted
 * API endpoint such as `…/rest/v1/` and trailing slashes, which supabase-js
 * would otherwise turn into 404s like `/rest/v1/auth/v1/token`.
 */
export function normalizeSupabaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || PLACEHOLDER.test(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const path = parsed.pathname.replace(/\/+$/, "").replace(/\/(rest|auth|storage|realtime|functions)\/v1$/, "");
  return `${parsed.origin}${path}`;
}

/** Returns the trimmed key, or null if missing or still a placeholder. */
export function cleanKey(raw: string | undefined): string | null {
  const value = raw?.trim();
  return value && !PLACEHOLDER.test(value) ? value : null;
}

function publicConfig() {
  return {
    url: normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
    anonKey: cleanKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ?? cleanKey(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  };
}

export function supabaseEnv() {
  const { url, anonKey } = publicConfig();
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.local and fill them in.",
    );
  }
  return { url, anonKey };
}

export function isSupabaseConfigured() {
  const { url, anonKey } = publicConfig();
  return Boolean(url && anonKey);
}

/** Server-only key that bypasses RLS: new `sb_secret_…` key, or the legacy service_role JWT. */
export function serverSecretKey() {
  return cleanKey(process.env.SUPABASE_SECRET_KEY) ?? cleanKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}
