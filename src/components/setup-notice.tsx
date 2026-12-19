/** Shown instead of the app (and the login forms) until Supabase env vars are set. */
export function SetupNotice() {
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-semibold">Connect Supabase to get started</h1>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>
          Copy <code>.env.example</code> to <code>.env.local</code>.
        </li>
        <li>
          Set <code>NEXT_PUBLIC_SUPABASE_URL</code> to your Project URL (<code>https://&lt;ref&gt;.supabase.co</code>, from
          Project Settings → Data API) and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to your publishable key
          (<code>sb_publishable_…</code>, from Project Settings → API Keys). Placeholder values from{" "}
          <code>.env.example</code> count as unset.
        </li>
        <li>
          Run the SQL files in <code>supabase/migrations/</code> in order, then restart <code>npm run dev</code>.
        </li>
      </ol>
    </main>
  );
}
