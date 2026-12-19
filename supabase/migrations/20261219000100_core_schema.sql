-- =============================================================================
-- Tarsi Budget Tracker — core schema
-- Tables mirror the 9-tab Tarsi Budget Tracker Replica workbook:
--   Config/Currencies, Accounts (Wallets), Categories, Transactions, Budgets,
--   Cashflow (Recurring), Savings Goals, Debts & Receivables, Investments.
--
-- Ownership model: every row carries user_id = auth.uid(). Child rows reference
-- parents through composite (id, user_id) foreign keys, so a row can never point
-- at another user's account/category/etc. even if RLS were bypassed.
-- Requires PostgreSQL 15+ (Supabase default) for `ON DELETE SET NULL (col)` and
-- `UNIQUE NULLS NOT DISTINCT`.
-- =============================================================================

-- gen_random_uuid() is built into PostgreSQL 13+; no extension needed.

-- -----------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  display_name   text,
  base_currency  text not null default 'PHP' check (base_currency = 'PHP'),
  timezone       text not null default 'Asia/Manila',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- config_currencies (per-user FX table; PHP is the base and is always 1.00)
-- -----------------------------------------------------------------------------
create table public.config_currencies (
  user_id         uuid not null references auth.users (id) on delete cascade,
  code            text not null check (code ~ '^[A-Z]{3}$'),
  name            text not null,
  symbol          text not null default '',
  fx_rate_to_php  numeric(18, 6) not null check (fx_rate_to_php > 0),
  is_base         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (user_id, code),
  constraint base_currency_is_php check (not is_base or (code = 'PHP' and fx_rate_to_php = 1))
);

-- -----------------------------------------------------------------------------
-- accounts (Cash, banks, e-wallets, credit cards, brokerage/crypto wallets)
-- Balance convention: positive = you hold money; negative = you owe
-- (a credit card with charges has a negative balance).
-- -----------------------------------------------------------------------------
create table public.accounts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  name             text not null check (length(trim(name)) > 0),
  account_type     text not null
                   check (account_type in ('Cash', 'Bank', 'E-Wallet', 'Credit Card', 'Investment', 'Other')),
  institution      text,            -- template label, e.g. BPI, BDO, UnionBank, GCash, Maya
  currency_code    text not null default 'PHP',
  opening_balance  numeric(14, 2) not null default 0,
  -- credit-card only fields
  credit_limit     numeric(14, 2) check (credit_limit is null or credit_limit >= 0),
  statement_day    smallint check (statement_day between 1 and 31),
  due_day          smallint check (due_day between 1 and 31),
  billed_amount    numeric(14, 2) check (billed_amount is null or billed_amount >= 0),
  color            text,
  sort_order       integer not null default 0,
  is_archived      boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, name),
  foreign key (user_id, currency_code) references public.config_currencies (user_id, code) on update cascade
);

-- -----------------------------------------------------------------------------
-- categories & subcategories
-- -----------------------------------------------------------------------------
create table public.categories (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  kind         text not null check (kind in ('expense', 'income')),
  icon         text,
  color        text,
  sort_order   integer not null default 0,
  is_archived  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, kind, name)
);

create table public.subcategories (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  category_id  uuid not null,
  name         text not null check (length(trim(name)) > 0),
  sort_order   integer not null default 0,
  is_archived  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id),
  unique (id, category_id),
  unique (category_id, name),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- recurring_items (Cashflow tab: bills, subscriptions, 0% installments, income)
