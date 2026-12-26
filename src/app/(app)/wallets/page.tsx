import { Archive, ArchiveRestore, CreditCard, List, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { WalletLogo } from "@/components/wallet-logo";
import { AccountForm } from "@/components/forms/account-form";
import {
  Badge,
  buttonClass,
  Card,
  EmptyState,
  PageHeader,
  PageSkeleton,
  ProgressBar,
  StatusPill,
  type Tone,
} from "@/components/ui";
import { deleteAccount, setAccountArchived } from "@/lib/actions/accounts";
import { ACCOUNT_TYPES } from "@/lib/constants";
import { getDisplay, getRefData, getToday } from "@/lib/data";
import type { AccountBalance } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";
import { cardDueInfo } from "@/lib/finance";
import { formatMoney, formatPct, formatPHP } from "@/lib/format";

export const metadata: Metadata = { title: "Wallets" };

export default function WalletsPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Wallets" description="Cash, banks, e-wallets and credit cards." />
          <PageSkeleton cards={3} />
        </>
      }
    >
      <WalletsContent />
    </Suspense>
  );
}

const GROUP_LABEL: Record<AccountBalance["account_type"], string> = {
  Cash: "Cash",
  Bank: "Banks",
  "E-Wallet": "E-Wallets",
  "Credit Card": "Credit Cards",
  Investment: "Investment accounts",
  Other: "Other",
};

function utilizationTone(pct: number): Tone {
  if (pct > 70) return "critical";
  if (pct > 30) return "warning";
  return "good";
}

function AccountCard({ a, today, currencies }: { a: AccountBalance; today: string; currencies: string[] }) {
  const isCard = a.account_type === "Credit Card";
  const due = isCard ? cardDueInfo(a.due_day, today) : null;
  const owed = Math.max(-Number(a.balance), 0);
  const util = Number(a.utilization_pct ?? 0);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <WalletLogo institution={a.institution} name={a.name} type={a.account_type} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{a.name}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {a.institution ? <Badge>{a.institution}</Badge> : null}
            {a.currency_code !== "PHP" ? <Badge>{a.currency_code}</Badge> : null}
            {a.is_archived ? <Badge>Archived</Badge> : null}
          </div>
        </div>
        <div className="text-right">
          <p className={`tabular text-lg font-semibold ${Number(a.balance) < 0 ? "text-critical" : ""}`}>
            {isCard && owed > 0 ? formatMoney(owed, a.currency_code) : formatMoney(a.balance, a.currency_code)}
          </p>
          <p className="text-[11px] text-muted">
            {isCard ? (owed > 0 ? "owed" : "no balance due") : a.currency_code !== "PHP" ? formatPHP(a.balance_php) : "balance"}
          </p>
        </div>
      </div>

      {isCard && a.credit_limit ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">
              Utilization <strong className="tabular text-text">{formatPct(util)}</strong> of {formatPHP(a.credit_limit, { compact: true })}
            </span>
            <span className="tabular text-muted">{formatPHP(a.available_credit)} available</span>
          </div>
          <ProgressBar value={util} tone={utilizationTone(util)} label={`${a.name} credit utilization`} />
        </div>
      ) : null}

      {isCard ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {due ? (
            <StatusPill tone={due.daysUntil <= 3 ? "critical" : due.daysUntil <= 7 ? "warning" : "neutral"}>
              Due {formatDate(due.nextDue, { withYear: false })} ·{" "}
              {due.daysUntil === 0 ? "today" : `in ${due.daysUntil} day${due.daysUntil === 1 ? "" : "s"}`}
            </StatusPill>
          ) : (
            <span className="text-muted">Set a due day to get reminders</span>
          )}
          {a.statement_day ? <Badge>Statement day {a.statement_day}</Badge> : null}
          {a.billed_amount ? <Badge>Billed {formatPHP(a.billed_amount)}</Badge> : null}
        </div>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-border pt-2">
        <Link href={`/transactions?account=${a.id}`} className={buttonClass("ghost", "sm")}>
          <List aria-hidden className="size-3.5" /> Activity
        </Link>
        <Dialog title={`Edit ${a.name}`} trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit account" triggerVariant="ghost" triggerSize="sm">
          <AccountForm currencies={currencies} initial={a} />
        </Dialog>
        <ActionButton
          action={setAccountArchived.bind(null, a.id, !a.is_archived)}
          label={a.is_archived ? "Restore account" : "Archive account"}
        >
          {a.is_archived ? <ArchiveRestore aria-hidden className="size-3.5" /> : <Archive aria-hidden className="size-3.5" />}
        </ActionButton>
        <ActionButton
          action={deleteAccount.bind(null, a.id)}
          confirm={`Delete ${a.name}? Accounts with transactions can only be archived.`}
          label="Delete account"
          className="ml-auto"
        >
          <Trash2 aria-hidden className="size-3.5" />
        </ActionButton>
      </div>
    </Card>
  );
}

