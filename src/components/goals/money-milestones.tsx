import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Card, ProgressBar, StatusPill, type Tone } from "@/components/ui";
import { formatNumber, formatPct, formatPHP } from "@/lib/format";
import {
  drillQuery,
  type Milestone,
  type MilestoneStatus,
} from "@/lib/money-milestones";

const STATUS: Record<MilestoneStatus, { tone: Tone; label: string }> = {
  achieved: { tone: "good", label: "Achieved" },
  progress: { tone: "info", label: "In progress" },
  "not-started": { tone: "neutral", label: "Not started" },
  "needs-data": { tone: "warning", label: "Needs data" },
};

function show(
  value: number | null,
  unit: Milestone["details"][number]["unit"],
  text?: string,
): string {
  if (unit === "text") return text ?? "—";
  if (value === null || !Number.isFinite(value)) return "—";
  if (unit === "php") return formatPHP(value);
  if (unit === "pct") return formatPct(value, 1);
  if (unit === "months") return `${formatNumber(value, 1)} mo`;
  return formatNumber(value, 0);
}

/** The five MONEY milestone cards for the Savings section. */
export function MoneyMilestones({
  milestones,
  budget,
  budgetMonthLabel,
  isCurrentBudget,
}: {
  milestones: Milestone[];
  budget: number;
  budgetMonthLabel: string | null;
  isCurrentBudget: boolean;
}) {
  const achieved = milestones.filter((m) => m.status === "achieved").length;
  return (
    <section aria-labelledby="money-title" className="mb-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="money-title" className="text-base font-semibold">
          MONEY milestones{" "}
          <span className="text-sm font-normal text-muted">
            · {achieved} of 5 achieved
          </span>
        </h2>
        <p className="text-xs text-muted">
          {budget > 0 ? (
            <>
              Monthly budget {formatPHP(budget)}
              {budgetMonthLabel && !isCurrentBudget
                ? ` (from ${budgetMonthLabel})`
                : ""}{" "}
              ·{" "}
              <Link href="/budgets" className="underline">
                change
              </Link>
            </>
          ) : (
            <>
              No monthly budget yet ·{" "}
              <Link href="/budgets" className="underline">
                set one
              </Link>{" "}
              to get targets
            </>
          )}
        </p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {milestones.map((m) => {
          const s = STATUS[m.status];
          return (
            <li key={m.key} className="min-w-0">
              <Link
                href={`/transactions${drillQuery(m.key, m.drill)}`}
                aria-label={`${m.title}: ${s.label}. See the transactions behind it`}
                className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-brand"
              >
                <Card className="flex h-full flex-col gap-3 transition group-hover:border-brand group-hover:bg-surface-2/40">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      <span
                        aria-hidden
                        className="mr-1.5 inline-grid size-7 place-items-center rounded-2xl bg-tile text-xs font-bold text-tile-fg"
                      >
                        {m.key}
                      </span>
                      {m.title}
                      <span className="block text-xs font-normal text-muted">
                        {m.subtitle}
                      </span>
                    </h3>
                    <StatusPill tone={s.tone}>{s.label}</StatusPill>
                  </div>
                  <div>
                    <p className="text-xs text-muted">{m.kpiLabel}</p>
                    <p className="tabular text-xl font-semibold">
                      {show(m.kpi, m.kpiUnit)}
                    </p>
                    <p className="text-xs text-muted">
                      Target: {m.targetLabel}
                      {m.target !== null && m.kpiUnit === "php"
                        ? ` (${formatPHP(m.target)})`
                        : ""}
                    </p>
                  </div>
                  <div>
                    <div className="tabular mb-1 flex justify-between text-xs">
                      <span className="text-muted">Progress</span>
                      <span>
                        {m.progressPct === null
                          ? "—"
                          : formatPct(m.progressPct, 0)}
                      </span>
                    </div>
                    <ProgressBar
                      value={m.progressPct ?? 0}
                      tone={m.status === "achieved" ? "good" : "info"}
                      label={`${m.title} progress`}
                    />
                  </div>
                  <dl className="grid gap-1 text-xs">
                    {m.details.map((d) => (
                      <div key={d.label} className="flex justify-between gap-2">
                        <dt className="text-muted">{d.label}</dt>
                        <dd className="tabular text-right">
                          {show(d.value, d.unit, d.text)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {m.note ? (
                    <p className="text-[11px] text-muted">{m.note}</p>
                  ) : null}
                  <p className="mt-auto flex items-center gap-1 text-xs font-medium text-brand">
                    See the transactions{" "}
                    <ArrowRight
                      aria-hidden
                      className="size-3.5 transition group-hover:translate-x-0.5"
                    />
                  </p>
                </Card>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
