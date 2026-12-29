"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, cx, Field, Input, Select, Textarea } from "@/components/ui";
import { markRecurringPaid, postponeRecurring, saveRecurring } from "@/lib/actions/recurring";
import { FREQUENCIES, frequencyLabel, RECURRING_TYPES } from "@/lib/constants";
import type { Frequency, RecurringType } from "@/lib/database.types";
import { addDays, formatDate } from "@/lib/dates";
import { DAYS_OF_MONTH, firstDayOnOrAfter, isPhHoliday, isWeekend, normalizeDays, nthOccurrence, upcomingDates } from "@/lib/schedule";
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
  days_of_month?: number[] | null;
  pay_early?: boolean;
  end_date?: string | null;
  nominal_due_date?: string | null;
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
  const [frequency, setFrequency] = useState<Frequency>(initial?.frequency ?? "Monthly");
  const [days, setDays] = useState<number[]>(normalizeDays(initial?.days_of_month ?? [15, 30]));
  const [start, setStart] = useState(initial?.nominal_due_date ?? initial?.next_due_date ?? today);
  const [payEarly, setPayEarly] = useState(initial?.pay_early ?? false);
  const [ends, setEnds] = useState<"never" | "date" | "count">(initial?.end_date ? "date" : "never");
  const [endDate, setEndDate] = useState(initial?.end_date ?? "");
  const [endCount, setEndCount] = useState("12");
  const specific = frequency === DAYS_OF_MONTH;
  const canEnd = frequency !== "Once" && type !== "Installment";

  // Preview of the next due dates, with the same rules the server and database use.
  const first = specific ? (days.length ? firstDayOnOrAfter(start || today, days) : null) : start || null;
  const count = Number(endCount);
  const until =
    !canEnd || ends === "never"
      ? null
      : ends === "date"
        ? endDate || null
        : first && Number.isInteger(count) && count >= 1
          ? nthOccurrence(first, frequency, days, count)
          : null;
  const preview = first ? upcomingDates(first, { frequency, days, payEarly, endDate: until }, 5) : [];
  const nominals = first ? upcomingDates(first, { frequency, days, payEarly: false, endDate: until }, 5) : [];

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
          <Select id={`${p}-freq`} name="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {frequencyLabel(f)}
              </option>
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
        {specific ? (
          <fieldset className="col-span-2 space-y-2">
            <legend className="mb-1.5 text-sm font-semibold">Days of the month</legend>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["15th & 30th", [15, 30]],
                ["15th & last day", [15, 31]],
                ["Every 1st", [1]],
              ].map(([label, preset]) => (
                <button
                  key={label as string}
                  type="button"
                  onClick={() => setDays(preset as number[])}
                  className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-surface-2"
                >
                  {label as string}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Days of the month" className="grid grid-cols-7 gap-1">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                const on = days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setDays((cur) => normalizeDays(on ? cur.filter((x) => x !== d) : [...cur, d]))}
                    className={cx(
                      "tabular rounded-xl py-1.5 text-sm",
                      on ? "bg-tile font-semibold text-tile-fg" : "bg-surface-2 text-muted hover:text-text",
                    )}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted">
              {days.length ? frequencyLabel(DAYS_OF_MONTH, days) : "Pick at least one day"}. Days past the month&apos;s end use its last day
              (the 30th is Feb 28).
            </p>
            <input type="hidden" name="days_of_month" value={days.join(",")} />
          </fieldset>
        ) : null}
        <Field label={specific ? "Starting from" : "Next due date"} htmlFor={`${p}-due`}>
          <Input id={`${p}-due`} name="next_due_date" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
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
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="pay_early"
          checked={payEarly}
          onChange={(e) => setPayEarly(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--brand)]"
        />
        <span>
          On a weekend or holiday, it&apos;s due the working day before
          <span className="block text-xs text-muted">
            PH regular holidays, Holy Week and common special days. Holidays proclaimed each year (e.g. Eid) aren&apos;t included; use
            Postpone for those.
          </span>
        </span>
      </label>
      {canEnd ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Runs until" htmlFor={`${p}-ends`}>
            <Select id={`${p}-ends`} name="ends" value={ends} onChange={(e) => setEnds(e.target.value as typeof ends)}>
              <option value="never">No end date</option>
              <option value="date">A specific date</option>
              <option value="count">A number of payments</option>
            </Select>
          </Field>
          {ends === "date" ? (
            <Field label="Last date" htmlFor={`${p}-end`}>
              <Input id={`${p}-end`} name="end_date" type="date" value={endDate} min={first ?? undefined} onChange={(e) => setEndDate(e.target.value)} required />
            </Field>
          ) : ends === "count" ? (
            <Field label="Payments" htmlFor={`${p}-count`} hint={until ? `Last one ${formatDate(until)}` : undefined}>
              <Input id={`${p}-count`} name="end_count" type="number" min={1} max={1000} value={endCount} onChange={(e) => setEndCount(e.target.value)} required />
            </Field>
          ) : null}
        </div>
      ) : null}
      {preview.length ? (
        <div className="rounded-2xl bg-brand-soft px-3 py-2 text-sm" aria-live="polite">
          <p className="mb-1 text-xs font-semibold">Next due dates</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {preview.map((d, i) => (
              <li key={`${d}-${i}`} className="tabular">
                {formatDate(d)}
                {d !== nominals[i] ? (
                  <span className="text-xs text-muted">
                    {" "}
                    (not {formatDate(nominals[i])}: {isWeekend(nominals[i]) ? "weekend" : isPhHoliday(nominals[i]) ? "holiday" : "moved"})
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
      <p className="text-xs text-muted">The next due date rolls forward by its schedule (paid early on weekends and holidays if set); installments count down by one.</p>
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
