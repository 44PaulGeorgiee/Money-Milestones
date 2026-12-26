"use client";

import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

/** Optional button on a toast, e.g. Undo. */
export type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; message: string; tone: "success" | "error"; action?: ToastAction };
type ToastApi = { notify: (message: string, tone?: Toast["tone"], action?: ToastAction) => void };

const ToastContext = createContext<ToastApi>({ notify: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (message: string, tone: Toast["tone"] = "success", action?: ToastAction) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-2), { id, message, tone, action }]);
      // Toasts with a button (Undo) stay long enough to reach it.
      window.setTimeout(() => dismiss(id), tone === "error" || action ? 7000 : 3000);
    },
    [dismiss],
  );
  const api = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 lg:bottom-6"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-2xl border border-border bg-surface px-3 py-2 text-sm shadow-lg"
          >
            {t.tone === "error" ? (
              <CircleAlert aria-hidden className="size-4 shrink-0 text-critical" />
            ) : (
              <CheckCircle2 aria-hidden className="size-4 shrink-0 text-good" />
            )}
            <span>{t.message}</span>
            {t.action ? (
              <button
                type="button"
                onClick={() => {
                  dismiss(t.id);
                  t.action!.onClick();
                }}
                className="ml-1 rounded-lg px-2 py-0.5 text-sm font-semibold text-brand hover:bg-brand-soft"
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
              className="ml-1 rounded p-0.5 text-muted hover:bg-surface-2"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
