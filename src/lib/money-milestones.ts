/**
 * MONEY milestones for the Savings section (/goals). Pure and tested
 * (money-milestones.test.ts). Reads shared data only; every figure is PHP.
 *
 *   M  Margin        savings rate; achieved after 3 complete months in a row with a surplus
 *   O  Optionality   runway = liquid reserves / monthly essential expenses; achieved at 6 months
 *   N  Net assets    net investment assets; achieved at 10 × monthly budget
 *   E  Equity rich   estimated 4% withdrawal ÷ 12; achieved when it covers the monthly budget
 *   Y  Your terms    actual recurring investment/business net income; achieved when it covers
 *                    the monthly budget in each of the last 3 complete months
 *
 * Each milestone is computed on its own. No amount feeds two buckets:
 * liquid reserves are Cash/Bank/E-Wallet balances only; investments are
 * holdings plus Investment-account balances only; savings goals are earmarks
 * of wallet money, so they are never added on top.
 */
import { addDays, addMonths, monthStart } from "./dates.ts";
import { toPhpStrict, type RateMap } from "./finance.ts";
import { round2 } from "./format.ts";
import { groupOf, groupTotals } from "./budget-groups.ts";

export const MARGIN_STREAK_MONTHS = 3;
export const RUNWAY_TARGET_MONTHS = 6;
export const NET_ASSETS_MULTIPLE = 10;
export const WITHDRAWAL_RATE = 0.04;
export const RECURRING_MONTHS = 3;
/** Months of history used for averages and the consistency count. */
export const HISTORY_MONTHS = 6;

/** Account types that count as accessible cash and savings. */
export const LIQUID_ACCOUNT_TYPES = ["Cash", "Bank", "E-Wallet"] as const;

/** A Debt Owed record is investment-related when its notes or name carry this tag. */
export const INVESTMENT_DEBT_TAG = "#investment";

/**
 * Income that counts as recurring investment or business NET income, by the
 * name of its category or subcategory. Salaries, bonuses, freelance pay, gifts
 * and plain "Business" (gross revenue) are not matched.
 */
const RECURRING_INCOME = /dividend|interest|rent(al)?\b|royalt|passive|coupon|distribution|business (net|profit)|net business|profit share/i;

export function isRecurringIncomeName(name: string | null | undefined): boolean {
  return Boolean(name && RECURRING_INCOME.test(name));
}

export type MilestoneStatus = "achieved" | "progress" | "not-started" | "needs-data";

export type Milestone = {
  key: "M" | "O" | "N" | "E" | "Y";
  title: string;
  subtitle: string;
  kpiLabel: string;
  /** Raw KPI value: % for M and Y, months for O, PHP for N and E; null when it can't be computed. */
  kpi: number | null;
  kpiUnit: "pct" | "months" | "php";
  targetLabel: string;
  /** Target in the KPI's unit; null when it needs data (e.g. no monthly budget). */
  target: number | null;
  /** 0–100, capped; null when it can't be computed. */
  progressPct: number | null;
  status: MilestoneStatus;
  /** Short facts shown under the KPI. */
  details: { label: string; value: number | null; unit: "pct" | "months" | "php" | "count" | "text"; text?: string }[];
  /** Why it's missing data, or a caveat. */
  note: string | null;
  /** Transactions behind the number (for /transactions). */
  drill: Drill;
};

/** A Transactions filter that shows the records a milestone was calculated from. */
export type Drill = {
  types: string[];
  status: "Paid";
  from?: string;
  to?: string;
  categories?: string[];
  subcategories?: string[];
};

