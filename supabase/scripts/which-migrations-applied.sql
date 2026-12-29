-- READ-ONLY. Paste into Supabase → SQL Editor and run.
-- Shows which of this repo's migrations are already in the database (they were pasted by hand
-- before the Supabase CLI was set up), so the CLI history can be repaired to match:
--   npx supabase migration repair --status applied <version> [<version> ...]
-- for every row with applied = true. Rows with applied = false are applied by `npm run db:push`.
select version, name, applied
from (values
  ('20261219000100', 'core_schema',            to_regclass('public.transactions') is not null),
  ('20261219000200', 'rls_policies',           coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.transactions')), false)),
  ('20261219000300', 'views_functions',        to_regclass('public.account_balances') is not null),
  ('20261219000400', 'storage_receipts',       exists (select 1 from storage.buckets where id = 'receipts')),
  ('20261220000100', 'integrity_fixes',        exists (select 1 from pg_trigger where tgname = 'transactions_sync_debt_repaid')),
  ('20261221000100', 'psei_quotes',            exists (select 1 from pg_policies where policyname = 'market_quotes_psei_read_signed_in')),
  ('20261223000100', 'unified_php_valuation',  exists (select 1 from pg_trigger where tgname = 'trg_config_currencies_stamp_rate')),
  ('20261224000100', 'budget_groups',          exists (select 1 from pg_trigger where tgname = 'budgets_follow_category_group')),
  ('20261227000100', 'rate_limits',            to_regclass('public.rate_limits') is not null),
  ('20261229000200', 'year_snapshots',         to_regclass('public.year_snapshots') is not null),
  ('20261229000100', 'recurring_schedule',     exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'recurring_items' and column_name = 'days_of_month'))
) as m(version, name, applied)
order by version;
