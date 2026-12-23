"use server";

import { TX_NEEDS_CATEGORY, TX_STATUSES, TX_TYPES, TX_USES_TO_ACCOUNT } from "../constants";
import { requireUser } from "../data";
import type { TxType } from "../database.types";
import {
  type ActionResult,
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

export async function saveTransaction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    const id = uuid(fd, "id");
    const txType = oneOf<TxType>(fd, "tx_type", TX_TYPES);
    const status = oneOf(fd, "status", TX_STATUSES, "Paid");
    const currency = currencyCode(fd);
    const accountId = uuid(fd, "account_id", { label: "Account" });
    const toAccountId = TX_USES_TO_ACCOUNT.includes(txType) ? uuid(fd, "to_account_id", { label: "To account" }) : null;
    const needsCategory = TX_NEEDS_CATEGORY.includes(txType);
    const categoryId = needsCategory ? uuid(fd, "category_id") : null;
    const subcategoryId = needsCategory && categoryId ? uuid(fd, "subcategory_id") : null;

    if (status === "Paid" && !accountId) throw new FieldError("Choose an account for a Paid transaction");
    if (txType === "Transfer" && !toAccountId) throw new FieldError("Choose the account you are transferring to");
    if (toAccountId && toAccountId === accountId) throw new FieldError("From and To accounts must differ");
    if (categoryId) {
      const { data: cat } = await supabase.from("categories").select("kind").eq("id", categoryId).maybeSingle();
      if (!cat) throw new FieldError("Category not found");
      if (cat.kind !== (txType === "Income" ? "income" : "expense")) {
        throw new FieldError(`Choose an ${txType === "Income" ? "income" : "expense"} category for this ${txType.toLowerCase()}`);
      }
    }

    let fxRate = num(fd, "fx_rate_used", { positive: true, label: "FX rate", decimals: 6 });
    if (currency === "PHP") fxRate = 1;
    if (fxRate === null) {
      const { data: cur } = await supabase
        .from("config_currencies")
        .select("fx_rate_to_php")
        .eq("code", currency)
        .maybeSingle();
      if (!cur) throw new FieldError(`Add ${currency} in Settings → Currencies first`);
      fxRate = Number(cur.fx_rate_to_php);
    }

    const receipt = str(fd, "receipt_url");
    if (receipt && !receipt.startsWith(`${userId}/`)) throw new FieldError("Invalid receipt file");

    const row = {
      tx_date: date(fd, "tx_date", { required: true, label: "Date" })!,
      tx_type: txType,
      description: str(fd, "description", { max: 200 }),
      account_id: accountId,
      to_account_id: toAccountId,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      amount: num(fd, "amount", { required: true, positive: true, label: "Amount" })!,
      currency_code: currency,
      fx_rate_used: fxRate,
      status,
      notes: str(fd, "notes", { max: 2000 }),
      receipt_url: receipt,
    };

    if (id) {
      const { error } = await supabase.from("transactions").update(row).eq("id", id);
      if (error) return fail(dbError(error));
      refreshApp();
      return ok("Transaction updated");
    }
    // Return the new id so Quick Add can offer Undo.
    const { data: created, error } = await supabase.from("transactions").insert(row).select("id").single();
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Transaction saved", { id: created.id });
  });
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.from("transactions").delete().eq("id", id).select("receipt_url");
    if (error) return fail(dbError(error));
    const paths = (data ?? []).map((r) => r.receipt_url).filter((p): p is string => Boolean(p));
    if (paths.length) await supabase.storage.from("receipts").remove(paths);
    refreshApp();
    return ok("Transaction deleted");
  });
}

/** Undo for Quick Add: deletes a just-saved transaction (and its receipt, if any). */
export async function undoTransaction(id: string): Promise<ActionResult> {
  const result = await deleteTransaction(id);
  return result.ok ? ok("Undone") : result;
}

/** Changes a Planned/Pending transaction to Paid (dated today unless given). */
export async function markTransactionPaid(id: string, txDate?: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const patch: { status: "Paid"; tx_date?: string } = { status: "Paid" };
    if (txDate) patch.tx_date = txDate;
    const { error } = await supabase.from("transactions").update(patch).eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok("Marked as paid");
  });
}

/** Removes a receipt that was uploaded but never attached (form cancelled). */
export async function discardReceipt(path: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase, userId } = await requireUser();
    if (!path.startsWith(`${userId}/`)) return fail("Invalid receipt path");
    const { count } = await supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("receipt_url", path);
    if (!count) await supabase.storage.from("receipts").remove([path]);
    return ok();
  });
}
