import { TX_STATUSES, TX_TYPES } from "./constants";
import type { TxStatus, TxType } from "./database.types";
import { isISODate } from "./dates";

export type TxFilters = {
  q?: string;
  type?: TxType;
  status?: TxStatus;
  account?: string;
  category?: string;
  from?: string;
  to?: string;
  /** Several types at once (`type=Income,Expense`); `type` holds a single one. */
  types?: TxType[];
  /** Several categories at once; matched together with `subcategories` (either one). */
  categories?: string[];
  subcategories?: string[];
  /** Where the list was opened from, e.g. `money-M` (a Savings MONEY milestone). */
  ctx?: string;
  page: number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) || undefined;
}

/** Every value of a param, comma lists and repeated keys (`type=A&type=B`) alike. */
function list(params: Params, key: string): string[] {
  const raw = params instanceof URLSearchParams ? params.getAll(key) : [params[key] ?? []].flat();
  return [...new Set(raw.flatMap((v) => v.split(",")).map((x) => x.trim()).filter(Boolean))];
}

/** One `category` value covering several categories and subcategories: `id,id,sub:id`. */
export function categoryToken(categories: string[] = [], subcategories: string[] = []): string {
  return [...categories, ...subcategories.map((id) => `sub:${id}`)].join(",");
}

/** Validates untrusted query-string filters; invalid values are dropped. */
export function parseTxFilters(params: Params): TxFilters {
  const typeList = list(params, "type").filter((t) => (TX_TYPES as string[]).includes(t)) as TxType[];
  const type = typeList.length === 1 ? typeList[0] : undefined;
  const status = get(params, "status");
  const account = get(params, "account");
  const catTokens = list(params, "category");
  const catList = catTokens.filter((c) => UUID_RE.test(c));
  const subList = [...new Set([...catTokens.filter((c) => c.startsWith("sub:")).map((c) => c.slice(4)), ...list(params, "sub")])]
    .filter((c) => UUID_RE.test(c))
    .slice(0, 50);
  const category = catTokens.length === 1 && catTokens[0] === "none" ? "none" : catList.length === 1 && !subList.length ? catList[0] : undefined;
  const ctx = get(params, "ctx");
  const from = get(params, "from");
  const to = get(params, "to");
  // PostgREST `or` filters use , ( ) as syntax; strip them and wildcard chars from search text.
  const q = get(params, "q")?.replace(/[,()%*\\]/g, " ").trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number.parseInt(get(params, "page") ?? "1", 10) || 1));
  return {
    q: q || undefined,
    type,
    types: typeList.length > 1 ? typeList : undefined,
    status: status && (TX_STATUSES as string[]).includes(status) ? (status as TxStatus) : undefined,
    account: account && UUID_RE.test(account) ? account : undefined,
    category,
    categories: catList.length > 1 || (catList.length && subList.length) ? catList.slice(0, 50) : undefined,
    subcategories: subList.length ? subList : undefined,
    ctx: ctx && /^money-[MONEY]$/.test(ctx) ? ctx : undefined,
    from: from && isISODate(from) ? from : undefined,
    to: to && isISODate(to) ? to : undefined,
    page,
  };
}

/** Minimal structural type of a PostgREST filter builder. */
export interface Filterable<Self> {
  eq(column: string, value: string): Self;
  gte(column: string, value: string): Self;
  lte(column: string, value: string): Self;
  is(column: string, value: null): Self;
  in(column: string, values: string[]): Self;
  or(filters: string): Self;
}

export function applyTxFilters<Q extends Filterable<Q>>(query: Q, f: TxFilters): Q {
  let q = query;
  if (f.type) q = q.eq("tx_type", f.type);
  else if (f.types?.length) q = q.in("tx_type", f.types);
  if (f.status) q = q.eq("status", f.status);
  if (f.account) q = q.or(`account_id.eq.${f.account},to_account_id.eq.${f.account}`);
  if (f.category === "none") q = q.is("category_id", null);
  else if (f.category || f.categories?.length || f.subcategories?.length) {
    // Values are validated UUIDs, so they're safe inside the PostgREST filter.
    const cats = f.category ? [f.category] : (f.categories ?? []);
    const subs = f.subcategories ?? [];
    if (cats.length && subs.length) q = q.or(`category_id.in.(${cats.join(",")}),subcategory_id.in.(${subs.join(",")})`);
    else if (cats.length) q = q.in("category_id", cats);
    else q = q.in("subcategory_id", subs);
  }
  if (f.from) q = q.gte("tx_date", f.from);
  if (f.to) q = q.lte("tx_date", f.to);
  if (f.q) q = q.or(`description.ilike.*${f.q}*,notes.ilike.*${f.q}*`);
  return q;
}

export function filtersToQuery(f: Partial<TxFilters>, overrides: Partial<TxFilters> = {}): string {
  const merged = { ...f, ...overrides };
  const sp = new URLSearchParams();
  for (const key of ["q", "type", "status", "account", "category", "from", "to", "ctx"] as const) {
    const v = merged[key];
    if (v) sp.set(key, v);
  }
  if (!merged.type && merged.types?.length) sp.set("type", merged.types.join(","));
  if (!merged.category && (merged.categories?.length || merged.subcategories?.length))
    sp.set("category", categoryToken(merged.categories, merged.subcategories));
  if (merged.page && merged.page > 1) sp.set("page", String(merged.page));
  const s = sp.toString();
  return s ? `?${s}` : "";
}
