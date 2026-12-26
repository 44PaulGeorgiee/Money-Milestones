import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Clock, Info, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { TextInput } from "./text-input";
import type { ComponentProps, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const CARD_TONE = {
  default: "border border-border/70 bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)]",
  /** Solid forest green with white text (hero figures, highlighted tiles). */
  tile: "bg-tile text-tile-fg",
  /** Deep green: the emphasised tile in a group. */
  "tile-strong": "bg-tile-2 text-tile-fg",
} as const;

export function Card({ className, tone = "default", ...props }: ComponentProps<"section"> & { tone?: keyof typeof CARD_TONE }) {
  return <section className={cx("rounded-3xl p-4 sm:p-5", CARD_TONE[tone], className)} {...props} />;
}

/** Section label in the bold uppercase style ("OUTPUT INVESTMENT"). */
export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-xs font-bold tracking-wider uppercase">{children}</h2>
      {action}
    </div>
  );
}

/**
 * A solid green row: icon, label (+ optional detail), value on the right.
 * Use a list of these for key figures; `strong` marks the one that matters most.
 */
export function TileRow({
  icon: Icon,
  label,
  detail,
  value,
  href,
  strong,
}: {
  icon?: LucideIcon;
  label: string;
  detail?: ReactNode;
  value: ReactNode;
  href?: string;
  strong?: boolean;
}) {
  const body = (
    <>
      {Icon ? (
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-white/12">
          <Icon className="size-4.5" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{label}</span>
        {detail ? <span className="block truncate text-[11px] text-tile-muted">{detail}</span> : null}
      </span>
      <span className="tabular shrink-0 text-right text-sm font-bold">{value}</span>
      {href ? <ChevronRight aria-hidden className="size-4 shrink-0 opacity-70 transition group-hover:translate-x-0.5" /> : null}
    </>
  );
  const cls = cx(
    "group flex items-center gap-3 rounded-2xl px-3.5 py-3 text-tile-fg transition",
    strong ? "bg-tile-2" : "bg-tile",
    href && "hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export type Tone = "good" | "warning" | "critical" | "neutral" | "info";

const TONE_CLASS: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  warning: "bg-warning-soft text-warning",
  critical: "bg-critical-soft text-critical",
  neutral: "bg-surface-2 text-muted",
  info: "bg-brand-soft text-brand",
};

const TONE_ICON: Record<Tone, LucideIcon> = {
  good: CheckCircle2,
  warning: AlertTriangle,
  critical: CircleAlert,
  neutral: Clock,
  info: Info,
};

/** Status pill: always icon + text, so state is never conveyed by color alone. */
export function StatusPill({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: LucideIcon | null }) {
  const Icon = icon === null ? null : (icon ?? TONE_ICON[tone]);
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE_CLASS[tone],
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3.5" /> : null}
      {children}
    </span>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Horizontal meter. The fill uses status marks; the label carries the meaning. */
export function ProgressBar({
  value,
  tone = "info",
  label,
  className,
}: {
  value: number;
  tone?: Tone;
  label: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const fill =
    tone === "good"
      ? "bg-good-mark"
      : tone === "warning"
        ? "bg-warning-mark"
        : tone === "critical"
          ? "bg-critical-mark"
          : tone === "neutral"
            ? "bg-muted"
            : "bg-brand";
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cx("h-2.5 w-full overflow-hidden rounded-full bg-surface-2", className)}
    >
      <div className={cx("progress-fill h-full rounded-full transition-[width]", fill)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-border bg-surface/60 px-6 py-10 text-center">
      {Icon ? (
        <span aria-hidden className="mb-1 flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
          <Icon className="size-6" />
        </span>
      ) : null}
      <p className="font-bold">{title}</p>
      {children ? <div className="max-w-sm text-sm text-muted">{children}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-2xl bg-surface-2", className)} />;
}

export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: cards }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

export const inputClass =
  "w-full rounded-2xl border border-border bg-surface px-3.5 py-2.5 text-sm outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:opacity-60";

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-muted">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** Text input. Amount fields (`inputMode="decimal"`) get thousands commas as you type. */
export function Input(props: ComponentProps<"input">) {
  return <TextInput {...props} className={cx(inputClass, props.className)} />;
}

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cx(inputClass, "pr-8", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea rows={2} {...props} className={cx(inputClass, props.className)} />;
}

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANT: Record<Variant, string> = {
  /** Deep-green pill, the main call to action. */
  primary: "bg-cta text-cta-fg shadow-sm hover:brightness-110",
  secondary: "border border-border bg-surface hover:bg-surface-2",
  ghost: "hover:bg-surface-2",
  danger: "bg-critical-mark text-white hover:opacity-90",
};

export function buttonClass(variant: Variant = "primary", size: "sm" | "md" = "md") {
  return cx(
    "inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60",
    size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm",
    VARIANT[variant],
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: "sm" | "md" }) {
  return <button type="button" {...props} className={cx(buttonClass(variant, size), className)} />;
}

export function Money({
  value,
  className,
  tone,
}: {
  value: string;
  className?: string;
  tone?: "good" | "critical";
}) {
  const color =
    tone === "good" ? "text-good" : tone === "critical" ? "text-critical" : undefined;
  return <span className={cx("tabular", color, className)}>{value}</span>;
}
