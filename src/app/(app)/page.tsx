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
import { QuickAddButton } from "@/components/quick-add/quick-add-button";
import { BudgetVsActualChart } from "@/components/dashboard/budget-chart";
import { buttonClass, Card, CardTitle, cx, EmptyState, PageHeader, PageSkeleton, ProgressBar, StatusPill } from "@/components/ui";
import { getDisplay, getProfile, getRefData, getToday, requireUser } from "@/lib/data";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { BudgetStatusRow } from "@/lib/database.types";
import { formatAsOf } from "@/components/as-of";
import { daysBetween, formatDate, monthLabel, monthStart, nextMonthStart, nowMs } from "@/lib/dates";
import { ratesNeedRefresh } from "@/lib/net-worth";
import { cardDueInfo, categorySummary, computeKpis, rateMap } from "@/lib/finance";
import { formatMoney, formatPct } from "@/lib/format";
import { revalueHoldings } from "@/lib/display";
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
  const [ref, today, profile, d] = await Promise.all([getRefData(), getToday(), getProfile(), getDisplay()]);
  const month = monthStart(today);
  const next = nextMonthStart(today);

  const [holdingsRes, debtsRes, goalsRes, monthTxRes, budgetsRes, upcomingRes, recentRes] = await Promise.all([
    supabase.from("investment_holdings").select("quantity, current_price_usd, avg_buy_price_usd, cost_basis_php, fx_rate_usd_to_php, quote_currency, market_value_php, gain_loss_php, asset_type, price_updated_at"),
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
  // Valued at today's USD rate, whether or not the database view is up to date.
  const holdings = revalueHoldings(holdingsRes.data ?? [], Number(ref.currencies.find((c) => c.code === "USD")?.fx_rate_to_php) || null);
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

  // "As of" for net worth: the oldest price or rate that feeds it, and how many are stale.
  const now = nowMs();
  const tz = profile?.timezone ?? "Asia/Manila";
  const usedCodes = new Set<string>(
    ref.accounts.filter((a) => !a.is_archived && Number(a.balance) !== 0).map((a) => a.currency_code),
  );
  for (const d of debtsRes.data ?? []) usedCodes.add(d.currency_code);
  if (holdings.some((h) => h.asset_type !== "PH Stock")) usedCodes.add("USD");
  usedCodes.delete("PHP");
  const usedRates = ref.currencies
    .filter((c) => usedCodes.has(c.code))
    .map((c) => ({ ...c, fx_rate_to_php: Number(c.fx_rate_to_php), rate_as_of: c.rate_as_of ?? c.updated_at, rate_source: c.rate_source ?? ("manual" as const) }));
  const fxStale = ratesNeedRefresh(usedRates, usedCodes, now);
  const stamps = [...usedRates.map((r) => r.rate_as_of), ...holdings.map((h) => h.price_updated_at)].filter((x) => Number.isFinite(Date.parse(x)));
  const oldestStamp = stamps.length ? stamps.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;
  const netWorthSub = oldestStamp
    ? `as of ${formatAsOf(oldestStamp, tz)} · breakdown`
    : "All in ₱ · breakdown";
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
      <PriceAutoRefresh cryptoStale={cryptoStale} pse={hasPse} fxStale={fxStale} />
      <PageHeader
        title={greeting}
        description={`${monthLabel(month)} at a glance · amounts in ₱`}
        actions={
          <QuickAddButton className={buttonClass("primary")}>Log transaction</QuickAddButton>
        }
      />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total assets" value={d.money(kpis.totalAssets)} icon={Landmark} sub="Wallets + investments + receivables" href="/wallets" />
        <Kpi label="Total liabilities" value={d.money(kpis.totalLiabilities)} icon={CreditCard} sub="Cards + debts owed" tone={kpis.totalLiabilities > 0 ? "critical" : undefined} href="/debts" />
        <Kpi
          label="Net worth"
          value={d.money(kpis.netWorth)}
          icon={Scale}
          tone={kpis.netWorth < 0 ? "critical" : undefined}
          sub={netWorthSub}
          href="/net-worth"
        />
        <Kpi
          label="Total investments"
          value={d.money(kpis.totalInvestments)}
          icon={LineChart}
          sub={holdings.length ? `${d.money(invGain, { signed: true })} unrealized` : "No holdings yet"}
          href="/investments"
        />
        <Kpi label="Monthly income" value={d.money(kpis.monthlyIncome)} icon={ArrowDownCircle} tone="good" sub="Paid this month" href="/transactions?type=Income" />
        <Kpi label="Monthly expenses" value={d.money(kpis.monthlyExpenses)} icon={ArrowUpCircle} sub="Paid this month" href="/transactions?type=Expense" />
        <Kpi
          label="Net cashflow"
          value={d.money(kpis.monthlyNet, { signed: true })}
          icon={TrendingUp}
          tone={kpis.monthlyNet < 0 ? "critical" : kpis.monthlyNet > 0 ? "good" : undefined}
          sub={kpis.monthlyIncome > 0 ? `${formatPct((kpis.monthlyNet / kpis.monthlyIncome) * 100, 0)} savings rate` : undefined}
        />
        <Kpi
          label="Savings goals"
          value={kpis.goalsProgressPct === null ? "—" : formatPct(kpis.goalsProgressPct)}
          icon={Target}
          sub={kpis.goalsTarget ? `${d.money(kpis.goalsSaved, { compact: true })} of ${d.money(kpis.goalsTarget, { compact: true })}` : "No goals yet"}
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
          <CardTitle action={<span className="tabular text-xs text-muted">{d.money(kpis.monthlyExpenses)}</span>}>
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
                        {d.money(c.amount)} <span className="text-xs text-muted">{formatPct(c.pct, 0)}</span>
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
                    <span className="tabular">{d.money(-Number(a.balance_php))}</span>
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
              <QuickAddButton className="text-brand hover:underline">Log your first one</QuickAddButton>
              .
            </EmptyState>
          )}
          {goals.some((g) => g.status === "Active") ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-1.5 text-xs text-muted">
                Monthly set-aside for active goals:{" "}
                <strong className="tabular text-text">
                  {d.money(goals.filter((g) => g.status === "Active").reduce((s, g) => s + Number(g.required_monthly ?? 0), 0))}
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
