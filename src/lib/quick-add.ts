/**
 * Quick Add (zero-friction daily entry): the pure logic behind the one-tap
 * sheet. Ranks wallets and categories by how often you use them, turns your
 * frequent entries into one-tap presets, reads the smart amount field, and
 * does the holding math for buy orders.
 *
 * Self-contained (no imports) so it can be unit-tested with `node --test`.
 */

export type QuickTxType = "Expense" | "Income" | "Transfer";
export type QuickMode = QuickTxType | "Buy";
export type QuickAssetType = "PH Stock" | "US Stock" | "Crypto";

/** A recent transaction, slimmed to what ranking and presets need. Newest first. */
export type RecentTx = {
  tx_type: string;
  amount: number;
  currency_code: string;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  description: string | null;
};

export type Preset = {
  key: string;
  tx_type: QuickTxType;
  amount: number;
  currency_code: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  description: string | null;
  /** How many recent entries match it. */
  uses: number;
};

const QUICK_TYPES: readonly string[] = ["Expense", "Income", "Transfer"];

/**
 * Score = uses, with recent uses worth a little more (the newest entry counts
 * 1, the 100th about 0.5). Ties keep the input order.
 */
function scoreIds(ids: (string | null)[]): Map<string, number> {
  const score = new Map<string, number>();
  ids.forEach((id, i) => {
    if (!id) return;
    score.set(id, (score.get(id) ?? 0) + 1 / (1 + i / 100));
  });
  return score;
}

