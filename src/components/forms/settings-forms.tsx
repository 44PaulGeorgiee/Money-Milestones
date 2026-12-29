"use client";

import { Check, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { ActionForm, safeAction, SubmitButton } from "@/components/action-form";
import { useToast } from "@/components/toast";
import { BUDGET_GROUPS, groupOf } from "@/lib/budget-groups";
import { cx, Field, Input, Select } from "@/components/ui";
import {
  addCurrency,
  deleteMyAccount,
  setDisplayCurrency,
  resetMyData,
  saveCategory,
  saveCurrency,
  saveSubcategory,
  updateProfile,
} from "@/lib/actions/settings";

const TIMEZONES = ["Asia/Manila", "Asia/Singapore", "Asia/Tokyo", "Asia/Dubai", "Europe/London", "America/Los_Angeles", "America/New_York", "Australia/Sydney"];

export function ProfileForm({ displayName, timezone }: { displayName: string; timezone: string }) {
  const zones = TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES];
  return (
    <ActionForm action={updateProfile} keepOpen>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Display name" htmlFor="display_name">
          <Input id="display_name" name="display_name" defaultValue={displayName} maxLength={60} />
        </Field>
        <Field label="Timezone (defines 'today' and month boundaries)" htmlFor="timezone">
          <Select id="timezone" name="timezone" defaultValue={timezone}>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm">Save profile</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** Inline rate editor for one currency row. */
export function RateForm({ code, name, symbol, rate }: { code: string; name: string; symbol: string; rate: number }) {
  return (
    <ActionForm action={saveCurrency} keepOpen className="flex items-center gap-2 space-y-0">
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name="symbol" value={symbol} />
      <label htmlFor={`rate-${code}`} className="sr-only">
        Pesos per 1 {code}
      </label>
      <Input
        id={`rate-${code}`}
        name="fx_rate_to_php"
        inputMode="decimal"
        defaultValue={rate}
        className="tabular w-28 py-1.5 text-right"
        required
      />
      <SubmitButton size="sm" variant="secondary">
        <Check aria-hidden className="size-3.5" />
        <span className="sr-only">Save {code} rate</span>
      </SubmitButton>
    </ActionForm>
  );
}

const COMMON_CURRENCIES = ["AUD", "CAD", "CHF", "CNY", "GBP", "HKD", "KRW", "AED", "SAR", "QAR", "KWD", "TWD", "THB", "MYR", "IDR", "VND", "INR", "NZD"];

/**
 * "Show values as": PHP, then every currency you have, then "Add a currency"
 * (code only; the rate is fetched, and values switch to it).
 */
export function DisplayCurrencyPicker({
  current,
  options,
}: {
  current: string;
  options: { code: string; name: string; symbol: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const [choice, setChoice] = useState(current);
  const [adding, setAdding] = useState(false);
  const { notify } = useToast();
  const shown = pending ? choice : current;
  const have = new Set(options.map((o) => o.code));

  const pick = (code: string) => {
    if (code === current || pending) return;
    setChoice(code);
    startTransition(async () => {
      const r = await safeAction(() => setDisplayCurrency(code));
      if (r.ok) {
        if (r.message) notify(r.message, "success");
      } else notify(r.error ?? "Could not change the currency", "error");
    });
  };

  return (
    <div>
      <div role="radiogroup" aria-label="Show values as" className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.code === shown;
          return (
            <button
              key={o.code}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={pending}
              onClick={() => pick(o.code)}
              title={o.name}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-sm font-medium transition disabled:opacity-60",
                on ? "border-tile bg-tile text-tile-fg" : "border-border bg-surface hover:bg-surface-2",
              )}
            >
              {on ? <Check aria-hidden className="size-3.5" /> : null}
              {o.code}
              {o.symbol ? <span className={on ? "opacity-80" : "text-muted"}>{o.symbol}</span> : null}
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-2xl border border-dashed border-border px-3 py-2 text-sm font-medium text-muted transition hover:bg-surface-2"
        >
          <Plus aria-hidden className="size-3.5" /> Add a currency
        </button>
      </div>
      {adding ? (
        <ActionForm action={addCurrency} resetOnSuccess keepOpen className="mt-3 flex flex-wrap items-end gap-2 space-y-0">
          <Field label="Currency code" htmlFor="add-cur" hint="The rate is fetched for you.">
            <Input id="add-cur" name="code" list="add-cur-list" placeholder="HKD" maxLength={3} required autoFocus className="w-32 uppercase" />
          </Field>
          <datalist id="add-cur-list">
            {COMMON_CURRENCIES.filter((c) => !have.has(c)).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <SubmitButton size="sm">Add and show</SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

export function CategoryForm({
  initial,
}: {
  initial?: { id: string; name: string; kind: "expense" | "income"; icon: string | null; budget_group?: string | null };
}) {
  const p = initial?.id ?? "new";
  const [kind, setKind] = useState(initial?.kind ?? "expense");
  return (
    <ActionForm action={saveCategory} resetOnSuccess={!initial}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-[4rem_1fr] gap-3 sm:grid-cols-[4rem_1fr_9rem]">
        <Field label="Icon" htmlFor={`${p}-icon`}>
          <Input id={`${p}-icon`} name="icon" defaultValue={initial?.icon ?? ""} placeholder="🍜" maxLength={8} />
        </Field>
        <Field label="Name" htmlFor={`${p}-cname`}>
          <Input id={`${p}-cname`} name="name" defaultValue={initial?.name} required maxLength={60} />
        </Field>
        <Field label="Kind" htmlFor={`${p}-kind`} className="col-span-2 sm:col-span-1">
          <Select id={`${p}-kind`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as "expense" | "income")}>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </Select>
        </Field>
        {kind === "expense" ? (
          <Field label="Budget group" htmlFor={`${p}-group`} className="col-span-2 sm:col-span-3">
            <Select
              id={`${p}-group`}
              name="budget_group"
              defaultValue={initial ? groupOf(initial) : ""}
            >
              {initial ? null : <option value="">Automatic (by name)</option>}
              {BUDGET_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm">{initial ? "Save category" : "Add category"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function SubcategoryForm({ categoryId, categoryName }: { categoryId: string; categoryName: string }) {
  return (
    <ActionForm action={saveSubcategory} resetOnSuccess keepOpen className="flex items-center gap-2 space-y-0">
      <input type="hidden" name="category_id" value={categoryId} />
      <label htmlFor={`sub-${categoryId}`} className="sr-only">
        New subcategory under {categoryName}
      </label>
      <Input id={`sub-${categoryId}`} name="name" placeholder="Add subcategory" required maxLength={60} className="py-1.5 text-xs" />
      <SubmitButton size="sm" variant="secondary">
        Add
      </SubmitButton>
    </ActionForm>
  );
}

export function ResetDataForm() {
  return (
    <ActionForm action={resetMyData}>
      <p className="text-sm">
        Deletes all transactions, wallets, budgets, cashflow items, goals, debts, investments, categories, Archive snapshots and receipts.
        Your login stays, and default categories and a Cash wallet are re-created.
      </p>
      <Field label='Type "RESET" to confirm' htmlFor="reset-confirm">
        <Input id="reset-confirm" name="confirm" autoComplete="off" required />
      </Field>
      <Field label="Your password (leave empty if you just signed in with an email link)" htmlFor="reset-password">
        <Input id="reset-password" name="password" type="password" autoComplete="current-password" />
      </Field>
      <div className="flex justify-end">
        <SubmitButton variant="danger">Reset all data</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function DeleteAccountForm() {
  return (
    <ActionForm action={deleteMyAccount}>
      <p className="text-sm">
        Permanently deletes your login and every record and receipt you own. Download a backup first. This cannot be
        undone.
      </p>
      <Field label='Type "DELETE" to confirm' htmlFor="delete-confirm">
        <Input id="delete-confirm" name="confirm" autoComplete="off" required />
      </Field>
      <Field label="Your password (leave empty if you just signed in with an email link)" htmlFor="delete-password">
        <Input id="delete-password" name="password" type="password" autoComplete="current-password" />
      </Field>
      <div className="flex justify-end">
        <SubmitButton variant="danger">Delete my account</SubmitButton>
      </div>
    </ActionForm>
  );
}
