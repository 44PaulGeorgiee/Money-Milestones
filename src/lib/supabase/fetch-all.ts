/**
 * Supabase's Data API returns at most `max_rows` rows per request (1000 by
 * default), whatever `.limit()` asks for. Totals and exports that must see
 * every row use this to page through with `.range()`.
 *
 * `page(from, to)` must return the same query each time with a deterministic
 * order (end with a unique column such as `id`). Paging advances by the rows
 * actually returned, so a project with a lower `max_rows` still gets them all.
 */
type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

export const PAGE_ROWS = 1000;

export async function fetchAll<T>(
  page: (from: number, to: number) => PageResult<T>,
  maxRows = 200_000,
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const { data, error } = await page(rows.length, rows.length + PAGE_ROWS - 1);
    if (error) return { data: rows, error };
    if (!data?.length) break;
    rows.push(...data);
  }
  return { data: rows, error: null };
}
