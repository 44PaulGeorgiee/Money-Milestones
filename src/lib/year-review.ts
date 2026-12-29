/**
 * Year in review ("Archive"): what a year of Paid transactions adds up to, plus the highlights
 * and lowlights that make it feel like something. All amounts PHP (`amount_php`). Pure: tested
 * in year-review.test.ts.
 */
import { round2 } from "./format.ts";

export type ReviewTx = {
  tx_date: string;
  tx_type: string;
  status: string;
  amount_php: number | string;
  category_id: string | null;
  description: string | null;
};

export type ReviewCategory = { id: string; name: string; icon: string | null };

export type Ranked = { key: string; label: string; icon: string | null; amount: number; count: number; pct: number };
export type MonthRow = { month: number; income: number; spent: number; net: number };

export type YearReview = {
  year: number;
  /** Months that have passed (12 for a past year), for monthly averages. */
  monthsElapsed: number;
  txCount: number;
  earned: number;
  spent: number;
  saved: number;
  /** saved ÷ earned × 100; null without income. */
  savingsRate: number | null;
  invested: number;
  sold: number;
  /** Debt payments made + utang lent out, and repayments received. */
  debtPaid: number;
  lent: number;
  repaid: number;
  avgMonthlySpend: number;
  topCategories: Ranked[];
  topPlaces: Ranked[];
  mostFrequent: Ranked | null;
  biggestExpense: { date: string; label: string; amount: number } | null;
  months: MonthRow[];
  bestMonth: MonthRow | null;
  worstMonth: MonthRow | null;
  priciestMonth: MonthRow | null;
  /** Days so far in the year with no Paid expense. */
  noSpendDays: number;
};

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Normalizes a description for grouping ("Grab ", "grab" → "grab"). */
const placeKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function rank(map: Map<string, { label: string; icon: string | null; amount: number; count: number }>, total: number, n: number): Ranked[] {
  return [...map.entries()]
    .map(([key, v]) => ({ key, ...v, amount: round2(v.amount), pct: total > 0 ? round2((v.amount / total) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount || b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, n);
}

/**
 * Builds the review. `today` limits "so far" figures (months elapsed, no-spend days) for the
 * current year; a past year counts in full.
 */
export function buildYearReview(year: number, txs: ReviewTx[], categories: ReviewCategory[], today: string): YearReview {
  const prefix = String(year);
  const paid = txs.filter((t) => t.status === "Paid" && t.tx_date.startsWith(prefix));
  const sum = (type: string) => paid.filter((t) => t.tx_type === type).reduce((s, t) => s + Number(t.amount_php), 0);

  const earned = sum("Income");
  const spent = sum("Expense");
  const thisYear = today.startsWith(prefix);
  const future = today < `${prefix}-01-01`;
  const monthsElapsed = future ? 0 : thisYear ? Number(today.slice(5, 7)) : 12;

  const catById = new Map(categories.map((c) => [c.id, c]));
  const byCat = new Map<string, { label: string; icon: string | null; amount: number; count: number }>();
  const byPlace = new Map<string, { label: string; icon: string | null; amount: number; count: number }>();
  const months: MonthRow[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, spent: 0, net: 0 }));
  const spendDays = new Set<string>();
  let biggest: YearReview["biggestExpense"] = null;

  for (const t of paid) {
    const amt = Number(t.amount_php);
    const m = months[Number(t.tx_date.slice(5, 7)) - 1];
    if (t.tx_type === "Income") m.income += amt;
    if (t.tx_type !== "Expense") continue;
    m.spent += amt;
    spendDays.add(t.tx_date);
    const cat = t.category_id ? catById.get(t.category_id) : undefined;
    const ck = cat?.id ?? "none";
    const c = byCat.get(ck) ?? { label: cat?.name ?? "Uncategorized", icon: cat?.icon ?? null, amount: 0, count: 0 };
    c.amount += amt;
    c.count++;
    byCat.set(ck, c);
    const label = t.description?.trim() || cat?.name || "Expense";
    const pk = placeKey(label);
    const p = byPlace.get(pk) ?? { label, icon: cat?.icon ?? null, amount: 0, count: 0 };
    p.amount += amt;
    p.count++;
    byPlace.set(pk, p);
    if (!biggest || amt > biggest.amount) biggest = { date: t.tx_date, label, amount: round2(amt) };
  }
  for (const m of months) {
    m.income = round2(m.income);
    m.spent = round2(m.spent);
    m.net = round2(m.income - m.spent);
  }

  const active = months.slice(0, monthsElapsed).filter((m) => m.income || m.spent);
  const pick = (cmp: (a: MonthRow, b: MonthRow) => number) => (active.length ? [...active].sort(cmp)[0] : null);
  const frequent = [...byPlace.entries()].sort((a, b) => b[1].count - a[1].count || b[1].amount - a[1].amount)[0];

  const daysInYear = isLeap(year) ? 366 : 365;
  const dayOfYear = thisYear
    ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${prefix}-01-01T00:00:00Z`)) / 86_400_000) + 1
    : future
      ? 0
      : daysInYear;
  const spendDaysSoFar = [...spendDays].filter((d) => !thisYear || d <= today).length;

  return {
    year,
    monthsElapsed,
    txCount: paid.length,
    earned: round2(earned),
    spent: round2(spent),
    saved: round2(earned - spent),
    savingsRate: earned > 0 ? round2(((earned - spent) / earned) * 100) : null,
    invested: round2(sum("Investment Buy")),
    sold: round2(sum("Investment Sell")),
    debtPaid: round2(sum("Debt Payment")),
    lent: round2(sum("Lending")),
    repaid: round2(sum("Repayment")),
    avgMonthlySpend: monthsElapsed > 0 ? round2(spent / monthsElapsed) : 0,
    topCategories: rank(byCat, spent, 5),
    topPlaces: rank(byPlace, spent, 5),
    mostFrequent: frequent && frequent[1].count > 1 ? { key: frequent[0], ...frequent[1], amount: round2(frequent[1].amount), pct: 0 } : null,
    biggestExpense: biggest,
    months,
    bestMonth: pick((a, b) => b.net - a.net),
    worstMonth: pick((a, b) => a.net - b.net),
    priciestMonth: pick((a, b) => b.spent - a.spent),
    noSpendDays: Math.max(dayOfYear - spendDaysSoFar, 0),
  };
}

export type Verdict = { tone: "good" | "bad" | "neutral"; text: string };

/** The "feel good or feel bad" lines, best news first. `previous` is last year's review (or null). */
export function verdicts(r: YearReview, previous: YearReview | null): Verdict[] {
  const out: Verdict[] = [];
  const peso = (n: number) => `₱${Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (r.txCount === 0) return [{ tone: "neutral", text: "Nothing logged for this year yet." }];

  if (r.savingsRate !== null) {
    if (r.saved >= 0) {
      const tone = r.savingsRate >= 20 ? "good" : r.savingsRate >= 10 ? "neutral" : "bad";
      out.push({ tone, text: `You kept ${r.savingsRate.toFixed(1)}% of what you earned (${peso(r.saved)}).${r.savingsRate >= 20 ? " That's a strong year." : ""}` });
    } else {
      out.push({ tone: "bad", text: `You spent ${peso(r.saved)} more than you earned.` });
    }
  }
  if (r.invested > 0) out.push({ tone: "good", text: `You put ${peso(r.invested)} into investments.` });
  if (r.debtPaid > 0) out.push({ tone: "good", text: `You paid down ${peso(r.debtPaid)} of debt.` });
  if (previous && previous.txCount > 0 && previous.spent > 0 && r.monthsElapsed > 0) {
    // Compare monthly averages, so a year in progress is fair against a full one.
    const change = ((r.avgMonthlySpend - previous.avgMonthlySpend) / previous.avgMonthlySpend) * 100;
    if (Math.abs(change) >= 1) {
      out.push({
        tone: change < 0 ? "good" : "bad",
        text: `You spent ${Math.abs(change).toFixed(0)}% ${change < 0 ? "less" : "more"} a month than in ${previous.year} (${peso(r.avgMonthlySpend)} vs ${peso(previous.avgMonthlySpend)}).`,
      });
    }
  }
  const top = r.topCategories[0];
  if (top && top.pct >= 30) out.push({ tone: "bad", text: `${top.label} took ${top.pct.toFixed(0)}% of all your spending.` });
  if (r.mostFrequent && r.mostFrequent.count >= 10) {
    out.push({ tone: "neutral", text: `${r.mostFrequent.label}: ${r.mostFrequent.count} times, ${peso(r.mostFrequent.amount)} in total.` });
  }
  if (r.noSpendDays > 0) out.push({ tone: "good", text: `${r.noSpendDays} no-spend day${r.noSpendDays === 1 ? "" : "s"}.` });
  const order = { good: 0, neutral: 1, bad: 2 } as const;
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}

/** What a saved snapshot freezes: balances on the day it was saved + the review totals then. */
export type SnapshotData = {
  version: 1;
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  investments: number;
  investmentGain: number;
  goalsSaved: number;
  goalsTarget: number;
  earned: number;
  spent: number;
  saved: number;
  savingsRate: number | null;
  invested: number;
  topCategories: { label: string; amount: number }[];
};

/** Reads a stored snapshot defensively (it's JSON from the database); null if it isn't one. */
export function parseSnapshot(data: unknown): SnapshotData | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const n = (k: string) => (typeof d[k] === "number" && Number.isFinite(d[k]) ? (d[k] as number) : 0);
  if (typeof d.netWorth !== "number") return null;
  const cats = Array.isArray(d.topCategories) ? d.topCategories : [];
  return {
    version: 1,
    netWorth: n("netWorth"),
    totalAssets: n("totalAssets"),
    totalLiabilities: n("totalLiabilities"),
    investments: n("investments"),
    investmentGain: n("investmentGain"),
    goalsSaved: n("goalsSaved"),
    goalsTarget: n("goalsTarget"),
    earned: n("earned"),
    spent: n("spent"),
    saved: n("saved"),
    savingsRate: typeof d.savingsRate === "number" ? d.savingsRate : null,
    invested: n("invested"),
    topCategories: cats
      .filter((c): c is { label: string; amount: number } => !!c && typeof c.label === "string" && typeof c.amount === "number")
      .slice(0, 5)
      .map((c) => ({ label: c.label.slice(0, 100), amount: c.amount })),
  };
}
