import Image from "next/image";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SetupNotice } from "@/components/setup-notice";
import { isSupabaseConfigured } from "@/lib/env";
import { LoginForms } from "./login-forms";
import type { PagePropsWithSearch, SearchParams } from "@/lib/page-props";

export const metadata: Metadata = { title: "Sign in" };

async function LoginContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const notice =
    first(params.error) === "link"
      ? "That sign-in link is invalid or expired. Request a new one."
      : first(params.deleted)
        ? "Your account and all its data were deleted."
        : null;
  return <LoginForms next={first(params.next) ?? "/"} notice={notice} />;
}

export default function LoginPage(props: PagePropsWithSearch) {
  if (!isSupabaseConfigured()) return <SetupNotice />;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <Image src="/kaha-logo.png" alt="" width={88} height={88} priority className="mb-4 size-22" />
          <h1 className="text-5xl font-extrabold tracking-tight">
            Kaha<span className="text-brand">.</span>
          </h1>
          <p className="mt-2 text-sm text-muted">Your peso-first money box</p>
        </div>
        <Suspense fallback={<div className="h-72 animate-pulse rounded-3xl bg-surface-2" />}>
          <LoginContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
