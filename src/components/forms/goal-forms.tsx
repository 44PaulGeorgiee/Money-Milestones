"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cx, Field, Input, Select, Textarea } from "@/components/ui";
import { contributeToGoal, saveGoal } from "@/lib/actions/goals";
import { evaluateExpression } from "@/lib/calc";
import { daysBetween } from "@/lib/dates";
import { formatPHP } from "@/lib/format";

type Acct = { id: string; name: string };

export type GoalInitial = {
  id: string;
  name: string;
  target_amount: number;
  current_saved: number;
  target_date: string | null;
  account_id: string | null;
  notes: string | null;
};

/** Same formula as the savings_goal_progress view (current month counts as one). */
function monthlyNeeded(target: number, saved: number, targetDate: string, today: string): number | null {
  if (!targetDate || daysBetween(today, targetDate) < 0) return null;
  const months =
    (Number(targetDate.slice(0, 4)) - Number(today.slice(0, 4))) * 12 +
    (Number(targetDate.slice(5, 7)) - Number(today.slice(5, 7))) +
    1;
  return Math.max(target - saved, 0) / Math.max(months, 1);
}

export function GoalForm({ accounts, today, initial }: { accounts: Acct[]; today: string; initial?: GoalInitial }) {
  const [target, setTarget] = useState(initial ? String(initial.target_amount) : "");
  const [saved, setSaved] = useState(initial ? String(initial.current_saved) : "");
  const [date, setDate] = useState(initial?.target_date ?? "");
  const p = initial?.id ?? "new";
  const t = evaluateExpression(target);
  const s = evaluateExpression(saved || "0");
  const preview = t !== null && s !== null && date ? monthlyNeeded(t, s, date, today) : null;

  return (
    <ActionForm action={saveGoal}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <Field label="Goal name" htmlFor={`${p}-name`}>
        <Input id={`${p}-name`} name="name" defaultValue={initial?.name} placeholder="Emergency fund, Japan trip…" required maxLength={100} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Target (₱)" htmlFor={`${p}-target`}>
          <Input id={`${p}-target`} name="target_amount" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} required />
        </Field>
        <Field label="Saved so far (₱)" htmlFor={`${p}-saved`}>
          <Input id={`${p}-saved`} name="current_saved" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Target date" htmlFor={`${p}-date`}>
          <Input id={`${p}-date`} name="target_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Kept in (optional)" htmlFor={`${p}-acct`}>
          <Select id={`${p}-acct`} name="account_id" defaultValue={initial?.account_id ?? ""}>
            <option value="">— None —</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {preview !== null ? (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm">
          Set aside <strong className="tabular">{formatPHP(preview)}</strong> per month to hit it on time.
        </p>
      ) : null}
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Textarea id={`${p}-notes`} name="notes" defaultValue={initial?.notes ?? ""} maxLength={1000} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save goal" : "Create goal"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function ContributeForm({ goalId, suggested }: { goalId: string; suggested: number | null }) {
  const [direction, setDirection] = useState<"add" | "withdraw">("add");
  return (
    <ActionForm action={contributeToGoal}>
      <input type="hidden" name="goal_id" value={goalId} />
      <input type="hidden" name="direction" value={direction} />
      <div role="radiogroup" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
        {(["add", "withdraw"] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={direction === d}
            onClick={() => setDirection(d)}
            className={cx("rounded-lg py-1.5 text-xs font-medium", direction === d ? "bg-surface shadow-sm" : "text-muted")}
          >
            {d === "add" ? "Add money" : "Withdraw"}
          </button>
        ))}
      </div>
      <Field label="Amount (₱)" htmlFor={`c-${goalId}`}>
        <Input
          id={`c-${goalId}`}
          name="amount"
          inputMode="decimal"
          defaultValue={suggested ? suggested.toFixed(2) : ""}
          required
          autoFocus
        />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{direction === "add" ? "Add to goal" : "Withdraw"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
