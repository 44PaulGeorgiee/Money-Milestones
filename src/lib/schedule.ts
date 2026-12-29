/**
 * Recurring schedules: frequencies, "specific days of the month" (e.g. salary on the 15th and 30th),
 * moving a date to the working day before when it lands on a weekend or Philippine holiday, and
 * end dates. Mirrored in SQL by migration 20261229000100_recurring_schedule.sql (mark_recurring_paid);
 * keep both in sync. Pure: unit-tested in schedule.test.ts.
 */
import { addDays, addMonths, daysInMonth } from "./dates.ts";

export const DAYS_OF_MONTH = "Days of month";

/** A schedule's nominal (unadjusted) dates: the 30th in February is the 28th/29th. */
function dayIn(year: number, month1: number, day: number): string {
  const d = Math.min(day, daysInMonth(year, month1));
  return `${year}-${String(month1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Cleans a list of days: whole numbers 1–31, sorted, no repeats. */
export function normalizeDays(days: readonly number[] | null | undefined): number[] {
  return [...new Set((days ?? []).map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31))].sort((a, b) => a - b);
}

/** First schedule date on or after `from` for a days-of-month schedule. */
export function firstDayOnOrAfter(from: string, days: readonly number[]): string {
  const list = normalizeDays(days);
  if (!list.length) return from;
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  for (let i = 0; i < 3; i++) {
    for (const d of list) {
      const c = dayIn(y, m, d);
      if (c >= from) return c;
    }
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return from;
}

/** Next nominal date after `nominal` for the frequency (same rules as advance_due_date in SQL). */
export function nextNominal(nominal: string, frequency: string, days?: readonly number[] | null): string {
  switch (frequency) {
    case "Weekly":
      return addDays(nominal, 7);
    case "Biweekly":
      return addDays(nominal, 14);
    case "Monthly":
      return addMonths(nominal, 1);
    case "Quarterly":
      return addMonths(nominal, 3);
    case "Yearly":
      return addMonths(nominal, 12);
    case DAYS_OF_MONTH:
      return normalizeDays(days).length ? firstDayOnOrAfter(addDays(nominal, 1), days!) : addMonths(nominal, 1);
    default:
      return nominal;
  }
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return dayIn(year, month, day);
}

/** Fixed-date PH holidays when banks and most payroll are closed (regular + common special non-working days). */
const FIXED_HOLIDAYS = ["01-01", "04-09", "05-01", "06-12", "08-21", "11-01", "11-30", "12-08", "12-24", "12-25", "12-30", "12-31"];

/**
 * Philippine holidays that can be computed: fixed dates above, Maundy Thursday, Good Friday,
 * Black Saturday, and National Heroes Day (last Monday of August). Holidays proclaimed each year
 * (Chinese New Year, Eid'l Fitr/Adha, one-off special days) are not included.
 */
export function isPhHoliday(iso: string): boolean {
  if (FIXED_HOLIDAYS.includes(iso.slice(5))) return true;
  const year = Number(iso.slice(0, 4));
  const easter = easterSunday(year);
  if ([addDays(easter, -3), addDays(easter, -2), addDays(easter, -1)].includes(iso)) return true;
  // Last Monday of August.
  const aug31 = `${year}-08-31`;
  const dow = new Date(`${aug31}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return iso === addDays(aug31, -((dow + 6) % 7));
}

export function isWeekend(iso: string): boolean {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6;
}

/** The date itself, or the closest working day before it (weekends and PH holidays skipped). */
export function workingDayOnOrBefore(iso: string): string {
  let d = iso;
  for (let i = 0; i < 14 && (isWeekend(d) || isPhHoliday(d)); i++) d = addDays(d, -1);
  return d;
}

/** The date shown as "next due": the nominal date, moved earlier when `payEarly` is on. */
export function dueDateFor(nominal: string, payEarly: boolean): string {
  return payEarly ? workingDayOnOrBefore(nominal) : nominal;
}

/** Nominal date of the `count`-th occurrence, counting `first` as 1. Used for "for N payments". */
export function nthOccurrence(first: string, frequency: string, days: readonly number[] | null, count: number): string {
  let d = first;
  for (let i = 1; i < Math.max(1, Math.floor(count)); i++) d = nextNominal(d, frequency, days);
  return d;
}

/** The next `n` due dates (adjusted), stopping after `endDate`. For previews. */
export function upcomingDates(
  firstNominal: string,
  opts: { frequency: string; days?: readonly number[] | null; payEarly: boolean; endDate?: string | null },
  n: number,
): string[] {
  const out: string[] = [];
  let d = firstNominal;
  for (let i = 0; i < n; i++) {
    if (opts.endDate && d > opts.endDate) break;
    out.push(dueDateFor(d, opts.payEarly));
    if (opts.frequency === "Once") break;
    const next = nextNominal(d, opts.frequency, opts.days);
    if (next === d) break;
    d = next;
  }
  return out;
}
