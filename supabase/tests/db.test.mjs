// Database tests: applies every migration + the seed to an in-process Postgres
// (PGlite) with minimal stubs for Supabase's `auth` and `storage` schemas, then
// checks RLS isolation, computed views, RPCs and constraints.
//
//   npm run test:db
//
// The stubs mimic Supabase closely enough for policy/constraint logic; they are
// not a substitute for running the migrations on a real project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const U1 = "11111111-1111-1111-1111-111111111111";
const U2 = "22222222-2222-2222-2222-222222222222";

const db = new PGlite();

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema storage;
  grant usage on schema public, auth, storage to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant select, insert, update, delete on storage.objects to authenticated;
`);

for (const file of readdirSync(join(root, "migrations")).sort()) {
  await db.exec(readFileSync(join(root, "migrations", file), "utf8"));
}
await db.exec(`insert into auth.users (id, email, created_at) values
  ('${U1}', 'you@example.com', now() - interval '1 day'),
  ('${U2}', 'other@example.com', now());`);
const seed = readFileSync(join(root, "seed.sql"), "utf8");
await db.exec(seed);
await db.exec(seed); // second run must be a no-op

/** Runs a query as an authenticated user (or anon when user is null). */
async function as(user, sql, params) {
  if (user) await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  else await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}
const one = async (user, sql, params) => (await as(user, sql, params)).rows[0];
const num = (v) => Number(v);

test("seed is idempotent and scoped to one user", async () => {
  const r = await one(U1, "select count(*)::int as n from accounts where name like '%[SAMPLE]%'");
  assert.equal(r.n, 6);
  const other = await one(U2, "select count(*)::int as n from accounts");
  assert.equal(other.n, 1, "U2 only has its bootstrap Cash wallet");
});

test("signup bootstrap creates PHP base currency, Cash wallet and categories", async () => {
  const cur = await as(U2, "select code, fx_rate_to_php from config_currencies order by code");
  assert.deepEqual(cur.rows.map((r) => r.code), ["EUR", "JPY", "PHP", "SGD", "USD"]);
  assert.equal(num(cur.rows.find((r) => r.code === "PHP").fx_rate_to_php), 1);
  const cats = await one(U2, "select count(*)::int as n from categories");
  assert.ok(cats.n >= 15);
});

test("account balances include transfers, card payments and FX", async () => {
  const rows = (await as(U1, "select name, balance, balance_php, utilization_pct from account_balances")).rows;
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(num(by["Wise USD [SAMPLE]"].balance), 445); // 650 - 25 - 180 USD
  assert.equal(num(by["Wise USD [SAMPLE]"].balance_php), 26032.5);
  assert.equal(num(by["BDO Credit Card [SAMPLE]"].balance), -12869);
  assert.equal(num(by["BDO Credit Card [SAMPLE]"].utilization_pct), 16.1);
});

test("budget status: actual from Paid expenses, thresholds at 80% / 100%", async () => {
  const rows = (
    await as(U1, "select category_name, subcategory_name, actual_spent, status from budget_status where month = date_trunc('month', current_date)::date")
  ).rows;
  const groceries = rows.find((r) => r.subcategory_name === "Groceries");
  assert.equal(num(groceries.actual_spent), 5250);
  assert.equal(groceries.status, "Near Limit");
  const transpo = rows.find((r) => r.category_name === "Transportation");
  assert.equal(transpo.status, "On Track");
});

test("savings goals: auto-complete and monthly set-aside", async () => {
  const laptop = await one(U1, "select status, required_monthly from savings_goal_progress where name = 'New Laptop'");
  assert.equal(laptop.status, "Completed");
  const trip = await one(U1, "select remaining_amount, months_left, required_monthly from savings_goal_progress where name = 'Japan Trip'");
  assert.equal(num(trip.required_monthly), Math.round((num(trip.remaining_amount) / trip.months_left) * 100) / 100);
});

test("investments: allocation sums to 100%", async () => {
  const r = await one(U1, "select round(sum(allocation_pct)) as total from investment_holdings");
  assert.equal(num(r.total), 100);
});

test("mark_recurring_paid logs a linked transaction and counts down installments", async () => {
  const item = await one(U1, "select id, installments_remaining from recurring_items where name like 'iPhone%'");
  const tx = await one(U1, "select public.mark_recurring_paid($1, null, null, true) as id", [item.id]);
  assert.ok(tx.id);
  const after = await one(U1, "select installments_remaining, status from recurring_items where id = $1", [item.id]);
  assert.equal(after.installments_remaining, item.installments_remaining - 1);
  const linked = await one(U1, "select recurring_item_id, status from transactions where id = $1", [tx.id]);
  assert.equal(linked.recurring_item_id, item.id);
  assert.equal(linked.status, "Paid");
});

test("postpone_recurring sets status and date", async () => {
  await as(U1, "select public.postpone_recurring(id, current_date + 30) from recurring_items where name = 'Netflix'");
  const r = await one(U1, "select status from recurring_items where name = 'Netflix'");
  assert.equal(r.status, "Postponed");
});

test("log_debt_repayment settles debts and rejects over-payment", async () => {
  const debt = await one(U1, "select id, remaining_balance from debts_receivables where counterparty = 'SSS Salary Loan'");
  const acct = await one(U1, "select id from accounts where name like 'UnionBank%'");
  await as(U1, "select public.log_debt_repayment($1, $2, $3)", [debt.id, num(debt.remaining_balance), acct.id]);
  const after = await one(U1, "select status, remaining_balance from debts_receivables where id = $1", [debt.id]);
  assert.equal(after.status, "Settled");
  await assert.rejects(as(U1, "select public.log_debt_repayment($1, 1, null)", [debt.id]), /exceeds remaining/);
});

test("editing or deleting a linked repayment keeps the debt in step with the wallet", async () => {
  const acct = await one(U2, "select id from accounts where name = 'Cash on Hand'");
  const debt = await one(
    U2,
    "insert into debts_receivables (direction, counterparty, original_amount, currency_code) values ('Debt Owed', 'Audit Lender', 1000, 'PHP') returning id",
  );
  const tx = await one(U2, "select public.log_debt_repayment($1, 300, $2) as id", [debt.id, acct.id]);
  const repaid = async () => num((await one(U2, "select repaid_amount from debts_receivables where id = $1", [debt.id])).repaid_amount);
  assert.equal(await repaid(), 300);

  await as(U2, "update transactions set amount = 450 where id = $1", [tx.id]);
  assert.equal(await repaid(), 450, "editing the amount moves repaid_amount by the difference");

  await as(U2, "update transactions set notes = 'just a note' where id = $1", [tx.id]);
  assert.equal(await repaid(), 450, "unrelated edits do not touch the debt");

  await as(U2, "update transactions set status = 'Planned' where id = $1", [tx.id]);
  assert.equal(await repaid(), 0, "a repayment that is no longer Paid stops counting");
  await as(U2, "update transactions set status = 'Paid' where id = $1", [tx.id]);
  assert.equal(await repaid(), 450);

  await assert.rejects(as(U2, "update transactions set amount = 5000 where id = $1", [tx.id]), /repaid_not_above_original/);
  await assert.rejects(as(U2, "update transactions set currency_code = 'USD', fx_rate_used = 58.5 where id = $1", [tx.id]), /debt's currency/);

  await as(U2, "delete from transactions where id = $1", [tx.id]);
  assert.equal(await repaid(), 0, "deleting the repayment restores the debt");
  const d = await one(U2, "select status, remaining_balance from debts_receivables where id = $1", [debt.id]);
  assert.deepEqual([d.status, num(d.remaining_balance)], ["Open", 1000]);
});

test("mark_recurring_paid rejects a duplicate payment for the same due date", async () => {
  const acct = await one(U2, "select id from accounts where name = 'Cash on Hand'");
  const item = await one(
    U2,
    "insert into recurring_items (name, item_type, amount, currency_code, frequency, next_due_date, account_id) values ('Audit Bill', 'Bill', 500, 'PHP', 'Monthly', '2026-12-25', $1) returning id",
    [acct.id],
  );
  const count = async () => (await one(U2, "select count(*)::int as n from transactions where recurring_item_id = $1", [item.id])).n;
  await as(U2, "select public.mark_recurring_paid($1, '2026-12-20', $2, true, '2026-12-25')", [item.id, acct.id]);
  assert.equal(await count(), 1);
  await assert.rejects(
    as(U2, "select public.mark_recurring_paid($1, '2026-12-20', $2, true, '2026-12-25')", [item.id, acct.id]),
    /already marked paid/,
  );
  assert.equal(await count(), 1, "the second click created no transaction");
  const next = await one(U2, "select next_due_date::text as d from recurring_items where id = $1", [item.id]);
  assert.equal(next.d, "2027-01-25", "due date advanced exactly once");

  await as(U2, "update recurring_items set frequency = 'Once', status = 'Paid' where id = $1", [item.id]);
  await assert.rejects(as(U2, "select public.mark_recurring_paid($1, null, $2, true)", [item.id, acct.id]), /already marked paid/);
});

test("RLS: users cannot read or write each other's rows", async () => {
  const u1acct = (await one(U1, "select id from accounts limit 1")).id;
  const seen = await one(U2, `select count(*) filter (where user_id <> '${U2}')::int as foreign_rows,
                                    (select count(*)::int from transactions where user_id = '${U1}') as u1_rows
                             from transactions`);
  assert.deepEqual(seen, { foreign_rows: 0, u1_rows: 0 }, "U2 sees only its own transactions");
  assert.equal((await as(U2, "update accounts set name = 'x' where id = $1", [u1acct])).affectedRows, 0);
  assert.equal((await as(U2, "delete from accounts where id = $1", [u1acct])).affectedRows, 0);
  await assert.rejects(
    as(U2, `insert into transactions (user_id, tx_type, account_id, amount) values ('${U1}', 'Expense', $1, 10)`, [u1acct]),
    /row-level security/,
  );
  // Composite FKs stop pointing at someone else's account even with your own user_id.
  await assert.rejects(as(U2, "insert into transactions (tx_type, account_id, amount) values ('Expense', $1, 10)", [u1acct]), /foreign key/);
});

test("RLS: anon has no access", async () => {
  await assert.rejects(as(null, "select * from transactions"), /permission denied/);
  await assert.rejects(as(null, "select * from account_balances"), /permission denied/);
});

test("privileged helpers are not callable by clients", async () => {
  await assert.rejects(as(U2, `select public.bootstrap_user('${U1}')`), /permission denied/);
});

test("constraints: PHP locked at 1.00, transfers need a destination, subcategory must match", async () => {
  await as(U1, "update config_currencies set fx_rate_to_php = 2 where code = 'PHP'");
  assert.equal(num((await one(U1, "select fx_rate_to_php from config_currencies where code = 'PHP'")).fx_rate_to_php), 1);
  assert.equal((await as(U1, "delete from config_currencies where code = 'PHP'")).affectedRows, 0);

  const acct = (await one(U1, "select id from accounts limit 1")).id;
  await assert.rejects(as(U1, "insert into transactions (tx_type, account_id, amount) values ('Transfer', $1, 10)", [acct]), /transfer_needs_destination/);

  const food = (await one(U1, "select id from categories where name = 'Food & Dining'")).id;
  const healthSub = (await one(U1, "select s.id from subcategories s join categories c on c.id = s.category_id where c.name = 'Health' limit 1")).id;
  await assert.rejects(
    as(U1, "insert into transactions (tx_type, account_id, amount, category_id, subcategory_id) values ('Expense', $1, 10, $2, $3)", [acct, food, healthSub]),
    /does not belong/,
  );
});

test("storage: receipts only inside the user's own folder", async () => {
  await assert.rejects(as(U1, `insert into storage.objects (bucket_id, name) values ('receipts', '${U2}/r.png')`), /row-level security/);
  await as(U1, `insert into storage.objects (bucket_id, name) values ('receipts', '${U1}/r.png')`);
  const acct = (await one(U1, "select id from accounts limit 1")).id;
  await assert.rejects(
    as(U1, `insert into transactions (tx_type, account_id, amount, receipt_url) values ('Expense', $1, 10, '${U2}/x.png')`, [acct]),
    /receipt_path_is_owned/,
  );
});

test("deleting the auth user cascades to all owned rows", async () => {
  await db.exec(`delete from auth.users where id = '${U1}'`);
  const r = await db.query(`select (select count(*) from transactions where user_id = '${U1}')::int as t,
                                   (select count(*) from accounts where user_id = '${U1}')::int as a`);
  assert.deepEqual(r.rows[0], { t: 0, a: 0 });
});

test("PSE quotes: signed-in users can read, nobody can write; anon has no access", async () => {
  await db.exec(`insert into public."market_quotes_PSEI" (symbol, quote_date, close_value, currency, source_note)
    values ('AREIT', '2026-12-19', 32.1, 'PHP', 'test'), ('AREIT', '2026-12-20', 32.5, 'PHP', 'test')`);
  const latest = await one(U1, `select close_value from "market_quotes_PSEI" where symbol = 'AREIT' order by quote_date desc limit 1`);
  assert.equal(num(latest.close_value), 32.5);
  await assert.rejects(as(U1, `insert into "market_quotes_PSEI" (symbol, quote_date, close_value) values ('X', current_date, 1)`), /permission denied/);
  await assert.rejects(as(U1, `update "market_quotes_PSEI" set close_value = 1`), /permission denied/);
  await assert.rejects(as(U1, `delete from "market_quotes_PSEI"`), /permission denied/);
  await assert.rejects(as(null, `select * from "market_quotes_PSEI"`), /permission denied/);
});

test("PH Stock holdings are valued in pesos (rate pinned to 1) and stay out of USD totals", async () => {
  await assert.rejects(
    as(U2, `insert into investments (ticker, asset_type, quantity, avg_buy_price_usd, current_price_usd, fx_rate_usd_to_php)
      values ('AREIT', 'PH Stock', 100, 30, 32.5, 58.5)`),
    /investments_ph_stock_in_php/,
  );
  await as(U2, `insert into investments (ticker, asset_type, quantity, avg_buy_price_usd, current_price_usd, fx_rate_usd_to_php)
    values ('AREIT', 'PH Stock', 100, 30, 32.5, 1), ('BTC', 'Crypto', 0.00118, 50000, 47000, 58.5)`);
  const rows = (await as(U2, "select ticker, quote_currency, cost_basis_php, market_value_php, gain_loss_php, gain_loss_pct, market_value_usd, allocation_pct from investment_holdings order by ticker")).rows;
  const ar = rows.find((r) => r.ticker === "AREIT");
  const btc = rows.find((r) => r.ticker === "BTC");
  assert.equal(ar.quote_currency, "PHP");
  assert.equal(num(ar.cost_basis_php), 3000);
  assert.equal(num(ar.market_value_php), 3250);
  assert.equal(num(ar.gain_loss_php), 250);
  assert.equal(num(ar.gain_loss_pct), 8.33);
  assert.equal(ar.market_value_usd, null);
  assert.equal(btc.quote_currency, "USD");
  assert.equal(num(btc.market_value_php), 3244.41); // 0.00118 × 47,000 × 58.5
  assert.equal(num(btc.market_value_usd), 55.46);
  const alloc = rows.reduce((s, r) => s + num(r.allocation_pct), 0);
  assert.ok(Math.abs(alloc - 100) <= 0.02, `allocation sums to ${alloc}`);
  await as(U2, "delete from investments where ticker in ('AREIT', 'BTC')");
});

test("unified valuation: USD holdings use today's USD rate, gain splits into price + FX", async () => {
  // Bought 10 @ $100 when USD was ₱55 (cost ₱55,000). Now $110 and USD at ₱58.50 (seeded).
  await as(U2, `insert into investments (ticker, asset_type, quantity, avg_buy_price_usd, current_price_usd, fx_rate_usd_to_php)
    values ('VOO', 'US Stock', 10, 100, 110, 55)`);
  let h = await one(U2, "select * from investment_holdings where ticker = 'VOO'");
  assert.equal(num(h.cost_basis_php), 55000, "cost stays at the rate when bought");
  assert.equal(num(h.market_value_php), 64350, "10 × $110 × ₱58.50");
  assert.equal(num(h.fx_rate_current), 58.5);
  assert.ok(h.fx_rate_as_of, "the rate carries an as-of time");
  assert.equal(num(h.price_gain_php), 5850, "10 × $10 × ₱58.50");
  assert.equal(num(h.fx_gain_php), 3500, "the peso's move: 10 × $100 × ₱3.50");
  assert.equal(num(h.price_gain_php) + num(h.fx_gain_php), num(h.gain_loss_php));

  // Changing the USD rate in Settings re-values it immediately, no button needed.
  await as(U2, "update config_currencies set fx_rate_to_php = 60 where code = 'USD'");
  h = await one(U2, "select market_value_php, fx_gain_php from investment_holdings where ticker = 'VOO'");
  assert.equal(num(h.market_value_php), 66000);
  assert.equal(num(h.fx_gain_php), 5000);

  // PH stocks are untouched by the USD rate.
  await as(U2, `insert into investments (ticker, asset_type, quantity, avg_buy_price_usd, current_price_usd, fx_rate_usd_to_php)
    values ('AREIT', 'PH Stock', 100, 30, 33, 1)`);
  const ph = await one(U2, "select market_value_php, fx_gain_php, fx_rate_current, fx_rate_as_of from investment_holdings where ticker = 'AREIT'");
  assert.equal(num(ph.market_value_php), 3300);
  assert.equal(num(ph.fx_gain_php), 0);
  assert.equal(num(ph.fx_rate_current), 1);
  assert.equal(ph.fx_rate_as_of, null);

  await as(U2, "update config_currencies set fx_rate_to_php = 58.5 where code = 'USD'");
  await as(U2, "delete from investments where ticker in ('VOO', 'AREIT')");
});

test("FX rates are stamped: manual edits get now() + 'manual'; API updates keep their own time", async () => {
  await db.exec("update config_currencies set rate_as_of = '2026-01-01T00:00:00Z' where code = 'EUR'");
  await as(U2, "update config_currencies set fx_rate_to_php = 64 where code = 'EUR'");
  let c = await one(U2, "select rate_as_of, rate_source from config_currencies where code = 'EUR'");
  assert.equal(c.rate_source, "manual");
  assert.ok(new Date(c.rate_as_of).getTime() > Date.parse("2026-06-01"), "manual edit is stamped now");

  await as(U2, "update config_currencies set fx_rate_to_php = 64.5, rate_as_of = '2026-12-22T00:00:01Z', rate_source = 'api' where code = 'EUR'");
  c = await one(U2, "select rate_as_of, rate_source from config_currencies where code = 'EUR'");
  assert.equal(c.rate_source, "api");
  assert.equal(new Date(c.rate_as_of).toISOString(), "2026-12-22T00:00:01.000Z");

  // Renaming a currency isn't a rate change: the stamp stays.
  await as(U2, "update config_currencies set name = 'Euro (EU)' where code = 'EUR'");
  assert.equal((await one(U2, "select rate_source from config_currencies where code = 'EUR'")).rate_source, "api");
  await assert.rejects(as(U2, "update config_currencies set rate_source = 'guess' where code = 'EUR'"), /rate_source_check/);
});

test("budget groups: Needs/Wants/Savings budgets add up their categories", async () => {
  const groups = Object.fromEntries(
    (await as(U2, "select name, budget_group from categories where kind = 'expense'")).rows.map((r) => [r.name, r.budget_group]),
  );
  assert.equal(groups["Food & Dining"], "Needs");
  assert.equal(groups["Shopping"], "Wants");
  assert.equal((await one(U2, "select count(*)::int as n from categories where kind = 'income' and budget_group is not null")).n, 0);
  // New categories get a group too.
  await as(U2, "insert into categories (name, kind) values ('Emergency Fund', 'expense')");
  assert.equal((await one(U2, "select budget_group from categories where name = 'Emergency Fund'")).budget_group, "Savings");

  const acct = (await one(U2, "select id from accounts order by created_at limit 1")).id;
  const cat = async (n) => (await one(U2, "select id from categories where name = $1", [n])).id;
  const [food, housing, shopping, fund] = [await cat("Food & Dining"), await cat("Housing"), await cat("Shopping"), await cat("Emergency Fund")];
  const m = "date_trunc('month', current_date)::date";
  for (const [c, amt, type, status] of [
    [food, 3000, "Expense", "Paid"],
    [housing, 8000, "Expense", "Paid"],
    [housing, 9999, "Expense", "Planned"], // not paid: ignored
    [shopping, 2500, "Expense", "Paid"],
    [fund, 1000, "Expense", "Paid"],
    [null, 4000, "Investment Buy", "Paid"],
  ]) {
    await as(U2, `insert into transactions (tx_type, status, account_id, amount, category_id, tx_date) values ($1, $2, $3, $4, $5, ${m})`, [type, status, acct, amt, c]);
  }
  await as(U2, `insert into budgets (month, budget_group, limit_amount) values (${m}, 'Needs', 10000), (${m}, 'Wants', 2000), (${m}, 'Savings', 3000)`);
  // A category budget's group follows its category, whatever the client sent.
  await as(U2, `insert into budgets (month, budget_group, category_id, limit_amount) values (${m}, 'Wants', $1, 5000)`, [food]);

  const rows = Object.fromEntries((await as(U2, `select category_name, budget_group, actual_spent, status from budget_status where month = ${m}`)).rows.map((r) => [r.category_name, r]));
  assert.equal(num(rows.Needs.actual_spent), 11000);
  assert.equal(rows.Needs.status, "Over Budget");
  assert.equal(num(rows.Wants.actual_spent), 2500);
  assert.equal(num(rows.Savings.actual_spent), 5000, "Savings categories + investment buys");
  assert.equal(rows.Savings.status, "On Track", "saving more than planned is never over budget");
  assert.equal(rows["Food & Dining"].budget_group, "Needs");
  assert.equal(num(rows["Food & Dining"].actual_spent), 3000);

  // One group budget per month; moving a category moves its budget.
  await assert.rejects(as(U2, `insert into budgets (month, budget_group, limit_amount) values (${m}, 'Needs', 1)`), /budgets_unique_scope/);
  await as(U2, "update categories set budget_group = 'Wants' where id = $1", [food]);
  assert.equal((await one(U2, "select budget_group from budgets where category_id = $1", [food])).budget_group, "Wants");
  assert.equal(num((await one(U2, `select actual_spent from budget_status where month = ${m} and category_id is null and budget_group = 'Wants'`)).actual_spent), 5500);
  await assert.rejects(as(U2, `insert into budgets (month, budget_group, limit_amount) values (${m}, 'Fun', 1)`), /budget_group_check/);

  await as(U2, "update categories set budget_group = 'Needs' where id = $1", [food]);
  await as(U2, `delete from budgets where month = ${m}`);
  await as(U2, `delete from transactions where tx_date = ${m} and account_id = $1 and amount in (3000, 8000, 9999, 2500, 1000, 4000)`, [acct]);
  await as(U2, "delete from categories where name = 'Emergency Fund'");
});

test("rate limits: counted per user and bucket, blocked after the max, counters hidden from clients", async () => {
  const U1 = "33333333-3333-3333-3333-333333333333"; // fresh users (earlier tests delete some)
  const U2 = "44444444-4444-4444-4444-444444444444";
  await db.exec(`insert into auth.users (id, email) values ('${U1}', 'rl1@example.com'), ('${U2}', 'rl2@example.com')`);
  const take = async (user, bucket) => (await one(user, "select public.take_rate_limit($1, 3, 600) as wait", [bucket])).wait;
  assert.deepEqual([await take(U1, "t"), await take(U1, "t"), await take(U1, "t")], [0, 0, 0]);
  const wait = await take(U1, "t");
  assert.ok(wait > 0 && wait <= 600, `4th hit waits, got ${wait}`);
  assert.equal(await take(U1, "other"), 0, "buckets are separate");
  assert.equal(await take(U2, "t"), 0, "users are separate");

  // An expired window starts over.
  await db.exec(`update rate_limits set window_start = now() - interval '11 minutes' where user_id = '${U1}' and bucket = 't'`);
  assert.equal(await take(U1, "t"), 0);

  await assert.rejects(as(U1, "select * from rate_limits"), /permission denied/);
  await assert.rejects(as(U1, "delete from rate_limits"), /permission denied/);
  await assert.rejects(as(null, "select public.take_rate_limit('t', 3, 600)"), /permission denied/);
  await assert.rejects(as(U1, "select public.take_rate_limit('t', 0, 600)"), /Invalid rate limit/);
});

test("recurring schedules: 15th & 30th salary, paid early on weekends/holidays, stops at the end date", async () => {
  // SQL calendar helpers agree with src/lib/schedule.ts (same cases as schedule.test.ts).
  const h = await one(U2, `select
    public.easter_sunday(2027) as easter,
    public.is_ph_holiday('2027-08-30') as heroes, public.is_ph_holiday('2027-08-23') as not_heroes,
    public.working_day_on_or_before('2027-01-30') as sat, public.working_day_on_or_before('2027-03-28') as holy_week,
    public.working_day_on_or_before('2027-12-30') as rizal,
    public.next_schedule_date('2027-02-15', 'Days of month', '{15,30}') as feb_end,
    public.next_schedule_date('2027-12-30', 'Days of month', '{30,15}') as new_year,
    public.next_schedule_date('2027-01-31', 'Monthly', null) as monthly`);
  const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
  assert.equal(iso(h.easter), "2027-03-28");
  assert.equal(h.heroes, true);
  assert.equal(h.not_heroes, false);
  assert.equal(iso(h.sat), "2027-01-29");
  assert.equal(iso(h.holy_week), "2027-03-24");
  assert.equal(iso(h.rizal), "2027-12-29");
  assert.equal(iso(h.feb_end), "2027-02-28");
  assert.equal(iso(h.new_year), "2028-01-15");
  assert.equal(iso(h.monthly), "2027-02-28");

  const acct = (await one(U2, "select id from accounts limit 1")).id;
  const item = await one(
    U2,
    `insert into recurring_items (name, item_type, amount, account_id, frequency, days_of_month, pay_early, end_date, nominal_due_date, next_due_date)
     values ('Salary', 'Income', 11500, $1, 'Days of month', '{15,30}', true, '2027-02-20', '2027-01-15', '2027-01-15') returning id`,
    [acct],
  );
  const step = async () => {
    await as(U2, "select public.mark_recurring_paid($1, null, null, false)", [item.id]);
    const r = await one(U2, "select status, next_due_date, nominal_due_date from recurring_items where id = $1", [item.id]);
    return [r.status, iso(r.next_due_date), iso(r.nominal_due_date)];
  };
  assert.deepEqual(await step(), ["Upcoming", "2027-01-29", "2027-01-30"], "Sat Jan 30 is paid Fri Jan 29");
  assert.deepEqual(await step(), ["Upcoming", "2027-02-15", "2027-02-15"], "the early payday doesn't shift the next one");
  assert.deepEqual(await step(), ["Paid", "2027-02-15", "2027-02-15"], "Feb 28 is after the end date: finished");

  await assert.rejects(
    as(U2, "insert into recurring_items (name, item_type, amount, frequency, next_due_date) values ('x', 'Bill', 1, 'Days of month', '2027-01-01')"),
    /recurring_days_of_month_valid/,
  );
  await as(U2, "delete from recurring_items where id = $1", [item.id]);
});

test("year snapshots: one per user and year, private to the owner", async () => {
  await as(U2, `insert into year_snapshots (year, data) values (2026, '{"netWorth": 1000}')`);
  await assert.rejects(as(U2, `insert into year_snapshots (year, data) values (2026, '{}')`), /year_snapshots_user_id_year_key/);
  await as(U2, `insert into year_snapshots (year, data) values (2026, '{"netWorth": 2000}')
                on conflict (user_id, year) do update set data = excluded.data, saved_at = now()`);
  assert.equal((await one(U2, "select data->>'netWorth' as nw from year_snapshots where year = 2026")).nw, "2000");
  const other = "55555555-5555-5555-5555-555555555555";
  await db.exec(`insert into auth.users (id, email) values ('${other}', 'snap@example.com')`);
  assert.equal((await one(other, "select count(*)::int as n from year_snapshots")).n, 0, "RLS hides other users' snapshots");
  await assert.rejects(as(other, `insert into year_snapshots (user_id, year, data) values ('${U2}', 2025, '{}')`), /row-level security/);
  await assert.rejects(as(U2, `insert into year_snapshots (year, data) values (1999, '{}')`), /year_snapshots_year_check/);
  await assert.rejects(as(null, "select * from year_snapshots"), /permission denied/);
  await as(U2, "delete from year_snapshots");
});
