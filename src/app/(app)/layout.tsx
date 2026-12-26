import { LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ActiveBottomNav, ActiveSidebarLinks, BottomNav, SidebarLinks } from "@/components/nav";
import { QuickAddHost } from "@/components/quick-add/quick-add";
import { QuickAddButton } from "@/components/quick-add/quick-add-button";
import { SetupNotice } from "@/components/setup-notice";
import { ThemeToggle } from "@/components/theme";
import { Skeleton } from "@/components/ui";
import { signOut } from "@/lib/actions/settings";
import { getProfile, getRefData, getToday, requireUser } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/env";
import { toTxRef } from "@/lib/tx-ref";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
      <span aria-hidden className="flex size-9 items-center justify-center rounded-2xl bg-tile text-sm font-bold text-tile-fg">
        ₱
      </span>
      <span>
        Tarsi<span className="text-brand">.</span>
      </span>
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
          className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-text"
        >
          <LogOut aria-hidden className="size-4" />
        </button>
      </form>
    </div>
  );
}

/**
 * Loads what Quick Add needs (wallets, categories, recent entries for presets)
 * once for every signed-in page. If anything fails it renders nothing: the +
 * buttons then simply open the full form on /transactions.
 */
async function QuickAddLoader() {
  const props = await loadQuickAdd();
  return props ? <QuickAddHost {...props} /> : null;
}

async function loadQuickAdd() {
  try {
    const { supabase, userId } = await requireUser();
    const [ref, today, recent, holdings] = await Promise.all([
      getRefData(),
      getToday(),
      supabase
        .from("transactions")
        .select("tx_type, amount, currency_code, account_id, to_account_id, category_id, subcategory_id, description")
        .order("tx_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(150),
      supabase.from("investments").select("ticker, asset_type"),
    ]);
    return {
      data: toTxRef(ref, today, userId),
      recent: (recent.data ?? []).map((t) => ({ ...t, amount: Number(t.amount) })),
      holdings: holdings.data ?? [],
    };
  } catch (e) {
    unstable_rethrow(e);
    console.error("Quick Add unavailable", e);
    return null;
  }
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
        <p className="rounded-2xl bg-brand-soft px-3 py-2.5 text-[11px] font-medium text-brand">Amounts in ₱ PHP unless noted.</p>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 bg-bg/85 px-4 backdrop-blur sm:px-6">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-1">
            <QuickAddButton
              label="Quick add (N)"
              className="mr-1 hidden items-center gap-1.5 rounded-full bg-cta px-4 py-2 text-sm font-semibold text-cta-fg shadow-sm hover:brightness-110 lg:inline-flex"
            >
              <Plus aria-hidden className="size-4" /> Add
              <kbd className="rounded-md border border-current/30 px-1 text-[10px] opacity-80">N</kbd>
            </QuickAddButton>
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="h-8 w-24" />}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-28 sm:px-6 lg:pb-12">{children}</main>
      </div>

      <Suspense fallback={<BottomNav pathname={null} />}>
        <ActiveBottomNav />
      </Suspense>
      <Suspense fallback={null}>
        <QuickAddLoader />
      </Suspense>
    </div>
  );
}
