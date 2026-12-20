-- =============================================================================
-- Display currency preference (Settings → Currencies → "Show investments in").
-- Values are still stored and calculated in PHP; this only chooses the currency
-- the Investments page shows them in, converted with config_currencies rates.
-- Additive, safe to run more than once. The existing profiles RLS policies
-- (select/update own row) already cover the new column.
-- =============================================================================

alter table public.profiles
  add column if not exists display_currency text not null default 'PHP';

alter table public.profiles drop constraint if exists profiles_display_currency_format;
alter table public.profiles add constraint profiles_display_currency_format
  check (display_currency ~ '^[A-Z]{3}$');

notify pgrst, 'reload schema';
