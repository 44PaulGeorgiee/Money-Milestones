-- =============================================================================
-- Computed views, atomic RPCs, and new-user bootstrap.
-- Views use security_invoker so the caller's RLS applies to every base table.
-- RPCs are SECURITY INVOKER (RLS applies) except the bootstrap helpers, which
-- only ever act on auth.uid() or are callable only from the signup trigger.
-- =============================================================================

-- Let inserts omit user_id: it defaults to the caller. RLS still checks it.
do $$
declare
  t text;
begin
  foreach t in array array[
    'config_currencies', 'accounts', 'categories', 'subcategories', 'transactions',
    'budgets', 'recurring_items', 'savings_goals', 'debts_receivables', 'investments'
  ]
  loop
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
  end loop;
end;
$$;

-- "Today" in the user's timezone (defaults to Manila).
create or replace function public.local_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select p.timezone from public.profiles p where p.id = auth.uid()),
    'Asia/Manila'))::date;
$$;

-- -----------------------------------------------------------------------------
-- account_balances: opening balance + Paid movements, in the account's currency
-- and in PHP. Cross-currency movements convert through amount_php.
-- -----------------------------------------------------------------------------
create or replace view public.account_balances
with (security_invoker = true) as
with movements as (
  -- source side
  select
    t.account_id,
    t.currency_code,
    case when t.tx_type in ('Income', 'Repayment', 'Investment Sell') then t.amount else -t.amount end as signed_amount,
    case when t.tx_type in ('Income', 'Repayment', 'Investment Sell') then t.amount_php else -t.amount_php end as signed_php
  from public.transactions t
  where t.status = 'Paid' and t.account_id is not null
  union all
  -- destination side (transfers, credit-card / loan payments into an account)
  select
    t.to_account_id,
    t.currency_code,
    t.amount,
    t.amount_php
  from public.transactions t
  where t.status = 'Paid'
    and t.to_account_id is not null
    and t.tx_type in ('Transfer', 'Debt Payment')
),
totals as (
  select
    a.id as account_id,
    coalesce(sum(
      case
        when m.currency_code = a.currency_code then m.signed_amount
        else round(m.signed_php / c.fx_rate_to_php, 2)
      end
    ), 0) as movement_total
  from public.accounts a
  join public.config_currencies c on c.user_id = a.user_id and c.code = a.currency_code
  left join movements m on m.account_id = a.id
  group by a.id
)
select
  a.id,
  a.user_id,
  a.name,
  a.account_type,
  a.institution,
  a.currency_code,
  a.opening_balance,
  a.credit_limit,
  a.statement_day,
  a.due_day,
  a.billed_amount,
  a.color,
  a.sort_order,
  a.is_archived,
  c.fx_rate_to_php,
  (a.opening_balance + t.movement_total)::numeric(14, 2) as balance,
  round((a.opening_balance + t.movement_total) * c.fx_rate_to_php, 2)::numeric(14, 2) as balance_php,
  case
    when a.account_type = 'Credit Card' and coalesce(a.credit_limit, 0) > 0
      then round(greatest(-(a.opening_balance + t.movement_total), 0) / a.credit_limit * 100, 1)
  end as utilization_pct,
  case
    when a.account_type = 'Credit Card' and a.credit_limit is not null
      then (a.credit_limit - greatest(-(a.opening_balance + t.movement_total), 0))::numeric(14, 2)
  end as available_credit
from public.accounts a
join public.config_currencies c on c.user_id = a.user_id and c.code = a.currency_code
join totals t on t.account_id = a.id;

