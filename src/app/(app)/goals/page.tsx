import { Archive, ArchiveRestore, PiggyBank, Pencil, Plus, Target, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { ContributeForm, GoalForm } from "@/components/forms/goal-forms";
import { buttonClass, Card, EmptyState, PageHeader, PageSkeleton, ProgressBar, StatusPill } from "@/components/ui";
import { deleteGoal, setGoalStatus } from "@/lib/actions/goals";
import { getRefData, getToday, requireUser, unwrap } from "@/lib/data";
import type { SavingsGoalProgress } from "@/lib/database.types";
import { addMonths, formatDate, monthLabel, monthStart, nextMonthStart } from "@/lib/dates";
import { unstable_rethrow } from "next/navigation";
import { MoneyMilestones } from "@/components/goals/money-milestones";
import { revalueHoldings } from "@/lib/display";
import { rateMap } from "@/lib/finance";
import { computeMoneyMilestones, HISTORY_MONTHS } from "@/lib/money-milestones";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { linkGoalsToWallets } from "@/lib/goal-wallets";
import { formatPct, formatPHP } from "@/lib/format";
import { firstParam, type PagePropsWithSearch, type SearchParams } from "@/lib/page-props";

export const metadata: Metadata = { title: "Savings Goals" };

export default function GoalsPage(props: PagePropsWithSearch) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Savings goals" />
          <PageSkeleton cards={3} />
        </>
      }
    >
      <GoalsContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function GoalsContent({ searchParams }: { searchParams: SearchParams }) {
  const showArchived = firstParam((await searchParams).show) === "archived";
  const { supabase } = await requireUser();
  const [ref, today] = await Promise.all([getRefData(), getToday()]);
  const stored = unwrap(
    await supabase.from("savings_goal_progress").select("*").order("status").order("target_date", { nullsFirst: false }),
    "goals",
  ) as SavingsGoalProgress[];
  // Goals kept in a wallet follow that wallet's live balance (logged once, in the wallet).
  const goals = linkGoalsToWallets(stored, new Map(ref.accounts.map((a) => [a.id, Number(a.balance_php)])));

  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name, balance_php: Number(a.balance_php) }));
  const walletName = new Map(ref.accounts.map((a) => [a.id, a.name]));
  const wallets = ref.accounts
    .filter((a) => !a.is_archived && a.account_type !== "Investment")
    .map((a) => ({ id: a.id, name: a.name, account_type: a.account_type, balance_php: Number(a.balance_php) }));
  const visible = goals.filter((g) => (showArchived ? g.status === "Archived" : g.status !== "Archived"));
  const active = goals.filter((g) => g.status === "Active");
  const tracked = goals.filter((g) => g.status !== "Archived");
  const saved = tracked.reduce((s, g) => s + Math.min(Number(g.current_saved), Number(g.target_amount)), 0);
  const target = tracked.reduce((s, g) => s + Number(g.target_amount), 0);
  const monthly = active.reduce((s, g) => s + Number(g.required_monthly ?? 0), 0);
  const archivedCount = goals.length - tracked.length;

  return (
    <>
      <PageHeader
        title="Savings goals"
        description="Your MONEY milestones, plus savings goals and how much to set aside each month."
        actions={
          <Dialog title="New savings goal" trigger={<><Plus aria-hidden className="size-4" /> New goal</>}>
            <GoalForm accounts={accounts} today={today} />
          </Dialog>
        }
      />

      <Suspense fallback={<div className="mb-6 h-64 animate-pulse rounded-2xl bg-surface-2" aria-hidden />}>
        <MoneySection today={today} />
      </Suspense>

      <h2 className="mb-3 text-base font-semibold">Savings goals</h2>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-muted">Saved across goals</p>
          <p className="tabular mt-1 text-lg font-semibold">
            {formatPHP(saved)} <span className="text-sm font-normal text-muted">of {formatPHP(target)}</span>
          </p>
          <ProgressBar className="mt-2" value={target ? (saved / target) * 100 : 0} label="Overall goal progress" />
        </Card>
        <Card>
          <p className="text-xs text-muted">Set aside monthly (all active goals)</p>
          <p className="tabular mt-1 text-lg font-semibold">{formatPHP(monthly)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Active goals</p>
          <p className="mt-1 text-lg font-semibold">{active.length}</p>
        </Card>
      </div>

      <div className="mb-3 flex gap-1" role="tablist" aria-label="Goal filter">
        <Link href="/goals" role="tab" aria-selected={!showArchived} className={buttonClass(showArchived ? "ghost" : "secondary", "sm")}>
          Current
        </Link>
        <Link
          href="/goals?show=archived"
          role="tab"
          aria-selected={showArchived}
          className={buttonClass(showArchived ? "secondary" : "ghost", "sm")}
        >
          Archived ({archivedCount})
        </Link>
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={Target} title={showArchived ? "No archived goals" : "No goals yet"}>
          {showArchived ? null : "Create a goal like an emergency fund or a trip, and Kaha will work out the monthly set-aside."}
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((g) => (
            <Card key={g.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{g.name}</p>
                {g.status === "Completed" ? (
                  <StatusPill tone="good">Completed</StatusPill>
                ) : g.status === "Archived" ? (
                  <StatusPill tone="neutral" icon={Archive}>
                    Archived
                  </StatusPill>
                ) : g.target_date && g.target_date < today ? (
                  <StatusPill tone="critical">Past target date</StatusPill>
                ) : null}
              </div>
              <div>
                <div className="tabular mb-1 flex justify-between text-sm">
                  <span>
                    <strong>{formatPHP(g.current_saved)}</strong>
                    <span className="text-muted"> / {formatPHP(g.target_amount)}</span>
                  </span>
                  <span className="text-muted">{formatPct(Number(g.progress_pct), 0)}</span>
                </div>
                <ProgressBar
                  value={Number(g.progress_pct)}
                  tone={g.status === "Completed" ? "good" : "info"}
                  label={`${g.name} progress`}
                />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-muted">Target date</dt>
                  <dd>{g.target_date ? formatDate(g.target_date) : "Not set"}</dd>
                </div>
                <div>
                  <dt className="text-muted">Monthly set-aside</dt>
                  <dd className="tabular font-medium">
                    {g.required_monthly !== null ? formatPHP(g.required_monthly) : g.status === "Completed" ? "Done" : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Remaining</dt>
                  <dd className="tabular">{formatPHP(g.remaining_amount)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Months left</dt>
                  <dd>{g.months_left ?? "—"}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted">Kept in</dt>
                  <dd>
                    {g.account_id ? walletName.get(g.account_id) ?? "Archived wallet" : "No wallet yet (set on first Add money)"}
                    {g.linked ? <span className="text-muted"> · saved amount follows this wallet&apos;s balance</span> : null}
                  </dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-border pt-2">
                {g.status !== "Archived" ? (
                  <Dialog title={`Contribute to ${g.name}`} trigger={<><PiggyBank aria-hidden className="size-3.5" /> Add money</>} triggerSize="sm">
                    <ContributeForm
                      goal={{ id: g.id, name: g.name, account_id: g.account_id, current_saved: Number(g.current_saved), linked: g.linked }}
                      wallets={wallets}
                      suggested={g.required_monthly}
                    />
                  </Dialog>
                ) : null}
                <Dialog title={`Edit ${g.name}`} trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit goal" triggerVariant="ghost" triggerSize="sm">
                  <GoalForm accounts={accounts} today={today} initial={g} />
                </Dialog>
                <ActionButton
                  action={setGoalStatus.bind(null, g.id, g.status === "Archived" ? "Active" : "Archived")}
                  label={g.status === "Archived" ? "Restore goal" : "Archive goal"}
                >
                  {g.status === "Archived" ? <ArchiveRestore aria-hidden className="size-3.5" /> : <Archive aria-hidden className="size-3.5" />}
                </ActionButton>
                <ActionButton action={deleteGoal.bind(null, g.id)} confirm={`Delete ${g.name}?`} label="Delete goal" className="ml-auto">
                  <Trash2 aria-hidden className="size-3.5" />
                </ActionButton>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

/** Reads shared data (read-only) for the MONEY milestones; null when it can't load. */
async function loadMoney(today: string) {
  try {
    const { supabase } = await requireUser();
    const ref = await getRefData();
    const current = monthStart(today);
    const from = addMonths(current, -HISTORY_MONTHS);
    const [txs, budgets, holdings, debts] = await Promise.all([
      fetchAll((a, b) =>
        supabase
          .from("transactions")
          .select("id, tx_date, tx_type, status, amount_php, category_id, subcategory_id")
          .in("tx_type", ["Income", "Expense"])
          .eq("status", "Paid")
          .gte("tx_date", from)
          .lt("tx_date", nextMonthStart(today))
          .order("id")
          .range(a, b),
      ),
      supabase
        .from("budgets")
        // "*": budget_group only exists after the budget-groups migration.
        .select("*")
        .lte("month", current)
        .gte("month", addMonths(current, -24)),
      supabase
        .from("investment_holdings")
        .select("quantity, current_price_usd, avg_buy_price_usd, cost_basis_php, fx_rate_usd_to_php, asset_type, quote_currency"),
      supabase.from("debts_receivables").select("direction, remaining_balance, currency_code, counterparty, notes").eq("status", "Open"),
    ]);
    if (txs.error) throw new Error(txs.error.message);
    const usdRate = Number(ref.currencies.find((c) => c.code === "USD")?.fx_rate_to_php) || null;
    return computeMoneyMilestones({
      today,
      transactions: txs.data,
      categories: ref.categories,
      subcategories: ref.subcategories,
      accounts: ref.accounts,
      // Holdings at today's rate (same rule as Net worth / Investments).
      holdingValuesPhp: revalueHoldings(unwrap(holdings, "investments"), usdRate).map((h) => h.market_value_php),
      debts: unwrap(debts, "debts"),
      budgets: unwrap(budgets, "budgets"),
      rates: rateMap(ref.currencies),
    });
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return null;
  }
}

async function MoneySection({ today }: { today: string }) {
  const result = await loadMoney(today);
  if (!result) {
    return (
      <p role="alert" className="mb-6 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
        Couldn&apos;t load your MONEY milestones right now. Your goals below are unaffected; reload to try again.
      </p>
    );
  }
  return (
    <MoneyMilestones
      milestones={result.milestones}
      budget={result.budget.amount}
      budgetMonthLabel={result.budget.month ? monthLabel(result.budget.month) : null}
      isCurrentBudget={result.budget.month === monthStart(today)}
    />
  );
}
