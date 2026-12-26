"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import { saveAccount } from "@/lib/actions/accounts";
import { ACCOUNT_TEMPLATES, ACCOUNT_TYPES } from "@/lib/constants";
import type { AccountType } from "@/lib/database.types";

export type AccountInitial = {
  id: string;
  name: string;
  account_type: AccountType;
  institution: string | null;
  currency_code: string;
  opening_balance: number;
  credit_limit: number | null;
  statement_day: number | null;
  due_day: number | null;
  billed_amount: number | null;
  sort_order: number;
};

export function AccountForm({ currencies, initial }: { currencies: string[]; initial?: AccountInitial }) {
  const [type, setType] = useState<AccountType>(initial?.account_type ?? "Bank");
  const [name, setName] = useState(initial?.name ?? "");
  const [institution, setInstitution] = useState(initial?.institution ?? "");
  const [currency, setCurrency] = useState(initial?.currency_code ?? "PHP");
  const isCard = type === "Credit Card";
  const opening = Number(initial?.opening_balance ?? 0);
  const p = initial?.id ?? "new";

  return (
    <ActionForm action={saveAccount}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      {!initial ? (
        <Field label="Start from a template" htmlFor={`${p}-tpl`}>
          <Select
            id={`${p}-tpl`}
            defaultValue=""
            onChange={(e) => {
              const t = ACCOUNT_TEMPLATES.find((x) => x.label === e.target.value);
              if (!t) return;
              setName(t.label);
              setType(t.type);
              setInstitution(t.institution);
              setCurrency(t.currency ?? "PHP");
            }}
          >
            <option value="">— Custom —</option>
            {(["Cash", "Bank", "E-Wallet", "Credit Card", "Investment"] as AccountType[]).map((group) => (
              <optgroup key={group} label={group}>
                {ACCOUNT_TEMPLATES.filter((t) => t.type === group).map((t) => (
                  <option key={t.label}>{t.label}</option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" htmlFor={`${p}-name`} className="col-span-2">
          <Input id={`${p}-name`} name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <Field label="Type" htmlFor={`${p}-type`}>
          <Select id={`${p}-type`} name="account_type" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Institution" htmlFor={`${p}-inst`}>
          <Input
            id={`${p}-inst`}
            name="institution"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder="BPI, GCash…"
            maxLength={60}
          />
        </Field>
        <Field label="Currency" htmlFor={`${p}-cur`}>
          <Select id={`${p}-cur`} name="currency_code" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field
          label={isCard ? "Opening amount" : "Opening balance"}
          htmlFor={`${p}-open`}
          hint={isCard ? undefined : "Balance before your first logged transaction"}
        >
          <Input
            id={`${p}-open`}
            name="opening_balance"
            inputMode="decimal"
            defaultValue={initial ? String(isCard ? Math.abs(opening) : opening) : ""}
            placeholder="0.00"
          />
        </Field>
      </div>

      {isCard ? (
        <div className="space-y-3 rounded-2xl bg-surface-2 p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="opening_is_owed" defaultChecked={!initial || opening < 0} className="size-4 accent-[var(--brand)]" />
            Opening amount is what I currently owe
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Credit limit" htmlFor={`${p}-limit`}>
              <Input id={`${p}-limit`} name="credit_limit" inputMode="decimal" defaultValue={initial?.credit_limit ?? ""} />
            </Field>
            <Field label="Last statement amount" htmlFor={`${p}-billed`}>
              <Input id={`${p}-billed`} name="billed_amount" inputMode="decimal" defaultValue={initial?.billed_amount ?? ""} />
            </Field>
            <Field label="Statement day (1–31)" htmlFor={`${p}-stmt`}>
              <Input id={`${p}-stmt`} name="statement_day" type="number" min={1} max={31} defaultValue={initial?.statement_day ?? ""} />
            </Field>
            <Field label="Due day (1–31)" htmlFor={`${p}-due`}>
              <Input id={`${p}-due`} name="due_day" type="number" min={1} max={31} defaultValue={initial?.due_day ?? ""} />
            </Field>
          </div>
        </div>
      ) : null}

      <input type="hidden" name="sort_order" value={initial?.sort_order ?? 0} />
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save account" : "Add account"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
