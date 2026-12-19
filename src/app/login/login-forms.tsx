"use client";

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
      {notice ? <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">{notice}</p> : null}
      <div role="tablist" aria-label="Sign-in method" className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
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
              "rounded-lg px-2 py-1.5 text-xs font-medium",
              mode === t.id ? "bg-surface shadow-sm" : "text-muted",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {info ? (
        <p role="status" className="mb-3 rounded-lg bg-good-soft px-3 py-2 text-sm text-good">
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
          <SubmitButton className="w-full">Sign in</SubmitButton>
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
          <SubmitButton className="w-full">Create account</SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm key="magic" action={sendMagicLink} onSuccess={onSuccess}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email" htmlFor="ml-email" hint="We'll email you a one-time sign-in link.">
            <Input id="ml-email" name="email" type="email" autoComplete="email" required />
          </Field>
          <SubmitButton className="w-full">Send magic link</SubmitButton>
        </ActionForm>
      )}
    </Card>
  );
}
