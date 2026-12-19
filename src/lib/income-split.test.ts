import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSplit, splitIncome, SPLIT_PRESETS } from "./income-split.ts";

const parts = (needs: number, wants: number, savings: number) => [
  { key: "needs", pct: needs },
  { key: "wants", pct: wants },
  { key: "savings", pct: savings },
];
const amounts = (r: ReturnType<typeof splitIncome>) => r.parts.map((p) => p.amount);
const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;

test("₱10,000 at 50/30/20 gives ₱5,000 / ₱3,000 / ₱2,000", () => {
  const r = splitIncome(10000, parts(50, 30, 20));
  assert.deepEqual(amounts(r), [5000, 3000, 2000]);
  assert.equal(r.totalPct, 100);
  assert.equal(r.unassigned, 0);
});

test("amounts always add up exactly to the income (no centavo drift)", () => {
  for (const income of [100, 999.99, 1000.01, 33333.33, 25437.5, 0.03]) {
    for (const p of [parts(33.33, 33.33, 33.34), parts(50, 30, 20), parts(70, 20, 10), parts(1, 1, 98)]) {
      const r = splitIncome(income, p);
      assert.equal(sum(amounts(r)), income, `${income} @ ${p.map((x) => x.pct).join("/")}`);
      for (const a of amounts(r)) assert.ok(Math.abs(a * 100 - Math.round(a * 100)) < 1e-6, `centavo precision: ${a}`);
    }
  }
});

test("thirds of ₱100 split as 33.34 / 33.33 / 33.33", () => {
  const r = splitIncome(100, parts(33.333333, 33.333333, 33.333334));
  assert.equal(sum(amounts(r)), 100);
  assert.deepEqual([...amounts(r)].sort(), [33.33, 33.33, 33.34]);
});

test("under 100% leaves the rest unassigned", () => {
  const r = splitIncome(20000, parts(50, 30, 10));
  assert.deepEqual(amounts(r), [10000, 6000, 2000]);
  assert.equal(r.totalPct, 90);
  assert.equal(r.unassigned, 2000);
});

test("a 0% bucket gets ₱0", () => {
  const r = splitIncome(15000, parts(80, 0, 20));
  assert.deepEqual(amounts(r), [12000, 0, 3000]);
});

test("checkSplit rejects missing income, bad percentages and totals over 100%", () => {
  assert.deepEqual(checkSplit(10000, parts(50, 30, 20)), { ok: true });
  assert.equal(checkSplit(null, parts(50, 30, 20)).ok, false);
  assert.equal(checkSplit(0, parts(50, 30, 20)).ok, false);
  assert.equal(checkSplit(-5, parts(50, 30, 20)).ok, false);
  assert.equal(checkSplit(10000, parts(-10, 60, 50)).ok, false);
  assert.equal(checkSplit(10000, parts(Number.NaN, 30, 20)).ok, false);
  const over = checkSplit(10000, parts(60, 30, 20));
  assert.equal(over.ok, false);
  assert.match(over.ok ? "" : over.message, /110%.*10%/);
  assert.deepEqual(checkSplit(10000, parts(33.33, 33.33, 33.34)), { ok: true }, "float sums near 100 are accepted");
});

test("every preset adds up to 100%", () => {
  for (const p of SPLIT_PRESETS) assert.equal(p.needs + p.wants + p.savings, 100, p.label);
});
