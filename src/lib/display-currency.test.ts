import { test } from "node:test";
import assert from "node:assert/strict";
import { fromPhp, isFxStale, resolveDisplayCurrency, unitPriceIn } from "./display-currency.ts";

const currencies = [
  { code: "PHP", fx_rate_to_php: 1, updated_at: "2026-12-20T00:00:00Z" },
  { code: "USD", fx_rate_to_php: 58.5, updated_at: "2026-12-20T00:00:00Z" },
  { code: "JPY", fx_rate_to_php: 0, updated_at: "2026-12-20T00:00:00Z" },
];

test("resolveDisplayCurrency: PHP by default, falls back to PHP when unusable", () => {
  assert.deepEqual(resolveDisplayCurrency(undefined, currencies), { code: "PHP", rate: 1, updatedAt: null });
  assert.equal(resolveDisplayCurrency("usd", currencies).rate, 58.5);
  assert.equal(resolveDisplayCurrency("EUR", currencies).code, "PHP"); // removed from Settings
  assert.equal(resolveDisplayCurrency("JPY", currencies).code, "PHP"); // bad rate
});

test("fromPhp converts peso totals; PHP is unchanged", () => {
  const usd = resolveDisplayCurrency("USD", currencies);
  assert.equal(fromPhp(5850, usd), 100);
  assert.equal(fromPhp(3797, resolveDisplayCurrency("PHP", currencies)), 3797);
  assert.equal(fromPhp(null, usd), 0);
});

test("unitPriceIn keeps native prices and converts the rest through pesos", () => {
  const usd = resolveDisplayCurrency("USD", currencies);
  const php = resolveDisplayCurrency("PHP", currencies);
  assert.equal(unitPriceIn(46935, "USD", 58.5, usd), 46935); // BTC quote shown as is
  assert.equal(unitPriceIn(46935, "USD", 58.5, php), 2745697.5); // BTC in pesos
  assert.equal(unitPriceIn(32.5, "PHP", 1, php), 32.5); // PSE in pesos
  assert.equal(unitPriceIn(58.5, "PHP", 1, usd), 1); // PSE in dollars
});

test("isFxStale: never for PHP, after 12 hours for others", () => {
  const now = Date.parse("2026-12-20T13:00:00Z");
  assert.equal(isFxStale(resolveDisplayCurrency("PHP", currencies), now), false);
  assert.equal(isFxStale(resolveDisplayCurrency("USD", currencies), now), true);
  assert.equal(isFxStale(resolveDisplayCurrency("USD", currencies), Date.parse("2026-12-20T11:00:00Z")), false);
});
