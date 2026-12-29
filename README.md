# Kaha

*Kaha* is Cebuano for "box": a peso-first money box. (Formerly Tarsi Budget Tracker.)

A responsive, peso-first (₱ PHP) personal finance and budget tracker with multi-currency FX support, modelled on
the 9-tab Tarsi Budget Tracker Replica workbook: Config/Currencies, Wallets, Categories, Transactions, Budgets,
Cashflow, Savings Goals, Debts & Receivables, and Investments.

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4) · Supabase (Postgres, Auth, Row Level Security,
Storage) · Vercel · GitHub Actions.

## Features

- **Dashboard:** total assets, liabilities, net worth, investments, monthly income/expenses/net cashflow, and
  savings-goal progress, plus a Budget vs. Actual chart, a category breakdown, upcoming bills and recent activity.
- **Transactions:** fast logging with **Talk to Tarsi**, an offline phrase parser (`Grab 320 GCash`,
  `Salary 30k BPI`, pasted GCash/bank SMS). Also a quick calculator (`320+45*2`), clipboard paste and
  duplicate/copy helpers, receipt uploads, filters and search, and CSV/JSON export.
- **Wallets:** cash, banks (BPI, BDO, UnionBank…), e-wallets (GCash, Maya…) and credit cards, with live PHP
  rollups, card utilization and due-date badges.
- **Budgets:** monthly category/subcategory limits with On Track / Near Limit / Over Budget status, plus
  "copy last month".
- **Cashflow:** bills, subscriptions, 0% installments and expected income, with one-click **Mark Paid** (which
  can log a linked transaction) and **Postpone**.
- **Goals:** targets with the required monthly set-aside, contributions, and archiving.
- **Debts & Utang:** loans you owe and receivables, with partial repayments linked to wallets.
- **Investments:** US stocks and crypto priced in USD and valued in PHP, with gain/loss and allocation %.
- **Settings:** FX rates (manual or fetched), categories, full JSON backup and per-table CSV, data reset, and
  account deletion.
- Light and dark themes. Mobile bottom navigation, desktop sidebar.

## Local development

```bash
npm install
cp .env.example .env.local     # fill in your Supabase URL + publishable key
npm run dev                    # http://localhost:3000
```

Database setup is described below. Run `npm run check` before pushing: it runs lint, typecheck, unit tests,
database tests and a production build.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. **Migrations:** with the bundled CLI, `npm run db:login`, `npm run db:link`, then `npm run db:push`
   (see `docs/production-checklist.md` if some were already pasted into the SQL Editor by hand).
3. **Auth → Providers:** enable **Email**. Confirm-email can stay on.
4. **Auth → URL Configuration:** set **Site URL** to your app URL. Add `http://localhost:3000/auth/callback`
   and `https://<your-app>.vercel.app/auth/callback` to **Redirect URLs**.
5. **Storage:** migration `…400_storage_receipts.sql` creates the private `receipts` bucket and its policies.
   Check that it appears under Storage.
6. **Sample data (optional):** sign up once in the app, set `v_email` in `supabase/seed.sql` to that email, then
   run it in the SQL Editor. All sample rows are tagged `[SAMPLE]`.
7. **Project Settings → API Keys:** copy the project URL, the **publishable** key (`sb_publishable_…`) and a
   **secret** key (`sb_secret_…`, or the legacy service_role key) into your env vars.

## Deploying to Vercel

1. Push the repository to GitHub and import it in Vercel. The framework preset is Next.js.
2. Add these environment variables for Production and Preview:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`; legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` also works)
   - `SUPABASE_SECRET_KEY` (server-only; legacy `SUPABASE_SERVICE_ROLE_KEY` also works)
   - `NEXT_PUBLIC_SITE_URL` (optional: only for a custom domain, Production only; otherwise Vercel's URLs are used)
   - `FX_API_KEY` (optional)
   - `COINGECKO_API_KEY` (optional, server-only: live crypto prices)
3. Deploy, then add the production `/auth/callback` URL to Supabase's Redirect URLs.

## Project layout

```
src/app/(app)/        signed-in pages (dashboard, transactions, wallets, budgets, cashflow, goals, debts, investments, settings)
src/app/login/        auth UI          src/app/auth/callback/  email-link handler
src/app/api/export/   CSV/JSON export  src/proxy.ts            session refresh + auth redirect
src/lib/actions/      Server Actions   src/lib/parser.ts       Talk to Tarsi parser
supabase/migrations/  schema + RLS     supabase/seed.sql       sample data
supabase/tests/       database tests (PGlite)
```

`CLAUDE.md` documents the schema, RLS rules and conventions in detail.

## Security notes

Production settings (Supabase Auth, SMTP, Vercel variables, header rollout) are in
[`docs/production-checklist.md`](docs/production-checklist.md).

- Row Level Security on every table. Composite `(id, user_id)` foreign keys stop cross-user references, and
  `anon` has no table grants.
- Receipts are private and per-user. The app shows them through 60-second signed URLs.
- The service role key is used in a single place: deleting the signed-in user's own account. It never reaches
  the browser.
