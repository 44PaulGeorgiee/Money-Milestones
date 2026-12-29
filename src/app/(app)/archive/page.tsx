import { Archive, Camera, Flame, Receipt, Repeat, Sparkles, ThumbsDown, ThumbsUp, TrendingUp, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Card, CardTitle, cx, EmptyState, PageHeader, PageSkeleton, ProgressBar } from "@/components/ui";
import { saveYearSnapshot } from "@/lib/actions/archive";
import { firstYear, yearTransactions } from "@/lib/archive-data";
import { getDisplay, getRefData, getToday, requireUser } from "@/lib/data";
import { formatDate } from "@/lib/dates";
import { formatPct } from "@/lib/format";
import { firstParam, type PagePropsWithSearch, type SearchParams } from "@/lib/page-props";
import { buildYearReview, parseSnapshot, verdicts, type Verdict } from "@/lib/year-review";

export const metadata: Metadata = { title: "Archive" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function ArchivePage(props: PagePropsWithSearch) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Archive" />
          <PageSkeleton cards={4} />
        </>
      }
    >
      <ArchiveContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function ArchiveContent({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const [today, ref, d, start] = await Promise.all([getToday(), getRefData(), getDisplay(), firstYear()]);
  const thisYear = Number(today.slice(0, 4));
  const years: number[] = [];
  for (let y = thisYear; y >= Math.min(start ?? thisYear, thisYear); y--) years.push(y);
  const asked = Number(firstParam((await searchParams).year));
  const year = years.includes(asked) ? asked : thisYear;

  const [txs, snapRes] = await Promise.all([
    yearTransactions(year - 1, year),
    supabase.from("year_snapshots").select("year, data, saved_at").eq("year", year).maybeSingle(),
  ]);
  const review = buildYearReview(year, txs, ref.categories, today);
  const previous = years.includes(year - 1) ? buildYearReview(year - 1, txs, ref.categories, today) : null;
  const lines = verdicts(review, previous);
  const snapshot = snapRes.data ? parseSnapshot(snapRes.data.data) : null;
  const snapshotsReady = !snapRes.error;
  const inProgress = year === thisYear;
  const money = (n: number) => d.money(n);
  const maxMonth = Math.max(1, ...review.months.map((m) => Math.max(m.income, m.spent)));

  return (
    <>
      <PageHeader title="Archive" description="Your year in review: what came in, what went out, and where it went." />

      <nav aria-label="Year" className="mb-4 flex flex-wrap gap-1.5">
        {years.map((y) => (
          <Link
            key={y}
            href={y === thisYear ? "/archive" : `/archive?year=${y}`}
            aria-current={y === year ? "page" : undefined}
            className={cx(
              "rounded-full px-3.5 py-1.5 text-sm font-semibold",
              y === year ? "bg-tile text-tile-fg" : "border border-border text-muted hover:text-text",
            )}
          >
            {y}
          </Link>
        ))}
      </nav>

      {review.txCount === 0 ? (
        <EmptyState icon={Archive} title={`Nothing logged in ${year}`}>
          Your year in review fills in as you log income and expenses.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <Card tone="tile" className="relative overflow-hidden">
            <p className="text-xs font-bold uppercase tracking-wider text-tile-muted">
              {year} in review{inProgress ? ` · so far (${review.monthsElapsed} month${review.monthsElapsed === 1 ? "" : "s"})` : ""}
            </p>
            <p className="mt-2 text-sm text-tile-muted">You kept</p>
            <p className="tabular text-4xl font-extrabold sm:text-5xl">{money(review.saved)}</p>
            <p className="mt-1 text-sm text-tile-muted">
              {review.savingsRate === null ? "No income logged" : `${formatPct(review.savingsRate)} of what you earned`}
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
              {[
                ["Earned", review.earned],
                ["Spent", review.spent],
                ["Invested", review.invested],
              ].map(([label, value]) => (
                <div key={label as string} className="rounded-2xl bg-white/10 px-3 py-2">
                  <p className="text-xs text-tile-muted">{label}</p>
                  <p className="tabular font-bold">{money(value as number)}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardTitle>The verdict</CardTitle>
            <ul className="mt-3 space-y-2">
              {lines.map((v) => (
                <VerdictLine key={v.text} v={v} />
              ))}
            </ul>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat icon={Receipt} label="Biggest single expense" value={review.biggestExpense ? money(review.biggestExpense.amount) : "—"}>
              {review.biggestExpense ? `${review.biggestExpense.label} · ${formatDate(review.biggestExpense.date)}` : "No expenses"}
            </Stat>
            <Stat icon={Repeat} label="Most frequent" value={review.mostFrequent ? `${review.mostFrequent.count}×` : "—"}>
              {review.mostFrequent ? `${review.mostFrequent.label} · ${money(review.mostFrequent.amount)}` : "Nothing repeated"}
            </Stat>
            <Stat icon={Flame} label="Average spend a month" value={money(review.avgMonthlySpend)}>
              {previous && previous.txCount ? `${previous.year}: ${money(previous.avgMonthlySpend)} a month` : `${review.txCount} entries logged`}
            </Stat>
            <Stat icon={Sparkles} label="No-spend days" value={String(review.noSpendDays)}>
              {inProgress ? "so far this year" : `of ${review.year % 4 === 0 ? 366 : 365} days`}
            </Stat>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>Where the money went</CardTitle>
              {review.topCategories.length ? (
                <ol className="mt-3 space-y-3">
                  {review.topCategories.map((c, i) => (
                    <li key={c.key}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="tabular mr-1.5 text-muted">{i + 1}.</span>
                          {c.icon ? `${c.icon} ` : ""}
                          {c.label}
                        </span>
                        <span className="tabular shrink-0 font-semibold">
                          {money(c.amount)} <span className="text-xs font-normal text-muted">{formatPct(c.pct, 0)}</span>
                        </span>
                      </div>
                      <ProgressBar value={c.pct} label={`${c.label} share of spending`} />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-muted">No expenses logged.</p>
              )}
            </Card>
            <Card>
              <CardTitle>Top spots</CardTitle>
              {review.topPlaces.length ? (
                <ol className="mt-3 divide-y divide-border">
                  {review.topPlaces.map((p, i) => (
                    <li key={p.key} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 truncate">
                        <span className="tabular mr-1.5 text-muted">{i + 1}.</span>
                        {p.label}
                        <span className="ml-1.5 text-xs text-muted">{p.count}×</span>
                      </span>
                      <span className="tabular shrink-0 font-semibold">{money(p.amount)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-muted">No expenses logged.</p>
              )}
            </Card>
          </div>

          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <CardTitle>Month by month</CardTitle>
              <p className="flex gap-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1">
                  <span aria-hidden className="size-2.5 rounded-sm bg-[var(--series-1)]" /> Earned
                </span>
                <span className="inline-flex items-center gap-1">
                  <span aria-hidden className="size-2.5 rounded-sm bg-[var(--series-2)]" /> Spent
                </span>
              </p>
            </div>
            <ul className="mt-3 space-y-1.5">
              {review.months.map((m) => {
                const future = inProgress && m.month > review.monthsElapsed;
                const tag =
                  m.month === review.bestMonth?.month ? "Best month" : m.month === review.worstMonth?.month ? "Toughest month" : null;
                return (
                  <li key={m.month} className={cx("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs", future && "opacity-40")}>
                    <span className="font-semibold">{MONTHS[m.month - 1]}</span>
                    <span className="space-y-0.5" aria-hidden>
                      <span className="block h-2 rounded-full bg-[var(--series-1)]" style={{ width: `${(m.income / maxMonth) * 100}%` }} />
                      <span className="block h-2 rounded-full bg-[var(--series-2)]" style={{ width: `${(m.spent / maxMonth) * 100}%` }} />
                    </span>
                    <span className="tabular text-right">
                      <span className={m.net < 0 ? "text-critical" : ""}>
                        {m.net > 0 ? "+" : ""}
                        {money(m.net)}
                      </span>
                      {tag ? <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">{tag}</span> : null}
                      <span className="sr-only">
                        {" "}
                        (earned {money(m.income)}, spent {money(m.spent)})
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>

          {review.debtPaid || review.lent || review.repaid || review.sold ? (
            <Card>
              <CardTitle>Also this year</CardTitle>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {[
                  ["Debt paid", review.debtPaid],
                  ["Investments sold", review.sold],
                  ["Lent out (utang)", review.lent],
                  ["Repaid to you", review.repaid],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="tabular font-semibold">{money(value as number)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
        </div>
      )}

      <Card className="mt-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{year} snapshot</CardTitle>
            <p className="mt-1 text-sm text-muted">
              {snapshot && snapRes.data
                ? `Saved ${formatDate(snapRes.data.saved_at.slice(0, 10))}. Freezes your net worth and investments as they were that day.`
                : "Freeze your net worth, investments and goals as they are today, to look back on later. Best saved at year end."}
            </p>
          </div>
          {snapshotsReady ? (
            <ActionButton action={saveYearSnapshot.bind(null, year)} variant="primary" label={snapshot ? "Update snapshot" : "Save snapshot"}>
              <Camera aria-hidden className="size-4" /> {snapshot ? "Update snapshot" : "Save snapshot"}
            </ActionButton>
          ) : (
            <p className="text-xs text-muted">Needs database update 20261229000200.</p>
          )}
        </div>
        {snapshot ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              ["Net worth", snapshot.netWorth],
              ["Investments", snapshot.investments],
              ["Owed", snapshot.totalLiabilities],
              ["Goals saved", snapshot.goalsSaved],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-2xl bg-surface-2 px-3 py-2">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="tabular font-bold">{money(value as number)}</dd>
              </div>
            ))}
            <div className="col-span-2 flex items-center gap-1.5 text-xs text-muted sm:col-span-4">
              <TrendingUp aria-hidden className="size-3.5" />
              Investment gain then: {money(snapshot.investmentGain)} · kept {money(snapshot.saved)} of {money(snapshot.earned)} earned
            </div>
          </dl>
        ) : null}
      </Card>
    </>
  );
}

function VerdictLine({ v }: { v: Verdict }) {
  const Icon = v.tone === "good" ? ThumbsUp : v.tone === "bad" ? ThumbsDown : Sparkles;
  return (
    <li className="flex items-start gap-2.5 text-sm">
      <span
        className={cx(
          "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full",
          v.tone === "good" ? "bg-good-soft text-good" : v.tone === "bad" ? "bg-critical-soft text-critical" : "bg-surface-2 text-muted",
        )}
      >
        <Icon aria-hidden className="size-3.5" />
        <span className="sr-only">{v.tone === "good" ? "Good:" : v.tone === "bad" ? "Watch out:" : "Note:"}</span>
      </span>
      <span>{v.text}</span>
    </li>
  );
}

function Stat({ icon: Icon, label, value, children }: { icon: LucideIcon; label: string; value: string; children: React.ReactNode }) {
  return (
    <Card>
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted">
        <Icon aria-hidden className="size-3.5" /> {label}
      </p>
      <p className="tabular mt-1.5 text-2xl font-extrabold">{value}</p>
      <p className="mt-0.5 truncate text-xs text-muted">{children}</p>
    </Card>
  );
}
