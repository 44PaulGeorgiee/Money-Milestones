import "server-only";

import { revalidatePath } from "next/cache";
import { evaluateExpression } from "../calc";
import { isISODate } from "../dates";

/** Small values an action hands back to the client (e.g. the new row's id, for Undo). */
export type ActionData = Record<string, string | number | boolean | null>;

export type ActionResult =
  | { ok: true; message?: string; at: number; data?: ActionData }
  | { ok: false; error: string; at: number };

export const ok = (message?: string, data?: ActionData): ActionResult => ({ ok: true, message, at: Date.now(), data });
export const fail = (error: string): ActionResult => ({ ok: false, error, at: Date.now() });

/** Thrown by field readers; caught by `run` and returned as a form error. */
export class FieldError extends Error {}

export function str(fd: FormData, key: string, opts: { required?: boolean; max?: number; label?: string } = {}) {
  const raw = fd.get(key);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    if (opts.required) throw new FieldError(`${opts.label ?? key} is required`);
    return null;
  }
  if (opts.max && value.length > opts.max) throw new FieldError(`${opts.label ?? key} is too long`);
  return value;
}

/** Numbers accept calculator expressions ("320+45") and shorthand ("1.5k"). */
export function num(
  fd: FormData,
  key: string,
  opts: { required?: boolean; min?: number; max?: number; positive?: boolean; label?: string; integer?: boolean; decimals?: number } = {},
) {
  const raw = str(fd, key, { required: opts.required, label: opts.label });
  if (raw === null) return null;
  const value = evaluateExpression(raw, opts.decimals);
  const label = opts.label ?? key;
  if (value === null) throw new FieldError(`${label} must be a number`);
  if (opts.positive && value <= 0) throw new FieldError(`${label} must be greater than zero`);
  if (opts.min !== undefined && value < opts.min) throw new FieldError(`${label} must be at least ${opts.min}`);
  if (opts.max !== undefined && value > opts.max) throw new FieldError(`${label} must be at most ${opts.max}`);
  if (opts.integer && !Number.isInteger(value)) throw new FieldError(`${label} must be a whole number`);
  return value;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuid(fd: FormData, key: string, opts: { required?: boolean; label?: string } = {}) {
  const value = str(fd, key, opts);
  if (value === null) return null;
  if (!UUID_RE.test(value)) throw new FieldError(`${opts.label ?? key} is invalid`);
  return value;
}

export function date(fd: FormData, key: string, opts: { required?: boolean; label?: string } = {}) {
  const value = str(fd, key, opts);
  if (value === null) return null;
  if (!isISODate(value)) throw new FieldError(`${opts.label ?? key} must be a valid date`);
  return value;
}

export function oneOf<T extends string>(fd: FormData, key: string, allowed: readonly T[], fallback?: T): T {
  const value = str(fd, key);
  if (value && (allowed as readonly string[]).includes(value)) return value as T;
  if (fallback !== undefined) return fallback;
  throw new FieldError(`${key} must be one of: ${allowed.join(", ")}`);
}

export function bool(fd: FormData, key: string) {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function currencyCode(fd: FormData, key = "currency_code") {
  const value = (str(fd, key) ?? "PHP").toUpperCase();
  if (!/^[A-Z]{3}$/.test(value)) throw new FieldError("Currency must be a 3-letter code");
  return value;
}

/** Friendlier messages for common Postgres errors. */
export function dbError(error: { message: string; code?: string }): string {
  switch (error.code) {
    case "23505":
      return "That already exists.";
    case "23503":
      return error.message.includes("delete")
        ? "It is still in use by other records. Archive it instead."
        : "A linked record is missing or not yours.";
    case "23514":
      return error.message.includes("transfer_needs_destination")
        ? "Transfers need a different destination account."
        : error.message.includes("paid_needs_account")
          ? "Paid transactions need an account."
          : error.message;
    case "42501":
      return "You do not have permission to do that.";
    default:
      return error.message;
  }
}

/** Wraps an action body: converts FieldErrors and unexpected errors into results. */
export async function run(body: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await body();
  } catch (e) {
    if (e instanceof FieldError) return fail(e.message);
    // Let Next.js redirects/notFound propagate.
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error(e);
    return fail("Something went wrong. Please try again.");
  }
}

/** All pages read live per-user data, so refresh the whole app layout. */
export function refreshApp() {
  revalidatePath("/", "layout");
}
