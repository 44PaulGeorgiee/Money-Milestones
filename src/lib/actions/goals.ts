"use server";

import { getToday, requireUser } from "../data";
import { formatPHP } from "../format";
import { linkGoalsToWallets } from "../goal-wallets";
import type { GoalStatus } from "../database.types";
import { type ActionResult, date, dbError, fail, FieldError, num, ok, refreshApp, run, str, uuid } from "./helpers";

type Client = Awaited<ReturnType<typeof requireUser>>["supabase"];

/**
 * Saved amounts of the goals kept in `walletId`, from the wallet's live balance (see lib/goal-wallets).
 * With `write`, also stores them in savings_goals.current_saved (so exports and the auto-complete
 * trigger agree with what the app shows). Returns goal id -> saved, or null if the wallet is unknown.
 */
async function walletGoals(supabase: Client, walletId: string, write: boolean): Promise<Map<string, number> | null> {
  const [bal, goals] = await Promise.all([
    supabase.from("account_balances").select("id, balance_php").eq("id", walletId).maybeSingle(),
    supabase
      .from("savings_goal_progress")
      .select("id, account_id, status, target_amount, current_saved, target_date, months_left, created_at")
      .eq("account_id", walletId),
  ]);
  if (bal.error || goals.error || !bal.data) return null;
  const linked = linkGoalsToWallets(goals.data ?? [], new Map([[walletId, Number(bal.data.balance_php)]]));
  const saved = new Map<string, number>();
  for (const g of linked) {
    if (!g.linked) continue;
    saved.set(g.id, Number(g.current_saved));
    const before = goals.data?.find((x) => x.id === g.id);
    if (write && Number(before?.current_saved) !== Number(g.current_saved)) {
      await supabase.from("savings_goals").update({ current_saved: Number(g.current_saved) }).eq("id", g.id);
    }
  }
  return saved;
}

export async function saveGoal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const accountId = uuid(fd, "account_id");
    const row = {
      name: str(fd, "name", { required: true, max: 100, label: "Name" })!,
      target_amount: num(fd, "target_amount", { required: true, positive: true, label: "Target" })!,
      target_date: date(fd, "target_date", { label: "Target date" }),
      account_id: accountId,
      notes: str(fd, "notes", { max: 1000 }),
      // Kept in a wallet: the saved amount comes from the wallet (synced below), not the form.
      ...(accountId ? {} : { current_saved: num(fd, "current_saved", { min: 0, label: "Saved so far" }) ?? 0 }),
    };
    let previousWallet: string | null = null;
    if (id) {
      const { data } = await supabase.from("savings_goals").select("account_id").eq("id", id).maybeSingle();
      previousWallet = data?.account_id ?? null;
    }
    const result = id
      ? await supabase.from("savings_goals").update(row).eq("id", id)
      : await supabase.from("savings_goals").insert(row);
    if (result.error) return fail(dbError(result.error));
    if (accountId) await walletGoals(supabase, accountId, true);
    if (previousWallet && previousWallet !== accountId) await walletGoals(supabase, previousWallet, true);
    refreshApp();
    return ok(id ? "Goal updated" : "Goal created");
  });
}

/**
 * Adds money to a goal (or, with "withdraw", takes it out).
 *
 * - A goal kept in a wallet ("Kept in") tracks that wallet's balance. Adding money is a Paid Transfer
 *   from another wallet into it; withdrawing is a Transfer out. The saved amount follows the balance,
 *   so nothing is logged twice.
 * - A goal without a wallet gets one on the first contribution that names a source wallet
 *   (`goal_wallet`: an existing wallet id, or "new" for a wallet named after the goal).
 * - A goal with no wallet and no source wallet keeps a hand-kept saved amount (contribute_to_goal).
 */
export async function contributeToGoal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const goalId = uuid(fd, "goal_id", { required: true })!;
    const amount = num(fd, "amount", { required: true, positive: true, label: "Amount" })!;
    const withdraw = fd.get("direction") === "withdraw";
    const other = uuid(fd, "wallet", { label: "Wallet" });
    const money = formatPHP(amount);

    const { data: goal, error: goalError } = await supabase
      .from("savings_goals")
      .select("id, name, account_id, current_saved")
      .eq("id", goalId)
      .maybeSingle();
    if (goalError) return fail(dbError(goalError));
    if (!goal) return fail("Goal not found");

    // No wallet on either side: a hand-kept goal.
    if (!goal.account_id && !other) {
      if (withdraw && amount > Number(goal.current_saved) + 0.005) {
        throw new FieldError(`Only ${formatPHP(Number(goal.current_saved))} is saved in this goal`);
      }
      const { error } = await supabase.rpc("contribute_to_goal", { p_goal_id: goalId, p_amount: withdraw ? -amount : amount });
      if (error) return fail(dbError(error));
      refreshApp();
      return ok(withdraw ? `${money} taken out of ${goal.name}` : `${money} added to ${goal.name}`);
    }

    // Where the goal's money is kept.
    let kept = goal.account_id;
    if (!kept) {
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
        kept = uuid(fd, "goal_wallet", { label: "Goal wallet" })!;
      }
      const { error } = await supabase.from("savings_goals").update({ account_id: kept }).eq("id", goalId);
      if (error) return fail(dbError(error));
    }

    if (!other || other === kept) {
      await walletGoals(supabase, kept, true);
      refreshApp();
      if (!goal.account_id) return ok(`${goal.name} now follows that wallet's balance`);
      throw new FieldError(
        withdraw
          ? "Pick the wallet to move the money to"
          : "That money is already in this goal's wallet, so it's already counted. Pick the wallet it comes from.",
      );
    }

    if (withdraw) {
      const saved = (await walletGoals(supabase, kept, false))?.get(goalId) ?? 0;
      if (amount > saved + 0.005) throw new FieldError(`Only ${formatPHP(saved)} is saved in this goal`);
    }

    const { error } = await supabase.from("transactions").insert({
      tx_date: await getToday(),
      tx_type: "Transfer",
      description: withdraw ? `Withdrawn from goal: ${goal.name}` : `Saved to goal: ${goal.name}`,
      account_id: withdraw ? kept : other,
      to_account_id: withdraw ? other : kept,
      amount,
      currency_code: "PHP",
      fx_rate_used: 1,
      status: "Paid",
    });
    if (error) return fail(dbError(error));
    await walletGoals(supabase, kept, true);
    refreshApp();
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
