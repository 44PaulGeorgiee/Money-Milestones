import assert from "node:assert/strict";
import { test } from "node:test";
import { makeDisplay, revalueHoldings } from "./display.ts";

const RATES = [
  { code: "PHP", fx_rate_to_php: 1 },
  { code: "USD", fx_rate_to_php: 58.5 },
  { code: "JPY", fx_rate_to_php: "0.4" },
];

test("makeDisplay converts pesos for display and falls back to PHP", () => {
  const usd = makeDisplay("usd", RATES);
  assert.equal(usd.code, "USD");
  assert.equal(usd.convert(5850), 100);
  assert.equal(usd.money(5850), "$100.00");
  assert.equal(makeDisplay("JPY", RATES).convert(400), 1000);
  assert.equal(makeDisplay(undefined, RATES).code, "PHP");
  assert.equal(makeDisplay("PHP", RATES).money(1234.5), "₱1,234.50");
  // Unknown code or unusable rate: stay in pesos, never divide by 0.
  assert.equal(makeDisplay("HKD", RATES).code, "PHP");
  assert.equal(makeDisplay("USD", [{ code: "USD", fx_rate_to_php: 0 }]).code, "PHP");
});

test("revalueHoldings values at today's rate, matching the database view", () => {
  // Same case as the db test: VOO 10 @ $110, avg $100 bought at ₱55, USD now ₱58.50.
  const voo = { ticker: "VOO", asset_type: "US Stock", quote_currency: "USD", quantity: 10, current_price_usd: 110, avg_buy_price_usd: 100, fx_rate_usd_to_php: 55, cost_basis_php: 55000 };
  const areit = { ticker: "AREIT", asset_type: "PH Stock", quote_currency: "PHP", quantity: 300, current_price_usd: 31.5, avg_buy_price_usd: 33, fx_rate_usd_to_php: 1, cost_basis_php: 9900 };
  const [a, b] = revalueHoldings([areit, voo], 58.5);
  assert.equal(a.ticker, "VOO"); // sorted by value
  assert.equal(a.market_value_php, 64350);
  assert.equal(a.gain_loss_php, 9350);
  assert.equal(a.price_gain_php, 5850);
  assert.equal(a.fx_gain_php, 3500);
  assert.equal(a.fx_rate_current, 58.5);
  assert.equal(b.market_value_php, 9450);
  assert.equal(b.fx_gain_php, 0);
  assert.equal(b.gain_loss_php, -450);
  assert.equal(Math.round((a.allocation_pct + b.allocation_pct) * 100) / 100, 100);
  // No USD rate set: fall back to the rate saved on the holding, never ₱1.
  assert.equal(revalueHoldings([voo], null)[0].market_value_php, 60500);
});