async function WalletsContent() {
  const [{ accounts, currencies }, today, d] = await Promise.all([getRefData(), getToday(), getDisplay()]);
  const currencyCodes = currencies.map((c) => c.code);
  const active = accounts.filter((a) => !a.is_archived);
  const archived = accounts.filter((a) => a.is_archived);

  const cash = active.filter((a) => Number(a.balance_php) > 0).reduce((s, a) => s + Number(a.balance_php), 0);
  const owed = active.filter((a) => Number(a.balance_php) < 0).reduce((s, a) => s - Number(a.balance_php), 0);
  const cards = active.filter((a) => a.account_type === "Credit Card");
  const totalLimit = cards.reduce((s, a) => s + Number(a.credit_limit ?? 0), 0);
  const cardOwed = cards.reduce((s, a) => s + Math.max(-Number(a.balance_php), 0), 0);

  return (
    <>
      <PageHeader
        title="Wallets"
        description="Cash, banks, e-wallets and credit cards, with live peso totals."
        actions={
          <Dialog title="Add account" trigger={<><Plus aria-hidden className="size-4" /> Add account</>}>
            <AccountForm currencies={currencyCodes} />
          </Dialog>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-muted">Money on hand</p>
          <p className="tabular mt-1 text-xl font-semibold">{d.money(cash)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Owed on cards & negative balances</p>
          <p className="tabular mt-1 text-xl font-semibold text-critical">{d.money(owed)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Overall card utilization</p>
          <p className="tabular mt-1 text-xl font-semibold">
            {totalLimit > 0 ? formatPct((cardOwed / totalLimit) * 100) : "—"}
          </p>
        </Card>
      </div>

      {active.length === 0 ? (
        <EmptyState icon={Wallet} title="No accounts yet">
          Add your cash, bank accounts, GCash/Maya and credit cards to track balances.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {ACCOUNT_TYPES.map((type) => {
            const list = active.filter((a) => a.account_type === type);
            if (list.length === 0) return null;
            const total = list.reduce((s, a) => s + Number(a.balance_php), 0);
            return (
              <section key={type} aria-labelledby={`grp-${type}`}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 id={`grp-${type}`} className="flex items-center gap-1.5 text-sm font-semibold">
                    {type === "Credit Card" ? <CreditCard aria-hidden className="size-4" /> : null}
                    {GROUP_LABEL[type]}
                  </h2>
                  <span className={`tabular text-sm ${total < 0 ? "text-critical" : "text-muted"}`}>{d.money(total)}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((a) => (
                    <AccountCard key={a.id} a={a} today={today} currencies={currencyCodes} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {archived.length ? (
        <details className="mt-8">
          <summary className="cursor-pointer text-sm font-medium text-muted">Archived accounts ({archived.length})</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {archived.map((a) => (
              <AccountCard key={a.id} a={a} today={today} currencies={currencyCodes} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}
