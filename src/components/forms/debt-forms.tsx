"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { logRepayment, saveDebt } from "@/lib/actions/debts";
import type { DebtDirection } from "@/lib/database.types";
import { formatMoney } from "@/lib/format";

type Acct = { id: string; name: string };

export type DebtInitial = {
  id: string;
  direction: DebtDirection;
  counterparty: string;
  original_amount: number;
  currency_code: string;
  start_date: string;
  due_date: string | null;
  notes: string | null;
};

export function DebtForm({
  accounts,
  currencies,
  today,
  initial,
  defaultDirection = "Receivable",
}: {
  accounts: Acct[];
  currencies: string[];
  today: string;
  initial?: DebtInitial;
  defaultDirection?: DebtDirection;
}) {
  const [direction, setDirection] = useState<DebtDirection>(initial?.direction ?? defaultDirection);
  const [logLending, setLogLending] = useState(false);
  const p = initial?.id ?? "new";

  return (
    <ActionForm action={saveDebt}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type" htmlFor={`${p}-dir`}>
          <Select id={`${p}-dir`} name="direction" value={direction} onChange={(e) => setDirection(e.target.value as DebtDirection)}>
            <option value="Receivable">Receivable — they owe me (utang)</option>
            <option value="Debt Owed">Debt — I owe them</option>
          </Select>
        </Field>
        <Field label={direction === "Receivable" ? "Who owes you" : "Lender"} htmlFor={`${p}-who`}>
          <Input id={`${p}-who`} name="counterparty" defaultValue={initial?.counterparty} placeholder="Juan, SSS, Pag-IBIG…" required maxLength={100} />
        </Field>
        <Field label="Original amount" htmlFor={`${p}-amt`}>
          <Input id={`${p}-amt`} name="original_amount" inputMode="decimal" defaultValue={initial?.original_amount ?? ""} required />
        </Field>
        <Field label="Currency" htmlFor={`${p}-cur`}>
          <Select id={`${p}-cur`} name="currency_code" defaultValue={initial?.currency_code ?? "PHP"}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Start date" htmlFor={`${p}-start`}>
          <Input id={`${p}-start`} name="start_date" type="date" defaultValue={initial?.start_date ?? today} />
        </Field>
        <Field label="Due date" htmlFor={`${p}-due`}>
          <Input id={`${p}-due`} name="due_date" type="date" defaultValue={initial?.due_date ?? ""} />
        </Field>
      </div>
      {!initial && direction === "Receivable" ? (
        <div className="space-y-2 rounded-2xl bg-surface-2 p-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="log_lending"
              checked={logLending}
              onChange={(e) => setLogLending(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
            Log a Lending transaction (money left my wallet)
          </label>
          {logLending ? (
            <Select name="account_id" aria-label="Lent from account" defaultValue="" required>
              <option value="">— Lent from —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      ) : null}
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Textarea id={`${p}-notes`} name="notes" defaultValue={initial?.notes ?? ""} maxLength={1000} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save" : "Add"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function RepaymentForm({
  debt,
  accounts,
  today,
}: {
  debt: { id: string; direction: DebtDirection; counterparty: string; remaining_balance: number; currency_code: string };
  accounts: Acct[];
  today: string;
}) {
  const p = `rp-${debt.id}`;
  return (
    <ActionForm action={logRepayment}>
      <input type="hidden" name="debt_id" value={debt.id} />
      <p className="text-sm">
        Remaining: <strong className="tabular">{formatMoney(debt.remaining_balance, debt.currency_code)}</strong>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" htmlFor={`${p}-amt`}>
          <Input id={`${p}-amt`} name="amount" inputMode="decimal" defaultValue={debt.remaining_balance} required autoFocus />
        </Field>
        <Field label="Date" htmlFor={`${p}-date`}>
          <Input id={`${p}-date`} name="tx_date" type="date" defaultValue={today} />
        </Field>
        <Field
          label={debt.direction === "Receivable" ? "Received into" : "Paid from"}
          htmlFor={`${p}-acct`}
          className="col-span-2"
          hint="Choosing an account also logs a linked transaction and updates that wallet."
        >
          <Select id={`${p}-acct`} name="account_id" defaultValue="">
            <option value="">Don&apos;t touch any wallet</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Input id={`${p}-notes`} name="notes" maxLength={500} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>Record repayment</SubmitButton>
      </div>
    </ActionForm>
  );
}
