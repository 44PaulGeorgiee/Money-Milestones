import assert from "node:assert/strict";
import { test } from "node:test";
import { safeRedirectPath } from "./safe-path.ts";

test("safeRedirectPath keeps same-site paths", () => {
  for (const p of ["/", "/budgets", "/transactions?q=grab&page=2", "/budgets?month=2026-12"]) {
    assert.equal(safeRedirectPath(p), p);
  }
});

test("safeRedirectPath blocks open redirects", () => {
  for (const p of [
    null,
    undefined,
    "",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
  ]) {
    assert.equal(safeRedirectPath(p), "/", String(p));
  }
});
