import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateExpression } from "./calc.ts";
import {
  applyBuy,
  blendCostRate,
  buildPresets,
  buyTotal,
  defaultAccountId,
  estimateBuyFees,
  guessAssetType,
  rankAccounts,
  rankAccountsFor,
  rankCategories,
  readSmartInput,
  type RecentTx,
} from "./quick-add.ts";

const tx = (over: Partial<RecentTx>): RecentTx => ({
  tx_type: "Expense",
  amount: 100,
  currency_code: "PHP",
  account_id: "gcash",
  to_account_id: null,
  category_id: "food",
  subcategory_id: null,
  description: "Jollibee",
  ...over,
});

const ACCOUNTS = [
  { id: "cash", is_archived: false, account_type: "Cash" },
  { id: "gcash", is_archived: false, account_type: "E-Wallet" },
  { id: "bpi", is_archived: false, account_type: "Bank" },
  { id: "dragonfi", is_archived: false, account_type: "Investment" },
  { id: "old", is_archived: true, account_type: "Bank" },
];

test("wallets: most used first, archived hidden, unused keep their order", () => {
  const recent = [tx({ account_id: "bpi" }), tx({ account_id: "gcash" }), tx({ account_id: "gcash" }), tx({ account_id: "old" })];
  assert.deepEqual(rankAccounts(ACCOUNTS, recent).map((a) => a.id), ["gcash", "bpi", "cash", "dragonfi"]);
  assert.deepEqual(rankAccounts(ACCOUNTS, []).map((a) => a.id), ["cash", "gcash", "bpi", "dragonfi"]);
});

test("recent use breaks ties", () => {
  const recent = [tx({ account_id: "bpi" }), tx({ account_id: "gcash" })];
  assert.equal(rankAccounts(ACCOUNTS, recent)[0].id, "bpi");
});

test("buy mode puts investment accounts first", () => {
  const recent = [tx({ account_id: "gcash" }), tx({ account_id: "gcash" })];
  assert.equal(rankAccountsFor(ACCOUNTS, recent, "Buy")[0].id, "dragonfi");
  assert.equal(rankAccountsFor(ACCOUNTS, recent, "Expense")[0].id, "gcash");
});

test("default wallet: last used if still active, else most used, else none", () => {
  const ranked = rankAccounts(ACCOUNTS, [tx({ account_id: "bpi" })]);
  assert.equal(defaultAccountId(ranked, "gcash"), "gcash");
  assert.equal(defaultAccountId(ranked, "old"), "bpi", "archived last-used is ignored");
  assert.equal(defaultAccountId(ranked, null), "bpi");
  assert.equal(defaultAccountId([], "gcash"), "");
});

test("categories ranked per kind", () => {
  const cats = [
    { id: "food", kind: "expense", is_archived: false },
    { id: "transpo", kind: "expense", is_archived: false },
    { id: "salary", kind: "income", is_archived: false },
    { id: "gone", kind: "expense", is_archived: true },
  ];
  const recent = [
    tx({ category_id: "transpo" }),
    tx({ category_id: "transpo" }),
    tx({ category_id: "food" }),
    tx({ tx_type: "Income", category_id: "salary" }),
  ];
  assert.deepEqual(rankCategories(cats, recent, "expense").map((c) => c.id), ["transpo", "food"]);
  assert.deepEqual(rankCategories(cats, recent, "income").map((c) => c.id), ["salary"]);
});

test("presets group repeat entries, use the latest amount, most frequent first", () => {
  const active = new Set(["gcash", "bpi", "cash"]);
  const recent = [
    tx({ description: "Grab", category_id: "transpo", amount: 320 }),
    tx({ description: "Jollibee", amount: 285 }),
    tx({ description: "grab ", category_id: "transpo", amount: 250 }),
    tx({ description: "Grab", category_id: "transpo", amount: 199 }),
    tx({ tx_type: "Transfer", description: null, category_id: null, account_id: "bpi", to_account_id: "gcash", amount: 2000 }),
  ];
  const presets = buildPresets(recent, active);
  assert.equal(presets[0].description, "Grab");
  assert.equal(presets[0].uses, 3);
  assert.equal(presets[0].amount, 320, "latest amount");
  assert.deepEqual(presets.map((p) => p.description ?? p.tx_type), ["Grab", "Jollibee", "Transfer"]);
});

