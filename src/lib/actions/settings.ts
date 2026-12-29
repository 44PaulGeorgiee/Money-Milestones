"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "../data";
import { isBudgetGroup } from "../budget-groups";
import { DISPLAY_COOKIE } from "../display";
import { ratesNeedRefresh } from "../net-worth";
import { createAdminClient } from "../supabase/admin";
import { fxApiKey } from "../env";
import { LIMITS, retryMessage, takeRateLimit } from "../rate-limit";
import { confirmIdentity } from "../reauth";
import {
  type ActionResult,
  dbError,
  fail,
  FieldError,
  num,
  ok,
  oneOf,
  refreshApp,
  run,
  str,
  uuid,
} from "./helpers";

// ---- currencies -------------------------------------------------------------

const DISPLAY_COOKIE_OPTS = { path: "/", maxAge: 60 * 60 * 24 * 400, sameSite: "lax", httpOnly: true } as const;

/** "Show values as": a display preference only; nothing stored in pesos changes. */
export async function setDisplayCurrency(code: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const want = String(code ?? "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(want)) return fail("Pick a currency");
    if (want !== "PHP") {
      const { data } = await supabase.from("config_currencies").select("code").eq("code", want).maybeSingle();
      if (!data) return fail(`Add ${want} first`);
      // Show it at a current rate straight away.
      await fetchLatestRates(true).catch(() => null);
    }
    const store = await cookies();
    store.set(DISPLAY_COOKIE, want, DISPLAY_COOKIE_OPTS);
    refreshApp();
    return ok(want === "PHP" ? "Showing values in pesos" : `Showing values in ${want}`);
  });
}

export async function saveCurrency(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const code = (str(fd, "code", { required: true, label: "Code" }) ?? "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new FieldError("Use a 3-letter ISO code, e.g. USD");
    if (code === "PHP") return fail("PHP is the base currency and is always 1.00");
    const { error } = await supabase.from("config_currencies").upsert(
      {
        user_id: userId,
        code,
        name: str(fd, "name", { required: true, max: 60, label: "Name" })!,
        symbol: str(fd, "symbol", { max: 5 }) ?? "",
        fx_rate_to_php: num(fd, "fx_rate_to_php", { required: true, positive: true, label: "Rate", decimals: 6 })!,
      },
      { onConflict: "user_id,code" },
    );
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(`${code} saved`);
  });
}

export async function deleteCurrency(code: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    if (code === "PHP") return fail("PHP cannot be removed");
    const { error } = await supabase.from("config_currencies").delete().eq("code", code);
    if (error) {
      if (error.code === "23503") return fail(`${code} is used by accounts or transactions.`);
      return fail(dbError(error));
    }
    refreshApp();
    return ok(`${code} removed`);
  });
}

/**
 * Pulls latest rates for every configured currency. Uses exchangerate-api.com
 * when FX_API_KEY is set, else the free open.er-api.com endpoint. Rates are
 * quoted per 1 PHP, so fx_rate_to_php = 1 / rate. Each rate is stamped with the
 * provider's own update time (rate_as_of) and source 'api'.
 *
 * With `onlyIfStale` (background refresh on page load) it does nothing unless
 * a rate is FX_AUTO_REFRESH_HOURS old, and stays quiet unless a rate changed.
 */
/** Latest rates from the provider: units of each currency per 1 PHP, plus the provider's publish time. */
async function providerRates(): Promise<{ rates: Record<string, number>; asOf: string } | { error: string }> {
  const key = fxApiKey();
  const url = key
    ? `https://v6.exchangerate-api.com/v6/${encodeURIComponent(key)}/latest/PHP`
    : "https://open.er-api.com/v6/latest/PHP";
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { error: `Rate service returned ${res.status}. Edit rates manually instead.` };
    const body = (await res.json()) as {
      rates?: Record<string, number>;
      conversion_rates?: Record<string, number>;
      time_last_update_unix?: number;
    };
    // The provider's publish time is the honest "as of"; fall back to now.
    const t = Number(body.time_last_update_unix) * 1000;
    const asOf = new Date(Number.isFinite(t) && t > 0 && t <= Date.now() + 60_000 ? t : Date.now()).toISOString();
    return { rates: body.conversion_rates ?? body.rates ?? {}, asOf };
  } catch {
    return { error: "Could not reach the rate service. You can still edit rates manually." };
  }
}

/**
 * Adds a currency by code alone: name and symbol come from Intl, the rate from
 * the provider. Then shows values in it ("Show values as").
 */
