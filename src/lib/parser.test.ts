import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuickEntry, type ParserContext } from "./parser.ts";
import { evaluateExpression } from "./calc.ts";

const ctx: ParserContext = {
  today: "2026-12-19",
  accounts: [
    { id: "cash", name: "Cash on Hand", institution: "Cash", account_type: "Cash", currency_code: "PHP" },
    { id: "bpi", name: "BPI Savings", institution: "BPI", account_type: "Bank", currency_code: "PHP" },
    { id: "gcash", name: "GCash", institution: "GCash", account_type: "E-Wallet", currency_code: "PHP" },
    { id: "maya", name: "Maya", institution: "Maya", account_type: "E-Wallet", currency_code: "PHP" },
    { id: "bdocc", name: "BDO Credit Card", institution: "BDO", account_type: "Credit Card", currency_code: "PHP" },
    { id: "wise", name: "Wise USD", institution: "Wise", account_type: "Bank", currency_code: "USD" },
  ],
  categories: [
    { id: "food", name: "Food & Dining", kind: "expense" },
    { id: "transpo", name: "Transportation", kind: "expense" },
    { id: "bills", name: "Bills & Utilities", kind: "expense" },
    { id: "ent", name: "Entertainment", kind: "expense" },
    { id: "salary", name: "Salary", kind: "income" },
    { id: "freelance", name: "Freelance", kind: "income" },
  ],
  subcategories: [
    { id: "grab", name: "Grab / Taxi", category_id: "transpo" },
    { id: "resto", name: "Restaurants", category_id: "food" },
    { id: "groceries", name: "Groceries", category_id: "food" },
    { id: "elec", name: "Electricity", category_id: "bills" },
    { id: "stream", name: "Streaming", category_id: "ent" },
  ],
};

test("Grab 320 GCash -> expense, transport, gcash", () => {
  const r = parseQuickEntry("Grab 320 GCash", ctx);
  assert.equal(r.tx_type, "Expense");
  assert.equal(r.amount, 320);
  assert.equal(r.currency_code, "PHP");
  assert.equal(r.account_id, "gcash");
  assert.equal(r.category_id, "transpo");
  assert.equal(r.subcategory_id, "grab");
  assert.equal(r.description, "Grab");
  assert.equal(r.tx_date, "2026-12-19");
  assert.equal(r.status, "Paid");
});

test("Salary 30k BPI -> income 30,000 into BPI", () => {
  const r = parseQuickEntry("Salary 30k BPI", ctx);
  assert.equal(r.tx_type, "Income");
  assert.equal(r.amount, 30000);
  assert.equal(r.account_id, "bpi");
  assert.equal(r.category_id, "salary");
  assert.equal(r.description, "Salary");
});

test("transfer between accounts", () => {
  const r = parseQuickEntry("transfer 2,000 bpi to gcash", ctx);
  assert.equal(r.tx_type, "Transfer");
  assert.equal(r.amount, 2000);
  assert.equal(r.account_id, "bpi");
  assert.equal(r.to_account_id, "gcash");
});

test("paying a credit card from a bank becomes Debt Payment", () => {
  const r = parseQuickEntry("5000 bpi to bdo card", ctx);
  assert.equal(r.tx_type, "Debt Payment");
  assert.equal(r.account_id, "bpi");
  assert.equal(r.to_account_id, "bdocc");
});

test("Tagalog date word and decimal amount", () => {
  const r = parseQuickEntry("jollibee 285.50 cash kahapon", ctx);
  assert.equal(r.amount, 285.5);
  assert.equal(r.account_id, "cash");
  assert.equal(r.subcategory_id, "resto");
  assert.equal(r.tx_date, "2026-12-18");
  assert.equal(r.description, "Jollibee");
});

test("USD amount with symbol", () => {
  const r = parseQuickEntry("$25 steam wise", ctx);
  assert.equal(r.amount, 25);
  assert.equal(r.currency_code, "USD");
  assert.equal(r.account_id, "wise");
});