-- -----------------------------------------------------------------------------
-- budget_status: actual spend = Paid Expense transactions (PHP) in the month
-- -----------------------------------------------------------------------------
create or replace view public.budget_status
with (security_invoker = true) as
select
  b.id,
  b.user_id,
  b.month,
  b.category_id,
  cat.name as category_name,
  cat.icon as category_icon,
  b.subcategory_id,
  sub.name as subcategory_name,
  b.limit_amount,
  b.notes,
  coalesce(spent.actual, 0)::numeric(14, 2) as actual_spent,
  (b.limit_amount - coalesce(spent.actual, 0))::numeric(14, 2) as remaining,
  case
    when b.limit_amount > 0 then round(coalesce(spent.actual, 0) / b.limit_amount * 100, 1)
    when coalesce(spent.actual, 0) > 0 then 100.0
    else 0
  end as pct_used,
  case
    when coalesce(spent.actual, 0) > b.limit_amount then 'Over Budget'
    when b.limit_amount > 0 and coalesce(spent.actual, 0) >= b.limit_amount * 0.8 then 'Near Limit'
    else 'On Track'
  end as status
from public.budgets b
join public.categories cat on cat.id = b.category_id
left join public.subcategories sub on sub.id = b.subcategory_id
left join lateral (
  select sum(t.amount_php) as actual
  from public.transactions t
  where t.user_id = b.user_id
    and t.tx_type = 'Expense'
    and t.status = 'Paid'
    and t.category_id = b.category_id
    and (b.subcategory_id is null or t.subcategory_id = b.subcategory_id)
    and t.tx_date >= b.month
    and t.tx_date < (b.month + interval '1 month')::date
) spent on true;

-- -----------------------------------------------------------------------------
-- savings_goal_progress: required monthly set-aside
--   months_left counts the current month, so a goal due this month = 1.
-- -----------------------------------------------------------------------------
create or replace view public.savings_goal_progress
with (security_invoker = true) as
with base as (
  select
    g.*,
    public.local_today() as today,
    greatest(g.target_amount - g.current_saved, 0) as remaining_amount
  from public.savings_goals g
)
select
  b.id,
  b.user_id,
  b.name,
  b.target_amount,
  b.current_saved,
  b.target_date,
  b.account_id,
  b.status,
  b.color,
  b.notes,
  b.created_at,
  b.remaining_amount::numeric(14, 2) as remaining_amount,
  least(round(b.current_saved / b.target_amount * 100, 1), 100) as progress_pct,
  case
    when b.target_date is null then null
    else greatest(
      (extract(year from b.target_date) - extract(year from b.today)) * 12
      + (extract(month from b.target_date) - extract(month from b.today)) + 1,
      0)::integer
  end as months_left,
  case
    when b.target_date is null or b.remaining_amount = 0 then null
    else round(b.remaining_amount / greatest(
      (extract(year from b.target_date) - extract(year from b.today)) * 12
      + (extract(month from b.target_date) - extract(month from b.today)) + 1,
      1), 2)
  end::numeric(14, 2) as required_monthly
from base b;

-- -----------------------------------------------------------------------------
-- investment_holdings: gain %, allocation % of the user's portfolio (PHP)
-- -----------------------------------------------------------------------------
create or replace view public.investment_holdings
with (security_invoker = true) as
select
  i.id,
  i.user_id,
  i.ticker,
  i.name,
  i.asset_type,
  i.account_id,
  i.quantity,
  i.avg_buy_price_usd,
  i.current_price_usd,
  i.fx_rate_usd_to_php,
  i.cost_basis_usd,
  i.market_value_usd,
  i.cost_basis_php,
  i.market_value_php,
  i.gain_loss_php,
  case when i.cost_basis_php > 0 then round(i.gain_loss_php / i.cost_basis_php * 100, 2) end as gain_loss_pct,
  case
    when sum(i.market_value_php) over (partition by i.user_id) > 0
      then round(i.market_value_php / sum(i.market_value_php) over (partition by i.user_id) * 100, 2)
    else 0
  end as allocation_pct,
  i.price_updated_at,
  i.notes
from public.investments i;

grant select on public.account_balances, public.budget_status,
  public.savings_goal_progress, public.investment_holdings to authenticated;