export async function addCurrency(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const code = (str(fd, "code", { required: true, label: "Currency" }) ?? "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new FieldError("Use a 3-letter code, e.g. HKD");
    if (code === "PHP") return fail("PHP is already the base currency");
    const wait = await takeRateLimit(supabase, LIMITS.fxManual);
    if (wait) return fail(retryMessage(wait));
    const got = await providerRates();
    if ("error" in got) return fail(got.error);
    const perPhp = got.rates[code];
    if (!perPhp || !Number.isFinite(perPhp) || perPhp <= 0) return fail(`No exchange rate found for ${code}. Check the code.`);
    let name = code;
    let symbol = "";
    try {
      name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code;
      symbol =
        new Intl.NumberFormat("en-PH", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value ?? "";
    } catch {
      // Unknown to Intl: keep the code as its name.
    }
    const { error } = await supabase.from("config_currencies").upsert(
      {
        user_id: userId,
        code,
        name: name.slice(0, 60),
        symbol: symbol.slice(0, 5),
        fx_rate_to_php: Math.round((1 / perPhp) * 1_000_000) / 1_000_000,
      },
      { onConflict: "user_id,code" },
    );
    if (error) return fail(dbError(error));
    // Stamp it as auto-updated (ignored before the unified-valuation migration).
    await supabase.from("config_currencies").update({ rate_as_of: got.asOf, rate_source: "api" }).eq("code", code);
    const store = await cookies();
    store.set(DISPLAY_COOKIE, code, DISPLAY_COOKIE_OPTS);
    refreshApp();
    return ok(`${code} added. Showing values in ${code}`);
  });
}

export async function fetchLatestRates(onlyIfStale = false): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    // Before the unified-valuation migration there is no rate_as_of / rate_source:
    // fall back to updated_at so rates still refresh automatically.
    let stamped = true;
    let res = await supabase.from("config_currencies").select("code, fx_rate_to_php, rate_as_of").neq("code", "PHP");
    if (res.error && (res.error.code === "42703" || /rate_as_of/.test(res.error.message))) {
      stamped = false;
      const legacy = await supabase.from("config_currencies").select("code, fx_rate_to_php, updated_at").neq("code", "PHP");
      res = {
        ...legacy,
        data: legacy.data?.map((c) => ({ code: c.code, fx_rate_to_php: c.fx_rate_to_php, rate_as_of: c.updated_at })) ?? null,
      } as typeof res;
    }
    const { data: currencies, error } = res;
    if (error) return fail(dbError(error));
    if (!currencies?.length) return ok(onlyIfStale ? undefined : "Only PHP is set up: nothing to update");
    if (onlyIfStale && !ratesNeedRefresh(currencies, currencies.map((c) => c.code), Date.now())) return ok();
    // The provider publishes once a day, so a rate can stay "old" after a refresh: the auto
    // refresh is capped at one call an hour, and "Update now" at a few per 10 minutes.
    const wait = await takeRateLimit(supabase, onlyIfStale ? LIMITS.fxAuto : LIMITS.fxManual);
    if (wait) return onlyIfStale ? ok() : fail(retryMessage(wait));

    const got = await providerRates();
    if ("error" in got) return fail(got.error);
    const { rates, asOf } = got;

    const updated: string[] = [];
    for (const { code, fx_rate_to_php, rate_as_of } of currencies) {
      const perPhp = rates[code];
      if (!perPhp || !Number.isFinite(perPhp) || perPhp <= 0) continue;
      const toPhp = Math.round((1 / perPhp) * 1_000_000) / 1_000_000;
      // Same rate and not newer: nothing to write.
      if (stamped && toPhp === Number(fx_rate_to_php) && Date.parse(asOf) <= Date.parse(rate_as_of)) continue;
      const { error: upErr } = await supabase
        .from("config_currencies")
        .update(stamped ? { fx_rate_to_php: toPhp, rate_as_of: asOf, rate_source: "api" } : { fx_rate_to_php: toPhp })
        .eq("code", code);
      if (!upErr) updated.push(code);
    }
    if (updated.length) refreshApp();
    if (onlyIfStale) return updated.length ? ok(`Updated ${updated.join(", ")} rates`) : ok();
    return updated.length ? ok(`Updated ${updated.join(", ")}`) : ok("Rates are already up to date");
  });
}

// ---- categories -------------------------------------------------------------

