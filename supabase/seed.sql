-- =============================================================================
-- SAMPLE DATA ONLY — for local testing / demos. Not real financial data.
--
-- How to use:
--   1. Sign up once in the app (this creates your profile, FX table, Cash wallet
--      and default categories via the signup trigger).
--   2. Set v_email below to that account's email (or leave it: the oldest user
--      is used as a fallback).
--   3. Run this file in Supabase Dashboard -> SQL Editor.
--
-- Every sample row is tagged "[SAMPLE]" in its notes (or in the name, for
-- tables without notes) so it is easy to spot and delete. The script refuses to
-- run twice for the same user.
-- =============================================================================

do $$
declare
  v_email text := 'you@example.com';  -- <-- change me
  v_user  uuid;

  m0 date := date_trunc('month', current_date)::date;                       -- this month
  m1 date := (date_trunc('month', current_date) - interval '1 month')::date; -- last month

  -- accounts
  a_cash uuid; a_bpi uuid; a_ub uuid; a_gcash uuid; a_maya uuid; a_card uuid; a_wise uuid;
  -- categories / subcategories
  c_food uuid; c_transpo uuid; c_bills uuid; c_housing uuid; c_shop uuid; c_ent uuid; c_family uuid;
  c_salary uuid; c_freelance uuid;
  s_groceries uuid; s_resto uuid; s_coffee uuid; s_grab uuid; s_elec uuid; s_net uuid; s_rent uuid;
  s_stream uuid; s_gadgets uuid;
  -- linked rows
  r_meralco uuid; r_pldt uuid; r_netflix uuid; r_iphone uuid; r_salary uuid; r_rent uuid;
  d_sss uuid; d_juan uuid;
  i_voo uuid;