test("presets skip archived wallets, unnamed entries and other types", () => {
  const active = new Set(["gcash"]);
  const presets = buildPresets(
    [
      tx({ account_id: "old" }),
      tx({ description: "", category_id: null }),
      tx({ tx_type: "Investment Buy", description: "Bought AREIT" }),
      tx({ tx_type: "Transfer", to_account_id: "old", description: null, category_id: null }),
    ],
    active,
  );
  assert.deepEqual(presets, []);
  assert.equal(buildPresets([tx({}), tx({ description: "x" }), tx({ description: "y" })], new Set(["gcash"]), 2).length, 2);
});

test("smart field: amount, shorthand, expression, phrase, invalid", () => {
  const read = (s: string) => readSmartInput(s, (x) => evaluateExpression(x));
  assert.deepEqual(read(""), { kind: "empty" });
  assert.deepEqual(read("320"), { kind: "amount", amount: 320 });
  assert.deepEqual(read("1.5k"), { kind: "amount", amount: 1500 });
  assert.deepEqual(read("320+45"), { kind: "amount", amount: 365 });
  assert.deepEqual(read("grab 320 gcash"), { kind: "phrase" });
  assert.deepEqual(read("kape"), { kind: "phrase" });
  assert.deepEqual(read("0"), { kind: "invalid" });
  assert.deepEqual(read("3++"), { kind: "invalid" });
});

test("PSE buy fee estimate: 0.25% (min ₱20) + VAT + PSE + SCCP; none for US/crypto", () => {
  // ₱33,000: commission 82.50 × 1.12 = 92.40, + 1.65 + 3.30 = 97.35
  assert.equal(estimateBuyFees(33000, "PH Stock"), 97.35);
  // small order hits the ₱20 minimum: 22.40 + 0.05 + 0.10
  assert.equal(estimateBuyFees(1000, "PH Stock"), 22.55);
  assert.equal(estimateBuyFees(500, "US Stock"), 0);
  assert.equal(estimateBuyFees(0, "PH Stock"), 0);
});

test("asset type guess: existing holding wins, else account currency", () => {
  const holdings = [{ ticker: "BTC", asset_type: "Crypto" }];
  assert.equal(guessAssetType("btc", holdings, "PHP"), "Crypto");
  assert.equal(guessAssetType("AREIT", holdings, "PHP"), "PH Stock");
  assert.equal(guessAssetType("VOO", holdings, "USD"), "US Stock");
  assert.equal(guessAssetType("AREIT", [], undefined), "PH Stock");
});

test("buy math: weighted average including fees", () => {
  assert.deepEqual(applyBuy(null, 100, 33, 22.55), { quantity: 100, avg: 33.2255 });
  // 100 @ 30 + 100 @ 34 + ₱20 fees = 6,420 / 200
  assert.deepEqual(applyBuy({ quantity: 100, avg: 30 }, 100, 34, 20), { quantity: 200, avg: 32.1 });
  assert.equal(buyTotal(100, 33, 22.55), 3322.55);
  assert.equal(buyTotal(0.1, 0.3, 0), 0.03);
});

test("cost rate blends by dollars, so peso cost stays exact", () => {
  // $1,000 bought at ₱55 + $1,000 more at ₱58 → ₱56.50 on $2,000
  assert.equal(blendCostRate({ quantity: 10, avg: 100, rate: 55 }, 10, 100, 0, 58), 56.5);
  const prev = { quantity: 3, avg: 120, rate: 56.1 };
  const r = blendCostRate(prev, 2, 130, 1.5, 58.4);
  const next = applyBuy(prev, 2, 130, 1.5);
  const paidPhp = 3 * 120 * 56.1 + (2 * 130 + 1.5) * 58.4;
  assert.ok(Math.abs(next.quantity * next.avg * r - paidPhp) < 0.01);
  assert.equal(blendCostRate(null, 1, 10, 0, 58), 58);
});
