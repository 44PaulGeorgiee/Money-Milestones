import type {
  AccountBalance,
  BudgetHealth,
  Category,
  Currency,
  DebtReceivable,
  InvestmentHolding,
  SavingsGoalProgress,
  Transaction,
} from "./database.types";
import { daysBetween, nextDayOfMonth } from "./dates.ts";
import { round2 } from "./format.ts";

export type RateMap = Record<string, number>;

export function rateMap(currencies: Pick<Currency, "code" | "fx_rate_to_php">[]): RateMap {
  const map: RateMap = { PHP: 1 };
  for (const c of currencies) map[c.code] = Number(c.fx_rate_to_php);
  return map;
}

export function toPhp(amount: number, code: string, rates: RateMap): number {
  return round2(Number(amount) * (rates[code] ?? 1));
}

/** Like toPhp, but null when there's no rate: never counts a foreign amount as ₱1 each. */
export function toPhpStrict(amount: number, code: string, rates: RateMap): number | null {
  const rate = rates[code];
  return rate && rate > 0 ? round2(Number(amount) * rate) : null;
}

export type Kpis = {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  totalInvestments: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  monthlyNet: number;
  goalsProgressPct: number | null;
  goalsSaved: number;
  goalsTarget: number;
};

/**
 * Dashboard KPIs (all PHP):
 *  assets      = positive account balances + investments + open receivables
 *  liabilities = negative account balances (cards) + open debts owed
 *  income/expenses = Paid Income/Expense transactions in the month
 *  goals %     = saved / target across Active + Completed goals
 */
export function computeKpis(input: {
  balances: AccountBalance[];
  holdings: Pick<InvestmentHolding, "market_value_php">[];
  debts: Pick<DebtReceivable, "direction" | "remaining_balance" | "currency_code">[];
  goals: Pick<SavingsGoalProgress, "status" | "current_saved" | "target_amount">[];
  monthTransactions: Pick<Transaction, "tx_type" | "status" | "amount_php">[];
  rates: RateMap;
}): Kpis {
  const active = input.balances.filter((b) => !b.is_archived);
  const accountAssets = active.reduce((s, b) => s + Math.max(Number(b.balance_php), 0), 0);
  const accountLiabilities = active.reduce((s, b) => s + Math.max(-Number(b.balance_php), 0), 0);
  const totalInvestments = input.holdings.reduce((s, h) => s + Number(h.market_value_php), 0);
  const receivables = input.debts
    .filter((d) => d.direction === "Receivable")
    .reduce((s, d) => s + (toPhpStrict(d.remaining_balance, d.currency_code, input.rates) ?? 0), 0);
  const debtsOwed = input.debts
    .filter((d) => d.direction === "Debt Owed")
    .reduce((s, d) => s + (toPhpStrict(d.remaining_balance, d.currency_code, input.rates) ?? 0), 0);

  const paid = input.monthTransactions.filter((t) => t.status === "Paid");
  const monthlyIncome = paid.filter((t) => t.tx_type === "Income").reduce((s, t) => s + Number(t.amount_php), 0);
  const monthlyExpenses = paid.filter((t) => t.tx_type === "Expense").reduce((s, t) => s + Number(t.amount_php), 0);

  const trackedGoals = input.goals.filter((g) => g.status !== "Archived");
  const goalsSaved = trackedGoals.reduce((s, g) => s + Math.min(Number(g.current_saved), Number(g.target_amount)), 0);
  const goalsTarget = trackedGoals.reduce((s, g) => s + Number(g.target_amount), 0);

  const totalAssets = round2(accountAssets + totalInvestments + receivables);
  const totalLiabilities = round2(accountLiabilities + debtsOwed);
  return {
    totalAssets,
    totalLiabilities,
    netWorth: round2(totalAssets - totalLiabilities),
    totalInvestments: round2(totalInvestments),
    monthlyIncome: round2(monthlyIncome),
    monthlyExpenses: round2(monthlyExpenses),
    monthlyNet: round2(monthlyIncome - monthlyExpenses),
    goalsProgressPct: goalsTarget > 0 ? round2((goalsSaved / goalsTarget) * 100) : null,
    goalsSaved: round2(goalsSaved),
    goalsTarget: round2(goalsTarget),
  };
}

export type CategorySlice = { id: string | null; name: string; icon: string | null; amount: number; pct: number; count: number };

/** Paid expenses grouped by top-level category, largest first. */
export function categorySummary(
  txs: Pick<Transaction, "tx_type" | "status" | "category_id" | "amount_php">[],
  categories: Pick<Category, "id" | "name" | "icon">[],
): CategorySlice[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string | null, { amount: number; count: number }>();
  for (const t of txs) {
    if (t.tx_type !== "Expense" || t.status !== "Paid") continue;
    const key = t.category_id && byId.has(t.category_id) ? t.category_id : null;
    const cur = totals.get(key) ?? { amount: 0, count: 0 };
    cur.amount += Number(t.amount_php);
    cur.count += 1;
    totals.set(key, cur);
  }
  const grand = [...totals.values()].reduce((s, v) => s + v.amount, 0);
  return [...totals.entries()]
    .map(([id, v]) => {
      const c = id ? byId.get(id) : undefined;
      return {
        id,
        name: c?.name ?? "Uncategorized",
        icon: c?.icon ?? null,
        amount: round2(v.amount),
        count: v.count,
        pct: grand > 0 ? round2((v.amount / grand) * 100) : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function budgetHealth(limit: number, actual: number): BudgetHealth {
  if (actual > limit) return "Over Budget";
  if (limit > 0 && actual >= limit * 0.8) return "Near Limit";
  return "On Track";
}

export type CardDue = { nextDue: string; daysUntil: number; urgency: "soon" | "ok" };

/** Next credit-card due date from its due_day, and how urgent it is. */
export function cardDueInfo(dueDay: number | null, today: string): CardDue | null {
  if (!dueDay) return null;
  const nextDue = nextDayOfMonth(dueDay, today);
  const daysUntil = daysBetween(today, nextDue);
  return { nextDue, daysUntil, urgency: daysUntil <= 3 ? "soon" : "ok" };
}
