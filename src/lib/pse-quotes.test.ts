import { test } from "node:test";
import assert from "node:assert/strict";
import { needsPseUpdate, toPseQuote } from "./pse-quotes.ts";

const row = { symbol: "AREIT", quote_date: "2026-12-20", close_value: 32.5, currency: "PHP" };

test("toPseQuote reads a PHP close and dates it noon Manila", () => {
  assert.deepEqual(toPseQuote(row), { price: 32.5, asOf: "2026-12-20T04:00:00.000Z" });
  assert.equal(toPseQuote({ ...row, currency: null })?.price, 32.5); // currency blank = PHP
  assert.equal(toPseQuote({ ...row, currency: " php " })?.price, 32.5);
  assert.equal(toPseQuote({ ...row, close_value: 32.4500007 })?.price, 32.45); // float4 noise
});

test("toPseQuote rejects unusable rows (never prices a holding at 0)", () => {
  assert.equal(toPseQuote(null), null);
  assert.equal(toPseQuote({ ...row, close_value: null }), null);
  assert.equal(toPseQuote({ ...row, close_value: 0 }), null);
  assert.equal(toPseQuote({ ...row, close_value: -1 }), null);
  assert.equal(toPseQuote({ ...row, close_value: Number.NaN }), null);
  assert.equal(toPseQuote({ ...row, currency: "USD" }), null);
  assert.equal(toPseQuote({ ...row, quote_date: "20/12/2026" }), null);
});

test("needsPseUpdate: newer quotes win, later manual prices are kept", () => {
  const q = toPseQuote(row)!;
  assert.equal(needsPseUpdate({ current_price_usd: 30, price_updated_at: "2026-12-19T04:00:00Z" }, q), true); // older price
  assert.equal(needsPseUpdate({ current_price_usd: 32.5, price_updated_at: q.asOf }, q), false); // already applied
  assert.equal(needsPseUpdate({ current_price_usd: 31, price_updated_at: q.asOf }, q), true); // same day, corrected close
  assert.equal(needsPseUpdate({ current_price_usd: 33, price_updated_at: "2026-12-20T09:00:00Z" }, q), false); // typed in later
  assert.equal(needsPseUpdate({ current_price_usd: 33, price_updated_at: null }, q), true);
});
