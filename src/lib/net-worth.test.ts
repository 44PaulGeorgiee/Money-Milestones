import assert from "node:assert/strict";
import { test } from "node:test";
import { computeKpis, rateMap } from "./finance.ts";
import {
  buildNetWorth,
  fxFreshness,
  normalizeHolding,
  priceFreshness,
  ratesNeedRefresh,
  type AccountIn,
  type CurrencyRate,
  type DebtIn,
  type HoldingIn,
} from "./net-worth.ts";

const NOW = Date.parse("2026-12-23T04:00:00Z"); // noon in Manila
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const CURRENCIES: CurrencyRate[] = [
  { code: "PHP", fx_rate_to_php: 1, rate_as_of: hoursAgo(1000), rate_source: "manual" },
  { code: "USD", fx_rate_to_php: 58.5, rate_as_of: hoursAgo(2), rate_source: "api" },
  { code: "EUR", fx_rate_to_php: 64, rate_as_of: hoursAgo(200), rate_source: "manual" },
];

const acct = (over: Partial<AccountIn>): AccountIn => ({
  id: "a",
  name: "GCash",
  account_type: "E-Wallet",
  currency_code: "PHP",
  balance: 1000,
  balance_php: 1000,
  is_archived: false,
  ...over,
});

const hold = (over: Partial<HoldingIn>): HoldingIn => ({
  id: "h",
  ticker: "AREIT",
  name: null,
  asset_type: "PH Stock",
  quantity: 100,
  current_price_usd: 33,
  quote_currency: "PHP",
  market_value_php: 3300,
  cost_basis_php: 3000,
  gain_loss_php: 300,
  price_gain_php: 300,
  fx_gain_php: 0,
  fx_rate_current: 1,
  price_updated_at: hoursAgo(20),
  ...over,
});

const ACCOUNTS: AccountIn[] = [
  acct({ id: "gcash" }),
  acct({ id: "wise", name: "Wise USD", account_type: "Bank", currency_code: "USD", balance: 100, balance_php: 5850 }),
  acct({ id: "dragonfi", name: "DragonFi", account_type: "Investment", balance: 500, balance_php: 500 }),
  acct({ id: "bdo", name: "BDO Card", account_type: "Credit Card", balance: -2500, balance_php: -2500 }),
  acct({ id: "zero", name: "Empty", balance: 0, balance_php: 0 }),
  acct({ id: "old", name: "Old", balance: 999, balance_php: 999, is_archived: true }),
];
const HOLDINGS: HoldingIn[] = [
  hold({ id: "areit" }),
  hold({
    id: "voo",
    ticker: "VOO",
    asset_type: "US Stock",
    quantity: 10,
    current_price_usd: 110,
    quote_currency: "USD",
    market_value_php: 64350,
    cost_basis_php: 55000,
    gain_loss_php: 9350,
    price_gain_php: 5850,
    fx_gain_php: 3500,
    fx_rate_current: 58.5,
    price_updated_at: hoursAgo(24 * 10),
  }),
  hold({
    id: "btc",
    ticker: "BTC",
    asset_type: "Crypto",
    quantity: 0.01,
    current_price_usd: 50000,
    quote_currency: "USD",
    market_value_php: 29250,
    cost_basis_php: 30000,
    gain_loss_php: -750,
    price_gain_php: -1000,
    fx_gain_php: 250,
    fx_rate_current: 58.5,
    price_updated_at: hoursAgo(0.1),
  }),
];
const DEBTS: DebtIn[] = [
  { id: "d1", name: "Juan", direction: "Receivable", remaining_balance: 2000, currency_code: "PHP" },
  { id: "d2", name: "SSS loan", direction: "Debt Owed", remaining_balance: 20000, currency_code: "PHP" },
  { id: "d3", name: "Euro trip", direction: "Debt Owed", remaining_balance: 100, currency_code: "EUR" },
];

const nw = () => buildNetWorth({ accounts: ACCOUNTS, holdings: HOLDINGS, debts: DEBTS, currencies: CURRENCIES, now: NOW, cryptoLive: true });

test("totals: assets, liabilities, net worth in PHP", () => {
  const r = nw();
  // 1000 + 5850 + 500 + 3300 + 64350 + 29250 + 2000
  assert.equal(r.assets, 106250);
  // 2500 card + 20000 + €100 × 64
  assert.equal(r.liabilities, 28900);
  assert.equal(r.netWorth, 77350);
});

test("the dashboard KPIs and the net worth page always agree", () => {
  const r = nw();
  const k = computeKpis({
    balances: ACCOUNTS as never,
    holdings: HOLDINGS,
    debts: DEBTS,
    goals: [],
    monthTransactions: [],
    rates: rateMap(CURRENCIES),
  });
  assert.equal(k.totalAssets, r.assets);
  assert.equal(k.totalLiabilities, r.liabilities);
  assert.equal(k.netWorth, r.netWorth);
});

test("each line shows original currency, rate and PHP value; archived and zero balances are left out", () => {
  const r = nw();
  const all = r.groups.flatMap((g) => g.lines);
  assert.ok(!all.some((l) => l.name === "Empty" || l.name === "Old"));
  const wise = all.find((l) => l.name === "Wise USD")!;
  assert.equal(wise.original, 100);
  assert.equal(wise.currency, "USD");
  assert.equal(wise.rate, 58.5);
  assert.equal(wise.rateSource, "api");
  assert.equal(wise.valuePhp, 5850);
  const voo = all.find((l) => l.name === "VOO")!;
  assert.equal(voo.original, 1100, "10 × $110");
  assert.equal(voo.valuePhp, 64350);
  assert.equal(voo.fxGainPhp, 3500);
  assert.equal(voo.gainPct, 17, "9,350 / 55,000");
  const card = all.find((l) => l.name === "BDO Card")!;
  assert.equal(card.group, "cards");
  assert.equal(card.valuePhp, 2500, "liabilities are positive amounts owed");
});

