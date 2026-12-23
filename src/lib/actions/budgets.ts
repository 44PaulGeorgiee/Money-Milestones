"use server";

import { requireUser } from "../data";
import { parseMonthParam } from "../dates";
import { BUDGET_GROUPS } from "../budget-groups";
import { type ActionResult, dbError, fail, FieldError, num, ok, oneOf, refreshApp, run, str, uuid } from "./helpers";

export async function saveBudget(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const month = parseMonthParam(str(fd, "month"));
    if (!month) throw new FieldError("Choose a month");
    const categoryId = uuid(fd, "category_id");
    const row = {
      month,
      budget_group: oneOf(fd, "budget_group", BUDGET_GROUPS),
      // No category: the budget covers the whole group.
      category_id: categoryId,
      subcategory_id: categoryId ? uuid(fd, "subcategory_id") : null,
      limit_amount: num(fd, "limit_amount", { required: true, min: 0, label: "Limit" })!,
      notes: str(fd, "notes", { max: 500 }),
    };
    const result = id
      ? await supabase.from("budgets").update(row).eq("id", id)
      : await supabase.from("budgets").insert(row);
    if (result.error) {
      if (result.error.code === "23505") return fail("That budget already exists this month. Edit it instead.");
      if (result.error.code === "42703" || result.error.code === "PGRST204" || /budget_group/.test(result.error.message))
        return fail("Run supabase/migrations/20261224000100_budget_groups.sql in Supabase to use Needs / Wants / Savings budgets.");
      return fail(dbError(result.error));
    }
    refreshApp();
    return ok(id ? "Budget updated" : "Budget added");
  });
}

export async function deleteBudget(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("budgets").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Budget deleted");
  });
}

/** Copies every budget line from one month into another, skipping ones that exist. */
export async function copyBudgets(fromMonth: string, toMonth: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const from = parseMonthParam(fromMonth);
    const to = parseMonthParam(toMonth);
    if (!from || !to) return fail("Invalid month");
    const [{ data: source, error }, { data: existing }] = await Promise.all([
      supabase.from("budgets").select("budget_group, category_id, subcategory_id, limit_amount, notes").eq("month", from),
      supabase.from("budgets").select("budget_group, category_id, subcategory_id").eq("month", to),
    ]);
    if (error) return fail(dbError(error));
    const key = (b: { budget_group: string; category_id: string | null; subcategory_id: string | null }) =>
      `${b.budget_group}:${b.category_id ?? ""}:${b.subcategory_id ?? ""}`;
    const taken = new Set((existing ?? []).map(key));
    const rows = (source ?? [])
      .filter((b) => !taken.has(key(b)))
      .map((b) => ({ ...b, month: to }));
    if (rows.length === 0) return ok("Nothing new to copy");
    const { error: insertError } = await supabase.from("budgets").insert(rows);
    if (insertError) return fail(dbError(insertError));
    refreshApp();
    return ok(`Copied ${rows.length} budget line${rows.length === 1 ? "" : "s"}`);
  });
}