-- -----------------------------------------------------------------------------
create table public.recurring_items (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users (id) on delete cascade,
  name                    text not null check (length(trim(name)) > 0),
  item_type               text not null
                          check (item_type in ('Bill', 'Subscription', 'Installment', 'Income')),
  amount                  numeric(14, 2) not null check (amount > 0),
  currency_code           text not null default 'PHP',
  account_id              uuid,
  category_id             uuid,
  subcategory_id          uuid,
  frequency               text not null default 'Monthly'
                          check (frequency in ('Weekly', 'Biweekly', 'Monthly', 'Quarterly', 'Yearly', 'Once')),
  next_due_date           date not null,
  installments_total      integer check (installments_total is null or installments_total > 0),
  installments_remaining  integer check (installments_remaining is null or installments_remaining >= 0),
  status                  text not null default 'Upcoming'
                          check (status in ('Upcoming', 'Paid', 'Postponed')),
  notes                   text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (id, user_id),
  constraint installment_counts_valid check (
    installments_remaining is null
    or installments_total is null
    or installments_remaining <= installments_total
  ),
  constraint installment_requires_total check (item_type <> 'Installment' or installments_total is not null),
  foreign key (user_id, currency_code) references public.config_currencies (user_id, code) on update cascade,
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete set null (account_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (subcategory_id, user_id) references public.subcategories (id, user_id) on delete set null (subcategory_id)
);

-- -----------------------------------------------------------------------------
-- savings_goals
-- -----------------------------------------------------------------------------
create table public.savings_goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  target_amount  numeric(14, 2) not null check (target_amount > 0),
  current_saved  numeric(14, 2) not null default 0 check (current_saved >= 0),
  target_date    date,
  account_id     uuid,
  status         text not null default 'Active' check (status in ('Active', 'Archived', 'Completed')),
  color          text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete set null (account_id)
);

-- -----------------------------------------------------------------------------
-- debts_receivables ("Debt Owed" = you owe; "Receivable" = utang owed to you)
-- -----------------------------------------------------------------------------
create table public.debts_receivables (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  direction          text not null check (direction in ('Debt Owed', 'Receivable')),
  counterparty       text not null check (length(trim(counterparty)) > 0),
  original_amount    numeric(14, 2) not null check (original_amount > 0),
  repaid_amount      numeric(14, 2) not null default 0 check (repaid_amount >= 0),
  remaining_balance  numeric(14, 2) generated always as (greatest(original_amount - repaid_amount, 0)) stored,
  currency_code      text not null default 'PHP',
  start_date         date not null default current_date,
  due_date           date,
  status             text generated always as (
                       case when repaid_amount >= original_amount then 'Settled' else 'Open' end
                     ) stored,
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, user_id),
  constraint repaid_not_above_original check (repaid_amount <= original_amount),
  foreign key (user_id, currency_code) references public.config_currencies (user_id, code) on update cascade
);

-- -----------------------------------------------------------------------------
-- investments (US Stocks & Crypto, priced in USD, valued in PHP)
-- -----------------------------------------------------------------------------
create table public.investments (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  ticker              text not null check (ticker ~ '^[A-Z0-9.\-]{1,15}$'),
  name                text,
  asset_type          text not null check (asset_type in ('US Stock', 'Crypto')),
  account_id          uuid,
  quantity            numeric(24, 8) not null check (quantity >= 0),
  avg_buy_price_usd   numeric(18, 6) not null check (avg_buy_price_usd >= 0),
  current_price_usd   numeric(18, 6) not null check (current_price_usd >= 0),
  fx_rate_usd_to_php  numeric(18, 6) not null check (fx_rate_usd_to_php > 0),
  cost_basis_usd      numeric(18, 2) generated always as (round(quantity * avg_buy_price_usd, 2)) stored,
  market_value_usd    numeric(18, 2) generated always as (round(quantity * current_price_usd, 2)) stored,
  cost_basis_php      numeric(18, 2) generated always as (round(quantity * avg_buy_price_usd * fx_rate_usd_to_php, 2)) stored,
  market_value_php    numeric(18, 2) generated always as (round(quantity * current_price_usd * fx_rate_usd_to_php, 2)) stored,
  gain_loss_php       numeric(18, 2) generated always as (
                        round(quantity * (current_price_usd - avg_buy_price_usd) * fx_rate_usd_to_php, 2)
                      ) stored,
  price_updated_at    timestamptz not null default now(),
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, ticker, asset_type),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete set null (account_id)
);

