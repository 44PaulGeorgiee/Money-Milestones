/**
 * Date helpers that work on ISO date strings (YYYY-MM-DD) with UTC math, so a
 * server in UTC and a browser in Manila agree on calendar dates.
 */

export const DEFAULT_TZ = "Asia/Manila";

/** Today's calendar date in the given timezone, as YYYY-MM-DD. */
export function todayISO(timeZone: string = DEFAULT_TZ, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parse(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return fmt(parse(value)) === value;
}

export function addDays(iso: string, days: number): string {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const d = parse(iso);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const max = daysInMonth(target.getUTCFullYear(), target.getUTCMonth() + 1);
  target.setUTCDate(Math.min(day, max));
  return fmt(target);
}

/** First day of the month containing `iso`. */
export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function nextMonthStart(iso: string): string {
  return addMonths(monthStart(iso), 1);
}

/** Accepts "2026-12" or "2026-12-05"; returns the month's first day or null. */
export function parseMonthParam(value: string | undefined | null): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

export function monthLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(parse(iso));
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parse(toIso).getTime() - parse(fromIso).getTime()) / 86_400_000);
}

/** Next occurrence (today or later) of a day-of-month, clamped to month length. */
export function nextDayOfMonth(day: number, todayIso: string): string {
  const t = parse(todayIso);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth() + 1;
  const thisMonth = Math.min(day, daysInMonth(y, m));
  if (thisMonth >= t.getUTCDate()) {
    return `${todayIso.slice(0, 7)}-${String(thisMonth).padStart(2, "0")}`;
  }
  const next = addMonths(`${todayIso.slice(0, 7)}-01`, 1);
  const ny = Number(next.slice(0, 4));
  const nm = Number(next.slice(5, 7));
  return `${next.slice(0, 7)}-${String(Math.min(day, daysInMonth(ny, nm))).padStart(2, "0")}`;
}

export function formatDate(iso: string | null | undefined, opts: { withYear?: boolean } = {}): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: opts.withYear === false ? undefined : "numeric",
    timeZone: "UTC",
  }).format(parse(iso));
}

/**
 * Current time in ms. Server components call it after a request-time read
 * (cookies via requireUser) inside <Suspense>, so it reflects the request.
 */
export function nowMs(): number {
  return Date.now();
}
