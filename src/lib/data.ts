import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type {
  AccountBalance,
  Category,
  Currency,
  Profile,
  Subcategory,
} from "./database.types";
import { DEFAULT_TZ, todayISO } from "./dates";
import { DISPLAY_COOKIE, type Display, makeDisplay } from "./display";
import { createClient } from "./supabase/server";

export type AppSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Data Access Layer entry point. Verifies the JWT (getClaims validates the
 * signature) and returns a per-request client. Redirects to /login when signed
 * out. Deduplicated per request with React cache().
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) {
    redirect("/login");
  }
  return {
    supabase,
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
  };
});

/** Profile row; bootstraps defaults for accounts created before the migrations ran. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const { supabase, userId } = await requireUser();
  const { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (data) return data;
  await supabase.rpc("ensure_my_profile");
  const retry = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  return retry.data ?? null;
});

/** Today's date in the user's timezone (Asia/Manila by default). */
export async function getToday(): Promise<string> {
  const profile = await getProfile();
  return todayISO(profile?.timezone ?? DEFAULT_TZ);
}

export type RefData = {
  accounts: AccountBalance[];
  categories: Category[];
  subcategories: Subcategory[];
  currencies: Currency[];
};

/** Lookup data that most forms need: wallets, categories, FX table. */
export const getRefData = cache(async (): Promise<RefData> => {
  const { supabase } = await requireUser();
  await getProfile();
  const [accounts, categories, subcategories, currencies] = await Promise.all([
    supabase.from("account_balances").select("*").order("sort_order").order("name"),
    supabase.from("categories").select("*").order("kind").order("sort_order").order("name"),
    supabase.from("subcategories").select("*").order("sort_order").order("name"),
    supabase.from("config_currencies").select("*").order("is_base", { ascending: false }).order("code"),
  ]);
  const firstError = accounts.error ?? categories.error ?? subcategories.error ?? currencies.error;
  if (firstError) throw new Error(`Failed to load reference data: ${firstError.message}`);
  return {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    subcategories: subcategories.data ?? [],
    currencies: currencies.data ?? [],
  };
});

/** Throws a readable error for failed queries inside Server Components. */
export function unwrap<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`Failed to load ${what}: ${result.error.message}`);
  return (result.data ?? []) as T;
}

/**
 * "Show values as" currency for summary pages (Dashboard, Net worth,
 * Investments, Wallets). Stored in a cookie so it needs no migration; PHP by
 * default and whenever the chosen code has no rate.
 */
export const getDisplay = cache(async (): Promise<Display> => {
  const [store, ref] = await Promise.all([cookies(), getRefData()]);
  return makeDisplay(store.get(DISPLAY_COOKIE)?.value, ref.currencies);
});
