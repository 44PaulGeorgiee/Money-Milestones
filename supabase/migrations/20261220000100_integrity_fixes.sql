-- =============================================================================
-- Integrity fixes (audit 2026-12-20). Additive: no data is changed by applying it.
--
-- 1. Debt repayments: editing or deleting a transaction that log_debt_repayment
--    created now adjusts debts_receivables.repaid_amount in the same database
--    transaction, so the wallet balance and the remaining debt never disagree.
-- 2. mark_recurring_paid: rejects a second payment for the same due date
--    (double-click / two tabs) and payments on items already marked Paid.
-- =============================================================================

-- 1. ---------------------------------------------------------------------------
-- A linked repayment counts toward repaid_amount while it is Paid and still a
-- Debt Payment / Repayment. Inserts are handled by log_debt_repayment itself,
-- so this trigger only reacts to UPDATE and DELETE.
create or replace function public.sync_debt_repaid()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old numeric(14, 2) := 0;
  v_new numeric(14, 2) := 0;
  v_currency text;
begin
  if old.debt_id is not null and old.status = 'Paid' and old.tx_type in ('Debt Payment', 'Repayment') then
    v_old := old.amount;
  end if;
  if tg_op = 'UPDATE' and new.debt_id is not null and new.status = 'Paid'
     and new.tx_type in ('Debt Payment', 'Repayment') then
    select currency_code into v_currency from public.debts_receivables where id = new.debt_id;
    if v_currency is not null and v_currency <> new.currency_code then
      raise exception 'A repayment must stay in the debt''s currency (%)', v_currency using errcode = '23514';
    end if;
    v_new := new.amount;
  end if;

  if tg_op = 'UPDATE' and old.debt_id is not distinct from new.debt_id then
    if v_new <> v_old then
      -- One statement, so repaid_not_above_original sees only the final value.
      update public.debts_receivables
        set repaid_amount = greatest(repaid_amount + v_new - v_old, 0)
        where id = new.debt_id;
    end if;
  else
    if v_old <> 0 then
      update public.debts_receivables
        set repaid_amount = greatest(repaid_amount - v_old, 0)
        where id = old.debt_id;
    end if;
    if tg_op = 'UPDATE' and v_new <> 0 then
      update public.debts_receivables
        set repaid_amount = repaid_amount + v_new
        where id = new.debt_id;
    end if;
  end if;

  return null;
end;
$$;

revoke all on function public.sync_debt_repaid() from public, anon, authenticated;

drop trigger if exists transactions_sync_debt_repaid on public.transactions;
create trigger transactions_sync_debt_repaid
  after update of amount, status, tx_type, debt_id, currency_code or delete on public.transactions
  for each row execute function public.sync_debt_repaid();

-- 2. ---------------------------------------------------------------------------
-- New optional parameter, so drop the 4-argument version first (otherwise
-- PostgREST would see two overloads).
drop function if exists public.mark_recurring_paid(uuid, date, uuid, boolean);

create or replace function public.mark_recurring_paid(
  p_item_id uuid,
  p_paid_date date default null,
  p_account_id uuid default null,
  p_log_transaction boolean default true,
  p_expected_due_date date default null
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

  -- Duplicate guard: a double-click or a second tab must not pay the same due
  -- date twice. The client sends the due date it showed; if the row has moved
  -- on (or is already fully paid) the second call is rejected.
  if v_item.status = 'Paid' then
    raise exception 'This item is already marked paid' using errcode = 'P0001';
  end if;
  if p_expected_due_date is not null and v_item.next_due_date is distinct from p_expected_due_date then
    raise exception 'This item was already marked paid for that due date. Refresh to see the new one.' using errcode = 'P0001';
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

revoke all on function public.mark_recurring_paid(uuid, date, uuid, boolean, date) from public, anon;
grant execute on function public.mark_recurring_paid(uuid, date, uuid, boolean, date) to authenticated;
