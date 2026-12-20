import { Download, Pencil, RefreshCw, Trash2, Wallet, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import {
  AddCurrencyForm,
  DisplayCurrencyForm,
  CategoryForm,
  DeleteAccountForm,
  ProfileForm,
  RateForm,
  ResetDataForm,
  SubcategoryForm,
} from "@/components/forms/settings-forms";
import { Badge, buttonClass, Card, CardTitle, PageHeader, PageSkeleton } from "@/components/ui";
import { deleteCategory, deleteCurrency, deleteSubcategory, fetchLatestRates } from "@/lib/actions/settings";
import { getProfile, getRefData, requireUser } from "@/lib/data";
import type { Category, Subcategory } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Settings" };

const EXPORTS = [
  ["transactions", "Transactions"],
  ["accounts", "Accounts"],
  ["budgets", "Budgets"],
  ["recurring_items", "Cashflow items"],
  ["savings_goals", "Savings goals"],
  ["debts_receivables", "Debts & receivables"],
  ["investments", "Investments"],
  ["categories", "Categories"],
  ["subcategories", "Subcategories"],
  ["config_currencies", "Currencies"],
] as const;

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Currencies, categories, backups and your account." />
      <Suspense fallback={<PageSkeleton cards={2} />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}

function CategoryList({ title, categories, subcategories }: { title: string; categories: Category[]; subcategories: Subcategory[] }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {categories.map((c) => {
          const subs = subcategories.filter((s) => s.category_id === c.id);
          return (
            <li key={c.id} className="px-3 py-2">
              <details>
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
                  <span aria-hidden className="w-5 text-center">{c.icon ?? "•"}</span>
                  <span className="flex-1 font-medium">{c.name}</span>
                  <span className="text-xs text-muted">{subs.length ? `${subs.length} sub` : ""}</span>
                </summary>
                <div className="mt-2 space-y-2 pl-7">
                  <ul className="flex flex-wrap gap-1">
                    {subs.map((s) => (
                      <li key={s.id} className="inline-flex items-center gap-0.5 rounded-full bg-surface-2 py-0.5 pr-0.5 pl-2 text-xs">
                        {s.name}
                        <ActionButton
                          action={deleteSubcategory.bind(null, s.id)}
                          confirm={`Delete subcategory "${s.name}"? Transactions keep their category.`}
                          label={`Delete ${s.name}`}
                          className="rounded-full p-0.5"
                        >
                          <X aria-hidden className="size-3" />
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                  <SubcategoryForm categoryId={c.id} categoryName={c.name} />
                  <div className="flex gap-1">
                    <Dialog title={`Edit ${c.name}`} trigger={<><Pencil aria-hidden className="size-3.5" /> Edit</>} triggerVariant="ghost" triggerSize="sm">
                      <CategoryForm initial={c} />
                    </Dialog>
                    <ActionButton
                      action={deleteCategory.bind(null, c.id)}
                      confirm={`Delete "${c.name}"? Its budgets are removed and transactions become uncategorized.`}
                      variant="ghost"
                    >
                      <Trash2 aria-hidden className="size-3.5" /> Delete
                    </ActionButton>
                  </div>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

async function SettingsContent() {
  const [{ email }, profile, ref] = await Promise.all([requireUser(), getProfile(), getRefData()]);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardTitle>Profile</CardTitle>
        <p className="mb-3 text-sm text-muted">Signed in as {email}</p>
        <ProfileForm displayName={profile?.display_name ?? ""} timezone={profile?.timezone ?? "Asia/Manila"} />
      </Card>

      <Card>
        <CardTitle
          action={
            <ActionButton action={fetchLatestRates} variant="secondary">
              <RefreshCw aria-hidden className="size-3.5" /> Fetch latest
            </ActionButton>
          }
        >
          Currencies & FX rates
        </CardTitle>
        <div className="mb-4 rounded-xl bg-surface-2 p-3">
          <DisplayCurrencyForm
            current={profile?.display_currency ?? "PHP"}
            codes={ref.currencies.map((c) => c.code)}
          />
          <p className="mt-2 text-xs text-muted">
            Amounts are kept in pesos and converted with the rates below for display. Choosing another currency
            fetches the latest rates; they refresh automatically when older than 12 hours.
          </p>
        </div>
        <p className="mb-3 text-xs text-muted">
          Base currency is the Philippine Peso. Rates are pesos per 1 unit and are used for new transactions; past
          transactions keep the rate they were logged with.
        </p>
        <ul className="mb-4 divide-y divide-border">
          {ref.currencies.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {c.code} <span className="font-normal text-muted">{c.symbol}</span>
                </p>
                <p className="text-xs text-muted">
                  {c.name} · updated {formatDate(c.updated_at.slice(0, 10))}
                </p>
              </div>
              {c.is_base ? (
                <Badge>Base · 1.00</Badge>
              ) : (
                <>
                  <RateForm code={c.code} name={c.name} symbol={c.symbol} rate={Number(c.fx_rate_to_php)} />
                  <ActionButton action={deleteCurrency.bind(null, c.code)} confirm={`Remove ${c.code}?`} label={`Remove ${c.code}`}>
                    <Trash2 aria-hidden className="size-3.5" />
                  </ActionButton>
                </>
              )}
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Add a currency</summary>
          <div className="mt-3">
            <AddCurrencyForm />
          </div>
        </details>
      </Card>

      <Card>
        <CardTitle>Backup & export</CardTitle>
        <p className="mb-3 text-sm text-muted">Download everything you own. Exports include only your rows.</p>
        <a href="/api/export?dataset=all&format=json" className={buttonClass("primary", "sm")}>
          <Download aria-hidden className="size-3.5" /> Full backup (JSON)
        </a>
        <ul className="mt-4 divide-y divide-border text-sm">
          {EXPORTS.map(([dataset, label]) => (
            <li key={dataset} className="flex items-center justify-between py-1.5">
              <span>{label}</span>
              <span className="flex gap-1">
                <a href={`/api/export?dataset=${dataset}&format=csv`} className={buttonClass("ghost", "sm")}>
                  CSV
                </a>
                <a href={`/api/export?dataset=${dataset}&format=json`} className={buttonClass("ghost", "sm")}>
                  JSON
                </a>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="lg:col-span-2">
        <CardTitle
          action={
            <Dialog title="Add category" trigger="Add category" triggerVariant="secondary" triggerSize="sm">
              <CategoryForm />
            </Dialog>
          }
        >
          Categories
        </CardTitle>
        <div className="grid gap-5 md:grid-cols-2">
          <CategoryList title="Expense" categories={ref.categories.filter((c) => c.kind === "expense")} subcategories={ref.subcategories} />
          <CategoryList title="Income" categories={ref.categories.filter((c) => c.kind === "income")} subcategories={ref.subcategories} />
        </div>
      </Card>

      <Card>
        <CardTitle>Accounts</CardTitle>
        <p className="mb-3 text-sm text-muted">
          {ref.accounts.filter((a) => !a.is_archived).length} active, {ref.accounts.filter((a) => a.is_archived).length} archived.
        </p>
        <Link href="/wallets" className={buttonClass("secondary", "sm")}>
          <Wallet aria-hidden className="size-3.5" /> Manage wallets
        </Link>
      </Card>

      <Card className="border-critical/40">
        <CardTitle>Danger zone</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Dialog title="Reset all data" trigger="Reset data" triggerVariant="secondary" triggerSize="sm">
            <ResetDataForm />
          </Dialog>
          <Dialog title="Delete account" trigger="Delete account" triggerVariant="danger" triggerSize="sm">
            <DeleteAccountForm />
          </Dialog>
        </div>
      </Card>
    </div>
  );
}