-- -----------------------------------------------------------------------------
-- transactions (the ledger)
-- Effect on balances (Paid only):
--   Expense, Lending, Debt Payment, Investment Buy  -> account_id  - amount
--   Income, Repayment, Investment Sell              -> account_id  + amount
--   Transfer                                        -> account_id  - amount,
--                                                      to_account_id + amount
--   Debt Payment with to_account_id (e.g. paying a credit card)
--                                                   -> to_account_id + amount
-- -----------------------------------------------------------------------------
create table public.transactions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  tx_date            date not null default current_date,
  tx_type            text not null check (tx_type in (
                       'Expense', 'Income', 'Transfer', 'Debt Payment', 'Lending',
                       'Repayment', 'Investment Buy', 'Investment Sell')),
  description        text,
  account_id         uuid,
  to_account_id      uuid,
  category_id        uuid,
  subcategory_id     uuid,
  amount             numeric(14, 2) not null check (amount > 0),
  currency_code      text not null default 'PHP',
  fx_rate_used       numeric(18, 6) not null default 1 check (fx_rate_used > 0),
  amount_php         numeric(14, 2) generated always as (round(amount * fx_rate_used, 2)) stored,
  status             text not null default 'Paid' check (status in ('Paid', 'Planned', 'Pending')),
  notes              text,
  receipt_url        text,          -- Storage object path inside the `receipts` bucket
  recurring_item_id  uuid,
  debt_id            uuid,
  investment_id      uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint transfer_needs_destination check (
    tx_type <> 'Transfer' or (to_account_id is not null and to_account_id <> account_id)
  ),
  constraint paid_needs_account check (status <> 'Paid' or account_id is not null),
  constraint subcategory_needs_category check (subcategory_id is null or category_id is not null),
  constraint receipt_path_is_owned check (receipt_url is null or receipt_url like user_id::text || '/%'),
  foreign key (user_id, currency_code) references public.config_currencies (user_id, code) on update cascade,
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete no action,
  foreign key (to_account_id, user_id) references public.accounts (id, user_id) on delete no action,
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (subcategory_id, user_id) references public.subcategories (id, user_id) on delete set null (subcategory_id),
  foreign key (recurring_item_id, user_id) references public.recurring_items (id, user_id) on delete set null (recurring_item_id),
  foreign key (debt_id, user_id) references public.debts_receivables (id, user_id) on delete set null (debt_id),
  foreign key (investment_id, user_id) references public.investments (id, user_id) on delete set null (investment_id)
);

