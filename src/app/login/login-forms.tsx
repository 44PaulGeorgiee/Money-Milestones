"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, cx, Field, Input } from "@/components/ui";
import { sendMagicLink, signInWithPassword, signUp } from "@/lib/actions/auth";
import type { ActionResult } from "@/lib/actions/helpers";

type Mode = "signin" | "signup" | "magic";

export function LoginForms({ next, notice }: { next: string; notice: string | null }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [info, setInfo] = useState<string | null>(null);
  const onSuccess = (r: ActionResult) => setInfo(r.ok ? (r.message ?? null) : null);

  const tabs: { id: Mode; label: string }[] = [
    { id: "signin", label: "Sign in" },
    { id: "signup", label: "Create account" },
    { id: "magic", label: "Magic link" },
  ];

  return (
    <Card>
      {notice ? <p className="mb-3 rounded-2xl bg-surface-2 px-3 py-2 text-sm">{notice}</p> : null}
      <div role="tablist" aria-label="Sign-in method" className="mb-5 grid grid-cols-3 gap-1 rounded-full bg-surface-2 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={mode === t.id}
            onClick={() => {
              setMode(t.id);
              setInfo(null);
            }}
            className={cx(
              "rounded-full px-2 py-2 text-xs font-semibold transition",
              mode === t.id ? "bg-tile text-tile-fg shadow-sm" : "text-muted hover:text-text",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {info ? (
        <p role="status" className="mb-3 rounded-2xl bg-good-soft px-3 py-2 text-sm text-good">
          {info}
        </p>
      ) : null}

      {mode === "signin" ? (
        <ActionForm key="signin" action={signInWithPassword}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          <SubmitButton className="relative w-full py-3 text-base">
            Sign in
            <PillArrow />
          </SubmitButton>
        </ActionForm>
      ) : mode === "signup" ? (
        <ActionForm key="signup" action={signUp} onSuccess={onSuccess} resetOnSuccess>
          <Field label="Name (optional)" htmlFor="display_name">
            <Input id="display_name" name="display_name" autoComplete="nickname" />
          </Field>
          <Field label="Email" htmlFor="su-email">
            <Input id="su-email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="su-password" hint="At least 8 characters">
            <Input id="su-password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          </Field>
          <SubmitButton className="relative w-full py-3 text-base">
            Create account
            <PillArrow />
          </SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm key="magic" action={sendMagicLink} onSuccess={onSuccess}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email" htmlFor="ml-email" hint="We'll email you a one-time sign-in link.">
            <Input id="ml-email" name="email" type="email" autoComplete="email" required />
          </Field>
          <SubmitButton className="relative w-full py-3 text-base">
            Send magic link
            <PillArrow />
          </SubmitButton>
        </ActionForm>
      )}
    </Card>
  );
}

/** The round accent arrow at the end of the main pill button, as in the design. */
function PillArrow() {
  return (
    <span aria-hidden className="absolute top-1 right-1 bottom-1 flex aspect-square items-center justify-center rounded-full bg-tile text-tile-fg">
      <ArrowRight className="size-4" />
    </span>
  );
}
