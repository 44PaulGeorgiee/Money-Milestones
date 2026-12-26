"use server";

import { getToday, requireUser } from "../data";
import { formatPHP } from "../format";
import type { GoalStatus } from "../database.types";
import { type ActionResult, date, dbError, fail, FieldError, num, ok, refreshApp, run, str, uuid } from "./helpers";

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

/**
 * Adds money to a goal (or, with "withdraw", takes it out) and moves the money between wallets.
 *
 * - The goal's money lives in its "Kept in" wallet. If the goal has none yet, `goal_wallet` picks one
 *   (an existing wallet id, or "new" to create a wallet named after the goal) and it is saved on the goal.
 * - `wallet` is the other side: where the money comes from (add) or goes to (withdraw). When it is a
 *   different wallet from the goal's, a Paid Transfer is recorded, so both wallet balances change.
 *   Empty, or the goal's own wallet, means no money moves (interest, a correction, money already there).
 * - If updating the goal fails, the transfer is deleted again, so wallets and goal never disagree.
 */
export async function contributeToGoal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const goalId = uuid(fd, "goal_id", { required: true })!;
    const amount = num(fd, "amount", { required: true, positive: true, label: "Amount" })!;
    const withdraw = fd.get("direction") === "withdraw";
    const other = uuid(fd, "wallet", { label: "Wallet" });

    const { data: goal, error: goalError } = await supabase
      .from("savings_goals")
      .select("id, name, account_id, current_saved")
      .eq("id", goalId)
      .maybeSingle();
    if (goalError) return fail(dbError(goalError));
    if (!goal) return fail("Goal not found");
    if (withdraw && amount > Number(goal.current_saved) + 0.005) {
      throw new FieldError(`Only ${formatPHP(Number(goal.current_saved))} is saved in this goal`);
    }

    // Where the goal's money is kept.
    let kept = goal.account_id;
    if (!kept && other) {
      const choice = str(fd, "goal_wallet");
      if (!choice) throw new FieldError("Choose where this goal's money is kept");
      if (choice === "new") {
        const { data: existing } = await supabase.from("accounts").select("id").eq("name", goal.name).maybeSingle();
        if (existing) kept = existing.id;
        else {
          const { data: created, error } = await supabase
            .from("accounts")
            .insert({ name: goal.name, account_type: "Bank", currency_code: "PHP", opening_balance: 0 })
            .select("id")
            .single();
          if (error) return fail(dbError(error));
          kept = created.id;
        }
      } else {
        kept = uuid(fd, "goal_wallet", { label: "Goal wallet" });
      }
      const { error } = await supabase.from("savings_goals").update({ account_id: kept }).eq("id", goalId);
      if (error) return fail(dbError(error));
    }

    // Move the money between wallets.
    let transferId: string | null = null;
    if (other && kept && other !== kept) {
      const { data: tx, error } = await supabase
        .from("transactions")
        .insert({
          tx_date: await getToday(),
          tx_type: "Transfer",
          description: withdraw ? `Withdrawn from goal: ${goal.name}` : `Saved to goal: ${goal.name}`,
          account_id: withdraw ? kept : other,
          to_account_id: withdraw ? other : kept,
          amount,
          currency_code: "PHP",
          fx_rate_used: 1,
          status: "Paid",
        })
        .select("id")
        .single();
      if (error) return fail(dbError(error));
      transferId = tx.id;
    }

    const { error } = await supabase.rpc("contribute_to_goal", {
      p_goal_id: goalId,
      p_amount: withdraw ? -amount : amount,
    });
    if (error) {
      if (transferId) await supabase.from("transactions").delete().eq("id", transferId);
      return fail(dbError(error));
    }
    refreshApp();
    const money = formatPHP(amount);
    if (!transferId) return ok(withdraw ? `${money} taken out of ${goal.name}` : `${money} added to ${goal.name}`);
    return ok(withdraw ? `${money} moved out of ${goal.name}` : `${money} moved into ${goal.name}`);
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
