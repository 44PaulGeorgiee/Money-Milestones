"use client";

import type { QuickMode } from "@/lib/quick-add";

/** Opens the Quick Add sheet from anywhere (FAB, header button, dashboard, keyboard). */
export const QUICK_ADD_EVENT = "tarsi:quick-add";
export type QuickAddRequest = { mode?: QuickMode };

let hosts = 0;

/** Called by the mounted Quick Add host; returns the unregister function. */
export function registerQuickAddHost() {
  hosts += 1;
  return () => {
    hosts -= 1;
  };
}

/**
 * Asks the host to open the sheet. Returns false when no host is mounted yet
 * (still loading, or its data failed), so callers can fall back to the full
 * form on /transactions.
 */
export function openQuickAdd(request: QuickAddRequest = {}): boolean {
  if (hosts <= 0) return false;
  window.dispatchEvent(new CustomEvent<QuickAddRequest>(QUICK_ADD_EVENT, { detail: request }));
  return true;
}
