# CLAUDE.md — Kaha (formerly Tarsi Budget Tracker)

App name shown to users: **Kaha** (Cebuano for "box"). Logo: `public/kaha-logo.png`; favicon/app icons are
`src/app/favicon.ico`, `icon.png`, `apple-icon.png`. Internal ids keep the old name on purpose (cookie
`tarsi_display_currency`, storage keys, package name) so existing preferences survive.

Peso-first (₱ PHP) personal finance tracker modelled on the 9-tab "Tarsi Budget Tracker Replica" workbook.
Next.js 16 App Router + TypeScript + Tailwind v4, Supabase (Postgres, Auth, RLS, Storage), deployed on Vercel.

@AGENTS.md

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on http://localhost:3000 (needs `.env.local`) |
| `npm run lint` | ESLint (next/core-web-vitals + TypeScript) |
| `npm run typecheck` | `tsc --noEmit` (no generated types needed) |
| `npm test` | Unit tests: parser + calculator (`node --test`, Node ≥ 22.18) |
| `npm run test:db` | Applies all migrations + seed to in-process Postgres (PGlite) and tests RLS, views, RPCs |
| `npm run build` | Production build (works without env vars; pages then show a setup notice) |
| `npm run check` | All of the above, in CI order |
| `npm run db:login` / `db:link` / `db:status` / `db:push:dry` / `db:push` | Supabase CLI against the linked project (`--remote`); setup in `docs/production-checklist.md` |

## Next.js 16 rules that matter here

- **Cache Components is on** (`cacheComponents: true`, `partialPrefetching: true`). Anything that reads
  cookies (every Supabase call), `searchParams`, `usePathname`, or `new Date()` during render **must sit under
  `<Suspense>`**. Pattern used by every page: a sync default export renders the header + `<Suspense>` around an
  async `*Content` component that does the data work. Missing boundaries fail `next build`.
- `createClient()` in `lib/supabase/server.ts` calls `await io()` (from `next/cache`) before supabase-js runs: auth-js
  reads `Date.now()`, which otherwise fails runtime prerenders triggered by link prefetches. Keep it.
- `ActionForm` dispatches submits manually (no React 19 auto-reset), so input survives a validation error.
  Use `resetOnSuccess` to clear after a save; `SubmitButton` reads pending state from `ActionForm`'s context.
- Post-login redirects (`?next=`) go through `safeRedirectPath()` (`lib/safe-path.ts`); it blocks `//host` and `/\host`.
- Signed-in pages have an error boundary (`src/app/(app)/error.tsx`); data loaders throw rather than show ₱0.
- `lib/env.ts` normalizes `NEXT_PUBLIC_SUPABASE_URL` (strips `/rest/v1` etc.) and treats `.env.example`
  placeholders as unset, so `/` and `/login` show the setup notice instead of failing.
- Middleware is called **Proxy** now: `src/proxy.ts` → `src/lib/supabase/proxy.ts` refreshes the session and
  redirects signed-out users to `/login`. It is an optimistic check only; real auth is `requireUser()` + RLS.
- Page files may only export Next's allowed names (default, `metadata`, …). Shared constants go in `src/lib/`.
- Don't use the generated `PageProps`/`LayoutProps` globals; use `PagePropsWithSearch` from `src/lib/page-props.ts`
  so a clean `tsc --noEmit` passes without `next typegen`.
- Bundled docs: `node_modules/next/dist/docs/` (read before using unfamiliar APIs).

## Routes