/** What the Transactions list shows when opened from a milestone (`ctx=money-<key>`). */
export const MONEY_DRILL_TEXT: Record<Milestone["key"], { title: string; body: string }> = {
  M: {
    title: "Margin · Financial surplus",
    body: "Paid income and expenses for the last 6 complete months. Each month's surplus is income minus expenses; the savings rate is surplus ÷ income. Transfers, debt and investment entries don't count.",
  },
  O: {
    title: "Optionality · Financial runway",
    body: "Paid expenses from the last 3 complete months: their monthly average is your essential expenses. Runway = Cash, Bank and E-Wallet balances (see Wallets) ÷ that average.",
  },
  N: {
    title: "Net assets · Investment accumulation",
    body: "Your investment buys and sells. Net investment assets = holdings at today's value (see Investments) + cash in investment accounts − debts tagged #investment.",
  },
  E: {
    title: "Equity rich · Potential investment income",
    body: "Your investment buys and sells. Estimated monthly withdrawal = net investment assets × 4% ÷ 12. An estimate, not guaranteed income.",
  },
  Y: {
    title: "Your terms · Recurring income",
    body: "Paid income from dividends, interest, rental or net business profit over the last 3 complete months. Salary and gross business revenue are excluded. Coverage = monthly average ÷ monthly budget.",
  },
};

export function drillQuery(key: Milestone["key"], d: Drill): string {
  const sp = new URLSearchParams();
  sp.set("type", d.types.join(","));
  sp.set("status", d.status);
  if (d.from) sp.set("from", d.from);
  if (d.to) sp.set("to", d.to);
  // Categories and subcategories travel as one value (`id,sub:id`) so the Category filter can show it.
  const cats = [...(d.categories ?? []), ...(d.subcategories ?? []).map((id) => `sub:${id}`)];
  if (cats.length) sp.set("category", cats.join(","));
  sp.set("ctx", `money-${key}`);
  return `?${sp.toString()}`;
}

export type MonthRow = { month: string; income: number; expenses: number; surplus: number; ratePct: number | null; recurring: number };

