import assert from "node:assert/strict";
import { test } from "node:test";
import { linkGoalsToWallets } from "./goal-wallets.ts";

const goal = (o: Partial<Parameters<typeof linkGoalsToWallets>[0][number]> & { id: string }) => ({
  account_id: null,
  status: "Active",
  target_amount: 100000,
  current_saved: 0,
  target_date: null,
  months_left: null,
  created_at: "2026-12-01",
  ...o,
});

test("a goal kept in a wallet shows the wallet's balance and recomputes progress", () => {
  const [g] = linkGoalsToWallets([goal({ id: "ef", account_id: "maya" })], new Map([["maya", 13058]]));
  assert.equal(g.linked, true);
  assert.equal(g.current_saved, 13058);
  assert.equal(g.remaining_amount, 86942);
  assert.equal(g.progress_pct, 13.1);
  assert.equal(g.status, "Active");
  assert.equal(g.required_monthly, null, "no target date: no monthly set-aside");
});

test("monthly set-aside and completion follow the wallet", () => {
  const [g] = linkGoalsToWallets(
    [goal({ id: "g", account_id: "w", target_amount: 12000, target_date: "2027-03-31", months_left: 4 })],
    new Map([["w", 4000]]),
  );
  assert.equal(g.required_monthly, 2000);
  const [done] = linkGoalsToWallets([goal({ id: "g", account_id: "w", target_amount: 12000 })], new Map([["w", 15000]]));
  assert.equal(done.status, "Completed");
  assert.equal(done.progress_pct, 100);
  assert.equal(done.current_saved, 15000);
  const [back] = linkGoalsToWallets([goal({ id: "g", account_id: "w", status: "Completed", target_amount: 12000 })], new Map([["w", 100]]));
  assert.equal(back.status, "Active", "spending from the wallet re-opens the goal");
});

test("goals sharing a wallet split it without double counting", () => {
  const goals = [
    goal({ id: "later", account_id: "w", target_amount: 50000, target_date: "2027-12-31" }),
    goal({ id: "first", account_id: "w", target_amount: 10000, target_date: "2027-01-31" }),
    goal({ id: "nodate", account_id: "w", target_amount: 5000 }),
  ];
  const out = Object.fromEntries(linkGoalsToWallets(goals, new Map([["w", 70000]])).map((g) => [g.id, g.current_saved]));
  assert.deepEqual(out, { first: 10000, later: 50000, nodate: 10000 });
  const short = Object.fromEntries(linkGoalsToWallets(goals, new Map([["w", 12000]])).map((g) => [g.id, g.current_saved]));
  assert.deepEqual(short, { first: 10000, later: 2000, nodate: 0 });
  assert.equal(Object.values(short).reduce((a, b) => a + b, 0), 12000);
});

test("unlinked, archived, unknown-wallet and overdrawn cases", () => {
  const out = linkGoalsToWallets(
    [
      goal({ id: "free", current_saved: 500 }),
      goal({ id: "arch", account_id: "w", status: "Archived", current_saved: 700 }),
      goal({ id: "gone", account_id: "deleted", current_saved: 900 }),
      goal({ id: "neg", account_id: "card" }),
    ],
    new Map([["w", 1000], ["card", -2500]]),
  );
  const by = Object.fromEntries(out.map((g) => [g.id, g]));
  assert.equal(by.free.linked, false);
  assert.equal(Number(by.free.current_saved), 500);
  assert.equal(by.arch.linked, false);
  assert.equal(Number(by.arch.current_saved), 700);
  assert.equal(by.gone.linked, false);
  assert.equal(by.neg.current_saved, 0, "a negative balance counts as nothing saved");
});