| Route | File | Purpose |
| --- | --- | --- |
| `/` | `src/app/(app)/page.tsx` | Dashboard: 8 KPIs, Budget vs Actual chart, category summary, upcoming, recent |
| `/net-worth` | `src/app/(app)/net-worth/page.tsx` | Unified net worth in PHP: every wallet, holding, receivable and debt with original currency, rate + as-of, PHP value, gain (price vs peso), allocation, currency exposure, freshness pills |
| `/transactions` | `src/app/(app)/transactions/page.tsx` | Quick-add (Talk to Tarsi parser, calculator, paste helper, receipts), filters, search, pagination, CSV/JSON export |
| `/wallets` | `src/app/(app)/wallets/page.tsx` | Accounts by type, PHP rollups, card utilization + due badges |
| `/budgets` | `src/app/(app)/budgets/page.tsx` | Monthly limits per Needs / Wants / Savings group (optionally one category inside it) (`?month=YYYY-MM`), progress + status pills, copy last month |
| `/cashflow` | `src/app/(app)/cashflow/page.tsx` | Recurring bills/subscriptions/installments/income, Mark Paid, Postpone |
| `/goals` | `src/app/(app)/goals/page.tsx` | Savings: MONEY milestones (Margin, Optionality, Net assets, Equity rich, Your terms; math in `lib/money-milestones.ts`, cards in `components/goals/money-milestones.tsx`), then savings goals, monthly set-aside, contribute, archive (`?show=archived`) |
| `/debts` | `src/app/(app)/debts/page.tsx` | Debts owed + receivables (utang), partial repayments |
| `/investments` | `src/app/(app)/investments/page.tsx` | US stocks, PH stocks (PSE) & crypto, PHP valuation, allocation % |
| `/archive` | `src/app/(app)/archive/page.tsx` | Year in review (`?year=`): earned/spent/kept, verdicts, top categories and spots, month by month, vs last year; math in `lib/year-review.ts` (pure, tested), loaders in `lib/archive-data.ts`. "Save snapshot" (`actions/archive.ts`) freezes net worth/investments/goals into `year_snapshots` |
| `/tools` | `src/app/(app)/tools/page.tsx` | Tools hub; list lives in `src/lib/tools.ts` |
| `/tools/income-splitter` | `src/app/(app)/tools/income-splitter/page.tsx` | Split an income by % into needs/wants/savings (client-only, nothing saved; math in `lib/income-split.ts`) |
| `/settings` | `src/app/(app)/settings/page.tsx` | Profile/timezone, FX rates, categories, backups, reset/delete account |
| `/login` | `src/app/login/` | Password sign-in, sign-up, magic link |
| `/auth/callback` | `src/app/auth/callback/route.ts` | PKCE code exchange for email links |
| `/api/export` | `src/app/api/export/route.ts` | `?dataset=<table|all>&format=<csv|json>` (+ transaction filters) |

## Code map

- `src/lib/data.ts` — Data Access Layer: `requireUser()` (verifies JWT via `getClaims`, redirects), `getProfile()`,
  `getRefData()` (accounts/categories/subcategories/currencies), `getToday()` (user timezone). All `React.cache`d.
- `src/lib/actions/*.ts` — Server Actions (`"use server"`), one file per feature. Form actions have the signature
  `(prev: ActionResult | null, fd: FormData) => Promise<ActionResult>`; button actions take ids and are passed to
  `<ActionButton action={fn.bind(null, id)} />`. Validate with the readers in `actions/helpers.ts`
  (`str`, `num` (accepts calculator expressions), `uuid`, `date`, `oneOf`), wrap bodies in `run()`, finish with
  `refreshApp()` (`revalidatePath("/", "layout")`).
- `src/components/action-form.tsx` — `ActionForm` (inline errors, toast, auto-closes the enclosing `Dialog`),
  `SubmitButton`, `ActionButton`. `src/components/dialog.tsx` — native `<dialog>` modal with trigger.
- **Quick Add** (zero-friction entry): `QuickAddHost` (`src/components/quick-add/quick-add.tsx`) is mounted once in
  `(app)/layout.tsx` via `QuickAddLoader` (wallets, categories, last 150 entries; uses `unstable_rethrow`, renders
  nothing on failure). Open it with `openQuickAdd()` / `<QuickAddButton>` (a real link to `/transactions#add`, so it
  works before hydration or if the sheet failed) or the **N** key. Modes Expense/Income/Transfer post to
  `saveTransaction` (returns `data.id` for Undo); Buy posts to `logBuyOrder` (`actions/quick-add.ts`: Investment Buy
  tx + weighted-average holding update, fees included; `undoBuyOrder` restores it). Ranking, presets, smart-field and
  buy math: `lib/quick-add.ts` (pure, tested). One-tap wallets: `QUICK_WALLET_PRESETS` → `addPresetWallets`.
