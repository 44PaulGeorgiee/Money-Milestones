import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchAll } from "./supabase/fetch-all.ts";

/** Fake Data API: `rows` in the table, at most `cap` rows per response. */
function fakeTable(rows: number, cap: number) {
  return (from: number, to: number) => {
    const end = Math.min(to + 1, from + cap, rows);
    const data = Array.from({ length: Math.max(end - from, 0) }, (_, i) => ({ id: from + i }));
    return Promise.resolve({ data, error: null });
  };
}

test("fetchAll returns every row past the 1000-row API cap", async () => {
  const { data, error } = await fetchAll(fakeTable(2500, 1000));
  assert.equal(error, null);
  assert.equal(data.length, 2500);
  assert.deepEqual(
    data.map((r) => r.id),
    Array.from({ length: 2500 }, (_, i) => i),
    "no gaps or duplicates",
  );
});

test("fetchAll does not skip rows when the server cap is lower than the page size", async () => {
  const { data } = await fetchAll(fakeTable(1200, 500));
  assert.equal(data.length, 1200);
  assert.equal(new Set(data.map((r) => r.id)).size, 1200);
});

test("fetchAll handles empty tables and stops at maxRows", async () => {
  assert.equal((await fetchAll(fakeTable(0, 1000))).data.length, 0);
  assert.equal((await fetchAll(fakeTable(5000, 1000), 2000)).data.length, 2000);
});

test("fetchAll surfaces errors instead of returning partial data silently", async () => {
  let n = 0;
  const { error } = await fetchAll(() =>
    Promise.resolve(n++ === 0 ? { data: [{ id: 1 }], error: null } : { data: null, error: { message: "boom" } }),
  );
  assert.equal(error?.message, "boom");
});
