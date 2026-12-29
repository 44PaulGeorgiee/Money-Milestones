import { ArrowRight, ChevronDown, Download, Inbox, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ReceiptLink, RowActions, TransactionsWorkspace } from "@/components/transactions/workspace";
import {
  Badge,
  buttonClass,
  Card,
  cx,
  EmptyState,
  Field,
  Input,
  inputClass,
  PageHeader,
  PageSkeleton,
  Select,
  StatusPill,
} from "@/components/ui";
import { TX_STATUSES, TX_TYPES, txSign } from "@/lib/constants";
import { getRefData, getToday, requireUser } from "@/lib/data";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Transaction } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";
import { formatMoney, formatPHP } from "@/lib/format";
import type { PagePropsWithSearch, SearchParams } from "@/lib/page-props";
import { MONEY_DRILL_TEXT } from "@/lib/money-milestones";
import { applyTxFilters, categoryToken, filtersToQuery, parseTxFilters } from "@/lib/tx-filters";
import { toTxRef } from "@/lib/tx-ref";

export const metadata: Metadata = { title: "Transactions" };

const PAGE_SIZE = 50;

export default function TransactionsPage(props: PagePropsWithSearch) {
  return (
    <>
      <PageHeader title="Transactions" description="Log, search and export every peso in and out." />
      <Suspense fallback={<PageSkeleton cards={2} />}>
        <TransactionsContent searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function TransactionsContent({ searchParams }: { searchParams: SearchParams }) {
  const filters = parseTxFilters(await searchParams);
  const { supabase, userId } = await requireUser();
  const [ref, today] = await Promise.all([getRefData(), getToday()]);

  const from = (filters.page - 1) * PAGE_SIZE;
  const [list, totals] = await Promise.all([
    applyTxFilters(supabase.from("transactions").select("*", { count: "exact" }), filters)
      .order("tx_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1),
    // Totals must see every matching row, not just the API's first 1000.
    fetchAll((a, b) =>
      applyTxFilters(supabase.from("transactions").select("id, tx_type, status, amount_php"), filters).order("id").range(a, b),
    ),
  ]);
  if (list.error) throw new Error(list.error.message);
  if (totals.error) throw new Error(`Failed to load totals: ${totals.error.message}`);

  const rows = list.data ?? [];
  const total = list.count ?? rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const paid = (totals.data ?? []).filter((t) => t.status === "Paid");
  const inflow = paid.filter((t) => t.tx_type === "Income").reduce((s, t) => s + Number(t.amount_php), 0);
  const outflow = paid.filter((t) => t.tx_type === "Expense").reduce((s, t) => s + Number(t.amount_php), 0);

  const accountName = new Map(ref.accounts.map((a) => [a.id, a.name]));
  const category = new Map(ref.categories.map((c) => [c.id, c]));
  const subcategory = new Map(ref.subcategories.map((s) => [s.id, s.name]));

  const groups = new Map<string, Transaction[]>();
  for (const tx of rows) {
    const g = groups.get(tx.tx_date) ?? [];
    g.push(tx);
    groups.set(tx.tx_date, g);
  }
  const hasFilters = Boolean(
    filters.q ||
      filters.type ||
      filters.types?.length ||
      filters.status ||
      filters.account ||
      filters.category ||
      filters.categories?.length ||
      filters.subcategories?.length ||
      filters.from ||
      filters.to,
  );
  // Opened from a Savings MONEY milestone: say what this list explains.
  const milestone = filters.ctx ? MONEY_DRILL_TEXT[filters.ctx.slice(6) as keyof typeof MONEY_DRILL_TEXT] : undefined;
  const catNames = [...(filters.categories ?? []), ...(filters.category && filters.category !== "none" ? [filters.category] : [])]
    .map((id) => category.get(id)?.name)
    .filter(Boolean);
  const subNames = (filters.subcategories ?? []).map((id) => subcategory.get(id)).filter(Boolean);
  const selectedTypes = filters.types ?? (filters.type ? [filters.type] : []);
  // Several categories/subcategories at once (e.g. Your terms' recurring income) show as one Category choice.
  const groupToken = filters.category ? "" : categoryToken(filters.categories, filters.subcategories);
  const groupLabel = `${milestone ? "Recurring income" : "Selected"}: ${[...catNames, ...subNames].join(", ")}`;
  const exportQuery = filtersToQuery({ ...filters, page: 1 });
  const sep = exportQuery ? "&" : "?";

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="order-2 min-w-0 space-y-4 xl:order-1">
        {milestone ? (
          <Card role="note" className="border-brand/40 bg-brand/5">
            <p className="text-sm font-semibold">{milestone.title}</p>
            <p className="mt-1 text-xs text-muted">{milestone.body}</p>
            <p className="mt-2 text-xs">
              <span className="text-muted">Showing: </span>
              {(filters.types ?? (filters.type ? [filters.type] : [])).join(" + ") || "All types"}
              {filters.status ? ` · ${filters.status}` : ""}
              {filters.from || filters.to ? ` · ${formatDate(filters.from, { withYear: true })} – ${formatDate(filters.to, { withYear: true })}` : ""}
              {catNames.length || subNames.length ? ` · ${[...catNames, ...subNames].join(", ")}` : ""}
            </p>
            <p className="mt-2 flex flex-wrap gap-2">
              <Link href="/goals" className={buttonClass("secondary", "sm")}>
                Back to Savings
              </Link>
              <Link href="/transactions" className={buttonClass("ghost", "sm")}>
                Clear
              </Link>
            </p>
          </Card>
        ) : null}
        <Card>
          <form method="get" className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="search">
            <Field label="Search" htmlFor="q" className="col-span-2">
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" />
                <Input id="q" name="q" defaultValue={filters.q} placeholder="Description or notes" className="pl-9" />
              </div>
            </Field>
            <Field label="Type">
              {/* Several types can be on at once (a MONEY milestone opens Income + Expense). */}
              <details className="group relative">
                <summary className={cx(inputClass, "cursor-pointer list-none truncate pr-8")}>
                  {selectedTypes.length ? selectedTypes.join(" + ") : "All types"}
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" />
                </summary>
                <fieldset className="absolute z-20 mt-1 grid w-56 gap-1 rounded-2xl border border-border bg-surface p-2 shadow-lg">
                  <legend className="sr-only">Transaction types</legend>
                  {TX_TYPES.map((t) => (
                    <label key={t} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-surface-2">
                      <input type="checkbox" name="type" value={t} defaultChecked={selectedTypes.includes(t)} />
                      {t}
                    </label>
                  ))}
                </fieldset>
              </details>
            </Field>
            <Field label="Status" htmlFor="status">
              <Select id="status" name="status" defaultValue={filters.status ?? ""}>
                <option value="">Any status</option>
                {TX_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </Field>
            <Field label="Account" htmlFor="account">
              <Select id="account" name="account" defaultValue={filters.account ?? ""}>
                <option value="">All accounts</option>
                {ref.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Category" htmlFor="category">
              <Select id="category" name="category" defaultValue={filters.category ?? (groupToken || "")}>
                <option value="">All categories</option>
                {groupToken ? <option value={groupToken}>{groupLabel}</option> : null}
                <option value="none">Uncategorized</option>
                {ref.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.kind})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From" htmlFor="from">
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </Field>
            <Field label="To" htmlFor="to">
              <Input id="to" name="to" type="date" defaultValue={filters.to} />
            </Field>
            <div className="col-span-2 flex flex-wrap items-center gap-2 pt-1 sm:col-span-4">
              <button type="submit" className={buttonClass("primary", "sm")}>
                Apply filters
              </button>
              {hasFilters ? (
                <Link href="/transactions" className={buttonClass("ghost", "sm")}>
                  Clear
                </Link>
              ) : null}
              <span className="ml-auto flex gap-1">
                <a href={`/api/export${exportQuery}${sep}dataset=transactions&format=csv`} className={buttonClass("secondary", "sm")}>
                  <Download aria-hidden className="size-3.5" /> CSV
                </a>
                <a href={`/api/export${exportQuery}${sep}dataset=transactions&format=json`} className={buttonClass("secondary", "sm")}>
                  <Download aria-hidden className="size-3.5" /> JSON
                </a>
              </span>
            </div>
          </form>
        </Card>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-sm">
          <span className="text-muted">
            {total.toLocaleString("en-PH")} transaction{total === 1 ? "" : "s"}
          </span>
          <span>
            Income <strong className="tabular text-good">{formatPHP(inflow)}</strong>
          </span>
          <span>
            Expenses <strong className="tabular">{formatPHP(outflow)}</strong>
          </span>
          <span className="text-xs text-muted">(Paid only)</span>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={Inbox} title={hasFilters ? "No matching transactions" : "No transactions yet"}>
            {hasFilters ? "Try clearing some filters." : 'Try typing "Grab 320 GCash" in Talk to Kaha to log your first one.'}
          </EmptyState>
        ) : (
          <div className="space-y-4">
            {[...groups.entries()].map(([date, txs]) => (
              <section key={date} aria-label={formatDate(date)}>
                <h3 className="mb-1.5 px-1 text-xs font-semibold text-muted">
                  {date === today ? "Today" : formatDate(date)}
                </h3>
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                  {txs.map((tx) => {
                    const cat = tx.category_id ? category.get(tx.category_id) : undefined;
                    const sub = tx.subcategory_id ? subcategory.get(tx.subcategory_id) : undefined;
                    const sign = tx.tx_type === "Transfer" ? 0 : txSign(tx.tx_type);
                    return (
                      <li
                        key={tx.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-3 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:items-center sm:py-2.5"
                      >
                        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-base">
                          {cat?.icon ?? (tx.tx_type === "Transfer" ? "↔" : tx.tx_type === "Income" ? "💰" : "•")}
                        </span>
                        <div className="min-w-0">
                          <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                            <span className="truncate">{tx.description || cat?.name || tx.tx_type}</span>
                            {tx.receipt_url ? <ReceiptLink path={tx.receipt_url} /> : null}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-muted">
                            {tx.tx_type !== "Expense" && tx.tx_type !== "Income" ? <Badge className="mr-0.5">{tx.tx_type}</Badge> : null}
                            <span className="inline-flex max-w-full items-center gap-1">
                              <span className="truncate">{tx.account_id ? accountName.get(tx.account_id) : "No account"}</span>
                              {tx.to_account_id ? (
                                <>
                                  <ArrowRight aria-label="to" className="size-3 shrink-0" />
                                  <span className="truncate">{accountName.get(tx.to_account_id)}</span>
                                </>
                              ) : null}
                            </span>
                            {cat ? <span className="max-w-full truncate">· {sub ? `${cat.name} › ${sub}` : cat.name}</span> : null}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 text-right">
                          <p className={`tabular whitespace-nowrap text-sm font-semibold ${sign > 0 ? "text-good" : ""}`}>
                            {sign > 0 ? "+" : sign < 0 ? "−" : ""}
                            {formatMoney(tx.amount, tx.currency_code)}
                          </p>
                          {tx.currency_code !== "PHP" ? (
                            <p className="tabular whitespace-nowrap text-[11px] text-muted">{formatPHP(tx.amount_php)}</p>
                          ) : null}
                          {tx.status !== "Paid" ? (
                            <StatusPill tone={tx.status === "Pending" ? "warning" : "neutral"}>{tx.status}</StatusPill>
                          ) : null}
                        </div>
                        {/* Phones: actions get their own line under the text; wider screens: a fourth column. */}
                        <div className="col-span-2 col-start-2 -mr-1.5 flex justify-end border-t border-border/60 pt-1 sm:col-span-1 sm:col-start-auto sm:mr-0 sm:border-0 sm:pt-0">
                          <RowActions tx={tx} accountName={tx.account_id ? accountName.get(tx.account_id) : undefined} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {pages > 1 ? (
          <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
            {filters.page > 1 ? (
              <Link href={`/transactions${filtersToQuery(filters, { page: filters.page - 1 })}`} className={buttonClass("secondary", "sm")}>
                Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted">
              Page {filters.page} of {pages}
            </span>
            {filters.page < pages ? (
              <Link href={`/transactions${filtersToQuery(filters, { page: filters.page + 1 })}`} className={buttonClass("secondary", "sm")}>
                Older
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </div>

      <div className="order-1 xl:order-2">
        <div className="xl:sticky xl:top-20">
          <TransactionsWorkspace data={toTxRef(ref, today, userId)} />
        </div>
      </div>
    </div>
  );
}
