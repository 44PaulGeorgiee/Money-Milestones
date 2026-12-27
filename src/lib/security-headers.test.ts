import assert from "node:assert/strict";
import { test } from "node:test";
import { fullCsp, securityHeaders } from "./security-headers.ts";

const sb = "https://abcd.supabase.co/rest/v1/";

test("full CSP allows the Supabase project and nothing else external", () => {
  const csp = fullCsp({ supabaseUrl: sb });
  assert.match(csp, /connect-src 'self' https:\/\/abcd\.supabase\.co wss:\/\/abcd\.supabase\.co/);
  assert.match(csp, /img-src 'self' data: blob: https:\/\/abcd\.supabase\.co/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /upgrade-insecure-requests/);
  assert.match(fullCsp({ supabaseUrl: sb, dev: true }), /'unsafe-eval'/);
  assert.doesNotMatch(fullCsp({ supabaseUrl: sb, dev: true }), /upgrade-insecure-requests/);
});

test("without a Supabase URL the policy has no empty sources", () => {
  const csp = fullCsp({});
  assert.doesNotMatch(csp, /\s{2}|\s;/);
  assert.match(csp, /connect-src 'self';/);
});

test("headers: clickjacking blocked, full policy report-only, no HSTS in dev", () => {
  const prod = Object.fromEntries(securityHeaders({ supabaseUrl: sb }).map((h) => [h.key, h.value]));
  assert.equal(prod["X-Frame-Options"], "DENY");
  assert.match(prod["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.match(prod["Content-Security-Policy-Report-Only"], /report-uri \/api\/csp-report$/);
  assert.ok(prod["Strict-Transport-Security"]);
  const dev = securityHeaders({ supabaseUrl: sb, dev: true }).map((h) => h.key);
  assert.ok(!dev.includes("Strict-Transport-Security"));
});
