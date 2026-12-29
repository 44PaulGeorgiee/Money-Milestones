-- =============================================================================
-- Archive: one saved snapshot per user per year ("Year in review").
-- The review itself is computed live from transactions; the snapshot freezes
-- what can't be recomputed later (net worth, investments, debts and goals on
-- the day it was saved) plus the review totals at that time. Re-saving a year
-- replaces its snapshot.
-- =============================================================================

create table if not exists public.year_snapshots (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year      integer not null check (year between 2000 and 2100),
  data      jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 65536),
  saved_at  timestamptz not null default now(),
  unique (user_id, year)
);

alter table public.year_snapshots enable row level security;

create policy "year_snapshots_select_own" on public.year_snapshots
  for select to authenticated using (user_id = (select auth.uid()));
create policy "year_snapshots_insert_own" on public.year_snapshots
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "year_snapshots_update_own" on public.year_snapshots
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "year_snapshots_delete_own" on public.year_snapshots
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.year_snapshots from anon;
grant select, insert, update, delete on public.year_snapshots to authenticated;
