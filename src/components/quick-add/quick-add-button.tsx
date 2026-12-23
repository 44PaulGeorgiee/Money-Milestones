"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { QuickMode } from "@/lib/quick-add";
import { openQuickAdd } from "./bus";

/**
 * Opens Quick Add in place. It is a real link to the full form, so it still
 * works before hydration or if the sheet couldn't load: no dead button.
 */
export function QuickAddButton({
  children,
  className,
  mode,
  label,
}: {
  children: ReactNode;
  className?: string;
  mode?: QuickMode;
  label?: string;
}) {
  return (
    <Link
      href="/transactions#add"
      aria-label={label}
      title={label}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // let "open in new tab" work
        if (openQuickAdd({ mode })) e.preventDefault();
      }}
    >
      {children}
    </Link>
  );
}