export async function saveCategory(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const row = {
      name: str(fd, "name", { required: true, max: 60, label: "Name" })!,
      kind: oneOf(fd, "kind", ["expense", "income"] as const),
      icon: str(fd, "icon", { max: 8 }),
    };
    // Only sent once the budget-groups migration exists in the form's data; empty = automatic.
    const group = str(fd, "budget_group");
    if (group && row.kind === "expense" && isBudgetGroup(group)) Object.assign(row, { budget_group: group });
    const write = (r: typeof row) =>
      id ? supabase.from("categories").update(r).eq("id", id) : supabase.from("categories").insert(r);
    let result = await write(row);
    // Database without the budget-groups migration: save everything else.
    if (result.error && "budget_group" in row && /budget_group/.test(result.error.message)) {
      const { budget_group: _skip, ...rest } = row as typeof row & { budget_group?: string };
      void _skip;
      result = await write(rest);
    }
    if (result.error) return fail(dbError(result.error));
    refreshApp();
    return ok(id ? "Category updated" : "Category added");
  });
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    // Transactions keep their amounts; their category becomes empty (ON DELETE SET NULL).
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Category deleted");
  });
}

export async function saveSubcategory(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("subcategories").insert({
      category_id: uuid(fd, "category_id", { required: true, label: "Category" })!,
      name: str(fd, "name", { required: true, max: 60, label: "Name" })!,
    });
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Subcategory added");
  });
}

export async function deleteSubcategory(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("subcategories").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Subcategory deleted");
  });
}

// ---- profile & account controls --------------------------------------------

export async function updateProfile(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const timezone = str(fd, "timezone") ?? "Asia/Manila";
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      throw new FieldError("Unknown timezone");
    }
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: str(fd, "display_name", { max: 60 }), timezone })
      .eq("id", userId);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Profile saved");
  });
}

/** The password typed to confirm Reset / Delete (not trimmed: spaces can be part of a password). */
function passwordField(fd: FormData): string | null {
  const v = fd.get("password");
  return typeof v === "string" && v.length > 0 && v.length <= 200 ? v : null;
}

/** Deletes every row the user owns but keeps the login. */
export async function resetMyData(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    if (str(fd, "confirm") !== "RESET") throw new FieldError('Type RESET to confirm');
    const { supabase, userId, email } = await requireUser();
    const denied = await confirmIdentity(supabase, { userId, email }, passwordField(fd));
    if (denied) return fail(denied);
    // Children first; RLS limits every delete to the caller's rows.
    for (const table of ["transactions", "budgets", "recurring_items", "savings_goals", "debts_receivables", "investments"] as const) {
      const { error } = await supabase.from(table).delete().eq("user_id", userId);
      if (error) return fail(`Could not clear ${table}: ${dbError(error)}`);
    }
    // Archive snapshots (skipped if the table doesn't exist yet).
    const snaps = await supabase.from("year_snapshots").delete().eq("user_id", userId);
    if (snaps.error && snaps.error.code !== "42P01" && snaps.error.code !== "PGRST205") return fail(`Could not clear year_snapshots: ${dbError(snaps.error)}`);
    const { error: accErr } = await supabase.from("accounts").delete().eq("user_id", userId);
    if (accErr) return fail(dbError(accErr));
    const { error: catErr } = await supabase.from("categories").delete().eq("user_id", userId);
    if (catErr) return fail(dbError(catErr));
    const { data: files } = await supabase.storage.from("receipts").list(userId, { limit: 1000 });
    if (files?.length) await supabase.storage.from("receipts").remove(files.map((f) => `${userId}/${f.name}`));
    await supabase.rpc("ensure_my_profile"); // re-seed Cash wallet + default categories
    refreshApp();
    return ok("All data cleared. Defaults restored.");
  });
}

/** Permanently deletes the auth user; every table cascades from auth.users. */
export async function deleteMyAccount(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const result = await run(async () => {
    if (str(fd, "confirm") !== "DELETE") throw new FieldError("Type DELETE to confirm");
    const { supabase, userId, email } = await requireUser();
    const denied = await confirmIdentity(supabase, { userId, email }, passwordField(fd));
    if (denied) return fail(denied);
    // Check the server can delete the account BEFORE removing anything, so a
    // missing secret key never leaves an account without its receipts.
    let admin;
    try {
      admin = createAdminClient();
    } catch {
      return fail("Account deletion is not configured on this server (SUPABASE_SECRET_KEY is missing). Nothing was deleted.");
    }
    const { data: files } = await supabase.storage.from("receipts").list(userId, { limit: 1000 });
    if (files?.length) await supabase.storage.from("receipts").remove(files.map((f) => `${userId}/${f.name}`));
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return fail(error.message);
    await supabase.auth.signOut();
    return ok();
  });
  if (result.ok) redirect("/login?deleted=1");
  return result;
}

export async function signOut(): Promise<void> {
  const { supabase } = await requireUser();
  await supabase.auth.signOut();
  redirect("/login");
}