begin
  select id into v_user from auth.users where email = v_email;
  if v_user is null then
    select id into v_user from auth.users order by created_at limit 1;
  end if;
  if v_user is null then
    -- Not an error: `supabase db reset` runs this file before anyone has signed up.
    raise notice 'No users found. Sign up in the app first, then re-run this seed.';
    return;
  end if;

  -- Make sure the signup bootstrap ran (idempotent).
  perform public.bootstrap_user(v_user, null);

  if exists (select 1 from public.accounts where user_id = v_user and name = 'BPI Savings [SAMPLE]') then
    raise notice 'Sample data already present for %, skipping.', v_user;
    return;
  end if;

  ---------------------------------------------------------------------------
  -- Accounts / wallets
  ---------------------------------------------------------------------------
  update public.accounts set opening_balance = 2500
    where user_id = v_user and name = 'Cash on Hand' and opening_balance = 0;
  select id into a_cash from public.accounts where user_id = v_user and name = 'Cash on Hand';

  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
    values (v_user, 'BPI Savings [SAMPLE]', 'Bank', 'BPI', 'PHP', 85000, 1) returning id into a_bpi;
  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
    values (v_user, 'UnionBank Payroll [SAMPLE]', 'Bank', 'UnionBank', 'PHP', 18000, 2) returning id into a_ub;
  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
    values (v_user, 'GCash [SAMPLE]', 'E-Wallet', 'GCash', 'PHP', 3500, 3) returning id into a_gcash;
  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
    values (v_user, 'Maya [SAMPLE]', 'E-Wallet', 'Maya', 'PHP', 4200, 4) returning id into a_maya;
  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance,
                               credit_limit, statement_day, due_day, billed_amount, sort_order)
    values (v_user, 'BDO Credit Card [SAMPLE]', 'Credit Card', 'BDO', 'PHP', -9800, 80000, 5, 25, 9800, 5)
    returning id into a_card;
  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
    values (v_user, 'Wise USD [SAMPLE]', 'Bank', 'Wise', 'USD', 650, 6) returning id into a_wise;

  ---------------------------------------------------------------------------
  -- Category lookups (created by the signup bootstrap)
  ---------------------------------------------------------------------------
  select id into c_food      from public.categories where user_id = v_user and kind = 'expense' and name = 'Food & Dining';
  select id into c_transpo   from public.categories where user_id = v_user and kind = 'expense' and name = 'Transportation';
  select id into c_bills     from public.categories where user_id = v_user and kind = 'expense' and name = 'Bills & Utilities';
  select id into c_housing   from public.categories where user_id = v_user and kind = 'expense' and name = 'Housing';
  select id into c_shop      from public.categories where user_id = v_user and kind = 'expense' and name = 'Shopping';
  select id into c_ent       from public.categories where user_id = v_user and kind = 'expense' and name = 'Entertainment';
  select id into c_family    from public.categories where user_id = v_user and kind = 'expense' and name = 'Family & Gifts';
  select id into c_salary    from public.categories where user_id = v_user and kind = 'income'  and name = 'Salary';
  select id into c_freelance from public.categories where user_id = v_user and kind = 'income'  and name = 'Freelance';

  select id into s_groceries from public.subcategories where category_id = c_food    and name = 'Groceries';
  select id into s_resto     from public.subcategories where category_id = c_food    and name = 'Restaurants';
  select id into s_coffee    from public.subcategories where category_id = c_food    and name = 'Coffee';
  select id into s_grab      from public.subcategories where category_id = c_transpo and name = 'Grab / Taxi';
  select id into s_elec      from public.subcategories where category_id = c_bills   and name = 'Electricity';
  select id into s_net       from public.subcategories where category_id = c_bills   and name = 'Internet';
  select id into s_rent      from public.subcategories where category_id = c_housing and name = 'Rent';
  select id into s_stream    from public.subcategories where category_id = c_ent     and name = 'Streaming';
  select id into s_gadgets   from public.subcategories where category_id = c_shop    and name = 'Gadgets';

  ---------------------------------------------------------------------------
  -- Cashflow: recurring bills, subscriptions, 0% installment, expected income
  ---------------------------------------------------------------------------
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id, subcategory_id,
                                      frequency, next_due_date, notes)
    values (v_user, 'Meralco', 'Bill', 3200, a_bpi, c_bills, s_elec, 'Monthly', m0 + 19, '[SAMPLE]')
    returning id into r_meralco;
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id, subcategory_id,
                                      frequency, next_due_date, notes)
    values (v_user, 'PLDT Fiber', 'Bill', 1699, a_bpi, c_bills, s_net, 'Monthly', m0 + 21, '[SAMPLE]')
    returning id into r_pldt;
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id, subcategory_id,
                                      frequency, next_due_date, notes)
    values (v_user, 'Netflix', 'Subscription', 549, a_card, c_ent, s_stream, 'Monthly', m0 + 9, '[SAMPLE]')
    returning id into r_netflix;
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id, subcategory_id,
                                      frequency, next_due_date, installments_total, installments_remaining, notes)
    values (v_user, 'iPhone 0% (12 mos)', 'Installment', 4999, a_card, c_shop, s_gadgets, 'Monthly', m0 + 24, 12, 9,
            '[SAMPLE] BDO 0% installment')
    returning id into r_iphone;
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id,
                                      frequency, next_due_date, notes)
    values (v_user, 'Salary (semi-monthly)', 'Income', 30000, a_ub, c_salary, 'Biweekly', m0 + 14, '[SAMPLE]')
    returning id into r_salary;
  insert into public.recurring_items (user_id, name, item_type, amount, account_id, category_id, subcategory_id,
                                      frequency, next_due_date, notes)
    values (v_user, 'Condo Rent', 'Bill', 15000, a_bpi, c_housing, s_rent, 'Monthly', m0 + 4, '[SAMPLE]')
    returning id into r_rent;

  ---------------------------------------------------------------------------
  -- Debts & receivables
  ---------------------------------------------------------------------------
  insert into public.debts_receivables (user_id, direction, counterparty, original_amount, repaid_amount,
                                        start_date, due_date, notes)
    values (v_user, 'Debt Owed', 'SSS Salary Loan', 40000, 12000, m1 - 180, m0 + 540, '[SAMPLE] 24-month loan')
    returning id into d_sss;
  insert into public.debts_receivables (user_id, direction, counterparty, original_amount, repaid_amount,
                                        start_date, due_date, notes)
    values (v_user, 'Receivable', 'Juan dela Cruz', 5000, 0, m1 + 10, m0 + 45, '[SAMPLE] Utang for tuition')
    returning id into d_juan;

  ---------------------------------------------------------------------------
  -- Investments (USD-priced)
  ---------------------------------------------------------------------------
  insert into public.investments (user_id, ticker, name, asset_type, account_id, quantity, avg_buy_price_usd,
                                  current_price_usd, fx_rate_usd_to_php, notes) values
    (v_user, 'AAPL', 'Apple Inc.',            'US Stock', a_wise, 5,     180.00,   232.50,   58.5, '[SAMPLE]'),
    (v_user, 'MSFT', 'Microsoft Corp.',       'US Stock', a_wise, 2,     380.00,   445.00,   58.5, '[SAMPLE]'),
    (v_user, 'BTC',  'Bitcoin',               'Crypto',   null,   0.015, 60000.00, 98000.00, 58.5, '[SAMPLE]'),
    (v_user, 'ETH',  'Ethereum',              'Crypto',   null,   0.4,   2800.00,  3600.00,  58.5, '[SAMPLE]');
  insert into public.investments (user_id, ticker, name, asset_type, account_id, quantity, avg_buy_price_usd,
                                  current_price_usd, fx_rate_usd_to_php, notes)
    values (v_user, 'VOO', 'Vanguard S&P 500 ETF', 'US Stock', a_wise, 3, 420.00, 540.00, 58.5, '[SAMPLE]')
    returning id into i_voo;

  ---------------------------------------------------------------------------
  -- Transactions: last month + this month
  ---------------------------------------------------------------------------
  insert into public.transactions (user_id, tx_date, tx_type, description, account_id, to_account_id, category_id,
                                   subcategory_id, amount, currency_code, fx_rate_used, status, notes,
                                   recurring_item_id, debt_id, investment_id) values
    -- last month
    (v_user, m1 + 14, 'Income',  'Salary',               a_ub,    null,   c_salary, null,        30000, 'PHP', 1, 'Paid', '[SAMPLE]', r_salary, null, null),
    (v_user, m1 + 27, 'Income',  'Salary',               a_ub,    null,   c_salary, null,        30000, 'PHP', 1, 'Paid', '[SAMPLE]', r_salary, null, null),
    (v_user, m1 + 4,  'Expense', 'Condo Rent',           a_bpi,   null,   c_housing, s_rent,     15000, 'PHP', 1, 'Paid', '[SAMPLE]', r_rent, null, null),
    (v_user, m1 + 19, 'Expense', 'Meralco',              a_bpi,   null,   c_bills,  s_elec,       2980, 'PHP', 1, 'Paid', '[SAMPLE]', r_meralco, null, null),
    (v_user, m1 + 21, 'Expense', 'PLDT Fiber',           a_bpi,   null,   c_bills,  s_net,        1699, 'PHP', 1, 'Paid', '[SAMPLE]', r_pldt, null, null),
    (v_user, m1 + 6,  'Expense', 'SM Supermarket',       a_card,  null,   c_food,   s_groceries,  4320, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m1 + 20, 'Expense', 'Puregold',             a_card,  null,   c_food,   s_groceries,  2750, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m1 + 11, 'Expense', 'Grab',                 a_gcash, null,   c_transpo, s_grab,       410, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m1 + 9,  'Expense', 'Netflix',              a_card,  null,   c_ent,    s_stream,      549, 'PHP', 1, 'Paid', '[SAMPLE]', r_netflix, null, null),
    (v_user, m1 + 15, 'Lending', 'Utang - Juan',         a_bpi,   null,   null,     null,         5000, 'PHP', 1, 'Paid', '[SAMPLE]', null, d_juan, null),
    (v_user, m1 + 28, 'Debt Payment', 'SSS loan amortization', a_ub, null, null,    null,         2000, 'PHP', 1, 'Paid', '[SAMPLE]', null, d_sss, null),
    -- this month
    (v_user, m0 + 0,  'Income',  'Freelance logo project', a_gcash, null, c_freelance, null,      8000, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 4,  'Expense', 'Condo Rent',           a_bpi,   null,   c_housing, s_rent,     15000, 'PHP', 1, 'Paid', '[SAMPLE]', r_rent, null, null),
    (v_user, m0 + 1,  'Expense', 'Grab',                 a_gcash, null,   c_transpo, s_grab,       320, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 2,  'Expense', 'Jollibee',             a_cash,  null,   c_food,   s_resto,       285, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 2,  'Expense', 'Starbucks',            a_gcash, null,   c_food,   s_coffee,      180, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 3,  'Expense', 'S&R groceries',        a_card,  null,   c_food,   s_groceries,  5250, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 5,  'Expense', 'Lazada - headphones',  a_maya,  null,   c_shop,   s_gadgets,    1890, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 6,  'Expense', 'Steam sale',           a_wise,  null,   c_ent,    null,           25, 'USD', 58.5, 'Paid', '[SAMPLE] USD purchase', null, null, null),
    (v_user, m0 + 7,  'Expense', 'Padala kay Nanay',     a_gcash, null,   c_family, null,         3000, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 1,  'Transfer', 'Cash-in GCash',       a_bpi,   a_gcash, null,    null,         2000, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 8,  'Debt Payment', 'BDO card payment', a_bpi,  a_card, null,     null,         9800, 'PHP', 1, 'Paid', '[SAMPLE]', null, null, null),
    (v_user, m0 + 8,  'Repayment', 'Partial from Juan',  a_gcash, null,   null,     null,         1500, 'PHP', 1, 'Paid', '[SAMPLE]', null, d_juan, null),
    (v_user, m0 + 3,  'Investment Buy', 'Bought VOO',    a_wise,  null,   null,     null,          180, 'USD', 58.5, 'Paid', '[SAMPLE]', null, null, i_voo),
    (v_user, m0 + 14, 'Income',  'Salary',               a_ub,    null,   c_salary, null,        30000, 'PHP', 1, 'Planned', '[SAMPLE] expected', r_salary, null, null),
    (v_user, m0 + 19, 'Expense', 'Meralco (estimate)',   a_bpi,   null,   c_bills,  s_elec,       3200, 'PHP', 1, 'Planned', '[SAMPLE]', r_meralco, null, null),
    (v_user, m0 + 6,  'Expense', 'Shopee order',         a_maya,  null,   c_shop,   null,          760, 'PHP', 1, 'Pending', '[SAMPLE] awaiting delivery', null, null, null);

  -- Keep the receivable consistent with the repayment logged above.
  update public.debts_receivables set repaid_amount = 1500 where id = d_juan;

  ---------------------------------------------------------------------------
  -- Budgets (this month + last month)
  ---------------------------------------------------------------------------
  insert into public.budgets (user_id, month, category_id, subcategory_id, limit_amount, notes) values
    (v_user, m0, c_food,    null,        9000,  '[SAMPLE]'),
    (v_user, m0, c_food,    s_groceries, 6000,  '[SAMPLE]'),
    (v_user, m0, c_transpo, null,        2500,  '[SAMPLE]'),
    (v_user, m0, c_bills,   null,        6000,  '[SAMPLE]'),
    (v_user, m0, c_housing, null,        15000, '[SAMPLE]'),
    (v_user, m0, c_shop,    null,        2000,  '[SAMPLE]'),
    (v_user, m0, c_ent,     null,        1500,  '[SAMPLE]'),
    (v_user, m0, c_family,  null,        3000,  '[SAMPLE]'),
    (v_user, m1, c_food,    null,        9000,  '[SAMPLE]'),
    (v_user, m1, c_transpo, null,        2500,  '[SAMPLE]'),
    (v_user, m1, c_bills,   null,        6000,  '[SAMPLE]'),
    (v_user, m1, c_housing, null,        15000, '[SAMPLE]');

  ---------------------------------------------------------------------------
  -- Savings goals
  ---------------------------------------------------------------------------
  insert into public.savings_goals (user_id, name, target_amount, current_saved, target_date, account_id, status, notes) values
    (v_user, 'Emergency Fund (6 months)', 180000, 62000, (m0 + interval '11 months')::date, a_bpi, 'Active',   '[SAMPLE]'),
    (v_user, 'Japan Trip',                 80000, 25000, (m0 + interval '6 months')::date,  a_bpi, 'Active',   '[SAMPLE]'),
    (v_user, 'New Laptop',                 65000, 65000, (m0 - interval '1 month')::date,   null,  'Active',   '[SAMPLE] auto-completes'),
    (v_user, 'Old Motorbike Fund',         50000, 12000, null,                               null,  'Archived', '[SAMPLE]');

  raise notice 'Sample data inserted for user %', v_user;
end;
$$;