- `ActionForm`/`ActionButton` run actions through `safeAction()`: a thrown error (offline, deploy) becomes an inline
  error instead of the error boundary. `ActionResult` may carry `data`; toasts accept an action button (Undo).
- `src/lib/parser.ts` — offline "Talk to Tarsi" rule-based parser. No imports, unit-tested in `parser.test.ts`.
- Live crypto prices: `lib/coingecko.ts` (server-only fetch, Demo key in `x-cg-demo-api-key` header) +
  `lib/crypto-prices.ts` (pure, tested). `refreshCryptoPrices(onlyIfStale)` in `actions/investments.ts`;
  `CryptoAutoRefresh` re-prices Crypto holdings older than 15 min on /investments and /. Lookup is by ticker
  symbol (CoinGecko picks the top-market-cap coin for a symbol); never writes a 0/invalid price.
- PH stock prices: shared table `"market_quotes_PSEI"` (symbol, quote_date, close_value PHP; read-only for
  signed-in users). `lib/pse-quotes.ts` (pure, tested) + `refreshPsePrices(auto)`; `PriceAutoRefresh` runs crypto
  and PSE refreshes on /investments and /. A newer quote replaces the price; a price typed in after the latest
  quote is kept. `asset_type = 'PH Stock'` is priced in PHP: its `*_usd` price columns hold pesos and
  `fx_rate_usd_to_php` is pinned to 1 (check constraint); the view's `*_usd` totals are null for it and
  `quote_currency` says which currency the prices are in. Use `quoteCurrency()` from `lib/constants.ts`.
- `src/lib/calc.ts` — safe arithmetic evaluator (no `eval`). `src/lib/finance.ts` — KPI + summary math.
- `src/lib/dates.ts` — ISO-date helpers with UTC math; "today" comes from the profile timezone (default Asia/Manila).
- `src/lib/database.types.ts` — hand-written DB types in `supabase gen types` shape. **Update it with every migration.**
- Supabase clients: `lib/supabase/server.ts` (per request), `client.ts` (browser singleton), `admin.ts`
  (service role, server-only, used only by "Delete my account").

## Database (`supabase/migrations/`)

Run in filename order. PHP is the base currency; every money column is `numeric`; `amount_php` and investment
valuations are **generated columns**.

| Table | Key points |
| --- | --- |
| `profiles` | 1:1 with `auth.users`; `display_name`, `timezone` |
| `config_currencies` | Per-user FX table, PK `(user_id, code)`. PHP row locked at 1.00 (trigger) and undeletable (RLS). Seeded: PHP, USD, SGD, EUR, JPY. `rate_as_of` + `rate_source` (`api`/`manual`): `fetchLatestRates` stamps the provider's time; any other rate change is stamped now/manual by trigger |
| `accounts` | `account_type` Cash/Bank/E-Wallet/Credit Card/Investment/Other; card fields `credit_limit`, `statement_day`, `due_day`, `billed_amount`; `opening_balance`; archive via `is_archived` |
| `categories`, `subcategories` | Parent/child, `kind` expense/income; expense categories have `budget_group` Needs/Wants/Savings (default by name, trigger) |
| `transactions` | 8 `tx_type`s, `status` Paid/Planned/Pending, `fx_rate_used`, generated `amount_php`, `receipt_url` (Storage path), optional links `recurring_item_id`, `debt_id`, `investment_id` |
| `budgets` | Monthly (first-of-month `month`) limit per `budget_group`; `category_id` null = whole group, else one category (its group follows the category), optional subcategory; unique per scope. Totals: `groupTotals()` in `lib/budget-groups.ts` (no double counting) |
| `recurring_items` | Bill/Subscription/Installment/Income, `frequency` (incl. `Days of month` + `days_of_month`, e.g. 15th & 30th), `pay_early` (weekend/PH holiday → working day before), `end_date`, `nominal_due_date` (unadjusted date the next one is computed from), `next_due_date`, `installments_total/remaining`, status Upcoming/Paid/Postponed. Schedule math: `lib/schedule.ts` ⇄ SQL `next_schedule_date` / `working_day_on_or_before` / `is_ph_holiday` (migration `20261229000100`; keep in sync, both tested) |
| `savings_goals` | target, saved, target date, status Active/Archived/Completed (auto-complete trigger) |
| `debts_receivables` | `direction` Debt Owed/Receivable; generated `remaining_balance` and `status` Open/Settled |
| `investments` | ticker, `asset_type` US Stock/Crypto/PH Stock, prices in USD (PHP for PH Stock, rate 1), `fx_rate_usd_to_php` = **cost rate (when bought)**; the table's generated PHP columns use it, but read values from the `investment_holdings` view |
| `year_snapshots` | Archive: one row per user per year (`unique (user_id, year)`), `data` jsonb = `SnapshotData` (read with `parseSnapshot`), `saved_at`; upsert to re-save |
| `market_quotes_PSEI` | Shared PSE closes (no `user_id`): `symbol`, `quote_date`, `close_value`, `currency`; select-only for `authenticated` |

