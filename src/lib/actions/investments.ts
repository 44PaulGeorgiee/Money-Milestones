"use server";

import { CryptoPriceError, fetchCryptoPricesUsd } from "../coingecko";
import { ASSET_TYPES } from "../constants";
import { isPriceStale } from "../crypto-prices";
import { requireUser } from "../data";
import type { AssetType } from "../database.types";
import { todayISO } from "../dates";
import { needsPseUpdate, PSE_QUOTES_TABLE, type PseQuote, toPseQuote } from "../pse-quotes";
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

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];

/**
 * Latest usable quote per ticker from the shared PSE quotes table (one small
 * query per ticker, newest quote_date first). Symbols match case-insensitively.
 */
async function latestPseQuotes(supabase: Db, tickers: string[]) {
  const unique = [...new Set(tickers.map((t) => t.toUpperCase()))];
  const results = await Promise.all(
    unique.map((t) =>
      supabase
        .from(PSE_QUOTES_TABLE)
        .select("symbol, quote_date, close_value, currency")
        .ilike("symbol", t)
        .order("quote_date", { ascending: false })
        .order("fetched_at", { ascending: false, nullsFirst: false })
        .limit(1),
    ),
  );
  const quotes: Record<string, PseQuote> = {};
  const missing: string[] = [];
  for (const [i, r] of results.entries()) {
    if (r.error) {
      // PGRST205: the table isn't in this Supabase project (migration not run here).
      throw new FieldError(
        r.error.code === "PGRST205"
          ? "The PSE quotes table (market_quotes_PSEI) isn't in this app's Supabase project yet. Run the PSE migration there and add your quotes."
          : `Could not read PSE quotes: ${dbError(r.error)}`,
      );
    }
    const q = toPseQuote(r.data?.[0]);
    if (q) quotes[unique[i]] = q;
    else missing.push(unique[i]);
  }
  return { quotes, missing };
}

/** The database hasn't had the PH stock migration yet (20261221000100_psei_quotes.sql). */
function phStockNotEnabled(error: { message?: string }) {
  return /investments_asset_type_check/.test(error.message ?? "")
    ? "PH stocks aren't enabled in the database yet. Run the PSE migration in Supabase first."
    : null;
}

export async function saveInvestment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const ticker = (str(fd, "ticker", { required: true, max: 15, label: "Ticker" }) ?? "").toUpperCase();
    if (!/^[A-Z0-9.-]{1,15}$/.test(ticker)) throw new FieldError("Ticker may only contain letters, digits, . and -");
    const assetType = oneOf<AssetType>(fd, "asset_type", ASSET_TYPES);
    const isPhStock = assetType === "PH Stock";
    // PH stocks are priced in pesos: the rate is always 1 (enforced by the database too).
    const fx = isPhStock
      ? 1
      : (num(fd, "fx_rate_usd_to_php", { positive: true, label: "USD→PHP rate", decimals: 6 }) ?? (await usdRate(supabase)));
    if (!fx) throw new FieldError("Set a USD rate in Settings → Currencies or enter one here");
    const quantity = num(fd, "quantity", { required: true, min: 0, label: "Quantity", decimals: 8 })!;
    const avg = num(fd, "avg_buy_price_usd", { required: true, min: 0, label: "Average buy price", decimals: 6 })!;

    // Crypto with no price typed in: use the live CoinGecko price when available.
    let currentPrice = num(fd, "current_price_usd", { min: 0, label: "Current price", decimals: 6 });
    let priceAsOf = new Date().toISOString();
    // PH stock with no price typed in: use the latest close from the PSE quotes table.
    if (currentPrice === null && isPhStock) {
      // Quotes unavailable must not block saving: fall back to the buy price below.
      const q = (await latestPseQuotes(supabase, [ticker]).catch(() => null))?.quotes[ticker];
      if (q) {
        currentPrice = q.price;
        priceAsOf = q.asOf;
      }
    }
    if (currentPrice === null && assetType === "Crypto") {
      try {
        currentPrice = (await fetchCryptoPricesUsd([ticker])).prices[ticker] ?? null;
      } catch {
        currentPrice = null; // offline / no key: fall back to the buy price below
      }
    }

    const row = {
      ticker,
      name: str(fd, "name", { max: 100 }),
      asset_type: assetType,
      account_id: uuid(fd, "account_id"),
      quantity,
      avg_buy_price_usd: avg,
      current_price_usd: currentPrice ?? avg,
      fx_rate_usd_to_php: fx,
      notes: str(fd, "notes", { max: 1000 }),
      price_updated_at: priceAsOf,
    };

    if (id) {
      const { error } = await supabase.from("investments").update(row).eq("id", id);
      if (error) return fail(phStockNotEnabled(error) ?? dbError(error));
      refreshApp();
      return ok("Holding updated");
    }

    const { data, error } = await supabase.from("investments").insert(row).select("id").single();
    if (error) {
      if (error.code === "23505") return fail(`You already hold ${ticker}. Edit that holding instead.`);
      return fail(phStockNotEnabled(error) ?? dbError(error));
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
        currency_code: isPhStock ? "PHP" : "USD",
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
        current_price_usd: num(fd, "current_price_usd", { required: true, min: 0, label: "Price", decimals: 6 })!,
        price_updated_at: new Date().toISOString(),
      })
      .eq("id", uuid(fd, "id", { required: true })!);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Price updated");
  });
}

