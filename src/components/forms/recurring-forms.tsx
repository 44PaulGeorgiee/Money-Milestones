"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { markRecurringPaid, postponeRecurring, saveRecurring } from "@/lib/actions/recurring";
import { FREQUENCIES, RECURRING_TYPES } from "@/lib/constants";
import type { Frequency, RecurringType } from "@/lib/database.types";
import { addDays } from "@/lib/dates";
import { formatMoney } from "@/lib/format";

type Acct = { id: string; name: string };
type Cat = { id: string; name: string; kind: "expense" | "income"; icon: string | null };
type Sub = { id: string; name: string; category_id: string };

export type RecurringInitial = {
  id: string;
  name: string;
  item_type: RecurringType;
  amount: number;
  currency_code: string;
  account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  frequency: Frequency;
  next_due_date: string;
  installments_total: number | null;
  installments_remaining: number | null;
  notes: string | null;
};

export function RecurringForm({
  accounts,
  categories,
  subcategories,
  currencies,
  today,
  initial,
}: {
  accounts: Acct[];
  categories: Cat[];
  subcategories: Sub[];
  currencies: string[];
  today: string;
  initial?: RecurringInitial;
}) {
  const [type, setType] = useState<RecurringType>(initial?.item_type ?? "Bill");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const kind = type === "Income" ? "income" : "expense";
  const cats = categories.filter((c) => c.kind === kind);
  const subs = subcategories.filter((s) => s.category_id === categoryId);
  const p = initial?.id ?? "new";

  return (
    <ActionForm action={saveRecurring}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" htmlFor={`${p}-name`} className="col-span-2">
          <Input id={`${p}-name`} name="name" defaultValue={initial?.name} placeholder="Meralco, Netflix, iPhone 0%…" required maxLength={100} />
        </Field>
        <Field label="Type" htmlFor={`${p}-type`}>
          <Select
            id={`${p}-type`}
            name="item_type"
            value={type}
            onChange={(e) => {
              setType(e.target.value as RecurringType);
              setCategoryId("");
            }}
          >
            {RECURRING_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Frequency" htmlFor={`${p}-freq`}>
          <Select id={`${p}-freq`} name="frequency" defaultValue={initial?.frequency ?? "Monthly"}>
            {FREQUENCIES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Select>
        </Field>
        <Field label={type === "Installment" ? "Monthly amortization" : "Amount"} htmlFor={`${p}-amt`}>
          <Input id={`${p}-amt`} name="amount" inputMode="decimal" defaultValue={initial?.amount ?? ""} required />
        </Field>
        <Field label="Currency" htmlFor={`${p}-cur`}>
          <Select id={`${p}-cur`} name="currency_code" defaultValue={initial?.currency_code ?? "PHP"}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Next due date" htmlFor={`${p}-due`}>
          <Input id={`${p}-due`} name="next_due_date" type="date" defaultValue={initial?.next_due_date ?? today} required />
        </Field>
        <Field label={type === "Income" ? "Deposit to" : "Pay from"} htmlFor={`${p}-acct`}>
          <Select id={`${p}-acct`} name="account_id" defaultValue={initial?.account_id ?? ""}>
            <option value="">— Choose later —</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        {type === "Installment" ? (
          <>
            <Field label="Total installments" htmlFor={`${p}-tot`}>
              <Input id={`${p}-tot`} name="installments_total" type="number" min={1} defaultValue={initial?.installments_total ?? 12} required />
            </Field>
            <Field label="Remaining" htmlFor={`${p}-rem`} hint="Leave blank if none paid yet">
              <Input id={`${p}-rem`} name="installments_remaining" type="number" min={0} defaultValue={initial?.installments_remaining ?? ""} />
            </Field>
          </>
        ) : null}
        <Field label="Category" htmlFor={`${p}-cat`}>
          <Select id={`${p}-cat`} name="category_id" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">— None —</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ""}
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subcategory" htmlFor={`${p}-sub`}>
          <Select id={`${p}-sub`} name="subcategory_id" defaultValue={initial?.subcategory_id ?? ""} disabled={subs.length === 0}>
            <option value="">— None —</option>
            {subs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Textarea id={`${p}-notes`} name="notes" defaultValue={initial?.notes ?? ""} maxLength={1000} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save" : "Add item"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function MarkPaidForm({
  item,
  accounts,
  today,
}: {
  item: {
    id: string;
    name: string;
    amount: number;
    currency_code: string;
    account_id: string | null;
    item_type: RecurringType;
    next_due_date: string;
  };
  accounts: Acct[];
  today: string;
}) {
  const [log, setLog] = useState(true);
  return (
    <ActionForm action={markRecurringPaid}>
      <input type="hidden" name="item_id" value={item.id} />
      <input type="hidden" name="expected_due_date" value={item.next_due_date} />
      <p className="text-sm">
        {item.item_type === "Income" ? "Received" : "Paid"} <strong>{item.name}</strong> ·{" "}
        <span className="tabular">{formatMoney(item.amount, item.currency_code)}</span>
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="log_transaction" checked={log} onChange={(e) => setLog(e.target.checked)} className="size-4 accent-[var(--brand)]" />
        Also log it as a transaction
      </label>
      {log ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Account" htmlFor={`mp-${item.id}-acct`}>
            <Select id={`mp-${item.id}-acct`} name="account_id" defaultValue={item.account_id ?? ""} required>
              <option value="">— Select —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date paid" htmlFor={`mp-${item.id}-date`}>
            <Input id={`mp-${item.id}-date`} name="paid_date" type="date" defaultValue={today} required />
          </Field>
        </div>
      ) : null}
      <p className="text-xs text-muted">The next due date rolls forward by its frequency; installments count down by one.</p>
      <div className="flex justify-end">
        <SubmitButton>Mark paid</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function PostponeForm({ itemId, currentDue }: { itemId: string; currentDue: string }) {
  const [date, setDate] = useState(addDays(currentDue, 7));
  return (
    <ActionForm action={postponeRecurring}>
      <input type="hidden" name="item_id" value={itemId} />
      <Field label="Move due date to" htmlFor={`pp-${itemId}`}>
        <Input id={`pp-${itemId}`} name="new_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <div className="flex flex-wrap gap-1">
        {[3, 7, 14, 30].map((d) => (
          <Button key={d} variant="secondary" size="sm" onClick={() => setDate(addDays(currentDue, d))}>
            +{d} days
          </Button>
        ))}
      </div>
      <div className="flex justify-end">
        <SubmitButton>Postpone</SubmitButton>
      </div>
    </ActionForm>
  );
}
