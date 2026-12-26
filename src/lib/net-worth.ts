/**
 * One unified net worth, in pesos.
 *
 * Every wallet, holding, receivable and debt becomes a line with its ORIGINAL
 * amount and currency, the rate used to convert it, when that rate (and the
 * price) was set, its PHP value, gain/loss and allocation. All foreign amounts
 * use the same current rate from Settings, the rule the database views follow
 * too, so a dollar is worth the same number of pesos on every page.
 *
 * Freshness is judged here, so every page stamps values the same way.
 * Pure: unit-tested in net-worth.test.ts.
 */

/** A rate older than this is shown as stale. */
export const FX_STALE_HOURS = 24;
/** Pages fetch new rates in the background once a rate is this old. */
export const FX_AUTO_REFRESH_HOURS = 12;
/** A PSE close older than this many days is stale (covers weekends and a holiday). */
export const PSE_STALE_DAYS = 4;
/** Hand-entered US stock prices older than this are stale. */
export const MANUAL_PRICE_STALE_DAYS = 7;
/** Live crypto prices older than this are stale (matches lib/crypto-prices). */
export const CRYPTO_LIVE_STALE_MINUTES = 15;

export type FreshStatus = "fresh" | "stale" | "missing";
export type Freshness = { status: FreshStatus; note: string | null };

export type CurrencyRate = { code: string; fx_rate_to_php: number; rate_as_of: string; rate_source: "manual" | "api" };
export type AccountIn = {
  id: string;
  name: string;
  account_type: string;
  institution?: string | null;
  currency_code: string;
  balance: number;
  balance_php: number;
  is_archived: boolean;
};
export type HoldingIn = {
  id: string;
  ticker: string;
  name: string | null;
  asset_type: "US Stock" | "PH Stock" | "Crypto";
  quantity: number;
  current_price_usd: number;
  quote_currency: "PHP" | "USD";
  market_value_php: number;
  cost_basis_php: number;
  gain_loss_php: number;
  price_gain_php: number;
  fx_gain_php: number;
  fx_rate_current: number;
  price_updated_at: string;
};
/**
 * A row of the investment_holdings view, made safe for buildNetWorth. Before
 * the unified-valuation migration runs, the FX columns don't exist yet: fall
 * back to the holding's own rate and count the whole gain as price gain, and
 * report `legacy` so the page can say so instead of showing NaN.
 */
export function normalizeHolding(row: Record<string, unknown>): HoldingIn & { legacy: boolean } {
  const n = (v: unknown, fallback = 0) => {
    const x = Number(v);
    return v === null || v === undefined || !Number.isFinite(x) ? fallback : x;
  };
  const legacy = row.fx_rate_current === undefined;
  const gain = n(row.gain_loss_php);
  const asset = row.asset_type === "PH Stock" || row.asset_type === "Crypto" ? row.asset_type : "US Stock";
  return {
    id: String(row.id),
    ticker: String(row.ticker ?? "?"),
    name: (row.name as string | null) ?? null,
    asset_type: asset,
    quantity: n(row.quantity),
    current_price_usd: n(row.current_price_usd),
    quote_currency: row.quote_currency === "PHP" || asset === "PH Stock" ? "PHP" : "USD",
    market_value_php: n(row.market_value_php),
    cost_basis_php: n(row.cost_basis_php),
    gain_loss_php: gain,
    price_gain_php: n(row.price_gain_php, gain),
    fx_gain_php: n(row.fx_gain_php, 0),
    fx_rate_current: n(row.fx_rate_current, n(row.fx_rate_usd_to_php, 1)),
    price_updated_at: String(row.price_updated_at ?? ""),
    legacy,
  };
}

export type DebtIn = { id: string; name: string; direction: "Debt Owed" | "Receivable"; remaining_balance: number; currency_code: string };

export type GroupKey = "wallets" | "broker-cash" | "ph-stocks" | "us-stocks" | "crypto" | "receivables" | "cards" | "debts";

