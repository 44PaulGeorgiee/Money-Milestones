/** Search params as Next.js passes them to pages (a Promise in App Router). */
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export type PagePropsWithSearch = { searchParams: SearchParams };

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
