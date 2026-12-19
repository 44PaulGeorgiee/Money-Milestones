/**
 * Income Splitter math (Tools → Income Splitter). Splits an income into
 * percentage buckets such as 50% needs / 30% wants / 20% savings.
 *
 * Works in whole centavos with the largest-remainder method, so the amounts
 * always add up exactly to the assigned share of the income: no ₱0.01 drift
 * from rounding. No imports: unit-tested in income-split.test.ts.
 */

export type SplitPart<K extends string = string> = { key: K; pct: number };
export type SplitResult<K extends string = string> = {
  parts: { key: K; pct: number; amount: number }[];
  /** Sum of the percentages entered. */
  totalPct: number;
  /** Peso amount not assigned to any bucket (when the total is under 100%). */
  unassigned: number;
};

export type SplitCheck =
  | { ok: true }
  | { ok: false; reason: "no-income" | "bad-percentage" | "over-100"; message: string };

export const SPLIT_PRESETS = [
  { label: "50 / 30 / 20", needs: 50, wants: 30, savings: 20, hint: "Classic balanced budget" },
  { label: "70 / 20 / 10", needs: 70, wants: 20, savings: 10, hint: "When fixed costs are high" },
  { label: "60 / 20 / 20", needs: 60, wants: 20, savings: 20, hint: "Steady saver" },
  { label: "40 / 20 / 40", needs: 40, wants: 20, savings: 40, hint: "Aggressive saving" },
] as const;

/** Rounds a percentage to 2 decimals so 33.333… style inputs stay stable. */
const roundPct = (n: number) => Math.round(n * 100) / 100;

/** Validates income and percentages before splitting. */
export function checkSplit(income: number | null, parts: SplitPart[]): SplitCheck {
  if (income === null || !Number.isFinite(income) || income <= 0) {
    return { ok: false, reason: "no-income", message: "Enter an income greater than ₱0." };
  }
  if (parts.some((p) => !Number.isFinite(p.pct) || p.pct < 0 || p.pct > 100)) {
    return { ok: false, reason: "bad-percentage", message: "Each percentage must be between 0 and 100." };
  }
  const total = roundPct(parts.reduce((s, p) => s + p.pct, 0));
  if (total > 100) {
    return { ok: false, reason: "over-100", message: `Your percentages add up to ${total}%. Lower them by ${roundPct(total - 100)}%.` };
  }
  return { ok: true };
}

/**
 * Splits `income` by each part's percentage. Amounts are in pesos with
 * centavo precision and sum exactly to income × totalPct / 100.
 * Call checkSplit first; this assumes valid input (total ≤ 100%).
 */
export function splitIncome<K extends string>(income: number, parts: SplitPart<K>[]): SplitResult<K> {
  const totalCentavos = Math.round(income * 100);
  const totalPct = roundPct(parts.reduce((s, p) => s + p.pct, 0));
  const assignedCentavos = Math.round((totalCentavos * totalPct) / 100);

  // Exact share of each part, then floor, then hand out the leftover centavos
  // to the parts with the largest fractional remainders (ties: first listed).
  const exact = parts.map((p) => (totalCentavos * p.pct) / 100);
  const floors = exact.map((x) => Math.floor(x + 1e-9));
  let leftover = assignedCentavos - floors.reduce((s, x) => s + x, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - floors[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (leftover <= 0) break;
    if (parts[i].pct > 0) {
      floors[i] += 1;
      leftover -= 1;
    }
  }

  return {
    parts: parts.map((p, i) => ({ key: p.key, pct: p.pct, amount: floors[i] / 100 })),
    totalPct,
    unassigned: (totalCentavos - assignedCentavos) / 100,
  };
}
