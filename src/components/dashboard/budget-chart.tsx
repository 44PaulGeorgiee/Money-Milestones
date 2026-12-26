"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cx } from "@/components/ui";
import { formatPHP } from "@/lib/format";

export type BudgetChartRow = { name: string; budget: number; actual: number; status: string };

const SERIES = [
  { key: "budget", label: "Budget", color: "var(--series-1)" },
  { key: "actual", label: "Actual", color: "var(--series-2)" },
] as const;

type TooltipPayload = { payload: BudgetChartRow };

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const diff = row.budget - row.actual;
  return (
    <div className="rounded-2xl border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold">{row.name}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center gap-2">
          <span aria-hidden className="size-2 rounded-sm" style={{ background: s.color }} />
          <span className="text-muted">{s.label}</span>
          <span className="tabular ml-auto font-medium">{formatPHP(row[s.key])}</span>
        </p>
      ))}
      <p className={cx("tabular mt-1 border-t border-border pt-1", diff < 0 ? "text-critical" : "text-muted")}>
        {diff < 0 ? `${formatPHP(-diff)} over` : `${formatPHP(diff)} left`} · {row.status}
      </p>
    </div>
  );
}

/** Horizontal grouped bars: category labels stay readable on phones. */
export function BudgetVsActualChart({ rows }: { rows: BudgetChartRow[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const height = Math.max(160, rows.length * 46 + 24);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex items-center gap-3 text-xs" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <div className="flex rounded-lg bg-surface-2 p-0.5" role="group" aria-label="View">
          <button
            type="button"
            onClick={() => setView("chart")}
            aria-pressed={view === "chart"}
            className={cx("rounded-md p-1", view === "chart" ? "bg-surface shadow-sm" : "text-muted")}
            title="Chart view"
          >
            <BarChart3 aria-hidden className="size-3.5" />
            <span className="sr-only">Chart view</span>
          </button>
          <button
            type="button"
            onClick={() => setView("table")}
            aria-pressed={view === "table"}
            className={cx("rounded-md p-1", view === "table" ? "bg-surface shadow-sm" : "text-muted")}
            title="Table view"
          >
            <Table2 aria-hidden className="size-3.5" />
            <span className="sr-only">Table view</span>
          </button>
        </div>
      </div>

      {view === "chart" ? (
        <div style={{ height }} role="img" aria-label={`Budget versus actual spending for ${rows.length} categories. Switch to table view for exact values.`}>
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 520, height }}>
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barGap={2} barCategoryGap="28%">
              <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
              <XAxis
                type="number"
                tickFormatter={(v: number) => formatPHP(v, { compact: true })}
                tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={112}
                tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval={0}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
              {SERIES.map((s) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">Budget versus actual by category</caption>
          <thead className="text-left text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 font-medium">Category</th>
              <th scope="col" className="py-1 text-right font-medium">Budget</th>
              <th scope="col" className="py-1 text-right font-medium">Actual</th>
              <th scope="col" className="py-1 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row" className="py-1.5 text-left font-normal">{r.name}</th>
                <td className="tabular py-1.5 text-right">{formatPHP(r.budget)}</td>
                <td className="tabular py-1.5 text-right">{formatPHP(r.actual)}</td>
                <td className="py-1.5 text-right text-xs">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
