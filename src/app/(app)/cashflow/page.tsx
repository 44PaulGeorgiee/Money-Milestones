import { CalendarClock, CalendarX2, Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { MarkPaidForm, PostponeForm, RecurringForm } from "@/components/forms/recurring-forms";
import { Badge, Card, EmptyState, PageHeader, PageSkeleton, ProgressBar, StatusPill } from "@/components/ui";
import { deleteRecurring, reopenRecurring } from "@/lib/actions/recurring";
import { getRefData, getToday, requireUser, unwrap } from "@/lib/data";
import type { RecurringItem } from "@/lib/database.types";
import { addDays, daysBetween, formatDate, monthLabel, monthStart, nextMonthStart } from "@/lib/dates";
import { rateMap, toPhp } from "@/lib/finance";
import { formatMoney, formatPHP } from "@/lib/format";
import { frequencyLabel } from "@/lib/constants";

export const metadata: Metadata = { title: "Cashflow" };

export default function CashflowPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Cashflow" />
          <PageSkeleton cards={3} />
        </>
      }
    >
      <CashflowContent />
    </Suspense>
  );
}

function dueLabel(due: string, today: string) {
  const d = daysBetween(today, due);
  if (d < 0) return { text: `${-d} day${d === -1 ? "" : "s"} overdue`, tone: "critical" as const };
  if (d === 0) return { text: "Due today", tone: "critical" as const };
  if (d <= 3) return { text: `In ${d} day${d === 1 ? "" : "s"}`, tone: "warning" as const };
  return { text: `In ${d} days`, tone: "neutral" as const };
}

