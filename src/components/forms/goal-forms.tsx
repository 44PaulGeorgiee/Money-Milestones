"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cx, Field, Input, Select, Textarea } from "@/components/ui";
import { contributeToGoal, saveGoal } from "@/lib/actions/goals";
import { evaluateExpression } from "@/lib/calc";
import { daysBetween } from "@/lib/dates";
import { formatPHP } from "@/lib/format";

type Acct = { id: string; name: string; balance_php?: number };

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
  const [keptIn, setKeptIn] = useState(initial?.account_id ?? "");
  const keptWallet = accounts.find((a) => a.id === keptIn) ?? null;
  const p = initial?.id ?? "new";
  const t = evaluateExpression(target);
  // Kept in a wallet: the saved amount is that wallet's balance.
  const s = keptWallet ? Math.max(keptWallet.balance_php ?? 0, 0) : evaluateExpression(saved || "0");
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
        {keptWallet ? (
          <div className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Saved so far</span>
            <span className="tabular rounded-2xl bg-surface-2 px-3.5 py-2.5">{formatPHP(Math.max(keptWallet.balance_php ?? 0, 0))}</span>
            <span className="text-xs text-muted">{keptWallet.name}&apos;s balance</span>
          </div>
        ) : (
          <Field label="Saved so far (₱)" htmlFor={`${p}-saved`}>
            <Input id={`${p}-saved`} name="current_saved" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" />
          </Field>
        )}
        <Field label="Target date" htmlFor={`${p}-date`}>
          <Input id={`${p}-date`} name="target_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Kept in (optional)" htmlFor={`${p}-acct`}>
          <Select id={`${p}-acct`} name="account_id" value={keptIn} onChange={(e) => setKeptIn(e.target.value)}>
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

export type GoalWallet = { id: string; name: string; account_type: string; balance_php: number };
/** `linked`: the goal is kept in a wallet and its saved amount follows that wallet's balance. */
export type ContributeGoal = { id: string; name: string; account_id: string | null; current_saved: number; linked?: boolean };

const SPENDABLE = ["E-Wallet", "Bank", "Cash"];

/** The wallet money most likely comes from: the richest spendable wallet that isn't the goal's own. */
function defaultWallet(wallets: GoalWallet[], kept: string | null): string {
  const pick = wallets
    .filter((w) => w.id !== kept && SPENDABLE.includes(w.account_type))
    .sort((a, b) => b.balance_php - a.balance_php)[0];
  return pick?.id ?? wallets.find((w) => w.id !== kept)?.id ?? "";
}

export function ContributeForm({
  goal,
  wallets,
  suggested,
}: {
  goal: ContributeGoal;
  wallets: GoalWallet[];
  suggested: number | null;
}) {
  const [direction, setDirection] = useState<"add" | "withdraw">("add");
  const [amountText, setAmountText] = useState(suggested ? suggested.toFixed(2) : "");
  const [wallet, setWallet] = useState(() => defaultWallet(wallets, goal.account_id));
  const [goalWallet, setGoalWallet] = useState("new");
  const add = direction === "add";
  const amount = evaluateExpression(amountText) ?? 0;
  const byId = new Map(wallets.map((w) => [w.id, w]));
  const kept = goal.account_id ? byId.get(goal.account_id) ?? null : null;
  const other = wallet ? byId.get(wallet) ?? null : null;
  const needsHome = !goal.account_id && !!other;
  const home = needsHome ? (goalWallet === "new" ? { name: goal.name, id: "new" } : byId.get(goalWallet) ?? null) : kept;
  const moves = !!other && !!home && other.id !== home.id;
  const p = `c-${goal.id}`;

  let hint: string;
  let warn: string | null = null;
  if (!other) hint = "No wallet changes. Only the goal's saved amount changes.";
  else if (!moves && needsHome) hint = `${goal.name} will follow ${other.name}'s balance (${formatPHP(other.balance_php)}).`;
  else if (!moves) hint = `Already in ${other.name}. Only the goal's saved amount changes.`;
  else if (add) {
    hint = `${formatPHP(amount)} moves from ${other.name} to ${home!.name}.`;
    if (other.account_type !== "Credit Card" && amount > other.balance_php + 0.005) {
      warn = `${other.name} only has ${formatPHP(other.balance_php)}.`;
    }
  } else hint = `${formatPHP(amount)} moves from ${home!.name} back to ${other.name}.`;
  if (!add && amount > goal.current_saved + 0.005) warn = `Only ${formatPHP(goal.current_saved)} is saved in this goal.`;

  return (
    <ActionForm action={contributeToGoal}>
      <input type="hidden" name="goal_id" value={goal.id} />
      <input type="hidden" name="direction" value={direction} />
      <div role="radiogroup" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-full bg-surface-2 p-1">
        {(["add", "withdraw"] as const).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={direction === d}
            onClick={() => {
              setDirection(d);
              setWallet(defaultWallet(wallets, goal.account_id));
            }}
            className={cx(
              "rounded-full py-1.5 text-xs font-semibold",
              direction === d ? "bg-tile text-tile-fg shadow-sm" : "text-muted hover:text-text",
            )}
          >
            {d === "add" ? "Add money" : "Withdraw"}
          </button>
        ))}
      </div>
      <Field label="Amount (₱)" htmlFor={`${p}-amount`}>
        <Input
          id={`${p}-amount`}
          name="amount"
          inputMode="decimal"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          required
          autoFocus
        />
      </Field>
      <Field label={add ? "Take the money from" : "Put the money back in"} htmlFor={`${p}-wallet`}>
        <Select id={`${p}-wallet`} name="wallet" value={wallet} onChange={(e) => setWallet(e.target.value)}>
          {/* A goal kept in a wallet already counts that wallet's money: only other wallets make sense here. */}
          {wallets
            .filter((w) => w.id !== goal.account_id)
            .map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {formatPHP(w.balance_php)}
              </option>
            ))}
          {goal.account_id ? null : (
            <option value="">{add ? "Not from a wallet (interest, a correction)" : "Don't move money (a correction)"}</option>
          )}
        </Select>
      </Field>
      {needsHome ? (
        <Field label="Keep this goal's money in" htmlFor={`${p}-home`}>
          <Select id={`${p}-home`} name="goal_wallet" value={goalWallet} onChange={(e) => setGoalWallet(e.target.value)}>
            <option value="new">New wallet: {goal.name}</option>
            {wallets
              .filter((w) => w.id !== wallet)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </Select>
        </Field>
      ) : null}
      <p className="rounded-2xl bg-brand-soft px-3 py-2 text-sm" aria-live="polite">
        {hint}
        {kept ? (
          <span className="mt-1 block text-xs text-muted">
            This goal follows {kept.name}&apos;s balance, so money already there is already counted.
          </span>
        ) : null}
        {warn ? <span className="mt-1 block font-semibold text-critical">{warn}</span> : null}
      </p>
      <div className="flex justify-end">
        <SubmitButton>{add ? "Add to goal" : "Withdraw"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
