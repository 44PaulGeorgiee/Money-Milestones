-- =============================================================================
-- One unified PHP valuation.
--
-- Before: a USD holding was valued at the USD rate saved on the holding, while
-- USD wallets used the current rate in Settings, so the same dollar was worth
-- different pesos on different pages until someone pressed "Re-value".
--
-- Now:
-- * config_currencies records WHEN each rate was set and WHERE it came from
--   (rate_as_of, rate_source 'api' | 'manual'). A trigger stamps manual edits,
--   so the app can always say "as of".
-- * investment_holdings values every USD-priced holding at the CURRENT USD
--   rate (the same one wallets use). The holding's own fx_rate_usd_to_php is
--   now its cost rate (the rate when bought), so cost basis stays in the pesos
--   you actually paid and the gain splits into price_gain_php (the asset moved)
--   and fx_gain_php (the peso moved). PH stocks are unchanged (rate 1).
-- Additive and safe to run more than once.
-- =============================================================================

alter table public.config_currencies add column if not exists rate_as_of timestamptz;
alter table public.config_currencies add column if not exists rate_source text not null default 'manual';
alter table public.config_currencies drop constraint if exists config_currencies_rate_source_check;
alter table public.config_currencies add constraint config_currencies_rate_source_check
  check (rate_source in ('manual', 'api'));
update public.config_currencies set rate_as_of = coalesce(updated_at, now()) where rate_as_of is null;
alter table public.config_currencies alter column rate_as_of set default now();
alter table public.config_currencies alter column rate_as_of set not null;

-- A rate change that doesn't state its own as-of time is a manual edit, made now.
create or replace function public.stamp_fx_rate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.fx_rate_to_php is distinct from old.fx_rate_to_php
     and new.rate_as_of is not distinct from old.rate_as_of then
    new.rate_as_of := now();
    new.rate_source := 'manual';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_config_currencies_stamp_rate on public.config_currencies;
create trigger trg_config_currencies_stamp_rate before update on public.config_currencies
  for each row execute function public.stamp_fx_rate();

-- -----------------------------------------------------------------------------
-- investment_holdings: valued at the current rate, gain split into price + FX
-- -----------------------------------------------------------------------------
drop view if exists public.investment_holdings;
create view public.investment_holdings
with (security_invoker = true) as
with priced as (
  select
    i.*,
    case when i.asset_type = 'PH Stock' then 'PHP' else 'USD' end as qc,
    -- Current rate for the quote currency; falls back to the holding's own rate
    -- only if USD was removed from Settings (never silently 1).
    case when i.asset_type = 'PH Stock' then 1::numeric
         else coalesce(c.fx_rate_to_php, i.fx_rate_usd_to_php) end as rate_now,
    case when i.asset_type = 'PH Stock' then null else c.rate_as_of end as rate_as_of
  from public.investments i
  left join public.config_currencies c
    on c.user_id = i.user_id and c.code = 'USD' and i.asset_type <> 'PH Stock'
),
valued as (
  select
    p.*,
    round(p.quantity * p.current_price_usd * p.rate_now, 2) as value_php,
    round(p.quantity * (p.current_price_usd - p.avg_buy_price_usd) * p.rate_now, 2) as price_gain
  from priced p
)
select
  v.id,
  v.user_id,
  v.ticker,
  v.name,
  v.asset_type,
  v.account_id,
  v.quantity,
  v.avg_buy_price_usd,
  v.current_price_usd,
  v.fx_rate_usd_to_php,
  (case when v.qc = 'PHP' then null else v.cost_basis_usd end)::numeric(18, 2) as cost_basis_usd,
  (case when v.qc = 'PHP' then null else v.market_value_usd end)::numeric(18, 2) as market_value_usd,
  v.cost_basis_php,
  v.value_php::numeric(18, 2) as market_value_php,
  (v.value_php - v.cost_basis_php)::numeric(18, 2) as gain_loss_php,
  case when v.cost_basis_php > 0 then round((v.value_php - v.cost_basis_php) / v.cost_basis_php * 100, 2) end as gain_loss_pct,
  case
    when sum(v.value_php) over (partition by v.user_id) > 0
      then round(v.value_php / sum(v.value_php) over (partition by v.user_id) * 100, 2)
    else 0
  end as allocation_pct,
  v.price_updated_at,
  v.notes,
  v.qc as quote_currency,
  v.rate_now as fx_rate_current,
  v.rate_as_of as fx_rate_as_of,
  v.price_gain::numeric(18, 2) as price_gain_php,
  -- Whatever isn't price movement is the peso moving against the dollar.
  ((v.value_php - v.cost_basis_php) - v.price_gain)::numeric(18, 2) as fx_gain_php
from valued v;

grant select on public.investment_holdings to authenticated;
revoke all on public.investment_holdings from anon;

notify pgrst, 'reload schema';
