"use server";

import { ACCOUNT_TYPES } from "../constants";
import { requireUser } from "../data";
import { formatMoney } from "../format";
import type { AccountType } from "../database.types";
import {
  type ActionResult,
  currencyCode,
  dbError,
  fail,
  num,
  ok,
  oneOf,
  refreshApp,
  run,
  str,
  uuid,
} from "./helpers";

export async function saveAccount(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const id = uuid(fd, "id");
    const type = oneOf<AccountType>(fd, "account_type", ACCOUNT_TYPES);
    const isCard = type === "Credit Card";
    let opening = num(fd, "opening_balance", { label: "Opening balance" }) ?? 0;
    // Users type what they owe on a card as a positive number; store it as negative.
    if (isCard && opening > 0 && fd.get("opening_is_owed") === "on") opening = -opening;

    const row = {
      name: str(fd, "name", { required: true, max: 80, label: "Name" })!,
      account_type: type,
      institution: str(fd, "institution", { max: 60 }),
      currency_code: currencyCode(fd),
      opening_balance: opening,
      credit_limit: isCard ? num(fd, "credit_limit", { min: 0, label: "Credit limit" }) : null,
      statement_day: isCard ? num(fd, "statement_day", { min: 1, max: 31, integer: true, label: "Statement day" }) : null,
      due_day: isCard ? num(fd, "due_day", { min: 1, max: 31, integer: true, label: "Due day" }) : null,
      billed_amount: isCard ? num(fd, "billed_amount", { min: 0, label: "Billed amount" }) : null,
      sort_order: num(fd, "sort_order", { integer: true }) ?? 0,
    };

    const result = id
      ? await supabase.from("accounts").update(row).eq("id", id)
      : await supabase.from("accounts").insert(row);
    if (result.error) return fail(dbError(result.error));
    refreshApp();
    return ok(id ? "Account updated" : "Account added");
  });
}

export async function setAccountArchived(id: string, archived: boolean): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    if (archived) {
      // Archived accounts are left out of net worth and wallet totals, so only
      // allow archiving once nothing is left in (or owed on) the account.
      const { data: bal, error: balError } = await supabase
        .from("account_balances")
        .select("balance, currency_code")
        .eq("id", id)
        .maybeSingle();
      if (balError) return fail(dbError(balError));
      if (!bal) return fail("Account not found");
      if (Number(bal.balance) !== 0) {
        return fail(
          `This account still has a balance of ${formatMoney(Number(bal.balance), bal.currency_code)}. Transfer it out or settle it to zero before archiving, so your net worth stays correct.`,
        );
      }
    }
    const { error } = await supabase.from("accounts").update({ is_archived: archived }).eq("id", id);
    if (error) return fail(dbError(error));
    refreshApp();
    return ok(archived ? "Account archived" : "Account restored");
  });
}

export async function deleteAccount(id: string): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const { error } = await supabase.from("accounts").delete().eq("id", id);
    if (error) {
      if (error.code === "23503") return fail("This account has transactions. Archive it instead.");
      return fail(dbError(error));
    }
    refreshApp();
    return ok("Account deleted");
  });
}
