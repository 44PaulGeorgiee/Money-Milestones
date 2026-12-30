import type { TxRef } from "@/components/transactions/transaction-form";
import type { RefData } from "./data";

/** Slims server reference data down to what the transaction form needs. */
export function toTxRef(ref: RefData, today: string, userId: string): TxRef {
  return {
    today,
    userId,
    accounts: ref.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      institution: a.institution,
      account_type: a.account_type,
      currency_code: a.currency_code,
      is_archived: a.is_archived,
      balance: Number(a.balance) || 0,
    })),
    categories: ref.categories.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      icon: c.icon,
      is_archived: c.is_archived,
    })),
    subcategories: ref.subcategories.map((s) => ({
      id: s.id,
      name: s.name,
      category_id: s.category_id,
      is_archived: s.is_archived,
    })),
    currencies: ref.currencies.map((c) => ({ code: c.code, fx_rate_to_php: Number(c.fx_rate_to_php) })),
  };
}