-- -----------------------------------------------------------------------------
-- budgets (monthly limits per category, optionally per subcategory; PHP)
-- -----------------------------------------------------------------------------
create table public.budgets (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  month           date not null check (extract(day from month) = 1),
  category_id     uuid not null,
  subcategory_id  uuid,
  limit_amount    numeric(14, 2) not null check (limit_amount >= 0),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint budgets_unique_scope unique nulls not distinct (user_id, month, category_id, subcategory_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade,
  foreign key (subcategory_id, user_id) references public.subcategories (id, user_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- Integrity triggers
-- -----------------------------------------------------------------------------

-- A transaction/budget/recurring subcategory must belong to its category.
create or replace function public.check_subcategory_parent()
returns trigger
language plpgsql
as $$
begin
  if new.subcategory_id is not null and not exists (
    select 1 from public.subcategories s
    where s.id = new.subcategory_id and s.category_id = new.category_id
  ) then
    raise exception 'Subcategory % does not belong to category %', new.subcategory_id, new.category_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Savings goals auto-complete when the target is reached.
create or replace function public.savings_goal_autocomplete()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Active' and new.current_saved >= new.target_amount then
    new.status := 'Completed';
  elsif new.status = 'Completed' and new.current_saved < new.target_amount then
    new.status := 'Active';
  end if;
  return new;
end;
$$;

-- PHP rows are immutable at 1.00.
create or replace function public.lock_php_rate()
returns trigger
language plpgsql
as $$
begin
  if new.code = 'PHP' then
    new.fx_rate_to_php := 1;
    new.is_base := true;
  end if;
  return new;
end;
$$;

create trigger trg_profiles_updated_at          before update on public.profiles          for each row execute function public.set_updated_at();
create trigger trg_config_currencies_updated_at before update on public.config_currencies for each row execute function public.set_updated_at();
create trigger trg_accounts_updated_at          before update on public.accounts          for each row execute function public.set_updated_at();
create trigger trg_categories_updated_at        before update on public.categories        for each row execute function public.set_updated_at();
create trigger trg_subcategories_updated_at     before update on public.subcategories     for each row execute function public.set_updated_at();
create trigger trg_recurring_items_updated_at   before update on public.recurring_items   for each row execute function public.set_updated_at();
create trigger trg_savings_goals_updated_at     before update on public.savings_goals     for each row execute function public.set_updated_at();
create trigger trg_debts_updated_at             before update on public.debts_receivables for each row execute function public.set_updated_at();
create trigger trg_investments_updated_at       before update on public.investments       for each row execute function public.set_updated_at();
create trigger trg_transactions_updated_at      before update on public.transactions      for each row execute function public.set_updated_at();
create trigger trg_budgets_updated_at           before update on public.budgets           for each row execute function public.set_updated_at();

create trigger trg_config_currencies_lock_php before insert or update on public.config_currencies
  for each row execute function public.lock_php_rate();

create trigger trg_transactions_subcategory before insert or update of category_id, subcategory_id on public.transactions
  for each row execute function public.check_subcategory_parent();
create trigger trg_budgets_subcategory before insert or update of category_id, subcategory_id on public.budgets
  for each row execute function public.check_subcategory_parent();
create trigger trg_recurring_subcategory before insert or update of category_id, subcategory_id on public.recurring_items
  for each row execute function public.check_subcategory_parent();

create trigger trg_savings_goals_autocomplete before insert or update on public.savings_goals
  for each row execute function public.savings_goal_autocomplete();

-- -----------------------------------------------------------------------------
-- Indexes (user_id leads every hot path because RLS filters on it)
-- -----------------------------------------------------------------------------
create index idx_accounts_user            on public.accounts (user_id, is_archived, sort_order);
create index idx_categories_user          on public.categories (user_id, kind, sort_order);
create index idx_subcategories_category   on public.subcategories (category_id);
create index idx_subcategories_user       on public.subcategories (user_id);
create index idx_tx_user_date             on public.transactions (user_id, tx_date desc, created_at desc);
create index idx_tx_user_type_status_date on public.transactions (user_id, tx_type, status, tx_date);
create index idx_tx_account               on public.transactions (account_id);
create index idx_tx_to_account            on public.transactions (to_account_id) where to_account_id is not null;
create index idx_tx_category              on public.transactions (category_id) where category_id is not null;
create index idx_tx_subcategory           on public.transactions (subcategory_id) where subcategory_id is not null;
create index idx_tx_recurring             on public.transactions (recurring_item_id) where recurring_item_id is not null;
create index idx_tx_debt                  on public.transactions (debt_id) where debt_id is not null;
create index idx_tx_investment            on public.transactions (investment_id) where investment_id is not null;
create index idx_budgets_user_month       on public.budgets (user_id, month);
create index idx_budgets_category         on public.budgets (category_id);
create index idx_recurring_user_due       on public.recurring_items (user_id, status, next_due_date);
create index idx_recurring_account        on public.recurring_items (account_id) where account_id is not null;
create index idx_goals_user               on public.savings_goals (user_id, status);
create index idx_debts_user               on public.debts_receivables (user_id, direction, status);
create index idx_investments_user         on public.investments (user_id, asset_type);
