import { NextResponse, type NextRequest } from "next/server";
import { safeRedirectPath } from "@/lib/safe-path";
import { createClient } from "@/lib/supabase/server";

/**
 * Handles email confirmation and magic-link redirects (PKCE code exchange).
 * Add `<site-url>/auth/callback` to Supabase Auth -> URL Configuration -> Redirect URLs.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeRedirectPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}
