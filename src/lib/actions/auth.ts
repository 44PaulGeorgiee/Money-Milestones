"use server";

import { type AuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { siteUrl } from "../env";
import { createClient } from "../supabase/server";
import { type ActionResult, fail, FieldError, ok, run, str } from "./helpers";

function safeNext(value: string | null): string {
  // Only allow same-site relative paths.
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

/** Turns Supabase Auth errors into messages a user can act on. */
function authMessage(error: AuthError): string {
  if (isAuthRetryableFetchError(error) || error.status === 0) {
    return "Can't reach Supabase. Check NEXT_PUBLIC_SUPABASE_URL (https://<ref>.supabase.co) and your connection.";
  }
  switch (error.code) {
    case "email_not_confirmed":
      return "Confirm your email first: open the link we sent you, or use the Magic link tab to get a new one.";
    case "invalid_credentials":
      return "Wrong email or password. New here? Use Create account.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many emails were sent recently. Wait a few minutes and try again.";
    case "user_already_exists":
    case "email_exists":
      return "An account with this email already exists. Sign in instead.";
    default:
      return error.message;
  }
}

function email(fd: FormData) {
  const value = str(fd, "email", { required: true, label: "Email" })!.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new FieldError("Enter a valid email");
  return value;
}

export async function signInWithPassword(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const result = await run(async () => {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: email(fd),
      password: str(fd, "password", { required: true, label: "Password" })!,
    });
    if (error) return fail(authMessage(error));
    return ok();
  });
  if (result.ok) redirect(safeNext(str(fd, "next")));
  return result;
}

export async function signUp(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const password = str(fd, "password", { required: true, label: "Password" })!;
    if (password.length < 8) throw new FieldError("Use at least 8 characters for your password");
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: email(fd),
      password,
      options: {
        emailRedirectTo: `${siteUrl()}/auth/callback`,
        data: { display_name: str(fd, "display_name", { max: 60 }) },
      },
    });
    if (error) return fail(authMessage(error));
    if (data.session) redirect("/");
    return ok("Check your inbox to confirm your email, then sign in.");
  });
}

export async function sendMagicLink(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    const next = safeNext(str(fd, "next"));
    const { error } = await supabase.auth.signInWithOtp({
      email: email(fd),
      options: { emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) return fail(authMessage(error));
    return ok("Magic link sent. Open it on this device to sign in.");
  });
}
