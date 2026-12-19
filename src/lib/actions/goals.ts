"use server";

import { requireUser } from "../data";
import type { GoalStatus } from "../database.types";
import { type ActionResult, date, dbError, fail, num, ok, refreshApp, run, str, uuid } from "./helpers";

export async function saveGoal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const row = {
      name: str(fd, "name", { required: true, max: 100, label: "Name" })!,
      target_amount: num(fd, "target_amount", { required: true, positive: true, label: "Target" })!,
      current_saved: num(fd, "current_saved", { min: 0, label: "Saved so far" }) ?? 0,
      target_date: date(fd, "target_date", { label: "Target date" }),
      account_id: uuid(fd, "account_id"),
      notes: str(fd, "notes", { max: 1000 }),
    };
    const result = id
      ? await supabase.from("savings_goals").update(row).eq("id", id)
      : await supabase.from("savings_goals").insert(row);
    if (result.error) return fail(dbError(result.error));
    refreshApp();
    return ok(id ? "Goal updated" : "Goal created");
  });
}

/** Adds (or, with "withdraw", removes) money from a goal's saved amount. */
export async function contributeToGoal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const amount = num(fd, "amount", { required: true, positive: true, label: "Amount" })!;
    const withdraw = fd.get("direction") === "withdraw";
    const { error } = await supabase.rpc("contribute_to_goal", {
      p_goal_id: uuid(fd, "goal_id", { required: true })!,
      p_amount: withdraw ? -amount : amount,
    });
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(withdraw ? "Withdrawal recorded" : "Contribution added");
  });
}

export async function setGoalStatus(id: string, status: GoalStatus): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    // "Active" on a fully-funded goal becomes "Completed" via the DB trigger.
    const { error } = await supabase.from("savings_goals").update({ status }).eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(status === "Archived" ? "Goal archived" : "Goal restored");
  });
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("savings_goals").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Goal deleted");
  });
}