**Views** (all `security_invoker`, so RLS applies): `account_balances` (balance in account currency + PHP,
utilization), `budget_status` (actual = Paid Expense `amount_php` in month for the category, or in every category of the group; the Savings group also counts Paid Investment Buy and is a target, so always On Track; Near Limit ≥ 80 %, Over Budget > 100 %),
`savings_goal_progress` (`required_monthly` = remaining ÷ months left incl. current month), `investment_holdings`
(**value at today's USD rate from `config_currencies`**, cost at the holding's cost rate, `price_gain_php` + `fx_gain_php`,
gain %, allocation %, `quote_currency`, `fx_rate_current`, `fx_rate_as_of`).

**One valuation rule** (migration `20261223000100_unified_php_valuation.sql`): every foreign amount is worth
amount × today's rate for its currency, everywhere. `lib/net-worth.ts` (pure, tested) builds the unified view and
judges freshness (FX > 24 h, PSE close > 4 days, live crypto > 15 min, hand-entered prices > 7 days); stamp values
with `<AsOf>` (`components/as-of.tsx`). `PriceAutoRefresh fxStale` re-fetches rates in use once they're 12 h old.
Pages also re-value holdings in code with `revalueHoldings()` (`lib/display.ts`, same math as the view), so
they're right even on a database that hasn't run the migration.

**Show values as** (display currency): Settings → "Show values as" (PHP, your currencies, "Add a currency" =
`addCurrency`, which fetches name/symbol/rate). Stored in the `tarsi_display_currency` cookie (no migration);
`getDisplay()` in `lib/data.ts` returns a `Display` (`d.money(php)`) used by Dashboard, Net worth, Investments and
Wallets totals. Everything is still stored and calculated in PHP; only display converts.

**RPCs** (`security invoker`): `mark_recurring_paid`, `postpone_recurring`, `log_debt_repayment`,
`contribute_to_goal`, `ensure_my_profile`. `take_rate_limit(bucket, max, window_seconds)` is `security definer`
on purpose: it only counts against `auth.uid()`, and the `rate_limits` table has no client grants, so users can't
reset their own counters. Use it via `takeRateLimit(supabase, LIMITS.x)` (`lib/rate-limit.ts`; fails open before
the migration). `bootstrap_user` is `security definer` and **not** callable by clients;
the `on_auth_user_created` trigger runs it on signup.

**Balance sign convention** (keep `txSign()` in `lib/constants.ts` in sync with the view): Income, Repayment,
Investment Sell add to `account_id`; everything else subtracts. Transfer and Debt Payment also add to
`to_account_id`. Only `status = 'Paid'` affects balances. Credit cards carry negative balances when owed.

**Financial integrity rules** (migration `20261220000100_integrity_fixes.sql`, tests in `db.test.mjs`):
- Editing/deleting a transaction linked to a debt (`debt_id`, Debt Payment/Repayment, Paid) adjusts
  `debts_receivables.repaid_amount` via the `transactions_sync_debt_repaid` trigger. Inserts are counted by
  `log_debt_repayment` itself. A linked repayment can't change currency.
