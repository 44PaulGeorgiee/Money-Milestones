import assert from "node:assert/strict";
import { test } from "node:test";
import { buildYearReview, verdicts, type ReviewTx } from "./year-review.ts";

const cats = [
  { id: "food", name: "Food & Dining", icon: "🍜" },
  { id: "trans", name: "Transportation", icon: "🚗" },
  { id: "sal", name: "Salary", icon: "💼" },
];
const tx = (tx_date: string, tx_type: string, amount: number, category_id: string | null = null, description: string | null = null, status = "Paid"): ReviewTx => ({
  tx_date,
  tx_type,
  status,
  amount_php: amount,
  category_id,
  description,
});

const data: ReviewTx[] = [
  tx("2026-01-15", "Income", 23000, "sal", "Salary"),
  tx("2026-01-30", "Income", 23000, "sal", "Salary"),
  tx("2026-01-02", "Expense", 320, "trans", "Grab"),
  tx("2026-01-05", "Expense", 280, "trans", "grab "),
  tx("2026-01-05", "Expense", 1500, "food", "Jollibee"),
  tx("2026-02-14", "Expense", 9000, "food", "Valentine's dinner"),
  tx("2026-02-15", "Income", 23000, "sal", "Salary"),
  tx("2026-03-01", "Investment Buy", 5000, null, "Bought AREIT"),
  tx("2026-03-02", "Debt Payment", 2000, null, "Card"),
  tx("2026-03-03", "Expense", 999, "food", "Planned thing", "Planned"),
  tx("2026-03-04", "Transfer", 7000, null, "to savings"),
  tx("2025-12-31", "Expense", 99999, "food", "Last year"),
];

test("totals count Paid entries of the year only", () => {
  const r = buildYearReview(2026, data, cats, "2026-12-31");
  assert.equal(r.earned, 69000);
  assert.equal(r.spent, 11100);
  assert.equal(r.saved, 57900);
  assert.equal(r.savingsRate, 83.91);
  assert.equal(r.invested, 5000);
  assert.equal(r.debtPaid, 2000);
  assert.equal(r.txCount, 10, "planned excluded; transfer counted as an entry but not as spending");
  assert.equal(r.monthsElapsed, 12);
  assert.equal(r.avgMonthlySpend, 925);
});

test("top categories, places (grouped ignoring case/spaces), biggest expense, months", () => {
  const r = buildYearReview(2026, data, cats, "2026-12-31");
  assert.deepEqual(r.topCategories.map((c) => [c.label, c.amount, c.count]), [["Food & Dining", 10500, 2], ["Transportation", 600, 2]]);
  assert.equal(r.topCategories[0].pct, 94.59);
  assert.deepEqual(r.topPlaces[0], { key: "valentine's dinner", label: "Valentine's dinner", icon: "🍜", amount: 9000, count: 1, pct: 81.08 });
  assert.equal(r.mostFrequent?.label, "Grab");
  assert.equal(r.mostFrequent?.count, 2);
  assert.deepEqual(r.biggestExpense, { date: "2026-02-14", label: "Valentine's dinner", amount: 9000 });
  assert.equal(r.bestMonth?.month, 1);
  assert.equal(r.priciestMonth?.month, 2);
  assert.equal(r.worstMonth?.month, 2, "March has no income or spending, so it is not ranked");
  assert.equal(r.noSpendDays, 365 - 3);
});

test("a year in progress counts so far; empty and future years are safe", () => {
  const r = buildYearReview(2026, data, cats, "2026-02-20");
  assert.equal(r.monthsElapsed, 2);
  assert.equal(r.noSpendDays, 51 - 3);
  const empty = buildYearReview(2030, [], cats, "2026-02-20");
  assert.equal(empty.monthsElapsed, 0);
  assert.equal(empty.savingsRate, null);
  assert.equal(empty.avgMonthlySpend, 0);
  assert.equal(empty.noSpendDays, 0);
  assert.deepEqual(verdicts(empty, null), [{ tone: "neutral", text: "Nothing logged for this year yet." }]);
});

test("verdicts: good news first, then the hard truths", () => {
  const r = buildYearReview(2026, data, cats, "2026-12-31");
  const prev = buildYearReview(2025, data, cats, "2026-12-31");
  const v = verdicts(r, prev);
  assert.equal(v[0].tone, "good");
  assert.match(v.map((x) => x.text).join("\n"), /kept 83\.9% of what you earned/);
  assert.match(v.map((x) => x.text).join("\n"), /Food & Dining took 95% of all your spending/);
  assert.ok(v.some((x) => x.tone === "good" && /less a month than in 2025/.test(x.text)));
  assert.equal(v.at(-1)!.tone, "bad");
  const overspent = verdicts(buildYearReview(2026, [tx("2026-01-01", "Income", 100), tx("2026-01-02", "Expense", 300)], cats, "2026-12-31"), null);
  assert.equal(overspent.find((x) => /more than you earned/.test(x.text))?.tone, "bad");
});
