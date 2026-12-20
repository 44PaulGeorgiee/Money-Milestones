"use client";

import { Check } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import {
  deleteMyAccount,
  resetMyData,
  saveCategory,
  saveCurrency,
  saveSubcategory,
  updateDisplayCurrency,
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

/** "Show investments in": display currency, PHP by default. */
export function DisplayCurrencyForm({ current, codes }: { current: string; codes: string[] }) {
  const options = codes.includes(current) ? codes : [current, ...codes];
  return (
    <ActionForm action={updateDisplayCurrency} keepOpen className="flex flex-wrap items-end gap-2 space-y-0">
      <Field label="Show investments in" htmlFor="display_currency" className="min-w-40 flex-1">
        <Select id="display_currency" name="display_currency" defaultValue={current}>
          {options.map((c) => (
            <option key={c} value={c}>
              {c === "PHP" ? "PHP (default)" : c}
            </option>
          ))}
        </Select>
      </Field>
      <SubmitButton size="sm">Save</SubmitButton>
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

export function AddCurrencyForm() {
  return (
    <ActionForm action={saveCurrency} resetOnSuccess>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Code" htmlFor="cur-code">
          <Input id="cur-code" name="code" placeholder="HKD" maxLength={3} required className="uppercase" />
        </Field>
        <Field label="Name" htmlFor="cur-name">
          <Input id="cur-name" name="name" placeholder="Hong Kong Dollar" required />
        </Field>
        <Field label="Symbol" htmlFor="cur-sym">
          <Input id="cur-sym" name="symbol" placeholder="HK$" maxLength={5} />
        </Field>
        <Field label="₱ per 1 unit" htmlFor="cur-rate">
          <Input id="cur-rate" name="fx_rate_to_php" inputMode="decimal" placeholder="7.50" required />
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm">Add currency</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function CategoryForm({ initial }: { initial?: { id: string; name: string; kind: "expense" | "income"; icon: string | null } }) {
  const p = initial?.id ?? "new";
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
          <Select id={`${p}-kind`} name="kind" defaultValue={initial?.kind ?? "expense"}>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </Select>
        </Field>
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
        Deletes all transactions, wallets, budgets, cashflow items, goals, debts, investments, categories and receipts.
        Your login stays, and default categories and a Cash wallet are re-created.
      </p>
      <Field label='Type "RESET" to confirm' htmlFor="reset-confirm">
        <Input id="reset-confirm" name="confirm" autoComplete="off" required />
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
      <div className="flex justify-end">
        <SubmitButton variant="danger">Delete my account</SubmitButton>
      </div>
    </ActionForm>
  );
}
