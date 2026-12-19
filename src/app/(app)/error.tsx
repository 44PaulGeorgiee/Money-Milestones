"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui";

/**
 * Error boundary for the signed-in pages. A failed Supabase query throws (so
 * totals never silently show ₱0); this shows a recoverable message instead of
 * the bare "Application error" screen. Server error details stay in the logs:
 * only the digest is shown, to match a log line.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";

  return (
    <main className="mx-auto max-w-md p-6 text-center" role="alert">
      <h1 className="text-lg font-semibold">Something went wrong loading this page</h1>
      <p className="mt-2 text-sm text-muted">
        Your data is safe. This is usually a brief connection problem with the database. Try again in a moment.
      </p>
      {digest ? <p className="mt-2 text-xs text-muted">Reference: {digest}</p> : null}
      <Button className="mt-4" onClick={retry}>
        Try again
      </Button>
    </main>
  );
}
