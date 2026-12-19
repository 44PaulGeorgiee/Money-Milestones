"use server";

import { ASSET_TYPES } from "../constants";
import { requireUser } from "../data";
import type { AssetType } from "../database.types";
import { todayISO } from "../dates";
import {
  type ActionResult,
  bool,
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

async function usdRate(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]) {
  const { data } = await supabase.from("config_currencies").select("fx_rate_to_php").eq("code", "USD").maybeSingle();
  return data ? Number(data.fx_rate_to_php) : null;
}

export async function saveInvestment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const ticker = (str(fd, "ticker", { required: true, max: 15, label: "Ticker" }) ?? "").toUpperCase();
    if (!/^[A-Z0-9.-]{1,15}$/.test(ticker)) throw new FieldError("Ticker may only contain letters, digits, . and -");
    const fx = num(fd, "fx_rate_usd_to_php", { positive: true, label: "USD→PHP rate" }) ?? (await usdRate(supabase));
    if (!fx) throw new FieldError("Set a USD rate in Settings → Currencies or enter one here");
    const quantity = num(fd, "quantity", { required: true, min: 0, label: "Quantity" })!;
    const avg = num(fd, "avg_buy_price_usd", { required: true, min: 0, label: "Average buy price" })!;

    const row = {
      ticker,
      name: str(fd, "name", { max: 100 }),
      asset_type: oneOf<AssetType>(fd, "asset_type", ASSET_TYPES),
      account_id: uuid(fd, "account_id"),
      quantity,
      avg_buy_price_usd: avg,
      current_price_usd: num(fd, "current_price_usd", { min: 0, label: "Current price" }) ?? avg,
      fx_rate_usd_to_php: fx,
      notes: str(fd, "notes", { max: 1000 }),
      price_updated_at: new Date().toISOString(),
    };

    if (id) {
      const { error } = await supabase.from("investments").update(row).eq("id", id);
      if (error) return fail(dbError(error));
      refreshApp();
      return ok("Holding updated");
    }

    const { data, error } = await supabase.from("investments").insert(row).select("id").single();
    if (error) {
      if (error.code === "23505") return fail(`You already hold ${ticker}. Edit that holding instead.`);
      return fail(dbError(error));
    }

    // Optional: record the cash outflow as an "Investment Buy" transaction (in USD).
    if (bool(fd, "log_buy")) {
      const fundingAccount = uuid(fd, "funding_account_id", { label: "Funding account" });
      if (!fundingAccount) throw new FieldError("Choose the account used to buy");
      const { error: txError } = await supabase.from("transactions").insert({
        tx_date: todayISO(),
        tx_type: "Investment Buy",
        description: `Bought ${ticker}`,
        account_id: fundingAccount,
        amount: Math.round(quantity * avg * 100) / 100,
        currency_code: "USD",
        fx_rate_used: fx,
        status: "Paid",
        investment_id: data.id,
      });
      if (txError) return fail(`Holding saved, but the Investment Buy transaction failed: ${dbError(txError)}`);
    }
    refreshApp();
    return ok("Holding added");
  });
}

export async function updatePrice(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase
      .from("investments")
      .update({
        current_price_usd: num(fd, "current_price_usd", { required: true, min: 0, label: "Price" })!,
        price_updated_at: new Date().toISOString(),
      })
      .eq("id", uuid(fd, "id", { required: true })!);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Price updated");
  });
}

/** Re-values every holding at the current USD rate from Settings. */
export async function applyUsdRateToHoldings(): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const fx = await usdRate(supabase);
    if (!fx) return fail("Add USD in Settings → Currencies first");
    const { error } = await supabase.from("investments").update({ fx_rate_usd_to_php: fx }).eq("user_id", userId);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(`Re-valued at ₱${fx.toFixed(2)} / USD`);
  });
}

export async function deleteInvestment(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("investments").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Holding removed");
  });
}
