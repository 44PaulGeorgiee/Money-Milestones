"use client";

import { Copy, House, PiggyBank, ShoppingBag, type LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import { useToast } from "@/components/toast";
import { Button, Card, Field, Input, ProgressBar, StatusPill, cx } from "@/components/ui";
import { evaluateExpression } from "@/lib/calc";
import { formatPHP } from "@/lib/format";
import { checkSplit, splitIncome, SPLIT_PRESETS } from "@/lib/income-split";

type BucketKey = "needs" | "wants" | "savings";

const BUCKETS: { key: BucketKey; label: string; icon: LucideIcon; examples: string }[] = [
  { key: "needs", label: "Needs", icon: House, examples: "Rent, bills, groceries, transport, loan payments" },
  { key: "wants", label: "Wants", icon: ShoppingBag, examples: "Dining out, shopping, subscriptions, travel" },
  { key: "savings", label: "Savings", icon: PiggyBank, examples: "Emergency fund, goals, investments" },
];

/**
 * Income Splitter: enter an income and the % for needs, wants and savings;
 * get the peso amount for each. Runs entirely in the browser (nothing saved).
 */
export function IncomeSplitter() {
  const id = useId();
  const { notify } = useToast();
  const [incomeText, setIncomeText] = useState("");
  const [pct, setPct] = useState<Record<BucketKey, string>>({ needs: "50", wants: "30", savings: "20" });

  // Income accepts the app's calculator syntax: 30k, 25,000, 15000+5000.
  const income = incomeText.trim() ? evaluateExpression(incomeText) : null;
  const parts = BUCKETS.map((b) => ({ key: b.key, pct: pct[b.key].trim() === "" ? 0 : Number(pct[b.key]) }));
  const check = checkSplit(income, parts);
  const result = check.ok && income !== null ? splitIncome(income, parts) : null;
  const totalPct = Math.round(parts.reduce((s, p) => s + (Number.isFinite(p.pct) ? p.pct : 0), 0) * 100) / 100;

  const totalTone = totalPct === 100 ? "good" : totalPct > 100 ? "critical" : "warning";
  const totalLabel =
    totalPct === 100
      ? "Adds up to 100%"
      : totalPct > 100
        ? `${totalPct}%: ${Math.round((totalPct - 100) * 100) / 100}% too much`
        : `${totalPct}%: ${Math.round((100 - totalPct) * 100) / 100}% unassigned`;

  function applyPreset(p: (typeof SPLIT_PRESETS)[number]) {
    setPct({ needs: String(p.needs), wants: String(p.wants), savings: String(p.savings) });
  }

  async function copyBreakdown() {
    if (!result || income === null) return;
    const lines = [
      `Income: ${formatPHP(income)}`,
      ...result.parts.map((p) => `${BUCKETS.find((b) => b.key === p.key)!.label} (${p.pct}%): ${formatPHP(p.amount)}`),
      ...(result.unassigned > 0 ? [`Unassigned: ${formatPHP(result.unassigned)}`] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      notify("Breakdown copied");
    } catch {
      notify("Couldn't copy. Select the amounts and copy them manually.", "error");
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
      <Card className="space-y-4">
        <Field
          label="Income to split"
          htmlFor={`${id}-income`}
          hint={
            incomeText.trim() && income === null
              ? "Enter a number, like 30000, 30k or 25,000."
              : income !== null && /[^\d.,\s]/.test(incomeText)
                ? `= ${formatPHP(income)}`
                : "Monthly salary, a paycheck, a bonus: any amount. Accepts 30k or 15000+5000."
          }
        >
          <Input
            id={`${id}-income`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="e.g. 10,000"
            value={incomeText}
            onChange={(e) => setIncomeText(e.target.value)}
            aria-invalid={Boolean(incomeText.trim()) && income === null}
            autoFocus
          />
        </Field>

        <fieldset className="space-y-3">
          <legend className="text-xs font-medium text-muted">How much of it goes to each?</legend>
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => (
              <Field key={b.key} label={`${b.label} %`} htmlFor={`${id}-${b.key}`}>
                <Input
                  id={`${id}-${b.key}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="any"
                  value={pct[b.key]}
                  onChange={(e) => setPct((cur) => ({ ...cur, [b.key]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
          <StatusPill tone={totalTone}>{totalLabel}</StatusPill>
        </fieldset>

        <div>
          <p className="mb-2 text-xs font-medium text-muted">Quick presets</p>
          <div className="flex flex-wrap gap-2">
            {SPLIT_PRESETS.map((p) => {
              const active = Number(pct.needs) === p.needs && Number(pct.wants) === p.wants && Number(pct.savings) === p.savings;
              return (
                <button
                  key={p.label}
                  type="button"
                  title={p.hint}
                  aria-pressed={active}
                  onClick={() => applyPreset(p)}
                  className={cx(
                    "rounded-full border px-3 py-1 text-xs transition tabular",
                    active ? "border-brand bg-brand-soft font-medium text-brand" : "border-border hover:bg-surface-2",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <section aria-live="polite" aria-label="Your split" className="space-y-3">
        {result && income !== null ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <p className="text-sm text-muted">
                Splitting <span className="tabular font-semibold text-text">{formatPHP(income)}</span>
              </p>
              <Button variant="ghost" size="sm" onClick={copyBreakdown}>
                <Copy aria-hidden className="size-3.5" /> Copy breakdown
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {BUCKETS.map((b) => {
                const part = result.parts.find((p) => p.key === b.key)!;
                const Icon = b.icon;
                return (
                  <Card key={b.key} className="space-y-2">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <Icon aria-hidden className="size-4 text-muted" /> {b.label}
                      <span className="tabular ml-auto text-xs text-muted">{part.pct}%</span>
                    </p>
                    <p className="tabular text-2xl font-semibold tracking-tight">{formatPHP(part.amount)}</p>
                    <ProgressBar value={part.pct} label={`${b.label}: ${part.pct}% of income`} />
                    <p className="text-xs text-muted">{b.examples}</p>
                  </Card>
                );
              })}
            </div>
            {result.unassigned > 0 ? (
              <p className="text-sm">
                <StatusPill tone="warning">Unassigned</StatusPill>{" "}
                <span className="tabular font-medium">{formatPHP(result.unassigned)}</span>{" "}
                <span className="text-muted">({Math.round((100 - result.totalPct) * 100) / 100}% of your income isn&apos;t in a bucket yet)</span>
              </p>
            ) : null}
          </>
        ) : (
          <Card className="flex min-h-40 items-center justify-center text-center text-sm text-muted">
            {check.ok ? null : check.reason === "no-income" ? "Enter your income to see how it splits." : check.message}
          </Card>
        )}
      </section>
    </div>
  );
}
