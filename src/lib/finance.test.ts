import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetHealth, categorySummary, computeKpis, rateMap } from "./finance.ts";

const rates = rateMap([
  { code: "PHP", fx_rate_to_php: 1 },
  { code: "USD", fx_rate_to_php: 58.5 },
]);

// Minimal rows: only the fields computeKpis reads (cast keeps the fixture short).
const bal = (balance_php: number, is_archived = false) => ({ balance_php, is_archived }) as never;
const tx = (tx_type: string, amount_php: number, status = "Paid") => ({ tx_type, amount_php, status }) as never;

test("computeKpis: assets, liabilities and net worth", () => {
  const k = computeKpis({
    balances: [bal(85000), bal(3500), bal(-9800)], // two wallets + a credit card owing ₱9,800
    holdings: [{ market_value_php: 20000 }],
    debts: [
      { direction: "Receivable", remaining_balance: 3500, currency_code: "PHP" },
      { direction: "Debt Owed", remaining_balance: 100, currency_code: "USD" }, // ₱5,850
    ],
    goals: [],
    monthTransactions: [],
    rates,
  });
  assert.equal(k.totalAssets, 85000 + 3500 + 20000 + 3500);
  assert.equal(k.totalLiabilities, 9800 + 5850);
  assert.equal(k.netWorth, 112000 - 15650);
  assert.equal(k.totalInvestments, 20000);
});

test("computeKpis: archived accounts are excluded (archiving requires a zero balance)", () => {
  const k = computeKpis({ balances: [bal(1000), bal(0, true)], holdings: [], debts: [], goals: [], monthTransactions: [], rates });
  assert.equal(k.totalAssets, 1000);
});

test("computeKpis: monthly figures count only Paid income/expense, not transfers or planned items", () => {
  const k = computeKpis({
    balances: [],
    holdings: [],
    debts: [],
    goals: [],
    monthTransactions: [
      tx("Income", 30000),
      tx("Expense", 320),
      tx("Expense", 999, "Planned"),
      tx("Expense", 500, "Pending"),
      tx("Transfer", 2000),
      tx("Debt Payment", 5000),
      tx("Lending", 1500),
      tx("Investment Buy", 10000),
    ],
    rates,
  });
  assert.equal(k.monthlyIncome, 30000);
  assert.equal(k.monthlyExpenses, 320);
  assert.equal(k.monthlyNet, 29680);
});

test("computeKpis: money sums are rounded to centavos (no float drift)", () => {
  const k = computeKpis({
    balances: [bal(0.1), bal(0.2)],
    holdings: [],
    debts: [],
    goals: [],
    monthTransactions: [tx("Expense", 0.1), tx("Expense", 0.2)],
    rates,
  });
  assert.equal(k.totalAssets, 0.3);
  assert.equal(k.monthlyExpenses, 0.3);
});

test("computeKpis: goal progress caps over-saved goals and ignores archived ones", () => {
  const k = computeKpis({
    balances: [],
    holdings: [],
    debts: [],
    goals: [
      { status: "Active", current_saved: 5000, target_amount: 10000 },
      { status: "Completed", current_saved: 12000, target_amount: 10000 }, // counts as 10,000
      { status: "Archived", current_saved: 0, target_amount: 50000 },
    ],
    monthTransactions: [],
    rates,
  });
  assert.equal(k.goalsProgressPct, 75);
  const none = computeKpis({ balances: [], holdings: [], debts: [], goals: [], monthTransactions: [], rates });
  assert.equal(none.goalsProgressPct, null, "no goals shows a dash, not 0% or NaN");
});

test("budgetHealth thresholds match the budget_status view (80% near, over 100%)", () => {
  assert.equal(budgetHealth(1000, 799), "On Track");
  assert.equal(budgetHealth(1000, 800), "Near Limit");
  assert.equal(budgetHealth(1000, 1000), "Near Limit");
  assert.equal(budgetHealth(1000, 1000.01), "Over Budget");
});

test("categorySummary groups Paid expenses only", () => {
  const rows = categorySummary(
    [
      { tx_type: "Expense", status: "Paid", category_id: "food", amount_php: 300 },
      { tx_type: "Expense", status: "Paid", category_id: "food", amount_php: 100 },
      { tx_type: "Expense", status: "Planned", category_id: "food", amount_php: 999 },
      { tx_type: "Income", status: "Paid", category_id: "salary", amount_php: 30000 },
      { tx_type: "Expense", status: "Paid", category_id: null, amount_php: 100 },
    ],
    [{ id: "food", name: "Food", icon: null }],
  );
  assert.deepEqual(
    rows.map((r) => [r.name, r.amount, r.count]),
    [
      ["Food", 400, 2],
      ["Uncategorized", 100, 1],
    ],
  );
});
