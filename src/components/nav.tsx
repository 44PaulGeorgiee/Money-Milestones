"use client";

import {
  Archive,
  ArrowLeftRight,
  CalendarClock,
  HandCoins,
  LayoutDashboard,
  LineChart,
  MoreHorizontal,
  PiggyBank,
  Plus,
  Scale,
  Settings,
  Target,
  Wrench,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { QuickAddButton } from "./quick-add/quick-add-button";
import { cx } from "./ui";

type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/net-worth", label: "Net worth", icon: Scale },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/wallets", label: "Wallets", icon: Wallet },
  { href: "/budgets", label: "Budgets", icon: PiggyBank },
  { href: "/cashflow", label: "Cashflow", icon: CalendarClock },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/debts", label: "Debts", icon: HandCoins },
  { href: "/investments", label: "Investments", icon: LineChart },
  { href: "/archive", label: "Archive", icon: Archive },
  { href: "/tools", label: "Tools", icon: Wrench },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_PRIMARY = ["/", "/transactions", "/budgets"];

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarLinks({ pathname }: { pathname: string | null }) {
  return (
    <ul className="space-y-0.5">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold transition",
                active ? "bg-tile text-tile-fg shadow-sm" : "text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** usePathname must render under Suspense with Cache Components. */
export function ActiveSidebarLinks() {
  return <SidebarLinks pathname={usePathname()} />;
}

export function BottomNav({ pathname }: { pathname: string | null }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const primary = NAV_ITEMS.filter((i) => MOBILE_PRIMARY.includes(i.href));
  const more = NAV_ITEMS.filter((i) => !MOBILE_PRIMARY.includes(i.href));
  const moreActive = more.some((i) => isActive(pathname, i.href));

  const tab = (item: NavItem) => {
    const active = isActive(pathname, item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        onClick={() => setMoreOpen(false)}
        className={cx(
          "flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] font-semibold",
          active ? "text-brand" : "text-muted",
        )}
      >
        <Icon aria-hidden className="size-5" />
        {item.label === "Transactions" ? "Activity" : item.label === "Dashboard" ? "Home" : item.label}
      </Link>
    );
  };

  return (
    <>
      {moreOpen ? (
        <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMoreOpen(false)} aria-hidden />
      ) : null}
      {moreOpen ? (
        <div
          id="more-menu"
          className="fixed inset-x-3 bottom-[4.75rem] z-40 grid grid-cols-3 gap-1.5 rounded-3xl border border-border bg-surface p-2 shadow-xl lg:hidden"
        >
          {more.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setMoreOpen(false)}
              aria-current={isActive(pathname, href) ? "page" : undefined}
              className={cx(
                "flex flex-col items-center gap-1 rounded-2xl px-2 py-3 text-xs font-semibold",
                isActive(pathname, href) ? "bg-tile text-tile-fg" : "hover:bg-surface-2",
              )}
            >
              <Icon aria-hidden className="size-5" />
              {label}
            </Link>
          ))}
        </div>
      ) : null}
      <nav
        aria-label="Primary"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 flex items-end border-t border-border bg-surface/95 px-1 pt-1 backdrop-blur lg:hidden"
      >
        {primary.slice(0, 2).map(tab)}
        <QuickAddButton
          label="Add transaction"
          className="mx-1 -mt-6 flex size-14 shrink-0 items-center justify-center rounded-full bg-cta text-cta-fg shadow-lg ring-4 ring-bg active:scale-95"
        >
          <Plus aria-hidden className="size-7" />
        </QuickAddButton>
        {primary.slice(2).map(tab)}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          aria-controls="more-menu"
          className={cx(
            "flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] font-semibold",
            moreActive || moreOpen ? "text-brand" : "text-muted",
          )}
        >
          <MoreHorizontal aria-hidden className="size-5" />
          More
        </button>
      </nav>
    </>
  );
}

export function ActiveBottomNav() {
  return <BottomNav pathname={usePathname()} />;
}