test("groups, allocation and currency exposure add up", () => {
  const r = nw();
  assert.deepEqual(
    r.groups.map((g) => g.key),
    ["wallets", "broker-cash", "ph-stocks", "us-stocks", "crypto", "receivables", "cards", "debts"],
  );
  const assetPct = r.groups.filter((g) => g.side === "asset").reduce((s, g) => s + g.pct, 0);
  assert.ok(Math.abs(assetPct - 100) < 0.05, String(assetPct));
  const exp = Object.fromEntries(r.exposure.map((e) => [e.currency, e.valuePhp]));
  assert.equal(exp.USD, 5850 + 64350 + 29250);
  assert.equal(exp.PHP, 1000 + 500 + 3300 + 2000);
  assert.equal(r.investments.gain, 9350 + 300 - 750);
  assert.equal(r.investments.fxGain, 3750);
  assert.equal(r.investments.priceGain + r.investments.fxGain, r.investments.gain);
});

test("freshness: stale rates and prices are flagged, worst one wins per line", () => {
  const r = nw();
  const all = Object.fromEntries(r.groups.flatMap((g) => g.lines).map((l) => [l.name, l]));
  assert.equal(all.AREIT.freshness.status, "fresh", "PSE close from yesterday");
  assert.equal(all.BTC.freshness.status, "fresh", "live price 6 min old");
  assert.equal(all.VOO.freshness.status, "stale", "hand-entered price 10 days old");
  assert.match(all.VOO.freshness.note!, /10 days old/);
  assert.equal(all["Euro trip"].freshness.status, "stale", "EUR rate is 8 days old");
  assert.equal(r.staleCount, 2);
  assert.deepEqual(r.rates.map((x) => x.code), ["USD", "EUR"]);
  assert.equal(r.oldestAsOf, hoursAgo(240), "VOO's price is the oldest input");
});

test("a currency with no rate is excluded and reported, never counted as ₱1", () => {
  const r = buildNetWorth({
    accounts: [],
    holdings: [],
    debts: [{ id: "x", name: "Tokyo", direction: "Debt Owed", remaining_balance: 10000, currency_code: "JPY" }],
    currencies: CURRENCIES,
    now: NOW,
    cryptoLive: false,
  });
  assert.equal(r.liabilities, 0);
  assert.equal(r.groups[0].lines[0].valuePhp, null);
  assert.equal(r.groups[0].lines[0].freshness.status, "missing");
  assert.ok(r.problems.some((p) => /JPY/.test(p)));
  const k = computeKpis({ balances: [], holdings: [], debts: [{ direction: "Debt Owed", remaining_balance: 10000, currency_code: "JPY" }], goals: [], monthTransactions: [], rates: rateMap(CURRENCIES) });
  assert.equal(k.totalLiabilities, 0);
});

test("freshness rules by source", () => {
  assert.equal(fxFreshness("PHP", undefined, NOW).status, "fresh");
  assert.equal(fxFreshness("USD", undefined, NOW).status, "missing");
  assert.equal(fxFreshness("USD", CURRENCIES[1], NOW).status, "fresh");
  assert.equal(fxFreshness("EUR", CURRENCIES[2], NOW).status, "stale");
  assert.equal(priceFreshness("PH Stock", hoursAgo(24 * 3), NOW, false).status, "fresh", "Friday close on Monday");
  assert.equal(priceFreshness("PH Stock", hoursAgo(24 * 5), NOW, false).status, "stale");
  assert.equal(priceFreshness("Crypto", hoursAgo(1), NOW, true).status, "stale", "live crypto > 15 min");
  assert.equal(priceFreshness("Crypto", hoursAgo(1), NOW, false).status, "fresh", "manual crypto gets a day");
  assert.equal(priceFreshness("US Stock", hoursAgo(24 * 6), NOW, false).source, "entered by you");
  assert.equal(priceFreshness("US Stock", "not a date", NOW, false).status, "stale");
});

test("rates auto-refresh only when a rate you actually use is 12+ hours old", () => {
  assert.equal(ratesNeedRefresh(CURRENCIES, ["USD"], NOW), false, "USD is 2 h old");
  assert.equal(ratesNeedRefresh(CURRENCIES, ["USD", "EUR"], NOW), true, "EUR is 8 days old");
  assert.equal(ratesNeedRefresh(CURRENCIES, ["PHP"], NOW), false);
  assert.equal(ratesNeedRefresh(CURRENCIES, [], NOW), false);
});

test("holdings from a database without the new columns still value safely (no NaN)", () => {
  const legacy = normalizeHolding({
    id: "1",
    ticker: "VOO",
    asset_type: "US Stock",
    quantity: "10",
    current_price_usd: "110",
    fx_rate_usd_to_php: "55",
    market_value_php: "60500",
    cost_basis_php: "55000",
    gain_loss_php: "5500",
    price_updated_at: "2026-12-20T00:00:00Z",
    quote_currency: "USD",
  });
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.fx_rate_current, 55);
  assert.equal(legacy.price_gain_php, 5500);
  assert.equal(legacy.fx_gain_php, 0);
  const current = normalizeHolding({ ...HOLDINGS[1] });
  assert.equal(current.legacy, false);
  assert.equal(current.fx_gain_php, 3500);
});
