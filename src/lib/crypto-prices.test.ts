import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSimplePriceUrl, hasStaleCrypto, isPriceStale, parseSimplePrice, toSymbols } from "./crypto-prices.ts";

test("toSymbols lower-cases, de-duplicates and drops invalid tickers", () => {
  assert.deepEqual(toSymbols(["BTC", "btc", " ETH ", "", "bad ticker!", "SOL"]), ["btc", "eth", "sol"]);
});

test("buildSimplePriceUrl asks for USD prices by symbol", () => {
  const url = new URL(buildSimplePriceUrl("https://api.coingecko.com/api/v3/", ["BTC", "ETH"]));
  assert.equal(url.pathname, "/api/v3/simple/price");
  assert.equal(url.searchParams.get("symbols"), "btc,eth");
  assert.equal(url.searchParams.get("vs_currencies"), "usd");
  assert.equal(url.searchParams.get("x_cg_demo_api_key"), null, "the key is never put in the URL");
});

test("parseSimplePrice maps prices back to tickers and reports missing ones", () => {
  const json = { btc: { usd: 46967, last_updated_at: 1 }, eth: { usd: 1546.55 }, doge: { usd: 0.04959661 } };
  const { prices, missing } = parseSimplePrice(json, ["BTC", "eth", "DOGE", "NOTACOIN"]);
  assert.deepEqual(prices, { BTC: 46967, ETH: 1546.55, DOGE: 0.04959661 });
  assert.deepEqual(missing, ["NOTACOIN"]);
});

test("parseSimplePrice never returns zero, negative or non-numeric prices", () => {
  const json = { aaa: { usd: 0 }, bbb: { usd: -1 }, ccc: { usd: "12" }, ddd: null, eee: { usd: Number.NaN } };
  const { prices, missing } = parseSimplePrice(json, ["AAA", "BBB", "CCC", "DDD", "EEE"]);
  assert.deepEqual(prices, {});
  assert.deepEqual(missing, ["AAA", "BBB", "CCC", "DDD", "EEE"]);
  assert.deepEqual(parseSimplePrice(null, ["BTC"]).missing, ["BTC"]);
});

test("isPriceStale uses a 15-minute window", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(isPriceStale("2026-12-20T11:50:00Z", now), false);
  assert.equal(isPriceStale("2026-12-20T11:44:00Z", now), true);
  assert.equal(isPriceStale(null, now), true);
  assert.equal(isPriceStale("not a date", now), true);
});

test("hasStaleCrypto only considers Crypto holdings", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const old = "2026-12-19T00:00:00Z";
  const fresh = "2026-12-20T11:59:00Z";
  assert.equal(hasStaleCrypto([{ asset_type: "US Stock", price_updated_at: old }], now), false);
  assert.equal(hasStaleCrypto([{ asset_type: "Crypto", price_updated_at: fresh }], now), false);
  assert.equal(hasStaleCrypto([{ asset_type: "Crypto", price_updated_at: fresh }, { asset_type: "Crypto", price_updated_at: old }], now), true);
});