/**
 * Re-prices the user's Crypto holdings from CoinGecko. With `onlyIfStale`
 * (automatic refresh on page load) it does nothing unless a price is older than
 * 15 minutes, which keeps well inside the Demo plan's call limits.
 */
export async function refreshCryptoPrices(onlyIfStale = false): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { data: holdings, error } = await supabase
      .from("investments")
      .select("id, ticker, price_updated_at")
      .eq("asset_type", "Crypto");
    if (error) return fail(dbError(error));
    if (!holdings?.length) return ok(onlyIfStale ? undefined : "No crypto holdings to update");
    if (onlyIfStale && !holdings.some((h) => isPriceStale(h.price_updated_at, Date.now()))) return ok();

    let result;
    try {
      result = await fetchCryptoPricesUsd(holdings.map((h) => h.ticker));
    } catch (e) {
      if (e instanceof CryptoPriceError) return fail(e.message);
      throw e;
    }

    const now = new Date().toISOString();
    const updated: string[] = [];
    for (const h of holdings) {
      const price = result.prices[h.ticker.toUpperCase()];
      if (price === undefined) continue;
      const { error: upError } = await supabase
        .from("investments")
        .update({ current_price_usd: price, price_updated_at: now })
        .eq("id", h.id);
      if (upError) return fail(dbError(upError));
      updated.push(h.ticker);
    }
    if (updated.length) refreshApp();

    const notFound = result.missing.length ? ` Not found on CoinGecko: ${result.missing.join(", ")}.` : "";
    if (!updated.length) return result.missing.length ? fail(`No prices updated.${notFound}`) : ok();
    return ok(`Updated ${updated.length} crypto price${updated.length === 1 ? "" : "s"} (${updated.join(", ")}).${notFound}`);
  });
}

/**
 * Re-prices the user's PH stocks from the shared "market_quotes_PSEI" table.
 * With `auto` (page-load refresh) it stays quiet unless a price changed, so the
 * page only re-renders when there is something new.
 */
export async function refreshPsePrices(auto = false): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { data: holdings, error } = await supabase
      .from("investments")
      .select("id, ticker, current_price_usd, price_updated_at")
      .eq("asset_type", "PH Stock");
    if (error) return fail(dbError(error));
    if (!holdings?.length) return ok(auto ? undefined : "No PH stock holdings to update");

    const { quotes, missing } = await latestPseQuotes(supabase, holdings.map((h) => h.ticker));
    const updated: string[] = [];
    for (const h of holdings) {
      const q = quotes[h.ticker.toUpperCase()];
      if (!q || !needsPseUpdate(h, q)) continue;
      const { error: upError } = await supabase
        .from("investments")
        .update({ current_price_usd: q.price, price_updated_at: q.asOf })
        .eq("id", h.id);
      if (upError) return fail(dbError(upError));
      updated.push(h.ticker);
    }
    if (updated.length) refreshApp();

    const notFound = missing.length ? ` No quote for: ${missing.join(", ")}.` : "";
    if (updated.length) {
      return ok(`Updated ${updated.length} PH stock price${updated.length === 1 ? "" : "s"} (${updated.join(", ")}).${notFound}`);
    }
    if (auto) return ok();
    return missing.length === holdings.length ? fail(`No prices updated.${notFound}`) : ok(`PH stock prices are up to date.${notFound}`);
  });
}

/** Re-values every USD-priced holding at the current USD rate from Settings (PH stocks stay at 1). */
export async function applyUsdRateToHoldings(): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const fx = await usdRate(supabase);
    if (!fx) return fail("Add USD in Settings → Currencies first");
    const { error } = await supabase.from("investments").update({ fx_rate_usd_to_php: fx })
      .eq("user_id", userId)
      .neq("asset_type", "PH Stock");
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
