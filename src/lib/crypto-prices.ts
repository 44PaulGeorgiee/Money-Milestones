/**
 * Pure helpers for live crypto prices (CoinGecko `/simple/price`).
 * No imports: unit-tested in crypto-prices.test.ts. The network call lives in
 * lib/coingecko.ts (server-only, holds the API key).
 */

/** Holdings older than this are re-priced automatically when a page loads. */
export const CRYPTO_STALE_MINUTES = 15;

export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com/en/api";

/** Unique, lower-cased CoinGecko symbols for the given tickers (e.g. "BTC" → "btc"). */
export function toSymbols(tickers: string[]): string[] {
  return [...new Set(tickers.map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z0-9.-]{1,15}$/.test(t)))];
}

export function buildSimplePriceUrl(base: string, tickers: string[]): string {
  const params = new URLSearchParams({
    vs_currencies: "usd",
    symbols: toSymbols(tickers).join(","),
    include_last_updated_at: "true",
  });
  return `${base.replace(/\/+$/, "")}/simple/price?${params}`;
}

/**
 * Reads `{ btc: { usd: 46967 }, … }` into USD prices keyed by the original
 * (upper-case) ticker. Tickers with no usable price are listed in `missing`:
 * a holding is never re-priced to 0 or to a non-number.
 */
export function parseSimplePrice(
  json: unknown,
  tickers: string[],
): { prices: Record<string, number>; missing: string[] } {
  const body = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const prices: Record<string, number> = {};
  const missing: string[] = [];
  for (const ticker of new Set(tickers.map((t) => t.trim().toUpperCase()))) {
    const entry = body[ticker.toLowerCase()];
    const usd = entry && typeof entry === "object" ? (entry as Record<string, unknown>).usd : undefined;
    if (typeof usd === "number" && Number.isFinite(usd) && usd > 0) prices[ticker] = usd;
    else missing.push(ticker);
  }
  return { prices, missing };
}

/** True when a price timestamp is missing, invalid or older than `minutes`. */
export function isPriceStale(updatedAt: string | null | undefined, now: number, minutes = CRYPTO_STALE_MINUTES): boolean {
  const t = updatedAt ? Date.parse(updatedAt) : NaN;
  return !Number.isFinite(t) || now - t > minutes * 60_000;
}

/** True if any Crypto holding's price is stale. `now` defaults to the request time. */
export function hasStaleCrypto(
  holdings: { asset_type: string; price_updated_at: string | null }[],
  now: number = Date.now(),
): boolean {
  return holdings.some((h) => h.asset_type === "Crypto" && isPriceStale(h.price_updated_at, now));
}
