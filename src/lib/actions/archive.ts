"use server";

import { currentPosition, yearTransactions } from "../archive-data";
import { getRefData, getToday, requireUser } from "../data";
import { round2 } from "../format";
import { buildYearReview, type SnapshotData } from "../year-review";
import { type ActionResult, dbError, fail, ok, refreshApp, run } from "./helpers";

/** Saves (or replaces) the Archive snapshot for `year`: today's net worth + the year's totals. */
export async function saveYearSnapshot(year: number): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireUser();
    const today = await getToday();
    const thisYear = Number(today.slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > thisYear) return fail("Pick a year that has started");
    const [ref, txs, pos] = await Promise.all([getRefData(), yearTransactions(year, year), currentPosition()]);
    const review = buildYearReview(year, txs, ref.categories, today);
    const data: SnapshotData = {
      version: 1,
      netWorth: pos.kpis.netWorth,
      totalAssets: pos.kpis.totalAssets,
      totalLiabilities: pos.kpis.totalLiabilities,
      investments: pos.kpis.totalInvestments,
      investmentGain: round2(pos.investmentGain),
      goalsSaved: pos.kpis.goalsSaved,
      goalsTarget: pos.kpis.goalsTarget,
      earned: review.earned,
      spent: review.spent,
      saved: review.saved,
      savingsRate: review.savingsRate,
      invested: review.invested,
      topCategories: review.topCategories.map((c) => ({ label: c.label, amount: c.amount })),
    };
    const { error } = await supabase
      .from("year_snapshots")
      .upsert({ year, data, saved_at: new Date().toISOString() }, { onConflict: "user_id,year" });
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205" || /year_snapshots/.test(error.message)) {
        return fail("Saving snapshots needs the latest database update (migration 20261229000200).");
      }
      return fail(dbError(error));
    }
    refreshApp();
    return ok(`${year} snapshot saved`);
  });
}
