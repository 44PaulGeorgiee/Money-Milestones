/**
 * Pure helpers for the display-currency preference. Amounts are stored and
 * calculated in PHP; these convert them for display only, using the user's
 * config_currencies rates (pesos per 1 unit). No imports: unit-tested in
 * display-currency.test.ts.
 */

export const BASE_CURRENCY = "PHP";

/** Rates older than this are refreshed from the FX API in the background. */
export const FX_STALE_HOURS = 12;

export type DisplayCurrency = {
  code: string;
  /** Pesos per 1 unit of `code` (1 for PHP). */
  rate: number;
  /** When the rate was last updated (null for PHP). */
  updatedAt: string | null;
};

/**
 * The currency to show amounts in. Falls back to PHP when the preference is
 * unset, the currency was removed from Settings, or its rate is unusable, so a
 * bad rate can never turn amounts into 0, Infinity or NaN.
 */
export function resolveDisplayCurrency(
  preferred: string | null | undefined,
  currencies: { code: string; fx_rate_to_php: number; updated_at?: string | null }[],
): DisplayCurrency {
  const code = (preferred ?? BASE_CURRENCY).trim().toUpperCase();
  if (code !== BASE_CURRENCY) {
    const c = currencies.find((x) => x.code === code);
    const rate = Number(c?.fx_rate_to_php);
    if (c && Number.isFinite(rate) && rate > 0) return { code, rate, updatedAt: c.updated_at ?? null };
  }
  return { code: BASE_CURRENCY, rate: 1, updatedAt: null };
}

/** A peso amount in the display currency. */
export function fromPhp(amountPhp: number | null | undefined, display: DisplayCurrency): number {
  return Number(amountPhp ?? 0) / display.rate;
}

/**
 * A per-unit price in the display currency. Shown unchanged when it is already
 * in that currency (a USD price stays the exact USD quote); otherwise converted
 * through pesos with the rate the holding is valued at.
 */
export function unitPriceIn(
  price: number,
  quoteCurrency: string,
  holdingRateToPhp: number,
  display: DisplayCurrency,
): number {
  if (quoteCurrency === display.code) return Number(price);
  return (Number(price) * Number(holdingRateToPhp)) / display.rate;
}

/** True when a non-PHP display rate is missing, invalid or older than `hours`. */
export function isFxStale(display: DisplayCurrency, now: number = Date.now(), hours = FX_STALE_HOURS): boolean {
  if (display.code === BASE_CURRENCY) return false;
  const t = display.updatedAt ? Date.parse(display.updatedAt) : NaN;
  return !Number.isFinite(t) || now - t > hours * 3_600_000;
}