test("account currency is used when no symbol given", () => {
  const r = parseQuickEntry("netflix 15.49 wise", ctx);
  assert.equal(r.currency_code, "USD");
  assert.equal(r.subcategory_id, "stream");
});

test("planned status and 1.5k shorthand", () => {
  const r = parseQuickEntry("meralco 1.5k bpi planned", ctx);
  assert.equal(r.amount, 1500);
  assert.equal(r.status, "Planned");
  assert.equal(r.subcategory_id, "elec");
});

test("lending (utang)", () => {
  const r = parseQuickEntry("lent 500 to Juan gcash", ctx);
  assert.equal(r.tx_type, "Lending");
  assert.equal(r.amount, 500);
  assert.equal(r.account_id, "gcash");
  assert.match(r.description, /Juan/);
});

test("pasted GCash-style SMS", () => {
  const r = parseQuickEntry(
    "You have sent PHP 1,250.00 to MERALCO via GCash on 12/05/2026. Ref No. 1234567890123",
    ctx,
  );
  assert.equal(r.amount, 1250);
  assert.equal(r.account_id, "gcash");
  assert.equal(r.description, "Meralco");
  assert.equal(r.tx_date, "2026-12-05");
  assert.equal(r.subcategory_id, "elec");
});

test("no amount is reported, not invented", () => {
  const r = parseQuickEntry("coffee gcash", ctx);
  assert.equal(r.amount, null);
  assert.ok(r.hints.includes("No amount found"));
});

test("calculator evaluates safely", () => {
  assert.equal(evaluateExpression("320+45*2"), 410);
  assert.equal(evaluateExpression("(1200-200)/4"), 250);
  assert.equal(evaluateExpression("1.5k + 250"), 1750);
  assert.equal(evaluateExpression("1,250.50"), 1250.5);
  assert.equal(evaluateExpression("2000*12%"), 240);
  assert.equal(evaluateExpression("-50+100"), 50);
  assert.equal(evaluateExpression("10/0"), null);
  assert.equal(evaluateExpression("alert(1)"), null);
  assert.equal(evaluateExpression("2++"), null);
});

test("evaluateExpression keeps the requested decimals (crypto quantities)", () => {
  assert.equal(evaluateExpression("0.00118"), 0); // default: 2 decimals (money)
  assert.equal(evaluateExpression("0.00118", 8), 0.00118);
  assert.equal(evaluateExpression("0.123456789", 8), 0.12345679);
  assert.equal(evaluateExpression("58.512345", 6), 58.512345);
  assert.equal(evaluateExpression("1,250.50", 8), 1250.5);
});

test("PH wallet and broker presets are recognised by name (PNB, DragonFi, GoTrade, COL, Coins.ph)", () => {
  const brokers: ParserContext = {
    ...ctx,
    accounts: [
      ...ctx.accounts,
      { id: "pnb", name: "PNB Savings", institution: "PNB", account_type: "Bank", currency_code: "PHP" },
      { id: "dragonfi", name: "DragonFi", institution: "DragonFi", account_type: "Investment", currency_code: "PHP" },
      { id: "gotrade", name: "GoTrade", institution: "GoTrade", account_type: "Investment", currency_code: "USD" },
      { id: "col", name: "COL Financial", institution: "COL Financial", account_type: "Investment", currency_code: "PHP" },
      { id: "coins", name: "Coins.ph", institution: "Coins.ph", account_type: "E-Wallet", currency_code: "PHP" },
    ],
  };
  assert.equal(parseQuickEntry("transfer 5000 pnb to dragon fi", brokers).to_account_id, "dragonfi");
  assert.equal(parseQuickEntry("transfer 5000 pnb to dragon fi", brokers).account_id, "pnb");
  const go = parseQuickEntry("fees 2 go trade", brokers);
  assert.equal(go.account_id, "gotrade");
  assert.equal(go.currency_code, "USD", "a USD broker's entries default to USD");
  assert.equal(parseQuickEntry("cash in 1000 col", brokers).to_account_id ?? parseQuickEntry("cash in 1000 col", brokers).account_id, "col");
  assert.equal(parseQuickEntry("load 100 coins.ph", brokers).account_id, "coins");
});
