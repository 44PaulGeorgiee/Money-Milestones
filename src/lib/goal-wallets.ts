/**
 * Goals kept in a wallet track that wallet's balance, so money is logged once (in the wallet)
 * instead of again in the goal. No imports: unit-tested in goal-wallets.test.ts.
 *
 * - A goal with `account_id` ("Kept in") gets its saved amount from the wallet's current PHP balance.
 * - Several goals in one wallet share it without double counting: goals are filled in order of
 *   target date (no date last, then oldest first) up to their targets; the last one also gets
 *   whatever is left, so a single goal always shows the whole balance.
 * - Archived goals keep their stored amount and don't take a share.
 * - Remaining, progress %, monthly set-aside and Completed/Active are recomputed with the same
 *   rules as the savings_goal_progress view and the auto-complete trigger.
 */

export type GoalLike = {
  id: string;
  account_id: string | null;
  status: string;
  target_amount: number | string;
  current_saved: number | string;
  target_date?: string | null;
  created_at?: string | null;
  months_left?: number | null;
  remaining_amount?: number | string;
  progress_pct?: number | string;
  required_monthly?: number | string | null;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function order(a: GoalLike, b: GoalLike): number {
  const da = a.target_date ?? "9999-12-31";
  const db = b.target_date ?? "9999-12-31";
  if (da !== db) return da < db ? -1 : 1;
  return (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id);
}

/** Recomputes the view's derived fields for a new saved amount. */
export function withSaved<T extends GoalLike>(g: T, saved: number): T & { linked: boolean } {
  const target = Number(g.target_amount);
  const remaining = r2(Math.max(target - saved, 0));
  const months = g.months_left ?? null;
  const status =
    g.status === "Archived" ? "Archived" : target > 0 && saved >= target ? "Completed" : "Active";
  return {
    ...g,
    current_saved: r2(saved),
    remaining_amount: remaining,
    progress_pct: target > 0 ? Math.min(Math.round((saved / target) * 1000) / 10, 100) : 0,
    required_monthly: g.target_date && remaining > 0 && months !== null ? r2(remaining / Math.max(months, 1)) : null,
    status,
    linked: true,
  };
}

/**
 * Applies wallet balances (PHP, by account id) to goals that are kept in a wallet.
 * Goals without a wallet, with an unknown wallet, or archived are returned unchanged (`linked: false`).
 */
export function linkGoalsToWallets<T extends GoalLike>(goals: T[], balancePhp: Map<string, number>): (T & { linked: boolean })[] {
  const byWallet = new Map<string, T[]>();
  for (const g of goals) {
    if (!g.account_id || g.status === "Archived" || !balancePhp.has(g.account_id)) continue;
    const list = byWallet.get(g.account_id) ?? [];
    list.push(g);
    byWallet.set(g.account_id, list);
  }
  const saved = new Map<string, number>();
  for (const [wallet, list] of byWallet) {
    let left = Math.max(Number(balancePhp.get(wallet)) || 0, 0);
    const sorted = [...list].sort(order);
    sorted.forEach((g, i) => {
      const share = i === sorted.length - 1 ? left : Math.min(left, Math.max(Number(g.target_amount), 0));
      saved.set(g.id, share);
      left -= share;
    });
  }
  return goals.map((g) => (saved.has(g.id) ? withSaved(g, saved.get(g.id)!) : { ...g, linked: false }));
}
