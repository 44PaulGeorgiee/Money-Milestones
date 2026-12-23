import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultBudgetGroup, groupOf, groupTotals } from "./budget-groups.ts";

test("default groups match the migration", () => {
  assert.equal(defaultBudgetGroup("Food & Dining"), "Needs");
  assert.equal(defaultBudgetGroup("Housing"), "Needs");
  assert.equal(defaultBudgetGroup("Shopping"), "Wants");
  assert.equal(defaultBudgetGroup("Emergency Fund"), "Savings");
  assert.equal(defaultBudgetGroup("MP2"), "Savings");
  assert.equal(groupOf({ name: "Shopping", budget_group: "Needs" }), "Needs");
  assert.equal(groupOf({ name: "Shopping", budget_group: null }), "Wants");
});

test("group totals never double count", () => {
  const t = groupTotals([
    { budget_group: "Needs", category_id: null, subcategory_id: null, limit_amount: 20000, actual_spent: 15000 },
    { budget_group: "Needs", category_id: "food", subcategory_id: null, limit_amount: 8000, actual_spent: 6000 }, // inside Needs line
    { budget_group: "Wants", category_id: "shop", subcategory_id: null, limit_amount: 3000, actual_spent: 1000 },
    { budget_group: "Wants", category_id: "shop", subcategory_id: "clothes", limit_amount: 1000, actual_spent: 500 }, // inside Shopping
    { budget_group: "Wants", category_id: "fun", subcategory_id: "movies", limit_amount: 500, actual_spent: "200" }, // no parent line
    { budget_group: "Savings", category_id: null, subcategory_id: null, limit_amount: 5000, actual_spent: 6000 },
  ]);
  assert.deepEqual(t.Needs, { limit: 20000, actual: 15000, lines: 1 });
  assert.deepEqual(t.Wants, { limit: 3500, actual: 1200, lines: 2 });
  assert.deepEqual(t.Savings, { limit: 5000, actual: 6000, lines: 1 });
  // Rows from a database without the migration: group comes from the category.
  const legacy = groupTotals([{ category_id: "food", subcategory_id: null, limit_amount: 100 }], () => "Needs");
  assert.equal(legacy.Needs.limit, 100);
});
