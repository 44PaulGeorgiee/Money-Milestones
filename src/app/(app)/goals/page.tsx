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
import { formatDate } from "@/lib/dates";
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
  const goals = unwrap(
    await supabase.from("savings_goal_progress").select("*").order("status").order("target_date", { nullsFirst: false }),
    "goals",
  ) as SavingsGoalProgress[];

  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name }));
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
        description="Targets, progress, and how much to set aside each month."
        actions={
          <Dialog title="New savings goal" trigger={<><Plus aria-hidden className="size-4" /> New goal</>}>
            <GoalForm accounts={accounts} today={today} />
          </Dialog>
        }
      />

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
          {showArchived ? null : "Create a goal like an emergency fund or a trip, and Tarsi will work out the monthly set-aside."}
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
              </dl>
              <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-border pt-2">
                {g.status !== "Archived" ? (
                  <Dialog title={`Contribute to ${g.name}`} trigger={<><PiggyBank aria-hidden className="size-3.5" /> Add money</>} triggerSize="sm">
                    <ContributeForm goalId={g.id} suggested={g.required_monthly} />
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
