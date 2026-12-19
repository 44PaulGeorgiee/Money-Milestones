import { HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { DebtForm, RepaymentForm } from "@/components/forms/debt-forms";
import { Card, EmptyState, PageHeader, PageSkeleton, ProgressBar, StatusPill } from "@/components/ui";
import { deleteDebt } from "@/lib/actions/debts";
import { getRefData, getToday, requireUser, unwrap } from "@/lib/data";
import type { DebtDirection, DebtReceivable, Transaction } from "@/lib/database.types";
import { daysBetween, formatDate } from "@/lib/dates";
import { rateMap, toPhp } from "@/lib/finance";
import { formatMoney, formatPHP } from "@/lib/format";

export const metadata: Metadata = { title: "Debts & Utang" };

export default function DebtsPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Debts & Utang" />
          <PageSkeleton cards={2} />
        </>
      }
    >
      <DebtsContent />
    </Suspense>
  );
}

async function DebtsContent() {
  const { supabase } = await requireUser();
  const [ref, today] = await Promise.all([getRefData(), getToday()]);
  const [debtsRes, paymentsRes] = await Promise.all([
    supabase.from("debts_receivables").select("*").order("status").order("due_date", { nullsFirst: false }),
    supabase
      .from("transactions")
      .select("id, debt_id, tx_date, tx_type, amount, currency_code, account_id")
      .not("debt_id", "is", null)
      .order("tx_date", { ascending: false }),
  ]);
  const debts = unwrap(debtsRes, "debts") as DebtReceivable[];
  const payments = (paymentsRes.data ?? []) as Pick<
    Transaction,
    "id" | "debt_id" | "tx_date" | "tx_type" | "amount" | "currency_code" | "account_id"
  >[];

  const rates = rateMap(ref.currencies);
  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name }));
  const accountName = new Map(ref.accounts.map((a) => [a.id, a.name]));
  const currencies = ref.currencies.map((c) => c.code);

  const totalOf = (dir: DebtDirection) =>
    debts
      .filter((d) => d.direction === dir && d.status === "Open")
      .reduce((s, d) => s + toPhp(d.remaining_balance, d.currency_code, rates), 0);
  const owed = totalOf("Debt Owed");
  const receivable = totalOf("Receivable");

  const column = (dir: DebtDirection, title: string, blurb: string) => {
    const list = debts.filter((d) => d.direction === dir);
    return (
      <section aria-labelledby={`col-${dir}`} className="space-y-3">
        <div className="flex items-end justify-between px-1">
          <div>
            <h2 id={`col-${dir}`} className="text-sm font-semibold">
              {title}
            </h2>
            <p className="text-xs text-muted">{blurb}</p>
          </div>
          <Dialog
            title={dir === "Receivable" ? "Add receivable (utang)" : "Add debt"}
            trigger={<><Plus aria-hidden className="size-3.5" /> Add</>}
            triggerVariant="secondary"
            triggerSize="sm"
          >
            <DebtForm accounts={accounts} currencies={currencies} today={today} defaultDirection={dir} />
          </Dialog>
        </div>
        {list.length === 0 ? (
          <EmptyState icon={HandCoins} title={dir === "Receivable" ? "Nobody owes you" : "No debts"} />
        ) : (
          list.map((d) => {
            const repaidPct = (Number(d.repaid_amount) / Number(d.original_amount)) * 100;
            const overdue = d.status === "Open" && d.due_date && d.due_date < today;
            const dueSoon = d.status === "Open" && d.due_date && !overdue && daysBetween(today, d.due_date) <= 7;
            const history = payments.filter((p) => p.debt_id === d.id);
            return (
              <Card key={d.id} className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{d.counterparty}</p>
                    <p className="text-xs text-muted">
                      Since {formatDate(d.start_date)}
                      {d.due_date ? ` · due ${formatDate(d.due_date)}` : ""}
                    </p>
                  </div>
                  {d.status === "Settled" ? (
                    <StatusPill tone="good">Settled</StatusPill>
                  ) : overdue ? (
                    <StatusPill tone="critical">Overdue</StatusPill>
                  ) : dueSoon ? (
                    <StatusPill tone="warning">Due soon</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">Open</StatusPill>
                  )}
                </div>
                <div>
                  <div className="tabular mb-1 flex justify-between text-sm">
                    <span>
                      <strong>{formatMoney(d.remaining_balance, d.currency_code)}</strong>
                      <span className="text-muted"> left</span>
                    </span>
                    <span className="text-xs text-muted">
                      {formatMoney(d.repaid_amount, d.currency_code)} of {formatMoney(d.original_amount, d.currency_code)} repaid
                    </span>
                  </div>
                  <ProgressBar value={repaidPct} tone={d.status === "Settled" ? "good" : "info"} label={`${d.counterparty} repaid`} />
                </div>
                {d.notes ? <p className="text-xs text-muted">{d.notes}</p> : null}
                {history.length ? (
                  <details>
                    <summary className="cursor-pointer text-xs font-medium text-muted">Linked transactions ({history.length})</summary>
                    <ul className="mt-2 space-y-1 text-xs">
                      {history.map((p) => (
                        <li key={p.id} className="flex justify-between gap-2">
                          <span>
                            {formatDate(p.tx_date)} · {p.tx_type}
                            {p.account_id ? ` · ${accountName.get(p.account_id) ?? ""}` : ""}
                          </span>
                          <span className="tabular">{formatMoney(p.amount, p.currency_code)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2">
                  {d.status === "Open" ? (
                    <Dialog
                      title={d.direction === "Receivable" ? `Repayment from ${d.counterparty}` : `Payment to ${d.counterparty}`}
                      trigger={d.direction === "Receivable" ? "Log repayment" : "Log payment"}
                      triggerSize="sm"
                    >
                      <RepaymentForm debt={d} accounts={accounts} today={today} />
                    </Dialog>
                  ) : null}
                  <Dialog title={`Edit ${d.counterparty}`} trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit" triggerVariant="ghost" triggerSize="sm">
                    <DebtForm accounts={accounts} currencies={currencies} today={today} initial={d} />
                  </Dialog>
                  <ActionButton
                    action={deleteDebt.bind(null, d.id)}
                    confirm={`Delete ${d.counterparty}? Linked transactions are kept.`}
                    label="Delete"
                    className="ml-auto"
                  >
                    <Trash2 aria-hidden className="size-3.5" />
                  </ActionButton>
                </div>
              </Card>
            );
          })
        )}
      </section>
    );
  };

  return (
    <>
      <PageHeader title="Debts & Utang" description="Loans you owe and money owed to you, with partial repayments." />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-muted">I owe</p>
          <p className="tabular mt-1 text-lg font-semibold text-critical">{formatPHP(owed)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Owed to me (utang)</p>
          <p className="tabular mt-1 text-lg font-semibold text-good">{formatPHP(receivable)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Net position</p>
          <p className={`tabular mt-1 text-lg font-semibold ${receivable - owed < 0 ? "text-critical" : ""}`}>
            {formatPHP(receivable - owed, { signed: true })}
          </p>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {column("Debt Owed", "I owe", "Loans, salary loans, personal debts")}
        {column("Receivable", "Owed to me", "Utang from friends and family")}
      </div>
    </>
  );
}
