import "server-only";

import { getRefData, requireUser } from "./data";
import { revalueHoldings } from "./display";
import { computeKpis, rateMap } from "./finance";
import { linkGoalsToWallets } from "./goal-wallets";
import { fetchAll } from "./supabase/fetch-all";
import type { ReviewTx } from "./year-review";

/** Paid-and-planned transactions from Jan 1 of `fromYear` to Dec 31 of `toYear` (paged past the 1000-row cap). */
export async function yearTransactions(fromYear: number, toYear: number): Promise<ReviewTx[]> {
  const { supabase } = await requireUser();
  const res = await fetchAll((a, b) =>
    supabase
      .from("transactions")
      .select("id, tx_date, tx_type, status, amount_php, category_id, description")
      .gte("tx_date", `${fromYear}-01-01`)
      .lte("tx_date", `${toYear}-12-31`)
      .order("id")
      .range(a, b),
  );
  if (res.error) throw new Error(`Failed to load transactions: ${res.error.message}`);
  return res.data;
}

/** First year with a transaction (null when there are none). */
export async function firstYear(): Promise<number | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("transactions").select("tx_date").order("tx_date").limit(1).maybeSingle();
  return data ? Number(data.tx_date.slice(0, 4)) : null;
}

/** Net worth today, the same way the dashboard computes it. */
export async function currentPosition() {
  const { supabase } = await requireUser();
  const ref = await getRefData();
  const [holdingsRes, debtsRes, goalsRes] = await Promise.all([
    supabase.from("investment_holdings").select("quantity, current_price_usd, avg_buy_price_usd, cost_basis_php, fx_rate_usd_to_php, quote_currency, market_value_php, gain_loss_php, asset_type, price_updated_at"),
    supabase.from("debts_receivables").select("direction, remaining_balance, currency_code").eq("status", "Open"),
    supabase.from("savings_goal_progress").select("id, account_id, status, current_saved, target_amount, target_date, months_left, created_at, required_monthly"),
  ]);
  for (const r of [holdingsRes, debtsRes, goalsRes]) if (r.error) throw new Error(r.error.message);
  const holdings = revalueHoldings(holdingsRes.data ?? [], Number(ref.currencies.find((c) => c.code === "USD")?.fx_rate_to_php) || null);
  const goals = linkGoalsToWallets(goalsRes.data ?? [], new Map(ref.accounts.map((a) => [a.id, Number(a.balance_php)])));
  const kpis = computeKpis({ balances: ref.accounts, holdings, debts: debtsRes.data ?? [], goals, monthTransactions: [], rates: rateMap(ref.currencies) });
  return { kpis, investmentGain: holdings.reduce((s, h) => s + Number(h.gain_loss_php), 0) };
}
