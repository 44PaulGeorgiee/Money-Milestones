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
  const budgets = unwrap(budgetsRes, "budgets") as BudgetStatusRow[];
  const expenseCats = ref.categories.filter((c) => c.kind === "expense" && !c.is_archived);

  // Totals use whole-category lines only, so subcategory lines don't double count.
  const topLevel = budgets.filter((b) => !b.subcategory_id);
  const totalLimit = topLevel.reduce((s, b) => s + Number(b.limit_amount), 0);
  const totalSpent = topLevel.reduce((s, b) => s + Number(b.actual_spent), 0);
  const budgetedCats = new Set(budgets.map((b) => b.category_id));
  const unbudgeted = categorySummary(txRes.data ?? [], ref.categories).filter((c) => !c.id || !budgetedCats.has(c.id));
  const overCount = budgets.filter((b) => b.status === "Over Budget").length;

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Monthly limits vs. Paid expenses, in pesos."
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
          <p className="text-xs text-muted">Budgeted</p>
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
          <p className="text-xs text-muted">Over budget</p>
          <p className="mt-1 text-lg font-semibold">
            {overCount} line{overCount === 1 ? "" : "s"}
          </p>
        </Card>
      </div>

      {budgets.length === 0 ? (
        <EmptyState icon={PiggyBank} title={`No budgets for ${monthLabel(month)}`}>
          Add a limit per category, or copy last month&apos;s budgets.
        </EmptyState>
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-border">
            {budgets.map((b) => (
              <li key={b.id} className={`space-y-2 px-4 py-3 ${b.subcategory_id ? "pl-8 sm:pl-10" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">
                    {b.subcategory_id ? (
                      <span className="text-muted">↳ </span>
                    ) : b.category_icon ? (
                      <span aria-hidden>{b.category_icon} </span>
                    ) : null}
                    {b.subcategory_name ?? b.category_name}
                  </p>
                  <StatusPill tone={HEALTH_TONE[b.status]}>{b.status}</StatusPill>
                  <div className="flex">
                    <Dialog title="Edit budget" trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit budget" triggerVariant="ghost" triggerSize="sm">
                      <BudgetForm month={month} categories={expenseCats} subcategories={ref.subcategories} initial={b} />
                    </Dialog>
                    <ActionButton action={deleteBudget.bind(null, b.id)} confirm="Delete this budget line?" label="Delete budget">
                      <Trash2 aria-hidden className="size-3.5" />
                    </ActionButton>
                  </div>
                </div>
                <ProgressBar value={Number(b.pct_used)} tone={HEALTH_TONE[b.status]} label={`${b.subcategory_name ?? b.category_name} budget used`} />
                <div className="tabular flex flex-wrap justify-between gap-2 text-xs text-muted">
                  <span>
                    <strong className="text-text">{formatPHP(b.actual_spent)}</strong> of {formatPHP(b.limit_amount)} ·{" "}
                    {formatPct(Number(b.pct_used), 0)}
                  </span>
                  <span className={Number(b.remaining) < 0 ? "font-medium text-critical" : ""}>
                    {Number(b.remaining) < 0 ? `${formatPHP(-Number(b.remaining))} over` : `${formatPHP(b.remaining)} left`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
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
