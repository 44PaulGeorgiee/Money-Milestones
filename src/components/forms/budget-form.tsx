"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { saveBudget } from "@/lib/actions/budgets";

type Cat = { id: string; name: string; icon: string | null };
type Sub = { id: string; name: string; category_id: string };

export function BudgetForm({
  month,
  categories,
  subcategories,
  initial,
}: {
  month: string; // YYYY-MM-01
  categories: Cat[];
  subcategories: Sub[];
  initial?: { id: string; category_id: string; subcategory_id: string | null; limit_amount: number; notes: string | null };
}) {
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const subs = subcategories.filter((s) => s.category_id === categoryId);
  const p = initial?.id ?? "new";

  return (
    <ActionForm action={saveBudget}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Month" htmlFor={`${p}-month`}>
          <Input id={`${p}-month`} name="month" type="month" defaultValue={month.slice(0, 7)} required />
        </Field>
        <Field label="Monthly limit (₱)" htmlFor={`${p}-limit`}>
          <Input
            id={`${p}-limit`}
            name="limit_amount"
            inputMode="decimal"
            defaultValue={initial?.limit_amount ?? ""}
            placeholder="5,000"
            required
          />
        </Field>
        <Field label="Category" htmlFor={`${p}-cat`}>
          <Select id={`${p}-cat`} name="category_id" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">— Select —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ""}
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subcategory (optional)" htmlFor={`${p}-sub`}>
          <Select id={`${p}-sub`} name="subcategory_id" defaultValue={initial?.subcategory_id ?? ""} disabled={subs.length === 0}>
            <option value="">Whole category</option>
            {subs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Textarea id={`${p}-notes`} name="notes" defaultValue={initial?.notes ?? ""} maxLength={500} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save budget" : "Add budget"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
