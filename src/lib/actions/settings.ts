"use server";

import { redirect } from "next/navigation";
import { requireUser } from "../data";
import { createAdminClient } from "../supabase/admin";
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
 * quoted per 1 PHP, so fx_rate_to_php = 1 / rate.
 */
export async function fetchLatestRates(): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const key = process.env.FX_API_KEY;
    const url = key
      ? `https://v6.exchangerate-api.com/v6/${encodeURIComponent(key)}/latest/PHP`
      : "https://open.er-api.com/v6/latest/PHP";
    let rates: Record<string, number>;
    try {
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!res.ok) return fail(`Rate service returned ${res.status}. Edit rates manually instead.`);
      const body = (await res.json()) as { rates?: Record<string, number>; conversion_rates?: Record<string, number> };
      rates = body.conversion_rates ?? body.rates ?? {};
    } catch {
      return fail("Could not reach the rate service. You can still edit rates manually.");
    }
    const { data: currencies, error } = await supabase.from("config_currencies").select("code").neq("code", "PHP");
    if (error) return fail(dbError(error));
    const updated: string[] = [];
    for (const { code } of currencies ?? []) {
      const perPhp = rates[code];
      if (!perPhp || perPhp <= 0) continue;
      const toPhp = Math.round((1 / perPhp) * 1_000_000) / 1_000_000;
      const { error: upErr } = await supabase.from("config_currencies").update({ fx_rate_to_php: toPhp }).eq("code", code);
      if (!upErr) updated.push(code);
    }
    refreshApp();
    return updated.length ? ok(`Updated ${updated.join(", ")}`) : fail("No matching rates were returned.");
  });
}

/**
 * Chooses the currency the Investments page shows amounts in (stored on the
 * profile, default PHP). Must be one of the user's currencies. Switching to a
 * foreign currency also pulls the latest rates so the conversion is current.
 */
export async function updateDisplayCurrency(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const code = (str(fd, "display_currency", { required: true, label: "Currency" }) ?? "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new FieldError("Choose a currency");
    const { data: cur, error: curErr } = await supabase
      .from("config_currencies")
      .select("code")
      .eq("code", code)
      .maybeSingle();
    if (curErr) return fail(dbError(curErr));
    if (!cur) throw new FieldError(`Add ${code} under Currencies first`);

    const { error } = await supabase.from("profiles").update({ display_currency: code }).eq("id", userId);
    if (error) {
      // PGRST204: the column isn't there yet (migration 20261222000100 not run).
      if (error.code === "PGRST204" || /display_currency/.test(error.message)) {
        return fail("The database isn't updated for this yet. Run the display-currency migration in Supabase first.");
      }
      return fail(dbError(error));
    }
    if (code !== "PHP") await fetchLatestRates(); // best effort: manual rates still work if offline
    refreshApp();
    return ok(code === "PHP" ? "Showing investments in pesos" : `Showing investments in ${code}`);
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
    const result = id
      ? await supabase.from("categories").update(row).eq("id", id)
      : await supabase.from("categories").insert(row);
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

/** Deletes every row the user owns but keeps the login. */
export async function resetMyData(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    if (str(fd, "confirm") !== "RESET") throw new FieldError('Type RESET to confirm');
    const { supabase, userId } = await requireUser();
    // Children first; RLS limits every delete to the caller's rows.
    for (const table of ["transactions", "budgets", "recurring_items", "savings_goals", "debts_receivables", "investments"] as const) {
      const { error } = await supabase.from(table).delete().eq("user_id", userId);
      if (error) return fail(`Could not clear ${table}: ${dbError(error)}`);
    }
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
    const { supabase, userId } = await requireUser();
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