function rank<T extends { id: string }>(items: T[], score: Map<string, number>): T[] {
  return items
    .map((item, i) => ({ item, i, s: score.get(item.id) ?? 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}

/** Active accounts, most used first (as "from" account). Unused ones keep their order. */
export function rankAccounts<T extends { id: string; is_archived: boolean }>(accounts: T[], recent: RecentTx[]): T[] {
  return rank(
    accounts.filter((a) => !a.is_archived),
    scoreIds(recent.map((t) => t.account_id)),
  );
}

/** Active accounts ranked for a given mode: buy orders put Investment accounts first. */
export function rankAccountsFor<T extends { id: string; is_archived: boolean; account_type: string }>(
  accounts: T[],
  recent: RecentTx[],
  mode: QuickMode,
): T[] {
  if (mode !== "Buy") return rankAccounts(accounts, recent);
  const buys = recent.filter((t) => t.tx_type === "Investment Buy");
  const ranked = rank(
    accounts.filter((a) => !a.is_archived),
    scoreIds(buys.map((t) => t.account_id)),
  );
  return [...ranked.filter((a) => a.account_type === "Investment"), ...ranked.filter((a) => a.account_type !== "Investment")];
}

/** Active categories of one kind, most used first. */
export function rankCategories<T extends { id: string; kind: string; is_archived: boolean }>(
  categories: T[],
  recent: RecentTx[],
  kind: "expense" | "income",
): T[] {
  const type = kind === "income" ? "Income" : "Expense";
  return rank(
    categories.filter((c) => c.kind === kind && !c.is_archived),
    scoreIds(recent.filter((t) => t.tx_type === type).map((t) => t.category_id)),
  );
}

/** The account to preselect: the last one used if still active, else the most used. */
export function defaultAccountId(ranked: { id: string }[], lastUsed: string | null | undefined): string {
  if (lastUsed && ranked.some((a) => a.id === lastUsed)) return lastUsed;
  return ranked[0]?.id ?? "";
}

/**
 * One-tap presets from your frequent entries: same type, description, wallet,
 * category (and transfer target). The amount is the latest one used. Only
 * entries whose wallets are still active count.
 */
export function buildPresets(recent: RecentTx[], activeAccountIds: ReadonlySet<string>, max = 6): Preset[] {
  const groups = new Map<string, Preset>();
  for (const t of recent) {
    if (!QUICK_TYPES.includes(t.tx_type) || !t.account_id || !activeAccountIds.has(t.account_id)) continue;
    if (t.to_account_id && !activeAccountIds.has(t.to_account_id)) continue;
    const desc = (t.description ?? "").trim();
    if (!desc && !t.category_id && t.tx_type !== "Transfer") continue; // nothing to name it by
    const key = [t.tx_type, desc.toLowerCase(), t.account_id, t.to_account_id ?? "", t.category_id ?? ""].join("|");
    const existing = groups.get(key);
    if (existing) existing.uses += 1;
    else {
      groups.set(key, {
        key,
        tx_type: t.tx_type as QuickTxType,
        amount: Number(t.amount),
        currency_code: t.currency_code,
        account_id: t.account_id,
        to_account_id: t.to_account_id,
        category_id: t.category_id,
        subcategory_id: t.subcategory_id,
        description: desc || null,
        uses: 1,
      });
    }
  }
  // Map keeps first-seen (newest) order, so equal counts stay most-recent first.
  return [...groups.values()].sort((a, b) => b.uses - a.uses).slice(0, max);
}

/**
 * What the smart field holds: a plain amount ("320", "1.5k", "320+45"), a
 * phrase for the parser ("grab 320 gcash"), or nothing yet.
 * `evaluate` is the app's calculator (lib/calc), passed in to keep this pure.
 */
export function readSmartInput(
  text: string,
  evaluate: (s: string) => number | null,
): { kind: "empty" } | { kind: "amount"; amount: number } | { kind: "phrase" } | { kind: "invalid" } {
  const t = text.trim();
  if (!t) return { kind: "empty" };
  const n = evaluate(t);
  if (n !== null) return n > 0 ? { kind: "amount", amount: n } : { kind: "invalid" };
  return /\p{L}/u.test(t) ? { kind: "phrase" } : { kind: "invalid" };
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Estimated PSE buy fees: broker commission 0.25% (min ₱20) + 12% VAT on it,
 * PSE transaction fee 0.005% and SCCP 0.01%. US stocks and crypto: 0 (most
 * apps price fees into the spread). An estimate only; the field stays editable.
 */
export function estimateBuyFees(gross: number, asset: QuickAssetType): number {
  if (!(gross > 0) || asset !== "PH Stock") return 0;
  const commission = Math.max(20, gross * 0.0025);
  return r2(commission * 1.12 + gross * 0.00005 + gross * 0.0001);
}

/** Asset type a buy most likely is, from the ticker's existing holding or the account currency. */
export function guessAssetType(
  ticker: string,
  holdings: { ticker: string; asset_type: string }[],
  accountCurrency: string | undefined,
): QuickAssetType {
  const held = holdings.find((h) => h.ticker.toUpperCase() === ticker.trim().toUpperCase());
  if (held && (held.asset_type === "PH Stock" || held.asset_type === "US Stock" || held.asset_type === "Crypto")) {
    return held.asset_type;
  }
  return accountCurrency && accountCurrency !== "PHP" ? "US Stock" : "PH Stock";
}

/**
 * Holding after a buy: quantity adds up; the average price is the new total
 * cost (including fees) over the new quantity.
 */
export function applyBuy(
  prev: { quantity: number; avg: number } | null,
  qty: number,
  price: number,
  fees: number,
): { quantity: number; avg: number } {
  const q0 = prev ? Number(prev.quantity) : 0;
  const a0 = prev ? Number(prev.avg) : 0;
  const quantity = q0 + qty;
  const cost = q0 * a0 + qty * price + fees;
  return {
    quantity: Math.round(quantity * 1e8) / 1e8,
    avg: quantity > 0 ? Math.round((cost / quantity) * 1e6) / 1e6 : 0,
  };
}

/**
 * The holding's cost rate (₱ per $) after a buy: the old and new costs blended
 * by their dollar amounts, so qty × avg × rate stays exactly the pesos you paid.
 */
export function blendCostRate(
  prev: { quantity: number; avg: number; rate: number } | null,
  qty: number,
  price: number,
  fees: number,
  rateNow: number,
): number {
  const oldUsd = prev ? Number(prev.quantity) * Number(prev.avg) : 0;
  const newUsd = qty * price + fees;
  const total = oldUsd + newUsd;
  if (!(total > 0)) return rateNow;
  const oldPhp = prev ? oldUsd * Number(prev.rate) : 0;
  return Math.round(((oldPhp + newUsd * rateNow) / total) * 1e6) / 1e6;
}

/** Total cash for a buy: shares × price + fees, to the centavo. */
export function buyTotal(qty: number, price: number, fees: number): number {
  return r2(qty * price + fees);
}
