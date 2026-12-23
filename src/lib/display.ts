import { formatMoney, round2 } from "./format.ts";

/**
 * Display currency ("Show values as"). Everything is stored and calculated in
 * pesos; this only converts a peso amount for display, at today's rate from
 * config_currencies. Pure and tested; the cookie lives in lib/data.ts.
 */
export const DISPLAY_COOKIE = "tarsi_display_currency";

export type Display = {
  /** Currency values are shown in. */
  code: string;
  /** Pesos per 1 unit of `code` (1 for PHP). */
  rate: number;
  /** Peso amount → amount in `code`. */
  convert: (php: number | null | undefined) => number;
  /** Peso amount → formatted in `code`, e.g. "$1,234.56". */
  money: (php: number | null | undefined, opts?: { compact?: boolean; signed?: boolean }) => string;
};

/** Falls back to PHP when the code is unknown or has no usable rate. */
export function makeDisplay(code: string | null | undefined, currencies: { code: string; fx_rate_to_php: number | string }[]): Display {
  const want = (code ?? "PHP").toUpperCase();
  const row = currencies.find((c) => c.code === want);
  const rate = Number(row?.fx_rate_to_php);
  const usable = want !== "PHP" && row && Number.isFinite(rate) && rate > 0;
  const c = usable ? want : "PHP";
  const r = usable ? rate : 1;
  const convert = (php: number | null | undefined) => round2(Number(php ?? 0) / r);
  return { code: c, rate: r, convert, money: (php, opts) => formatMoney(convert(php), c, opts) };
}

type HoldingRow = {
  quantity: number | string;
  current_price_usd: number | string;
  avg_buy_price_usd: number | string;
  cost_basis_php: number | string;
  fx_rate_usd_to_php: number | string;
  asset_type: string;
  quote_currency?: string | null;
};

/**
 * Values every holding at today's rate for its currency, whatever the database
 * view did (before the unified-valuation migration the view used the rate saved
 * on each holding). Cost stays what you paid in pesos. Recomputes gain, the
 * price/peso split and allocation, so pages never depend on the migration.
 */
export function revalueHoldings<T extends HoldingRow>(
  rows: T[],
  usdRate: number | null | undefined,
): (T & {
  market_value_php: number;
  gain_loss_php: number;
  gain_loss_pct: number | null;
  allocation_pct: number;
  fx_rate_current: number;
  price_gain_php: number;
  fx_gain_php: number;
})[] {
  const valued = rows.map((h) => {
    const isPhp = h.asset_type === "PH Stock" || h.quote_currency === "PHP";
    const costRate = isPhp ? 1 : Number(h.fx_rate_usd_to_php) || 0;
    const rateNow = isPhp ? 1 : usdRate && usdRate > 0 ? usdRate : costRate;
    const qty = Number(h.quantity) || 0;
    const price = Number(h.current_price_usd) || 0;
    const value = round2(qty * price * rateNow);
    const cost = Number(h.cost_basis_php) || 0;
    const gain = round2(value - cost);
    // Same split as the database view: price move at today's rate; the rest is the peso's move.
    const priceGain = round2(qty * (price - (Number(h.avg_buy_price_usd) || 0)) * rateNow);
    return {
      ...h,
      market_value_php: value,
      gain_loss_php: gain,
      gain_loss_pct: cost > 0 ? round2((gain / cost) * 100) : null,
      fx_rate_current: rateNow,
      price_gain_php: priceGain,
      fx_gain_php: round2(gain - priceGain),
      allocation_pct: 0,
    };
  });
  const total = valued.reduce((s, h) => s + Math.max(h.market_value_php, 0), 0);
  for (const h of valued) h.allocation_pct = total > 0 ? round2((Math.max(h.market_value_php, 0) / total) * 100) : 0;
  return valued.sort((a, b) => b.market_value_php - a.market_value_php);
}
