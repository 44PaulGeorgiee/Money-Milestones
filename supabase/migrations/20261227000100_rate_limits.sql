-- =============================================================================
-- Per-user rate limits for actions that call paid or quota-limited APIs
-- (exchange rates, CoinGecko) and for password re-checks before Reset / Delete.
--
-- Fixed-window counter in Postgres: free, shared by every Vercel instance, no
-- extra service. Clients can't read or reset the counters (no table grants);
-- they can only call take_rate_limit(), which always counts against the
-- caller's own auth.uid().
-- =============================================================================

create table if not exists public.rate_limits (
  user_id       uuid not null references auth.users (id) on delete cascade,
  bucket        text not null check (length(bucket) between 1 and 64),
  window_start  timestamptz not null default now(),
  hits          integer not null default 0 check (hits >= 0),
  primary key (user_id, bucket)
);

alter table public.rate_limits enable row level security;
-- No policies and no grants: only take_rate_limit() (security definer) touches it.
revoke all on public.rate_limits from public, anon, authenticated;

-- Counts one hit for the caller in `p_bucket`. Returns 0 when allowed, otherwise
-- the seconds until the window resets (the hit is still counted, so hammering
-- doesn't help).
create or replace function public.take_rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r public.rate_limits;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit' using errcode = '22023';
  end if;

  insert into public.rate_limits as rl (user_id, bucket, window_start, hits)
  values (uid, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update set
    window_start = case when rl.window_start <= now() - make_interval(secs => p_window_seconds) then now() else rl.window_start end,
    hits         = case when rl.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else rl.hits + 1 end
  returning * into r;

  if r.hits <= p_max then
    return 0;
  end if;
  return greatest(1, ceil(extract(epoch from (r.window_start + make_interval(secs => p_window_seconds) - now())))::integer);
end;
$$;

revoke all on function public.take_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.take_rate_limit(text, integer, integer) to authenticated;
