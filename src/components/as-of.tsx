import { StatusPill } from "@/components/ui";
import type { Freshness } from "@/lib/net-worth";

/** "Dec 23, 12:00 PM" (or "Dec 23") in the user's timezone. */
export function formatAsOf(iso: string | null | undefined, timeZone: string, withTime = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone,
  }).format(d);
}

/**
 * "as of …" stamp for a price or rate, with an Out of date / Missing pill when it
 * isn't fresh. Never color-only: the pill carries an icon and a word.
 */
export function AsOf({
  iso,
  timeZone,
  withTime = true,
  source,
  freshness,
  className,
}: {
  iso: string | null | undefined;
  timeZone: string;
  withTime?: boolean;
  source?: string | null;
  freshness?: Freshness;
  className?: string;
}) {
  const bad = freshness && freshness.status !== "fresh";
  return (
    <span className={className ?? "block text-[10px] text-muted"}>
      {iso ? `as of ${formatAsOf(iso, timeZone, withTime)}` : "no date"}
      {source ? ` · ${source}` : ""}
      {bad ? (
        <span className="ml-1 inline-block align-middle" title={freshness.note ?? undefined}>
          <StatusPill tone={freshness.status === "missing" ? "critical" : "warning"}>
            {freshness.status === "missing" ? "Missing" : "Out of date"}
          </StatusPill>
        </span>
      ) : null}
    </span>
  );
}