async function CashflowContent() {
  const { supabase } = await requireUser();
  const [ref, today] = await Promise.all([getRefData(), getToday()]);
  const items = unwrap(
    await supabase.from("recurring_items").select("*").order("next_due_date").order("name"),
    "recurring items",
  ) as RecurringItem[];

  const rates = rateMap(ref.currencies);
  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name }));
  const accountName = new Map(ref.accounts.map((a) => [a.id, a.name]));
  const currencies = ref.currencies.map((c) => c.code);
  const formProps = {
    accounts,
    categories: ref.categories.filter((c) => !c.is_archived),
    subcategories: ref.subcategories,
    currencies,
    today,
  };

  const open = items.filter((i) => i.status !== "Paid");
  const done = items.filter((i) => i.status === "Paid");
  const overdue = open.filter((i) => i.next_due_date < today);
  const soon = open.filter((i) => i.next_due_date >= today && i.next_due_date <= addDays(today, 30));
  const later = open.filter((i) => i.next_due_date > addDays(today, 30));

  const mStart = monthStart(today);
  const mEnd = nextMonthStart(today);
  const thisMonth = open.filter((i) => i.next_due_date >= mStart && i.next_due_date < mEnd);
  const expectedIn = thisMonth.filter((i) => i.item_type === "Income").reduce((s, i) => s + toPhp(i.amount, i.currency_code, rates), 0);
  const billsDue = thisMonth.filter((i) => i.item_type !== "Income").reduce((s, i) => s + toPhp(i.amount, i.currency_code, rates), 0);
  const overdueTotal = overdue.filter((i) => i.item_type !== "Income").reduce((s, i) => s + toPhp(i.amount, i.currency_code, rates), 0);

  const row = (i: RecurringItem) => {
    const due = dueLabel(i.next_due_date, today);
    const isInstallment = i.item_type === "Installment" && i.installments_total;
    const paidCount = isInstallment ? i.installments_total! - (i.installments_remaining ?? i.installments_total!) : 0;
    return (
      <li key={i.id} className="space-y-2 px-4 py-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
              {i.name}
              <Badge>{i.item_type}</Badge>
              {i.status === "Postponed" ? <StatusPill tone="warning" icon={CalendarX2}>Postponed</StatusPill> : null}
            </p>
            <p className="text-xs text-muted">
              {frequencyLabel(i.frequency, i.days_of_month)} · {formatDate(i.next_due_date)}
              {i.end_date ? ` · until ${formatDate(i.end_date)}` : ""}
              {i.account_id ? ` · ${accountName.get(i.account_id) ?? ""}` : ""}
            </p>
          </div>
          <div className="text-right">
            <p className={`tabular text-sm font-semibold ${i.item_type === "Income" ? "text-good" : ""}`}>
              {i.item_type === "Income" ? "+" : ""}
              {formatMoney(i.amount, i.currency_code)}
            </p>
            {i.status !== "Paid" ? <StatusPill tone={due.tone}>{due.text}</StatusPill> : null}
          </div>
        </div>
        {isInstallment ? (
          <div className="space-y-1">
            <ProgressBar value={(paidCount / i.installments_total!) * 100} tone="info" label={`${i.name} installments paid`} />
            <p className="tabular text-xs text-muted">
              {paidCount} of {i.installments_total} paid · {i.installments_remaining ?? i.installments_total} left (
              {formatMoney(Number(i.amount) * (i.installments_remaining ?? i.installments_total!), i.currency_code)})
            </p>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-1">
          {i.status !== "Paid" ? (
            <>
              <Dialog title={i.item_type === "Income" ? "Mark received" : "Mark paid"} trigger={<><Check aria-hidden className="size-3.5" /> {i.item_type === "Income" ? "Received" : "Mark paid"}</>} triggerSize="sm">
                <MarkPaidForm item={i} accounts={accounts} today={today} />
              </Dialog>
              <Dialog title={`Postpone ${i.name}`} trigger={<><CalendarClock aria-hidden className="size-3.5" /> Postpone</>} triggerVariant="secondary" triggerSize="sm">
                <PostponeForm itemId={i.id} currentDue={i.next_due_date < today ? today : i.next_due_date} />
              </Dialog>
            </>
          ) : (
            <ActionButton action={reopenRecurring.bind(null, i.id)} variant="secondary">
              <RotateCcw aria-hidden className="size-3.5" /> Re-open
            </ActionButton>
          )}
          <Dialog title={`Edit ${i.name}`} trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit" triggerVariant="ghost" triggerSize="sm">
            <RecurringForm {...formProps} initial={i} />
          </Dialog>
          <ActionButton action={deleteRecurring.bind(null, i.id)} confirm={`Delete ${i.name}? Logged transactions are kept.`} label="Delete" className="ml-auto">
            <Trash2 aria-hidden className="size-3.5" />
          </ActionButton>
        </div>
      </li>
    );
  };

  const section = (title: string, list: RecurringItem[], empty?: string) =>
    list.length || empty ? (
      <section aria-label={title}>
        <h2 className="mb-2 px-1 text-sm font-semibold">
          {title} <span className="font-normal text-muted">({list.length})</span>
        </h2>
        {list.length ? (
          <Card className="p-0 sm:p-0">
            <ul className="divide-y divide-border">{list.map(row)}</ul>
          </Card>
        ) : (
          <p className="px-1 text-sm text-muted">{empty}</p>
        )}
      </section>
    ) : null;

  return (
    <>
      <PageHeader
        title="Cashflow"
        description="Bills, subscriptions, 0% installments and expected income."
        actions={
          <Dialog title="Add recurring item" trigger={<><Plus aria-hidden className="size-4" /> Add item</>}>
            <RecurringForm {...formProps} />
          </Dialog>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-muted">Expected income · {monthLabel(today).split(" ")[0]}</p>
          <p className="tabular mt-1 text-lg font-semibold text-good">{formatPHP(expectedIn)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Bills still due this month</p>
          <p className="tabular mt-1 text-lg font-semibold">{formatPHP(billsDue)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Projected net</p>
          <p className={`tabular mt-1 text-lg font-semibold ${expectedIn - billsDue < 0 ? "text-critical" : ""}`}>
            {formatPHP(expectedIn - billsDue, { signed: true })}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Overdue</p>
          <p className={`tabular mt-1 text-lg font-semibold ${overdueTotal > 0 ? "text-critical" : ""}`}>{formatPHP(overdueTotal)}</p>
        </Card>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No recurring items yet">
          Add your Meralco, internet, subscriptions, credit card installments and payday to see what&apos;s coming.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {section("Overdue", overdue)}
          {section("Next 30 days", soon, "Nothing due in the next 30 days.")}
          {section("Later", later)}
          {done.length ? (
            <details>
              <summary className="cursor-pointer px-1 text-sm font-medium text-muted">Completed ({done.length})</summary>
              <Card className="mt-2 p-0 sm:p-0">
                <ul className="divide-y divide-border">{done.map(row)}</ul>
              </Card>
            </details>
          ) : null}
        </div>
      )}
    </>
  );
}
