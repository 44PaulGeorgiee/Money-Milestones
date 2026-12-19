"use server";

import { DEBT_DIRECTIONS } from "../constants";
import { requireUser } from "../data";
import type { DebtDirection } from "../database.types";
import { todayISO } from "../dates";
import {
  type ActionResult,
  bool,
  currencyCode,
  date,
  dbError,
  fail,
  FieldError,
  num,
  ok,
  oneOf,
  refreshApp,
  run,
  str,
  uuid,
} from "./helpers";

export async function saveDebt(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const direction = oneOf<DebtDirection>(fd, "direction", DEBT_DIRECTIONS);
    const currency = currencyCode(fd);
    const original = num(fd, "original_amount", { required: true, positive: true, label: "Amount" })!;
    const row = {
      direction,
      counterparty: str(fd, "counterparty", { required: true, max: 100, label: "Name" })!,
      original_amount: original,
      currency_code: currency,
      start_date: date(fd, "start_date") ?? todayISO(),
      due_date: date(fd, "due_date", { label: "Due date" }),
      notes: str(fd, "notes", { max: 1000 }),
    };

    if (id) {
      const { error } = await supabase.from("debts_receivables").update(row).eq("id", id);
      if (error) {
        if (error.code === "23514") return fail("The amount cannot be lower than what was already repaid.");
        return fail(dbError(error));
      }
      refreshApp();
      return ok("Updated");
    }

    const { data, error } = await supabase.from("debts_receivables").insert(row).select("id").single();
    if (error) return fail(dbError(error));

    // Optional: lending money out of a wallet creates a linked "Lending" transaction.
    if (direction === "Receivable" && bool(fd, "log_lending")) {
      const accountId = uuid(fd, "account_id", { label: "Account" });
      if (!accountId) throw new FieldError("Choose the account the money came from");
      const { data: cur } = await supabase
        .from("config_currencies")
        .select("fx_rate_to_php")
        .eq("code", currency)
        .maybeSingle();
      const { error: txError } = await supabase.from("transactions").insert({
        tx_date: row.start_date,
        tx_type: "Lending",
        description: `Utang - ${row.counterparty}`,
        account_id: accountId,
        amount: original,
        currency_code: currency,
        fx_rate_used: Number(cur?.fx_rate_to_php ?? 1),
        status: "Paid",
        debt_id: data.id,
      });
      if (txError) return fail(`Saved, but the Lending transaction failed: ${dbError(txError)}`);
    }
    refreshApp();
    return ok(direction === "Receivable" ? "Receivable added" : "Debt added");
  });
}

export async function logRepayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.rpc("log_debt_repayment", {
      p_debt_id: uuid(fd, "debt_id", { required: true })!,
      p_amount: num(fd, "amount", { required: true, positive: true, label: "Amount" })!,
      p_account_id: uuid(fd, "account_id"),
      p_tx_date: date(fd, "tx_date"),
      p_notes: str(fd, "notes", { max: 500 }),
    });
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Repayment recorded");
  });
}

export async function deleteDebt(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("debts_receivables").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Deleted");
  });
}
