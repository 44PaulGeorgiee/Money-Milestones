"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { saveBudget } from "@/lib/actions/budgets";
import { BUDGET_GROUP_HINT, BUDGET_GROUPS, type BudgetGroup, groupOf, isBudgetGroup } from "@/lib/budget-groups";

type Cat = { id: string; name: string; icon: string | null; budget_group?: string | null };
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
  initial?: {
    id: string;
    budget_group?: string | null;
    category_id: string | null;
    subcategory_id: string | null;
    limit_amount: number;
    notes: string | null;
  };
}) {
  const initialCat = categories.find((c) => c.id === initial?.category_id);
  const [group, setGroup] = useState<BudgetGroup | "">(
    isBudgetGroup(initial?.budget_group) ? initial.budget_group : initialCat ? groupOf(initialCat) : "",
  );
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const inGroup = group ? categories.filter((c) => groupOf(c) === group) : [];
  const subs = categoryId ? subcategories.filter((s) => s.category_id === categoryId) : [];
  const p = initial?.id ?? "new";

  return (
    <ActionForm action={saveBudget}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Month" htmlFor={`${p}-month`}>
          <Input id={`${p}-month`} name="month" type="month" defaultValue={month.slice(0, 7)} required />
        </Field>
        <Field label={group === "Savings" ? "Monthly target (₱)" : "Monthly limit (₱)"} htmlFor={`${p}-limit`}>
          <Input
            id={`${p}-limit`}
            name="limit_amount"
            inputMode="decimal"
            defaultValue={initial?.limit_amount ?? ""}
            placeholder="5,000"
            required
          />
        </Field>
        <Field label="Category" htmlFor={`${p}-group`} hint={group ? BUDGET_GROUP_HINT[group] : undefined}>
          <Select
            id={`${p}-group`}
            name="budget_group"
            value={group}
            onChange={(e) => {
              setGroup(e.target.value as BudgetGroup);
              setCategoryId("");
            }}
            required
          >
            <option value="">— Select —</option>
            {BUDGET_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Only one category (optional)" htmlFor={`${p}-cat`}>
          <Select
            id={`${p}-cat`}
            name="category_id"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={inGroup.length === 0}
          >
            <option value="">{group ? `All of ${group}` : "All categories in the group"}</option>
            {inGroup.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ""}
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        {subs.length ? (
          <Field label="Subcategory (optional)" htmlFor={`${p}-sub`} className="col-span-2">
            <Select id={`${p}-sub`} name="subcategory_id" defaultValue={initial?.subcategory_id ?? ""}>
              <option value="">Whole category</option>
              {subs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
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
