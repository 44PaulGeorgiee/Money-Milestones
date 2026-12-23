import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMoneyMilestones, drillQuery, isRecurringIncomeName, MONEY_DRILL_TEXT, type MilestoneInput, monthlyBudget } from "./money-milestones.ts";

const TODAY = "2026-12-22";
const CATS = [
  { id: "salary", name: "Salary" },
  { id: "biz", name: "Business" },
  { id: "divs", name: "Interest & Dividends" },
  { id: "other", name: "Other Income" },
  { id: "food", name: "Food & Dining" },
];
const SUBS = [{ id: "rent", name: "Rental income" }];

const tx = (tx_date: string, tx_type: string, amount: number, category_id: string | null = null, extra: Partial<MilestoneInput["transactions"][number]> = {}) => ({
  tx_date,
  tx_type,
  status: "Paid",
  amount_php: amount,
  category_id,
  subcategory_id: null,
  ...extra,
});

function base(over: Partial<MilestoneInput> = {}): MilestoneInput {
  return {
    today: TODAY,
    transactions: [],
    categories: CATS,
    subcategories: SUBS,
    accounts: [],
    holdingValuesPhp: [],
    debts: [],
    budgets: [{ month: "2026-12-01", category_id: "food", subcategory_id: null, limit_amount: 20000 }],
    rates: { PHP: 1, USD: 58 },
    ...over,
  };
}

const byKey = (input: MilestoneInput) => Object.fromEntries(computeMoneyMilestones(input).milestones.map((m) => [m.key, m]));

test("empty data never crashes or divides by zero", () => {
  const m = byKey(base({ budgets: [] }));
  for (const k of ["M", "O", "N", "E", "Y"]) {
    assert.equal(m[k].status, "needs-data", k);
    assert.equal(m[k].progressPct, null, k);
  }
  assert.equal(m.N.kpi, 0);
  assert.equal(m.E.kpi, 0);
});

test("M: savings rate and 3-month surplus streak (current month excluded)", () => {
  const t = [
    tx("2026-09-05", "Income", 50000, "salary"),
    tx("2026-09-20", "Expense", 30000, "food"),
    tx("2026-10-05", "Income", 50000, "salary"),
    tx("2026-10-20", "Expense", 45000, "food"),
    tx("2026-11-05", "Income", 50000, "salary"),
    tx("2026-11-20", "Expense", 40000, "food"),
    tx("2026-12-05", "Expense", 90000, "food"), // this month: deficit, doesn't break the streak
    tx("2026-11-21", "Expense", 99999, "food", { status: "Planned" }), // not paid: ignored
    tx("2026-11-22", "Transfer", 5000, null), // not an expense
  ];
  const m = byKey(base({ transactions: t }));
  assert.equal(m.M.kpi, 20); // (50000 - 40000) / 50000
  assert.equal(m.M.status, "achieved");
  assert.equal(m.M.progressPct, 100);
  const broken = byKey(base({ transactions: [...t, tx("2026-10-25", "Expense", 10000, "food")] }));
  assert.equal(broken.M.status, "progress"); // October now a deficit: streak 1
  assert.equal(Math.round(broken.M.progressPct!), 33);
});

test("O: runway uses liquid accounts only, average spending, budget fallback", () => {
  const accounts = [
    { account_type: "Bank", is_archived: false, balance_php: 90000 },
    { account_type: "E-Wallet", is_archived: false, balance_php: 30000 },
    { account_type: "Cash", is_archived: true, balance_php: 50000 }, // archived
    { account_type: "Investment", is_archived: false, balance_php: 500000 }, // excluded
    { account_type: "Credit Card", is_archived: false, balance_php: -8000 }, // excluded
  ];
  const t = [tx("2026-10-10", "Expense", 18000, "food"), tx("2026-11-10", "Expense", 22000, "food")];
  const m = byKey(base({ accounts, transactions: t }));
  assert.equal(m.O.kpi, 6); // 120000 / avg(18000, 22000)
  assert.equal(m.O.status, "achieved");
  // No spending history: falls back to the monthly budget.
  const f = byKey(base({ accounts }));
  assert.equal(f.O.kpi, 6); // 120000 / 20000
  assert.equal(f.O.details[2].text, "your monthly budget");
});

test("N/E: net investment assets, targets follow the budget, no double counting", () => {
  const input = base({
    accounts: [
      { account_type: "Investment", is_archived: false, balance_php: 10000 }, // broker cash
      { account_type: "Investment", is_archived: false, balance_php: -5000 }, // owed to broker
      { account_type: "Bank", is_archived: false, balance_php: 999999 }, // emergency fund: excluded
    ],
    holdingValuesPhp: [150000, "45000", -1],
    debts: [
      { direction: "Debt Owed", remaining_balance: 20000, currency_code: "PHP", counterparty: "SSS", notes: "salary loan #investment AREIT" },
      { direction: "Debt Owed", remaining_balance: 100, currency_code: "USD", counterparty: "Margin #Investment", notes: null },
      { direction: "Debt Owed", remaining_balance: 70000, currency_code: "PHP", counterparty: "Car", notes: null }, // not tagged
      { direction: "Receivable", remaining_balance: 5000, currency_code: "PHP", counterparty: "x #investment", notes: null },
    ],
  });
  const m = byKey(input);
  assert.equal(m.N.kpi, 150000 + 45000 + 10000 - 5000 - 20000 - 5800); // 174200
  assert.equal(m.N.target, 200000);
  assert.equal(m.N.status, "progress");
  assert.equal(m.N.progressPct, 87.1);
  assert.equal(m.E.kpi, 580.67); // 174200 × 4% / 12
  assert.equal(m.E.details[1].value, 6000000); // 20000 × 12 / 0.04
  assert.equal(m.E.status, "progress");
  // Budget changes → targets recalculate.
  const bigger = byKey({ ...input, budgets: [{ month: "2026-12-01", category_id: "food", subcategory_id: null, limit_amount: 15000 }] });
  assert.equal(bigger.N.target, 150000);
  assert.equal(bigger.N.status, "achieved");
});

