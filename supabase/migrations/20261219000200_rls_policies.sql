-- =============================================================================
-- Row Level Security: strict per-user isolation.
-- Every table: RLS enabled; the `authenticated` role may only see and
-- write rows where user_id = auth.uid(). `anon` gets nothing.
-- `(select auth.uid())` is wrapped in a sub-select so Postgres evaluates it once
-- per statement instead of once per row (Supabase performance guidance).
-- =============================================================================

-- profiles uses `id` as the owner column ---------------------------------------
alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- No delete policy: profiles go away only when the auth user is deleted (cascade).

-- Every other table uses `user_id` -------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'config_currencies', 'accounts', 'categories', 'subcategories', 'transactions',
    'budgets', 'recurring_items', 'savings_goals', 'debts_receivables', 'investments'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))',
      t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))',
      t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))',
      t || '_delete_own', t);
  end loop;
end;
$$;

-- The base currency row cannot be deleted (other rows would lose their FX base).
drop policy "config_currencies_delete_own" on public.config_currencies;
create policy "config_currencies_delete_own" on public.config_currencies
  for delete to authenticated using (user_id = (select auth.uid()) and code <> 'PHP');

-- Least-privilege grants: anon has no table access at all.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
