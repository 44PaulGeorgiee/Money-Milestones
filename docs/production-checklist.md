# Production checklist (free tier)

Settings that live outside the code: Supabase, Vercel and the migration history.
Everything here works on the **Supabase Free** and **Vercel Hobby** plans. Where a feature
needs a paid plan, the item says so and gives the free alternative.

Do the sections in order. Each ends with how to check it worked.

---

## 1. Migrations: link the CLI and repair the history

Migrations were pasted into the SQL Editor by hand, so Supabase has no record of which
ones ran. The CLI (`supabase`, installed as a dev dependency) keeps that record in
`supabase_migrations.schema_migrations`, so from now on `npm run db:push` applies only
what's missing, in order.

1. **Log in and link** (once per computer). You need a personal access token (the login
   opens the browser) and the **database password** (Dashboard → Project Settings → Database;
   reset it there if you don't have it).

   ```sh
   npm run db:login
   npm run db:link        # asks for the database password
   ```

2. **Find what's already applied.** In Dashboard → SQL Editor, run
   `supabase/scripts/which-migrations-applied.sql`. It only reads.

3. **Record those as applied** (only rows where `applied = true`), for example:

   ```sh
   npx supabase migration repair --remote --status applied 20261219000100 20261219000200 20261219000300 20261219000400 20261220000100 20261221000100
   ```

4. **Preview, then apply the rest:**

   ```sh
   npm run db:push:dry    # lists what would run; nothing changes
   npm run db:push
   ```

**Check:** `npm run db:status` shows every migration with both a Local and a Remote
version, and the SQL check from step 2 shows `applied = true` on every row.

> Before pushing to a database with real data, download a backup in Settings → Backups
> (Free projects have no point-in-time recovery).

---

## 2. Supabase Auth settings (Dashboard → Authentication)

| Where | Setting | Why |
| --- | --- | --- |
| URL Configuration → **Site URL** | `https://<your-app>.vercel.app` (or your domain) | Default target of email links |
| URL Configuration → **Redirect URLs** | `http://localhost:3000/**`, `https://<your-app>.vercel.app/**`, and for previews `https://*-<your-vercel-team>.vercel.app/**` | The app sends links to `/auth/callback`; anything not listed is refused |
| Providers → Email | **Confirm email: on**, **Secure email change: on** | Proves ownership of the address |
| Providers → Email → Password | **Minimum length: 8** (matches the app's sign-up form). Requirements: leave at "no required characters" | NIST SP 800-63B and OWASP: length beats composition rules |
| Providers → Email → **Leaked password protection** | On, **Pro plan only**. On Free, the length rule above is the substitute | Blocks passwords from known breaches |
| **Emails → SMTP Settings** | Use your own SMTP. Free options: [Resend](https://resend.com) (3,000/month), [Brevo](https://www.brevo.com) (300/day) | Supabase's built-in email is for testing only: about 2 emails an hour, and only to your project's team members. Real users won't get sign-up links without this |
| Rate Limits | Keep the defaults; after SMTP is set, emails can go to ~30/hour | Throttles sign-up and link spam |
| Attack Protection → CAPTCHA | Optional: Cloudflare Turnstile (free). Needs a small code change on `/login` | Stops sign-up bots if they show up |

**Check:** sign up with a fresh address on the production site. The email arrives, the link
opens `https://<your-app>/auth/callback…`, and you land signed in on the dashboard. A
8-character password is accepted and a 6-character one is refused.

---

## 3. Vercel (Project → Settings)

**Environment Variables**

| Name | Environments | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Production, Preview, Development | |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production, Preview, Development | `sb_publishable_…` |
| `SUPABASE_SECRET_KEY` | Production (and Preview only if you test account deletion there) | Mark **Sensitive** |
| `FX_API_KEY` | Production, Preview | Optional. Mark **Sensitive**. Without it the free open.er-api.com is used |
| `COINGECKO_API_KEY` | Production, Preview | Optional. Mark **Sensitive** |
| `NEXT_PUBLIC_SITE_URL` | **Production only**, and only with a custom domain | Without it, the app uses Vercel's own production and preview URLs automatically |

- **System Environment Variables → "Automatically expose"**: keep it on (default). The app reads
  `VERCEL_ENV`, `VERCEL_PROJECT_PRODUCTION_URL` and `VERCEL_BRANCH_URL` from it.
- **Deployment Protection → Vercel Authentication**: on for Preview deployments (free on
  Hobby), so preview URLs aren't public.
- After changing a variable, **redeploy**; variables are read at build time.

> Vercel Hobby is for personal, non-commercial use. If Tarsi starts charging, move to Pro.

**Check:** on the deployed site, browser devtools → Network → the document request shows
`X-Frame-Options: DENY` and `Content-Security-Policy-Report-Only`. Or use
<https://securityheaders.com> on your URL (expect an A).

---

## 4. Security headers rollout

Set in `next.config.ts` from `src/lib/security-headers.ts`.

- **Enforced now:** no framing (clickjacking), `nosniff`, referrer policy, permissions policy,
  HSTS, and the low-risk CSP parts (`frame-ancestors`, `object-src`, `base-uri`, `form-action`).
- **Report-only:** the full Content-Security-Policy. Violations show in Vercel → Logs as
  `[csp] …` lines (from `/api/csp-report`) and don't block anything.
- **Switch to enforced** when the logs have been quiet for 1–2 weeks of normal use: set
  `ENFORCE_FULL_CSP = true` in `src/lib/security-headers.ts` and deploy.

---

## 5. What's rate-limited (code, no setup)

Per user, counted in the `rate_limits` table (migration `20261227000100_rate_limits.sql`):

| Action | Limit |
| --- | --- |
| Rates "Update now", "Add a currency" | 6 per 10 minutes |
| Automatic rate refresh on page load | 1 per hour |
| Crypto "Refresh prices" | 6 per 5 minutes |
| Automatic crypto refresh on page load | 4 per 15 minutes |
| Password checks before Reset data / Delete account | 5 per 15 minutes |

Until the migration runs, the limits are skipped (the app keeps working) and each skipped check
logs `[rate-limit] …` to Vercel → Logs.
