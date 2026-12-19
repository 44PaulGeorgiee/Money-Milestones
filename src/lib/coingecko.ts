import "server-only";

import { buildSimplePriceUrl, parseSimplePrice } from "./crypto-prices";
import { cleanKey } from "./env";

const DEMO_BASE = "https://api.coingecko.com/api/v3";

/** Server-only CoinGecko Demo API key (`CG-…`), or null when not configured. */
export function coingeckoKey(): string | null {
  return cleanKey(process.env.COINGECKO_API_KEY);
}

export class CryptoPriceError extends Error {}

/**
 * Current USD prices for crypto tickers (BTC, ETH, …) from CoinGecko.
 * Throws CryptoPriceError with a user-readable message on failure; the key
 * is sent only as a request header and never leaves the server.
 */
export async function fetchCryptoPricesUsd(tickers: string[]) {
  const key = coingeckoKey();
  if (!key) throw new CryptoPriceError("Live crypto prices are not set up (COINGECKO_API_KEY is missing).");
  if (!tickers.length) return { prices: {}, missing: [] as string[] };

  let res: Response;
  try {
    res = await fetch(buildSimplePriceUrl(DEMO_BASE, tickers), {
      headers: { accept: "application/json", "x-cg-demo-api-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new CryptoPriceError("Couldn't reach CoinGecko. Check your connection and try again.");
  }
  if (res.status === 429) throw new CryptoPriceError("CoinGecko rate limit reached. Try again in a minute.");
  if (res.status === 401 || res.status === 403) {
    throw new CryptoPriceError("CoinGecko rejected the API key. Check COINGECKO_API_KEY.");
  }
  if (!res.ok) throw new CryptoPriceError(`CoinGecko returned an error (${res.status}). Try again later.`);
  return parseSimplePrice(await res.json(), tickers);
}
