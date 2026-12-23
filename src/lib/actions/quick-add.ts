"use server";

import { ACCOUNT_TEMPLATES, ASSET_TYPES } from "../constants";
import { requireUser } from "../data";
import type { AssetType } from "../database.types";
import { applyBuy, blendCostRate, buyTotal } from "../quick-add";
import { type ActionResult, bool, date, dbError, fail, FieldError, num, ok, oneOf, refreshApp, run, str, uuid } from "./helpers";

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];

async function usdRate(supabase: Db) {
  const { data } = await supabase.from("config_currencies").select("fx_rate_to_php").eq("code", "USD").maybeSingle();
  return data ? Number(data.fx_rate_to_php) : null;
}

/** What Undo needs to put a holding back the way it was. */
export type BuyUndo = {
  txId: string;
  holdingId: string | null;
  created: boolean;
  prevQty: number;
  prevAvg: number;
  /** Cost rate before the buy (USD assets); restored by Undo. */
  prevRate?: number;
};

/**
 * Quick Add → Buy: records the cash out as an "Investment Buy" transaction and,
 * unless turned off, adds the shares to the holding (weighted average price,
 * fees included). Prices are in the asset's quote currency: PHP for PH stocks,
 * USD otherwise.
 */
export async function logBuyOrder(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const ticker = (str(fd, "ticker", { required: true, max: 15, label: "Ticker" }) ?? "").toUpperCase();
    if (!/^[A-Z0-9.-]{1,15}$/.test(ticker)) throw new FieldError("Ticker may only contain letters, digits, . and -");
    const asset = oneOf<AssetType>(fd, "asset_type", ASSET_TYPES);
    const shares = num(fd, "shares", { required: true, positive: true, decimals: 8, label: "Shares" })!;
    const price = num(fd, "price", { required: true, positive: true, decimals: 6, label: "Price" })!;
    const fees = num(fd, "fees", { min: 0, label: "Fees" }) ?? 0;
    const accountId = uuid(fd, "account_id", { required: true, label: "Account" })!;
    const txDate = date(fd, "tx_date", { required: true, label: "Date" })!;
    const updateHolding = bool(fd, "update_holding");

    const isPh = asset === "PH Stock";
    const fx = isPh ? 1 : await usdRate(supabase);
    if (!fx) throw new FieldError("Add a USD rate in Settings → Currencies first");
    const total = buyTotal(shares, price, fees);

    let undo: Omit<BuyUndo, "txId"> = { holdingId: null, created: false, prevQty: 0, prevAvg: 0 };
    if (updateHolding) {
      const { data: found, error } = await supabase
        .from("investments")
        .select("id, quantity, avg_buy_price_usd, fx_rate_usd_to_php")
        .eq("ticker", ticker)
        .eq("asset_type", asset)
        .order("created_at")
        .limit(1);
      if (error) return fail(dbError(error));
      const held = found?.[0];
      if (held) {
        const prev = { quantity: Number(held.quantity), avg: Number(held.avg_buy_price_usd), rate: Number(held.fx_rate_usd_to_php) };
        const next = applyBuy(prev, shares, price, fees);
        // The cost rate blends too, so the holding's peso cost stays what you actually paid.
        const rate = isPh ? 1 : blendCostRate(prev, shares, price, fees, fx);
        const { error: upError } = await supabase
          .from("investments")
          .update({ quantity: next.quantity, avg_buy_price_usd: next.avg, fx_rate_usd_to_php: rate })
          .eq("id", held.id);
        if (upError) return fail(dbError(upError));
        undo = { holdingId: held.id, created: false, prevQty: prev.quantity, prevAvg: prev.avg, prevRate: prev.rate };
      } else {
        const next = applyBuy(null, shares, price, fees);
        const { data: created, error: insError } = await supabase
          .from("investments")
          .insert({
            ticker,
            asset_type: asset,
            account_id: accountId,
            quantity: next.quantity,
            avg_buy_price_usd: next.avg,
            current_price_usd: price,
            fx_rate_usd_to_php: fx,
            price_updated_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (insError) {
          return fail(
            /investments_asset_type_check/.test(insError.message)
              ? "PH stocks aren't enabled in the database yet. Run the PSE migration in Supabase first."
              : dbError(insError),
          );
        }
        undo = { holdingId: created.id, created: true, prevQty: 0, prevAvg: 0 };
      }
    }

    const { data: tx, error: txError } = await supabase
      .from("transactions")
      .insert({
        tx_date: txDate,
        tx_type: "Investment Buy",
        description: `Bought ${shares} ${ticker} @ ${price}`,
        account_id: accountId,
        amount: total,
        currency_code: isPh ? "PHP" : "USD",
        fx_rate_used: fx,
        status: "Paid",
        investment_id: undo.holdingId,
        notes: str(fd, "notes", { max: 2000 }),
      })
      .select("id")
      .single();
    if (txError) {
      // Don't leave the holding changed without its cash movement.
      await revertHolding(supabase, undo);
      return fail(dbError(txError));
    }

    refreshApp();
    return ok(`Bought ${shares} ${ticker}`, { txId: tx.id, ...undo });
  });
}

async function revertHolding(supabase: Db, undo: Omit<BuyUndo, "txId">) {
  if (!undo.holdingId) return null;
  return undo.created
    ? (await supabase.from("investments").delete().eq("id", undo.holdingId)).error
    : (
        await supabase
          .from("investments")
          .update({
            quantity: undo.prevQty,
            avg_buy_price_usd: undo.prevAvg,
            ...(undo.prevRate && undo.prevRate > 0 ? { fx_rate_usd_to_php: undo.prevRate } : {}),
          })
          .eq("id", undo.holdingId)
      ).error;
}

/** Undo for a Quick Add buy: removes the transaction and puts the holding back. */
export async function undoBuyOrder(undo: BuyUndo): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("transactions").delete().eq("id", undo.txId);
    if (error) return fail(dbError(error));
    const holdingError = await revertHolding(supabase, undo);
    if (holdingError) return fail(`Transaction removed, but the holding couldn't be restored: ${dbError(holdingError)}`);
    refreshApp();
    return ok("Undone");
  });
}

/**
 * One-tap wallet setup: creates the chosen preset wallets (₱0 opening
 * balance, editable later in Wallets). Wallets you already have, by name, are
 * skipped, so tapping twice never makes duplicates.
 */
export async function addPresetWallets(labels: string[]): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const wanted = [...new Set(labels)]
      .map((l) => ACCOUNT_TEMPLATES.find((t) => t.label === l))
      .filter((t): t is (typeof ACCOUNT_TEMPLATES)[number] => Boolean(t));
    if (!wanted.length) return fail("Pick at least one wallet");

    const { data: existing, error } = await supabase.from("accounts").select("name");
    if (error) return fail(dbError(error));
    const have = new Set((existing ?? []).map((a) => a.name.trim().toLowerCase()));
    const rows = wanted
      .filter((t) => !have.has(t.label.toLowerCase()))
      .map((t) => ({
        name: t.label,
        account_type: t.type,
        institution: t.institution,
        currency_code: t.currency ?? "PHP",
        opening_balance: 0,
      }));
    if (!rows.length) return ok("You already have those wallets");

    const { data: created, error: insError } = await supabase.from("accounts").insert(rows).select("id");
    if (insError) {
      return fail(
        insError.code === "23503" ? "Add the wallet's currency (e.g. USD) in Settings → Currencies first" : dbError(insError),
      );
    }
    refreshApp();
    return ok(`Added ${rows.length} wallet${rows.length === 1 ? "" : "s"}`, { firstId: created?.[0]?.id ?? null });
  });
}
