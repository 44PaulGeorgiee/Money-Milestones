"use client";

import { X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { buttonClass, cx } from "./ui";

type DialogApi = { close: () => void; isOpen: boolean };
const DialogContext = createContext<DialogApi | null>(null);

/** Lets forms inside a dialog close it after a successful save. */
export function useDialog() {
  return useContext(DialogContext);
}

/** Dialog opened by parent state instead of a trigger button. */
export function ControlledDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => ref.current?.close(), []);
  const api = useMemo(() => ({ close, isOpen: open }), [close, open]);

  // Sync the native dialog with `open` after render.
  const setRef = useCallback(
    (node: HTMLDialogElement | null) => {
      ref.current = node;
      if (node && open && !node.open) node.showModal();
    },
    [open],
  );

  if (!open) return null;
  return (
    <dialog
      ref={setRef}
      className="modal"
      aria-labelledby="controlled-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <DialogContext value={api}>
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <h2 id="controlled-dialog-title" className="text-base font-semibold">
              {title}
            </h2>
            <button type="button" onClick={close} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-surface-2">
              <X aria-hidden className="size-4" />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
        </div>
      </DialogContext>
    </dialog>
  );
}

/**
 * Native <dialog> modal with a trigger button. Content mounts only while open,
 * so each opening starts with a fresh form.
 */
export function Dialog({
  title,
  trigger,
  triggerVariant = "primary",
  triggerSize = "md",
  triggerClassName,
  triggerLabel,
  children,
  description,
}: {
  title: string;
  trigger: ReactNode;
  triggerVariant?: "primary" | "secondary" | "ghost" | "danger";
  triggerSize?: "sm" | "md";
  triggerClassName?: string;
  /** Accessible name when the trigger is icon-only. */
  triggerLabel?: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    setOpen(true);
    // showModal after the content mounts
    requestAnimationFrame(() => ref.current?.showModal());
  }, []);
  const close = useCallback(() => ref.current?.close(), []);
  const api = useMemo(() => ({ close, isOpen: open }), [close, open]);

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-label={triggerLabel}
        className={cx(buttonClass(triggerVariant, triggerSize), triggerClassName)}
      >
        {trigger}
      </button>
      <dialog
        ref={ref}
        className="modal"
        aria-labelledby={open ? "dialog-title" : undefined}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === ref.current) close(); // backdrop click
        }}
      >
        {open ? (
          <DialogContext value={api}>
            <div className="flex max-h-[inherit] flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div>
                  <h2 id="dialog-title" className="text-base font-semibold">
                    {title}
                  </h2>
                  {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="rounded-lg p-1 text-muted hover:bg-surface-2"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </div>
              <div className="overflow-y-auto px-5 py-4">{children}</div>
            </div>
          </DialogContext>
        ) : null}
      </dialog>
    </>
  );
}
