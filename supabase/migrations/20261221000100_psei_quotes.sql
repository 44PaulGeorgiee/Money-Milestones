-- =============================================================================
-- PH stocks (PSE) priced from the shared quotes table "market_quotes_PSEI".
--
-- * "market_quotes_PSEI" is a shared price list (no user_id): one row per symbol
--   per date, close in PHP. The table was created by hand on the live project;
--   `create table if not exists` only creates it on fresh databases (and in the
--   test database) with the same columns. Signed-in users may READ it; nobody
--   can write to it through the API (fill it from the dashboard / SQL).
-- * investments: new asset_type 'PH Stock'. PH stocks are priced in PHP, so the
--   *_usd price columns hold peso prices for them and fx_rate_usd_to_php is
--   pinned to 1 (check constraint). That keeps every generated PHP column
--   (cost basis, market value, gain/loss) correct without changing them.
-- * investment_holdings gains `quote_currency` ('PHP' for PH stocks, else 'USD');
--   its *_usd columns are null for PH stocks so they never mix into USD totals.
-- Additive and safe to run more than once.
-- =============================================================================

create table if not exists public."market_quotes_PSEI" (
  symbol       text not null,
  quote_date   date not null,
  close_value  real,
  currency     text,
  source_note  text,
  fetched_at   timestamptz
);

create index if not exists idx_market_quotes_psei_symbol_date
  on public."market_quotes_PSEI" (symbol, quote_date desc);

alter table public."market_quotes_PSEI" enable row level security;

drop policy if exists "market_quotes_psei_read_signed_in" on public."market_quotes_PSEI";
create policy "market_quotes_psei_read_signed_in" on public."market_quotes_PSEI"
  for select to authenticated using (true);

revoke all on public."market_quotes_PSEI" from anon, authenticated;
grant select on public."market_quotes_PSEI" to authenticated;

-- -----------------------------------------------------------------------------
-- investments: allow 'PH Stock', priced in PHP (rate pinned to 1)
-- -----------------------------------------------------------------------------
alter table public.investments drop constraint if exists investments_asset_type_check;
alter table public.investments add constraint investments_asset_type_check
  check (asset_type in ('US Stock', 'Crypto', 'PH Stock'));

alter table public.investments drop constraint if exists investments_ph_stock_in_php;
alter table public.investments add constraint investments_ph_stock_in_php
  check (asset_type <> 'PH Stock' or fx_rate_usd_to_php = 1);

-- -----------------------------------------------------------------------------
-- investment_holdings: same columns, plus quote_currency at the end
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
  (case when i.asset_type = 'PH Stock' then null else i.cost_basis_usd end)::numeric(18, 2) as cost_basis_usd,
  (case when i.asset_type = 'PH Stock' then null else i.market_value_usd end)::numeric(18, 2) as market_value_usd,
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
  i.notes,
  case when i.asset_type = 'PH Stock' then 'PHP' else 'USD' end as quote_currency
from public.investments i;

grant select on public.investment_holdings to authenticated;
revoke all on public.investment_holdings from anon;

-- Make the Data API see the table (and the new view column) right away.
notify pgrst, 'reload schema';
