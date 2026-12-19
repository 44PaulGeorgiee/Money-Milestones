"use server";

import { FREQUENCIES, RECURRING_TYPES } from "../constants";
import { requireUser } from "../data";
import type { Frequency, RecurringType } from "../database.types";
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

export async function saveRecurring(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const itemType = oneOf<RecurringType>(fd, "item_type", RECURRING_TYPES);
    const isInstallment = itemType === "Installment";
    const total = isInstallment
      ? num(fd, "installments_total", { required: true, min: 1, integer: true, label: "Total installments" })
      : null;
    const remaining = isInstallment
      ? (num(fd, "installments_remaining", { min: 0, integer: true, label: "Remaining installments" }) ?? total)
      : null;
    if (total !== null && remaining !== null && remaining > total) {
      throw new FieldError("Remaining installments cannot exceed the total");
    }
    const categoryId = uuid(fd, "category_id");

    const row = {
      name: str(fd, "name", { required: true, max: 100, label: "Name" })!,
      item_type: itemType,
      amount: num(fd, "amount", { required: true, positive: true, label: "Amount" })!,
      currency_code: currencyCode(fd),
      account_id: uuid(fd, "account_id"),
      category_id: categoryId,
      subcategory_id: categoryId ? uuid(fd, "subcategory_id") : null,
      frequency: oneOf<Frequency>(fd, "frequency", FREQUENCIES, "Monthly"),
      next_due_date: date(fd, "next_due_date", { required: true, label: "Next due date" })!,
      installments_total: total,
      installments_remaining: remaining,
      notes: str(fd, "notes", { max: 1000 }),
      ...(id ? {} : { status: "Upcoming" as const }),
    };

    const result = id
      ? await supabase.from("recurring_items").update(row).eq("id", id)
      : await supabase.from("recurring_items").insert(row);
    if (result.error) return fail(dbError(result.error));
    refreshApp();
    return ok(id ? "Item updated" : "Item added");
  });
}

export async function deleteRecurring(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("recurring_items").delete().eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Item deleted");
  });
}

/** "Mark Paid": optionally logs a linked transaction and rolls the due date. */
export async function markRecurringPaid(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const itemId = uuid(fd, "item_id", { required: true })!;
    const log = bool(fd, "log_transaction");
    const accountId = uuid(fd, "account_id", { label: "Account" });
    if (log && !accountId) throw new FieldError("Choose the account this was paid from (or untick logging)");
    const args = {
      p_item_id: itemId,
      p_paid_date: date(fd, "paid_date"),
      p_account_id: accountId,
      p_log_transaction: log,
    };
    // Duplicate guard: the RPC rejects the call if this due date was already paid.
    let { error } = await supabase.rpc("mark_recurring_paid", {
      ...args,
      p_expected_due_date: date(fd, "expected_due_date"),
    });
    if (error?.code === "PGRST202") {
      // Database not yet migrated to 20261220000100_integrity_fixes.sql: the
      // guard parameter doesn't exist there. Fall back to the original call.
      ({ error } = await supabase.rpc("mark_recurring_paid", args));
    }
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(log ? "Marked paid and logged" : "Marked paid");
  });
}

export async function postponeRecurring(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.rpc("postpone_recurring", {
      p_item_id: uuid(fd, "item_id", { required: true })!,
      p_new_date: date(fd, "new_date", { required: true, label: "New date" })!,
    });
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Postponed");
  });
}

/** Re-opens a completed item (e.g. a bill marked paid by mistake). */
export async function reopenRecurring(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("recurring_items").update({ status: "Upcoming" }).eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Re-opened");
  });
}
