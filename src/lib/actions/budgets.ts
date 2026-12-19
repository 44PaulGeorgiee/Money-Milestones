"use server";

import { requireUser } from "../data";
import { parseMonthParam } from "../dates";
import { type ActionResult, dbError, fail, FieldError, num, ok, refreshApp, run, str, uuid } from "./helpers";

export async function saveBudget(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const month = parseMonthParam(str(fd, "month"));
    if (!month) throw new FieldError("Choose a month");
    const row = {
      month,
      category_id: uuid(fd, "category_id", { required: true, label: "Category" })!,
      subcategory_id: uuid(fd, "subcategory_id"),
      limit_amount: num(fd, "limit_amount", { required: true, min: 0, label: "Limit" })!,
      notes: str(fd, "notes", { max: 500 }),
    };
    const result = id
      ? await supabase.from("budgets").update(row).eq("id", id)
      : await supabase.from("budgets").insert(row);
    if (result.error) {
      if (result.error.code === "23505") return fail("A budget for that category already exists this month.");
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
      supabase.from("budgets").select("category_id, subcategory_id, limit_amount, notes").eq("month", from),
      supabase.from("budgets").select("category_id, subcategory_id").eq("month", to),
    ]);
    if (error) return fail(dbError(error));
    const taken = new Set((existing ?? []).map((b) => `${b.category_id}:${b.subcategory_id ?? ""}`));
    const rows = (source ?? [])
      .filter((b) => !taken.has(`${b.category_id}:${b.subcategory_id ?? ""}`))
      .map((b) => ({ ...b, month: to }));
    if (rows.length === 0) return ok("Nothing new to copy");
    const { error: insertError } = await supabase.from("budgets").insert(rows);
    if (insertError) return fail(dbError(insertError));
    refreshApp();
    return ok(`Copied ${rows.length} budget line${rows.length === 1 ? "" : "s"}`);
  });
}
