/**
 * Needs / Wants / Savings budget groups (migration 20261224000100_budget_groups.sql).
 * `defaultBudgetGroup` mirrors the SQL function `default_budget_group`, so the
 * app shows the same groups before the migration has run.
 */
export const BUDGET_GROUPS = ["Needs", "Wants", "Savings"] as const;
export type BudgetGroup = (typeof BUDGET_GROUPS)[number];

export const BUDGET_GROUP_HINT: Record<BudgetGroup, string> = {
  Needs: "Essentials: food, transport, bills, housing, health",
  Wants: "Nice-to-haves: shopping, eating out, entertainment, travel",
  Savings: "Money set aside: savings categories and investment buys",
};

const NEEDS = new Set(["Food & Dining", "Transportation", "Bills & Utilities", "Housing", "Health", "Education", "Fees & Charges"]);

export function defaultBudgetGroup(name: string): BudgetGroup {
  if (NEEDS.has(name)) return "Needs";
  if (/(saving|emergency|invest|retire|mp2|sinking)/i.test(name)) return "Savings";
  return "Wants";
}

export function isBudgetGroup(v: unknown): v is BudgetGroup {
  return typeof v === "string" && (BUDGET_GROUPS as readonly string[]).includes(v);
}

/** A category's group: its saved one, else the default for its name. */
export function groupOf(c: { name: string; budget_group?: string | null }): BudgetGroup {
  return isBudgetGroup(c.budget_group) ? c.budget_group : defaultBudgetGroup(c.name);
}

type BudgetLine = {
  budget_group?: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  limit_amount: number | string;
  actual_spent?: number | string;
};

/**
 * Totals per group without double counting: a whole-group line wins; without
 * one, category lines count, plus subcategory lines whose category has no line.
 * `groupOfCategory` resolves a line's group when the row has none (database not
 * migrated yet).
 */
export function groupTotals(
  rows: BudgetLine[],
  groupOfCategory: (categoryId: string) => BudgetGroup = () => "Wants",
): Record<BudgetGroup, { limit: number; actual: number; lines: number }> {
  const out = Object.fromEntries(BUDGET_GROUPS.map((g) => [g, { limit: 0, actual: 0, lines: 0 }])) as Record<
    BudgetGroup,
    { limit: number; actual: number; lines: number }
  >;
  const g = (r: BudgetLine): BudgetGroup =>
    isBudgetGroup(r.budget_group) ? r.budget_group : r.category_id ? groupOfCategory(r.category_id) : "Wants";
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const wholeGroup = new Set(rows.filter((r) => !r.category_id).map(g));
  const wholeCategory = new Set(rows.filter((r) => r.category_id && !r.subcategory_id).map((r) => r.category_id));
  for (const r of rows) {
    const grp = g(r);
    const counts = !r.category_id || (!wholeGroup.has(grp) && (!r.subcategory_id || !wholeCategory.has(r.category_id)));
    if (!counts) continue;
    out[grp].limit += n(r.limit_amount);
    out[grp].actual += n(r.actual_spent);
    out[grp].lines += 1;
  }
  for (const k of BUDGET_GROUPS) {
    out[k].limit = Math.round(out[k].limit * 100) / 100;
    out[k].actual = Math.round(out[k].actual * 100) / 100;
  }
  return out;
}
