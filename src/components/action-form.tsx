"use client";

import { Loader2 } from "lucide-react";
import {
  createContext,
  startTransition,
  use,
  useActionState,
  useEffect,
  useRef,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/actions/helpers";
import { useDialog } from "./dialog";
import { useToast } from "./toast";
import { Button, cx } from "./ui";

type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/** Pending state of the enclosing ActionForm (useFormStatus can't see manual dispatches). */
const PendingContext = createContext(false);

/**
 * Form bound to a Server Action. Shows inline errors, toasts success, and
 * closes the surrounding <Dialog> when the save succeeds.
 *
 * Submits are dispatched manually so React 19 doesn't auto-reset the form:
 * after a validation error (e.g. a wrong password) the user's input stays put.
 * Pass `resetOnSuccess` to clear the fields after a successful save. The
 * `action` prop is kept so the form still works before hydration.
 */
export function ActionForm({
  action,
  children,
  className,
  onSuccess,
  resetOnSuccess = false,
  keepOpen = false,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  onSuccess?: (result: ActionResult) => void;
  resetOnSuccess?: boolean;
  keepOpen?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const dialog = useDialog();
  const { notify } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const handled = useRef<number | null>(null);

  useEffect(() => {
    if (!state || handled.current === state.at) return;
    handled.current = state.at;
    if (state.ok) {
      if (state.message) notify(state.message);
      if (resetOnSuccess) formRef.current?.reset();
      onSuccess?.(state);
      if (!keepOpen) dialog?.close();
    }
  }, [state, notify, dialog, onSuccess, resetOnSuccess, keepOpen]);

  // Blocks a second submit while one is in flight (double-click / Enter twice),
  // which would otherwise queue a duplicate transaction or payment.
  const inFlight = useRef(false);
  useEffect(() => {
    if (!pending) inFlight.current = false;
  }, [pending, state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const fd = new FormData(event.currentTarget, submitter);
    startTransition(() => formAction(fd));
  }

  return (
    <PendingContext value={pending}>
      <form ref={formRef} action={formAction} onSubmit={handleSubmit} className={cx("space-y-3", className)}>
        {children}
        {state && !state.ok ? (
          <p role="alert" className="rounded-lg bg-critical-soft px-3 py-2 text-sm text-critical">
            {state.error}
          </p>
        ) : null}
      </form>
    </PendingContext>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  className,
  size = "md",
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
  size?: "sm" | "md";
}) {
  const status = useFormStatus();
  const pending = status.pending || use(PendingContext);
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending} className={className}>
      {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
      {children}
    </Button>
  );
}

/**
 * Button that runs a bound Server Action (e.g. `deleteGoal.bind(null, id)`),
 * with an optional confirm prompt and toast feedback.
 */
export function ActionButton({
  action,
  children,
  confirm,
  variant = "ghost",
  size = "sm",
  className,
  label,
}: {
  action: () => Promise<ActionResult>;
  children: ReactNode;
  confirm?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  className?: string;
  label?: string;
}) {
  const [pending, startTransition] = useTransition();
  const { notify } = useToast();
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      aria-label={label}
      title={label}
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        startTransition(async () => {
          const result = await action();
          if (result.ok) {
            if (result.message) notify(result.message);
          } else notify(result.error, "error");
        });
      }}
    >
      {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : null}
      {children}
    </Button>
  );
}