test("Y: only recurring investment/business net income, consistently over 3 months", () => {
  const months = ["2026-09-15", "2026-10-15", "2026-11-15"];
  const t = months.flatMap((d) => [
    tx(d, "Income", 15000, "divs"),
    tx(d, "Income", 6000, "other", { subcategory_id: "rent" }),
    tx(d, "Income", 80000, "salary"), // excluded
    tx(d, "Income", 50000, "biz"), // gross business revenue: excluded
  ]);
  const m = byKey(base({ transactions: t }));
  assert.equal(m.Y.kpi, 105); // 21000 / 20000
  assert.equal(m.Y.status, "achieved");
  // One weak month → not consistent yet.
  const weak = byKey(base({ transactions: t.filter((x) => !(x.tx_date === "2026-10-15" && x.category_id === "divs")) }));
  assert.equal(weak.Y.status, "progress");
  assert.equal(weak.Y.details[1].value, 2);
});

test("monthly budget: no double counting with subcategory limits, falls back to last month", () => {
  const budgets = [
    { month: "2026-11-01", category_id: "food", subcategory_id: null, limit_amount: 10000 },
    { month: "2026-11-01", category_id: "food", subcategory_id: "groceries", limit_amount: 6000 }, // inside food
    { month: "2026-11-01", category_id: "transport", subcategory_id: "fuel", limit_amount: 3000 }, // no parent limit
    { month: "2027-01-01", category_id: "food", subcategory_id: null, limit_amount: 99999 }, // future
  ];
  assert.deepEqual(monthlyBudget(budgets, "2026-12-01"), { amount: 13000, month: "2026-11-01" });
  assert.deepEqual(monthlyBudget([], "2026-12-01"), { amount: 0, month: null });
});

test("recurring income names", () => {
  for (const n of ["Interest & Dividends", "Rental income", "REIT distribution", "Business net profit"]) assert.ok(isRecurringIncomeName(n), n);
  for (const n of ["Salary", "Business", "Freelance", "Bonus & 13th Month", "Gifts Received", null]) assert.ok(!isRecurringIncomeName(n), String(n));
});

test("each tile opens the transactions it was calculated from", () => {
  const all = computeMoneyMilestones(base()).milestones;
  const q = (k: string) => {
    const m = all.find((x) => x.key === k)!;
    return Object.fromEntries(new URLSearchParams(drillQuery(m.key, m.drill).slice(1)));
  };
  // Margin: last 6 complete months of paid income + expenses.
  assert.deepEqual(q("M"), { type: "Income,Expense", status: "Paid", from: "2026-06-01", to: "2026-11-30", ctx: "money-M" });
  // Optionality: the 3 months of expenses the average uses.
  assert.deepEqual(q("O"), { type: "Expense", status: "Paid", from: "2026-09-01", to: "2026-11-30", ctx: "money-O" });
  // Net assets / Equity: investment buys and sells.
  assert.equal(q("N").type, "Investment Buy,Investment Sell");
  assert.equal(q("E").ctx, "money-E");
  // Your terms: only the recurring-income categories and subcategories.
  assert.deepEqual(q("Y"), { type: "Income", status: "Paid", from: "2026-09-01", to: "2026-11-30", category: "divs,sub:rent", ctx: "money-Y" });
  // No recurring categories at all: show all income for the period rather than nothing.
  const none = computeMoneyMilestones(base({ categories: [{ id: "salary", name: "Salary" }], subcategories: [] })).milestones.find((m) => m.key === "Y")!;
  assert.equal(none.drill.categories, undefined);
  for (const m of all) assert.ok(MONEY_DRILL_TEXT[m.key].body.length > 0);
});

test("monthly budget = Needs + Wants; Savings targets and lines inside a group line don't count", () => {
  const budgets = [
    { month: "2026-12-01", budget_group: "Needs", category_id: null, subcategory_id: null, limit_amount: 25000 },
    { month: "2026-12-01", budget_group: "Needs", category_id: "food", subcategory_id: null, limit_amount: 9000 }, // inside Needs
    { month: "2026-12-01", budget_group: "Wants", category_id: "shop", subcategory_id: null, limit_amount: 5000 },
    { month: "2026-12-01", budget_group: "Savings", category_id: null, subcategory_id: null, limit_amount: 10000 }, // a target
  ];
  assert.deepEqual(monthlyBudget(budgets, "2026-12-01"), { amount: 30000, month: "2026-12-01" });
});