- `mark_recurring_paid(…, p_expected_due_date)` rejects a second payment for the same due date and items already
  Paid. `markRecurringPaid` falls back to the 4-arg call on `PGRST202` (database not yet migrated).
- Archived accounts are excluded from KPIs and wallet totals, so `setAccountArchived` refuses a non-zero balance.
- `ActionForm` ignores a second submit while one is in flight (no duplicate transactions on double-click).
- Supabase returns at most 1000 rows per request: totals and exports use `fetchAll()`
  (`lib/supabase/fetch-all.ts`, paged `.range()` with a unique `order`). Never rely on `.limit(n > 1000)`.
- **Goals kept in a wallet follow its balance** (`lib/goal-wallets.ts`, pure + tested): `linkGoalsToWallets()` sets
  `current_saved` = the wallet's live `balance_php` and recomputes remaining/progress/monthly/status, on /goals and the
  dashboard. Goals sharing a wallet split it (by target date, no double counting). Add money / Withdraw on a linked
  goal = a Paid Transfer from/to another wallet (no `contribute_to_goal`); `walletGoals(…, write)` in
  `actions/goals.ts` then syncs the stored `current_saved`. Goals with no wallet keep a hand-kept amount via the RPC.
- Unlinked by design: editing or deleting a goal's Transfer doesn't change the goal's saved amount; editing an Investment Buy transaction doesn't
  change holdings; deleting a Mark Paid transaction doesn't roll back the due date.

**Security hardening** (`docs/production-checklist.md`):
- Headers come from `src/lib/security-headers.ts` (via `next.config.ts`): clickjacking/nosniff/HSTS/etc. enforced,
  full CSP report-only → `/api/csp-report` logs `[csp]` lines. Flip `ENFORCE_FULL_CSP` once logs are quiet. A new
  external origin (script, image, API called from the browser) must be added to `fullCsp()`.
- Reset data / Delete account call `confirmIdentity()` (`lib/reauth.ts`): password re-check with a throwaway
  non-persisted client, or a sign-in within 10 min (`amr` claim) for email-link accounts.
- Actions that call external APIs take a per-user rate limit (`LIMITS` in `lib/rate-limit.ts`).

### RLS rules

- RLS enabled on every table. `authenticated` may select/insert/update/delete only rows where
  `user_id = auth.uid()` (`profiles`: `id = auth.uid()`, no delete). `anon` has no grants at all.
- `user_id` defaults to `auth.uid()`; RLS `with check` still enforces it.
- Child rows reference parents through composite `(id, user_id)` foreign keys, so a user can't attach a
  transaction to another user's account/category even with a forged id.
- Storage bucket `receipts` is private; objects must live under `<user_id>/…`; a check constraint keeps
  `transactions.receipt_url` inside the owner's folder. Viewing uses 60-second signed URLs.

### Adding a migration

1. New file `supabase/migrations/<yyyymmddhhmmss>_<name>.sql` (never edit applied migrations in production).
2. Add RLS + grants for any new table; use `security_invoker` on views.
3. Update `src/lib/database.types.ts`, then extend `supabase/tests/db.test.mjs` and run `npm run test:db`.

## Conventions

- Money: display with `formatMoney`/`formatPHP` (`₱1,234.56`); never float-sum in SQL-facing code without
  `round2`. Always show PHP equivalents for foreign-currency amounts.
- Status is never color-only: use `StatusPill` (icon + label). Chart colors use the CSS vars `--series-1/2`
  (validated light/dark steps) — see `src/app/globals.css`.
- Mobile-first: bottom nav < `lg`, sidebar ≥ `lg`. Theme via `next-themes` (`.dark` class).
- Secrets: only `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`; legacy
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` still accepted) reach the browser. `SUPABASE_SECRET_KEY` (or legacy
  `SUPABASE_SERVICE_ROLE_KEY`), `FX_API_KEY` and `COINGECKO_API_KEY` are server-only (`fxApiKey()`, `coingeckoApiKey()`); all env reads go through `src/lib/env.ts`. `siteUrl()` falls back to Vercel's system URLs. Never commit `.env*` (except `.env.example`).
- Branches: `feat/*`, `fix/*`, `chore/*`; run `npm run check` before opening a PR.
