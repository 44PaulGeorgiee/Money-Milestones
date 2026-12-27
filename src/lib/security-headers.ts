/**
 * HTTP security headers, set in next.config.ts for every route. Plain values, unit-tested.
 *
 * Follows the Next.js "CSP without nonces" guide: this app uses Partial Prerendering, which
 * can't carry per-request nonces, so scripts are allowed from 'self' + inline. Rollout:
 * - Enforced now: the low-risk parts (no framing / clickjacking, no plugins, no <base> or
 *   form hijacking) plus the usual nosniff / referrer / permissions / HSTS headers.
 * - Report-only: the full policy (scripts, styles, images, connections). Violations are
 *   logged by /api/csp-report (Vercel function logs) without blocking anything. Once the
 *   logs stay quiet for a week or two, switch it to enforced (ENFORCE_FULL_CSP below).
 */
import { normalizeSupabaseUrl } from "./env.ts";

export const ENFORCE_FULL_CSP = false;

export function fullCsp(opts: { supabaseUrl?: string; dev?: boolean }): string {
  const sb = normalizeSupabaseUrl(opts.supabaseUrl);
  const sbOrigin = sb ? new URL(sb).origin : "";
  const sbWs = sbOrigin ? sbOrigin.replace(/^http/, "ws") : "";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", sbOrigin],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", sbOrigin, sbWs],
    "frame-src": ["'self'", sbOrigin],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.filter(Boolean).join(" ")}`);
  if (!opts.dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/** Safe to enforce today: nothing in the app frames itself, uses plugins, <base> or cross-site forms. */
export const BASELINE_CSP = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

export function securityHeaders(opts: { supabaseUrl?: string; dev?: boolean }): { key: string; value: string }[] {
  const full = fullCsp(opts);
  const headers = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  ];
  if (ENFORCE_FULL_CSP) {
    headers.push({ key: "Content-Security-Policy", value: full });
  } else {
    headers.push({ key: "Content-Security-Policy", value: BASELINE_CSP });
    headers.push({ key: "Content-Security-Policy-Report-Only", value: `${full}; report-uri /api/csp-report` });
  }
  // HSTS on localhost would stick to http://localhost in the browser for 2 years.
  return opts.dev ? headers.filter((h) => h.key !== "Strict-Transport-Security") : headers;
}
