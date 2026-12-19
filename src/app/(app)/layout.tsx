import { LogOut } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ActiveBottomNav, ActiveSidebarLinks, BottomNav, SidebarLinks } from "@/components/nav";
import { ThemeToggle } from "@/components/theme";
import { Skeleton } from "@/components/ui";
import { signOut } from "@/lib/actions/settings";
import { getProfile, requireUser } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/env";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <span aria-hidden className="flex size-8 items-center justify-center rounded-xl bg-brand text-sm font-bold text-brand-fg">
        ₱
      </span>
      <span>Tarsi</span>
    </Link>
  );
}

async function UserMenu() {
  const [{ email }, profile] = await Promise.all([requireUser(), getProfile()]);
  const name = profile?.display_name || email || "You";
  return (
    <div className="flex items-center gap-2">
      <span className="hidden max-w-40 truncate text-sm text-muted sm:inline" title={email ?? undefined}>
        {name}
      </span>
      <form action={signOut}>
        <button
          type="submit"
          aria-label="Sign out"
          title="Sign out"
          className="rounded-xl p-2 text-muted hover:bg-surface-2 hover:text-text"
        >
          <LogOut aria-hidden className="size-4" />
        </button>
      </form>
    </div>
  );
}

function SetupNotice() {
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-semibold">Connect Supabase to get started</h1>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>
          Copy <code>.env.example</code> to <code>.env.local</code>.
        </li>
        <li>
          Fill in <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> from your
          Supabase project&apos;s API settings.
        </li>
        <li>
          Run the SQL files in <code>supabase/migrations/</code> in order, then restart <code>npm run dev</code>.
        </li>
      </ol>
    </main>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupNotice />;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-border bg-surface px-3 py-5 lg:flex">
        <div className="px-2">
          <Logo />
        </div>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto">
          <Suspense fallback={<SidebarLinks pathname={null} />}>
            <ActiveSidebarLinks />
          </Suspense>
        </nav>
        <p className="px-3 text-[11px] text-muted">Amounts in ₱ PHP unless noted.</p>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-bg/90 px-4 backdrop-blur sm:px-6">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="h-8 w-24" />}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-28 sm:px-6 lg:pb-10">{children}</main>
      </div>

      <Suspense fallback={<BottomNav pathname={null} />}>
        <ActiveBottomNav />
      </Suspense>
    </div>
  );
}