export type MilestoneInput = {
  today: string;
  transactions: {
    tx_date: string;
    tx_type: string;
    status: string;
    amount_php: number | string;
    category_id: string | null;
    subcategory_id: string | null;
  }[];
  categories: { id: string; name: string; budget_group?: string | null }[];
  subcategories: { id: string; name: string }[];
  accounts: { account_type: string; is_archived: boolean; balance_php: number | string }[];
  /** Holding market values in PHP (already at today's rate). */
  holdingValuesPhp: (number | string)[];
  debts: { direction: string; remaining_balance: number | string; currency_code: string; counterparty: string; notes: string | null }[];
  budgets: { month: string; budget_group?: string | null; category_id: string | null; subcategory_id: string | null; limit_amount: number | string }[];
  rates: RateMap;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const cap = (pct: number) => Math.max(0, Math.min(100, round2(pct)));

/**
 * Monthly budget for a month: Needs + Wants limits (a Savings target is not
 * spending), counted once each — a whole-group line wins over its category
 * lines, and a subcategory line only counts when its category has none. Falls
 * back to the latest earlier month that has budgets.
 */
export function monthlyBudget(
  budgets: MilestoneInput["budgets"],
  month: string,
  categories: MilestoneInput["categories"] = [],
): { amount: number; month: string | null } {
  const months = [...new Set(budgets.map((b) => monthStart(b.month)))].filter((m) => m <= month).sort();
  const use = months.at(-1);
  if (!use) return { amount: 0, month: null };
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = groupTotals(
    budgets.filter((b) => monthStart(b.month) === use),
    (id) => {
      const c = byId.get(id);
      return c ? groupOf(c) : "Wants";
    },
  );
  return { amount: round2(totals.Needs.limit + totals.Wants.limit), month: use };
}

/** Paid Income/Expense per month, oldest first: `HISTORY_MONTHS` complete months plus the current one. */
export function monthRows(input: Pick<MilestoneInput, "today" | "transactions" | "categories" | "subcategories">): MonthRow[] {
  const current = monthStart(input.today);
  const months = Array.from({ length: HISTORY_MONTHS + 1 }, (_, i) => addMonths(current, i - HISTORY_MONTHS));
  const catName = new Map(input.categories.map((c) => [c.id, c.name]));
  const subName = new Map(input.subcategories.map((c) => [c.id, c.name]));
  const rows = new Map(months.map((m) => [m, { month: m, income: 0, expenses: 0, recurring: 0 }]));
  for (const t of input.transactions) {
    if (t.status !== "Paid") continue;
    const row = rows.get(monthStart(t.tx_date));
    if (!row) continue;
    const amt = num(t.amount_php);
    if (t.tx_type === "Income") {
      row.income += amt;
      const recurring =
        isRecurringIncomeName(t.subcategory_id ? subName.get(t.subcategory_id) : null) ||
        isRecurringIncomeName(t.category_id ? catName.get(t.category_id) : null);
      if (recurring) row.recurring += amt;
    } else if (t.tx_type === "Expense") {
      row.expenses += amt;
    }
  }
  return months.map((m) => {
    const r = rows.get(m)!;
    const income = round2(r.income);
    const expenses = round2(r.expenses);
    const surplus = round2(income - expenses);
    return { month: m, income, expenses, surplus, ratePct: income > 0 ? round2((surplus / income) * 100) : null, recurring: round2(r.recurring) };
  });
}

function statusFor(progress: number | null, achieved: boolean, started: boolean): MilestoneStatus {
  if (progress === null) return "needs-data";
  if (achieved) return "achieved";
  return started ? "progress" : "not-started";
}

export function computeMoneyMilestones(input: MilestoneInput): { milestones: Milestone[]; budget: { amount: number; month: string | null }; months: MonthRow[] } {
  const current = monthStart(input.today);
  const budget = monthlyBudget(input.budgets, current, input.categories);
  const B = budget.amount > 0 ? budget.amount : null;
  const rows = monthRows(input);
  const complete = rows.slice(0, -1); // oldest → newest, current month excluded
  const lastDay = addDays(current, -1); // end of the last complete month
  const investDrill: Drill = { types: ["Investment Buy", "Investment Sell"], status: "Paid" };
  const recurringCats = input.categories.filter((c) => isRecurringIncomeName(c.name)).map((c) => c.id);
  const recurringSubs = input.subcategories.filter((c) => isRecurringIncomeName(c.name)).map((c) => c.id);
  const thisMonth = rows.at(-1)!;
  const hasActivity = (r: MonthRow) => r.income > 0 || r.expenses > 0;

  // ---- M: Margin -------------------------------------------------------------
  let streak = 0;
  for (let i = complete.length - 1; i >= 0 && complete[i].surplus > 0; i--) streak++;
  const lastComplete = complete.at(-1)!;
  const anyHistory = complete.some(hasActivity) || hasActivity(thisMonth);
  const positiveMonths = complete.filter((r) => r.surplus > 0).length;
  const margin: Milestone = {
    key: "M",
    title: "Margin",
    subtitle: "Financial surplus",
    kpiLabel: `Savings rate (${monthLabelShort(lastComplete.month)})`,
    kpi: lastComplete.ratePct,
    kpiUnit: "pct",
    targetLabel: `Surplus ${MARGIN_STREAK_MONTHS} months in a row`,
    target: MARGIN_STREAK_MONTHS,
    progressPct: anyHistory ? cap((Math.min(streak, MARGIN_STREAK_MONTHS) / MARGIN_STREAK_MONTHS) * 100) : null,
    status: statusFor(anyHistory ? 0 : null, streak >= MARGIN_STREAK_MONTHS, streak > 0),
    details: [
      { label: "Surplus last month", value: lastComplete.surplus, unit: "php" },
      { label: "Months in a row", value: streak, unit: "count" },
      { label: `Surplus months (last ${HISTORY_MONTHS})`, value: positiveMonths, unit: "count" },
      { label: "This month so far", value: thisMonth.ratePct, unit: "pct" },
    ],
    drill: { types: ["Income", "Expense"], status: "Paid", from: complete[0].month, to: lastDay },
    note: anyHistory ? (lastComplete.income > 0 ? null : "No income recorded last month, so its savings rate can't be worked out.") : "Record paid income and expenses to track your surplus.",
  };

  // ---- O: Optionality --------------------------------------------------------
  const liquid = round2(
    input.accounts
      .filter((a) => !a.is_archived && (LIQUID_ACCOUNT_TYPES as readonly string[]).includes(a.account_type))
      .reduce((s, a) => s + Math.max(num(a.balance_php), 0), 0),
  );
  const recentSpend = complete.slice(-RECURRING_MONTHS).filter((r) => r.expenses > 0);
  const avgSpend = recentSpend.length ? round2(recentSpend.reduce((s, r) => s + r.expenses, 0) / recentSpend.length) : 0;
  const essential = avgSpend > 0 ? avgSpend : (B ?? 0);
  const essentialBasis = avgSpend > 0 ? `average spending, last ${recentSpend.length} month${recentSpend.length === 1 ? "" : "s"}` : B ? "your monthly budget" : null;
  const runway = essential > 0 ? round2(liquid / essential) : null;
  const optionality: Milestone = {
    key: "O",
    title: "Optionality",
    subtitle: "Financial security",
    kpiLabel: "Financial runway",
    kpi: runway,
    kpiUnit: "months",
    targetLabel: `${RUNWAY_TARGET_MONTHS} months of essential expenses`,
    target: RUNWAY_TARGET_MONTHS,
    progressPct: runway === null ? null : cap((runway / RUNWAY_TARGET_MONTHS) * 100),
    status: statusFor(runway, (runway ?? 0) >= RUNWAY_TARGET_MONTHS, liquid > 0),
    details: [
      { label: "Liquid reserves", value: liquid, unit: "php" },
      { label: "Essential expenses / month", value: essential || null, unit: "php" },
      { label: "Based on", value: null, unit: "text", text: essentialBasis ?? "—" },
    ],
    drill: { types: ["Expense"], status: "Paid", from: complete.at(-RECURRING_MONTHS)!.month, to: lastDay },
    note:
      runway === null
        ? "Record a month of expenses or set a monthly budget to work out your runway."
        : "Cash, bank and e-wallet balances only; investments are excluded.",
  };

  // ---- N: Net assets ---------------------------------------------------------
  const holdings = input.holdingValuesPhp.reduce<number>((s, v) => s + Math.max(num(v), 0), 0);
  const investAccounts = input.accounts.filter((a) => !a.is_archived && a.account_type === "Investment");
  const brokerCash = investAccounts.reduce((s, a) => s + Math.max(num(a.balance_php), 0), 0);
  const brokerOwed = investAccounts.reduce((s, a) => s + Math.max(-num(a.balance_php), 0), 0);
  let unconvertedDebt = 0;
  const taggedDebt = input.debts
    .filter((d) => d.direction === "Debt Owed" && `${d.counterparty} ${d.notes ?? ""}`.toLowerCase().includes(INVESTMENT_DEBT_TAG))
    .reduce((s, d) => {
      const php = toPhpStrict(num(d.remaining_balance), d.currency_code, input.rates);
      if (php === null) unconvertedDebt++;
      return s + (php ?? 0);
    }, 0);
  const investLiabilities = round2(brokerOwed + taggedDebt);
  const netInvest = round2(holdings + brokerCash - investLiabilities);
  const netTarget = B ? round2(B * NET_ASSETS_MULTIPLE) : null;
  const netAssets: Milestone = {
    key: "N",
    title: "Net assets",
    subtitle: "Investment accumulation",
    kpiLabel: "Net investment assets",
    kpi: netInvest,
    kpiUnit: "php",
    targetLabel: `${NET_ASSETS_MULTIPLE}× monthly budget`,
    target: netTarget,
    progressPct: netTarget ? cap((netInvest / netTarget) * 100) : null,
    status: statusFor(netTarget ? 0 : null, netTarget !== null && netInvest >= netTarget, netInvest > 0),
    details: [
      { label: "Holdings (today's value)", value: round2(holdings), unit: "php" },
      { label: "Cash in investment accounts", value: round2(brokerCash), unit: "php" },
      { label: "Investment liabilities", value: investLiabilities, unit: "php" },
    ],
    drill: investDrill,
    note: !netTarget
      ? "Set a monthly budget to get a target."
      : unconvertedDebt
        ? `${unconvertedDebt} tagged debt has no exchange rate and was left out.`
        : `Debts count here when tagged ${INVESTMENT_DEBT_TAG} in their notes.`,
  };

  // ---- E: Equity rich --------------------------------------------------------
  const eligible = Math.max(netInvest, 0);
  const withdrawal = round2((eligible * WITHDRAWAL_RATE) / 12);
  const portfolioTarget = B ? round2((B * 12) / WITHDRAWAL_RATE) : null;
  const equity: Milestone = {
    key: "E",
    title: "Equity rich",
    subtitle: "Potential investment income",
    kpiLabel: "Estimated monthly withdrawal",
    kpi: withdrawal,
    kpiUnit: "php",
    targetLabel: "Covers 100% of monthly budget",
    target: B,
    progressPct: B ? cap((withdrawal / B) * 100) : null,
    status: statusFor(B ? 0 : null, B !== null && withdrawal >= B, withdrawal > 0),
    details: [
      { label: "Eligible portfolio", value: round2(eligible), unit: "php" },
      { label: "Target portfolio", value: portfolioTarget, unit: "php" },
    ],
    drill: investDrill,
    note: B
      ? `Estimated income at a ${WITHDRAWAL_RATE * 100}% yearly withdrawal, not guaranteed.`
      : "Set a monthly budget to get a target. Estimated income, not guaranteed.",
  };

  // ---- Y: Your terms ---------------------------------------------------------
  const recent = complete.slice(-RECURRING_MONTHS);
  const avgRecurring = round2(recent.reduce((s, r) => s + r.recurring, 0) / RECURRING_MONTHS);
  const coverage = B ? round2((avgRecurring / B) * 100) : null;
  const allCovered = B !== null && recent.length === RECURRING_MONTHS && recent.every((r) => r.recurring >= B);
  const coveredMonths = B ? recent.filter((r) => r.recurring >= B).length : 0;
  const yourTerms: Milestone = {
    key: "Y",
    title: "Your terms",
    subtitle: "Actual financial independence",
    kpiLabel: "Recurring income coverage",
    kpi: coverage,
    kpiUnit: "pct",
    targetLabel: `100% of budget, ${RECURRING_MONTHS} months in a row`,
    target: 100,
    progressPct: coverage === null ? null : cap(coverage),
    status: statusFor(coverage, allCovered, avgRecurring > 0),
    details: [
      { label: `Recurring income / month (avg ${RECURRING_MONTHS})`, value: avgRecurring, unit: "php" },
      { label: "Months fully covered", value: coveredMonths, unit: "count" },
    ],
    drill: {
      types: ["Income"],
      status: "Paid",
      from: recent[0].month,
      to: lastDay,
      // Nothing matches: no category filter, so the list shows all income for the period.
      ...(recurringCats.length || recurringSubs.length ? { categories: recurringCats, subcategories: recurringSubs } : {}),
    },
    note: B
      ? "Counts income in categories like Interest & Dividends, rental or net business profit. Salary and gross business revenue are excluded."
      : "Set a monthly budget to get a target.",
  };

  return { milestones: [margin, optionality, netAssets, equity, yourTerms], budget, months: rows };
}

function monthLabelShort(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-PH", { month: "short", year: "numeric", timeZone: "UTC" });
}