export type Line = {
  key: string;
  group: GroupKey;
  name: string;
  detail: string | null;
  /** Set on wallet lines, for the wallet's logo. */
  wallet?: { institution: string | null; type: string };
  /** Amount in its own currency (holdings: quantity × price). */
  original: number;
  currency: string;
  /** ₱ per 1 unit of `currency`; 1 for PHP; null when no rate is set. */
  rate: number | null;
  rateAsOf: string | null;
  rateSource: "manual" | "api" | null;
  /** null when it can't be valued (no rate). Liabilities are positive amounts owed. */
  valuePhp: number | null;
  costPhp: number | null;
  gainPhp: number | null;
  gainPct: number | null;
  priceGainPhp: number | null;
  fxGainPhp: number | null;
  priceAsOf: string | null;
  priceSource: string | null;
  /** Share of total assets (or of total liabilities for debts). */
  pct: number;
  freshness: Freshness;
};

export type Group = { key: GroupKey; label: string; side: "asset" | "liability"; lines: Line[]; totalPhp: number; pct: number };

export type NetWorth = {
  assets: number;
  liabilities: number;
  netWorth: number;
  investments: { value: number; cost: number; gain: number; priceGain: number; fxGain: number };
  groups: Group[];
  /** Assets by the currency they're held in. */
  exposure: { currency: string; valuePhp: number; pct: number }[];
  /** Rates in use (non-PHP), with their freshness. */
  rates: (CurrencyRate & { freshness: Freshness; usedBy: number })[];
  /** Oldest as-of among the rates and prices that feed the total. */
  oldestAsOf: string | null;
  staleCount: number;
  problems: string[];
};

const GROUPS: { key: GroupKey; label: string; side: "asset" | "liability" }[] = [
  { key: "wallets", label: "Cash, banks & e-wallets", side: "asset" },
  { key: "broker-cash", label: "Cash in broker accounts", side: "asset" },
  { key: "ph-stocks", label: "PH stocks & REITs", side: "asset" },
  { key: "us-stocks", label: "US stocks", side: "asset" },
  { key: "crypto", label: "Crypto", side: "asset" },
  { key: "receivables", label: "Owed to you", side: "asset" },
  { key: "cards", label: "Credit cards", side: "liability" },
  { key: "debts", label: "Debts & loans", side: "liability" },
];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function age(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? now - t : null;
}

function ageText(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60_000))} min old`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} h old`;
  return `${Math.round(ms / DAY)} days old`;
}

/** Freshness of an FX rate. PHP needs none. */
export function fxFreshness(code: string, rate: CurrencyRate | undefined, now: number): Freshness {
  if (code === "PHP") return { status: "fresh", note: null };
  if (!rate || !(rate.fx_rate_to_php > 0)) return { status: "missing", note: `No ${code} rate in Settings` };
  const a = age(rate.rate_as_of, now);
  if (a === null) return { status: "stale", note: `${code} rate has no date` };
  return a > FX_STALE_HOURS * HOUR ? { status: "stale", note: `${code} rate is ${ageText(a)}` } : { status: "fresh", note: null };
}

/** Freshness of a holding's price, by where it comes from. */
export function priceFreshness(asset: HoldingIn["asset_type"], asOf: string, now: number, cryptoLive: boolean): Freshness & { source: string } {
  const a = age(asOf, now);
  if (a === null) return { status: "stale", note: "Price has no date", source: "manual" };
  if (asset === "PH Stock") {
    return a > PSE_STALE_DAYS * DAY
      ? { status: "stale", note: `PSE close is ${ageText(a)}`, source: "PSE close" }
      : { status: "fresh", note: null, source: "PSE close" };
  }
  if (asset === "Crypto" && cryptoLive) {
    return a > CRYPTO_LIVE_STALE_MINUTES * 60_000
      ? { status: "stale", note: `Live price is ${ageText(a)}`, source: "CoinGecko" }
      : { status: "fresh", note: null, source: "CoinGecko" };
  }
  const limit = asset === "Crypto" ? DAY : MANUAL_PRICE_STALE_DAYS * DAY;
  return a > limit
    ? { status: "stale", note: `Price you entered is ${ageText(a)}`, source: "entered by you" }
    : { status: "fresh", note: null, source: "entered by you" };
}

