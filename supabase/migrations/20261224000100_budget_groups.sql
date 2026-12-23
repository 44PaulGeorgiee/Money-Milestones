-- =============================================================================
-- Budget groups: Needs / Wants / Savings
--
-- * Every expense category belongs to one group (categories.budget_group).
--   Defaults by name; any other expense category starts as Wants. Income
--   categories have no group.
-- * A budget is for a whole group (category_id null) or for one category
--   inside it (its group follows the category).
-- * budget_status: a group budget adds up Paid expenses in all of the group's
--   categories. Savings also counts Paid "Investment Buy" transactions, and a
--   Savings line is a target: saving more than planned is never "Over Budget".
-- Additive: existing budgets keep their category and get its group.
-- =============================================================================

-- ---- categories.budget_group -----------------------------------------------
alter table public.categories
  add column if not exists budget_group text
  check (budget_group in ('Needs', 'Wants', 'Savings'));

create or replace function public.default_budget_group(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name in ('Food & Dining', 'Transportation', 'Bills & Utilities', 'Housing', 'Health', 'Education', 'Fees & Charges')
      then 'Needs'
    when p_name ~* '(saving|emergency|invest|retire|mp2|sinking)' then 'Savings'
    else 'Wants'
  end;
$$;

update public.categories
set budget_group = public.default_budget_group(name)
where kind = 'expense' and budget_group is null;

-- New expense categories get a group; income categories never have one.
create or replace function public.categories_budget_group()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'income' then
    new.budget_group := null;
  elsif new.budget_group is null then
    new.budget_group := public.default_budget_group(new.name);
  end if;
  return new;
end;
$$;

drop trigger if exists categories_budget_group on public.categories;
create trigger categories_budget_group
  before insert or update of kind, budget_group on public.categories
  for each row execute function public.categories_budget_group();

-- ---- budgets.budget_group ---------------------------------------------------
alter table public.budgets add column if not exists budget_group text;

update public.budgets b
set budget_group = coalesce(c.budget_group, 'Wants')
from public.categories c
where c.id = b.category_id and b.budget_group is null;

alter table public.budgets
  alter column budget_group set not null,
  alter column category_id drop not null,
  add constraint budgets_budget_group_check check (budget_group in ('Needs', 'Wants', 'Savings')),
  add constraint budgets_sub_needs_category check (subcategory_id is null or category_id is not null);

alter table public.budgets drop constraint if exists budgets_unique_scope;
alter table public.budgets
  add constraint budgets_unique_scope unique nulls not distinct (user_id, month, budget_group, category_id, subcategory_id);

-- A category budget's group is always its category's group.
create or replace function public.budgets_follow_category_group()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  g text;
begin
  if new.category_id is not null then
    select c.budget_group into g from public.categories c where c.id = new.category_id and c.user_id = new.user_id;
    if g is not null then
      new.budget_group := g;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists budgets_follow_category_group on public.budgets;
create trigger budgets_follow_category_group
  before insert or update of category_id, budget_group on public.budgets
  for each row execute function public.budgets_follow_category_group();

-- Moving a category to another group moves its category budgets with it.
create or replace function public.categories_sync_budget_group()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.budget_group is distinct from old.budget_group and new.budget_group is not null then
    update public.budgets set budget_group = new.budget_group
    where category_id = new.id and user_id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists categories_sync_budget_group on public.categories;
create trigger categories_sync_budget_group
  after update of budget_group on public.categories
  for each row execute function public.categories_sync_budget_group();

-- ---- budget_status ----------------------------------------------------------
drop view if exists public.budget_status;

create view public.budget_status
with (security_invoker = true) as
select
  b.id,
  b.user_id,
  b.month,
  b.category_id,
  coalesce(cat.name, b.budget_group) as category_name,
  coalesce(cat.icon, case b.budget_group when 'Needs' then '🏠' when 'Wants' then '🎉' else '💰' end) as category_icon,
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
    -- Savings is a target: more is better, so it is never Near Limit / Over Budget.
    when b.budget_group = 'Savings' then 'On Track'
    when coalesce(spent.actual, 0) > b.limit_amount then 'Over Budget'
    when b.limit_amount > 0 and coalesce(spent.actual, 0) >= b.limit_amount * 0.8 then 'Near Limit'
    else 'On Track'
  end as status,
  b.budget_group
from public.budgets b
left join public.categories cat on cat.id = b.category_id
left join public.subcategories sub on sub.id = b.subcategory_id
left join lateral (
  select sum(t.amount_php) as actual
  from public.transactions t
  where t.user_id = b.user_id
    and t.status = 'Paid'
    and t.tx_date >= b.month
    and t.tx_date < (b.month + interval '1 month')::date
    and (
      -- one category (optionally one subcategory)
      (b.category_id is not null
        and t.tx_type = 'Expense'
        and t.category_id = b.category_id
        and (b.subcategory_id is null or t.subcategory_id = b.subcategory_id))
      -- a whole group: every category in it
      or (b.category_id is null
        and t.tx_type = 'Expense'
        and exists (
          select 1 from public.categories gc
          where gc.id = t.category_id and gc.user_id = b.user_id and gc.budget_group = b.budget_group
        ))
      -- Savings group: money put into investments counts as saved
      or (b.category_id is null and b.budget_group = 'Savings' and t.tx_type = 'Investment Buy')
    )
) spent on true;

grant select on public.budget_status to authenticated;
revoke all on public.budget_status from anon;

notify pgrst, 'reload schema';
