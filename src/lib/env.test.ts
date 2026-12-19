import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanKey, normalizeSupabaseUrl } from "./env.ts";

test("normalizeSupabaseUrl keeps a plain project URL", () => {
  assert.equal(normalizeSupabaseUrl("https://abcdefghijklmnopqrst.supabase.co"), "https://abcdefghijklmnopqrst.supabase.co");
});

test("normalizeSupabaseUrl strips pasted API paths, trailing slashes and spaces", () => {
  for (const raw of [
    "https://abc.supabase.co/rest/v1/",
    "https://abc.supabase.co/rest/v1",
    "https://abc.supabase.co/auth/v1",
    " https://abc.supabase.co/ ",
    "https://abc.supabase.co//",
  ]) {
    assert.equal(normalizeSupabaseUrl(raw), "https://abc.supabase.co", raw);
  }
  assert.equal(normalizeSupabaseUrl("http://127.0.0.1:54321/rest/v1/"), "http://127.0.0.1:54321");
});

test("normalizeSupabaseUrl rejects missing, placeholder and invalid values", () => {
  for (const raw of [undefined, "", "   ", "https://your-project-ref.supabase.co", "abc.supabase.co", "ftp://abc.supabase.co"]) {
    assert.equal(normalizeSupabaseUrl(raw), null, String(raw));
  }
});

test("cleanKey trims and rejects placeholders", () => {
  assert.equal(cleanKey(" sb_publishable_abc123 "), "sb_publishable_abc123");
  assert.equal(cleanKey("sb_publishable_your-key"), null);
  assert.equal(cleanKey("your-anon-key"), null);
  assert.equal(cleanKey("sb_publishable_placeholder"), null);
  assert.equal(cleanKey(""), null);
  assert.equal(cleanKey(undefined), null);
});