function worst(...f: Freshness[]): Freshness {
  return f.find((x) => x.status === "missing") ?? f.find((x) => x.status === "stale") ?? { status: "fresh", note: null };
}

/** True when any rate in use is old enough that pages should fetch new ones. */
export function ratesNeedRefresh(rates: { code: string; rate_as_of: string }[], usedCodes: Iterable<string>, now: number): boolean {
  const used = new Set(usedCodes);
  return rates.some((r) => {
    if (r.code === "PHP" || !used.has(r.code)) return false;
    const a = age(r.rate_as_of, now);
    return a === null || a > FX_AUTO_REFRESH_HOURS * HOUR;
  });
}

export function buildNetWorth(input: {
  accounts: AccountIn[];
  holdings: HoldingIn[];
  debts: DebtIn[];
  currencies: CurrencyRate[];
  now: number;
  cryptoLive: boolean;
}): NetWorth {
  const { now } = input;
  const rateOf = new Map(input.currencies.map((c) => [c.code, c]));
  const problems: string[] = [];
  const lines: Line[] = [];
  const blank = { costPhp: null, gainPhp: null, gainPct: null, priceGainPhp: null, fxGainPhp: null, priceAsOf: null, priceSource: null, pct: 0 };

  const rateFields = (code: string) => {
    const r = rateOf.get(code);
    if (code === "PHP") return { rate: 1, rateAsOf: null, rateSource: null };
    return r && r.fx_rate_to_php > 0
      ? { rate: Number(r.fx_rate_to_php), rateAsOf: r.rate_as_of, rateSource: r.rate_source }
      : { rate: null, rateAsOf: null, rateSource: null };
  };

  for (const a of input.accounts) {
    if (a.is_archived || Number(a.balance) === 0) continue;
    const liability = Number(a.balance) < 0;
    const rf = rateFields(a.currency_code);
    const fx = fxFreshness(a.currency_code, rateOf.get(a.currency_code), now);
    lines.push({
      ...blank,
      key: `acct-${a.id}`,
      group: liability ? "cards" : a.account_type === "Investment" ? "broker-cash" : "wallets",
      name: a.name,
      wallet: { institution: a.institution ?? null, type: a.account_type },
      detail: liability && a.account_type !== "Credit Card" ? `${a.account_type} (overdrawn)` : a.account_type,
      original: Math.abs(Number(a.balance)),
      currency: a.currency_code,
      ...rf,
      // The account_balances view already converts at the current rate.
      valuePhp: r2(Math.abs(Number(a.balance_php))),
      freshness: fx,
    });
  }

  for (const h of input.holdings) {
    const pf = priceFreshness(h.asset_type, h.price_updated_at, now, input.cryptoLive);
    const fx = fxFreshness(h.quote_currency, rateOf.get(h.quote_currency), now);
    const cost = Number(h.cost_basis_php);
    const gain = Number(h.gain_loss_php);
    lines.push({
      key: `hold-${h.id}`,
      group: h.asset_type === "PH Stock" ? "ph-stocks" : h.asset_type === "US Stock" ? "us-stocks" : "crypto",
      name: h.ticker,
      detail: h.name,
      original: r2(Number(h.quantity) * Number(h.current_price_usd)),
      currency: h.quote_currency,
      ...rateFields(h.quote_currency),
      // Use the rate the view valued it at, so the row always multiplies out.
      rate: h.quote_currency === "PHP" ? 1 : Number(h.fx_rate_current),
      valuePhp: r2(Number(h.market_value_php)),
      costPhp: r2(cost),
      gainPhp: r2(gain),
      gainPct: cost > 0 ? r2((gain / cost) * 100) : null,
      priceGainPhp: r2(Number(h.price_gain_php)),
      fxGainPhp: r2(Number(h.fx_gain_php)),
      priceAsOf: h.price_updated_at,
      priceSource: pf.source,
      pct: 0,
      freshness: worst(pf, fx),
    });
  }

  for (const d of input.debts) {
    const rf = rateFields(d.currency_code);
    const fx = fxFreshness(d.currency_code, rateOf.get(d.currency_code), now);
    const amount = Number(d.remaining_balance);
    if (!(amount > 0)) continue;
    if (rf.rate === null) problems.push(`${d.name}: no ${d.currency_code} rate in Settings, so it's left out of the total.`);
    lines.push({
      ...blank,
      key: `debt-${d.id}`,
      group: d.direction === "Receivable" ? "receivables" : "debts",
      name: d.name,
      detail: d.direction === "Receivable" ? "Receivable" : "Debt owed",
      original: amount,
      currency: d.currency_code,
      ...rf,
      valuePhp: rf.rate === null ? null : r2(amount * rf.rate),
      freshness: fx,
    });
  }

  const sideOf = (g: GroupKey) => GROUPS.find((x) => x.key === g)!.side;
  const sum = (ls: Line[]) => r2(ls.reduce((s, l) => s + (l.valuePhp ?? 0), 0));
  const assets = sum(lines.filter((l) => sideOf(l.group) === "asset"));
  const liabilities = sum(lines.filter((l) => sideOf(l.group) === "liability"));
  for (const l of lines) {
    const base = sideOf(l.group) === "asset" ? assets : liabilities;
    l.pct = base > 0 && l.valuePhp !== null ? r2((l.valuePhp / base) * 100) : 0;
  }

  const groups: Group[] = GROUPS.map((g) => {
    const ls = lines.filter((l) => l.group === g.key).sort((a, b) => (b.valuePhp ?? 0) - (a.valuePhp ?? 0));
    const total = sum(ls);
    const base = g.side === "asset" ? assets : liabilities;
    return { ...g, lines: ls, totalPhp: total, pct: base > 0 ? r2((total / base) * 100) : 0 };
  }).filter((g) => g.lines.length > 0);

  const held = lines.filter((l) => l.key.startsWith("hold-"));
  const investments = {
    value: sum(held),
    cost: r2(held.reduce((s, l) => s + (l.costPhp ?? 0), 0)),
    gain: r2(held.reduce((s, l) => s + (l.gainPhp ?? 0), 0)),
    priceGain: r2(held.reduce((s, l) => s + (l.priceGainPhp ?? 0), 0)),
    fxGain: r2(held.reduce((s, l) => s + (l.fxGainPhp ?? 0), 0)),
  };

  const byCurrency = new Map<string, number>();
  for (const l of lines) {
    if (sideOf(l.group) !== "asset" || l.valuePhp === null) continue;
    byCurrency.set(l.currency, (byCurrency.get(l.currency) ?? 0) + l.valuePhp);
  }
  const exposure = [...byCurrency.entries()]
    .map(([currency, v]) => ({ currency, valuePhp: r2(v), pct: assets > 0 ? r2((v / assets) * 100) : 0 }))
    .sort((a, b) => b.valuePhp - a.valuePhp);

  const usedCount = new Map<string, number>();
  for (const l of lines) if (l.currency !== "PHP") usedCount.set(l.currency, (usedCount.get(l.currency) ?? 0) + 1);
  const rates = input.currencies
    .filter((c) => c.code !== "PHP" && usedCount.has(c.code))
    .map((c) => ({ ...c, freshness: fxFreshness(c.code, c, now), usedBy: usedCount.get(c.code) ?? 0 }));
  for (const code of usedCount.keys()) {
    if (!rateOf.has(code)) problems.push(`No ${code} rate in Settings.`);
  }

  const stamps = [
    ...rates.map((r) => r.rate_as_of),
    ...held.map((l) => l.priceAsOf).filter((x): x is string => Boolean(x)),
  ].filter((x) => Number.isFinite(Date.parse(x)));
  const oldestAsOf = stamps.length ? stamps.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;
  const staleCount = lines.filter((l) => l.freshness.status !== "fresh").length;

  return {
    assets,
    liabilities,
    netWorth: r2(assets - liabilities),
    investments,
    groups,
    exposure,
    rates,
    oldestAsOf,
    staleCount,
    problems,
  };
}
