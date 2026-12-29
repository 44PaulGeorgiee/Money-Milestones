-- =============================================================================
-- Flexible recurring schedules (cashflow)
--   * frequency 'Days of month' + days_of_month (e.g. salary on the 15th and 30th;
--     a day past the month's end means its last day, so the 30th is Feb 28/29)
--   * pay_early: when a date lands on a weekend or PH holiday, it's due on the
--     working day before (how most PH payrolls pay)
--   * end_date: stop after this date ("until", or "for N payments")
--   * nominal_due_date: the unadjusted schedule date, so moving a payday earlier
--     never shifts the dates after it
-- Mirrors src/lib/schedule.ts; tests in supabase/tests/db.test.mjs and schedule.test.ts.
-- =============================================================================

alter table public.recurring_items
  add column if not exists days_of_month    smallint[],
  add column if not exists pay_early        boolean not null default false,
  add column if not exists end_date         date,
  add column if not exists nominal_due_date date;

alter table public.recurring_items drop constraint if exists recurring_items_frequency_check;
alter table public.recurring_items add constraint recurring_items_frequency_check
  check (frequency in ('Weekly', 'Biweekly', 'Monthly', 'Quarterly', 'Yearly', 'Once', 'Days of month'));

alter table public.recurring_items drop constraint if exists recurring_days_of_month_valid;
alter table public.recurring_items add constraint recurring_days_of_month_valid check (
  (frequency <> 'Days of month' or coalesce(cardinality(days_of_month), 0) between 1 and 31)
  and (days_of_month is null or (1 <= all (days_of_month) and 31 >= all (days_of_month)))
);

-- -----------------------------------------------------------------------------
-- Calendar helpers (immutable, no table access)
-- -----------------------------------------------------------------------------
create or replace function public.easter_sunday(p_year integer)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  a int := p_year % 19; b int := p_year / 100; c int := p_year % 100;
  d int := b / 4; e int := b % 4; f int := (b + 8) / 25; g int := (b - f + 1) / 3;
  h int := (19 * a + b - d - g + 15) % 30; i int := c / 4; k int := c % 4;
  l int := (32 + 2 * e + 2 * i - h - k) % 7; m int := (a + 11 * h + 22 * l) / 451;
begin
  return make_date(p_year, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
end;
$$;

-- Regular holidays + common special non-working days with computable dates.
-- Proclaimed-yearly holidays (Chinese New Year, Eid, one-off days) are not included.
create or replace function public.is_ph_holiday(p_day date)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  y int := extract(year from p_day)::int;
  easter date := public.easter_sunday(y);
  aug31 date := make_date(y, 8, 31);
begin
  if to_char(p_day, 'MM-DD') in ('01-01', '04-09', '05-01', '06-12', '08-21', '11-01', '11-30', '12-08', '12-24', '12-25', '12-30', '12-31') then
    return true;
  end if;
  if p_day between easter - 3 and easter - 1 then  -- Maundy Thursday, Good Friday, Black Saturday
    return true;
  end if;
  return p_day = aug31 - ((extract(isodow from aug31)::int - 1) % 7);  -- last Monday of August
end;
$$;

create or replace function public.working_day_on_or_before(p_day date)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  d date := p_day;
begin
  for i in 1..14 loop
    exit when extract(isodow from d) < 6 and not public.is_ph_holiday(d);
    d := d - 1;
  end loop;
  return d;
end;
$$;

-- Next nominal date after p_nominal.
create or replace function public.next_schedule_date(p_nominal date, p_freq text, p_days smallint[])
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  y int; m int; dd int; candidate date; last_day int;
begin
  if p_freq <> 'Days of month' or coalesce(cardinality(p_days), 0) = 0 then
    return public.advance_due_date(p_nominal, p_freq);
  end if;
  y := extract(year from p_nominal)::int;
  m := extract(month from p_nominal)::int;
  for i in 0..2 loop
    last_day := extract(day from (make_date(y, m, 1) + interval '1 month - 1 day'))::int;
    for dd in select distinct x from unnest(p_days) as x where x between 1 and 31 order by 1 loop
      candidate := make_date(y, m, least(dd, last_day));
      if candidate > p_nominal then
        return candidate;
      end if;
    end loop;
    m := m + 1;
    if m > 12 then m := 1; y := y + 1; end if;
  end loop;
  return (p_nominal + interval '1 month')::date;
end;
$$;

-- -----------------------------------------------------------------------------
-- mark_recurring_paid: same contract as 20261220000100, now advancing by the
-- schedule above, moving paydays earlier (pay_early) and stopping at end_date.
-- -----------------------------------------------------------------------------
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
  v_next date;
  v_finished boolean;
begin
  select * into v_item from public.recurring_items where id = p_item_id for update;
  if not found then
    raise exception 'Recurring item not found' using errcode = 'P0002';
  end if;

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

  v_next := public.next_schedule_date(coalesce(v_item.nominal_due_date, v_item.next_due_date), v_item.frequency, v_item.days_of_month);
  v_finished := v_item.frequency = 'Once' or (v_item.end_date is not null and v_next > v_item.end_date);

  if v_item.item_type = 'Installment' then
    v_remaining := greatest(coalesce(v_item.installments_remaining, v_item.installments_total) - 1, 0);
    v_finished := v_finished or v_remaining = 0;
    update public.recurring_items
      set installments_remaining = v_remaining,
          status = case when v_finished then 'Paid' else 'Upcoming' end,
          nominal_due_date = case when v_finished then nominal_due_date else v_next end,
          next_due_date = case when v_finished then next_due_date
                               when pay_early then public.working_day_on_or_before(v_next)
                               else v_next end
      where id = v_item.id;
  elsif v_finished then
    update public.recurring_items set status = 'Paid' where id = v_item.id;
  else
    update public.recurring_items
      set status = 'Upcoming',
          nominal_due_date = v_next,
          next_due_date = case when pay_early then public.working_day_on_or_before(v_next) else v_next end
      where id = v_item.id;
  end if;

  return v_tx_id;
end;
$$;

revoke all on function public.mark_recurring_paid(uuid, date, uuid, boolean, date) from public, anon;
grant execute on function public.mark_recurring_paid(uuid, date, uuid, boolean, date) to authenticated;
