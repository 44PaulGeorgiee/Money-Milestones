import { ChevronLeft, ChevronRight, Copy, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { BudgetForm } from "@/components/forms/budget-form";
import {
  buttonClass,
  Card,
  CardTitle,
  EmptyState,
  PageHeader,
  PageSkeleton,
  ProgressBar,
  StatusPill,
} from "@/components/ui";
import { copyBudgets, deleteBudget } from "@/lib/actions/budgets";
import { getRefData, getToday, requireUser, unwrap } from "@/lib/data";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { BudgetStatusRow } from "@/lib/database.types";
import { addMonths, monthLabel, monthStart, nextMonthStart, parseMonthParam } from "@/lib/dates";
import { categorySummary } from "@/lib/finance";
import { BUDGET_GROUPS, type BudgetGroup, groupOf, groupTotals, isBudgetGroup } from "@/lib/budget-groups";
import { formatPct, formatPHP } from "@/lib/format";
import { HEALTH_TONE } from "@/lib/tones";
import { firstParam, type PagePropsWithSearch, type SearchParams } from "@/lib/page-props";

export const metadata: Metadata = { title: "Budgets" };

export default function BudgetsPage(props: PagePropsWithSearch) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Budgets" />
          <PageSkeleton cards={3} />
        </>
      }
    >
      <BudgetsContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function BudgetsContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const { supabase } = await requireUser();
  const [ref, today] = await Promise.all([getRefData(), getToday()]);
  const month = parseMonthParam(firstParam(params.month)) ?? monthStart(today);
  const prev = addMonths(month, -1);
  const next = nextMonthStart(month);

  const [budgetsRes, txRes] = await Promise.all([
    supabase.from("budget_status").select("*").eq("month", month).order("category_name").order("subcategory_name", { nullsFirst: true }),
    fetchAll((a, b) =>
      supabase
        .from("transactions")
        .select("id, tx_type, status, category_id, amount_php")
        .eq("tx_type", "Expense")
        .eq("status", "Paid")
        .gte("tx_date", month)
        .lt("tx_date", next)
        .order("id")
        .range(a, b),
    ),
  ]);
  const expenseCats = ref.categories.filter((c) => c.kind === "expense" && !c.is_archived);
  const catById = new Map(ref.categories.map((c) => [c.id, c]));
  const groupOfCat = (id: string): BudgetGroup => {
    const c = catById.get(id);
    return c ? groupOf(c) : "Wants";
  };
  // Before the budget-groups migration rows have no budget_group: take it from the category.
  const budgets = (unwrap(budgetsRes, "budgets") as BudgetStatusRow[]).map((b) => ({
    ...b,
    budget_group: isBudgetGroup(b.budget_group) ? b.budget_group : b.category_id ? groupOfCat(b.category_id) : "Wants",
  }));

  // Totals per group without double counting (a group line wins over its category lines).
  const totals = groupTotals(budgets);
  const totalLimit = totals.Needs.limit + totals.Wants.limit;
  const totalSpent = totals.Needs.actual + totals.Wants.actual;
  const budgetedGroups = new Set(budgets.filter((b) => !b.category_id).map((b) => b.budget_group));
  const budgetedCats = new Set(budgets.map((b) => b.category_id));
  const unbudgeted = categorySummary(txRes.data ?? [], ref.categories).filter(
    (c) => !c.id || (!budgetedCats.has(c.id) && !budgetedGroups.has(groupOfCat(c.id))),
  );
  const overCount = budgets.filter((b) => b.status === "Over Budget").length;
  const sections = BUDGET_GROUPS.map((g) => ({
    group: g,
    rows: budgets
      .filter((b) => b.budget_group === g)
      // Whole-group line first, then its categories.
      .sort((a, b) => Number(Boolean(a.category_id)) - Number(Boolean(b.category_id))),
  })).filter((x) => x.rows.length);

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Monthly limits for Needs and Wants, and a target for Savings, vs. what you actually paid."
        actions={
          <Dialog title="Add budget" trigger={<><Plus aria-hidden className="size-4" /> Add budget</>}>
            <BudgetForm month={month} categories={expenseCats} subcategories={ref.subcategories} />
          </Dialog>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`/budgets?month=${prev.slice(0, 7)}`} className={buttonClass("secondary", "sm")} aria-label="Previous month">
          <ChevronLeft aria-hidden className="size-4" />
        </Link>
        <h2 className="min-w-36 text-center font-semibold">{monthLabel(month)}</h2>
        <Link href={`/budgets?month=${next.slice(0, 7)}`} className={buttonClass("secondary", "sm")} aria-label="Next month">
          <ChevronRight aria-hidden className="size-4" />
        </Link>
        {month !== monthStart(today) ? (
          <Link href="/budgets" className={buttonClass("ghost", "sm")}>
            This month
          </Link>
        ) : null}
        <ActionButton action={copyBudgets.bind(null, prev, month)} variant="secondary" className="ml-auto">
          <Copy aria-hidden className="size-3.5" /> Copy {monthLabel(prev).split(" ")[0]}&apos;s budgets
        </ActionButton>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-muted">Budgeted (Needs + Wants)</p>
          <p className="tabular mt-1 text-lg font-semibold">{formatPHP(totalLimit)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Spent</p>
          <p className="tabular mt-1 text-lg font-semibold">{formatPHP(totalSpent)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Remaining</p>
          <p className={`tabular mt-1 text-lg font-semibold ${totalLimit - totalSpent < 0 ? "text-critical" : ""}`}>
            {formatPHP(totalLimit - totalSpent)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Saved (Savings target)</p>
          <p className="tabular mt-1 text-lg font-semibold">
            {formatPHP(totals.Savings.actual)}
            {totals.Savings.lines ? <span className="text-sm font-normal text-muted"> of {formatPHP(totals.Savings.limit)}</span> : null}
          </p>
          <p className="text-xs text-muted">
            {overCount} line{overCount === 1 ? "" : "s"} over budget
          </p>
        </Card>
      </div>

      {budgets.length === 0 ? (
        <EmptyState icon={PiggyBank} title={`No budgets for ${monthLabel(month)}`}>
          Add a limit for Needs, Wants or Savings, or copy last month&apos;s budgets.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {sections.map(({ group, rows }) => (
            <Card key={group} className="p-0 sm:p-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2.5">
                <h3 className="text-sm font-semibold">{group}</h3>
                <span className="tabular text-xs text-muted">
                  {formatPHP(totals[group].actual)} of {formatPHP(totals[group].limit)}
                  {group === "Savings" ? " saved" : " spent"}
                </span>
              </div>
              <ul className="divide-y divide-border">
                {rows.map((b) => {
                  const name = b.subcategory_name ?? b.category_name;
                  const saving = b.budget_group === "Savings";
                  const reached = Number(b.actual_spent) >= Number(b.limit_amount) && Number(b.limit_amount) > 0;
                  return (
                    <li key={b.id} className={`space-y-2 px-4 py-3 ${b.subcategory_id ? "pl-12 sm:pl-14" : b.category_id ? "pl-8 sm:pl-10" : ""}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 flex-1 truncate text-sm font-medium">
                          {b.category_id ? <span className="text-muted">↳ </span> : null}
                          {!b.subcategory_id && b.category_icon ? <span aria-hidden>{b.category_icon} </span> : null}
                          {b.category_id ? name : `All of ${group}`}
                        </p>
                        {saving ? (
                          <StatusPill tone={reached ? "good" : "info"}>{reached ? "Target reached" : "Saving"}</StatusPill>
                        ) : (
                          <StatusPill tone={HEALTH_TONE[b.status]}>{b.status}</StatusPill>
                        )}
                        <div className="flex">
                          <Dialog title="Edit budget" trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit budget" triggerVariant="ghost" triggerSize="sm">
                            <BudgetForm month={month} categories={expenseCats} subcategories={ref.subcategories} initial={b} />
                          </Dialog>
                          <ActionButton action={deleteBudget.bind(null, b.id)} confirm="Delete this budget line?" label="Delete budget">
                            <Trash2 aria-hidden className="size-3.5" />
                          </ActionButton>
                        </div>
                      </div>
                      <ProgressBar
                        value={Number(b.pct_used)}
                        tone={saving ? (reached ? "good" : "info") : HEALTH_TONE[b.status]}
                        label={`${name} budget used`}
                      />
                      <div className="tabular flex flex-wrap justify-between gap-2 text-xs text-muted">
                        <span>
                          <strong className="text-text">{formatPHP(b.actual_spent)}</strong> of {formatPHP(b.limit_amount)} ·{" "}
                          {formatPct(Number(b.pct_used), 0)}
                        </span>
                        {saving ? (
                          <span>{reached ? `${formatPHP(-Number(b.remaining))} above target` : `${formatPHP(b.remaining)} to go`}</span>
                        ) : (
                          <span className={Number(b.remaining) < 0 ? "font-medium text-critical" : ""}>
                            {Number(b.remaining) < 0 ? `${formatPHP(-Number(b.remaining))} over` : `${formatPHP(b.remaining)} left`}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {unbudgeted.length ? (
        <Card className="mt-5">
          <CardTitle>Spending without a budget</CardTitle>
          <ul className="space-y-1.5 text-sm">
            {unbudgeted.map((c) => (
              <li key={c.id ?? "none"} className="flex justify-between gap-2">
                <span>
                  {c.icon ? <span aria-hidden>{c.icon} </span> : null}
                  {c.name} <span className="text-xs text-muted">({c.count})</span>
                </span>
                <span className="tabular">{formatPHP(c.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
