import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  CalendarClock,
  CreditCard,
  Landmark,
  LineChart,
  Scale,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BudgetVsActualChart } from "@/components/dashboard/budget-chart";
import { buttonClass, Card, CardTitle, cx, EmptyState, PageHeader, PageSkeleton, ProgressBar, StatusPill } from "@/components/ui";
import { getProfile, getRefData, getToday, requireUser } from "@/lib/data";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { BudgetStatusRow } from "@/lib/database.types";
import { daysBetween, formatDate, monthLabel, monthStart, nextMonthStart } from "@/lib/dates";
import { cardDueInfo, categorySummary, computeKpis, rateMap } from "@/lib/finance";
import { formatMoney, formatPct, formatPHP } from "@/lib/format";
import { HEALTH_TONE } from "@/lib/tones";
import { PriceAutoRefresh } from "@/components/investments/price-auto-refresh";
import { coingeckoKey } from "@/lib/coingecko";
import { hasStaleCrypto } from "@/lib/crypto-prices";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Dashboard" />
          <PageSkeleton cards={8} />
        </>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

function Kpi({
  label,
  value,
  sub,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: LucideIcon;
  tone?: "good" | "critical";
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{label}</p>
        <Icon aria-hidden className="size-4 text-muted" />
      </div>
      <p className={cx("tabular mt-1.5 truncate text-lg font-semibold sm:text-xl", tone === "good" && "text-good", tone === "critical" && "text-critical")}>
        {value}
      </p>
      {sub ? <p className="tabular mt-0.5 truncate text-[11px] text-muted">{sub}</p> : null}
    </>
  );
  return (
    <Card className="p-3.5 sm:p-4">
      {href ? (
        <Link href={href} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-brand">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}

async function DashboardContent() {
  const { supabase } = await requireUser();
  const [ref, today, profile] = await Promise.all([getRefData(), getToday(), getProfile()]);
  const month = monthStart(today);
  const next = nextMonthStart(today);

  const [holdingsRes, debtsRes, goalsRes, monthTxRes, budgetsRes, upcomingRes, recentRes] = await Promise.all([
    supabase.from("investment_holdings").select("market_value_php, gain_loss_php, asset_type, price_updated_at"),
    supabase.from("debts_receivables").select("direction, remaining_balance, currency_code").eq("status", "Open"),
    supabase.from("savings_goal_progress").select("status, current_saved, target_amount, required_monthly"),
    fetchAll((a, b) =>
      supabase.from("transactions").select("id, tx_type, status, amount_php, category_id").gte("tx_date", month).lt("tx_date", next).order("id").range(a, b),
    ),
    supabase.from("budget_status").select("*").eq("month", month).is("subcategory_id", null).order("limit_amount", { ascending: false }),
    supabase.from("recurring_items").select("id, name, item_type, amount, currency_code, next_due_date, status").neq("status", "Paid").order("next_due_date").limit(6),
    supabase.from("transactions").select("id, tx_date, tx_type, description, amount, currency_code, category_id, status").order("tx_date", { ascending: false }).order("created_at", { ascending: false }).limit(6),
  ]);

  const rates = rateMap(ref.currencies);
  const holdings = holdingsRes.data ?? [];
  // Keep Total investments / Net worth current: re-price stale crypto and PH stocks in the background.
  const cryptoStale = Boolean(coingeckoKey()) && hasStaleCrypto(holdings);
  const hasPse = holdings.some((h) => h.asset_type === "PH Stock");
  const goals = goalsRes.data ?? [];
  if (monthTxRes.error) throw new Error(`Failed to load this month's transactions: ${monthTxRes.error.message}`);
  const monthTx = monthTxRes.data;
  const budgets = (budgetsRes.data ?? []) as BudgetStatusRow[];

  const kpis = computeKpis({
    balances: ref.accounts,
    holdings,
    debts: debtsRes.data ?? [],
    goals,
    monthTransactions: monthTx,
    rates,
  });
  const invGain = holdings.reduce((s, h) => s + Number(h.gain_loss_php), 0);
  const categories = categorySummary(monthTx, ref.categories);
  const topCategories = categories.slice(0, 7);
  const categoryIcon = new Map(ref.categories.map((c) => [c.id, c.icon]));
  const cardsDue = ref.accounts
    .filter((a) => a.account_type === "Credit Card" && !a.is_archived && Number(a.balance) < 0)
    .map((a) => ({ a, due: cardDueInfo(a.due_day, today) }))
    .filter((x) => x.due && x.due.daysUntil <= 10);
  const greeting = profile?.display_name ? `Hi, ${profile.display_name}` : "Dashboard";

  return (
    <>
      <PriceAutoRefresh cryptoStale={cryptoStale} pse={hasPse} />
      <PageHeader
        title={greeting}
        description={`${monthLabel(month)} at a glance · amounts in ₱`}
        actions={
          <Link href="/transactions#add" className={buttonClass("primary")}>
            Log transaction
          </Link>
        }
      />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total assets" value={formatPHP(kpis.totalAssets)} icon={Landmark} sub="Wallets + investments + receivables" href="/wallets" />
        <Kpi label="Total liabilities" value={formatPHP(kpis.totalLiabilities)} icon={CreditCard} sub="Cards + debts owed" tone={kpis.totalLiabilities > 0 ? "critical" : undefined} href="/debts" />
        <Kpi label="Net worth" value={formatPHP(kpis.netWorth)} icon={Scale} tone={kpis.netWorth < 0 ? "critical" : undefined} />
        <Kpi
          label="Total investments"
          value={formatPHP(kpis.totalInvestments)}
          icon={LineChart}
          sub={holdings.length ? `${formatPHP(invGain, { signed: true })} unrealized` : "No holdings yet"}
          href="/investments"
        />
        <Kpi label="Monthly income" value={formatPHP(kpis.monthlyIncome)} icon={ArrowDownCircle} tone="good" sub="Paid this month" href="/transactions?type=Income" />
        <Kpi label="Monthly expenses" value={formatPHP(kpis.monthlyExpenses)} icon={ArrowUpCircle} sub="Paid this month" href="/transactions?type=Expense" />
        <Kpi
          label="Net cashflow"
          value={formatPHP(kpis.monthlyNet, { signed: true })}
          icon={TrendingUp}
          tone={kpis.monthlyNet < 0 ? "critical" : kpis.monthlyNet > 0 ? "good" : undefined}
          sub={kpis.monthlyIncome > 0 ? `${formatPct((kpis.monthlyNet / kpis.monthlyIncome) * 100, 0)} savings rate` : undefined}
        />
        <Kpi
          label="Savings goals"
          value={kpis.goalsProgressPct === null ? "—" : formatPct(kpis.goalsProgressPct)}
          icon={Target}
          sub={kpis.goalsTarget ? `${formatPHP(kpis.goalsSaved, { compact: true })} of ${formatPHP(kpis.goalsTarget, { compact: true })}` : "No goals yet"}
          href="/goals"
        />
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardTitle action={<Link href="/budgets" className="text-xs text-brand hover:underline">Manage</Link>}>
            Budget vs. actual · {monthLabel(month).split(" ")[0]}
          </CardTitle>
          {budgets.length ? (
            <>
              <BudgetVsActualChart
                rows={budgets.map((b) => ({
                  name: b.category_name,
                  budget: Number(b.limit_amount),
                  actual: Number(b.actual_spent),
                  status: b.status,
                }))}
              />
              <div className="mt-3 flex flex-wrap gap-1.5">
                {budgets
                  .filter((b) => b.status !== "On Track")
                  .map((b) => (
                    <StatusPill key={b.id} tone={HEALTH_TONE[b.status]}>
                      {b.category_name}: {b.status}
                    </StatusPill>
                  ))}
              </div>
            </>
          ) : (
            <EmptyState title="No budgets this month">
              <Link href="/budgets" className="text-brand hover:underline">
                Set category limits
              </Link>{" "}
              to compare against what you actually spend.
            </EmptyState>
          )}
        </Card>

        <Card>
          <CardTitle action={<span className="tabular text-xs text-muted">{formatPHP(kpis.monthlyExpenses)}</span>}>
            Spending by category
          </CardTitle>
          {topCategories.length ? (
            <ul className="space-y-3" aria-label="Spending by category this month">
              {topCategories.map((c) => (
                <li key={c.id ?? "none"}>
                  <Link href={`/transactions?type=Expense&category=${c.id ?? "none"}&from=${month}`} className="block rounded-lg hover:bg-surface-2/60">
                    <div className="mb-1 flex justify-between gap-2 text-sm">
                      <span className="truncate">
                        {c.icon ? <span aria-hidden>{c.icon} </span> : null}
                        {c.name}
                      </span>
                      <span className="tabular shrink-0">
                        {formatPHP(c.amount)} <span className="text-xs text-muted">{formatPct(c.pct, 0)}</span>
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <div className="progress-fill h-full rounded-full bg-series-1" style={{ width: `${Math.max(c.pct, 1)}%` }} />
                    </div>
                  </Link>
                </li>
              ))}
              {categories.length > topCategories.length ? (
                <li className="text-xs text-muted">+ {categories.length - topCategories.length} more categories</li>
              ) : null}
            </ul>
          ) : (
            <EmptyState title="No paid expenses yet this month" />
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle action={<Link href="/cashflow" className="text-xs text-brand hover:underline">All</Link>}>
            Upcoming bills & income
          </CardTitle>
          {cardsDue.length ? (
            <ul className="mb-3 space-y-1.5">
              {cardsDue.map(({ a, due }) => (
                <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    <CreditCard aria-hidden className="size-4 text-muted" />
                    {a.name}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular">{formatPHP(-Number(a.balance_php))}</span>
                    <StatusPill tone={due!.daysUntil <= 3 ? "critical" : "warning"}>
                      Due {due!.daysUntil === 0 ? "today" : `in ${due!.daysUntil}d`}
                    </StatusPill>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {(upcomingRes.data ?? []).length ? (
            <ul className="divide-y divide-border">
              {(upcomingRes.data ?? []).map((i) => {
                const d = daysBetween(today, i.next_due_date);
                return (
                  <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{i.name}</p>
                      <p className="text-xs text-muted">
                        {i.item_type} · {formatDate(i.next_due_date, { withYear: false })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cx("tabular", i.item_type === "Income" && "text-good")}>
                        {i.item_type === "Income" ? "+" : ""}
                        {formatMoney(i.amount, i.currency_code)}
                      </span>
                      {d < 0 ? (
                        <StatusPill tone="critical">Overdue</StatusPill>
                      ) : d <= 3 ? (
                        <StatusPill tone="warning">{d === 0 ? "Today" : `${d}d`}</StatusPill>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={CalendarClock} title="Nothing scheduled">
              Add bills and subscriptions in Cashflow.
            </EmptyState>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link href="/transactions" className="text-xs text-brand hover:underline">All</Link>}>
            Recent activity
          </CardTitle>
          {(recentRes.data ?? []).length ? (
            <ul className="divide-y divide-border">
              {(recentRes.data ?? []).map((t) => {
                const positive = t.tx_type === "Income" || t.tx_type === "Repayment" || t.tx_type === "Investment Sell";
                return (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span aria-hidden className="w-5 text-center">
                        {(t.category_id && categoryIcon.get(t.category_id)) || (t.tx_type === "Transfer" ? "↔" : "•")}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">{t.description || t.tx_type}</span>
                        <span className="block text-xs text-muted">
                          {formatDate(t.tx_date, { withYear: false })}
                          {t.status !== "Paid" ? ` · ${t.status}` : ""}
                        </span>
                      </span>
                    </span>
                    <span className={cx("tabular shrink-0 font-medium", positive && "text-good")}>
                      {positive ? "+" : t.tx_type === "Transfer" ? "" : "−"}
                      {formatMoney(t.amount, t.currency_code)}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={Banknote} title="No transactions yet">
              <Link href="/transactions#add" className="text-brand hover:underline">
                Log your first one
              </Link>
              .
            </EmptyState>
          )}
          {goals.some((g) => g.status === "Active") ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-1.5 text-xs text-muted">
                Monthly set-aside for active goals:{" "}
                <strong className="tabular text-text">
                  {formatPHP(goals.filter((g) => g.status === "Active").reduce((s, g) => s + Number(g.required_monthly ?? 0), 0))}
                </strong>
              </p>
              <ProgressBar value={kpis.goalsProgressPct ?? 0} label="Savings goals progress" />
            </div>
          ) : null}
        </Card>
      </div>
    </>
  );
}