revoke all on public.account_balances, public.budget_status,
  public.savings_goal_progress, public.investment_holdings from anon;

-- -----------------------------------------------------------------------------
-- Date helper for recurring items
-- -----------------------------------------------------------------------------
create or replace function public.advance_due_date(d date, freq text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case freq
    when 'Weekly'    then d + 7
    when 'Biweekly'  then d + 14
    when 'Monthly'   then (d + interval '1 month')::date
    when 'Quarterly' then (d + interval '3 months')::date
    when 'Yearly'    then (d + interval '1 year')::date
    else d
  end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: mark a recurring item paid, optionally logging a linked transaction.
-- Returns the new transaction id (or null when not logged).
-- -----------------------------------------------------------------------------
create or replace function public.mark_recurring_paid(
  p_item_id uuid,
  p_paid_date date default null,
  p_account_id uuid default null,
  p_log_transaction boolean default true
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item public.recurring_items%rowtype;
  v_tx_id uuid;
  v_rate numeric(18, 6);
  v_account uuid;
  v_remaining integer;
begin
  select * into v_item from public.recurring_items where id = p_item_id for update;
  if not found then
    raise exception 'Recurring item not found' using errcode = 'P0002';
  end if;

  if p_log_transaction then
    v_account := coalesce(p_account_id, v_item.account_id);
    if v_account is null then
      raise exception 'Choose an account to log this payment' using errcode = '23502';
    end if;
    select fx_rate_to_php into v_rate
      from public.config_currencies
      where user_id = v_item.user_id and code = v_item.currency_code;

    insert into public.transactions (
      user_id, tx_date, tx_type, description, account_id, category_id, subcategory_id,
      amount, currency_code, fx_rate_used, status, recurring_item_id, notes
    ) values (
      v_item.user_id,
      coalesce(p_paid_date, public.local_today()),
      case when v_item.item_type = 'Income' then 'Income' else 'Expense' end,
      v_item.name,
      v_account,
      v_item.category_id,
      v_item.subcategory_id,
      v_item.amount,
      v_item.currency_code,
      coalesce(v_rate, 1),
      'Paid',
      v_item.id,
      case when v_item.item_type = 'Installment'
        then format('Installment %s of %s',
               v_item.installments_total - coalesce(v_item.installments_remaining, v_item.installments_total) + 1,
               v_item.installments_total)
      end
    )
    returning id into v_tx_id;
  end if;

  if v_item.item_type = 'Installment' then
    v_remaining := greatest(coalesce(v_item.installments_remaining, v_item.installments_total) - 1, 0);
    update public.recurring_items
      set installments_remaining = v_remaining,
          status = case when v_remaining = 0 then 'Paid' else 'Upcoming' end,
          next_due_date = case when v_remaining = 0 then next_due_date
                               else public.advance_due_date(next_due_date, frequency) end
      where id = v_item.id;
  elsif v_item.frequency = 'Once' then
    update public.recurring_items set status = 'Paid' where id = v_item.id;
  else
    update public.recurring_items
      set status = 'Upcoming',
          next_due_date = public.advance_due_date(next_due_date, frequency)
      where id = v_item.id;
  end if;

  return v_tx_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: postpone a recurring item to a new date
-- -----------------------------------------------------------------------------
create or replace function public.postpone_recurring(p_item_id uuid, p_new_date date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.recurring_items
    set next_due_date = p_new_date, status = 'Postponed'
    where id = p_item_id;
  if not found then
    raise exception 'Recurring item not found' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: record a partial repayment on a debt or receivable.
--   Debt Owed  -> 'Debt Payment' (money leaves p_account_id)
--   Receivable -> 'Repayment'    (money arrives in p_account_id)
-- p_account_id null = record the repayment without touching any wallet.
-- -----------------------------------------------------------------------------
create or replace function public.log_debt_repayment(
  p_debt_id uuid,
  p_amount numeric,
  p_account_id uuid default null,
  p_tx_date date default null,
  p_notes text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_debt public.debts_receivables%rowtype;
  v_rate numeric(18, 6);
  v_tx_id uuid;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Repayment amount must be positive' using errcode = '22023';
  end if;

  select * into v_debt from public.debts_receivables where id = p_debt_id for update;
  if not found then
    raise exception 'Debt not found' using errcode = 'P0002';
  end if;
  if p_amount > v_debt.remaining_balance then
    raise exception 'Repayment exceeds remaining balance of %', v_debt.remaining_balance using errcode = '22023';
  end if;

  if p_account_id is not null then
    select fx_rate_to_php into v_rate
      from public.config_currencies
      where user_id = v_debt.user_id and code = v_debt.currency_code;

    insert into public.transactions (
      user_id, tx_date, tx_type, description, account_id, amount, currency_code,
      fx_rate_used, status, debt_id, notes
    ) values (
      v_debt.user_id,
      coalesce(p_tx_date, public.local_today()),
      case when v_debt.direction = 'Debt Owed' then 'Debt Payment' else 'Repayment' end,
      case when v_debt.direction = 'Debt Owed'
        then 'Payment to ' || v_debt.counterparty
        else 'Repayment from ' || v_debt.counterparty end,
      p_account_id,
      p_amount,
      v_debt.currency_code,
      coalesce(v_rate, 1),
      'Paid',
      v_debt.id,
      p_notes
    )
    returning id into v_tx_id;
  end if;

  update public.debts_receivables
    set repaid_amount = repaid_amount + p_amount
    where id = v_debt.id;

  return v_tx_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: add to (or withdraw from, with a negative amount) a savings goal
-- -----------------------------------------------------------------------------
create or replace function public.contribute_to_goal(p_goal_id uuid, p_amount numeric)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.savings_goals
    set current_saved = greatest(current_saved + p_amount, 0)
    where id = p_goal_id;
  if not found then
    raise exception 'Goal not found' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- New-user bootstrap: profile, FX table, Cash wallet, default PH categories.
-- Idempotent. Not callable by clients directly (see grants below).
-- -----------------------------------------------------------------------------
create or replace function public.bootstrap_user(p_user uuid, p_display_name text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (p_user, p_display_name)
  on conflict (id) do nothing;

  -- Indicative FX rates; edit them in Settings -> Currencies.
  insert into public.config_currencies (user_id, code, name, symbol, fx_rate_to_php, is_base) values
    (p_user, 'PHP', 'Philippine Peso', '₱', 1.000000, true),
    (p_user, 'USD', 'US Dollar', '$', 58.500000, false),
    (p_user, 'SGD', 'Singapore Dollar', 'S$', 43.500000, false),
    (p_user, 'EUR', 'Euro', '€', 61.000000, false),
    (p_user, 'JPY', 'Japanese Yen', '¥', 0.380000, false)
  on conflict (user_id, code) do nothing;

  insert into public.accounts (user_id, name, account_type, institution, currency_code, opening_balance, sort_order)
  values (p_user, 'Cash on Hand', 'Cash', 'Cash', 'PHP', 0, 0)
  on conflict (user_id, name) do nothing;

  insert into public.categories (user_id, name, kind, icon, sort_order)
  select p_user, c.name, c.kind, c.icon, c.ord
  from (values
    ('Food & Dining',       'expense', '🍜', 1),
    ('Transportation',      'expense', '🚕', 2),
    ('Bills & Utilities',   'expense', '💡', 3),
    ('Housing',             'expense', '🏠', 4),
    ('Shopping',            'expense', '🛍️', 5),
    ('Health',              'expense', '💊', 6),
    ('Entertainment',       'expense', '🎬', 7),
    ('Personal Care',       'expense', '💇', 8),
    ('Education',           'expense', '📚', 9),
    ('Family & Gifts',      'expense', '🎁', 10),
    ('Travel',              'expense', '✈️', 11),
    ('Fees & Charges',      'expense', '🏦', 12),
    ('Others',              'expense', '📦', 13),
    ('Salary',              'income',  '💼', 1),
    ('Freelance',           'income',  '🧑‍💻', 2),
    ('Business',            'income',  '🏪', 3),
    ('Bonus & 13th Month',  'income',  '🎉', 4),
    ('Interest & Dividends','income',  '📈', 5),
    ('Gifts Received',      'income',  '🧧', 6),
    ('Other Income',        'income',  '💰', 7)
  ) as c(name, kind, icon, ord)
  on conflict (user_id, kind, name) do nothing;

  insert into public.subcategories (user_id, category_id, name, sort_order)
  select p_user, cat.id, s.sub, s.ord
  from (values
    ('Food & Dining', 'Groceries', 1),
    ('Food & Dining', 'Restaurants', 2),
    ('Food & Dining', 'Coffee', 3),
    ('Food & Dining', 'Food Delivery', 4),
    ('Transportation', 'Grab / Taxi', 1),
    ('Transportation', 'Jeep / Bus / MRT', 2),
    ('Transportation', 'Fuel', 3),
    ('Transportation', 'Parking & Tolls', 4),
    ('Bills & Utilities', 'Electricity', 1),
    ('Bills & Utilities', 'Water', 2),
    ('Bills & Utilities', 'Internet', 3),
    ('Bills & Utilities', 'Mobile', 4),
    ('Housing', 'Rent', 1),
    ('Housing', 'Association Dues', 2),
    ('Housing', 'Repairs', 3),
    ('Shopping', 'Clothing', 1),
    ('Shopping', 'Gadgets', 2),
    ('Shopping', 'Household', 3),
    ('Health', 'Medicine', 1),
    ('Health', 'Consultation', 2),
    ('Health', 'HMO / Insurance', 3),
    ('Entertainment', 'Streaming', 1),
    ('Entertainment', 'Movies & Events', 2),
    ('Entertainment', 'Games', 3),
    ('Family & Gifts', 'Padala / Remittance', 1),
    ('Family & Gifts', 'Gifts', 2),
    ('Fees & Charges', 'Bank Fees', 1),
    ('Fees & Charges', 'Interest', 2)
  ) as s(cat, sub, ord)
  join public.categories cat
    on cat.user_id = p_user and cat.kind = 'expense' and cat.name = s.cat
  on conflict (category_id, name) do nothing;
end;
$$;

revoke all on function public.bootstrap_user(uuid, text) from public, anon, authenticated;

-- Fallback for users created before this migration: bootstraps only the caller.
create or replace function public.ensure_my_profile()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  perform public.bootstrap_user(auth.uid(), null);
end;
$$;

-- Signup trigger on auth.users
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bootstrap_user(
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Function grants: RPCs for signed-in users only.
revoke all on function public.mark_recurring_paid(uuid, date, uuid, boolean) from public, anon;
revoke all on function public.postpone_recurring(uuid, date) from public, anon;
revoke all on function public.log_debt_repayment(uuid, numeric, uuid, date, text) from public, anon;
revoke all on function public.contribute_to_goal(uuid, numeric) from public, anon;
revoke all on function public.ensure_my_profile() from public, anon;
revoke all on function public.handle_new_user() from public, anon, authenticated;

grant execute on function public.mark_recurring_paid(uuid, date, uuid, boolean) to authenticated;
grant execute on function public.postpone_recurring(uuid, date) to authenticated;
grant execute on function public.log_debt_repayment(uuid, numeric, uuid, date, text) to authenticated;
grant execute on function public.contribute_to_goal(uuid, numeric) to authenticated;
grant execute on function public.ensure_my_profile() to authenticated;
grant execute on function public.local_today() to authenticated;
grant execute on function public.advance_due_date(date, text) to authenticated;
